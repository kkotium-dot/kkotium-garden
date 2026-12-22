// src/lib/dome-inventory-poller.ts
// ============================================================================
// Sprint 6-A: Inventory Polling (Option C - Hybrid Dynamic Threshold)
// ============================================================================
//
// Public API:
//   - pollAppRegisteredInventory(): one-shot poll for cron entrypoint
//   - pollSingleProduct(productNo): one-shot poll for a single just-connected
//     product (see supplier-code route) — same snapshot/alert/profile logic,
//     skips competitor tracking (separate concern, extra API quota)
//
// Logic flow per cron invocation (every 6 hours):
//   1. Fetch all products with supplier_product_code (= dome productNo mapped)
//      Split into ACTIVE (naverProductId IS NOT NULL) and DRAFT
//   2. Chunk productNos into 100-batch groups; call adapter.getInventory() per chunk
//   3. Persist InventorySnapshot rows for every product (incl. DRAFT)
//   4. For ACTIVE only: re-evaluate dynamic thresholds and emit LowStockAlerts
//   5. Update SupplierStockProfile (7-day rolling avg depletion)
//   6. For new RED-level alerts, fire Discord stock-alerts channel
//
// Dynamic threshold (Option C):
//   D = avgDailyDepletion (7-day rolling)
//     yellow  = qty < D * 7  (1 week safety stock)
//     orange  = qty < D * 3
//     red     = qty < D * 1   OR  status != 판매중
//
// Cold start (sample_count < 7):
//   Use fallback fixed thresholds:
//     yellow = 100, orange = 30, red = 10 (or status != 판매중)
//
// Untrustworthy supplier detection:
//   - 7+ consecutive snapshots with zero qty change AND qty > 0
//   - Marked is_trustworthy = false
//   - Forced reminder alert every 30 days
// ============================================================================

import { prisma } from '@/lib/prisma';
import { getAdapter } from '@/lib/sources';
import { sendDiscord } from '@/lib/discord';
import { evaluatePriceMovement } from '@/lib/dome-price-analyzer';
import { evaluateCompetitor } from '@/lib/dome-competitor-tracker';
import { autoAssignSuppliers } from '@/lib/suppliers/auto-assign';
import { storedMarginPct, productDiscount } from '@/lib/products/product-margin';
import { getStoredMarginRates } from '@/lib/seller-grade.server';
import { chainKey, chainOf, pickTrackedEntry, type ChainEntry, type ChainReading } from '@/lib/products/supplier-chain';
import { INV_STATUS_NOT_FOUND } from '@/lib/sources/domemae-adapter';
import type { SourceAdapter, InventorySnapshot as AdapterSnapshot } from '@/lib/sources';
import { describeSourceError, INV_STATUS_ERROR, storableErrorReason, SourceAdapterError } from '@/lib/sources/source-adapter';
import { summarizeOptionStock } from '@/lib/sources/option-stock';
import type { StoredOptionStock } from '@/lib/option-stock-sync';
import { orderStalestFirst, runBatchesUntil } from '@/lib/cron/poll-budget';

// ----------------------------------------------------------------------------
// Constants
// ----------------------------------------------------------------------------

const CHUNK_SIZE = 100; // domeggook getItemView multiple=true cap
const STATUS_ACTIVE = '\uD310\uB9E4\uC911'; // 판매중
const FALLBACK_YELLOW = 100;
const FALLBACK_ORANGE = 30;
const FALLBACK_RED = 10;
const MIN_SAMPLE_COUNT = 7; // need 7 days of data for dynamic threshold
const ROLLING_DAYS = 7;
const UNTRUSTWORTHY_NO_CHANGE_DAYS = 7;
const UNTRUSTWORTHY_REMINDER_INTERVAL_DAYS = 30;
// POLL_SCALE_2026-12-09 — see Step 5 comment.
const EVAL_CONCURRENCY = 8;
const CHUNK_CONCURRENCY = 4;
const COMPETITOR_MAX_PER_RUN = 40;
/** Z-COMP: platforms whose products skip competitor tracking (slow keyword search). */
const COMPETITOR_SKIP_PLATFORMS: ReadonlySet<string> = new Set(['OWC']);
const TIME_BUDGET_MS = 270_000; // every polling route has maxDuration 300s
// POLL-BUDGET: reading stops this long before the deadline, so there is time to
// save and judge what was read. Products are saved and judged PROCESS_BATCH at
// a time; a competitor search is not started with less than COMPETITOR_MIN_MS.
const PROCESS_RESERVE_MS = 20_000;
const PROCESS_BATCH = 40;
const COMPETITOR_MIN_MS = 4_000;
const DISCORD_INDIVIDUAL_MAX = 5;
const DISCORD_DIGEST_LIST_MAX = 15;

// ----------------------------------------------------------------------------
// Types
// ----------------------------------------------------------------------------

type AlertLevel = 'yellow' | 'orange' | 'red';

