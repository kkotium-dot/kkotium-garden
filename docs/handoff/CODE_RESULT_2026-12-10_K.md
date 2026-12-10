# CODE RESULT — 2026-12-10 · K 폐쇄·구형 공급처 → '공급처 교체 필요'

- 커밋: `2ae9724` (브랜치 `claude/kkotteueum-code-handoff-fa5062`, J `c400569` 위, push 안 함)
- **배포 순서는 J와 같음**: J 마이그레이션 SQL을 먼저 실행한 뒤 배포.

## 바뀐 것
- **seller-code-parse.ts**
  - `CLOSED_PLATFORMS = {TRHB2B, DOMEPARTNER}`와 `isClosedSourceCode()`를 추가함. 판매자코드에 지원 플랫폼(DMM/OWC) 코드가 하나도 없고 폐쇄 공급처만 있으면 true.
  - 파서가 `chain`을 돌려줌: 플랫폼이 섞인 사슬(`DMM_1-OWC_WAB1234` → `[DMM:1, OWC:WAB1234]`)도 순서대로 담고, 폐쇄 공급처 조각은 뺌(`closedPlatforms`에만 기록).
  - J 문서에서 'K에서 지원 예정'이라고 했던 부분. L이 만들 표준 코드도 이 파서로 읽힘.
  - 기존 필드(platform / supplierProductCode / extraCodes)는 DB에 저장된 판매자코드 380개 전부에서 이전과 같음(diff 0).
- **disposition.ts**
  - 발행 상품이면서 `closedSource`면 → `RESOURCE` + `reason: 'closedSource'`. 미발행이면 권고 없음.
  - 조치는 '공급사 품절 · 대체상품 찾기'와 같아서 대기함 같은 그룹에 들어감. 나머지 판정은 바꾸지 않음.
- **disposition.strings.ko.json**: `closedSource` 문구 — '공급처 폐쇄 · 다른 공급사로 교체'와 툴팁(문 닫음 → 대체상품 찾기 → 판매자코드를 새 코드로 바꿔 스토어 반영).
  - 키를 소문자로 둔 이유: 대문자 키는 action 키로 보는 T-13 테스트를 깨지 않으려고.
- **신호 연결** (write set 밖, 꼭 필요한 최소만):
  - 이 상품들은 공급사 코드가 없어 재고 점검을 하지 않고 스냅샷도 없음. 그래서:
  - `disposition-load.ts`(서버 집계): sellerProductCode로 `closedSource`를 계산함.
  - `inventory-badges` API: 코드 없는 발행 상품 중 폐쇄 공급처인 것에 합성 항목(`sourceGone: true, status 'closed_source', closedSource: true`)을 넣음. 그래서 상품 화면·품절 페이지·꼬띠 위젯 등 기존 사용처를 고치지 않아도 모두 RESOURCE가 됨.
  - `InventoryBadge`: closedSource일 때 폐쇄 문구를 씀.
  - 참고: 품절 페이지와 꼬띠 위젯은 `closedSource`를 넘기지 않아 일반 RESOURCE 문구('공급사 품절 · 대체상품 찾기')로 보임. 같은 조치라 그대로 둠.
- **backfill-seller-codes.ts**: 파서의 `chain`(플랫폼 혼합)을 그대로 씀. 현재 데이터 기준 dry-run 결과는 J와 같음(혼합 사슬 0건).

## 검증
- `npx tsc --noEmit` → 0. 기존 테스트 통과: surfaceRules 10, source-gone-pure 6.
- 파서 사례: 샴푸캡 `DMM_29810698-TRHB2B_336188` → DMM 1개(폐쇄 아님, J 사슬로 추적), `DMM_12345678-OWC_WFAB123` → 2플랫폼 사슬, `domepartner105850` → 폐쇄.
- **운영 서버 판정(읽기 전용, disposition-load)**: 416개 중 RESOURCE 217 → **221**. closedSource는 정확히 4개 — 10336604654 쿨토시, 10331893508 여름잠옷, 10330939216 도어스토퍼(TRHB2B), 10332856733 캠핑 바스켓(도매파트너). 샴푸캡은 해당 없음.
- 브라우저 확인은 못 함: J 컬럼이 없어 로컬 dev에서 Product 조회가 실패함. 마이그레이션 후 확인 필요.

## Desktop 확인 요청
- 배포 후 대기함 '공급사 품절 · 대체상품 찾기'가 4개 늘었는지, 그 4개 배지가 '공급처 폐쇄 · 다른 공급사로 교체'로 보이는지 확인.
- 4개 모두 공급사가 'UNASSIGNED(공급사 확인 필요)'임. 대체상품 찾기는 L(다중 플랫폼 검색) 후에 하는 것을 권장.
