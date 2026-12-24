// src/components/products/MarginCalculator.tsx
// Margin calculator: 2026 Naver fee rates by d1 category
// - Category fee: real-time from d1 name via getNaverFeeRateByD1
// - Packaging default: 0 won
// - Fee breakdown: shows order management + sales fee components

'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Search, TrendingUp, TrendingDown, Target, Calculator,
  ChevronDown, ChevronUp, RotateCcw, RefreshCw,
} from 'lucide-react';
import { getNaverFeeRate, getNaverFeeRateByD1, getNaverFeeBreakdown, getMarginProfile, getMarginRatesByGrade, type SalesChannel, formatFeeRate } from '@/lib/naver-fee-rates-2026';
import { useSellerGrade } from '@/lib/hooks/useSellerGrade';
import { sellerShippingCost, shippingCostLabel, productMargin, shippingScenarioMargins } from '@/lib/products/product-margin';
import { getReturnCareFee } from '@/lib/return-care-fees';
import ElevatedDropdown from '@/components/common/ElevatedDropdown';
import { NumberInput } from '@/components/common/NumberInput';

// ----------------------------------------------------------------
// Types
// ----------------------------------------------------------------
interface MarginCalculatorProps {
  supplierPrice: number;
  salePrice: number;
  instantDiscount?: number;
  discountUnit?: '%' | 'won';
  shippingFee?: number;
  // MARGIN-FIX: who pays the shipping (paid/유료, free/무료, 조건부 무료) and what
  // the supplier charges to ship. The seller's shipping cost comes from the
  // single rule (product-margin.ts sellerShippingCost). Type omitted -> seller pays.
  shippingFeeType?: string;
  supplierShippingFee?: number;
  /** PAR-2: conditional free threshold; the sale price after discount decides who pays. */
  freeShippingThreshold?: number;
  /** SHIP-SUP-EDIT: false = the supplier fee has no source; the calculator says so. */
  supplierShippingFeeKnown?: boolean;
  categoryPath?: string;
  categoryCode?: string;
  onSupplierPriceChange: (price: number) => void;
  onSalePriceChange: (price: number) => void;
  onInstantDiscountChange?: (discount: number) => void;
  // DISCOUNT-UNIT: round-trip the unit back to the form (which holds '%'|'won').
  onDiscountUnitChange?: (unit: '%' | 'won') => void;
  onCategoryChange?: (cat: { code: string; fullPath: string }) => void;
}

interface LocalState {
  supplierPrice: number;
  salePrice: number;
  instantDiscount: number;
  // DISCOUNT-UNIT: how instantDiscount is interpreted — a flat won amount or a
  // percent of salePrice (Naver-style). Internal 'percent'; prop uses '%'.
  discountUnit: 'won' | 'percent';
  shippingFee: number;
  packagingCost: number;
  returnRiskRate: number;
  adCostRate: number;     // ad cost as % of sale price (CPC estimate)
  targetMargin: number;
  feeRateOverride: number | null;
  returnCareFee: number;  // E-4: per-order return care fee
  reviewRewardCost: number; // E-2C: avg review reward per order
  salesChannel: SalesChannel; // 2025.06.02 reform: normal exposure vs marketing link
}

interface CostBreakdown {
  effectivePrice: number;
  discountAmount: number;  // DISCOUNT-UNIT: resolved won amount actually deducted
  naverFee: number;
  naverFeeRate: number;
  orderMgmtFee: number;
  salesFee: number;
  shippingCost: number;
  packagingCost: number;
  returnRisk: number;
  adCost: number;
  returnCareFee: number;  // E-4
  reviewRewardCost: number; // E-2C
  totalCost: number;
  profit: number;
  marginRate: number;
  roi: number;
}

// ----------------------------------------------------------------
// Constants
// ----------------------------------------------------------------
const DEFAULTS: LocalState = {
  supplierPrice: 0,
  salePrice: 0,
  instantDiscount: 0,
  discountUnit: 'won',
  shippingFee: 0,
  packagingCost: 0,
  returnRiskRate: 1,
  adCostRate: 0,
  targetMargin: 35,
  feeRateOverride: null,
  returnCareFee: 0,
  reviewRewardCost: 0,
  salesChannel: 'normal',
};

const MARGIN_LEVELS = [
  { min: 50, labelKr: '우수', color: 'text-[var(--gd-ink)]', bg: 'bg-white', border: 'border-[var(--gd-ink)]' },
  { min: 30, labelKr: '양호', color: 'text-[var(--gd-ink)]', bg: 'bg-white', border: 'border-[var(--gd-ink)]' },
  { min: 15, labelKr: '보통', color: 'text-[var(--gd-red)]', bg: 'bg-[var(--gd-blush)]', border: 'border-[var(--gd-red)]' },
  { min: -Infinity, labelKr: '낮음', color: 'text-[var(--gd-red)]', bg: 'bg-[var(--gd-blush)]', border: 'border-[var(--gd-red)]' },
] as const;

// ----------------------------------------------------------------
// Inline category search
// ----------------------------------------------------------------
interface CatEntry { code: string; d1: string; d2: string; d3: string; d4: string; fullPath: string; }

let _catCache: CatEntry[] | null = null;