interface PollResult {
  totalProducts: number;
  activeCount: number;
  draftCount: number;
  snapshotsSaved: number;
  newAlerts: { yellow: number; orange: number; red: number };
  resolvedAlerts: number;
  untrustworthyReminders: number;
  // Sprint 6-B: price movement alerts produced this run
  newPriceAlerts: { yellow: number; orange: number; red: number };
  resolvedPriceAlerts: number;
  // Sprint 6-C: competitor snapshots captured this run
  competitorSnapshotsSaved: number;
  competitorErrors: number;
  // SUPPLIER_AUTO_ASSIGN_2026-12-09
  suppliersAssigned: number;
  suppliersCreated: number;
  // F (2026-12-10): products whose empty supplierPrice was filled this run
  supplierPricesFilled: number;
  // J: products whose tracked code moved along the chain this run
  chainSwitched: number;
  errors: string[];
  durationMs: number;
  // POLL-BUDGET: not finished in this run.
  deferredProducts: number; // no new snapshot; first in line next run
  unreadKeys: number; // supplier lookups cut off by a time budget
}

interface ProductMeta {
  id: string;
  productNo: string;
  name: string;
  supplierId: string;
  isDraft: boolean; // true = DRAFT (alert disabled), false = ACTIVE
  // MULTI_PLATFORM_SUPPLIER_CODE_2026-09-09 — which sourcing platform
  // productNo belongs to (platforms.code). NULL/legacy rows default to DMM
  // for backward compat (pre-migration rows never had a second platform).
  platformCode: string;
  // J (#411): the seller-code priority chain (1 entry when no chain stored).
  chain: ChainEntry[];
}

// ----------------------------------------------------------------------------
// Public API
// ----------------------------------------------------------------------------

/**
 * Run one full polling cycle for all app-registered products with dome productNo.
 * Idempotent: safe to call multiple times. Each call adds new snapshot rows.
 * Returns aggregated metrics for cron logging.
 */
