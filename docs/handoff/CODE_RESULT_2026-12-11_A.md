# CODE RESULT — 2026-12-11 · A 다축 옵션 저장 (#74)

- 커밋: `da6e07f` (브랜치 `claude/kkotteueum-code-handoff-fa5062`, M 위, main f4d45d1 기준, push 안 함)

## 원인
- 씨앗심기 `buildOptionsPayload`가 옵션명이 1개일 때만 payload를 만들었고(2개 이상이면 null), 서버 `mapCrawlOptions`도 축을 1개만 받았음. 그래서 조합형 '색상 × 사이즈'는 저장 요청에 옵션이 아예 실리지 않았음.
- 다시 열기(로더), 엑셀, 네이버 등록(buildOptionInfo)은 이미 `option_rows[].values[]`(축별 값)를 읽을 수 있었음 → 저장 경로만 넓히면 됐음.

## 바뀐 것
- **crawl-option-mapper.ts**:
  - 행마다 `values`(축별 값)를 받음. `mapCrawlOptions(raw, axisName | axisName[], type)`.
  - 2축 조합형이면 `option_names = [색상, 사이즈]`, `option_rows[].values = [빨강, S]`, Product.options에 `optionName2/optionValue2`를 저장함.
  - 1축 결과는 이전과 같음.
  - `MAX_COMBINATION_AXES = 2` — 네이버 등록 빌더가 `optionName1/2`까지만 만들기 때문.
- **씨앗심기** (`products/new/page.tsx`, 옵션 빌더 부분):
  - 2축 조합형은 `optionNames`와 행별 `values`를 보냄.
  - 값 튜플은 축 입력값의 교차곱으로 다시 만듦. '/'가 옵션값에 들어갈 수 있어서(예: `1/2컵`) 'a/b' 표시 문자열을 자르지 않음.
  - 조합 표도 같은 규칙으로 고침. 기존에는 `1/2컵`이 '1 | 2컵'으로 잘려 사이즈 칸이 틀어져 보였음.
  - 옵션명을 3개 이상 넣으면 '조합형 옵션은 옵션명 2개까지 저장·등록돼요' 경고가 나옴.
- **/api/products POST·PUT** (write set 밖, 필수 2줄): `optionNames`(2개 이상)를 매퍼에 넘김. 없으면 기존처럼 `optionName` 문자열을 씀.

## 검증
- `npx tsc --noEmit` → 0.
- 순수 확인: 2축 payload → 매퍼 → `buildOptionInfo`. `optionCombinationGroupNames`가 색상/사이즈로, 조합 3개(품절 행은 usable=false, `1/2컵` 유지)로 나옴. 1축 결과는 이전과 같음.
- 브라우저(로컬 dev): 씨앗심기에서 조합형 색상(빨강, 1/2컵) × 사이즈(S, M) → 표에 4행이 정확히 표시됨.
  - [현재 상태 저장]과 자동저장의 요청 본문을 **브라우저에서 가로채 서버로 보내지 않고** 확인함: `optionNames ["색상","사이즈"]`, 행 4개 모두 `values`가 맞음.
  - DB에 테스트 상품 0개(남긴 데이터 없음).

## 남은 것 / 참고
- 3축 조합형: 저장하지 않음(경고만 보여 줌). 네이버 API는 조합 축 3~4개를 받으므로, product-builder의 `buildOptionInfo`(축 3 이상)와 엑셀 경로를 넓히면 3축도 가능함. 별도 작업으로 제안함.
- 단독형 여러 그룹: 이번 범위 밖(명세는 조합형). 기존처럼 1그룹만 저장됨.
- 실제 저장 → 다시 열기 → 네이버 미리보기 왕복은 Desktop 확인 요청(테스트 상품을 만들어야 해서 하지 않음).

## Desktop 확인 요청
- 배포 후 씨앗심기에서 조합형 옵션명 2개(예: 색상 빨강,파랑 × 사이즈 S,M) → 저장 → 다시 열었을 때 4행 그대로인지.
- '네이버에 바로 올리기' 미리보기의 optionCombinations 2축이 맞는지 확인(GO는 대표님 판단).
