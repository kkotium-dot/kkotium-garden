# CODE RESULT — 2026-12-10 · H 오너클랜 동등 지원 + 판매자코드 해석 보강 (P1)

- 커밋: `273d6e4` (브랜치 `claude/kkotteueum-code-handoff-fa5062`, main `8a52873` 위로 rebase, push 안 함)
- **rebase로 앞선 커밋 해시가 바뀜** (각 결과 문서에 적힌 옛 해시 → 새 해시):
  - C1 `e100443`→`776f0bb`, 문서 `e87e8f5`→`33ad13f`
  - E `21beda1`→`6c6a41b`, 문서 `0879c57`→`a2ff0ab`
  - I `3028318`→`3886d57`, 문서 `6708af0`→`7eb2184`
  - G `bbe6fd8`→`e753062`, 문서 `a1e3145`→`3b32d75`
- 수정 파일(새 명세 §H의 write set 그대로): `src/lib/products/seller-code-parse.ts`, `src/lib/sources/ownerclan-adapter.ts`, `src/lib/sources/substitute-finder.ts`, `src/lib/suppliers/auto-assign.ts`, 신규 `scripts/backfill-seller-codes.ts`

## 1. 판매자코드 해석 보강 (#410: 운영 원문 전체로 검증)
- 공백 제거, 접두 대소문자 무시, 별칭 표(OWC/ONCL→OWC, DMM/DOMEME/DMGG→DMM), 붙여 쓴 `dmgg43339064`.
- 두 번호형: 첫 번호 = 상품번호, 나머지는 `extraCodes`. 다른 접두가 붙은 조각(`-TRHB2B_336188`)은 버림.
- 오너클랜 코드 `W`+영숫자 6자리를 문자열 어디서든 추출(`카키 : W82AF8B | 화이트 : W7C6CAC` → W82AF8B + extraCodes[W7C6CAC]).
- 모르는 접두(TRHB2B, domepartner)는 platform 원문만 남기고 상품번호는 비움. 잘못된 어댑터로 재고를 점검하지 않게 하려는 것(추측 매핑 없음).
- `NAVER-<번호>`(가져온 상품의 앱 SKU)는 공급처 코드로 읽지 않음. link-naver가 초안 SKU를 이 함수로 읽기 때문에 함께 막음.
- 필드 이름은 명세대로 `extraCodes`.
- **실측(스토어 395건, 읽기 전용)**: 391건 해석, 4건 미해석 = Q-SUP-1 그대로(TRHB2B_27744, TRHB2B_272011, TRHB2B_60510, domepartner105850). 기존 `DMM_숫자` 형식은 모두 같은 결과(회귀 없음).

## 2. 백필 스크립트 `scripts/backfill-seller-codes.ts`
- 기본은 dry-run. 실제 적용은 `--go --confirm` 둘 다 있어야 함.
- 비어 있는 `supplier_product_code`만 채움. 코드가 같고 플랫폼만 비어 있으면 플랫폼만 채움. 다른 값이 이미 있으면 충돌로 보고 건너뛰고 목록만 출력.
- Q-SUP-2(네이버 11431754363 LED 차량용가습기)는 강제로 건너뜀. Q-SUP-1(모르는 접두)도 건너뜀.
- 스토어 목록을 끝까지 다 읽지 못하면 아무것도 바꾸지 않고 중단.
- **dry-run 실측 결과**(DB 변경 없음):
  - 이미 맞음 375 · 채울 것 14 · 충돌 1 · 모르는 접두 4 · 건너뜀 1
  - 공급처 코드가 있는 앱 상품: 377 → 391
  - 채울 것 14건: 도매꾹 11(두 번호형 6, DOMEME 1, dmgg 3, DMM-JCB 1) + 오너클랜 3(WFIZ1DF, WFIW2PG(+WFIW2R4), W82AF8B(+W7C6CAC))
  - **새로 발견한 충돌 1건**: 네이버 11431754376 '저소음 물멍 불멍가습기' — 스토어 코드 `DMM_41905975`, 앱 DMM/52104452. 대표님 확인 필요(신규 질문 후보).
- 오너클랜 공급사 지정(같은 스크립트 3단계, 미확인 공급사 placeholder에 있는 오너클랜 상품 4개):
  - WFIW2PG → 청보인터내셔널 협력업체 / W82AF8B → MY / WFPK5M7 → 온도매 관계사 / WFMSPM8 → 중국OEM — 모두 새 공급사 생성 예정(dry-run 출력만).

