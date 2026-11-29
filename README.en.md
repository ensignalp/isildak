# Işıldak

**[Türkçe](README.md)** · English

## About

Işıldak is a fast, keyboard-first launcher for GNOME in the spirit of macOS Spotlight and Raycast. One box for apps (fuzzy, learns what you use), calculator, unit and currency conversion, clipboard history, window snapping, files and the web.

It runs inside GNOME Shell, so the global shortcut, focus, pasting and window placement work the same on Wayland and X11, with no extra background process.

## Installation

Requires GNOME 48–51.

```bash
./install.sh
```

On Wayland, log out and back in, then run `./enable.sh` or switch on **Işıldak** in the Extensions app.
The default hotkey is **Ctrl+Super+Space**; clipboard history opens with **Ctrl+Super+V**.
For faster file search, install `ripgrep` and `fd-find` (otherwise `grep`/`find` are used).

## Usage

Press the shortcut (default **Ctrl+Super+Space**) and type.

| Type | Example | Enter | Ctrl+Enter |
|---|---|---|---|
| Apps (fuzzy, keywords, learns from usage) | `settngs`, `term` | Open | New window |
| Calculator | `2^10 + sqrt(16)`, `20% of 150`, `5!`, `0xff`, `2pi` | Copy | Paste into search |
| Units | `10 km to mi`, `72f in c`, `1 GiB to MB`, `100 kmh to mph` | Copy | Copy with unit |
| Currency (ECB daily rates) | `100 usd to eur`, `$20 in try`, `250 tl` | Copy | Copy with unit |
| Files / paths | `report`, `~/Down`, `/usr/sh` | Open | Show in folder |
| Window commands | `left half`, `maximize`, `next display`, `center` | Run | |
| System | `dark mode`, `wifi`, `bluetooth`, `connect buds`, `dnd`, `night light`, `lock`, `suspend`, `restart` | Run | |
| Snippets (by keyword) | `sig`, `today` | Paste | Copy |
| Commands | `clipboard`, `isildak settings` | Open | |
| Web fallback | anything | Search | Copy query |

### Modes

Type a prefix and a space (or pick the command) to search one source:

| Prefix | Mode | Enter | Ctrl+Enter |
|---|---|---|---|
| `fd ` | **Files**: names under your search folders (fd, falls back to `find`) | Open | Show in folder |
| `rg ` | **Contents**: text inside files (ripgrep, falls back to `grep`) | Open | Show in folder |
| `cb ` | **Clipboard** history | Paste | Copy |
| `sn ` | **Snippets** | Paste | Copy |
| `svc ` | **Systemd services** (user + system) | Start / Stop | Restart |
| `pkg ` | **Packages** via PackageKit | Open in GNOME Software | Copy install command |
| `pj ` | **Projects**: recent folders from VS Code (+ Codium, Cursor, Windsurf, Antigravity), Zed, JetBrains IDEs, Android Studio; git branch/status in the preview | Open in the last editor | Open in terminal |
| `gh ` | **GitHub** via your `gh` login: empty = your PRs, review requests, assigned issues; text = repo + issue search | Open in browser | Copy URL |
| `>` | **Shell**: `>du -sh *` runs in your home folder with your shell, output in the preview (timeout, history) | Run / Stop | Run in terminal |
| `ai ` | **AI**: chat with Claude, answers stream into the preview, follow-ups keep context | Ask | Ask with clipboard as context |

Backspace on an empty query (or Escape) goes back to the main search. Searches run as
cancellable background processes, so typing never waits for them. For much faster file
search install `ripgrep` and `fd-find`.

### Script commands (plugins)

Drop an executable into `~/.config/isildak/scripts` (Preferences → Developer →
*Open Folder* creates it with a sample) and it becomes a command. Metadata lives in a
comment header; both `@isildak.` and `@raycast.` prefixes work, so existing script
commands can be reused:

```bash
#!/usr/bin/env bash
# @isildak.title Greet Someone
# @isildak.mode fullOutput        # silent | compact | fullOutput | inline
# @isildak.icon 👋
# @isildak.packageName Examples
# @isildak.argument1 { "type": "text", "placeholder": "name", "optional": true }
echo "Hello, ${1:-world}"
```

Scripts with arguments open an argument prompt (several arguments: separate with ` | `);
`fullOutput` shows the output in the preview, `compact`/`inline` show the last line as an
on-screen display, `silent` only reports failures. `needsConfirmation true` asks for
Ctrl+Enter. The folder is watched, so edits apply immediately.

### AI (Claude)

Add an Anthropic API key under *Preferences → AI*; it is stored in the GNOME keyring
(or set `ANTHROPIC_API_KEY` in the session). Type `ai ` or pick *Ask Claude* at the
bottom of any search. Defaults: `claude-opus-5-5`, effort *medium*, streaming, and
server-side refusal fallbacks (`fallbacks: "default"`) so a declined answer is retried
on a suitable model. Model, effort and system prompt are configurable. **Remote MCP
servers** (https) can be added; Claude then uses their tools during the answer through
Anthropic's MCP connector, with tokens kept in the keyring. Nothing is sent until you ask,
and requests are billed to your Anthropic account. Escape stops an answer, Ctrl+Delete
starts a new conversation.

### Quick Look

**Ctrl+Y** opens a preview pane beside the results: text and code (the matching line
highlighted for content hits), images, folder listings, clipboard entries, colours,
apps, packages and services. It opens automatically in the clipboard, files, contents
and snippets modes (configurable).

### Snippets

