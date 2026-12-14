'use client';
// SHIP-MARGIN-3 (2026-12-14): one dashboard line — this month's bundle shipping
// extra burden against the monthly budget. Box rule: square, 1px ink, paper.
import Link from 'next/link';
import { useBundleBurden } from '@/components/control/BundleBurdenBadge';

const won = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`;

export default function BundleBurdenLine() {
  const d = useBundleBurden();
  if (!d) return null;
  return (
    <Link
      href="/control"
      style={{
        display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 16px',
        background: '#FFFFFF', border: '1px solid #201010', color: '#201010', fontSize: 13, textDecoration: 'none',
      }}
    >
      <b>이번 달 합배송 추가 부담</b>
      <span style={{ fontWeight: 700, color: d.overBudget ? '#E62310' : '#201010' }}>
        {won(d.extra)} / 예산 {won(d.budget)}
      </span>
      <span style={{ color: 'rgba(32,16,16,.62)', fontSize: 12 }}>
        {d.overBudget ? '예산 초과 · 관제탑 확인' : `주문 ${d.checkouts}건 · 무료 판정 ${d.freeCount}`}
      </span>
    </Link>
  );
}
