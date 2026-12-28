import hashlib
import hmac
import html
import json
import logging
import time
from io import BytesIO
from urllib.parse import parse_qsl

import requests
from django.conf import settings
from django.core.files.storage import default_storage
from PIL import Image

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


def send_telegram_message_detailed(
    *,
    chat_id: int | str,
    text: str,
    reply_markup: dict | None = None,
    parse_mode: str | None = 'HTML',
) -> dict:
    token = getattr(settings, 'TELEGRAM_BOT_TOKEN', '')
    if not token:
        return {
            'ok': False,
            'status_code': None,
            'message_id': None,
            'error': 'Telegram bot token is not configured on the server.',
        }
    payload: dict = {'chat_id': chat_id, 'text': text}
    if parse_mode:
        payload['parse_mode'] = parse_mode
    if reply_markup:
        payload['reply_markup'] = reply_markup
    try:
        resp = requests.post(
            f'https://api.telegram.org/bot{token}/sendMessage',
            json=payload,
            timeout=8,
        )
        try:
            body = resp.json()
        except Exception:
            body = {}
        if resp.status_code == 429:
            logger.warning('Telegram Bot API rate limit hit for chat_id=%s', chat_id)
        if resp.ok and body.get('ok'):
            msg = body.get('result') or {}
            return {
                'ok': True,
                'status_code': resp.status_code,
                'message_id': msg.get('message_id'),
                'error': '',
            }
        description = body.get('description') or f'Telegram API returned HTTP {resp.status_code}'
        return {
            'ok': False,
            'status_code': resp.status_code,
            'message_id': None,
            'error': description,
        }
    except Exception as exc:
        logger.warning('Failed to send Telegram message: %s', exc)
        return {
            'ok': False,
            'status_code': None,
            'message_id': None,
            'error': str(exc) or 'Network failure contacting Telegram API.',
        }


def send_telegram_message(*, chat_id: int | str, text: str, reply_markup: dict | None = None, parse_mode: str | None = 'HTML') -> bool:
    return send_telegram_message_detailed(
        chat_id=chat_id,
        text=text,
        reply_markup=reply_markup,
        parse_mode=parse_mode,
    )['ok']


def _to_telegram_jpeg_bytes(raw_bytes: bytes, mime_type: str = '') -> tuple[bytes, str, str]:
    """Convert WEBP/non-JPEG raster images to JPEG so Telegram always renders them as inline photos."""
    lower_mime = (mime_type or '').lower()
    if lower_mime in ('image/jpeg', 'image/jpg', 'image/png'):
        ext = 'png' if 'png' in lower_mime else 'jpg'
        return raw_bytes, f'product.{ext}', lower_mime
    try:
        with Image.open(BytesIO(raw_bytes)) as img:
            rgb = img.convert('RGB')
            buf = BytesIO()
            rgb.save(buf, format='JPEG', quality=88, optimize=True)
            return buf.getvalue(), 'product.jpg', 'image/jpeg'
    except Exception:
        return raw_bytes, 'product.jpg', lower_mime or 'image/jpeg'


def send_telegram_photo_detailed(
    *,
    chat_id: int | str,
    photo_url: str = '',
    storage_key: str = '',
    mime_type: str = '',
    caption: str = '',
    parse_mode: str | None = None,
) -> dict:
    """Send an image with caption to Telegram via Bot API sendPhoto."""
    token = getattr(settings, 'TELEGRAM_BOT_TOKEN', '')
    if not token:
        return {
            'ok': False,
            'status_code': None,
            'message_id': None,
            'error': 'Telegram bot token is not configured on the server.',
        }

    trimmed_caption = (caption or '').strip()[:1024]
    endpoint = f'https://api.telegram.org/bot{token}/sendPhoto'

    try:
        file_tuple = None
        if storage_key and not storage_key.startswith('pending/') and default_storage.exists(storage_key):
            with default_storage.open(storage_key, 'rb') as fp:
                raw_bytes = fp.read()
            if raw_bytes:
                send_bytes, filename, send_mime = _to_telegram_jpeg_bytes(raw_bytes, mime_type)
                file_tuple = (filename, send_bytes, send_mime)

        if file_tuple is not None:
            data: dict = {'chat_id': str(chat_id)}
            if trimmed_caption:
                data['caption'] = trimmed_caption
            if parse_mode:
                data['parse_mode'] = parse_mode
            resp = requests.post(
                endpoint,
                data=data,
                files={'photo': file_tuple},
                timeout=12,
            )
        elif photo_url:
            payload: dict = {'chat_id': chat_id, 'photo': photo_url}
            if trimmed_caption:
                payload['caption'] = trimmed_caption
            if parse_mode:
                payload['parse_mode'] = parse_mode
            resp = requests.post(endpoint, json=payload, timeout=12)
        else:
            return {
                'ok': False,
                'status_code': None,
                'message_id': None,
                'error': 'No product image file or URL is available to send.',
            }

        try:
            body = resp.json()
        except Exception:
            body = {}
        if resp.ok and body.get('ok'):
            msg = body.get('result') or {}
            return {
                'ok': True,
                'status_code': resp.status_code,
                'message_id': msg.get('message_id'),
                'error': '',
            }
        description = body.get('description') or f'Telegram API returned HTTP {resp.status_code}'
        return {
            'ok': False,
            'status_code': resp.status_code,
            'message_id': None,
            'error': description,
        }
    except Exception as exc:
        logger.warning('Failed to send Telegram photo: %s', exc)
        return {
            'ok': False,
            'status_code': None,
            'message_id': None,
            'error': str(exc) or 'Network failure sending photo to Telegram API.',
        }


