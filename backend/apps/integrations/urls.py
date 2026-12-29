from django.urls import path
from rest_framework.routers import DefaultRouter
from .views import (
    ScheduledTelegramPostViewSet,
    TelegramAuthView,
    TelegramDeliveryStatusView,
    TelegramDetectChatsView,
    TelegramLinkView,
    TelegramNotificationPrefView,
    TelegramSendPhotoView,
    TelegramUnlinkView,
    TelegramVerifyGroupView,
    TelegramVerifyPrivateView,
    TelegramWebhookView,
)

router = DefaultRouter()
router.register('integrations/telegram/scheduled-posts', ScheduledTelegramPostViewSet, basename='telegram-scheduled-posts')

telegram_auth_urlpatterns = [
    path('telegram/', TelegramAuthView.as_view(), name='auth-telegram'),
    path('telegram/link/', TelegramLinkView.as_view(), name='auth-telegram-link'),
    path('telegram/unlink/', TelegramUnlinkView.as_view(), name='auth-telegram-unlink'),
    path('telegram/preferences/', TelegramNotificationPrefView.as_view(), name='auth-telegram-prefs'),
]

urlpatterns = [
    path('integrations/telegram/link/', TelegramLinkView.as_view(), name='telegram-link-legacy'),
    path('integrations/telegram/webhook/', TelegramWebhookView.as_view(), name='telegram-webhook'),
    path('integrations/telegram/delivery-status/', TelegramDeliveryStatusView.as_view(), name='telegram-delivery-status'),
    path('integrations/telegram/detect-chats/', TelegramDetectChatsView.as_view(), name='telegram-detect-chats'),
    path('integrations/telegram/verify-group/', TelegramVerifyGroupView.as_view(), name='telegram-verify-group'),
    path('integrations/telegram/verify-private/', TelegramVerifyPrivateView.as_view(), name='telegram-verify-private'),
    path('integrations/telegram/send-photo/', TelegramSendPhotoView.as_view(), name='telegram-send-photo'),
] + router.urls
