import re
from decimal import Decimal
from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from apps.audit.services import log_audit
from apps.branches.models import Branch
from apps.common.exceptions import ConflictError, DomainError, InsufficientStockError
from apps.notifications.models import Notification
from apps.notifications.services import emit_notification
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


def _norm(val: str) -> str:
    return re.sub(r'[^a-z0-9]', '', (val or '').lower())


def find_similar_products(organization, brand: str, model: str = '', variant: str = '', exclude_id=None):
    """Return possible duplicate listings for warning only; never merge."""
    if not brand:
        return Product.objects.none()
    qs = Product.objects.filter(organization=organization, brand__iexact=brand.strip())
    if exclude_id:
        qs = qs.exclude(id=exclude_id)
    target_key = '|'.join(filter(None, [_norm(model), _norm(variant)]))
    matches = []
    for p in qs:
        p_key = '|'.join(filter(None, [_norm(p.model), _norm(p.variant)]))
        if (not target_key and not p_key) or (target_key and p_key and target_key == p_key):
            matches.append(p)
    return matches


def sync_product_status(product: Product) -> None:
    if product.status in (Product.Status.ARCHIVED, Product.Status.TEMPORARILY_UNAVAILABLE):
        return
    if product.stock_mode == Product.StockMode.EXACT:
        agg = product.branch_stocks.aggregate(
            total_avail=Sum('physical_quantity') - Sum('reserved_quantity') - Sum('committed_quantity')
        )
        total = agg['total_avail'] or 0
        new_status = Product.Status.ACTIVE if total > 0 else Product.Status.SOLD_OUT
    else:
        any_avail = product.branch_stocks.filter(is_available=True).exists()
        new_status = Product.Status.ACTIVE if any_avail else Product.Status.SOLD_OUT

    if product.status != new_status:
        product.status = new_status
        product.save(update_fields=['status', 'updated_at'])


@transaction.atomic
def create_product(
    *,
    organization,
    user,
    name: str,
    wholesale_price: Decimal,
    category: str = '',
    points: int = 0,
    brand: str = '',
    model: str = '',
    variant: str = '',
    barcode: str = '',
    manufacturer_model_number: str = '',
    description: str = '',
    stock_mode: str = Product.StockMode.EXACT,
    branch: Branch | None = None,
    initial_quantity: int = 0,
    note: str = 'Initial stock',
):
    similar = find_similar_products(organization, brand=brand, model=model, variant=variant)
    product = Product.objects.create(
        organization=organization,
        name=name,
        brand=brand,
        model=model,
        variant=variant,
        barcode=barcode,
        manufacturer_model_number=manufacturer_model_number,
        description=description,
        category=category,
        wholesale_price=wholesale_price,
        points=points,
        stock_mode=stock_mode,
        status=Product.Status.ACTIVE if (stock_mode == Product.StockMode.AVAILABILITY_ONLY or initial_quantity > 0) else Product.Status.SOLD_OUT,
        created_by=user,
        updated_by=user,
    )
    if branch is not None:
        if branch.organization_id != organization.id:
            raise DomainError('Branch does not belong to your organization.')
        if stock_mode == Product.StockMode.EXACT and initial_quantity > 0:
            receive_stock(
                product=product,
                branch=branch,
                quantity=initial_quantity,
                unit_price=wholesale_price,
                user=user,
                note=note,
                kind=StockMovement.Kind.OPENING,
            )
        else:
            BranchStock.objects.get_or_create(
                product=product,
                branch=branch,
                defaults={'physical_quantity': 0, 'is_available': True},
            )
    log_audit(
        organization=organization,
        user=user,
        branch=branch,
        action='product.created',
        entity_type='Product',
        entity_id=str(product.id),
        after_data={'code': product.code, 'name': product.name, 'initial_quantity': initial_quantity},
    )
    return product, similar


