import logging
from decimal import Decimal
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.audit.services import log_audit
from apps.common.exceptions import ConflictError, DomainError
from apps.inventory.models import Product, ProductImage
from apps.inventory.serializers import primary_product_image_obj
from apps.notifications.models import Notification
from apps.notifications.services import emit_notification
from apps.orders.services import _fmt_caption_etb
from apps.organizations.models import OrganizationSettings
from apps.promotions.services import resolve_active_customer_promo_for_product
from .models import ScheduledTelegramPost, TelegramDiscoveredChat
from .telegram import (
    format_telegram_api_error,
    normalize_telegram_target_candidates,
    send_telegram_photo_detailed,
)

logger = logging.getLogger(__name__)


def normalize_telegram_target(raw: str) -> str:
    candidates, err = normalize_telegram_target_candidates(raw)
    if err:
        raise DomainError(err)
    if not candidates:
        return ''
    return candidates[0]


def format_default_product_post_caption(product: Product) -> str:
    """Format a customer-ready Telegram post caption (uses active promo or selling price only)."""
    promo = resolve_active_customer_promo_for_product(product=product)
    if promo:
        disc_price = Decimal(promo['discounted_price'])
        orig_price = Decimal(promo['original_price'])
        savings = Decimal(promo['savings_amount'])
        if promo.get('is_happy_hour') and promo.get('daily_start_time') and promo.get('daily_end_time'):
            window = f" ({promo['daily_start_time']}–{promo['daily_end_time']})"
            price_line = f"🔥 Happy Hour{window}: {_fmt_caption_etb(disc_price)}"
        else:
            price_line = f"🏷️ Promo Price: {_fmt_caption_etb(disc_price)}"
        if orig_price > disc_price and savings > Decimal('0.00'):
            price_line += f" (was {_fmt_caption_etb(orig_price)} · Save {_fmt_caption_etb(savings)})"
    else:
        price_line = f'💰 Price: {_fmt_caption_etb(product.effective_selling_price)}'

    lines = [
        f'🛍️ {product.name} ({product.code})',
        price_line,
    ]
    if (product.description or '').strip():
        lines.append(product.description.strip()[:400])
    if product.status == Product.Status.ACTIVE:
        if product.stock_mode == Product.StockMode.EXACT:
            qty = sum(bs.available_quantity for bs in product.branch_stocks.all())
            lines.append(f'✅ Available ({qty} in stock)' if qty > 0 else '❌ Currently Sold Out')
        else:
            lines.append('✅ Currently Available')
    else:
        lines.append('❌ Currently Sold Out')
    return '\n'.join(lines)


def _resolve_discovered_chat_id(*, organization, target: str) -> str:
    clean = (target or '').strip()
    if not clean:
        return ''
    qs = TelegramDiscoveredChat.objects.filter(organization=organization)
    if clean.startswith('@'):
        match = qs.filter(username__iexact=clean.lstrip('@')).first()
        if match:
            return match.chat_id
    match = qs.filter(chat_id=clean).first()
    if match:
        return match.chat_id
    if clean.isdigit() and len(clean) >= 6:
        match_neg = qs.filter(chat_id=f'-100{clean}').first()
        if match_neg:
            return match_neg.chat_id
    return clean


