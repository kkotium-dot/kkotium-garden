# CRON-FIX 배포 뒤 확인 (2026-12-29 13:30 KST, Code B) — 기대 상태 미반영

읽기 전용. 네이버·DB 쓰기 0, 디스코드 발송 0.

| 원상품번호 | 기대 (앱 `naver_status_type`) | 앱 DB | 네이버 목록(지금, 로컬에서 읽음) |
|---|---|---|---|
| 10523300262 | DELETED | SUSPENSION (갱신 12-13) | 없음 |
| 11477814447 | SUSPENSION | SALE (갱신 12-26) | SUSPENSION |

- daily cron은 배포(12-29 00:48 KST) 뒤 08:57 KST에 실행됐다: `partial_timeout`, `timed out: competition`, 22.1초. competition 시간 초과는 12-22부터 매일 같다.
- `runDailyNaverImport({ dryRun: true })`를 로컬에서 실행: 394건 전부 읽음(5.5초), `toMark` = 10523300262, 상태 변경 1건. 로컬에서는 로직이 반영 대상을 잡는다.
- 운영 실행의 `naverImport` 결과는 cron 기록에 남지 않고 런타임 로그도 지나가서, **운영에서 왜 반영되지 않았는지는 확인하지 못했다.**
- 다음: `naverImport` 결과를 `cron_invocation_log`에 남기고 다음 08시 실행을 본다.