Saved texts with an optional keyword, managed under *Preferences → Snippets*. Placeholders:
`{date} {time} {datetime} {weekday} {year} {clipboard} {uuid}`. Typing a snippet's exact
keyword puts it at the top of the main search.

### System controls

Toggles use the same services as GNOME's Quick Settings (NetworkManager, the Rfkill
daemon, GSettings), so the panel stays in sync, and an on-screen display confirms each
change. Paired Bluetooth devices appear as *Connect / Disconnect <device>*. Restart,
shut down and log out go through GNOME's session manager and show its confirmation
dialog; system services ask for authentication through polkit.

### Clipboard history

**Ctrl+Super+V** (or type `clipboard`) lists what you copied: text, colours (shown as a
swatch) and images. **Enter pastes into the window you were using**, Ctrl+Enter only copies,
**Ctrl+Shift+P** pins, **Ctrl+Delete** removes, Backspace on an empty query goes back.
History is stored locally in `~/.local/share/isildak/`; entries that password
managers mark as secret are never recorded. Pasting uses a compositor-side virtual
keyboard, so it works for Wayland and X11 apps (terminals get Ctrl+Shift+V).

### Window management

Type a window command in the launcher, or give any of the 23 actions its own global
shortcut under *Preferences → Windows* (halves, quarters, thirds, two-thirds, fill,
maximize, almost maximize, center, restore, next/previous display, minimize,
fullscreen, close). An optional gap leaves space around snapped windows. Moves go
through Mutter directly, so they work on Wayland.

With an empty query the launcher suggests your most-used apps.

### Keyboard

| Keys | Action |
|---|---|
| ↑ ↓, Tab / Shift+Tab, Ctrl+N / Ctrl+P | Move selection |
| Page Up / Page Down, Ctrl+Home / Ctrl+End | Jump |
| Enter / Ctrl+Enter (or Alt+Enter) | Primary / secondary action |
| Alt+1 … Alt+9 | Run the Nth result |
| Escape | Clear the query, then close |

## Configuration

Open the extension's preferences (seven pages). Every shortcut field warns when GNOME already uses that key and offers to release it.

- **General**: main + alternative shortcut. If a shortcut such as Super+Space or
  Alt+Space is already used by GNOME, a warning row offers to release it. Also:
  which monitor to open on (pointer / focused window / primary), Escape behaviour,
  remember last query, top bar icon.
- **Appearance**: System / Dark / Light theme, custom background and selection
  colours, dim-behind, width, vertical position, corner radius, animation speed,
  search box font and icon, result icon size, compact rows, kind labels, Alt+N
  hints, action bar.
- **Snippets**: add, edit and delete snippets.
- **Clipboard**: on/off, keep images, entries to keep, shortcut, Enter pastes vs copies, clear.
- **Windows**: window commands in search, gap, almost-maximize size, a shortcut per action.
- **Search**: max results, usage-based ranking + clearing history, suggestions on
  open, per-provider toggles (apps, calculator, units, files, currency, web),
  default currency, file search threshold, search engine presets or custom URL,
  folders and excludes for the Files/Contents modes, system commands on/off.
  *Appearance* also holds the Quick Look options (auto-open, width).

Currency conversion fetches `https://api.frankfurter.dev/v1/latest?base=EUR` at most
twice a day (cached in `~/.cache/isildak/`). Your query is never sent.
Launch history lives in `~/.local/share/isildak/frecency.json`.

## Development

```bash
npm run check      # syntax of every module + strict schema compile
npm test           # unit tests: calculator, units/currency, frecency, key map,
                   # clipboard store, window geometry, search argv builders, snippets,
                   # SSE parser/accumulator, markdown, editor parsers, scripts, terminals
tools/e2e.sh       # real extension in an isolated headless GNOME Shell (Wayland):
                   # presses the global shortcut, types queries, snaps and pastes into a
                   # test window, runs every mode, and talks to a local mock of the Claude
                   # API (tools/mock-claude.py, never the real one). results.json and
                   # screenshots go to /tmp/isildak-e2e. Does not touch your session.
```

## Screenshots

<img src="Screenshot/main-box.png" alt="Suggestions when the launcher opens" width="720">
<p><em>Suggestions when the launcher opens</em></p>

<img src="Screenshot/app-search.png" alt="Fuzzy app search with section headers" width="720">
<p><em>Fuzzy app search with section headers</em></p>

<img src="Screenshot/calculator.png" alt="Inline calculator" width="720">
<p><em>Inline calculator</em></p>

<img src="Screenshot/units.png" alt="Unit conversion" width="720">
<p><em>Unit conversion</em></p>

<img src="Screenshot/currency.png" alt="Currency conversion" width="720">
<p><em>Currency conversion</em></p>

<img src="Screenshot/clipboard.png" alt="Clipboard history with Quick Look" width="720">
<p><em>Clipboard history with Quick Look</em></p>

<img src="Screenshot/file-search.png" alt="Content search with the matching line highlighted" width="720">
<p><em>Content search with the matching line highlighted</em></p>

<img src="Screenshot/ai.png" alt="Ask Claude: streamed answer with Markdown" width="720">
<p><em>Ask Claude: streamed answer with Markdown</em></p>

<img src="Screenshot/shell.png" alt="Inline shell command and its output" width="720">
<p><em>Inline shell command and its output</em></p>

<img src="Screenshot/commands.png" alt="System commands" width="720">
<p><em>System commands</em></p>

## License

Copyright (C) 2026 ensignalp

Işıldak is free software, released under the GNU General Public License,
version 3 or (at your option) any later version. The full text is in [LICENSE](LICENSE).
