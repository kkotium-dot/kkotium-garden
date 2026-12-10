// src/lib/sources/option-stock.ts
// ============================================================================
// OPTION_STOCK_2026-12-10 (G) — per-option stock at the supplier, for display
// only: "option sold out N". A product can be on sale with stock while some
// of its options are gone; the bulk inventory poll only sees the total.
//
// Sources (through the platform adapter's getItemDetail, no new API surface):
//   - Domeggook getItemView selectOpt.data[].qty  -> ItemDetail.options[].qty
//   - OwnerClan item.options[].quantity           -> ItemDetail.options[].qty
//     (option names come with the H adapter change; until then names may be
//     empty and only the count is meaningful)
//
// #409: this module never changes the store. Callers show the result and may
// point the operator to the substitute finder.
// ============================================================================

import { getAdapter } from './index';
import type { CrawledOption } from './source-adapter';

export interface OptionStockSummary {
  /** Visible options counted (hidden ones are already dropped by the adapter). */
  total: number;
  /** Options with no stock (qty <= 0) or marked sold out. */
  soldOut: number;
  /** Names of the sold-out options (may be empty strings for unnamed options). */
  soldOutNames: string[];
  /** Every option is sold out — the product itself is effectively out of stock. */
  allSoldOut: boolean;
}

/** Pure: summarize option stock. Products with 0 or 1 option return total<=1. */
export function summarizeOptionStock(options: CrawledOption[] | null | undefined): OptionStockSummary {
  const list = Array.isArray(options) ? options : [];
  const sold = list.filter((o) => o.status === 'SOLD_OUT' || !(o.qty > 0));
  return {
    total: list.length,
    soldOut: sold.length,
    soldOutNames: sold.map((o) => o.name ?? ''),
    allSoldOut: list.length > 0 && sold.length === list.length,
  };
}

/**
 * True when the summary is worth a badge: a multi-option product with some
 * (not all) options sold out. All-sold-out is the regular stock-out signal and
 * is already shown by the inventory badge itself.
 */
export function hasPartialOptionSoldOut(s: OptionStockSummary | null | undefined): boolean {
  return !!s && s.total > 1 && s.soldOut > 0 && !s.allSoldOut;
}

/**
 * Server: read one product's option stock from its supplier. Returns null when
 * the platform adapter is missing or the item cannot be read. One supplier
 * call (Domeggook getItemView shares the 180/min bucket — callers throttle).
 */
export async function readOptionStock(platformCode: string | null | undefined, productNo: string): Promise<OptionStockSummary | null> {
  const adapter = getAdapter(platformCode || 'DMM');
  if (!adapter) return null;
  try {
    const detail = await adapter.getItemDetail(productNo);
    if (!detail) return null;
    return summarizeOptionStock(detail.options);
  } catch {
    return null;
  }
}
