// src/lib/strategy/identity-dictionary.ts
//
// Sprint 7-M2 5-B — Identity extractor dictionaries.
//
// Three Korean-token vocabularies used by morpheme-tokenizer.ts:
//   1. COMPOUND_NOUNS — multi-syllable nouns that naive whitespace tokenizers
//      would over-split (e.g. "달항아리" → ["달", "항아리"]). Matched FIRST so
//      the protected span survives into the noun list intact.
//   2. GENERIC_MODIFIERS — common Korean wholesale-listing puffery. Never
//      identity, always demoted to modifier or dropped entirely.
//   3. USAGE_HINT_TOKENS — usage / season / target words that LIKELY are
//      modifiers but still pass through shopping-search verification (some
//      categories — e.g. baby gift sets — treat 선물 as part of the identity).
//
// All Korean string literals live ONLY in this file so morpheme-tokenizer.ts
// and identity-extractor.ts stay free of literals (workflow principle #29 e).
// Auto-grown lists (Phase 2) will append here too — keep additions sorted by
// frequency to make manual review cheaper.

// ---------------------------------------------------------------------------
// 1. Compound nouns — protected before any splitting.
// ---------------------------------------------------------------------------
//
// Seeded from 도매매 leaf categories the seller has already touched plus the
// PlayMCP-verified terms from the Sprint 7-M2 5-B research session.
// Ordering note: list LONGER compounds first (e.g. "잠옷세트" before "잠옷")
// so the greedy matcher in morpheme-tokenizer prefers the longer span.

export const COMPOUND_NOUNS: ReadonlyArray<string> = [
  // CAT-B: the particle stripper reads the final 이 of 트레이 as a particle.
  '트레이',
  // Living / interior (seller's primary domain)
  '달항아리', '도어벨', '풍경종', '문종',
  '인테리어소품', '장식인형', '장식소품',
  '향초세트', '디퓨저세트', '방향제',
  // Loungewear / apparel
  '잠옷세트', '잠옷', '홈웨어', '파자마',
  '실내복', '수면바지', '수면양말',
  // Kitchen
  '주방용품', '식기세트', '도자기그릇', '머그컵',
  // Gifting bundles
  '답례품', '집들이선물', '개업선물', '신혼선물',
  // Seasonal
  '명절선물', '추석선물', '설날선물',
  // Common nouns whose -이 / -자 / -함이 endings collide with Korean particles
  // (the rule-based stripper cannot distinguish noun-final 이 from the
  // subject-marker 이 without dictionary knowledge — protect these here).
  '집들이', '액막이', '돌잡이', '걸이', '받침이', '복주머니',
  // 결함2 골든셋 검증(2026-08-20, seed-keywords.ts)에서 드러남: "꽂이"로
  // 끝나는 흔한 상품명(우산꽂이·칫솔꽂이·펜꽂이)이 전부 여기 해당한다.
  '꽂이',
  // UCE-11(2026-09-04, extractNouns 실행 확정): 같은 -이 어미 충돌인데
  // "목걸이"는 위 '걸이' 부분매치로 우연히 보호받고 "넥타이"는 무방비였다
  // ("넥타이"→"넥타"로 스트리핑, docs/design/
  // UCE11_TOKENIZER_LONGNAME_CANDIDATES_2026-09-04.md §A). 카탈로그 밖
  // 20종 전수 dryRun으로 확인한 나머지 실제 표준어 -이 어미 상품 식별자만
  // 보수적으로 추가(#353 고신뢰만). "다듬이/부지깽이"(희귀·구식)·
  // "쓰레받이"(표준어 아님, 정식은 "쓰레받기")·"화분받이/냄비받이"(정식은
  // "화분받침/냄비받침" — 이미 -침으로 끝나 이 버그 영향 밖)는 표준어·빈도
  // 확신 부족으로 제외.
  '넥타이', '손잡이', '재떨이', '손톱깎이', '딸랑이', '지팡이',
];

// ---------------------------------------------------------------------------
// 2. Generic modifiers — never identity. Stripped during noun extraction or
// demoted to the modifier pool when they survive into the post-split list.
// ---------------------------------------------------------------------------

