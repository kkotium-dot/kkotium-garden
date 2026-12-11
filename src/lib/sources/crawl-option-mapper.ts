// src/lib/sources/crawl-option-mapper.ts
//
// Maps crawled option arrays (crawl_logs.options) onto BOTH option stores so a
// promoted product is consistent end-to-end:
//
//   1. Product columns  (hasOptions / optionName / optionType / optionValues /
//      options)  — read by the publish-readiness gate
//      (src/lib/automation/publish-readiness.ts: hasOptions → optionName
//      non-empty string + options non-empty array).
//   2. product_options row (option_type / option_names / option_rows) — read by
//      buildOptionInfo (src/lib/naver/product-builder.ts) for the actual Naver
//      registration payload (optionCombinations).
//
// Root cause this fixes (HANDOFF_crawl_option_mapping_fix_2026-06-03.md): the
// crawl_logs → Product promotion dropped options entirely, so option products
// shipped with hasOptions=false and no product_options row. Both stores MUST be
// filled — filling only one yields "gate GREEN but options missing at publish".

import type { CrawledOption } from './source-adapter';
import { sanitizeOptionValue, sanitizeOptionName } from '@/lib/naver/option-text-rules';

/**
 * Default option-axis label. Domeggook's selectOpt only carries option VALUE
 * names (e.g. "레몬유칼립"), never the axis/group name (e.g. "향"), so the
 * promotion step has no real axis name to use. We use a neutral default rather
 * than fabricating a specific axis (#46 — no invented data). Operators can
 * rename the axis later in the product editor.
 */
export const DEFAULT_OPTION_AXIS = '옵션';

/** Naver combination option type literal (Product.optionType / option_type). */
export const COMBINATION_OPTION_TYPE = 'COMBINATION';
/** Naver single/standalone (단독형) option type literal — OPTION_TYPE_
 * PROPAGATION_FIX_2026-09-16: previously this mapper never produced this
 * value at all (always COMBINATION), so a seller's explicit "단독형" choice
 * in 씨앗심기 could never survive to the DB or the Excel export. */
export const SINGLE_OPTION_TYPE = 'SINGLE';

/** Fallback stock when a crawled option has no qty (consignment ⇒ effectively unlimited). */
const DEFAULT_OPTION_STOCK = 999;

/**
 * A (#74, 2026-12-11): combination options with more than one axis
 * ('색상' x '사이즈'). The Naver register builder (buildOptionInfo) emits
 * optionName1/optionName2, so up to two axes are stored; callers keep longer
 * axis lists out (they would collapse into duplicate combinations).
 */
export const MAX_COMBINATION_AXES = 2;

/** CrawledOption plus the per-axis values of a multi-axis combination row. */
export type MappableOption = CrawledOption & { values?: string[] };

/** Product-table option columns produced from crawled options. */
export interface ProductOptionFields {
  hasOptions: boolean;
  optionName: string;
  optionType: string;
  /** jsonb: array of value labels. */
  optionValues: string[];
  /** jsonb: per-combination rows the gate validates as a non-empty array. */
  options: Array<{
    optionName1: string;
    optionValue1: string;
    /** A: second axis of a 2-axis combination. */
    optionName2?: string;
    optionValue2?: string;
    stockQuantity: number;
    price: number;
  }>;
}

/** product_options-table payload (option_type / option_names / option_rows). */
export interface ProductOptionsRow {
  option_type: string;
  option_names: string[];
  option_rows: Array<{
    values: string[];
    stock: number;
    price: number;
    status: 'ON_SALE' | 'SOLD_OUT' | 'HIDDEN';
  }>;
}

export interface MappedCrawlOptions {
  productFields: ProductOptionFields;
  productOptions: ProductOptionsRow;
}

/**
 * Normalize an arbitrary jsonb value (crawl_logs.options) into CrawledOption[].
 * Guards against null/non-array/malformed rows so callers can pass raw DB jsonb.
 * Rows without a non-empty `name` are dropped (a value-less option is unusable).
 */
