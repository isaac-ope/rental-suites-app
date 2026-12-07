#!/usr/bin/env bash
# Run the API and web dev servers together.
set -e
cd "$(dirname "$0")/.."
bash scripts/dev-api.sh &
API_PID=$!
trap 'kill $API_PID 2>/dev/null' EXIT
bash scripts/dev-web.sh