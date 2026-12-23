# Production Business Workflow Enhancements Report

This report documents the inspection, design, database/API implementation, frontend/Telegram Mini App integration, preserved business rules, and verification results for the three production enhancements delivered on top of the existing React + TypeScript + Django REST Framework + Telegram Mini App platform.

---

## 1. Existing Functionality Inspected

Before implementing changes, the existing backend apps and frontend workspace were audited to reuse established models, permissions, transactions, and design tokens without introducing duplicate tables or parallel workflows:

- **Accounts & Telegram Linking (`backend/apps/accounts/`, `backend/apps/integrations/`):**
  - `User` roles (`owner`, `stock-operator`, `branch-staff`, `reseller`), `ResellerProfile`, and `TelegramIdentity` (`telegram_user_id`, `chat_id`, `username`, `notifications_enabled`).
  - Existing Telegram HMAC-SHA256 `initData` authentication, webhook deduplication (`TelegramWebhookEvent`), and `send_telegram_message` helper.
- **Inventory & Branches (`backend/apps/inventory/`, `backend/apps/branches/`):**
  - `Product`, `ProductImage`, `BranchStock` (`physical_quantity`, `reserved_quantity`, `committed_quantity`, `available_quantity` property), `StockMovement`, and `sync_product_status()`.
- **Orders, Reservations & Sales (`backend/apps/orders/`, `backend/apps/sales/`, `backend/apps/delivery/`):**
  - `Reservation` (`request_reservation`, `approve_reservation`, `reject_reservation`, `release_reservation`), `Order` + `OrderItem`, `Sale` + `SaleReturn` + `DeliveryRecord` (`OneToOneField` on `Sale`).
  - `create_sale()`, `complete_sale()`, `calculate_reseller_earning()`, and `record_product_return()` using `@transaction.atomic` and `select_for_update()`.
  - Initially `Sale.order` was a `OneToOneField` and `Order.reseller` / `Sale.reseller` were non-null `ForeignKey`s.
- **Settlements, Promotions, Rewards & Notifications (`backend/apps/settlements/`, `backend/apps/promotions/`, `backend/apps/rewards/`, `backend/apps/notifications/`):**
  - `Settlement`, `SettlementLine`, `SettlementItem`, `SettlementPayment`, `FinancialAdjustment`.
  - `Promotion` / `DiscountTier` (`evaluate_promotions_for_sale`, `record_promotion_applications`).
  - `PointTransaction` (constrained by `uniq_point_tx_per_sale_kind` on `(sale, kind)` for `earn` and `reversal`), `award_points_for_sale()`, `reverse_points_for_sale()`, and `emit_notification()`.
- **Frontend Store & Theme System (`src/types.ts`, `src/lib/api.ts`, `src/lib/store.tsx`, `src/components/`, `src/pages/`):**
  - Semantic Light/Dark theme tokens (`bg-canvas`, `bg-surface`, `btn-primary`, `btn-secondary`, `Badge`, `Dialog`, `SearchInput`, `Select`, `StatCard`, `SectionCard`).

---

## 2. New Functionality Implemented

### A. Automated Weekly Commission Reports & Telegram Submission

1. **Strict Monday–Sunday Reporting Window & Timezone Boundary (`backend/apps/settlements/commission_reports.py`):**
   - `previous_completed_week_bounds()` and `resolve_week_bounds()` default to the most recently completed Monday–Sunday period (`weekday() == 0` to `+6 days`).
   - `week_datetime_range()` converts `period_start 00:00:00` through `(period_end + 1 day) 00:00:00` in the shop's configured timezone (`Africa/Addis_Ababa`), ensuring sales completed on Monday (`>= 00:00` local time) are strictly excluded from the previous week's report.
2. **Commission, Deduction, Bonus & Exact Format Engine:**
   - Pulls completed sales attributed to the reseller within `[start_dt, end_exclusive_dt)`.
   - Uses historical snapshotted values from `Sale` (`unit_price`, `wholesale_price`, `quantity`, `additional_expense`, `delivery_fee` when `delivery_fee_payer='reseller'`, `promotion_snapshot`, `reseller_earning`, `points_earned`).
   - Applies configured weekly bonus rules from `OrganizationSettings` (`weekly_bonus_points`, `weekly_bonus_min_points`) only when eligible sales exist and the minimum earned-points threshold is met.
   - Generates `rendered_message` in the exact required Telegram format (header emojis, per-date chronological grouping, itemized selling − cost − deduction formulas, commission sum, points + bonus summary, and saved bank account details), and renders an explicit zero-activity message cleanly on empty weeks.
