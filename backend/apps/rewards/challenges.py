from datetime import date, datetime, time, timedelta
from decimal import Decimal
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import User
from apps.audit.services import log_audit
from apps.common.exceptions import ConflictError, DomainError
from apps.common.utils import week_key_of
from apps.notifications.models import Notification
from apps.notifications.services import emit_notification
from apps.promotions.matching import normalize_str_list, product_matches_target
from .models import ChallengeAchievement, PointTransaction, SalesChallenge


def _challenge_date_active(challenge: SalesChallenge, check_date: date) -> bool:
    if not challenge.active:
        return False
    if check_date < challenge.start_date:
        return False
    if challenge.end_date is not None and check_date > challenge.end_date:
        return False
    return True


def _local_day_bounds(target_date: date):
    tz = timezone.get_current_timezone()
    start_dt = timezone.make_aware(datetime.combine(target_date, time.min), tz)
    end_dt = start_dt + timedelta(days=1)
    return start_dt, end_dt


def _period_key_for_challenge(challenge: SalesChallenge, ref_date: date, sale=None) -> str:
    if challenge.timeframe == SalesChallenge.Timeframe.WEEKLY:
        return week_key_of(ref_date)
    if challenge.timeframe == SalesChallenge.Timeframe.DAILY:
        return str(ref_date)
    if sale is not None:
        return f'order:{sale.order_id}' if sale.order_id else f'sale:{sale.id}'
    return 'single-order'


def _challenge_matches_product(challenge: SalesChallenge, product, prod_ids: set | None = None) -> bool:
    if product is None:
        return challenge.scope == SalesChallenge.Scope.ALL
    ids = prod_ids if prod_ids is not None else {p.id for p in challenge.products.all()}
    return product_matches_target(
        product=product,
        scope=challenge.scope,
        product_ids=ids,
        categories=challenge.categories,
        brands=challenge.brands,
        tags=challenge.tags,
    )


def _qualifying_completed_sales_for_period(*, challenge: SalesChallenge, reseller, ref_date: date, sale=None):
    from apps.sales.models import Sale

    qs = (
        Sale.objects.filter(
            organization=challenge.organization,
            reseller=reseller,
            status=Sale.Status.COMPLETED,
        )
        .select_related('product')
    )
    if challenge.timeframe == SalesChallenge.Timeframe.WEEKLY:
        qs = qs.filter(week_key=week_key_of(ref_date))
    elif challenge.timeframe == SalesChallenge.Timeframe.DAILY:
        start_dt, end_dt = _local_day_bounds(ref_date)
        qs = qs.filter(completed_at__gte=start_dt, completed_at__lt=end_dt)
    else:
        if sale is not None:
            if sale.order_id:
                qs = qs.filter(order_id=sale.order_id)
            else:
                qs = qs.filter(id=sale.id)
        else:
            start_dt, _ = _local_day_bounds(challenge.start_date)
            qs = qs.filter(completed_at__gte=start_dt)
            if challenge.end_date is not None:
                _, end_dt = _local_day_bounds(challenge.end_date)
                qs = qs.filter(completed_at__lt=end_dt)

    # Bound weekly/daily sales to the challenge active date range too
    if challenge.timeframe != SalesChallenge.Timeframe.SINGLE_ORDER:
        c_start, _ = _local_day_bounds(challenge.start_date)
        qs = qs.filter(completed_at__gte=c_start)
        if challenge.end_date is not None:
            _, c_end = _local_day_bounds(challenge.end_date)
            qs = qs.filter(completed_at__lt=c_end)

    prod_ids = {p.id for p in challenge.products.all()}
    return [s for s in qs if _challenge_matches_product(challenge, s.product, prod_ids)]


