from decimal import Decimal
from rest_framework import serializers
from .models import (
    BranchStock,
    Product,
    ProductImage,
    ProductOptionChoice,
    ProductOptionGroup,
    StockBatch,
    StockMovement,
    StockTransfer,
)


class ProductImageSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductImage
        fields = [
            'id',
            'product',
            'storage_key',
            'thumbnail_key',
            'url',
            'thumbnail_url',
            'alt',
            'angle',
            'display_order',
            'is_primary',
            'file_size_bytes',
            'mime_type',
            'width',
            'height',
            'upload_status',
            'created_at',
        ]
        read_only_fields = ['id', 'storage_key', 'upload_status', 'created_at']


class ConfirmImageSerializer(serializers.Serializer):
    width = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    height = serializers.IntegerField(min_value=1, required=False, allow_null=True)


class ReorderImagesSerializer(serializers.Serializer):
    product = serializers.UUIDField()
    image_ids = serializers.ListField(child=serializers.UUIDField(), allow_empty=False)


class PresignImageSerializer(serializers.Serializer):
    product = serializers.UUIDField()
    mime_type = serializers.CharField()
    file_size_bytes = serializers.IntegerField(min_value=1)
    angle = serializers.ChoiceField(choices=ProductImage.Angle.choices, default=ProductImage.Angle.FRONT)
    alt = serializers.CharField(required=False, allow_blank=True, default='')
    is_primary = serializers.BooleanField(required=False, default=False)


class BranchStockSerializer(serializers.ModelSerializer):
    branch_id = serializers.UUIDField(source='branch.id', read_only=True)
    branch_name = serializers.CharField(source='branch.name', read_only=True)
    branch_code = serializers.CharField(source='branch.code', read_only=True)
    available_quantity = serializers.IntegerField(read_only=True)

    class Meta:
        model = BranchStock
        fields = [
            'branch_id',
            'branch_name',
            'branch_code',
            'physical_quantity',
            'reserved_quantity',
            'committed_quantity',
            'available_quantity',
            'is_available',
            'updated_at',
        ]


class ProductSerializer(serializers.ModelSerializer):
    images = ProductImageSerializer(many=True, read_only=True)
    branch_stock = BranchStockSerializer(source='branch_stocks', many=True, read_only=True)
    quantity = serializers.SerializerMethodField()
    last_piece = serializers.SerializerMethodField()

    class Meta:
        model = Product
        fields = [
            'id',
            'code',
            'name',
            'brand',
            'model',
            'variant',
            'barcode',
            'manufacturer_model_number',
            'description',
            'category',
            'wholesale_price',
            'points',
            'stock_mode',
            'status',
            'quantity',
            'last_piece',
            'images',
            'branch_stock',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def get_quantity(self, obj: Product):
        if obj.stock_mode == Product.StockMode.AVAILABILITY_ONLY:
            return None
        return sum(bs.available_quantity for bs in obj.branch_stocks.all())

    def get_last_piece(self, obj: Product) -> bool:
        if obj.stock_mode == Product.StockMode.AVAILABILITY_ONLY:
            return False
        return self.get_quantity(obj) == 1


class ProductListSerializer(ProductSerializer):
    primary_image = serializers.SerializerMethodField()

    class Meta(ProductSerializer.Meta):
        fields = [
            'id',
            'code',
            'name',
            'brand',
            'model',
            'variant',
            'barcode',
            'description',
            'category',
            'wholesale_price',
            'points',
            'stock_mode',
            'status',
            'quantity',
            'last_piece',
            'primary_image',
            'images',
            'branch_stock',
            'created_at',
        ]

    def get_primary_image(self, obj: Product):
        imgs = list(obj.images.all())
        if not imgs:
            return None
        primary = next((i for i in imgs if i.is_primary), imgs[0])
        return {
            'id': str(primary.id),
            'url': primary.thumbnail_url or primary.url,
            'full_url': primary.url,
            'thumbnail_url': primary.thumbnail_url,
            'angle': primary.angle,
        }


class ProductCreateInputSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=255)
    category = serializers.ChoiceField(choices=Product.Category.choices, required=False, allow_blank=True, default='')
    wholesale_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.01'))
    points = serializers.IntegerField(min_value=0, default=0)
    brand = serializers.CharField(required=False, allow_blank=True, default='')
    model = serializers.CharField(required=False, allow_blank=True, default='')
    variant = serializers.CharField(required=False, allow_blank=True, default='')
    barcode = serializers.CharField(required=False, allow_blank=True, default='')
    manufacturer_model_number = serializers.CharField(required=False, allow_blank=True, default='')
    description = serializers.CharField(required=False, allow_blank=True, default='')
    stock_mode = serializers.ChoiceField(choices=Product.StockMode.choices, default=Product.StockMode.EXACT)
    branch_id = serializers.UUIDField(required=False, allow_null=True)
    initial_quantity = serializers.IntegerField(min_value=0, default=0)
    note = serializers.CharField(required=False, allow_blank=True, default='Initial stock')


class StockBatchSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)
    branch_name = serializers.CharField(source='branch.name', read_only=True)

    class Meta:
        model = StockBatch
        fields = [
            'id',
            'product',
            'product_name',
            'branch',
            'branch_name',
            'quantity_received',
            'remaining_quantity',
            'unit_price_at_arrival',
            'arrival_date',
            'note',
            'created_at',
        ]
        read_only_fields = ['id', 'remaining_quantity', 'created_at']


class ReceiveStockSerializer(serializers.Serializer):
    product = serializers.UUIDField()
    branch = serializers.UUIDField()
    quantity = serializers.IntegerField(min_value=1)
    unit_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0, required=False)
    note = serializers.CharField(required=False, allow_blank=True, default='')


class StockAdjustmentInputSerializer(serializers.Serializer):
    product = serializers.UUIDField()
    branch = serializers.UUIDField()
    delta = serializers.IntegerField()
    kind = serializers.ChoiceField(choices=StockMovement.Kind.choices, default=StockMovement.Kind.ADJUSTMENT)
    note = serializers.CharField(required=False, allow_blank=True, default='')


class StockMovementSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)
    branch_name = serializers.CharField(source='branch.name', read_only=True)
    recorded_by_name = serializers.CharField(source='recorded_by.full_name', read_only=True)

    class Meta:
        model = StockMovement
        fields = [
            'id',
            'product',
            'product_name',
            'branch',
            'branch_name',
            'kind',
            'quantity',
            'previous_balance',
            'new_balance',
            'unit_price_at_arrival',
            'reference_type',
            'reference_id',
            'recorded_by_name',
            'note',
            'created_at',
        ]


class StockTransferSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)
    from_branch_name = serializers.CharField(source='from_branch.name', read_only=True)
    to_branch_name = serializers.CharField(source='to_branch.name', read_only=True)

    class Meta:
        model = StockTransfer
        fields = [
            'id',
            'code',
            'product',
            'product_name',
            'from_branch',
            'from_branch_name',
            'to_branch',
            'to_branch_name',
            'quantity',
            'dispatched_quantity',
            'received_quantity',
            'damaged_quantity',
            'status',
            'note',
            'created_at',
            'received_at',
        ]
        read_only_fields = [
            'id',
            'code',
            'dispatched_quantity',
            'received_quantity',
            'damaged_quantity',
            'status',
            'created_at',
            'received_at',
        ]


class ReceiveTransferSerializer(serializers.Serializer):
    received_quantity = serializers.IntegerField(min_value=0, required=False)
    damaged_quantity = serializers.IntegerField(min_value=0, default=0)
    note = serializers.CharField(required=False, allow_blank=True, default='')


class ProductOptionChoiceSerializer(serializers.ModelSerializer):
    tracked_product_name = serializers.CharField(source='tracked_product.name', read_only=True)

    class Meta:
        model = ProductOptionChoice
        fields = [
            'id',
            'label',
            'price',
            'allow_custom_price',
            'display_order',
            'active',
            'tracked_product',
            'tracked_product_name',
            'tracked_quantity_per_unit',
        ]
        read_only_fields = ['id', 'tracked_product_name']


class ProductOptionGroupSerializer(serializers.ModelSerializer):
    choices = ProductOptionChoiceSerializer(many=True, read_only=True)
    products = serializers.PrimaryKeyRelatedField(many=True, read_only=True)

    class Meta:
        model = ProductOptionGroup
        fields = [
            'id',
            'name',
            'description',
            'selection_mode',
            'is_required',
            'allow_custom_note',
            'apply_to_all',
            'categories',
            'products',
            'active',
            'display_order',
            'choices',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']


class ProductOptionChoiceInputSerializer(serializers.Serializer):
    id = serializers.UUIDField(required=False, allow_null=True)
    label = serializers.CharField(max_length=120)
    price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.00'), required=False, default=Decimal('0.00'))
    allow_custom_price = serializers.BooleanField(required=False, default=False)
    display_order = serializers.IntegerField(min_value=0, default=0)
    active = serializers.BooleanField(default=True)
    tracked_product = serializers.UUIDField(required=False, allow_null=True)
    tracked_quantity_per_unit = serializers.IntegerField(min_value=1, default=1)


class ProductOptionGroupWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    description = serializers.CharField(required=False, allow_blank=True, default='')
    selection_mode = serializers.ChoiceField(
        choices=ProductOptionGroup.SelectionMode.choices,
        default=ProductOptionGroup.SelectionMode.SINGLE,
    )
    is_required = serializers.BooleanField(default=False)
    allow_custom_note = serializers.BooleanField(default=False)
    apply_to_all = serializers.BooleanField(default=False)
    categories = serializers.ListField(
        child=serializers.ChoiceField(choices=Product.Category.choices),
        required=False,
        default=list,
    )
    products = serializers.ListField(
        child=serializers.UUIDField(),
        required=False,
        default=list,
    )
    active = serializers.BooleanField(default=True)
    display_order = serializers.IntegerField(min_value=0, default=0)
    choices = ProductOptionChoiceInputSerializer(many=True, allow_empty=False)
