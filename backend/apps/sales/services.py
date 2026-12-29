from datetime import datetime, time
from decimal import Decimal
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import User
from apps.audit.services import log_audit
from apps.branches.models import Branch
from apps.common.exceptions import ConflictError, DomainError, InsufficientStockError
from apps.common.utils import generate_code, week_key_of
from apps.rewards.models import PointTransaction
from apps.delivery.models import DeliveryRecord, DeliveryZone
from apps.inventory.models import BranchStock, Product, StockMovement
from apps.inventory.services import sync_product_status, validate_and_snapshot_options
from apps.notifications.models import Notification
from apps.notifications.services import emit_notification
from apps.orders.models import Order, OrderItem
from apps.promotions.services import (
    evaluate_customer_discount_for_sale,
    evaluate_promotions_for_sale,
    record_promotion_applications,
)
from apps.rewards.challenges import (
    evaluate_challenges_for_completed_sale,
    reverse_challenges_for_sale,
)
from apps.rewards.services import (
    adjust_points_on_attribution_change,
    award_points_for_sale,
    reverse_points_for_sale,
)
from .models import Sale, SaleReturn, SaleUnit


def calculate_owner_profit(*, buying_price: Decimal, selling_price: Decimal, quantity: int = 1) -> Decimal:
    """Owner Profit strictly equals (selling_price - buying_price) * quantity, excluding any reseller share or payout."""
    per_unit = Decimal(selling_price or 0) - Decimal(buying_price or 0)
    return (per_unit * quantity).quantize(Decimal('0.01'))


def _create_sale_units(sale: Sale) -> list[SaleUnit]:
    """Create piece-level (per-unit) tracking records for every unit sold in a Sale."""
    per_unit_profit = calculate_owner_profit(
        buying_price=sale.buying_price,
        selling_price=sale.selling_price,
        quantity=1,
    )
    unit_status = SaleUnit.Status.SOLD if sale.status == Sale.Status.COMPLETED else SaleUnit.Status.PENDING
    sold_ts = sale.completed_at or sale.created_at
    units = [
        SaleUnit(
            organization=sale.organization,
            sale=sale,
            product=sale.product,
            branch=sale.branch,
            reseller=sale.reseller,
            unit_number=idx,
            piece_code=f'{sale.code}-{idx:02d}',
            buyer_name=sale.customer_name,
            buyer_phone=sale.customer_phone,
            sales_channel=sale.sales_channel,
            buying_price=sale.buying_price,
            selling_price=sale.selling_price,
            customer_unit_price=sale.unit_price,
            owner_profit=per_unit_profit,
            status=unit_status,
            sold_at=sold_ts,
        )
        for idx in range(1, sale.quantity + 1)
    ]
    return SaleUnit.objects.bulk_create(units)


def calculate_reseller_earning(
    *,
    wholesale_price: Decimal,
    unit_price: Decimal,
    quantity: int,
    delivery_fee: Decimal = Decimal('0.00'),
    delivery_fee_payer: str = 'customer',
    reseller_bonus: Decimal = Decimal('0.00'),
    additional_expense: Decimal = Decimal('0.00'),
    packaging_fee: Decimal = Decimal('0.00'),
) -> Decimal:
    margin = (unit_price - wholesale_price) * quantity
    fee_cost = delivery_fee if delivery_fee_payer == 'reseller' else Decimal('0.00')
    return margin - fee_cost - additional_expense - packaging_fee + reseller_bonus


def _evaluate_sale_item_financials(
    *,
    organization,
    product: Product,
    quantity: int,
    unit_price: Decimal,
    delivery_fee: Decimal,
    delivery_fee_payer: str,
    reseller,
    additional_expense: Decimal,
    total_packaging_fee: Decimal,
    sale_dt=None,
) -> dict:
    base_selling = product.effective_selling_price
    eff_buying = Decimal(product.buying_price or 0).quantize(Decimal('0.01'))
    cust_promo = evaluate_customer_discount_for_sale(
        organization=organization,
        product=product,
        quantity=quantity,
        sale_dt=sale_dt,
    )
    eff_selling = cust_promo['discounted_unit_decimal'] if cust_promo else base_selling
    cust_promo_total = cust_promo['total_discount_decimal'] if cust_promo else Decimal('0.00')
    owner_profit = calculate_owner_profit(buying_price=eff_buying, selling_price=eff_selling, quantity=quantity)
    promo_snaps = [cust_promo['snapshot']] if cust_promo else []

    if reseller is not None:
        reseller_bonus, owner_reduction, tier_snaps = evaluate_promotions_for_sale(
            organization=organization,
            product=product,
            quantity=quantity,
            reseller=reseller,
            sale_dt=sale_dt,
        )
        promo_snaps.extend(tier_snaps)
        earning = calculate_reseller_earning(
            wholesale_price=eff_selling,
            unit_price=unit_price,
            quantity=quantity,
            delivery_fee=delivery_fee,
            delivery_fee_payer=delivery_fee_payer,
            reseller_bonus=reseller_bonus,
            additional_expense=additional_expense,
            packaging_fee=total_packaging_fee,
        )
        owner_due = max(Decimal('0.00'), (eff_selling * quantity) + total_packaging_fee - owner_reduction)
        points_per_unit = product.points
        total_promo_discount = (reseller_bonus + owner_reduction + cust_promo_total).quantize(Decimal('0.01'))
    else:
        earning = Decimal('0.00')
        owner_due = max(Decimal('0.00'), (unit_price * quantity) - additional_expense)
        points_per_unit = 0
        total_promo_discount = cust_promo_total

    return {
        'eff_buying': eff_buying,
        'eff_selling': eff_selling,
        'owner_profit': owner_profit,
        'earning': earning,
        'owner_due': owner_due,
        'points_per_unit': points_per_unit,
        'promotion_discount': total_promo_discount,
        'promotion_snapshot': promo_snaps,
    }


def _tracked_packaging_requirements(selected_options: list[dict] | None, sale_quantity: int) -> dict[str, tuple[Product | None, int]]:
    totals: dict[str, tuple[Product | None, int]] = {}
    for opt in selected_options or []:
        t_pid = opt.get('tracked_product_id')
        per_unit = int(opt.get('tracked_quantity_per_unit') or 0)
        if not t_pid or per_unit <= 0:
            continue
        prev_prod, prev_qty = totals.get(str(t_pid), (None, 0))
        totals[str(t_pid)] = (prev_prod, prev_qty + per_unit * sale_quantity)
    if totals:
        for prod in Product.objects.filter(id__in=list(totals.keys())):
            _, qty = totals[str(prod.id)]
            totals[str(prod.id)] = (prod, qty)
    return totals


