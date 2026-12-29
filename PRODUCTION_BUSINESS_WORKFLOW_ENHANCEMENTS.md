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

### F. Phase 3: Telegram Posting & Post Scheduling

1. **Immediate Posting & Scheduled Queue Model (`ScheduledTelegramPost` & `posting.py`):**
   - Added `ScheduledTelegramPost` (`backend/apps/integrations/models.py`, indexed via `idx_tg_post_org_status_sched`) supporting destinations `channel`, `owner-group`, and `my-telegram`, modes `now` and `scheduled`, and lifecycle statuses `pending`, `processing`, `sent`, `failed`, and `cancelled`.
   - Added `telegram_posting_channel_id`, `telegram_posting_channel_title`, and `telegram_channel_configured` on `OrganizationSettings`, and updated `inspect_telegram_chat_permissions()` (`backend/apps/integrations/telegram.py`) to inspect channel administrator `can_post_messages` rights.
   - Implemented atomic due-post claiming and execution in [posting.py](backend/apps/integrations/posting.py) (`PENDING`/`FAILED` -> `PROCESSING` row claim -> external Bot API `sendPhoto` call outside DB locks -> `SENT`/`FAILED` persistence + `AuditLog` + owner `Notification`), preserving historical snapshots and ensuring scheduled captions use public selling price only (`buying_price` / `owner_profit` are never included).
2. **Multi-Trigger Background Scheduler & Catch-Up Execution:**
   - Added a 30-second daemon worker in [scheduler.py](backend/apps/integrations/scheduler.py) started from [apps.py](backend/apps/integrations/apps.py) (`IntegrationsConfig.ready()`) inside web server processes (automatically skipped during `pytest`, migrations, and management commands), plus catch-up `process_due_scheduled_posts()` on `GET /api/v1/integrations/telegram/scheduled-posts/` and a standalone CLI command (`python manage.py process_scheduled_telegram_posts` with optional `--loop`).
3. **Product Upload, Quick Register, Settings & Scheduled Queue UI:**
   - Added [TelegramPostSection.tsx](src/components/TelegramPostSection.tsx) inside both **Add / Edit Product** ([ProductForm.tsx](src/pages/owner/ProductForm.tsx)) and **Quick Register** ([QuickRegisterPage.tsx](src/pages/owner/QuickRegisterPage.tsx)): toggle **"Also post to Telegram"**, pick destination (`Telegram channel`, `Owner Telegram group`, or `My Telegram chat`), choose **"Post Now"** vs **"Schedule for Later"** (with `datetime-local` picker and quick presets such as **Tomorrow 9:00 AM** / **Tomorrow 2:00 PM** / **In 1 hour**), and review or edit the auto-generated public caption.
   - Added [ScheduledPostsDialog.tsx](src/components/ScheduledPostsDialog.tsx) and a **Scheduled posts** queue button + live queue banner on [ProductsPage.tsx](src/pages/owner/ProductsPage.tsx) (`Queued`, `Sent`, `Failed`, `All` tabs) allowing owners/staff to **Edit** (photo selection, destination/channel, date/time, caption), **Post now** / **Retry now**, **Cancel** pending/failed posts before they go live, and trigger **Check due & refresh**.
   - Added **Default Product Posting Channel** (`@username` / `-100...`), **Channel name**, and **Check bot channel permissions** in [SettingsPage.tsx](src/pages/owner/SettingsPage.tsx).

### G. Phase 4: Customizable Promotions, Happy Hour Discounts & Challenge Rules Engine

1. **Product Source Tags, Promotion Rules & Happy Hour Windows (`inventory`, `promotions`):**
   - Added optional `tags` (`JSONField`, with quick-pick source tags `Turkey Perfumes`, `Arabic Perfumes`, `Original Perfumes`, `Ibraq Perfumes`, `Outsourced Watches` plus custom tags in [ProductTagsInput.tsx](src/components/ProductTagsInput.tsx)) alongside `brand` and `category` on `Product`.
   - Extended `Promotion` (`customer-discount` alongside `reseller-incentive` and `owner-price-reduction`) with scopes `single-product`, `products`, `categories` (Category / Brand / Source Tag), and `custom-bundle` (`PromotionRule` child rows supporting different targets and discounts inside one campaign), discount types (`fixed-off`, `percent-off`, `override-price`), and optional daily time-of-day Happy Hour windows (`daily_start_time`, `daily_end_time`, e.g., `10:45`–`11:30`).
   - Shared pure target-matching & discount helpers live in [matching.py](backend/apps/promotions/matching.py) and [services.py](backend/apps/promotions/services.py) (`resolve_active_customer_promo_for_product`, `evaluate_customer_discount_for_sale`).
