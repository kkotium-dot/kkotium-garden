#!/bin/bash
# CATCHUP — ask the app to run what was missed while this Mac was off or asleep.
# Run by launchd (com.kkotium.catchup: on login + every 15 min). The server
# decides what to do (GET /api/cron/catchup). Secret: ~/.config/kkotium/catchup.env
# with one line CRON_SECRET=<production value>; never stored in the repo.

APP_URL="https://kkotium-garden.vercel.app/api/cron/catchup"
FUNNEL_URL="https://macbook-pro.tail36c35f.ts.net/"
ENV_FILE="$HOME/.config/kkotium/catchup.env"
LOG=/tmp/kkotium-catchup.log
NOW=$(date "+%Y-%m-%d %H:%M:%S")

SECRET=$(sed -n 's/^CRON_SECRET=//p' "$ENV_FILE" 2>/dev/null | head -1 | tr -d "\"'\r")
if [ -z "$SECRET" ]; then
  echo "$NOW no CRON_SECRET in $ENV_FILE" >> "$LOG"
  exit 1
fi

# Order sync leaves through this Mac: 401/200 from the funnel = reachable.
CODE=$(curl -sS -m 10 -o /dev/null -w "%{http_code}" "$FUNNEL_URL" 2>/dev/null)
PROXY=0
[ "$CODE" = "401" ] || [ "$CODE" = "200" ] && PROXY=1

# Header goes through stdin so the secret is not visible in the process list.
OUT=$(printf 'header = "Authorization: Bearer %s"\n' "$SECRET" \
  | curl -sS -m 310 -K - -w ' HTTP %{http_code}' "$APP_URL?proxy=$PROXY" 2>&1)
echo "$NOW proxy=$PROXY ${OUT:0:300}" >> "$LOG"

tail -300 "$LOG" > "${LOG}.tmp" 2>/dev/null && mv "${LOG}.tmp" "$LOG"
