#!/usr/bin/env bash
# ChatLink one-click installer for macOS / Linux
# Usage: bash scripts/install.sh [--client claude|opencode|shared]

set -e
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CLIENT="claude"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --client) CLIENT="$2"; shift 2 ;;
    *) echo "Unknown: $1"; exit 1 ;;
  esac
done

case "$CLIENT" in
  claude|opencode|shared) ;;
  *) echo "Unsupported client: $CLIENT. Use claude, opencode, or shared."; exit 1 ;;
esac

echo ""
echo "  ChatLink Installer  (client: $CLIENT)"
echo "  ======================================"
echo ""

echo "[1/5] Checking Node.js..."
if ! command -v node &>/dev/null; then
  echo "  FAIL  Node.js not found. Install Node.js 18+ first."
  exit 1
fi
NODE_MAJOR=$(node -e "console.log(process.versions.node.split('.')[0])")
if [ "$NODE_MAJOR" -lt 18 ]; then
  echo "  FAIL  Node.js v$NODE_MAJOR too old. Need v18+."
  exit 1
fi
echo "  OK   Node.js $(node -v)"

echo "[2/5] Checking AI coding agents..."
has_claude=false
has_opencode=false
command -v claude &>/dev/null && has_claude=true
command -v opencode &>/dev/null && has_opencode=true

if [ "$CLIENT" = "claude" ] || [ "$CLIENT" = "shared" ]; then
  $has_claude && echo "  OK   Claude Code found" || echo "  WARN Claude Code not found. Install it before using this client."
fi
if [ "$CLIENT" = "opencode" ] || [ "$CLIENT" = "shared" ]; then
  $has_opencode && echo "  OK   OpenCode found" || echo "  WARN OpenCode CLI not found. Install it before using this client."
fi

echo "[3/5] Installing dependencies and building..."
cd "$REPO_ROOT/mcp-server"
npm install --silent
npm run build --silent
cd "$REPO_ROOT"
echo "  OK   MCP Server built"

echo "[4/5] Configuring MCP clients..."
SERVER_PATH="$REPO_ROOT/mcp-server/dist/index.js"
CONNECTOR_PATH="$REPO_ROOT/mcp-server/dist/cli.js"
MERGE_SCRIPT="$REPO_ROOT/scripts/merge-opencode-config.mjs"

merge_mcp_config() {
  local config_file="$1"
  local mode="$2"
  local version="auto"
  if $has_opencode; then
    version="$(opencode --version)"
    [[ -n "$version" ]] || { echo "Cannot read OpenCode version."; return 1; }
  fi
  if [[ ! -f "$config_file" && -f "${config_file}c" ]]; then config_file="${config_file}c"; fi
  node "$MERGE_SCRIPT" --config "$config_file" --mode "$mode" --server "$SERVER_PATH" --connector "$CONNECTOR_PATH" --version "$version"
  node "$REPO_ROOT/mcp-server/scripts/check-tools.mjs" "$mode"
}

configure_claude_solo() {
  $has_claude || return 0
  claude mcp remove chatlink 2>/dev/null || true
  claude mcp add chatlink -- node "$SERVER_PATH" >/dev/null
  echo "  OK   Claude Code: solo stdio"
}

configure_claude_shared() {
  $has_claude || return 0
  claude mcp remove chatlink 2>/dev/null || true
  claude mcp add chatlink -- node "$CONNECTOR_PATH" connect >/dev/null
  echo "  OK   Claude Code: shared connector"
}

configure_opencode_solo() {
  local cfg="$HOME/.config/opencode/opencode.json"
  merge_mcp_config "$cfg" solo
  if $has_opencode; then
    echo "  OK   OpenCode: solo local command"
  else
    echo "  OK   OpenCode config written. Install OpenCode before use."
  fi
}

configure_opencode_shared() {
  local cfg="$HOME/.config/opencode/opencode.json"
  merge_mcp_config "$cfg" shared
  if $has_opencode; then
    echo "  OK   OpenCode: shared connector"
  else
    echo "  OK   OpenCode config written. Install OpenCode before use."
  fi
}

case "$CLIENT" in
  claude) configure_claude_solo ;;
  opencode) configure_opencode_solo ;;
  shared)
    configure_claude_shared
    configure_opencode_shared ;;
esac

echo "[5/5] Opening extension settings..."
case "$(uname -s)" in
  Darwin*)
    [ -d "/Applications/Google Chrome.app" ] && open -a "Google Chrome" "chrome://extensions" 2>/dev/null || true
    [ -d "/Applications/Microsoft Edge.app" ] && open -a "Microsoft Edge" "edge://extensions" 2>/dev/null || true
    ;;
  Linux*)
    command -v google-chrome &>/dev/null && google-chrome "chrome://extensions" 2>/dev/null || \
      echo "  Open chrome://extensions or edge://extensions in your browser"
    ;;
esac

echo ""
echo "  Done!"
echo "  1. Enable Developer Mode in the extensions page."
echo "  2. Click 'Load unpacked' and select:"
echo "     $REPO_ROOT/chrome-extension"
echo "  3. Open ChatGPT, Gemini, DeepSeek, or Grok."
echo "  4. Restart the configured agent."
echo "  5. Ask your agent to check ChatLink extension status."
echo ""
