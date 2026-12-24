from collections import OrderedDict
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from urllib.parse import quote
from django.conf import settings as django_settings
from django.db import transaction
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.accounts.models import ResellerProfile, User
from apps.audit.services import log_audit
from apps.common.exceptions import ConflictError, DomainError
from apps.common.utils import week_key_of
from apps.integrations.telegram import (
    inspect_telegram_chat_permissions,
    send_telegram_message_detailed,
)
from apps.notifications.models import Notification
from apps.notifications.services import emit_notification
from apps.organizations.models import OrganizationSettings
from apps.sales.models import Sale
from .models import WeeklyCommissionReport, WeeklyCommissionReportItem


def previous_completed_week_bounds(reference_date: date | None = None) -> tuple[date, date]:
    """Return the most recently completed Monday-through-Sunday reporting window."""
    today = reference_date or timezone.localdate()
    current_monday = today - timedelta(days=today.weekday())
    prev_monday = current_monday - timedelta(days=7)
    prev_sunday = prev_monday + timedelta(days=6)
    return prev_monday, prev_sunday


def resolve_week_bounds(
    period_start: date | None = None,
    period_end: date | None = None,
) -> tuple[date, date, str]:
    """Validate or derive a strict Monday-Sunday reporting period and its week_key."""
    if period_start is None and period_end is None:
        p_start, p_end = previous_completed_week_bounds()
    elif period_start is not None and period_end is None:
        if period_start.weekday() != 0:
            raise DomainError('Weekly report period_start must be a Monday.')
        p_start = period_start
        p_end = period_start + timedelta(days=6)
    elif period_start is None and period_end is not None:
        p_start = period_end - timedelta(days=period_end.weekday())
        p_end = p_start + timedelta(days=6)
    else:
        p_start = period_start
        p_end = period_end
        if p_start.weekday() != 0 or p_end != p_start + timedelta(days=6):
            raise DomainError('Weekly commission reports must cover exactly Monday through Sunday (7 days).')
    return p_start, p_end, week_key_of(p_start)


def week_datetime_range(period_start: date, period_end: date) -> tuple[datetime, datetime]:
    """Return timezone-aware half-open [start, next_monday) bounds in the shop timezone."""
    tz = timezone.get_current_timezone()
    start_dt = timezone.make_aware(datetime.combine(period_start, time.min), tz)
    end_exclusive_dt = timezone.make_aware(datetime.combine(period_end + timedelta(days=1), time.min), tz)
    return start_dt, end_exclusive_dt


def _fmt_num(val: Decimal | int | str) -> str:
    d = Decimal(str(val or 0))
    if d == d.to_integral_value():
        return str(int(d))
    return f'{d.quantize(Decimal("0.01"))}'


def _fmt_month_day(dt: date) -> str:
    return f'{dt.strftime("%B")} {dt.day}'


def _reseller_promo_bonus(sale: Sale) -> Decimal:
    total = Decimal('0.00')
    for snap in sale.promotion_snapshot or []:
        if isinstance(snap, dict) and snap.get('audience') == 'reseller-incentive':
            total += Decimal(str(snap.get('discount_amount') or '0'))
    return total.quantize(Decimal('0.01'))


def _summarize_packaging(sale: Sale) -> str:
    parts = []
    option_sum = Decimal('0.00')
    for opt in sale.selected_options or []:
        if not isinstance(opt, dict) or not opt.get('choice_label'):
            continue
        lbl = f"{opt.get('group_name')}: {opt.get('choice_label')}"
        raw_p = opt.get('price')
        if raw_p is not None and Decimal(str(raw_p)) > Decimal('0.00'):
            p = Decimal(str(raw_p)).quantize(Decimal('0.01'))
            option_sum += p
            lbl += f" ({_fmt_num(p)} ETB)"
        parts.append(lbl)
    total_pkg = Decimal(sale.packaging_fee or 0).quantize(Decimal('0.01'))
    if total_pkg > option_sum:
        parts.append(f"Other packaging ({_fmt_num(total_pkg - option_sum)} ETB)")
    if sale.packaging_notes:
        parts.append(sale.packaging_notes)
    return ' | '.join(parts)[:255]


