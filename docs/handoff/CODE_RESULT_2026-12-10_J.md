# CODE RESULT — 2026-12-10 · J 공급처 우선순위 사슬 (#411)

- 커밋: `c400569` (브랜치 `claude/kkotteueum-code-handoff-fa5062`, main 292da90 위로 rebase, push 안 함)
- D는 rebase 후 해시가 `8aeb23b`(기능) · `ea6fc48`(문서)로 바뀜. 내용은 그대로.

## ⚠ 배포 순서 (꼭 지킬 것)
1. **마이그레이션 먼저**: `docs/design/MIGRATION_supplier_code_chain_2026-12-10.sql`을 Supabase SQL 편집기에서 실행.
   - 컬럼 1개를 추가할 뿐 기존 데이터는 바뀌지 않음(`ADD COLUMN IF NOT EXISTS ... TEXT[] DEFAULT '{}'`).
   - `prisma db push`는 **쓰지 말 것**: 운영 DB와 schema.prisma가 달라서 diff에 DROP이 수십 개 나옴(db-push-guard로 확인함).
2. 그다음 J 커밋 배포. 컬럼 없이 배포하면 Product 조회가 모두 P2022 오류로 실패함(로컬 dev도 운영 DB를 쓰므로 같음).
3. 배포 후 백필 dry-run → Desktop 확인 → `--go --confirm`.

## 바뀐 것
- **저장**: `Product.supplier_code_chain` = `["DMM:18450868","DMM:51494509"]`처럼 순서를 지켜 저장. 첫 원소가 1순위.
  - `supplier_product_code` / `supplier_platform_code` = 지금 추적 중인 코드.
  - 사슬이 비어 있으면 지금처럼 코드 1개만 추적.
- **판정** `src/lib/products/supplier-chain.ts` (새 파일, I/O 없음):
  - 앞에서부터 보며 '공급사에서 끝남'(disposition의 `SUPPLIER_ENDED_STATUSES`: 판매종료·기간종료·not_on_sale·not_found)이 아닌 첫 코드를 추적함.
  - 일시 품절(qty 0)은 끝난 것이 아니므로 1순위에 그대로 머묾.
  - 조회 실패(unknown/error)가 있으면 바꾸지 않음(#260). 1순위가 다시 팔리면 1순위로 돌아감.
- **poller**:
  - 모든 상품의 사슬 전체를 플랫폼별로 같은 묶음 조회에 넣음. 이번 실측에서 코드 수는 395 → 399로 늘어남.
  - 추적 코드가 바뀌면 앱 DB만 갱신하고 이벤트를 남김: `SUPPLIER_CHAIN_FALLBACK`(예비로 넘어감) 또는 `SUPPLIER_CHAIN_RESTORED`(1순위로 복귀). 결과에 `chainSwitched` 추가.
  - **스토어 쓰기 0(#409).**
  - 사슬 전체가 끝나야 추적 코드가 '끝남' 상태로 남음 → 기존 disposition·source-gone 판정이 그대로 '공급사 품절 · 대체상품 찾기'로 보냄. 판정 로직은 바꾸지 않았고, disposition.ts는 상수 export만 추가함.
- **배지**:
  - 2순위 이하를 추적 중이면 파란 '예비 공급처로 전환됨(2순위)' 배지가 붙음.
  - 예비 공급가가 앱 공급가와 다르면 '· 마진 확인'이 붙고, 툴팁에 '공급가 A원 → B원'과 '스토어는 바뀌지 않아요'가 나옴.
  - 배지용 `chainRank`·`trackedSupplyPrice`·`appSupplierPrice`를 inventory-badges API에 추가함. write set 밖이지만 배지에 꼭 필요해서 최소한만 추가했음.
- **backfill-seller-codes.ts**:
  - 사슬 전체를 저장하고, 실시간 조회로 첫 번째 판매중 코드를 추적 코드로 둠.
  - 앱 코드가 사슬 안에 있으면 충돌이 아니라 '이동'으로 처리.
  - Q-SUP-2와 불멍가습기 충돌은 `ALIGN_TO_STORE`로 스토어 코드에 맞춤. SKIP은 해제했고 이벤트 `SUPPLIER_CODE_BACKFILL`을 남김.
  - 컬럼이 없어도 dry-run은 되지만 `--go`는 거부함.
- **apply-substitute-source**: 새 상품이 사슬 1순위가 되고 기존 코드는 뒤에 그대로 남음(되돌리기 가능). 미리보기에 `chain.from/to`를 보여 줌.

## 검증
- `npx tsc --noEmit` → 0.
- 판정 함수: 다섯 경우 모두 기대대로 나옴 — 1순위 끝남·2순위 판매중, 둘 다 끝남, 1순위 복귀, 1순위 조회 실패, 1순위 일시 품절.
- **백필 dry-run** (운영 읽기 전용, 컬럼 없는 상태): 이미 맞음 374 · 채우기/이동 16 · 사슬만 저장 1 · 충돌 0 · 모르는 접두 4 · 건너뜀 0. 코드 있는 상품은 377 → 391.
  - 사슬 8개 저장 예정이고, 그중 3개는 2순위를 추적함: 머플러 51494509 · 장우산 43294183 · 폴딩바스켓 36753075. §1-B 실측표와 일치.
  - 배변팬티: 둘 다 끝나서 1순위에 머묾 → 공급사 품절. 음쓰냉장고: 1순위 판매중. 실측표와 일치.
  - 맞춤 2건: 11431754363 OWC/WFNY571 → DMM/18407865, 11431754376 DMM/52104452 → DMM/41905975.
  - 샴푸캡 `DMM_29810698-TRHB2B_336188`: TRHB2B 조각은 버리고 DMM 1개만 남음(끝남) → 공급사 품절. K 명세대로.
  - 오너클랜: 이번에는 4개 중 1개(W82AF8B → 새 공급사 'MY')만 판매자 정보가 왔고 3개는 status=unknown. 오너클랜 조회가 불안정한 듯함. `--go` 직전 dry-run에서 다시 볼 것.
- 브라우저 확인은 못 함: 컬럼이 없어 로컬 dev가 Product를 조회할 수 없음. 마이그레이션 후 확인 필요.

## 남은 것 / 참고
- 사슬은 같은 플랫폼 코드만 담음. 파서가 `DMM_x-OWC_y`의 OWC 조각을 아직 버리기 때문. 플랫폼이 섞인 사슬은 K(파서 write set)에서 지원 예정이고, L이 만들 `DMM_…-OWC_…` 코드에도 필요함.
- 사슬 앞쪽 코드를 조회하지 못한 실행에서는 추적 코드를 바꾸지 않음. 그 상품은 한 번 더 '공급사 품절'로 남을 수 있지만 다음 조회에서 바로잡힘. 불확실할 때 바꾸지 않는 쪽을 택함.
- `src/components/products/SubstituteSourcePanel 2.tsx`(미추적, C1 패널과 같은 내용)는 여전히 건드리지 않음.

## Desktop 확인 요청
1. 마이그레이션 SQL 실행 → `SELECT count(*) FROM "Product" WHERE supplier_code_chain IS NULL` = 0인지 확인.
2. 배포 후 `npx tsx scripts/backfill-seller-codes.ts`(dry-run) 숫자를 위와 대조 → 대표님 GO → `--go --confirm`.
3. 다음 재고 점검 후 머플러·장우산·폴딩바스켓에 '예비 공급처로 전환됨(2순위)' 배지가 붙고 '공급사 품절'에서 빠지는지, 이벤트 `SUPPLIER_CHAIN_FALLBACK` 3건이 남는지 확인.
