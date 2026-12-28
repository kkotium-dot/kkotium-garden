'use client';
// MarginAdvisorPanel.tsx
// Power-seller margin advisory panel
// - Shows when category (d1/d2/d3) is selected
// - Works on both /crawl and /products/new
// - No crawling required — pure category + price based

import { useMemo } from 'react';
import { TrendingUp, TrendingDown, AlertTriangle, Info, Zap } from 'lucide-react';
import { getMarginAdvice, getSeasonContext } from '@/lib/naver-margin-advisor';
import { useSellerGrade } from '@/lib/hooks/useSellerGrade';
import { formatFeeRate, getMarginRatesByGrade } from '@/lib/naver-fee-rates-2026';
import { productMargin, priceForTargetMargin, type InstantDiscount } from '@/lib/products/product-margin';

interface MarginAdvisorPanelProps {
  d1: string;
  d2: string;
  d3: string;
  supplierPrice: number;
  salePrice: number;
  shippingFee?: number;
  // MARGIN-FIX: who pays the shipping; the advisor math takes the seller's net
  // shipping cost from the single rule. Omitted -> seller pays (old behaviour).
  shippingFeeType?: string;
  // MARGIN-FIX-2: the instant discount (form value + unit). The margin is on the
  // price after it — the same single rule as the list and the calculator.
  instantDiscount?: number;
  discountUnit?: '%' | 'won';
  // Callbacks to apply recommended price
  onApplySalePrice?: (price: number) => void;
}

