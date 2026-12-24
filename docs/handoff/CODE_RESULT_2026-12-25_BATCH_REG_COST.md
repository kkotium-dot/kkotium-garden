# CODE_RESULT 2026-12-25 — BATCH-REG-COST (Code B)

기준: PUT-GATE 브랜치(358a1fd) 위, 코드 커밋 e2aa543.

## 확인된 구멍 (수정 전 코드에서 재현, 가짜 DB·가짜 네이버)
- 원가 0 상품은 마진 항목이 점수에서 빠져 준비도 100%가 되고 발행 검수(`assertPublishable`)를 통과한다.
- POST /api/products/batch-register: `validateForRegistration`을 안 불러 `POST /v2/products`가 나갔다.
- POST /api/naver/products/register: 평소에는 422로 막히지만 `forceRegister`면 검수를 건너뛰었다(코드 읽기, 화면에서 이 값을 보내는 곳 없음).

## 처리
| 경로 | 실등록 | dryRun |
|---|---|---|
| batch-register | 해당 상품 `skipped` | 같은 `skipped` + 사유 |
| naver/products/register | 409 `COST_UNKNOWN`(forceRegister·imageProbe 포함, 업로드 전) | 422 응답의 error·`costBlock`, forceRegister면 미리보기에 `costBlock`·`canPublish:false` |
| crawl/batch-register | 변경 없음: 공급가 0 이하는 원래 건너뛰고, 네이버에 쓰지 않고 DRAFT만 만든다 | - |
| api-client `registerProduct` | 변경 없음: 호출처 없음 | - |
| naver/register, POST naver/products | 변경 없음: 410 | - |

문구는 `cost-unknown.strings.ko.json`의 `registerBlocked`.

## 검증
- `npx tsx src/lib/naver/register-cost-gate.test.ts` 통과(라우트 핸들러 + 가짜 객체, 네트워크 0).
- cost-put-gate / publish-readiness.cost / publish-review-gate / product-margin 테스트 통과, `tsc --noEmit` 0.
- 미실행: 운영 DB dryRun, 네이버 실 POST, 화면 확인, `npm run build`.

## 남긴 것
`assertPublishable` 자체는 고치지 않았다. 신규 등록 호출처 2곳은 위에서 막았다.
