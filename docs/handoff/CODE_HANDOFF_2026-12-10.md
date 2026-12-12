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

### H. 오너클랜 공급사 동등 지원 + 판매자코드 해석 보강 — P1로 상향 (대표님 12-10 17:28)
**실측 근거 (12-10 17:30, 스토어 판매자코드 읽기 전용 조회 393건, /api/naver/products/search?debug=1)**
- 현재 parseSellerManagementCode가 읽는 코드 377건, 못 읽는 코드 16건. 16건 원문:
  - 도매꾹 두 번호형 7건: `DMM_18450868_51494509` `DMM_31763951_61533847` `DMM_45959564_48003082` `DMM_40042507_43294183` `DMM_62453385_63297915` `DMM_36443981-36753075` `DMM_29810698-TRHB2B_336188`
  - 오너클랜 2건: `OWC_ WFIW2PG-WFIW2R4`(공백 + 코드 2개) · `카키 : W82AF8B | 화이트 : W7C6CAC`(옵션별 코드)
  - 도매꾹 다른 표기 4건: `DOMEME_33400270` `dmgg43339064` `dmgg23320667` `dmgg46154334`
  - 미확인 공급처 3건: `domepartner105850` `TRHB2B_272011` `TRHB2B_60510` (대표님 확인 대기 Q-SUP-1)
- 오너클랜 코드 형식 = `W` + 영숫자 6자리(예 WFIZ1DF, W82AF8B). 접두 표기는 `OWC-` `OWC_` `ONCL_` 혼재.
- 스토어 오너클랜 상품 7개: WFIZ1DF · WFOGZEH · WFIW2PG(+WFIW2R4) · WFPK5M7 · WFMSPM8 · W82AF8B(+W7C6CAC) · (아래 충돌 1건)
- **충돌 1건**: 네이버 11431754363(LED 차량용가습기) — 스토어 코드 `DMM_18407865`, 앱은 OWC/WFNY571. 대표님 확인 전 자동 수정 금지(Q-SUP-2).

**할 일**
1. seller-code-parse.ts 보강: 공백 제거 · 대소문자 무시 · 별칭 표(OWC/ONCL→OWC, DMM/DOMEME/DMGG→DMM) · 두 번호형은 첫 번호=상품번호, 나머지는 `extraCodes[]` · 오너클랜 `W[A-Z0-9]{6}` 패턴을 문자열 어디서든 추출(옵션별 코드는 전부 extraCodes) · 미확인 접두(TRHB2B, domepartner)는 platform 원문 보존(추측 매핑 금지).
2. 해석 결과로 Product.supplier_platform_code/supplier_product_code 백필 스크립트(dryRun 기본, 변경 전후 건수 출력, 충돌 건은 건너뛰고 목록 출력).
3. 오너클랜 공급사 자동 지정: 오너클랜 상품 정보(GraphQL)에 공급사 식별값이 있으면 사용, 없으면 '오너클랜' 단일 공급사로 연결. auto-assign.ts에 OWC 분기.
4. 오너클랜 재고 점검이 백필된 7개를 실제로 도는지 확인(dome-inventory-poller는 F 작업 소유 — 플랫폼 분기만 F와 조율).
5. 대체상품 찾기에 오너클랜 검색 추가(ownerclan-adapter searchItems 구현 여부 확인 후).
- write set: `src/lib/products/seller-code-parse.ts`, `src/lib/sources/ownerclan-adapter.ts`, `src/lib/sources/substitute-finder.ts`, `src/lib/suppliers/auto-assign.ts`, 신규 `scripts/backfill-seller-codes.ts`.

### I. 자동 스토어 쓰기 경로 제거 — P1 (#409)
- `src/app/api/cron/daily/route.ts` 0단계 자동 품절(PUT) 코드를 삭제하고 '네이버 재고 0 후보' 읽기 전용 목록으로만 남기거나 제거.
- 자동 발주확인(C-10): **D-AUTO-1 확정(12-10) = 끈다.** 크론에서 confirm POST 제거 → '발주확인 대기 N건' 디스코드 알림 문구에 포함(발송은 기존 크론 알림 경로 그대로, 수동 실행 금지) → 주문 화면에 '발주확인' 원클릭 버튼(선택 주문만, 확인 모달에 공급사 품절 여부 표시, dryRun 미리보기 후 실행). 기존 /api/naver/orders/confirm 재사용.
- write set 추가: `src/app/orders/page.tsx`(주문 화면 버튼).
- write set: `src/app/api/cron/daily/route.ts`(E 작업과 같은 파일 → E와 같은 커밋 묶음으로 순차 진행).

## 1-B. 12-10 22:52 대표님 지시 반영 (추가 작업 J·K·L)

