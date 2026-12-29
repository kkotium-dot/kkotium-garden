'use client';
// /products — Garden Warehouse v6
// P2-1: supplier grouping, shipping badge, margin warning, bulk float menu, upload readiness filter

import costUnknown from '@/lib/products/cost-unknown.strings.ko.json';
import { hasCost } from '@/lib/products/product-margin';
import { productMarginInputs } from '@/lib/products/product-margin';
import { Suspense, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Plus, RefreshCw, Search, Edit2,
  Trash2, X, Package, Palette,
  Check, AlertTriangle, Truck,
  ChevronDown, ChevronRight, ChevronLeft,
  Layers, Upload, ArrowRight,
  LayoutList, Send, Globe, Loader, Loader2,
  ShieldCheck, Eye, Link2, Store, Hash,
  CheckCircle2, PackageX, RotateCcw, ShieldAlert, PauseCircle, Unplug,
  Skull, Sprout, ArrowUpDown, MoreHorizontal,
  TrendingDown,
} from 'lucide-react';
import { ExcelExportButton } from '@/components/naver/ExcelExportButton';
import { calcHoneyScore } from '@/lib/honey-score';
import { deriveOriginKind, type OriginKind } from '@/lib/products/origin-kind';
import { hasSalesAssets } from '@/lib/products/sales-assets';
import NameDiagnosisBadge, { type NameBadgeData } from '@/components/products/NameDiagnosisBadge';
import TuningBadge, { type TuningBadgeData } from '@/components/products/TuningBadge';
import CareSideStrip from '@/components/products/CareSideStrip';
import './products-d1.css';
import InventoryBadge, { inventoryBadgeRank, inventoryBadgeTone, OptionSoldOutBadge } from '@/components/products/InventoryBadge';
import { hasPartialOptionSoldOut, type OptionStockSummary } from '@/lib/sources/option-stock';
import BadgeRail, { type BadgeRailItem } from '@/components/common/BadgeRail';
import { decideDisposition, type DispositionAction } from '@/lib/products/disposition';
import dispositionCopy from '@/lib/products/disposition.strings.ko.json';
import { checkPublishGate, type PublishBlockReason } from '@/lib/products/publish-gate';
import { translateGateMessages } from '@/lib/naver/gate-message-i18n';
import publishGateCopy from '@/lib/products/publish-gate.strings.ko.json';
import { BADGE_PRIORITY } from '@/components/common/badge-priority';
import { StageBadge } from '@/components/products/StageBadge';
import { calcUploadReadiness, readinessMarginFields, getReadinessColor } from '@/lib/upload-readiness';
import { useProductsList } from '@/lib/hooks/useDashboardData';
import { useInventoryBadges, type InventoryBadgeData } from '@/lib/hooks/useInventoryBadges';
import { kkottiZombieLine } from '@/lib/products/kkotti-zombie-voice';
import PanelTabs, { type PanelTabDef } from '@/components/ui/PanelTabs';
import NaverPushPanel from '@/components/products/NaverPushPanel';
import SubstituteEditor from '@/components/products/SubstituteEditor';
import SubstituteSourcePanel from '@/components/products/SubstituteSourcePanel';
import { computeRevivalScore, type RevivalGrade } from '@/lib/products/revival-score';
import { getReactivationReason } from '@/lib/daily-slots';
import { deriveShippingFeeKind } from '@/lib/shipping/shipping-fee-kind';

// ─── Types ────────────────────────────────────────────────────────────────────

interface Product {
  id: string;
  name: string;
  sku: string;
  status: string;
  salePrice: number;
  supplierPrice: number;
  shippingFee: number;
  margin?: number;
  naverCategoryCode?: string;
  naverProductId?: string;
  keywords?: string[];
  tags?: string[];
  mainImage?: string;
  images?: string[];
  aiScore?: number;
  category?: string;
  createdAt?: string;
  updatedAt?: string;
  lastSaleDate?: string;
  /** 누적 판매 건수. 판매 이력이 있으면 상품 URL에 리뷰·검색순위가 쌓여 있어
   *  삭제 시 영구 소멸한다(#272) — 삭제 권장/경고 문구 분기의 기준. */
  salesCount?: number;
  supplierName?: string;
  supplierId?: string;
  platformName?: string;
  shippingTemplateId?: string;
  shippingTemplateName?: string;
  shippingType?: number | null; // 1=paid 2=free 3=conditional
  shipping_fee_type?: string;
  supplierShippingFee?: number;
  naverTemplateNo?: string | null;
  naver_status_type?: string | null;
  origin_kind?: string | null; // present only after Desktop applies the migration
  driftFields?: unknown;       // app↔Naver drift (drift-scan) — hub drift filter
  tuningScore?: TuningBadgeData | null; // 좀비 통합 판정 (#264, computeZombieVerdict) — server-computed, null if scoring degraded
  /** 'NATIVE' | 'IMPORTED' | 'LINKED' — 네이버 가져오기 상품(IMPORTED)은 원가 정보가
   *  없어 supplierPrice=0으로 저장된다(#334-A2). 마진 표시 분기에 사용. */
  source?: string;
  /** 도매매 원본 상품번호. null이면 재고 폴링 대상에서 제외된다(근본병목,
   *  DISPOSITION_SNAPSHOT_ABSENCE_2026-09-06 §근본병목 규명) — 역import
   *  상품은 이 연결이 애초에 없어 운영자가 수동 연결해야 재고추적이 시작된다. */
  supplier_product_code?: string | null;
  /** B12 — 위 코드가 어느 도매처(플랫폼)의 것인지. 목록/상세 배지 표시용. */
  supplier_platform_code?: string | null;
}

type TabKey = 'all' | 'draft' | 'ready' | 'active' | 'pending' | 'oos' | 'reactivation' | 'revival' | 'lowMargin' | 'drift';
type ViewMode = 'list' | 'group';
type ScoredProduct = Product & {
  _hs: ReturnType<typeof calcHoneyScore>;
  _origin: OriginKind;   // hub source tag (#245)
};

// ─── Constants ────────────────────────────────────────────────────────────────

// 좀비 판정 (#264) — "좀비발견" 탭과 TuningBadge 배지가 서로 다른 기준으로
// 어긋나지 않도록, 둘 다 서버가 loadTuningScores()/computeZombieVerdict()로
// 계산해 넣어준 p.tuningScore.isZombie 하나만 본다(#261 폐기, 병행 기준 금지).
const isZombieProduct = (p: Product): boolean => p.tuningScore?.isZombie === true;

// Hub filter matrix (#245 §2-B). Low margin = net margin under the attention
// band (< 10%); drift = drift-scan found app↔Naver out-of-sync fields.
const netMarginOf = (p: Product): number =>
  calcHoneyScore({
    salePrice: p.salePrice, supplierPrice: p.supplierPrice, ...productMarginInputs(p),
    categoryId: p.naverCategoryCode ?? '', productName: p.name,
    keywords: p.keywords ?? [], tags: p.tags ?? [], hasMainImage: !!p.mainImage,
  }).netMarginRate;
const isLowMargin = (p: Product): boolean => netMarginOf(p) < 10;
// F1 (#295 연장, 2026-07-23): 꽃밭돌보기의 "재활성화 필요" 배지가 부활소와 다른
// 판정(raw status)을 써서 배지는 뜨는데 부활소는 0건인 모순이 있었다. 이제 부활소와
// 같은 getReactivationReason 단일 함수를 소비해 두 화면이 항상 같은 결과를 낸다.
const needsReactivation = (p: Product): boolean => !!getReactivationReason({
  ...p,
  createdAt:    p.createdAt    ? new Date(p.createdAt)    : undefined,
  lastSaleDate: p.lastSaleDate ? new Date(p.lastSaleDate) : undefined,
  updatedAt:    p.updatedAt    ? new Date(p.updatedAt)    : undefined,
});
const hasDrift = (p: Product): boolean => {
  const d = p.driftFields;
  if (!d) return false;
  if (Array.isArray(d)) return d.length > 0;
  if (typeof d === 'object') return Object.keys(d as Record<string, unknown>).length > 0;
  return false;
};

const TAB_CONFIG: Record<TabKey, {
  label: string; dot: string; dotLabel: string; filter: (p: Product) => boolean;
}> = {
  // SEED-SAVE C-4 (#62): segment order surfaces 작성중/발행대기 at the top. 'draft'
  // is now labelled 작성중 (the C-1 autosave model retired the "임시저장" wording),
  // and 'ready' (발행대기·green) is the new READY status the readiness-check promotes.
  // 작업 F-2 (#256 §1) — 꽃밭 돌보기 기본 뷰는 "발행/연동" 상품만(미발행=꿀통창고
  // 소관). 작성중(DRAFT)은 여기서 제외 — /crawl 또는 ?tab=draft로 진입(같은
  // 테이블 두 뷰). 라벨도 '전체'→'발행 전체'로 의미 명확화(#262).
  all:          { label: '발행 전체',      dot: 'bg-gray-400',   dotLabel: '',              filter: p => !!p.naverProductId },
  draft:        { label: '작성중',        dot: 'bg-gray-300',   dotLabel: '작성중',        filter: p => p.status === 'DRAFT' && !p.naverProductId },
  ready:        { label: '발행대기',      dot: 'bg-green-500',  dotLabel: '발행대기',      filter: p => p.status === 'READY' && !p.naverProductId },
  active:       { label: '판매중',        dot: 'bg-green-600',  dotLabel: '네이버 판매중', filter: p => p.status === 'ACTIVE' && !!p.naverProductId },
  pending:      { label: '네이버 등록 대기',     dot: 'bg-amber-400',  dotLabel: '네이버 등록 대기', filter: p => p.status === 'ACTIVE' && !p.naverProductId },
  // 작업 H-2 — 꽃밭 돌보기 전용 탭(oos/reactivation/lowMargin/drift)은 뷰 스코프를
  // naverProductId로 강제해 정원 창고 상품이 새어 들어오지 않게 한다.
  oos:          { label: '품절',          dot: 'bg-[#F63B28]',  dotLabel: '품절',          filter: p => p.status === 'OUT_OF_STOCK' && !!p.naverProductId },
  // C2 (2026-12-10): the filter mixes OUT_OF_STOCK / INACTIVE·HIDDEN / 30 days
  // without a sale (getReactivationReason), so '판매중지' was misleading.
  reactivation: { label: '재활성화 필요', dot: 'bg-orange-400', dotLabel: '재활성화',      filter: p => needsReactivation(p) && !!p.naverProductId },
  revival:      { label: '좀비꽃 발견',   dot: 'bg-purple-500', dotLabel: '좀비꽃',        filter: p => isZombieProduct(p) && !!p.naverProductId },
  lowMargin:    { label: '마진 낮음',     dot: 'bg-rose-500',   dotLabel: '마진 낮음',     filter: p => isLowMargin(p) && !!p.naverProductId },
  drift:        { label: '동기화 필요',   dot: 'bg-yellow-500', dotLabel: '동기화 필요',   filter: p => hasDrift(p) && !!p.naverProductId },
};

// 디스코드→웹앱 딥링크(DISCORD_TO_WEBAPP_EXPANSION_2026-09-06 §개선1) —
// 소싱추천의 /growth?highlight={recordId} 패턴을 전 알림으로 확장. ?from=
// 값별로 "이 알림 때문에 왔어요" 배너 문구를 재현해 디스코드에서 본 맥락이
// 웹앱 진입 순간 사라지지 않게 한다. 여기 없는 from 값은 조용히 배너를 생략.
// C2: Lucide icons instead of emoji (no emoji in JSX).
const HIGHLIGHT_FROM_BANNER: Record<string, { icon: typeof AlertTriangle; text: string }> = {
  stock:   { icon: PackageX,      text: '품절 알림에서 왔어요 — 대체상품 지정이나 판매중지를 확인해보세요' },
  price:   { icon: TrendingDown,  text: '가격 변동 알림에서 왔어요 — 마진 변화를 확인해보세요' },
  publish: { icon: CheckCircle2,  text: '발행 준비 완료 알림에서 왔어요' },
  margin:  { icon: AlertTriangle, text: '마진 경고 알림에서 왔어요 — 순마진이 낮아졌어요' },
};

// C2 (2026-12-10): two chip rows under the tabs. Both read existing fields
// only (no new verdict):
//   - store status   = naver_status_type
//   - supplier status = the latest inventory snapshot, with the same rules as
//     InventoryBadge (isPollFailure / pickSourcingLevel): no snapshot or a
//     lookup failure -> check needed; source gone, a non-selling supplier
//     status or qty 0 -> supplier out of stock; otherwise normal.
type NaverChip = 'all' | 'SALE' | 'OUTOFSTOCK' | 'SUSPENSION' | 'PROHIBITION';
const NAVER_CHIPS: { key: NaverChip; label: string; match: (st: string | null) => boolean }[] = [
  { key: 'all',         label: '전체',     match: () => true },
  { key: 'SALE',        label: '판매중',   match: st => st === 'SALE' || st === 'ON_SALE' },
  { key: 'OUTOFSTOCK',  label: '품절',     match: st => st === 'OUTOFSTOCK' },
  { key: 'SUSPENSION',  label: '판매중지', match: st => st === 'SUSPENSION' },
  { key: 'PROHIBITION', label: '판매금지', match: st => st === 'PROHIBITION' },
];
type SupplierChip = 'all' | 'ok' | 'waiting' | 'soldout' | 'check';
const SUPPLIER_CHIPS: { key: SupplierChip; label: string }[] = [
  { key: 'all',     label: '전체' },
  { key: 'ok',      label: '정상' },
  { key: 'waiting', label: dispositionCopy.resourceWaitLabel },
  { key: 'soldout', label: '공급사 품절' },
  { key: 'check',   label: '공급사 확인 필요' },
];
const SUPPLIER_GONE_STATUSES_C2 = ['not_found', 'not_on_sale'];
const SUPPLIER_SELLING = '\uD310\uB9E4\uC911'; // 판매중
function supplierChipOf(inv: InventoryBadgeData | undefined, naverProductId?: string | null): Exclude<SupplierChip, 'all'> {
  if (!inv) return 'check';
  // Supply cut is not a stock-out (#443): same RESOURCE verdict as the badge.
  const verdict = decideDisposition({ naverProductId, sourceGone: inv.sourceGone, qty: inv.qty, supplierStatus: inv.status, closedSource: inv.closedSource });
  if (verdict.action === 'RESOURCE') return 'waiting';
  const gone = !!inv.status && SUPPLIER_GONE_STATUSES_C2.includes(inv.status);
  if (gone) return 'soldout'; // unpublished drafts: nothing to replace in the store
  if (inv.qty < 0 || inv.status === 'unknown') return 'check';
  if (inv.status && inv.status !== SUPPLIER_SELLING) return 'soldout';
  if (inv.qty <= 0) return 'soldout';
  return 'ok';
}

// 정원창고 필터 밀도 완화(2026-07-13 P1·PRODUCT_IA_REDESIGN_V2) — 10개 버튼을
// 판매중/판매중지/좀비발견 3개 상시탭 + 나머지는 "더보기" 드롭다운으로 이동.
const PRIMARY_TAB_KEYS: TabKey[] = ['active', 'reactivation', 'revival'];
const MORE_TAB_KEYS: TabKey[] = (Object.keys(TAB_CONFIG) as TabKey[]).filter(
  k => !PRIMARY_TAB_KEYS.includes(k),
);

// SEED-SAVE C-4 — status segments for the default warehouse view. Order makes the
// authoring lifecycle legible: 작성중 → 발행대기 → 발행됨 → 품절 → 재활성화. 발행됨
// folds both ACTIVE variants (with/without naverProductId). A product lives in
// exactly one segment, so DRAFT/READY are surfaced as their own top sections
// instead of being buried as a gray dot in a flat list.
const STATUS_SEGMENTS: { key: TabKey; label: string; dot: string; match: (p: Product) => boolean }[] = [
  { key: 'draft',        label: '작성중',        dot: 'bg-gray-300',   match: p => p.status === 'DRAFT' },
  { key: 'ready',        label: '발행대기',      dot: 'bg-green-500',  match: p => p.status === 'READY' },
  { key: 'active',       label: '발행됨',        dot: 'bg-green-600',  match: p => p.status === 'ACTIVE' },
  { key: 'oos',          label: '품절',          dot: 'bg-[#F63B28]',  match: p => p.status === 'OUT_OF_STOCK' },
  { key: 'reactivation', label: '재활성화 필요', dot: 'bg-orange-400', match: p => needsReactivation(p) && !!p.naverProductId },
];

// Check readiness for Naver upload
function getReadinessIssues(p: Product): string[] {
  const issues: string[] = [];
  if (!p.naverCategoryCode || p.naverCategoryCode === '') issues.push('카테고리 미설정');
  if (!p.shippingTemplateId) issues.push('배송 템플릿 없음');
  if (!p.mainImage) issues.push('대표 이미지 없음');
  return issues;
}

// Shipping display info
function getShippingInfo(p: Product): { label: string; color: string; icon: 'free' | 'paid' | 'cond' } {
  const t = p.shippingType;
  if (t === 2) return { label: '무료', color: '#16a34a', icon: 'free' };
  if (t === 3) return {
    label: p.shippingFee > 0 ? `조건부(${(p.shippingFee / 1000).toFixed(0)}K)` : '조건부 무료',
    color: '#d97706', icon: 'cond',
  };
  return {
    label: p.shippingFee > 0 ? `유료 ${p.shippingFee.toLocaleString()}원` : '유료',
    color: p.shippingFee >= 5000 ? '#F63B28' : '#555',
    icon: 'paid',
  };
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function HoneyBadge({ score, grade }: { score: number; grade: string }) {
  const color: Record<string, true> = { S: true, A: true, B: true, C: true, D: true };
  return (
    <span className="gd-tone" data-tone={grade in color && grade !== 'D' ? 'ink' : 'red'}>
      <span className="inline-flex items-center gap-0.5 text-xs font-bold px-1.5 py-0.5 shrink-0 border">
        {score}<span className="opacity-60">{grade}</span>
      </span>
    </span>
  );
}

// 작업 H-3 — 좀비 지수 셀 (꽃밭 돌보기 전용). 점수 열을 대체한다.
// 좁은 열(72px)이라 숫자 + 상태 점만 노출하고, 좀비가 된 상세 사유는
// 이름칸의 TuningBadge(hover)에서 이미 보여준다(#233 과밀 방지). PRESENTATIONAL
// only — 판정은 서버 computeZombieVerdict 결과(p.tuningScore)를 그리기만 함(#62).
function ZombieIndexCell({ data }: { data?: TuningBadgeData | null }) {
  if (!data) {
    return (
      <div className="flex justify-center">
        <span className="text-xs" style={{ color: 'var(--gd-ink-62)' }}>—</span>
      </div>
    );
  }
  const dotColor = data.isZombie ? 'var(--gd-red)' : 'var(--gd-ink-62)';
  const numColor = data.isZombie ? 'var(--gd-red)' : 'var(--gd-ink)';
  return (
    <div className="flex items-center justify-center gap-1" title={`좀비 지수 ${data.score}`}>
      <span style={{ width: 6, height: 6, borderRadius: 999, background: dotColor, display: 'inline-block', flexShrink: 0 }} />
      <span style={{ fontSize: 12, fontWeight: 800, color: numColor }}>{data.score}</span>
    </div>
  );
}

// SEED-SAVE C-3 Step 5: 창고 status now uses the shared StageBadge so it matches
// 꿀통/대시보드 exactly. A warehouse row is always a real Product (linked).
function StatusDot({ product }: { product: Product }) {
  return (
    <div className="gd-tone flex items-center shrink-0" data-tone={product.status === 'OUT_OF_STOCK' || product.status === 'INACTIVE' || product.status === 'HIDDEN' ? 'red' : 'ink'}>
      <StageBadge linked productStatus={product.status} naverProductId={product.naverProductId} size="sm" />
    </div>
  );
}

// Hub status axis (#245/#244) — source tag + Naver registration status (#240) +
// revival-candidate grade, in one compact badge row on each product.
const ORIGIN_BADGE: Record<OriginKind, { t: string; bg: string; fg: string; bd: string }> = {
  IMPORTED:    { t: '연동',   bg: '#EFF6FF', fg: '#1d4ed8', bd: '#bfdbfe' },
  APP_CREATED: { t: '앱생성', bg: '#F0FDF4', fg: '#15803d', bd: '#bbf7d0' },
  HYBRID:      { t: '혼합',   bg: '#FAF5FF', fg: '#7e22ce', bd: '#e9d5ff' },
};
const NAVER_STATUS_KO: Record<string, string> = {
  SALE: '판매중', ON_SALE: '판매중', SUSPENSION: '판매중지', OUTOFSTOCK: '품절',
  CLOSE: '판매종료', PROHIBITION: '판매금지', DELETION: '삭제',
};
// D2 상품 목록: badges show red (warning) or ink, whatever the component's own
// palette is. The wrapper travels with the node into BadgeRail's "+N" popover.
function toned(tone: 'red' | 'ink', node: React.ReactNode) {
  return <span className="gd-tone" data-tone={tone}>{node}</span>;
}
function chip(text: string, fg: string, bg: string, bd: string, key: string) {
  return (
    <span key={key} style={{
      display: 'inline-flex', alignItems: 'center', fontSize: 10, fontWeight: 700,
      color: fg, background: bg, border: `1px solid ${bd}`, borderRadius: 6, padding: '1px 6px', whiteSpace: 'nowrap',
    }}>{text}</span>
  );
}
// 허브 상태축 배지(#245/#244/#240)를 *개별 항목*으로 돌려준다. 예전에는 3개를
// 한 묶음 div로 렌더했는데, 배지 레일이 우선순위로 줄을 세우려면 묶음을 풀어야
// 한다 — "연동"(메타)과 "판매중지"(상태)는 급수가 다르기 때문(#274).
function hubBadgeItems(p: ScoredProduct, rd?: { ready: boolean; passed: number; total: number }): BadgeRailItem[] {
  const o = ORIGIN_BADGE[p._origin];
  const registered = !!p.naverProductId;
  const st = p.naver_status_type ?? null;
  const live = st === 'SALE' || st === 'ON_SALE';
  const regChip = !registered
    ? { t: '미등록', fg: '#6B7280', bg: '#F9FAFB', bd: '#E5E7EB' }
    : live
      ? { t: NAVER_STATUS_KO[st!] ?? '판매중', fg: '#15803d', bg: '#F0FDF4', bd: '#bbf7d0' }
      : { t: st ? (NAVER_STATUS_KO[st] ?? st) : '등록됨', fg: '#b91c1c', bg: '#FEF2F2', bd: '#fecaca' };
  const readyChip = rd
    ? rd.ready
      ? { t: `발행 ${rd.passed}/${rd.total}`, fg: '#15803d', bg: '#F0FDF4', bd: '#bbf7d0' }
      : { t: `발행 ${rd.passed}/${rd.total}`, fg: '#b45309', bg: '#FFFBEB', bd: '#fde68a' }
    : null;
  const items: BadgeRailItem[] = [
    { key: 'origin', priority: BADGE_PRIORITY.origin, node: toned('ink', chip(o.t, o.fg, o.bg, o.bd, 'origin')) },
    { key: 'reg', priority: BADGE_PRIORITY.registration, node: toned(registered && !live ? 'red' : 'ink', chip(regChip.t, regChip.fg, regChip.bg, regChip.bd, 'reg')) },
  ];
  if (readyChip) {
    items.push({ key: 'ready', priority: BADGE_PRIORITY.readiness, node: toned(rd!.ready ? 'ink' : 'red', chip(readyChip.t, readyChip.fg, readyChip.bg, readyChip.bd, 'ready')) });
  }
  return items;
}

// ── 상품 배지 아이템 빌더 (#280/#274/#62) ──────────────────────────────────
// 데스크톱 목록 행과 모바일 카드가 **같은 배지 목록**을 쓰게 하는 단일 출처.
// 예전에는 목록 행에만 배지가 있고 모바일 카드에는 처분 권고·좀비 배지가 아예
// 없었다 — 같은 상품인데 기기를 바꾸면 앱의 판단이 사라지는 정보 비대칭이었다.
// 배지 구성을 JSX 안에 인라인으로 두면 한쪽만 고치는 사고가 반복되므로,
// 아이템 생성을 이 함수 하나로 모으고 소비처는 렌더 방식(폭·max)만 다르게 한다.
interface ProductBadgeCtx {
  inventory?: InventoryBadgeData;
  mismatch?: string;
  nameDiag?: NameBadgeData;
  readiness?: { ready: boolean; passed: number; total: number };
  /** 'sourcing' = 정원 창고(미발행), 'selling' = 꽃밭 돌보기(발행됨). #269 */
  mode: 'selling' | 'sourcing';
  /** SKU를 레일에 태울지. 모바일 카드는 SKU를 이미 따로 보여주므로 false. */
  includeSku?: boolean;
}

function buildProductBadgeItems(p: ScoredProduct, ctx: ProductBadgeCtx): Array<BadgeRailItem | null | false | undefined> {
  const dispositionInput = {
    salesCount: p.salesCount,
    lastSaleDate: p.lastSaleDate,
    naverProductId: p.naverProductId,
    naverStatusType: p.naver_status_type,
  };
  return [
    ctx.includeSku !== false && p.sku && {
      key: 'sku',
      priority: BADGE_PRIORITY.sku,
      node: <span className="text-xs font-mono" style={{ color: '#B0A0A8', whiteSpace: 'nowrap' }}>{p.sku}</span>,
    },
    ctx.inventory && {
      key: 'inventory',
      priority: inventoryBadgeRank(ctx.inventory, dispositionInput),
      node: toned(inventoryBadgeTone(ctx.inventory, ctx.mode, dispositionInput), <InventoryBadge inv={ctx.inventory} mode={ctx.mode} product={dispositionInput} hideOptionBadge />),
    },
    // W (2026-12-12): option sold-out pill as its own rail item. Inside the
    // stock badge it made one wide item that the narrow mobile card rail
    // folded behind "+N" (Desktop 12-12: desktop table showed it, cards not).
    ctx.inventory && hasPartialOptionSoldOut(ctx.inventory.optionStock) && {
      key: 'optionSoldOut',
      priority: BADGE_PRIORITY.optionSoldOut,
      node: toned('red', <OptionSoldOutBadge summary={ctx.inventory.optionStock as OptionStockSummary} />),
    },
    // ⚠️ 재연동 필요(근본병목 계열, IMPORTED_PRODUCT_DATA_GAPS_2026-09-06 §통합
    // 제안) — 역import 상품은 초기 import route가 supplier_product_code(재고
    // 폴링 키)와 naverCategoryCode(카테고리 의존 기능 키) 둘 다 안 채운 채
    // 들어온 경우가 있다. 결손 필드가 하나라도 있으면 "뭔가 덜 됐다"를 한
    // 배지로 통합 노출(#62 전상품공통) — 드로어를 열면 필드별 개별 복구
    // 카드(SupplierCodeConnect/CategoryCodeConnect)가 나온다.
    // MULTI_PLATFORM_SUPPLIER_CODE_2026-09-09 §버그수정 — 이전엔 "!p.
    // supplier_product_code"(코드 문자열 존재 여부)만 봐서, 잘못된 값(URL
    // 전체)이 저장돼도 "코드 있음"으로 오판해 배지가 사라졌다. 실제 재고추적
    // 성립 여부(ctx.inventory 유무)만이 정확한 판정 기준 — 코드 유무가 아니라
    // 재고 신호 유무로 판정해야 URL-저장 오류·오너클랜 미연동 등 모든 "코드는
    // 있지만 폴링이 안 되는" 사례를 놓치지 않는다(#62 전상품공통).
    !!p.naverProductId && (!ctx.inventory || !p.naverCategoryCode) && {
      key: 'reconnectNeeded',
      priority: BADGE_PRIORITY.stock,
      node: toned('red',
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10, fontWeight: 700, border: '1px solid', borderRadius: 6, padding: '1px 6px', whiteSpace: 'nowrap' }}>
          <Link2 size={9} /> 재연동 필요
        </span>
      ),
    },
    p.tuningScore && {
      key: 'tuning',
      priority: BADGE_PRIORITY.tuning,
      node: toned(p.tuningScore.isZombie ? 'red' : 'ink', <TuningBadge data={p.tuningScore} compact />),
    },
    ctx.mismatch && {
      key: 'mismatch',
      priority: BADGE_PRIORITY.mismatch,
      node: toned('red',
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10, fontWeight: 700, border: '1px solid', borderRadius: 6, padding: '1px 6px', whiteSpace: 'nowrap' }}>
          <AlertTriangle size={9} /> {ctx.mismatch}
        </span>
      ),
    },
    ctx.nameDiag && {
      key: 'nameGrade',
      priority: BADGE_PRIORITY.nameGrade,
      node: toned(ctx.nameDiag.grade === 'B' || ctx.nameDiag.grade === 'C' ? 'red' : 'ink', <NameDiagnosisBadge data={ctx.nameDiag} compact />),
    },
    ...hubBadgeItems(p, ctx.readiness),
  ];
}

