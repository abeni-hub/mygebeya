# API Design (`/api/v1/`)

## 1. Conventions
- Base prefix: `/api/v1/`
- OpenAPI schema & Swagger UI: `/api/schema/` and `/api/docs/`
- Authentication: `Authorization: Bearer <access_token>` (SimpleJWT)
- Pagination: `PageNumberPagination` (`page`, `page_size`, max 100)
- Error envelope: `{ "detail": "...", "code": "...", "errors": {...} }`
- Frontend mapping: Endpoints expose clear JSON fields matching `src/types.ts` (e.g. `wholesale_price`, `branch_stock`, `stock_mode`, `delivery_fee_payer`, `week_key`).

## 2. Endpoint Groups

| Group | Base Path | Key Operations |
|---|---|---|
| Auth | `/api/v1/auth/` | `login/`, `refresh/`, `logout/`, `me/`, `change-password/`, `password-reset/` |
| Users & Resellers | `/api/v1/users/` | User CRUD (owner), role assignment, reseller list/profile |
| Organizations | `/api/v1/organizations/` | Org detail, settings (`AppSettings`) |
| Branches | `/api/v1/branches/`, `/api/v1/branch-memberships/` | Branch CRUD, activate/deactivate, staff assignment |
| Products & Images | `/api/v1/products/`, `/api/v1/product-images/` | Quick register, search/filter, similar-check, presigned R2 upload URL, confirm upload, reorder, set primary |
| Inventory | `/api/v1/stock-batches/`, `/api/v1/stock-movements/`, `/api/v1/stock-transfers/` | Receive stock, adjust stock, transfer request/approve/dispatch/receive/cancel |
| Reservations & Orders | `/api/v1/reservations/`, `/api/v1/orders/`, `/api/v1/interests/` | Interest log, reserve, approve/reject/cancel, order lifecycle |
| Sales & Returns | `/api/v1/sales/` | Create sale, complete sale, record return & inspection |
| Delivery | `/api/v1/delivery/`, `/api/v1/delivery-locations/` | Zone CRUD, delivery status update, actual fee adjustment |
| Promotions | `/api/v1/promotions/` | Promotion & tier CRUD, active promos |
| Points & Rewards | `/api/v1/points/`, `/api/v1/rewards/` | Point balance & ledger, manual adjustment, reward redemption |
| Settlements | `/api/v1/settlements/`, `/api/v1/adjustments/` | Generate period, approve, record payment, financial adjustments |
| Notifications | `/api/v1/notifications/` | List role-scoped notifications, mark read, mark all read |
| Integrations | `/api/v1/integrations/telegram/` | Verify WebApp `initData`, link Telegram identity |
| Audit | `/api/v1/audit/` | Read-only audit log (owner only) |