export async function pollAppRegisteredInventory(
  { budgetMs = TIME_BUDGET_MS }: { budgetMs?: number } = {},
): Promise<PollResult> {
  const startedAt = Date.now();
  const deadline = startedAt + budgetMs;
  const result: PollResult = {
    totalProducts: 0,
    activeCount: 0,
    draftCount: 0,
    snapshotsSaved: 0,
    newAlerts: { yellow: 0, orange: 0, red: 0 },
    resolvedAlerts: 0,
    untrustworthyReminders: 0,
    newPriceAlerts: { yellow: 0, orange: 0, red: 0 },
    resolvedPriceAlerts: 0,
    competitorSnapshotsSaved: 0,
    competitorErrors: 0,
    suppliersAssigned: 0,
    suppliersCreated: 0,
    supplierPricesFilled: 0,
    chainSwitched: 0,
    errors: [],
    durationMs: 0,
    deferredProducts: 0,
    unreadKeys: 0,
  };

  // Step 1: Load products to poll
  const products = await loadProductsToPoll();
  result.totalProducts = products.length;
  result.activeCount = products.filter((p) => !p.isDraft).length;
  result.draftCount = products.filter((p) => p.isDraft).length;

  if (products.length === 0) {
    result.durationMs = Date.now() - startedAt;
    return result;
  }

  // Step 2-3: MULTI_PLATFORM_SUPPLIER_CODE_2026-09-09 — group products by
  // their sourcing platform (DMM/OWC/...) and poll each group through its
  // own adapter. Previously hard-coded to getAdapter('DMM'), which silently
  // skipped every non-Domeggook product (e.g. OwnerClan-sourced items never
  // got polled at all, with no error surfaced). Any platform whose adapter
  // is a stub (throws NotImplemented) degrades to per-product error
  // snapshots for that group only — other platforms keep polling normally.
  // J (2026-12-10, #411): every entry of every product's priority chain is
  // read in the same per-platform batches, then each product tracks the first
  // entry that has not ended at the supplier (pickTrackedEntry). App-internal
  // only — the store listing is never touched (#409).
  const entriesByPlatform = new Map<string, Set<string>>();
  for (const p of products) {
    // The tracked entry is read even if it is not (or no longer) in the chain.
    for (const e of [{ platform: p.platformCode, code: p.productNo }, ...p.chain]) {
      const set = entriesByPlatform.get(e.platform) ?? new Set<string>();
      set.add(e.code);
      entriesByPlatform.set(e.platform, set);
    }
  }

  const readings = new Map<string, AdapterSnapshot>(); // key = PLATFORM:code
  const unread = new Set<string>(); // keys cut off by the run deadline

  // U (2026-12-12): platforms are polled in parallel, and a slow platform
  // (OwnerClan: 7-30s per call in prod) has its own budget. Keys still unread
  // when that budget runs out are recorded as status 'error' + reason 'timeout'.
  const readDeadline = deadline - PROCESS_RESERVE_MS;
  const reads = new Map(
    Array.from(entriesByPlatform, ([platformCode, codeSet]) => [
      platformCode,
      pollPlatformGroup(platformCode, Array.from(codeSet), readings, unread, result, readDeadline),
    ] as const),
  );

  // POLL-BUDGET: oldest check first, so what one run leaves the next one takes.
  const last = await prisma.inventorySnapshot.groupBy({ by: ['productId'], _max: { polledAt: true } });
  const ordered = orderStalestFirst(
    products,
    new Map(last.flatMap((r) => (r._max.polledAt ? [[r.productId, r._max.polledAt] as const] : []))),
  );

  // Products that need no slow platform do not wait for it.
  const platformsOf = (m: ProductMeta) => [m.platformCode, ...m.chain.map((e) => e.platform)];
  const isSlow = (m: ProductMeta) => platformsOf(m).some((c) => c in PLATFORM_BUDGET_MS);

  const discordQueue: DiscordQueue = [];
  const activePairs: Pair[] = [];

  for (const group of [ordered.filter((m) => !isSlow(m)), ordered.filter(isSlow)]) {
    if (group.length === 0) continue;
    await Promise.all(Array.from(new Set(group.flatMap(platformsOf)), (c) => reads.get(c)));
    const left = await runBatchesUntil(group, PROCESS_BATCH, deadline, async (batch) => {
      // A product with any key cut off is not judged: it waits for the next run.
      const ready = batch.filter(
        (m) => !unread.has(`${m.platformCode}:${m.productNo}`) && !m.chain.some((e) => unread.has(chainKey(e))),
      );
      result.deferredProducts += batch.length - ready.length;
      activePairs.push(...(await processBatch(ready, readings, result, discordQueue)));
    });
    result.deferredProducts += left.length;
  }

  // DISCORD_DIGEST_2026-12-09 — a few alerts go out one by one as before; a
  // burst (e.g. the first poll after a bulk import) becomes ONE digest message
  // instead of flooding the channel.
  try {
    if (discordQueue.length <= DISCORD_INDIVIDUAL_MAX) {
      for (const a of discordQueue) await fireDiscordAlert(a.meta, a.snap, a.level, a.threshold);
    } else {
      await fireDiscordDigest(discordQueue);
    }
  } catch (err) {
    result.errors.push(`Discord alert failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Step 7: Sprint 6-C competitor tracking — rotated subset, budget-guarded.
  // MULTI_PLATFORM_SUPPLIER_CODE_2026-09-09 — adapter must match this
  // product's own platform (meta.platformCode).
  // Z-COMP (2026-12-12, decided A): OwnerClan products are left out. Their
  // competitor search is an allItems keyword query (10-45s, throttled) run
  // inside the cron's time budget; the rotation slot goes to another product.
  const readable = activePairs.filter(
    ({ meta, snap }) => snap.qty >= 0 && !COMPETITOR_SKIP_PLATFORMS.has(meta.platformCode),
  );
  for (const { meta, snap } of pickRotation(readable, COMPETITOR_MAX_PER_RUN)) {
    if (deadline - Date.now() < COMPETITOR_MIN_MS) {
      result.errors.push('Competitor tracking stopped: time budget reached');
      break;
    }
    try {
      const competitorAdapter = getAdapter(meta.platformCode);
      if (competitorAdapter) {
        // A slow search is left to finish on its own; the run does not wait past the deadline.
        let timer: ReturnType<typeof setTimeout> | undefined;
        const compEval = await Promise.race([
          evaluateCompetitor(competitorAdapter, meta, snap.supplierPrice ?? null),
          new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), deadline - Date.now()); }),
        ]).finally(() => clearTimeout(timer));
        if (compEval?.snapshotSaved) {
          result.competitorSnapshotsSaved += 1;
          if (compEval.error) result.competitorErrors += 1;
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      result.errors.push(`Competitor eval failed for ${snap.productNo}: ${msg}`);
      result.competitorErrors += 1;
    }
  }

  result.durationMs = Date.now() - startedAt;
  return result;
}

type Pair = { meta: ProductMeta; snap: AdapterSnapshot };
type DiscordQueue = Array<Pair & { level: AlertLevel; threshold: number }>;

/**
 * Save and judge one batch of products from the readings. Every product in the
 * batch is finished when this returns. Returns the published (ACTIVE) pairs.
 */
async function processBatch(
  products: ProductMeta[],
  readings: Map<string, AdapterSnapshot>,
  result: PollResult,
  discordQueue: DiscordQueue,
): Promise<Pair[]> {
  // One snapshot per product: the reading of the entry it tracks now.
  const pairs: Pair[] = [];
  const switches: Array<{ meta: ProductMeta; from: ChainEntry; to: ChainEntry; rank: number }> = [];
  for (const meta of products) {
    const current: ChainEntry = { platform: meta.platformCode, code: meta.productNo };
    let tracked = current;
    if (meta.chain.length > 1) {
      const picked = pickTrackedEntry(meta.chain, readings as Map<string, ChainReading>, current);
      if (chainKey(picked.entry) !== chainKey(current)) {
        switches.push({ meta, from: current, to: picked.entry, rank: picked.rank });
        tracked = picked.entry;
        meta.productNo = tracked.code;
        meta.platformCode = tracked.platform;
      }
    }
    const snap = readings.get(chainKey(tracked));
    if (snap) pairs.push({ meta, snap: { ...snap, productNo: tracked.code } });
  }

  // Step 3b: J — persist chain moves (tracked code + event). Best-effort per
  // product; a failed write leaves the old code, retried next poll.
  for (const sw of switches) {
    try {
      await prisma.product.update({
        where: { id: sw.meta.id },
        data: { supplier_product_code: sw.to.code, supplier_platform_code: sw.to.platform },
      });
      await prisma.productEvent.create({
        data: {
          productId: sw.meta.id,
          type: sw.rank === 0 ? 'SUPPLIER_CHAIN_RESTORED' : 'SUPPLIER_CHAIN_FALLBACK',
          oldValue: chainKey(sw.from),
          newValue: chainKey(sw.to),
          note: sw.rank === 0 ? 'back to the 1st-choice supplier code' : `switched to backup supplier code (rank ${sw.rank + 1})`,
        },
      }).catch(() => null);
      result.chainSwitched += 1;
    } catch (err) {
      result.errors.push(`Chain switch failed for ${sw.meta.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Step 4: Persist snapshots
  const snapshotRows = pairs.map(({ meta, snap: s }) => ({
    productId: meta.id,
    productNo: s.productNo,
    qty: s.qty,
    status: s.status ?? 'unknown',
    minq: 1, // multiple=true does not always include minq; refined by separate detail call
    supplierPrice: s.supplierPrice ?? null, // Sprint 6-B: captured on same poll
    isDraft: meta.isDraft,
    errorReason: storableErrorReason(meta.platformCode, s.error),
    // Z (2026-12-12): OwnerClan's bulk call already carries per-option
    // stock — store it here so the 18:30 option-stock read finds a fresh
    // value and skips this product (one item() call saved per product/day).
    ...(Array.isArray(s.options) && !s.error
      ? { optionStock: { ...summarizeOptionStock(s.options), checkedAt: s.polledAt.toISOString(), platform: meta.platformCode, productNo: s.productNo, error: null } satisfies StoredOptionStock as unknown as object }
      : {}),
    polledAt: s.polledAt,
  }));

  if (snapshotRows.length > 0) {
    await prisma.inventorySnapshot.createMany({ data: snapshotRows });
    result.snapshotsSaved += snapshotRows.length;
  }

  // Step 4b: SUPPLIER_AUTO_ASSIGN_2026-12-09 — attach the real supplier to
  // imported products still on the UNASSIGNED placeholder, using the seller id
  // the same bulk call returned. Best-effort: never blocks the poll.
  try {
    const hints = pairs
      .filter(({ snap }) => snap.sellerId)
      .map(({ meta, snap }) => ({
        productId: meta.id,
        sellerId: snap.sellerId as string,
        sellerName: snap.sellerName ?? null,
      }));
    const assigned = await autoAssignSuppliers(hints);
    result.suppliersAssigned += assigned.assignedProducts;
    result.suppliersCreated += assigned.createdSuppliers;
    result.errors.push(...assigned.errors);
  } catch (err) {
    result.errors.push(`Supplier auto-assign failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Step 4c: F (2026-12-10) — fill supplierPrice from the supply price the
  // same poll returned, ONLY where it is 0/NULL (imported products). A value
  // the operator entered is never overwritten: the update is guarded by
  // supplierPrice = 0 in the WHERE clause, so a concurrent edit also wins.
  // margin uses the single stored-margin rule (product-margin.ts: seller-grade
  // fee (AB) + net shipping by who pays it (MARGIN-FIX), rounded). Best-effort.
  try {
    result.supplierPricesFilled += await fillEmptySupplierPrices(
      pairs.map((p) => p.snap),
      new Map(pairs.map((p) => [p.snap.productNo, p.meta])),
    );
  } catch (err) {
    result.errors.push(`Supplier price fill failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Step 5: Process alerts (ACTIVE only), with bounded concurrency. A snapshot
  // that could not be read (qty < 0) skips price movement.
  const active = pairs.filter((p) => !p.meta.isDraft);
  await mapPool(active, EVAL_CONCURRENCY, async ({ meta, snap }) => {
    try {
      const evaluation = await evaluateAlert(meta, snap);
      if (evaluation.newAlert) {
        result.newAlerts[evaluation.newAlert.level] += 1;
        if (evaluation.newAlert.level === 'red' || evaluation.newAlert.level === 'orange') {
          discordQueue.push({ meta, snap, level: evaluation.newAlert.level, threshold: evaluation.newAlert.threshold });
        }
      }
      if (evaluation.resolvedCount > 0) {
        result.resolvedAlerts += evaluation.resolvedCount;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      result.errors.push(`Alert eval failed for ${snap.productNo}: ${msg}`);
    }

    if (snap.qty < 0) return; // nothing to compare for price movement

    // Sprint 6-B: price movement analysis on the same snapshot
    try {
      const priceEval = await evaluatePriceMovement(meta, snap);
      if (priceEval.newAlert) {
        result.newPriceAlerts[priceEval.newAlert.level] += 1;
      }
      result.resolvedPriceAlerts += priceEval.resolvedCount;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      result.errors.push(`Price eval failed for ${snap.productNo}: ${msg}`);
    }
  });

  // Step 6: Update SupplierStockProfile (rolling 7-day), incl DRAFT
  await mapPool(products, EVAL_CONCURRENCY, async (meta) => {
    try {
      const reminderFired = await updateStockProfile(meta);
      if (reminderFired) result.untrustworthyReminders += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      result.errors.push(`Profile update failed for ${meta.productNo}: ${msg}`);
    }
  });

  return active;
}

/**
 * Poll one product immediately (single getInventory call), bypassing the
 * cron's 6-hour cadence. Used right after a supplier code is connected
 * (manual or auto-match) so the operator sees a real snapshot instead of
 * waiting up to 24h for the next cron run (#62, #363).
 * Returns the fetched snapshot, or null if the product/adapter/snapshot
 * couldn't be resolved (caller treats this as best-effort).
 */
export async function pollSingleProduct(
  productNo: string,
): Promise<{ qty: number; status: string } | null> {
  const product = await prisma.product.findFirst({
    where: { supplier_product_code: productNo },
    select: { id: true, name: true, supplierId: true, naverProductId: true, supplier_platform_code: true },
  });
  if (!product) return null;

  const platformCode = product.supplier_platform_code ?? 'DMM';
  const meta: ProductMeta = {
    id: product.id,
    productNo,
    name: product.name,
    supplierId: product.supplierId,
    isDraft: !product.naverProductId,
    platformCode,
    // Single-product sync reads the tracked code only; chain moves happen in
    // the scheduled poll.
    chain: [{ platform: platformCode, code: productNo }],
  };

  // MULTI_PLATFORM_SUPPLIER_CODE_2026-09-09 — resolve the adapter that
  // actually matches this product's platform, not a hard-coded DMM. A
  // registered-but-stub adapter (e.g. OwnerClan pre-API-key) throws
  // NotImplemented, which we surface honestly rather than silently
  // returning null as if nothing happened.
  const adapter = getAdapter(platformCode);
  if (!adapter) return null;

  const snapshots = await adapter.getInventory([productNo]);
  const snap = snapshots.find((s) => s.productNo === productNo);
  if (!snap) return null;

  await prisma.inventorySnapshot.create({
    data: {
      productId: meta.id,
      productNo: snap.productNo,
      qty: snap.qty,
      status: snap.status ?? 'unknown',
      minq: 1,
      supplierPrice: snap.supplierPrice ?? null,
      isDraft: meta.isDraft,
      errorReason: storableErrorReason(platformCode, snap.error),
      polledAt: snap.polledAt,
    },
  });

  // F: same empty-only supplierPrice fill as the scheduled poll.
  await fillEmptySupplierPrices([snap], new Map([[productNo, meta]])).catch(() => 0);

  if (!meta.isDraft) {
    await evaluateAlert(meta, snap);
    await evaluatePriceMovement(meta, snap);
  }
  await updateStockProfile(meta);

  return { qty: snap.qty, status: snap.status ?? 'unknown' };
}

// ----------------------------------------------------------------------------
// Internal helpers
// ----------------------------------------------------------------------------

/**
 * Load products that have supplier_product_code set (= dome productNo mapped).
 * Returns both DRAFT and ACTIVE; caller distinguishes via isDraft flag.
 */
async function loadProductsToPoll(): Promise<ProductMeta[]> {
  const rows = await prisma.product.findMany({
    where: {
      supplier_product_code: { not: null },
    },
    select: {
      id: true,
      name: true,
      supplierId: true,
      naverProductId: true,
      supplier_product_code: true,
      supplier_platform_code: true,
      supplier_code_chain: true,
    },
  });

  return rows
    .filter((r) => r.supplier_product_code && r.supplier_product_code.length > 0)
    .map((r) => ({
      id: r.id,
      productNo: r.supplier_product_code as string,
      name: r.name,
      supplierId: r.supplierId,
      isDraft: !r.naverProductId,
      // Legacy rows (pre supplier_platform_code migration) default to DMM —
      // every code stored before 2026-09-09 came from the Domeggook crawl flow.
      platformCode: r.supplier_platform_code ?? 'DMM',
      chain: chainOf(r),
    }));
}

/**
 * F (2026-12-10): set supplierPrice (+ margin) for products whose supplierPrice
 * is 0 or missing, from this poll's supply price. Returns rows updated.
 */
async function fillEmptySupplierPrices(
  snapshots: AdapterSnapshot[],
  productByNo: Map<string, ProductMeta>,
): Promise<number> {
  const priceById = new Map<string, number>();
  for (const s of snapshots) {
    const meta = productByNo.get(s.productNo);
    const price = s.supplierPrice;
    if (!meta || typeof price !== 'number' || !Number.isFinite(price) || price <= 0) continue;
    priceById.set(meta.id, Math.round(price));
  }
  if (priceById.size === 0) return 0;

  // supplierPrice is a non-null Int (default 0), so "empty" means 0.
  const empty = await prisma.product.findMany({
    where: { id: { in: Array.from(priceById.keys()) }, supplierPrice: 0 },
    select: { id: true, salePrice: true, shippingFee: true, shipping_fee_type: true, supplierShippingFee: true, freeShippingThreshold: true, instant_discount: true, customer_benefit: true },
  });
  let filled = 0;
  const rates = empty.length > 0 ? await getStoredMarginRates() : undefined;
  for (const p of empty) {
    const supplierPrice = priceById.get(p.id)!;
    const data: { supplierPrice: number; margin?: number } = { supplierPrice };
    if (p.salePrice > 0) {
      data.margin = storedMarginPct(supplierPrice, p.salePrice, { shippingFeeType: p.shipping_fee_type ?? 'paid', shippingFee: p.shippingFee, supplierShippingFee: p.supplierShippingFee, freeThreshold: p.freeShippingThreshold }, rates, productDiscount(p)); // MARGIN-FIX-2
    }
    const r = await prisma.product.updateMany({ where: { id: p.id, supplierPrice: 0 }, data });
    filled += r.count;
  }
  return filled;
}

/**
 * U (2026-12-12): per-platform read budget. Platforms not listed are bound by
 * the run's read deadline only. 12-23: OwnerClan answers in 31-90s+ per call
 * (the 20s budget gave 0 reads in 14 days), so it gets two 100s tries. It runs
 * alongside Domeggook, whose products are saved without waiting for it.
 */
const PLATFORM_BUDGET_MS: Record<string, number> = { OWC: 215_000 };
/** Per-request limit for the scheduled poll; one retry if it still fits. */
const PLATFORM_CALL_TIMEOUT_MS: Record<string, number> = { OWC: 100_000 };
/** Query name recorded in a timeout reason (no secrets, no token fingerprint). */
const PLATFORM_INVENTORY_OP: Record<string, string> = { OWC: 'itemsByKeys' };

/**
 * Read one platform's keys into `readings`. Results arriving after the budget
 * are dropped (the late call is left to finish on its own). Past the platform's
 * own budget the keys get an 'error' reading with a timeout reason; past only
 * the run's read deadline they go to `unread` and wait for the next run.
 */
async function pollPlatformGroup(
  platformCode: string,
  productNos: string[],
  readings: Map<string, AdapterSnapshot>,
  unread: Set<string>,
  result: PollResult,
  readDeadline: number,
): Promise<void> {
  const { errors } = result;
  const errorReading = (no: string, reason: string): AdapterSnapshot => ({
    productNo: no, qty: -1, status: INV_STATUS_ERROR, supplierPrice: null, error: reason, polledAt: new Date(),
  });
  const adapter = getAdapter(platformCode);
  if (!adapter) {
    errors.push(`${platformCode} adapter not registered`);
    for (const no of productNos) readings.set(`${platformCode}:${no}`, errorReading(no, 'adapter not registered'));
    return;
  }

  const local = new Map<string, AdapterSnapshot>();
  let closed = false;
  const chunks = chunkArray(productNos, CHUNK_SIZE);

  const own = PLATFORM_BUDGET_MS[platformCode];
  const left = Math.max(0, readDeadline - Date.now());
  const budget = Math.min(own ?? left, left);
  const budgetEnd = Date.now() + budget;
  const timeoutMs = PLATFORM_CALL_TIMEOUT_MS[platformCode];
  const readChunk = async (chunk: string[]) => {
    const opts = timeoutMs ? { timeoutMs } : undefined;
    try {
      return await adapter.getInventory(chunk, opts);
    } catch (err) {
      const slow = err instanceof SourceAdapterError && err.kind === 'Network';
      if (!timeoutMs || !slow || closed || Date.now() + timeoutMs > budgetEnd) throw err;
      errors.push(`[${platformCode}] retrying once after: ${describeSourceError(err)}`);
      return adapter.getInventory(chunk, opts);
    }
  };

  // POLL_SCALE_2026-12-09 — chunks are independent; fetch them concurrently.
  const work = mapPool(chunks, CHUNK_CONCURRENCY, async (chunk) => {
    if (closed) return; // past the budget: do not start more calls
    try {
      const snapshots = await readChunk(chunk);
      if (closed) return;
      for (const snap of snapshots) local.set(snap.productNo, snap);
      // N (2026-12-12): per-key lookup failures carry their reason; surface
      // them (capped) instead of letting the row read as a silent unknown.
      const failed = snapshots.filter((x) => x.error);
      for (const x of failed.slice(0, 5)) errors.push(`[${platformCode}] ${x.productNo}: ${x.error}`);
      if (failed.length > 5) errors.push(`[${platformCode}] +${failed.length - 5} more key lookups failed`);
    } catch (err) {
      if (closed) return;
      const msg = describeSourceError(err);
      errors.push(`[${platformCode}] Chunk poll failed: ${msg}`);
      // Placeholder readings so we don't lose track
      for (const no of chunk) local.set(no, errorReading(no, msg));
    }
  }).catch((err) => {
    if (!closed) errors.push(`[${platformCode}] poll failed: ${describeSourceError(err)}`);
  });

  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(() => { timedOut = true; resolve(); }, budget);
  });
  await Promise.race([work, timeout]);
  if (timer) clearTimeout(timer);
  closed = true;

  const reason = `timeout ${Math.round(budget / 1000)}s op=${PLATFORM_INVENTORY_OP[platformCode] ?? 'getInventory'}`;
  let missing = 0;
  for (const no of productNos) {
    const key = `${platformCode}:${no}`;
    const snap = local.get(no);
    if (snap) { readings.set(key, snap); continue; }
    if (!timedOut) continue;
    missing += 1;
    if (own) readings.set(key, errorReading(no, reason));
    else unread.add(key);
  }
  if (missing > 0) {
    result.unreadKeys += missing;
    errors.push(`[${platformCode}] ${missing}/${productNos.length} keys not read: ${reason} (retried next poll)`);
  }
}

/**
 * Run `fn` over `items` with at most `limit` in flight. Order-independent.
 */
async function mapPool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      await fn(items[i]);
    }
  });
  await Promise.all(workers);
}

