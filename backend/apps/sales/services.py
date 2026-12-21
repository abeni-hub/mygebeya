from decimal import Decimal
from django.db import transaction
from django.utils import timezone

from apps.audit.services import log_audit
from apps.branches.models import Branch
from apps.common.exceptions import ConflictError, DomainError, InsufficientStockError
from apps.common.utils import week_key_of
from apps.delivery.models import DeliveryRecord, DeliveryZone
from apps.inventory.models import BranchStock, Product, StockMovement
from apps.inventory.services import sync_product_status
from apps.notifications.models import Notification
from apps.notifications.services import emit_notification
from apps.promotions.services import evaluate_promotions_for_sale, record_promotion_applications
from apps.rewards.services import award_points_for_sale, reverse_points_for_sale
from .models import Sale, SaleReturn


def calculate_reseller_earning(
    *,
    wholesale_price: Decimal,
    unit_price: Decimal,
    quantity: int,
    delivery_fee: Decimal = Decimal('0.00'),
    delivery_fee_payer: str = 'customer',
    reseller_bonus: Decimal = Decimal('0.00'),
) -> Decimal:
    margin = (unit_price - wholesale_price) * quantity
    fee_cost = delivery_fee if delivery_fee_payer == 'reseller' else Decimal('0.00')
    return margin - fee_cost + reseller_bonus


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
    customer_phone: str,
    delivery_method: str = 'pickup',
    delivery_fee_method: str = 'separate',
    delivery_fee: Decimal = Decimal('0.00'),
    delivery_fee_payer: str = 'customer',
    delivery_zone: DeliveryZone | None = None,
    customer_address: str = '',
    complete_immediately: bool = False,
    order=None,
) -> Sale:
    if product.organization_id != organization.id or branch.organization_id != organization.id:
        raise DomainError('Product and branch must belong to your organization.')
    if quantity <= 0:
        raise DomainError('Sale quantity must be positive.')

    if product.stock_mode == Product.StockMode.EXACT:
        bs = BranchStock.objects.select_for_update().filter(product=product, branch=branch).first()
        if not bs or bs.available_quantity < quantity:
            avail = bs.available_quantity if bs else 0
            raise InsufficientStockError(f'Only {avail} unit(s) available at {branch.name}.')
        bs.committed_quantity += quantity
        bs.save(update_fields=['committed_quantity', 'updated_at'])

    reseller_bonus, owner_reduction, promo_snaps = evaluate_promotions_for_sale(
        organization=organization,
        product=product,
        quantity=quantity,
        reseller=reseller,
    )
    earning = calculate_reseller_earning(
        wholesale_price=product.wholesale_price,
        unit_price=unit_price,
        quantity=quantity,
        delivery_fee=delivery_fee,
        delivery_fee_payer=delivery_fee_payer,
        reseller_bonus=reseller_bonus,
    )
    owner_due = max(Decimal('0.00'), (product.wholesale_price * quantity) - owner_reduction)

    delivery_rec = DeliveryRecord.objects.create(
        organization=organization,
        method=delivery_method,
        fee_method=delivery_fee_method,
        estimated_fee=delivery_fee,
        fee_payer=delivery_fee_payer,
        expense_bearer=delivery_fee_payer,
        zone=delivery_zone,
        customer_phone=customer_phone,
        customer_address=customer_address,
        status=DeliveryRecord.Status.DELIVERED if (delivery_method == 'pickup' and complete_immediately) else DeliveryRecord.Status.PENDING,
    )

    sale = Sale.objects.create(
        organization=organization,
        order=order,
        product=product,
        branch=branch,
        reseller=reseller,
        delivery_record=delivery_rec,
        customer_name=customer_name,
        customer_phone=customer_phone,
        quantity=quantity,
        product_name_snapshot=product.name,
        product_code_snapshot=product.code,
        wholesale_price=product.wholesale_price,
        unit_price=unit_price,
        points_per_unit=product.points,
        delivery_method=delivery_method,
        delivery_fee_method=delivery_fee_method,
        delivery_fee=delivery_fee,
        delivery_fee_payer=delivery_fee_payer,
        delivery_zone=delivery_zone,
        delivery_status=delivery_rec.status,
        reseller_earning=earning,
        owner_due=owner_due,
        promotion_discount=reseller_bonus + owner_reduction,
        promotion_snapshot=promo_snaps,
        status=Sale.Status.PENDING_APPROVAL,
        week_key=week_key_of(),
    )

    if complete_immediately and delivery_method == 'pickup':
        sale = complete_sale(sale=sale, user=reseller)
    else:
        sync_product_status(product)
    emit_notification(
        organization=organization,
        audience=Notification.Audience.OWNER,
        title='New sale recorded',
        body=f'{reseller.full_name} recorded {quantity}x {product.name} ({unit_price} ETB each).',
        kind=Notification.Kind.SUCCESS,
    )
    return sale


