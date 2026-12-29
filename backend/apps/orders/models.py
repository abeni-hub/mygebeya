from decimal import Decimal
from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.common.models import TimeStampedUUIDModel
from apps.common.utils import generate_code


class CustomerInterest(TimeStampedUUIDModel):
    """Non-blocking inquiry record; never reserves or mutates stock."""

    organization = models.ForeignKey('organizations.Organization', on_delete=models.CASCADE, related_name='interests')
    product = models.ForeignKey('inventory.Product', on_delete=models.CASCADE, related_name='interests')
    reseller = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='interests')
    customer_name = models.CharField(max_length=150, blank=True, default='')
    customer_phone = models.CharField(max_length=32, blank=True, default='')
    note = models.TextField(blank=True, default='')


class Reservation(TimeStampedUUIDModel):
    class Status(models.TextChoices):
        PENDING = 'pending', 'Pending'
        APPROVED = 'approved', 'Approved'
        REJECTED = 'rejected', 'Rejected'
        EXPIRED = 'expired', 'Expired'
        CANCELLED = 'cancelled', 'Cancelled'
        CONVERTED = 'converted', 'Converted to order'

    organization = models.ForeignKey('organizations.Organization', on_delete=models.CASCADE, related_name='reservations')
    product = models.ForeignKey('inventory.Product', on_delete=models.CASCADE, related_name='reservations')
    branch = models.ForeignKey('branches.Branch', on_delete=models.CASCADE, related_name='reservations')
    reseller = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='reservations')
    quantity = models.PositiveIntegerField()
    customer_name = models.CharField(max_length=150, blank=True, default='')
    customer_phone = models.CharField(max_length=32, blank=True, default='')
    note = models.TextField(blank=True, default='')
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING, db_index=True)
    requested_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField(db_index=True)
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='approved_reservations'
    )
    cancelled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='cancelled_reservations'
    )

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.CheckConstraint(condition=Q(quantity__gte=1), name='chk_reservation_qty_pos'),
        ]


class Order(TimeStampedUUIDModel):
    class OrderStatus(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        RESERVATION_PENDING = 'reservation-pending', 'Reservation pending'
        RESERVED = 'reserved', 'Reserved'
        CONFIRMED = 'confirmed', 'Confirmed'
        AWAITING_PICKUP = 'awaiting-pickup', 'Awaiting pickup'
        AWAITING_DISPATCH = 'awaiting-dispatch', 'Awaiting dispatch'
        DISPATCHED = 'dispatched', 'Dispatched'
        COMPLETED = 'completed', 'Completed'
        CANCELLED = 'cancelled', 'Cancelled'
        DELIVERY_FAILED = 'delivery-failed', 'Delivery failed'
        RETURN_PENDING = 'return-pending', 'Return pending'
        RETURNED = 'returned', 'Returned'

    class PaymentStatus(models.TextChoices):
        UNPAID = 'unpaid', 'Unpaid'
        PARTIAL = 'partial', 'Partial'
        PAID = 'paid', 'Paid'
        REFUNDED = 'refunded', 'Refunded'

    class SalesChannel(models.TextChoices):
        RESELLER_DIRECT = 'reseller-direct', 'Reseller Telegram / Online'
        IN_SHOP_ASSISTED = 'in-shop-assisted', 'In-Shop Assisted Sale'
        DIRECT_SHOP = 'direct-shop', 'Direct Shop Sale'

    organization = models.ForeignKey('organizations.Organization', on_delete=models.CASCADE, related_name='orders')
    code = models.CharField(max_length=40, unique=True)
    reseller = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='orders'
    )
    assisted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='assisted_orders'
    )
    sales_channel = models.CharField(
        max_length=24, choices=SalesChannel.choices, default=SalesChannel.RESELLER_DIRECT, db_index=True
    )
    branch = models.ForeignKey('branches.Branch', on_delete=models.CASCADE, related_name='orders')
    reservation = models.ForeignKey(Reservation, on_delete=models.SET_NULL, null=True, blank=True, related_name='orders')
    customer_name = models.CharField(max_length=150, blank=True, default='')
    customer_phone = models.CharField(max_length=32, blank=True, default='')
    customer_address = models.CharField(max_length=255, blank=True, default='')
    customer_reference = models.TextField(blank=True, default='')
    order_status = models.CharField(max_length=24, choices=OrderStatus.choices, default=OrderStatus.CONFIRMED, db_index=True)
    delivery_status = models.CharField(max_length=24, default='pending')
    payment_status = models.CharField(max_length=16, choices=PaymentStatus.choices, default=PaymentStatus.UNPAID)

    class Meta:
        ordering = ['-created_at']

    def save(self, *args, **kwargs):
        if not self.code:
            self.code = generate_code('ORD')
        super().save(*args, **kwargs)


class OrderItem(TimeStampedUUIDModel):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name='items')
    product = models.ForeignKey(
        'inventory.Product', on_delete=models.PROTECT, null=True, blank=True, related_name='order_items'
    )
    product_name_snapshot = models.CharField(max_length=255)
    product_code_snapshot = models.CharField(max_length=40)
    wholesale_price_snapshot = models.DecimalField(max_digits=12, decimal_places=2)
    unit_price = models.DecimalField(max_digits=12, decimal_places=2)
    points_per_unit_snapshot = models.PositiveIntegerField(default=0)
    quantity = models.PositiveIntegerField()
    selected_options = models.JSONField(default=list, blank=True)
    packaging_notes = models.TextField(blank=True, default='')
    packaging_fee = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(quantity__gte=1), name='chk_order_item_qty_pos'),
        ]