/**
 * Deterministic daily rotation: a different slice of `size` items each day,
 * so every product gets competitor coverage over n/size days.
 */
function pickRotation<T>(items: T[], size: number): T[] {
  if (items.length <= size) return items;
  const day = Math.floor(Date.now() / 86_400_000);
  const offset = (day * size) % items.length;
  const out: T[] = [];
  for (let i = 0; i < size; i += 1) out.push(items[(offset + i) % items.length]);
  return out;
}

/**
 * Split an array into chunks of size N.
 */
function chunkArray<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size));
  }
  return out;
}

/**
 * Determine threshold for a product. Returns null when stock is safe.
 * Uses dynamic threshold when sample_count >= MIN_SAMPLE_COUNT, else fallback.
 */
async function determineLevel(
  productNo: string,
  qty: number,
  status: string,
): Promise<{ level: AlertLevel; threshold: number; reason: string } | null> {
  // status-based critical: any non-active status = red
  // not_found = the listing no longer exists; that is a persistence signal for
  // source-gone (3 consecutive unreadable polls), not an instant stock alarm.
  // N (2026-12-12): 'error' = the lookup itself failed (auth/network) — no
  // signal about the item, so it must not raise a red alarm either.
  if (status && status !== STATUS_ACTIVE && status !== 'unknown' && status !== INV_STATUS_ERROR && status !== INV_STATUS_NOT_FOUND) {
    return { level: 'red', threshold: 0, reason: `status=${status}` };
  }

  // qty -1 = unknown / fetch failed; do not raise alert
  if (qty < 0) return null;

  // Look up profile
  const profile = await prisma.supplierStockProfile.findUnique({
    where: { productNo },
  });

  let yellowT: number;
  let orangeT: number;
  let redT: number;

  if (profile && profile.sampleCount >= MIN_SAMPLE_COUNT && profile.avgDailyDepletion > 0) {
    // Dynamic threshold from learned profile
    const d = profile.avgDailyDepletion;
    yellowT = Math.ceil(d * 7);
    orangeT = Math.ceil(d * 3);
    redT = Math.ceil(d * 1);
  } else {
    // Cold start fallback
    yellowT = FALLBACK_YELLOW;
    orangeT = FALLBACK_ORANGE;
    redT = FALLBACK_RED;
  }

  if (qty < redT) return { level: 'red', threshold: redT, reason: `qty<${redT}` };
  if (qty < orangeT) return { level: 'orange', threshold: orangeT, reason: `qty<${orangeT}` };
  if (qty < yellowT) return { level: 'yellow', threshold: yellowT, reason: `qty<${yellowT}` };
  return null;
}