2. **Live Customer Pricing Across Views, Orders & Telegram Captions:**
   - `ProductSerializer` exposes `promotional_price`, `effective_customer_price`, and `active_promotion` dynamically without mutating base prices; displayed consistently via [PromoPriceTag.tsx](src/components/PromoPriceTag.tsx) in **Products**, **Find Products**, **In-Shop Sales**, **Record Sale**, and **Reseller Home**.
   - `_evaluate_sale_item_financials` in [services.py](backend/apps/sales/services.py) automatically applies live customer/Happy Hour discounts across reseller sales, in-shop assisted sales, and direct shop sales, recording `PromotionApplication` snapshots cleanly.
   - `format_default_product_post_caption` ([posting.py](backend/apps/integrations/posting.py)), `formatProductPhotoCaption` ([orderCaption.ts](src/lib/orderCaption.ts)), and `buildAutoProductPostCaption` ([TelegramPostSection.tsx](src/components/TelegramPostSection.tsx)) automatically surface active Happy Hour / promo pricing in Telegram post captions without ever exposing internal buying costs.
3. **Reseller Sales Challenges & Bonus Engine (`rewards`):**
   - Added `SalesChallenge` (`weekly`, `daily`, and `single-order` timeframes; `all`, `single-product`, `products`, and `categories` / Brand / Source-Tag scopes; `bonus-points`, `multiplier` e.g. `2x`, and physical/custom `prize` rewards) and `ChallengeAchievement` (unique per `(challenge, reseller, period_key)`) plus `PointTransaction.Kind.CHALLENGE`.
   - [challenges.py](backend/apps/rewards/challenges.py) automatically updates progress and awards incremental points on completed sales (`evaluate_challenges_for_completed_sale`), reconciles bonuses safely on returns (`reverse_challenges_for_sale`), and emits pending prize alerts / fulfillment actions (`fulfill_challenge_prize`).
   - Owners manage promotions and challenges under [PromotionsPage.tsx](src/pages/owner/PromotionsPage.tsx) + [ChallengesManager.tsx](src/components/ChallengesManager.tsx) and fulfill prizes in **Promotions** or [PointsPage.tsx](src/pages/owner/PointsPage.tsx); resellers view live progress bars via [ChallengeProgressCard.tsx](src/components/ChallengeProgressCard.tsx) in [ResellerHomePage.tsx](src/pages/reseller/ResellerHomePage.tsx) and [ResellerPointsPage.tsx](src/pages/reseller/ResellerPointsPage.tsx).

### H. Phase 5: Reseller Leaderboard & Manual Sales Entry

1. **Reseller Leaderboard (`backend/apps/sales/leaderboard.py` & `src/pages/shared/LeaderboardPage.tsx`):**
   - Added `build_reseller_leaderboard()` aggregating completed sales (`revenue`, `sales_count`, `items_sold`, `manual_sales_count`) and period-earned points (`PointTransaction` `earn`, `reversal`, `challenge`, `adjustment`) plus current total point balances across `This week`, `This month`, and `All time` windows using `Coalesce(completed_at, created_at)`.
   - Supports ranking by `revenue`, `sales`, `items`, or `points` (`GET /api/v1/sales/leaderboard/?period=week|month|all&sort_by=revenue|sales|items|points`), and protects peer privacy by redacting other resellers' phone numbers and `total_commission` when viewed by a reseller while highlighting `(You)` via `is_me`.
   - Built [LeaderboardPage.tsx](src/pages/shared/LeaderboardPage.tsx) with 4 summary `StatCard`s, period pills (`This week`, `This month`, `All time`), sort selector (`Rank resellers by`), search filter, top-3 podium highlight cards, mobile stacked `ResponsiveDataCard`s, desktop `ResponsiveTable`, and `Leaderboard` navigation entries in [AppShell.tsx](src/components/AppShell.tsx) and [App.tsx](src/App.tsx) across owner, operator/staff, and reseller workspaces.
2. **Manual Sales Entry for Unposted Products (`backend/apps/sales/services.py` & `src/components/ManualSaleDialog.tsx`):**
   - Made `OrderItem.product`, `Sale.product`, and `SaleUnit.product` nullable (`null=True, blank=True`), added `Sale.is_manual = BooleanField(default=False, db_index=True)`, and guarded `.product` access across stock deduction, completion, attribution correction, returns, and `all`-scope daily/weekly/single-order challenges (`backend/apps/rewards/challenges.py`).
   - Added `create_manual_sale()` (`POST /api/v1/sales/manual-entry/`, `IsBranchStaffOrAbove`, blocking resellers with `403`) to log unposted product sales directly to a reseller (optionally backdated via `sale_date` and auto-coded `MAN-...`), creating synchronized `Order`, `OrderItem`, `DeliveryRecord`, `Sale`, `SaleUnit`, points ledger entries, `all`-scope challenge credits, `AuditLog(action='sale.manual_entry')`, and reseller notifications while bypassing inventory stock mutations.
   - Because unposted manual sales persist `product_name_snapshot`, `product_code_snapshot`, `wholesale_price`, `buying_price`, `selling_price`, `reseller_earning`, and `points_earned` on `Sale`, they flow automatically into reseller **My Activities → Sales** ([ActivitiesPage.tsx](src/pages/reseller/ActivitiesPage.tsx)), **Overview** recent sales ([OverviewPage.tsx](src/pages/owner/OverviewPage.tsx)), **Sales** ([SalesPage.tsx](src/pages/owner/SalesPage.tsx)), **Weekly Commission Reports**, **Weekly Settlements**, and the **Reseller Leaderboard**, with **Manual sale entry** triggers added in [ManualSaleDialog.tsx](src/components/ManualSaleDialog.tsx), [SalesPage.tsx](src/pages/owner/SalesPage.tsx), [ResellersPage.tsx](src/pages/owner/ResellersPage.tsx), and [LeaderboardPage.tsx](src/pages/shared/LeaderboardPage.tsx).

