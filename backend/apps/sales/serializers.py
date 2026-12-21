from decimal import Decimal
from rest_framework import serializers
from .models import Sale, SaleReturn


class SaleSerializer(serializers.ModelSerializer):
    reseller_name = serializers.CharField(source='reseller.full_name', read_only=True)
    branch_name = serializers.CharField(source='branch.name', read_only=True)

    class Meta:
        model = Sale
        fields = [
            'id',
            'code',
            'order',
            'product',
            'product_name_snapshot',
            'product_code_snapshot',
            'branch',
            'branch_name',
            'reseller',
            'reseller_name',
            'customer_name',
            'customer_phone',
            'quantity',
            'wholesale_price',
            'unit_price',
            'points_per_unit',
            'delivery_method',
            'delivery_fee_method',
            'delivery_fee',
            'delivery_fee_payer',
            'delivery_zone',
            'delivery_status',
            'reseller_earning',
            'owner_due',
            'promotion_discount',
            'promotion_snapshot',
            'points_earned',
            'status',
            'week_key',
            'completed_at',
            'created_at',
        ]
        read_only_fields = fields


class SaleCreateInputSerializer(serializers.Serializer):
    order = serializers.UUIDField(required=False, allow_null=True)
    product = serializers.UUIDField()
    branch = serializers.UUIDField()
    quantity = serializers.IntegerField(min_value=1)
    unit_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.00'))
    customer_name = serializers.CharField(max_length=150)
    customer_phone = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')
    delivery_method = serializers.ChoiceField(choices=['pickup', 'delivery'], default='pickup')
    delivery_fee_method = serializers.ChoiceField(choices=['included', 'separate', 'custom'], default='separate')
    delivery_fee = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.00'), default=Decimal('0.00'))
    delivery_fee_payer = serializers.ChoiceField(choices=['customer', 'reseller', 'owner'], default='customer')
    delivery_zone = serializers.UUIDField(required=False, allow_null=True)
    customer_address = serializers.CharField(required=False, allow_blank=True, default='')
    complete_immediately = serializers.BooleanField(required=False, default=False)


class SaleDeliveryStatusInputSerializer(serializers.Serializer):
    delivery_status = serializers.ChoiceField(choices=['pending', 'in-transit', 'delivered', 'failed'])
    reason = serializers.CharField(required=False, allow_blank=True, default='')
    actual_fee = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.00'), required=False, allow_null=True)


class SaleReturnSerializer(serializers.ModelSerializer):
    class Meta:
        model = SaleReturn
        fields = [
            'id',
            'sale',
            'quantity',
            'reason',
            'physical_returned',
            'stock_restored',
            'earnings_reversed',
            'points_reversed',
            'inspected_at',
            'created_at',
        ]


class SaleReturnInputSerializer(serializers.Serializer):
    quantity = serializers.IntegerField(min_value=1)
    reason = serializers.CharField(required=False, allow_blank=True, default='')
    physical_returned = serializers.BooleanField(default=False)
