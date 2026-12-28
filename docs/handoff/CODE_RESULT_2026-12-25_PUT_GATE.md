# CODE_RESULT 2026-12-25 — PUT-GATE (Code B)

승인: 2026-12-25 00:00 "개선안인가요?권고 개선안으로 진행". 기준 main 9e2829c, 코드 커밋 f73a629.

## 규칙
원가 미확인(공급가 0) 상품은 네이버에 쓰지 않는다. 판정은 `hasCost()`(#71과 같은 함수) 하나, 관문은 `src/lib/naver/cost-put-gate.ts`. 판매를 멈추는 동작만 예외. 문구는 `src/lib/products/cost-unknown.strings.ko.json`.

## PUT 경로 전수
| 경로 | 쓰는 내용 | 원가 미확인 처리 |
|---|---|---|
| POST /api/naver/products/update | 전체 수정 | 실 PUT 409 COST_UNKNOWN(이미지 업로드·GET 전), dryRun은 `wouldBlockRealPut` |
| POST /api/naver/sync | ACTIVE 일괄 가격+판매중 | 해당 상품 제외, 응답 `costBlocked`·message에 건수. 화면·크론 호출처 없음 |
| POST /api/products/[id]/naver-push (price) | 판매가 | 차단 |
| 〃 (stock) | 재고 | 1 이상 차단, 0 허용 |
| POST /api/products/[id]/naver-status | 상태 | SALE(재판매) 차단, 품절·판매중지 허용 |
| POST /api/products/[id]/publish-assets | 대표이미지·상세 | 차단(이 경로는 원래 confirm 없이 dryRun 아니면 실쓰기) |
| POST /api/alerts/[id]/mark-oos | 재고 0 | 변경 없음(판매 중지 동작) |
| `bulkUpdateStock` (api-client) | 재고 | 호출처 없음, 변경 없음 |
| PUT /api/naver/products | 없음 | 410 (PUT 안 보냄) |
| POST /api/naver/products/sync | 없음 | GET만 |
| GET /api/naver/products/[productId]/inspect | 없음 | GET만 |
| POST /api/naver/sync-delivery | 없음 | GET만 |

화면: 처분 대기함 일괄 재판매 미리보기에 차단 사유 표시(1줄). 씨앗심기 반영 창은 미리보기에는 사유를 안 띄우고, 확정 시 사유가 뜬다.

## 검증
- `npx tsx src/lib/naver/cost-put-gate.test.ts` 통과: 실제 라우트 핸들러 + 가짜 Prisma·네이버 클라이언트(네트워크 0). 원가 미확인 실 쓰기 차단, dryRun 사유, 품절 계열 허용, 원가 있는 상품과 confirm 관문은 기존 동작.
- publish-readiness.cost / upload-readiness 테스트 통과, `tsc --noEmit` 0.
- 미실행: 네이버 실 PUT, 운영 dryRun, 화면 확인, 디스코드 발송.

## PUT 밖에서 본 것 (고치지 않음)
POST /api/products/batch-register(신규 등록)는 `validateForRegistration`을 부르지 않는다. 검수 게이트의 준비도 점수는 원가 미확인 항목을 셈에서 빼므로, 원가 0 상품도 통과할 수 있다(코드 읽기 판단, 실행 안 함). 화면 호출처 없음.