def _query_eligible_sales(*, organization, reseller: User, period_start: date, period_end: date) -> list[Sale]:
    start_dt, end_exclusive_dt = week_datetime_range(period_start, period_end)
    return list(
        Sale.objects.annotate(effective_completed_at=Coalesce('completed_at', 'created_at'))
        .filter(
            organization=organization,
            reseller=reseller,
            status=Sale.Status.COMPLETED,
            effective_completed_at__gte=start_dt,
            effective_completed_at__lt=end_exclusive_dt,
        )
        .select_related('product', 'branch')
        .order_by('effective_completed_at', 'created_at')
    )


def render_weekly_commission_message(
    *,
    period_start: date,
    period_end: date,
    items: list[dict],
    total_commission: Decimal,
    earned_points: int,
    bonus_points: int,
    total_weekly_points: int,
    bank_account_number: str,
    bank_account_name: str,
    bank_name: str = '',
) -> str:
    lines: list[str] = [
        '😊 Monday is here, guys!',
        '💰 Payday time!',
        '',
    ]

    if not items:
        lines.append(
            f'No eligible completed sales for {_fmt_month_day(period_start)} – {_fmt_month_day(period_end)}, {period_end.year}.'
        )
        lines.append('')
    else:
        lines.append('Please find my weekly commission details below.')
        lines.append('')

        grouped: OrderedDict[date, list[dict]] = OrderedDict()
        for item in items:
            grouped.setdefault(item['sale_date'], []).append(item)

        for sale_day, day_items in grouped.items():
            lines.append(_fmt_month_day(sale_day))
            for item in day_items:
                label = item['product_name_snapshot']
                if item['quantity'] > 1:
                    label = f"{label} x{item['quantity']}"
                expr = f"{_fmt_num(item['selling_total'])} - {_fmt_num(item['cost_total'])}"
                if item['deduction_total'] > Decimal('0.00'):
                    expr += f" - {_fmt_num(item['deduction_total'])}"
                if item['promotion_bonus'] > Decimal('0.00'):
                    expr += f" + {_fmt_num(item['promotion_bonus'])}"
                lines.append(f"• {label} {expr} = {_fmt_num(item['commission_amount'])}")
            lines.append('')

    if items:
        comm_parts = [_fmt_num(item['commission_amount']) for item in items]
        total_expr = f"{' + '.join(comm_parts)} = {_fmt_num(total_commission)}" if len(comm_parts) > 1 else _fmt_num(total_commission)
        pts_parts = [str(item['points_earned']) for item in items]
        pts_expr = f"{' + '.join(pts_parts)} = {earned_points} Points" if len(pts_parts) > 1 else f"{earned_points} Points"
    else:
        total_expr = '0'
        pts_expr = '0 Points'

    acct_display = bank_account_number.strip() or 'Not saved in profile'
    if bank_name.strip() and bank_account_number.strip():
        acct_display = f"{acct_display} ({bank_name.strip()})"
    acct_name_display = bank_account_name.strip() or 'Not saved in profile'

    lines.extend([
        f'Total: {total_expr}',
        '',
        f'Points: {pts_expr}',
        f'Bonus: +{bonus_points}',
        f'Total Weekly Points: {total_weekly_points}',
        '',
        f'Account Number: {acct_display}',
        f'Full Name: {acct_name_display}',
    ])
    return '\n'.join(lines)


