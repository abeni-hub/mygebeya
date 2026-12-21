from django.db.models import Q
from rest_framework import serializers
from rest_framework_simplejwt.tokens import RefreshToken

from apps.common.utils import generate_code
from .models import ResellerProfile, User


class ResellerProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = ResellerProfile
        fields = ['id', 'code', 'town', 'status', 'joined_at']
        read_only_fields = ['id', 'joined_at']


class UserSerializer(serializers.ModelSerializer):
    reseller_profile = ResellerProfileSerializer(read_only=True)
    town = serializers.CharField(write_only=True, required=False, allow_blank=True)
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
            'telegram',
            'town',
        ]
        read_only_fields = ['id', 'date_joined', 'organization']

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
        instance = super().update(instance, validated_data)
        if town is not None and hasattr(instance, 'reseller_profile'):
            instance.reseller_profile.town = town
            instance.reseller_profile.save(update_fields=['town'])
        return instance


class UserCreateSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)
    town = serializers.CharField(write_only=True, required=False, default='')

    class Meta:
        model = User
        fields = ['id', 'phone', 'email', 'full_name', 'role', 'password', 'is_active', 'town']
        read_only_fields = ['id']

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
            raise serializers.ValidationError({'identifier': 'Phone or email is required.'})

        user = User.objects.filter(Q(phone=identifier) | Q(email__iexact=identifier)).first()
        if not user or not user.check_password(password):
            raise serializers.ValidationError({'detail': 'Invalid credentials.'})
        if not user.is_active:
            raise serializers.ValidationError({'detail': 'This account has been deactivated.'})

        refresh = RefreshToken.for_user(user)
        return {
            'access': str(refresh.access_token),
            'refresh': str(refresh),
            'user': UserSerializer(user).data,
        }


class ChangePasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True, min_length=8)


class PasswordResetRequestSerializer(serializers.Serializer):
    identifier = serializers.CharField()
