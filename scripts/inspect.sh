#!/usr/bin/env bash
# Launch MCP Inspector for interactive testing
# Usage: npm run inspect

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

npx @modelcontextprotocol/inspector node "$PROJECT_DIR/src/index.js"
