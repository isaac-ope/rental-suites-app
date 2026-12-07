#!/usr/bin/env bash
# Start the Fastify API. Direct binary invocation because the workspace
# path contains "&", which breaks npm's cmd.exe lifecycle scripts.
set -e
cd "$(dirname "$0")/.."
cd apps/api
exec ../../node_modules/.bin/tsx watch src/server.ts