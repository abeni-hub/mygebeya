# Business Rules & Domain Invariants

## 1. Product & Catalogue Rules
1. **No Forced Merging**: Two listings with the same brand (e.g. `Fossil` at 4,300 ETB and `Fossil Grant Chronograph` at 4,500 ETB) MUST remain separate sellable `Product` records. Similar brand+model/variant combinations only return a non-blocking `similar_products` warning.
2. **Preserve Operator Name**: `Product.name` is stored verbatim as entered.
3. **Zero Stock Lifecycle**: Products reaching 0 stock transition to `sold-out` (never deleted). Returning stock months later creates a new `StockBatch` and reactivates availability.
4. **Multiple Angles**: Front, Back, Side, Close-up, Packaging, and Other photos attach to the same `Product` via `ProductImage`.

## 2. Inventory & Concurrency Rules
1. **Branch Stock Equation (Exact Mode)**:
   `available_quantity = physical_quantity - reserved_quantity - committed_quantity`
   Invariant: `physical_quantity >= 0`, `reserved_quantity >= 0`, `committed_quantity >= 0`, and `available_quantity >= 0`.
2. **Availability-Only Mode**: When `stock_mode == 'availability-only'`, `quantity` is `null` and availability is governed by `is_available` / `status`. Exact quantities are never fabricated.
3. **Movement Audit**: Every stock change MUST go through `inventory.services` and create an immutable `StockMovement` with `previous_balance` and `new_balance`.
4. **Row Locking**: All reservations, sales, transfers, and adjustments lock the target `BranchStock` row with `select_for_update()` inside `transaction.atomic()`.

## 3. Stock Transfer Rules
1. Requesting or approving a transfer does **not** increase destination stock.
2. Dispatching locks and deducts from source branch `physical_quantity` (or commits it).
3. Receiving (full or partial) adds `received_quantity` to destination `physical_quantity` and logs `damaged_quantity` separately if any.

## 4. Reservation & Order Rules
1. `CustomerInterest` never reserves stock.
2. Under `manual` policy, reservation starts `pending` (does not hold stock until `approved`). Under `auto` policy, reservation is immediately `approved` and increments `reserved_quantity` if `available_quantity >= quantity`.
3. Expired or cancelled approved reservations decrement `reserved_quantity` and log `reservation-release`.
4. Reservations do **not** award points or reseller earnings.

## 5. Sales, Delivery & Financial Rules
1. **Server-Side Calculation Only**: Frontend never submits `wholesale_price`, `reseller_earning`, or `points_earned`.
2. **Reseller Earning Formula**:
   - `margin = (unit_price - wholesale_price) * quantity`
   - `delivery_cost_to_reseller = delivery_fee if delivery_fee_payer == 'reseller' else 0`
   - `reseller_earning = margin - delivery_cost_to_reseller + promotion_reseller_incentive`
3. **Owner Due Formula**:
   - `owner_due = (wholesale_price * quantity) - promotion_owner_reduction`
4. **Sale Completion**: Only `status == 'completed'` sales earn points and enter settlements. Duplicate completion is idempotent/rejected.
5. **Failed Delivery & Returns**:
   - Failed delivery keeps stock committed until physical return & inspection (`SaleReturn` with `physical_returned=True` and `inspected_by` set).
   - Approved return restores stock via `StockMovement(kind='return')`, reverses points via `PointTransaction(kind='reversal')`, and creates a `FinancialAdjustment(type='deduction')` if already settled.

## 6. Promotions & Points Rules
1. Promotions validate active dates, qualifying quantity, and scope (`products` or `categories`), and record a `PromotionApplication` unique per `(promotion, sale)`.
2. Points are strictly ledger-based (`PointTransaction`). Balance = `SUM(points)` for the reseller.

## 7. Settlement Rules
1. `SettlementPeriod` uses explicit `period_start` and `period_end` (configurable, not hardcoded to Monday–Sunday).
2. A `Sale` can belong to at most one `SettlementItem` (`OneToOneField`).
3. `total_payable = reseller_earnings + incentives_total + approved_adjustments_total` and `outstanding = total_payable - paid_total`.
4. Approved settlements cannot be silently edited; corrections require `FinancialAdjustment`.
