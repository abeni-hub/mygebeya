from django.conf import settings
from django.db import models
from apps.common.models import TimeStampedUUIDModel


class Organization(TimeStampedUUIDModel):
    name = models.CharField(max_length=200)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='owned_organizations',
    )
    phone = models.CharField(max_length=32, blank=True, default='')
    currency = models.CharField(max_length=10, default='ETB')
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ['name']

    def __str__(self) -> str:
        return self.name


class OrganizationSettings(TimeStampedUUIDModel):
    class ReservationPolicy(models.TextChoices):
        MANUAL = 'manual', 'Manual approval'
        AUTO = 'auto', 'Automatic temporary reservation'

    organization = models.OneToOneField(
        Organization,
        on_delete=models.CASCADE,
        related_name='settings',
    )
    shop_name = models.CharField(max_length=200, default='Wholesale Shop')
    owner_name = models.CharField(max_length=200, blank=True, default='')
    phone = models.CharField(max_length=32, blank=True, default='')
    currency = models.CharField(max_length=10, default='ETB')
    low_stock_threshold = models.PositiveIntegerField(default=5)
    reservation_policy = models.CharField(
        max_length=16,
        choices=ReservationPolicy.choices,
        default=ReservationPolicy.MANUAL,
    )
    reservation_expiry_days = models.PositiveIntegerField(default=3)
    points_per_birr = models.PositiveIntegerField(default=100)
    weekly_bonus_points = models.PositiveIntegerField(default=0)
    weekly_bonus_min_points = models.PositiveIntegerField(default=0)
    weekly_settlement_day = models.CharField(max_length=20, default='Monday')
    telegram_owner_username = models.CharField(max_length=120, blank=True, default='Aben14i')
    telegram_owner_group_id = models.CharField(max_length=64, blank=True, default='')
    telegram_owner_group_title = models.CharField(max_length=200, blank=True, default='')
    telegram_posting_channel_id = models.CharField(max_length=128, blank=True, default='')
    telegram_posting_channel_title = models.CharField(max_length=200, blank=True, default='')
    image_storage_provider = models.CharField(max_length=100, default='Cloudflare R2')
    optimize_images = models.BooleanField(default=True)
    max_photo_kb = models.PositiveIntegerField(default=800)
    generate_thumbnails = models.BooleanField(default=True)

    def __str__(self) -> str:
        return f'Settings({self.organization.name})'