@transaction.atomic
def complete_sale(*, sale: Sale, user) -> Sale:
    sale = Sale.objects.select_for_update().get(id=sale.id)
    if sale.status == Sale.Status.COMPLETED:
        raise ConflictError('Sale has already been completed.')
    if sale.status in (Sale.Status.CANCELLED, Sale.Status.RETURNED):
        raise ConflictError(f'Cannot complete sale in status "{sale.status}".')

    if sale.product.stock_mode == Product.StockMode.EXACT:
        bs = BranchStock.objects.select_for_update().get(product=sale.product, branch=sale.branch)
        prev = bs.physical_quantity
        bs.committed_quantity = max(0, bs.committed_quantity - sale.quantity)
        bs.physical_quantity = prev - sale.quantity
        bs.save(update_fields=['committed_quantity', 'physical_quantity', 'updated_at'])
        StockMovement.objects.create(
            organization=sale.organization,
            product=sale.product,
            branch=sale.branch,
            kind=StockMovement.Kind.SALE,
            quantity=-sale.quantity,
            previous_balance=prev,
            new_balance=bs.physical_quantity,
            reference_type='Sale',
            reference_id=str(sale.id),
            recorded_by=user,
            note=f'Sale {sale.code} completed',
        )

    if sale.delivery_record:
        sale.delivery_record.status = DeliveryRecord.Status.DELIVERED
        sale.delivery_record.save(update_fields=['status', 'updated_at'])

    sale.status = Sale.Status.COMPLETED
    sale.delivery_status = DeliveryRecord.Status.DELIVERED
    sale.points_earned = sale.points_per_unit * sale.quantity
    sale.completed_at = timezone.now()
    sale.save(update_fields=['status', 'delivery_status', 'points_earned', 'completed_at', 'updated_at'])

    if sale.promotion_snapshot:
        record_promotion_applications(sale=sale, snapshots=sale.promotion_snapshot)
    award_points_for_sale(sale=sale, user=user)
    sync_product_status(sale.product)
    log_audit(
        organization=sale.organization,
        user=user,
        branch=sale.branch,
        action='sale.completed',
        entity_type='Sale',
        entity_id=str(sale.id),
        after_data={'status': sale.status, 'points_earned': sale.points_earned, 'reseller_earning': str(sale.reseller_earning)},
    )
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
        if sale.product.stock_mode == Product.StockMode.EXACT:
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

        if sale.delivery_record:
            sale.delivery_record.status = DeliveryRecord.Status.RETURNED
            sale.delivery_record.save(update_fields=['status', 'updated_at'])
        sale.delivery_status = DeliveryRecord.Status.RETURNED
        sale.status = Sale.Status.RETURNED
        sale.save(update_fields=['status', 'delivery_status', 'updated_at'])
        sync_product_status(sale.product)

        if was_completed:
            rev_tx = reverse_points_for_sale(sale=sale, quantity_returned=quantity, user=user)
            points_reversed = abs(rev_tx.points) if rev_tx else 0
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