def _compute_challenge_bonus(challenge: SalesChallenge, matching_sales: list) -> int:
    bonus = 0
    if challenge.bonus_points > 0:
        bonus += int(challenge.bonus_points)
    if challenge.reward_type == SalesChallenge.RewardType.MULTIPLIER and Decimal(challenge.points_multiplier or 1) > Decimal('1.00'):
        base_points = sum(int(s.points_earned or 0) for s in matching_sales)
        extra_factor = Decimal(challenge.points_multiplier) - Decimal('1.00')
        extra = int((Decimal(base_points) * extra_factor).to_integral_value())
        bonus += max(0, extra)
    return bonus


def _sync_single_challenge_for_sale(*, challenge: SalesChallenge, sale, reseller, ref_date: date, user=None) -> None:
    period_key = _period_key_for_challenge(challenge, ref_date, sale=sale)
    matching_sales = _qualifying_completed_sales_for_period(
        challenge=challenge,
        reseller=reseller,
        ref_date=ref_date,
        sale=sale,
    )
    total_qty = sum(int(s.quantity or 0) for s in matching_sales)
    if total_qty < challenge.target_quantity:
        return

    desired_bonus = _compute_challenge_bonus(challenge, matching_sales)
    has_prize = bool(
        challenge.reward_type == SalesChallenge.RewardType.PRIZE
        or (challenge.prize_note or '').strip()
    )
    now = timezone.now()

    achievement, created = ChallengeAchievement.objects.get_or_create(
        challenge=challenge,
        reseller=reseller,
        period_key=period_key,
        defaults={
            'organization': challenge.organization,
            'sale': sale,
            'order_id': sale.order_id,
            'progress_quantity': total_qty,
            'bonus_points_awarded': 0,
            'prize_status': ChallengeAchievement.PrizeStatus.PENDING if has_prize else ChallengeAchievement.PrizeStatus.NONE,
            'prize_note_snapshot': (challenge.prize_note or '').strip(),
            'unlocked_at': now,
        },
    )
    achievement = ChallengeAchievement.objects.select_for_update().get(id=achievement.id)
    delta = desired_bonus - int(achievement.bonus_points_awarded or 0)
    if delta > 0:
        PointTransaction.objects.create(
            organization=challenge.organization,
            reseller=reseller,
            sale=sale,
            kind=PointTransaction.Kind.CHALLENGE,
            label=f'Challenge "{challenge.name}" bonus (+{delta} pts)',
            points=delta,
            created_by=user,
        )
        achievement.bonus_points_awarded += delta

    achievement.progress_quantity = total_qty
    achievement.save(update_fields=['progress_quantity', 'bonus_points_awarded', 'updated_at'])

    if created:
        reward_parts = []
        if desired_bonus > 0:
            reward_parts.append(f'+{desired_bonus} pts')
        if has_prize and achievement.prize_note_snapshot:
            reward_parts.append(f'Prize: {achievement.prize_note_snapshot}')
        reward_desc = ' · '.join(reward_parts) or 'Challenge unlocked'
        emit_notification(
            organization=challenge.organization,
            audience=Notification.Audience.RESELLER,
            reseller=reseller,
            title=f'Challenge achieved: {challenge.name}',
            body=f'Target {challenge.target_quantity} items reached ({total_qty} sold). Reward: {reward_desc}.',
            kind=Notification.Kind.SUCCESS,
        )
        if has_prize:
            emit_notification(
                organization=challenge.organization,
                audience=Notification.Audience.OWNER,
                title=f'Challenge prize unlocked by {reseller.full_name}',
                body=f'{reseller.full_name} achieved "{challenge.name}" and earned prize: {achievement.prize_note_snapshot or "Custom prize"}.',
                kind=Notification.Kind.INFO,
            )


@transaction.atomic
def evaluate_challenges_for_completed_sale(*, sale, user=None) -> None:
    """Evaluate all active challenges whenever a reseller sale completes."""
    if sale.status != 'completed' or not sale.reseller_id:
        return
    ref_dt = timezone.localtime(sale.completed_at or timezone.now())
    ref_date = ref_dt.date()

    challenges = (
        SalesChallenge.objects.filter(organization=sale.organization, active=True)
        .prefetch_related('products')
    )
    for challenge in challenges:
        if not _challenge_date_active(challenge, ref_date):
            continue
        if not _challenge_matches_product(challenge, sale.product):
            continue
        _sync_single_challenge_for_sale(
            challenge=challenge,
            sale=sale,
            reseller=sale.reseller,
            ref_date=ref_date,
            user=user,
        )