/**
 * Evaluate alert state for one product. Creates new alert if level escalated,
 * resolves existing alerts if stock recovered.
 */
async function evaluateAlert(
  meta: ProductMeta,
  snap: AdapterSnapshot,
): Promise<{
  newAlert: { level: AlertLevel; threshold: number } | null;
  resolvedCount: number;
}> {
  const evaluated = await determineLevel(snap.productNo, snap.qty, snap.status ?? 'unknown');

  // Find latest unresolved alert
  const openAlert = await prisma.lowStockAlert.findFirst({
    where: { productId: meta.id, resolvedAt: null },
    orderBy: { triggeredAt: 'desc' },
  });

  if (!evaluated) {
    // Stock is safe. Resolve any open alerts.
    if (openAlert) {
      await prisma.lowStockAlert.updateMany({
        where: { productId: meta.id, resolvedAt: null },
        data: {
          resolvedAt: new Date(),
          resolutionNote: `auto-resolved (qty=${snap.qty}, status=${snap.status})`,
        },
      });
      return { newAlert: null, resolvedCount: 1 };
    }
    return { newAlert: null, resolvedCount: 0 };
  }

  // There IS a level concern.
  if (openAlert && openAlert.level === evaluated.level) {
    // Same level already open — no new alert (avoid spam).
    return { newAlert: null, resolvedCount: 0 };
  }

  // New level OR escalation. Resolve old, create new.
  if (openAlert) {
    await prisma.lowStockAlert.update({
      where: { id: openAlert.id },
      data: {
        resolvedAt: new Date(),
        resolutionNote: `superseded by ${evaluated.level}`,
      },
    });
  }

  await prisma.lowStockAlert.create({
    data: {
      productId: meta.id,
      level: evaluated.level,
      threshold: evaluated.threshold,
      currentQty: snap.qty,
      statusReason: evaluated.reason.slice(0, 100),
    },
  });

  return {
    newAlert: { level: evaluated.level, threshold: evaluated.threshold },
    resolvedCount: openAlert ? 1 : 0,
  };
}

