# 옵션 일부 품절 저장 칸 — inventory_snapshots.option_stock (T, 2026-12-12)

> 작업 T(CODE_HANDOFF_2026-12-10 §1-E). **Desktop이 병합 전에 아래 SQL을 먼저 적용**한다(추가만, `prisma db push` 금지).

## 1. 마이그레이션 SQL (Supabase SQL Editor)

```sql
-- T (2026-12-12): per-option supplier stock, display only (#409)
ALTER TABLE public.inventory_snapshots
  ADD COLUMN IF NOT EXISTS option_stock JSONB NULL;
```

- 기존 행은 모두 NULL(= 아직 안 읽음). 인덱스 추가 없음: 읽기는 항상 `product_id IN (...)` + `polled_at` 범위라 기존 `idx_inv_snap_product_polled`를 탄다.
- 되돌리기: `ALTER TABLE public.inventory_snapshots DROP COLUMN IF EXISTS option_stock;` (앱은 칸이 없으면 크론·배지 API가 실패하므로 코드 되돌림과 함께)

## 2. 적용 확인

```sql
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_name = 'inventory_snapshots' AND column_name = 'option_stock';
-- 기대: option_stock | jsonb | YES
```

## 3. 저장 형식 (StoredOptionStock, `src/lib/option-stock-sync.ts`)

```json
{
  "total": 5, "soldOut": 2, "soldOutNames": ["블랙 / L", "화이트 / S"], "allSoldOut": false,
  "checkedAt": "2026-12-12T18:30:12.000Z", "platform": "DMM", "productNo": "55884601",
  "error": null
}
```

- 그날 최신 스냅샷 행(재고 점검 00:00 UTC가 만든 행)에 덧붙인다. 새 행을 만들지 않는다 → 품절 지속일·공급처 단절 계산(source-gone.ts)에 영향 없음.
- 조회 실패도 `error`와 함께 기록한다(다음 날 회전 순서가 넘어가도록). 배지는 `error`가 있거나 `total <= 1`이면 표시하지 않는다.

## 4. 크론 `/api/cron/option-stock-sync` (매일 18:30 UTC = 03:30 KST)

| 항목 | 값 |
|---|---|
| 대상 | 발행 상품(naverProductId 있음) + 공급처 코드 있음, 최근 14일 안에 재고 스냅샷이 있는 것 |
| 순서 | ① 한 번도 안 읽은 상품 → ② 옵션 2개 이상(또는 지난번 실패)인 상품, 오래된 순 → ③ 옵션 0~1개 상품은 7일마다 재확인 |
| 건너뜀 | 20시간 안에 이미 읽은 상품, 옵션 0~1개로 7일 안에 확인된 상품 |
| 속도 | 동시 4, 도매꾹 요청 간격 350ms(분당 약 170 < 한도 180), 오너클랜 1.2초(N2 간격), 1건 8초 제한 |
| 시간 예산 | 42초 이후 새 조회 시작 안 함 + 1건 8초 제한 = 50초 안 종료. 못 한 상품은 다음 날 ①②가 이어받음 |
| 알림 | 디스코드 발송 없음, 스토어 쓰기 없음(#409) |

## 5. 화면 연결

- `/api/products/inventory-badges` 응답에 `optionStock`(최근 7일 안 기록, 실패 기록 제외) 추가.
- `InventoryBadge`가 `inv.optionStock`을 기본으로 읽음 → 꽃밭 돌보기 목록·모바일 카드·상세 패널 어디서나 '옵션 품절 N개'가 붙는다.
- 꽃밭 돌보기 상세 패널: 배지를 누르면 대체상품 찾기(SubstituteSourcePanel) 열림.
- 대기함: 다른 처분 권고가 없는 발행 상품 중 옵션 일부 품절 → 새 그룹 '옵션 일부 품절'(일괄 반영 없음, 대체상품 찾기 버튼). 다른 그룹에 있는 상품도 행에 옵션 배지 표시.
