#!/usr/bin/env bash
# Interconnect tests on the iOS Simulator (docs/interconnect-test-plan.md), against the LOCAL API only.
#   apps/mobile/tool/e2e.sh captain_live_ride        one test (integration_test/<name>_test.dart)
#   apps/mobile/tool/e2e.sh                          every test
# Needs: the local API on :8787 (npm run dev:api), Xcode with an iPhone Simulator, fvm.
set -euo pipefail
cd "$(dirname "$0")/.."
API="${API_URL:-http://127.0.0.1:8787/v1}"
case "$API" in http://127.0.0.1:*|http://localhost:*) ;; *) echo "e2e: local API only, not $API" >&2; exit 2 ;; esac
curl -sf -o /dev/null "$API/config" || { echo "e2e: no API at $API (start it with npm run dev:api)" >&2; exit 2; }

# The world: people, a live partner, a captain (reused when it exists).
node ../api/scripts/e2e/world.mjs "$API" > /dev/null

# A booted iPhone Simulator (the first available one unless SIM is set).
SIM="${SIM:-$(xcrun simctl list devices available | grep -m1 -E 'iPhone' | grep -oE '[0-9A-F-]{36}')}"
xcrun simctl boot "$SIM" 2>/dev/null || true

# Which flavor each test runs in: the file name says which app's screens it drives.
flavor_of() { case "$1" in captain_*) echo captain ;; partner_*) echo partner ;; *) echo customer ;; esac; }

tests=("$@")
[ ${#tests[@]} -eq 0 ] && tests=($(ls integration_test/*_test.dart | xargs -n1 basename | sed 's/_test\.dart$//'))
status=0
for t in "${tests[@]}"; do
  echo "── $t ($(flavor_of "$t"))"
  zsh -ic "fvm flutter test integration_test/${t}_test.dart --flavor $(flavor_of "$t") -d $SIM --dart-define=API_URL=$API" || status=1
done
# Put back the settings the world changed, so the smoke and contract tests see the usual ones.
node ../api/scripts/e2e/world.mjs --reset "$API" > /dev/null
exit $status
