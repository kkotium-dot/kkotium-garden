# Category errors in crawl -> seed planting -> AI flow: root cause (2026-12-27)

Method: code read (suggest route, matcher, validator), read-only production DB queries, local run of the deterministic matcher on real draft names, public sources. No Naver write, no Discord send, no DB change.

## Facts (with evidence)
| # | Fact | Evidence |
|---|---|---|
| 1 | The independent check against Naver search page 1 is permanently off. Naver ended the shopping search API on 2026-07-31. | category-page-validator.ts returns api_permanently_discontinued; CODE_RESULT_2026-12-24_MARKET500_READINESS.md section 1 |
| 2 | So the pipeline is now: cache -> lexical matcher -> Groq/Gemini AI. Nothing confirms the top pick against real Naver data. | api/category/suggest/route.ts lines 235-382 |
| 3 | The lexical matcher picks wrong leaves for long SEO-style names (any word that equals a leaf name wins). | Local run on 12 real names, 9 wrong top picks, e.g. EVA raincoat -> pet fashion raincoat; baby-stroller pouch -> car TV monitor; ice bowl -> coffee machine; Christmas water-globe -> snow chain; door stopper -> e-coupon cafe |
| 4 | 191 of 240 cached mappings (80%) come from the matcher alone (confidence 85) and are served on every later lookup without re-checking. | category_mappings group by source |
| 5 | The crawl registration leaves the Naver code empty when the crawl row has none: 7 of 22 unpublished drafts have an empty code, so seed planting starts from nothing. | Product query; batch-register route.ts line 110 |
| 6 | Only 23 of 417 products have category_id set; the rest rely on naverCategoryCode alone. All 410 non-empty codes exist in the local master. | Product / naver_categories queries |
| 7 | The local master was generated from the 2026-09-04 Naver category file. Naver changes categories regularly (2025-11-24~28, 2026 Q1 reorganizations); drift after 09-04 is not checked. | naver-categories-full.ts header; public notices (sellernow, windly) |
| 8 | On the Naver side, a category that disagrees with the product name blocks search exposure, and Naver reclassifies on its own; a reorganization can move products to unintended categories. | Public marketing sources (ampm 2025-04-10, windly 2026); not an official Naver document, treat as reported practice |

## Not verified
- Whether Groq/Gemini are answering in production right now (runtime logs keep 1 hour).
- Which of the 395 published products Naver has already reclassified (needs read-only Commerce API product GETs from the Mac).
- Whether the master is stale vs the live Naver tree (needs a read-only categories GET).

## Proposed fixes (need approval)
- A. Replace the dead page-1 signal with Naver's own data: for each published product, read back its category from the Commerce API (read-only GET) and compare with ours; show a mismatch badge and a one-click correction list. Same read-back after every new registration.
- B. Matcher: add head-noun weighting (last noun phrase, not any token), a penalty for leaves that only match a modifier, and a blocklist of cross-domain collisions; keep a regression list of the 12 failing names plus the 395 published ones as a fixture.
- C. Do not cache matcher-only answers; cache only AI-agreed or operator-confirmed ones. Invalidate the 191 matcher-only rows.
- D. Master freshness: monthly read-only diff against the live Naver category tree, alert on removed or renamed codes used by our products.
- E. Crawl: map the supplier category name (e.g. ice tray) through category_mappings before seed planting so the form opens pre-filled instead of empty.
