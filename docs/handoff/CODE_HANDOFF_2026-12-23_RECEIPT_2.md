# Receipt follow-up (lane A) — add to PR #56 (branch claude/receipt-style-handoff), do not open a new PR

Operator decisions, 2026-12-23 16:09 (verbatim summary in docs/plan/PENDING_DECISIONS.md).

| # | Change | Detail |
|---|---|---|
| 1 | Title font | Title text returns to the earlier elegant script: font var(--gd-font-script) (Pinyon Script), mixed case "Today's Garden" (no uppercase transform). The G stays as now: hand font (var(--gd-font-hand)), ink color. Size so the title strip height does not grow. Applies to day and night cards (ReceiptTitle). Operator will tune later. |
| 2 | Section labels | English only: "STATUS" and "TODAY" (and the night card's equivalents). Remove the Korean part after the dot. Strings live in garden-scene.strings.ko.json (keep keys, change values; English values are allowed there). |
| 3 | Receipt proportion | The day receipt (gd-desk__c5) becomes as tall as the "오늘 돌볼 다섯 가지" card (gd-desk__c7) next to it: same grid row, stretch both, receipt content column flex: list area grows, rows share the extra height evenly (min row height stays 33px), footer stays at the bottom. Goal: a taller, rectangular receipt look. Below 1024px (stacked) keep natural height. |
| 4 | Night card orders (RC-1) | Remove the sentence "오늘 주문 없음". Show numbers instead, 0 included. Rows: "오늘의 주문" (orders created today) and "진행할 주문" (orders waiting for the operator: ordersToShip). Day card: rename the first TODAY row label "발송할 주문" to "진행할 주문". Default applied while the operator confirms the wording (question D-RECEIPT-ORDERS). Use existing fields only (today.orderCount, stats.ordersToShip); no new queries. |

Verify: 1440 / 834 / 390, day and night, no horizontal overflow, console 0, tsc 0. Compare the day card height with the "five things" card at 1440 and 1100.
Files expected: globals.css (.gd-rc*, .gd-desk*), GardenReceipt.tsx, GardenDesk.tsx, TonightCard.tsx, garden-scene.strings.ko.json.
