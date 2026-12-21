# API Integration Report

## 1. Frontend-to-Backend Integration Status
Inspection of `src/` (`Select-String` for `fetch(`, `axios`, `/api/v1`) confirmed **0 live API calls** in the frontend. `src/lib/store.tsx` initializes state from `src/data/{products,resellers,ops,orders,branches}.ts` and simulates async loading with `setTimeout(..., 900)`.

## 2. Backend Endpoint Verification Matrix
All backend endpoints under `/api/v1/` were tested via DRF `APIClient` in `backend/tests/`:
- `POST /api/v1/auth/login/`, `refresh/`, `logout/`, `GET/PATCH me/`, `change-password/`, `password-reset/`: **PASS**
- `GET/POST /api/v1/users/`, `activate/`, `deactivate/`: **PASS**
- `GET/PATCH /api/v1/organizations/current/`, `settings/`: **PASS**
- `GET/POST /api/v1/branches/`, `activate/`, `deactivate/`, `/api/v1/branch-memberships/`: **PASS**
- `GET/POST /api/v1/products/`, `/api/v1/product-images/{presign,confirm,set-primary,reorder}/`: **PASS**
- `GET/POST /api/v1/stock-batches/receive/`, `/api/v1/stock-movements/adjust/`, `/api/v1/stock-transfers/{approve,dispatch,receive,cancel}/`: **PASS**
- `GET/POST /api/v1/interests/`, `/api/v1/reservations/{approve,reject,cancel}/`, `/api/v1/orders/`: **PASS**
- `GET/POST /api/v1/sales/{complete,fail-delivery,return}/`, `/api/v1/delivery/`, `/api/v1/delivery-locations/`: **PASS**
- `GET/POST /api/v1/promotions/`, `/api/v1/points/{balance,adjust}/`, `/api/v1/rewards/redeem/`: **PASS**
- `GET/POST /api/v1/settlements/{generate,approve,record-payment}/`, `/api/v1/adjustments/{approve,reject}/`: **PASS**
- `GET /api/v1/notifications/{mark-read,mark-all-read}/`, `/api/v1/audit/`, `POST /api/v1/integrations/telegram/link/`, `GET /api/schema/`: **PASS**

## 3. Required Frontend Integration Work
To connect `src/` to `backend/`:
1. Add a JWT API client (`src/lib/api.ts`) handling `Authorization: Bearer <access>`, 401 refresh rotation, and error parsing (`{ detail, code, errors }`).
2. Add a Login screen (current prototype uses a role switcher in `AppShell.tsx`).
3. Replace mock state mutations in `src/lib/store.tsx` with `/api/v1/` requests.