3. **Reseller Bank Account Management & Privacy (`ResellerProfile` + `/api/v1/auth/me/`):**
   - Resellers save and update `bank_name`, `bank_account_number`, and `bank_account_name` from Profile or inside the Weekly Commission Report dialog.
   - `ResellerProfileSerializer.to_representation()` strips `bank_*` fields for all viewers except the reseller themselves (`self`) and their organization `owner`.
4. **Telegram Delivery, Permission Checks, Duplicate Prevention & Controlled Revisions:**
   - `submit_commission_report()` locks the report row (`select_for_update`), blocks re-submission once `status='sent'` (`409 Conflict`) or while an in-progress send is active, and runs `inspect_telegram_chat_permissions()` (`getMe` / `getChat` / `getChatMember`) before group sends.
   - Private owner delivery targets the active owner's linked `TelegramIdentity`; if the owner has not started the bot or linked their account, returns an actionable one-time `/start` instruction and persists `status='failed'` + `delivery_error` + `delivery_result` cleanly (`HTTP 502` response so failed delivery is never silently swallowed or rolled back).
   - Submitted (`sent`) reports remain immutable snapshots; when backdated or corrected sales cause drift, owners see a live comparison (`live_comparison.has_drift`) under **Weekly Settlements → Commission reports**, can mark `matched` or `discrepancy` (`reconcile`), and can generate Revision `N+1` via controlled `revise` with a mandatory audit reason (`uniq_latest_commission_report`).

### B. In-Shop Customer Assistance & Multi-Product Reseller Attribution

1. **Multi-Item Transaction & Channel Support (`Order` & `Sale`):**
   - Updated `Sale.order` to a nullable `ForeignKey('orders.Order', related_name='sales')` and made `Order.reseller` / `Sale.reseller` nullable.
   - Added `sales_channel` (`reseller-direct`, `in-shop-assisted`, `direct-shop`), `assisted_by`, `customer_reference`, `additional_expense`, `expense_note`.
2. **In-Shop Assisted Sale Workflow (`src/pages/owner/InShopSalePage.tsx` & `POST /api/v1/sales/in-shop-checkout/`):**
   - Available to owner, stock-operator, and branch-staff in desktop and mobile layouts.
   - Requires explicit channel confirmation:
     - **In-Shop Assisted Sale (Reseller Referred):** Requires selecting an active referring reseller; attributes commission, promotion rules, and reward points to that reseller while recording `assisted_by` separately.
     - **Direct Shop Sale (No Reseller):** Forces `reseller=None`, `reseller_earning=0.00`, `points_earned=0`, skips `PointTransaction` creation, and excludes the sale from reseller payout settlements.
   - Supports searching by product name, brand, model, variant, category, or code; side-by-side comparison modal (`Compare products`); multi-product cart checkout with per-item quantity, customer price, additional expense, and packaging options; atomic `BranchStock` locking ordered by `product_id` (preventing reserved/committed overselling across the entire cart); single-application order delivery fee; and post-commit notifications.
3. **Owner-Only Audited Attribution Correction (`correct_sale_attribution` / `correct_order_attribution`):**
   - Restricted to `IsOwner` with mandatory `reason` logging to `AuditLog`, financial recalculation, and balanced `PointTransaction(kind='adjustment')` entries (respecting existing `uniq_point_tx_per_sale_kind` constraints).

### C. Product Packaging, Box & Gift-Wrapping Options

1. **Configurable Option Groups & Choices (`ProductOptionGroup`, `ProductOptionChoice`):**
   - Owners manage reusable option groups in **Products → Packaging options** (`src/components/ProductOptionsDialog.tsx`) with `single` or `multiple` selection, `is_required`, `active`, `allow_custom_note`, targeting `apply_to_all`, selected `categories` (`Watches`, `Perfumes`, `Glasses`, `Accessories`, `Other`), or specific products.
   - Supports 1-click template loading (`seed-defaults`) for **Watch Packaging**, **Perfume Packaging**, **Glasses Case**, and **Gift Wrapping**.
   - Choices optionally link a `tracked_product` + `tracked_quantity_per_unit`; packaging stock is committed/deducted ONLY when a choice explicitly configures a tracked exact-mode inventory SKU.