def _lock_and_commit_branch_stock(
    *,
    branch: Branch,
    requirements: dict[str, tuple[Product, int]],
) -> dict[str, BranchStock]:
    exact_reqs = {
        str(pid): (prod, qty)
        for pid, (prod, qty) in requirements.items()
        if prod and prod.stock_mode == Product.StockMode.EXACT and qty > 0
    }
    if not exact_reqs:
        return {}

    sorted_ids = sorted(exact_reqs.keys())
    locked_rows = {
        str(bs.product_id): bs
        for bs in BranchStock.objects.select_for_update()
        .filter(branch=branch, product_id__in=sorted_ids)
        .order_by('product_id')
    }
    for pid in sorted_ids:
        prod, req_qty = exact_reqs[pid]
        bs = locked_rows.get(pid)
        avail = bs.available_quantity if bs else 0
        if not bs or avail < req_qty:
            held_parts = []
            if bs and bs.reserved_quantity:
                held_parts.append(f'{bs.reserved_quantity} reserved')
            if bs and bs.committed_quantity:
                held_parts.append(f'{bs.committed_quantity} committed')
            suffix = f" ({', '.join(held_parts)})" if held_parts else ''
            raise InsufficientStockError(
                f'Only {avail} unit(s) of {prod.name} available at {branch.name}{suffix}.'
            )

    for pid in sorted_ids:
        _, req_qty = exact_reqs[pid]
        bs = locked_rows[pid]
        bs.committed_quantity += req_qty
        bs.save(update_fields=['committed_quantity', 'updated_at'])

    return locked_rows


def _deduct_stock_for_completed_sale(*, sale: Sale, user) -> None:
    requirements: dict[str, tuple[Product, int, str]] = {}
    if sale.product_id and sale.product.stock_mode == Product.StockMode.EXACT:
        requirements[str(sale.product_id)] = (sale.product, sale.quantity, f'Sale {sale.code} completed')

    pkg_reqs = _tracked_packaging_requirements(sale.selected_options, sale.quantity)
    for t_pid, (t_prod, t_qty) in pkg_reqs.items():
        if t_prod and t_prod.stock_mode == Product.StockMode.EXACT and t_qty > 0:
            if t_pid in requirements:
                _, prev_q, prev_note = requirements[t_pid]
                requirements[t_pid] = (t_prod, prev_q + t_qty, prev_note)
            else:
                requirements[t_pid] = (t_prod, t_qty, f'Packaging for sale {sale.code}')

    if not requirements:
        return

    sorted_ids = sorted(requirements.keys())
    locked_rows = {
        str(bs.product_id): bs
        for bs in BranchStock.objects.select_for_update()
        .filter(branch=sale.branch, product_id__in=sorted_ids)
        .order_by('product_id')
    }
    for pid in sorted_ids:
        prod, qty, note = requirements[pid]
        bs = locked_rows[pid]
        prev = bs.physical_quantity
        bs.committed_quantity = max(0, bs.committed_quantity - qty)
        bs.physical_quantity = prev - qty
        bs.save(update_fields=['committed_quantity', 'physical_quantity', 'updated_at'])
        StockMovement.objects.create(
            organization=sale.organization,
            product=prod,
            branch=sale.branch,
            kind=StockMovement.Kind.SALE,
            quantity=-qty,
            previous_balance=prev,
            new_balance=bs.physical_quantity,
            reference_type='Sale',
            reference_id=str(sale.id),
            recorded_by=user,
            note=note,
        )
        sync_product_status(prod)


