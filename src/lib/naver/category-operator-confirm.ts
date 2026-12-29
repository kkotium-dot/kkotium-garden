// A category the operator picked in seed planting is remembered as 'manual' and
// settles the "카테고리 확인 필요" flag. Best-effort: never fails a product save.

import { prisma } from '@/lib/prisma';
import { nameHashKey, saveMapping } from '@/lib/dome-category-cache';
import { NAVER_CATEGORIES_FULL } from '@/lib/naver/naver-categories-full';

export async function rememberOperatorCategory(args: {
  productId: string;
  productName: string;
  naverCategoryCode: unknown;
  domeCategoryCode?: unknown;
}): Promise<void> {
  try {
    const entry = NAVER_CATEGORIES_FULL.find((c) => c.code === String(args.naverCategoryCode ?? ''));
    if (!entry || !entry.d3) return;
    const mapping = {
      d1: entry.d1,
      d2: entry.d2,
      d3: entry.d3,
      d4: entry.d4 || null,
      naverCategoryCode: entry.code,
      confidence: 100,
      source: 'manual' as const,
    };
    const nameKey = nameHashKey(args.productName);
    if (nameKey) await saveMapping({ kind: 'name_hash', key: nameKey, ...mapping });
    const domeCode = typeof args.domeCategoryCode === 'string' ? args.domeCategoryCode.trim() : '';
    if (domeCode) await saveMapping({ kind: 'dome_code', key: domeCode, ...mapping });

    const product = await prisma.product.findUnique({ where: { id: args.productId }, select: { internalTags: true } });
    const tags = Array.isArray(product?.internalTags) ? (product.internalTags as string[]) : [];
    if (tags.includes('category_confirm_needed')) {
      await prisma.product.update({
        where: { id: args.productId },
        data: { internalTags: tags.filter((t) => t !== 'category_confirm_needed') },
      });
    }
  } catch (e) {
    console.warn('[category] operator-confirmed save failed:', String(e).slice(0, 150));
  }
}
