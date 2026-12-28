from decimal import Decimal
from rest_framework import serializers
from apps.accounts.models import User
from apps.promotions.matching import normalize_str_list
from apps.promotions.models import Promotion
from apps.promotions.services import resolve_active_customer_promo_for_product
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


def primary_product_image_obj(product: Product | None) -> ProductImage | None:
    if product is None:
        return None
    imgs = list(product.images.all())
    if not imgs:
        return None
    confirmed = [i for i in imgs if i.upload_status == ProductImage.UploadStatus.CONFIRMED]
    pool = confirmed or imgs
    return next((i for i in pool if i.is_primary), pool[0])


def primary_product_image_urls(product: Product | None) -> tuple[str, str]:
    chosen = primary_product_image_obj(product)
    if chosen is None:
        return '', ''
    return chosen.url or '', chosen.thumbnail_url or chosen.url or ''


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
    selling_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.01'), required=False)
    buying_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.00'), required=False)
    wholesale_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.01'), required=False)
    owner_profit = serializers.SerializerMethodField()
    assigned_resellers = serializers.PrimaryKeyRelatedField(
        many=True,
        queryset=User.objects.filter(role=User.Role.RESELLER),
        required=False,
    )
    assigned_reseller_details = serializers.SerializerMethodField()
    assigned_to_me = serializers.SerializerMethodField()
    promotional_price = serializers.SerializerMethodField()
    effective_customer_price = serializers.SerializerMethodField()
    active_promotion = serializers.SerializerMethodField()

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
            'tags',
            'buying_price',
            'selling_price',
            'wholesale_price',
            'promotional_price',
            'effective_customer_price',
            'active_promotion',
            'owner_profit',
            'points',
            'stock_mode',
            'status',
            'quantity',
            'last_piece',
            'assigned_resellers',
            'assigned_reseller_details',
            'is_reseller_exclusive',
            'assigned_to_me',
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

    def get_owner_profit(self, obj: Product) -> str:
        return f'{obj.owner_profit:.2f}'

    def _active_customer_promo(self, obj: Product) -> dict | None:
        cache = self.context.setdefault('_promo_cache', {})
        key = str(obj.id)
        if key not in cache:
            preloaded = self.context.get('active_customer_promos')
            cache[key] = resolve_active_customer_promo_for_product(
                product=obj,
                promos=preloaded,
            )
        return cache[key]

    def get_active_promotion(self, obj: Product):
        return self._active_customer_promo(obj)

    def get_promotional_price(self, obj: Product):
        promo = self._active_customer_promo(obj)
        return promo['discounted_price'] if promo else None

    def get_effective_customer_price(self, obj: Product) -> str:
        promo = self._active_customer_promo(obj)
        if promo:
            return promo['discounted_price']
        return f'{obj.effective_selling_price:.2f}'

    def get_assigned_reseller_details(self, obj: Product) -> list[dict]:
        request = self.context.get('request')
        if request and request.user.is_authenticated and request.user.role == 'reseller':
            return []
        return [
            {
                'id': str(u.id),
                'name': u.full_name,
                'phone': u.phone,
            }
            for u in obj.assigned_resellers.all()
        ]

    def get_assigned_to_me(self, obj: Product) -> bool:
        request = self.context.get('request')
        if not (request and request.user.is_authenticated):
            return False
        return any(u.id == request.user.id for u in obj.assigned_resellers.all())

    def validate(self, attrs):
        request = self.context.get('request')
        if 'assigned_resellers' in attrs and request and request.user.is_authenticated:
            bad = [u for u in attrs['assigned_resellers'] if u.organization_id != request.user.organization_id]
            if bad:
                raise serializers.ValidationError({'assigned_resellers': 'All assigned resellers must belong to your organization.'})

        final_exclusive = attrs.get(
            'is_reseller_exclusive',
            getattr(self.instance, 'is_reseller_exclusive', False),
        )
        if 'assigned_resellers' in attrs:
            final_resellers = attrs['assigned_resellers']
        elif self.instance is not None:
            final_resellers = list(self.instance.assigned_resellers.all())
        else:
            final_resellers = []

        if final_exclusive and not final_resellers:
            raise serializers.ValidationError({
                'assigned_resellers': 'Assign at least one reseller when exclusive mode is enabled.'
            })

        if 'selling_price' in attrs and 'wholesale_price' not in attrs:
            attrs['wholesale_price'] = attrs['selling_price']
        elif 'wholesale_price' in attrs and 'selling_price' not in attrs:
            attrs['selling_price'] = attrs['wholesale_price']
        if 'tags' in attrs:
            attrs['tags'] = normalize_str_list(attrs['tags'])
        if 'brand' in attrs and attrs['brand'] is not None:
            attrs['brand'] = attrs['brand'].strip()
        return attrs

    def to_representation(self, instance):
        data = super().to_representation(instance)
        request = self.context.get('request')
        if request and request.user.is_authenticated and request.user.role == 'reseller':
            # Supplier buying cost & owner profit are private to owner/staff
            data.pop('buying_price', None)
            data.pop('owner_profit', None)
            uid = str(request.user.id)
            assigned_ids = {str(x) for x in (data.get('assigned_resellers') or [])}
            data['assigned_resellers'] = [uid] if uid in assigned_ids else []
            data['assigned_reseller_details'] = []
        return data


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
            'tags',
            'buying_price',
            'selling_price',
            'wholesale_price',
            'promotional_price',
            'effective_customer_price',
            'active_promotion',
            'owner_profit',
            'points',
            'stock_mode',
            'status',
            'quantity',
            'last_piece',
            'assigned_resellers',
            'assigned_reseller_details',
            'is_reseller_exclusive',
            'assigned_to_me',
            'primary_image',
            'images',
            'branch_stock',
            'created_at',
        ]

    def get_primary_image(self, obj: Product):
        primary = primary_product_image_obj(obj)
        if primary is None:
            return None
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
    tags = serializers.ListField(child=serializers.CharField(max_length=120), required=False, default=list)
    buying_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.00'), required=False, default=Decimal('0.00'))
    selling_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.01'), required=False)
    wholesale_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.01'), required=False)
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
    assigned_resellers = serializers.ListField(child=serializers.UUIDField(), required=False, default=list)
    is_reseller_exclusive = serializers.BooleanField(required=False, default=False)

    def validate(self, attrs):
        if attrs.get('selling_price') is None and attrs.get('wholesale_price') is None:
            raise serializers.ValidationError({'selling_price': 'Selling price is required.'})
        if attrs.get('is_reseller_exclusive') and not attrs.get('assigned_resellers'):
            raise serializers.ValidationError({'assigned_resellers': 'Assign at least one reseller when exclusive mode is enabled.'})
        return attrs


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
