# CODE RESULT 2026-12-24 — POLL-3MIN (서버 폴링 최소 3분)

기준 main: aea033e · 브랜치: claude/server-polling-3min-compliance-8597a9 · main 병합 안 함

## 한 일
- 상수 1개: `src/lib/polling.ts` → `POLL_INTERVAL_MS = 180_000`
- 훅 1개: `src/lib/hooks/useVisiblePolling.ts` — 숨은 탭에서는 타이머 정지, 돌아오면 1회 호출 후 3분 타이머 재시작

| 파일 | 전 | 후 |
|---|---|---|
| garden-shell/KkottiNotice.tsx | setInterval 30초 | useVisiblePolling |
| dashboard/SystemHealthCard.tsx · NaverHealthBanner.tsx | setInterval 60초(숨은 탭에서도 실행) | useVisiblePolling |
| garden-shell/useKkottiStatus.ts (2건) | SWR 60초 | 3분 |
| lib/hooks/useDashboardData.ts (DASHBOARD_SWR_DEFAULTS) | 60초 | 3분 |
| dashboard/useTodayQueue · CompetitorRadarWidget · PriceMovementWidget · cards/ControlTowerSummaryCard · KpiStrip, garden-scene/GardenDesk | 60초 | 3분 |
| products/ProductSwapPipeline · studio/workbench/JobLifecyclePanel | SWR 8초 | 3분 + revalidateOnFocus |

`DASHBOARD_SWR_DEFAULTS` 를 쓰는 useLowStockAlerts · useInventoryBadges 등도 함께 3분이 된다.
버튼을 누른 직후의 `mutate()` / 직접 재호출은 바꾸지 않았다.

SystemHealthCard · NaverHealthBanner 의 window `focus` 재호출은 없애고 `visibilitychange` 로 바꿨다. 다른 창을 보다가 돌아와도 탭이 계속 보이던 상태였다면 즉시 호출하지 않는다.

## 재검색 결과 (src 의 setInterval · refreshInterval)
- 3분 미만 서버 폴링: **화면에 연결된 코드에서 0건**
- 남은 값: 3분(상수), 5분, 10분, 24시간
- `TonightCard.tsx` 30초: 화면 시계(서버 호출 없음) — 제외 대상
- `NotificationCenter.tsx` 30초: import 하는 곳 0건(주석 언급만) → 실행되지 않음. 삭제하지 않고 보고만. 다시 연결하면 규칙 위반이 되살아난다.

## 검증
- `npx tsc --noEmit` 종료코드 0
- 훅 단독 시뮬레이션(가짜 타이머·document): 마운트 1회 → 틱마다 1회 → 숨김 시 타이머 0개 → 복귀 시 1회 + 180000ms 타이머 → 해제 시 타이머·리스너 0개
- **브라우저 실측 안 함** (워크트리에 .env.local 없음, 로그인 필요) → 운영 실측 필요

## 알아둘 점
- 8초 → 3분이 된 상품 교체 화면·스튜디오 작업 패널은 AI 작업 진행 상태가 최대 3분 늦게 보인다(버튼 직후·탭 복귀 때는 즉시).
- 가격 검토 요약(5분)의 `revalidateOnFocus: false` 는 그대로 두었다(이미 3분 이상, 지시 목록 밖).
- 탭을 자주 오가면 복귀 때마다 1회 갱신된다(지시대로). SWR 은 기본 5초 스로틀이 있다.

## 운영 실측 요청
1. 대시보드를 열고 네트워크 탭에서 6분 관찰: `/api/notifications` · `/api/system-health` · `/api/naver/health` 가 3분 간격
2. 다른 탭으로 옮겨 6분 뒤 복귀: 숨은 동안 요청 0건, 복귀 직후 1회
