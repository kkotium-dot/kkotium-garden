// CAT-B (2026-12-28): rules that keep a same-worded leaf of another domain from
// winning. Rule tables only, no per-product branches. Pure.

/** A category area that is a candidate only when the name says so (`needs`),
 *  or never when the name clearly names another kind of goods (`blockedBy`). */
interface DomainRule {
  d1: string;
  d2?: string;
  d3?: string;
  needs?: RegExp;
  blockedBy?: RegExp;
}

const KIDS = /유아|아동|아기|베이비|키즈|신생아|어린이|토들러|주니어|여아|남아|(?<![가-힣])아이(?![가-힣])/;
const WOMEN = /여성|여자|우먼/;
const MEN = /남성|남자|공용|커플|남녀/;

const DOMAIN_RULES: readonly DomainRule[] = [
  { d1: '생활/건강', d2: '반려동물', needs: /강아지|고양이|애견|애묘|애완|반려|(?<!카)펫|개껌|도그|캣|햄스터|댕댕|냥이|멍멍|노즈워크|배변패드/ },
  { d1: '여가/생활편의', d3: 'e쿠폰', needs: /쿠폰|기프티콘|교환권|이용권|상품권/ },
  { d1: '여가/생활편의', d2: '생활편의', needs: /쿠폰|기프티콘|교환권|이용권|상품권|서비스/ },
  { d1: '디지털/가전', d2: '자동차기기', needs: /차량|자동차|카오디오|블랙박스|내비|네비|하이패스/ },
  { d1: '디지털/가전', d2: '주방가전', blockedBy: /얼음틀|얼음\s*트레이|얼음그릇|아이스\s*트레이|몰드/ },
  { d1: '생활/건강', d2: '수집품', d3: '코스튬플레이', needs: /코스튬|코스프레|분장|할로윈/ },
  { d1: '생활/건강', d2: '공구', d3: '접착용품', needs: /접착|본드|실란트|코킹|실리콘건|테이프|양면/ },
  { d1: '도서', needs: /도서|서적|책(?!상|장|꽂이|갈피)|만화|소설|교재|북(?!유럽)/ },
  { d1: '식품', blockedBy: /소주\s*잔|술\s*잔|(?<![가-힣])잔(?![가-힣])|얼음틀|접시|그릇|장난감|완구|치발기|모래놀이|소꿉|수납|파우치|머리끈|헤어|네일|립|브러쉬|소화기|머그|컵(?!라면)/ },
  { d1: '스포츠/레저', d2: '골프', needs: /골프|필드|라운딩/ },
  { d1: '스포츠/레저', d2: '자전거', needs: /자전거|라이딩|사이클|바이크/ },
  { d1: '스포츠/레저', d2: '낚시', needs: /낚시/ },
  { d1: '스포츠/레저', d2: '등산', needs: /등산|트레킹|아웃도어/ },
  { d1: '스포츠/레저', d2: '수영', needs: /수영|비치|물놀이|스윔/ },
  { d1: '스포츠/레저', d2: '스키/보드', needs: /스키|스노우\s*보드|보드복/ },
  { d1: '스포츠/레저', d2: '배드민턴', needs: /배드민턴|셔틀콕/ },
  { d1: '스포츠/레저', d2: '테니스', needs: /테니스/ },
  { d1: '출산/육아', d2: '유아동잡화', d3: '모자', needs: KIDS },
  { d1: '출산/육아', d2: '유아동잡화', d3: '우산', needs: KIDS },
  { d1: '출산/육아', d2: '유아동잡화', d3: '신발', needs: KIDS },
  { d1: '스포츠/레저', d2: '오토바이/스쿠터', needs: /오토바이|스쿠터|바이크|라이더/ },
  { d1: '가구/인테리어', d2: '수납가구', blockedBy: /차량|자동차|트렁크/ },
  { d1: '출산/육아', d2: '유아동의류', d3: '트레이닝복', needs: KIDS },
  { d1: '출산/육아', d2: '임부복', needs: /임부|임산부|임신|수유/ },
];

export function isOutOfDomain(c: { d1: string; d2: string; d3: string }, name: string): boolean {
  // A name that says women only is not men's clothing, and the other way round.
  if (c.d2.startsWith('남성') && WOMEN.test(name) && !MEN.test(name)) return true;
  if (c.d2.startsWith('여성') && /남성|남자/.test(name) && !WOMEN.test(name)) return true;
  return DOMAIN_RULES.some((r) =>
    r.d1 === c.d1 && (!r.d2 || r.d2 === c.d2) && (!r.d3 || r.d3 === c.d3) &&
    ((r.needs ? !r.needs.test(name) : false) || (r.blockedBy ? r.blockedBy.test(name) : false)));
}

/** Everyday wording -> the wording the Naver tree uses. Added to the haystack. */
const CATEGORY_SYNONYMS: ReadonlyArray<readonly [RegExp, string]> = [
  [/얼음틀|얼음\s*트레이|아이스\s*트레이|얼음그릇/, '아이스트레이'],
  [/도어\s*스토퍼|손\s*끼임|문\s*쾅/, '문닫힘방지'],
  [/유모차\s*(수납|정리)/, '유모차정리망 정리함'],
  [/트렁크\s*정리/, '트렁크정리함'],
  [/트레이닝\s*(바지|팬츠)/, '트레이닝복'],
];

export function categorySynonyms(name: string): string[] {
  return CATEGORY_SYNONYMS.filter(([re]) => re.test(name)).map(([, term]) => term);
}

/** Words that only happen to contain a category name ("스토퍼" is not "토퍼"). */
const FALSE_CONTAINERS: Readonly<Record<string, readonly string[]>> = {
  '토퍼': ['스토퍼'],
  '렌치': ['프렌치'],
  '스프': ['스프레이'],
  '내복': ['실내복'],
};

export function maskFalseContainers(term: string, haystack: string): string {
  return (FALSE_CONTAINERS[term] ?? []).reduce((h, word) => h.split(word).join(' '), haystack);
}

// Trailing words that describe an option or a property, not the item itself.
const NON_HEAD_WORDS = new Set([
  '블루', '핑크', '화이트', '블랙', '그레이', '베이지', '브라운', '네이비', '레드', '옐로우', '그린', '퍼플', '오렌지', '실버', '골드',
  '캐주얼', '슬림핏', '오버핏', '루즈핏', '심플', '빈티지', '모던', '오토매틱', '만들기', 'set',
]);

export function isNonHeadWord(noun: string): boolean {
  return (
    NON_HEAD_WORDS.has(noun.toLowerCase()) ||
    /^\d/.test(noun) ||                  // 4colors, 2size, 64구
    /(차단|방지|방수)$/.test(noun) ||    // uv차단
    (noun.length >= 3 && noun.endsWith('용')) // 차량용, 휴대용
  );
}

/** "파우치포함" / "파우치 포함" names an extra, not the item. */
export function dropIncludedExtras(name: string): string {
  return name.replace(/[^\s\[\]()/]+\s?포함/g, ' ').replace(/\s+/g, ' ').trim();
}
