#!/usr/bin/env bash
set -e
cd "$(dirname "$0")/.."
cd apps/api
../../node_modules/.bin/tsx src/smoke-test.ts