### 대표님 판매자코드 법칙 (확정 · DOMAIN_FACTS §판매자코드)
- `<공급사약자>_<코드1>-<코드2>-...` = **우선순위 사슬.** 코드1이 우선, 코드1이 공급사에서 없어지면 `-`(또는 `_`) 뒤 코드2로 대체. 모든 공급사에 같은 법칙.
- `WF…`(W+영숫자 6자리) = 오너클랜. 숫자만 있는 코드(접두 없음·dmgg·DOMEME) = 도매꾹/도매매 기준으로 조회해 상품명이 확실히 맞으면 맞춘다.
- `TRHB2B` = 트렌드헌터B2B(사이트 폐쇄) → **공급처 교체 필요.** `domepartner` = 도매파트너(코드 규칙 이전 상품) → **공급처 교체 + 판매자코드 재작성 필요.**

### 실측 근거 (12-10 23시, 도매꾹 getItemView 읽기 전용)
| 네이버 | 사슬 | 코드1 | 코드2 |
|---|---|---|---|
| 11477814436 머플러 | DMM_18450868_51494509 | 없어짐(code 40) | 판매중 '울 슬림 타이 머플러' |
| 10523252898 장우산 | DMM_40042507_43294183 | 없어짐 | 판매중 '파스텔 거꾸로 우산' |
| 10416437891 폴딩바스켓 | DMM_36443981-36753075 | 없어짐 | 판매중 '폴딩 바스켓 테이블' |
| 10529755324 배변팬티 | DMM_45959564_48003082 | 없어짐 | 없어짐 |
| 10398226177 음쓰냉장고 | DMM_62453385_63297915 | 판매중 '탁상 휴지통' | 판매중 '음식물 쓰레기통' |
| 10333188029 샴푸캡 | DMM_29810698-TRHB2B_336188 | 없어짐 | 트렌드헌터(폐쇄) |
→ **코드1만 추적하면 판매 가능한 상품 3개를 '공급사 품절'로 잘못 알린다.** 사슬 추적이 필수.
- 숫자 코드 확인: 33400270 토퍼·43339064 힙색·23320667 쿨팬츠·63546935 고블렛 = 판매중·상품명 일치. 46154334 바라클라바 = 없어짐(공급사 품절로 정상 표시).
- Q-SUP-2 해소: 11431754363 LED 차량용가습기 → 스토어 코드 DMM 18407865 판매중·'LED가습기' 일치 → **DMM/18407865로 맞춤.**
- 충돌 해소: 11431754376 불멍가습기 → 스토어 DMM 41905975 판매중·'불멍 물멍 가습기' 일치, 앱 52104452는 없어짐 → **DMM/41905975로 맞춤.**