export default function MarginAdvisorPanel({
  d1,
  d2,
  d3,
  supplierPrice,
  salePrice,
  shippingFee = 3000,
  shippingFeeType,
  instantDiscount = 0,
  discountUnit = 'won',
  onApplySalePrice,
}: MarginAdvisorPanelProps) {
  const sellerGrade = useSellerGrade();

  const advice = useMemo(() => {
    if (!d1 || !d3) return null;
    return getMarginAdvice(d1, d2, d3, sellerGrade);
  }, [d1, d2, d3, sellerGrade]);

  const season = useMemo(() => {
    if (!advice) return null;
    return getSeasonContext(advice);
  }, [advice]);

  const calculations = useMemo(() => {
    if (!advice || supplierPrice <= 0) return null;
    // MARGIN-FIX-2: one number with the list / 꿀통지수 / calculator — the single
    // rule (product-margin.ts): price after the instant discount, seller-grade
    // fee, net shipping. It used the list price before (no discount), which is
    // why it read higher than the calculator even with 5% return risk taken off.
    // The typical return rate is shown beside it, not mixed into the number.
    const rates = getMarginRatesByGrade(sellerGrade);
    const fee = rates.feeRate;
    const returnRate = advice.returnRateTypical;
    const shipping = { shippingFeeType, shippingFee };
    const discount: InstantDiscount = { unit: discountUnit === '%' ? 'PERCENT' : 'WON', value: instantDiscount };
    const target = (pct: number) => priceForTargetMargin(supplierPrice, shipping, pct, rates, discount);
    const breakeven = target(0);
    const recMin = target(advice.marginMin);
    const recRecommended = target(advice.marginRecommended);
    const recGood = target(advice.marginGood);
    const currentNetMargin = salePrice > 0
      ? Math.round(productMargin(supplierPrice, salePrice, shipping, rates, discount).margin * 10) / 10
      : null;

    return { breakeven, recMin, recRecommended, recGood, currentNetMargin, fee, returnRate };
  }, [advice, supplierPrice, salePrice, shippingFee, shippingFeeType, instantDiscount, discountUnit, sellerGrade]);

  if (!advice) return null;

  const hasPrice = supplierPrice > 0;
  const netMargin = calculations?.currentNetMargin ?? null;
  const marginStatus = netMargin === null ? 'none'
    : netMargin < 0 ? 'loss'
    : netMargin < advice.marginMin ? 'danger'
    : netMargin < advice.marginRecommended ? 'warning'
    : netMargin < advice.marginGood ? 'ok'
    : 'good';

  const marginColor = {
    none: '#756B6B', loss: '#E62310', danger: '#E62310',
    warning: '#201010', ok: '#201010', good: '#201010',
  }[marginStatus];

  return (
    <div style={{
      background: '#FFFFFF',
      border: '1px solid #201010',
      borderRadius: 0,
      overflow: 'hidden',
    }}>
      {/* Header */}
      <div style={{
        background: '#FFF3F9',
        borderBottom: '1px solid #201010',
        padding: '10px 14px',
        display: 'flex',
        alignItems: 'center',
        gap: 8,
      }}>
        <Zap size={13} color="#E62310" strokeWidth={2.5} />
        <span style={{ fontSize: 11, fontWeight: 900, color: '#E62310', letterSpacing: '0.12em', textTransform: 'uppercase', fontFamily: "'Arial Black', Impact, sans-serif" }}>
          마진 어드바이저
        </span>
        <span style={{ fontSize: 11, color: '#756B6B', marginLeft: 2 }}>
          {d1} &gt; {d2} {d3 ? `> ${d3}` : ''}
        </span>
        {season?.isNowPeakSeason && (
          <span style={{ marginLeft: 'auto', padding: '2px 8px', background: '#FFF3F9', border: '1px solid #E62310', borderRadius: 99, fontSize: 10, fontWeight: 700, color: '#E62310' }}>
            성수기
          </span>
        )}
        {season?.isNowOffSeason && advice.isSeasonal && (
          <span style={{ marginLeft: 'auto', padding: '2px 8px', background: '#FFF7FB', border: '1px solid #201010', borderRadius: 99, fontSize: 10, fontWeight: 700, color: '#756B6B' }}>
            비수기
          </span>
        )}
      </div>

      <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>

        {/* Current margin status */}
        {hasPrice && netMargin !== null && (
          <div style={{
            padding: '10px 12px',
            background: marginStatus === 'loss' || marginStatus === 'danger' ? '#FFF3F9' : marginStatus === 'warning' ? '#FFF7FB' : '#FFF7FB',
            border: `1px solid ${marginStatus === 'loss' || marginStatus === 'danger' ? '#E62310' : marginStatus === 'warning' ? '#201010' : '#201010'}`,
            borderRadius: 0,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {netMargin >= 0
                  ? <TrendingUp size={14} color={marginColor} />
                  : <TrendingDown size={14} color={marginColor} />
                }
                <span style={{ fontSize: 12, fontWeight: 700, color: '#201010' }}>현재 순마진율</span>
                <span style={{ fontSize: 10, color: '#756B6B' }}>(할인 후 · 반품 {calculations?.returnRate}% 반영 시 {((netMargin ?? 0) - (calculations?.returnRate ?? 0)).toFixed(1)}%)</span>
              </div>
              <span style={{ fontSize: 20, fontWeight: 900, color: marginColor }}>
                {netMargin.toFixed(1)}%
              </span>
            </div>
            <p style={{ fontSize: 11, color: marginColor, marginTop: 4, fontWeight: 600 }}>
              {marginStatus === 'loss' && `손실 구간 — 최소 ${calculations?.recMin.toLocaleString()}원 이상으로 올려야 합니다`}
              {marginStatus === 'danger' && `위험 구간 — 반품 1건에 적자 전환 가능 (권장 최소 ${advice.marginMin}%)`}
              {marginStatus === 'warning' && `보통 — 파워셀러 권장 마진(${advice.marginRecommended}%)에 미달`}
              {marginStatus === 'ok' && `양호 — 파워셀러 권장 마진 달성`}
              {marginStatus === 'good' && `우수 — 상위 셀러 수준의 마진율`}
            </p>
          </div>
        )}

        {/* Recommended prices */}
        {hasPrice && calculations && (
          <div>
            <p style={{ fontSize: 11, fontWeight: 700, color: '#756B6B', marginBottom: 6 }}>
              추천 판매가 (도매가 {supplierPrice.toLocaleString()}원 기준)
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
              {[
                { label: `최소 ${advice.marginMin}%`, price: calculations.recMin, color: '#E62310', bg: '#FFF3F9' },
                { label: `권장 ${advice.marginRecommended}%`, price: calculations.recRecommended, color: '#201010', bg: '#FFF7FB' },
                { label: `우수 ${advice.marginGood}%`, price: calculations.recGood, color: '#201010', bg: '#FFF7FB' },
              ].map(({ label, price, color, bg }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => onApplySalePrice?.(price)}
                  style={{
                    padding: '8px 6px',
                    background: bg,
                    border: `1px solid ${color}`,
                    borderRadius: 0,
                    cursor: onApplySalePrice ? 'pointer' : 'default',
                    textAlign: 'center',
                    transition: 'all 0.15s',
                  }}
                  onMouseEnter={e => { if (onApplySalePrice) (e.currentTarget as HTMLElement).style.borderColor = color; }}
                  onMouseLeave={e => { if (onApplySalePrice) (e.currentTarget as HTMLElement).style.borderColor = `${color}44`; }}
                >
                  <p style={{ fontSize: 9, color, fontWeight: 700, marginBottom: 2 }}>{label}</p>
                  <p style={{ fontSize: 13, fontWeight: 900, color }}>{price.toLocaleString()}원</p>
                  {onApplySalePrice && <p style={{ fontSize: 9, color: '#756B6B', marginTop: 1 }}>클릭 적용</p>}
                </button>
              ))}
            </div>
            <p style={{ fontSize: 10, color: '#756B6B', marginTop: 4 }}>
              손익분기: {calculations.breakeven.toLocaleString()}원 · 즉시할인·네이버수수료{formatFeeRate(calculations.fee)}·배송비 반영(반품 제외)
            </p>
          </div>
        )}

        {/* Return rate info */}
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '8px 10px', background: '#FFFFFF', borderRadius: 0, border: '1px solid #201010' }}>
          <Info size={12} color="#E62310" style={{ flexShrink: 0, marginTop: 1 }} />
          <div>
            <span style={{ fontSize: 11, fontWeight: 700, color: '#756B6B' }}>예상 반품률: </span>
            <span style={{ fontSize: 11, color: '#E62310', fontWeight: 700 }}>
              {advice.returnRateMin}~{advice.returnRateMax}% (평균 {advice.returnRateTypical}%)
            </span>
            <span style={{ fontSize: 10, color: '#756B6B', marginLeft: 4 }}>— {advice.returnRateReason}</span>
          </div>
        </div>

        {/* Season alert */}
        {advice.isSeasonal && season && (
          <div style={{ padding: '7px 10px', background: '#FFF3F9', borderRadius: 0, border: '1px solid #E62310', display: 'flex', gap: 6 }}>
            <AlertTriangle size={12} color="#E62310" style={{ flexShrink: 0, marginTop: 1 }} />
            <div>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#E62310' }}>시즌 상품 주의 </span>
              <span style={{ fontSize: 10, color: '#E62310' }}>
                성수기: {season.peakMonthsLabel}
                {advice.seasonNote && ` — ${advice.seasonNote}`}
              </span>
              {season.isNowOffSeason && (
                <p style={{ fontSize: 10, color: '#E62310', marginTop: 2, fontWeight: 600 }}>
                  현재 비수기 — 재고 최소화, 시즌 전 대량 주문 계획 권장
                </p>
              )}
            </div>
          </div>
        )}

        {/* Strategy */}
        <div style={{ padding: '7px 10px', background: '#FFF7FB', borderRadius: 0, border: '1px solid #201010' }}>
          <p style={{ fontSize: 10, fontWeight: 700, color: '#201010', marginBottom: 3 }}>파워셀러 전략</p>
          <p style={{ fontSize: 11, color: '#201010' }}>{advice.pricingStrategy}</p>
        </div>

        {/* Warnings */}
        {advice.warnings.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {advice.warnings.map((w, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 5, fontSize: 10, color: '#E62310' }}>
                <span style={{ flexShrink: 0, marginTop: 1 }}>!</span>
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        {/* Tips */}
        {advice.tips.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {advice.tips.map((t, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 5, fontSize: 10, color: '#201010' }}>
                <span style={{ flexShrink: 0, marginTop: 1 }}>+</span>
                <span>{t}</span>
              </div>
            ))}
          </div>
        )}

      </div>
    </div>
  );
}
