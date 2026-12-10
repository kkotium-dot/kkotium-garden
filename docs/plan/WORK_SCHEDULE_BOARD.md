# 작업 스케줄 보드 (WORK SCHEDULE BOARD)

> **역할**: "지금 무엇을, 무엇과 동시에, 무엇이 막혀 있는지"를 한 화면에 보여주는 **단일 우선순위 권위 문서**.
> **갱신 의무**: 작업 착수·완료·요청 추가 시 즉시 갱신(#319). 세션 시작 시 이 파일 → `docs/handoff/CURRENT.md` 순서로 본다.
> **최종 갱신**: 2026-12-10 09시 (Desktop). 코드 작업은 전부 `docs/handoff/CODE_HANDOFF_2026-12-10.md`(C1·C2·E·F·D·A·B) — 핑퐁 규칙 PING_PONG_PROTOCOL §1-A. 이전판: `docs/plan/archive/WORK_SCHEDULE_BOARD_2026-08-27.md`(8월 이후 미갱신 → #318 재발, 전면 재작성).

## §0 읽는 법
| 표기 | 뜻 |
|---|---|
| 🟢 READY | 바로 착수 가능 |
| 🔵 PARALLEL-OK | 다른 작업과 동시 진행 안전(수정 파일 겹침 없음, #322) |
| 🟡 BLOCKED | 선행 작업 필요(무엇에 막혔는지 명시) |
| ⏸️ WAITING-OPERATOR | 대표님 결정·확인만 필요 |
| ✅ DONE | 완료 + 운영 검증 |

## §1 레인 구성
- **Desktop 레인(Claude, 이 대화)**: 데이터·동기화·판정 엔진·API·운영 검증·문서.
- **Code 레인(Claude Code)**: 화면(UI) 작업. 인계 문서 `docs/handoff/CODE_HANDOFF_2026-12-09.md`.
- **규칙**: 한 파일은 한 레인만 수정. 아래 "수정 파일"이 겹치면 순차.

## §2 지금 우선순위 (위에서부터)

| 순위 | 작업 | 레인 | 상태 | 수정 파일(write set) | 의존성 |
|---|---|---|---|---|---|
| 1 | '공급사 품절' 대기함 합류 확인 | Desktop | ✅ 215건 확인(12-10 17시) | 없음(확인만) | 94d0243 배포(완료) |
| 2 | 작업 A — #74 다축 옵션 저장 (C 다음 권장) | Code | 🔵 PARALLEL-OK | products/new/page.tsx(옵션 빌더), crawl-option-mapper | 없음 |
| 3 | 작업 C — '대체상품 찾기' 화면(API 완료: substitute-sources·apply-substitute-source) + 손볼 상품 화면 + 상태 필터 2줄 + '판매중지' 탭 이름 정정 | Code | 🔵 PARALLEL-OK | products/page.tsx, products/out-of-stock/page.tsx(문구 외), 대시보드 위젯 | 판정 엔진은 Desktop 완료분 사용(수정 금지) |
| 4 | 작업 D — 꿀통 창고 선택 연결/선택 삭제 UI | Code | 🔵 PARALLEL-OK | crawl/page.tsx(미발행 목록) | link-naver API(완료, prefer=naver 기본으로 호출) |
| 5 | '네이버 상품 가져오기' 매일 자동화(새 상품 자동 연결) | Desktop | 🔵 PARALLEL-OK | cron/daily 또는 신규 cron, import route | 없음 |
| 6 | 가져온 상품 공급가 자동 채우기(도매꾹 공급가 → supplierPrice, 마진 계산) | Desktop | 🔵 PARALLEL-OK | 재고 폴러/공급가 반영 lib | 공급사 자동 매칭(완료) |
| 7 | 작업 B — 스튜디오 2-B | Code | 🟡 BLOCKED(A 이후, 같은 레인) | studio/* | 작업 A 완료 |
| 8 | 화면 문구 정리: 배지 툴팁 이모지(JSX 이모지 금지 위반)·'재입고' 표현 잔여 | Code | 🔵 PARALLEL-OK | KkottiZombie 문구 파일, products/page.tsx 배너 상수 | 작업 C와 같은 파일 → C에 묶어 진행 |

| + | Code 추가: I 자동 스토어 쓰기 제거 + 자동 발주확인 끄기·원클릭 버튼(P1, D-AUTO-1 확정) · H 판매자코드 해석 보강 + 오너클랜(P1로 상향, 실측 16건) · G 옵션 일부 품절 감지(P2) | Code | 🔵 | CODE_HANDOFF_2026-12-10 §G·H·I | I는 E와 같은 파일 → E 직후 |

## §3 대표님 확인 대기 ⏸️
- **D-SKILL-2**: 스킬 보강안(카드) 저장 여부.
- 그 외는 `docs/plan/PENDING_DECISIONS.md` "대기 중" 참조(매 브리핑 끝 재질문, #395).

## §4 오늘(12-09) 완료 ✅ — 상세는 MASTER_CHECKLIST #84~#92
- 전 상품 연동 395/395, 중복 초안 7개 정리, 공급사 자동 매칭 171개
- 재고 묶음 조회 근본 버그 수정(#397), 380개 규모 대응(#399)
- '네이버에 바로 올리기' 정식 경로 교체(#401)
- 주문↔상품 연결(#400) + 누락 주문 13건 복구(#398) + 시간대 버그 3곳(#402)
- D-SOURCE-1 엔진·배지·대기함 반영(#403), 미발행 연결 API(+prefer=naver, #405)

## §5 요청이 중간에 추가될 때(흐름 안 꼬이게)
1. 이 보드 §2에 행을 추가하고 **수정 파일**을 적는다 → 진행 중 작업과 겹치면 뒤로, 안 겹치면 🔵.
2. 운영 장애·데이터 손실 위험은 순위 1로 끼워 넣는다(예: 주문 누락).
3. 대표님 결정이 필요한 것은 PENDING_DECISIONS에 올리고 결정 전까지 되돌리기 어려운 작업은 멈춘다.
