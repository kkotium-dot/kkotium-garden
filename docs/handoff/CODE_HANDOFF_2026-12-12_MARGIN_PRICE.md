# Code 인계 — MARGIN-FIX + PRICE-REVIEW (2026-12-12 23:10, 기준 main 34a1456)
## 0. 배경(Desktop 실측)
- 마진 재계산 176건 실행 후 데블체크: Product 201건 전부 shipping_fee_type='paid'(구매자 배송비 3,000 부담), 실제 주문 50건 중 44건 구매자 배송비 3,000 결제.
- 그런데 storedMarginPct/calculateMargin(src/lib/products/product-margin.ts:14)은 shippingFee를 항상 셀러 비용으로 뺌 → 저가 상품이 −334% 같은 비관값. 재계산 즉시 백업으로 원복함(restored 176, skipped 0).
- 구매자 부담 기준 추정 시 마진 15% 미만은 1건(베개커버 1+1, 3.8%)뿐.
## 1. MARGIN-FIX (우선)
1. calculateMargin 호출처 전수 grep(계산기·꿀통지수·마진 조언·크롤·저장·재계산 스크립트).
2. 규칙: shipping_fee_type이 'paid'(구매자 부담)면 순배송비 = supplierShippingFee − shippingFee(받은 배송비) + 받은 배송비에 붙는 Npay 주문관리수수료. 'free'면 지금처럼 supplierShippingFee 전액 비용. 조건부 무료(freeShippingMinPrice)는 단건 주문 기준 = 구매자 부담으로 계산하고 화면에 '단건 기준' 표기.
3. 배송비에 붙는 수수료 근거 확인: getOrderDetails 원시 응답에서 paymentCommission이 배송비 포함 결제액 기준인지 실측(읽기만). 판매수수료(연동)는 상품가 기준인지 함께 확인 → 결과를 CODE_RESULT에 숫자로.
4. 단일 함수로 수렴(재발명 금지), 계산기 화면 내역에 '배송비: 구매자 부담 · 순 −58원' 같은 한 줄 노출.
5. scripts/recalc-stored-margin.ts가 새 규칙을 쓰게 → Desktop이 dry-run → 대표님 GO → 실행.
## 2. PRICE-REVIEW (가격 다시 보기) — MARGIN-FIX 뒤
- 목적: 마진이 기준보다 낮은 발행 상품을 매일 모아 '맞춤가'를 제안, 반복 계산을 없앰. 스토어 가격은 자동으로 바꾸지 않음(#409).
- 설정: StoreSettings에 marginFloorPct(기본 15), marginTargetPct(기본 30) 추가(마이그레이션 SQL 추가만).
- 엔진: src/lib/products/price-review.ts — 대상(발행·마진 < 목표), 맞춤가 = 목표 마진을 맞추는 최소 판매가(100원 올림), 경쟁가가 있으면(competitor_snapshots) 맞춤가가 최저 경쟁가를 넘는지 표시, 공급가 인상 신호(schema 741 direction 'up')가 있으면 맨 위로.
- 화면: (a) 대시보드 할 일 줄 '가격 다시 보기 n' (b) 작업 서랍 폴더 (c) 목록 화면: 상품 / 지금가 / 마진 / 맞춤가 / 경쟁 최저가 / [씨앗심기에서 수정] — 버튼은 기존 편집 화면으로 이동만.
- 크론: daily 결과에 개수만 기록(디스코드 실발송 금지·추가 외부 호출 없음).
- 금지: 네이버 PUT/POST, 자동 가격 변경.
## 3. 회신
끝나면 CLAUDE.md의 [Claude Code → 꽃틔움 Desktop] 회신 블록 출력

## 4. 기준값 확정(대표님 12-12 23:40 '최선의 하이브리드면 그렇게')
- 하이브리드 기준: 마진% 와 '건당 이익(원)'을 함께 본다. 저가 상품은 %가 높아도 건당 이익이 작아 CS·반품 한 번에 적자가 되기 때문.
  - 경고(빨강): 마진 < 15% 또는 건당 이익 < 1,500원
  - 제안(분홍): 마진 < 30%
  - 맞춤가 = 마진 30%와 건당 이익 1,500원을 동시에 만족하는 최소가(100원 올림)
- StoreSettings: marginFloorPct=15, marginTargetPct=30, minProfitPerOrder=1500 (추가만)

## 5. MARGIN-FIX-2 (2026-12-13 02:20, 긴급) — 즉시할인 반영
- 실측: 계산 대상 201건 중 191건이 instant_discount(원) 보유. 실결제액은 할인 후 금액(getOrderDetails totalPaymentAmount = 할인 후 상품 결제액, Code 실측 12-13).
- 그런데 storedMarginPct·price-review·recalc는 salePrice(할인 전)로 계산 → 저장 마진 평균 52.4% vs 할인 반영 추정 37.3%. 할인 반영 시 15% 미만 7건·30% 미만 33건·건당 1,500원 미만 32건·적자 1건(현재 화면은 1·7·?).
- 같은 상품이 화면마다 다름(접이식 트렁크정리): 목록 54.0% / 꿀통지수 44.4% / 마진 어드바이저 48.6% / 계산기 41.9%.
- 할 일: product-margin.ts 단일 규칙의 판매가 = salePrice − instant_discount(원, import-naver.ts:144 주석 #4와 동일 기준). 호출처 전부(저장·poller·크롤 일괄·계산기·꿀통지수·마진 어드바이저·price-review·recalc) 같은 함수로. 마진 어드바이저의 '반품5% 포함'이 왜 계산기보다 높은지 확인해 한 숫자로 정리.
- recalc dry-run 결과를 CODE_RESULT에 첨부 → Desktop이 대표님 GO 후 실행.
## 6. SFS-1 / SFS-2 (Desktop 결정)
- SFS-1 = A: 새 상품 폼 state 초기값만 '유료 3,000'(KKOTIUM_DEFAULTS는 엑셀용이라 그대로). 근거: 스토어 상품 201건 전부 paid.
- SFS-2 = 예: 폼에서 바꾼 배송비 유형을 shipping_fee_type으로 저장.
