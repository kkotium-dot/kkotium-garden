// src/lib/naver/category-ai-suggest.ts
//
// UCE-10 (2026-09-04, 결함A): Groq AI 교차확인 + 결정론 결과 신뢰 게이트를
// /api/category/suggest/route.ts에서 뽑아낸 단일 진실 공급원. 이전엔 이 로직이
// route.ts 안에만 있어서 sourcing-recommender.ts가 matchDeterministicCategories()를
// 검증 없이 단독 호출했다(#295 단일권위 위반 — 소싱 라벨이 씨앗심기 UI와 다른
// 판정을 받음, 실측: "거실등"류가 AI 폴백 없이 trendD1 문자열매칭으로 새어
// "식품(카테고리 미확정)"으로 저장됨). 이제 route.ts와 sourcing-recommender.ts
// 둘 다 이 모듈 하나만 거친다.

import { sameTriple } from './category-mapping-trust';
import { NAVER_CATEGORIES_FULL, NAVER_DEPTH1_LIST } from './naver-categories-full';
import { callGroq } from '../ai/groq';
import { callGemini, hasGeminiKey } from '../ai/gemini';
import type { DeterministicMatch } from './category-deterministic-matcher';

// UCE-7 (2026-08-27): deterministic-match confidence gate. The matcher itself
// (category-deterministic-matcher.ts) weights head vs. modifier nouns and
// still occasionally lands on a genuinely weak guess (e.g. a reverse-
// containment fallback match, or two top candidates from different d1
// branches scored close together). Rather than trust a shaky deterministic
// guess outright, ask Groq for a corrective second opinion — but ONLY for
// this low-confidence slice, so the AI call stays cost-gated to cases that
// actually need it (a confident deterministic hit never calls Groq).
const DETERMINISTIC_MIN_CONFIDENT_SCORE = 20; // below this, the top guess alone is too weak to trust
const DETERMINISTIC_D1_CONFLICT_GAP = 10; // top vs runner-up this close counts as a real disagreement
const DETERMINISTIC_D1_CONFLICT_CEILING = 40; // only a disagreement when the top score itself isn't already decisive

// d1 정합성 게이트: true when the deterministic top candidate is either too
// weak on its own, or is contradicted by an almost-as-strong candidate from a
// DIFFERENT d1. See route.ts's original UCE-7b comment for the full rationale
// (Tier 2/3 top matches are always low-confidence regardless of score).
export function isDeterministicLowConfidence(matches: DeterministicMatch[]): boolean {
  const top = matches[0];
  if (!top) return true;
  if (top.tier !== 1) return true;
  // UCE-11 (결함C, 2026-09-05): a `<` boundary let a top score that landed
  // EXACTLY on the threshold (e.g. 20.00, the single-fragment partial-match
  // score for "얼음트레이" -> 전기밥솥>내솥/패킹/트레이) pass as "confident"
  // when it was really the weakest possible pass. `<=` closes that gap.
  if (top.score <= DETERMINISTIC_MIN_CONFIDENT_SCORE) return true;
  // UCE-11 (결함B, 2026-09-06 재점검) — 동음이의 리프 충돌("우산" 등): top이
  // 진짜 d4 리프인데 그 이름이 다른 d1의 더 넓은 d3 브랜치와도 겹치고, 상품명
  // 어디에도 top 자신의 d2가 문맥으로 나타나지 않으면 우연한 이름충돌로 보고
  // 저신뢰 처리한다. CONFLICT_CEILING을 넘는 고득점(75점 등)도 이 체크는
  // 우회하지 않는다 — 아래 gap 체크와 달리 top.score 크기와 무관한 구조적
  // 신호이기 때문(계산은 category-deterministic-matcher.ts 참고).
  if (top.homonymUnconfirmed) return true;
  const second = matches[1];
  if (second && second.d1 !== top.d1 && top.score < DETERMINISTIC_D1_CONFLICT_CEILING) {
    if (top.score - second.score <= DETERMINISTIC_D1_CONFLICT_GAP) return true;
  }
  return false;
}

