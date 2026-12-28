from decimal import Decimal


def normalize_str_list(values) -> list[str]:
    """Return stripped, case-preserving unique strings."""
    if not values:
        return []
    seen: set[str] = set()
    out: list[str] = []
    for raw in values:
        cleaned = str(raw or '').strip()
        if not cleaned:
            continue
        key = cleaned.lower()
        if key in seen:
            continue
        seen.add(key)
        out.append(cleaned)
    return out


def product_matches_target(
    *,
    product,
    scope: str,
    product_ids: set[str] | list[str] | None = None,
    categories: list[str] | None = None,
    brands: list[str] | None = None,
    tags: list[str] | None = None,
) -> bool:
    """Match a Product against promotion/challenge targeting rules."""
    if scope == 'all':
        return True

    pid_set = {str(pid) for pid in (product_ids or []) if pid}
    if scope in ('single-product', 'products'):
        return str(product.id) in pid_set

    if scope == 'categories':
        cat_set = {str(c).strip().lower() for c in (categories or []) if str(c).strip()}
        brand_set = {str(b).strip().lower() for b in (brands or []) if str(b).strip()}
        tag_set = {str(t).strip().lower() for t in (tags or []) if str(t).strip()}

        prod_cat = (getattr(product, 'category', '') or '').strip().lower()
        prod_brand = (getattr(product, 'brand', '') or '').strip().lower()
        prod_tags = {str(t).strip().lower() for t in (getattr(product, 'tags', None) or []) if str(t).strip()}

        if cat_set and prod_cat and prod_cat in cat_set:
            return True
        if brand_set and prod_brand and prod_brand in brand_set:
            return True
        if tag_set:
            if prod_tags & tag_set:
                return True
            if prod_brand and prod_brand in tag_set:
                return True
            if prod_cat and prod_cat in tag_set:
                return True
        return False

    return False


def apply_price_discount(
    *,
    base_price: Decimal,
    discount_type: str,
    discount_value: Decimal,
) -> tuple[Decimal, Decimal]:
    """Return (discounted_unit_price, per_unit_savings) quantized to 0.01."""
    base = max(Decimal('0.00'), Decimal(base_price or 0).quantize(Decimal('0.01')))
    val = max(Decimal('0.00'), Decimal(discount_value or 0).quantize(Decimal('0.01')))

    if discount_type == 'fixed-off':
        discounted = max(Decimal('0.00'), (base - val).quantize(Decimal('0.01')))
    elif discount_type == 'percent-off':
        pct = min(Decimal('100.00'), val)
        savings = (base * pct / Decimal('100.00')).quantize(Decimal('0.01'))
        discounted = max(Decimal('0.00'), (base - savings).quantize(Decimal('0.01')))
    elif discount_type == 'override-price':
        discounted = val
    else:
        discounted = base

    savings_actual = max(Decimal('0.00'), (base - discounted).quantize(Decimal('0.01')))
    return discounted, savings_actual