def _compute_snapshot_payload(*, organization, reseller: User, period_start: date, period_end: date) -> dict:
    sales = _query_eligible_sales(
        organization=organization,
        reseller=reseller,
        period_start=period_start,
        period_end=period_end,
    )
    org_settings = OrganizationSettings.objects.filter(organization=organization).first()
    cfg_bonus_points = int(org_settings.weekly_bonus_points) if org_settings else 0
    cfg_min_points = int(org_settings.weekly_bonus_min_points) if org_settings else 0

    profile = ResellerProfile.objects.filter(user=reseller).first()
    bank_name = profile.bank_name if profile else ''
    bank_account_number = profile.bank_account_number if profile else ''
    bank_account_name = (profile.bank_account_name or reseller.full_name) if profile else reseller.full_name

    items: list[dict] = []
    gross_sales = Decimal('0.00')
    wholesale_cost = Decimal('0.00')
    deductions = Decimal('0.00')
    promo_bonuses = Decimal('0.00')
    total_commission = Decimal('0.00')
    earned_points = 0

    for sale in sales:
        completed_ts = sale.completed_at or sale.created_at
        local_dt = timezone.localtime(completed_ts)
        pkg_fee = Decimal(sale.packaging_fee or 0).quantize(Decimal('0.01'))
        selling_total = (sale.unit_price * sale.quantity).quantize(Decimal('0.01'))
        cost_total = (sale.wholesale_price * sale.quantity).quantize(Decimal('0.01'))
        delivery_cost = sale.delivery_fee if sale.delivery_fee_payer == 'reseller' else Decimal('0.00')
        deduction_total = (sale.additional_expense + delivery_cost + pkg_fee).quantize(Decimal('0.01'))
        promo_bonus = _reseller_promo_bonus(sale)
        commission_amount = Decimal(sale.reseller_earning).quantize(Decimal('0.01'))
        pts = int(sale.points_earned or 0)

        gross_sales += selling_total
        wholesale_cost += cost_total
        deductions += deduction_total
        promo_bonuses += promo_bonus
        total_commission += commission_amount
        earned_points += pts

        items.append({
            'sale': sale,
            'sale_date': local_dt.date(),
            'completed_at_snapshot': completed_ts,
            'product_name_snapshot': sale.product_name_snapshot,
            'product_code_snapshot': sale.product_code_snapshot,
            'quantity': sale.quantity,
            'selling_total': selling_total,
            'cost_total': cost_total,
            'deduction_total': deduction_total,
            'promotion_bonus': promo_bonus,
            'commission_amount': commission_amount,
            'points_earned': pts,
            'packaging_summary': _summarize_packaging(sale),
        })

    bonus_points = cfg_bonus_points if (len(items) > 0 and cfg_bonus_points > 0 and earned_points >= cfg_min_points) else 0
    total_weekly_points = earned_points + bonus_points

    rendered = render_weekly_commission_message(
        period_start=period_start,
        period_end=period_end,
        items=items,
        total_commission=total_commission,
        earned_points=earned_points,
        bonus_points=bonus_points,
        total_weekly_points=total_weekly_points,
        bank_account_number=bank_account_number,
        bank_account_name=bank_account_name,
        bank_name=bank_name,
    )

    return {
        'items': items,
        'sales_count': len(items),
        'gross_sales_total': gross_sales,
        'wholesale_cost_total': wholesale_cost,
        'deductions_total': deductions,
        'promotion_bonus_total': promo_bonuses,
        'total_commission': total_commission,
        'earned_points': earned_points,
        'bonus_points': bonus_points,
        'total_weekly_points': total_weekly_points,
        'bank_name': bank_name,
        'bank_account_number': bank_account_number,
        'bank_account_name': bank_account_name,
        'rendered_message': rendered,
    }


def _write_report_contents(report: WeeklyCommissionReport, payload: dict, *, status_override: str | None = None) -> WeeklyCommissionReport:
    report.sales_count = payload['sales_count']
    report.gross_sales_total = payload['gross_sales_total']
    report.wholesale_cost_total = payload['wholesale_cost_total']
    report.deductions_total = payload['deductions_total']
    report.promotion_bonus_total = payload['promotion_bonus_total']
    report.total_commission = payload['total_commission']
    report.earned_points = payload['earned_points']
    report.bonus_points = payload['bonus_points']
    report.total_weekly_points = payload['total_weekly_points']
    report.bank_name = payload['bank_name']
    report.bank_account_number = payload['bank_account_number']
    report.bank_account_name = payload['bank_account_name']
    report.rendered_message = payload['rendered_message']
    if status_override is not None:
        report.status = status_override
    report.save()

    report.items.all().delete()
    WeeklyCommissionReportItem.objects.bulk_create([
        WeeklyCommissionReportItem(report=report, **item) for item in payload['items']
    ])
    return report


