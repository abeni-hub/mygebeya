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


def _strip_tme_prefix(raw: str) -> str:
    val = (raw or '').strip()
    for prefix in ('https://telegram.me/', 'http://telegram.me/', 'https://t.me/', 'http://t.me/', 't.me/', 'telegram.me/'):
        if val.lower().startswith(prefix):
            val = val[len(prefix):].strip('/')
            break
    if val.lower().startswith('s/'):
        val = val[2:].strip('/')
    return val.split('?')[0].split('/')[0].strip()


def looks_like_phone_number(raw: str) -> bool:
    s = (raw or '').strip().replace(' ', '').replace('-', '')
    if not s or s.startswith('-100'):
        return False
    digits = s[1:] if s.startswith('+') else s
    if not digits.isdigit():
        return False
    if s.startswith('+') or (digits.startswith('09') and len(digits) == 10) or (digits.startswith('07') and len(digits) == 10) or (digits.startswith('251') and len(digits) >= 12):
        return True
    return False


def normalize_telegram_target_candidates(raw_target: str | int) -> tuple[list[str], str]:
    """Return ordered Telegram Bot API chat_id candidates plus an optional validation error."""
    cleaned = _strip_tme_prefix(str(raw_target or ''))
    if not cleaned:
        return [], 'Enter a Telegram @channel, -100... chat ID, or click Detect Chats.'
    if cleaned.startswith('+') or cleaned.lower() == 'joinchat':
        if cleaned.startswith('+') and cleaned[1:].isdigit() and len(cleaned) >= 10:
            pass
        else:
            return [], (
                'Telegram invite links (t.me/+...) cannot be resolved by bots (chat not found). '
                'Add the bot as an Admin in the channel/group, then click Detect Chats or enter its @channel_username or -100... ID.'
            )
    if looks_like_phone_number(cleaned):
        return [cleaned], ''
    no_at = cleaned.lstrip('@')
    if no_at.lstrip('-').isdigit():
        num_str = no_at
        if num_str.startswith('-'):
            return [num_str], ''
        cands = [num_str]
        if len(num_str) >= 6:
            cands.append(f'-100{num_str}')
        return cands, ''
    return [f'@{no_at}'], ''


def format_telegram_api_error(raw_error: str, target: str = '', bot_username: str = '') -> str:
    err = (raw_error or '').strip()
    bot_hint = f'@{bot_username.lstrip("@")}' if bot_username else 'your shop Telegram bot'
    lower = err.lower()
    tgt = str(target or '').strip()
    if 'chat not found' in lower:
        if looks_like_phone_number(tgt):
            return (
                f'Telegram chat not found for phone {tgt}. Bots cannot message arbitrary phone numbers directly — '
                f'use "Open Telegram DM" or "Send to My Telegram chat" and forward from Telegram.'
            )
        if tgt.startswith('@'):
            return (
                f'Telegram chat not found for {tgt}. Personal @usernames fail unless that person opened {bot_hint} '
                f'and tapped /start. For channels/groups, add {bot_hint} as Admin (with Post Messages) and click Detect Chats; '
                f'for customers, use "Open in Telegram" or "My Telegram chat" to forward.'
            )
        return (
            f'Telegram chat not found ({tgt or "target"}). Make sure {bot_hint} is added as Admin/member in that '
            f'channel or group (or the user tapped /start on {bot_hint}), then click Detect Chats.'
        )
    if 'bot was blocked' in lower:
        return f'Delivery failed: recipient blocked {bot_hint}. Ask them to unblock {bot_hint} and tap /start.'
    if 'not a member' in lower or 'kicked' in lower:
        return f'{bot_hint} is not a member/admin of that channel or group. Add it as an Admin with Post Messages permission.'
    if 'not enough rights' in lower or 'have no rights to send' in lower:
        return f'{bot_hint} lacks Post Messages permission in that channel/group. Enable "Post Messages" in Admin rights.'
    return err or 'Telegram API request failed.'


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
        raw_desc = body.get('description') or f'Telegram API returned HTTP {resp.status_code}'
        bot_username = getattr(settings, 'TELEGRAM_BOT_USERNAME', '')
        description = format_telegram_api_error(raw_desc, target=str(chat_id), bot_username=bot_username)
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
            'username': '',
            'detail': 'Telegram bot token is not configured on the server.',
        }
    candidates, prep_err = normalize_telegram_target_candidates(chat_id)
    target = candidates[0] if candidates else str(chat_id).strip()
    if prep_err:
        return {
            'configured': True,
            'ok': False,
            'can_send_messages': False,
            'chat_id': target,
            'chat_title': '',
            'username': '',
            'detail': prep_err,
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
                'username': '',
                'detail': me_resp.get('description') or 'Unable to authenticate bot token with Telegram.',
            }
        bot_info = me_resp['result']
        bot_id = bot_info['id']
        bot_username = bot_info.get('username', '')

        chat_resp = {'ok': False}
        chosen_target = target
        for cand in candidates:
            probe = requests.get(
                f'https://api.telegram.org/bot{token}/getChat',
                params={'chat_id': cand},
                timeout=6,
            ).json()
            chat_resp = probe
            chosen_target = cand
            if probe.get('ok'):
                break

        if not chat_resp.get('ok'):
            raw_err = chat_resp.get('description') or 'Group or channel not found or bot is not a member.'
            return {
                'configured': True,
                'ok': False,
                'can_send_messages': False,
                'chat_id': chosen_target,
                'chat_title': '',
                'username': '',
                'bot_username': bot_username,
                'detail': format_telegram_api_error(raw_err, target=chosen_target, bot_username=bot_username),
            }
        chat_info = chat_resp['result']
        title = chat_info.get('title') or chat_info.get('username') or chosen_target
        resolved_username = chat_info.get('username', '')
        resolved_id = str(chat_info.get('id', chosen_target))

        member_resp = requests.get(
            f'https://api.telegram.org/bot{token}/getChatMember',
            params={'chat_id': resolved_id, 'user_id': bot_id},
            timeout=6,
        ).json()
        if not member_resp.get('ok'):
            raw_err = member_resp.get('description') or 'Could not inspect bot membership in this group.'
            return {
                'configured': True,
                'ok': False,
                'can_send_messages': False,
                'chat_id': resolved_id,
                'chat_title': title,
                'username': resolved_username,
                'bot_username': bot_username,
                'detail': format_telegram_api_error(raw_err, target=chosen_target, bot_username=bot_username),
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
            'chat_id': resolved_id,
            'chat_title': title,
            'username': resolved_username,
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
            'username': '',
            'detail': f'Network error checking Telegram permissions: {exc}',
        }