2. **Checkout Picker & Historical Snapshot Integrity:**
   - `PackagingOptionsPicker` renders relevant option groups cleanly in both **Owner In-Shop Sales** and **Reseller Record Sale** (`SaleWizard`), validates required selections before checkout, and freezes `selected_options` + `packaging_notes` snapshots onto both `OrderItem` and `Sale`.
   - Later edits or deletion of `ProductOptionGroup` records never alter historical sale snapshots or financial reports.

---

## 3. Database & API Changes

### Database Models & Migrations Applied

| App | Model / Schema Change | Migration File |
| :--- | :--- | :--- |
| `accounts` | `ResellerProfile.bank_name`, `bank_account_number`, `bank_account_name` | `backend/apps/accounts/migrations/0004_resellerprofile_bank_account_name_and_more.py` |
| `organizations` | `OrganizationSettings.weekly_bonus_points`, `weekly_bonus_min_points`, `telegram_owner_group_id`, `telegram_owner_group_title` | `backend/apps/organizations/migrations/0002_organizationsettings_telegram_owner_group_id_and_more.py` |
| `inventory` | `ProductOptionGroup`, `ProductOptionChoice` | `backend/apps/inventory/migrations/0003_productoptiongroup_productoptionchoice.py` |
| `orders` | `Order.sales_channel`, nullable `Order.reseller`, `Order.assisted_by`, `Order.customer_reference`, `OrderItem.selected_options`, `OrderItem.packaging_notes` | `backend/apps/orders/migrations/0002_order_assisted_by_order_customer_reference_and_more.py` |
| `sales` | `Sale.order` converted to `ForeignKey`, nullable `Sale.reseller`, `sales_channel`, `assisted_by`, `customer_reference`, `additional_expense`, `expense_note`, `selected_options`, `packaging_notes` | `backend/apps/sales/migrations/0002_sale_additional_expense_sale_assisted_by_and_more.py` |
| `settlements` | `WeeklyCommissionReport`, `WeeklyCommissionReportItem` with `uniq_commission_report_revision` & `uniq_latest_commission_report` | `backend/apps/settlements/migrations/0002_weeklycommissionreport_weeklycommissionreportitem_and_more.py` |

### New / Extended API Endpoints

- **Packaging Options (`/api/v1/product-options/`):**
  - `GET / POST / PATCH / DELETE /api/v1/product-options/` (role-filtered: resellers read active groups cleanly; owners manage configuration).
  - `POST /api/v1/product-options/seed-defaults/` (`IsOwner`) — seeds standard Watch, Perfume, Glasses, and Gift Wrapping groups.
- **In-Shop Checkout & Attribution Correction:**
  - `POST /api/v1/sales/in-shop-checkout/` (`IsBranchStaffOrAbove`) — atomic single/multi-item order & sale creation.
  - `POST /api/v1/sales/{id}/correct-attribution/` (`IsOwner`) — audited sale attribution update.
  - `POST /api/v1/orders/{id}/correct-attribution/` (`IsOwner`) — audited order + linked sales attribution update.
- **Weekly Commission Reports (`/api/v1/weekly-commission-reports/`):**
  - `GET /api/v1/weekly-commission-reports/` — reseller sees own reports; owner sees organization reports with live reconciliation metrics.
  - `POST /api/v1/weekly-commission-reports/generate/` — returns/generates Monday–Sunday report (never mutates `sent` snapshots).
  - `POST /api/v1/weekly-commission-reports/{id}/submit/` — submits to `owner-group`, `owner-private`, or `both`; returns `502` while persisting `status='failed'` on delivery failure; returns `409` on duplicate send.
  - `POST /api/v1/weekly-commission-reports/{id}/revise/` — creates `revision_number + 1` while archiving prior snapshot history.
  - `POST /api/v1/weekly-commission-reports/{id}/reconcile/` (`IsOwner`) — marks `matched` or `discrepancy` with audit notes.
