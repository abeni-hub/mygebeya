from datetime import datetime, time, timedelta
from decimal import Decimal
from django.db.models import Count, DecimalField, ExpressionWrapper, F, Q, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.accounts.models import User
from apps.rewards.models import PointTransaction
from .models import Sale


def _period_bounds(period: str) -> tuple[datetime | None, datetime | None, str]:
    tz = timezone.get_current_timezone()
    now_local = timezone.localtime()
    today = now_local.date()

    if period == 'week':
        monday = today - timedelta(days=today.weekday())
        start_dt = timezone.make_aware(datetime.combine(monday, time.min), tz)
        end_dt = start_dt + timedelta(days=7)
        return start_dt, end_dt, f'{monday.isoformat()} to {(monday + timedelta(days=6)).isoformat()}'

    if period == 'month':
        first = today.replace(day=1)
        next_month = (first + timedelta(days=32)).replace(day=1)
        start_dt = timezone.make_aware(datetime.combine(first, time.min), tz)
        end_dt = timezone.make_aware(datetime.combine(next_month, time.min), tz)
        return start_dt, end_dt, first.strftime('%B %Y')

    return None, None, 'All time'


def build_reseller_leaderboard(
    *,
    organization,
    period: str = 'week',
    sort_by: str = 'revenue',
    requesting_user=None,
) -> dict:
    """Rank organization resellers by total sales revenue, sales count, items sold, and points earned."""
    if period not in ('week', 'month', 'all'):
        period = 'week'
    if sort_by not in ('revenue', 'sales', 'items', 'points'):
        sort_by = 'revenue'

    start_dt, end_dt, period_label = _period_bounds(period)
    is_reseller_viewer = bool(requesting_user and getattr(requesting_user, 'role', '') == User.Role.RESELLER)

    resellers = list(
        User.objects.filter(organization=organization, role=User.Role.RESELLER)
        .select_related('reseller_profile')
        .order_by('full_name')
    )

    sale_qs = (
        Sale.objects.annotate(effective_dt=Coalesce('completed_at', 'created_at'))
        .filter(
            organization=organization,
            status=Sale.Status.COMPLETED,
            reseller__isnull=False,
        )
    )
    if start_dt is not None and end_dt is not None:
        sale_qs = sale_qs.filter(effective_dt__gte=start_dt, effective_dt__lt=end_dt)

    sale_stats_raw = sale_qs.values('reseller_id').annotate(
        sales_count=Count('id'),
        items_sold=Coalesce(Sum('quantity'), 0),
        total_revenue=Coalesce(
            Sum(ExpressionWrapper(F('unit_price') * F('quantity'), output_field=DecimalField(max_digits=14, decimal_places=2))),
            Decimal('0.00'),
        ),
        total_commission=Coalesce(Sum('reseller_earning'), Decimal('0.00')),
        manual_sales_count=Count('id', filter=Q(is_manual=True)),
    )
    sale_by_reseller = {str(row['reseller_id']): row for row in sale_stats_raw}

    earned_kinds = [
        PointTransaction.Kind.EARN,
        PointTransaction.Kind.REVERSAL,
        PointTransaction.Kind.CHALLENGE,
        PointTransaction.Kind.ADJUSTMENT,
    ]
    pts_period_qs = PointTransaction.objects.filter(organization=organization, kind__in=earned_kinds)
    if start_dt is not None and end_dt is not None:
        pts_period_qs = pts_period_qs.filter(created_at__gte=start_dt, created_at__lt=end_dt)
    pts_by_reseller = {
        str(row['reseller_id']): int(row['total'] or 0)
        for row in pts_period_qs.values('reseller_id').annotate(total=Coalesce(Sum('points'), 0))
    }

    balance_by_reseller = {
        str(row['reseller_id']): int(row['total'] or 0)
        for row in PointTransaction.objects.filter(organization=organization)
        .values('reseller_id')
        .annotate(total=Coalesce(Sum('points'), 0))
    }

    entries = []
    for r in resellers:
        rid = str(r.id)
        s_row = sale_by_reseller.get(rid)
        if not r.is_active and not s_row and pts_by_reseller.get(rid, 0) == 0:
            continue
        profile = getattr(r, 'reseller_profile', None)
        sales_count = int(s_row['sales_count']) if s_row else 0
        items_sold = int(s_row['items_sold']) if s_row else 0
        total_revenue = Decimal(s_row['total_revenue'] if s_row else '0.00').quantize(Decimal('0.01'))
        total_commission = Decimal(s_row['total_commission'] if s_row else '0.00').quantize(Decimal('0.01'))
        manual_count = int(s_row['manual_sales_count']) if s_row else 0
        points_earned = max(0, pts_by_reseller.get(rid, 0))
        current_balance = balance_by_reseller.get(rid, 0)
        is_me = bool(requesting_user and requesting_user.id == r.id)

        entries.append({
            'reseller_id': rid,
            'reseller_name': r.full_name,
            'town': profile.town if profile else '',
            'phone': '' if (is_reseller_viewer and not is_me) else r.phone,
            'is_active': r.is_active,
            'is_me': is_me,
            'sales_count': sales_count,
            'items_sold': items_sold,
            'total_revenue': f'{total_revenue:.2f}',
            '_revenue_dec': total_revenue,
            'total_commission': None if (is_reseller_viewer and not is_me) else f'{total_commission:.2f}',
            'points_earned': points_earned,
            'current_balance': current_balance,
            'manual_sales_count': manual_count,
        })

    if sort_by == 'points':
        entries.sort(key=lambda e: (-e['points_earned'], -e['_revenue_dec'], -e['items_sold'], e['reseller_name'].lower()))
    elif sort_by == 'items':
        entries.sort(key=lambda e: (-e['items_sold'], -e['_revenue_dec'], -e['points_earned'], e['reseller_name'].lower()))
    elif sort_by == 'sales':
        entries.sort(key=lambda e: (-e['sales_count'], -e['_revenue_dec'], -e['points_earned'], e['reseller_name'].lower()))
    else:
        entries.sort(key=lambda e: (-e['_revenue_dec'], -e['items_sold'], -e['points_earned'], e['reseller_name'].lower()))

    total_rev_all = Decimal('0.00')
    total_sales_all = 0
    total_items_all = 0
    total_points_all = 0
    for idx, entry in enumerate(entries, start=1):
        entry['rank'] = idx
        total_rev_all += entry.pop('_revenue_dec')
        total_sales_all += entry['sales_count']
        total_items_all += entry['items_sold']
        total_points_all += entry['points_earned']

    top = entries[0] if entries and (entries[0]['sales_count'] > 0 or entries[0]['points_earned'] > 0) else None
    return {
        'period': period,
        'period_label': period_label,
        'sort_by': sort_by,
        'summary': {
            'active_resellers': sum(1 for r in resellers if r.is_active),
            'ranked_resellers': len(entries),
            'total_sales_count': total_sales_all,
            'total_items_sold': total_items_all,
            'total_revenue': f'{total_rev_all.quantize(Decimal("0.01")):.2f}',
            'total_points_earned': total_points_all,
            'top_performer': {
                'reseller_id': top['reseller_id'],
                'reseller_name': top['reseller_name'],
                'total_revenue': top['total_revenue'],
                'sales_count': top['sales_count'],
                'items_sold': top['items_sold'],
                'points_earned': top['points_earned'],
            } if top else None,
        },
        'results': entries,
    }
