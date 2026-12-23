# Receipt follow-up 3 (lane A) — result

Spec: `CODE_HANDOFF_2026-12-23_RECEIPT_4.md`. Measured on the local dev server (css px).

## 1. Title G (applied in this PR)

`.gd-rc__g` 1.45em -> 1.16em, vertical-align -0.09em; `.gd-rc__title` padding 12/10 -> 17/5.
Title bar height and receipt size unchanged (52px, 400x526).

| Width (day and night) | G ink to bar top | G ink to bar bottom |
|---|---|---|
| 1440 / 1288 / 1101 / 834 | 3.1 | 6.8 |
| 390 | 4.1 | 6.2 |

Before (1288): G ink started about 12px above the bar.

## 2. Vertical gutter — options as measured before the pick (B applied later, see section 4)

Sizes are width x height. Heights are the same in all variants: five 534, receipt 526, price 347, drawers 250-251.
Widths below 1101 (834, 390) are stacked and identical for current / A / B (834: five 751x399, receipt 400x526, price 751x347, drawers 751x251).

| Width | Variant | five | receipt | price | drawers | left edge of right column: top row / bottom row |
|---|---|---|---|---|---|---|
| 1440 | current | 897 | 400 | 781 | 550 | 997 / 847 |
| 1440 | A | 781 | 440 | 781 | 550 | 847 / 847 |
| 1440 | B | 931 | 400 | 931 | 400 | 997 / 997 |
| 1288 | current | 692 | 400 | 692 | 487 | 845 / 758 |
| 1288 | A | 692 | 440 | 692 | 487 | 758 / 758 |
| 1288 | B | 779 | 400 | 779 | 400 | 845 / 845 |
| 1101 | current | 583 | 400 | 583 | 409 | 658 / 649 |
| 1101 | A | 583 | 409 | 583 | 409 | 649 / 649 |
| 1101 | B | 592 | 400 | 592 | 400 | 658 / 658 |

- A: left edges line up. Right edges do not: receipt ends 110px (1440) / 47px (1288) short of the drawers.
- B: both edges line up at every width. Drawers get narrower (550 -> 400 at 1440); four folders still fit.
- Page overflow 0 and no child outside its card in every variant. Recommendation: B.

A:
```css
@media (min-width: 1101px) {
  .gd-desk__grid > .gd-sheet.gd-desk__c7 { grid-column: span 7; }
  .gd-desk__grid > .gd-ledger { grid-column: span 5; max-width: 440px; justify-self: start; }
}
```

B (when applied, remove the span 8 / span 4 rule at min-width 1320px):
```css
@media (min-width: 1101px) {
  .gd-desk__grid { grid-template-columns: minmax(0, 1fr) 400px; }
  .gd-desk__grid > .gd-desk__c7 { grid-column: 1; }
  .gd-desk__grid > .gd-desk__c5 { grid-column: 2; }
  .gd-desk__grid > .gd-ledger { justify-self: stretch; }
}
```

Screenshots are not committed: the repository is public and they show live shop figures.

## 3. STATUS / TODAY contrast (not changed)

Label colour = 34% #E62310 + 66% #FFA2D7 = rgb(247,119,147). Background = paper_b under the .55 overlay, average rgb(251,214,230).
Ratio **1.98:1** (1.90 on darker paper grain, 2.06 on lighter). Under 3:1. Night card uses the same label style.

| Red share in the mix | Colour | Ratio (average paper) |
|---|---|---|
| 34% (now) | rgb(247,119,147) | 1.98 |
| 50% | rgb(243,99,116) | 2.32 |
| 70% | rgb(238,73,76) | 2.79 |
| 80% | rgb(235,60,56) | 3.03 (darker grain 2.90) |
| 90% | rgb(233,48,36) | 3.23 | | 100% (app red) | rgb(230,35,16) | 3.44 |

Options: (a) keep as is; (b) 90% red for these labels only, 3.10-3.36, clears 3:1 on the whole paper; (c) app red, 3.44.
A heavier weight does not change the ratio. Even app red stays under 4.5:1 (normal-size text) on this paper.

## 4. Option B applied (operator pick, 2026-12-24)

Fixed 400px right column from 1101px up; the span 8 / span 4 rule is removed. Label colour unchanged.
Left / right edges, css px:

| Width | five | receipt paper | price | drawers |
|---|---|---|---|---|
| 1440 | 38 / 969 | 997 / 1397 | 38 / 969 | 997 / 1397 |
| 834 (stacked) | 39 / 790 | 214.5 / 614.5 | 39 / 790 | 39 / 790 |
| 390 (stacked) | 13 / 372 | 13 / 354 | 13 / 372 | 13 / 372 |

- 1440: both rows match exactly.
- 834: the receipt stays a centred 400px slip; the other three cards share both edges.
- 390: the receipt paper ends 18px short on the right (`.gd-ledger` padding-right kept for the lace).
- The lace ornament overhangs the paper (to 1439.6 at 1440, past the drawers edge at 1397).
- Page overflow 0 and 4 folders at all three widths, console errors 0, tsc 0.
