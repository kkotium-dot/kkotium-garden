# CODE RESULT — 2026-12-12 · D-CLEAN-2 안 쓰는 옛 부품 35개 + api/products/new 삭제 (별도 브랜치)

- 브랜치: `claude/d-clean-2-remove-unused` (**main `b6bffb8` 위 커밋 1개**, 삭제만 — 다른 파일 수정 없음). 커밋 해시는 회신 참조.
- 근거: CODE_HANDOFF_2026-12-10 창 A 배정, D-CLEAN-2 승인(12-12).

## 삭제 대상 = 36개
- CODE_RESULT_2026-12-12_Y.md '손대지 않은 import 0건 부품 35개' 그대로 + `src/app/api/products/new/route.ts`.
- 지시의 `ProductTable.tsx`·`ProductForm.tsx`: 지금 저장소에 남은 같은 이름 파일은 `src/components/products/ProductTable.tsx`·`ProductForm.tsx` 둘뿐이고 **이미 35개 안에 들어 있음**(루트 ProductTable·product/ProductForm은 Y에서 삭제됨). 그래서 35 + 1 = 36.

## 증명 방법
- 검사 범위: src·scripts·prisma·extensions 아래 .ts/.tsx/.js/.mjs/.cjs/.json + 루트 설정 파일. 대상 파일 자신은 제외.
- **import**: `from '…'`·`import '…'`을 실제 파일로 풀어(`@/` 별칭·상대경로·확장자·index) 대상과 같은지 셈.
- **동적 import**: `import('…')`·`require('…')`·`dynamic(() => import('…'))`를 같은 방식으로 셈.
- **문자열 경로**: 부품은 `components/<경로>`·`@/components/<경로>`·`/<이름>'`·`'./<이름>'`가 **이름 단위로**(뒤에 글자가 이어지지 않게) 나오는지. API 라우트는 URL `/api/products/new`가 나오는지.
  - 처음엔 `ProductFilter`가 살아 있는 `ProductFilters`에 걸려 1건으로 잡힘 → 이름 단위 비교로 고친 뒤 0건.
- 대조: 살아 있는 `ProductFilters.tsx`(1·0·1), `SubstituteSourcePanel.tsx`(2·0·2)는 제대로 잡힘.
- '삭제 대상끼리 참조' 칸 = 삭제되는 파일끼리의 import(같이 지워지므로 무해).
- api/products/new: 호출부 0건. 지운 뒤 `POST /api/products/new`는 `[id]` 라우트로 가는데 거기엔 POST가 없어 405(아무것도 안 바뀜).

## 파일별 증명표
| 파일 | import | 동적 import | 문자열 경로 | (삭제 대상끼리 참조) |
|---|---|---|---|---|
| src/components/Kkotti.tsx | 0 | 0 | 0 | 0 |
| src/components/ProductEditModal.tsx | 0 | 0 | 0 | 0 |
| src/components/ProductOptions.tsx | 0 | 0 | 0 | 0 |
| src/components/common/Card.tsx | 0 | 0 | 0 | 0 |
| src/components/dashboard/ConfirmationReminderWidget.tsx | 0 | 0 | 0 | 0 |
| src/components/dashboard/ConversionTuningPanel.tsx | 0 | 0 | 0 | 0 |
| src/components/dashboard/DailyPlanWidget.tsx | 0 | 0 | 0 | 0 |
| src/components/dashboard/GoodServiceWidget.tsx | 0 | 0 | 0 | 0 |
| src/components/dashboard/KkottiBriefingWidget.tsx | 0 | 0 | 0 | 0 |
| src/components/dashboard/KkottiWidget.tsx | 0 | 0 | 0 | 0 |
| src/components/dashboard/LowStockAlertWidget.tsx | 0 | 0 | 0 | 0 |
| src/components/dashboard/OrderProcessingNudge.tsx | 0 | 0 | 0 | 0 |
| src/components/dashboard/OrderStatusChart.tsx | 0 | 0 | 0 | 0 |
| src/components/dashboard/ParetoInboxRow.tsx | 0 | 0 | 0 | 0 |
| src/components/dashboard/PopularProducts.tsx | 0 | 0 | 0 | 0 |
| src/components/dashboard/ProfitabilityWidget.tsx | 0 | 0 | 0 | 0 |
| src/components/dashboard/RecentOrders.tsx | 0 | 0 | 0 | 0 |
| src/components/dashboard/StatCard.tsx | 0 | 0 | 0 | 0 |
| src/components/dashboard/cards/HealthCombinedCard.tsx | 0 | 0 | 0 | 0 |
| src/components/dashboard/cards/InboxPlaceholderRow.tsx | 0 | 0 | 0 | 0 |
| src/components/dashboard/cards/TopProductsCard.tsx | 0 | 0 | 0 | 0 |
| src/components/layout/PageHeader.tsx | 0 | 0 | 0 | 0 |
| src/components/orders/OrderStatusBadge.tsx | 0 | 0 | 0 | 0 |
| src/components/products/NameRulesPanel.tsx | 0 | 0 | 0 | 0 |
| src/components/products/Pagination.tsx | 0 | 0 | 0 | 0 |
| src/components/products/ProductEditModal.tsx | 0 | 0 | 0 | 0 |
| src/components/products/ProductFilter.tsx | 0 | 0 | 0 | 0 |
| src/components/products/ProductForm.tsx | 0 | 0 | 0 | 0 |
| src/components/products/ProductTable.tsx | 0 | 0 | 0 | 0 |
| src/components/products/QuickActions.tsx | 0 | 0 | 0 | 0 |
| src/components/products/SearchFilter.tsx | 0 | 0 | 0 | 0 |
| src/components/products/SortDropdown.tsx | 0 | 0 | 0 | 0 |
| src/components/products/ViewToggle.tsx | 0 | 0 | 0 | 0 |
| src/components/ui/FlowerPageIcon.tsx | 0 | 0 | 0 | 0 |
| src/components/ui/KkotiumSymbol.tsx | 0 | 0 | 0 | 0 |
| src/app/api/products/new/route.ts | 0 | 0 | 0 | 0 |

## 손대지 않음 — 결정 필요 (D-CLEAN-3)
Y·이번 삭제로 import하던 파일이 사라져 **새로 import 0건이 된 부품 7개**. 승인 범위 밖이라 남김.
- src/components/Modal.tsx
- src/components/calculator/MarginCalculator.tsx
- src/components/common/Button.tsx
- src/components/common/Modal.tsx
- src/components/product/basic/ProductBasicForm.tsx
- src/components/products/ImageUploader.tsx
- src/components/products/OptionManager.tsx

## 검증
- `npx tsc --noEmit` → 0.
- `npx next build` → 성공(exit 0, 컴파일·린트/타입·페이지 데이터 수집·정적 생성 모두 통과). 워크트리에 main 체크아웃의 .env를 링크해 실행 후 링크 제거(커밋 없음).
- 지운 뒤 다시 계산한 import 0건 목록 = 위 7개뿐(36개는 사라짐).
