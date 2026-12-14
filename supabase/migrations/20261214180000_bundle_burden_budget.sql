-- SHIP-MARGIN-3 (2026-12-14): monthly budget for the bundle shipping extra burden
-- (paid to suppliers - received from buyers). Additive only; the existing row gets 20,000.
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS bundle_burden_budget INTEGER NOT NULL DEFAULT 20000;