@transaction.atomic
def create_sale(
    *,
    organization,
    reseller,
    product: Product,
    branch: Branch,
    quantity: int,
    unit_price: Decimal,
    customer_name: str,
    customer_phone: str = '',
    customer_reference: str = '',
    delivery_method: str = 'pickup',
    delivery_fee_method: str = 'separate',
    delivery_fee: Decimal = Decimal('0.00'),
    delivery_fee_payer: str = 'customer',
    delivery_zone: DeliveryZone | None = None,
    customer_address: str = '',
    complete_immediately: bool = False,
    order=None,
    additional_expense: Decimal = Decimal('0.00'),
    expense_note: str = '',
    selected_options=None,
    packaging_notes: str = '',
    extra_packaging_fee: Decimal = Decimal('0.00'),
    sales_channel: str = Sale.SalesChannel.RESELLER_DIRECT,
    assisted_by=None,
    emit_alerts: bool = True,
) -> Sale:
    if product.organization_id != organization.id or branch.organization_id != organization.id:
        raise DomainError('Product and branch must belong to your organization.')
    if quantity <= 0:
        raise DomainError('Sale quantity must be positive.')
    if product.status == Product.Status.ARCHIVED:
        raise DomainError(f'Archived product "{product.name}" cannot be sold.')

    if sales_channel == Sale.SalesChannel.DIRECT_SHOP:
        reseller = None
    elif reseller is None:
        raise DomainError('A referring reseller is required for this sales channel.')

    if product.is_reseller_exclusive and reseller is not None and not product.assigned_resellers.filter(id=reseller.id).exists():
        raise DomainError(f'"{product.name}" is exclusively managed by assigned resellers.')

    option_snaps, tracked_allocations, option_fee = validate_and_snapshot_options(
        organization=organization,
        product=product,
        raw_selections=selected_options,
        sale_quantity=quantity,
    )
    total_packaging_fee = (option_fee + max(Decimal('0.00'), Decimal(str(extra_packaging_fee or 0)))).quantize(Decimal('0.01'))

    requirements: dict[str, tuple[Product, int]] = {}
    if product.stock_mode == Product.StockMode.EXACT:
        requirements[str(product.id)] = (product, quantity)
    for t_prod, t_qty in tracked_allocations:
        key = str(t_prod.id)
        if key in requirements:
            requirements[key] = (t_prod, requirements[key][1] + t_qty)
        else:
            requirements[key] = (t_prod, t_qty)
    _lock_and_commit_branch_stock(branch=branch, requirements=requirements)

    fin = _evaluate_sale_item_financials(
        organization=organization,
        product=product,
        quantity=quantity,
        unit_price=unit_price,
        delivery_fee=delivery_fee,
        delivery_fee_payer=delivery_fee_payer,
        reseller=reseller,
        additional_expense=additional_expense,
        total_packaging_fee=total_packaging_fee,
    )
    eff_selling = fin['eff_selling']
    eff_buying = fin['eff_buying']
    owner_profit = fin['owner_profit']
    earning = fin['earning']
    owner_due = fin['owner_due']
    points_per_unit = fin['points_per_unit']

    is_pickup_completed = bool(complete_immediately and delivery_method == 'pickup')
    initial_delivery_status = DeliveryRecord.Status.DELIVERED if is_pickup_completed else DeliveryRecord.Status.PENDING
    if order is None:
        order = Order.objects.create(
            organization=organization,
            reseller=reseller,
            assisted_by=assisted_by,
            sales_channel=sales_channel,
            branch=branch,
            customer_name=customer_name,
            customer_phone=customer_phone,
            customer_address=customer_address,
            customer_reference=customer_reference,
            order_status=Order.OrderStatus.COMPLETED if is_pickup_completed else Order.OrderStatus.CONFIRMED,
            delivery_status=initial_delivery_status,
            payment_status=Order.PaymentStatus.PAID if is_pickup_completed else Order.PaymentStatus.UNPAID,
        )
        OrderItem.objects.create(
            order=order,
            product=product,
            product_name_snapshot=product.name,
            product_code_snapshot=product.code,
            wholesale_price_snapshot=eff_selling,
            unit_price=unit_price,
            points_per_unit_snapshot=points_per_unit,
            quantity=quantity,
            selected_options=option_snaps,
            packaging_notes=packaging_notes,
            packaging_fee=total_packaging_fee,
        )
        created_new_order = True
    else:
        created_new_order = False

    delivery_rec = DeliveryRecord.objects.create(
        organization=organization,
        order=order if created_new_order else None,
        method=delivery_method,
        fee_method=delivery_fee_method,
        estimated_fee=delivery_fee,
        fee_payer=delivery_fee_payer,
        expense_bearer=delivery_fee_payer,
        zone=delivery_zone,
        customer_phone=customer_phone,
        customer_address=customer_address,
        status=initial_delivery_status,
    )

    sale = Sale.objects.create(
        organization=organization,
        order=order,
        product=product,
        branch=branch,
        reseller=reseller,
        assisted_by=assisted_by,
        sales_channel=sales_channel,
        delivery_record=delivery_rec,
        customer_name=customer_name,
        customer_phone=customer_phone,
        customer_reference=customer_reference,
        quantity=quantity,
        product_name_snapshot=product.name,
        product_code_snapshot=product.code,
        buying_price=eff_buying,
        selling_price=eff_selling,
        wholesale_price=eff_selling,
        unit_price=unit_price,
        points_per_unit=points_per_unit,
        selected_options=option_snaps,
        packaging_notes=packaging_notes,
        packaging_fee=total_packaging_fee,
        delivery_method=delivery_method,
        delivery_fee_method=delivery_fee_method,
        delivery_fee=delivery_fee,
        delivery_fee_payer=delivery_fee_payer,
        delivery_zone=delivery_zone,
        delivery_status=delivery_rec.status,
        additional_expense=additional_expense,
        expense_note=expense_note,
        reseller_earning=earning,
        owner_due=owner_due,
        owner_profit=owner_profit,
        promotion_discount=fin['promotion_discount'],
        promotion_snapshot=fin['promotion_snapshot'],
        status=Sale.Status.PENDING_APPROVAL,
        week_key=week_key_of(),
    )
    _create_sale_units(sale)

    actor = assisted_by or reseller
    if complete_immediately and delivery_method == 'pickup':
        sale = _complete_sale_locked(sale=sale, user=actor, emit_alerts=emit_alerts)
    else:
        sync_product_status(product)
        for t_prod, _ in tracked_allocations:
            sync_product_status(t_prod)

    if emit_alerts and reseller is not None:
        if sales_channel == Sale.SalesChannel.RESELLER_DIRECT:
            emit_notification(
                organization=organization,
                audience=Notification.Audience.OWNER,
                title='New sale recorded',
                body=f'{reseller.full_name} recorded {quantity}x {product.name} ({unit_price} ETB each).',
                kind=Notification.Kind.SUCCESS,
            )
        elif sales_channel == Sale.SalesChannel.IN_SHOP_ASSISTED:
            emit_notification(
                organization=organization,
                audience=Notification.Audience.RESELLER,
                reseller=reseller,
                title='In-shop sale attributed to you',
                body=f'{quantity}x {product.name} sold at {branch.name} for your referred customer {customer_name}.',
                kind=Notification.Kind.SUCCESS,
            )
    return sale


def _complete_sale_locked(*, sale: Sale, user, emit_alerts: bool = True, completed_at_override=None) -> Sale:
    sale = Sale.objects.select_for_update().get(id=sale.id)
    if sale.status == Sale.Status.COMPLETED:
        raise ConflictError('Sale has already been completed.')
    if sale.status in (Sale.Status.CANCELLED, Sale.Status.RETURNED):
        raise ConflictError(f'Cannot complete sale in status "{sale.status}".')

    _deduct_stock_for_completed_sale(sale=sale, user=user)

    if sale.delivery_record:
        sale.delivery_record.status = DeliveryRecord.Status.DELIVERED
        sale.delivery_record.save(update_fields=['status', 'updated_at'])

    eff_completed = completed_at_override or timezone.now()
    eff_week_key = week_key_of(timezone.localtime(eff_completed).date())
    sale.status = Sale.Status.COMPLETED
    sale.delivery_status = DeliveryRecord.Status.DELIVERED
    sale.points_earned = (sale.points_per_unit * sale.quantity) if sale.reseller_id else 0
    sale.completed_at = eff_completed
    sale.week_key = eff_week_key
    sale.save(update_fields=['status', 'delivery_status', 'points_earned', 'completed_at', 'week_key', 'updated_at'])
    if sale.order_id:
        sibling_incomplete = Sale.objects.filter(order_id=sale.order_id).exclude(status=Sale.Status.COMPLETED).exists()
        order_fields: dict = {'delivery_status': DeliveryRecord.Status.DELIVERED}
        if not sibling_incomplete:
            order_fields['order_status'] = Order.OrderStatus.COMPLETED
            order_fields['payment_status'] = Order.PaymentStatus.PAID
        Order.objects.filter(id=sale.order_id).update(**order_fields)
    SaleUnit.objects.filter(sale=sale).exclude(status=SaleUnit.Status.RETURNED).update(
        status=SaleUnit.Status.SOLD,
        sold_at=sale.completed_at,
    )

    if sale.promotion_snapshot:
        record_promotion_applications(sale=sale, snapshots=sale.promotion_snapshot)
    pt_tx = award_points_for_sale(sale=sale, user=user)
    if pt_tx is not None and completed_at_override is not None:
        PointTransaction.objects.filter(id=pt_tx.id).update(created_at=completed_at_override)
    evaluate_challenges_for_completed_sale(sale=sale, user=user)
    if sale.product_id:
        sync_product_status(sale.product)
    log_audit(
        organization=sale.organization,
        user=user,
        branch=sale.branch,
        action='sale.completed',
        entity_type='Sale',
        entity_id=str(sale.id),
        after_data={
            'status': sale.status,
            'points_earned': sale.points_earned,
            'reseller_earning': str(sale.reseller_earning),
            'sales_channel': sale.sales_channel,
        },
    )
    if emit_alerts and sale.reseller_id:
        emit_notification(
            organization=sale.organization,
            audience=Notification.Audience.RESELLER,
            reseller=sale.reseller,
            title='Sale completed',
            body=f'{sale.code} ({sale.product_name_snapshot} x{sale.quantity}) is completed (+{sale.points_earned} pts).',
            kind=Notification.Kind.SUCCESS,
        )
    return sale


