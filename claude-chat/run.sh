#!/usr/bin/env bash
set -euo pipefail

export HOME=/data/home
mkdir -p "${HOME}" /data

OPTIONS_FILE="${OPTIONS_FILE:-/data/options.json}"

read_option() {
  local key="$1"
  local fallback="${2:-}"
  if [[ -f "${OPTIONS_FILE}" ]]; then
    local value
    value="$(jq -r --arg key "${key}" '.[$key] // empty' "${OPTIONS_FILE}")"
    if [[ -n "${value}" && "${value}" != "null" ]]; then
      printf '%s' "${value}"
      return
    fi
  fi
  printf '%s' "${fallback}"
}

OAUTH_TOKEN="$(read_option oauth_token "")"
WORKING_DIR="$(read_option working_dir "/homeassistant")"
DEFAULT_MODEL="$(read_option default_model "")"
PERMISSION_MODE="$(read_option permission_mode "default")"

if [[ -n "${OAUTH_TOKEN}" ]]; then
  export CLAUDE_CODE_OAUTH_TOKEN="${OAUTH_TOKEN}"
fi

export CLAUDE_CHAT_WORKING_DIR="${WORKING_DIR}"
export CLAUDE_CHAT_DEFAULT_MODEL="${DEFAULT_MODEL}"
export CLAUDE_CHAT_PERMISSION_MODE="${PERMISSION_MODE}"
export CLAUDE_CHAT_DATA_DIR="${CLAUDE_CHAT_DATA_DIR:-/data}"
export PORT="${PORT:-8099}"

# Do not set ANTHROPIC_API_KEY. Subscription login and CLAUDE_CODE_OAUTH_TOKEN
# are the supported auth paths for this app.

cd /opt/claude-chat
exec node dist/index.js
