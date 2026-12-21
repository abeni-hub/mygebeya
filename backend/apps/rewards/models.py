from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.common.models import TimeStampedUUIDModel


class PointTransaction(TimeStampedUUIDModel):
    class Kind(models.TextChoices):
        EARN = 'earn', 'Sale points earned'
        REVERSAL = 'reversal', 'Return points reversal'
        REDEMPTION = 'redemption', 'Reward redemption'
        ADJUSTMENT = 'adjustment', 'Manual adjustment'

    organization = models.ForeignKey(
        'organizations.Organization',
        on_delete=models.CASCADE,
        related_name='point_transactions',
    )
    reseller = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='point_transactions',
    )
    sale = models.ForeignKey(
        'sales.Sale',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='point_transactions',
    )
    kind = models.CharField(max_length=16, choices=Kind.choices, db_index=True)
    label = models.CharField(max_length=255)
    points = models.IntegerField()
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='issued_point_transactions',
    )

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['sale', 'kind'],
                condition=Q(sale__isnull=False, kind__in=['earn', 'reversal']),
                name='uniq_point_tx_per_sale_kind',
            ),
        ]


class Reward(TimeStampedUUIDModel):
    organization = models.ForeignKey(
        'organizations.Organization',
        on_delete=models.CASCADE,
        related_name='rewards',
    )
    name = models.CharField(max_length=200)
    description = models.TextField(blank=True, default='')
    points_cost = models.PositiveIntegerField()
    active = models.BooleanField(default=True)

    class Meta:
        ordering = ['points_cost', 'name']


class RewardRedemption(TimeStampedUUIDModel):
    class Status(models.TextChoices):
        PENDING = 'pending', 'Pending'
        APPROVED = 'approved', 'Approved'
        FULFILLED = 'fulfilled', 'Fulfilled'
        REJECTED = 'rejected', 'Rejected'

    organization = models.ForeignKey(
        'organizations.Organization',
        on_delete=models.CASCADE,
        related_name='reward_redemptions',
    )
    reward = models.ForeignKey(Reward, on_delete=models.PROTECT, related_name='redemptions')
    reseller = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='reward_redemptions',
    )
    points_spent = models.PositiveIntegerField()
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING)
    point_transaction = models.OneToOneField(
        PointTransaction,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='redemption',
    )

    class Meta:
        ordering = ['-created_at']
