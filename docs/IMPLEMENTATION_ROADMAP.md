# Implementation Roadmap

- **Phase 1 — Foundation**: `backend/` Django 5.2 project, split settings (`base`, `development`, `production`, `test`), `common`, `accounts`, `organizations`, `branches`, migrations, auth & RBAC tests.
- **Phase 2 — Products & R2 Images**: `inventory` (`Product`, `ProductImage`, `StockBatch`), R2 presigned storage adapter + mock test adapter, quick-register & search APIs, tests.
- **Phase 3 — Inventory & Branch Transfers**: `BranchStock`, `StockMovement`, `StockTransfer` workflow (request, approve, dispatch, partial/full receive, cancel), tests.
- **Phase 4 — Reservations & Orders**: `CustomerInterest`, `Reservation` (manual/auto policy, expiration command, `select_for_update`), `Order` & `OrderItem`, concurrency tests.
- **Phase 5 — Sales, Delivery & Returns**: `DeliveryZone`, `DeliveryRecord`, `Sale` (server-side financial calculations), `SaleReturn` (physical inspection + stock restoration), tests.
- **Phase 6 — Promotions & Rewards**: `Promotion`, `DiscountTier`, `PromotionApplication`, `PointTransaction` ledger, `Reward`, `RewardRedemption`, tests.
- **Phase 7 — Settlements & Audit**: `Settlement`, `SettlementLine`, `SettlementItem`, `SettlementPayment`, `FinancialAdjustment`, `AuditLog`, tests.
- **Phase 8 — Notifications & Telegram**: `Notification`, `TelegramIdentity` with HMAC `initData` verification, tests.
- **Phase 9 — Final QA & Deployment**: OpenAPI schema check, full pytest suite, `.env.example`, `DEPLOYMENT.md` (Yegara shared hosting vs VPS + R2).
