# CODE_HANDOFF 2026-12-13 — D1 디자인 앱 적용 (상태: 확정 · 2026-12-13 09:31 대표님 승인)

> 승인 완료. 디자인 소재: public/garden/d1/ (정원 오브젝트·땅·종이·레이스·새틴·플라밍고·olivia-hand.woff2·꼬띠 심볼). 시안 원본 HTML·정원 배치값: docs/design/d1-reference/ (Main15 등 7개 + garden-layout.json). 시안 HTML의 ./g_*.webp 경로는 /garden/d1/ 로 바꿔 읽는다.
> 백업: 태그 `pre-design-d1-2026-12-13` · 브랜치 `backup/pre-design-d1-2026-12-13` · 운영 배포 `dpl_Er627XHvNebNGEu2ZSbqG2aatUDy` (docs/backup/PRE_DESIGN_D1_BACKUP_2026-12-13.md)
> 디자인 원천: 디자인 보드 v15 (slug 0e0f8dbd-3e30-4873-9159-471ffb338ff8, Main15 / PageCare15 / PageOrders15 / PageSeed15 / PageControl15 / PageSettings15 / PageStudio15) + 아래 §2 변경분.

## 0. 원칙
- 기능 100% 유지: 35개 라우트·API·데이터 흐름·버튼 동작을 바꾸지 않는다. 바뀌는 것은 껍데기(셸·토큰·컴포넌트 스타일)뿐.
- 단계별 PR(Phase 1~4). 각 PR: tsc 0 → Preview 배포 → Desktop 브라우저 실측 → 병합. main 직접 push 금지.
- 이름 원천 = src/lib/i18n/garden-nav.ko.json (항목별 `en`은 이미 존재. 상위 그룹 `en`만 추가).
- 손글씨 서체(olivia-hand.woff2, 개인 사용): 영문 글자와 ! . : ? 만 있음 → 숫자·한글·쉼표·아포스트로피를 이 서체로 쓰지 않는다(숫자는 영어 단어 또는 Plex Mono).
- 금지 유지: JSX 이모지, new PrismaClient(), 네이버 쓰기, 디스코드 실발송, extensions/ 수정.

