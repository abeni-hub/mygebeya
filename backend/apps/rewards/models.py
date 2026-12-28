from decimal import Decimal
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
        CHALLENGE = 'challenge', 'Challenge bonus'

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


class SalesChallenge(TimeStampedUUIDModel):
    class Timeframe(models.TextChoices):
        WEEKLY = 'weekly', 'Weekly target'
        DAILY = 'daily', 'Daily target'
        SINGLE_ORDER = 'single-order', 'Single-order target'

    class Scope(models.TextChoices):
        ALL = 'all', 'All products'
        SINGLE_PRODUCT = 'single-product', 'Single product'
        PRODUCTS = 'products', 'Specific products'
        CATEGORIES = 'categories', 'Category / Brand / Tag'

    class RewardType(models.TextChoices):
        BONUS_POINTS = 'bonus-points', 'Bonus points'
        MULTIPLIER = 'multiplier', 'Point multiplier'
        PRIZE = 'prize', 'Physical / custom prize'

    organization = models.ForeignKey(
        'organizations.Organization',
        on_delete=models.CASCADE,
        related_name='challenges',
    )
    name = models.CharField(max_length=200)
    description = models.TextField(blank=True, default='')
    timeframe = models.CharField(
        max_length=20,
        choices=Timeframe.choices,
        default=Timeframe.WEEKLY,
        db_index=True,
    )
    start_date = models.DateField(db_index=True)
    end_date = models.DateField(null=True, blank=True, db_index=True)
    scope = models.CharField(max_length=20, choices=Scope.choices, default=Scope.ALL)
    products = models.ManyToManyField('inventory.Product', blank=True, related_name='challenges')
    categories = models.JSONField(default=list, blank=True)
    brands = models.JSONField(default=list, blank=True)
    tags = models.JSONField(default=list, blank=True)
    target_quantity = models.PositiveIntegerField(default=5)
    reward_type = models.CharField(
        max_length=20,
        choices=RewardType.choices,
        default=RewardType.BONUS_POINTS,
    )
    bonus_points = models.PositiveIntegerField(default=0)
    points_multiplier = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('1.00'))
    prize_note = models.CharField(max_length=255, blank=True, default='')
    active = models.BooleanField(default=True, db_index=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_challenges',
    )

    class Meta:
        ordering = ['-active', 'timeframe', '-start_date', 'name']
        constraints = [
            models.CheckConstraint(condition=Q(target_quantity__gte=1), name='chk_challenge_target_pos'),
            models.CheckConstraint(condition=Q(points_multiplier__gte=1), name='chk_challenge_mult_gte_one'),
        ]


class ChallengeAchievement(TimeStampedUUIDModel):
    class PrizeStatus(models.TextChoices):
        NONE = 'none', 'No physical prize'
        PENDING = 'pending', 'Prize pending fulfillment'
        FULFILLED = 'fulfilled', 'Prize fulfilled'

    organization = models.ForeignKey(
        'organizations.Organization',
        on_delete=models.CASCADE,
        related_name='challenge_achievements',
    )
    challenge = models.ForeignKey(
        SalesChallenge,
        on_delete=models.CASCADE,
        related_name='achievements',
    )
    reseller = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='challenge_achievements',
    )
    sale = models.ForeignKey(
        'sales.Sale',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='challenge_achievements',
    )
    order = models.ForeignKey(
        'orders.Order',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='challenge_achievements',
    )
    period_key = models.CharField(max_length=64, db_index=True)
    progress_quantity = models.PositiveIntegerField(default=0)
    bonus_points_awarded = models.PositiveIntegerField(default=0)
    prize_status = models.CharField(
        max_length=16,
        choices=PrizeStatus.choices,
        default=PrizeStatus.NONE,
    )
    prize_note_snapshot = models.CharField(max_length=255, blank=True, default='')
    unlocked_at = models.DateTimeField()
    fulfilled_at = models.DateTimeField(null=True, blank=True)
    fulfilled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='fulfilled_challenge_prizes',
    )

    class Meta:
        ordering = ['-unlocked_at', '-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['challenge', 'reseller', 'period_key'],
                name='uniq_challenge_achievement_period',
            ),
        ]
