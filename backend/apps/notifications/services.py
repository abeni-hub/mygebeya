import logging

from apps.integrations.telegram import notify_user_via_telegram
from .models import Notification

logger = logging.getLogger(__name__)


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
    """Create an in-app Notification and forward to Telegram when the target opted in."""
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
        try:
            notify_user_via_telegram(user=target, title=title, body=body)
        except Exception as exc:  # pragma: no cover - defensive against external Bot API errors
            logger.warning('Telegram notification dispatch failed: %s', exc)
    return notif
