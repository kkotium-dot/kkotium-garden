# 현재 인계 (CURRENT) — 2026-12-23 Desktop 세션

> 이전 판(12-09)은 이 아래 "이전 인계"에 그대로 보존. 열린 질문은 `docs/plan/OPEN_QUESTIONS.md`가 원천.

## 12-29 00시 Desktop 상태 (main 008b692)
- 병합·운영 반영: #76(198a320, 감사 문서) · #77(ac18111, 카테고리 목록 5,010) · #79·#80·#72·#78(9deaceb·730c0a4·c9a786a·0bceaca) · #81 CRON-FIX(f3a1094) · #83 CAT-B(b0bec12) · #84 CAT-C(73ab3d5) · #85 CAT-E(6523c5a) · #86 CAT-A(008b692). 배포 기록은 f3a1094·008b692 두 건(나머지는 같은 시각에 합쳐짐). tsc 0(병합된 main).
- #83은 승인 뒤 head가 6de4746 -> c99a130으로 바뀜: 실행 코드 동일, scripts/eval-category-matcher.ts만 main의 #78 버전 위에 지표(confidentWrong) 한 줄 추가. 원칙 #449대로 알리고 병합.
- DB: naver_categories 5,010행 반영 완료(Code가 12-29 적용, 백업은 Mac Application Support side-session-notes 임시 위치 — 보관하려면 옮길 것). 상품 417 중 코드 없는 7건은 모두 빈 값. CAT-D 반영 GO를 대표님이 어느 창에서 주셨는지 Desktop은 이 대화에서 확인 못 함(대표님께 확인 요청 중).
- 대표님 외부 작업: DB 비밀번호 재설정·Vercel DATABASE_URL·DIRECT_URL 교체·재배포를 12-29 00:42 KST에 완료했다고 보고. Desktop은 Vercel MCP 403으로 배포·런타임 오류를 직접 못 봄 -> 듀엣 점검과 대표님 화면 확인으로 대체. 옛 Perplexity·구글 키 3개는 듀엣 확인상 계정에 없음.
- 열린 PR: #87 D2-PLAN 3단계 꽃단장 작업실 구현(3dc337f, 미리보기 확인 대기) · #82 같은 설계 문서(abbaca3). BATCH-ID(채널상품번호를 naverProductId에 저장하던 결함, route.ts:170·178)는 Code B 로컬 브랜치 fix/batch-register-origin-no(87b0e2e)에 수정 완료, PR 대기.
- 대기 결정: void-matcher-mappings --apply(206건 표시, DB 쓰기) · 저장소 비공개 전환(키 폐기·비밀번호 재설정 확인 후) · SYNC-AUTH(권장 410) · 설계 4번(후보가 낮으면 자동선택 안 함).

## 12-25 Code B: PUT-GATE
- 원가 미확인 상품의 네이버 쓰기 차단(f73a629), PR 병합 대기. 상세 `CODE_RESULT_2026-12-25_PUT_GATE.md`. 결정 BATCH-REG-COST는 아래.

