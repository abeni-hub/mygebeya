from decimal import Decimal
from django.conf import settings
from django.db import models
from django.db.models import F, Q
from django.utils import timezone

from apps.common.models import TimeStampedUUIDModel
from apps.common.utils import generate_code


class Product(TimeStampedUUIDModel):
    class Category(models.TextChoices):
        WATCHES = 'Watches', 'Watches'
        PERFUMES = 'Perfumes', 'Perfumes'
        GLASSES = 'Glasses', 'Glasses'
        ACCESSORIES = 'Accessories', 'Accessories'
        OTHER = 'Other', 'Other'

    class StockMode(models.TextChoices):
        EXACT = 'exact', 'Exact quantity'
        AVAILABILITY_ONLY = 'availability-only', 'Availability only'

    class Status(models.TextChoices):
        ACTIVE = 'active', 'Active'
        TEMPORARILY_UNAVAILABLE = 'temporarily-unavailable', 'Temporarily unavailable'
        SOLD_OUT = 'sold-out', 'Sold out'
        ARCHIVED = 'archived', 'Archived'

    organization = models.ForeignKey(
        'organizations.Organization',
        on_delete=models.CASCADE,
        related_name='products',
    )
    code = models.CharField(max_length=40, db_index=True)
    name = models.CharField(max_length=255, db_index=True)
    brand = models.CharField(max_length=120, blank=True, default='', db_index=True)
    model = models.CharField(max_length=150, blank=True, default='')
    variant = models.CharField(max_length=150, blank=True, default='')
    barcode = models.CharField(max_length=64, blank=True, default='')
    manufacturer_model_number = models.CharField(max_length=100, blank=True, default='')
    description = models.TextField(blank=True, default='')
    category = models.CharField(max_length=32, choices=Category.choices, blank=True, default='', db_index=True)
    tags = models.JSONField(default=list, blank=True)
    buying_price = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    selling_price = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    wholesale_price = models.DecimalField(max_digits=12, decimal_places=2)
    points = models.PositiveIntegerField(default=0)
    stock_mode = models.CharField(max_length=24, choices=StockMode.choices, default=StockMode.EXACT)
    status = models.CharField(max_length=32, choices=Status.choices, default=Status.ACTIVE, db_index=True)
    assigned_resellers = models.ManyToManyField(
        settings.AUTH_USER_MODEL,
        blank=True,
        related_name='assigned_products',
    )
    is_reseller_exclusive = models.BooleanField(default=False, db_index=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_products',
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='updated_products',
    )

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(fields=['organization', 'code'], name='uniq_product_code_per_org'),
            models.CheckConstraint(condition=Q(wholesale_price__gte=Decimal('0.00')), name='chk_product_price_nonneg'),
            models.CheckConstraint(condition=Q(buying_price__gte=Decimal('0.00')), name='chk_product_buying_price_nonneg'),
            models.CheckConstraint(condition=Q(selling_price__gte=Decimal('0.00')), name='chk_product_selling_price_nonneg'),
        ]
        indexes = [
            models.Index(fields=['organization', 'status', 'category']),
            models.Index(fields=['organization', 'brand']),
        ]

    @property
    def effective_selling_price(self) -> Decimal:
        sp = Decimal(self.selling_price or 0)
        if sp > Decimal('0.00'):
            return sp.quantize(Decimal('0.01'))
        return Decimal(self.wholesale_price or 0).quantize(Decimal('0.01'))

    @property
    def owner_profit(self) -> Decimal:
        """Strict Owner Profit per unit: (selling_price - buying_price), excluding any reseller share."""
        return (self.effective_selling_price - Decimal(self.buying_price or 0)).quantize(Decimal('0.01'))

    def save(self, *args, **kwargs):
        if not self.code:
            self.code = generate_code('PRD', self.name or self.brand)
        if (self.selling_price is None or self.selling_price == Decimal('0.00')) and self.wholesale_price:
            self.selling_price = self.wholesale_price
        elif (self.wholesale_price is None or self.wholesale_price == Decimal('0.00')) and self.selling_price:
            self.wholesale_price = self.selling_price
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f'{self.name} ({self.code})'