function MarginCategorySearch({
  value,
  onChange,
}: {
  value?: string;
  onChange: (cat: { code: string; fullPath: string; d1: string } | null) => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CatEntry[]>([]);
  const [allCats, setAllCats] = useState<CatEntry[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (_catCache) { setAllCats(_catCache); return; }
      setLoading(true);
      try {
        const mod = await import('@/lib/naver/naver-categories-full');
        if (!cancelled && mod.NAVER_CATEGORIES_FULL) {
          const mapped = mod.NAVER_CATEGORIES_FULL.map((c: any) => ({
            code: c.code, d1: c.d1, d2: c.d2, d3: c.d3, d4: c.d4, fullPath: c.fullPath,
          }));
          _catCache = mapped;
          setAllCats(mapped);
        }
      } catch {
        try {
          const res = await fetch('/api/naver/categories');
          if (res.ok) {
            const data = await res.json();
            const mapped = (data.categories || []).map((c: any) => ({
              code: c.categoryCode || c.code,
              d1: c.depth1 || c.d1 || '',
              d2: c.depth2 || c.d2 || '',
              d3: c.depth3 || c.d3 || '',
              d4: c.depth4 || c.d4 || '',
              fullPath: c.fullPath || c.full_path || '',
            }));
            _catCache = mapped;
            if (!cancelled) setAllCats(mapped);
          }
        } catch { /* silent */ }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, []);

  // Outside-click close handled by ElevatedDropdown (portal-panel aware) so the
  // result list can escape the Tower rail's overflow clip (#149).

  useEffect(() => {
    if (!query.trim()) { setResults([]); return; }
    const q = query.toLowerCase();
    setResults(allCats.filter(c => c.fullPath.toLowerCase().includes(q)).slice(0, 30));
  }, [query, allCats]);

  const handleSelect = (cat: CatEntry) => {
    onChange({ code: cat.code, fullPath: cat.fullPath, d1: cat.d1 });
    setQuery('');
    setIsOpen(false);
  };

  const handleClear = () => {
    onChange(null);
    setQuery('');
  };

  return (
    <div className="relative" ref={containerRef}>
      <label className="block text-xs font-medium text-[var(--gd-ink-62)] mb-1">
        카테고리 (수수료 자동 적용)
      </label>
      {value ? (
        <div className="flex items-start gap-1.5 px-3 py-2 bg-white border border-[var(--gd-ink)] rounded-none">
          <p className="flex-1 text-xs text-[var(--gd-ink)] break-words leading-relaxed">{value}</p>
          <button
            type="button"
            onClick={handleClear}
            className="shrink-0 text-[var(--gd-ink)] hover:text-[var(--gd-ink)] text-xs mt-0.5"
          >
            x
          </button>
        </div>
      ) : (
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--gd-ink-62)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setIsOpen(true); }}
            onFocus={() => setIsOpen(true)}
            placeholder={loading ? '로딩 중...' : `${allCats.length.toLocaleString()}개 카테고리 검색`}
            className="w-full pl-8 pr-3 py-1.5 text-sm border border-[var(--gd-ink)] rounded-none focus:ring-2 focus:ring-[var(--gd-red)] focus:border-transparent"
          />
          <ElevatedDropdown
            anchorRef={containerRef}
            open={isOpen && results.length > 0}
            onClose={() => setIsOpen(false)}
          >
            <div className="bg-white border border-[var(--gd-ink)] rounded-none shadow-none max-h-48 overflow-y-auto">
              {results.map((cat) => (
                <button
                  key={cat.code}
                  type="button"
                  onClick={() => handleSelect(cat)}
                  className="w-full px-3 py-2 text-left hover:bg-[var(--gd-blush)] text-sm border-b border-[var(--gd-win-rule)] last:border-b-0"
                >
                  <span className="text-[var(--gd-ink)]">{cat.fullPath}</span>
                  <span className="ml-2 text-xs text-[var(--gd-ink-62)]">{cat.code}</span>
                </button>
              ))}
            </div>
          </ElevatedDropdown>
          <ElevatedDropdown
            anchorRef={containerRef}
            open={isOpen && !!query && results.length === 0 && !loading}
            onClose={() => setIsOpen(false)}
          >
            <div className="bg-white border border-[var(--gd-ink)] rounded-none shadow-none p-3 text-sm text-[var(--gd-ink-62)] text-center">
              검색 결과가 없습니다
            </div>
          </ElevatedDropdown>
        </div>
      )}
    </div>
  );
}

