from django.conf import settings
from django.db import transaction
from django.db.models import Count, Q
from rest_framework import serializers
from rest_framework_simplejwt.tokens import RefreshToken

from apps.common.utils import generate_code
from apps.integrations.models import TelegramIdentity
from apps.integrations.telegram import verify_telegram_webapp_init_data
from apps.notifications.models import Notification
from apps.notifications.services import emit_notification
from apps.organizations.models import Organization
from .models import ResellerProfile, User


def _clean_telegram_username(value: str | None) -> str:
    return (value or '').strip().lstrip('@')


def _phone_candidates(value: str) -> list[str]:
    clean = value.strip().replace(' ', '')
    if not clean:
        return []
    candidates = [clean]
    if clean.startswith('0') and len(clean) == 10 and clean[1:].isdigit():
        candidates.append(f'+251{clean[1:]}')
    elif clean.startswith('+251') and len(clean) == 13 and clean[4:].isdigit():
        candidates.append(f'0{clean[4:]}')
    elif clean.startswith('251') and len(clean) == 12 and clean[3:].isdigit():
        candidates.extend([f'+{clean}', f'0{clean[3:]}'])
    return list(dict.fromkeys(candidates))


def _resolve_default_organization() -> Organization | None:
    """Prefer the active shop that already holds catalog/owner data over an empty secondary org."""
    return (
        Organization.objects.filter(is_active=True)
        .annotate(
            product_count=Count('products', distinct=True),
            active_owner_count=Count(
                'users',
                filter=Q(users__role=User.Role.OWNER, users__is_active=True),
                distinct=True,
            ),
            branch_count=Count('branches', distinct=True),
        )
        .order_by('-product_count', '-active_owner_count', '-branch_count', 'created_at')
        .first()
    )


class ResellerProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = ResellerProfile
        fields = [
            'id',
            'code',
            'town',
            'bank_name',
            'bank_account_number',
            'bank_account_name',
            'status',
            'joined_at',
        ]
        read_only_fields = ['id', 'joined_at']

    def to_representation(self, instance):
        data = super().to_representation(instance)
        request = self.context.get('request')
        viewer = getattr(request, 'user', None)
        if viewer and viewer.is_authenticated:
            is_self = viewer.id == instance.user_id
            is_org_owner = viewer.role == 'owner' and viewer.organization_id == instance.user.organization_id
            if not (is_self or is_org_owner):
                data.pop('bank_name', None)
                data.pop('bank_account_number', None)
                data.pop('bank_account_name', None)
        return data


class UserSerializer(serializers.ModelSerializer):
    reseller_profile = ResellerProfileSerializer(read_only=True)
    town = serializers.CharField(write_only=True, required=False, allow_blank=True)
    bank_name = serializers.CharField(write_only=True, required=False, allow_blank=True, max_length=120)
    bank_account_number = serializers.CharField(write_only=True, required=False, allow_blank=True, max_length=80)
    bank_account_name = serializers.CharField(write_only=True, required=False, allow_blank=True, max_length=200)
    telegram = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            'id',
            'phone',
            'email',
            'full_name',
            'role',
            'organization',
            'is_active',
            'date_joined',
            'reseller_profile',
            'telegram_username',
            'telegram',
            'town',
            'bank_name',
            'bank_account_number',
            'bank_account_name',
        ]
        read_only_fields = ['id', 'date_joined', 'organization']

    def validate_telegram_username(self, value: str) -> str:
        return _clean_telegram_username(value)

    def get_telegram(self, obj: User) -> dict:
        identity = getattr(obj, 'telegram_identity', None)
        if not identity:
            return {'linked': False, 'username': '', 'notifications_enabled': False}
        return {
            'linked': True,
            'username': identity.username,
            'notifications_enabled': identity.notifications_enabled,
        }

    def update(self, instance, validated_data):
        town = validated_data.pop('town', None)
        bank_name = validated_data.pop('bank_name', None)
        bank_account_number = validated_data.pop('bank_account_number', None)
        bank_account_name = validated_data.pop('bank_account_name', None)
        instance = super().update(instance, validated_data)
        if hasattr(instance, 'reseller_profile'):
            profile = instance.reseller_profile
            changed = []
            if town is not None:
                profile.town = town.strip()
                changed.append('town')
            if bank_name is not None:
                profile.bank_name = bank_name.strip()
                changed.append('bank_name')
            if bank_account_number is not None:
                profile.bank_account_number = bank_account_number.strip()
                changed.append('bank_account_number')
            if bank_account_name is not None:
                profile.bank_account_name = bank_account_name.strip()
                changed.append('bank_account_name')
            if changed:
                profile.save(update_fields=changed)
        return instance


class UserCreateSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)
    town = serializers.CharField(write_only=True, required=False, default='')
    telegram_username = serializers.CharField(required=False, allow_blank=True, default='')

    class Meta:
        model = User
        fields = ['id', 'phone', 'email', 'full_name', 'role', 'password', 'is_active', 'town', 'telegram_username']
        read_only_fields = ['id']

    def validate_telegram_username(self, value: str) -> str:
        return _clean_telegram_username(value)

    def create(self, validated_data):
        town = validated_data.pop('town', '')
        password = validated_data.pop('password')
        request = self.context.get('request')
        org = request.user.organization if request and request.user.is_authenticated else None
        user = User.objects.create_user(organization=org, password=password, **validated_data)
        if user.role == User.Role.RESELLER:
            ResellerProfile.objects.create(
                user=user,
                code=generate_code('RS', user.full_name),
                town=town,
            )
        return user


