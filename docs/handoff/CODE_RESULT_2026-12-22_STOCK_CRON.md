# 2026-12-22 재고 점검 시간 예산 · 따라잡기 설계 · 크론 확인 · 마진 확인 (데이터·엔진 레인)

## 1. inventory-sync 시간 예산 (구현, 운영 미실행)

### 원인 (운영 DB 실측, 12-18~22)
- 조회 결과 저장이 매번 시작 후 약 20.3초: 오너클랜 예산 20초를 다 쓸 때까지 도매꾹 상품 처리가 기다림.
- 이후 판정·프로필 계산이 20~35초, 남으면 경쟁가 조회. inventory-sync 48~56초, stock-alert-pm 44~56초.
- 느린 날은 경쟁가 조회가 0건인데도 기록은 `ok`.

### 바뀐 것
- 마지막 점검이 가장 오래된 상품부터, 40개씩 저장→판정. 다음 묶음이 안 들어가면 멈춤(`src/lib/cron/poll-budget.ts`).
  못 끝낸 상품은 새 스냅샷이 없으므로 다음 실행(12시간 안)에서 맨 앞. 별도 커서·마이그레이션 없음.
- 오너클랜이 필요 없는 상품은 오너클랜 응답을 기다리지 않음.
- 도매꾹 조회도 실행 마감에 묶임. 끊긴 상품은 '오류'로 적지 않고 다음 실행으로 넘김.
- inventory-sync 마감 48초, stock-alert-pm 안의 점검은 42초. 경쟁가 조회 한 건도 마감에서 끊음.
- 못 끝낸 것이 있으면 `cron_invocation_log.outcome='partial'`, `error_message`에 저장·미룸·미조회 수.
  경쟁가 조회만 생략된 경우는 partial 아님(원래 하루 40개 순환).
- 곁가지 수정: 같은 도매 번호를 쓰는 상품이 둘이면 한쪽만 저장되던 코드 → 상품마다 저장.

검증: `npx tsc --noEmit` 0 · `npx tsx src/lib/cron/poll-budget.test.ts` ok.
점검 전체는 운영 DB에 쓰고 디스코드를 보내므로 실행하지 않았음.

### 발견: 오너클랜 재고가 14일 동안 한 번도 안 읽힘
`supplier_platform_code='OWC'` 스냅샷 146건 중 읽힘 0건(12-09~22). 매번 `timeout 20s op=itemsByKeys`(최근 하루 12건 = 6개 × 2회).
이 상품들의 품절은 지금 앱이 알 수 없습니다. 이번 수정은 이 실패를 고치지 않습니다.
배포 뒤에는 이 때문에 재고 점검 기록이 매번 `partial`로 남습니다.

## 2. Mac이 꺼졌다 켜졌을 때 따라잡기 (A안 구현 · 설치 안 함)

### 무엇이 밀리나
- 재고 점검: Vercel → 도매꾹·오너클랜 직접 호출. **Mac과 무관**하게 돕니다.
- 주문 수집(order-sync, daily의 naverSync)과 스토어 상품 가져오기: 집 프록시를 지나므로 Mac이 자면 실패.
  10:00 실행이 12-19·20·21에 `error_upstream_unavailable`.
- 48시간 조회 폭 때문에 하루이틀은 다음 성공 실행이 메움. 48시간 넘게 꺼져 있으면 빠질 수 있음.

### 방식 (권장 A)
- Mac: launchd `com.kkotium.catchup` — `RunAtLoad` + `StartInterval 900`. 스크립트는 ① 로컬 프록시(3001)와 funnel 응답 확인
  ② 앱의 `GET /api/cron/catchup` 한 번 호출. 판단은 전부 서버.
- 서버: `cron_invocation_log`에서 마지막 성공을 읽음.
  - 주문: order-sync `ok`/`ok_zero`가 14시간 넘게 없으면 `hours = 마지막 성공 이후 + 2`(최소 48, 최대 336)로 수집.
  - 재고: inventory-sync·stock-alert-pm 성공(`ok`/`partial`)이 14시간 넘게 없으면 점검 1회(시간 예산 적용).
  - 할 일이 없으면 DB 조회 1번으로 끝. 결과는 같은 로그에 `/api/cron/catchup`으로 남김.
