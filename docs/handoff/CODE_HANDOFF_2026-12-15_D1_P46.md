# CODE HANDOFF 2026-12-15 D1 P4.6 — 대표님 01:23 피드백

기준 main: 6b78222 (#41·#42 병합 = 21cde97, 정원 오브젝트 9개 교체). 보드 v5: https://claude.ai/artifact/Y3HyV22s8wAhXY1oyePgZ3

## A. 디자인 레인
1. 작업 페이지 제목 아래 경계선(GardenPageTitle의 .gd-cut): 하단 구절 띠와 같은 수정 — 점선을 제목 종이와 작업 영역(#FFF3F9) 경계 위에 정확히(높이 0 + top -7px), 점선 아래 흰 틈 제거. 운영 실측: /products·/orders 제목 아래 흰 줄 약 9px. 제목 영역 쓰는 모든 작업 페이지 + 콤팩트 제목(.gd-title--compact)까지 전수, 화면별 스크린샷.
2. 손그림 알약(.gd-pill): 지금 START_PATH는 닫힌 매끈한 타원이라 작은 크기에서 일반 알약처럼 보임. 한 획 열린 고리로 교체 — 약 1.08바퀴, 끝이 시작점을 살짝 지나쳐 겹침, 반지름 3~4% 흔들림, stroke 1.5, 알약보다 사방 3~4px 크게. 채운 알약은 잉크 면을 선에서 2~3px 어긋나게(오프 레지스터). 보드 v5 '손그림 알약' 그대로. hand-paths.ts에 PILL_LOOP 경로 추가(START_PATH는 start 버튼용으로 유지).
3. 꼬띠 호버: 시안부터 빛만 있었음 — 정원 오브젝트와 같은 문법 추가: 올림/포커스 = rotate(-6deg) translateY(-.6cqw) scale(1.06) + 흰 테두리 4겹 유지 + 핑크 빛, 누름(:active) = rotate(4deg) scale(.96), 0.35s 튕김, 줄임 모션 시 빛만.
4. 정원 오브젝트 교체 후 배치 점검: 새 게이트 벽(g_gatewall13)이 예전보다 돌담이 높아 Picnic Cart(꽃수레)와 이름표를 가림(1440 실측). 좌표 검사로 겹침·길 침범을 찾아 최소 이동(꽃수레를 위·왼쪽으로, 또는 벽 폭 조정) 후 이동 목록 회신. 새 그림 크기 틀은 예전과 같음(파일만 교체).
5. 하루 마감 카드(Tonight's Garden, 보드 v5 — 대표님 승인): 밤 모드 대시보드 맨 위(정원 위). 날짜·시각(마운트 후) → 실 레터링 → 찢은 핑크 종이 카드: 숫자 4개(SALES 지난주 같은 요일 대비 · ORDERS 첫 주문 시각 · SHIPPED 완료/전체 · DECIDE 처분 대기·오늘 살린 수) → TOMORROW 내일 할 일 최대 3개(남은 발송·품절 대체·마진 경고 중 숫자 있는 것만) → 오늘의 밤 문장 + 'xo kkotti' 서명 → 버튼 '하루 닫기'(접힘, 그날 다시 안 펼침, 한 줄 'the garden is asleep. you should be too.' + 다시 열기) · '이미지로 저장'(카드 PNG, 외부 전송 없음). 값은 B 레인 API. 첫 렌더 시계 금지(#427).
6. 제목 띠 바탕: 대표님 선택 대기(A 현재 / C 캔버스 앱 핑크 추천 / D 거친 윗가장자리 / E 레이스+새틴 라벨) — 선택 후 지시.
금지: 기능·API 변경, JSX 이모지, 한글 주석, 네이버 쓰기. tsc 0, 콘솔 0(390~2560).

## B. 데이터·엔진 레인
1. 하루 마감 카드 값: /api/dashboard/stats(또는 전용 summary 필드)에 todayClose{salesToday, salesSameWeekdayLastWeek, ordersToday, firstOrderAt, shippedToday, ordersToShipToday, decisionsPending, rescuedToday, tomorrow[]} — 기존 판정 재사용, 5분 캐시, 전송량 추정 보고.
2. CAT-REGRESSION 승인: '우아한 헤어핀 액세서리' → 출산/육아로 가는 분류 회귀 원인 찾아 수정(로컬 카테고리 데이터만, API 호출 금지), 회귀 스크립트 11/11 통과 회신.
3. 10:05 order-sync·08:57 cron/daily 결과 회신(이전 지시 유지).
금지: 네이버 PUT/POST, 디스코드 실발송(크론 수동 실행 포함), extensions/, JSX 이모지, 한글 주석, new PrismaClient(). tsc 0.
