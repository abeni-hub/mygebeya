from rest_framework import serializers
from .models import DeliveryRecord, DeliveryZone


class DeliveryZoneSerializer(serializers.ModelSerializer):
    class Meta:
        model = DeliveryZone
        fields = [
            'id',
            'name',
            'name_am',
            'sub_city',
            'aliases',
            'estimated_fee',
            'notes',
            'active',
            'created_at',
        ]
        read_only_fields = ['id', 'created_at']


class DeliveryRecordSerializer(serializers.ModelSerializer):
    zone_name = serializers.CharField(source='zone.name', read_only=True)
    sale_id = serializers.SerializerMethodField()

    class Meta:
        model = DeliveryRecord
        fields = [
            'id',
            'order',
            'sale_id',
            'method',
            'fee_method',
            'estimated_fee',
            'actual_fee',
            'fee_collected',
            'fee_payer',
            'expense_bearer',
            'zone',
            'zone_name',
            'driver_info',
            'customer_phone',
            'customer_address',
            'status',
            'failed_reason',
            'notes',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def get_sale_id(self, obj):
        sale = getattr(obj, 'sale', None)
        return str(sale.id) if sale else None
