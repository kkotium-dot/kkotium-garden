# CAT-A — 등록 뒤 카테고리 확인 (2026-12-28, Code B)

기준 main ac18111. 읽기만 하며 DB 쓰기 0. 실제 등록으로는 확인하지 않았다.

## 바꾼 것
- 두 등록 경로가 등록 직후 원상품을 다시 읽어 `leafCategoryId`를 비교하고, 다르거나 읽지 못하면 응답에 `categoryWarning`을 담는다. 등록 결과는 바뀌지 않는다.
- 상품 등록 화면과 상품 목록의 일괄 발행 창이 그 문구를 보여 준다.

## 남은 것
- `/api/products/batch-register`는 `naverProductId`에 `smartstoreChannelProductNo`를 먼저 넣는다. 다른 경로는 원상품 번호를 넣으므로 확인이 필요하다(이번에 고치지 않음). 이 경로를 부르는 화면은 찾지 못했다.
- #72도 상품 등록 화면을 고친다. 병합 때 한 줄 충돌이 날 수 있다.