/**
 * Recompute SupplierStockProfile from last ROLLING_DAYS of snapshots.
 * Returns true when an untrustworthy reminder was fired this call.
 */
async function updateStockProfile(meta: ProductMeta): Promise<boolean> {
  const cutoff = new Date(Date.now() - ROLLING_DAYS * 24 * 60 * 60 * 1000);

  const snapshots = await prisma.inventorySnapshot.findMany({
    where: {
      productId: meta.id,
      polledAt: { gte: cutoff },
    },
    orderBy: { polledAt: 'asc' },
    select: { qty: true, polledAt: true },
  });

  // Need at least 2 points to compute change
  if (snapshots.length < 2) {
    await prisma.supplierStockProfile.upsert({
      where: { productNo: meta.productNo },
      create: {
        productNo: meta.productNo,
        supplierId: meta.supplierId,
        avgDailyDepletion: 0,
        sampleCount: snapshots.length,
        isTrustworthy: true,
      },
      update: {
        sampleCount: snapshots.length,
        computedAt: new Date(),
      },
    });
    return false;
  }

  // Compute total qty drop over the window (only count decreases)
  let totalDepletion = 0;
  let noChangeCount = 0;
  for (let i = 1; i < snapshots.length; i++) {
    const prev = snapshots[i - 1].qty;
    const curr = snapshots[i].qty;
    if (prev < 0 || curr < 0) continue; // skip unknown
    const diff = prev - curr;
    if (diff > 0) totalDepletion += diff;
    if (diff === 0 && prev > 0) noChangeCount += 1;
  }

  const firstAt = snapshots[0].polledAt.getTime();
  const lastAt = snapshots[snapshots.length - 1].polledAt.getTime();
  const elapsedDays = Math.max(1, (lastAt - firstAt) / (24 * 60 * 60 * 1000));
  const avgDailyDepletion = totalDepletion / elapsedDays;

  // Untrustworthy detection: all snapshots had zero change AND qty > 0
  const isStale = noChangeCount === snapshots.length - 1 && snapshots[0].qty > 0;
  const isTrustworthy = !isStale;

  const existing = await prisma.supplierStockProfile.findUnique({
    where: { productNo: meta.productNo },
  });

  let lastNoChangeDays = isStale ? (existing?.lastNoChangeDays ?? 0) + 1 : 0;
  let firedReminder = false;

  // Untrustworthy reminder every UNTRUSTWORTHY_REMINDER_INTERVAL_DAYS
  if (isStale && lastNoChangeDays >= UNTRUSTWORTHY_REMINDER_INTERVAL_DAYS) {
    await sendDiscord('STOCK_ALERT', '', [
      {
        title: '\uC7AC\uACE0 \uBBF8\uC2E0\uB8B0 \uACF5\uAE09\uC0AC \uC54C\uB9BC', // 재고 미신뢰 공급사 알림
        description:
          `\`${meta.productNo}\` (${meta.name.slice(0, 40)})\n` +
          `30\uC77C\uAC04 \uC7AC\uACE0 \uBCC0\uB3D9 \uC5C6\uC74C \u2014 \uACF5\uAE09\uC0AC \uC9C1\uC811 \uD655\uC778 \uAD8C\uC7A5`,
        color: 0xFFA500,
      },
    ]);
    lastNoChangeDays = 0; // reset counter after firing
    firedReminder = true;
  }

  await prisma.supplierStockProfile.upsert({
    where: { productNo: meta.productNo },
    create: {
      productNo: meta.productNo,
      supplierId: meta.supplierId,
      avgDailyDepletion,
      sampleCount: snapshots.length,
      isTrustworthy,
      lastNoChangeDays,
    },
    update: {
      supplierId: meta.supplierId,
      avgDailyDepletion,
      sampleCount: snapshots.length,
      isTrustworthy,
      lastNoChangeDays,
      computedAt: new Date(),
    },
  });

  return firedReminder;
}

