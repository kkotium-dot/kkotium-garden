# CODE HANDOFF 2026-12-15 D1 P4.7 — 대표님 03:49 피드백

기준 main: 900e46e (#43·#44 병합 9db99f8, 자산 커밋). 보드 v6: https://claude.ai/artifact/A7DPSdKozfQZy9uUTQjuMx · 정원 배치 도구: https://claude.ai/artifact/BgdMwsbgUGC6uHTZtNmnC4

## A. 디자인 레인
1. 제목 띠 바탕 = C: paper_canvas_strip.webp + @2x(image-set)로 교체(제목 영역 전 화면). 기존 paper_pink_strip은 지우지 말 것(헤더·강조용으로 계속 씀).
2. 채운 손그림 알약: 겹친 선 빼고 잉크로 채운 고리 면 하나만(선 알약은 지금 그대로).
3. Today's Garden 영수증 재구성(보드 v6 '영수증 정원표' 그대로, 레퍼런스 = 트랙리스트): 바깥 흰 우표 종이 — 우표 구멍은 사방 고르게(지금 아래쪽만 어긋남; mask = radial 구멍 round + 가운데 linear 채움 2겹) → 안쪽 흰 종이 잉크 1px → 핑크(#F7C6DA 계열은 쓰지 말고 #FFC2E3) 제목 칸 'TODAY'S GARDEN'(대문자 세리프 + G 한 글자 필기체 빨강) → 검정 1.5px 선 2줄 사이 정보 4칸(LISTED·MARGIN·ORDERS·FEE, 칸 이름 아주 작은 핑크 대문자, 값 타자기체) → 연빨강 가로줄 핑크 종이 목록(STATUS 6줄 gardenLedger + TODAY 발송할 주문·가격 다시 보기, 타자기 대문자, 오른쪽 숫자, 강조 숫자 빨강) → 아래 오늘 문장 + 'kkotium' 서명 → 왼쪽 뒤 레이스(g_lace.webp) · 오른쪽 아래 폴라로이드(꼬띠 심볼 + 은빛 별 sky/star_a). 글꼴: Cormorant SC(제목·칸 이름), Special Elite(값·목록) — 구글 무료, next/font로.
4. Tonight's Garden(밤 하루 마감)도 같은 영수증 문법(보드 v6): 정보 4칸 SALES·ORDERS·SHIPPED·DECIDE, 목록 TODAY(첫 주문·지난주 같은 요일 대비·오늘 살린 상품·남은 발송) + TOMORROW 체크 3줄, 'xo kkotti', 폴라로이드에 달. '이미지로 저장' 버튼 제거(대표님 의견), '하루 닫기'만.
5. 정원 하늘: 해(sky/sky_sun.webp) 동쪽=오른쪽 위, 40초에 한 바퀴 아주 천천히 회전 / 달(sky/sky_moon.webp) 서쪽=왼쪽 위 살짝 흔들림 / 밤에는 은빛 별(sky/star_a~e) 4~6개 반짝임. 낮엔 해만, 밤엔 달+별. 줄임 모션이면 정지.
6. 새 게이트: 대시보드 정원 g_gatewall13 → g_gate_kkotium.webp(돌담 없는 은빛 KKOTIUM 게이트, 왼쪽 기둥에 우체통). 누르는 자리 2개 갱신 — 게이트 = 가운데 문, 우체통(Love Letters) = 왼쪽 기둥 우체통 위. 이름표 위치도 따라 이동. 기본 좌표는 대표님이 배치 도구로 보내 줄 값으로 덮어씀 — 그 전엔 left 37 · top 58 · width 26 임시.
7. 배치 값 데이터화: GardenScene.tsx의 OBJECTS·HOTSPOTS·꼬띠·플라밍고·새틴·게이트·해·달 좌표를 src/lib/garden/garden-layout.json 한 파일로 빼기(키·left·top·width·height·rot·outline·z·visible). 흰 테두리는 그림에 굽지 않고 CSS로: raw/ 폴더의 테두리 없는 그림 + outline:true면 drop-shadow 4겹(두께 = outlineThicknessCqw, 기본 .2cqw). 대표님이 배치 도구 '배치 복사' 결과를 주면 Desktop이 이 JSON에 그대로 붙임. 버드나무는 지금 운영에 새 그림(굽힌 테두리)으로 바뀌어 있음.
8. 로그인 재디자인 2차(보드 v6 '로그인'): 낮 바탕 = 빨강 캔버스(#E62310 + paper_canvas_strip 질감 multiply)로 바꾸고 데님 조각은 뺌(빨강 위 핑크 실이 가장 또렷), 해 오른쪽 위. 가운데 새 KKOTIUM 게이트 전체가 보이게, 창은 게이트 아래쪽에 살짝 겹치게. 비밀번호 칸 앞 열쇠구멍(sky/keyhole.webp), 창 오른쪽 위 열쇠(sky/key.webp): 입력하면 열쇠가 다가오고, 맞으면 열쇠가 구멍으로 들어가 돌고(0.7s) 게이트가 열리며(문 열림 1.2s) 'come on in, bee!' 뒤 이동, 틀리면 열쇠가 튕기고 창 흔들림 + 'oops, wrong key. try again?'. 밤 = 잉크 종이 + 은빛 별 반짝 + 달 왼쪽 위 + 게이트 brightness .72 + 찢은 핑크 카드. 줄임 모션이면 애니메이션 없이 바로.
금지: 기능·API 변경(로그인 처리 로직 그대로), JSX 이모지, 한글 주석, 네이버 쓰기. tsc 0, 콘솔 0(390~2560).

## B. 데이터·엔진 레인
1. 스토어 이미지 만들기 준비(대표님 아이디어 승인 대기 — 설계만): 템플릿 4종(카카오톡 채널 메시지·이벤트 배너·신상품 영수증 카드·상세 맺음말/공지)에 필요한 데이터(상품명·가격·대표이미지 URL, 신상품 기준) 조회 함수 초안과 이미지 크기 공식 기준(카카오 채널 이미지 권장 크기·네이버 상세 폭) 1차 출처 확인 결과만 docs에 정리. 화면·크론 추가 없음.
2. 10:05 order-sync·08:57 cron/daily 결과 회신(유지).
금지: 네이버 PUT/POST, 디스코드 실발송, extensions/, 화면 파일, JSX 이모지, 한글 주석, new PrismaClient(). tsc 0.