@transaction.atomic
def receive_stock(
    *,
    product: Product,
    branch: Branch,
    quantity: int,
    unit_price: Decimal | None = None,
    user=None,
    note: str = '',
    kind: str = StockMovement.Kind.ARRIVAL,
) -> StockBatch:
    if quantity <= 0:
        raise DomainError('Incoming stock quantity must be positive.')
    if branch.organization_id != product.organization_id:
        raise DomainError('Branch and product must belong to the same organization.')

    price = unit_price if unit_price is not None else product.wholesale_price
    bs, _ = BranchStock.objects.select_for_update().get_or_create(
        product=product,
        branch=branch,
        defaults={'physical_quantity': 0, 'reserved_quantity': 0, 'committed_quantity': 0},
    )
    prev = bs.physical_quantity
    bs.physical_quantity = prev + quantity
    bs.is_available = True
    bs.save(update_fields=['physical_quantity', 'is_available', 'updated_at'])

    batch = StockBatch.objects.create(
        product=product,
        branch=branch,
        quantity_received=quantity,
        remaining_quantity=quantity,
        unit_price_at_arrival=price,
        recorded_by=user,
        note=note,
    )
    StockMovement.objects.create(
        organization=product.organization,
        product=product,
        branch=branch,
        kind=kind,
        quantity=quantity,
        previous_balance=prev,
        new_balance=bs.physical_quantity,
        unit_price_at_arrival=price,
        reference_type='StockBatch',
        reference_id=str(batch.id),
        recorded_by=user,
        note=note,
    )
    sync_product_status(product)
    return batch


@transaction.atomic
def adjust_stock(
    *,
    product: Product,
    branch: Branch,
    delta: int,
    user=None,
    note: str = '',
    kind: str = StockMovement.Kind.ADJUSTMENT,
    reference_type: str = '',
    reference_id: str = '',
) -> BranchStock:
    if delta == 0:
        raise DomainError('Adjustment delta cannot be zero.')
    bs, _ = BranchStock.objects.select_for_update().get_or_create(
        product=product,
        branch=branch,
        defaults={'physical_quantity': 0, 'reserved_quantity': 0, 'committed_quantity': 0},
    )
    prev = bs.physical_quantity
    new_phys = prev + delta
    if new_phys < 0:
        raise InsufficientStockError('Stock adjustment would result in negative physical stock.')
    if new_phys < (bs.reserved_quantity + bs.committed_quantity):
        raise InsufficientStockError('Cannot reduce physical stock below reserved and committed quantities.')

    bs.physical_quantity = new_phys
    bs.save(update_fields=['physical_quantity', 'updated_at'])

    StockMovement.objects.create(
        organization=product.organization,
        product=product,
        branch=branch,
        kind=kind,
        quantity=delta,
        previous_balance=prev,
        new_balance=new_phys,
        reference_type=reference_type,
        reference_id=reference_id,
        recorded_by=user,
        note=note,
    )
    sync_product_status(product)
    log_audit(
        organization=product.organization,
        user=user,
        branch=branch,
        action='stock.adjusted',
        entity_type='BranchStock',
        entity_id=str(bs.id),
        before_data={'physical_quantity': prev},
        after_data={'physical_quantity': new_phys, 'delta': delta, 'kind': kind},
        reason=note,
    )
    return bs


@transaction.atomic
def request_stock_transfer(
    *,
    product: Product,
    from_branch: Branch,
    to_branch: Branch,
    quantity: int,
    user,
    note: str = '',
) -> StockTransfer:
    if from_branch.id == to_branch.id:
        raise DomainError('Source and destination branches must be different.')
    if quantity <= 0:
        raise DomainError('Transfer quantity must be positive.')
    if from_branch.organization_id != product.organization_id or to_branch.organization_id != product.organization_id:
        raise DomainError('All entities must belong to the same organization.')

    bs = BranchStock.objects.select_for_update().filter(product=product, branch=from_branch).first()
    avail = bs.available_quantity if bs else 0
    if product.stock_mode == Product.StockMode.EXACT and avail < quantity:
        raise InsufficientStockError(f'Source branch only has {avail} available units.')

    transfer = StockTransfer.objects.create(
        organization=product.organization,
        product=product,
        from_branch=from_branch,
        to_branch=to_branch,
        quantity=quantity,
        status=StockTransfer.Status.REQUESTED,
        requested_by=user,
        note=note,
    )
    emit_notification(
        organization=product.organization,
        audience=Notification.Audience.OWNER,
        title='Stock transfer requested',
        body=f'{quantity} unit(s) of {product.name} requested from {from_branch.name} to {to_branch.name}.',
        kind=Notification.Kind.INFO,
    )
    return transfer


