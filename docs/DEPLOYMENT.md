# Deployment Guide

## 1. Hosting Architecture Recommendation
- **Application Hosting**: A **VPS** (Ubuntu 24.04 + Gunicorn + Nginx + systemd) is strongly recommended over Yegara shared hosting if you need always-running Telegram bots (`aiogram`), scheduled cron jobs (`expire_reservations`), and full Python 3.12+ / PostgreSQL control.
- **Database**: PostgreSQL 16+ with daily automated `pg_dump` backups to off-server storage.
- **Media Storage**: **Cloudflare R2** via presigned direct uploads. Never store product images on shared hosting disk.

## 2. Environment Setup
1. Copy `backend/.env.example` to `backend/.env` and set production secrets (`DJANGO_SECRET_KEY`, `DATABASE_URL`, `R2_*`, `TELEGRAM_BOT_TOKEN`, `CORS_ALLOWED_ORIGINS`).
2. Install dependencies:
   ```bash
   pip install -r backend/requirements/prod.txt
   ```
3. Run migrations & collect static files:
   ```bash
   python backend/manage.py migrate --settings=config.settings.production
   python backend/manage.py collectstatic --noinput --settings=config.settings.production
   ```
4. Schedule reservation expiration (every 15 minutes via cron):
   ```cron
   */15 * * * * /path/to/venv/bin/python /path/to/backend/manage.py expire_reservations --settings=config.settings.production
   ```
5. Run Gunicorn:
   ```bash
   gunicorn config.wsgi:application --chdir /path/to/backend --bind 127.0.0.1:8000 --workers 3
   ```
