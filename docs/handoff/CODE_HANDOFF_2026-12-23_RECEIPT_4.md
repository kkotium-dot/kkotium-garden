# Receipt follow-up 3 (lane A) — NEW branch + PR (PR #56 is merged, main b67f852)

Source: operator screenshots 2026-12-23 19:59 (day + night, 1288 css px wide).

| # | Finding | Request |
|---|---|---|
| 1 | The tall G of the script title pokes above the top edge of the title bar (loop crosses the stamp border). | Give the title bar headroom or lower the G size/offset so the whole G sits inside the bar. Check day and night, 1440/834/390. |
| 2 | Layout gap: at about 1288px the "five things" card ends near x=842 and the receipt starts near x=1015 (about 170px empty gap), while the lower row splits at about x=735/756 (price check vs drawers). Two different vertical splits. | Unify the vertical gutter of both rows. Prepare two options as screenshots (do not merge before the operator picks): A) receipt column left edge aligned with the drawers column, receipt width up to the column (max 440) ; B) both rows use the same fixed right column width (receipt 400) and the left cards fill the rest. Report widths/heights per option at 1440, 1288, 1101, 834. |
| 3 | STATUS / TODAY labels are very light pink on pink paper. | Keep the operator's light pink, but measure the contrast ratio and report it; if under 3:1 propose a slightly stronger tint or weight as option, do not change without approval. |
Verify: overflow 0, console 0, tsc 0. One task = one branch = one PR; push once at the end.