// UCE-2 (2026-08-27): a handful of REAL rows sampled from NAVER_CATEGORIES_FULL
// (not hand-invented) so the model sees the real naming convention (e.g.
// "여성의류", "요가/필라테스") instead of inventing plausible-sounding but
// nonexistent categories.
const FEW_SHOT_D1S = ['패션의류', '생활/건강', '가구/인테리어', '디지털/가전', '스포츠/레저'];
function buildFewShotExamples(): string {
  return FEW_SHOT_D1S.map((d1) => {
    const row = NAVER_CATEGORIES_FULL.find((c) => c.d1 === d1 && c.d3);
    return row ? `{"d1":"${row.d1}","d2":"${row.d2}","d3":"${row.d3}"}` : null;
  })
    .filter((x): x is string => !!x)
    .join(', ');
}

function buildCategoryPrompt(productName: string): string {
  const fewShot = buildFewShotExamples();
  return `You are a Naver SmartStore SEO expert. Given a Korean product name, output the top 3 Naver shopping category paths (d1 > d2 > d3).

Product: "${productName}"

CRITICAL RULES (verified against actual Naver DB):
- 잠옷/홈웨어/파자마 → 패션의류 > 여성언더웨어/잠옷 > 잠옷/홈웨어 (NOT 여성의류)
- 레깅스 → 패션의류 > 여성의류 > 레깅스
- 요가복/필라테스 → 스포츠/레저 > 요가/필라테스 > 요가복
- 이불/차렵이불 → 가구/인테리어 > 침구단품 > 차렵이불
- 소파 → 가구/인테리어 > 거실가구 > 소파
- 두꺼비집가리개/분전함커버 → 가구/인테리어 > 인테리어소품 > 인터폰박스
- 인테리어소품/장식 → 가구/인테리어 > 인테리어소품 > 기타장식용품
- 반려동물/펫 관련 용품(급식기·급수기·사료·장난감 등) → d1은 "반려동물"이나 "펫용품"이 아니라 "생활/건강" > "반려동물" > (구체적 하위카테고리)

REAL examples of the exact d1/d2/d3 naming convention used (do not invent names outside this style — these are real rows, not a template):
${fewShot}

- Every d1/d2/d3 you output MUST be a real Naver category name in this exact style — never invent a plausible-sounding one.
- If you are not confident the product matches a real category you know, respond with an empty array [] instead of guessing.

Respond ONLY with raw JSON array (no markdown):
[{"d1":"...","d2":"...","d3":"..."},{"d1":"...","d2":"...","d3":"..."},{"d1":"...","d2":"...","d3":"..."}]`;
}

const CATEGORY_SYSTEM_PROMPT = 'Output ONLY a raw JSON array. First character must be [. Last must be ]. No markdown, no explanation.';

// UCE-2 (2026-08-27): parses+validates raw model text into a category array,
// shared by both providers so a parsing fix benefits Groq and Gemini alike
// (#62 — single authority, not duplicated per-provider logic).
function parseCategoryResponse(
  text: string,
  productName: string,
  logTag: string,
): Array<{ d1: string; d2: string; d3: string }> {
  // UCE-2: always log the raw response (truncated) — this is the single
  // biggest gap that made usedAI:false unfixable before: we only ever saw a
  // 120-char slice of the *thrown error*, never the model's actual text.
  console.log(`[category-ai-suggest][${logTag}-raw] "${productName}" (${text.length} chars): ${text.slice(0, 300)}`);

  if (!text.trim()) throw new Error(`${logTag} empty response (reason=empty_response)`);

  // Strip markdown fences if present
  const clean = text.replace(/^```(?:json)?\s*/, '').replace(/\s*```\s*$/, '').trim();
  const startIdx = clean.indexOf('[');
  const endIdx = clean.lastIndexOf(']');
  if (startIdx === -1 || endIdx === -1) {
    throw new Error(`No JSON array (reason=no_json_brackets) in: ${clean.slice(0, 200)}`);
  }

  let parsed: Array<{ d1: string; d2: string; d3: string }>;
  try {
    parsed = JSON.parse(clean.slice(startIdx, endIdx + 1));
  } catch (e) {
    throw new Error(`JSON.parse failed (reason=json_parse_error): ${String(e).slice(0, 120)} | raw: ${clean.slice(0, 200)}`);
  }

  // UCE-2 hallucination guard: log (don't silently drop here — validateSuggestion
  // downstream still fuzzy-matches) any d1 that isn't even in the real depth-1
  // list, so a hallucination pattern is visible in logs instead of invisible.
  const hallucinated = parsed.filter((p) => p?.d1 && !NAVER_DEPTH1_LIST.includes(p.d1));
  if (hallucinated.length > 0) {
    console.warn(`[category-ai-suggest][${logTag}-hallucination] "${productName}" produced non-existent d1: ${hallucinated.map((h) => h.d1).join(', ')}`);
  }

  return parsed.slice(0, 3);
}

