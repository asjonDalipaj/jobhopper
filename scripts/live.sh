#!/usr/bin/env bash
# Owner's machine: check the checkout, rebuild, then run the publishing watcher and the UI together. Needs bash 4.3+.
# The watcher commits and pushes from whichever branch is checked out, so this only starts on an up-to-date main.
set -euo pipefail
cd "$(dirname "$0")/.."

die() { echo "live: $*" >&2; exit 1; }
command -v pgrep >/dev/null || die "pgrep is missing."
branch=$(git branch --show-current)
[ "$branch" = main ] || die "this checkout is on '${branch:-a detached HEAD}', not main; the watcher publishes from the checked-out branch."
pgrep -f 'cli/index.js wat[c]h' >/dev/null && die "a watcher is already running; stop it first, two publishers would fight over main."

git fetch -q origin main
git rev-parse -q --verify '@{u}' >/dev/null || die "main has no upstream branch; the watcher's push would fail."
# The watcher's bare `git push` sends every unpushed commit: only its own snapshot commits may be waiting.
[ "$(git log origin/main..main --format=%s | grep -vc '^chore: ' || true)" = 0 ] || die "main has local commits that are not snapshots; the watcher would publish them. Push or move them first."
[ "$(git rev-list --count main..origin/main)" = 0 ] || [ "$(git rev-list --count origin/main..main)" != 0 ] || git merge -q --ff-only origin/main
git status -sb | sed -n 1p

npm run build --silent && npm run build:web --silent

watcher= ui=
stop() {
  trap - EXIT INT TERM
  kill $watcher $ui 2>/dev/null || true
  echo "live: stopping; waiting for the watcher to finish its current cycle (this can take a few minutes)..."
  wait $watcher 2>/dev/null || true
}
trap stop EXIT INT TERM
node dist/cli/index.js watch --publish --interval 15 & watcher=$!
node dist/cli/index.js ui --port 3333 & ui=$!
echo "live: watcher (pid $watcher) and UI on http://localhost:3333. Ctrl-C stops both."
wait -n   # whichever ends first ends the script (its status is kept) and the stop handler takes the other down