@transaction.atomic
def approve_stock_transfer(*, transfer: StockTransfer, user) -> StockTransfer:
    transfer = StockTransfer.objects.select_for_update().get(id=transfer.id)
    if transfer.status not in (StockTransfer.Status.DRAFT, StockTransfer.Status.REQUESTED):
        raise ConflictError(f'Cannot approve transfer in status "{transfer.status}".')
    transfer.status = StockTransfer.Status.APPROVED
    transfer.approved_by = user
    transfer.save(update_fields=['status', 'approved_by', 'updated_at'])
    return transfer


@transaction.atomic
def dispatch_stock_transfer(*, transfer: StockTransfer, user) -> StockTransfer:
    transfer = StockTransfer.objects.select_for_update().get(id=transfer.id)
    if transfer.status not in (StockTransfer.Status.APPROVED, StockTransfer.Status.REQUESTED):
        raise ConflictError(f'Cannot dispatch transfer in status "{transfer.status}".')

    if transfer.product.stock_mode == Product.StockMode.EXACT:
        bs = BranchStock.objects.select_for_update().filter(
            product=transfer.product, branch=transfer.from_branch
        ).first()
        if not bs or bs.available_quantity < transfer.quantity:
            raise InsufficientStockError('Insufficient available stock in source branch to dispatch.')
        prev = bs.physical_quantity
        bs.physical_quantity = prev - transfer.quantity
        bs.save(update_fields=['physical_quantity', 'updated_at'])

        StockMovement.objects.create(
            organization=transfer.organization,
            product=transfer.product,
            branch=transfer.from_branch,
            kind=StockMovement.Kind.TRANSFER_OUT,
            quantity=-transfer.quantity,
            previous_balance=prev,
            new_balance=bs.physical_quantity,
            reference_type='StockTransfer',
            reference_id=str(transfer.id),
            recorded_by=user,
            note=f'{transfer.code} dispatched to {transfer.to_branch.name}',
        )

    transfer.dispatched_quantity = transfer.quantity
    transfer.status = StockTransfer.Status.DISPATCHED
    transfer.save(update_fields=['dispatched_quantity', 'status', 'updated_at'])
    sync_product_status(transfer.product)
    return transfer


