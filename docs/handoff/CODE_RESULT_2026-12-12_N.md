# CODE RESULT — 2026-12-12 · N 오너클랜 운영 실패: 오류 기록 + 진단 라우트

- 커밋: `1f282e1` (브랜치 `claude/ownerclan-operations-search-129ba5`, main `d915c9a` 기준, push 안 함)
- 기준: `CODE_HANDOFF_2026-12-10.md` §1-C N

## 근본 원인 후보를 가리던 곳 (전수)
| 위치 | 전 | 후 |
|---|---|---|
| ownerclan-adapter `getInventory` 묶음 실패 → 키마다 재시도 | 키별 실패를 `catch {}`로 삼키고 status `unknown`, 기록 없음 | 먼저 인증만 따로 시도 → 인증·네트워크 실패면 **그대로 throw** → poller가 status `error` + `errors[]`에 사유. 키별 실패는 status `error` + `snapshot.error`(사유) |
| 같은 함수, 묶음 중 Too many requests / 인증 끊김 | 키마다 재시도(같은 실패 반복) | 재시도 없이 throw |
| `issueToken` HTTP 오류 | 본문 500자 그대로 | 종류(AuthFailed/RateLimited/BadResponse) + 본문 앞 200자, 비밀번호·토큰 가림 |
| `issueToken`/`fetchGraphQL` 네트워크 오류 | "Network error"만 | 하위 원인 포함 (예: `TimeoutError(23)`, `ETIMEDOUT`, `ECONNRESET`) |
| `fetchGraphQL` HTTP 오류 | 상태코드만 | 상태코드 + 본문 앞 200자, 429→RateLimited·403→AuthFailed |
| `fetchGraphQL` JSON 아님 | 예외가 SourceAdapterError 밖으로 | BadResponse + 본문 앞 200자 |
| **itemsByKeys 빈 목록**(신규 발견, 아래 실측) | 전부 `unknown` | 1회 재시도 → 여러 키인데 또 비면 `error`("empty list twice"). 키 1개는 `unknown` 유지(진짜 내려간 상품이 공급처 단절로 가야 하므로) |
| domemae-adapter 여러 키 묶음 전체 거절(인증·쿼터) | 전부 `unknown`, 사유 없음 | `error` + 도매꾹 메시지 |
| substitute-finder 키워드 검색 실패 | `catch {}` → 후보 0, errors [] | 모든 키워드가 실패하면 throw → `errors[]`에 플랫폼별 사유(종류·원인 포함 300자) |

## '조회 실패'가 판정을 오염시키지 않게 (전 상품 공통)
- status `error` = 조회 자체가 실패. 상품에 대한 정보가 아님.
- `determineLevel`(poller): `error`는 빨강 경보를 만들지 않음. **기존 버그**: poller가 묶음 실패 때 이미 `error`를 쓰고 있었는데 이걸 '판매중 아님'으로 보고 빨강 경보를 띄우던 경로가 있었음.
- `disposition.ts`: `error`는 조회 실패(판정 보류), 품절로 보지 않음.
- `countLeadingNegatives`(공급처 단절 판정): `error` 스냅샷은 세지도 끊지도 않음. 오너클랜 장애가 며칠 가도 '공급처 단절'로 넘어가지 않음.
  - 주의: 운영의 오너클랜 6개는 이미 쌓인 `unknown` 스냅샷이 남아 있어서, 정상 조회가 한 번 들어올 때까지 단절 표시가 남을 수 있음(정상 조회 2회면 리셋).
- 공통 함수: `source-adapter.ts`에 `INV_STATUS_ERROR`, `describeSourceError`, `redactSecrets`.

## 진단 라우트 `GET /api/debug/ownerclan-doctor`
- 인증: naver-doctor와 같음. 운영은 `?secret=<CRON_SECRET>`, 로컬은 없이.
- `?key=<오너클랜 상품코드>` 선택. 없으면 오너클랜 상품 하나를 DB에서 고름.
- 보여주는 것: 서버 리전(`VERCEL_REGION`) · **나가는 IP**(오너클랜 IP 허용 여부 판단용) · 암호화 키 있음/형식 OK(값 출력 없음) · 자격증명 복호화 성공 여부 · 인증 HTTP 상태/소요시간/토큰 형식(길이만) · 1건 조회(HTTP·소요·상태·재고) · 신호등 `report[]`.
- 출력 안 하는 것: 비밀번호, 토큰, 암호화 키, 아이디 전체(앞 2글자+길이만).
- 로컬 실측(12-12 00:21 KST): 복호화 ok · 인증 200 157ms · WFMSPM8 판매중 9999(4.9초) · GREEN 2개.

## 로컬 실측에서 새로 알게 된 것 (Desktop 확인 요청)
- 같은 단건 itemsByKeys(WFOGZEH)가 **한 번은 45초 걸려 정상, 한 번은 6초 만에 빈 목록**(HTTP 200, errors 없음). 오너클랜이 응답을 늦게 주거나 빈 목록을 줌.
- 어댑터의 요청당 제한시간은 15초 → 45초 응답은 운영에서 타임아웃이 됨. 운영 실패의 유력 원인 후보에 '오너클랜 응답 지연'이 추가됨(IP 차단·키 불일치와 별개).
- 6개 묶음 getInventory는 로컬에서 12.8초 걸려 6개 모두 정상(판매중 4·품절 2).

## 검증
- `npx tsc --noEmit` 0
- 단위 확인(tsx): error 스냅샷이 섞인 런 → 단절 카운트 a=0 / b=3(unknown만 셈), 네트워크 원인 체인 표시, Bearer·JWT 가림
- 로컬 dev 서버에서 doctor 응답 확인(위)
- 네이버 쓰기 없음, DB 쓰기 없음(스냅샷은 크론이 평소처럼 씀)

## Desktop이 할 일
1. 배포 후 운영에서 `https://kkotium-garden.vercel.app/api/debug/ownerclan-doctor?secret=<CRON_SECRET>` 호출 → `report`와 `server.egressIp`, `auth.httpStatus`/`auth.error`, `query.ms` 확인
   - `decrypt: failed` → 운영 CREDENTIAL_ENCRYPTION_KEY가 저장 때 키와 다름
   - auth 403/401 + 본문 → IP 허용 목록 또는 계정 문제(egressIp를 오너클랜에 등록 필요한지 판단)
   - auth/query `TimeoutError` → 응답 지연(15초 제한)
2. 다음 재고 점검 결과 `errors[]`에 `[OWC] ...` 사유가 찍히는지, 오너클랜 스냅샷 status가 `unknown` 대신 `error`(실패 시)인지 확인
