from decimal import Decimal
from django.db.models import Sum
from django.utils import timezone

from apps.common.utils import week_key_of
from .models import Promotion, PromotionApplication


def _prior_period_quantity(*, promo: Promotion, organization, reseller, product, today) -> int:
    if reseller is None or promo.period_scope == Promotion.PeriodScope.PER_ORDER:
        return 0
    from apps.sales.models import Sale

    qs = Sale.objects.filter(organization=organization, reseller=reseller).exclude(
        status__in=[Sale.Status.CANCELLED, Sale.Status.RETURNED]
    )
    if promo.scope == Promotion.Scope.PRODUCTS:
        qs = qs.filter(product_id__in=promo.products.values_list('id', flat=True))
    else:
        qs = qs.filter(product__category__in=(promo.categories or []))

    if promo.period_scope == Promotion.PeriodScope.PER_DAY:
        qs = qs.filter(created_at__date=today)
    elif promo.period_scope == Promotion.PeriodScope.PER_WEEK:
        qs = qs.filter(week_key=week_key_of(today))
    elif promo.period_scope == Promotion.PeriodScope.PROMOTION_PERIOD:
        qs = qs.filter(created_at__date__gte=promo.start_date, created_at__date__lte=promo.end_date)

    return int(qs.aggregate(total=Sum('quantity'))['total'] or 0)


def evaluate_promotions_for_sale(*, organization, product, quantity: int, sale_date=None, reseller=None):
    """Evaluate active promotions for a sale and return (reseller_bonus, owner_reduction, snapshots)."""
    today = sale_date or timezone.localdate()
    promos = (
        Promotion.objects.filter(
            organization=organization,
            active=True,
            start_date__lte=today,
            end_date__gte=today,
        )
        .prefetch_related('tiers', 'products')
    )

    reseller_bonus = Decimal('0.00')
    owner_reduction = Decimal('0.00')
    snapshots = []

    for promo in promos:
        applies = False
        if promo.scope == Promotion.Scope.PRODUCTS:
            applies = promo.products.filter(id=product.id).exists()
        elif promo.scope == Promotion.Scope.CATEGORIES:
            applies = product.category in (promo.categories or [])

        if not applies:
            continue

        prior_qty = _prior_period_quantity(
            promo=promo,
            organization=organization,
            reseller=reseller,
            product=product,
            today=today,
        )
        effective_qty = prior_qty + quantity
        if effective_qty < promo.min_quantity:
            continue

        matched_tier = None
        for tier in promo.tiers.all():
            if effective_qty >= tier.min_qty and (tier.max_qty is None or effective_qty <= tier.max_qty):
                matched_tier = tier
                break

        if not matched_tier:
            continue

        amount = matched_tier.discount * quantity if promo.per_item else matched_tier.discount
        if promo.audience == Promotion.Audience.RESELLER_INCENTIVE:
            reseller_bonus += amount
        else:
            owner_reduction += amount

        snapshots.append({
            'promotion_id': str(promo.id),
            'promotion_name': promo.name,
            'audience': promo.audience,
            'per_item': promo.per_item,
            'tier_discount': str(matched_tier.discount),
            'discount_amount': str(amount),
        })

    return reseller_bonus, owner_reduction, snapshots


def record_promotion_applications(*, sale, snapshots: list[dict]) -> None:
    for snap in snapshots:
        PromotionApplication.objects.get_or_create(
            promotion_id=snap['promotion_id'],
            sale=sale,
            defaults={
                'discount_amount': Decimal(snap['discount_amount']),
                'audience': snap['audience'],
                'snapshot': snap,
            },
        )
