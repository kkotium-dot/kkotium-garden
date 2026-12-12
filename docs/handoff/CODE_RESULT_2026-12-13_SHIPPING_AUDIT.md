# CODE RESULT — 2026-12-13 · MF-2 A 배송 감사 (읽기 전용) · 경쟁 최저가 조사

- 브랜치: `claude/mf2-shipping-audit` (main `3564be4` 위). PR 번호는 회신 참조.
- 근거: CODE_HANDOFF_2026-12-13_MF2_SHIPPING.md §2-A.
- DB 쓰기 없음 · 스토어 쓰기 없음 · `tsc --noEmit` 0.

## 상태: 스토어 조회가 막힘 — 네이버가 집 IP를 거부
- `scripts/audit-shipping.ts`를 smoke test(3개)로 돌리자 네이버 토큰 발급이 **GW.IP_NOT_ALLOWED(403)**로 거부됨.
  - 직접 호출: `POST /external/v1/oauth2/token` 403 "호출이 허용되지 않은 IP입니다."
  - 로컬 홈 프록시(127.0.0.1:3001, `scripts/home-proxy.mjs`) 경유: 프록시 인증은 통과, 프록시가 네이버에서 같은 403을 받음.
- 홈 프록시는 '집 IP가 네이버에 등록돼 있다'는 전제로 Vercel 운영 호출을 대신 보내는 구조(home-proxy.mjs 3-11행). 그래서 **지금은 운영의 네이버 호출(주문 동기화·상품 조회 등)도 같은 이유로 실패하고 있을 가능성이 큼.** 등록 IP와 현재 집 공인 IP가 같은지 확인이 필요함(네이버 커머스API센터 → 애플리케이션 → API 호출 IP).
- 스크립트는 같은 IP 거부가 연달아 나오면 395번을 다 두드리지 않고 멈춤. IP를 고친 뒤 그대로 다시 돌리면 됨.

## audit-shipping.ts — 하는 일
- 대상: 발행 상품(naverProductId 있음) **395개**. 상품마다 `GET /v2/products/origin-products/{no}`(naverRequest의 2RPS 큐와 429 백오프). 395개 ≈ 3~4분.
- 스토어에서 읽는 값: deliveryFeeType · baseFee · freeConditionalAmount · deliveryFeePayType · 묶음배송 그룹 사용/번호 · 반품/교환 배송비 · 택배사.
- 비교: 스토어 유형 ↔ DB `shipping_fee_type` · 스토어 기본 배송비 ↔ DB `shippingFee` · 연결 레시피 유형 ↔ 스토어/DB.
- 출력: 유형별 분포, 불일치 목록(최대 40줄), 레시피별 이름·코드·금액 판정과 연결 상품의 스토어 유형. 전체 상세는 `backups/audit-shipping-<시각>.json.backup`(gitignore) — MF-2 B(DB 동기화)의 입력.
- 옵션: `--limit N`(앞 N개만), `--db-only`(스토어 조회 없이 레시피↔DB만).
- 실행(저장소 루트): `npx tsx scripts/audit-shipping.ts`

## DB만으로 본 결과 (`--db-only`, 12-13)
- 발행 395개 전부 `shipping_fee_type = paid`.
- **레시피 ↔ 상품 불일치 6개**(레시피는 조건부, 상품은 paid)
  - DMM_HIV_조건부_30000 (4): 촌캉스 융털 누빔 조끼 · 경량 숏패딩 · 행거형 압축 수납커버 · 이중압박 코르셋
  - DMM_GSE2_조건부_30000 (1): 크리스마스 체크 식탁보
  - DMM_JCB_조건부_30000 (1): 레드 토마토 미니 소주잔 6p
- 레시피 7개
  - **DMM_HIV_조건부_30000: 코드 1(유료)인데 이름은 조건부, 금액은 3,000 · 기준 30,000**(금액 판정 = 조건부) → 이름≠코드. 네이버 번호 3136301. 실제 스토어 유형은 IP 문제가 풀린 뒤 이 감사로 확정.
  - DMM_GSE2_조건부_30000: 코드 3 · 3,000/30,000 · 네이버 3469673 · 연결 1
  - DMM_JCB_조건부_30000: 코드 3 · 3,000/30,000 · 네이버 번호 없음 · 연결 1
  - DMM_LHMK_유료_3500: 코드 1 · 3,500 · 네이버 2976914 · 연결 1
  - DMM_BRNS_조건부_30000: 코드 3 · 네이버 번호 없음 · 연결 0
  - 공급사 이거찜 묶음배송: 코드 1 · 3,000 · 네이버 3025384 · 연결 0
  - NAVER_SYNC_DMM-DIRECT-65322245_FREE: 코드 4 · 0원 · 연결 0
