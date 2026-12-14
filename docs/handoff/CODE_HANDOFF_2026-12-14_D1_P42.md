# CODE HANDOFF 2026-12-14 D1 P4.2 — 버그 2건 + 색 규칙 + 밤 정원 준비

기준 main: 4db0d86 (#34·#35 병합, #32 닫힘). 컨셉보드: https://claude.ai/artifact/AGP12kDXriLzcYs4vvrEzy (대표님 승인 전 항목은 손대지 않음)

## 1. 꼬띠 오버 시 흰 오림 테두리 사라짐 (버그, 바로)
- 원인: src/app/globals.css `.gd-kkotti img` 기본 filter = 흰 drop-shadow 4개(오림 테두리) + 그림자. `.gd-kkotti:hover img, :focus-visible img`가 filter 전체를 덮어써 흰 테두리 4개가 빠짐.
- 수정: hover/focus filter = 기본 흰 drop-shadow 4개를 그대로 앞에 두고 핑크 빛 2개를 뒤에 덧붙임. filter를 덮어쓰는 다른 hover 규칙이 있는지 globals.css 전수 확인(흰 테두리가 있는 요소는 꼬띠 1곳이 확인됨).
- 검증: 대시보드 정원 꼬띠 마우스 올림·클릭·Tab 포커스 때 흰 테두리 유지, 390 터치 첫 탭도 동일.

## 2. 상단 '상품이나 메뉴 찾기'가 회색 (버그, 바로)
- 원인: globals.css 101행 `::placeholder { color: #999999 !important; }`(옛 전역 규칙)이 `.gd-head__search input::placeholder { color: var(--gd-red) }`를 !important로 이김.
- 수정: 전역 회색 규칙을 D1 셸 밖으로 한정(예: `:where(:not(.gd-head__search, .gd-login)) > ::placeholder` 대신 D1 입력칸 규칙에 !important를 주는 방식 중 단순한 쪽). 모든 gd-* 입력칸(헤더 검색·로그인 비밀번호·서랍 검색 등) placeholder를 전수 확인해 D1 색으로.
- 같은 원인 전수: globals.css에서 `!important`가 붙은 전역 색·글꼴 규칙 목록을 뽑아 D1 셸 요소(gd-*)에 걸리는 것이 있는지 확인하고 결과를 회신에 적기.
- 검증: 헤더 검색 placeholder·아이콘·밑줄 모두 빨강 #E62310.

## 3. 색 규칙 위반 정리
- ThemeToggle.tsx Moon 선색 #F06BAA → 앱 4색 밖. 스위치 재디자인(대표님 선택 후) 전까지는 #FFA2D7로만 교체.
- src 전체에서 4색(#E62310·#FFA2D7·#FFC2E3·#FFF3F9) + 잉크 #201010 + 흰색 외 하드코딩 색이 D1 셸·대시보드에 있는지 grep 목록만 회신(고치지는 말고 목록).

## 4. 밤 정원 준비 자산 (커밋됨, 아직 연결 금지)
- public/garden/d1/night/: night_ink_paper.webp(2560)·night_ink_paper_sm.webp(1280)·night_pink_card.webp·yarn_less_ordinary.webp·yarn_think_outside_the_vase.webp
- public/garden/d1/: icon-sun-hand.svg·icon-moon-hand.svg·icon-moon-hand-pink.svg(대표님 손그림, 빨강/핑크)
- 스위치·밤 배경·잠든 이름표·인용구 원문은 대표님 승인 후 P4.3으로 지시.

금지: 기능·라우트·API 변경, JSX 이모지, 한글 주석, 네이버 쓰기. tsc 0, 콘솔 0.
