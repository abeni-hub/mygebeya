# Page-by-Page Test Report

> **Note**: Because `node_modules/` is not installed and `src/` is a mock-data prototype without backend wiring (BUG-008), live browser rendering and E2E page tests are **BLOCKED**. Below is the static code audit of all 23 existing pages in `src/pages/` mapped against backend readiness.

| Page Component | Role(s) | Live Browser Test | Backend API Readiness | Notes |
|---|---|---|---|---|
| `OverviewPage.tsx` | Owner | BLOCKED (mock) | Ready (`/sales/`, `/products/`, `/settlements/`) | Reads mock `store.tsx` |
| `QuickRegisterPage.tsx` | Owner, Operator, Staff | BLOCKED (mock) | Ready (`POST /products/`, `presign/`, `confirm/`) | Matches `ProductCreateInputSerializer` |
| `ProductsPage.tsx` & `ProductForm.tsx` | Owner, Operator | BLOCKED (mock) | Ready (`/products/`, `/product-images/`) | Needs R2 presigned upload wiring |
| `InventoryPage.tsx` | Owner, Operator, Staff | BLOCKED (mock) | Ready (`/stock-batches/`, `/stock-movements/`) | Needs API wiring |
| `BranchesPage.tsx` | Owner, Operator, Staff | BLOCKED (mock) | Ready (`/branches/`, `/stock-transfers/`) | Needs API wiring |
| `OrdersPage.tsx` | Owner, Operator | BLOCKED (mock) | Ready (`/reservations/`, `/orders/`) | Needs API wiring |
| `SalesPage.tsx` | Owner | BLOCKED (mock) | Ready (`/sales/`) | Needs API wiring |
| `DeliveryPage.tsx` | Owner | BLOCKED (mock) | Ready (`/delivery/`, `/delivery-locations/`) | Needs API wiring |
| `ResellersPage.tsx` | Owner | BLOCKED (mock) | Ready (`/users/?role=reseller`) | Needs API wiring |
| `PromotionsPage.tsx` | Owner | BLOCKED (mock) | Ready (`/promotions/`) | Needs API wiring |
| `PointsPage.tsx` | Owner | BLOCKED (mock) | Ready (`/points/`, `/rewards/`) | Needs API wiring |
| `SettlementsPage.tsx` | Owner | BLOCKED (mock) | Ready (`/settlements/`, `/adjustments/`) | Needs API wiring |
| `SettingsPage.tsx` | Owner, Operator | BLOCKED (mock) | Ready (`/organizations/settings/`) | Needs API wiring |
| `FindProductsPage.tsx` | Reseller | BLOCKED (mock) | Ready (`/products/`) | Needs API wiring |
| `RecordSale.tsx` | Reseller | BLOCKED (mock) | Ready (`POST /sales/`) | Needs API wiring |
| `ResellerHomePage.tsx`, `ActivitiesPage.tsx`, `EarningsPage.tsx`, `ResellerPointsPage.tsx`, `WeeklyReportsPage.tsx`, `ProfilePage.tsx` | Reseller | BLOCKED (mock) | Ready (`/sales/`, `/points/`, `/settlements/`, `/auth/me/`) | Needs API wiring |
| `NotificationsPage.tsx` | All | BLOCKED (mock) | Ready (`/notifications/`) | Needs API wiring |
