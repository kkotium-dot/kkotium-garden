'use client';
// src/app/products/price-review/page.tsx
// ============================================================================
// PRICE-REVIEW (2026-12-13) — '가격 다시 보기' list.
// 상품 / 지금가 / 마진 / 맞춤가 / 도매 최저가(참고) / [씨앗심기에서 수정].
// Read only: the button only opens the existing seed editor
// (/products/new?edit=<id>). No store price is changed here (#409).
// Data: GET /api/products/price-review (src/lib/products/price-review.ts).
// ============================================================================
import Link from 'next/link';
import useSWR from 'swr';
import { BadgePercent, RefreshCw, TrendingUp, ArrowRight } from 'lucide-react';
import t from './strings.ko.json';
import type { PriceReviewItem, PriceReviewSettings } from '@/lib/products/price-review';

interface Resp {
  success: boolean;
  error?: string;
  settings?: PriceReviewSettings;
  counts?: { total: number; warn: number; suggest: number; supplyUp: number };
  items?: PriceReviewItem[]; unknownCost?: Array<{ id: string; name: string; salePrice: number }>;
}

const fetcher = (url: string): Promise<Resp> => fetch(url).then((r) => r.json());
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const fill = (s: string, v: Record<string, string | number>) =>
  Object.entries(v).reduce((acc, [k, x]) => acc.split(`{${k}}`).join(String(x)), s);

const TONE = {
  warn: { color: '#B91C1C', bg: '#FEF2F2', border: '#FCA5A5' },
  suggest: { color: '#BE185D', bg: '#FFF0F5', border: '#F7B6CC' },
} as const;

