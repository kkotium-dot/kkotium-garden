-- PAR-1 (2026-12-13): daily shipping drift summary for the control tower badge.
-- ADD only. Written by cron/daily step S, read by /api/control/shipping-drift.
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS shipping_drift jsonb NOT NULL DEFAULT '{}'::jsonb;
