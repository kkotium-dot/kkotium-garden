'use client';
// src/components/products/SubstituteSourcePanel.tsx
// ============================================================================
// SUBSTITUTE_PANEL_2026-12-10 (C1, D-SOURCE-1) — side panel for a listing whose
// supplier item is gone: find the same item from another Domeggook seller,
// preview the swap, then confirm it (app DB only; the store is never written
// here — #409). After the swap the operator syncs the store from the seed page.
// L (2026-12-11): candidates come from Domeggook and OwnerClan together (each
// with a platform badge); the preview shows the standard seller code the store
// will get on the next sync (e.g. DMM_123-OWC_WAB1234).
// N2 (2026-12-12): each platform is its own request — Domeggook results show as
// soon as they arrive, OwnerClan (slow, throttled) loads alongside with its own
// status line and retry, so one slow platform never blanks the panel.
//   GET  /api/products/{id}/substitute-sources?platforms=DMM|OWC -> candidates, errors
//   POST /api/products/{id}/apply-substitute-source {productNo, platform, dryRun}
// ============================================================================

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  X, Loader2, ExternalLink, AlertTriangle, CheckCircle, Search, ArrowRight,
  Package, ShieldAlert, RefreshCw, ListChecks,
} from 'lucide-react';
import { sourceErrorCopy } from '@/lib/sources/source-error-copy';

interface Candidate {
  platform: string;
  productNo: string;
  name: string;
  sellerId: string | null;
  sellerName: string | null;
  supplierPrice: number | null;
  qty: number;
  status: string;
  similarity: number;
  grossMarginPct: number | null;
  url: string;
  thumbUrl: string;
}

interface Plan {
  product: { id: string; name: string; salePrice: number };
  from: { platform: string | null; supplierProductCode: string | null; supplierPrice: number | null; sellerProductCode: string | null };
  to: { platform: string; supplierProductCode: string; supplierPrice: number | null; seller: string | null; qty: number; sellerProductCode: string };
  grossMarginPct: number | null;
  /** D-CODE-1: per-option listing — the new code goes into an option row, not the main code. */
  optionCode: { code: string; options: Array<{ option: string; code: string }> } | null;
  nextSteps: string[];
}

export interface SubstituteTarget {
  id: string;
  name: string;
  salePrice: number;
  mainImage: string | null;
}

type Stage = 'pick' | 'preview' | 'done';

// Same fallback as substitute-finder.ts when the search result has no URL.
const DMM_ITEM_URL = 'https://domeme.domeggook.com/s/';

type Platform = 'DMM' | 'OWC';
const PLATFORMS: Platform[] = ['DMM', 'OWC'];
const PLATFORM_META: Record<Platform, { name: string; fg: string; bg: string; placeholder: string; valid: RegExp }> = {
  DMM: { name: '도매꾹', fg: '#1d4ed8', bg: '#eff6ff', placeholder: '상품번호 (숫자)', valid: /^\d{5,}$/ },
  OWC: { name: '오너클랜', fg: '#047857', bg: '#ecfdf5', placeholder: '상품코드 (W로 시작 7자리)', valid: /^W[A-Z0-9]{6}$/i },
};

function platformMeta(code: string | null | undefined) {
  return PLATFORM_META[(code as Platform)] ?? { name: code ?? '-', fg: '#4b5563', bg: '#f3f4f6', placeholder: '', valid: /.^/ };
}

function PlatformBadge({ code }: { code: string | null | undefined }) {
  const m = platformMeta(code);
  return (
    <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded" style={{ color: m.fg, background: m.bg }}>{m.name}</span>
  );
}

interface PlatformResult {
  loading: boolean;
  candidates: Candidate[];
  /** Set when the platform failed or timed out (raw reason, for the tooltip). */
  error: string | null;
}
const EMPTY_RESULT: PlatformResult = { loading: true, candidates: [], error: null };

// Same order as substitute-finder.ts: loss-making last, then similarity.
function rankCandidates(list: Candidate[]): Candidate[] {
  return [...list].sort((a, b) =>
    Number((a.grossMarginPct ?? 0) < 0) - Number((b.grossMarginPct ?? 0) < 0) || b.similarity - a.similarity);
}

