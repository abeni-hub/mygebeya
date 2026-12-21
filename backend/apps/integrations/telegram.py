import hashlib
import hmac
import html
import json
import logging
import time
from urllib.parse import parse_qsl

import requests
from django.conf import settings

from apps.common.exceptions import DomainError

logger = logging.getLogger(__name__)


def verify_telegram_webapp_init_data(init_data: str, bot_token: str, max_age_seconds: int = 300) -> dict:
    """Verify Telegram WebApp initData per official Telegram HMAC-SHA256 specification."""
    if not bot_token:
        raise DomainError('Telegram bot token is not configured.')
    if not init_data:
        raise DomainError('init_data is required.')

    parsed = dict(parse_qsl(init_data, strict_parsing=True))
    received_hash = parsed.pop('hash', None)
    if not received_hash:
        raise DomainError('Missing Telegram hash.')

    try:
        auth_date = int(parsed.get('auth_date', '0'))
    except ValueError as exc:
        raise DomainError('Invalid Telegram auth_date.') from exc

    now = time.time()
    if auth_date <= 0 or now - auth_date > max_age_seconds or auth_date - now > 60:
        raise DomainError('Telegram authentication has expired.')

    data_check_string = '\n'.join(f'{k}={v}' for k, v in sorted(parsed.items()))
    secret_key = hmac.new(b'WebAppData', bot_token.encode('utf-8'), hashlib.sha256).digest()
    expected_hash = hmac.new(secret_key, data_check_string.encode('utf-8'), hashlib.sha256).hexdigest()

    if not hmac.compare_digest(expected_hash, received_hash):
        raise DomainError('Invalid Telegram initData signature.')

    user_json = parsed.get('user')
    if not user_json:
        raise DomainError('Missing Telegram user payload.')

    user_data = json.loads(user_json)
    user_data['_start_param'] = parsed.get('start_param', '')
    user_data['_auth_date'] = auth_date
    return user_data


def send_telegram_message(*, chat_id: int, text: str, reply_markup: dict | None = None) -> bool:
    token = getattr(settings, 'TELEGRAM_BOT_TOKEN', '')
    if not token:
        return False
    payload: dict = {'chat_id': chat_id, 'text': text, 'parse_mode': 'HTML'}
    if reply_markup:
        payload['reply_markup'] = reply_markup
    try:
        resp = requests.post(
            f'https://api.telegram.org/bot{token}/sendMessage',
            json=payload,
            timeout=5,
        )
        if resp.status_code == 429:
            logger.warning('Telegram Bot API rate limit hit for chat_id=%s', chat_id)
            return False
        return resp.ok
    except Exception as exc:
        logger.warning('Failed to send Telegram message: %s', exc)
        return False


def build_bot_command_response(*, command_text: str, telegram_user_id: int, linked_identity=None) -> dict:
    mini_app_url = getattr(settings, 'TELEGRAM_MINI_APP_URL', 'https://app.example.com')
    cmd = (command_text or '').strip().split()[0].split('@')[0].lower()

    open_app_markup = {
        'inline_keyboard': [
            [
                {
                    'text': 'Open Reseller App',
                    'web_app': {'url': mini_app_url},
                }
            ]
        ]
    }

    if linked_identity is None:
        return {
            'text': (
                '<b>Hello! Welcome to MyGebeya Partner Mini App</b>\n\n'
                'This is your partner workspace to sell products, track orders, and manage wholesale stock.\n\n'
                '<b>What you can do here:</b>\n'
                '• Browse live stock &amp; branch availability\n'
                '• Record sales and track order &amp; delivery status\n'
                '• Check reseller points, rewards, and weekly settlements\n'
                '• Receive instant order &amp; approval alerts\n\n'
                '<b>How to get started:</b>\n'
                '1. Tap <b>Open Reseller App</b> below\n'
                '2. Sign in with your phone/email and password\n'
                '3. Open <b>Profile → Link Telegram</b> for one-tap login next time\n\n'
                '<i>New partner? Contact your shop owner to activate your account.</i>'
            ),
            'reply_markup': open_app_markup,
        }

    if not linked_identity.user.is_active:
        return {
            'text': 'Your account is currently deactivated or pending approval. Please contact the shop owner.',
            'reply_markup': None,
        }

    if cmd == '/help':
        return {
            'text': (
                '<b>MyGebeya Partner Mini App — Help</b>\n\n'
                'Available commands:\n'
                '/start — Welcome &amp; open the Mini App\n'
                '/app — Launch the Reseller App\n'
                '/help — Show help\n\n'
                'Need to link your account? Open the app → <b>Profile</b> → <b>Link Telegram</b>.'
            ),
            'reply_markup': open_app_markup,
        }

    full_name = html.escape(linked_identity.user.full_name)
    role = html.escape(linked_identity.user.role)
    return {
        'text': (
            f'<b>Welcome back to MyGebeya Partner Mini App, {full_name}!</b>\n'
            f'Role: <code>{role}</code>\n\n'
            'Tap <b>Open Reseller App</b> below to sell, check live stock, and track your orders &amp; rewards.\n\n'
            'Commands: /app • /help'
        ),
        'reply_markup': open_app_markup,
    }


def notify_user_via_telegram(*, user, title: str, body: str) -> bool:
    identity = getattr(user, 'telegram_identity', None)
    if not identity or not identity.notifications_enabled or not identity.chat_id:
        return False
    return send_telegram_message(chat_id=identity.chat_id, text=f'<b>{title}</b>\n{body}')