export async function suggestWithGroq(
  productName: string
): Promise<Array<{ d1: string; d2: string; d3: string }>> {
  const text = await callGroq(buildCategoryPrompt(productName), CATEGORY_SYSTEM_PROMPT);
  return parseCategoryResponse(text, productName, 'groq');
}

// GEMINI_CATEGORY_CROSSCHECK_2026-09-10 (원본메모 지시: "그록에 한계가
// 있다면 제미나이가 더 정확한지 교차검증") — 실측 결론: Gemini가 Groq보다
// 일반적으로 더 뛰어나다는 확실한 벤치마크 근거는 있으나(Artificial
// Analysis Intelligence Index), 한국어 쇼핑몰 카테고리 분류라는 이
// 정확한 태스크의 비교 벤치마크는 공개 출처로 확인되지 않았다(#324류
// 원칙 — 확인 안 되는 우월성 주장 채택 금지). 실제 이번 세션 결함(얼굴망
// →출산/육아)의 근본원인은 모델 성능이 아니라 UI가 needsConfirmation을
// 무시한 것이었다(rev163). 따라서 "모델 교체"가 아니라 "저신뢰 상황에서만
// Groq+Gemini 둘 다에게 물어 일치하면 신뢰상승, 불일치하면 여전히 사람
// 확인"하는 이중 검증으로 설계 — 평상시(고신뢰) 비용은 그대로, 애매한
// 케이스만 한 번 더 확인해 정확도를 높인다.
export async function suggestWithGemini(
  productName: string
): Promise<Array<{ d1: string; d2: string; d3: string }>> {
  const text = await callGemini(buildCategoryPrompt(productName), CATEGORY_SYSTEM_PROMPT);
  return parseCategoryResponse(text, productName, 'gemini');
}

export interface CrossCheckResult {
  /** Validated suggestions to actually use — Groq's if both engines agree or
   *  Gemini failed/empty; otherwise still Groq's (kept as the primary display
   *  value) but agreement=false signals the caller to keep needsConfirmation. */
  suggestions: Array<{ d1: string; d2: string; d3: string }>;
  /** true when Groq and Gemini's top d1 match (a real independent-signal
   *  agreement, not just "both non-empty") — the caller may treat this as
   *  confirmed even though the deterministic matcher itself was weak. */
  agreement: boolean;
  /** CAT-C: set only when both engines' top pick is the same d1, d2 and d3. */
  agreedTop: { d1: string; d2: string; d3: string } | null;
  /** Which engines actually returned a non-empty, valid result. */
  engineResults: { groq: 'ok' | 'empty' | 'error'; gemini: 'ok' | 'empty' | 'error' | 'not_configured' };
}

/**
 * GEMINI_CATEGORY_CROSSCHECK_2026-09-10 — call Groq AND Gemini (when
 * configured) for a low-confidence deterministic guess, and report whether
 * they agree. Never throws — a total failure of both engines returns an
 * empty suggestions array with agreement:false, which the caller (route.ts)
 * already handles as "no AI confirmation" (existing lowConfidenceFallback
 * path, unchanged). This is strictly additive: single-engine behavior when
 * Gemini isn't configured is identical to the pre-existing Groq-only flow.
 */
