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
        ]


class OrderItemInputSerializer(serializers.Serializer):
    product = serializers.UUIDField()
    quantity = serializers.IntegerField(min_value=1)
    unit_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0)


class OrderSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)

    class Meta:
        model = Order
        fields = [
            'id',
            'code',
            'reseller',
            'branch',
            'reservation',
            'customer_name',
            'customer_phone',
            'customer_address',
            'order_status',
            'delivery_status',
            'payment_status',
            'items',
            'created_at',
        ]


class OrderCreateSerializer(serializers.Serializer):
    branch = serializers.UUIDField()
    reservation = serializers.UUIDField(required=False, allow_null=True)
    customer_name = serializers.CharField(max_length=150)
    customer_phone = serializers.CharField(max_length=32)
    customer_address = serializers.CharField(required=False, allow_blank=True, default='')
    items = OrderItemInputSerializer(many=True)
