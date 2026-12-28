// CAT-E (2026-12-28): a supplier category code is not a Naver category code.
// Only a code that exists in the Naver list, or one reached through a trusted
// dome_code mapping, may be stored as naverCategoryCode.
import { NAVER_CATEGORIES_FULL } from './naver-categories-full';
import { isTrustedMappingSource } from './category-mapping-trust';

export interface DomeMapping { d1: string; d2: string; d3: string; d4: string | null; source: string }

export function resolveNaverCategoryCode(rawCode: string | null | undefined, mapping: DomeMapping | null): string {
  const raw = (rawCode ?? '').trim();
  if (raw && NAVER_CATEGORIES_FULL.some((c) => c.code === raw)) return raw;
  if (!mapping || !isTrustedMappingSource(mapping.source)) return '';
  return NAVER_CATEGORIES_FULL.find(
    (c) => c.d1 === mapping.d1 && c.d2 === mapping.d2 && c.d3 === mapping.d3 && (c.d4 || '') === (mapping.d4 || ''),
  )?.code ?? '';
}
