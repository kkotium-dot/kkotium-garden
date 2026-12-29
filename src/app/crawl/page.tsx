'use client';
// /crawl — Kkotium Unified Crawler v2
// Tabs: [단건] single URL | [대량] bulk SSE | [이력] crawl logs | [미발행 정리] (D, 2026-12-10)
// Design: Kkotium system (red #F63B28, pink lines, white cards)

import { useState, useRef, useCallback, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { v4 as uuidv4 } from 'uuid';
import {
  Layers, Search, RefreshCw, ExternalLink, ArrowRight,
  Package, Download, X, CheckCircle, AlertCircle, Clock, History, TrendingUp, Tag,
  Pencil, Trash2, RotateCcw, Play, Store, ArrowUp, ArrowDown, Eye, EyeOff,
  Link2, AlertTriangle, Loader2,
} from 'lucide-react';
import LinkNaverDialog, { type LinkShell } from '@/components/products/LinkNaverDialog';
import { StageBadge } from '@/components/products/StageBadge';
import { OverflowMenu } from '@/components/common';
import { calcHoneyScore, calcSourcingScore } from '@/lib/honey-score';
import { sellerShippingCost, sourcingShipping } from '@/lib/products/product-margin';
import { NAVER_CATEGORIES_FULL } from '@/lib/naver/naver-categories-full';
import { getNaverFeeRateByD1, getFeeRateByGrade, getOrderMgmtFeeRateByGrade, NAVER_DEFAULT_FEE_RATE, formatFeeRate } from '@/lib/naver-fee-rates-2026';
import { useSellerGrade } from '@/lib/hooks/useSellerGrade';
import { calcPrefillSalePrice, calcMarketSalePrice, calcNetMargin } from '@/lib/naver-margin-advisor';
import { encodePrefill, type CrawlPrefillInput, type RawPrefillOption } from '@/lib/crawl/prefill-schema';
import { resolveSourceInput } from '@/lib/sources/url-resolver';
import costUnknown from '@/lib/products/cost-unknown.strings.ko.json';
import { hasCost } from '@/lib/products/product-margin';

// ── Types ─────────────────────────────────────────────────────────────────────
interface CrawledOption {
  name: string;
  qty: number;       // stock per option
  addPrice: number;  // additional price on top of base
}
interface IntegrityFlag {
  code: 'vacation' | 'channel_mismatch' | 'options_drift' | 'no_options_data';
  level: 'ok' | 'warning' | 'block';
  message: string;
}
interface SingleResult {
  name: string; supplierPrice: number;
  images: string[]; options: CrawledOption[]; description: string; sourceUrl?: string;
  // Extended fields from OpenAPI
  productNo?: string;
  inventory?: number;
  shipFee?: number | null;
  canMerge?: boolean;
  sellerNick?: string;
  sellerId?: string;
  sellerRank?: number;
  categoryName?: string;
  categoryCode?: string;
  country?: string;
  status?: string;
  minQuantity?: number;
  // Sprint 7 P0-A integrity signals
  optionsHash?: string;
  integrityFlags?: IntegrityFlag[];
  integrityLevel?: 'ok' | 'warning' | 'block';
}
interface BulkRow {
  id: string; url: string;
  status: 'pending' | 'success' | 'error';
  name?: string; supplierPrice?: number;
  images?: string[]; options?: CrawledOption[]; description?: string; error?: string; errorDetail?: string;
  editedPrice?: number; editedName?: string; excluded?: boolean;
  // Extended fields from OpenAPI
  productNo?: string;
  inventory?: number;
  shipFee?: number | null;
  canMerge?: boolean;
  sellerNick?: string;
  sellerId?: string;
  sellerRank?: number;
  categoryName?: string;
  categoryCode?: string;
  minQuantity?: number;
}
interface SourcingItem {
  id: string; url: string; name: string | null; supplier_price: number;
  images: string[] | null; options: CrawledOption[] | string[] | null;
  status: string; error_msg: string | null; source: string; crawled_at: string;
  seller_nick: string | null; seller_id: string | null; seller_rank: number | null;
  category_name: string | null; category_code: string | null; inventory: number | null;
  ship_fee: number | null; can_merge: boolean | null;
  sourcing_status: string; product_id: string | null;
  // SEED-SAVE C-3 Step 5: linked Product status (StageBadge source of truth, #179).
  linked_product_status?: string | null; linked_naver_id?: string | null;
}

type Tab = 'single' | 'bulk' | 'history' | 'tidy';

// ── Honey score mini badge ──────────────────────────────────────────────────
// Sourcing score mini badge — uses calcSourcingScore (no SEO weight, sourcing-focused)
function HoneyBadge({
  supplierPrice, salePrice, naverFeeRate,
  inventory, canMerge, sellerRank, shipFee, optionCount,
}: {
  supplierPrice: number; salePrice: number; naverFeeRate?: number;
  inventory?: number; canMerge?: boolean; sellerRank?: number; shipFee?: number | null; optionCount?: number;
}) {
  if (!supplierPrice || !salePrice) return <span style={{ fontSize:11, color:'#ccc' }}>—</span>;
  const r = calcSourcingScore({
    supplierPrice, salePrice, shipping: sourcingShipping(shipFee),
    // P0-1: no literal fallback here — omitting the field lets calcSourcingScore
    // apply its own single-source-of-truth default (NAVER_DEFAULT_FEE_RATE).
    naverFeeRate,
    inventory, canMerge, sellerRank, shipFee, optionCount,
  });
  const gradeColors: Record<string, { bg: string; text: string; border: string }> = {
    S: { bg:'#F3F0FE', text:'#6D28D9', border:'#C4B5FD' },
    A: { bg:'#F0FDF4', text:'#15803d', border:'#86efac' },
    B: { bg:'#EFF6FF', text:'#1d4ed8', border:'#93c5fd' },
    C: { bg:'#FEFCE8', text:'#a16207', border:'#fde047' },
    D: { bg:'#FFF0EF', text:'#b91c1c', border:'#fca5a5' },
  };
  const gc = gradeColors[r.grade];
  // Badge type colors
  const badgeStyle = (type: 'good'|'warn'|'danger') => ({
    good:   { bg:'#f0fdf4', color:'#15803d', border:'#86efac' },
    warn:   { bg:'#fffbeb', color:'#92400e', border:'#fde68a' },
    danger: { bg:'#fef2f2', color:'#b91c1c', border:'#fecaca' },
  }[type]);
  // Show top warning (first from warnings array)
  const topWarning = r.warnings?.[0];
  // Show top sourcing badge
  const topBadge = r.badges?.[0];
  return (
    <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:3 }}>
      <span style={{ fontSize:13, fontWeight:900, padding:'2px 8px', background:gc.bg, color:gc.text, border:`1px solid ${gc.border}`, borderRadius:99 }}>
        {r.grade}
      </span>
      <span style={{ fontSize:10, color:'#888' }}>{r.total}점</span>
      {topBadge && (() => { const bs = badgeStyle(topBadge.type); return (
        <span style={{ fontSize:9, fontWeight:700, padding:'1px 5px', borderRadius:99, background:bs.bg, color:bs.color, border:`1px solid ${bs.border}`, whiteSpace:'nowrap', maxWidth:80, overflow:'hidden', textOverflow:'ellipsis' }}>
          {topBadge.label}
        </span>
      );})()}
      {!topBadge && topWarning && (
        <span style={{ fontSize:9, fontWeight:600, padding:'1px 5px', borderRadius:99, background:'#fffbeb', color:'#92400e', border:'1px solid #fde68a', whiteSpace:'nowrap', maxWidth:80, overflow:'hidden', textOverflow:'ellipsis' }}>
          {topWarning.slice(0, 12)}
        </span>
      )}
    </div>
  );
}


// Smart rounding: always round UP to the nearest psychological price ending
// Candidates: X,900 or X0,000 — pick the nearest one above current price
// e.g. 9,959 -> 10,000 / 9,200 -> 9,900 / 22,342 -> 22,900 / 29,950 -> 30,000
function smartRound(price: number): number {
  if (price <= 0) return price;
  const thou = Math.floor(price / 1000) * 1000; // e.g. 9000 for 9959
  const nine = thou + 900;                       // e.g. 9900
  const ten  = thou + 1000;                      // e.g. 10000
  // Already on a clean ending — no change needed
  if (price === nine || price % 1000 === 0) return price;
  // Pick the nearest ceiling among [nine, ten]
  if (price < nine) return nine;   // e.g. 9200 -> 9900
  return ten;                       // e.g. 9959 -> 10000
}
// ── Breakeven calculator ──────────────────────────────────────────────────────
// Returns minimum sale price to break even (cost + naver fee + shipping)
// feeRate defaults to NAVER_DEFAULT_FEE_RATE (single source of truth, '영세'
// grade) — overridden by category D1 selection / seller grade at call sites
// MARGIN-FIX: shipFee here is the supplier's (crawled) shipping fee; the seller's
// cost is the net under the store's buyer-pays policy (product-margin.ts).
function crawlShipNet(shipFee: number | undefined | null): number {
  return sellerShippingCost(sourcingShipping(shipFee)).net;
}
function calcBreakeven(supplierPrice: number, shipFee: number, feeRate = NAVER_DEFAULT_FEE_RATE): number {
  return Math.ceil((supplierPrice + crawlShipNet(shipFee)) / (1 - feeRate));
}

// ── Small helpers ─────────────────────────────────────────────────────────────
function PinkLine() {
  return <div style={{ height: 2.5, background: '#FFB3CE', borderRadius: 99 }} />;
}
function Divider() {
  return <div style={{ height: 1, background: '#F8DCE5', margin: '14px 0', borderRadius: 99 }} />;
}
function StatusBadge({ status }: { status: string }) {
  if (status === 'success') return (
    <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:11, fontWeight:700, color:'#15803d', background:'#F0FDF4', border:'1px solid #86efac', borderRadius:99, padding:'2px 8px' }}>
      <CheckCircle size={10} /> 성공
    </span>
  );
  if (status === 'error') return (
    <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:11, fontWeight:700, color:'#b91c1c', background:'#FFF0EF', border:'1px solid #fca5a5', borderRadius:99, padding:'2px 8px' }}>
      <AlertCircle size={10} /> 실패
    </span>
  );
  return (
    <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:11, fontWeight:700, color:'#888', background:'#F5F5F5', border:'1px solid #e5e5e5', borderRadius:99, padding:'2px 8px' }}>
      <Clock size={10} /> 대기
    </span>
  );
}

