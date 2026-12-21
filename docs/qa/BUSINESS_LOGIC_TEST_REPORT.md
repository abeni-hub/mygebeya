# Business Logic Test Report

All core business rules were executed and verified in `backend/tests/`:

| Domain | Rule Tested | Test Function | Result |
|---|---|---|---|
| Products | Same-brand separate listings & non-blocking duplicate warning | `test_stock_operator_quick_create_and_same_brand_separate_listings` | PASS |
| Images / R2 | Presigned upload, confirmation, reorder, invalid MIME rejection | `test_r2_presigned_upload_and_confirm_and_reject_invalid_mime`, `test_bugfix_regressions_security_and_validation` | PASS |
| Inventory & Transfers | Multiple `StockBatch` preservation, `Main -> Bole` transfer dispatch & receipt, negative/unauthorized adjustment rejection | `test_restock_preserves_batches_and_branch_transfer_workflow` | PASS |
| Reservations | `CustomerInterest` does not hold stock; `auto` policy last-piece conflict returns 409; expiration releases stock | `test_customer_interest_does_not_reserve_stock`, `test_last_piece_reservation_conflict_auto_policy` | PASS |
| Orders | Historical price & points snapshots preserved after product edit | `test_order_snapshots_preserved_after_product_edit` | PASS |
| Sales & Delivery | Server-calculated earnings (`(6500-4500)*1 - 350 = 1650.00`), duplicate completion returns 409 | `test_delivery_sale_earnings_and_duplicate_completion_prevented` | PASS |
| Failed Delivery & Returns | Failed delivery keeps `committed_quantity`; stock restored only when `physical_returned=True` | `test_failed_delivery_keeps_stock_committed_until_physical_return` | PASS |
| Promotions & Points | Tiered category bonus (`+150.00`), points awarded on completion, reversed on physical return | `test_promotion_tier_and_completed_sale_return_reverses_points` | PASS |
| Settlements | Custom period generation, approved bonus inclusion, duplicate generation blocked, partial payments & outstanding balance | `test_weekly_settlement_partial_payment_and_duplicate_prevention` | PASS |
