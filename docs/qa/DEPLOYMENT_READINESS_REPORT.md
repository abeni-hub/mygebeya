# Deployment Readiness Report

## 1. Status: **NOT READY FOR PRODUCTION**
The **Django REST Framework backend** is functionally complete, security-hardened, and passes all 19 automated API/logic tests, **but full-system production deployment is blocked** by:
1. **BUG-008 (Critical)**: `src/` React frontend is not yet wired to `/api/v1/` (still uses static mock data in `src/lib/store.tsx`) and `node_modules/` is not installed.
2. **PostgreSQL Live Test Execution (Blocked in Sandbox)**: `pg_ctl` could not bind TCP/IP port `55432` in the sandbox (`Permission denied 10013`). Critical concurrency (`select_for_update()`) and constraint tests must be executed against a live PostgreSQL instance before go-live.
3. **External Credentials**: Real `R2_*` credentials and `TELEGRAM_BOT_TOKEN` must be configured in production `.env`.

## 2. Pre-Launch Checklist
- [ ] Wire `src/lib/store.tsx` and login screen to `/api/v1/` endpoints.
- [ ] Run `npm install`, `npm run typecheck`, `npm run build`, and Playwright E2E against live Django + PostgreSQL.
- [ ] Run `TEST_DATABASE_URL=postgres://... pytest` against PostgreSQL 16+.
- [ ] Provision VPS (Gunicorn + Nginx + systemd) + cron for `manage.py expire_reservations` + Cloudflare R2 bucket.
