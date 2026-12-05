#!/usr/bin/env bash
#
# FYAISA guided one-shot setup.
# Checks prerequisites, links `fyaisa` into ~/.local/bin, connects your Fire TV,
# builds & installs the FYAISA Hub app, and optionally sets up the background
# ElevSH service so you never have to run `fyaisa connect` manually again.
#
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

if [[ ! -x "$ROOT_DIR/fyaisa" ]]; then
  chmod +x "$ROOT_DIR/fyaisa" 2>/dev/null || true
fi

exec "$ROOT_DIR/fyaisa" setup "$@"
