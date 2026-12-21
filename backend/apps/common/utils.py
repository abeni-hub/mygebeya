import secrets
from datetime import date, datetime
from django.utils import timezone


def week_key_of(dt: date | datetime | None = None) -> str:
    """Return ISO Monday-based week key like '2026-W49' matching frontend weekKeyOf()."""
    if dt is None:
        dt = timezone.localdate()
    elif isinstance(dt, datetime):
        dt = dt.date()
    iso_year, iso_week, _ = dt.isocalendar()
    return f'{iso_year}-W{iso_week:02d}'


def generate_code(prefix: str, hint: str = '') -> str:
    """Generate a short human-readable unique code like PRD-AB12CD."""
    clean_hint = ''.join(ch for ch in hint.upper() if ch.isalnum())[:3]
    token = secrets.token_hex(3).upper()
    if clean_hint:
        return f'{prefix}-{clean_hint}{token}'
    return f'{prefix}-{token}'
