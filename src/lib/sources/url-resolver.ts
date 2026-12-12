// src/lib/sources/url-resolver.ts
// ============================================================================
// P (2026-12-12): one place that turns what the operator pastes into the
// 꿀통 담기 box (a supplier URL or a bare product code) into
// { platform, productNo }. Before this, three crawl routes each carried their
// own Domeggook-only extractProductNo, so OwnerClan input was unrecognized.
//
// Rules
//   DMM (Domeggook/Domemae) — unchanged from the old extractProductNo:
//     .../s/12345678 · ...?uid=12345678 · ...?no=12345678 · bare 6-10 digits
//   OWC (OwnerClan) — bare item code: 'W' + 6 letters/digits (e.g. WFOGZEH),
//     the same shape seller-code-parse.ts recognizes.
//   OwnerClan product URLs are NOT parsed yet: the operator will supply real
//   example URLs first (no guessing the format). Until then an ownerclan.com
//   URL returns a clear "enter the code" reason instead of a silent failure.
// ============================================================================

export type SourcePlatform = 'DMM' | 'OWC';

export interface ResolvedSource {
  platform: SourcePlatform;
  productNo: string;
}

export type ResolveFailure = 'empty' | 'owc_url_not_supported_yet' | 'unrecognized';

export type ResolveResult = ({ ok: true } & ResolvedSource) | { ok: false; reason: ResolveFailure };

const OWC_CODE = /^W[A-Z0-9]{6}$/i;

export function resolveSourceInput(raw: string | null | undefined): ResolveResult {
  const input = (raw ?? '').trim();
  if (!input) return { ok: false, reason: 'empty' };

  if (OWC_CODE.test(input)) return { ok: true, platform: 'OWC', productNo: input.toUpperCase() };

  const short = input.match(/\/s\/(\d{6,10})/);
  if (short) return { ok: true, platform: 'DMM', productNo: short[1] };
  if (/domeggook\.com/i.test(input) || !/^https?:/i.test(input)) {
    const uid = input.match(/[?&](?:uid|no)=(\d{6,10})/);
    if (uid) return { ok: true, platform: 'DMM', productNo: uid[1] };
  }
  if (/^\d{6,10}$/.test(input)) return { ok: true, platform: 'DMM', productNo: input };

  if (/ownerclan\.com/i.test(input)) return { ok: false, reason: 'owc_url_not_supported_yet' };
  return { ok: false, reason: 'unrecognized' };
}

/** Operator-facing message for a failed resolve (Korean UI copy). */
export function resolveFailureMessage(reason: ResolveFailure): string {
  switch (reason) {
    case 'empty':
      return 'URL 또는 상품번호를 입력해주세요';
    case 'owc_url_not_supported_yet':
      return '오너클랜은 지금은 상품코드(W로 시작하는 7자리, 예: WFOGZEH)로 넣어 주세요';
    default:
      return '도매꾹·도매매 URL/상품번호 또는 오너클랜 상품코드(W로 시작하는 7자리)만 지원합니다';
  }
}

/**
 * Platform of a stored source URL (crawl_logs.url / prefill sourceUrl). Host
 * only — used to tell an OwnerClan item from a Domeggook one downstream.
 */
export function platformOfSourceUrl(url: string | null | undefined): SourcePlatform | null {
  if (!url) return null;
  if (/ownerclan\.com/i.test(url)) return 'OWC';
  if (/domeggook\.com/i.test(url)) return 'DMM';
  return null;
}

/**
 * Supplier reference of a stored source URL: the crawl routes store
 * Domeggook URLs as given and OwnerClan items as the adapter's product URL
 * (…?selfcode=Wxxxxxx). Used where a crawl_log becomes a product.
 */
export function sourceRefFromUrl(url: string | null | undefined): ResolvedSource | null {
  const platform = platformOfSourceUrl(url);
  if (!url || !platform) return null;
  if (platform === 'OWC') {
    const m = url.match(/[?&]selfcode=(W[A-Z0-9]{6})(?![A-Za-z0-9])/i);
    return m ? { platform, productNo: m[1].toUpperCase() } : null;
  }
  const r = resolveSourceInput(url);
  return r.ok === true ? { platform: r.platform, productNo: r.productNo } : null;
}

/** D-CODE-1 seller management code for a single supplier item ("OWC_WFOGZEH"). */
export function standardSellerCode(ref: ResolvedSource): string {
  return `${ref.platform}_${ref.productNo}`;
}
