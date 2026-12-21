# Telegram Mini App Implementation Plan

## 1. Existing System Summary
- **Frontend (`src/`)**: Vite + React 18 + TypeScript, `index.html`, `src/main.tsx`, `src/App.tsx` (role-based router for `owner`, `stock-operator`, `branch-staff`, `reseller`), `src/components/AppShell.tsx`, `src/lib/store.tsx`.
- **Backend (`backend/`)**: Django 5.2.8 + DRF + SimpleJWT, custom `accounts.User`, `apps/integrations/telegram.py` (HMAC-SHA256 `initData` verifier), `TelegramIdentity` model.

## 2. Implementation Phases
1. **Backend Telegram Auth & Linking (`apps/integrations/` + `apps/accounts/`)**:
   - `POST /api/v1/auth/telegram/` — verifies raw `initData`, resolves `TelegramIdentity` by stable numeric `telegram_user_id`, verifies `user.is_active`, issues SimpleJWT `access` & `refresh` tokens + `user` payload, and returns clear `403` (`telegram_not_linked` / `account_inactive`) for unknown or unapproved users.
   - `POST /api/v1/auth/telegram/link/` — authenticated user links verified `initData` to their account (prevents duplicate/takeover).
   - `POST /api/v1/auth/telegram/unlink/` — authenticated user unlinks their Telegram identity.
   - `TelegramIdentity` stores `telegram_user_id`, `chat_id`, `username`, `first_name`, `notifications_enabled` (opt-in), and `last_authenticated_at`.
2. **Backend Telegram Bot & Webhook (`apps/integrations/`)**:
   - Webhook endpoint `POST /api/v1/integrations/telegram/webhook/` verifying `X-Telegram-Bot-Api-Secret-Token` in constant time and deduplicating `update_id`.
   - Command handlers (`/start`, `/help`, `/app`) replying with an **Open Reseller App** `web_app` button pointing to `TELEGRAM_MINI_APP_URL`, plus appropriate status guidance for unlinked/pending users.
   - Notification delivery helper (`send_telegram_notification`) respecting `notifications_enabled` opt-in, never sending private financial data to group chats, and handling Bot API errors safely.
3. **Frontend Telegram SDK Integration (`src/lib/telegram/` + `index.html`)**:
   - Load `https://telegram.org/js/telegram-web-app.js` in `index.html`.
   - Create `src/lib/telegram/telegram.ts`, `useTelegram.ts`, `TelegramProvider.tsx`, and `TelegramAuthGuard.tsx`.
   - Call `ready()` and `expand()`, sync Telegram `themeParams` (light/dark) and CSS safe-area insets, bind `BackButton` to navigation, support `enableClosingConfirmation` for unsaved forms, and fall back gracefully in normal browsers.
4. **Testing & Documentation**:
   - Automated pytest suite covering all auth edge cases, role enforcement, bot webhook commands, and E2E flow.
   - Complete documentation suite (`TELEGRAM_MINI_APP_IMPLEMENTATION.md`, `TELEGRAM_BOT_SETUP_GUIDE.md`, `TELEGRAM_AUTHENTICATION_SECURITY.md`, `TELEGRAM_DEPLOYMENT_GUIDE.md`, `TELEGRAM_TEST_REPORT.md`).
