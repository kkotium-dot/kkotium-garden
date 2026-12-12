# CODE RESULT — 2026-12-12 · T 옵션 일부 품절 배지 연결

- 브랜치: `claude/ownerclan-option-stock-badges-849632` (main `42f9b34` 기준, push 안 함). 커밋 해시는 회신 참조.
- 근거: CODE_HANDOFF_2026-12-10 §1-E T, CODE_RESULT_2026-12-10_G '미진행' 1~3.

## ⚠ 병합 전 필수 (Desktop)
1. `docs/design/OPTION_STOCK_SNAPSHOT_2026-12-12.md` §1 SQL을 **배포보다 먼저** 적용: `ALTER TABLE public.inventory_snapshots ADD COLUMN IF NOT EXISTS option_stock JSONB NULL;`
   - 이유: Prisma가 select 없이 읽거나 create 하는 inventorySnapshot 호출(재고 점검의 create 포함)이 새 칸을 함께 요청한다. 칸 없이 배포하면 **재고 점검 크론이 실패**한다.
2. §2 확인 쿼리로 `option_stock | jsonb | YES` 확인.

## 수정 파일
| 파일 | 내용 |
|---|---|
| prisma/schema.prisma | InventorySnapshot `optionStock Json? @map("option_stock")` (추가만) |
| docs/design/OPTION_STOCK_SNAPSHOT_2026-12-12.md | 신규: SQL·확인 쿼리·저장 형식·크론 규칙·화면 연결 |
| src/lib/option-stock-sync.ts | 신규: 회전 큐(planOptionStockQueue)·저장 형식 파서·syncOptionStock |
| src/lib/option-stock-sync.test.ts | 신규: 회전 순서·파서 단위 확인 |
| src/app/api/cron/option-stock-sync/route.ts | 신규 크론(CRON_SECRET, withCronLogging, maxDuration 60) |
| vercel.json | `30 18 * * *`(03:30 KST) 크론 추가 — 다른 크론(23·0·11·12·15시 UTC)과 안 겹침 |
| src/app/api/products/inventory-badges/route.ts | 응답에 `optionStock`(최근 7일, 실패 기록 제외, 지금 추적 중인 코드의 기록만) |
| src/components/products/InventoryBadge.tsx | `inv.optionStock`을 기본값으로 읽음(모든 호출부 자동 표시), `OptionSoldOutBadge` export |
| src/app/products/page.tsx | 상세 패널: 옵션 배지 클릭 → 대체상품 찾기(SubstituteSourcePanel) |
| src/app/products/out-of-stock/page.tsx | 대기함 새 그룹 '옵션 일부 품절 · 대체상품 찾기'(일괄 반영 없음) + 모든 행에 옵션 배지 |

## 동작
- 크론: 발행 상품 + 공급처 코드 + 최근 14일 스냅샷 있는 상품 → ① 처음 ② 옵션 2개 이상·지난 실패(오래된 순) ③ 옵션 0~1개는 7일마다. 20시간 안에 읽은 건 건너뜀.
- 속도: 동시 4, 도매꾹 시작 간격 350ms(분당 약 170), 오너클랜 1.2초, 1건 8초 제한, 42초 이후 새 조회 시작 안 함 → 50초 안 종료. 남은 상품은 다음 날 큐 앞쪽.
- 저장: 그날 최신 스냅샷 행에 덧붙임(새 행 없음 → 품절 지속일·공급처 단절 계산 무영향). 실패도 error와 함께 기록(회전이 넘어가도록).
- 추적 코드가 바뀌면(J 예비 공급처 전환) 이전 옵션 기록은 버리고 새 코드를 최우선으로 읽음.
- 화면: 꽃밭 돌보기 목록·모바일 카드·상세 패널 모두 '옵션 품절 N개'(툴팁에 옵션 이름). 대기함은 다른 처분 권고가 없는 발행 상품 중 옵션 일부 품절을 새 그룹으로 모음.
- #409: 스토어 쓰기 없음, 디스코드 없음, 일괄 반영 버튼 없음.

## 검증
- `npx tsc --noEmit` → 0.
- `npx tsx src/lib/option-stock-sync.test.ts` → 통과(회전 순서 8가지 경우, 파서).
- **못 한 것**: 운영 DB 읽기·실제 공급사 조회 실측. 이 세션에서 운영 DB 직접 조회가 권한상 막혀(자동 모드 차단) 옵션 있는 발행 상품 수·실제 일부 품절 건수를 확인하지 못함. 배포 후 Desktop 실측 필요.

## Desktop 확인 요청 (배포 후)
1. 수동 실행: `curl -H "Authorization: Bearer $CRON_SECRET" https://kkotium-garden.vercel.app/api/cron/option-stock-sync` → `read`·`failed`·`leftForTomorrow`·`errors` 확인, `durationMs` < 55000.
2. DB: `SELECT count(*) FROM inventory_snapshots WHERE option_stock IS NOT NULL;`가 `read + failed`만큼 늘었는지.
3. `/api/products/inventory-badges`에 optionStock이 붙은 상품 수. 일부 품절이 있으면 꽃밭 돌보기 배지·상세 패널 버튼·대기함 그룹 화면 확인. 지금 일부 품절 상품이 0개면(G 실측 때 0개) 배지가 안 보이는 게 정상.
4. 다음 날 03:30 KST 크론이 실제로 불렸는지 cron_invocation_log.

## 미진행 / 결정 필요
- 오너클랜 옵션 이름: 어댑터가 optionAttributes를 받아 오는지 운영 응답으로 확인 필요(G 미진행 항목 유지). 이름이 비면 툴팁에 '(이름 없는 옵션)'.
- 옵션 0~1개 상품도 7일마다 1번 읽는다(앱의 옵션 칸이 비어 있어도 공급사엔 옵션이 있을 수 있어서). '앱에 옵션 정보가 있는 상품만'으로 더 좁힐지는 첫 실행 결과(candidates·due) 보고 결정 제안.
