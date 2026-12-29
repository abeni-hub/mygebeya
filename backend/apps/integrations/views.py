import hmac
from django.conf import settings
from django.core.cache import cache
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import User
from apps.accounts.serializers import UserSerializer
from apps.audit.services import log_audit
from apps.common.exceptions import ConflictError, DomainError
from apps.common.permissions import HasOrganization, IsBranchStaffOrAbove, IsOwner
from apps.inventory.models import Product, ProductImage
from apps.inventory.serializers import primary_product_image_obj
from apps.orders.models import Order
from apps.orders.serializers import OrderSerializer
from apps.orders.services import _fmt_caption_etb
from apps.organizations.models import OrganizationSettings
from apps.sales.models import Sale
from apps.sales.serializers import SaleSerializer
from .models import ScheduledTelegramPost, TelegramDiscoveredChat, TelegramIdentity, TelegramWebhookEvent
from .posting import (
    cancel_scheduled_telegram_post,
    create_scheduled_telegram_post,
    dispatch_scheduled_post_by_id,
    normalize_telegram_target,
    process_due_scheduled_posts,
    update_scheduled_telegram_post,
)
from .serializers import (
    ScheduledTelegramPostCreateSerializer,
    ScheduledTelegramPostSerializer,
    ScheduledTelegramPostUpdateSerializer,
)
from .telegram import (
    build_bot_command_response,
    format_telegram_api_error,
    inspect_telegram_chat_permissions,
    list_discovered_chats_for_org,
    looks_like_phone_number,
    normalize_telegram_target_candidates,
    record_discovered_chat_from_update,
    send_telegram_message,
    send_telegram_message_detailed,
    send_telegram_photo_detailed,
    sync_telegram_chats_for_org,
    verify_telegram_webapp_init_data,
)