class LoginSerializer(serializers.Serializer):
    identifier = serializers.CharField(required=False, allow_blank=False)
    phone = serializers.CharField(required=False, allow_blank=False)
    email = serializers.EmailField(required=False, allow_blank=False)
    password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        identifier = attrs.get('identifier') or attrs.get('phone') or attrs.get('email')
        password = attrs.get('password')
        if not identifier:
            raise serializers.ValidationError({'identifier': 'Phone, email, or Telegram username is required.'})

        identifier = identifier.strip()
        phones = _phone_candidates(identifier)
        tg_username = _clean_telegram_username(identifier)
        lookup = Q(phone__in=phones) | Q(email__iexact=identifier)
        if tg_username:
            lookup |= Q(telegram_username__iexact=tg_username) | Q(telegram_identity__username__iexact=tg_username)

        candidates = list(User.objects.filter(lookup).distinct()[:2])
        user = candidates[0] if len(candidates) == 1 else next((u for u in candidates if u.check_password(password)), None)
        if not user or not user.check_password(password):
            raise serializers.ValidationError({'detail': 'Invalid credentials.'})
        if not user.is_active:
            raise serializers.ValidationError({'detail': 'Your account is pending owner approval or has been deactivated.'})

        refresh = RefreshToken.for_user(user)
        return {
            'access': str(refresh.access_token),
            'refresh': str(refresh),
            'user': UserSerializer(user, context=self.context).data,
        }


class ChangePasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True, min_length=8)


class PasswordResetRequestSerializer(serializers.Serializer):
    identifier = serializers.CharField()


class ResellerRegisterSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=200)
    phone = serializers.CharField(max_length=32)
    email = serializers.EmailField(required=False, allow_blank=True, default='')
    town = serializers.CharField(max_length=120, required=False, allow_blank=True, default='')
    telegram_username = serializers.CharField(max_length=120, required=False, allow_blank=True, default='')
    password = serializers.CharField(write_only=True, min_length=8)
    init_data = serializers.CharField(write_only=True, required=False, allow_blank=True, default='')

    def validate(self, attrs):
        phone = attrs['phone'].strip()
        email = (attrs.get('email') or '').strip()
        tg_username = _clean_telegram_username(attrs.get('telegram_username'))
        init_data = (attrs.get('init_data') or '').strip()

        tg_user = None
        if init_data:
            tg_user = verify_telegram_webapp_init_data(
                init_data=init_data,
                bot_token=settings.TELEGRAM_BOT_TOKEN,
                max_age_seconds=settings.TELEGRAM_AUTH_MAX_AGE,
            )
            tg_id = int(tg_user['id'])
            if TelegramIdentity.objects.filter(telegram_user_id=tg_id).exists():
                raise serializers.ValidationError(
                    {'detail': 'This Telegram account is already registered. Please sign in.'}
                )
            verified_username = _clean_telegram_username(tg_user.get('username'))
            if verified_username:
                tg_username = verified_username

        if not phone:
            raise serializers.ValidationError({'phone': 'Phone number is required.'})
        existing_phone_user = User.objects.select_related('organization').filter(phone__in=_phone_candidates(phone)).first()
        if existing_phone_user:
            if existing_phone_user.role == User.Role.RESELLER and not existing_phone_user.is_active:
                msg = 'This phone number is already registered and waiting for owner approval. Ask your shop owner to activate your account, then sign in.'
            elif existing_phone_user.role != User.Role.RESELLER:
                msg = 'This phone number already belongs to a staff or owner account. Sign in instead or use another number.'
            else:
                msg = 'An account with this phone number already exists. Please sign in.'
            raise serializers.ValidationError({'phone': msg})
        if email and User.objects.filter(email__iexact=email).exists():
            raise serializers.ValidationError({'email': 'An account with this email already exists.'})
        if tg_username and (
            User.objects.filter(telegram_username__iexact=tg_username).exists()
            or TelegramIdentity.objects.filter(username__iexact=tg_username).exists()
        ):
            raise serializers.ValidationError(
                {'telegram_username': 'This Telegram username is already registered. Please sign in.'}
            )

        org = _resolve_default_organization()
        if not org:
            raise serializers.ValidationError({'detail': 'Shop organization is not configured yet.'})

        attrs['phone'] = phone
        attrs['email'] = email or None
        attrs['full_name'] = attrs['full_name'].strip()
        attrs['town'] = (attrs.get('town') or '').strip()
        attrs['telegram_username'] = tg_username
        attrs['_tg_user'] = tg_user
        attrs['_org'] = org
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        tg_user = validated_data.pop('_tg_user', None)
        org = validated_data.pop('_org')
        validated_data.pop('init_data', None)
        town = validated_data.pop('town', '')
        password = validated_data.pop('password')

        user = User.objects.create_user(
            organization=org,
            role=User.Role.RESELLER,
            is_active=False,
            password=password,
            **validated_data,
        )
        ResellerProfile.objects.create(
            user=user,
            code=generate_code('RS', user.full_name),
            town=town,
            status=ResellerProfile.Status.INACTIVE,
        )
        if tg_user:
            TelegramIdentity.objects.create(
                user=user,
                telegram_user_id=int(tg_user['id']),
                username=_clean_telegram_username(tg_user.get('username')) or user.telegram_username,
                first_name=tg_user.get('first_name', ''),
                notifications_enabled=True,
            )

        if org.owner_id:
            emit_notification(
                organization=org,
                audience=Notification.Audience.OWNER,
                recipient=org.owner,
                title='New reseller registration pending approval',
                body=f"{user.full_name} ({user.phone}) requested reseller access.",
            )
        return user