@transaction.atomic
def receive_stock_transfer(
    *,
    transfer: StockTransfer,
    user,
    received_quantity: int | None = None,
    damaged_quantity: int = 0,
    note: str = '',
) -> StockTransfer:
    transfer = StockTransfer.objects.select_for_update().get(id=transfer.id)
    if transfer.status != StockTransfer.Status.DISPATCHED:
        raise ConflictError('Only dispatched transfers can be received.')

    qty_to_receive = transfer.dispatched_quantity if received_quantity is None else received_quantity
    if qty_to_receive < 0 or damaged_quantity < 0 or (qty_to_receive + damaged_quantity) > transfer.dispatched_quantity:
        raise DomainError('Received + damaged quantities cannot exceed dispatched quantity.')

    if transfer.product.stock_mode == Product.StockMode.EXACT and qty_to_receive > 0:
        dest_bs, _ = BranchStock.objects.select_for_update().get_or_create(
            product=transfer.product,
            branch=transfer.to_branch,
            defaults={'physical_quantity': 0, 'reserved_quantity': 0, 'committed_quantity': 0},
        )
        prev = dest_bs.physical_quantity
        dest_bs.physical_quantity = prev + qty_to_receive
        dest_bs.is_available = True
        dest_bs.save(update_fields=['physical_quantity', 'is_available', 'updated_at'])

        StockMovement.objects.create(
            organization=transfer.organization,
            product=transfer.product,
            branch=transfer.to_branch,
            kind=StockMovement.Kind.TRANSFER_IN,
            quantity=qty_to_receive,
            previous_balance=prev,
            new_balance=dest_bs.physical_quantity,
            reference_type='StockTransfer',
            reference_id=str(transfer.id),
            recorded_by=user,
            note=note or f'{transfer.code} received from {transfer.from_branch.name}',
        )

    if damaged_quantity > 0:
        StockMovement.objects.create(
            organization=transfer.organization,
            product=transfer.product,
            branch=transfer.to_branch,
            kind=StockMovement.Kind.DAMAGED,
            quantity=0,
            previous_balance=0,
            new_balance=0,
            reference_type='StockTransfer',
            reference_id=str(transfer.id),
            recorded_by=user,
            note=f'{damaged_quantity} damaged in transit ({transfer.code})',
        )

    transfer.received_quantity = qty_to_receive
    transfer.damaged_quantity = damaged_quantity
    transfer.received_by = user
    transfer.received_at = timezone.now()
    transfer.status = (
        StockTransfer.Status.RECEIVED
        if qty_to_receive == transfer.dispatched_quantity and damaged_quantity == 0
        else StockTransfer.Status.PARTIALLY_RECEIVED
    )
    transfer.save(
        update_fields=['received_quantity', 'damaged_quantity', 'received_by', 'received_at', 'status', 'updated_at']
    )
    sync_product_status(transfer.product)
    log_audit(
        organization=transfer.organization,
        user=user,
        branch=transfer.to_branch,
        action='transfer.received',
        entity_type='StockTransfer',
        entity_id=str(transfer.id),
        after_data={'status': transfer.status, 'received_quantity': qty_to_receive, 'damaged_quantity': damaged_quantity},
    )
    emit_notification(
        organization=transfer.organization,
        audience=Notification.Audience.OWNER,
        title='Stock transfer received',
        body=f'{transfer.code}: {qty_to_receive} unit(s) of {transfer.product.name} received at {transfer.to_branch.name}.',
        kind=Notification.Kind.SUCCESS,
    )
    return transfer


@transaction.atomic
def cancel_stock_transfer(*, transfer: StockTransfer, user, note: str = '') -> StockTransfer:
    transfer = StockTransfer.objects.select_for_update().get(id=transfer.id)
    if transfer.status in (StockTransfer.Status.RECEIVED, StockTransfer.Status.PARTIALLY_RECEIVED, StockTransfer.Status.CANCELLED):
        raise ConflictError(f'Cannot cancel transfer in status "{transfer.status}".')

    if transfer.status == StockTransfer.Status.DISPATCHED and transfer.product.stock_mode == Product.StockMode.EXACT:
        bs, _ = BranchStock.objects.select_for_update().get_or_create(
            product=transfer.product,
            branch=transfer.from_branch,
            defaults={'physical_quantity': 0, 'reserved_quantity': 0, 'committed_quantity': 0},
        )
        prev = bs.physical_quantity
        bs.physical_quantity = prev + transfer.dispatched_quantity
        bs.save(update_fields=['physical_quantity', 'updated_at'])
        StockMovement.objects.create(
            organization=transfer.organization,
            product=transfer.product,
            branch=transfer.from_branch,
            kind=StockMovement.Kind.ADJUSTMENT,
            quantity=transfer.dispatched_quantity,
            previous_balance=prev,
            new_balance=bs.physical_quantity,
            reference_type='StockTransfer',
            reference_id=str(transfer.id),
            recorded_by=user,
            note=note or f'{transfer.code} cancelled — stock returned to source',
        )

    transfer.status = StockTransfer.Status.CANCELLED
    transfer.save(update_fields=['status', 'updated_at'])
    sync_product_status(transfer.product)
    log_audit(
        organization=transfer.organization,
        user=user,
        branch=transfer.from_branch,
        action='transfer.cancelled',
        entity_type='StockTransfer',
        entity_id=str(transfer.id),
        after_data={'status': transfer.status},
        reason=note,
    )
    return transfer


@transaction.atomic
def set_primary_product_image(image: ProductImage) -> ProductImage:
    ProductImage.objects.filter(product=image.product, is_primary=True).update(is_primary=False)
    image.is_primary = True
    image.save(update_fields=['is_primary', 'updated_at'])
    return image