export async function suggestWithCrossCheck(productName: string): Promise<CrossCheckResult> {
  const [groqSettled, geminiSettled] = await Promise.allSettled([
    suggestWithGroq(productName),
    hasGeminiKey() ? suggestWithGemini(productName) : Promise.reject(new Error('not_configured')),
  ]);

  const groqOk = groqSettled.status === 'fulfilled';
  const groqSuggestions = groqOk ? groqSettled.value : [];
  const groqStatus: 'ok' | 'empty' | 'error' = !groqOk ? 'error' : groqSuggestions.length > 0 ? 'ok' : 'empty';
  if (!groqOk) {
    console.warn('[category-ai-suggest][crosscheck] Groq failed:', String(groqSettled.reason).slice(0, 150));
  }

  let geminiStatus: 'ok' | 'empty' | 'error' | 'not_configured';
  let geminiSuggestions: Array<{ d1: string; d2: string; d3: string }> = [];
  if (geminiSettled.status === 'fulfilled') {
    geminiSuggestions = geminiSettled.value;
    geminiStatus = geminiSuggestions.length > 0 ? 'ok' : 'empty';
  } else if (String(geminiSettled.reason).includes('not_configured')) {
    geminiStatus = 'not_configured';
  } else {
    geminiStatus = 'error';
    console.warn('[category-ai-suggest][crosscheck] Gemini failed:', String(geminiSettled.reason).slice(0, 150));
  }

  // Agreement = both engines' top pick shares the same d1 (broad enough to
  // tolerate d2/d3 phrasing differences, strict enough to mean something —
  // matching d1 across two independently-prompted models is a real signal).
  const agreement =
    groqStatus === 'ok' && geminiStatus === 'ok' && groqSuggestions[0]?.d1 === geminiSuggestions[0]?.d1;

  // ACCESSORY_MISROUTE_FIX_2026-09-17 (v2, 대표님 "전 상품 확장" 지시로
  // 더 깊이 재조사) — 근본원인 확정(Vercel 로그 실측, 2차): 기존 로직은
  // "Groq가 뭐라도 답하면 Groq 우선"이었는데, 실측 결과 Groq가 네이버
  // 카테고리 체계에 아예 존재하지 않는 d1+d2 조합("패션의류 > 여성패션소품",
  // 실제로는 "패션잡화"의 하위 카테고리명)을 만들어내는 경우가 확인됐다 —
  // 이건 phrasing 차이가 아니라 존재하지 않는 카테고리를 지어낸(환각)
  // 경우다. Gemini는 같은 질문에 정확히 유효한 조합("패션잡화 >
  // 헤어액세서리")을 줬다. "먼저 응답한/먼저 나열된 엔진을 신뢰"하는 대신,
  // 각 엔진의 1순위 답이 실제 카테고리 마스터에 유효한 d1+d2 조합인지
  // validateExists로 먼저 걸러 유효한 쪽을 우선한다(둘 다 유효하면 기존
  // 그대로 Groq 우선 — 이 분기가 실제로 바꾸는 것은 "Groq가 무효한 카테고리를
  // 만든 경우"뿐이라 다른 정상 케이스에 영향 없음).
  const groqTopValid = groqSuggestions[0] ? validateExists(groqSuggestions[0].d1, groqSuggestions[0].d2) : false;
  const geminiTopValid = geminiSuggestions[0] ? validateExists(geminiSuggestions[0].d1, geminiSuggestions[0].d2) : false;

  let suggestions: Array<{ d1: string; d2: string; d3: string }>;
  if (groqSuggestions.length > 0 && groqTopValid) {
    suggestions = groqSuggestions;
  } else if (geminiSuggestions.length > 0 && geminiTopValid) {
    suggestions = geminiSuggestions;
  } else if (groqSuggestions.length > 0) {
    suggestions = groqSuggestions; // both invalid or unchecked -- keep prior default
  } else {
    suggestions = geminiSuggestions;
  }

  console.log(
    `[category-ai-suggest][crosscheck] "${productName}" groq=${groqStatus}(${groqSuggestions[0]?.d1 ?? '-'},valid=${groqTopValid}) gemini=${geminiStatus}(${geminiSuggestions[0]?.d1 ?? '-'},valid=${geminiTopValid}) agreement=${agreement}`,
  );

  const agreedTop = agreement && sameTriple(groqSuggestions[0], geminiSuggestions[0]) ? groqSuggestions[0] : null;

  return {
    suggestions,
    agreement,
    agreedTop,
    engineResults: { groq: groqStatus, gemini: geminiStatus },
  };
}

