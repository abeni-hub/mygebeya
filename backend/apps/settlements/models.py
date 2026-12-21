from decimal import Decimal
from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.common.models import TimeStampedUUIDModel


class Settlement(TimeStampedUUIDModel):
    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        APPROVED = 'approved', 'Approved'
        PARTIALLY_PAID = 'partially-paid', 'Partially paid'
        PAID = 'paid', 'Paid'

    organization = models.ForeignKey(
        'organizations.Organization',
        on_delete=models.CASCADE,
        related_name='settlements',
    )
    week_key = models.CharField(max_length=24, db_index=True)
    period_start = models.DateField()
    period_end = models.DateField()
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.DRAFT, db_index=True)
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='approved_settlements'
    )
    approved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-period_end', '-created_at']


class SettlementLine(TimeStampedUUIDModel):
    settlement = models.ForeignKey(Settlement, on_delete=models.CASCADE, related_name='lines')
    reseller = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='settlement_lines')
    sales_total = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    reseller_earnings = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    adjustments_total = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    paid_total = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    points_earned = models.PositiveIntegerField(default=0)
    sales_count = models.PositiveIntegerField(default=0)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['settlement', 'reseller'], name='uniq_settlement_reseller_line'),
        ]

    @property
    def total_payable(self) -> Decimal:
        return self.reseller_earnings + self.adjustments_total

    @property
    def outstanding_balance(self) -> Decimal:
        return max(Decimal('0.00'), self.total_payable - self.paid_total)


class SettlementItem(TimeStampedUUIDModel):
    settlement_line = models.ForeignKey(SettlementLine, on_delete=models.CASCADE, related_name='items')
    sale = models.OneToOneField('sales.Sale', on_delete=models.PROTECT, related_name='settlement_item')
    earning_amount = models.DecimalField(max_digits=12, decimal_places=2)
    owner_due_amount = models.DecimalField(max_digits=12, decimal_places=2)


class SettlementPayment(TimeStampedUUIDModel):
    class Kind(models.TextChoices):
        FULL = 'full', 'Full'
        PARTIAL = 'partial', 'Partial'

    settlement = models.ForeignKey(Settlement, on_delete=models.CASCADE, related_name='payments')
    reseller = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='settlement_payments')
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    kind = models.CharField(max_length=16, choices=Kind.choices, default=Kind.PARTIAL)
    payment_method = models.CharField(max_length=64, blank=True, default='bank-transfer')
    reference = models.CharField(max_length=120, blank=True, default='')
    paid_at = models.DateTimeField(default=timezone.now)
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name='recorded_payments'
    )
    note = models.TextField(blank=True, default='')

    class Meta:
        ordering = ['-paid_at']
        constraints = [
            models.CheckConstraint(condition=Q(amount__gt=Decimal('0.00')), name='chk_payment_amount_pos'),
        ]


class FinancialAdjustment(TimeStampedUUIDModel):
    class Type(models.TextChoices):
        BONUS = 'bonus', 'Bonus'
        DEDUCTION = 'deduction', 'Deduction'

    class Status(models.TextChoices):
        PENDING = 'pending', 'Pending'
        APPROVED = 'approved', 'Approved'
        REJECTED = 'rejected', 'Rejected'

    organization = models.ForeignKey(
        'organizations.Organization', on_delete=models.CASCADE, related_name='financial_adjustments'
    )
    reseller = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='financial_adjustments'
    )
    sale = models.ForeignKey(
        'sales.Sale', on_delete=models.SET_NULL, null=True, blank=True, related_name='financial_adjustments'
    )
    settlement = models.ForeignKey(
        Settlement, on_delete=models.SET_NULL, null=True, blank=True, related_name='adjustments'
    )
    type = models.CharField(max_length=16, choices=Type.choices)
    label = models.CharField(max_length=255)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING, db_index=True)
    week_key = models.CharField(max_length=24, db_index=True)
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='approved_adjustments'
    )

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.CheckConstraint(condition=Q(amount__gt=Decimal('0.00')), name='chk_adj_amount_pos'),
        ]
