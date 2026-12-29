// src/app/api/category/suggest/route.ts
// Category suggestion, UCE-1 order (2026-08-27): cache -> deterministic
// matcher (full 5,021-entry master, zero cost) -> Groq AI (only if
// deterministic found nothing) -> Naver page-1 distribution cross-check.
// AI provider: Groq openai/gpt-oss-120b (model updated 2026-08-27, see groq.ts)

import { NextRequest, NextResponse } from 'next/server';
import { NAVER_CATEGORIES_FULL } from '@/lib/naver/naver-categories-full';
import { getCachedMapping, saveMapping, nameHashKey } from '@/lib/dome-category-cache';
import { validatePageCategory } from '@/lib/naver/category-page-validator';
import { computeCategoryScore, type CategoryScore } from '@/lib/naver/category-score';
import { getCachedTrend, buildD1Key, type CategoryTrendEntry } from '@/lib/naver/category-trend-cache';
import { matchDeterministicCategories } from '@/lib/naver/category-deterministic-matcher';
import { isDeterministicLowConfidence, suggestWithCrossCheck, validateSuggestion } from '@/lib/naver/category-ai-suggest';
import { prisma } from '@/lib/prisma';
import { sameTriple, type CategoryTriple } from '@/lib/naver/category-mapping-trust';

// UCE-10 (2026-09-04, 결함A): isDeterministicLowConfidence/suggestWithGroq/
// validateSuggestion은 lib/naver/category-ai-suggest.ts로 이전됐다 —
// sourcing-recommender.ts도 이제 이 함수들만 거쳐 동일한 검증경로를 쓴다
// (#295 단일권위, docs/design/UCE10_TIE_BREAK_AND_SOURCING_PARITY_2026-09-04.md §A).

const CATEGORY_CONFIRM_NEEDED_TAG = 'category_confirm_needed';

// UCE-4 (2026-08-27): mark/clear the cross-product "카테고리 확인 필요" queue
// flag (surfaced by UploadReadinessWidget via internalTags — an existing,
// otherwise-unused JSON column, no schema migration needed). Best-effort:
// never throws, never blocks the response.
async function updateCategoryConfirmFlag(productId: string, needsConfirm: boolean): Promise<void> {
  try {
    const product = await prisma.product.findUnique({ where: { id: productId }, select: { internalTags: true } });
    if (!product) return;
    const current = Array.isArray(product.internalTags) ? (product.internalTags as string[]) : [];
    const has = current.includes(CATEGORY_CONFIRM_NEEDED_TAG);
    if (needsConfirm === has) return; // already correct, skip write
    const next = needsConfirm
      ? [...current, CATEGORY_CONFIRM_NEEDED_TAG]
      : current.filter((t) => t !== CATEGORY_CONFIRM_NEEDED_TAG);
    await prisma.product.update({ where: { id: productId }, data: { internalTags: next } });
  } catch (e) {
    console.warn('[category/suggest] category-confirm-flag update failed:', String(e).slice(0, 120));
  }
}

type ScoredSuggestion = { d1: string; d2: string; d3: string; d4?: string; score: CategoryScore };

