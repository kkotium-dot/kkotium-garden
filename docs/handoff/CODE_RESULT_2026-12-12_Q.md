# CODE RESULT — 2026-12-12 · Q 연동 상품 상세: 읽기 전용 미리보기 + 앱 형식으로 새로 만들기

- tsc 0 · 네이버 호출 없음 · 덮어쓰기 금지 지킴(저장 전엔 아무것도 안 바뀜, 원본은 저장 직전에 따로 보관)

## 바뀐 것 (꽃단장 2. 상세 캔버스 ③칸)
- 설명이 스마트에디터 HTML(또는 HTML 태그)이면 글 상자 대신 **'스토어 상세 미리보기 (읽기 전용)'**
  - 샌드박스 iframe(스크립트 실행 안 됨)으로 실제 모습대로 표시. 기존 DetailPreviewFrame을 그대로 씀
- **[앱 형식으로 새로 만들기]**: 확인 창 → 설명 칸만 비우고 글 상자로 전환
  - 저장 전에는 DB에 아무 변화 없음. 툴바 '되돌리기'로 원래대로 돌아감
  - ①한 줄 문구·②상세 이미지·④Q&A는 그대로 둠: 이미 넣은 값을 지우지 않으려고. 연동 상품은 보통 비어 있음
- 저장 시 원본 보관: `src/app/studio/store-description-action.ts`(서버 액션)
  - 원본 HTML을 `product_events`(type `DESC_STORE_ORIGINAL`, oldValue=HTML)에 **상품당 한 번** 기록
  - 보관에 실패하면 **저장 자체를 멈춤**(원본을 조용히 잃지 않음)
- **[스토어 상세로 되돌리기]**: 앱 형식 글을 쓰는 중이거나 저장한 뒤에도 보관본을 설명 칸에 다시 넣음(저장해야 반영)
- 스키마 변경 없음(ProductEvent 재사용) · 네이버 수정 발행 동작은 그대로(스토어센터 상세를 기본으로 보존)
- 파일
  - `src/app/studio/store-description-action.ts`(신규)
  - `src/components/studio/detail/useDetailCanvas.ts`(저장 전 보관, storeHtml 노출)
  - `DetailCanvasBoard.tsx` ③칸
  - `DetailCanvas.strings.ko.json` 문구 7개

## 실측 (로컬 dev → 운영 DB)
- 실제 연동 상품(플라티코 화분, 저장 안 함):
  - ③칸에 스토어 상세가 이미지로 렌더링됨(스크린샷)
  - [새로 만들기] → 빈 글 상자 + '저장 안 된 변경 있음'
  - [되돌리기] → 미리보기로 복귀, 변경 없음
- 저장 왕복은 테스트 상품 ZZ_TEST_Q(같은 HTML 복사본)로 확인:
  1. 새로 만들기 → 글 입력 → 저장: 설명 'ZZ 테스트 설명 글', product_events 보관본 1건(4,146자)
  2. 새로고침 → 되돌리기 → 저장: 설명이 원본 HTML(4,146자)로 복귀
  - 테스트 상품·이벤트는 삭제, DESC_STORE_ORIGINAL 0건
- 참고: 로컬 `.env`의 DB `connection_limit=1`이라 dev 서버 연결이 한 번 막혀 재시작함(운영과 무관, 로컬 환경 한계)

## 남은 것
- 운영 화면 실측(Desktop): 연동 상품 하나로 미리보기·새로 만들기·되돌리기(저장 없이)
