'use client';
// src/components/products/LinkNaverDialog.tsx
// ============================================================================
// D (2026-12-10) — connect an unpublished app draft to the listing that is
// already on the Naver store (imported "NAVER-<no>" row).
//
// Flow: 3 name-similar imported listings (or a typed Naver product no.) ->
// preview (POST /api/products/link-naver dryRun:true, prefer:'naver') ->
// confirm (dryRun:false). prefer='naver' = D-LINK-2: the store listing is the
// truth; only sourcing facts come from the draft, then the draft is deleted.
// App DB only — the route never writes to Naver.
// ============================================================================

import { useMemo, useState } from 'react';
import { X, Link2, Loader2, AlertTriangle, CheckCircle2, Search } from 'lucide-react';

export interface LinkDraft {
  id: string;
  name: string;
  sku: string;
}

export interface LinkShell {
  id: string;
  name: string;
  sku: string;
  naverProductId: string;
  naver_status_type?: string | null;
}

interface LinkPlan {
  mode?: string;
  keep?: { id: string; sku: string; name: string; naverStatus?: string | null };
  takeFromDraft?: string[];
  deletes?: Array<{ id: string; sku: string; name: string } | string>;
}

// Same scorer as substitute-finder.ts nameSimilarity. That module imports the
// server-side adapter registry, so a client component cannot import it.
function tokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[\[\]【】()<>《》"'.,/+!~_-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}
function nameSimilarity(a: string, b: string): number {
  const ta = new Set(tokens(a));
  const tb = new Set(tokens(b));
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) {
    if (tb.has(t)) { inter += 1; continue; }
    for (const u of tb) { if (u.includes(t) || t.includes(u)) { inter += 0.6; break; } }
  }
  return Math.min(1, inter / Math.min(ta.size, tb.size));
}

const CANDIDATE_COUNT = 3;

const FIELD_KO: Record<string, string> = {
  supplier: '공급사',
  supplier_product_code: '공급처 상품번호',
  supplier_platform_code: '공급처 플랫폼',
  supplierPrice: '공급가',
  shipping_template_id: '배송 템플릿',
  shippingFee: '배송비',
};