### I. Dynamic Telegram Chat Discovery, Chat-Not-Found Resolution & Streamlined 4-Item Order Format

1. **Automatic Channel/Group Discovery & Chat Resolution (`backend/apps/integrations/`):**
   - Added `TelegramDiscoveredChat` ([models.py](backend/apps/integrations/models.py), migration `integrations/0004_telegramdiscoveredchat.py`) populated automatically via `TelegramWebhookView` (`my_chat_member`, `channel_post`, and group updates) and on-demand `POST /api/v1/integrations/telegram/detect-chats/` (`sync_telegram_chats_for_org`, including read-only `getUpdates` scanning when webhooks are unset).
   - Added `normalize_telegram_target_candidates()` and `format_telegram_api_error()` in [telegram.py](backend/apps/integrations/telegram.py): strips `t.me/` URLs, auto-tests `-100{id}` for positive bare channel IDs, resolves saved `TelegramIdentity` recipients by `@username` or phone number, resolves org `TelegramDiscoveredChat` handles to numeric IDs, and replaces opaque `"Bad Request: chat not found"` errors with actionable instructions for invite links (`t.me/+...`), unstarted `@username`s, or missing bot channel admin rights.
   - Updated [TelegramPostSection.tsx](src/components/TelegramPostSection.tsx) and [SettingsPage.tsx](src/pages/owner/SettingsPage.tsx) with **Detect chats** and inline **Test & save** controls during product creation/editing so channels can be discovered and verified dynamically before posting.
   - Updated [SendPhotoDialog.tsx](src/components/SendPhotoDialog.tsx) with an always-available **Send directly to customer in Telegram** launcher (phone/`@username` + clipboard/share sheet + `Open Telegram DM`) alongside bot delivery (`My Telegram chat`, `Owner Telegram group`, and `Channel / Bot-linked chat`).
2. **4-Item Standard Order Format & Pickup / Delivery Field Rules:**
   - Streamlined `build_standard_order_caption()` ([orders/services.py](backend/apps/orders/services.py)), `formatOrderCaption()` ([orderCaption.ts](src/lib/orderCaption.ts)), and [StandardOrderCard.tsx](src/components/StandardOrderCard.tsx) to strictly present the 4 essential shop items: **1. Item photo** (attached/thumbnail), **2. Phone number** (delivery only), **3. Price** (collect total + breakdown of Item, Box/Packaging, and Delivery fee), and **4. Address** (delivery address or Shop pickup branch).
   - Removed customer name fields from buying, in-shop checkout, manual sale entry, and reservation dialogs ([RecordSale.tsx](src/pages/reseller/RecordSale.tsx), [InShopSalePage.tsx](src/pages/owner/InShopSalePage.tsx), [ManualSaleDialog.tsx](src/components/ManualSaleDialog.tsx), [FindProductsPage.tsx](src/pages/reseller/FindProductsPage.tsx)), removed customer phone from **Pickup** flows, and enforced **only `Customer phone` as required for Delivery** across frontend and backend (`orders/0005_alter_order_customer_name.py`, `sales/0006_alter_sale_customer_name_alter_saleunit_buyer_name.py`).

### J. Step 1 AI Integration: Multimodal Product Photo Assistant (Google Gemini Free Tier)

1. **Multimodal Provider Pipeline (`backend/apps/ai/`):**
   - Added a dedicated `apps.ai` Django app implementing direct Google Gemini REST integration (`generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`) via `requests` + `Pillow` (zero new Python dependencies) for learning and full transparency into `inlineData`, `generationConfig.responseSchema`, `x-goog-api-key` header auth, `usageMetadata` token counters, and latency telemetry.
   - Normalizes uploaded images, catalog `ProductImage` rows (`image_id`), or public `http(s)` URLs (`image_url`) to `<=1024px` RGB JPEG (max 10 MB), enforces SSRF IP/loopback filtering on URLs, enforces strict `Product.Category` enum normalization (`Watches`, `Perfumes`, `Glasses`, `Accessories`, `Other`), strips markdown code fences, never leaks `buying_price` / wholesale costs or invents prices, and automatically falls back across `gemini-3.5-flash-lite` -> `gemini-4-hydrogen` -> `gemini-3.8-flash` on `429`/`404`/`503` responses (removing deprecated `temperature` sampling fields).
