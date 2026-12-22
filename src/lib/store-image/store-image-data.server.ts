// src/lib/store-image/store-image-data.server.ts
// Store image maker v1: read-only product lookups.
//   new products   created within N days (default 14), on sale in the store, with an image
//   by ids         for the manual add list
//   search         name contains, for manual add
// App DB reads only. No store call, no write.
import { prisma } from '@/lib/prisma';
import { pickStoreImage, NEW_DAYS_DEFAULT, type StoreImageProduct } from './formats';

const SELECT = {
  id: true,
  name: true,
  salePrice: true,
  main_image_url: true,
  mainImage: true,
  createdAt: true,
} as const;

type Row = {
  id: string;
  name: string;
  salePrice: number;
  main_image_url: string | null;
  mainImage: string | null;
  createdAt: Date;
};

function toItem(r: Row): StoreImageProduct | null {
  const imageUrl = pickStoreImage(r);
  if (!imageUrl) return null;
  return { id: r.id, name: r.name, salePrice: r.salePrice, imageUrl, createdAt: r.createdAt.toISOString() };
}

function compact(rows: Row[]): StoreImageProduct[] {
  const out: StoreImageProduct[] = [];
  for (const r of rows) {
    const it = toItem(r);
    if (it) out.push(it);
  }
  return out;
}

export async function loadNewProducts(opts: { days?: number; limit?: number; now?: number } = {}): Promise<StoreImageProduct[]> {
  const days = opts.days ?? NEW_DAYS_DEFAULT;
  const since = new Date((opts.now ?? Date.now()) - days * 86_400_000);
  const rows = await prisma.product.findMany({
    where: { createdAt: { gte: since }, naver_status_type: 'SALE', naverProductId: { not: null } },
    orderBy: { createdAt: 'desc' },
    take: opts.limit ?? 30,
    select: SELECT,
  });
  return compact(rows);
}

export async function loadProductsByIds(ids: string[]): Promise<StoreImageProduct[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.product.findMany({ where: { id: { in: ids.slice(0, 50) } }, select: SELECT });
  const byId = new Map(compact(rows).map((p) => [p.id, p]));
  return ids.map((id) => byId.get(id)).filter((p): p is StoreImageProduct => !!p);
}

export async function searchProductsByName(q: string, limit = 20): Promise<StoreImageProduct[]> {
  const term = q.trim();
  if (term.length < 1) return [];
  const rows = await prisma.product.findMany({
    where: { name: { contains: term, mode: 'insensitive' } },
    orderBy: { updatedAt: 'desc' },
    take: limit,
    select: SELECT,
  });
  return compact(rows);
}
