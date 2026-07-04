#!/usr/bin/env bash
# ChatLink remote bootstrap - one-liner installer
# Usage: curl -fsSL https://raw.githubusercontent.com/jacobhodges934-boop/chatlink/master/scripts/bootstrap.sh | bash -s -- --client opencode
# Usage: curl -fsSL https://raw.githubusercontent.com/jacobhodges934-boop/chatlink/master/scripts/bootstrap.sh | bash -s -- --client shared
set -e

CLIENT="${1:-claude}"
if [ "$CLIENT" = "--client" ]; then
    if [ -z "${2:-}" ]; then
        echo "Missing value for --client. Use claude, opencode, or shared."
        exit 1
    fi
    CLIENT="$2"
fi

case "$CLIENT" in
    claude|opencode|shared) ;;
    *)
        echo "Unsupported client: $CLIENT. Use claude, opencode, or shared."
        exit 1
        ;;
esac

REPO="https://github.com/jacobhodges934-boop/chatlink.git"
DIR="$HOME/chatlink"

echo ""
echo "  ChatLink Bootstrap  ->  $CLIENT"
echo "  ================================"
echo ""

# Clone or update
if [ -d "$DIR/.git" ]; then
    echo "Updating existing repo..."
    cd "$DIR" && git pull --ff-only
else
    echo "Cloning ChatLink..."
    git clone "$REPO" "$DIR"
fi

# Build
echo "Building MCP Server..."
cd "$DIR/mcp-server"
npm install --silent
npm run build --silent

# Install
echo "Configuring for $CLIENT..."
bash "$DIR/scripts/install.sh" --client "$CLIENT"

echo ""
echo "  All done. Load the extension and restart the configured agent."
echo "  Then ask your agent to check ChatLink extension status."
echo ""