@transaction.atomic
def complete_sale(*, sale: Sale, user) -> Sale:
    return _complete_sale_locked(sale=sale, user=user, emit_alerts=True)


@transaction.atomic
def create_in_shop_checkout(
    *,
    organization,
    assisted_by,
    branch: Branch,
    sales_channel: str,
    reseller=None,
    customer_name: str,
    customer_phone: str = '',
    customer_address: str = '',
    customer_reference: str = '',
    delivery_method: str = 'pickup',
    delivery_fee_method: str = 'separate',
    delivery_fee: Decimal = Decimal('0.00'),
    delivery_fee_payer: str = 'customer',
    delivery_zone: DeliveryZone | None = None,
    complete_immediately: bool = True,
    items_input: list[dict],
) -> tuple[Order, list[Sale]]:
    """Atomically record a single- or multi-product in-shop transaction with clear attribution."""
    if branch.organization_id != organization.id:
        raise DomainError('Selected branch does not belong to your organization.')
    if not items_input:
        raise DomainError('Select at least one product for this transaction.')

    if sales_channel == Sale.SalesChannel.DIRECT_SHOP:
        reseller = None
    else:
        if reseller is None:
            raise DomainError('Select the referring reseller for an attributed sale, or switch channel to Direct Shop Sale.')
        if reseller.organization_id != organization.id or reseller.role != User.Role.RESELLER:
            raise DomainError('Referring reseller must belong to this organization.')
        if not reseller.is_active:
            raise DomainError('Inactive reseller accounts cannot be attributed new sales.')

    # 1. Pre-validate every item and packaging option before locking or writing anything
    prepared_items: list[dict] = []
    stock_requirements: dict[str, tuple[Product, int]] = {}
    for raw in items_input:
        product: Product = raw['product']
        qty: int = int(raw['quantity'])
        unit_price: Decimal = raw['unit_price']
        additional_expense: Decimal = raw.get('additional_expense') or Decimal('0.00')
        if product.organization_id != organization.id:
            raise DomainError(f'Product "{product.name}" does not belong to your organization.')
        if product.status == Product.Status.ARCHIVED:
            raise DomainError(f'Archived product "{product.name}" cannot be sold.')
        if product.status == Product.Status.TEMPORARILY_UNAVAILABLE:
            raise DomainError(f'Product "{product.name}" is temporarily unavailable.')
        if product.is_reseller_exclusive and reseller is not None and not product.assigned_resellers.filter(id=reseller.id).exists():
            raise DomainError(f'"{product.name}" is exclusively managed by assigned resellers.')
        if qty <= 0:
            raise DomainError('Quantity must be at least 1.')

        option_snaps, tracked_allocations, option_fee = validate_and_snapshot_options(
            organization=organization,
            product=product,
            raw_selections=raw.get('selected_options'),
            sale_quantity=qty,
        )
        extra_pkg = Decimal(str(raw.get('extra_packaging_fee') or 0))
        total_pkg_fee = (option_fee + max(Decimal('0.00'), extra_pkg)).quantize(Decimal('0.01'))
        if product.stock_mode == Product.StockMode.EXACT:
            pid = str(product.id)
            prev_qty = stock_requirements[pid][1] if pid in stock_requirements else 0
            stock_requirements[pid] = (product, prev_qty + qty)
        else:
            bs = BranchStock.objects.filter(product=product, branch=branch).first()
            if bs is not None and not bs.is_available:
                raise InsufficientStockError(f'{product.name} is marked unavailable at {branch.name}.')
        for t_prod, t_qty in tracked_allocations:
            t_pid = str(t_prod.id)
            prev_qty = stock_requirements[t_pid][1] if t_pid in stock_requirements else 0
            stock_requirements[t_pid] = (t_prod, prev_qty + t_qty)

        prepared_items.append({
            'product': product,
            'quantity': qty,
            'unit_price': unit_price,
            'additional_expense': additional_expense,
            'expense_note': raw.get('expense_note', ''),
            'option_snaps': option_snaps,
            'packaging_notes': raw.get('packaging_notes', ''),
            'packaging_fee': total_pkg_fee,
        })

    # 2. Lock all BranchStock rows upfront in deterministic order before creating records
    _lock_and_commit_branch_stock(branch=branch, requirements=stock_requirements)

    is_pickup_completed = bool(complete_immediately and delivery_method == 'pickup')
    order = Order.objects.create(
        organization=organization,
        reseller=reseller,
        assisted_by=assisted_by,
        sales_channel=sales_channel,
        branch=branch,
        customer_name=customer_name,
        customer_phone=customer_phone,
        customer_address=customer_address,
        customer_reference=customer_reference,
        order_status=Order.OrderStatus.COMPLETED if is_pickup_completed else Order.OrderStatus.CONFIRMED,
        delivery_status=DeliveryRecord.Status.DELIVERED if is_pickup_completed else DeliveryRecord.Status.PENDING,
        payment_status=Order.PaymentStatus.PAID if is_pickup_completed else Order.PaymentStatus.UNPAID,
    )

    created_sales: list[Sale] = []
    for idx, item in enumerate(prepared_items):
        product = item['product']
        qty = item['quantity']
        unit_price = item['unit_price']
        additional_expense = item['additional_expense']
        item_packaging_fee = item['packaging_fee']
        # Apply delivery fee once per order (first item) so multi-product carts do not multiply fees
        item_delivery_fee = delivery_fee if idx == 0 else Decimal('0.00')

        fin = _evaluate_sale_item_financials(
            organization=organization,
            product=product,
            quantity=qty,
            unit_price=unit_price,
            delivery_fee=item_delivery_fee,
            delivery_fee_payer=delivery_fee_payer,
            reseller=reseller,
            additional_expense=additional_expense,
            total_packaging_fee=item_packaging_fee,
        )
        eff_selling = fin['eff_selling']
        eff_buying = fin['eff_buying']
        item_owner_profit = fin['owner_profit']
        earning = fin['earning']
        owner_due = fin['owner_due']
        points_per_unit = fin['points_per_unit']

        OrderItem.objects.create(
            order=order,
            product=product,
            product_name_snapshot=product.name,
            product_code_snapshot=product.code,
            wholesale_price_snapshot=eff_selling,
            unit_price=unit_price,
            points_per_unit_snapshot=points_per_unit,
            quantity=qty,
            selected_options=item['option_snaps'],
            packaging_notes=item['packaging_notes'],
            packaging_fee=item_packaging_fee,
        )

        delivery_rec = DeliveryRecord.objects.create(
            organization=organization,
            method=delivery_method,
            fee_method=delivery_fee_method,
            estimated_fee=item_delivery_fee,
            fee_payer=delivery_fee_payer,
            expense_bearer=delivery_fee_payer,
            zone=delivery_zone,
            customer_phone=customer_phone,
            customer_address=customer_address,
            status=DeliveryRecord.Status.DELIVERED if is_pickup_completed else DeliveryRecord.Status.PENDING,
        )

        sale = Sale.objects.create(
            organization=organization,
            order=order,
            product=product,
            branch=branch,
            reseller=reseller,
            assisted_by=assisted_by,
            sales_channel=sales_channel,
            delivery_record=delivery_rec,
            customer_name=customer_name,
            customer_phone=customer_phone,
            customer_reference=customer_reference,
            quantity=qty,
            product_name_snapshot=product.name,
            product_code_snapshot=product.code,
            buying_price=eff_buying,
            selling_price=eff_selling,
            wholesale_price=eff_selling,
            unit_price=unit_price,
            points_per_unit=points_per_unit,
            selected_options=item['option_snaps'],
            packaging_notes=item['packaging_notes'],
            packaging_fee=item_packaging_fee,
            delivery_method=delivery_method,
            delivery_fee_method=delivery_fee_method,
            delivery_fee=item_delivery_fee,
            delivery_fee_payer=delivery_fee_payer,
            delivery_zone=delivery_zone,
            delivery_status=delivery_rec.status,
            additional_expense=additional_expense,
            expense_note=item['expense_note'],
            reseller_earning=earning,
            owner_due=owner_due,
            owner_profit=item_owner_profit,
            promotion_discount=fin['promotion_discount'],
            promotion_snapshot=fin['promotion_snapshot'],
            status=Sale.Status.PENDING_APPROVAL,
            week_key=week_key_of(),
        )
        _create_sale_units(sale)
        if is_pickup_completed:
            sale = _complete_sale_locked(sale=sale, user=assisted_by, emit_alerts=False)
        else:
            sync_product_status(product)
        created_sales.append(sale)

    for prod, _ in stock_requirements.values():
        sync_product_status(prod)

    log_audit(
        organization=organization,
        user=assisted_by,
        branch=branch,
        action='in_shop.checkout',
        entity_type='Order',
        entity_id=str(order.id),
        after_data={
            'order_code': order.code,
            'sales_channel': sales_channel,
            'reseller_id': str(reseller.id) if reseller else None,
            'assisted_by_id': str(assisted_by.id),
            'sale_codes': [s.code for s in created_sales],
        },
    )

    if reseller is not None:
        total_earning = sum((s.reseller_earning for s in created_sales), Decimal('0.00'))
        total_points = sum(s.points_earned for s in created_sales)
        summary = ', '.join(f'{s.quantity}x {s.product_name_snapshot}' for s in created_sales)
        emit_notification(
            organization=organization,
            audience=Notification.Audience.RESELLER,
            reseller=reseller,
            title='In-shop assisted sale credited to you',
            body=(
                f'{order.code} ({summary}) for {customer_name} was recorded by {assisted_by.full_name}. '
                f'Commission: {total_earning:.2f} ETB'
                + (f' (+{total_points} pts).' if total_points else '.')
            ),
            kind=Notification.Kind.SUCCESS,
        )

    return order, created_sales


