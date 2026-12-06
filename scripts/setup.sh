#!/usr/bin/env bash
#
# FYAISA one-shot setup wrapper (delegates to root install.sh / fyaisa setup).
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

chmod +x "$ROOT_DIR/install.sh" "$ROOT_DIR/fyaisa" 2>/dev/null || true
exec "$ROOT_DIR/install.sh" "$@"
