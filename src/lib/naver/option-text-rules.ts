// src/lib/naver/option-text-rules.ts
// ============================================================================
// OPTION_TEXT_RULES_2026-12-09 — single authority for Naver option name/value
// text hygiene. Every option write path (seed-planting form, PUT/POST
// /api/products, Excel export, Commerce API register builder) must pass option
// text through here so a forbidden character is caught ONCE, app-wide.
//
// Source (cross-verified 2026-12-09 against the official Naver bulk-upload
// template ExcelSaveTemplate_20260324.xlsx, guide row 5):
//   - A5 판매자상품코드 / C5 상품명 / CA5 구매평 비노출 사유 all state the same
//     store-wide rule: the characters  \ * ? " < >  cannot be entered.
//   - O5 옵션값: values inside one option axis are separated by a comma (,) and
//     axes are separated by a newline — so a comma or newline INSIDE a value
//     silently splits it into extra options on upload.
//   - N5 옵션명: max 25 characters, multiple names separated by newline.
// The option columns themselves do not repeat the \*?"<> list, so applying it
// to option text is the conservative reading of the store-wide rule (it can
// only prevent a rejection, never cause one).
// ============================================================================

/** Characters Naver rejects in seller-entered text fields (official template). */
export const NAVER_FORBIDDEN_CHARS = ['\\', '*', '?', '"', '<', '>'] as const;

/** Option values additionally cannot contain the Excel delimiters. */
const VALUE_DELIMITERS = [',', '\n', '\r'] as const;

/** Official max length of one option name (template N5). */
export const NAVER_OPTION_NAME_MAX = 25;

const FORBIDDEN_RE = /[\\*?"<>]/g;
const DELIM_RE = /[,\r\n]/g;

export interface OptionTextIssue {
  original: string;
  cleaned: string;
  /** Distinct offending characters found, for operator-facing messages. */
  chars: string[];
  truncated: boolean;
}

function distinctChars(s: string, re: RegExp): string[] {
  const found = s.match(re) ?? [];
  return Array.from(new Set(found.map((c) => (c === '\n' || c === '\r' ? '줄바꿈' : c))));
}

/** Clean one option VALUE (axis entry). Pure. */
export function sanitizeOptionValue(raw: string): string {
  return String(raw ?? '')
    .replace(FORBIDDEN_RE, ' ')
    .replace(DELIM_RE, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Clean one option NAME (axis label). Pure. Commas are allowed in names. */
export function sanitizeOptionName(raw: string): string {
  return String(raw ?? '')
    .replace(FORBIDDEN_RE, ' ')
    .replace(/[\r\n]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, NAVER_OPTION_NAME_MAX);
}

/** Inspect a value without changing it — null when it is already clean. */
export function inspectOptionValue(raw: string): OptionTextIssue | null {
  const original = String(raw ?? '');
  const cleaned = sanitizeOptionValue(original);
  if (cleaned === original.trim()) return null;
  return {
    original,
    cleaned,
    chars: [...distinctChars(original, FORBIDDEN_RE), ...distinctChars(original, DELIM_RE)],
    truncated: false,
  };
}

/** Inspect a name without changing it — null when it is already clean. */
export function inspectOptionName(raw: string): OptionTextIssue | null {
  const original = String(raw ?? '');
  const cleaned = sanitizeOptionName(original);
  if (cleaned === original.trim()) return null;
  return {
    original,
    cleaned,
    chars: distinctChars(original, /[\\*?"<>\r\n]/g),
    truncated: original.trim().replace(FORBIDDEN_RE, ' ').replace(/\s{2,}/g, ' ').length > NAVER_OPTION_NAME_MAX,
  };
}

export { VALUE_DELIMITERS };