@transaction.atomic
def reverse_challenges_for_sale(*, sale, user=None) -> None:
    """Reconcile / reverse challenge bonuses if a completed sale is returned or cancelled."""
    if not sale.reseller_id:
        return
    achievements = list(
        ChallengeAchievement.objects.select_for_update()
        .select_related('challenge')
        .filter(
            organization=sale.organization,
            reseller=sale.reseller,
        )
    )
    if not achievements:
        return

    ref_dt = timezone.localtime(sale.completed_at or sale.created_at)
    ref_date = ref_dt.date()

    for ach in achievements:
        ch = ach.challenge
        expected_key = _period_key_for_challenge(ch, ref_date, sale=sale)
        if ach.period_key != expected_key:
            continue
        matching_sales = _qualifying_completed_sales_for_period(
            challenge=ch,
            reseller=sale.reseller,
            ref_date=ref_date,
            sale=sale,
        )
        new_qty = sum(int(s.quantity or 0) for s in matching_sales)
        desired_bonus = _compute_challenge_bonus(ch, matching_sales) if new_qty >= ch.target_quantity else 0
        diff = desired_bonus - int(ach.bonus_points_awarded or 0)
        if diff < 0:
            PointTransaction.objects.create(
                organization=sale.organization,
                reseller=sale.reseller,
                sale=sale,
                kind=PointTransaction.Kind.ADJUSTMENT,
                label=f'Challenge "{ch.name}" adjusted after return of {sale.code}',
                points=diff,
                created_by=user,
            )
            ach.bonus_points_awarded = desired_bonus
        ach.progress_quantity = new_qty
        if new_qty < ch.target_quantity:
            ach.delete()
        else:
            ach.save(update_fields=['progress_quantity', 'bonus_points_awarded', 'updated_at'])


def _reward_summary(challenge: SalesChallenge) -> str:
    parts = []
    if challenge.reward_type == SalesChallenge.RewardType.MULTIPLIER and Decimal(challenge.points_multiplier or 1) > Decimal('1.00'):
        mult_txt = f'{Decimal(challenge.points_multiplier):.2f}'.rstrip('0').rstrip('.')
        parts.append(f'{mult_txt}x points')
    if challenge.bonus_points > 0:
        parts.append(f'+{challenge.bonus_points} pts')
    if (challenge.prize_note or '').strip():
        parts.append(challenge.prize_note.strip())
    return ' · '.join(parts) or 'Bonus reward'


