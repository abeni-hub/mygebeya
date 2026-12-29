from datetime import timedelta
from decimal import Decimal
from django.db import transaction
from django.utils import timezone

from apps.audit.services import log_audit
from apps.branches.models import Branch
from apps.common.exceptions import ConflictError, DomainError, InsufficientStockError
from apps.inventory.models import BranchStock, Product, StockMovement
from apps.inventory.services import sync_product_status, validate_and_snapshot_options
from apps.notifications.models import Notification
from apps.notifications.services import emit_notification
from .models import Order, OrderItem, Reservation


def _hold_stock_for_reservation(reservation: Reservation, user) -> None:
    if reservation.product.stock_mode != Product.StockMode.EXACT:
        return
    bs = BranchStock.objects.select_for_update().filter(
        product=reservation.product, branch=reservation.branch
    ).first()
    if not bs or bs.available_quantity < reservation.quantity:
        avail = bs.available_quantity if bs else 0
        raise InsufficientStockError(f'Only {avail} unit(s) available to reserve at {reservation.branch.name}.')
    prev_avail = bs.available_quantity
    bs.reserved_quantity += reservation.quantity
    bs.save(update_fields=['reserved_quantity', 'updated_at'])

    StockMovement.objects.create(
        organization=reservation.organization,
        product=reservation.product,
        branch=reservation.branch,
        kind=StockMovement.Kind.RESERVATION_HOLD,
        quantity=-reservation.quantity,
        previous_balance=prev_avail,
        new_balance=bs.available_quantity,
        reference_type='Reservation',
        reference_id=str(reservation.id),
        recorded_by=user,
        note=f'Reserved for {reservation.reseller.full_name}',
    )
    sync_product_status(reservation.product)


def _release_stock_for_reservation(reservation: Reservation, user, reason: str) -> None:
    if reservation.product.stock_mode != Product.StockMode.EXACT:
        return
    bs = BranchStock.objects.select_for_update().filter(
        product=reservation.product, branch=reservation.branch
    ).first()
    if not bs:
        return
    prev_avail = bs.available_quantity
    release_qty = min(bs.reserved_quantity, reservation.quantity)
    if release_qty <= 0:
        return
    bs.reserved_quantity -= release_qty
    bs.save(update_fields=['reserved_quantity', 'updated_at'])

    StockMovement.objects.create(
        organization=reservation.organization,
        product=reservation.product,
        branch=reservation.branch,
        kind=StockMovement.Kind.RESERVATION_RELEASE,
        quantity=release_qty,
        previous_balance=prev_avail,
        new_balance=bs.available_quantity,
        reference_type='Reservation',
        reference_id=str(reservation.id),
        recorded_by=user,
        note=reason,
    )
    sync_product_status(reservation.product)


@transaction.atomic
def request_reservation(
    *,
    organization,
    reseller,
    product: Product,
    branch: Branch,
    quantity: int,
    customer_name: str = '',
    customer_phone: str = '',
    note: str = '',
) -> Reservation:
    if product.organization_id != organization.id or branch.organization_id != organization.id:
        raise DomainError('Product and branch must belong to your organization.')
    if product.is_reseller_exclusive and not product.assigned_resellers.filter(id=reseller.id).exists():
        raise DomainError(f'"{product.name}" is exclusively managed by assigned resellers.')
    if quantity <= 0:
        raise DomainError('Reservation quantity must be positive.')

    org_settings = getattr(organization, 'settings', None)
    expiry_days = org_settings.reservation_expiry_days if org_settings else 3
    policy = org_settings.reservation_policy if org_settings else 'manual'

    if product.stock_mode == Product.StockMode.EXACT:
        bs = BranchStock.objects.select_for_update().filter(product=product, branch=branch).first()
        avail = bs.available_quantity if bs else 0
        if avail < quantity:
            raise InsufficientStockError(f'Only {avail} unit(s) available at {branch.name}.')

    reservation = Reservation.objects.create(
        organization=organization,
        product=product,
        branch=branch,
        reseller=reseller,
        quantity=quantity,
        customer_name=customer_name,
        customer_phone=customer_phone,
        note=note,
        status=Reservation.Status.APPROVED if policy == 'auto' else Reservation.Status.PENDING,
        expires_at=timezone.now() + timedelta(days=expiry_days),
        approved_by=reseller if policy == 'auto' else None,
    )
    if policy == 'auto':
        _hold_stock_for_reservation(reservation, reseller)
    emit_notification(
        organization=organization,
        audience=Notification.Audience.OWNER,
        title='Reservation requested',
        body=f'{reseller.full_name} requested {quantity} unit(s) of {product.name} at {branch.name}.',
        kind=Notification.Kind.WARNING,
    )
    return reservation


