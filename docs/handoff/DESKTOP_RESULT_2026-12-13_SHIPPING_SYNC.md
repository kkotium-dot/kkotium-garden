# DESKTOP RESULT 2026-12-13 — 배송 설정 DB 동기화 (MF-2 B, 대표님 GO 15:13)

## 결과
- 원천: 스토어 실제 배송 설정(읽기 전용 감사 backups/audit-shipping-2026-12-12T23-53-35-901Z.json.backup, 395/395 조회 성공). 스토어 쓰기 없음.
- 실행 직전 운영 DB가 감사 시점 값과 같은지 확인: 대상 69개 모두 paid · 3,000원 · 무료 기준 없음(일치).
- 백업: 테이블 backup_product_shipping_20261213 (69행: shipping_fee_type, shippingFee, freeShippingThreshold, margin, updatedAt). 계획: ship_sync_plan_20261213.
- 변경 69개 (검증 쿼리 불일치 0):
  - 배송비 유형 paid → conditional 32 (무료 기준 7만 12 · 5만 10 · 3만 9 · 5천 1), paid → free 6
  - 기본 배송비 3,000 → 3,500 18 · 4,000 13 · 2,500 1 · 3,300 1 · 5,000 1
- 발행 상품 배송 유형 분포(DB) = 스토어와 같아짐: paid 357 · conditional 32 · free 6.
- 감사 불일치 116개 중 나머지 47개 = 스토어가 '수량별 배송비'(UNIT/RANGE_QUANTITY_PAID)인데 기본 배송비는 같은 상품. DB에 수량별 배송비를 담을 칸이 없어 유형은 paid로 유지 → 엔진 작업(PAR-2)에서 처리.
- free 6개 중 무료인데 shippingFee는 3,000 유지(공급사 배송비 근거 칸 supplierShippingFee 3,000 별도) — 엔진은 free면 판매자가 공급사 배송비 전액 부담으로 계산.

## 마진 재계산: dry-run만, 적용 보류
- recalc-stored-margin dry-run: 바뀔 상품 14 (내려감 5: free 전환 4 등 · 올라감 9).
- 올라가는 9개는 근거 부족: 구매자 배송비만 3,500/4,000으로 바뀌고 공급사 배송비는 기본값 3,000 그대로(34개 중 크롤 기록 2개뿐) → 가짜 '배송비 차익'. 원칙 #426.
- 대표님 결정 필요: 공급사 배송비 근거가 없는 32개의 supplierShippingFee를 스토어 기본 배송비와 같게 둘지(보수적: 배송비로 남는 돈 0).

## 되돌리기
update "Product" p set shipping_fee_type=b.shipping_fee_type, "shippingFee"=b."shippingFee", "freeShippingThreshold"=b."freeShippingThreshold" from backup_product_shipping_20261213 b where p.id=b.id;

## 남은 것
- DMM_HIV_조건부_30000 레시피: shippingType 1(유료)인데 이름·연결 상품 4개 중 3개가 조건부, 1개는 무료 → 레시피 코드 3으로 고치고 무료 1개는 연결 해제 검토(대표님 확인 후).
- 재발 방지(MF-2 C): 매일 점검에서 '레시피 ↔ DB ↔ 스토어' 불일치 수를 관제탑 배지로(자동 수정 없음).
