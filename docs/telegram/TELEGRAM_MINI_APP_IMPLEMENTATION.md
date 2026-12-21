# Telegram Mini App Implementation

## 1. Frontend Architecture (`src/lib/telegram/`)
- `index.html`: Loads `https://telegram.org/js/telegram-web-app.js` and sets `viewport-fit=cover`.
- `src/lib/telegram/telegram.ts`: Typed `TelegramWebApp` wrapper, `isRunningInTelegram()`, `applyTelegramTheme()`, `applySafeAreaInsets()`, and `parseDeepLinkStartParam()`.
- `src/lib/telegram/TelegramProvider.tsx`: Calls `ready()` and `expand()`, listens to `themeChanged` and `viewportChanged`, and provides `bindBackButton` and `setClosingConfirmation`.
- `src/lib/telegram/useTelegram.ts`: React hook for consuming `TelegramContext`.
- `src/lib/telegram/TelegramAuthGuard.tsx`: Automatically sends raw `Telegram.WebApp.initData` to `POST /api/v1/auth/telegram/` when inside Telegram, while passing through seamlessly in normal browsers.

## 2. Backend Endpoints
- `POST /api/v1/auth/telegram/`: Verifies `initData`, resolves `TelegramIdentity` by `telegram_user_id`, verifies `user.is_active`, issues SimpleJWT `access` + `refresh` tokens, and returns `user` + `start_param`.
- `POST /api/v1/auth/telegram/link/`: Links verified `initData` to the currently authenticated user.
- `POST /api/v1/auth/telegram/unlink/`: Removes the user's `TelegramIdentity`.
- `PATCH /api/v1/auth/telegram/preferences/`: Toggles `notifications_enabled` opt-in.
- `POST /api/v1/integrations/telegram/webhook/`: Processes `/start`, `/help`, `/app` in private chats and replies with an **Open Reseller App** `web_app` button.
