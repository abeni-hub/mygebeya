# Security Plan

## 1. Authentication & Token Lifecycle
- Custom `User` model (`accounts.User`) with Argon2/PBKDF2 password hashing.
- JWT via `djangorestframework-simplejwt`:
  - Short-lived access tokens (15–30 min in prod).
  - Rotating refresh tokens with blacklist on logout (`rest_framework_simplejwt.token_blacklist`).
  - Deactivated users (`is_active=False`) are rejected at authentication and permission checks.

## 2. Authorization & Scoping
- **RBAC**: `IsOwner`, `IsStockOperatorOrOwner`, `IsBranchStaffOrAbove`, `IsReseller`.
- **Object-Level Scoping**:
  - Every query is scoped to `request.user.organization`.
  - `reseller` can only view/modify their own reservations, orders, sales, points, settlements, and notifications; `wholesale_price` is visible as product wholesale price, while `reseller_earning`, `owner_due`, and `points_earned` are strictly server-computed.
  - `branch-staff` can only mutate stock/transfers for branches where they hold an active `BranchMembership`.
  - `stock-operator` cannot access financial settlements, adjustments, or user role management.

## 3. Input, Upload & API Hardening
- Strict DRF serializer validation; `DecimalField` for all money.
- Cloudflare R2 direct upload: backend validates MIME type (`image/jpeg`, `image/png`, `image/webp`) and max file size before issuing a short-lived presigned PUT URL with unique UUID key; never exposes `R2_SECRET_ACCESS_KEY`.
- Throttling on login/password-reset endpoints (`AnonRateThrottle`, `ScopedRateThrottle`).
- CORS restricted via `CORS_ALLOWED_ORIGINS` env var.
- Immutable `AuditLog` (no PUT/PATCH/DELETE endpoints).
- Telegram WebApp `initData` verified using HMAC-SHA256 with bot token and `auth_date` freshness check.