def _apply_attribution_to_locked_sale(
    *,
    sale: Sale,
    new_reseller,
    sales_channel: str,
    user,
    reason: str,
) -> Sale:
    if hasattr(sale, 'settlement_item'):
        raise ConflictError(f'Sale {sale.code} is already included in a settlement and cannot be re-attributed.')
    if sale.status in (Sale.Status.CANCELLED, Sale.Status.RETURNED):
        raise ConflictError(f'Cannot change attribution on sale {sale.code} in status "{sale.status}".')

    old_reseller = sale.reseller
    old_channel = sale.sales_channel
    old_earning = sale.reseller_earning
    old_points = sale.points_earned

    if sales_channel == Sale.SalesChannel.DIRECT_SHOP:
        new_reseller = None

    if new_reseller is not None:
        if new_reseller.organization_id != sale.organization_id or new_reseller.role != User.Role.RESELLER:
            raise DomainError('Selected reseller must belong to this organization.')
        if sale.product_id:
            reseller_bonus, owner_reduction, promo_snaps = evaluate_promotions_for_sale(
                organization=sale.organization,
                product=sale.product,
                quantity=sale.quantity,
                sale_date=sale.created_at.date(),
                reseller=new_reseller,
            )
            new_points_per_unit = sale.product.points
        else:
            reseller_bonus, owner_reduction, promo_snaps = Decimal('0.00'), Decimal('0.00'), []
            new_points_per_unit = sale.points_per_unit
        new_earning = calculate_reseller_earning(
            wholesale_price=sale.wholesale_price,
            unit_price=sale.unit_price,
            quantity=sale.quantity,
            delivery_fee=sale.delivery_fee,
            delivery_fee_payer=sale.delivery_fee_payer,
            reseller_bonus=reseller_bonus,
            additional_expense=sale.additional_expense,
            packaging_fee=sale.packaging_fee,
        )
        new_owner_due = max(Decimal('0.00'), (sale.wholesale_price * sale.quantity) + sale.packaging_fee - owner_reduction)
        new_points_earned = new_points_per_unit * sale.quantity if sale.status == Sale.Status.COMPLETED else 0
        promo_discount = reseller_bonus + owner_reduction
    else:
        new_earning = Decimal('0.00')
        new_owner_due = max(Decimal('0.00'), (sale.unit_price * sale.quantity) - sale.additional_expense)
        new_points_per_unit = 0
        new_points_earned = 0
        promo_snaps = []
        promo_discount = Decimal('0.00')

    sale.reseller = new_reseller
    sale.sales_channel = sales_channel
    sale.points_per_unit = new_points_per_unit
    sale.points_earned = new_points_earned
    sale.reseller_earning = new_earning
    sale.owner_due = new_owner_due
    sale.promotion_snapshot = promo_snaps
    sale.promotion_discount = promo_discount
    sale.save(
        update_fields=[
            'reseller',
            'sales_channel',
            'points_per_unit',
            'points_earned',
            'reseller_earning',
            'owner_due',
            'promotion_snapshot',
            'promotion_discount',
            'updated_at',
        ]
    )
    SaleUnit.objects.filter(sale=sale).update(reseller=new_reseller, sales_channel=sales_channel)

    adjust_points_on_attribution_change(
        sale=sale,
        old_reseller=old_reseller,
        new_reseller=new_reseller,
        new_points=new_points_earned,
        user=user,
        reason=reason,
    )

    log_audit(
        organization=sale.organization,
        user=user,
        branch=sale.branch,
        action='sale.attribution_corrected',
        entity_type='Sale',
        entity_id=str(sale.id),
        before_data={
            'reseller_id': str(old_reseller.id) if old_reseller else None,
            'sales_channel': old_channel,
            'reseller_earning': str(old_earning),
            'points_earned': old_points,
        },
        after_data={
            'reseller_id': str(new_reseller.id) if new_reseller else None,
            'sales_channel': sales_channel,
            'reseller_earning': str(new_earning),
            'points_earned': new_points_earned,
        },
        reason=reason,
    )

    if new_reseller and (not old_reseller or old_reseller.id != new_reseller.id):
        emit_notification(
            organization=sale.organization,
            audience=Notification.Audience.RESELLER,
            reseller=new_reseller,
            title='Sale attribution assigned to you',
            body=f'{sale.code} ({sale.product_name_snapshot} x{sale.quantity}) is now attributed to you.',
            kind=Notification.Kind.INFO,
        )
    return sale


