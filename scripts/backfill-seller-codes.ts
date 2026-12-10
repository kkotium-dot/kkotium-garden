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
//   - SKIP_ORIGINS (Q-SUP-2: LED car humidifier, store DMM vs app OWC) skipped
//   - reads Naver (search, read-only) and OwnerClan (read-only); never writes
//     to any store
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

// Q-SUP-2 (2026-12-10): wait for the operator's answer.
const SKIP_ORIGINS = new Set(['11431754363']);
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
  extraCodes: string[];
}

async function main() {
  const apply = process.argv.includes('--go') && process.argv.includes('--confirm');
  const { prisma } = await import('../src/lib/prisma');
  const { searchProducts } = await import('../src/lib/naver/api-client');
  const { NAVER_LISTED_STATUSES } = await import('../src/lib/products/import-naver');
  const { parseSellerManagementCode, SUPPORTED_SUPPLIER_PLATFORMS, UNASSIGNED_SUPPLIER } = await import('../src/lib/products/seller-code-parse');
  const { getAdapter } = await import('../src/lib/sources');
  const { autoAssignSuppliers } = await import('../src/lib/suppliers/auto-assign');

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
  const app = await prisma.product.findMany({
    where: { naverProductId: { in: store.map((s) => s.origin) } },
    select: { id: true, name: true, naverProductId: true, supplier_product_code: true, supplier_platform_code: true, supplierId: true },
  });
  const appByOrigin = new Map(app.map((a) => [a.naverProductId as string, a]));
  const beforeWithCode = app.filter((a) => a.supplier_product_code).length;

  const fill: PlanRow[] = [];
  const conflicts: Array<{ origin: string; name: string; storeCode: string; app: string; parsed: string }> = [];
  const unknownPlatform: Array<{ origin: string; storeCode: string; platform: string | null }> = [];
  const skipped: string[] = [];
  let same = 0;
  let notInApp = 0;

  for (const s of store) {
    if (SKIP_ORIGINS.has(s.origin)) { skipped.push(`${s.origin} ${s.code} (Q-SUP-2)`); continue; }
    const a = appByOrigin.get(s.origin);
    if (!a) { notInApp += 1; continue; }
    const p = parseSellerManagementCode(s.code);
    if (!p.supplierProductCode || !p.platform || !SUPPORTED_SUPPLIER_PLATFORMS.has(p.platform)) {
      unknownPlatform.push({ origin: s.origin, storeCode: s.code, platform: p.platform });
      continue;
    }
    const appPlatform = a.supplier_platform_code ?? (a.supplier_product_code ? 'DMM' : null); // poller default
    if (a.supplier_product_code === p.supplierProductCode && appPlatform === p.platform && a.supplier_platform_code) { same += 1; continue; }
    const codeFree = !a.supplier_product_code;
    const platformOnly = a.supplier_product_code === p.supplierProductCode && !a.supplier_platform_code;
    if (codeFree || platformOnly) {
      fill.push({
        productId: a.id, origin: s.origin, name: a.name, storeCode: s.code,
        from: { platform: a.supplier_platform_code, code: a.supplier_product_code },
        to: { platform: p.platform, code: p.supplierProductCode },
        extraCodes: p.extraCodes,
      });
      continue;
    }
    if (a.supplier_product_code === p.supplierProductCode && appPlatform === p.platform) { same += 1; continue; }
    conflicts.push({ origin: s.origin, name: a.name.slice(0, 30), storeCode: s.code, app: `${a.supplier_platform_code ?? '-'}/${a.supplier_product_code ?? '-'}`, parsed: `${p.platform}/${p.supplierProductCode}` });
  }

  console.log(`\nalready correct: ${same} | not in app: ${notInApp} | to fill: ${fill.length} | conflicts: ${conflicts.length} | unknown platform: ${unknownPlatform.length} | skipped: ${skipped.length}`);
  console.log(`app rows with a supplier code: before ${beforeWithCode} -> after ${beforeWithCode + fill.filter((f) => !f.from.code).length}`);
  console.log('\n-- fill --');
  for (const f of fill) console.log(`  ${f.origin}  ${JSON.stringify(f.storeCode).padEnd(38)} ${f.from.platform ?? '-'}/${f.from.code ?? '-'} -> ${f.to.platform}/${f.to.code}${f.extraCodes.length ? ` (+${f.extraCodes.join(',')})` : ''}  ${f.name.slice(0, 24)}`);
  console.log('\n-- conflicts (skipped, operator decides) --');
  for (const c of conflicts) console.log(`  ${c.origin}  store ${JSON.stringify(c.storeCode)} -> ${c.parsed} | app ${c.app}  ${c.name}`);
  console.log('\n-- unknown platform (skipped, Q-SUP-1) --');
  for (const u of unknownPlatform) console.log(`  ${u.origin}  ${JSON.stringify(u.storeCode)} platform=${u.platform ?? '-'}`);
  console.log('\n-- skipped --');
  for (const s of skipped) console.log(`  ${s}`);

  if (apply) {
    let updated = 0;
    for (const f of fill) {
      // Guard: never overwrite a code someone set meanwhile.
      const r = await prisma.product.updateMany({
        where: { id: f.productId, OR: [{ supplier_product_code: null }, { supplier_product_code: f.to.code }] },
        data: { supplier_product_code: f.to.code, supplier_platform_code: f.to.platform },
      });
      updated += r.count;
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