def resolve_post_target_chat_id(*, organization, user, destination: str, explicit_target: str = '') -> str:
    if destination == ScheduledTelegramPost.Destination.CHANNEL:
        raw_val = (explicit_target or '').strip()
        if raw_val:
            clean = normalize_telegram_target(raw_val)
            return _resolve_discovered_chat_id(organization=organization, target=clean)
        org_settings = OrganizationSettings.objects.filter(organization=organization).first()
        fallback_raw = (org_settings.telegram_posting_channel_id if org_settings else '').strip()
        if not fallback_raw:
            raise DomainError('Enter a Telegram @channel / chat ID, click Detect Chats, or save a default posting channel in Settings.')
        clean = normalize_telegram_target(fallback_raw)
        return _resolve_discovered_chat_id(organization=organization, target=clean)

    if destination == ScheduledTelegramPost.Destination.OWNER_GROUP:
        explicit = (explicit_target or '').strip()
        if explicit:
            clean = normalize_telegram_target(explicit)
            return _resolve_discovered_chat_id(organization=organization, target=clean)
        org_settings = OrganizationSettings.objects.filter(organization=organization).first()
        group_id = (
            (org_settings.telegram_owner_group_id if org_settings else '')
            or getattr(settings, 'TELEGRAM_OWNER_GROUP_ID', '')
        ).strip()
        if not group_id:
            discovered_grp = (
                TelegramDiscoveredChat.objects.filter(organization=organization, chat_type__in=['group', 'supergroup'])
                .order_by('-last_seen_at')
                .first()
            )
            if discovered_grp:
                return discovered_grp.chat_id
            raise DomainError('Owner Telegram group chat ID is not configured in Settings (click Detect Chats after adding the bot).')
        return group_id

    if destination == ScheduledTelegramPost.Destination.MY_TELEGRAM:
        if user is None:
            raise DomainError('A linked user is required for My Telegram delivery.')
        ident = getattr(user, 'telegram_identity', None)
        if not ident:
            bot_username = (getattr(settings, 'TELEGRAM_BOT_USERNAME', '') or '').lstrip('@')
            bot_hint = f'@{bot_username}' if bot_username else 'your shop Telegram bot'
            raise DomainError(
                f'Your account is not linked to Telegram yet. Open {bot_hint}, launch the Mini App once, or tap /start.'
            )
        return str(ident.chat_id or ident.telegram_user_id)

    raise DomainError('Invalid Telegram post destination.')


def _resolve_post_image(product: Product, image: ProductImage | None) -> ProductImage | None:
    if image is not None:
        if image.product_id != product.id:
            raise DomainError('Selected photo does not belong to this product.')
        return image
    return primary_product_image_obj(product)


def dispatch_scheduled_post_by_id(post_id, *, allow_failed: bool = False) -> ScheduledTelegramPost | None:
    """Atomically claim a due/immediate post, call Telegram sendPhoto outside locks, and persist result."""
    allowed = [ScheduledTelegramPost.Status.PENDING]
    if allow_failed:
        allowed.append(ScheduledTelegramPost.Status.FAILED)

    with transaction.atomic():
        post = (
            ScheduledTelegramPost.objects.select_for_update()
            .select_related('product', 'image', 'created_by', 'organization')
            .filter(id=post_id)
            .first()
        )
        if post is None:
            return None
        if post.status not in allowed:
            return post

        if post.product.status == Product.Status.ARCHIVED:
            post.status = ScheduledTelegramPost.Status.CANCELLED
            post.cancelled_at = timezone.now()
            post.error_message = 'Product was archived before scheduled post time.'
            post.save(update_fields=['status', 'cancelled_at', 'error_message', 'updated_at'])
            return post

        post.status = ScheduledTelegramPost.Status.PROCESSING
        post.attempts += 1
        post.error_message = ''
        post.save(update_fields=['status', 'attempts', 'error_message', 'updated_at'])

    # Execute external network request outside database transaction
    error_text = ''
    send_res = {'ok': False, 'message_id': None, 'error': ''}
    resolved_target = post.target_chat_id
    product = Product.objects.prefetch_related('images', 'branch_stocks').get(id=post.product_id)

    try:
        resolved_target = resolve_post_target_chat_id(
            organization=post.organization,
            user=post.created_by,
            destination=post.destination,
            explicit_target=post.target_chat_id,
        )
        img = _resolve_post_image(product, post.image)
        if img is None or (not img.url and not img.storage_key):
            raise DomainError('Product does not have a photo uploaded yet.')
        caption = (post.caption or '').strip() or format_default_product_post_caption(product)
        send_res = send_telegram_photo_detailed(
            chat_id=resolved_target,
            photo_url=img.url,
            storage_key=img.storage_key,
            mime_type=img.mime_type,
            caption=caption,
        )
        if not send_res.get('ok') and str(resolved_target).isdigit() and len(str(resolved_target)) >= 6:
            retry_target = f'-100{resolved_target}'
            retry_res = send_telegram_photo_detailed(
                chat_id=retry_target,
                photo_url=img.url,
                storage_key=img.storage_key,
                mime_type=img.mime_type,
                caption=caption,
            )
            if retry_res.get('ok'):
                resolved_target = retry_target
                send_res = retry_res
        if not send_res.get('ok'):
            bot_username = getattr(settings, 'TELEGRAM_BOT_USERNAME', '')
            error_text = format_telegram_api_error(
                send_res.get('error') or 'Failed to deliver photo to Telegram.',
                target=str(resolved_target),
                bot_username=bot_username,
            )
    except DomainError as exc:
        error_text = str(exc)
    except Exception as exc:
        logger.warning('Unexpected error dispatching scheduled Telegram post %s: %s', post.id, exc)
        error_text = str(exc) or 'Unexpected error posting to Telegram.'

    with transaction.atomic():
        locked = ScheduledTelegramPost.objects.select_for_update().get(id=post.id)
        if send_res.get('ok') and not error_text:
            locked.status = ScheduledTelegramPost.Status.SENT
            locked.sent_at = timezone.now()
            locked.telegram_message_id = send_res.get('message_id')
            locked.target_chat_id = str(resolved_target)
            locked.error_message = ''
            locked.save(
                update_fields=['status', 'sent_at', 'telegram_message_id', 'target_chat_id', 'error_message', 'updated_at']
            )
            log_audit(
                organization=locked.organization,
                user=locked.created_by,
                action='telegram.scheduled_post_sent',
                entity_type='ScheduledTelegramPost',
                entity_id=str(locked.id),
                after_data={
                    'product_id': str(locked.product_id),
                    'destination': locked.destination,
                    'target_chat_id': locked.target_chat_id,
                    'message_id': locked.telegram_message_id,
                },
            )
            if locked.mode == ScheduledTelegramPost.Mode.SCHEDULED:
                emit_notification(
                    organization=locked.organization,
                    audience=Notification.Audience.OWNER,
                    title='Scheduled Telegram post published',
                    body=f'{product.name} ({product.code}) was posted to {locked.target_chat_id or locked.destination}.',
                    kind=Notification.Kind.SUCCESS,
                )
        else:
            locked.status = ScheduledTelegramPost.Status.FAILED
            locked.target_chat_id = str(resolved_target or locked.target_chat_id)
            locked.error_message = error_text[:500]
            locked.save(update_fields=['status', 'target_chat_id', 'error_message', 'updated_at'])
            log_audit(
                organization=locked.organization,
                user=locked.created_by,
                action='telegram.scheduled_post_failed',
                entity_type='ScheduledTelegramPost',
                entity_id=str(locked.id),
                after_data={
                    'product_id': str(locked.product_id),
                    'destination': locked.destination,
                    'error': locked.error_message,
                },
            )
        return locked