// ----------------------------------------------------------------
// NumField helper
// ----------------------------------------------------------------
function NumField({
  label, value, onChange, suffix = '원', min, step, small, disabled,
}: {
  label: string; value: number; onChange: (v: number) => void;
  suffix?: string; min?: number; step?: number; small?: boolean; disabled?: boolean;
}) {
  return (
    <div>
      <label className="block text-xs font-medium text-[var(--gd-ink-62)] mb-0.5">{label}</label>
      <div className="relative">
        <NumberInput
          value={value}
          onChange={onChange}
          min={min ?? 0}
          disabled={disabled}
          className={`w-full pr-8 text-sm border border-[var(--gd-ink)] rounded-none focus:ring-2 focus:ring-[var(--gd-red)] focus:border-transparent disabled:bg-[var(--gd-blush)] disabled:text-[var(--gd-ink-62)]
            ${small ? 'px-2 py-1' : 'px-3 py-2'}`}
          placeholder="0"
        />
        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-[var(--gd-ink-62)]">{suffix}</span>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------
// Main Component
// ----------------------------------------------------------------
export function MarginCalculator({
  supplierPrice: extSupplier,
  salePrice: extSale,
  instantDiscount: extDiscount = 0,
  discountUnit: extDiscountUnit = 'won',
  shippingFee: extShipping = 0,
  shippingFeeType,
  supplierShippingFee,
  freeShippingThreshold,
  supplierShippingFeeKnown,
  categoryPath: extCatPath,
  categoryCode: extCatCode,
  onSupplierPriceChange,
  onSalePriceChange,
  onInstantDiscountChange,
  onDiscountUnitChange,
  onCategoryChange,
}: MarginCalculatorProps) {
  const sellerGrade = useSellerGrade();
  const [local, setLocal] = useState<LocalState>({
    ...DEFAULTS,
    supplierPrice: extSupplier,
    salePrice: extSale,
    instantDiscount: extDiscount,
    discountUnit: extDiscountUnit === '%' ? 'percent' : 'won',
    shippingFee: extShipping,
  });
  const [selectedCategory, setSelectedCategory] = useState(extCatPath || '');
  const [selectedCategoryCode, setSelectedCategoryCode] = useState(extCatCode || '');
  const [selectedD1, setSelectedD1] = useState('');
  const [showDetail, setShowDetail] = useState(false);
  const [isIndependent, setIsIndependent] = useState(false);
  // B9 (트리아지 2군): 마진 역산 계산기 — 목표판매가(실제 고객 결제가) 입력 +
  // 할인율 선택 → 필요 정가(판매가)를 10원단위로 역산. 순수계산(신규 API 없음).
  const [reverseTarget, setReverseTarget] = useState(0);
  const [reverseDiscountRate, setReverseDiscountRate] = useState(10);

  const prevExtRef = useRef({ extSupplier, extSale, extDiscount, extDiscountUnit, extShipping, extCatPath, extCatCode });

  // Auto-sync from ProductForm
  useEffect(() => {
    if (isIndependent) return;
    const prev = prevExtRef.current;
    const changed =
      prev.extSupplier !== extSupplier ||
      prev.extSale !== extSale ||
      prev.extDiscount !== extDiscount ||
      prev.extDiscountUnit !== extDiscountUnit ||
      prev.extShipping !== extShipping;
    if (changed) {
      setLocal(s => ({
        ...s,
        supplierPrice: extSupplier,
        salePrice: extSale,
        instantDiscount: extDiscount,
        discountUnit: extDiscountUnit === '%' ? 'percent' : 'won',
        shippingFee: extShipping,
      }));
    }
    if (extCatPath && prev.extCatPath !== extCatPath) setSelectedCategory(extCatPath);
    if (extCatCode && prev.extCatCode !== extCatCode) setSelectedCategoryCode(extCatCode);
    prevExtRef.current = { extSupplier, extSale, extDiscount, extDiscountUnit, extShipping, extCatPath, extCatCode };
  }, [extSupplier, extSale, extDiscount, extDiscountUnit, extShipping, extCatPath, extCatCode, isIndependent]);

  // When category code changes from ProductForm, resolve d1 and apply recommended margin
  useEffect(() => {
    if (!extCatCode) return;
    import('@/lib/naver/naver-categories-full').then(mod => {
      const found = mod.NAVER_CATEGORIES_FULL.find((c: any) => c.code === extCatCode);
      if (found?.d1) {
        setSelectedD1(found.d1);
        const profile = getMarginProfile(found.d1);
        const rcFee = getReturnCareFee(found.d1);
        setLocal(s => ({ ...s, targetMargin: profile.recommended, returnCareFee: rcFee.feePerOrder }));
      }
    }).catch(() => {});
  }, [extCatCode]);

  const updateLocal = useCallback((patch: Partial<LocalState>) => {
    setLocal(s => ({ ...s, ...patch }));
  }, []);

  // Effective fee rate: override > d1-based > code-based > default
  // Channel-aware: marketing link reduces sales fee 2.73% → 0.91% on standard categories
  const effectiveFeeRate = useMemo(() => {
    if (local.feeRateOverride !== null) return local.feeRateOverride / 100;
    if (selectedD1) return getNaverFeeRateByD1(selectedD1, local.salesChannel, sellerGrade);
    if (selectedCategoryCode) return getNaverFeeRate(selectedCategoryCode, local.salesChannel, sellerGrade);
    return getNaverFeeRate(undefined, local.salesChannel, sellerGrade);
  }, [local.feeRateOverride, local.salesChannel, selectedD1, selectedCategoryCode, sellerGrade]);

  // Fee breakdown for display (channel-aware)
  const feeBreakdown = useMemo(() => {
    return getNaverFeeBreakdown(selectedCategoryCode || undefined, local.salesChannel, sellerGrade);
  }, [selectedCategoryCode, local.salesChannel, sellerGrade]);

  // MARGIN-FIX: seller's net shipping cost under the single rule.
  const shipCost = useMemo(
    () => sellerShippingCost(
      { shippingFeeType, shippingFee: local.shippingFee, supplierShippingFee, freeThreshold: freeShippingThreshold, supplierShippingFeeKnown },
      feeBreakdown.orderManagementRate,
      // MARGIN-LISTPRICE: the store's free-shipping check uses the list price (before the instant discount).
      local.salePrice,
    ),
    [shippingFeeType, local.shippingFee, supplierShippingFee, freeShippingThreshold, supplierShippingFeeKnown, feeBreakdown.orderManagementRate, local.salePrice],
  );

  // Core calculation
  const breakdown = useMemo<CostBreakdown>(() => {
    // DISCOUNT-UNIT: resolve the won amount actually deducted. percent =
    // floor(salePrice * clamp(v,0,100)/100); won = clamp(v,0,salePrice). All
    // downstream cost/margin math runs off effectivePrice, so the margin
    // recalculates automatically.
    const v = local.instantDiscount;
    const discountAmount = local.discountUnit === 'percent'
      ? Math.floor(local.salePrice * Math.min(Math.max(v, 0), 100) / 100)
      : Math.min(Math.max(v, 0), local.salePrice);
    const effectivePrice = Math.max(0, local.salePrice - discountAmount);
    if (effectivePrice <= 0 || local.supplierPrice <= 0) {
      return {
        effectivePrice,
        discountAmount,
        naverFee: 0, naverFeeRate: effectiveFeeRate,
        orderMgmtFee: 0, salesFee: 0,
        shippingCost: 0, packagingCost: 0,
        returnRisk: 0, adCost: 0, returnCareFee: 0, reviewRewardCost: 0,
        totalCost: 0, profit: 0, marginRate: 0, roi: 0,
      };
    }

    const naverFee = Math.round(effectivePrice * effectiveFeeRate);
    const orderMgmtFee = Math.round(effectivePrice * feeBreakdown.orderManagementRate);
    const salesFeeAmt = Math.round(effectivePrice * feeBreakdown.salesFeeRate);
    const returnRisk = Math.round(effectivePrice * (local.returnRiskRate / 100));
    const adCost = Math.round(effectivePrice * (local.adCostRate / 100));
    const rcFee = local.returnCareFee;
    const rrCost = local.reviewRewardCost;
    const totalCost = local.supplierPrice + naverFee + shipCost.net + local.packagingCost + returnRisk + adCost + rcFee + rrCost;
    const profit = effectivePrice - totalCost;
    const marginRate = effectivePrice > 0 ? (profit / effectivePrice) * 100 : 0;
    const invest = local.supplierPrice + Math.max(0, shipCost.net);
    const roi = invest > 0 ? (profit / invest) * 100 : 0;

    return {
      effectivePrice,
      discountAmount,
      naverFee,
      naverFeeRate: effectiveFeeRate,
      orderMgmtFee,
      salesFee: salesFeeAmt,
      shippingCost: shipCost.net,
      packagingCost: local.packagingCost,
      returnRisk,
      adCost,
      returnCareFee: rcFee,
      reviewRewardCost: rrCost,
      totalCost,
      profit,
      marginRate: Math.round(marginRate * 10) / 10,
      roi: Math.round(roi * 10) / 10,
    };
  }, [local, effectiveFeeRate, feeBreakdown, shipCost]);

  // Recommended price
  const recommendedPrice = useMemo(() => {
    if (local.supplierPrice <= 0) return 0;
    const riskRate = local.returnRiskRate / 100;
    const denom = 1 - effectiveFeeRate - riskRate - (local.targetMargin / 100);
    if (denom <= 0) return 0;
    const raw = (local.supplierPrice + shipCost.net + local.packagingCost + local.returnCareFee + local.reviewRewardCost) / denom;
    return Math.ceil(raw / 100) * 100;
  }, [local, effectiveFeeRate, shipCost]);

  // MARGIN-FIX-2: the headline is the single-rule margin (product-margin.ts) —
  // the same number the product list, 꿀통지수, 마진 어드바이저 and '가격 다시 보기'
  // show: price after the instant discount, seller-grade fee, net shipping.
  // The optional costs below (return risk, packaging, ads, return care, review
  // reward) give the '실전' line under it.
  const baseMargin = useMemo(() => {
    if (local.supplierPrice <= 0 || local.salePrice <= 0) return null;
    const m = productMargin(
      local.supplierPrice, local.salePrice,
      { shippingFeeType, shippingFee: local.shippingFee, supplierShippingFee, freeThreshold: freeShippingThreshold },
      getMarginRatesByGrade(sellerGrade),
      { unit: local.discountUnit === 'percent' ? 'PERCENT' : 'WON', value: local.instantDiscount },
    );
    return { margin: Math.round(m.margin * 10) / 10, profit: Math.round(m.profit) };
  }, [local.supplierPrice, local.salePrice, local.shippingFee, local.discountUnit, local.instantDiscount, shippingFeeType, supplierShippingFee, freeShippingThreshold, sellerGrade]);

  // SHIP-MARGIN-3: the same single-rule margin under three order shapes.
  const scenarios = useMemo(() => {
    if (local.supplierPrice <= 0 || local.salePrice <= 0) return null;
    const s = shippingScenarioMargins(
      local.supplierPrice, local.salePrice,
      { shippingFeeType, shippingFee: local.shippingFee, supplierShippingFee, freeThreshold: freeShippingThreshold },
      getMarginRatesByGrade(sellerGrade),
      { unit: local.discountUnit === 'percent' ? 'PERCENT' : 'WON', value: local.instantDiscount },
    );
    // Store default conditional-free threshold is 30,000 when the product has none yet.
    const threshold = `${Math.round(((freeShippingThreshold ?? 0) > 0 ? Number(freeShippingThreshold) : 30000) / 10000)}만`;
    return [
      { key: 'alone', label: '혼자 주문', m: s.alone },
      { key: 'free', label: `정가 ${threshold}↑ 무료`, m: s.freeOver },
      { key: 'mixed', label: '다른 공급사와 함께 (최대 손실)', m: s.mixed },
    ];
  }, [local.supplierPrice, local.salePrice, local.shippingFee, local.discountUnit, local.instantDiscount, shippingFeeType, supplierShippingFee, freeShippingThreshold, sellerGrade]);

  const headlineMargin = baseMargin?.margin ?? breakdown.marginRate;
  const marginLevel = useMemo(
    () => MARGIN_LEVELS.find(l => headlineMargin >= l.min) || MARGIN_LEVELS[MARGIN_LEVELS.length - 1],
    [headlineMargin]
  );

  // B9: reverse-calc from a target 실판매가(customer-paid price) — given a
  // chosen 할인율, back out the 정가(판매가) needed so that after that discount
  // the customer pays exactly reverseTarget, rounded up to the nearest 10원.
  // Also reuses the same fee/cost inputs to show the resulting margin so the
  // seller can confirm it is still profitable before applying (#353 pattern —
  // candidate only, applied on explicit click).
  const reverseCalc = useMemo(() => {
    if (reverseTarget <= 0) return null;
    const rate = Math.min(Math.max(reverseDiscountRate, 0), 90);
    const denom = 1 - rate / 100;
    if (denom <= 0) return null;
    const requiredListPrice = Math.ceil(reverseTarget / denom / 10) * 10;
    const discountAmount = requiredListPrice - reverseTarget;
    const naverFee = Math.round(reverseTarget * effectiveFeeRate);
    const returnRisk = Math.round(reverseTarget * (local.returnRiskRate / 100));
    const adCost = Math.round(reverseTarget * (local.adCostRate / 100));
    const totalCost = local.supplierPrice + naverFee + shipCost.net + local.packagingCost
      + returnRisk + adCost + local.returnCareFee + local.reviewRewardCost;
    const profit = reverseTarget - totalCost;
    const marginRate = reverseTarget > 0 ? (profit / reverseTarget) * 100 : 0;
    return {
      requiredListPrice,
      discountAmount,
      profit,
      marginRate: Math.round(marginRate * 10) / 10,
    };
  }, [
    reverseTarget, reverseDiscountRate, effectiveFeeRate,
    local.supplierPrice, shipCost, local.packagingCost,
    local.returnRiskRate, local.adCostRate, local.returnCareFee, local.reviewRewardCost,
  ]);

  const applyReverseCalc = useCallback(() => {
    if (!reverseCalc) return;
    updateLocal({
      salePrice: reverseCalc.requiredListPrice,
      discountUnit: 'percent',
      instantDiscount: reverseDiscountRate,
    });
    if (!isIndependent) {
      onSalePriceChange(reverseCalc.requiredListPrice);
      onDiscountUnitChange?.('%');
      onInstantDiscountChange?.(reverseDiscountRate);
    }
  }, [reverseCalc, reverseDiscountRate, isIndependent, onSalePriceChange, onDiscountUnitChange, onInstantDiscountChange, updateLocal]);

  const handleReset = useCallback(() => {
    setLocal({ ...DEFAULTS });
    setSelectedCategory('');
    setSelectedCategoryCode('');
    setSelectedD1('');
    setIsIndependent(true);
  }, []);

  const handleRefresh = useCallback(() => {
    setLocal(s => ({
      ...s,
      supplierPrice: extSupplier,
      salePrice: extSale,
      instantDiscount: extDiscount,
      discountUnit: extDiscountUnit === '%' ? 'percent' : 'won',
      shippingFee: extShipping,
    }));
    if (extCatPath) setSelectedCategory(extCatPath);
    setIsIndependent(false);
  }, [extSupplier, extSale, extDiscount, extDiscountUnit, extShipping, extCatPath]);

  // DISCOUNT-UNIT: toggle won <-> percent. Clamp the value to 0..100 when
  // switching to percent, and round-trip the unit (+ any clamped value) to the
  // form so both discount UIs stay in sync.
  const setDiscountUnit = useCallback((unit: 'won' | 'percent') => {
    // Compute the clamped value from the current render's state, then update
    // local + notify the form OUTSIDE the setState updater (calling a parent
    // setter inside the updater = setState-during-render warning).
    const nextDiscount = unit === 'percent'
      ? Math.min(Math.max(local.instantDiscount, 0), 100)
      : local.instantDiscount;
    setLocal(s => ({ ...s, discountUnit: unit, instantDiscount: nextDiscount }));
    if (!isIndependent) {
      onDiscountUnitChange?.(unit === 'percent' ? '%' : 'won');
      if (nextDiscount !== local.instantDiscount) onInstantDiscountChange?.(nextDiscount);
    }
  }, [local.instantDiscount, isIndependent, onDiscountUnitChange, onInstantDiscountChange]);

  const applyRecommendedPrice = useCallback(() => {
    if (recommendedPrice > 0) {
      updateLocal({ salePrice: recommendedPrice });
      if (!isIndependent) onSalePriceChange(recommendedPrice);
    }
  }, [recommendedPrice, isIndependent, onSalePriceChange, updateLocal]);

  const pushToForm = useCallback((field: string, value: number) => {
    if (isIndependent) return;
    switch (field) {
      case 'supplierPrice': onSupplierPriceChange(value); break;
      case 'salePrice': onSalePriceChange(value); break;
      case 'instantDiscount': onInstantDiscountChange?.(value); break;
    }
  }, [isIndependent, onSupplierPriceChange, onSalePriceChange, onInstantDiscountChange]);

  const handleCategorySelect = useCallback((cat: { code: string; fullPath: string; d1: string } | null) => {
    if (cat) {
      setSelectedCategory(cat.fullPath);
      setSelectedCategoryCode(cat.code);
      setSelectedD1(cat.d1);
      const profile = getMarginProfile(cat.d1);
      const rcFee = getReturnCareFee(cat.d1);
      updateLocal({ targetMargin: profile.recommended, returnCareFee: rcFee.feePerOrder });
      if (!isIndependent) onCategoryChange?.({ code: cat.code, fullPath: cat.fullPath });
    } else {
      setSelectedCategory('');
      setSelectedCategoryCode('');
      setSelectedD1('');
      if (!isIndependent) onCategoryChange?.({ code: '', fullPath: '' });
    }
  }, [isIndependent, onCategoryChange, updateLocal]);

  const displayFeeRate = local.feeRateOverride !== null
    ? local.feeRateOverride
    : Math.round(effectiveFeeRate * 10000) / 100;

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Calculator className="w-4 h-4 text-[var(--gd-red)]" />
          {isIndependent && (
            <span className="text-[10px] px-1.5 py-0.5 bg-[var(--gd-blush)] text-[var(--gd-red)] rounded-none font-medium">
              독립 모드
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleRefresh}
            title="상품정보 동기화"
            className="p-1.5 text-[var(--gd-ink-62)] hover:text-[var(--gd-ink)] hover:bg-white rounded-none transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleReset}
            title="초기화"
            className="p-1.5 text-[var(--gd-ink-62)] hover:text-[var(--gd-red)] hover:bg-[var(--gd-blush)] rounded-none transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Category Search */}
      <MarginCategorySearch
        value={selectedCategory || undefined}
        onChange={handleCategorySelect}
      />

      {/* Fee rate badge — shows current applied rate */}
      <div className="flex items-center gap-2 px-3 py-2 bg-[var(--gd-win-stripe)] border border-[var(--gd-ink)] rounded-none">
        <span className="text-xs text-[var(--gd-ink-62)]">네이버 수수료 (2026):</span>
        <span className="text-xs font-bold text-[var(--gd-red)]">
          {formatFeeRate(effectiveFeeRate)}
        </span>
        {selectedD1 && (
          <span className="text-xs text-[var(--gd-ink-62)]">({selectedD1})</span>
        )}
        <span className="ml-auto text-[10px] text-[var(--gd-ink-62)]">
          {local.feeRateOverride !== null ? '수동' : '자동'}
        </span>
      </div>

      {/* Channel toggle — 2025.06.02 개편 일반 노출 vs 자체마케팅 링크 */}
      {!local.feeRateOverride && (
        <div>
          <div
            role="radiogroup"
            aria-label="유입 채널 선택"
            className="flex items-center gap-1 p-1 bg-[var(--gd-blush)] rounded-none"
          >
            <button
              type="button"
              role="radio"
              aria-checked={local.salesChannel === 'normal'}
              onClick={() => updateLocal({ salesChannel: 'normal' })}
              className={`flex-1 px-2 py-1 text-[11px] font-semibold rounded-none transition-colors ${
                local.salesChannel === 'normal'
                  ? 'bg-white text-[var(--gd-red)] shadow-sm border border-[var(--gd-ink)]'
                  : 'text-[var(--gd-ink-62)] hover:text-[var(--gd-ink)]'
              }`}
            >
              일반 노출 {formatFeeRate(getNaverFeeRate(selectedCategoryCode || undefined, 'normal', sellerGrade))}
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={local.salesChannel === 'marketing'}
              onClick={() => updateLocal({ salesChannel: 'marketing' })}
              disabled={feeBreakdown.isExceptionCategory}
              title={feeBreakdown.isExceptionCategory
                ? '예외 카테고리(디지털/가전·도서) — 마케팅 링크 인하 미적용'
                : '블로그·SNS·검색광고 등 자체 광고 경로로 유입 시'}
              className={`flex-1 px-2 py-1 text-[11px] font-semibold rounded-none transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                local.salesChannel === 'marketing'
                  ? 'bg-white text-[var(--gd-ink)] shadow-sm border border-[var(--gd-ink)]'
                  : 'text-[var(--gd-ink-62)] hover:text-[var(--gd-ink)]'
              }`}
            >
              자체마케팅 {feeBreakdown.isExceptionCategory
                ? '적용안됨'
                : formatFeeRate(getNaverFeeRate(selectedCategoryCode || undefined, 'marketing', sellerGrade))}
            </button>
          </div>
          <p className="mt-1 text-[10px] text-[var(--gd-ink-62)] leading-relaxed px-1">
            {local.salesChannel === 'marketing' && !feeBreakdown.isExceptionCategory
              ? '자체 경로: 블로그·SNS·검색광고 등 셀러 자체 유입 가정 — 판매수수료 0.91%(부가세 포함 1.00%)'
              : feeBreakdown.isExceptionCategory
                ? '예외 카테고리 — 마케팅 링크 인하 미적용 (네이버 정책)'
                : '일반 경로: 네이버 쇼핑검색·플러스스토어 등 일반 노출 기준 — 판매수수료 2.73%(부가세 포함 3.00%)'}
          </p>
        </div>
      )}

      {/* Fee breakdown tooltip */}
      {!local.feeRateOverride && (
        <div className="text-[10px] text-[var(--gd-ink-62)] px-1 leading-relaxed">
          주문관리 {formatFeeRate(feeBreakdown.orderManagementRate)} + 판매수수료 {formatFeeRate(feeBreakdown.salesFeeRate)}({feeBreakdown.channelLabel}) = {formatFeeRate(effectiveFeeRate)}
          <span className="ml-1 text-[var(--gd-ink-62)]">| {feeBreakdown.gradeLabel} · 2025.6.2 개편</span>
        </div>
      )}

      {/* Price Inputs — 판매가 옆에 즉시할인 인라인 배치(#4 UX: 판매가 대비 할인이라는
          관계가 한눈에 들어오도록, 이전엔 별도 줄이라 시각적으로 분리돼 있었음) */}
      <div className="grid grid-cols-2 gap-3">
        <NumField
          label="도매가 (공급가)"
          value={local.supplierPrice}
          onChange={(v) => { updateLocal({ supplierPrice: v }); pushToForm('supplierPrice', v); }}
        />
        <div>
          <label className="block text-xs font-medium text-[var(--gd-ink-62)] mb-0.5">판매가</label>
          <div className="flex items-center gap-1">
            <div className="relative flex-1 min-w-0">
              <NumberInput
                value={local.salePrice}
                onChange={(v) => {
                  updateLocal({ salePrice: v });
                  pushToForm('salePrice', v);
                }}
                min={0}
                className="w-full pr-6 pl-3 py-2 text-sm border border-[var(--gd-ink)] rounded-none focus:ring-2 focus:ring-[var(--gd-red)] focus:border-transparent"
                placeholder="0"
              />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-[var(--gd-ink-62)]">원</span>
            </div>
            <span className="shrink-0 text-[var(--gd-ink-62)] text-sm">−</span>
            <div className="relative w-20 shrink-0">
              <NumberInput
                value={local.instantDiscount}
                onChange={(raw) => {
                  // percent clamps to 0..100; won clamps to >= 0 (calc caps at salePrice)
                  const v = local.discountUnit === 'percent'
                    ? Math.min(Math.max(raw, 0), 100)
                    : Math.max(raw, 0);
                  updateLocal({ instantDiscount: v });
                  pushToForm('instantDiscount', v);
                }}
                max={local.discountUnit === 'percent' ? 100 : undefined}
                aria-label="즉시할인"
                className="w-full pl-2 pr-8 py-2 text-sm border border-[var(--gd-ink)] rounded-none focus:ring-2 focus:ring-[var(--gd-red)] focus:border-transparent"
                style={{ fontVariantNumeric: 'tabular-nums' }}
                placeholder="할인"
              />
              <button
                type="button"
                onClick={() => setDiscountUnit(local.discountUnit === 'percent' ? 'won' : 'percent')}
                title="할인 단위 전환 (원/%)"
                aria-label={`할인 단위 ${local.discountUnit === 'percent' ? '퍼센트' : '원'} — 클릭해서 전환`}
                /* #341-후속(2026-08-11): 이전엔 배경·테두리 없는 순수 텍스트라
                   클릭 가능한 토글임이 시각적으로 안 드러났음(Desktop 조작 시
                   실제로 헷갈렸던 사례). 작은 칩 스타일(배경+테두리+라운드)로
                   바꿔 버튼임을 명확히 함 — 클릭 로직은 그대로, 시각만 강화. */
                className="absolute right-1 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[11px] font-bold text-[var(--gd-red)] bg-[var(--gd-blush)] border border-[var(--gd-ink)] rounded-none hover:bg-[var(--gd-blush)] hover:border-[var(--gd-ink)] transition-colors cursor-pointer"
              >
                {local.discountUnit === 'percent' ? '%' : '원'}
              </button>
            </div>
          </div>
          <div className="mt-1 flex items-center gap-1 text-xs text-[var(--gd-ink-62)]" style={{ fontVariantNumeric: 'tabular-nums' }}>
            <span className="text-[var(--gd-ink-62)]">→ 실판매가</span>
            <span className="font-medium text-[var(--gd-ink)]">{breakdown.effectivePrice.toLocaleString()}원</span>
            {local.salePrice > 0 && breakdown.discountAmount > 0 && (
              <span className="px-1.5 py-0.5 bg-[var(--gd-blush)] text-[var(--gd-red)] rounded-full font-medium">
                {local.discountUnit === 'percent'
                  ? `−${breakdown.discountAmount.toLocaleString()}원`
                  : `${Math.round((breakdown.discountAmount / local.salePrice) * 100)}%`}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Main Margin Display */}
      {local.supplierPrice > 0 && local.salePrice > 0 && (
        <div className={`rounded-none p-3 border ${marginLevel.bg} ${marginLevel.border}`}>
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              {headlineMargin >= 0
                ? <TrendingUp className={`w-5 h-5 ${marginLevel.color}`} />
                : <TrendingDown className={`w-5 h-5 ${marginLevel.color}`} />
              }
              <div>
                <span className={`text-2xl font-bold ${marginLevel.color}`}>
                  {headlineMargin.toFixed(1)}%
                </span>
                <span className={`ml-1.5 text-xs font-medium px-1.5 py-0.5 rounded-full bg-white/60 ${marginLevel.color}`}>
                  {marginLevel.labelKr}
                </span>
              </div>
            </div>
            <div className="text-right">
              <p className={`text-lg font-bold ${marginLevel.color}`}>
                {(baseMargin?.profit ?? breakdown.profit).toLocaleString()}원
              </p>
              <p className="text-xs text-[var(--gd-ink-62)]">투자수익률 (ROI) {breakdown.roi.toFixed(1)}%</p>
            </div>
          </div>
          {baseMargin && (
            <p className="text-xs text-[var(--gd-ink-62)] mb-2">
              상품 목록·꿀통지수와 같은 기준 · 추가 비용(반품 위험·포장·광고·반품안심·리뷰) 반영 시 실전{' '}
              <span className="font-medium text-[var(--gd-ink)]">{breakdown.marginRate.toFixed(1)}% · {breakdown.profit.toLocaleString()}원</span>
            </p>
          )}

          {scenarios && (
            <div className="text-xs mb-2 border-t border-current/10 pt-1.5 space-y-0.5" aria-label="주문 형태별 마진">
              {scenarios.map((row) => (
                <div key={row.key} className="flex justify-between gap-2">
                  <span className="text-[var(--gd-ink-62)]">{row.label}</span>
                  <span className={`font-medium ${row.m.profit < 0 ? 'text-[var(--gd-red)]' : 'text-[var(--gd-ink)]'}`}>
                    {(Math.round(row.m.margin * 10) / 10).toFixed(1)}% · {Math.round(row.m.profit).toLocaleString()}원
                    <span className="text-[var(--gd-ink-62)] font-normal"> (배송 순 {Math.round(row.m.shipping.net).toLocaleString()}원)</span>
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Quick summary */}
          <div className="flex items-center gap-2 text-xs text-[var(--gd-ink-62)] mb-2 flex-wrap">
            <span>수수료 {formatFeeRate(breakdown.naverFeeRate)}</span>
            <span className="text-[var(--gd-ink-62)]">|</span>
            <span>{breakdown.naverFee.toLocaleString()}원</span>
            <span className="text-[var(--gd-ink-62)]">|</span>
            <span>총비용 {breakdown.totalCost.toLocaleString()}원</span>
          </div>

          {/* Detail toggle */}
          <button
            type="button"
            onClick={() => setShowDetail(!showDetail)}
            className="flex items-center gap-1 text-xs text-[var(--gd-ink-62)] hover:text-[var(--gd-ink)] transition-colors"
          >
            {showDetail ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            {showDetail ? '접기' : '비용 상세 (항목별 수정 가능)'}
          </button>

          {showDetail && (
            <div className="mt-2 pt-2 border-t border-current/10 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <NumField
                  label="공급가"
                  value={local.supplierPrice}
                  onChange={(v) => { updateLocal({ supplierPrice: v }); pushToForm('supplierPrice', v); }}
                  small
                />
                <NumField
                  label="배송비"
                  value={local.shippingFee}
                  onChange={(v) => updateLocal({ shippingFee: v })}
                  small
                />
                <NumField
                  label="포장비"
                  value={local.packagingCost}
                  onChange={(v) => updateLocal({ packagingCost: v })}
                  small
                />
                <NumField
                  label="반품 리스크(%)"
                  value={local.returnRiskRate}
                  onChange={(v) => updateLocal({ returnRiskRate: v })}
                  suffix="%"
                  small
                  step={0.5}
                />
                <NumField
                  label="광고비(%)"
                  value={local.adCostRate}
                  onChange={(v) => updateLocal({ adCostRate: v })}
                  suffix="%"
                  small
                  step={0.5}
                />
                <NumField
                  label="반품안심케어 (건당)"
                  value={local.returnCareFee}
                  onChange={(v) => updateLocal({ returnCareFee: v })}
                  small
                />
                <NumField
                  label="리뷰 적립금 (건당)"
                  value={local.reviewRewardCost}
                  onChange={(v) => updateLocal({ reviewRewardCost: v })}
                  small
                />
                <NumField
                  label={`수수료율 (${local.feeRateOverride !== null ? '수동' : '자동'})`}
                  value={displayFeeRate}
                  onChange={(v) => updateLocal({ feeRateOverride: v })}
                  suffix="%"
                  small
                  step={0.01}
                />
                {local.feeRateOverride !== null && (
                  <div className="flex items-end pb-1">
                    <button
                      type="button"
                      onClick={() => updateLocal({ feeRateOverride: null })}
                      className="text-xs text-[var(--gd-ink)] hover:text-[var(--gd-ink)] underline"
                    >
                      자동 복원
                    </button>
                  </div>
                )}
              </div>

              {/* Breakdown table */}
              <div className="text-xs space-y-0.5 pt-1 border-t border-current/10">
                <div className="flex justify-between">
                  <span>공급가</span>
                  <span>{local.supplierPrice.toLocaleString()}원</span>
                </div>
                <div className="flex justify-between">
                  <span>
                    네이버 수수료 ({formatFeeRate(breakdown.naverFeeRate)})
                  </span>
                  <span>{breakdown.naverFee.toLocaleString()}원</span>
                </div>
                <div className="flex justify-between text-[var(--gd-ink-62)] pl-2">
                  <span>└ 주문관리 ({formatFeeRate(feeBreakdown.orderManagementRate)})</span>
                  <span>{breakdown.orderMgmtFee.toLocaleString()}원</span>
                </div>
                <div className="flex justify-between text-[var(--gd-ink-62)] pl-2">
                  <span>└ 판매수수료 ({formatFeeRate(feeBreakdown.salesFeeRate)})</span>
                  <span>{breakdown.salesFee.toLocaleString()}원</span>
                </div>
                <div className="flex justify-between">
                  <span>{shippingCostLabel(shipCost)}</span>
                  <span>{shipCost.net.toLocaleString()}원</span>
                </div>
                {(freeShippingThreshold ?? 0) > 0 && (
                  <p className="text-[11px] text-[var(--gd-ink-62)] pl-2">무료배송 판정: 정가 합계 기준 (즉시할인 전 · 옵션가 포함 · 묶음그룹 합산) {Number(freeShippingThreshold).toLocaleString()}원 이상</p>
                )}
                {shipCost.quantityBased && (
                  <p className="text-[11px] text-[var(--gd-ink-62)] pl-2">수량별 배송비: 1개 주문 기준으로 계산했어요</p>
                )}
                {shipCost.supplierFeeUnverified && (
                  <p className="text-[11px] text-[var(--gd-red)] pl-2">공급사 배송비 확인 필요 (판매 배송비와 같다고 가정)</p>
                )}
                <div className="flex justify-between">
                  <span>포장비</span>
                  <span>{local.packagingCost.toLocaleString()}원</span>
                </div>
                <div className="flex justify-between">
                  <span>반품 리스크 ({local.returnRiskRate}%)</span>
                  <span>{breakdown.returnRisk.toLocaleString()}원</span>
                </div>
                {local.adCostRate > 0 && (
                  <div className="flex justify-between">
                    <span>광고비 ({local.adCostRate}%)</span>
                    <span>{breakdown.adCost.toLocaleString()}원</span>
                  </div>
                )}
                {local.returnCareFee > 0 && (
                  <div className="flex justify-between">
                    <span>반품안심케어 (건당)</span>
                    <span>{breakdown.returnCareFee.toLocaleString()}원</span>
                  </div>
                )}
                {local.reviewRewardCost > 0 && (
                  <div className="flex justify-between">
                    <span>리뷰 적립금 (건당 평균)</span>
                    <span>{breakdown.reviewRewardCost.toLocaleString()}원</span>
                  </div>
                )}
                <div className="flex justify-between font-bold pt-1 border-t border-current/10">
                  <span>총 비용</span>
                  <span>{breakdown.totalCost.toLocaleString()}원</span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Target Margin + Recommended Price */}
      {local.supplierPrice > 0 && (
        <div className="bg-[var(--gd-win-stripe)] rounded-none p-3 border border-[var(--gd-ink)]">
          <div className="flex items-center gap-2 mb-2">
            <Target className="w-4 h-4 text-[var(--gd-ink-62)]" />
            <span className="text-xs font-medium text-[var(--gd-ink-62)]">목표 마진율</span>
            <div className="flex items-center gap-1">
              <NumberInput
                value={local.targetMargin}
                onChange={(v) => updateLocal({ targetMargin: v })}
                className="w-14 px-2 py-1 text-sm text-center border border-[var(--gd-ink)] rounded-none focus:ring-2 focus:ring-[var(--gd-red)]"
                min={0}
                max={90}
              />
              <span className="text-xs text-[var(--gd-ink-62)]">%</span>
            </div>
          </div>

          {/* Recommended margin profile hint */}
      {selectedD1 && (() => {
        const profile = getMarginProfile(selectedD1);
        return (
          <p className="text-[10px] text-[var(--gd-ink)] px-1">
            {selectedD1} 권장: 최소 {profile.min}% · 권장 {profile.recommended}% · {profile.reason}
          </p>
        );
      })()}

      {recommendedPrice > 0 && (
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-[var(--gd-ink-62)]">추천 판매가</p>
                <p className="text-lg font-bold text-[var(--gd-red)]">{recommendedPrice.toLocaleString()}원</p>
              </div>
              {local.salePrice !== recommendedPrice ? (
                <button
                  type="button"
                  onClick={applyRecommendedPrice}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-[var(--gd-red)] hover:bg-[var(--gd-ink)] rounded-none transition-colors"
                >
                  적용
                </button>
              ) : (
                <span className="text-xs text-[var(--gd-ink)] font-medium">목표 달성 OK</span>
              )}
            </div>
          )}

          {local.salePrice > 0 && recommendedPrice > 0 && local.salePrice !== recommendedPrice && (
            <p className="mt-1.5 text-xs text-[var(--gd-ink-62)]">
              {local.salePrice < recommendedPrice
                ? `${(recommendedPrice - local.salePrice).toLocaleString()}원 올리면 ${local.targetMargin}% 달성`
                : `실전 ${breakdown.marginRate.toFixed(1)}% > 목표 ${local.targetMargin}%`}
            </p>
          )}
        </div>
      )}

      {/* B9 (트리아지 2군): 마진 역산 계산기 — "손님이 실제로 낼 가격"을 먼저
          정하고, 할인율을 고르면 필요한 정가(판매가)를 10원단위로 역산. 위의
          목표마진율→추천판매가(순방향)와 반대 방향(목표 실판매가→정가+할인율). */}
      {local.supplierPrice > 0 && (
        <div className="bg-[var(--gd-win-stripe)] rounded-none p-3 border border-[var(--gd-ink)] space-y-2">
          <div className="flex items-center gap-2">
            <Target className="w-4 h-4 text-[var(--gd-ink-62)]" />
            <span className="text-xs font-medium text-[var(--gd-ink-62)]">마진 역산 (목표 실판매가 → 정가+할인율)</span>
          </div>
          <NumField
            label="목표 실판매가 (손님이 실제로 낼 금액)"
            value={reverseTarget}
            onChange={setReverseTarget}
          />
          <div>
            <label className="block text-xs font-medium text-[var(--gd-ink-62)] mb-1">할인율</label>
            <div className="flex items-center gap-1.5 flex-wrap">
              {[5, 10, 15, 20, 30].map(rate => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => setReverseDiscountRate(rate)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-none border transition-colors ${
                    reverseDiscountRate === rate
                      ? 'bg-[var(--gd-blush)] text-[var(--gd-red)] border-[var(--gd-ink)]'
                      : 'bg-white text-[var(--gd-ink-62)] border-[var(--gd-ink)] hover:border-[var(--gd-ink)]'
                  }`}
                >
                  {rate}%
                </button>
              ))}
            </div>
          </div>

          {reverseCalc && (
            <div className="pt-2 border-t border-[var(--gd-ink)] space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[var(--gd-ink-62)]">필요 정가 (판매가)</span>
                <span className="text-base font-bold text-[var(--gd-red)]">{reverseCalc.requiredListPrice.toLocaleString()}원</span>
              </div>
              <p className="text-[10px] text-[var(--gd-ink-62)] text-right">
                {reverseDiscountRate}% 할인 시 −{reverseCalc.discountAmount.toLocaleString()}원 → 실판매가 {reverseTarget.toLocaleString()}원
              </p>
              <div className="flex items-center justify-between">
                <span className={`text-xs font-medium ${reverseCalc.marginRate >= 15 ? 'text-[var(--gd-ink)]' : reverseCalc.marginRate >= 0 ? 'text-[var(--gd-red)]' : 'text-[var(--gd-red)]'}`}>
                  이 조합의 마진율 {reverseCalc.marginRate.toFixed(1)}% ({reverseCalc.profit.toLocaleString()}원)
                </span>
                <button
                  type="button"
                  onClick={applyReverseCalc}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-[var(--gd-red)] hover:bg-[var(--gd-ink)] rounded-none transition-colors"
                >
                  적용
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Ad profit simulator — shows 3 CPC scenarios at a glance */}
      {local.supplierPrice > 0 && local.salePrice > 0 && (() => {
        const scenarios = [
          { label: '광고 안 함', rate: 0,    hint: '현재 상태' },
          { label: '소규모 광고', rate: 5,   hint: '판매가의 5% 광고비' },
          { label: '적극적 광고', rate: 10,  hint: '판매가의 10% 광고비' },
          { label: '대규모 광고', rate: 15, hint: '판매가의 15% 광고비' },
        ];
        return (
          <div style={{ background: '#FFFFFF', border: '1px solid var(--gd-ink)', borderRadius: 0, padding: '14px 16px', marginBottom: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <div style={{ width: 22, height: 22, borderRadius: '50%', background: 'var(--gd-ink)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <TrendingUp size={11} style={{ color: '#FFFFFF' }} />
                </div>
                <div>
                  <p style={{ fontSize: 13, fontWeight: 800, color: 'var(--gd-ink)', margin: 0 }}>광고 켜면 얼마 남나요?</p>
                  <p style={{ fontSize: 10, color: 'var(--gd-ink-62)', margin: 0 }}>광고비 시나리오별 실이익</p>
                </div>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {scenarios.map(sc => {
                const adCostAmt = Math.round(breakdown.effectivePrice * (sc.rate / 100));
                const adjProfit = breakdown.profit - adCostAmt;
                const adjMargin = breakdown.effectivePrice > 0
                  ? Math.round((adjProfit / breakdown.effectivePrice) * 1000) / 10 : 0;
                const isSafe    = adjMargin >= 20;
                const isWarn    = adjMargin >= 5 && adjMargin < 20;
                const isDanger  = adjMargin < 5;
                const bg     = isSafe ? 'var(--gd-win-stripe)' : isWarn ? 'var(--gd-blush)' : 'var(--gd-blush)';
                const border = isSafe ? '#FFFFFF' : isWarn ? 'var(--gd-pink-mid)' : 'var(--gd-blush)';
                const color  = isSafe ? 'var(--gd-ink)' : isWarn ? 'var(--gd-red)' : 'var(--gd-red)';
                const statusLabel = isSafe ? '안전' : isWarn ? '주의' : '위험';
                const isActive = local.adCostRate === sc.rate;
                return (
                  <button
                    key={sc.rate}
                    type="button"
                    onClick={() => updateLocal({ adCostRate: sc.rate })}
                    style={{
                      background: isActive ? bg : '#FFFFFF',
                      border: `1px solid ${isActive ? color : border}`,
                      borderRadius: 0, padding: '10px 12px',
                      cursor: 'pointer', textAlign: 'left',
                      outline: isActive ? `1px solid ${color}` : 'none',
                      outlineOffset: 1,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--gd-ink)' }}>{sc.label}</span>
                      <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 99, background: isSafe ? 'var(--gd-win-stripe)' : isWarn ? 'var(--gd-blush)' : 'var(--gd-blush)', color }}>{statusLabel}</span>
                    </div>
                    <p style={{ fontSize: 18, fontWeight: 900, color, margin: '0 0 1px' }}>
                      {adjMargin.toFixed(1)}%
                    </p>
                    <p style={{ fontSize: 10, color: 'var(--gd-ink-62)', margin: 0 }}>
                      {adjProfit >= 0 ? '+' : ''}{adjProfit.toLocaleString()}원
                    </p>
                    {sc.rate > 0 && (
                      <p style={{ fontSize: 9, color: 'var(--gd-ink-62)', margin: '3px 0 0' }}>
                        {sc.hint} ({adCostAmt.toLocaleString()}원)
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
            <p style={{ fontSize: 10, color: 'var(--gd-ink-62)', marginTop: 8, textAlign: 'center' }}>
              {'20%+ 안전 | 5~20% 주의 | 5% 미만 위험 — 선택 시 위의 광고비(%)에 자동 적용'}
            </p>
          </div>
        );
      })()}

      {/* Margin level guide */}
      <div className="flex gap-1.5 text-[10px]">
        <span className="px-1.5 py-0.5 bg-white text-[var(--gd-ink)] rounded-none">50%+ 우수</span>
        <span className="px-1.5 py-0.5 bg-white text-[var(--gd-ink)] rounded-none">30~50% 양호</span>
        <span className="px-1.5 py-0.5 bg-[var(--gd-blush)] text-[var(--gd-red)] rounded-none">15~30% 보통</span>
        <span className="px-1.5 py-0.5 bg-[var(--gd-blush)] text-[var(--gd-red)] rounded-none">~15% 낮음</span>
      </div>
    </div>
  );
}