2. **Governance, Rate Limiting & Auditability:**
   - Scoped both `GET /api/v1/ai/status/` and `POST /api/v1/ai/draft-product/` to `IsBranchStaffOrAbove` (blocking `reseller` callers with `403`).
   - Added DRF `ScopedRateThrottle` (`'ai': '15/minute'`, matching Google AI Studio free-tier RPM) and recorded every generation to `AuditLog(action='ai.product_draft_generated')` with `provider`, `model`, `latency_ms`, and token counts (`prompt_tokens`, `output_tokens`, `total_tokens`).
3. **Human-in-the-Loop Catalog & Bilingual Caption UI (`src/components/AiDraftAssistant.tsx`):**
   - Embedded `<AiDraftAssistant />` inside [ProductForm.tsx](src/pages/owner/ProductForm.tsx) (Add / Edit Product) and [QuickRegisterPage.tsx](src/pages/owner/QuickRegisterPage.tsx) (Quick Register) with 3 language modes (`English`, `EN + አማርኛ`, `አማርኛ`), one-click **Auto-fill with Gemini AI**, live telemetry display, **Undo** snapshot restoration, and a non-blocking setup card pointing to `https://aistudio.google.com/apikey` when `GEMINI_API_KEY` is unset.

---

## 3. Database & API Changes

### Database Models & Migrations Applied

| App | Model / Schema Change | Migration File |
| :--- | :--- | :--- |
| `accounts` | `ResellerProfile.bank_name`, `bank_account_number`, `bank_account_name` | `backend/apps/accounts/migrations/0004_resellerprofile_bank_account_name_and_more.py` |
| `organizations` | `OrganizationSettings.weekly_bonus_points`, `weekly_bonus_min_points`, `telegram_owner_group_id`, `telegram_owner_group_title` | `backend/apps/organizations/migrations/0002_organizationsettings_telegram_owner_group_id_and_more.py` |
| `organizations` | `OrganizationSettings.telegram_owner_username` (default `'Aben14i'`) | `backend/apps/organizations/migrations/0003_organizationsettings_telegram_owner_username.py` |
| `organizations` | `OrganizationSettings.telegram_posting_channel_id`, `telegram_posting_channel_title` | `backend/apps/organizations/migrations/0004_organizationsettings_telegram_posting_channel_id_and_more.py` |
| `integrations` | `ScheduledTelegramPost` (`idx_tg_post_org_status_sched`) | `backend/apps/integrations/migrations/0003_scheduledtelegrampost.py` |
| `integrations` | `TelegramDiscoveredChat` (auto-discovered bot channels & groups) | `backend/apps/integrations/migrations/0004_telegramdiscoveredchat.py` |
| `inventory` | `ProductOptionGroup`, `ProductOptionChoice` | `backend/apps/inventory/migrations/0003_productoptiongroup_productoptionchoice.py` |
| `inventory` | `ProductOptionChoice.price`, `allow_custom_price` + safe migration adding Small/Large Watch Box (`300`/`450 ETB`) defaults | `backend/apps/inventory/migrations/0004_productoptionchoice_allow_custom_price_and_more.py` |
| `inventory` | Enforce `is_required=True` on existing `Watch Packaging` groups | `backend/apps/inventory/migrations/0005_watch_packaging_required.py` |
| `inventory` | `Product.buying_price`, `selling_price`, `assigned_resellers`, `is_reseller_exclusive` + `selling_price` backfill | `backend/apps/inventory/migrations/0006_product_assigned_resellers_product_buying_price_and_more.py` |
| `inventory` | `Product.tags` (source/collection tags JSONField) | `backend/apps/inventory/migrations/0007_product_tags.py` |
| `promotions` | `Promotion` customer discount, brands/tags, Happy Hour time window + `PromotionRule` | `backend/apps/promotions/migrations/0003_promotion_brands_promotion_daily_end_time_and_more.py` |
| `rewards` | `PointTransaction.Kind.CHALLENGE`, `SalesChallenge`, `ChallengeAchievement` | `backend/apps/rewards/migrations/0003_alter_pointtransaction_kind_saleschallenge_and_more.py` |
| `orders` | `Order.sales_channel`, nullable `Order.reseller`, `Order.assisted_by`, `Order.customer_reference`, `OrderItem.selected_options`, `OrderItem.packaging_notes` | `backend/apps/orders/migrations/0002_order_assisted_by_order_customer_reference_and_more.py` |
| `orders` | `OrderItem.packaging_fee` | `backend/apps/orders/migrations/0003_orderitem_packaging_fee.py` |
| `orders` | Nullable `OrderItem.product` (`null=True, blank=True`) for unposted manual sales | `backend/apps/orders/migrations/0004_alter_orderitem_product.py` |
| `orders` | `Order.customer_name` blank/default `''` | `backend/apps/orders/migrations/0005_alter_order_customer_name.py` |
| `sales` | `Sale.order` converted to `ForeignKey`, nullable `Sale.reseller`, `sales_channel`, `assisted_by`, `customer_reference`, `additional_expense`, `expense_note`, `selected_options`, `packaging_notes` | `backend/apps/sales/migrations/0002_sale_additional_expense_sale_assisted_by_and_more.py` |
| `sales` | `Sale.packaging_fee` | `backend/apps/sales/migrations/0003_sale_packaging_fee.py` |
| `sales` | `Sale.buying_price`, `selling_price`, `owner_profit` + `SaleUnit` model & backfill | `backend/apps/sales/migrations/0004_sale_buying_price_sale_owner_profit_and_more.py` |
| `sales` | `Sale.is_manual`, nullable `Sale.product` and nullable `SaleUnit.product` for unposted manual sales | `backend/apps/sales/migrations/0005_sale_is_manual_alter_sale_product_and_more.py` |
| `sales` | `Sale.customer_name` and `SaleUnit.buyer_name` blank/default `''` | `backend/apps/sales/migrations/0006_alter_sale_customer_name_alter_saleunit_buyer_name.py` |
| `settlements` | `WeeklyCommissionReport`, `WeeklyCommissionReportItem` with `uniq_commission_report_revision` & `uniq_latest_commission_report` | `backend/apps/settlements/migrations/0002_weeklycommissionreport_weeklycommissionreportitem_and_more.py` |
| `settlements` | `WeeklyCommissionReport.Destination.OWNER_USERNAME` (`'owner-username'`) | `backend/apps/settlements/migrations/0003_alter_weeklycommissionreport_submission_destination.py` |

