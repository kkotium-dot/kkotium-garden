#!/bin/bash
# Installs com.kkotium.catchup (run once, from the main checkout, after the
# catchup route is deployed). Remove: launchctl bootout gui/$(id -u)/com.kkotium.catchup
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
ENV_FILE="$HOME/.config/kkotium/catchup.env"
if ! grep -q '^CRON_SECRET=.' "$ENV_FILE" 2>/dev/null; then
  echo "먼저 $ENV_FILE 에 CRON_SECRET=<운영 값> 한 줄을 넣어 주세요."
  exit 1
fi
chmod 600 "$ENV_FILE"
cp "$DIR/com.kkotium.catchup.plist" "$HOME/Library/LaunchAgents/"
launchctl bootout "gui/$(id -u)/com.kkotium.catchup" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.kkotium.catchup.plist"
echo "설치 완료. 10초 뒤 기록: tail -3 /tmp/kkotium-catchup.log"
