# Claude Code 인계 — 2026-12-10 (Desktop → Code, 통합본)

> 이 문서가 Code 레인의 **단일 작업 지시서**다. 이전 `CODE_HANDOFF_2026-12-09.md`는 배경 참고용(내용은 여기로 통합).
> 착수 전: `docs/plan/WORK_SCHEDULE_BOARD.md` → `docs/handoff/CURRENT.md` → `docs/DOMAIN_FACTS.md` · `CLAUDE.md` → `docs/plan/PRINCIPLES_LEARNED.md` #397~#407.
> 핑퐁 규칙: `docs/plan/PING_PONG_PROTOCOL.md` §1-A(2026-12-10 개정). **코드 작성·커밋은 Code, 실측 검증·운영 데이터·문서 학습은 Desktop.**

## 0. 공통 규칙
- 네이버 PUT/POST 실행 금지(미리보기 dryRun까지만). 디스코드 실발송 금지. 테스트 데이터는 같은 세션 원복.
- JSX 이모지 금지(Lucide), 주석·타입 리터럴 영어, `new PrismaClient()` 금지, 커밋 전 `npx tsc --noEmit` 0.
- route 파일에서 핸들러 외 export 금지(#404). KST는 시각 +9h(#402). 외부 API 결과 0이면 원시 응답 확인(#406).
- 판정 재발명 금지: disposition.ts / source-gone.ts / sales-assets.ts / lifecycle.ts 재사용.
- 각 작업 끝에 결과 문서 `docs/handoff/CODE_RESULT_2026-12-10_<작업>.md`(커밋 해시·수정 파일·검증 방법) + 채팅 4항목([완료][미진행][다음][병렬]).
- 배포 후 화면 실측은 Desktop이 한다(Code는 tsc·빌드·단위 확인까지).

## 1. 작업 목록 (우선순위 순)

### C1. '대체상품 찾기' 화면 — P1 (대표님 핵심 방향)
- 배경: 공급사에서 사라진 상품은 목록에서 지우지 않는다. 같은 상품을 파는 다른 공급처로 교체 → 스토어 반영(D-SOURCE-1).
- 서버 API(완료, 수정 금지): `GET /api/products/{id}/substitute-sources`(후보 최대 6, 8초 내외) · `POST /api/products/{id}/apply-substitute-source {productNo, dryRun}`(dryRun 기본, 응답 plan.from/to·grossMarginPct·nextSteps).
- 화면: 처분 결정 대기함(`src/app/products/out-of-stock/page.tsx`) '공급사 품절 · 대체상품 찾기' 행 → [대체상품 찾기] 버튼 → 사이드패널
  1) 열자마자 후보 조회(로딩 표시) 2) 후보 카드: 썸네일·상품명·공급가·예상 마진%(음수 빨강)·재고·판매자·유사도·[도매꾹에서 보기] 3) 카드 선택 → 미리보기 → [교체 확정](dryRun:false)
  4) 확정 후 nextSteps 체크리스트 + [씨앗심기에서 스토어 반영] 버튼(`/products/new?edit={id}`) 5) 후보 0개: 도매매 상품번호 직접 입력칸 → 같은 apply API
  6) 교체 전 경고(리서치 근거): 같은 카테고리·상품명 핵심 키워드 유지·대표이미지 급변경 금지.
- write set: `src/app/products/out-of-stock/page.tsx`, 신규 `src/components/products/SubstituteSourcePanel.tsx`.
- 완료 기준: 실제 상품 1개로 후보 표시 → 미리보기까지(확정은 Desktop이 대표님 확인 후).

### C2. 꽃밭 돌보기 정리 — P2 (C1과 다른 파일, 병렬 가능)
- '판매중지' 탭 이름 → '재활성화 필요'(실제 필터가 품절·비활성·30일 무판매 혼합, `src/lib/daily-slots.ts:140`).
- 필터 칩 2줄: 네이버 상태(판매중/품절/판매중지/판매금지 = `naver_status_type`) · 공급처 상태(정상/공급사 품절/공급사 확인 필요). 새 판정 금지.
- 문구 정리: 배지 툴팁 이모지 제거(JSX 이모지 금지 위반), '재입고 일정' 표현 → 도메인에 맞게('공급사 재고 복구').
- write set: `src/app/products/page.tsx`, `src/lib/products/kkotti-zombie-voice*`(문구 파일).

