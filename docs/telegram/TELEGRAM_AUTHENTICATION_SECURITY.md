# Telegram Authentication & Security

1. **Official HMAC-SHA256 Verification**:
   - `apps/integrations/telegram.py:verify_telegram_webapp_init_data` parses the raw `initData` query string, builds `data_check_string` from sorted `key=value` pairs (excluding `hash`), derives `secret_key = HMAC_SHA256("WebAppData", TELEGRAM_BOT_TOKEN)`, and compares using `hmac.compare_digest`.
2. **Replay & Freshness Protection**:
   - `auth_date` is checked against `TELEGRAM_AUTH_MAX_AGE` (default `300` seconds) and future timestamps (`> 60s`) are rejected.
3. **Zero Trust on Client Claims**:
   - `initDataUnsafe` is never trusted for authentication. Roles are always loaded from `accounts.User.role` in PostgreSQL after verification.
4. **No Auto-Provisioning & Takeover Prevention**:
   - Unlinked Telegram accounts receive `403 telegram_not_linked`. Inactive/unapproved accounts receive `403 account_inactive`.
   - `TelegramIdentity.telegram_user_id` is `unique=True`, preventing one Telegram account from linking to multiple users or taking over another user's account.
5. **Webhook & Group Privacy**:
   - Webhook requests require constant-time verification of `X-Telegram-Bot-Api-Secret-Token` and deduplicate `update_id` via `TelegramWebhookEvent`.
   - Group chat messages are ignored by the private-command handler and private reseller financial data is never sent to groups.