def record_discovered_chat_from_update(
    *,
    chat: dict,
    bot_member: dict | None = None,
    from_user: dict | None = None,
    organization=None,
):
    """Persist or remove a TelegramDiscoveredChat record from webhook or getUpdates events."""
    from .models import TelegramDiscoveredChat, TelegramIdentity

    if not chat or not chat.get('id'):
        return None
    chat_type = (chat.get('type') or '').lower()
    if chat_type not in ('channel', 'supergroup', 'group'):
        return None

    chat_id_str = str(chat['id'])
    m_status = (bot_member or {}).get('status', 'administrator' if chat_type == 'channel' else 'member')
    if m_status in ('left', 'kicked'):
        TelegramDiscoveredChat.objects.filter(chat_id=chat_id_str).delete()
        return None

    from_tg_id = from_user.get('id') if isinstance(from_user, dict) else None
    resolved_org = organization
    if resolved_org is None and from_tg_id:
        ident = TelegramIdentity.objects.select_related('user__organization').filter(telegram_user_id=from_tg_id).first()
        if ident and ident.user_id:
            resolved_org = ident.user.organization

    can_post = True
    if bot_member is not None:
        if chat_type == 'channel' and m_status == 'administrator':
            can_post = bool(bot_member.get('can_post_messages', True))
        elif m_status == 'restricted':
            can_post = bool(bot_member.get('can_send_messages', False))
        elif chat_type == 'channel' and m_status not in ('administrator', 'creator'):
            can_post = False

    defaults = {
        'chat_type': chat_type,
        'title': (chat.get('title') or chat.get('username') or chat_id_str)[:255],
        'username': (chat.get('username') or '').lstrip('@')[:128],
        'bot_status': m_status[:32],
        'can_post_messages': can_post,
    }
    if from_tg_id:
        defaults['added_by_tg_id'] = from_tg_id

    existing = TelegramDiscoveredChat.objects.filter(chat_id=chat_id_str).first()
    if existing:
        for k, v in defaults.items():
            setattr(existing, k, v)
        if resolved_org is not None and existing.organization_id is None:
            existing.organization = resolved_org
        existing.save()
        return existing

    if resolved_org is not None:
        defaults['organization'] = resolved_org
    return TelegramDiscoveredChat.objects.create(chat_id=chat_id_str, **defaults)


def _pull_updates_if_no_webhook() -> None:
    """When webhook is unset (local dev or fresh bot), scan non-destructively via getUpdates for new channels/groups."""
    token = getattr(settings, 'TELEGRAM_BOT_TOKEN', '')
    if not token:
        return
    try:
        wh = requests.get(f'https://api.telegram.org/bot{token}/getWebhookInfo', timeout=5).json()
        if wh.get('ok') and (wh.get('result') or {}).get('url'):
            return
        upd = requests.get(
            f'https://api.telegram.org/bot{token}/getUpdates',
            params={'limit': 50, 'timeout': 0},
            timeout=6,
        ).json()
        if not upd.get('ok'):
            return
        for item in upd.get('result') or []:
            if 'my_chat_member' in item:
                mcm = item['my_chat_member']
                record_discovered_chat_from_update(
                    chat=mcm.get('chat') or {},
                    bot_member=mcm.get('new_chat_member') or {},
                    from_user=mcm.get('from') or {},
                )
            if 'channel_post' in item:
                cp = item['channel_post']
                record_discovered_chat_from_update(chat=cp.get('chat') or {})
            if 'message' in item:
                msg = item['message']
                c = msg.get('chat') or {}
                if c.get('type') in ('group', 'supergroup'):
                    record_discovered_chat_from_update(chat=c, from_user=msg.get('from') or {})
    except Exception as exc:
        logger.debug('Telegram getUpdates chat discovery skipped: %s', exc)


