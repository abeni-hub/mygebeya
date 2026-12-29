from decimal import Decimal
from rest_framework import serializers
from apps.inventory.serializers import primary_product_image_urls
from .models import CustomerInterest, Order, OrderItem, Reservation
from .services import build_standard_order_caption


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
    product_image_url = serializers.SerializerMethodField()
    product_thumbnail_url = serializers.SerializerMethodField()

    class Meta:
        model = OrderItem
        fields = [
            'id',
            'product',
            'product_name_snapshot',
            'product_code_snapshot',
            'product_image_url',
            'product_thumbnail_url',
            'wholesale_price_snapshot',
            'unit_price',
            'points_per_unit_snapshot',
            'quantity',
            'selected_options',
            'packaging_notes',
            'packaging_fee',
        ]

    def get_product_image_url(self, obj) -> str:
        url, _ = primary_product_image_urls(obj.product)
        return url

    def get_product_thumbnail_url(self, obj) -> str:
        _, thumb = primary_product_image_urls(obj.product)
        return thumb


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
    item_photo_url = serializers.SerializerMethodField()
    delivery_method = serializers.SerializerMethodField()
    delivery_zone_name = serializers.SerializerMethodField()
    delivery_fee = serializers.SerializerMethodField()
    standard_caption = serializers.SerializerMethodField()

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
            'item_photo_url',
            'delivery_method',
            'delivery_zone_name',
            'delivery_fee',
            'standard_caption',
            'items',
            'created_at',
        ]

    def get_reseller_name(self, obj) -> str:
        return obj.reseller.full_name if obj.reseller_id else ''

    def get_assisted_by_name(self, obj) -> str:
        return obj.assisted_by.full_name if obj.assisted_by_id else ''

    def _delivery_meta(self, obj) -> tuple[str, str, Decimal, str]:
        drec = getattr(obj, 'delivery_record', None)
        if drec is not None:
            return (
                drec.method or ('delivery' if obj.customer_address else 'pickup'),
                drec.zone.name if drec.zone_id else '',
                Decimal(drec.estimated_fee or 0),
                drec.fee_method or 'separate',
            )
        sales_list = list(obj.sales.all()) if hasattr(obj, 'sales') else []
        if sales_list:
            first = sales_list[0]
            fee_sum = sum((Decimal(s.delivery_fee or 0) for s in sales_list), Decimal('0.00'))
            return (
                first.delivery_method or ('delivery' if obj.customer_address else 'pickup'),
                first.delivery_zone.name if first.delivery_zone_id else '',
                fee_sum,
                first.delivery_fee_method or 'separate',
            )
        return ('delivery' if (obj.customer_address or '').strip() else 'pickup', '', Decimal('0.00'), 'separate')

    def get_item_photo_url(self, obj) -> str:
        items = list(obj.items.all())
        if not items:
            return ''
        url, _ = primary_product_image_urls(items[0].product)
        return url

    def get_delivery_method(self, obj) -> str:
        return self._delivery_meta(obj)[0]

    def get_delivery_zone_name(self, obj) -> str:
        return self._delivery_meta(obj)[1]

    def get_delivery_fee(self, obj) -> str:
        return f'{self._delivery_meta(obj)[2]:.2f}'

    def get_standard_caption(self, obj) -> str:
        method, zone_name, fee, fee_method = self._delivery_meta(obj)
        items_payload = [
            {
                'name': it.product_name_snapshot,
                'code': it.product_code_snapshot,
                'quantity': it.quantity,
                'unit_price': it.unit_price,
                'selected_options': it.selected_options,
                'packaging_notes': it.packaging_notes,
                'packaging_fee': it.packaging_fee,
            }
            for it in obj.items.all()
        ]
        return build_standard_order_caption(
            order_code=obj.code,
            items=items_payload,
            customer_name=obj.customer_name,
            customer_phone=obj.customer_phone,
            customer_address=obj.customer_address,
            delivery_method=method,
            delivery_fee_method=fee_method,
            delivery_zone_name=zone_name,
            delivery_fee=fee,
            reseller_name=self.get_reseller_name(obj),
            sales_channel=obj.sales_channel,
            branch_name=obj.branch.name if obj.branch_id else '',
            customer_reference=obj.customer_reference,
        )


class OrderCreateSerializer(serializers.Serializer):
    branch = serializers.UUIDField()
    reservation = serializers.UUIDField(required=False, allow_null=True)
    reseller = serializers.UUIDField(required=False, allow_null=True)
    sales_channel = serializers.ChoiceField(choices=Order.SalesChannel.values, required=False, default=Order.SalesChannel.RESELLER_DIRECT)
    customer_name = serializers.CharField(max_length=150, required=False, allow_blank=True, default='')
    customer_phone = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')
    customer_address = serializers.CharField(required=False, allow_blank=True, default='')
    customer_reference = serializers.CharField(required=False, allow_blank=True, default='')
    items = OrderItemInputSerializer(many=True)


class AttributionCorrectionSerializer(serializers.Serializer):
    sales_channel = serializers.ChoiceField(choices=Order.SalesChannel.values)
    reseller = serializers.UUIDField(required=False, allow_null=True)
    reason = serializers.CharField(min_length=3, max_length=500)
