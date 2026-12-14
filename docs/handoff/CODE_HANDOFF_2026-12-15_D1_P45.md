# CODE HANDOFF 2026-12-15 D1 P4.5 — 대표님 00:27 결정

기준 main: (#39·#40 병합 후 해시는 Desktop 회신 메시지 참고). 보드 v4: https://claude.ai/artifact/21SUhQUsXgBK6MebLhDHdq

## A. 디자인 레인
1. P4-WORKBG = B: #FFC2E3는 대시보드 작업대(.gd-desk 영역)만. 작업 화면(.gd-work: 주문·관제탑·꽃밭 돌보기 등) 바탕은 연한 작업대 #FFF3F9로 되돌림(디자인 규칙: 첫 화면은 진하게, 작업 화면은 연하게). 하단 구절 띠 위 칸은 화면마다 그 화면 바탕색과 이어지게 — 대시보드 #FFC2E3, 작업 화면 #FFF3F9, 점선은 경계 위 그대로.
2. 로그인 재디자인(보드 v4 DAY A + NIGHT, 대표님 승인):
   - 공통: 화면 가운데 정원 게이트(public/garden/d1/g_gate.webp), 열린 문 사이에 로그인 창, 맨 위 핑크 실 레터링(public/garden/d1/night/yarn_less_ordinary.webp), 창 아래 오늘의 문장(낮/밤 묶음). 비밀번호 칸 바탕 #FFC2E3 + 잉크 1px. 흔들림·잠금 기능 그대로.
   - 문구(영어, 보드 추천안): 버튼 Let me bloom in / 칸 이름 GARDEN KEY / 칸 안 whisper the password / 창 안 한 줄 낮 knock knock, it's your garden · 밤 shh... the garden is sleeping / 틀림 oops, wrong key. try again? / 진행 중 opening the gate... — login.strings.ko.json(파일명 유지)에 키로.
   - 낮 06:00–18:59 KST: 핑크 종이 바탕(paper_pink_strip + @2x), 실 문장 뒤에 데님 조각(public/garden/d1/night_denim_tile.webp) — 직사각형 아님, 가위로 투박하게 오린 불규칙 가장자리(clip-path 다각형 10~14점, 살짝 기울임 -2°), 핑크 스티치 점선 테두리, 흰 맥 창 '꽃틔움 정원 문'.
   - 밤 19:00–05:59 KST(저장된 kk-theme이 있으면 그것 우선): 잉크 종이(public/garden/d1/night/night_ink_paper.webp) + 핑크 별 5~6개 반짝임, 게이트는 brightness .62, 창 = 찢은 핑크 종이 카드(night_pink_card.webp), 맥 제목줄 없음, 대신 잉크 테이프 라벨 '꽃틔움 밤 정원 문'(카드 밖으로 걸치게, clip 밖), 버튼 잉크 바탕 핑크 글씨.
   - 첫 렌더 시각 계산 금지(#427): 서버에서 KST 낮/밤 판정값을 내려주거나 마운트 후 전환.
3. 특별 문장 9개 화면 연결(대표님 전부 승인): B의 gardenSignals 값으로 아치/밤 인용구 자리에 특별 문장 우선 표시. 문구 원문 docs/design/APPROVED_COPY_QUOTES_2026-12-14.md 하단 '특별 문장 확장' 표.
금지: 기능·API 변경, JSX 이모지, 한글 주석, 네이버 쓰기. tsc 0, 콘솔 0(390~2560).

## B. 데이터·엔진 레인
1. 특별 문장 문구를 garden-quotes.json special에 추가(원문 위 표), 우선순위 = 표 순서. 리뷰는 데이터 없음 → 키만 두고 비활성.
2. scripts/verify-category-regression.sh: 운영 API 호출에 Authorization: Bearer $CRON_SECRET 헤더(미들웨어가 /api Bearer 통과) — 폐기하지 말고 살림.
3. INGEST_TOKEN: 대표님이 Vercel에 넣은 뒤 Firefly 드라이버(문서·스크립트 위치 회신)에 x-ingest-token 헤더 추가 방법을 docs에 한 단락.
4. 10:05 order-sync·08:57 cron/daily 결과 확인 회신(durationMs, outcome).
금지: 네이버 PUT/POST, 디스코드 실발송(크론 수동 실행 포함), extensions/, JSX 이모지, 한글 주석, new PrismaClient(). tsc 0.