@transaction.atomic
def get_or_generate_commission_report(
    *,
    organization,
    reseller: User,
    period_start: date | None = None,
    period_end: date | None = None,
    refresh: bool = False,
) -> WeeklyCommissionReport:
    if reseller.organization_id != organization.id or reseller.role != User.Role.RESELLER:
        raise DomainError('Weekly commission reports can only be generated for organization resellers.')

    p_start, p_end, wk = resolve_week_bounds(period_start, period_end)
    existing = (
        WeeklyCommissionReport.objects.select_for_update()
        .filter(organization=organization, reseller=reseller, week_key=wk, is_latest=True)
        .first()
    )

    if existing is not None:
        # Sent reports are strictly frozen; callers must use controlled revision.
        if existing.status == WeeklyCommissionReport.Status.SENT:
            return existing
        if not refresh and existing.status == WeeklyCommissionReport.Status.FAILED:
            return existing
        payload = _compute_snapshot_payload(
            organization=organization,
            reseller=reseller,
            period_start=p_start,
            period_end=p_end,
        )
        new_status = WeeklyCommissionReport.Status.READY if payload['sales_count'] > 0 else WeeklyCommissionReport.Status.DRAFT
        if (
            existing.status == new_status
            and existing.sales_count == payload['sales_count']
            and existing.total_commission == payload['total_commission']
            and existing.earned_points == payload['earned_points']
            and existing.bonus_points == payload['bonus_points']
            and existing.rendered_message == payload['rendered_message']
        ):
            return existing
        return _write_report_contents(existing, payload, status_override=new_status)

    payload = _compute_snapshot_payload(
        organization=organization,
        reseller=reseller,
        period_start=p_start,
        period_end=p_end,
    )
    new_status = WeeklyCommissionReport.Status.READY if payload['sales_count'] > 0 else WeeklyCommissionReport.Status.DRAFT
    report = WeeklyCommissionReport.objects.create(
        organization=organization,
        reseller=reseller,
        week_key=wk,
        period_start=p_start,
        period_end=p_end,
        revision_number=1,
        is_latest=True,
        status=new_status,
    )
    return _write_report_contents(report, payload)


@transaction.atomic
def revise_commission_report(*, report: WeeklyCommissionReport, user: User, reason: str) -> WeeklyCommissionReport:
    """Create a controlled next revision while leaving submitted history untouched."""
    report = WeeklyCommissionReport.objects.select_for_update(of=('self',)).select_related('reseller', 'organization').get(id=report.id)
    if not report.is_latest:
        raise ConflictError('Only the latest revision of a report can be revised.')
    clean_reason = (reason or '').strip()
    if len(clean_reason) < 3:
        raise DomainError('Please provide a clear reason for revising this weekly report.')

    report.is_latest = False
    if report.status == WeeklyCommissionReport.Status.SENT:
        report.reconciliation_status = WeeklyCommissionReport.ReconciliationStatus.REVISED
        report.reconciliation_notes = clean_reason
        report.reconciled_by = user
        report.reconciled_at = timezone.now()
    report.save()

    payload = _compute_snapshot_payload(
        organization=report.organization,
        reseller=report.reseller,
        period_start=report.period_start,
        period_end=report.period_end,
    )
    next_status = WeeklyCommissionReport.Status.READY if payload['sales_count'] > 0 else WeeklyCommissionReport.Status.DRAFT
    new_report = WeeklyCommissionReport.objects.create(
        organization=report.organization,
        reseller=report.reseller,
        week_key=report.week_key,
        period_start=report.period_start,
        period_end=report.period_end,
        revision_number=report.revision_number + 1,
        parent_report=report,
        is_latest=True,
        revision_reason=clean_reason,
        status=next_status,
    )
    _write_report_contents(new_report, payload)

    log_audit(
        organization=report.organization,
        user=user,
        action='commission_report.revised',
        entity_type='WeeklyCommissionReport',
        entity_id=str(new_report.id),
        before_data={'parent_report_id': str(report.id), 'revision': report.revision_number},
        after_data={'revision': new_report.revision_number, 'total_commission': str(new_report.total_commission)},
        reason=clean_reason,
    )
    return new_report


def compute_live_reconciliation(report: WeeklyCommissionReport) -> dict:
    """Compare a frozen commission report snapshot against current live DB sales."""
    payload = _compute_snapshot_payload(
        organization=report.organization,
        reseller=report.reseller,
        period_start=report.period_start,
        period_end=report.period_end,
    )
    commission_diff = (payload['total_commission'] - report.total_commission).quantize(Decimal('0.01'))
    points_diff = payload['earned_points'] - report.earned_points
    has_drift = (
        payload['sales_count'] != report.sales_count
        or commission_diff != Decimal('0.00')
        or points_diff != 0
        or payload['bonus_points'] != report.bonus_points
    )
    return {
        'live_sales_count': payload['sales_count'],
        'live_total_commission': str(payload['total_commission']),
        'live_earned_points': payload['earned_points'],
        'live_bonus_points': payload['bonus_points'],
        'live_total_weekly_points': payload['total_weekly_points'],
        'commission_difference': str(commission_diff),
        'points_difference': points_diff,
        'has_drift': has_drift,
    }


