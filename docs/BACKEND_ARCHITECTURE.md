# Backend Architecture — Multi-Branch Wholesale & Reseller Platform

## 1. System Overview
The backend is a modular **Django 5.2 + Django REST Framework (DRF)** application backed by **PostgreSQL** (with SQLite supported only for lightweight local smoke runs; critical concurrency and constraint tests target PostgreSQL). It replaces a manual Telegram workflow and powers the existing React + TypeScript frontend (`src/`) as well as future Telegram Bot / Mini App clients.

## 2. Project Layout
```
backend/
  manage.py
  requirements/
    base.txt
    dev.txt
    prod.txt
  config/
    settings/
      base.py
      development.py
      production.py
      test.py
    urls.py
    asgi.py
    wsgi.py
  apps/
    common/          # Base models, pagination, exceptions, permissions, utils
    accounts/        # Custom User, JWT auth, roles, password reset/change
    organizations/   # Organization, OrganizationSettings (AppSettings mapping)
    branches/        # Branch, BranchMembership, BranchSettings
    inventory/       # Product, ProductImage, StockBatch, BranchStock, StockMovement, StockTransfer
    orders/          # CustomerInterest, Reservation, Order, OrderItem
    sales/           # Sale, SaleReturn, financial calculation services
    delivery/        # DeliveryZone, DeliveryRecord
    promotions/      # Promotion, DiscountTier, PromotionApplication
    rewards/         # PointTransaction (ledger), Reward, RewardRedemption
    settlements/     # SettlementPeriod, ResellerSettlement, SettlementItem, SettlementPayment, FinancialAdjustment
    notifications/   # Notification model and dispatch service
    integrations/    # Cloudflare R2 presigned storage + Telegram WebApp/Bot identity linking
    audit/           # Immutable AuditLog model and audit service
```

## 3. Architectural Principles
1. **Service-Layer Business Logic**: Views and serializers remain thin. All state transitions, stock mutations, financial calculations, point ledger writes, and settlement generations live in `services/` modules wrapped in `transaction.atomic()` with `select_for_update()` where contention exists.
2. **Selector Pattern**: Read-heavy queries (catalogue search, branch availability, settlement statements) live in `selectors.py` using `select_related`, `prefetch_related`, and database aggregations to prevent N+1 queries.
3. **Frontend Compatibility**: All API responses expose fields matching `src/types.ts` (using camelCase or documented snake_case-to-camelCase mapping via `djangorestframework-camel-case` / explicit serializer fields—we use explicit DRF serializers with clean snake_case JSON and a documented TypeScript mapping, or camelCase where matching `src/types.ts`; see `API_DESIGN.md`).
4. **Simple, Fast Stock Operator Flow**: Creating a product requires only `name`, `category`, `wholesale_price`, `points`, `branch_id`, and `quantity` (or `availability-only`). Brand, model, variant, and barcode are optional, and similar products trigger non-blocking duplicate warnings rather than forced merges.
5. **External Media Storage**: Product images are stored in **Cloudflare R2** via presigned direct-upload URLs. PostgreSQL stores only object keys, dimensions, MIME type, angle, and display order.
6. **Shared Hosting vs. VPS Readiness**: No hard runtime dependency on Redis or Celery. Reservation expiration and periodic tasks are implemented as idempotent Django management commands (`expire_reservations`) runnable via cron or VPS systemd timers.