function won(n: number | null | undefined): string {
  return typeof n === 'number' ? n.toLocaleString('ko-KR') + '원' : '-';
}

function MarginText({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="text-gray-400">마진 계산 불가</span>;
  return (
    <span className={pct < 0 ? 'text-red-600 font-extrabold' : pct < 15 ? 'text-amber-600 font-bold' : 'text-green-700 font-bold'}>
      예상 마진 {pct}%
    </span>
  );
}

export default function SubstituteSourcePanel({ product, onClose, onApplied }: {
  product: SubstituteTarget;
  onClose: () => void;
  onApplied?: () => void;
}) {
  const [results, setResults] = useState<Record<Platform, PlatformResult>>({ DMM: EMPTY_RESULT, OWC: EMPTY_RESULT });
  const [stage, setStage] = useState<Stage>('pick');
  const [picked, setPicked] = useState<{ productNo: string; platform: string; candidate: Candidate | null } | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [manualNo, setManualNo] = useState('');
  const [manualPlatform, setManualPlatform] = useState<Platform>('DMM');

  const loadPlatform = useCallback(async (code: Platform) => {
    setResults(prev => ({ ...prev, [code]: { loading: true, candidates: [], error: null } }));
    let next: PlatformResult;
    try {
      const r = await fetch(`/api/products/${product.id}/substitute-sources?platforms=${code}`);
      const j = await r.json();
      if (!j.success) throw new Error(j.error ?? '후보 조회 실패');
      const errs: Array<{ platform: string; error: string }> = Array.isArray(j.errors) ? j.errors : [];
      next = {
        loading: false,
        candidates: Array.isArray(j.candidates) ? j.candidates : [],
        error: errs.find(e => e.platform === code)?.error ?? null,
      };
    } catch (e) {
      next = { loading: false, candidates: [], error: e instanceof Error ? e.message : '후보 조회 실패' };
    }
    setResults(prev => ({ ...prev, [code]: next }));
  }, [product.id]);

  const loadCandidates = useCallback(() => {
    for (const code of PLATFORMS) void loadPlatform(code);
  }, [loadPlatform]);

  useEffect(() => { loadCandidates(); }, [loadCandidates]);

  const candidates = rankCandidates(PLATFORMS.flatMap(code => results[code].candidates));
  const anyLoading = PLATFORMS.some(code => results[code].loading);
  const allLoading = PLATFORMS.every(code => results[code].loading);

  // Close on Escape (not while a request is running).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  async function callApply(productNo: string, platform: string, dryRun: boolean): Promise<Plan | null> {
    const r = await fetch(`/api/products/${product.id}/apply-substitute-source`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ productNo, platform, dryRun }),
    });
    const j = await r.json();
    if (!j.success) {
      const msg = r.status === 409 && j.clash
        ? `이미 다른 상품(${j.clash.sku ?? j.clash.id})이 이 공급 상품을 쓰고 있어요.`
        : r.status === 503 && j.lookupFailed
          ? '공급사 조회가 잠시 안 돼요(요청이 몰렸거나 응답이 늦어요). 1~2분 뒤 다시 시도하세요.'
          : r.status === 409
          ? '선택한 상품이 판매중이 아니거나 재고가 없어요.'
          : (j.error ?? '요청 실패');
      throw new Error(msg);
    }
    return j.plan as Plan;
  }

  async function preview(productNo: string, platform: string, candidate: Candidate | null) {
    setBusy(true); setActionError(null);
    try {
      const p = await callApply(productNo, platform, true);
      setPicked({ productNo, platform, candidate });
      setPlan(p);
      setStage('preview');
    } catch (e) {
      setActionError(e instanceof Error ? e.message : '미리보기 실패');
    } finally {
      setBusy(false);
    }
  }

  async function confirmSwap() {
    if (!picked || !plan) return;
    const ok = window.confirm(
      `공급처를 교체합니다(앱 정보만 바뀌고 스토어는 아직 그대로예요).\n\n` +
      `현재: ${platformMeta(plan.from.platform).name} ${plan.from.supplierProductCode ?? '-'} (${won(plan.from.supplierPrice)})\n` +
      `교체: ${platformMeta(plan.to.platform).name} ${plan.to.supplierProductCode} (${won(plan.to.supplierPrice)}, ${plan.to.seller ?? '판매자 미상'})\n` +
      `판매자코드: ${plan.to.sellerProductCode} (스토어 반영 때 바뀜)\n\n계속할까요?`,
    );
    if (!ok) return;
    setBusy(true); setActionError(null);
    try {
      const p = await callApply(picked.productNo, picked.platform, false);
      setPlan(p);
      setStage('done');
      onApplied?.();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : '교체 실패');
    } finally {
      setBusy(false);
    }
  }

  const manualValid = PLATFORM_META[manualPlatform].valid.test(manualNo.trim());

  return (
    <div className="fixed inset-0 z-50 flex justify-end" style={{ background: 'rgba(0,0,0,0.35)' }}
      onClick={() => !busy && onClose()}>
      <aside className="h-full w-full max-w-md bg-white shadow-xl flex flex-col" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="px-4 py-3 flex items-start gap-3" style={{ background: '#fdf4ff', borderBottom: '1px solid #f5d0fe' }}>
          <div className="w-11 h-11 shrink-0 bg-gray-100 rounded-xl flex items-center justify-center text-gray-300 overflow-hidden">
            {product.mainImage
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={product.mainImage} alt="" className="w-full h-full object-cover" />
              : <Package size={18} />}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[11px] font-bold" style={{ color: '#86198f' }}>대체상품 찾기</p>
            <p className="text-sm font-bold text-gray-900 truncate">{product.name}</p>
            <p className="text-xs text-gray-500">판매가 {won(product.salePrice)}</p>
          </div>
          <button onClick={onClose} disabled={busy} aria-label="닫기" className="text-gray-400 hover:text-gray-600 p-1">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {/* Swap cautions (store ranking research) */}
          <div className="rounded-xl px-3 py-2.5" style={{ background: '#fffbeb', border: '1px solid #fde68a' }}>
            <p className="text-xs font-extrabold flex items-center gap-1.5" style={{ color: '#92400e' }}>
              <AlertTriangle size={13} />교체 전에 꼭 확인하세요
            </p>
            <ul className="mt-1 text-[11px] leading-relaxed list-disc pl-4" style={{ color: '#78350f' }}>
              <li>같은 카테고리의 같은 상품(옵션·스펙)인지 확인해요.</li>
              <li>스토어 상품명의 핵심 키워드는 그대로 유지해요.</li>
              <li>대표이미지를 크게 바꾸지 마세요. 검색순위가 흔들릴 수 있어요.</li>
            </ul>
          </div>

          {actionError && (
            <div className="rounded-xl px-3 py-2 text-xs font-semibold flex items-start gap-1.5" style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c' }}>
              <AlertTriangle size={13} className="shrink-0 mt-0.5" />{actionError}
            </div>
          )}

          {stage === 'pick' && (
            <>
              {allLoading && candidates.length === 0 ? (
                <div className="py-10 text-center text-sm text-gray-500 flex flex-col items-center gap-2">
                  <Loader2 size={22} className="animate-spin text-fuchsia-600" />
                  도매꾹·오너클랜에서 같은 상품을 찾는 중이에요
                  <span className="text-[11px] text-gray-400">도매꾹 결과부터 먼저 보여드려요</span>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-extrabold text-gray-700">후보 {candidates.length}개</p>
                    <button onClick={loadCandidates} disabled={busy || anyLoading}
                      className="ml-auto text-[11px] text-gray-500 inline-flex items-center gap-1 hover:text-gray-700 disabled:opacity-50">
                      <RefreshCw size={11} />전부 다시 찾기
                    </button>
                  </div>
                  {/* Per-platform status: still searching / failed (retry that platform only) */}
                  <div className="space-y-1">
                    {PLATFORMS.map(code => {
                      const r = results[code];
                      const name = PLATFORM_META[code].name;
                      if (r.loading) return (
                        <p key={code} className="text-[11px] text-gray-500 flex items-center gap-1.5">
                          <Loader2 size={11} className="animate-spin" />{name}에서{code === 'OWC' ? '도' : ''} 찾는 중이에요{code === 'OWC' ? ' (최대 35초)' : ''}
                        </p>
                      );
                      // V (2026-12-12): plain copy + retry; the raw reason stays folded.
                      if (r.error) {
                        const copy = sourceErrorCopy(code, r.error);
                        return (
                          <div key={code} className="text-[11px] text-amber-700">
                            <p className="flex items-center gap-1.5 flex-wrap">
                              <AlertTriangle size={11} className="shrink-0" />{copy.message} 그쪽 후보는 빠졌어요.
                              <button onClick={() => void loadPlatform(code)} disabled={busy}
                                className="font-extrabold underline inline-flex items-center gap-0.5">
                                <RefreshCw size={10} />다시 불러오기
                              </button>
                            </p>
                            {copy.detail && (
                              <details className="mt-0.5 ml-4">
                                <summary className="cursor-pointer text-gray-400">기술 사유 보기</summary>
                                <p className="mt-0.5 font-mono text-[10px] text-gray-500 break-all">{copy.detail}</p>
                              </details>
                            )}
                          </div>
                        );
                      }
                      return null;
                    })}
                  </div>
                  <ul className="space-y-2">
                    {candidates.map(c => (
                      <li key={`${c.platform}:${c.productNo}`} className="border border-gray-200 rounded-xl p-2.5 flex gap-2.5">
                        <div className="w-16 h-16 shrink-0 bg-gray-100 rounded-lg overflow-hidden flex items-center justify-center text-gray-300">
                          {c.thumbUrl
                            // eslint-disable-next-line @next/next/no-img-element
                            ? <img src={c.thumbUrl} alt="" className="w-full h-full object-cover" />
                            : <Package size={18} />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-gray-900 line-clamp-2"><PlatformBadge code={c.platform} /> {c.name}</p>
                          <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-gray-600">
                            <span>공급가 {won(c.supplierPrice)}</span>
                            <MarginText pct={c.grossMarginPct} />
                            <span>재고 {c.qty.toLocaleString('ko-KR')}</span>
                            <span>유사도 {Math.round(c.similarity * 100)}%</span>
                          </div>
                          <p className="text-[11px] text-gray-400 truncate">판매자 {c.sellerName ?? c.sellerId ?? '-'} · {c.productNo}</p>
                          <div className="mt-1.5 flex items-center gap-2">
                            <a href={c.url || `${DMM_ITEM_URL}${c.productNo}`} target="_blank" rel="noopener noreferrer"
                              className="text-[11px] font-bold text-gray-600 inline-flex items-center gap-1 underline">
                              {platformMeta(c.platform).name}에서 보기<ExternalLink size={10} />
                            </a>
                            <button onClick={() => void preview(c.productNo, c.platform, c)} disabled={busy}
                              className="ml-auto text-[11px] font-extrabold px-2.5 py-1 rounded-lg text-white inline-flex items-center gap-1"
                              style={{ background: busy ? '#9ca3af' : '#86198f' }}>
                              {busy ? <Loader2 size={11} className="animate-spin" /> : <ArrowRight size={11} />}
                              이 상품으로 미리보기
                            </button>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>

                  {/* Manual entry — always available, highlighted when nothing was found */}
                  <div className="rounded-xl p-3" style={{ background: candidates.length === 0 && !anyLoading ? '#fdf4ff' : '#f9fafb', border: `1px solid ${candidates.length === 0 && !anyLoading ? '#f5d0fe' : '#e5e7eb'}` }}>
                    <p className="text-xs font-extrabold text-gray-700">
                      {candidates.length === 0 && !anyLoading ? '자동으로 찾은 후보가 없어요' : '원하는 상품이 없나요?'}
                    </p>
                    <p className="text-[11px] text-gray-500 mt-0.5">도매꾹·도매매 상품번호나 오너클랜 상품코드를 직접 입력하세요.</p>
                    <div className="mt-2 flex gap-2">
                      <select value={manualPlatform} onChange={e => setManualPlatform(e.target.value as Platform)} aria-label="공급 플랫폼"
                        className="border border-gray-200 rounded-lg px-1.5 py-1.5 text-xs bg-white">
                        {PLATFORMS.map(pl => <option key={pl} value={pl}>{PLATFORM_META[pl].name}</option>)}
                      </select>
                      <input value={manualNo} onChange={e => setManualNo(e.target.value)} inputMode={manualPlatform === 'DMM' ? 'numeric' : 'text'}
                        placeholder={PLATFORM_META[manualPlatform].placeholder}
                        className="flex-1 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-fuchsia-300" />
                      <button onClick={() => void preview(manualNo.trim(), manualPlatform, null)} disabled={busy || !manualValid}
                        className="text-xs font-extrabold px-3 py-1.5 rounded-lg text-white inline-flex items-center gap-1"
                        style={{ background: busy || !manualValid ? '#9ca3af' : '#86198f' }}>
                        <Search size={12} />미리보기
                      </button>
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {stage === 'preview' && plan && (
            <div className="space-y-3">
              <p className="text-xs font-extrabold text-gray-700">교체 미리보기 (아직 바뀐 것 없음)</p>
              {picked?.candidate?.thumbUrl && (
                <div className="flex items-center gap-2">
                  <div className="w-14 h-14 rounded-lg overflow-hidden bg-gray-100">
                    {product.mainImage
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={product.mainImage} alt="" className="w-full h-full object-cover" /> : null}
                  </div>
                  <ArrowRight size={14} className="text-gray-400" />
                  <div className="w-14 h-14 rounded-lg overflow-hidden bg-gray-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={picked.candidate.thumbUrl} alt="" className="w-full h-full object-cover" />
                  </div>
                  <p className="text-[11px] text-gray-500 flex-1">사진이 같은 상품인지 비교해 보세요.</p>
                </div>
              )}
              <table className="w-full text-xs border border-gray-200 rounded-xl overflow-hidden">
                <thead>
                  <tr className="bg-gray-50 text-gray-500">
                    <th className="text-left px-2.5 py-1.5 font-semibold"></th>
                    <th className="text-left px-2.5 py-1.5 font-semibold">지금</th>
                    <th className="text-left px-2.5 py-1.5 font-semibold">교체 후</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t border-gray-100">
                    <td className="px-2.5 py-1.5 text-gray-500">공급 상품번호</td>
                    <td className="px-2.5 py-1.5 font-mono"><PlatformBadge code={plan.from.platform} /> {plan.from.supplierProductCode ?? '-'}</td>
                    <td className="px-2.5 py-1.5 font-mono font-bold"><PlatformBadge code={plan.to.platform} /> {plan.to.supplierProductCode}</td>
                  </tr>
                  <tr className="border-t border-gray-100">
                    <td className="px-2.5 py-1.5 text-gray-500">공급가</td>
                    <td className="px-2.5 py-1.5">{won(plan.from.supplierPrice)}</td>
                    <td className="px-2.5 py-1.5 font-bold">{won(plan.to.supplierPrice)}</td>
                  </tr>
                  <tr className="border-t border-gray-100">
                    <td className="px-2.5 py-1.5 text-gray-500">판매자</td>
                    <td className="px-2.5 py-1.5">-</td>
                    <td className="px-2.5 py-1.5">{plan.to.seller ?? '-'}</td>
                  </tr>
                  <tr className="border-t border-gray-100">
                    <td className="px-2.5 py-1.5 text-gray-500">재고</td>
                    <td className="px-2.5 py-1.5">-</td>
                    <td className="px-2.5 py-1.5">{plan.to.qty.toLocaleString('ko-KR')}</td>
                  </tr>
                  <tr className="border-t border-gray-100">
                    <td className="px-2.5 py-1.5 text-gray-500">판매자코드</td>
                    <td className="px-2.5 py-1.5 font-mono break-all">{plan.from.sellerProductCode ?? '-'}</td>
                    <td className="px-2.5 py-1.5 font-mono font-bold break-all">{plan.to.sellerProductCode}</td>
                  </tr>
                </tbody>
              </table>
              {plan.optionCode ? (
                <div className="rounded-xl px-3 py-2.5 text-[11px] leading-relaxed" style={{ background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e3a8a' }}>
                  <p className="font-extrabold">옵션별 공급처 상품이에요</p>
                  <p>메인 판매자코드는 그대로 둬요. 교체한 옵션의 판매자관리코드 칸에 <span className="font-mono font-bold">{plan.optionCode.code}</span>을(를) 넣으세요.</p>
                  <ul className="mt-1 list-disc pl-4">
                    {plan.optionCode.options.map(o => (
                      <li key={o.option}>{o.option} — 지금 <span className="font-mono">{o.code}</span></li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="text-[11px] text-gray-500">판매자코드는 새 공급처가 1순위이고, 기존 코드 중 아직 쓸 수 있는 공급처 코드는 예비 순위로 뒤에 남아요(문 닫은 공급처 코드는 빠져요). 교체 확정 때 앱에 저장되고, 스토어에는 씨앗심기에서 반영할 때 들어가요.</p>
              )}
              <p className="text-xs">판매가 {won(plan.product.salePrice)} 기준 <MarginText pct={plan.grossMarginPct} /> <span className="text-gray-400">(수수료·배송비 전)</span></p>
              {plan.grossMarginPct !== null && plan.grossMarginPct < 0 && (
                <p className="text-[11px] font-bold text-red-600">이대로면 팔수록 손해예요. 판매가를 먼저 확인하세요.</p>
              )}
              <div className="flex gap-2 pt-1">
                <button onClick={() => { setStage('pick'); setPlan(null); setPicked(null); setActionError(null); }} disabled={busy}
                  className="text-xs font-bold px-3 py-2 rounded-lg border border-gray-200 text-gray-600">다른 후보 보기</button>
                <button onClick={() => void confirmSwap()} disabled={busy}
                  className="flex-1 text-xs font-extrabold px-3 py-2 rounded-lg text-white inline-flex items-center justify-center gap-1.5"
                  style={{ background: busy ? '#9ca3af' : '#86198f' }}>
                  {busy ? <Loader2 size={13} className="animate-spin" /> : <ShieldAlert size={13} />}
                  교체 확정
                </button>
              </div>
              <p className="text-[11px] text-gray-400">교체 확정은 앱의 공급처 정보만 바꿔요. 스토어 반영은 다음 단계에서 직접 해요.</p>
            </div>
          )}

          {stage === 'done' && plan && (
            <div className="space-y-3">
              <div className="rounded-xl px-3 py-2.5 flex items-start gap-2" style={{ background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                <CheckCircle size={15} className="text-green-600 shrink-0 mt-0.5" />
                <p className="text-xs font-bold text-green-700">
                  공급처를 {plan.to.supplierProductCode}(으)로 교체했어요. 스토어는 아직 그대로예요.
                </p>
              </div>
              <div>
                <p className="text-xs font-extrabold text-gray-700 flex items-center gap-1.5"><ListChecks size={13} />남은 할 일</p>
                <ul className="mt-1.5 space-y-1.5">
                  {plan.nextSteps.map(s => (
                    <li key={s} className="flex items-start gap-2 text-xs text-gray-700">
                      <input type="checkbox" className="mt-0.5 w-3.5 h-3.5 rounded border-gray-300" />
                      <span>{s}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Link href={`/products/new?edit=${product.id}`}
                className="w-full text-xs font-extrabold px-3 py-2.5 rounded-lg text-white inline-flex items-center justify-center gap-1.5"
                style={{ background: '#86198f', textDecoration: 'none' }}>
                씨앗심기에서 스토어 반영<ArrowRight size={13} />
              </Link>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
