# Telegram Mini App Test Report

## 1. Automated Backend & Integration Tests (`backend/tests/test_telegram_mini_app.py`)
Executed via `python -m pytest` (`22 passed` total across backend suite):
- `test_telegram_auth_validation_and_unknown_or_inactive_users`: **PASS** (missing `init_data`, tampered hash, expired `auth_date`, unknown Telegram ID -> `403 telegram_not_linked`, link + opt-in, deactivated user -> `403 account_inactive`).
- `test_telegram_auth_issues_tokens_for_all_roles_and_unlink`: **PASS** (verifies `owner`, `stock-operator`, `branch-staff`, `reseller` roles, `start_param` deep link, JWT issuance, and `unlink/`).
- `test_telegram_webhook_security_commands_dedup_and_e2e_sale`: **PASS** (rejects invalid webhook secret, handles `/start` with `Open Reseller App` `web_app` button, deduplicates `update_id`, ignores group chats, and completes full E2E auth -> sale creation).

## 2. Blocked Device & Browser Tests
- **Android / iOS / Telegram Desktop Live WebView**: **BLOCKED** — requires a live HTTPS deployment, real `TELEGRAM_BOT_TOKEN`, and `npm install` + `npm run build` on the frontend.
- **Frontend `tsc` / `vite build`**: **BLOCKED** — `node_modules/` is not installed in the workspace.
