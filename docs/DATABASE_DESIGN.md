# Database Design

## 1. Core Design Principles
- **UUID / String-friendly Primary Keys**: UUID primary keys (`UUIDField(default=uuid.uuid4, editable=False)`) across all domain models to prevent ID enumeration and support distributed/offline-friendly references, alongside human-readable unique codes (`PRD-...`, `SL-...`, `TR-...`, `ST-...`).
- **Monetary Precision**: All prices, fees, margins, adjustments, and payments use `DecimalField(max_digits=12, decimal_places=2)`. Never `FloatField`.
- **Historical Snapshots**: `OrderItem`, `Sale`, `StockBatch`, and `SettlementItem` snapshot product names, codes, wholesale prices, selling prices, and points at transaction time so future product edits never rewrite history.
- **Database-Level Invariants**:
  - `CheckConstraint` preventing negative `physical_quantity`, `reserved_quantity`, `remaining_quantity`, and negative prices.
  - `UniqueConstraint` on `(product, branch)` in `BranchStock`, `(organization, code)` in `Product` and `Branch`, and `(settlement, sale)` in `SettlementItem` to prevent double-counting.

## 2. Entity Overview by App

### `accounts`
- `User(AbstractBaseUser, PermissionsMixin)`: `id`, `email` (unique, nullable if phone-only), `phone` (unique), `full_name`, `role` (`owner`, `stock-operator`, `branch-staff`, `reseller`), `organization` (FK), `is_active`, `is_staff`, `date_joined`.
- `ResellerProfile`: `user` (OneToOne), `code` (`RS-001`), `town`, `status` (`active`, `inactive`), `joined_at`.

### `organizations`
- `Organization`: `id`, `name`, `owner` (FK), `phone`, `currency` (`ETB`), `created_at`.
- `OrganizationSettings`: `organization` (OneToOne), `low_stock_threshold`, `reservation_policy` (`manual`, `auto`), `reservation_expiry_days`, `points_per_birr`, `weekly_settlement_day`, `image_max_kb`, `optimize_images`.

### `branches`
- `Branch`: `id`, `organization` (FK), `code` (unique per org), `name`, `area` / `address`, `city`, `phone`, `staff_name`, `active`, `created_at`, `updated_at`.
- `BranchMembership`: `user` (FK), `branch` (FK), `role` (`manager`, `staff`, `operator`), `is_active`. Unique `(user, branch)`.

### `inventory`
- `Product`: `id`, `organization` (FK), `code` (unique per org), `name` (exact operator input), `brand`, `model`, `variant`, `barcode`, `manufacturer_model_number`, `description`, `category`, `wholesale_price`, `points`, `stock_mode` (`exact`, `availability-only`), `status` (`active`, `temporarily-unavailable`, `sold-out`, `archived`), `created_by`, `updated_by`, `created_at`, `updated_at`. Indexes on `(organization, brand)`, `(organization, category)`, `(organization, status)`, `name`, `code`.
- `ProductImage`: `id`, `product` (FK), `storage_key`, `thumbnail_key`, `url`, `thumbnail_url`, `angle` (`Front`, `Back`, `Side`, `Close-up`, `Packaging`, `Other`), `display_order`, `is_primary`, `file_size_bytes`, `mime_type`, `width`, `height`, `upload_status` (`pending`, `confirmed`), `uploaded_by`, `created_at`.
- `StockBatch`: `id`, `product` (FK), `branch` (FK), `quantity_received`, `remaining_quantity`, `unit_price_at_arrival`, `arrival_date`, `recorded_by`, `note`, `created_at`.
- `BranchStock`: `id`, `product` (FK), `branch` (FK), `physical_quantity`, `reserved_quantity`, `committed_quantity`, `stock_mode`, `is_available` (for availability-only), `updated_at`. Property `available_quantity = physical_quantity - reserved_quantity - committed_quantity`.
- `StockMovement`: `id`, `organization` (FK), `product` (FK), `branch` (FK, nullable), `kind` (`opening`, `arrival`, `restock`, `sale`, `reservation-hold`, `reservation-release`, `transfer-out`, `transfer-in`, `return`, `adjustment`, `damaged`, `lost`), `quantity` (signed int), `previous_balance`, `new_balance`, `unit_price_at_arrival`, `reference_type`, `reference_id`, `recorded_by`, `note`, `created_at`.
- `StockTransfer`: `id`, `organization` (FK), `code`, `product` (FK), `from_branch` (FK), `to_branch` (FK), `quantity`, `dispatched_quantity`, `received_quantity`, `damaged_quantity`, `status` (`draft`, `requested`, `approved`, `dispatched`, `received`, `partially-received`, `cancelled`), `requested_by`, `approved_by`, `received_by`, `note`, `created_at`, `received_at`.

### `orders`
- `CustomerInterest`: `id`, `product` (FK), `reseller` (FK), `customer_name`, `customer_phone`, `note`, `created_at` (never reserves stock).
- `Reservation`: `id`, `organization` (FK), `product` (FK), `branch` (FK), `reseller` (FK), `quantity`, `customer_name`, `customer_phone`, `note`, `status` (`pending`, `approved`, `rejected`, `expired`, `cancelled`, `converted`), `requested_at`, `expires_at`, `approved_by`, `cancelled_by`.
- `Order`: `id`, `organization` (FK), `code`, `reseller` (FK), `branch` (FK), `reservation` (FK, nullable), `customer_name`, `customer_phone`, `customer_address`, `order_status` (`draft`, `reservation-pending`, `reserved`, `confirmed`, `awaiting-pickup`, `awaiting-dispatch`, `dispatched`, `completed`, `cancelled`, `delivery-failed`, `return-pending`, `returned`), `delivery_status`, `payment_status` (`unpaid`, `partial`, `paid`, `refunded`), `created_at`, `updated_at`.
- `OrderItem`: `id`, `order` (FK), `product` (FK), `product_name_snapshot`, `product_code_snapshot`, `wholesale_price_snapshot`, `unit_price`, `points_per_unit_snapshot`, `quantity`.