def get_applicable_option_groups(*, organization, product: Product) -> list[ProductOptionGroup]:
    groups = (
        ProductOptionGroup.objects.filter(organization=organization, active=True)
        .prefetch_related('choices', 'choices__tracked_product', 'products')
        .order_by('display_order', 'name')
    )
    applicable = []
    prod_cat = (product.category or '').strip()
    for grp in groups:
        if grp.apply_to_all:
            applicable.append(grp)
        elif prod_cat and prod_cat in (grp.categories or []):
            applicable.append(grp)
        elif any(p.id == product.id for p in grp.products.all()):
            applicable.append(grp)
    return applicable


def validate_and_snapshot_options(
    *,
    organization,
    product: Product,
    raw_selections,
    sale_quantity: int = 1,
) -> tuple[list[dict], list[tuple[Product, int]], Decimal]:
    """Validate selected product options against applicable active groups and return frozen snapshots + total option price."""
    from decimal import InvalidOperation

    applicable = get_applicable_option_groups(organization=organization, product=product)
    group_map = {str(g.id): g for g in applicable}

    # Normalize incoming shape to list of (group_id_str, choice_id_str, explicit_price_or_None)
    entries: list[tuple[str, str, Decimal | None]] = []
    if isinstance(raw_selections, dict):
        for g_key, c_val in raw_selections.items():
            if isinstance(c_val, list):
                for cid in c_val:
                    if isinstance(cid, dict):
                        entries.append((str(g_key), str(cid.get('choice_id') or cid.get('choice') or ''), None))
                    elif cid:
                        entries.append((str(g_key), str(cid), None))
            elif c_val:
                entries.append((str(g_key), str(c_val), None))
    elif isinstance(raw_selections, list):
        for item in raw_selections:
            if not isinstance(item, dict):
                continue
            gid = item.get('group_id') or item.get('groupId') or item.get('group')
            cid = item.get('choice_id') or item.get('choiceId') or item.get('choice')
            raw_price = item.get('price')
            parsed_price: Decimal | None = None
            if raw_price is not None and raw_price != '':
                try:
                    parsed_price = Decimal(str(raw_price))
                except (InvalidOperation, ValueError) as exc:
                    raise DomainError('Packaging option price must be a valid number.') from exc
                if parsed_price < Decimal('0.00'):
                    raise DomainError('Packaging option price cannot be negative.')
            if gid and cid:
                entries.append((str(gid), str(cid), parsed_price))

    selected_by_group: dict[str, list[tuple[ProductOptionChoice, Decimal]]] = {}
    for gid, cid, custom_price in entries:
        grp = group_map.get(gid)
        if not grp:
            raise DomainError('Selected option group does not apply to this product or is inactive.')
        choice = next((c for c in grp.choices.all() if str(c.id) == cid and c.active), None)
        if not choice:
            raise DomainError(f'Invalid or inactive choice for option group "{grp.name}".')
        effective_price = (custom_price if custom_price is not None else Decimal(choice.price)).quantize(Decimal('0.01'))
        bucket = selected_by_group.setdefault(gid, [])
        if all(x.id != choice.id for x, _ in bucket):
            bucket.append((choice, effective_price))
        if grp.selection_mode == ProductOptionGroup.SelectionMode.SINGLE and len(bucket) > 1:
            raise DomainError(f'Only one choice may be selected for "{grp.name}".')

    snapshots: list[dict] = []
    tracked_allocations: list[tuple[Product, int]] = []
    option_fee_total = Decimal('0.00')
    for grp in applicable:
        gid = str(grp.id)
        chosen = selected_by_group.get(gid, [])
        if grp.is_required and not chosen:
            raise DomainError(f'Please select an option for "{grp.name}".')
        for c, effective_price in chosen:
            option_fee_total += effective_price
            snap = {
                'group_id': gid,
                'group_name': grp.name,
                'choice_id': str(c.id),
                'choice_label': c.label,
                'price': str(effective_price),
            }
            if (
                c.tracked_product_id
                and c.tracked_product.organization_id == organization.id
                and c.tracked_product.status != Product.Status.ARCHIVED
                and c.tracked_product.stock_mode == Product.StockMode.EXACT
                and c.tracked_quantity_per_unit > 0
            ):
                snap['tracked_product_id'] = str(c.tracked_product_id)
                snap['tracked_quantity_per_unit'] = c.tracked_quantity_per_unit
                tracked_allocations.append((c.tracked_product, c.tracked_quantity_per_unit * sale_quantity))
            snapshots.append(snap)

    return snapshots, tracked_allocations, option_fee_total.quantize(Decimal('0.01'))