function ShippingBadge({ product }: { product: Product }) {
  if (!product.shippingTemplateId) {
    return (
      <span className="inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded-lg"
        style={{ background: '#FFF0F5', color: '#F63B28', border: '1px solid #FFB3CE' }}>
        <Truck size={10} />
        <span className="font-semibold">미설정</span>
      </span>
    );
  }
  // Template connected but naverTemplateNo missing — Excel will have blank delivery template
  const noNaverNo = !!product.shippingTemplateId && !product.naverTemplateNo;
  const { label, color, icon } = getShippingInfo(product);
  const bg     = icon === 'free' ? '#f0fdf4' : icon === 'cond' ? '#fffbeb' : '#f9fafb';
  const border = icon === 'free' ? '#bbf7d0' : icon === 'cond' ? '#fde68a' : '#e5e7eb';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <span className="inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded-lg font-medium"
        style={{ background: bg, color, border: `1px solid ${border}` }}>
        <Truck size={10} />
        {label}
      </span>
      {noNaverNo && (
        <span className="gd-warn" style={{ fontSize: 9, fontWeight: 700, paddingLeft: 2 }}>
          네이버 번호 미입력
        </span>
      )}
    </div>
  );
}

function MarginCell({ hs, source, supplierPrice }: {
  hs: ReturnType<typeof calcHoneyScore>;
  source?: string;
  supplierPrice?: number;
}) {
  // A-2(#334): 네이버 가져오기(IMPORTED)는 네이버 API가 매입원가를 안 줘서
  // supplierPrice=0으로 저장된다 — 그 상태로 마진%를 그대로 보여주면 판매가
  // 전액이 이익인 것처럼 왜곡된 값(사실상 100%)을 보고하게 된다. 조용히 틀린
  // 숫자를 보여주는 대신 "아직 모른다"고 정직하게 표시한다(#325 정직한 미달성
  // 표시 원칙과 동일 사상).
  if (!hs.costKnown) {
    return (
      <div className="gd-warn text-right text-xs font-medium" title={costUnknown.tooltip}>
        {costUnknown.label}
      </div>
    );
  }
  const net = hs.netMarginRate;
  const danger = net < 5;
  return (
    <div className={`text-right text-xs font-bold ${danger ? 'gd-warn' : ''}`}>
      {danger && <AlertTriangle size={10} className="inline mr-0.5 mb-0.5" />}
      {net.toFixed(1)}%
    </div>
  );
}

// ─── Side Panel ───────────────────────────────────────────────────────────────

const won = (n: number) => `${(n ?? 0).toLocaleString('ko-KR')}원`;

// 작업 F — 연동 diff / 상태 반영 미리보기 데이터 shape (구 /products/link
// DiffPanel과 동일 API 재사용, 신규 엔드포인트 0). 흡수 탭(동기화/반영)에서만 사용.
interface SyncDiffData { inSync: boolean; diffs: Array<{ field: string; naver: unknown; app: unknown }>; naverSnapshot: Record<string, unknown>; app: Record<string, unknown>; }
type StatusPushTarget = 'OUTOFSTOCK' | 'SALE' | 'SUSPENSION';
interface StatusPushPreview { target: StatusPushTarget; previousStatusType: string | null; isOptionProduct: boolean; changedTopLevelFields: string[]; optionStockZeroed: number; stockQuantityChanged: boolean; statusTypeChanged: boolean; preservedFieldCount: number; }
const SYNC_FIELDS: Array<{ key: string; label: string; sor: 'naver' | 'app' }> = [
  { key: 'name', label: '상품명', sor: 'app' },
  { key: 'salePrice', label: '판매가', sor: 'app' },
  { key: 'stockQuantity', label: '재고', sor: 'naver' },
  { key: 'statusType', label: '상태', sor: 'naver' },
  { key: 'representativeImageUrl', label: '대표이미지', sor: 'app' },
];
const fmtSyncVal = (k: string, v: unknown) =>
  v == null ? '—' : k === 'salePrice' ? won(Number(v)) : k === 'statusType' ? (NAVER_STATUS_KO[String(v)] ?? String(v)) : k === 'representativeImageUrl' ? '이미지' : String(v);

// ── 동기화 탭 — 구 link/page.tsx DiffPanel의 sync 섹션 이식(#256 흡수) ──────────
function SyncTab({ productId }: { productId: string }) {
  const [data, setData] = useState<SyncDiffData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setLoading(true); setError(null); setData(null);
    fetch(`/api/products/${productId}/naver-sync`)
      .then((r) => r.json())
      .then((j) => { if (!alive) return; if (!j.success) throw new Error(j.error); setData(j); })
      .catch((e) => { if (alive) setError(e instanceof Error ? e.message : '비교 실패'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [productId]);
  if (loading) return <div className="text-center py-6" style={{ color: '#9ca3af' }}><Loader2 size={18} className="animate-spin mx-auto mb-1.5" /><p className="text-xs">비교 중...</p></div>;
  if (error) return <p className="text-sm" style={{ color: '#b91c1c' }}>{error}</p>;
  if (!data) return null;
  return (
    <>
      <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg mb-3 text-xs font-bold"
        style={{ background: data.inSync ? '#f0fdf4' : '#fffbeb', border: `1px solid ${data.inSync ? '#bbf7d0' : '#fde68a'}`, color: data.inSync ? '#15803d' : '#b45309' }}>
        {data.inSync ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
        {data.inSync ? '네이버와 동기화됨' : '차이가 있습니다'}
      </div>
      <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--border-neutral)' }}>
        <div className="grid text-xs font-bold" style={{ gridTemplateColumns: '1.1fr 1fr 1fr', color: '#6b7280', background: '#faf8f3', borderBottom: '1px solid var(--border-neutral)' }}>
          <div className="px-2.5 py-2">필드</div><div className="px-2.5 py-2">네이버</div><div className="px-2.5 py-2">앱</div>
        </div>
        {SYNC_FIELDS.map((f) => {
          const nv = data.naverSnapshot[f.key];
          const av = data.app[f.key];
          const differ = f.key !== 'stockQuantity' && data.diffs.some((d) => d.field === f.key);
          return (
            <div key={f.key} className="grid text-xs" style={{ gridTemplateColumns: '1.1fr 1fr 1fr', borderBottom: '1px solid #f3f0ea', background: differ ? '#fffdf6' : '#fff' }}>
              <div className="px-2.5 py-2 font-semibold" style={{ color: '#374151' }}>
                {f.label}
                <span className="ml-1 text-[9px] font-extrabold" style={{ color: f.sor === 'naver' ? '#1d4ed8' : '#F63B28' }}>{f.sor === 'naver' ? 'N' : '앱'}</span>
              </div>
              <div className="px-2.5 py-2 truncate" style={{ color: '#111827' }}>{fmtSyncVal(f.key, nv)}</div>
              <div className="px-2.5 py-2 truncate" style={{ color: differ ? '#b45309' : '#111827', fontWeight: differ ? 700 : 400 }}>{f.key === 'stockQuantity' ? '—' : fmtSyncVal(f.key, av)}</div>
            </div>
          );
        })}
      </div>
      <p className="text-[11px] mt-2.5" style={{ color: '#6b7280' }}>재고는 네이버가 기준값이라 비교하지 않습니다.</p>
      <p className="text-[11px] mt-1" style={{ color: '#9ca3af' }}>읽기 전용 비교입니다 — 실제 반영은 [반영] 탭에서.</p>
    </>
  );
}

// ── 반영 탭 — 상태(품절/재판매) 미리보기 + 가격·재고 반영(NaverPushPanel, #46 GO-gated) ──
// ── 반영 탭 — 상태 반영(품절/재판매/판매중지) + 처분 권고 원클릭 (#273/#277/#46) ──
// 처분 권고(disposition.ts)가 "무엇을 하라"고 판단하면, 이 탭이 그 판단을
// 실행 가능한 지점에 자연스럽게 녹인다: 권고 배너 → 추천 버튼 강조 → 미리보기
// → GO. 실제 스토어 쓰기는 반드시 미리보기 뒤 명시적 GO(운영자 클릭)로만
// 일어난다(#46 — dryRun:false + confirm:true 이중 게이트). 앱은 절대 자동 실행하지 않는다.
const STATUS_TARGET_META: Record<StatusPushTarget, { label: string; fg: string; bg: string; bd: string; icon: typeof PackageX }> = {
  OUTOFSTOCK: { label: '품절 처리', fg: '#b45309', bg: '#fffbeb', bd: '#fde68a', icon: PackageX },
  SALE:       { label: '재판매',    fg: '#15803d', bg: '#f0fdf4', bd: '#bbf7d0', icon: RotateCcw },
  SUSPENSION: { label: '판매중지',  fg: '#9a3412', bg: '#fff7ed', bd: '#fed7aa', icon: PauseCircle },
};

// Map a disposition action to a store status target.
// D-SOURCE-1 (2026-12-09): RESOURCE no longer suggests SUSPENSION — the operator
// keeps the listing visible and replaces the supplier via the substitute flow.
function dispositionToStatusTarget(action: DispositionAction): StatusPushTarget | null {
  if (action === 'MARK_OUT_OF_STOCK') return 'OUTOFSTOCK';
  if (action === 'SUSPEND') return 'SUSPENSION';
  return null; // SALE 복귀·DELETE_SAFE·NONE은 이 탭의 권고 대상이 아님
}

function PushTab({ productId, appSalePrice, recommendedTarget, recommendReason, onApplied }: {
  productId: string;
  appSalePrice: number;
  /** 처분 권고(#273)가 이 탭에 제안하는 상태 target. null이면 권고 없음. */
  recommendedTarget?: StatusPushTarget | null;
  /** 권고 근거 한 줄(꼬띠 보이스). */
  recommendReason?: string | null;
  /** 실제 반영(GO) 성공 후 목록 갱신용. */
  onApplied?: () => void;
}) {
  const [preview, setPreview] = useState<StatusPushPreview | null>(null);
  const [busy, setBusy] = useState<StatusPushTarget | null>(null);
  const [applying, setApplying] = useState(false);
  const [appliedMsg, setAppliedMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function doPreview(target: StatusPushTarget) {
    setBusy(target); setErr(null); setPreview(null); setAppliedMsg(null);
    try {
      const r = await fetch(`/api/products/${productId}/naver-status`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target, dryRun: true }),
      });
      const j = await r.json();
      if (!j.success) throw new Error(j.error ?? 'preview failed');
      setPreview(j as StatusPushPreview);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '미리보기 실패');
    } finally { setBusy(null); }
  }

  // 실제 반영(GO) — 비가역 스토어 쓰기(#46). 미리보기를 본 뒤에만, 그리고 운영자가
  // 확인 다이얼로그를 승인해야만 실행된다. dryRun:false + confirm:true 이중 게이트.
  async function doApply() {
    if (!preview) return;
    const meta = STATUS_TARGET_META[preview.target];
    const ok = window.confirm(
      `네이버 스토어에 "${meta.label}"을(를) 실제로 반영합니다.\n\n` +
      `이 작업은 네이버 상품을 직접 수정하며 되돌리려면 다시 반영해야 합니다.\n` +
      `변경 필드: ${preview.changedTopLevelFields.join(', ') || '없음'}\n\n계속할까요?`,
    );
    if (!ok) return;
    setApplying(true); setErr(null);
    try {
      const r = await fetch(`/api/products/${productId}/naver-status`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: preview.target, dryRun: false, confirm: true }),
      });
      const j = await r.json();
      if (!j.success) throw new Error(j.error ?? 'apply failed');
      if (!j.applied) throw new Error('반영이 실행되지 않았습니다(게이트 미통과).');
      setAppliedMsg(`${meta.label} 반영 완료 — 네이버 상태가 ${NAVER_STATUS_KO[preview.target] ?? preview.target}로 변경되었습니다.`);
      setPreview(null);
      onApplied?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : '반영 실패');
    } finally { setApplying(false); }
  }

  const noop = preview && preview.changedTopLevelFields.length === 0;

  return (
    <div>
      <p className="text-xs font-extrabold mb-2" style={{ color: '#111827' }}>상태 반영</p>

      {/* 처분 권고 배너(#273) — 앱이 판단한 "지금 할 일"을 실행 지점 바로 위에 노출. */}
      {recommendedTarget && (
        <div className="mb-2.5 rounded-xl overflow-hidden" style={{ border: `1px solid ${STATUS_TARGET_META[recommendedTarget].bd}` }}>
          <div className="px-3 py-1.5 text-[11px] font-extrabold flex items-center gap-1.5"
            style={{ background: STATUS_TARGET_META[recommendedTarget].bg, color: STATUS_TARGET_META[recommendedTarget].fg }}>
            <ShieldAlert size={12} /> 앱 추천 · {STATUS_TARGET_META[recommendedTarget].label}
          </div>
          {recommendReason && (
            <p className="px-3 py-2 text-[11px] leading-relaxed" style={{ color: '#6b7280' }}>{recommendReason}</p>
          )}
        </div>
      )}

      <div className="flex gap-2 flex-wrap">
        {(['OUTOFSTOCK', 'SUSPENSION', 'SALE'] as StatusPushTarget[]).map((t) => {
          const meta = STATUS_TARGET_META[t];
          const Icon = meta.icon;
          const isRec = recommendedTarget === t;
          return (
            <button key={t} onClick={() => void doPreview(t)} disabled={busy !== null || applying}
              className="inline-flex items-center gap-1.5 text-xs font-extrabold rounded-lg px-3 py-1.5"
              style={{
                color: meta.fg, background: meta.bg,
                border: isRec ? `2px solid ${meta.fg}` : `1px solid ${meta.bd}`,
                boxShadow: isRec ? `0 0 0 2px ${meta.bg}` : 'none',
                cursor: (busy || applying) ? 'not-allowed' : 'pointer',
              }}>
              {busy === t ? <Loader2 size={13} className="animate-spin" /> : <Icon size={13} />}{meta.label}
              {isRec && <span className="text-[9px] font-black" style={{ marginLeft: 2 }}>추천</span>}
            </button>
          );
        })}
      </div>

      {err && <p className="text-xs mt-2" style={{ color: '#b91c1c' }}>{err}</p>}
      {appliedMsg && (
        <div className="mt-2.5 flex items-start gap-1.5 px-2.5 py-2 rounded-lg" style={{ background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
          <CheckCircle2 size={13} style={{ color: '#15803d', flexShrink: 0, marginTop: 1 }} />
          <p className="text-[11px] leading-relaxed" style={{ color: '#15803d' }}>{appliedMsg}</p>
        </div>
      )}

      {preview && (
        <div className="mt-2.5 rounded-xl overflow-hidden" style={{ border: '1px solid #bfdbfe' }}>
          <div className="px-3 py-1.5 text-[11px] font-extrabold" style={{ background: '#eff6ff', color: '#1d4ed8' }}>반영 미리보기 (dry-run)</div>
          <div className="p-3 flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5 text-sm font-bold" style={{ color: '#111827' }}>
              <span className="text-[11px] font-semibold" style={{ color: '#6b7280' }}>상태 변경</span>
              {NAVER_STATUS_KO[preview.previousStatusType ?? ''] ?? preview.previousStatusType ?? '—'}
              <ChevronRight size={13} style={{ color: '#9ca3af' }} />
              <span style={{ color: STATUS_TARGET_META[preview.target].fg }}>{NAVER_STATUS_KO[preview.target] ?? preview.target}</span>
            </div>
            {preview.target === 'OUTOFSTOCK' && (
              <p className="text-xs" style={{ color: '#b45309' }}>
                {preview.isOptionProduct ? `옵션 재고 ${preview.optionStockZeroed}건이 0으로 설정됩니다.` : '재고가 0으로 설정됩니다.'}
              </p>
            )}
            {preview.target === 'SUSPENSION' && (
              <p className="text-xs" style={{ color: '#9a3412' }}>판매중지로 검색에서 내려가지만 상품 주소·리뷰·판매이력은 보존됩니다(재고 무변경).</p>
            )}
            <p className="text-[11px]" style={{ color: '#6b7280' }}>
              변경 필드: {preview.changedTopLevelFields.join(', ') || '없음'} · 나머지 {preview.preservedFieldCount}개 필드 보존
            </p>
            {noop ? (
              <div className="flex items-start gap-1.5 mt-1 px-2.5 py-1.5 rounded-lg" style={{ background: '#f9fafb', border: '1px solid #e5e7eb' }}>
                <CheckCircle2 size={13} style={{ color: '#6b7280', flexShrink: 0, marginTop: 1 }} />
                <p className="text-[11px] leading-relaxed" style={{ color: '#6b7280' }}>이미 해당 상태입니다 — 반영할 변경이 없습니다.</p>
              </div>
            ) : (
              <>
                <div className="flex items-start gap-1.5 mt-1 px-2.5 py-1.5 rounded-lg" style={{ background: '#fff7ed', border: '1px solid #fed7aa' }}>
                  <ShieldAlert size={13} style={{ color: '#c2410c', flexShrink: 0, marginTop: 1 }} />
                  <p className="text-[11px] leading-relaxed" style={{ color: '#9a3412' }}>실제 반영은 대표님 확인(GO) 후에만 실행됩니다. 네이버 스토어를 직접 수정하는 비가역 작업입니다.</p>
                </div>
                <button onClick={() => void doApply()} disabled={applying}
                  className="mt-1 inline-flex items-center justify-center gap-1.5 text-xs font-extrabold rounded-lg px-3 py-2"
                  style={{ color: '#fff', background: applying ? '#9ca3af' : '#dc2626', cursor: applying ? 'not-allowed' : 'pointer' }}>
                  {applying ? <Loader2 size={13} className="animate-spin" /> : <ShieldAlert size={13} />}
                  {applying ? '반영 중...' : `GO — ${STATUS_TARGET_META[preview.target].label} 실제 반영`}
                </button>
              </>
            )}
          </div>
        </div>
      )}
      <div className="mt-4">
        <NaverPushPanel productId={productId} appSalePrice={appSalePrice} />
      </div>
    </div>
  );
}

// 재고추적 연결(근본병목, DISPOSITION_SNAPSHOT_ABSENCE_2026-09-06 §근본병목
// 규명) — dome-inventory-poller는 supplier_product_code 있는 상품만 폴링한다.
// 네이버 역import 상품은 도매매 원본 연결이 애초에 없어(#231) code가 null →
// 폴링 대상에서 빠져 재고 신호가 영원히 0(disposition은 이를 "판정보류"로
// 정확히 처리하지만, 재고추적 자체는 죽어있다). 백엔드(api/products/[id]/
// supplier-code)는 완비돼 있었으나 호출할 UI 진입점이 없었던 게 진짜 병목 —
// 이 컴포넌트가 그 개입점이다(전 상품 공통 · #62).
// MULTI_PLATFORM_SUPPLIER_CODE_2026-09-09 §드로어 인라인 편집 — "꽃밭 돌보기"
// 드로어(SidePanel)는 값을 표시만 하고 고칠 방법이 없어, 공급처에서 단가가
//바뀌어도 별도 편집 페이지(/products/[id]/edit)로 가야만 반영할 수 있었다.
// 클릭 한 번으로 그 자리에서 값을 고치는 최소 단위 재사용 컴포넌트. 저장은
// 기존 PATCH 경로(onMutate=handleProductMutate)를 그대로 쓴다(#62 신규
// 엔드포인트 없음) — sanitizeProductWrite가 스키마 기반 allowlist라
// supplierPrice 등 스칼라 컬럼은 이미 쓰기 가능.
function InlineNumberField({ label, value, suffix, placeholder, onSave }: {
  label: string;
  value: number;
  suffix?: string;
  placeholder?: string;
  onSave: (n: number) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value || ''));
  const [saving, setSaving] = useState(false);

  const commit = async () => {
    const n = Number(draft.replace(/[^0-9.]/g, ''));
    if (!Number.isFinite(n) || n < 0) { setEditing(false); setDraft(String(value || '')); return; }
    setSaving(true);
    const ok = await onSave(n);
    setSaving(false);
    if (ok) setEditing(false);
  };

  if (editing) {
    return (
      <div className="flex justify-between items-center text-sm gap-2">
        <span style={{ color: '#888' }}>{label}</span>
        <div className="flex items-center gap-1">
          <input
            autoFocus
            type="text"
            inputMode="numeric"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void commit(); if (e.key === 'Escape') { setEditing(false); setDraft(String(value || '')); } }}
            className="w-24 text-right text-sm font-semibold px-1.5 py-0.5 rounded"
            style={{ border: '1px solid #F8DCE5' }}
          />
          <button onClick={() => void commit()} disabled={saving}
            className="text-[10px] font-bold px-1.5 py-0.5 rounded disabled:opacity-50"
            style={{ background: '#DB2777', color: '#fff' }}>
            {saving ? <Loader2 size={10} className="animate-spin" /> : '저장'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <button
      onClick={() => { setDraft(String(value || '')); setEditing(true); }}
      className="w-full flex justify-between text-sm text-left group"
    >
      <span style={{ color: '#888' }}>{label}</span>
      <span className="font-semibold group-hover:underline" style={{ color: value ? '#111827' : '#B08968' }}>
        {value ? `${value.toLocaleString()}${suffix ?? ''}` : (placeholder ?? '미입력')}
      </span>
    </button>
  );
}

// MULTI_PLATFORM_SUPPLIER_CODE_2026-09-09 — renamed from "도매매 코드 연결":
// the operator now sources from multiple wholesale platforms (도매매·오너클랜
// 등), so a platform-specific label was inaccurate. Input also now accepts a
// full product-page URL directly (parsed server-side via
// parse-supplier-code.ts) — the operator's natural action is "copy the
// product page link", not "find and extract just the number".
const PLATFORM_LABEL: Record<string, string> = { DMM: '도매매', OWC: '오너클랜' };

