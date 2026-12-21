# Security Audit Report

## 1. Controls Verified
- **Authentication**: Custom `User` model, PBKDF2/Argon2 password hashing, JWT access/refresh with `ROTATE_REFRESH_TOKENS=True`, `BLACKLIST_AFTER_ROTATION=True`, and deactivated-account rejection (`test_deactivated_user_cannot_login`).
- **Rate Limiting**: `AnonRateThrottle` (60/min), `UserRateThrottle` (300/min), `ScopedRateThrottle` on `login`, `refresh`, and `password-reset` (`auth`: 15/min).
- **Server-Side Financials**: `wholesale_price`, `reseller_earning`, `owner_due`, `points_earned`, and `promotion_discount` are computed exclusively on the server (`SaleSerializer` has `read_only_fields = fields`).
- **File Upload Hardening**: R2 presigned URLs validate MIME types (`image/jpeg`, `image/png`, `image/webp`) and max file size; secret keys are never exposed.
- **Telegram Verification**: `verify_telegram_webapp_init_data` enforces HMAC-SHA256 signature + `auth_date` freshness and blocks account takeover (`409 Conflict`).

## 2. Vulnerabilities Found & Fixed
- **BUG-001 (High)**: Cross-organization IDOR in `BranchMembershipSerializer` — fixed & regression tested.
- **BUG-003 (Critical)**: Cross-reseller IDOR in `OrderViewSet.create` (converting another reseller's reservation) — fixed & regression tested.
- **BUG-004 (Critical)**: Mass assignment / unsafe `PATCH`/`DELETE` on `OrderViewSet` — fixed by restricting to `CreateModelMixin + ReadOnlyModelViewSet`.
- **BUG-005 (High)**: `DELETE` enabled on historical `SaleViewSet` & unvalidated `actual_fee` in `fail_delivery` and `DeliveryRecordViewSet.update_fee` — fixed & regression tested.
- **BUG-007 (High)**: Cross-organization IDOR in `FinancialAdjustmentSerializer` — fixed & regression tested.
