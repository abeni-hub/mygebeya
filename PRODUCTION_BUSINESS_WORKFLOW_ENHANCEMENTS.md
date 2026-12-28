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
4. **Direct Telegram Owner Username Redirect (`@Aben14i` Default) & Delivery Safeguards:**
   - Added `OrganizationSettings.telegram_owner_username` (default `'Aben14i'`, editable under Owner **Settings**) and `WeeklyCommissionReport.Destination.OWNER_USERNAME = 'owner-username'`.
   - Clicking **Send to Owner (@Aben14i)** submits the report snapshot (`status='sent'`, `submission_destination='owner-username'`) and opens `https://t.me/Aben14i?text=<encoded_report>` using `Telegram.WebApp.openTelegramLink` inside the Mini App (after persisting `'sent'`) or in a new browser tab outside Telegram so the app tab stays open, requiring no bot `/start` setup for direct owner chat.
   - Retained `submit_commission_report()` atomic row locking (`409 Conflict` duplicate lock), live reconciliation (`live_comparison.has_drift`), and controlled `revise` (`Revision N+1`), alongside group and bot-private delivery options (`inspect_telegram_chat_permissions()` / `502` on delivery failure).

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

### C. Product Packaging, Box Sizes & Mandatory Watch Selection

1. **Configurable Option Groups, Box Sizes & Default/Variable ETB Pricing (`ProductOptionGroup`, `ProductOptionChoice`):**
   - Owners manage reusable option groups in **Products → Packaging options** (`src/components/ProductOptionsDialog.tsx`) with `single` or `multiple` selection, `is_required`, `active`, `allow_custom_note`, targeting `apply_to_all`, selected `categories` (`Watches`, `Perfumes`, `Glasses`, `Accessories`, `Other`), or specific products.
   - Each `ProductOptionChoice` supports a default `price` (ETB) and `allow_custom_price` flag so choices carry preset prices or expose an editable numeric ETB input during sale entry:
     - **Watch Packaging (`is_required=True` mandatory for Watches):** `Small Watch Box` (`300 ETB`), `Large Watch Box` (`450 ETB`), `Without original box` (`0 ETB`), and `Box availability not confirmed` (`0 ETB`). Sales of watch products cannot be submitted until one packaging choice (with box price or `0 ETB` no-box) is selected.
     - **Variable Pricing & Other Packaging:** `Gift wrapped`, `Gift packaging`, `Additional gift bag`, and `Original case included` show a numeric ETB price input when selected, plus an **Other packaging (ETB)** numeric input for ad-hoc packaging costs.
   - Choices optionally link a `tracked_product` + `tracked_quantity_per_unit`; packaging stock is committed/deducted ONLY when a choice explicitly configures a tracked exact-mode inventory SKU.
2. **Checkout Picker, Earnings Deduction & Historical Snapshot Integrity:**
   - `PackagingOptionsPicker` (`src/components/PackagingOptionsPicker.tsx`, helpers in `src/lib/packaging.ts`) renders applicable option groups in both **Owner In-Shop Sales** (`InShopSalePage`) and **Reseller Record Sale** (`RecordSale`). **Total sale** stays `unitPrice * quantity` (the price collected from the customer), while packaging/box costs reduce **Estimated earnings** dynamically (`(unit_price - wholesale_price) * quantity - reseller_delivery - additional_expense - packaging_fee + promo_bonus`) and increase **Owner due** (`wholesale_price * quantity + packaging_fee - owner_reduction`) for reseller sales.
   - Backend validates selections (`validate_and_snapshot_options`), freezes `selected_options`, `packaging_notes`, and `packaging_fee` onto both `OrderItem` and `Sale`, and Weekly Commission Reports include `packaging_fee` inside `deduction_total` so each sale line prints `selling - cost - deduction = commission` (e.g., `6600 - 4600 - 350 = 1650`).
   - Later edits or deletion of `ProductOptionGroup` records never alter historical sale snapshots or financial reports.

### D. Phase 1: Upgrade Inventory, Pricing & Product History

1. **Pricing & Strict Owner Profit (`Product` & `Sale`):**
   - Added `buying_price` and `selling_price` fields on `Product` and historical snapshots `buying_price`, `selling_price`, `owner_profit` on `Sale`.
   - `Product.selling_price` stays synchronized with legacy `wholesale_price` when only one is supplied (backfilled via `F('wholesale_price')` in migration `0006`), keeping all existing reseller commission, promotion, order, and settlement math intact.
   - Owner Profit is calculated strictly as `(selling_price - buying_price)` per unit (`* quantity` on completed/active sales), excluding any reseller markup, share, packaging, or payout.
   - Displayed in owner **Products**, **Inventory** (including total in-stock potential profit), **Sales**, **Overview**, and **Quick Register** forms/cards/tables/CSV exports, while hidden (`403` / redacted in serializers) from `reseller` users.
