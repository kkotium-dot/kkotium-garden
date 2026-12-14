# CODE HANDOFF 2026-12-14 D1 P4.3 — 대표님 20:46 피드백

기준 main: f8fa712 (#36·#37 병합). 컨셉보드 v2: https://claude.ai/artifact/AGP12kDXriLzcYs4vvrEzy

## A. 디자인 레인
1. 크기 15% 축소: 지금 --ui-scale = clamp(1, 100vw/1440, 1.5) → 넓은 화면 배율을 0.85배로. --ui-scale = clamp(1, 100vw/1694, 1.275)(1440 이하 1 그대로). 1728 기준 1.2 → 1.02. 1440·1728·1920·2560 스크린샷.
2. 헤더 로고 줄 정렬: 로고가 같은 줄의 꼬띠 알림·검색·스위치보다 위로 떠 보임. .gd-head__top 세 칸을 같은 세로 중심선(align-items:center)으로 맞추고, 로고 높이 기준으로 위아래 여백 대칭. 834·390 포함 확인.
3. 헤더 검색 글자 검정: 입력 글자·안내 글씨(placeholder)·돋보기·밑줄 모두 잉크 #201010(안내 글씨는 잉크 70%까지만, 회색 금지). #37에서 빨강으로 바꾼 .gd-head input::placeholder를 잉크로. 서랍 검색도 같은 규칙.
4. 스위치 오른쪽 점 3개(ShellControls: 장식 강도·팔레트) 제거 — 대표님 승인. 헤더에서 컴포넌트 제거하고, 다른 곳에서 쓰는지 grep 후 안 쓰면 파일 정리 여부만 회신(삭제는 하지 않음).
5. 해·달 스위치 확정안(보드 '해·달 스위치 확정안'): 대표님 손그림 해(public/garden/d1/icon-sun-hand.svg)·달(icon-moon-hand.svg)을 스위치 밖 양옆에 선으로만(바탕 없음, fill=currentColor로 인라인 SVG). 스위치 = 손그림 실선 알약 60×36, 하늘 창문: 낮 #FFF3F9 + 작은 구름, 밤 잉크 + 핑크 별 4개 반짝임(1.4~1.9s 교차), 손잡이 낮 #FFA2D7 채움 / 밤 흰색, 0.45s 튕김. 켜진 쪽 아이콘만 색(색 조합은 대표님 선택 대기 — 기본값 ① 해 #E62310 · 달 #201010), 꺼진 쪽 잉크 28%. 줄임 모션 설정 시 반짝임 끔.
6. 맥 폴더 이름표: 대시보드 작업 서랍 .gd-fold(GardenDesk.tsx) 이름표를 정원 이름표와 같은 맥 규칙으로 — 가운데 정렬·최대 2줄·말줄임, 첫 클릭 = 선택(빨강 둥근 이름표 + 폴더 아이콘 brightness .82), 두 번째 클릭 = 이동, 바깥 클릭·Esc = 선택 해제, 키보드 Enter = 이동. 앱 안 다른 폴더 모양 UI가 있으면 grep으로 찾아 같은 규칙(목록 회신). 밤 둘째 줄 문구는 docs/design/APPROVED_COPY_QUOTES_2026-12-14.md.
7. 밤 연출(data-theme="night")은 (가) 잉크 종이 확정이지만 화면 적용은 스위치·폴더가 끝난 뒤 P4.4로 따로 지시.
금지: 기능·라우트·API 변경(4번 제거 제외), JSX 이모지, 한글 주석, 네이버 쓰기. tsc 0, 콘솔 0(390~2560).

## B. 데이터·엔진 레인
1. QUOTE-ROTATION: #33 브랜치의 src/lib/garden/garden-quotes.json을 APPROVED_COPY_QUOTES_2026-12-14.md의 JSON 그대로(낮 12·밤 8·특별 4). allDoneNight·milestone 키 추가 처리.
2. ORDER-SYNC 원인 재조사 — 수면 가설 기각: 12-14 20:05 실패 당시 맥은 깨어 있었고(디스플레이 켜짐 4시간+), 프록시(3001)·Funnel 정상. Vercel 로그에는 /api/cron/order-sync의 'upstream failed: 200 unavailable' 한 줄만 있고 같은 시각 /api/naver/orders 자체 로그(total failure 줄)가 없음, detail 필드도 비어 있음. 의심: (a) 내부 fetch가 다른 배포·도메인(NEXT_PUBLIC_APP_URL 값)으로 가고 있음 (b) Next fetch 캐시로 옛 응답을 받음. 확인: fetch에 cache:'no-store' 명시, 대상 URL 호스트와 응답 헤더(x-vercel-id·x-vercel-cache·age)를 cron 로그에 남기기, 내부 호출 대신 공용 함수 직접 호출 검토. 12-12까지 성공 → 12-13부터 실패, 그 사이 배포 차이도 확인.
3. SEC-LOGIN #33: APP_PASSWORD 입력됨(12-14 20:44), APP_SESSION_SECRET 아직 없음 → 대표님 입력 후 Desktop 병합. 그 전까지 rebase만.
금지: 네이버 PUT/POST, 디스코드 실발송(크론 수동 실행 포함), extensions/, JSX 이모지, 한글 주석, new PrismaClient(). tsc 0.
