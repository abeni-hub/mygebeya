import logging
import os
import sys
import threading

from django.conf import settings
from django.db import close_old_connections

logger = logging.getLogger(__name__)

_scheduler_started = False
_scheduler_lock = threading.Lock()
_stop_event = threading.Event()


def _should_start_scheduler() -> bool:
    if not getattr(settings, 'TELEGRAM_SCHEDULER_ENABLED', True):
        return False
    if 'pytest' in sys.modules or os.environ.get('DJANGO_SETTINGS_MODULE', '') == 'config.settings.test':
        return False
    blocked_cmds = {
        'migrate',
        'makemigrations',
        'collectstatic',
        'shell',
        'dbshell',
        'check',
        'test',
        'seed_demo',
        'process_scheduled_telegram_posts',
    }
    if any(arg in blocked_cmds for arg in sys.argv[1:]):
        return False
    # Inside Django runserver with auto-reloader, only start in the child reloader process
    if 'runserver' in sys.argv and '--noreload' not in sys.argv and os.environ.get('RUN_MAIN') != 'true':
        return False
    return True


def _worker_loop(interval_seconds: int = 30) -> None:
    from .posting import process_due_scheduled_posts

    while not _stop_event.wait(interval_seconds):
        try:
            close_old_connections()
            process_due_scheduled_posts(limit=20)
        except Exception as exc:
            logger.debug('Scheduled Telegram post poll skipped: %s', exc)
        finally:
            try:
                close_old_connections()
            except Exception:
                pass


def start_scheduled_post_worker() -> None:
    global _scheduler_started
    if not _should_start_scheduler():
        return
    with _scheduler_lock:
        if _scheduler_started:
            return
        _scheduler_started = True
        thread = threading.Thread(
            target=_worker_loop,
            kwargs={'interval_seconds': 30},
            name='telegram-post-scheduler',
            daemon=True,
        )
        thread.start()
        logger.info('Started Telegram scheduled post dispatcher thread (30s interval).')