@transaction.atomic
def approve_reservation(*, reservation: Reservation, user) -> Reservation:
    reservation = Reservation.objects.select_for_update().get(id=reservation.id)
    if reservation.status != Reservation.Status.PENDING:
        raise ConflictError(f'Cannot approve reservation in status "{reservation.status}".')
    _hold_stock_for_reservation(reservation, user)
    reservation.status = Reservation.Status.APPROVED
    reservation.approved_by = user
    reservation.save(update_fields=['status', 'approved_by', 'updated_at'])
    log_audit(
        organization=reservation.organization,
        user=user,
        branch=reservation.branch,
        action='reservation.approved',
        entity_type='Reservation',
        entity_id=str(reservation.id),
        after_data={'status': reservation.status, 'quantity': reservation.quantity},
    )
    emit_notification(
        organization=reservation.organization,
        audience=Notification.Audience.RESELLER,
        reseller=reservation.reseller,
        title='Reservation approved',
        body=f'Your reservation for {reservation.product.name} ({reservation.quantity} unit(s)) was approved.',
        kind=Notification.Kind.SUCCESS,
    )
    return reservation


@transaction.atomic
def reject_reservation(*, reservation: Reservation, user) -> Reservation:
    reservation = Reservation.objects.select_for_update().get(id=reservation.id)
    if reservation.status != Reservation.Status.PENDING:
        raise ConflictError(f'Cannot reject reservation in status "{reservation.status}".')
    reservation.status = Reservation.Status.REJECTED
    reservation.cancelled_by = user
    reservation.save(update_fields=['status', 'cancelled_by', 'updated_at'])
    log_audit(
        organization=reservation.organization,
        user=user,
        branch=reservation.branch,
        action='reservation.rejected',
        entity_type='Reservation',
        entity_id=str(reservation.id),
        after_data={'status': reservation.status},
    )
    emit_notification(
        organization=reservation.organization,
        audience=Notification.Audience.RESELLER,
        reseller=reservation.reseller,
        title='Reservation rejected',
        body=f'Your reservation for {reservation.product.name} ({reservation.quantity} unit(s)) was rejected.',
        kind=Notification.Kind.ERROR,
    )
    return reservation


@transaction.atomic
def release_reservation(*, reservation: Reservation, user=None, new_status: str = Reservation.Status.CANCELLED) -> Reservation:
    reservation = Reservation.objects.select_for_update().get(id=reservation.id)
    if reservation.status not in (Reservation.Status.PENDING, Reservation.Status.APPROVED):
        raise ConflictError(f'Cannot release reservation in status "{reservation.status}".')
    was_approved = reservation.status == Reservation.Status.APPROVED
    reservation.status = new_status
    reservation.cancelled_by = user
    reservation.save(update_fields=['status', 'cancelled_by', 'updated_at'])
    if was_approved:
        _release_stock_for_reservation(reservation, user, f'Reservation {new_status}')
    return reservation


def expire_overdue_reservations() -> int:
    now = timezone.now()
    overdue_ids = list(
        Reservation.objects.filter(
            status__in=[Reservation.Status.PENDING, Reservation.Status.APPROVED],
            expires_at__lte=now,
        ).values_list('id', flat=True)
    )
    count = 0
    for res_id in overdue_ids:
        res = Reservation.objects.get(id=res_id)
        release_reservation(reservation=res, user=None, new_status=Reservation.Status.EXPIRED)
        count += 1
    return count