class TelegramAuthView(APIView):
    """Authenticate an existing linked user via verified Telegram WebApp initData."""

    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'auth'

    def post(self, request):
        init_data = request.data.get('init_data', '')
        tg_user = verify_telegram_webapp_init_data(
            init_data=init_data,
            bot_token=settings.TELEGRAM_BOT_TOKEN,
            max_age_seconds=settings.TELEGRAM_AUTH_MAX_AGE,
        )
        tg_id = int(tg_user['id'])
        identity = TelegramIdentity.objects.select_related('user', 'user__reseller_profile').filter(
            telegram_user_id=tg_id
        ).first()

        if not identity:
            return Response(
                {
                    'detail': 'This Telegram account is not linked to an approved platform account.',
                    'code': 'telegram_not_linked',
                    'telegram_user': {
                        'id': tg_id,
                        'username': tg_user.get('username', ''),
                        'first_name': tg_user.get('first_name', ''),
                    },
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        user = identity.user
        if not user.is_active:
            return Response(
                {
                    'detail': 'Your account is pending approval or has been deactivated.',
                    'code': 'account_inactive',
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        identity.username = tg_user.get('username', identity.username)
        identity.first_name = tg_user.get('first_name', identity.first_name)
        identity.last_authenticated_at = timezone.now()
        update_fields = ['username', 'first_name', 'last_authenticated_at', 'updated_at']
        started_chat_id = cache.get(f'tg_private_started:{tg_id}')
        if started_chat_id and identity.chat_id != int(started_chat_id):
            identity.chat_id = int(started_chat_id)
            update_fields.append('chat_id')
        identity.save(update_fields=update_fields)
        if identity.username and user.telegram_username != identity.username:
            user.telegram_username = identity.username
            user.save(update_fields=['telegram_username'])

        refresh = RefreshToken.for_user(user)
        return Response(
            {
                'access': str(refresh.access_token),
                'refresh': str(refresh),
                'user': UserSerializer(user).data,
                'start_param': tg_user.get('_start_param', ''),
            },
            status=status.HTTP_200_OK,
        )


class TelegramLinkView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        init_data = request.data.get('init_data', '')
        tg_user = verify_telegram_webapp_init_data(
            init_data=init_data,
            bot_token=settings.TELEGRAM_BOT_TOKEN,
            max_age_seconds=settings.TELEGRAM_AUTH_MAX_AGE,
        )
        tg_id = int(tg_user['id'])
        existing = TelegramIdentity.objects.filter(telegram_user_id=tg_id).exclude(user=request.user).first()
        if existing:
            raise ConflictError('This Telegram account is already linked to another user.')

        started_chat_id = cache.get(f'tg_private_started:{tg_id}')
        defaults = {
            'telegram_user_id': tg_id,
            'username': tg_user.get('username', ''),
            'first_name': tg_user.get('first_name', ''),
            'notifications_enabled': bool(request.data.get('notifications_enabled', False)),
        }
        if started_chat_id:
            defaults['chat_id'] = int(started_chat_id)
        identity, _ = TelegramIdentity.objects.update_or_create(
            user=request.user,
            defaults=defaults,
        )
        if identity.username and request.user.telegram_username != identity.username:
            request.user.telegram_username = identity.username
            request.user.save(update_fields=['telegram_username'])
        return Response({
            'telegram_user_id': identity.telegram_user_id,
            'username': identity.username,
            'notifications_enabled': identity.notifications_enabled,
            'linked_at': identity.linked_at,
        }, status=status.HTTP_200_OK)


class TelegramUnlinkView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        deleted, _ = TelegramIdentity.objects.filter(user=request.user).delete()
        if not deleted:
            return Response({'detail': 'No Telegram account linked.'}, status=status.HTTP_404_NOT_FOUND)
        return Response({'detail': 'Telegram account unlinked.'}, status=status.HTTP_200_OK)


class TelegramNotificationPrefView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request):
        identity = (
            TelegramIdentity.objects.filter(user=request.user).first()
            or TelegramIdentity.objects.filter(
                user__organization=request.user.organization,
                user__role=User.Role.OWNER,
                user__is_active=True,
            ).first()
        )
        if not identity:
            return Response({'detail': 'No Telegram account linked.'}, status=status.HTTP_404_NOT_FOUND)
        identity.notifications_enabled = bool(request.data.get('notifications_enabled', False))
        identity.save(update_fields=['notifications_enabled', 'updated_at'])
        return Response({'notifications_enabled': identity.notifications_enabled})


class TelegramWebhookView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        expected_secret = getattr(settings, 'TELEGRAM_WEBHOOK_SECRET', '')
        provided_secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token', '')
        if not expected_secret or not hmac.compare_digest(expected_secret, provided_secret):
            return Response({'detail': 'Invalid webhook secret.'}, status=status.HTTP_403_FORBIDDEN)

        update = request.data or {}
        update_id = update.get('update_id')
        if update_id is None:
            return Response({'detail': 'Missing update_id.'}, status=status.HTTP_400_BAD_REQUEST)

        # Prevent duplicate update processing
        ev_type = (
            'my_chat_member' if 'my_chat_member' in update
            else 'channel_post' if 'channel_post' in update or 'edited_channel_post' in update
            else 'message' if 'message' in update
            else 'other'
        )
        _, created = TelegramWebhookEvent.objects.get_or_create(
            update_id=int(update_id),
            defaults={'event_type': ev_type},
        )
        if not created:
            return Response({'ok': True, 'duplicate': True}, status=status.HTTP_200_OK)

        # Auto-discover channels and groups when bot is added or posts in a channel
        if 'my_chat_member' in update:
            mcm = update['my_chat_member'] or {}
            record_discovered_chat_from_update(
                chat=mcm.get('chat') or {},
                bot_member=mcm.get('new_chat_member') or {},
                from_user=mcm.get('from') or {},
            )
            return Response({'ok': True, 'discovered_chat': True}, status=status.HTTP_200_OK)

        channel_post = update.get('channel_post') or update.get('edited_channel_post')
        if channel_post:
            record_discovered_chat_from_update(chat=channel_post.get('chat') or {})
            return Response({'ok': True, 'discovered_channel_post': True}, status=status.HTTP_200_OK)

        message = update.get('message')
        if not message:
            return Response({'ok': True}, status=status.HTTP_200_OK)

        chat = message.get('chat', {})
        chat_type = chat.get('type', 'private')
        chat_id = chat.get('id')
        from_user = message.get('from', {})
        tg_user_id = from_user.get('id')
        text = message.get('text', '')

        # In group chats record discovered group and respond to /chatid without leaking org data
        if chat_type != 'private':
            record_discovered_chat_from_update(chat=chat, from_user=from_user)
            if chat_id and (text or '').strip().split()[0].split('@')[0].lower() == '/chatid':
                send_telegram_message(
                    chat_id=chat_id,
                    text=f'Group Chat ID: <code>{chat_id}</code>\nCopy this ID into Settings → Telegram Weekly Reports.',
                )
            return Response({'ok': True, 'ignored_group': True}, status=status.HTTP_200_OK)
        if not tg_user_id or not chat_id:
            return Response({'ok': True}, status=status.HTTP_200_OK)

        cache.set(f'tg_private_started:{tg_user_id}', int(chat_id), timeout=60 * 60 * 24 * 30)
        uname = (from_user.get('username') or '').strip().lstrip('@').lower()
        if uname:
            cache.set(f'tg_private_started_username:{uname}', int(chat_id), timeout=60 * 60 * 24 * 30)
        identity = TelegramIdentity.objects.select_related('user').filter(telegram_user_id=tg_user_id).first()
        if identity and identity.chat_id != chat_id:
            identity.chat_id = chat_id
            identity.save(update_fields=['chat_id', 'updated_at'])

        reply = build_bot_command_response(
            command_text=text,
            telegram_user_id=tg_user_id,
            linked_identity=identity,
        )
        send_telegram_message(chat_id=chat_id, text=reply['text'], reply_markup=reply.get('reply_markup'))
        return Response({'ok': True, 'reply': reply}, status=status.HTTP_200_OK)


def get_telegram_delivery_status_for_org(organization) -> dict:
    bot_token = getattr(settings, 'TELEGRAM_BOT_TOKEN', '')
    bot_username = getattr(settings, 'TELEGRAM_BOT_USERNAME', '')
    org_settings = OrganizationSettings.objects.filter(organization=organization).first()
    group_id = ((org_settings.telegram_owner_group_id if org_settings else '') or getattr(settings, 'TELEGRAM_OWNER_GROUP_ID', '')).strip()
    group_title = (org_settings.telegram_owner_group_title if org_settings else '').strip()
    channel_id = (org_settings.telegram_posting_channel_id if org_settings else '').strip()
    channel_title = (org_settings.telegram_posting_channel_title if org_settings else '').strip()
    owner_username = ((org_settings.telegram_owner_username if org_settings else '') or 'Aben14i').strip().lstrip('@')

    owner_users = list(
        User.objects.filter(organization=organization, role=User.Role.OWNER, is_active=True)
        .select_related('telegram_identity')
        .order_by('-id')
    )
    if organization.owner_id:
        owner_users.sort(key=lambda u: 0 if u.id == organization.owner_id else 1)

    owner_identity = None
    for ow in owner_users:
        ident = getattr(ow, 'telegram_identity', None)
        if ident:
            owner_identity = ident
            break

    owner_linked = owner_identity is not None
    owner_private_ready = bool(owner_identity and owner_identity.chat_id)
    bot_handle = f'@{bot_username.lstrip("@")}' if bot_username else 'your shop Telegram bot'
    owner_instruction = ''
    if not bot_token:
        owner_instruction = 'Telegram bot token is not configured on the backend server.'
    elif not owner_linked:
        owner_instruction = f'Owner must open {bot_handle}, launch the Mini App once while signed in to link their Telegram account, and send /start in private chat.'
    elif not owner_private_ready:
        owner_instruction = f'Owner must open {bot_handle} in a private chat and tap /start once so the bot can deliver private commission reports.'

    return {
        'bot_configured': bool(bot_token),
        'bot_username': bot_username,
        'owner_username': owner_username,
        'group_configured': bool(group_id),
        'group_title': group_title,
        'channel_configured': bool(channel_id),
        'channel_id': channel_id,
        'channel_title': channel_title,
        'owner_linked': owner_linked,
        'owner_private_ready': owner_private_ready,
        'owner_instruction': owner_instruction,
        'discovered_chats': list_discovered_chats_for_org(organization=organization),
    }


class TelegramDeliveryStatusView(APIView):
    permission_classes = [HasOrganization]

    def get(self, request):
        data = get_telegram_delivery_status_for_org(request.user.organization)
        return Response(data)


class TelegramDetectChatsView(APIView):
    """Detect Telegram channels and groups automatically or verify & save a pasted @handle / chat ID."""

    permission_classes = [IsBranchStaffOrAbove]

    def get(self, request):
        chats, _ = sync_telegram_chats_for_org(organization=request.user.organization)
        return Response(
            {
                'discovered_chats': chats,
                'delivery_status': get_telegram_delivery_status_for_org(request.user.organization),
            },
            status=status.HTTP_200_OK,
        )

    def post(self, request):
        chat_input = str(request.data.get('chat_input') or '').strip()
        save_as_default = bool(request.data.get('save_as_default', False)) and request.user.role == User.Role.OWNER
        chats, verification = sync_telegram_chats_for_org(
            organization=request.user.organization,
            explicit_chat_input=chat_input,
            save_as_default=save_as_default,
        )
        return Response(
            {
                'discovered_chats': chats,
                'verification': verification,
                'delivery_status': get_telegram_delivery_status_for_org(request.user.organization),
            },
            status=status.HTTP_200_OK,
        )


class TelegramVerifyGroupView(APIView):
    permission_classes = [IsOwner]

    def post(self, request):
        org = request.user.organization
        org_settings, _ = OrganizationSettings.objects.get_or_create(
            organization=org,
            defaults={'shop_name': org.name, 'phone': org.phone, 'currency': org.currency},
        )
        raw_id = request.data.get('chat_id')
        target_kind = (request.data.get('target') or 'group').strip().lower()
        if target_kind == 'channel':
            target_id = (
                normalize_telegram_target(str(raw_id))
                if raw_id is not None and str(raw_id).strip()
                else normalize_telegram_target(org_settings.telegram_posting_channel_id)
            )
        else:
            target_id = (
                normalize_telegram_target(str(raw_id))
                if raw_id is not None and str(raw_id).strip()
                else (org_settings.telegram_owner_group_id or getattr(settings, 'TELEGRAM_OWNER_GROUP_ID', '')).strip()
            )
        result = inspect_telegram_chat_permissions(chat_id=target_id)
        if result.get('chat_id') and result.get('chat_title'):
            ctype = (result.get('chat_type') or target_kind or 'channel').lower()
            if ctype in ('channel', 'supergroup', 'group'):
                TelegramDiscoveredChat.objects.update_or_create(
                    chat_id=str(result['chat_id']),
                    defaults={
                        'organization': org,
                        'chat_type': ctype,
                        'title': str(result.get('chat_title') or '')[:255],
                        'username': str(result.get('username') or '').lstrip('@')[:128],
                        'bot_status': str(result.get('member_status') or 'administrator')[:32],
                        'can_post_messages': bool(result.get('can_send_messages')),
                    },
                )
        if result.get('ok') and result.get('chat_title') and not raw_id:
            if target_kind == 'channel':
                if org_settings.telegram_posting_channel_title != result['chat_title']:
                    org_settings.telegram_posting_channel_title = result['chat_title']
                    org_settings.save(update_fields=['telegram_posting_channel_title', 'updated_at'])
            elif org_settings.telegram_owner_group_title != result['chat_title']:
                org_settings.telegram_owner_group_title = result['chat_title']
                org_settings.save(update_fields=['telegram_owner_group_title', 'updated_at'])
        return Response(result, status=status.HTTP_200_OK)


class TelegramVerifyPrivateView(APIView):
    permission_classes = [IsOwner]

    def post(self, request):
        bot_token = getattr(settings, 'TELEGRAM_BOT_TOKEN', '')
        bot_username = (getattr(settings, 'TELEGRAM_BOT_USERNAME', '') or '').lstrip('@')
        bot_hint = f'@{bot_username}' if bot_username else 'your shop Telegram bot'

        identity = (
            TelegramIdentity.objects.filter(user=request.user).first()
            or TelegramIdentity.objects.filter(
                user__organization=request.user.organization,
                user__role=User.Role.OWNER,
                user__is_active=True,
            ).first()
        )
        if not identity:
            return Response(
                {
                    'ok': False,
                    'owner_linked': False,
                    'owner_private_ready': False,
                    'detail': f'Your owner account is not linked to Telegram yet. Open the Mini App inside Telegram from {bot_hint} while signed in as Owner.',
                },
                status=status.HTTP_200_OK,
            )
        if not bot_token:
            return Response(
                {
                    'ok': False,
                    'owner_linked': True,
                    'owner_private_ready': False,
                    'detail': 'TELEGRAM_BOT_TOKEN is not configured on the backend server.',
                },
                status=status.HTTP_200_OK,
            )

        target_chat_id = identity.chat_id or identity.telegram_user_id
        res = send_telegram_message_detailed(
            chat_id=target_chat_id,
            text='<b>Private Telegram delivery connected!</b>\nWeekly commission reports sent to Owner Private Chat will arrive here.',
        )
        if res.get('ok'):
            if identity.chat_id != target_chat_id:
                identity.chat_id = target_chat_id
                identity.save(update_fields=['chat_id', 'updated_at'])
            return Response(
                {
                    'ok': True,
                    'owner_linked': True,
                    'owner_private_ready': True,
                    'detail': f'Connected! Test message sent to your private chat with {bot_hint}.',
                },
                status=status.HTTP_200_OK,
            )

        err = res.get('error') or 'Unable to reach private chat.'
        return Response(
            {
                'ok': False,
                'owner_linked': True,
                'owner_private_ready': False,
                'detail': f'{err} Open {bot_hint} in Telegram and tap /start once, then retry.',
            },
            status=status.HTTP_200_OK,
        )


class TelegramSendPhotoView(APIView):
    """Send a posted product photo with standardized caption directly through the shop's Telegram bot."""

    permission_classes = [HasOrganization]

    def post(self, request):
        product_id = request.data.get('product')
        if not product_id:
            raise DomainError('product is required.')

        product = get_object_or_404(
            Product.objects.prefetch_related('images', 'assigned_resellers'),
            id=product_id,
            organization=request.user.organization,
        )
        if request.user.role == User.Role.RESELLER and product.is_reseller_exclusive:
            if not product.assigned_resellers.filter(id=request.user.id).exists():
                return Response({'detail': 'Not allowed for this exclusive product.'}, status=status.HTTP_403_FORBIDDEN)

        image_id = request.data.get('image_id')
        if image_id:
            img = get_object_or_404(ProductImage, id=image_id, product=product)
        else:
            img = primary_product_image_obj(product)
        if img is None or (not img.url and not img.storage_key):
            raise DomainError('This product does not have a photo to send yet.')

        destination = (request.data.get('destination') or 'my-telegram').strip().lower()
        if destination not in ('my-telegram', 'owner-group', 'chat'):
            raise DomainError('Invalid destination. Choose my-telegram, owner-group, or chat.')

        bot_username = (getattr(settings, 'TELEGRAM_BOT_USERNAME', '') or '').lstrip('@')
        bot_hint = f'@{bot_username}' if bot_username else 'your shop Telegram bot'

        target_chat_id = None
        if destination == 'my-telegram':
            ident = getattr(request.user, 'telegram_identity', None)
            if not ident:
                raise DomainError(
                    f'Your account is not linked to Telegram yet. Open {bot_hint}, launch the Mini App once, or tap /start in private chat.'
                )
            target_chat_id = ident.chat_id or ident.telegram_user_id
        elif destination == 'owner-group':
            if request.user.role == User.Role.RESELLER:
                return Response({'detail': 'Only owners or staff can post photos to the owner group.'}, status=status.HTTP_403_FORBIDDEN)
            org_settings = OrganizationSettings.objects.filter(organization=request.user.organization).first()
            target_chat_id = (
                (org_settings.telegram_owner_group_id if org_settings else '')
                or getattr(settings, 'TELEGRAM_OWNER_GROUP_ID', '')
            ).strip()
            if not target_chat_id:
                raise DomainError('Owner Telegram group chat ID is not configured in Settings.')
        else:
            raw_chat = (request.data.get('chat_id') or '').strip()
            candidates, prep_err = normalize_telegram_target_candidates(raw_chat)
            if prep_err:
                raise DomainError(prep_err)
            if not candidates:
                raise DomainError('Provide a valid Telegram @channel, @username, or chat ID.')

            resolved = None
            raw_cand = candidates[0]
            # 1. Resolve matching phone or @username among bot-started/linked users or discovered chats in org
            if looks_like_phone_number(raw_cand):
                norm_digits = ''.join(ch for ch in raw_cand if ch.isdigit())
                tail9 = norm_digits[-9:] if len(norm_digits) >= 9 else ''
                if tail9:
                    ident_match = (
                        TelegramIdentity.objects.filter(
                            user__organization=request.user.organization,
                            user__phone__endswith=tail9,
                        ).first()
                    )
                    if ident_match:
                        resolved = ident_match.chat_id or ident_match.telegram_user_id
                if resolved is None:
                    raise DomainError(
                        format_telegram_api_error('Bad Request: chat not found', target=raw_cand, bot_username=bot_username)
                    )
            elif raw_cand.startswith('@'):
                uname_clean = raw_cand.lstrip('@')
                ident_match = TelegramIdentity.objects.filter(
                    user__organization=request.user.organization,
                    username__iexact=uname_clean,
                ).first()
                if ident_match:
                    resolved = ident_match.chat_id or ident_match.telegram_user_id
                else:
                    cached_started = cache.get(f'tg_private_started_username:{uname_clean.lower()}')
                    if cached_started:
                        resolved = int(cached_started)
                    else:
                        disc = TelegramDiscoveredChat.objects.filter(
                            organization=request.user.organization,
                            username__iexact=uname_clean,
                        ).first()
                        if disc:
                            resolved = disc.chat_id
            target_chat_id = resolved if resolved is not None else raw_cand

        caption = (request.data.get('caption') or '').strip()
        if not caption:
            order_id = request.data.get('order')
            sale_id = request.data.get('sale')
            if order_id:
                order_filters = {'id': order_id, 'organization': request.user.organization}
                if request.user.role == User.Role.RESELLER:
                    order_filters['reseller'] = request.user
                order = get_object_or_404(
                    Order.objects.select_related('reseller', 'branch', 'delivery_record__zone').prefetch_related('items', 'sales__delivery_zone'),
                    **order_filters,
                )
                caption = OrderSerializer(order).get_standard_caption(order)
            elif sale_id:
                sale_filters = {'id': sale_id, 'organization': request.user.organization}
                if request.user.role == User.Role.RESELLER:
                    sale_filters['reseller'] = request.user
                sale = get_object_or_404(
                    Sale.objects.select_related('product', 'reseller', 'branch', 'delivery_zone', 'delivery_record', 'order'),
                    **sale_filters,
                )
                caption = SaleSerializer(sale).get_standard_caption(sale)
            else:
                caption = f'{product.name} ({product.code})\nPrice: {_fmt_caption_etb(product.effective_selling_price)}'
                if product.description:
                    caption += f'\n{product.description[:280]}'

        result = send_telegram_photo_detailed(
            chat_id=target_chat_id,
            photo_url=img.url,
            storage_key=img.storage_key,
            mime_type=img.mime_type,
            caption=caption,
        )
        if not result.get('ok') and str(target_chat_id).isdigit() and len(str(target_chat_id)) >= 6:
            retry_id = f'-100{target_chat_id}'
            retry_res = send_telegram_photo_detailed(
                chat_id=retry_id,
                photo_url=img.url,
                storage_key=img.storage_key,
                mime_type=img.mime_type,
                caption=caption,
            )
            if retry_res.get('ok'):
                target_chat_id = retry_id
                result = retry_res
        if not result.get('ok'):
            err_msg = format_telegram_api_error(
                result.get('error') or 'Failed to send photo via Telegram bot.',
                target=str(target_chat_id),
                bot_username=bot_username,
            )
            return Response(
                {'detail': err_msg},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        log_audit(
            organization=request.user.organization,
            user=request.user,
            action='telegram.photo_sent',
            entity_type='ProductImage',
            entity_id=str(img.id),
            after_data={
                'product_id': str(product.id),
                'destination': destination,
                'target_chat_id': str(target_chat_id),
                'message_id': result.get('message_id'),
            },
        )
        return Response(
            {
                'ok': True,
                'message_id': result.get('message_id'),
                'destination': destination,
                'photo_url': img.url,
            },
            status=status.HTTP_200_OK,
        )


class ScheduledTelegramPostViewSet(
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Manage immediate and scheduled Telegram product posts for an organization."""

    serializer_class = ScheduledTelegramPostSerializer
    permission_classes = [IsBranchStaffOrAbove]
    filterset_fields = ['status', 'destination', 'mode', 'product']

    def get_queryset(self):
        return (
            ScheduledTelegramPost.objects.filter(organization=self.request.user.organization)
            .select_related('product', 'image', 'created_by', 'updated_by')
            .prefetch_related('product__images')
        )

    def list(self, request, *args, **kwargs):
        process_due_scheduled_posts(organization=request.user.organization, limit=10)
        return super().list(request, *args, **kwargs)

    def create(self, request, *args, **kwargs):
        serializer = ScheduledTelegramPostCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        product = get_object_or_404(Product, id=data['product'], organization=request.user.organization)
        image = None
        if data.get('image'):
            image = get_object_or_404(ProductImage, id=data['image'], product=product)

        post = create_scheduled_telegram_post(
            organization=request.user.organization,
            user=request.user,
            product=product,
            image=image,
            destination=data['destination'],
            target_chat_id=data.get('target_chat_id', ''),
            caption=data.get('caption', ''),
            mode=data['mode'],
            scheduled_for=data.get('scheduled_for'),
        )
        post = self.get_queryset().get(id=post.id)
        return Response(ScheduledTelegramPostSerializer(post).data, status=status.HTTP_201_CREATED)

    def partial_update(self, request, *args, **kwargs):
        instance = self.get_object()
        serializer = ScheduledTelegramPostUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        if 'image' in data:
            if data['image']:
                data['image'] = get_object_or_404(ProductImage, id=data['image'], product=instance.product)
            else:
                data['image'] = None

        updated = update_scheduled_telegram_post(post=instance, user=request.user, data=data)
        updated = self.get_queryset().get(id=updated.id)
        return Response(ScheduledTelegramPostSerializer(updated).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=['post'], url_path='send-now')
    def send_now(self, request, pk=None):
        post = self.get_object()
        if post.status == ScheduledTelegramPost.Status.SENT:
            raise ConflictError('This post has already been sent to Telegram.')
        if post.status == ScheduledTelegramPost.Status.CANCELLED:
            raise ConflictError('Cancelled posts cannot be sent.')
        if post.status == ScheduledTelegramPost.Status.PROCESSING:
            raise ConflictError('This post is currently being sent.')
        dispatched = dispatch_scheduled_post_by_id(post.id, allow_failed=True)
        refreshed = self.get_queryset().get(id=dispatched.id if dispatched else post.id)
        return Response(ScheduledTelegramPostSerializer(refreshed).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=['post'])
    def cancel(self, request, pk=None):
        post = cancel_scheduled_telegram_post(post=self.get_object(), user=request.user)
        refreshed = self.get_queryset().get(id=post.id)
        return Response(ScheduledTelegramPostSerializer(refreshed).data, status=status.HTTP_200_OK)

    @action(detail=False, methods=['post'], url_path='process-due')
    def process_due(self, request, pk=None):
        processed = process_due_scheduled_posts(organization=request.user.organization, limit=25)
        ids = [p.id for p in processed]
        qs = list(self.get_queryset().filter(id__in=ids))
        return Response(
            {
                'processed_count': len(qs),
                'sent_count': sum(1 for p in qs if p.status == ScheduledTelegramPost.Status.SENT),
                'failed_count': sum(1 for p in qs if p.status == ScheduledTelegramPost.Status.FAILED),
                'results': ScheduledTelegramPostSerializer(qs, many=True).data,
            },
            status=status.HTTP_200_OK,
        )
