# PUT-GATE 결과 (2026-12-27, Code B)

원가 미확인(공급가 0) 상품은 confirm:true여도 스토어에 반영하지 않는다. 판정은 `hasCost`(product-margin) 하나를 쓴다. 차단 응답은 409 `COST_UNKNOWN`, 문구는 `cost-unknown.strings.ko.json`.

## PUT 경로 전수 조사

| 경로 | 쓰는 내용 | 기존 관문 | 조치 |
|---|---|---|---|
| POST /api/naver/products/update | 전체 수정 | confirm/dryRun, 카테고리·GET 실패 차단 | 차단(이미지 업로드 전). dryRun은 wouldBlockRealPut에 이유 |
| POST /api/products/[id]/naver-push | 판매가, 재고 | dryRun=false + confirm | 가격, 재고 1 이상 차단. 재고 0은 통과 |
| POST /api/products/[id]/naver-status | 판매상태 | dryRun=false + confirm | 판매 재개(SALE)만 차단. 품절·판매중지는 통과 |
| POST /api/products/[id]/publish-assets | 대표이미지·상세 | dryRun 선택(기본 실 PUT) | 차단 |
| POST /api/naver/sync | ACTIVE 전체 판매가+SALE | dryRun 선택(기본 실 PUT), 호출 화면·cron 없음 | 원가 미확인 상품 제외, costBlocked에 목록 |
| POST /api/alerts/[id]/mark-oos | 재고 0 | - | 판매를 멈추는 쓰기라 그대로 |
| PUT /api/naver/products | - | 410 폐기 | 해당 없음 |
| /api/naver/products/sync, .../[productId]/inspect, /api/naver/sync-delivery | 네이버 GET만 | - | 해당 없음 |

## 확인
- `npx tsx src/lib/naver/put-gate.test.ts`: 라우트 핸들러를 직접 호출(DB 스텁, 네트워크 차단). ok. tsc 0.
- 실데이터 dryRun(쓰기 요청은 스크립트에서 차단): 원가 미확인 상품 update dryRun에 이유 표시. bulk dryRun 384건, 실패 0, 원가 미확인 192건.
- 실 PUT, 디스코드 발송 없음.

## 병합 전에 알 것
- 네이버 등록 상품 395개 중 원가 미확인이 200개(ACTIVE 192개)다. 병합·배포 후 이 상품들은 공급가를 넣기 전까지 수정 반영·가격 반영·판매 재개가 막힌다.
- 품절 관리 화면의 일괄 판매 재개는 실패 건수만 보여주고 이유는 보여주지 않는다.

## 이번 범위 밖
- /api/naver/sync는 confirm 관문이 없고, 본문에 manual:true가 있으면 CRON_SECRET 없이 실행된다.