- **Telegram Delivery Config & Checks (`/api/v1/integrations/telegram/`):**
  - `GET /api/v1/integrations/telegram/delivery-status/` — reports bot configuration, group config, and owner private `/start` readiness without exposing tokens.
  - `POST /api/v1/integrations/telegram/verify-group/` (`IsOwner`) — verifies `getChat` and `getChatMember` message-sending rights.
  - Webhook `/chatid` command inside Telegram groups — replies with the group chat ID for easy setup in Settings.
- **User & Profile Updates:**
  - `PATCH /api/v1/auth/me/` accepts `bank_name`, `bank_account_number`, `bank_account_name`.
  - `GET /api/v1/users/?role=reseller` allows `IsBranchStaffOrAbove` read-only lookup for referring resellers while `ResellerProfileSerializer` hides bank details from non-owners.

---

## 4. Telegram Configuration Requirements

1. **Environment Variables (Backend Server Only — Never in Frontend):**
   - `TELEGRAM_BOT_TOKEN`: BotFather token used for `initData` HMAC validation, group permission inspection (`getChat`, `getChatMember`), and commission report `sendMessage` calls.
   - `TELEGRAM_BOT_USERNAME`: Used to render actionable `/start` instructions when owner private delivery is not yet active.
   - `TELEGRAM_WEBHOOK_SECRET` & registered webhook endpoint (`/api/v1/integrations/telegram/webhook/`).
2. **Owner Setup Checklist in App (`Settings → Telegram Weekly Commission Delivery`):**
   - **Private Chat Delivery:** The owner must open the bot in Telegram, send `/start` in private chat, and open/sign in to the Mini App once so `TelegramIdentity` stores their `telegram_user_id` and private `chat_id` (bots cannot initiate Telegram DMs otherwise).
   - **Owner Group Delivery:** Add the bot as a member/administrator with permission to send messages in the owner Telegram group, run `/chatid` in that group (or copy the negative `-100...` group ID), paste it into **Settings → Owner Telegram Group Chat ID**, save Settings, and click **Check bot group permissions**.

---

## 5. Business Rules Preserved

- **No Destructive Deletion of Financial History:** Sales, orders, stock movements, and submitted (`sent`) weekly commission reports remain immutable. Corrections create `AuditLog` entries, `PointTransaction(kind='adjustment')` ledger rows, or numbered report revisions (`revision_number + 1`).
- **Existing Commission & Points Math Preserved:** `(unit_price - wholesale_price) * quantity - reseller_delivery_fee - additional_expense + reseller_promo_bonus`, and `points_per_unit * quantity` calculated at sale completion and preserved against subsequent product price/point edits.
- **Strict Reservation & Oversell Protection:** `BranchStock.available_quantity` (`physical - reserved - committed`) is locked atomically in deterministic `product_id` order before creating orders/sales; partial multi-item failures roll back cleanly.
- **Settlement Null-Reseller Safety:** `generate_settlement()` filters `reseller__isnull=False` so Direct Shop Sales never enter reseller payout tables.

---

## 6. Tests Performed and Actual Results

### A. Backend Migration Check & Test Suite
- Command:
  `python manage.py makemigrations --check --dry-run --settings=config.settings.test`
  `python -m pytest tests -q --ds=config.settings.test`
- Observed Result after final edit:
  - `No changes detected` (0 pending model migrations).
  - **`34 passed, 34 warnings in 5.46s`** (`0 failed`, `0 skipped`) across all 9 test modules:
    - Existing suites (`test_implementation_fixes.py`, `test_phase1_auth_branches.py`, `test_phase2_3_inventory.py`, `test_phase4_reservations_orders.py`, `test_phase5_6_sales_delivery_rewards.py`, `test_phase7_8_settlements_security_telegram.py`, `test_qa_security_and_workflows.py`, `test_telegram_mini_app.py`): **30 passed**.
    - New integration suite (`backend/tests/test_production_enhancements.py`): **4 passed**, covering:
      1. Monday–Sunday cutoff excluding `Monday 00:05 AM` local time sales, exact Telegram message formatting, deductions, weekly bonus rules, graceful empty weeks, historical price immutability, and reseller bank privacy (`test_weekly_commission_report_cutoff_exact_format_and_bonus_rules`).
      2. Telegram group & private delivery, `/start` & group-permission failure persistence (`502` + DB `FAILED`), duplicate submission lock (`409`), live reconciliation drift detection, controlled revision `v1 -> v2`, and `verify-group` / `delivery-status` endpoints (`test_weekly_report_telegram_submissions_failures_duplicates_revisions_and_reconciliation`).
      3. Multi-product In-Shop Assisted checkout, reseller attribution & notifications, Direct Shop Sale (`reseller=None`, `0` commission/points), owner-only audited attribution reassignment with balanced `PointTransaction` adjustments, and atomic oversell/reservation stock rollback (`test_in_shop_assisted_multi_product_direct_shop_and_attribution_correction`).
      4. Category-scoped required/optional packaging options, frozen snapshots after option deletion, and optional tracked packaging SKU stock deduction + `StockMovement` (`test_packaging_options_required_optional_snapshots_and_tracked_inventory`).

