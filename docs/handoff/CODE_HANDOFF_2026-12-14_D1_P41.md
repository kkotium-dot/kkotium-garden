# CODE_HANDOFF 2026-12-14 — D1 P4.1 (대표님 12-14 17:28 피드백 전체)

근거: 대표님 캡처 7장 + Desktop 운영 실측(playwright, kkotium-garden.vercel.app).

## 1. 본문 서체가 Pretendard가 아님 (근본 원인 확정)
- 실측: body·h1·p·button·span 전부 font-family "Gowun Dodum" (main 안 텍스트 요소 238개). Pretendard는 로드만 되고 안 쓰임.
- 원인: 예전 DASHBOARD-SHELL Phase 2에서 --font-body / --font-read를 Gowun Dodum으로 둔 값이 남아 있음(layout.tsx 주석 'Gowun Dodum = body').
- 수정: 가독용 텍스트 전부 Pretendard. --font-body·--font-read = Pretendard, -apple-system, sans-serif. Gowun Dodum·Black Han Sans·Caprasimo·Poppins·Noto Serif KR 링크는 사용처 grep 후 안 쓰면 제거(Noto Serif KR은 상세페이지 프리셋 렌더러가 쓰므로 유지 여부 확인). 장식 서체(Olivia Hand·Pinyon·Playfair·Plex Mono)는 지정된 장식 자리에만.
- 확인: 위와 같은 방식으로 main 안 텍스트 요소의 서체 분포를 측정해 Pretendard가 대다수인지 회신.

## 2. 큰 화면에서 전체가 작아 보임 (비율 규칙)
- 실측: 정원 대지 이미지 폭이 1440·1728 모두 1220px로 고정(최대 폭 상한). 넓은 모니터에서 정원·글자·메뉴가 화면 대비 작아짐. 대표님이 창을 줄였을 때의 비율이 적당하다고 함.
- 규칙: 기준 폭 1440 = 배율 1. 1440 이상은 배율 = clamp(1, 화면폭/1440, 1.5)로 정원·헤더·메뉴·작업대·글자 크기를 함께 키운다(CSS 변수 --ui-scale, 크기를 rem/calc로). 1024~1439는 지금 반응형 그대로, 1024 미만은 서랍.
- 확인: 1440·1728·1920·2560 폭에서 정원 대지가 화면 폭의 약 75~80%, 메뉴 글자 크기 비율이 1440과 같은지 스크린샷으로 회신. 줄였을 때 깨짐 없음(1100·1024·834·390).

## 3. 작업 페이지 제목 영역
- 경로 알약(PRODUCTS / Crawl): 둥근 알약 → start 버튼과 같은 손그림 한 획 타원(path 1개). 색 그대로: 구역 = 잉크 채움 + 흰 글자, 화면 = 잉크 선만.
- 배경 종이 흐림: 지금 1600px 이미지를 넓은 띠에 늘려서 흐렸음. 교체 → public/garden/d1/paper_pink_strip.webp(1440×280) + paper_pink_strip@2x.webp(2880×560, 원본 6000px에서 잘라 만든 선명본). background-image: image-set(1x, 2x), background-size: cover. paper_pink_hd.webp 사용처 전부 교체.

## 4. 대시보드 'Today's Garden' — 시안과 다름
- 지금: 흰 표(SALES·ORDERS·PAYOUT·DECIDE + 줄 목록).
- 시안(docs/design/d1-reference/Main15.dc.html .ledger·.stamp·.lace-strip): 우표 테두리 안에 제목줄 종이 질감(paper_a), 줄은 종이 질감(paper_b), 칸 머리글 빨강 Plex Mono(LISTED·MARGIN·ORDERS·FEE), 아래 상태 줄(공급사 품절·판매종료·공급처 폐쇄·옵션 일부 품절·예비 공급처 판매 중·미발행 정리 제안). CSS는 시안의 .ledger/.stamp/.stamp-in/.stamp .kpi 그대로 옮기고 숫자는 기존 API.
- 신규 주문 말풍선(회색 둥근 툴팁)이 표 위에 떠 있음 → 맥 이름표 스타일 또는 제거.

## 5. 대시보드 하단 — 아직 옛 디자인
- 시스템 상태·상품 건강·받은 편지함·관제탑·더보기 카드: 둥근 모서리·초록 테두리·그림자 등 옛 스타일. 상자 규칙(직각·1px 잉크·그림자 없음, 상태 색은 앱 4색 + 잉크) + 데이터 = 흰 종이로 정리. 기능·링크 그대로. 하단 성경 구절 띠는 시안 VERSE 스타일(빨강 Playfair 이탤릭, 물결 핑크 띠 대신 손그림 경계선).

## 6. 해·달 스위치 (대표님 확정: 점선 알약 스위치, 맥 OS 스위치 동작)
- 손그림 알약 테두리(점선) + 흰 동그라미 손잡이가 미끄러지는 스위치. 낮 = 연한 바탕·왼쪽에 해, 밤 = 잉크 바탕·오른쪽에 달. 0.45초 살짝 튕기는 이동.
- 아이콘 2안 중 대표님 선택 대기(①귀여운 해·웃는 달 일러스트 / ②빨강 해·핑크 달 선). 이모지 문자는 쓰지 않는다(SVG 일러스트로).
- 밤 화면 연출은 컨셉보드 승인 전 → 지금은 스위치 상태(data-theme)만.

## 7. 로그인 화면 (데이터 레인 SEC-LOGIN과 같은 PR이면 디자인만 이 문서 기준)
- 핑크 배경 + 가운데 맥 창(신호등·'꽃틔움 정원 문' 제목) + 손글씨 'welcome back' + 비밀번호 칸 1개 + 빨강 버튼 '정원에 들어가기' + 오늘의 인용구 1줄. 틀리면 '열쇠가 맞지 않아요' 흔들림.

## 확인 공통
tsc 0, 콘솔 0(1440·1100·1024·1000·834·390 + 1728·1920·2560), 기능·라우트·API 변경 없음, JSX 이모지·한글 주석 금지.
