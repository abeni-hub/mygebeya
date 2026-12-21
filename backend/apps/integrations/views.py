import hmac
from django.conf import settings
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.serializers import UserSerializer
from apps.common.exceptions import ConflictError
from .models import TelegramIdentity, TelegramWebhookEvent
from .telegram import build_bot_command_response, send_telegram_message, verify_telegram_webapp_init_data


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
        identity.save(update_fields=['username', 'first_name', 'last_authenticated_at', 'updated_at'])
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

        identity, _ = TelegramIdentity.objects.update_or_create(
            user=request.user,
            defaults={
                'telegram_user_id': tg_id,
                'username': tg_user.get('username', ''),
                'first_name': tg_user.get('first_name', ''),
                'notifications_enabled': bool(request.data.get('notifications_enabled', False)),
            },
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
        identity = TelegramIdentity.objects.filter(user=request.user).first()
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
        _, created = TelegramWebhookEvent.objects.get_or_create(
            update_id=int(update_id),
            defaults={'event_type': 'message' if 'message' in update else 'other'},
        )
        if not created:
            return Response({'ok': True, 'duplicate': True}, status=status.HTTP_200_OK)

        message = update.get('message')
        if not message:
            return Response({'ok': True}, status=status.HTTP_200_OK)

        chat = message.get('chat', {})
        chat_type = chat.get('type', 'private')
        chat_id = chat.get('id')
        from_user = message.get('from', {})
        tg_user_id = from_user.get('id')
        text = message.get('text', '')

        # Do not process or leak private info in group chats
        if chat_type != 'private' or not tg_user_id or not chat_id:
            return Response({'ok': True, 'ignored_group': True}, status=status.HTTP_200_OK)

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
