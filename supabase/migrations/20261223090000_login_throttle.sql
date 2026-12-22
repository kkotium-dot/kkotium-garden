-- D-LOGIN (2026-12-23): wrong-password counter for the app lock (5 tries, then
-- 15 minutes). Additive only. Until it is applied the app counts in memory,
-- per server instance. RLS on with no policy: server connection only.
CREATE TABLE IF NOT EXISTS public.login_throttle (
  key text PRIMARY KEY,
  fails integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.login_throttle ENABLE ROW LEVEL SECURITY;
