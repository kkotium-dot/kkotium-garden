# Receipt (Today's Garden) — app change spec, lane A (design)

Source of truth: concept board "receipt list color board", card "2안" (artifact 585f4dc3-f05b-4122-b8dd-b5aee3cc16dc) + reference image of the "Art of Loving" tracklist (pink ruled box, full-width lines, faint vertical rule next to the time column).

Operator decision (2026-12-23 01:05): concept board v7 receipt as is, with these changes only.

| Part | v7 / current app | Target |
|---|---|---|
| Title cell "TODAY'S GARDEN" | red italic G | G is ink #201010 (same Pinyon Script), rest unchanged |
| List area background | pink paper | lighter pink paper: paper_b over a rgba(255,243,249,.55) overlay |
| STATUS / TODAY labels | 9px | same font (Cormorant SC 600, letter-spacing .14em), color = v7 --div (mix of #E62310 34% and #FFA2D7, light pink), size 14px |
| Horizontal dividers | inset by 14px | run edge to edge of the list area (rows padding 0, text padding 0 14px) |
| Vertical rule | none | 1px, color --div, full list height, 50px from the right edge (close to the numbers); numbers right-aligned, min-width 24px |
| Everything else | | unchanged: 4 meta cells, lace, footer |

Files: src/app/globals.css (.gd-rc* ~1266-1330), GardenReceipt.tsx only. No data or API change.
Verify: 1440 / 834 / 390, no horizontal overflow, console 0; compare against the board card at the same width.
