'use client';

// src/app/studio/page.tsx
//
// C-STUDIO-UX (2026-06-23): premium 3-column "온실 아틀리에" atelier.
//   Top    — StudioStepper (썸네일 랩 -> 상세 캔버스 -> SEO 부스터 -> 발행 검토)
//   Left   — 도구함  : compact product picker + AssetBrowser (정원 창고/템플릿/폰트)
//   Center — 개화 작업대 : device toggle + live preview + step cards
//   Right  — 검색 생장 관제탑 : ControlTower (surfaces dryRun gate / DNA / diagnosis)
//
// PRESERVE-ONLY restructure (#132): every existing card + hook is reused as-is
// (useStudioActions / useEngineStrategy / engine panels). The cards were merely
// relocated from the old WorkbenchShell+WorkbenchTabs right rail into stepper
// groups. No validation/publish/dryRun logic changed — the control tower only
// VISUALIZES already-fetched state. Detail-page assembly (DetailPageCard +
// SlotFunnelBoard) is the single home here (#131).
//
// Cards stay mounted across steps (display toggle) so per-card state survives
// step switches, matching the previous tab behaviour.

import { Children, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { onProductMutated } from '@/lib/events/product-mutated';
import { Palette, Loader2, Image as ImageIcon, Check, Monitor, Smartphone, Warehouse, FlaskConical, NotebookText, ArrowLeft, Layers } from 'lucide-react';
import strings from '@/lib/i18n/studio-strings.ko.json';
import {
  DiagnosisCard,
  ThumbnailCard,
  DetailPageCard,
  ActionsCard,
  AssetBrowser,
  useStudioActions,
  fmtPrice,
  type ProductRow,
} from '@/components/studio';
import {
  WorkbenchCanvas,
  JobLifecyclePanel,
  ActivityTimeline,
  MoodCameraPanel,
} from '@/components/studio/workbench';
// SLOT FUNNEL BOARD SF-1 — read-only 7-section detail assembly board.
import DetailAssemblyBoard from '@/components/studio/assembly/DetailAssemblyBoard';
import ThumbnailGalleryBoard from '@/components/studio/gallery/ThumbnailGalleryBoard';
import StudioHandoffPanel from '@/components/studio/handoff/StudioHandoffPanel';
// STUDIO_STEP2B_2026-12-11 — detail canvas (design §3/§6): center board + right seed panel.
import DetailCanvasBoard from '@/components/studio/detail/DetailCanvasBoard';
import SeedInfoPanel from '@/components/studio/detail/SeedInfoPanel';
import { useDetailCanvas } from '@/components/studio/detail/useDetailCanvas';
import detailStrings from '@/components/studio/detail/DetailCanvas.strings.ko.json';
import ErrorBoundary from '@/components/common/ErrorBoundary';
import {
  CategoryDnaCard,
  SlotFunnelBoard,
  PrePublishGatePanel,
  useEngineStrategy,
} from '@/components/studio/engine';
import {
  AtelierShell,
  StudioStepper,
  ControlTower,
  KkottiGuide,
  type AtelierStepKey,
  type AtelierSidebarTab,
} from '@/components/studio/atelier';
import { Collapsible, StatusBadge, type StatusTone } from '@/components/common';

// UX-v2.1 — step -> asset stages the 도구함 (AssetBrowser) defaults to showing.
// Stages mirror the canonical taxonomy (source/cutout/plate/reference/composite/
// thumbnail/detail/archive). Product-agnostic; "전체 보기" always restores all.
const STEP_STAGES: Record<AtelierStepKey, string[]> = {
  thumbnail: ['source', 'cutout', 'plate', 'reference', 'composite', 'thumbnail'],
  detail: ['composite', 'detail'],
  seo: ['thumbnail', 'detail'],
  publish: ['thumbnail', 'detail', 'archive'],
};

// ── Main inner ────────────────────────────────────────────────────────────

// STUDIO_LEGACY_HIDE_2026-09-24 (owner decision): only the new master-plan
// features (docs/design/STUDIO_MASTER_PLAN_FINAL_2026-09-24.md) are visible.
// The pre-rebuild studio surfaces did not work reliably and their layout was
// confusing, so they are hidden -- NOT deleted. Flip this one switch to bring
// every legacy surface back at once when a later rebuild needs them.
const SHOW_LEGACY_STUDIO = false;

function StudioInner() {
  const searchParams = useSearchParams();
  const initialProductId = searchParams.get('product');
  // Deep-link step (engine intervention deepLinks: ?tab=analyze|image|publish).
  const tabParam = searchParams.get('tab');
  const initialStep: AtelierStepKey =
    tabParam === 'publish' ? 'publish'
      : (tabParam === 'image' || tabParam === 'seo') ? 'detail'
        : 'thumbnail';

  // Stepper + device-preview state (page-owned).
  const [step, setStep] = useState<AtelierStepKey>(initialStep);
  // FLOATING_DOCK_2026-09-10 -- Gemini UI note's "맥락 보존형 하단 플로팅
  // 도크" idea, scoped safely: instead of floating the whole 607-line
  // DetailAssemblyBoard (which would cover the live preview above it), only
  // a small always-visible progress summary floats at the workspace bottom.
  // Clicking it scrolls to the actual board -- no duplicate UI, no risk of
  // blocking other work.
  const [assemblyProgress, setAssemblyProgress] = useState<{ filled: number; total: number } | null>(null);
  const [device, setDevice] = useState<'pc' | 'mobile'>('pc');

  // Product list state (page-specific — the hook only knows about a single
  // selected productId, not the list)
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [productsLoading, setProductsLoading] = useState(true);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(initialProductId);

  // Fetch the product list. Reused on mount and on a product-mutation broadcast
  // (#62) so the header/canvas mainImage refreshes after an asset-browser action.
  const loadProducts = useCallback(async () => {
    try {
      const res = await fetch('/api/products?sortBy=createdAt&sortOrder=desc', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const list: ProductRow[] = (json.products ?? json ?? []).map((p: ProductRow) => ({
        id: p.id, name: p.name,
        mainImage: p.mainImage ?? null,
        category: p.category ?? null,
        brand: p.brand ?? null,
        supplierPrice: p.supplierPrice ?? null,
        aiScore: p.aiScore ?? null,
        status: p.status,
        naverProductId: p.naverProductId ?? null,
      }));
      setProducts(list);
      // Auto-select the most recent product only when nothing is already
      // selected. Functional update reads the live state (prev) instead of
      // the stale `selectedId` closure captured at mount — otherwise a
      // ?product= prefill (initialProductId) gets clobbered by list[0].
      if (list.length > 0) setSelectedId((prev) => prev ?? list[0].id);
    } catch (err) {
      setProductsError(err instanceof Error ? err.message : String(err));
    } finally {
      setProductsLoading(false);
    }
  }, []);

  // Fetch on mount.
  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  // #62 — refetch when a sibling view (asset browser) mutates a product.
  useEffect(() => onProductMutated(() => void loadProducts()), [loadProducts]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedId) ?? null,
    [products, selectedId],
  );

  // All Studio action state + handlers live in the shared hook so PLANT
  // (Phase 3-C-2) can call it with savedProductId and get the same flow.
  const actions = useStudioActions(selectedId);

  // Engine Stage 1 — one fetch feeds the DNA card / slot funnel / publish gate
  // AND the control tower visualization. Single source of truth (#132).
  const engine = useEngineStrategy(selectedId);

  // Step 2-B detail canvas. Loaded on the first visit to the detail step and
  // kept mounted afterwards, so unsaved edits survive step switches (the leave
  // guard inside the hook stays active the whole time).
  const [detailVisited, setDetailVisited] = useState(step === 'detail');
  useEffect(() => {
    if (step === 'detail') setDetailVisited(true);
  }, [step]);
  const detailCanvas = useDetailCanvas(detailVisited ? selectedId : null);

  // Switching products discards the canvas draft — ask first when it is dirty.
  const selectProduct = useCallback((id: string | null) => {
    if (detailCanvas.dirty && !window.confirm(detailStrings.board.leaveConfirm)) return;
    setSelectedId(id);
  }, [detailCanvas.dirty]);

  // canPublish depends on the caller's view of hasNaverId, so the hook
  // leaves it to the page to compute.
  const hasNaverId = !!selectedProduct?.naverProductId;
  const canPublish = actions.hasSavedAsset && hasNaverId && !actions.publishBusy;

  // ── Toolbox (left rail) ─────────────────────────────────────────────────
  const a = strings.atelier;
  const toolboxSlot: ReactNode = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <header>
        <h2 style={{ margin: 0, fontSize: 13, fontWeight: 900, color: 'var(--gp-ink-900)' }}>
          {a.toolbox.title}
        </h2>
        <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--gp-ink-500)' }}>
          {a.toolbox.subtitle}
        </p>
      </header>

      {/* Compact product picker — Studio is entered with a product preselected
          (#131), but the seller can still switch products without leaving. */}
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--gp-ink-700)' }}>
          {a.toolbox.productPicker}
        </span>
        {productsLoading ? (
          <span style={{ fontSize: 11, color: 'var(--gp-ink-500)' }}>{strings.productList.loading}</span>
        ) : products.length === 0 ? (
          <span style={{ fontSize: 11, color: 'var(--gp-ink-500)', lineHeight: 1.5 }}>{a.toolbox.noProduct}</span>
        ) : (
          <select
            value={selectedId ?? ''}
            onChange={(e) => selectProduct(e.target.value || null)}
            style={{
              padding: '8px 10px', fontSize: 12, fontWeight: 600,
              color: 'var(--gp-ink-900)', background: '#fff',
              border: '1px solid var(--color-border)', borderRadius: 10,
              outline: 'none', cursor: 'pointer',
            }}
          >
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        )}
        {productsError && (
          <span style={{ fontSize: 11, color: '#b91c1c' }}>
            {strings.productList.error}: {productsError}
          </span>
        )}
      </label>

      {/* The 도구함 itself — live-verified AssetBrowser (정원 창고 / 템플릿 / 폰트,
          stage groups + 미적용 badges intact). UX-v2.1: defaults to the active
          step's stages; 전체 보기 토글 restores full access. */}
      {SHOW_LEGACY_STUDIO && (
        <AssetBrowser
          productId={selectedProduct?.id ?? null}
          focusStages={STEP_STAGES[step]}
          focusLabel={a.steps[step]}
        />
      )}
    </div>
  );

  // ── Step cards (heavy forms) — relocated to 배양실 (S2-B.1) ────────────────
  // #132/#147 relocate-only: the step input/generation cards (Firefly prompt /
  // mood→camera / AI diagnosis / detail-template / background select, carried by
  // the thumbnail·detail·seo·publish cards) were reparented from the center
  // canvas into the 배양실 (cultivation) sidebar panel. Every handler/state
  // binding is unchanged — they read the page-level `actions` / `engine` / `step`;
  // only the JSX parent moved. Step-sync (each step shows its own cards) is
  // inherent in StepGroup's `step` gating; the S2-B.2 reveal polish builds on it.
  // The 꼬띠 guide bubble + live preview stay in the center workspace.
  // ROBUST-1 (#62/#82): each direct child card is isolated by its own ErrorBoundary
  // so a render fault in one card never blanks the whole step canvas — siblings keep
  // rendering, and the failed card shows a panel-level diagnostic (no silent blank).
  //
  // STEP_GROUP_STABLE_IDENTITY_FIX_2026-09-21 (#23 근본수정, part 3 — the real
  // cause of "content exists in DOM but is invisible"): this was previously a
  // plain arrow function defined inline in the component body, so React saw a
  // BRAND NEW component type on every single re-render of StudioPage (unrelated
  // state changes included — polling, hover, etc.). React unmounts+remounts a
  // component whose type reference changes, which restarted the CSS entrance
  // animation (kk-step-reveal, opacity:0 -> 1 over 0.22s) from scratch every
  // time — confirmed live: after 3+ seconds the active step's computed style
  // was still opacity:0, animationPlayState:"running", because it kept getting
  // reset before ever reaching frame 2. The content was always correctly in
  // the DOM (verified via elementFromPoint returning real board text) — this
  // is why it never showed up in screenshots despite passing every "is it in
  // the DOM" check. useCallback stabilizes the function reference so React
  // reuses the same component instance across re-renders (remounting only
  // when `step`/`a` actually change, which is the correct/intended time for
  // the reveal animation to replay).
  const StepGroup = useCallback(
    ({ when, children }: { when: AtelierStepKey; children: ReactNode }) => (
      <div
        hidden={step !== when}
        className={step === when ? 'kk-step-reveal' : undefined}
        style={{ display: step === when ? 'flex' : 'none', flexDirection: 'column', gap: 'var(--space-4)' }}
      >
        {Children.map(children, (child, i) => (
          <ErrorBoundary key={i} label={a.steps[when]}>{child}</ErrorBoundary>
        ))}
      </div>
    ),
    [step, a],
  );

  // S2-B.2 — per-step completion status derived from EXISTING actions/engine
  // state only (no new scoring logic, #132). neutral=미작업 · warning=진행 ·
  // success=완료, surfaced via the shared StatusBadge tones (#55 product-agnostic).
  const stepStatusMap: Record<AtelierStepKey, 'todo' | 'progress' | 'done'> = {
    thumbnail: actions.thumbBusy ? 'progress' : (actions.thumbnails ? 'done' : 'todo'),
    detail: actions.detailBusy ? 'progress' : (actions.detail ? 'done' : 'todo'),
    seo: engine.loading ? 'progress' : (engine.data?.dna ? 'done' : 'todo'),
    publish: (actions.publishBusy || actions.saveBusy) ? 'progress' : (actions.hasSavedAsset ? 'done' : 'todo'),
  };
  const STEP_STATUS_TONE: Record<'todo' | 'progress' | 'done', StatusTone> = {
    todo: 'neutral', progress: 'warning', done: 'success',
  };
  const STEP_KEYS: AtelierStepKey[] = ['thumbnail', 'detail', 'seo', 'publish'];

  const cultivationSlot: ReactNode = selectedProduct ? (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', minWidth: 0 }}>
      {/* S2-B.2 — traffic-light step StatusCards + REVEAL nav. Each row shows a
          step + its 미작업/진행/완료 status (from existing state); clicking reveals
          that step's form below (active highlighted, only the active form shows). */}
      <div role="tablist" aria-label={a.stepStatus.label} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {STEP_KEYS.map((k) => {
          const st = stepStatusMap[k];
          const active = step === k;
          return (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setStep(k)}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
                padding: '8px 11px', borderRadius: 10, cursor: 'pointer', minWidth: 0, textAlign: 'left',
                border: active ? '1.5px solid var(--brand-red)' : '1px solid var(--color-border)',
                background: active ? 'var(--pink-soft)' : 'var(--color-surface)',
                transition: 'background 0.12s, border-color 0.12s',
              }}
            >
              <span style={{
                fontSize: 12.5, fontWeight: active ? 800 : 600,
                color: active ? 'var(--brand-red)' : 'var(--gp-ink-700)',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0,
              }}>
                {a.steps[k]}
              </span>
              <StatusBadge tone={STEP_STATUS_TONE[st]}>{a.stepStatus[st]}</StatusBadge>
            </button>
          );
        })}
      </div>
      {/* ── Step 1: 썸네일 랩 ─────────────────────────────────────────────── */}
      {/* UX-v2.3 — primary card (썸네일) leads expanded; supporting cards
          (진단·무드) fold by default so attention lands on one task. */}
      <StepGroup when="thumbnail">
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
          productName={selectedProduct.name}
          category={selectedProduct.category}
        />
        <Collapsible tone="secondary" defaultOpen={false} title={strings.diagnosis.title}>
          <DiagnosisCard
            diagnosis={actions.diagnosis}
            busy={actions.diagBusy}
            error={actions.diagError}
            onRun={actions.runDiagnose}
          />
        </Collapsible>
        <Collapsible tone="secondary" defaultOpen={false} title={strings.workbench.moodCamera.title}>
          <MoodCameraPanel
            productName={selectedProduct.name}
            category={selectedProduct.category}
          />
        </Collapsible>
      </StepGroup>

      {/* ── Step 2: 상세 캔버스 (single home for detail assembly, #131) ────── */}
      <StepGroup when="detail">
        <DetailPageCard
          detail={actions.detail}
          busy={actions.detailBusy}
          error={actions.detailError}
          onRun={actions.runDetail}
          overrideSkeletonId={actions.overrideSkeletonId}
          onOverrideChange={actions.setOverrideSkeletonId}
          lifestyleAssetUrl={actions.manualBackdropUrl}
          onLifestyleChange={actions.setManualBackdropUrl}
          productId={selectedProduct.id}
          sourceDetailUrl={(selectedProduct as { source_detail_url?: string | null }).source_detail_url ?? null}
        />
        <Collapsible tone="secondary" defaultOpen={false} title={strings.engine.funnel.title}>
          <SlotFunnelBoard
            slots={engine.data?.slots ?? []}
            loading={engine.loading}
            degraded={engine.degraded}
          />
        </Collapsible>
        {/* SLOT FUNNEL BOARD SF-1/SF-2 — detail assembly. SF-2: click-assign assets
            to the 7 sections → flatten → autosave to Product.detail_images (flat
            string[] contract, #184). Empty stages deep-link to the generation step.
            #62: isolated by ErrorBoundary so a render fault here can never blank
            the whole step canvas — the rest of 배양실 keeps rendering. */}
        <ErrorBoundary label="상세 조립 보드">
          <div id="assembly-board-anchor">
            <DetailAssemblyBoard
              productId={selectedProduct.id}
              onNavigateToGenerate={() => setStep('thumbnail')}
              onProgressChange={setAssemblyProgress}
            />
          </div>
        </ErrorBoundary>
      </StepGroup>

      {/* ── Step 3: SEO 부스터 ────────────────────────────────────────────── */}
      <StepGroup when="seo">
        <CategoryDnaCard
          dna={engine.data?.dna ?? null}
          source={engine.data?.dnaSource}
          loading={engine.loading}
          degraded={engine.degraded}
        />
      </StepGroup>

      {/* ── Step 4: 발행 검토 ─────────────────────────────────────────────── */}
      <StepGroup when="publish">
        <PrePublishGatePanel
          gate={engine.data?.gate ?? null}
          slots={engine.data?.slots ?? []}
          loading={engine.loading}
          degraded={engine.degraded}
          productId={selectedId}
          onAssessed={engine.refetch}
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
      </StepGroup>
    </div>
  ) : (
    <div style={{ padding: 16, textAlign: 'center', color: 'var(--gp-ink-500)', fontSize: 12, lineHeight: 1.6 }}>
      {a.workspace.selectPrompt}
    </div>
  );

  // ── Dual sidebar (S2-A 골격 · S2-B.1 배양실 populated) ──────────────────────
  // 창고 hosts the 도구함 (relocate-only #132); 배양실 now hosts the relocated
  // step work-forms (S2-B.1); 일지 hosts JobLifecyclePanel (JOURNAL-1) + activity
  // log (JOURNAL-2, future second section).
  const s = a.sidebar;
  // JOURNAL-1 — 일지 tab = product job lifecycle. flex-column section structure so
  // JOURNAL-2 (활동 기록) can extend as a second section below. minWidth:0 keeps the
  // panel inside the ~384px sidebar without overflow (#144); panel is responsive.
  const journalSlot: ReactNode = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      <header>
        <h2 style={{ margin: 0, fontSize: 13, fontWeight: 900, color: 'var(--gp-ink-900)' }}>
          {s.journal}
        </h2>
        <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--gp-ink-500)' }}>
          {a.journal.subtitle}
        </p>
      </header>
      {/* Section 1 — job lifecycle (JOURNAL-1) + Section 2 — activity log (JOURNAL-2/J2-1). */}
      {selectedProduct?.id ? (
        <>
          <JobLifecyclePanel productId={selectedProduct.id} />
          <ActivityTimeline productId={selectedProduct.id} />
        </>
      ) : (
        <p style={{ fontSize: 11, color: 'var(--gp-ink-500)', lineHeight: 1.6 }}>{a.workspace.selectPrompt}</p>
      )}
    </div>
  );
  // ROBUST-1 (#62): each sidebar tab's content is isolated so a fault in one slot
  // can never blank the whole shell — the other tabs and the rest of the studio
  // keep working, and the failed slot shows a panel-level diagnostic (#82).
  const sidebarTabs: AtelierSidebarTab[] = [
    { key: 'warehouse', label: s.warehouse, icon: <Warehouse size={18} />, content: <ErrorBoundary label={s.warehouse}>{toolboxSlot}</ErrorBoundary> },
    { key: 'cultivation', label: s.cultivation, icon: <FlaskConical size={18} />, content: <ErrorBoundary label={s.cultivation}>{cultivationSlot}</ErrorBoundary> },
    { key: 'journal', label: s.journal, icon: <NotebookText size={18} />, content: <ErrorBoundary label={s.journal}>{journalSlot}</ErrorBoundary> },
  ].filter((t) => SHOW_LEGACY_STUDIO || t.key === 'warehouse');

  // #61 STUDIO_CLEANUP_2026-09-23 (대표님 지시 — "확장 여지가 전혀 없는
  // 잔재는 제거") — assemblySlotStub(S2-B.1, 2026-06 기록) 삭제. 이 3칸
  // 점선 목업은 "언젠가 만들 예정"으로 남겨둔 순수 시각적 자리표시자였고
  // (코드주석 "No slot-filling logic yet — purely visual, no backend
  // wiring #132"), 실제 조립 기능은 별도 위치(371줄 DetailAssemblyBoard,
  // 622줄 규모 완성 컴포넌트)가 이미 완전히 수행 중이라 완전한 중복이었음
  // — grep으로 a.assembly.* 참조가 이 블록 내부뿐임을 확인 후 안전하게
  // 통째로 제거(#295 단일권위: 조립 UI는 DetailAssemblyBoard 하나로 수렴).

  // ── Workspace (center) — live preview + assembly slot stubs + 꼬띠 bubble ───
  // S2-B.1: the heavy step forms moved to 배양실; the center is now the calm
  // preview/assembly surface. The 꼬띠 bubble reflects the active step.
  const workspaceSlot: ReactNode = selectedProduct ? (
    <>
      {/* Selected-product summary header */}
      <section
        style={{
          display: 'flex', alignItems: 'center', gap: 14, padding: '12px 16px',
          background: 'var(--color-surface)', border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-card)', wordBreak: 'keep-all', flexShrink: 0,
        }}
      >
        {selectedProduct.mainImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={selectedProduct.mainImage}
            alt=""
            width={56}
            height={56}
            style={{ width: 56, height: 56, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }}
          />
        ) : (
          <div style={{
            width: 56, height: 56, borderRadius: 10,
            background: 'var(--gp-pink-50)', display: 'flex',
            alignItems: 'center', justifyContent: 'center', flexShrink: 0,
          }}>
            <ImageIcon size={22} style={{ color: 'var(--gp-pink-300)' }} />
          </div>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{
            fontSize: 15, fontWeight: 800, color: 'var(--gp-ink-900)',
            margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {selectedProduct.name}
          </h2>
          <p style={{ fontSize: 11, color: 'var(--gp-ink-500)', margin: '3px 0 0' }}>
            {strings.header.category}: {selectedProduct.category ?? strings.header.noCategory} ·
            {' '}{strings.header.brand}: {selectedProduct.brand ?? '-'} ·
            {' '}{strings.header.price}: {fmtPrice(selectedProduct.supplierPrice)}
          </p>
          {actions.draftSavedAt && (
            <span style={{
              display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 4,
              fontSize: 10, fontWeight: 600, color: '#15803D',
            }}>
              <Check size={11} />
              {strings.header.draftSaved.replace(
                '{time}',
                new Date(actions.draftSavedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
              )}
            </span>
          )}
        </div>

        {/* Device toggle — PC / 모바일 live preview (hidden until the Step 2 rebuild) */}
        {SHOW_LEGACY_STUDIO && (
        <div style={{ display: 'flex', gap: 4, flexShrink: 0, background: 'var(--gp-pink-50)', padding: 3, borderRadius: 10 }}>
          {([['pc', a.workspace.devicePc, Monitor], ['mobile', a.workspace.deviceMobile, Smartphone]] as const).map(
            ([key, label, Icon]) => {
              const active = device === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDevice(key)}
                  aria-pressed={active}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 4, padding: '5px 10px',
                    borderRadius: 8, border: 'none', cursor: 'pointer',
                    fontSize: 11, fontWeight: 700,
                    background: active ? '#fff' : 'transparent',
                    color: active ? 'var(--gp-red-600, #c81e0f)' : 'var(--gp-ink-500)',
                    boxShadow: active ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                  }}
                >
                  <Icon size={13} /> {label}
                </button>
              );
            },
          )}
        </div>
        )}
      </section>

      {/* 꼬띠 guide bubble — reflects the active step (microcopy) */}
      {SHOW_LEGACY_STUDIO && <KkottiGuide text={a.kkotti[step]} />}

      {/* Steps not rebuilt yet: one calm notice instead of legacy surfaces. */}
      {!SHOW_LEGACY_STUDIO && step === 'publish' && (
        <StudioHandoffPanel productId={selectedProduct.id} onGoThumbnail={() => setStep('thumbnail')} />
      )}
      {!SHOW_LEGACY_STUDIO && step === 'detail' && <DetailCanvasBoard state={detailCanvas} />}
      {!SHOW_LEGACY_STUDIO && step === 'seo' && (
        <section style={{
          padding: '28px 20px', textAlign: 'center', borderRadius: 'var(--radius-card)',
          background: 'var(--color-surface)', border: '1px dashed var(--color-border)',
        }}>
          <p style={{ margin: 0, fontSize: 14, fontWeight: 800, color: 'var(--gp-ink-900)' }}>
            {a.rebuild.title.replace('{step}', a.steps[step])}
          </p>
          <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--gp-ink-500)', lineHeight: 1.6 }}>
            {a.rebuild.body}
          </p>
        </section>
      )}

      {/* JOURNAL-1: JobLifecyclePanel relocated to the 일지 sidebar tab (journalSlot). */}

      {/* STUDIO_STEP1_GALLERY_2026-09-24 -- Step 1 center: the store thumbnails
          that will actually be published (main + up to 9 optional), with
          promote/reorder/save. Master plan §A. AI drafts stay below. */}
      {step === 'thumbnail' && (
        <ThumbnailGalleryBoard productId={selectedProduct.id} onSaved={() => void loadProducts()} />
      )}

      {/* Live preview — device-constrained.
          STUDIO_DEDUP_2026-09-24 (owner-approved, master plan §A 정리방침 = 숨김):
          on the thumbnail step the board above already shows the main image,
          so this canvas only renders when it adds something — AI drafts or
          designer cutout/backdrop assets. Other steps are unchanged. Code kept. */}
      {SHOW_LEGACY_STUDIO && (step !== 'thumbnail'
        || (actions.thumbnails?.outputs?.length ?? 0) > 0
        || Boolean(actions.manualCutoutUrl)
        || Boolean(actions.manualBackdropUrl)) && (
      <div
        style={{
          flexShrink: 0,
          maxWidth: device === 'mobile' ? 390 : '100%',
          width: '100%',
          marginInline: device === 'mobile' ? 'auto' : undefined,
          transition: 'max-width 0.2s ease',
        }}
      >
        <WorkbenchCanvas
          mainImage={selectedProduct.mainImage ?? null}
          productName={selectedProduct.name}
          thumbnails={actions.thumbnails}
          mainVariant={actions.mainVariant}
          onSelectMain={actions.setMainVariant}
          cutoutUrl={actions.manualCutoutUrl || undefined}
          backdropUrl={actions.manualBackdropUrl || undefined}
        />
      </div>
      )}
    </>
  ) : (
    <div style={{ padding: 40, textAlign: 'center', color: 'var(--gp-ink-500)', fontSize: 13 }}>
      {a.workspace.selectPrompt}
    </div>
  );

  // ── Tower (right rail) ──────────────────────────────────────────────────
  // #3 (Stage 1) — the right panel is stepper-gated: ControlTower emphasizes
  // the section that matches the active step (others collapse), the same way
  // the canvas (StepGroup) and the 도구함 asset filter (focusStages) already do.
  const legacyTowerSlot: ReactNode = (
    <ControlTower
      step={step}
      gate={engine.data?.gate ?? null}
      dna={engine.data?.dna ?? null}
      diagnosis={actions.diagnosis}
      loading={engine.loading}
      degraded={engine.degraded}
      hasProduct={!!selectedProduct}
    />
  );
  // New tower: Step 1 shows the Naver thumbnail rules the board enforces
  // (verified: main 1 required, optional up to 9, 1:1 and 1000px recommended).
  const towerSlot: ReactNode = SHOW_LEGACY_STUDIO ? legacyTowerSlot : step === 'detail' ? (
    <SeedInfoPanel state={detailCanvas} />
  ) : (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 13, fontWeight: 900, color: 'var(--gp-ink-900)' }}>
        {step === 'thumbnail' ? a.rebuild.towerThumbTitle : a.rebuild.towerTitle}
      </h2>
      {step === 'thumbnail' ? (
        <ul style={{ margin: 0, paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {a.rebuild.thumbRules.map((rule) => (
            <li key={rule} style={{ fontSize: 12, color: 'var(--gp-ink-700)', lineHeight: 1.5 }}>{rule}</li>
          ))}
        </ul>
      ) : (
        <p style={{ margin: 0, fontSize: 12, color: 'var(--gp-ink-500)', lineHeight: 1.6 }}>{step === 'publish' ? a.handoff.towerBody : a.rebuild.towerBody}</p>
      )}
    </section>
  );

  // Page header — rendered INSIDE the atelier shell (fixed-viewport budget) so
  // the three columns precisely fill the remaining height and scroll
  // independently, instead of overflowing the fold (#1, Stage 1).
  const headerSlot: ReactNode = (
    <header style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <div className="gd-dup-title" style={{
        width: 44, height: 44, borderRadius: 12,
        background: 'var(--gp-pink-50)', display: 'flex',
        alignItems: 'center', justifyContent: 'center', flexShrink: 0,
      }}>
        <Palette size={22} style={{ color: 'var(--gp-red-500)' }} strokeWidth={2.4} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <h1 className="gp-h1 gd-dup-title" style={{ margin: 0 }}>
          {strings.page.title}
        </h1>
        <p className="gp-caption" style={{ margin: '3px 0 0' }}>
          {strings.page.subtitle}
        </p>
      </div>
      {/* B14(OPERATOR_FEEDBACK_TRIAGE) — 씨앗심기(products/new)에서 "저장 후
          꽃단장 작업실" CTA로 넘어온 동선의 반대 방향(복귀)이 없었다. 씨앗심기
          쪽 기본정보를 마저 고쳐야 할 때 다시 찾아가는 길을 헤매지 않도록. */}
      {selectedProduct && (
        <Link
          href={`/products/new?edit=${encodeURIComponent(selectedProduct.id)}`}
          style={{
            display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0,
            padding: '8px 14px', borderRadius: 10, fontSize: 13, fontWeight: 700,
            color: 'var(--gp-red-500)', background: 'var(--gp-pink-50, #FFF5F8)',
            border: '1px solid var(--gp-red-500)', textDecoration: 'none',
          }}
        >
          <ArrowLeft size={14} /> 씨앗심기로 복귀
        </Link>
      )}
    </header>
  );

  // FLOATING_DOCK_2026-09-10 — small always-visible summary, only once the
  // assembly board has actually reported real numbers (step 2 with a product
  // loaded). Clicking scrolls to the real board instead of duplicating it.
  const floatingDockSlot: ReactNode = (SHOW_LEGACY_STUDIO && step === 'detail' && assemblyProgress && assemblyProgress.total > 0) ? (
    <button
      type="button"
      onClick={() => document.getElementById('assembly-board-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
      style={{
        display: 'flex', alignItems: 'center', gap: 8,
        padding: '9px 16px', borderRadius: 999, border: '1px solid var(--color-border)',
        background: 'var(--color-surface)', boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
        cursor: 'pointer', fontSize: 12, fontWeight: 700, color: 'var(--gp-ink-700, #374151)',
      }}
    >
      <Layers size={14} style={{ color: 'var(--gp-red-500)' }} />
      조립 슬롯 {assemblyProgress.filled}/{assemblyProgress.total}
      <span style={{
        display: 'inline-block', width: 60, height: 5, borderRadius: 999,
        background: 'var(--gp-pink-100, #FFE4EC)', overflow: 'hidden', position: 'relative',
      }}>
        <span style={{
          display: 'block', height: '100%', borderRadius: 999,
          width: `${Math.round((assemblyProgress.filled / assemblyProgress.total) * 100)}%`,
          background: 'var(--gp-red-500)',
        }} />
      </span>
    </button>
  ) : null;

  return (
    <AtelierShell
      header={headerSlot}
      stepper={<StudioStepper active={step} onChange={setStep} />}
      sidebarTabs={sidebarTabs}
      workspace={workspaceSlot}
      tower={towerSlot}
      workspaceFloatingDock={floatingDockSlot}
    />
  );
}

// ── Export ────────────────────────────────────────────────────────────────

export default function StudioPage() {
  return (
    <Suspense fallback={
      <div style={{ padding: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        <Loader2 size={20} className="animate-spin" style={{ color: '#F63B28' }} />
        <span style={{ fontSize: 14, color: '#666' }}>{strings.productList.loading}</span>
      </div>
    }>
      <StudioInner />
    </Suspense>
  );
}