function SupplierCodeConnect({ productId, onConnect, existingCode }: {
  productId: string;
  onConnect: (id: string, code?: string) => Promise<{ matched: boolean; code: string | null; platformCode?: string | null; snapshot?: { qty: number; status: string } | null; pollNote?: string | null }>;
  /** 이미 저장된 코드(잘못 저장됐을 수 있는 값 포함) — 있으면 "정정" 모드로 시작. */
  existingCode?: string | null;
}) {
  // existingCode가 URL처럼 보이면(과거 버그로 링크 전체가 저장된 경우) 바로
  // 수동 정정 입력을 열어준다 — "자동 연결 시도"부터 다시 거칠 필요 없음.
  const looksBroken = !!existingCode && /^https?:\/\//i.test(existingCode);
  const [state, setState] = useState<'idle' | 'trying' | 'manual' | 'done' | 'error'>(looksBroken ? 'manual' : 'idle');
  const [manualCode, setManualCode] = useState('');
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [connectedCode, setConnectedCode] = useState<string | null>(null);
  const [connectedPlatform, setConnectedPlatform] = useState<string | null>(null);
  const [snapshotQty, setSnapshotQty] = useState<number | null>(null);
  const [pollNote, setPollNote] = useState<string | null>(null);

  const tryAuto = async () => {
    setState('trying'); setErrMsg(null);
    try {
      const r = await onConnect(productId);
      if (r.matched && r.code) {
        setConnectedCode(r.code);
        setConnectedPlatform(r.platformCode ?? null);
        setSnapshotQty(r.snapshot ? r.snapshot.qty : null);
        setPollNote(r.pollNote ?? null);
        setState('done');
      } else {
        setState('manual'); // 자동매칭 실패 — 수동 입력으로 폴백
      }
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : '연결 실패');
      setState('error');
    }
  };

  const submitManual = async () => {
    const code = manualCode.trim();
    if (!code) return;
    setState('trying'); setErrMsg(null);
    try {
      const r = await onConnect(productId, code);
      setConnectedCode(r.code ?? code);
      setConnectedPlatform(r.platformCode ?? null);
      setSnapshotQty(r.snapshot ? r.snapshot.qty : null);
      setPollNote(r.pollNote ?? null);
      setState('done');
    } catch (e) {
      // 422(파싱실패) 등 서버가 준 안내문을 그대로 노출(#231) — 링크를
      // 못 알아봤을 때 "무슨 코드인지 모르겠다"는 정직한 사유가 뜬다.
      setErrMsg(e instanceof Error ? e.message : '연결 실패');
      setState('manual');
    }
  };

  if (state === 'done') {
    const platformLabel = connectedPlatform ? PLATFORM_LABEL[connectedPlatform] ?? connectedPlatform : null;
    if (pollNote === 'PLATFORM_NOT_WIRED') {
      // 코드는 정확히 저장됐지만, 그 플랫폼의 실제 재고 연동이 아직 준비중
      // (예: 오너클랜 API 인증정보 미확보) — 억지로 성공처럼 보이지 않는다.
      return (
        <div className="rounded-lg p-2.5" style={{ background: '#EFF6FF', border: '1px solid #BFDBFE' }}>
          <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: '#1D4ED8' }}>
            <CheckCircle2 size={12} />
            {platformLabel ?? '상품'} 코드 저장됨 · {connectedCode}
          </div>
          <p className="text-[10px] leading-relaxed mt-1" style={{ color: '#1e3a8a' }}>
            {platformLabel ?? '이 플랫폼'} 재고 자동연동은 아직 준비중이에요 — API 연동이 완료되면 이 코드로 바로 추적이 시작돼요.
          </p>
        </div>
      );
    }
    return (
      <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: '#15803d' }}>
        <CheckCircle2 size={12} />
        {platformLabel && (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded"
            style={{ background: '#DCFCE7', color: '#15803d', border: '1px solid #86efac' }}>
            {platformLabel}
          </span>
        )}
        {snapshotQty !== null
          ? `재고추적 시작됨 · 현재고 ${snapshotQty}`
          : `연결됨 · ${connectedCode} · 곧 확인`}
      </div>
    );
  }

  return (
    <div className="rounded-lg p-2.5" style={{ background: '#FFFBEB', border: '1px solid #FDE68A' }}>
      <div className="flex items-center gap-1.5 mb-1.5">
        <AlertTriangle size={11} style={{ color: '#b45309' }} />
        <span className="text-[11px] font-bold" style={{ color: '#b45309' }}>
          {looksBroken ? '저장된 링크를 알아보지 못했어요 · 정정 필요' : '재고추적 연결 필요'}
        </span>
      </div>
      <p className="text-[10px] leading-relaxed mb-2" style={{ color: '#92400e' }}>
        {looksBroken
          ? '상품 페이지 링크가 그대로 저장돼 있어 재고를 못 가져왔어요 — 아래에 다시 붙여넣으면 자동으로 코드만 뽑아 저장해요.'
          : '공급처 원본 코드가 없어 재고 폴링 대상에서 빠져 있어요 — 연결하면 다음 폴링부터 재고 신호가 쌓여요.'}
      </p>
      {state === 'manual' ? (
        <div className="flex items-center gap-1.5">
          <input
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="상품 페이지 링크 또는 상품번호"
            className="flex-1 min-w-0 text-xs px-2 py-1.5 rounded-md"
            style={{ border: '1px solid #FDE68A', background: '#fff' }}
          />
          <button onClick={() => void submitManual()} disabled={!manualCode.trim()}
            className="shrink-0 text-[11px] font-bold px-2.5 py-1.5 rounded-md disabled:opacity-40"
            style={{ background: '#b45309', color: '#fff' }}>
            연결
          </button>
        </div>
      ) : (
        <button onClick={() => void tryAuto()} disabled={state === 'trying'}
          className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1.5 rounded-md disabled:opacity-60"
          style={{ background: '#b45309', color: '#fff' }}>
          {state === 'trying' ? <Loader2 size={11} className="animate-spin" /> : <Link2 size={11} />}
          {state === 'trying' ? '연결 시도 중...' : '상품 코드 연결'}
        </button>
      )}
      {(state === 'error' || state === 'manual') && errMsg && (
        <p className="text-[10px] mt-1.5" style={{ color: '#b91c1c' }}>{errMsg}</p>
      )}
    </div>
  );
}

// 카테고리 백필(결손B, IMPORTED_PRODUCT_DATA_GAPS_2026-09-06 §Code 인계(B)) —
// 역import 상품은 초기 import route가 naverCategoryCode도 안 채운 채 들어온
// 경우가 있다(발행 6개 중 5개). 네이버엔 실제 카테고리가 있으므로(발행돼
// 판매중) getProduct(GET)으로 가져와 채운다. 수동 입력은 없다 — 카테고리
// 코드는 운영자가 암기할 값이 아니라서(#231), 네이버 GET 실패/무효면 정직하게
// "수동 확인 필요"만 알리고 억지로 채우지 않는다. SupplierCodeConnect와 같은
// 자리(재고·배송 섹션)에 병렬 노출 — A/B 둘 다 "역import 결손" 계열(#62).
function CategoryCodeConnect({ productId, onBackfill }: {
  productId: string;
  onBackfill: (id: string) => Promise<{ matched: boolean; code: string | null; error?: string }>;
}) {
  const [state, setState] = useState<'idle' | 'trying' | 'done' | 'failed'>('idle');
  const [code, setCode] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const tryBackfill = async () => {
    setState('trying'); setErrMsg(null);
    try {
      const r = await onBackfill(productId);
      if (r.matched && r.code) {
        setCode(r.code);
        setState('done');
      } else {
        setErrMsg(r.error ?? '네이버에서 못 가져옴 — 수동 확인 필요');
        setState('failed');
      }
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : '네이버에서 못 가져옴 — 수동 확인 필요');
      setState('failed');
    }
  };

  if (state === 'done') {
    return (
      <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: '#15803d' }}>
        <CheckCircle2 size={12} /> 카테고리 연결됨 · {code}
      </div>
    );
  }

  return (
    <div className="rounded-lg p-2.5" style={{ background: '#FFFBEB', border: '1px solid #FDE68A' }}>
      <div className="flex items-center gap-1.5 mb-1.5">
        <AlertTriangle size={11} style={{ color: '#b45309' }} />
        <span className="text-[11px] font-bold" style={{ color: '#b45309' }}>카테고리 정보 없음</span>
      </div>
      <p className="text-[10px] leading-relaxed mb-2" style={{ color: '#92400e' }}>
        네이버엔 실제 카테고리가 있어요 — 가져오면 카테고리 정합성검사·처분권고가 이 상품에도 작동해요.
      </p>
      <button onClick={() => void tryBackfill()} disabled={state === 'trying'}
        className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1.5 rounded-md disabled:opacity-60"
        style={{ background: '#b45309', color: '#fff' }}>
        {state === 'trying' ? <Loader2 size={11} className="animate-spin" /> : <Link2 size={11} />}
        {state === 'trying' ? '가져오는 중...' : '네이버에서 가져오기'}
      </button>
      {state === 'failed' && errMsg && (
        <p className="text-[10px] mt-1.5" style={{ color: '#b91c1c' }}>{errMsg}</p>
      )}
    </div>
  );
}

function SidePanel({ product, inventory, onClose, onDelete, onMutate, onReset, onStockSync, onStatusApplied, onConnectSupplierCode, onBackfillCategory }: {
  product: ScoredProduct;
  inventory?: InventoryBadgeData;
  onClose: () => void;
  onDelete: (id: string) => void;
  onMutate: (id: string, patch: Partial<Product>) => Promise<boolean>;
  onReset: (id: string) => Promise<boolean>;
  onStockSync: () => Promise<string>;
  onStatusApplied: () => void;
  onConnectSupplierCode: (id: string, code?: string) => Promise<{ matched: boolean; code: string | null; platformCode?: string | null; snapshot?: { qty: number; status: string } | null; pollNote?: string | null }>;
  onBackfillCategory: (id: string) => Promise<{ matched: boolean; code: string | null; error?: string }>;
}) {
  const { _hs: hs } = product;
  const issues = getReadinessIssues(product);
  const [mutating, setMutating] = useState(false);
  const [stockMsg, setStockMsg] = useState<string | null>(null);
  // R-2 (rev58 운영자 스크린샷) — 하단 액션 11개 과밀(#233) 교정용 더보기 메뉴.
  const [showMoreActions, setShowMoreActions] = useState(false);
  // 리셋 only for 연동(IMPORTED/HYBRID) — an APP_CREATED product has no origin.
  const canReset = product._origin === 'IMPORTED' || product._origin === 'HYBRID';
  // 작업 F — 네이버 연동 상품만 동기화/반영/품절대체 탭을 보여준다(#256 흡수).
  const isLinked = !!product.naverProductId;
  // 처분 권고(#273) — 반영 탭이 "지금 할 일"을 실행 지점에 노출하도록 판정을 계산한다.
  // 재고 신호(sourceGone·qty·daysOutOfStock)는 inventory에서, 자산 신호(salesCount·
  // lastSaleDate)는 product에서 가져와 disposition.ts 단일 권위로 판정(#62).
  const dispositionVerdict = decideDisposition({
    salesCount: product.salesCount,
    lastSaleDate: product.lastSaleDate,
    naverProductId: product.naverProductId,
    naverStatusType: product.naver_status_type,
    sourceGone: inventory?.sourceGone,
    qty: inventory?.qty,
    supplierStatus: inventory?.status,
    daysOutOfStock: inventory?.daysOutOfStock,
    closedSource: inventory?.closedSource,
  });
  const recommendedStatusTarget = dispositionToStatusTarget(dispositionVerdict.action);
  const recommendReason = (() => {
    if (dispositionVerdict.action === 'SUSPEND') return '2주 넘게 품절이에유. 순위 깎이기 전에 잠깐 내려두어유 — 리뷰는 안 사라져유.';
    if (dispositionVerdict.action === 'RESOURCE') return dispositionVerdict.hasAssets
      ? '공급처가 사라졌지만 팔린 적 있는 꽃이에유. 지우지 말고 판매중지 후 다른 공급처를 찾아주어유.'
      : '공급처가 사라진 꽃이에유. 지우지 말고 판매중지 후 다른 공급처를 찾아주어유.';
    if (dispositionVerdict.action === 'MARK_OUT_OF_STOCK') return '지금 주문 들어오면 취소해야 해유. 대체상품을 정하거나, 판매 이력이 없으면 판매중지해도 안전해유.';
    return null;
  })();
  const appDriftCount = (() => {
    const d = product.driftFields;
    const arr = Array.isArray(d) ? d : [];
    const APP_SOR = new Set(['name', 'salePrice', 'representativeImageUrl']);
    return arr.filter((f) => APP_SOR.has(String(f))).length;
  })();
  const TABS: PanelTabDef[] = [
    { key: 'info', label: '정보', badge: null },
    ...(isLinked ? [
      { key: 'sync', label: '동기화', badge: appDriftCount > 0 ? { text: `${appDriftCount}필드`, tone: 'amber' as const } : null },
      { key: 'push', label: '반영', badge: appDriftCount > 0 ? { dot: true, tone: 'blue' as const } : null },
      { key: 'substitute', label: '품절대체', badge: null },
    ] : []),
  ];
  const [tab, setTab] = useState<'info' | 'sync' | 'push' | 'substitute'>('info');
  // T (2026-12-12): substitute finder opened from the option sold-out pill.
  const [substituteOpen, setSubstituteOpen] = useState(false);
  // Confirm-gated (#46) status mutation with optimistic update + rollback (handled
  // by onMutate). 부활소 이동 = INACTIVE (재활성화 대기열로).
  const STATUS_LABEL: Record<string, string> = {
    DRAFT: '작성중', READY: '발행대기', ACTIVE: '판매중',
    OUT_OF_STOCK: '품절', INACTIVE: '부활소(비활성)', HIDDEN: '숨김',
  };
  const changeStatus = async (next: string, confirmMsg: string) => {
    if (next === product.status) return;
    if (!window.confirm(confirmMsg)) return;
    setMutating(true);
    try {
      const ok = await onMutate(product.id, { status: next });
      if (ok) onClose(); // close so the list reflects the change (panel holds a snapshot)
    } finally { setMutating(false); }
  };
  // R-2 — 품절 처리/재판매는 [반영] 탭(naver-status)에 이미 있어 여기선 제거(중복).
  // 공급사 재고 동기화 — 기존 stock-check 재사용 (confirm 게이트).
  const stockSync = async () => {
    if (!window.confirm('공급사 재고를 동기화할까요? (공급사 URL이 등록된 상품의 품절/가격을 갱신)')) return;
    setMutating(true);
    try { setStockMsg(await onStockSync()); } finally { setMutating(false); }
  };
  // 리셋 — 앱에서 손본 내용을 연동 원본으로 되돌림 (비가역 · confirm 게이트).
  const resetToOrigin = async () => {
    if (!canReset) return;
    if (!window.confirm(
      '리셋하면 상품명·이미지·가격이 공급사/네이버 원본으로 되돌아갑니다.\n' +
      '주의: 수동으로 정정한 내용(SEO 상품명·가격 등)이 유실될 수 있습니다.\n' +
      '(원산지 등 검증 필드는 보존됩니다.)\n\n비가역입니다. 진행할까요?'
    )) return;
    setMutating(true);
    try {
      const ok = await onReset(product.id);
      if (ok) onClose();
    } finally { setMutating(false); }
  };
  return (
    <div className="fixed inset-y-0 right-0 w-[min(720px,50vw)] min-w-[420px] bg-white shadow-2xl z-50 flex flex-col"
      style={{ borderLeft: '1.5px solid #F8DCE5' }}>
      {/* 작업 F 보강1 — 헤더에 썸네일+상품명+상태를 노출(구 헤더는 상태점만 있어
          이름조차 스크롤해야 보였음). 프리미엄 SaaS 패턴(#212 zone3 미러). */}
      <div className="flex items-center gap-2.5 px-4 py-3" style={{ borderBottom: '1.5px solid #F8DCE5' }}>
        {product.mainImage
          ? <img src={product.mainImage} alt="" className="w-10 h-10 rounded-lg object-cover flex-shrink-0" />
          : <div className="w-10 h-10 rounded-lg flex-shrink-0" style={{ background: '#f3f4f6' }} />}
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-extrabold truncate" style={{ color: '#111827' }}>{product.name}</p>
          <div className="mt-0.5"><StatusDot product={product} /></div>
        </div>
        <button onClick={onClose} className="p-1.5 hover:bg-pink-50 rounded-lg transition flex-shrink-0">
          <X size={16} style={{ color: '#9CA3AF' }} />
        </button>
      </div>

      <PanelTabs tabs={TABS} active={tab} onChange={(k) => setTab(k as typeof tab)} ariaLabel="상품 상세 탭" />

      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {tab === 'info' && (
          <>
            {/* 작업 F-3 (PANEL_REDESIGN_SPEC_2026-07-17) — 섹션 순서 = 셀러 작업
                순서(급한 순). R4: 좀비사유+지금할일+핵심지표는 스크롤 없이 보여야
                함 → 최상단 3개 배치. R3: 라벨 통일(11px·600·#9CA3AF·uppercase 금지). */}

            {/* 1. 좀비 사유 (#264) — 라벨 없음, 카드 자체가 신호. 좀비 아니면 조용히. */}
            {product.tuningScore?.isZombie && (
              <div className="rounded-2xl p-3.5" style={{ background: '#fef2f2', border: '1px solid #fca5a5' }}>
                <div className="flex items-center gap-1.5 mb-1.5">
                  <Skull size={13} style={{ color: '#b91c1c' }} />
                  <span className="text-xs font-extrabold" style={{ color: '#b91c1c' }}>좀비꽃 발견</span>
                </div>
                {product.tuningScore.reasons.length > 0 && (
                  <ul className="pl-4 mb-2 text-xs leading-relaxed" style={{ color: '#7f1d1d' }}>
                    {product.tuningScore.reasons.map((r, i) => <li key={i}>{r}</li>)}
                  </ul>
                )}
                <p className="px-2 py-1.5 rounded-md text-xs leading-relaxed" style={{ background: '#fff1f2', color: '#9f1239' }}>
                  {kkottiZombieLine(product.tuningScore.zombieReason)}
                </p>
              </div>
            )}

            {/* 2. 지금 할 일 — R1: 미흡 항목 있을 때만 렌더(빈 "완료" 카드도 소음). */}
            {issues.length > 0 && (
              <div className="rounded-2xl p-4" style={{ background: '#FFF0F5', border: '1px solid #F8DCE5' }}>
                <p className="text-[11px] font-semibold mb-2" style={{ color: '#9CA3AF' }}>지금 할 일</p>
                {issues.map((issue, i) => (
                  <p key={i} className="text-xs text-red-500 flex items-center gap-1.5 mt-1 first:mt-0">
                    <AlertTriangle size={10} /> {issue}
                  </p>
                ))}
              </div>
            )}

            {/* 3. 한눈에 보기 — R2: 꿀통지수·SEO만(순마진은 4.가격 섹션에서 1회만). */}
            <div className="rounded-2xl p-4" style={{ background: '#FFF0F5', border: '1px solid #F8DCE5' }}>
              <p className="text-[11px] font-semibold mb-2" style={{ color: '#9CA3AF' }}>한눈에 보기</p>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold" style={{ color: '#555' }}>꿀통지수</span>
                <HoneyBadge score={hs.total} grade={hs.grade} />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs" style={{ color: '#888' }}>SEO 검색최적화</span>
                <span className="text-xs font-bold text-gray-800">{hs.seoScore}점</span>
              </div>
            </div>

            {/* 4. 가격 — 마진 수치의 유일한 출처(중복 제거, R2). 순마진율 행이
                구 하단바 "마진 재계산(읽기)"을 흡수(R-2, 맥락 일치). */}
            <div className="space-y-2">
              <p className="text-[11px] font-semibold" style={{ color: '#9CA3AF' }}>가격</p>
              {/* A-2(#334): 네이버 가져오기(IMPORTED)는 API가 매입원가를 안 줘서
                  supplierPrice=0으로 저장된다 — 마진율·순마진율을 그대로 계산해
                  보여주면 왜곡된 값(사실상 100%)이 나온다. 조용히 틀린 숫자를
                  보여주는 대신 공급가 입력 전까지는 정직하게 "계산 불가"로 표시. */}
              {!hasCost(product.supplierPrice) ? (
                <>
                  {/* MULTI_PLATFORM_SUPPLIER_CODE_2026-09-09 — 이 드로어(꽃밭
                      돌보기)엔 편집 UI가 없어 별도 편집 페이지로 가야만 공급가를
                      채울 수 있었다. 변동 가능성이 큰 값(오너클랜/도매매에서
                      단가가 바뀔 때)을 보는 자리에서 바로 고칠 수 있게 인라인
                      편집을 둔다 — /products/[id]/edit의 ProductBasicForm과
                      같은 PATCH 경로(handleProductMutate)를 재사용(#62). */}
                  <InlineNumberField
                    label="도매가 (공급가)"
                    value={product.supplierPrice}
                    placeholder="미입력"
                    suffix="원"
                    onSave={(n) => onMutate(product.id, { supplierPrice: n })}
                  />
                  <div className="flex justify-between text-sm">
                    <span style={{ color: '#888' }}>판매가</span>
                    <span className="font-semibold text-gray-800">{product.salePrice.toLocaleString()}원</span>
                  </div>
                  <p className="text-xs rounded-lg px-2 py-1.5" style={{ background: '#FFF7ED', color: '#B08968' }}>
                    {costUnknown.label} — {costUnknown.tooltip}
                  </p>
                </>
              ) : (
                <>
                  <InlineNumberField
                    label="도매가 (공급가)"
                    value={product.supplierPrice}
                    suffix="원"
                    onSave={(n) => onMutate(product.id, { supplierPrice: n })}
                  />
                  {([
                    ['판매가', `${product.salePrice.toLocaleString()}원`, false],
                    ['마진율', `${hs.marginRate.toFixed(1)}%`, false],
                    ['순마진율', `${hs.netMarginRate.toFixed(1)}%`, hs.netMarginRate < 5],
                  ] as [string, string, boolean][]).map(([k, v, danger]) => (
                    <div key={k} className="flex justify-between text-sm">
                      <span style={{ color: '#888' }}>{k}</span>
                      <span className={`font-semibold ${danger ? 'text-red-600' : 'text-gray-800'}`}>{v}</span>
                    </div>
                  ))}
                </>
              )}
            </div>

            {/* 5. 재고 · 배송 — 고아 텍스트였던 공급사명을 소속 섹션으로 편입(R3). */}
            <div className="space-y-2">
              <p className="text-[11px] font-semibold" style={{ color: '#9CA3AF' }}>재고 · 배송</p>
              {product.supplierName && (
                <div className="flex items-center justify-between">
                  <span className="text-xs" style={{ color: '#888' }}>공급사</span>
                  <span className="text-xs font-semibold" style={{ color: '#555' }}>{product.supplierName}</span>
                </div>
              )}
              {/* B12(OPERATOR_FEEDBACK_TRIAGE) — 도매처별 상품번호가 어느
                  플랫폼(도매매/오너클랜 등) 것인지 배지로 구분 표시. */}
              {product.supplier_product_code && (
                <div className="flex items-center justify-between">
                  <span className="text-xs" style={{ color: '#888' }}>공급처 코드</span>
                  <span className="inline-flex items-center gap-1">
                    {product.supplier_platform_code && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded"
                        style={{ background: '#FFF0F5', color: '#F63B28', border: '1px solid #F8DCE5' }}>
                        {PLATFORM_LABEL[product.supplier_platform_code] ?? product.supplier_platform_code}
                      </span>
                    )}
                    <span className="text-xs font-semibold" style={{ color: '#555' }}>{product.supplier_product_code}</span>
                  </span>
                </div>
              )}
              {inventory ? (
                <div className="flex items-center justify-between">
                  <span className="text-xs" style={{ color: '#888' }}>재고</span>
                  <InventoryBadge
                    inv={inventory}
                    onFindSubstitute={() => setSubstituteOpen(true)}
                    product={{
                      salesCount: product.salesCount,
                      lastSaleDate: product.lastSaleDate,
                      naverProductId: product.naverProductId,
                      naverStatusType: product.naver_status_type,
                    }}
                  />
                </div>
              ) : (
                // MULTI_PLATFORM_SUPPLIER_CODE_2026-09-09 — 코드가 이미 있어도
                // 스냅샷(inventory)이 없으면(URL이 잘못 저장됐거나, 플랫폼
                // 재고연동이 아직 준비중인 경우) 계속 노출해 정정할 수 있게
                // 한다. 예전엔 "코드 있음=끝"으로 보고 숨겨서, 잘못 저장된
                // 값을 고칠 방법이 UI에 아예 없었다(이번 세션 실측 결함).
                <SupplierCodeConnect
                  productId={product.id}
                  onConnect={onConnectSupplierCode}
                  existingCode={product.supplier_product_code ?? null}
                />
              )}
              {/* 결손B(카테고리) — 결손A(재고코드)와 같은 "역import 데이터 결손"
                  계열이라 같은 섹션에 병렬 노출한다(IMPORTED_PRODUCT_DATA_GAPS_
                  2026-09-06 §통합 제안). isLinked(발행)만 대상 — 미발행 상품은
                  카테고리 정합성검사 대상이 아니다. */}
              {isLinked && !product.naverCategoryCode && (
                <CategoryCodeConnect productId={product.id} onBackfill={onBackfillCategory} />
              )}
              <div className="flex items-center justify-between">
                <span className="text-xs" style={{ color: '#888' }}>배송</span>
                <ShippingBadge product={product} />
              </div>
              {product.shippingTemplateName && (
                <p className="text-xs font-mono text-right" style={{ color: '#B0A0A8' }}>{product.shippingTemplateName}</p>
              )}
            </div>

            {/* 6. 네이버 정보 — 연동 상품만(#256 §5 미러). */}
            {isLinked && (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold" style={{ color: '#9CA3AF' }}>네이버 정보</p>
                <div className="flex items-center justify-between">
                  <span className="text-xs" style={{ color: '#888' }}>상품번호</span>
                  <span className="text-xs font-mono" style={{ color: '#555' }}>{product.naverProductId}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs" style={{ color: '#888' }}>상태</span>
                  <span className="text-xs font-semibold" style={{ color: '#555' }}>
                    {NAVER_STATUS_KO[product.naver_status_type ?? ''] ?? product.naver_status_type ?? '—'}
                  </span>
                </div>
              </div>
            )}

            {/* 7. 상품 정보 — 항상 노출되는 기본 메타(라벨 5개 이상 확보용 겸용, R3). */}
            <div className="space-y-2">
              <p className="text-[11px] font-semibold" style={{ color: '#9CA3AF' }}>상품 정보</p>
              <div className="flex items-center justify-between">
                <span className="text-xs" style={{ color: '#888' }}>상품코드</span>
                <span className="text-xs font-mono" style={{ color: '#555' }}>{product.sku}</span>
              </div>
              {product.createdAt && (
                <div className="flex items-center justify-between">
                  <span className="text-xs" style={{ color: '#888' }}>등록일</span>
                  <span className="text-xs" style={{ color: '#555' }}>{product.createdAt.slice(0, 10)}</span>
                </div>
              )}
            </div>

            {/* 9. 꼬띠 한마디 — 라벨 없음, 좀비 아닐 때만(1.과 중복 방지). */}
            {!product.tuningScore?.isZombie && (
              <div className="rounded-2xl px-4 py-3" style={{ background: '#FFF0F5', border: '1px solid #FFB3CE' }}>
                <p className="text-xs font-bold mb-1" style={{ color: '#F63B28' }}>꼬띠 한마디</p>
                <p className="text-xs leading-relaxed" style={{ color: '#FF6B8A' }}>{hs.kkottiDialogue}</p>
              </div>
            )}
          </>
        )}

        {tab === 'sync' && <SyncTab productId={product.id} />}
        {tab === 'push' && <PushTab productId={product.id} appSalePrice={product.salePrice} recommendedTarget={recommendedStatusTarget} recommendReason={recommendReason} onApplied={onStatusApplied} />}
        {tab === 'substitute' && (
          // 작업2 (#295, 2026-07-23) — raw status 직접비교 대신 disposition.ts
          // 단일 권위(dispositionVerdict)를 소비. action==='NONE'이면 개입 불필요.
          <SubstituteEditor productId={product.id} isOutOfStock={dispositionVerdict.action !== 'NONE'} />
        )}
      </div>
      <div className="p-4 flex flex-col gap-2" style={{ borderTop: '1.5px solid #F8DCE5' }}>
        {/* R-2 (rev58 운영자 스크린샷) — 하단 액션 11개 과밀(#233) 교정.
            이동 경로(꽃단장/발행준비/상세)는 자주 쓰는 화면전환이라 유지·
            "액션" 카운트에서 별도(#245 §2-C). */}
        <div className="grid grid-cols-3 gap-2">
          <Link href={`/studio?product=${product.id}`}
            className="flex flex-col items-center justify-center gap-1 py-2 rounded-xl text-[11px] font-semibold transition"
            style={{ color: '#7e22ce', background: '#FAF5FF', border: '1px solid #e9d5ff' }} title="온실 아틀리에에서 꽃단장">
            <Palette size={15} /> 꽃단장
          </Link>
          <Link href={`/products/${product.id}/preview`}
            className="flex flex-col items-center justify-center gap-1 py-2 rounded-xl text-[11px] font-semibold transition"
            style={{ color: '#047857', background: '#ECFDF5', border: '1px solid #A7F3D0' }} title="발행 준비 · 미리보기">
            <ShieldCheck size={15} /> 발행 준비
          </Link>
          <Link href={`/products/${product.id}`}
            className="flex flex-col items-center justify-center gap-1 py-2 rounded-xl text-[11px] font-semibold transition"
            style={{ color: '#1d4ed8', background: '#EFF6FF', border: '1px solid #bfdbfe' }} title="상품 상세">
            <Eye size={15} /> 상세
          </Link>
        </div>
        {/* 상태 변경 (핵심 상태기계, #46 confirm 게이트) — DRAFT→READY→ACTIVE 등
            [반영] 탭이 다루지 않는 앱 전체 상태 전환. */}
        <select value={product.status} disabled={mutating} aria-label="상태 변경"
          onChange={e => changeStatus(e.target.value, `상태를 '${STATUS_LABEL[e.target.value] ?? e.target.value}'(으)로 변경할까요?`)}
          className="w-full py-2 px-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-700 bg-white disabled:opacity-50">
          {['DRAFT', 'READY', 'ACTIVE', 'OUT_OF_STOCK', 'INACTIVE', 'HIDDEN'].map(s => (
            <option key={s} value={s}>{STATUS_LABEL[s]}</option>
          ))}
        </select>
        {stockMsg && <p className="text-[11px] text-slate-500">{stockMsg}</p>}
        {/* 주 액션(상품 수정, 빨강·풀폭) + 더보기(2차 액션 4종 수렴).
            목표: 하단 액션 버튼 11개 → 3개 이하(상태select·상품수정·더보기). */}
        <div className="flex gap-2">
          <Link href={`/products/new?edit=${product.id}`}
            className="flex-1 flex items-center justify-center gap-2 py-2.5 text-white rounded-xl text-sm font-bold transition"
            style={{ background: '#F63B28' }}>
            <Edit2 size={14} /> 상품 수정
          </Link>
          <div className="relative">
            <button type="button" onClick={() => setShowMoreActions(v => !v)} aria-label="더보기"
              className="h-full px-3 py-2.5 rounded-xl border border-gray-200 text-gray-500 hover:bg-gray-50 transition">
              <MoreHorizontal size={16} />
            </button>
            {showMoreActions && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setShowMoreActions(false)} />
                <div className="absolute z-50 bottom-full right-0 mb-1.5" style={{
                  minWidth: 176, background: '#fff', border: '1.5px solid #F8DCE5', borderRadius: 12,
                  boxShadow: '0 8px 24px rgba(0,0,0,0.12)', overflow: 'hidden',
                }}>
                  <button type="button" disabled={mutating} onClick={() => { setShowMoreActions(false); stockSync(); }}
                    className="w-full flex items-center gap-2 px-3 py-2.5 text-xs font-semibold text-left transition hover:bg-pink-50 disabled:opacity-40"
                    style={{ color: '#1d4ed8' }} title="공급사 재고 동기화 (stock-check)">
                    <RefreshCw size={13} /> 재고 동기화
                  </button>
                  <button type="button" disabled={mutating || product.status === 'INACTIVE'}
                    onClick={() => { setShowMoreActions(false); changeStatus('INACTIVE', '이 상품을 부활소로 이동할까요? 판매를 중단(비활성)하고 재활성화 대기열에 넣습니다.'); }}
                    className="w-full flex items-center gap-2 px-3 py-2.5 text-xs font-semibold text-left transition hover:bg-pink-50 disabled:opacity-40"
                    style={{ color: '#7e22ce' }}>
                    <RotateCcw size={13} /> 부활소 이동
                  </button>
                  <button type="button" disabled={mutating || !canReset}
                    onClick={() => { setShowMoreActions(false); resetToOrigin(); }}
                    className="w-full flex items-center gap-2 px-3 py-2.5 text-xs font-semibold text-left transition hover:bg-pink-50 disabled:opacity-40"
                    style={{ color: '#6b7280' }}
                    title={canReset ? '연동 원본으로 되돌림 (비가역)' : '앱생성 상품은 원본이 없어 리셋 불가'}>
                    <Sprout size={13} /> 리셋
                  </button>
                  <div style={{ borderTop: '1px solid #F3F4F6' }}>
                    <ExcelExportButton mode="batch" productIds={[product.id]} buttonText="엑셀 다운로드"
                      buttonClassName="w-full flex items-center gap-2 px-3 py-2.5 text-xs font-semibold text-left text-gray-600 hover:bg-pink-50 transition" />
                  </div>
                  <button type="button" onClick={() => { setShowMoreActions(false); onDelete(product.id); onClose(); }}
                    className="w-full flex items-center gap-2 px-3 py-2.5 text-xs font-semibold text-left text-red-500 hover:bg-red-50 transition">
                    <Trash2 size={13} /> 삭제
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      {/* T (2026-12-12): the option sold-out pill opens the substitute finder. */}
      {substituteOpen && (
        <SubstituteSourcePanel
          product={{ id: product.id, name: product.name, salePrice: product.salePrice ?? 0, mainImage: product.mainImage ?? null }}
          onClose={() => setSubstituteOpen(false)}
          onApplied={onStatusApplied}
        />
      )}
    </div>
  );
}

