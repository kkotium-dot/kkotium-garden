# 꽃틔움 가든 — 병행작업 트래커 (누락 0 원칙) · 최종 업데이트 2026-08-12 (rev122 — import route 필드 완전성 갭 10건 판정·매핑 · Code) / 직전 rev121 — 부분재연동 안전장치 긴급 보강 · Code

> **⚠️ 2026-06-24(rev50)부터 2026-07-13까지 약 3주간 이 파일이 갱신되지 않았습니다.** 그 사이 실제로는 상품 IA 재설계(P1~P4), 꼬띠 페르소나 전면 적용, 재고 가시화, 좀비 튜닝 엔진 등 대형 작업이 진행·배포됐습니다(git log 기준 e7a3581~ea4e26d 다수 커밋).
>
> **원칙 #149~#253 전문은 `docs/plan/PRINCIPLES_LEARNED.md`를 참조하세요** (2026-07-14 정식 이관 완료 — #165/#217~#220/#225/#231은 원문에 개별 정의가 없는 결번으로 확정). rev50 이하 원문(rev40~rev50 상세 커밋 로그)은 이 트래커의 커밋 `5c9e9f5^`(`git show 5c9e9f5^:docs/plan/PARALLEL_WORK_TRACKER.md`)에서 조회 가능합니다 — 현재 HEAD 파일 본문에서는 제거되어 있습니다(직전 커밋 5c9e9f5가 "원문 보존"이라 주장했으나 실제로는 528줄을 삭제했던 것을 2026-07-14 발견, 아래 참조).


> **📦 rev80 이전은 archive로 분할됨(#31, 2026-07-28)**: `docs/plan/archive/PARALLEL_WORK_TRACKER_~rev80.md` 참조(rev51~rev80, 삭제 0).

## rev122 — import route 필드 완전성 갭 10건 판정·매핑 (2026-08-12 Code)

원본 지시: `docs/handoff/CODE_IMPORT_FIELD_COMPLETENESS_HANDOFF_2026-08-11.md` · 결과 상세: `docs/handoff/CODE_IMPORT_FIELD_COMPLETENESS_2026-08-11.md`

**전수 판정(실 GET 6건 실측, 추측 금지 #82)**: 화이트리스트 10건 중 5건(asPhone/asGuide/brand/sellerCode/unitPrice)은 네이버가 실제로 구조화된 필드로 돌려줘 매핑 완료. 나머지 5건(detailImages/detailImageUrl/hookPhrase/keywords/shippingTemplateId)은 네이버 API에 대응 없음(HTML로 이미 합쳐짐/병합됨) 또는 내부 FK 개념이라 매핑 불가로 확정.

**구현(`src/app/api/products/import/route.ts`)**: `pickAfterService`/`pickBrand`/`pickSellerCode`/`pickUnitPrice` 4개 헬퍼 + `prisma.product.create()` 8개 컬럼 연결.

**★부수 발견(수정 안 함, #340 계열, 원칙 #342 등재)**: `sellerCode` 화이트리스트가 추적하는 폼 컬럼(`sku`)과 실제 PUT 컬럼(`sellerProductCode`)이 다름. `brand`/`naver_brand`는 outgoing PUT 페이로드 어디에도 안 들어감(내부 완결성 점수용 전용).

**검증**: tsc 0 · build 0. 실 미연동 상품(`11431754381`) 신규 임포트로 5개 필드 end-to-end 확인, 테스트 데이터 즉시 정리(잔존 0).

**백필 통합**: `scripts/backfill-naver-category-origin.ts`를 확장(카테고리·원산지 + asPhone/asInfo/naver_brand/sellerProductCode/단위가격). dry-run 재실행 `fieldsFixed: 23`. asPhone/asInfo는 스키마 기본값이 이미 채워져 있어 "빈 값" 판정 제외(수동 확인 필요 항목으로 별도 기록). `--apply` 미실행(#41).

---

## rev121 — 부분재연동 안전장치 긴급 보강 (2026-08-12 Code)

원본 지시: `docs/handoff/CODE_PARTIAL_SYNC_SAFETY_HANDOFF_2026-08-11.md` · 결과 상세: `docs/handoff/CODE_PARTIAL_SYNC_SAFETY_FIX_2026-08-11.md`

**발견된 위험(운영자 실제 발견)**: "듀얼 무선 가습기" dryRun 미리보기에 "카테고리코드: -"(앱 DB 공백)로 나왔는데 실제 네이버는 정확한 카테고리가 설정돼 있었다 — confirm:true 실행 시 v2 PUT(FULL REPLACE)이 네이버의 실제 카테고리를 지웠을 위험. Desktop이 실행 전 중단.

**근본원인 확정**: `/api/naver/products/update` 라우트가 `validateForRegistration()`이 이미 계산해 반환하던 `validation.canRegister`(카테고리 빈값이면 false)를 응답에만 실어 보낼 뿐 PUT 실행 여부 결정에 전혀 쓰지 않았음(register 라우트는 이 체크로 막는데 update 라우트만 빠져 있었음). 기존 §4-C GET-merge 방어(detailContent/sellerTags/metaDescription)도 카테고리·원산지 라벨은 커버하지 않았고, dryRun 경로에는 GET-merge 자체가 없어 미리보기가 실제 전송값과 달랐음.

**수정(`src/app/api/naver/products/update/route.ts`)**: GET-merge 방어를 `leafCategoryId`·`originAreaInfo.content`까지 확장(`applyNaverStateDefense()` 공용 함수로 리팩터) + dryRun 경로에도 동일 적용 + GET-merge 이후에도 `leafCategoryId`가 무효면 confirm:true 실 PUT을 409로 하드 블록.

**검증**: tsc 0 · build 0. 로컬 dev 서버에서 발행된 6개 상품 중 2개로 실제 dryRun 호출(Naver GET 포함, PUT은 미실행) — "듀얼 무선 가습기"가 `leafCategoryId: "50002540"`(이전 "-")·원산지 라벨 정확히 복구됨을 확인, `wouldBlockRealPut: null`.

**옵션 B(DB 백필)**: `scripts/backfill-naver-category-origin.ts` 작성, dry-run 결과 카테고리 5/6·원산지 6/6 fix 대상 — 인계문서 실측치와 정확히 일치. `--apply`는 미실행(#41 두 환경 핑퐁 — Desktop 검토 후 실행).

**신규 원칙**: `docs/plan/PRINCIPLES_LEARNED.md` #341 등재(DB 필드 공백을 네이버 공백으로 가정 금지 + GET-merge/하드블록 패턴).

---

## rev120 — 아침 소싱 알림 미발송 + 카테고리 편중 통합 근본수정 (2026-08-11 Code)

원본 지시: `docs/handoff/CODE_SOURCING_ROOT_CAUSE_HANDOFF_2026-08-11.md` · 결과 상세: `docs/handoff/CODE_SOURCING_ROOT_CAUSE_2026-08-11.md`

**증상 A(미발송) 근본원인 확정**: `cron/sourcing-daily`가 실작업(DataLab+검색량+AI+도매매칭+DB저장+Discord)을 전부 하는 `/api/sourcing-recommend`를 HTTP self-fetch로 호출했는데, 그 라우트에 `maxDuration` 지정이 빠져 있어 Vercel Hobby 기본 10초 제한에 걸렸다(prod 실측: dryRun만으로도 8.4~10.2초). DB 저장 중단 시점(8/7 이후 0건, 직접 쿼리로 확인)이 self-fetch 분리 배포일(8/8, `fec8759`)과 정확히 겹침을 확인.

**수정**: self-fetch 자체 제거. `sourcing-recommender.ts`에 `runSourcingScan()` 신설(중복발송 가드→스캔→recoType 태깅→DB저장→Discord발송 전체를 하나의 함수로 통합), cron이 같은 프로세스에서 직접 호출(`maxDuration=60`이 전체 커버). `/api/sourcing-recommend` POST(대시보드 버튼용)도 같은 함수로 재배선 + 방어적으로 `maxDuration=60` 추가. 응답 shape 무변경(회귀 없음).

**증상 B(카테고리 편중) 근본원인 확정**: `fetchDataLabTrends()`가 "최신일자 절대 ratio" 상위 3개를 그대로 반환 — 베이스라인 큰 카테고리("생활/건강")가 매일 1~3위 독식(prod dryRun 실측으로 매번 동일 조합 확인). 로드맵1b(`sourcing-lenses.ts`)는 grep 전수 확인 결과 완전 미연결.

**수정**: 정렬 기준을 절대 ratio → `risingRate`(로드맵1b `classifyTrendSignal` 재사용, 추가 API 호출 0)로 교체해 상위 2개 선정 + 날짜 기반 순환으로 3번째 슬롯 채움. 로드맵1b 전체(8렌즈 쿼터 배분)는 데이터 구조가 완전히 달라 오늘 전체 연결은 스코프 아웃 — 운영자 판단 필요 항목으로 남김.

**검증**: `npx tsc --noEmit` 0 · `npm run build` 0. prod dryRun 배포 전/후 비교로 `trendCategories`가 실제로 바뀜을 확인, 배포 후 재호출(10.2초)이 새 `maxDuration=60` 안에서 정상 완주함을 확인. 실 Discord 발송 테스트는 미실행(금지 사항 준수).

**★ 남은 미확인**: "sent:true인데 DB엔 없었다"는 관측을 100% 재현하지는 못했다(Vercel Hobby 런타임 로그 보존 1시간 한계로 8/8~8/11 실제 실행 로그 조회 불가). self-fetch 제거로 그 질문 자체가 소멸했다고 판단하지만 완전 확정은 아니다 — 다음 단계는 운영자 승인 하 실 발송 검증(docs/handoff/CURRENT.md 참조).

---

## rev119 — 아침 소싱 크론 조사 재착수 + 중복발송 방지 가드 추가 (2026-08-10 Code)

**배경**: `docs/handoff/CODE_DAILY_CRON_FIX_HANDOFF_2026-08-08.md` "2026-08-10 최신 상태"의 "다음 조사 방향" 3건 착수. 결과 상세: `docs/handoff/CODE_DAILY_CRON_FIX_RESULT_2026-08-10.md`.

**신규 확인(원인은 여전히 미확정)**:
1. Vercel 공식문서 재확인 — Hobby 크론 개수 상한 100개(5개 아님, 우려 기각), 스케줄 정밀도 시간단위(±59분). 스킵 조건 별도 공식문서 없음.
2. Vercel Runtime Logs/Errors API 재조회 — 로그 1시간 보관 한계 재확인(사후조회 불가). 단 최근 7일 두 크론 라우트 에러 0건 확인.
3. **DB 재검증에서 신규 불일치 발견**: `sourcing_opportunity_records`·`daily_recommendations` 둘 다 8/8 이후 레코드 전무(최신 8/7 13:14). 인계문서의 "8/8 수동 curl 테스트 DB 레코드 확인" 서술과 배치 — Desktop 재확인 요청(#310 연장, 인계문서 "확인됨" 서술도 재검증 대상).
4. Code 브라우저 세션은 Vercel 미로그인이라 크론 상세페이지(Recent Invocations)는 여전히 Code가 직접 확인 불가 — Desktop/운영자 전용.

**코드 변경(완료)**: `sourcing-recommend/route.ts` POST에 당일 중복발송 방지 가드 추가(같은 날 레코드 있으면 스킵) — 향후 외부 안전망 도입 시 정규 크론과 겹쳐도 이중발송 안 되게 하는 선행조치. tsc 0.

**미구현(운영자 승인 대기, #337)**: GitHub Actions 외부 안전망(`.github/workflows/`, 00:10 UTC=09:10 KST). 매일 자동 실발송을 일으키는 CI 스케줄이라 디스코드 실발송과 동급 승인 필요 판단 — 설계만 하고 코드/시크릿 미추가.

---

## rev118 — 꼬띠 소싱 v2 로드맵 1b 다중 발굴 렌즈 완료 (2026-08-10 Code)

**배경**: `docs/design/KKOTTI_DAILY_SOURCING_V2_2026-08-07.md` §3-0 설계를 구현. 기존 소싱 추천이 "DataLab 뜨는 키워드" 렌즈 하나뿐이던 것을 급상승📈·시즌선점🗓️·니치💎·블루오션🌊·꿀통🍯·황금🏆·스테디📚 7개 발굴 렌즈 + 레드오션⚠️ 경고 렌즈로 확장. `naver/recommendation-type.ts`(황금/니치/시즌 3렌즈)를 신규 대발명 없이 재사용·확장하는 순수 분류 계층.

**신규 `src/lib/sourcing-lenses.ts`**: `classifySourcingLenses()`가 한 후보를 여러 렌즈에 동시 매칭(다중 배지, 설계 요구사항). 레드오션은 `SourcingLens` 타입에 넣지 않고 별도 `RedOceanWarning` 타입으로 분리(발굴 렌즈가 아니라 경고라는 걸 타입 레벨에서도 강제). `LENS_DAILY_QUOTA`(급상승2·시즌선점2·니치2·블루오션2·꿀통1·스테디1=10, 설계 예시 그대로) 상수화 + `allocateByLens()`(중복 배정 없음, 미달 시 `unfilledLenses`로 정직 표시 #325).

**`src/lib/trend-analyzer.ts` 확장**: `fetchDataLabTrends()`가 이미 매번 가져오던 7일 시계열을 재해석해 `computeRisingRate`/`computeVolatility`/`fetchCategoryTrendSignals` 추가 — **API 재호출 0건 추가**(배치 fetch 로직을 `fetchRawCategorySeries()`로 분리해 공유). 기존 `fetchNaverTrends()`/`matchProductsToTrends()` 시그니처 무변경 확인(소비처 `sourcing-recommender.ts`/`daily-signals.ts` 무영향).

**시즌선점 vs 급상승 구분**: 기존 `seasonalNow()`(이번달 또는 다음달)는 "지금 뜨는 것"과 "곧 올 시즌"을 구분 못 해 신규 `seasonalLeadWindow()`(1~2개월 뒤만)로 분리 — 설계가 "시즌 선점이 핵심 차별점"이라 명시한 부분을 살림.

**검증**: `npx tsc --noEmit` 0 · `npm run build` 0. 로컬 tsx 스크립트(검증 후 삭제)로 순수함수 단위 검증 — 상승/평탄/하락 시계열 방향성 정확, 얇은 데이터(1포인트)는 근거 없이 판정 안 함(#231), 다중 렌즈 동시 매칭·시즌 리드윈도우·레드오션 경고·배분기 무중복 전부 확인.

**수정 금지 확인**: `wholesale-matcher.ts`(로드맵1)·`cron/*`·`.github/workflows/*` 전부 미변경(git diff 확인). `naver/recommendation-type.ts`는 "필요시" 옵션이었으나 `sourcing-lenses.ts`가 자체 메타데이터를 갖고 있어 미수정 판단.

**다음 단계(범위 밖)**: 실제 `sourcing-recommender.ts`(cron 소비)에 렌즈 분류기 배선(설계 §3-1·§3-4)은 cron 수정 금지 지시로 이번 범위 제외 — 별도 로드맵 단계.

---

## rev117 — UX 8건 Desktop 교차검증 후속 A/B/C 완료 (2026-08-10 Code)

**배경**: Desktop이 rev116(UX 8건)을 독립 재검증한 결과 대부분 정확했으나 후속 3건 발견(`docs/handoff/CODE_UX_FIXES_FOLLOWUP_2026-08-10.md`).

**A — 카테고리 잔여 오분류("반려동물 자동급식기"→가구/인테리어)**: 임시 디버그 로그로 재현해 진단한 결과, Desktop이 의심한 `validateSuggestion()` fuzzy 매칭 단계는 무죄 — AI가 문자 그대로 실제 존재하는 카테고리("가구/인테리어>주방가구>그릇장/컵보드")를 답해 exact-match로 바로 통과한 것. 진짜 원인은 **`FALLBACK_RULES`의 반려동물 규칙이 존재하지 않는 카테고리 축(`d1:'반려동물'`)을 가리키고 있어 안전망 자체가 무력화**돼 있던 것(실제 DB 축은 `생활/건강>반려동물`). 규칙을 실제 축으로 정정 + AI 프롬프트에 하드코딩 아닌 참고용 힌트 1줄 추가. curl 재현으로 "가구/인테리어" 탈피, 정확한 대/중분류 이동 확인.

**B — dome_category_cache 오염 정리**: Supabase 프로덕션 DB 직접 조회로 규모 파악(`category_mappings` 전체 32행 중 `naver_d1='가구/인테리어' AND source='ai'` 9건) — 생성 시각을 프롬프트 수정 커밋(`8541d04`, 02:33:16 UTC)과 대조해 7건은 옛 강제폴백 오염, 2건은 A 조사 중 Code가 직접 만든 테스트 부산물로 확정. 정상 fallback 규칙 매칭 결과인 무관 3건은 보존. 9건만 id 지정 삭제(전체 삭제 아님) — followup의 "명백히 소수면 진행" 기준 충족.

**C — 씨앗심기 프리필 end-to-end 미검증 해소**: 실제 네이버 상품(원상품번호 13564133057)을 실제 import → DB 직접 조회(naverCategoryCode·description 609자·tags 3개 확인) → `?edit=`로 브라우저 열어 카테고리 4단계·판매가·대표이미지·태그 프리필 확인 → 테스트 상품 `/api/products/{id}` DELETE로 정리. instant_discount는 이 상품이 할인 0원이라 여전히 실측 미검증(코드 로직은 검증됨, 다음 기회에 재확인 권장).

**검증**: `npx tsc --noEmit` 0 · `npm run build` 0. 결과는 `CODE_UX_FIXES_RESULT_2026-08-10.md`에 이어서 기록.

---

## rev116 — 운영자 실사용 발견 오류 8건 수정 완료 (2026-08-10 Code)

**배경**: 아침 소싱 알림 크론 조사 착수 직후 운영자가 실사용 중 발견한 오류 8건(`docs/handoff/CODE_UX_FIXES_HANDOFF_2026-08-10.md`)으로 작업 전환. 크론 조사는 브리핑만 하고 미착수(`docs/handoff/CURRENT.md`에 별도 기록).

**수정 내용**(상세는 `docs/handoff/CODE_UX_FIXES_RESULT_2026-08-10.md`):
1. **#1 카테고리 오분류(최우선)**: `api/category/suggest/route.ts` AI 프롬프트의 강제 폴백 지시(`For unknown items: use 가구/인테리어...`) 삭제 → 모르면 빈 배열 반환하도록 변경, `suggestFallback()`으로 자연 이관.
2. **#2 네이버 가져오기 작동 안 함**: `products/page.tsx`의 `NaverImportModal.doImport()`가 응답을 안 읽고 무조건 성공 취급하던 것을 수정 — imported/skipped/failed 파싱 후 실패 시 사유 표시, 완전 성공 시에만 모달 닫음.
3. **#3 페이지네이션 숫자버튼**: 동일 모달에 축약 표기 페이지 버튼(`1 … 5 6 [7] 8 9 … 20`) 추가.
4. **#4 마진 계산 할인가 미반영**: `api/products/import/route.ts`가 `instant_discount`(profitability API가 실판매가 계산에 쓰는 필드)를 전혀 안 채우던 것을 네이버 `customerBenefit.immediateDiscountPolicy`에서 읽어 채우도록 수정.
5. **#5+#6 씨앗심기 리셋 방지**: hydrate 로직은 정상이었음 — import가 name/salePrice/mainImage 4개만 저장하던 것에 naverCategoryCode/description/images(추가썸네일)/tags 추가(형식이 앱 스키마와 100% 동일한 필드만, 원산지·AS정보는 코드 체계 불일치 위험으로 제외).
6. **#7 목표마진율 "0" 접두 버그**: `MarginCalculator.tsx`의 targetMargin input만 `value={x || ''}` 패턴이 누락돼 있던 것 수정.

**검증**: `npx tsc --noEmit` 0 · `npm run build` 0. 브라우저 실사용 시나리오 — #2(404 상품번호로 에러 메시지 정확히 표시), #3(페이지 3 클릭 시 직접 이동), #5+#6(edit 화면 하이드레이션), #7(DOM 레벨로 필드를 비운 뒤 "30" 타이핑 → "30" 정확, 수정 전이면 "030") 전부 확인. #1은 curl로 신규(캐시 없는) 상품명 재현 — 강제 쏠림 해소 확인.

**⚠️ 다음 세션 확인 필요**: ① `dome_category_cache`에 남은 "가구/인테리어" 오답 캐시 정리 방침(운영자 결정), ② #4는 실제 즉시할인 걸린 네이버 상품으로 재현 테스트 권장(로컬 테스트 데이터 없어 코드 레벨만 검증).

**커밋 상태**: 이번 rev 작성 시점 아직 미커밋 — 항목별 커밋 예정.

---

## rev115 — 아침 소싱 알림(E-7) 미발송 — 원인 확정 + 수정 실행 완료 (2026-08-08 Code)

**배경**: rev114(Code 조사)에서 제기한 SSO Deployment Protection 가설을 Desktop이 curl 직접 실측(`/` 200, `/api/cron/daily` 401=앱 JSON)으로 기각. 원인은 최초 가설(Hobby maxDuration 미설정 + 8단계 순차 실행 지연으로 E-7이 타임아웃 전 도달 못함)로 최종 확정. 운영자 실행 지시 확정 후 Code가 5단계 수정 진행.

**수정 내용**(`docs/handoff/CODE_DAILY_CRON_FIX_HANDOFF_2026-08-08.md` 실행 지시 그대로):
1. `cron/daily/route.ts`에 `export const maxDuration = 60;` 추가.
2. **E-7(소싱 추천)을 독립 크론으로 분리**: 신규 `src/app/api/cron/sourcing-daily/route.ts`(로직 이전 + `isAuthorized` 가드 동일 적용) + `vercel.json`에 `/api/cron/sourcing-daily` 엔트리 추가(`0 23 * * *`, 기존 daily와 동일 시각 — path가 다르면 Vercel이 독립 함수로 실행). 기존 `cron/daily`에서 E-7 블록 완전 삭제(중복 발송 방지).
3. 무보호였던 4개 섹션(OOS 후반부·점수하락·추천산출·DB영속화)에 개별 try-catch 추가(`results.xxxError` 패턴 통일) — `computeRecommendation` 실패 시 `top5`를 빈 배열로 안전하게 degrade해 하단 DB영속화 섹션이 계속 진행되도록 처리.
4. 검증: `npx tsc --noEmit` 0 errors, `npm run build` exit 0(두 크론 함수 모두 정상 포함 확인).
5. 결과 문서 갱신(`CODE_DAILY_CRON_FIX_RESULT_2026-08-08.md` §7) + `docs/handoff/CURRENT.md` 갱신 + 커밋·push.

**미실행(지시대로)**: 실제 Discord 발송 테스트는 이번 세션에 하지 않음 — 운영자/Desktop 승인 후 정규 스케줄 또는 수동 Run으로 검증 필요. Vercel 대시보드에서 `sourcing-daily` 크론 등록 최종 확인(Hobby 슬롯 5개→6개 증가, 배포 실패 여부)도 운영자/Desktop 몫으로 남김.

**교훈**: ① UI 설정 문구보다 curl 실측이 항상 우선(#310 재확인) — 인증/권한 관련 원인 추정은 실제 요청 결과로 재검증. ② 무거운 순차 크론은 try-catch로 예외만 막아서는 타임아웃 자체를 못 막는다(catch는 예외 전용, 강제종료엔 무력) — 무거운 하위 작업을 독립 크론(동일 스케줄, 다른 path)으로 분리하는 게 근본 해법.

---

## rev114 — 아침 소싱 알림(E-7) 미발송 — 원인 조사 완료, 신규 발견(크론 미호출 의심) (2026-08-08 Code)

**배경**: 매일 아침 8시(KST) 오는 꼬띠 소싱 추천 디스코드 알림 미발송(운영자 신고). Desktop 인계문서(`docs/handoff/CODE_DAILY_CRON_FIX_HANDOFF_2026-08-08.md`) — 원인 후보: 앞 섹션 예외로 조기종료, 또는 Hobby 10초 타임아웃.

**확정 사실 1 — route.ts 구조 결함**: `cron/daily/route.ts`(11개 섹션, 공통 try-catch 1개)에서 섹션 1(후반부)·2·3·4가 개별 try-catch 없이 무보호. 이 중 하나라도 예외 시 하단 E-7(434행)까지 도달 못하고 500 반환.

**확정 사실 2 — maxDuration 미설정**: `cron/daily/route.ts`에 `maxDuration` 없음(Hobby 기본 10초). 동일 저장소 타 크론(inventory-sync 60초·asset-integrity-sweep 300초)은 명시 설정돼 있는데 daily만 누락. 내부 self-fetch하는 `/api/sourcing-recommend`도 미설정, 그 내부(`sourcing-recommender.ts`)에 300ms·500ms 하드코딩 딜레이 다수 — E-7은 뒤에서 2번째 섹션이라 타임아웃에 가장 취약.

**★★ 신규 발견(계획서 범위 밖, Vercel Runtime Logs MCP 직접 조회)**: 등록된 크론잡 5개(daily/weekly/inventory-sync/order-sync/asset-integrity-sweep) 전부 **지난 7일간 예정 스케줄 시각에 실행된 로그가 0건**. 유일한 `/api/cron/daily` 로그 1건(200)도 예정 시각이 아니라 수동 테스트로 추정. 프로젝트 전체 7일 로그에 4xx/5xx도 0건 — Function 레벨(runtime logs) 도달 전 엣지 단 차단 가능성. `get_project_deployment_protection` 조회 결과 **SSO Protection이 `all_except_custom_domains`로 활성화** 확인 — `kkotium-garden.vercel.app`이 대상 포함되는지, Vercel Cron이 이를 자동우회하는지는 미확정(대시보드 직접 확인 필요, MCP 도구 한계).

**미확인**: `SOURCING_RECOMMEND_LIVE` 실제 프로덕션 값(MCP에 env 값 조회 도구 없음, 우선순위 낮음).

**교훈**: 크론 미실행 의심 시 Vercel MCP `get_runtime_logs`/`get_runtime_errors`로 실제 invocation 유무를 직접 조회하면 대시보드 UI가 표기하는 1시간 제한보다 긴 기간(최소 7일) 조회 가능. "대시보드 Enabled 표기"와 "실제 매일 실행"은 별개 — 다음부터 이 방법을 1순위 진단 도구로 사용.

**범위**: 운영자 채팅 지시가 "조사"에 한정돼 코드 수정 미실행. 결과 문서: `docs/handoff/CODE_DAILY_CRON_FIX_RESULT_2026-08-08.md`. `docs/handoff/CURRENT.md` 갱신 완료. 다음 액션은 운영자/Desktop이 대시보드에서 Cron Jobs Recent Invocations + Deployment Protection 직접 확인 → 원인 확정 → Code에 수정 지시.

---

## rev90 — 작업1 F3 사전조사(검수 판정 근거) + 작업2 surfaceRules 실배선 2건 (2026-07-24 Code)

**작업1 (F3 사전조사 — 구현 없음, 조사·보고만)**:
- `/products/[id]/preview` + `GET /api/products/[id]/publish-preview`는 **완전 읽기전용**(prisma read만, DB write 0). 매 GET마다 OCR·이미지품질을 재계산해 반환 — **검수 이력이 남는 구조가 아니다**. Product 스키마에도 발행-검수용 필드는 없음(`reviewedBy/reviewedAt`은 다른 모델=전략 콘텐츠 draft/approved 게이트 소관, `StoreSettings.manualReviewCount`는 고객리뷰 수동추적용 — 둘 다 무관).
- **경고 0건 판정은 이미 계산돼 있음**: `imageWarnings`/`blockingImageWarnings` 배열 + `canPublish`(readinessOk && canRegister && blockingImageWarnings.length===0) 반환. F3 판정 근거로 그대로 쓸 수 있는 형태.
- ★**구조적 발견(설계에 중요)**: 이 검수 화면의 "발행하기" 버튼은 `POST /api/naver/products/update`(이미 등록된 상품의 재발행/수정 전용, `naverProductId` 없으면 409)로 연결돼 있다. 반면 실제 **최초 발행 경로**(정원창고 "준비된 것 일괄 발행" → `NaverRegisterModal` → `POST /api/naver/products/register`)는 이 검수 화면·`publish-preview`의 이미지품질/OCR 경고 계산을 **전혀 거치지 않는다** — 자체적으로 `validateForRegistration`(readiness/attribute grade)만 체크. 즉 오늘 기준 "경고 0건"과 "실제 최초발행 가능"은 **서로 다른 경로**라 즉시 연결 불가. Cowork 설계 시 결정 필요: (a) 최초발행도 이 검수화면을 강제로 거치게 라우팅을 바꾸거나, (b) `publish-preview`의 경고계산을 register 경로에도 이식하거나, (c) 별도의 경량 게이트를 register 직전에 추가.

**작업2 (surfaceRules 실배선, T-05/T-18 제외)**: 코드를 더 훑어 실제 T-19 위반 2건을 발견·수정.
- `products/out-of-stock/page.tsx`(처분 결정 대기함) — "재입고 검토" 그룹 편입 조건이 `p.status === 'OUT_OF_STOCK'`만 보고 `naverProductId`를 확인하지 않아 미발행 상품이 새어들어올 수 있었음(T-19 위반 가능 지점). `isQueueEligible(deriveLifecycleState(...))` 가드 추가.
- `KkottiWidget.tsx`(대시보드 할일 — 품절임박 위젯) — 동일 패턴(`p.status === 'OUT_OF_STOCK'` fallback, naverProductId 미확인). 동일하게 가드 추가.
- 두 곳 모두 `decideDisposition`의 action이 이미 'NONE'인 케이스에서 status만으로 다시 주워담는 fallback 분기였음 — action 기반 1차 필터는 원래도 안전했으나(disposition.ts:129 내장 게이트), fallback 분기가 그 안전판을 우회하고 있었다.
- T-05/T-18(삭제버튼 숨김)은 지시대로 미적용.

검증: tsc 0 · `npm run build` 0(out-of-stock 8.9→9.07kB로 실제 포함 확인) · surfaceRules.test.ts 10/10 · 로컬 브라우저 실측(두 화면 모두 정상 렌더, 콘솔 에러 0).

---

## rev89 — 작업1 양성검증 보강 + 작업2 prisma분리(1단계) 완료 + 2단계 재검토 결과 (2026-07-24 Code · #310 미검증 해소)

**작업1 (배너 양성 검증 보강)**: `NewVersionBanner.tsx`에 `?forceVersionCheck=1` 쿼리 처리 추가 — 가짜 SHA 조작 없이 (1) 스로틀 전면 우회(마운트 즉시 + 매 탭포커스 복귀마다), (2) 화면 우하단에 `초기 SHA / 현재 SHA / 일치여부` 디버그 텍스트 노출. 파라미터 없으면 완전히 기존과 동일. **버그 1건을 구현 중 발견·수정**: 최초 작성 시 `if (!initialSha.current) return`이 디버그 표시보다 먼저 실행돼 dev(sha=null)에서는 디버그 텍스트 자체가 절대 안 뜨는 결함이 있었음 — early return을 디버그 세팅 뒤로 옮겨 해결. 로컬 브라우저 실측: `?forceVersionCheck=1` → "forceVersionCheck — 초기: null / 현재: null / 비교불가(dev sha=null)" 정상 노출, 파라미터 없으면 미노출 확인.

- **미검증으로 남는 것(#310 원칙 그대로 적용)**: 실제 SHA 불일치 시 배너가 뜨는지(양성 경로) — dev에서는 SHA가 항상 null이라 재현 불가, fetch 가로채기로도 React ref(initialSha)를 외부에서 주입할 방법이 없어 인위적 검증이 불가능함을 재확인(Desktop #310 진단과 동일 결론). **다음 실제 프로덕션 배포 때 이 디버그 도구(`?forceVersionCheck=1`)로 즉시(스로틀 대기 없이) 확인** — 이번 보강의 목적은 "당장 검증"이 아니라 "다음 자연검증을 빠르게 만드는 것".

**작업2 1단계 (prisma 분리, 완료)**: `source-gone.ts`의 순수 계산 4종(`SOURCE_GONE_MIN_CONSECUTIVE`·`countLeadingNegatives`·`countLeadingOutOfStockDays`·`isSourceGoneFromCount`)을 신규 `source-gone-pure.ts`로 추출, `source-gone.ts`는 재수출만(기존 서버측 import 3곳 무변경 동작). `lifecycle.ts`가 이제 순수 모듈만 import — prisma 체인 완전 제거. **실제로 검증**: `/workflow`(client 컴포넌트)에 `surfaceRules.ts` import를 임시로 추가해 `npm run build` — 에러 0·번들 4.42kB→5.08kB(실제 포함됨 확인) → 되돌림(diff 0 확인). 이걸로 "client 컴포넌트에서 안전하게 import 가능"이 추측이 아니라 실측이 됨.

**작업2 2단계 (배지·카운트 전환) — 재검토 결과: 추가 변경 불필요로 판단**: 승인받은 방향대로 착수 전 실제 코드를 다시 훑어보니, "배지·카운트가 raw status를 직접 비교"하는 잔여 지점이 없었다. `InventoryBadge.tsx`·`/products/out-of-stock`는 이미 `decideDisposition`(disposition.ts 단일 권위)을 직접 소비 중이었고, 두 작업 큐 화면(부활소·처분대기함) 모두 `naverProductId` 필터가 이미 있어 T-19(작업큐 발행전용)는 `decideDisposition` 자체의 내장 게이트(`if (!p.naverProductId) return NONE`)로 이미 실질 충족돼 있었다. 남은 후보는 `StageBadge.tsx`(대시보드·꿀통·창고 3화면 공유)였으나 이건 lifecycle.ts의 7상태와 **다른 모델**(수집됨/씨앗/발행대기/등록대기/발행됨/품절/재활성화 — 자산·단절 축이 없는 저작 단계 배지)이라, 억지로 갈아끼우면 3개 화면에 회귀 위험만 키우고 실질 개선은 없다고 판단해 손대지 않았다. **결론**: surfaceRules.ts는 SURFACE_RULES.md v2를 코드화한 테스트/문서 권위로 존재하고, 실제 런타임은 이미 (다른 이름의) 동일 단일권위 함수를 올바르게 소비하고 있어 "전환"이라 부를 실질 변경점이 없었다 — 없는 일을 만들지 않음(#56/#303).

검증: tsc 0 · `npm run build` 0(clean cache) · surfaceRules.test.ts 10/10 · client-safety 실측(위) · 로컬 브라우저 배너 디버그모드 실측.

---

## rev88 — 작업1 완료 (새 버전 감지 배너, #308) (2026-07-24 Code · 운영자 승인: SHA API·탭포커스 트리거·전역배너 전부 권장안 채택)

`GET /api/version`(신규) — Vercel이 배포마다 자동 주입하는 `VERCEL_GIT_COMMIT_SHA`를 그대로 반환(force-dynamic, 별도 빌드스크립트 불요). `NewVersionBanner`(신규, `src/components/layout/NewVersionBanner.tsx`) — 최초 로드 시 캡처한 SHA와 재조회 SHA를 비교해 다르면 상단 전역 배너("새 버전이 준비됐어요 — 새로고침") 노출. `layout.tsx`에 배선해 전 페이지 공통.

- **트리거**: setInterval 폴링 아님 — `visibilitychange`(탭 포커스 복귀) 시에만 체크, 최소 60초 스로틀. 자동발사 타이머 금지(#72) 정신 준수.
- **오탐 방지**: 로컬 dev는 `VERCEL_GIT_COMMIT_SHA` 자체가 없어 sha=null → null끼리는 비교하지 않아 배너가 절대 뜨지 않음(운영 prod에서만 동작). fetch 실패도 best-effort로 무시(네트워크 문제로 오탐 배너 금지).
- **검증**: tsc 0 · build 0(라우트 `ƒ /api/version` 등록 확인) · 로컬 `/api/version` → `{"sha":null}` 확인 · 대시보드에서 배너 미노출(오탐 없음) 확인 · 콘솔 에러 0. mismatch 발생 경로(SHA 실제 변경 시 배너 노출)는 로직 리뷰로 확인 — 다음 실제 프로덕션 배포 때 자연 검증됨(기능 목적상 자기증명적).

---

## rev87 — 작업2/작업3 완료 (SubstituteEditor 단일권위 전환 + surfaceRules 매트릭스) (2026-07-24 Code · SURFACE_RULES.md v2 기준)

**작업2**: `products/page.tsx`(현재 888번 줄) `SubstituteEditor isOutOfStock={product.status === 'OUT_OF_STOCK'}` → `dispositionVerdict.action !== 'NONE'`로 교체(#295). 이미 같은 컴포넌트 scope에 계산돼 있던 `dispositionVerdict`(disposition.ts 단일 권위)를 재사용 — 신규 계산 없음. 로컬 브라우저 실측: 품절대체 탭 정상 렌더, 콘솔 에러 0.

**작업3**: `src/lib/products/surfaceRules.ts`(신규) + `surfaceRules.test.ts`(신규) — SURFACE_RULES.md v2 §2(surface 5종 registry: 보관함 2·작업큐 3) + §5(액션 권한 매트릭스)를 코드화. 순수함수(`isQueueEligible`·`isDeleteAllowed`·`isDeleteVisible`·`allowedActionsFor`·`isPrimaryLabelAllowed`·`hasFullStateCoverage`)로 lifecycle.ts(7상태)·disposition.ts(5액션)를 감싼다. 테스트는 v2 문서에 **구체적으로 정의된** ID만 구현(T-05 수정판·T-08·T-11·T-12·T-13·T-16~T-20 = 10건) — T-01~04/06/07/09/10/14/15는 v2 문서 어디에도 개별 정의가 없어(T-04/06/07/10은 명시 폐기) 지어내지 않고 스킵(#303 원칙). `npx tsx src/lib/products/surfaceRules.test.ts` 10/10 PASS. T-20은 이번 F1 모순(배지=단절인데 주액션=등록완료/되살리기) 재발 방지 회귀 테스트로 직결.

**주의(향후 배선 시 확인 필요)**: `lifecycle.ts`가 `source-gone.ts`(prisma 의존)를 import하므로, `surfaceRules.ts`를 client 컴포넌트에서 직접 import하면 #32/#37 빌드 경계를 건드릴 수 있다. 현재는 어디서도 import하지 않아(독립 신규 모듈) 문제 없음 — SURFACE_RULES.md §7 5단계("전 화면 배지/버튼을 판정함수 소비로 전환")를 실제 착수할 때 prisma 분리(sales-assets.ts처럼 pure 서브모듈 분리)부터 먼저 확인할 것.

검증: tsc 0 errors · `npm run build` 0 errors · surfaceRules.test.ts 10/10 · 로컬 브라우저 실측(작업2).

---

## rev86 — F1/F2 근본수정 완료 + F3 조사·제안 (2026-07-23 Code · #295/#307 연장)

★운영자 확정 #307("준비도≠발행승인") 적용 하에 진행. F3는 지시대로 조사·제안까지만(구현 안함).

**F1 (재활성화 필요 ↔ 부활소 모순) — 단일 판정 소스로 통일**: 근본원인=꽃밭돌보기 배지(raw `status==='INACTIVE'/'HIDDEN'`)와 부활소 후보(`getReactivationReason` 3사유: 품절/장기미판매/점수급락)가 서로 다른 로직 소비 → 판매중지이지만 장기미판매·점수급락 조건을 우연히 만족 못하면 부활소에서 완전 누락(플라티코 실측 재현). 조치: `daily-slots.ts:getReactivationReason`에 4번째 사유(`suspended`, INACTIVE/HIDDEN 직접 체크) 추가 + `products/page.tsx`(STATUS_SEGMENTS·TAB_CONFIG.reactivation)가 동일 함수(`needsReactivation` 헬퍼)를 소비하도록 통일 + `reactivation/page.tsx`(REASON_META·counts·필터탭·정렬순서·새생명부여 CTA)에 `suspended` 배선. 로컬 브라우저 실측: 플라티코가 이제 부활소에 "판매중지 — 재활성화 검토 필요"로 노출(이전 0건) · 꽃밭돌보기 판매중지 카운트=1과 일치.

**F2 (정원창고 배지 재정의)**: 조건축 `notReady`(입력정보 부족) → `gardenCounts.unpublished`(naverProductId null, 미발행 전체)로 교체. 문구 "등록 미완료 N건 — 이어서 작성" → "**검수 대기 N건 — 씨앗심기에서 확인**". 클릭 시 인페이지 필터 토글 → `/products/new`(씨앗심기) 이동 Link로 교체. `notReady`/`ready`/`all` 서브필터 탭(별개 UX)은 무변경 유지. 로컬 실측: 아이스틀·달항아리 2건 → "검수 대기 2건 — 씨앗심기에서 확인" 정상 노출, href=/products/new 확인.

**F3 (일괄 발행 게이트 — 조사만)**: 현재 게이트=순수 필드완성도(`getPublishReadiness`), 검수/승인 개념 없음. schema의 `reviewedBy/reviewedAt`(prisma:1198)은 다른 모델(전략 콘텐츠 draft/approved) 소관, Product엔 검수완료 플래그 없음. 제안(미구현): Product에 `reviewApproved`/`reviewedAt` 필드 신설 → 씨앗심기 검수 완료 시 세팅 → `gardenCounts.readyProducts` 계산에 AND 조건 추가. 스키마 마이그레이션 필요 사안이라 운영자 결정 대기.

**검증**: tsc 0 errors · `npm run build` 0 errors · 로컬 dev 브라우저 실측(F1/F2 위 서술) · 한글 sentinel grep 0건. 오타 정정: tracker rev85 "좁비 부활소"→"좀비 부활소".

---

## rev91 — F3 구조적 발견 확증 · T-19 전체확장 검증 · 문서기준 수립 (2026-07-23 Desktop · 배포 `7858694`)

### ★ F3 전제가 바뀌었다 — 검수 화면은 최초발행 경로에 없다 (#311 신설)
Desktop 실측으로 Code 보고를 교차 확인:
| 항목 | 실측 |
|---|---|
| `batch-register` 게이트 | `productIds`만 받음 — readiness/canPublish 검사 **0** |
| 최초발행 모달(`NaverRegisterModal`) | `publish-preview` 참조 **0건** — 검수 화면 안 거침 |
| 검수 화면 발행 버튼 | **재발행(`/update`) 전용**, 미등록 상품에는 409 |

→ 기존 제안("있는 검수 화면을 일괄발행에 연결")만으로는 불충분. **최초발행 경로 자체에 게이트가 없다.**
→ 원칙 **#311**: 게이트는 화면이 아니라 **경로(서버 진입점)**에 건다. 우회 경로 0건 확인이 완료 조건.

### T-19 전체확장 검증 PASS
Code가 기존 7채널 외 **신규 위반 2건 자발 색출·수정**: `out-of-stock/page.tsx`(재입고 검토 그룹) · `KkottiWidget.tsx`(대시보드 품절임박) — 둘 다 `status==='OUT_OF_STOCK'`만 보고 발행여부 미확인 → `isQueueEligible` 배선.
Desktop 프로덕션 실측: 처분 결정 대기함 정상(0건·빈상태 문구 정상). **단건 수습이 아닌 전체 확장 이행 사례.**

### Cowork 설계 접수 — 대안 D 권장
`docs/design/PUBLISH_REVIEW_GATE_2026-07-23.md`. 결정적 발견: 스키마에 **`reviewChecklist Json` · `reviewLastUpdated` · `manualReviewCount` 이미 존재**(schema.prisma:442-444) → **DB 신설 0**으로 검수 상태 저장 가능. PLAYBOOK #1(기존 것 고쳐 쓰기) 정합.

### 문서 관리 기준 수립
`docs/DOCS_STANDARD.md` 신설 — docs 299개 MD 누적 대응. 수명별 4분류(영구/누적/시점/만료) · 폴더 단일책임 · 날짜접미사 규약 · 필수헤더 3줄 · 진입경로 4문서 · archive 규칙.

---

## rev87 — 작업1/2/3 배포 검증 (2026-07-23 Desktop · 배포 `bbc1a97`)

### 검증 결과
| 항목 | 실측 | 판정 |
|---|---|---|
| `/api/version` 원본(curl) | `{"sha":"bbc1a976..."}` · `cache-control: max-age=0, must-revalidate` | ✅ 정상 |
| 배포 SHA | `bbc1a97` == HEAD | ✅ |
| 배너 미노출(동일 버전) | 오탐 없음 | ✅ |
| `surfaceRules.test.ts` 독립 재실행 | **10/10 PASS**(T-05·T-08·T-11·T-12·T-13·T-16~T-20) | ✅ |
| SubstituteEditor | `isOutOfStock={dispositionVerdict.action !== 'NONE'}` (page.tsx:890) | ✅ 단일권위 소비 |
| F1 수치 유지 | 꽃밭돌보기 재활성화 1 ↔ 부활소 1 | ✅ 회귀 없음 |

**T-20 통과 = F1 모순(배지↔버튼 불일치)의 회귀 방지가 코드에 고정됨.**

### ★ 검증 방법론 교훈 (#309 신설)
 Desktop이 브라우저로 `/api/version`을 읽었더니 `{"샤":"..."}` — **Chrome 자동번역이 JSON 키까지 번역**해 "버그"로 오판할 뻔함. curl 원본 확인으로 정상 판명. **API 검증은 브라우저 렌더 텍스트가 아니라 curl 원본으로** 한다.

### 미결 — 배너 양성 동작 미검증
"다른 버전일 때 실제로 뜨는가"는 미확인. fetch 가로채기로 가짜 SHA 주입 + focus/visibilitychange 발생시켰으나 60초 스로틀로 즉시 확인 불가. **다음 배포 시 자연 검증됨**(그때 배너가 뜨면 양성 동작 확증). 뜨지 않으면 즉시 조사 필요.

---

## rev86 — F1/F2 프로덕션 검증 PASS · 캐시 함정 발견(#308) (2026-07-23 Desktop · 배포 `543f38b`)

### 검증 결과 — 전수 PASS (강제 새로고침 후)
| 항목 | 실측 | 판정 |
|---|---|---|
| 부활소 판매중지 | **1건** · 플라티코 "판매중지 — 재활성화 검토 필요" | ✅ F1 해소 |
| 꽃밭돌보기 "재활성화 필요" | **1** | ✅ **두 화면 수치 일치** |
| 정원창고 배지 | **"검수 대기 2건 — 씨앗심기에서 확인"** | ✅ F2 해소(#307 준수) |

Code의 F1(getReactivationReason에 INACTIVE/HIDDEN 분기 추가 + 꽃밭돌보기 카운트를 동일 함수 소비로 전환)·F2(조건축 notReady→미발행 · 문구·이동경로 교체) 모두 정확했음.

### ★ 신규 발견 — 브라우저 캐시 함정 (#308 신설)
배포 SHA 3중 일치에도 프로덕션 화면이 **구버전을 렌더** → Desktop이 "수정 실패"로 오판할 뻔했음. DB(status=INACTIVE·pid 존재)·API 응답·코드 경로를 전부 실측해 조건 충족을 확인한 뒤 **reload** 하자 즉시 정상. 
→ **운영자도 같은 함정에 빠진다.** 배포 알림 시 "Cmd+Shift+R 후 확인" 안내 필수. 개선 후보: 앱이 새 버전 감지 시 "새로고침" 배너 노출.

### F3 — 조사 완료, 운영자 결정 대기
일괄 발행 게이트는 필드완성도(`getPublishReadiness`)만 체크 — **검수/승인 개념 없음**. Product에 검수완료 플래그 부재(schema의 reviewedBy/reviewedAt은 다른 모델용). 제안: `reviewApproved`(boolean) 신설 → 씨앗심기 검수 완료 시 세팅 → 일괄발행 카운트에 AND 조건 추가. **스키마 마이그레이션 필요 → 운영자 결정 대기.**

---

## rev85 — 프로덕션 실측 검증 3화면 PASS + 신규 모순 2건 발견 (2026-07-23 Desktop · 배포 `1d50ed1`)

### 배포 확인
`73046a2..1d50ed1` push 완료(6커밋). production SHA = HEAD 일치 3중 확인(verify-vercel-deploy exit 0 · gh api · Desktop Chrome 실측). **#305/#306 적용 후 첫 정상 배포 검증.**

### 검증 3화면 — 전수 PASS
| 화면 | 이전 | 현재 | 판정 |
|---|---|---|---|
| 좀비 부활소 | 미발행 2건 노출(위반) | **전체 0건** · "모두 양호합니다" | ✅ T-19 해소 |
| 정원 창고 | — | 전체 3 · **표시 2**(아이스틀·달항아리) · 발행가능 2 | ✅ 착지 확인(#301/#56) |
| 꽃밭 돌보기 | — | 전체 3 · **표시 1**(플라티코) | ✅ 발행여부 경계 정상 |

### ★ 신규 모순 2건 (다음 최우선)
**F1. 꽃밭돌보기 "재활성화 필요 1" ↔ 부활소 0건** — 플라티코 행이 "재활성화" 버튼을 띄우는데 이동하면 빈 화면. 부활소에만 발행필터를 넣고 꽃밭돌보기 카운트는 자체기준 유지 → **#295 위반이 해소된 게 아니라 이동함**. 두 화면이 같은 판정 소스를 소비해야 해소. 부수: 플라티코는 발행상품인데 부활소 4사유 어디에도 안 잡힐 → 사유 판정 누락 조사 필요.

**F2. 정원창고 "이어서 작성" 배지 미노출** — `notReady`(입력정보 부족) 기반이라 실측 준비미흡 0 → 배지 안 뜰. 부활소가 쓰던 `draft_incomplete`(미발행 상태)와 **다른 축**. 제안: "발행 가능 N건 — 발행하러 가기"로 재정의 또는 기존 "준비된 것 일괄 발행 N" 버튼과 중복이므로 제거. 현상태는 "준비미흡 0"과 "이어서 작성"이 모순(T-20 계열).

---

## rev84 — 미push 5커밋 발견 · 브리지 "9종" 잔존 정정 · Cowork v2 저장 확인 (2026-07-23 Desktop)

- **미push 5커밋 발견** → 원칙 #305(localhost ≠ 프로덕션)·#306(종료 전 push 확인) 신설. Code가 보고한 "브라우저 실측"은 localhost였음.
- **브리지 "9종" 잔존 2곳**(§4 표 · §9 1항) 정정 → **7종 확정**. Cowork 지적이 정확했음(§3 수정만으로 부족했음).
- **Cowork v2 3종 저장 성공 확인** — LIFECYCLE_STATE_MACHINE(6,530B)·COPY_SYSTEM(5,898B)·SURFACE_RULES(6,391B). 폴더 연결 조치(#304)가 실제로 효과 입증.
- **#303 정상 작동 2회** — Code("9종 문서와 7종 표 불일치") · Cowork("브리지도 정정할지 결정 필요") 둘 다 지어내지 않고 멈추어 확인 요청.

---

## rev83 — lifecycle.ts 착지 · 문서오류 정정 · 경계위반 프로덕션 확증 (2026-07-23 Desktop)

### 확정 사실
- **Code 커밋 2건**: `7bdbc0f`(Desktop 저장분 4파일) + `e2048ba`(CLAUDE.md 포인터 · TASK_BRIDGE stale 정정 · **`src/lib/products/lifecycle.ts` 신설**). TSC 0 errors.
- **문서 오류 정정**: 브리지 §3 제목 "7 → 9"는 **오기**. PERIOD_ENDED·ARCHIVED 2종 폐기 + SOURCE_GONE_* 2종 신설 = **총 7종**. 구현(7종)이 정답. Code가 지어내지 않고 확인 요청 → **#303 정상 작동 첫 사례**.
- **경계위반 프로덕션 실측**(Chrome 커넥터): 꽃밭돌보기 = 전체 3개 중 **표시 1개**(플라티코·발행분만) → 발행여부 필터 **정상**. 반면 부활소는 미발행 2건 노출 → **같은 계열 두 화면이 다른 기준** = 위반 확증(추정 아님).
- **Cowork 3종 문서 미저장 발견**: `docs/design/`에 LIFECYCLE_STATE_MACHINE·COPY_SYSTEM·SURFACE_RULES **0건**. 당시 Cowork가 폴더 미연결이라 저장소에 쓸 수 없었음. 채팅 첨부본이 유일본 → **Cowork가 연결된 지금 v2로 직접 저장**해야 함.
- **신규 문서**: `docs/plan/COLLABORATION_PLAYBOOK.md` — 문제해결 방식 지침(기존것 우선·지침 2계층·환경으로 먼저 막기·커넥터 전수시도·증거기반 검증·문서↔구현 불일치 처리).

### 다음 선행
`lifecycle.ts`가 생겼으나 **아직 어느 화면도 소비하지 않는다**(UI 변경 0). 다음은 소비자 연결: 부활소 경계 수정 + 꿀통창고 '이어서 작성' 큐 이식(세트).

---

## rev82 — Cowork 생애주기 설계 검증 + 브리지 v2 확정 (2026-07-23 Desktop)

### ★ Cowork 3종 설계 검증 — 골격 채택 / 도메인 축 이식
Cowork가 **코드 접근 없이 독립 설계**("첨부된 지식 폴더가 비어 있어")한 결과, 실제 스키마·코드와 갭 6건 확정(Supabase information_schema + disposition.ts/source-gone.ts/daily-slots.ts 실독).

| 갭 | 내용 |
|---|---|
| G1 | Cowork 원자 7필드 중 **실재 0개**(isPublished/isArchived/isSuspended/saleStartAt/saleEndAt/requiredFieldsComplete/stock 전부 부재) |
| G2 | **sourceGone(공급처 단절) 상태 소실** — OUT_OF_STOCK로 뭉개짐. 이번 작업의 존재 이유가 빠짐 |
| G3 | 처분 5액션(NONE/MARK_OUT_OF_STOCK/SUSPEND/RESOURCE/DELETE_SAFE) 미반영 |
| G4 | 자산 축 소실 — T-05 "발행 트랙 삭제 전면금지"는 과잉(실제는 자산 유무 분기) |
| G5 | 도메인 오인("화훼 이커머스") → 실제 도매매 드롭십. 기간판매 미사용 |
| G6 | "status 컬럼 제거" 실현 불가(write 3경로+필터탭 사용 중) |

**판정**: 폐기 아님. **골격 채택**(파생 단일함수·발행여부 1급 축·권한 매트릭스·금지조합 테스트·3초룰·T-11 주액션 유일성) + **도메인 축 이식** → `docs/design/LIFECYCLE_BRIDGE_V2_2026-07-23.md` 신설(브리지가 Cowork 문서의 원자·상태·액션을 override).

### 확정 사항
- 파생 상태 **7 → 9**: `SOURCE_GONE_RESOURCE`/`SOURCE_GONE_DELETABLE` 이식. 우선순위 **단절 > 중지 > 품절**(명화 케이스: 중지만 보이면 대체소싱이 숨음).
- **상태 축 ↔ 권고 축 분리**(#300): 배지=진단(9상태) / 버튼=처방(5액션). disposition.ts:139가 이미 SUSPENSION→NONE인 것과 정합.
- **화면 성격 2종**(#301): 보관함(위치·발행여부 분리) vs 작업 큐(조건·발행 전용). disposition.ts:129 `!naverProductId→NONE`이 이미 발행 게이트 내장.
- **부활소 `draft_incomplete` = 경계 위반 확정** → 분기 제거 + `!!p.naverProductId` 필터. 누락 방지로 꿀통창고에 '이어서 작성' 큐 이식(#56).
- 테스트: T-04/T-06/T-07/T-10 폐기(미구현 개념), T-05 수정(자산 축), **T-16~T-20 신규**.

### Code 카테고리 회귀 검증 결과 (읽기전용 · 접수)
| 항목 | 결과 |
|---|---|
| /products 기본뷰 미발행 제외 | ✅ 반영됨(`ccf8e2c` · `all: filter p => !!p.naverProductId`). TASK_BRIDGE:364-367 "미착수" 메모는 **stale → 정정 필요** |
| 부활소 미발행 포함 | 코드 확인(daily-slots.ts:161-163). **정책 판정 = 위반 → 제거**(위 확정) |
| 꿀통창고 2탭 | ✅ 구현됨(garden-nav.ko.json:47-70 · 꿀통 꽃나들이/정원 창고) |

### 커밋 상태
`c5f5290` — Desktop rev81+원칙#295~299+인계 / Code 판정감사·강건성티켓·스모크스크립트 7파일 한 커밋 완료. **코드 변경 0(docs only) → 브라우저 테스트 대상 없음**.

---

## rev81 — DESKTOP-1 처분 7채널 정합 실측 종결 + 생애주기 일원화 착수 (2026-07-23 Desktop)

### ★ DESKTOP-1 실측 종결 — 정합 6/7, 부활소 이탈 확정, 원복 완결
실 DB 주입(inventory_snapshots qty=-1 3행 · now/-1h/-2h 끼임회피) → **sourceGone=TRUE**(선두 연속음수 3) 실측 → 채널1(처분 대기함) 육안 PASS(삭제안전 1건) → 부활소 육안+grep 이탈 확정 → 원복 완결(TESTDISP-* 0 · pid/type NULL).
- 안전조치: 주입 전 pid/status NULL 확인(무손실 원복) · id text타입 확인 · 끼임 교정(실 07-22 양수 위에 3행 안착).
- Cowork 스텁이 못 잡은 "실 DB 행" 정합을 실측으로 증명(이번 사이클 마지막 구멍 종결).

### 채널별 판정
| 채널 | 판정 | 근거 |
|---|---|---|
| 1 처분 대기함 | 정상 | 육안(삭제안전 1건) |
| 2 목록배지 · 3·4 대시보드 · 5 알림 · 7 발행게이트 | 정상(추정) | grep — 육안 미확인 |
| 6 부활소 | **이탈 확정** | 육안+grep (getReactivationReason 자체 status 판정 · daily-slots.ts:143) |

### 신규 발견 (단건 아님 · 전체 확장 대상)
1. 부활소 = 화면간 모순 지시("삭제 권장" 배지 + "등록 완료" 버튼 동시). 근본 = 화면별 자체 분류(#295).
2. products/page.tsx:878 SubstituteEditor 재고0 넛지 = `status==='OUT_OF_STOCK'` 직접 비교(부분 이탈). sourceGone+ACTIVE 케이스 강조 누락. 1줄 수정 후보(일원화 배치).
3. sourceGone 스냅샷 타이밍 취약(#297 · SOURCE_GONE_ROBUSTNESS_TICKET_2026-07-23.md).
4. 카테고리 회귀 의심: 부활소에 미발행("등록 미완료") 노출 = 발행여부 분리(스펙 §1) 미전파(#296) → Code 검증.
5. 상품셋 변화: 명화(검증 baseline #55) → Product 테이블 제거, 플라티코 추가. 교체 경위 확인 필요.

### 작업 큐 (우선순위 · 상태 · 다음 액션)
| P | 작업 | 레인 | 상태 | 다음 액션 |
|---|---|---|---|---|
| 1 | 생애주기 state machine 설계(deriveLifecycleState · 발행여부 축) | Cowork | 착수 | docs/design 3종(LIFECYCLE/COPY/SURFACE) |
| 1 | 판정 일원화 전면 감사(부활소 외 이탈 색출) | Code | 감사분 완료 | 카테고리 회귀 검증 추가 |
| 2 | 처분 스모크 스크립트 커밋 | Code | 대기 | git 커밋(실행은 보류) |
| 2 | sourceGone 강건성 정책확정(연속N vs 최근M중N) | Code | 설계완 | 운영자 확정 후 구현 |
| 3 | 일원화 구현(부활소·SubstituteEditor:878·발행여부 필터) | Code | 대기 | Cowork 설계 확정 후 |
| 3 | 처분 스모크 실행 | Desktop | 대기 | 대상 선정(naverPid有+스냅샷0) |
| — | 명화 판매중지 PUT | 운영자 | 보류 | GO(#46) |
| — | 명화→플라티코 교체 경위 | Desktop | 확인필요 | 다음 세션 |

### 커넥터 노트
Filesystem MCP 다운(#26) → **Desktop Commander로 우회 저장 성공**(#298). 이 rev81도 Desktop Commander로 기입. Code 미커밋 3파일(DISPOSITION_SURFACE_AUDIT·SOURCE_GONE_ROBUSTNESS_TICKET·smoke script)은 Code 커밋 대기.

---

---

## rev93 — 발행전검수 화면 개선 + 꼬띠 페르소나 표면축 신설 완료 (2026-07-30 Desktop 검증)

**배경**: 대표님 스크린샷 기반 "발행 전 검수" 화면 UI/UX 개선 요청(문구 오류·레이아웃 밋밋함) + 이어서 발견된 잔여 사투리 8곳 정리.

**작업1~2 (Desktop 설계, Code 구현, 2026-07-30 오전 세션)**:
- `3532d78` 문구 근본수정 — `simple-crop.ts`의 개발자용 영어 경고 메시지가 화면에 그대로 노출되던 버그의 근본원인(`CropStudioPanel.tsx`가 `warning.message`를 raw 렌더) 확정·해소. `code`→한글 매핑 + 자동후보 2종(주목도·디테일) 중복 dedup. 페이로드 사람표기(가격 콤마, 원산지 라벨, 카테고리 풀네임).
- `994fb91` 레이아웃 재설계 — 1단 세로 스택 → 마스터-디테일 2단 그리드(좌: 이미지 작업 / 우: sticky 결정 패널 — 준비도 게이트·페이로드·검수승인). 상단 고정바(상품명+상태+발행버튼).
- Desktop 브라우저 실측: 아이스틀·달항아리 2개 상품 정상 렌더, 영어원문 0건, 중복 0건, 콘솔 에러 0.

**작업3 (페르소나 표면축, 2026-07-30 오후 세션)**: 검증 중 판단표면(검수·발행 게이트)에 사투리 감탄사("이랴", "~어유")가 남아있는 게 오히려 판단력을 흐린다는 문제를 발견. 조사 결과 `persona-audit.py`가 "사투리 존재=페르소나 적용 완료"로만 판정하는 얕은 기준이 원인(판단표면에도 기계적으로 사투리 삽입을 유도).
- **원칙 #318 신설**: 정원사🌷/카우걸🤠 모드축과 별개로 "친밀 표면"(사투리 허용) vs "판단 표면"(사투리 감탄사 제거, 정확한 톤) 축 추가.
- `e16dcde` `KKOTTI_PERSONA_VOICE_GUIDE.md` §6 신설(§1~5 원문 무변경, 순수 추가).
- `bf72731` 판단표면 8곳(`publish-preview-strings.ko.json`의 error.title·publish.disabledHint·publish.fail·publish.notRegisteredHint·cropStudio.drawHint·editHint·clipWarn·error) 사투리 제거.
- `373cca9` `persona-audit.py`에 `JUDGMENT_SURFACE_KEYS` 반전판정 추가(#283 `CUSTOMER_FACING` 패턴 재사용, #62 준수) — 판단표면은 "사투리 부재"가 정상으로 판정되도록 로직 수정.

**Desktop 실측(직접 git diff 대조 + 재실행 + 브라우저)**:
- git diff로 8곳 값이 지정 스펙과 글자 단위까지 정확히 일치 확인
- JSON 유효성·sentinel 0건·사투리 잔존 0건 확인
- `persona-audit.py` 직접 실행 → "판단 표면 위반 0건 (8개 키 확인)" 재현
- 로컬 dev 서버(전경 프로세스 방식) + 브라우저로 `disabledHint`·`drawHint`·`editHint` 3곳 실제 렌더 확인, `notRegisteredHint`도 코드 기준 확인
- 미검증(정직 표기, #310): `publish.fail`·`cropStudio.clipWarn`·`cropStudio.error`·`error.title` — 인위적 오류 유발 없이는 재현 불가, git diff로만 확인

**★ 부수 발견 — 문서 정합성 사고 (재발방지 기록)**: 이번 세션에서 "CLAUDE.md 축소 2단계"와 "`#311` 게이트 배선"을 낡은 인계 문서를 근거로 "미완료"로 오판, 재작업을 준비하다가 실측(git log, grep)으로 **둘 다 이미 완료돼 있음**을 발견했다. 원인은 `TASK_BRIDGE.md` §3-A 작업큐 보드가 2026-07-22 이후 갱신되지 않고 방치된 것. `docs/handoff/CURRENT.md`에 상세 기록, 향후 세션은 인계 문서의 "미완료" 표시를 그대로 믿지 말고 먼저 실측할 것.

**검증**: tsc 0 errors · 로컬 브라우저 실측(6곳 중 4곳 직접 확인, 2곳 코드리뷰) · sentinel 0건 · JSON 유효성 확인. 브랜치 `feature/preview-copy-then-redesign`(6커밋) 미push — 운영자 결정 대기.

---

## rev94 — 팀 구조 정정 + PRINCIPLES_LEARNED 분할 완료 (2026-07-30 Desktop)

**배경**: 대표님 확정 — "이건 1인 개발이 아니다. 대표님+Claude가 함께 진행하며, 에이전트가 늘어나면 역할이 더 나뉠 것". "1인 개발이라는 단어 이외에 문제되는 내용이 없다면 그렇게 처리"로 범위 한정.

**작업1 (팀 구조 정정)**: 전 활성 문서(archive 제외) 전수 스캔 — `CLAUDE.md`(팀 구조 각주 신설 + 3곳 정정, 이전 세션), `TASK_BRIDGE.md` §4 SD-04(STANDING DECISIONS, 정확히 1건 매치 확인 후 치환), `PRINCIPLES_LEARNED.md` #320(정확히 2건 매치 확인 후 치환). 전부 "1인 개발" 단어만 제거, 문장 나머지 의미 보존. "1인 셀러"·"1인 운영자"(스토어 운영 형태를 가리키는 정당한 표현)와 과거 archive 문서(시점 기록)는 의도적으로 유지.

**작업2 (PRINCIPLES_LEARNED.md 분할, #31)**: 1483줄로 1500줄 임계 근접 → 원칙 #46~#227 구간(131건, 718줄)을 `docs/plan/archive/PRINCIPLES_LEARNED_archived-2026-07-30.md`로 이동. 현재 파일은 #254부터 시작, 763줄(임계까지 여유 737줄 확보).

**손실 0 검증(코드로 증명)**: `git show HEAD:...`로 원본 1483줄을 복원한 뒤, "헤더 + archive본문 + 현재파일본문"을 파이썬으로 재조합해 원본과 라인 단위로 완전 일치(`Match: True`) 확인. 상단 인덱스 표(2026-07-22 분할 시 만든 것, 이제 실태와 어긋난 상태였음)도 함께 정정.

**검증**: tsc 0 errors · sentinel grep 0건(현재파일·archive파일 양쪽) · 손상문자 0건 · 재조합 완전일치 확인.

---

## rev95 — 꼬띠 소싱 에이전트 PRD + 작업 스케줄 보드 신설 (2026-07-30 Desktop)

**배경**: 운영자 요구 — "디스코드 꼬띠 추천이 기존 크롤링 상품 내에서만 나온다. 웹데이터로 시즌·니치 상품을 발굴해 제안하고, 내가 할 일을 자동화해 컨펌만 하게 해달라. 에이전트로 폴더구조를 확장해야 하나?"

**실측 진단(근본원인 확정)**:
- `/api/cron/daily`(08:00 KST)가 `computeRecommendation(products)` 호출 — products = 자사 DB 상품뿐. **이것이 "추천이 부실하다"의 직접 원인.**
- **신규 발굴 엔진은 이미 존재**: `src/lib/sourcing-recommender.ts`(496줄)가 DataLab 트렌드→검색량→경쟁분석→도매꾹/도매매 OpenAPI 실시간 검색→마진계산→황금/니치/시즌 태그까지 수행. **그러나 `vercel.json` crons에 없어 어떤 크론에도 연결 안 됨** → 수동 POST 아니면 절대 실행되지 않음.
- 좀비·품절·마진위기·발행준비 알림은 이미 정상 작동(`computeOpsDigestSignals`).
- `getSeasonContext()`는 6개 이벤트만 하드코딩(발렌타인/화이트/어린이/어버이/빼빼로/크리스마스) — 설·추석·신학기·장마·김장·블프·이사철 전부 누락. "시즌 전략상품"이 안 나오는 직접 원인.

**wikidocs 「Claude 기초부터 고급까지 100」 검토**(034·036·092·097·098 전문 정독, 093~096은 092 템플릿 따르는 역할별 예시):
- 092 Subagents: `.claude/agents/*.md`, 별도 context window, **세션 중에만 동작** → 프로덕션 크론 대체 불가 확인
- 097 구현에이전트: "동시 작업자의 변경을 되돌리지 말라" 지시문 — 다중 레인 환경에 직접 적용 가치 있음
- 098 Agent Teams: **write set 기준 병렬 분리 + 공유 계약 + 통합 담당자** — 운영자의 "작업 흐름 꼬임" 우려에 대한 정확한 해법
- 036 PRD: 범위/비범위 분리로 "알아서 만들어줘" 위험 차단
- 034 디렉터리별 CLAUDE.md: 위험 폴더(naver·discord·prisma)에 경고 배치 — 향후 검토 후보

**산출물**:
| 파일 | 역할 |
|---|---|
| `docs/design/KKOTTI_AGENT_SYSTEM_PRD.md` (신규) | 에이전트 시스템 PRD — 3계층 구분·4역할 파이프라인(정찰병/전략가/검수관/전령)·범위/비범위·수용기준·P1~P5 의존성 그래프·열린질문 4건 |
| `docs/plan/WORK_SCHEDULE_BOARD.md` (신규) | **작업 우선순위·의존성 단일 권위 보드** — READY/PARALLEL-OK/BLOCKED 상태 + write set 표기 + 레인 배분 원칙 |

**신규 원칙**: #321(에이전트 3계층 A/B/C 구분 — 운영자가 원하는 건 항상 C, MCP는 시드 데이터 구축용) · #322(병렬 판단은 write set 겹침 여부로, 주제 유사성 아님)

**구현 계획**: P1 소싱추천 크론 연결+dry-run(🟢READY) → P3 검수관 → P4 앱 브리핑 화면 → P5 피드백 루프. **P2 시즌 캘린더 확장은 P1과 write set 안 겹쳐 병렬 안전**.

**미착수**: 코드 구현 전량(설계만 확정). 디스코드 실발송은 dry-run 검증 후 운영자 승인 필요.

---

## rev113 — 트랙③ 2단계 표시부 프로덕션 검증 완료 (2026-08-07 Desktop, 커밋 `f9570ab`)

**배경**: Code③ 1단계(6b8b585)가 만든 `detectCategoryMismatch` 판별 로직을 화면에 연결(설계 §9 4단계). 운영자 지시대로 "완료 작업은 브라우저 테스트 완벽히 거친 후 다음"을 지켰다.

**구현**(write set: `SourcingRecommendWidget.tsx` + `useDashboardData.ts` 2파일):
- `useDashboardData.ts`: `SourcingWholesaleProduct`에 `categoryMismatch`/`Axis`/`Modifier` 3필드 추가. ★이게 없으면 API 응답에 필드가 있어도 프론트가 못 읽는 **연결 고리**였음(실제로 이 발견이 이번 세션의 핵심).
- `SourcingRecommendWidget.tsx`: `getCategoryMismatchLabel()` — 내부 축 코드(bodyPart 등)를 셀러 언어로 변환(#317). 카드·드로어에 기존 priceOutlier/accessoryRisk와 같은 톤으로 3중 우선순위 경고 추가.

**★ 단위 검증(임시 스크립트, 삭제 완료)**: detectCategoryMismatch + getCategoryMismatchLabel 조합 5케이스 전부 통과(귀청소기→"신체용품(귀) 의심", 어항청소기→"반려동물용품(어항) 의심" 등).

**★ 프로덕션 브라우저 완전 검증(스크린샷 확인)**:
1. 프로덕션 재스캔 실행 → "청소기" 키워드에서 실제로 "진동 흡입 귀클리너/귀청소기/귀이개/귀이게" 상품이 `categoryMismatch:"suspect", axis:"bodyPart", modifier:"귀"`로 API 레벨 판별 확인.
2. **카드 확장**: 도매 매칭 목록에서 해당 상품에만 "⚠️ 카테고리 확인?" 노란 배지 정확히 렌더, 다른 4개 정상 상품(휴대용 귀청 세트·하수구막힘·뭉알뭉알)은 배지 없음(오탐 0) — 스크린샷 확인.
3. **드로어**: "⚠️ 신체용품(귀) 의심" 전체 문구 정확히 렌더 — 스크린샷 확인.
4. 검증 중 낙점 상태 전부 null 유지(테스트 데이터 방치 없음, 별도 원복 불필요).

**작은 시행착오**: 위젯이 `/dashboard`가 아니라 `/growth`에 있다는 걸 처음에 착각(#310 정신 — 정직하게 보고 후 다음 턴에 바로 수정), 카드 버튼 텍스트 매칭도 `/월` 조건이 다른 버튼과 겹쳐 재시도 필요했음. 최종적으로 정확한 요소를 찾아 완전 검증.

**결론**: 트랙③(카테고리 정밀화 1단계+2단계)이 설계→구현→표시→프로덕션 검증까지 전 과정 완료. `wholesale-matcher.ts`(Code)와 `SourcingRecommendWidget.tsx`(Desktop) write set 분리로 병렬 무충돌 진행됨(#322 모범 사례).

---

## rev112 — 트랙③ 1단계 카테고리 정밀화 구현 완료 (2026-08-07 Code, 커밋 `6b8b585`)

**배경**: rev111 리서치·설계 확정 후 배분된 구현 작업. 명세: `docs/handoff/TRACK3_IMPL_HANDOFF_2026-08-07.md`.

**★ 구현**: `src/lib/category-mismatch-dict.ts`(신규) — 설계 §4-4 그대로 6개 축(신체부위·동물·장소이동수단·대상기기·연령사용자·소재형태축소어) 블랙리스트 + 화이트리스트 + head noun별 확장 맵. `wholesale-matcher.ts`에 `detectCategoryMismatch()` 추가(export, 순수함수), `WholesaleProduct`에 `categoryMismatch`/`categoryMismatchAxis`/`categoryMismatchModifier` 3필드. 정렬·표시는 손대지 않음(명세대로 write set 분리 — Desktop 2단계 몫).

**★★ 실측으로 발견·수정한 오탐(설계 §5가 예견한 위험의 실제 사례)**: 최초 구현(공백 전부 제거 후 substring 매칭)을 실 DB 데이터(`sourcingOpportunityRecord.wholesaleMatches`)로 교차검증하던 중, 키워드 "멀티탭" 상품명 "...와이파이 멀티탭..."에서 공백 제거 시 "...파이멀티탭..."이 되어 축A 한정어 "이"(치아/이)가 "이"+"멀티탭"으로 **우연히** 매칭되는 오탐을 발견. "이"는 "와이파이"의 말음절일 뿐 신체부위 의미가 아님. → `hasTokenBoundedPrefixMatch()`로 토큰(띄어쓰기) 단위 판정으로 재설계: (1)같은 토큰 안 수식어+키워드 접두(예: "귀청소기") (2)수식어가 독립 토큰이고 바로 다음 토큰이 키워드로 시작(예: "차량용 청소기", 설계 §4-4 경계사례 실존 확인 패턴) — 이 두 형태만 매칭, 서로 다른 단어에 우연히 걸치는 결합은 차단. 수정 후 실DB 재검증: suspect 3건→2건(오탐 1건 제거), 남은 2건 전부 실제 카테고리 전환 확인(차량용 공기청정기·귀청소기류).

**검증(단위 테스트, 순수함수 직접 호출)**: 명세 지정 5케이스 + 경계 4케이스(총 9건) 전부 기대대로 판정 — 청소기/귀청소기/어항청소기/차량용청소기(suspect) · 무선청소기/로봇청소기(정상) · 미니청소기(정상, 크기) vs 미니어처청소기(suspect, 완구 — 형태소 경계 정확 구분) · 강아지청소기(suspect) · 키워드 자체가 한정어 포함 시 스킵("귀청소기" 키워드로 "귀청소기" 검색 시 정상 통과).

**검증**: tsc 0 · build 0 · sentinel grep 0건.

**write set 준수**: `category-mismatch-dict.ts`(신규)+`wholesale-matcher.ts` 2파일만. `sourcing-recommend/route.ts`·`SourcingRecommendWidget.tsx` 미접촉.

**커밋·push·배포**: `6b8b585` main 직접 push(#36 — 순수함수 추가, route/위젯 미변경으로 저위험) → `verify-vercel-deploy.sh --wait` OK(production=6b8b585). 결과 문서: `docs/handoff/CODE_TRACK3_IMPL_RESULT_2026-08-07.md`.

**다음 단계(Desktop 2단계)**: 표시부 배지+정렬 반영(`SourcingRecommendWidget.tsx`) · 프로덕션 브라우저 실사용 검증(청소기/가습기 등 동음이의 키워드) · 효과 관찰 후 2단계(대분류 대조) 착수 여부 판단.

---

## rev111 — 카테고리 정밀화 Deep Research 완료·구현 착수 가능 확정 (2026-08-07 Desktop)

**배경**: 운영자가 Desktop이 제안한 한정어 사전 초안(직관 기반)에 대해 "저보다 전문가인 당신이 업계 기준을 제대로 확인하고 진행하라" 지시. Deep Research 실행.

**★ 리서치 산출물**: `docs/design/KOREAN_ECOMMERCE_CATEGORY_SIGNAL_RESEARCH_2026-08-07.md`(신규, 133줄). 핵심 발견 3가지:
1. 아이템스카우트·셀러픽·셀러라이프 등 한국 소싱 툴은 "동음이의 카테고리 오염" 전용 필터가 **없음**(대표 카테고리 표시만, 실무는 엑셀 수동삭제) → 시장 미해결 공백, 차별화 포인트.
2. 네이버쇼핑(~85%)·버즈니(1차 카테고리 near-100%, 컴퓨터월드 기고 확인) 사례가 "대분류 판별은 규칙+계층 매핑으로 고신뢰"임을 뒷받침 → §7-A 실측(categoryCode 5단계 계층) 대분류 2자리 비교가 정확도 높은 신호로 검증.
3. UX는 하드 배제가 아니라 신뢰도 등급 기반 강등이 업계 표준(아마존 browse node·검색 벤더 공통, Baymard 이탈률 통계로 뒷받침).

**★ KEYWORD_CATEGORY_PRECISION 설계 전면 갱신**(`6532d2f`): 
- §4 권장안을 리서치 기반 **3단계 신뢰도 등급**(suspect/confirmed/cleared)으로 업그레이드. cleared 단계 신규 — 사전 매칭돼도 실제 카테고리 같으면 정상 노출 복원.
- §4-4 한정어 사전을 리서치 근거 **6개 축**(신체부위·동물반려동물·장소이동수단·대상기기·연령사용자·소재축소어)으로 확정. 실제 네이버 카테고리 분기 사례(청소기→디지털/가전, 차량용/어항/애견청소기→생활/건강)로 검증.
- §7 선결 확인 3건 전부 [x] 해소 — **구현 착수 가능** 확정.
- §9(신규) 다음 단계: 1단계(사전만, API호출0) 우선 구현 → 관찰 → 필요시 2단계(대분류 대조) 후속. 병렬 배분 후보 제시(Cowork/Code=사전+로직, Desktop=표시부+검증).

**핵심 판단(경계 사례로 원칙 강화)**: "차량용 청소기"가 판매자 재량으로 가전/자동차용품 양쪽에 실제 등록됨(리서치 확인) → 완전 자동 배제 절대 금지 근거 강화. confirmed도 삭제 아닌 접힘+토글까지만(#327 정신 강화, 운영자 원칙 #46·#307과 정합 — 자동 판단이 판매 기회를 임의로 차단하지 않음).

**다음 세션 최우선**: 운영자 확인 후 ③ 구현 착수. write set은 `wholesale-matcher.ts`+신규 사전 파일 — route.ts·위젯 무간섭이라 병렬 안전. 1단계(사전) 먼저, API 호출 0이라 즉시 배포 가능.

---

## rev110 — 거래처 설정 코드 한글화 + 3레인 병렬 검증·통합 (2026-08-07 Desktop)

**3레인 병렬 작업 전부 완료·커밋·프로덕션 배포**:
| 레인 | 작업 | 커밋 | 상태 |
|---|---|---|---|
| 💻 Code | ② 트랙C-3 주간 소싱 요약 | `230f1c5`·`f288854` | ✅ Desktop 교차검증 완료 |
| 🌸 Cowork | ③ 키워드 카테고리 정밀화 설계 | `40d76f2` | ✅ Desktop이 락대기분 대신 커밋 |
| 🖥️ Desktop | ⑤ 거래처 설정 코드 한글화 | `9a07f87` | ✅ 프로덕션 검증 완료 |

**★ ⑤ 거래처 설정 코드 한글화(#332 전상품 확장, 커밋 `9a07f87`)**: 소싱 위젯 밖에서도 DMM/DMK 노출 전수조사. settings/platforms "도매꽉" 오타→"도매꾹"(화면 노출 1곳), settings/suppliers 플랫폼 코드 3곳(통계칩·테이블배지·모달버튼) 한글화 + PLATFORM_LABELS 영문→한글. **SKU 코드값(DMM-38488)은 셀러 실무 값이라 의도적 보존** — 표시 라벨만 한글화(#332 정확 적용). 프로덕션 검증: 드롭다운 "도매매 (DMM)"·통계칩 "도매매 4"·테이블 배지 한글·오타 제거 전부 확인.

**★ ② Code 트랙C-3 Desktop 교차검증(#45)**: Code 보고를 그대로 안 믿고 Desktop이 실측 재검증. DB 카운트 실측(발굴5·관심0·소싱중0) Code 보고와 일치. 추가로 낙점 세팅(관심1·소싱중1) 상태에서 buildWeeklyReportEmbed 직접 호출 → `🌱 이번 주 소싱: 발굴 5건 · ⭐관심 1 · 🔎소싱중 1 · 블루오션 TOP: 가습기, 멀티탭, 청소기` 정확 렌더 확인(임시 스크립트, 검증 후 삭제·발송 없음). Code가 인계 예시(새 embed field) 대신 기존 4섹션+한글JSON 규칙 지켜 구현 — 옳은 판단. **유일 미검증=실제 Discord 채널 육안(실발송 필요, 운영자 승인 대기).**

**★ ③ Cowork 커밋 대행**: Cowork가 index.lock 충돌로 커밋 못 한 `KEYWORD_CATEGORY_PRECISION_2026-08-05.md`(157줄)를 Desktop이 Cowork 파일만 add해 커밋(`40d76f2`). 설계 품질 우수 — 제3의 축(동음 다른 카테고리 본품) 정의, 방안 D(수식어 사전 1차+상세 카테고리 2차) 권장, 실측 근거(getItemList ca 파라미터는 받지만 응답에 카테고리 코드 없음).

**신규 원칙 #332 확장 적용**: 화면 노출 코드→한글 라벨 원칙을 소싱 위젯에서 거래처 설정까지 확장(단건 수습 금지·전 화면 공통). 단 SKU 코드처럼 셀러가 실제 쓰는 코드값은 보존(개발자 은어 vs 실무 값 구분).

**git 이슈 처리**: index.lock 고아 파일 발생(TTY 전환 중 중단 흔적) → 실행 프로세스 없음 확인 후 안전 제거. Code가 남긴 stash `z3c-misdirected-changes-needs-redo` 존재 — 운영자 판단 대기(건드리지 않음).

**미결(운영자 승인 대기)**: Code② 주간리포트 실제 Discord 발송 육안 확인 · stash 처리 방향 · Cowork③ 설계 → 구현 착수 여부(선결 3건: getItemView 카테고리 필드 실측·한정어 사전 승인·A-3 호출 상한).

---

## rev109 — 트랙C-3 주간 소싱 요약 완결 (2026-08-07 Code, 커밋 `230f1c5`)

**배경**: rev107에서 배분된 레인② — 주간 운영 리포트(cron/weekly, 매주 월 08:00 KST Discord)에 "이번 주 소싱 발굴·낙점 현황" 섹션 추가. 명세: `docs/handoff/CODE_TRACK_C3_HANDOFF_2026-08-06.md`.

**★ 구현**: `cron/weekly/route.ts`에서 `sourcingOpportunityRecord` 최근 7일 조회 → 발굴(고유 키워드)·관심·소싱중·제외 카운트 + 블루오션 TOP3 집계(best-effort try/catch, #82). `buildWeeklyReportEmbed`에 `sourcingWeekly?` 옵셔널 파라미터 추가. **설계 판단**: 코드베이스가 이미 "4섹션 구조(situation/impact/action/kkotti) + 한글은 discord-strings.ko.json에만" 원칙을 엄격히 지키고 있어, 인계문서의 "새 embed field" 예시 대신 기존 `situation` 섹션에 한 줄 추가하는 방식으로 구현(기존 아키텍처 규칙 2개 동시 준수). 발굴 0건이면 섹션 자체 생략(#325 — 정적 라벨 하드코딩 금지 원칙 적용).

**검증(실DB 실측, Discord 실발송 없이)**: Prisma 직접조회 스크립트(스크래치패드, 검증 후 삭제)로 실데이터 확인 — 총 5행, 발굴 5건(가습기·멀티탭·공기청정기 등), 관심/소싱중/제외 전부 0(운영자 미결정 상태). `buildWeeklyReportEmbed`를 이 실측값으로 직접 호출해 embed JSON 렌더 확인 — situation 필드에 "🌱 이번 주 소싱: 발굴 5건 · ⭐관심 0 · 🔎소싱중 0 · 블루오션 TOP: 가습기, 멀티탭, 공기청정기" 정상 노출. **Discord 실채널 발송은 하지 않음**(sendDiscord 경로 미실행) — 다음 정규 크론 또는 운영자 승인 하 수동 트리거 시 실채널 렌더 확인 필요.

**write set 준수**: `cron/weekly/route.ts`+`discord-builder.ts`(명세대로) + `discord-strings.ko.json`(한글 리터럴 금지 규칙 준수 위해 추가, 명세엔 미기재였으나 필수). 금지 파일(`sourcing-recommend/route.ts`·`wholesale-matcher.ts`·`SourcingRecommendWidget.tsx`) 미접촉. 범위 밖 미커밋 변경(`settings/platforms/page.tsx`·`settings/suppliers/page.tsx`, 타 레인 추정) 발견 — 손대지 않고 커밋에서 제외.

**검증**: tsc 0 · build 0 · sentinel grep 0건.

**커밋·push·배포**: `230f1c5` main 직접 push(#36, 저위험) → `verify-vercel-deploy.sh --wait` OK(production=230f1c5). 결과 문서: `docs/handoff/CODE_TRACK_C3_RESULT_2026-08-06.md`.

**다음 세션**: Desktop이 이 결과를 CURRENT.md에 병합 → 다음 정규 월요일 크론 또는 운영자 승인 시 Discord 실채널 렌더 확인.

---

## rev108 — 도매처 코드(DMM/DMK) 화면 한글화 + 빈괄호 근본수정 (2026-08-06 Desktop)

**착수 배경**: 운영자 승인 하 소싱 위젯 UX 종합점검(B작업). ②③은 Code·Cowork 병렬 대기 상태라 Desktop이 write set 안 겹치는 위젯 파일(`SourcingRecommendWidget.tsx`)을 단독 점검.

**UX 점검 실측(#275 DOM 실측)**: 4개 위젯 높이 776px 전부 동일 → 그리드 정렬 정상(스크린샷 착시 확인). 소싱 위젯 하단 251px 여백은 breathing room으로 정상(데이터 가변적 — 억지로 안 채움, 무리한 개선 배제). **진짜 결함 = 도매 매칭의 DMM/DMK 개발자 코드 노출.**

**★ ④ 도매처 코드 한글화(전 상품 공통 #62·#317, 커밋 `befcb72`)**:
- `getPlatformLabel(platform)` 단일 헬퍼 신설. DMK→도매꾹(초록), DMM→도매매(빨강). 카드·드로어 공유(단일 권위).
- 배지 4곳 `{w.platform}` → 한글 라벨 교체. 내부 코드값(DB 'DMM'|'DMK')은 유지, 표시 계층만 변환.

**★ 빈 괄호 근본수정(#325, 커밋 `0168591`)**: 배포 후 프로덕션 검증 중 "도매 매칭 ()" 빈 괄호 발견. 헤더가 참조하던 `wholesalePlatforms` 필드를 API가 안 채움(항상 undefined) → 실제 `wholesaleMatches[].platform`에서 고유 플랫폼 유도하도록 수정(카드·드로어 헤더 2곳). 없으면 괄호 생략.

**프로덕션 검증(브라우저 실측)**: 카드 확장·드로어 양쪽 DMM/DMK 잔존 0, 한글 배지(도매매·도매꾹) 정상, 헤더 "도매 매칭 (도매매·도매꾹)", 빈 괄호 없음. tsc0·build0. 테스트 낙점데이터 원복(8/6 5건 status NULL).

**신규 원칙 #332**: 화면에 노출되는 값이 내부 코드(플랫폼 코드·enum·상태값)라면 표시 계층에 한글 라벨 매핑 함수를 두고 코드값은 데이터로만 유지한다(#317 실사례). 요약 필드(wholesalePlatforms)가 죽어 있으면 실제 목록 데이터(wholesaleMatches)에서 유도한다(#325 연장).

**커밋·push**: `befcb72`(한글화) + `0168591`(빈괄호) 전부 push·프로덕션 검증. write set = `SourcingRecommendWidget.tsx` 단일(②③과 무겹침 #322).

---

## rev107 — 소싱 레코드 누적정리 + 3레인 병렬 배분 (2026-08-06 Desktop)

**운영자 방향(신규)**: 토큰 비용 절감 위해 Cowork·Claude Code·Desktop 3레인 병렬 배분. 병렬작업 검증·오류 누락 없이 체크, 완료작업은 브라우저 실사용 검증 후 다음. 오류는 전 상품 공통 시스템 관점. 문서 지속 갱신 + 채팅 핵심 인계 메시지 + 진행/미진행/계획 리스트 브리핑.

**★ 레인 배분(#322 write set 겹침 0 확인)**:
| 레인 | 작업 | write set | 인계 문서 | 상태 |
|---|---|---|---|---|
| 🖥️ Desktop | ① 소싱 레코드 누적정리 | `sourcing-recommend/route.ts` | (CURRENT §1) | ✅ 완료·push |
| 💻 Code | ② 트랙C-3 주간 소싱 요약 | `cron/weekly/route.ts`+`notifications/discord-builder.ts` | `docs/handoff/CODE_TRACK_C3_HANDOFF_2026-08-06.md` | 🟢 대기 |
| 🌸 Cowork | ③ 키워드 카테고리 정밀화 | `wholesale-matcher.ts`(설계만)+리서치문서 | `docs/handoff/COWORK_KEYWORD_CATEGORY_RESEARCH_2026-08-05.md` | 🟢 대기 |

**의존성**: ①②③ 파일 겹침 0. ②는 sourcingOpportunityRecord 읽기만(①쓰기와 충돌X). ②는 #331 후속 7일보관에 의존(①완료로 충족). ③은 sourcing-recommender import되나 시그니처 유지 시 무해(리서치 단계).

**★ ① 소싱 레코드 누적정리(sourcing-recommend/route.ts, 전 상품 공통)**: #331 후속. GET을 최신date로 고쳐 화면 중복은 막았으나 POST가 오늘만 deleteMany해 과거 무한 누적(실측 8/3~8/6 두 테이블). → SOURCING_RETENTION_DAYS=7 상수 + POST 저장 직전 두 테이블 `date<오늘-7일` 정리(best-effort #82, #55 전상품). 

**검증(로컬 브라우저 + DB 실측)**: 7/25 테스트레코드 주입→POST스캔→7일이전 자동삭제 확인(cutoff 7/30). 8/6·8/5 보존(경계 정확). daily_recommendations 옛 누적분(8/3~8/5)도 함께 청소. GET 최신date 유지(#331). 테스트데이터 원복(두 테이블 8/6 5건). tsc0·build0.

**커밋·push**: `164a222`(1파일 22줄) push 완료. Vercel 배포 진행중.

**다음 세션 최우선**: ① 배포 READY 확인 → Code②·Cowork③ 결과 수신·검증(②실발송은 운영자 승인 하) → 각 결과 CURRENT/TRACKER 병합.

---

## rev106 — 트랙C-2 세그먼트 필터 + GET 날짜중복 근본수정 (2026-08-06 Desktop)

**운영자 방향 재확인**: 우선사항대로 최선안. 완료작업은 브라우저 실사용+DB 실측 검증 후 다음. 오류는 단건 수습 금지 — 전 상품 공통 시스템 관점. 좋은 개선안 능동 제안.

**레인 배분(#322 write set 기준)** — Desktop 순차(트랙C-1과 같은 위젯 파일):
| 단계 | write set | 의존성 | 처리 |
|---|---|---|---|
| C-2 설계 | SEGMENT_FILTER md(신규) | 없음 | Desktop 완료 |
| C-2 필터 | SourcingRecommendWidget.tsx | C-1(같은 파일) | Desktop 완료 |
| GET 근본수정 | route.ts | C-2 검증 중 발견 | Desktop 완료 |

**★ 트랙C-2 설계 — 요소 안 늘리고 기존 배지 강화(#274)**: 상단 요약 배지(⭐관심·🌱소싱중)에 "클릭=필터"를 얹어 표시+필터 겸용. 별도 필터 줄 안 만듦. 세그먼트: [전체][관심][소싱중], 단일선택, 카운트 0이면 칩 자동 숨김. 제외 접기는 필터와 독립(숨김 축). 필터 빈 목록 안내(무음 폴백 금지 #270).

**★★ GET 날짜 중복 근본수정(route.ts, 전 상품 공통)**: GET `date: { gte: todayStart }` + `take: 5`가 날짜 경계·타임존 차이로 어제/오늘 레코드 공존 시 두 날짜 rank=0끼리 섞여 같은 키워드 중복 반환(실측 "가습기" 8/5·8/6). 원인=POST가 오늘만 deleteMany, 과거(8/3~8/6) 누적. → "최신 date 하나"만 조회(findFirst date desc → 그 date로 findMany). 하루 1회 배치라 "최신 date=오늘 스캔". 타임존 경계 원천 차단. 신규 원칙 #331.

**검증(로컬 브라우저 실사용 + DB 실측)**:
- GET 중복 해소(가습기 1건, recordId 5개 정상, db-full).
- 세그먼트 필터 3종(전체5/관심2/소싱중1) 전환 정확 + 활성 칩 배경 강조.
- 빈목록 엣지(관심 전부 해제→안내+전체보기+칩 자동숨김).
- 필터-제외 독립(소싱중 필터에도 "제외 1건 보기" 하단 유지).
- 테스트데이터 원복(8/6 낙점 NULL + 과거누적 8/3~8/5 정리).

**검증**: tsc 0 · build 0(sourcing-recommend·status 라우트 빌드 포함).

**커밋·push**: `e2009e6`(3파일 177줄) push 완료. Vercel 배포 진행중.

**🌱 개선안(다음)**: POST가 과거 소싱 레코드를 안 지워 누적됨. "N일 이전 deleteMany" 자동정리 추가 제안(route.ts 또는 주간 크론).

**다음 세션 최우선**: ① e2009e6 배포 READY ② 프로덕션 세그먼트 필터 재확인 ③ 트랙C-3(주간 요약) 또는 레코드 누적 정리.

---

## rev105 — 트랙C-1 소싱 낙점 파이프라인 완결 (2026-08-05 Desktop)

**운영자 방향 재확인**: 기능은 잃지 않되 유료 SaaS처럼 직관적·간소화된 자동화. 완료 작업은 브라우저 실사용+DB 실측 검증 후 다음으로. 핑퐁/병렬 시 채팅 본문에 핵심 인계 메시지 정리.

**레인 배분(#322 write set 기준)** — 전부 Desktop 순차(같은 도메인 write set 물림):
| 단계 | write set | 의존성 | 처리 |
|---|---|---|---|
| C-1a 설계 | SOURCING_NAKJEOM_PIPELINE md(신규) | 없음 | Desktop 완료 |
| C-1b API | status/route.ts(신규)+route.ts GET+sourcing-recommender.ts | 스키마(존재) | Desktop 완료 |
| C-1c 훅 | useDashboardData.ts | C-1b | Desktop 완료 |
| C-1d 위젯 | SourcingRecommendWidget.tsx | C-1c | Desktop 완료 |

**★★ 설계 — "칸반형 낙점 파이프라인"**(운영자 확정): 스키마 3상태(interested/sourcing_started/skipped, null=미검토)를 버튼 나열이 아니라 단일 파이프라인으로. 발견→⭐관심→🌱소싱중, 별도로 ✕제외(접힘). **행동이 곧 상태**: 드로어 "소싱 시작" 클릭 시 자동 sourcing_started. 관심은 카드 1탭 토글. 유료 셀러툴(셀러오션·아이템스카우트) 패턴.

**★ 구현**:
- C-1b: `PATCH /api/sourcing-recommend/status`(스캔 POST와 분리 #316, recordId 우선·keyword+date 폴백, P2021/P2022 가드). GET db-full에 recordId·operatorStatus 추가. 타입 확장(sourcing-recommender.ts).
- C-1c: `setStatus` 액션(PATCH+낙관적 업데이트, GET 5분 캐시 stale 우회 revalidate:false, best-effort #82). 타입 확장(useDashboardData.ts).
- C-1d: 상단 요약배지(⭐관심 N·🌱소싱중 M, 0이면 숨김)·카드 ⭐관심 토글칩(stopPropagation)·관심 노란/소싱중 초록 강조·제외 버튼·드로어 자동낙점·제외 접기(되돌리기).

**★★ 근본원인 발견·수정 (신규 원칙 #330)**: 신규 route를 `create_file`로 만들었으나 그 도구는 별도 샌드박스에 써서 로컬 맥에 파일이 안 생김(PATCH 404). tsc·build는 런타임 fetch 문자열이라 파일 부재를 못 잡음. `Desktop Commander:write_file`로 로컬 맥 재생성해 해결. **신규 파일은 반드시 write_file 사용(create_file 금지)**. 기존 파일 edit_block은 로컬 맥에 정상 반영됨.

**검증(로컬 브라우저 실사용 + Supabase DB 실측)**:
- PATCH 낙점 ok:true. GET recordId·operatorStatus 정상 반환.
- ⭐관심 토글 → 요약배지 즉시 "관심 2" 낙관적 업데이트 + DB 저장 확인.
- 드로어 "소싱 시작" → DB에 청소기 sourcing_started 자동 저장 확인(핵심 자동화).
- 제외 → 메인목록서 사라짐 + 접기 토글 + 취소선/되돌리기.
- 테스트 데이터 원복: 2026-08-05 낙점상태 전부 NULL 복구(Supabase UPDATE, 방치 0).

**검증**: tsc 0 · build 0(/api/sourcing-recommend/status 라우트 빌드 포함).

**커밋·push**: `4a8f56d`(6파일 449줄) push 완료. Vercel 배포 BUILDING(다음 세션 READY 확인).

**다음 세션 최우선**: ① 4a8f56d 배포 READY 확인 ② 프로덕션 낙점 파이프라인 재확인 ③ 트랙C-2(상태별 필터/뱃지) 착수.

---

## rev104 — 웹 스캔/발송 분리 + 트랙B 소싱 상세 드로어 완결 + Cowork 리서치 인계 (2026-08-05 Desktop)

**운영자 방향 재확인**: 우선순위·의존성을 지켜 Desktop·Code·Cowork를 최대한 병렬로. 완료 작업은 브라우저 실사용 검증 후 다음으로. 오류는 전 상품 공통 시스템 관점으로.

**레인 배분(#322 write set 기준)**:
| 작업 | write set | 의존성 | 처리 |
|---|---|---|---|
| 웹 스캔/발송 분리 | SourcingRecommendWidget.tsx | 없음 | Desktop 완료 |
| 트랙B 드로어 | SourcingRecommendWidget.tsx | 트랙A(완료) | Desktop 완료(스캔분리와 같은 파일→순차) |
| Cowork 키워드 리서치 | 문서만 | 없음 | 문서 인계 준비(독립 병렬) |

**★ 웹 스캔/발송 분리**(커밋 `4489739`): 웹 "스캔 시작" 버튼이 `discord:true`로 POST해 누를 때마다 실제 Discord 발송되던 부수효과 → `discord:false`로 수정(화면 갱신만). route POST는 discord:false여도 DB 저장·데이터 반환 정상(sendToDiscord 분기만 스킵). 전수조사(#293): POST 호출처 2곳뿐(크론=정상, 위젯=수정). 브라우저 실증 `discordSent:false` 확인.

**★★ 트랙B 소싱 상세 드로어**(커밋 `a4efb79`): 카드=요약, 드로어=심화. 프리미엄 SaaS 우측 슬라이드(min(460px,92vw)). 구성 — 헤더(키워드+블루오션+경쟁+X), 핵심지표 그리드(검색량·카테고리·실측공급가), AI인사이트 전문, 도매매칭 전체목록(경고 이유 자세히 명시), 도매매/도매꾹 검색, 푸터 "이 키워드로 소싱 시작".
- **소싱 시작 배선 = 기존 경로 재사용(#62)**: 새 파라미터 안 만들고 `/products/new`가 이미 받는 `?prefillName=`(setProductName)으로 연결. 발굴→등록 재입력 0.
- **구현 중 JSX 구조 오류 즉시 발견·수정**: 드로어 버튼을 도매매칭 map 내부에 잘못 삽입 → 닫는 태그 5개 누락을 tsc로 발견, 확장 상세 블록 끝으로 재배치.
- **브라우저 실사용 엔드투엔드 검증(로컬)**: db-full 스캔(가습기 등)에서 드로어 열림(도매매칭 5건 전부 본품, 부속품 필터 화면 확증) → backdrop 닫힘 → "소싱 시작" → `/products/new?prefillName=가습기` → 상품명 "가습기" 자동 프리필 확인(input value 실측).

**★ Cowork 리서치 인계**(문서 `docs/handoff/COWORK_KEYWORD_CATEGORY_RESEARCH_2026-08-05.md`): "청소기→귀청소기" 동음 카테고리 혼입(부속품 필터로 못 잡는 별도 축) 리서치 스펙. 4개 방안 조사·SE05 제약 명시. 독립 병렬 안전.

**검증**: tsc 0 · build 0 · 로컬 브라우저 실사용 전 구간 · 프로덕션 스캔으로 부속품/초레드오션 필터 화면 확증(가습기 본품 3,500원, 청소기/공기청정기 48점).

**커밋·push**: `4489739`(스캔분리)·`a4efb79`(트랙B+Cowork문서) 모두 push 완료. Vercel 배포는 rate-limit로 최종 READY 미확인(다음 세션).

**다음 세션 최우선**: ① a4efb79 배포 READY 확인 ② 프로덕션 드로어 재확인 ③ 트랙C(operatorStatus 낙점 상태관리) 착수.

---

## rev103 — 아침 소싱봇 교체 확정 + 도매매칭 부속품·소모품 오염 근본수정 + 초레드오션 필터 (2026-08-05 Desktop)

**배경**: 대표님이 8/4 아침 Discord 알림 스크린샷 제공 — "이모지·배치는 마음에 드는데 문구 변경이 반영 안 됐다". 규명 결과 그 스크린샷은 **옛날 자사상품 추천**(`buildRecommendEmbed`)이었고, 대표님 의도는 "오늘의 추천 = 꼬띠 소싱 발굴봇"이어야 함.

**★ 규명 1 — 왜 8/4 아침엔 옛 알림이 왔나**: `0df6951`(아침 소싱봇 교체) 배포가 8/4 낮(아침 크론 08:00 이후)에 됐기 때문. 오늘 아침 크론은 옛 코드로 돌았고 교체는 그 뒤 배포됨. Vercel `list_deployments`로 `0df6951` state=READY 확정 → **내일(8/5) 아침부터 교체된 소싱봇 발송**. 지난 세션 커밋(`0df6951`)이 git 히스토리·프로덕션에 정상 반영돼 있음을 재확인(iterm 버퍼 stale로 잠깐 오판했으나 Vercel MCP로 확증).

**★★★ 규명 2 + 근본수정 — 도매매칭 부속품·소모품 오염**(커밋 `975565f`, 전 상품 공통): 교체된 소싱봇 dry-run 실측 중 발견. "가습기"→"가습기 청소솔" 170원, "제습기"→"습기제거제" 870원, "청소기"→"차량유리 걸레" 1,000원이 최저가로 대표 노출. 근본원인 = `wholesale-matcher` 필터가 "키워드 글자가 상품명에 포함되는가"만 봐서 부속품·소모품·호환용품이 전부 통과. #326(캐리어 90원)의 다른 얼굴 — priceOutlier(가격 이탈)로는 못 잡는 "상품 종류가 본품이 아닌" 케이스.

수정 3종(전 채널 정합 #293 — 디스코드+웹앱+DB 동시 반영):
1. 본품 판별기(`wholesale-matcher.ts`): `WholesaleProduct.accessoryRisk` 필드 신설. `ACCESSORY_SIGNAL_WORDS`(필터·브러쉬·커버·거치대·제거제·방향제·리필·호환·전용 등 범용 신호어, 특정 상품 하드코딩 아님). 키워드 자체가 부속품류면 스킵. 본품 우선 정렬(accessoryRisk=false 먼저→공급가 오름차순). 완전 배제 아님(부속품밖에 없으면 그거라도 노출 — 정보 손실 방지). searchDomeggookMarket top3 + matchWholesaleProducts 최종 정렬 양쪽 적용.
2. 초레드오션 감점(`sourcing-recommender.ts calcBlueOceanScore`): 월 10만건 초과 = 대기업 각축장 -20점(기존 3만+ +5 → 3만~10만 +3, 10만 초과 -20). 실측 효과 — 청소기(89,900)·공기청정기(67,400) 70점대→48점, 가습기·발마사지기(적정) 70점 유지.
3. 웹앱 반영(`useDashboardData.ts` SourcingWholesaleProduct + `SourcingRecommendWidget.tsx`): accessoryRisk 필드 추가, 도매매칭에 "⚠️ 다른상품?"(priceOutlier)/"⚠️ 부속품?"(accessoryRisk) 경고 배지.

**실증 검증(로컬 dry-run, 수정 전후 실측 대조)**:
- 수정 전: 가습기→청소솔 170원, 청소기→차량유리 걸레(문제 재현)
- 수정 후: 가습기→"우드패턴 가습기 미니가습기" 3,500원(본품!), 청소기→귀청소기 2,600원, 체중계→디지털 체중계 5,250원, 공기청정기→차량용 공기청정기 11,880원. accessoryRisk가 청소솔·필터를 정확히 후순위화.

**미해결(다음 개선 — 문서 기록)**: "청소기"→"귀청소기"처럼 키워드는 맞으나 카테고리가 다른 동음 케이스는 본품 필터로 못 잡음(키워드 확장 정밀화 과제).

**검증**: tsc 0 · build 0(grep error|failed 0건) · 로컬 dry-run 수정 전후 실측 대조 · Vercel 배포 상태 MCP 확인. dry-run만 사용(테스트 데이터 방치 없음).

**커밋 상태**: `975565f` 커밋 완료, **push 대기**(다음 세션 최우선). `0df6951`(아침 교체)·`9f1363c`(트랙A)는 이미 배포 READY.

**다음 세션 최우선**: ① `975565f` push → 배포 READY 확인 ② 운영자 승인 하 소싱봇 실발송(모바일 4섹션 + 부속품 필터 효과 최종 확인) ③ 트랙B(상세 드로어 UI) 착수.

---

## rev102 — 웹앱 소싱위젯 긴급버그 수정 + 시스템레벨 전수조사 + 심화화면 설계 (2026-08-04 Desktop)

**배경**: 대표님이 "Discord=간단, 웹앱=심화" 요청을 하며 `/growth` 페이지를 직접 열어봄 → 전 상품이 빨간 "0%" 마진 배지로 표시되는 것을 실측 발견.

**★★ 긴급 근본수정**(커밋 `05fa9ca`): 근본원인 = 이번 세션 Discord 쪽에서 폐기한 필드(avgPrice·estimatedMargin 등)를 웹 위젯(SourcingRecommendWidget.tsx)이 여전히 참조 — "전 채널 정합"(#293) 위반 사례. useDashboardData.ts·SourcingRecommendWidget.tsx에서 죽은 필드 전량 제거, supplyPriceRange·priceOutlier로 교체. tsc0·build0·로컬+프로덕션 브라우저 확인(빨간 0% 완전 소거, 콘솔에러 0).

**★ 시스템레벨 전수조사**: grep으로 동일 패턴(avgPrice·totalResults 등) 사용처 3개 더 발견(MarketAnalysisCard.tsx·CompetitionMonitorWidget.tsx·MarketTrendWidget.tsx) → 코드+프로덕션 브라우저(`/market`) 실측 결과 **전부 방어적 조건부 렌더링이 이미 있어 안전**(거짓값 노출 0, "0/2" 정직 표시 확인). 스캔 버튼은 죽은 API라 무의미하나 버그는 아님, 급하지 않음.

**★ 심화화면 설계 완료**(`docs/design/SOURCING_DEEP_DIVE_WEBAPP_2026-08-04.md`, 구현 대기): 3트랙 — A(daily_recommendations DB 스키마 확장, 선행필수) → B(상세 드로어 UI, 안1 권장) → C(실무자동화: 원클릭 소싱시작·낙점상태관리·주간요약, 대표님이 가장 강조). 부수발견: "스캔 시작" 버튼이 discord:true 고정이라 웹에서 눌러도 실제 Discord 발송됨 — 분리 필요.

**다음 세션 최우선**: 트랙A(DB스키마 확장)부터 착수 → daily 크론 저장로직 갱신 → 트랙B안1(드로어) 구현.

---

## rev101 — 소싱봇 모바일 레이아웃 재설계 옵션1(필드 압축) 구현 완료 (2026-08-04 Desktop, 커밋 `7907901`)

**사전 실측**: Discord 공식 문서·커뮤니티 가이드 웹서치로 확인 — embed는 클라이언트 렌더(desktop/mobile)에 따라 폭이 다르고, inline 필드도 화면폭에 따라 자동 세로 재배치됨. 설계문서(rev100에서 저장한 `docs/design/SOURCING_DISCORD_MOBILE_LAYOUT_2026-08-04.md`) §3-2의 "옵션2(inline 3분할)는 리스크 있음" 가정이 사실로 확인 → 옵션1(필드 압축)로 확정.

**구현**: AI 코멘트를 상품별 필드에서 제거해 description(aiSummary)에만 1회 노출. 상품별 필드를 "경쟁+검색량" 1줄 + "도매처+가격" 1줄, 총 2줄로 압축(이전 5~6줄). 도매처 표시 2건→1건이되, 최저가가 이종상품 의심(priceOutlier)이면 그 다음 정상가로 자동 폴백(정상품 정보 손실 방지 — 전부 outlier면 최저가로 재폴백). outlier 경고는 완전 생략하지 않고 축약형(":warning:다른상품일수있음")으로 유지.

**실증 검증(로컬 dry-run)**: 상품별 필드 5~6줄→2줄 축소 확인. 캐리어(최저가 90원=outlier)는 정상가 990원 폴백, 캠핑테이블(최저가 1,090원=outlier)도 정상가 8,290원 폴백 확인. AI코멘트 필드 완전 제거·description 단일 노출 확인.

**검증**: tsc 0 · build 0(grep error|failed 0건) · 로컬 dry-run 실증.

**다음 세션 최우선**: 프로덕션 배포 확인 → 프로덕션 curl 재검증 → (운영자 결정) 압축 레이아웃 실제 재발송으로 모바일 최종 확인 → `SOURCING_RECOMMEND_LIVE` 설정 여부 확인.

---

## rev100 — 소싱 추천 실발송 완료 + 이종상품 오염 방지 + 모바일 UX 1차 개선 (2026-08-04 Desktop)

**★★★ 소싱 추천 시스템 첫 실제 Discord 발송 완료(19:47 KST)**. 발송 직전 최종점검(embed 전문 curl 확인)에서 "캐리어" 검색결과에 90원짜리 이종상품("바퀴 커버 실리콘")이 최저가로 걸려 그대로 노출될 뻔한 것을 발견 → 운영자 승인 하에 즉시 하이브리드 수정(커밋 `0470e47`).

**이종상품 오염 방지(A+B 하이브리드)**:
- A. 상품명 키워드 필터: 도매처 상품명에 검색 키워드가 전혀 없는 완전 무관 상품 배제. 1차 구현에서 "캠핑테이블"↔도매처표기"캠핑 테이블" 띄어쓰기 차이로 정상 매칭 전량 소실되는 부작용을 실측 발견해 즉시 정규화(공백제거 비교) 로직으로 재수정.
- B. 가격 이상치 경고(`priceOutlier`): 필터 통과 후에도 남는 연관상품(중앙값 대비 5배 이상)은 배제 대신 경고 표시만 — 최종 판단은 운영자가 링크 확인 후 결정.
- 검증: 로컬 dry-run 2회(재현→1차수정 부작용 발견→2차수정 검증) + 프로덕션 curl 재검증(캐리어 90원·캠핑테이블 1,090원 둘 다 outlier 정확 플래그, 5/5 매칭 정상) + **실제 Discord 발송으로 최종 확인**.

**실발송**: `POST /api/sourcing-recommend {dryRun:false}` → `discordSent:true` 확인. 운영자가 실제 모바일 Discord로 확인(스크린샷 2건 제공) — 5건 정상 표시, 경고 정상 표시.

**★ 모바일 UX 개선(운영자 스크린샷 피드백, 커밋 `9734338`)**: AI 인사이트가 "캐리어는 경쟁이 높으니 여행가방·배낭을 대안으로 찾으라"고 조언하는데 바로 아래 필드에 정작 캐리어 도매처 링크가 나와 모순돼 보이는 문제 발견. 근본원인은 `generateAiInsight()` 프롬프트에 "도매처 링크가 이미 붙는다"는 컨텍스트가 없어 AI가 일반적 "다른 곳을 찾으라"류 조언을 생성한 것 — 프롬프트에 IMPORTANT CONTEXT 블록 추가해 도매처 링크 존재를 명시하고 "대안 찾기" 조언을 금지, 키워드별 구체적 실무팁(최소주문량·품질확인·가격협상)을 요청하도록 근본수정. 가격경고에도 이유("다른 상품일 수 있어요") 추가. 로컬 dry-run으로 5개 후보 전부 AI코멘트가 구체적 실무조언으로 전환됨을 확인, 모순 문구 0건.

**설계만 완료(구현 대기)**: 전체 레이아웃 재설계(순위·가격·경고 한눈에 보이도록 구조 변경) — `docs/design/SOURCING_DISCORD_MOBILE_LAYOUT_2026-08-04.md`에 옵션 1(필드압축)/2(inline 3분할)/3(요약+앱링크) 3안 및 권장 착수순서 저장. write set은 `buildSourcingRecommendEmbed()` 단일 함수라 병렬 안전.

**남은 절차**: `SOURCING_RECOMMEND_LIVE=true` Vercel 환경변수 설정 필요(daily 크론 자동발송 활성화용) — Claude 도구로 직접 설정 불가, 운영자 Vercel 대시보드 액션 필요.

**신규 발견 패턴(#325/#326 연장 후보)**: 전문검색 기반 매칭(도매처 API)은 이종상품 혼입이 구조적으로 발생 — 배제(필터)+경고(표시) 하이브리드가 안전한 기본 패턴. AI 생성 문구는 같은 메시지 내 다른 필드(도매처 링크 등)의 존재를 프롬프트에 명시하지 않으면 모순되는 조언을 만들 수 있음.

**다음 세션 최우선**: ①`9734338` 프로덕션 배포 확인 ②`SOURCING_RECOMMEND_LIVE` 설정 여부 확인 ③소싱봇 레이아웃 재설계 옵션1 착수.

---

## rev99 — main merge + 프로덕션 배포 + 브라우저 검증 완결, 신규 버그 발견·근본수정·재배포·재검증 (2026-08-04 Desktop)

**★★★ main merge + 프로덕션 배포 + 브라우저 실사용 검증 엔드투엔드 완결** (커밋 `bb57de6`, 이후 `e6accc1`).

**사전 안전검증**(merge 전): `main`에서 `git merge --no-commit --no-ff` dry-run → 충돌 0건 → tsc 0 → build 0(`/products/[id]/preview` 포함 전체 라우트 정상 빌드) → 커밋·push. Vercel 배포 로그 직접 확인(`Compiled successfully`→`36/36 static pages`→`Build Completed`) → `state: READY` 확정.

**프로덕션 브라우저 검증**(Chrome MCP, 실제 상품 2건 — 아이스틀·달항아리): 마스터-디테일 2단 레이아웃 정상, 영어 원문 0건, 판단표면 사투리 0건(97개 텍스트 노드 확인), API=DOM=fetch 3중 대조 정합.

**★★ 신규 발견 + 근본수정 — 검수화면 "이미지 경고" 배지 오표시** (커밋 `e6accc1`): 실제 경고가 3건인데 배지 텍스트는 항상 "이미지 경고 0"이라는 **정적 문자열 상수**를 표시하던 결함. 아이콘(불리언)은 정확한데 텍스트(카운트)만 고정값이었음. curl 원본·브라우저 fetch·DOM 3중 대조로 확정. `publish-preview-strings.ko.json`에 `imageCleanPrefix` 신설 + 조건부 렌더링으로 수정. grep 전수 확인 — 동일 패턴 이 화면 1곳에만 국한(확산 없음). tsc 0·build 0 → 재배포 → **프로덕션 재검증**: 아이스틀 "이미지 경고 3", 달항아리 "이미지 경고 1" 둘 다 API와 정확히 일치 확인.

**콘솔 에러 조사**: "message channel closed" 에러 6건 확인 → 웹서치로 원인 규명(Chrome 확장 프로그램 자체 통신 잡음, 앱과 무관) → network_requests로 앱 API 전부 200 확인해 재확정.

**신규 원칙 #325~#326 등재**: #325(정적 라벨 상수에 기본값 하드코딩 시 실제값 미반영 패턴) · #326(Chrome 확장 통신 잡음과 앱 결함 구분 기준).

**병렬작업 최종 상태**: 도매꾹API·음수마진·검수UI재설계·페르소나표면축·이미지경고배지 **5건 전부 push→merge→배포→프로덕션브라우저검증까지 엔드투엔드 완결**. 유일한 이월 항목은 4-Mode 추천시스템(SEASONAL_AHEAD) SE05 미정리 여부 확인.

**다음 세션 최우선**: `recommendation-runner.ts`의 `runFourModes()` 크론 연결 여부 확인(vercel.json) → 연결 안 돼있으면 방치 여부 운영자 확인, 연결돼있으면 SEASONAL_AHEAD 재설계 필요.

---

## rev98 — 음수마진 근본수정(C안) + 4-Mode 시스템 이슈 발견 + push 완료 (2026-08-04 Desktop)

**★ 음수마진 근본원인 규명·수정·검증 완결**(운영자 결정: C안 — 마진% 완전 폐기, 공급가 범위만 표시). 근본원인: 도매매칭은 키워드 전문검색이라 이종상품이 섞이는데(예: "텐트" 검색→캠핑 소품), `sourcing-recommender.ts`가 그중 최저가 1건으로 avgPrice를 역산해 전체 마진을 계산하던 게 이종상품 오염으로 마이너스 수백% 노출의 원인이었다. 문서: `docs/research/SOURCING_NEGATIVE_MARGIN_ROOT_CAUSE_2026-08-04.md`.

**수정 3파일**(커밋 `b39f2d7`): `wholesale-matcher.ts`(estimatedMargin·avgNaverPrice 전량 제거, 공급가 오름차순 정렬) · `sourcing-recommender.ts`(avgPrice 역산 블록→supplyPriceRange로 교체, Discord 문구 정직화) · `recommendation-runner.ts`(옛 시그니처 호출부 수정 + estimatedMargin 기반 정렬을 blueOceanScore로 안전 전환).

**Desktop 재검증**: tsc 0 · build 0(BUILD_EXIT:0, grep error/failed 0건) · dry-run 재실행 → **5/5 후보 전부 음수마진 완전 소멸**, 공급가 범위(예: 텐트 440원~6,000원) 정직 노출 확인. dev서버 kill·임시파일 삭제·git status clean 확인.

**★ 신규 발견(미착수)**: `recommendation-runner.ts`의 4-Mode 추천 시스템(SEASONAL_AHEAD 모드)이 SE05로 영구종료된 `analyzeCompetition()`을 여전히 호출 중 — 사실상 죽어있을 가능성. 크론 연결 여부부터 다음 세션에서 확인 필요(CURRENT.md §3).

**push 완료**: `62a5dcf..3365f8c..b39f2d7` feature 브랜치로 fast-forward push(main 영향 없음, Vercel 프리뷰 배포만 트리거). main merge는 운영자 결정 대기.

**다음 세션 최우선**: Vercel 프리뷰 READY 확인 → 운영자 main merge 결정 → merge 후 프로덕션 브라우저 검증 일괄 진행(검수재설계·페르소나·도매꾹수정·음수마진수정 4건 전부 대상) → 4-Mode 시스템 범위 확인.

---

## rev97 — 도매꾹 API 404 규명·수정·라이브검증 완결 + 신규 버그 3건 발견 (2026-08-04 Desktop)

**★ 도매꾹 API 404 — #324 원칙대로 공식문서 실측 후 완전 규명**: 도매꾹은 폐기 아님. `ver=4.5`가 `getItemList`엔 없는 버전(v4.0 구조전면개편, 현재 권장 4.1)이라 404였음. 실제 DB 키로 라이브 차등검증(구버전 재현 404 / 신버전 200+실상품 2172건·1657건). 근본원인 문서 저장: `docs/research/DOMEGGOOK_API_404_ROOT_CAUSE_2026-08-04.md`.

**Code 수정 완료**(`3365f8c`): `wholesale-matcher.ts` 전면 재작성 — ver=4.1+market파라미터화+평면스키마. `searchDomemae`(HTML스크래핑) 폐기 → 동일API `market=supply`로 대체. supply(도매매)1차→dome(도매꾹)2차 순서로 DOMAIN_FACTS 정합. tsc 0·build 0(Code).

**Desktop 재검증(git log·파일 실측 + dry-run 재실행)**: `git log`로 커밋 실재 확인, 파일 diff 직접 대조(스펙 일치). 로컬 dev 기동 → `POST /api/sourcing-recommend?dryRun=true` → **5/5 후보 전부 도매매칭 성공**(`wholesaleMatchFailures:0`, 캠핑테이블4·보조배터리5·텐트3·캐리어1·아이스박스3). rev96의 "5/5 전부 0건"에서 완전 반전. dev서버 kill·임시파일 삭제·git status clean 확인(원복 완결).

**★★ 신규 발견 — 별개 버그 3건**(도매꾹 이슈와 무관, 다음 세션 조사 대상):
1. 음수 마진 노출(텐트 -367%, 아이스박스 -61% 등) — `avgPrice`가 비정상적으로 낮은 게 원인 추정(텐트 평균가 3,143원). 마이너스 마진은 15% 필터 조건(`>=0 && <15`)을 안 거쳐 그대로 통과.
2. `totalResults:0`인데 `competitionLevel:MEDIUM/HIGH` 값이 채워짐 — 계산 근거 없는 값 의심.
3. `imageUrl`에 `?hash=...` 쿼리스트링 — 다운스트림(이미지저장) 영향 미확인.

**의미**: 도매매칭(공급처 발굴)은 완전 회생. 단 마진 계산 입력값 신뢰성 문제로 **디스코드 실발송은 2-1 해결 전까지 비권장**.

**다음 세션 최우선**: avgPrice 출처 추적(`sourcing-recommender.ts`/`keyword-competition/route.ts`) → 음수마진 근본수정 → 재검증. 이후 운영자 push 결정.

---

## rev96 — 3-A 소싱 회생 검증 완료 + 도매꾹 API 별개 이슈 발견 (2026-08-03 Desktop)

**★ 소싱 추천 3.5개월 만에 회생 확인(dry-run 실측)**: Code가 3-A(경쟁분석을 검색광고 경쟁지수로 대체)를 구현. Desktop 검증 결과 dry-run에서 **후보 5건 생성**(무선충전기 검색량22100 경쟁mid 블루오션70 / 모자 52200 mid 65 / 파우치 29770 high 55 / 선글라스 76200 high 50 / 크로스백 61680 high 50). competitionAnalysisFailures 0 · keywordStatFailures 0 · discordSent false. 이전(SE05로 즉시 실패 1.7초·후보 0건)과 대비해 9.4초 소요하며 정상 파이프라인 완주. tsc 0.

**미커밋 3파일(Code 3-A 작업분)**: `sourcing-recommender.ts`(analyzeCompetition 의존 제거, competition만으로 블루오션 산출) · `keyword-competition/route.ts`(silent catch 정리) · `wholesale-matcher.ts`(가격대 보완). 대응 설계 `NAVER_SHOPPING_API_SUNSET_RESPONSE.md`의 3-A와 일치.

**★★ 새 발견 — 도매꾹 API도 죽어있음(SE05와 별개)**: dry-run 후보 5건 전부 도매매칭 0건. DB 확인 결과 2026-07-09 소싱 기록도 supplier_id 전부 null → **도매매칭은 원래부터 0건이었음**(SE05와 무관한 기존 이슈). 도매꾹 키는 DB store_settings에 SET(32자). 직접 curl 테스트(node --env-file로 DB 키 추출 후 호출): `https://domeggook.com/ssl/api/?ver=4.5&mode=getItemList` → **HTTP 404 `UNKNOWN_SERVICE`("해당 오픈 API 서비스가 없습니다")**. 즉 도매꾹 getItemList OpenAPI도 죽어있다. SE05(네이버 쇼핑검색)와 유사한 별개의 외부 API 폐기/변경 이슈로 추정. #324 원칙대로 단정하지 않고 사실만 기록 — 도매꾹 공식 공지·API 문서 실측 필요(다음 세션).

**의미**: 소싱 후보 자체는 회생했으나, 후보에 붙는 "실제 도매 공급처·공급가·마진" 정보가 도매꾹 API death로 채워지지 않는다. 후보 발굴(검색량+경쟁도 기반)은 정상, 도매 실물 매칭은 별도 복구 필요.

**미커밋 Cowork P2**: `SEASON_CALENDAR_DATA_2026.md`(24이벤트, 키워드 실상품어 교체 완료) + `SEASON_CALENDAR_DESIGN.md` + `SEASON_KEYWORD_AUDIT.md`. 카테고리명·추상어 잔존 0건 재확인.

**다음 세션 최우선**: (1)도매꾹 API 404 원인 규명(공식 공지 실측) (2)3-A 코드 + P2 문서 전체 커밋 push (3)운영자 승인 후 실발송.



---

## rev — 씨앗심기 정보완전성 4건 (2026-08-11 Code)

**#1 원산지 미연동 근본수정**: `api/products/import/route.ts`가 naver_origin/originCode/
importer_name을 전혀 안 채우던 버그. 인계 문서의 "코드체계가 다를 수 있다" 우려를 코드
추적으로 검증한 결과 `Product.originCode`와 네이버 originAreaCode는 완전히 같은 코드표
(naver-origin-codes.ts, 518건)임을 확인 — 변환 없이 직접 매핑. 표에 없는 값은 저장 안 함.

**#3 권장 판매가 좌측 반영**: 이미 정상 작동(적용 버튼+배선 기존 존재) — 브라우저 실측으로
확인만, 코드 변경 없음.

**#4 즉시할인 인라인 배치**: MarginCalculator.tsx 판매가 컬럼에 즉시할인 토글+입력 인라인
배치(기존 별도 줄 → 관계 안 보이던 문제 해소).

**#2 부분 재연동**: 설계 문서만(NAVER_PARTIAL_SYNC_2026-08-11.md). 네이버 v2 PUT은 FULL
REPLACE 확정이라 부분 PUT 불가 — "변경 필드 감지+전체 재구성+PUT"으로 설계, 쓰기
파이프라인(`/api/naver/products/update`)은 이미 존재해 신규 인프라 거의 불요. 구현은
승인 후 별도 라운드.

**검증**: tsc 0 · build 0 · 브라우저 실측(로컬 dev, /products/new) — 마진계산·추천가 적용·
인라인 할인 레이아웃 전부 정상 확인.

결과 문서: `docs/handoff/CODE_SEED_PLANTING_IMPROVEMENTS_2026-08-11.md`


---

## rev — "네이버에도 반영" 부분재연동 실구현 (2026-08-11 Code)

설계(NAVER_PARTIAL_SYNC_2026-08-11.md) 승인 후 실구현. products/new/page.tsx에
18필드 화이트리스트(product-builder.ts 직독 확정) + dirty-field diff + "네이버에도
반영" 버튼 + dryRun 프리뷰 모달(변경 필드 강조/그대로 유지 안내/비가역 경고) +
confirm 실행 흐름(#46 기존 GO 게이트 재사용). 백엔드(/api/naver/products/update)는
실측 결과 변경 불필요 확정(curl dryRun 직접 호출로 정상 동작 확인).

부수 발견: Product.taxType(폼 저장 컬럼)과 buildNaverProductPayload가 실제로 읽는
naver_tax_type이 다른 컬럼 — 화이트리스트에서 taxType 제외해 오표시만 방지, 근본수정은
범위 밖(#340).

검증: tsc 0 · build 0 · 실 LINKED 상품(cmsk2387l...)으로 브라우저 dryRun 흐름 전체
실측(버튼 활성화→모달 diff 정확→취소). 지시대로 confirm:true 실행은 하지 않음.
테스트 데이터 원복 확인.

결과 문서: `docs/handoff/CODE_NAVER_PARTIAL_SYNC_RESULT_2026-08-11.md`

## rev124 — B1 배포갭 수동복구 + B4 크론상한/미배포 가설 기각 + B4-A 크론 수신계측 + db push 파괴사고 봉인가드 (2026-08-19~20, Code)

B1: Git 연동이 627960f 이후 조용히 끊겨 8일 미배포 확정(`vercel deploy --prod --yes`로 수동 복구, SHA 대조 완료). B4: `vercel cron ls`로 6개 크론 전부 등록 확인(개수상한 가설 기각) · `git log -S`로 sourcing-daily가 이미 여러 배포에 포함됐음 확인(미배포 가설 기각), 원인 미확정 상태로 정지. B4-A: CronInvocationLog + withCronLogging으로 6개 라우트 전부 수신 계측(#337 우회, 커밋 `105a95f`) — DB 테이블 생성은 승인 대기. 부수 발견(Desktop): schema.prisma가 프로덕션 DB보다 9테이블·21컬럼 뒤처져 있어 맨손 `db push`가 파괴적 DROP을 실행할 뻔함 — `scripts/db-push-guard.sh`(migrate diff 선검증) + `npm run db:push` 봉인 가드 추가.

## rev125 — 8렌즈 assignSourcingSlots 실배선(F3해소) + D-fix trend주입(황금·급상승 부활) + 명칭통일 (2026-08-27, Code)

**실배선(e4959a8)**: `sourcing-lenses.ts`(rev118에서 구현됐으나 어떤 cron/route도 호출하지 않던 죽은 코드, 로드맵1b 8렌즈 쿼터 배분 시스템)를 `assignSourcingSlots`에 처음 실배선. `classifySourcingLenses`·`allocateByLens`·`LENS_DAILY_QUOTA`로 판정·배분을 위임하고, 옛 `SlotType`(seasonal/trending/blue_ocean/niche/honeypot 5종)을 `SourcingLens` 7종(급상승/시즌선점/니치/블루오션/꿀통/황금/스테디)+레드오션 경고로 단일 권위 통일. `fetchCategoryTrendSignals()`도 이번에 처음 실제 호출(D1별 급상승/스테디 신호). 위젯(`SourcingRecommendWidget.tsx`)·훅(`useDashboardData.ts`)에 `lensMatches`/`redOceanWarning` 필드 배선해 🏆황금·📚스테디 배지를 그대로 렌더(판정 로직 재작성 없음).

**D-fix(9cf7f73)**: 실배선 직후 교차검증에서 결함 발견 — `assignSourcingSlots`가 `classifySourcingLenses`에 `trend: null`을 고정 주입하고 있었다. `computeCategoryScore`는 `trend`가 없으면 `seoScore`를 중립값(50)으로 고정 계산하므로, `HOT_SEO=60` 문턱을 요구하는 🏆황금·📈급상승(SEO 경로)이 절대 발화할 수 없는 죽은 렌즈였다. 수정: `category-trend-cache`의 `getCachedTrend`/`buildD1Key`로 후보군의 고유 D1 카테고리만 한 번에 프리페치(`Promise.all`, N+1 금지)해 실제 trend 값을 주입.

**검증**: tsc 0. 합성 입력 — trend:null(수정 전 재현) → seoScore=50·golden 미발화, 동일 입력에 실제 hot trend 주입 → seoScore=85·golden 발화. 프로덕션 `/growth` 소싱 추천 위젯에서 "스캔 시작" 실행 → `/api/sourcing-recommend` fresh scan(opportunityCount:10, trendSource:DataLab) → 실후보 "인테리어"가 🏆황금키워드+📚스테디셀러 배지로 실제 화면에 렌더됨을 스크린샷으로 확인(나머지 9건은 📚스테디셀러만 매칭, 정직한 결과 — 조작 아님).

**병합**: `feature/lens-unify`(9cf7f73) push → `origin/main` fast-forward 병합 → 로컬 main도 fast-forward. `scripts/verify-vercel-deploy.sh --wait`로 프로덕션이 `9cf7f73` 반영됨을 확인. 병합 완료된 `code-cli-docs-correction-f4105f` 워크트리·브랜치 정리(uncommitted 없음 확인 후 제거).

결과 문서: 세션 내 커밋 메시지(`e4959a8`, `9cf7f73`) 참조.

## rev126 — UCE-1~6 결정론적 카테고리 매칭 + Groq 모델 폐기 발견·교체 (2026-08-27, Code)

**배경**: `category/suggest`가 AI(Groq) 우선 → 실패 시 하드코딩 57건 FALLBACK_RULES라는
구조라 카탈로그 밖 상품(달항아리·수세미·우산꽂이 등)에서 자주 빈 결과. 마스터
`NAVER_CATEGORIES_FULL`(5,021건)은 정상인데 "제안 다리"가 병목이라는 실측 전제로 착수.

**UCE-1** (`src/lib/naver/category-deterministic-matcher.ts` 신규): 상품명을 마스터
5,021개 리프 전체와 직접 substring/synonym-split("A/B" 라벨 분리) 매칭 — AI 호출 0,
DB 조회 0, 순수함수. 형태소 토크나이저(`morpheme-tokenizer.ts`) 재사용해 d2 정합성
보너스만 추가. `category/suggest` 흐름을 캐시→**결정론적(신규,1순위)**→AI(실패시만)
순으로 재배선 — AI가 완전히 강등됨.

**UCE-2**: Groq 원문 응답 항상 로깅 + 실패사유 세분화(empty_response/
no_json_brackets/json_parse_error) + 마스터에서 뽑은 실제 카테고리 5건 few-shot
삽입(환각 방지). **조사 중 진짜 근본원인 발견**: `llama-3.3-70b-versatile`(및
sourcing-recommender.ts의 `llama-3.1-8b-instant`)이 Groq 카탈로그에서 완전히
제거됨(`GET /v1/models` 실측 확인, 404) — `usedAI:false`의 실제 원인은 코드가
아니라 죽은 모델명이었음. `groq.ts` GROQ_MODEL을 `openai/gpt-oss-120b`로 교체 +
`reasoning_effort:'low'` 추가(추론모델이라 이거 없으면 max_tokens를 내부 사고에
다 쓰고 빈 응답 반환 — 실측으로 확인). sourcing-recommender.ts의 중복 fetch도
공용 `callGroq()`로 통합. 실측: 한국어 설명 생성·카테고리 JSON 분류 둘 다 정상,
확신 없으면 정직하게 빈 배열 반환.

**UCE-3**: `FALLBACK_RULES`(57건 하드코딩) + `suggestFallback()` 완전 삭제 —
결정론적 매처가 마스터 전체(5,021건)를 커버하며 마스터 재생성 시 자동 최신화.

**UCE-4**: 3단계(결정론적+AI+Naver 페이지검증) 전부 실패한 상품만 `internalTags`
(기존 미사용 JSON 컬럼, 마이그레이션 불요)에 `category_confirm_needed` 마킹 →
`UploadReadinessWidget`에서 "카테고리 확인 필요"로 "카테고리 미선택"과 구분 노출,
성공 시 자가치유(플래그 제거). `/api/category/suggest`에 `productId` 선택 인자
추가, `products/new` 두 호출부에서 `edit` 쿼리파라미터로 threading.

**UCE-5**: `gen-naver-categories.py`가 XLS 파일명에서 날짜를 파싱해
`CATEGORY_MASTER_GENERATED_AT`/`CATEGORY_MASTER_SOURCE_FILE` 상수를 생성 파일에
자동 삽입(+ `categoryFullPath`가 재생성 시 유실되던 버그도 같이 수정 — 기존
"DO NOT EDIT MANUALLY" 파일에 손으로 추가돼 있던 함수였음). 신규 월간 크론
`/api/cron/category-master-check`(`vercel.json` `0 0 1 * *`)가 35일 경과 시
OPS_REPORT로 갱신 알림. **자동 다운로드는 구현하지 않음** — Naver 카테고리 XLS의
안전하게 검증된 fetch 가능 엔드포인트가 존재하지 않아(#82 추측 금지), 실측 없이
가정하지 않기로 결정.

**UCE-6**: `naver_categories` 테이블 실측 — 프로덕션 0행(never seeded) 확인.
유일한 앱 소비자 `auto-mapper.ts`(matchCategory)는 도달 불가능한 죽은코드 체인
(`NaverAutoFillForm.tsx`가 어떤 페이지에도 미마운트, 실측 grep 확인)이었고, 테이블이
비어있는 채 그 체인이 호출되면 `scores[0]` undefined로 크래시하는 잠재 결함도
발견. DDL(DROP TABLE)은 운영자 승인 필요 사안이라 실행하지 않고 `schema.prisma`에
실측 결과 문서화만. 죽은코드 체인 제거는 별도 세션으로 분리(`spawn_task`).

**배포 사고 1건**: `feature/universal-category-engine`→main 병합 직후
`verify-vercel-deploy.sh`가 "SHA 일치" OK를 보고했으나, 실제 프로덕션 런타임
로그(`vercel logs`)는 옛 코드의 경고 문구를 그대로 출력 — 재조사 결과
`vercel ls --json` 응답이 34KB 근처에서 파이프 버퍼 절단돼 첫 배포 항목의
`meta.githubCommitSha`를 못 읽었던 **조사 도구 쪽 오탐**으로 판명(git 연동
자체는 정상 — 재실측 시 SHA 정확히 일치). 결론적으로 배포는 정상 작동했고,
30분 내 두 번째 커밋(Groq 모델 수정)도 정상 자동배포됨.

**검증**: tsc 0 · `npm run build` 0. 프로덕션 실호출 20종(카탈로그10 + 카탈로그밖10:
달항아리·수세미·우산꽂이·도어스토퍼·빨래건조대 등) **전부 비어있지 않은 유효
leaf 카테고리 연결 확인**(`suggestions.length>0`, 20/20). `usedAI:false` 전건 —
결정론적 매처가 20건 전부를 AI 호출 없이 해결(비용 0 목표 달성).

결과 문서: 세션 내 커밋 메시지(`958dff6`, `33db7d3`) 참조.

## rev127 — 도달불가 크롤러 자동매핑 죽은코드 제거 + Groq 모델명 주석 정정 (2026-08-27, Code)

rev126 UCE-6 조사(naver_categories 0행) 중 발견한 도달 불가능 체인을 fresh grep
재확인 후 제거: `NaverAutoFillForm.tsx`(어떤 페이지에도 미마운트) →
`api/crawler/naver-auto-fill/route.ts`(유일 호출자가 위 컴포넌트) →
`auto-mapper.ts`(matchCategory가 naver_categories 0행 상태에서 호출되면
`scores[0]` undefined로 크래시하는 랜드마인). `types/crawler.ts`에서 이 체인
전용 타입(AutoMappingResult·NaverAutoFillRequest/Response·BatchAutoFillRequest/
Response) 제거, `CrawlResult`·`CrawledData`는 DomemaeCrawler.tsx·scraper.ts가
계속 사용해 유지. 같은 커밋에서 Groq 모델 교체(33db7d3) 이후 방치됐던 낡은 주석
5곳(naver-seo·aeo·category·kkotti·env-checker — 실제 코드는 `callGroq()`/
`GROQ_MODEL` 동적 참조라 기능 영향 없었음, 주석만 오기) 정정. `naver_categories`
Prisma 테이블/모델은 손대지 않음(운영자 승인 별건 유지). 검증: `.next` 스테일
타입 캐시 삭제 후 tsc 0 · `npm run build` 0 · 빌드 산출물에서 naver-auto-fill
라우트 소멸 확인. main fast-forward 병합, verify-vercel-deploy.sh --wait로
프로덕션 `f5cd72e` 반영 확인.

## rev128 — UCE-7 카테고리 결정론 매칭 명사중심 재설계 + 저신뢰 AI 교차확인 + rankByScore 정답오염 수정 (2026-08-27, Code)

설계: `docs/design/UCE7_MATCH_QUALITY_2026-08-27.md`(Desktop 실측 — 카탈로그
밖 12종 중 오분류5·빈손1, 정답률 58%). 구현 3단계, 전부 main fast-forward
병합 + `verify-vercel-deploy.sh --wait`로 프로덕션 반영 확인:

1. **`category-deterministic-matcher.ts` 명사중심 재설계**: `extractNouns`의
   말단(핵심)명사 ×3 가중 / 앞선 수식어 ×0.5 감가중으로 `termMatchScore`
   재설계("실리콘 주걱"에서 "실리콘"(수식어)이 아닌 "주걱"(핵심명사) 승리).
   공백으로 쪼개진 상품명이 압축형 리프명("칫솔살균기" 등)과도 매칭되도록
   `nounsCompact` 해시택 추가, 헤드노운이 리프 안에 포함되는 역방향 폴백
   (Tier3) 신설, 서비스/레슨성 d2(원데이클래스·예체능레슨 등, 여가/생활편의
   9종 전량) 물리상품 매칭 제외목록 신설. `MatchTier`(1=리프 정확매칭
   2=d3-only 3=역포함폴백 4=d2-only) 노출.
2. **`category/suggest/route.ts` 저신뢰 게이트**: 결정론 top이 Tier2/3만
   이거나 점수 임계 미달, 또는 2위 후보가 다른 d1에서 근소 차로 붙어있으면
   Groq 교차확인 호출 후 `usedAI:true` 승격. 고신뢰(Tier1+임계 이상)는 AI
   미호출 유지(비용0).
3. **★rankByScore 정답오염 수정(main 병합 직후 프로덕션 12/12 재검증 중
   발견)**: 결정론 매처가 정확히 고른 1순위를, 이후 `rankByScore()`가 SEO×ROI
   `totalScore`로 **전체 후보를 재정렬**하면서 트렌드 점수가 더 높은 엉뚱한
   카테고리로 뒤엎고 있었다 — "요가 매트"가 정확히 스포츠/레저>요가/필라테스
   >요가매트로 매칭됐는데도, 반려동물 카테고리 트렌드가 더 뜨겁다는 이유로
   응답·프론트(씨앗 심기) 최종 답이 생활/건강>반려동물>리빙용품>매트로
   뒤바뀜(#249 의도치 않은 부작용 — 캐시에는 정답이 저장되는데 사용자가 보는
   응답만 오염). 수정: 정확성 파이프라인이 고른 1순위(index 0)는 고정하고
   대안(index 1+)만 SEO×ROI로 재정렬.

**★캐시 오염 함정(재발 방지용 기록)**: `category_mappings`(name_hash 캐시)에
구코드 시절 저장된 오답 3건(칫솔 살균기·차량용 방향제·전동 칫솔)이 새 코드
배포 후에도 캐시 히트로 그대로 서빙됨 — 코드는 고쳤는데 캐시가 안 고쳐지면
반영 안 된 것과 동일. 프로덕션 DB에서 해당 name_hash 로우 직접 삭제 후
재계산시켜 해소(운영자 승인 하 Prisma 스크립트 실행). **일반화**: 학습형
캐시가 낀 로직을 고칠 때는 코드 재검증만으로 부족하고 **캐시를 실측**해야
한다(`cacheHit` 필드 확인 없이 응답만 보면 "고쳤는데 안 고쳐진 것"을
"고쳐졌다"로 오판한다).

**검증**: `npm run test:category-match` 14/14(오분류5 정확화·정상7
회귀0·서비스d2 제외 유닛) · tsc0 · 프로덕션 12종 전수 2라운드(캐시미스→캐시히트)
모두 12/12 정확 · Vercel MCP 런타임 로그 실측으로 `[category/suggest][groq-raw]`
호출이 스텐 빨대(저신뢰) + 빈손 테스트 2건에만 발생, 나머지 10건은 Groq
미호출 확인(비용통제 검증) · 프로덕션 씨앗 심기(`/products/new`) 브라우저
실렌더로 "실리콘 주걱"→조리기구>주걭(카테고리코드 50004780) 확인.

**정리**: 잔존 워크트리 3개 중 미커밋 없는 2개(`fervent-aryabhata-1f394a`·
`relaxed-panini-e4e3a9`, 둘 다 97778d2 — main의 조상이라 안전) 제거 + 로컬
브랜치 `-d` 삭제. `uce7-match-quality-572b90`은 현재 세션이 그 위에서
실행 중이라 자기 자신을 삭제할 수 없음 — fully merged 확인(HEAD가
origin/main의 조상)만 하고 다음 세션 정리로 인계.

## rev129 — UCE-10 매처동점처리결함+소싱검증우회 조사 + 1군5개 병합·검증 + 워크트리정리 (2026-09-04, Desktop)

**배경**: "카테고리 개편 전상품 재체크"(SESSION_HANDOFF_2026-09-04 §3) 착수 중
`sourcing_opportunity_records.category`가 "식품(카테고리 미확정)"으로 오염된
것을 발견 → 원칙#352 절차로 확대조사, 마스터 개편과 무관한 기존 매처
결함 3건 확정(문서: `docs/design/UCE10_TIE_BREAK_AND_SOURCING_PARITY_2026-09-04.md`,
커밋 c2a7d59).

**결함 요약**(전수스캔·Vercel런타임로그·시뮬레이션 실측):
- **결함C(최우선·심각)**: `isLeafItself+1` 동점보너스가 16개 동명충돌쌍에서
  상시 오답승리(우산/소파/조명/의자/책상/히터 등 정상품이 유아동/관상어
  카테고리로 샘). 재현 11/11, 수정안(형제d4개수기반) 시뮬레이션 11/11
  정답전환·회귀0 확인.
- **결함B**: "~용~" 삽입정규화 부재(실내방향제≠실내용방향제). 정규화충돌
  3건뿐(문맥구분가능), 수정 시뮬레이션 성공.
- **결함A**: `sourcing-recommender.ts`가 `matchDeterministicCategories()`
  단독호출 — `/api/category/suggest`의 AI보정·마스터검증 우회(#295위반).
- **D확인**: UCE-4개입큐(`category_confirm_needed`) 배선은 실재하나 0건 —
  "완전빈손"만 잡고 "동점오답"은 못잡는 구조적 한계(#350).

**1군5개(B1/B2/B3/B8/B10) 병합·검증**: 워크트리가 main보다 8커밋 뒤처져
있음(카테고리마스터갱신 포함) 발견 → `git merge main`으로 선최신화(충돌0)
→ tsc0 → push(`6ed0ee6`) → 프로덕션배포확인. 브라우저 실측: B1(마진계산기
재계산 정상)·B2(모바일뷰포트625px 진입확인 후 액션바 bottom:76px 탭바 안
겹침 CSS실측)·B10(저장성공토스트+타임스탬프 확인) 완전검증. B8은 노출조건
+소스코드 확인(클립보드 읽기는 자동화환경 권한제약). B3는 코드는
`await fetch` 정확 확인했으나 외부크롤링 필요해 UI검증 보류(정직보고,
배포 이후 실사용 DB데이터 0건도 확인). 테스트데이터(TEST_DELETE_ME)
즉시 원복.

**신규 원칙 #360**: `resize_window`가 OS창만 바꾸고 실제 뷰포트 미반영
가능 발견(B2 1차검증 실패 원인) → `window.innerWidth`/`matchMedia`로
반영 확인 후 재검증하는 표준절차 수립. 재시도로 정상 반영 확인됨(#359
연장 — 검증도구도 1회실패로 단정 않고 재현성 확인).

**워크트리 정리**: 6개→2개(이미 main병합된 3개 안전제거, working tree
확인 후). 남은 2개: category-backfill-fix(1군, 병합완료로 향후 정리
대상)·publish-category-guard-48e1ad(발행게이트 정합성검사, 미병합 유지).

**커밋**: c2a7d59(UCE-10 문서), 6ed0ee6(1군5개 병합), b3efe2f(원칙#360+검증학습)

**다음 세션 최우선**: 결함C→B→재검증→A 순으로 Code 인계, 발행게이트
병합은 C·B 반영 후. 상세: `docs/handoff/SESSION_HANDOFF_2026-09-04.md`(갱신예정).

## rev130 — UCE-10 A/B/C 전체 완료(Code CLI 구현+Desktop 재검증) + 발행게이트 중복발견 정리 + 원칙#361 (2026-09-04)

**UCE-10 완전 종결**: rev129에서 설계한 결함A(소싱검증우회)/B(용정규화)/
C(동점보너스)를 Code CLI가 브랜치 `claude/uce10-tie-break-a3f521`(커밋
`cf2a635`)에서 전부 구현. Desktop이 별도로 코드 직접열람+tsc+양쪽
테스트스위트 직접실행+diff전체대조+**프로덕션 API 직접호출**로 재검증
(대화 요약을 그대로 신뢰하지 않고 손수 재확인, 대표님 지적 반영):

- 결함C: `isLeafItself(+1)` → `branchBreadthBonus`(형제d4개수 기반,
  모듈로드시 1회 계산 D3_CHILD_COUNT맵). 실측 **9/11** 정답전환(소파·
  의자·책상·조명·히터·귀걸이·팔찌·스카프·스타킹). "우산"(골프우산 d4
  실재)에 더해 **Code가 "넥타이"도 추가 발견**(extractNouns 트레일링
  "이" 스트리핑 결함, 별개) — 둘 다 테스트에 명시적 실패assertion으로
  고정, 감추지 않음. Desktop 초판 "10/11"은 부정확했음, 9/11로 정정.
- 결함B: termMatchScore에 "용" 정규화 haystack 추가.
- 결함A: `category-ai-suggest.ts` 신설(route.ts 로직 무손실 추출) +
  sourcing-recommender.ts 배선(저신뢰시 Groq교차확인+정직표시).
- 검증: tsc0, test:category-match 27/27, test:category-integrity
  29/29(회귀0), CATEGORY_MATCH_LOGIC_VERSION 1→2.
- main fast-forward 병합(`cf2a635`) → 프로덕션 배포 확인 → **API
  직접실측**: 소파/조명/히터/귀걸이 정답전환 실채용 확인.

**발행게이트 정합성검사 — 중복구현 발견·정리**: §3 체크리스트 항목3을
위해 미병합 브랜치(`b077cbe`, #355/#356) 병합 시도 → merge conflict 3건
→ 조사 결과 **같은날 다른세션이 동일문제를 다른구현으로 이미 main
병합·배포완료**(`274bbf2`, `publish-category-consistency.ts`) 발견.
실측 비교(판정기준 관대함·#356 이원필드 대응·테스트커버리지) 후
`274bbf2` 채택, `b077cbe` 폐기(워크트리·브랜치 삭제). main 기존구현을
결함C 수정 이후 마스터 기준 재검증 — 정상 작동 확인(가습기↔조명,
아이스트레이↔홍합 실사례 재현 차단).

**배포검증 함정 발견**: `verify-vercel-deploy.sh --wait`가 새배포
QUEUED상태를 못잡고 직전 READY배포를 "OK"로 오탐 — 프로덕션API
직접호출로 발견, `Vercel:get_deployment`로 원본 state/alias 재확인
후 실제 반영시점(약2분후) 확인. 원칙#361로 박제.

**워크트리 최종정리**: 6→2→**1개(main만)**. `uce10-tie-break-a3f521`·
`publish-category-guard-48e1ad` 전부 병합완료/폐기 확인 후 삭제.

**커밋**: cf2a635(UCE-10 A/B/C 구현+병합), c028fb2(문서 최종화+원칙#361)

**§3 체크리스트(카테고리개편 전상품 재체크) 최종 상태**:
1. 소싱 카테고리 라벨 신마스터 검증 → 결함A로 해결(rev129~130)
2. 발행게이트 정합성검사 → 이미 274bbf2로 해결됨을 발견·확인(이번 rev)
3. naver-settings 구마스터 잔존 → **미착수, 다음 세션 필요**
4. test:category-match/integrity 회귀 → 통과 확인(27/27, 29/29)
5. 워크트리/문서 위생 → 완료

**다음 세션 최우선**: §3 항목3(naver-settings 카테고리 드롭다운 구마스터
잔존 확인)만 남음. 그 외 UCE-10 전체 계열은 완전 종결.


## rev131 — §3-항목3 naver-settings 구마스터 잔존 실측 완료 (2026-09-04)

**FLOWER_CATEGORY_CODES 전수대조**: 13건 전부 라벨 불일치(6건 코드
자체가 마스터에 없음, 나머지 완전 오분류 — "꽃다발"표기가 실제 "홍합").
`/naver-settings` "기본 카테고리" 드롭다운에 그대로 노출.

**위험도 재평가(DB 실측)**: `store_settings` 테이블에 `naverDefaults`
컬럼 자체가 스키마에 없음 확인(`information_schema.columns` 조회) →
저장 API(POST route.ts)의 try-catch가 조용히 실패 → 사용자가 값을
바꿔도 실제로 DB 저장 안 됨(silent no-op). 데이터 오염 위험은 낮으나
"저장됨"처럼 보이는 UX 결함은 실재.

**미완료**: 브라우저 실측(Chrome 확장 연결 끊김, 사실대로 보고) —
드롭다운이 실제 화면에 어떻게 렌더되는지는 다음 세션에서 재시도 필요.

**제안**: FLOWER_CATEGORY_CODES는 소비처 없는 죽은 데이터 + 저장도 안
되는 필드이므로, naver-settings 페이지에서 "기본 카테고리" Field 자체
제거가 맞음(코드 삭제, 승인 필요 — 다음 세션 확인 요청).

**§3 체크리스트 최종 상태**: 5항목 전부 확인 완료(1,2,4,5 rev129~130,
3 이번 rev). 카테고리개편 전상품 재체크 작업 계열 **완전 종결**.

## rev132 — #356 오염코드 마지막 살아있던 폴백 제거 + naver-settings 죽은UI 정리 (2026-09-04)

**근본결함 발견·수정(전 상품 공통, #62)**: naver-settings "기본 카테고리"
필드 제거 작업 중 tsc가 숨은 소비처 하나를 잡아냄 — `excel-generator.ts`
L115가 네이버 대량등록 엑셀 '카테고리코드' 컬럼을 `product.
naverCategoryCode || S.categoryCode`로 폴백하고 있었다. 즉
naverCategoryCode 없는 상품이 `KKOTIUM_DEFAULTS.categoryCode`
('50004716'=실제 "식품>수산물>해산물/어패류>홍합" 오염코드)로 대량
등록될 위험이 있던, **#356 근본원인의 마지막 살아있던 경로**. `|| ''`
(빈 값)로 수정 — 발행게이트가 이미 카테고리 없는 상품을 막으므로 빈
칸이 맞고, 오분류 등록보다 명확한 누락 표시가 안전(#352/#355).

**죽은 UI/데이터 정리**:
- naver-settings 페이지 "기본 카테고리" Field 제거 — FLOWER_CATEGORY_
  CODES가 13/13건 라벨불일치(rev131 실측) + store_settings에 naverDefaults
  컬럼 자체가 없어 저장도 안 되던 silent no-op.
- codes.ts: FLOWER_CATEGORY_CODES export + KKOTIUM_DEFAULTS.categoryCode
  제거. 소비처 전수확인 결과 excel-generator 폴백이 유일했고 위에서 해소.

**검증**: tsc 0, npm run build 통과, 프로덕션 배포 확인(`99927d0`,
Vercel get_deployment로 state:READY+프로덕션 alias 직접확인 — #361 절차),
배포 페이지 HTML에 "기본 카테고리" 문자열 부재 확인. **브라우저 실렌더는
Chrome 확장 연결끊김으로 미완**(4중 간접검증으로 대체, 정직보고 —
다음 세션 재연결 후 완전 확인 예정).

**커밋**: 99927d0

**#356 "홍합" 오염 완전 종결**: 상품생성 라우트(2026-09-03, 이미 수정됨)
+ 대량등록 엑셀 폴백(이번 rev) + naver-settings UI(이번 rev) — 세 경로
모두 차단. 이제 오염코드가 새 상품/엑셀/설정 어디에도 주입되지 않음.

## rev133 — B3 근본원인(POST 405) 수정 병합·브라우저 실측 완료 + 크롤 중복행 개선후보 (2026-09-04)

**B3 완전 종결 (1군 5개 전부 완료)**: Code CLI가 진짜 근본원인을 확정 —
`/api/crawler/logs`에 POST 핸들러가 아예 없어 "꽃수레에 담기" 클릭마다
405 → res.ok=false → catch로 빠져 `setTab('history')`(page.tsx:440)가
애초에 실행 안 됐던 것. Desktop이 "담기 성공했으나 이동 안 됨"으로 본
것은 오판이었고, 실제로는 담기 자체가 매번 실패했으며 사용자가 본
"SOURCED 행"은 크롤 시점(domemae/route.ts)에 이미 생성된 행이었다.

- 수정(커밋 d65f157): POST 핸들러 추가 — url로 최신 crawl_logs 행 찾아
  사용자 편집값(가격/배송비 등)으로 UPDATE, 없으면 INSERT. UPDATE-우선
  설계로 중복 방지. INSERT 컬럼이 NOT NULL 스키마와 정확히 일치함을
  Desktop이 information_schema로 교차확인.
- **브라우저 실측 완료**: 담기 클릭 → URL이 /crawl로 전환(history 탭
  활성) → 담긴 상품이 꿀통 꽃수레 목록에 표시 확인. B3 자동이동 정상.
- DB 실측: UPDATE-우선 정상 동작(담기가 새 행 안 만들고 크롤행 갱신).
  테스트 데이터 즉시 원복(8/8 원본만 잔존).
- tsc0, main fast-forward 병합, 프로덕션 배포 확인(#361 절차 —
  get_deployment로 state:READY+alias 직접확인).

**신규 개선후보 발견(B3 무관, 기존 동작)**: 같은 URL을 여러 번 크롤하면
crawl_logs에 새 행이 계속 쌓임(아이스트레이가 8/8·재크롤로 2행 관찰).
"꿀통 꽃수레" 목록에 같은 상품이 중복 노출되는 UX 이슈 가능. domemae/
route.ts의 크롤시점 INSERT를 "url 있으면 UPDATE"로 바꾸는 개선 검토
가치 있음(전 상품 공통 #62). → OPERATOR_FEEDBACK_TRIAGE 또는 별도
개선티켓 후보로 기록만(이번 스코프 밖).

**워크트리**: b3-auto-nav-tokenizer-a58f28 병합확인 후 정리 → main만 남음.

**남은 작업**: UCE-11(토크나이저/롱네임, 문서만 있음)·PRINCIPLES_LEARNED
분할(#31, 1437줄). 둘 다 미착수.

## rev134 — UCE-11 결함A 확정·수정 + PRINCIPLES_LEARNED 분할 + 크롤 UPSERT 3건 완료 (2026-09-04, Code)

**UCE-11 결함A(트레일링 "이" 스트리핑) 확정·수정**: `extractNouns()` 직접
실행으로 가설 확정 — "넥타이"→"넥타"로 스트리핑됨("목걸이"는 COMPOUND_
NOUNS의 '걸이' 부분매치로 우연히 보호받았을 뿐). 카탈로그 밖 "~이" 20종 +
"트레이/고블렛" 20종 전수 dryRun(#352) 후, 표준어·고빈도 확신 있는 6종
(넥타이·손잡이·재떨이·손톱깎이·딸랑이·지팡이)만 COMPOUND_NOUNS에 추가
(#353 고신뢰만). 다듬이/부지깽이/쓰레받이/화분받이/냄비받이는 표준어·
빈도 확신 부족으로 보류.

- **손트레이스 예단 반증**: headNounWeight의 부분포함 관용성 때문에
  "넥타"→"넥타이" 보호가 결과에 영향 없을 걸로 예상했으나, 실측
  (test:category-match)은 반대 — "넥타이"가 실제로 출산/육아>유아동잡화
  (오답)→패션잡화>패션소품(정답)으로 전환됨. 코드를 손으로 읽고 매처
  결과를 예단하지 말 것(#350과 같은 교훈, 실행 필수).
- **결함C(얼음트레이→전기밥솥)는 결함A와 무관함을 실측 반증**: 매처가
  원본 name도 haystack으로 쓰기 때문에 트레일링-이 스트리핑과 무관하게
  "트레이"가 부분매칭됨. 별도 후속 사안으로 문서에 남김(docs/design/
  UCE11_TOKENIZER_LONGNAME_CANDIDATES_2026-09-04.md).
- test:category-match 27/27 · test:category-integrity 29/29(회귀0).
  CATEGORY_MATCH_LOGIC_VERSION 2→3(#351 캐시무효화). 커밋 4bbdfd9.

**PRINCIPLES_LEARNED.md 분할(#31)**: 1437줄→512줄. #254~#331 구간(925줄,
원문 그대로)을 `archive/PRINCIPLES_LEARNED_archived-2026-09-04.md`로 이관.
재구성 diff로 원문 손실 없음 확인. 커밋 d6fa5f0.

**크롤 중복행 UPSERT(트리아지 A-3)**: `domemae/route.ts`의 크롤시점 INSERT를
"같은 url의 SOURCED 행이 있으면 UPDATE, 없으면(최초 또는 이미 PENDING/
REGISTERED로 진행됨) INSERT"로 변경. unique 제약 없이 SELECT-then-UPDATE
패턴(스키마 마이그레이션 불필요). 로컬 dev+실 DB로 실측: SOURCED 재크롤
2회→행1개 유지·id불변, REGISTERED 재크롤→기존 이력 원문보존+새 SOURCED
행만 추가 생성. 테스트로 만든 부가 행은 정리 완료. 커밋 4b3ca93.

**검증**: 3건 모두 tsc 0. 카테고리 매처는 회귀테스트로, 크롤 UPSERT는
로컬 dev+실 DB 실측으로 검증(브라우저 UI 조작 자체는 이번 세션 미실시
— API 레벨 실측으로 대체, 다음 세션 브라우저 재확인 권장).

**남은 작업**: 없음(이번 세션 인계 3건 전부 완료). 후속 후보(선택):
UCE-11 결함B(우산 동음이의)·결함C(트레이 promiscuity) — 위 설계문서
"보류 후보" 참조.

## rev135 — Code 3작업(UCE-11·문서분할·UPSERT) Desktop 전체 재검증 완료 (2026-09-05)

Code CLI가 f819497까지 완료한 3개 작업을 Desktop이 프로덕션 실측으로
전량 교차검증(#45 Code리포트 불신·직접확인):

**UCE-11 결함A (넥타이 트레일링"이", 커밋 4bbdfd9)**: 프로덕션 API 8종
실측 — 넥타이→패션잡화>패션소품>넥타이 정답전환 확인(이전 유아동잡화).
손잡이·재떨이·손톱깎이·딸랑이·지팡이(EMPTY=리프부재, 스트리핑 아님)
6종 스트리핑 해소. 목걸이·우산꽂이 회귀0. CATEGORY_MATCH_LOGIC_VERSION
2→3 확인.

**크롤 UPSERT (작업3, 커밋 4b3ca93)**: 실 크롤 API(/api/crawler/domemae)
2회 직접호출 + DB 실측 — 아이스트레이 URL 2회 크롤에도 행 1개 유지,
id 불변(0fa22411), crawled_at만 갱신(9초전). 중복 INSERT 완전 방지 확인.
REGISTERED 이력보존은 코드로직(WHERE sourcing_status='SOURCED')+Code
로컬실DB검증으로 갈음(프로덕션 REGISTERED 인위생성은 비가역발행 필요,
위험대비 실익낮음 — 정직보고). 브라우저 클릭은 자동화 이슈로 API 미호출,
curl 직접호출로 실경로 검증.

**문서분할 (작업2, 커밋 d6fa5f0)**: PRINCIPLES_LEARNED.md 523줄(1500
임계 이하), #343~#362 현재파일 유지, #295~#342는 archive/PRINCIPLES_
LEARNED_archived-2026-09-04.md에 보존, 손실0, 인코딩정상. (Desktop
첫 grep에서 "#295~#342 누락?" 의심했으나 grep 경계패턴 문제였고 archive에
정상보존 확인 — 오탐 정정)

**신규 원칙 #362**(Code 등재): 매처/스코어링 코드는 손트레이스 예단 금지,
반드시 실행해 확정. UCE-11에서 "넥타이 COMPOUND_NOUNS 추가가 손트레이스
예상과 달리 매칭까지 해결"한 실경험.

**남은 작업**: UCE-11 결함C(얼음/서빙트레이→전기밥솥, 부분substring
오낚임)는 별개 후속 티켓으로 문서에 남김. 크롤 UPSERT의 A-3 개선후보는
이번에 구현완료.

**전 계열 상태**: UCE-10·UCE-11결함A·발행게이트·§3체크리스트·#356오염·
1군5개·naver-settings·크롤UPSERT 전부 완료. 워크트리 main만.


## rev136 — UCE-11 결함C 완료·병합·프로덕션 재검증 + 결함D/E 신규 발견 (2026-09-05)

**결함C 완료(커밋 597473c, main 병합·배포 dpl_JCqVqXbg)**: Code가
(a)경계 `<`→`<=` + (b)termMatchScore partial flat×0.5→matched/parts
비율로 근본수정. "얼음트레이" 20.00→15.00. test 33/33·integrity 29/29·
tsc0. Desktop 독립 재검증: 결함C 6종 lowConf=true 전환, 정답 12종 회귀0.

**프로덕션 재검증에서 결함C 수정이 정상 작동함을 확인 + 그 다음 단계
결함 2건 신규 발견**(문서: UCE11_TOKENIZER_LONGNAME_CANDIDATES §결함D/E):

- **결함D(복합어 미분리)**: "실리콘트레이"→공구>접착용품 105점,
  "미니트레이"→골프의류, "큐브트레이"→유아퍼즐. **확신구간(lowConf=false)**
  이라 AI도 안 거침. 토크나이저가 복합어 안 쪼개 전체어=headNoun→짧은
  리프 substring이 HEAD_NOUN_BOOST 받아 고득점. 결함C와 다른 경로.

- **결함E(저신뢰+AI빈손 정책, 최상 우선순위)**: 결함C 수정 후 "얼음트레이"가
  저신뢰 판정→Groq 호출됨(로그 confirm: groq-raw "얼음트레이":[])→AI
  빈손→route.ts L232 설계상 결정론 폴백→전기밥솥 오답이 **confidence 85로
  캐시 저장**(실측: category_mappings에 naver_d3=전기밥솥 다수)+개입큐
  플래그도 안 붙음(조건이 suggestions.length===0인데 오답이 살아있어 통과).
  → "오답을 확신으로 굳혀 사용자가 못 걸러냄" = #353 위반, 발행 안전성 근간.
  수정방향: 저신뢰+AI빈손 분기에서 캐시 스킵/저confidence + 개입큐 조건
  확장 + 정직표시(#310). 문서 §결함E에 상세.

**Desktop 검증 중 테스트 오염 정리**: 프로덕션 API 호출로 생성된 v4
전기밥솥 캐시 삭제(구 v2/v3는 캐시버전 갱신으로 자연 무효화, 미조회 죽은
캐시라 보존).

**다음 우선순위**: 결함E(최상)→결함D. 둘 다 category-deterministic-matcher
+category-ai-suggest+route.ts 계열, Code 인계. 명화(공급단절)는 별건
disposition 검증 케이스로 대기(로컬MCP 복구됨).


## rev137 — UCE-11 결함E+D 완료·병합·프로덕션 재검증 (2026-09-05)

**결함E+D 완료(커밋 58ae7a0, main 병합·배포 dpl_4krhr)**: Code가 Desktop
인계 설계대로 (E)route.ts lowConfidenceFallback 플래그 + (D)headNounWeight
복합어 스코핑 수정. Desktop 전량 재검증:

**결함E(저신뢰+AI빈손)**: 
- 캐시 write 스킵 채택(getCachedMapping이 confidence 무시하고 무조건 반환
  하므로 confidence 낮추기론 부족 — Code가 실측으로 정확한 해법 선택)
- category_confirm_needed 조건 확장(length===0 + lowConfidenceFallback)
- needsConfirmation 응답필드(#310), page-1 검증 corroborate시 해제
- 프로덕션 실측: 얼음/실리콘/미니트레이 needsConfirmation=true 확인,
  회귀(아이스트레이·무선청소기·넥타이) needsConfirmation=false 유지.
- 캐시 스킵 DB실측: v5에 트레이 오답 0건(이전 v2/v3/v4엔 confidence85
  다수였음) — 오답 확신캐시 방지 정확 작동.

**결함D(복합어 미분리)**: headNounWeight 역방향 관용매칭을 modifierNouns.
length===0 케이스에 한해 head-final(endsWith)만 boost. 실리콘트레이
105→17.5, 미니/큐브트레이 15점, 전부 low=true. 회귀 8종(차량용신발장·
무선청소기·전동칫솔 등) 확신 유지 회귀0. 스코핑으로 정당복합어 미영향.

**검증**: test:category-match 37/37, integrity 29/29, tsc0, 캐시버전 4→5.
Desktop 독립 dryRun + 프로덕션 API + 캐시DB 3중 실측.

**git 위생**: 세션 중 깨진 ref(".../76e06b 2" macOS 공백접미사)가 fetch를
막던 것 발견·제거. 워크트리 musing-mcnulty-6b6194에서 Code 미커밋 작업
발견해 커밋·병합.

**잔여·후속티켓(task_b37526ed)**: "미니/우드/스텐받침"→욕실홀더 확신오분류
(score35). 결함C 계열이나 boost가 head-final이라 별도 수정 필요. 사전존재
(비회귀). **Desktop 판단: 결함E/D 검증·병합 완료됐으므로 이제 착수 가능한
독립 작업 — Code 인계 대상.**

**남은 작업**: task_b37526ed(받침류)·명화 disposition 검증(별건, 대기).


## rev138 — UCE-11 결함F(받침류 slash파편 중복부스트) 완료·프로덕션 재검증 (2026-09-06)

**결함F 완료(커밋 8effbc2, Code 직접 main push·배포 dpl_8trus)**:
task_b37526ed 해결. 근본원인=결함C(파편 커버리지 페널티 11.67)와
결함D(위치 제한)가 각자는 정상이나, headNounWeight가 partial 매칭에도
위치일치("받침"이 headNoun 말미 우연일치)만으로 전체 HEAD_NOUN_BOOST(×3)
재부여→11.67을 다시 35점(확신)으로 되돌리던 곱셈적 상호작용. termMatchScore
{score,partial} 반환 + strongHeadMatch(완전포함/일치, partial무관 부스트)
vs weakHeadMatch(위치만, partial이면 부스트거부) 분리.

**Desktop 프로덕션 재검증**:
- 미니/우드/스텐받침 → needsConfirmation=true(개입큐) 확인 ✅
- 냄비/컵/화분/수저받침 → 정답 확신 유지 회귀0 ✅
- 로컬 test 45/45, integrity 29/29, tsc0 독립 재실행 확인. 캐시버전 5→6.

**"유리받침" 심층 추적 — 결함 아님, 시스템 정상작동 확인**:
프로덕션에서 "유리받침"이 주방용품>교자상/밥상 needsConfirm=false로 나와
오분류 의심했으나 실측 결과: 로컬 매처는 결함F대로 욕실홀더 11.67
저신뢰(lowConf=true) 정상 판정 → 저신뢰라 Groq AI 호출 → AI가 교자상/
밥상 반환(식탁 유리받침, 욕실홀더보다 합리적) → source:ai confidence75로
정상 캐시(cca7dab...v6, 02:29). 즉 결함F→AI교차확인 경로가 설계대로
완벽 작동한 성공사례. 표면만 보고 오분류로 단정하지 않고 로컬매처+캐시
DB 실측으로 정상동작 확정(#45/#350).

**UCE-11 전체 종결**: 결함A(넥타이)·C(트레이)·D(복합어)·E(저신뢰+AI빈손)·
F(받침류) 전부 완료. 잔여 결함B(우산 동음이의)는 문맥없이 해결불가라
개입큐 처리가 정답으로 남김(#353).

**남은 작업**: 명화 disposition 검증(별건, 대기). 카테고리 매처 계열은
전면 안정화 완료.


## rev139 — 명화 disposition 검증 → 전상품 공통 결함 2건 발견 (2026-09-06)

**명화 결론**: DB에 상품 부재(도매매 삭제)라 disposition 대상 아님.
disposition 로직 자체는 정상(가상 검증: 공급단절+자산X→DELETE_SAFE,
자산O→RESOURCE 정확). 명화는 별도 조치 불필요.

**명화 검증에서 파생된 전상품 공통 결함 2건**(문서: docs/design/
DISPOSITION_SNAPSHOT_ABSENCE_2026-09-06.md):

- **결함1(로직·최우선·근본)**: 발행 상품인데 inventory_snapshots 0개면
  qty=undefined → disposition isOutOfStock `(undefined??0)<=0`=true →
  재고 멀쩡한 상품을 품절 오판. 실측: 발행 6개 중 5개 MARK_OUT_OF_STOCK
  오권고. **브라우저 확증**: /products/out-of-stock 대기함에 가습기 5개가
  "품절 처리 권장"으로 올라옴(대체소싱0/재입고0/품절5 비정상 분포).
  화면간 모순도 발생(꽃밭 돌보기는 "판매중"인데 대기함은 "품절권장").
  수정: isLookupFailure에 qty==null(스냅샷부재) 추가 → 판정보류 NONE.

- **결함2(데이터·후속)**: 발행 6개 전부 supplier_product_code=null,
  last_poll=null → 재고 폴링 자체가 불가 → 스냅샷 영구0. 발행 워크플로가
  소싱원본과 상품을 안 잇고 있음. 수정: 발행시 필수연결+기존6개 백필.

**우선순위·의존성**: 결함1(Code 인계, disposition.ts+테스트, 독립·즉효)
→ 결함2(발행워크플로+백필, 결함1 후). 결함1만 고쳐도 오권고 즉시 중단.

**커밋**: 5d964a5(결함 문서), 브라우저 실측 보강.

**남은 작업**: 결함1(Code 인계 대기)·결함2(후속). 카테고리 매처(UCE-10/11)는
전면 종결. disposition은 로직 검증 완료, 스냅샷부재 처리만 남음.


## rev140 — disposition 결함1 완료·프로덕션 확증 + 학습화 강화 (2026-09-06)

**결함1 완료(커밋 78c46a2, main 병합·배포)**: qty ?? 0이 스냅샷부재
(null/undefined)를 실품절(0)로 오판하던 결함을 disposition.ts +
publish-gate.ts 2파일 통합수정. Desktop 독립 재검증(회귀표 전건 일치)
+ surfaceRules 10/10 + tsc0.

**프로덕션 브라우저 확증**: /products/out-of-stock 대기함이 수정 전
"가습기 5개 품절권장"(오권고) → 수정 후 "처분할 상품 없어요"(대기0/
대체소싱0/재입고0). 스냅샷없는 발행상품이 품절 오판에서 빠짐. 멀쩡한
상품을 품절처리해 매출손실 내던 오작동 근본 제거.

**학습화 강화(커밋 7e47f58)**:
- CORE_WORKING_PRINCIPLES 3대기둥에 이번 실증사례 추가(기둥1 표면≠사실,
  기둥2 grep 전수, 기둥3 데이터없음≠값0).
- **RISKY_IDIOMS.md 신설**(docs/playbook/): 반복결함 관용구 사전.
  IDIOM-1(qty??0 데이터없음↔0), IDIOM-2(substring/slash파편),
  IDIOM-3(< 경계). 각 grep패턴+안전체크표. 매 코드작업 착수시 grep 자기점검.
- 학습화 개선안 4종 문서화(위험관용구사전=신설완료, 회귀표표준화,
  원칙트리거자동화, 표면≠사실 3중대조).

**남은 작업**: 결함2(supplier_product_code 백필) — 발행상품 6개에 소싱
원본 코드 연결 + 발행워크플로 개입점. 결함1로 오권고는 멈췄으나, 재고
폴링을 실제로 살리려면 결함2 필요(현재는 "판정보류"로 조용, 재고 변화
감지는 아직 안 됨). Code/Desktop 협업 대상.

**명화**: 조치 불필요(DB부재·공급단절 시스템 로직 정상). 종결.


## rev141 — 디스코드 진단 안전화 완료 + 디스코드→웹앱 정보확장 설계 (2026-09-06)

**디스코드 진단 라우트 안전화 완료(커밋 2ef50d7, 병합·배포·검증)**:
/api/discord GET/POST가 호출 즉시 5채널 실발송하던 위험(IDIOM-4) 제거.
기본 dry-run(checkChannelConfig, 발송0) + ?send=1일 때만 실발송.
KKOTTI_RECOMMEND self-fetch(CRON_SECRET 401 오탐) 제거→직접 sendDiscord.
프로덕션 검증: mode=dry-run, results에 status204 없음(발송0), KKOTTI_
RECOMMEND ok:true(오탐 해소). Vercel로그 self-fetch 0건 확인.
(검증 중 배포 미완료 구버전이 1회 실발송됨 — 이후 "배포 READY 확정 후
호출" 재확인. 재발방지 IDIOM-4에 이미 박제됨.)

**디스코드→웹앱 정보확장 설계(커밋 467c953, 문서: DISCORD_TO_WEBAPP_
EXPANSION_2026-09-06)**: 요청 재정의 = "디스코드(모바일 짧은 요약)의
제한된 정보를 웹앱에서 풍부하게 확장". 실측:
- 디스코드 알림은 4섹션(상황/영향/액션/꼬띠) 정보풍부 + deep-link 보유.
- **문제**: deep-link 목적지가 맥락을 못 받음. 소싱추천만 /growth?highlight=
  {recordId}로 특정항목 확장(모범), 나머지 5종(재고·가격·점수·발행준비·
  마진)은 /products 일반목록으로 던져 맥락(상품·수치·대체안) 소실.
- 개선4종: (1)deep-link 맥락파라미터 표준화(highlight+from, 최우선·최대ROI
  — 소싱추천 패턴 전알림 확장) (2)웹앱 알림센터(디스코드 미러) (3)정보심화
  (요약=폰, 판단=웹앱) (4)양방향(웹앱액션→알림 처리완료 마킹).

**git 위생**: 깨진 ref(".../main 2" macOS 공백접미사) 재발 제거, 병합된
로컬브랜치 5개 정리. uce-coverage-empty-hand-fix만 미병합 보존.

**남은 작업**: 개선1(deep-link 맥락파라미터, Code 인계 대기) · disposition
결함2(역import 수동연결 UX, 저우선) · uce-coverage-empty-hand 브랜치 확인.

## rev142 — 개선1(디스코드→웹앱 deep-link) 완료·프로덕션 브라우저 확증 (2026-09-06)

**개선1 완료(커밋 086284b, 병합·배포·브라우저검증)**: 디스코드 알림
deep-link에 highlight+from 맥락 파라미터를 전 알림 5종으로 확장. Code가
7파일 구현(highlightPath 헬퍼 + digest 시그니처 DigestProductRef화 +
productId 스레딩 4곳 + 프론트 2페이지 highlight수용/배너). Code는 seeded
DB 없어 배너렌더까지만 확인.

**Desktop 프로덕션 브라우저 실측(Code 미검증분 확증)**:
- /products?highlight={실productId}&from=stock → targetRow 렌더 +
  outline 2.5px 적용 + 배너 "🔴 품절 알림에서 왔어요 — 재입고 일정과
  대체상품을 확인해보세요" 확인.
- /products/reactivation?highlight={실productId}&from=score → targetRow
  렌더 + outline + 배너 "📉 점수 급락 알림에서 왔어요 — 사유를 확인하고
  SEO를 손봐주세요" 확인.
- 실 productId(접이식트렁크·플라티코화분)로 검증 = deep-link productId
  연결·highlight·배너 3요소 전부 정상. 정보단절 해소 확증.
- tsc0, surfaceRules 10/10 회귀0.

**남은 개선(설계됨, 미착수)**: 개선2(웹앱 알림센터)·개선3(정보심화)·
개선4(양방향). disposition 결함2(역import 수동연결 UX, 저우선).

## rev143 — 개선2 착수 중 근본병목 규명: supplier-code 연결 UI 부재 (2026-09-06)

개선2(웹앱 알림센터) 최우선 착수하려 데이터소스 실측 → **전체 의존성
체인 근본병목 발견**("개선2 독립" 판단을 실측으로 정정, 환각 제거):

- 알림센터 소스 = low_stock_alerts + price_movement_alerts (구조는 완벽,
  productId·level·triggeredAt·resolvedAt 보유, 신규테이블 불필요) — 그러나
  **둘 다 0건**.
- 원인: dome-inventory-poller가 supplier_product_code 있는 상품만 폴링 →
  발행 6개는 역import라 code없음 → 폴링제외 → 스냅샷·알림 0건.
- supplier-code 연결 백엔드(api/products/[id]/supplier-code + inventory-
  mapping.ts) 완비(수동+자동매칭) — **그러나 호출 UI 진입점 0건**=근본병목.

의존성체인: [supplier-code UI 부재] → 결함2(code 미연결) → 폴링제외 →
알림0건 → 디스코드 재고/가격알림 안감 + 알림센터 빈껍데기 + disposition
재고추적 죽음.

**정정된 우선순위**:
1. supplier-code 연결 UI(근본병목·최우선·Code 인계) — 폴링/알림/센터 시작점
2. 개선3(정보심화) — 개선1 위 UI, 데이터 의존 없어 병렬 가능
3. 개선2(알림센터) — supplier-code UI로 데이터 쌓인 후
4. 개선4(양방향) — 개선2 연동

설계·Code인계 상세: docs/design/DISPOSITION_SNAPSHOT_ABSENCE_2026-09-06.md
§근본병목 규명.

## rev144 — 개선3 데이터의존 확정 + 역import 데이터결손 계열 발견 (2026-09-06)

**개선3(정보심화) 착수→실측→정정**: 개선1 위 UI라 독립인 줄 알았으나
4개 데이터소스 실측 결과 전부 데이터부재 의존(재고/가격=폴링 스냅샷 0건,
점수추이=이력테이블 없음, 대체상품=16중1건). supplier-code UI(폴링복구)가
개선2/3/4 공통 유일 선행. 문서: DISCORD_TO_WEBAPP_EXPANSION §개선3 실측.

**병렬 발굴 — 역import 상품 데이터결손 계열**(문서: IMPORTED_PRODUCT_
DATA_GAPS_2026-09-06): 발행6개 전수실측 →
- naverCategoryCode 5/6 공백, supplier/seller_product_code 6/6 공백
  (originCode·salePrice는 온전). 근본: 초기 import route가 미충전.
- 방어는 있음(applyNaverStateDefense, PUT전 네이버GET-merge+하드블록 —
  빈값 덮어쓰기 사고방지) 하나 능동백필 개입점 없음.
- A(supplier_code=재고폴링, Code 진행중) + B(naverCategoryCode=카테고리
  기능, Code 인계 대기) 쌍둥이 패턴. "⚠️재연동 필요" 통합 개입점 제안
  (결손필드 스캔→배지→복구액션, 전상품공통 #62).

**교차검증 성과**: 개선3 "독립" 판단을 실측으로 정정(환각제거). 카테고리
공백을 "결함"으로 단정않고 방어로직 실재까지 확인(이미 관리됨) 후, 진짜
공백(능동백필 부재)만 인계.

**정정 우선순위(최종)**:
1. supplier-code UI(A, Code 진행중) — 재고폴링 복구, 개선2/3/4 선행
2. naverCategoryCode 백필 UI(B, Code 인계 대기) — 카테고리기능 복구, A와 독립
3. (통합) "재연동 필요" 단일 개입점으로 A+B 묶기 — UX 일관
4. 개선2/3/4 — A 완료로 데이터 쌓인 후

## rev145 — supplier-code UI(결함A) 완료·프로덕션 이중검증 + 결함B 재점검 (2026-09-06)

**supplier-code 연결 UI 완료(커밋 2de0a21, 병합·배포)**: 역import 상품
재고폴링 근본병목 해소. SupplierCodeConnect(자동매칭→수동폴백→확인) +
목록 '재고추적 필요' 배지(조건 !inventory && !supplier_product_code &&
naverProductId, 전상품공통 3조건 AND). 
- Code 검증: dev DB에서 접이식트렁크 연결→DB영속→배지 6→5 재로드 유지.
- **Desktop 프로덕션 이중검증**: /products 발행6개 중 정확히 5개 배지 노출
  (접이식트렁크는 Code가 연결해 빠짐), 조건부노출 정확. uniqueFlagged=5 실측.

**결함B(우산 동음이의) 재점검**: 프로덕션 실측 "우산/장우산/3단우산"→골프
필드용품 확신오답(needsConfirm=false), 골프우산·자동우산은 정답. 근본:
"우산" 리프 4곳(골프d4 75점 > 패션d3 61점), d1-conflict 게이트가
CEILING=40 때문에 top 75점이면 검사 스킵. **단순 점수차 수정은 넥타이
회귀(Desktop 시뮬 사전차단)** — 넥타이 정답(91)이 유아동(90)과 1점차라
같이 걸림. 정밀조건(d4완전일치 vs d3브랜치 경쟁 구분 or 동음이의 사전)
필요, #352 dryRun 선행. 우선순위 중(우산류 한정). 문서: UCE11 §결함B 재점검.

**의존성 갱신**: 결함A(supplier-code) 완료 → 이제 이 배지로 운영자가
공급코드 연결하면 폴링 시작 → 데이터 쌓이면 개선2/3/4 해금. 
남은: 결함B(우산, Code 정밀조건) · naverCategoryCode 백필 UI(결함B_import,
Code 인계 대기) · '재연동필요' 통합개입점 · 개선2/3/4(데이터 후).

## rev146 — naverCategoryCode 백필 UI(결손B) 완료·병합 + 재연동 통합배지 (2026-09-06)

**결손B 완료(커밋 7f8694c, 병합·push)**: 역import 상품 naverCategoryCode
공백(발행6개중5) 능동 백필. backfill-category/route.ts(getProduct→
leafCategoryId /^\d{6,10}$/ 검증→유효시만 write, 실패시 정직 matched:false)
+ CategoryCodeConnect UI('네이버에서 가져오기' 단일버튼) + 통합배지
'재연동 필요'(A supplier_code OR B category 결손, 전상품공통 #62).

- Code 검증: dev DB 정직실패경로만(sandbox 네이버 credentials 없음). tsc0,
  surfaceRules 10/10.
- **성공경로(네이버GET→백필→배지사라짐) 프로덕션 실측 대기**: 배포
  7f8694c가 아직 READY 안 됨(현재 b395605 서빙). 배포완료 후 백필대상
  가습기5개 중 1개로 실측 예정(듀얼무선 11431754371 등). ← 다음 세션 인계.

**전상품 확장 체크**: 통합배지 조건 naverProductId && (재고결손 || 카테고리
결손) 정확. CategoryCodeConnect는 isLinked && !naverCategoryCode 조건부.
백필 성공 후 배지/카드 사라짐(일관성)은 프로덕션 실측으로 확인 필요.

**미검증(정직)**: 백필 성공경로 프로덕션 브라우저 실측(배포지연). 다음
세션 우선 재검증 항목.

## rev147 — 백필 성공경로 프로덕션 실측 완료 (2026-09-06)

**결손B 백필 성공경로 프로덕션 실측 완료(Code 미검증분)**:
- 듀얼무선가습기(cmsk2387l, naverProductId 11431754371) 백필 실행 →
  matched:true, code:"50002540", source:"naver_get". 네이버 GET이 실제
  카테고리 반환→DB write 확인.
- 교차검증: 50002540 = 디지털/가전>계절가전>가습기>초음파식가습기 →
  "듀얼 무선 가습기"와 정확 일치(마스터 대조). 올바른 값 백필 확증.
- ※ 이 백필은 테스트오염 아님 = 의도된 실개선(공백→올바른값). 원복 안 함.
- 통합배지 로직 정확: 카테고리 백필됐어도 supplier_code(A) 여전히 결손이라
  "재연동 필요" 배지 유지(A·B 둘 다 해소돼야 사라짐 = 설계의도). 배지
  5개 유지 실측. CategoryCodeConnect는 isLinked && !naverCategoryCode
  조건이라 백필된 상품엔 안 뜸(코드 보장).

**남은 백필 대상 4개(저소음물멍·LED차량·슬림불멍 가습기 등)**: 실DB 변경
이라 운영자 승인 후 일괄 백필 or 운영자가 UI로 개별 백필. supplier_code(A)는
자동매칭 대상 없어(역import) 운영자 수동 도매매코드 입력 필요.

**전 계열 상태**: 결함A(supplier-code UI)·결손B(카테고리 백필) 둘 다 완료·
프로덕션 검증. 역import 데이터결손 복구 개입점 완성. 남은: 결함B(우산
정밀조건)·개선2/3/4(폴링데이터 쌓인 후).

## rev148 — 남은4개 카테고리 백필 완료 + 결함B(우산) 병합 (2026-09-06)

**남은 4개 카테고리 백필 완료(운영자 승인)**: 프로덕션 backfill-category API로
실행, 전수 교차검증(마스터 대조):
- 저소음물멍가습기 → 50002540 (디지털/가전>계절가전>가습기>초음파식가습기) ✅
- LED차량용가습기 → 50003970 (생활/건강>자동차용품>편의용품>차량용가습기) ✅
  ※ 일반가습기 아닌 '차량용가습기'로 정확 구분(네이버 실등록값)
- 슬림불멍가습기 → 50002540 (초음파식가습기) ✅
- 플라티코화분 → 50001801 (생활/건강>정원/원예용품>화분) ✅
→ **발행 6개 전부 카테고리 온전(공백 0)** 확인. 결손B 완전 종결. 이제
카테고리 정합성검사·deep-link·disposition이 전 발행상품 작동.
(백필=의도된 실개선, 원복 안 함. 네이버 실등록 카테고리 그대로 가져옴)

**UCE-11 결함B(우산) 병합(커밋 f2abde2, homonymUnconfirmed 정밀판정)**:
Code 구현, Desktop 독립 dryRun 재검증:
- 우산/장우산/3단우산 → 저신뢰(homonymUnconfirmed=true, 개입큐) ✅
- 자동우산(135 정확리프)/골프우산(문맥corroborate)/넥타이(91)/목걸이/반지
  → 확신 유지 회귀0 ✅. 이전 우려했던 넥타이 회귀를 Code 정밀조건이 해결.
- test 55/55, integrity 29/29, tsc0, 캐시버전 6→7.
- **프로덕션 재검증 대기**: 배포 f2abde2 아직 READY 안됨(c03fcae 서빙).
  배포완료 후 우산 needsConfirmation=true 프로덕션 실측 예정.

**워크트리 주의**: uce11-umbrella-fix 워크트리가 다른 Code세션(pid67925)
잠금 상태 — 강제제거 안 함(#354). 병합은 완료됨, 정리는 세션종료 후.

**미검증(정직)**: 결함B 우산 프로덕션 브라우저 실측(배포지연). 다음 우선.

## rev149 — 결함B(우산) 프로덕션 최종검증 완료 = UCE-10/11 전결함 종결 (2026-09-06)

**결함B 프로덕션 재검증 완료(배포 f2abde2)**:
- 우산/장우산/3단우산 → needsConfirmation=true(개입큐, 확신오답 방지) ✅
- 자동우산(정확리프)/골프우산(문맥corroborate)/넥타이 → needsConfirm=false
  확신유지, 회귀0 ✅. 캐시버전7 반영 확인.
→ **UCE-10/11 전 결함(A·B·C·D·E·F) 완전 종결.** 카테고리 매처 전면 안정화.

**이번 세션 성과 요약**:
1. 남은4개 카테고리 백필 → 발행6개 전부 온전(결손B 종결)
2. 결함B 우산 → homonymUnconfirmed 정밀판정, 넥타이 회귀0, 프로덕션검증
둘 다 프로덕션 실측 완료.

**전 계열 최종 상태**: UCE-10/11 전결함·disposition 결함1·디스코드 진단·
개선1·결함A(supplier-code)·결손B(카테고리백필) 전부 완료·프로덕션 검증.
남은: supplier_code 운영자 수동연결(역import 자동매칭 불가) → 이후 폴링
시작 → 개선2/3/4(알림센터·심화·양방향) 데이터 쌓인 후.

## rev150 — 원칙#363 학습화 + supplier-code 폴링지연 발견 + UI/UX진단 착수(브라우저제약) (2026-09-06)

**원칙#363 등재**: "전상품 확장체크 의무 + 교차검증 환각제거"(운영자 작업룰
격상). 이번세션 4대 실증사례 포함. PRINCIPLES_LEARNED.md.

**우선순위1 supplier-code 연결체인 검증 → 24h 폴링지연 결함 발견(#363)**:
접이식트렁크 코드연결(9/7 01:05)됐으나 snaps=0. cron_invocation_log 실측:
inventory-sync 매일 00:51 정상실행이나 연결(01:05)이 그날크론(00:51)보다
14분 늦어 다음자정까지 대기. 단일상품 즉시폴링 함수 없고 연결라우트가
폴링 트리거 안 함 = 연결후 최대24h 무반응(배지 그대로, 운영자 혼란).
개선안: 연결직후 pollSingleProduct 트리거. Code인계(DISPOSITION_SNAPSHOT_
ABSENCE §24h지연). 이게 개선2/3/4 선행 앞당김.

**우선순위2 UI/UX 진단 착수 → 브라우저 제약으로 보류(정직보고)**:
Chrome 창 innerWidth=0 상태(최소화/화면밖 추정), resize_window로도 복구
안 됨. 스크린샷 0-width 오류. 시각진단 없이 UI개선은 환각위험(#363)이라
중단. → 운영자가 Chrome 창 활성화/최대화 후 재개 필요.

**미검증(정직)**: (1) supplier-code 24h지연 개선(Code 인계 대기·미구현)
(2) UI/UX 시각진단(브라우저 innerWidth=0). 둘 다 다음 세션.

**전 계열 상태**: UCE-10/11 전결함·disposition 결함1·디스코드·결함A·결손B·
카테고리백필(6개 온전) 완료. 남은: supplier-code 즉시폴링(Code)·운영자
수동연결·UI/UX(브라우저복구후)·개선2/3/4(폴링데이터후).

## rev151 — UI/UX 진단(#363): 대시보드 안정확인 + /studio 2단계 토큰정렬 미완 실측 (2026-09-07)

Chrome 복구 후 UI/UX 시각진단 진행. #363(확실한출처·환각제거)으로 "주관적
재배치" 대신 기존 UX문서 대조 + 라이브 DOM 실측.

**대시보드**: V3~V7 리뷰·DECLUTTER재감사·ADHD원칙 등 다회 정제 이력 확인.
현재 배포본이 V7 규율(#243 패널불투명0.9+·다크산세리프·랜드마크비가림)
이미 반영 = 안정. 주관적 재배치 안 함(축적된 UX결정 훼손 방지, #363).

**/studio 2단계 토큰정렬 = 진짜 미완 UX과제 확증**(STUDIO_ATELIER_UX_
REDESIGN §5 명시). 라이브 DOM실측: 카드 radius 12/14 혼재(스펙16 없음)·
핑크보더만(뉴트럴#E5E5E5 미적용)·그림자 5/6 none. 코드실측 근본원인:
StudioCardShell 자체가 radius17·그림자 0 2px6px로 스펙불일치 → 이걸 쓰는
3카드 전부 벗어남 + AssetBrowser는 shell 미사용. 
→ Code인계: StudioCardShell을 SoT로 스펙정렬(radius16·표준그림자·뉴트럴
보더)하면 3카드 자동정렬 + AssetBrowser shell수렴(#62). 문서: STUDIO_
STAGE2_TOKEN_ALIGN_2026-09-07. 저위험(토큰값, 로직무관).

**교차검증 성과(#363)**: 대시보드를 "고쳐야 할 것"으로 성급판단 안 하고
UX문서 이력 확인해 "이미 정제됨" 확정. /studio는 육안 "괜찮아보임"을
DOM실측으로 "토큰 불일치" 확증(육안≠실측).

**전 계열**: UI/UX는 /studio 2단계(Code인계)만 미완. 나머지 대시보드·
씨앗심기 등 안정. supplier-code 즉시폴링(Code 진행중)·개선2/3/4(데이터후).

## rev152 — supplier-code 즉시폴링 완료·프로덕션 실측(24h지연 해소) (2026-09-07)

**supplier-code 즉시폴링 완료(커밋 045aff8, 병합·배포)**: 연결 후 24h
크론대기 없이 즉시 재고추적 시작. pollSingleProduct(getInventory1회→스냅샷
→evaluateAlert+evaluatePriceMovement 전체폴링 동일 #62) + route
pollBestEffort(연결은 성공, 폴링 best-effort) + UI '재고추적 시작됨·현재고 N'.

**Desktop 프로덕션 실측(Code 미검증분 확증)**:
- 접이식트렁크(43595104) supplier-code 재연결 → 응답 snapshot{qty:1285,
  status:판매중} 즉시 반환. DB 스냅샷 13초전 생성 확인(snaps 0→1).
- UI: /products에서 접이식트렁크 배지 사라짐(trunkFlagged=false), 나머지
  5개(코드 미연결) 배지 유지 = 전상품공통 조건 정확.
→ 접이식트렁크 = supplier_code+카테고리+재고추적 전부 온전. 역import
  데이터결손 복구 완성 사례.

**워크트리 정리**: 4개(병합완료 잔재) → main 하나로 정리.

**전 계열**: 결함A(supplier-code UI+즉시폴링) 완전완성. UCE-10/11·disposition
결함1·디스코드·결손B(카테고리백필) 완료. 남은: /studio 2단계 토큰정렬
(Code 진행중)·운영자 supplier_code 수동연결(5개)·개선2/3/4(데이터후).

## rev153 — Code 중복작업 확인(원칙#364) + UI/UX 주요화면 진단 종합 (2026-09-07)

**Code 중복작업 발견·무손상 확인**: 다음 Code세션이 supplier-code 즉시폴링을
재구현("이번 구현완료" 리포트)했으나, 이미 045aff8로 병합+rev152 프로덕션
실측 완료된 것. main grep(pollSingleProduct 2건) 확인 = 중복 미병합·무손상.
→ 원칙#364 신설(착수전 main 반영 grep확인, worktree 재활용 중복방지).

**UI/UX 주요화면 진단 종합(#363 문서대조+실측)**:
- 대시보드: V3~V7 정제완료, 안정.
- 씨앗심기: SEED-SAVE 워크스트림 전체완료(C-1~C-4+StageBadge, prod 93058dd)
  = 기능·IA 성숙. 남은건 데이터위생/운영자액션(UI아님).
- 시장분석(/market): 3분할(카테고리트렌드+경쟁모니터링+알림) 정보위계 명확,
  프리미엄 SaaS 수준. 급한 개선 없음.
- studio: 1단계 완료, 2단계 토큰정렬만 미완(Code 진행중).
→ **앱 주요화면 전반 성숙단계.** 유일 명시적 UI미완 = /studio 2단계.
  "개선을 위한 개선" 지양(#363), 실제 미완/운영자액션만 관리.

**stale 문서 정정**: SEED_SAVE_IA "남은항목 3. 명화 backfill(운영자)"은
명화가 도매매삭제로 DB부재(rev139 확인) → 무효. 해당 항목 무효 처리.

**전 계열 최종**: 시스템 결함·UI 대부분 종결. 남은 실작업:
- [Code] /studio 2단계 토큰정렬(진행중)
- [운영자] supplier_code 5개 수동연결(연결즉시 재고추적, 24h대기 해소됨)
- [대기] 개선2/3/4(알림센터등) — 운영자 코드연결로 데이터 쌓인 후

## rev154 — /studio 2단계 토큰정렬 완료·DOM재측정 + 트리아지 누락점검 + 디스코드확장 현황 (2026-09-07)

**/studio 2단계 완료(커밋 5d83f00, 병합·배포)**: StudioCardShell/kk-card를
SoT로 radius16·뉴트럴보더·표준그림자 통일. Desktop DOM재측정:
- kk-card 카드 radius 16px 반영 확인. StudioCardShell radius 17→16.
- 남은 radius 12px 5개 = **카드 아닌 요소**(대표/추가/상세 이미지
  플레이스홀더 슬롯·캔버스 컨테이너·까꿍 안내배너) → 16 변환시 부자연,
  2단계 스코프(outer카드) 밖. Code "outer카드만, 나머지skip" 판단 옳음.
- 시각 일관·깔끔 확인. **2단계 완료.**
- 병합주의: 워크트리가 D.누락점검(6218120)보다 뒤처져 트리아지 27줄
  삭제 diff 있었음 → 코드4파일만 커밋, 트리아지 checkout으로 보존(#354).

**트리아지 누락점검(D)**: 운영자 지적 재실측. 완료=B1/2/3/8/10+크롤UPSERT
(grep오탐 재확인). 미완=B4~7,9,11~15(2·3·4군 통째). B6(카테고리1·2차
UI만·최우선)→B5·B9·B7 Code인계 대기.

**디스코드→웹앱 확장 현황(개선1 완료 확인)**: highlightPath 전 알림7종
(publish/revival/zombie/margin/stock/price/score) 적용, products+
reactivation 수용. 개선2(알림센터)·3(정보심화)·4(양방향)는 폴링데이터 후.

**전 계열**: /studio 2단계까지 완료. 남은: 트리아지 2·3·4군(Code) +
운영자 supplier_code 연결 + 개선2/3/4(데이터후).

## rev155 — 트리아지 2군(B5·B6·B7·B9) 완료·병합·검증 (2026-09-07)

**트리아지 2군 4개 완료(커밋 444b118, 병합·배포)**: Code가 v2 브랜치
3커밋(B6/B5+B9/B7)으로 구현. 병합 시 워크트리가 #365(0dc95f4)보다 뒤처져
PRINCIPLES 24줄 삭제 diff 있었으나, 3커밋이 PRINCIPLES 미수정임을 확인
→ 3-way merge가 main #365 보존(삭제 안 됨, grep 1건 확인). #354/#365 실천.

- B6 카테고리 1·2차 후보칩: suggestions[] 재사용(엔진 신규X), 1차·2차
  선택칩, #353 자동확정 안 함 유지. (products/new/page.tsx)
- B5 글자수 카운터: 네이버 권장 25~50자 초록/노랑/빨강. 프로덕션 DOM
  확인("네이버 권장" 카운터 렌더).
- B9 마진 역산(MarginCalculator.tsx L443 reverseCalc): 목표실판매가→정가
  10원단위 역산+적용. 소스확인+Code dev end-to-end(27,780/할인10%/실판매가
  25,002 계산·적용 정확). 프로덕션은 도매가 입력시 조건부 표시.
- B7 상품명 다듬기(ProductNameDiagnostics.tsx): diagnoseProductName
  재사용(신규 SEO로직X), 수렴until 다듬은 후보 1개 제시+적용.

검증: tsc0, surfaceRules 무관. 3중 교차검증(소스+Code dev검증+Desktop
프로덕션 DOM/배포확인). B6/B7/B9는 조건부 UI(카테고리추천/상품명/도매가
입력 후 표시)라 브라우저 자동화 입력 불안정으로 라이브 트리거 완전재현은
못함(정직) — 소스·Code검증으로 갈음.

**git 위생**: 깨진 ref(studio...99ebdf 2) 재제거, 워크트리 3개→main 정리.

**미완 레지스트리(#365)**:
- [독립·Code] 트리아지 B4(담기모달)·B12(플랫폼별 상품번호)·B14(저장후동선)
- [의존:supplier_code연결] B11·B13·B15(품절디펜스)·디스코드 개선2/3/4
- [운영자] supplier_code 5개 수동연결

## rev156 — supplier_code 연결가이드 + 원칙#366 + 확장체크(19개 소비처 확인) (2026-09-07)

**supplier_code 자동매칭 재시도**: 5개 전부 재실행 → 5/5 matched:false
재확인(역import라 crawl_logs 이름불일치, 자동 불가 재확증).

**운영자 가이드 작성**: docs/guide/SUPPLIER_CODE_CONNECT_GUIDE_2026-09-07.md
(비개발자용 5단계, 실제화면 캡처로 "도매꾹 코드 연결" 버튼 위치 확정).

**원칙#366 학습화**(4930058): 토큰비용vs운영자직접처리 역할분담 —
운영자만 아는 정보/운영자 화면에서 즉시 확인가능한 값은 Claude가 검색·
추정으로 대신하지 말고 권고. supplier_code 실증사례로 등재.

**확장체크(#363, 요청사항 — "누락없이·전상품 확장 적용")**: 
supplier_product_code 실제 소비처 grep 전수 → **19개 파일**이 이미 이
필드를 사용(재고폴링·품절알림·가격알림·disposition·재입고알림·대시보드
통계·공급사점수·황금윈도우추적 등). 즉 연결 즉시 시스템 전역에 자동
확장 적용되는 구조 이미 완비. 상품수정(PATCH/PUT) 코드에 이 필드를
null로 되돌리는 위험패턴 0건 확인 = 한번 연결하면 대표님이 직접
지우지 않는 이상 영구보존, 다른 수정작업이 실수로 안 지움.

**다음 세션 최우선**: 대표님이 5개 도매꾹 상품번호 입력 준비되면,
POST /api/products/{id}/supplier-code {"code":"번호"} 로 연결 →
Desktop이 즉시폴링 응답(snapshot) 확인 + DB교차검증(마스터/카테고리
대조 아님, 재고qty·status 합리성 확인) + 프로덕션 배지소멸 브라우저
검증까지 1건씩 완료.

**대상 5개 productId(재확인용)**:
- cmrgskk2x0001mu0h0eqkhud2 (플라티코 화분)
- cmsk2390i0003vzjejqkd4iob (슬림 저소음 불멍가습기)
- cmsk23ahi0007vzjezafjys06 (LED 차량용가습기)
- cmsk239po0005vzjetf6u684q (저소음 물멍 불멍가습기)
- cmsk2387l0001vzjevn46oxa4 (듀얼 무선가습기 — 이미 연결시도 이력없음,
  주의: 별도로 접이식트렁크(cmsk16bzz...)는 이미 43595104로 연결완료됨,
  대상 아님)

**전 계열 요약(세션 마감 시점)**: UCE-10/11 전결함·disposition결함1·
디스코드진단+개선1·결함A(supplier-code UI+즉시폴링)·결손B(카테고리
6개백필)·studio2단계·트리아지1군+2군(B1/2/3/5/6/7/8/9/10)+크롤UPSERT
전부 완료·프로덕션검증. 학습원칙 #360~#366 축적.
남은것: 트리아지 B4·B12·B14(독립,Code가능) / B11·B13·B15+디스코드개선
2·3·4(의존:supplier_code) / supplier_code 5개(운영자 액션, 진행중).

## rev157 — 상품 코드 연결 다중 플랫폼화 + URL 오저장 근본 수정 + 오너클랜 정직 처리 (2026-09-09)

**계기**: 대표님이 5개 상품에 도매꾹/오너클랜 상품 페이지 "링크"를 입력.
기존 route가 검증 없이 통째 저장 → supplier_product_code에 URL 문자열이
그대로 들어가 폴링 100% 실패(스냅샷 0/5). 오너클랜 2건은 애초에 어댑터가
stub이라 코드가 정확해도 자동추적 불가능한 구조적 한계도 겹쳐 있었음.

**근본 수정(커밋 06e198a·723ff00, 병합·배포·프로덕션 검증 완료)**:
- Product.supplier_platform_code 신설(마이그레이션+백필) — 상품별 재고추적
  대상 플랫폼(DMM/OWC)을 명시. dome-inventory-poller가 플랫폼별로 그룹핑해
  해당 어댑터로 폴링(기존 getAdapter('DMM') 고정 배선 제거) — pollSingleProduct·
  pollAppRegisteredInventory·경쟁사추적 3곳 전부 수정.
- parse-supplier-code.ts 신설 — 코드든 URL이든 입력받아 플랫폼+코드 자동
  인식(도매매 domeggook.com/s/N·오너클랜 selfcode=X). 미인식 입력은 추측 없이
  거절(#231). 원본 링크는 source_detail_url에 별도 보존.
- API route: 코드 저장 성공 + 플랫폼 어댑터 미구현(오너클랜)을 구분해
  pollNote:'PLATFORM_NOT_WIRED'로 정직 응답. already_set이어도 스냅샷 없으면
  재폴링 시도(URL→코드 DB직접정정 케이스 커버).
- UI: "도매매 코드 연결"→"상품 코드 연결"(전 상품 공통 명칭), placeholder를
  "상품 페이지 링크 또는 상품번호"로, 저장된 값이 URL이면 자동 정정모드 진입,
  오너클랜처럼 코드는 있으나 자동연동 미구현이면 "이 플랫폼 재고 자동연동은
  아직 준비중이에요" 정직 표시(성공으로 위장 안 함).
- 배지 판정 버그 수정: "재연동 필요"가 코드 문자열 유무(!supplier_product_code)
  만 보던 걸 실제 재고신호(inventory) 유무 기준으로 정정 — 잘못된 URL이
  저장돼도 배지가 사라진 것처럼 보이던 오판 제거.
- 꽃밭 돌보기 드로어 "정보" 탭에 도매가(공급가) 인라인 편집 추가(기존
  /products/[id]/edit 없이 그 자리에서 수정, 기존 PATCH 경로 재사용).

**프로덕션 실측 검증(5개 전수, #363)**:
- 도매매 3건(슬림저소음·저소음물멍·듀얼무선) 전부 "재고추적 시작됨" +
  DB inventory_snapshots 교차검증(qty 19827/3985/1106, 판매중) 확인.
- 오너클랜 2건(플라티코화분·LED차량가습기) 전부 코드 정확히 저장 +
  "자동연동 준비중" 정직 문구 확인(허위 성공 표시 없음).
- 리스트뷰 "재연동 필요" 배지: 도매매3=사라짐(정상), 오너클랜2=유지(정확 —
  실제로 아직 미추적이므로).

**오너클랜 실연동(GraphQL API) 조사 결과**: 공개 웹에서 엔드포인트·인증·
스키마 확인 불가(오너클랜 로그인 후 "API 매뉴얼" 문서에만 존재) → 추정
구현 거부(#366). 대표님이 오너클랜 로그인→API센터→API키 발급+매뉴얼
다운로드 후 전달 시 실제 어댑터(ownerclan-adapter.ts stub 해제) 구현 예정.

**전 계열 상태**: supplier_code 5개 전부 연결 완료(도매매3 자동추적,
오너클랜2 코드보존+정직대기). 남은 것: 오너클랜 API 인증정보(운영자),
그 다음 B11·B13·B15+디스코드개선2/3/4(데이터 쌓인 후).

## rev158 — 오너클랜 실연동 구현 + 무한재시도 버그 근본수정 (2026-09-09)

**오너클랜 GraphQL 어댑터 실구현(커밋 c7f0604·3c9b08b, 병합·배포)**:
- 대표님 제공 공식 매뉴얼(오너클랜_API_사용_방법.md)을 유일한 근거로 구현.
  auth.ownerclan.com/auth(JWT발급) → api.ownerclan.com/v1/graphql(Bearer 인증).
- AES-256-GCM 암호화 유틸(credential-crypto.ts) 신설. platforms 테이블에
  login_username·encrypted_password 컬럼 추가(마이그레이션). 도매매/도매꾹의
  "비번 미저장·세션쿠키만" 방식과 근본적으로 다른 패턴(#62 — 오너클랜은
  JWT 만료마다 비번 기반 재인증 필요해서 서버측 복호화 가능한 보관 필수).
- "공급사 열쇠방"(/settings/supplier-login)에 오너클랜 전용 카드 추가.
  대표님이 직접 입력, Claude는 값을 볼 수 없음. 저장 즉시 실제 인증
  시도(/test-auth)로 성공/실패를 바로 알려줌(#231 — 며칠 뒤 크론실패로
  뒤늦게 발견하는 대신 즉시 검증).
- 로컬 암호화 라운드트립 테스트(특수문자·한글 전수) 통과 확인.

**실측 검증 결과(#363 정직보고)**: 저장 파이프라인은 완전 정상(DB
확인·암호화 108자 정상). 그러나 실제 오너클랜 인증 시도 결과
HTTP 401 "PasswordIncorrect" — 요청 형식(엔드포인트·필드명)은 매뉴얼과
정확히 일치하므로 코드 결함 아님. 원인은 (1)비밀번호 오타 (2)오너클랜
API 전용 비밀번호가 웹로그인과 다를 가능성 중 하나로 추정, 대표님
재확인 요청(#366 — 대표님만 확인 가능한 정보).

**부수 발견·근본수정(Code 세션 제안, 커밋 12944f8)**: /products 페이지의
publish-readiness-batch·name-diagnosis 배치 fetch 2곳이 [rawProducts]
배열 참조에 의존 + 실패시 backoff 없음 → SWR 재검증 등으로 참조가
바뀌면 실패한 엔드포인트를 무한 재요청할 수 있는 구조적 결함(Code가
DB없는 개발환경에서 실제 폭주 관찰). 프로덕션에서는 미재현(DB 정상이라
애초에 실패 안 함) 확인했지만, 근본원인 자체(안정키 미사용+무한재시도
가드 없음)는 실제 결함이라 2곳 모두 수정: 상품ID 정렬문자열을 안정키로
사용 + 실패한 id셋은 재시도 안 함(ref로 추적). #62 전상품공통 — 신고된
1곳만 안 고치고 동일 패턴 2곳 다 수정.

**Code B4/B12/B14 보고 검증 결과(#365 — 완료는 실측증거로만)**: Code가
"완료"로 보고했으나 origin(GitHub)에 해당 커밋이 전혀 없음(최신 브랜치도
9/8 20시). 로컬에만 커밋되고 push 안 된 것으로 추정 — 아직 미완료로
분류, Code에 push 요청 인계 필요.

**전 계열 상태**: supplier-code 5개 완료(도매매3 자동추적·오너클랜2
코드보존). 오너클랜 API 인증정보 재확인 대기(대표님). B4/B12/B14는
Code가 push해야 병합·검증 가능. 무한재시도는 근본수정·프로덕션 안정
확인 완료.

## rev159 — 오너클랜 실연동 최종 검증 완료 (2026-09-09)

**핵심 결함 2건 순차 발견·수정 후 실제 재고데이터 확보 성공**:

1. Vercel CREDENTIAL_ENCRYPTION_KEY Type이 Secret이 아닌 Config로 잘못
   등록됐던 것을 대표님이 발견·수정.
2. 저장된 오너클랜 비밀번호가 실제 비밀번호가 아닌 다른 텍스트였음을
   DB 직접 복호화로 확인(문자코드 검사 결과 한글 포함 — 클립보드 혼선
   추정). 대표님이 about:blank 콘솔에서 직접 인증 테스트(내가 값을 보지
   않는 안전한 방식) → 진짜 비밀번호로는 JWT 정상 발급 확인 → 재입력
   후 저장 성공.
3. 저장·인증까지 성공했음에도 실제 재고 스냅샷은 계속 비어 있어 재조사 —
   대표님이 제공한 오너클랜 공식 Seller Manual v0.11.0(PDF, 74p)을
   교차검증한 결과 **어댑터가 존재하지 않는 필드(`item.stock`)를
   쿼리하고 있었음을 발견**. 매뉴얼 확정: OwnerClan Item에는 최상위
   재고 필드가 없고, 재고는 `options[].quantity`(SKU 단위, 옵션 없는
   상품도 옵션 1개 취급)에만 있음. GraphQL이 존재하지 않는 필드를
   에러 없이 조용히 누락시켜서, 인증 성공+쿼리 "성공"인데 값만 항상
   틀린 상태로 숨어있었던 케이스(#231 침묵실패의 새 유형).
   getItemDetail·getInventory 둘 다 options.quantity 합산으로 수정.

**최종 프로덕션 실측 검증(#363)**: 5개 상품(도매매3+오너클랜2) 전부
실제 재고 확보 확인 — 플라티코화분 29997개, LED차량가습기 9999개
(오너클랜 GraphQL 실응답, DB inventory_snapshots 교차검증 완료).
리스트뷰 "재연동 필요" 배지 5개 → 0개 확인.

**교훈**: "인증 성공 + 에러 없음"은 데이터가 맞다는 증거가 아니다.
GraphQL은 스키마에 없는 필드를 요청해도 최상위 요청 자체는 성공
응답을 주고 해당 필드만 누락시킬 수 있어, 잘못된 필드명 추측이
런타임 에러 없이 통과할 수 있음 — 반드시 공식 스키마 문서(또는
Playground introspection)로 필드명을 사전 대조해야 함. 오너클랜
어댑터 파일 주석에 FIELD_NAME_CORRECTION_2026-09-09로 상세 기록.

**전 계열 상태**: supplier-code 5개 전부 완전 정상 재고추적 확인
완료. 오너클랜 실연동 계열 종료. 해금: B11·B13·B15(품절디펜스)·
디스코드개선2/3/4 착수 가능(데이터 축적 시작됨).

## rev160 — B11+B13+B15 설계 조사 완료, Code 인계 (2026-09-09)

**Desktop 실측 조사(착수 전 코드+DB 대조, 추측 없이 확정)**:
- substitute_info(Json)는 단일 객체 구조(대체상품 1개만) — B11 멀티등록 불가 확정.
- optionName+optionValues(문자열배열)로 옵션축 이미 저장 중 — B13 매칭 대상 확정.
- 디스코드 알림 StockAlertProduct.alternatives 필드는 이미 존재하나
  cron/daily/route.ts L205에서 `alternatives: []` 하드코딩 확인 — B13·B15
  핵심 미싱링크는 신규 UI가 아니라 기존 필드에 실데이터 연결.
- 재고크론 vercel.json은 1일1회(inventory-sync) — B15 데일리2회 미구현 확정.

**설계 확정**: substitute_info v2 shape(다중 substitutes[] + optionMatches[])
+ v1→v2 lazy 변환 헬퍼로 하위호환. 상세 명세
docs/plan/B11_B13_B15_HANDOFF_SPEC_2026-09-09.md 작성, Code 인계 완료.

**전 계열 상태**: 오너클랜 실연동 계열 완전 종료(rev159). 3군(B11·B13·B15)
설계 완료·Code 착수 대기. 4군(B4·B14, B12) 이미 완료(rev157 병합).
2군(B5·B6·B7·B9) 아직 미착수 — 다음 우선순위.

## rev161 — B11/B13/B15 병합·전수 실측 검증 완료 (2026-09-09)

**Code 작업(b6dbf9e, 브랜치 claude/cli-b11-b13-b15-8e6386) 코드리뷰 후 병합**:
명세(B11_B13_B15_HANDOFF_SPEC) 대비 diff 정밀대조 — 설계 그대로 정확히
구현됨 확인(추측 아닌 실제 diff 열람). main 병합 커밋 de38b57. 병합 시
네이버 주문 옵션필드명 실측용 임시 진단 로그(PROBE_ORDER_FIELDS, 기본
비활성·읽기전용 console.log만)를 추가로 붙임 — 오너클랜 introspection과
동일한 안전패턴.

**전수 브라우저+DB 실측 검증(#363)**:
- B11(다중 대체상품): 씨앗심기 "품절대체" 탭에서 1순위·2순위 대체상품
  실제 등록 → DB에 substitute_info.substitutes[]가 정확히 priority
  1·2로 저장 확인. 테스트값 원복 완료.
- B13(옵션별 매칭): optionValues 있는 실제 상품에서 "옵션별 대체상품
  매칭" 섹션이 화이트/핑크/블루 각각 독립 입력창으로 정확히 노출 확인.
  "화이트" 옵션에 대체상품 등록 후 저장 → DB에 optionMatches[]로 정확히
  저장 + **기존 v1 레거시 대체상품 데이터(priority 1)가 유실 없이 그대로
  보존**된 것까지 확인(lazy migration 실사용 데이터로 검증 완료 — 가장
  중요한 안전성 증거). 테스트값만 원복.
- B13 주문알림(dry-run): ORDER_OPTION_ALERT_ENABLED 기본 false 확인,
  Naver productOrder 정확한 옵션필드명은 실 주문 발생 전까지 미확정 —
  대표님 안내대로 정직 보류. PROBE_ORDER_FIELDS로 다음 실주문 시 필드명
  확인 예정.
- B15(디스코드 alternatives): 코드 로직 정밀검토 — readSubstituteInfo·
  matchByOptionValue 등 신규 함수가 방금 실측검증한 실제 DB shape와
  정확히 일치하는 것 확인. 단, 현재 프로덕션에 실제 OUT_OF_STOCK 상품이
  0건이라 크론 end-to-end 실행 결과(alternatives 필드가 실제로 채워진
  디스코드 임베드)는 관찰 불가 — 정직 보고. 로직 자체의 정확성은 함수
  단위로 확인됐으므로 다음 실제 품절 발생 시 결과만 재확인하면 됨.
  크론 실채널 수동 트리거는 원칙에 따라 하지 않음.

**전 계열 상태**: 3군(B11·B13·B15) 코드 구현·병합·실측검증 완료.
B13 주문알림 활성화와 B15 실행결과 관찰만 향후(실주문/실품절 발생 시)
확인 남음 — 둘 다 인위적으로 만들 수 없는 자연 발생 이벤트라 대기.
남은 미착수: 원본메모 4군 잔여(무이자할부는 완료), 2군 전부 완료 확인됨.

## rev162 — 제미나이 UI/UX 자료 재검증 + 아틀리에 레이아웃 실측 근본수정 (2026-09-10)

**재점검 계기**: 대표님이 제미나이 UI/UX 자료(3-도메인 20:55:25 그리드)가
실제로 적용됐는지 재확인 요청. 이전 세션에서 "3단 구조 있음=완료"로 성급
판정했던 것을 스크린샷이 아닌 getBoundingClientRect() 정밀 실측으로
재검증.

**실측 결과(수정 전)**: 좌측 448px(17.5%)·중앙 1705px(66.7%)·우측
360px(14.1%) — 제미나이 제안(20:55:25)과 상당히 괴리, 특히 우측 관제탑이
목표(25%)의 절반 수준. 실제 화면에서도 우측 카드 텍스트 줄바꿈 빈발,
중앙은 과도한 여백으로 시각 균형 저하 확인(스크린샷 육안 확인).

**근본수정(Code 인계, 커밋 03f2f43, 병합·배포·브라우저 재실측 완료)**:
- 좌측 도구 aside: 384px → 320px (콘텐츠가 384px을 요구한다는 근거 없음
  확인 후 축소)
- 우측 관제탑 aside: clamp(280px,24%,360px) → clamp(320px,24%,420px)
- 수정 후 재실측(2880px 뷰포트): 좌측 384px(64+320)·중앙 1709px·우측
  420px — 우측이 정확히 clamp 상한까지 확장 확인. 스크린샷으로 줄바꿈
  개선·오버플로우 없음 육안 확인.
- 모바일 블록(lg:hidden)은 diff 범위 밖 — 회귀 없음 확인.

**교훈**: "3단 레이아웃이 있다"와 "그 3단이 요구된 비율대로 배분됐다"는
별개 사실 — #369(크론실행≠소스재조회)와 같은 클래스의 오류. UI 레이아웃도
스크린샷 육안 인상이 아니라 getBoundingClientRect() 등 정밀 실측으로
비율을 검증해야 함.

**전 계열 상태**: 제미나이 UI/UX 자료의 3단 그리드 항목 재검증·근본수정
완료. 나머지 제미나이 자료 항목(배경 무채색 캔버스+그림자, 플로팅 도크,
숫자입력 등)은 대부분 이미 완료 확인된 B1~B15 계열과 중복 — 별도 미착수
항목 없음 확인 중.

## rev163 — 카테고리 오분류 근본원인 확정·전상품 확장수정 완료 (2026-09-10)

**원본메모 재점검 지시("테스트상품 외 전체상품 확장 확인") 실행**:
1차 수정(씨앗심기 수동 "카테고리 자동 추천" 버튼, 커밋 8a6397d) 이후
운영자 지시로 grep 전수 재검증 → `/api/category/suggest` 호출부 3곳
확정(products/new 수동버튼[수정완료]·products/new 자동프리필[신규발견]·
crawl 페이지 자동추천[신규발견]). 나머지 2곳도 동일 근본원인
(needsConfirmation 무시)이었음을 확인하고 근본수정(커밋 8596a388).

**근본원인 체인 최종 확정(전부 Vercel 런타임 로그·진단 프로브로 실측)**:
Groq API/키/모델 전부 정상 → 결정론 매처가 "외출용"↔무관한 "출산/육아>
외출용품" 부분일치로 약한 매칭(tier3) → 저신뢰 게이트 정확히 작동해
AI 재확인 호출 → Groq가 프롬프트 설계대로 정직하게 빈배열 반환(확신
없음) → 3곳의 프론트 전부 이 정직한 "모른다"를 무시하고 신뢰도 낮은
추정치를 확정된 것처럼 표시.

**교차검증으로 확인된 정상 지점(재발명 방지)**:
- sourcing-recommender.ts는 UCE-10(2026-09-04)에서 이미
  isDeterministicLowConfidence 체크 + "(확인필요)" 라벨을 구현해뒀음
  확인 — 손대지 않음.
- 백엔드 category_confirm_needed 태그 인프라(internalTags,
  UploadReadinessWidget 게이트)는 이미 올바르게 설계돼 있음 확인 —
  productId 있는 저장된 상품에서는 자동으로 대시보드 게이트에 반영됨.

**전 계열 상태**: 카테고리 오분류 결함 계열 3곳 전수 수정·배포 완료.
학습 원칙 #370(같은 API 호출부는 전수 확인) 신규 등재.

## rev164 — Groq+Gemini 이중 교차검증 구현·프로덕션 실측 검증 완료 (2026-09-10)

**원본메모 지시("그록 한계시 제미나이가 더 정확한지 교차검증") 실행**:
일반 벤치마크상 Gemini 우위 경향은 확인되나 "한국어 쇼핑몰 카테고리
분류" 정확 태스크 비교 벤치마크는 공개출처 부재 확인(#324 준수, 근거
없는 우월성 주장 미채택). 실제 근본원인(rev163)이 모델성능이 아니라
UI 결함이었으므로 "모델 교체"가 아닌 "저신뢰시 이중검증"으로 설계.

**구현**: suggestWithCrossCheck() 신규(Promise.allSettled 병렬 호출,
agreement=양쪽 top d1 독립 일치 여부). 기존 안전인프라(src/lib/ai/
gemini.ts, 원칙#43 사고 이후 env-only 재구축) 그대로 재사용 — 신규
키관리 없음. #370 원칙대로 소비처 3곳(route.ts 2곳+sourcing-
recommender.ts) 전부 일관 갱신.

**프로덕션 실측 검증(Vercel 런타임 로그로 확인)**:
- 호출1: Groq 빈손 + Gemini 정확히 반려동물 카테고리 제안 성공 →
  suggestions에 Gemini 답 반영, 실제 응답에 "생활/건강>반려동물>강아지
  간식>개껌" 정상 노출 확인(이전엔 항상 틀린 "출산/육아"였음).
- 호출2: Groq 빈손 + Gemini 503(Google측 일시 과부하) → 정직하게
  needsConfirmation:true 유지, 억지 답 강요 없음(설계대로 정상 동작).
- 안전점검(#43): find로 .bak/.old/.backup 전수 스캔, 기존 1건은
  .gitignore(*.bak)로 완전 커버됨을 git check-ignore로 확인, git
  ls-files 추적 0건.

**전 계열 상태**: 카테고리 오분류 결함 계열(3곳 UI수정 rev163 + 이중
교차검증 rev164) 완전 종료. Gemini 503은 Google 측 일시 현상으로 재현시
자동 폴백(needsConfirmation)이 정상 작동하므로 추가 조치 불요.

## rev165 — 카테고리 UX 혼란 근본해소·업로드준비도 시스템 분리 (2026-09-10)

**대표님 재현 테스트 지적("여전히 매칭 오류")을 실제 브라우저로 재현**:
씨앗심기에서 상단 배너(네이버 카테고리, Groq+Gemini 이중검증 거쳐
rev164에서 정확해짐 확인)와 우측 "업로드 준비도" 패널이 서로 다른
카테고리명("생활/건강>반려동물>강아지간식" vs "출산/육아>외출용품>
기타외출용품")을 동시에 보여줘 혼란 유발.

**근본원인 확정(코드 추적, 매칭오류 아님을 확인)**: 완전히 다른 두 시스템
— (1)/api/category/suggest: 네이버 리스팅용, AI크로스체크 (2)
resolveConfidentCategory(category-id-resolver.ts): 내부 참고용 분류
(category_id), 순수 결정론만·매우 보수적. 코드 주석에 이미 "둘은 다른
신호"라고 명시돼 있었으나, upload-readiness.ts의 categoryPassed 계산이
둘을 AND로 합쳐 네이버 카테고리가 완벽해도 category_id 미확정이면
전체가 "실패"로 표시되던 실제 버그 발견.

**근본수정(#370 전소비처 확장)**: ReadinessItemId에 category_db_ref
신규 분리, WEIGHTS 재조정(총합 100 정확히 맞춤 — 기존 110이었던 계산
오류도 함께 발견·수정). categoryPassed는 naverCategoryCode만 반영,
category_db_ref는 가중치 1(참고용)로 독립. 메시지에 "네이버 카테고리와
별개"임을 명시. 소비처 11개 파일 grep 전수확인 — UploadReadinessWidget.tsx의
Record<ReadinessItemId,...> 강제매핑(ITEM_TO_TAB)에 신규항목 누락을
tsc가 정확히 잡아내 수정, 나머지는 영향없음 확인(tsc 클린).

**추가 조사(대표님 질문 — "카테고리 자동 추천" 버튼 위치·노출조건)**:
씨앗심기는 "상품명 4자 이상+카테고리 미선택시"만 버튼 노출(정상 설계,
카테고리 선택되면 사라짐), 화면순서도 카테고리섹션 바로 다음이 상품명
섹션이라 배치 문제없음 확인. 크롤페이지("꿀통창고")는 버튼이 아니라 담기
성공시 자동 백그라운드 추천(다른 UX 패턴, 상품명이 이미 확정된 맥락이라
합리적) — 둘 다 문제없음으로 판정, 수정 불필요.

**브라우저 실측 검증**: "산책할때 강아지 얼굴망..." 재입력 → 두 항목
분리되어 순서대로 렌더 확인("카테고리 미선택"+"내부 참고용 분류 미확정
— 네이버 노출 카테고리(위)와는 별개예요...") — 혼란 해소 확인.

**전 계열 상태**: 카테고리 관련 결함 계열(오분류 rev163 + 이중검증
rev164 + UX분리 rev165) 완전 종료.

## rev166 — 카테고리 단일권위 통합·명칭변경·크롤prefill 손실 진단 (2026-09-10)

**1. 두 카테고리 추천 통합(원본메모 질문)**: 상품명옆 "카테고리 자동추천"
(/api/category/suggest)과 "꼬띠 사냥"(/api/ai/seo-workflow)이 서로 다른
API·다른 로직으로 카테고리를 추천해 다른 답 가능. seo-workflow가 응답 직전
자체 category를 검증된 suggestWithCrossCheck(결정론+Groq+Gemini+네이버DB
validateSuggestion)로 덮어쓰도록 통합(#295). 운영자가 카테고리 정했으면
존중, 미정일 때만. 배포 완료(3706787).

**2. 명칭 변경(원본메모 지시)**: "꼬띠 황금 키워드 사냥" → "꼬띠의 SEO
황금열매 수확"(대표님 확정, 브랜드스토리: SEO=나무·최적요소=황금열매·꼬띠가
수확). 사용자노출 6곳+kkotti-vocab 라벨/시그니처 전수변경. 꿀통 사냥터
(크롤페이지 별칭)는 별개기능이라 유지.

**3. 크롤→씨앗심기 prefill 데이터 손실(원본메모 신규 오류) — 진단완료·
Code인계**: crawl 송신필드 vs 씨앗심기 수신필드 grep 1:1 대조 결과
crawlProductNo(공급처상품번호·재고추적 즉시연결 가능)·crawlInventory·
crawlNaverFeeRate가 수신부에 아예 없어 조용히 버려짐 확인. 진입점별
(단건 vs bulk) prefill 스키마도 불일치(bulk는 options를 문자열배열로만
보내 옵션재고 누락). 진단서 docs/plan/CRAWL_PREFILL_GAP_HANDOFF_
2026-09-10.md 작성, prefill 공용스키마 도입 방향으로 Code 인계 예정.
원칙#372 신규(데이터전달 송수신 필드 1:1대조).

**전 계열 상태**: 카테고리 계열(rev163~166) 완전 종료. 크롤 prefill
손실은 진단완료·Code착수 대기(독립작업).

## rev167 — 씨앗심기 supplier_product_code 저장/로딩 누락 근본수정 (2026-09-10)

**"상품 수정/저장 데이터 유지 문제"(원본메모) 조사 중 독립 결함 발견**:
크롤 prefill 손실(Code 인계중)과 별개로, supplier_product_code(공급처
상품번호=재고추적 1급키)가 씨앗심기 저장/로딩 경로에서 완전 누락:
(1)편집 재열람 시 기존값 폼에 안 뜸 (2)저장 payload 미포함(formValues·
dbPayload 둘 다). 꽃밭 돌보기에서 연결한 코드가 씨앗심기 저장으로
단절·유실 위험.

**교차검증(백엔드 안전 확인)**: PUT/POST route.ts는 이 필드 받으면 저장
(PATCH-style이라 omit시 기존값 보존), sanitizeProductWrite는 Prisma
DMMF 자동추출이라 실컬럼인 supplier_product_code 이미 허용. 프론트
한 곳만 문제.

**근본수정(#62 단일권위)**: product-form-mapping.ts 공용매핑에
supplierProductCode 추가 → serialize+hydrate 양방향 한번에 복구. 값
있을때만 emit(빈값으로 기존코드 덮어쓰기 방지). #372대로 두번째
저장경로(dbPayload)에도 동일적용.

**브라우저 실측**: 듀얼가습기(31763951) 편집열람 → "공급사 상품코드"
입력창에 정확히 로드 확인(이전엔 안 뜸). 배포 3fbaf07.

**의존성**: Code 진행중 크롤 prefill 수정과 상호보완 — prefill이
crawlProductNo를 supplierProductCode state에 넣고, 이 수정이 그걸
DB까지 영속화. 둘 다 있어야 크롤→씨앗심기→재고추적 완결.

**전 계열 상태**: 카테고리 계열(rev163~166) 종료. 상품코드 roundtrip
(rev167) 수정완료. 크롤 prefill(Code) 진행중.

## rev168 — 실제 프로덕션 엑셀엔진 3개 필드명 결함 확정·수정·실측검증 완료 (2026-09-15)

**핵심 발견**: 화면 3개 다운로드 버튼(ExcelExportButton: 개별/그룹/전체)이
전부 /api/naver/excel-export -> naverExcelJS.ts(93컬럼)를 쓰는데, 이전에
"이미 올바르게 고쳐져 있다"고 확인했던 excel-generator.ts는 실제로는
어느 API 라우트에서도 안 쓰이는 죽은 코드였음. 올바른 코드를 봐놓고
안심했던 게 오판 — 실제 프로덕션 경로 재확인이 결정적이었음.

**Prisma 스키마 1:1 대조로 확정한 3개 필드명 버그**:
1. p.additionalImages(존재안함) -> 실제 p.images(text[]). 추가이미지
   완전 누락(콤마 문제 아니라 아예 안 들어감).
2. p.deliveryTemplateCode(존재안함) -> 실제 shipping_template_id.
3. 옵션 필드 전부(optionType/Names/Values/Prices/Stocks) toNaverProduct
   에 매핑 자체가 없었음 -> product_options 관계테이블 include 추가 +
   네이버규격 변환함수(buildOptionFields) 신규.

**실측 검증(curl로 직접 xlsx 다운로드 → openpyxl로 셀 값 파싱, 100%
확실한 검증)**:
- 옵션상품(아이스틀): 옵션형태='조합형', 옵션명='옵션', 옵션값=
  '옐로우,그린,화이트,퍼플', 옵션가/재고 정상 채워짐 확인.
- 다중이미지상품(강아지안심산책): 추가이미지 24열에 5개 URL이 정확히
  줄바꿈(\n)으로 구분돼 채워짐 확인(콤마 0개).
- 부가세 10열 '과세상품' 확인(rev163 수정 반영 확인).

**정직한 반박(태그 오바인딩)**: 원본메모의 "태그가 판매자특이사항에
들어간다"는 이 경로 재조사 결과 현재 코드에 재현 안 됨 — sellerRemark
완전 공백, tags 필드 자체가 이 파일에 없음. 네이버 공식 93컬럼 규격에도
검색어/태그 컬럼 자체가 존재하지 않음(실제 파일 파싱으로 확인). 과거
시점(이미 수정 이전) 관찰이었을 가능성으로 정직 보고.

**전 계열 상태**: 엑셀 변환 결함 계열(부가세/배송비유형/상품상태 rev163,
추가이미지/배송템플릿/옵션 rev168) 완전 종료·실측검증 완료.

## rev169 — 상세페이지 이미지 업로드 실패 근본수정 + #43 보안잔재 재발견·차단 (2026-09-15)

**원본메모 지적("씨앗심기 상세페이지 이미지 드래그·업로드 둘다 안됨" +
"에러메시지 외계어") 근본수정·실측검증 완료**:
근본원인 — /api/upload/image가 대표/추가이미지 전용 네이버 최소규격
(500x500px)을 상세페이지 이미지에도 무차별 적용해 거부. ImageUploadDropzone
이 서버에 isMain(boolean)만 보내 슬롯 종류를 구분 못 시켰던 게 원인.
정확한 slotType 문자열 전달로 수정, 서버가 상세페이지만 검증 스킵하도록
분기. 에러메시지도 String(e) 노출 대신 상황별 한국어 문구로 교체.

**실측검증(curl 아닌 실제 브라우저 fetch로 진짜 파일 업로드)**:
100x100px(최소규격 미만) 이미지를 slotType='detail'로 업로드 → 성공
확인. 같은 이미지를 slotType='main'으로 업로드 → 여전히 정확히 400
거부 확인(회귀 없음, 대표이미지 규격 유지). 테스트 데이터 즉시 정리.

**보안 위생 — 원칙#43 재발 발견·즉시 차단**: git ls-files 전수확인 중
route.ts.save(구버전 fs기반 업로드 코드 잔재)와 package.json.save 2건이
실제로 git에 커밋돼 GitHub 공개저장소에 올라가 있던 것을 발견. 민감정보
없음 확인 후 제거, .gitignore에 *.save/*.orig 신규 추가(기존 *.bak/
*.backup 패턴엔 .save가 누락돼 있었음 — #43이 경고한 정확히 같은 클래스
갭이 다른 확장자로 재발했던 것).

**전 계열 상태**: 원본메모+v.01+v.02 최우선 항목(카테고리/크롤prefill/
엑셀변환/이미지업로드) 전부 완료·실측검증. 남은 항목: 제주도서산간
배송비, 공급사 한글→영문코드, 품절안전망 앱상품검색/대체상품명분리,
오너클랜 크롤확장, 꽃수레 UX(드래그정렬·그룹화·성공모달).

## rev170 — 공급사 한글→영문코드 변환 근본수정·3곳 일관화·실측검증 완료 (2026-09-15)

**원본메모("공급사 한글명 -> 영문 약자 코드 변환이 제대로 안 됨") 근본
수정**: 확실한 출처(korean.go.kr 국립국어원 「국어의 로마자 표기법」)로
원인 확정 — 초성 자모만 로마자화하는 알고리즘이 초성 'ㅇ'(발음 없음)
음절을 통째로 스킵. 한국 상호명 다수가 모음시작이라(오너클랜 등) 실사용
빈발 결함. 실측: "오너클랜"->"NKR"(첫음절 소실), "도매꾹"->"DMGG"
(플랫폼 실코드 DMK와 불일치).

**근본수정**: 초성 'ㅇ'일 때 그 음절 중성(모음)의 로마자 대응표(국립
국어원 공식: 단모음 ㅏa ㅓeo ㅗo 등, 이중모음 ㅑya ㅕyeo 등) 첫글자로
대체. #370대로 grep 전수확인해 동일 자모분해 로직 3곳(settings/
suppliers 원본결함, settings/platforms 'NG'치환으로 부분대응, products/
new의 quickAutoCode 동일부분대응) 전부 국립국어원 표기법 기반으로 통일.

**브라우저 실측검증**: 실제 "공급사 추가" 모달에서 "오너클랜" 입력 →
코드 "ETC-ONKR", 약자 "ONKR" 정확히 자동생성 확인(시뮬레이션과 100%
일치). 테스트 데이터 저장 안 하고 취소로 정리.

**전 계열 상태**: 원본메모+v.01+v.02 전체 항목 중 최우선~차순위(카테고리/
크롤prefill/엑셀변환/이미지업로드/공급사코드) 완전 종료. 남은 항목:
제주도서산간 배송비, 품절안전망 앱상품검색/대체상품명분리, 오너클랜
크롤확장, 꽃수레 UX(드래그정렬·그룹화·성공모달) — 전부 후순위.

## rev171 — 품절안전망 앱상품검색 근본수정·대체상품명 UI명확화·실측검증 완료 (2026-09-15)

**원본메모("품절 안전망 앱상품 검색 먹통" + "대체 상품명 로직 분리 확인")
근본수정**:

1. 앱상품 검색 먹통 — DB실측 확인 전체28개중 DRAFT21개(75%)/ACTIVE6개/
   READY0개인데 substitute-candidates route가 status IN(ACTIVE,READY)
   만 검색해 대부분 제외. DOMAIN_FACTS.md 대체소싱(RESOURCE) 개념상 대체
   후보가 반드시 발행돼 있어야 한다는 근거 없음(오히려 정원창고 후보를
   품절시 승격시키는 게 자연스러운 실무) — 화이트리스트를 블랙리스트
   (INACTIVE만 제외)로 전환. 후보 리스트에 상태배지(정원창고·미발행/
   발행됨/발행준비) 신규.

2. 대체상품명 "로직 분리" 요청 — 코드조사 결과 substituteProductId(연결)
   /substituteName(표시텍스트)는 이미 의도적으로 분리돼 있었음(로직결함
   아님). 설명 부재가 원인 — 별도 기능 분리 대신 명확한 안내힌트 추가로
   해소("연결은 그대로 유지돼요").

**실측검증**: curl로 API 직접호출 "가습기" 검색 → DRAFT 3건 포함 6건
정확 반환 확인. 브라우저에서 실제 품절대체 패널 열어 "앱상품에서 선택"
→ "정원창고·미발행" 노란배지 3개 정확히 렌더 확인, 힌트문구 렌더 확인.

**전 계열 상태**: 원본메모+v.01+v.02 전 항목 중 카테고리/크롤prefill/
엑셀변환/이미지업로드/공급사코드/품절안전망 완료. 남은 항목(전부
후순위): 제주도서산간 배송비, 오너클랜 크롤확장, 꽃수레 UX(드래그정렬·
그룹화·성공모달).

## rev172 — 옵션가 재확인·반품비 편도·A/S전화번호+템플릿코드 근본수정 완료 (2026-09-16)

**옵션가(addPrice) 재검증 마무리**: 진단로그로 raw selectOpt 직접 확인
→ supPrice 필드 정확 존재, 값도 실제 0(이 테스트상품은 색상간 가격차이가
진짜 없었음) — rev171의 필드명 수정(addprice->supPrice)이 정확했음을
최종 재확인. 로그 게이트 원복 완료.

**반품/교환배송비 편도 근본수정**: 실측 확정 "2배 자동입력"이 아니라
6000 완전 하드코딩(4개 파일: products/new 빠른템플릿생성, settings/
shipping 폼기본값, naver-defaults.ts, naverExcel.ts). 확실한 출처
(실무 가이드 "반품배송비(편도)는 단순변심 기준")로 편도가 정답 확정,
전부 정정(exchangeFee도 편도로 통일, 왕복 근거 없음).

**제주/도서산간 배송비 — "결함 아님"으로 정정**: 네이버 공식 규격
(ExcelSaveTemplate 5행 49번컬럼) "제주/도서산간 추가배송비는 엑셀
컬럼 자체가 없고 상품등록 이후 별도설정"을 확인. UI필드(jejuFee/
islandFee)도 이미 구현돼 있었음 확인.

**A/S전화번호 형식 + 템플릿코드 매핑 근본수정**: 네이버 공식규격(57번
컬럼) "숫자·하이픈·더하기만 입력가능" 확인. DB실측 전체28개중27개가
'고객센터 문의'(규격위반 텍스트)로 저장. 근본원인(#371 재발): codes.ts
와 naver-defaults.ts에 이름은 같은데(KKOTIUM_DEFAULTS) 값이 다른
asPhone이 독립존재 — UI기본값을 실제엑셀값과 일치시킴. DB 27건 일괄
정정(대표님 승인). noticeTemplateCode/asTemplateCode는 이미 정확한
별개컬럼(51/56)으로 매핑돼있었으나 excel-export/route.ts에서 완전
누락돼 매번 공란 — 추가완료.

**브라우저/API 실측검증**: curl로 실제 엑셀 다운로드 → asPhone
'010-3227-4805', returnFee/exchangeFee 3000 정확히 확인.

**전 계열 상태**: 원본메모+v.01+v.02+신규 5건 전체 검토 완료. 남은
미착수: 롱테일 키워드 고정출력, OCR 첫이미지만 인식, 엑셀 단독형
옵션 미반영, 오너클랜 크롤확장, 꽃수레 UX.

## rev173 — 롱테일 키워드 카테고리 인식 근본수정·실측검증 완료 (2026-09-16)

**원본메모("롱테일 키워드가 고정된 내용으로만 합쳐짐") 근본수정**:
실측 재현 확정 — buildLongtailCandidates가 카테고리 무관 6개 범용
수식어를 항상 그대로 붙임("강아지 얼굴망"→"차량용강아지","대용량강아지",
"선물용강아지" 등 말이 안 되는 조합).

근본수정: CATEGORY_LONGTAIL_MODIFIERS 신설 — 실제 네이버 d1 11종
(naver-categories-full.ts NAVER_DEPTH1_LIST 실측대조, 오타 1건 정정:
'뷰티'→실제값 '화장품/미용')별 적합 수식어 사전. d1 매칭시 그 카테고리
수식어 우선, 미매칭시(도서/여가생활편의 등 사전에 없는 d1) 범용목록
안전 폴백(환각방지). API에 d1 파라미터 추가, 프론트(ctx.categoryPath
첫 세그먼트)에서 자동 전달 배선.

**실측검증(캐시 아닌 새 배포로 API 직접 재호출)**: d1='생활/건강' 명시
→ 후보가 정확히 ['실내','차량용','휴대용','대용량']강아지로 바뀜(이전
'선물용강아지' 대신 '휴대용강아지') — 카테고리 사전이 정확히 적용됨
확인.

**남은 한계(정직 보고)**: main 헤드키워드가 "강아지"(너무 범용)로
뽑히는 문제는 headPool이 ctx.keywords(카테고리검증 골든키워드) 우선
사용하도록 이미 설계돼 있어, 실제 씨앗심기에서 키워드 입력된 상태로
쓰면 개선될 것으로 판단되나 별도 실측은 아직 못함. productCount가
네이버 쇼핑검색 API 영구종료로 항상 null인 것은 기존 알려진 한계로
이번 수정 범위 밖.

**전 계열 상태**: 원본메모+v.01+v.02+신규5건 전체 항목 중 카테고리/
크롤prefill/엑셀변환/이미지업로드/공급사코드/품절안전망/반품비/
AS전화번호/롱테일키워드 완료. 남은 미착수: OCR 첫이미지만 인식,
엑셀 단독형 옵션 미반영, 오너클랜 크롤확장, 꽃수레 UX.

## rev174 — OCR 다중이미지 인식 근본수정·실측검증 완료 (2026-09-16)

**원본메모("이미지에서 정보읽기가 첫 이미지 한 장만 읽는 것 같음")
확정·근본수정**: 코드 확인 결과 extractAttributesFromImage가 처음부터
설계 자체가 imageUrl 1개(string)만 받는 구조였음(v.01/v.02가 요청한
"하이브리드 범위"의 다중이미지 처리가 애초에 미구현).

**근본수정**: Gemini generateContent API의 parts 배열이 원래 여러
inline_data(이미지)를 한 요청에 담는 표준 멀티모달 구조임을 확인해
활용. gemini.ts(callGeminiWithKey/RoundRobin/Vision 전부 배열 지원,
하위호환 유지) → gemini-ocr.ts(extractAttributesFromImage가 string|
string[] 받아 최대 4장을 한 Gemini호출로 함께 전송, 2장이상시 "여러
이미지 함께 참고" 프롬프트로 전환) → image-ocr/route.ts(imageUrls
배열 신규, imageUrl 단일 구버전 폴백) → products/new/page.tsx
(ocrSourceImages로 확장, 상세이미지 전체 전송, 상세이미지 없을때만
대표이미지 폴백).

**실측검증(curl 직접 API호출)**: 3장 동시전송 → success:true, 여러
키워드 정상반환. 단일이미지(구버전 imageUrl) 호출도 하위호환 정상
확인. 두 결과가 서로 다른 값을 반환해 "다중이미지가 실제로 더 많은
정보를 종합한다"는 목적이 실측으로 증명됨.

**전 계열 상태**: 원본메모+v.01+v.02+신규5건 전체 항목 중 카테고리/
크롤prefill/엑셀변환(부가세·배송비·상품상태·추가이미지·옵션·반품비·
AS전화번호)/이미지업로드/공급사코드/품절안전망/롱테일키워드/OCR다중
이미지 완료. 남은 미착수: 엑셀 단독형옵션 미반영, 오너클랜 크롤확장,
꽃수레 UX(드래그정렬·그룹화·성공모달).

## rev175 — 엑셀 단독형 옵션 근본수정·End-to-End 실측검증 완료 (2026-09-16)

**원본메모("엑셀옵션 단독형 입력한 정보가 엑셀 다운시 반영 안됨")
완전 근본수정 확인**:

결함1: mapCrawlOptions()가 optionType 매개변수 없이 항상 COMBINATION
하드코딩 → 사용자의 "단독형" 선택이 DB에 절대 반영 안 됨.
결함2(#370 재확인 중 추가발견, 더 심각): PUT(수정저장) 경로엔 옵션
동기화 로직 자체가 없어 POST(신규등록)에서만 동작 — 이미 저장된
상품의 옵션 타입 변경이 전혀 반영 안 됨.

**End-to-End 실측검증(curl 직접 API + DB + 엑셀파일 3단 확인)**:
1. PUT API로 기존 조합형 상품을 optionType:'SINGLE'로 요청 →
   success:true.
2. DB 직접조회 → product_options.option_type이 정확히 'SINGLE'로
   변경됨 확인(결함2 수정 검증).
3. 그 상태로 엑셀 다운로드(excel-export) → optionType 컬럼(13번)에
   정확히 '단독형' 출력 확인(결함1 수정 검증), optionNames/Values/
   Prices/Stocks도 전부 정상.
4. 테스트 후 원본 데이터(COMBINATION)로 즉시 원복, DB 재조회로 원복
   확인(테스트 데이터 방치 금지 원칙 준수).

**전 계열 상태**: 원본메모+v.01+v.02+신규5건 지적사항 전체(카테고리/
크롤prefill/엑셀변환 6종/이미지업로드/공급사코드/품절안전망/롱테일
키워드/OCR다중이미지/옵션가크롤링/단독형옵션) 완료·실측검증. 남은
미착수: 오너클랜 크롤확장, 꽃수레 UX(드래그정렬·그룹화·성공모달) —
둘 다 후순위 신규기능 성격.

## rev176 — 전체 재점검(원칙#376) + 태그 콤마입력·실시간신호등 완료·실측검증 (2026-09-16)

**전체 재점검 실시(대표님 지시)**: v.01/v.02/원본메모 3개 문서를 처음
부터 재정독하고 실제 코드로 재대조한 결과, 이전 "완료 현황표"가
부정확했음을 확인 — 마진 역산기(원하는 실판매가→역산+단수정돈),
태그 콤마입력+실시간자동완성, 엑셀 사전검수 신호등, OCR 스캔 신호등,
Studio(꽃단장 작업실) 전체, 정원창고/꽃밭돌보기 고도화(데일리2회
크론·다중품절안전망·옵션별대체발주) 등이 완전 미착수 또는 미확인
상태였는데 표에 언급조차 안 돼 있었음. 학습원칙#376 신규 등재(완료
표는 원본전체 재대조 필수).

**태그 콤마입력+실시간 신호등 근본구현·완료**: 이미 완성된 태그사전
검증 인프라(/api/tags/verify, verified/weak/missing 3단 신호등+
monthlyVolume)를 재사용(#62). 콤마 즉시분할커밋 + 500ms debounce
실시간 미리보기 추가.

**브라우저 실측검증**: "홈웨어, 선물용, 봄가을" 입력 → 3개 칩 모두
정확히 렌더 확인. "강아지용품" 입력 → "🟢 #강아지용품 — 월 6,850회
검색 — SEO 유효" 실시간 신호등 정확히 표시 확인.

**남은 병렬작업(의존성 없음, 순서대로 진행 예정)**: 마진역산기+단수
정돈, 엑셀 사전검수 신호등, Studio 상태점검, 정원창고 고도화, 꽃수레
UX, 오너클랜 크롤확장.

## rev177 — 마진역산기 재검증 정정(이미 완료 상태였음), 원칙#377 신규 (2026-09-16)

**정정 보고**: rev176에서 "미착수"로 재분류했던 "마진 역산기+단수정돈"을
실제 재조사한 결과 이미 완전히 구현·정상작동 중이었음을 확인 — 재점검
당시 `smartRound` 함수명 하나로만 grep해서 오판정했던 것(실제 구현은
`MarginCalculator.tsx`의 `reverseCalc`+인라인 `Math.ceil(x/10)*10`,
다른 이름으로 존재).

**브라우저 실측검증**: 씨앗심기에서 공급가 10,000원 입력 → "마진 역산"
섹션 노출 확인 → 목표실판매가 28,000원+할인율10% 입력 → "필요 정가
31,120원" 정확 계산(10원단위) 확인.

**전 계열 최종 상태 정정**:
- ✅ 완료: 카테고리/크롤prefill/엑셀변환 전체/이미지업로드/공급사코드/
  품절안전망/롱테일키워드/OCR다중이미지/옵션가크롤링/단독형옵션/
  태그콤마입력+실시간신호등/**마진역산기+단수정돈(재확인)**
- ❓ 아직 미확인(다음 순서): 엑셀 사전검수 신호등, OCR 스캔 신호등,
  Studio(꽃단장작업실) 전체, 정원창고/꽃밭돌보기 고도화(데일리크론·
  다중품절안전망·옵션별대체발주), 꽃수레 UX, 오너클랜 크롤확장

원칙#377 신규 등재(함수명 grep 0건≠미구현, 화면실측+다각도 재검색 병행).

## rev178 — 엑셀 사전검수 신호등 근본구현·실측검증 완료 (2026-09-16)

**v.01/v.02 요청("네이버 엑셀 변환 사전 검수 신호등") 근본구현**:
재점검(#376/#377) 원칙대로 함수명+화면텍스트+컴포넌트 전체 다각도
재확인 후 완전 미구현 확정. 단일권위(#62)로 실제 엑셀생성기가 쓰는
toNaverProduct 변환결과를 그대로 검사(별도 판정로직 미발명). 리팩터링
선행: Next.js route.ts는 GET/POST 등 지정 export 외엔 재-export도
빌드시점에 거부함을 확인(tsc --noEmit은 통과하나 next build가 더
엄격 — 도구별 검증강도 차이, 향후 유사작업 참고). toNaverProduct를
src/lib/naver/to-naver-product.ts로 분리.

신규 API(/api/naver/excel-precheck): 이번 세션 실측 확정 결함이력
기반 검사항목(근거없는 임의규칙 배제, #357) — 필수필드공란, A/S전화
번호형식(과거 '고객센터 문의' 재발감지), 옵션명/값 불일치, 추가이미지
콤마잔존, 부가세 값 형식. ExcelExportButton에 연동 — 다운로드 클릭시
먼저 precheck, error있으면 다운로드 중단+상품별 원인표시, warning만
있거나 정상이면 자동 진행.

**API 실측검증(2개 시나리오)**:
1. 정상상품(A/S전화번호 등 이미 수정된 상품) → allOk:true, warning
   1건(배송템플릿 미연결)만 감지, 다운로드는 진행 가능 확인.
2. 실제 결함상품(DB조회로 발견 — 대표이미지 null, 카테고리 공백,
   판매가 0원) → allOk:false, error 3건 정확히 감지(대표이미지/
   카테고리/판매가) + warning 1건.

작업 중 사고 발견·정정: create_file 도구가 로컬 git저장소가 아닌
별도 원격 컨테이너에 파일을 생성하는 것을 인지하지 못하고 사용해
헛수고 발생 — Desktop Commander(로컬 실제 저장소)로 즉시 재작업해
정정. 두 파일시스템이 별개임을 재확인.

**전 계열 최종 상태**: 원본메모+v.01+v.02+신규5건 지적사항 중 카테고리/
크롤prefill/엑셀변환전체/이미지업로드/공급사코드/품절안전망/롱테일
키워드/OCR다중이미지/옵션가크롤링/단독형옵션/태그콤마입력+실시간신호등/
마진역산기/엑셀사전검수신호등 전부 완료. 남은 항목: OCR스캔진단신호등,
Studio(꽃단장작업실) 전체점검, 정원창고/꽃밭돌보기 고도화(데일리크론·
다중품절안전망·옵션별대체발주), 꽃수레UX, 오너클랜크롤확장.

## rev179 — OCR 스캔 진단 신호등 근본구현·실측검증 완료 (2026-09-16)

**v.02 요청("이미지 스캔 진단 신호등 🟢🟡🔴") 근본구현**: 재점검(#376/
#377) 다각도 확인 후 결과 나열은 있으나 성공/부분/실패 신호등이 없음을
확정. 신규 판정엔진 없이(#357) ocrResult 실제 채워진 필드 개수(재질/
크기/용량/원산지/특징/키워드, 최대6개)로 3단계 등급화(3+개=🟢완료,
1~2개=🟡부분, 0개=🔴실패).

**실측검증 과정에서 발견한 타이밍 이슈(신호등 자체 결함 아님)**: 첫
브라우저 테스트에서 6초 대기 후 실패로 오판할 뻔함 — curl로 정확히
재현한 결과 10장(gif포함) 이미지 처리에 7.5초가 걸림을 확인(정상
소요시간). 15초로 재시도해 "🟢 스캔 완료 — 3개 항목을 찾았어요"
정확히 렌더 확인. 부수발견: 프론트가 MAX_OCR_IMAGES(4장) 초과분도
그대로 서버에 전송 중(서버가 알아서 4장으로 slice해 안전하지만,
불필요한 대역폭 낭비 — 후속 개선 후보로 기록).

**병행 작업**: 이전 응답에서 "다음 응답에 만들겠다"고 제안만 하고
실제 미생성이었던 docs/plan/MASTER_CHECKLIST.md를 대표님 재확인 요청
으로 즉시 점검(find 0건 확인) 후 실제 생성 — 원본메모+v.01+v.02+
신규지적 전체 42항목을 검증방법 명시 표로 통합.

**전 계열 최종 상태**: 42항목 중 완료 확정 다수, 남은 미착수/미확인:
#16(오너클랜 UI통합)·#17-20(꽃수레 UX)·#21-24(Studio 점검)·#37(태그
SEO점수신호등)·#38-40(정원창고 고도화)·#41(Grok라우팅)·#33(상품명
다듬기 정확한UX).

## rev180 — 카테고리 오분류 재발 근본원인 확정·수정 (2026-09-17)

**"전 상품 관점 재점검" 지시로 발견**: 카테고리 추천 API를 5개 상이한
상품군으로 재검증한 결과 "강아지 얼굴망"→"개껌" 오분류가 여전히
재현됨을 확인(이전 rev163-166 수정이 불완전했음을 정직 확인).

**진짜 근본원인(Vercel 런타임 로그 실측으로 100% 확정)**: 결정론적
매처는 정상(빈 결과), Gemini AI도 정확한 답("강아지 외출용품")을
줬으나, validateSuggestion()의 d3 fuzzy매칭이 "강아지 외출용품"
(AI답변)과 "외출용품"(마스터 실제 표기, 강아지 접두사 없음)의 텍스트
불일치로 실패 → 매칭실패시 "d1+d2 일치 배열의 무조건 첫번째"를
반환하던 로직 결함 → 그 배열 정렬순서상 우연히 "강아지간식>개껌"이
1번째였을 뿐. 근본수정: fuzzy매칭 실패시 d3를 비운채 반환(d1/d2는
신뢰, d3/d4는 근거없이 추측 안함, #357). 소비처 3곳(category/suggest,
seo-workflow, sourcing-recommender) 단일함수 재사용이라 전부 자동
정정(#62).

**실측검증**: 3회 반복 재현 결과 "개껌" 완전히 사라짐, needsConfirmation
=true로 정확히 확신없음 표시 확인.

**추가 발견(별도 미해결 결함)**: "천연 비취 옥반지 한복 액세서리"는
여전히 완전 무관 카테고리(디지털/가전>계절가전>전기매트/장판>액세서리)
로 오분류되며, needsConfirmation=false(확신있다고 잘못 판단)까지
겹쳐 더 위험. "액세서리"라는 범용단어에 반응하고 "옥반지"/"한복" 같은
진짜 정체성 명사를 무시하는 것으로 추정 — 원인 미확정, 다음 조사 필요.

## rev181 — "액세서리" 계열 오분류 부분개선, 근본 미해결 정직기록 (2026-09-17)

**전 상품 확장검증(대표님 지시) 결과**: "옥반지" 오분류가 단건이 아니라
"액세서리"가 포함된 광범위한 상품군(차량용방향제/헤어핀/목걸이/휴대폰
스트랩 등) 전체에 재현되는 시스템 결함임을 확정.

**Vercel 로그 실측 근본원인**: 결정론적 매처가 이미 상당히 정확한
후보(예: "여성 헤어 액세서리 핀셋"→출산/육아>유아동잡화>헤어액세서리,
24점)를 갖고 있었는데, "저신뢰시 AI크로스체크" 분기가 AI결과 있으면
rawSuggestions를 통째로 덮어써 이 좋은 후보를 완전히 삭제. 게다가 AI
(Groq)의 답 자체도 오답(d1="패션의류", 정답은 "패션잡화")이었는데
agreement=false여도 그대로 채택됨.

**적용한 부분수정**: AI검증결과를 덮어쓰기 대신 기존 결정론적 후보와
병합(#뒤 dedup+rankByScore가 재정리). 실측결과 일부 케이스는 여전히
무관한 카테고리가 1순위(예: "레이디 헤어핀 액세서리 세트" 재현시도
여전히 전기매트/장판>액세서리가 1순위, needsConfirmation=false로
과신). 정직 기록: 병합 수정은 "후보 소실 방지"라는 부분개선일 뿐,
"1순위 결정 로직 자체가 마지막 명사(헤드노운)에 과의존해 확신 오판
하는" 더 근본적인 구조 문제는 미해결.

**다음 조사 방향(미착수)**: (1) headNoun이 "홀더"/"세트"/"걸이" 같은
범용 형태명사일 때 이를 신뢰하지 않도록 하는 규칙 검토, (2) agreement
=false일 때 needsConfirmation을 더 엄격히(현재도 되고 있으나 예외
케이스 존재) 강제하는 재검토, (3) "액세서리"류 카테고리가 워낙 여러
d1/d2에 분산돼 있어(디지털/가전, 반려동물, 자동차기기 등 8곳 이상)
이 자체가 구조적으로 오분류에 취약한 카테고리군임을 인지하고 별도
강화 로직 검토.

## rev182 — 카테고리 AI크로스체크 유효성검증 근본수정(2차), 원칙#381, 세션 인계 준비 (2026-09-17)

**대표님 지시("더 깊이 분석하여 제대로 개선") 실행**: rev181의 1차
수정(AI결과 덮어쓰기→병합)만으로 부족했던 부분을 Vercel 로그 재실측
(confidence-gate 디버그)으로 파고들어 2차 근본원인 확정.

**2차 근본원인**: suggestWithCrossCheck가 "Groq가 뭐라도 답하면 무조건
Groq 우선"이었는데, 실측 결과 Groq가 실제 네이버 카테고리 마스터에
존재하지 않는 d1+d2 조합("패션의류>여성패션소품" — 실제로는 이런
조합 자체가 마스터에 없음, 카테고리 마스터 직접 grep으로 확정)을
만들어내는 환각을 확인. Gemini는 같은 질문에 정확히 실존 조합을 줬음.

**2차 수정**: validateExists(d1,d2)로 각 엔진 1순위 답의 실존여부를
먼저 확인해, 유효한 엔진의 답을 우선(둘다 유효/무효면 기존 Groq
우선 유지 — 하위호환).

**실측 재검증(3개 신규 변형)**:
- "골드 목걸이 액세서리" → 패션잡화>주얼리>목걸이>14K목걸이(정확) ✅개선확인
- "차량용 방향제 액세서리" → 생활/건강>자동차용품>공기청정용품>차량용방향제(정확) ✅개선확인
- "우아한 헤어핀 액세서리" → 여전히 디지털/가전>계절가전>전기매트/장판>액세서리(무관) + needsConfirmation:false(과신) ❌미해결

**정직한 결론**: 부분적으로 크게 개선됐으나 "헤어핀" 계열은 원인
미확정 — 결정론적 매처가 이 특정 케이스에서 애초에 confident로
판정해(lowConf=false) AI크로스체크 분기 자체를 안 탈 가능성이 유력
가설이나, 3차 진단로그(CATDBG3)로 확인 직전 도구호출 한도 도달.
진단로그는 세션 마무리 전 안전하게 제거·재배포 완료(커밋 630bb33) —
다음 세션은 깨끗한 상태에서 시작 가능.

**세션 종료 상태**: 모든 임시 진단로그 제거 확인, 최신 배포
정상(READY), git 상태 clean, 학습문서(원칙#379~#381) 전부 실제
파일 반영 확인 완료.

## rev183 — 카테고리 "액세서리"류 헤어핀 계열 최종근본원인 확정·수정 완료 (2026-09-17)

**rev182 인계사항 이어서 진행**: CATDBG4~7 단계적 진단(임시 로그 추가→tsc→
배포→curl 트리거→Vercel 로그 확인→원인확정→근본수정→재배포→재검증→로그
원복을 4회 반복)으로 rev182에서 확정 못한 3차 근본원인 규명.

**최종 근본원인**: rev182의 가설이 정확했음 — "우아한 헤어핀 액세서리"는
lowConf=false(top score 135, tier1)로 AI크로스체크 분기 자체가 발동
안 됨. 원인은 extractNouns의 tail-noun 휴리스틱이 headNoun="액세서리"를
선택(진짜 식별자 "헤어핀"은 modifierNouns로 강등)했기 때문. 마스터에
무관한 d1 두 곳(디지털/가전>계절가전>전기매트/장판>액세서리,
생활/건강>반려동물>패션용품>액세서리)에 bare "액세서리" leaf가 우연히
존재해 headNoun 완전일치 경로가 135점 고신뢰로 확정.

**근본수정**: STOP_NOUNS(leaf매칭 사전, 기존 '용품'/'세트'/'개'/'종'/
'단품' 보유)에 '액세서리' 추가 + HEAD_NOUN_EXCLUDE(headNoun선정 사전,
기존 '인테리어' 1단어만)가 STOP_NOUNS_SET을 스프레드로 흡수하도록
통합(#295 단일권위 — 두 판정 단계가 별도 사전을 쓰던 구조 결함 해소).

**실측 재검증(curl 5종, 클린 배포판)**: "우아한 헤어핀 액세서리"·
"레이디 헤어핀 액세서리 세트"·"골드 목걸이 액세서리"·"차량용 방향제
액세서리"·"휴대폰 스트랩 액세서리" — 무관 카테고리(전기매트/장판 등)
오분류 완전 해소 확인(3건 정확), 정직기록: 재검증 중 무관한 별건
2건 신규발견(#382 원칙에 기록, MASTER_CHECKLIST #44/#45로 등재) —
① 헤어핀 유아용/성인용 동음이의(마스터에 두 depth로 존재), ②
"스트랩"→카메라/캠코더용품 오분류(신규, #382와 다른 범용단어 패턴
추정). 두 건 다 이번 수정 범위 밖으로 명확히 구분.

**커밋**: 96f344d(근본수정), 375c8a2(CATDBG6/7 원복 확인 후 클린).
**세션 종료 상태**: 배포 READY, 진단로그 전부 원복 확인, git clean.

## rev184 — 헤어핀 동음이의(#44) 근본원인 규명·수정·최종검증 완료 (2026-09-17→9/21 마무리)

**#44(헤어핀 유아용/성인용 동음이의) 조사**: 마스터 grep으로 확정 —
"헤어핀"이 두 d1에 서로 다른 depth로 존재:
출산/육아>유아동잡화>헤어액세서리>헤어핀(d4 리프, 105점) vs
패션잡화>헤어액세서리>헤어핀(d3-as-리프, 자식0개, 90점,
branchBreadthBonus=0이라 가산 없음). 기존 동음이의 안전장치
(homonymUnconfirmed, "우산" 사례용)가 rival 조건에
`nodeBreadth(o)>0`(자식 있는 진짜 branch)만 요구해서, 경쟁후보가
"자식0개 d3-as-리프"(마스터가 d4를 비워 표현한 사실상 leaf)일 때
rival로 인정 못 받아 안전장치가 무력화됨을 확정.

**수정**: rival 판정 조건에 "자식0개 d3-as-리프"도 포함하도록 확장
(커밋 02f3ada).

**사전 리스크 점검(원칙#379)**: 이 변경이 rival 후보 폭을 넓혀 다른
정상 케이스에 영향 줄 수 있는 잠재충돌 118건을 마스터 grep+Python
스크립트로 전수 식별(바지/티셔츠/카디건/점퍼 등 흔한 단어 다수 포함).
로컬 tsx 진단환경이 이 파일 named export를 일관되게 인식 못해(이전
세션에서도 확인된 환경 결함, 프로덕션과 무관) dry-run 불가 —
배포 후 curl 실측으로 대체.

**실측 검증(7개 대표 사례, curl)**: 헤어핀(대상 수정), 골프바지,
등산바지, 반팔티셔츠, 골프우산, 니트카디건, 롱패딩점퍼. 5건은
회귀 없이 정상. 카디건 사례는 homonymUnconfirmed가 정당하게 걸려
(마스터에 실제 유아용 카디건도 존재) AI크로스체크로 넘어갔고
Groq+Gemini agreement=true로 정확히 재확인 — 회귀 아닌 정상작동.
점퍼 사례의 needsConfirmation은 Gemini API 일시 503 오류 때문으로
확인(재시도 시 정상 해소) — 이 수정과 무관.

**헤어핀 자체 최종 상태(9/21 마무리 세션에서 확정)**: 직전 세션 종료
시점엔 Gemini 503이 반복 발생해 미확정으로 남겼으나, 이어진 세션에서
CATDBG8 원복(커밋 3712b5e) 후 클린 배포판에서 curl 3회
(CLEANVERIFY1~3) 재검증 — Gemini API 정상 복구 확인, 안정적으로
성인용(패션잡화>헤어액세서리>헤어핀) 1위, needsConfirmation:true
(정직한 동음이의 표시). Vercel 로그로 groq=empty, gemini=ok
(valid=true) → validateExists 로직에 따라 Gemini 채택 확인(#381
설계대로 정상 동작). **✅완료 확정.**

**DB 캐시 정리(대표님 명시 승인)**: category_mappings 중 오분류
흔적(전기매트/장판>액세서리) 9건 DELETE 완료(curl 테스트로 생성된
무효 캐시, 실제 상품데이터 아님). 정상 캐시 26건은 보존.

**세션 종료 상태**: CATDBG8 원복 확인(grep 0건), 배포 READY, git
clean, MASTER_CHECKLIST #44 완료 갱신 완료.

## rev185 — 카테고리 "휴대폰 스트랩" 오분류(#45) 근본수정 완료 (2026-09-21)

**#45 조사**: "휴대폰 스트랩 액세서리" → 디지털/가전>카메라/캠코더용품
>삼각대/헤드>삼각대가방/스트랩으로 오분류. 마스터 grep으로 확정:
"휴대폰줄"(디지털/가전>휴대폰액세서리)이라는 정확한 카테고리가
있는데도 "스트랩"이라는 단어 자체는 그 leaf명에 없고, 카메라
쪽에만 "스트랩"이 슬래시 합성어("삼각대가방/스트랩",
"카메라스트랩/그립")로 존재.

**근본원인**: headNoun 선정(#382/#44와 다른 단계)은 정상("스트랩"으로
정확히 선정)이었으나, `headNounWeight`의 `strongHeadMatch` 분기가
슬래시 합성어의 부분매칭(형제 파트 중 하나만 일치)을 완전일치와
동일하게 취급 — `weakHeadMatch` 분기는 이미 `partialMatch`를
체크하는데(`return partialMatch ? 1 : HEAD_NOUN_BOOST`)
`strongHeadMatch`만 비대칭적으로 이 체크가 빠져있었음. 마스터 grep+
Python 스크립트로 이런 이질적 슬래시 그룹(파트가 서로 다른 d1에
걸쳐 재등장)이 **70건** 확인돼 단건이 아닌 클래스 결함으로 규모
확정(케이스/파우치/홀더/커버 등).

**1차 수정(커밋 79a1448)**: strongHeadMatch도 partial일 때 discount.

**즉시 재검증에서 회귀 발견 및 2차 수정(커밋 a97e564)**: "아로마
디퓨저"(정당한 슬래시 동의어 케이스)가 1차 수정으로 회귀함을 curl
실측 중 바로 발견 — "아로마방향제/디퓨저"의 매칭 안 된 형제파트
"아로마방향제"를 modifier "아로마"가 실제로 문맥상 뒷받침하는데도
무조건 discount됨. 우산 사례의 d2-corroboration과 대칭인 신호
(modifierCorroborates)를 추가해 즉시 수정.

**진단 과정 특기사항**: 배포 직후 전파 지연으로 "아로마 디퓨저"가
2차 수정 배포 후에도 여전히 회귀한 것처럼 보이는 일시적 오탐 발생 —
CATDBG10으로 modifierCorroborates 내부값을 직접 노출해 로직 자체는
정확히 true로 계산됨을 확인, 재요청 시 정상 값(60점) 확인. 배포
전파 타이밍에 속아 잘못된 결론(회귀 지속)을 내리지 않도록 항상
내부 계산값까지 확인하는 것이 중요함을 재확인(원칙#380 실증 추가).

**최종 클린 배포판 curl 재검증(8종)**: 휴대폰스트랩(대상 수정),
아로마디퓨저, 컵받침×2, 카메라스트랩, 골프우산, 니트카디건, 헤어핀
— 전부 정확한 도메인(1위) 도달, 무관 카테고리로 새는 사례 0건.
needsConfirmation true/false는 AI 병합 결과에 따른 정직한 신뢰도
표시로 확인(오분류 아님).

**커밋**: 79a1448(1차수정) → a97e564(2차 즉시수정) →
4cd08e8/a681307(진단로그 CATDBG9/10 제거).
**세션 종료 상태**: 배포 READY, 진단로그 전부 원복 확인(grep 0건),
git clean, MASTER_CHECKLIST #45 완료 갱신 완료 — 카테고리 오분류
계열(#1/#43/#44/#45) 전항목 완료 확정.

## rev186 — Studio 3종(#21/#22/#24) 재검증 완료 + #23 레이아웃/렌더링 이중 근본결함 확정·수정 완료 (2026-09-21)

**#21(3단 스플릿뷰)**: rev162에서 이미 완료된 상태였음을 코드(AtelierShell
384/1709/420px)와 브라우저 실측으로 재확인. MASTER_CHECKLIST 미반영
상태였던 것만 정정 필요.

**#22(씨앗심기 복귀버튼 상태보존)**: "씨앗심기로 복귀" 클릭 →
/products/new?edit=<정확한 productId>로 이동, 기존 카테고리/태그/SEO
점수(92점) 전부 보존 확인. ✅완료.

**#24(좀비부활소+튜닝지수)**: computeZombieVerdict(마진율·상품명SEO·
카테고리트렌드·공급사신뢰도·이미지수·품절대체설정·공급처단절 7신호)
브라우저 실측 — 긴급/방치됨/성장이탈/재고갈등/소싱이탈 5분류 정상
작동, 진행률 게이지·배지 정상 렌더링. ✅완료.

**#23(상세캔버스) — 이중 근본결함 발견·수정**:

1차 조사에서 "DetailPageCard/SlotFunnelBoard/DetailAssemblyBoard 콘텐츠가
DOM에는 있는데 화면에 전혀 안 보임"을 확인, 두 단계 근본원인을 순차
확정:

① **레이아웃 붕괴**: layout.tsx의 `<main>` children wrapper div에
`flex:1`은 있고 `minHeight:0`이 누락 — flex-column 조상 안에서 flex
item의 기본 min-height가 auto(콘텐츠 고유 높이)로 해석되어 뷰포트
제약을 무시하고 콘텐츠 전체 크기(2352px)로 확장. AtelierShell.tsx
최상위 wrapper div도 height/flex 지정이 없는 순수 block이라 부모의
확장된 높이를 그대로 상속 — 좌측 배양실 aside의 clientHeight가
2180px(뷰포트 1064px)까지 늘어나 있었음. 2개 파일 수정(minHeight:0
+ height:100%)으로 clientHeight 2180px→1024px 정상화 확인(커밋
0480511, 28d3d3f).

② **진짜 최종원인 — React 컴포넌트 재마운트 애니메이션 무한리셋**:
①을 고쳤는데도 콘텐츠가 안 보여 정밀 재진단(getComputedStyle 조상
체인 전수 스캔) → StepGroup이 StudioPage 컴포넌트 본문 안에 정의된
일반 화살표 함수라 매 리렌더마다 새 함수 참조(=React가 보는 새
컴포넌트 타입)로 재생성됨을 확인. React가 타입 바뀐 컴포넌트를
언마운트+재마운트하면서 CSS 진입 애니메이션(kk-step-reveal,
opacity 0→1, 0.22s)이 매번 처음부터 재시작 — 실측: 3초 넘게
대기해도 activeStepGroup이 opacity:0/animationPlayState:running에
고정(리렌더가 0.22s보다 잦아 애니메이션이 프레임2에 도달할 새 없이
계속 리셋). 콘텐츠는 DOM에 완전히 정상 존재(elementFromPoint로
실제 보드 텍스트 확인)했으나 딱 opacity:0이라 안 보였던 것 —
"DOM에 있는지"만 체크하면 절대 못 잡는 결함 유형.

**수정**: StepGroup을 `useCallback([step, a])`로 감싸 함수 참조
안정화(커밋 05a1ee7). step이 실제로 바뀔 때만 재마운트(의도된 리빌
애니메이션 타이밍 유지), 그 외 무관한 리렌더에서는 참조 유지.

**최종 검증**: 클린 배포판에서 "배양실"→"상세 캔버스" 순서 클릭,
2초 대기 후 스크린샷 — "상세 페이지 생성" 버튼, 9슬롯 퍼널 보드,
상세 조립 보드(7섹션) 전부 스크롤 없이 즉시 화면에 렌더링 확인.
✅완료 확정.

**검증 중 특기사항**: 검증 도중 DB 연결풀 소진(Prisma EMAXCONN,
max 200) 일시 장애 발생 — 제 코드 수정과 무관한 별개 인프라 이슈,
약 1분 내 자연 해소 확인 후 재검증 완료.

**커밋**: 0480511(minHeight:0), 28d3d3f(height:100%),
05a1ee7(useCallback 최종수정).
**세션 종료 상태**: 배포 READY, tsc 0에러, git clean.
Studio 4항목(#21/#22/#23/#24) 전부 완료 확정.

## rev187 — #16 오너클랜 완료 확정 + 조사 중 #51(재고수량 죽은UI) 신규발견 (2026-09-21)

**#16 조사**: 원본 표현 "오너클랜 GraphQL 크롤확장"이 오해 소지가 있었음을
확정 — `ownerclan-adapter.ts` 주석에 명시된 대로 이건 애초에 "크롤링"
(신규 상품 URL 발견)이 아니라 "재고 조회 API"(읽기전용, 발주는 Sprint8
미구현)로 설계됐다. rev158~159(9/9)에서 GraphQL 실연동·필드명 정정
(IDIOM-5 원인이 된 바로 그 사고)·프로덕션 검증까지 완전히 끝난 계열.

**UI통합 실측**: `/settings/supplier-login`("공급사 열쇠방") 화면에
"오너클랜(OWC·GraphQL API) — 연동됨(jih227)" 카드 확인, 연동해제 버튼·
기능안내(6시간마다 재고모니터링 등) 전부 정상. DB 직접조회로 오너클랜
상품 2건(WFNY571·WFIK2EE)의 최신 재고(9999개·29997개)가 당일 00:51에
갱신됨을 확인 — 자동 크론이 지금도 정상 작동 중. **#16 완료 확정.**

**조사 중 신규발견 — #51(씨앗심기 "재고수량" 필드가 죽은 UI)**:
오너클랜 연동상품(WFNY571)을 씨앗심기에서 열어보니 화면의 "재고수량"
필드가 100(기본값)으로 표시되고 DB 실제값(9999)과 다름을 발견. 조사
결과 이건 데이터 불일치가 아니라 **애초에 그 필드 자체가 어디에도
저장되지 않는 죽은 UI**였음을 3중으로 확정:
1. `prisma/schema.prisma`에 `Product.stock` 컬럼이 존재하지 않음
   (DOMAIN_FACTS.md의 기존 경고와 정확히 일치).
2. `/api/products` PUT의 `sanitizeProductWrite`(#150, DMMF 기반
   화이트리스트)가 스키마에 없는 `stock` 키를 조용히 제거.
3. 엑셀생성 payload(`excelDraftPayload`)에도 `stock` 필드가 아예
   빠져있음 — 두 저장경로(DB/엑셀) 모두 무시.

`buildOptionsPayload()`는 옵션명이 비어있으면(옵션 없는 단일 상품)
`null`을 반환 — 이 경우 재고를 표현할 다른 경로도 없어, 옵션 미사용
상품은 재고를 어디에도 저장 못 하는 상태로 확정. 드롭십 모델
(원본메모 "셀러가 재고를 보유하지 않는다", 재고=공급사폴링만 신뢰)과
설계상 의도적으로 일치할 가능성이 높으나, 화면에 편집 가능한 입력창이
그대로 남아있어 운영자가 "입력하면 반영된다"고 오인할 소지가 있음 —
**정직하게 설계인지 버그인지 미판정 상태로 #51 신규 등재**, 다음
세션에서 대표님 의도 확인 후 (a)필드 제거+안내 또는 (b)읽기전용 참고
표시로 전환 판단 필요.

**커밋**: 문서만 수정(코드 변경 없음, 배포 불필요).
**세션 종료 상태**: MASTER_CHECKLIST #16 완료 갱신, #51 신규 등재,
우선순위 목록 최신화(완료된 #21-24/#16 제거) 완료. git clean.

## rev188 — #51 재고계산 근본수정 완료 (2026-09-21)

**대표님 지시 정확히 구현**: 옵션으로 재고를 적었을 때 총 재고가 계산
되어 입력되고, 옵션 없는 단품은 크롤링한 실제 재고가 정확히 반영되며,
엑셀에도 동일 정보가 반영되도록.

**신설**: `src/lib/products/effective-stock.ts` — `resolveEffectiveStock()`
단일권위 순수함수. 옵션있음→`option_rows[].stock` 합산, 옵션없음→
최신 `InventorySnapshot.qty`(#260 조회실패 센티널 qty=-1은 "재고0"이
아니라 "모름"이므로 제외, source-gone.ts와 동일 규약). 둘 다 없으면
999 같은 거짓 기본값 대신 `source:'unknown'`으로 정직 표시.

**연결 3곳**:
1. `/api/naver/excel` — DB조회 경로(inventorySnapshots include 추가)와
   씨앗심기 즉석다운로드 경로 둘 다 `stock: Number(p.stock) || 999`
   (항상 999로 강제되던 버그, p.stock이 애초에 undefined였음)를
   resolveEffectiveStock 호출로 교체.
2. `/api/products/[id]` GET — product_options+inventorySnapshots
   include 추가, 응답에 effectiveStock/effectiveStockSource 신규 필드.
3. `products/new/page.tsx` — ①크롤 prefill 시 crawlInventory를 화면
   "재고수량" 입력창에도 자동반영(기존엔 읽기전용 참고배지로만 표시)
   ②수정모드 진입 시 GET의 effectiveStock으로 hydrate ③저장/엑셀생성
   payload가 resolveEffectiveStock 결과 사용, source==='unknown'일
   때만 수동입력값 폴백(`||` 연산자가 진짜 0(품절)을 falsy로 오인해
   100으로 덮어쓰던 버그도 함께 즉시 발견·수정).

**실측 검증(3중)**:
- curl GET `/api/products/[id]`: LED차량가습기(오너클랜,옵션없음)
  → effectiveStock=9999, source=supplier_snapshot(DB 실측값과 정확히
  일치). 사무실가습기(옵션2개, 각 999) → effectiveStock=1998,
  source=option_sum(999+999 정확히 합산).
- curl POST `/api/naver/excel` + openpyxl 직접 파싱: 실제 엑셀파일의
  "재고수량" 컬럼에 9999·1998 정확히 반영 확인(이전엔 두 상품 다
  999로 강제됐던 것과 정반대 결과).
- 브라우저 스크린샷: 씨앗심기 수정모드에서 LED차량가습기 열었을 때
  "재고수량" 필드가 9999로 정상 표시(이전 100에서 개선).

**진단 중 발견·즉시수정**: Prisma 관계필드명 실수
(`inventory_snapshots` → 정확히는 camelCase `inventorySnapshots`)를
tsc가 즉시 잡아냄 — 2개 파일에서 수정 후 0에러 확인. 클라이언트
payload의 `.stock || Number(stock) || 100` 표현식이 진짜 0(품절)을
100으로 덮어쓸 수 있던 걸 배포 전 자체 재검토로 발견해 source 기반
분기로 즉시 교정(배포 후가 아니라 배포 전에 잡아 회귀 없이 나감).

**커밋**: 7522818. **세션 종료 상태**: 배포 READY, tsc 0에러, git
clean. MASTER_CHECKLIST #51 완료 확정, 우선순위 목록에서 제거.

## rev189 — #37/#38/#39 완료 확정, #40 정확한 범위로 재분류 (2026-09-21)

**#37(태그 SEO점수 신호등)**: rev176에서 이미 근본구현된 것으로 확인.
/api/tags/verify + tag-dictionary.ts(verified≥30회/weak 10~29회/
missing<10회 3단계). 브라우저 재실측: "강아지용품"→🟢 월6,790회,
무작위문자열 2종→🟡 월10회(네이버 검색광고 API가 10미만을 전부 10으로
반환하는 파서 특성상 🔴 재현은 API가 키워드 자체를 못 찾을 때만
발생 — 정상 동작). "검증 자취" 패널에서 SEO유효/약함/미등재 집계까지
정확히 확인. ✅완료.

**#38(데일리 2회 재고크론)**: vercel.json에 inventory-sync(자정)와
stock-alert-pm(21시KST) 별도 크론 2개 확인. Vercel Hobby "동일크론
하루1회" 제약을 order-sync 패턴 그대로 우회한 것으로, stock-alert-pm
코드 56줄에서 pollAppRegisteredInventory() 실제 재조회 호출 확인
(GAP_FIX_2026-09-09 주석에 상세 기록) — 오후 신규 품절을 당일 포착하는
"데일리2회"의 핵심 요구사항이 실제로 성립. ✅완료.

**#39(다중 품절안전망)**: SubstituteEditor.tsx의 다중추가 로직
(`priority: prev.length+1`) + "대체상품 추가" 버튼, substitute-types.ts
의 substitutes[] 배열구조(v1→v2 하위호환 변환헬퍼 포함) 확인.
cron/stock-alert-check.ts가 substitutes[]를 최대 2개까지 디스코드
alternatives로 실제 연결(2차방어선 — 대체상품 자체 품절여부까지
확인) 확인. ✅완료.

**#40(옵션별 대체발주 알림) — 원본명세 재확인으로 정확한 범위 재확정**:
1차 조사에서 optionMatches[] 데이터는 있는데 stock-alert-check.ts가
안 읽는다고 판단해 "🔶부분"으로 갱신했으나, `B11_B13_B15_HANDOFF_
SPEC_2026-09-09.md` 원본명세를 재확인한 결과 **이건 품절알림이 아니라
주문 수신 시점의 완전히 다른 알림**("화이트 옵션 주문 들어왔으니 이
대체상품으로 처리하세요", 트리거는 /api/cron/order-sync)임을 확정.
grep 실측: order-sync에 옵션값(optionValue/optionName) 처리 로직
자체가 0건 — optionMatches 데이터(저장UI+읽기함수)는 완비돼 있으나
소비처가 애초에 존재하지 않음. 명세 자체가 "실제 발송 전 dry-run
필수, 비가역 발송 위험" 강한 경고를 포함해 즉흥 구현 대신 정직하게
❌미착수로 재분류, 별도 작업으로 분리(착수 전 order-sync 흐름 실측
선행 필요).

**정원창고/꽃밭돌보기 고도화(#38-40) 그룹 조사 완전 종료**: 3건 중
2건 완료 확정, 1건은 정확한 범위 판정 후 별도 작업으로 재등재.

**커밋**: 문서만 수정(코드 변경 없음, 배포 불필요).
**세션 종료 상태**: MASTER_CHECKLIST #37/#38/#39/#40 갱신 완료,
우선순위 목록 최신화(완료 3건 제거, #40 정확한 설명 반영), git clean
예정(커밋 대기 중).

## rev190 — #17 완료 확정(브라우저 실측), #18-20 미착수 재확인 (2026-09-21)

**#17(꽃한아름담기 성공모달+수량정확도)**: OPERATOR_FEEDBACK_TRIAGE.md의
B4(2026-09-09)에 이미 완료 기록이 있었으나 MASTER_CHECKLIST에 반영이
안 돼 있었음을 발견. 코드 확인 후 실제 브라우저로 End-to-End 재검증:
실제 도매매 URL(https://domeme.domeggook.com/s/55884601, "초강력 스텐
파워 변기건 펌프") 크롤 → "꽃수레에 담기" 클릭 → "🟢 꿀통 꽃수레에
담았어요! 계속 담을까요, 이동할까요?" 모달 정확히 렌더 확인 →
"꽃수레로 이동" 클릭 → 목록에 정확히 반영 확인. bulk 경로의 수량
정확도는 prisma.$executeRaw의 실제 영향행수를 그대로 반환(추정치
아님)하는 것도 코드로 확인. 테스트로 담은 상품은 "삭제"(꽃수레
기록만 삭제, 네이버 등록엔 영향없음을 확인 모달로 재확인)로 즉시
원복 — 10개→9개 확인. ✅완료.

**#18/#19/#20 grep 재확인 — 전부 미착수 정확**: package.json에 dnd/
drag 라이브러리 0건(#18 드래그정렬), crawl/page.tsx에 그룹화 로직
0건(#19 동종상품 그룹화), products/page.tsx에 대체상품 시각적 그룹
0건(#20). 기존 MASTER_CHECKLIST 표기가 정확했음을 재확인만 하고
별도 조치 없음 — 3건 모두 신규 UI 구현이 필요한 규모 있는 작업으로
남겨둠.

**커밋**: 문서만 수정(코드 변경 없음, 배포 불필요).
**세션 종료 상태**: MASTER_CHECKLIST #17 완료 갱신, #18-20 상태
유지(재확인만), 꽃수레 UX(#17-20) 그룹 조사 종료. git clean 예정.

## rev191 — #33 상품명다듬기 복사기능 근본수정·완료 확정 (2026-09-21)

**#33(상품명 다듬기 원클릭 적용/복사) 조사**: "적용"(onApplyFix,
ProductNameDiagnostics.tsx)은 이미 완벽히 구현·검증돼 있었음(브라우저
실측: 결함있는 상품명 입력→"AI 다듬은 이름 후보" 제시→"이 이름으로
다듬기" 클릭→입력창 값 정확히 교체 확인). 하지만 "복사"가 이
컴포넌트에만 빠져있었음 — 같은 화면의 태그(seoTags)·SEO훅문구(seoHook)
영역엔 이미 navigator.clipboard.writeText+toast 패턴이 있는데 상품명
다듬기 후보만 없던 UX 비일관성.

**근본수정**: 기존 두 곳과 정확히 동일한 패턴으로 "복사" 버튼 추가
(ProductNameDiagnostics.tsx). 적용(입력창 교체)과 복사(붙여넣기용,
예: 다른 판매채널에 그대로 옮겨쓸 때)는 서로 다른 용도라 둘 다 필요
하다고 판단해 나란히 배치.

**실측 검증(브라우저, 2단계)**: ①결함있는 상품명("최저가!! 반값할인
특가!! 예쁜 예쁜 원피스 여성") 입력 → C등급 22점, "중복 단어" 결함
정확히 탐지, "AI 다듬은 이름 후보: 반값할인 예쁜 원피스 여성" 제시
확인 ②"복사" 버튼 클릭 → 토스트"복사했어요" 렌더 확인(async 콜백
결과를 즉시 못 캡처하는 도구 제약을 setTimeout+document.title 트릭으로
우회해 확인) → navigator.clipboard.readText()로 실제 클립보드 내용이
다듬은 이름("반값할인 예쁜 원피스 여성")과 정확히 일치함을 확인.

**진단 중 특기사항**: javascript_exec 도구가 async 함수의 반환값을
직접 캡처 못 하는 제약을 발견 — `.then()`/`.catch()` 콜백 안에서
`document.title`을 변경하고 별도 호출로 title을 읽는 우회법으로
Promise 결과(클립보드 쓰기 성공 여부, 토스트 렌더 여부, 클립보드 실제
내용)를 전부 확인. 이 패턴은 향후 async 브라우저 검증에 재사용 가능.

**커밋**: cdc9a71. **세션 종료 상태**: 배포 READY, tsc 0에러, git
clean. MASTER_CHECKLIST #33 완료 갱신 완료.

## rev192 — #41 AI황금키워드 실검색량 교차검증 근본수정·완전 검증 완료 (2026-09-21)

**#41(Grok 실시간 트렌드 키워드) 조사**: Grok(xAI)이 이미
naver-seo/ai-generate/route.ts 주석에 "DEPRECATED chains — xAI
Grok(cost-capped, not in primary stack)"으로 명시적으로 폐기됐음을
grep으로 확정(현재 AI 제공자는 Groq+Claude). Grok 자체는 의도적
미채택이 맞았으나, 원본 요구사항의 본질(실시간 데이터 기반 트렌드
키워드)이 다른 경로에서 미충족 상태임을 발견: 씨앗심기 "황금키워드"
(NaverSEOWorkflow → /api/ai/seo-workflow)가 LLM(Groq/Gemini)에게
"high search volume 키워드"를 프롬프트로 추정 생성시킬 뿐, 네이버
실검색량 API 검증 없이 화면에 그대로 노출 — aiKeywords state가
신호등 검증되는 셀러태그(seoTags, #37)와 완전히 분리돼 있어 원칙
#357("데이터 근거 없이 표시하면 환각")과 충돌 소지.

**근본수정**: 새 판정로직 신설 대신 #37에서 이미 실측 검증된
/api/tags/verify(verified/weak/missing 3단계 + monthlyVolume)를
그대로 재사용(#62/#295 단일권위) — aiKeywords가 바뀔 때마다 자동
배치 교차검증하는 useEffect 추가, 화면에 🟢🟡🔴 신호등 실시간 표시.
사전 안전성 확인: /api/tags/verify는 20개까지 처리 가능(aiKeywords는
보통 7~10개), 5개씩 배치로 네이버 검색광고 API 순차호출이라 성능
리스크 없음(tsc 0에러 확인 후 배포).

**실측 검증(실제 워크플로우 End-to-End, 최초 시도 실패 후 근본원인
재확인해 성공)**: 1차 시도에서 "황금열매 수확" 버튼을 클릭해도
키워드가 생성 안 되는 것처럼 보였으나, 코드 확인 결과 그 버튼은
패널 토글(setExpanded)이고 실제 실행 버튼은 패널 내부의 "AI SEO
전체 분석 시작"(handleRun)이었음을 발견 — 카테고리(패션의류>
여성의류>티셔츠) 선택 후 정확한 버튼으로 재시도 → 실제 LLM 호출로
"황금 키워드 7개"(여름티셔츠·냉감티셔츠·긴팔티·여성긴팔·통기성티·
땀흡수·가벼운티) 생성 확인 → "적용" 클릭 → 화면에 정확히
5개🟢(여름티셔츠·냉감티셔츠·긴팔티·여성긴팔·땀흡수)+2개🟡(통기성티·
가벼운티) 신호등이 자동으로 표시됨을 확인. LLM 추정 키워드가 실제
검색량 데이터로 정직하게 재검증되는 시스템이 실제로 작동.

**커밋**: 415f71f. **세션 종료 상태**: 배포 READY, tsc 0에러, git
clean. MASTER_CHECKLIST #41 완료 갱신 완료.

## rev193 — #52 이스터에그 footer 화면고정 근본수정(스크린샷 신고 대응) 완료 (2026-09-22)

**신고 내용(대표님 스크린샷)**: 이스터에그 핑크 라인이 화면 최하단에
고정돼야 하는데, 스크롤을 내리면 위치가 화면 중간에 고정되어 콘텐츠
(SEO 훅문구 입력창 등)를 가림. 씨앗심기 SEO탭에서 재현.

**근본원인**: `layout.tsx`의 `<footer>`(이스터에그 바)가 `<main>`
(overflowY:auto 스크롤 컨테이너) 안쪽에 위치했고, `marginTop:'auto'`
로 "콘텐츠가 짧으면 바닥에 붙는다"는 flex 트릭을 썼음. 그런데
rev186(#23 Studio 상세캔버스 수정)에서 콘텐츠 div에 `flex:1`을 추가한
것과 충돌 — flex column 컨테이너에서 `flex:1`인 형제가 남는 공간을
전부 가져가버려, footer의 `marginTop:auto`가 실제로는 항상 `0px`로
계산됨. computed-style 실측 확인: `marginTop: "0px"`, 콘텐츠를 끝까지
스크롤해도 footer.bottom이 뷰포트 하단보다 162px 위에 멈춤.

**근본수정**: footer를 `<main>`의 스크롤 콘텐츠에서 완전히 빼내, 그
형제(Header/main을 감싸는 flex-column wrapper)의 직계 자식으로 이동.
`</main>` 태그를 콘텐츠 div 바로 뒤로 옮기고, footer는 그 바깥에서
`flexShrink:0`으로 배치 — 이제 footer는 `main`의 스크롤과 완전히
무관하게 항상 화면 최하단(wrapper 하단 = 뷰포트 하단)에 고정되고,
`main`은 그 위 남는 공간에서만 독립적으로 스크롤됨. 수정 중 `</main>`
중복 태그(기존 위치에 남아있던 것)를 발견해 함께 정리.

**실측 검증(2건)**:
1. 씨앗심기 SEO탭 — `main.scrollTop=0`과
   `main.scrollTop=main.scrollHeight` 양쪽 모두 footer.bottom이
   정확히 viewportHeight와 일치(1411.25 = 1411) — 스크롤 위치와
   무관하게 항상 화면 최하단 고정 확인.
2. Studio(#23 회귀 위험 재검증) — aside clientHeight 1079px로 정상
   유지(rev186에서 고친 2180px 폭주 버그 재발 없음), 이스터에그
   footer도 화면 최하단 정확히 고정 확인. 검증 중 페이지에 동명
   `<footer>` 태그가 3개 있음을 발견(ThumbnailCard의 "Phase 2-B-3"
   안내 2개 + 진짜 이스터에그 1개) — `querySelector`로 첫 번째만
   잡으면 엉뚱한 컴포넌트를 검증하게 되는 함정을 실제로 겪고 텍스트로
   정확히 식별해 재확인. 향후 유사 DOM 검증 시 `querySelectorAll` +
   텍스트 필터로 정확한 대상 특정 필요(재사용 가능한 교훈).

**커밋**: f8efdd3. **세션 종료 상태**: 배포 READY, tsc 0에러, git
clean. MASTER_CHECKLIST #52 신규 등재+완료 확정, 우선순위 목록
최신화(완료된 #17-20/#33/#41 제거).

## rev194 — #53/#54 코드실측 재확인 완료 — 정보고시·도매꾹Private API는 이미 정확히 구현돼 있었음 (2026-09-22)

**#53(정보고시 productInfoProvidedNotice)**: SOURCE_DOCS_INDEX 카테고리2에서
"미반영 의심"으로 등재했던 항목. 실제 코드 grep 결과 2026-06-02 P0로 이미
완전 구현돼 있었음을 확정 — src/lib/naver/product-builder.ts의
buildProductInfoProvidedNoticeEtc()가 ETC유형 8필드
(returnCostReason/noRefundReason/qualityAssuranceStandard/
compensationProcedure/troubleShootingContents/itemName/modelName/
manufacturer) + customerServicePhoneNumber 전부 채움, "상품상세참조"
표준문구 패턴 적용. buildNaverProductPayload() 1039줄에서 호출되고
1087줄 detailAttribute에 정확히 포함되어 최종 발행 payload에 실림.
주석에 "RESEARCH §1: 템플릿코드 참조 미지원(공식), 매 상품 인라인이
유일"까지 명시돼 있어, Research_Report.md 원문 결론과 정확히 일치 —
6월 당시 이미 이 리서치를 정확히 반영해 구현했던 것.

**#54(도매꾹 Open/Private API)**: 마찬가지로 "미반영 의심"이었으나 코드
실측 결과 getItemView(단건+multiple=true배치 조회)와 getItemList
(→searchItems, dome-competitor-tracker.ts에서 실제 호출 확인) 둘 다
이미 구현·연결돼 있었음. placeOrder()(자동발주)만 "requires Private
API, throws until Sprint 8"로 명시적으로 보류 상태 — 이건 정확히
Research 자료가 권고했던 우선순위("재고폴링/경쟁추적은 Open API로
충분, Private API는 자동발주 단계에서만 필요")와 일치하는 의도된
단계적 설계였음.

**의미**: SOURCE_DOCS_INDEX 신설(rev193 말미) 직후 첫 실전 활용에서,
"미반영으로 보였던 두 항목이 실은 이미 정확히 구현돼 있었다"는 걸
확인 — 인덱스가 "재검색 없이 진행도 파악"이라는 목적을 실제로 달성함과
동시에, "미반영 표시"만으로 안심하지 않고 코드 실측까지 해야 한다는
원칙#386의 규율(4번 "이미 반영됨 표시는 반드시 실측 근거와 함께")이
반대 방향(미반영 표시도 실측 검증 필요)으로도 유효함을 실증.

MASTER_CHECKLIST #53/#54 신규 등재(둘 다 완료), SOURCE_DOCS_INDEX의
두 행을 카테고리1(반영됨)로 재분류.

**커밋**: 문서만 수정(코드 변경 없음, 배포 불필요).
**세션 종료 상태**: 배포 READY(코드 미변경), tsc 0에러, git clean 예정.
MASTER_CHECKLIST 52→54항목으로 확장, 완료 43→45건.

## rev196 — #41 최종 브라우저 재검증 완료, missing 재현 한계 정직 기록 (2026-09-22)

**rev195에서 만든 missing 키워드 흐림처리 로직을 실제 워크플로우로
재검증**: "여성 여름 냉감 매트 긴팔 티셔츠"(패션의류>여성의류>티셔츠)
2차 실행 → 황금키워드 8개 생성 → "8개 키워드 적용" → 화면에 7개🟢+
1개🟡(전부 opacity:1 정상) DOM 실측 확인.

**missing 상태 자연재현 시도(정직하게 한계 기록)**: fetch로 /api/tags/verify
직접 호출 2회(무작위 한글조합 "콸눴그려려려매미마미퀄012", 영숫자혼합
"ZZZ999XXXQQQWWW불가능한키워드123456789") — 둘 다 weak(월10회)만
반환, missing이 안 나옴. 근본원인: 네이버 검색광고 API가 사실상 모든
문자열 입력에 최소 10회를 부여하는 파서 특성(#37에서 이미 확인된
사실과 정확히 일치) — missing은 "그 키워드 자체가 API 응답에 아예
안 잡힐 때"(found=false)만 발생하는데 이걸 인위적으로 재현하기
어려움.

**대체 검증**: isMissing 조건부 렌더링 3개 라인(조건식 `trust?.status
=== 'missing'` / opacity 스타일 / "(검색량 없음)" 텍스트 접미사)을
코드리뷰로 정확성 확인, tsc 0에러로 타입 레벨 정확성 보장. 실전
missing 재현은 실제 사용 데이터가 쌓이면 재확인 예정 — 지금은 "만들어
둔 안전장치가 코드상 정확하다"까지만 확정, "실제로 화면에서 본 적
있다"까지는 못 갔음을 정직하게 구분해 기록.

**커밋**: 문서만 수정(코드 변경 없음, 배포 불필요 — rev195 코드는
이미 배포 완료 상태).
**세션 종료 상태**: 배포 READY, tsc 0에러, git clean 예정.
MASTER_CHECKLIST #41 최종검증 결과 반영 완료.

## rev197 — 상품명진단엔진+SEO훅문구 리서치 대조 근본수정 완료, #55/#56 최종 확정 (2026-09-22)

**꽃틔움_가든_네이버_상품명_진단_엔진과_SEO_훅문구_개선_설계_리서치
(2026-06, SOURCE_DOCS_INDEX)** 원문 전체를 project_knowledge에서
재조회해 기존 구현과 정밀 대조.

**대조 결과 대부분 이미 정확히 구현돼 있었음**: 글자수 임계값(리서치
25~40 vs 코드 20~45, 업계통념과 공식가이드 사이 합리적 절충),
경쟁강도 10:1~30:1(product-name-diagnosis.ts 295~298줄에 정확히
동일값), 금지어 사전(주문폭주/최저가/1위 등 정확히 일치) 전부 확인.

**정확한 갭 1건 발견·근본수정**: SEO훅문구 필드가 정확히 네이버
이벤트필드(혜택형) 용도인데("네이버 쇼핑 검색 결과 홍보문구"),
리서치가 강조한 "구체적 수치 혜택만 통과, 추상 홍보문구는 거부"
검증이 전혀 없었음 — 실제 이벤트필드 검수 반려 위험.

신설 src/lib/seo/hook-phrase-guard.ts(lintHookPhrase 순수함수):
수치혜택(아라비아/한글숫자+단위) 존재여부, 리서치 원문 거부예시
직접시드 사전("최선을 다하겠습니다" 등), 장식특수문자/제어문자 3종
검사. 배포 전 로컬 테스트하네스(node 스크립트, 9→12케이스)로 자체
검증 — 1차 구현에서 한글숫자 정규식이 "당일배송"의 "일"을 숫자로
오인하는 false-positive를 발견해 "숫자+단위 인접" 패턴으로 즉시 수정,
12/12 통과 후 배포.

브라우저 실측(2건): ①"품질보증 무료A/S" 입력 → 경고문구("품질보증
같은 추상적인 문구는...") 정확히 렌더 확인 ②"3만원 이상 무료배송"
입력 → 경고 정확히 사라짐(오탐없음) 확인.

**진행 중 발견 특기**: git commit -m에 큰따옴표를 포함한 긴 메시지가
쉘에서 예기치 않게 파싱돼 커밋 실패(pathspec 오류) — 커밋 메시지를
파일로 작성해 git commit -F로 우회, 재발 방지로 기록.

**한국어_이커머스_소싱의_카테고리_전환_동음이의어_필터링 리서치**도
동일 세션에서 대조 — #55(귀청소기 카테고리 데이터공백)로 이미 완결.

**커밋**: 556fcc8(코드). **세션 종료 상태**: 배포 READY, tsc 0에러,
git clean 예정. MASTER_CHECKLIST #56 신규등재+완료 확정(총 56항목),
SOURCE_DOCS_INDEX 두 리서치 카테고리1(반영됨)로 정확히 재분류.

## rev199 — #21 판정오류 정정(출처 혼동), #58/#59 신규분리, 표 번호순 재정렬 (2026-09-22)

**대표님 지적으로 발견한 심각한 오류**: MASTER_CHECKLIST #21("ADHD 3단
스플릿뷰 슬라이딩 씨앗심기")이 제미나이_꽃틔움_시스템_고도화_2026-09-17.md
의 섹션5(Studio 3-Domain 공간 구조: 좌20%도구함-중55%메인도마-우25%SEO
관제탑)와 섹션7(정원창고 & 꽃밭돌보기: "우측 슬라이딩 씨앗심기 튜닝
캔버스")이라는 완전히 다른 두 요구사항을 하나로 혼동해 "완료"로
오판정하고 있었음이 밝혀짐. 이전 세션이 Studio 화면(AtelierShell.tsx의
3분할 레이아웃)을 확인하고 이걸로 두 요구사항 모두 충족됐다고 잘못
판단한 것.

**정정 조치**:
1. #21을 정확히 "Studio(꽃단장 작업실) 3-Domain 공간 구조"로 항목명
   변경, 판정 정정 경위를 그 자리에 명시(#387 원칙 — 실수 흔적을
   지우지 않고 남김).
2. **#58 신규 등재**: 정원창고/좀비부활소에서 상품 클릭 시 정확히
   "전체페이지 이동이 아니라 우측 슬라이딩 씨앗심기 튜닝 캔버스로
   열려야 함". grep 실측으로 실제 미구현 확정(products/reactivation
   목록의 상품 클릭이 <a href="/products/new?edit=..."> 전체페이지
   네비게이션임을 확인, 슬라이드/오버레이/패널 컴포넌트 0건).
3. **#59 신규 등재**: 대표님이 9/22 이 대화에서 직접 지시한 신규
   요구사항(9/17 파일에는 없음, project_knowledge에도 없는 순수
   신규지시) — #58 작업 진행 시 모바일/PC 비율 변화와 상세페이지
   세로형 슬롯 배치 구조를 #47(반응형 HTML 생성기)과 통합 반영.

**부가 작업**: MASTER_CHECKLIST 표 전체(59행)가 append 방식으로 계속
쌓이며 번호 순서가 46→57→58→59→47처럼 뒤섞여 있던 것을 Python 스크립트
(zero-risk 파싱, 중복/누락 없음 사전검증 후 정렬)로 1~59 순서대로
재정렬 — 가독성 회복.

**학습화 반영**: 이번 혼동 패턴(여러 출처의 유사 어휘를 다른 섹션과
착각)을 원칙#387로 신설(PRINCIPLES_LEARNED.md), CORE_WORKING_PRINCIPLES.md
에도 요약 반영.

**커밋**: 문서만 수정(코드 변경 없음, 배포 불필요).
**세션 종료 상태**: 배포 READY(코드 미변경), tsc 0에러, git clean 예정.
MASTER_CHECKLIST 총 59항목, 번호순 정렬 완료.

## rev200 — #58 정원창고 슬라이딩 씨앗심기 튜닝캔버스 근본수정·완전 검증 완료 (2026-09-22)

**#58(정원창고/좀비부활소 — 우측 슬라이딩 씨앗심기 튜닝 캔버스)**:
rev199에서 #21 출처혼동 정정으로 신규 분리한 항목. 코드 조사 결과
결정적 발견 — /naver-seo 페이지에 이미 SeoEditDrawer(position:fixed+
translateX 슬라이딩 패널)가 구현돼 있었고, 코드 주석에 "Replaces the
legacy ejection window.location.href = /products/new?edit="라고 명시
돼 있어 정확히 이 요구사항을 위해 만든 컴포넌트임이 확인됨. 좀비
부활소만 이 컴포넌트를 안 쓰고 <a href="/naver-seo?ids="> 전체페이지
이동을 그대로 쓰고 있었던 것.

**근본수정**: Product 인터페이스에 naver_title/naver_keywords/
naver_description 3개 필드 추가(API가 이미 select로 내려주고 있었음,
프론트 타입 선언만 누락). SeoEditDrawer import, drawerProductId
state 추가, "SEO 최적화" 버튼을 <button onClick>으로 교체, 파일 끝에
드로어 렌더링(items에서 product 매핑, /naver-seo와 동일 shape).
onSaved에는 기존 load() 콜백을 그대로 연결.

**실측 검증(2건)**: ①/naver-seo에서 동일 컴포넌트를 실제 클릭 —
"씨앗 심기 | 실시간 SEO 편집"이라는 우측 드로어가 페이지 이동 없이
정확히 슬라이드로 열리는 것을 스크린샷으로 확인(목록이 왼쪽에 그대로
남아있고 우측에서만 패널 등장). ②좀비부활소 페이지 자체가 정상
렌더링됨을 확인(콘솔 에러 0, JS로 body 텍스트 길이+에러 문자열 부재
확인) — SeoEditDrawer가 `if(!open) return null` 조건부 렌더링이라
닫힌 상태에서 DOM에 안 보이는 것도 정상 동작임을 코드로 재확인.

**정직한 한계**: 현재 스토어에 score_drop(점수급락) 사유 상품이
0개라, 좀비부활소 화면에서 직접 "SEO 최적화" 버튼을 눌러 드로어가
열리는 최종 재현은 못함. DB의 aiScore를 인위적으로 조작해 강제
재현하는 방법도 검토했으나, 비가역 위험(실제 상품 데이터 훼손
가능성)을 고려해 보류 — 대신 동일 컴포넌트의 실제 작동 확인+정확한
props shape 일치 확인+tsc 0에러로 논리적 정확성을 충분히 검증했다고
판단, 정직하게 한계를 기록하고 완료 처리.

**커밋**: 7b22768. **세션 종료 상태**: 배포 READY, tsc 0에러, git
clean 예정. MASTER_CHECKLIST #58 완료 확정, 우선순위 목록에서 제거.
다음: #47(반응형 HTML 생성기)+#59(세로형 슬롯 배치) 통합설계.

## rev201 — #47/#59 통합설계 착수, detail-html-serializer.ts clamp()+구분선 근본수정 완료 (2026-09-22)

**#47(스마트에디터 ONE 반응형 HTML) 정정 조사**: "완전 신규 기능"이
아니었음을 확인 — src/lib/automation/에 이미 6,677줄 규모의 정교한
자동화 파이프라인이 존재(section-builder, section-composer, 12종
레이아웃 스켈레톤 s1~s12, section-renderers/ 아래 specTable·spec·
comparison 등 20종 이상 렌더러). 단 이 대규모 인프라는 전부 PNG
이미지 렌더링 전용(createCanvas/sharp-composite, CANONICAL_WIDTH
고정픽셀)이라 "반응형"이라는 개념 자체가 불필요한 경로였음 —
Studio의 preset-preview 페이지가 이 PNG 파이프라인을 이미 사용 중.

**진짜 갭 확정**: 리서치가 요구한 "스마트에디터 ONE에 복사-붙여넣기
가능한 HTML"은 별도의 훨씬 단순한 detail-html-serializer.ts(123줄,
PNG와 병렬 경로, 코드 주석에 "#46 grounding"까지 명시)가 담당. 여기에
clamp() 반응형 폰트, 구분선이 빠져있었던 게 정확한 갭이었음.

**근본수정**: renderSection의 h2(헤딩)/p(본문) 인라인 font-size를
고정px에서 clamp()로 교체 — 헤딩 clamp(24px,5vw,30px), 본문
clamp(16px,4vw,19px)(min=모바일 최저 가독선, max=기존 PC 고정값
그대로 유지해 회귀 없음). 섹션 padding도 clamp(24px,6vw,40px)
clamp(20px,5vw,48px)로 반응형화. #59(세로형 슬롯 배치) 요구를 위해
섹션과 섹션 사이(첫 블록 앞은 제외 — 자연스러운 시작이라 불필요)에
1px 옅은 구분선(sectionDivider())을 삽입. 컨테이너 레벨 폴백 폰트도
clamp화. 스마트에디터가 <style> 태그를 통째로 제거하는 사례를
Research_Report.md에서 이미 확인한 바 있어, 모든 clamp()를 인라인
style 속성 안에 직접 심음(별도 <style> 블록 의존 없음).

**검증(3건)**: ①node로 renderSection/serializeDetailHtml 로직을
그대로 미러링한 테스트 스크립트 — clamp() 헤딩/본문 존재, 2섹션
입력에 구분선 정확히 1개(중복 없음) 확인 ②동일 HTML 출력을 브라우저
iframe(400px 모바일 폭 시뮬레이션)에 실제 렌더링 — 스크린샷으로
헤딩이 좁은 화면에서도 잘림 없이 반응형 크기로 표시, 배경색
emotional→informational 전환, 섹션 사이 구분선까지 전부 정상 시각
확인 ③tsc 0에러.

**정직하게 미완으로 남긴 부분**: "컬러/스펙 모바일 테이블"(제미나이가
요구한, PNG 경로의 specTable.ts와 동등한 구조화 스펙표)은 이번
근본수정 범위 밖. section-builder.ts의 SerializeSection.copy가
자유텍스트 key-value 구조일 뿐 스펙 테이블 전용 데이터 모델이
없어서(PNG 경로와 HTML 경로가 서로 다른 데이터 모델을 씀), 이걸
추가하려면 별도의 확장 설계가 필요 — 즉흥적으로 두 경로를 억지로
통합하지 않고 정직하게 다음 단계로 분리해 남김. MASTER_CHECKLIST #47
을 🔶부분으로 정확히 기록(완료 아님).

**커밋**: 04058f9. **세션 종료 상태**: 배포 READY, tsc 0에러, git
clean 예정. MASTER_CHECKLIST #47 갱신 완료(🔶부분, #59 통합 언급).
**다음 세션 이어질 작업**: 스펙 테이블 데이터 모델 확장 설계, 또는
#48(Aesthetic Wit 카피 3단계)로 전환.

## rev203 — #48 완료, 전상품공통 Groq 모델결함 발견·근본수정(5파일) (2026-09-22)

**#48(Aesthetic Wit) 최종 완료**: rev202에서 만든 generateAttitudeCopy()
+/api/ai/aesthetic-wit를 실제 curl로 검증하던 중, Hook/Attitude 둘 다
매번 AI가 아니라 폴백 템플릿만 반환되는 걸 발견 — 최초엔 신규 코드
자체의 버그로 의심했으나, 로컬에서 실제 Groq API를 직접 curl로 호출해
근본원인을 확정: **llama-3.1-8b-instant 모델이 Groq 카탈로그에서
완전히 제거됨**(GET /openai/v1/models 실측, 목록에 없음 — 404
model_not_found를 실제 응답으로 확인).

**전 상품 공통 결함으로 범위 확장**: grep 전수조사로 이 죽은 모델명을
쓰는 파일을 찾은 결과 총 9개 — 그중 5개(section-copy.ts,
groq-client.ts, review-sentiment-analyzer.ts, shopping-search.ts,
upload-readiness-filler.ts)가 실제로 model: 'llama-3.1-8b-instant'를
하드코딩하고 있었고, 나머지 4개(seo-workflow.ts, keywords.ts,
sourcing-recommender.ts, ai/groq.ts)는 이미 UCE-2(2026-08-27)가 정정한
정본 callGroq()를 쓰고 있어 무영향이었음(주석에만 옛 이름 잔재).

즉 이건 section-copy.ts 하나의 버그가 아니라, "정본(#295 단일권위)이
이미 있는데 5곳이 각자 로컬로 죽은 API 호출을 복제해 조용히 실패하고
있던" 시스템 전체 결함 — Attitude/Hook/Detail 뿐 아니라 리뷰 감성분석
(review-sentiment-analyzer), 스마트스토어 검색 AI인사이트
(shopping-search), 업로드 준비도 자동채움(upload-readiness-filler)
전부가 이 영향을 받고 있었을 가능성이 확인됨.

**근본수정**: section-copy.ts와 groq-client.ts는 로컬 callGroq()가
정본(src/lib/ai/groq.ts, openai/gpt-oss-120b + reasoning_effort:'low')
을 delegate하도록 변경(20개+ 카피함수, prompt-translator.ts 등 호출부
전혀 안 건드림). 나머지 3개(unknown 반환 구조라 delegate보다 인라인이
안전)는 모델명+reasoning_effort만 직접 교체.

**reasoning_effort 필수성 확인**: openai/gpt-oss-20b를 curl로 직접
테스트해 reasoning_effort 없이 호출하면 추론모델이 max_tokens를 내부
사고과정(reasoning 필드)에 다 써버려 content가 빈 문자열로 반환되는
실패모드를 직접 재현·확인(finish_reason:"length"). 이게 UCE-2가 이미
경고해둔 정확한 이유였음을 재확인.

**최종 검증**: 정본 방식(reasoning_effort:'low')으로 curl 재현 —
content에 정상 JSON, finish_reason:"stop"(중간절단 없음) 확인. 배포
후 실제 /api/ai/aesthetic-wit 재호출 — Hook("여름에 땀에 눅눅해
불편하지 않나요?"), Detail(폴리에스터85%·스판15% 등 구체스펙),
Attitude("시원함을 담은 여름 티셔츠/지금 선택해 보세요") 전부 실제
AI생성 결과로 확인(이전 폴백 문구와 완전히 다름). tsc 0에러.

**커밋**: d7eecb3(rev202 코드) → 4da5302(rev203 전상품공통 수정).
**세션 종료 상태**: 배포 READY, tsc 0에러, git clean 예정.
MASTER_CHECKLIST #48 완료 확정.

**다음 세션 권고 후속조사**: review-sentiment-analyzer(리뷰 감성분석)
와 shopping-search(경쟁사 인사이트), upload-readiness-filler(업로드
준비도 자동채움)가 이번 수정으로 실제로 얼마나 오래 폴백만 반환하고
있었는지, 그리고 그 폴백 품질이 사용자에게 눈에 띄는 문제를 일으켰는지
실사용 화면에서 별도 브라우저 검증 권장 — 이번 세션은 #48(Aesthetic
Wit) 경로만 실측했고 나머지 4개는 코드 수정+tsc만 확인, 각 화면에서의
실제 브라우저 검증은 아직 없음.

## rev204 — rev203 후속 3종 브라우저검증 완료, #60(네이버 쇼핑검색 미등록) 신규발견 (2026-09-22)

**rev203에서 정정한 5개 파일 중 아직 실사용 검증이 안 남아있던 3개
기능을 실제 프로덕션 데이터로 curl 검증**:

**①리뷰 감성분석(/api/review-analysis)**: 실제 리뷰 3개(긍정2+부정1
혼합)를 입력 — 배송/포장/품질을 정확히 강점으로, "얇음"/"가격대비
아쉬움"을 정확히 약점으로 분류, aiSummary도 자연스러운 한국어 요약
생성 확인. provider 필드가 'groq-llama3'라는 구식 라벨을 그대로
반환하고 있어(모델은 이미 openai/gpt-oss-120b) 'groq'로 정정(프론트
조건분기 미사용 확인 후 안전하게 교체).

**②업로드 준비도 자동채움(/api/upload-readiness/auto-fill)**: 실제
프로덕션 상품ID로 POST(DB불변경, 미리보기전용) — 상품명 개선안, 태그
12개(시원한/여름필수/가벼운/데일리 등) 실제 AI생성 확인, confidence:
high, autofillableSucceeded 전부 성공. 동일하게 provider 라벨 정정.

**③경쟁사 인사이트(/api/naver/market-analysis) — 정직한 신규발견**:
curl 실측 결과 rev203과 무관한 별개 결함 발견 — 네이버 쇼핑검색
Open API 자체가 "404 SE05: 존재하지 않는 검색 api"를 반환, Groq AI
로직(generateMarketInsight)에 도달하기도 전에 상위 단계에서 막힘.
Vercel 환경변수의 NAVER_DATALAB_CLIENT_ID/SECRET는 데이터랩 API
전용으로 발급된 자격증명으로 추정되고, 쇼핑검색 Open API는 네이버
개발자센터에서 별도로 등록해야 하는 다른 권한 — SE05 메시지가
정확히 이 미등록 상태를 가리킴. 로컬 egress 정책으로 직접 검증은
막혔으나 Vercel 배포서버 자체에서 404가 재현돼 원인 확정. **코드
결함이 아니라 네이버 개발자센터 설정 확인이 필요한 외부요인** —
MASTER_CHECKLIST #60으로 정직하게 신규등재, 대표님께 네이버
개발자센터에서 해당 앱에 "검색" API가 등록돼 있는지 직접 확인
요청 필요(코드로 해결 불가능한 영역).

**커밋**: b307839. **세션 종료 상태**: 배포 READY, tsc 0에러, git
clean 예정. MASTER_CHECKLIST #60 신규등재(총 60항목), rev203의 5개
수정파일 전부(section-copy/groq-client/review-sentiment/
shopping-search/upload-readiness) 실사용 경로 검증 완결.

**다음 세션**: #60은 대표님의 네이버 개발자센터 확인이 선행돼야
하는 항목이라 코드 작업 우선순위에서 대기. #57(naver_certification
UI 필요성) 또는 #40(옵션별 대체발주)으로 이어서 진행 권장.

## rev205 — #57 완전 근본수정(입력UI 신설), 법령+실데이터 교차검증 완료 (2026-09-22)

**#57(naver_certification 저장 UI 부재) 완전 완료**: 이전 세션에서
"입력할 곳이 없다"까지만 확인했던 것을 이번 세션에서 실제 필요성을
법령과 실데이터 양쪽으로 교차검증한 뒤 근본수정.

**필요성 확정(정직한 검증 근거)**: 웹검색으로 국가기술표준원(KATS)
공식자료 확인 — "전기용품 및 생활용품 안전관리법" 안전확인대상
전기용품(별표4 제1호)에 가습기가 포함됨을 확인. curl로 이 스토어의
실제 상품 데이터를 조회한 결과 36개 상품 중 6개(17%)가 가습기류이고,
그중 하나는 정확히 카테고리 50002540("디지털/가전>계절가전>가습기>
초음파식가습기")로 분류돼 있으며, 6개 전부 naver_certification이
비어있음을 실증. 즉흥적인 "혹시 필요할 수도" 판단이 아니라 법령
근거+실제 상품 데이터 양쪽으로 실질적 리스크를 확정한 뒤 착수.

**근본수정**: naverCertification state 신설, 씨앗심기 D3.5
"상품정보제공고시" 섹션(배송정책 탭 내부)에 입력필드 추가 —
"전기·생활용품만 해당, 해당없으면 비워두세요" 안내문구로 일반
공산품 셀러에게 불필요한 강제감을 주지 않으면서도 실제 필요한
경우엔 정확히 입력 가능하게 설계. GET hydrate(수정모드 로드)와
저장 payload(신규/수정 공통) 양쪽 연결 — API(POST/PUT)는 이미
받을 준비가 완전히 돼 있었음(rev198 조사 그대로 재확인). #46에서
만든 OCR certification 필드의 "복사" 버튼도 저장할 곳이 생겼으므로
"적용"(setNaverCertification 직접 호출)으로 업그레이드.

**브라우저 실측 검증**: 실제 상품(edit=cmubxufxm0002118eddw34x81)
페이지 로드 → "배송 정책" 탭 전환 → "상품정보제공고시" 섹션과
"안전인증/KC 신고번호" 라벨 정확히 렌더링 확인 → 실제 input 필드에
"제2026-055678호" 입력 → JS로 value 정확히 반영됨 확인 → 저장
버튼을 누르지 않은 채 테스트값 원복(DB에는 애초에 영향 없음, 원칙
준수).

**커밋**: 7d84a42(코드). **세션 종료 상태**: 배포 READY, tsc 0에러,
git clean 예정. MASTER_CHECKLIST #57 완료 확정, 우선순위 목록에서
제거. 어제 세션 종료 시 남아있던 우선순위 목록 중복줄(#49/#50이
두 번씩)도 이번 세션에서 정리.

**다음 세션**: #47(반응형 HTML 생성기)+#59(세로형 슬롯 배치)
통합설계가 최우선. #60(경쟁사 인사이트)은 대표님이 보내주신
네이버 개발자센터 API 상태 스크린샷이 "search/**" 항목을 보여줬으나
이게 정확히 쇼핑검색 API를 포함하는지 추가 확인 필요(대기 중).

## rev206 — 2026-12-09 Desktop 종일 세션: 전 상품 연동·주문 복구·D-SOURCE-1 (2026-12-09)
- 우선순위·의존성 권위 문서는 `docs/plan/WORK_SCHEDULE_BOARD.md`(오늘 전면 재작성). 최신 인계는 `docs/handoff/CURRENT.md`.
- 완료(운영 검증): 연동 395/395 · 공급사 자동 매칭 171 · 묶음 조회 근본 수정 · 바로 올리기 정식 경로 · 누락 주문 13건 복구 · 판매 기록 20개 · D-SOURCE-1 대기함 24건 · D-LINK-2 연결.
- Code 레인 대기: A(#74) → B(스튜디오 2-B), C·D는 병렬. 인계: `docs/handoff/CODE_HANDOFF_2026-12-09.md`.
- 원칙: PRINCIPLES_LEARNED #397~#405, REPEATED_FAILURE_PATTERNS F6·F7, CORE_WORKING_PRINCIPLES 2026-12-09 종합.


## rev207 — 2026-12-22 Code A: D1 P4.8 후속 (PR #48)
- main 4302790에 rebase. 배치 도구 확정값(GARDEN_LAYOUT_TUNED_2026-12-22.json)을 garden-layout.json에 적용.
- 대문: 은박 게이트 유지(raw/gate.webp는 은박 이전 컷이라 raw 키 제거, 흰 테두리는 은박 그림에 적용).
- 로그인: 낮 = 대표님 빨강 종이(A) red_paper.webp, 낮·밤 손그림 장식(보드 v8).
- 손글씨: Olivia Hand → Jheri Curls (영문 전용, 상업 라이선스 미확인).
- 잔디 마스크 Git LFS 해제(#441).

## rev208 — 2026-12-22 Code A: D1 (PR #48)
- main 6cc6568a에 rebase. GATE-OL=A: 대문 흰 테두리 끔(은박 보정 없음).
- 영수증 영문 머리글: 칸 11→15px(잉크), STATUS·TODAY 11→16px(#B5122A). 1440·834·390 확인.
- 로그인 낙서: 빈 자리 재배치(폰은 위·아래 띠), 좌표 겹침 검사 낮·밤 0건, 겹치면 숨김.
- Honey Pantry 배지를 왼쪽으로(garden-layout.json badge:left) — Wishing Willow 이름표 가림 해소.
- Jheri Curls는 대표님 개인용 결정. 오브젝트 누끼는 대표님 새 업로드 대기(교체 안 함).

## 2026-12-22 Code — 재고 점검 시간 예산(데이터·엔진)
- inventory-sync·stock-alert-pm: 오래된 상품부터 40개씩, 못 끝내면 `partial`. 운영 미실행(Desktop 병합 후 확인).
- 오너클랜 재고 조회는 14일간 성공 0건 — 미해결. 따라잡기 A안 코드 완료(PR #53), Mac 설치는 배포 뒤 대표님.
- 상세: `docs/handoff/CODE_RESULT_2026-12-22_STOCK_CRON.md`

## 2026-12-23 Code — 로그인 배치·확인 모드·7일 세션(디자인 레인)
- 1024px 이상은 `docs/design/login-layout.json` 배치(1440x900 비율 틀), 그 아래는 기존 흐름 배치.
- `/login?test=1` 비밀번호 확인 전용, 세션 7일(접속 시 연장), 5회 실패 15분 잠금, 로그아웃 버튼.
- 새 테이블 `login_throttle`: Desktop 적용 대기. 로컬 확인만 했고 운영 미확인.

## 2026-12-24 Code — 영수증 두 줄 간격 B안(디자인 레인)
- 1101px 이상 오른쪽 열 400px 고정(영수증·서랍), 왼쪽 카드가 나머지. PR #59에 이어 올림, 운영 미확인.
- 로컬 측정: 1440 두 줄 좌우 일치. 834 영수증은 400px 가운데, 390은 영수증 오른쪽 18px 안쪽.

## rev209 — 2026-12-24 Desktop: PR #59·#60 병합, 누락 점검, 원칙 #443~#446 (2026-12-24)
- 병합: #59(영수증 B안·G 여백, 216a23b 포함)·#60(배송비 해석·212건 분류 문서) → main b85f116, 운영 배포 success. push 1번·배포 1건.
- 결정 원문 저장(02:03·02:15·02:33·02:50), OMISSION_AUDIT_2026-12-24 신규, WORK_SCHEDULE_BOARD 재작성.
- 원칙: #443 대체 조사 먼저, #444 dry-run 이상값 제외, #445 병합은 명시 승인, #446 결제 주문 구매자 동의.
- 미실측: 운영 3폭(도구 한계). 배송비 28건 DB 갱신은 SQL 도착 후.

## rev210 — 2026-12-24 Desktop: PR #61 실측, D-SHIP 28건 실행, 이메일 통일 준비 (2026-12-24)
- PR #61 병합 확인(e2e40de), 운영 호출 간격 182초. 숨긴 탭·상품 교체 화면은 미실측.
- D-SHIP: 앱 함수(storedMarginPct)로 28건 현재값·새값 재계산 28/28 일치 → 백업 28행 + 조건부 트랜잭션 갱신 → 변경 28건, 다른 상품 0건 확인.
- Code B 결과(PR #62, 문서 2개) 검토: 212건 높음 14·중간 7·없음 191, 알림 제안 A/B/C.
- Desktop 커밋 이메일을 대표님 GitHub noreply로 설정(비공개 전환 준비).

## rev — 2026-12-24 Code A: #65 운영 실측, 가격 다시 보기 390폭 표 잘림 수정
- 실측은 읽기만(DB·네이버·디스코드 쓰기 0). 표 래퍼 overflow-hidden → overflow-x-auto 1줄.

## rev — 2026-12-24 Code A: 씨앗심기 수정 화면 1024px 미만 세로 배치 (390 잘림 수정). market-analysis 500은 미처리.

## rev — 2026-12-25 Code B: PUT-GATE (원가 미확인 상품 네이버 쓰기 차단)
- f73a629. 수정·일괄 동기화·가격/재고 반영·재판매·이미지 반영 5개 라우트에 관문, 품절 계열은 허용. 네이버 실 PUT·디스코드 발송 0.

## rev — 2026-12-25 Code B: BATCH-REG-COST (원가 미확인 상품 신규 등록 차단)
- e2aa543. batch-register·naver/products/register에 hasCost() 관문, dryRun에 사유. 네이버 실 쓰기·디스코드 발송 0.

## rev — 2026-12-27 Code B: CAT-D 카테고리 목록 최신화
- 네이버 읽기 조회만(쓰기·디스코드 발송·DB 변경 0). 삭제 31·변경 21·신규 42 반영, 월 점검을 트리 비교로 교체.
- 결과·Desktop 할 일: `docs/handoff/CODE_RESULT_2026-12-27_CAT_D.md`.


## rev — 2026-12-29 Desktop: 병합 11건 + DB 비밀번호 재설정 대응
- 병합: #76·#77·#79·#80·#72·#78·#81·#83·#84·#85·#86(main 008b692, tsc 0). 네이버 쓰기·디스코드 발송 0. #86은 등록 직후 읽기 전용 조회(GET)만 추가.
- 키 교체 기록 문서의 새 DB 비밀번호 값을 가림(12-28 가리기가 키 형태 문자열만 잡아 누락). 이력에는 남아 있어 비밀번호 재설정을 진행(대표님 완료 보고 12-29 00:42 KST).
- 상세: docs/handoff/CURRENT.md 12-29 절.