- 참고: 지금 판정 함수(`deriveShippingFeeKind`, shipping-fee-kind.ts:51)는 **금액을 코드보다 우선**함(기준 금액이 있으면 조건부). 그래서 HIV 레시피는 앱 화면에서 이미 '조건부'로 보이고, 코드 1은 무시됨. 네이버로 보내는 쪽(product-builder.ts:549 부근)이 어느 쪽을 따르는지는 MF-2 C에서 한 함수로 맞출 대상.

## 경쟁 최저가 조사 (읽기 전용, 코드 수정 없음)
- 결론: **다른 상품을 잡은 것이 맞고, 단위도 다름** — '경쟁 최저가'는 네이버 소비자가가 아니라 도매꾹 공급 채널의 **도매가** 최저값.
- 매칭 기준
  - 호출: 재고 poller 7단계, 회전 일부, 오너클랜 제외 — `src/lib/dome-inventory-poller.ts:373-391`
  - 검색어 = 상품명 앞 3단어, 카테고리 조건 없음 — `src/lib/dome-competitor-tracker.ts:55`, `:169-175`
  - 도매꾹 `market=supply` 인기순 1페이지 20개 — `dome-competitor-tracker.ts:92-97`, `src/lib/sources/domemae-adapter.ts:461`
  - 같은 상품 확인 없음: 우리 상품번호만 빼고 전부 경쟁 — `dome-competitor-tracker.ts:124`
  - minPrice = 그 목록의 `supplierPrice`(도매가) 최저 — `dome-competitor-tracker.ts:132-139`
  - 가격 다시 보기가 이 값을 판매가(맞춤가)와 비교 — `src/lib/products/price-review.server.ts:68-72`, `price-review.ts:134`, 화면 `src/app/products/price-review/page.tsx:139-144`
- 실측(운영 DB 읽기): 냉감팬츠(판매가 23,550 · 공급가 14,500) 12-11 스냅샷, 검색어 "냉감팬츠 트레이닝바지 스판" → 최저 5,500 / 중간 9,800 / 최고 12,500, 우리 상품은 1페이지에 없음. 최고가도 우리 공급가보다 낮아 20개 모두 다른 상품으로 보임.
- 전체: 스냅샷 있는 상품 28개 중 우리 상품이 1페이지에 있던 것 5개, 최저가가 우리 공급가의 50% 미만인 것 18개 → '맞춤가가 경쟁가보다 높음' 표시는 거의 항상 켜져 판단 근거가 못 됨.
- 선택지(결정 대기): a) '도매 최저가(참고)'로 이름 바꾸고 맞춤가 대신 공급가와 비교 · b) 네이버 쇼핑 판매가 검색(`/api/naver/market-analysis`) + 같은 카테고리만 · c) 같은 상품을 가릴 수 있을 때까지 숨김. Code 권장: 지금 a, 나중에 b.

## 전체 실행 (Desktop, 12-13 08:55, 대표님 IP 등록 후) — 조회 성공 395 · 실패 0 · 237초
- 스토어 배송비 유형: PAID 303 · UNIT_QUANTITY_PAID 52 · CONDITIONAL_FREE 32 · FREE 6 · RANGE_QUANTITY_PAID 2
- 스토어 기본 배송비: 3,000 355 · 3,500 18 · 4,000 13 · 2,500 1 · 5,000 1 · 3,300 1
- 조건부 무료 기준: 70,000 12 · 50,000 10 · 30,000 9 · 5,000 1
- 묶음배송 그룹 사용: true 52
- DB shipping_fee_type: 전부 paid → **불일치 116개**: 수량별 ≠ paid 54 · 기본 배송비 다름 34 · 조건부 ≠ paid 32 · 레시피 조건부 ≠ paid 6 · 무료 ≠ paid 6 · 레시피 조건부 ≠ 스토어 무료 1
- HIV 레시피 연결 4개의 실제 스토어 유형: 조건부 3 · 무료 1
- 상세: backups/audit-shipping-2026-12-12T23-5x…json.backup (gitignore)
- 영향: 마진 엔진이 116개를 '구매자 부담 3,000'으로 계산 중. 특히 무료 6·조건부(기준 이상) 상품은 셀러가 배송비를 내므로 마진이 실제보다 높게 표시됨.
