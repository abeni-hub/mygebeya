from rest_framework import serializers
from .models import CustomerInterest, Order, OrderItem, Reservation


class CustomerInterestSerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomerInterest
        fields = ['id', 'product', 'customer_name', 'customer_phone', 'note', 'created_at']
        read_only_fields = ['id', 'created_at']


class ReservationSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)
    branch_name = serializers.CharField(source='branch.name', read_only=True)
    reseller_name = serializers.CharField(source='reseller.full_name', read_only=True)

    class Meta:
        model = Reservation
        fields = [
            'id',
            'product',
            'product_name',
            'branch',
            'branch_name',
            'reseller',
            'reseller_name',
            'quantity',
            'customer_name',
            'customer_phone',
            'note',
            'status',
            'requested_at',
            'expires_at',
            'created_at',
        ]
        read_only_fields = ['id', 'reseller', 'status', 'requested_at', 'expires_at', 'created_at']


class OrderItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderItem
        fields = [
            'id',
            'product',
            'product_name_snapshot',
            'product_code_snapshot',
            'wholesale_price_snapshot',
            'unit_price',
            'points_per_unit_snapshot',
            'quantity',
            'selected_options',
            'packaging_notes',
            'packaging_fee',
        ]


class OrderItemInputSerializer(serializers.Serializer):
    product = serializers.UUIDField()
    quantity = serializers.IntegerField(min_value=1)
    unit_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0)
    selected_options = serializers.JSONField(required=False, default=list)
    packaging_notes = serializers.CharField(required=False, allow_blank=True, default='')
    extra_packaging_fee = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0, required=False, default=0)


class OrderSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)
    reseller_name = serializers.SerializerMethodField()
    assisted_by_name = serializers.SerializerMethodField()
    branch_name = serializers.CharField(source='branch.name', read_only=True)

    class Meta:
        model = Order
        fields = [
            'id',
            'code',
            'reseller',
            'reseller_name',
            'assisted_by',
            'assisted_by_name',
            'sales_channel',
            'branch',
            'branch_name',
            'reservation',
            'customer_name',
            'customer_phone',
            'customer_address',
            'customer_reference',
            'order_status',
            'delivery_status',
            'payment_status',
            'items',
            'created_at',
        ]

    def get_reseller_name(self, obj) -> str:
        return obj.reseller.full_name if obj.reseller_id else ''

    def get_assisted_by_name(self, obj) -> str:
        return obj.assisted_by.full_name if obj.assisted_by_id else ''


class OrderCreateSerializer(serializers.Serializer):
    branch = serializers.UUIDField()
    reservation = serializers.UUIDField(required=False, allow_null=True)
    reseller = serializers.UUIDField(required=False, allow_null=True)
    sales_channel = serializers.ChoiceField(choices=Order.SalesChannel.values, required=False, default=Order.SalesChannel.RESELLER_DIRECT)
    customer_name = serializers.CharField(max_length=150)
    customer_phone = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')
    customer_address = serializers.CharField(required=False, allow_blank=True, default='')
    customer_reference = serializers.CharField(required=False, allow_blank=True, default='')
    items = OrderItemInputSerializer(many=True)


class AttributionCorrectionSerializer(serializers.Serializer):
    sales_channel = serializers.ChoiceField(choices=Order.SalesChannel.values)
    reseller = serializers.UUIDField(required=False, allow_null=True)
    reason = serializers.CharField(min_length=3, max_length=500)
