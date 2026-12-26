from decimal import Decimal
from rest_framework import serializers
from .models import Sale, SaleReturn


class SaleSerializer(serializers.ModelSerializer):
    reseller_name = serializers.SerializerMethodField()
    assisted_by_name = serializers.SerializerMethodField()
    order_code = serializers.SerializerMethodField()
    branch_name = serializers.CharField(source='branch.name', read_only=True)

    class Meta:
        model = Sale
        fields = [
            'id',
            'code',
            'order',
            'order_code',
            'product',
            'product_name_snapshot',
            'product_code_snapshot',
            'branch',
            'branch_name',
            'reseller',
            'reseller_name',
            'assisted_by',
            'assisted_by_name',
            'sales_channel',
            'customer_name',
            'customer_phone',
            'customer_reference',
            'quantity',
            'buying_price',
            'selling_price',
            'wholesale_price',
            'unit_price',
            'points_per_unit',
            'selected_options',
            'packaging_notes',
            'packaging_fee',
            'delivery_method',
            'delivery_fee_method',
            'delivery_fee',
            'delivery_fee_payer',
            'delivery_zone',
            'delivery_status',
            'additional_expense',
            'expense_note',
            'reseller_earning',
            'owner_due',
            'owner_profit',
            'promotion_discount',
            'promotion_snapshot',
            'points_earned',
            'status',
            'week_key',
            'completed_at',
            'created_at',
        ]
        read_only_fields = fields

    def to_representation(self, instance):
        data = super().to_representation(instance)
        request = self.context.get('request')
        if request and request.user.is_authenticated and request.user.role == 'reseller':
            data.pop('buying_price', None)
            data.pop('owner_profit', None)
        return data

    def get_reseller_name(self, obj) -> str:
        return obj.reseller.full_name if obj.reseller_id else ''

    def get_assisted_by_name(self, obj) -> str:
        return obj.assisted_by.full_name if obj.assisted_by_id else ''

    def get_order_code(self, obj) -> str:
        return obj.order.code if obj.order_id else ''


class SaleCreateInputSerializer(serializers.Serializer):
    order = serializers.UUIDField(required=False, allow_null=True)
    product = serializers.UUIDField()
    branch = serializers.UUIDField()
    quantity = serializers.IntegerField(min_value=1)
    unit_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.00'))
    customer_name = serializers.CharField(max_length=150)
    customer_phone = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')
    customer_reference = serializers.CharField(required=False, allow_blank=True, default='')
    delivery_method = serializers.ChoiceField(choices=['pickup', 'delivery'], default='pickup')
    delivery_fee_method = serializers.ChoiceField(choices=['included', 'separate', 'custom'], default='separate')
    delivery_fee = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.00'), default=Decimal('0.00'))
    delivery_fee_payer = serializers.ChoiceField(choices=['customer', 'reseller', 'owner'], required=False, default=None, allow_null=True)
    delivery_zone = serializers.UUIDField(required=False, allow_null=True)
    customer_address = serializers.CharField(required=False, allow_blank=True, default='')
    complete_immediately = serializers.BooleanField(required=False, default=False)
    additional_expense = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.00'), required=False, default=Decimal('0.00'))
    expense_note = serializers.CharField(max_length=255, required=False, allow_blank=True, default='')
    selected_options = serializers.JSONField(required=False, default=list)
    packaging_notes = serializers.CharField(required=False, allow_blank=True, default='')
    extra_packaging_fee = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.00'), required=False, default=Decimal('0.00'))
    reseller = serializers.UUIDField(required=False, allow_null=True)
    sales_channel = serializers.ChoiceField(choices=Sale.SalesChannel.values, required=False, default=Sale.SalesChannel.RESELLER_DIRECT)

    def validate(self, attrs):
        if attrs.get('delivery_method') == 'delivery':
            if not (attrs.get('customer_name') or '').strip():
                raise serializers.ValidationError({'customer_name': 'Customer name is required for delivery.'})
            if not (attrs.get('customer_phone') or '').strip():
                raise serializers.ValidationError({'customer_phone': 'Customer phone number is required for delivery.'})
        if not attrs.get('delivery_fee_payer'):
            attrs['delivery_fee_payer'] = 'reseller' if attrs.get('delivery_fee_method') == 'included' else 'customer'
        return attrs


class InShopSaleItemInputSerializer(serializers.Serializer):
    product = serializers.UUIDField()
    quantity = serializers.IntegerField(min_value=1)
    unit_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.00'))
    additional_expense = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.00'), required=False, default=Decimal('0.00'))
    expense_note = serializers.CharField(max_length=255, required=False, allow_blank=True, default='')
    selected_options = serializers.JSONField(required=False, default=list)
    packaging_notes = serializers.CharField(required=False, allow_blank=True, default='')
    extra_packaging_fee = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.00'), required=False, default=Decimal('0.00'))


class InShopCheckoutInputSerializer(serializers.Serializer):
    sales_channel = serializers.ChoiceField(
        choices=[Sale.SalesChannel.IN_SHOP_ASSISTED, Sale.SalesChannel.DIRECT_SHOP, Sale.SalesChannel.RESELLER_DIRECT],
        default=Sale.SalesChannel.IN_SHOP_ASSISTED,
    )
    reseller = serializers.UUIDField(required=False, allow_null=True)
    branch = serializers.UUIDField()
    customer_name = serializers.CharField(max_length=150)
    customer_phone = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')
    customer_address = serializers.CharField(required=False, allow_blank=True, default='')
    customer_reference = serializers.CharField(required=False, allow_blank=True, default='')
    delivery_method = serializers.ChoiceField(choices=['pickup', 'delivery'], default='pickup')
    delivery_fee_method = serializers.ChoiceField(choices=['included', 'separate', 'custom'], default='separate')
    delivery_fee = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.00'), default=Decimal('0.00'))
    delivery_fee_payer = serializers.ChoiceField(choices=['customer', 'reseller', 'owner'], required=False, default=None, allow_null=True)
    delivery_zone = serializers.UUIDField(required=False, allow_null=True)
    complete_immediately = serializers.BooleanField(required=False, default=True)
    items = InShopSaleItemInputSerializer(many=True, min_length=1)

    def validate(self, attrs):
        if attrs.get('delivery_method') == 'delivery':
            if not (attrs.get('customer_name') or '').strip():
                raise serializers.ValidationError({'customer_name': 'Customer name is required for delivery.'})
            if not (attrs.get('customer_phone') or '').strip():
                raise serializers.ValidationError({'customer_phone': 'Customer phone number is required for delivery.'})
        if not attrs.get('delivery_fee_payer'):
            attrs['delivery_fee_payer'] = 'reseller' if attrs.get('delivery_fee_method') == 'included' else 'customer'
        return attrs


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