### B. Frontend Typecheck, Lint & Production Build
- Commands: `npm run typecheck`, `npm run lint`, `npm run build`
- Observed Result after final edit:
  - `tsc --noEmit -p tsconfig.app.json`: exited `0` (0 errors).
  - `eslint .`: exited `0` (`0 errors, 9 warnings` — pre-existing `react-refresh/only-export-components` hook/helper warnings).
  - `vite build`: succeeded in `4.20s` (`dist/assets/index-wh-PoCIn.js 498.67 kB`, `dist/assets/index-jjiJ2J67.css 41.64 kB`).

### C. End-to-End Headless Chromium & Telegram WebView Verification
- Script executed against live Django runserver + Vite dev server: `verify_production_workflows.py`
- Viewports & Modes Verified: Desktop (`1280x820`) and Telegram Mini App Mobile Dark Mode (`390x740` and `360x740`)
- Observed Result (`status: "ALL_PASSED"`, `0` runtime console exceptions, `0` HTTP `>= 500` responses, `0` horizontal overflows):
  - `packagingTemplates`: `PASSED` (owner **Products → Packaging options** displays seeded templates cleanly without horizontal overflow).
  - `inShopAssistedCheckout`: `PASSED` (owner **In-Shop Sales** compares products side-by-side, selects referring reseller, picks `With original box` + `Gift wrapped`, records sale atomically with attribution confirmation, verified at `1280px` and `360px`).
  - `ownerSettingsTelegram`: `PASSED` (**Settings → Telegram Weekly Commission Delivery** & weekly bonus configuration verified at `1280px`).
  - `ownerReconciliationTab`: `PASSED` (**Weekly Settlements → Commission reports** tab renders without overflow).
  - `ownerSalesChannelVisible`: `PASSED` (**Sales** displays `In-Shop Assisted` badge cleanly).
  - `resellerBankSave`: `PASSED` (Telegram Dark Mode `390px` **Profile** saves bank details via `PATCH /api/v1/auth/me/`).
  - `resellerWeeklyReport`: `PASSED` (`390px` and `360px` Telegram Dark Mode **Weekly Commission Report** loads deduplicated preview with exact message format and saved bank account details).
  - `resellerRecordSalePackaging`: `PASSED` (`390px` **Record Sale** renders category-matched `Perfume Packaging` options cleanly).
  - `resellerAttributedSaleAndOptions`: `PASSED` (`390px` **My Activities → Sales** displays in-shop assisted sale, `Assisted by Kidus Haile`, commission, `+3 pts`, `With original box`, and `Gift wrapped`).

*Note:* Live delivery to real external Telegram Bot API servers was verified via mocked Telegram HTTP responses in pytest and Settings permission integration rather than dispatching live messages to a production Telegram chat during automated runs.

---

## 7. Remaining Configuration / Deployment Requirements

1. **Apply Database Migrations on Production Server (Dokploy / Contabo):**
   Run inside the backend container:
   ```bash
   python manage.py migrate
   ```
2. **(Optional) Seed Initial Packaging Templates on Live Shop:**
   Either click **Products → Packaging options → Load default packaging templates** in the owner web UI, or run `seed_demo` only in fresh demo environments (avoid overwriting production catalogs).
3. **Configure Telegram Group & Bonus Rules:**
   - Open **Settings → Business rules** to set desired `Weekly bonus points` and `Min weekly points for bonus` (defaults to `0`).
   - Add the Telegram bot to the owner group, run `/chatid` in the group, paste the chat ID into **Settings → Owner Telegram Group Chat ID**, save, and click **Check bot group permissions**.
   - Ensure the owner has sent `/start` once to the bot in private chat so private report delivery is ready.
