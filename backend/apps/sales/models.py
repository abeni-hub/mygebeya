from decimal import Decimal
from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.common.models import TimeStampedUUIDModel
from apps.common.utils import generate_code, week_key_of


class Sale(TimeStampedUUIDModel):
    class Status(models.TextChoices):
        PENDING_APPROVAL = 'pending-approval', 'Pending approval'
        COMPLETED = 'completed', 'Completed'
        CANCELLED = 'cancelled', 'Cancelled'
        RETURNED = 'returned', 'Returned'

    class SalesChannel(models.TextChoices):
        RESELLER_DIRECT = 'reseller-direct', 'Reseller Telegram / Online'
        IN_SHOP_ASSISTED = 'in-shop-assisted', 'In-Shop Assisted Sale'
        DIRECT_SHOP = 'direct-shop', 'Direct Shop Sale'

    organization = models.ForeignKey('organizations.Organization', on_delete=models.CASCADE, related_name='sales')
    code = models.CharField(max_length=40, unique=True)
    order = models.ForeignKey('orders.Order', on_delete=models.SET_NULL, null=True, blank=True, related_name='sales')
    product = models.ForeignKey(
        'inventory.Product', on_delete=models.PROTECT, null=True, blank=True, related_name='sales'
    )
    is_manual = models.BooleanField(default=False, db_index=True)
    branch = models.ForeignKey('branches.Branch', on_delete=models.PROTECT, related_name='sales')
    reseller = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name='sales'
    )
    assisted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='assisted_sales'
    )
    sales_channel = models.CharField(
        max_length=24, choices=SalesChannel.choices, default=SalesChannel.RESELLER_DIRECT, db_index=True
    )
    delivery_record = models.OneToOneField(
        'delivery.DeliveryRecord', on_delete=models.SET_NULL, null=True, blank=True, related_name='sale'
    )

    customer_name = models.CharField(max_length=150, blank=True, default='')
    customer_phone = models.CharField(max_length=32, blank=True, default='')
    customer_reference = models.TextField(blank=True, default='')
    quantity = models.PositiveIntegerField()

    # Historical snapshots
    product_name_snapshot = models.CharField(max_length=255)
    product_code_snapshot = models.CharField(max_length=40)
    buying_price = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    selling_price = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    wholesale_price = models.DecimalField(max_digits=12, decimal_places=2)
    unit_price = models.DecimalField(max_digits=12, decimal_places=2)
    points_per_unit = models.PositiveIntegerField(default=0)
    selected_options = models.JSONField(default=list, blank=True)
    packaging_notes = models.TextField(blank=True, default='')
    packaging_fee = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))

    # Delivery arrangement snapshot & additional deduction
    delivery_method = models.CharField(max_length=16, default='pickup')
    delivery_fee_method = models.CharField(max_length=16, default='separate')
    delivery_fee = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    delivery_fee_payer = models.CharField(max_length=16, default='customer')
    delivery_zone = models.ForeignKey(
        'delivery.DeliveryZone', on_delete=models.SET_NULL, null=True, blank=True, related_name='sales'
    )
    delivery_status = models.CharField(max_length=16, default='pending')
    additional_expense = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    expense_note = models.CharField(max_length=255, blank=True, default='')

    # Server-calculated financials
    reseller_earning = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    owner_due = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    owner_profit = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    promotion_discount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    promotion_snapshot = models.JSONField(default=list, blank=True)
    points_earned = models.PositiveIntegerField(default=0)

    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING_APPROVAL, db_index=True)
    week_key = models.CharField(max_length=16, db_index=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.CheckConstraint(condition=Q(quantity__gte=1), name='chk_sale_qty_pos'),
        ]

    def save(self, *args, **kwargs):
        if not self.code:
            self.code = generate_code('SL')
        if not self.week_key:
            self.week_key = week_key_of()
        super().save(*args, **kwargs)


class SaleUnit(TimeStampedUUIDModel):
    """Per-unit (piece-level) record of each individual item sold inside a Sale."""

    class Status(models.TextChoices):
        SOLD = 'sold', 'Sold'
        PENDING = 'pending', 'Pending completion'
        RETURNED = 'returned', 'Returned'
        CANCELLED = 'cancelled', 'Cancelled'

    organization = models.ForeignKey(
        'organizations.Organization', on_delete=models.CASCADE, related_name='sale_units'
    )
    sale = models.ForeignKey(Sale, on_delete=models.CASCADE, related_name='units')
    product = models.ForeignKey(
        'inventory.Product', on_delete=models.PROTECT, null=True, blank=True, related_name='sold_units'
    )
    branch = models.ForeignKey('branches.Branch', on_delete=models.PROTECT, related_name='sold_units')
    reseller = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='sold_units'
    )
    unit_number = models.PositiveIntegerField()
    piece_code = models.CharField(max_length=50, db_index=True)
    buyer_name = models.CharField(max_length=150, blank=True, default='')
    buyer_phone = models.CharField(max_length=32, blank=True, default='')
    sales_channel = models.CharField(
        max_length=24, choices=Sale.SalesChannel.choices, default=Sale.SalesChannel.RESELLER_DIRECT
    )
    buying_price = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    selling_price = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    customer_unit_price = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    owner_profit = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING, db_index=True)
    sold_at = models.DateTimeField(null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['-sold_at', '-created_at', 'unit_number']
        constraints = [
            models.UniqueConstraint(fields=['sale', 'unit_number'], name='uniq_sale_unit_number'),
        ]


class SaleReturn(TimeStampedUUIDModel):
    sale = models.ForeignKey(Sale, on_delete=models.CASCADE, related_name='returns')
    quantity = models.PositiveIntegerField()
    reason = models.TextField(blank=True, default='')
    physical_returned = models.BooleanField(default=False)
    inspected_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='inspected_returns'
    )
    inspected_at = models.DateTimeField(null=True, blank=True)
    stock_restored = models.BooleanField(default=False)
    earnings_reversed = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    points_reversed = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ['-created_at']