2. **Stock-In Logs & Per-Unit Sales History (`StockMovement`, `SaleUnit`, `GET /api/v1/products/{id}/history/`):**
   - Added the `SaleUnit` model tracking piece-level sales (`SL-XXXX-01`..`N`, sold timestamp, buyer name/phone, reseller/channel, branch, unit selling/buying price, per-unit Owner Profit, and unit status including partial returns).
   - `ProductDetailDialog` (`Products → View & History` and `Inventory → History`) shows 6 KPI summary tiles (`Buying price`, `Selling price`, `Owner profit / unit`, `Total stock in`, `Units sold`, `Available stock`), an inline **Log stock-in** quick form, the **Stock-In History** table, and the **Unit Sales History** table.
3. **Reseller-Specific Item Assignment & Exclusivity (`assigned_resellers`, `is_reseller_exclusive`):**
   - Owners can assign one or more resellers to a product in either **Primary management** (tagged to selected, still visible to all resellers) or **Exclusive access** (`is_reseller_exclusive=True`, restricting viewing, reservation, In-Shop attribution, and direct selling strictly to assigned resellers across backend querysets/services and frontend catalogs).
   - Added `Reseller scope` & `Reseller` filters across Owner **Products** and **Inventory**, plus an **Assigned to me** filter and badges in Reseller **Find Products** and **Record Sale**.

### E. Phase 2: Standardize Orders & Add Direct Photo Sharing

1. **Standardized Order Creation, Display & One-Click Caption (`OrderSerializer`, `SaleSerializer`, `StandardOrderCard`, `formatOrderCaption`):**
   - Standalone sales created via `POST /api/v1/sales/` (`create_sale` with `order=None`) now automatically create and link an `Order` + `OrderItem` + `DeliveryRecord.order` and keep linked order/delivery status synchronized on completion, failure, return, and cancellation (`transition_order_status`).
   - Both `OrderSerializer` (with `OrderItemSerializer`) and `SaleSerializer` expose `item_photo_url` / `product_image_url`, `product_thumbnail_url`, `customer_address`, `delivery_method`, `delivery_zone_name`, `delivery_fee`, and `standard_caption` (formatted via `build_standard_order_caption()` matching `formatOrderCaption()`).
   - Added reusable [StandardOrderCard.tsx](src/components/StandardOrderCard.tsx) and `CopyOrderCaptionButton` across order creation confirmations (**Record Sale**, **In-Shop Sales**), **Orders & Reservations → Confirmed orders**, **Sales**, and **My Activities → Orders & Sales**—always surfacing the **Item photo**, **Customer phone number**, and **Delivery address / Shop pickup** alongside a one-click **Copy Order Caption** button (plus `Phone` and `Delivery Address` columns in `Sales` CSV export).
2. **Direct Watch/Product & Order Photo Sending (`SendPhotoDialog`, `POST /api/v1/integrations/telegram/send-photo/`):**
   - Added `send_telegram_photo_detailed()` (`backend/apps/integrations/telegram.py`) converting `.webp` uploads to JPEG and sending multipart image files from `default_storage` (or public image URLs) directly to Telegram Bot API `sendPhoto`, exposed via `TelegramSendPhotoView` with org scoping, reseller exclusivity guards, and `AuditLog` tracking (`telegram.photo_sent`).
   - Added [SendPhotoDialog.tsx](src/components/SendPhotoDialog.tsx) (`Share photo` via `navigator.share({ files })` + JPEG/PNG clipboard/download helpers + `Open Telegram DM` customer phone link + `Send via Telegram bot` to My Telegram, Owner Group, or `@username` / chat ID) accessible directly from **Products**, **Find Products**, **In-Shop Sales**, **Confirmed Orders**, **Sales**, and post-sale creation cards.

---

## 3. Database & API Changes

### Database Models & Migrations Applied