### New / Extended API Endpoints

- **Telegram Direct Photo Sending & Channel Detection (`/api/v1/integrations/telegram/`):**
  - `POST /api/v1/integrations/telegram/send-photo/` (`HasOrganization`) — sends a posted product/watch photo (with standardized order or product caption) via Bot API `sendPhoto` to `my-telegram`, `owner-group` (staff/owner), or a channel/bot-linked chat (resolving `@username` / phone via org `TelegramIdentity` or `TelegramDiscoveredChat` and auto-testing `-100...` prefixes cleanly).
  - `GET / POST /api/v1/integrations/telegram/detect-chats/` (`IsBranchStaffOrAbove`) — scans webhook / `getUpdates` channels & groups, tests candidate channel/group permissions, and optionally saves the owner's default posting channel or group.
- **Packaging Options (`/api/v1/product-options/`):**
  - `GET / POST / PATCH / DELETE /api/v1/product-options/` (role-filtered: resellers read active groups cleanly; owners manage configuration).
  - `POST /api/v1/product-options/seed-defaults/` (`IsOwner`) — seeds standard Watch, Perfume, Glasses, and Gift Wrapping groups.
- **In-Shop Checkout, Manual Sales, Leaderboard & Attribution Correction:**
  - `POST /api/v1/sales/in-shop-checkout/` (`IsBranchStaffOrAbove`) — atomic single/multi-item order & sale creation.
  - `POST /api/v1/sales/manual-entry/` (`IsBranchStaffOrAbove`, `403` for resellers) — logs an unposted product sale directly to a reseller (`product=None`, `is_manual=True`) without mutating stock, updating points, `all`-scope challenges, sales history, weekly commission reports, and leaderboard rankings.
  - `GET /api/v1/sales/leaderboard/` (`HasOrganization`) — ranks organization resellers across `period=week|month|all` and `sort_by=revenue|sales|items|points` with summary counters and peer privacy redaction for reseller callers.
  - `POST /api/v1/sales/{id}/correct-attribution/` (`IsOwner`) — audited sale attribution update.
  - `POST /api/v1/orders/{id}/correct-attribution/` (`IsOwner`) — audited order + linked sales attribution update.
- **Weekly Commission Reports (`/api/v1/weekly-commission-reports/`):**
  - `GET /api/v1/weekly-commission-reports/` — reseller sees own reports; owner sees organization reports with live reconciliation metrics.
  - `POST /api/v1/weekly-commission-reports/generate/` — returns/generates Monday–Sunday report (never mutates `sent` snapshots).
  - `POST /api/v1/weekly-commission-reports/{id}/submit/` — submits to `owner-username` (records `sent` + direct `https://t.me/<owner_username>?text=...` handoff), `owner-group`, `owner-private`, or `both`; returns `502` while persisting `status='failed'` on bot delivery failure; returns `409` on duplicate send.
  - `POST /api/v1/weekly-commission-reports/{id}/revise/` — creates `revision_number + 1` while archiving prior snapshot history.
  - `POST /api/v1/weekly-commission-reports/{id}/reconcile/` (`IsOwner`) — marks `matched` or `discrepancy` with audit notes.