def process_due_scheduled_posts(*, organization=None, limit: int = 20) -> list[ScheduledTelegramPost]:
    """Process any pending scheduled Telegram posts whose scheduled_for timestamp has arrived."""
    now = timezone.now()
    qs = ScheduledTelegramPost.objects.filter(
        status=ScheduledTelegramPost.Status.PENDING,
        scheduled_for__lte=now,
    )
    if organization is not None:
        qs = qs.filter(organization=organization)
    due_ids = list(qs.order_by('scheduled_for').values_list('id', flat=True)[:limit])
    results: list[ScheduledTelegramPost] = []
    for pid in due_ids:
        res = dispatch_scheduled_post_by_id(pid, allow_failed=False)
        if res is not None:
            results.append(res)
    return results


def create_scheduled_telegram_post(
    *,
    organization,
    user,
    product: Product,
    image: ProductImage | None = None,
    destination: str = ScheduledTelegramPost.Destination.CHANNEL,
    target_chat_id: str = '',
    caption: str = '',
    mode: str = ScheduledTelegramPost.Mode.NOW,
    scheduled_for=None,
) -> ScheduledTelegramPost:
    if product.organization_id != organization.id:
        raise DomainError('Product does not belong to your organization.')
    if product.status == Product.Status.ARCHIVED:
        raise DomainError('Archived products cannot be posted to Telegram.')

    product = Product.objects.prefetch_related('images', 'branch_stocks').get(id=product.id)
    chosen_image = _resolve_post_image(product, image)
    if chosen_image is None or (not chosen_image.url and not chosen_image.storage_key):
        raise DomainError('Add at least one product photo before posting or scheduling to Telegram.')

    resolved_target = resolve_post_target_chat_id(
        organization=organization,
        user=user,
        destination=destination,
        explicit_target=target_chat_id,
    )
    final_caption = (caption or '').strip() or format_default_product_post_caption(product)

    now = timezone.now()
    if mode == ScheduledTelegramPost.Mode.SCHEDULED:
        if scheduled_for is None:
            raise DomainError('Select a date and time for a scheduled Telegram post.')
        if scheduled_for <= now:
            raise DomainError('Scheduled date and time must be in the future.')
        sched_ts = scheduled_for
    else:
        sched_ts = now

    post = ScheduledTelegramPost.objects.create(
        organization=organization,
        product=product,
        image=chosen_image,
        created_by=user,
        updated_by=user,
        destination=destination,
        target_chat_id=str(resolved_target),
        caption=final_caption,
        mode=mode,
        scheduled_for=sched_ts,
        status=ScheduledTelegramPost.Status.PENDING,
    )

    log_audit(
        organization=organization,
        user=user,
        action='telegram.post_queued' if mode == ScheduledTelegramPost.Mode.SCHEDULED else 'telegram.post_triggered',
        entity_type='ScheduledTelegramPost',
        entity_id=str(post.id),
        after_data={
            'product_id': str(product.id),
            'destination': destination,
            'target_chat_id': str(resolved_target),
            'mode': mode,
            'scheduled_for': sched_ts.isoformat(),
        },
    )

    if mode == ScheduledTelegramPost.Mode.NOW:
        dispatched = dispatch_scheduled_post_by_id(post.id, allow_failed=False)
        return dispatched or post
    return post