def build_challenge_progress_for_reseller(*, challenge: SalesChallenge, reseller, local_now: datetime | None = None) -> dict:
    now_dt = timezone.localtime(local_now) if local_now is not None else timezone.localtime()
    today = now_dt.date()
    period_key = _period_key_for_challenge(challenge, today)

    if challenge.timeframe == SalesChallenge.Timeframe.SINGLE_ORDER:
        all_sales = _qualifying_completed_sales_for_period(challenge=challenge, reseller=reseller, ref_date=today)
        by_order: dict[str, int] = {}
        for s in all_sales:
            okey = f'order:{s.order_id}' if s.order_id else f'sale:{s.id}'
            by_order[okey] = by_order.get(okey, 0) + int(s.quantity or 0)
        best_qty = max(by_order.values(), default=0)
        ach_list = list(
            ChallengeAchievement.objects.filter(challenge=challenge, reseller=reseller).order_by('-unlocked_at')
        )
        latest = ach_list[0] if ach_list else None
        achieved = len(ach_list) > 0
        current_val = max(best_qty, latest.progress_quantity if latest else 0)
        target = challenge.target_quantity
        pct = min(100, round((current_val / target) * 100)) if target > 0 else 100
        return {
            'period_key': latest.period_key if latest else 'single-order',
            'current_value': current_val,
            'target_value': target,
            'percent': pct,
            'remaining': max(0, target - current_val),
            'achieved': achieved,
            'completions_count': len(ach_list),
            'bonus_points_awarded': sum(int(a.bonus_points_awarded or 0) for a in ach_list),
            'achievement_id': str(latest.id) if latest else None,
            'prize_status': latest.prize_status if latest else ChallengeAchievement.PrizeStatus.NONE,
            'reward_summary': _reward_summary(challenge),
        }

    matching_sales = _qualifying_completed_sales_for_period(challenge=challenge, reseller=reseller, ref_date=today)
    current_val = sum(int(s.quantity or 0) for s in matching_sales)
    ach = ChallengeAchievement.objects.filter(challenge=challenge, reseller=reseller, period_key=period_key).first()
    target = challenge.target_quantity
    pct = min(100, round((current_val / target) * 100)) if target > 0 else 100
    return {
        'period_key': period_key,
        'current_value': current_val,
        'target_value': target,
        'percent': pct,
        'remaining': max(0, target - current_val),
        'achieved': ach is not None or current_val >= target,
        'completions_count': 1 if ach is not None else 0,
        'bonus_points_awarded': int(ach.bonus_points_awarded) if ach else 0,
        'achievement_id': str(ach.id) if ach else None,
        'prize_status': ach.prize_status if ach else ChallengeAchievement.PrizeStatus.NONE,
        'reward_summary': _reward_summary(challenge),
    }


def build_challenge_leaderboard(*, challenge: SalesChallenge, local_now: datetime | None = None) -> list[dict]:
    resellers = list(
        User.objects.filter(
            organization=challenge.organization,
            role=User.Role.RESELLER,
            is_active=True,
        ).order_by('full_name')
    )
    rows = []
    for r in resellers:
        prog = build_challenge_progress_for_reseller(challenge=challenge, reseller=r, local_now=local_now)
        if prog['current_value'] > 0 or prog['achieved'] or prog['achievement_id']:
            rows.append({
                'reseller_id': str(r.id),
                'reseller_name': r.full_name,
                **prog,
            })
    rows.sort(key=lambda x: (-x['percent'], -x['current_value'], x['reseller_name']))
    return rows


@transaction.atomic
def fulfill_challenge_prize(*, achievement: ChallengeAchievement, user) -> ChallengeAchievement:
    ach = ChallengeAchievement.objects.select_for_update().select_related('challenge', 'reseller').get(id=achievement.id)
    if ach.prize_status == ChallengeAchievement.PrizeStatus.NONE:
        raise DomainError('This achievement does not include a physical or custom prize.')
    if ach.prize_status == ChallengeAchievement.PrizeStatus.FULFILLED:
        raise ConflictError('This challenge prize has already been marked fulfilled.')
    ach.prize_status = ChallengeAchievement.PrizeStatus.FULFILLED
    ach.fulfilled_at = timezone.now()
    ach.fulfilled_by = user
    ach.save(update_fields=['prize_status', 'fulfilled_at', 'fulfilled_by', 'updated_at'])
    log_audit(
        organization=ach.organization,
        user=user,
        action='challenge.prize_fulfilled',
        entity_type='ChallengeAchievement',
        entity_id=str(ach.id),
        after_data={'prize_status': ach.prize_status, 'prize_note': ach.prize_note_snapshot},
    )
    emit_notification(
        organization=ach.organization,
        audience=Notification.Audience.RESELLER,
        reseller=ach.reseller,
        title=f'Challenge prize fulfilled: {ach.challenge.name}',
        body=f'Your prize ({ach.prize_note_snapshot or "Custom prize"}) has been handed over.',
        kind=Notification.Kind.SUCCESS,
    )
    return ach