@transaction.atomic
def reconcile_commission_report(
    *,
    report: WeeklyCommissionReport,
    user: User,
    reconciliation_status: str,
    notes: str = '',
) -> WeeklyCommissionReport:
    report = WeeklyCommissionReport.objects.select_for_update(of=('self',)).select_related('reseller', 'organization').get(id=report.id)
    report.reconciliation_status = reconciliation_status
    report.reconciliation_notes = notes.strip()
    report.reconciled_by = user
    report.reconciled_at = timezone.now()
    report.save(update_fields=['reconciliation_status', 'reconciliation_notes', 'reconciled_by', 'reconciled_at', 'updated_at'])

    log_audit(
        organization=report.organization,
        user=user,
        action='commission_report.reconciled',
        entity_type='WeeklyCommissionReport',
        entity_id=str(report.id),
        after_data={'reconciliation_status': reconciliation_status, 'notes': report.reconciliation_notes},
        reason=report.reconciliation_notes,
    )
    return report


def submit_commission_report(
    *,
    report: WeeklyCommissionReport,
    destination: str,
    actor: User,
) -> WeeklyCommissionReport:
    """Send a weekly commission report to the owner group and/or owner private chat.

    Prevents duplicate submissions of the same report revision and guarantees failed
    Telegram deliveries are accurately persisted rather than rolled back.
    """
    if destination not in (
        WeeklyCommissionReport.Destination.OWNER_USERNAME,
        WeeklyCommissionReport.Destination.OWNER_GROUP,
        WeeklyCommissionReport.Destination.OWNER_PRIVATE,
        WeeklyCommissionReport.Destination.BOTH,
    ):
        raise DomainError('Choose a valid Telegram destination (owner-username, owner-group, owner-private, or both).')

    # Phase 1: Atomically lock the report, check duplicate send, refresh unsent draft contents
    with transaction.atomic():
        locked = (
            WeeklyCommissionReport.objects.select_for_update(of=('self',))
            .select_related('organization', 'reseller')
            .get(id=report.id)
        )
        if not locked.is_latest:
            raise ConflictError('This report revision is superseded. Submit the latest revision instead.')
        if locked.status == WeeklyCommissionReport.Status.SENT:
            raise ConflictError('This weekly commission report has already been submitted to Telegram.')
        if (locked.delivery_result or {}).get('in_progress'):
            raise ConflictError('Submission is already in progress. Please wait.')

        # Refresh draft/ready/failed snapshot right before sending so latest bank details & completed sales are current
        payload = _compute_snapshot_payload(
            organization=locked.organization,
            reseller=locked.reseller,
            period_start=locked.period_start,
            period_end=locked.period_end,
        )
        _write_report_contents(locked, payload)
        locked.delivery_result = {'in_progress': True}
        locked.save(update_fields=['delivery_result', 'updated_at'])

    # Phase 2: Execute external Telegram calls cleanly outside rollback transactions
    org = locked.organization
    org_settings = OrganizationSettings.objects.filter(organization=org).first()
    bot_username = getattr(django_settings, 'TELEGRAM_BOT_USERNAME', '') or ''
    header_tag = f'From: {locked.reseller.full_name} ({locked.week_key} · Rev {locked.revision_number})\n\n'
    text_to_send = header_tag + locked.rendered_message

    results: dict = {}
    errors: list[str] = []

    try:
        if destination == WeeklyCommissionReport.Destination.OWNER_USERNAME:
            owner_username = ((org_settings.telegram_owner_username if org_settings else '') or 'Aben14i').strip().lstrip('@')
            if not owner_username:
                err = 'Owner Telegram username is not configured in Settings.'
                results['owner_username'] = {'ok': False, 'error': err}
                errors.append(err)
            else:
                redirect_url = f'https://t.me/{owner_username}?text={quote(locked.rendered_message)}'
                results['owner_username'] = {
                    'ok': True,
                    'username': owner_username,
                    'redirect_url': redirect_url,
                }

        if destination in (WeeklyCommissionReport.Destination.OWNER_GROUP, WeeklyCommissionReport.Destination.BOTH):
            group_id = (org_settings.telegram_owner_group_id if org_settings else '').strip()
            if not group_id:
                err = 'Owner Telegram group chat ID is not configured in Settings. Ask the owner to add the bot to the group, run /chatid, and save the Group Chat ID in Settings.'
                results['owner_group'] = {'ok': False, 'error': err}
                errors.append(err)
            else:
                perm = inspect_telegram_chat_permissions(chat_id=group_id)
                if not perm.get('can_send_messages'):
                    err = perm.get('detail') or 'Bot does not have permission to send messages in the owner Telegram group.'
                    results['owner_group'] = {'ok': False, 'permission_check': perm, 'error': err}
                    errors.append(err)
                else:
                    res_group = send_telegram_message_detailed(chat_id=group_id, text=text_to_send, parse_mode=None)
                    results['owner_group'] = {**res_group, 'chat_title': perm.get('chat_title', '')}
                    if not res_group.get('ok'):
                        errors.append(f"Owner group delivery failed: {res_group.get('error')}")

        if destination in (WeeklyCommissionReport.Destination.OWNER_PRIVATE, WeeklyCommissionReport.Destination.BOTH):
            owners = list(
                User.objects.filter(organization=org, role=User.Role.OWNER, is_active=True)
                .select_related('telegram_identity')
                .order_by('date_joined')
            )
            linked_owner = next((o for o in owners if hasattr(o, 'telegram_identity')), None)
            bot_hint = f'@{bot_username.lstrip("@")}' if bot_username else 'the Telegram bot'
            if not linked_owner:
                err = (
                    f'Owner has not linked their Telegram account or started {bot_hint} yet. '
                    f'Telegram bots cannot start private chats first — ask the owner to send /start to {bot_hint} and link Telegram in Profile/Settings.'
                )
                results['owner_private'] = {'ok': False, 'error': err}
                errors.append(err)
            else:
                target_chat = linked_owner.telegram_identity.chat_id or linked_owner.telegram_identity.telegram_user_id
                res_priv = send_telegram_message_detailed(
                    chat_id=target_chat,
                    text=text_to_send,
                    parse_mode=None,
                )
                if res_priv.get('ok') and not linked_owner.telegram_identity.chat_id:
                    linked_owner.telegram_identity.chat_id = target_chat
                    linked_owner.telegram_identity.save(update_fields=['chat_id', 'updated_at'])
                if not res_priv.get('ok') and ('initiate' in (res_priv.get('error') or '').lower() or res_priv.get('status_code') == 403):
                    res_priv['error'] = (
                        f"{res_priv.get('error')}. The owner must send /start to {bot_hint} before the bot can DM them."
                    )
                results['owner_private'] = res_priv
                if not res_priv.get('ok'):
                    errors.append(f"Owner private delivery failed: {res_priv.get('error')}")
    except Exception as exc:  # pragma: no cover - defensive against unexpected external client failure
        errors.append(str(exc) or 'Unexpected failure communicating with Telegram.')
        results['unexpected_error'] = str(exc)

    # Phase 3: Persist final SENT or FAILED result atomically
    all_ok = len(errors) == 0 and bool(results)
    error_summary = ' | '.join(errors)

    with transaction.atomic():
        final_report = WeeklyCommissionReport.objects.select_for_update().get(id=locked.id)
        final_report.submission_destination = destination
        final_report.submitted_by = actor
        final_report.submitted_at = timezone.now()
        final_report.delivery_result = results
        final_report.delivery_error = error_summary
        final_report.status = WeeklyCommissionReport.Status.SENT if all_ok else WeeklyCommissionReport.Status.FAILED
        final_report.save(
            update_fields=[
                'submission_destination',
                'submitted_by',
                'submitted_at',
                'delivery_result',
                'delivery_error',
                'status',
                'updated_at',
            ]
        )
        log_audit(
            organization=org,
            user=actor,
            action='commission_report.submitted' if all_ok else 'commission_report.submit_failed',
            entity_type='WeeklyCommissionReport',
            entity_id=str(final_report.id),
            after_data={
                'destination': destination,
                'status': final_report.status,
                'total_commission': str(final_report.total_commission),
                'error': error_summary,
            },
        )
        if all_ok:
            emit_notification(
                organization=org,
                audience=Notification.Audience.OWNER,
                title='Weekly commission report received',
                body=(
                    f'{final_report.reseller.full_name} submitted {final_report.week_key} commission report '
                    f'({final_report.total_commission} ETB, {final_report.total_weekly_points} pts).'
                ),
                kind=Notification.Kind.INFO,
            )

    return WeeklyCommissionReport.objects.select_related('reseller', 'submitted_by', 'reconciled_by').prefetch_related('items').get(id=final_report.id)
