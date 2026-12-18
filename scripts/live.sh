#!/usr/bin/env bash
# One command for the owner's machine: check the checkout, rebuild, then run the publishing watcher and the UI together.
# The watcher commits and pushes from whichever branch is checked out, so this refuses to start anywhere but main.
# Usage: npm run live [interval-minutes] [ui-port]
set -euo pipefail
cd "$(dirname "$0")/.."

branch=$(git branch --show-current)
if [ "$branch" != main ]; then
  echo "live: this checkout is on '${branch:-a detached HEAD}', not main. The watcher would publish from it. Switch to main first." >&2
  exit 1
fi
if pgrep -f 'cli/index.js wat[c]h' >/dev/null; then
  echo "live: a watcher is already running. Stop it first (Ctrl-C in its terminal); two publishers would fight over main." >&2
  exit 1
fi
git status -sb | head -1

npm run build --silent
npm run build:web --silent

node dist/cli/index.js watch --publish --interval "${1:-15}" & watcher=$!
node dist/cli/index.js ui --port "${2:-3333}" & ui=$!
trap 'kill "$watcher" "$ui" 2>/dev/null || true' EXIT INT TERM
echo "live: watcher (pid $watcher) and UI on http://localhost:${2:-3333} (pid $ui). Ctrl-C stops both."
wait "$watcher" "$ui"
