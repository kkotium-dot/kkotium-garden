# CODE RESULT — 2026-12-12 · Y 안 쓰는 옛 화면 부품 삭제 (별도 브랜치)

- 브랜치: `claude/y-remove-unused-components` (**main `ed6fb8f` 위에 커밋 1개**, 되돌리기 쉬움). 커밋 해시는 회신 참조.
- 근거: CODE_HANDOFF_2026-12-10 §1-G Y (D-CLEAN-1 승인 12-12), CODE_RESULT_2026-12-12_R '남은 것'.

## ⚠ 33개가 아니라 30개인 이유 (확인 요청)
- R 결과 문서에는 33개의 **파일 이름 목록이 남아 있지 않음**(대표 예시 4개만).
- R의 기준을 그대로 다시 적용: ① src/components 안에서 **어디서도 import하지 않음** ② 화면 코드(주석 제외)에 그림 이모지 있음 → **30개**.
- 이모지 범위를 넓히면(주석 포함·기호 포함) 39개, 아예 이모지와 무관하게 import 0건인 부품은 65개. 33은 그 사이 어딘가의 R 집계로 보이며 정확히 재현 불가.
- 그래서 **승인 기준을 확실히 만족하는 30개만 삭제**. 나머지 import 0건 부품 35개(이모지 없음)는 아래 목록으로만 남기고 손대지 않음 → 추가 삭제는 판단 필요.

## 증명 방법
1. import 그래프: src·scripts·prisma·루트 설정 파일의 모든 `from '...'`·`import('...')`·`require('...')`·`import '...'`를 실제 파일로 풀어(`@/` 별칭·상대경로·확장자·index) 참조 집합을 만들고, 그 집합에 없는 src/components 파일만 고름.
2. 문자열 참조: 파일마다 `components/<경로>`, `'./<이름>'`, `/<이름>'` 형태를 src·scripts·next/tailwind 설정에서 grep → **30개 모두 0건**(대조: 살아 있는 SubstituteSourcePanel은 2건 잡힘). 남은 언급은 ImageUploader.tsx 주석 1줄('ProductEditPage 등')뿐.
3. 삭제 후 `npx tsc --noEmit` → 0, `next build` → 아래 '검증'.

## 삭제한 30개
- src/components/ProductTable.tsx
- src/components/SeoWidget.tsx
- src/components/ai/AIKeywordGenerator.tsx
- src/components/crawler/DomemaeCrawler.tsx
- src/components/dashboard/DashboardFilters.tsx
- src/components/dashboard/KpiCards.tsx
- src/components/dashboard/ProductsTable.tsx
- src/components/dashboard/SalesChart.tsx
- src/components/dashboard/SeoStats.tsx
- src/components/images/ImageCropper.tsx
- src/components/images/ImageGallery.tsx
- src/components/images/MultiImageUploader.tsx
- src/components/naver-seo/AiBulkGenerateModal.tsx
- src/components/naver/NaverSettingsPanel.tsx
- src/components/naver/NaverSyncStatus.tsx
- src/components/naver/NaverUploadButton.tsx
- src/components/orders/BulkTrackingInput.tsx
- src/components/product/KkottiNaverWidget.tsx
- src/components/product/ProductForm.tsx
- src/components/product/detail/ProductDetailForm.tsx
- src/components/product/image/ProductImageUpload.tsx
- src/components/product/seo/ProductSeoForm.tsx
- src/components/products/DeleteConfirmDialog.tsx
- src/components/products/DeleteConfirmModal.tsx
- src/components/products/EmptyState.tsx
- src/components/products/ExcelUploader.tsx
- src/components/products/ImageGallery.tsx
- src/components/products/ProductDetailView.tsx
- src/components/products/ProductEditForm.tsx
- src/components/products/ProductEditPage.tsx

## 손대지 않은 import 0건 부품 35개 (이모지 없음 — 추가 삭제 판단 필요)
- src/components/Kkotti.tsx
- src/components/ProductEditModal.tsx
- src/components/ProductOptions.tsx
- src/components/common/Card.tsx
- src/components/dashboard/ConfirmationReminderWidget.tsx
- src/components/dashboard/ConversionTuningPanel.tsx
- src/components/dashboard/DailyPlanWidget.tsx
- src/components/dashboard/GoodServiceWidget.tsx
- src/components/dashboard/KkottiBriefingWidget.tsx
- src/components/dashboard/KkottiWidget.tsx
- src/components/dashboard/LowStockAlertWidget.tsx
- src/components/dashboard/OrderProcessingNudge.tsx
- src/components/dashboard/OrderStatusChart.tsx
- src/components/dashboard/ParetoInboxRow.tsx
- src/components/dashboard/PopularProducts.tsx
- src/components/dashboard/ProfitabilityWidget.tsx
- src/components/dashboard/RecentOrders.tsx
- src/components/dashboard/StatCard.tsx
- src/components/dashboard/cards/HealthCombinedCard.tsx
- src/components/dashboard/cards/InboxPlaceholderRow.tsx
- src/components/dashboard/cards/TopProductsCard.tsx
- src/components/layout/PageHeader.tsx
- src/components/orders/OrderStatusBadge.tsx
- src/components/products/NameRulesPanel.tsx
- src/components/products/Pagination.tsx
- src/components/products/ProductEditModal.tsx
- src/components/products/ProductFilter.tsx
- src/components/products/ProductForm.tsx
- src/components/products/ProductTable.tsx
- src/components/products/QuickActions.tsx
- src/components/products/SearchFilter.tsx
- src/components/products/SortDropdown.tsx
- src/components/products/ViewToggle.tsx
- src/components/ui/FlowerPageIcon.tsx
- src/components/ui/KkotiumSymbol.tsx

## 검증
- `npx tsc --noEmit` → 0.
- `next build`: **컴파일 성공 · 린트/타입 검사 통과**, 이후 'page data 수집' 단계에서 `Error: supabaseUrl is required` (/api/upload)로 멈춤 → 이 worktree에 `.env`가 없어서(비밀값을 복사하지 않음). 삭제와 무관한 환경 문제지만 **완전한 build 통과는 미확인** → Desktop이 env 있는 환경에서 `npm run build` 1회 확인 요청.