### E. '네이버 상품 가져오기' 매일 자동화 — P2
- 목적: 스토어에 새로 올린 상품(엑셀·스토어센터)이 다음 날 자동으로 앱에 연결. 판매자상품코드 = 앱 SKU면 기존 초안에 자동 연결(이미 있는 import 로직 재사용).
- 방법: 기존 `/api/cron/daily`에 단계 추가(새 크론 수 늘리지 않기) — 네이버 상품 목록(POST /v1/products/search, 읽기)에서 앱에 없는 원상품번호만 import 로직으로 처리. 네이버 쓰기 없음.
- 미아 표시: 네이버 목록에 없는 원상품번호를 가진 앱 상품은 `naver_status_type='DELETED'`로 표시(기존 컬럼, 새 컬럼 금지). 다시 나타나면 실제 상태로 복구.
- 주의: cron/daily는 12-10에 상품당 네이버 호출 395회로 60초 타임아웃이 났다(Desktop 핫픽스 46f6df7로 그 루프는 자동 품절이 켜졌을 때만 실행). 상품 목록 조회는 묶음 검색(POST /v1/products/search, 페이지당 다수)만 사용하고, 시간 예산 체크·신규 0이면 즉시 종료. 성공 기록이 아니라 늘어난 건수를 응답에 담기(#398).
- write set: `src/app/api/cron/daily/route.ts`, `src/app/api/products/import/route.ts`(공용 함수로 분리 시 `src/lib/products/import-naver.ts` 신규).

### F. 가져온 상품 공급가 자동 채우기 — P2
- 현황: 가져온 상품 대부분 supplierPrice 0 → '공급가 미입력', 마진 계산 불가.
- 방법: 재고 점검(`src/lib/dome-inventory-poller.ts`)이 이미 받는 `snapshot.supplierPrice`로, **supplierPrice가 0/NULL인 상품만** 채움(운영자가 입력한 값은 절대 덮지 않음). 마진 필드는 기존 마진 계산 함수 재사용(새 공식 금지 — 먼저 grep).
- 소유권: 이 작업부터 poller 파일은 Code 레인 소유(Desktop은 손대지 않음).
- write set: `src/lib/dome-inventory-poller.ts`.

### D. 꿀통 창고 미발행 정리 + '미아 상품' — P3 (대표님 규칙 12-10)
- 체크박스 선택 → [네이버 상품과 연결] / [선택 삭제].
- 연결: `POST /api/products/link-naver {draftId, naverProductId, prefer:'naver', dryRun}` (기본 prefer=naver = 스토어에 올라간 정보 기준, 대표님 D-LINK-2). 후보는 이름 유사한 NAVER- 상품 3개 제시 → 미리보기(keep/takeFromDraft/deletes) → 확인.
- 삭제 규칙(대표님 12-10):
  - 공급사에서 사라진 상품은 **절대 목록에서 없애지 않는다**(대체상품 찾기로).
  - 삭제 대상은 **스토어에 없는데 앱에만 있는 '미아 상품'**: ① 스토어에서 삭제돼 네이버 목록에 없는 상품(E 작업이 `naver_status_type='DELETED'`로 표시) ② 오래된 미발행 초안. 꿀통 창고에 '미아 상품' 묶음으로 보여주고 '정리 제안' 배지.
  - 대표님이 직접 삭제 가능. **삭제 시 확인창 한 번 더**(상품명·이유 표시, "삭제하면 되돌릴 수 없어요"). 발행 상품(스토어에 있음)은 삭제 버튼 비활성.
- write set: `src/app/crawl/page.tsx`(미발행 목록), 신규 `src/components/products/LinkNaverDialog.tsx`.

### A. #74 다축 옵션 저장 — P3
- 옵션명 2개 이상 조합형이 저장 안 됨(buildOptionsPayload 단일축 전제, 서버 mapCrawlOptions도 단일축).
- write set: `src/app/products/new/page.tsx`(옵션 빌더 부분), `src/lib/sources/crawl-option-mapper.ts`.

### B. 스튜디오 2-B — A 다음(같은 대형 파일 회피)
- 배경 문서: `docs/design/STUDIO_STEP2_DETAIL_DESIGN*.md` §6~7.
- write set: `src/app/studio/**`, `src/components/studio/**`.

### G. 옵션 일부 품절 감지(앱 표시만) — P2 (대표님 12-10)
- 옵션 안의 일부 상품이 품절돼도 앱이 알아야 한다. 도매꾹 getItemView의 selectOpt(옵션별 재고)·오너클랜 options[].quantity로 옵션별 재고를 읽어 '옵션 품절 N개' 배지·상세 표시.
- **스토어 자동 변경 금지**(#409). 표시와 대체상품 찾기 연결까지만.
- write set: 신규 `src/lib/sources/option-stock.ts`, 배지 표시는 `src/components/products/InventoryBadge.tsx`(F와 파일 다름).

### H. 오너클랜 공급사 동등 지원 — P2 (대표님 12-10: 오너클랜 상품도 스토어에 있음)
- 현황(DB 12-10): 오너클랜 연결 상품 4개(공급사 지정 1·미지정 3), 공급처 코드 형식을 못 읽은 발행 상품 16개.
- 할 일: ① 네이버 판매자코드 형식 전수 확인 후 오너클랜 코드 파싱 보강(seller-code-parse.ts) ② 오너클랜 상품의 공급사 자동 매칭(오너클랜 GraphQL 상품 정보에서 공급사 식별값 확인 — 없으면 '오너클랜' 단일 공급사로 연결) ③ 대체상품 찾기에 오너클랜 검색 추가(어댑터 searchItems 구현 여부 확인, 프로젝트 문서·오너클랜 셀러 매뉴얼 근거)
- write set: `src/lib/products/seller-code-parse.ts`, `src/lib/sources/ownerclan-adapter.ts`, `src/lib/sources/substitute-finder.ts`(플랫폼 분기), `src/lib/suppliers/auto-assign.ts`.

### I. 자동 스토어 쓰기 경로 제거 — P1 (#409)
- `src/app/api/cron/daily/route.ts` 0단계 자동 품절(PUT) 코드를 삭제하고 '네이버 재고 0 후보' 읽기 전용 목록으로만 남기거나 제거.
- 자동 발주확인(C-10)은 **D-AUTO-1 대표님 답 전까지 손대지 않는다**(현재 동작 유지). 답이 '끄기'면 알림 + 앱에서 원클릭 확인으로 전환.
- write set: `src/app/api/cron/daily/route.ts`(E 작업과 같은 파일 → E와 같은 커밋 묶음으로 순차 진행).

## 2. 의존성
| 작업 | 선행 | 병렬 가능 |
|---|---|---|
| C1 | 없음(API 완료) | C2·E·F·D·A |
| C2 | 없음 | C1·E·F·D·A |
| E | 없음 | 전부 |
| F | 없음 | 전부(poller는 F만 수정) |
| D | 없음(API 완료) | 전부 |
| A | 없음 | C1·C2·E·F·D |
| B | A(대형 파일·레인 집중) | C1·C2·E·F·D |
| G | 없음 | 전부(InventoryBadge는 G만) |
| H | 없음 | C1·C2·E·F·D·A (substitute-finder는 H만) |
| I | E와 같은 파일 → E 직후 | E 외 전부 |

## 3. Desktop이 하는 일(Code는 하지 않음)
- 12/10 09시 점검 후 도매꾹 삭제 184건이 대기함에 합류했는지 DB·화면 실측.
- Code 커밋마다 운영 화면·DB 실측 검증, 문제 시 결과 문서에 반려 사유.
- 네이버 쓰기가 필요한 실제 교체·반영은 대표님 확인 후 Desktop이 미리보기 → GO 안내.
- 원칙·학습 문서, PENDING_DECISIONS, 프로젝트 지식 갱신.
