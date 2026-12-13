'use client';
// PAR-3 (ORDER-SYNC-SILENT, #424): control tower warning for the order-sync cron.
// Hidden while healthy. No manual cron trigger from here.
import { useEffect, useState } from 'react';

interface Health {
  warn: boolean;
  reasons: string[];
  latest: { at: string; outcome: string | null; durationMs: number | null; error: string | null } | null;
  medianMs: number | null;
  recentOrders: number;
}

const REASON: Record<string, string> = {
  failed: '마지막 실행이 실패했어요',
  stale: '36시간 넘게 실행 기록이 없어요',
  durationOutlier: '걸린 시간이 평소와 크게 달라요',
  tooFast: '실제 조회라기엔 너무 빨리 끝났어요',
  noNewOrders: '최근 3일 새 주문 0건',
};

const sec = (ms: number | null) => (ms == null ? '-' : `${(ms / 1000).toFixed(1)}초`);

export default function OrderSyncHealthBadge() {
  const [h, setH] = useState<Health | null>(null);
  useEffect(() => {
    fetch('/api/control/order-sync-health', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => { if (j?.success) setH(j); })
      .catch(() => {});
  }, []);
  if (!h || !h.warn) return null;
  return (
    <div role="alert" style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '12px 16px', background: '#FFFFFF', border: '1px solid #201010' }}>
      <span style={{ minWidth: 22, height: 22, borderRadius: 11, background: '#E62310', color: '#fff', fontSize: 12, fontWeight: 700, lineHeight: '22px', textAlign: 'center' }}>!</span>
      <div style={{ fontSize: 13, color: '#201010' }}>
        <b>주문 동기화 점검 필요</b>
        <span style={{ color: 'rgba(32,16,16,.62)', marginLeft: 8 }}>{h.reasons.map((r) => REASON[r] ?? r).join(' · ')}</span>
        <p style={{ margin: '2px 0 0', fontSize: 11, color: 'rgba(32,16,16,.62)' }}>
          마지막 실행 {h.latest ? new Date(h.latest.at).toLocaleString('ko-KR') : '-'} · 결과 {h.latest?.outcome ?? '-'} · 걸린 시간 {sec(h.latest?.durationMs ?? null)} (평소 {sec(h.medianMs)})
          {h.latest?.error ? ` · ${h.latest.error.slice(0, 120)}` : ''}
        </p>
      </div>
    </div>
  );
}