@transaction.atomic
def seed_packaging_option_templates(*, organization) -> list[ProductOptionGroup]:
    """Create standard Watch (Small 300 / Large 450), Perfume, Glasses, and Gift Wrapping option groups when none exist."""
    if ProductOptionGroup.objects.filter(organization=organization).exists():
        return list(ProductOptionGroup.objects.filter(organization=organization).prefetch_related('choices'))

    templates = [
        {
            'name': 'Watch Packaging',
            'description': 'Box size & preference for watch orders (Small box 300 ETB, Large box 450 ETB). Required for watch sales.',
            'categories': [Product.Category.WATCHES],
            'is_required': True,
            'selection_mode': ProductOptionGroup.SelectionMode.SINGLE,
            'display_order': 1,
            'choices': [
                {'label': 'Small Watch Box', 'price': Decimal('300.00'), 'allow_custom_price': True},
                {'label': 'Large Watch Box', 'price': Decimal('450.00'), 'allow_custom_price': True},
                {'label': 'Without original box', 'price': Decimal('0.00'), 'allow_custom_price': False},
                {'label': 'Box availability not confirmed', 'price': Decimal('0.00'), 'allow_custom_price': False},
            ],
        },
        {
            'name': 'Perfume Packaging',
            'description': 'Packaging style for perfume orders.',
            'categories': [Product.Category.PERFUMES],
            'is_required': False,
            'selection_mode': ProductOptionGroup.SelectionMode.SINGLE,
            'display_order': 2,
            'choices': [
                {'label': 'Gift packaging', 'price': Decimal('0.00'), 'allow_custom_price': True},
                {'label': 'Standard packaging', 'price': Decimal('0.00'), 'allow_custom_price': False},
                {'label': 'Additional gift bag', 'price': Decimal('0.00'), 'allow_custom_price': True},
            ],
        },
        {
            'name': 'Glasses Case',
            'description': 'Protective case preference for eyewear.',
            'categories': [Product.Category.GLASSES],
            'is_required': False,
            'selection_mode': ProductOptionGroup.SelectionMode.SINGLE,
            'display_order': 3,
            'choices': [
                {'label': 'Original case included', 'price': Decimal('0.00'), 'allow_custom_price': True},
                {'label': 'Case not included', 'price': Decimal('0.00'), 'allow_custom_price': False},
                {'label': 'Gift packaging', 'price': Decimal('0.00'), 'allow_custom_price': True},
            ],
        },
        {
            'name': 'Gift Wrapping',
            'description': 'Gift wrapping choice across categories (enter variable gift wrap price when wrapped).',
            'categories': [
                Product.Category.WATCHES,
                Product.Category.PERFUMES,
                Product.Category.GLASSES,
                Product.Category.ACCESSORIES,
                Product.Category.OTHER,
            ],
            'is_required': False,
            'allow_custom_note': True,
            'selection_mode': ProductOptionGroup.SelectionMode.SINGLE,
            'display_order': 4,
            'choices': [
                {'label': 'Gift wrapped', 'price': Decimal('0.00'), 'allow_custom_price': True},
                {'label': 'Not gift wrapped', 'price': Decimal('0.00'), 'allow_custom_price': False},
                {'label': 'Customer will decide later', 'price': Decimal('0.00'), 'allow_custom_price': False},
            ],
        },
    ]
    created: list[ProductOptionGroup] = []
    for t in templates:
        choices = t.pop('choices')
        grp = ProductOptionGroup.objects.create(organization=organization, **t)
        for idx, ch in enumerate(choices):
            ProductOptionChoice.objects.create(
                group=grp,
                label=ch['label'],
                price=ch['price'],
                allow_custom_price=ch['allow_custom_price'],
                display_order=idx,
            )
        created.append(grp)
    return created