### J. 공급처 우선순위 사슬 — P1 (backfill GO 전에 선행)
1. 저장: Product에 `supplier_code_chain`(text[] 또는 jsonb, 순서 보존) 추가 — prisma migration. 첫 원소 = 대표님이 정한 1순위. `supplier_product_code` = **현재 추적 중인 코드**(사슬 중 앞에서부터 첫 번째 판매중).
2. 재고 점검(poller): 사슬 전체를 묶음 조회(같은 플랫폼끼리 batch) → 현재 코드가 내려가면 다음 판매중 코드로 **앱 내부 추적만** 넘기고 productEvent `SUPPLIER_CHAIN_FALLBACK` 기록 + 배지 '예비 공급처로 전환됨(2순위)'. 사슬 전부 내려가야 비로소 '공급사 품절' → RESOURCE.
   - 1순위가 다시 판매중이 되면 1순위로 복귀(이벤트 기록).
   - **스토어는 건드리지 않는다(#409).** 공급가가 달라져 마진이 바뀌면 배지에 표시만.
3. disposition.ts/source-gone.ts: '사슬 전체 단절'일 때만 sourceGone. 판정 재발명 금지 — 입력만 사슬 기준으로.
4. backfill-seller-codes.ts: 사슬 전체 저장 + 추적 코드 = 첫 판매중. Q-SUP-2·충돌 2건은 위 결론대로 스토어 코드로 맞추는 분기 추가(SKIP 해제). 이후 Desktop이 dry-run 확인 → 대표님 GO는 받음(12-10 22:52 '확실하면 맞추는 것으로 진행').
5. 대체상품 적용(apply-substitute-source): 새 공급처를 사슬 1순위로 넣고 기존 코드는 뒤로 보존(되돌리기 가능).
- write set: prisma/schema.prisma(+migration), src/lib/dome-inventory-poller.ts, src/lib/products/disposition.ts(입력부만), scripts/backfill-seller-codes.ts, src/app/api/products/[id]/apply-substitute-source/route.ts, src/components/products/InventoryBadge.tsx

### K. 폐쇄·구형 공급처 상품 → '공급처 교체 필요' — P1
- 대상: 플랫폼 TRHB2B 3개(10336604654·10331893508·10330939216), DOMEPARTNER 1개(10332856733). 사슬 안의 TRHB2B 조각(샴푸캡)은 '폐쇄 공급처'로 간주해 건너뜀.
- 처리: 별칭 표에 `CLOSED_PLATFORMS = {TRHB2B, DOMEPARTNER}` 추가 → disposition에서 발행 상품이면 RESOURCE(사유 문구 '공급처가 문을 닫았어요 · 다른 공급사로 교체'). 대기함 '공급사 품절 · 대체상품 찾기' 그룹에 합류.
- write set: src/lib/products/seller-code-parse.ts, src/lib/products/disposition.ts, disposition.strings.ko.json — J와 disposition.ts가 겹치므로 **J 다음 같은 레인에서 순차.**

### L. 대체상품 찾기 여러 플랫폼 + 판매자코드 자동 작성 — P2 (H 결과 '미진행' 후속)
- substitute-sources / apply-substitute-source 라우트를 H에서 만든 다중 플랫폼 검색 함수로 확장(도매꾹+오너클랜 동시, 결과에 플랫폼 배지).
- 교체 시 스토어에 넣을 **표준 판매자코드 문자열**을 미리보기로 생성(예: `DMM_12345678-OWC_WFAB123`) → 씨앗심기 편집 화면의 판매자코드 칸에 채워 두기만(스토어 반영은 대표님 동기화).
- write set: src/app/api/products/[id]/substitute-sources/route.ts, apply-substitute-source/route.ts(J 이후), src/components/products/SubstituteSourcePanel.tsx

### M. 대기함 다듬기 — P3 (Desktop 실측 12-11)
- 처분 결정 대기함 행에 '대체상품 찾기'가 배지와 버튼으로 두 번 보임 → 배지는 사유(공급사 품절 / 공급처 폐쇄 / 판매종료)로, 버튼만 '대체상품 찾기'.
- 폐쇄 공급처(K) 사유 문구를 대기함·꼬띠 위젯에도 노출.
- write set: src/app/products/out-of-stock/page.tsx

### L 보강 (D-CODE-1 확정)
- 판매자코드 미리 작성 형식: 같은 공급사 사슬 `DMM_a-b`, 다른 공급사 섞이면 조각마다 약자 `DMM_a-OWC_Wxxxxxx`. 옵션별 공급처는 메인 코드 대신 네이버 옵션별 판매자관리코드(sellerManagerCode) 칸 값으로 제안(G 옵션 재고와 연결).

## 1-C. 12-11 21시 Desktop 검증 후 추가 (N·O)

### N. 오너클랜 운영 실패 근본원인 — P1 (Desktop 실측 12-11)
- 증상: 운영 재고 점검(00:51·12:06 UTC)에서 오너클랜 6개 전부 status unknown, qty -1. 운영 substitute-sources도 오너클랜 후보 0·errors [] (3.4초 만에 끝남 = 바로 실패).
- 대조: 같은 코드·같은 DB 자격증명으로 **대표님 Mac에서는 getInventory 6개 전부 정상**(5~8초: 판매중 4·품절 2). → 코드 로직이 아니라 운영 환경(Vercel icn1)에서만 실패.
- 가설(확인 전): ① 오너클랜 API가 허용 IP만 받음(Vercel IP 미등록) ② 인증 응답 지연·타임아웃 ③ 운영 CREDENTIAL_ENCRYPTION_KEY 값 불일치. Hobby 로그 1시간 보관이라 아직 원문 오류 못 봄.
- 할 일: (1) ownerclan-adapter의 catch가 오류를 삼켜 'unknown'만 남기는 곳 전수 → 스냅샷 status 'error' + 결과 errors[]에 오류 종류·HTTP 상태·본문 앞 200자(비밀값 제외) 기록. substitute-finder도 플랫폼별 실패를 errors에 올림. (2) 읽기 전용 진단 라우트 `GET /api/debug/ownerclan-doctor`(naver-doctor 형식): 자격증명 복호화 성공 여부 · 인증 HTTP 상태/본문 앞부분 · 1건 조회 결과 · 소요시간 · 서버 리전. 키·토큰·비밀번호는 절대 출력 금지.
- write set: src/lib/sources/ownerclan-adapter.ts, src/lib/sources/substitute-finder.ts, 신규 src/app/api/debug/ownerclan-doctor/route.ts

### N2. 오너클랜 대체상품 검색 속도 — P2 (Code 제안 승인 + 보강)
- 승인: 오너클랜 키워드 최대 2개(앞 3단어 · 긴 단어 3개), 요청 사이 1.2초 간격, 오너클랜 전체 예산 15초(도매꾹과 병렬).
- 보강(UX): 패널은 도매꾹 후보를 먼저 보여주고 오너클랜은 '오너클랜에서도 찾기' 버튼(또는 자동 2차 요청)으로 따로 불러온다 → 20초 제한·Too many requests 회피, 첫 화면이 빨라짐. 실패 시 '오너클랜 응답 지연 · 다시 찾기'.
- write set: substitute-finder.ts(N과 같은 파일 → N 다음 순차), substitute-sources/route.ts, SubstituteSourcePanel.tsx

### O. 미발행 정리 기준 개선 — P2 (D-TIDY-1 대표님 승인 12-12: 하이브리드)
- '정리 제안' 조건을 나이만이 아니라 **공급사 상태와 결합**: ① 초안의 공급처 코드가 공급사에서 사라짐/판매종료 → 즉시 제안 ② 공급사 판매중 → 마지막 수정 후 45일 ③ 공급처 코드 없음 → 30일. 배지 문구에 사유 표시.
- write set: src/app/crawl/page.tsx(D 탭), 정리 판정 함수(신규 src/lib/products/tidy-suggest.ts)

## 1-D. 12-12 01시 Desktop 실측 → N3 (P1)

### 실측 사실 (운영 main 605178d)
| 경로 | 결과 |
|---|---|
| /api/debug/ownerclan-doctor (운영, icn1, egress 54.117.112.162) | 복호화 ok · 인증 200(197ms) · item(WFOGZEH) 200 판매중 39996(2.7초) → **자격증명·IP·키 문제 아님** |
| 운영 substitute-sources?platforms=OWC (2회 연속) | 오너클랜 0건, errors: `all 2 searches failed: BadResponse: OwnerClan GraphQL returned HTTP 401. Body: 유효기간이 만료된 토큰입니다.` |
| 로컬 searchItems('쿨토시') | 15초 타임아웃(Network error) — allItems 키워드 검색 자체가 매우 느림 |
| 로컬 토큰 claims | exp = 발급 후 30일 → 50분 캐시 TTL 문제 아님 |
| 로컬 '토큰 A 발급 → B 발급 → A 사용' | A 계속 유효 → 새 발급이 기존 토큰을 무효화하지 않음 |
- 결론: 오너클랜 장애의 원인은 **인증이 아니라 allItems(키워드 검색) 경로**에 있다. 401 '만료' 문구가 진짜 만료가 아닐 가능성이 높음(fetchGraphQL은 401 시 재발급·재시도까지 하는데도 같은 401).

### N3 할 일
1. fetchGraphQL 계측(비밀값 금지): 401 시 재시도 여부, 재시도 토큰이 첫 토큰과 다른지(sha256 앞 8자만), 쿼리 이름(item/itemsByKeys/allItems), URL 길이, 소요시간을 errors 문자열에 포함.
2. allItems 검색 요청을 매뉴얼과 대조: GET URL 길이 제한(쿼리+variables가 길면 게이트웨이가 401/만료 문구를 낼 수 있음) → 매뉴얼이 허용하면 POST 본문으로 전송, 아니면 필드 최소화·first 축소. 프로젝트 지식 'Domeggook Open API and Private API Integration Strategy' / 오너클랜 매뉴얼 근거 확인.
3. ownerclan-doctor에 `&search=<키워드>` 옵션 추가: allItems 1회 시간·HTTP·본문 앞부분.
4. 재고 점검은 itemsByKeys(키 조회)라 별개 — 12-12 00:51 UTC 점검 결과의 errors[OWC]로 확인(N에서 기록 추가됨).
- write set: src/lib/sources/ownerclan-adapter.ts, src/app/api/debug/ownerclan-doctor/route.ts

## 1-E. 12-12 03시 대표님 지시 반영 (P·Q·R·S)

### P. 오너클랜 상품 크롤링(꿀통에 담기) — P1 (대표님 12-12)
- 목표: 도매꾹/도매매처럼 오너클랜 상품도 URL 또는 상품코드(W+6자리)를 넣으면 꿀통 꽃수레에 담기 → 씨앗심기로 이어짐.
- 현황(grep): 크롤 라우트 3곳(src/app/api/crawl/route.ts:13, crawler/stream/route.ts:18, crawler/domemae/route.ts:43)이 각자 도매꾹 전용 extractProductNo를 씀 → 오너클랜 URL은 인식 불가.
- 할 일: ① 공용 해석기 src/lib/sources/url-resolver.ts: 입력(URL·코드) → {platform, productNo}. 도매꾹 기존 규칙 그대로 + **오너클랜 상품 URL 확정(대표님 12-12): `https://www.ownerclan.com/V2/product/view.php?selfcode=WFIW2PG` → selfcode 파라미터 = 상품코드**(호스트 www 유무·http/https·쿼리 순서 무관하게 selfcode 읽기, 값은 W+영숫자6 검사) + 'W'+6자리 단독 코드. 이 예시 WFIW2PG는 스토어 '플라워 거울 트레이'의 1순위 코드라 실측 대조용으로 쓸 것. ② 3개 라우트가 해석기 → getAdapter(platform).getItemDetail 사용(오너클랜 어댑터 getItemDetail 이미 있음, 키 조회는 운영 정상). ③ 담긴 상품의 판매자코드 기본값 `OWC_<코드>`(D-CODE-1), supplier_platform_code=OWC, 공급사 자동 지정(H의 vendor 분기). ④ 이미지·옵션·배송비 매핑은 오너클랜 응답 필드로(없는 값은 비움, 꾸며내지 않음).
- write set: 신규 src/lib/sources/url-resolver.ts, 위 크롤 라우트 3개, src/lib/sources/ownerclan-adapter.ts(getItemDetail 필드 보강만 — N3와 같은 파일이라 **N3 다음 순차**)

### Q. 연동 상품 상세 미리보기 + 새로 만들기 — P2 (D-STUDIO-2 결정)
- 꽃단장 2단계: description이 네이버 스마트에디터 HTML이면 ③설명 칸 대신 '스토어 상세 미리보기'(sandbox iframe, 읽기 전용) 표시 + [앱 형식으로 새로 만들기] 버튼. 누르면 빈 4칸 편집을 시작하되 기존 description은 별도 보존(되돌리기 가능), 저장 전까지 원본 불변.
- write set: src/app/studio/** (B 영역)

### T. 옵션 일부 품절 배지 연결 — P1 (누락 점검 12-12에서 발견: G는 배지 부품만 만들고 데이터 연결이 없어 화면에 안 나옴)
- 근거: CODE_RESULT_2026-12-10_G.md '미진행' 1~3. 대표님 요구(12-10 '옵션 내 상품이 품절되어도 알아야 함')가 화면에 아직 미반영.
- 결정(Desktop): ① 저장 = `inventory_snapshots.option_stock JSONB NULL`(추가만, 마이그레이션 SQL을 docs/design에 — Desktop이 먼저 적용) ② 읽는 시점 = **별도 크론** `/api/cron/option-stock-sync` 하루 1회(재고 점검이 이미 41초라 합치지 않음), 옵션 있는 발행 상품만, 시간 예산 50초, 다 못 하면 다음 날 이어서(회전), 도매꾹 분당 180 한도 준수(동시 4) ③ 전달 = `/api/products/inventory-badges`에 optionStock 추가 → 꽃밭 돌보기·대기함에서 InventoryBadge optionStock + onFindSubstitute 연결.
- vercel.json 크론 추가 시각: 한국 새벽(예: 18:30 UTC) — 다른 크론과 겹치지 않게. 디스코드 발송 없음(앱 표시만, #409).
- write set: prisma/schema.prisma(+SQL), 신규 src/app/api/cron/option-stock-sync/route.ts, vercel.json, src/app/api/products/inventory-badges/route.ts, src/app/products/page.tsx, src/app/products/out-of-stock/page.tsx(M 이후 파일)

### R. 화면 문구 이모지 정리 — P3
- strings JSON·컴포넌트 문자열의 꼬띠 이모지를 Lucide 아이콘(또는 제거)으로. grep으로 전수.
- write set: src/lib/**/*.strings.ko.json, 해당 컴포넌트

### S. 마진 공식 통일 — P3
- 등록 POST와 수정 PUT 모두 calculateMargin(수수료·배송 포함) 하나로.
- write set: src/app/api/products/route.ts(POST 부분)

## 1-F. 12-12 19시 Desktop 검증(PR #1 병합 7b2da3e) → U·V

### 실측
- 병합: PR #1(N3·P·O·Q·R·S) main에 merge(문서 커밋 42f9b34 이후라 FF 불가 → merge commit), tsc 0, 스키마·vercel.json 변경 없음, 네이버 쓰기 추가 없음.
- O: /crawl?tab=tidy 미아 17, 사유 배지('공급처 코드 없음 · 79일 손대지 않음(30일 기준)', '공급사에서 사라짐·판매종료') OK.
- Q: 연동 상품(쿨토시) ③칸 스토어 상세 미리보기(iframe) + [앱 형식으로 새로 만들기] → 확인창 → 빈 칸·'원본 보관' 안내 → [스토어 상세로 되돌리기] → 원상, 저장 안 함 OK.
- 오너클랜(운영 doctor): 인증 0.13초 정상 / 키 조회 7.7초에 빈 결과 1회, 11.3초에 정상 1회 / 키워드 검색: 직접 30초 타임아웃, 어댑터 경유 20건(23.5초). → **401은 사라짐, 대신 오너클랜 응답 자체가 매우 느리고 들쭉날쭉.**
- P(운영 꿀통 단건 WFOGZEH): `오너클랜 조회 실패 (Network): Network error contacting OwnerClan GraphQL [op=item url=305 a1=ERR/30002ms/tok=…(fresh)] timeout 30000ms` → 30초 타임아웃. 화면에 개발자 문구 그대로 노출. crawl_logs 변화 0.
- 재고 점검 12-12 00:51 UTC: **50.6초**(60초 한도 근접, 12-11은 41.6초). 오너클랜 6개 status 'error' — 사유는 크론 응답에만 있고 저장 안 돼 사후 확인 불가.

### U. 재고 점검 시간 예산 보호 + 오너클랜 분리 — P1
- 오너클랜 조회를 도매꾹과 **병렬**로 돌리고 오너클랜 전체 예산(예: 20초)을 따로 둬서, 오너클랜이 느려도 도매꾹 판정·마진·공급가 단계가 60초 안에 끝나게. 예산 초과분은 이번 회차 status 'error'(사유 'timeout')로 남기고 다음 점검 또는 stock-alert-pm에서 재시도.
- 실패 사유 보존: `inventory_snapshots.error_reason TEXT NULL`(추가만, SQL → Desktop 먼저 적용)에 '[OWC] timeout 30s op=itemsByKeys' 같은 짧은 사유. 비밀값·토큰 지문 저장 금지.
- write set: src/lib/dome-inventory-poller.ts, prisma/schema.prisma(+SQL)

### V. 오너클랜 조회 실패 화면 문구·재시도 — P2
- 꿀통 담기·대체상품 패널: 개발자 문구 대신 '오너클랜 응답이 늦어요(30초 초과). 잠시 뒤 [다시 불러오기]' + 접기 영역에 기술 사유. 담기는 1회 자동 재시도(간격 3초) 후 안내.
- write set: src/app/crawl/page.tsx(꽃 한 송이 담기 영역), src/components/products/SubstituteSourcePanel.tsx

## 1-G. 12-12 19시 T·P보강 병합(435bb8c) 검증 + Code 질문 답

### 실측
- option_stock JSONB 적용 → T·P보강 merge → tsc 0 → 배포. option-stock-sync 1회 실행(디스코드 없음 확인 후): 후보 391 · 읽음 102 · 일부 품절 3 · 실패 21 · 내일로 268.
- 화면: 대기함 '옵션 일부 품절 · 대체상품 찾기 3'(군밤모자 '옵션 품절 2개'=베이지·블랙) OK / 꽃밭 돌보기 데스크톱 표 '옵션 품절 2개' 배지 4 OK / **모바일 카드 보기에는 배지 없음**.
- 실패 21 = 도매꾹 '해당 정보가 존재하지 않습니다'(이미 공급사에서 사라진 상품) + 오너클랜 3.
- **오너클랜 401 결정적 단서(N3 계측 덕분)**: `a1=401 tok=fe1ffee6(cached) → 재발급 a2=401 tok=fe1ffee6(fresh)` — 재발급해도 **같은 토큰**이 오고 계속 401. 같은 시각 doctor 단건은 성공한 적도 있음. → 토큰 만료가 아니라 오너클랜 쪽 호출 제한(짧은 시간 연속 호출) 또는 세션 상한이 '유효기간 만료' 문구로 표면화되는 것으로 판단(단정 아님, 오너클랜 문의 Q-OWC-LIMIT).
- 데이터 정정(Desktop, 1행): 발행된 LED 차량용가습기(11431754363)가 status DRAFT로 남아 꽃밭 돌보기 '작성중'에 섞여 있었음 → naver_status_type SALE 기준 ACTIVE로 정정. 전체 분포: 발행 395 중 DRAFT는 이 1건뿐이었음.

### U 보강 (P1, 기존 U에 추가)
- 오너클랜 전역 호출 제한기: 앱 전체(재고 점검·옵션 동기화·대체 검색·담기)에서 동시 1, 호출 간격 ≥1.5초.
- 401인데 재발급 토큰 지문이 같으면 '제한'으로 보고 5초→15초 백오프 2회 후 포기(status 'error', 사유 'owc-throttled'). 같은 회차에서 오너클랜 401이 3번 나오면 나머지 오너클랜 항목은 다음 회차로 미룸(연쇄 실패·시간 낭비 방지).
- option-stock-sync: 최근 재고 점검에서 not_found/판매종료인 상품은 건너뜀(실패 21 중 도매꾹분 절약).

### W. 모바일 카드에 옵션 품절 배지 — P3
- 꽃밭 돌보기 좁은 화면(카드 보기)에도 '옵션 품절 N개' 표시. write set: src/app/products/page.tsx(카드 렌더 부분)

### X. 발행 상품 상태 일관성 — P2
- 원인 추적: 발행(naverProductId 있음)인데 status DRAFT가 남는 경로(link-naver prefer=naver, import-naver, 예전 등록)를 grep 전수 → 발행 시 status를 naver_status_type 기준(SALE→ACTIVE, OUTOFSTOCK→OUT_OF_STOCK, SUSPENSION→INACTIVE)으로 맞추는 한 함수로. 매일 가져오기(E)에서도 같은 규칙으로 보정.
- write set: src/lib/products/import-naver.ts, src/app/api/products/link-naver/route.ts

### Code 질문 답 (12-12)
1. 오너클랜 URL 예시 → 이미 반영(P보강 4e1563f).
2. 저장 마진 일괄 재계산 → **대표님 결정 대기(D-MARGIN-1)**. 진행 시 dry-run(대상 수·변화 분포) → 대표님 GO → 실행 → 백업.
3. 옛 컴포넌트 33개 삭제 → **대표님 결정 대기(D-CLEAN-1)**. 권장: import 0건 grep 증명 후 별도 PR(되돌리기 쉬움).
4. 오너클랜 검색 401 → 키워드 수·예산 문제가 아님(위 단서). 키워드 2개·35초 유지, U 보강(제한기·백오프)으로 대응.
5. 가습기 초안(cmspnyve '라이트 LED 저소음 사무실 가습기', 8월 생성·미발행·공급처 코드 없음) → Code 자동 저장으로 수정일이 12-12로 바뀌어 정리 제안 시계가 초기화됨 → **대표님 판단(D-TIDY-2)**.
6. 옵션 0~1개 상품 7일 재확인 → 유지(옵션 구성 변경 드묾, 한도 절약).
7. WFIW2PG = '플라워 거울 트레이'(네이버 10699504518) 1순위 코드 맞음(스토어 판매자코드 `OWC_ WFIW2PG-WFIW2R4`).

### Y. 안 쓰는 옛 화면 부품 33개 삭제 — P3 (D-CLEAN-1 승인 12-12)
- R에서 '손대지 않음'으로 남긴 33개. 파일마다 import/동적 import/문자열 경로 참조 0건을 grep으로 증명한 목록을 CODE_RESULT에 첨부 → 별도 PR(되돌리기 쉬움). tsc 0 + next build 통과 확인.
- write set: 해당 33개 파일(삭제만)

## 1-H. 12-12 20시 PR #2 병합(ae5c2ba) + 결정 + 오너클랜 개선 조사

### 병합
- error_reason 칸 Supabase 적용 → PR #2(U·U+·V·X·W) merge commit ae5c2ba, tsc 0, 스토어 쓰기 추가 없음 → 배포.

### 결정 (Desktop, 대표님 위임 범위)
- **D-STATUS-1**: 스토어 판매금지(PROHIBITION) → 앱 status INACTIVE로 규칙에 포함(앱 내부 상태만, 스토어 쓰기 없음). 화면의 '판매금지' 칩은 naver_status_type 기준 그대로. → Code AA.
- **D-OWC-BUDGET**: 다음 2회 재고 점검의 error_reason 분포를 Desktop이 보고 결정(timeout이 매번이면 오너클랜만 stock-alert-pm(오후)으로 분리). 지금은 20초 유지.

### Z. 오너클랜 호출량 자체를 줄이는 구조 — P2 (Desktop 조사 12-12)
- 오너클랜 공개 문서에 호출 한도 명시 없음(웹 검색), 프로젝트 문서에도 없음 → 한도를 '맞추기'보다 **호출 수를 줄이는 쪽**이 근본책.
- 근거: 실측 스키마(docs/research/OWNERCLAN_LIVE_SCHEMA_2026-09-09.md:130-132)에 `itemHistories(dateFrom, dateTo, kind, itemKey)`와 `allItems(dateFrom, dateTo, category, vendor, minPrice, maxPrice, sortBy…)`가 있음.
- 할 일: ① introspection(읽기)으로 ItemHistoryKind·ItemHistory 필드 확인 ② `itemHistories(dateFrom=지난 점검 시각)` 한 번(페이지네이션)으로 '바뀐 상품만' 받아 재고·상태를 갱신하는 변경 피드 방식 시험 — 6개를 매번 각각 조회하는 대신 변경분만 ③ 대체상품 검색은 키워드에 `category`(원 상품 카테고리)·가격 범위를 함께 걸고 first를 20 이하로, 결과는 상품별 24시간 캐시.
- 결과 문서에 '호출 수 before/after'를 숫자로.
- write set: src/lib/sources/ownerclan-adapter.ts, src/lib/dome-inventory-poller.ts(오너클랜 분기만)

### AA. PROHIBITION → INACTIVE — P3
- X의 공용 규칙 함수에 한 줄 추가 + 단위 테스트. 운영 대상 2건은 다음 매일 가져오기에서 자동 보정.

### AB. 네이버 수수료 가정 한 곳으로 — P2 (Desktop 실측 12-12, D-MARGIN-1 전제)
- 실측: 꿀통 담기 판매가 계산기는 '수수료 4.68%'(카테고리 기준), 저장 마진(S의 storedMarginPct)은 5.8% 고정 → 같은 상품도 화면마다 마진이 다르게 나옴.
- 할 일: 수수료 가정을 설정 한 곳(정원 설정)에서 읽는 단일 함수로 — 판매수수료(유입 경로 3%/1% 중 보수적 3%)·Npay 결제수수료(대표님 사업자 등급 값) 분리 입력, 계산기·저장 마진·poller가 모두 사용. 기본값은 지금 동작 유지(바꾸지 않음)하고 차이만 화면에 표시.
- D-MARGIN-1(일괄 재계산)은 AB 이후에 미리보기.
- **데블체크 결과(Desktop 12-12, 코드+출처 교차)**: 수수료 원천은 이미 src/lib/naver-fee-rates-2026.ts 한 곳(등급별 주문관리수수료 + 판매수수료 2.73%). 계산기 4.68% = 영세(1.947%+2.73%), 저장 마진 5.8% = 중소3(3.003%+2.73%) — **서로 다른 등급을 쓰고 있었음**. 또 주문관리수수료는 부가세 포함 값인데 판매수수료 2.73%는 부가세 별도 값이라 그대로 더하면 0.27%p 적게 잡힘(정산 실제 = 2.73%×1.1 = 3.003%).
- AB 구체화: ① 저장 마진·poller·계산기 모두 StoreSettings.sellerGrade(schema.prisma:531, 기본 '영세')로 등급 결정 — product-margin.ts의 5.8% 고정 제거 ② 판매수수료는 ×1.1(부가세)로 합산 ③ 마케팅 링크 유입(0.91%×1.1) 시뮬레이션은 계산기에만 보조 표시 ④ 기존 naver-fee-rates-2026.ts 주석의 '≈5.8%' 설명 정정. 대표님 Npay 등급 확인 후 정원 설정에 저장(D-GRADE-1).
- write set: src/lib/products/product-margin.ts, 판매가 계산기 컴포넌트, 정원 설정 화면

### AC. 핑퐁 중간 질문 블록 — 완료(Desktop, CLAUDE.md)
- 작업 중 Desktop 판단이 필요하면 [중간 질문] 블록 출력 후 다른 작업 계속. 이미 병합된 브랜치는 Code가 정리.

## 1-I. 12-12 21시 (PR #3 병합 후) — 창별 배정 (Code 창 2개 운영 중)
- **창 A (claude/kkottteum-code-tasks-442f7e)**: D-CLEAN-2 — 옛 부품 35개 + ProductTable.tsx·ProductForm.tsx·api/products/new 삭제. 증명표(import·동적 import·문자열 경로 0건) + tsc + **next build** 통과 → 별도 PR.
- **창 B (claude/kkottteum-margin-consolidation-7dcaf1)**: ① Z-COMP A — 재고 점검 경쟁 추적에서 OWC 제외 ② **AD — 저장 마진 재계산 미리보기 스크립트**(scripts/recalc-stored-margin.ts, 기본 dry-run): 대상 수, 마진 변화 분포(−2%p 이하/−2~0/0/0~+2/+2 이상), 변화 큰 상위 10개(이름·판매가·이전→이후), --go --confirm은 백업 JSON 저장 후 실행. 실행은 Desktop이 대표님 GO 후.
- 공통: 같은 파일을 두 창이 고치지 않도록 창 A는 삭제만, 창 B는 poller·scripts만.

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
| J | 없음(H 완료) | D, L(라우트 외) |
| K | J(disposition.ts 공유) | D |
| L | J(apply 라우트 공유) | D, K |
| H | 없음 | C1·C2·E·F·D·A (substitute-finder는 H만) |
| I | E와 같은 파일 → E 직후 | E 외 전부 |

## 3. Desktop이 하는 일(Code는 하지 않음)
- 12/10 09시 점검 후 도매꾹 삭제 184건이 대기함에 합류했는지 DB·화면 실측.
- Code 커밋마다 운영 화면·DB 실측 검증, 문제 시 결과 문서에 반려 사유.
- 네이버 쓰기가 필요한 실제 교체·반영은 대표님 확인 후 Desktop이 미리보기 → GO 안내.
- 원칙·학습 문서, PENDING_DECISIONS, 프로젝트 지식 갱신.
