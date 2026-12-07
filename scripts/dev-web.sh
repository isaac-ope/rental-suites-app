#!/usr/bin/env bash
# Start the Vite web dev server. Direct binary invocation because the
# workspace path contains "&", which breaks npm's cmd.exe lifecycle scripts.
set -e
cd "$(dirname "$0")/.."
cd apps/web
exec ../../node_modules/.bin/vite