## 3. 오너클랜 공급사 자동 지정
- 실측: 오너클랜 Item에는 공급사 필드가 없지만 `metadata.vendorKey`(공급사 고유번호)가 있음. `production`은 보통 공급사명(씨엔에스글로벌 = 기존 공급사와 일치)이지만 "상세설명참조"·"상세참조" 같은 값도 있어, 그런 값은 이름으로 쓰지 않음.
- 어댑터가 공급사를 `owc:<vendorKey>`로 알려 줌(공용 칸 `Supplier.domeggookSellerId`에 접두를 붙여 저장해 도매꾹 id와 섞이지 않게 함, 새 컬럼 없음). vendorKey가 없으면 '오너클랜' 단일 공급사(`owc:ownerclan`)로 연결.
- auto-assign: 판매자 id 접두로 플랫폼을 판단. 오너클랜이면 공급사를 platform OWC로 만들고, 상품의 supplier_platform_code도 OWC로 둠. 이름이 없으면 '오너클랜 공급사 <번호>'.
- 재고 점검(poller)은 수정하지 않음. poller는 이미 `supplier_product_code`가 있는 모든 상품을 플랫폼별 어댑터로 점검하고, 받아 온 공급사 정보로 auto-assign을 호출함. 그래서 백필 후 다음 점검부터 오너클랜 7개가 점검되고 공급사도 자동 지정됨(명세 §H-4 확인, F와 조율할 변경 없음).

## 4. 오너클랜 어댑터 · 대체상품 찾기
- `getItemDetail`: 옵션 이름·옵션별 재고(G 배지용), 이미지, 공급사, 상태를 공용 용어('판매중' 등)로 변환. 이전에는 원래 enum('available')을 그대로 돌려줘서, 판매중인 상품도 대체상품 적용 흐름에서 '판매중 아님'으로 읽혔음.
- `searchItems`: `allItems(search, status: available)`로 구현(실측 확인). 첫 페이지만.
- `findSubstituteSourcesMulti`: 도매꾹과 오너클랜을 함께 검색해 합침. 후보에 `platform` 표시. 플랫폼마다 20초 제한.
  - 실측: '플라워 거울 트레이…'는 오너클랜이 20초 안에 응답하지 않아 제한에 걸렸지만 도매꾹 후보 6개는 정상으로 나옴. '춘식이소주잔…'은 12.5초, 오너클랜에서 비슷한 상품 없음.
- **오너클랜 API는 12-10 실측 내내 간헐적으로 네트워크 오류가 났음**(인증 서버 포함, 같은 쿼리를 다시 하면 성공). 재고 점검에도 영향이 있을 수 있음.

## 검증
- `npx tsc --noEmit` → 0 (rebase 후 다시 확인).
- 위 실측은 모두 읽기 전용(네이버 search, 오너클랜 GraphQL 조회). DB 쓰기 없음. 테스트 중 어댑터에 임시로 붙인 export는 원래대로 되돌려 커밋에 없음.

## 미진행 / 막힘
- **대체상품 찾기 화면은 아직 도매꾹만 검색함.** `GET /api/products/[id]/substitute-sources`가 DMM 어댑터를 직접 부르고, `apply-substitute-source`도 DMM만 지원함. 두 라우트 모두 H의 write set 밖이라 바꾸지 않음. 오너클랜 후보를 화면에 보이고 적용하려면 두 라우트를 `findSubstituteSourcesMulti`와 플랫폼별 적용으로 바꾸는 작업이 필요함(다음 명세 요청).
- 백필 실제 적용(`--go --confirm`)은 운영 데이터 변경이라 Desktop이 대표님 GO 후 실행.
- 대표님 확인 필요: Q-SUP-1(4건), Q-SUP-2(1건), **신규 충돌 11431754376**(불멍가습기, 스토어 DMM_41905975 vs 앱 DMM/52104452).

## Desktop 확인 요청
1. `npx tsx scripts/backfill-seller-codes.ts` dry-run 출력이 위와 같은지 확인한 뒤, GO가 나면 `--go --confirm`으로 실행.
2. 실행 후 다음 재고 점검에서 오너클랜 7개의 스냅샷이 생기는지, 공급사가 지정되는지(InventorySnapshot · Product.supplierId) 확인.
3. 불멍가습기 충돌 건을 PENDING_DECISIONS에 추가할지 판단.