## 12-25 Code B: BATCH-REG-COST
- 원가 미확인 상품의 네이버 신규 등록 차단(e2aa543), PR 병합 대기(PUT-GATE PR #73 먼저). 상세 `CODE_RESULT_2026-12-25_BATCH_REG_COST.md`.

## 12-23 상태
- main: #52(손글씨 폰트)·#53(재고 점검 시간 배분+켜질 때 따라잡기)·#54(오너클랜 재고 읽기 시간 한도 수정, 9a48761) 병합. 네이버 쓰기 0건, 디스코드 수동 발송 0건.
- 대표님 액션 대기: 새 누끼·한글 손글씨 폰트 업로드, CRON_SECRET를 맥 catchup.env에 넣고 install-catchup.sh 실행.
- 다음 확인: 12-23 KST 09:05 이후 cron `daily` outcome(5일 연속 비어 있던 것, #50 수정 후 첫 실행), 오너클랜 6개 스냅샷 qty>=0(#54 병합 뒤 첫 점검), W82AF8B·WFPK5M7 공급처 품절 판매 상태.
- 로그인 배치 적용 지시: 구현 완료, PR 검토 대기(데스크톱 JSON 배치 · `/login?test=1` · 7일 연장 세션 · 5회 실패 15분 잠금 · 로그아웃 버튼). 배포 전 `supabase/migrations/20261223090000_login_throttle.sql` 적용(미적용이어도 로그인은 동작, 잠금 횟수만 서버 인스턴스별). 배포 후 기존 30일 로그인은 한 번 다시 로그인.
- 641~1023px에서 창이 명언 문구를 가리던 문제는 같은 PR에서 수정(창 위치는 그대로, 문구가 창 아래로).
- 영수증 2안 확정(12-23 01:05), 앱 반영 지시서 docs/handoff/CODE_HANDOFF_2026-12-23_RECEIPT.md, Code A 지시 대기. PR #55(로그인) 병합 완료, login_throttle 테이블 적용.
- 12-23 09:10 KST 점검 결과(읽기 전용): (1) cron daily 마지막 행 12-22 14:57 partial_timeout 38.5초 "timed out: competition" = outcome이 비지 않고 기록은 됨(#50 효과), 단 경쟁 단계가 시간 초과. 오늘 08시대 daily·sourcing-daily 행은 아직 없음. (2) 오너클랜 6개 최신 qty 전부 -1, 마지막 조회 12-22 21:06 = #54 병합(12-23 00:21) 이전 값이라 아직 판정 불가. inventory-sync 오늘 행 없음(09시대 대기). (3) W82AF8B = INACTIVE/SUSPENSION, WFPK5M7 = ACTIVE/SALE, 둘 다 qty -1. 10:30 재확인: 오너클랜 6개 12-23 09:51 조회로 실제 재고 확인됨(#54 효과). WFPK5M7·W82AF8B 재고 0. 로그 행은 12-22 15:51 이후 없음(D-CRONLOG).

- 12-27 Code(데이터 CAT-D): 카테고리 목록을 네이버 현재 트리로 갱신(5,010개), 월 점검을 트리 비교로 교체. DB `naver_categories` 갱신은 병합 뒤 Desktop 몫 — `CODE_RESULT_2026-12-27_CAT_D.md`.
- 12-24 Code(디자인 D1): 영수증 두 줄 간격 B안 반영, PR #59(claude/receipt-4) 병합 대기. 라벨 색 유지. 834·390 영수증 안쪽 여백은 `CODE_RESULT_2026-12-23_RECEIPT_4.md` 4절.

---
# 이전 인계 — 2026-12-09 Desktop 세션 종료 시점

> 이 파일이 최신 인계다. 이전 판: `docs/handoff/SESSION_HANDOFF_2026-09-04_v4.md`.
> 새 세션 시작 순서: ① `docs/plan/WORK_SCHEDULE_BOARD.md`(우선순위·의존성) ② 이 파일 ③ `docs/plan/PENDING_DECISIONS.md`(미답변 재질문) ④ DOMAIN_FACTS·CLAUDE.md ⑤ PRINCIPLES_LEARNED 최신(#397~#405).

## 상태 요약
- 브랜치: `main`(직접 커밋, 매 커밋 Vercel 자동 배포). 최신 커밋은 `git log -1`로 확인.
- 네이버 쓰기: 이번 세션 0건. 디스코드 수동 발송: 0건.
- 데이터: 상품 416(발행 395 · 미발행 21) / 공급사 87 / 주문 50(9/23~12/9 누락 13건 복구) / 판매 기록 상품 20.

## 이번 세션 완료(운영 검증)
| 영역 | 내용 | 커밋/근거 |
|---|---|---|
| 연동 | 네이버 395개 전부 앱 연결, 중복 초안 7개 정리 | MASTER_CHECKLIST #84 |
| 공급사 | 도매꾹 판매자 정보로 171개 자동 매칭, 매일 점검에서 자동 실행 | #85, 9abfb53 |
| 재고 점검 | 묶음 조회 poison batch 근본 수정, 380개 규모 대응, 디스코드 요약 | #86, d83710b·5e717f5 |
| 등록 | '네이버에 바로 올리기' 정식 경로+미리보기, 옛 경로 410 | #88, f0dea81 |
| 주문 | 상품번호 저장·판매 기록, 누락 13건 복구, 시간대 버그 3곳 | #89·#90, 741f0ab·46e089a·d4c4839 |
| 공급사 품절 | D-SOURCE-1: 숨기지 않고 '공급사 품절 · 대체상품 찾기' | #87, 94d0243·79a9970 |
| 미발행 정리 | link-naver API(prefer=naver), 얼굴망 1건 연결 | #92, 17ed1c2·1c118b3 |

## 추가 완료 (12-10 00시)
- 대체 공급처 자동 찾기 API(substitute-sources)·교체 API(apply-substitute-source, 미리보기 기본) — 운영 실측: 휴지통 상품 후보 6개, 교체 미리보기 정상(#93)
- 도매꾹 키워드 검색 버전 버그(처음부터 빈 결과) 수정(#94), 오너클랜 점검 오류 2종 수정(#95)
- 수정 반영 시 네이버 판매자코드 보존(가져온 상품의 DMM_ 코드가 지워지던 위험)

## 12-10 추가
- 대기함 '대체상품 찾기' 215건 브라우저 확인(#98). cron/daily 타임아웃 핫픽스(46f6df7) — 내일 08시 실행으로 확인.
- 대표님 확정 #409: 앱은 알리고 결정·스토어 반영은 대표님. Code 작업 I(자동 스토어 쓰기 제거)·G(옵션 품절 감지)·H(오너클랜) 추가. D-AUTO-1(자동 발주확인) 대표님 답 대기.
- 핑퐁: PING_PONG_PROTOCOL §3-A-2 양방향 핵심 인계 메시지 템플릿.
- 17:30 D-AUTO-1 확정(끄기 + 원클릭). 스토어 판매자코드 393건 실측: 파서 실패 16건, 오너클랜 7개(코드 W+6자리), 충돌 1건. CODE_HANDOFF §H 상세화. 대기: Q-SUP-1·Q-SUP-2. 스토어 상품 수 393(앱 연동 395 → 2건 미아 후보, E 작업에서 표시).

## 12-10 23시 Desktop 검증
- Code 브랜치 claude/kkotteueum-code-handoff-fa5062(C1·E·I·G·H·I2·C2·F) → main fast-forward be6ae76, tsc 0, 크론 네이버 쓰기 grep 0(발주확인 POST 제거 확인) → 배포 READY.
- 브라우저 실측(운영): /products 스토어 상태 칩(판매중 384·품절 4·판매중지 5·판매금지 2)·공급처 상태 칩(정상 158·공급사 품절 217·확인 필요 20)·'재활성화 필요' 탭 OK / 대기함 217건 OK / C1 대체상품 패널 후보 6개·미리보기 버튼 OK / /orders 발주확인 버튼은 결제완료 주문 0건이라 미노출(실주문 생기면 확인) / 콘솔 에러 0.
- 미검증(크론 의존): E naverImport · I2 confirmPending · F supplierPricesFilled → 12-11 08시 크론 후 확인.
- backfill-seller-codes dry-run: 채울 것 14 · 충돌 1 · 모르는 접두 4 · 건너뜀 1. **GO 실행은 J(사슬) 후** — 지금 넣으면 1순위가 내려간 3개가 잘못 '공급사 품절'로 뜸.

## 12-11 02시 Desktop 검증 (D·J·K)
- J 마이그레이션(supplier_code_chain TEXT[]) Supabase 적용 → main fast-forward 7312d58(tsc 0) → 배포.
- backfill --go 실행(대표님 GO 12-10): 17행 갱신, 사슬 8개(2순위 추적 3: 머플러·장우산·폴딩바스켓), LED 차량용가습기 DMM/18407865·불멍가습기 DMM/41905975, 오너클랜 공급사 4개 생성·지정(1회차 오너클랜 조회 실패 → 재실행 성공). 발행 상품 플랫폼: DMM 385 · OWC 6(전부 공급사 지정) · 코드 없음 4(폐쇄 공급처). 백업: docs/plan/archive/backup_backfill_seller_codes_2026-12-11.json
- 브라우저: /crawl?tab=tidy 미아 상품 18(60일+ 미발행 초안) 표시 OK / 대기함 217→221(폐쇄 공급처 4개 합류) OK / 사슬 2순위 상품(장우산·폴딩바스켓) 대기함에 없음 OK / 콘솔 에러 0.
- 남은 확인: 09:51 재고 점검 후 2순위 배지·SUPPLIER_CHAIN_FALLBACK 이벤트, 08시 daily(naverImport·confirmPending·supplierPricesFilled).
- 발견(소): 대기함 행에 '대체상품 찾기'가 배지+버튼으로 두 번 보임 / 폐쇄 공급처 사유 문구가 대기함에선 일반 문구 → Code 다듬기 M.
- D-ENV-1: MCP에 환경변수 삭제 도구 없음 → 대표님이 Vercel 대시보드에서 삭제(코드 참조 0 확인).

## 12-11 21시 Desktop 검증 (L·M·A·B)
- main fast-forward fcb7cd6(tsc 0, 스키마 변경 없음) → 배포. 대기함 224(사유 배지 OK), 쿨토시 대체 후보 6(도매꾹), 꽃단장 2단계 로드 OK.
- 크론: 12-10 23:57 daily ok 10초(E·I 반영 후 첫 실행), 12-11 00:51 inventory-sync ok 41.6초, 12:06 stock-alert-pm ok 42초. 사슬 2순위 추적 정상.
- **문제: 오너클랜이 운영에서만 실패**(로컬 정상) → Code N(오류 노출 + ownerclan-doctor 진단 라우트) P1.
- 대기 결정: D-TIDY-1(공급사 상태 결합 기준 제안), D-STUDIO-2, D-ENV-1b(대표님 대시보드 삭제).

## 12-12 01시 Desktop 검증
- N·N2 main 605178d 배포. ownerclan-doctor 운영 GREEN(인증·키 조회 정상) / 대체 검색 오너클랜은 401 '만료' 문구 → 인증 아닌 allItems 경로 문제 → Code N3(P1).
- A·B 저장 왕복 테스트 통과(테스트 초안 생성·삭제, product_events 1줄 잔존 → D-DATA-1 승인 대기).
- D-ENV-1: 환경변수는 원래 없었음(#412 실수 기록).

## 12-12 19시 Desktop 검증
- PR #1 merge 7b2da3e → 배포. O·Q 운영 OK. 오너클랜: 401 해소, 대신 API 응답 7~30초로 느림 → P 담기 운영 30초 타임아웃.
- 재고 점검 50.6초(위험) → U(P1). 실패 문구 → V. T(옵션 품절 배지)·P URL 지원은 Code에 아직 미전달분 포함해 재전달.
- Code의 실수로 미발행 2개가 자동 저장된 건(CODE_RESULT_N3 §6): 핵심 값 유지, 도어벨은 product_options 행이 기존 options와 같은 내용으로 생김 → 유지(무해, 버그는 2e05ddf로 수정).

## 12-12 19:30 (Desktop 두 창 병행 주의)
- 같은 시간대에 다른 Desktop 창이 T·P보강 병합(37f07da·435bb8c)과 1-G 문서(9dc0111)를 처리함 → 이 창은 그 결과를 읽고 이어감. **Desktop 창을 여러 개 쓸 때는 매 턴 시작에 git pull + CURRENT 확인**(같은 작업 중복 방지).
- D-CLEAN-1 승인 → Y. D-TIDY-2 처리(가습기 초안 수정일 원복). D-MARGIN-1 설명 후 재질문.

## 진행 중 / 다음
- **내일 09시 이후**: 재고 점검이 도매꾹 삭제 184건을 not_found로 기록 → 처분 결정 대기함 '대체상품 찾기'에 합류하는지 확인(WORK_SCHEDULE_BOARD 1순위).
- **Code 레인**: C(대체상품 찾기 화면, API 완료) 최우선 권장 · A(#74) → B / D 병렬 — `docs/handoff/CODE_HANDOFF_2026-12-09.md`.
- **Desktop 레인**: 가져오기 매일 자동화, 공급가 자동 채우기.

## 주의(재발 방지)
- 크론 '성공' 기록만 믿지 말 것 — 최신 데이터 날짜로 확인(#398).
- 외부 묶음 API는 표본 단건 대조(#397). KST는 시각 +9h(#402). route 파일 비핸들러 export 금지(#404).

## 2026-12-22 Code — 재고 점검 시간 예산(데이터·엔진)
- inventory-sync·stock-alert-pm: 오래된 상품부터 40개씩, 못 끝내면 `partial`. 운영 미실행(Desktop 병합 후 확인).
- 오너클랜 재고 조회는 14일간 성공 0건 — 미해결. 따라잡기 A안 코드 완료(PR #53), Mac 설치는 배포 뒤 대표님.
- 상세: `docs/handoff/CODE_RESULT_2026-12-22_STOCK_CRON.md`

## 2026-12-24 02:50 Desktop 상태
- main b85f116(PR #59·#60 병합, 운영 배포 success). 열린 PR: #61(폴링 3분, 듀엣 핑퐁 인계 후 병합).
- 긴급: 54078486 결제 1건(기한 12-24 23:59) — 구매자 처리는 대표님. 앱 상태는 '판매중지·대체상품 대기'(품절 아님, 원칙 #443).
- Code B 진행 중: 212건 대체 조사, 배송비 28건 갱신 SQL(43454814 제외, 공급가 0원), 마진 재계산 필요 표시.
- Desktop 할 일: 배송비 28건 백업·갱신·실제 주문 대조(조건부 GO), #61 인계 통합, 누끼·폰트는 23:00 알림.
- 전체 점검표: `docs/plan/OMISSION_AUDIT_2026-12-24.md`, 우선순위: `WORK_SCHEDULE_BOARD.md`.

## 2026-12-24 05:10 Desktop 상태
- main 9e85b46 이후. PR #61 병합(e2e40de, 작성자 대표님), 운영 배포 success. 호출 간격 실측 182초.
- D-SHIP 실행 완료: 28건 갱신, 백업 `backup_dship_20261224`(28행). 되돌리기 SQL은 PR #62의 SQL 파일 맨 아래 주석.
- 열린 PR: #62(문서 2개, 병합 승인 대기). Code B 결과: 212건 높음 14·중간 7·없음 191.
- 비공개 전환: Vercel↔GitHub 연결 확인, noreply 수령. 남음: Code A·B·Cowork 이메일 통일 → 대표님 전환.
- 결정 대기: ALERT(A/B/C), #62 병합.


## 2026-12-24 05:20 Desktop 상태
- PR #62 병합(22d7a1a, 문서). ALERT 지시서 작성: `docs/handoff/CODE_HANDOFF_2026-12-24_ALERT.md`(결제+공급없음 알림, 못 읽음 알림, 새 cron 없음).
- 맥 저장소 git 작성자 이메일을 대표님 noreply로 변경(29개 작업 폴더). 새 Code 커밋 작성자 확인 후 비공개 전환.

## 2026-12-24 05:15 Desktop
- Merged: PR #63 (6513b33, supply-cut label "판매중지·대체상품 대기", margin-recalc flag), PR #64 (26ae7ac, paid-order-on-supply-gone alert + order-sync unreadable alert, no new cron). Both production deploys success.
- Verify: 10:00 and 20:00 KST natural order-sync runs -> cron_invocation_log + STOCK_ALERT channel. 54078486 is already PAID, so no alert is expected for it.
- Decided: STORE suspension not done (needs explicit GO); R4-390 keep 18px inset; "원가 미확인" display handed to Code B (no DB writes).
- Open: ORDER_OPTION_ALERT_ENABLED stays off. Email unification verified (new commits carry the noreply author); private switch is the user's call.

## 2026-12-24 13:00 Desktop
- Merged and deployed: PR #65 (57066ed, cost-unknown display). Open PRs: none.
- order-sync after #64: 10:58 KST (01:58 UTC), ok. Corrected (D-CRONLOG): this row is the 01:00 UTC Vercel cron itself, arriving late (cron_schedule "0 1 * * *", vercel-cron/1.0), not a catch-up run. No order-sync row is missing.
- Next: Code A checks #65 screens in production; Code B takes D-CRONLOG; operator decisions listed in OMISSION_AUDIT_2026-12-24b.md.

## 2026-12-24 Code A (디자인 D1) 운영 실측 + 390폭 표 수정
- #65 화면 실측(운영, 1440·834·390): 마진 목록 51건과 '원가 미확인 200개' 겹침 0, 상품 목록·43454814 상세에 마진 숫자 없음, 콘솔 0, 페이지 가로 넘침 0.
- 수정: 가격 다시 보기 표가 390폭에서 잘리던 것 → 표 칸 가로 스크롤(`overflow-x-auto`). 배포 전이며, 운영 화면에 같은 클래스를 임시 적용해 3폭 확인. tsc 0.
- 남은 관찰(수정 안 함): 원가 미확인 접힘 목록은 표 아래에 있음, 상품 상세에 '판매중지·대체상품 대기' 표시 없음, 수정 화면은 도매가 빈칸인데 '순마진 30% 미만' 경고가 뜸.

## 2026-12-24 Code A: 씨앗심기 수정 화면 좁은 폭 잘림

- `src/app/products/new/page.tsx` 2단(60%/38%)이 폭과 상관없이 가로 배치라 390에서 오른쪽 내용이 잘렸다. 1024px 미만은 세로로 쌓고, 1024px 이상은 그대로.
- 확인: tsc 0, tailwind 컴파일에 새 클래스 생성. 운영 DOM에 같은 규칙을 임시 적용해 390(4개 탭)·834·1440에서 내부 잘림 0, 페이지 가로 넘침 0. 로컬·미리보기 빌드 화면은 열어 보지 않음. 신규 등록(/products/new)은 같은 컴포넌트지만 따로 보지 않음.
- 남음(고치지 않음): 같은 화면 '기본 정보' 탭의 `/api/naver/market-analysis` 500 (네이버 쇼핑 검색 404 SE05).
