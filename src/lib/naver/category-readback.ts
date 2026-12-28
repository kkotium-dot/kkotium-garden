// CAT-A (2026-12-28): after a registration, read the product back and say so
// when Naver stored a different category. Read-only; never fails the caller.

export const CATEGORY_DIFFERS = '네이버에 저장된 카테고리가 보낸 값과 달라요';
export const CATEGORY_UNCHECKED = '네이버에 저장된 카테고리를 확인하지 못했어요';

export async function readBackCategory(
  originProductNo: string,
  sentCode: string,
  read: (productNo: string) => Promise<any>,
): Promise<string | null> {
  try {
    const stored = String((await read(originProductNo))?.originProduct?.leafCategoryId ?? '');
    if (!stored) return CATEGORY_UNCHECKED;
    if (stored === String(sentCode)) return null;
    console.warn(`[category-readback] ${originProductNo}: sent ${sentCode}, stored ${stored}`);
    return CATEGORY_DIFFERS;
  } catch (e) {
    console.warn('[category-readback] read failed:', String(e).slice(0, 120));
    return CATEGORY_UNCHECKED;
  }
}
