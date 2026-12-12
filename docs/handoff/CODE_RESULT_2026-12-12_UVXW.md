# CODE RESULT — 2026-12-12 · U(+보강) · V · X · W

- 기준: main `9dc0111` → 브랜치 `claude/inventory-check-stock-badges-279542` (PR #2)
- 커밋: U `4199de4` · V `de7d4ae` · U 보강 `98508a7` · X `d760180` · W `a5b81e8`
- `npx tsc --noEmit` 0 (커밋마다). 네이버 PUT/POST 추가 없음, 디스코드 발송 추가 없음, 스토어 자동 쓰기 없음(#409).
- 참고: 처음엔 이 브랜치에서 T·P 보강도 만들었으나, 다른 세션 것이 main에 먼저 병합·검증돼(32a7762·4e1563f) **중복 커밋은 빼고** main 위에 다시 쌓았다. 이전 상태는 로컬 `backup/utpv-before-rebase`.

## 먼저 할 일 (Desktop) — 배포 전에 SQL
`docs/design/MIGRATION_inventory_snapshot_error_reason_2026-12-12.sql` → `inventory_snapshots.error_reason TEXT`(추가만).
**SQL 없이 배포하면 재고 점검의 스냅샷 저장(createMany)이 P2022로 실패한다.** 반드시 SQL → 배포.

## U. 재고 점검 시간 예산 + 오너클랜 분리 (P1)
- 파일: `src/lib/dome-inventory-poller.ts`, `src/lib/sources/source-adapter.ts`, `prisma/schema.prisma`
- 도매꾹·오너클랜을 **동시에** 조회, 오너클랜만 자기 예산 **20초**. 못 읽은 키는 이번 회차 `status 'error'` + `error_reason '[OWC] timeout 20s op=itemsByKeys'`, 다음 점검에서 다시 읽음. 늦게 온 결과는 버림.
- `error_reason`: `storableErrorReason()`이 Bearer·JWT·**토큰 지문(`tok=…`) 제거**, 200자. 단건 연결(pollSingleProduct)도 저장.

## U 보강 (§1-G)
- 파일: `src/lib/sources/ownerclan-adapter.ts`, `src/lib/option-stock-sync.ts`
- **전역 호출 줄**: 오너클랜으로 가는 모든 HTTP(인증 포함)가 한 줄로 — 동시 1, 시작 간격 ≥1.5초. 재고 점검·옵션 동기화·대체 검색·담기 모두 같은 어댑터라 자동 적용. (서버 인스턴스 단위. 인스턴스가 여러 개 뜨면 인스턴스끼리는 공유 안 됨.)
- **같은 토큰 401 = 제한**: 401 → 재발급 → 지문이 같고 또 401이면 5초 → 15초 쉬고 재시도(쉬는 동안 줄 전체가 멈춤). 그래도 401이면 `RateLimited` `owc-throttled: ...`로 포기 → 재고 점검은 이 사유를 error_reason에 저장.
- **회차당 401 3번이면 미룸**: 5분 안에 401로 끝난 호출이 3번이면 이후 호출은 바로 `owc-deferred`로 실패(시간 낭비 없음) → 5분 지나면 자동 해제.
- 옵션 동기화: 최근 재고 점검에서 판매종료/사라짐(`SUPPLIER_ENDED_STATUSES`, disposition.ts 재사용)인 상품은 건너뜀 → 결과 `skippedEnded`. 테스트 `option-stock-sync.test.ts` 통과.

## V. 오너클랜 실패 문구·재시도 (P2)
- 파일: 신규 `src/lib/sources/source-error-copy.ts`, `src/app/api/crawler/domemae/route.ts`, `src/app/api/crawler/stream/route.ts`, `src/app/crawl/page.tsx`, `src/components/products/SubstituteSourcePanel.tsx`
- 분류: 응답 지연 → '오너클랜 응답이 늦어요(30초 넘게 걸렸어요). 잠시 뒤 다시 불러오세요.' / 요청 몰림(owc-throttled·owc-deferred 포함) / 로그인 확인 / 상품 없음(재시도 버튼 없음) / 기타.
- 꽃 한 송이 담기: 오너클랜 실패면 **3초 뒤 1회 자동 재시도**('한 번 더 불러오는 중...') → 실패 시 문구 + **[다시 불러오기]** + '기술 사유 보기' 접기(토큰 지문 제거). 대량 담기: 쉬운 문구, 기술 사유는 툴팁.
- 대체상품 패널: 플랫폼별 실패 줄이 같은 문구 + [다시 불러오기] + 접기. (키워드 2개·35초는 그대로.)

## X. 발행 상품 status 일관성 (P2)
- 파일: 신규 `src/lib/products/published-status.ts`, `src/lib/products/import-naver.ts`, `src/app/api/products/link-naver/route.ts`, `src/app/api/naver/products/sync/route.ts`
- 한 규칙: `SALE→ACTIVE · OUTOFSTOCK→OUT_OF_STOCK · SUSPENSION→INACTIVE`, 그 밖의 스토어 상태는 손대지 않음.
- 원인 경로 전수: ① import-naver의 자체 매핑 → 공용 함수로 ② 매일 가져오기가 스토어 상태 변화를 **삭제 복구 건만** 반영 → 이제 모든 연결 상품의 상태 변화 반영(`storeStatusUpdated`) + 전체 정렬(`appStatusFixed`) ③ link-naver가 shell의 status를 그대로 복사 → 스토어 상태 기준 ④ 스토어 상태 동기화 버튼이 'ACTIVE→비활성' 한 방향만 고침 → 양방향(발행됐는데 DRAFT면 ACTIVE). 상품 등록·일괄 등록은 이미 ACTIVE로 저장.
- 운영 DB 읽기 전용 점검(12-12, dryRun): **고칠 행 0건**(Desktop이 가습기 1건 정정한 뒤). 분포: SALE/ACTIVE 384 · SUSPENSION/INACTIVE 5 · OUTOFSTOCK/OUT_OF_STOCK 4 · **PROHIBITION/ACTIVE 2**.
- 앱 DB만 바꿈, 스토어는 안 건드림.

## W. 모바일 카드 옵션 배지 (P3)
- 파일: `src/app/products/page.tsx`, `src/components/common/badge-priority.ts`, `src/components/products/InventoryBadge.tsx`
- 원인: 옵션 배지가 재고 배지 안에 붙어 하나의 넓은 레일 항목이 됨 → 좁은 카드 레일이 통째로 '+N' 뒤로 접음. 옵션 배지를 **별도 레일 항목**(우선순위 15 = 주문 취소 위험, 처분 권고 다음)으로 분리.
- **로컬 실측(운영 DB 읽기)**: 375px 모바일 카드 '귀여운 겨울 소이 앙고라 벙거지 모자'에 '옵션 품절 2개' 표시, 1024px 표에서도 행마다 1개(중복 없음), 콘솔 오류 0.

## Desktop 확인 요청 (SQL + 배포 후)
1. 다음 재고 점검 `cron_invocation_logs.duration_ms`가 50.6초보다 줄었는지, 오너클랜 행 `error_reason`(토큰 지문 없는지):
   `SELECT product_no, status, error_reason, polled_at FROM inventory_snapshots WHERE error_reason IS NOT NULL ORDER BY polled_at DESC LIMIT 20;`
2. error_reason에 `owc-throttled` / `owc-deferred` / `timeout 20s` 중 무엇이 찍히는지 → 제한기가 효과 있는지 판단 근거.
3. option-stock-sync 결과의 `skippedEnded`, `failed`(어제 21 → 줄었는지).
4. 꿀통 단건 오너클랜(느린 시간대): 자동 재시도 문구 → 실패 시 쉬운 문구·[다시 불러오기]·접기.
5. 휴대폰 폭 꽃밭 돌보기 카드에 '옵션 품절 N개'.
6. 내일 cron/daily 결과의 `storeStatusUpdated` / `appStatusFixed`.

## 미진행
- 브라우저 실측은 W만 함. U·U 보강·V·X는 tsc·단위·읽기 전용 DB 점검까지(새 칸이 운영에 없어서 재고 점검을 로컬로 돌리지 않음, 오너클랜 실패는 재현이 필요).
- 마진 일괄 재계산(D-MARGIN-1)·옛 부품 33개 삭제(D-CLEAN-1): 지시대로 손대지 않음.

## 결정 필요
- **D-STATUS-1** 스토어 `PROHIBITION`(판매금지) 2건이 앱에서 ACTIVE. 규칙에 넣을지(예: PROHIBITION→INACTIVE) 대표님 결정. 지금은 규칙 밖이라 그대로 둠.
- **D-OWC-BUDGET** 오너클랜 재고 예산 20초 + 호출 간격 1.5초면 오너클랜 키 6~7개를 한 번에 다 못 읽을 수 있음(키 묶음 조회가 실패해 하나씩 읽게 되면 1개당 ≥1.5초 + 응답 시간). error_reason에 timeout이 매번 찍히면 예산 25초로 올리거나 오너클랜 상품만 stock-alert-pm에서 따로 읽는 쪽 판단 필요.
- 전역 호출 줄은 서버 인스턴스 단위라 동시에 여러 요청이 다른 인스턴스로 가면 공유 안 됨. 그래도 401이 계속 나오면 DB 기반 잠금(추가 칸 필요) 검토.