## 1. Phase 계획
| Phase | 범위 | 주요 파일(write set) |
|---|---|---|
| 1 토큰 | 색 5종·서체 등록(olivia-hand, Pinyon Script, IBM Plex Mono, Playfair italic)·직각 상자·1px 잉크선·그림자 0·맥 창·버튼·태그·손그림 경계선 공통 클래스 | src/app/globals.css, tailwind.config.ts, src/app/layout.tsx, src/app/fonts/, public/garden/ |
| 2 셸 | 헤더(로고 150 + 꼬띠 알림), 대시보드 메뉴(굵은 단선) / 작업 페이지 메뉴(빨강 띠) + 종이 제목 영역, 드롭다운, 모바일 서랍, 맥 알림 배너 | src/components/layout/*, src/lib/i18n/garden-nav.ko.json, 신규 src/components/garden-shell/* |
| 3 대시보드 | 사진 정원 레이어(cqw, layout14 값) + 오브젝트 배지(실데이터) + 작업대(오늘 돌볼 다섯 가지·정원 장부·작업 서랍) | src/app/dashboard/*, 신규 src/components/garden-scene/* |
| 4 작업 화면 | 꽃밭 돌보기 → 주문 → 씨앗 심기 → 꽃단장 작업실 → 관제탑 → 정원 설정 순서로 스타일만 교체 | 각 page.tsx의 표현 컴포넌트 |

## 2. 2026-12-13 추가 변경분 (v15 대비)
1. 헤더 왼쪽 = 꼬띠 알림 아이콘: 빨강 선 편지 + 오른쪽 위 꽃(전체 빨강 채움, 가운데 흰 원 없음). 종 없음. 옆에 빨강 손글씨 한 줄 = 앱 상태에 따라 바뀌는 문구(우선순위 1개).
2. 상태 변화 시 맥 알림 배너: 오른쪽 위에서 내려오는 작은 맥 창(12px 라운드, 1px 잉크, 그림자 없음, 신호등 3색, 'Kkotti · now'), 한글 본문 + 영문 위트 한 줄 + 이동 링크. 약 6초 후 자동으로 들어가고, 아이콘을 누르면 최근 알림 목록. 같은 알림은 한 번만(읽음 상태 = localStorage, 서버 저장 없음).
3. 상단 메뉴: 기본 영문 = IBM Plex Mono(디자인 price check 숫자 서체, 대표님 확정 — 레퍼런스는 타자기풍 고정폭 굵은 소문자). 상위 메뉴 Plex Mono 600 소문자, 드롭다운 하위 항목 Plex Mono 400. Plex Mono는 앱에 아직 없음 → layout.tsx Google Fonts 링크에 IBM+Plex+Mono:wght@400;600 추가, 마우스 올림·키보드 포커스 시 한글. 현재 위치 = 타원 안 메뉴명(유지). 폭 흔들림 방지: 영문/한글을 같은 칸에 겹쳐 넓은 쪽 폭 고정. aria-label = 한글. 모바일 서랍은 한글 + 영문 작게.
4. 정원 속 꼬띠 말풍선 = "오늘 돌볼 꽃들입니다" + 빨강 원 숫자 배지(실제 할 일 수, 0이면 배지 숨김).
5. start 버튼 = 한 획 손그림 타원(path 1개, 겹선 없음). 평소 채움 잉크·한글 흰색·영문 핑크 / 호버 채움 없음·한글 잉크·영문 빨강.

### 꼬띠 알림 우선순위 (데이터 원천은 기존 API 재사용, 새 판정 금지)
| 순위 | 조건 | 손글씨 문구 | 배너 한글 |
|---|---|---|---|
| 1 | 연동·크론 실패(관제탑 기존 상태) | uh oh. the garden gate is stuck | 연동 점검이 필요해요 |
| 2 | 새 주문 | psst... a love letter just arrived | 새 주문 N건이 도착했어요 |
| 3 | 오늘 할 일 > 0 | psst... {five} blooms need you | 오늘 돌볼 꽃이 N개 있어요 |
| 4 | 가격 다시 보기 대상 > 0 | some prices need a little sun | 가격을 다시 볼 상품이 있어요 |
| 5 | 없음 | all quiet in the garden | (배너 없음) |

## 3. 검증 체크리스트(각 PR)
- 35개 라우트 접속·메뉴 이동, 드롭다운 키보드 조작, 1440/834/390 폭.
- 대시보드 숫자 = DB 실측 대조. 저장·발행 버튼은 누르기 직전에서 멈춤.
- 콘솔 오류 0, tsc 0.

### 상위 메뉴 영문 이름 (garden-nav.ko.json sections[].en 으로 추가)
| ko | en |
|---|---|
| 정원 일지 | garden diary |
| 꿀통 창고 | honey pantry |
| 온실 아틀리에 | seed atelier |
| 꽃밭 돌보기 | bloom bed |
| 주문 관리 | love letters |
| 고객 | guest book |
| 공급사 관리 | neighbors |
| 정원 설정 | garden shed |
(확정 15:30: 상단 8개는 v15 시안 docs/design/d1-reference/Main15.dc.html의 nav 그대로. JSON 매핑 = home 섹션 → '정원 일지'(드롭다운: 정원 일지·시장 분석·성장·관제탑) / products 섹션의 항목 3개(꿀통 창고·온실 아틀리에·꽃밭 돌보기)가 각각 상단 / orders·supplier·settings는 그 섹션의 단일 항목 이름(주문 관리·공급사 관리·정원 설정) / customer 섹션 → '고객'. 영문은 상단에 보이는 단위(섹션 또는 항목)에 navEn 필드로 둔다. 라우트·JSON 섹션 구조는 그대로.)

## 4. 이후로 미룬 것 (대표님: 앱 적용 후 진행)
- 작업 페이지 빨강 띠 메뉴 추가 요청.
- 정원 오브젝트 추가 개선·업데이트.
- 배송 불일치 116개 DB 동기화 GO.