export default function PriceReviewPage() {
  const { data, error, isLoading, mutate } = useSWR<Resp>('/api/products/price-review', fetcher, { revalidateOnFocus: false });
  const s = data?.settings;
  const items = data?.items ?? [];
  const c = data?.counts;

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-white border-b border-gray-200 sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/products" className="text-gray-400 hover:text-gray-600 text-sm">{t.back}</Link>
            <span className="text-gray-300">|</span>
            <BadgePercent size={16} style={{ color: '#E0457B' }} />
            <h1 className="text-lg font-bold text-gray-900">{t.title}</h1>
            {c && <span className="text-xs bg-pink-50 text-pink-700 font-semibold px-2.5 py-0.5 rounded-full">{fill(t.counts.total, { n: c.total })}</span>}
          </div>
          <button
            onClick={() => mutate()}
            className="flex items-center gap-1.5 px-3 py-2 text-xs text-gray-500 border border-gray-200 rounded-lg hover:bg-gray-50"
          >
            <RefreshCw size={12} />{t.refresh}
          </button>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 py-5 space-y-4">
        <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-1.5">
          <p className="text-sm text-gray-700">{t.subtitle}</p>
          {s && (
            <p className="text-xs text-gray-500">
              {fill(t.rule, { floor: s.marginFloorPct, target: s.marginTargetPct, minProfit: s.minProfitPerOrder.toLocaleString('ko-KR') })}
            </p>
          )}
          <p className="text-xs text-gray-400">{t.shippingNote}</p>
          <p className="text-xs text-gray-400">{t.wholesaleNote}</p>
          {c && (
            <div className="flex flex-wrap gap-2 pt-1">
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full" style={{ color: TONE.warn.color, background: TONE.warn.bg }}>{fill(t.counts.warn, { n: c.warn })}</span>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full" style={{ color: TONE.suggest.color, background: TONE.suggest.bg }}>{fill(t.counts.suggest, { n: c.suggest })}</span>
              {c.supplyUp > 0 && <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-orange-50 text-orange-700">{fill(t.counts.supplyUp, { n: c.supplyUp })}</span>}
            </div>
          )}
        </div>

        {isLoading && <p className="text-sm text-gray-400 text-center py-10">{t.loading}</p>}
        {(error || (data && !data.success)) && (
          <p className="text-sm text-red-600 text-center py-10">{t.error}{data?.error ? ` · ${data.error}` : ''}</p>
        )}
        {data?.success && items.length === 0 && (
          <p className="text-sm text-gray-500 text-center py-10 bg-white border border-gray-200 rounded-2xl">{t.empty}</p>
        )}

        {items.length > 0 && (
          <div className="bg-white border border-gray-200 rounded-2xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500">
                <tr>
                  <th className="text-left font-semibold px-4 py-2.5">{t.col.product}</th>
                  <th className="text-right font-semibold px-3 py-2.5">{t.col.now}</th>
                  <th className="text-right font-semibold px-3 py-2.5">{t.col.margin}</th>
                  <th className="text-right font-semibold px-3 py-2.5">{t.col.fit}</th>
                  <th className="text-right font-semibold px-3 py-2.5">{t.col.wholesale}</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {items.map((it) => {
                  const tone = TONE[it.level];
                  return (
                    <tr key={it.id} className="border-t border-gray-100 align-top">
                      <td className="px-4 py-3">
                        <div className="flex items-start gap-3">
                          {it.mainImage
                            ? <img src={it.mainImage} alt="" className="w-10 h-10 rounded-lg object-cover flex-shrink-0 bg-gray-100" />
                            : <div className="w-10 h-10 rounded-lg bg-gray-100 flex-shrink-0" />}
                          <div className="min-w-0">
                            <p className="font-medium text-gray-900 line-clamp-2">{it.name}</p>
                            <div className="flex flex-wrap gap-1 mt-1">
                              <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded" style={{ color: tone.color, background: tone.bg, border: `1px solid ${tone.border}` }}>{t.level[it.level]}</span>
                              {it.needsRecalc && (
                                <span className="text-[11px] font-bold text-white px-1.5 py-0.5 rounded bg-red-600">{t.needsRecalc}</span>
                              )}
                              {it.reasons.map((r) => (
                                <span key={r} className="text-[11px] text-gray-500 px-1.5 py-0.5 rounded bg-gray-50">{t.reason[r]}</span>
                              ))}
                              {it.supplyUp && (
                                <span className="text-[11px] font-semibold text-orange-700 px-1.5 py-0.5 rounded bg-orange-50 inline-flex items-center gap-0.5">
                                  <TrendingUp size={10} />{fill(t.supplyUp, { pct: Math.round(it.supplyUp.deltaPct) })}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums text-gray-800 whitespace-nowrap">{won(it.salePrice)}</td>
                      <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                        <p className="font-semibold" style={{ color: tone.color }}>{it.marginPct.toFixed(1)}%</p>
                        <p className="text-[11px] text-gray-400">{fill(t.profit, { n: it.profit.toLocaleString('ko-KR') })}</p>
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                        {it.fitPrice > 0 ? (
                          <>
                            <p className="font-bold text-gray-900">{won(it.fitPrice)}</p>
                            <p className="text-[11px] text-gray-400">{fill(t.fitDetail, { m: it.fitMarginPct.toFixed(1), p: it.fitProfit.toLocaleString('ko-KR') })}</p>
                          </>
                        ) : <span className="text-gray-400">{t.unreachable}</span>}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                        {it.wholesaleMin != null ? (
                          <>
                            <p className="text-gray-800">{won(it.wholesaleMin)}</p>
                            {it.supplierAboveWholesale != null && (
                              <p className={`text-[11px] ${it.supplierAboveWholesale ? 'text-orange-600' : 'text-gray-400'}`}>
                                {it.supplierAboveWholesale ? t.aboveWholesale : t.belowWholesale}
                              </p>
                            )}
                          </>
                        ) : <span className="text-gray-300">{t.noWholesale}</span>}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <Link
                          href={`/products/new?edit=${encodeURIComponent(it.id)}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50"
                        >
                          {t.edit}<ArrowRight size={12} />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {(data?.unknownCost?.length ?? 0) > 0 && (
          <details className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
            <summary className="cursor-pointer text-sm font-semibold text-amber-800">
              {fill(t.unknownCost.title, { n: data!.unknownCost!.length })}
            </summary>
            <p className="text-xs text-amber-700 mt-1">{t.unknownCost.note}</p>
            <ul className="mt-3 divide-y divide-amber-100 bg-white rounded-xl max-h-96 overflow-y-auto">
              {data!.unknownCost!.map((u) => (
                <li key={u.id} className="flex items-center gap-3 px-3 py-2">
                  <span className="flex-1 min-w-0 truncate text-sm text-gray-800">{u.name}</span>
                  <span className="text-xs tabular-nums text-gray-500 whitespace-nowrap">{won(u.salePrice)}</span>
                  <Link href={`/products/new?edit=${encodeURIComponent(u.id)}`} className="text-xs font-semibold text-gray-700 whitespace-nowrap">{t.edit}</Link>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </div>
  );
}
