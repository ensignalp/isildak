#!/usr/bin/env bash
# Işıldak installer: copies the extension into your user extensions folder.
# Copyright (C) 2026 ensignalp — GPL-3.0-or-later
set -euo pipefail

uuid="isildak@ensignalp"
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
target="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$uuid"

say()  { printf '\033[1;34m▸\033[0m %s\n' "$*"; }
note() { printf '\033[1;33m▸\033[0m %s\n' "$*"; }
stop() { printf '\033[1;31m✗\033[0m %s\n' "$*" >&2; exit 1; }

for tool in gnome-extensions glib-compile-schemas; do
  command -v "$tool" >/dev/null || stop "$tool is required but was not found"
done

say "Installing to $target"
rm -rf "$target"
mkdir -p "$target/schemas"
cp "$here"/{extension.js,prefs.js,stylesheet.css,icon.svg,metadata.json} "$target/"
cp -r "$here/lib" "$target/"
cp "$here"/schemas/*.gschema.xml "$target/schemas/"
glib-compile-schemas "$target/schemas"

say "Installed. Log out and back in (Wayland), then run ./enable.sh"
say "or switch on Işıldak in the Extensions app. Shortcut: Ctrl+Super+Space"