class ProductImage(TimeStampedUUIDModel):
    class Angle(models.TextChoices):
        FRONT = 'Front', 'Front'
        BACK = 'Back', 'Back'
        SIDE = 'Side', 'Side'
        CLOSE_UP = 'Close-up', 'Close-up'
        PACKAGING = 'Packaging', 'Packaging'
        OTHER = 'Other', 'Other'

    class UploadStatus(models.TextChoices):
        PENDING = 'pending', 'Pending'
        CONFIRMED = 'confirmed', 'Confirmed'

    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name='images')
    storage_key = models.CharField(max_length=500, unique=True)
    thumbnail_key = models.CharField(max_length=500, blank=True, default='')
    url = models.URLField(max_length=700)
    thumbnail_url = models.URLField(max_length=700, blank=True, default='')
    alt = models.CharField(max_length=255, blank=True, default='')
    angle = models.CharField(max_length=20, choices=Angle.choices, default=Angle.FRONT)
    display_order = models.PositiveIntegerField(default=0)
    is_primary = models.BooleanField(default=False)
    file_size_bytes = models.PositiveIntegerField(default=0)
    mime_type = models.CharField(max_length=64, default='image/jpeg')
    width = models.PositiveIntegerField(null=True, blank=True)
    height = models.PositiveIntegerField(null=True, blank=True)
    upload_status = models.CharField(max_length=16, choices=UploadStatus.choices, default=UploadStatus.CONFIRMED)
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='uploaded_images',
    )

    class Meta:
        ordering = ['display_order', 'created_at']


class StockBatch(TimeStampedUUIDModel):
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name='batches')
    branch = models.ForeignKey('branches.Branch', on_delete=models.CASCADE, related_name='stock_batches')
    quantity_received = models.PositiveIntegerField()
    remaining_quantity = models.PositiveIntegerField()
    unit_price_at_arrival = models.DecimalField(max_digits=12, decimal_places=2)
    arrival_date = models.DateTimeField(default=timezone.now)
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='recorded_batches',
    )
    note = models.TextField(blank=True, default='')

    class Meta:
        ordering = ['-arrival_date', '-created_at']
        constraints = [
            models.CheckConstraint(condition=Q(remaining_quantity__lte=F('quantity_received')), name='chk_batch_rem_le_rec'),
        ]


class BranchStock(TimeStampedUUIDModel):
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name='branch_stocks')
    branch = models.ForeignKey('branches.Branch', on_delete=models.CASCADE, related_name='product_stocks')
    physical_quantity = models.PositiveIntegerField(default=0)
    reserved_quantity = models.PositiveIntegerField(default=0)
    committed_quantity = models.PositiveIntegerField(default=0)
    is_available = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['product', 'branch'], name='uniq_product_branch_stock'),
            models.CheckConstraint(
                condition=Q(physical_quantity__gte=F('reserved_quantity') + F('committed_quantity')),
                name='chk_branch_stock_available_nonneg',
            ),
        ]

    @property
    def available_quantity(self) -> int:
        return self.physical_quantity - self.reserved_quantity - self.committed_quantity


