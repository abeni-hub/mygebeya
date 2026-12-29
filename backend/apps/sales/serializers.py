from decimal import Decimal
from rest_framework import serializers
from apps.inventory.serializers import primary_product_image_urls
from apps.orders.services import build_standard_order_caption
from .models import Sale, SaleReturn


class SaleSerializer(serializers.ModelSerializer):
    reseller_name = serializers.SerializerMethodField()
    assisted_by_name = serializers.SerializerMethodField()
    order_code = serializers.SerializerMethodField()
    branch_name = serializers.CharField(source='branch.name', read_only=True)
    customer_address = serializers.SerializerMethodField()
    delivery_zone_name = serializers.SerializerMethodField()
    product_image_url = serializers.SerializerMethodField()
    product_thumbnail_url = serializers.SerializerMethodField()
    standard_caption = serializers.SerializerMethodField()

    class Meta:
        model = Sale
        fields = [
            'id',
            'code',
            'order',
            'order_code',
            'product',
            'is_manual',
            'product_name_snapshot',
            'product_code_snapshot',
            'product_image_url',
            'product_thumbnail_url',
            'branch',
            'branch_name',
            'reseller',
            'reseller_name',
            'assisted_by',
            'assisted_by_name',
            'sales_channel',
            'customer_name',
            'customer_phone',
            'customer_address',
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
            'delivery_zone_name',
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
            'standard_caption',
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

    def get_customer_address(self, obj) -> str:
        if obj.delivery_record_id and obj.delivery_record.customer_address:
            return obj.delivery_record.customer_address
        if obj.order_id and obj.order.customer_address:
            return obj.order.customer_address
        return ''

    def get_delivery_zone_name(self, obj) -> str:
        return obj.delivery_zone.name if obj.delivery_zone_id else ''

    def get_product_image_url(self, obj) -> str:
        url, _ = primary_product_image_urls(obj.product)
        return url

    def get_product_thumbnail_url(self, obj) -> str:
        _, thumb = primary_product_image_urls(obj.product)
        return thumb

    def get_standard_caption(self, obj) -> str:
        return build_standard_order_caption(
            order_code=self.get_order_code(obj) or obj.code,
            items=[
                {
                    'name': obj.product_name_snapshot,
                    'code': obj.product_code_snapshot,
                    'quantity': obj.quantity,
                    'unit_price': obj.unit_price,
                    'selected_options': obj.selected_options,
                    'packaging_notes': obj.packaging_notes,
                    'packaging_fee': obj.packaging_fee,
                }
            ],
            customer_name=obj.customer_name,
            customer_phone=obj.customer_phone,
            customer_address=self.get_customer_address(obj),
            delivery_method=obj.delivery_method,
            delivery_zone_name=self.get_delivery_zone_name(obj),
            delivery_fee=obj.delivery_fee,
            reseller_name=self.get_reseller_name(obj),
            sales_channel=obj.sales_channel,
            branch_name=obj.branch.name if obj.branch_id else '',
            customer_reference=obj.customer_reference,
        )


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


class ManualSaleEntryInputSerializer(serializers.Serializer):
    reseller = serializers.UUIDField()
    branch = serializers.UUIDField(required=False, allow_null=True)
    product_name = serializers.CharField(max_length=255)
    product_code = serializers.CharField(max_length=40, required=False, allow_blank=True, default='')
    quantity = serializers.IntegerField(min_value=1, default=1)
    unit_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.01'))
    wholesale_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.00'), required=False, allow_null=True)
    buying_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.00'), required=False, default=Decimal('0.00'))
    points_per_unit = serializers.IntegerField(min_value=0, required=False, default=0)
    customer_name = serializers.CharField(max_length=150, required=False, allow_blank=True, default='')
    customer_phone = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')
    customer_address = serializers.CharField(required=False, allow_blank=True, default='')
    customer_reference = serializers.CharField(required=False, allow_blank=True, default='')
    delivery_method = serializers.ChoiceField(choices=['pickup', 'delivery'], default='pickup')
    delivery_fee_method = serializers.ChoiceField(choices=['included', 'separate', 'custom'], default='separate')
    delivery_fee = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.00'), required=False, default=Decimal('0.00'))
    delivery_fee_payer = serializers.ChoiceField(choices=['customer', 'reseller', 'owner'], required=False, default=None, allow_null=True)
    delivery_zone = serializers.UUIDField(required=False, allow_null=True)
    additional_expense = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.00'), required=False, default=Decimal('0.00'))
    expense_note = serializers.CharField(max_length=255, required=False, allow_blank=True, default='')
    packaging_fee = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.00'), required=False, default=Decimal('0.00'))
    packaging_notes = serializers.CharField(required=False, allow_blank=True, default='')
    complete_immediately = serializers.BooleanField(required=False, default=True)
    sale_date = serializers.DateField(required=False, allow_null=True)

    def validate(self, attrs):
        if attrs.get('delivery_method') == 'delivery':
            if not (attrs.get('customer_name') or '').strip():
                raise serializers.ValidationError({'customer_name': 'Customer name is required for delivery.'})
            if not (attrs.get('customer_phone') or '').strip():
                raise serializers.ValidationError({'customer_phone': 'Customer phone number is required for delivery.'})
        if not attrs.get('delivery_fee_payer'):
            attrs['delivery_fee_payer'] = 'reseller' if attrs.get('delivery_fee_method') == 'included' else 'customer'
        return attrs