// ACCESSORY_MISROUTE_FIX_2026-09-17 — lightweight existence check (d1+d2
// combination actually appears in the category master), used only to filter
// out a hallucinated top-pick before deciding which engine's answer to trust.
// This is intentionally cheaper than validateSuggestion's full fuzzy-match
// resolution below — it only needs a yes/no here.
function validateExists(d1: string, d2: string): boolean {
  return NAVER_CATEGORIES_FULL.some((c) => c.d1 === d1 && c.d2 === d2);
}

// ── DB validation ─────────────────────────────────────────────────────────────
export function validateSuggestion(
  d1: string, d2: string, d3: string
): { d1: string; d2: string; d3: string; d4?: string } | null {
  // 1. Exact match
  const exact = NAVER_CATEGORIES_FULL.find(c => c.d1 === d1 && c.d2 === d2 && c.d3 === d3);
  if (exact) return { d1: exact.d1, d2: exact.d2, d3: exact.d3, d4: exact.d4 };

  // CATEGORY_MISROUTE_FIX_2026-09-17 (원본메모 재발 확인: "강아지 얼굴망"
  // -> "개껌" 오분류) — 근본원인 확정(Vercel 런타임 로그 실측): AI(Gemini)
  // 는 정확히 "강아지 외출용품"(d1/d2 정답)을 줬는데, 이 텍스트가 실제
  // 카테고리 마스터의 정확한 d3 표기("외출용품", "강아지" 접두사 없음)와
  // 달라 fuzzy 매칭(2줄 아래)이 실패했고, 그러면 이 함수가 "d1d2 배열의
  // 첫 번째 항목을 무조건 반환"하고 있었다 — 그 배열의 정렬 순서상 우연히
  // "강아지 간식>개껌"이 첫 번째였을 뿐, AI의 답과 아무 상관 없는 카테고리가
  // 나온 것. fuzzy 매칭 실패는 "확신 없음"이지 "아무거나 첫 번째가 정답"이
  // 아니므로 null을 반환해 호출부(suggest/route.ts)가 이 AI 답변을
  // "확인되지 않음"으로 정직하게 처리하게 한다(#357 — 근거 없이 채우지
  // 않음). d1+d2까지는 신뢰할 수 있으므로 d3를 비운 채로 반환.
  const d1d2 = NAVER_CATEGORIES_FULL.filter(c => c.d1 === d1 && c.d2 === d2);
  if (d1d2.length > 0) {
    const fuzzy = d1d2.find(c => c.d3 && d3 && (c.d3.includes(d3) || d3.includes(c.d3)));
    if (fuzzy) return { d1: fuzzy.d1, d2: fuzzy.d2, d3: fuzzy.d3, d4: fuzzy.d4 };
    // d3 fuzzy match failed -> only d1+d2 are trustworthy; leave d3 blank
    // rather than guessing a leaf. selfValidateSuggestions elsewhere in this
    // pipeline already treats a blank d3 as "needs confirmation".
    return { d1: d1d2[0].d1, d2: d1d2[0].d2, d3: '', d4: undefined };
  }

  // 3. d1 exact, d2 char-overlap fuzzy (min 50%)
  const d1only = NAVER_CATEGORIES_FULL.filter(c => c.d1 === d1);
  if (d1only.length > 0 && d2) {
    let best: typeof d1only[0] | null = null;
    let bestScore = 0;
    for (const c of d1only) {
      if (!c.d2) continue;
      const overlap = [...c.d2].filter(ch => d2.includes(ch)).length;
      const score = overlap / Math.max(c.d2.length, d2.length);
      if (score > bestScore && score >= 0.5) { bestScore = score; best = c; }
    }
    if (best) return { d1: best.d1, d2: best.d2, d3: best.d3, d4: best.d4 };
  }

  return null;
}
