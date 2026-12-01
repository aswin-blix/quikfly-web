#!/usr/bin/env bash
# Every interconnect test (docs/interconnect-test-plan.md), against the LOCAL API only: the apps on the iOS Simulator,
# then the website and admin in the browser. Both suites run even if the first fails; the exit code says if either did.
#   npm run e2e                     (SIM=<full udid> picks the Simulator; give the iPhone 18 Pro's)
# Needs: the local API on :8787 (npm run dev:api), Xcode with an iPhone Simulator, fvm, Playwright's Chromium.
set -uo pipefail
cd "$(dirname "$0")/.."
apps/mobile/tool/e2e.sh; app=$?
npx playwright test -c e2e; web=$?
echo "e2e: apps $([ $app -eq 0 ] && echo passed || echo FAILED), browser $([ $web -eq 0 ] && echo passed || echo FAILED)"
[ $app -eq 0 ] && [ $web -eq 0 ]
