from decimal import Decimal
from django.db import models
from django.db.models import Q

from apps.common.models import TimeStampedUUIDModel


class Promotion(TimeStampedUUIDModel):
    class Scope(models.TextChoices):
        PRODUCTS = 'products', 'Specific products'
        CATEGORIES = 'categories', 'Categories'

    class Audience(models.TextChoices):
        RESELLER_INCENTIVE = 'reseller-incentive', 'Reseller incentive'
        OWNER_PRICE_REDUCTION = 'owner-price-reduction', 'Reduction in amount payable to owner'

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
    scope = models.CharField(max_length=20, choices=Scope.choices, default=Scope.PRODUCTS)
    products = models.ManyToManyField('inventory.Product', blank=True, related_name='promotions')
    categories = models.JSONField(default=list, blank=True)
    min_quantity = models.PositiveIntegerField(default=1)
    per_item = models.BooleanField(default=True)
    period_scope = models.CharField(max_length=24, choices=PeriodScope.choices, default=PeriodScope.PER_ORDER)
    audience = models.CharField(max_length=28, choices=Audience.choices, default=Audience.RESELLER_INCENTIVE)
    active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ['-start_date', 'name']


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
