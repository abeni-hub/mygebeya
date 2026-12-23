from collections import defaultdict
from datetime import date
from decimal import Decimal
from django.db import transaction
from django.utils import timezone

from apps.audit.services import log_audit
from apps.common.exceptions import ConflictError, DomainError
from apps.common.utils import week_key_of
from apps.notifications.models import Notification
from apps.notifications.services import emit_notification
from apps.sales.models import Sale
from .models import (
    FinancialAdjustment,
    Settlement,
    SettlementItem,
    SettlementLine,
    SettlementPayment,
)


@transaction.atomic
def generate_settlement(
    *,
    organization,
    period_start: date,
    period_end: date,
    user,
    week_key: str = '',
) -> Settlement:
    if period_end < period_start:
        raise DomainError('period_end must be on or after period_start.')

    wk = week_key or week_key_of(period_start)

    eligible_sales = list(
        Sale.objects.select_for_update()
        .filter(
            organization=organization,
            status=Sale.Status.COMPLETED,
            reseller__isnull=False,
            completed_at__date__gte=period_start,
            completed_at__date__lte=period_end,
            settlement_item__isnull=True,
        )
        .select_related('reseller')
    )

    eligible_adjustments = list(
        FinancialAdjustment.objects.select_for_update().filter(
            organization=organization,
            status=FinancialAdjustment.Status.APPROVED,
            settlement__isnull=True,
            week_key=wk,
        )
    )

    if not eligible_sales and not eligible_adjustments:
        raise DomainError('No unsettled completed sales or adjustments found for this period.')

    settlement = Settlement.objects.create(
        organization=organization,
        week_key=wk,
        period_start=period_start,
        period_end=period_end,
        status=Settlement.Status.DRAFT,
    )

    sales_by_reseller = defaultdict(list)
    for s in eligible_sales:
        sales_by_reseller[s.reseller].append(s)

    adj_by_reseller = defaultdict(list)
    for a in eligible_adjustments:
        adj_by_reseller[a.reseller].append(a)

    all_resellers = set(sales_by_reseller.keys()) | set(adj_by_reseller.keys())
    for reseller in all_resellers:
        r_sales = sales_by_reseller[reseller]
        r_adjs = adj_by_reseller[reseller]

        sales_total = sum((s.owner_due for s in r_sales), Decimal('0.00'))
        earnings_total = sum((s.reseller_earning for s in r_sales), Decimal('0.00'))
        points_total = sum(s.points_earned for s in r_sales)
        adj_total = sum(
            (a.amount if a.type == FinancialAdjustment.Type.BONUS else -a.amount for a in r_adjs),
            Decimal('0.00'),
        )

        line = SettlementLine.objects.create(
            settlement=settlement,
            reseller=reseller,
            sales_total=sales_total,
            reseller_earnings=earnings_total,
            adjustments_total=adj_total,
            points_earned=points_total,
            sales_count=len(r_sales),
        )
        for s in r_sales:
            SettlementItem.objects.create(
                settlement_line=line,
                sale=s,
                earning_amount=s.reseller_earning,
                owner_due_amount=s.owner_due,
            )
        for a in r_adjs:
            a.settlement = settlement
            a.save(update_fields=['settlement', 'updated_at'])

    log_audit(
        organization=organization,
        user=user,
        action='settlement.generated',
        entity_type='Settlement',
        entity_id=str(settlement.id),
        after_data={'week_key': wk, 'sales_count': len(eligible_sales)},
    )
    return settlement


@transaction.atomic
def approve_settlement(*, settlement: Settlement, user) -> Settlement:
    settlement = Settlement.objects.select_for_update().get(id=settlement.id)
    if settlement.status != Settlement.Status.DRAFT:
        raise ConflictError(f'Settlement is already "{settlement.status}".')
    settlement.status = Settlement.Status.APPROVED
    settlement.approved_by = user
    settlement.approved_at = timezone.now()
    settlement.save(update_fields=['status', 'approved_by', 'approved_at', 'updated_at'])
    log_audit(
        organization=settlement.organization,
        user=user,
        action='settlement.approved',
        entity_type='Settlement',
        entity_id=str(settlement.id),
        after_data={'status': settlement.status},
    )
    for line in settlement.lines.select_related('reseller'):
        emit_notification(
            organization=settlement.organization,
            audience=Notification.Audience.RESELLER,
            reseller=line.reseller,
            title='Weekly settlement approved',
            body=f'Your {settlement.week_key} settlement ({line.total_payable} ETB) was approved.',
            kind=Notification.Kind.SUCCESS,
        )
    return settlement


@transaction.atomic
def record_settlement_payment(
    *,
    settlement: Settlement,
    reseller,
    amount: Decimal,
    payment_method: str = 'bank-transfer',
    reference: str = '',
    note: str = '',
    user=None,
) -> SettlementPayment:
    settlement = Settlement.objects.select_for_update().get(id=settlement.id)
    if settlement.status == Settlement.Status.DRAFT:
        raise ConflictError('Approve the settlement before recording payments.')
    if amount <= Decimal('0.00'):
        raise DomainError('Payment amount must be positive.')

    line = SettlementLine.objects.select_for_update().filter(settlement=settlement, reseller=reseller).first()
    if not line:
        raise DomainError('Reseller is not part of this settlement.')
    if amount > line.outstanding_balance:
        raise DomainError(f'Payment ({amount}) exceeds outstanding balance ({line.outstanding_balance}).')

    kind = SettlementPayment.Kind.FULL if amount == line.outstanding_balance else SettlementPayment.Kind.PARTIAL
    payment = SettlementPayment.objects.create(
        settlement=settlement,
        reseller=reseller,
        amount=amount,
        kind=kind,
        payment_method=payment_method,
        reference=reference,
        recorded_by=user,
        note=note,
    )

    line.paid_total += amount
    line.save(update_fields=['paid_total', 'updated_at'])

    all_paid = all(l.outstanding_balance == Decimal('0.00') for l in settlement.lines.all())
    settlement.status = Settlement.Status.PAID if all_paid else Settlement.Status.PARTIALLY_PAID
    settlement.save(update_fields=['status', 'updated_at'])

    log_audit(
        organization=settlement.organization,
        user=user,
        action='settlement.payment_recorded',
        entity_type='SettlementPayment',
        entity_id=str(payment.id),
        after_data={'amount': str(amount), 'reseller_id': str(reseller.id), 'settlement_status': settlement.status},
    )
    emit_notification(
        organization=settlement.organization,
        audience=Notification.Audience.RESELLER,
        reseller=reseller,
        title='Settlement payment recorded',
        body=f'{amount} ETB recorded for {settlement.week_key}.',
        kind=Notification.Kind.SUCCESS,
    )
    return payment
