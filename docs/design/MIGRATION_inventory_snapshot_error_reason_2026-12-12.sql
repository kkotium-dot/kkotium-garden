-- MIGRATION — U (2026-12-12): inventory_snapshots.error_reason.
-- Additive only. Apply by hand (Supabase SQL editor or psql on DIRECT_URL).
-- Do NOT use `prisma db push` (prod DB has drifted; the diff contains DROPs —
-- scripts/db-push-guard.sh).
--
-- Order: apply this BEFORE deploying the U commit. Prisma writes/reads every
-- column on default inventorySnapshot queries, so the poll's createMany fails
-- with P2022 until the column exists.
--
-- Value: short reason when a reading failed, e.g.
--   '[OWC] timeout 20s op=itemsByKeys'. No secrets, no token fingerprints.
-- (option_stock JSONB for T was applied separately on 2026-12-12 —
--  docs/design/OPTION_STOCK_SNAPSHOT_2026-12-12.md.)

ALTER TABLE "inventory_snapshots"
  ADD COLUMN IF NOT EXISTS "error_reason" TEXT;

-- Check:
-- SELECT column_name, data_type FROM information_schema.columns
--  WHERE table_name = 'inventory_snapshots' AND column_name = 'error_reason';