def inspect_telegram_chat_permissions(*, chat_id: int | str) -> dict:
    token = getattr(settings, 'TELEGRAM_BOT_TOKEN', '')
    if not token:
        return {
            'configured': False,
            'ok': False,
            'can_send_messages': False,
            'chat_id': str(chat_id),
            'chat_title': '',
            'detail': 'Telegram bot token is not configured on the server.',
        }
    target = str(chat_id).strip()
    if not target:
        return {
            'configured': True,
            'ok': False,
            'can_send_messages': False,
            'chat_id': '',
            'chat_title': '',
            'detail': 'Owner Telegram group chat ID is empty.',
        }
    try:
        me_resp = requests.get(f'https://api.telegram.org/bot{token}/getMe', timeout=6).json()
        if not me_resp.get('ok'):
            return {
                'configured': True,
                'ok': False,
                'can_send_messages': False,
                'chat_id': target,
                'chat_title': '',
                'detail': me_resp.get('description') or 'Unable to authenticate bot token with Telegram.',
            }
        bot_info = me_resp['result']
        bot_id = bot_info['id']
        bot_username = bot_info.get('username', '')

        chat_resp = requests.get(
            f'https://api.telegram.org/bot{token}/getChat',
            params={'chat_id': target},
            timeout=6,
        ).json()
        if not chat_resp.get('ok'):
            return {
                'configured': True,
                'ok': False,
                'can_send_messages': False,
                'chat_id': target,
                'chat_title': '',
                'bot_username': bot_username,
                'detail': chat_resp.get('description') or 'Group not found or bot is not a member of that chat.',
            }
        chat_info = chat_resp['result']
        title = chat_info.get('title') or chat_info.get('username') or target

        member_resp = requests.get(
            f'https://api.telegram.org/bot{token}/getChatMember',
            params={'chat_id': target, 'user_id': bot_id},
            timeout=6,
        ).json()
        if not member_resp.get('ok'):
            return {
                'configured': True,
                'ok': False,
                'can_send_messages': False,
                'chat_id': str(chat_info.get('id', target)),
                'chat_title': title,
                'bot_username': bot_username,
                'detail': member_resp.get('description') or 'Could not inspect bot membership in this group.',
            }
        member = member_resp['result']
        m_status = member.get('status', '')
        chat_type = chat_info.get('type', '')
        if m_status in ('left', 'kicked'):
            can_send = False
            detail = 'Bot is not currently a member of the channel or group.'
        elif m_status == 'restricted':
            can_send = bool(member.get('can_send_messages', False))
            detail = 'Ready to send messages.' if can_send else 'Bot is restricted from sending messages in this group.'
        elif m_status in ('administrator', 'creator'):
            if chat_type == 'channel' and m_status == 'administrator':
                can_send = bool(member.get('can_post_messages', True))
                detail = (
                    'Ready to post photos to this Telegram channel.'
                    if can_send
                    else 'Grant the bot "Post Messages" permission in the channel administrator settings.'
                )
            else:
                can_send = True
                detail = 'Bot has permission to post in this channel.' if chat_type == 'channel' else 'Bot has permission to send messages in this group.'
        else:
            if chat_type == 'channel':
                can_send = False
                detail = 'Add the bot as a channel Administrator with "Post Messages" permission.'
            else:
                perms = chat_info.get('permissions') or {}
                can_send = perms.get('can_send_messages', True)
                detail = 'Ready to send reports.' if can_send else 'Group settings disallow members from sending messages; grant bot Admin post permission.'

        return {
            'configured': True,
            'ok': can_send,
            'can_send_messages': can_send,
            'chat_id': str(chat_info.get('id', target)),
            'chat_title': title,
            'chat_type': chat_info.get('type', ''),
            'member_status': m_status,
            'bot_username': bot_username,
            'detail': detail,
        }
    except Exception as exc:
        logger.warning('Failed to inspect Telegram chat %s: %s', target, exc)
        return {
            'configured': True,
            'ok': False,
            'can_send_messages': False,
            'chat_id': target,
            'chat_title': '',
            'detail': f'Network error checking Telegram permissions: {exc}',
        }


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
