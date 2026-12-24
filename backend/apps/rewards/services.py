from django.db import transaction
from django.db.models import Sum

from apps.accounts.models import User
from apps.audit.services import log_audit
from apps.common.exceptions import ConflictError, DomainError
from apps.notifications.models import Notification
from apps.notifications.services import emit_notification
from .models import PointTransaction, Reward, RewardRedemption


def get_point_balance(reseller) -> int:
    total = PointTransaction.objects.filter(reseller=reseller).aggregate(total=Sum('points'))['total']
    return int(total or 0)


@transaction.atomic
def award_points_for_sale(*, sale, user=None) -> PointTransaction | None:
    if sale.status != 'completed' or not sale.reseller_id:
        return None
    existing = PointTransaction.objects.filter(sale=sale, kind=PointTransaction.Kind.EARN).first()
    if existing:
        return existing
    points = sale.points_per_unit * sale.quantity
    if points <= 0:
        return None
    return PointTransaction.objects.create(
        organization=sale.organization,
        reseller=sale.reseller,
        sale=sale,
        kind=PointTransaction.Kind.EARN,
        label=f'Sale {sale.code} ({sale.quantity}x {sale.product_name_snapshot})',
        points=points,
        created_by=user,
    )


@transaction.atomic
def reverse_points_for_sale(*, sale, quantity_returned: int, user=None) -> PointTransaction | None:
    if not sale.reseller_id:
        return None
    existing = PointTransaction.objects.filter(sale=sale, kind=PointTransaction.Kind.REVERSAL).first()
    if existing:
        raise ConflictError('Points for this sale have already been reversed.')
    net_for_reseller = int(
        PointTransaction.objects.filter(sale=sale, reseller=sale.reseller).aggregate(total=Sum('points'))['total'] or 0
    )
    if net_for_reseller <= 0:
        return None
    points_to_reverse = min(net_for_reseller, sale.points_per_unit * quantity_returned)
    if points_to_reverse <= 0:
        return None
    return PointTransaction.objects.create(
        organization=sale.organization,
        reseller=sale.reseller,
        sale=sale,
        kind=PointTransaction.Kind.REVERSAL,
        label=f'Return reversal for {sale.code}',
        points=-points_to_reverse,
        created_by=user,
    )


@transaction.atomic
def adjust_points_on_attribution_change(
    *,
    sale,
    old_reseller,
    new_reseller,
    new_points: int,
    user,
    reason: str = '',
) -> None:
    """Rebalance PointTransactions using ADJUSTMENT entries without breaking EARN/REVERSAL constraints."""
    if sale.status != 'completed':
        return
    if old_reseller and (not new_reseller or old_reseller.id != new_reseller.id):
        old_net = int(
            PointTransaction.objects.filter(sale=sale, reseller=old_reseller).aggregate(total=Sum('points'))['total']
            or 0
        )
        if old_net != 0:
            PointTransaction.objects.create(
                organization=sale.organization,
                reseller=old_reseller,
                sale=sale,
                kind=PointTransaction.Kind.ADJUSTMENT,
                label=f'Attribution updated on {sale.code}: {reason or "Reassigned"}',
                points=-old_net,
                created_by=user,
            )
    if new_reseller and new_points > 0:
        current_new_net = int(
            PointTransaction.objects.filter(sale=sale, reseller=new_reseller).aggregate(total=Sum('points'))['total']
            or 0
        )
        delta = new_points - current_new_net
        if delta != 0:
            PointTransaction.objects.create(
                organization=sale.organization,
                reseller=new_reseller,
                sale=sale,
                kind=PointTransaction.Kind.ADJUSTMENT,
                label=f'Attribution assigned on {sale.code}: {reason or "Attributed"}',
                points=delta,
                created_by=user,
            )


@transaction.atomic
def redeem_reward(*, reseller, reward: Reward) -> RewardRedemption:
    reseller = User.objects.select_for_update().get(id=reseller.id)
    if not reward.active:
        raise DomainError('This reward is no longer active.')
    balance = get_point_balance(reseller)
    if balance < reward.points_cost:
        raise DomainError(f'Insufficient points. Balance is {balance}, required {reward.points_cost}.')
    tx = PointTransaction.objects.create(
        organization=reseller.organization,
        reseller=reseller,
        kind=PointTransaction.Kind.REDEMPTION,
        label=f'Redeemed: {reward.name}',
        points=-reward.points_cost,
        created_by=reseller,
    )
    redemption = RewardRedemption.objects.create(
        organization=reseller.organization,
        reward=reward,
        reseller=reseller,
        points_spent=reward.points_cost,
        status=RewardRedemption.Status.PENDING,
        point_transaction=tx,
    )
    emit_notification(
        organization=reseller.organization,
        audience=Notification.Audience.OWNER,
        title='Reward redemption requested',
        body=f'{reseller.full_name} redeemed "{reward.name}" ({reward.points_cost} pts).',
        kind=Notification.Kind.INFO,
    )
    return redemption


@transaction.atomic
def transition_reward_redemption(*, redemption: RewardRedemption, new_status: str, user) -> RewardRedemption:
    redemption = RewardRedemption.objects.select_for_update(of=('self',)).select_related('reward', 'reseller').get(id=redemption.id)
    allowed = {
        RewardRedemption.Status.PENDING: (RewardRedemption.Status.APPROVED, RewardRedemption.Status.REJECTED),
        RewardRedemption.Status.APPROVED: (RewardRedemption.Status.FULFILLED, RewardRedemption.Status.REJECTED),
    }
    if new_status not in allowed.get(redemption.status, ()):
        raise ConflictError(f'Cannot transition redemption from "{redemption.status}" to "{new_status}".')

    redemption.status = new_status
    redemption.save(update_fields=['status', 'updated_at'])

    if new_status == RewardRedemption.Status.REJECTED:
        PointTransaction.objects.create(
            organization=redemption.organization,
            reseller=redemption.reseller,
            kind=PointTransaction.Kind.ADJUSTMENT,
            label=f'Refund: {redemption.reward.name} redemption rejected',
            points=redemption.points_spent,
            created_by=user,
        )

    log_audit(
        organization=redemption.organization,
        user=user,
        action=f'reward_redemption.{new_status}',
        entity_type='RewardRedemption',
        entity_id=str(redemption.id),
        after_data={'status': new_status, 'points_spent': redemption.points_spent},
    )
    emit_notification(
        organization=redemption.organization,
        audience=Notification.Audience.RESELLER,
        reseller=redemption.reseller,
        title=f'Reward redemption {new_status}',
        body=f'Your "{redemption.reward.name}" redemption is now {new_status}.',
        kind=Notification.Kind.SUCCESS if new_status in (RewardRedemption.Status.APPROVED, RewardRedemption.Status.FULFILLED) else Notification.Kind.WARNING,
    )
    return redemption
