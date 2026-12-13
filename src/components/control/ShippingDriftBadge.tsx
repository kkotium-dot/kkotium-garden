'use client';
// PAR-1 (2026-12-13): control tower badge for shipping drift (recipe <-> DB <-> store).
// Hidden when nothing disagrees. No automatic fix (#409): the operator checks with
// scripts/sync-shipping-from-store.ts (dry-run by default).
import { useEffect, useState } from 'react';

interface Drift { recipeDb: number; storeMismatch: number | null; storeCheckedAt: string | null; total: number }

export default function ShippingDriftBadge() {
  const [d, setD] = useState<Drift | null>(null);
  useEffect(() => {
    fetch('/api/control/shipping-drift', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => { if (j?.success) setD(j); })
      .catch(() => {});
  }, []);
  if (!d || d.total <= 0) return null;
  const when = d.storeCheckedAt ? new Date(d.storeCheckedAt).toLocaleDateString('ko-KR') : null;
  return (
    <div
      role="status"
      style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', background: '#FFFFFF', border: '1px solid #201010' }}
    >
      <span style={{ minWidth: 22, height: 22, borderRadius: 11, background: '#E62310', color: '#fff', fontSize: 12, fontWeight: 700, lineHeight: '22px', textAlign: 'center', padding: '0 7px' }}>
        {d.total}
      </span>
      <div style={{ fontSize: 13, color: '#201010' }}>
        <b>배송 설정 불일치 {d.total}개</b>
        <span style={{ color: 'rgba(32,16,16,.62)', marginLeft: 8 }}>
          레시피↔상품 {d.recipeDb} · 스토어↔상품 {d.storeMismatch ?? '-'}{when ? ` (매일 점검 ${when})` : ''}
        </span>
        <p style={{ margin: '2px 0 0', fontSize: 11, color: 'rgba(32,16,16,.62)' }}>
          자동으로 고치지 않아요. 배송 재동기화 스크립트(dry-run)로 바뀔 값을 먼저 확인하세요.
        </p>
      </div>
    </div>
  );
}
