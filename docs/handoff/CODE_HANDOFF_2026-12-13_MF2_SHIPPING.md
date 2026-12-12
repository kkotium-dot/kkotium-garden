# CODE HANDOFF 2026-12-13 — MF-2 배송비 하이브리드 (크롤 배송비 + 공급사 배송 레시피)

대표님 결정(12-13 03:33): "크롤링으로 배송비를 확인하고 그에 맞게. 배송 레시피에 따라 무료·조건부가 붙는다. 현재 스토어에 맞춰 하이브리드로."

## 0. 운영 실측 (Desktop, 12-13)
- 크롤 기록 crawl_logs.ship_fee: 3,000 ×53 · 3,500 ×3 · 2,500 ×1
- 주문 Order.shippingFee: 3,000 ×44 · 0 ×3 · 3,500 ×3 → 무료·3,500 배송이 실제로 있음
- 배송 레시피(shipping_templates) 7개, 상품 연결 7개뿐(416 중). Supplier.default_shipping_template_id 전부 비어 있음
- 불일치: 'DMM_HIV_조건부_30000'인데 shipping_type=1(유료) + free_threshold 30000 → 상품 4개(발행)
- 'DMM_GSE2/JCB 조건부_30000'(type 3)에 연결된 상품의 shipping_fee_type은 'paid' → 마진 엔진이 레시피와 다른 값을 봄
- 상품 naver_delivery_info는 1개만 채워져 있음 → 스토어 실제 배송 설정을 DB가 모름

## 1. 규칙 (단일 원천)
1) 이미 발행된 상품: 스토어의 실제 배송 설정이 정답 → 네이버 상품 조회(GET, 읽기 전용)로 deliveryInfo(배송비 유형·기본 배송비·무료 조건 금액·묶음)를 읽어 DB의 shipping_fee_type / 배송비 / 무료 기준 / 레시피 연결을 맞춘다. 스토어 쓰기 없음.
2) 새 상품(크롤 진입): 크롤 배송비(crawlShipFee)·묶음 여부 + 그 공급사의 배송 레시피 중 일치하는 것을 자동 선택. 없으면 크롤 값으로 채운 '레시피 만들기' 창(기존 모달) — 판매가 기준(2.5만↑ 무료 / 1만↑ 조건부) 추측 규칙은 삭제(src/app/products/new/page.tsx:1280 부근).
3) 크롤 값이 없을 때 폴백: 공급사 기본 레시피 → 없으면 '유료 3,000'(KKOTIUM_DEFAULTS).
4) 마진 엔진(product-margin.ts): 조건부 무료는 실판매가(정가−즉시할인) ≥ 무료 기준이면 셀러가 공급사 배송비 전액 부담, 미만이면 구매자 부담(순비용만). 레시피 type 코드(1 유료/3 조건부/4 무료)와 shipping_fee_type을 한 함수로 변환해 둘이 어긋나지 않게.
5) 재발 방지: 매일 점검에 '레시피 ↔ 상품 shipping_fee_type ↔ 스토어 설정' 불일치 수를 세어 관제탑·정원 설정 배송 레시피에 배지로 표시(자동 수정 없음, #409).

## 2. 순서
A. 읽기 전용 감사 스크립트(scripts/audit-shipping.ts): 발행 395개의 스토어 배송 설정 조회 → 유형별 분포·불일치 목록·HIV 레시피 4개 실제 유형 → docs/handoff/CODE_RESULT_2026-12-13_SHIPPING_AUDIT.md. DB·스토어 쓰기 없음. 호출 속도 제한 지킬 것.
B. 감사 결과를 Desktop이 확인 → 대표님 GO → DB 동기화(백업 후) → recalc dry-run.
C. 폼 규칙 2)·3) + 엔진 4) + 점검 5) 구현(PR).
