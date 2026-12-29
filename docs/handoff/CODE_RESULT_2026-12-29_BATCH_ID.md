# BATCH-ID — 일괄 등록이 저장하는 네이버 번호 (2026-12-29, Code B)

#86 위에 만든 브랜치. #81·#83~#86 병합 뒤에 PR을 연다. 네이버·DB 쓰기 0.

## 바꾼 것
- `/api/products/batch-register`가 `naverProductId`에 채널상품번호를 먼저 넣던 것을 원상품번호로 바꿨다. 단건 경로와 같은 함수(`registeredProductNo`)를 쓴다.
- 응답에 원상품번호가 없으면 단건 경로처럼 저장하지 않고 실패로 알린다.

## 확인
- 새 시험 `src/lib/naver/batch-register-product-no.test.ts`: 고치기 전 실패(222 ≠ 111), 고친 뒤 통과. tsc 0.
- 기존 데이터 정정 없음: 조사 때 영향받은 상품 0건.
