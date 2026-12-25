#!/usr/bin/env bash
# The gate every fork change and upstream sync must pass before landing.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
scripts/fork/readme-check.sh
git fetch upstream main:refs/remotes/upstream/main --tags
vp install
node scripts/fork/guard.ts
node scripts/fork/rules.ts
# Electron 44 has no install script; without this, desktop test files race to extract it in a fresh checkout.
vp run --filter @t3tools/desktop ensure:electron
# The stages of `vp run check`, on four threads, which stays under 10 GB. One thread per core took 16 GB, and
# busy machines killed it.
vp run --filter @t3tools/marketing typecheck
node_modules/.bin/vp fmt --check --threads=4
node_modules/.bin/effect-tsgo vp lint --threads=4 --type-aware --type-check
# Upstream's cross-architecture Windows probe test fails on macOS hosts at the base tag too.
# The two Linux theme icon tests write T3Code.png and t3code.png, which are one file on macOS's case-insensitive filesystem.
vp test run apps/desktop/src scripts/build-desktop-artifact.test.ts scripts/lib \
  -t '^(?!.*(skips the primary native probe for cross-architecture Windows payloads|installs both app id spellings without creating an icon cache|replaces same-length stale icons and refreshes an existing cache once))'
vp test run scripts/fork/guard.test.ts
# The browser tests need the browser this Playwright version is pinned to. A no-op once it is there.
(cd apps/web && node_modules/.bin/playwright install --only-shell chromium)
node scripts/fork/prove.ts feature-tests
