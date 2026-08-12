#!/bin/sh
set -eu
cd /workspace
if curl -sf -o /dev/null --max-time 2 http://127.0.0.1:8080/; then
  # Kick autonomous server desk even if already up
  curl -sf -o /dev/null --max-time 8 "http://127.0.0.1:8080/" || true
  exit 0
fi
npm run dev >>/tmp/app-startup.log 2>&1 &
# Wait briefly then hit home so AutopilotProvider / first SSR wakes the loop
i=0
while [ "$i" -lt 30 ]; do
  if curl -sf -o /dev/null --max-time 2 http://127.0.0.1:8080/; then
    break
  fi
  i=$((i + 1))
  sleep 1
done
curl -sf -o /dev/null --max-time 8 "http://127.0.0.1:8080/" || true
