# 설계 4번 — 낮거나 갈리면 자동 선택 안 함 + 확정 카테고리 저장 (2026-12-29, Code B)

기준 main e32ad9b. `CATEGORY_BCE_DESIGN_2026-12-28.md` 3절과 4절의 `manual` 저장. 네이버·DB 쓰기 0.

## 바꾼 것
- 두 AI의 "일치"는 대·중·소분류가 모두 같을 때만이다(전에는 대분류만).
- `/api/category/suggest`: 낮거나 갈리면 `suggestions: []`, `candidates`, `needsConfirmation: true`.
- 씨앗심기·크롤링 화면은 그때 아무것도 고르지 않고 후보만 보여 준다. SEO 분석은 카테고리를 비워 둔다.
- 운영자가 직접 고른 카테고리를 저장하면 `category_mappings`에 `manual`(상품명, 도매꾹 분류 코드가 있으면 그것도)로 남기고 "카테고리 확인 필요" 표시를 지운다. 자동으로 채워진 값과 불러온 값은 남기지 않는다.
- `scripts/verify-category-regression.sh`는 후보도 읽는다.

## 확인
- `npx tsx src/lib/naver/category-confirm-gate.test.ts` 통과, 기존 category·cost 시험 통과, tsc 0.
- **화면은 브라우저로 확인하지 않았다.** 로컬에서 씨앗심기를 열면 자동 저장이 운영 DB에 쓴다.

## 알아둘 것
- `dome_code`의 `manual` 행은 같은 도매꾹 분류의 다른 상품에도 적용된다(설계 5절).
- `CATEGORY_MATCH_LOGIC_VERSION`을 올리면 `manual` 행도 읽히지 않게 된다(기존 키 방식).
- 기존 `ai` 33건은 대분류만 일치한 답일 수 있고, 계속 확정된 답으로 쓰인다.