/**
 * Fire Discord stock-alerts channel for orange/red level alert.
 * Yellow level stays in dashboard widget only (no Discord spam).
 */
async function fireDiscordAlert(
  meta: ProductMeta,
  snap: AdapterSnapshot,
  level: AlertLevel,
  threshold: number,
): Promise<void> {
  const colorByLevel: Record<AlertLevel, number> = {
    yellow: 0xFFD700,
    orange: 0xFFA500,
    red: 0xFF0000,
  };

  // Reuse Korean string dictionary pattern: build embed inline (Sprint 6-Pre 3 builder pattern)
  // sendDiscord signature: (channel, content, embeds?)
  await sendDiscord('STOCK_ALERT', '', [
    {
      title:
        level === 'red'
          ? '\uAE34\uAE09 \uC7AC\uACE0 \uACBD\uACE0' // 긴급 재고 경고
          : '\uC7AC\uACE0 \uACBD\uACE0', // 재고 경고
      description:
        `\`${meta.productNo}\` (${meta.name.slice(0, 40)})\n` +
        `\uD604\uC7AC \uC7AC\uACE0: ${snap.qty} | \uC784\uACC4\uAC12: ${threshold} | \uC0C1\uD0DC: ${snap.status}`, // 현재 재고 / 임계값 / 상태
      color: colorByLevel[level],
      timestamp: new Date().toISOString(),
    },
  ]);
}

