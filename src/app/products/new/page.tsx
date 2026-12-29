'use client';
import { Suspense, useState, useEffect, useMemo, useRef, useDeferredValue, useCallback } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { restoreOptions } from '@/lib/products/option-restore';
import { v4 as uuidv4 } from 'uuid';
import * as XLSX from 'xlsx';
import {
  Tag, Truck, Wrench, Star, Bell, Clipboard, CheckCircle, XCircle, Settings,
  Package, Image as ImageIcon, Search, Gift, AlertTriangle, Info, ShieldAlert,
  Palette, Save, Database, Sprout, Download, Upload, RefreshCw,
  FolderTree, Type, Layers, Coins, Store, Hash, Pencil, Trash2,
  Loader, AlertCircle, CreditCard,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { deriveShippingFeeKind, SHIPPING_FEE_KIND_LABEL, SHIPPING_TYPE_CODE } from '@/lib/shipping/shipping-fee-kind';
import { shippingFeeTypeFormLabel, normalizeShippingFeeType } from '@/lib/products/product-margin';
import { sanitizeOptionValue, sanitizeOptionName, inspectOptionValue } from '@/lib/naver/option-text-rules';
import { normalizeCustomerBenefit, unitToForm, type CustomerBenefit } from '@/lib/products/customer-benefit';
// NAME-DIAG-1 (#151): the legacy product-name-checker readout + NameRulesPanel
// are superseded by the unified ProductNameDiagnostics live panel below.
import { OverflowMenu, StatusBadge, NumberInput } from '@/components/common';
import ElevatedDropdown from '@/components/common/ElevatedDropdown';
import {
  NAVER_CATEGORIES_FULL,
  type NaverCategoryEntry,
} from '@/lib/naver/naver-categories-full';
import { decodePrefill } from '@/lib/crawl/prefill-schema';
import { resolveEffectiveStock } from '@/lib/products/effective-stock';
import { lintHookPhrase } from '@/lib/seo/hook-phrase-guard';

// -- helpers derived from full 4,993-entry dataset --
function getDepth1List(): string[] {
  return Array.from(new Set(NAVER_CATEGORIES_FULL.map(c => c.d1).filter(Boolean))).sort();
}
function getDepth2List(d1: string): string[] {
  return Array.from(new Set(NAVER_CATEGORIES_FULL.filter(c => c.d1 === d1).map(c => c.d2).filter(Boolean))).sort();
}
function getDepth3List(d1: string, d2: string): string[] {
  return Array.from(new Set(NAVER_CATEGORIES_FULL.filter(c => c.d1 === d1 && c.d2 === d2).map(c => c.d3).filter(Boolean))).sort();
}
function getDepth4List(d1: string, d2: string, d3: string): string[] {
  return Array.from(new Set(NAVER_CATEGORIES_FULL.filter(c => c.d1 === d1 && c.d2 === d2 && c.d3 === d3).map(c => c.d4).filter(Boolean))).sort();
}
// PC-B-2 P15: keyword-based option group name derivation. Conservative
// 8-rule starter list — productName matches one rule -> use that label.
// Returns '옵션' as fallback (matches the previous hardcoded behaviour).
// Future PC-D may replace this with a crawler-supplied optionGroupName
// field or a category-keyed dictionary.
function deriveOptionGroupName(productName: string): string {
  const n = productName;
  if (/디퓨[저져]|향초|캔들|방향제|아로마/.test(n)) return '향';
  if (/원피스|블라우스|티셔츠|셔츠|치마|스커트|바지|레깅스|점퍼|재킷|코트|니트/.test(n)) return '사이즈/색상';
  if (/운동화|구두|샌들|슬리퍼|부츠|로퍼/.test(n)) return '사이즈';
  if (/가방|백팩|토트백|크로스백|숄더백|에코백/.test(n)) return '색상';
  if (/베개|이불|쿠션|침대|매트리스|침구/.test(n)) return '사이즈/색상';
  if (/머그|텀블러|보온병|물병|와인잔/.test(n)) return '용량/색상';
  if (/마스크팩|크림|로션|에센스|세럼|선크림/.test(n)) return '용량';
  if (/액자|포스터|월데코/.test(n)) return '사이즈';
  return '옵션';
}

function getCategoryId(d1: string, d2: string, d3: string, d4: string): string {
  // PC-A hotfix RC1: when caller provides no d4, accept any d4 (3-depth fallback)
  // instead of requiring an empty-d4 entry. Many d3 levels (~70%) only have
  // d4-filled siblings, so the previous strict logic silently returned '' for
  // valid 3-depth triples — which made prefill autofill mis-classify them as
  // taxonomy mismatch.
  if (d4) {
    const exact = NAVER_CATEGORIES_FULL.find(c =>
      c.d1 === d1 && c.d2 === d2 && c.d3 === d3 && c.d4 === d4
    );
    if (exact) return exact.code;
    // Fall through to 3-depth match if exact 4-depth missed.
  }
  const loose = NAVER_CATEGORIES_FULL.find(c =>
    c.d1 === d1 && c.d2 === d2 && c.d3 === d3
  );
  return loose?.code ?? '';
}
interface CategorySearchResult {
  categoryId: string; depth1: string; depth2: string; depth3: string; depth4: string;
}
function searchCategories(query: string, limit = 20): CategorySearchResult[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return NAVER_CATEGORIES_FULL
    .filter(c => c.fullPath.toLowerCase().includes(q))
    .slice(0, limit)
    .map(c => ({ categoryId: c.code, depth1: c.d1, depth2: c.d2, depth3: c.d3, depth4: c.d4 }));
}
import {
  KKOTIUM_DEFAULTS, COURIER_CODES, SHIPPING_FEE_TYPES, TAX_TYPES, ORIGIN_CODES,
} from '@/lib/naver/codes';
import { NAVER_EXCEL_COLUMNS } from '@/lib/naver/columns';
import {
  classifyUnitPricePolicy,
  UNIT_INDICATION_UNITS,
} from '@/lib/naver/unit-price-policy';
import { calcSeoScore } from '@/lib/seo-calculator';
import type { SeoResult } from '@/lib/seo-calculator';
import { MarginCalculator } from '@/components/products/MarginCalculator';
import ProductNameDiagnostics from '@/components/products/ProductNameDiagnostics';
import TemplateCodePicker from '@/components/products/TemplateCodePicker';
import { buildTemplateCopy, templateHookLine } from '@/lib/seo/copy-template';
import TagVerificationPanel from '@/components/products/TagVerificationPanel';
import { BulkEditModal } from '@/components/products/BulkEditModal';
import { ShippingTemplateModal, type ShippingTemplateItem } from '@/components/products/ShippingTemplateModal';
import NaverSEOWorkflow from '@/components/ai/NaverSEOWorkflow';
import HoneyScorePanel from '@/components/products/HoneyScorePanel';
import SubstituteEditor from '@/components/products/SubstituteEditor';
import ImageUploadDropzone from '@/components/products/ImageUploadDropzone';
import { productFormSerialize, productFormHydrate, type ProductFormValues } from '@/lib/products/product-form-mapping';
import { PlatformPicker, SupplierPicker } from '@/components/ui/PlatformSupplierPicker';
import MarginAdvisorPanel from '@/components/products/MarginAdvisorPanel';
import { calcUploadReadiness } from '@/lib/upload-readiness';
import { resolveConfidentCategory } from '@/lib/naver/category-id-resolver';
import { matchDeterministicCategories } from '@/lib/naver/category-deterministic-matcher';
import { getReturnCareFee, RETURN_CARE_STATS } from '@/lib/return-care-fees';
// Sprint 7-M2 Phase 3-C-2 — Studio cards mounted in 7th tab (visual automation)
import {
  DiagnosisCard, ThumbnailCard, DetailPageCard, ActionsCard,
  useStudioActions,
} from '@/components/studio';
import studioStrings from '@/lib/i18n/studio-strings.ko.json';
import productsNewStrings from '@/lib/i18n/products-new-strings.ko.json';
import { calcPrefillSalePrice, calcNetMargin } from '@/lib/naver-margin-advisor';
import { getMarginProfileByCode, getNaverFeeRate, getNaverFeeRateByD1, formatFeeRate } from '@/lib/naver-fee-rates-2026';
import { useSellerGrade } from '@/lib/hooks/useSellerGrade';
import { translateGateMessages } from '@/lib/naver/gate-message-i18n';

// NAVER_DIRECT_FIX_2026-12-09 — operator-facing copy for the direct-register flow.
const NAVER_DIRECT_PREFLIGHT_BLOCKED = '\uB124\uC774\uBC84 \uB4F1\uB85D \uC804 \uC810\uAC80\uC5D0\uC11C \uB9C9\uD614\uC5B4\uC694:'; // "Blocked at pre-register check:"
const NAVER_DIRECT_REGISTERED = '\uB124\uC774\uBC84\uC5D0 \uB4F1\uB85D\uB410\uC2B5\uB2C8\uB2E4. \uC0C1\uD488\uBC88\uD638'; // "Registered on Naver. Product no."
const PUBLISH_REVIEW_REASON_LABEL: Record<string, string> = {
  READINESS_INCOMPLETE: '\uB4F1\uB85D \uC900\uBE44 \uD56D\uBAA9 \uBBF8\uC644\uB8CC', // readiness incomplete
  IMAGE_WARNING: '\uC774\uBBF8\uC9C0 \uACBD\uACE0 \uD655\uC778 \uD544\uC694', // image warning
  CATEGORY_MISMATCH: '\uCE74\uD14C\uACE0\uB9AC \uBD88\uC77C\uCE58', // category mismatch
  NOT_REVIEWED: '\uBC1C\uD589 \uC804 \uAC80\uC218 \uC548 \uD568', // not reviewed
  REVIEW_STALE: '\uAC80\uC218 \uD6C4 \uB0B4\uC6A9\uC774 \uBC14\uB01C', // changed after review
};

// NAVER-PARTIAL-SYNC (2026-08-11, docs/design/NAVER_PARTIAL_SYNC_2026-08-11.md §3-A)
// — human-readable labels for the fields that feed buildNaverProductPayload
// (src/lib/naver/product-builder.ts). Keys match NaverRelevantFields below —
// this IS the whitelist: only these keys are compared for the dirty-field
// detector, so unrelated internal fields (supplierPrice, taxType — which maps
// to a DIFFERENT DB column than the payload reads, returnCareEnabled, ...)
// never get mis-flagged as "네이버 반영 대상".
const NAVER_FIELD_LABELS: Record<string, string> = {
  name: '상품명',
  category: '카테고리',
  salePrice: '판매가',
  mainImage: '대표이미지',
  additionalImages: '추가이미지',
  detailImages: '상세페이지 이미지',
  detailImageUrl: '상세 이미지',
  description: '상세설명',
  hookPhrase: 'SEO 훅문구',
  tags: '셀러 태그',
  keywords: '키워드',
  originCode: '원산지',
  brand: '브랜드',
  asPhone: 'AS 전화번호',
  asGuide: 'AS 안내',
  sellerCode: '판매자 상품코드',
  shippingTemplateId: '배송 템플릿',
  unitPrice: '단위가격',
};

/** Diff two Naver-relevant field snapshots -> changed field keys (§3-A). Pure. */
function computeNaverDirtyFields(
  baseline: Record<string, unknown> | null,
  current: Record<string, unknown>,
): string[] {
  if (!baseline) return [];
  return Object.keys(current).filter(
    (k) => JSON.stringify(baseline[k]) !== JSON.stringify(current[k]),
  );
}

interface Platform { id: string; name: string; code: string; }
interface Supplier {
  id: string; name: string; code: string; abbr?: string | null;
  platformCode?: string; platformId?: string; defaultMargin?: number;
}
interface ShippingTemplate {
  id: string; name: string; naverTemplateNo: string | null;
  shippingFee: number; freeThreshold: number | null;
  returnFee: number; exchangeFee: number; courierCode: string;
}
interface OptionRow { id: string; value: string; price: string; stock: string; status?: 'ON' | 'OUT' | 'OFF'; }
// A (#74): combination axes that are saved (Naver register payload: optionName1/2).
const MULTI_AXIS_MAX = 2;

const inp = 'w-full border border-[var(--gd-ink)] rounded-none px-4 py-2.5 text-sm text-[var(--gd-ink)] placeholder-[var(--gd-ink-62)] focus:outline focus:outline-2 focus:outline-[var(--gd-red)] bg-white transition';
const sel = inp + ' appearance-none cursor-pointer';

function Field({ label, required, hint, children }: {
  label: string; required?: boolean; hint?: string; children: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center gap-1 mb-1.5">
        <label className="text-sm font-semibold" style={{ color: 'var(--gd-ink)' }}>{label}</label>
        {required && <span className="text-xs" style={{ color: 'var(--gd-red)' }}>*</span>}
      </div>
      {children}
      {hint && <p className="mt-1 text-xs" style={{ color: 'var(--gd-ink-62)' }}>{hint}</p>}
    </div>
  );
}

// USection — P1-a refine canonical card (③ 통일형, design brief rev4 §P1-a).
// ONE calm SaaS shell for every section block across the 4 tabs:
//   header = [small neutral Lucide icon] + [title, font-semibold]
//   - NO number badge, NO forced accordion (body always visible by default).
//   - optional subtle right-aligned meta (count / StatusBadge / chip).
//   border = --border-neutral (#E4DFD4) 1px; white card; tabular-nums on meta.
//   brand pink (#E62310) is reserved for ACTIVE / PRIMARY CTA / required-* —
//   NEVER card chrome or headers.
// Replaces the legacy RSection (numbered-pink) + DSection (icon-accordion);
// both now delegate here. Skin/structure only — children, handlers, validation
// and bindings are untouched (#132).
function USection({ icon, title, meta, children }: {
  icon?: React.ReactNode; title: string; meta?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <section className="gd-seed-sec">
      <div className="gd-seed-sec__h">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          {icon && <span style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>{icon}</span>}
          <h2>{title}</h2>
        </div>
        {meta && <div style={{ flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{meta}</div>}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

// Mac window: the only rounded box on this screen.
function SeedWin({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="gd-win gd-seed-win">
      <div className="gd-win__bar">
        <span className="gd-win__lights" aria-hidden="true"><i /><i /><i /></span>
        <span className="gd-win__title">{title}</span>
      </div>
      {children}
    </div>
  );
}

// RSection — legacy alias, now renders the unified USection shell (P1-a refine).
// The 1/2/3 pink number badge is dropped; an optional `badge` becomes a subtle
// neutral meta chip. Call sites pass an `icon` for the header.
function RSection({ icon, title, badge, children }: {
  icon?: React.ReactNode; title: string; badge?: string; number?: number; children: React.ReactNode;
}) {
  return (
    <USection
      icon={icon}
      title={title}
      meta={badge ? (
        <span className="gd-tag">{badge}</span>
      ) : undefined}
    >
      {children}
    </USection>
  );
}

// DSection — legacy alias, now renders the unified USection shell (P1-a refine).
// The accordion/summary is dropped (body always visible); icon + title kept.
// `summary` stays in the signature (ignored) so existing call sites typecheck
// without churn.
function DSection({ icon, title, children }: {
  icon?: React.ReactNode; title: string; summary?: string; children: React.ReactNode;
}) {
  return (
    <USection icon={icon} title={title}>
      {children}
    </USection>
  );
}

// ─── Sprint 6-A UI Phase 3: minq consignment-risk banner ───────────────────
// Senior policy: warn only, never disable submission (seller autonomy).
// Korean strings separated per work principle #35.
const MINQ_BANNER_STRINGS = {
  yellow: {
    title: '위탁판매 주의 — 최소발주 수량 확인',
    body: (n: number) =>
      `공급사가 최소 ${n}개 묶음으로만 판매합니다. ` +
      `주문 1건당 ${n}개를 직접 발주해야 하므로, ` +
      `묶음 상품으로 등록하거나 사전 재고 보유를 권장합니다.`,
  },
  red: {
    title: '고위험 — 위탁판매 부적합 상품',
    body: (n: number) =>
      `최소발주 ${n}개 이상 상품입니다. ` +
      `1건 주문 시 즉시 재고 소진 + 손실 위험이 큽니다. ` +
      `묶음 상품 전용으로 등록하거나 ${n}개 이상 사전 재고를 확보하세요.`,
  },
};

function MinQuantityWarningBanner({ minQuantity }: { minQuantity: number }) {
  const isRed = minQuantity >= 5;
  const palette = isRed
    ? { bg: '#fef2f2', border: '#fecaca', titleColor: '#991b1b', bodyColor: '#7f1d1d', stripe: '#dc2626' }
    : { bg: '#fefce8', border: '#fde68a', titleColor: '#a16207', bodyColor: '#854d0e', stripe: '#eab308' };
  const Icon = isRed ? ShieldAlert : AlertTriangle;
  const strings = isRed ? MINQ_BANNER_STRINGS.red : MINQ_BANNER_STRINGS.yellow;
  return (
    <div
      role="alert"
      style={{
        marginBottom: 16,
        padding: '12px 14px',
        background: palette.bg,
        border: `1px solid ${palette.border}`,
        borderLeft: `4px solid ${palette.stripe}`,
        borderRadius: 0,
        display: 'flex',
        alignItems: 'flex-start',
        gap: 10,
      }}
    >
      <Icon size={20} style={{ color: palette.stripe, flexShrink: 0, marginTop: 1 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: 13, fontWeight: 800, color: palette.titleColor, lineHeight: 1.3 }}>
          {strings.title}
        </p>
        <p style={{ margin: '4px 0 0', fontSize: 12, color: palette.bodyColor, lineHeight: 1.55 }}>
          {strings.body(minQuantity)}
        </p>
      </div>
    </div>
  );
}

// Sprint 7-M2 Phase 3-C-2 / 3-C-3 — Mounts the same Studio cards used in
// /studio inside PLANT's 7th tab. Defined at module level so the hook isn't
// re-created on every PLANT render. Receives the saved DB id (gates the
// whole tab), the optional Naver product id (gates publish-assets), and
// an `autorun` flag — when true, the sequence (diagnose → thumb → save
// → publish) fires once on mount per productId. Sequence status is shown
// inline above the cards so users see autorun progress in real time.
function PlantVisualInner({
  productId, naverProductId, autorun,
}: {
  productId: string;
  naverProductId: string | null;
  autorun: boolean;
}) {
  const actions = useStudioActions(productId);
  const hasNaverId = !!naverProductId;
  const canPublish = actions.hasSavedAsset && hasNaverId && !actions.publishBusy;
  // Track which productId already triggered autorun so prop/state changes
  // don't re-fire the sequence (idempotent per productId).
  const autorunRanRef = useRef<string | null>(null);
  useEffect(() => {
    if (!autorun || !productId) return;
    if (autorunRanRef.current === productId) return;
    autorunRanRef.current = productId;
    void actions.runFullSequence({ hasNaverId });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autorun, productId, hasNaverId]);

  return (
    <div className="space-y-3">
      {(actions.sequenceBusy || actions.sequenceStages.length > 0 || actions.sequenceError) && (
        <SequenceStatusBanner
          busy={actions.sequenceBusy}
          stages={actions.sequenceStages}
          error={actions.sequenceError}
        />
      )}
      <DiagnosisCard
        diagnosis={actions.diagnosis}
        busy={actions.diagBusy}
        error={actions.diagError}
        onRun={actions.runDiagnose}
      />
      <ThumbnailCard
        thumbnails={actions.thumbnails}
        busy={actions.thumbBusy}
        error={actions.thumbError}
        onRun={actions.runThumbnail}
        mainVariant={actions.mainVariant}
        onSelectMain={actions.setMainVariant}
        manualCutoutUrl={actions.manualCutoutUrl}
        onManualCutoutChange={actions.setManualCutoutUrl}
        manualBackdropUrl={actions.manualBackdropUrl}
        onManualBackdropChange={actions.setManualBackdropUrl}
      />
      <DetailPageCard
        detail={actions.detail}
        busy={actions.detailBusy}
        error={actions.detailError}
        onRun={actions.runDetail}
        overrideSkeletonId={actions.overrideSkeletonId}
        onOverrideChange={actions.setOverrideSkeletonId}
      />
      <ActionsCard
        canSave={actions.canSave}
        saveBusy={actions.saveBusy}
        save={actions.save}
        saveError={actions.saveError}
        onSave={actions.runSave}
        canPublish={canPublish}
        publishBusy={actions.publishBusy}
        publish={actions.publish}
        publishError={actions.publishError}
        onPublish={actions.runPublish}
        hasSavedAsset={actions.hasSavedAsset}
        hasNaverId={hasNaverId}
      />
    </div>
  );
}

// Phase 3-C-3 — banner shown above the 4 cards when an autorun sequence
// is active, has stages completed, or surfaced an error.
function SequenceStatusBanner({
  busy, stages, error,
}: {
  busy: boolean;
  stages: string[];
  error: string | null;
}) {
  const stageLabel: Record<string, string> = {
    diagnose: studioStrings.plantTab.autorunStageDiagnose,
    thumbnail: studioStrings.plantTab.autorunStageThumbnail,
    detail: studioStrings.plantTab.autorunStageDetail,
    save: studioStrings.plantTab.autorunStageSave,
    publish: studioStrings.plantTab.autorunStagePublish,
  };
  const tone = error
    ? { bg: 'var(--gd-blush)', border: 'var(--gd-red)', text: 'var(--gd-red)' }
    : busy
      ? { bg: 'var(--gd-win-stripe)', border: 'var(--gd-ink)', text: 'var(--gd-ink)' }
      : { bg: 'var(--gd-win-stripe)', border: 'var(--gd-ink)', text: 'var(--gd-ink)' };
  return (
    <div style={{
      padding: '10px 14px',
      background: tone.bg,
      border: `1px solid ${tone.border}`,
      borderRadius: 0,
      fontSize: 12,
      color: tone.text,
      display: 'flex',
      alignItems: 'center',
      gap: 10,
      flexWrap: 'wrap',
    }}>
      <span style={{ fontWeight: 800 }}>
        {error
          ? `${studioStrings.plantTab.autorunFailed} ${error}`
          : busy
            ? studioStrings.plantTab.autorunRunning
            : studioStrings.plantTab.autorunDone}
      </span>
      {stages.map((s) => (
        <span key={s} style={{
          background: '#FFFFFF', border: `1px solid ${tone.border}`,
          padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700,
        }}>
          {stageLabel[s] ?? s} ✓
        </span>
      ))}
    </div>
  );
}


function NewProductPageInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const sellerGrade = useSellerGrade();
  // C-PLANT-UX — draft-save (임시저장) state. DRAFT upsert keeps the seller on
  // the page (no visual-automation / studio jump), so partial data is fine.
  const [draftBusy, setDraftBusy]       = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  // SEED-SAVE C-1 — single save model: silent autosave + a status chip, plus an
  // explicit "발행 준비완료 검사" that validates and promotes DRAFT→READY. saveState
  // drives the chip; readinessStatus tracks the DRAFT/READY promotion. savingRef
  // serializes saves so a burst of autosaves can never create duplicate products.
  const [saveState, setSaveState]       = useState<'idle'|'saving'|'saved'|'error'>('idle');
  const [readinessStatus, setReadinessStatus] = useState<'DRAFT'|'READY'>('DRAFT');
  const savingRef            = useRef(false);
  const lastSavedSnapshotRef = useRef('');
  // SEED-SAVE C-3 — originating 꿀통 crawl_log, carried from the prefill so the
  // first (create) save can atomically link it (꿀통 → 창고 lifecycle, #82).
  const crawlLogIdRef        = useRef('');
  const crawlSourceUrlRef    = useRef('');
  const [catTab, setCatTab]             = useState<'search'|'drill'>('drill');
  // C-11: 2-Panel Split tab navigation state
  // C-PLANT-4TAB — default tab is SEO (검색최적화), the new front-of-funnel.
  // 'option' kept in the union (harmless) since the standalone option tab was
  // folded into 기본 정보; any stray 'option' value just renders nothing.
  const [activeTab, setActiveTab] = useState<'basic'|'option'|'image'|'shipping'|'seo'>('seo');
  const [catQuery, setCatQuery]         = useState('');
  const [catResults, setCatResults]     = useState<CategorySearchResult[]>([]);
  const [catOpen, setCatOpen]           = useState(false);
  const [catActiveIdx, setCatActiveIdx] = useState(0);
  const catInputRef = useRef<HTMLInputElement>(null);
  const deferredCatQuery = useDeferredValue(catQuery);

  const [d1, setD1] = useState('');
  const [d2, setD2] = useState('');
  const [d3, setD3] = useState('');
  const [d4, setD4] = useState('');
  const [productName, setProductName] = useState('');
  const [sellerCode, setSellerCode]         = useState('');
  const [supplierProductCode, setSupplierProductCode] = useState('');
  const [price, setPrice]                   = useState('');
  const [supplierPrice, setSupplierPrice]   = useState('');
  const [stock, setStock]                   = useState('100');
  const [taxType, setTaxType]               = useState(KKOTIUM_DEFAULTS.taxType);
  // 2026-09-03 (Desktop 교차검증 잔존 1건 수정): KKOTIUM_DEFAULTS.originCode
  // ('0200037' 중국)로 초기화하면 사람이 원산지 필드를 건드리지 않아도 폼이
  // 매번 "중국"을 들고 제출된다 — brand/taxType/courierCode 등 매장 전체가
  // 실제로 동일한 값과 달리, 원산지는 상품마다 실제 사실이 다르므로 매장
  // 공통 기본값 자체가 성립하지 않는다(추측=법적 위험, #82/#242). 빈 값으로
  // 시작해 원산지 콤보박스에서 사람이 직접 고르게 강제한다 — "배송 정책" 탭
  // 완료 체크(!!originCode)도 이제 실제 선택 여부를 정직하게 반영한다.
  const [originCode, setOriginCode]         = useState('');
  const [originQuery, setOriginQuery]       = useState('');
  const [originOpen, setOriginOpen]         = useState(false);
  const [originActiveIdx, setOriginActiveIdx] = useState(0);
  const [importerName, setImporterName]     = useState('');
  // §4-A 단위가격 unitCapacity — 2026-04-29 대상 카테고리 필수
  const [unitPriceYn, setUnitPriceYn]                   = useState<boolean>(false);
  const [unitTotalCapacity, setUnitTotalCapacity]       = useState<string>('');
  const [unitCapacity, setUnitCapacity]                 = useState<string>('');
  const [unitIndicationUnit, setUnitIndicationUnit]     = useState<string>('');
  const originInputRef = useRef<HTMLInputElement>(null);
  const originListRef  = useRef<HTMLDivElement>(null);
  const [brand, setBrand]                   = useState(KKOTIUM_DEFAULTS.brand);
  const [platforms, setPlatforms]           = useState<Platform[]>([]);
  const [suppliers, setSuppliers]           = useState<Supplier[]>([]);
  const [selectedPlatformId, setSelectedPlatformId] = useState('');
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [supplierQuery, setSupplierQuery]   = useState('');
  const [supplierOpen, setSupplierOpen]     = useState(false);
  const [supplierActiveIdx, setSupplierActiveIdx] = useState(0);
  const supplierInputRef = useRef<HTMLInputElement>(null);
  const deferredSupplierQuery = useDeferredValue(supplierQuery);
  const [optionType, setOptionType]   = useState<'NONE'|'COMBINATION'|'SINGLE'|'DIRECT'>('NONE');
  const [optionNames, setOptionNames] = useState<string[]>(['']);
  const [optionValueInputs, setOptionValueInputs] = useState<string[]>(['']);
  const [directOptionNames, setDirectOptionNames] = useState<string[]>(['']);
  const [optionRows, setOptionRows]   = useState<OptionRow[]>([{ id: uuidv4(), value: '', price: '0', stock: '100' }]);
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([]);
  const [bulkEditModalOpen, setBulkEditModalOpen] = useState(false);
  const [mainImage, setMainImage]     = useState('');
  const [additionalImages, setAdditionalImages] = useState('');
  const [detailImageUrl, setDetailImageUrl] = useState('');
  // IMAGE-SPLIT (#163) — operator-uploaded 상세페이지(상품상세정보) images, the 3rd
  // independent upload zone (Excel 일괄등록 "상품상세정보 이미지" column). Stored as
  // a comma-joined URL string (same convention as additionalImages); persisted to
  // the Product.detail_images jsonb column, distinct from the search-gallery
  // thumbnails (mainImage/images) and the single composed detail (detail_image_url).
  const [detailImages, setDetailImages] = useState('');
  // Parsed lists of image URLs (comma-joined string -> array) for save payloads.
  const detailImagesArr = useMemo(
    () => detailImages.split(',').map(s => s.trim()).filter(Boolean),
    [detailImages],
  );
  const additionalImagesArr = useMemo(
    () => additionalImages.split(',').map(s => s.trim()).filter(Boolean),
    [additionalImages],
  );
  // GEMINI-OCR (docs/design/GEMINI_OCR_INTERVENTION_2026-09-03.md) — "이미지에서
  // 정보 읽기" 후보 추출 결과. 항상 후보일 뿐 자동확정 없음(#353) — 사람이
  // 아래 "적용" 버튼을 눌러야 aiKeywords/originCode에 반영된다.
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrError, setOcrError] = useState('');
  const [ocrResult, setOcrResult] = useState<{
    material?: string; size?: string; capacity?: string; origin?: string;
    texture?: string; certification?: string;
    features: string[]; keywords: string[];
  } | null>(null);
  // OCR_SCAN_SIGNAL_2026-09-16 (v.02 요청: "이미지 스캔 진단 신호등") —
  // 신규 판정엔진 없음, 순수 파생값(#295). ocrResult에 실제로 채워진
  // 필드 개수를 세어 등급을 매긴다 — 점수를 지어내지 않고 사실(채워진
  // 필드 수)만 근거로 사용(#357 환각방지).
  const ocrScanSignal = useMemo(() => {
    if (!ocrResult) return null;
    const filledCount =
      (ocrResult.material ? 1 : 0) + (ocrResult.size ? 1 : 0) +
      (ocrResult.capacity ? 1 : 0) + (ocrResult.origin ? 1 : 0) +
      // #46 근본수정 — texture/certification도 다른 필드와 동일하게 카운트에
      // 반영(전 상품 공통, 새 판정기준 아님 — 기존 filledCount 로직 그대로 확장).
      (ocrResult.texture ? 1 : 0) + (ocrResult.certification ? 1 : 0) +
      (ocrResult.features.length > 0 ? 1 : 0) + (ocrResult.keywords.length > 0 ? 1 : 0);
    if (filledCount >= 3) return { level: 'good' as const, label: '스캔 완료', detail: `${filledCount}개 항목을 찾았어요` };
    if (filledCount >= 1) return { level: 'partial' as const, label: '부분 인식', detail: `${filledCount}개 항목만 찾았어요 — 나머지는 직접 입력해주세요` };
    return { level: 'empty' as const, label: '인식 실패', detail: '이미지에서 정보를 찾지 못했어요 — 직접 입력해주세요' };
  }, [ocrResult]);
  const [seoHook, setSeoHook]         = useState('');
  // HOOK_PHRASE_GUARD_2026-09-22 (SOURCE_DOCS_INDEX "상품명진단엔진+SEO훅문구
  // 리서치" 대조 발견 — 이 필드는 정확히 네이버 이벤트필드(혜택형) 용도인데,
  // 상품명(product-name-diagnosis.ts)과 달리 "구체적 수치 혜택만 통과, 추상
  // 홍보문구는 거부" 검증이 없었음. 순수함수 재사용, 타이핑마다 즉시 계산.
  const hookLint = useMemo(() => lintHookPhrase(seoHook), [seoHook]);
  // COPY-AUTO-1: true while seoHook holds the auto-generated template draft
  // (cleared once the user edits it or applies an AI hook).
  const [seoHookIsDraft, setSeoHookIsDraft] = useState(false);
  // COPY-AUTO-1: latches true the moment the operator types into / clears the
  // SEO 훅문구 field by hand. While false, the auto-draft keeps re-syncing to
  // the best template line as product data arrives (self-healing, no permanent
  // lock); once true, the field is the operator's and we never touch it again.
  const hookTouchedRef = useRef(false);
  // COPY-AUTO-2: fires the free Zero-Touch AI copy at most once per page open.
  const aiAutoFiredRef = useRef(false);
  const aiAutoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // COPY-AUTO-2.1 (#159): close the re-open cache race. In edit mode (?edit=),
  // seoHook is loaded ASYNCHRONOUSLY, so the auto-fire gate must NOT evaluate the
  // pre-load "hook empty" state. editLoadDone gates arming until the load settles;
  // cachedHookLoadedRef latches when the loaded product already carries a hook so
  // we never fire (and never overwrite the cached/saved hook).
  const [editLoadDone, setEditLoadDone] = useState(false);
  const cachedHookLoadedRef = useRef(false);
  // COPY-AUTO-2.2 (#161): live mirrors of the hook state so the DEBOUNCED auto-fire
  // callback re-checks the CURRENT value at fire time. The closure captured stale
  // (pre-load) values in prod, so the cache-skip silently missed and the AI
  // regenerated over a loaded hook. Refs are written on every render (latest-value
  // pattern) and read only inside the timer — never during render.
  const seoHookRef = useRef(seoHook);
  const seoHookIsDraftRef = useRef(seoHookIsDraft);
  seoHookRef.current = seoHook;
  seoHookIsDraftRef.current = seoHookIsDraft;
  const [description, setDescription] = useState('');
  // D1: golden keywords from AI SEO workflow — stored in DB via keywords JSON column
  const [aiKeywords, setAiKeywords]   = useState<string[]>([]);
  // AI_KEYWORD_TRUST_VERIFY_2026-09-21 (#41 근본수정) — aiKeywords(NaverSEOWorkflow가
  // Groq/Gemini에게 "high search volume, low competition 키워드"를 프롬프트로
  // 추정 생성시킨 결과, /api/ai/seo-workflow)는 실제 네이버 검색량 데이터
  // 없이 화면에 그대로 노출되고 있었다 — 원칙#357("데이터 근거 없이
  // 표시하면 환각") 위반 소지. 새 판정로직을 만드는 대신 이미 있는 태그
  // 신호등 인프라(/api/tags/verify, #37에서 실측검증된 verified/weak/
  // missing 3단계 + monthlyVolume)를 그대로 재사용해(#62/#295 단일권위)
  // aiKeywords가 바뀔 때마다 자동 교차검증 — LLM이 추정한 키워드가 실제
  // 네이버 검색량과 일치하는지 신호등으로 보여준다.
  const [aiKeywordTrust, setAiKeywordTrust] = useState<Map<string, { status: string; monthlyVolume: number }>>(new Map());
  const [aiKeywordTrustBusy, setAiKeywordTrustBusy] = useState(false);
  useEffect(() => {
    if (aiKeywords.length === 0) { setAiKeywordTrust(new Map()); return; }
    let cancelled = false;
    (async () => {
      setAiKeywordTrustBusy(true);
      try {
        const res = await fetch('/api/tags/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tags: aiKeywords }),
        });
        const j = await res.json();
        if (!cancelled && j.success && Array.isArray(j.tags)) {
          const next = new Map<string, { status: string; monthlyVolume: number }>();
          for (const t of j.tags) next.set(t.tag, { status: t.status, monthlyVolume: t.monthlyVolume });
          setAiKeywordTrust(next);
        }
      } catch {
        // silent — trust badges are supplementary, never block the keyword display
      } finally {
        if (!cancelled) setAiKeywordTrustBusy(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiKeywords.join(',')]);
  // D1: SEO tags — Naver actual limit 10 tags
  const [seoTags, setSeoTags] = useState<string[]>([]);
  // Tag inline input state
  const [tagInputVal, setTagInputVal] = useState('');
  // TAG_INLINE_AUTOCOMPLETE_2026-09-16 (원본메모 최초요청: "태그 입력 중
  // 실시간으로 사용가능여부/검색량 확인 + 콤마로 여러개 한번에 입력") —
  // 기존 /api/naver/keyword-stats(검색량+경쟁도, 최대 5개, 12h캐시)를
  // 그대로 재사용(#62 단일권위, 신규 판정엔진 발명 안 함).
  // TAG_INLINE_AUTOCOMPLETE_2026-09-16 (원본메모 최초요청: "태그 입력 중
  // 실시간으로 사용가능여부·검색량 확인 + 콤마로 여러개 한번에 입력") —
  // 이미 완성된 태그사전 검증 인프라(/api/tags/verify, verified/weak/
  // missing 신호등 + monthlyVolume까지 반환)를 재사용한다(#62 단일권위,
  // 신규 판정엔진 발명 안 함 — TagVerificationPanel이 이미 이 API를
  // "수동 버튼 클릭" 방식으로 쓰고 있었는데, 입력 중 자동 debounce
  // 조회로 확장).
  const [tagLivePreview, setTagLivePreview] = useState<{ tag: string; status: string; monthlyVolume: number; hint: string } | null>(null);
  const [tagStatsBusy, setTagStatsBusy] = useState(false);
  useEffect(() => {
    const q = tagInputVal.trim().replace(/^#/, '').replace(/,\s*$/, '');
    if (!q || q.length < 2 || seoTags.includes(q)) { setTagLivePreview(null); return; }
    const timer = setTimeout(async () => {
      setTagStatsBusy(true);
      try {
        const res = await fetch('/api/tags/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tags: [q] }),
        });
        const j = await res.json();
        if (j.success && Array.isArray(j.tags) && j.tags[0]) {
          setTagLivePreview(j.tags[0]);
        }
      } catch {
        // silent — live preview is a nice-to-have, never block tag entry
      } finally {
        setTagStatsBusy(false);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [tagInputVal, seoTags]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [shippingTemplates, setShippingTemplates]   = useState<ShippingTemplate[]>([]);
  const selectedTemplate = shippingTemplates.find(t => t.id === selectedTemplateId) || null;
  const [shippingModalOpen, setShippingModalOpen] = useState(false);
  const [selectedShippingTemplate, setSelectedShippingTemplate] = useState<ShippingTemplateItem | null>(null);
  // SFS-1 (2026-12-13, Desktop A): a new product starts as 유료 3,000 (buyer pays) —
  // the store policy all 201 products follow. KKOTIUM_DEFAULTS.shippingFeeType
  // ('조건부 무료') stays as is: it feeds the Excel generator, not this form.
  const [deliveryFeeType, setDeliveryFeeType]       = useState<string>('유료');
  const [basicDeliveryFee, setBasicDeliveryFee]     = useState(String(KKOTIUM_DEFAULTS.shippingFee));
  // SFS-2: the 배송비 유형 is saved to Product.shipping_fee_type (paid/free/
  // conditional) so the stored margin follows what the form shows. 수량별/구간별
  // have no margin meaning and are not sent (the row keeps its value).
  // SHIP-SUP-EDIT (2026-12-14): what the supplier charges us to ship
  // (Product.supplierShippingFee). Sources, strongest first: typed by the
  // operator > crawl (data.crawlShipFee) > linked recipe fee > value already on
  // the row. A row value alone is not evidence (the column defaults to 3000),
  // so the calculator keeps its 'supplier fee unverified' note until a real source fills it.
  const [supplierShipFee, setSupplierShipFee] = useState('');
  const supplierShipSrcRef = useRef<'none' | 'saved' | 'recipe' | 'crawl' | 'manual'>('none');
  const [supplierShipSrc, setSupplierShipSrc] = useState<'none' | 'saved' | 'recipe' | 'crawl' | 'manual'>('none');
  const SUP_RANK = { none: 0, saved: 1, recipe: 2, crawl: 3, manual: 4 } as const;
  const fillSupplierShipFee = (src: 'saved' | 'recipe' | 'crawl' | 'manual', v: unknown) => {
    const n = Number(v);
    if (v === null || v === undefined || v === '' || !Number.isFinite(n) || n < 0) return;
    if (SUP_RANK[src] < SUP_RANK[supplierShipSrcRef.current]) return;
    supplierShipSrcRef.current = src;
    setSupplierShipSrc(src);
    setSupplierShipFee(String(Math.round(n)));
  };
  const supplierShipFeeKnown = supplierShipSrc === 'manual' || supplierShipSrc === 'crawl' || supplierShipSrc === 'recipe';
  const shippingFeeTypeField = (): { shipping_fee_type?: string; freeShippingThreshold?: number | null; supplierShippingFee?: number } => {
    const sup = supplierShipFee !== '' && Number.isFinite(Number(supplierShipFee)) ? { supplierShippingFee: Math.round(Number(supplierShipFee)) } : {};
    const t = normalizeShippingFeeType(deliveryFeeType);
    if (!t) return sup;
    // PAR-2: the threshold goes with the type (null when not conditional).
    return { shipping_fee_type: t, freeShippingThreshold: t === 'conditional' ? (Number(conditionalFreeAmount) || null) : null, ...sup };
  };
  const [conditionalFreeAmount, setConditionalFreeAmount] = useState(String(KKOTIUM_DEFAULTS.freeShippingMin));
  const [returnFee, setReturnFee]     = useState(String(KKOTIUM_DEFAULTS.returnShippingFee));
  const [exchangeFee, setExchangeFee] = useState(String(KKOTIUM_DEFAULTS.exchangeShippingFee));
  const [courierCode, setCourierCode] = useState(KKOTIUM_DEFAULTS.courierCode);
  // SHIPPING_FEE_KIND_2026-12-09 — the ONE place a shipping template is put onto
  // the form. Previously five copy-pasted blocks each re-implemented this with
  // their own fee-type code table (modal 2=conditional/3=free vs elsewhere 3/4),
  // so the same template showed a different fee kind depending on how it was
  // picked, and an edit-reopen never re-applied it at all.
  const applyShippingTemplate = (t: any) => {
    if (!t?.id) return;
    const feeFields = {
      shippingType: t.shippingType ?? t.shippingFeeType,
      shippingFee: t.shippingFee,
      freeThreshold: t.freeThreshold,
    };
    const kind = deriveShippingFeeKind(feeFields);
    setSelectedShippingTemplate({
      id: t.id,
      name: t.name,
      naverTemplateNo: t.naverTemplateNo ?? null,
      memo: t.memo ?? null,
      platformCode: t.platformCode ?? null,
      supplierCode: t.supplierCode ?? null,
      active: t.active ?? true,
      shippingFee: Number(t.shippingFee ?? 0),
      shippingFeeType: String(feeFields.shippingType ?? ''),
      freeThreshold: t.freeThreshold ?? null,
      returnFee: Number(t.returnFee ?? 0),
      exchangeFee: Number(t.exchangeFee ?? 0),
      courierCode: t.courierCode ?? 'CJGLS',
    });
    setSelectedTemplateId(t.id);
    setBasicDeliveryFee(String(t.shippingFee ?? 0));
    // SHIP-SUP-EDIT: a paid/conditional recipe's fee is the supplier's charge.
    if (Number(t.shippingFee) > 0) fillSupplierShipFee('recipe', t.shippingFee);
    setReturnFee(String(t.returnFee ?? 0));
    setExchangeFee(String(t.exchangeFee ?? 0));
    setCourierCode(t.courierCode ?? 'CJGLS');
    setDeliveryFeeType(SHIPPING_FEE_KIND_LABEL[kind]);
    if (kind === 'CONDITIONAL_FREE' && t.freeThreshold) setConditionalFreeAmount(String(t.freeThreshold));
  };
  const [asPhone, setAsPhone]         = useState(KKOTIUM_DEFAULTS.asPhone);
  const [asGuide, setAsGuide]         = useState(KKOTIUM_DEFAULTS.asGuide);
  const [noticeTemplateCode, setNoticeTemplateCode] = useState('');
  const [asTemplateCode, setAsTemplateCode]         = useState('');
  // #57 근본수정 — 안전확인/KC/KS 신고번호. API(products/new, products/[id])와
  // product-builder.ts(#53 정보고시 qualityAssuranceStandard 병합)는 이미
  // naver_certification을 받을 준비가 돼 있었는데 씨앗심기 화면에 입력
  // UI가 없어 항상 비어있었음(코드실측 확인, 2026-09-22). 실증: 이 스토어
  // 실제 상품 36개 중 6개가 가습기류(전기용품 및 생활용품 안전관리법
  // 안전확인대상 가능성 있는 품목)인데 전부 naver_certification 비어있음.
  const [naverCertification, setNaverCertification] = useState('');
  const [discountValue, setDiscountValue] = useState('');
  const [discountUnit, setDiscountUnit]   = useState('%');
  const [textReviewPoint, setTextReviewPoint]   = useState('100');
  const [photoReviewPoint, setPhotoReviewPoint] = useState('500');
  const [installmentMonths, setInstallmentMonths] = useState('0');
  const [reviewVisible, setReviewVisible] = useState('Y');
  // CUSTOMER_BENEFIT_2026-12-09 — one builder for every save path.
  const currentBenefit = (): CustomerBenefit => normalizeCustomerBenefit({
    discountValue, discountUnit, textReviewPoint, photoReviewPoint, installmentMonths, reviewVisible,
  });
  // E-4: Return Care toggle
  const [returnCareEnabled, setReturnCareEnabled] = useState(false);
  // Store settings — free shipping threshold from /settings/store
  const [freeShippingThreshold, setFreeShippingThreshold] = useState(30000);
  // D-1: Store name for product name checker (detects seller name in title)
  const [storeName, setStoreName] = useState<string | undefined>(undefined);
  // C3: SKU duplicate check state
  const [skuStatus, setSkuStatus] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
  const skuCheckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [error, setError]     = useState('');
  const [success, setSuccess]   = useState(false);
  const [naverLoading, setNaverLoading] = useState(false);
  const [naverResult, setNaverResult]   = useState<{ ok: boolean; message: string } | null>(null);
  // Sprint 7-M2 Phase 3-C-2 — track saved product id for the 7th "visual" tab.
  // savedProductId unlocks the visual tab; savedNaverProductId enables publish.
  const [savedProductId, setSavedProductId] = useState<string | null>(null);
  const [savedNaverProductId, setSavedNaverProductId] = useState<string | null>(null);
  // Sprint 7-M2 Phase 3-C-3 — opt-in autorun: when true, registering on Naver
  // immediately switches to the visual tab and runs the full sequence.
  const [autoRunVisual, setAutoRunVisual] = useState(true);

  // NAVER-PARTIAL-SYNC (2026-08-11, docs/design/NAVER_PARTIAL_SYNC_2026-08-11.md
  // §3) — "네이버에도 반영" dirty-field detect + dryRun preview + confirm flow.
  // naverHydrateSnapshotRef holds the Naver-relevant field values at the moment
  // the LINKED product's data was last known to match Naver (either the ?edit=
  // hydrate load, or right after a fresh register) — the diff baseline.
  const naverHydrateSnapshotRef = useRef<Record<string, unknown> | null>(null);
  const [naverSyncModalOpen, setNaverSyncModalOpen] = useState(false);
  const [naverSyncLoading, setNaverSyncLoading] = useState(false);
  const [naverSyncError, setNaverSyncError] = useState('');
  const [naverSyncPreview, setNaverSyncPreview] = useState<any>(null);
  const [naverSyncConfirming, setNaverSyncConfirming] = useState(false);
  const [naverSyncApplied, setNaverSyncApplied] = useState(false);

  // Quick-add / edit modals for platform and supplier
  const PLATFORM_CODES_VALID = ['DMM', 'DMK', 'OWN', 'ETC'] as const;
  // platQuickMode: 'add' | 'edit'
  const [platQuickOpen, setPlatQuickOpen] = useState(false);
  const [platQuickMode, setPlatQuickMode] = useState<'add'|'edit'>('add');
  const [platQuickEditId, setPlatQuickEditId] = useState('');
  const [platQuickSaving, setPlatQuickSaving] = useState(false);
  const [platQuickName, setPlatQuickName] = useState('');
  const [platQuickCode, setPlatQuickCode] = useState('');
  const [platQuickUrl, setPlatQuickUrl] = useState('');
  const [platQuickError, setPlatQuickError] = useState('');

  // supQuickMode: 'add' | 'edit'
  const [supQuickOpen, setSupQuickOpen] = useState(false);
  const [supQuickMode, setSupQuickMode] = useState<'add'|'edit'>('add');
  const [supQuickEditId, setSupQuickEditId] = useState('');
  const [supQuickSaving, setSupQuickSaving] = useState(false);
  const [supQuickName, setSupQuickName] = useState('');
  const [supQuickAbbr, setSupQuickAbbr] = useState('');
  const [supQuickPlatformCode, setSupQuickPlatformCode] = useState('');
  const [supQuickMargin, setSupQuickMargin] = useState('30');
  const [supQuickContact, setSupQuickContact] = useState('');
  const [supQuickError, setSupQuickError] = useState('');

  // Supplier auto-mapping state (from crawler prefill)
  const [crawlMapBanner, setCrawlMapBanner] = useState<{
    type: 'matched' | 'notfound';
    sellerId: string;
    sellerNick?: string;
    supplierName?: string;
    supplierId?: string;
    shipFee?: number;
    canMerge?: boolean;
  } | null>(null);
  // PC-A P1: category prefill autofill status — surface taxonomy mismatch
  // between domeggook ("생활/건강 > 홈인테리어소품 > 방향제/디퓨저") and
  // NAVER_CATEGORIES_FULL ("가구/인테리어 > 인테리어소품 > 아로마/캔들용품 > 아로마방향제/디퓨저").
  // When mismatch detected, fall back to /api/category/suggest by productName.
  const [crawlCatStatus, setCrawlCatStatus] = useState<
    | { kind: 'idle' }
    | { kind: 'matched'; d1: string; d2: string; d3: string; d4?: string }
    | { kind: 'mismatch'; rawD1: string; rawD2: string; rawD3: string }
    | { kind: 'autofilling' }
    | { kind: 'autofilled'; d1: string; d2: string; d3: string }
    // G2 d3-mismatch fix: suggest resolved d1/d2 but no valid d3 (ghost triple
    // blanked server-side) -> auto-fill d1/d2, user picks the subcategory.
    | { kind: 'partial'; d1: string; d2: string }
    | { kind: 'failed'; reason: string }
    // CATEGORY_LOW_CONFIDENCE_2026-09-10 (원본메모 전상품 확장) — same fix as
    // the manual "카테고리 자동 추천" button (products/new/page.tsx L3068~),
    // applied here too: this AUTOMATIC prefill/mismatch-recovery path was the
    // second call site of the same needsConfirmation-ignoring bug, and this
    // one is more dangerous — it fires silently on every crawl-import with no
    // operator click at all. A weak deterministic guess must never look like
    // a confirmed 'autofilled' result to the seller.
    | { kind: 'unconfirmed' }
  >({ kind: 'idle' });
  // True only when the operator chose the category on this screen; automatic
  // fills reset it. Sent with the save so it is remembered as 'manual'.
  const catPickedRef = useRef(false);
  // B6 (트리아지 2군): /api/category/suggest already returns multiple
  // candidates (suggestions[]) but the UI only ever applied suggestions[0].
  // Keep up to 2 validated candidates so the seller can see and pick the
  // 2nd-choice category too — chip selection only, never auto-applied.
  const [categoryCandidates, setCategoryCandidates] = useState<
    Array<{ d1: string; d2: string; d3: string; d4?: string }>
  >([]);
  // PC-B-1 P18: capture crawler's domeggook category code so the suggest API
  // can hit the dome_code cache (suggest endpoint L209-218) for an
  // already-mapped NAVER triple. Cache miss falls through to AI/fallback path.
  const [crawlCatCode, setCrawlCatCode] = useState<string>('');
  // Crawled shipping fee (seller burden). Used to compute the kkotti
  // recommended sale price hint. Defaults to 3000 when not provided by prefill.
  const [crawlShipFee, setCrawlShipFee] = useState<number>(3000);
  // Minimum order quantity from crawler prefill. 1 = no restriction.
  // Values >= 2 trigger a consignment-risk warning banner.
  const [crawlMinQuantity, setCrawlMinQuantity] = useState<number>(1);
  // CRAWL_PREFILL_GAP_HANDOFF_2026-09-10 결함A — crawl-time stock snapshot and
  // Naver commission rate were sent by every crawl entry point but never read
  // here, so the seller had no reference at all for either on the seed screen.
  const [crawlInventory, setCrawlInventory] = useState<number | null>(null);
  const [crawlNaverFeeRate, setCrawlNaverFeeRate] = useState<number | null>(null);
  const [showTemplateCreateModal, setShowTemplateCreateModal] = useState(false);
  const [pendingTemplateData, setPendingTemplateData] = useState<{
    name: string; code: string; shippingType: number;
    shippingFee: number; freeThreshold?: number;
    supplierId?: string;
  } | null>(null);

  // SUPPLIER_CODE_ROMANIZE_FIX_2026-09-15 (#370 — 3번째 소비처, 동일 근본
  // 원인·동일 수정으로 통일). 초성 'ㅇ'을 'NG'(부정확 — 실제로는 종성
  // 표기)로 치환하던 것을, 국립국어원 공식 모음 로마자 대응표로 교체해
  // 그 음절의 실제 중성(모음)을 반영한다("오너클랜"->"ONKR").
  const quickAutoCode = (name: string): string => {
    const CHO_MAP = ['g','kk','n','d','tt','r','m','b','pp','s','ss','','j','jj','ch','k','t','p','h'];
    const JUNG_MAP = ['a','ae','ya','yae','eo','e','yeo','ye','o','wa','wae','oe','yo','u','wo','we','wi','yu','eu','ui','i'];
    // Prefer English chars if present
    const eng = name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (eng.length >= 2) return eng.slice(0, 5);
    // Extract Korean initial consonants (vowel fallback for silent 'ㅇ')
    let r = '';
    for (const ch of name) {
      const cp = ch.charCodeAt(0);
      if (cp >= 0xAC00 && cp <= 0xD7A3) {
        const offset = cp - 0xAC00;
        const choIdx = Math.floor(offset / (21 * 28));
        const jungIdx = Math.floor((offset % (21 * 28)) / 28);
        const cho = CHO_MAP[choIdx] ?? '';
        r += cho ? cho[0] : (JUNG_MAP[jungIdx]?.[0] ?? '');
      }
    }
    const result = r.toUpperCase().slice(0, 5);
    return result.length >= 2 ? result : (eng.slice(0, 5) || 'NEW');
  };

  const reloadPlatformsAndSuppliers = async () => {
    const [pr, sr] = await Promise.all([
      fetch('/api/platforms?includeInactive=false', { cache: 'no-store' }).then(r => r.ok ? r.json() : { platforms: [] }),
      fetch('/api/suppliers', { cache: 'no-store' }).then(r => r.ok ? r.json() : { suppliers: [] }),
    ]);
    if (pr.platforms) setPlatforms(pr.platforms);
    if (sr.suppliers) setSuppliers(sr.suppliers);
  };

  const openPlatformAdd = () => {
    setPlatQuickMode('add');
    setPlatQuickEditId('');
    setPlatQuickName('');
    setPlatQuickCode('');
    setPlatQuickUrl('');
    setPlatQuickError('');
    setPlatQuickOpen(true);
  };

  const openPlatformEdit = (plat: Platform) => {
    setPlatQuickMode('edit');
    setPlatQuickEditId(plat.id);
    setPlatQuickName(plat.name);
    setPlatQuickCode(plat.code);
    setPlatQuickUrl((plat as any).url ?? '');
    setPlatQuickError('');
    setPlatQuickOpen(true);
  };

  const saveQuickPlatform = async () => {
    if (!platQuickName.trim()) { setPlatQuickError('플랫폼 이름을 입력해주세요'); return; }
    if (platQuickMode === 'add' && !platQuickCode.trim()) { setPlatQuickError('코드를 입력해주세요'); return; }
    setPlatQuickSaving(true);
    setPlatQuickError('');
    try {
      const isEdit = platQuickMode === 'edit';
      const res = await fetch(
        isEdit ? `/api/platforms/${platQuickEditId}` : '/api/platforms',
        {
          method: isEdit ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: platQuickName.trim(),
            ...(isEdit ? {} : { code: platQuickCode.trim().toUpperCase() }),
            url: platQuickUrl.trim() || null,
          }),
        }
      );
      const d = await res.json();
      if (d.success) {
        await reloadPlatformsAndSuppliers();
        if (!isEdit) setSelectedPlatformId(d.platform.id);
        setPlatQuickOpen(false);
      } else {
        setPlatQuickError(d.error ?? '저장 실패');
      }
    } finally { setPlatQuickSaving(false); }
  };

  const deleteQuickPlatform = async (id: string, name: string) => {
    if (!confirm(`'${name}' 플랫폼을 삭제할까요? 연결된 공급사가 있으면 비활성화됩니다.`)) return;
    const res = await fetch(`/api/platforms/${id}`, { method: 'DELETE' });
    const d = await res.json();
    if (d.success) {
      if (selectedPlatformId === id) { setSelectedPlatformId(''); commitSupplier(''); }
      await reloadPlatformsAndSuppliers();
    }
  };

  const openSupplierAdd = () => {
    const plat = platforms.find(p => p.id === selectedPlatformId);
    setSupQuickMode('add');
    setSupQuickEditId('');
    setSupQuickName('');
    setSupQuickAbbr('');
    setSupQuickPlatformCode(plat?.code?.toUpperCase() ?? (platforms[0]?.code ?? ''));
    setSupQuickMargin('30');
    setSupQuickContact('');
    setSupQuickError('');
    setSupQuickOpen(true);
  };

  const openSupplierEdit = (sup: Supplier) => {
    setSupQuickMode('edit');
    setSupQuickEditId(sup.id);
    setSupQuickName(sup.name);
    setSupQuickAbbr(sup.abbr ?? '');
    setSupQuickPlatformCode(sup.platformCode ?? '');
    setSupQuickMargin(String(sup.defaultMargin ?? 30));
    setSupQuickContact((sup as any).contact ?? '');
    setSupQuickError('');
    setSupQuickOpen(true);
  };

  const saveQuickSupplier = async () => {
    const name = supQuickName.trim();
    if (!name) { setSupQuickError('공급사 이름을 입력해주세요'); return; }
    const abbr = supQuickAbbr.trim().toUpperCase();
    if (!abbr || abbr.length < 2 || abbr.length > 4) { setSupQuickError('abbr은 2~4자리 대문자'); return; }
    const isEdit = supQuickMode === 'edit';
    const platCode = supQuickPlatformCode;
    const plat = platforms.find(p => p.code.toUpperCase() === platCode.toUpperCase());
    setSupQuickSaving(true);
    setSupQuickError('');
    try {
      const body = isEdit
        ? { name, abbr, defaultMargin: Number(supQuickMargin) || 30, contact: supQuickContact.trim() || null }
        : {
            name,
            code: `${platCode}-${quickAutoCode(name)}`,
            abbr,
            platformCode: platCode,
            platformId: plat?.id || undefined,
            defaultMargin: Number(supQuickMargin) || 30,
            contact: supQuickContact.trim() || null,
          };
      const res = await fetch(
        isEdit ? `/api/suppliers/${supQuickEditId}` : '/api/suppliers',
        { method: isEdit ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      );
      const d = await res.json();
      if (d.success) {
        await reloadPlatformsAndSuppliers();
        if (!isEdit) await commitSupplier(d.supplier.id);
        setSupQuickOpen(false);
      } else {
        setSupQuickError(d.error ?? '저장 실패');
      }
    } finally { setSupQuickSaving(false); }
  };

  const deleteQuickSupplier = async (id: string, name: string) => {
    if (!confirm(`'${name}' 공급사를 삭제할까요? 상품이 연결된 경우 비활성화됩니다.`)) return;
    const res = await fetch(`/api/suppliers/${id}`, { method: 'DELETE' });
    const d = await res.json();
    if (d.success) {
      if (selectedSupplierId === id) await commitSupplier('');
      await reloadPlatformsAndSuppliers();
    }
  };

  const seoResult: SeoResult = useMemo(() => calcSeoScore({
    productName, brand,
    keywords: aiKeywords.join(','),
    mainImage, description,
    categoryId: getCategoryId(d1, d2, d3, d4),
  }), [productName, brand, aiKeywords, mainImage, description, d1, d2, d3, d4]);

  // D-1 superseded by NAME-DIAG-1: real-time name quality now runs in the
  // ProductNameDiagnostics panel (PURE diagnoseProductName, src/lib/seo).

  // Prefill from crawler pipeline (?prefill=base64)
  useEffect(() => {
    const raw = searchParams?.get('prefill');
    if (!raw) return;
    const data = decodePrefill(raw);
    if (!data) {
      console.error('[prefill] decode failed — banner will show but form stays empty');
      return;
    }
    try {
      if (data.productName)    setProductName(data.productName);
      if (data.supplierPrice)  setSupplierPrice(String(data.supplierPrice));
      if (data.salePrice)      setPrice(String(data.salePrice));
      if (data.mainImage)      setMainImage(data.mainImage);
      if (data.additionalImgs) setAdditionalImages(data.additionalImgs);
      if (data.description)    setDescription(data.description);
      if (typeof data.crawlMinQuantity === 'number' && data.crawlMinQuantity >= 1) {
        setCrawlMinQuantity(data.crawlMinQuantity);
      }
      // CRAWL_PREFILL_GAP_HANDOFF_2026-09-10 결함A — crawlProductNo used to be
      // sent by every crawl entry point and silently dropped here. Wiring it to
      // supplierProductCode (→ supplier_product_code on save) turns on inventory
      // tracking immediately instead of requiring a manual "상품 코드 연결" later.
      if (data.crawlProductNo != null && String(data.crawlProductNo).trim()) {
        setSupplierProductCode(String(data.crawlProductNo).trim());
      }
      if (typeof data.crawlInventory === 'number') {
        setCrawlInventory(data.crawlInventory);
        // EFFECTIVE_STOCK_2026-09-21 (#51) — prefill this crawl-time quantity
        // into the visible "재고수량" field too, not just the read-only
        // "참고" badge, so the number the operator actually sees on first
        // load already matches the real supplier stock for a no-option item.
        // Harmless for option products — resolveEffectiveStock at save/export
        // time ignores this field once options exist (option sum wins).
        setStock(String(data.crawlInventory));
      }
      if (typeof data.crawlNaverFeeRate === 'number') setCrawlNaverFeeRate(data.crawlNaverFeeRate);
      // SEED-SAVE C-3: stash the crawl_log link keys so the create save links the
      // 꿀통 item to the new 창고 Product (crawlLogId preferred; URL as fallback).
      if (typeof data.crawlLogId === 'string') crawlLogIdRef.current = data.crawlLogId;
      if (typeof data.crawlSourceUrl === 'string') crawlSourceUrlRef.current = data.crawlSourceUrl;
      // Inject crawlSourceUrl into URL so handleGenerate can mark sourcing log REGISTERED
      if (data.crawlSourceUrl && typeof window !== 'undefined') {
        const currentUrl = new URL(window.location.href);
        currentUrl.searchParams.set('crawlUrl', encodeURIComponent(data.crawlSourceUrl));
        window.history.replaceState(null, '', currentUrl.toString());
      }
      // PC-B-1 P18: capture the domeggook category code path so the suggest
      // API can hit the dome_code cache for an already-mapped NAVER triple.
      if (typeof data.crawlCategoryCode === 'string' && data.crawlCategoryCode.trim()) {
        setCrawlCatCode(data.crawlCategoryCode.trim());
      }
      // Capture the crawled shipping fee for the kkotti recommended-price hint.
      if (typeof data.crawlShipFee === 'number' && data.crawlShipFee >= 0) {
        setCrawlShipFee(data.crawlShipFee);
      }

      // Auto-fill category from crawler suggestion.
      // PC-A P1: domeggook and Naver use different taxonomies. Validate before
      // committing to state; if mismatch, request /api/category/suggest below.
      if (data.catD1 && data.catD2 && data.catD3) {
        const probeCode = getCategoryId(data.catD1, data.catD2, data.catD3, data.catD4 ?? '');
        if (probeCode) {
          setD1(data.catD1); setD2(data.catD2); setD3(data.catD3);
          if (data.catD4) setD4(data.catD4);
          catPickedRef.current = data.catConfirmed === true;
          setCatTab('drill');
          setCrawlCatStatus({
            kind: 'matched',
            d1: data.catD1, d2: data.catD2, d3: data.catD3,
            d4: data.catD4 || undefined,
          });
        } else {
          // Taxonomy mismatch — defer to AI suggest via secondary effect below.
          setCatTab('drill');
          setCrawlCatStatus({
            kind: 'mismatch',
            rawD1: data.catD1, rawD2: data.catD2, rawD3: data.catD3,
          });
        }
      } else if (data.productName) {
        // G2 fix: domeggook often sends a shallow category depth (e.g. only
        // catD1, or none) for low-priced/consignment items. The full-triple
        // guard above would then skip silently, so no mismatch state is set and
        // the suggest effect below never fires -> empty category fields.
        // Set a synthetic mismatch so the existing productName-based suggest
        // path (secondary useEffect, keyed on kind === 'mismatch' + productName)
        // runs. crawlCatCode is already captured above for dome_code cache hits.
        setCatTab('drill');
        setCrawlCatStatus({
          kind: 'mismatch',
          rawD1: data.catD1 ?? '', rawD2: data.catD2 ?? '', rawD3: data.catD3 ?? '',
        });
      }
      // Auto-fill options from crawler — convert to SINGLE type with visible rows.
      // decodePrefill already normalizes string/{name,qty,addPrice} shapes into
      // one {name,qty,addPrice}[] — no re-parsing needed here.
      if (data.options.length > 0) {
        setOptionType('SINGLE');
        // PC-B-2 P15: derive a more specific group name from productName
        // (e.g. '향' for diffusers, '사이즈/색상' for clothing). Falls back
        // to '옵션' when no keyword rule matches — same as previous behaviour.
        setOptionNames([deriveOptionGroupName(data.productName ?? '')]);
        // Set the comma-separated input (used by the text input field)
        setOptionValueInputs([data.options.map((o) => o.name).join(',')]);
        // Also directly populate optionRows so the table shows immediately
        // This bypasses the need to click "옵션목록으로 적용". Preserve crawled
        // stock (qty) and surcharge (addPrice) instead of hardcoding defaults.
        setOptionRows(data.options.map((o) => ({
          id: uuidv4(),
          value: o.name,
          price: String(o.addPrice),
          stock: String(o.qty),
          status: 'ON' as const,
        })));
      }
      setError('');
    } catch (e) {
      console.error('[prefill] apply failed — banner will show but form stays empty', e);
    }
  }, [searchParams]);

  // Supplier auto-mapping from crawler prefill (crawlSellerId)
  useEffect(() => {
    const raw = searchParams?.get('prefill');
    if (!raw) return;
    try {
      const data = decodePrefill(raw);
      if (!data) return;
      if (!data.crawlSellerId) return;
      const sellerId = String(data.crawlSellerId);

      // Look up supplier by domeggookSellerId
      fetch(`/api/suppliers?domeggookSellerId=${encodeURIComponent(sellerId)}`)
        .then(r => r.json())
        .then(async (res) => {
          if (res.success && res.suppliers?.length > 0) {
            const sup = res.suppliers[0];
            // Auto-select platform + supplier + primary shipping template
            if (sup.platformId) setSelectedPlatformId(sup.platformId);
            await commitSupplier(sup.id);

            // After commitSupplier sets the primary template, check if it fits
            // crawl data (shipFee/canMerge). If no template exists, offer auto-create.
            const shipFee   = data.crawlShipFee  ?? 3000;
            if (typeof data.crawlShipFee === 'number') fillSupplierShipFee('crawl', data.crawlShipFee);
            const canMerge  = data.crawlCanMerge ?? true;
            const saleNum   = Number(data.salePrice) || 0;

            // Kkotti recommended type based on crawl data
            const recType: 'free' | 'paid' | 'conditional' =
              shipFee === 0        ? 'free' :
              saleNum >= 25000     ? 'free' :
              saleNum >= 10000     ? 'conditional' : 'paid';

            // Check if a matching template already exists for this supplier
            const templatesRes = await fetch(`/api/shipping-templates?supplierId=${sup.id}`);
            const templatesData = await templatesRes.json();
            const templates: any[] = templatesData.templates ?? [];

            const kindMap: Record<string, string> = { free: 'FREE', conditional: 'CONDITIONAL_FREE', paid: 'PAID' };
            const targetKind = kindMap[recType];
            const matchedTemplate = templates.find((t: any) => deriveShippingFeeKind(t) === targetKind);

            if (matchedTemplate) {
              // Apply the matched template directly
              applyShippingTemplate(matchedTemplate);
            } else {
              // No matching template — prepare auto-create modal data
              const plat = sup.platformCode ?? 'KKT';
              const abbr = sup.abbr ?? sup.code?.toUpperCase() ?? 'SUP';
              const typeLabels: Record<string, string> = {
                free: '무료', conditional: '조건부', paid: '유료',
              };
              const typeCodes: Record<string, string> = {
                free: 'FREE', conditional: 'COND', paid: 'PAID',
              };
              const suggestedName = recType === 'conditional'
                ? `${plat}_${abbr}_조건부_30000`
                : recType === 'free'
                ? `${plat}_${abbr}_무료`
                : `${plat}_${abbr}_유료_${shipFee}`;
              const suggestedCode = `${plat}-${abbr}-${typeCodes[recType]}-${Date.now()}`.toLowerCase();

              setPendingTemplateData({
                name: suggestedName,
                code: suggestedCode,
                // canonical code (1 paid / 3 conditional / 4 free) — shipping-fee-kind.ts
                shippingType: SHIPPING_TYPE_CODE[targetKind as keyof typeof SHIPPING_TYPE_CODE],
                shippingFee: recType === 'free' ? 0 : shipFee,
                freeThreshold: recType === 'conditional' ? 30000 : undefined,
                supplierId: sup.id,
              });
              setShowTemplateCreateModal(true);
            }

            setCrawlMapBanner({
              type: 'matched',
              sellerId,
              sellerNick: data.crawlSellerNick ?? undefined,
              supplierName: sup.name,
              supplierId: sup.id,
              shipFee: data.crawlShipFee ?? undefined,
              canMerge,
            });
          } else {
            // Supplier not found — show register prompt
            setCrawlMapBanner({
              type: 'notfound',
              sellerId,
              sellerNick: data.crawlSellerNick ?? undefined,
              shipFee: data.crawlShipFee ?? undefined,
              canMerge: data.crawlCanMerge ?? undefined,
            });
            // PC-B-2 P17: supplier-not-found fallback — derive shipping basics
            // from crawl data so the shipping tab is not blank. Uses the same
            // rule the matched-template branch uses (free at 25k+, conditional
            // at 10k+, paid otherwise).
            const fee = Number(data.crawlShipFee) || 0;
            if (typeof data.crawlShipFee === 'number') fillSupplierShipFee('crawl', data.crawlShipFee);
            const sale = Number(data.salePrice) || 0;
            if (fee === 0) {
              setDeliveryFeeType('무료');
              setBasicDeliveryFee('0');
            } else if (sale >= 25000) {
              setDeliveryFeeType('무료');
              setBasicDeliveryFee('0');
            } else if (sale >= 10000) {
              setDeliveryFeeType('조건부 무료');
              setBasicDeliveryFee(String(fee));
              setConditionalFreeAmount('30000');
            } else {
              setDeliveryFeeType('유료');
              setBasicDeliveryFee(String(fee));
            }
          }
        })
        .catch(() => { /* non-critical — ignore */ });
    } catch { /* ignore */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // PC-A P1: when prefill taxonomy mismatches, ask /api/category/suggest to
  // map the productName to a valid Naver category triple.
  // PC-A hotfix RC2: do NOT depend on `crawlCatStatus.kind` — the inner
  // setCrawlCatStatus('autofilling') would mutate the dep, trigger cleanup,
  // and cancel the in-flight fetch before setD1/D2/D3 could run. Depending
  // on productName only means the effect runs once per prefill, completes,
  // and the inner status transitions do not re-trigger it.
  useEffect(() => {
    if (crawlCatStatus.kind !== 'mismatch') return;
    if (!productName.trim()) return;
    let cancelled = false;
    setCrawlCatStatus({ kind: 'autofilling' });
    setCategoryCandidates([]);
    // PC-B-1 P18: pass domeCategoryCode so the suggest endpoint can hit its
    // dome_code cache (route.ts L209-218) before falling through to AI/fallback.
    fetch('/api/category/suggest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productName: productName.trim(),
        domeCategoryCode: crawlCatCode || undefined,
        productId: searchParams?.get('edit') || undefined,
      }),
    })
      .then(r => r.json())
      .then(data => {
        if (cancelled) return;
        const suggestions: Array<{ d1?: string; d2?: string; d3?: string; d4?: string }> =
          Array.isArray(data?.suggestions) ? data.suggestions : [];
        // PC-A hotfix: validate suggest results against NAVER_CATEGORIES_FULL.
        // The /api/category/suggest fallback rules contain hardcoded strings
        // (e.g. '홈인테리어소품') that may not appear in the actual category
        // dataset — committing such strings to state would leave the combobox
        // visibly empty ("선택"). Pick the first suggestion that resolves
        // to a non-empty getCategoryId; otherwise report failure.
        // B6: keep ALL validated candidates (not just the first) so the UI can
        // offer a 1st/2nd-choice chip pair — dedupe by d1/d2/d3 triple.
        const validCandidates: Array<{ d1: string; d2: string; d3: string; d4?: string }> = [];
        const seenTriples = new Set<string>();
        for (const s of (data?.needsConfirmation ? (data.candidates ?? []) as typeof suggestions : suggestions)) {
          if (!s.d1 || !s.d2 || !s.d3 || !getCategoryId(s.d1, s.d2, s.d3, s.d4 ?? '')) continue;
          const key = `${s.d1}>${s.d2}>${s.d3}`;
          if (seenTriples.has(key)) continue;
          seenTriples.add(key);
          validCandidates.push({ d1: s.d1, d2: s.d2, d3: s.d3, d4: s.d4 });
          if (validCandidates.length >= 2) break;
        }
        const validated = validCandidates[0];
        // Low or split answers select nothing: show the candidates only.
        if (data?.success && data.needsConfirmation) {
          setCategoryCandidates(validCandidates);
          setCrawlCatStatus({ kind: 'unconfirmed' });
        } else if (data?.success && validated) {
          catPickedRef.current = false;
          setD1(validated.d1); setD2(validated.d2); setD3(validated.d3);
          if (validated.d4) setD4(validated.d4);
          setCategoryCandidates(validCandidates);
          setCrawlCatStatus({ kind: 'autofilled', d1: validated.d1, d2: validated.d2, d3: validated.d3 });
        } else {
          setCategoryCandidates([]);
          // G2 Fix C: no fully valid triple, but the server may have returned a
          // d1/d2-only suggestion (d3 blanked because it was a ghost). Auto-fill
          // the major/middle category so the seller only picks the subcategory,
          // instead of leaving all three boxes empty.
          const partial = suggestions.find((s) =>
            s.d1 && s.d2 &&
            NAVER_CATEGORIES_FULL.some((c) => c.d1 === s.d1 && c.d2 === s.d2)
          );
          if (data?.success && partial) {
            setD1(partial.d1); setD2(partial.d2); setD3(''); setD4('');
            setCrawlCatStatus({ kind: 'partial', d1: partial.d1, d2: partial.d2 });
          } else {
            const top = suggestions[0];
            const reason = !data?.success
              ? (data?.error ?? 'suggest_failed')
              : !top
                ? 'no_suggestion'
                : `invalid_triple:${top.d1}>${top.d2}>${top.d3}`;
            setCrawlCatStatus({ kind: 'failed', reason });
          }
        }
      })
      .catch(err => {
        if (cancelled) return;
        setCrawlCatStatus({ kind: 'failed', reason: err instanceof Error ? err.message : 'network' });
      });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productName, crawlCatCode]);

  // Load existing product for editing (?edit=productId)
  useEffect(() => {
    const editId = searchParams?.get('edit');
    if (!editId) return;
    fetch(`/api/products/${editId}`)
      .then(r => r.json())
      .then(d => {
        if (!d.success || !d.product) return;
        const p = d.product;
        // Phase 3-C-3: edit-mode entry already has a saved product → unlock
        // the visual tab immediately so dashboard golden-window deep-links
        // (?edit=ID&focus=visual) land on a working tab.
        setSavedProductId(p.id);
        setSavedNaverProductId(p.naverProductId ?? null);
        // EFFECTIVE_STOCK_2026-09-21 (#51) — GET /api/products/[id] now returns
        // the computed real stock (option-sum or latest supplier snapshot,
        // never the missing Product.stock column). Hydrate the visible
        // "재고수량" field with it so re-opening an existing product shows
        // the operator the true current number instead of always resetting
        // to the 100 default. Only for no-option products — when options
        // exist, optionRows carries the per-value stock and this field is a
        // display-only sum, not something the operator edits directly.
        if (typeof p.effectiveStock === 'number' && p.effectiveStockSource !== 'unknown') {
          setStock(String(p.effectiveStock));
        }
        // SEED-SAVE C-1: reflect a previously-promoted READY status on the chip.
        if (p.status === 'READY') setReadinessStatus('READY');
        // SEED-SAVE C-2 (#62): restore all drift-prone roundtrip fields through the
        // single shared mapping (name/price/supplier/brand/origin/taxType + 3 image
        // zones + asPhone/asGuide + shipping_template_id/return_care_enabled/sku).
        // This is the SAME field set productFormSerialize persists — drift-proof.
        productFormHydrate(p, {
          setProductName, setPrice, setSupplierPrice, setSelectedSupplierId,
          setBrand, setOriginCode, setTaxType, setMainImage,
          setAdditionalImages, setDetailImages, setDetailImageUrl, setDescription,
          setAsPhone, setAsGuide, setSelectedTemplateId, setReturnCareEnabled,
          setSellerCode, setSupplierProductCode, setImporterName,
          setCustomerBenefit: (b: CustomerBenefit) => {
            setDiscountValue(b.discountValue !== null ? String(b.discountValue) : '');
            setDiscountUnit(unitToForm(b.discountUnit));
            setTextReviewPoint(String(b.textReviewPoint));
            setPhotoReviewPoint(String(b.photoReviewPoint));
            setInstallmentMonths(String(b.installmentMonths));
            setReviewVisible(b.reviewVisible);
          },
        });
        // SEED_ROUNDTRIP_2026-12-09 — re-apply the linked shipping template (card +
        // fee fields), not just its id; before this the card showed empty on re-open.
        if (p.shipping_templates?.id) applyShippingTemplate(p.shipping_templates);
        // SEED-FORM-SHIPPING (2026-12-13): the margin calculator follows the
        // product's own shipping_fee_type — the same field the stored margin and
        // '가격 다시 보기' use — not the form default ('조건부 무료'), which made
        // every re-opened 'paid' product read '(단건 기준)'. Applied after the
        // template so the product row wins; the buyer fee is restored only when
        // no template set it. New products keep the store default.
        {
          const feeLabel = shippingFeeTypeFormLabel(p.shipping_fee_type);
          if (feeLabel) setDeliveryFeeType(feeLabel);
          if (!p.shipping_templates?.id && p.shippingFee != null) setBasicDeliveryFee(String(p.shippingFee));
          if (feeLabel === '조건부 무료' && Number(p.freeShippingThreshold) > 0) setConditionalFreeAmount(String(p.freeShippingThreshold));
          fillSupplierShipFee('saved', p.supplierShippingFee);
        }
        // SEED_ROUNDTRIP_2026-12-09 — options were saved (product_options) but never
        // restored, so a re-opened product looked option-less and a seed-planting
        // Excel download from it had empty option cells.
        // N3 (12-12): restore via restoreOptions — also fills blank axis names
        // from Product.optionName and falls back to the older Product.options
        // store when no product_options row exists.
        {
          const ro = restoreOptions(p);
          if (ro) {
            const isSingle = ro.type === 'SINGLE';
            setOptionType(ro.type);
            setOptionNames(ro.names);
            setOptionValueInputs(ro.valueInputs);
            setOptionRows(ro.rows.map((r) => ({
              id: uuidv4(),
              value: isSingle ? r.values[0] : r.values.join('/'),
              price: String(r.price),
              stock: String(r.stock),
              status: r.status,
            })));
          }
        }
        // Page-managed fields below (bespoke side-effects beyond a setter):
        // Restore SEO fields. COPY-AUTO-2 cache: hookPhrase is the persisted hook
        // (the canonical DB column the Naver register path consumes). Loading it
        // leaves seoHook non-empty & !isDraft, so neither COPY-AUTO-1 nor
        // COPY-AUTO-2 re-fires — re-open costs 0 AI calls.
        // COPY-AUTO-2.1: latch when a cached hook is present so the page-open
        // auto-fire skips entirely (the gate can no longer race the async load).
        // Mark !isDraft so the cache owns the field even if COPY-AUTO-1 flipped the
        // draft flag on mount before this async load landed (correct badge + gate).
        if (p.hookPhrase)        { setSeoHook(p.hookPhrase); setSeoHookIsDraft(false); cachedHookLoadedRef.current = true; }
        else if (p.seoHook)      { setSeoHook(p.seoHook);    setSeoHookIsDraft(false); cachedHookLoadedRef.current = true; }
        if (p.naver_keywords)    setAiKeywords(
          typeof p.naver_keywords === 'string'
            ? p.naver_keywords.split(',').map((k: string) => k.trim()).filter(Boolean)
            : (p.naver_keywords as string[])
        );
        // (shipping template now restored via productFormHydrate above — using the
        // real shipping_template_id key, fixing the prior camelCase no-op.)
        // Restore category drill-down from stored code
        if (p.naverCategoryCode) {
          const found = NAVER_CATEGORIES_FULL.find(c => c.code === p.naverCategoryCode);
          if (found) {
            setD1(found.d1); setD2(found.d2); setD3(found.d3); setD4(found.d4?? '');
          }
        }
        if (Array.isArray(p.keywords) && p.keywords.length > 0) setAiKeywords(p.keywords as string[]);
        if (Array.isArray(p.tags) && p.tags.length > 0)         setSeoTags(p.tags as string[]);
        // §4-A 단위가격 hydrate — DB snake_case 그대로.
        if (typeof p.unit_price_yn === 'boolean')          setUnitPriceYn(p.unit_price_yn);
        if (p.unit_total_capacity != null)                 setUnitTotalCapacity(String(p.unit_total_capacity));
        if (p.unit_capacity != null)                       setUnitCapacity(String(p.unit_capacity));
        if (typeof p.unit_indication_unit === 'string')    setUnitIndicationUnit(p.unit_indication_unit);
        // #250: restore selected 제공고시/AS 템플릿코드.
        if (typeof p.noticeTemplateCode === 'string')      setNoticeTemplateCode(p.noticeTemplateCode);
        if (typeof p.asTemplateCode === 'string')          setAsTemplateCode(p.asTemplateCode);
        // #57 근본수정 — GET이 select 없이 include만 써서 이미 모든 스칼라
        // 필드를 반환하고 있었음(Prisma 기본동작), hydrate 쪽만 누락.
        if (typeof p.naver_certification === 'string')     setNaverCertification(p.naver_certification);
        // COPY-AUTO-2.1: load settled — release the auto-fire gate. Batched with the
        // setters above so the gate re-evaluates with the loaded hook in hand. Left
        // false on early-return / fetch error so a failed load never fires (no
        // overwrite of an unknown existing hook).
        setEditLoadDone(true);
      })
      .catch(() => null);
  }, [searchParams]);

  // E-14: Deep-link from dashboard "Upload Readiness Center" — focus a specific tab
  // Accepts ?focus=seo|basic|image|shipping (corresponds to seed-planting tabs).
  // C-PLANT-4TAB — the standalone option tab was folded into 기본 정보; a legacy
  // ?focus=option deep-link maps to 'basic' so it still lands on the right panel.
  useEffect(() => {
    const focus = searchParams?.get('focus');
    if (!focus) return;
    const validTabs = ['seo', 'basic', 'image', 'shipping'];
    const resolved = focus === 'option' ? 'basic' : focus;
    if (validTabs.includes(resolved)) {
      setActiveTab(resolved as typeof activeTab);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Prefill product name from Kkotti recommendation (?prefillName=...)
  useEffect(() => {
    const name = searchParams?.get('prefillName');
    if (name) setProductName(decodeURIComponent(name));
  }, [searchParams]);

  useEffect(() => {
    fetch('/api/platforms?includeInactive=false', { cache: 'no-store' }).then(r => r.ok ? r.json() : { platforms: [] })
      .then(d => setPlatforms(d.platforms || [])).catch(() => {});
    fetch('/api/suppliers').then(r => r.ok ? r.json() : { data: [] })
      .then(d => setSuppliers(d.data || d.suppliers || [])).catch(() => {});
    fetch('/api/shipping-templates').then(r => r.ok ? r.json() : { templates: [] })
      .then(d => setShippingTemplates(d.templates || d.data || [])).catch(() => {});
    // Load store settings for free shipping threshold
    fetch('/api/store-settings').then(r => r.ok ? r.json() : null)
      .then(d => { if (d?.success && d.settings) { if (d.settings.freeShippingThreshold) setFreeShippingThreshold(d.settings.freeShippingThreshold); if (d.settings.store_name) setStoreName(d.settings.store_name); } })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const q = deferredCatQuery.trim();
    if (!q) {
      setCatResults([]);
      return;
    }
    setCatResults(searchCategories(q, 20));
    setCatActiveIdx(0);
  }, [deferredCatQuery]);

  const commitCategory = (r: CategorySearchResult) => {
    setD1(r.depth1);
    setD2(r.depth2);
    setD3(r.depth3);
    setD4(r.depth4);
    catPickedRef.current = true;
    setCatQuery('');
    setCatResults([]);
    setCatOpen(false);
    setCatTab('drill');
  };

  const handleDiscountApplied = (result: { discountRate: number; originalPrice: number }) => {
    setDiscountValue(String(result.discountRate));
    setDiscountUnit('%');
    setPrice(String(result.originalPrice));
  };

  // Build SKU prefix from current platform + supplier selection
  // Priority: platform.code + supplier.abbr > supplier.code > fallback KKT
  const buildSkuPrefix = (platId: string, suppId: string): string => {
    const plat = platforms.find(p => p.id === platId);
    const sup  = suppliers.find(s => s.id === suppId);
    if (plat && sup?.abbr)  return `${plat.code}-${sup.abbr}`;
    if (plat && sup)        return `${plat.code}-${sup.code.split('-').pop() ?? sup.code}`;
    if (sup?.abbr)          return sup.abbr;
    if (sup)                return sup.code.toUpperCase();
    if (plat)               return plat.code;
    return 'KKT';
  };

  // C3: Debounced SKU duplicate check
  const checkSkuAvailability = useCallback((sku: string) => {
    if (skuCheckTimerRef.current) clearTimeout(skuCheckTimerRef.current);
    if (!sku.trim()) { setSkuStatus('idle'); return; }
    setSkuStatus('checking');
    skuCheckTimerRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/products/generate-sku?sku=${encodeURIComponent(sku.trim())}`);
        const data = await res.json();
        setSkuStatus(data.available ? 'available' : 'taken');
      } catch {
        setSkuStatus('idle');
      }
    }, 300);
  }, []);

  // Auto-generate seller code from supplier product code
  const handleSupplierProductCode = (val: string) => {
    setSupplierProductCode(val);
    if (val.trim()) {
      const prefix = buildSkuPrefix(selectedPlatformId, selectedSupplierId);
      const newSku = `${prefix}-${val.trim().toUpperCase()}`;
      setSellerCode(newSku);
      checkSkuAvailability(newSku);
    } else {
      const d = new Date();
      const ymd = `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
      const rand = Math.random().toString(36).substring(2,6).toUpperCase();
      const fallback = `KKT-${ymd}-${rand}`;
      setSellerCode(fallback);
      setSkuStatus('idle');
    }
  };

  const selectedOrigin = useMemo(() => ORIGIN_CODES.find(o => o.code === originCode), [originCode]);
  const isImporter = selectedOrigin?.importer === true;

  // COPY-AUTO-1: zero-cost auto-prefill. Drafts the SEO 훅문구 instantly from
  // product data via the PURE template (NO AI call). Unlike a run-once effect,
  // this re-derives whenever the inputs change *while the field is still ours*
  // (empty or holding our draft) — so it self-heals from any load/settings race
  // and upgrades the line as richer data (category/keyword/threshold) arrives.
  // The moment the operator edits the field (hookTouchedRef), or AI/a saved hook
  // owns it (non-empty & !isDraft), we stop touching it. The AI 사냥 button still
  // upgrades the draft. event_field (e.g. "30,000원 이상 무료배송") drafts from the
  // threshold alone — a category is NOT required.
  useEffect(() => {
    if (hookTouchedRef.current) return;            // operator owns the field
    if (seoHook.trim() && !seoHookIsDraft) return; // AI / saved hook owns it
    if (!productName.trim()) return;               // need a name to draft from
    const line = templateHookLine(buildTemplateCopy({
      name: productName.trim(),
      keyword: aiKeywords[0] || seoTags[0] || undefined,
      categoryWord: [d4, d3, d2].find(Boolean) || undefined,
      categoryPath: [d1, d2, d3, d4].filter(Boolean).join(' > ') || undefined,
      price: Number(price) || undefined,
      origin: selectedOrigin?.label,
      freeShippingThreshold: Number(freeShippingThreshold) || undefined,
    }));
    if (line && line !== seoHook) {
      setSeoHook(line);
      setSeoHookIsDraft(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productName, seoHook, seoHookIsDraft, aiKeywords, seoTags, d1, d2, d3, d4, price, freeShippingThreshold, selectedOrigin]);

  // COPY-AUTO-2 (#155/#158): Zero-Touch AI copy on page open. The template draft
  // (COPY-AUTO-1) shows instantly at 0 cost; this fires the FREE AI chain
  // (Groq -> Gemini, allowPaidFallback=false -> Anthropic never) exactly ONCE per
  // open to upgrade the hook — but only while the field is still our unedited
  // draft (operator/AI/saved hook is never overwritten). A loaded hookPhrase
  // (cache) leaves seoHook non-empty & !isDraft, so re-open does 0 AI calls.
  // Debounced so a manually-typed name does not fire mid-keystroke; a per-day
  // localStorage cap bounds free-quota use. The 꼬띠 사냥 button stays the manual
  // (paid-opt-in) path; ?autoSeo=1 deep-link is handled by that workflow, not here.
  useEffect(() => {
    if (aiAutoFiredRef.current) return;             // once per open
    if (hookTouchedRef.current) return;             // operator owns the field
    if (searchParams?.get('autoSeo') === '1') return; // full workflow handles it
    // COPY-AUTO-2.1 (#159): in edit mode the hook loads async — never evaluate the
    // gate on the pre-load state. Wait for the load to settle; if the loaded
    // product already carries a cached hook, the cache owns the field — never fire.
    if (searchParams?.get('edit')) {
      if (!editLoadDone) return;                    // load not settled -> do not arm
      if (cachedHookLoadedRef.current) return;      // cached hook present -> skip
    }
    if (!productName.trim()) return;                // need a name to generate
    if (seoHook.trim() && !seoHookIsDraft) return;  // AI / saved (cached) hook owns it

    if (aiAutoTimerRef.current) clearTimeout(aiAutoTimerRef.current);
    // Debounce: wait for inputs to settle (loaded products are stable instantly;
    // a hand-typed name settles ~1.4s after the last keystroke).
    aiAutoTimerRef.current = setTimeout(async () => {
      if (aiAutoFiredRef.current || hookTouchedRef.current) return;
      // COPY-AUTO-2.2 (#161) — FINAL value-based guard, evaluated at fire time on
      // the LIVE hook value (not the stale closure / ref assumption). This is what
      // actually prevents the re-open regen: if a settled (non-draft) hook now owns
      // the field — cache / AI / operator — never overwrite it; and on edit re-open
      // never regenerate over ANY existing hook, including our own template draft.
      if (seoHookRef.current.trim() && !seoHookIsDraftRef.current) return;
      if (searchParams?.get('edit') && seoHookRef.current.trim()) return;
      // Per-day cap (free-quota guard). Skips silently when exhausted — the
      // template draft remains and the manual 사냥 button is always available.
      const DAILY_CAP = 40;
      let usedToday = 0;
      try {
        if (typeof window !== 'undefined') {
          const today = new Date().toISOString().slice(0, 10);
          const raw = window.localStorage.getItem('copyAuto2:day');
          const parsed = raw ? JSON.parse(raw) as { d: string; n: number } : null;
          usedToday = parsed && parsed.d === today ? parsed.n : 0;
          if (usedToday >= DAILY_CAP) return;
        }
      } catch { /* localStorage unavailable -> proceed without cap */ }

      aiAutoFiredRef.current = true;
      try {
        const res = await fetch('/api/ai/seo-workflow', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            productName: productName.trim(),
            categoryPath: [d1, d2, d3, d4].filter(Boolean).join(' > ') || undefined,
            categoryCode: getCategoryId(d1, d2, d3, d4) || undefined,
            description: description || undefined,
            price: Number(price) || undefined,
            supplierPrice: Number(supplierPrice) || undefined,
            keywords: aiKeywords.length > 0 ? aiKeywords : undefined,
            allowPaidFallback: false, // var(--gd-ink) — free providers only, never Anthropic
            // AI-PRIORITY-1 (#162): page-open auto-fire is high-frequency →
            // 'speed' (Groq-first). Kept explicit so a future quality flip is a
            // one-line, intentional change (activation is a separate commit).
            providerProfile: 'speed',
          }),
        });
        const data = await res.json();
        if (!data?.success || !Array.isArray(data.hooks)) return; // free providers down -> keep template
        const ev = data.hooks.find((h: { slot?: string; text?: string }) => h.slot === 'event_field');
        const best = (ev?.text || data.hooks[0]?.text || '').trim();
        // Apply only if the operator did not take over while the call was in flight.
        if (best && !hookTouchedRef.current) {
          setSeoHook(best);
          setSeoHookIsDraft(false); // AI-owned now (better than the template stub)
        }
        // Count the spent free call toward the daily cap (success or graceful empty).
        try {
          if (typeof window !== 'undefined') {
            const today = new Date().toISOString().slice(0, 10);
            window.localStorage.setItem('copyAuto2:day', JSON.stringify({ d: today, n: usedToday + 1 }));
          }
        } catch { /* ignore */ }
      } catch { /* network/free-provider failure -> template draft stays */ }
    }, 1400);

    return () => { if (aiAutoTimerRef.current) clearTimeout(aiAutoTimerRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productName, seoHook, seoHookIsDraft, d1, d2, d3, d4, price, supplierPrice, aiKeywords, description, searchParams, editLoadDone]);

  // Deferred query prevents input lag on large lists
  const deferredOriginQuery = useDeferredValue(originQuery);
  const originCandidates = useMemo(() => {
    const q = deferredOriginQuery.trim().toLowerCase();
    // Popular origins for dropship sellers (most common first)
    const POPULAR_CODES = ['0','200037','200014','200036','200044','204000','200034','200048','200008','201005','201046','201035','3','4','5'];
    if (!q) {
      const pinned = selectedOrigin ? [selectedOrigin] : [];
      const popularItems = POPULAR_CODES
        .filter(c => c !== selectedOrigin?.code)
        .map(c => ORIGIN_CODES.find(o => o.code === c))
        .filter((o): o is NonNullable<typeof o> => !!o);
      return [...pinned, ...popularItems];
    }
    return ORIGIN_CODES.filter(o => o.label.toLowerCase().includes(q) || o.code.includes(q)).slice(0, 30);
  }, [deferredOriginQuery, selectedOrigin]);

  const commitOrigin = (code: string) => {
    const target = ORIGIN_CODES.find(o => o.code === code);
    setOriginCode(code);
    setOriginQuery('');
    setOriginOpen(false);
    setOriginActiveIdx(0);
    if (!target?.importer) setImporterName('');
  };

  // MULTI_IMAGE_OCR_FIX_2026-09-16 (원본메모: "상세페이지에서 올린 첫
  // 이미지 한 장의 정보만 읽는 것 같음") — 상세페이지는 재질표/사이즈표/
  // 원산지 표기가 각각 다른 이미지에 나뉘어 있는 경우가 흔해, 1장만
  // 읽으면 실제 존재하는 스펙 정보를 놓친다. 상세페이지 이미지 전체
  // (detailImagesArr, 최대 4장은 gemini-ocr.ts에서 비용상 제한)를 함께
  // 보낸다 — 상세이미지가 하나도 없을 때만 대표이미지로 폴백
  // (design §1: 소스 우선순위는 그대로 유지).
  const ocrSourceImages = detailImagesArr.length > 0
    ? detailImagesArr
    : [detailImageUrl, mainImage].filter((u): u is string => !!u);
  const ocrSourceImage = ocrSourceImages[0] || '';

  // OCR이 읽은 원산지 원문(한글/영문 혼재 가능)을 ORIGIN_CODES 라벨과 매칭할
  // 후보로 좁힌다 — 결정하지 않고 후보만 보여준다(#353). 자주 나오는 영문
  // 표기만 최소 별칭 처리(#295: 새 판정엔진 아님, 기존 마스터 리스트 조회일 뿐).
  const ORIGIN_ALIASES: Record<string, string> = {
    china: '중국', 'made in china': '중국', korea: '국산', 'made in korea': '국산',
    vietnam: '베트남', japan: '일본', taiwan: '대만', thailand: '태국', usa: '미국',
  };
  const ocrOriginCandidates = useMemo(() => {
    const raw = ocrResult?.origin?.trim().toLowerCase();
    if (!raw) return [];
    // "Made in Vietnam" 같은 문구는 별칭 키가 원문 안에 부분포함되므로,
    // 정확일치가 아니라 부분일치로 찾는다(exact-match였다면 "made in vietnam"이
    // 별칭키 "vietnam"과 안 맞아 후보가 하나도 안 나옴).
    const aliasHit = Object.entries(ORIGIN_ALIASES).find(([k]) => raw.includes(k));
    const q = aliasHit?.[1] || raw;
    return ORIGIN_CODES.filter(o => o.label.includes(q) || q.includes(o.label)).slice(0, 3);
  }, [ocrResult]);

  const runImageOcr = async () => {
    if (ocrSourceImages.length === 0 || ocrBusy) return;
    setOcrBusy(true);
    setOcrError('');
    setOcrResult(null);
    try {
      const res = await fetch('/api/ai/image-ocr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageUrls: ocrSourceImages }),
      });
      const data = await res.json();
      if (!data.success) {
        setOcrError(data.error || '이미지에서 정보를 못 읽었어요. 직접 입력해주세요.');
        return;
      }
      setOcrResult(data.attributes);
    } catch {
      setOcrError('이미지에서 정보를 못 읽었어요. 직접 입력해주세요.');
    } finally {
      setOcrBusy(false);
    }
  };

  // 사람이 "키워드에 추가"를 눌렀을 때만 aiKeywords에 합류 — 자동확정 아님.
  const applyOcrKeywords = (values: string[]) => {
    setAiKeywords(prev => Array.from(new Set([...prev, ...values.filter(Boolean)])));
    toast.success('키워드에 추가했어요');
  };

  // Supplier combobox: search by name + code, pin selected
  const supplierCandidates = useMemo(() => {
    const q = deferredSupplierQuery.trim().toLowerCase();
    const selected = suppliers.find(s => s.id === selectedSupplierId);
    if (!q) {
      const pinned = selected ? [selected] : [];
      const rest = suppliers.filter(s => s.id !== selected?.id).slice(0, 19);
      return [...pinned, ...rest];
    }
    return suppliers
      .map(s => {
        let score = 0;
        const name = s.name.toLowerCase();
        const code = s.code.toLowerCase();
        if (name === q || code === q) score += 100;
        else if (name.startsWith(q) || code.startsWith(q)) score += 60;
        else if (name.includes(q) || code.includes(q)) score += 20;
        return { ...s, score };
      })
      .filter(s => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 20);
  }, [deferredSupplierQuery, suppliers, selectedSupplierId]);

  const commitSupplier = async (id: string) => {
    setSelectedSupplierId(id);
    const s = suppliers.find(sup => sup.id === id);
    setSupplierQuery(s ? `${s.name} (${s.code})` : '');
    setSupplierOpen(false);
    setSupplierActiveIdx(0);
    // Re-generate seller code when supplier changes
    if (supplierProductCode.trim()) {
      const plat = platforms.find(p => p.id === selectedPlatformId);
      let prefix: string;
      if (plat && s?.abbr)  prefix = `${plat.code}-${s.abbr}`;
      else if (plat && s)   prefix = `${plat.code}-${s.code.split('-').pop() ?? s.code}`;
      else if (s?.abbr)     prefix = s.abbr;
      else if (s)           prefix = s.code.toUpperCase();
      else if (plat)        prefix = plat.code;
      else                  prefix = 'KKT';
      setSellerCode(`${prefix}-${supplierProductCode.trim().toUpperCase()}`);
    }
    // Auto-apply default margin from supplier
    if (s?.defaultMargin && !supplierPrice) {
      // supplier default margin is informational; no auto-fill for price
    }
    // Auto-apply primary shipping template for this supplier
    if (id) {
      try {
        const res = await fetch(`/api/shipping-templates?supplierId=${id}`);
        const data = await res.json();
        if (data.success && data.templates?.length > 0) {
          // Find isPrimary template first, otherwise use the first one
          const primary = data.templates.find((t: any) => t.isPrimary) || data.templates[0];
          applyShippingTemplate(primary);
        }
      } catch {
        // Silently fail - user can still select template manually
      }
    } else {
      // Clear shipping template when supplier is deselected
      setSelectedShippingTemplate(null);
      setSelectedTemplateId('');
    }
  };

  const addOptionRow = () => setOptionRows(p => [...p, { id: uuidv4(), value: '', price: '0', stock: '100' }]);
  const removeOptionRow = (i: number) => setOptionRows(p => p.filter((_, idx) => idx !== i));
  const updateOptionRow = (i: number, field: keyof OptionRow, val: string) =>
    setOptionRows(p => p.map((r, idx) => idx === i ? { ...r, [field]: val } : r));

  const handleBulkEdit = (updates: Partial<OptionRow>[]) => {
    setOptionRows(prev => prev.map(row => {
      const update = updates.find(u => u.id === row.id);
      return update ? { ...row, ...update } : row;
    }));
    setSelectedOptionIds([]);
  };

  const toggleSelectAll = () => {
    if (selectedOptionIds.length === optionRows.length) {
      setSelectedOptionIds([]);
    } else {
      setSelectedOptionIds(optionRows.map(r => r.id));
    }
  };

  const toggleSelectOption = (id: string) => {
    setSelectedOptionIds(prev => 
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  const handleD1 = (v: string) => { catPickedRef.current = true; setD1(v); setD2(''); setD3(''); setD4(''); };
  const handleD2 = (v: string) => { catPickedRef.current = true; setD2(v); setD3(''); setD4(''); };
  const handleD3 = (v: string) => { catPickedRef.current = true; setD3(v); setD4(''); };
  const categoryId = getCategoryId(d1, d2, d3, d4);
  const d4List = d1 && d2 && d3 ? getDepth4List(d1, d2, d3) : [];
  const progressItems = [
    { label: '카테고리', done: !!categoryId },
    { label: '상품명', done: productName.trim().length >= 10 },
    { label: '판매가', done: !!price && Number(price) > 0 },
    { label: '대표이미지', done: !!mainImage.trim() },
    { label: '옵션', done: optionType === 'NONE' || optionRows.length > 0 || directOptionNames[0]?.trim().length > 0 },
    { label: '수입사', done: !isImporter || importerName.trim().length > 0 },
  ];
  const progressDone = progressItems.filter(p => p.done).length;
  const requiredDone = progressDone >= 4;

  const seoColor = seoResult.score >= 80 ? 'text-[var(--gd-ink)]' : seoResult.score >= 60 ? 'text-[var(--gd-red)]' : 'text-[var(--gd-red)]';

  // Build a single-axis option payload for POST /api/products. The server reuses
  // crawl-option-mapper to persist BOTH option stores (Product columns +
  // product_options row), so the publish gate and the register payload stay in
  // sync. Only the single-group SINGLE/COMBINATION case maps cleanly onto the
  // one-axis store (the crawl-prefill scenario); multi-group / DIRECT / NONE
  // return null and the server keeps hasOptions=false (unchanged behaviour).
  // OPTION_TYPE_PROPAGATION_FIX_2026-09-16 (원본메모: "엑셀옵션 단독형
  // 입력한 정보가 엑셀 다운시 반영되지 않음") — 근본원인 확정: 서버측
  // mapCrawlOptions()가 optionType 매개변수를 아예 받지 않고 항상
  // COMBINATION으로 하드코딩해 저장하고 있었다. 그 결과 씨앗심기에서
  // "단독형"을 선택해도 DB의 product_options.option_type은 언제나
  // 'COMBINATION'으로 남고, 엑셀 생성(excel/route.ts)의
  // `option_type === 'SINGLE'` 체크가 절대 참이 될 수 없어 단독형이
  // 반영될 길이 없었다. 사용자가 실제로 고른 optionType을 payload에
  // 함께 실어 서버가 그 선택을 존중하도록 배선.
  // A (#74, 2026-12-11): a 2-axis COMBINATION ('색상' x '사이즈') is now saved
  // too — each row carries `values` (one per axis) and the payload carries
  // `optionNames`. Values are rebuilt from the axis inputs (the same cross
  // product the builder used to create the rows) rather than by splitting the
  // 'a/b' label, because '/' is a legal character inside an option value.
  // 3+ axes stay unsaved: the Naver register payload stops at two axes.
  // A (#74): label 'a/b' -> per-axis tuple, from the axis inputs' cross product
  // ('/' may appear inside a value, e.g. '1/2컵'). Falls back to splitting the
  // label when it was edited by hand and still has one part per axis.
  const comboTupleOf = (label: string): string[] | null => {
    const axisValues = optionNames
      .map((n, i) => ({ n, vals: (optionValueInputs[i] ?? '').split(',').map(v => sanitizeOptionValue(v)).filter(Boolean) }))
      .filter(a => a.n.trim())
      .map(a => a.vals);
    let combos: string[][] = [[]];
    axisValues.forEach(vals => { combos = combos.flatMap(c => vals.map(v => [...c, v])); });
    const clean = sanitizeOptionValue(label);
    const hit = combos.find(c => c.join('/') === clean);
    if (hit) return hit;
    const parts = clean.split('/').map(v => v.trim());
    return parts.length === axisValues.length && parts.every(Boolean) ? parts : null;
  };
  const rowStatus = (r: OptionRow) =>
    r.status === 'OUT' ? 'SOLD_OUT' as const : r.status === 'OFF' ? 'HIDDEN' as const : 'ON_SALE' as const;
  const buildOptionsPayload = ():
    | { optionName: string; optionNames?: string[]; optionType: 'SINGLE' | 'COMBINATION'; options: Array<{ name: string; values?: string[]; qty: number; addPrice: number; status: 'ON_SALE' | 'SOLD_OUT' | 'HIDDEN' }> }
    | null => {
    if (optionType !== 'SINGLE' && optionType !== 'COMBINATION') return null;
    const validNames = optionNames.filter(n => n.trim());
    const rows = optionRows.filter(r => !r.value.startsWith('__price_') && r.value.trim());
    if (rows.length === 0) return null;
    if (optionType === 'COMBINATION' && validNames.length === MULTI_AXIS_MAX) {
      const options = rows.flatMap(r => {
        const values = comboTupleOf(r.value);
        if (!values || values.length !== MULTI_AXIS_MAX) return [];
        return [{ name: values.join('/'), values, qty: parseInt(r.stock, 10) || 0, addPrice: parseInt(r.price, 10) || 0, status: rowStatus(r) }];
      });
      if (options.length === 0) return null;
      const names = validNames.map(n => sanitizeOptionName(n));
      return { optionName: names[0], optionNames: names, optionType, options };
    }
    if (validNames.length !== 1) return null;
    return {
      optionName: sanitizeOptionName(validNames[0]),
      optionType,
      options: rows.map(r => ({
        name: sanitizeOptionValue(r.value),
        qty: parseInt(r.stock, 10) || 0,
        addPrice: parseInt(r.price, 10) || 0,
        // 2026-12-09 — persist the 판매중/품절/숨김 choice (now restored on re-open).
        status: rowStatus(r),
      })),
    };
  };

  // Sent only for a category the operator chose. Not while a 4th level is still
  // unpicked: the code would be a sibling's.
  const categoryConfirmFields = () =>
    catPickedRef.current && getCategoryId(d1, d2, d3, d4) && (d4 || getDepth4List(d1, d2, d3).length === 0)
      ? { categoryConfirmed: true, domeCategoryCode: crawlCatCode || undefined }
      : {};

  // Naver direct registration via API (Phase D-1)
  // C-PLANT-UX — DRAFT upsert. Reuses the canonical save payload (same fields
  // as handleNaverDirect's pre-Naver save) but issues NO Naver call. PUT when a
  // product already exists (edit / re-save) so 임시저장 is idempotent; POST on
  // first save. `validate=false` (임시저장) only requires a product name so
  // partial drafts are allowed; `validate=true` (DB 저장 / 저장 후 온실 아틀리에)
  // runs the same field gate as direct registration. `thenStudio` navigates to
  // the 온실 아틀리에 (Studio) after a successful save.
  // SEED-SAVE C-1/C-2: one persistence path for autosave (silent), explicit
  // saves, and the "발행 준비완료 검사" (validate + promote). `silent` autosave
  // shows no toasts/errors and preserves the DB status; `promote` sets READY on a
  // passing validation. The payload is built from the single shared serializer so
  // it can never drift from the ?edit= loader (productFormHydrate).
  const saveDraft = async (opts: { validate: boolean; thenStudio?: boolean; silent?: boolean; promote?: boolean }) => {
    if (!opts.silent) setError('');
    const catId = getCategoryId(d1, d2, d3, d4);
    let validatedPass = false;
    if (opts.validate) {
      const missing: string[] = [];
      if (!productName.trim())                                missing.push('상품명');
      if (!catId)                                             missing.push('카테고리 (대→중→소분류 모두)');
      if (!price || Number(price) <= 0)                       missing.push('판매가');
      if (!selectedSupplierId)                                missing.push('공급사');
      if (optionType !== 'NONE' && optionRows.length === 0)   missing.push('옵션 그룹화');
      if (!mainImage.trim())                                  missing.push('대표 이미지');
      if (missing.length > 0) {
        if (!opts.silent) {
          toast.error(`다음 항목을 먼저 채워주세요:\n• ${missing.join('\n• ')}`, { duration: 5000 });
          setError(missing.length === 1 ? `${missing[0]}을(를) 입력해주세요` : `${missing.length}개 항목이 비어있습니다`);
        }
        return;
      }
      validatedPass = true;
    } else if (!productName.trim()) {
      // Autosave silently waits for a product name; explicit saves nudge the user.
      if (!opts.silent) toast.error('저장하려면 상품명을 먼저 입력해주세요');
      return;
    }

    // Serialize all saves so a burst of autosaves (or an autosave racing an
    // explicit save) can never fire two creates and duplicate the product. A
    // silent autosave yields immediately; an explicit save waits briefly for the
    // in-flight save to finish so a click is never silently dropped.
    if (savingRef.current) {
      if (opts.silent) return;
      await new Promise(r => setTimeout(r, 500));
      if (savingRef.current) { toast.error('저장 중입니다 — 잠시 후 다시 시도해주세요'); return; }
    }
    savingRef.current = true;

    if (!opts.silent) setDraftBusy(true);
    setSaveState('saving');
    try {
      const formValues: ProductFormValues = {
        name: productName.trim(),
        salePrice: Number(price) || 0,
        supplierPrice: Number(supplierPrice) || 0,
        supplierId: selectedSupplierId,
        brand, originCode, taxType,
        mainImage,
        additionalImages: additionalImagesArr,
        detailImages: detailImagesArr,
        detailImageUrl,
        description,
        asPhone, asGuide,
        shippingTemplateId: selectedTemplateId,
        returnCareEnabled,
        sku: sellerCode,
        supplierProductCode,  // SUPPLIER_CODE_ROUNDTRIP_2026-09-10
        importerName,         // SEED_ROUNDTRIP_2026-12-09
        customerBenefit: currentBenefit(), // CUSTOMER_BENEFIT_2026-12-09
      };
      const promoted = opts.promote && validatedPass;
      // promote → READY; explicit non-promote save → DRAFT; silent autosave omits
      // status so it preserves whatever the row already is (never demotes READY).
      const statusField: Record<string, string> = promoted
        ? { status: 'READY' }
        : opts.silent ? {} : { status: 'DRAFT' };
      const payload = {
        ...productFormSerialize(formValues),
        naverCategoryCode: catId || undefined,
        keywords: aiKeywords.length > 0 ? aiKeywords : undefined,
        tags: seoTags.length > 0 ? seoTags : undefined,
        // COPY-AUTO-2 cache: persist the SEO 훅문구 so a re-open loads it and skips
        // any AI re-generation. hookPhrase is the canonical column (Naver register).
        hookPhrase: seoHook.trim() || undefined,
        // §4-A 단위가격 unitCapacity — 사용(Y) 아니면 4필드 모두 null 저장(초기화).
        unit_price_yn: unitPriceYn,
        unit_total_capacity: unitPriceYn && unitTotalCapacity !== '' ? Number(unitTotalCapacity) : null,
        unit_capacity:       unitPriceYn && unitCapacity       !== '' ? Number(unitCapacity)       : null,
        unit_indication_unit: unitPriceYn && unitIndicationUnit ? unitIndicationUnit : null,
        ...shippingFeeTypeField(),
        ...statusField,
        ...categoryConfirmFields(),
        ...(buildOptionsPayload() ?? {}),
      };

      let productId = savedProductId;
      if (productId) {
        const res = await fetch('/api/products', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: productId, ...payload }),
        });
        const d = await res.json();
        if (!d.success) throw new Error(d.error ?? '저장 실패');
      } else {
        // New product: a sku is required — use the operator seller code or generate.
        const sku = sellerCode.trim() || `KKT-${Date.now()}`;
        // SEED-SAVE C-3: forward the crawl_log link keys ONLY on create so the
        // server atomically links the originating 꿀통 item (#82).
        const res = await fetch('/api/products', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: 'default', ...payload, sku, status: statusField.status ?? 'DRAFT',
            ...(crawlLogIdRef.current ? { crawlLogId: crawlLogIdRef.current } : {}),
            ...(crawlSourceUrlRef.current ? { crawlSourceUrl: crawlSourceUrlRef.current } : {}),
          }),
        });
        const d = await res.json();
        if (!d.success) throw new Error(d.error ?? '저장 실패');
        productId = d.product?.id ?? null;
        if (productId) {
          setSavedProductId(productId);
          setSavedNaverProductId(d.product?.naverProductId ?? null);
          // Linked now (or no link to make) — clear so the next PUT never re-sends.
          crawlLogIdRef.current = '';
          crawlSourceUrlRef.current = '';
        }
      }

      setDraftSavedAt(Date.now());
      setSaveState('saved');
      if (promoted) setReadinessStatus('READY');
      if (!opts.silent) {
        toast.success(
          promoted ? '발행 준비 완료 — 모든 필수 항목 통과'
          // B14(OPERATOR_FEEDBACK_TRIAGE) — 온실 아틀리에는 씨앗심기(현재
          // 화면)까지 포함하는 상위 영역 이름이라 "온실 아틀리에로 이동"은
          // 헷갈린다(이미 그 안에 있으므로). 실제 이동하는 하위 화면 이름
          // "꽃단장 작업실"로 정정.
          : opts.thenStudio ? '저장 완료 · 꽃단장 작업실로 이동합니다'
          : '저장됨',
        );
      }
      if (opts.thenStudio && productId) {
        router.push(`/studio?product=${productId}`);
      }
    } catch (e: any) {
      setSaveState('error');
      // Force the autosave loop to retry this snapshot on the next change.
      if (opts.silent) lastSavedSnapshotRef.current = '';
      if (!opts.silent) {
        setError(e.message);
        toast.error(e.message ?? '저장에 실패했습니다');
      }
    } finally {
      savingRef.current = false;
      if (!opts.silent) setDraftBusy(false);
    }
  };

  // SEED-SAVE C-1 — autosave. A stable snapshot of every roundtrip field; any
  // change schedules a debounced silent DRAFT save. Editing a READY product
  // re-opens it as DRAFT-in-progress only when the operator re-runs the check
  // (silent saves omit status, so READY is preserved until then).
  const formSnapshot = useMemo(() => JSON.stringify({
    productName, price, supplierPrice, selectedSupplierId,
    cat: [d1, d2, d3, d4], brand, originCode, taxType,
    mainImage, additionalImages, detailImages, detailImageUrl, description,
    aiKeywords, seoTags, seoHook, asPhone, asGuide,
    selectedTemplateId, returnCareEnabled, sellerCode, importerName,
    discountValue, discountUnit, textReviewPoint, photoReviewPoint, installmentMonths, reviewVisible,
    optionType, optionRows, directOptionNames,
  }), [
    productName, price, supplierPrice, selectedSupplierId,
    d1, d2, d3, d4, brand, originCode, taxType,
    mainImage, additionalImages, detailImages, detailImageUrl, description,
    aiKeywords, seoTags, seoHook, asPhone, asGuide,
    selectedTemplateId, returnCareEnabled, sellerCode, importerName,
    discountValue, discountUnit, textReviewPoint, photoReviewPoint, installmentMonths, reviewVisible,
    optionType, optionRows, directOptionNames,
  ]);

  // N3 (12-12): load-settle window for the autosave baseline (see below).
  const loadBaselineUntilRef = useRef(0);
  const userEditedRef = useRef(false);
  useEffect(() => {
    if (editLoadDone) loadBaselineUntilRef.current = Date.now() + 2500;
  }, [editLoadDone]);
  useEffect(() => {
    const mark = () => { userEditedRef.current = true; };
    document.addEventListener('input', mark, true);
    document.addEventListener('change', mark, true);
    return () => {
      document.removeEventListener('input', mark, true);
      document.removeEventListener('change', mark, true);
    };
  }, []);

  useEffect(() => {
    // Gate: need a product name; in edit mode wait for the loader so a load never
    // looks like an edit and triggers a redundant save.
    const isEdit = !!searchParams?.get('edit');
    if (isEdit && !editLoadDone) return;
    if (!productName.trim()) return;
    // N3 (12-12): opening a product used to autosave it 1.5s later (the
    // snapshot baseline started as '', so the loaded form already looked
    // "changed"). While the load settles (cascading category / template
    // setters), absorb the snapshot as the baseline instead of saving —
    // unless the operator has typed something.
    if (isEdit && !userEditedRef.current && Date.now() < loadBaselineUntilRef.current) {
      lastSavedSnapshotRef.current = formSnapshot;
      return;
    }
    if (formSnapshot === lastSavedSnapshotRef.current) return;
    if (savingRef.current) return; // re-runs when saveState flips back to saved
    const handle = setTimeout(() => {
      lastSavedSnapshotRef.current = formSnapshot;
      void saveDraft({ validate: false, silent: true });
    }, 1500);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formSnapshot, editLoadDone, saveState]);

  // NAVER-PARTIAL-SYNC §3-A — the Naver-relevant subset of form state (the
  // fields NAVER_FIELD_LABELS names, matching what buildNaverProductPayload
  // actually reads). This is compared against naverHydrateSnapshotRef to find
  // what changed since the product last matched Naver.
  const naverRelevantFields = useMemo(() => ({
    name: productName.trim(),
    category: getCategoryId(d1, d2, d3, d4),
    salePrice: Number(price) || 0,
    mainImage,
    additionalImages,
    detailImages,
    detailImageUrl,
    description,
    hookPhrase: seoHook,
    tags: seoTags,
    keywords: aiKeywords,
    originCode,
    brand,
    asPhone,
    asGuide,
    sellerCode,
    shippingTemplateId: selectedTemplateId,
    unitPrice: unitPriceYn ? [unitPriceYn, unitTotalCapacity, unitCapacity, unitIndicationUnit] : [false],
  }), [
    productName, d1, d2, d3, d4, price, mainImage, additionalImages, detailImages,
    detailImageUrl, description, seoHook, seoTags, aiKeywords, originCode, brand,
    asPhone, asGuide, sellerCode, selectedTemplateId,
    unitPriceYn, unitTotalCapacity, unitCapacity, unitIndicationUnit,
  ]);

  // Capture the diff baseline exactly once, right when the ?edit= hydrate load
  // settles (editLoadDone flips false -> true) — at that instant the form
  // mirrors the last-known Naver state, so "0 dirty fields" is correct.
  useEffect(() => {
    if (!editLoadDone) return;
    if (naverHydrateSnapshotRef.current) return; // already captured once
    naverHydrateSnapshotRef.current = naverRelevantFields;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editLoadDone]);

  const naverDirtyFields = useMemo(
    () => computeNaverDirtyFields(naverHydrateSnapshotRef.current, naverRelevantFields),
    [naverRelevantFields],
  );

  // §3-B — step 1: dryRun preview. Reuses the existing update route as-is
  // (§3-C confirmed no backend change needed — see result doc). `fields` is
  // advisory (server only echoes it back); the dirty-field highlight in the
  // modal is computed client-side from naverDirtyFields, the actual
  // whitelist-diff source of truth.
  const openNaverSyncModal = async () => {
    if (!savedProductId || !savedNaverProductId) return;
    setNaverSyncModalOpen(true);
    setNaverSyncLoading(true);
    setNaverSyncError('');
    setNaverSyncPreview(null);
    setNaverSyncApplied(false);
    try {
      const res = await fetch('/api/naver/products/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId: savedProductId, dryRun: true, fields: naverDirtyFields }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error ?? '미리보기를 불러오지 못했습니다');
      setNaverSyncPreview(data);
    } catch (e: any) {
      setNaverSyncError(e.message ?? '미리보기 요청 실패');
    } finally {
      setNaverSyncLoading(false);
    }
  };

  const closeNaverSyncModal = () => {
    if (naverSyncConfirming) return; // never close mid-write
    setNaverSyncModalOpen(false);
    setNaverSyncError('');
    setNaverSyncPreview(null);
  };

  // §3-B — step 2: GO-gated real PUT (#46, reuses the existing confirm:true &&
  // !dryRun gate — no new gate invented). ★ 이번 라운드 제약: 실제로 호출되는
  // 코드는 구현하되, 이번 검증 라운드에서는 이 버튼을 직접 클릭해 실행하지 않는다
  // (docs/handoff/CODE_NAVER_PARTIAL_SYNC_HANDOFF_2026-08-11.md §3).
  const confirmNaverSync = async () => {
    if (!savedProductId) return;
    if (typeof window !== 'undefined') {
      const ok = window.confirm(
        '네이버 상품 정보를 지금 전체 갱신합니다. 되돌릴 수 없는 작업이에요 — 계속할까요?',
      );
      if (!ok) return;
    }
    setNaverSyncConfirming(true);
    setNaverSyncError('');
    try {
      const res = await fetch('/api/naver/products/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: savedProductId, dryRun: false, confirm: true, fields: naverDirtyFields,
        }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error ?? '네이버 반영에 실패했습니다');
      setNaverSyncApplied(true);
      naverHydrateSnapshotRef.current = naverRelevantFields; // new baseline — 0 dirty after a successful sync
      toast.success('네이버에 반영했어요');
    } catch (e: any) {
      setNaverSyncError(e.message ?? '반영 요청 실패');
    } finally {
      setNaverSyncConfirming(false);
    }
  };

  const handleNaverDirect = async () => {
    setNaverResult(null);
    setError('');

    // PC-A 4-gate validation (Sprint 7-PC-A) — block on missing prerequisites
    // before touching DB or Naver API. Toast for each failure surface, plus a
    // final confirm dialog so the user verifies the registration is intentional.
    const catId = getCategoryId(d1, d2, d3, d4);
    const missing: string[] = [];
    if (!productName.trim())                                       missing.push('상품명');
    if (!catId)                                                    missing.push('카테고리 (대→중→소분류 모두)');
    if (!price || Number(price) <= 0)                              missing.push('판매가');
    if (!selectedSupplierId)                                       missing.push('공급사');
    if (optionType !== 'NONE' && optionRows.length === 0)          missing.push('옵션 그룹화');
    if (!mainImage.trim())                                         missing.push('대표 이미지');

    if (missing.length > 0) {
      const msg = `다음 항목을 먼저 채워주세요:\n• ${missing.join('\n• ')}`;
      toast.error(msg, { duration: 5000 });
      setError(missing.length === 1 ? `${missing[0]}을(를) 입력해주세요` : `${missing.length}개 항목이 비어있습니다`);
      return;
    }

    if (typeof window !== 'undefined') {
      const ok = window.confirm(`네이버에 "${productName.trim()}" 상품을 직접 등록할게요. 진행할까요?`);
      if (!ok) return;
    }

    setNaverLoading(true);
    try {
      // 1. Persist to DB to get productId. IDEMPOTENT: PUT when a product
      //    already exists (edit / re-save) so re-registering never creates a
      //    duplicate row; POST only on first save. DB persistence only — the
      //    Naver payload build + register call (step 2) are unchanged (#132).
      const sku = sellerCode || `KKT-${Date.now()}`;
      const dbPayload = {
        name: productName.trim(),
        salePrice: Number(price),
        supplierPrice: Number(supplierPrice) || 0,
        supplierId: selectedSupplierId || undefined,
        naverCategoryCode: catId,
        // SUPPLIER_CODE_ROUNDTRIP_2026-09-10 (#372 — 두 저장 경로 일관성):
        // this register-save path builds dbPayload inline (not via
        // productFormSerialize), so the supplier code must be added here too,
        // else registering-then-saving from this path drops it. Emit only when
        // present so it never clears an existing code (PUT is PATCH-style).
        ...(supplierProductCode.trim() ? { supplier_product_code: supplierProductCode.trim() } : {}),
        brand, originCode, taxType,
        status: 'DRAFT',
        // IMAGE-SPLIT (#163) — carry all three image zones into the register save.
        mainImage,
        images: additionalImagesArr,
        detail_images: detailImagesArr,
        description: detailImageUrl ? `<img src="${detailImageUrl}">` : (description || undefined),
        detail_image_url: detailImageUrl || undefined,
        keywords: aiKeywords.length > 0 ? aiKeywords : undefined,
        tags: seoTags.length > 0 ? seoTags : undefined,
        // COPY-AUTO-2 cache: persist the SEO 훅문구 so a re-open loads it and skips
        // any AI re-generation. hookPhrase is the canonical column (Naver register).
        hookPhrase: seoHook.trim() || undefined,
        asPhone, asGuide,
        // SEED_ROUNDTRIP_2026-12-09 — this publish-save path built its payload
        // inline and silently omitted these, so publishing dropped the shipping
        // template link (prod: 7/7 published products had none), the return-care
        // flag, unit price and importer. Same values productFormSerialize sends.
        shipping_template_id: selectedTemplateId || undefined,
        return_care_enabled: returnCareEnabled,
        importer_name: importerName.trim() ? importerName.trim().slice(0, 100) : null,
        customer_benefit: currentBenefit(),
        ...(sellerCode.trim() ? { sku: sellerCode.trim() } : {}),
        unit_price_yn: unitPriceYn,
        unit_total_capacity: unitPriceYn && unitTotalCapacity !== '' ? Number(unitTotalCapacity) : null,
        unit_capacity:       unitPriceYn && unitCapacity       !== '' ? Number(unitCapacity)       : null,
        unit_indication_unit: unitPriceYn && unitIndicationUnit ? unitIndicationUnit : null,
        // Persist options to BOTH stores (crawl-option-mapper) so the Naver
        // register below sees a populated product_options row.
        ...categoryConfirmFields(),
        ...(buildOptionsPayload() ?? {}),
      };
      const saveRes = savedProductId
        ? await fetch('/api/products', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: savedProductId, ...dbPayload }),
          })
        : await fetch('/api/products', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sku, userId: 'default', ...dbPayload }),
          });
      const saveData = await saveRes.json();
      if (!saveData.success) throw new Error(saveData.error ?? '저장 실패');

      const productId = saveData.product?.id ?? savedProductId;
      if (!productId) throw new Error('상품 ID를 받지 못했습니다');
      // Phase 3-C-2: unlock 7th "visual" tab even if naver register later fails.
      setSavedProductId(productId);
      setSavedNaverProductId(saveData.product?.naverProductId ?? null);

      // 2. Register on Naver via the FULL builder route.
      // NAVER_DIRECT_FIX_2026-12-09 — this used to call POST /api/naver/products,
      // a legacy minimal payload (wrong image field names, no deliveryInfo /
      // origin / notice / options / benefit, no Naver image upload) that Naver
      // rejects. /api/naver/products/register is the route the batch register
      // already uses: shipping template, options, notice, image upload to
      // shop-phinf. A dryRun pre-flight runs first so a blocked product never
      // reaches the real POST.
      const preRes = await fetch('/api/naver/products/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId, dryRun: true }),
      });
      const pre = await preRes.json();
      const preErrors: string[] = Array.isArray(pre?.validation?.errors) ? pre.validation.errors : [];
      const preReasons: string[] = Array.isArray(pre?.reviewReasons) ? pre.reviewReasons : [];
      if (!pre?.success || preErrors.length > 0 || pre?.canPublish === false) {
        const parts = [
          pre?.error,
          translateGateMessages(preErrors, ', '),
          preReasons.map((r) => PUBLISH_REVIEW_REASON_LABEL[r] ?? r).join(', '),
        ].filter((s): s is string => !!s && s.trim().length > 0);
        setNaverResult({ ok: false, message: `${NAVER_DIRECT_PREFLIGHT_BLOCKED} ${parts.join(' / ')}` });
        return;
      }

      const naverRes = await fetch('/api/naver/products/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId }),
      });
      const naverData = await naverRes.json();

      if (naverData.success) {
        setNaverResult({
          ok: true,
          message: [naverData.message ?? `${NAVER_DIRECT_REGISTERED} ${naverData.naverProductId ?? ''}`.trim(), naverData.categoryWarning].filter(Boolean).join(' · '),
        });
        // Phase 3-C-2: capture naverProductId for publish-assets enablement.
        if (naverData.naverProductId) {
          setSavedNaverProductId(String(naverData.naverProductId));
          // NAVER-PARTIAL-SYNC §3-A — a fresh register just made Naver match this
          // exact form state, so this is a valid new diff baseline (covers the
          // same-session register case, not only the ?edit= reload case).
          naverHydrateSnapshotRef.current = naverRelevantFields;
        }
        // C-IA-5TAB — the 비주얼 자동화 tab was removed; visual automation now lives
        // in 온실 아틀리에 (Studio), reached via the "저장 후 온실 아틀리에" action.
        // The post-register autorun jump is retired with the tab.
        setSuccess(true);
        setTimeout(() => setSuccess(false), 5000);
      } else {
        setNaverResult({ ok: false, message: naverData.error ?? '네이버 등록 실패' });
      }
    } catch (e: any) {
      setNaverResult({ ok: false, message: e.message });
    } finally {
      setNaverLoading(false);
    }
  };

const handleGenerate = async () => {
    setError('');
    const categoryId = getCategoryId(d1, d2, d3, d4);

    if (!productName.trim()) { setError('상품명을 입력해주세요'); return; }
    if (!categoryId)          { setError('카테고리를 선택해주세요'); return; }
    if (!price)               { setError('판매가를 입력해주세요'); return; }

    const sku = sellerCode || `KKT-${Date.now()}`;

    // Build option fields based on current optionType
    let optionFields: {
      optionType?: string;
      optionNames?: string;
      optionValues?: string;
      optionPrices?: string;
      optionStocks?: string;
      directInputOption?: string;
    } = {};

    if (optionType === 'NONE') {
      // No options — all fields empty
      optionFields = {};
    } else if (optionType === 'DIRECT') {
      // Direct input — semicolon-separated option names (Naver spec)
      optionFields = {
        optionType: '직접입력형',
        directInputOption: directOptionNames.filter(n => n.trim()).join(';'),
      };
    } else if (optionType === 'SINGLE') {
      // SINGLE (단독형) -- Naver Excel spec (2026-03-19):
      //   optionNames : '색상\n사이즈'     newline between group names
      //   optionValues: '빨강,노랑\nS,M' comma within group, newline between groups
      //   optionPrices/Stocks: not used by Naver for 단독형 (passed as empty per spec)
      //
      // optionRows are stored as '그룹이름: 값' (display format, e.g. '색상: 빨강').
      // Prices and stocks are NOT applicable for 단독형 per Naver spec.
      // optionValues come directly from optionValueInputs (the user's comma-separated input).
      const validNames = optionNames.filter(n => n.trim());
      const valuesByName = optionValueInputs
        .slice(0, validNames.length)
        .map(v => v.trim().replace(/\s*,\s*/g, ','));
      optionFields = {
        optionType: '단독형',
        optionNames: validNames.join('\n'),
        optionValues: valuesByName.join('\n'),
        optionPrices: '',
        optionStocks: '',
      };
    } else if (optionType === 'COMBINATION') {
      // COMBINATION (조합형) -- Naver Excel spec (2026-03-19):
      //   optionNames : '색상\n사이즈'       newline between group names
      //   optionValues: '빨강,노랑\nS,M,L' comma within group, newline between groups
      //   optionPrices: '0,100'           first group only -- one price per first-group value
      //   optionStocks: '10,20'           first group only -- one stock per first-group value
      //
      // optionRows are stored as 'value1/value2/value3' (display format).
      // To get prices/stocks per first-group value, match rows whose value STARTS with that value.
      const validNames = optionNames.filter(n => n.trim());
      const valuesByName = optionValueInputs
        .slice(0, validNames.length)
        .map(v => v.trim().replace(/\s*,\s*/g, ','));
      // First group values (e.g. ['빨강','노랑'])
      const firstGroupVals = (optionValueInputs[0] || '').split(',').map(v => v.trim()).filter(Boolean);
      // Match rows: for a first-group value like '빨강', find the FIRST row that starts with '빨강/'
      // or equals '빨강' (single-group case). Use that row's price/stock.
      const pricesFirstGroup = firstGroupVals.map(val => {
        const match = optionRows.find(r =>
          !r.value.startsWith('__price_') &&
          (r.value === val || r.value.startsWith(val + '/'))
        );
        return match?.price || '0';
      }).join(',');
      const stocksFirstGroup = firstGroupVals.map(val => {
        const match = optionRows.find(r =>
          !r.value.startsWith('__price_') &&
          (r.value === val || r.value.startsWith(val + '/'))
        );
        return match?.stock || '100';
      }).join(',');
      optionFields = {
        optionType: '조합형',
        optionNames: validNames.join('\n'),
        optionValues: valuesByName.join('\n'),
        optionPrices: pricesFirstGroup,
        optionStocks: stocksFirstGroup,
      };
    }

    // Build NaverProductData for Excel generation
    const productData = {
      sellerProductCode: sku,
      categoryId,
      productName: productName.trim(),
      price: Number(price),
      // EFFECTIVE_STOCK_2026-09-21 (#51 근본수정) — 옵션 있으면 옵션별 재고
      // 합산, 옵션 없으면(단품) 크롤/공급사 폴링 재고(crawlInventory)가 진짜
      // 값 — 화면의 수동 "재고수량" 입력(stock state)은 옵션도 없고 크롤
      // 재고도 없을 때(source==='unknown')만 쓰이는 최후 폴백. `||` 대신
      // source로 직접 분기 — 실제 재고가 정확히 0(품절)인 정상 값을 falsy로
      // 오인해 100으로 덮어쓰는 걸 방지.
      stock: (() => {
        const resolved = resolveEffectiveStock({
          hasOptions: optionType !== 'NONE' && optionRows.some(r => !r.value.startsWith('__price_') && r.value.trim()),
          optionRows,
          latestSnapshotQty: crawlInventory,
        });
        return resolved.source === 'unknown' ? (Number(stock) || 100) : resolved.stock;
      })(),
      taxType,
      // Options
      ...optionFields,
      // Images
      mainImage: mainImage || '',
      // EXCEL_ADDITIONAL_IMAGES_NEWLINE_2026-12-09 — form state is comma-joined;
      // Naver requires newline separation (sink also normalizes, see gallery-images).
      additionalImages: additionalImagesArr.join('\n'),
      // Content — IMAGE-SPLIT (#163): the Excel 상세설명 column maps from
      // description, so embed every 상세페이지 image (and the legacy single
      // detail_image_url) as <img> tags, newest-first, so the operator's
      // 상품상세정보 images land in that column 1:1.
      description: (() => {
        const imgs = [...(detailImageUrl ? [detailImageUrl] : []), ...detailImagesArr];
        if (imgs.length > 0) return imgs.map(u => `<img src="${u}">`).join('');
        return description || undefined;
      })(),
      detail_image_url: detailImageUrl || undefined,
      // ① 기본 — product info
      productStatus: '신상품',
      brand,
      manufacturer: brand,
      // ⑤ SEO — origin
      originCode,
      importer: importerName || undefined,
      multipleOrigin: 'N',
      minorPurchase: 'Y',
      // ④ 배송
      deliveryTemplateCode: selectedShippingTemplate?.naverTemplateNo || undefined,
      deliveryMethod: '택배, 소포, 등기',
      courierCode,
      deliveryFeeType,
      basicDeliveryFee: Number(basicDeliveryFee),
      deliveryPayType: '선결제',
      returnFee: Number(returnFee),
      exchangeFee: Number(exchangeFee),
      conditionalFreeAmount: conditionalFreeAmount ? Number(conditionalFreeAmount) : undefined,
      // ⑤ SEO — notice + AS (template codes → bulk excel columns, #250)
      noticeTemplateCode: noticeTemplateCode || undefined,
      asTemplateCode: asTemplateCode || undefined,
      // #57 근본수정 — API(POST/PUT)는 이미 naver_certification을 받을
      // 준비가 돼 있었음(rev198 조사 확인), 저장 payload에서만 누락.
      naver_certification: naverCertification.trim() || undefined,
      asPhone,
      asGuide,
      // SEO tags → sellerRemark (max 10 tags, comma-separated)
      sellerRemark: seoTags.length > 0 ? seoTags.slice(0, 10).join(',') : undefined,
      // ⑥ 혜택 — discount PC
      discountValue: discountValue ? Number(discountValue) : undefined,
      discountUnit: discountValue ? discountUnit : undefined,
      // ⑥ 혜택 — mobile discount (uses same value as PC by default)
      mobileDiscountValue: discountValue ? String(discountValue) : undefined,
      mobileDiscountUnit: discountValue ? discountUnit : undefined,
      // ⑥ 혜택 — review points (all 4 types + alarm)
      textReviewPoint: Number(textReviewPoint),
      photoReviewPoint: Number(photoReviewPoint),
      monthTextReviewPoint: Number(textReviewPoint),   // same as text review
      monthPhotoReviewPoint: Number(photoReviewPoint), // same as photo review
      alarmReviewPoint: 100,
      // ⑥ 혜택 — other
      installmentMonths: Number(installmentMonths),
      reviewVisible,
    };

    // Shared DB payload for the DRAFT save below (sku/userId handled per-method).
    const excelDraftPayload = {
      name: productName.trim(),
      salePrice: Number(price),
      supplierPrice: Number(supplierPrice) || 0,
      margin: (Number(supplierPrice) > 0 && Number(price) > 0)
        ? Math.round(((Number(price) - Number(supplierPrice)) / Number(price)) * 100)
        : 0,
      supplierId: selectedSupplierId || undefined,
      naverCategoryCode: categoryId || undefined,
      category: [d1, d2, d3, d4].filter(Boolean).join(' > ') || 'uncategorized',
      brand,
      // 2026-06-05 — canonical Naver origin area code keeps its leading zero
      // ('0200037' China); the stripped '200037' triggered register 400.
      originCode,
      taxType,
      // Excel download is a DRAFT (temp-save) flow, not a Naver publish.
      status: 'DRAFT',
      ...shippingFeeTypeField(), // SFS-2
      keywords: aiKeywords.length > 0 ? aiKeywords : undefined,
      tags: seoTags.length > 0 ? seoTags : undefined,
      // COPY-AUTO-2 cache: persist the SEO 훅문구 on DRAFT save too, so re-opening
      // a temp-saved product loads it and skips AI re-generation.
      hookPhrase: seoHook.trim() || undefined,
      // IMAGE-SPLIT (#163) — persist all three image zones on the Excel DRAFT save.
      mainImage: mainImage || undefined,
      images: additionalImagesArr,
      detail_images: detailImagesArr,
      description: description || undefined,
      shipping_template_id: selectedTemplateId || undefined,
      return_care_enabled: returnCareEnabled,
      // 2026-12-09 — same drift-prone fields as the other two save paths.
      importer_name: importerName.trim() ? importerName.trim().slice(0, 100) : null,
      customer_benefit: currentBenefit(),
      // CRAWL_PREFILL_GAP_HANDOFF_2026-09-10 — supplierProductCode must reach
      // the DB for the crawlProductNo auto-link to actually turn on tracking.
      supplier_product_code: supplierProductCode.trim() || undefined,
      ...categoryConfirmFields(),
      // Persist options to BOTH stores so the DRAFT carries options end-to-end.
      ...(buildOptionsPayload() ?? {}),
    };

    try {
      // Run Excel generation and DB save in parallel
      const [excelRes, saveRes] = await Promise.all([
        fetch('/api/naver/excel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ productIds: [], products: [productData] }),
        }),
        // Save product to DB — always save (supplierId optional). IDEMPOTENT:
        // PUT when editing an existing product so the Excel-download DRAFT save
        // never creates a duplicate; POST only on first save.
        (savedProductId
          ? fetch('/api/products', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id: savedProductId, ...excelDraftPayload }),
            })
          : fetch('/api/products', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              // POST adds sku; userId omitted on purpose (literal "default" is
              // not a real DB id — let the API resolve via findFirst fallback).
              body: JSON.stringify({ sku, ...excelDraftPayload }),
            })
        ).catch(() => null),
      ]);

      if (!excelRes.ok) {
        const err = await excelRes.json();
        setError(err.error || '엑셀 생성에 실패했습니다');
        return;
      }

      // If editing an existing product, also update status to ACTIVE
      const editId = searchParams?.get('edit');
      if (editId) {
        fetch(`/api/products/${editId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'ACTIVE' }),
        }).catch(() => null);
      }

      const blob = await excelRes.blob();
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href     = url;
      a.download = `naver_${sku}_${new Date().toISOString().slice(0,10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);

      // D-4: Mark sourcing log as REGISTERED if product came from crawler
      const crawlUrl = searchParams?.get('crawlUrl');
      if (crawlUrl) {
        fetch('/api/crawler/logs', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: decodeURIComponent(crawlUrl), sourcingStatus: 'REGISTERED' }),
        }).catch(() => null);
      }

      // P4 (#223 cleanup): 대체상품 = substitute_info 일원화 — the pre-save
      // product_alternatives write path was removed (dead table). Substitutes
      // are now set via SubstituteEditor (Product.substitute_info) after save.
    } catch (e) {
      setError('네트워크 오류가 발생했습니다');
    }
  };

  return (
    <div className="gd-seed" style={{ minHeight: 'calc(100vh / var(--ui-scale, 1))' }}>
      {/* Sticky header — kkotium design system */}
      <div className="gd-seed-bar">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {/* Flower icon — matches all other pages */}
            <div className="gd-dup-title" style={{ position: 'relative', width: 44, height: 44, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width="44" height="44" viewBox="0 0 44 44" fill="none" style={{ position: 'absolute', top: 0, left: 0 }}>
                {([0,60,120,180,240,300] as number[]).map((deg, i) => { const r=deg*Math.PI/180; const cx=Math.round((22+Math.cos(r)*9.7)*100)/100; const cy=Math.round((22+Math.sin(r)*9.7)*100)/100; return <ellipse key={i} cx={cx} cy={cy} rx={11.9} ry={8.8} transform={`rotate(${deg} ${cx} ${cy})`} fill="#E62310" />; })}
                <circle cx="22" cy="22" r="12.3" fill="#E62310" />
              </svg>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ position: 'relative', zIndex: 1 }}>
                <path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>
              </svg>
            </div>
            <h1 className="font-display gd-dup-title" style={{ fontSize: 16, fontWeight: 900, color: 'var(--gd-ink)', margin: 0 }}>씨앗 심기</h1>
            <span className="gd-dup-title" style={{ color: 'var(--gd-blush)', fontSize: 16, margin: '0 2px' }}>|</span>
            <a href="/products" style={{ fontSize: 12, color: 'var(--gd-ink-62)', textDecoration: 'none' }}>← 목록으로</a>
          </div>
        </div>
        {/* SEED-SAVE C-1 — single save model. Autosave persists DRAFT silently
            (status chip, left); the only explicit save button validates the 6
            required fields and promotes DRAFT→READY ("발행 준비완료 검사"). The old
            임시저장/DB 저장 false dichotomy is gone. Naver 발행 stays in overflow. */}
        <div className="max-w-7xl mx-auto px-4 pb-3" style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
          {/* Autosave status chip (Notion/Linear pattern) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 600, marginRight: 'auto' }}>
            {readinessStatus === 'READY' && saveState !== 'saving' ? (
              <span style={{ display: 'flex', alignItems: 'center', gap: 4, color: 'var(--gd-ink)', background: 'var(--gd-win-stripe)', border: '1px solid var(--gd-ink)', padding: '3px 9px', borderRadius: 999, fontWeight: 800 }}>
                <CheckCircle size={12} /> 발행 준비완료
              </span>
            ) : saveState === 'saving' ? (
              <span style={{ display: 'flex', alignItems: 'center', gap: 5, color: 'var(--gd-ink-62)' }}>
                <Loader size={12} className="animate-spin" /> 저장 중…
              </span>
            ) : saveState === 'error' ? (
              <span style={{ display: 'flex', alignItems: 'center', gap: 4, color: 'var(--gd-red)' }}>
                <AlertCircle size={12} /> 저장 실패 — 변경 시 자동 재시도
              </span>
            ) : draftSavedAt ? (
              <span style={{ display: 'flex', alignItems: 'center', gap: 4, color: 'var(--gd-ink)' }}>
                <CheckCircle size={12} /> 모든 변경사항 저장됨 · {new Date(draftSavedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}
              </span>
            ) : (
              <span style={{ color: 'var(--gd-ink-62)' }}>입력하면 자동 저장됩니다</span>
            )}
          </div>
          {/* B10 (OPERATOR_FEEDBACK_TRIAGE) — autosave is silent; operators asked for
              an explicit "지금 저장했다" button they can press on demand, separate
              from the validate+promote readiness check below. */}
          <button
            type="button"
            onClick={() => saveDraft({ validate: false })}
            disabled={draftBusy}
            className="gd-btn"
          >
            <Save size={14} /> 현재 상태 저장
          </button>
          <button
            type="button"
            onClick={() => saveDraft({ validate: true, promote: true })}
            disabled={draftBusy}
            className={savedNaverProductId ? 'gd-btn' : 'gd-btn gd-btn--red'}
          >
            <CheckCircle size={14} /> 발행 준비완료 검사
          </button>
          {/* NAVER-PARTIAL-SYNC (2026-08-11, 설계 §3-B) — LINKED 상품에만 노출.
              로컬 저장(자동)과 네이버 반영(명시적 트리거)을 분리 — 요청 원문 그대로. */}
          {savedNaverProductId && (
            <button
              type="button"
              onClick={() => void openNaverSyncModal()}
              disabled={naverDirtyFields.length === 0}
              title={naverDirtyFields.length === 0 ? '변경된 내용이 없어요' : `${naverDirtyFields.length}개 필드가 바뀌었어요`}
            className="gd-btn gd-btn--red"
            >
              <RefreshCw size={14} /> 네이버에도 반영{naverDirtyFields.length > 0 ? ` (${naverDirtyFields.length})` : ''}
            </button>
          )}
          {/* Naver publish actions demoted to an overflow menu (#131 save-first). */}
          <OverflowMenu
            ariaLabel="네이버 발행"
            size={36}
            items={[
              {
                key: 'excel',
                label: naverLoading ? '등록 중...' : '네이버 엑셀 다운로드',
                icon: <Download size={14} />,
                onClick: () => handleGenerate(),
              },
              {
                key: 'direct',
                label: naverLoading ? '등록 중...' : '네이버 직접 등록',
                icon: naverLoading ? <RefreshCw size={14} className="animate-spin" /> : <Upload size={14} />,
                onClick: () => { void handleNaverDirect(); },
                disabled: naverLoading,
              },
            ]}
          />
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-6">
        {/* Edit mode banner */}
        {searchParams?.get('edit') && (
          <div style={{ marginBottom: 16, padding: '12px 16px', background: 'var(--gd-blush)', border: '1px solid var(--gd-red)', borderRadius: 0, display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 28, height: 28, background: 'var(--gd-red)', borderRadius: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </div>
            <div>
              <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--gd-red)', margin: 0 }}>상품 수정 모드</p>
              <p style={{ fontSize: 12, color: 'var(--gd-ink-62)', margin: 0 }}>기존 데이터가 입력됐습니다 — 수정 후 엑셀을 다운로드하세요</p>
            </div>
          </div>
        )}
        {/* CRAWL_PREFILL_GAP_HANDOFF_2026-09-10 — crawl-time stock/수수료 reference.
            Both values were sent by every crawl entry point but had no display
            surface here at all, so the seller had nothing to sanity-check against. */}
        {(crawlInventory != null || crawlNaverFeeRate != null) && (
          <div style={{
            display: 'flex', flexWrap: 'wrap', gap: 10, padding: '8px 14px',
            borderRadius: 0, marginBottom: 12, background: 'var(--gd-win-stripe)',
            border: '1px solid var(--gd-ink)', fontSize: 11.5, color: 'var(--gd-ink-62)',
          }}>
            {crawlInventory != null && (
              <span>크롤 시점 재고 <strong>{crawlInventory.toLocaleString()}개</strong> 참고</span>
            )}
            {crawlNaverFeeRate != null && (
              <span>예상 네이버 수수료 <strong>{formatFeeRate(crawlNaverFeeRate)}</strong></span>
            )}
          </div>
        )}
        {/* Prefill banner from crawler */}
        {/* Kkotti supplier auto-mapping banner */}
        {crawlMapBanner && (
          <div style={{
            display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 14px',
            borderRadius: 0, marginBottom: 12,
            background: crawlMapBanner.type === 'matched'
              ? 'linear-gradient(135deg,var(--gd-win-stripe),var(--gd-win-stripe))'
              : 'linear-gradient(135deg,var(--gd-blush),var(--gd-blush))',
            border: `1px solid ${crawlMapBanner.type === 'matched' ? 'var(--gd-ink)' : 'var(--gd-ink)'}`,
          }}>
            <div style={{
              width: 34, height: 34, borderRadius: '50%', flexShrink: 0,
              background: '#FFFFFF',
              border: `1px solid ${crawlMapBanner.type === 'matched' ? 'var(--gd-ink)' : 'var(--gd-ink)'}`,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 11, fontWeight: 800,
              color: crawlMapBanner.type === 'matched' ? 'var(--gd-ink)' : 'var(--gd-red)',
              letterSpacing: '-1px',
            }}>
              {crawlMapBanner.type === 'matched' ? '^w^' : ';ㅅ;'}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              {crawlMapBanner.type === 'matched' ? (
                <>
                  <p style={{ fontSize: 11, fontWeight: 800, color: 'var(--gd-ink)', margin: '0 0 2px' }}>
                    공급사 자동 매핑 완료!
                  </p>
                  <p style={{ fontSize: 11, color: 'var(--gd-ink)', margin: 0, lineHeight: 1.5 }}>
                    판매자 ID <strong>{crawlMapBanner.sellerId}</strong>
                    {crawlMapBanner.sellerNick && ` (${crawlMapBanner.sellerNick})`} →{' '}
                    <strong>{crawlMapBanner.supplierName}</strong> 자동 선택됨.
                    {crawlMapBanner.shipFee !== undefined && ` 배송비 ${crawlMapBanner.shipFee.toLocaleString()}원`}
                    {crawlMapBanner.canMerge === false && ' · 묶음배송 불가'}
                    {crawlMapBanner.canMerge === true && ' · 묶음배송 가능'}
                  </p>
                </>
              ) : (
                <>
                  <p style={{ fontSize: 11, fontWeight: 800, color: 'var(--gd-red)', margin: '0 0 2px' }}>
                    공급사를 찾을 수 없어요
                  </p>
                  <p style={{ fontSize: 11, color: 'var(--gd-red)', margin: '0 0 6px', lineHeight: 1.5 }}>
                    판매자 ID <strong>{crawlMapBanner.sellerId}</strong>
                    {crawlMapBanner.sellerNick && ` (${crawlMapBanner.sellerNick})`}가 등록된 공급사에 없어요.
                    거래처 명단에서 도매꾹 판매자 ID를 입력하거나 새 공급사로 등록해주세요.
                  </p>
                  <a
                    href="/settings/suppliers"
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 4,
                      fontSize: 11, fontWeight: 700, padding: '4px 10px', borderRadius: 0,
                      background: 'var(--gd-red)', color: '#FFFFFF', textDecoration: 'none',
                    }}
                  >
                    거래처 명단에서 등록
                  </a>
                </>
              )}
            </div>
            <button
              onClick={() => setCrawlMapBanner(null)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--gd-ink-62)', flexShrink: 0, padding: 4 }}
            >
              ×
            </button>
          </div>
        )}

        {searchParams?.get('prefill') && (
          <div style={{ marginBottom: 16, padding: '12px 16px', background: 'var(--gd-blush)', border: '1px solid var(--gd-ink)', borderRadius: 0, display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 18 }}>&#x2728;</span>
            <div>
              <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--gd-red)', margin: 0 }}>크롤러에서 데이터가 자동 입력됐습니다</p>
              <p style={{ fontSize: 12, color: 'var(--gd-ink-62)', margin: 0 }}>카테고리 선택 후 나머지 항목을 확인하고 엑셀을 다운로드하세요</p>
            </div>
          </div>
        )}
        {/* PC-A P1: surface category prefill autofill status. Banner shown only
            when crawler prefill produced a non-matching taxonomy or AI fallback
            ran; matched + idle states stay silent to keep the page calm. */}
        {(crawlCatStatus.kind === 'mismatch' || crawlCatStatus.kind === 'autofilling' || crawlCatStatus.kind === 'autofilled' || (crawlCatStatus.kind === 'unconfirmed' && !categoryId) || crawlCatStatus.kind === 'partial' || crawlCatStatus.kind === 'failed') && (
          <div style={{
            marginBottom: 16, padding: '10px 14px', borderRadius: 0,
            display: 'flex', alignItems: 'center', gap: 10,
            background: crawlCatStatus.kind === 'autofilled' ? 'var(--gd-win-stripe)' : (crawlCatStatus.kind === 'failed' || crawlCatStatus.kind === 'unconfirmed') ? 'var(--gd-blush)' : 'var(--gd-blush)',
            border: `1px solid ${crawlCatStatus.kind === 'autofilled' ? 'var(--gd-ink)' : (crawlCatStatus.kind === 'failed' || crawlCatStatus.kind === 'unconfirmed') ? 'var(--gd-red)' : 'var(--gd-red)'}`,
          }}>
            {crawlCatStatus.kind === 'autofilling' ? (
              <Info size={14} style={{ color: 'var(--gd-red)', flexShrink: 0 }} />
            ) : crawlCatStatus.kind === 'autofilled' ? (
              <CheckCircle size={14} style={{ color: 'var(--gd-ink)', flexShrink: 0 }} />
            ) : (crawlCatStatus.kind === 'failed' || crawlCatStatus.kind === 'unconfirmed') ? (
              <AlertTriangle size={14} style={{ color: 'var(--gd-red)', flexShrink: 0 }} />
            ) : (
              <Info size={14} style={{ color: 'var(--gd-red)', flexShrink: 0 }} />
            )}
            <div style={{ fontSize: 12, lineHeight: 1.4, color: 'var(--gd-ink)' }}>
              {crawlCatStatus.kind === 'mismatch' && (
                <>
                  <strong>도매꾹 카테고리({crawlCatStatus.rawD1} &gt; {crawlCatStatus.rawD2} &gt; {crawlCatStatus.rawD3})가 네이버 카테고리와 일치하지 않습니다.</strong>
                  &nbsp;상품명으로 자동 매핑을 시도합니다…
                </>
              )}
              {crawlCatStatus.kind === 'autofilling' && (
                <>상품명으로 네이버 카테고리 자동 매핑 중…</>
              )}
              {crawlCatStatus.kind === 'autofilled' && (
                <>
                  <strong>네이버 카테고리 자동 매핑 완료:</strong>&nbsp;
                  {crawlCatStatus.d1} &gt; {crawlCatStatus.d2} &gt; {crawlCatStatus.d3}
                </>
              )}
              {crawlCatStatus.kind === 'unconfirmed' && (
                <>
                  <strong>자동 추천이 확실하지 않아요.</strong>&nbsp;
                  {categoryCandidates.length > 0 ? '아래 후보에서 골라 주세요.' : '카테고리를 직접 골라 주세요.'}
                </>
              )}
              {crawlCatStatus.kind === 'partial' && (
                <>
                  <strong>대분류/중분류 자동 입력됨:</strong>&nbsp;
                  {crawlCatStatus.d1} &gt; {crawlCatStatus.d2}
                  &nbsp;— 소분류만 선택해주세요.
                </>
              )}
              {crawlCatStatus.kind === 'failed' && (
                <>
                  <strong>자동 매핑 실패:</strong>&nbsp;{crawlCatStatus.reason}. 카테고리를 직접 선택해주세요.
                </>
              )}
            </div>
            <button
              onClick={() => setCrawlCatStatus({ kind: 'idle' })}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--gd-ink-62)', marginLeft: 'auto', padding: 4, flexShrink: 0 }}
              aria-label="닫기"
            >
              ×
            </button>
          </div>
        )}
        {/* B6 (트리아지 2군): /api/category/suggest already returns multiple
            candidates — surface the 1st/2nd choice as selectable chips instead
            of silently applying only suggestions[0]. Selecting a chip re-applies
            D1-D4 and updates the banner text above; never auto-confirms (var(--gd-ink)). */}
        {((crawlCatStatus.kind === 'autofilled' && categoryCandidates.length > 1)
          || (crawlCatStatus.kind === 'unconfirmed' && !categoryId && categoryCandidates.length > 0)) && (
          <div style={{ marginTop: -10, marginBottom: 16, padding: '8px 14px 10px', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11, color: 'var(--gd-ink-62)', flexShrink: 0 }}>
              {crawlCatStatus.kind === 'unconfirmed' ? '후보:' : '다른 후보:'}
            </span>
            {categoryCandidates.map((cand, idx) => {
              const active = crawlCatStatus.kind === 'autofilled'
                && crawlCatStatus.d1 === cand.d1 && crawlCatStatus.d2 === cand.d2 && crawlCatStatus.d3 === cand.d3;
              return (
                <button
                  key={`${cand.d1}>${cand.d2}>${cand.d3}`}
                  type="button"
                  onClick={() => {
                    setD1(cand.d1); setD2(cand.d2); setD3(cand.d3);
                    setD4(cand.d4 ?? '');
                    catPickedRef.current = true;
                    setCrawlCatStatus(crawlCatStatus.kind === 'unconfirmed'
                      ? { kind: 'idle' }
                      : { kind: 'autofilled', d1: cand.d1, d2: cand.d2, d3: cand.d3 });
                  }}
                  style={{
                    fontSize: 11, fontWeight: 700, padding: '5px 10px', borderRadius: 999,
                    border: `1px solid ${active ? 'var(--gd-red)' : 'var(--gd-ink)'}`,
                    background: active ? 'var(--gd-blush)' : '#FFFFFF',
                    color: active ? 'var(--gd-red)' : 'var(--gd-ink-62)',
                    cursor: active ? 'default' : 'pointer',
                  }}
                >
                  {idx === 0 ? '1차' : '2차'}&nbsp;{cand.d1} &gt; {cand.d2} &gt; {cand.d3}
                </button>
              );
            })}
          </div>
        )}
        {/* Sprint 6-A UI Phase 3 — minq>=2 consignment risk banner. */}
        {/* Senior policy: warn only, do not disable submission (seller autonomy). */}
        {crawlMinQuantity >= 2 && (
          <MinQuantityWarningBanner minQuantity={crawlMinQuantity} />
        )}
        {error && <div className="mb-4 bg-[var(--gd-blush)] border border-[var(--gd-red)] text-[var(--gd-red)] px-4 py-3 rounded-none text-sm">{error}</div>}
        {success && !naverResult && <div className="mb-4 bg-white border border-[var(--gd-ink)] text-[var(--gd-ink)] px-4 py-3 rounded-none text-sm">엑셀 파일 생성 완료! 다운로드 폴더를 확인하세요.</div>}
        {naverResult && (
          <div className={`mb-4 px-4 py-3 rounded-none text-sm border flex items-start gap-2 ${
            naverResult.ok
              ? 'bg-white border-[var(--gd-ink)] text-[var(--gd-ink)]'
              : 'bg-[var(--gd-blush)] border-[var(--gd-red)] text-[var(--gd-red)]'
          }`}>
            <span className="text-base shrink-0">{naverResult.ok ? <CheckCircle size={14} style={{color:'var(--gd-ink)'}}/> : <XCircle size={14} style={{color:'var(--gd-red)'}}/>}</span>
            <div>
              <p className="font-bold">{naverResult.ok ? '네이버 직접 등록 성공!' : '네이버 등록 실패'}</p>
              <p className="mt-0.5 text-xs opacity-80">{naverResult.message}</p>
            </div>
            <button onClick={() => setNaverResult(null)} className="ml-auto shrink-0 opacity-50 hover:opacity-100 text-lg leading-none">×</button>
          </div>
        )}

        {/* Tab navigation — drawn as the step bar; still switches tabs */}
        <nav className="gd-seed-steps" aria-label="등록 단계">
          {([
                { key: 'seo', label: '검색최적화', Icon: Search },
                { key: 'basic', label: '기본 정보', Icon: Package },
                { key: 'image', label: '이미지', Icon: ImageIcon },
                { key: 'shipping', label: '배송 정책', Icon: Truck },
              ] as const).map(tab => {
                // D-5: Tab completeness check — C-PLANT-4TAB: 카테고리·상품명·키워드 now
                // live on SEO; option-completeness folded into 기본 정보.
                const tabDone: Record<string, boolean> = {
                  seo: !!categoryId && productName.trim().length >= 10 && (aiKeywords.length >= 2 || seoTags.length >= 1),
                  basic: !!price && Number(price) > 0 && (optionType === 'NONE' || optionRows.some(r => r.value.trim().length > 0)),
                  image: !!mainImage.trim(),
                  shipping: (!!selectedShippingTemplate || !!selectedTemplateId) && !!originCode,
                };
                const done = tabDone[tab.key] ?? false;
                const isActive = activeTab === tab.key;
                return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key as typeof activeTab)}
                  aria-current={isActive ? 'step' : undefined}
                  className={`gd-seed-stp${isActive ? ' is-now' : done ? ' is-done' : ''}`}
                >
                  <i aria-hidden="true" />
                  <tab.Icon size={15} />
                  {tab.label}
                </button>
                );
              })}
          <span className="gd-seed-prog" title={progressItems.filter(p => !p.done).map(p => p.label).join(', ')}>
            {progressDone} / {progressItems.length} 완료
          </span>
        </nav>

        {/* Below 1024px (the mobile shell) the two columns stack; side by side they clip. */}
        <div className="flex flex-col items-stretch gap-6 lg:grid lg:grid-cols-12 lg:items-start lg:gap-[28px]">

          {/* C-11: Left input panel 60% with tab navigation */}
          <div className="gd-seed-sheet min-w-0 lg:col-span-8">
            <div className="space-y-4">

            {/* C-PLANT-4TAB — SEO tab now leads: 카테고리 + (editable) 상품명 +
                키워드/태그/훅. 상품명 was lifted out of the 기본 정보 RSection so the
                product name lives EXACTLY ONCE, here, editable. */}
            {activeTab === 'seo' && (<>
            {/* ① Category — search tab + drill-down tab */}
            <RSection icon={<FolderTree size={15}/>} title="카테고리" badge={catTab === 'search' ? '검색' : '4단계선택'}>
              <div className="flex gap-1 p-1 bg-[var(--gd-blush)] rounded-none">
                {(['drill','search'] as const).map(tab => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setCatTab(tab)}
                    className={`flex-1 py-2 rounded-none text-sm font-medium transition-all ${
                      catTab === tab ? 'bg-white shadow-sm text-[var(--gd-ink)]' : 'text-[var(--gd-ink-62)] hover:text-[var(--gd-ink-62)]'
                    }`}
                  >
                    {tab === 'search' ? '검색으로 선택' : '4단계 선택'}
                  </button>
                ))}
              </div>

              {catTab === 'search' && (
                <div className="space-y-2">
                  <div className="relative">
                    <input
                      ref={catInputRef}
                      className={inp}
                      value={catQuery}
                      onChange={e => { setCatQuery(e.target.value); setCatOpen(true); }}
                      onFocus={() => { if (catResults.length) setCatOpen(true); }}
                      onKeyDown={e => {
                        if (!catOpen || !catResults.length) return;
                        if (e.key === 'ArrowDown') { e.preventDefault(); setCatActiveIdx(i => Math.min(i + 1, catResults.length - 1)); }
                        else if (e.key === 'ArrowUp') { e.preventDefault(); setCatActiveIdx(i => Math.max(i - 1, 0)); }
                        else if (e.key === 'Enter') { e.preventDefault(); commitCategory(catResults[catActiveIdx]); }
                        else if (e.key === 'Escape') { setCatOpen(false); }
                      }}
                      onBlur={() => setTimeout(() => setCatOpen(false), 150)}
                      placeholder="카테고리 이름 입력 — 예) 이불, 소파, 양말"
                      autoComplete="off"
                    />
                    {catQuery && (
                      <button
                        type="button"
                        onClick={() => { setCatQuery(''); setCatResults([]); catInputRef.current?.focus(); }}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--gd-ink-62)] hover:text-[var(--gd-ink-62)] text-lg leading-none"
                      >
                        x
                      </button>
                    )}

                    <ElevatedDropdown anchorRef={catInputRef} open={catOpen && catResults.length > 0}>
                      <div
                        className="bg-white border border-[var(--gd-ink)] rounded-none shadow-none max-h-64 overflow-y-auto"
                        onMouseDown={e => e.preventDefault()}
                      >
                        {catResults.map((r, idx) => {
                          const q = deferredCatQuery.trim().toLowerCase();
                          const leaf = (r.depth4 || r.depth3);
                          const leafLower = leaf.toLowerCase();
                          const hi = q ? leafLower.indexOf(q) : -1;
                          return (
                            <button
                              key={r.categoryId}
                              type="button"
                              onClick={() => commitCategory(r)}
                              onMouseEnter={() => setCatActiveIdx(idx)}
                              className={`w-full text-left px-4 py-2.5 transition-colors border-b border-[var(--gd-win-rule)] last:border-0 ${
                                idx === catActiveIdx ? 'bg-[var(--gd-blush)]' : 'hover:bg-[var(--gd-win-stripe)]'
                              }`}
                            >
                              <div className="text-sm font-medium text-[var(--gd-ink)]">
                                {hi >= 0 ? (
                                  <>
                                    {leaf.slice(0, hi)}
                                    <mark className="bg-[var(--gd-pink-mid)] text-[var(--gd-red)] rounded-none px-0.5">{leaf.slice(hi, hi + q.length)}</mark>
                                    {leaf.slice(hi + q.length)}
                                  </>
                                ) : leaf}
                              </div>
                              <div className="text-xs text-[var(--gd-ink-62)] mt-0.5">{r.depth1} &gt; {r.depth2}{r.depth3 ? ` > ${r.depth3}` : ''}</div>
                            </button>
                          );
                        })}
                      </div>
                    </ElevatedDropdown>

                    <ElevatedDropdown anchorRef={catInputRef} open={catOpen && !!catQuery && catResults.length === 0 && deferredCatQuery === catQuery}>
                      <div
                        className="bg-white border border-[var(--gd-ink)] rounded-none shadow-none px-4 py-3 text-sm text-[var(--gd-ink-62)]"
                        onMouseDown={e => e.preventDefault()}
                      >
                        일치하는 카테고리가 없습니다. 4단계 선택으로 직접 찾아보세요.
                      </div>
                    </ElevatedDropdown>
                  </div>
                </div>
              )}

              {catTab === 'drill' && (
                <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-x-[22px] gap-y-[18px]">
                  <Field label="대분류" required>
                    <select className={sel} value={d1} onChange={e => handleD1(e.target.value)}>
                      <option value="">선택</option>
                      {getDepth1List().map(v => <option key={v}>{v}</option>)}
                    </select>
                  </Field>
                  <Field label="중분류" required>
                    <select className={sel} value={d2} onChange={e => handleD2(e.target.value)} disabled={!d1}>
                      <option value="">선택</option>
                      {d1 && getDepth2List(d1).map(v => <option key={v}>{v}</option>)}
                    </select>
                  </Field>
                  <Field label="소분류" required>
                    <select className={sel} value={d3} onChange={e => handleD3(e.target.value)} disabled={!d2}>
                      <option value="">선택</option>
                      {d2 && getDepth3List(d1, d2).map(v => <option key={v}>{v}</option>)}
                    </select>
                  </Field>
                  {d4List.length > 0 && (
                    <Field label="세분류" required>
                      <select className={sel} value={d4} onChange={e => { catPickedRef.current = true; setD4(e.target.value); }}>
                        <option value="">선택</option>
                        {d4List.map(v => <option key={v}>{v}</option>)}
                      </select>
                    </Field>
                  )}
                </div>
              )}

              {categoryId && (
                <p className="text-xs text-[var(--gd-ink)] font-medium bg-white px-3 py-2 rounded-none">
                  ✓ 카테고리코드: <strong>{categoryId}</strong>
                </p>
              )}
            </RSection>

            {/* ② (검색최적화) 상품명 — single editable source of the product name.
                Moved out of the 기본 정보 RSection so it appears EXACTLY ONCE. */}
            <RSection icon={<Type size={15}/>} title="상품명">
              <Field label="상품명" required hint="최대 100자 · 키워드 포함 권장 (25~50자 최적)">
                <div className="flex gap-2">
                  <input className={`${inp} flex-1`} value={productName} onChange={e => setProductName(e.target.value)}
                    placeholder="예) 꽃틔움 프리미엄 코튼 이불 세트" maxLength={100} />
                  {/* Category auto-suggest button */}
                  {productName.trim().length >= 4 && !categoryId && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await fetch('/api/category/suggest', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              productName: productName.trim(),
                              productId: searchParams?.get('edit') || undefined,
                            }),
                          });
                          const data = await res.json();
                          if (data.success && data.needsConfirmation) {
                            // Select nothing: list the candidates and open search.
                            const list: Array<{ d1: string; d2: string; d3: string; d4?: string }> = data.candidates ?? [];
                            setCategoryCandidates(list.filter(c => c.d3 && getCategoryId(c.d1, c.d2, c.d3, c.d4 ?? '')).slice(0, 3));
                            setCrawlCatStatus({ kind: 'unconfirmed' });
                            setCatTab('search');
                          } else if (data.success && data.suggestions?.length > 0) {
                            const top = data.suggestions[0];
                            catPickedRef.current = false;
                            setD1(top.d1); setD2(top.d2); setD3(top.d3);
                            if (top.d4) setD4(top.d4);
                            setCatTab('drill');
                          } else {
                            setError('카테고리 자동 매핑 실패 — 상품명에 카테고리 키워드가 없습니다. 직접 선택해주세요.');
                          }
                        } catch {
                          setError('카테고리 추천 오류');
                        }
                      }}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 4,
                        padding: '0 12px', background: 'var(--gd-blush)', color: 'var(--gd-red)',
                        border: '1px solid var(--gd-ink)', borderRadius: 0,
                        fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0,
                      }}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#E62310" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
                      </svg>
                      카테고리 자동 추천
                    </button>
                  )}
                </div>
                {/* B5 (트리아지 2군): 실시간 글자수 카운터 — 네이버 권장 25~50자
                    기준 초록/노랑/빨강. ProductNameDiagnostics의 '글자 수' 체크는
                    다른 체크들 사이에 묻혀 한눈에 안 들어와서, 입력창 바로 아래에
                    독립 배지로 노출(순수 UI, 엔진 호출 없음). */}
                {productName.length > 0 && (() => {
                  const len = productName.length;
                  const tone = (len >= 25 && len <= 50)
                    ? { color: 'var(--gd-ink)', bg: 'var(--gd-win-stripe)', label: '권장 길이예요' }
                    : ((len >= 15 && len < 25) || (len > 50 && len <= 65))
                      ? { color: 'var(--gd-red)', bg: 'var(--gd-blush)', label: len < 25 ? '조금 더 써도 좋아요' : '조금 줄이면 좋아요' }
                      : { color: 'var(--gd-red)', bg: 'var(--gd-blush)', label: len < 15 ? '너무 짧아요' : '너무 길어요' };
                  return (
                    <div style={{
                      display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 6,
                      padding: '3px 9px', borderRadius: 999,
                      background: tone.bg, color: tone.color,
                      fontSize: 11, fontWeight: 700, fontVariantNumeric: 'tabular-nums',
                    }}>
                      <span>{len}자</span>
                      <span style={{ opacity: 0.5 }}>·</span>
                      <span>{tone.label}</span>
                      <span style={{ opacity: 0.6, fontWeight: 500 }}>(권장 25~50자)</span>
                    </div>
                  );
                })()}
                {/* NAME-DIAG-1 (#151): unified live 상품명 진단 + 1클릭 수정.
                    ctx = category path + 황금키워드/셀러태그 + brand. Absorbs the
                    old length readout, grade badge, and NameRulesPanel. */}
                <ProductNameDiagnostics
                  name={productName}
                  ctx={{
                    categoryPath: [d1, d2, d3, d4].filter(Boolean).join(' > ') || undefined,
                    keywords: [...aiKeywords, ...seoTags],
                    brand: brand || undefined,
                  }}
                  onApplyFix={setProductName}
                />
              </Field>
            </RSection>
            </>)}

            {/* C-PLANT-4TAB — 기본 정보 tab: pricing/platform/supplier (상품명 lifted to
                검색최적화) + option system + 브랜드/원산지/수입사. */}
            {activeTab === 'basic' && (<>
            {/* ② 기본 정보 + AI 키워드 (상품명은 검색최적화 탭으로 이동) */}
            {/* P1-a.2 reorder — identity-first: 가격 → 플랫폼·공급사 → 상품코드 →
                브랜드·원산지·수입사 → 대체상품 → 옵션 (OptionManager LAST). The
                bundled 기본 정보 card was split into focused USection blocks;
                fields/handlers/bindings are unchanged (var(--gd-ink)). */}
            <USection icon={<Coins size={15}/>} title="가격">
              {/* Price block — sale price + instant discount inline (Naver order) */}
              <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-x-[22px] gap-y-[18px]">
                <Field label="판매가" required>
                  <NumberInput className={inp} value={Number(price) || 0} onChange={v => setPrice(String(v))} placeholder="0" min={0} />
                  {/* G5: kkotti recommended sale price hint (net-margin transparency). */}
                  {Number(supplierPrice) > 0 && (() => {
                    const recommended = calcPrefillSalePrice(Number(supplierPrice), crawlShipFee, sellerGrade);
                    return (
                      <div className="mt-1.5 space-y-0.5">
                        <p className="text-xs font-semibold text-[var(--gd-red)]">
                          {productsNewStrings.priceHint.recommendedLabel.replace(
                            '{price}',
                            recommended.toLocaleString(),
                          )}
                        </p>
                        <p className="text-[11px] leading-snug text-[var(--gd-ink-62)]">
                          {productsNewStrings.priceHint.recommendedNote}
                        </p>
                      </div>
                    );
                  })()}
                </Field>
                <div className="space-y-1.5">
                  <div className="flex gap-2">
                    <div className="flex-1">
                      <Field label="즉시할인" hint="네이버 기본할인">
                        <NumberInput className={inp} value={Number(discountValue) || 0}
                          onChange={v => setDiscountValue(String(v))} placeholder="0" min={0} />
                      </Field>
                    </div>
                    <div className="w-24">
                      <Field label="단위">
                        <select className={sel} value={discountUnit} onChange={e => setDiscountUnit(e.target.value)}>
                          <option value="%">%</option>
                          <option value="원">원</option>
                        </select>
                      </Field>
                    </div>
                  </div>
                  {discountValue && Number(discountValue) > 0 && Number(price) > 0 && (
                    <div className="px-2.5 py-1.5 bg-[var(--gd-blush)] border border-[var(--gd-ink)] rounded-none text-xs flex items-center gap-1.5">
                      <span className="text-[var(--gd-red)]">할인후</span>
                      <span className="text-[var(--gd-red)] font-bold">
                        {discountUnit === '%'
                          ? `${Math.round(Number(price) * (1 - Number(discountValue) / 100)).toLocaleString()}원`
                          : `${Math.max(Number(price) - Number(discountValue), 0).toLocaleString()}원`}
                      </span>
                      <span className="text-[var(--gd-ink-62)] ml-auto">{discountValue}{discountUnit} DC</span>
                    </div>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-x-[22px] gap-y-[18px]">
                <Field label="공급가 (도매가)" hint="마진 계산에 사용">
                  <NumberInput className={inp} value={Number(supplierPrice) || 0} onChange={v => setSupplierPrice(String(v))} placeholder="0" min={0} />
                </Field>
                <Field label="재고수량">
                  <NumberInput className={inp} value={Number(stock) || 0} onChange={v => setStock(String(v))} min={0} />
                </Field>
                <Field label="부가세">
                  <select className={sel} value={taxType} onChange={e => setTaxType(e.target.value)}>
                    {TAX_TYPES.map(t => <option key={t.code} value={t.code}>{t.label}</option>)}
                  </select>
                </Field>
              </div>
            </USection>

            <USection icon={<Store size={15}/>} title="플랫폼 · 공급사">
              {/* Platform + Supplier — side by side grid */}
              <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-x-[22px] gap-y-[18px]">

                {/* Platform */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-sm font-medium text-[var(--gd-ink)]">플랫폼</label>
                    <button type="button" onClick={openPlatformAdd}
                      className="flex items-center gap-0.5 text-xs text-[var(--gd-red)] hover:text-[var(--gd-red)] font-medium transition">
                      <span className="text-base leading-none">+</span> 추가
                    </button>
                  </div>
                  <PlatformPicker
                    platforms={platforms}
                    selectedId={selectedPlatformId}
                    onChange={id => {
                      setSelectedPlatformId(id);
                      // Re-gen SKU when platform changes and supplier product code is filled
                      if (supplierProductCode.trim()) {
                        const plat = platforms.find(p => p.id === id);
                        const sup  = suppliers.find(s => s.id === selectedSupplierId);
                        let prefix: string;
                        if (plat && sup?.abbr)  prefix = `${plat.code}-${sup.abbr}`;
                        else if (plat && sup)   prefix = `${plat.code}-${sup.code.split('-').pop() ?? sup.code}`;
                        else if (plat)          prefix = plat.code;
                        else if (sup?.abbr)     prefix = sup.abbr;
                        else if (sup)           prefix = sup.code.toUpperCase();
                        else                   prefix = 'KKT';
                        setSellerCode(`${prefix}-${supplierProductCode.trim().toUpperCase()}`);
                      }
                      commitSupplier('');
                    }}
                    placeholder="플랫폼 선택"
                  />
                  {selectedPlatformId && (() => {
                    const plat = platforms.find(p => p.id === selectedPlatformId);
                    if (!plat) return null;
                    return (
                      <div className="flex items-center gap-1 mt-1.5">
                        <span className="text-xs text-[var(--gd-ink-62)] flex-1 truncate">{plat.name}</span>
                        {/* #137 — secondary actions collapsed into the shared portal kebab */}
                        <OverflowMenu
                          ariaLabel="플랫폼 관리"
                          size={26}
                          items={[
                            { key: 'edit', label: '수정', icon: <Pencil size={14} />, onClick: () => openPlatformEdit(plat) },
                            { key: 'delete', label: '삭제', icon: <Trash2 size={14} />, onClick: () => deleteQuickPlatform(plat.id, plat.name), danger: true },
                          ]}
                        />
                      </div>
                    );
                  })()}
                </div>

                {/* Supplier */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-sm font-medium text-[var(--gd-ink)]">공급사</label>
                    <button type="button" onClick={openSupplierAdd}
                      className="flex items-center gap-0.5 text-xs text-[var(--gd-red)] hover:text-[var(--gd-red)] font-medium transition">
                      <span className="text-base leading-none">+</span> 추가
                    </button>
                  </div>
                  <SupplierPicker
                    suppliers={suppliers}
                    selectedId={selectedSupplierId}
                    onChange={commitSupplier}
                    selectedPlatform={platforms.find(p => p.id === selectedPlatformId) ?? null}
                    placeholder="공급사 선택"
                  />
                  {selectedSupplierId && (() => {
                    const sup = suppliers.find(s => s.id === selectedSupplierId);
                    if (!sup) return null;
                    return (
                      <div className="flex items-center gap-1 mt-1.5">
                        <span className="text-xs text-[var(--gd-ink-62)] flex-1 truncate">{sup.name}{sup.abbr ? ` (${sup.abbr})` : ''}</span>
                        {/* #137 — secondary actions collapsed into the shared portal kebab */}
                        <OverflowMenu
                          ariaLabel="공급사 관리"
                          size={26}
                          items={[
                            { key: 'edit', label: '수정', icon: <Pencil size={14} />, onClick: () => openSupplierEdit(sup) },
                            { key: 'delete', label: '삭제', icon: <Trash2 size={14} />, onClick: () => deleteQuickSupplier(sup.id, sup.name), danger: true },
                          ]}
                        />
                      </div>
                    );
                  })()}
                  {!selectedSupplierId && <p className="mt-1 text-xs text-[var(--gd-ink-62)]">선택 시 배송 자동 적용</p>}
                </div>

              </div>
            </USection>

            <USection icon={<Hash size={15}/>} title="상품코드">
              <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-x-[22px] gap-y-[18px]">
                <Field label="공급사 상품코드" hint="입력 시 SKU 자동 생성">
                  <input className={inp} value={supplierProductCode}
                    onChange={e => handleSupplierProductCode(e.target.value)}
                    placeholder="예) 12345" />
                </Field>
                <Field label="판매자 상품코드 (SKU)" hint="자동생성 · 직접 수정 가능">
                  <div className="relative">
                    <input
                      className={inp + ' bg-[var(--gd-win-stripe)] pr-24'}
                      value={sellerCode}
                      onChange={e => { setSellerCode(e.target.value); checkSkuAvailability(e.target.value); }}
                      placeholder="KKT-20260304-A3F7"
                    />
                    {skuStatus !== 'idle' && (
                      <span className={`absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold px-2 py-0.5 rounded-full pointer-events-none ${
                        skuStatus === 'checking' ? 'bg-[var(--gd-blush)] text-[var(--gd-ink-62)]' :
                        skuStatus === 'available' ? 'bg-white text-[var(--gd-ink)]' :
                        'bg-[var(--gd-blush)] text-[var(--gd-red)]'
                      }`}>
                        {skuStatus === 'checking' ? '확인 중' :
                         skuStatus === 'available' ? '사용 가능' :
                         '중복'}
                      </span>
                    )}
                  </div>
                  {skuStatus === 'taken' && (
                    <p className="mt-1 text-xs text-[var(--gd-red)] font-medium">이미 등록된 상품코드 (SKU)입니다. 다른 코드를 사용해주세요.</p>
                  )}
                </Field>
              </div>
            </USection>

            <div className="space-y-2">
              {/* D1 Brand / Origin / Importer */}
              <DSection icon={<Tag size={14}/>} title="브랜드 / 원산지 / 수입사" summary={`${brand} · ${selectedOrigin?.label ?? originCode}`}>
                <Field label="브랜드">
                  <input className={inp} value={brand} onChange={e => setBrand(e.target.value)} />
                </Field>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-x-[22px] gap-y-[18px]">
                  {/* Origin combobox: display/query separated, keyboard nav, no blur-race */}
                  <Field label="원산지 검색" hint="국가명·지역명 입력 또는 방향키 선택">
                    <div className="relative">
                      <input
                        ref={originInputRef}
                        className={inp}
                        value={originOpen ? originQuery : (selectedOrigin?.label ?? '')}
                        onChange={e => { setOriginQuery(e.target.value); setOriginOpen(true); setOriginActiveIdx(0); }}
                        onFocus={() => setOriginOpen(true)}
                        onKeyDown={e => {
                          if (!originOpen) { if (e.key === 'ArrowDown' || e.key === 'Enter') setOriginOpen(true); return; }
                          if (e.key === 'ArrowDown') { e.preventDefault(); setOriginActiveIdx(i => Math.min(i + 1, originCandidates.length - 1)); }
                          else if (e.key === 'ArrowUp') { e.preventDefault(); setOriginActiveIdx(i => Math.max(i - 1, 0)); }
                          else if (e.key === 'Enter') { e.preventDefault(); const t = originCandidates[originActiveIdx]; if (t) commitOrigin(t.code); }
                          else if (e.key === 'Escape') { setOriginOpen(false); setOriginQuery(''); }
                        }}
                        onBlur={() => { setTimeout(() => setOriginOpen(false), 150); }}
                        placeholder="예: 중국, 국내산, 경기"
                        autoComplete="off"
                      />
                      <ElevatedDropdown anchorRef={originInputRef} open={originOpen && originCandidates.length > 0}>
                        <div
                          ref={originListRef}
                          className="bg-white border border-[var(--gd-ink)] rounded-none shadow-none max-h-56 overflow-y-auto"
                          onMouseDown={e => e.preventDefault()}
                        >
                          {originCandidates.map((o, idx) => {
                            const isActive = idx === originActiveIdx;
                            const isSelected = o.code === originCode;
                            const q = deferredOriginQuery.trim().toLowerCase();
                            const label = o.label;
                            const hi = q ? label.toLowerCase().indexOf(q) : -1;
                            return (
                              <button
                                key={o.code}
                                type="button"
                                onClick={() => commitOrigin(o.code)}
                                onMouseEnter={() => setOriginActiveIdx(idx)}
                                className={`w-full text-left px-3 py-2 text-sm flex items-center justify-between transition-colors ${
                                  isActive ? 'bg-[var(--gd-blush)]' : 'hover:bg-[var(--gd-win-stripe)]'
                                }`}
                              >
                                <span className={isSelected ? 'text-[var(--gd-red)] font-semibold' : 'text-[var(--gd-ink)]'}>
                                  {hi >= 0 ? (
                                    <>
                                      {label.slice(0, hi)}
                                      <mark className="bg-[var(--gd-pink-mid)] text-[var(--gd-red)] rounded-none">{label.slice(hi, hi + q.length)}</mark>
                                      {label.slice(hi + q.length)}
                                    </>
                                  ) : label}
                                </span>
                                <span className={`text-xs ml-2 shrink-0 px-1.5 py-0.5 rounded-none ${Number(o.code) >= 200000 ? 'bg-[var(--gd-blush)] text-[var(--gd-red)]' : Number(o.code) <= 17 ? 'bg-white text-[var(--gd-ink)]' : 'bg-[var(--gd-win-stripe)] text-[var(--gd-ink-62)]'}`}>
                                  {Number(o.code) >= 200000 ? '\uc218\uc785\uc0b0' : ['0','3','4','5'].includes(o.code) ? '\ud2b9\uc218' : '\uad6d\ub0b4\uc0b0'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </ElevatedDropdown>
                    </div>
                    {selectedOrigin && (
                      <p className="mt-1 text-xs text-[var(--gd-ink-62)]">
                        <span className="font-medium text-[var(--gd-ink)]">{selectedOrigin.label}</span>
                        <span className="text-[var(--gd-ink-62)] ml-1">({selectedOrigin.code})</span>
                        {isImporter && <span className="ml-1.5 text-[var(--gd-red)] font-medium">수입산</span>}
                      </p>
                    )}
                  </Field>
                  <Field
                    label="수입사"
                    hint={isImporter ? '수입산 선택 시 필수 입력' : '국내산은 입력 불필요'}
                  >
                    <input
                      className={`${inp} ${isImporter ? 'border-[var(--gd-red)] ring-1 ring-[var(--gd-ink)]' : 'opacity-40 cursor-not-allowed'}`}
                      value={importerName}
                      onChange={e => setImporterName(e.target.value)}
                      placeholder={isImporter ? '수입사명 입력 (필수)' : '해당없음'}
                      disabled={!isImporter}
                    />
                    {isImporter && !importerName.trim() && (
                      <p className="mt-1 text-xs text-[var(--gd-red)] font-medium">수입산 상품은 수입사 입력 필수</p>
                    )}
                    {isImporter && importerName.trim() && (
                      <p className="mt-1 text-xs text-[var(--gd-ink)]">입력 완료</p>
                    )}
                  </Field>
                </div>
              </DSection>
            </div>{/* brand/origin defaults end */}

            {/* §4-A 단위가격 unitCapacity (2026-04-29 필수 · 대상 카테고리에서 발행 차단 게이트) */}
            {(() => {
              const policy = classifyUnitPricePolicy(getCategoryId(d1, d2, d3, d4));
              const isMandatory = policy.eligibility === 'mandatory';
              const isOptional  = policy.eligibility === 'optional';
              // 대상 아닌 카테고리는 완전히 접혀 있어야 함 (isMandatory === false && !unitPriceYn ⇒ 축약).
              // 대상 카테고리이거나 이미 사용중이면 4필드 노출.
              const showFields = isMandatory || unitPriceYn;
              return (
                <USection
                  icon={<Coins size={15}/>}
                  title="단위가격"
                  meta={isMandatory
                    ? <span className="text-[11px] px-1.5 py-0.5 rounded-none bg-[var(--gd-blush)] text-[var(--gd-red)] border border-[var(--gd-ink)]">필수</span>
                    : <span className="text-[11px] text-[var(--gd-ink-62)]">{isOptional ? '권장' : '카테고리 미지정'}</span>}
                >
                  <div className="text-[11px] leading-relaxed text-[var(--gd-ink-62)]">
                    {isMandatory
                      ? `${policy.d1}${policy.d2 ? ' > ' + policy.d2 : ''} 카테고리는 단위가격 표시가 필수입니다 — 4필드를 채우지 않으면 등록·수정이 거부됩니다.`
                      : isOptional
                        ? '이 카테고리는 단위가격 표시 대상이 아닙니다. 필요 시 사용(Y)으로 켜세요.'
                        : '카테고리를 먼저 선택하세요 — 대상 카테고리 여부는 카테고리로 판정합니다.'}
                  </div>
                  <div className="flex gap-3 items-center">
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={unitPriceYn}
                        onChange={e => setUnitPriceYn(e.target.checked)}
                        disabled={isMandatory /* 대상 카테고리는 무조건 Y — 스토리지엔 저장되지만 UI로 해제 불가 */}
                      />
                      <span className="font-medium">단위가격 사용 (Y)</span>
                    </label>
                    {isMandatory && !unitPriceYn && (
                      <button
                        type="button"
                        onClick={() => setUnitPriceYn(true)}
                        className="text-xs text-[var(--gd-red)] hover:text-[var(--gd-red)] underline"
                      >
                        자동 활성화
                      </button>
                    )}
                  </div>
                  {showFields && (
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-x-[22px] gap-y-[18px]">
                      <Field label="총량" hint="예: 500 (g/ml)" required={isMandatory}>
                        <input className={inp} type="number" min={0} step="any"
                          value={unitTotalCapacity}
                          onChange={e => setUnitTotalCapacity(e.target.value)}
                          placeholder="500" />
                      </Field>
                      <Field label="단위 기준량" hint="예: 100 (100g당)" required={isMandatory}>
                        <input className={inp} type="number" min={0} step="any"
                          value={unitCapacity}
                          onChange={e => setUnitCapacity(e.target.value)}
                          placeholder="100" />
                      </Field>
                      <Field label="표시 단위" hint="g / ml / 개 등" required={isMandatory}>
                        <select className={sel}
                          value={unitIndicationUnit}
                          onChange={e => setUnitIndicationUnit(e.target.value)}>
                          <option value="">선택</option>
                          {UNIT_INDICATION_UNITS.map(u => (
                            <option key={u} value={u}>{u}</option>
                          ))}
                        </select>
                      </Field>
                    </div>
                  )}
                </USection>
              );
            })()}

            {/* ③ Option system — folded into 기본 정보 (standalone option tab removed) */}
            <RSection icon={<Layers size={15}/>} title="옵션" badge={optionType === 'NONE' ? '옵션없음' : optionType === 'COMBINATION' ? '조합형' : optionType === 'SINGLE' ? '단독형' : '직접입력형'}>
              {/* Type radio */}
              <div className="flex gap-2 flex-wrap">
                {(['NONE','COMBINATION','SINGLE','DIRECT'] as const).map(t => {
                  const labels: Record<string, string> = { NONE: '옵션없음', COMBINATION: '조합형', SINGLE: '단독형', DIRECT: '직접입력형' };
                  const descs: Record<string, string> = { NONE: '', COMBINATION: 'N×M 교차조합', SINGLE: '평면 나열', DIRECT: '구매자 직접입력' };
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setOptionType(t)}
                      className={`flex-1 min-w-[100px] px-3 py-2.5 rounded-none border text-sm font-medium transition-all ${
                        optionType === t
                          ? 'border-[var(--gd-ink)] bg-white text-[var(--gd-ink)] shadow-sm'
                          : 'border-[var(--gd-ink)] text-[var(--gd-ink-62)] hover:border-[var(--gd-ink)]'
                      }`}
                    >
                      <div>{labels[t]}</div>
                      {descs[t] && <div className="text-xs font-normal opacity-60 mt-0.5">{descs[t]}</div>}
                    </button>
                  );
                })}
              </div>

              {optionType === 'NONE' && (
                <p className="text-xs text-[var(--gd-ink-62)] py-2">옵션 없이 단일 상품으로 등록됩니다.</p>
              )}

              {(optionType === 'COMBINATION' || optionType === 'SINGLE') && (
                <>
                  {/* Option name + values + per-value price (Naver spec) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-[var(--gd-ink-62)] uppercase tracking-wide">옵션명 + 값 + 옵션가 입력</label>
                      {optionType === 'COMBINATION' && (
                        <span className="text-xs text-[var(--gd-ink-62)] bg-[var(--gd-blush)] px-2 py-0.5 rounded-full">
                          조합형: 옵션가는 각 옵션명별 값에 추가금 입력
                        </span>
                      )}
                    </div>
                    {optionNames.map((name, ni) => {
                      const vals = (optionValueInputs[ni] || '').split(',').map(v => v.trim()).filter(Boolean);
                      return (
                        <div key={ni} className="border border-[var(--gd-ink)] rounded-none p-3 space-y-2 bg-[var(--gd-win-stripe)]">
                          {/* Row: option name label + add/remove */}
                          <div className="flex gap-2 items-center">
                            <span className="text-xs font-semibold text-[var(--gd-ink-62)] w-16 shrink-0">옵션명 {ni + 1}</span>
                            <input
                              className={`${inp} flex-1`}
                              value={name}
                              onChange={e => setOptionNames(prev => prev.map((n, i) => i === ni ? e.target.value : n))}
                              placeholder={['상선 (예: 색상)', '차등 (예: 사이즈)', '차등 (예: 기종)'][ni]}
                            />
                            {optionNames.length > 1 && (
                              <button type="button" onClick={() => { setOptionNames(p => p.filter((_,i)=>i!==ni)); setOptionValueInputs(p => p.filter((_,i)=>i!==ni)); }}
                                className="shrink-0 px-2 py-1 text-[var(--gd-red)] hover:text-[var(--gd-red)] text-sm">
                                x
                              </button>
                            )}
                          </div>
                          {/* Values input: comma-separated */}
                          <div className="flex gap-2 items-center">
                            <span className="text-xs text-[var(--gd-ink-62)] w-16 shrink-0">값 (콤마)</span>
                            <input
                              className={`${inp} flex-1 text-sm`}
                              value={optionValueInputs[ni]}
                              onChange={e => setOptionValueInputs(prev => prev.map((v, i) => i === ni ? e.target.value : v))}
                              placeholder="빨강,노랑,파랑 (콤마 구분)"
                            />
                          </div>
                          {/* COMBINATION only: price/stock entered in the table rows below */}
                          {vals.length > 0 && optionType === 'COMBINATION' && ni === 0 && (
                            <p className="text-xs text-[var(--gd-ink-62)] mt-1">
                              입력 후 ‘옵션목록으로 적용’ 실행 후 아래 목록에서 조합별 추가금 · 재고를 입력하세요.
                            </p>
                          )}
                          {vals.length > 0 && optionType === 'SINGLE' && (
                            <p className="text-xs text-[var(--gd-ink-62)] mt-0.5">단독형: 옵션가/재고 없음 (네이버 스펙)</p>
                          )}
                        </div>
                      );
                    })}
                    {optionNames.length < 3 && (
                      <button type="button"
                        onClick={() => { setOptionNames(p => [...p, '']); setOptionValueInputs(p => [...p, '']); }}
                        className="w-full py-2 border-2 border-dashed border-[var(--gd-ink)] rounded-none text-xs text-[var(--gd-ink-62)] hover:border-[var(--gd-ink)] hover:text-[var(--gd-ink)] transition">
                        + 옵션명 추가 (옵션군 {optionNames.length + 1})
                      </button>
                    )}
                    {/* A (#74): only two combination axes are saved / registered. */}
                    {optionType === 'COMBINATION' && optionNames.filter(n => n.trim()).length > MULTI_AXIS_MAX && (
                      <p className="flex items-start gap-1.5 text-[11px] font-semibold text-[var(--gd-red)] bg-[var(--gd-blush)] border border-[var(--gd-red)] rounded-none px-2.5 py-1.5">
                        <AlertTriangle size={12} className="shrink-0 mt-0.5" />
                        조합형 옵션은 옵션명 {MULTI_AXIS_MAX}개까지 저장·등록돼요. 3번째 옵션명이 있으면 옵션이 저장되지 않으니 {MULTI_AXIS_MAX}개로 줄여 주세요.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      // OPTION_TEXT_RULES_2026-12-09 — Naver rejects \ * ? " < > in
                      // seller text (official template); fix them here, before the
                      // rows exist, and tell the seller exactly what changed.
                      const fixedChars = new Set<string>();
                      const groups = optionNames.map((name, ni) => ({
                        name: sanitizeOptionName(name),
                        values: optionValueInputs[ni].split(',').map(v => {
                          const issue = inspectOptionValue(v);
                          issue?.chars.forEach(c => fixedChars.add(c));
                          return sanitizeOptionValue(v);
                        }).filter(Boolean),
                      })).filter(g => g.name && g.values.length);
                      if (!groups.length) return;
                      if (fixedChars.size > 0) {
                        setOptionValueInputs(prev => prev.map((raw, ni) => (raw ?? '').split(',').map(v => sanitizeOptionValue(v)).filter(Boolean).join(',')));
                        toast(`네이버 등록불가 문자(${[...fixedChars].join(' ')})를 옵션값에서 정리했어요`, { icon: null, duration: 5000 });
                      }
                      if (optionType === 'COMBINATION') {
                        // Cross-product NxMxL (display: 'val1/val2/val3')
                        let combos: string[][] = [[]];
                        groups.forEach(g => {
                          combos = combos.flatMap(c => g.values.map(v => [...c, v]));
                        });
                        // Preserve existing price/stock when re-applying
                        setOptionRows(prev => combos.map(combo => {
                          const key = combo.join('/');
                          const existing = prev.find(r => r.value === key && !r.value.startsWith('__price_'));
                          return existing ? { ...existing } : { id: uuidv4(), value: key, price: '0', stock: '100' };
                        }));
                      } else {
                        // SINGLE — flat list N+M+L, plain value (no group prefix)
                        const flat = groups.flatMap(g => g.values.map(v => v.trim()));
                        setOptionRows(prev => flat.map(val => {
                          const existing = prev.find(r => r.value === val);
                          return existing ? { ...existing } : { id: uuidv4(), value: val, price: '0', stock: '100' };
                        }));
                      }
                      setSelectedOptionIds([]);
                    }}
                    className="w-full py-2.5 bg-[var(--gd-ink)] hover:bg-[var(--gd-ink)] text-white rounded-none text-sm font-bold transition shadow-none"
                  >
                    옵션목록으로 적용
                  </button>

                  {/* Option table */}
                  {optionRows.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="text-sm text-[var(--gd-ink-62)]">총 {optionRows.length}개 옵션 {selectedOptionIds.length > 0 && `(${selectedOptionIds.length}개 선택됨)`}</p>
                        {selectedOptionIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setBulkEditModalOpen(true)}
                            className="px-3 py-1.5 bg-[var(--gd-ink)] hover:bg-[var(--gd-ink)] text-white text-xs font-medium rounded-none transition-colors"
                          >
                            선택목록 일괄수정
                          </button>
                        )}
                      </div>
                      {/* PC-B-1 P14: cap visible height at ~10 rows; rows beyond
                          scroll inside the table instead of pushing the page. */}
                      <div className="border border-[var(--gd-ink)] rounded-none overflow-y-auto" style={{ maxHeight: optionRows.length > 10 ? 480 : 'none' }}>
                        {optionType === 'COMBINATION' ? (() => {
                          // COMBINATION table: each optionName gets its own column
                          // row.value format: 'val1/val2/val3' -> split by '/'
                          const validNames = optionNames.filter(n => n.trim());
                          const nameCols = validNames.length;
                          // gridTemplateColumns: checkbox + N name cols + price + stock + status + delete
                          const gridCols = `28px ${Array(nameCols).fill('minmax(0,1fr)').join(' ')} 80px 72px 80px 32px`;
                          return (
                            <>
                              {/* COMBINATION header */}
                              <div className="grid bg-[var(--gd-win-stripe)] px-3 py-2 text-xs font-semibold text-[var(--gd-ink-62)] gap-2 border-b border-[var(--gd-ink)]"
                                   style={{ gridTemplateColumns: gridCols }}>
                                <div className="flex items-center justify-center">
                                  <input type="checkbox"
                                    checked={selectedOptionIds.length === optionRows.length && optionRows.length > 0}
                                    onChange={toggleSelectAll}
                                    className="w-4 h-4 rounded-none border-[var(--gd-ink)] text-[var(--gd-ink)] focus:ring-[var(--gd-ink)]" />
                                </div>
                                {validNames.map((n, ni) => (
                                  <span key={ni} className="flex items-center font-semibold" style={{ color: 'var(--gd-ink-62)' }}>{n}</span>
                                ))}
                                <span className="flex items-center justify-center">옵션가(+원)</span>
                                <span className="flex items-center justify-center">재고</span>
                                <span className="flex items-center justify-center">판매상태</span>
                                <span />
                              </div>
                              {/* COMBINATION rows */}
                              {optionRows.map((row, i) => {
                                // A (#74): same tuple rule as the save payload ('/' inside a value).
                                const parts = comboTupleOf(row.value) ?? row.value.split('/');
                                return (
                                  <div key={row.id}
                                       className="grid gap-2 px-3 py-2 border-t border-[var(--gd-win-rule)] items-center"
                                       style={{ gridTemplateColumns: gridCols }}>
                                    <div className="flex items-center justify-center">
                                      <input type="checkbox"
                                        checked={selectedOptionIds.includes(row.id)}
                                        onChange={() => toggleSelectOption(row.id)}
                                        className="w-4 h-4 rounded-none border-[var(--gd-ink)] text-[var(--gd-ink)] focus:ring-[var(--gd-ink)]" />
                                    </div>
                                    {/* Each option group value in its own cell */}
                                    {validNames.map((_, ni) => (
                                      <div key={ni} className="text-sm text-[var(--gd-ink)] truncate px-1">
                                        {parts[ni] ?? ''}
                                      </div>
                                    ))}
                                    <NumberInput className={`${inp} py-1.5 text-center text-sm`}
                                      value={Number(row.price) || 0}
                                      onChange={v => updateOptionRow(i, 'price', String(v))} />
                                    <NumberInput className={`${inp} py-1.5 text-center text-sm`}
                                      value={Number(row.stock) || 0}
                                      onChange={v => updateOptionRow(i, 'stock', String(v))} />
                                    <select className={`${sel} py-1.5 text-xs`}
                                      value={row.status ?? 'ON'}
                                      onChange={e => updateOptionRow(i, 'status', e.target.value as 'ON' | 'OUT' | 'OFF')}>
                                      <option value="ON">판매중</option>
                                      <option value="OUT">품절</option>
                                      <option value="OFF">숨김</option>
                                    </select>
                                    <button onClick={() => removeOptionRow(i)} className="flex items-center justify-center text-[var(--gd-red)] hover:text-[var(--gd-red)] text-sm font-bold">x</button>
                                  </div>
                                );
                              })}
                            </>
                          );
                        })() : (() => {
                          // SINGLE table: optionName | optionValue | status | delete
                          // Each row shows its own optionName + optionValue independently
                          // e.g. row {value:'빨강'} -> find group -> display '컬러 | 빨강'
                          // row {value:'소'} -> find group -> display '사이즈 | 소'
                          const allGroups = optionNames
                            .map((n, ni) => ({
                              name: n.trim(),
                              values: (optionValueInputs[ni] || '').split(',').map(v => v.trim()).filter(Boolean),
                            }))
                            .filter(g => g.name);
                          const getGroupName = (val: string) => {
                            const group = allGroups.find(g => g.values.includes(val));
                            return group?.name ?? '';
                          };
                          return (
                            <>
                              {/* SINGLE header: 체크 | 옵션명 | 옵션값 | 사용여부 | 삭제 */}
                              <div className="grid bg-[var(--gd-win-stripe)] px-3 py-2 text-xs font-semibold text-[var(--gd-ink-62)] gap-2 border-b border-[var(--gd-ink)]"
                                   style={{ gridTemplateColumns: '28px minmax(0,1fr) minmax(0,1fr) 96px 32px' }}>
                                <div className="flex items-center justify-center">
                                  <input type="checkbox"
                                    checked={selectedOptionIds.length === optionRows.length && optionRows.length > 0}
                                    onChange={toggleSelectAll}
                                    className="w-4 h-4 rounded-none border-[var(--gd-ink)] text-[var(--gd-ink)] focus:ring-[var(--gd-ink)]" />
                                </div>
                                <span className="flex items-center">옵션명</span>
                                <span className="flex items-center">옵션값</span>
                                <span className="flex items-center justify-center">사용여부</span>
                                <span />
                              </div>
                              {/* SINGLE rows: each row shows optionName (from group) + optionValue */}
                              {optionRows.map((row, i) => (
                                <div key={row.id}
                                     className="grid gap-2 px-3 py-2 border-t border-[var(--gd-win-rule)] items-center"
                                     style={{ gridTemplateColumns: '28px minmax(0,1fr) minmax(0,1fr) 96px 32px' }}>
                                  <div className="flex items-center justify-center">
                                    <input type="checkbox"
                                      checked={selectedOptionIds.includes(row.id)}
                                      onChange={() => toggleSelectOption(row.id)}
                                      className="w-4 h-4 rounded-none border-[var(--gd-ink)] text-[var(--gd-ink)] focus:ring-[var(--gd-ink)]" />
                                  </div>
                                  {/* optionName: read-only, derived from group membership */}
                                  <div className="text-sm text-[var(--gd-ink)] font-medium px-1 truncate">{getGroupName(row.value)}</div>
                                  {/* optionValue: editable */}
                                  <input className={`${inp} py-1.5 text-sm`} value={row.value}
                                    onChange={e => updateOptionRow(i, 'value', e.target.value)} />
                                  <select className={`${sel} py-1.5 text-xs`}
                                    value={row.status ?? 'ON'}
                                    onChange={e => updateOptionRow(i, 'status', e.target.value as 'ON' | 'OUT' | 'OFF')}>
                                    <option value="ON">Y (판매중)</option>
                                    <option value="OUT">N (품절)</option>
                                    <option value="OFF">N (숨김)</option>
                                  </select>
                                  <button onClick={() => removeOptionRow(i)} className="flex items-center justify-center text-[var(--gd-red)] hover:text-[var(--gd-red)] text-sm font-bold">x</button>
                                </div>
                              ))}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  )}

                  <BulkEditModal
                    isOpen={bulkEditModalOpen}
                    selectedOptions={optionRows.filter(r => selectedOptionIds.includes(r.id))}
                    onClose={() => setBulkEditModalOpen(false)}
                    onApply={handleBulkEdit}
                  />
                  <div className="flex gap-2">
                    <button onClick={addOptionRow} className="flex-1 py-2 border-2 border-dashed border-[var(--gd-ink)] rounded-none text-sm text-[var(--gd-ink-62)] hover:border-[var(--gd-ink)] hover:text-[var(--gd-ink)] transition">
                      + 행 추가
                    </button>
                    {optionRows.length > 0 && (
                      <button onClick={() => setOptionRows([])} className="px-4 py-2 border border-[var(--gd-red)] rounded-none text-xs text-[var(--gd-red)] hover:bg-[var(--gd-blush)] transition">
                        전체삭제
                      </button>
                    )}
                  </div>
                </>
              )}

              {optionType === 'DIRECT' && (
                <div className="space-y-3">
                  <p className="text-xs text-[var(--gd-ink-62)]">구매자가 텍스트를 직접 입력하는 방식입니다. (각인, 커스터마이징 등)</p>
                  {directOptionNames.map((name, i) => (
                    <div key={i} className="flex gap-2 items-center">
                      <input className={`${inp} flex-1`} value={name}
                        onChange={e => setDirectOptionNames(p => p.map((n, idx) => idx === i ? e.target.value : n))}
                        placeholder={`직접입력 옵션명 ${i + 1}`} />
                      {directOptionNames.length > 1 && (
                        <button type="button" onClick={() => setDirectOptionNames(p => p.filter((_,idx) => idx !== i))}
                          className="text-[var(--gd-red)] hover:text-[var(--gd-red)] text-sm px-2">x</button>
                      )}
                    </div>
                  ))}
                  {directOptionNames.length < 5 && (
                    <button type="button" onClick={() => setDirectOptionNames(p => [...p, ''])}
                      className="w-full py-2 border-2 border-dashed border-[var(--gd-ink)] rounded-none text-sm text-[var(--gd-ink-62)] hover:border-[var(--gd-ink)] hover:text-[var(--gd-ink)] transition">
                      + 직접입력 옵션명 추가 (최대 5개)
                    </button>
                  )}
                </div>
              )}
            </RSection>
            {/* SUBSTITUTE (#210 / P4 #223) — 대체상품 = substitute_info 일원화 (the
                old product_alternatives panel was removed — dead table). Needs a
                saved product id to persist substitute_info, so it appears once the
                seed is saved. */}
            {savedProductId && (
              <div style={{ marginTop: 12 }}>
                <SubstituteEditor productId={savedProductId} />
              </div>
            )}
            </>)}

            {activeTab === 'image' && (<>
            {/* Images (대표·추가) */}
            <RSection icon={<ImageIcon size={15}/>} title="이미지">
              {/* Drag-and-drop image upload to Supabase — auto URL — Excel cols 18/19/20 */}
              <ImageUploadDropzone
                type="main"
                label="대표 썸네일"
                hint="최소 500x500px · 1장 · 정사각 권장 · 엑셀 컬럼 18 (대표이미지)"
                required
                value={mainImage}
                onChange={setMainImage}
              />
              <ImageUploadDropzone
                type="additional"
                label="추가 썸네일"
                hint="최대 9장 · 정사각 권장 · 엑셀 컬럼 19 (추가이미지)"
                value={additionalImages}
                onChange={setAdditionalImages}
                maxFiles={9}
              />
              {/* IMAGE-SPLIT (#163) — 3rd independent zone restored. The Naver 엑셀
                  일괄등록 양식 has THREE distinct image columns (대표 / 추가 / 상품상세
                  정보), which are semantically different: 대표·추가 are search-gallery
                  thumbnails, 상세페이지 is the detail HTML body content. The previous
                  var(--gd-ink) single-zone consolidation (detail moved to Studio) broke that
                  1:1 mapping; this zone restores it. Multi-file (세로 긴 콘텐츠), stored
                  in detailImages -> Product.detail_images, mapped to the Excel 상세설명
                  column and the Naver detailContent HTML on publish. */}
              <ImageUploadDropzone
                type="detail"
                label="상세페이지 이미지"
                hint="다수 가능 · 세로 긴 콘텐츠 · 엑셀 컬럼 20 (상품상세정보)"
                value={detailImages}
                onChange={setDetailImages}
                maxFiles={20}
              />
              <p style={{ margin: '2px 2px 0', fontSize: 11, color: 'var(--gd-ink-62)', lineHeight: 1.5 }}>
                썸네일(대표·추가)은 검색 결과 갤러리, 상세페이지 이미지는 상품 상세설명 본문에 들어갑니다.
              </p>
            </RSection>

            {/* GEMINI-OCR (docs/design/GEMINI_OCR_INTERVENTION_2026-09-03.md) —
                도매 상세이미지에서 재질/크기/용량/원산지/키워드 후보를 Gemini
                멀티모달 OCR로 추출. 절대 자동확정하지 않는다(var(--gd-ink)) — "적용"을
                눌러야만 aiKeywords/originCode에 반영된다. */}
            {ocrSourceImage && (
              <RSection icon={<Search size={15}/>} title="이미지에서 정보 읽기 (Gemini OCR)">
                <button
                  type="button"
                  onClick={runImageOcr}
                  disabled={ocrBusy}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, width: '100%', padding: '10px 14px', background: ocrBusy ? 'var(--gd-win-stripe)' : 'var(--gd-win-stripe)', color: ocrBusy ? 'var(--gd-ink-62)' : 'var(--gd-ink)', border: '1px solid var(--gd-ink)', borderRadius: 0, fontSize: 13, fontWeight: 800, cursor: ocrBusy ? 'not-allowed' : 'pointer' }}
                >
                  {ocrBusy ? <Loader size={14} className="animate-spin" /> : <Search size={14} />}
                  {ocrBusy ? '이미지 읽는 중…' : '이미지에서 정보 읽기'}
                </button>
                <p style={{ margin: '6px 2px 0', fontSize: 11, color: 'var(--gd-ink-62)' }}>
                  상세이미지 속 텍스트를 AI가 읽어 후보를 보여줍니다. 자동으로 반영되지 않으며, &quot;적용&quot;을 눌러야 폼에 반영됩니다.
                </p>

                {ocrError && (
                  <p style={{ marginTop: 8, fontSize: 12, color: 'var(--gd-red)', background: 'var(--gd-blush)', border: '1px solid var(--gd-red)', borderRadius: 0, padding: '8px 10px' }}>
                    {ocrError}
                  </p>
                )}

                {ocrResult && (
                  <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {/* OCR_SCAN_SIGNAL_2026-09-16 — 스캔 결과 신호등, 결과
                        나열 목록 바로 위에 배치해 한눈에 성공/부분/실패를
                        먼저 파악하고 아래 상세를 보도록 함. */}
                    {ocrScanSignal && (
                      <div style={{
                        display: 'flex', alignItems: 'center', gap: 6, padding: '6px 10px',
                        borderRadius: 0, fontSize: 12, fontWeight: 700,
                        background: ocrScanSignal.level === 'good' ? 'var(--gd-win-stripe)' : ocrScanSignal.level === 'partial' ? 'var(--gd-blush)' : 'var(--gd-blush)',
                        color: ocrScanSignal.level === 'good' ? 'var(--gd-ink)' : ocrScanSignal.level === 'partial' ? 'var(--gd-red)' : 'var(--gd-red)',
                      }}>
                        <span style={{ width: 8, height: 8, borderRadius: 99, display: 'inline-block', background: ocrScanSignal.level === 'good' ? 'var(--gd-ink)' : ocrScanSignal.level === 'partial' ? 'var(--gd-red)' : 'var(--gd-red)' }} />
                        <span>{ocrScanSignal.label} — {ocrScanSignal.detail}</span>
                      </div>
                    )}
                    {(ocrResult.material || ocrResult.size || ocrResult.capacity || ocrResult.texture) && (
                      <div style={{ fontSize: 12, color: 'var(--gd-ink)', background: 'var(--gd-win-stripe)', border: '1px solid var(--gd-ink)', borderRadius: 0, padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {ocrResult.material && <span>재질: <b>{ocrResult.material}</b></span>}
                        {ocrResult.size && <span>크기: <b>{ocrResult.size}</b></span>}
                        {ocrResult.capacity && <span>용량: <b>{ocrResult.capacity}</b></span>}
                        {/* #46 근본수정 — texture(질감/결) 필드를 나머지 실측
                            정보와 같은 박스에 노출. 별도 개념 아님, 동일한
                            "이미지에서 읽은 스펙"의 한 종류일 뿐(var(--gd-ink)). */}
                        {ocrResult.texture && <span>질감: <b>{ocrResult.texture}</b></span>}
                      </div>
                    )}

                    {/* #46/#57 근본수정 — certification(안전확인/KC/KS 신고번호).
                        #57에서 naverCertification 저장 필드를 신설했으므로
                        복사 대신 바로 "적용"으로 업그레이드(#46 당시엔 저장할
                        곳이 없어 복사만 제공했었음). */}
                    {ocrResult.certification && (
                      <div style={{ fontSize: 12, color: 'var(--gd-ink)', background: 'var(--gd-win-stripe)', border: '1px solid var(--gd-ink)', borderRadius: 0, padding: '8px 10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span>인증·신고번호: <b>{ocrResult.certification}</b></span>
                        <button
                          type="button"
                          onClick={() => {
                            setNaverCertification(ocrResult.certification!);
                            toast.success('인증번호를 적용했어요');
                          }}
                          style={{ fontSize: 11, fontWeight: 700, color: 'var(--gd-red)', background: '#FFFFFF', border: '1px solid var(--gd-ink)', borderRadius: 0, padding: '3px 9px', cursor: 'pointer', flexShrink: 0 }}
                        >
                          적용
                        </button>
                      </div>
                    )}

                    {ocrResult.origin && (
                      <div>
                        <p style={{ fontSize: 11, color: 'var(--gd-ink-62)', margin: '0 0 4px' }}>원산지 후보 (이미지 판독: &quot;{ocrResult.origin}&quot;)</p>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          {ocrOriginCandidates.length > 0 ? ocrOriginCandidates.map(o => (
                            <button
                              key={o.code}
                              type="button"
                              onClick={() => commitOrigin(o.code)}
                              style={{ fontSize: 10, color: 'var(--gd-red)', background: 'var(--gd-blush)', border: '1px solid var(--gd-red)', borderRadius: 99, padding: '2px 8px', cursor: 'pointer' }}
                            >
                              {o.label} 적용
                            </button>
                          )) : (
                            <span style={{ fontSize: 11, color: 'var(--gd-ink-62)' }}>일치하는 원산지 코드를 못 찾았어요 — 원산지 필드에서 직접 선택해주세요.</span>
                          )}
                        </div>
                      </div>
                    )}

                    {(ocrResult.features.length > 0 || ocrResult.keywords.length > 0) && (
                      <div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 6 }}>
                          {[...ocrResult.features, ...ocrResult.keywords].map((kw, i) => (
                            <span key={i} style={{ fontSize: 11, color: 'var(--gd-ink-62)', background: 'var(--gd-win-stripe)', borderRadius: 99, padding: '2px 8px' }}>{kw}</span>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => applyOcrKeywords([...ocrResult.features, ...ocrResult.keywords])}
                          style={{ fontSize: 12, fontWeight: 700, color: 'var(--gd-ink)', background: 'var(--gd-win-stripe)', border: '1px solid var(--gd-ink)', borderRadius: 0, padding: '6px 12px', cursor: 'pointer' }}
                        >
                          황금키워드에 적용
                        </button>
                      </div>
                    )}

                    {!ocrResult.material && !ocrResult.size && !ocrResult.capacity && !ocrResult.origin && !ocrResult.texture && !ocrResult.certification && ocrResult.features.length === 0 && ocrResult.keywords.length === 0 && (
                      <p style={{ fontSize: 12, color: 'var(--gd-ink-62)' }}>이미지에서 정보를 못 읽었어요. 직접 입력해주세요.</p>
                    )}
                  </div>
                )}
              </RSection>
            )}

            {/* E7 — "저장 후 온실 아틀리에" is the PRIMARY contextual CTA on the
                이미지 tab: image work hands off to the studio. Removed from the
                global top save bar (E6) so it appears only where it belongs. */}
            {/* One wrapper so the sheet's side margins apply around the full-width button. */}
            <div>
              <button
                type="button"
                onClick={() => saveDraft({ validate: true, thenStudio: true })}
                disabled={draftBusy}
                style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '14px 16px', background: draftBusy ? 'var(--gd-ink-62)' : 'var(--gd-red)', color: '#FFFFFF', border: 'none', borderRadius: 0, fontSize: 14, fontWeight: 900, cursor: draftBusy ? 'not-allowed' : 'pointer' }}
              >
                <Sprout size={16} /> 저장 후 꽃단장 작업실
              </button>
              <p style={{ margin: '8px 2px 0', fontSize: 11.5, color: 'var(--gd-ink-62)', textAlign: 'center' }}>
                대표·추가 이미지를 저장하고 꽃단장 작업실에서 상세페이지를 이어서 제작합니다
              </p>
            </div>
            </>)}

            {activeTab === 'seo' && (<>
            {/* C-PLANT-4TAB — 검색최적화 tab continues: 황금키워드 · 셀러 태그 · SEO 훅문구.
                The editable 상품명 lives in the SEO fragment above (single source);
                the redundant read-only mirror was removed. var(--gd-ink): pure relocation. */}
            <div className="space-y-3">
              {/* Golden keywords display — populated by NaverSEOWorkflow in right panel */}
              {aiKeywords.length > 0 && (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                    <p className="text-xs text-[var(--gd-ink-62)]" style={{ margin: 0 }}>황금키워드 (AI SEO 워크플로우에서 생성)</p>
                    {/* #41 — LLM이 추정 생성한 키워드를 실제 네이버 검색량과
                        교차검증(aiKeywordTrust, /api/tags/verify 재사용).
                        데이터 근거 없이 "황금키워드"라 부르면 환각(원칙var(--gd-ink))이므로
                        검증 중/실검색량 함께 노출. */}
                    {aiKeywordTrustBusy && <span style={{ fontSize: 10, color: 'var(--gd-ink-62)' }}>검증 중…</span>}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {aiKeywords.map((kw, i) => {
                      const trust = aiKeywordTrust.get(kw);
                      const dotColor = !trust ? null : trust.status === 'verified' ? 'var(--gd-ink)' : trust.status === 'weak' ? 'var(--gd-red)' : 'var(--gd-red)';
                      // Naver_Smart_Store_Product_Identity_Keyword_Extraction 리서치
                      // (SOURCE_DOCS_INDEX 카테고리2) 권고: "검색량 0/극저 후보는
                      // SearchAd 검증 게이트에서 즉시 폐기" — 완전 삭제(hide)까지는
                      // 가지 않는다. 검색광고 API가 일시 오류로 missing을 잘못
                      // 반환할 위험이 있어(#37에서 확인된 파서 특성), 잘못된
                      // 자동숨김이 멀쩡한 키워드를 사라지게 만드는 새 위험을
                      // 만들 수 있기 때문 — 대신 시각적으로 흐리게(dimmed) +
                      // 명시 경고 문구로, 리서치의 핵심 의도(무의미한 키워드에
                      // 낚이지 않게)만 안전하게 반영.
                      const isMissing = trust?.status === 'missing';
                      const title = trust
                        ? (isMissing ? '검색량 확인 안 됨 — 태그로 적용하지 않는 것을 권장' : `월 ${trust.monthlyVolume.toLocaleString()}회 검색`)
                        : undefined;
                      return (
                        <span
                          key={i}
                          title={title}
                          className="px-2.5 py-1 bg-white text-[var(--gd-ink)] border border-[var(--gd-ink)] rounded-full text-xs font-medium"
                          style={isMissing ? { opacity: 0.55 } : undefined}
                        >
                          {dotColor && <span style={{ width: 7, height: 7, borderRadius: 99, display: 'inline-block', background: dotColor, marginRight: 4, verticalAlign: 'middle' }} />}{kw}{isMissing ? ' (검색량 없음)' : ''}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* SEO tags — direct inline input, max 10, synced to seoTags state */}
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                  <p className="text-xs text-[var(--gd-ink-62)]">셀러 태그 (SEO) — 네이버 태그 최대 10개</p>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {seoTags.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (typeof navigator !== 'undefined' && navigator.clipboard) {
                            navigator.clipboard.writeText(seoTags.join(', ')).then(
                              () => toast.success('태그를 복사했어요 (쉼표 구분)'),
                              () => toast.error('복사에 실패했습니다'),
                            );
                          }
                        }}
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 4,
                          padding: '2px 8px', borderRadius: 0,
                          border: '1px solid var(--gd-ink)', background: '#FFFFFF',
                          fontSize: 10.5, fontWeight: 700, color: 'var(--gd-red)', cursor: 'pointer',
                        }}
                      >
                        <Clipboard size={11} /> 복사
                      </button>
                    )}
                    <span style={{ fontSize: 11, fontWeight: 700, color: seoTags.length >= 10 ? 'var(--gd-ink)' : seoTags.length >= 5 ? 'var(--gd-red)' : 'var(--gd-ink-62)' }}>
                      {seoTags.length}/10
                    </span>
                  </div>
                </div>
                {/* Tag chips */}
                {seoTags.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 8 }}>
                    {seoTags.map(tag => (
                      <span key={tag} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 12, fontWeight: 600, padding: '3px 10px', borderRadius: 99, background: 'var(--gd-blush)', color: 'var(--gd-red)', border: '1px solid var(--gd-ink)' }}>
                        #{tag}
                        <button
                          type="button"
                          onClick={() => setSeoTags(prev => prev.filter(t => t !== tag))}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--gd-blush)', padding: 0, lineHeight: 1, fontSize: 14, marginLeft: 1 }}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                {/* TAG_INLINE_AUTOCOMPLETE_2026-09-16 — commit N개 tags
                    from one comma-separated paste/typing, same as Naver's
                    native tag input. Enter still works for a single tag. */}
                {seoTags.length < 10 && (() => {
                  const commitTags = (raw: string) => {
                    const parts = raw.split(',').map(t => t.trim().replace(/^#/, '')).filter(Boolean);
                    if (parts.length === 0) return;
                    setSeoTags(prev => {
                      const merged = [...prev];
                      for (const p of parts) {
                        if (!merged.includes(p) && merged.length < 10) merged.push(p);
                      }
                      return merged;
                    });
                    setTagInputVal('');
                    setTagLivePreview(null);
                  };
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input
                          className={inp}
                          value={tagInputVal}
                          onChange={e => {
                            const v = e.target.value;
                            // Comma triggers an immediate split-commit, same as
                            // Naver's own multi-tag paste behavior.
                            if (v.includes(',')) { commitTags(v); return; }
                            setTagInputVal(v);
                          }}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitTags(tagInputVal);
                            }
                          }}
                          placeholder="태그 입력 — 쉼표(,)로 여러개 한번에 · Enter로 추가 · 예) 홈웨어, 선물용, 봄가을"
                          style={{ flex: 1 }}
                        />
                        <button
                          type="button"
                          onClick={() => commitTags(tagInputVal)}
                          style={{ padding: '0 14px', background: 'var(--gd-blush)', color: 'var(--gd-red)', border: '1px solid var(--gd-ink)', borderRadius: 0, fontSize: 12, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
                        >
                          + 추가
                        </button>
                      </div>
                      {/* Live inline preview — 사전등재 신호등(verified/weak/
                          missing) + 월간 검색량, /api/tags/verify 재사용
                          (기존 TagVerificationPanel과 동일 소스, #62). */}
                      {(tagStatsBusy || tagLivePreview) && tagInputVal.trim().length >= 2 && (
                        <div style={{
                          display: 'flex', alignItems: 'center', gap: 6, padding: '4px 10px',
                          borderRadius: 0, fontSize: 11, fontWeight: 600,
                          background: tagStatsBusy ? 'var(--gd-win-stripe)'
                            : tagLivePreview?.status === 'verified' ? 'var(--gd-win-stripe)'
                            : tagLivePreview?.status === 'weak' ? 'var(--gd-blush)'
                            : tagLivePreview?.status === 'missing' ? 'var(--gd-blush)' : 'var(--gd-win-stripe)',
                          color: tagStatsBusy ? 'var(--gd-ink-62)'
                            : tagLivePreview?.status === 'verified' ? 'var(--gd-ink)'
                            : tagLivePreview?.status === 'weak' ? 'var(--gd-red)'
                            : tagLivePreview?.status === 'missing' ? 'var(--gd-red)' : 'var(--gd-ink-62)',
                        }}>
                          {tagStatsBusy ? '확인 중…' : (
                            <>
                              <span style={{ width: 8, height: 8, borderRadius: 99, display: 'inline-block', verticalAlign: 'middle', background: tagLivePreview?.status === 'verified' ? 'var(--gd-ink)' : tagLivePreview?.status === 'weak' ? 'var(--gd-red)' : 'var(--gd-red)' }} />
                              {' '}#{tagLivePreview?.tag} — {tagLivePreview?.hint}
                              {typeof tagLivePreview?.monthlyVolume === 'number' && ` · 월 검색 ${tagLivePreview.monthlyVolume.toLocaleString('ko-KR')}회`}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
                {seoTags.length === 0 && (
                  <p style={{ fontSize: 11, color: 'var(--gd-ink-62)', marginTop: 4 }}>태그 10개 입력 시 SEO 점수에 +8점 반영됩니다</p>
                )}
                {/* Sprint 7 P1-C: Naver tag-dictionary verification (일괄 재검증) */}
                <TagVerificationPanel tags={seoTags} />
              </div>

              <Field label="SEO 훅문구" hint="네이버 쇼핑 검색 결과 홍보문구 · 최대 100자 · 복사 가능">
                <div className="relative">
                  <textarea
                    className={`${inp} h-20 resize-none pr-16`}
                    value={seoHook}
                    onChange={e => { hookTouchedRef.current = true; setSeoHook(e.target.value); setSeoHookIsDraft(false); }}
                    placeholder="예) 당일배송 | 프리미엄 품질 | 꽃틔움 공식 · 특별한 날을 더욱 특별하게"
                    maxLength={100}
                  />
                  <span className={`absolute bottom-2 right-3 text-xs ${
                    seoHook.length >= 80 ? 'text-[var(--gd-ink)] font-medium' : 'text-[var(--gd-ink-62)]'
                  }`}>{seoHook.length}/100</span>
                </div>
                {/* HOOK_PHRASE_GUARD_2026-09-22 — 이벤트필드 검수 반려 예방
                    경고(구체적 수치 혜택 없음/추상 홍보문구/장식특수문자). */}
                {seoHook.trim() && hookLint.status === 'warn' && (
                  <p style={{ display: 'flex', alignItems: 'flex-start', gap: 5, fontSize: 11, color: 'var(--gd-red)', marginTop: 5, lineHeight: 1.5 }}>
                    <AlertTriangle size={12} style={{ flexShrink: 0, marginTop: 1 }} />
                    {hookLint.hint}
                  </p>
                )}
                {/* COPY-AUTO-1: template-draft badge (cleared on edit / AI apply). */}
                {seoHookIsDraft && seoHook.trim() && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 5 }}>
                    <span style={{ fontSize: 10, fontWeight: 800, color: 'var(--gd-red)', background: 'var(--gd-blush)', border: '1px solid var(--gd-red)', borderRadius: 99, padding: '1px 7px' }}>
                      초안
                    </span>
                    <span style={{ fontSize: 11, color: '#756B6B' }}>
                      상품 데이터로 자동 작성된 초안이에요 · 아래 꼬띠의 SEO 황금열매 수확으로 더 다듬어 보세요.
                    </span>
                  </div>
                )}
                {seoHook.trim() && (
                  <div className="flex justify-end mt-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (typeof navigator !== 'undefined' && navigator.clipboard) {
                          navigator.clipboard.writeText(seoHook).then(
                            () => toast.success('SEO 훅문구를 복사했어요'),
                            () => toast.error('복사에 실패했습니다'),
                          );
                        }
                      }}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: 5,
                        padding: '5px 10px', borderRadius: 0,
                        border: '1px solid var(--gd-ink)', background: '#FFFFFF',
                        fontSize: 11, fontWeight: 700, color: 'var(--gd-red)', cursor: 'pointer',
                      }}
                    >
                      <Clipboard size={12} /> 복사
                    </button>
                  </div>
                )}
              </Field>
            </div>
            </>)}

            {activeTab === 'shipping' && (<>
            <div className="space-y-2">
              {/* C5: Kkotti shipping recommendation bubble */}
              {(() => {
                const saleNum = Number(price) || 0;
                if (!saleNum) return null;
                const kkottiPick: 'A' | 'B' | 'C' =
                  saleNum >= 25000 ? 'B' :
                  saleNum >= 10000 ? 'C' : 'A';
                const alreadyApplied =
                  (kkottiPick === 'A' && deliveryFeeType === '유료') ||
                  (kkottiPick === 'B' && deliveryFeeType === '무료') ||
                  (kkottiPick === 'C' && deliveryFeeType === '조건부 무료');
                if (alreadyApplied) return null;
                const MSG: Record<'A'|'B'|'C', string> = {
                  A: `판매가 ${saleNum.toLocaleString()}원 — 가격비교 상단 노출에 유리해요. 유료배송 A안을 추천합니다!`,
                  B: `판매가 ${saleNum.toLocaleString()}원 — 배송비 포함가 + 무료배송 B안으로 전환율을 높이세요!`,
                  C: `판매가 ${saleNum.toLocaleString()}원 — 3만원 조건부 무료 C안으로 객단가를 높일 수 있어요!`,
                };
                const FACE: Record<'A'|'B'|'C', string> = { A: '^_^', B: '^w^', C: '^v^' };
                const doApply = () => {
                  if (kkottiPick === 'A') { setDeliveryFeeType('유료'); setBasicDeliveryFee('3000'); }
                  if (kkottiPick === 'B') { setDeliveryFeeType('무료'); setBasicDeliveryFee('0'); }
                  if (kkottiPick === 'C') { setDeliveryFeeType('조건부 무료'); setBasicDeliveryFee('3000'); setConditionalFreeAmount('30000'); }
                };
                return (
                  <div style={{
                    display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 14px',
                    borderRadius: 0, background: 'linear-gradient(135deg,var(--gd-blush),var(--gd-blush))',
                    border: '1px solid var(--gd-ink)',
                  }}>
                    <div style={{
                      width: 34, height: 34, borderRadius: '50%', flexShrink: 0,
                      background: '#FFFFFF', border: '1px solid var(--gd-ink)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 11, fontWeight: 800, color: 'var(--gd-red)', letterSpacing: '-1px',
                    }}>
                      {FACE[kkottiPick]}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p style={{ fontSize: 11, fontWeight: 800, color: 'var(--gd-red)', margin: '0 0 3px' }}>
                        꼬띠 배송 추천 — {kkottiPick}안
                      </p>
                      <p style={{ fontSize: 11, color: 'var(--gd-red)', margin: '0 0 6px', lineHeight: 1.5 }}>
                        {MSG[kkottiPick]}
                      </p>
                      <button
                        type="button" onClick={doApply}
                        style={{ padding: '4px 12px', borderRadius: 0, fontSize: 11, fontWeight: 700, background: 'var(--gd-red)', color: '#FFFFFF', border: 'none', cursor: 'pointer' }}
                      >
                        바로 적용
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* D3 배송 */}
              <DSection icon={<Truck size={14}/>} title="배송 설정" summary={selectedShippingTemplate ? selectedShippingTemplate.name : `${deliveryFeeType} · ${basicDeliveryFee}원 · ${courierCode}`}>

                {/* Shipping strategy toggle: A / B / C */}
                {(() => {
                  const saleNum = Number(price) || 0;
                  const feeNum  = Number(basicDeliveryFee) || 3000;
                  const strategies = [
                    {
                      key: 'A',
                      label: 'A안',
                      sub: '최저가 노출',
                      desc: '판매가 낮게 + 유료배송',
                      hint: '가격비교 상단 노출에 유리',
                      color: 'var(--gd-ink)',
                      bg: 'var(--gd-win-stripe)',
                      border: 'var(--gd-ink)',
                      apply: () => {
                        setDeliveryFeeType('유료');
                        setBasicDeliveryFee('3000');
                      },
                      active: deliveryFeeType === '유료',
                      kkottiPick: (Number(price)||0) < 10000,
                    },
                    {
                      key: 'B',
                      label: 'B안',
                      sub: '무료배송',
                      desc: saleNum > 0 ? `판매가 ${(saleNum + feeNum).toLocaleString()}원 + 무료` : '배송비 포함가 + 무료',
                      hint: '무료배송 필터·모바일 전환율 유리',
                      color: 'var(--gd-ink)',
                      bg: 'var(--gd-win-stripe)',
                      border: 'var(--gd-ink)',
                      apply: () => {
                        setDeliveryFeeType('무료');
                        setBasicDeliveryFee('0');
                      },
                      active: deliveryFeeType === '무료',
                      kkottiPick: (Number(price)||0) >= 25000,
                    },
                    {
                      key: 'C',
                      label: 'C안',
                      sub: '조건부 무료',
                      desc: '3만원 이상 무료배송',
                      hint: '객단가 상승·추가구매 유도',
                      color: 'var(--gd-red)',
                      bg: 'var(--gd-blush)',
                      border: 'var(--gd-red)',
                      apply: () => {
                        setDeliveryFeeType('조건부 무료');
                        setBasicDeliveryFee('3000');
                        setConditionalFreeAmount('30000');
                      },
                      active: deliveryFeeType === '조건부 무료',
                      kkottiPick: (Number(price)||0) >= 10000 && (Number(price)||0) < 25000,
                    },
                  ];
                  return (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
                      {strategies.map(s => (
                        <button
                          key={s.key}
                          type="button"
                          onClick={s.apply}
                          style={{
                            flex: '1 1 120px',
                            padding: '10px 8px',
                            borderRadius: 0,
                            border: s.active ? `1px solid ${s.color}` : '1px solid var(--gd-ink)',
                            background: s.active ? s.bg : '#FFFFFF',
                            cursor: 'pointer',
                            textAlign: 'left',
                            transition: 'all 0.15s',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 3 }}>
                            <span style={{ fontSize: 11, fontWeight: 900, color: s.active ? s.color : 'var(--gd-ink-62)', fontFamily: "'Arial Black',Impact,sans-serif" }}>{s.label}</span>
                            {s.kkottiPick && <span style={{ fontSize: 9, fontWeight: 800, padding: '1px 5px', borderRadius: 99, background: 'var(--gd-red)', color: '#FFFFFF', marginLeft: 2 }}>꼬띠</span>}
                            <span style={{ fontSize: 10, fontWeight: 700, color: s.active ? '#FFFFFF' : 'var(--gd-ink-62)', background: s.active ? s.border : 'var(--gd-blush)', padding: '1px 6px', borderRadius: 99 }}>{s.sub}</span>
                          </div>
                          <p style={{ fontSize: 11, color: s.active ? s.color : 'var(--gd-ink-62)', fontWeight: s.active ? 700 : 400, margin: '0 0 2px' }}>{s.desc}</p>
                          <p style={{ fontSize: 10, color: 'var(--gd-ink-62)', margin: 0, lineHeight: 1.3 }}>{s.hint}</p>
                        </button>
                      ))}
                    </div>
                  );
                })()}

                {/* Kkotti template picker — styled */}
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 10,
                  padding: '10px 12px', borderRadius: 0,
                  background: selectedShippingTemplate ? 'var(--gd-win-stripe)' : '#FFFFFF',
                  border: selectedShippingTemplate ? '1px solid var(--gd-ink)' : '1px solid var(--gd-ink)',
                  transition: 'all 0.2s',
                }}>
                  {/* Kkotti face */}
                  <div style={{
                    width: 32, height: 32, borderRadius: '50%', flexShrink: 0,
                    background: '#FFFFFF',
                    border: selectedShippingTemplate ? '1px solid var(--gd-ink)' : '1px solid var(--gd-ink)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 11, fontWeight: 800, letterSpacing: '-1px',
                    color: selectedShippingTemplate ? 'var(--gd-ink)' : 'var(--gd-red)',
                  }}>
                    {selectedShippingTemplate ? '^w^' : '^_^'}
                  </div>

                  {/* Template info */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {selectedShippingTemplate ? (
                      <div>
                        <p style={{ fontSize: 12, fontWeight: 800, color: 'var(--gd-ink)', margin: '0 0 1px',
                          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {selectedShippingTemplate.name}
                        </p>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          {selectedShippingTemplate.naverTemplateNo ? (
                            <span style={{
                              fontSize: 10, fontWeight: 700, padding: '1px 7px', borderRadius: 99,
                              background: 'var(--gd-win-stripe)', color: 'var(--gd-ink)', fontFamily: 'monospace',
                            }}>
                              #{selectedShippingTemplate.naverTemplateNo}
                            </span>
                          ) : (
                            <span style={{
                              fontSize: 10, fontWeight: 600, color: 'var(--gd-red)',
                              padding: '1px 7px', borderRadius: 99, background: 'var(--gd-blush)',
                            }}>
                              네이버 번호 미입력
                            </span>
                          )}
                          <span style={{ fontSize: 10, color: 'var(--gd-ink-62)' }}>
                            {SHIPPING_FEE_KIND_LABEL[deriveShippingFeeKind({ shippingType: selectedShippingTemplate.shippingFeeType, shippingFee: selectedShippingTemplate.shippingFee, freeThreshold: selectedShippingTemplate.freeThreshold })]}
                            {selectedShippingTemplate.shippingFee ? ` · ${Number(selectedShippingTemplate.shippingFee).toLocaleString()}원` : ''}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div>
                        <p style={{ fontSize: 12, fontWeight: 700, color: 'var(--gd-red)', margin: '0 0 1px' }}>
                          배송 레시피 선택
                        </p>
                        <p style={{ fontSize: 10, color: 'var(--gd-ink-62)', margin: 0 }}>
                          꼬띠가 추천한 안에 맞는 템플릿을 고르거나 새로 만들어요
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Action buttons */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      onClick={() => setShippingModalOpen(true)}
                      style={{
                        padding: '6px 12px', borderRadius: 0, fontSize: 11, fontWeight: 700,
                        background: 'var(--gd-red)', color: '#FFFFFF', border: 'none', cursor: 'pointer',
                        transition: 'all 0.15s',
                      }}
                    >
                      {selectedShippingTemplate ? '변경' : '선택'}
                    </button>
                    {selectedShippingTemplate && (
                      <button
                        type="button"
                        onClick={() => { setSelectedShippingTemplate(null); setSelectedTemplateId(''); }}
                        style={{
                          padding: '6px 10px', borderRadius: 0, fontSize: 11, fontWeight: 700,
                          background: '#FFFFFF', color: 'var(--gd-ink-62)', border: '1px solid var(--gd-ink)',
                          cursor: 'pointer',
                        }}
                        title="선택 해제"
                      >
                        해제
                      </button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-x-[22px] gap-y-[18px]">
                  <Field label="배송비유형">
                    <select className={sel} value={deliveryFeeType} onChange={e => setDeliveryFeeType(e.target.value)}>
                      {SHIPPING_FEE_TYPES.map(t => <option key={t.code} value={t.code}>{t.label}</option>)}
                    </select>
                  </Field>
                  <Field label="기본배송비 (원)">
                    <input className={inp} type="number" value={basicDeliveryFee} onChange={e => setBasicDeliveryFee(e.target.value)} />
                  </Field>
                  <Field label="공급사 배송비 (원)">
                    <input
                      className={inp}
                      type="number"
                      min={0}
                      value={supplierShipFee}
                      placeholder="공급사가 받는 배송비"
                      onChange={e => {
                        supplierShipSrcRef.current = e.target.value === '' ? 'none' : 'manual';
                        setSupplierShipSrc(supplierShipSrcRef.current);
                        setSupplierShipFee(e.target.value);
                      }}
                    />
                    <p className={`mt-1 text-[11px] ${supplierShipFeeKnown ? 'text-[var(--gd-ink-62)]' : 'text-[var(--gd-red)]'}`}>
                      {supplierShipSrc === 'manual' ? '직접 입력' : supplierShipSrc === 'crawl' ? '공급사 상품 정보에서 가져옴' : supplierShipSrc === 'recipe' ? '배송 레시피 배송비로 채움' : supplierShipSrc === 'saved' ? '저장된 값 · 근거 확인 필요' : '공급사 배송비 확인 필요'}
                    </p>
                  </Field>
                  <Field label="택배사코드">
                    <select className={sel} value={courierCode} onChange={e => setCourierCode(e.target.value)}>
                      {COURIER_CODES.map(c => <option key={c.code} value={c.code}>{c.label}</option>)}
                    </select>
                  </Field>
                  <Field label="반품배송비 (원)">
                    <input className={inp} type="number" value={returnFee} onChange={e => setReturnFee(e.target.value)} />
                  </Field>
                  <Field label="교환배송비 (원)">
                    <input className={inp} type="number" value={exchangeFee} onChange={e => setExchangeFee(e.target.value)} />
                  </Field>
                  {deliveryFeeType === '조건부 무료' && (
                    <Field label="무료 기준 금액 (원)">
                      <input className={inp} type="number" value={conditionalFreeAmount} onChange={e => setConditionalFreeAmount(e.target.value)} />
                    </Field>
                  )}
                </div>
              </DSection>

              {/* D3.5 상품정보제공고시 — moved up next to 배송/A/S (#250 §3 논리 순서) */}
              <DSection icon={<Clipboard size={14}/>} title="상품정보제공고시" summary={`코드: ${noticeTemplateCode || '미선택'}`}>
                <Field label="상품정보제공고시 템플릿코드">
                  <TemplateCodePicker kind="notice" value={noticeTemplateCode} onChange={setNoticeTemplateCode} />
                </Field>
                {/* #57 근본수정 — 전기/생활용품 안전관리법상 안전인증·안전확인·공급자적합성확인
                    신고번호 입력. 해당 없는 일반 공산품이 대부분이라 "해당하는
                    경우에만" 문구로 강제감을 없애되, 가습기 등 전기용품은 실제로
                    필요할 수 있음을 안내. */}
                <Field label="안전인증/KC 신고번호" hint="전기·생활용품(가습기, 온수매트 등)만 해당 — 해당 없으면 비워두세요">
                  <input
                    type="text"
                    value={naverCertification}
                    onChange={(e) => setNaverCertification(e.target.value)}
                    placeholder="예: 제2024-000123호"
                    style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--gd-ink)', borderRadius: 0, fontSize: 13 }}
                  />
                </Field>
              </DSection>

              {/* D4 A/S — 템플릿코드(#250 §2) + 전화/안내 자유입력 유지(fallback) */}
              <DSection icon={<Wrench size={14}/>} title="A/S 설정" summary={asTemplateCode ? `템플릿 ${asTemplateCode}` : asPhone}>
                <Field label="A/S 템플릿코드">
                  <TemplateCodePicker kind="as" value={asTemplateCode} onChange={setAsTemplateCode} />
                </Field>
                <Field label="A/S 전화번호">
                  <input className={inp} value={asPhone} onChange={e => setAsPhone(e.target.value)} />
                </Field>
                <Field label="A/S 안내">
                  <textarea className={`${inp} h-20 resize-none`} value={asGuide} onChange={e => setAsGuide(e.target.value)} />
                </Field>
              </DSection>

              {/* E-4: Return Care toggle */}
              <DSection icon={<ShieldAlert size={14}/>} title="반품안심케어" summary={returnCareEnabled ? `가입 · ${getReturnCareFee(d1).label}` : '미가입'}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 0' }}>
                  <div>
                    <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--gd-ink)', margin: '0 0 2px' }}>반품안심케어 가입</p>
                    <p style={{ fontSize: 11, color: 'var(--gd-ink-62)', margin: 0 }}>구매자 무료 교환/반품 — 신뢰도 상승, 전환율 향상</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReturnCareEnabled(v => !v)}
                    style={{
                      width: 48, height: 26, borderRadius: 0, padding: 2,
                      background: returnCareEnabled ? 'var(--gd-ink)' : 'var(--gd-ink-62)',
                      border: 'none', cursor: 'pointer', transition: 'background 0.2s',
                      display: 'flex', alignItems: 'center',
                    }}
                  >
                    <div style={{
                      width: 22, height: 22, borderRadius: '50%', background: '#FFFFFF',
                      transition: 'transform 0.2s', boxShadow: 'none',
                      transform: returnCareEnabled ? 'translateX(22px)' : 'translateX(0)',
                    }} />
                  </button>
                </div>
                {returnCareEnabled && (
                  <div style={{ background: 'var(--gd-win-stripe)', border: '1px solid var(--gd-ink)', borderRadius: 0, padding: '10px 14px', marginTop: 4 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 99, background: 'var(--gd-win-stripe)', color: 'var(--gd-ink)' }}>건당 {getReturnCareFee(d1).feePerOrder.toLocaleString()}원</span>
                      <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 99, background: 'var(--gd-win-stripe)', color: 'var(--gd-ink)' }}>매출 평균 +{RETURN_CARE_STATS.avgRevenueIncrease}%</span>
                      <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 99, background: 'var(--gd-blush)', color: 'var(--gd-red)' }}>보상금 상한 8,000원</span>
                    </div>
                    <p style={{ fontSize: 11, color: 'var(--gd-ink)', margin: 0, lineHeight: 1.6 }}>
                      {getReturnCareFee(d1).label} 기준 (2025.08.01 개편). {RETURN_CARE_STATS.nDeliveryFreeNote}.
                    </p>
                  </div>
                )}
              </DSection>
            </div>{/* shipping defaults end */}
            </>)}

            {/* C-PLANT-4TAB — 브랜드/원산지/수입사 + 대체상품 belong to 기본 정보 now.
                They stay physically here but are re-guarded to the basic tab (React
                accumulates all activeTab==='basic' fragments in source order). */}


            {/* C-PLANT-4TAB — back to 배송 정책: 리뷰 포인트·구매평·상품정보고시. */}
            {activeTab === 'shipping' && (<>
            <div className="space-y-2">
              {/* D5 리뷰 포인트 */}
              <DSection icon={<Star size={14}/>} title="리뷰 포인트" summary={`텍스트 ${textReviewPoint}P · 포토 ${photoReviewPoint}P`}>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-x-[22px] gap-y-[18px]">
                  <Field label="텍스트리뷰 (P)">
                    <input className={inp} type="number" value={textReviewPoint} onChange={e => setTextReviewPoint(e.target.value)} />
                  </Field>
                  <Field label="포토/동영상 (P)">
                    <input className={inp} type="number" value={photoReviewPoint} onChange={e => setPhotoReviewPoint(e.target.value)} />
                  </Field>
                  <Field label="무이자 할부 (개월)">
                    <input className={inp} type="number" value={installmentMonths} onChange={e => setInstallmentMonths(e.target.value)} min={0} max={24} />
                  </Field>
                </div>
                {/* B-무이자할부 (원본메모): 상품 단가별 무이자할부 안내 —
                    네이버 스마트스토어센터 공식 문서(diad.co.kr 판매TIP 공지
                    등)로 "판매자부담 무이자할부는 상품등록/수정 화면에서
                    설정 가능"함은 교차검증됐으나, "단가별 몇 개월이 최적"이라는
                    네이버의 공식 기준은 존재하지 않는다(검색 교차검증 결과
                    확인 불가) — var(--gd-ink) 데이터 근거 없는 확정 문구 금지 원칙에
                    따라 "이렇게 하세요"가 아니라 "일반적으로 이렇게들 합니다"
                    수준의 참고 안내로만 프레이밍한다. 확정 조언 아님을 명시. */}
                {(() => {
                  const priceNum = Number(price) || 0;
                  const months = Number(installmentMonths) || 0;
                  if (priceNum <= 0) return null;
                  let guide: { label: string; note: string } | null = null;
                  if (priceNum < 50000) {
                    guide = { label: '5만 원 미만', note: '무이자할부 혜택 대상에서 자주 제외돼요. 일시불 결제 위주 소싱이 무난해요.' };
                  } else if (priceNum < 100000) {
                    guide = { label: '5만~10만 원', note: '2~3개월 무이자를 다는 셀러가 많아요. 카드사·수수료는 스마트스토어센터에서 직접 설정·확인하세요.' };
                  } else {
                    guide = { label: '10만 원 이상', note: '장기 무이자(최대 6개월)를 안내하는 경우가 흔해요. 실제 적용 여부·수수료는 스마트스토어센터 무이자할부 설정에서 최종 확인하세요.' };
                  }
                  return (
                    <div style={{
                      marginTop: 8, padding: '10px 14px', borderRadius: 0,
                      background: 'var(--gd-win-stripe)', border: '1px solid var(--gd-ink)',
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                        <CreditCard size={13} style={{ color: 'var(--gd-ink)' }} />
                        <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--gd-ink)' }}>
                          {guide.label} 상품 · 참고 안내 {months > 0 ? `(현재 ${months}개월 설정)` : ''}
                        </span>
                      </div>
                      <p style={{ margin: 0, fontSize: 11, color: 'var(--gd-ink)', lineHeight: 1.6 }}>{guide.note}</p>
                      <p style={{ margin: '4px 0 0', fontSize: 10, color: 'var(--gd-ink)' }}>
                        참고용 일반 관행이며 네이버 공식 권장 개월수가 아니에요 — 정확한 설정은 스마트스토어센터에서 진행하세요.
                      </p>
                    </div>
                  );
                })()}
                {/* E-2C: Review reward optimal guide */}
                {(() => {
                  const txtP = Number(textReviewPoint) || 0;
                  const phoP = Number(photoReviewPoint) || 0;
                  const isOptimal = txtP >= 500 && phoP >= 1000;
                  return (
                    <div style={{
                      marginTop: 8, padding: '10px 14px', borderRadius: 0,
                      background: isOptimal ? 'var(--gd-win-stripe)' : 'var(--gd-blush)',
                      border: `1px solid ${isOptimal ? 'var(--gd-ink)' : 'var(--gd-red)'}`,
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                        <Star size={13} style={{ color: isOptimal ? 'var(--gd-ink)' : 'var(--gd-red)' }} />
                        <span style={{ fontSize: 12, fontWeight: 700, color: isOptimal ? 'var(--gd-ink)' : 'var(--gd-red)' }}>
                          {isOptimal ? '적립금 최적 설정 완료' : '적립금 권장값 안내'}
                        </span>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--gd-ink-62)', lineHeight: 1.7 }}>
                        <p style={{ margin: '0 0 2px' }}>텍스트 리뷰: <strong>500~1,000원</strong> 권장 (현재 {txtP.toLocaleString()}원)</p>
                        <p style={{ margin: '0 0 2px' }}>포토/동영상 리뷰: <strong>1,000~2,000원</strong> 권장 (현재 {phoP.toLocaleString()}원)</p>
                        <p style={{ margin: '0 0 2px', color: 'var(--gd-ink-62)' }}>베스트 리뷰: 3,000~5,000원 (수동 지급)</p>
                        <p style={{ margin: '4px 0 0', fontSize: 10, color: 'var(--gd-ink-62)' }}>목표 리뷰 작성률: 20~25% (구매확정 대비)</p>
                      </div>
                    </div>
                  );
                })()}
              </DSection>

              {/* D6 구매평/알림 */}
              <DSection icon={<Bell size={14}/>} title="구매평·알림" summary={`구매평 ${reviewVisible}`}>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-x-[22px] gap-y-[18px]">
                  <Field label="구매평 노출">
                    <select className={sel} value={reviewVisible} onChange={e => setReviewVisible(e.target.value)}>
                      <option value="Y">Y (노출)</option>
                      <option value="N">N (비노출)</option>
                    </select>
                  </Field>
                </div>
              </DSection>

            </div>
            </>)}



            </div>{/* tab content end */}

          </div>{/* 좌측 끝 */}

          <ShippingTemplateModal
            open={shippingModalOpen}
            onClose={() => setShippingModalOpen(false)}
            supplierId={selectedSupplierId || undefined}
            onSelect={(t) => applyShippingTemplate(t)}
            // 2026-12-09 — an edit saved inside the modal re-applies to this form
            // when it is the template currently selected here.
            onTemplateSaved={(t) => { if (t?.id && t.id === selectedTemplateId) applyShippingTemplate(t); }}
          />

        {/* NAVER-PARTIAL-SYNC (2026-08-11, 설계 §3-B) — "네이버에도 반영" dryRun
            프리뷰 + confirm 모달. 변경 필드 강조 + 안 바뀐 필드는 "그대로 유지"
            안내. confirm 실행은 #46 GO 게이트(confirm:true && !dryRun) 그대로. */}
        {naverSyncModalOpen && (
          <div style={{
            position: 'fixed', inset: 0, zIndex: 9999,
            background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(4px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24,
          }}>
            <div style={{
              background: '#FFFFFF', borderRadius: 0, width: '100%', maxWidth: 480,
              maxHeight: 'calc(85vh / var(--ui-scale, 1))', overflowY: 'auto',
              boxShadow: 'none',
              border: '1px solid var(--gd-ink)',
            }}>
              <div style={{ padding: '18px 20px', borderBottom: '1px solid var(--gd-ink)', display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 32, height: 32, background: 'var(--gd-red)', borderRadius: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <RefreshCw size={16} color="#FFFFFF" />
                </div>
                <div>
                  <p style={{ fontSize: 14, fontWeight: 800, color: 'var(--gd-ink)', margin: 0 }}>네이버에 반영될 변경사항</p>
                  <p style={{ fontSize: 11.5, color: 'var(--gd-ink-62)', margin: 0 }}>바뀐 필드만 새 값으로, 그 외 필드는 기존 값 그대로 전송돼요</p>
                </div>
              </div>

              <div style={{ padding: 20 }}>
                {naverSyncLoading && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--gd-ink-62)', fontSize: 13, padding: '20px 0', justifyContent: 'center' }}>
                    <Loader size={16} className="animate-spin" /> 네이버 상품 정보를 비교하는 중…
                  </div>
                )}

                {!naverSyncLoading && naverSyncError && (
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: 12, background: 'var(--gd-blush)', border: '1px solid var(--gd-red)', borderRadius: 0, color: 'var(--gd-red)', fontSize: 12.5 }}>
                    <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>{naverSyncError}</span>
                  </div>
                )}

                {!naverSyncLoading && !naverSyncError && naverSyncApplied && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 14, background: 'var(--gd-win-stripe)', border: '1px solid var(--gd-ink)', borderRadius: 0, color: 'var(--gd-ink)', fontSize: 13, fontWeight: 700 }}>
                    <CheckCircle size={16} /> 네이버에 반영했어요
                  </div>
                )}

                {!naverSyncLoading && !naverSyncError && !naverSyncApplied && naverSyncPreview && (
                  <>
                    {naverDirtyFields.length > 0 ? (
                      <div style={{ marginBottom: 14 }}>
                        <p style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--gd-red)', marginBottom: 8 }}>
                          이 필드가 바뀝니다 ({naverDirtyFields.length}개)
                        </p>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          {naverDirtyFields.map((f) => (
                            <span key={f} style={{ fontSize: 12, fontWeight: 700, color: 'var(--gd-red)', background: 'var(--gd-blush)', border: '1px solid var(--gd-ink)', borderRadius: 999, padding: '4px 10px' }}>
                              {NAVER_FIELD_LABELS[f] ?? f}
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div style={{ marginBottom: 14, fontSize: 12.5, color: 'var(--gd-ink-62)' }}>변경된 내용이 없어요.</div>
                    )}

                    <p style={{ fontSize: 11.5, color: 'var(--gd-ink-62)', marginBottom: 4 }}>
                      그 외 {Math.max(Object.keys(NAVER_FIELD_LABELS).length - naverDirtyFields.length, 0)}개 필드는 기존 값 그대로 유지됩니다.
                    </p>

                    {/* dryRun payloadPreview — sanity-check the rebuilt full payload */}
                    {naverSyncPreview.payloadPreview && (
                      <div style={{ marginTop: 14, padding: 12, background: 'var(--gd-win-stripe)', border: '1px solid var(--gd-ink)', borderRadius: 0, fontSize: 12 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}>
                          <span style={{ color: 'var(--gd-ink-62)' }}>상품명</span>
                          <span style={{ color: 'var(--gd-ink)', fontWeight: 600, maxWidth: 260, textAlign: 'right', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{naverSyncPreview.payloadPreview.name}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}>
                          <span style={{ color: 'var(--gd-ink-62)' }}>판매가</span>
                          <span style={{ color: 'var(--gd-ink)', fontWeight: 600 }}>{Number(naverSyncPreview.payloadPreview.salePrice ?? 0).toLocaleString()}원</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}>
                          <span style={{ color: 'var(--gd-ink-62)' }}>카테고리코드</span>
                          <span style={{ color: 'var(--gd-ink)', fontWeight: 600 }}>{naverSyncPreview.payloadPreview.leafCategoryId || '-'}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}>
                          <span style={{ color: 'var(--gd-ink-62)' }}>원산지코드</span>
                          <span style={{ color: 'var(--gd-ink)', fontWeight: 600 }}>{naverSyncPreview.payloadPreview.originAreaInfo?.originAreaCode ?? '-'}</span>
                        </div>
                      </div>
                    )}

                    <p style={{ marginTop: 14, fontSize: 11, color: 'var(--gd-red)', lineHeight: 1.6 }}>
                      이 작업은 네이버 상품 정보를 전체 재전송해요(비가역) — 실행 전 위 내용을 확인하세요.
                    </p>
                  </>
                )}
              </div>

              <div style={{ padding: '14px 20px', borderTop: '1px solid var(--gd-ink)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  type="button"
                  onClick={closeNaverSyncModal}
                  disabled={naverSyncConfirming}
                  style={{ padding: '8px 16px', background: 'var(--gd-win-stripe)', color: 'var(--gd-ink)', border: 'none', borderRadius: 0, fontSize: 12.5, fontWeight: 700, cursor: naverSyncConfirming ? 'not-allowed' : 'pointer' }}
                >
                  {naverSyncApplied ? '닫기' : '취소'}
                </button>
                {!naverSyncApplied && (
                  <button
                    type="button"
                    onClick={() => void confirmNaverSync()}
                    disabled={naverSyncLoading || naverSyncConfirming || naverDirtyFields.length === 0 || !!naverSyncError}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px',
                      background: 'var(--gd-red)', color: '#FFFFFF', border: 'none', borderRadius: 0,
                      fontSize: 12.5, fontWeight: 800,
                      cursor: (naverSyncLoading || naverSyncConfirming || naverDirtyFields.length === 0) ? 'not-allowed' : 'pointer',
                      opacity: (naverSyncLoading || naverSyncConfirming || naverDirtyFields.length === 0) ? 0.5 : 1,
                    }}
                  >
                    {naverSyncConfirming ? <Loader size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                    네이버에 반영
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ── Kkotti template auto-create modal ── */}
        {showTemplateCreateModal && pendingTemplateData && (
          <div style={{
            position: 'fixed', inset: 0, zIndex: 9999,
            background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(4px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24,
          }}>
            <div style={{
              background: '#FFFFFF', borderRadius: 0, width: '100%', maxWidth: 420,
              boxShadow: 'none',
              border: '1px solid var(--gd-ink)', overflow: 'hidden',
            }}>
              {/* Modal header */}
              <div style={{
                padding: '16px 20px 14px',
                background: 'linear-gradient(135deg,var(--gd-blush),var(--gd-blush))',
                borderBottom: '1px solid var(--gd-ink)',
                display: 'flex', alignItems: 'center', gap: 10,
              }}>
                <div style={{
                  width: 38, height: 38, borderRadius: '50%',
                  background: '#FFFFFF', border: '1px solid var(--gd-ink)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 13, fontWeight: 800, color: 'var(--gd-red)', letterSpacing: '-1px', flexShrink: 0,
                }}>^ㅅ^</div>
                <div>
                  <p style={{ fontSize: 14, fontWeight: 800, color: 'var(--gd-red)', margin: 0 }}>
                    배송 레시피가 없어요!
                  </p>
                  <p style={{ fontSize: 11, color: 'var(--gd-red)', margin: 0 }}>
                    꼬띠가 자동으로 만들어드릴게요
                  </p>
                </div>
              </div>

              {/* Template preview */}
              <div style={{ padding: '18px 20px' }}>
                <div style={{
                  background: '#FFFFFF', border: '1px solid var(--gd-ink)',
                  borderRadius: 0, padding: '14px 16px', marginBottom: 14,
                }}>
                  <p style={{ fontSize: 13, fontWeight: 800, color: 'var(--gd-ink)', margin: '0 0 8px' }}>
                    {pendingTemplateData.name}
                  </p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {[
                      ['배송 유형', pendingTemplateData.shippingType === 4 ? '무료' : pendingTemplateData.shippingType === 3 ? '조건부 무료' : '유료'],
                      ['배송비', pendingTemplateData.shippingFee === 0 ? '무료' : `${pendingTemplateData.shippingFee.toLocaleString()}원`],
                      ...(pendingTemplateData.freeThreshold ? [['무료 조건', `${pendingTemplateData.freeThreshold.toLocaleString()}원 이상 구매 시`]] : []),
                      ['반품비', '6,000원'],
                      ['택배사', 'CJ대한통운'],
                    ].map(([label, value]) => (
                      <div key={label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                        <span style={{ color: 'var(--gd-ink-62)', fontWeight: 600 }}>{label}</span>
                        <span style={{ color: 'var(--gd-ink)', fontWeight: 700 }}>{value}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <p style={{ fontSize: 11, color: 'var(--gd-ink-62)', margin: '0 0 14px', lineHeight: 1.5 }}>
                  저장 후 네이버 스마트스토어센터에서 배송 템플릿 등록 후
                  번호를 배송 레시피 페이지에서 입력하시면 엑셀에 자동 반영됩니다.
                </p>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!pendingTemplateData) return;
                      try {
                        const res = await fetch('/api/shipping-templates', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            name: pendingTemplateData.name,
                            code: pendingTemplateData.code,
                            shippingType: pendingTemplateData.shippingType,
                            shippingFee: pendingTemplateData.shippingFee,
                            freeThreshold: pendingTemplateData.freeThreshold ?? null,
                            // RETURN_FEE_ONEWAY_FIX_2026-09-15 (원본메모: "반품
                            // 배송비를 편도 비용으로 적용해야 함, 지금은 두배로
                            // 자동입력") — 실측 확정: 실제로는 입력값의 2배가
                            // 아니라 6000이 완전히 하드코딩돼 있었다(사용자가
                            // 무엇을 입력하든 무시). 확실한 출처(실무팩
                            // "판매자가 처음 설정하는 반품 배송비(편도)는 단순
                            // 변심 기준" — silmupack.com/smartstore-shipping-fee)
                            // 로 반품 배송비는 편도값이 정답임을 재확인. 근본
                            // 수정: 하드코딩 대신 정배송비(shippingFee, 이미
                            // 편도 금액)를 반품/교환 편도 배송비 기본 제안값으로
                            // 사용 — 사용자가 실제로 계산한 값을 반영하고, 이후
                            // 배송템플릿 화면에서 얼마든지 직접 수정 가능.
                            returnFee: pendingTemplateData.shippingFee || 3000,
                            // 네이버 스마트스토어센터의 반품/교환 배송비
                            // 입력필드는 둘 다 "편도" 개념(왕복 곱연산 근거를
                            // 찾지 못함 — #370 재확인 시 왕복설이 사실이면
                            // 정정할 것). 반품비와 동일 기본값 제안.
                            exchangeFee: pendingTemplateData.shippingFee || 3000,
                            courierCode: 'CJGLS',
                            supplierId: pendingTemplateData.supplierId ?? null,
                            isPrimary: false,
                          }),
                        });
                        const created = await res.json();
                        if (created.success && created.template) {
                          const t = created.template;
                          applyShippingTemplate(t);
                        }
                      } catch { /* ignore */ } finally {
                        setShowTemplateCreateModal(false);
                        setPendingTemplateData(null);
                      }
                    }}
                    style={{
                      flex: 1, padding: '10px 0', borderRadius: 0, fontSize: 13,
                      fontWeight: 800, background: 'var(--gd-red)', color: '#FFFFFF',
                      border: 'none', cursor: 'pointer',
                    }}
                  >
                    저장하고 적용
                  </button>
                  <button
                    type="button"
                    onClick={() => { setShowTemplateCreateModal(false); setPendingTemplateData(null); }}
                    style={{
                      padding: '10px 16px', borderRadius: 0, fontSize: 13,
                      fontWeight: 700, background: '#FFFFFF', color: 'var(--gd-ink-62)',
                      border: '1px solid var(--gd-ink)', cursor: 'pointer',
                    }}
                  >
                    나중에
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

          {/* C-11: Right fixed panel 38% */}
          {/* F4(ii): the right rail scrolls vertically; CSS computes overflow-x
              to `auto` too when overflow-y is set, so flush inner cards had
              their focus-rings/active borders side-clipped. Pin overflow-x to
              hidden (no horizontal scrollbar) and add small horizontal padding
              so ring-2/shadow has breathing room. Vertical scroll preserved. */}
          <div className="min-w-0 space-y-[20px] lg:sticky lg:top-[80px] lg:max-h-[calc(100vh/var(--ui-scale,1)-100px)] lg:col-span-4 lg:self-start lg:overflow-y-auto lg:overflow-x-hidden">

            {/* PLANT Tower (P1-e) — flat panels, native structure. The P1-b hero
                metrics, SEO signal chips, and TowerSection collapse-wrapper were
                removed (var(--gd-ink) anti-over-build): every panel keeps its own card +
                title, so there is no duplicate-title double-collapse. Order:
                꿀통지수 → SEO 검색최적화 점수 as the top at-a-glance scores, then
                준비도 / 마진 / AI SEO / 엑셀 매핑. Bindings stay live: 판매가 →
                실마진·꿀통지수, 검색최적화 입력 → SEO 점수. */}

            {/* 꿀통지수 — top at-a-glance score (native card + title) */}
            <SeedWin title="꿀통지수 — Honey Index">
            <HoneyScorePanel
              salePrice={Number(price) || 0}
              supplierPrice={Number(supplierPrice) || 0}
              categoryId={categoryId || undefined}
              productName={productName || undefined}
              keywords={aiKeywords}
              tags={seoTags}
              hasMainImage={!!mainImage.trim()}
              hasDescription={description.length > 50}
              hasDiscountSet={!!discountValue && Number(discountValue) > 0}
              shipping={{ shippingFeeType: deliveryFeeType, shippingFee: Number(basicDeliveryFee) || 3000 }}
              instantDiscount={{ unit: discountUnit === '%' ? 'PERCENT' : 'WON', value: Number(discountValue) || 0 }}
            />
            </SeedWin>

            {/* SEO 검색최적화 점수 — directly below 꿀통지수 (E4), the second
                at-a-glance score. Replaces the removed 5 signal chips (E3): its
                체크 항목 checklist already covers 상품명 길이/브랜드/키워드/카테고리. */}
            <SeedWin title="검색 최적화 점수">
            <div className="p-4 space-y-3" style={{ fontVariantNumeric: 'tabular-nums' }}>
              <div className="flex items-center justify-end">
                <span className={`text-3xl font-extrabold ${seoColor}`}>{seoResult.score}점</span>
              </div>
              <div className="flex items-center gap-2">
                <span className={`text-lg font-bold px-3 py-1 rounded-full ${
                  seoResult.grade === 'S' ? 'bg-white text-[var(--gd-ink)]' :
                  seoResult.grade === 'A' ? 'bg-white text-[var(--gd-ink)]' :
                  seoResult.grade === 'B' ? 'bg-[var(--gd-blush)] text-[var(--gd-red)]' : 'bg-[var(--gd-blush)] text-[var(--gd-red)]'
                }`}>등급 {seoResult.grade}</span>
                <div className="flex-1 bg-white/60 rounded-full h-2.5">
                  <div className={`h-2.5 rounded-full transition-all duration-500 ${
                    seoResult.score >= 80 ? 'bg-[var(--gd-ink)]' : seoResult.score >= 60 ? 'bg-[var(--gd-red)]' : 'bg-[var(--gd-red)]'
                  }`} style={{ width: `${seoResult.score}%` }} />
                </div>
              </div>
              {/* 체크 항목 */}
              <div className="space-y-1">
                {seoResult.checks.slice(0, 5).map((c, i) => (
                  <div key={i} className="flex items-center justify-between bg-white/70 rounded-none px-2.5 py-1.5 text-xs">
                    <span className="text-[var(--gd-ink-62)]">{c.label}</span>
                    <span className={c.ok ? 'text-[var(--gd-ink)] font-bold' : 'text-[var(--gd-red)]'}>{c.ok ? `+${c.point}` : '0'}</span>
                  </div>
                ))}
              </div>
              {/* 개선 제안 */}
              {seoResult.suggestions.length > 0 && (
                <div className="space-y-1">
                  {seoResult.suggestions.slice(0, 2).map((s, i) => (
                    <p key={i} className="text-xs text-[var(--gd-ink-62)] bg-white/60 rounded-none px-2.5 py-1.5">{s}</p>
                  ))}
                </div>
              )}
            </div>
            </SeedWin>

            {/* 업로드 / 수정 준비도 -- shown in edit mode or when key fields are filled */}
            {(() => {
              const isEditMode = !!searchParams?.get('edit');
              const hasContent = !!productName.trim() || !!price;
              if (!isEditMode && !hasContent) return null;
              // 2026-09-02 (category_id 백필 방향전환): naverCategoryCode와
              // 별개로, 내부 DB 분류(category_id)를 상품명만으로 확신할 수
              // 있는지 매처로 재확인 — 확신 없으면 자동확정 대신 사람에게
              // 후보를 보여주고 확인을 유도한다(억지 연결 금지, #352/#353).
              const trimmedName = productName.trim();
              const categoryResolution = trimmedName ? resolveConfidentCategory(trimmedName) : null;
              const categoryDbConfirmNeeded = !!trimmedName && !categoryResolution;
              const categoryCandidates = categoryDbConfirmNeeded
                ? matchDeterministicCategories(trimmedName, 3)
                : [];
              const rd = calcUploadReadiness({
                naverCategoryCode: categoryId || undefined,
                categoryDbConfirmNeeded,
                keywords: aiKeywords,
                tags: seoTags,
                name: productName,
                mainImage: mainImage || undefined,
                images: additionalImages ? additionalImages.split(',').map(s => s.trim()).filter(Boolean) : [],
                shippingTemplateId: selectedTemplateId || undefined,
                salePrice: Number(price) || 0,
                supplierPrice: Number(supplierPrice) || 0,
                shippingFee: Number(basicDeliveryFee) || 3000,
                shipping_fee_type: deliveryFeeType,
                supplierShippingFee: supplierShipFee !== '' && Number.isFinite(Number(supplierShipFee)) ? Number(supplierShipFee) : undefined,
                freeShippingThreshold: deliveryFeeType === '조건부 무료' ? Number(conditionalFreeAmount) || undefined : undefined,
                customer_benefit: { discountValue: Number(discountValue) || 0, discountUnit: discountUnit === '%' ? 'PERCENT' : 'WON' },
              });
              // D2-PLAN: this screen shows state in red and ink only.
              const col = rd.score >= 80 ? '#201010' : '#E62310';
              const gs = { border: '#201010', bg: '#FFFFFF', color: col };
              return (
                <div style={{ background: '#FFFFFF', border: `1px solid ${gs.border}`, borderRadius: 0, overflow: 'hidden' }}>
                  <div style={{ padding: '12px 16px 10px', borderBottom: `1px solid ${gs.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div style={{ width: 10, height: 10, borderRadius: '50%', background: col, flexShrink: 0 }} />
                      <p style={{ fontSize: 13, fontWeight: 800, color: 'var(--gd-ink)', margin: 0 }}>
                        {isEditMode ? '수정 준비도' : '업로드 준비도'}
                      </p>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 18, fontWeight: 900, color: col }}>{rd.score}%</span>
                      <span style={{ fontSize: 11, fontWeight: 800, padding: '2px 8px', borderRadius: 99, background: gs.bg, color: gs.color, border: `1px solid ${gs.border}` }}>
                        {rd.grade}
                      </span>
                    </div>
                  </div>
                  <div style={{ padding: '10px 16px' }}>
                    {/* Score bar */}
                    <div style={{ height: 6, background: 'var(--gd-blush)', borderRadius: 99, overflow: 'hidden', marginBottom: 10 }}>
                      <div style={{ width: `${rd.score}%`, height: '100%', background: col, borderRadius: 99, transition: 'width 0.5s ease' }} />
                    </div>
                    {/* Failed items list */}
                    {rd.failed.length === 0 ? (
                      <p style={{ fontSize: 12, color: 'var(--gd-ink)', fontWeight: 700, textAlign: 'center', padding: '4px 0' }}>
                        모든 항목 통과 — 업로드 준비 완료!
                      </p>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {rd.failed.map(item => (
                          <div key={item.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                              <div style={{ width: 4, height: 4, borderRadius: '50%', background: col, flexShrink: 0, marginTop: 5 }} />
                              <p style={{ fontSize: 11, color: 'var(--gd-ink-62)', margin: 0, lineHeight: 1.4 }}>{item.message}</p>
                            </div>
                            {item.id === 'category_db_ref' && categoryDbConfirmNeeded && categoryCandidates.length > 0 && (
                              <div style={{ marginLeft: 10, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                                {categoryCandidates.map((c, i) => (
                                  <button
                                    key={i}
                                    type="button"
                                    onClick={() => {
                                      // 사람이 직접 클릭해야만 확정 — 자동확정 아님(#352/#353).
                                      setD1(c.d1); setD2(c.d2); setD3(c.d3);
                                      if (c.d4) setD4(c.d4);
                                      catPickedRef.current = true;
                                      setCatTab('drill');
                                    }}
                                    style={{ fontSize: 10, color: 'var(--gd-red)', background: 'var(--gd-blush)', border: '1px solid var(--gd-red)', borderRadius: 99, padding: '2px 8px', cursor: 'pointer' }}
                                  >
                                    {[c.d1, c.d2, c.d3, c.d4].filter(Boolean).join(' > ')}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* 마진 어드바이저 — shown when category D3 is selected, works with or without crawling */}
            {d1 && d3 && (
              <MarginAdvisorPanel
                d1={d1}
                d2={d2}
                d3={d3}
                supplierPrice={Number(supplierPrice) || 0}
                salePrice={Number(price) || 0}
                shippingFee={Number(basicDeliveryFee) || 3000}
                shippingFeeType={deliveryFeeType}
                instantDiscount={Number(discountValue) || 0}
                discountUnit={discountUnit === '%' ? '%' : 'won'}
                onApplySalePrice={v => setPrice(String(v))}
              />
            )}

            {/* 실전 마진 계산 */}
            <SeedWin title="실전 마진 계산기">
            <div style={{ padding: 16 }}>
            <MarginCalculator
              supplierPrice={Number(supplierPrice) || 0}
              salePrice={Number(price) || 0}
              instantDiscount={Number(discountValue) || 0}
              discountUnit={discountUnit === '%' ? '%' : 'won'}
              shippingFee={Number(basicDeliveryFee) || 3000}
              shippingFeeType={deliveryFeeType}
              freeShippingThreshold={deliveryFeeType === '조건부 무료' ? Number(conditionalFreeAmount) || undefined : undefined}
              supplierShippingFee={supplierShipFee !== '' && Number.isFinite(Number(supplierShipFee)) ? Number(supplierShipFee) : undefined}
              supplierShippingFeeKnown={supplierShipFeeKnown}
              categoryPath={
                [d1, d2, d3, d4].filter(Boolean).join(' > ') || undefined
              }
              categoryCode={categoryId || undefined}
              onSupplierPriceChange={v => setSupplierPrice(String(v))}
              onSalePriceChange={v => setPrice(String(v))}
              onInstantDiscountChange={v => {
                setDiscountValue(String(v));
              }}
              onDiscountUnitChange={u => setDiscountUnit(u === '%' ? '%' : '원')}
              onCategoryChange={cat => {
                const found = NAVER_CATEGORIES_FULL.find(c => c.code === cat.code);
                if (found) {
                  catPickedRef.current = true;
                  setD1(found.d1); setD2(found.d2); setD3(found.d3); setD4(found.d4);
                }
              }}
            />
            </div>
            </SeedWin>

            {/* AI SEO 분석 */}
            <NaverSEOWorkflow
              productName={productName}
              categoryPath={[d1, d2, d3, d4].filter(Boolean).join(' > ') || undefined}
              categoryCode={categoryId || undefined}
              description={description || undefined}
              price={Number(price) || undefined}
              supplierPrice={Number(supplierPrice) || undefined}
              currentKeywords={aiKeywords.length > 0 ? aiKeywords : undefined}
              autoRun={searchParams?.get('autoSeo') === '1'}
              onApplyCategory={(code, nd1, nd2, nd3, nd4) => {
                catPickedRef.current = true;
                setD1(nd1); setD2(nd2); setD3(nd3); setD4(nd4);
                setCatTab('drill');
              }}
              onApplyKeywords={kws => setAiKeywords(kws)}
              onApplyProductName={name => setProductName(name)}
              onApplyTags={tags => setSeoTags(tags)}
              onApplyHook={hook => { setSeoHook(hook); setSeoHookIsDraft(false); }}
            />

            {/* 엑셀 매핑 미리보기 */}
            <div className="bg-white border border-[var(--gd-ink)] rounded-none p-4 shadow-none" style={{ fontVariantNumeric: 'tabular-nums' }}>
              <h3 className="font-bold text-[var(--gd-ink)] text-sm mb-3">엑셀 매핑 미리보기</h3>
              <div className="space-y-1.5 text-xs">
                {[
                  // IMAGE-SPLIT (#163) — three image columns mirror the Naver 일괄등록
                  // 양식 1:1 (대표이미지 / 추가이미지 / 상품상세정보), restoring the
                  // 3-split that the single-zone regression had collapsed.
                  { label: '대표 썸네일 (컬럼 18)', value: mainImage.trim() ? '1개' : '-' },
                  { label: '추가 썸네일 (컬럼 19)', value: additionalImagesArr.length > 0 ? `${additionalImagesArr.length}개` : '-' },
                  { label: '상세페이지 이미지 (컬럼 20)', value: detailImagesArr.length > 0 ? `${detailImagesArr.length}개` : '-' },
                  { label: '카테고리코드', value: categoryId || '-' },
                  { label: '판매가', value: price ? `${Number(price).toLocaleString()}원` : '-' },
                  { label: '할인율', value: discountValue ? `${discountValue}${discountUnit}` : '-' },
                  { label: '배송비', value: `${Number(basicDeliveryFee).toLocaleString()}원 (${deliveryFeeType})` },
                  { label: '택배사', value: courierCode },
                  { label: '반품배송비', value: `${Number(returnFee).toLocaleString()}원` },
                  { label: '원산지코드', value: originCode },
                  { label: '브랜드', value: brand },
                  { label: '리뷰포인트', value: `텍스트 ${textReviewPoint}P · 포토 ${photoReviewPoint}P` },
                  { label: '상품정보고시', value: noticeTemplateCode || '미입력' },
                ].map(row => (
                  <div key={row.label} className="flex justify-between items-center py-1 border-b border-[var(--gd-win-rule)]">
                    <span className="text-[var(--gd-ink-62)]">{row.label}</span>
                    <span className={`font-medium ${row.value === '-' || row.value === '미입력' ? 'text-[var(--gd-red)]' : 'text-[var(--gd-ink)]'}`}>
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>

          </div>{/* 우측 끝 */}
        </div>{/* flex 끝 */}
        <div className="gd-cut" aria-hidden="true" style={{ marginTop: 32 }} />
      </div>

      {/* ── Platform Modal (add / edit) ── */}
      {platQuickOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="bg-white rounded-none shadow-none w-full max-w-sm mx-4 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-[var(--gd-ink)] text-base">
                {platQuickMode === 'edit' ? '플랫폼 수정' : '플랫폼 빠른 추가'}
              </h2>
              <button onClick={() => setPlatQuickOpen(false)} className="text-[var(--gd-ink-62)] hover:text-[var(--gd-ink-62)] text-xl leading-none">×</button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-[var(--gd-ink-62)] mb-1 block">플랫폼 이름 *</label>
                <input
                  className={inp}
                  value={platQuickName}
                  onChange={e => {
                    const val = e.target.value;
                    setPlatQuickName(val);
                    if (platQuickMode === 'add') setPlatQuickCode(quickAutoCode(val));
                  }}
                  placeholder="예) 도매매, 도매꾹, 자체제작"
                  autoFocus
                />
              </div>
              <div>
                <label className="text-xs font-medium text-[var(--gd-ink-62)] mb-1 block">
                  플랫폼 코드 {platQuickMode === 'add' && <span className="font-normal text-[var(--gd-ink-62)]">* (영문 대문자 2~5자, 추후 변경 불가)</span>}
                  {platQuickMode === 'edit' && <span className="font-normal text-[var(--gd-ink-62)]">(변경 불가)</span>}
                </label>
                <input
                  className={inp + (platQuickMode === 'edit' ? ' bg-[var(--gd-win-stripe)] opacity-60 cursor-not-allowed' : '')}
                  value={platQuickCode}
                  onChange={e => platQuickMode === 'add' && setPlatQuickCode(e.target.value.replace(/[^a-zA-Z0-9]/g,'').toUpperCase().slice(0,5))}
                  placeholder="예) DMM, DMK, OWN"
                  readOnly={platQuickMode === 'edit'}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-[var(--gd-ink-62)] mb-1 block">URL (선택)</label>
                <input
                  className={inp}
                  value={platQuickUrl}
                  onChange={e => setPlatQuickUrl(e.target.value)}
                  placeholder="https://domeme.com"
                />
              </div>
            </div>
            {platQuickError && <p className="text-xs text-[var(--gd-red)] font-medium">{platQuickError}</p>}
            <div className="flex gap-2 pt-1">
              <button onClick={() => setPlatQuickOpen(false)} className="flex-1 py-2.5 border border-[var(--gd-ink)] rounded-none text-sm text-[var(--gd-ink-62)] hover:bg-[var(--gd-win-stripe)] transition">취소</button>
              <button
                onClick={saveQuickPlatform}
                disabled={platQuickSaving}
                className="flex-1 py-2.5 bg-[var(--gd-red)] hover:bg-[var(--gd-ink)] disabled:opacity-50 text-white rounded-none text-sm font-bold transition"
              >
                {platQuickSaving ? '저장 중...' : platQuickMode === 'edit' ? '수정 완료' : '추가하기'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Supplier Modal (add / edit) ── */}
      {supQuickOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="bg-white rounded-none shadow-none w-full max-w-sm mx-4 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-[var(--gd-ink)] text-base">
                {supQuickMode === 'edit' ? '공급사 수정' : '공급사 빠른 추가'}
              </h2>
              <button onClick={() => setSupQuickOpen(false)} className="text-[var(--gd-ink-62)] hover:text-[var(--gd-ink-62)] text-xl leading-none">×</button>
            </div>
            <div className="space-y-3">
              {/* Platform — DB-driven, disabled on edit */}
              <div>
                <label className="text-xs font-medium text-[var(--gd-ink-62)] mb-1 block">플랫폼</label>
                <select
                  className={sel + (supQuickMode === 'edit' ? ' bg-[var(--gd-win-stripe)] opacity-60 cursor-not-allowed' : '')}
                  value={supQuickPlatformCode}
                  onChange={e => supQuickMode === 'add' && setSupQuickPlatformCode(e.target.value)}
                  disabled={supQuickMode === 'edit'}
                >
                  <option value="">플랫폼 선택</option>
                  {platforms.map(p => <option key={p.id} value={p.code}>{p.name} ({p.code})</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-[var(--gd-ink-62)] mb-1 block">공급사 이름 *</label>
                <input
                  className={inp}
                  value={supQuickName}
                  onChange={e => {
                    const val = e.target.value;
                    setSupQuickName(val);
                    if (supQuickMode === 'add') setSupQuickAbbr(quickAutoCode(val).slice(0, 3));
                  }}
                  placeholder="예) 홈리빙 공급사"
                  autoFocus
                />
              </div>
              <div>
                <label className="text-xs font-medium text-[var(--gd-ink-62)] mb-1 block">약어 (abbr) * <span className="text-[var(--gd-ink-62)] font-normal">2~4자 대문자</span></label>
                <input
                  className={inp}
                  value={supQuickAbbr}
                  onChange={e => setSupQuickAbbr(e.target.value.replace(/[^a-zA-Z0-9]/g,'').toUpperCase().slice(0,4))}
                  placeholder="예) HLV, GDN"
                />
                <p className="mt-1 text-xs text-[var(--gd-ink-62)]">SKU — <span className="font-mono text-[var(--gd-red)]">{supQuickPlatformCode || '??'}-{supQuickAbbr || '???'}-상품번호</span></p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-medium text-[var(--gd-ink-62)] mb-1 block">기본 마진율 (%)</label>
                  <input
                    className={inp}
                    type="number"
                    value={supQuickMargin}
                    onChange={e => setSupQuickMargin(e.target.value)}
                    min={0} max={100} placeholder="30"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[var(--gd-ink-62)] mb-1 block">연락처 (선택)</label>
                  <input
                    className={inp}
                    value={supQuickContact}
                    onChange={e => setSupQuickContact(e.target.value)}
                    placeholder="010-0000-0000"
                  />
                </div>
              </div>
            </div>
            {supQuickError && <p className="text-xs text-[var(--gd-red)] font-medium">{supQuickError}</p>}
            <div className="flex gap-2 pt-1">
              <button onClick={() => setSupQuickOpen(false)} className="flex-1 py-2.5 border border-[var(--gd-ink)] rounded-none text-sm text-[var(--gd-ink-62)] hover:bg-[var(--gd-win-stripe)] transition">취소</button>
              <button
                onClick={saveQuickSupplier}
                disabled={supQuickSaving}
                className="flex-1 py-2.5 bg-[var(--gd-red)] hover:bg-[var(--gd-ink)] disabled:opacity-50 text-white rounded-none text-sm font-bold transition"
              >
                {supQuickSaving ? '저장 중...' : supQuickMode === 'edit' ? '수정 완료' : '추가하기'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

export default function NewProductPage() {
  return (
    <Suspense fallback={
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 'calc(100vh / var(--ui-scale, 1))' }}>
        <div style={{ width: 32, height: 32, border: '3px solid var(--gd-ink)', borderTop: '3px solid var(--gd-red)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
      </div>
    }>
      <NewProductPageInner />
    </Suspense>
  );
}