// ─── Naver Import Modal (구 /products/link Zone1, 작업 F 흡수) ────────────────
// 네이버 스토어에서 상품을 검색·선택하거나 상품번호로 직접 가져와 연동한다.
// /api/products/import 재사용, 신규 엔드포인트 0.

interface NaverSearchRow {
  channelProductNo: string | null;
  originProductNo: string | null;
  name: string;
  salePrice: number;
  stockQuantity: number;
  statusType: string;
  representativeImageUrl: string | null;
  modifiedDate: string | null;
  alreadyLinked: boolean;
}
type ImportPickerFilter = 'all' | 'revival' | 'outofstock' | 'suspension';
type ImportPickerSort = 'revival' | 'recent';

function importRowRevival(row: NaverSearchRow): { grade: RevivalGrade; score: number; isCandidate: boolean } {
  const r = computeRevivalScore({
    naverStatusType: row.statusType,
    appStatus: null,
    registered: true,
    name: row.name,
    imageCount: row.representativeImageUrl ? 1 : 0,
  });
  return { grade: r.grade, score: r.score, isCandidate: r.isCandidate };
}

// 프리미엄 SaaS 스타일 축약 페이지네이션: "1 ... 5 6 [7] 8 9 ... 20"
function buildPageList(current: number, total: number): Array<number | '…'> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const keep = new Set<number>([1, total, current - 2, current - 1, current, current + 1, current + 2]);
  const sorted = [...keep].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const out: Array<number | '…'> = [];
  let prev = 0;
  for (const p of sorted) {
    if (prev && p - prev > 1) out.push('…');
    out.push(p);
    prev = p;
  }
  return out;
}

const IMPORT_REVIVAL_TONE: Record<RevivalGrade, { bg: string; border: string; color: string }> = {
  S: { bg: '#fff0ef', border: '#ffd6d3', color: '#b91c1c' },
  A: { bg: '#fff7ed', border: '#fed7aa', color: '#c2410c' },
  B: { bg: '#fffbeb', border: '#fde68a', color: '#b45309' },
  C: { bg: '#f3f4f6', border: '#e5e7eb', color: '#6b7280' },
};

