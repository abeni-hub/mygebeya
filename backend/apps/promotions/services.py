from datetime import datetime, time
from decimal import Decimal
from django.db.models import Sum
from django.utils import timezone

from apps.common.utils import week_key_of
from .matching import apply_price_discount, product_matches_target
from .models import Promotion, PromotionApplication


def _prior_period_quantity(*, promo: Promotion, organization, reseller, product, today) -> int:
    if reseller is None or promo.period_scope == Promotion.PeriodScope.PER_ORDER:
        return 0
    from apps.sales.models import Sale

    qs = Sale.objects.filter(organization=organization, reseller=reseller).exclude(
        status__in=[Sale.Status.CANCELLED, Sale.Status.RETURNED]
    )
    if promo.scope in (Promotion.Scope.SINGLE_PRODUCT, Promotion.Scope.PRODUCTS):
        qs = qs.filter(product_id__in=promo.products.values_list('id', flat=True))
    elif promo.scope == Promotion.Scope.CATEGORIES:
        all_prods = list(
            product.__class__.objects.filter(organization=organization).values(
                'id', 'category', 'brand', 'tags'
            )
        )
        matched_ids = [
            row['id']
            for row in all_prods
            if product_matches_target(
                product=type('_P', (), row)(),
                scope=Promotion.Scope.CATEGORIES,
                categories=promo.categories,
                brands=promo.brands,
                tags=promo.tags,
            )
        ]
        qs = qs.filter(product_id__in=matched_ids)

    if promo.period_scope == Promotion.PeriodScope.PER_DAY:
        qs = qs.filter(created_at__date=today)
    elif promo.period_scope == Promotion.PeriodScope.PER_WEEK:
        qs = qs.filter(week_key=week_key_of(today))
    elif promo.period_scope == Promotion.PeriodScope.PROMOTION_PERIOD:
        qs = qs.filter(created_at__date__gte=promo.start_date, created_at__date__lte=promo.end_date)

    return int(qs.aggregate(total=Sum('quantity'))['total'] or 0)


def is_promotion_active_at(promo: Promotion, local_now: datetime | None = None) -> bool:
    """Return True if promotion is active for the local date and optional Happy Hour time window."""
    if not promo.active:
        return False
    now_dt = timezone.localtime(local_now) if local_now is not None else timezone.localtime()
    today = now_dt.date()
    if not (promo.start_date <= today <= promo.end_date):
        return False

    start_t = promo.daily_start_time
    end_t = promo.daily_end_time
    if start_t is not None and end_t is not None:
        cur_hm = time(now_dt.hour, now_dt.minute)
        start_hm = time(start_t.hour, start_t.minute)
        end_hm = time(end_t.hour, end_t.minute)
        if start_hm <= end_hm:
            if not (start_hm <= cur_hm <= end_hm):
                return False
        else:
            # Overnight wrap-around window (e.g., 22:00 to 02:00)
            if not (cur_hm >= start_hm or cur_hm <= end_hm):
                return False
    return True


def _resolve_rule_for_product(*, promo: Promotion, product) -> tuple[str, Decimal, str] | None:
    if promo.scope == Promotion.Scope.CUSTOM_BUNDLE:
        rules = list(promo.rules.all())
        # Priority: explicit product rule first, then brand/tag/category in display_order
        ordered = [
            r for r in rules if r.target_type == 'product'
        ] + [
            r for r in rules if r.target_type != 'product'
        ]
        for rule in ordered:
            if rule.target_type == 'product' and rule.product_id == product.id:
                return rule.discount_type, rule.discount_value, product.name
            if rule.target_type == 'category' and rule.category and (
                product_matches_target(product=product, scope='categories', categories=[rule.category])
            ):
                return rule.discount_type, rule.discount_value, rule.category
            if rule.target_type == 'brand' and rule.brand and (
                product_matches_target(product=product, scope='categories', brands=[rule.brand])
            ):
                return rule.discount_type, rule.discount_value, rule.brand
            if rule.target_type == 'tag' and rule.source_tag and (
                product_matches_target(product=product, scope='categories', tags=[rule.source_tag])
            ):
                return rule.discount_type, rule.discount_value, rule.source_tag
        return None

    prod_ids = {p.id for p in promo.products.all()}
    applies = product_matches_target(
        product=product,
        scope=promo.scope,
        product_ids=prod_ids,
        categories=promo.categories,
        brands=promo.brands,
        tags=promo.tags,
    )
    if not applies:
        return None
    return promo.discount_type, promo.discount_value, promo.name


