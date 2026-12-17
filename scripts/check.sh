#!/usr/bin/env bash
# Offline checks; CI runs this on every PR. test.js hits live feeds, so it stays manual.
set -euo pipefail
cd "$(dirname "$0")/.."
node test_faa.js
