#!/usr/bin/env sh
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
UPDATE_JS="$SCRIPT_DIR/update_state.mjs"

# 1. Prefer node from PATH or standard macOS (Homebrew) / Ubuntu locations
NODE_FROM_PATH="$(command -v node 2>/dev/null || true)"
for NODE_BIN in \
  "$NODE_FROM_PATH" \
  /opt/homebrew/bin/node \
  /usr/local/bin/node \
  /usr/bin/node
do
  if [ -n "$NODE_BIN" ] && [ -x "$NODE_BIN" ]; then
    exec "$NODE_BIN" "$UPDATE_JS"
  fi
done

# 2. Fallback to Antigravity's bundled Electron runtime on macOS / Ubuntu
for AGY_BIN in \
  "/Applications/Antigravity.app/Contents/MacOS/Antigravity" \
  "$HOME/Applications/Antigravity.app/Contents/MacOS/Antigravity" \
  "/usr/share/antigravity/antigravity" \
  "/opt/Antigravity/antigravity" \
  "/opt/antigravity/antigravity" \
  "$HOME/.local/share/antigravity/antigravity"
do
  if [ -x "$AGY_BIN" ]; then
    ELECTRON_RUN_AS_NODE=1 exec "$AGY_BIN" "$UPDATE_JS"
  fi
done

# 3. Fail-open safely without blocking the agent loop
printf '{}\n'
exit 0
