# Omission audit 2026-12-24 12:55 (follow-up to OMISSION_AUDIT_2026-12-24.md)

Base main 57066ed. Stages: 1 visible in production, 2 merging/deploying, 3 PR waiting, 4 Code working, 5 not yet instructed, 6 waiting on the operator.

| # | Item | Stage | Owner | Next |
|---|---|---|---|---|
| 1 | PR #59 receipt B (400px right column), 3-width production measurement | 1 | - | closed (Code A measured 1440/834/390, overflow 0, console 0) |
| 2 | R4-390 keep 18px inset | 1 | - | closed |
| 3 | PR #63 supply-cut label + margin-recalc flag | 1 (6513b33) | - | check counts on product list (224 waiting; unpublished drafts with sourceGone may now fall under "supplier check needed") |
| 4 | PR #64 paid-order-on-supply-gone alert + unreadable-sync alert | 1 (26ae7ac) | - | first natural run after merge: order-sync row at 10:58 KST (01:58 UTC) is the 01:00 UTC Vercel cron arriving late (not a catch-up run), outcome ok. 20:00 KST run + STOCK_ALERT channel still to watch. Real Discord send untested |
| 5 | PR #65 cost-unknown display (211 zero-cost, 200 published) | 1 (57066ed) | Code A | screens not yet checked: price review list, product list, 43454814 detail, detail page, profitability, Excel, Discord wording |
| 6 | STORE suspension of the 14 (and other supply-cut) listings | 6 | operator | not done by decision; needs explicit GO + 14-row list |
| 7 | D-GONE 14 high candidates (7 match, 4 confirm, 3 partial) | 6 | operator + Code B | link only after preview + GO |
| 8 | 54078486 | closed | operator | buyer notified and store suspended by the operator (13:06); listing stays displayed |
| 9 | D-ASSET cutout + Korean handwriting font | 6 | operator | 23:00 KST reminder, do not ask earlier |
| 10 | D-CRONLOG: no row is missing (20 scheduled = 20 rows); the 01:58 UTC row is the 01:00 cron arriving late, 4 failures logged as upstream_unavailable | closed | Code B | docs fix in PR #67 |
| 11 | D-SHIPFEE-FIX stored-value correction beyond the 28 | 5 | Code B | recount, then preview + GO |
| 12 | Snapshot over-read review (Supabase egress) | 5 | Code B | before the Supabase grace period ends 1/12 |
| 13 | Private switch for the repo | 6 | operator | new commits already carry noreply author; flip to private, then push one code commit and confirm Vercel deploys it |
| 14 | Stale remote branches | 6 | operator | 5 still ahead of main (d1-phase3-dashboard, kkotium-desktop-d1-design-e27ed5, sourcing-engine-redesign-d9dfb8, finish-image-router, prompt-asset-engine); never auto-delete |
| 15 | Skill growth batch (#442-#447) | 5 | Desktop | SKILL_GROWTH_LOG, propose when the operator is ready |
| 16 | WFPK5M7 store suspension / substitute | 6 | operator | after own double-check |
| 17 | Order sync reliability (Mac sleep, 5 of 19 failed) | 6 | Desktop + operator | pmset explanation still pending |
