#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
MODE="${1:-overnight}"
shift || true

case "$MODE" in
  smoke|demo:crash|overnight) ;;
  *) echo "Unsupported mode: $MODE (use smoke, demo:crash, or overnight)" >&2; exit 2 ;;
esac

RUN_ID="${SETTLEOWL_RUN_ID:-${MODE//:/_}_$(date -u +%Y%m%dT%H%M%SZ)}"
if [[ ! "$RUN_ID" =~ ^[A-Za-z0-9_-]{1,64}$ ]]; then
  echo "Invalid RUN_ID: $RUN_ID" >&2
  exit 2
fi

if [[ -f "$ROOT_DIR/.local/state/inference.lock" ]]; then
  echo "Refusing launch: active lock at .local/state/inference.lock" >&2
  exit 1
fi

RUN_DIR="$ROOT_DIR/.local/runs/$RUN_ID"
mkdir -p -m 700 "$RUN_DIR"
LOG_FILE="$RUN_DIR/launcher.log"
META_FILE="$RUN_DIR/launcher.json"
VERSION="$(node -e "const p=require('$ROOT_DIR/package.json'); console.log(p.version)")"
FINGERPRINT="$(node -e "import('$ROOT_DIR/scripts/quality/fingerprint.mjs').then(m=>console.log(m.fingerprint('$ROOT_DIR')))")"
STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

nohup setsid bash -c '
  set -u
  ROOT_DIR="$1"; MODE="$2"; RUN_ID="$3"; VERSION="$4"; FP="$5"; STARTED="$6"; META="$7"; shift 7
  printf "{\"run_id\":\"%s\",\"mode\":\"%s\",\"pid\":%d,\"version\":\"%s\",\"fingerprint\":\"%s\",\"started_at\":\"%s\",\"ended_at\":null,\"status\":\"running\",\"exit_code\":null}\n" \
    "$RUN_ID" "$MODE" "$$" "$VERSION" "$FP" "$STARTED" > "$META"
  chmod 600 "$META"
  cd "$ROOT_DIR" && npm run --silent "$MODE" -- --run-id "$RUN_ID" "$@"
  RC=$?
  ENDED="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  STATUS="completed"
  if [[ "$RC" -ne 0 ]]; then STATUS="failed"; fi
  printf "{\"run_id\":\"%s\",\"mode\":\"%s\",\"pid\":%d,\"version\":\"%s\",\"fingerprint\":\"%s\",\"started_at\":\"%s\",\"ended_at\":\"%s\",\"status\":\"%s\",\"exit_code\":%d}\n" \
    "$RUN_ID" "$MODE" "$$" "$VERSION" "$FP" "$STARTED" "$ENDED" "$STATUS" "$RC" > "$META.tmp"
  mv "$META.tmp" "$META"
  chmod 600 "$META"
  exit "$RC"
' _ "$ROOT_DIR" "$MODE" "$RUN_ID" "$VERSION" "$FINGERPRINT" "$STARTED_AT" "$META_FILE" "$@" </dev/null >>"$LOG_FILE" 2>&1 &

CHILD_PID=$!
echo "Launched detached SettleOwl $MODE run_id=$RUN_ID pid=$CHILD_PID"
echo "Metadata: .local/runs/$RUN_ID/launcher.json"
echo "Status:   npm run status -- --run-id $RUN_ID"
echo "Resume:   npm run resume -- --run-id $RUN_ID"
