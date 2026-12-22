# CODE HANDOFF 2026-12-23 — LOGIN-LAYOUT (lane A: design)

Source of truth: `docs/design/login-layout.json` (output of the login layout tuner, desktop frame 1440x900, % units, left/top = top-left corner of the object box).

## What to build
1. Read `login-layout.json` in `src/app/login/LoginScreen.tsx` the way `garden-layout.json` is read for the garden (import the JSON, position objects with `left/top/width` in % of the frame, `transform: rotate(rot)`, `z-index: z`, hide when `visible:false`). Objects: yarn, gate, win (login window), quote, sun (day) / moon (night), st1..st6 (night stars), dd1..dd7 (doodles; day and night use their own list).
2. Desktop only (>= 1024px, frame aspect 1440:900 via container query units). Phone/tablet keep the current flow layout.
3. Center line: yarn, gate, win and quote share one vertical axis at 50% (left = 50 - width/2). Keep it exact; add a dev-only assertion or a comment, no runtime cost.
4. Night uses the night yarn image and gate brightness .72 as today; yarn/gate/win/quote values equal the day values.
5. Doodles and stars must not overlap yarn/gate/win/quote/sun/moon (the tuner already checked; keep the existing avoid-overlap guard only for phone layout).

## Password test mode (new)
- `/login?test=1` shows the same screen but a correct password only shows a small "correct" note (no cookie is set, no redirect). A wrong one shows the normal error. Same rate limit as normal login. The route must not reveal the password or leave a session.
- Add a visible logout control (POST `/api/auth/logout` exists, no UI yet) in the app shell menu or settings.

## Session length (D-LOGIN-SESSION, operator proposal pending answer; default = 7 days sliding)
- `SESSION_MAX_AGE_SEC` 30 days -> 7 days, renewed on each visit (sliding). Wrong-password limit: 5 failures -> 15 minute pause.
- Do NOT change APP_PASSWORD or APP_SESSION_SECRET.

## Verify
tsc 0; preview at 1440/1100/1024/834/390 with console 0; `/login` reachable without a session; the dashboard redirects to `/login` without a cookie.

Reply with the fixed 8-line block in CLAUDE.md.
