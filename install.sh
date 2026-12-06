#!/usr/bin/env bash
#
# FYAISA All-In-One Installer & Setup Script
#
# Run directly from anywhere with one command:
#   curl -fsSL https://raw.githubusercontent.com/AaronYTDev/FYAISA/main/install.sh | bash
#
# Or from a local clone:
#   ./install.sh [--ip <fire-tv-ip>] [--arch armv7|aarch64|x86_64]
#
# What this single script does:
#   1. Clones or updates FYAISA in ~/.fyaisa/repo (if not already run inside a clone)
#   2. Auto-detects (or installs) the Vega SDK and Node.js 20+
#   3. Links `fyaisa` into ~/.local/bin and adds it to your shell PATH
#   4. Connects to your Fire TV over VDA (auto-detects or asks once for the TV IP)
#   5. Installs and starts the ElevSH background service (systemd / launchd / daemon)
#   6. Pre-pairs your Fire TV and opens the reverse discovery tunnel
#   7. Builds, installs, and launches the FYAISA Hub app on your Fire TV
#
set -euo pipefail

REPO_URL="${FYAISA_REPO_URL:-https://github.com/AaronYTDev/FYAISA.git}"
INSTALL_DIR="${FYAISA_INSTALL_DIR:-$HOME/.fyaisa/repo}"

CYN=$'\033[36m'
GRN=$'\033[32m'
YEL=$'\033[33m'
RED=$'\033[31m'
RST=$'\033[0m'

info() { printf '%s==>%s %s\n' "$CYN" "$RST" "$1" >&2; }
ok()   { printf '%s[ok]%s %s\n' "$GRN" "$RST" "$1" >&2; }
warn() { printf '%s[warn]%s %s\n' "$YEL" "$RST" "$1" >&2; }
die()  { printf '%s[error]%s %s\n' "$RED" "$RST" "$1" >&2; exit 1; }

# 1. Determine whether we are already running inside a FYAISA checkout
SCRIPT_PATH="${BASH_SOURCE[0]:-}"
TARGET_DIR=""
if [[ -n "$SCRIPT_PATH" && -f "$SCRIPT_PATH" ]]; then
  CAND_DIR="$(cd "$(dirname "$SCRIPT_PATH")" && pwd)"
  if [[ -f "$CAND_DIR/fyaisa" && -f "$CAND_DIR/catalog.json" && -d "$CAND_DIR/installer" ]]; then
    TARGET_DIR="$CAND_DIR"
  fi
fi

if [[ -z "$TARGET_DIR" ]]; then
  mkdir -p "$(dirname "$INSTALL_DIR")"
  if [[ -d "$INSTALL_DIR/.git" ]]; then
    info "Updating existing FYAISA installation in $INSTALL_DIR..."
    git -C "$INSTALL_DIR" fetch --depth 1 origin main >/dev/null 2>&1 &&
      git -C "$INSTALL_DIR" reset --hard origin/main >/dev/null 2>&1 || true
  else
    if command -v git >/dev/null 2>&1; then
      info "Cloning FYAISA into $INSTALL_DIR..."
      rm -rf "$INSTALL_DIR"
      git clone --depth 1 "$REPO_URL" "$INSTALL_DIR"
    else
      info "Downloading FYAISA archive into $INSTALL_DIR..."
      rm -rf "$INSTALL_DIR"
      mkdir -p "$INSTALL_DIR"
      curl -fsSL "https://github.com/AaronYTDev/FYAISA/archive/refs/heads/main.tar.gz" |
        tar -xz -C "$INSTALL_DIR" --strip-components=1
    fi
  fi
  TARGET_DIR="$INSTALL_DIR"
fi

chmod +x "$TARGET_DIR/fyaisa" "$TARGET_DIR/scripts/install-hub.sh" "$TARGET_DIR/scripts/setup.sh" 2>/dev/null || true

# 2. Auto-detect Node.js 20+ and Vega SDK (or install Vega SDK if missing)
for ncand in "$HOME"/.local/nodejs/node-*/bin "$HOME"/.nvm/versions/node/v*/bin /opt/homebrew/bin /usr/local/bin; do
  if [[ -x "$ncand/node" ]]; then
    export PATH="$ncand:$PATH"
    break
  fi
done

auto_find_vega() {
  command -v vega >/dev/null 2>&1 && return 0
  local cand
  for cand in "$HOME/vega/env" "$HOME/.vega/env" "/opt/vega/env" "$HOME/kepler/env"; do
    if [[ -f "$cand" ]]; then
      # shellcheck disable=SC1090
      source "$cand" >/dev/null 2>&1 || true
      command -v vega >/dev/null 2>&1 && return 0
    fi
  done
  for cand in "$HOME/vega/bin" "$HOME/.vega/bin" "/opt/vega/bin"; do
    if [[ -x "$cand/vega" ]]; then
      export PATH="$cand:$PATH"
      return 0
    fi
  done
  return 1
}

if ! auto_find_vega; then
  warn "Vega SDK not found in PATH or ~/vega/env. Attempting automatic Vega SDK install..."
  if curl -fsSL https://sdk-installer.vega.labcollab.net/get_vvm.sh | bash; then
    auto_find_vega || true
  fi
fi

# 3. Hand off to `fyaisa setup`, which links the CLI, connects the Fire TV,
#    starts the background ElevSH service, installs the Hub, and launches it.
exec "$TARGET_DIR/fyaisa" setup "$@"