- **Telegram Delivery Config & Checks (`/api/v1/integrations/telegram/`):**
  - `GET /api/v1/integrations/telegram/delivery-status/` — reports bot configuration, group config, channel config (`channel_configured`, `channel_id`, `channel_title`), and owner private `/start` readiness without exposing tokens.
  - `POST /api/v1/integrations/telegram/verify-group/` (`IsOwner`) — verifies `getChat` and `getChatMember` message-sending rights (`target='group'`, or `target='channel'` checking `can_post_messages`).
  - Webhook `/chatid` command inside Telegram groups — replies with the group chat ID for easy setup in Settings.
- **Scheduled Telegram Product Posts (`/api/v1/integrations/telegram/scheduled-posts/`):**
  - `GET / POST / PATCH` (`IsBranchStaffOrAbove`, resellers blocked with `403`) — lists queue (including catch-up execution of due pending posts), creates immediate (`mode='now'`) or future (`mode='scheduled'`) Telegram product posts, and edits pending/failed posts (`409 Conflict` if already sent).
  - `POST /api/v1/integrations/telegram/scheduled-posts/{id}/send-now/` — immediately publishes or retries a pending/failed post.
  - `POST /api/v1/integrations/telegram/scheduled-posts/{id}/cancel/` — cancels a pending/failed post cleanly without altering the product.
  - `POST /api/v1/integrations/telegram/scheduled-posts/process-due/` — processes all currently due pending scheduled posts on demand.
- **Promotions Targeting, Happy Hour & Sales Challenges (`/api/v1/promotions/`, `/api/v1/challenges/`, `/api/v1/challenge-achievements/`):**
  - `GET /api/v1/promotions/targeting-options/` — returns available categories, brands, and source/collection tags cleanly.
  - `GET / POST / PATCH / DELETE /api/v1/challenges/` — owner configures weekly, daily, or single-order targets and reward rules (`bonus-points`, `multiplier`, `prize`); resellers read live progress bars (`my_progress`); owners inspect team progress (`reseller_progress`).
  - `POST /api/v1/challenge-achievements/{id}/fulfill/` (`IsOwner`) — marks physical/custom challenge prizes as fulfilled and notifies the reseller.
- **User & Profile Updates:**
  - `PATCH /api/v1/auth/me/` accepts `bank_name`, `bank_account_number`, `bank_account_name`.
  - `GET /api/v1/users/?role=reseller` allows `IsBranchStaffOrAbove` read-only lookup for referring resellers while `ResellerProfileSerializer` hides bank details from non-owners.
- **AI Product Photo Assistant (`/api/v1/ai/`):**
  - `GET /api/v1/ai/status/` (`IsBranchStaffOrAbove`) — reports free-tier provider/model config status and `aistudio.google.com/apikey` setup hint without exposing secrets.
  - `POST /api/v1/ai/draft-product/` (`IsBranchStaffOrAbove`, `ScopedRateThrottle` `ai`: `15/minute`) — analyzes `image`, catalog `image_id`, or public `image_url` via Google Gemini Vision structured output (`name`, `category`, `brand`, `tags`, `description`, `telegram_caption`) and logs telemetry to `AuditLog`.

---

## 4. Telegram Configuration Requirements

1. **Environment Variables (Backend Server Only — Never in Frontend):**
   - `TELEGRAM_BOT_TOKEN`: BotFather token used for `initData` HMAC validation, group permission inspection (`getChat`, `getChatMember`), and commission report `sendMessage` calls.
   - `TELEGRAM_BOT_USERNAME`: Used to render actionable `/start` instructions when owner private delivery is not yet active.
   - `TELEGRAM_WEBHOOK_SECRET` & registered webhook endpoint (`/api/v1/integrations/telegram/webhook/`).
2. **Owner Setup Checklist in App (`Settings → Telegram Weekly Commission Delivery`):**
   - **Private Chat Delivery:** The owner must open the bot in Telegram, send `/start` in private chat, and open/sign in to the Mini App once so `TelegramIdentity` stores their `telegram_user_id` and private `chat_id` (bots cannot initiate Telegram DMs otherwise).
   - **Owner Group Delivery:** Add the bot as a member/administrator with permission to send messages in the owner Telegram group, run `/chatid` in that group (or copy the negative `-100...` group ID), paste it into **Settings → Owner Telegram Group Chat ID**, save Settings, and click **Check bot group permissions**.
   - **Channel Product Posting & Scheduling:** Add the bot as an **Administrator** of the target Telegram channel with **Post Messages** permission, enter `@channel_username` or the channel `-100...` chat ID under **Settings → Default Product Posting Channel**, save Settings, and click **Check bot channel permissions**.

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
- Observed Result after final backend edit:
  - `No changes detected` (0 pending model migrations).
  - **`47 passed, 47 warnings in 7.38s`** (`0` failed, `0` skipped) across all 10 test modules (existing suites + `backend/tests/test_production_enhancements.py` + `backend/tests/test_ai_product_draft.py`), including mocked Gemini Vision structured output (`x-goog-api-key` header check, bilingual prompt check, `AuditLog` telemetry), `429` model fallback, SSRF URL rejection, and RBAC permission enforcement.

