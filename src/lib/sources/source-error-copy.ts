// src/lib/sources/source-error-copy.ts
// ============================================================================
// V (2026-12-12): turn a supplier lookup failure into operator copy. The raw
// adapter text ("Network error contacting OwnerClan GraphQL [op=item ...]
// timeout 30000ms") was shown as-is on the crawl screen and the substitute
// panel. Screens now show `message` and keep `detail` behind a fold.
// Pure (no server imports) so client components can use it too.
// ============================================================================

export type SourceErrorKind = 'slow' | 'throttled' | 'auth' | 'notFound' | 'other';

export interface SourceErrorCopy {
  kind: SourceErrorKind;
  /** Short Korean sentence for the screen. */
  message: string;
  /** Raw technical reason, for the fold. Already secret-free from the adapter. */
  detail: string;
  /** Worth a retry button / one automatic retry. */
  retriable: boolean;
}

const PLATFORM_NAME: Record<string, string> = { OWC: '오너클랜', DMM: '도매꾹' };

/** Classify from the adapter error kind (when known) and the raw text. */
export function sourceErrorCopy(platform: string, raw: string | null | undefined, adapterKind?: string | null): SourceErrorCopy {
  const name = PLATFORM_NAME[platform] ?? platform;
  // Token fingerprints from the OwnerClan instrumentation are not shown either.
  const detail = (raw ?? '').replace(/\/?tok=[^\s\]]*/gi, '').replace(/\s+/g, ' ').trim();
  const text = `${adapterKind ?? ''} ${detail}`;

  if (/RateLimited|Too many|429/i.test(text)) {
    return { kind: 'throttled', message: `${name}에 요청이 몰려 잠시 막혔어요. 1~2분 뒤 다시 불러오세요.`, detail, retriable: true };
  }
  if (/NotFound|not found|not_found/i.test(text)) {
    return { kind: 'notFound', message: `${name}에서 이 상품을 찾지 못했어요. 상품코드나 주소를 확인해 주세요.`, detail, retriable: false };
  }
  if (/timeout|timed out|ETIMEDOUT|ECONNRESET|aborted|Network/i.test(text)) {
    const ms = Number(detail.match(/timeout\s*(\d{4,6})\s*ms/i)?.[1] ?? 0);
    const secs = ms > 0 ? `(${Math.round(ms / 1000)}초 넘게 걸렸어요)` : '';
    return { kind: 'slow', message: `${name} 응답이 늦어요${secs}. 잠시 뒤 다시 불러오세요.`, detail, retriable: true };
  }
  if (/AuthFailed|401|403/i.test(text)) {
    return { kind: 'auth', message: `${name} 로그인 확인이 잠시 안 돼요. 다시 불러와도 같으면 공급사 로그인 설정을 확인해 주세요.`, detail, retriable: true };
  }
  return { kind: 'other', message: `${name}에서 상품 정보를 불러오지 못했어요. 잠시 뒤 다시 불러오세요.`, detail, retriable: true };
}
