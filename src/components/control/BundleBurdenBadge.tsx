'use client';
// SHIP-MARGIN-3 (2026-12-14): control tower badge when this month's bundle
// shipping extra burden goes over the monthly budget. Hidden otherwise.
// No automatic fix: the operator decides (price, threshold, bundle group).
import { useEffect, useState } from 'react';

export interface BundleBurden {
  month: string;
  budget: number;
  checkouts: number;
  multiSupplier: number;
  freeCount: number;
  received: number;
  paid: number;
  extra: number;
  overBudget: boolean;
}

export function useBundleBurden(): BundleBurden | null {
  const [d, setD] = useState<BundleBurden | null>(null);
  useEffect(() => {
    fetch('/api/control/bundle-burden', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => { if (j?.success) setD(j); })
      .catch(() => {});
  }, []);
  return d;
}

const won = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`;

export default function BundleBurdenBadge() {
  const d = useBundleBurden();
  if (!d || !d.overBudget) return null;
  return (
    <div
      role="status"
      style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', background: '#FFFFFF', border: '1px solid #201010' }}
    >
      <span style={{ minWidth: 22, height: 22, borderRadius: 11, background: '#E62310', color: '#fff', fontSize: 12, fontWeight: 700, lineHeight: '22px', textAlign: 'center', padding: '0 7px' }}>
        !
      </span>
      <div style={{ fontSize: 13, color: '#201010' }}>
        <b>합배송 추가 부담 예산 초과 · {won(d.extra)} / {won(d.budget)}</b>
        <span style={{ color: 'rgba(32,16,16,.62)', marginLeft: 8 }}>
          {d.month} · 주문 {d.checkouts}건 · 무료 판정 {d.freeCount} · 공급사 섞임 {d.multiSupplier}
        </span>
        <p style={{ margin: '2px 0 0', fontSize: 11, color: 'rgba(32,16,16,.62)' }}>
          자동으로 고치지 않아요. 공급사에 낸 배송비 {won(d.paid)} - 받은 배송비 {won(d.received)} (합배송 정책 기준 계산).
        </p>
      </div>
    </div>
  );
}