### B. Frontend Typecheck, Lint & Production Build
- Commands: `npm run typecheck`, `npm run lint`, `npm run build`
- Observed Result after final frontend edit:
  - `tsc --noEmit -p tsconfig.app.json`: exited `0`.
  - `eslint .`: exited `0` (`0 errors, 11 warnings` — pre-existing `react-refresh/only-export-components` helper/hook warnings).
  - `vite build`: transformed `1629 modules`, built in `25.03s` (`dist/assets/index-DVdJvU4a.js 684.47 kB`, `dist/assets/index-Cn6ZVudN.css 42.92 kB`, `dist/index.html 2.14 kB`).

### C. End-to-End Headless Chromium & Telegram WebView Verification
- Script executed against live Django runserver + Vite dev server: `verify_production_workflows.py`
- Viewports & Modes Verified: Desktop (`1280x820`) and Telegram Mini App Mobile Dark Mode (`390x740` and `360x740`)
- Observed Result (`status: "ALL_PASSED"` across all 28 checks, `0` runtime console exceptions, `0` HTTP `>= 500` responses, `0` horizontal overflows):
  - `packagingTemplates`: `PASSED` (owner **Products → Packaging options** displays Small/Large Watch Box and Perfume/Glasses/Gift templates without horizontal overflow).
  - `productPricingAndResellerTag`: `PASSED` (editing **Fossil Grant Chronograph** displays live `Owner profit` `1,500 ETB` when setting `buying_price = 3,000 ETB` and tags `Primary: Selam Bekele`).
  - `productStockInHistory`: `PASSED` (opening `View & History`, logging `+2 pcs` stock-in increments total stock-in from `8 pcs` to `10 pcs` with zero overflow at `1280px`).
  - `ownerProductSendPhotoDialog`: `PASSED` (**Products → Send photo** opens Telegram-style photo + editable caption preview dialog without overflow at `1280px`).
  - `watchPackagingRequired`: `PASSED` (attempting to submit a watch sale without choosing a Watch Packaging option is rejected with `'Please select an option for "Watch Packaging".'`).
  - `dynamicPackagingEarningsDeduction`: `PASSED` (selecting `Large Watch Box` `450 ETB` + `Gift wrapped` custom numeric `200 ETB` keeps Total Sale `5,625 ETB`, shows `−650 ETB` packaging cost, and reduces Reseller commission live from `1,125 ETB` to `475 ETB`).
  - `inShopAssistedCheckout`: `PASSED` (owner **In-Shop Sales** compares products side-by-side, selects referring reseller, picks `Large Watch Box` + `Gift wrapped`, records sale atomically with attribution confirmation, verified at `1280px` and `360px`).
  - `inShopStandardOrderCard`: `PASSED` (post-checkout confirmation renders standardized `StandardOrderCard` with item photo, phone, pickup/delivery address, **Copy Order Caption**, and **Send photo** actions).
  - `ownerSettingsTelegram`: `PASSED` (**Settings → Telegram Weekly Commission Delivery** saves `Default Product Posting Channel` `@mygebeya_test`, enables **Check bot channel permissions**, and verifies `owner-settings-1280` overflow-free).
  - `aiPhotoAssistantUi`: `PASSED` (`AI Photo Assistant`, `Gemini Free Tier`, `EN + አማርኛ` toggle, `Auto-fill with Gemini AI`, and `GEMINI_API_KEY` setup hint render cleanly with zero horizontal overflow in **Edit Product** at `1280px` and **Quick Register** at `1280px` and `360px`).
  - `telegramPostScheduling`: `PASSED` (editing **Fossil Grant Chronograph** toggles **Also post to Telegram** with prefilled `@mygebeya_test`, selects **Schedule for Later → Tomorrow 9:00 AM**, verifies `Scheduled posts (1)` banner/queue modal, edits caption cleanly, cancels post into **All (1) / Cancelled**, and verifies **Quick Register** Telegram scheduler with zero overflow at `1280px` and `360px`).
  - `ownerReconciliationTab`: `PASSED` (**Weekly Settlements → Commission reports** tab renders without overflow).
  - `ownerSalesChannelVisible`: `PASSED` (**Sales** displays `In-Shop Assisted` badge, `OWNER PROFIT`, and `1,500 ETB` cleanly).
  - `ownerConfirmedOrdersStandardized`: `PASSED` (**Orders & Reservations → Confirmed orders** displays item photo, customer phone, pickup/delivery address, Copy, and Photo actions without overflow at `1280px` and `360px`).
  - `ownerInventoryProfitAndUnitHistory`: `PASSED` (**Inventory** shows `OWNER PROFIT` & `1,500 ETB`, and clicking `History` opens **Unit Sales History (1 piece)** with `Selam Bekele` and `Realized Owner Profit: 1,500 ETB`, verified at `1280px` and `360px`).
  - `ownerPromotionsAndChallenges`: `PASSED` (owner **Promotions & Challenges** creates single-product `-400 ETB` customer promo on `Noir Oud` (`Live now`) and `Daily 2 Items Sprint` (`+25 pts`), verified at `1280px` and `360px` without overflow).
  - `ownerManualSaleEntry`: `PASSED` (owner **Sales → Manual sale entry** logs unposted product sales `"Unposted Leather Strap"` for Dawit Mengistu and backdated `"Unposted Velvet Pouch"` for Selam Bekele, displaying `Unposted` / `Manual / Unposted` badges with zero overflow at `1280px`).
  - `ownerLeaderboard`: `PASSED` (owner **Leaderboard** ranks resellers across `This week`, `This month`, and `All time`, updates ranking order via `Rank: Points earned`, and displays `1 unposted` / `1 manual` cleanly at `1280px` and `360px`).
  - `resellerBankSave`: `PASSED` (Telegram Dark Mode `390px` **Profile** saves bank details via `PATCH /api/v1/auth/me/`).
  - `ownerUsernameRedirect`: `PASSED` (clicking **Send to Owner (@Aben14i)** invokes `openTelegramLink("https://t.me/Aben14i?text=...")` and marks report `Submitted via @Aben14i`).
  - `resellerWeeklyReport`: `PASSED` (`390px` and `360px` Telegram Dark Mode **Weekly Commission Report** shows `5625 - 4500 - 650 = 475` in the preview alongside saved bank account details).
  - `deliveryAreaAutoFee`: `PASSED` (`390px` **Record Sale** Step 1 removes `"Who pays the delivery fee?"`, selects `Piassa`, auto-populates `150 ETB`, and updates `Total to collect from customer` to `6,000 ETB`).
  - `resellerRecordSalePackaging`: `PASSED` (`390px` **Record Sale** hides Customer name & phone during Pickup, enforces required Watch Packaging, updates Estimated earnings dynamically from `1,350 ETB` to `1,050 ETB` for `Small Watch Box`, and requires only `Customer phone *` for Delivery).
  - `resellerOrderCreatedCardAndPhotoDialog`: `PASSED` (submitting a reseller delivery order at `390px` renders the standardized **Order ORD-... created!** card with photo, customer phone, price total `6,000 ETB`, delivery address `Bole Atlas, House 22`, **Copy Order Caption**, and opens `SendPhotoDialog` displaying **Send directly to customer in Telegram**, **Channel / Bot-linked chat**, and the clean 4-item caption).
  - `resellerProductSendPhoto`: `PASSED` (`390px` **Find Products** shows **Send photo to customer** and active promo pricing `2,000 ETB` alongside strikethrough `2,400 ETB` on `Noir Oud` without overflow).
  - `resellerPromoPricingAndChallenges`: `PASSED` (`390px` Telegram Dark Mode **My Points** & **Home** render **Active Sales Challenges** (`Daily 2 Items Sprint`, `1 / 2 items` progress bar) and **Live promotions** cleanly with zero horizontal overflow).
  - `resellerAttributedSaleAndOptions`: `PASSED` (`390px` **My Activities → Orders** & **Sales** display standardized cards with item photo, phone, delivery address, **Copy Order Caption**, `In-shop assisted sale`, `Assisted by Kidus Haile`, `5,625 ETB`, commission `475 ETB`, `+3 pts`, `Large Watch Box`, `Gift wrapped`, plus backdated manual sale `"Unposted Velvet Pouch"` with `Manual / Unposted` badge).
  - `resellerLeaderboard`: `PASSED` (`390px` and `360px` Telegram Dark Mode **Leaderboard** highlights `(You)` on Selam Bekele across `This week` and `All time`, keeps teammate phone/commission redacted, and shows zero horizontal overflow).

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
   - Add the Telegram bot as an Administrator with **Post Messages** rights in your product channel, enter `@channel_username` or `-100...` into **Settings → Default Product Posting Channel**, save, and click **Check bot channel permissions**.
   - Ensure the owner has sent `/start` once to the bot in private chat so private report delivery is ready.
4. **Scheduled Post Execution in Production:**
   - Due scheduled Telegram posts run automatically every 30 seconds via the web server background scheduler (`IntegrationsConfig.ready()`) and on catch-up when opening **Scheduled posts**. If needed as an external cron/one-off sweep, run `python manage.py process_scheduled_telegram_posts`.
5. **Enable Google Gemini Free-Tier AI Photo Assistant:**
   - Create a free API key at `https://aistudio.google.com/apikey` and set `GEMINI_API_KEY=<your-key>` (default `GEMINI_MODEL=gemini-3.5-flash-lite`, fallback `gemini-4-hydrogen,gemini-3.8-flash`) in `backend/.env` and Dokploy backend environment variables. (Automated test runs intentionally execute with mocked Gemini HTTP responses so CI stays deterministic with `GEMINI_API_KEY` unset.)
