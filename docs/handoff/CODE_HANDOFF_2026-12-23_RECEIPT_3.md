# Receipt follow-up 2 (lane A) — add to PR #56 (same branch), no new PR

Operator decisions 2026-12-23 16:49 (verbatim in docs/plan/PENDING_DECISIONS.md).

| # | Change | Detail |
|---|---|---|
| 1 | Night card orders | ONE row only, labeled "진행할 주문" (value = ordersToShip, 0 included). Remove the "오늘의 주문" row added in 61240ab. Day card keeps "진행할 주문". |
| 2 | Receipt size (answers RC-2) | The receipt must NOT grow. Operator: rectangle receipt look, not too big, width fits the layout. Do not let the receipt define a 578px row. Target: receipt height <= its height on main before PR #56 (measure and report), aspect about 1:1.3 to 1:1.5 (width:height). Tighten row height / paddings if needed. The "five things" card (gd-desk__c7) stretches to match the receipt (or both equal), never the other way making the receipt bigger. Report width x height of both cards at 1440 and 1101 before/after in the reply block (table above the block). |
Verify 1440/834/390 day+night, overflow 0, console 0, tsc 0.
