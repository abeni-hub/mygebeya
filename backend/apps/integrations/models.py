from django.conf import settings
from django.db import models
from apps.common.models import TimeStampedUUIDModel


class TelegramIdentity(TimeStampedUUIDModel):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='telegram_identity'
    )
    telegram_user_id = models.BigIntegerField(unique=True, db_index=True)
    chat_id = models.BigIntegerField(null=True, blank=True)
    username = models.CharField(max_length=120, blank=True, default='')
    first_name = models.CharField(max_length=120, blank=True, default='')
    notifications_enabled = models.BooleanField(default=False)
    last_authenticated_at = models.DateTimeField(null=True, blank=True)
    linked_at = models.DateTimeField(auto_now_add=True)

    def __str__(self) -> str:
        return f'TG:{self.telegram_user_id} -> {self.user.full_name}'


class TelegramWebhookEvent(TimeStampedUUIDModel):
    update_id = models.BigIntegerField(unique=True)
    event_type = models.CharField(max_length=64, default='message')

    class Meta:
        ordering = ['-created_at']


class ScheduledTelegramPost(TimeStampedUUIDModel):
    """Immediate or scheduled product photo post queued for delivery to Telegram."""

    class Destination(models.TextChoices):
        CHANNEL = 'channel', 'Telegram Channel'
        OWNER_GROUP = 'owner-group', 'Owner Group'
        MY_TELEGRAM = 'my-telegram', 'My Telegram Chat'

    class Mode(models.TextChoices):
        NOW = 'now', 'Post Now'
        SCHEDULED = 'scheduled', 'Schedule for Later'

    class Status(models.TextChoices):
        PENDING = 'pending', 'Pending'
        PROCESSING = 'processing', 'Processing'
        SENT = 'sent', 'Sent'
        FAILED = 'failed', 'Failed'
        CANCELLED = 'cancelled', 'Cancelled'

    organization = models.ForeignKey(
        'organizations.Organization',
        on_delete=models.CASCADE,
        related_name='scheduled_telegram_posts',
    )
    product = models.ForeignKey(
        'inventory.Product',
        on_delete=models.CASCADE,
        related_name='scheduled_telegram_posts',
    )
    image = models.ForeignKey(
        'inventory.ProductImage',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='scheduled_telegram_posts',
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_telegram_posts',
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='updated_telegram_posts',
    )
    destination = models.CharField(max_length=24, choices=Destination.choices, default=Destination.CHANNEL)
    target_chat_id = models.CharField(max_length=128, blank=True, default='')
    caption = models.TextField(blank=True, default='')
    mode = models.CharField(max_length=16, choices=Mode.choices, default=Mode.NOW)
    scheduled_for = models.DateTimeField(db_index=True)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING, db_index=True)
    attempts = models.PositiveIntegerField(default=0)
    sent_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    telegram_message_id = models.BigIntegerField(null=True, blank=True)
    error_message = models.TextField(blank=True, default='')

    class Meta:
        ordering = ['scheduled_for', '-created_at']
        indexes = [
            models.Index(fields=['organization', 'status', 'scheduled_for'], name='idx_tg_post_org_status_sched'),
        ]

    def __str__(self) -> str:
        return f'TGPost({self.product.name} -> {self.destination} [{self.status}])'


class TelegramDiscoveredChat(TimeStampedUUIDModel):
    """Channels and groups where the Telegram bot has been added or verified."""

    organization = models.ForeignKey(
        'organizations.Organization',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='discovered_telegram_chats',
    )
    chat_id = models.CharField(max_length=64, unique=True)
    chat_type = models.CharField(max_length=24, default='channel')
    title = models.CharField(max_length=255, blank=True, default='')
    username = models.CharField(max_length=128, blank=True, default='')
    bot_status = models.CharField(max_length=32, default='member')
    can_post_messages = models.BooleanField(default=False)
    added_by_tg_id = models.BigIntegerField(null=True, blank=True, db_index=True)
    last_seen_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-last_seen_at', 'title']

    def __str__(self) -> str:
        label = self.title or (f'@{self.username}' if self.username else self.chat_id)
        return f'{label} ({self.chat_id})'

