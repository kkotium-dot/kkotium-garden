// src/lib/suppliers/auto-assign.ts
// ============================================================================
// SUPPLIER_AUTO_ASSIGN_2026-12-09 (D-LINK-1 follow-up) — attach the real
// supplier to products that were imported with the "supplier to be
// confirmed" placeholder (UNASSIGNED), using the seller id the Domeggook bulk
// inventory call already returns (verified live: multiple=true items carry
// seller.id / nick / company). Runs inside the daily inventory poll, so every
// future import self-heals without a manual step.
//
// Match order per seller id:
//   1. Supplier.domeggookSellerId === sellerId
//   2. Supplier with no seller id whose name === seller display name
//      (also records the seller id on it, so next time rule 1 hits)
//   3. Otherwise create a supplier (platform DMM). The operator can rename it
//      later in supplier management.
// Only products currently on the UNASSIGNED placeholder are touched; a supplier
// the operator chose by hand is never overwritten.
//
// H (2026-12-10): OwnerClan parity. The OwnerClan adapter reports the vendor as
// "owc:<vendorKey>" (metadata.vendorKey) with the vendor name from
// `production`. The prefix keeps it from colliding with Domeggook seller ids in
// the shared Supplier.domeggookSellerId column, and decides the platform of a
// created supplier and of the product's supplier_platform_code.
// ============================================================================

import { prisma } from '@/lib/prisma';
import { UNASSIGNED_SUPPLIER } from '@/lib/products/seller-code-parse';

export interface SellerHint {
  productId: string;
  sellerId: string;
  sellerName: string | null;
}

export interface AutoAssignResult {
  assignedProducts: number;
  matchedExisting: number;
  createdSuppliers: number;
  errors: string[];
}

const PLATFORM_CODE = 'DMM';
// "auto-registered from Domeggook seller info" — shown in supplier management
const AUTO_DESCRIPTION = '도매꾹 판매자 정보로 자동 등록';
// "auto-registered from OwnerClan vendor info"
const AUTO_DESCRIPTION_OWC = '오너클랜 공급사 정보로 자동 등록';
const OWC_PREFIX = 'owc:';

/** Platform of a (possibly namespaced) seller id. */
export function platformOfSellerId(sellerId: string): 'DMM' | 'OWC' {
  return sellerId.startsWith(OWC_PREFIX) ? 'OWC' : 'DMM';
}
/** Abbr source: Korean vendor names strip to nothing, so OWC uses "OWC<vendorKey>". */
function abbrSeed(sellerId: string): string {
  return platformOfSellerId(sellerId) === 'OWC' ? `OWC${sellerId.slice(OWC_PREFIX.length)}` : sellerId;
}
/** Fallback supplier name when the platform gives none: "오너클랜 공급사 <vendorKey>". */
function displayName(nameKey: string, sellerId: string): string {
  if (nameKey) return nameKey;
  return platformOfSellerId(sellerId) === 'OWC' ? `오너클랜 공급사 ${sellerId.slice(OWC_PREFIX.length)}` : sellerId;
}
function descriptionFor(platform: string): string {
  return platform === 'OWC' ? AUTO_DESCRIPTION_OWC : AUTO_DESCRIPTION;
}

