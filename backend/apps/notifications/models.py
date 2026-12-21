from django.conf import settings
from django.db import models
from apps.common.models import TimeStampedUUIDModel


class Notification(TimeStampedUUIDModel):
    class Kind(models.TextChoices):
        INFO = 'info', 'Info'
        SUCCESS = 'success', 'Success'
        WARNING = 'warning', 'Warning'
        ERROR = 'error', 'Error'

    class Audience(models.TextChoices):
        OWNER = 'owner', 'Owner'
        RESELLER = 'reseller', 'Reseller'
        STOCK_OPERATOR = 'stock-operator', 'Stock Operator'
        BRANCH_STAFF = 'branch-staff', 'Branch Staff'

    organization = models.ForeignKey(
        'organizations.Organization', on_delete=models.CASCADE, related_name='notifications'
    )
    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, null=True, blank=True, related_name='notifications'
    )
    audience = models.CharField(max_length=20, choices=Audience.choices, db_index=True)
    reseller = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, null=True, blank=True, related_name='reseller_notifications'
    )
    title = models.CharField(max_length=200)
    body = models.TextField()
    kind = models.CharField(max_length=16, choices=Kind.choices, default=Kind.INFO)
    read = models.BooleanField(default=False, db_index=True)

    class Meta:
        ordering = ['-created_at']
