#!/usr/bin/env bash
# Typecheck and build every package. Run before deploying.
set -e
cd "$(dirname "$0")/.."

echo "→ API typecheck"
./node_modules/.bin/tsc -p apps/api/tsconfig.json --noEmit

echo "→ Web typecheck and bundle"
./node_modules/.bin/tsc -p apps/web/tsconfig.json
./node_modules/.bin/vite build apps/web

echo "✓ All packages built"