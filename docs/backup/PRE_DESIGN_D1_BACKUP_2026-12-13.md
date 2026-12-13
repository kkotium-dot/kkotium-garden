# 디자인 적용(D1) 전 백업 — 2026-12-13 09:15 KST

| 항목 | 값 |
|---|---|
| git 태그 | pre-design-d1-2026-12-13 (main 1b242df) |
| git 브랜치 | backup/pre-design-d1-2026-12-13 |
| 운영 배포(되돌리기 후보) | dpl_Er627XHvNebNGEu2ZSbqG2aatUDy · kkotium-garden-25ox5skrm-kkotjyes-projects.vercel.app |
| DB | 디자인 작업은 DB를 바꾸지 않음(스키마·데이터 변경 없음) |

## 되돌리는 법
1. 즉시: Vercel 대시보드 → Deployments → 위 배포 → Instant Rollback (코드 변경 없이 화면 복구)
2. 코드: git checkout -b restore pre-design-d1-2026-12-13 → 필요한 파일만 가져오기(git checkout pre-design-d1-2026-12-13 -- <경로>)
3. 비교: git diff pre-design-d1-2026-12-13..main -- src/components src/app

## 백업 시점 화면(라우트) 목록 — 35개
- /
- /admin/automation
- /control
- /crawl
- /dashboard
- /design-tokens
- /growth
- /market
- /naver-seo
- /naver-settings
- /ops/insert-card
- /orders
- /orders/[id]
- /products
- /products/[id]
- /products/[id]/edit
- /products/[id]/preview
- /products/[id]/swap
- /products/new
- /products/out-of-stock
- /products/price-review
- /products/reactivation
- /products/sourced
- /products/upload
- /settings/kakao
- /settings/lifestyle-assets
- /settings/platforms
- /settings/shipping
- /settings/store
- /settings/supplier-login
- /settings/suppliers
- /studio
- /studio/preset-preview
- /upload
- /workflow

## 백업 시점 셸·스타일 파일
- src/app/layout.tsx (173줄)
- src/app/globals.css (679줄)
- tailwind.config.ts (110줄)
- src/components/layout/Header.tsx (115줄)
- src/components/layout/MobileTabBar.tsx (141줄)
- src/components/layout/NewVersionBanner.tsx (140줄)
- src/components/layout/ShellControls.tsx (179줄)
- src/components/layout/Sidebar.tsx (387줄)
- src/lib/i18n/garden-nav.ko.json (272줄)
