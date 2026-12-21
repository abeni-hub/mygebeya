# Responsive UI/UX & CRUD QA Report

**Project:** MyGebeya (Wholesale & Reseller Inventory Management Platform — React 18 + TypeScript + Vite + Django REST Framework + Telegram Mini App)  
**Test Date:** 2026-12-21  
**Allowed Statuses Used:** `PASSED`, `FAILED`, `FIXED AND RETESTED`, `BLOCKED`, `NOT TESTED`

---

## 1. Test Scope & Environment

### Viewports Verified Live in Headless Chromium (`Chrome CDP`)
- **Mobile:** `320x568`, `360x640`, `375x667`, `390x844`, `430x932`
- **Tablet:** `768x1024`
- **Desktop:** `1024x768`, `1280x800`, `1440x900`

### Automated Suites Executed After Final Source Edits
1. **Frontend Static & Build Verification:** `npm run typecheck`, `npm run lint`, `npm run build` — **PASSED** (`tsc` 0 errors, `eslint` 0 errors / 5 pre-existing `react-refresh/only-export-components` warnings, `vite build` clean in `4.77s`).
2. **Backend Lint, Migrations & Pytest Suite:** `python -m ruff check --select F,B .`, `python manage.py makemigrations --check --dry-run`, `python -m pytest` — **PASSED** (`29 passed`, `0` migration drift, `0` ruff errors).
3. **Full Headless Chrome Responsive, CRUD & Telegram WebView Audit (`browser_audit.py`):** **PASSED** across all 14 Owner pages, all 9 Reseller pages, Login/Registration screens across all 9 viewports, 16 interactive CRUD flows, and simulated Telegram WebView (`375x667`) against a live Django server seeded via `manage.py seed_demo`.

---

## 2. Overlapping, Overflow, Clipping & Functional Root Causes Fixed