def resolve_active_customer_promo_for_product(
    *,
    product,
    promos=None,
    local_now: datetime | None = None,
) -> dict | None:
    """Resolve the best live customer discount / Happy Hour promotion for a product without mutating base price."""
    now_dt = timezone.localtime(local_now) if local_now is not None else timezone.localtime()
    today = now_dt.date()

    if promos is None:
        promos = list(
            Promotion.objects.filter(
                organization_id=product.organization_id,
                audience=Promotion.Audience.CUSTOMER_DISCOUNT,
                active=True,
                start_date__lte=today,
                end_date__gte=today,
            ).prefetch_related('products', 'rules')
        )

    base_price = product.effective_selling_price
    best: dict | None = None
    best_price: Decimal | None = None

    for promo in promos:
        if promo.audience != Promotion.Audience.CUSTOMER_DISCOUNT:
            continue
        if not is_promotion_active_at(promo, now_dt):
            continue
        matched = _resolve_rule_for_product(promo=promo, product=product)
        if matched is None:
            continue
        dtype, dval, rule_label = matched
        if dtype == Promotion.DiscountType.NONE:
            continue
        discounted, savings = apply_price_discount(
            base_price=base_price,
            discount_type=dtype,
            discount_value=Decimal(dval or 0),
        )
        if best is None or best_price is None or discounted < best_price:
            best_price = discounted
            best = {
                'id': str(promo.id),
                'name': promo.name,
                'scope': promo.scope,
                'discount_type': dtype,
                'discount_value': f'{Decimal(dval or 0):.2f}',
                'original_price': f'{base_price:.2f}',
                'discounted_price': f'{discounted:.2f}',
                'savings_amount': f'{savings:.2f}',
                'is_happy_hour': bool(promo.daily_start_time and promo.daily_end_time),
                'daily_start_time': promo.daily_start_time.strftime('%H:%M') if promo.daily_start_time else None,
                'daily_end_time': promo.daily_end_time.strftime('%H:%M') if promo.daily_end_time else None,
                'rule_label': rule_label,
            }

    return best


def evaluate_customer_discount_for_sale(*, organization, product, quantity: int, sale_dt=None) -> dict | None:
    """Return active customer promo pricing details for a sale line item, or None."""
    now_dt = timezone.localtime(sale_dt) if sale_dt is not None else timezone.localtime()
    promos = list(
        Promotion.objects.filter(
            organization=organization,
            audience=Promotion.Audience.CUSTOMER_DISCOUNT,
            active=True,
            start_date__lte=now_dt.date(),
            end_date__gte=now_dt.date(),
        ).prefetch_related('products', 'rules')
    )
    info = resolve_active_customer_promo_for_product(product=product, promos=promos, local_now=now_dt)
    if not info:
        return None
    savings_per_unit = Decimal(info['savings_amount'])
    discounted_unit = Decimal(info['discounted_price'])
    total_discount = (savings_per_unit * quantity).quantize(Decimal('0.01'))
    return {
        **info,
        'discounted_unit_decimal': discounted_unit,
        'savings_per_unit_decimal': savings_per_unit,
        'total_discount_decimal': total_discount,
        'snapshot': {
            'promotion_id': info['id'],
            'promotion_name': info['name'],
            'audience': Promotion.Audience.CUSTOMER_DISCOUNT,
            'discount_type': info['discount_type'],
            'discount_value': info['discount_value'],
            'original_unit_price': info['original_price'],
            'discounted_unit_price': info['discounted_price'],
            'per_unit_savings': info['savings_amount'],
            'discount_amount': str(total_discount),
            'is_happy_hour': info['is_happy_hour'],
        },
    }


def evaluate_promotions_for_sale(
    *,
    organization,
    product,
    quantity: int,
    sale_date=None,
    sale_dt=None,
    reseller=None,
):
    """Evaluate active tier promotions (reseller-incentive / owner-price-reduction) and return (reseller_bonus, owner_reduction, snapshots)."""
    now_dt = timezone.localtime(sale_dt) if sale_dt is not None else timezone.localtime()
    today = sale_date or now_dt.date()
    promos = (
        Promotion.objects.filter(
            organization=organization,
            active=True,
            start_date__lte=today,
            end_date__gte=today,
        )
        .exclude(audience=Promotion.Audience.CUSTOMER_DISCOUNT)
        .prefetch_related('tiers', 'products')
    )

    reseller_bonus = Decimal('0.00')
    owner_reduction = Decimal('0.00')
    snapshots = []

    for promo in promos:
        if promo.daily_start_time and promo.daily_end_time and sale_date is None:
            if not is_promotion_active_at(promo, now_dt):
                continue

        prod_ids = {p.id for p in promo.products.all()}
        applies = product_matches_target(
            product=product,
            scope=promo.scope,
            product_ids=prod_ids,
            categories=promo.categories,
            brands=promo.brands,
            tags=promo.tags,
        )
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
