# CODE RESULT — 2026-12-10 · E '네이버 상품 가져오기' 매일 자동화

- 커밋: `21beda1` (브랜치 `claude/kkotteueum-code-handoff-fa5062`, push 안 함)
- 수정 파일(write set 그대로):
  - 신규 `src/lib/products/import-naver.ts` — 기존 import 로직을 **그대로 옮김**(`importNaverProducts`) + 일일 동기화(`listStoreOrigins`, `runDailyNaverImport`)
  - `src/app/api/products/import/route.ts` — POST 핸들러만 남기고 공용 함수 호출(응답 형식 동일)
  - `src/app/api/cron/daily/route.ts` — 0.5단계 추가(새 크론 없음)

## 동작
1. 네이버 상품 목록 전수 조회: `POST /v1/products/search`(읽기), 삭제를 뺀 모든 상태(SALE·OUTOFSTOCK·SUSPENSION·CLOSE·PROHIBITION·WAIT·UNADMISSION·REJECTION), 100개씩 → 395개는 4번 호출.
2. 앱에 없는 원상품번호만 기존 import 로직으로 처리(판매자상품코드 = 앱 SKU / 공급사 상품번호면 기존 초안에 연결, 아니면 새로 생성). 한 번 실행에 최대 25개, 시간 예산 15초. 남은 건 다음 날 처리(`importRemaining`).
3. 미아 표시: 앱에 연결돼 있는데 목록에 없으면 `naver_status_type='DELETED'`(기존 컬럼). 다시 나타나면 목록의 실제 상태로 복구.
4. 응답 `results.naverImport`에는 늘어난 건수를 담음(#398): `listed, newFound, imported, linked, failed, importRemaining, markedDeleted, restored, orphanSkippedReason`.

## 안전장치
- 미아 표시는 목록이 **완전할 때만**(받은 상품 수 ≥ 네이버 totalElements). 한 페이지라도 실패하거나 시간이 넘치면 표시하지 않음.
- 한 번에 연결 상품의 10%(최소 10개)보다 많이 표시하게 되면 응답 이상으로 보고 **아무것도 표시하지 않음**.
- 상품당 네이버 GET 루프 없음(12-10 타임아웃 원인 회피). 신규 상품에만 GET 1회.
- 네이버 쓰기 0. 앱 DB만 변경. 스토어 삭제를 앱에 반영하는 것은 #409 예외(허용)에 해당.

## 검증 (Code)
- `npx tsc --noEmit` → 0.
- 실측(읽기 전용): 상태값 8개 모두 허용, `totalElements` 395, 4페이지 확인(#406 원시 응답 확인).
- `runDailyNaverImport({dryRun:true})` 로컬 실행: listed 395 · listComplete true · newFound 0 · 미아 0 · 복구 0 · 4.5초. DB 변경 없음.
- 환경변수 파싱이 잘못돼 첫 시도에서 네이버 인증이 실패했을 때도 결과는 `orphanSkippedReason: store list empty or unreadable`로 나와 아무것도 표시하지 않음(안전장치 동작 확인).
- 수동 가져오기 API: 이미 연결된 번호 → `skipped: 이미 연동됨`, 빈 목록 → 400. 분리 전과 같은 응답.
- **크론은 수동 실행하지 않음**(금지). 첫 실제 실행은 다음 정기 크론(08:00 KST).

## Desktop 확인 요청
- 다음 정기 크론 후 `cron/daily` 응답이나 로그에서 `naverImport` 확인(기대: listed 395 전후, 신규·미아 0이거나 실제 추가·삭제 건수).
- 스토어센터에서 새로 올린 상품이 있으면 다음 날 앱에 생기거나 초안에 연결되는지 확인.
- 크론 전체 실행 시간(60초 한도) 확인.

## 다음
- I(같은 파일 `cron/daily`): 0단계 자동 품절(PUT) 코드 제거. 이어서 진행 예정.