def update_scheduled_telegram_post(
    *,
    post: ScheduledTelegramPost,
    user,
    data: dict,
) -> ScheduledTelegramPost:
    with transaction.atomic():
        locked = ScheduledTelegramPost.objects.select_for_update().select_related('product', 'organization').get(id=post.id)
        if locked.status not in (ScheduledTelegramPost.Status.PENDING, ScheduledTelegramPost.Status.FAILED):
            raise ConflictError(f'Only pending or failed posts can be edited (status is "{locked.status}").')

        next_destination = data.get('destination', locked.destination)
        next_target = data.get('target_chat_id', locked.target_chat_id)
        if 'destination' in data or 'target_chat_id' in data:
            next_target = resolve_post_target_chat_id(
                organization=locked.organization,
                user=user,
                destination=next_destination,
                explicit_target=next_target,
            )

        if 'image' in data:
            locked.image = _resolve_post_image(locked.product, data['image'])
        if 'caption' in data:
            locked.caption = (data['caption'] or '').strip()
        if 'scheduled_for' in data and data['scheduled_for'] is not None:
            if data['scheduled_for'] <= timezone.now():
                raise DomainError('Scheduled date and time must be in the future.')
            locked.scheduled_for = data['scheduled_for']
            locked.mode = ScheduledTelegramPost.Mode.SCHEDULED

        locked.destination = next_destination
        locked.target_chat_id = str(next_target)
        locked.status = ScheduledTelegramPost.Status.PENDING
        locked.error_message = ''
        locked.updated_by = user
        locked.save(
            update_fields=[
                'image',
                'caption',
                'scheduled_for',
                'mode',
                'destination',
                'target_chat_id',
                'status',
                'error_message',
                'updated_by',
                'updated_at',
            ]
        )

    if data.get('mode') == ScheduledTelegramPost.Mode.NOW:
        dispatched = dispatch_scheduled_post_by_id(locked.id, allow_failed=True)
        return dispatched or locked
    return locked


def cancel_scheduled_telegram_post(*, post: ScheduledTelegramPost, user) -> ScheduledTelegramPost:
    with transaction.atomic():
        locked = ScheduledTelegramPost.objects.select_for_update().get(id=post.id)
        if locked.status == ScheduledTelegramPost.Status.SENT:
            raise ConflictError('Sent Telegram posts cannot be cancelled.')
        if locked.status == ScheduledTelegramPost.Status.PROCESSING:
            raise ConflictError('This post is currently being sent to Telegram.')
        if locked.status == ScheduledTelegramPost.Status.CANCELLED:
            return locked

        locked.status = ScheduledTelegramPost.Status.CANCELLED
        locked.cancelled_at = timezone.now()
        locked.updated_by = user
        locked.save(update_fields=['status', 'cancelled_at', 'updated_by', 'updated_at'])

    log_audit(
        organization=locked.organization,
        user=user,
        action='telegram.scheduled_post_cancelled',
        entity_type='ScheduledTelegramPost',
        entity_id=str(locked.id),
        after_data={'product_id': str(locked.product_id), 'status': locked.status},
    )
    return locked