@transaction.atomic
def correct_sale_attribution(
    *,
    sale: Sale,
    new_reseller,
    sales_channel: str,
    user,
    reason: str,
) -> Sale:
    if sales_channel != Sale.SalesChannel.DIRECT_SHOP and new_reseller is None:
        raise DomainError('Select a referring reseller or set channel to Direct Shop Sale.')
    sale = Sale.objects.select_for_update(of=('self',)).select_related('product', 'reseller', 'order').get(id=sale.id)
    updated = _apply_attribution_to_locked_sale(
        sale=sale,
        new_reseller=new_reseller,
        sales_channel=sales_channel,
        user=user,
        reason=reason,
    )
    if sale.order_id:
        Order.objects.filter(id=sale.order_id).update(
            reseller=new_reseller if sales_channel != Sale.SalesChannel.DIRECT_SHOP else None,
            sales_channel=sales_channel,
        )
    return updated


@transaction.atomic
def correct_order_attribution(
    *,
    order: Order,
    new_reseller,
    sales_channel: str,
    user,
    reason: str,
) -> Order:
    if sales_channel != Order.SalesChannel.DIRECT_SHOP and new_reseller is None:
        raise DomainError('Select a referring reseller or set channel to Direct Shop Sale.')
    order = Order.objects.select_for_update().get(id=order.id)
    old_reseller_id = order.reseller_id
    old_channel = order.sales_channel
    target_reseller = None if sales_channel == Order.SalesChannel.DIRECT_SHOP else new_reseller

    locked_sales = list(
        Sale.objects.select_for_update(of=('self',))
        .select_related('product', 'reseller')
        .filter(order=order)
        .exclude(status__in=[Sale.Status.CANCELLED, Sale.Status.RETURNED])
    )
    for sale in locked_sales:
        _apply_attribution_to_locked_sale(
            sale=sale,
            new_reseller=target_reseller,
            sales_channel=sales_channel,
            user=user,
            reason=reason,
        )

    order.reseller = target_reseller
    order.sales_channel = sales_channel
    order.save(update_fields=['reseller', 'sales_channel', 'updated_at'])

    log_audit(
        organization=order.organization,
        user=user,
        branch=order.branch,
        action='order.attribution_corrected',
        entity_type='Order',
        entity_id=str(order.id),
        before_data={'reseller_id': str(old_reseller_id) if old_reseller_id else None, 'sales_channel': old_channel},
        after_data={'reseller_id': str(target_reseller.id) if target_reseller else None, 'sales_channel': sales_channel},
        reason=reason,
    )
    return order


@transaction.atomic
def update_sale_delivery_status(
    *,
    sale: Sale,
    delivery_status: str,
    user,
    reason: str = '',
    actual_fee: Decimal | None = None,
) -> Sale:
    if delivery_status == DeliveryRecord.Status.DELIVERED:
        if sale.status == Sale.Status.COMPLETED:
            return sale
        return complete_sale(sale=sale, user=user)
    if delivery_status == DeliveryRecord.Status.FAILED:
        return mark_delivery_failed(sale=sale, reason=reason or 'Delivery failed', actual_fee=actual_fee)
    sale = Sale.objects.select_for_update().get(id=sale.id)
    if sale.status in (Sale.Status.CANCELLED, Sale.Status.RETURNED):
        raise ConflictError(f'Cannot update delivery on sale in status "{sale.status}".')
    if sale.delivery_record:
        sale.delivery_record.status = delivery_status
        sale.delivery_record.save(update_fields=['status', 'updated_at'])
    sale.delivery_status = delivery_status
    sale.save(update_fields=['delivery_status', 'updated_at'])
    if sale.order_id:
        Order.objects.filter(id=sale.order_id).update(delivery_status=delivery_status)
    return sale


