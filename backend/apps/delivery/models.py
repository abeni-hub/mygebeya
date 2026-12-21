from decimal import Decimal
from django.db import models
from django.db.models import Q

from apps.common.models import TimeStampedUUIDModel


class DeliveryZone(TimeStampedUUIDModel):
    organization = models.ForeignKey(
        'organizations.Organization',
        on_delete=models.CASCADE,
        related_name='delivery_zones',
    )
    name = models.CharField(max_length=150)
    name_am = models.CharField(max_length=150, blank=True, default='')
    sub_city = models.CharField(max_length=120, blank=True, default='')
    aliases = models.JSONField(default=list, blank=True)
    estimated_fee = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    notes = models.TextField(blank=True, default='')
    active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ['name']
        constraints = [
            models.CheckConstraint(condition=Q(estimated_fee__gte=Decimal('0.00')), name='chk_zone_fee_nonneg'),
        ]

    def __str__(self) -> str:
        return f'{self.name} ({self.estimated_fee} ETB)'


class DeliveryRecord(TimeStampedUUIDModel):
    class Method(models.TextChoices):
        PICKUP = 'pickup', 'Customer pickup'
        DELIVERY = 'delivery', 'Delivery'

    class FeeMethod(models.TextChoices):
        INCLUDED = 'included', 'Included in product price'
        SEPARATE = 'separate', 'Charged separately'
        CUSTOM = 'custom', 'Custom arrangement'

    class Payer(models.TextChoices):
        CUSTOMER = 'customer', 'Customer'
        RESELLER = 'reseller', 'Reseller'
        OWNER = 'owner', 'Owner'

    class Status(models.TextChoices):
        PENDING = 'pending', 'Pending'
        IN_TRANSIT = 'in-transit', 'In transit'
        DELIVERED = 'delivered', 'Delivered'
        FAILED = 'failed', 'Failed'
        RETURNED = 'returned', 'Returned'

    organization = models.ForeignKey(
        'organizations.Organization',
        on_delete=models.CASCADE,
        related_name='delivery_records',
    )
    order = models.OneToOneField(
        'orders.Order', on_delete=models.CASCADE, null=True, blank=True, related_name='delivery_record'
    )
    method = models.CharField(max_length=16, choices=Method.choices, default=Method.DELIVERY)
    fee_method = models.CharField(max_length=16, choices=FeeMethod.choices, default=FeeMethod.SEPARATE)
    estimated_fee = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    actual_fee = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    fee_collected = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    fee_payer = models.CharField(max_length=16, choices=Payer.choices, default=Payer.CUSTOMER)
    expense_bearer = models.CharField(max_length=16, choices=Payer.choices, default=Payer.RESELLER)
    zone = models.ForeignKey(DeliveryZone, on_delete=models.SET_NULL, null=True, blank=True, related_name='deliveries')
    driver_info = models.CharField(max_length=200, blank=True, default='')
    customer_phone = models.CharField(max_length=32, blank=True, default='')
    customer_address = models.CharField(max_length=255, blank=True, default='')
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING, db_index=True)
    failed_reason = models.TextField(blank=True, default='')
    notes = models.TextField(blank=True, default='')

    class Meta:
        ordering = ['-created_at']
