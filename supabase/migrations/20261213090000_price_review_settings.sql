-- PRICE-REVIEW (2026-12-13): '가격 다시 보기' thresholds on StoreSettings.
-- Additive only: three columns with defaults, existing rows get the defaults.
-- warn = margin < margin_floor_pct OR profit per order < min_profit_per_order
-- suggest = margin < margin_target_pct
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS margin_floor_pct     DOUBLE PRECISION NOT NULL DEFAULT 15;
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS margin_target_pct    DOUBLE PRECISION NOT NULL DEFAULT 30;
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS min_profit_per_order INTEGER          NOT NULL DEFAULT 1500;
