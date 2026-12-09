# Claude Code 인계 — 2026-12-09

최신 main = 65b8066 (2026-12-09 운영 버그 묶음 #70~#73 반영). 착수 전 `git log --oneline -5`로 선행 작업 확인.
extensions/ 는 절대 스테이징 금지(git add 파일 지정). JSX 이모지·한글 리터럴 금지(Studio는 studio-strings.ko.json), tsc 0.

## 작업 A — #74 다축 조합형 옵션 저장 (의존성 없음, 바로 가능)
- 증상: 씨앗심기 buildOptionsPayload가 옵션명 1개일 때만 payload를 만든다 → 옵션명 2~3개 조합형은 조용히 미저장.
- 서버: src/lib/sources/crawl-option-mapper.ts mapCrawlOptions는 단일축 전제(option_names: [axis], values: [name]).
- 할 일: 페이로드에 axes(옵션명 배열)와 행별 values 배열을 싣고, PUT/POST /api/products에서 product_options를
  다축(option_names 최대 3, option_rows[].values 길이=축 수)으로 upsert. 엑셀(excel/route.ts buildFromProductOptions)과
  발행 빌더(product-builder.ts buildOptionInfo)는 이미 다축 읽기 지원 — 쓰기만 맞추면 된다.
- 규칙: 옵션 텍스트는 반드시 src/lib/naver/option-text-rules.ts 통과. 판매상태(status) 보존(ON_SALE/SOLD_OUT/HIDDEN).
- 검증: 옵션명 2개(색상×사이즈) 상품을 저장→다른 메뉴→재열람 시 행 복원, 엑셀 옵션명/옵션값 셀 줄바꿈 2줄.

## 작업 B — Studio Step 2-B 상세 캔버스 (설계 승인 완료 2026-12-09)
- 설계서: docs/design/STUDIO_STEP2_DETAIL_DESIGN_2026-09-24.md §3.
- 새 발행 경로 금지: product-builder.ts buildDetailContent의 기존 칸(hookPhrase·detail_images·description·aeo_content)만 편집,
  저장은 PUT /api/products {id,…}. 중앙=buildDetailContent 결과 세로 미리보기(860 / 모바일 약 390), 우측=씨앗심기 확정값 읽기전용
  배지 + 글 반영 여부, 수정 링크 /products/new?edit={id}&focus=seo. SHOW_LEGACY_STUDIO=false 유지, 신규는 독립 컴포넌트.
- 2-A(덮어쓰기 방지)는 데스크톱이 네이버 읽기 전용 실측 후 진행 — B는 2-A와 병렬 가능(파일 겹침 없음).

## 대표님 결정 대기(코드 착수 금지)
- 할인·리뷰포인트·무이자할부·구매평노출 저장용 컬럼(customer_benefit Json) 추가 + 네이버 발행 customerBenefit 전송.
- 배송 템플릿 DMM_JCB_무료: 이름은 무료·메모는 "3만원 이상 무료"인데 배송비 3000/무료기준 없음 → 실제 정책 확인 후 데이터 정정.

## 갱신(같은 날, 60fe776) — Studio V8 프로토타입 반영
- 판정 문서: docs/design/STUDIO_V8_PROTOTYPE_REVIEW_2026-12-09.md (채택/수정/불채택 표). Gemini 핸드오프의 docs/01_~03_ 신설,
  imagen3 엔진, PRIMARY/SECONDARY 키, prompt_palettes 신설, Zustand, 750/1000 미리보기, 4단계 스테퍼는 불채택/수정 — 이 문서를 따른다.
- 작업 B(2-B)에 추가: 섹션 카드 인라인 편집 + 위/아래 이동, 860/390 듀얼 미리보기, Track B "외부 배너 삽입" = detail_images 배열 위치 삽입,
  Track C 컨셉 기획서 텍스트 복사(쓰기 없음), 훅 카피 3안 칩(기존 훅 생성 재사용). 3단 레이아웃(약 20:55:25), 1024px 미만 Drawer.
- 대표 썸네일→상세 1섹션은 자동 덮어쓰기 금지, "첫 컷으로 쓰기" 제안 버튼만.
- #75 완료: customer_benefit은 씨앗심기 소관 — 작업실은 읽지 않는다.

## 갱신(28e02ca) — 2-B 범위 최종
- 기준표: docs/design/STUDIO_STEP2_DETAIL_DESIGN_2026-09-24.md §6(커버리지 대조). 2-B에 "첫 컷으로 쓰기" 버튼(자동 덮어쓰기 금지),
  HTML 복사(SE ONE 보장 문구 금지), 미저장 변경 표시·저장·이탈 경고 포함.
- 섹션 순서는 상세 이미지끼리만 이동(D-STUDIO-1 대표님 승인 확정 2026-12-09). 블록 순서(훅→이미지→설명→Q&A)는 고정.

## 갱신(4ea52f8) — 네이버 연결 복구 후
- 네이버 API 정상(IP 220.126.21.77 등록). 2-A(SE ONE 상세 보존)·할인/리뷰포인트 동기화 완료 — 작업 A·B와 파일 겹침 없음.
- 2-B에서 "상세 저장 후 네이버 반영" 버튼을 만들 경우: /api/naver/products/update 는 SE ONE 상세를 기본 보존하므로,
  앱 상세로 바꾸려면 셀러가 명시적으로 고르게 하고 replaceDetail:true 를 보낸다(기본값 false 유지). 실제 반영(confirm:true)은 대표님 GO 없이 테스트 금지.

## 작업 C (신규, D-LINK-1 A안) — 꽃밭 돌보기 "손볼 상품" 예외 중심 화면
- 배경·구조: docs/design/CARE_COVERAGE_PLAN_2026-12-09.md "결정" 절. 네이버 395개 전 상품이 앱에 연동됨(연동 상품 sku=NAVER-<원상품번호>,
  공급사 미확인은 Supplier code=UNASSIGNED "공급사 확인 필요").
- 꽃밭 돌보기 기본 탭 = 손볼 상품: 기존 판정 재사용만(zombie-verdict.ts / disposition.ts / source-gone.ts / sales-assets.ts / lifecycle.ts).
  사유 배지 1개(품절·품절 임박·판매중지·판매금지·공급처 단절·공급사 확인 필요·점수 낮음). 새 판정 로직 금지.
- 보조 탭: 전체 / 네이버 연동(sku NAVER- 또는 source IMPORTED) / 앱에서 만든. 목록은 기존 페이지네이션(20개) 유지.
- 대시보드 할 일에 "오늘 손볼 상품 N개" 1줄 + 바로가기.
- 작업 A·B와 파일 겹침: 없음(꽃밭 돌보기 페이지·대시보드). 순서: A → B → C 또는 C 병렬.
