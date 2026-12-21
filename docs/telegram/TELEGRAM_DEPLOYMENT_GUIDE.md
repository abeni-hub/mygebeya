# Telegram Mini App Deployment Guide

## 1. Environment Variables
Set in `backend/.env`:
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_BOT_USERNAME`
- `TELEGRAM_WEBHOOK_SECRET` (random 32+ char string)
- `TELEGRAM_MINI_APP_URL` (HTTPS URL of hosted React frontend)
- `TELEGRAM_AUTH_MAX_AGE=300`
- `TELEGRAM_WEBHOOK_URL` (HTTPS URL of `/api/v1/integrations/telegram/webhook/`)
- `FRONTEND_URL` & `BACKEND_URL`

Set in frontend build environment (`.env.production`):
- `VITE_API_BASE_URL=https://api.yourdomain.com/api/v1`

## 2. Hosting Architecture
- **Frontend**: Static build (`npm run build`) served over HTTPS (Cloudflare Pages, Vercel, Nginx, or shared hosting with HTTPS). Telegram requires HTTPS for Mini Apps.
- **Backend + Webhook**: Django + Gunicorn behind Nginx/HTTPS on a VPS (recommended). Webhook mode requires no persistent polling worker, making it reliable on standard WSGI/ASGI servers.
- **Troubleshooting**:
  - `403 Invalid webhook secret`: Ensure `setWebhook` `secret_token` matches `TELEGRAM_WEBHOOK_SECRET`.
  - `400 Telegram authentication has expired`: Ensure server NTP clock is synced and `TELEGRAM_AUTH_MAX_AGE` is >= 300.
  - `403 telegram_not_linked`: User must sign in via the web app and call `POST /api/v1/auth/telegram/link/` first.
