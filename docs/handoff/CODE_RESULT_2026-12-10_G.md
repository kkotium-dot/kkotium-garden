# CODE RESULT — 2026-12-10 · G 옵션 일부 품절 감지(앱 표시만)

- 커밋: `bbe6fd8` (브랜치 `claude/kkotteueum-code-handoff-fa5062`, push 안 함)
- 수정 파일(write set 그대로):
  - 신규 `src/lib/sources/option-stock.ts`
  - `src/components/products/InventoryBadge.tsx`

## 한 일
- `summarizeOptionStock(options)`(순수 함수): 옵션 수, 품절 옵션 수(재고 0 이하 또는 SOLD_OUT 표시), 품절 옵션 이름, 전부 품절 여부.
- `hasPartialOptionSoldOut(s)`: 옵션이 2개 이상이고 **일부만** 품절일 때만 true. 전부 품절은 기존 재고 배지가 이미 보여 주므로 제외.
- `readOptionStock(platform, productNo)`(서버): 플랫폼 어댑터의 `getItemDetail`로 읽음. 새 API는 만들지 않음. 도매꾹은 getItemView selectOpt의 옵션별 qty, 오너클랜은 options[].quantity.
- `InventoryBadge`에 선택 prop `optionStock`, `onFindSubstitute` 추가. 일부 품절이면 기존 배지 옆에 주황 '옵션 품절 N개' 배지. 툴팁에 품절 옵션 이름(최대 8개)과 "스토어는 자동으로 바뀌지 않아요" 안내. `onFindSubstitute`를 넘기면 배지가 대체상품 찾기 버튼이 됨. 이 prop들을 안 넘기는 기존 호출부는 전과 똑같이 보임.
- 스토어 자동 변경 없음(#409).

## 검증
- `npx tsc --noEmit` → 0.
- 단위 확인: 3개 중 2개 품절 → 배지 표시 / 전부 품절, 옵션 1개, 데이터 없음 → 배지 없음.
- 실측(읽기 전용, 도매꾹): 옵션이 있는 발행 상품 8개를 읽어 옵션 수 2~7개를 정상으로 받음. 지금 일부 품절인 상품은 0개.

## 미진행 / 막힘 (write set 결정 필요)
- **배지에 데이터를 넣는 연결이 아직 없음.** 화면에 실제로 나오려면 아래 셋 중 하나가 필요한데 모두 G의 write set 밖이라 손대지 않음.
  1. 옵션 재고를 저장할 곳: InventorySnapshot에 옵션 칸이 없음. 새 컬럼(예: `option_stock Json?`)을 만들거나, 다른 방법을 정해야 함.
  2. 읽는 시점: 재고 점검(`dome-inventory-poller.ts`, F에서 Code 소유)이 지금은 일괄 조회만 함. 옵션 재고는 상품마다 getItemView를 한 번씩 불러야 함(도매꾹 한도 분당 180·하루 15,000 → 400개는 하루 1회면 충분). 옵션 있는 상품만, 하루 1회로 제한하는 것을 제안.
  3. 전달: `/api/products/inventory-badges` 응답에 `optionStock`을 추가하고, 꽃밭 돌보기·대기함에서 InventoryBadge에 넘기기.
- 오너클랜 옵션 **이름**은 H에서 어댑터가 optionAttributes를 받아 오도록 바꾼 뒤 채워짐. 그 전에는 개수만 정확함.

## Desktop 확인 요청
- 위 1~3을 어떻게 할지(새 컬럼 여부, F 작업에 묶을지) 정해서 다음 명세에 적어 주세요. 정해지면 Code가 연결하고, 그때 화면 실측이 가능해짐.