@transaction.atomic
def create_order(
    *,
    organization,
    reseller,
    branch: Branch,
    customer_name: str = '',
    customer_phone: str = '',
    customer_address: str = '',
    customer_reference: str = '',
    items_input: list[dict],
    reservation: Reservation | None = None,
    sales_channel: str = Order.SalesChannel.RESELLER_DIRECT,
    assisted_by=None,
) -> Order:
    if not items_input:
        raise DomainError('Order must contain at least one item.')
    if sales_channel == Order.SalesChannel.DIRECT_SHOP:
        reseller = None
    elif reseller is None:
        raise DomainError('A referring reseller is required for this sales channel.')
    if reservation is not None:
        reservation = Reservation.objects.select_for_update().get(id=reservation.id)
        if reservation.status != Reservation.Status.APPROVED:
            raise ConflictError(f'Only approved reservations can be converted to an order (got "{reservation.status}").')
        if reservation.branch_id != branch.id:
            raise DomainError('Order branch must match reservation branch.')
    order = Order.objects.create(
        organization=organization,
        reseller=reseller,
        assisted_by=assisted_by,
        sales_channel=sales_channel,
        branch=branch,
        reservation=reservation,
        customer_name=customer_name,
        customer_phone=customer_phone,
        customer_address=customer_address,
        customer_reference=customer_reference,
        order_status=Order.OrderStatus.CONFIRMED,
    )
    for item in items_input:
        product: Product = item['product']
        qty: int = item['quantity']
        unit_price: Decimal = item['unit_price']
        if qty <= 0:
            raise DomainError('Item quantity must be positive.')
        option_snaps, _, option_fee = validate_and_snapshot_options(
            organization=organization,
            product=product,
            raw_selections=item.get('selected_options'),
            sale_quantity=qty,
        )
        extra_pkg = Decimal(str(item.get('extra_packaging_fee') or 0))
        total_pkg_fee = (option_fee + max(Decimal('0.00'), extra_pkg)).quantize(Decimal('0.01'))
        OrderItem.objects.create(
            order=order,
            product=product,
            product_name_snapshot=product.name,
            product_code_snapshot=product.code,
            wholesale_price_snapshot=product.wholesale_price,
            unit_price=unit_price,
            points_per_unit_snapshot=product.points if reseller else 0,
            quantity=qty,
            selected_options=option_snaps,
            packaging_notes=item.get('packaging_notes', ''),
            packaging_fee=total_pkg_fee,
        )
    if reservation is not None:
        reservation.status = Reservation.Status.CONVERTED
        reservation.save(update_fields=['status', 'updated_at'])
        _release_stock_for_reservation(reservation, reseller or assisted_by, f'Converted to {order.code}')
    return order


def _fmt_caption_etb(val: Decimal | int | float | str) -> str:
    d = Decimal(str(val or 0))
    if d == d.to_integral_value():
        return f'{int(d):,} ETB'
    return f'{d.quantize(Decimal("0.01")):,} ETB'


def _format_item_packaging_caption(selected_options: list | None, packaging_notes: str = '', packaging_fee: Decimal | int | float | str = 0) -> str:
    parts: list[str] = []
    option_sum = Decimal('0.00')
    for opt in selected_options or []:
        if not isinstance(opt, dict) or not opt.get('choice_label'):
            continue
        lbl = f"{opt.get('group_name')}: {opt.get('choice_label')}" if opt.get('group_name') else str(opt.get('choice_label'))
        raw_p = opt.get('price')
        if raw_p is not None and Decimal(str(raw_p)) > Decimal('0.00'):
            p = Decimal(str(raw_p)).quantize(Decimal('0.01'))
            option_sum += p
            lbl += f' ({_fmt_caption_etb(p)})'
        parts.append(lbl)
    pkg_dec = Decimal(str(packaging_fee or 0)).quantize(Decimal('0.01'))
    if pkg_dec > option_sum:
        parts.append(f'Other packaging ({_fmt_caption_etb(pkg_dec - option_sum)})')
    if packaging_notes:
        parts.append(packaging_notes.strip())
    return ' · '.join(p for p in parts if p)


