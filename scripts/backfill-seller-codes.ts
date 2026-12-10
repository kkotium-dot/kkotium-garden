// scripts/backfill-seller-codes.ts
// ============================================================================
// H (2026-12-10, spec §H-2/3) — fill Product.supplier_platform_code /
// supplier_product_code from the Naver seller code the operator typed for
// every store listing, using the strengthened parseSellerManagementCode.
// Then attach OwnerClan products on the "supplier to be confirmed" placeholder
// to their real vendor (metadata.vendorKey via the OwnerClan adapter).
//
// Rules:
//   - fills ONLY empty supplier_product_code (an existing value is never
//     overwritten); a different existing value is a CONFLICT -> skipped + listed
//   - same code with an empty platform -> platform filled (OwnerClan rows were
//     polled as Domeggook otherwise)
//   - unknown platforms (TRHB2B, domepartner — Q-SUP-1) are skipped
//   - reads Naver (search, read-only) and the supplier APIs (read-only);
//     never writes to any store
//
// J (2026-12-10, #411) — the seller code is a PRIORITY CHAIN:
//   - supplier_code_chain = every code of the store seller code, in order
//   - the tracked code (supplier_product_code) = the first chain entry that
//     has not ended at the supplier (live read, same rule as the poller)
//   - an app code that is one of the chain's entries is moved to the tracked
//     entry (not a conflict); a code outside the chain stays a CONFLICT
//   - ALIGN_TO_STORE (operator decision 12-10 22:52): Q-SUP-2 LED car
//     humidifier and the bulmeong humidifier conflict follow the store code
//
// MODES:
//   (default)          dry-run: print the plan and counts, mutate NOTHING
//   --go --confirm     apply (double-gated; operator GO required)
//
// Run:
//   npx tsx scripts/backfill-seller-codes.ts
//   npx tsx scripts/backfill-seller-codes.ts --go --confirm
// ============================================================================

import { loadEnvConfig } from '@next/env';

loadEnvConfig(process.cwd(), true);

// Operator decision 12-10 22:52 ('if it is certain, align'): the store code
// was read live (on sale, same item name) — follow it even though the app had
// a different code.
const ALIGN_TO_STORE = new Map<string, string>([
  ['11431754363', 'Q-SUP-2 LED car humidifier -> DMM/18407865'],
  ['11431754376', 'conflict bulmeong humidifier -> DMM/41905975 (app 52104452 ended)'],
]);
const SKIP_ORIGINS = new Set<string>();
const READ_CHUNK = 100;
const PAGE_SIZE = 100;
const MAX_PAGES = 30;

interface StoreRow {
  origin: string;
  code: string;
  name: string;
}

interface PlanRow {
  productId: string;
  origin: string;
  name: string;
  storeCode: string;
  from: { platform: string | null; code: string | null };
  to: { platform: string; code: string };
  chain: string[];
  trackedRank: number; // 0 = 1st choice
  aligned?: string; // ALIGN_TO_STORE note
}

