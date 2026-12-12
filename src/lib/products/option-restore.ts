// src/lib/products/option-restore.ts
// ============================================================================
// N3 follow-up (2026-12-12): rebuild 씨앗심기's option editor state (option
// type, axis names, comma value inputs, rows) from a saved product.
//
// Two stores exist:
//   1) product_options (option_names + option_rows[].values) — every save since
//      SEED_ROUNDTRIP_2026-12-09 writes this.
//   2) Product.optionName + Product.options — older products only have these
//      (12-12: 1 of 18 option products had no product_options row, so its
//      re-open showed no options at all).
// The page used to restore only from (1) and only when option_names was
// non-empty. This helper tries (1), fills missing axis names from
// Product.optionName, and falls back to (2).
// ============================================================================

export interface RestoredOptionRow {
  values: string[];
  price: number;
  stock: number;
  status: 'ON' | 'OUT' | 'OFF';
}

export interface RestoredOptions {
  type: 'SINGLE' | 'COMBINATION';
  names: string[];
  /** One comma-joined value list per axis (the editor's value inputs). */
  valueInputs: string[];
  rows: RestoredOptionRow[];
}

const DEFAULT_AXIS = '옵션'; // 옵션

const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v)).trim();
const num = (v: unknown, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const toStatus = (s: unknown): 'ON' | 'OUT' | 'OFF' =>
  s === 'SOLD_OUT' || s === 'OUT' ? 'OUT' : s === 'HIDDEN' || s === 'OFF' ? 'OFF' : 'ON';

/** Axis values of one saved row, whatever shape it was stored in. */
function rowValues(r: Record<string, unknown>): string[] {
  if (Array.isArray(r.values)) return r.values.map(str);
  if (r.optionValue1 !== undefined) return [str(r.optionValue1), ...(r.optionValue2 !== undefined && str(r.optionValue2) ? [str(r.optionValue2)] : [])];
  if (r.value1 !== undefined) return [str(r.value1), ...(r.value2 !== undefined && str(r.value2) ? [str(r.value2)] : [])];
  if (r.name !== undefined) return [str(r.name)];
  if (r.value !== undefined) return [str(r.value)];
  return [];
}

function axisNamesFrom(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((n) => str(typeof n === 'object' && n ? (n as { name?: unknown }).name : n));
  return [];
}

export function restoreOptions(product: {
  product_options?: { option_type?: unknown; option_names?: unknown; option_rows?: unknown } | null;
  optionName?: unknown;
  optionType?: unknown;
  options?: unknown;
}): RestoredOptions | null {
  const po = product.product_options;
  let rawRows: Record<string, unknown>[] = Array.isArray(po?.option_rows) ? (po!.option_rows as Record<string, unknown>[]) : [];
  let typeRaw = po?.option_type;
  let names = axisNamesFrom(po?.option_names);

  if (rawRows.length === 0 && Array.isArray(product.options) && product.options.length > 0) {
    rawRows = product.options as Record<string, unknown>[];
    typeRaw = product.optionType;
    const first = rawRows[0] ?? {};
    names = first.optionName1 !== undefined ? [str(first.optionName1), str(first.optionName2)].filter(Boolean) : [];
  }
  const rows = rawRows
    .filter((r) => r && typeof r === 'object')
    .map((r) => ({
      values: rowValues(r),
      price: num(r.price ?? r.addPrice, 0),
      stock: num(r.stock ?? r.qty ?? r.stockQuantity, 0),
      status: toStatus(r.status),
    }))
    .filter((r) => r.values.length > 0 && r.values[0] !== '');
  if (rows.length === 0) return null;

  const axisCount = Math.max(1, ...rows.map((r) => r.values.length));
  // Missing / blank axis names: take them from Product.optionName ("색상/사이즈").
  const fromColumn = str(product.optionName).split('/').map((s) => s.trim()).filter(Boolean);
  const filled: string[] = [];
  for (let i = 0; i < axisCount; i += 1) {
    filled.push(names[i] || (axisCount === 1 ? str(product.optionName) : fromColumn[i]) || (axisCount === 1 ? DEFAULT_AXIS : `${DEFAULT_AXIS}${i + 1}`));
  }

  const valueInputs = filled.map((_, ai) => {
    const seen: string[] = [];
    for (const r of rows) {
      const v = r.values[ai] ?? '';
      if (v && !seen.includes(v)) seen.push(v);
    }
    return seen.join(',');
  });

  return { type: typeRaw === 'SINGLE' ? 'SINGLE' : 'COMBINATION', names: filled, valueInputs, rows };
}