def build_standard_order_caption(
    *,
    order_code: str = '',
    items: list[dict],
    customer_name: str = '',
    customer_phone: str = '',
    customer_address: str = '',
    delivery_method: str = 'pickup',
    delivery_fee_method: str = 'separate',
    delivery_zone_name: str = '',
    delivery_fee: Decimal | int | float | str = 0,
    reseller_name: str = '',
    sales_channel: str = 'reseller-direct',
    branch_name: str = '',
    customer_reference: str = '',
) -> str:
    """Format a standardized Telegram-ready caption containing only item, phone (if set), price breakdown, and address."""
    lines: list[str] = []
    item_total = Decimal('0.00')
    packaging_snippets: list[str] = []

    if len(items) <= 1:
        it = items[0] if items else {}
        qty = int(it.get('quantity') or 1)
        unit_price = Decimal(str(it.get('unit_price') or 0))
        line_total = (unit_price * qty).quantize(Decimal('0.01'))
        item_total = line_total
        name = str(it.get('name') or 'Product')
        lines.append(f'🛍️ {name} ×{qty}')
        pkg_text = _format_item_packaging_caption(
            it.get('selected_options'),
            it.get('packaging_notes') or '',
            it.get('packaging_fee') or 0,
        )
        if pkg_text:
            packaging_snippets.append(pkg_text)
    else:
        lines.append('🛍️ Items:')
        for it in items:
            qty = int(it.get('quantity') or 1)
            unit_price = Decimal(str(it.get('unit_price') or 0))
            line_total = (unit_price * qty).quantize(Decimal('0.01'))
            item_total += line_total
            name = str(it.get('name') or 'Product')
            pkg_text = _format_item_packaging_caption(
                it.get('selected_options'),
                it.get('packaging_notes') or '',
                it.get('packaging_fee') or 0,
            )
            bullet = f'• {name} ×{qty} — {_fmt_caption_etb(line_total)}'
            if pkg_text:
                bullet += f' ({pkg_text})'
            lines.append(bullet)

    phone_clean = (customer_phone or '').strip()
    if phone_clean:
        lines.append(f'📞 Phone: {phone_clean}')

    fee_dec = Decimal(str(delivery_fee or 0)).quantize(Decimal('0.01'))
    has_delivery_fee = delivery_method == 'delivery' and fee_dec > Decimal('0.00')
    is_included_del = has_delivery_fee and delivery_fee_method == 'included'
    collect_total = item_total + (fee_dec if (has_delivery_fee and not is_included_del) else Decimal('0.00'))

    price_parts: list[str] = []
    if len(items) > 1:
        if has_delivery_fee or packaging_snippets:
            price_parts.append(f'Items: {_fmt_caption_etb(item_total)}')
    elif has_delivery_fee or packaging_snippets:
        price_parts.append(f'Item: {_fmt_caption_etb(item_total)}')

    if packaging_snippets:
        price_parts.append(f"Box/Packaging: {' | '.join(packaging_snippets)}")
    if has_delivery_fee:
        del_lbl = f'Delivery: {_fmt_caption_etb(fee_dec)} included' if is_included_del else f'Delivery: {_fmt_caption_etb(fee_dec)}'
        price_parts.append(del_lbl)

    if price_parts:
        lines.append(f"💰 Price: {_fmt_caption_etb(collect_total)} ({' · '.join(price_parts)})")
    else:
        lines.append(f'💰 Price: {_fmt_caption_etb(collect_total)}')

    addr_clean = (customer_address or '').strip()
    zone_clean = (delivery_zone_name or '').strip()
    if delivery_method == 'delivery':
        base_addr = addr_clean or zone_clean or 'Address not provided'
        if zone_clean and zone_clean.lower() not in base_addr.lower():
            addr_line = f'{base_addr} ({zone_clean})'
        else:
            addr_line = base_addr
    else:
        addr_line = addr_clean or (f'Shop pickup — {branch_name}' if branch_name else 'Shop pickup')
    lines.append(f'📍 Address: {addr_line}')

    return '\n'.join(lines)


@transaction.atomic
def transition_order_status(*, order: Order, new_status: str, user=None) -> Order:
    order = Order.objects.select_for_update().get(id=order.id)
    if order.order_status == Order.OrderStatus.CANCELLED:
        raise ConflictError('Cancelled orders cannot be transitioned.')
    if new_status == Order.OrderStatus.CANCELLED:
        from apps.sales.models import Sale
        from apps.sales.services import record_product_return

        active_sales = list(
            Sale.objects.select_for_update()
            .filter(order=order)
            .exclude(status__in=[Sale.Status.CANCELLED, Sale.Status.RETURNED])
        )
        for s in active_sales:
            record_product_return(
                sale=s,
                quantity=s.quantity,
                reason=f'Order {order.code} cancelled',
                physical_returned=True,
                user=user,
            )
    order.order_status = new_status
    order.save(update_fields=['order_status', 'updated_at'])
    return order
