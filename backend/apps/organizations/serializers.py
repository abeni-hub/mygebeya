from rest_framework import serializers
from .models import Organization, OrganizationSettings


class OrganizationSettingsSerializer(serializers.ModelSerializer):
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
            'weekly_settlement_day',
            'image_storage_provider',
            'optimize_images',
            'max_photo_kb',
            'generate_thumbnails',
            'updated_at',
        ]
        read_only_fields = ['id', 'updated_at']


class OrganizationSerializer(serializers.ModelSerializer):
    settings = OrganizationSettingsSerializer(read_only=True)

    class Meta:
        model = Organization
        fields = ['id', 'name', 'phone', 'currency', 'is_active', 'settings', 'created_at']
        read_only_fields = ['id', 'created_at']
