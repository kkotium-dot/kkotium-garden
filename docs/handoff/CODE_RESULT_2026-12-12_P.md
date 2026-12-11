# CODE RESULT — 2026-12-12 · P 오너클랜 상품 꿀통에 담기

- 기준: `CODE_HANDOFF_2026-12-10.md` §1-E P. URL 형식은 대표님 예시 전이라 **상품코드 입력만** 지원
- tsc 0 · 스토어 쓰기 없음 · 비밀값 출력 없음

## 바뀐 것
- 신규 `src/lib/sources/url-resolver.ts` (+ `url-resolver.test.ts` 통과)
  - `resolveSourceInput`: 입력 → `{platform, productNo}`
    - 도매꾹·도매매: 예전 규칙 그대로(`/s/번호`, `?uid=`·`?no=`, 숫자 6~10자리)
    - 오너클랜: `W` + 영문·숫자 6자리(예 WFOGZEH, 소문자도 받음)
    - ownerclan.com URL → "지금은 상품코드로 넣어 주세요" (형식 확정 전 추측 안 함)
  - `sourceRefFromUrl`: 저장된 출처 URL에서 플랫폼·코드 꺼내기 (오너클랜은 어댑터가 만드는 `…view.php?selfcode=W…`)
  - `standardSellerCode`: D-CODE-1 `OWC_<코드>`
- 꿀통 단건 `/api/crawler/domemae`: 해석기 → `getAdapter(platform).getItemDetail`
  - 응답에 `platform` 추가
  - 오너클랜 오류는 "오너클랜 조회 실패 (종류): 사유"로 표시(N3 진단 태그 포함)
  - 도매매 전용 '채널 외 상품' 경고는 오너클랜에서 끔
  - 오너클랜 공급사 연결: 판매자 id(`owc:<vendorKey>`) → 없으면 같은 이름이면서 id가 빈 공급사에 id 연결. **새 공급사는 만들지 않음**(저장 뒤 재고 점검의 자동 배정 H가 처리)
- 꿀통 대량 `/api/crawler/stream`: 같은 해석기. 오너클랜은 한 번에 하나씩 1.2초 간격(동시 호출은 막힘 실측). 오너클랜만 있으면 도매꾹 API 키를 요구하지 않음. crawl_logs.url에는 오너클랜 상품 URL 저장
- `/api/crawl`: 화면에서 안 쓰는 옛 사본(옛 옵션 파서 포함)이라 `/api/crawler/stream`을 그대로 가리키게 함
- 상품 생성 `POST /api/products`: `crawlSourceUrl` 주소로 플랫폼 판별 → `supplier_platform_code` 저장. 오너클랜이면 `sellerProductCode`(네이버로 나가는 판매자관리코드) 기본값 `OWC_<코드>`(이미 누가 쓰고 있으면 비움)
- 대량 등록 `/api/crawl/batch-register`: 저장된 URL로 `supplier_platform_code`·`supplier_product_code` 채움, 오너클랜이면 `OWC_<코드>`·제조사 '오너클랜 공급사'
  - 참고: 이 경로는 예전엔 도매꾹 상품도 `supplier_product_code`를 안 넣어서 재고 점검에 안 잡혔음 → 이제 넣음
- 꿀통 화면: 단건·대량 입력칸 안내에 오너클랜 상품코드 추가, 대량 입력이 W코드를 받음
- `ownerclan-adapter.ts` getItemDetail: 타임아웃 15초 → 30초 (대표님이 한 건씩 누르는 조회. 실측 15초 초과가 잦았음). 묶음 재고 조회는 15초 그대로. getItemDetail을 쓰는 크론 없음 확인(readOptionStock은 호출처 0)
- 매핑: 이미지(큰 사이즈)·옵션(이름·옵션별 재고·추가금)·배송비·원산지·공급사명은 오너클랜 응답 그대로. 카테고리·설명은 응답에 없어 비워 둠(꾸며내지 않음)

## 실측 (로컬 dev → 운영 DB·오너클랜 운영 API)
- 단건 API `wfogzeh`: 반려동물 메쉬 얼굴망사, 공급가 3,620 · 이미지 4 · 옵션 4(옐로우 2p 9999개 …) · 재고 39,996 · 배송비 3,000 · 씨엔에스글로벌(owc:2010027975) · 중국 · 판매중 · platform OWC (15초)
- 공급사 연결: 처음엔 `/api/suppliers?domeggookSellerId=owc:2010027975` 결과 0 → 담기 후 씨엔에스글로벌 1건(판매자 id 연결됨 — **운영 공급사 행 1개 변경, 의도된 동작**)
- 대량 스트림: `WFPK5M7` 성공(코튼 베개, 12,600), 오너클랜 URL·`abc`는 이유와 함께 거절
- 생성 시뮬레이션(씨앗심기 저장과 같은 본문): supplier_platform_code OWC · supplier_product_code WFOGZEH · sellerProductCode **OWC_WFOGZEH** · SKU OWC-CNSG-WFOGZEH
- 화면: 단건 탭에서 WFOGZEH 불러오기 → 결과 카드 표시(스크린샷). 그 뒤 두 번은 오너클랜 15초 타임아웃 → 오류 문구가 화면에 그대로 보임 → 30초로 늘림 → API 재확인 성공·경고 0
- 테스트 데이터: 테스트 상품 1·crawl_logs 오너클랜 행 전부 삭제, crawl_logs 56건(시작과 같음), ZZ_TEST 상품 0

## 남은 것
- 오너클랜 상품 URL 형식: 대표님 실제 URL 예시 받으면 해석기에 추가(한 곳만 고치면 됨)
- 씨앗심기에서 끝까지 저장하는 화면 실측은 Desktop(운영)에서: 오너클랜 코드 담기 → 씨앗심기 → 공급사 '씨엔에스글로벌' 자동 선택·판매자관리코드 확인
- 대량 등록(batch-register)은 공급사를 `supplier.findFirst()`(아무 공급사)로 넣는 예전 동작이 그대로라, 자동 배정(H)이 대기용 공급사만 고치므로 못 고침 → 별도 확인 필요
