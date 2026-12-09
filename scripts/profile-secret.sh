#!/usr/bin/env bash
# Pack the judge profile into the JOBHOPPER_PROFILE_B64 repository secret.
# Only the four files the judge reads are included; applicant.json / cv.json
# (apply + CV rendering) stay on this machine.
#
#   scripts/profile-secret.sh            # pack and upload with the GitHub CLI
#   scripts/profile-secret.sh --print    # pack and print, to paste in the UI
#
# Re-run it after every profile change, then trigger a rejudge in Actions.
set -euo pipefail
cd "$(dirname "$0")/.."
dir=".jobhopper/profile"
files=(cv.txt preferences.md constraints.md background.md)
for f in "${files[@]}"; do
  [ -f "$dir/$f" ] || { echo "missing $dir/$f" >&2; exit 1; }
done
b64=$(tar -czf - -C "$dir" "${files[@]}" | base64 | tr -d '\n')
if [ "${1:-}" = "--print" ]; then
  printf '%s\n' "$b64"
  exit 0
fi
command -v gh >/dev/null || { echo "gh CLI not found; use --print and paste into Settings -> Secrets -> Actions" >&2; exit 1; }
printf '%s' "$b64" | gh secret set JOBHOPPER_PROFILE_B64
echo "JOBHOPPER_PROFILE_B64 updated (${#b64} chars)."
