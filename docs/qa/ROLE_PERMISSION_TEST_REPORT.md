# Role & Permission Test Report

| Role | Permitted Actions Verified | Restricted Actions Blocked (403/404) |
|---|---|---|
| **Owner** | Full org management, branches, users, settlements, adjustments, audit logs (`/api/v1/audit/`), sales completion, returns | Cross-org access blocked (`BUG-001`, `BUG-007`) |
| **Stock Operator** | Quick product creation, R2 presign/confirm/reorder, restock batches, transfer approval | `GET /api/v1/audit/` -> 403; financial settlements/adjustments -> 403 |
| **Branch Staff / Manager** | Assigned branch stock adjustments, dispatch & receive transfers for assigned branch, reservation approve/reject | Unassigned branch stock adjustment -> 403; unassigned branch transfer dispatch/receive -> 403 |
| **Reseller** | Browse active products, create customer interests, request reservations, create orders/sales, view own points/settlements | `POST /api/v1/branches/` -> 403; `GET /api/v1/users/` -> 403; other reseller's sales/settlements hidden; other reseller's reservation conversion -> 404 |