export default function LinkNaverDialog({ draft, shells, onClose, onLinked }: {
  draft: LinkDraft;
  shells: LinkShell[];
  onClose: () => void;
  onLinked: () => void;
}) {
  const candidates = useMemo(() => shells
    .map((s) => ({ shell: s, score: nameSimilarity(draft.name, s.name) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, CANDIDATE_COUNT), [draft.name, shells]);

  const [picked, setPicked] = useState<string>(candidates[0]?.shell.naverProductId ?? '');
  const [manual, setManual] = useState('');
  const [plan, setPlan] = useState<LinkPlan | null>(null);
  const [busy, setBusy] = useState<'preview' | 'apply' | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const target = manual.trim() || picked;

  const call = async (dryRun: boolean) => {
    setBusy(dryRun ? 'preview' : 'apply');
    setError('');
    try {
      const r = await fetch('/api/products/link-naver', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ draftId: draft.id, naverProductId: target, prefer: 'naver', dryRun }),
      });
      const d = await r.json();
      if (!d.success) { setError(d.error ?? '연결 실패'); return; }
      if (dryRun) setPlan(d.plan ?? {});
      else { setDone(true); onLinked(); }
    } catch {
      setError('네트워크 오류');
    } finally {
      setBusy(null);
    }
  };

  const deletesLabel = (plan?.deletes ?? []).map((x) => (typeof x === 'string' ? x : `${x.name} (${x.sku})`));

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 20 }}
      onClick={() => !busy && onClose()}>
      <div style={{ background: '#fff', borderRadius: 18, padding: 22, width: '100%', maxWidth: 520, maxHeight: 'calc(85vh / var(--ui-scale, 1))', overflowY: 'auto', boxShadow: '0 8px 40px rgba(230,35,16,0.13)' }}
        onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, fontSize: 16, color: '#1a0a0a' }}>
            <Link2 size={16} color="#F63B28" /> 네이버 상품과 연결
          </div>
          <button onClick={() => !busy && onClose()} aria-label="닫기" style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#B0A0A8', display: 'flex' }}>
            <X size={16} />
          </button>
        </div>
        <div style={{ fontSize: 12, color: '#8a6f78', marginBottom: 12, lineHeight: 1.5, wordBreak: 'keep-all' }}>
          <b>{draft.name}</b> 초안을 스토어에 이미 올라간 상품과 합칩니다. 스토어 정보(상품명·이미지·가격·상세)가 기준이고,
          초안에서는 공급사·공급가 같은 소싱 정보만 가져옵니다. 네이버에는 아무것도 보내지 않습니다.
        </div>

        {done ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '16px 14px', borderRadius: 12, background: '#f0fdf4', color: '#15803d', fontSize: 13, fontWeight: 700 }}>
            <CheckCircle2 size={16} /> 연결했습니다. 초안은 스토어 상품으로 합쳐졌어요.
          </div>
        ) : (
          <>
            <div style={{ fontSize: 11, fontWeight: 800, color: '#B0A0A8', marginBottom: 6 }}>이름이 비슷한 스토어 상품</div>
            {candidates.length === 0 && (
              <div style={{ fontSize: 12, color: '#9ca3af', padding: '8px 0' }}>비슷한 상품이 없어요. 아래에 네이버 상품번호를 직접 넣어 주세요.</div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {candidates.map(({ shell, score }) => (
                <label key={shell.id} style={{
                  display: 'flex', alignItems: 'center', gap: 10, padding: '9px 10px', borderRadius: 10, cursor: 'pointer',
                  border: '1.5px solid ' + (!manual && picked === shell.naverProductId ? '#F63B28' : '#F8DCE5'),
                }}>
                  <input type="radio" name="link-target" checked={!manual && picked === shell.naverProductId}
                    onChange={() => { setPicked(shell.naverProductId); setManual(''); setPlan(null); }}
                    style={{ accentColor: '#F63B28' }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: '#1a0a0a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{shell.name}</div>
                    <div style={{ fontSize: 10, color: '#B0A0A8' }}>네이버 {shell.naverProductId}{shell.naver_status_type ? ` · ${shell.naver_status_type}` : ''}</div>
                  </div>
                  <span style={{ fontSize: 10, fontWeight: 700, color: '#6b7280', flexShrink: 0 }}>유사도 {Math.round(score * 100)}%</span>
                </label>
              ))}
            </div>

            <div style={{ position: 'relative', marginTop: 10 }}>
              <Search size={12} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#D4B0BC' }} />
              <input value={manual} onChange={(e) => { setManual(e.target.value.replace(/\D/g, '')); setPlan(null); }}
                placeholder="또는 네이버 원상품번호 직접 입력"
                style={{ width: '100%', padding: '8px 10px 8px 28px', fontSize: 12, border: '1.5px solid #F8DCE5', borderRadius: 9, outline: 'none', boxSizing: 'border-box' }} />
            </div>

            {plan && (
              <div style={{ marginTop: 12, padding: 12, borderRadius: 12, background: '#FFF8FA', border: '1px solid #F8DCE5', fontSize: 12, color: '#3a2a30', lineHeight: 1.6 }}>
                <div style={{ fontWeight: 800, marginBottom: 4 }}>미리보기</div>
                {plan.keep && <div>남는 상품: <b>{plan.keep.name}</b> ({plan.keep.sku})</div>}
                <div>초안에서 가져올 정보: {(plan.takeFromDraft ?? []).length ? (plan.takeFromDraft ?? []).map((k) => FIELD_KO[k] ?? k).join(', ') : '없음(스토어 상품에 이미 있음)'}</div>
                <div style={{ color: '#b91c1c' }}>지워지는 상품: {deletesLabel.join(', ') || '-'}</div>
              </div>
            )}

            {error && (
              <div style={{ marginTop: 10, fontSize: 12, color: '#b91c1c', display: 'flex', alignItems: 'center', gap: 6 }}>
                <AlertTriangle size={12} /> {error}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
              <button onClick={onClose} disabled={!!busy} style={{ padding: '8px 14px', borderRadius: 9, border: '1.5px solid #F8DCE5', background: '#fff', fontSize: 12, fontWeight: 700, color: '#8a6f78', cursor: 'pointer' }}>
                취소
              </button>
              {!plan ? (
                <button onClick={() => call(true)} disabled={!target || !!busy} style={{
                  display: 'flex', alignItems: 'center', gap: 5, padding: '8px 14px', borderRadius: 9, border: 'none',
                  background: target ? '#F63B28' : '#d1d5db', color: '#fff', fontSize: 12, fontWeight: 700, cursor: target ? 'pointer' : 'not-allowed',
                }}>
                  {busy === 'preview' ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />} 미리보기
                </button>
              ) : (
                <button onClick={() => call(false)} disabled={!!busy} style={{
                  display: 'flex', alignItems: 'center', gap: 5, padding: '8px 14px', borderRadius: 9, border: 'none',
                  background: '#16a34a', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer',
                }}>
                  {busy === 'apply' ? <Loader2 size={12} className="animate-spin" /> : <Link2 size={12} />} 연결 확정
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
