from django.conf import settings
from django.db import models
from apps.common.models import TimeStampedUUIDModel
from apps.common.utils import generate_code


class Branch(TimeStampedUUIDModel):
    organization = models.ForeignKey(
        'organizations.Organization',
        on_delete=models.CASCADE,
        related_name='branches',
    )
    code = models.CharField(max_length=32)
    name = models.CharField(max_length=150)
    area = models.CharField(max_length=255, blank=True, default='')
    address = models.CharField(max_length=255, blank=True, default='')
    city = models.CharField(max_length=100, default='Addis Ababa')
    phone = models.CharField(max_length=32, blank=True, default='')
    description = models.TextField(blank=True, default='')
    staff_name = models.CharField(max_length=150, blank=True, default='')
    active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ['name']
        constraints = [
            models.UniqueConstraint(fields=['organization', 'code'], name='uniq_branch_code_per_org'),
        ]

    def save(self, *args, **kwargs):
        if not self.code:
            self.code = generate_code('BR', self.name)
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f'{self.name} ({self.code})'


class BranchMembership(TimeStampedUUIDModel):
    class BranchRole(models.TextChoices):
        MANAGER = 'manager', 'Branch Manager'
        STAFF = 'staff', 'Branch Staff'
        OPERATOR = 'operator', 'Stock Operator'

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='branch_memberships')
    branch = models.ForeignKey(Branch, on_delete=models.CASCADE, related_name='memberships')
    role = models.CharField(max_length=20, choices=BranchRole.choices, default=BranchRole.STAFF)
    is_active = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['user', 'branch'], name='uniq_user_branch_membership'),
        ]

    def __str__(self) -> str:
        return f'{self.user.full_name} @ {self.branch.name} ({self.role})'


class BranchSettings(TimeStampedUUIDModel):
    branch = models.OneToOneField(Branch, on_delete=models.CASCADE, related_name='settings')
    allow_reseller_pickup = models.BooleanField(default=True)
    allow_transfers = models.BooleanField(default=True)
    low_stock_threshold_override = models.PositiveIntegerField(null=True, blank=True)

    def __str__(self) -> str:
        return f'Settings({self.branch.name})'
