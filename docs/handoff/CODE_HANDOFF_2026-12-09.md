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

## 작업 C 보강 (2026-12-09 22시, 대표님 질문 반영 — "삭제된 것만 / 판매중지만 모아보기")
- 사실 확인(코드): 현재 '판매중지' 탭은 getReactivationReason(src/lib/daily-slots.ts:140) 결과라 품절·INACTIVE·30일 무판매가 섞여 있다 → 이름과 내용이 다름.
  → 탭 이름을 '재활성화 필요'로 바꾸고, 정확한 필터를 별도로 둔다.
- 필터 칩 2줄(새 판정 금지, 원자 필드·기존 함수만):
  1) 네이버 상태: 판매중 / 품절 / 판매중지 / 판매금지 — `naver_status_type`(SALE/OUTOFSTOCK/SUSPENSION/PROHIBITION)
  2) 공급처 상태: 정상 / 판매종료(최근 스냅샷 status가 판매중 아님) / 공급처 단절(source-gone.ts, 연속 3회) / 공급사 확인 필요(UNASSIGNED)
- 손볼 상품 기본 정렬: disposition.ts severity(critical→warn→info). RESOURCE(자산 있음)는 '대체상품 찾기' 버튼이 기존 substitute-candidates로 연결.
- 주의: sales-assets(판매 자산)는 이번에 주문↔상품 연결을 고쳤다(741f0ab). 그 전 주문 37건만 일부 연결 가능 → '자산 없음'을 '삭제 안전'으로 단정하는 문구 금지, '판매 기록 없음(앱 기준)'으로 표기.

## 작업 D (신규) — 미발행 상품 정리: 연결 또는 삭제 (API 준비 완료, UI만)
- 자동(이미 있음): '네이버 상품 가져오기'가 네이버 판매자상품코드 = 앱 SKU 이면 새로 만들지 않고 연결한다(import route, D-LINK-1).
  엑셀 다운로드는 1열 판매자 상품코드에 앱 SKU를 넣는다(to-naver-product.ts:51) → 엑셀로 올린 상품은 가져오기 한 번이면 자동 연결.
- 수동(신규): 씨앗심기/작성중 상품에 "네이버 상품과 연결" 버튼 → 이름 유사 검색으로 NAVER- 상품 후보 표시 → 선택 시
  앱 내용(이름·이미지·옵션·SEO)은 유지, 네이버 사실(naverProductId·상태·혜택)만 옮기고 NAVER- 껍데기 행은 삭제(주문 연결 있으면 차단).
  실례: OWC-WFOGZEH(작성중) ↔ NAVER-13695332066(판매중, 판매자코드 비어 있음).
- 네이버 쓰기 없음(앱 DB만). 테스트 데이터는 같은 세션 원복.

### 작업 D 갱신 (2026-12-09 23시)
- API 완성(17ed1c2): POST /api/products/link-naver { draftId, naverProductId, dryRun } — dryRun 기본. 앱 DB만 변경(네이버 쓰기 없음).
  초안 내용 유지 + 네이버 사실(상품번호·상태·혜택)·재고 이력 이전 + NAVER- 껍데기 삭제. 앱 작성 상품끼리는 409로 차단.
- UI(클로드코드): 꿀통 창고(미발행) 목록에 체크박스 선택 → 툴바 2버튼
  ① "네이버 상품과 연결": 이름 유사 후보(NAVER- sku 상품) 3개 제시 → 미리보기(plan) → 확인 → 실행
  ② "선택 삭제": 기존 삭제 흐름(/api/products/bulk-delete) 재사용, 미발행만 허용
- 대표님 원칙: 연결/삭제 모두 사람 확인 후. 자동 연결은 판매자상품코드=SKU일 때만(가져오기에 이미 있음).

## D-SOURCE-1 확정 (2026-12-09 22:41 대표님) — 화면 작업 시 반영
- 공급처가 사라져도 스토어에서 숨기지 않는다. 앱에만 '공급사 품절' 표시 → 대체상품 찾기 → 교체 후 스토어 동기화(수정 반영 dryRun→GO) 또는 스토어센터 직접 수정.
- 엔진 반영 완료(94d0243): disposition sourceGone → 항상 RESOURCE(대체상품 찾기), DELETE_SAFE 자동 권고 없음, RESOURCE는 판매중지 권고 안 함, 배지 '공급사 품절 · 상품 내려감'.
- 대체 전환 규칙(프로젝트 리서치 '품절 대응과 대체상품 전환 실무 가이드'): 같은 카테고리 유지, 상품명 핵심 키워드 유지, 대표이미지 급변경 금지 → 전환 전 확인 체크리스트를 RESOURCE 흐름에 띄운다.

### 작업 D 기준 확정 (D-LINK-2, 23:32 대표님)
- 연결 기본값은 **prefer=naver**(스토어에 올라간 정보가 기준). 초안에서는 공급사·공급 코드·공급가·배송 템플릿만 가져오고 초안은 삭제된다.
- 실제 1건 처리 완료(얼굴망, 13695332066). UI는 미리보기(plan)의 keep/takeFromDraft/deletes를 그대로 보여주고 확인 후 dryRun:false.

## 작업 C 핵심 — '대체상품 찾기' 화면 (대표님 지시 12-09 23:50, API 완료)
목표: 공급사에서 사라진 상품을 목록에서 지우지 않고, 같은 상품을 파는 다른 공급처로 교체한 뒤 스토어에 반영. 자동화 최대, 사람이 할 일은 화면이 안내.
1. 처분 결정 대기함 '공급사 품절 · 대체상품 찾기' 행의 버튼 → 사이드패널 열면 즉시 GET /api/products/{id}/substitute-sources 호출(8초 내외, 로딩 표시).
2. 후보 카드(최대 6): 썸네일·상품명·공급가·예상 마진(%)·재고·판매자·유사도·[도매꾹에서 보기] 링크. 마진 음수는 빨간 경고.
3. 카드 선택 → POST /api/products/{id}/apply-substitute-source {productNo, dryRun:true} 미리보기(plan.from/to, grossMarginPct, nextSteps) → [교체 확정] → dryRun:false.
4. 확정 후 체크리스트(응답 nextSteps 그대로): ① 같은 상품인지 확인 ② 가격·마진 확인 ③ 씨앗심기 '네이버 수정 반영' → 미리보기 → GO. 3번은 버튼으로 바로 이동(/products/new?edit={id}).
5. 후보 0개면: "자동으로 못 찾았어요 — 도매매에서 직접 찾은 상품번호를 넣어주세요" 입력칸 → 같은 apply API.
6. 전환 전 경고(리서치 근거): 같은 카테고리·상품명 핵심 키워드 유지·대표이미지 급변경 금지.