@transaction.atomic
def mark_delivery_failed(*, sale: Sale, reason: str, actual_fee: Decimal | None = None) -> Sale:
    sale = Sale.objects.select_for_update().get(id=sale.id)
    if sale.delivery_record:
        sale.delivery_record.status = DeliveryRecord.Status.FAILED
        sale.delivery_record.failed_reason = reason
        if actual_fee is not None:
            sale.delivery_record.actual_fee = actual_fee
        sale.delivery_record.save(update_fields=['status', 'failed_reason', 'actual_fee', 'updated_at'])
    sale.delivery_status = DeliveryRecord.Status.FAILED
    sale.save(update_fields=['delivery_status', 'updated_at'])
    if sale.order_id:
        Order.objects.filter(id=sale.order_id).update(delivery_status=DeliveryRecord.Status.FAILED)
    # Stock remains committed until physical return and inspection!
    return sale


@transaction.atomic
def record_product_return(
    *,
    sale: Sale,
    quantity: int,
    reason: str,
    physical_returned: bool,
    user,
) -> SaleReturn:
    sale = Sale.objects.select_for_update().get(id=sale.id)
    if quantity <= 0 or quantity > sale.quantity:
        raise DomainError('Invalid return quantity.')

    was_completed = sale.status == Sale.Status.COMPLETED
    stock_restored = False
    points_reversed = 0
    earnings_reversed = Decimal('0.00')

    if physical_returned:
        if sale.product_id and sale.product.stock_mode == Product.StockMode.EXACT:
            bs = BranchStock.objects.select_for_update().get(product=sale.product, branch=sale.branch)
            prev = bs.physical_quantity
            if was_completed:
                bs.physical_quantity = prev + quantity
                bs.save(update_fields=['physical_quantity', 'updated_at'])
                StockMovement.objects.create(
                    organization=sale.organization,
                    product=sale.product,
                    branch=sale.branch,
                    kind=StockMovement.Kind.RETURN,
                    quantity=quantity,
                    previous_balance=prev,
                    new_balance=bs.physical_quantity,
                    reference_type='SaleReturn',
                    reference_id=str(sale.id),
                    recorded_by=user,
                    note=reason or f'Physical return for {sale.code}',
                )
            else:
                # Release committed stock from failed/pending delivery without changing physical_quantity
                bs.committed_quantity = max(0, bs.committed_quantity - quantity)
                bs.save(update_fields=['committed_quantity', 'updated_at'])
            stock_restored = True

        if not was_completed:
            pkg_reqs = _tracked_packaging_requirements(sale.selected_options, quantity)
            for t_pid, (t_prod, t_qty) in pkg_reqs.items():
                if t_prod and t_prod.stock_mode == Product.StockMode.EXACT:
                    t_bs = BranchStock.objects.select_for_update().filter(product_id=t_pid, branch=sale.branch).first()
                    if t_bs:
                        t_bs.committed_quantity = max(0, t_bs.committed_quantity - t_qty)
                        t_bs.save(update_fields=['committed_quantity', 'updated_at'])
                        sync_product_status(t_prod)

        if sale.delivery_record:
            sale.delivery_record.status = DeliveryRecord.Status.RETURNED
            sale.delivery_record.save(update_fields=['status', 'updated_at'])
        sale.delivery_status = DeliveryRecord.Status.RETURNED
        sale.status = Sale.Status.RETURNED
        sale.save(update_fields=['status', 'delivery_status', 'updated_at'])
        if sale.order_id:
            Order.objects.filter(id=sale.order_id).update(
                delivery_status=DeliveryRecord.Status.RETURNED,
                order_status=Order.OrderStatus.RETURNED,
            )
        returned_unit_ids = list(
            SaleUnit.objects.filter(sale=sale)
            .exclude(status=SaleUnit.Status.RETURNED)
            .order_by('-unit_number')
            .values_list('id', flat=True)[:quantity]
        )
        if returned_unit_ids:
            SaleUnit.objects.filter(id__in=returned_unit_ids).update(status=SaleUnit.Status.RETURNED)
        if sale.product_id:
            sync_product_status(sale.product)

        if was_completed:
            rev_tx = reverse_points_for_sale(sale=sale, quantity_returned=quantity, user=user)
            points_reversed = abs(rev_tx.points) if rev_tx else 0
            reverse_challenges_for_sale(sale=sale, user=user)
            earnings_reversed = (sale.reseller_earning * quantity) / sale.quantity

    sale_return = SaleReturn.objects.create(
        sale=sale,
        quantity=quantity,
        reason=reason,
        physical_returned=physical_returned,
        inspected_by=user if physical_returned else None,
        inspected_at=timezone.now() if physical_returned else None,
        stock_restored=stock_restored,
        earnings_reversed=earnings_reversed,
        points_reversed=points_reversed,
    )
    log_audit(
        organization=sale.organization,
        user=user,
        branch=sale.branch,
        action='sale.returned',
        entity_type='SaleReturn',
        entity_id=str(sale_return.id),
        after_data={'sale_id': str(sale.id), 'physical_returned': physical_returned, 'stock_restored': stock_restored, 'points_reversed': points_reversed},
        reason=reason,
    )
    return sale_return