/**
 * One Discord message summarising a burst of stock alerts (DISCORD_DIGEST_2026-12-09).
 */
async function fireDiscordDigest(
  alerts: Array<{ meta: ProductMeta; snap: AdapterSnapshot; level: AlertLevel; threshold: number }>,
): Promise<void> {
  const red = alerts.filter((a) => a.level === 'red').length;
  const orange = alerts.length - red;
  const lines = alerts
    .slice()
    .sort((a, b) => (a.level === b.level ? 0 : a.level === 'red' ? -1 : 1))
    .slice(0, DISCORD_DIGEST_LIST_MAX)
    .map((a) => `- [${a.level}] \`${a.meta.productNo}\` ${a.meta.name.slice(0, 30)} (${a.snap.status}, ${a.snap.qty})`);
  const more = alerts.length > DISCORD_DIGEST_LIST_MAX ? `\n... +${alerts.length - DISCORD_DIGEST_LIST_MAX}` : '';
  await sendDiscord('STOCK_ALERT', '', [
    {
      // "Stock alert digest: N items"
      title: `\uC7AC\uACE0 \uACBD\uACE0 \uC694\uC57D ${alerts.length}\uAC74`,
      description: `red ${red} / orange ${orange}\n` + lines.join('\n') + more,
      color: red > 0 ? 0xFF0000 : 0xFFA500,
      timestamp: new Date().toISOString(),
    },
  ]);
}
