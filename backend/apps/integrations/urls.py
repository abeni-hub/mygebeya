from django.urls import path
from .views import (
    TelegramAuthView,
    TelegramLinkView,
    TelegramNotificationPrefView,
    TelegramUnlinkView,
    TelegramWebhookView,
)

telegram_auth_urlpatterns = [
    path('telegram/', TelegramAuthView.as_view(), name='auth-telegram'),
    path('telegram/link/', TelegramLinkView.as_view(), name='auth-telegram-link'),
    path('telegram/unlink/', TelegramUnlinkView.as_view(), name='auth-telegram-unlink'),
    path('telegram/preferences/', TelegramNotificationPrefView.as_view(), name='auth-telegram-prefs'),
]

urlpatterns = [
    path('integrations/telegram/link/', TelegramLinkView.as_view(), name='telegram-link-legacy'),
    path('integrations/telegram/webhook/', TelegramWebhookView.as_view(), name='telegram-webhook'),
]
