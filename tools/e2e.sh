#!/usr/bin/env bash
# End-to-end check of the real extension inside an isolated headless GNOME
# Shell (Wayland). Does not touch the running session.
# Usage: tools/e2e.sh [out-dir]   -> out-dir/results.json + screenshots
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
out="${1:-/tmp/isildak-e2e}"
uuid="isildak@ensignalp"
tmp="$(mktemp -d /tmp/ll-e2e.XXXXXX)"
trap 'rm -rf "$tmp"' EXIT
rm -rf "$out" && mkdir -p "$out"

mkdir -p "$tmp"/{data/gnome-shell/extensions,config/glib-2.0/settings,cache,runtime}
chmod 700 "$tmp/runtime"
ext="$tmp/data/gnome-shell/extensions/$uuid"
mkdir -p "$ext/schemas"
cp -r "$here"/{extension.js,prefs.js,stylesheet.css,icon.svg,metadata.json,lib} "$ext/"
cp "$here"/schemas/*.xml "$ext/schemas/"
glib-compile-schemas "$ext/schemas"
ln -s "$here/tools/e2e-helper@isildak" "$tmp/data/gnome-shell/extensions/e2e-helper@isildak"
[[ -d "$HOME/.local/share/fonts" ]] && ln -s "$HOME/.local/share/fonts" "$tmp/data/fonts"

# Optional: load other installed extensions with the user's own settings (read-only
# copy of their dconf), to reproduce interactions, e.g. LL_EXTRA_EXTS="blur-my-shell@aunetx"
extra_uuids=""
extra_keys=""
for extra in ${LL_EXTRA_EXTS:-}; do
  src="$HOME/.local/share/gnome-shell/extensions/$extra"
  [[ -d "$src" ]] || src="/usr/share/gnome-shell/extensions/$extra"
  [[ -d "$src" ]] || continue
  ln -s "$src" "$tmp/data/gnome-shell/extensions/$extra"
  extra_uuids+=", '$extra'"
  schema_path=$(grep -ho 'path="/org/gnome/shell/extensions/[^"]*"' "$src"/schemas/*.xml 2>/dev/null | head -1 | cut -d'"' -f2)
  [[ -n "$schema_path" ]] && extra_keys+=$(dconf dump "$schema_path" | python3 "$here/tools/dconf-to-keyfile.py" "$schema_path")$'\n'
done

cat > "$tmp/config/glib-2.0/settings/keyfile" <<KEYS
[org/gnome/shell]
enabled-extensions=['$uuid', 'e2e-helper@isildak'$extra_uuids]
disable-user-extensions=false
welcome-dialog-last-shown-version='999'

[org/gnome/desktop/interface]
color-scheme='${LL_COLOR_SCHEME:-default}'
accent-color='${LL_ACCENT:-blue}'
scaling-factor=uint32 ${LL_SCALE:-1}

$extra_keys
KEYS

# local stand-in for the Claude API (never the real one: no key, no billing)
mock_port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')
python3 "$here/tools/mock-claude.py" "$mock_port" "$out/claude-requests.jsonl" ${LL_MOCK_REPLY:-} &
mock_pid=$!
trap 'kill $mock_pid 2>/dev/null; rm -rf "$tmp"' EXIT
export ISILDAK_API_URL="http://127.0.0.1:$mock_port/v1/messages" ANTHROPIC_API_KEY="test-key"
export LL_OUT="$out" LL_DEBUG="${LL_DEBUG:-}" LL_SCENARIO="${LL_SCENARIO:-full}"
export LL_QUERIES='[
 {"text": "", "record": ["org.gnome.Settings.desktop", "org.gnome.Nautilus.desktop"], "shot": "recent"},
 {"text": "settngs", "shot": "fuzzy-apps"},
 {"text": "2^10 + sqrt(16)", "shot": "calc"},
 {"text": "20% of 150"},
 {"text": "10 km to mi", "shot": "units"},
 {"text": "72f to c"},
 {"text": "100 usd to eur", "wait": 4000, "shot": "currency"},
 {"text": "term", "keys": [["Down"], ["Control_L", "n"], ["Control_L", "p"]], "settings": {"theme": ["s", "light"]}, "shot": "light-nav"},
 {"text": "/usr/sh", "wait": 1500, "settings": {"theme": ["s", "dark"], "compact-rows": ["b", true]}, "shot": "dark-compact-path"}
]'
env XDG_DATA_HOME="$tmp/data" XDG_CONFIG_HOME="$tmp/config" XDG_CACHE_HOME="$tmp/cache" \
    XDG_RUNTIME_DIR="$tmp/runtime" GSETTINGS_BACKEND=keyfile \
    dbus-run-session -- timeout 120 gnome-shell --headless --virtual-monitor "$([[ ${LL_SCALE:-1} == 2 ]] && echo 2560x1600 || echo 1280x800)" \
    --wayland --no-x11 >"$out/shell.log" 2>&1 || true

grep -iE "isildak|JS ERROR|e2e-helper" "$out/shell.log" | grep -v "^$" | tail -20 || true
[[ -f "$out/results.json" ]] || { echo "no results.json" >&2; exit 1; }
cat "$out/results.json"
