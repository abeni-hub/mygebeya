from decimal import Decimal
from django.db import models
from django.db.models import Q

from apps.common.models import TimeStampedUUIDModel


class Promotion(TimeStampedUUIDModel):
    class Scope(models.TextChoices):
        SINGLE_PRODUCT = 'single-product', 'Single product'
        PRODUCTS = 'products', 'Specific products'
        CATEGORIES = 'categories', 'Category / Brand / Tag'
        CUSTOM_BUNDLE = 'custom-bundle', 'Multi-product custom bundle'

    class Audience(models.TextChoices):
        CUSTOMER_DISCOUNT = 'customer-discount', 'Customer discount / Happy Hour'
        RESELLER_INCENTIVE = 'reseller-incentive', 'Reseller incentive'
        OWNER_PRICE_REDUCTION = 'owner-price-reduction', 'Reduction in amount payable to owner'

    class DiscountType(models.TextChoices):
        NONE = 'none', 'None (use quantity tiers)'
        FIXED_OFF = 'fixed-off', 'Fixed amount off'
        PERCENT_OFF = 'percent-off', 'Percentage off'
        OVERRIDE_PRICE = 'override-price', 'Fixed override price'

    class PeriodScope(models.TextChoices):
        PER_ORDER = 'per-order', 'Per order'
        PER_DAY = 'per-day', 'Per day'
        PER_WEEK = 'per-week', 'Per week'
        PROMOTION_PERIOD = 'promotion-period', 'Promotion period'

    organization = models.ForeignKey(
        'organizations.Organization',
        on_delete=models.CASCADE,
        related_name='promotions',
    )
    name = models.CharField(max_length=200)
    description = models.TextField(blank=True, default='')
    start_date = models.DateField(db_index=True)
    end_date = models.DateField(db_index=True)
    daily_start_time = models.TimeField(null=True, blank=True)
    daily_end_time = models.TimeField(null=True, blank=True)
    scope = models.CharField(max_length=20, choices=Scope.choices, default=Scope.PRODUCTS)
    products = models.ManyToManyField('inventory.Product', blank=True, related_name='promotions')
    categories = models.JSONField(default=list, blank=True)
    brands = models.JSONField(default=list, blank=True)
    tags = models.JSONField(default=list, blank=True)
    min_quantity = models.PositiveIntegerField(default=1)
    per_item = models.BooleanField(default=True)
    period_scope = models.CharField(max_length=24, choices=PeriodScope.choices, default=PeriodScope.PER_ORDER)
    audience = models.CharField(max_length=28, choices=Audience.choices, default=Audience.RESELLER_INCENTIVE)
    discount_type = models.CharField(max_length=20, choices=DiscountType.choices, default=DiscountType.NONE)
    discount_value = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ['-start_date', 'name']


class PromotionRule(TimeStampedUUIDModel):
    class TargetType(models.TextChoices):
        PRODUCT = 'product', 'Specific product'
        CATEGORY = 'category', 'Category'
        BRAND = 'brand', 'Brand'
        TAG = 'tag', 'Source tag'

    promotion = models.ForeignKey(Promotion, on_delete=models.CASCADE, related_name='rules')
    target_type = models.CharField(max_length=20, choices=TargetType.choices, default=TargetType.PRODUCT)
    product = models.ForeignKey(
        'inventory.Product',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='promotion_rules',
    )
    category = models.CharField(max_length=64, blank=True, default='')
    brand = models.CharField(max_length=120, blank=True, default='')
    source_tag = models.CharField(max_length=120, blank=True, default='')
    discount_type = models.CharField(
        max_length=20,
        choices=Promotion.DiscountType.choices,
        default=Promotion.DiscountType.FIXED_OFF,
    )
    discount_value = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    display_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ['display_order', 'created_at']
        constraints = [
            models.CheckConstraint(condition=Q(discount_value__gte=Decimal('0.00')), name='chk_promo_rule_val_nonneg'),
        ]


class DiscountTier(TimeStampedUUIDModel):
    promotion = models.ForeignKey(Promotion, on_delete=models.CASCADE, related_name='tiers')
    min_qty = models.PositiveIntegerField()
    max_qty = models.PositiveIntegerField(null=True, blank=True)
    discount = models.DecimalField(max_digits=12, decimal_places=2)

    class Meta:
        ordering = ['min_qty']
        constraints = [
            models.CheckConstraint(condition=Q(discount__gte=Decimal('0.00')), name='chk_tier_discount_nonneg'),
        ]


class PromotionApplication(TimeStampedUUIDModel):
    promotion = models.ForeignKey(Promotion, on_delete=models.CASCADE, related_name='applications')
    sale = models.ForeignKey('sales.Sale', on_delete=models.CASCADE, related_name='promotion_applications')
    discount_amount = models.DecimalField(max_digits=12, decimal_places=2)
    audience = models.CharField(max_length=28)
    snapshot = models.JSONField(default=dict)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['promotion', 'sale'], name='uniq_promotion_per_sale'),
        ]
