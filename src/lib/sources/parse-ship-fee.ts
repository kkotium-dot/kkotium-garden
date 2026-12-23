// Single parser for the Domeggook `deli` object (shipping fee the supplier
// charges for a one-unit order). Handles both response shapes:
//   getItemView (detail): { pay, supply|dome: { type, fee | tbl } }
//   getItemList (list)  : { who, fee }   who 'S' = seller pays (free)
// Order: free -> 0, fee -> fee, tbl -> fee of the first 'qty+fee' segment,
// otherwise null (unknown). Unknown is never replaced by a default here.

const FREE = '\uBB34\uB8CC\uBC30\uC1A1'; // 무료배송

function toFee(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null;
  if (typeof v === 'string' && /^\s*\d+\s*$/.test(v)) return Number(v);
  return null;
}

export function parseShipFee(deli: unknown): number | null {
  if (!deli || typeof deli !== 'object') return null;
  const d = deli as Record<string, unknown>;
  if (d.pay === FREE || d.who === 'S') return 0;
  const src = (d.supply ?? d.dome ?? d) as Record<string, unknown>;
  if (src.type === FREE) return 0;
  const fee = toFee(src.fee);
  if (fee !== null) return fee;
  if (typeof src.tbl === 'string') return toFee(src.tbl.split('|')[0].split('+')[1]);
  return null;
}