// Sprint 7 P0-A: banner showing integrity flags from /api/crawler/domemae.
// Top-level tone follows aggregateLevel: block (red) > warning (yellow) > ok.
function IntegrityBanner({ flags, level }: { flags: IntegrityFlag[]; level: 'ok'|'warning'|'block' }) {
  const tone = level === 'block'
    ? { bg: '#FEF2F2', border: '#FCA5A5', text: '#991B1B', icon: '#DC2626' }
    : level === 'warning'
      ? { bg: '#FEFCE8', border: '#FEF08A', text: '#854D0E', icon: '#CA8A04' }
      : { bg: '#F0FDF4', border: '#BBF7D0', text: '#15803D', icon: '#16A34A' };
  return (
    <div
      style={{
        marginBottom: 12,
        padding: '12px 14px',
        borderRadius: 12,
        background: tone.bg,
        border: `1.5px solid ${tone.border}`,
        display: 'flex',
        alignItems: 'flex-start',
        gap: 10,
      }}
      role={level === 'block' ? 'alert' : 'status'}
    >
      <AlertCircle size={16} color={tone.icon} style={{ flexShrink: 0, marginTop: 2 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: 12, fontWeight: 800, color: tone.text }}>
          {level === 'block' ? '등록 전 확인 필요' : level === 'warning' ? '주의 사항' : '안내'}
        </p>
        <ul style={{ margin: '4px 0 0', padding: 0, listStyle: 'none' }}>
          {flags.map((f) => (
            <li key={f.code} style={{ fontSize: 11.5, color: tone.text, lineHeight: 1.5 }}>
              · {f.message}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// ── Main ──────────────────────────────────────────────────────────────────────
function CrawlPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Z-3b: tab is derived from URL query — URL is the single source of truth (no useState/useEffect to avoid race conditions)
  const tabParam = searchParams.get('tab');
  const tab: Tab = (tabParam === 'single' || tabParam === 'bulk' || tabParam === 'tidy') ? tabParam : 'history';
  // setTab updates URL only — tab automatically re-derives on next render via useSearchParams
  const setTab = useCallback((next: Tab) => {
    router.replace(next === 'history' ? '/crawl' : `/crawl?tab=${next}`, { scroll: false });
  }, [router]);

  // ── 단건 탭 state ─────────────────────────────────────────────────────────
  const [sUrl, setSUrl]           = useState('');
  const [sLoading, setSLoading]   = useState(false);
  const [sSaving, setSSaving]     = useState(false);
  const [sResult, setSResult]     = useState<SingleResult | null>(null);
  const [sError, setSError]       = useState('');
  // V (2026-12-12): supplier failure detail (folded) and whether a retry makes sense.
  const [sErrorDetail, setSErrorDetail] = useState('');
  const [sErrorRetry, setSErrorRetry]   = useState(false);
  const [sRetrying, setSRetrying]       = useState(false);
  const [sSuccess, setSSuccess]   = useState('');
  const [sessionWarning, setSessionWarning] = useState<string | null>(null);
  // SEED-SAVE C-3 Step 4 — re-crawl duplicate guard (non-blocking notice).
  const [dupWarn, setDupWarn] = useState<{ productId: string; productName: string } | null>(null);
  // B4 (OPERATOR_FEEDBACK_TRIAGE) — after "꽃수레에 담기", ask whether to jump
  // to the cart or keep sourcing so rapid-fire single crawling isn't broken
  // by an unwanted tab switch every time.
  const [addedModalOpen, setAddedModalOpen] = useState(false);
  const [supPrice, setSupPrice]   = useState(0);
  const [sellPrice, setSellPrice] = useState(0);
  const [shipFee, setShipFee]     = useState(3000);
  // SHIPFEE-PARSE: the crawl could not read the fee; 3,000 stays for on-screen math only.
  const [shipFeeUnknown, setShipFeeUnknown] = useState(false);
  // Naver fee rate — dynamic by category D1 (default: seller's configured grade, 영세 if unset)
  const sellerGrade = useSellerGrade();
  const [naverFeeRate, setNaverFeeRate] = useState(NAVER_DEFAULT_FEE_RATE);
  // Target profit input (replaces margin rate slider)
  const [targetProfit, setTargetProfit] = useState(3000);

  const sShipNet    = sellerShippingCost(sourcingShipping(shipFee), getOrderMgmtFeeRateByGrade(sellerGrade)).net;
  const sProfit     = sellPrice - supPrice - sShipNet;
  const sMargin     = sellPrice > 0 ? (sProfit / sellPrice * 100) : 0;
  // naverFeeRate is updated dynamically when user selects a category D1
  const sCommission = Math.ceil(sellPrice * naverFeeRate);
  const sBreakeven  = supPrice > 0 ? calcBreakeven(supPrice, shipFee, naverFeeRate) : 0;
  const sNetMargin  = sellPrice > 0 ? ((sellPrice - supPrice - sShipNet - sCommission) / sellPrice * 100) : 0;
  // Category suggestion state
  const [sCatLoading, setSCatLoading]   = useState(false);
  const [sCatSuggestions, setSCatSuggestions] = useState<Array<{d1:string;d2:string;d3:string}>>([]);
  const [sCatSelected, setSCatSelected] = useState<{d1:string;d2:string;d3:string}|null>(null);
  // CATEGORY_LOW_CONFIDENCE_2026-09-10 (원본메모 전상품 확장 — 씨앗심기와
  // 동일한 결함의 3번째 발생지점): AI가 확신 못해 needsConfirmation:true를
  // 반환해도 이 화면은 무조건 "자동 선택됨"(초록 배지)으로 표시해왔다.
  const [sCatNeedsConfirmation, setSCatNeedsConfirmation] = useState(false);
  // True once the operator clicked a category here (not the automatic pick).
  const [sCatPicked, setSCatPicked] = useState(false);
  const [sCatQuery, setSCatQuery]         = useState('');
  const [sCatDropdown, setSCatDropdown]   = useState<Array<{code:string;d1:string;d2:string;d3:string;d4:string}>>([]);
  const [sCatActiveIdx, setSCatActiveIdx] = useState(0);
  const [autoRound, setAutoRound]         = useState(true);

  // Fetch category suggestions after crawl result is set
  const fetchCatSuggestions = async (productName: string, domeCategoryCode?: string) => {
    setSCatLoading(true); setSCatSuggestions([]); setSCatSelected(null);
    setSCatNeedsConfirmation(false); setSCatPicked(false);
    try {
      const res = await fetch('/api/category/suggest', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productName, domeCategoryCode: domeCategoryCode || undefined }),
      });
      const data = await res.json();
      if (data.success && data.needsConfirmation) {
        // Low or split: list the candidates, select none, keep the default fee.
        setSCatSuggestions((data.candidates ?? []).slice(0, 3));
        setSCatNeedsConfirmation(true);
      } else if (data.success && data.suggestions?.length > 0) {
        setSCatSuggestions(data.suggestions.slice(0, 3));
        const topCat = data.suggestions[0];
        setSCatSelected(topCat);
        // Auto-apply fee rate for top category
        const fee = getNaverFeeRateByD1(topCat.d1, 'normal', sellerGrade);
        setNaverFeeRate(fee);
      }
    } catch { /* non-blocking */ }
    finally { setSCatLoading(false); }
  };

  // When category suggestion fails and categoryName exists, pre-fill search query
  useEffect(() => {
    if (!sCatLoading && sCatSuggestions.length === 0 && sResult?.categoryName && !sCatQuery) {
      setSCatQuery(sResult.categoryName);
    }
  }, [sCatLoading, sCatSuggestions.length, sResult?.categoryName]);
  // When targetProfit changes, update suggested sell price
  const suggestedSellPrice = sBreakeven > 0 ? sBreakeven + targetProfit : 0;

  const handleSingleCrawl = async () => {
    // Support bare product numbers (7-10 digits) as well as full URLs
    const resolvedUrl = /^\d{7,10}$/.test(sUrl.trim())
      ? `https://domeme.domeggook.com/s/${sUrl.trim()}`
      : sUrl.trim();
    if (!resolvedUrl) { setSError('URL 또는 상품번호를 입력해주세요'); return; }
    setSLoading(true); setSError(''); setSErrorDetail(''); setSErrorRetry(false); setSResult(null); setSSuccess(''); setDupWarn(null);
    try {
      const callCrawl = async () => {
        const res = await fetch('/api/crawler/domemae', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: resolvedUrl }),
        });
        return res.json();
      };
      let data = await callCrawl();
      // V (2026-12-12): OwnerClan answers slowly and unevenly; one automatic
      // retry after 3s before telling the operator.
      if (!data.success && data.platform === 'OWC' && data.retriable) {
        setSRetrying(true);
        await new Promise((r) => setTimeout(r, 3000));
        data = await callCrawl();
        setSRetrying(false);
      }
      if (data.success && data.data) {
        setSResult(data.data);
        setSessionWarning(data.sessionWarning || null);
        // Step 4: non-blocking re-crawl guard — warn if this URL is already a 창고 상품.
        fetch(`/api/crawler/check-productized?url=${encodeURIComponent(resolvedUrl)}`)
          .then(r => r.json())
          .then(c => { if (c?.productized && c.productId) setDupWarn({ productId: c.productId, productName: c.productName }); })
          .catch(() => {});
        const p = data.data.supplierPrice || 0;
        setSupPrice(p);
        // Auto-apply ship fee from API
        if (data.data.shipFee !== undefined) setShipFee(data.data.shipFee ?? 3000);
        setShipFeeUnknown(data.data.shipFee === null);
        // Smart default target profit based on supplier price tier
        const smartProfit = p <= 0 ? 3000
          : p <= 10000  ? 3000
          : p <= 30000  ? 5000
          : p <= 50000  ? 8000
          : 10000;
        setTargetProfit(smartProfit);
        // Auto-set sell price to breakeven + smart target profit
        if (p > 0) {
          const fee = data.data.shipFee ?? 3000;
          const be = calcBreakeven(p, fee);
          const raw = be + smartProfit;
          setSellPrice(autoRound ? smartRound(raw) : raw);
        }
        // Trigger category suggestion in background
        fetchCatSuggestions(data.data.name, data.data.categoryCode);
      } else {
        setSError(data.error || '크롤링 실패');
        setSErrorDetail(typeof data.errorDetail === 'string' ? data.errorDetail : '');
        setSErrorRetry(!!data.retriable);
      }
    } catch (e: unknown) { setSError(e instanceof Error ? e.message : '오류 발생'); }
    finally { setSLoading(false); setSRetrying(false); }
  };

  const handleGoToRegister = async () => {
    if (!sResult || !supPrice || !sellPrice) { setSError('도매가와 판매가를 입력해주세요'); return; }
    setSSaving(true); setSError('');
    try {
      // Use already-fetched category (user may have selected one), fallback to API
      let suggestedCat: { d1: string; d2: string; d3: string; d4?: string } | null = sCatSelected;

      const prefillInput: CrawlPrefillInput = {
        productName: sResult.name,
        supplierPrice: supPrice,
        salePrice: sellPrice,
        mainImage: sResult.images?.[0] || '',
        additionalImgs: (sResult.images?.slice(1) || []).join('|'),
        description: sResult.description || '',
        // Carry qty/addPrice (not just the value name) so the register form can
        // persist them to BOTH option stores. Names-only prefill silently dropped
        // stock and surcharge (HANDOFF_crawl_option_mapping_fix_2026-06-03.md).
        options: sResult.options || [],
        ...(suggestedCat ? { catD1: suggestedCat.d1, catD2: suggestedCat.d2, catD3: suggestedCat.d3, catD4: suggestedCat.d4 || undefined, catConfirmed: sCatPicked || undefined } : {}),
        // Supplier auto-mapping fields
        crawlSellerId:   sResult.sellerId   ?? null,
        crawlSellerNick: sResult.sellerNick ?? null,
        crawlShipFee:    shipFeeUnknown ? undefined : shipFee,
        crawlCanMerge:   sResult.canMerge   ?? null,
        // Extended fields for product registration
        crawlProductNo:  sResult.productNo  ?? null,
        crawlInventory:  sResult.inventory  ?? null,
        crawlCategoryCode: sResult.categoryCode ?? null,
        crawlNaverFeeRate: naverFeeRate,
        crawlMinQuantity:  sResult.minQuantity ?? 1,
        // Source URL — used by seed-new to mark sourcing log as REGISTERED after Excel download
        crawlSourceUrl: sResult.sourceUrl ?? sUrl.trim() ?? null,
      };
      const encoded = encodePrefill(prefillInput);
      router.push(`/products/new?prefill=${encoded}&autoSeo=1`);
    } catch (e: unknown) { setSError(e instanceof Error ? e.message : '오류'); }
    finally { setSSaving(false); }
  };

  const handleSaveOnly = async () => {
    if (!sResult || !supPrice || !sellPrice) { setSError('도매가와 판매가를 입력해주세요'); return; }
    setSSaving(true); setSError('');
    try {
      // B3 (OPERATOR_FEEDBACK_TRIAGE) — this used to be a fire-and-forget fetch
      // with no navigation: a failed save still showed "담겼습니다" and the
      // user was left staring at the same single-item screen with no visible
      // sign the item actually landed anywhere. Now we await the save, surface
      // real failures, and navigate into 꿀통 꽃수레 (history tab) on success so
      // "담기" visibly moves the user to where the item now lives.
      const res = await fetch('/api/crawler/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: sUrl,
          name: sResult.name,
          supplierPrice: supPrice,
          source: 'single',
          sellerNick: sResult.sellerNick,
          sellerId: sResult.sellerId,
          categoryName: sResult.categoryName,
          inventory: sResult.inventory,
          shipFee: shipFeeUnknown ? null : shipFee,
          canMerge: sResult.canMerge,
          sourcingStatus: 'SOURCED',
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        throw new Error(d?.error ?? '꽃수레에 담는 중 오류가 발생했습니다');
      }
      setSSuccess('꿀통 꽃수레에 담겼습니다!');
      setTimeout(() => setSSuccess(''), 2500);
      // B4: let the operator choose 꽃수레 이동 vs 계속 담기 instead of forcing
      // a tab switch — auto-navigating broke the flow of adding several items
      // in a row.
      setAddedModalOpen(true);
    } catch (e: unknown) {
      setSError(e instanceof Error ? e.message : '꽃수레에 담는 중 오류가 발생했습니다');
    } finally { setSSaving(false); }
  };

  // B4: "계속 담기" — clear the single-item form so the next URL can be
  // crawled immediately, without leaving the 담기 tab.
  const resetSingleForm = () => {
    setSUrl(''); setSResult(null); setSError(''); setSSuccess('');
    setDupWarn(null); setSupPrice(0); setSellPrice(0);
  };

  // ── 대량 탭 state ─────────────────────────────────────────────────────────
  const [bulkInputMode, setBulkInputMode] = useState<'url'|'no'|'excel'>('no'); // default: product number mode
  const [excelParseMsg, setExcelParseMsg] = useState('');
  const [bUrlText, setBUrlText]     = useState('');
  const [bRows, setBRows]           = useState<BulkRow[]>([]);
  const [bRunning, setBRunning]     = useState(false);
  const [bProgress, setBProgress]   = useState({ done: 0, total: 0 });
  const [bStep, setBStep]           = useState<'input'|'running'|'results'>('input');
  const [bError, setBError]         = useState('');
  const [bMarginRate, setBMarginRate] = useState(30); // % — user-editable
  const [bAutoRound, setBAutoRound]   = useState(true); // auto smart-round prices
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bActionResult, setBActionResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [excelLoading, setExcelLoading] = useState(false);
  const esRef = useRef<EventSource | null>(null);

  // Helper: calculate bulk sale price with optional smart rounding
  const bulkSalePrice = (sup: number) => {
    const raw = Math.ceil(sup * (1 + bMarginRate / 100));
    return bAutoRound ? smartRound(raw) : raw;
  };

  // Parse bulk input — supports both full URLs and bare product numbers (7-10 digits)
  const parseBulkUrls = () => bUrlText.split(/[\n,\s]+/).map(u => u.trim()).filter(Boolean).map(u => {
    if (u.startsWith('http') && u.includes('domeggook')) return u;
    if (/^\d{7,10}$/.test(u)) return `https://domeme.domeggook.com/s/${u}`;
    // P (12-12): OwnerClan item code (W + 6) or product URL (?selfcode=W…) —
    // normalized to the code by the shared resolver.
    if (/^W[A-Z0-9]{6}$/i.test(u) || /ownerclan\.com/i.test(u)) {
      const r = resolveSourceInput(u);
      return r.ok === true && r.platform === 'OWC' ? r.productNo : null;
    }
    return null;
  }).filter(Boolean) as string[];
  const validBulkUrls = parseBulkUrls();

  const handleBulkCrawl = useCallback(() => {
    const urls = parseBulkUrls();
    if (urls.length === 0) { setBError('유효한 도매매 URL이나 오너클랜 상품코드가 없습니다'); return; }
    if (urls.length > 50)  { setBError('최대 50개까지 처리 가능합니다'); return; }

    setBError(''); setBRunning(true); setBStep('running');
    setBProgress({ done: 0, total: urls.length });
    setBRows(urls.map(url => ({ id: uuidv4(), url, status: 'pending' })));
    setSelectedIds(new Set());

    const qs = urls.map(u => encodeURIComponent(u)).join('|');
    const es = new EventSource(`/api/crawler/stream?urls=${encodeURIComponent(urls.join('|'))}`);
    esRef.current = es;

    es.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.type === 'result') {
          setBRows(prev => prev.map(r => r.url === msg.url ? {
            ...r,
            status: msg.status,
            name: msg.name, supplierPrice: msg.supplierPrice,
            images: msg.images, options: msg.options, description: msg.description,
            error: msg.error,
            errorDetail: msg.errorDetail,
            editedPrice: msg.supplierPrice ?? 0,
            editedName: msg.name ?? '',
            excluded: false,
            // Extended fields from OpenAPI
            productNo: msg.productNo,
            inventory: msg.inventory,
            shipFee: msg.shipFee,
            canMerge: msg.canMerge,
            sellerNick: msg.sellerNick,
            sellerId: msg.sellerId,
            categoryName: msg.categoryName,
            categoryCode: msg.categoryCode,
          } : r));
        } else if (msg.type === 'progress') {
          setBProgress({ done: msg.done, total: msg.total });
        } else if (msg.type === 'done') {
          setBRunning(false); setBStep('results');
          // Auto-select successes
          setBRows(prev => {
            const ids = new Set<string>();
            prev.forEach(r => { if (r.status === 'success') ids.add(r.id); });
            setSelectedIds(ids);
            return prev;
          });
          es.close();
        } else if (msg.type === 'error') {
          setBError(msg.message);
          setBRunning(false); setBStep('input');
          es.close();
        }
      } catch { /* ignore parse errors */ }
    };

    es.onerror = () => {
      setBRunning(false);
      if (bStep === 'running') setBStep('results');
      es.close();
    };
  }, [bUrlText]);

  const toggleBSelect = (id: string) => setSelectedIds(prev => {
    const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n;
  });
  const toggleBAll = () => {
    const eligible = bRows.filter(r => r.status === 'success' && !r.excluded).map(r => r.id);
    setSelectedIds(selectedIds.size === eligible.length ? new Set() : new Set(eligible));
  };
  const excludeRow = (id: string) => {
    setBRows(prev => prev.map(r => r.id === id ? { ...r, excluded: true } : r));
    setSelectedIds(prev => { const n = new Set(prev); n.delete(id); return n; });
  };
  const updateBRow = (id: string, field: 'editedName'|'editedPrice', val: string|number) =>
    setBRows(prev => prev.map(r => r.id === id ? { ...r, [field]: val } : r));

  const selectedItems = bRows.filter(r => selectedIds.has(r.id));

  const handleBulkExcel = async () => {
    if (selectedItems.length === 0) { setBError('선택된 상품이 없습니다'); return; }
    setExcelLoading(true); setBActionResult(null);
    try {
      // Update crawl_logs SOURCED -> PENDING for selected items (by URL)
      const urls = selectedItems.map(r => r.url).filter(Boolean);
      const res = await fetch('/api/crawler/logs', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls, sourcingStatus: 'PENDING' }),
      });
      const data = await res.json();
      const updated = data.updated ?? urls.length;
      setBActionResult({
        ok: true,
        message: `${updated}개 꿀통 꽃수레에 담겼습니다! "꿀통 꽃수레" 탭에서 확인하세요.`,
      });
    } catch (e: unknown) {
      setBActionResult({ ok: false, message: e instanceof Error ? e.message : '저장 실패' });
    } finally { setExcelLoading(false); }
  };

  const handleBulkToRegister = (r: BulkRow) => {
    // #370: same {name,qty,addPrice} option shape + catD1/crawlSourceUrl/
    // crawlNaverFeeRate as the single-item flow — bulk used to send options
    // as name-only strings (stock/surcharge lost) and drop these three fields.
    const bulkCatD1 = r.categoryName ? r.categoryName.split('>')[0]?.trim() : undefined;
    const prefillInput: CrawlPrefillInput = {
      productName: r.editedName || r.name || '',
      supplierPrice: r.editedPrice ?? r.supplierPrice ?? 0,
      salePrice: bulkSalePrice(r.editedPrice ?? r.supplierPrice ?? 0),
      mainImage: r.images?.[0] || '',
      additionalImgs: (r.images?.slice(1) || []).join('|'),
      description: r.description || '',
      options: r.options || [],
      ...(bulkCatD1 ? { catD1: bulkCatD1 } : {}),
      // Supplier auto-mapping fields
      crawlSellerId:   r.sellerId   ?? null,
      crawlSellerNick: r.sellerNick ?? null,
      crawlShipFee:    r.shipFee    ?? undefined,
      crawlCanMerge:   r.canMerge   ?? null,
      // Extended fields
      crawlProductNo:  r.productNo  ?? null,
      crawlInventory:  r.inventory  ?? null,
      crawlCategoryCode: r.categoryCode ?? null,
      crawlNaverFeeRate: getNaverFeeRateByD1(bulkCatD1, 'normal', sellerGrade),
      crawlMinQuantity:  r.minQuantity ?? 1,
      crawlSourceUrl:  r.url ?? null,
    };
    router.push(`/products/new?prefill=${encodePrefill(prefillInput)}&autoSeo=1`);
  };

  // ── 소싱 보관함 탭 state ─────────────────────────────────────────────────
  const [logs, setLogs]               = useState<SourcingItem[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  // I-1 (#233): 'single'/'bulk' removed from this axis — capture method is now
  // a row badge, not a filter (see loadShelf below).
  const [histFilter, setHistFilter]   = useState<'all'|'SOURCED'|'PENDING'|'REGISTERED'|'HOLD'>('all');
  // SEED-SAVE C-3 — soft-hide items already turned into a 창고 Product (product_id
  // set) so the same item never shows in both 꿀통 and 창고. "처리완료 보기" reveals them.
  const [showProcessed, setShowProcessed] = useState(false);
  // C-CRAWL-STATE: reversible reclassify target options + delete-confirm modal.
  // sourcing_status is a free string column (no DB enum), so HOLD (보류) is
  // additive and needs no migration. updateSourcingStatus already PATCHes any
  // value, so reclassify reuses it. Delete touches the crawl record ONLY —
  // never a Naver mutation (#73 confirm modal with target preview).
  const [deleteTarget, setDeleteTarget] = useState<SourcingItem | null>(null);
  const [histSearch, setHistSearch]   = useState('');
  const [histSelected, setHistSelected] = useState<Set<string>>(new Set());
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchResult, setBatchResult]   = useState<{ created: number; skipped: number; errors: number } | null>(null);
  const [histSellerFilter, setHistSellerFilter] = useState<string>('all');
  const [sellerGroups, setSellerGroups] = useState<Record<string, string>>({});
  const [shelfUpdating, setShelfUpdating] = useState<Set<string>>(new Set());
  // CRAWL-GRID-v2 (#132 layout only): sortable columns (default margin DESC).
  // D2 — the density toggle was removed; rows use one well-tuned density.
  const [histSort, setHistSort] = useState<{ key: 'margin'|'supplier_price'|'none'; dir: 'desc'|'asc' }>({ key: 'margin', dir: 'desc' });
  // Keyboard nav row cursor (j/k move, Enter fires smart action).
  const [histCursor, setHistCursor] = useState<string | null>(null);

  const loadShelf = (filter = histFilter, seller = histSellerFilter) => {
    setLogsLoading(true);
    const params = new URLSearchParams({ limit: '100' });
    if (filter !== 'all') params.set('status', filter);
    if (seller !== 'all') params.set('seller', seller);
    fetch(`/api/crawler/logs?${params}`)
      .then(r => r.json())
      .then(d => {
        if (d.success) {
          setLogs(d.logs);
          if (d.sellerGroups) setSellerGroups(d.sellerGroups);
        }
      })
      .catch(() => null)
      .finally(() => setLogsLoading(false));
  };

  useEffect(() => {
    if (tab !== 'history') return;
    loadShelf();
  }, [tab]);

  // CRAWL-GRID-v2 keyboard nav (j/k move row cursor, Enter fires the focused
  // row's smart action). DOM-driven so the action stays the single source of
  // truth inside the row (no handler duplication, #132). Ignores typing fields.
  useEffect(() => {
    if (tab !== 'history') return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'j' && e.key !== 'k' && e.key !== 'Enter') return;
      const t = e.target as HTMLElement | null;
      const tag = t?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t?.isContentEditable)) return;
      const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-crawl-row]'));
      if (rows.length === 0) return;
      const ids = rows.map(r => r.getAttribute('data-crawl-row') || '');
      if (e.key === 'Enter') {
        setHistCursor(cur => {
          if (!cur) return cur;
          const btn = document.querySelector<HTMLButtonElement>(`[data-smart-action="${CSS.escape(cur)}"] button`);
          btn?.click();
          return cur;
        });
        e.preventDefault();
        return;
      }
      e.preventDefault();
      setHistCursor(cur => {
        const idx = cur ? ids.indexOf(cur) : -1;
        let next = e.key === 'j' ? idx + 1 : idx - 1;
        if (next < 0) next = 0;
        if (next > ids.length - 1) next = ids.length - 1;
        rows[next]?.scrollIntoView({ block: 'nearest' });
        return ids[next];
      });
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [tab]);

  const updateSourcingStatus = async (id: string, status: string, productId?: string) => {
    setShelfUpdating(prev => new Set(prev).add(id));
    try {
      await fetch('/api/crawler/logs', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, sourcingStatus: status, ...(productId ? { productId } : {}) }),
      });
      setLogs(prev => prev.map(l => l.id === id ? { ...l, sourcing_status: status } : l));
    } catch { /* ignore */ }
    finally { setShelfUpdating(prev => { const n = new Set(prev); n.delete(id); return n; }); }
  };

  const deleteFromShelf = async (id: string) => {
    await fetch(`/api/crawler/logs?id=${id}`, { method: 'DELETE' });
    setLogs(prev => prev.filter(l => l.id !== id));
    setHistSelected(prev => { const n = new Set(prev); n.delete(id); return n; });
  };

  // ──────────────────────────────────────────────────────────────────────────
  return (
    <div style={{ minHeight: 'calc(100vh / var(--ui-scale, 1))', background: 'transparent', padding: 24, paddingBottom: 56 }}>
      <div style={{ maxWidth: 980, margin: '0 auto' }}>

        {/* ── Header ── */}
        <div style={{ marginBottom: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <div style={{ position:'relative', width:52, height:52, flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center' }}>
              <svg width="52" height="52" viewBox="0 0 52 52" fill="none" style={{ position:'absolute', top:0, left:0 }}>
                {([0,60,120,180,240,300] as number[]).map((deg,i)=>{ const r=deg*Math.PI/180; const cx=26+Math.cos(r)*11.4; const cy=26+Math.sin(r)*11.4; return <ellipse key={i} cx={cx} cy={cy} rx={14} ry={10.4} transform={`rotate(${deg} ${cx} ${cy})`} fill="#F63B28" />; })}
                <circle cx="26" cy="26" r="14.6" fill="#F63B28" />
              </svg>
              <Layers size={18} color="#fff" strokeWidth={2.5} style={{ position:'relative', zIndex:1 }} />
            </div>
            <h1 className="font-display" style={{ fontSize: 22, fontWeight: 900, color: '#1A1A1A', margin: 0 }}>꿀통 꽃나들이</h1>
          </div>
          <PinkLine />
          <p style={{ fontSize: 13, color: '#888', marginTop: 6 }}>
            햇살 좋은 날, 꽃 한 송이씩 담아 꿀통 꽃수레로 가져와요
          </p>
        </div>

        {/* ── Tab switcher ── */}
        <div style={{ display: 'flex', gap: 4, marginBottom: 20, background: '#F5F5F5', borderRadius: 14, padding: 4 }}>
          {([
            { key: 'history', label: '꿀통 꽃수레',     icon: <Package size={14} /> },
            { key: 'single',  label: '꽃 한 송이 담기', icon: <Search size={14} /> },
            { key: 'bulk',    label: '꽃 한아름 담기',  icon: <Layers size={14} /> },
            { key: 'tidy',    label: '미발행 정리',     icon: <Link2 size={14} /> },
          ] as const).map(({ key, label, icon }) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              style={{
                flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                padding: '9px 16px', borderRadius: 10, border: 'none',
                background: tab === key ? '#fff' : 'transparent',
                color: tab === key ? '#F63B28' : '#888',
                fontSize: 13, fontWeight: tab === key ? 700 : 500,
                cursor: 'pointer',
                boxShadow: tab === key ? '0 1px 4px rgba(0,0,0,0.08)' : 'none',
                transition: 'all 0.15s',
              }}
            >
              {icon} {label}
            </button>
          ))}
        </div>

        {/* ════ 미발행 정리 탭 (D) ════ */}
        {tab === 'tidy' && <UnpublishedTidyPanel />}

        {/* ════ 단건 탭 ════ */}
        {tab === 'single' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

            {/* URL 입력 */}
            <div style={{ background: '#fff', borderRadius: 18, border: '1.5px solid #F8DCE5', padding: '20px 22px' }}>
              <div style={{ display: 'flex', gap: 10 }}>
                <div style={{ position: 'relative', flex: 1 }}>
                  <Search size={15} color="#D4B0BC" style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                  <input
                    type="text" value={sUrl} onChange={e => setSUrl(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleSingleCrawl()}
                    placeholder="도매매 URL·상품번호 또는 오너클랜 상품코드 (예: WFOGZEH)"
                    style={{ width: '100%', paddingLeft: 42, paddingRight: 14, paddingTop: 13, paddingBottom: 13, fontSize: 14, background: '#FFF5F8', border: '1.5px solid #F8DCE5', borderRadius: 12, color: '#1A1A1A', outline: 'none', boxSizing: 'border-box' }}
                    onFocus={e => { e.currentTarget.style.background='#fff'; e.currentTarget.style.borderColor='#FF6B8A'; }}
                    onBlur={e => { e.currentTarget.style.background='#FFF5F8'; e.currentTarget.style.borderColor='#F8DCE5'; }}
                  />
                </div>
                <button onClick={handleSingleCrawl} disabled={sLoading} style={{ display:'flex', alignItems:'center', gap:6, padding:'13px 22px', background: sLoading ? '#F8DCE5' : '#F63B28', color: sLoading ? '#B0A0A8' : '#fff', fontSize:14, fontWeight:900, borderRadius:12, border:'none', cursor: sLoading ? 'not-allowed':'pointer', whiteSpace:'nowrap' }}>
                  {sLoading ? <><RefreshCw size={14} className="animate-spin" /> {sRetrying ? '한 번 더 불러오는 중...' : '불러오는 중...'}</> : <><Search size={14} /> 불러오기</>}
                </button>
              </div>
              {sessionWarning && (
            <div style={{ marginTop: 10, padding:'9px 12px', background:'#fffbeb', border:'1px solid #fde68a', borderRadius:10, fontSize:13, color:'#a16207', display:'flex', alignItems:'center', gap:8 }}>
              <span style={{ display:"inline-flex", alignItems:"center", color:"#F63B28" }}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></span>
              <span>{sessionWarning}</span>
              <a href="/settings/supplier-login" style={{ marginLeft:'auto', fontSize:12, fontWeight:700, color:'#F63B28', textDecoration:'none', whiteSpace:'nowrap' }}>재로기인 →</a>
            </div>
          )}
          {dupWarn && (
            <div style={{ marginTop: 10, padding:'9px 12px', background:'#FFF0F5', border:'1px solid #FFB3CE', borderRadius:10, fontSize:13, color:'#9d174d', display:'flex', alignItems:'center', gap:8 }}>
              <AlertCircle size={15} style={{ color:'#F63B28', flexShrink:0 }} />
              <span>이미 <b>{dupWarn.productName}</b>(으)로 상품화된 항목입니다.</span>
              <a href={`/products/new?edit=${dupWarn.productId}`} style={{ marginLeft:'auto', fontSize:12, fontWeight:700, color:'#F63B28', textDecoration:'none', whiteSpace:'nowrap' }}>창고에서 열기 →</a>
            </div>
          )}
          {sError && (
            <div style={{ marginTop: 10, padding:'9px 12px', background:'#fff0ef', border:'1px solid #ffd6d3', borderRadius:10, fontSize:13, color:'#b91c1c' }}>
              <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
                <span style={{ flex:1, minWidth:0 }}>{sError}</span>
                {sErrorRetry && (
                  <button onClick={handleSingleCrawl} disabled={sLoading}
                    style={{ display:'inline-flex', alignItems:'center', gap:4, padding:'5px 10px', fontSize:12, fontWeight:800, color:'#fff', background: sLoading ? '#F8DCE5' : '#b91c1c', border:'none', borderRadius:8, cursor: sLoading ? 'not-allowed' : 'pointer', whiteSpace:'nowrap' }}>
                    <RefreshCw size={12} /> 다시 불러오기
                  </button>
                )}
              </div>
              {sErrorDetail && (
                <details style={{ marginTop:6 }}>
                  <summary style={{ fontSize:11, color:'#9f1239', cursor:'pointer' }}>기술 사유 보기</summary>
                  <div style={{ marginTop:4, fontSize:11, color:'#6b7280', wordBreak:'break-all', fontFamily:'monospace' }}>{sErrorDetail}</div>
                </details>
              )}
            </div>
          )}
              {sSuccess && <div style={{ marginTop: 10, padding:'9px 12px', background:'#f0fdf4', border:'1px solid #86efac', borderRadius:10, fontSize:13, color:'#15803d', display:'flex', alignItems:'center', gap:6 }}><CheckCircle size={13}/>{sSuccess}</div>}
            </div>

            {/* Sprint 7 P0-A: integrity banner (vacation / channel / options drift) */}
            {sResult?.integrityFlags && sResult.integrityFlags.length > 0 && (
              <IntegrityBanner flags={sResult.integrityFlags} level={sResult.integrityLevel ?? 'ok'} />
            )}

            {/* 결과 카드 — 라벨+값 구조로 모든 정보 명확히 표시 */}
            {sResult && (
              <div style={{ background:'#fff', borderRadius:18, border:'1.5px solid #F8DCE5', overflow:'hidden' }}>
                {/* 상단: 이미지 + 상품명 + 도매가 */}
                <div style={{ padding:'18px 20px', display:'flex', gap:14, alignItems:'flex-start' }}>
                  {/* Thumbnail */}
                  <div style={{ width:72, height:72, borderRadius:12, overflow:'hidden', border:'1.5px solid #F8DCE5', background:'#F5F5F5', flexShrink:0 }}>
                    {sResult.images?.[0]
                      ? <img src={sResult.images[0]} alt="" style={{ width:'100%', height:'100%', objectFit:'cover' }}/>
                      : <div style={{ width:'100%', height:'100%', display:'flex', alignItems:'center', justifyContent:'center' }}><Package size={24} color="#ddd"/></div>}
                  </div>
                  {/* Name + price */}
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', gap:8, marginBottom:6 }}>
                      <p style={{ fontSize:14, fontWeight:700, color:'#1A1A1A', margin:0, lineHeight:1.4 }}>{sResult.name}</p>
                      <a href={sUrl} target="_blank" rel="noopener noreferrer"
                        style={{ display:'flex', alignItems:'center', gap:3, fontSize:11, color:'#aaa', textDecoration:'none', flexShrink:0, whiteSpace:'nowrap' }}>
                        <ExternalLink size={11}/> 원본
                      </a>
                    </div>
                    {sResult.supplierPrice > 0 ? (
                      <div style={{ display:'flex', alignItems:'baseline', gap:6 }}>
                        <span style={{ fontSize:24, fontWeight:900, color:'#F63B28' }}>{sResult.supplierPrice.toLocaleString()}원</span>
                        <span style={{ fontSize:11, color:'#aaa', fontWeight:400 }}>도매 공급가</span>
                      </div>
                    ) : (
                      <div style={{ padding:'6px 10px', background:'#fffbeb', border:'1px solid #fde68a', borderRadius:8, fontSize:12, color:'#a16207' }}>
                        도매가 미확인 — 아래에서 직접 입력
                      </div>
                    )}
                    {sResult.images && sResult.images.length > 1 && (
                      <span style={{ fontSize:11, color:'#aaa', marginTop:3, display:'block' }}>이미지 총 {sResult.images.length}장</span>
                    )}
                  </div>
                </div>

                {/* 구분선 */}
                <div style={{ height:1, background:'#F8DCE5', margin:'0 20px' }}/>

                {/* 소싱 정보 그리드 — 라벨+값 */}
                <div style={{ padding:'14px 20px', display:'grid', gridTemplateColumns:'minmax(0,1fr) minmax(0,1fr)', gap:'10px 24px' }}>
                  {/* 공급사 */}
                  <div style={{ display:'flex', flexDirection:'column', gap:3 }}>
                    <span style={{ fontSize:10, fontWeight:700, color:'#aaa', letterSpacing:'0.06em', textTransform:'uppercase' }}>공급사</span>
                    {sResult.sellerNick ? (
                      <div style={{ display:'flex', alignItems:'center', gap:5 }}>
                        <span style={{ fontSize:13, fontWeight:700, color:'#0369A1' }}>{sResult.sellerNick}</span>
                        {sResult.sellerId && <span style={{ fontSize:10, color:'#aaa' }}>({sResult.sellerId})</span>}
                      </div>
                    ) : <span style={{ fontSize:12, color:'#ccc', fontStyle:'italic' }}>정보 없음</span>}
                  </div>

                  {/* 재고 */}
                  <div style={{ display:'flex', flexDirection:'column', gap:3 }}>
                    <span style={{ fontSize:10, fontWeight:700, color:'#aaa', letterSpacing:'0.06em', textTransform:'uppercase' }}>현재 재고</span>
                    {sResult.inventory !== undefined ? (
                      <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                        <span style={{ fontSize:13, fontWeight:700, color: Number(sResult.inventory) < 10 ? '#b91c1c' : Number(sResult.inventory) < 30 ? '#a16207' : '#15803d' }}>
                          {Number(sResult.inventory).toLocaleString()}개
                        </span>
                        {Number(sResult.inventory) < 10 && <span style={{ fontSize:10, color:'#b91c1c', background:'#fef2f2', border:'1px solid #fecaca', borderRadius:99, padding:'1px 6px' }}>재고 위험</span>}
                        {Number(sResult.inventory) >= 10 && Number(sResult.inventory) < 30 && <span style={{ fontSize:10, color:'#a16207', background:'#fffbeb', border:'1px solid #fde68a', borderRadius:99, padding:'1px 6px' }}>재고 주의</span>}
                      </div>
                    ) : <span style={{ fontSize:12, color:'#ccc', fontStyle:'italic' }}>정보 없음</span>}
                  </div>

                  {/* 묶음배송 */}
                  <div style={{ display:'flex', flexDirection:'column', gap:3 }}>
                    <span style={{ fontSize:10, fontWeight:700, color:'#aaa', letterSpacing:'0.06em', textTransform:'uppercase' }}>묶음배송</span>
                    {sResult.canMerge !== undefined ? (
                      <span style={{ fontSize:13, fontWeight:700, color: sResult.canMerge ? '#15803d' : '#F63B28' }}>
                        {sResult.canMerge ? '가능' : '불가'}
                        <span style={{ fontSize:11, color:'#aaa', fontWeight:400, marginLeft:4 }}>{sResult.canMerge ? '(배송비 절약 기회)' : '(단독 배송)'}</span>
                      </span>
                    ) : <span style={{ fontSize:12, color:'#ccc', fontStyle:'italic' }}>정보 없음</span>}
                  </div>

                  {/* 공급 배송비 */}
                  <div style={{ display:'flex', flexDirection:'column', gap:3 }}>
                    <span style={{ fontSize:10, fontWeight:700, color:'#aaa', letterSpacing:'0.06em', textTransform:'uppercase' }}>공급 배송비</span>
                    <span style={{ fontSize:13, fontWeight:700, color: sResult.shipFee === 0 ? '#15803d' : '#555' }}>
                      {sResult.shipFee === 0 ? '무료' : sResult.shipFee != null ? `${sResult.shipFee.toLocaleString()}원` : '확인 필요'}
                      {sResult.shipFee === 0 && <span style={{ fontSize:11, color:'#15803d', fontWeight:400, marginLeft:4 }}>(무료 공급)</span>}
                    </span>
                  </div>

                  {/* 도매꾹 카테고리 */}
                  {sResult.categoryName && (
                    <div style={{ display:'flex', flexDirection:'column', gap:3, gridColumn:'1 / -1' }}>
                      <span style={{ fontSize:10, fontWeight:700, color:'#aaa', letterSpacing:'0.06em', textTransform:'uppercase' }}>도매꾹 분류 카테고리</span>
                      <span style={{ fontSize:12, color:'#7C3AED', background:'#F8F5FF', border:'1px solid #DDD6FE', borderRadius:6, padding:'3px 8px', display:'inline-block' }}>
                        {sResult.categoryName}
                        <span style={{ fontSize:10, color:'#aaa', marginLeft:6 }}>(네이버 카테고리와 다를 수 있음 — 아래에서 직접 선택)</span>
                      </span>
                    </div>
                  )}
                </div>

                {/* 옵션 섹션 */}
                {sResult.options?.length > 0 && (
                  <>
                    <div style={{ height:1, background:'#F8DCE5', margin:'0 20px' }}/>
                    <div style={{ padding:'12px 20px' }}>
                      <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:8 }}>
                        <span style={{ fontSize:10, fontWeight:700, color:'#aaa', letterSpacing:'0.06em', textTransform:'uppercase' }}>옵션</span>
                        <span style={{ fontSize:11, color:'#F63B28', background:'#FFF0EF', border:'1px solid #fca5a5', borderRadius:99, padding:'1px 7px', fontWeight:700 }}>
                          {(() => { const oos = sResult.options.filter(o => typeof o !== 'string' && o.qty === 0).length; return oos > 0 ? `${sResult.options.length}개 (품절 ${oos}개)` : `${sResult.options.length}개`; })()} → 상품등록에 자동 입력됩니다
                        </span>
                      </div>
                      <div style={{ display:'flex', flexWrap:'wrap', gap:5 }}>
                        {sResult.options.slice(0,6).map((opt,i) => {
                          const o = typeof opt === 'string' ? { name: opt, qty: -1, addPrice: 0 } : opt;
                          return (
                            <span key={i} style={{ padding:'4px 10px', background: o.qty === 0 ? '#FEF2F2' : '#FFF5F8', border: o.qty === 0 ? '1px solid #fca5a5' : '1px solid #F8DCE5', borderRadius:8, fontSize:12, color: o.qty === 0 ? '#b91c1c' : '#333', fontWeight:500 }}>
                              {o.name}
                              {o.qty >= 0 && <span style={{ fontSize:10, color: o.qty === 0 ? '#b91c1c' : '#aaa', marginLeft:4 }}>({o.qty})</span>}
                              {o.addPrice > 0 && <span style={{ fontSize:10, color:'#0369a1', marginLeft:3 }}>+{o.addPrice.toLocaleString()}</span>}
                            </span>
                          );
                        })}
                        {sResult.options.length > 6 && (
                          <span style={{ padding:'4px 10px', background:'#F5F5F5', borderRadius:8, fontSize:12, color:'#888' }}>+{sResult.options.length-6}개 더</span>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* 카테고리 추천 */}
            {sResult && (
              <div style={{ background:'#fff', borderRadius:18, border:'1.5px solid #F8DCE5', padding:'18px 22px' }}>
                <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:12 }}>
                  <div style={{ width:3, height:16, background:'#F63B28', borderRadius:99 }} />
                  <p style={{ fontSize:11, fontWeight:900, color:'#F63B28', letterSpacing:'0.14em', textTransform:'uppercase', margin:0, fontFamily:"'Arial Black',Impact,sans-serif" }}>카테고리 자동 추천</p>
                  {sCatLoading && (
                    <RefreshCw size={12} className="animate-spin" style={{ color:'#F63B28', marginLeft:4 }} />
                  )}
                  {!sCatLoading && sCatSuggestions.length > 0 && (
                    sCatNeedsConfirmation ? (
                      <span style={{ fontSize:10, fontWeight:700, color:'#b91c1c', background:'#fef2f2', border:'1px solid #fca5a5', borderRadius:99, padding:'1px 8px', marginLeft:4 }}>{sCatSelected ? '직접 선택함' : '자동 추천이 확실하지 않아요 · 아래에서 골라 주세요'}</span>
                    ) : (
                      <span style={{ fontSize:10, color:'#15803d', background:'#f0fdf4', border:'1px solid #86efac', borderRadius:99, padding:'1px 8px', marginLeft:4 }}>자동 선택됨</span>
                    )
                  )}
                  {!sCatLoading && sCatSelected && (
                    <span style={{ fontSize:10, fontWeight:700, color:'#c2410c', background:'#fff7ed', border:'1px solid #fed7aa', borderRadius:99, padding:'1px 8px', marginLeft:4 }}>
                      수수료 {formatFeeRate(naverFeeRate)} 적용 중
                    </span>
                  )}
                </div>
                {sCatLoading && (
                  <div style={{ display:'flex', alignItems:'center', gap:8, padding:'10px 12px', background:'#FFF5F8', borderRadius:10, fontSize:13, color:'#aaa' }}>
                    <RefreshCw size={13} className="animate-spin" style={{ color:'#FFB3CE' }} />
                    상품명으로 최적 카테고리를 찾는 중...
                  </div>
                )}
                {!sCatLoading && sCatSuggestions.length === 0 && (
                  <div>
                    <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:8 }}>
                      <p style={{ fontSize:12, color:'#b91c1c', margin:0, fontWeight:600 }}>
                        카테고리 자동 추천 실패 — 직접 검색해주세요
                      </p>
                      {sResult?.categoryName && (
                        <span style={{ fontSize:11, color:'#888' }}>
                          도매꾹: <strong style={{ color:'#7C3AED' }}>{sResult.categoryName}</strong>
                        </span>
                      )}
                    </div>
                    {/* Local search — filters NAVER_CATEGORIES_FULL client-side, no API call */}
                    <div style={{ position:'relative' }}>
                      <input
                        type="text"
                        value={sCatQuery || ''}
                        placeholder="카테고리 이름 입력 — 예) 이불, 소파, 양말, 컵"
                        onChange={e => {
                          const q = e.target.value;
                          setSCatQuery(q);
                          const trimmed = q.trim().toLowerCase();
                          if (trimmed.length < 2) { setSCatDropdown([]); return; }
                          // Same logic as products/new — fullPath.includes() for broader matching
                          const results = NAVER_CATEGORIES_FULL
                            .filter(c => c.fullPath.toLowerCase().includes(trimmed))
                            .slice(0, 12)
                            .map(c => ({ code: c.code, d1: c.d1, d2: c.d2, d3: c.d3, d4: c.d4 }));
                          setSCatDropdown(results);
                          setSCatActiveIdx(0);
                        }}
                        onKeyDown={e => {
                          if (!sCatDropdown.length) return;
                          if (e.key === 'ArrowDown') { e.preventDefault(); setSCatActiveIdx(i => Math.min(i + 1, sCatDropdown.length - 1)); }
                          else if (e.key === 'ArrowUp') { e.preventDefault(); setSCatActiveIdx(i => Math.max(i - 1, 0)); }
                          else if (e.key === 'Enter' && sCatDropdown[sCatActiveIdx]) {
                            e.preventDefault();
                            const cat = sCatDropdown[sCatActiveIdx];
                            setSCatSelected(cat);
                            setSCatPicked(true);
                            setSCatSuggestions([cat]);
                            setSCatDropdown([]);
                            setSCatQuery([cat.d1, cat.d2, cat.d3, cat.d4].filter(Boolean).join(' > '));
                            const fee = getNaverFeeRateByD1(cat.d1, 'normal', sellerGrade);
                            setNaverFeeRate(fee);
                            if (supPrice > 0) {
                              const be = calcBreakeven(supPrice, shipFee, fee);
                              setSellPrice(autoRound ? smartRound(be + targetProfit) : be + targetProfit);
                            }
                          }
                          else if (e.key === 'Escape') { setSCatDropdown([]); }
                        }}
                        style={{
                          width: '100%', padding: '8px 12px', fontSize: 13,
                          background: '#FFF5F8', border: '1.5px solid #F8DCE5',
                          borderRadius: 10, color: '#1A1A1A', outline: 'none',
                          boxSizing: 'border-box' as const,
                        }}
                        onFocus={e => { e.currentTarget.style.borderColor = '#FF6B8A'; }}
                        onBlur={e => { setTimeout(() => setSCatDropdown([]), 150); e.currentTarget.style.borderColor = '#F8DCE5'; }}
                      />
                      {/* Dropdown results — fullPath search, d4 + code display, keyboard nav */}
                      {sCatDropdown.length > 0 && (
                        <div style={{ position:'absolute', top:'calc(100% + 4px)', left:0, right:0, background:'#fff', border:'1.5px solid #F8DCE5', borderRadius:10, zIndex:50, boxShadow:'0 4px 12px rgba(0,0,0,0.08)', overflow:'hidden', maxHeight:320, overflowY:'auto' }}
                          onMouseDown={e => e.preventDefault()}>
                          {sCatDropdown.map((cat, i) => {
                            const leaf = cat.d4 || cat.d3;
                            const q = (sCatQuery || '').trim().toLowerCase();
                            const leafLower = leaf.toLowerCase();
                            const hi = q ? leafLower.indexOf(q) : -1;
                            return (
                            <button key={cat.code} type="button"
                              onMouseDown={() => {
                                setSCatSelected(cat);
                                setSCatPicked(true);
                                setSCatSuggestions([cat]);
                                setSCatDropdown([]);
                                setSCatQuery([cat.d1, cat.d2, cat.d3, cat.d4].filter(Boolean).join(' > '));
                                const fee = getNaverFeeRateByD1(cat.d1, 'normal', sellerGrade);
                                setNaverFeeRate(fee);
                                if (supPrice > 0) {
                                  const be = calcBreakeven(supPrice, shipFee, fee);
                                  setSellPrice(autoRound ? smartRound(be + targetProfit) : be + targetProfit);
                                }
                              }}
                              onMouseEnter={() => setSCatActiveIdx(i)}
                              style={{ display:'block', width:'100%', textAlign:'left', padding:'9px 12px', fontSize:12, color:'#333', background: i === sCatActiveIdx ? '#FFF5F8' : 'transparent', border:'none', borderBottom:'1px solid #F8DCE5', cursor:'pointer', transition:'background 0.1s' }}>
                              <div style={{ fontWeight:500 }}>
                                {hi >= 0 ? (<>{leaf.slice(0, hi)}<mark style={{ background:'#FFE0B2', color:'#E65100', borderRadius:2, padding:'0 2px' }}>{leaf.slice(hi, hi + q.length)}</mark>{leaf.slice(hi + q.length)}</>) : leaf}
                              </div>
                              <div style={{ fontSize:10, color:'#aaa', marginTop:2 }}>
                                {cat.d1} &gt; {cat.d2}{cat.d3 ? ` > ${cat.d3}` : ''}{cat.d4 ? ` > ${cat.d4}` : ''}
                                <span style={{ marginLeft:8, color:'#ccc' }}>{cat.code}</span>
                              </div>
                            </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
                {!sCatLoading && sCatSuggestions.length > 0 && (
                  <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
                    {sCatSuggestions.map((cat, i) => {
                      const isSelected = sCatSelected?.d1 === cat.d1 && sCatSelected?.d2 === cat.d2 && sCatSelected?.d3 === cat.d3;
                      return (
                        <button key={i} type="button" onClick={() => {
                            setSCatSelected(cat);
                            setSCatPicked(true);
                            const fee = getNaverFeeRateByD1(cat.d1, 'normal', sellerGrade);
                            setNaverFeeRate(fee);
                            if (supPrice > 0) {
                              const be = calcBreakeven(supPrice, shipFee, fee);
                              const raw = be + targetProfit;
                              setSellPrice(autoRound ? smartRound(raw) : raw);
                            }
                          }}
                          style={{ display:'flex', alignItems:'center', gap:8, padding:'9px 12px', borderRadius:10, border: isSelected ? '2px solid #F63B28' : '1.5px solid #F8DCE5', background: isSelected ? '#FFF0F5' : '#fff', cursor:'pointer', textAlign:'left', transition:'all 0.12s' }}>
                          <div style={{ width:16, height:16, borderRadius:'50%', border: isSelected ? '5px solid #F63B28' : '2px solid #ddd', flexShrink:0, transition:'all 0.12s' }} />
                          <div style={{ flex:1, minWidth:0 }}>
                            <p style={{ fontSize:12, fontWeight: isSelected ? 700 : 400, color: isSelected ? '#F63B28' : '#333', margin:0, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                              {[cat.d1, cat.d2, cat.d3, (cat as {d1:string;d2:string;d3:string;d4?:string}).d4].filter(Boolean).join(' > ')}
                            </p>
                          </div>
                          {i === 0 && !sCatNeedsConfirmation && <span style={{ fontSize:10, color:'#888', background:'#F8DCE5', borderRadius:99, padding:'1px 7px', flexShrink:0 }}>추천 1위</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* 마진 계산기 — 손익분기 방식 */}
            {sResult && (
              <div style={{ background:'#fff', borderRadius:18, border:'1.5px solid #F8DCE5', padding:'20px 22px' }}>
                <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:14 }}>
                  <p style={{ fontSize:11, fontWeight:900, color:'#F63B28', letterSpacing:'0.14em', textTransform:'uppercase', margin:0, fontFamily:"'Arial Black',Impact,sans-serif" }}>판매가 계산기</p>
                  {/* Honey score for current prices with correct fee rate */}
                  <HoneyBadge
                    supplierPrice={supPrice} salePrice={sellPrice} naverFeeRate={naverFeeRate}
                    inventory={sResult?.inventory} canMerge={sResult?.canMerge ?? undefined}
                    sellerRank={sResult?.sellerRank} shipFee={shipFee}
                    optionCount={sResult?.options?.length}
                  />
                </div>

                {/* Step 1 — Cost inputs */}
                <div style={{ display:'grid', gridTemplateColumns:'minmax(0,1fr) minmax(0,1fr)', gap:10, marginBottom:12 }}>
                  <div>
                    <p style={{ fontSize:12, fontWeight:600, color:'#555', margin:'0 0 5px' }}>도매가 (원가)</p>
                    <input type="number" value={supPrice} onChange={e => {
                      const p = Number(e.target.value);
                      setSupPrice(p);
                      if (p > 0) setSellPrice(calcBreakeven(p, shipFee, naverFeeRate) + targetProfit);
                    }} style={{ width:'100%', padding:'9px 10px', fontSize:14, background:'#FFF5F8', border:'1.5px solid #F8DCE5', borderRadius:10, color:'#1A1A1A', outline:'none' }} />
                  </div>
                  <div>
                    <p style={{ fontSize:12, fontWeight:600, color:'#555', margin:'0 0 5px' }}>공급 배송비 <span style={{ fontWeight:400, color:'#999' }}>· 구매자 부담 기준 순 {sShipNet.toLocaleString()}원</span>{shipFeeUnknown && <span style={{ fontWeight:600, color:'#b45309' }}> · 확인 필요 (3,000원으로 임시 계산)</span>}</p>
                    <input type="number" value={shipFee} onChange={e => { setShipFee(Number(e.target.value)); setShipFeeUnknown(false); }}
                      style={{ width:'100%', padding:'9px 10px', fontSize:14, background:'#FFF5F8', border:'1.5px solid #F8DCE5', borderRadius:10, color:'#1A1A1A', outline:'none' }} />
                  </div>
                </div>

                {/* Step 2 — Breakeven + target profit: show when supPrice is entered (even if crawl returned 0) */}
                {supPrice > 0 && (
                  <div style={{ background:'#F8F8F8', borderRadius:12, padding:'12px 14px', marginBottom:12 }}>
                    <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:8 }}>
                      <p style={{ fontSize:11, color:'#888', margin:0 }}>손익분기 판매가 (네이버 수수료+배송비 포함)</p>
                      <p style={{ fontSize:15, fontWeight:900, color:'#555' }}>{sBreakeven.toLocaleString()}원</p>
                    </div>
                    <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                      <p style={{ fontSize:12, fontWeight:600, color:'#555', margin:0, whiteSpace:'nowrap' }}>얼마 남기고 싶어요?</p>
                      <input type="number" value={targetProfit}
                        onChange={e => { const tp = Number(e.target.value); setTargetProfit(tp); setSellPrice(sBreakeven + tp); }}
                        placeholder="순이익 목표"
                        style={{ flex:1, padding:'7px 10px', fontSize:13, fontWeight:700, color:'#15803d', background:'#F0FDF4', border:'1px solid #86efac', borderRadius:8, outline:'none' }} />
                      <span style={{ fontSize:12, color:'#888', whiteSpace:'nowrap' }}>원 남기기</span>
                      <button
                        onClick={() => { const r = smartRound(sellPrice); setSellPrice(r); }}
                        disabled={sellPrice <= 0}
                        style={{ padding:'7px 12px', borderRadius:8, fontSize:11, fontWeight:700, background: sellPrice > 0 ? '#fff' : '#F8DCE5', color: sellPrice > 0 ? '#555' : '#B0A0A8', border:'1.5px solid #F8DCE5', cursor: sellPrice > 0 ? 'pointer' : 'not-allowed', whiteSpace:'nowrap' }}>
                        단수조정
                      </button>
                    </div>
                  </div>
                )}

                {/* Step 3 — Final sell price (editable) */}
                <div style={{ marginBottom:12 }}>
                  <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:5 }}>
                    <p style={{ fontSize:12, fontWeight:600, color:'#555', margin:0 }}>최종 판매가</p>
                    <label style={{ display:'flex', alignItems:'center', gap:5, cursor:'pointer', fontSize:11, color:'#888' }}>
                      <input type="checkbox" checked={autoRound} onChange={e => {
                        setAutoRound(e.target.checked);
                        if (e.target.checked && sellPrice > 0) setSellPrice(smartRound(sellPrice));
                      }} style={{ accentColor:'#F63B28', cursor:'pointer' }} />
                      자동 단수조정
                    </label>
                  </div>
                  <input type="number" value={sellPrice} onChange={e => setSellPrice(Number(e.target.value))}
                    style={{ width:'100%', padding:'9px 10px', fontSize:16, fontWeight:700, background:'#FFF5F8', border:'1.5px solid #FF6B8A', borderRadius:10, color:'#F63B28', outline:'none' }} />
                  {supPrice > 0 && sBreakeven > 0 && sellPrice < sBreakeven && (
                    <p style={{ fontSize:12, color:'#b91c1c', marginTop:4 }}>
                      손익분기({sBreakeven.toLocaleString()}원) 미만입니다. 손해 확정!
                    </p>
                  )}
                </div>

                {/* Result */}
                {/* D-grade reason row for single crawl */}
                {(() => {
                  if (!supPrice || !sellPrice) return null;
                  const rs = (() => { try { return calcSourcingScore({ supplierPrice: supPrice, salePrice: sellPrice, shipping: sourcingShipping(shipFee), naverFeeRate, inventory: sResult?.inventory, canMerge: sResult?.canMerge ?? undefined, sellerRank: sResult?.sellerRank, shipFee, optionCount: sResult?.options?.length }); } catch { return null; } })();
                  if (!rs || rs.grade !== 'D' || !rs.warnings?.length) return null;
                  return (
                    <div style={{ display:'flex', flexWrap:'wrap', gap:5, marginBottom:10, padding:'8px 10px', background:'#FFF0EF', border:'1px solid #fca5a5', borderRadius:10 }}>
                      <span style={{ fontSize:11, color:'#888', alignSelf:'center', marginRight:2 }}>D등급 이유:</span>
                      {rs.warnings.slice(0,2).map((w: string, i: number) => (
                        <span key={i} style={{ fontSize:11, fontWeight:600, padding:'2px 8px', background:'#fff', border:'1px solid #fca5a5', borderRadius:99, color:'#b91c1c' }}>
                          {w.length > 28 ? w.slice(0,28)+'…' : w}
                        </span>
                      ))}
                    </div>
                  );
                })()}
                {/* Sourcing score detail panel */}
                {(() => {
                  if (!supPrice || !sellPrice) return null;
                  try {
                    const sc = calcSourcingScore({ supplierPrice: supPrice, salePrice: sellPrice, shipping: sourcingShipping(shipFee), naverFeeRate, inventory: sResult?.inventory, canMerge: sResult?.canMerge ?? undefined, sellerRank: sResult?.sellerRank, shipFee, optionCount: sResult?.options?.length });
                    const gc: Record<string, { bg:string; text:string; border:string }> = { S:{bg:'#F3F0FE',text:'#6D28D9',border:'#C4B5FD'}, A:{bg:'#F0FDF4',text:'#15803d',border:'#86efac'}, B:{bg:'#EFF6FF',text:'#1d4ed8',border:'#93c5fd'}, C:{bg:'#FEFCE8',text:'#a16207',border:'#fde047'}, D:{bg:'#FFF0EF',text:'#b91c1c',border:'#fca5a5'} };
                    const g = gc[sc.grade];
                    const bar = (val: number, label: string) => (
                      <div key={label} style={{ display:'flex', alignItems:'center', gap:6, fontSize:11 }}>
                        <span style={{ width:50, color:'#888', textAlign:'right', flexShrink:0 }}>{label}</span>
                        <div style={{ flex:1, height:6, background:'#F5F5F5', borderRadius:99, overflow:'hidden' }}>
                          <div style={{ width:`${val}%`, height:'100%', background: val>=70?'#22c55e':val>=40?'#3b82f6':'#ef4444', borderRadius:99, transition:'width 0.3s' }} />
                        </div>
                        <span style={{ width:24, color:'#888', textAlign:'right', flexShrink:0 }}>{val}</span>
                      </div>
                    );
                    const bs = (type: 'good'|'warn'|'danger') => ({ good:{bg:'#f0fdf4',color:'#15803d',border:'#86efac'}, warn:{bg:'#fffbeb',color:'#92400e',border:'#fde68a'}, danger:{bg:'#fef2f2',color:'#b91c1c',border:'#fecaca'} }[type]);
                    return (
                      <div style={{ background:g.bg, border:`1px solid ${g.border}`, borderRadius:12, padding:'12px 14px', marginBottom:10 }}>
                        <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:10 }}>
                          <div style={{ width:38, height:38, borderRadius:'50%', background:'#fff', border:`2px solid ${g.border}`, display:'flex', alignItems:'center', justifyContent:'center', fontWeight:900, fontSize:16, color:g.text }}>{sc.grade}</div>
                          <div style={{ flex:1 }}>
                            <p style={{ fontSize:14, fontWeight:900, color:g.text, margin:'0 0 2px' }}>{sc.total}점 <span style={{ fontSize:11, fontWeight:500 }}>{sc.recommendation}</span></p>
                            <p style={{ fontSize:11, color:'#888', margin:0, fontStyle:'italic' }}>{sc.kkottiDialogue}</p>
                          </div>
                        </div>
                        <div style={{ display:'flex', flexDirection:'column', gap:4, marginBottom:8 }}>
                          {bar(sc.marginScore, '마진')}
                          {bar(sc.sourcingScore, '소싱')}
                          {bar(sc.competitivenessScore, '경쟁력')}
                        </div>
                        {sc.badges.length > 0 && (
                          <div style={{ display:'flex', flexWrap:'wrap', gap:4, marginBottom:6 }}>
                            {sc.badges.map((b, i) => { const s = bs(b.type); return (
                              <span key={i} style={{ fontSize:10, fontWeight:600, padding:'2px 7px', borderRadius:99, background:s.bg, color:s.color, border:`1px solid ${s.border}` }}>{b.label}</span>
                            ); })}
                          </div>
                        )}
                        {sc.kkottiTip && <p style={{ fontSize:11, color:'#888', margin:0, paddingTop:4, borderTop:'1px solid rgba(0,0,0,0.06)' }}>{sc.kkottiTip}</p>}
                      </div>
                    );
                  } catch { return null; }
                })()}
                <div style={{ background:'#FFF0F5', borderRadius:12, padding:'12px 14px', display:'grid', gridTemplateColumns:'repeat(4,minmax(0,1fr))', gap:6, textAlign:'center', marginBottom:14 }}>
                  {[
                    { label:'손익분기', value: sBreakeven > 0 ? `${sBreakeven.toLocaleString()}원` : '—', color:'#555' },
                    { label:`수수료${formatFeeRate(naverFeeRate)}`, value:`${sCommission.toLocaleString()}원`, color:'#c2410c' },
                    { label:'순이익', value: hasCost(supPrice) ? `${(sellPrice - supPrice - sShipNet - sCommission).toLocaleString()}원` : costUnknown.label, color: !hasCost(supPrice) ? '#b45309' : (sellPrice-supPrice-sShipNet-sCommission)>=0?'#15803d':'#b91c1c' },
                    { label:'순마진율', value: hasCost(supPrice) ? `${sNetMargin.toFixed(1)}%` : costUnknown.label, color: !hasCost(supPrice) ? '#b45309' : sNetMargin>=20?'#15803d':sNetMargin>=10?'#c2410c':'#b91c1c' },
                  ].map(({ label, value, color }) => (
                    <div key={label}><p style={{ fontSize:10, color:'#888', margin:'0 0 3px' }}>{label}</p><p style={{ fontSize:14, fontWeight:900, color, margin:0 }}>{value}</p></div>
                  ))}
                </div>
                <Divider />
                <div style={{ display:'flex', gap:10 }}>
                  <button onClick={handleGoToRegister} disabled={sSaving||supPrice===0||sellPrice===0}
                    style={{ flex:2, display:'flex', alignItems:'center', justifyContent:'center', gap:8, padding:'12px 18px', background: sSaving||supPrice===0||sellPrice===0?'#F8DCE5':'#F63B28', color: sSaving||supPrice===0||sellPrice===0?'#B0A0A8':'#fff', fontSize:14, fontWeight:900, borderRadius:12, border:'none', cursor: sSaving||supPrice===0||sellPrice===0?'not-allowed':'pointer' }}>
                    {sSaving?<><RefreshCw size={14} className="animate-spin"/>처리 중...</>:<><ArrowRight size={14}/>상품 등록으로 이동</>}
                  </button>
                  <button onClick={handleSaveOnly} disabled={sSaving||supPrice===0||sellPrice===0}
                    style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center', gap:8, padding:'12px 14px', background:'#fff', color:'#555', fontSize:13, fontWeight:600, borderRadius:12, border:'1.5px solid #F8DCE5', cursor: sSaving||supPrice===0||sellPrice===0?'not-allowed':'pointer' }}>
                    <Package size={13}/>꽃수레에 담기
                  </button>
                </div>
              </div>
            )}

            {/* 빈 상태 */}
            {!sResult && !sLoading && (
              <div style={{ textAlign:'center', padding:'48px 20px', background:'#fff', borderRadius:18, border:'1.5px solid #F8DCE5' }}>
                <div style={{ width:56, height:56, background:'#FFF0F5', borderRadius:16, display:'flex', alignItems:'center', justifyContent:'center', margin:'0 auto 12px' }}>
                  <Search size={24} color="#FFB3CE" strokeWidth={2} />
                </div>
                <p style={{ fontSize:15, fontWeight:900, color:'#1A1A1A', marginBottom:4 }}>도매매 상품 URL을 입력하세요</p>
                <p style={{ fontSize:13, color:'#AAA', margin:0 }}>URL 붙여넣기 → 크롤링 → 상품 등록 자동 연결</p>
              </div>
            )}
          </div>
        )}

        {/* ════ 대량 탭 ════ */}
        {tab === 'bulk' && (
          <div style={{ display:'flex', flexDirection:'column', gap:16 }}>

            {/* Margin preset buttons — replaces slider */}
            <div style={{ background:'#fff', border:'1.5px solid #F8DCE5', borderRadius:16, padding:'14px 18px' }}>
              <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:10 }}>
                <p style={{ fontSize:12, fontWeight:700, color:'#555', margin:0 }}>예상 마진율</p>
                <div style={{ display:'flex', gap:6, flex:1 }}>
                  {[10, 20, 30, 40].map(pct => (
                    <button key={pct} onClick={() => setBMarginRate(pct)}
                      style={{ flex:1, padding:'7px 0', borderRadius:8, fontSize:12, fontWeight:700, border: bMarginRate === pct ? '2px solid #F63B28' : '1.5px solid #F8DCE5', background: bMarginRate === pct ? '#FFF0EF' : '#fff', color: bMarginRate === pct ? '#F63B28' : '#888', cursor:'pointer' }}>
                      +{pct}%
                    </button>
                  ))}
                  <div style={{ display:'flex', alignItems:'center', gap:4, flex:1.2 }}>
                    <input type="number" min={1} max={200} value={bMarginRate}
                      onChange={e => setBMarginRate(Math.max(1, Number(e.target.value)))}
                      style={{ width:'100%', padding:'7px 8px', borderRadius:8, fontSize:12, fontWeight:700, color:'#F63B28', background:'#FFF5F8', border:'1.5px solid #F8DCE5', outline:'none', textAlign:'center' }}
                    />
                    <span style={{ fontSize:11, color:'#888', whiteSpace:'nowrap' }}>%</span>
                  </div>
                </div>
              </div>
              <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
                <p style={{ fontSize:11, color:'#aaa', margin:0 }}>
                  도매가 10,000원 → 판매가 <strong style={{ color:'#F63B28' }}>{bulkSalePrice(10000).toLocaleString()}원</strong>
                </p>
                <label style={{ display:'flex', alignItems:'center', gap:5, fontSize:11, color:'#888', cursor:'pointer', whiteSpace:'nowrap' }}>
                  <input type="checkbox" checked={bAutoRound} onChange={e => setBAutoRound(e.target.checked)}
                    style={{ width:13, height:13, accentColor:'#F63B28' }} />
                  자동 단수조정
                </label>
              </div>
            </div>

            {/* 에러 배너 */}
            {bError && (
              <div style={{ padding:'10px 14px', background:'#FFF0EF', border:'1.5px solid #fca5a5', borderRadius:12, fontSize:13, color:'#b91c1c', display:'flex', alignItems:'center', gap:8 }}>
                <AlertCircle size={14}/>{bError}
                <button onClick={() => setBError('')} aria-label="오류 메시지 닫기" title="닫기" style={{ marginLeft:'auto', background:'none', border:'none', cursor:'pointer', color:'#b91c1c' }}><X size={13}/></button>
              </div>
            )}

            {/* 액션 결과 배너 */}
            {bActionResult && (
              <div style={{ padding:'10px 14px', background: bActionResult.ok?'#F0FDF4':'#FFF0EF', border:`1.5px solid ${bActionResult.ok?'#86efac':'#fca5a5'}`, borderRadius:12, fontSize:13, color: bActionResult.ok?'#15803d':'#b91c1c', display:'flex', alignItems:'center', gap:8 }}>
                {bActionResult.ok?<CheckCircle size={14}/>:<AlertCircle size={14}/>}
                {bActionResult.message}
                <button onClick={() => setBActionResult(null)} aria-label="결과 메시지 닫기" title="닫기" style={{ marginLeft:'auto', background:'none', border:'none', cursor:'pointer' }}><X size={13}/></button>
              </div>
            )}

            {/* Step 1: URL 입력 */}
            {bStep === 'input' && (
              <div style={{ background:'#fff', border:'1.5px solid #F8DCE5', borderRadius:18, padding:'22px' }}>
                <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:12 }}>
                  <span style={{ width:22, height:22, background:'#F63B28', borderRadius:'50%', display:'inline-flex', alignItems:'center', justifyContent:'center', fontSize:11, fontWeight:900, color:'#fff', flexShrink:0 }}>1</span>
                  <span style={{ fontSize:14, fontWeight:700, color:'#1A1A1A' }}>URL 입력</span>
                  <span style={{ fontSize:12, color:'#888' }}>— 줄바꿈 구분, 최대 50개</span>
                </div>
                <textarea value={bUrlText} onChange={e => setBUrlText(e.target.value)}
                  placeholder={'https://domeme.domeggook.com/s/12345678\n87654321\nWFOGZEH (오너클랜 상품코드)'}
                  style={{ width:'100%', height:180, padding:'12px 14px', fontSize:13, lineHeight:1.7, background:'#FFF5F8', border:'1.5px solid #F8DCE5', borderRadius:12, color:'#1A1A1A', resize:'vertical', outline:'none', fontFamily:'monospace', boxSizing:'border-box' }}
                  onFocus={e => { e.currentTarget.style.borderColor='#FF6B8A'; }}
                  onBlur={e => { e.currentTarget.style.borderColor='#F8DCE5'; }}
                />
                <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginTop:8 }}>
                  <span style={{ fontSize:12, color: validBulkUrls.length>0?'#15803d':'#888' }}>
                    {validBulkUrls.length > 0 ? `${validBulkUrls.length}개 URL 감지됨` : '도매매 URL·상품번호 또는 오너클랜 상품코드를 붙여넣으세요'}
                  </span>
                  {validBulkUrls.length > 50 && <span style={{ fontSize:12, color:'#c2410c', fontWeight:600 }}>초과분 무시됨</span>}
                </div>
                <button onClick={handleBulkCrawl} disabled={validBulkUrls.length===0}
                  style={{ marginTop:14, width:'100%', display:'flex', alignItems:'center', justifyContent:'center', gap:8, padding:'13px 20px', background: validBulkUrls.length===0?'#F8DCE5':'#F63B28', color: validBulkUrls.length===0?'#B0A0A8':'#fff', fontSize:14, fontWeight:900, borderRadius:14, border:'none', cursor: validBulkUrls.length===0?'not-allowed':'pointer' }}>
                  <Layers size={16}/>
                  {validBulkUrls.length > 0 ? `${Math.min(validBulkUrls.length,50)}개 크롤링 시작` : 'URL을 입력해주세요'}
                </button>
              </div>
            )}

            {/* Step 2: 실시간 진행 */}
            {bStep === 'running' && (
              <div style={{ background:'#fff', border:'1.5px solid #F8DCE5', borderRadius:18, padding:'32px 22px', textAlign:'center' }}>
                <div style={{ width:56, height:56, background:'#FFF0EF', borderRadius:16, display:'flex', alignItems:'center', justifyContent:'center', margin:'0 auto 16px' }}>
                  <RefreshCw size={28} color="#F63B28" className="animate-spin" />
                </div>
                <p style={{ fontSize:17, fontWeight:900, color:'#1A1A1A', margin:'0 0 4px' }}>크롤링 중...</p>
                <p style={{ fontSize:12, color:'#888', margin:'0 0 20px' }}>5개씩 처리 중입니다</p>
                <div style={{ maxWidth:440, margin:'0 auto' }}>
                  <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, color:'#888', marginBottom:5 }}>
                    <span>{bProgress.done} / {bProgress.total}</span>
                    <span>{bProgress.total > 0 ? Math.round((bProgress.done/bProgress.total)*100) : 0}%</span>
                  </div>
                  <div style={{ height:10, background:'#F8DCE5', borderRadius:99, overflow:'hidden' }}>
                    <div style={{ height:'100%', width:`${bProgress.total>0?(bProgress.done/bProgress.total)*100:0}%`, background:'#F63B28', borderRadius:99, transition:'width 0.4s ease' }} />
                  </div>
                  {/* 실시간 결과 피드 */}
                  <div style={{ marginTop:14, textAlign:'left', maxHeight:200, overflowY:'auto' }}>
                    {bRows.map((r,i) => (
                      <div key={r.id} style={{ display:'flex', alignItems:'center', gap:8, padding:'4px 0', borderBottom:'1px solid #F8DCE5', fontSize:12 }}>
                        <StatusBadge status={r.status} />
                        <span style={{ color:'#555', flex:1, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                          {r.name || r.url}
                        </span>
                        {r.status === 'success' && r.supplierPrice ? (
                          <span style={{ color:'#F63B28', fontWeight:700, flexShrink:0 }}>{r.supplierPrice.toLocaleString()}원</span>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Step 3: 결과 — 카드형 레이아웃 */}
            {bStep === 'results' && (
              <>
                {/* 요약 + 단일 액션 바 */}
                <div style={{ background:'#fff', border:'1.5px solid #F8DCE5', borderRadius:16, padding:'14px 18px' }}>
                  <div style={{ display:'flex', alignItems:'center', gap:12, flexWrap:'wrap' }}>
                    {/* 통계 */}
                    {[
                      { label:'전체', value:bRows.length, color:'#555' },
                      { label:'성공', value:bRows.filter(r=>r.status==='success').length, color:'#15803d' },
                      { label:'실패', value:bRows.filter(r=>r.status==='error').length, color:'#b91c1c' },
                    ].map(({label,value,color}) => (
                      <div key={label} style={{ display:'flex', alignItems:'baseline', gap:4 }}>
                        <span style={{ fontSize:11, color:'#aaa' }}>{label}</span>
                        <span style={{ fontSize:20, fontWeight:900, color }}>{value}</span>
                      </div>
                    ))}
                    <div style={{ width:1, height:28, background:'#F8DCE5', margin:'0 4px' }}/>
                    {/* 전체선택 */}
                    <label style={{ display:'flex', alignItems:'center', gap:6, cursor:'pointer', fontSize:12, color:'#555' }}>
                      <input type="checkbox"
                        checked={selectedIds.size===bRows.filter(r=>r.status==='success'&&!r.excluded).length&&selectedIds.size>0}
                        onChange={toggleBAll}
                        style={{ width:14, height:14, accentColor:'#F63B28', cursor:'pointer' }} />
                      <span>전체 선택</span>
                      {selectedIds.size > 0 && <span style={{ color:'#F63B28', fontWeight:700 }}>({selectedIds.size}개)</span>}
                    </label>
                    <div style={{ flex:1 }}/>
                    {/* 꿀통순 정렬 */}
                    <button onClick={() => {
                      const feeR = getFeeRateByGrade(sellerGrade); const shipN = sellerShippingCost(sourcingShipping(undefined), getOrderMgmtFeeRateByGrade(sellerGrade)).net; const calcM = (sup:number) => { const s=bulkSalePrice(sup); return s>0?((s-sup-shipN-s*feeR)/s):-1; };
                      setBRows(prev => [...prev].sort((a,b) => calcM(b.editedPrice??b.supplierPrice??0) - calcM(a.editedPrice??a.supplierPrice??0)));
                    }} style={{ display:'flex', alignItems:'center', gap:5, padding:'7px 12px', background:'#FFF5F8', border:'1.5px solid #FFB3CE', borderRadius:10, fontSize:12, fontWeight:700, color:'#F63B28', cursor:'pointer', whiteSpace:'nowrap' }}>
                      <TrendingUp size={12}/> 꿀통순 정렬
                    </button>
                    {/* 새 크롤링 */}
                    <button onClick={() => { setBStep('input'); setBRows([]); setBActionResult(null); setSelectedIds(new Set()); }}
                      style={{ display:'flex', alignItems:'center', gap:5, padding:'7px 12px', background:'#fff', color:'#888', border:'1.5px solid #F8DCE5', borderRadius:10, fontSize:12, cursor:'pointer', whiteSpace:'nowrap' }}>
                      <RefreshCw size={12}/> 새 크롤링
                    </button>
                  </div>
                </div>

                {/* 카드형 상품 목록 */}
                <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
                  {bRows.map(r => {
                    const isSelected = selectedIds.has(r.id);
                    const saleP = bulkSalePrice(r.editedPrice??r.supplierPrice??0);
                    const inv = Number(r.inventory ?? 0);
                    // Net profit estimate (before Naver fee, rough: saleP - cost - shipFee)
                    const supCost = r.editedPrice ?? r.supplierPrice ?? 0;
                    const netProfit = saleP - supCost - crawlShipNet(r.shipFee);
                    const isLoss = netProfit < 0 && supCost > 0;
                    // Honey score warnings for D-grade reason display
                    const hScore = supCost > 0 && saleP > 0
                      ? (() => { try { return (window as any).__calcHoneyForBulk?.(supCost, saleP, r.inventory, r.canMerge, r.sellerRank as number|undefined, r.shipFee); } catch { return null; } })()
                      : null;

                    if (r.status === 'error') return (
                      <div key={r.id} style={{ background:'#FFF8F8', border:'1.5px solid #fecaca', borderRadius:14, padding:'12px 16px', display:'flex', alignItems:'center', gap:10, opacity:0.7 }}>
                        <AlertCircle size={14} color="#b91c1c" style={{ flexShrink:0 }}/>
                        <span title={r.errorDetail || undefined} style={{ fontSize:12, color:'#b91c1c', flex:1, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{r.error || r.url}</span>
                        <span style={{ fontSize:10, color:'#ccc', flexShrink:0 }}>{r.url.slice(-20)}</span>
                      </div>
                    );

                    return (
                      <div key={r.id} style={{
                        background: r.excluded ? '#F9F9F9' : isLoss ? '#FFF8F8' : isSelected ? '#FFFBFC' : '#fff',
                        border: isLoss ? '1.5px solid #fca5a5' : isSelected ? '1.5px solid #FFB3CE' : '1.5px solid #F8DCE5',
                        borderRadius:14, padding:'14px 16px',
                        opacity: r.excluded ? 0.5 : 1,
                        transition:'border-color 0.12s',
                      }}>
                        {/* Row 1: 체크 + 이미지 + 상품명 + 등록/제외 액션 */}
                        <div style={{ display:'flex', alignItems:'flex-start', gap:12 }}>
                          {/* Checkbox */}
                          <input type="checkbox" checked={isSelected} disabled={r.excluded}
                            onChange={() => toggleBSelect(r.id)}
                            style={{ width:15, height:15, accentColor:'#F63B28', cursor:'pointer', marginTop:2, flexShrink:0 }} />
                          {/* Thumbnail */}
                          <div style={{ width:56, height:56, borderRadius:10, overflow:'hidden', border:'1px solid #F8DCE5', background:'#F5F5F5', flexShrink:0 }}>
                            {r.images?.[0]
                              ? <img src={r.images[0]} alt="" style={{ width:'100%', height:'100%', objectFit:'cover' }}/>
                              : <div style={{ width:'100%', height:'100%', display:'flex', alignItems:'center', justifyContent:'center' }}><Layers size={18} color="#ddd"/></div>}
                          </div>
                          {/* Name + meta */}
                          <div style={{ flex:1, minWidth:0 }}>
                            {/* Editable name */}
                            <input type="text" value={r.editedName??r.name??''}
                              onChange={e => updateBRow(r.id,'editedName',e.target.value)}
                              style={{ width:'100%', fontSize:13, fontWeight:700, color:'#1A1A1A', border:'1px solid transparent', borderRadius:6, padding:'2px 4px', background:'transparent', outline:'none', marginBottom:4 }}
                              onFocus={e => { e.currentTarget.style.border='1px solid #FFB3CE'; e.currentTarget.style.background='#fff'; }}
                              onBlur={e => { e.currentTarget.style.border='1px solid transparent'; e.currentTarget.style.background='transparent'; }}
                            />
                            {/* Tags row: category + country */}
                            <div style={{ display:'flex', flexWrap:'wrap', gap:4 }}>
                              {r.categoryName && (
                                <span style={{ fontSize:10, padding:'1px 7px', background:'#F8F5FF', border:'1px solid #DDD6FE', borderRadius:99, color:'#7C3AED' }}>{r.categoryName}</span>
                              )}
                              {r.canMerge !== undefined && (
                                <span style={{ fontSize:10, padding:'1px 7px', background: r.canMerge?'#F0FDF4':'#FFF5F8', border:`1px solid ${r.canMerge?'#86efac':'#F8DCE5'}`, borderRadius:99, color: r.canMerge?'#15803d':'#888' }}>
                                  {r.canMerge ? '묶음배송 O' : '묶음배송 X'}
                                </span>
                              )}
                              <span style={{ fontSize:10, color:'#ccc', padding:'1px 0' }}>{r.url.slice(r.url.lastIndexOf('/')+1)}</span>
                            </div>
                            {/* Loss warning tag */}
                            {isLoss && (
                              <div style={{ display:'flex', alignItems:'center', gap:5, marginTop:5, padding:'3px 8px', background:'#fef2f2', border:'1px solid #fecaca', borderRadius:7, fontSize:11, fontWeight:700, color:'#b91c1c' }}>
                                <AlertCircle size={11}/> 손해 상품 — 판매가를 올리거나 제외하세요
                              </div>
                            )}
                          </div>
                          {/* Action buttons */}
                          {!r.excluded && (
                            <div style={{ display:'flex', gap:6, flexShrink:0 }}>
                              <button onClick={() => handleBulkToRegister(r)} title="상품등록으로 이동"
                                style={{ display:'flex', alignItems:'center', gap:5, padding:'6px 12px', background:'#FFF0EF', border:'1px solid #fca5a5', borderRadius:8, fontSize:11, fontWeight:700, color:'#F63B28', cursor:'pointer', whiteSpace:'nowrap' }}>
                                <ArrowRight size={11}/> 등록
                              </button>
                              <button onClick={() => excludeRow(r.id)} title="목록에서 제외" aria-label="목록에서 제외"
                                style={{ width:30, height:30, background:'#F5F5F5', border:'1px solid #e5e5e5', borderRadius:8, display:'flex', alignItems:'center', justifyContent:'center', cursor:'pointer' }}>
                                <X size={12} color="#aaa"/>
                              </button>
                            </div>
                          )}
                          {r.excluded && (
                            <button onClick={() => setBRows(prev => prev.map(row => row.id===r.id?{...row,excluded:false}:row))}
                              style={{ padding:'5px 10px', background:'#fff', border:'1px solid #F8DCE5', borderRadius:8, fontSize:11, cursor:'pointer', color:'#888', whiteSpace:'nowrap', flexShrink:0 }}>
                              복원
                            </button>
                          )}
                        </div>

                        {/* Row 2: 가격 / 공급사 / 꿀통지수 */}
                        <div style={{ display:'flex', alignItems:'center', gap:0, marginTop:12, paddingTop:10, borderTop:'1px solid #F8DCE5' }}>
                          {/* 가격 패널 */}
                          <div style={{ flex:1, display:'flex', gap:16, alignItems:'center' }}>
                            <div>
                              <p style={{ fontSize:10, color:'#aaa', margin:'0 0 2px' }}>도매가</p>
                              <input type="number" value={r.editedPrice??r.supplierPrice??0}
                                onChange={e => updateBRow(r.id,'editedPrice',Number(e.target.value))}
                                style={{ width:90, fontSize:14, fontWeight:900, color:'#F63B28', border:'none', borderBottom:'1.5px solid #FFB3CE', padding:'0 2px', background:'transparent', outline:'none' }}
                              />
                            </div>
                            <div style={{ color:'#ddd', fontSize:16, fontWeight:300 }}>/</div>
                            <div>
                              <p style={{ fontSize:10, color:'#aaa', margin:'0 0 2px' }}>예상 판매가 (+{bMarginRate}%)</p>
                              <p style={{ fontSize:14, fontWeight:900, color:'#15803d', margin:0 }}>{saleP.toLocaleString()}원</p>
                            </div>
                            <div style={{ color:'#ddd', fontSize:16, fontWeight:300 }}>/</div>
                            <div>
                              <p style={{ fontSize:10, color:'#aaa', margin:'0 0 2px' }}>예상 수익</p>
                              <p style={{ fontSize:13, fontWeight:700, color: !hasCost(supCost) ? '#b45309' : (saleP-supCost-crawlShipNet(r.shipFee))>0?'#15803d':'#b91c1c', margin:0 }}>
                                {hasCost(supCost) ? `${(saleP - supCost - crawlShipNet(r.shipFee)).toLocaleString()}원` : costUnknown.label}
                              </p>
                            </div>
                          </div>

                          {/* 공급사 패널 */}
                          <div style={{ flexShrink:0, display:'flex', flexDirection:'column', alignItems:'flex-end', gap:4, paddingRight:16, marginRight:16, borderRight:'1px solid #F8DCE5' }}>
                            {r.sellerNick
                              ? <span style={{ fontSize:11, fontWeight:700, color:'#0369A1', background:'#EFF8FF', border:'1px solid #BAE6FD', borderRadius:8, padding:'3px 10px', maxWidth:130, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{r.sellerNick}</span>
                              : <span style={{ fontSize:11, color:'#ccc', fontStyle:'italic' }}>공급사 정보 없음</span>
                            }
                            <div style={{ display:'flex', gap:4 }}>
                              {r.inventory !== undefined && (
                                <span style={{ fontSize:10, padding:'2px 7px', background: inv<10?'#fef2f2':inv<30?'#fffbeb':'#f0fdf4', border:`1px solid ${inv<10?'#fecaca':inv<30?'#fde68a':'#86efac'}`, borderRadius:99, color: inv<10?'#b91c1c':inv<30?'#92400e':'#15803d', fontWeight:600 }}>
                                  재고 {inv.toLocaleString()}개
                                </span>
                              )}
                              {r.shipFee === 0 && (
                                <span style={{ fontSize:10, padding:'2px 7px', background:'#f0fdf4', border:'1px solid #86efac', borderRadius:99, color:'#15803d', fontWeight:600 }}>무료공급</span>
                              )}
                            </div>
                          </div>

                          {/* 꿀통지수 패널 */}
                          <div style={{ flexShrink:0, width:72, display:'flex', flexDirection:'column', alignItems:'center' }}>
                            <HoneyBadge
                              supplierPrice={r.editedPrice??r.supplierPrice??0}
                              salePrice={saleP}
                              inventory={r.inventory}
                              canMerge={r.canMerge}
                              sellerRank={r.sellerRank as number | undefined}
                              shipFee={r.shipFee}
                              optionCount={r.options?.length}
                            />
                          </div>
                        </div>
                        {/* D-grade reason row — show top 2 warnings */}
                        {(() => {
                          if (!supCost || !saleP) return null;
                          const rs = (() => { try { return calcSourcingScore({ supplierPrice: supCost, salePrice: saleP, shipping: sourcingShipping(r.shipFee), inventory: r.inventory, canMerge: r.canMerge, sellerRank: r.sellerRank as number|undefined, shipFee: r.shipFee, optionCount: r.options?.length }); } catch { return null; } })();
                          if (!rs || rs.grade !== 'D' || !rs.warnings?.length) return null;
                          return (
                            <div style={{ display:'flex', flexWrap:'wrap', gap:4, marginTop:8, paddingTop:8, borderTop:'1px solid #F8DCE5' }}>
                              <span style={{ fontSize:10, color:'#888', marginRight:2, alignSelf:'center' }}>D등급 이유:</span>
                              {rs.warnings.slice(0,2).map((w: string, i: number) => (
                                <span key={i} style={{ fontSize:10, fontWeight:600, padding:'2px 8px', background:'#FFF0EF', border:'1px solid #fca5a5', borderRadius:99, color:'#b91c1c' }}>
                                  {w.length > 30 ? w.slice(0,30) + '…' : w}
                                </span>
                              ))}
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>

                {/* 하단 단일 CTA — 꽃수레에 담기 1개만 */}
                {/* Loss items warning summary */}
                {(() => {
                  const lossItems = bRows.filter(r => selectedIds.has(r.id) && r.status === 'success' && !r.excluded).filter(r => {
                    const sp = bulkSalePrice(r.editedPrice??r.supplierPrice??0);
                    return (sp - (r.editedPrice??r.supplierPrice??0) - (r.shipFee??3000)) < 0;
                  });
                  if (lossItems.length === 0) return null;
                  return (
                    <div style={{ display:'flex', alignItems:'center', gap:8, padding:'10px 14px', background:'#fef2f2', border:'1.5px solid #fca5a5', borderRadius:12, fontSize:12, color:'#b91c1c', fontWeight:600 }}>
                      <AlertCircle size={14}/>
                      선택된 {selectedIds.size}개 중 <strong>{lossItems.length}개</strong>가 손해 상품입니다. 제외하거나 판매가를 올리세요.
                    </div>
                  );
                })()}
                <div style={{ display:'flex', gap:10 }}>
                  <button onClick={() => {
                    const lossCount = bRows.filter(r => selectedIds.has(r.id) && r.status === 'success' && !r.excluded).filter(r => {
                      const sp = bulkSalePrice(r.editedPrice??r.supplierPrice??0);
                      return (sp - (r.editedPrice??r.supplierPrice??0) - (r.shipFee??3000)) < 0;
                    }).length;
                    if (lossCount > 0 && !window.confirm(`${lossCount}개 손해 상품이 포함되어 있습니다.\n꽃수레에 담으시겠습니까?`)) return;
                    handleBulkExcel();
                  }} disabled={selectedIds.size===0||excelLoading}
                    style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center', gap:8, padding:'14px 20px', background: selectedIds.size===0?'#F8DCE5':'#F63B28', color: selectedIds.size===0?'#B0A0A8':'#fff', fontSize:15, fontWeight:900, borderRadius:14, border:'none', cursor: selectedIds.size===0?'not-allowed':'pointer', boxShadow: selectedIds.size>0?'0 2px 8px rgba(230,35,16,0.25)':'none' }}>
                    {excelLoading
                      ? <><RefreshCw size={15} className="animate-spin"/> 꽃수레에 담는 중...</>
                      : <><Package size={15}/> 선택한 {selectedIds.size}개 꽃수레에 담기</>}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* ╔════ 이력 탭 ════╗ */}
        {/* ════ 꿀통 꽃수레 탭 ════ */}
        {tab === 'history' && (
          <div style={{ display:'flex', flexDirection:'column', gap:16 }}>

            {/* Header + controls */}
            <div style={{ background:'#fff', border:'1.5px solid #F8DCE5', borderRadius:16, padding:'14px 18px' }}>
              <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
                {/* D1 Row 1: title + status filter badges (edge-aligned) */}
                <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
                <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                  <div style={{ width:3, height:16, background:'#F63B28', borderRadius:99 }} />
                  <span style={{ fontSize:13, fontWeight:900, color:'#F63B28' }}>꿀통 꽃수레</span>
                  <span style={{ fontSize:11, color:'#aaa' }}>지금 꽃수레에 담긴 예쁜 상품 {logs.length}개</span>
                </div>
                {/* Status filter — CRAWL-GRID-v2: live count badge per tab (folds
                    in the removed stats box). Counts derive from `logs` so they
                    reflect the full shelf, not the search-filtered subset. */}
                <div style={{ display:'flex', gap:4, flexWrap:'wrap' }}>
                  {(() => {
                    // I-1 (#233): filter axis split — this row is progress-stage
                    // ONLY. 단건/대량 (capture method) is a different axis and was
                    // demoted to a per-row badge (see 상품정보 col pills below).
                    const counts: Record<string, number> = {
                      all: logs.length,
                      SOURCED: logs.filter(l => l.sourcing_status === 'SOURCED').length,
                      PENDING: logs.filter(l => l.sourcing_status === 'PENDING').length,
                      REGISTERED: logs.filter(l => l.sourcing_status === 'REGISTERED').length,
                      HOLD: logs.filter(l => l.sourcing_status === 'HOLD').length,
                    };
                    // I-2 (#262/#267): label world-view unification — persona wording
                    // instead of raw dev status names, and "등록" ambiguity (app vs
                    // store) resolved by naming the app-side destination explicitly.
                    return ([
                      ['all','전체'],
                      ['SOURCED','꽃 골랐어요'],
                      ['PENDING','정원 창고로 보낼 준비'],
                      ['REGISTERED','정원 창고에 있어요'],
                      ['HOLD','다음에 볼 꽃'],
                    ] as [string,string][]).map(([k,l]) => {
                      const active = histFilter === k;
                      const cnt = counts[k] ?? 0;
                      return (
                        <button key={k}
                          onClick={() => { setHistFilter(k as typeof histFilter); loadShelf(k as typeof histFilter, histSellerFilter); }}
                          style={{ display:'flex', alignItems:'center', gap:5, padding:'4px 10px', borderRadius:99, fontSize:11, fontWeight:600,
                            border: active ? '1.5px solid #F63B28' : '1.5px solid var(--border-neutral)',
                            background: active ? '#FFF0EF' : '#fff',
                            color: active ? '#F63B28' : '#888', cursor:'pointer' }}>
                          {l}
                          <span style={{ fontSize:10, fontWeight:800, lineHeight:1, padding:'2px 6px', borderRadius:99,
                            fontVariantNumeric:'tabular-nums',
                            background: active ? '#F63B28' : '#F1EEE7',
                            color: active ? '#fff' : '#999' }}>
                            {cnt}
                          </span>
                        </button>
                      );
                    });
                  })()}
                </div>
                </div>
                {/* D1 Row 2: 공급사 + 상품명 검색 + 초기화 — one clean row,
                    edge-aligned with Row 1 (same gutters). Search grows so 초기화
                    sits at the right edge. */}
                <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                  {/* Seller filter */}
                  {Object.keys(sellerGroups).length > 0 && (
                    <select value={histSellerFilter}
                      onChange={e => { setHistSellerFilter(e.target.value); loadShelf(histFilter, e.target.value); }}
                      style={{ padding:'6px 12px', fontSize:12, borderRadius:8, border:'1.5px solid #F8DCE5', background:'#FFF5F8', color:'#555', outline:'none', cursor:'pointer', flexShrink:0 }}>
                      <option value="all">공급사 전체</option>
                      {Object.entries(sellerGroups).map(([id, nick]) => (
                        <option key={id} value={id}>{nick}</option>
                      ))}
                    </select>
                  )}
                  {/* Search — grows to fill the row */}
                  <input value={histSearch} onChange={e => setHistSearch(e.target.value)}
                    placeholder="상품명 검색"
                    style={{ flex:1, minWidth:120, padding:'6px 12px', fontSize:12, background:'#FFF5F8', border:'1.5px solid #F8DCE5', borderRadius:8, outline:'none', color:'#555' }} />
                  {/* 초기화 / 새로고침 */}
                  <button onClick={() => loadShelf()} aria-label="꽃수레 새로고침" title="새로고침"
                    style={{ width:34, height:34, flexShrink:0, background:'#FFF5F8', border:'1.5px solid #F8DCE5', borderRadius:8, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center' }}>
                    <RefreshCw size={14} color="#F63B28" />
                  </button>
                </div>
              </div>
            </div>

            {/* CRAWL-GRID-v2: stats box removed — counts folded into the filter
                tab badges above (reclaimed vertical space = more grid rows). */}

            {/* D5 — registration bar floats at the page BOTTOM (fixed, centered)
                only while >=1 row is selected; it clears on deselect. */}
            {histSelected.size > 0 && (
              // B2 (OPERATOR_FEEDBACK_TRIAGE) — this bar used to sit at bottom:20 with
              // zIndex:40, so on mobile (<1024px) MobileTabBar (fixed, bottom:0,
              // zIndex:60, ~60-76px tall incl. safe-area) rendered on top of it and
              // clipped the action buttons. Clear the tab bar's height on mobile via a
              // responsive Tailwind bottom offset, and out-rank it on z-index so it can
              // never be covered again even if the two heights drift.
              <div className="bottom-[calc(76px+env(safe-area-inset-bottom,0px))] lg:bottom-5" style={{ position:'fixed', left:'50%', transform:'translateX(-50%)', zIndex:65, width:'min(960px, calc(100vw - 32px))', display:'flex', alignItems:'center', gap:10, padding:'12px 16px', background:'#FFF0EF', border:'1.5px solid #FFB3CE', borderRadius:14, boxShadow:'0 10px 30px rgba(230,35,16,0.22)' }}>
                <span style={{ fontSize:13, fontWeight:700, color:'#F63B28' }}>{histSelected.size}개 선택됨</span>
                {batchResult && (
                  <span style={{ fontSize:11, fontWeight:700, padding:'2px 8px', borderRadius:99,
                    background: batchResult.errors > 0 ? '#fee2e2' : '#dcfce7',
                    color: batchResult.errors > 0 ? '#b91c1c' : '#15803d' }}>
                    {batchResult.created}개 등록완료 {batchResult.skipped > 0 ? `· ${batchResult.skipped}개 건너뜀` : ''} {batchResult.errors > 0 ? `· 오류 ${batchResult.errors}` : ''}
                  </span>
                )}
                <div style={{ flex:1 }} />
                <button onClick={() => {
                  Array.from(histSelected).forEach(id => updateSourcingStatus(id, 'PENDING'));
                }} style={{ display:'flex', alignItems:'center', gap:5, padding:'6px 14px', background:'#fffbeb', border:'1px solid #fde68a', borderRadius:8, fontSize:12, fontWeight:700, color:'#92400e', cursor:'pointer' }}>
                  <Clock size={12}/> 등록 대기로
                </button>
                {/* Batch DRAFT register — directly creates DRAFT products without going to seed page */}
                <button
                  disabled={batchLoading}
                  onClick={async () => {
                    if (histSelected.size > 20) { alert('최대 20개까지 일괄 등록 가능합니다.'); return; }
                    setBatchLoading(true); setBatchResult(null);
                    try {
                      const res = await fetch('/api/crawl/batch-register', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ ids: Array.from(histSelected), markupRate: 1.3 }),
                      });
                      const data = await res.json();
                      if (data.success) {
                        setBatchResult({ created: data.created, skipped: data.skipped, errors: data.errors });
                        const feeMiss = (data.details ?? []).filter((d: { error: string }) => d.error.startsWith('공급사 배송비'));
                        if (feeMiss.length > 0) alert(`${feeMiss.length}개: ${feeMiss[0].error}`);
                        // Refresh logs to show REGISTERED status
                        setHistSelected(new Set());
                        // Re-fetch logs
                        const r2 = await fetch('/api/crawl/logs');
                        if (r2.ok) { const d2 = await r2.json(); setLogs(d2.logs ?? d2.data ?? []); }
                      } else {
                        alert('등록 실패: ' + (data.error || '알 수 없는 오류'));
                      }
                    } catch { alert('네트워크 오류'); }
                    finally { setBatchLoading(false); }
                  }}
                  style={{ display:'flex', alignItems:'center', gap:5, padding:'6px 14px',
                    background: batchLoading ? '#9ca3af' : '#7c3aed',
                    border:'none', borderRadius:8, fontSize:12, fontWeight:700, color:'#fff',
                    cursor: batchLoading ? 'not-allowed' : 'pointer' }}>
                  {batchLoading
                    ? <><RefreshCw size={11} className="animate-spin"/>등록 중...</>
                    : <><Package size={11}/>한 번에 임시등록</>}
                </button>
                <button onClick={() => {
                  const first = logs.find(l => histSelected.has(l.id) && l.sourcing_status !== 'error');
                  if (!first) return;
                  const imgs = Array.isArray(first.images) ? first.images : [];
                  const opts = Array.isArray(first.options) ? first.options : [];
                  const histCatD1 = first.category_name ? first.category_name.split('>')[0]?.trim() : undefined;
                  const prefillInput: CrawlPrefillInput = {
                    productName: first.name || '',
                    supplierPrice: first.supplier_price,
                    salePrice: calcPrefillSalePrice(first.supplier_price, first.ship_fee, sellerGrade),
                    mainImage: (imgs[0] as string) || '',
                    additionalImgs: imgs.slice(1).join('|'),
                    options: opts as RawPrefillOption[],
                    crawlSellerId: first.seller_id,
                    crawlSellerNick: first.seller_nick,
                    crawlShipFee: first.ship_fee ?? undefined,
                    crawlCanMerge: first.can_merge,
                    crawlInventory: first.inventory,
                    crawlCategoryCode: first.category_code,
                    crawlNaverFeeRate: getNaverFeeRateByD1(histCatD1, 'normal', sellerGrade),
                    // SEED-SAVE C-3: carry the crawl_log id + URL so the create save
                    // atomically links this 꿀통 item to the new 창고 Product (#82).
                    crawlLogId: first.id,
                    crawlSourceUrl: first.url,
                    ...(histCatD1 ? { catD1: histCatD1 } : {}),
                  };
                  router.push(`/products/new?prefill=${encodePrefill(prefillInput)}&autoSeo=1`);
                }} style={{ display:'flex', alignItems:'center', gap:5, padding:'6px 14px', background:'#F63B28', border:'none', borderRadius:8, fontSize:12, fontWeight:700, color:'#fff', cursor:'pointer' }}>
                  <ArrowRight size={12}/> 등록 시작
                </button>
              </div>
            )}

            {/* List */}
            {logsLoading ? (
              <div style={{ padding:'48px', textAlign:'center', background:'#fff', borderRadius:16, border:'1.5px solid #F8DCE5' }}>
                <RefreshCw size={24} className="animate-spin" color="#F63B28" style={{ margin:'0 auto 10px', display:'block' }} />
                <p style={{ fontSize:13, color:'#888', margin:0 }}>꿀통 꽃수레 불러오는 중...</p>
              </div>
            ) : (() => {
              // C-3: hidden = linked to a Product (product_id). Default view hides
              // them (they live in 창고 now); the toggle or the explicit 등록완료 filter
              // reveals them. processedCount drives the toggle label.
              const processedCount = logs.filter(l => !!l.product_id).length;
              const filtered = logs.filter(log => {
                if (histSearch && !((log.name||'') + log.url).toLowerCase().includes(histSearch.toLowerCase())) return false;
                if (log.product_id && !showProcessed && histFilter !== 'REGISTERED') return false;
                return true;
              });

              if (filtered.length === 0) return (
                <div style={{ padding:'56px 20px', textAlign:'center', background:'#fff', borderRadius:16, border:'1.5px solid #F8DCE5' }}>
                  <Package size={32} color="#FFB3CE" style={{ margin:'0 auto 12px', display:'block' }} />
                  <p style={{ fontSize:15, fontWeight:700, color:'#1A1A1A', marginBottom:4 }}>
                    {logs.length === 0 ? '꿀통 꽃수레가 비어 있어요' : '검색 결과가 없습니다'}
                  </p>
                  <p style={{ fontSize:13, color:'#AAA', margin: logs.length === 0 ? '0 0 16px' : 0 }}>
                    {logs.length === 0 ? '꽃 한 송이/한아름 담기 후 "꽃수레에 담기"를 누르면 여기 모여요' : ''}
                  </p>
                  {/* I-3 (#256): empty state carries an action, not just a message. */}
                  {logs.length === 0 && (
                    <div style={{ display:'flex', gap:8, justifyContent:'center' }}>
                      <button onClick={() => setTab('single')}
                        style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'9px 16px', background:'#1A1A1A', color:'#fff', border:'none', borderRadius:10, fontSize:13, fontWeight:700, cursor:'pointer' }}>
                        <Search size={13}/> 꽃 한 송이 담기
                      </button>
                      <button onClick={() => setTab('bulk')}
                        style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'9px 16px', background:'#F63B28', color:'#fff', border:'none', borderRadius:10, fontSize:13, fontWeight:700, cursor:'pointer' }}>
                        <Layers size={13}/> 꽃 한아름 담기
                      </button>
                    </div>
                  )}
                </div>
              );

              const toggleSel = (id: string) => setHistSelected(prev => {
                const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n;
              });
              const allIds = filtered.filter(l=>l.sourcing_status!=='REGISTERED').map(l=>l.id);
              const allChecked = allIds.length > 0 && allIds.every(id => histSelected.has(id));

              // C-CRAWL-STATE: reversible reclassify targets. Operator can move an
              // item to ANY state (forward or back) — sourcing_status is free text.
              // I-2 (#262/#267): same world-view labels as the filter chips above.
              const RECLASSIFY_OPTIONS: [string, string][] = [
                ['SOURCED', '꽃 골랐어요'],
                ['PENDING', '정원 창고로 보낼 준비'],
                ['REGISTERED', '정원 창고에 있어요'],
                ['HOLD', '다음에 볼 꽃'],
              ];

              // CR-1 (operator-approved): the gauge + default sort now use a
              // MARKET-price-based sale estimate (calcMarketSalePrice) instead of
              // the conservative fixed-15%-target prefill — so the 예상마진율
              // reflects the real opportunity, the 40%+ highlight actually fires,
              // and the margin sort discriminates between rows. Display estimate
              // only; the register prefill still uses calcPrefillSalePrice.
              const marginOf = (log: SourcingItem): number | null => {
                if (!(log.supplier_price > 0)) return null;
                const estSale = calcMarketSalePrice(log.supplier_price, log.ship_fee);
                return calcNetMargin(log.supplier_price, estSale, sellerShippingCost(sourcingShipping(log.ship_fee), getOrderMgmtFeeRateByGrade(sellerGrade)).net, getFeeRateByGrade(sellerGrade), 2);
              };
              // Sorted view. null-margin rows always sink to the bottom regardless
              // of direction. 'none' preserves the API order.
              const sorted = [...filtered].sort((a, b) => {
                if (histSort.key === 'none') return 0;
                const sign = histSort.dir === 'desc' ? -1 : 1;
                if (histSort.key === 'supplier_price') {
                  return sign * ((a.supplier_price || 0) - (b.supplier_price || 0));
                }
                // margin — nulls last
                const ma = marginOf(a); const mb = marginOf(b);
                if (ma === null && mb === null) return 0;
                if (ma === null) return 1;
                if (mb === null) return -1;
                return sign * (ma - mb);
              });

              const toggleSort = (key: 'margin'|'supplier_price') => setHistSort(prev =>
                prev.key === key ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' }
              );
              const sortArrow = (key: 'margin'|'supplier_price') =>
                histSort.key !== key ? null : (histSort.dir === 'desc'
                  ? <ArrowDown size={11} style={{ verticalAlign:'-1px' }} />
                  : <ArrowUp size={11} style={{ verticalAlign:'-1px' }} />);

              // Margin gauge color tiers (≥40 = HIGHLIGHT strong green/bold).
              const marginTier = (m: number) =>
                m >= 40 ? { color:'#15803d', fill:'#16a34a', bold:true }
                : m >= 20 ? { color:'#15803d', fill:'#22c55e', bold:false }
                : m >= 10 ? { color:'#a16207', fill:'#f59e0b', bold:false }
                : { color:'#b91c1c', fill:'#ef4444', bold:false };


              // Density-driven vertical padding (compact ~7px / comfortable ~13px).
              const rowPadY = 9; // D2 — single well-tuned density (compact-comfortable)

              // Shared prefill→router.push body (logic unchanged #132, copied
              // verbatim from the original 등록 시작 button). targetStatus lets the
              // PENDING "continue work" path skip the extra status write.
              const goSeed = (log: SourcingItem, opts?: { autoSeo?: boolean }) => {
                updateSourcingStatus(log.id, 'PENDING');
                const logImgs = Array.isArray(log.images) ? log.images : [];
                const logOpts = Array.isArray(log.options) ? log.options : [];
                const goSeedCatD1 = log.category_name ? log.category_name.split('>')[0]?.trim() : undefined;
                const prefillInput: CrawlPrefillInput = {
                  productName: log.name || '',
                  supplierPrice: log.supplier_price,
                  salePrice: calcPrefillSalePrice(log.supplier_price, log.ship_fee, sellerGrade),
                  mainImage: (logImgs[0] as string) || '',
                  additionalImgs: logImgs.slice(1).join('|'),
                  options: logOpts as RawPrefillOption[],
                  crawlSellerId: log.seller_id,
                  crawlSellerNick: log.seller_nick,
                  crawlShipFee: log.ship_fee ?? undefined,
                  crawlCanMerge: log.can_merge,
                  crawlInventory: log.inventory,
                  crawlCategoryCode: log.category_code,
                  crawlNaverFeeRate: getNaverFeeRateByD1(goSeedCatD1, 'normal', sellerGrade),
                  // SEED-SAVE C-3: carry the crawl_log id + URL so the create save
                  // atomically links this 꿀통 item to the new 창고 Product (#82).
                  crawlLogId: log.id,
                  crawlSourceUrl: log.url,
                  ...(goSeedCatD1 ? { catD1: goSeedCatD1 } : {}),
                };
                router.push(`/products/new?prefill=${encodePrefill(prefillInput)}${opts?.autoSeo ? '&autoSeo=1' : ''}`);
              };

              // Context-aware smart action (one per row). Returns the rendered button.
              const smartAction = (log: SourcingItem, isUpdating: boolean) => {
                if (log.sourcing_status === 'REGISTERED') {
                  // 스토어 보기 — link to the linked product when available, else disabled.
                  const canView = !!log.product_id;
                  return (
                    <button disabled={!canView}
                      onClick={() => { if (log.product_id) router.push(`/products/${log.product_id}`); }}
                      style={{ display:'inline-flex', alignItems:'center', gap:5, padding:'6px 12px', background:'#f5f5f5', color:'#888', border:'1px solid var(--border-neutral)', borderRadius:8, fontSize:11.5, fontWeight:700, cursor: canView?'pointer':'not-allowed', opacity: canView?1:0.6, whiteSpace:'nowrap' }}>
                      <Store size={12}/> 스토어 보기
                    </button>
                  );
                }
                if (log.sourcing_status === 'PENDING') {
                  // 이어서 작업 — continue work. Route to the edit page when a product
                  // already exists, otherwise resume via the prefill→new path.
                  return (
                    <button disabled={isUpdating}
                      onClick={() => { if (log.product_id) router.push(`/products/${log.product_id}/edit`); else goSeed(log); }}
                      style={{ display:'inline-flex', alignItems:'center', gap:5, padding:'6px 14px', background:'#F63B28', color:'#fff', border:'none', borderRadius:8, fontSize:11.5, fontWeight:700, cursor:'pointer', whiteSpace:'nowrap' }}>
                      {isUpdating ? <RefreshCw size={11} className="animate-spin"/> : <ArrowRight size={11}/>}
                      이어서 작업
                    </button>
                  );
                }
                // SOURCED (and any other) → black 씨앗심기 (runs the original 등록 시작 body)
                return (
                  <button disabled={isUpdating}
                    onClick={() => goSeed(log)}
                    style={{ display:'inline-flex', alignItems:'center', gap:5, padding:'6px 14px', background:'#1A1A1A', color:'#fff', border:'none', borderRadius:8, fontSize:11.5, fontWeight:700, cursor:'pointer', whiteSpace:'nowrap' }}>
                    {isUpdating ? <RefreshCw size={11} className="animate-spin"/> : <Play size={11}/>}
                    씨앗심기
                  </button>
                );
              };

              const GRID_COLS = '28px minmax(0,1fr) 110px 132px auto';

              return (
                <div style={{ display:'flex', flexDirection:'column', gap:0, background:'#fff', border:'1.5px solid var(--border-neutral)', borderRadius:14, overflow:'hidden' }}>
                  {/* Toolbar: select-all (D2 — density toggle removed) */}
                  <div style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 14px', background:'#FBFAF7', borderBottom:'1px solid var(--border-neutral)', fontSize:12, color:'#888' }}>
                    <input type="checkbox" checked={allChecked}
                      onChange={() => setHistSelected(allChecked ? new Set() : new Set(allIds))}
                      style={{ width:14, height:14, accentColor:'#F63B28', cursor:'pointer' }} />
                    <span style={{ fontVariantNumeric:'tabular-nums' }}>전체 {sorted.length}개</span>
                    <div style={{ flex:1 }} />
                    {/* SEED-SAVE C-3: reveal/hide items already turned into a 창고 상품. */}
                    {processedCount > 0 && histFilter !== 'REGISTERED' && (
                      <button onClick={() => setShowProcessed(v => !v)}
                        style={{ display:'inline-flex', alignItems:'center', gap:4, padding:'4px 10px', background: showProcessed ? '#FFF0F5' : 'transparent', border:'1px solid #FFD9E6', borderRadius:999, fontSize:11, fontWeight:700, color:'#F63B28', cursor:'pointer', whiteSpace:'nowrap' }}>
                        {showProcessed ? <Eye size={11}/> : <EyeOff size={11}/>}
                        처리완료 {processedCount}개 {showProcessed ? '숨기기' : '보기'}
                      </button>
                    )}
                  </div>

                  {/* Column header row */}
                  <div style={{ display:'grid', gridTemplateColumns:GRID_COLS, alignItems:'center', gap:10, padding:'7px 14px', background:'#FBFAF7', borderBottom:'1px solid var(--border-neutral)', fontSize:10.5, fontWeight:700, color:'#999', letterSpacing:'0.02em' }}>
                    <span />
                    <span>상품정보</span>
                    {/* D3 — right-aligned headers (justifySelf:end) sit over the
                        right-aligned tabular data of their columns. */}
                    <button onClick={() => toggleSort('supplier_price')}
                      style={{ display:'inline-flex', alignItems:'center', justifyContent:'flex-end', justifySelf:'end', gap:3, background:'none', border:'none', cursor:'pointer', font:'inherit', color: histSort.key==='supplier_price'?'#F63B28':'#999', textAlign:'right' }}>
                      도매가 {sortArrow('supplier_price')}
                    </button>
                    <button onClick={() => toggleSort('margin')}
                      style={{ display:'inline-flex', alignItems:'center', justifyContent:'flex-end', justifySelf:'end', gap:3, background:'none', border:'none', cursor:'pointer', font:'inherit', color: histSort.key==='margin'?'#F63B28':'#999', textAlign:'right' }}>
                      예상마진율 {sortArrow('margin')}
                    </button>
                    <span style={{ textAlign:'right' }}>액션</span>
                  </div>

                  {sorted.map(log => {
                    const isSel = histSelected.has(log.id);
                    const isUpdating = shelfUpdating.has(log.id);
                    const isCursor = histCursor === log.id;
                    const inv = Number(log.inventory ?? 0);
                    const margin = marginOf(log);
                    const imgs = Array.isArray(log.images) ? log.images : [];
                    const thumb = imgs[0] as string | undefined;
                    const opts = Array.isArray(log.options) ? log.options : [];
                    const oos = opts.filter((o: unknown) => typeof o === 'object' && o !== null && (o as {qty:number}).qty === 0).length;

                    return (
                      <div key={log.id}
                        data-crawl-row={log.id}
                        onMouseEnter={() => setHistCursor(log.id)}
                        style={{
                          display:'grid', gridTemplateColumns:GRID_COLS, alignItems:'center', gap:10,
                          padding:`${rowPadY}px 14px`,
                          borderBottom:'1px solid var(--border-neutral)',
                          background: isSel ? '#FFFBFC' : isCursor ? '#FFF8FA' : log.sourcing_status === 'REGISTERED' ? '#FAFAF8' : '#fff',
                          boxShadow: isSel ? 'inset 2px 0 0 #FFB3CE' : isCursor ? 'inset 2px 0 0 #FFD9E6' : 'none',
                          opacity: log.sourcing_status === 'REGISTERED' ? 0.82 : 1,
                        }}>
                        {/* Col: checkbox — unlocked for all statuses (incl. 등록완료). */}
                        <input type="checkbox" checked={isSel}
                          onChange={() => toggleSel(log.id)}
                          style={{ width:14, height:14, accentColor:'#F63B28', cursor:'pointer' }} />

                        {/* Col: 상품정보 (thumb + name + muted secondary + compact pills) */}
                        <div style={{ display:'flex', alignItems:'center', gap:9, minWidth:0 }}>
                          {thumb ? (
                            <div style={{ width:36, height:36, borderRadius:7, overflow:'hidden', flexShrink:0, border:'1px solid var(--border-neutral)' }}>
                              <img src={thumb} alt="" style={{ width:'100%', height:'100%', objectFit:'cover' }} />
                            </div>
                          ) : (
                            <div style={{ width:36, height:36, borderRadius:7, flexShrink:0, border:'1px solid var(--border-neutral)', background:'#FBFAF7', display:'flex', alignItems:'center', justifyContent:'center' }}>
                              <Package size={14} color="#FFB3CE" />
                            </div>
                          )}
                          <div style={{ minWidth:0, flex:1 }}>
                            <div style={{ display:'flex', alignItems:'center', gap:6, minWidth:0 }}>
                              <span style={{ fontSize:12.5, fontWeight:700, color:'#1A1A1A', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', minWidth:0 }}>
                                {log.name || '상품명 없음'}
                              </span>
                              {/* Compact inline pills — only the critical signals. */}
                              {log.ship_fee === 0 && (
                                <span style={{ flexShrink:0, fontSize:9.5, padding:'1px 6px', background:'#f0fdf4', border:'1px solid #86efac', borderRadius:99, color:'#15803d' }}>무료공급</span>
                              )}
                              {opts.length > 0 && (
                                <span style={{ flexShrink:0, fontSize:9.5, padding:'1px 6px', background: oos>0?'#fef2f2':'#F1EEE7', border:`1px solid ${oos>0?'#fecaca':'var(--border-neutral)'}`, borderRadius:99, color: oos>0?'#b91c1c':'#999' }}>
                                  옵션 {opts.length}{oos>0?`·품절${oos}`:''}
                                </span>
                              )}
                              {log.can_merge && (
                                <span style={{ flexShrink:0, fontSize:9.5, padding:'1px 6px', background:'#F1EEE7', border:'1px solid var(--border-neutral)', borderRadius:99, color:'#999' }}>묶음</span>
                              )}
                              {/* I-1 (#233): 담기방식(단건/대량)은 필터 축에서 내려와 여기 배지로 표시 */}
                              {(log.source === 'single' || log.source === 'bulk') && (
                                <span style={{ flexShrink:0, fontSize:9.5, padding:'1px 6px', background:'#F1EEE7', border:'1px solid var(--border-neutral)', borderRadius:99, color:'#999' }}>
                                  {log.source === 'single' ? '한 송이' : '한아름'}
                                </span>
                              )}
                            </div>
                            {/* Muted secondary line: 재고 N개 · 공급사 nick + category */}
                            <div style={{ fontSize:10.5, color:'#888', marginTop:2, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                              {log.inventory !== null && <span style={{ color: inv<10?'#b91c1c':'#888', fontVariantNumeric:'tabular-nums' }}>재고 {inv.toLocaleString()}개</span>}
                              {log.seller_nick && <span> · 공급사 {log.seller_nick}</span>}
                              {log.category_name && <span style={{ color:'#aaa' }}> · {log.category_name}</span>}
                            </div>
                          </div>
                          {/* SEED-SAVE C-3 Step 5: shared StageBadge — derived from the
                              linked Product status when linked (#179), else 수집됨. */}
                          <span className="hidden sm:inline-flex">
                            <StageBadge
                              linked={!!log.product_id}
                              productStatus={log.linked_product_status}
                              naverProductId={log.linked_naver_id}
                              sourcingStatus={log.sourcing_status}
                              size="sm"
                            />
                          </span>
                        </div>

                        {/* Col: 도매가 (right-aligned, tabular) */}
                        <div style={{ textAlign:'right', fontSize:12.5, fontWeight:800, color: log.supplier_price>0?'#1A1A1A':'#bbb', fontVariantNumeric:'tabular-nums' }}>
                          {log.supplier_price > 0 ? `${log.supplier_price.toLocaleString()}원` : '—'}
                        </div>

                        {/* Col: 예상마진율 + mini gauge (D3 — right-aligned tabular) */}
                        <div style={{ textAlign:'right' }}>
                          {margin === null ? (
                            <span style={{ fontSize:12.5, color:'#bbb', fontVariantNumeric:'tabular-nums' }}>—</span>
                          ) : (() => {
                            const t = marginTier(margin);
                            const pct = Math.max(0, Math.min(60, margin)) / 60 * 100;
                            return (
                              <div>
                                <span style={{ fontSize:13, fontWeight: t.bold?900:800, color:t.color, fontVariantNumeric:'tabular-nums' }}>
                                  {margin.toFixed(1)}%
                                </span>
                                <div style={{ marginTop:3, height:4, borderRadius:99, background:'#F1EEE7', overflow:'hidden' }}>
                                  <div style={{ width:`${pct}%`, height:'100%', background:t.fill, borderRadius:99 }} />
                                </div>
                              </div>
                            );
                          })()}
                        </div>

                        {/* Col: 스마트 액션 + overflow menu */}
                        <div data-smart-action={log.id} style={{ display:'flex', alignItems:'center', justifyContent:'flex-end', gap:4 }}>
                          {smartAction(log, isUpdating)}
                          {/* Overflow: 완료 표시 / 재분류 / 수정 / 원본 / 삭제 — all original handlers preserved. */}
                          <OverflowMenu
                            ariaLabel="더보기"
                            size={30}
                            items={[
                              ...(log.sourcing_status !== 'REGISTERED' ? [{
                                key: 'mark-registered',
                                label: '완료 표시',
                                icon: <CheckCircle size={14} />,
                                onClick: () => updateSourcingStatus(log.id, 'REGISTERED'),
                              }] : []),
                              ...RECLASSIFY_OPTIONS
                                .filter(([v]) => v !== log.sourcing_status)
                                .map(([v, l]) => ({
                                  key: `reclassify-${v}`,
                                  label: `재분류 → ${l}`,
                                  icon: <RotateCcw size={14} />,
                                  onClick: () => updateSourcingStatus(log.id, v),
                                })),
                              ...(log.product_id ? [{
                                key: 'edit',
                                label: '수정',
                                icon: <Pencil size={14} />,
                                onClick: () => router.push(`/products/${log.product_id}/edit`),
                              }] : []),
                              {
                                key: 'view',
                                label: '원본 보기',
                                icon: <ExternalLink size={14} />,
                                onClick: () => { if (typeof window !== 'undefined') window.open(log.url, '_blank', 'noopener'); },
                              },
                              {
                                key: 'delete',
                                label: '삭제',
                                icon: <Trash2 size={14} />,
                                danger: true,
                                onClick: () => setDeleteTarget(log),
                              },
                            ]}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        )}

      </div>

      {/* C-CRAWL-STATE — delete confirm modal (#73). Crawl record only; the
          target preview makes the irreversible-on-the-shelf delete explicit. */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setDeleteTarget(null)}
          style={{ position:'fixed', inset:0, background:'rgba(26,26,26,0.45)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:80, padding:20 }}
        >
          <div onClick={(e) => e.stopPropagation()}
            style={{ width:'100%', maxWidth:380, background:'#fff', borderRadius:16, border:'1.5px solid #F8DCE5', padding:'20px 22px', boxShadow:'0 12px 40px rgba(0,0,0,0.18)' }}>
            <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:12 }}>
              <Trash2 size={18} color="#F63B28" />
              <h3 style={{ margin:0, fontSize:15, fontWeight:900, color:'#1A1A1A' }}>꽃수레에서 삭제</h3>
            </div>
            {/* Target preview */}
            <div style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 12px', background:'#FFF5F8', border:'1px solid #F8DCE5', borderRadius:10, marginBottom:12 }}>
              {(() => {
                const imgs = Array.isArray(deleteTarget.images) ? deleteTarget.images : [];
                const thumb = imgs[0] as string | undefined;
                return thumb ? (
                  <div style={{ width:40, height:40, borderRadius:8, overflow:'hidden', flexShrink:0, border:'1px solid #F8DCE5' }}>
                    <img src={thumb} alt="" style={{ width:'100%', height:'100%', objectFit:'cover' }} />
                  </div>
                ) : (
                  <div style={{ width:40, height:40, borderRadius:8, background:'#fff', border:'1px solid #F8DCE5', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                    <Package size={16} color="#FFB3CE" />
                  </div>
                );
              })()}
              <div style={{ flex:1, minWidth:0 }}>
                <p style={{ fontSize:13, fontWeight:700, color:'#1A1A1A', margin:0, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                  {deleteTarget.name || '상품명 없음'}
                </p>
                <p style={{ fontSize:11, color:'#888', margin:'2px 0 0' }}>
                  {deleteTarget.seller_nick ? `${deleteTarget.seller_nick} · ` : ''}{deleteTarget.supplier_price > 0 ? `${deleteTarget.supplier_price.toLocaleString()}원` : ''}
                </p>
              </div>
            </div>
            <p style={{ fontSize:12, color:'#7A6873', lineHeight:1.6, margin:'0 0 16px' }}>
              꽃수레(크롤 기록)에서만 삭제됩니다. 네이버 등록 상품에는 영향이 없어요.
            </p>
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={() => setDeleteTarget(null)}
                style={{ flex:1, padding:'10px', background:'#F5F5F5', border:'1px solid #e5e5e5', borderRadius:10, fontSize:13, fontWeight:700, color:'#555', cursor:'pointer' }}>
                취소
              </button>
              <button onClick={() => { const id = deleteTarget.id; setDeleteTarget(null); deleteFromShelf(id); }}
                style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center', gap:6, padding:'10px', background:'#F63B28', border:'none', borderRadius:10, fontSize:13, fontWeight:800, color:'#fff', cursor:'pointer' }}>
                <Trash2 size={13}/> 삭제
              </button>
            </div>
          </div>
        </div>
      )}

      {/* B4 (OPERATOR_FEEDBACK_TRIAGE) — 담기 완료 모달: 꽃수레로 이동할지
          계속 담을지 선택. 몰입 유지를 위해 기본 강조는 "계속 담기". */}
      {addedModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => { setAddedModalOpen(false); resetSingleForm(); }}
          style={{ position:'fixed', inset:0, background:'rgba(26,26,26,0.45)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:80, padding:20 }}
        >
          <div onClick={(e) => e.stopPropagation()}
            style={{ width:'100%', maxWidth:380, background:'#fff', borderRadius:16, border:'1.5px solid #F8DCE5', padding:'20px 22px', boxShadow:'0 12px 40px rgba(0,0,0,0.18)' }}>
            <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:8 }}>
              <CheckCircle size={18} color="#15803d" />
              <h3 style={{ margin:0, fontSize:15, fontWeight:900, color:'#1A1A1A' }}>꿀통 꽃수레에 담았어요!</h3>
            </div>
            <p style={{ fontSize:12, color:'#7A6873', lineHeight:1.6, margin:'0 0 16px' }}>
              계속 다른 상품을 담을까요, 지금 꽃수레로 이동할까요?
            </p>
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={() => { setAddedModalOpen(false); setTab('history'); }}
                style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center', gap:6, padding:'10px', background:'#fff', border:'1.5px solid #F8DCE5', borderRadius:10, fontSize:13, fontWeight:700, color:'#555', cursor:'pointer' }}>
                <Package size={13}/> 꽃수레로 이동
              </button>
              <button onClick={() => { setAddedModalOpen(false); resetSingleForm(); }}
                style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center', gap:6, padding:'10px', background:'#F63B28', border:'none', borderRadius:10, fontSize:13, fontWeight:800, color:'#fff', cursor:'pointer' }}>
                <Search size={13}/> 계속 담기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// D (2026-12-10) — unpublished drafts + 'orphan' products (operator rules).
//   - Never delete a product the supplier dropped: that goes to substitute
//     finding. Published products (on the store) cannot be deleted here.
//   - Orphans = in the app but not on the store:
//       1) the store deleted the listing (E marks naver_status_type='DELETED')
//       2) O (12-12, D-TIDY-1): an unpublished draft whose supplier code is
//          gone/ended (now), on sale (45 days) or missing (30 days)
//     shown as one group with a 'cleanup suggested' badge.
//   - Delete asks once more (names + reasons, cannot be undone) and goes
//     through DELETE /api/products/[id] (deletion snapshot + event recorded).
//   - Link: LinkNaverDialog (draft -> imported store listing, preview first).
// ════════════════════════════════════════════════════════════════════════════

const NAVER_DELETED = 'DELETED';
const SHELL_SKU_PREFIX = 'NAVER-';

interface TidyProduct {
  id: string;
  name: string;
  sku: string;
  status: string;
  naverProductId: string | null;
  naver_status_type: string | null;
  createdAt: string;
  updatedAt: string;
  mainImage?: string | null;
}

// O (2026-12-12, D-TIDY-1 hybrid): the verdict comes from the server
// (GET /api/products/tidy -> tidy-suggest.ts): supplier gone/ended -> now,
// supplier on sale -> 45 days, no supplier code -> 30 days, store-deleted.
interface TidyVerdictRow { productId: string; kind: string; suggest: boolean; reason: string; ageDays: number; daysLeft: number | null }

function UnpublishedTidyPanel() {
  const [products, setProducts] = useState<TidyProduct[]>([]);
  const [verdicts, setVerdicts] = useState<Map<string, TidyVerdictRow>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [linkFor, setLinkFor] = useState<TidyProduct | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteMsg, setDeleteMsg] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [d, t] = await Promise.all([
        fetch('/api/products').then(r => r.json()),
        fetch('/api/products/tidy').then(r => r.json()),
      ]);
      if (!d.success) throw new Error(d.error ?? 'load failed');
      if (!t.success) throw new Error(t.error ?? 'tidy load failed');
      setProducts(d.products ?? []);
      setVerdicts(new Map((t.verdicts as TidyVerdictRow[]).map(v => [v.productId, v])));
    } catch (e) {
      setError(e instanceof Error ? e.message : '불러오기 실패');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const rows = products
    .map(p => ({ p, v: verdicts.get(p.id) }))
    .filter((r): r is { p: TidyProduct; v: TidyVerdictRow } => !!r.v);
  const orphans = rows.filter(r => r.v.suggest);
  // Drafts closest to a suggestion first.
  const drafts = rows.filter(r => !r.v.suggest).sort((a, b) => (a.v.daysLeft ?? 0) - (b.v.daysLeft ?? 0));
  const shells: LinkShell[] = products
    .filter(p => p.naverProductId && p.sku.startsWith(SHELL_SKU_PREFIX) && p.naver_status_type !== NAVER_DELETED)
    .map(p => ({ id: p.id, name: p.name, sku: p.sku, naverProductId: p.naverProductId as string, naver_status_type: p.naver_status_type }));

  const selectedRows = rows.filter(r => selected.has(r.p.id));
  const linkable = selectedRows.length === 1 && !selectedRows[0].p.naverProductId ? selectedRows[0].p : null;
  const toggle = (id: string) => setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const runDelete = async () => {
    setDeleting(true); setDeleteMsg('');
    let ok = 0; const failed: string[] = [];
    for (const { p } of selectedRows) {
      // Guard again on the client: only orphan / unpublished rows reach here.
      if (p.naverProductId && p.naver_status_type !== NAVER_DELETED) continue;
      try {
        const d = await fetch(`/api/products/${p.id}`, { method: 'DELETE' }).then(r => r.json());
        if (d.success) ok += 1; else failed.push(p.name);
      } catch { failed.push(p.name); }
    }
    setDeleting(false); setConfirmDelete(false); setSelected(new Set());
    setDeleteMsg(failed.length ? `${ok}개 삭제, ${failed.length}개 실패: ${failed.slice(0, 3).join(', ')}` : `${ok}개 삭제했어요.`);
    void load();
  };

  const renderRow = ({ p, v }: { p: TidyProduct; v: TidyVerdictRow }) => (
    <label key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', borderBottom: '1px solid #F8DCE5', cursor: 'pointer', background: selected.has(p.id) ? '#FFF5F8' : '#fff' }}>
      <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} style={{ accentColor: '#F63B28' }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: '#1A1A1A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</div>
        <div style={{ fontSize: 11, color: '#B0A0A8' }}>
          {p.sku} · 수정 {new Date(p.updatedAt).toLocaleDateString('ko-KR')}{p.naverProductId ? ` · 네이버 ${p.naverProductId}` : ''}
        </div>
      </div>
      <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 999, flexShrink: 0,
        color: !v.suggest ? '#6b7280' : '#b45309', background: !v.suggest ? '#f3f4f6' : '#fffbeb', border: '1px solid ' + (!v.suggest ? '#e5e7eb' : '#fde68a') }}>
        {v.reason}
      </span>
    </label>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ fontSize: 12, color: '#7A6873', lineHeight: 1.6, background: '#FFF8FA', border: '1px solid #F8DCE5', borderRadius: 12, padding: '10px 14px' }}>
        스토어에 없는데 앱에만 남은 상품을 정리하는 곳이에요. 스토어에 올라간 상품은 여기서 지우지 않아요(공급사에서 사라졌으면 대체상품 찾기로). 아직 안 올린 초안은 공급사 상태와 마지막 수정일로 정리를 제안해요.
        스토어에 이미 올린 초안은 [네이버 상품과 연결]로 합칠 수 있어요.
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <button onClick={() => linkable && setLinkFor(linkable)} disabled={!linkable}
          title={linkable ? '' : '미발행 초안 1개를 선택하세요'}
          style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '8px 14px', borderRadius: 10, border: 'none', fontSize: 12, fontWeight: 700,
            background: linkable ? '#F63B28' : '#e5e7eb', color: linkable ? '#fff' : '#9ca3af', cursor: linkable ? 'pointer' : 'not-allowed' }}>
          <Link2 size={13} /> 네이버 상품과 연결
        </button>
        <button onClick={() => selectedRows.length && setConfirmDelete(true)} disabled={!selectedRows.length}
          style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '8px 14px', borderRadius: 10, fontSize: 12, fontWeight: 700,
            border: '1.5px solid ' + (selectedRows.length ? '#fecaca' : '#e5e7eb'), background: '#fff',
            color: selectedRows.length ? '#b91c1c' : '#9ca3af', cursor: selectedRows.length ? 'pointer' : 'not-allowed' }}>
          <Trash2 size={13} /> 선택 삭제{selectedRows.length ? ` ${selectedRows.length}` : ''}
        </button>
        <button onClick={() => void load()} style={{ display: 'flex', alignItems: 'center', padding: '8px 9px', borderRadius: 10, border: '1.5px solid #F8DCE5', background: '#fff', cursor: 'pointer' }}>
          <RefreshCw size={13} color="#B0A0A8" />
        </button>
        {deleteMsg && <span style={{ fontSize: 12, color: '#15803d', fontWeight: 700 }}>{deleteMsg}</span>}
      </div>

      {loading ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'center', padding: 30, color: '#B0A0A8', fontSize: 12 }}>
          <Loader2 size={14} className="animate-spin" /> 불러오는 중
        </div>
      ) : error ? (
        <div style={{ color: '#b91c1c', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}><AlertCircle size={13} /> {error}</div>
      ) : (
        <>
          <section style={{ border: '1.5px solid #fde68a', borderRadius: 14, overflow: 'hidden' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', background: '#fffbeb', borderBottom: '1px solid #fde68a' }}>
              <AlertTriangle size={14} color="#b45309" />
              <span style={{ fontSize: 13, fontWeight: 800, color: '#92400e' }}>미아 상품 {orphans.length}</span>
              <span style={{ fontSize: 10, fontWeight: 800, color: '#fff', background: '#f59e0b', borderRadius: 999, padding: '2px 8px' }}>정리 제안</span>
              <span style={{ fontSize: 11, color: '#b45309' }}>스토어에서 삭제됨 · 공급사에서 사라짐/판매종료 · 공급사 판매중 45일 · 공급처 코드 없음 30일</span>
            </div>
            {orphans.length === 0
              ? <div style={{ padding: 14, fontSize: 12, color: '#9ca3af' }}>정리할 미아 상품이 없어요.</div>
              : orphans.map(renderRow)}
          </section>

          <section style={{ border: '1.5px solid #F8DCE5', borderRadius: 14, overflow: 'hidden' }}>
            <div style={{ padding: '10px 12px', background: '#FFF0F5', borderBottom: '1px solid #F8DCE5', fontSize: 13, fontWeight: 800, color: '#F63B28' }}>
              미발행 초안 {drafts.length}
            </div>
            {drafts.length === 0
              ? <div style={{ padding: 14, fontSize: 12, color: '#9ca3af' }}>미발행 초안이 없어요.</div>
              : drafts.map(renderRow)}
          </section>
        </>
      )}

      {linkFor && (
        <LinkNaverDialog
          draft={{ id: linkFor.id, name: linkFor.name, sku: linkFor.sku }}
          shells={shells}
          onClose={() => setLinkFor(null)}
          onLinked={() => { setSelected(new Set()); void load(); }}
        />
      )}

      {confirmDelete && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 20 }}
          onClick={() => !deleting && setConfirmDelete(false)}>
          <div style={{ background: '#fff', borderRadius: 18, padding: 22, width: '100%', maxWidth: 460, maxHeight: 'calc(80vh / var(--ui-scale, 1))', overflowY: 'auto' }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, fontSize: 16, color: '#b91c1c', marginBottom: 6 }}>
              <Trash2 size={16} /> {selectedRows.length}개 삭제할까요?
            </div>
            <div style={{ fontSize: 12, color: '#b91c1c', fontWeight: 700, marginBottom: 10 }}>삭제하면 되돌릴 수 없어요.</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 14 }}>
              {selectedRows.map(({ p, v }) => (
                <div key={p.id} style={{ fontSize: 12, color: '#3a2a30', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                  <span style={{ color: '#9ca3af', flexShrink: 0 }}>{v.reason}</span>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button onClick={() => setConfirmDelete(false)} disabled={deleting} style={{ padding: '8px 14px', borderRadius: 9, border: '1.5px solid #F8DCE5', background: '#fff', fontSize: 12, fontWeight: 700, color: '#8a6f78', cursor: 'pointer' }}>취소</button>
              <button onClick={() => void runDelete()} disabled={deleting} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '8px 14px', borderRadius: 9, border: 'none', background: '#dc2626', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                {deleting ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />} 삭제
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Suspense wrapper required because CrawlPageInner uses useSearchParams
// (Next.js 14: any client component using useSearchParams must be inside <Suspense>)
export default function CrawlPage() {
  return (
    <Suspense fallback={null}>
      <CrawlPageInner />
    </Suspense>
  );
}