// #249: fuse SEO(trend) × ROI(margin) into each candidate and rank by the
// composite totalScore desc, so the seller sees the "검색 유리 + 마진 좋은"
// category first. Trend lookups are D1-level; we memoize per-d1 to avoid
// redundant cache hits when several candidates share a top category. Pure
// scoring lives in category-score.ts — this only resolves the (async) trend
// and orders the list.
async function rankByScore(
  suggestions: Array<{ d1: string; d2: string; d3: string; d4?: string }>,
  supplierPrice?: number | null,
): Promise<ScoredSuggestion[]> {
  const trendByD1 = new Map<string, CategoryTrendEntry | null>();
  const scored: ScoredSuggestion[] = [];
  for (const s of suggestions) {
    const key = buildD1Key(s.d1);
    if (!trendByD1.has(key)) {
      trendByD1.set(key, await getCachedTrend(key).catch(() => null));
    }
    const score = computeCategoryScore({
      d1: s.d1,
      d2: s.d2,
      d3: s.d3,
      supplierPrice,
      trend: trendByD1.get(key) ?? null,
    });
    scored.push({ ...s, score });
  }
  // UCE-7 fix (2026-08-27 프로덕션 실측): sorting ALL candidates by SEO×ROI
  // could promote a HIGHER-SCORING BUT WRONG category over the correctness
  // pipeline's actual top pick — e.g. "요가 매트" deterministically matches
  // 스포츠/레저>요가/필라테스>요가매트 first, but 생활/건강>반려동물>리빙용품>매트
  // had a hotter trend score and was jumping to position 0, silently
  // corrupting the primary answer for any never-before-cached product name.
  // The correctness-ranked top (index 0, from the deterministic/AI/
  // pageValidation pipeline) is pinned; only the alternatives (index 1+) are
  // reordered by business opportunity, preserving #249's original intent.
  if (scored.length > 1) {
    const [top, ...rest] = scored;
    rest.sort((a, b) => b.score.totalScore - a.score.totalScore);
    return [top, ...rest];
  }
  return scored;
}

// ── AI: Groq with compact prompt (no full category list) ──────────────────────
// suggestWithGroq/validateSuggestion now live in lib/naver/category-ai-suggest.ts
// (UCE-10 결함A — shared with sourcing-recommender.ts).

export const dynamic = 'force-dynamic';

// ── G2 d3-mismatch self-validation ────────────────────────────────────────────
// Strict tree resolution mirroring the client getCategoryId (NO fuzzy matching).
// Returns the category code for a real triple, or '' when the triple does not
// exist in NAVER_CATEGORIES_FULL.
function resolveCategoryId(d1: string, d2: string, d3: string, d4?: string): string {
  if (d4) {
    const exact = NAVER_CATEGORIES_FULL.find(
      (c) => c.d1 === d1 && c.d2 === d2 && c.d3 === d3 && c.d4 === d4,
    );
    if (exact) return exact.code;
  }
  const loose = NAVER_CATEGORIES_FULL.find(
    (c) => c.d1 === d1 && c.d2 === d2 && c.d3 === d3,
  );
  return loose?.code ?? '';
}

// True when d1+d2 exists in the tree (2-depth validity).
function isValidD1D2(d1: string, d2: string): boolean {
  return NAVER_CATEGORIES_FULL.some((c) => c.d1 === d1 && c.d2 === d2);
}

