# Project memory

## Product intent & audience

- StockHub — frontend-only prototype of a reseller stock, sales & rewards platform (Vite + React).
- Multiple role previews switchable via avatar menu: Owner, Stock Operator ("Abdi"), Branch Staff ("Rediet"), and Reseller — each with role-scoped navigation. Operators/staff see only stock work (quick registration, inventory, transfers, notifications).
- Audience: reseller business operators, stock staff, and their resellers; Ethiopian market context (ETB pricing, Addis Ababa delivery areas, physical branches).
- Prototype only: all actions simulated client-side with success toasts; no persistence — refresh resets mock data.

## Brand personality & voice

- Polished, production-worthy business tool; friendly but operational tone.
- Mock content is realistic (watches, perfumes, glasses, handbags with real product photos) to feel like a live product.

## Visual design & UX direction

- Tailwind CSS + lucide-react icons throughout; no other UI/icon packages.
- Typography: Geist Sans; 30–32px page titles; content centered at a 1440px max width.
- Responsive shell: sidebar navigation on desktop, bottom navigation on mobile.
- Some pages are mobile-first (e.g. Quick Register): minimal fields, sticky save bar reachable while scrolling, "Add another product" loop after save for batch entry.
- Reseller sale recording uses a 4-step wizard with an earnings review step before submit.
- Tables/lists use search, filters, and inline editing; grid and table views on Products; CSV export on Sales; tabbed layouts on Branches page.
- Product detail gallery is swipeable on touch with arrows, dots, and angle labels (Front, Back, Side, Close-up, Packaging, Other).
- Toast feedback for all simulated actions.

## Decisions, constraints & rationale

- Mock data layer split across files; NOTIFICATIONS, SETTINGS, SETTLEMENTS live in `ops.ts` (store imports from there; SettlementLine type too).
- Product model: each product is a separate listing under a brand — own brand, optional model, optional variant, photos, owner price, reward points, stock, auto-generated unique product code (e.g. FOS-1003C). Listings are never merged; similar duplicates only flagged as warnings.
- Product identity (brand + model + variant + code) surfaced everywhere: owner search, inventory columns, reseller cards/detail, sale picker, wizard, reservation requests.
- Owner product form: pick existing or create brand, optional model/variant, catalog name auto-prefill, automatic product code, optional barcode, possible-duplicates warning, and a branch picker so stock is filed at a branch.
- Multi-branch stock model: products hold stock per branch; reseller cards/detail show which branches hold each item; a shared reusable branch-availability component is used across pages.
- Branch transfers workflow: request → approve → confirm receipt; branch balances only change on receipt.
- Movement history log covers arrivals, transfers, sales, adjustments, and returns; Quick Register logs initial stock as an arrival movement (not a zero-quantity entry).
- Weekly settlements workflow: generate → approve → record full or partial payments.
- Promotions use a tiered discount builder (sample: 150/300/400 ETB tiers).
- Delivery fees are editable per Addis Ababa area.
- Image storage: Settings has an Image storage section; Cloudflare R2 marked as planned; mock photos carry size metadata so a real integration can plug in later (rules: optimize, max size, thumbnails).
- Owner dashboard surfaces branch count, arrivals today, pending transfers, branch stock overview, recent movement feed.
- Known past pitfalls: `@/` path alias must be configured in Vite; avoid duplicate exports/internal-name mismatches in mock data files.

## Open questions & assumptions

- No backend chosen yet; persistence and auth are out of scope for now.
- Role switching via avatar menu is a preview convenience; real role-based access TBD.
- Rewards/points ledger rules and weekly settlement cadence are illustrative, pending real business rules.
- Barcode field exists on the product form but scanning workflow is undefined.
- Cloudflare R2 integration is planned but not implemented.