@transaction.atomic
def create_manual_sale(
    *,
    organization,
    recorded_by,
    reseller: User,
    branch: Branch,
    product_name: str,
    product_code: str = '',
    quantity: int = 1,
    unit_price: Decimal,
    wholesale_price: Decimal | None = None,
    buying_price: Decimal = Decimal('0.00'),
    points_per_unit: int = 0,
    customer_name: str = '',
    customer_phone: str = '',
    customer_address: str = '',
    customer_reference: str = '',
    delivery_method: str = 'pickup',
    delivery_fee_method: str = 'separate',
    delivery_fee: Decimal = Decimal('0.00'),
    delivery_fee_payer: str = 'customer',
    delivery_zone: DeliveryZone | None = None,
    additional_expense: Decimal = Decimal('0.00'),
    expense_note: str = '',
    packaging_fee: Decimal = Decimal('0.00'),
    packaging_notes: str = '',
    complete_immediately: bool = True,
    sale_date=None,
) -> Sale:
    """Log an unposted product sale directly to a reseller without requiring a prior inventory product."""
    if branch.organization_id != organization.id:
        raise DomainError('Selected branch must belong to your organization.')
    if reseller.organization_id != organization.id or reseller.role != User.Role.RESELLER:
        raise DomainError('Selected reseller must belong to your organization.')
    clean_name = (product_name or '').strip()
    if not clean_name:
        raise DomainError('Product name is required for a manual sale entry.')
    if quantity <= 0:
        raise DomainError('Quantity must be positive.')

    eff_unit = Decimal(str(unit_price)).quantize(Decimal('0.01'))
    eff_selling = Decimal(str(wholesale_price if wholesale_price is not None else eff_unit)).quantize(Decimal('0.01'))
    eff_buying = Decimal(str(buying_price or 0)).quantize(Decimal('0.01'))
    eff_pkg = max(Decimal('0.00'), Decimal(str(packaging_fee or 0))).quantize(Decimal('0.01'))
    eff_extra = max(Decimal('0.00'), Decimal(str(additional_expense or 0))).quantize(Decimal('0.01'))
    eff_del_fee = max(Decimal('0.00'), Decimal(str(delivery_fee or 0))).quantize(Decimal('0.01'))
    eff_points = max(0, int(points_per_unit or 0))
    eff_code = (product_code or '').strip() or generate_code('MAN', clean_name)

    earning = calculate_reseller_earning(
        wholesale_price=eff_selling,
        unit_price=eff_unit,
        quantity=quantity,
        delivery_fee=eff_del_fee,
        delivery_fee_payer=delivery_fee_payer,
        reseller_bonus=Decimal('0.00'),
        additional_expense=eff_extra,
        packaging_fee=eff_pkg,
    )
    owner_due = max(Decimal('0.00'), (eff_selling * quantity) + eff_pkg)
    owner_profit = calculate_owner_profit(buying_price=eff_buying, selling_price=eff_selling, quantity=quantity)

    completed_dt = None
    target_week_key = week_key_of()
    if sale_date is not None:
        tz = timezone.get_current_timezone()
        completed_dt = timezone.make_aware(datetime.combine(sale_date, time(12, 0)), tz)
        target_week_key = week_key_of(sale_date)

    eff_cust_name = (customer_name or '').strip() or 'Walk-in customer'
    initial_del_status = DeliveryRecord.Status.DELIVERED if complete_immediately else DeliveryRecord.Status.PENDING

    order = Order.objects.create(
        organization=organization,
        reseller=reseller,
        assisted_by=recorded_by,
        sales_channel=Order.SalesChannel.RESELLER_DIRECT,
        branch=branch,
        customer_name=eff_cust_name,
        customer_phone=(customer_phone or '').strip(),
        customer_address=(customer_address or '').strip(),
        customer_reference=(customer_reference or '').strip(),
        order_status=Order.OrderStatus.COMPLETED if complete_immediately else Order.OrderStatus.CONFIRMED,
        delivery_status=initial_del_status,
        payment_status=Order.PaymentStatus.PAID if complete_immediately else Order.PaymentStatus.UNPAID,
    )
    OrderItem.objects.create(
        order=order,
        product=None,
        product_name_snapshot=clean_name,
        product_code_snapshot=eff_code,
        wholesale_price_snapshot=eff_selling,
        unit_price=eff_unit,
        points_per_unit_snapshot=eff_points,
        quantity=quantity,
        selected_options=[],
        packaging_notes=(packaging_notes or '').strip(),
        packaging_fee=eff_pkg,
    )
    delivery_rec = DeliveryRecord.objects.create(
        organization=organization,
        order=order,
        method=delivery_method,
        fee_method=delivery_fee_method,
        estimated_fee=eff_del_fee,
        fee_payer=delivery_fee_payer,
        expense_bearer=delivery_fee_payer,
        zone=delivery_zone,
        customer_phone=(customer_phone or '').strip(),
        customer_address=(customer_address or '').strip(),
        status=initial_del_status,
    )

    sale = Sale.objects.create(
        organization=organization,
        order=order,
        product=None,
        is_manual=True,
        branch=branch,
        reseller=reseller,
        assisted_by=recorded_by,
        sales_channel=Sale.SalesChannel.RESELLER_DIRECT,
        delivery_record=delivery_rec,
        customer_name=eff_cust_name,
        customer_phone=(customer_phone or '').strip(),
        customer_reference=(customer_reference or '').strip(),
        quantity=quantity,
        product_name_snapshot=clean_name,
        product_code_snapshot=eff_code,
        buying_price=eff_buying,
        selling_price=eff_selling,
        wholesale_price=eff_selling,
        unit_price=eff_unit,
        points_per_unit=eff_points,
        selected_options=[],
        packaging_notes=(packaging_notes or '').strip(),
        packaging_fee=eff_pkg,
        delivery_method=delivery_method,
        delivery_fee_method=delivery_fee_method,
        delivery_fee=eff_del_fee,
        delivery_fee_payer=delivery_fee_payer,
        delivery_zone=delivery_zone,
        delivery_status=delivery_rec.status,
        additional_expense=eff_extra,
        expense_note=(expense_note or '').strip(),
        reseller_earning=earning,
        owner_due=owner_due,
        owner_profit=owner_profit,
        promotion_discount=Decimal('0.00'),
        promotion_snapshot=[],
        status=Sale.Status.PENDING_APPROVAL,
        week_key=target_week_key,
    )
    _create_sale_units(sale)

    if completed_dt is not None:
        Sale.objects.filter(id=sale.id).update(created_at=completed_dt)
        Order.objects.filter(id=order.id).update(created_at=completed_dt)
        sale.refresh_from_db()

    if complete_immediately:
        sale = _complete_sale_locked(
            sale=sale,
            user=recorded_by,
            emit_alerts=False,
            completed_at_override=completed_dt,
        )

    log_audit(
        organization=organization,
        user=recorded_by,
        branch=branch,
        action='sale.manual_entry',
        entity_type='Sale',
        entity_id=str(sale.id),
        after_data={
            'sale_code': sale.code,
            'product_name': clean_name,
            'reseller_id': str(reseller.id),
            'quantity': quantity,
            'unit_price': str(eff_unit),
            'points_earned': sale.points_earned,
        },
    )
    emit_notification(
        organization=organization,
        audience=Notification.Audience.RESELLER,
        reseller=reseller,
        title='Manual sale logged to your account',
        body=(
            f'{recorded_by.full_name} logged {quantity}x {clean_name} ({eff_unit:.0f} ETB each). '
            + (f'Completed with +{sale.points_earned} pts.' if complete_immediately else 'Recorded as pending delivery.')
        ),
        kind=Notification.Kind.SUCCESS,
    )
    return sale