| Issue Identified | Affected Components / Pages | Actual Root Cause | Fix Applied | Status |
|---|---|---|---|---|
| Horizontal overflow & clipped tables on 320px–768px | `AppShell.tsx`, `index.css`, `ui.tsx` | Flex main wrapper `flex-1 lg:pl-64` and `<main>` lacked `min-w-0`, allowing wide tables and grids to expand past viewport width; sticky `<header>` (`z-20`) overlapped dropdowns/content without `overflow-x: clip` and safe-area variables (`--tg-safe-*`, `--mobile-nav-height`). | Added `min-w-0` on flex containers and `<main>`, `overflow-x: clip` on `html`/`body`, Telegram safe-area CSS custom properties, `--mobile-nav-height`, bounded `AccountMenu` width (`max-w-[calc(100vw-1.5rem)]`), raised header to `z-30`, constrained bottom nav labels cleanly. | `FIXED AND RETESTED` |
| Sticky action bar trapped offscreen on mobile (`QuickRegisterPage`) | `index.css` (`.animate-fade-up`), `QuickRegisterPage.tsx` | `@keyframes fadeUp` animated `transform: translateY(0)` with `fill-mode: both`, establishing a CSS transform containing block that trapped `position: fixed` bottom bar (`sr.bottom=1410 > nr.top=504`). | Replaced `@keyframes fadeUp` with `opacity`-only transition (`0` to `1`) in `src/index.css` and anchored sticky bar to `bottom-[var(--mobile-nav-height)] lg:bottom-0`. | `FIXED AND RETESTED` |
| Modals overflowing mobile screens, hidden save buttons, & broken background scroll lock | `Dialog.tsx`, `ProductForm.tsx`, all CRUD forms | Modal body scrolling conflicted with page scroll; nested confirmation dialogs unlocked body scroll prematurely on close; action buttons scrolled below fold or behind mobile virtual keyboards. | Added ref-counted `openDialogLocks`, `nested?: boolean` (`z-[60]` vs `z-50`), `max-h-[92dvh] sm:max-h-[90dvh]`, pinned `footer` prop with `--tg-safe-bottom`, plus reusable `ResponsiveModal`, `ResponsiveDrawer`, `FormSection`, `FormActions`, `ConfirmDeleteDialog`. | `FIXED AND RETESTED` |
| UI wiped into full-page skeletons after CRUD saves, unmounting active views | `src/lib/store.tsx` (`loadWorkspaceData`, `refreshData`) | `loadWorkspaceData` unconditionally called `setInitialLoading(true)` on every `refreshData()` after any save/edit/delete, flashing `ProductsPage`, `OverviewPage`, and others back to loading skeletons. | Tracked initial load per user via `loadedUserIdRef` and added `showSkeleton = true` flag (`refreshData` passes `false`). | `FIXED AND RETESTED` |
| Product multi-image primary & order lost; multi-branch stock overwritten on edit | `api.ts`, `store.tsx`, `ImageUploadGallery.tsx`, `ProductForm.tsx` | `uploadProductPhoto` discarded created UUID; `saveProduct` never invoked reorder/set-primary endpoints; Edit form only kept 1 branch stock input (`branchStock[0]`), zeroing or dropping other branches. | Created reusable `ImageUploadGallery` with primary selection, touch reorder controls (`Move left`/`Move right`), angle selector, and removal; synced `reorderProductImages`, `setPrimaryProductImage`, image deletions, angle patches, and per-branch stock adjustments (`POST /stock-movements/adjust/`). | `FIXED AND RETESTED` |
| Promotion tier rows overflowing 320px dialog width & dropped rapid edits | `PromotionsPage.tsx` | Tier inputs (`minQty`, `maxQty`, `discount`, trash button) sat in one unwrapped `flex` row exceeding `320px`; `setForm({ ...form, ... })` lost fields on rapid clicks before commit. | Switched tier rows to `grid-cols-[1fr_auto_1fr] sm:flex` responsive layout and converted form updates to functional `setForm((prev) => ...)` updaters. | `FIXED AND RETESTED` |
| Destructive or unconfirmed actions & missing mobile cards across tables | `InventoryPage`, `BranchesPage`, `OrdersPage`, `SalesPage`, `DeliveryPage`, `ResellersPage`, `PromotionsPage`, `PointsPage`, `SettlementsPage`, `WeeklyReportsPage`, `ProfilePage` | Wide tables overflowed mobile; product archive, branch deactivate, reseller deactivate, order cancel, zone/promo/reward deletion, settlement approval, and Telegram unlink lacked consistent `ConfirmDeleteDialog` checks; async handlers lacked `catch` or double-submit locks. | Added `md:hidden` `ResponsiveDataCard` views alongside desktop tables, fixed `InventoryPage` `<td colSpan={10}>`, mapped product UUIDs to product names in `SettlementsPage`/`WeeklyReportsPage`, guarded all deletions/deactivations/approvals with `ConfirmDeleteDialog`, and added `saving`/`busyId` locks + error `catch` handlers. | `FIXED AND RETESTED` |
| Settlement generate button enabled on empty weeks & threw unhandled promise | `SettlementsPage.tsx` | `Generate draft settlement` remained enabled with 0 sales (`400 Bad Request` on submit) and threw `Uncaught (in promise)` due to missing `catch`. | Disabled button when `previewLines.length === 0` (`disabled={saving || previewLines.length === 0}`) and added error catch handling. | `FIXED AND RETESTED` |
| API rate limit `429 Too Many Requests` under consecutive CRUD refreshes | `backend/config/settings/base.py` | Default `user` throttle `300/minute` exhausted quickly because each workspace refresh issues parallel paginated list requests (~17 endpoints). | Raised `DEFAULT_THROTTLE_RATES['user']` from `'300/minute'` to `'1200/minute'` while keeping `'anon': '60/minute'` and `'auth': '15/minute'`. | `FIXED AND RETESTED` |
| Delivery status dropdown rejected with `Uncaught (in promise)` on error | `DeliveryPage.tsx` | `updateStatus` had no `try/catch` around `updateSaleDelivery`. | Wrapped `updateStatus` in `try/catch` (errors surfaced via store toast without unhandled rejection). | `FIXED AND RETESTED` |
| Telegram Mini App login prefill overridden by stale browser cache | `LoginScreen.tsx` | `useEffect` ran `setIdentifier((prev) => prev || handle)`, preserving a previously cached email/phone instead of the active Telegram `@username`. | Added `touchedId` state so an active `telegramPrefill.username` takes precedence over stale `localStorage` until the user manually edits the field. | `FIXED AND RETESTED` |
| Product gallery slide sizing & tab overflows on 320px | `FindProductsPage.tsx`, `ActivitiesPage.tsx`, `RecordSale.tsx`, `OrdersPage.tsx` | `SwipeableGallery` images risked shrinking or overflowing flex track; 3-tab/4-step bars clipped at `320px`. | Enforced `basis-full w-full h-full` on slides, `grid-cols-3` / `grid-cols-2` / compact `grid-cols-4` tab & step headers, wrapping summary badges. | `FIXED AND RETESTED` |

---

## 3. Page-by-Page Responsive Audit (`320px` – `1440px`)

### Shared Entry & Shells
| Screen / Component | Viewports Tested | Overlap / Overflow Issues | Status |
|---|---|---|---|
| `LoginScreen` (Sign in & New reseller tabs) | `320x568`, `375x667`, `768x1024`, `1280x800` | None after prefill fix | `FIXED AND RETESTED` |
| `AppShell` (Sidebar, Top Header, AccountMenu, Mobile Drawer, Bottom Nav) | All 9 viewports | Horizontal overflow fixed via `min-w-0` and dropdown bounds | `FIXED AND RETESTED` |