| App | Model / Schema Change | Migration File |
| :--- | :--- | :--- |
| `accounts` | `ResellerProfile.bank_name`, `bank_account_number`, `bank_account_name` | `backend/apps/accounts/migrations/0004_resellerprofile_bank_account_name_and_more.py` |
| `organizations` | `OrganizationSettings.weekly_bonus_points`, `weekly_bonus_min_points`, `telegram_owner_group_id`, `telegram_owner_group_title` | `backend/apps/organizations/migrations/0002_organizationsettings_telegram_owner_group_id_and_more.py` |
| `organizations` | `OrganizationSettings.telegram_owner_username` (default `'Aben14i'`) | `backend/apps/organizations/migrations/0003_organizationsettings_telegram_owner_username.py` |
| `inventory` | `ProductOptionGroup`, `ProductOptionChoice` | `backend/apps/inventory/migrations/0003_productoptiongroup_productoptionchoice.py` |
| `inventory` | `ProductOptionChoice.price`, `allow_custom_price` + safe migration adding Small/Large Watch Box (`300`/`450 ETB`) defaults | `backend/apps/inventory/migrations/0004_productoptionchoice_allow_custom_price_and_more.py` |
| `inventory` | Enforce `is_required=True` on existing `Watch Packaging` groups | `backend/apps/inventory/migrations/0005_watch_packaging_required.py` |
| `inventory` | `Product.buying_price`, `selling_price`, `assigned_resellers`, `is_reseller_exclusive` + `selling_price` backfill | `backend/apps/inventory/migrations/0006_product_assigned_resellers_product_buying_price_and_more.py` |
| `orders` | `Order.sales_channel`, nullable `Order.reseller`, `Order.assisted_by`, `Order.customer_reference`, `OrderItem.selected_options`, `OrderItem.packaging_notes` | `backend/apps/orders/migrations/0002_order_assisted_by_order_customer_reference_and_more.py` |
| `orders` | `OrderItem.packaging_fee` | `backend/apps/orders/migrations/0003_orderitem_packaging_fee.py` |
| `sales` | `Sale.order` converted to `ForeignKey`, nullable `Sale.reseller`, `sales_channel`, `assisted_by`, `customer_reference`, `additional_expense`, `expense_note`, `selected_options`, `packaging_notes` | `backend/apps/sales/migrations/0002_sale_additional_expense_sale_assisted_by_and_more.py` |
| `sales` | `Sale.packaging_fee` | `backend/apps/sales/migrations/0003_sale_packaging_fee.py` |
| `sales` | `Sale.buying_price`, `selling_price`, `owner_profit` + `SaleUnit` model & backfill | `backend/apps/sales/migrations/0004_sale_buying_price_sale_owner_profit_and_more.py` |
| `settlements` | `WeeklyCommissionReport`, `WeeklyCommissionReportItem` with `uniq_commission_report_revision` & `uniq_latest_commission_report` | `backend/apps/settlements/migrations/0002_weeklycommissionreport_weeklycommissionreportitem_and_more.py` |
| `settlements` | `WeeklyCommissionReport.Destination.OWNER_USERNAME` (`'owner-username'`) | `backend/apps/settlements/migrations/0003_alter_weeklycommissionreport_submission_destination.py` |

### New / Extended API Endpoints

- **Telegram Direct Photo Sending (`/api/v1/integrations/telegram/send-photo/`):**
  - `POST /api/v1/integrations/telegram/send-photo/` (`HasOrganization`) — sends a posted product/watch photo (with standardized order or product caption) via Bot API `sendPhoto` to `my-telegram`, `owner-group` (staff/owner), or a specified `@username`/`@channel`/chat ID, enforcing organization and reseller-exclusivity rules.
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
  - `POST /api/v1/weekly-commission-reports/{id}/submit/` — submits to `owner-username` (records `sent` + direct `https://t.me/<owner_username>?text=...` handoff), `owner-group`, `owner-private`, or `both`; returns `502` while persisting `status='failed'` on bot delivery failure; returns `409` on duplicate send.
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
- **Existing Commission & Points Math Preserved:** `(unit_price - wholesale_price) * quantity - reseller_delivery_fee - additional_expense - packaging_fee + reseller_promo_bonus`, and `points_per_unit * quantity` calculated at sale completion and preserved against subsequent product price/point edits.
- **Strict Reservation & Oversell Protection:** `BranchStock.available_quantity` (`physical - reserved - committed`) is locked atomically in deterministic `product_id` order before creating orders/sales; partial multi-item failures roll back cleanly.
- **Settlement Null-Reseller Safety:** `generate_settlement()` filters `reseller__isnull=False` so Direct Shop Sales never enter reseller payout tables.

---

## 6. Tests Performed and Actual Results

### A. Backend Migration Check & Test Suite
- Command:
  `python manage.py makemigrations --check --dry-run --no-color --settings=config.settings.test`
  `python -m pytest tests -q --ds=config.settings.test`
