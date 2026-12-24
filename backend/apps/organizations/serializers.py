from rest_framework import serializers
from .models import Organization, OrganizationSettings


class OrganizationSettingsSerializer(serializers.ModelSerializer):
    telegram_group_configured = serializers.SerializerMethodField()

    class Meta:
        model = OrganizationSettings
        fields = [
            'id',
            'shop_name',
            'owner_name',
            'phone',
            'currency',
            'low_stock_threshold',
            'reservation_policy',
            'reservation_expiry_days',
            'points_per_birr',
            'weekly_bonus_points',
            'weekly_bonus_min_points',
            'weekly_settlement_day',
            'telegram_owner_username',
            'telegram_owner_group_id',
            'telegram_owner_group_title',
            'telegram_group_configured',
            'image_storage_provider',
            'optimize_images',
            'max_photo_kb',
            'generate_thumbnails',
            'updated_at',
        ]
        read_only_fields = ['id', 'telegram_group_configured', 'updated_at']

    def validate_telegram_owner_username(self, value: str) -> str:
        return (value or '').strip().lstrip('@')

    def get_telegram_group_configured(self, obj: OrganizationSettings) -> bool:
        return bool((obj.telegram_owner_group_id or '').strip())

    def to_representation(self, instance):
        data = super().to_representation(instance)
        request = self.context.get('request')
        viewer = getattr(request, 'user', None)
        if viewer and viewer.is_authenticated and viewer.role != 'owner':
            data.pop('telegram_owner_group_id', None)
        return data


class OrganizationSerializer(serializers.ModelSerializer):
    settings = OrganizationSettingsSerializer(read_only=True)

    class Meta:
        model = Organization
        fields = ['id', 'name', 'phone', 'currency', 'is_active', 'settings', 'created_at']
        read_only_fields = ['id', 'created_at']
