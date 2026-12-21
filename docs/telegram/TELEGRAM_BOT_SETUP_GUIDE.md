# Telegram Bot Setup Guide (BotFather)

1. Open `@BotFather` in Telegram and run `/newbot` to create your bot and obtain `TELEGRAM_BOT_TOKEN`.
2. Set the bot commands via `/setcommands`:
   ```
   start - Open the Wholesale & Reseller App
   app - Launch the Reseller Mini App
   help - Show help and linking instructions
   ```
3. Configure the **Bot Menu Button** via `/mybots` -> Select Bot -> **Bot Settings** -> **Menu Button** -> **Configure menu button**:
   - URL: Your hosted HTTPS `TELEGRAM_MINI_APP_URL` (e.g. `https://app.yourdomain.com`).
   - Title: `Open Reseller App`.
4. Configure the **Main Mini App** via `/newapp` or `/mybots` -> **Bot Settings** -> **Configure Mini App** -> Enable and set your HTTPS `TELEGRAM_MINI_APP_URL`.
5. Register the Django webhook (using `curl`):
   ```bash
   curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
     -H "Content-Type: application/json" \
     -d '{"url": "https://api.yourdomain.com/api/v1/integrations/telegram/webhook/", "secret_token": "<TELEGRAM_WEBHOOK_SECRET>"}'
   ```
6. Verify webhook status with `https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/getWebhookInfo`.
