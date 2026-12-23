import uuid
from django.contrib.auth.models import AbstractBaseUser, BaseUserManager, PermissionsMixin
from django.db import models, transaction
from django.utils import timezone


class UserManager(BaseUserManager):
    def create_user(self, phone: str, password: str | None = None, email: str | None = None, **extra_fields):
        if not phone and not email:
            raise ValueError('A phone number or email address is required.')
        if email:
            email = self.normalize_email(email)
        user = self.model(phone=phone, email=email or None, **extra_fields)
        if password:
            user.set_password(password)
        else:
            user.set_unusable_password()
        user.save(using=self._db)
        return user

    @transaction.atomic
    def create_superuser(self, phone: str, password: str, email: str | None = None, **extra_fields):
        from apps.branches.models import Branch, BranchSettings
        from apps.organizations.models import Organization, OrganizationSettings

        extra_fields.setdefault('is_staff', True)
        extra_fields.setdefault('is_superuser', True)
        extra_fields.setdefault('is_active', True)
        extra_fields.setdefault('role', User.Role.OWNER)

        auto_org = 'organization' not in extra_fields
        user = self.create_user(phone=phone, password=password, email=email, **extra_fields)
        if auto_org and user.organization_id is None:
            if Organization.objects.count() == 1:
                org = Organization.objects.first()
            else:
                shop_name = f"{user.full_name}'s Shop" if user.full_name else 'Default Shop'
                org = Organization.objects.create(name=shop_name, owner=user, phone=phone)
                OrganizationSettings.objects.create(
                    organization=org,
                    shop_name=shop_name,
                    owner_name=user.full_name,
                    phone=phone,
                )
                branch = Branch.objects.create(
                    organization=org,
                    code='BR-01',
                    name='Main Shop',
                    city='Addis Ababa',
                    phone=phone,
                    staff_name=user.full_name,
                )
                BranchSettings.objects.create(branch=branch)
            user.organization = org
            user.save(update_fields=['organization'])
        return user


class User(AbstractBaseUser, PermissionsMixin):
    class Role(models.TextChoices):
        OWNER = 'owner', 'Owner'
        STOCK_OPERATOR = 'stock-operator', 'Stock Operator'
        BRANCH_STAFF = 'branch-staff', 'Branch Staff'
        RESELLER = 'reseller', 'Reseller'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    phone = models.CharField(max_length=32, unique=True)
    email = models.EmailField(unique=True, null=True, blank=True)
    full_name = models.CharField(max_length=200)
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.RESELLER, db_index=True)
    organization = models.ForeignKey(
        'organizations.Organization',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='users',
    )
    is_active = models.BooleanField(default=True, db_index=True)
    is_staff = models.BooleanField(default=False)
    telegram_username = models.CharField(max_length=120, blank=True, default='', db_index=True)
    date_joined = models.DateTimeField(default=timezone.now)

    objects = UserManager()

    USERNAME_FIELD = 'phone'
    REQUIRED_FIELDS = ['full_name']

    class Meta:
        ordering = ['full_name']

    def __str__(self) -> str:
        return f'{self.full_name} ({self.role})'


class ResellerProfile(models.Model):
    class Status(models.TextChoices):
        ACTIVE = 'active', 'Active'
        INACTIVE = 'inactive', 'Inactive'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='reseller_profile')
    code = models.CharField(max_length=32, unique=True)
    town = models.CharField(max_length=120, blank=True, default='')
    bank_name = models.CharField(max_length=120, blank=True, default='')
    bank_account_number = models.CharField(max_length=80, blank=True, default='')
    bank_account_name = models.CharField(max_length=200, blank=True, default='')
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.ACTIVE)
    joined_at = models.DateField(default=timezone.localdate)

    def __str__(self) -> str:
        return f'{self.code} - {self.user.full_name}'
