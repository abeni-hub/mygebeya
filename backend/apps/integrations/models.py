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