### Owner / Staff Workspace (`owner@aurora.et`)
| Page | Viewports Tested | Result |
|---|---|---|
| Overview | `320x568` .. `1440x900` (all 9) | `PASSED` |
| Quick Register | `320x568` .. `1440x900` (all 9) | `FIXED AND RETESTED` |
| Products | `320x568` .. `1440x900` (all 9) | `FIXED AND RETESTED` |
| Inventory | `320x568` .. `1440x900` (all 9) | `FIXED AND RETESTED` |
| Branches & Stock | `320x568` .. `1440x900` (all 9) | `FIXED AND RETESTED` |
| Orders & Reservations | `320x568` .. `1440x900` (all 9) | `FIXED AND RETESTED` |
| Sales | `320x568` .. `1440x900` (all 9) | `FIXED AND RETESTED` |
| Resellers | `320x568` .. `1440x900` (all 9) | `FIXED AND RETESTED` |
| Delivery Fees | `320x568` .. `1440x900` (all 9) | `FIXED AND RETESTED` |
| Promotions | `320x568` .. `1440x900` (all 9) | `FIXED AND RETESTED` |
| Points & Rewards | `320x568` .. `1440x900` (all 9) | `FIXED AND RETESTED` |
| Weekly Settlements | `320x568` .. `1440x900` (all 9) | `FIXED AND RETESTED` |
| Notifications | `320x568` .. `1440x900` (all 9) | `PASSED` |
| Settings | `320x568` .. `1440x900` (all 9) | `FIXED AND RETESTED` |

### Reseller Workspace (`selam@reseller.et`)
| Page | Viewports Tested | Result |
|---|---|---|
| Home | `320x568` .. `1440x900` (all 9) | `PASSED` |
| Find Products | `320x568` .. `1440x900` (all 9) | `FIXED AND RETESTED` |
| Record Sale | `320x568` .. `1440x900` (all 9) | `FIXED AND RETESTED` |
| My Activities | `320x568` .. `1440x900` (all 9) | `FIXED AND RETESTED` |
| My Earnings | `320x568` .. `1440x900` (all 9) | `FIXED AND RETESTED` |
| My Points | `320x568` .. `1440x900` (all 9) | `FIXED AND RETESTED` |
| Weekly Reports | `320x568` .. `1440x900` (all 9) | `FIXED AND RETESTED` |
| Notifications | `320x568` .. `1440x900` (all 9) | `PASSED` |
| Profile | `320x568` .. `1440x900` (all 9) | `FIXED AND RETESTED` |

---

## 4. CRUD & Functional Integration Results

| Workflow Tested | Tested Viewports | Verification Details | Status |
|---|---|---|---|
| Create Product + Multi-Image Primary & Reorder | `320x568`, `375x667`, `1280x800` | Added 2 photos, switched primary image, reordered gallery left/right, persisted via `/products/`, `/product-images/`, `/product-images/reorder/`, `/product-images/{id}/set-primary/`. | `FIXED AND RETESTED` |
| Quick Stock Update Modal | `320x568` | Updated product stock count inside `Update stock` modal (`Save stock`) and persisted cleanly. | `PASSED` |
| View Product Detail & Edit Product | `320x568`, `375x667`, `1280x800` | Verified gallery, stats wrapping, Edit transition from detail footer, updated catalog title (`PATCH`), persisted cleanly. | `FIXED AND RETESTED` |
| Archive Product (Non-destructive Confirm Dialog) | `320x568` | Verified `ConfirmDeleteDialog` wording, confirmed archival (`DELETE` archival endpoint), list refreshed cleanly. | `PASSED` |
| Edit Inventory Inline on Mobile | `375x667` | Edited quantity inside mobile `ResponsiveDataCard` and saved (`Save` button reset disabled state cleanly). | `FIXED AND RETESTED` |
| Branches Create, Stock Arrival, Transfer & Deactivate | `320x568`, `1280x800` | Created `QA North Branch`, recorded `+3` unit arrival, submitted transfer request, deactivated branch via `ConfirmDeleteDialog`. | `FIXED AND RETESTED` |
| Create, Edit & Deactivate Reseller | `320x568`, `1280x800` | Created `QA Reseller User`, edited town to `CMC`, deactivated via `ConfirmDeleteDialog` while preserving historical records. | `FIXED AND RETESTED` |
| Promotions Create, 320px Tiers & Delete | `320x568`, `375x667`, `1280x800` | Verified tier rows no longer overflow `320px`; created & deleted `QA Promo Test` via `ConfirmDeleteDialog`. | `FIXED AND RETESTED` |
| Points Reward Create & Confirm Delete | `320x568` | Created `QA Gift Reward` and deleted via `ConfirmDeleteDialog` with zero `429` or state desync. | `FIXED AND RETESTED` |
| Delivery Zone Create & Confirm Delete | `375x667` | Created & deleted `QA Test Zone` via `ConfirmDeleteDialog`. | `PASSED` |
| Reseller Product Detail, Reservation & 4-Step Sale | `320x568` | Opened gallery modal, completed all 4 wizard steps (`RecordSale`), and submitted a customer reservation (`Send request`). | `FIXED AND RETESTED` |
| Owner Reservation Approval & Confirmed Orders | `320x568` | Switched tabs, approved incoming reseller reservation, inspected `Cancel order` confirm dialog without destructive side effects. | `PASSED` |
| Weekly Settlements Empty Guard, Draft Generation & Approval | `320x568` | Verified empty-week button is disabled; after sale creation, generated draft settlement (`POST /settlements/generate/`) and approved via `ConfirmDeleteDialog`. | `FIXED AND RETESTED` |
| Live Delivery Status Update | `320x568` | Transitioned live delivery record to `in-transit` (`POST /sales/{id}/delivery-status/`). | `FIXED AND RETESTED` |
| Telegram Mini App WebView Simulation | `375x667` | Verified safe-area CSS insets (`top: 24`, `bottom: 34`), HMAC-signed `initData`, unlinked probe fallback, `@tg_new_partner` prefill overriding stale `localStorage`, self-registration pending-approval redirect back to `@tg_new_partner` Sign in. | `FIXED AND RETESTED` |