- 스토어 쓰기 없음(#409): 주문 조회·재고 조회·앱 DB 저장뿐.
- 필요한 것: Mac에 호출용 비밀값. 로컬 CRON_SECRET은 운영과 다름(TASK_BRIDGE 107) → 대표님이 운영 값을 Mac의 로컬 파일에 직접 넣어야 함.
- B안: Mac 스크립트가 시각을 로컬 파일에 저장해 비교. 서버가 실제 성공했는지 몰라 권장하지 않음.

### 구현 (대표님 "A안으로 진행", 12-22)
- `GET /api/cron/catchup?proxy=0|1` + 판단 함수 `src/lib/cron/catchup-plan.ts`(테스트 `catchup-plan.test.ts`).
- 설계와 달라진 점: 한 번에 한 가지만(60초 제한), 재고 먼저. 직전 주문 수집이 실패했으면 16시간을 안 기다리고 재시도.
  기준 14시간 → 16시간(정기 실행 간격이 약 15시간). 프록시 응답 여부는 Mac이 `proxy=`로 알림. 14일 넘는 공백은 수동 보충 필요.
- 기록 outcome: `idle` · `idle_proxy_down` · `inv=ok|partial|error` · `orders=ok|error`. 주문 상태 경고(order-sync-health)도 catchup 성공을 셈.
- Mac 파일: `scripts/catchup.sh` · `com.kkotium.catchup.plist` · `install-catchup.sh`.

### 설치 (병합·배포 확인 뒤, 메인 폴더에서 git pull 후)
1. `~/.config/kkotium/catchup.env`에 `CRON_SECRET=<Vercel 운영 값>` 한 줄. 값이 다시 볼 수 없게 저장돼 있으면 새 값으로 교체 후 재배포.
2. `bash scripts/install-catchup.sh`
3. `tail -3 /tmp/kkotium-catchup.log` 에 `HTTP 200`.

## 3. cron/daily outcome 확인
- outcome 없음은 12-21 하루가 아니라 **12-17~21(UTC) 5일 연속**.
- "12-21 23:57"은 UTC = KST 12-22 08:57. #50 병합·배포는 KST 12-22 18:14~18:20이라 그 실행은 수정 전 코드.
- 수정 후 첫 실행: **KST 12-23 08:57쯤**. 09:05 이후 아래를 Supabase에서 실행.

```sql
select received_at + interval '9 hours' as kst, auth_ok, outcome, duration_ms, error_message
from cron_invocation_log
where path = '/api/cron/daily'
order by received_at desc limit 3;
```

| 맨 윗줄 | 뜻 |
|---|---|
| `ok` | 모든 단계 완료 |
| `partial_timeout` | 끝까지 돌았고 `error_message`의 단계만 시간 초과 |
| `http_500` | 실행 중 오류 |
| outcome 비어 있음 | 여전히 60초 초과로 강제 종료 → Vercel 함수 로그 확인(Hobby 보관 1시간이라 09:50 전에) |
| 12-23 줄 없음 | 크론이 호출되지 않음 |

## 4. 마진 15% 미만 8건 — 정상
`loadPriceReview()`를 운영 DB에 읽기 전용으로 실행(화면 `/products/price-review`와 같은 함수).
전체 49(빨강 34 · 분홍 15), 15% 미만 8건이 모두 빨강, 목록 1~8번.

| # | 상품 | 마진 | 건당 이익 | 현재가 | 맞춤가 |
|---|---|---|---|---|---|
| 1 | 스위트 플리츠 베개커버1+1 | −14.9% | −1,465원 | 11,880 | 20,100 |
| 2 | 우산거치대 | 4.2% | 601 | 17,700 | 24,800 |
| 3 | 냉감팬츠 | 5.7% | 935 | 23,550 | 29,700 |
| 4 | 셀룰로오스 머리끈 | 7.7% | 135 | 3,200 | 5,900 |
| 5 | 1+1 로카 라운드 | 9.9% | 2,463 | 31,250 | 41,000 |
| 6 | 소주 대왕잔 | 10.1% | 1,067 | 13,250 | 17,400 |
| 7 | 얼굴 핸드 화병 | 10.7% | 2,558 | 28,240 | 36,700 |
| 8 | 도자기 오리 수저받침 | 11.8% | 1,687 | 19,000 | 24,400 |
