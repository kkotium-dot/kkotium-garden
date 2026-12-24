# CODE_RESULT 2026-12-24 — MARKET-500 원인, 발행 준비도의 원가 미확인 처리

기준 main 5451a19. 코드 읽기·공개 문서 조회만 했다. 스토어 쓰기·디스코드 발송·DB 값 변경 없음, 네이버 API 호출 없음, 키 값 출력 없음.

## 1. MARKET-500

### 판정: 파라미터·키·권한 문제가 아니라 API 종료
- 호출: `src/lib/naver/shopping-search.ts:78` `GET https://openapi.naver.com/v1/search/shop.json` (파라미터 query·display·sort·start, `:71-76`). 잘못된 값 없음.
- 500이 되는 길: `:82-85`에서 404를 예외로 던짐 → `src/app/api/naver/market-analysis/route.ts:64` 호출 → `:93` 500.
- 네이버는 2026-07-31에 쇼핑·책·전문자료 검색 API를 종료했다.

| 근거 | 확인 방법 |
|---|---|
| developers.naver.com/notice/article/32564 (종료), 32530 (API HUB 이관 제외) | `docs/design/NAVER_SHOPPING_API_SUNSET_RESPONSE.md` 08-01 기록. 이번에는 원문을 열지 못함(자동 조회 거부) |
| NAVER API HUB 공식 문서 [개요](https://api.ncloud-docs.com/docs/naver-api-hub-overview) | 이번 조회: 검색 10종에 쇼핑·책·전문자료 없음. 종료 문구 자체는 없음 |
| 뉴스 보도(검색 결과) | 07-31 종료, 기존 키 호출 차단, 대체 없음 |
| 404 SE05 실측 | `docs/plan/MASTER_CHECKLIST.md:77` (09-22). 이번에 다시 호출하지 않음 |

`MASTER_CHECKLIST.md:77`의 "개발자센터에 검색 API 등록 필요" 추정은 틀린 기록이다.

### 덧붙여 확인한 결함
- `route.ts:85`는 `'not configured'`를 찾는데 실제 오류 문자열은 `NAVER_OPENAPI_NOT_CONFIGURED`(`shopping-search.ts:26`)라 503 분기가 실행되지 않는다.
- 화면 4곳이 계속 호출하고 실패를 숨긴다: `MarketAnalysisCard.tsx:52`(카드 사라짐), `products/new/page.tsx:205`(가격 비교 칩 없음), `NaverSeoProductTable.tsx:87`(경쟁도 '-'), `MarketTrendWidget.tsx:46`(항목 없음).

### 수정안
| 안 | 내용 | 비고 |
|---|---|---|
| **A (권장)** | 화면 4곳의 호출과 가격 비교 UI를 걷어내고 route는 호출 없이 '제공 종료'를 200으로 응답 | 가짜 값 없음 |
| B | A + 경쟁도만 검색광고 경쟁지수로 다시 표시 | 평균가·가격대는 대체 불가 |
| C | 그대로 두고 문구만 안내 | 호출 코드가 남음 |

같은 종료 API를 쓰는 다른 곳(`keyword-competition`, `kkotti-comment`, `naver-seo/ai-generate`, `identity-extractor`, `signal-collector`)은 이번에 동작을 확인하지 않았다.

## 2. 발행 준비도와 원가 미확인

### 왜 8/8인가
원가가 없으면 `upload-readiness.ts`의 `net_margin`(7점)만 빠져 93점(S)이다. 관문 `validateForRegistration`(`product-builder.ts:934`)은 45점 미만(D)만 막고, 8항목(`publish-readiness.ts`)에는 원가 항목이 없다.

### 전수 조사 (코드 읽기, 화면 미실측)
| 판정 위치 | 쓰는 곳 | 원가 미확인일 때 | 결과 |
|---|---|---|---|
| `naver/publish-readiness.ts` getPublishReadiness | 상세 카드(`publish-checklist`), 상품 목록 X/8(`publish-readiness-batch`) | 검사 없음 | **통과 8/8** |
| `product-builder.ts:873` validateForRegistration | 신규 등록, 수정 미리보기, 관제탑(`control-tower-engine.ts:381`), detail-strategy | 93점이면 통과, 경고도 없음 | **통과** |
| `publish-preview/route.ts:166-167` canPublish | 검수 화면 발행 버튼 | A/S면 통과 | **통과** |
| `api/naver/products/update` (실제 PUT) | 검수 화면 '발행' | `validation`·`assertPublishable` 모두 확인하지 않음 | **관문 없음** (원가와 무관) |
| `publish-review-gate.ts` assertPublishable | 검수 승인 버튼, 신규 등록, 일괄 등록 | 100점 미만이라 차단 | 차단(사유는 '준비도 미완') |
| `automation/publish-readiness.ts:295` | 관제 카드, 속성 편집창 PublishGate | 저장된 margin>0만 봄(SEO 항목) | margin 0이면 미완. 옛 값이 남아 있으면 통과 |
| `daily-slots.ts:211` | 일일 추천 | 원가 미확인 차단 사유 | 차단(정상) |
| `PublishCompletionNudgeCard`, `UploadReadinessWidget` | 대시보드 | 원가 미확인 칩 | 표시(정상) |
| `daily-signals.ts:81` | 디스코드 '발행 준비 완료' | 미통과 | 원가와 별개로 images·배송템플릿을 넘기지 않아 **항상 미통과로 읽힘** |

43454814는 이미 등록된 상품이라 카드에 '등록됨 · 8/8'이 뜨고 검수 화면 링크가 켜진다.

### 수정안 (구현은 대표님 승인 후)
| 안 | 미등록 상품 | 등록 상품 | 영향 |
|---|---|---|---|
| **A (권장)** | 관문에서 차단 | '원가 미확인' 노란 항목(통과로 세지 않음), 수정은 허용 | 배지 8 → 9칸 |
| B | 차단 | 차단 | 원가 없는 발행 상품 200개의 수정(가격·정보)까지 막힘 |
| C | 관문 그대로, 표시만 추가 | 같음 | 카드 '준비 완료'와 서버 거절이 계속 어긋남 |

A 구현 위치: `validateForRegistration`에 `!naverProductId && !hasCost(supplierPrice)` 오류 1건, `getPublishReadiness`에 `cost` 항목(상태 'warn' 추가), 카드·문구 파일, 테스트. 판정은 기존 `hasCost()` 하나를 쓴다.

별도 결정: PUT 수정 경로에 관문이 없는 것, 카드의 8항목과 서버 검수 관문(100점·검수 승인·이미지 경고)의 기준 차이.

## 3. 구현 (대표님 승인: 두 건 모두 A안)

- MARKET-500: `api/naver/market-analysis`는 호출 없이 `SHOPPING_SEARCH_ENDED`를 200으로 응답. 화면 4곳(상품 옆 패널 카드, 씨앗심기 가격 비교 칩, 검색 조련사 '경쟁' 열, 시장 분석 트렌드 위젯)과 쓰지 않게 된 `generateMarketInsight` 삭제.
- 원가 미확인: `validateForRegistration`이 미등록 상품은 오류, 등록 상품은 경고. 발행 준비에 '공급가' 항목 추가(총 9칸). 테스트 `src/lib/naver/publish-readiness.cost.test.ts`.
- 확인: tsc 0, 테스트 3종 통과, `npm run build` 성공. 로컬 화면: 43454814 '8/9 · 공급가 확인 필요', 미등록 원가 0 상품(`cmubxufxm0002118eddw34x81`) '4/9 · 공급가 필요', 검색 조련사·시장 분석 화면, `market-analysis` 요청 0건.
- 열어 보지 않음: 상품 옆 패널, 씨앗심기 가격 칸, 검수 화면, 상품 목록 배지.
- 그대로 둠: PUT 수정 경로의 관문 부재, 다른 쇼핑검색 사용처, 상품 목록의 배지 색(등록 상품은 8/9라도 초록).