function NaverImportModal({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<NaverSearchRow[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [filter, setFilter] = useState<ImportPickerFilter>('all');
  const [sort, setSort] = useState<ImportPickerSort>('revival');
  const [manual, setManual] = useState('');
  const [manualBusy, setManualBusy] = useState(false);

  const load = useCallback(async (p: number) => {
    setLoading(true); setError(null);
    try {
      const r = await fetch(`/api/naver/products/search?page=${p}&size=50&status=SALE,OUTOFSTOCK,SUSPENSION`);
      const j = await r.json();
      if (!j.success) throw new Error(j.error ?? 'load failed');
      setRows(j.items ?? []);
      setTotalPages(j.totalPages ?? 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : '불러오기 실패');
      setRows([]);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(page); }, [page, load]);

  const toggle = (no: string) => setSelected((s) => {
    const n = new Set(s);
    n.has(no) ? n.delete(no) : n.add(no);
    return n;
  });
  const rowNo = (row: NaverSearchRow) => row.originProductNo ?? row.channelProductNo ?? '';

  const visible = rows
    .filter((row) => {
      const st = (row.statusType ?? '').toUpperCase();
      if (filter === 'revival') return importRowRevival(row).isCandidate;
      if (filter === 'outofstock') return st === 'OUTOFSTOCK' || st === 'OUT_OF_STOCK';
      if (filter === 'suspension') return st === 'SUSPENSION' || st === 'INACTIVE' || st === 'CLOSE';
      return true;
    })
    .sort((a, b) => sort === 'revival'
      ? importRowRevival(b).score - importRowRevival(a).score
      : (b.modifiedDate ?? '').localeCompare(a.modifiedDate ?? ''));

  const selectableNos = visible.filter((r) => !r.alreadyLinked && rowNo(r)).map(rowNo);
  const allSelected = selectableNos.length > 0 && selectableNos.every((no) => selected.has(no));
  const toggleAll = () => setSelected((s) => {
    const n = new Set(s);
    if (allSelected) selectableNos.forEach((no) => n.delete(no));
    else selectableNos.forEach((no) => n.add(no));
    return n;
  });

  async function doImport(nos: string[]): Promise<boolean> {
    if (nos.length === 0) return false;
    setImporting(true);
    setError(null);
    try {
      const items = nos.map((no) => ({ originProductNo: no }));
      const r = await fetch('/api/products/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items }) });
      const j = await r.json();
      if (!r.ok || !j.success) {
        setError(j?.error ?? '연동 중 오류가 발생했습니다.');
        return false;
      }
      const importedCount = (j.imported ?? []).length;
      const skippedCount = (j.skipped ?? []).length;
      const failedList: Array<{ no: string; error: string }> = j.failed ?? [];
      onImported();
      if (failedList.length > 0) {
        const first = failedList[0];
        setError(`${importedCount}개 연동 완료 · ${failedList.length}개 실패 (${first.no}: ${first.error})`);
        return false;
      }
      if (importedCount === 0 && skippedCount > 0) {
        setError('이미 연동된 상품입니다.');
        return false;
      }
      return true;
    } catch {
      setError('연동 중 오류가 발생했습니다.');
      return false;
    } finally { setImporting(false); }
  }

  async function importManual() {
    const nums = manual.split(/[\s,\n]+/).map((s) => s.trim()).filter(Boolean);
    if (nums.length === 0 || manualBusy) return;
    setManualBusy(true);
    try {
      const ok = await doImport(nums);
      if (ok) setManual('');
    } finally { setManualBusy(false); }
  }

  const FILTERS: Array<{ key: ImportPickerFilter; label: string }> = [
    { key: 'all', label: '전체' },
    { key: 'revival', label: '부활 후보' },
    { key: 'outofstock', label: '품절' },
    { key: 'suspension', label: '판매중지' },
  ];

  return (
    <div role="dialog" aria-modal="true" onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()}
        style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 780, maxHeight: 'calc(88vh / var(--ui-scale, 1))', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 50px rgba(0,0,0,0.25)' }}>
        {/* header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 20px', borderBottom: '1px solid #F8DCE5' }}>
          <Store size={18} style={{ color: '#F63B28' }} />
          <p style={{ margin: 0, flex: 1, fontSize: 15, fontWeight: 800, color: '#111827' }}>네이버 상품 가져오기</p>
          <button onClick={onClose} aria-label="닫기" style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9ca3af' }}><X size={18} /></button>
        </div>

        {/* 상품번호 직접 입력 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 20px', borderBottom: '1px solid #F8DCE5' }}>
          <Hash size={14} style={{ color: '#1d4ed8', flexShrink: 0 }} />
          <input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="상품번호(콤마·줄바꿈 구분)로 바로 가져오기"
            onKeyDown={(e) => { if (e.key === 'Enter') void importManual(); }}
            style={{ flex: 1, minWidth: 0, fontSize: 13, padding: '7px 10px', border: '1px solid var(--border-neutral)', borderRadius: 8, outline: 'none' }} />
          <button onClick={() => void importManual()} disabled={manualBusy || !manual.trim()}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12.5, fontWeight: 800, color: '#fff', background: !manual.trim() ? '#9dbdf0' : '#1d4ed8', border: 'none', borderRadius: 8, padding: '7px 12px', cursor: manualBusy || !manual.trim() ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap' }}>
            {manualBusy ? <Loader2 size={13} className="animate-spin" /> : <Link2 size={13} />}가져오기
          </button>
        </div>

        {/* filter + sort + select-all bar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', borderBottom: '1px solid #F8DCE5', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {FILTERS.map((f) => (
              <button key={f.key} onClick={() => setFilter(f.key)}
                style={{ fontSize: 12, fontWeight: 700, color: filter === f.key ? '#fff' : '#6b7280', background: filter === f.key ? '#F63B28' : '#f3f4f6', border: 'none', borderRadius: 99, padding: '4px 12px', cursor: 'pointer' }}>
                {f.label}
              </button>
            ))}
          </div>
          <div style={{ flex: 1 }} />
          <button onClick={() => setSort((s) => (s === 'revival' ? 'recent' : 'revival'))}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 700, color: '#374151', background: '#f9fafb', border: '1px solid var(--border-neutral)', borderRadius: 8, padding: '5px 10px', cursor: 'pointer' }}>
            <ArrowUpDown size={12} />{sort === 'revival' ? '부활점수순' : '최신순'}
          </button>
          <button onClick={toggleAll} disabled={selectableNos.length === 0}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 700, color: allSelected ? '#F63B28' : '#374151', background: '#f9fafb', border: '1px solid var(--border-neutral)', borderRadius: 8, padding: '5px 10px', cursor: selectableNos.length === 0 ? 'not-allowed' : 'pointer' }}>
            <Check size={12} />{allSelected ? '선택 해제' : '전체 선택'}
          </button>
        </div>

        {/* body — card grid */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '14px 16px', minHeight: 0 }}>
          {loading && <div style={{ textAlign: 'center', padding: 30, color: '#9ca3af' }}><Loader2 size={20} className="animate-spin" style={{ margin: '0 auto' }} /></div>}
          {error && <div style={{ color: '#b91c1c', fontSize: 13, padding: 12 }}>{error}</div>}
          {!loading && !error && visible.length === 0 && (
            <div style={{ textAlign: 'center', padding: 30, color: '#9ca3af', fontSize: 13 }}>
              {filter === 'revival' ? '부활 후보가 없습니다.' : '표시할 상품이 없습니다.'}
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 10 }}>
            {visible.map((row) => {
              const no = rowNo(row);
              const checked = selected.has(no);
              const rev = importRowRevival(row);
              const disabled = row.alreadyLinked || !no;
              return (
                <label key={no || row.name} style={{
                  position: 'relative', display: 'flex', flexDirection: 'column', gap: 8, padding: 10, borderRadius: 12,
                  border: `1.5px solid ${checked ? '#F63B28' : '#f1f1f1'}`,
                  background: row.alreadyLinked ? '#fafafa' : checked ? '#fff5f6' : '#fff',
                  cursor: disabled ? 'not-allowed' : 'pointer', opacity: row.alreadyLinked ? 0.6 : 1,
                }}>
                  <div style={{ position: 'absolute', top: 8, left: 8, zIndex: 1 }}>
                    <input type="checkbox" checked={checked} disabled={disabled} onChange={() => no && toggle(no)}
                      style={{ width: 18, height: 18, accentColor: '#F63B28', cursor: disabled ? 'not-allowed' : 'pointer' }} />
                  </div>
                  {rev.isCandidate && (
                    <div style={{ position: 'absolute', top: 8, right: 8, zIndex: 1 }}>
                      <span style={{ fontSize: 10, fontWeight: 800, color: IMPORT_REVIVAL_TONE[rev.grade].color, background: IMPORT_REVIVAL_TONE[rev.grade].bg, border: `1px solid ${IMPORT_REVIVAL_TONE[rev.grade].border}`, borderRadius: 6, padding: '1px 6px', whiteSpace: 'nowrap' }}>
                        부활등급 {rev.grade}
                      </span>
                    </div>
                  )}
                  {row.representativeImageUrl
                    ? <img src={row.representativeImageUrl} alt="" style={{ width: '100%', aspectRatio: '1 / 1', borderRadius: 8, objectFit: 'cover' }} />
                    : <div style={{ width: '100%', aspectRatio: '1 / 1', borderRadius: 8, background: '#f3f4f6' }} />}
                  <div style={{ minWidth: 0 }}>
                    <p style={{ margin: 0, fontSize: 12.5, fontWeight: 600, color: '#111827', lineHeight: 1.35, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{row.name}</p>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 5, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 11.5, fontWeight: 700, color: '#111827', fontVariantNumeric: 'tabular-nums' }}>{won(row.salePrice)}</span>
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#6b7280' }}>{NAVER_STATUS_KO[row.statusType] ?? row.statusType}</span>
                      {row.alreadyLinked && <span style={{ fontSize: 10, fontWeight: 700, color: '#9ca3af' }}>연동됨</span>}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        {/* footer — pagination + import action bar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderTop: '1px solid #F8DCE5' }}>
          <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1 || loading}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 12, fontWeight: 700, color: page <= 1 ? '#c4c4c4' : '#374151', background: '#f9fafb', border: '1px solid var(--border-neutral)', borderRadius: 8, padding: '6px 10px', cursor: page <= 1 ? 'not-allowed' : 'pointer' }}>
            <ChevronLeft size={13} />이전
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
            {buildPageList(page, totalPages).map((p, i) =>
              p === '…' ? (
                <span key={`ellipsis-${i}`} style={{ fontSize: 12, color: '#c4c4c4', padding: '0 2px' }}>…</span>
              ) : (
                <button key={p} onClick={() => setPage(p)} disabled={loading}
                  aria-current={p === page ? 'page' : undefined}
                  style={{
                    minWidth: 26, height: 26, fontSize: 12, fontWeight: 700, fontVariantNumeric: 'tabular-nums',
                    color: p === page ? '#fff' : '#374151',
                    background: p === page ? '#F63B28' : '#f9fafb',
                    border: p === page ? 'none' : '1px solid var(--border-neutral)',
                    borderRadius: 8, cursor: loading ? 'not-allowed' : 'pointer',
                  }}>
                  {p}
                </button>
              ),
            )}
          </div>
          <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages || loading}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 12, fontWeight: 700, color: page >= totalPages ? '#c4c4c4' : '#374151', background: '#f9fafb', border: '1px solid var(--border-neutral)', borderRadius: 8, padding: '6px 10px', cursor: page >= totalPages ? 'not-allowed' : 'pointer' }}>
            다음<ChevronRight size={13} />
          </button>
          <div style={{ flex: 1 }} />
          <button onClick={() => void doImport([...selected]).then((ok) => { if (ok) onClose(); })} disabled={selected.size === 0 || importing}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 800, color: '#fff', background: selected.size === 0 ? '#f3b8c6' : '#F63B28', border: 'none', borderRadius: 10, padding: '9px 16px', cursor: selected.size === 0 || importing ? 'not-allowed' : 'pointer' }}>
            {importing ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />}
            {selected.size}개 선택 · 가져오기
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Naver Direct Register Modal ──────────────────────────────────────────────
// C-1: Pre-registration validation + sequential API registration

function NaverRegisterModal({
  products, onClose, onSuccess, inventory, reviewApproved,
}: {
  products: ScoredProduct[];
  onClose: () => void;
  onSuccess: () => void;
  /** 발행 게이트(#286) 입력 — 공급처 단절/공급사 품절 상품의 발행을 막는다. */
  inventory: Record<string, InventoryBadgeData>;
  /** 검수 게이트(#300·ADR-0003) 입력 — 미승인 상품은 서버(assertPublishable)가
   *  409로 어차피 막으므로 여기서도 제외해 "등록 가능"이라 보여준 뒤 하나씩
   *  실패하는 UX를 막는다. id 미존재 = 아직 배치 로드 전(모름) → 통과시킨다
   *  (서버가 최종 방어선, 클라 필터는 보조일 뿐 #82와 반대로 fail-open). */
  reviewApproved: Record<string, boolean>;
}) {
  const [phase, setPhase] = useState<'validate' | 'registering' | 'done'>('validate');
  const [results, setResults] = useState<Array<{ id: string; name: string; ok: boolean; error?: string; naverProductId?: string; categoryWarning?: string }>>([]);
  const [progress, setProgress] = useState(0);

  // Filter: only DRAFT or ACTIVE-without-naverProductId products
  const registerable = products.filter(p => !p.naverProductId && (p.status === 'DRAFT' || p.status === 'ACTIVE'));
  const alreadyRegistered = products.filter(p => !!p.naverProductId);
  const hasNoImage = registerable.filter(p => !p.mainImage);
  const hasNoCategory = registerable.filter(p => !p.category || p.category === '');

  // ── 발행 게이트(#286) ───────────────────────────────────────────────────
  // "준비됐는가"(준비도)와 "지금 팔 수 있는가"(공급 가능성)는 다른 질문이다.
  // 공급처가 끊겼거나 공급사 품절인 상품을 발행하면 주문 취소 → 스토어 등급
  // 하락 + 신규 7일 부스트 소멸. 판정은 publish-gate.ts 단일 권위(#62).
  const [includeBlocked, setIncludeBlocked] = useState(false);
  const gated = registerable.map(p => ({ p, gate: checkPublishGate(inventory[p.id]) }));
  const blocked = gated.filter(g => g.gate.blocked);
  const publishable = includeBlocked ? registerable : gated.filter(g => !g.gate.blocked).map(g => g.p);

  // 검수 게이트(#300) — id가 reviewApproved에 없으면(배치 미로드) 통과시킨다.
  // 서버가 최종 방어선이라 여기서 과차단하지 않는다.
  const reviewPending = publishable.filter(p => reviewApproved[p.id] === false);
  const gateReady = publishable.filter(p => reviewApproved[p.id] !== false);

  // Calculate readiness for each product inline
  const withReadiness = gateReady.map(p => ({
    ...p,
    readinessScore: calcUploadReadiness({
      naverCategoryCode: p.naverCategoryCode ?? p.category,
      keywords: p.keywords,
      tags: p.tags,
      name: p.name,
      mainImage: p.mainImage,
      images: p.images,
      shippingTemplateId: p.shippingTemplateId,
      salePrice: p.salePrice,
      supplierPrice: p.supplierPrice,
      ...readinessMarginFields(p),
    }).score,
  }));

  const startRegistration = async () => {
    setPhase('registering');
    const allResults: typeof results = [];

    for (let i = 0; i < withReadiness.length; i++) {
      const p = withReadiness[i];
      setProgress(i + 1);
      try {
        const res = await fetch('/api/naver/products/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ productId: p.id }),
        });
        const data = await res.json();
        allResults.push({
          id: p.id,
          name: p.name,
          ok: data.success,
          // #317 — validation.errors는 product-builder.ts 원문(영어, #240 안정키
          // 사유로 무변경) → 표시 직전에만 한글화(gate-message-i18n 공유 #62).
          error: data.error ?? (translateGateMessages(data.validation?.errors ?? [], ', ') || undefined),
          naverProductId: data.naverProductId,
          categoryWarning: data.categoryWarning ?? undefined,
        });
      } catch (e: any) {
        allResults.push({ id: p.id, name: p.name, ok: false, error: e.message });
      }
      setResults([...allResults]);

      // Rate limit: 2 sec between API calls
      if (i < withReadiness.length - 1) {
        await new Promise(r => setTimeout(r, 2000));
      }
    }
    setPhase('done');
  };

  const successCount = results.filter(r => r.ok).length;
  const failCount = results.filter(r => !r.ok).length;

  return (
    <>
      <div className="fixed inset-0 bg-black/40 z-50" onClick={onClose} />
      <div className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-50 bg-white rounded-2xl shadow-2xl p-6 w-full max-w-lg max-h-[calc(80vh/var(--ui-scale,1))] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
            <Globe size={16} style={{ color: '#228f18' }} />
            {phase === 'validate' ? 'Naver Direct Registration' : phase === 'registering' ? 'Registering...' : 'Registration Complete'}
          </h3>
          <button onClick={phase === 'done' ? onSuccess : onClose} className="p-1 rounded-lg hover:bg-gray-100">
            <X size={16} className="text-gray-400" />
          </button>
        </div>

        {phase === 'validate' && (
          <div className="space-y-3">
            {/* Summary */}
            <div className="p-3 rounded-xl" style={{ background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
              <p className="text-sm font-semibold" style={{ color: '#15803d' }}>
                {withReadiness.length}개 상품 등록 가능
              </p>
              {alreadyRegistered.length > 0 && (
                <p className="text-xs mt-1" style={{ color: '#888' }}>
                  {alreadyRegistered.length}개는 이미 네이버 등록 완료 (건너뜀)
                </p>
              )}
            </div>

            {/* Warnings */}
            {hasNoImage.length > 0 && registerable.filter(p => !p.mainImage).length > 0 && (
              <div className="p-3 rounded-xl" style={{ background: '#fef2f2', border: '1px solid #fca5a5' }}>
                <p className="text-xs font-semibold flex items-center gap-1" style={{ color: '#b91c1c' }}>
                  <AlertTriangle size={12} /> 대표이미지 없음 ({hasNoImage.length}개) — 등록 실패 예상
                </p>
                <p className="text-xs mt-1" style={{ color: '#999' }}>
                  {hasNoImage.map(p => p.name).join(', ')}
                </p>
              </div>
            )}

            {hasNoCategory.length > 0 && registerable.filter(p => !p.category || p.category === '').length > 0 && (
              <div className="p-3 rounded-xl" style={{ background: '#fffbeb', border: '1px solid #fde68a' }}>
                <p className="text-xs font-semibold flex items-center gap-1" style={{ color: '#a16207' }}>
                  <AlertTriangle size={12} /> 카테고리 미선택 ({hasNoCategory.length}개) — 등록 차단됨
                </p>
              </div>
            )}

            {/* 발행 보류 권장(#286) — 준비도가 100%여도 공급이 안 되면 올리면 안 된다.
                기본 제외하되 운영자가 판단을 뒤집을 수 있게 토글을 준다(#46 사상:
                앱은 권하고 결정은 사람이). */}
            {blocked.length > 0 && (
              <div className="p-3 rounded-xl" style={{ background: '#fdf4ff', border: '1px solid #f5d0fe' }}>
                <p className="text-xs font-extrabold flex items-center gap-1" style={{ color: '#86198f' }}>
                  <Unplug size={12} /> {publishGateCopy.sectionTitle} ({blocked.length}개)
                </p>
                <div className="mt-2 space-y-1.5">
                  {blocked.map(({ p, gate }) => {
                    const copy = publishGateCopy[gate.reason as PublishBlockReason];
                    return (
                      <div key={p.id} className="text-xs" style={{ color: '#6b7280' }}>
                        <span className="font-bold" style={{ color: '#86198f' }}>{copy.label}</span>
                        <span className="mx-1">·</span>
                        <span className="font-semibold" style={{ color: '#374151' }}>{p.name}</span>
                        <p className="mt-0.5 leading-relaxed" style={{ color: '#9ca3af' }}>{copy.why}</p>
                      </div>
                    );
                  })}
                </div>
                <label className="mt-2.5 flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={!includeBlocked}
                    onChange={e => setIncludeBlocked(!e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-gray-300" />
                  <span className="text-xs font-semibold" style={{ color: '#86198f' }}>{publishGateCopy.excludeToggle}</span>
                </label>
                {includeBlocked && (
                  <p className="text-xs mt-1.5 font-semibold" style={{ color: '#b91c1c' }}>
                    보류 대상이 발행에 포함됩니다. 주문 취소 위험을 감수합니다.
                  </p>
                )}
              </div>
            )}

            {/* 검수 미승인(#300) — 서버가 어차피 409로 막으므로 시작 전에 안내.
                공급게이트와 달리 override 토글이 없다: 서버가 무조건 막아 토글을
                줘도 의미가 없다(씨앗심기에서 승인해야만 통과). */}
            {reviewPending.length > 0 && (
              <div className="p-3 rounded-xl" style={{ background: '#fffbeb', border: '1px solid #fde68a' }}>
                <p className="text-xs font-extrabold flex items-center gap-1" style={{ color: '#a16207' }}>
                  <AlertTriangle size={12} /> 검수 미승인 ({reviewPending.length}개) — 자동 제외
                </p>
                <p className="mt-1 text-xs" style={{ color: '#92702a' }}>
                  {reviewPending.map(p => p.name).join(', ')}
                </p>
                <p className="mt-1.5 text-xs" style={{ color: '#a16207' }}>
                  씨앗심기(발행 전 검수)에서 승인 후 다시 시도하세요.
                </p>
              </div>
            )}

            {/* Product list preview */}
            <div className="space-y-1 max-h-48 overflow-y-auto">
              {withReadiness.map(p => (
                <div key={p.id} className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ background: '#f9fafb' }}>
                  <span className="text-xs font-semibold text-gray-700 flex-1 truncate">{p.name}</span>
                  <span className="text-xs px-2 py-0.5 rounded-full font-semibold"
                    style={{
                      background: p.readinessScore >= 75 ? '#dcfce7' : p.readinessScore >= 45 ? '#fffbeb' : '#fee2e2',
                      color: p.readinessScore >= 75 ? '#15803d' : p.readinessScore >= 45 ? '#a16207' : '#b91c1c',
                    }}>
                    {p.readinessScore}%
                  </span>
                </div>
              ))}
            </div>

            {/* Action buttons */}
            <div className="flex items-center gap-2 pt-2">
              <button onClick={onClose}
                className="flex-1 px-4 py-2.5 rounded-xl text-sm font-semibold border border-gray-200 text-gray-600 hover:bg-gray-50 transition">
                취소
              </button>
              <button
                onClick={startRegistration}
                disabled={withReadiness.length === 0}
                className="flex-1 px-4 py-2.5 rounded-xl text-sm font-bold text-white transition disabled:opacity-40"
                style={{ background: withReadiness.length > 0 ? '#228f18' : '#ccc' }}>
                <span className="flex items-center justify-center gap-1.5">
                  <Send size={13} /> {withReadiness.length}개 네이버 등록 시작
                </span>
              </button>
            </div>
          </div>
        )}

        {phase === 'registering' && (
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <Loader size={16} className="text-green-600 animate-spin" />
              <p className="text-sm font-semibold text-gray-700">
                {progress} / {withReadiness.length} 등록 중...
              </p>
            </div>
            <div className="w-full bg-gray-100 rounded-full h-2">
              <div className="h-2 rounded-full transition-all" style={{
                width: `${(progress / Math.max(withReadiness.length, 1)) * 100}%`,
                background: '#228f18',
              }} />
            </div>
            <div className="space-y-1 max-h-48 overflow-y-auto">
              {results.map(r => (
                <div key={r.id} className="flex items-center gap-2 px-3 py-1.5 rounded-lg" style={{ background: r.ok ? '#f0fdf4' : '#fef2f2' }}>
                  {r.ok ? <Check size={12} className="text-green-600" /> : <X size={12} className="text-red-500" />}
                  <span className="text-xs flex-1 truncate" style={{ color: r.ok ? '#15803d' : '#b91c1c' }}>{r.name}</span>
                  {r.ok && <span className="text-xs text-gray-400">{r.naverProductId}</span>}
                  {r.categoryWarning && <span className="text-xs text-amber-600">{r.categoryWarning}</span>}
                  {!r.ok && <span className="text-xs text-red-400 truncate max-w-[200px]">{r.error}</span>}
                </div>
              ))}
            </div>
          </div>
        )}

        {phase === 'done' && (
          <div className="space-y-3">
            <div className="p-4 rounded-xl text-center" style={{
              background: successCount > 0 ? '#f0fdf4' : '#fef2f2',
              border: `1px solid ${successCount > 0 ? '#bbf7d0' : '#fca5a5'}`,
            }}>
              <p className="text-lg font-bold" style={{ color: successCount > 0 ? '#15803d' : '#b91c1c' }}>
                {successCount > 0 ? `${successCount}개 등록 완료` : '등록 실패'}
              </p>
              {failCount > 0 && (
                <p className="text-xs mt-1" style={{ color: '#b91c1c' }}>{failCount}개 실패</p>
              )}
            </div>
            {/* Failed items detail */}
            {results.filter(r => !r.ok).length > 0 && (
              <div className="space-y-1 max-h-32 overflow-y-auto">
                {results.filter(r => !r.ok).map(r => (
                  <div key={r.id} className="flex items-center gap-2 px-3 py-1.5 rounded-lg" style={{ background: '#fef2f2' }}>
                    <X size={12} className="text-red-500" />
                    <span className="text-xs text-red-700 flex-1 truncate">{r.name}</span>
                    <span className="text-xs text-red-400 truncate max-w-[200px]">{r.error}</span>
                  </div>
                ))}
              </div>
            )}
            <button onClick={onSuccess}
              className="w-full px-4 py-2.5 rounded-xl text-sm font-bold text-white transition"
              style={{ background: '#228f18' }}>
              확인
            </button>
          </div>
        )}
      </div>
    </>
  );
}

// ─── Readiness Check Modal ──────────────────────────────────────────────────── 
// Shown before bulk Excel download — warns about products with low readiness

function ReadinessCheckModal({
  products, onConfirm, onCancel,
}: {
  products: ScoredProduct[];
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const results = products.map(p => ({
    p,
    rd: calcUploadReadiness({
      naverCategoryCode: p.naverCategoryCode,
      keywords: p.keywords,
      tags: p.tags,
      name: p.name,
      mainImage: p.mainImage,
      images: p.images,
      shippingTemplateId: p.shippingTemplateId,
      salePrice: p.salePrice,
      supplierPrice: p.supplierPrice,
      ...readinessMarginFields(p),
    }),
  }));
  const failing  = results.filter(r => r.rd.score < 60);
  const passing  = results.filter(r => r.rd.score >= 60);
  const allPass  = failing.length === 0;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40">
      <div style={{
        background: '#fff', borderRadius: 20, width: '100%', maxWidth: 500,
        maxHeight: 'calc(80vh / var(--ui-scale, 1))', overflow: 'hidden', display: 'flex', flexDirection: 'column',
        border: '1.5px solid #F8DCE5', boxShadow: '0 24px 60px rgba(0,0,0,0.18)',
      }}>
        {/* Header */}
        <div style={{ padding: '16px 20px 14px', borderBottom: '1px solid #F8DCE5', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Upload size={15} style={{ color: allPass ? '#16a34a' : '#F63B28' }} />
            <p style={{ fontSize: 14, fontWeight: 800, color: '#1A1A1A', margin: 0 }}>
              {allPass ? '엑셀 다운로드 준비 완료' : '업로드 준비도 확인'}
            </p>
          </div>
          <button onClick={onCancel} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#B0A0A8', padding: 4 }}>
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div style={{ overflowY: 'auto', flex: 1, padding: '14px 20px' }}>
          {allPass ? (
            <div style={{ textAlign: 'center', padding: '16px 0' }}>
              <Check size={28} style={{ color: '#16a34a', margin: '0 auto 8px' }} />
              <p style={{ fontSize: 14, fontWeight: 700, color: '#15803d', margin: '0 0 4px' }}>선택한 {products.length}개 상품 모두 준비됐어요!</p>
              <p style={{ fontSize: 12, color: '#B0A0A8', margin: 0 }}>엑셀을 다운로드하고 네이버에 업로드하세요.</p>
            </div>
          ) : (
            <>
              <div style={{ padding: '10px 12px', borderRadius: 12, background: '#FFF0F5', border: '1px solid #FFB3CE', marginBottom: 12 }}>
                <p style={{ fontSize: 12, fontWeight: 700, color: '#F63B28', margin: '0 0 2px' }}>
                  {failing.length}개 상품의 업로드 준비도가 60% 미만이에요
                </p>
                <p style={{ fontSize: 11, color: '#888', margin: 0 }}>미비 항목을 수정 후 업로드하면 검색 노출이 높아집니다. 그대로 진행할 수도 있습니다.</p>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {failing.map(({ p, rd }) => (
                  <div key={p.id} style={{ padding: '10px 12px', borderRadius: 12, border: '1.5px solid #fecaca', background: '#fef2f2' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                      <p style={{ fontSize: 12, fontWeight: 700, color: '#1A1A1A', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 260 }}>{p.name}</p>
                      <span style={{ fontSize: 11, fontWeight: 800, color: getReadinessColor(rd.score), flexShrink: 0 }}>{rd.score}%</span>
                    </div>
                    <p style={{ fontSize: 10, color: '#888', margin: 0 }}>
                      {rd.failed.slice(0, 3).map(f => f.label).join(' · ')}{rd.failed.length > 3 ? ` 외 ${rd.failed.length - 3}건` : ''}
                    </p>
                  </div>
                ))}
                {passing.length > 0 && (
                  <p style={{ fontSize: 11, color: '#B0A0A8', textAlign: 'center' }}>
                    {passing.length}개는 준비 완료 (60%+)
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div style={{ padding: '12px 20px', borderTop: '1px solid #F8DCE5', display: 'flex', gap: 8 }}>
          <button onClick={onCancel} style={{ flex: 1, padding: '10px 0', borderRadius: 12, fontSize: 13, fontWeight: 700, background: '#fff', color: '#888', border: '1.5px solid #F8DCE5', cursor: 'pointer' }}>
            취소
          </button>
          <button onClick={onConfirm} style={{ flex: 1, padding: '10px 0', borderRadius: 12, fontSize: 13, fontWeight: 800, background: '#F63B28', color: '#fff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <Check size={13} /> {allPass ? '다운로드' : '그대로 다운로드'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Bulk Float Menu ──────────────────────────────────────────────────────────

function BulkFloatMenu({
  selectedIds, onClear, onApplyTemplate, onExcelWithCheck, onBulkStatusChange, onNaverRegister,
}: { selectedIds: string[]; onClear: () => void; onApplyTemplate: () => void; onExcelWithCheck: () => void; onBulkStatusChange: (status: string) => void; onNaverRegister: () => void }) {
  const [showStatusMenu, setShowStatusMenu] = useState(false);
  if (selectedIds.length === 0) return null;

  // SEED-SAVE C-4 (#62): keep the bulk options in sync with the status taxonomy —
  // 작성중(DRAFT)/발행대기(READY)/판매중(ACTIVE)/품절/비활성화.
  const STATUS_OPTIONS = [
    { value: 'DRAFT',         label: '작성중',      color: '#9ca3af' },
    { value: 'READY',         label: '발행대기',    color: '#16a34a' },
    { value: 'ACTIVE',        label: '판매중',      color: '#16a34a' },
    { value: 'OUT_OF_STOCK',  label: '품절',        color: '#F63B28' },
    { value: 'INACTIVE',      label: '비활성화',    color: '#888' },
  ];

  // Phase 2-MOBILE-3 M4: dock above MobileTabBar on mobile (60px tab bar +
  // safe-area) so the float menu doesn't collide; cap horizontal size to the
  // viewport so it never overflows; inner button row scrolls when 5 actions
  // exceed the cap. Desktop floats at bottom-6 with min-w 520.
  return (
    <div className="fixed bottom-[84px] lg:bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-3 rounded-2xl shadow-xl lg:min-w-[520px]"
      style={{ background: '#1A1A1A', border: '1.5px solid #333', maxWidth: 'calc(100vw - 24px)' }}>
      <span className="text-sm font-bold text-white mr-2">{selectedIds.length}개 선택</span>
      <div className="flex-1 flex items-center gap-2 overflow-x-auto">
        <Link href={`/naver-seo?ids=${selectedIds.join(',')}`}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition"
          style={{ background: '#F63B28', color: '#fff' }}>
          <Search size={12} /> 검색 조련사로 이동 <ArrowRight size={11} />
        </Link>
        <button onClick={onExcelWithCheck}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-green-600 hover:bg-green-700 text-white transition">
          <Upload size={12} /> 엑셀 다운로드
        </button>
        <button onClick={onNaverRegister}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition"
          style={{ background: '#228f18', color: '#fff' }}>
          <Globe size={12} /> 네이버 직접 등록
        </button>
        <button onClick={onApplyTemplate}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition"
          style={{ background: '#374151', color: '#d1d5db', border: '1px solid #4b5563' }}>
          <Truck size={12} /> 배송 템플릿
        </button>
        {/* Bulk status change */}
        <div className="relative">
          <button
            onClick={() => setShowStatusMenu(v => !v)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition"
            style={{ background: '#4b5563', color: '#d1d5db', border: '1px solid #6b7280' }}>
            <RefreshCw size={12} /> 상태 변경
          </button>
          {showStatusMenu && (
            <div style={{
              position: 'absolute', bottom: '110%', left: 0,
              background: '#1f2937', border: '1px solid #374151',
              borderRadius: 12, overflow: 'hidden', minWidth: 120, zIndex: 60,
            }}>
              {STATUS_OPTIONS.map(opt => (
                <button
                  key={opt.value}
                  onClick={() => { onBulkStatusChange(opt.value); setShowStatusMenu(false); }}
                  className="w-full text-left px-3 py-2 text-xs font-semibold hover:bg-gray-700 transition"
                  style={{ color: opt.color }}>
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <button onClick={onClear} className="p-1.5 rounded-lg hover:bg-white/10 transition">
        <X size={14} className="text-gray-400" />
      </button>
    </div>
  );
}

// ─── Apply Template Modal ─────────────────────────────────────────────────────

function ApplyTemplateModal({
  selectedIds, onClose, onSuccess,
}: { selectedIds: string[]; onClose: () => void; onSuccess: () => void }) {
  const [templates, setTemplates] = useState<{ id: string; name: string; shippingFee: number; shippingType: number }[]>([]);
  const [chosen, setChosen]       = useState('');
  const [applying, setApplying]   = useState(false);

  useEffect(() => {
    fetch('/api/shipping-templates')
      .then(r => r.json())
      .then(d => setTemplates(d.templates ?? []));
  }, []);

  // #287 — fetch는 HTTP 500에도 reject하지 않는다. 예전 코드는 Promise.all로
  // PATCH를 쏘고 결과를 보지 않아, **서버가 전부 실패해도 "적용 완료"로 닫혔다**.
  // 일괄 상태 변경(handleBulkStatusChange)과 같은 규율을 적용한다: allSettled로
  // 개별 결과를 수집하고, res.ok까지 확인하고, 부분 실패를 정직하게 보고한다.
  const apply = async () => {
    if (!chosen || applying) return;
    setApplying(true);
    try {
      const settled = await Promise.allSettled(
        selectedIds.map(async (id) => {
          const res = await fetch(`/api/products/${id}`, {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ shipping_template_id: chosen }),
          });
          const j = await res.json().catch(() => ({}));
          if (!res.ok || j?.success === false) throw new Error(j?.error || `HTTP ${res.status}`);
          return id;
        }),
      );
      const failed = settled.filter(r => r.status === 'rejected').length;
      if (failed > 0) {
        alert(`${selectedIds.length}개 중 ${selectedIds.length - failed}개 적용 완료, ${failed}개 실패했습니다.`);
      }
      // 일부라도 성공했으면 목록을 갱신해 실제 상태를 반영한다(전부 실패면 그대로).
      if (failed < selectedIds.length) onSuccess();
    } finally { setApplying(false); }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40">
      <div className="bg-white rounded-2xl shadow-2xl w-[420px] overflow-hidden" style={{ border: '1.5px solid #F8DCE5' }}>
        <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1.5px solid #F8DCE5' }}>
          <p className="text-sm font-bold text-gray-900">배송 템플릿 일괄 적용</p>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-pink-50"><X size={16} style={{ color: '#9CA3AF' }} /></button>
        </div>
        <div className="p-5 space-y-3">
          <p className="text-xs" style={{ color: '#888' }}>{selectedIds.length}개 상품에 적용할 배송 템플릿을 선택하세요.</p>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {templates.map(t => (
              <label key={t.id}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl cursor-pointer border transition ${chosen === t.id ? 'border-[#F63B28] bg-red-50' : 'border-gray-100 hover:bg-gray-50'}`}>
                <input type="radio" name="tmpl" value={t.id} checked={chosen === t.id} onChange={() => setChosen(t.id)} className="accent-[#F63B28]" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-gray-900 truncate">{t.name}</p>
                  <p className="text-xs" style={{ color: '#888' }}>
                    {(() => { const k = deriveShippingFeeKind(t); return k === 'FREE' ? '무료배송' : k === 'CONDITIONAL_FREE' ? '조건부 무료' : `유료 ${t.shippingFee.toLocaleString()}원`; })()}
                  </p>
                </div>
              </label>
            ))}
            {templates.length === 0 && <p className="text-xs text-gray-400 py-4 text-center">등록된 배송 템플릿이 없습니다</p>}
          </div>
        </div>
        <div className="px-5 pb-5 flex gap-2">
          <button onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-gray-200 text-sm text-gray-600 hover:bg-gray-50 transition">취소</button>
          <button onClick={apply} disabled={!chosen || applying}
            className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white transition disabled:opacity-40"
            style={{ background: '#F63B28' }}>
            {applying ? '적용 중...' : '적용'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

function ProductsPageInner() {
  const searchParams                              = useSearchParams();
  // PART A3-3b (2026-05-05) — migrated self-fetch path to useProductsList()
  // shared SWR hook. The local useState({raw, loading, error}) + useCallback
  // (fetchProducts) + useEffect bootstrap are all replaced by destructuring
  // below. `fetchProducts` is preserved as an alias for `refresh` so the 3
  // call sites (refresh button, NaverRegisterModal onSuccess, sync handler)
  // and the 2 supplier-filter helpers do not need to change.
  const {
    rawProducts,
    isLoading: loading,
    error,
    refresh: fetchProducts,
    setRawProducts,
  } = useProductsList<Product[]>({ limit: 500 });
  // Sprint 6-A UI — latest inventory snapshot + open alert per product, keyed by productId.
  // Empty object {} when no products have been polled yet (cold start safe).
  const { byProductId: inventoryByProductId } = useInventoryBadges();
  // Stable empty-array fallback so downstream useMemo dependencies do not
  // re-fire on every render while the SWR fetch is in flight.
  const raw = useMemo<Product[]>(() => rawProducts ?? [], [rawProducts]);
  // tab: pre-populated from ?tab= URL param (control-tower readiness summary deep-link)
  const [tab, setTab]                         = useState<TabKey>(() => {
    const t = searchParams?.get('tab');
    return t && Object.prototype.hasOwnProperty.call(TAB_CONFIG, t) ? (t as TabKey) : 'all';
  });
  const [search, setSearch]                   = useState('');
  // 같은 라우트가 두 화면을 서빙한다(#256 §1 — 같은 Product 테이블의 두 뷰).
  // 꿀통 창고 > 작성중(?tab=draft) = 정원 창고 — 스토어에 아직 안 올린 상품
  // 꽃밭 돌보기(/products)          = 스토어에 올라간 상품(앱 등록 + 연동)
  // 제목이 고정이면 클릭한 메뉴와 도착한 화면 이름이 어긋난다(2026-07-17 교정).
  const pageTitle = tab === 'draft' ? '정원 창고' : '꽃밭 돌보기';
  // 작업 H (SCREEN_DIFFERENTIATION_SPEC_2026-07-17) — 정원 창고는 판매 상태가
  // 아니라 "작업 단계"(준비도) 기준으로 나뉜다. 별도 축이라 TAB_CONFIG에 얹지
  // 않고 이 로컬 서브필터로 분리.
  const isGarden = tab === 'draft';
  const [gardenReadiness, setGardenReadiness] = useState<'all' | 'notReady' | 'reviewPending' | 'ready'>('all');
  // supplierFilter: pre-populated from ?supplier= URL param (거래처 명단 연결)
  const [supplierFilter, setSupplierFilter]   = useState<string>(() => searchParams?.get('supplier') ?? '');
  const [naverChip, setNaverChip]             = useState<NaverChip>('all');
  const [supplierChip, setSupplierChip]       = useState<SupplierChip>('all');
  const [selected, setSelected]               = useState<Set<string>>(new Set());
  const [sideProduct, setSide]                = useState<ScoredProduct | null>(null);
  // Per-row 발행준비 X/8 (#245) — batched from the same getPublishReadiness gate.
  const [readinessMap, setReadinessMap] = useState<Record<string, { ready: boolean; passed: number; total: number; reviewApproved: boolean }>>({});
  // NAME-DIAG-3 (#251): per-row 상품명 진단 badges (server-computed SEO×ROI trend).
  const [nameDiagnoses, setNameDiagnoses] = useState<Record<string, NameBadgeData>>({});
  const [viewMode, setViewMode]               = useState<ViewMode>('list');
  const [showUploadReady, setShowUploadReady] = useState(false);
  const [expandedGroups, setExpandedGroups]   = useState<Set<string>>(new Set());
  const [showMoreFilters, setShowMoreFilters]       = useState(false);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [showReadinessModal, setShowReadinessModal] = useState(false);
  const [excelPending, setExcelPending]             = useState(false);
  const [showNaverRegisterModal, setShowNaverRegisterModal] = useState(false);
  // 작업 H-1 — 정원 창고 "준비된 것 일괄 발행" (준비도 100% 상품만 대상).
  const [showGardenPublishModal, setShowGardenPublishModal] = useState(false);
  // 작업 F — 네이버 상품 가져오기 모달(구 /products/link Zone1 흡수)
  const [showImportModal, setShowImportModal] = useState(false);
  // B-3: Naver real-time sync
  const [naverSyncing, setNaverSyncing]   = useState(false);
  const [naverSyncMsg, setNaverSyncMsg]   = useState('');
  const [naverMismatches, setNaverMismatches] = useState<Record<string, string>>({});
  // Inline quick-edit state: { id, field, value }
  const [inlineEdit, setInlineEdit] = useState<{ id: string; field: 'salePrice' | 'supplierPrice'; value: string } | null>(null);

  // Batch 발행준비 X/8 for the hub (#245) — one fetch, mapped by product id.
  // FIX_INFINITE_RETRY_2026-09-09 — this effect used to depend on the raw
  // [rawProducts] array reference from SWR. When the batch endpoint fails,
  // the failure path had no backoff; if anything caused rawProducts'
  // reference to change again shortly after (SWR revalidation, a DB hiccup,
  // etc.), the effect re-ran immediately and could re-fetch a failing
  // endpoint in a tight loop (observed in a dev environment with no
  // DATABASE_URL — surfaced as React's "Maximum update depth exceeded" and
  // thousands of stacked network requests). Root fix, not a patch: depend on
  // a STABLE key (sorted product-id list) instead of the array reference, so
  // the effect only re-runs when the actual set of ids changes — and skip
  // the fetch entirely once it has already failed for the current id set,
  // rather than silently retrying forever with no operator-visible state.
  const productIdsKey = useMemo(
    () => (rawProducts ?? []).map((p) => p.id).sort().join(','),
    [rawProducts],
  );
  const readinessFailedForKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (readinessFailedForKeyRef.current === productIdsKey) return; // already failed for this exact id set — don't hammer it
    let alive = true;
    fetch('/api/products/publish-readiness-batch')
      .then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then(d => {
        if (!alive || !d?.success || !Array.isArray(d.items)) return;
        const m: Record<string, { ready: boolean; passed: number; total: number; reviewApproved: boolean }> = {};
        for (const it of d.items) m[it.id] = { ready: it.ready, passed: it.passed, total: it.total, reviewApproved: !!it.reviewApproved };
        setReadinessMap(m);
      })
      .catch(() => {
        // non-critical — the X/8 badge just won't show — but remember the
        // failure so this exact id set doesn't get retried on every render.
        if (alive) readinessFailedForKeyRef.current = productIdsKey;
      });
    return () => { alive = false; };
  }, [productIdsKey]);

  // NAME-DIAG-3 (#251): batch 상품명 진단 for the hub rows. Non-blocking; the
  // list renders immediately and badges fill in when the server responds.
  // FIX_INFINITE_RETRY_2026-09-09 — same [rawProducts]-reference + no-backoff
  // pattern as the readiness-batch effect above; same fix (#62 — applied
  // project-wide, not just the one endpoint that got reported).
  const nameDiagFailedForKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (nameDiagFailedForKeyRef.current === productIdsKey) return;
    let alive = true;
    const ids = (rawProducts ?? []).map((p) => p.id);
    if (ids.length === 0) { setNameDiagnoses({}); return; }
    fetch('/api/seo/name-diagnosis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ productIds: ids }),
    })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => { if (alive && d?.success) setNameDiagnoses(d.diagnoses ?? {}); })
      .catch(() => {
        if (alive) nameDiagFailedForKeyRef.current = productIdsKey;
      });
    return () => { alive = false; };
  }, [productIdsKey]);

  // Fire Excel download once after readiness check is confirmed
  useEffect(() => {
    if (!excelPending) return;
    const ids = [...selected];
    if (ids.length === 0) { setExcelPending(false); return; }
    fetch('/api/naver/excel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ productIds: ids }),
    }).then(async res => {
      if (res.ok) {
        const blob = await res.blob();
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a');
        a.href     = url;
        a.download = `naver_batch_${new Date().toISOString().slice(0,10)}.xlsx`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        setSelected(new Set());
      }
    }).catch(() => {}).finally(() => setExcelPending(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [excelPending]);

  // PART A3-3b: fetchProducts is now an alias for the SWR hook's `refresh()`
  // (declared at the top of this component). The previous useCallback +
  // bootstrap useEffect are no longer needed — SWR auto-fetches on mount
  // and revalidates on focus per DASHBOARD_SWR_DEFAULTS.

  // E-14: Auto-select product from dashboard "Upload Readiness Center" deep-link (?registerId=...)
  // When the user clicks "바로 등록" on a 90+ point DRAFT card, this opens NaverRegisterModal preselected
  useEffect(() => {
    const registerId = searchParams?.get('registerId');
    if (!registerId || raw.length === 0) return;
    const exists = raw.some((p) => p.id === registerId);
    if (exists) {
      setSelected(new Set([registerId]));
      setShowNaverRegisterModal(true);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw, searchParams]);

  // B-3: Naver real-time status sync
  const handleNaverSync = async () => {
    setNaverSyncing(true); setNaverSyncMsg('');
    try {
      const r = await fetch('/api/naver/products/sync');
      const d = await r.json();
      if (d.success) {
        const mismatches: Record<string, string> = {};
        for (const p of d.products ?? []) {
          if (p.mismatch && p.mismatchDetail) mismatches[p.id] = p.mismatchDetail;
        }
        setNaverMismatches(mismatches);
        const mc = d.mismatchCount ?? 0;
        setNaverSyncMsg(mc > 0
          ? `${d.total}개 확인 — 불일치 ${mc}건 발견`
          : `${d.total}개 확인 — 모두 정상`);
        if (mc > 0) fetchProducts(); // refresh if auto-fixed
      } else {
        setNaverSyncMsg(d.error ?? '네이버 동기화 실패');
      }
    } catch { setNaverSyncMsg('네트워크 오류'); }
    finally { setNaverSyncing(false); }
  };

  const scored = useMemo<ScoredProduct[]>(() => raw.map(p => ({
    ...p,
    _hs: calcHoneyScore({
      salePrice: p.salePrice, supplierPrice: p.supplierPrice, ...productMarginInputs(p),
      categoryId: p.naverCategoryCode ?? '', productName: p.name,
      keywords: p.keywords ?? [], tags: p.tags ?? [],
      hasMainImage: !!p.mainImage,
    }),
    // Hub axis (#245): source tag, from fields already loaded (origin_kind
    // derived until the migration lands). Zombie judgment (#264) comes from
    // p.tuningScore (server-computed via computeZombieVerdict), not a
    // client-recomputed revival score.
    _origin: deriveOriginKind(p),
  })), [raw]);

  const filtered = useMemo<ScoredProduct[]>(() => {
    const tabFn = TAB_CONFIG[tab].filter;
    return scored
      .filter(p => tabFn(p))
      .filter(p => {
        if (!isGarden || gardenReadiness === 'all') return true;
        const r = readinessMap[p.id];
        // 2026-07-29 (#300): 3분류 — 구조 미준비 / 구조OK·검수대기 / 구조OK·검수승인.
        if (gardenReadiness === 'notReady') return !r?.ready;
        if (gardenReadiness === 'reviewPending') return !!r?.ready && !r?.reviewApproved;
        return !!r?.ready && !!r?.reviewApproved; // 'ready'
      })
      .filter(p => !search || p.name.toLowerCase().includes(search.toLowerCase()) || p.sku.toLowerCase().includes(search.toLowerCase()))
      .filter(p => !supplierFilter || p.supplierId === supplierFilter)
      .filter(p => !showUploadReady || getReadinessIssues(p).length > 0)
      .filter(p => isGarden || naverChip === 'all' || NAVER_CHIPS.find(c => c.key === naverChip)!.match(p.naver_status_type ?? null))
      .filter(p => isGarden || supplierChip === 'all' || supplierChipOf(inventoryByProductId[p.id], p.naverProductId) === supplierChip)
      .sort((a, b) => b._hs.total - a._hs.total);
  }, [scored, tab, isGarden, gardenReadiness, readinessMap, search, supplierFilter, showUploadReady, naverChip, supplierChip, inventoryByProductId]);

  // C2: chip counts within the current tab (before the chip filters).
  const chipCounts = useMemo(() => {
    const base = scored.filter(TAB_CONFIG[tab].filter);
    const naver = Object.fromEntries(NAVER_CHIPS.map(c => [c.key, base.filter(p => c.match(p.naver_status_type ?? null)).length])) as Record<NaverChip, number>;
    const supplier = { all: base.length, ok: 0, waiting: 0, soldout: 0, check: 0 } as Record<SupplierChip, number>;
    for (const p of base) supplier[supplierChipOf(inventoryByProductId[p.id], p.naverProductId)] += 1;
    return { naver, supplier };
  }, [scored, tab, inventoryByProductId]);

  const counts = useMemo(() =>
    Object.fromEntries((Object.keys(TAB_CONFIG) as TabKey[]).map(k => [k, scored.filter(TAB_CONFIG[k].filter).length])) as Record<TabKey, number>,
    [scored]);

  // 디스코드→웹앱 딥링크(#62 전 알림 공통) — /products?highlight={productId}&from={alertType}
  // 로 들어오면 그 상품 패널을 자동으로 열고 스크롤한다(소싱추천 highlightRecordId
  // 패턴 재사용, SourcingRecommendWidget.tsx 참고). recordId와 마찬가지로 목록에
  // 없으면(오래된 알림·이미 처리된 상품) 조용히 무시한다(#352 하드코딩 금지).
  const highlightProductId = searchParams?.get('highlight') ?? null;
  const highlightFrom = searchParams?.get('from') ?? null;
  const [highlightBannerDismissed, setHighlightBannerDismissed] = useState(false);
  const handledHighlightRef = useRef<string | null>(null);
  useEffect(() => {
    if (!highlightProductId || handledHighlightRef.current === highlightProductId) return;
    const match = scored.find((p) => p.id === highlightProductId);
    if (!match) return;
    handledHighlightRef.current = highlightProductId;
    // 현재 탭 필터에 안 걸리는 상품이면(예: 품절 탭인데 이미 재입고됨) 전체 탭으로
    // 전환해 카드가 실제로 보이게 한다.
    if (!TAB_CONFIG[tab].filter(match)) setTab('all');
    setSide(match);
    requestAnimationFrame(() => {
      document.getElementById(`product-row-${highlightProductId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightProductId, scored]);

  // 정원 창고 서브필터 카운트 — draft 뷰 안에서만 의미 있음(뷰 스코프 제한, H-2).
  // 2026-07-29 (#300 · #310 Desktop 관측 반영): "발행 가능"이 구조 준비도만
  // 보고 검수 승인은 무시해 서버(assertPublishable)와 어긋나던 것을 정합.
  // structurallyReady(구조 8항목) AND reviewApproved(ADR-0003 검수) 둘 다여야
  // "발행 가능" — 하나만 통과했으면 별도 버킷(reviewPending)으로 분리해
  // "왜 막혔는지"가 배지에서 바로 보이게 한다.
  const gardenCounts = useMemo(() => {
    const draftProducts = scored.filter(TAB_CONFIG.draft.filter);
    const structurallyReady = draftProducts.filter(p => !!readinessMap[p.id]?.ready);
    const ready = structurallyReady.filter(p => !!readinessMap[p.id]?.reviewApproved);
    const reviewPending = structurallyReady.filter(p => !readinessMap[p.id]?.reviewApproved);
    const notReady = draftProducts.length - structurallyReady.length;
    // F2 (#307, 2026-07-23): notReady(입력정보 부족)와 별도로 "미발행 상태" 전체를
    // 센다 — 검수 안내 배지는 준비도 체크섬이 아니라 발행 여부(naverProductId)
    // 기준이어야 한다(준비도 통과=발행 승인 아님).
    const unpublished = scored.filter(p => !p.naverProductId).length;
    return {
      all: draftProducts.length,
      ready: ready.length,
      notReady,
      reviewPending: reviewPending.length,
      readyProducts: ready,
      unpublished,
    };
  }, [scored, readinessMap]);

  // NaverRegisterModal(선택발행·정원 일괄발행 공용) 검수 필터 입력(#300).
  const reviewApprovedMap = useMemo(() => {
    const m: Record<string, boolean> = {};
    for (const id of Object.keys(readinessMap)) m[id] = readinessMap[id].reviewApproved;
    return m;
  }, [readinessMap]);

  const grouped = useMemo(() => {
    const map = new Map<string, { label: string; items: ScoredProduct[] }>();
    filtered.forEach(p => {
      const key   = p.supplierId ?? '__none__';
      const label = p.supplierName ?? '공급사 미설정';
      if (!map.has(key)) map.set(key, { label, items: [] });
      map.get(key)!.items.push(p);
    });
    return Array.from(map.entries()).map(([key, val]) => ({ key, ...val }));
  }, [filtered]);

  // SEED-SAVE C-4 — default view grouped by status segment (작성중/발행대기/발행됨/…).
  // Only non-empty segments render. Used when no specific status tab is selected.
  const statusSections = useMemo(() =>
    STATUS_SEGMENTS
      .map(seg => ({ ...seg, items: filtered.filter(seg.match) }))
      .filter(s => s.items.length > 0),
    [filtered]);

  // C-4 (mobile): the card stack intentionally stays flat (grouping headers are a
  // desktop affordance), but in the default view we order by status segment so
  // 작성중/발행대기 surface at the top instead of being buried by honey score.
  const mobileList = useMemo(() => {
    if (tab !== 'all') return filtered;
    const idx = (p: ScoredProduct) => { const i = STATUS_SEGMENTS.findIndex(s => s.match(p)); return i === -1 ? STATUS_SEGMENTS.length : i; };
    return [...filtered].sort((a, b) => (idx(a) - idx(b)) || (b._hs.total - a._hs.total));
  }, [filtered, tab]);

  const toggleSelect = (id: string) => setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll    = () => { if (selected.size === filtered.length) setSelected(new Set()); else setSelected(new Set(filtered.map(p => p.id))); };
  const toggleGroup  = (key: string) => {
    const s = filtered.filter(p => (p.supplierId ?? '__none__') === key);
    const allSel = s.every(p => selected.has(p.id));
    setSelected(prev => { const n = new Set(prev); s.forEach(p => allSel ? n.delete(p.id) : n.add(p.id)); return n; });
  };
  const toggleExpand = (key: string) => setExpandedGroups(prev => { const n = new Set(prev); n.has(key) ? n.delete(key) : n.add(key); return n; });

  // 삭제 확인 (전역 공통 게이트·#62·#46). 모든 삭제 경로(목록 행·모바일·상세
  // 패널)가 이 함수 하나를 거치므로 여기서 한 번 막으면 앱 전체가 안전해진다.
  // 스토어에 등록된 상품(naverProductId)은 삭제해도 네이버 스토어에는 그대로
  // 남으므로 강경고로 오클릭을 막는다(앱에서만 사라지고 스토어엔 유령 상품이
  // 남는 사고 방지).
  const deleteProduct = async (id: string) => {
    const target = raw.find(p => p.id === id);
    const name = target?.name?.trim();
    const shortName = name ? (name.length > 30 ? name.slice(0, 30) + '…' : name) : '이 상품';
    const isLinked = !!target?.naverProductId;
    // 자산 보호(#272) — 판매 이력이 있으면 삭제 시 리뷰·검색순위가 영구 소멸한다.
    const hasAssets = target ? hasSalesAssets(target) : false;

    const lines: string[] = [`"${shortName}"`, ''];
    if (hasAssets) {
      lines.push(
        '이 상품은 판매된 적이 있습니다.',
        '삭제하면 리뷰·구매평, 판매 건수, 그동안 쌓인 검색 순위가',
        '모두 영구히 사라지고 되돌릴 수 없습니다.',
        '같은 상품을 다시 등록해도 리뷰 0개인 새 상품이 됩니다.',
        '',
        '공급처가 끊긴 경우라면 삭제 대신 판매중지 후',
        '같은 상품에 다른 공급처를 연결하는 편이 좋습니다.',
        '',
      );
    }
    if (isLinked) {
      lines.push(
        '이 상품은 네이버 스토어에 등록되어 있습니다.',
        '앱에서 삭제해도 네이버 스토어에는 그대로 남습니다.',
        '스토어에서도 내리려면 스마트스토어센터에서 처리하세요.',
        '',
      );
    }
    lines.push('앱에서 삭제할까요? 이 작업은 되돌릴 수 없습니다.');

    if (!confirm(lines.join('\n'))) return;
    await fetch(`/api/products?id=${id}`, { method: 'DELETE' });
    fetchProducts();
  };

  // #334-A1(2026-08-10): toggleStatus(구 "동기화 아이콘" 단축버튼)는 두 호출부
  // (데스크톱 행·모바일 카드)를 전부 제거해 이제 죽은 함수라 정의도 함께 제거.
  // 상태 변경은 SidePanel의 confirm 게이트 있는 select/changeStatus로만.

  // Bulk status change for selected products
  // 일괄 상태 변경 (#287) — 예전에는 Promise.all로 쏘고 결과를 보지 않았다.
  // 실패해도 아무 알림 없이 로컬 상태만 바뀌어 **화면과 DB가 어긋났고**, 판매중
  // 전환에 공급 가능성 게이트도 없었다. 같은 기능인 /products/sourced는 실패를
  // 보고하고 있었는데 이 경로만 빠져 있었다(#62의 반대 사례 — 같은 동작이 두 곳에
  // 다르게 구현됨). 단건 경로(handleProductMutate)의 규율을 일괄에도 맞춘다.
  const handleBulkStatusChange = async (status: string) => {
    const ids = [...selected];
    if (ids.length === 0) return;

    // 1. 판매중 전환은 "지금 팔 수 있는가"를 묻는 행동이다(#286). 공급이 끊긴
    //    상품을 판매중으로 돌리면 주문이 들어와도 매입할 수 없어 취소로 이어진다.
    if (status === 'ACTIVE') {
      const blocked = ids
        .map(id => ({ id, gate: checkPublishGate(inventoryByProductId[id]) }))
        .filter(x => x.gate.blocked);
      if (blocked.length > 0) {
        const names = blocked
          .map(b => raw.find(p => p.id === b.id)?.name ?? b.id)
          .slice(0, 5);
        const ok = window.confirm(
          `공급이 어려운 상품 ${blocked.length}건이 포함돼 있습니다.\n\n` +
          names.map(n => `· ${n}`).join('\n') +
          (blocked.length > names.length ? `\n· 외 ${blocked.length - names.length}건` : '') +
          `\n\n판매중으로 바꾸면 주문이 들어와도 매입하지 못해 취소해야 하고, ` +
          `취소가 쌓이면 스토어 등급이 깎여요.\n\n그래도 계속할까요?`,
        );
        if (!ok) return;
      }
    }

    // 2. 개별 결과를 수집한다 — 하나가 실패해도 나머지는 진행하되, 실패는
    //    반드시 보고하고 해당 항목만 되돌린다(부분 성공을 정직하게 반영).
    const before = new Map(ids.map(id => [id, raw.find(p => p.id === id)?.status]));
    setRawProducts(prev => prev.map(p => selected.has(p.id) ? { ...p, status } : p)); // optimistic

    const settled = await Promise.allSettled(ids.map(async (id) => {
      const res = await fetch(`/api/products/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j?.success === false) throw new Error(j?.error || `HTTP ${res.status}`);
      return id;
    }));

    const failedIds = ids.filter((_, i) => settled[i].status === 'rejected');
    if (failedIds.length > 0) {
      // 실패분만 원래 상태로 롤백 — 성공분은 그대로 둔다.
      setRawProducts(prev => prev.map(p =>
        failedIds.includes(p.id) ? { ...p, status: before.get(p.id) ?? p.status } : p));
      alert(
        `${ids.length}개 중 ${ids.length - failedIds.length}개 변경 완료, ` +
        `${failedIds.length}개 실패 — 실패한 상품은 원래 상태로 되돌렸습니다.`,
      );
    }
    setSelected(new Set());
  };

  // Phase 2b (#245 §2-C / #46) — single-product mutation with confirm-gated
  // callers, OPTIMISTIC update, and ROLLBACK on failure. Reuses the PATCH route.
  const handleProductMutate = async (id: string, patch: Partial<Product>): Promise<boolean> => {
    const before = raw.find(p => p.id === id);
    setRawProducts(prev => prev.map(p => p.id === id ? { ...p, ...patch } : p)); // optimistic
    try {
      const res = await fetch(`/api/products/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j?.success === false) throw new Error(j?.error || `HTTP ${res.status}`);
      return true;
    } catch (e) {
      if (before) setRawProducts(prev => prev.map(p => p.id === id ? before : p)); // rollback
      alert(`변경 실패 — 되돌렸습니다: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  };

  // 리셋 (#245) — undo app-tuning to the Naver 연동 원본 (server re-fetches;
  // NOT optimistic since restored values come from the store). IMPORTED/HYBRID
  // only (route enforces). Returns true on success.
  const handleProductReset = async (id: string): Promise<boolean> => {
    try {
      const res = await fetch(`/api/products/${id}/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j?.success === false) throw new Error(j?.error || `HTTP ${res.status}`);
      const r = j.restored ?? {};
      setRawProducts(prev => prev.map(p => p.id === id ? { ...p, ...r } : p));
      return true;
    } catch (e) {
      alert(`리셋 실패: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  };

  // 재고추적 연결(근본병목, DISPOSITION_SNAPSHOT_ABSENCE_2026-09-06 §근본병목
  // 규명) — 백엔드(api/products/[id]/supplier-code)는 완비돼 있었으나 호출할
  // UI가 없어 역import 상품(supplier_product_code null) 6개가 재고 폴링에서
  // 영구 제외되고 있었다. code 없이 호출하면 crawl_logs 이름일치 자동매칭을
  // 시도하고, 실패하면(matched:false) SupplierCodeConnect가 수동 입력으로
  // 폴백한다. 성공하면 로컬 상태를 낙관적으로 갱신해 배지가 즉시 사라진다.
  const handleConnectSupplierCode = async (id: string, code?: string): Promise<{ matched: boolean; code: string | null; platformCode?: string | null; snapshot?: { qty: number; status: string } | null; pollNote?: string | null }> => {
    const res = await fetch(`/api/products/${id}/supplier-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(code ? { code } : {}),
    });
    const j = await res.json().catch(() => ({}));
    // MULTI_PLATFORM_SUPPLIER_CODE_2026-09-09 — a parse failure (422, code
    // unrecognized) is a distinct case from a server error: surface the
    // operator-facing message as-is instead of a generic "HTTP 422".
    if (!res.ok || j?.success === false) throw new Error(j?.error || `HTTP ${res.status}`);
    if (j.matched && j.code) {
      setRawProducts(prev => prev.map(p => p.id === id ? { ...p, supplier_product_code: j.code } : p));
    }
    return { matched: !!j.matched, code: j.code ?? null, platformCode: j.platformCode ?? null, snapshot: j.snapshot ?? null, pollNote: j.pollNote ?? null };
  };

  // 카테고리 백필(결손B, IMPORTED_PRODUCT_DATA_GAPS_2026-09-06 §Code 인계(B))
  // — 네이버 GET(getProduct)으로 실제 leafCategoryId를 가져와 채운다. 라우트가
  // 무효/실패 시에도 success:true(matched:false)를 돌려 정직 실패를 알리므로
  // (#231 억지로 안 채움), 여기서는 raw 응답을 그대로 전달만 한다.
  const handleBackfillCategory = async (id: string): Promise<{ matched: boolean; code: string | null; error?: string }> => {
    const res = await fetch(`/api/products/${id}/backfill-category`, { method: 'POST' });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j?.success === false) throw new Error(j?.error || `HTTP ${res.status}`);
    if (j.matched && j.code) {
      setRawProducts(prev => prev.map(p => p.id === id ? { ...p, naverCategoryCode: j.code } : p));
    }
    return { matched: !!j.matched, code: j.code ?? null, error: j.error };
  };

  // 공급사 재고 동기화 (#245) — reuse the existing stock-check sync (bulk over
  // products with a supplier URL). Returns a short result message for a toast.
  const handleStockSync = async (): Promise<string> => {
    try {
      const res = await fetch('/api/crawler/stock-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: 50, dryRun: false }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j?.success === false) throw new Error(j?.error || `HTTP ${res.status}`);
      await fetchProducts();
      return j.message ?? `동기화 완료 — 확인 ${j.checked ?? 0} · 품절 ${j.oosDetected ?? 0}`;
    } catch (e) {
      return `동기화 실패: ${e instanceof Error ? e.message : String(e)}`;
    }
  };

  // Inline quick-edit save handler
  const saveInlineEdit = async () => {
    if (!inlineEdit) return;
    const num = parseInt(inlineEdit.value.replace(/[^0-9]/g, ''), 10);
    if (isNaN(num) || num <= 0) { setInlineEdit(null); return; }
    try {
      await fetch(`/api/products/${inlineEdit.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [inlineEdit.field]: num }),
      });
      setRawProducts(prev => prev.map(p => p.id === inlineEdit.id ? { ...p, [inlineEdit.field]: num } : p));
    } catch { /* non-critical */ }
    setInlineEdit(null);
  };

  // 작업 H-3 — grid split per view (SCREEN_DIFFERENTIATION_SPEC §7).
  // Garden (draft, !naverProductId): drop shipping (unpublished = no shipping yet),
  //   keep readiness + name score. Cells: checkbox | name/sku | status | supplier |
  //   estMargin | estSalePrice | readiness | score | actions  (9 tracks)
  // Care (published, !!naverProductId): drop readiness (already published = moot),
  //   keep shipping, replace name-score column with zombie index. Cells:
  //   checkbox | name/sku | status | supplier | shipping | netMargin | salePrice |
  //   zombieIndex | actions  (9 tracks)
  // ── 상품명 칸 0px 붕괴 수정 (#275) ─────────────────────────────────────
  // 기존 `1fr`은 min이 auto라, 고정 트랙 합(꽃밭 660px) + gap(64px) = 724px가
  // 컨테이너 가용폭(약 710px)을 넘는 순간 **0px로 붕괴**했다. 그 결과 목록에서
  // 가장 중요한 상품명과 SKU가 모든 데스크톱 폭에서 보이지 않았다(브라우저 실측:
  // nameCell width=0). 배지들만 블록 요소라 밖으로 흘러넘쳐 보였을 뿐이다.
  //
  // 해법: 이름 칸에 **하한**을 주고(minmax), 그래도 안 들어가면 침묵 붕괴 대신
  // **가로 스크롤**로 넘긴다. 데이터 테이블에서 열이 조용히 사라지는 것보다
  // 스크롤이 언제나 낫다 — 없어진 정보는 운영자가 없어진 줄도 모른다.
  // ── R-3: 패널 열림 시 컴팩트 모드 (#281) ──────────────────────────────
  // 사이드패널은 720px를 차지한다. 패널이 열리면 목록에 약 495px만 남는데
  // 9컬럼 테이블은 최소 1020px가 필요하다 — 밀어내기만으로는 **물리적으로
  // 불가능**해서 순마진·판매가·좀비지수가 가로 스크롤 뒤로 숨었다(실측).
  // 해법: 패널을 보는 중에는 목록에 "이게 어떤 상품인지 + 핵심 판단"만 있으면
  // 되므로 컬럼을 줄인다. 스크롤로 밀어내는 것보다 명시적 축소가 정직하다(#275).
  const compact = !!sideProduct;
  const NAME_COL_MIN = compact ? 150 : 260;
  // minmax 안에 공백을 넣지 않는다 — 아래 TABLE_MIN_WIDTH가 공백으로 트랙을
  // 나누므로 `minmax(220px, 1fr)`처럼 쓰면 한 트랙이 둘로 쪼개진다.
  const COL_GARDEN = compact
    ? `36px minmax(${NAME_COL_MIN}px,1fr) 90px 68px 70px`
    : `36px minmax(${NAME_COL_MIN}px,1fr) 90px 110px 62px 90px 72px 68px 70px`;
  const COL_CARE = compact
    ? `36px minmax(${NAME_COL_MIN}px,1fr) 90px 72px 70px`
    : `36px minmax(${NAME_COL_MIN}px,1fr) 90px 110px 130px 62px 90px 72px 70px`;
  const COL = isGarden ? COL_GARDEN : COL_CARE;
  // 고정 트랙 합 + 이름칸 하한 + gap + 좌우 패딩. COL 문자열에서 직접 계산하므로
  // 컬럼을 바꿔도 자동으로 따라온다(#62 — 상수 두 벌이 어긋나는 일 방지).
  const TABLE_MIN_WIDTH = (() => {
    const tracks = COL.split(' ');
    const fixed = tracks.reduce((a, t) => a + (/^\d+(?:\.\d+)?px$/.test(t) ? parseFloat(t) : 0), 0);
    return Math.ceil(fixed + NAME_COL_MIN + 8 * (tracks.length - 1) + 32);
  })();

  const renderRow = (p: ScoredProduct, idx: number, isLast: boolean) => {
    const dangerMargin = p._hs.costKnown && p._hs.netMarginRate < 5;
    const isHighlighted = p.id === highlightProductId;
    return (
      <div key={p.id} id={`product-row-${p.id}`}>
        <div
          className="gd-care__tr grid items-center gap-2 px-4 py-3 cursor-pointer group transition-colors"
          style={{
            gridTemplateColumns: COL,
            minWidth: TABLE_MIN_WIDTH,
            background: isHighlighted ? 'rgba(246,59,40,0.08)' : selected.has(p.id) ? 'rgba(230,35,16,0.04)' : dangerMargin ? 'rgba(239,68,68,0.03)' : 'transparent',
            borderLeft: isHighlighted ? '3px solid #F63B28' : dangerMargin ? '3px solid #ef4444' : '3px solid transparent',
          }}
          onClick={() => setSide(p)}
          onMouseEnter={e => { if (!selected.has(p.id)) (e.currentTarget as HTMLElement).style.background = '#FFF8FA'; }}
          onMouseLeave={e => { if (!selected.has(p.id)) (e.currentTarget as HTMLElement).style.background = dangerMargin ? 'rgba(239,68,68,0.03)' : 'transparent'; }}
        >
          <div onClick={e => e.stopPropagation()}>
            <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggleSelect(p.id)}
              className="w-4 h-4 rounded border-gray-300 text-[#F63B28] focus:ring-[#F63B28]/30" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-900 truncate leading-snug">{p.name}</p>
            {/* 배지 레일(#274/#233) — 예전에는 SKU줄·허브배지·상품명·좀비·불일치가
                각각 별도 블록으로 쌓여 이름칸만 155px, 행 178px이었다. 배지를 지우면
                정보가 사라지므로 지우지 않고, 우선순위 상위 3개만 상시 노출하고
                나머지는 "+N"으로 접는다. 순서 기준은 badge-priority.ts(돈이 새는 순서).
                재고 배지는 처분 권고가 붙으면 급수가 올라간다(#273). */}
            <div style={{ marginTop: 2 }}>
              <BadgeRail
                items={buildProductBadgeItems(p, {
                  inventory: inventoryByProductId[p.id],
                  mismatch: naverMismatches[p.id],
                  nameDiag: nameDiagnoses[p.id],
                  readiness: readinessMap[p.id],
                  mode: isGarden ? 'sourcing' : 'selling',
                })}
              />
            </div>
          </div>
          <div className="gd-care__tag flex justify-center"><StatusDot product={p} /></div>
          {/* #281 컴팩트: 패널 열림 시 공급사·배송·마진·판매가 열을 숨긴다.
              (숨긴 정보는 패널 안에 전부 있으므로 손실 0) */}
          {!compact && (
            <div className="min-w-0">
              {p.supplierName
                ? <p className="text-xs font-medium truncate" style={{ color: '#555' }}>{p.supplierName}</p>
                : <p className="text-xs" style={{ color: '#D4B0BC' }}>미설정</p>
              }
              {p.platformName && <p className="text-[10px] truncate" style={{ color: '#B0A0A8' }}>{p.platformName}</p>}
            </div>
          )}
          {/* H-3: shipping is Care-only (garden = unpublished, no shipping yet) */}
          {!compact && !isGarden && <div className="gd-care__tag flex justify-start"><ShippingBadge product={p} /></div>}
          {!compact && <MarginCell hs={p._hs} source={p.source} supplierPrice={p.supplierPrice} />}
          {/* Inline-editable sale price cell — double-click to edit */}
          {!compact && (
          <div
            onDoubleClick={e => { e.stopPropagation(); setInlineEdit({ id: p.id, field: 'salePrice', value: String(p.salePrice || '') }); }}
            title="더블클릭으로 판매가 수정"
            style={{ cursor: 'text', textAlign: 'right' }}
          >
            {inlineEdit?.id === p.id && inlineEdit.field === 'salePrice' ? (
              <input
                autoFocus
                type="number"
                value={inlineEdit.value}
                onChange={e => setInlineEdit({ ...inlineEdit, value: e.target.value })}
                onBlur={saveInlineEdit}
                onKeyDown={e => { if (e.key === 'Enter') saveInlineEdit(); if (e.key === 'Escape') setInlineEdit(null); }}
                onClick={e => e.stopPropagation()}
                style={{ width: 80, fontSize: 13, fontWeight: 700, textAlign: 'right', border: '1.5px solid #F63B28', borderRadius: 6, padding: '2px 4px', outline: 'none', background: '#fff9f9' }}
              />
            ) : (
              <p className="text-right text-sm font-semibold text-gray-900" style={{ margin: 0 }}>
                {p.salePrice > 0 ? p.salePrice.toLocaleString() : '—'}<span className="text-xs font-normal" style={{ color: '#B0A0A8' }}>원</span>
              </p>
            )}
          </div>
          )}
          {/* H-3: readiness mini bar is Garden-only (published items = readiness moot) */}
          {!compact && isGarden && (() => {
            const rd = calcUploadReadiness({
              naverCategoryCode: p.naverCategoryCode,
              keywords: p.keywords,
              tags: p.tags,
              name: p.name,
              mainImage: p.mainImage,
              images: p.images,
              shippingTemplateId: p.shippingTemplateId,
              salePrice: p.salePrice,
              supplierPrice: p.supplierPrice,
              ...readinessMarginFields(p),
            });
            const col = rd.score < 75 ? 'var(--gd-red)' : 'var(--gd-ink)';
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'flex-end' }}>
                <span style={{ fontSize: 11, fontWeight: 800, color: col }}>{rd.score}%</span>
                <div style={{ width: 52, height: 4, background: 'rgba(32,16,16,.12)', borderRadius: 99, overflow: 'hidden' }}>
                  <div style={{ width: `${rd.score}%`, height: '100%', background: col, borderRadius: 99, transition: 'width 0.4s' }} />
                </div>
              </div>
            );
          })()}
          {/* H-3: score column diverges. Garden = name score (HoneyBadge).
              Care = zombie index (tuningScore number + status dot). Full zombie
              reasons already render as TuningBadge in the name cell above, so this
              column stays compact: number + red/gray dot only. */}
          {isGarden
            ? <div className="flex justify-center"><HoneyBadge score={p._hs.total} grade={p._hs.grade} /></div>
            : <ZombieIndexCell data={p.tuningScore} />}
          <div className="flex items-center justify-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity" onClick={e => e.stopPropagation()}>
            {/* #334-A1(2026-08-10): "동기화 아이콘"으로 오인되던 상태 순환
                버튼(toggleStatus) 제거. confirm 게이트 없이 클릭 한 번에
                DRAFT→READY→ACTIVE→품절→비활성을 즉시 전환해 실수 클릭
                위험이 있었고, 아이콘도 라벨 없이 툴팁만 있어 정체가 불명확
                했다(운영자 신고). 상태 변경은 이제 상세 패널(SidePanel)의
                확인창(confirm) 있는 정식 경로로만 — 기능 손실 없음, 위험한
                단축 경로만 제거. */}
            <Link href={`/products/new?edit=${p.id}`} className="gd-act p-1.5 transition" title="수정"><Edit2 size={13} /></Link>
            <Link href={`/studio?product=${p.id}`} className="gd-act p-1.5 transition" title="콘텐츠 자동화 (온실 아틀리에)"><Palette size={13} /></Link>
            <button onClick={() => deleteProduct(p.id)} className="gd-act gd-act--del p-1.5 transition" title="삭제"><Trash2 size={13} /></button>
          </div>
        </div>
        {!isLast && <div className="gd-care__div" style={{ height: 1, background: '#F8DCE5', margin: '0 16px' }} />}
      </div>
    );
  };

  const TableHeader = () => (
    <>
      <div className="gd-care__th grid items-center gap-2 px-4"
        style={{ gridTemplateColumns: COL, minWidth: TABLE_MIN_WIDTH, background: '#FFF0F5', borderBottom: '2px solid #FFB3CE', paddingTop: 10, paddingBottom: 10 }}>
        <input type="checkbox"
          checked={selected.size === filtered.length && filtered.length > 0}
          onChange={toggleAll}
          className="w-4 h-4 rounded border-gray-300 text-[#F63B28] focus:ring-[#F63B28]/30" />
        {/* 작업 H-3 — 정원 창고는 "작업 단계·예상 마진·예상 판매가"로 라벨을
            바꿔 실적이 아니라 전망치임을 명시(SCREEN_DIFFERENTIATION_SPEC_
            2026-07-17 §4-3). 꽃밭 돌보기는 실적 라벨 유지. */}
        {/* #281 컴팩트: 트랙 수와 라벨 수가 반드시 일치해야 정렬이 안 깨진다. */}
        {(isGarden
          ? (compact
              ? ['상품명 / 상품코드(SKU)', '작업 단계', '점수', '관리']
              : ['상품명 / 상품코드(SKU)', '작업 단계', '공급사', '예상 마진', '예상 판매가', '준비도', '점수', '관리'])
          : (compact
              ? ['상품명 / 상품코드(SKU)', '상태', '좀비 지수', '관리']
              : ['상품명 / 상품코드(SKU)', '상태', '공급사', '배송', '순마진', '판매가', '좀비 지수', '관리'])
        ).map(h => (
          <span key={h} className="text-[11px] font-black tracking-wide" style={{ color: '#F63B28' }}>{h}</span>
        ))}
      </div>
      <div style={{ height: 1, background: '#F8DCE5' }} />
    </>
  );

  // SEED-SAVE C-4 — status-segmented default list (작성중 → 발행대기 → 발행됨 → …).
  // Each segment is a labelled section header followed by its rows; DRAFT/READY get
  // their own top sections so in-progress items are immediately visible.
  const StatusSectionsView = () => (
    <div>
      {statusSections.map(({ key, label, dot, items }) => (
        <div key={key} className="gd-care__secwrap" style={{ borderBottom: '1.5px solid #F8DCE5' }}>
          <div className="gd-care__sec flex items-center gap-2 px-4 py-2.5" style={{ background: '#FFF8FA' }}>
            <span className={`w-2 h-2 rounded-full ${dot} shrink-0`} />
            <span className="text-sm font-bold text-gray-800">{label}</span>
            <span className="text-xs px-1.5 py-0.5 rounded-lg font-bold" style={{ background: '#F8DCE5', color: '#F63B28' }}>{items.length}</span>
          </div>
          <div style={{ borderTop: '1px solid #F8DCE5' }}>
            {items.map((p, i) => renderRow(p, i, i === items.length - 1))}
          </div>
        </div>
      ))}
    </div>
  );

  const GroupView = () => (
    <div>
      {grouped.map(({ key, label, items }) => {
        const expanded         = expandedGroups.has(key);
        const groupSelected    = items.every(p => selected.has(p.id));
        const hasTemplateIssue = items.some(p => !p.shippingTemplateId);
        const hasDangerMargin  = items.some(p => p._hs.costKnown && p._hs.netMarginRate < 5);
        return (
          <div key={key} style={{ borderBottom: '1.5px solid #F8DCE5' }}>
            <div className="flex items-center gap-3 px-4 py-3 hover:bg-pink-50 transition-colors" style={{ background: '#FFF8FA' }}>
              <input type="checkbox" checked={groupSelected} onChange={() => toggleGroup(key)}
                onClick={e => e.stopPropagation()}
                className="w-4 h-4 rounded border-gray-300 text-[#F63B28] focus:ring-[#F63B28]/30" />
              <button onClick={() => toggleExpand(key)} className="flex items-center gap-2 flex-1 min-w-0">
                {expanded ? <ChevronDown size={14} style={{ color: '#F63B28' }} /> : <ChevronRight size={14} style={{ color: '#F63B28' }} />}
                <span className="text-sm font-bold text-gray-800">{label}</span>
                <span className="text-xs px-1.5 py-0.5 rounded-lg font-bold" style={{ background: '#F8DCE5', color: '#F63B28' }}>{items.length}</span>
              </button>
              <div className="flex items-center gap-2 shrink-0">
                {hasTemplateIssue && (
                  <span className="text-xs flex items-center gap-1 px-2 py-0.5 rounded-lg"
                    style={{ background: '#FFF0F5', color: '#F63B28', border: '1px solid #FFB3CE' }}>
                    <Truck size={10} /> 배송 미설정 있음
                  </span>
                )}
                {hasDangerMargin && (
                  <span className="text-xs flex items-center gap-1 px-2 py-0.5 rounded-lg"
                    style={{ background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca' }}>
                    <AlertTriangle size={10} /> 역마진 주의
                  </span>
                )}
                <ExcelExportButton mode="batch" productIds={items.map(p => p.id)} buttonText="그룹 엑셀"
                  buttonClassName="flex items-center gap-1 text-xs px-2 py-1 rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 transition" />
              </div>
            </div>
            {expanded && (
              <div style={{ borderTop: '1px solid #F8DCE5' }}>
                {items.map((p, i) => renderRow(p, i, i === items.length - 1))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="flex h-full gd-care" style={{ minHeight: 'calc(100vh / var(--ui-scale, 1))', background: 'transparent' }}>
      {/* R-3 (rev58 운영자 스크린샷) — 패널이 열리면 목록을 밀어내 순마진·판매가
          등 우측 컬럼이 패널 뒤로 가려지지 않게 한다(압축모드 대신 margin-right
          — 구현 단순 + 맥락 유지, #245). 패널 폭(min(720px,50vw))과 동일 값. */}
      <div className="flex-1 min-w-0 p-6 space-y-4" style={{ marginRight: sideProduct ? 'min(720px, 50vw)' : 0, transition: 'margin-right 0.2s ease' }}>

        {/* Page header */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="gd-dup-title" style={{ position: 'relative', width: 52, height: 52, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="52" height="52" viewBox="0 0 52 52" fill="none" style={{ position: 'absolute', top: 0, left: 0 }}>
                  {([0,60,120,180,240,300] as number[]).map((deg, i) => {
                    const r = deg * Math.PI / 180; const cx = 26 + Math.cos(r) * 11.4; const cy = 26 + Math.sin(r) * 11.4;
                    return <ellipse key={i} cx={cx} cy={cy} rx={14} ry={10.4} transform={`rotate(${deg} ${cx} ${cy})`} fill="#F63B28" />;
                  })}
                  <circle cx="26" cy="26" r="14.6" fill="#F63B28" />
                </svg>
                <svg style={{ position: 'relative', zIndex: 1 }} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/>
                  <line x1="3" y1="6" x2="21" y2="6"/>
                  <path d="M16 10a4 4 0 0 1-8 0"/>
                </svg>
              </div>
              <h1 className="font-display gd-dup-title" style={{ fontSize: 22, fontWeight: 900, color: '#1A1A1A', margin: 0 }}>{pageTitle}</h1>
            </div>
            <div className="flex items-center gap-2 gd-care__acts" style={{ flexShrink: 0 }}>
              {/* View mode toggle */}
              <div className="flex rounded-xl overflow-hidden" style={{ border: '1.5px solid #F8DCE5', background: '#fff' }}>
                <button onClick={() => setViewMode('list')}
                  className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold transition-colors"
                  style={{ background: viewMode === 'list' ? '#F63B28' : 'transparent', color: viewMode === 'list' ? '#fff' : '#6B6B6B' }}>
                  <LayoutList size={13} /> 목록
                </button>
                <button onClick={() => setViewMode('group')}
                  className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold transition-colors"
                  style={{ background: viewMode === 'group' ? '#F63B28' : 'transparent', color: viewMode === 'group' ? '#fff' : '#6B6B6B' }}>
                  <Layers size={13} /> 공급사별
                </button>
              </div>
              <button onClick={fetchProducts} disabled={loading}
                className="p-2 rounded-xl transition disabled:opacity-40"
                style={{ border: '1.5px solid #F8DCE5', background: '#fff' }} title="새로고침">
                <RefreshCw size={14} className={`text-gray-500 ${loading ? 'animate-spin' : ''}`} />
              </button>
              {/* 작업 H-1 (SCREEN_DIFFERENTIATION_SPEC_2026-07-17 §4-1) — 헤더
                  액션 분화. 정원 창고=아직 스토어에 없는 상품 정리소라 네이버
                  동기화·가져오기가 무의미(대상 0건)하고, 대신 씨앗 확보(상품
                  등록·크롤링)+일괄 발행이 핵심 액션. 꽃밭 돌보기=이미 발행된
                  상품 관리라 신규 등록은 온실아틀리에 소관(#266). */}
              {isGarden ? (
                <>
                  <Link href="/crawl" className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition"
                    style={{ border: '1.5px solid #F8DCE5', background: '#fff', color: '#6B6B6B' }}>
                    <Search size={13} /> 크롤링에서 가져오기
                  </Link>
                  <button onClick={() => setShowGardenPublishModal(true)} disabled={gardenCounts.ready === 0}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition disabled:opacity-40"
                    style={{ border: '1.5px solid #bbf7d0', background: '#F0FDF4', color: '#15803d' }}
                    title={
                      gardenCounts.ready > 0
                        ? '준비도 100%인 상품을 한 번에 발행'
                        // 2026-07-30 (UX-1, #308 3초룰 §0) — 비활성 사유를 원인+행동으로
                        // 명시. 검수 대기와 구조 미흡을 구분(둘 다 있으면 검수 대기 우선
                        // — 검수는 정보 입력만으론 안 풀리는, 셀러가 놓치기 쉬운 축).
                        : gardenCounts.reviewPending > 0
                        ? `검수 승인 후 이용 가능 — 검수 승인 대기 ${gardenCounts.reviewPending}건 (씨앗심기에서 승인)`
                        : gardenCounts.notReady > 0
                        ? `발행 준비도를 먼저 채워주세요 — 준비 미흡 ${gardenCounts.notReady}건`
                        : '발행 가능한 상품이 없어요'
                    }>
                    <Send size={13} /> 준비된 것 일괄 발행 {gardenCounts.ready}
                  </button>
                  <Link href="/products/new" className="gd-care__btn--red flex items-center gap-1.5 px-4 py-2 text-white rounded-xl text-sm font-bold transition"
                    style={{ background: '#F63B28' }}>
                    <Plus size={14} /> 상품 등록
                  </Link>
                </>
              ) : (
                <>
                  {/* B-3: Naver real-time sync button */}
                  <button
                  onClick={handleNaverSync}
                  disabled={naverSyncing}
                    title={naverSyncMsg || '네이버 실시간 상품 상태 동기화'}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition disabled:opacity-40"
                    style={{
                      border: `1.5px solid ${Object.keys(naverMismatches).length > 0 ? '#fca5a5' : '#F8DCE5'}`,
                      background: Object.keys(naverMismatches).length > 0 ? '#fff1f1' : '#fff',
                      color: Object.keys(naverMismatches).length > 0 ? '#F63B28' : '#6B6B6B',
                    }}>
                    <RefreshCw size={13} className={naverSyncing ? 'animate-spin' : ''} />
                    {naverSyncing ? '동기화 중...' : '네이버 동기화'}
                    {Object.keys(naverMismatches).length > 0 && (
                      <span style={{ background: '#F63B28', color: '#fff', borderRadius: 99, padding: '1px 6px', fontSize: 10, fontWeight: 800 }}>
                        {Object.keys(naverMismatches).length}
                      </span>
                    )}
                  </button>
                  {naverSyncMsg && (
                    <span style={{ fontSize: 11, color: Object.keys(naverMismatches).length > 0 ? 'var(--gd-red)' : 'var(--gd-ink)', fontWeight: 600 }}>
                      {naverSyncMsg}
                    </span>
                  )}
                  {/* 연동 진입점 (#245 Phase 3, 작업 F 재이식) — 구 /products/link
                      라우트를 헤더 버튼→모달로 흡수(#256 단일 목록·별도 화면 폐기). */}
                  <button onClick={() => setShowImportModal(true)} title="네이버 스토어에서 상품 가져오기 (연동)"
                    className="gd-care__btn--red flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition"
                    style={{ border: '1.5px solid #bfdbfe', background: '#EFF6FF', color: '#1d4ed8' }}>
                    <Link2 size={13} /> 네이버 상품 가져오기
                  </button>
                </>
              )}
            </div>
          </div>
          <div className="gd-care__rule" style={{ height: 2.5, background: '#FFB3CE', borderRadius: 99, margin: '8px 0 6px' }} />
          <p style={{ fontSize: 12, color: '#888', margin: 0 }}>전체 {raw.length}개 · 표시 {filtered.length}개</p>
          {/* 검수 안내 큐 (#307, 2026-07-23) — 미발행 상품은 "발행하러 가기"로
              재촉하지 않는다. 준비도 체크섬 통과 ≠ 발행 승인. 씨앗심기 검수
              (SEO 상품명·키워드·썸네일)로 안내만 한다. 조건축=naverProductId
              null(미발행 상태) — notReady(입력정보 부족)와는 다른 축이다. */}
          {isGarden && gardenCounts.unpublished > 0 && (
            <Link href="/products/new"
              className="gd-care__notice flex items-center gap-1.5 mt-2 px-3 py-2 rounded-xl text-xs font-bold transition w-fit"
              style={{ border: '1.5px solid #fecdd3', background: '#fff1f2', color: '#be123c' }}>
              <PackageX size={13} /> 검수 대기 {gardenCounts.unpublished}건 — 씨앗심기에서 확인
            </Link>
          )}
        </div>

        {/* 디스코드 딥링크 컨텍스트 배너(#62 전 알림 공통) — 디스코드에서 본 요약을
            웹앱 상단에 재현한다. highlight 대상 상품을 못 찾았거나(오래된 알림)
            닫았으면 조용히 생략. */}
        {highlightProductId && highlightFrom && !highlightBannerDismissed && HIGHLIGHT_FROM_BANNER[highlightFrom] && (
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl"
            style={{ background: '#FFF1F1', border: '1px solid #FFB3CE' }}>
            <p className="text-xs font-semibold" style={{ color: '#9a3412' }}>
              {(() => { const BannerIcon = HIGHLIGHT_FROM_BANNER[highlightFrom].icon; return <BannerIcon size={13} className="inline -mt-0.5 mr-1" />; })()}
              {HIGHLIGHT_FROM_BANNER[highlightFrom].text}
            </p>
            <button onClick={() => setHighlightBannerDismissed(true)} className="p-1 rounded-lg hover:bg-black/5 flex-shrink-0" aria-label="배너 닫기">
              <X size={13} style={{ color: '#9a3412' }} />
            </button>
          </div>
        )}

        {!isGarden && <CareSideStrip zombie={counts.revival} reactivation={counts.reactivation} />}

        {/* Toolbar */}
        {/* Phase 2-MOBILE-3 M2/M3: mobile stacks toolbar vertically so the
            6-tab pill and search input get full width each; tab pill scrolls
            horizontally on overflow. Desktop (lg+) wraps as before. */}
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-3 lg:flex-wrap">
          <div className="flex items-center gap-2 w-full lg:w-auto shrink-0">
            {/* 작업 H-2 (SCREEN_DIFFERENTIATION_SPEC_2026-07-17 §4-2) — 정원
                창고는 판매 상태(판매중/판매중지/좀비꽃) 필터가 무의미(대상 0건,
                #266)하므로 작업 단계 기준(준비 미흡/발행 가능)으로 교체.
                꽃밭 돌보기 뷰의 건수가 새어 보이던 문제의 근본 원인이었음. */}
            {isGarden ? (
              <div className="gd-care__tabs flex rounded-xl overflow-x-auto lg:overflow-hidden" style={{ background: '#fff', border: '1.5px solid #F8DCE5' }}>
                {([
                  ['notReady', '준비 미흡', gardenCounts.notReady, 'bg-rose-500'],
                  ['reviewPending', '검수 승인 대기', gardenCounts.reviewPending, 'bg-amber-500'],
                  ['ready', '발행 가능', gardenCounts.ready, 'bg-green-500'],
                  ['all', '전체', gardenCounts.all, 'bg-gray-400'],
                ] as const).map(([key, label, count, dot]) => (
                  <button key={key} onClick={() => setGardenReadiness(key)} aria-pressed={gardenReadiness === key}
                    className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap"
                    style={{ background: gardenReadiness === key ? '#F63B28' : 'transparent', color: gardenReadiness === key ? '#fff' : '#6B6B6B' }}>
                    {gardenReadiness === key
                      ? <span className="w-1.5 h-1.5 rounded-full bg-white opacity-90" />
                      : <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
                    }
                    {label}
                    <span className="ml-0.5 px-1 rounded-md text-[10px] font-bold"
                      style={{ background: gardenReadiness === key ? 'rgba(255,255,255,0.9)' : '#F8DCE5', color: '#F63B28' }}>
                      {count}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <>
                <div className="gd-care__tabs flex rounded-xl overflow-x-auto lg:overflow-hidden" style={{ background: '#fff', border: '1.5px solid #F8DCE5' }}>
                  {PRIMARY_TAB_KEYS.map(k => (
                    <button key={k} onClick={() => { setTab(k); setSelected(new Set()); }} aria-pressed={tab === k}
                      className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap"
                      style={{ background: tab === k ? '#F63B28' : 'transparent', color: tab === k ? '#fff' : '#6B6B6B' }}>
                      {tab === k
                        ? <span className="w-1.5 h-1.5 rounded-full bg-white opacity-90" />
                        : <span className={`w-1.5 h-1.5 rounded-full ${TAB_CONFIG[k].dot}`} />
                      }
                      {TAB_CONFIG[k].label}
                      <span className="ml-0.5 px-1 rounded-md text-[10px] font-bold"
                        style={{ background: tab === k ? 'rgba(255,255,255,0.9)' : '#F8DCE5', color: '#F63B28' }}>
                        {counts[k]}
                      </span>
                    </button>
                  ))}
                </div>

                {/* 더보기 드롭다운 — 나머지 필터(전체/발행대기/네이버 등록
                    대기/품절/마진 낮음/동기화 필요)를 여기 수렴 (#256 밀도 완화).
                    작성중(정원 창고)은 사이드바 "꿀통 창고" 진입점 소관이라 여기선 제외. */}
                <div className="relative">
                  <button type="button" onClick={() => setShowMoreFilters(v => !v)} aria-pressed={MORE_TAB_KEYS.includes(tab)}
                    className="gd-care__btn flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap"
                    style={{
                      background: MORE_TAB_KEYS.includes(tab) ? '#F63B28' : '#fff',
                      color: MORE_TAB_KEYS.includes(tab) ? '#fff' : '#6B6B6B',
                      border: '1.5px solid', borderColor: MORE_TAB_KEYS.includes(tab) ? '#F63B28' : '#F8DCE5',
                    }}>
                    {MORE_TAB_KEYS.includes(tab) ? TAB_CONFIG[tab].label : '더보기'}
                    {MORE_TAB_KEYS.includes(tab) && (
                      <span className="px-1 rounded-md text-[10px] font-bold" style={{ background: 'rgba(255,255,255,0.9)', color: '#F63B28' }}>
                        {counts[tab]}
                      </span>
                    )}
                    <ChevronDown size={12} />
                  </button>
                  {showMoreFilters && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setShowMoreFilters(false)} />
                      <div className="absolute z-50" style={{
                        top: '110%', left: 0, minWidth: 180,
                        background: '#fff', border: '1.5px solid #F8DCE5', borderRadius: 12,
                        boxShadow: '0 8px 24px rgba(0,0,0,0.12)', overflow: 'hidden',
                      }}>
                        {MORE_TAB_KEYS.filter(k => k !== 'draft').map(k => (
                          <button key={k} type="button"
                            onClick={() => { setTab(k); setSelected(new Set()); setShowMoreFilters(false); }}
                            className="w-full flex items-center justify-between gap-3 px-3 py-2 text-xs font-semibold transition hover:bg-pink-50"
                            style={{ color: tab === k ? '#F63B28' : '#3A3A3A', background: tab === k ? '#FFF0F5' : 'transparent' }}>
                            <span className="flex items-center gap-1.5">
                              <span className={`w-1.5 h-1.5 rounded-full ${TAB_CONFIG[k].dot}`} />
                              {TAB_CONFIG[k].label}
                            </span>
                            <span className="px-1 rounded-md text-[10px] font-bold" style={{ background: '#F8DCE5', color: '#F63B28' }}>
                              {counts[k]}
                            </span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Phase 2-MOBILE-3 M3: full-width on mobile, fixed cap on desktop. */}
          <div className="gd-care__search relative w-full lg:min-w-[180px] lg:max-w-xs">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: '#D4B0BC' }} />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="상품명, 상품코드(SKU) 검색"
              className="w-full pl-8 pr-4 py-2 text-sm rounded-xl transition"
              style={{ background: '#fff', border: '1.5px solid #F8DCE5', outline: 'none' }}
              onFocus={e => { e.currentTarget.style.borderColor = '#FF6B8A'; e.currentTarget.style.boxShadow = '0 0 0 3px rgba(255,107,138,0.13)'; }}
              onBlur={e => { e.currentTarget.style.borderColor = '#F8DCE5'; e.currentTarget.style.boxShadow = ''; }}
            />
          </div>

          <button onClick={() => setShowUploadReady(v => !v)} aria-pressed={showUploadReady}
            className="gd-care__btn flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors"
            style={{
              background: showUploadReady ? '#F63B28' : '#fff',
              color: showUploadReady ? '#fff' : '#6B6B6B',
              border: '1.5px solid', borderColor: showUploadReady ? '#F63B28' : '#F8DCE5',
            }}>
            <Upload size={12} /> 업로드 준비 미흡만
          </button>

          {/* C2: store status / supplier status chips (selling view only). */}
          {!isGarden && (
            <div className="gd-care__chips w-full flex flex-col gap-1.5">
              {([
                ['스토어 상태', NAVER_CHIPS.map(c => ({ key: c.key, label: c.label, count: chipCounts.naver[c.key] })), naverChip, (k: string) => setNaverChip(k as NaverChip)],
                ['공급처 상태', SUPPLIER_CHIPS.map(c => ({ key: c.key, label: c.label, count: chipCounts.supplier[c.key] })), supplierChip, (k: string) => setSupplierChip(k as SupplierChip)],
              ] as const).map(([rowLabel, items, active, onPick]) => (
                <div key={rowLabel} className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-bold w-16 shrink-0" style={{ color: '#B0A0A8' }}>{rowLabel}</span>
                  {items.map(it => (
                    <button key={it.key} type="button" onClick={() => { onPick(it.key); setSelected(new Set()); }} aria-pressed={active === it.key}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors whitespace-nowrap"
                      style={{
                        background: active === it.key ? '#F63B28' : '#fff',
                        color: active === it.key ? '#fff' : '#6B6B6B',
                        border: '1.5px solid', borderColor: active === it.key ? '#F63B28' : '#F8DCE5',
                      }}>
                      {it.label}
                      <span className="text-[10px] font-bold" style={{ opacity: 0.8 }}>{it.count}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}

          {/* Supplier filter badge — shown when navigated from 거래처 명단 */}
          {supplierFilter && (() => {
            const supplierName = raw.find(p => p.supplierId === supplierFilter)?.supplierName;
            return (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 12, background: '#eff6ff', border: '1.5px solid #bfdbfe' }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: '#1d4ed8' }}>
                  {supplierName ?? '공급사'} 상품만 보기
                </span>
                <button
                  onClick={() => setSupplierFilter('')}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#60a5fa', padding: 0, display: 'flex', alignItems: 'center' }}
                  title="필터 해제"
                >
                  <X size={13} />
                </button>
              </div>
            );
          })()}
        </div>

        {error && (
          <div className="flex items-center gap-2 px-4 py-3 bg-red-50 border border-red-200 rounded-xl">
            <AlertTriangle size={14} className="text-red-500" />
            <span className="text-sm text-red-600">{error}</span>
            <button onClick={fetchProducts} className="ml-auto text-xs text-red-500 underline">다시 시도</button>
          </div>
        )}

        {/* Phase 2-MOBILE-1c: desktop table (lg+) — unchanged behaviour.
            #222: readable (Pretendard) font on the data grid (table container
            anchor, so the page title above keeps its own font role). */}
        <div className="gd-care__sheet hidden lg:block kk-readable" style={{ background: '#fff', border: '1.5px solid #F8DCE5', borderRadius: 18, overflow: 'hidden' }}>
          {/* #275 — 컬럼이 안 들어가면 조용히 붕괴시키지 말고 가로 스크롤로 넘긴다.
              헤더와 행이 같은 스크롤 컨테이너 안에 있어야 스크롤 시 정렬이 유지된다. */}
          <div style={{ overflowX: 'auto' }}>
          <TableHeader />
          {loading ? (
            <div className="py-16 text-center">
              <RefreshCw size={24} className="animate-spin mx-auto mb-3" style={{ color: '#FFB3CE' }} />
              <p className="text-sm" style={{ color: '#B0A0A8' }}>불러오는 중...</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-16 text-center">
              <Package size={32} className="mx-auto mb-3" style={{ color: '#F8DCE5' }} />
              <p className="text-sm" style={{ color: '#B0A0A8' }}>표시할 상품이 없습니다</p>
              {tab !== 'all' && <button onClick={() => setTab('all')} className="mt-2 text-xs underline" style={{ color: '#F63B28' }}>전체 보기</button>}
            </div>
          ) : viewMode === 'group' ? (
            <GroupView />
          ) : tab === 'all' ? (
            // C-4: default (no status tab) view groups by status segment.
            <StatusSectionsView />
          ) : (
            <div>{filtered.map((p, idx) => renderRow(p, idx, idx === filtered.length - 1))}</div>
          )}
          </div>

          {filtered.length > 0 && (
            <div className="gd-care__foot px-4 py-2.5 flex items-center justify-between text-xs"
              style={{ borderTop: '1px solid #F8DCE5', background: '#FFF8FA', color: '#B0A0A8' }}>
              <span>{filtered.length}개 표시</span>
              <ExcelExportButton mode="filter" filters={{ status: undefined }} buttonText="전체 엑셀 다운로드"
                buttonClassName="flex items-center gap-1 text-gray-500 hover:text-gray-700 transition" />
            </div>
          )}
        </div>

        {/* Phase 2-MOBILE-1c: mobile card stack (<lg). Reuses `filtered` and
            the same action handlers (toggleStatus / deleteProduct / Link to
            edit + studio). Cards keep the four canonical actions per row with
            44x44px touch targets. Group view collapses to a flat stack on
            mobile to keep the gesture surface predictable; rare enough that
            losing the grouping UI on small screens is acceptable. */}
        <div className="lg:hidden kk-readable">
          {loading ? (
            <div className="gd-mcard py-12 text-center" style={{ background: '#fff', border: '1.5px solid #F8DCE5', borderRadius: 16 }}>
              <RefreshCw size={20} className="animate-spin mx-auto mb-2" style={{ color: '#FFB3CE' }} />
              <p className="text-sm" style={{ color: '#B0A0A8' }}>불러오는 중...</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="gd-mcard py-12 text-center" style={{ background: '#fff', border: '1.5px solid #F8DCE5', borderRadius: 16 }}>
              <Package size={28} className="mx-auto mb-2" style={{ color: '#F8DCE5' }} />
              <p className="text-sm" style={{ color: '#B0A0A8' }}>표시할 상품이 없습니다</p>
              {tab !== 'all' && <button onClick={() => setTab('all')} className="mt-2 text-xs underline" style={{ color: '#F63B28' }}>전체 보기</button>}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {mobileList.map((p) => {
                const isSel = selected.has(p.id);
                const honey = p._hs;
                const seo = Math.max(0, Math.min(100, p._hs?.seoScore ?? 0));
                const seoColor = seo >= 75 ? 'var(--gd-ink)' : 'var(--gd-red)';
                return (
                  <article
                    key={p.id}
                    className="gd-mcard"
                    data-selected={isSel || undefined}
                    style={{
                      background: '#fff',
                      border: isSel ? '1.5px solid #F63B28' : '1.5px solid #F8DCE5',
                      borderRadius: 14,
                      padding: 12,
                      wordBreak: 'keep-all',
                      boxShadow: isSel ? '0 2px 8px rgba(230,35,16,0.10)' : '0 1px 2px rgba(230,35,16,0.04)',
                    }}
                  >
                    {/* Header — checkbox + thumbnail + name + sku */}
                    <header style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                      <input
                        type="checkbox"
                        checked={isSel}
                        onChange={() => toggleSelect(p.id)}
                        className="w-5 h-5 rounded border-gray-300 text-[#F63B28] focus:ring-[#F63B28]/30 shrink-0"
                        style={{ marginTop: 2 }}
                      />
                      {p.mainImage ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={p.mainImage}
                          alt=""
                          width={56}
                          height={56}
                          style={{ width: 56, height: 56, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }}
                        />
                      ) : (
                        <div style={{
                          width: 56, height: 56, borderRadius: 10,
                          background: '#FFF0F5', display: 'flex',
                          alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                        }}>
                          <Package size={22} style={{ color: '#FFB3CE' }} />
                        </div>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <Link
                          href={`/products/new?edit=${p.id}`}
                          style={{
                            fontSize: 14,
                            fontWeight: 800,
                            color: '#1A1A1A',
                            textDecoration: 'none',
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                            lineHeight: 1.35,
                          }}
                        >
                          {p.name}
                        </Link>
                        {p.sku && (
                          <p style={{
                            fontSize: 11, color: '#888', margin: '4px 0 0',
                            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                          }}>
                            {p.sku}
                          </p>
                        )}
                        {/* 배지 레일(#280) — 예전 모바일 카드에는 처분 권고·좀비 배지가
                            아예 없어서, 같은 상품인데 폰으로 보면 앱의 판단이 사라졌다.
                            데스크톱 행과 **같은 빌더**를 써서 두 화면이 갈라지지 않게 한다(#62).
                            SKU는 위에 이미 있으므로 레일에서는 제외. 폭이 좁아 레일이
                            스스로 접으므로 max를 따로 주지 않는다(#274 실측 자동맞춤). */}
                        <div style={{ marginTop: 5 }}>
                          <BadgeRail
                            items={buildProductBadgeItems(p, {
                              inventory: inventoryByProductId[p.id],
                              mismatch: naverMismatches[p.id],
                              nameDiag: nameDiagnoses[p.id],
                              readiness: readinessMap[p.id],
                              mode: isGarden ? 'sourcing' : 'selling',
                              includeSku: false,
                            })}
                          />
                        </div>
                      </div>
                    </header>

                    {/* Body — price / margin / SEO bar */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 14, fontWeight: 800, color: '#1A1A1A' }}>
                        {Number(p.salePrice ?? 0).toLocaleString()}원
                      </span>
                      {!hasCost(p.supplierPrice) ? (
                        <span
                          className="gd-mchip is-red"
                          style={{
                            fontSize: 11, fontWeight: 700,
                            padding: '2px 8px', borderRadius: 99,
                          }}
                          title={costUnknown.tooltip}
                        >
                          {costUnknown.label}
                        </span>
                      ) : typeof honey?.netMarginRate === 'number' && (
                        <span
                          className={`gd-mchip${honey.netMarginRate < 5 ? ' is-red' : ''}`}
                          style={{
                            fontSize: 11, fontWeight: 700,
                            padding: '2px 8px', borderRadius: 99,
                          }}
                        >
                          마진 {honey.netMarginRate.toFixed(1)}%
                        </span>
                      )}
                      <span
                        className={`gd-mchip${p.status === 'OUT_OF_STOCK' ? ' is-red' : ''}`}
                        style={{
                          fontSize: 10, fontWeight: 700,
                          padding: '2px 7px', borderRadius: 99,
                        }}
                      >
                        {p.status === 'ACTIVE' ? '판매중' : p.status === 'OUT_OF_STOCK' ? '품절' : 'DRAFT'}
                      </span>
                    </div>

                    {/* SEO bar */}
                    <div style={{ marginTop: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#888', marginBottom: 3 }}>
                        <span>SEO 점수</span>
                        <span style={{ fontWeight: 800, color: seoColor }}>{seo}/100</span>
                      </div>
                      <div style={{ height: 5, background: '#FFF0F5', borderRadius: 99, overflow: 'hidden' }}>
                        <div style={{
                          height: '100%', width: `${seo}%`,
                          background: seoColor,
                          borderRadius: 99,
                          transition: 'width 0.2s',
                        }} />
                      </div>
                    </div>

                    {/* Actions — 44px touch targets */}
                    {/* #334-A1(2026-08-10): 데스크톱과 동일하게 상태 순환
                        단축버튼 제거(운영자 신고 — "동기화 아이콘" 오인,
                        confirm 게이트 부재 위험). 상태 변경은 상품 상세
                        패널의 확인창 있는 정식 경로로. */}
                    <div style={{ display: 'flex', gap: 6, marginTop: 10, borderTop: '1px solid #F8DCE5', paddingTop: 10 }}>
                      <Link
                        href={`/products/new?edit=${p.id}`}
                        className="gd-mcard__act"
                        aria-label="수정"
                        style={{
                          flex: 1, minHeight: 44, minWidth: 44,
                          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4,
                          background: '#EFF6FF', border: '1.5px solid #BFDBFE',
                          color: '#2563EB', borderRadius: 10, textDecoration: 'none',
                          fontSize: 11, fontWeight: 700,
                        }}
                      >
                        <Edit2 size={14} />
                        <span>수정</span>
                      </Link>
                      <Link
                        href={`/studio?product=${p.id}`}
                        className="gd-mcard__act"
                        aria-label="온실 아틀리에"
                        style={{
                          flex: 1, minHeight: 44, minWidth: 44,
                          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4,
                          background: '#FFF0F5', border: '1.5px solid #FFB3CE',
                          color: '#F63B28', borderRadius: 10, textDecoration: 'none',
                          fontSize: 11, fontWeight: 700,
                        }}
                      >
                        <Palette size={14} />
                        <span>온실</span>
                      </Link>
                      <button
                        onClick={() => deleteProduct(p.id)}
                        className="gd-mcard__act gd-mcard__act--del"
                        aria-label="삭제"
                        style={{
                          minHeight: 44, minWidth: 44,
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          background: '#fff', border: '1.5px solid #fecaca',
                          color: '#dc2626', borderRadius: 10, cursor: 'pointer',
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </article>
                );
              })}
              <div className="text-xs text-center" style={{ color: '#B0A0A8', marginTop: 4 }}>
                {filtered.length}개 표시
              </div>
            </div>
          )}
        </div>

        {selected.size > 0 && <div style={{ height: 72 }} />}
      </div>

      {sideProduct && (
        <>
          <div className="fixed inset-0 bg-black/20 z-40" onClick={() => setSide(null)} />
          <SidePanel product={sideProduct} inventory={inventoryByProductId[sideProduct.id]} onClose={() => setSide(null)} onDelete={deleteProduct} onMutate={handleProductMutate} onReset={handleProductReset} onStockSync={handleStockSync} onStatusApplied={fetchProducts} onConnectSupplierCode={handleConnectSupplierCode} onBackfillCategory={handleBackfillCategory} />
        </>
      )}

      <BulkFloatMenu
        selectedIds={[...selected]}
        onClear={() => setSelected(new Set())}
        onApplyTemplate={() => setShowTemplateModal(true)}
        onExcelWithCheck={() => setShowReadinessModal(true)}
        onBulkStatusChange={handleBulkStatusChange}
        onNaverRegister={() => setShowNaverRegisterModal(true)}
      />

      {showNaverRegisterModal && (
        <NaverRegisterModal
          products={scored.filter(p => selected.has(p.id))}
          inventory={inventoryByProductId}
          reviewApproved={reviewApprovedMap}
          onClose={() => setShowNaverRegisterModal(false)}
          onSuccess={() => { setShowNaverRegisterModal(false); setSelected(new Set()); fetchProducts(); }}
        />
      )}

      {showGardenPublishModal && (
        <NaverRegisterModal
          products={gardenCounts.readyProducts}
          inventory={inventoryByProductId}
          reviewApproved={reviewApprovedMap}
          onClose={() => setShowGardenPublishModal(false)}
          onSuccess={() => { setShowGardenPublishModal(false); fetchProducts(); }}
        />
      )}

      {showImportModal && (
        <NaverImportModal
          onClose={() => setShowImportModal(false)}
          onImported={() => { fetchProducts(); }}
        />
      )}

      {showReadinessModal && (
        <ReadinessCheckModal
          products={scored.filter(p => selected.has(p.id))}
          onConfirm={() => {
            setShowReadinessModal(false);
            setExcelPending(true);
          }}
          onCancel={() => setShowReadinessModal(false)}
        />
      )}

      {/* excelPending handled by useEffect above — no JSX needed here */}

      {showTemplateModal && (
        <ApplyTemplateModal
          selectedIds={[...selected]}
          onClose={() => setShowTemplateModal(false)}
          onSuccess={() => { setShowTemplateModal(false); setSelected(new Set()); fetchProducts(); }}
        />
      )}
    </div>
  );
}

export default function ProductsPage() {
  return (
    <Suspense fallback={
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 'calc(100vh / var(--ui-scale, 1))' }}>
        <div style={{ width: 32, height: 32, border: '3px solid #FFB3CE', borderTop: '3px solid #F63B28', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
      </div>
    }>
      <ProductsPageInner />
    </Suspense>
  );
}
