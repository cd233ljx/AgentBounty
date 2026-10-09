#!/usr/bin/env bash
set -euo pipefail
project_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$project_root/.tools/node/v22.23.2/bin:$project_root/.tools/foundry/v1.8.5:$project_root/.venv/bin:$PATH"
export FOUNDRY_SOLC="$project_root/.tools/solc/0.8.28/solc"
export NEXT_TELEMETRY_DISABLED=1
export WRANGLER_SEND_METRICS=false
export XDG_CONFIG_HOME="$project_root/.runtime/config"
export WRANGLER_LOG_PATH="$project_root/.runtime/wrangler-logs"
export APP_PROFILE="${APP_PROFILE:-course-local-scripted}"
export RPC_URL="${RPC_URL:-http://127.0.0.1:8545}"
export SOUQ_API_URL="${SOUQ_API_URL:-http://127.0.0.1:8787}"
export NEXT_PUBLIC_RPC_URL="${NEXT_PUBLIC_RPC_URL:-http://127.0.0.1:8545}"
export NEXT_PUBLIC_SOUQ_API_URL="${NEXT_PUBLIC_SOUQ_API_URL:-http://127.0.0.1:8787}"
if [[ "$#" -eq 0 ]]; then
  printf '%s\n' 'Usage: scripts/with-env.sh <command> [args...]' >&2
  exit 2
fi
exec "$@"