export function normalizeCrawlOptions(raw: unknown): MappableOption[] {
  if (!Array.isArray(raw)) return [];
  const out: MappableOption[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    // A (#74): per-axis values of a combination row (each value sanitized;
    // an empty axis value makes the tuple unusable, so it is dropped).
    const values = Array.isArray(o.values)
      ? o.values.map((v) => sanitizeOptionValue(String(v ?? '')))
      : null;
    const tuple = values && values.length > 0 && values.every(Boolean) ? values : null;
    // OPTION_TEXT_RULES_2026-12-09 — every saved option value passes the Naver
    // forbidden-char/delimiter rule here (single sink for POST + PUT saves).
    const name = typeof o.name === 'string' && o.name.trim()
      ? sanitizeOptionValue(o.name)
      : tuple ? tuple.join('/') : '';
    if (!name) continue;
    const qty = Number(o.qty);
    const addPrice = Number(o.addPrice);
    out.push({
      name,
      qty: Number.isFinite(qty) ? qty : DEFAULT_OPTION_STOCK,
      addPrice: Number.isFinite(addPrice) ? addPrice : 0,
      // 2026-12-09 — keep the seller's 판매중/품절/숨김 choice (was always reset to ON_SALE).
      ...(o.status === 'SOLD_OUT' || o.status === 'HIDDEN' ? { status: o.status as 'SOLD_OUT' | 'HIDDEN' } : {}),
      ...(tuple ? { values: tuple } : {}),
    });
  }
  return out;
}

/**
 * Map crawled options to both stores. Returns null when there are no usable
 * options (caller keeps hasOptions=false and writes no product_options row —
 * single products without options stay on the existing path).
 *
 * @param raw      crawl_logs.options (raw jsonb or already-typed array)
 * @param axisName option-axis label; defaults to DEFAULT_OPTION_AXIS
 */
export function mapCrawlOptions(
  raw: unknown,
  // A (#74): an array of axis names = multi-axis combination (rows carry
  // `values`); a string (or 1-item array) = the single-axis path as before.
  axisName: string | string[] = DEFAULT_OPTION_AXIS,
  // OPTION_TYPE_PROPAGATION_FIX_2026-09-16 — optional, defaults to
  // COMBINATION so every existing caller (crawl-prefill batch/register paths
  // that never had a concept of 단독형) keeps its exact prior behavior.
  // 씨앗심기's explicit save path is the only caller that now passes 'SINGLE'.
  optionType: 'SINGLE' | 'COMBINATION' = 'COMBINATION',
): MappedCrawlOptions | null {
  const options = normalizeCrawlOptions(raw);
  if (options.length === 0) return null;

  const axisList = (Array.isArray(axisName) ? axisName : [axisName]).map((a) => sanitizeOptionName(a ?? '')).filter(Boolean);
  const naverType = optionType === 'SINGLE' ? SINGLE_OPTION_TYPE : COMBINATION_OPTION_TYPE;

  // A (#74) — multi-axis combination: every row must carry one value per axis.
  if (
    naverType === COMBINATION_OPTION_TYPE &&
    axisList.length >= 2 &&
    axisList.length <= MAX_COMBINATION_AXES
  ) {
    const rows = options.filter((o) => o.values && o.values.length === axisList.length);
    if (rows.length === 0) return null;
    const [n1, n2] = axisList;
    return {
      productFields: {
        hasOptions: true,
        optionName: axisList.join('/'),
        optionType: naverType,
        optionValues: rows.map((o) => o.name),
        options: rows.map((o) => ({
          optionName1: n1,
          optionValue1: o.values![0],
          optionName2: n2,
          optionValue2: o.values![1],
          stockQuantity: o.qty ?? DEFAULT_OPTION_STOCK,
          price: o.addPrice ?? 0,
        })),
      },
      productOptions: {
        option_type: naverType,
        option_names: axisList,
        option_rows: rows.map((o) => ({
          values: o.values!,
          stock: o.qty ?? DEFAULT_OPTION_STOCK,
          price: o.addPrice ?? 0,
          status: o.status ?? 'ON_SALE',
        })),
      },
    };
  }

  const axis = axisList[0] || DEFAULT_OPTION_AXIS;

  return {
    productFields: {
      hasOptions: true,
      optionName: axis,
      optionType: naverType,
      optionValues: options.map((o) => o.name),
      options: options.map((o) => ({
        optionName1: axis,
        optionValue1: o.name,
        stockQuantity: o.qty ?? DEFAULT_OPTION_STOCK,
        price: o.addPrice ?? 0,
      })),
    },
    productOptions: {
      option_type: naverType,
      option_names: [axis],
      option_rows: options.map((o) => ({
        values: [o.name],
        stock: o.qty ?? DEFAULT_OPTION_STOCK,
        price: o.addPrice ?? 0,
        status: o.status ?? 'ON_SALE',
      })),
    },
  };
}