function alnumUpper(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Pick a unique 2-4 char abbr derived from the seller id. Mutates `taken`. */
export function pickAbbr(sellerId: string, taken: Set<string>): string {
  const base = alnumUpper(sellerId);
  const letters = base.replace(/[0-9]/g, '');
  const candidates: string[] = [];
  if (letters.length >= 3) candidates.push(letters.slice(0, 3), letters.slice(0, 4));
  if (base.length >= 3) candidates.push(base.slice(0, 3), base.slice(0, 4));
  for (let i = 2; i < letters.length && candidates.length < 16; i += 1) {
    candidates.push(letters.slice(0, 2) + letters[i]);
  }
  for (const c of candidates) {
    if (c.length >= 2 && c.length <= 4 && !taken.has(c)) {
      taken.add(c);
      return c;
    }
  }
  const head = (letters.slice(0, 2) || 'DM').padEnd(2, 'X');
  for (let n = 0; n < 100; n += 1) {
    const c = head + String(n).padStart(2, '0');
    if (!taken.has(c)) {
      taken.add(c);
      return c;
    }
  }
  throw new Error(`no free abbr for seller ${sellerId}`);
}

function pickCode(sellerId: string, taken: Set<string>): string {
  const platform = platformOfSellerId(sellerId);
  const raw = platform === 'OWC' ? sellerId.slice(OWC_PREFIX.length) : sellerId;
  const base = `${platform}-${alnumUpper(raw).slice(0, 12) || 'SELLER'}`;
  let code = base;
  for (let n = 2; taken.has(code); n += 1) code = `${base}-${n}`;
  taken.add(code);
  return code;
}

export async function autoAssignSuppliers(hints: SellerHint[]): Promise<AutoAssignResult> {
  const result: AutoAssignResult = { assignedProducts: 0, matchedExisting: 0, createdSuppliers: 0, errors: [] };
  const usable = hints.filter((h) => h.productId && h.sellerId);
  if (usable.length === 0) return result;

  const placeholder = await prisma.supplier.findUnique({
    where: { code: UNASSIGNED_SUPPLIER.code },
    select: { id: true },
  });
  if (!placeholder) return result;

  // Only products still on the placeholder.
  const targets = await prisma.product.findMany({
    where: { id: { in: usable.map((h) => h.productId) }, supplierId: placeholder.id },
    select: { id: true },
  });
  const targetIds = new Set(targets.map((t) => t.id));
  const pending = usable.filter((h) => targetIds.has(h.productId));
  if (pending.length === 0) return result;

  const suppliers = await prisma.supplier.findMany({
    select: { id: true, name: true, code: true, abbr: true, domeggookSellerId: true },
  });
  const bySeller = new Map<string, string>();
  const byNameNoSeller = new Map<string, string>();
  for (const s of suppliers) {
    if (s.domeggookSellerId) bySeller.set(s.domeggookSellerId, s.id);
    else if (s.id !== placeholder.id) byNameNoSeller.set(s.name.trim(), s.id);
  }
  const takenAbbr = new Set(suppliers.map((s) => s.abbr.toUpperCase()));
  const takenCode = new Set(suppliers.map((s) => s.code.toUpperCase()));
  const platforms = await prisma.platform.findMany({ where: { code: { in: [PLATFORM_CODE, 'OWC'] } }, select: { id: true, code: true } });
  const platformIdByCode = new Map(platforms.map((pl) => [pl.code, pl.id]));

  // Group products per seller so each supplier is resolved once.
  const groups = new Map<string, { name: string | null; productIds: string[] }>();
  for (const h of pending) {
    const g = groups.get(h.sellerId) ?? { name: h.sellerName, productIds: [] };
    if (!g.name && h.sellerName) g.name = h.sellerName;
    g.productIds.push(h.productId);
    groups.set(h.sellerId, g);
  }

  for (const [sellerId, g] of groups) {
    const sellerPlatform = platformOfSellerId(sellerId);
    try {
      let supplierId = bySeller.get(sellerId) ?? null;
      const nameKey = g.name?.trim() ?? '';
      if (supplierId) {
        result.matchedExisting += 1;
      } else if (nameKey && byNameNoSeller.has(nameKey)) {
        supplierId = byNameNoSeller.get(nameKey)!;
        await prisma.supplier.update({ where: { id: supplierId }, data: { domeggookSellerId: sellerId } });
        byNameNoSeller.delete(nameKey);
        bySeller.set(sellerId, supplierId);
        result.matchedExisting += 1;
      } else {
        const created = await prisma.supplier.create({
          data: {
            name: displayName(nameKey, sellerId).slice(0, 100),
            code: pickCode(sellerId, takenCode),
            abbr: pickAbbr(abbrSeed(sellerId), takenAbbr),
            platformCode: sellerPlatform,
            platformId: platformIdByCode.get(sellerPlatform) ?? null,
            domeggookSellerId: sellerId,
            description: descriptionFor(sellerPlatform),
          },
          select: { id: true },
        });
        supplierId = created.id;
        bySeller.set(sellerId, supplierId);
        result.createdSuppliers += 1;
      }
      const upd = await prisma.product.updateMany({
        where: { id: { in: g.productIds }, supplierId: placeholder.id },
        data: { supplierId, supplier_platform_code: sellerPlatform },
      });
      result.assignedProducts += upd.count;
    } catch (err) {
      result.errors.push(`seller ${sellerId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return result;
}

/**
 * Resolve (or create) the supplier row for one Domeggook seller. Same match
 * order as autoAssignSuppliers: seller id -> name without seller id -> create.
 * Used by the substitute-source flow when a listing switches to a new seller.
 */
export async function resolveSupplierForSeller(sellerId: string, sellerName: string | null): Promise<{ id: string; created: boolean }> {
  const bySeller = await prisma.supplier.findFirst({ where: { domeggookSellerId: sellerId }, select: { id: true } });
  if (bySeller) return { id: bySeller.id, created: false };
  const nameKey = sellerName?.trim() ?? '';
  if (nameKey) {
    const byName = await prisma.supplier.findFirst({
      where: { name: nameKey, domeggookSellerId: null, NOT: { code: UNASSIGNED_SUPPLIER.code } },
      select: { id: true },
    });
    if (byName) {
      await prisma.supplier.update({ where: { id: byName.id }, data: { domeggookSellerId: sellerId } });
      return { id: byName.id, created: false };
    }
  }
  const existing = await prisma.supplier.findMany({ select: { code: true, abbr: true } });
  const sellerPlatform = platformOfSellerId(sellerId);
  const platform = await prisma.platform.findFirst({ where: { code: sellerPlatform }, select: { id: true } });
  const created = await prisma.supplier.create({
    data: {
      name: displayName(nameKey, sellerId).slice(0, 100),
      code: pickCode(sellerId, new Set(existing.map((s) => s.code.toUpperCase()))),
      abbr: pickAbbr(abbrSeed(sellerId), new Set(existing.map((s) => s.abbr.toUpperCase()))),
      platformCode: sellerPlatform,
      platformId: platform?.id ?? null,
      domeggookSellerId: sellerId,
      description: descriptionFor(sellerPlatform),
    },
    select: { id: true },
  });
  return { id: created.id, created: true };
}
