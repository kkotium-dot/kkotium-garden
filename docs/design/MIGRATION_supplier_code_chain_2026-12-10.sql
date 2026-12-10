-- MIGRATION — J (2026-12-10, #411): supplier priority chain on Product.
-- Additive only. Apply by hand (Supabase SQL editor or psql on DIRECT_URL).
-- Do NOT use `prisma db push`: the production DB has drifted from
-- schema.prisma and the generated diff contains DROP statements
-- (scripts/db-push-guard.sh, checked 2026-12-10).
--
-- Column form matches what `prisma migrate diff` generates for
--   supplier_code_chain String[] @default([])
-- so the schema and the DB stay in step.
--
-- Order: apply this BEFORE deploying the J commit. The Prisma client selects
-- every Product column on default queries, so the code fails with P2022
-- (column does not exist) until the column is there.

ALTER TABLE "Product"
  ADD COLUMN IF NOT EXISTS "supplier_code_chain" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Check:
-- SELECT count(*) FILTER (WHERE supplier_code_chain IS NULL) AS nulls,
--        count(*) AS total
--   FROM "Product";