// Self-validate every final suggestion against the local tree. The
// page-validation override path can glue a dominant d1/d2 onto a d3 that only
// exists under a DIFFERENT d1/d2 (ghost triple — e.g.
// 생활/건강>주방용품>그릇장/컵보드, where 그릇장/컵보드 only lives under
// 가구/인테리어>주방가구). Such ghosts make the client getCategoryId return
// null, leaving the category empty. Resolution per suggestion:
//   - valid full triple        -> keep as-is
//   - invalid d3, valid d1/d2  -> blank d3/d4 (trust d1/d2 for partial autofill)
//   - invalid d1/d2            -> drop the suggestion
// Conservative 1st pass: never auto-pick a replacement d3 (mis-classification
// risk); d3 auto-completion is a separate, owner-approved decision.
function selfValidateSuggestions(
  list: Array<{ d1: string; d2: string; d3: string; d4?: string }>,
): Array<{ d1: string; d2: string; d3: string; d4?: string }> {
  const out: Array<{ d1: string; d2: string; d3: string; d4?: string }> = [];
  const seen = new Set<string>();
  for (const s of list) {
    let next: { d1: string; d2: string; d3: string; d4?: string } | null = null;
    if (resolveCategoryId(s.d1, s.d2, s.d3, s.d4)) {
      next = s;
    } else if (isValidD1D2(s.d1, s.d2)) {
      next = { d1: s.d1, d2: s.d2, d3: '', d4: undefined };
    }
    if (!next) continue;
    const key = `${next.d1}|${next.d2}|${next.d3}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(next);
  }
  return out;
}

// ── Handler ───────────────────────────────────────────────────────────────────
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const productName: string = body?.productName ?? '';
    const domeCategoryCode: string | undefined = body?.domeCategoryCode;
    // UCE-4: when the caller knows which saved product this suggest call is
    // for, we can mark/clear the "카테고리 확인 필요" queue flag on it.
    // Optional — a brand-new unsaved draft has no id yet, and that's fine.
    const productId: string | undefined = typeof body?.productId === 'string' ? body.productId : undefined;
    // #249: optional wholesale price makes the ROI score product-specific.
    const supplierPrice: number | undefined =
      typeof body?.supplierPrice === 'number' && body.supplierPrice > 0
        ? body.supplierPrice
        : undefined;
    if (!productName?.trim()) {
      return NextResponse.json({ success: false, error: '상품명을 입력해주세요' }, { status: 400 });
    }

    const name = productName.trim();

    // Sprint 6-E: cache-first lookup. Try dome code (most reliable) then name hash.
    if (domeCategoryCode) {
      const hit = await getCachedMapping('dome_code', domeCategoryCode);
      if (hit) {
        // G2 Fix B: sanitize cached triple before returning. A previously
        // poisoned ghost triple gets its bad d3 blanked (d1/d2 kept) instead of
        // re-serving the invalid combination. If even d1/d2 is invalid the
        // entry is unusable -> fall through to recompute.
        const sanitized = selfValidateSuggestions([
          { d1: hit.d1, d2: hit.d2, d3: hit.d3, d4: hit.d4 ?? undefined },
        ]);
        if (sanitized[0]?.d3) {
          return NextResponse.json({
            success: true,
            suggestions: await rankByScore(sanitized, supplierPrice),
            candidates: [],
            needsConfirmation: false,
            usedAI: false,
            cacheHit: 'dome_code',
          });
        }
      }
    }
    const nameKey = nameHashKey(name);
    if (nameKey) {
      const hit = await getCachedMapping('name_hash', nameKey);
      if (hit) {
        const sanitized = selfValidateSuggestions([
          { d1: hit.d1, d2: hit.d2, d3: hit.d3, d4: hit.d4 ?? undefined },
        ]);
        if (sanitized[0]?.d3) {
          return NextResponse.json({
            success: true,
            suggestions: await rankByScore(sanitized, supplierPrice),
            candidates: [],
            needsConfirmation: false,
            usedAI: false,
            cacheHit: 'name_hash',
          });
        }
      }
    }

    // UCE-1 (2026-08-27): deterministic matcher against the FULL master runs
    // FIRST — zero cost, zero latency vs. an AI round-trip, and covers every
    // catalog category plus any out-of-catalog item whose name shares real
    // vocabulary with a Naver leaf name (see category-deterministic-matcher.ts
    // for why this covers far more than the old 57-rule FALLBACK_RULES did).
    // AI is demoted to a second attempt, only invoked when deterministic
    // matching finds nothing at all.
    let rawSuggestions: Array<{ d1: string; d2: string; d3: string; d4?: string }> = [];
    let usedAI = false;
    // CAT-C: the only automatic answer worth remembering — both engines, same
    // d1·d2·d3.
    let agreed: CategoryTriple | null = null;
    // UCE-11 (결함E, 2026-09-05): true when the deterministic guess was
    // low-confidence AND the Groq cross-check came back empty-handed (or
    // errored) — meaning `rawSuggestions` still holds nothing but the
    // ORIGINAL weak guess, unconfirmed by anything. Production실측: "얼음/
    // 서빙/정리트레이" hit exactly this branch after 결함C's fix started
    // correctly triggering the AI call — Groq returned `[]` for all three —
    // and the weak deterministic guess (전기밥솥) was then cached at
    // confidence 85 and never flagged for the 개입큐, because downstream
    // logic only ever asked "is suggestions.length===0?", not "was the only
    // suggestion actually confirmed by anything?" (docs/design/
    // UCE11_TOKENIZER_LONGNAME_CANDIDATES_2026-09-04.md §결함E). Threaded
    // through to the cache-write and confirm-flag decisions below; cleared
    // if page-1 distribution validation (a genuinely independent signal)
    // later corroborates the top pick.
    let lowConfidenceFallback = false;

    const deterministic = matchDeterministicCategories(name);
    if (deterministic.length > 0) {
      rawSuggestions = deterministic.map((m) => ({ d1: m.d1, d2: m.d2, d3: m.d3, d4: m.d4 }));

      // UCE-7: deterministic found something, but it's a weak or internally
      // conflicted guess — call Groq as a corrective check. Cost-gated: this
      // branch is skipped entirely for a confident deterministic hit.
      if (isDeterministicLowConfidence(deterministic)) {
        try {
          // GEMINI_CATEGORY_CROSSCHECK_2026-09-10 — ask both free engines
          // for this ambiguous case. agreement:true (both models' top d1
          // independently match) is a genuine confirmation signal even
          // though the deterministic matcher itself was weak.
          const cross = await suggestWithCrossCheck(name);
          agreed = cross.agreedTop
            ? validateSuggestion(cross.agreedTop.d1, cross.agreedTop.d2, cross.agreedTop.d3)
            : null;
          const aiValidated = cross.suggestions
            .map((s) => validateSuggestion(s.d1, s.d2, s.d3))
            .filter((s): s is NonNullable<typeof s> => !!s);
          if (aiValidated.length > 0) {
            usedAI = true;
            // ACCESSORY_MISROUTE_FIX_2026-09-17 (원본메모 "전 상품 관점"
            // 재점검 지시로 발견 — "액세서리"류 상품명 전반의 오분류).
            // 근본원인 확정(Vercel 런타임 로그 실측): "여성 헤어 액세서리
            // 핀셋"에서 결정론적 매처는 이미 정확한 1순위(출산/육아>
            // 유아동잡화>헤어액세서리, 24점)를 갖고 있었는데, 이 분기가
            // AI 검증 결과가 하나라도 있으면 rawSuggestions를 통째로
            // 덮어써 그 좋은 후보를 완전히 버리고 있었다. 게다가 이번
            // 실측에서는 그 AI 답변 자체도 틀렸다(Groq가 d1="패션의류"로
            // 오답, 정답은 "패션잡화") — suggestWithCrossCheck가 groq
            // 우선으로 하나만 반환하는 구조라 agreement=false여도 그
            // 틀린 답 하나가 그대로 채택됐다.
            // 근본수정: AI 검증 결과를 기존 결정론적 후보 "위에 추가"
            // 하되 원래 후보를 버리지 않는다(병합) — 이후 dedup+rankByScore
            // (아래)가 최종 순위를 다시 매기므로, 결정론적 매처의 더 나은
            // 후보가 실제로 더 높은 점수면 자연스럽게 상위에 남는다.
            rawSuggestions = [...aiValidated, ...rawSuggestions];
            // Even with a usable AI answer, only clear the "needs human
            // confirmation" flag when the two engines actually agreed on the
            // answer we lead with — a single engine's guess stays flagged.
            lowConfidenceFallback = !sameTriple(agreed, aiValidated[0]);
          } else {
            // AI returned nothing usable -> keep the deterministic guess
            // (still better than nothing to SHOW the user) but remember it
            // was never actually confirmed by anything (결함E).
            lowConfidenceFallback = true;
          }
        } catch (aiError) {
          lowConfidenceFallback = true;
          console.warn('[category/suggest] AI correction failed (deterministic low-confidence):', String(aiError).slice(0, 300));
        }
      }
    } else {
      // UCE-1/UCE-7 (빈손 폴백): deterministic found NOTHING lexically — AI is
      // the only remaining signal, always call it here (not cost-gated; there
      // is no deterministic guess to fall back to if AI also fails).
      try {
        // GEMINI_CATEGORY_CROSSCHECK_2026-09-10 — same dual-engine check for
        // the "deterministic found nothing at all" branch.
        const cross = await suggestWithCrossCheck(name);
        usedAI = true;
        agreed = cross.agreedTop
          ? validateSuggestion(cross.agreedTop.d1, cross.agreedTop.d2, cross.agreedTop.d3)
          : null;
        for (const s of cross.suggestions) {
          const validated = validateSuggestion(s.d1, s.d2, s.d3);
          if (validated) rawSuggestions.push(validated);
        }
        if (rawSuggestions.length > 0) {
          lowConfidenceFallback = !sameTriple(agreed, rawSuggestions[0]);
        }
      } catch (aiError) {
        console.warn('[category/suggest] AI failed (deterministic also found nothing):', String(aiError).slice(0, 300));
      }
    }

    // Deduplicate
    const seen = new Set<string>();
    let suggestions = rawSuggestions.filter(s => {
      const key = `${s.d1}|${s.d2}|${s.d3}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    // Sprint 7 P1-A: validate top suggestion against Naver Shopping page-1 distribution.
    // If page-1 has a dominant d1/d2 (>=60% share) AND our top suggestion's d1/d2
    // disagrees, prepend the page-validated suggestion (override). We do NOT erase
    // the AI suggestion — append it so user sees both.
    let pageValidation: Awaited<ReturnType<typeof validatePageCategory>> | null = null;
    let pageValidationApplied: 'override' | 'agreed' | 'synthesized' | 'no_signal' | 'error' = 'no_signal';
    try {
      pageValidation = await validatePageCategory(name);
      if (pageValidation.error) {
        pageValidationApplied = 'error';
      } else if (pageValidation.dominant) {
        const dom = pageValidation.dominant;
        // Case A: AI/fallback produced suggestions — agree or override
        if (suggestions.length > 0) {
          const topMatchesDom =
            suggestions[0].d1 === dom.d1 && suggestions[0].d2 === dom.d2;
          if (topMatchesDom) {
            pageValidationApplied = 'agreed';
          } else {
            const matchingD3 = suggestions.find((s) => s.d1 === dom.d1 && s.d2 === dom.d2);
            const overrideD3 = matchingD3?.d3 ?? suggestions[0].d3;
            const overrideD4 = matchingD3?.d4 ?? suggestions[0].d4;
            const overrideSuggestion = {
              d1: dom.d1, d2: dom.d2, d3: overrideD3, d4: overrideD4,
            };
            suggestions = [overrideSuggestion, ...suggestions.filter((s) =>
              !(s.d1 === overrideSuggestion.d1 && s.d2 === overrideSuggestion.d2 && s.d3 === overrideSuggestion.d3),
            )].slice(0, 3);
            pageValidationApplied = 'override';
          }
        }
        // Case B: AI/fallback both failed — synthesize from page validation alone
        else {
          // Resolve d3 by picking the most-popular d3 in the same d1+d2 from NAVER_CATEGORIES_FULL
          const d1d2Matches = NAVER_CATEGORIES_FULL.filter(
            (c) => c.d1 === dom.d1 && c.d2 === dom.d2,
          );
          const d3Pick = d1d2Matches[0]; // first match is usually canonical
          if (d3Pick) {
            suggestions = [{
              d1: dom.d1, d2: dom.d2,
              d3: d3Pick.d3,
              d4: d3Pick.d4,
            }];
            pageValidationApplied = 'synthesized';
          }
        }
      }
    } catch (e) {
      pageValidationApplied = 'error';
      console.warn('[category/suggest] page validation failed:', String(e).slice(0, 120));
    }

    // UCE-11 (결함E): page-1 distribution is an INDEPENDENT signal from the
    // deterministic matcher — when it corroborates the top pick ('agreed')
    // or supplies a different, real-data-backed one ('override'), the
    // original unconfirmed weak guess is no longer unconfirmed.
    if (lowConfidenceFallback && (pageValidationApplied === 'agreed' || pageValidationApplied === 'override')) {
      lowConfidenceFallback = false;
    }

    // G2 Fix A: self-validate the final suggestions against the local tree
    // (the page-validation override above may have produced a ghost triple).
    suggestions = selfValidateSuggestions(suggestions);

    // Sprint 6-E: write top suggestion to cache (best-effort, don't block response).
    // G2 Fix B: only persist a FULLY valid triple. A blanked-d3 (d1/d2-only)
    // result is intentionally NOT cached so a future improved run can still
    // resolve the correct d3 instead of locking in the partial mapping.
    //
    // UCE-11 (결함E): also skip caching when `lowConfidenceFallback` is
    // still set here — the top suggestion is the ORIGINAL low-confidence
    // deterministic guess, never confirmed by AI or page-1 distribution.
    // Lowering its stored `confidence` number alone would NOT be enough:
    // getCachedMapping() returns a cache row unconditionally on a hit,
    // ignoring the confidence column entirely, so a lower number still gets
    // served as the answer on the very next lookup — the exact entrenchment
    // 결함E was filed over (production실측: "얼음/서빙/정리트레이" rows
    // stuck at naver_d3=전기밥솥, confidence 85, across v2/v3/v4). Skipping
    // the write outright means the next call re-runs the full
    // matcher->AI->page-validation pipeline instead of short-circuiting on
    // a never-confirmed guess.
    const top = suggestions[0];
    const topIsFullyValid = !!(top && top.d3 && resolveCategoryId(top.d1, top.d2, top.d3, top.d4));
    // CAT-C: a matcher guess, or a single engine's answer, is never saved.
    const cacheable = topIsFullyValid && sameTriple(agreed, top);
    if (top && cacheable && nameKey) {
      saveMapping({
        kind: 'name_hash',
        key: nameKey,
        d1: top.d1,
        d2: top.d2,
        d3: top.d3,
        d4: top.d4 ?? null,
        confidence: 75,
        source: 'ai',
      }).catch((e) => console.warn('[category/suggest] cache write failed:', String(e).slice(0, 120)));
    }
    if (top && cacheable && domeCategoryCode) {
      saveMapping({
        kind: 'dome_code',
        key: domeCategoryCode,
        d1: top.d1,
        d2: top.d2,
        d3: top.d3,
        d4: top.d4 ?? null,
        confidence: 80,
        source: 'ai',
      }).catch((e) => console.warn('[category/suggest] cache write failed:', String(e).slice(0, 120)));
    }

    // #249: cache write above intentionally uses the mapping-order top (the
    // page-validated canonical category). The RESPONSE is ranked by SEO×ROI so
    // the seller sees the most search-favourable + profitable candidate first —
    // these are two different concerns (correct mapping vs. best opportunity).
    const rankedSuggestions = await rankByScore(suggestions, supplierPrice);

    // UCE-4: honest, self-healing — flag when every layer failed, clear it
    // the moment a later call (e.g. after the master regenerates) succeeds.
    // UCE-11 (결함E): a low-confidence fallback that AI/page-validation
    // never confirmed is JUST AS dishonest as a total blank — the seller
    // sees a category rendered as if it were settled, when really nothing
    // backs it. `suggestions.length === 0` alone only caught the total-blank
    // case; route it to the same "카테고리 확인 필요" queue.
    // A top pick without a real d3 is not a category the form can hold.
    const needsConfirmation = !topIsFullyValid || lowConfidenceFallback;
    if (productId) {
      await updateCategoryConfirmFlag(productId, needsConfirmation);
    }

    return NextResponse.json({
      success: true,
      // Low or split: nothing to auto-select, only candidates to choose from.
      suggestions: needsConfirmation ? [] : rankedSuggestions,
      candidates: needsConfirmation ? rankedSuggestions : [],
      usedAI,
      // UCE-11 (결함E, #310 정직표시): even for an unsaved draft (no
      // productId yet, so the internalTags queue flag above can't persist),
      // the caller should be told these are unconfirmed candidates.
      needsConfirmation,
      pageValidation: pageValidation
        ? {
            applied: pageValidationApplied,
            dominantD1: pageValidation.dominant?.d1 ?? null,
            dominantD2: pageValidation.dominant?.d2 ?? null,
            dominantShare: pageValidation.dominant?.share ?? null,
            totalItems: pageValidation.totalItems,
            error: pageValidation.error ?? null,
          }
        : null,
    });
  } catch (e: unknown) {
    console.error('[category/suggest] error:', e);
    return NextResponse.json({ success: false, error: String(e) }, { status: 500 });
  }
}