- Observed Result after final edit:
  - `No changes detected` (0 pending model migrations).
  - **`38 passed, 38 warnings in 18.29s`** (`0 failed`, `0 skipped`) across all 9 test modules:
    - Existing suites (`test_implementation_fixes.py`, `test_phase1_auth_branches.py`, `test_phase2_3_inventory.py`, `test_phase4_reservations_orders.py`, `test_phase5_6_sales_delivery_rewards.py`, `test_phase7_8_settlements_security_telegram.py`, `test_qa_security_and_workflows.py`, `test_telegram_mini_app.py`): **30 passed**.
    - New integration suite (`backend/tests/test_production_enhancements.py`): **8 passed**, covering:
      1. Monday–Sunday cutoff excluding `Monday 00:05 AM` local time sales, exact Telegram message formatting, deductions, weekly bonus rules, graceful empty weeks, historical price immutability, and reseller bank privacy (`test_weekly_commission_report_cutoff_exact_format_and_bonus_rules`).
      2. Telegram group & private delivery, `/start` & group-permission failure persistence (`502` + DB `FAILED`), duplicate submission lock (`409`), live reconciliation drift detection, controlled revision `v1 -> v2`, and `verify-group` / `delivery-status` endpoints (`test_weekly_report_telegram_submissions_failures_duplicates_revisions_and_reconciliation`).
      3. Multi-product In-Shop Assisted checkout, reseller attribution & notifications, Direct Shop Sale (`reseller=None`, `0` commission/points), owner-only audited attribution reassignment with balanced `PointTransaction` adjustments, and atomic oversell/reservation stock rollback (`test_in_shop_assisted_multi_product_direct_shop_and_attribution_correction`).
      4. Category-scoped required/optional packaging options, frozen snapshots after option deletion, and optional tracked packaging SKU stock deduction + `StockMovement` (`test_packaging_options_required_optional_snapshots_and_tracked_inventory`).
      5. Mandatory Watch Packaging (`is_required=True`, allowing `0 ETB` `"Without original box"` or priced box/gift wrap), dynamic deduction of box/wrap fees (`300`/`350`/`450` ETB) from reseller earnings (`6600 - 4600 - 350 = 1650`), Weekly Commission Report formatted breakdown, and `@Aben14i` direct Telegram redirect & submission persistence (`test_dynamic_packaging_prices_and_owner_username_redirect`).
      6. Delivery area auto-detected fee (`zone.estimated_fee`), simplified payer derivation, and required customer name + phone number validation on delivery (`test_delivery_area_auto_fee_and_required_customer_phone`).
      7. Phase 1 buying/selling pricing & strict Owner Profit (`selling_price - buying_price`), stock-in logs, `SaleUnit` piece-level sales history, reseller exclusivity & redaction, and `GET /api/v1/products/{id}/history/` access control (`test_phase1_pricing_owner_profit_stock_in_unit_sales_and_reseller_items`).
      8. Phase 2 auto-linked `Order` creation from standalone sales, `item_photo_url` / `customer_phone` / `customer_address` / `standard_caption` alignment across `Order` and `Sale` endpoints, Telegram `sendPhoto` multipart delivery & access/error checks, and stock restoration when cancelling an order (`test_phase2_standardized_order_caption_photo_sharing_and_bot_send`).

### B. Frontend Typecheck, Lint & Production Build
- Commands: `npm run typecheck`, `npm run lint`, `npm run build`
- Observed Result after final edit:
  - `tsc --noEmit -p tsconfig.app.json`: exited `0`.
  - `eslint .`: exited `0` (`0 errors, 6 warnings` — pre-existing `react-refresh/only-export-components` store hook/helper warnings).
  - `vite build`: built in `6.43s` (`dist/assets/index-DFTwiGrC.js 573.78 kB`, `dist/assets/index-CW_RInJt.css 42.39 kB`).