class StockMovement(TimeStampedUUIDModel):
    class Kind(models.TextChoices):
        OPENING = 'opening', 'Opening stock'
        ARRIVAL = 'arrival', 'Arrival'
        RESTOCK = 'restock', 'Restock'
        SALE = 'sale', 'Sale'
        RESERVATION_HOLD = 'reservation-hold', 'Reservation hold'
        RESERVATION_RELEASE = 'reservation-release', 'Reservation release'
        TRANSFER_OUT = 'transfer-out', 'Transfer out'
        TRANSFER_IN = 'transfer-in', 'Transfer in'
        RETURN = 'return', 'Customer return'
        ADJUSTMENT = 'adjustment', 'Manual adjustment'
        DAMAGED = 'damaged', 'Damaged stock'
        LOST = 'lost', 'Lost stock'

    organization = models.ForeignKey(
        'organizations.Organization',
        on_delete=models.CASCADE,
        related_name='stock_movements',
    )
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name='movements')
    branch = models.ForeignKey('branches.Branch', on_delete=models.SET_NULL, null=True, blank=True, related_name='movements')
    kind = models.CharField(max_length=24, choices=Kind.choices, db_index=True)
    quantity = models.IntegerField()
    previous_balance = models.IntegerField(default=0)
    new_balance = models.IntegerField(default=0)
    unit_price_at_arrival = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    reference_type = models.CharField(max_length=50, blank=True, default='')
    reference_id = models.CharField(max_length=64, blank=True, default='')
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='stock_movements',
    )
    note = models.TextField(blank=True, default='')

    class Meta:
        ordering = ['-created_at']


class StockTransfer(TimeStampedUUIDModel):
    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        REQUESTED = 'requested', 'Requested'
        APPROVED = 'approved', 'Approved'
        DISPATCHED = 'dispatched', 'Dispatched'
        RECEIVED = 'received', 'Received'
        PARTIALLY_RECEIVED = 'partially-received', 'Partially received'
        CANCELLED = 'cancelled', 'Cancelled'

    organization = models.ForeignKey(
        'organizations.Organization',
        on_delete=models.CASCADE,
        related_name='stock_transfers',
    )
    code = models.CharField(max_length=40, unique=True)
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name='transfers')
    from_branch = models.ForeignKey('branches.Branch', on_delete=models.CASCADE, related_name='outgoing_transfers')
    to_branch = models.ForeignKey('branches.Branch', on_delete=models.CASCADE, related_name='incoming_transfers')
    quantity = models.PositiveIntegerField()
    dispatched_quantity = models.PositiveIntegerField(default=0)
    received_quantity = models.PositiveIntegerField(default=0)
    damaged_quantity = models.PositiveIntegerField(default=0)
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.REQUESTED, db_index=True)
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='requested_transfers',
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='approved_transfers',
    )
    received_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='received_transfers',
    )
    note = models.TextField(blank=True, default='')
    received_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']

    def save(self, *args, **kwargs):
        if not self.code:
            self.code = generate_code('TR')
        super().save(*args, **kwargs)


class ProductOptionGroup(TimeStampedUUIDModel):
    class SelectionMode(models.TextChoices):
        SINGLE = 'single', 'Single choice'
        MULTIPLE = 'multiple', 'Multiple choices'

    organization = models.ForeignKey(
        'organizations.Organization',
        on_delete=models.CASCADE,
        related_name='product_option_groups',
    )
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True, default='')
    selection_mode = models.CharField(max_length=16, choices=SelectionMode.choices, default=SelectionMode.SINGLE)
    is_required = models.BooleanField(default=False)
    allow_custom_note = models.BooleanField(default=False)
    apply_to_all = models.BooleanField(default=False)
    categories = models.JSONField(default=list, blank=True)
    products = models.ManyToManyField(Product, blank=True, related_name='option_groups')
    active = models.BooleanField(default=True, db_index=True)
    display_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ['display_order', 'name']

    def __str__(self) -> str:
        return f'{self.name} ({self.organization.name})'


class ProductOptionChoice(TimeStampedUUIDModel):
    group = models.ForeignKey(ProductOptionGroup, on_delete=models.CASCADE, related_name='choices')
    label = models.CharField(max_length=120)
    price = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    allow_custom_price = models.BooleanField(default=False)
    display_order = models.PositiveIntegerField(default=0)
    active = models.BooleanField(default=True)
    tracked_product = models.ForeignKey(
        Product,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='packaging_choice_links',
    )
    tracked_quantity_per_unit = models.PositiveIntegerField(default=1)

    class Meta:
        ordering = ['display_order', 'label']

    def __str__(self) -> str:
        return f'{self.group.name}: {self.label}'