export const GENERIC_MODIFIERS: ReadonlyArray<string> = [
  '디자인', '고급', '정품', '신상', '인기', '추천', '최고', '프리미엄',
  '신형', '구형', '대용량', '소형', '대형', '미니', '맥시',
  '국내산', '수입', '직수입', '브랜드', '명품',
  // Visual / aesthetic puffery
  '예쁜', '귀여운', '심플', '모던', '클래식', '빈티지',
  // 결함2 수정(2026-08-20, seed-keywords.ts): extractNouns()가 이 단어들을
  // 명사로 통과시켜 소싱 씨앗 도출에서 headword로 오인되는 게 실 DB로 확인됐다
  // ("듀얼 무선 가습기..." → nouns[0]="듀얼"). identity-extractor의 명사 목록에도
  // 똑같이 새는 문제라 공유 사전에 추가한다(seed-keywords 전용 사본을 두지 않음).
  '듀얼', '라이트', '저소음', '실용적인', '무선', '휴대용', '다용도',
  '접이식', '양방향', '초경량', '스마트', '멀티', '올인원',
  // 결함2 미세 결함(2026-08-20, Desktop 리뷰): "기능"(월 1,890)이 검색량
  // 임계값을 넘어 씨앗으로 통과했으나 상품이 아니라 일반명사다. 같은 부류의
  // 일반명사(용도·타입·스타일)도 함께 차단 — '디자인'은 위에 이미 있음.
  '기능', '용도', '타입', '스타일',
];

// ---------------------------------------------------------------------------
// 3. Usage / season / target hints — likely modifiers, verified per-category.
// ---------------------------------------------------------------------------

export const USAGE_HINT_TOKENS: ReadonlyArray<string> = [
  // Life events
  '선물', '개업', '집들이', '이사', '결혼', '신혼', '입주', '답례',
  // Holidays
  '명절', '추석', '설날', '발렌타인', '화이트데이', '크리스마스', '어버이날',
  // Personal events
  '생일', '기념일', '돌잔치', '백일',
  // Target audience hints (NOT category-decisive but useful signal)
  '여성', '남성', '아동', '유아', '시니어',
];

// ---------------------------------------------------------------------------
// Particles / endings — stripped from token tails during normalization.
// ---------------------------------------------------------------------------
//
// Korean particles (조사) and conjugation tails (어미) that frequently glue
// onto bare nouns in product titles. Only the most common forms — false
// positives are cheap (extra cleanup) but missed forms are costly (token
// fails to match dictionary entries).

export const PARTICLE_SUFFIXES: ReadonlyArray<string> = [
  // Subject / object / topic markers
  '은', '는', '이', '가', '을', '를',
  // Locative / instrumental
  '에', '에서', '에게', '한테', '로', '으로',
  // Conjunctive
  '와', '과', '도', '만',
  // Possessive
  '의',
];

// ---------------------------------------------------------------------------
// Stop nouns — pass tokenization but are never useful as identity probes.
// ---------------------------------------------------------------------------

export const STOP_NOUNS: ReadonlyArray<string> = [
  '상품', '제품', '아이템', '용품', '판매', '구매', '주문',
  '무료배송', '당일배송', '빠른배송',
  // Common quantifiers that look like nouns
  '개', '세트', '종', '단품',
  // ACCESSORY_HEADNOUN_FIX_2026-09-17 (rev183): "액세서리" is a trailing
  // catch-all appositive in wholesale titles ("헤어핀 액세서리", "목걸이
  // 액세서리") — it describes the PRODUCT CATEGORY GENRE, not the specific
  // item, exactly like "세트"/"용품" above. 실측(Vercel 런타임 로그,
  // CATDBG4/5): "우아한 헤어핀 액세서리"에서 extractNouns의 tail-noun
  // heuristic picked "액세서리" as headNoun over the real identity noun
  // "헤어핀", and the master happens to contain TWO unrelated bare-"액세서리"
  // leaves (디지털/가전>계절가전>전기매트/장판>액세서리,
  // 생활/건강>반려동물>패션용품>액세서리) that both scored a confident 135
  // (EXACT_BRANCH-tier, HEAD_NOUN_BOOST applied) — lowConf=false, so the
  // AI cross-check safety net never even triggered. Root cause was the
  // headNoun selector, not the AI/validateExists layer fixed in 6115253.
  '액세서리',
];

// ---------------------------------------------------------------------------
// Convenience sets for O(1) lookup (built once at module load).
// ---------------------------------------------------------------------------

export const COMPOUND_NOUNS_SET: ReadonlySet<string> = new Set(COMPOUND_NOUNS);
export const GENERIC_MODIFIERS_SET: ReadonlySet<string> = new Set(GENERIC_MODIFIERS);
export const USAGE_HINT_TOKENS_SET: ReadonlySet<string> = new Set(USAGE_HINT_TOKENS);
export const STOP_NOUNS_SET: ReadonlySet<string> = new Set(STOP_NOUNS);