def list_discovered_chats_for_org(*, organization) -> list[dict]:
    from .models import TelegramDiscoveredChat

    chats = TelegramDiscoveredChat.objects.filter(
        organization=organization
    ) | TelegramDiscoveredChat.objects.filter(organization__isnull=True)
    results: list[dict] = []
    seen_ids: set[str] = set()
    for ch in chats.distinct().order_by('-last_seen_at'):
        if ch.chat_id in seen_ids:
            continue
        seen_ids.add(ch.chat_id)
        results.append({
            'chat_id': ch.chat_id,
            'chat_type': ch.chat_type,
            'title': ch.title or (f'@{ch.username}' if ch.username else ch.chat_id),
            'username': ch.username,
            'bot_status': ch.bot_status,
            'can_post_messages': ch.can_post_messages,
        })
    return results


def sync_telegram_chats_for_org(*, organization, explicit_chat_input: str = '', save_as_default: bool = False) -> tuple[list[dict], dict | None]:
    """Discover new channels/groups, verify an optional explicit target, and refresh org chat permissions."""
    from apps.organizations.models import OrganizationSettings
    from .models import TelegramDiscoveredChat

    _pull_updates_if_no_webhook()

    org_settings, _ = OrganizationSettings.objects.get_or_create(
        organization=organization,
        defaults={'shop_name': organization.name, 'phone': organization.phone, 'currency': organization.currency},
    )

    verification = None
    if explicit_chat_input.strip():
        verification = inspect_telegram_chat_permissions(chat_id=explicit_chat_input.strip())
        if verification.get('chat_id') and verification.get('chat_title'):
            ctype = (verification.get('chat_type') or 'channel').lower()
            if ctype in ('channel', 'supergroup', 'group'):
                TelegramDiscoveredChat.objects.update_or_create(
                    chat_id=str(verification['chat_id']),
                    defaults={
                        'organization': organization,
                        'chat_type': ctype,
                        'title': str(verification.get('chat_title') or '')[:255],
                        'username': str(verification.get('username') or '').lstrip('@')[:128],
                        'bot_status': str(verification.get('member_status') or 'administrator')[:32],
                        'can_post_messages': bool(verification.get('can_send_messages')),
                    },
                )
        if save_as_default and verification.get('ok'):
            ctype = (verification.get('chat_type') or '').lower()
            if ctype in ('group', 'supergroup'):
                org_settings.telegram_owner_group_id = str(verification['chat_id'])
                org_settings.telegram_owner_group_title = str(verification.get('chat_title') or '')[:200]
                org_settings.save(update_fields=['telegram_owner_group_id', 'telegram_owner_group_title', 'updated_at'])
            else:
                handle_or_id = f"@{verification['username']}" if verification.get('username') else str(verification['chat_id'])
                org_settings.telegram_posting_channel_id = handle_or_id
                org_settings.telegram_posting_channel_title = str(verification.get('chat_title') or '')[:200]
                org_settings.save(update_fields=['telegram_posting_channel_id', 'telegram_posting_channel_title', 'updated_at'])

    # Also verify saved Settings channel/group & unclaimed discovered chats if bot token configured
    token = getattr(settings, 'TELEGRAM_BOT_TOKEN', '')
    if token:
        known_targets: list[str] = []
        if org_settings.telegram_posting_channel_id.strip():
            known_targets.append(org_settings.telegram_posting_channel_id.strip())
        if org_settings.telegram_owner_group_id.strip():
            known_targets.append(org_settings.telegram_owner_group_id.strip())
        for t in known_targets:
            res = inspect_telegram_chat_permissions(chat_id=t)
            if res.get('chat_id') and res.get('chat_title'):
                ctype = (res.get('chat_type') or 'channel').lower()
                if ctype in ('channel', 'supergroup', 'group'):
                    TelegramDiscoveredChat.objects.update_or_create(
                        chat_id=str(res['chat_id']),
                        defaults={
                            'organization': organization,
                            'chat_type': ctype,
                            'title': str(res.get('chat_title') or '')[:255],
                            'username': str(res.get('username') or '').lstrip('@')[:128],
                            'bot_status': str(res.get('member_status') or 'administrator')[:32],
                            'can_post_messages': bool(res.get('can_send_messages')),
                        },
                    )
        # Claim/refresh unclaimed discovered chats when this org detects them
        unclaimed = list(TelegramDiscoveredChat.objects.filter(organization__isnull=True)[:15])
        for u in unclaimed:
            res = inspect_telegram_chat_permissions(chat_id=u.chat_id)
            if res.get('ok'):
                u.organization = organization
                u.title = str(res.get('chat_title') or u.title)[:255]
                u.username = str(res.get('username') or u.username).lstrip('@')[:128]
                u.bot_status = str(res.get('member_status') or u.bot_status)[:32]
                u.can_post_messages = bool(res.get('can_send_messages'))
                u.save()

    return list_discovered_chats_for_org(organization=organization), verification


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