async function main() {
  const apply = process.argv.includes('--go') && process.argv.includes('--confirm');
  const { prisma } = await import('../src/lib/prisma');
  const { searchProducts } = await import('../src/lib/naver/api-client');
  const { NAVER_LISTED_STATUSES } = await import('../src/lib/products/import-naver');
  const { parseSellerManagementCode, SUPPORTED_SUPPLIER_PLATFORMS, UNASSIGNED_SUPPLIER } = await import('../src/lib/products/seller-code-parse');
  const { getAdapter } = await import('../src/lib/sources');
  const { autoAssignSuppliers } = await import('../src/lib/suppliers/auto-assign');
  const { chainKey, pickTrackedEntry } = await import('../src/lib/products/supplier-chain');

  console.log(`[backfill-seller-codes] mode = ${apply ? 'APPLY' : 'dry-run'}`);

  // 1) Store seller codes (bulk search, read-only).
  const store: StoreRow[] = [];
  let total = 0;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const raw: any = await searchProducts({ page, size: PAGE_SIZE, productStatusTypes: NAVER_LISTED_STATUSES });
    total = Number(raw?.totalElements ?? 0);
    for (const c of raw?.contents ?? []) {
      const ch = c?.channelProducts?.[0] ?? {};
      store.push({ origin: String(c?.originProductNo ?? ch?.originProductNo), code: String(ch?.sellerManagementCode ?? ''), name: String(ch?.name ?? '') });
    }
    if (page >= Number(raw?.totalPages ?? 1)) break;
  }
  console.log(`store listings: ${store.length} (Naver total ${total})`);
  if (store.length < total) {
    console.log('ABORT: store list incomplete — nothing changed.');
    return;
  }

  // 2) App rows.
  // J: before the migration (docs/design/MIGRATION_supplier_code_chain_2026-12-10.sql)
  // the chain column does not exist — the dry-run still works, apply refuses.
  const where = { naverProductId: { in: store.map((s) => s.origin) } };
  const baseSelect = { id: true, name: true, naverProductId: true, supplier_product_code: true, supplier_platform_code: true, supplierId: true } as const;
  let chainColumn = true;
  const app: Array<{ id: string; name: string; naverProductId: string | null; supplier_product_code: string | null; supplier_platform_code: string | null; supplierId: string; supplier_code_chain?: string[] }> =
    await prisma.product.findMany({ where, select: { ...baseSelect, supplier_code_chain: true } }).catch(async () => {
      chainColumn = false;
      return prisma.product.findMany({ where, select: baseSelect });
    });
  if (!chainColumn) console.log('NOTE: supplier_code_chain column missing — apply the J migration before --go.');
  if (apply && !chainColumn) {
    console.log('ABORT: --go needs the supplier_code_chain column — nothing changed.');
    return;
  }
  const appByOrigin = new Map(app.map((a) => [a.naverProductId as string, a]));
  const beforeWithCode = app.filter((a) => a.supplier_product_code).length;

  // 2b) Parse every store code into its chain and read every entry live.
  type Parsed = { s: StoreRow; platform: string; chain: Array<{ platform: string; code: string }> };
  const parsed: Parsed[] = [];
  const unknownPlatform: Array<{ origin: string; storeCode: string; platform: string | null }> = [];
  const skipped: string[] = [];
  let notInApp = 0;
  for (const s of store) {
    if (SKIP_ORIGINS.has(s.origin)) { skipped.push(`${s.origin} ${s.code}`); continue; }
    if (!appByOrigin.has(s.origin)) { notInApp += 1; continue; }
    const p = parseSellerManagementCode(s.code);
    if (!p.supplierProductCode || !p.platform || !SUPPORTED_SUPPLIER_PLATFORMS.has(p.platform)) {
      unknownPlatform.push({ origin: s.origin, storeCode: s.code, platform: p.platform });
      continue;
    }
    const platform = p.platform;
    parsed.push({ s, platform, chain: [p.supplierProductCode, ...p.extraCodes].map((code) => ({ platform, code })) });
  }
  const byPlatform = new Map<string, Set<string>>();
  for (const x of parsed) for (const e of x.chain) {
    const set = byPlatform.get(e.platform) ?? new Set<string>();
    set.add(e.code);
    byPlatform.set(e.platform, set);
  }
  const readings = new Map<string, { status?: string | null; qty: number }>();
  for (const [platform, set] of byPlatform) {
    const adapter = getAdapter(platform);
    if (!adapter) { console.log(`  ${platform} adapter not registered — its chains are not moved`); continue; }
    const codes = Array.from(set);
    for (let i = 0; i < codes.length; i += READ_CHUNK) {
      try {
        const snaps = await adapter.getInventory(codes.slice(i, i + READ_CHUNK));
        for (const sn of snaps) readings.set(`${platform}:${sn.productNo}`, { status: sn.status, qty: sn.qty });
      } catch (e) {
        console.log(`  ${platform} read failed (${i}..): ${e instanceof Error ? e.message : String(e)} — those chains stay on their 1st entry`);
      }
    }
  }
  console.log(`chain entries read: ${readings.size}`);

  const fill: PlanRow[] = [];
  const chainOnly: PlanRow[] = []; // tracked code already right; only the chain is stored
  const conflicts: Array<{ origin: string; name: string; storeCode: string; app: string; parsed: string }> = [];
  let same = 0;

  for (const { s, chain } of parsed) {
    const a = appByOrigin.get(s.origin)!;
    const keys = chain.map(chainKey);
    const picked = pickTrackedEntry(chain, readings, chain[0]);
    const to = picked.entry;
    const appKey = a.supplier_product_code ? `${a.supplier_platform_code ?? 'DMM'}:${a.supplier_product_code}` : null; // poller default
    const chainSame = keys.length > 1
      ? (a.supplier_code_chain ?? []).join('|') === keys.join('|')
      : (a.supplier_code_chain ?? []).length === 0 || (a.supplier_code_chain ?? []).join('|') === keys.join('|');
    const row: PlanRow = {
      productId: a.id, origin: s.origin, name: a.name, storeCode: s.code,
      from: { platform: a.supplier_platform_code, code: a.supplier_product_code },
      to, chain: keys.length > 1 ? keys : [], trackedRank: picked.rank,
    };
    const aligned = ALIGN_TO_STORE.get(s.origin);
    if (aligned) row.aligned = aligned;
    const trackedSame = appKey === chainKey(to) && !!a.supplier_platform_code;
    if (trackedSame) {
      if (chainSame) same += 1; else chainOnly.push(row);
      continue;
    }
    // Empty code, a code inside the chain, or an operator-decided alignment.
    if (!appKey || keys.includes(appKey) || aligned) { fill.push(row); continue; }
    conflicts.push({ origin: s.origin, name: a.name.slice(0, 30), storeCode: s.code, app: `${a.supplier_platform_code ?? '-'}/${a.supplier_product_code ?? '-'}`, parsed: chainKey(to) });
  }

  const chains = [...fill, ...chainOnly].filter((r) => r.chain.length > 1);
  console.log(`\nalready correct: ${same} | not in app: ${notInApp} | to fill/move: ${fill.length} | chain only: ${chainOnly.length} | conflicts: ${conflicts.length} | unknown platform: ${unknownPlatform.length} | skipped: ${skipped.length}`);
  console.log(`chains stored: ${chains.length} (tracking a backup entry: ${chains.filter((r) => r.trackedRank > 0).length})`);
  console.log(`app rows with a supplier code: before ${beforeWithCode} -> after ${beforeWithCode + fill.filter((f) => !f.from.code).length}`);
  const rankNote = (r: PlanRow) => (r.chain.length > 1 ? ` [chain ${r.chain.length}, tracks #${r.trackedRank + 1}]` : '');
  console.log('\n-- fill / move --');
  for (const f of fill) console.log(`  ${f.origin}  ${JSON.stringify(f.storeCode).padEnd(38)} ${f.from.platform ?? '-'}/${f.from.code ?? '-'} -> ${f.to.platform}/${f.to.code}${rankNote(f)}${f.aligned ? `  << ${f.aligned}` : ''}  ${f.name.slice(0, 24)}`);
  console.log('\n-- chain only (tracked code already right) --');
  for (const c of chainOnly) console.log(`  ${c.origin}  ${JSON.stringify(c.storeCode).padEnd(38)} ${c.chain.join(' > ')}${rankNote(c)}  ${c.name.slice(0, 24)}`);
  console.log('\n-- conflicts (skipped, operator decides) --');
  for (const c of conflicts) console.log(`  ${c.origin}  store ${JSON.stringify(c.storeCode)} -> ${c.parsed} | app ${c.app}  ${c.name}`);
  console.log('\n-- unknown platform (skipped, Q-SUP-1) --');
  for (const u of unknownPlatform) console.log(`  ${u.origin}  ${JSON.stringify(u.storeCode)} platform=${u.platform ?? '-'}`);
  console.log('\n-- skipped --');
  for (const s of skipped) console.log(`  ${s}`);

  if (apply) {
    let updated = 0;
    for (const f of [...fill, ...chainOnly]) {
      // Guard: only touch the row if its code is still what the plan read.
      const r = await prisma.product.updateMany({
        where: { id: f.productId, supplier_product_code: f.from.code },
        data: { supplier_product_code: f.to.code, supplier_platform_code: f.to.platform, supplier_code_chain: f.chain },
      });
      updated += r.count;
      if (r.count > 0 && f.from.code && f.from.code !== f.to.code) {
        await prisma.productEvent.create({
          data: {
            productId: f.productId,
            type: 'SUPPLIER_CODE_BACKFILL',
            oldValue: `${f.from.platform ?? '-'}:${f.from.code}`,
            newValue: chainKey(f.to),
            note: f.aligned ?? `store seller code ${f.storeCode} (chain rank ${f.trackedRank + 1})`,
          },
        }).catch(() => null);
      }
    }
    console.log(`\nAPPLIED: ${updated} rows updated`);
  }

  // 3) OwnerClan vendors for OWC products still on the placeholder.
  const placeholder = await prisma.supplier.findUnique({ where: { code: UNASSIGNED_SUPPLIER.code }, select: { id: true } });
  const owcTargets = new Map<string, string>(); // supplier product code -> product id
  for (const a of app) {
    if (!placeholder || a.supplierId !== placeholder.id) continue;
    if (SKIP_ORIGINS.has(a.naverProductId as string)) continue;
    const planned = fill.find((f) => f.productId === a.id);
    const platform = planned?.to.platform ?? a.supplier_platform_code;
    const code = planned?.to.code ?? a.supplier_product_code;
    if (platform === 'OWC' && code) owcTargets.set(code, a.id);
  }
  console.log(`\n-- OwnerClan supplier assignment: ${owcTargets.size} products on the placeholder --`);
  if (owcTargets.size === 0) return;
  const owc = getAdapter('OWC');
  if (!owc) { console.log('  OWC adapter not registered'); return; }
  const snaps = await owc.getInventory(Array.from(owcTargets.keys()));
  const hints = snaps
    .filter((s) => s.sellerId)
    .map((s) => ({ productId: owcTargets.get(s.productNo) as string, sellerId: s.sellerId as string, sellerName: s.sellerName ?? null }));
  const suppliers = await prisma.supplier.findMany({ select: { name: true, code: true, domeggookSellerId: true } });
  for (const s of snaps) {
    const byId = s.sellerId ? suppliers.find((x) => x.domeggookSellerId === s.sellerId) : undefined;
    const byName = s.sellerName ? suppliers.find((x) => !x.domeggookSellerId && x.name.trim() === s.sellerName!.trim()) : undefined;
    const plan = !s.sellerId ? 'no vendor (not assigned)' : byId ? `existing ${byId.code}` : byName ? `existing by name ${byName.code}` : 'create new supplier';
    console.log(`  ${s.productNo} status=${s.status} vendor=${s.sellerId ?? '-'} name=${s.sellerName ?? '-'} -> ${plan}`);
  }
  if (apply) {
    const r = await autoAssignSuppliers(hints);
    console.log(`  APPLIED: assigned ${r.assignedProducts}, matched ${r.matchedExisting}, created ${r.createdSuppliers}${r.errors.length ? `, errors ${r.errors.join('; ')}` : ''}`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => { console.error(e); process.exit(1); });