---

## 5. Desktop vs Mobile & Telegram WebView Notes

- **Desktop (`1024px`–`1440px`):** Fixed sidebar (`lg:pl-64`) aligns cleanly beside fluid cards and data tables (`overflow-x-auto`), two-column `FormSection` layouts organize `ProductForm`, and dialog footers remain pinned inside `max-h-[90dvh]`.
- **Mobile (`320px`–`430px`) & Tablet (`768px`):** Bottom nav respects `--mobile-nav-height` and `--tg-safe-bottom`; sticky forms anchor cleanly above the bottom nav; wide operational tables switch to single-column `ResponsiveDataCard` layouts below `md`; forms collapse cleanly to single columns (`grid-cols-1 sm:grid-cols-2`).
- **Telegram WebView Emulation:** Tested via Chromium mobile emulation injecting HMAC-signed `initData`, `safeAreaInset`, `contentSafeAreaInset`, `colorScheme`, `viewportHeight`, `BackButton`, and `MainButton`.
  - **Expected Network Note:** On initial Mini App launch for an unregistered Telegram user (`@tg_new_partner`), `POST /api/v1/auth/telegram/` intentionally returns HTTP `403` (`telegram_not_linked`), transitioning cleanly to the registration/linking UI. No unexpected HTTP `4xx`/`5xx` occurred (`failed_requests: []`).
  - **Test Harness Console Note:** In the CDP emulation run, `https://telegram.org/js/telegram-web-app.js` logged one harness-specific error (`Uncaught TypeError: Cannot read properties of undefined (reading 'sessionStorageGet')`) because the Playwright/CDP stub froze `window.Telegram` without `window.Telegram.Utils`. Application code produced zero runtime or console errors.

---

## 6. Remaining Items, Blocked & Not Tested

| Item / Area | Status | Notes |
|---|---|---|
| Physical Telegram Android, Telegram iOS & Telegram Desktop Native Clients | `BLOCKED` | No physical mobile device, iOS Simulator, or live Telegram Desktop WebView container is attached in this local Windows CLI environment; verified instead via headless Chromium mobile emulation + Telegram WebApp SDK injection and backend HMAC tests (`test_telegram_mini_app.py`). |
| Live Contabo / Dokploy Production Smoke Test after UI Overhaul | `NOT TESTED` | Local Chromium verification + Django/Vite build checks passed after final edits; production Dokploy containers will reflect these UI updates once pulled and redeployed from GitHub. |
| Cloudflare R2 Live Multipart Image Upload | `BLOCKED` | Requires live R2 credentials/network in test env; covered via backend R2 presign/confirm unit tests (`test_r2_presigned_upload_and_confirm_and_reject_invalid_mime`) and sample/local image flows in Chromium. |
| Settlement Partial Payment Recording UI Submission | `NOT TESTED` | Tested in backend `test_weekly_settlement_partial_payment_and_duplicate_prevention` and `SettlementsPage` layout/generate/approve flows in Chrome; submitting the `Record payment` modal itself inside Chromium was not scripted separately after approval. |
| React Refresh ESLint Warnings (5 pre-existing) | `PASSED` (non-blocking) | `store.tsx` (4 warnings) and `ProductForm.tsx` (1 warning) emit `react-refresh/only-export-components` warnings (`0` errors, `vite build` succeeds). |