### `delivery`
- `DeliveryZone`: `id`, `organization` (FK), `name`, `name_am`, `sub_city`, `aliases` (JSONField), `estimated_fee`, `notes`, `active`.
- `DeliveryRecord`: `id`, `order` (OneToOne, nullable), `sale` (OneToOne, nullable), `method` (`pickup`, `delivery`), `fee_method` (`included`, `separate`, `custom`), `estimated_fee`, `actual_fee`, `fee_collected`, `fee_payer` (`customer`, `reseller`, `owner`), `expense_bearer` (`customer`, `reseller`, `owner`), `zone` (FK, nullable), `driver_info`, `customer_phone`, `customer_address`, `status` (`pending`, `in-transit`, `delivered`, `failed`, `returned`), `failed_reason`, `notes`, `updated_at`.

### `sales`
- `Sale`: `id`, `organization` (FK), `code`, `order` (OneToOne, nullable), `product` (FK), `branch` (FK), `reseller` (FK), `customer_name`, `customer_phone`, `quantity`, `product_name_snapshot`, `product_code_snapshot`, `wholesale_price` (snapshot), `unit_price` (customer price), `points_per_unit` (snapshot), `delivery_method`, `delivery_fee_method`, `delivery_fee`, `delivery_fee_payer`, `delivery_zone` (FK, nullable), `delivery_status`, `status` (`pending-approval`, `completed`, `cancelled`, `returned`), `reseller_earning` (computed Decimal), `owner_due` (computed Decimal), `promotion_discount` (Decimal), `promotion_snapshot` (JSON), `points_earned`, `week_key`, `completed_at`, `created_at`.
- `SaleReturn`: `id`, `sale` (FK), `quantity`, `reason`, `physical_returned`, `inspected_by`, `inspected_at`, `stock_restored`, `earnings_reversed`, `points_reversed`, `created_at`.

### `promotions`
- `Promotion`: `id`, `organization` (FK), `name`, `description`, `start_date`, `end_date`, `scope` (`products`, `categories`), `products` (M2M), `categories` (JSON), `min_quantity`, `per_item`, `period_scope` (`per-order`, `per-day`, `per-week`, `promotion-period`), `audience` (`reseller-incentive`, `owner-price-reduction`), `active`.
- `DiscountTier`: `id`, `promotion` (FK), `min_qty`, `max_qty` (nullable), `discount`.
- `PromotionApplication`: `id`, `promotion` (FK), `sale` (FK), `discount_amount`, `snapshot` (JSON), `created_at`. Unique `(promotion, sale)`.

### `rewards`
- `PointTransaction`: `id`, `organization` (FK), `reseller` (FK), `sale` (FK, nullable), `kind` (`earn`, `reversal`, `redemption`, `adjustment`), `label`, `points` (signed int), `created_by`, `created_at`. Unique `(sale, kind)` for `earn` and `reversal` where `sale` is not null.
- `Reward`: `id`, `organization` (FK), `name`, `description`, `points_cost`, `active`.
- `RewardRedemption`: `id`, `reward` (FK), `reseller` (FK), `points_spent`, `status` (`pending`, `approved`, `fulfilled`, `rejected`), `point_transaction` (OneToOne), `created_at`.

### `settlements`
- `Settlement`: `id`, `organization` (FK), `week_key`, `period_start`, `period_end`, `status` (`draft`, `approved`, `partially-paid`, `paid`), `approved_by`, `approved_at`, `created_at`.
- `SettlementLine`: `id`, `settlement` (FK), `reseller` (FK), `sales_total`, `reseller_earnings`, `incentives_total`, `adjustments_total`, `paid_total`, `points_earned`, `sales_count`. Unique `(settlement, reseller)`.
- `SettlementItem`: `id`, `settlement_line` (FK), `sale` (OneToOne), `earning_amount`, `owner_due_amount`. (OneToOne on `sale` guarantees a sale is never settled twice!)
- `SettlementPayment`: `id`, `settlement` (FK), `reseller` (FK), `amount`, `kind` (`full`, `partial`), `payment_method`, `reference`, `paid_at`, `recorded_by`, `note`.
- `FinancialAdjustment`: `id`, `organization` (FK), `reseller` (FK), `sale` (FK, nullable), `type` (`bonus`, `deduction`), `label`, `amount`, `status` (`pending`, `approved`, `rejected`), `week_key`, `approved_by`, `created_at`.

### `notifications`, `integrations`, `audit`
- `Notification`: `id`, `organization` (FK), `recipient` (FK, nullable), `audience` (`owner`, `reseller`, `stock-operator`, `branch-staff`), `reseller` (FK, nullable), `title`, `body`, `kind`, `read`, `created_at`.
- `TelegramIdentity`: `id`, `user` (OneToOne), `telegram_user_id` (unique), `username`, `first_name`, `linked_at`.
- `AuditLog`: `id`, `organization` (FK), `branch` (FK, nullable), `user` (FK, nullable), `role`, `action`, `entity_type`, `entity_id`, `before_data` (JSON), `after_data` (JSON), `reason`, `created_at`.
