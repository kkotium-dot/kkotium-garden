# CODE RESULT — 2026-12-12 · AB 수수료 가정 단일화 · Z 오너클랜 호출 감축 · AA 판매금지→INACTIVE

- 브랜치: `claude/kkottteum-margin-consolidation-7dcaf1` (main `9af0b70` 위에 커밋 3개 + 이 문서). PR 번호는 회신 참조.
- 근거: CODE_HANDOFF_2026-12-10 §1-H Z·AA·AB (+ AB 데블체크 결과).
- 공통: `npx tsc --noEmit` 0 · 스토어(네이버) 쓰기 추가 없음(#409) · 운영 DB 쓰기 없음 · 마진 일괄 재계산(D-MARGIN-1) 손대지 않음.

## AB — 네이버 수수료 가정 한 곳으로 (커밋 f4efb52)
### 바뀐 점
- `src/lib/naver-fee-rates-2026.ts`(수수료 원천, 원래부터 한 곳)
  - 판매수수료 2.73%/0.91%는 **부가세 별도** 공시값 → 정산 기준 **×1.1**(3.003% / 1.001%)로 바꾼 뒤 주문관리수수료(부가세 포함)와 더함.
  - 등급별 합계(일반 노출): 영세 **4.950%**(전 4.677%) · 중소1 5.566% · 중소2 5.731% · 중소3 6.006% · 일반 6.633%.
  - 자체 마케팅 링크: 영세 2.948%(인하폭 2.002%p, 부가세 포함).
  - 주석의 '≈5.8%' 설명 정정(그건 중소3 + 부가세 누락 값이었음).
- **저장 마진의 5.8% 고정 제거**: `storedMarginPct(…, feeRate)` — 등록 POST·수정 PUT 2곳·poller 공급가 채우기가 모두 `getStoredMarginFeeRate()`(= StoreSettings.sellerGrade, 기본 '영세')를 넘김. `format.calculateMargin / calculateRecommendedPrice`의 0.058 기본값도 단일 기본값(영세)으로.
- 꿀통 담기(/crawl) '꿀통순 정렬'이 고정 기본값 대신 판매자 등급 사용(계산기·카테고리 수수료는 이미 등급 사용 중이었음).
- 정원 설정 > 네이버 판매자 등급 아래에 **이 등급의 수수료(일반 노출 / 자체 마케팅, 부가세 포함)** 표시 — "판매가 계산기·저장 마진·재고 점검이 모두 이 값을 씁니다".
- 판매가 계산기(MarginCalculator) 경로 설명에 '(부가세 포함 3.0% / 1.0%)' 병기. 마케팅 링크 시뮬레이션은 기존 토글 그대로(계산기에만).
### 효과(같은 상품, 영세 기준)
- 판매가 20,000 · 공급가 10,000 · 배송 3,000 → 저장 마진 **29% → 30%**(수수료 1,160 → 990). 계산기와 저장 마진이 같은 값.
- 이미 저장된 Product.margin은 **그대로**(일괄 재계산 안 함). 가격을 수정하거나 공급가가 새로 채워지는 상품부터 새 규칙 적용 → D-MARGIN-1 미리보기는 Desktop.
### 검증
- `npx tsx src/lib/products/product-margin.test.ts` 통과(수수료 상수·등급·저장 마진 기대값 갱신).
### 손대지 않은 0.058(사용처 없음 확인)
- `src/components/products/ProductTable.tsx`, `ProductForm.tsx`, `src/app/api/products/new/route.ts` — src 어디서도 import/호출하지 않음(grep 0건). 범위 밖이라 그대로 둠 → 삭제는 판단 필요.
- `src/app/api/cron/weekly/route.ts:95` 주석 '5.733%'(주간 추정치 주석) — 그대로.

## Z — 오너클랜 호출량 줄이기 (커밋 a6ba380)
### ① introspection 실측 (읽기 전용, 운영 API, 12-12 19시경 KST)
- `ItemHistoryKind` 41종(soldout, restocked, stockChanged, optionStockChanged, priceIncreased/Decreased, prohibited, discontinued …). `ItemHistory` = itemKey · kind · title · valueBefore · valueAfter · createdAt.
- `itemHistories` 규칙: **dateFrom·dateTo 둘 다 필요, 밀리초 timestamp, 간격 최대 7일, 최대 3개월 전까지**(서버 오류 메시지로 확인).
- **전체 변경 피드 규모: 1시간 676건(상품 599개)** → 하루 약 1.6만 건. 우리 오너클랜 상품 6개는 7일간 이력 0건.
- 결론: 변경 피드로 바꾸면 12시간 간격 점검마다 1,000건 페이지 약 8번(각 ~15초)을 넘겨야 함 → **지금의 itemsByKeys 1번(6개 묶음)보다 호출이 늘어남. 채택 안 함.** 상품 키로 거르면 키마다 1번(6번, 각 1.7~13초)이라 역시 손해.
### ② 실제로 줄인 곳
1. **옵션 재고를 재고 점검에서 함께 받기**: itemsByKeys에 `optionAttributes { name value }` 추가 → 스냅샷에 옵션별 재고가 실리고 poller가 같은 행에 optionStock 저장 → 18:30 옵션 재고 동기화가 '20시간 이내 신선'으로 보고 오너클랜 상품을 건너뜀(옵션 동기화 코드는 수정 없음, 기존 규칙 그대로). 실측: 1번 호출로 6개 전부 옵션 이름·재고 수신(13.4초).
2. **묶음 조회가 시간초과/네트워크 오류면 키별 재조회 안 함**: 예전엔 실패 시 6번 순차 단건 호출(각 최대 15초 — poller 오너클랜 예산 20초를 어차피 넘김). 이제 GraphQL 오류(독성 키)일 때만 키별로 나눔. 실측 중 첫 시도가 실제로 15초 시간초과였음.
3. **대체상품 검색**: 한 번에 받는 개수 50 → 20, 같은 검색어·가격 조건은 24시간 재사용(서버 인스턴스 메모리 — 콜드 스타트면 다시 조회), 오너클랜에는 '공급가 ≤ 우리 판매가' 조건을 걸어 요청(손해 후보는 애초에 제외).
### 호출 수 before / after (오너클랜 상품 6개, 그중 옵션 여러 개 3개 기준)
| 구간 | before | after |
|---|---|---|
| 재고 점검 00:00 + 12:00 (정상) | 2 | 2 |
| 옵션 재고 동기화 18:30 | ≈3.4/일 (옵션 多 3개 매일 + 단일 3개 7일마다) | **0** (재고 점검이 넣은 값 사용) |
| **하루 합계(정상)** | **≈5.4** | **2** |
| 묶음 조회 시간초과 난 날 | 2×(1+6) + 3.4 ≈ **17.4** | 2 + 3.4(신선값 없으면 기존대로 단건) ≈ **5.4** |
| 대체상품 찾기 1회(오너클랜) | 검색 2 + 확인 1 = 3 | 처음 3 · 24시간 내 같은 상품 다시 열면 확인 1 |
### 하지 않은 것
- **카테고리 조건**: 원 상품의 오너클랜 카테고리 키를 저장한 곳이 없음(도매꾹 원본이면 애초에 없음) → 알려면 추가 호출이 필요해 감축 취지와 반대. 미진행.
- **상품별 24시간 캐시를 DB에**: 새 테이블(마이그레이션) 필요 → 메모리 캐시로 대체.
- **경쟁 추적(poller 7단계)**: 오너클랜 상품도 회전 차례가 오면 allItems 검색 1번(10~45초) — 결정 필요(회신).

## AA — 판매금지 → INACTIVE (커밋 8bde45c)
- `src/lib/products/published-status.ts` 공용 규칙에 `PROHIBITION: 'INACTIVE'` 한 줄 + 단위 테스트(`published-status.test.ts`, 통과).
- 이 규칙을 쓰는 곳: 매일 가져오기 보정(reconcilePublishedStatus), import-naver 신규 가져오기, naver/products/sync, link-naver → 운영 대상 2건은 다음 매일 가져오기에서 자동 보정. '판매금지' 칩은 naver_status_type 기준 그대로.
