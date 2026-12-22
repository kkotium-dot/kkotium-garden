# D1 — 손글씨 서체 한 파일 정리 (2026-12-22)

## 바꾸는 법
`src/lib/garden/fonts.ts` 한 파일.
- 한글: 폰트를 `public/fonts/`에 넣고 `HAND_KO_URL`만 채운다. 한글 글자에만 적용된다.
- 영문: `handFont`의 `src`와 `HAND_LATIN_URL`(캔버스용) 두 줄. next/font는 상수를 받지 않아 따로 적는다.

## 손글씨에 한글이 나오면 가는 곳 (슬롯이 빈 지금)
화면: Jheri Curls → Jheri 대체(Arial) → (빈 슬롯) → Sacramento → cursive → **기기의 기본 한글 글꼴**(맥·아이폰 Apple SD Gothic Neo, 윈도우 맑은 고딕 — 추정, 실측 안 함). 앱 본문 글꼴 Pretendard로는 가지 않는다.
스토어 이미지(캔버스): Jheri → (빈 슬롯) → Pinyon Script → cursive → 기기 기본 한글 글꼴.

지금 손글씨 문구는 전부 영문이라 한글이 나오는 곳은 없다. 아래가 손글씨를 쓰는 자리다.

| 자리 | 문구 | 문구 위치 |
|---|---|---|
| 로그인 한 줄·버튼 | knock knock… / shh… / Let me bloom in / opening the gate... | `login.strings.ko.json` |
| 페이지 제목 손글씨 | 메뉴 영문명 (`handSafe`가 한글을 지움) | `nav-model.ts` |
| 꼬띠 말풍선·배너 | uh oh… / psst… 등 | `garden-shell.strings.ko.json` |
| 대시보드 정원·작업대 | Kkotium Garden · start here · the desk · 쪽지 2줄 · xo kkotti · price check · view all | `garden-scene.strings.ko.json` |
| 영수증 | 빨간 G · 서명 kkotium / xo kkotti | 위 파일 · `TonightCard.strings.ko.json` |
| 꽃 돌봄 옆 띠 | price check · look closer | `CareSideStrip.strings.ko.json` |
| 스토어 이미지 | garden pick · N% OFF | `render-canvas.ts` |

Pinyon Script(오브젝트 이름표 등)는 손글씨 슬롯과 별개라 바꾸지 않았다.

## 운영 화면 확인 목록 (대표님 로그인 복구 후)
1. 대시보드: 대문 은박·흰 테두리 없음, 잔디 마스크가 그림으로 나옴, 대문이 잔디 안에 있음.
2. 대시보드: Honey Pantry 숫자 배지가 Wishing Willow 이름표를 가리지 않음(실제 숫자로).
3. 영수증 2종: 실제 값 표시, STATUS·TODAY 라벨 크기, 1440·834·390 넘침 없음.
4. 로그인: 낮 빨강 종이·밤 화면, 낙서가 겹치지 않음, 열쇠 버튼 동작.
5. 손글씨(Jheri Curls)가 위 표의 자리에 나옴.
6. 콘솔 오류 0.
7. `/store-images`: 상품 목록이 뜨고, 'garden pick'·쿠폰 글씨가 Jheri로 나오고, PNG 저장 됨.

## 검증
- tsc 0.
- 로컬 `/login`: 슬롯에 임시 한글 폰트를 넣어 `KK Hand KO` 로드 확인 후 되돌림(커밋에 없음).
- 스토어 이미지 캔버스는 로컬에서 그려 보지 않았다(타입 검사만).
- 누끼 교체·`garden-layout.json` 변경 없음.
