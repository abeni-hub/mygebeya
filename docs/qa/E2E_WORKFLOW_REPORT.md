# End-to-End Workflow Report

## 1. Backend API E2E Workflows (`test_qa_security_and_workflows.py` + Phase Tests)
| Workflow | Scope | Status |
|---|---|---|
| **Workflow A — Product registration** | Stock Operator creates product, presigns/confirms/reorders images, receives stock, appears in reseller search | **PASS** (API) / **BLOCKED** (Browser UI) |
| **Workflow B — Branch stock transfer** | Owner creates branch, assigns staff, transfers `Main -> Bole`, dispatches & receives, checks balances & movements | **PASS** (API) / **BLOCKED** (Browser UI) |
| **Workflow C — Reseller sale** | Reseller searches catalogue, records sale, owner completes, inventory reduced, earnings & points awarded | **PASS** (API) / **BLOCKED** (Browser UI) |
| **Workflow D — Delivery sale** | Delivery sale with reseller-paid fee (`1700.00` net earning), completion, points awarded | **PASS** (API) / **BLOCKED** (Browser UI) |
| **Workflow E — Failed delivery** | Delivery marked failed (stock stays committed), physical return inspected, stock restored, points reversed | **PASS** (API) / **BLOCKED** (Browser UI) |
| **Workflow F — Weekly settlement** | Generate settlement, approve, record partial payment (`1000.00`), record final payment (`700.00`), status `paid`, balance `0.00` | **PASS** (API) / **BLOCKED** (Browser UI) |
| **Workflow G — Security** | Cross-org & cross-reseller IDOR attempts, unassigned branch access, audit log restriction | **PASS** (API) / **BLOCKED** (Browser UI) |
