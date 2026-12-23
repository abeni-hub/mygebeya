import logging

from django.db import transaction

from apps.integrations.telegram import notify_user_via_telegram
from .models import Notification

logger = logging.getLogger(__name__)


def _send_telegram_after_commit(target, title: str, body: str) -> None:
    try:
        notify_user_via_telegram(user=target, title=title, body=body)
    except Exception as exc:  # pragma: no cover - defensive against external Bot API errors
        logger.warning('Telegram notification dispatch failed: %s', exc)


def emit_notification(
    *,
    organization,
    audience: str,
    title: str,
    body: str,
    kind: str = Notification.Kind.INFO,
    reseller=None,
    recipient=None,
) -> Notification:
    """Create an in-app Notification and forward to Telegram after commit when opted in."""
    notif = Notification.objects.create(
        organization=organization,
        audience=audience,
        reseller=reseller,
        recipient=recipient,
        title=title,
        body=body,
        kind=kind,
    )
    target = recipient or reseller
    if target is not None:
        transaction.on_commit(lambda t=target, ti=title, b=body: _send_telegram_after_commit(t, ti, b))
    return notif