### C. End-to-End Headless Chromium & Telegram WebView Verification
- Script executed against live Django runserver + Vite dev server: `verify_production_workflows.py`
- Viewports & Modes Verified: Desktop (`1280x820`) and Telegram Mini App Mobile Dark Mode (`390x740` and `360x740`)
- Observed Result (`status: "ALL_PASSED"` across all 21 checks, `0` runtime console exceptions, `0` HTTP `>= 500` responses, `0` horizontal overflows):
  - `packagingTemplates`: `PASSED` (owner **Products → Packaging options** displays Small/Large Watch Box and Perfume/Glasses/Gift templates without horizontal overflow).
  - `productPricingAndResellerTag`: `PASSED` (editing **Fossil Grant Chronograph** displays live `Owner profit` `1,500 ETB` when setting `buying_price = 3,000 ETB` and tags `Primary: Selam Bekele`).
  - `productStockInHistory`: `PASSED` (opening `View & History`, logging `+2 pcs` stock-in increments total stock-in from `8 pcs` to `10 pcs` with zero overflow at `1280px`).
  - `ownerProductSendPhotoDialog`: `PASSED` (**Products → Send photo** opens Telegram-style photo + editable caption preview dialog without overflow at `1280px`).
  - `watchPackagingRequired`: `PASSED` (attempting to submit a watch sale without choosing a Watch Packaging option is rejected with `'Please select an option for "Watch Packaging".'`).
  - `dynamicPackagingEarningsDeduction`: `PASSED` (selecting `Large Watch Box` `450 ETB` + `Gift wrapped` custom numeric `200 ETB` keeps Total Sale `5,625 ETB`, shows `−650 ETB` packaging cost, and reduces Reseller commission live from `1,125 ETB` to `475 ETB`).
  - `inShopAssistedCheckout`: `PASSED` (owner **In-Shop Sales** compares products side-by-side, selects referring reseller, picks `Large Watch Box` + `Gift wrapped`, records sale atomically with attribution confirmation, verified at `1280px` and `360px`).
  - `inShopStandardOrderCard`: `PASSED` (post-checkout confirmation renders standardized `StandardOrderCard` with item photo, phone, pickup/delivery address, **Copy Order Caption**, and **Send photo** actions).
  - `ownerSettingsTelegram`: `PASSED` (**Settings → Telegram Weekly Commission Delivery** shows Owner Telegram Username `Aben14i`, group config, and weekly bonus settings at `1280px`).
  - `ownerReconciliationTab`: `PASSED` (**Weekly Settlements → Commission reports** tab renders without overflow).
  - `ownerSalesChannelVisible`: `PASSED` (**Sales** displays `In-Shop Assisted` badge, `OWNER PROFIT`, and `1,500 ETB` cleanly).
  - `ownerConfirmedOrdersStandardized`: `PASSED` (**Orders & Reservations → Confirmed orders** displays item photo, customer phone, pickup/delivery address, Copy, and Photo actions without overflow at `1280px` and `360px`).
  - `ownerInventoryProfitAndUnitHistory`: `PASSED` (**Inventory** shows `OWNER PROFIT` & `1,500 ETB`, and clicking `History` opens **Unit Sales History (1 piece)** with `Walkin Test Customer`, `Selam Bekele`, and `Realized Owner Profit: 1,500 ETB`, verified at `1280px` and `360px`).
  - `resellerBankSave`: `PASSED` (Telegram Dark Mode `390px` **Profile** saves bank details via `PATCH /api/v1/auth/me/`).
  - `ownerUsernameRedirect`: `PASSED` (clicking **Send to Owner (@Aben14i)** invokes `openTelegramLink("https://t.me/Aben14i?text=...")` and marks report `Submitted via @Aben14i`).
  - `resellerWeeklyReport`: `PASSED` (`390px` and `360px` Telegram Dark Mode **Weekly Commission Report** shows `5625 - 4500 - 650 = 475` in the preview alongside saved bank account details).
  - `deliveryAreaAutoFee`: `PASSED` (`390px` **Record Sale** Step 1 removes `"Who pays the delivery fee?"`, selects `Piassa`, auto-populates `150 ETB`, and updates `Total to collect from customer` to `6,000 ETB`).
  - `resellerRecordSalePackaging`: `PASSED` (`390px` **Record Sale** enforces required Watch Packaging, updates Estimated earnings dynamically from `1,350 ETB` to `1,050 ETB` for `Small Watch Box`, and requires `Customer name *` and `Customer phone *` before Step 3 review).
  - `resellerOrderCreatedCardAndPhotoDialog`: `PASSED` (submitting a reseller delivery order at `390px` renders the standardized **Order ORD-... created!** card with photo, customer phone, delivery address `Bole Atlas, House 22`, **Copy Order Caption**, and opens `SendPhotoDialog` pre-filled with the exact order caption).
  - `resellerProductSendPhoto`: `PASSED` (`390px` **Find Products** shows **Send photo to customer** cleanly without overflow).
  - `resellerAttributedSaleAndOptions`: `PASSED` (`390px` **My Activities → Orders** & **Sales** display standardized cards with item photo, phone, delivery address, **Copy Order Caption**, `In-shop assisted sale`, `Assisted by Kidus Haile`, `5,625 ETB`, commission `475 ETB`, `+3 pts`, `Large Watch Box`, and `Gift wrapped`).

*Note:* Live delivery to real external Telegram Bot API servers / Telegram client app was verified via mocked `Telegram.WebApp` / Telegram HTTP responses in pytest and Settings integration rather than dispatching live messages to a production Telegram chat during automated runs.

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
