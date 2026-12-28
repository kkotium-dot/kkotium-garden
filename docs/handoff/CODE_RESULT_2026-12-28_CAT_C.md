# CAT-C — 매처 단독 답은 저장·재사용하지 않는다 (2026-12-28, Code B)

기준 main ac18111. DB 쓰기 0.

## 바꾼 것
- `/api/category/suggest`는 두 AI의 1순위가 d1·d2·d3까지 같고, 그 답이 최종 1순위일 때만 `category_mappings`에 저장한다(source `ai`).
- 읽을 때 `ai`·`manual`이 아닌 행은 없는 것으로 본다. 기존 매처 단독 행은 지우지 않아도 바로 쓰이지 않는다.
- 선택 사항: `scripts/void-matcher-mappings.ts`가 그 행의 source를 `void_*`로 바꿔 표시한다. 삭제는 없다.

## dry run (2026-12-28)
- deterministic → void_deterministic 191건
- fallback → void_fallback 15건
- 그대로 두는 행: ai 33, manual 1
- `--apply`는 실행하지 않았다(대표 승인 필요).

## 영향
- 저장이 줄어 같은 상품명을 다시 추천할 때 계산을 다시 한다. AI는 매처가 약할 때만 부른다.
- 일일 알림의 시즌 태그는 저장된 행을 참고하므로, 믿을 행이 없는 상품은 태그가 붙지 않는다.
- 기존 `ai` 33건은 "d1만 일치" 기준이거나 한 엔진 답일 수 있다. 이번에 손대지 않았다.

## 남은 것
- 운영자가 씨앗 심기에서 카테고리를 저장할 때 `manual`로 남기는 쓰기는 넣지 않았다.
