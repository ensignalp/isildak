// Test-only helper loaded by tools/e2e.sh inside a headless GNOME Shell.
// Presses the real global shortcut with a virtual keyboard, types queries,
// records the rendered result rows to results.json, screenshots each state.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

Gio._promisify(Shell.Screenshot.prototype, 'screenshot');
Gio._promisify(Shell.Screenshot.prototype, 'screenshot_area');

const UUID = 'isildak@ensignalp';
const HERE = GLib.path_get_dirname(import.meta.url.replace('file://', ''));
const wait = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    r();
    return GLib.SOURCE_REMOVE;
}));

export default class E2EHelper extends Extension {
    enable() {
        this._run().catch(e => this._log({error: `${e}\n${e.stack}`}))
            .finally(() => {
                Gio.File.new_for_path(`${this._out}/results.json`).replace_contents(
                    new TextEncoder().encode(JSON.stringify(this._report, null, 1)), null, false,
                    Gio.FileCreateFlags.REPLACE_DESTINATION, null);
                global.context.terminate();
            });
    }

    disable() {}

    _log(entry) {
        this._report.push(entry);
    }

    async _press(keyvals) {
        const t = () => GLib.get_monotonic_time();
        for (const k of keyvals) this._kbd.notify_keyval(t(), k, Clutter.KeyState.PRESSED);
        await wait(30);
        for (const k of [...keyvals].reverse()) this._kbd.notify_keyval(t(), k, Clutter.KeyState.RELEASED);
        await wait(250);
    }

    async _shot(name) {
        const file = Gio.File.new_for_path(`${this._out}/${name}.png`);
        const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
        await new Shell.Screenshot().screenshot(false, stream);
        stream.close(null);
    }

    /** Action bar as text: "note | Label ↵ · Label Ctrl ↵" (null when hidden). */
    _barText(lx) {
        const bar = lx.panel._bar;
        if (!bar?.visible) return null;
        const hints = lx.panel._barKeys.get_children().map(h => h.get_children().map(l => l.text).join(' '));
        return `${lx.panel._barNote.text} | ${hints.join(' · ')}`;
    }

    _rows(ext) {
        return ext.items.map(i => `${i.type} | ${i.title} | ${i.subtitle ?? ''}`);
    }

    async _run() {
        this._out = GLib.getenv('LL_OUT');
        this._report = [];
        await wait(3000);
        if (Main.overview.visible) Main.overview.hide();
        await wait(800);

        let ext = Main.extensionManager.lookup(UUID);
        // other extensions can delay startup; wait until Işıldak is enabled
        for (let i = 0; i < 60 && !ext?.stateObj?.controller?.panel; i++) {
            await wait(250);
            ext = Main.extensionManager.lookup(UUID);
        }
        this._log({check: 'isildak lookup', found: !!ext, state: ext?.state, error: ext?.error ?? null,
            enabled: global.settings.get_strv('enabled-extensions'), all: [...Main.extensionManager._extensions?.keys?.() ?? []]});
        if (GLib.getenv('LL_SCENARIO') === 'screenshots') {
            await this._screenshots(ext.stateObj.controller);
            return;
        }
        if (GLib.getenv('LL_SCENARIO') === 'design') {
            await this._design(ext.stateObj.controller);
            return;
        }
        this._log({check: 'extension state', state: ext?.state, error: ext?.error ?? null});
        const lx = ext.stateObj.controller;
        this._log({check: 'grabbed shortcuts', value: [...lx.hotkeys.active.values()].map(g => g.accelerator)});

        const seat = Clutter.get_default_backend().get_default_seat();
        this._kbd = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        await wait(300);

        // Stage 1: global shortcut opens and focuses the launcher.
        await this._press([Clutter.KEY_Control_L, Clutter.KEY_Super_L, Clutter.KEY_space]);
        await wait(400);
        const focus = global.stage.get_key_focus();
        this._log({check: 'shortcut opens launcher', visible: lx.panel.isOpen,
            entryFocused: focus === lx.panel._field?.clutter_text});

        const settings = lx.settings;
        const queries = JSON.parse(GLib.getenv('LL_QUERIES'));
        for (const [i, q] of queries.entries()) {
            if (q.settings) for (const [k, v] of Object.entries(q.settings)) settings.set_value(k, new GLib.Variant(v[0], v[1]));
            if (q.record) {
                for (const id of q.record) for (let n = 0; n < 3; n++) lx.backends.history.ranking.record(id);
            }
            lx.panel.query = q.text;
            if (q.text === '') lx.search(); // no text-changed when already empty
            await wait(q.wait ?? 900);
            for (const key of q.keys ?? []) await this._press(key.map(name => Clutter[`KEY_${name}`]));
            if (GLib.getenv('LL_DEBUG') && lx.panel._listScroll) {
                const v = lx.panel, a = v._scroll.vadjustment, row = v._results.get_first_child();
                const box = act => { const b = act.get_allocation_box(); return [b.x1, b.y1, b.x2, b.y2].map(Math.round); };
                this._log({dbg: q.text, scroll: box(v._scroll), results: box(v._results), adj: [a.value, a.lower, a.upper, a.page_size],
                    row: row ? box(row) : null, rowVisible: row?.visible, rowOpacity: row?.opacity, resultsOpacity: v._results.opacity,
                    resultsMapped: v._results.mapped, rowMapped: row?.mapped, clip: v._results.has_clip, translation: v._results.translation_y});
            }
            this._log({query: q.text, selected: lx.cursor, rows: this._rows(lx),
                footer: this._barText(lx),
                visible: lx.panel.isOpen});
            if (q.shot) await this._shot(`${String(i).padStart(2, '0')}-${q.shot}`);
        }

        // Escape twice: first clears, second closes.
        lx.panel.query = 'abc';
        await wait(200);
        await this._press([Clutter.KEY_Escape]);
        const clearedText = lx.panel.query;
        await this._press([Clutter.KEY_Escape]);
        await wait(300);
        this._log({check: 'escape clears then closes', clearedText, visibleAfter: lx.panel.isOpen});

        // Shortcut toggles it back open.
        await this._press([Clutter.KEY_Control_L, Clutter.KEY_Super_L, Clutter.KEY_space]);
        await wait(300);
        this._log({check: 'shortcut reopens', visible: lx.panel.isOpen});
        await this._press([Clutter.KEY_Escape]);

        await this._stage3(lx);
    }

    /** Crops to the launcher panel plus a margin for its shadow. */
    async _shotBox(lx, name) {
        await wait(450);
        const box = lx.panel._card;
        const [x, y] = box.get_transformed_position();
        const [w, h] = box.get_transformed_size();
        const m = Math.round(28 * St.ThemeContext.get_for_stage(global.stage).scale_factor);
        const file = Gio.File.new_for_path(`${this._out}/${name}.png`);
        const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
        const left = Math.max(0, Math.round(x - m));
        const top = Math.max(0, Math.round(y - m));
        // stay inside the stage, or the area past the screen edge comes out blank
        const width = Math.min(Math.round(w + 2 * m), global.stage.width - left);
        const height = Math.min(Math.round(h + 2 * m), global.stage.height - top);
        await new Shell.Screenshot().screenshot_area(left, top, width, height, stream);
        stream.close(null);
        this._log({shot: name, rows: this._rows(lx).slice(0, 4)});
    }

    /** README screenshots with demo data only (no personal files or paths). */
    async _screenshots(lx) {
        const seat = Clutter.get_default_backend().get_default_seat();
        this._kbd = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        await wait(400);
        const settings = lx.settings;
        // Public screenshots show stock GNOME apps only, not the machine's own
        // installs: filter the app list for this test session (instance override).
        const apps = Shell.AppSystem.get_default();
        const installed = apps.get_installed.bind(apps);
        apps.get_installed = () => installed().filter(info => /^(org\.gnome\.|yelp)/.test(info.get_id() ?? ''));
        // never index the real home folder into public screenshots
        settings.set_boolean('enable-files', false);
        settings.set_int('max-results', 7);
        settings.set_boolean('enable-projects', false);
        const open = async () => {
            if (!lx.panel.isOpen) await this._press([Clutter.KEY_Control_L, Clutter.KEY_Super_L, Clutter.KEY_space]);
            if (lx.mode) lx.enterMode(null);
            await wait(200);
        };
        const type = async (text, ms = 900) => {
            await open();
            lx.panel.query = text;
            await wait(ms);
        };

        // 1. suggestions on open
        for (const id of ['org.gnome.Nautilus.desktop', 'org.gnome.Settings.desktop', 'org.gnome.TextEditor.desktop', 'org.gnome.Calculator.desktop', 'org.gnome.Ptyxis.desktop'])
            for (let n = 0; n < 3; n++) lx.backends.history.ranking.record(id);
        await open();
        lx.panel.query = 'x';
        lx.panel.query = '';
        await wait(700);
        await this._shotBox(lx, 'main-box');

        // optional: list results for candidate queries and stop (LL_PROBE="se,fi,…")
        const probe = GLib.getenv('LL_PROBE');
        if (probe) {
            for (const q of probe.split(',')) {
                await type(q, 900);
                this._log({probe: q, rows: this._rows(lx).filter(r => r.startsWith('app')).map(r => r.split(' | ')[1])});
            }
            return;
        }

        // 2. app search (query chosen so only stock GNOME apps match)
        await type(GLib.getenv('LL_APP_QUERY') || 'te', 1200);
        await this._press([Clutter.KEY_Down]);
        await this._shotBox(lx, 'app-search');

        // 3. calculator, units, currency
        await type('2^10 + sqrt(16) * 3');
        await this._shotBox(lx, 'calculator');
        await type('72f to c');
        await this._shotBox(lx, 'units');
        await type('100 usd to eur', 3500);
        await this._shotBox(lx, 'currency');

        // 4. demo files: content search with Quick Look
        const dir = `${this._out}/demo`;
        GLib.mkdir_with_parents(`${dir}/src`, 0o755);
        GLib.file_set_contents(`${dir}/src/server.js`, [
            "import http from 'node:http';", '', 'const PORT = process.env.PORT ?? 8080;', '',
            '// TODO: move routes into their own module', 'const routes = {', "  '/': () => 'Hello from Işıldak',",
            "  '/health': () => 'ok',", '};', '', 'http.createServer((req, res) => {',
            '  const handler = routes[req.url];', '  res.writeHead(handler ? 200 : 404);', "  res.end(handler ? handler() : 'not found');",
            '}).listen(PORT);', '',
        ].join('\n'));
        GLib.file_set_contents(`${dir}/notes.md`, '# Notes\n\n- TODO: write release notes\n- ship v1\n');
        settings.set_strv('file-search-roots', [dir]);
        await type('rg TODO', 1800);
        await this._shotBox(lx, 'file-search');

        // 5. clipboard history with a colour, code and text
        const cb = St.Clipboard.get_default();
        for (const text of ['https://github.com/ensignalp/isildak', 'git commit -m "feat: Işıldak"', '#3a944a', 'Meeting moved to 15:30, room B2']) {
            cb.set_text(St.ClipboardType.CLIPBOARD, text);
            await wait(350);
        }
        if (lx.panel.isOpen) await this._press([Clutter.KEY_Escape]), await this._press([Clutter.KEY_Escape]);
        await wait(300);
        await this._press([Clutter.KEY_Control_L, Clutter.KEY_Super_L, Clutter.KEY_v]);
        await wait(500);
        await this._press([Clutter.KEY_Down]);
        await this._shotBox(lx, 'clipboard');
        await this._press([Clutter.KEY_Escape]);

        // 6. AI against the local mock
        await type('ai ', 300);
        lx.panel.query = 'How do I find the biggest folders in my home directory?';
        await wait(300);
        await this._press([Clutter.KEY_Return]);
        await wait(2500);
        await this._shotBox(lx, 'ai');

        // 7. inline shell command
        await type('>echo "Işıldak on $(uname -s)" && date +%Y', 400);
        await this._press([Clutter.KEY_Return]);
        await wait(1200);
        await this._shotBox(lx, 'shell');

        // 8. system and window commands
        await type('dark', 700);
        await this._shotBox(lx, 'commands');
    }

    /** Quick visual pass: empty box, results, and each theme/selection style. */
    async _design(lx) {
        const seat = Clutter.get_default_backend().get_default_seat();
        this._kbd = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        await wait(300);
        const variants = JSON.parse(GLib.getenv('LL_VARIANTS') || '[{}]');
        for (const [i, v] of variants.entries()) {
            for (const [k, val] of Object.entries(v)) lx.settings.set_value(k, new GLib.Variant(val[0], val[1]));
            await wait(200);
            if (!lx.panel.isOpen) await this._press([Clutter.KEY_Control_L, Clutter.KEY_Super_L, Clutter.KEY_space]);
            if (lx.mode) lx.enterMode(null);
            lx.panel.query = '';
            await wait(500);
            await this._shot(`d${i}-a-empty`);
            lx.panel.query = 'te';
            await wait(1300);
            await this._press([Clutter.KEY_Down]);
            await this._shot(`d${i}-b-results`);
            this._log({variant: i, rows: this._rows(lx).slice(0, 6)});
            await this._press([Clutter.KEY_Escape]);
            await this._press([Clutter.KEY_Escape]);
            await wait(300);
        }
    }

    async _stage3(lx) {
        // A real client window to snap and paste into.
        const pastedFile = `${this._out}/pasted.txt`;
        const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.NONE});
        launcher.setenv('GDK_BACKEND', 'wayland', true);
        this._log({check: 'wayland display', value: GLib.getenv('WAYLAND_DISPLAY')});
        launcher.spawnv(['gjs', '-m', `${HERE}/paste-target.js`, pastedFile]);
        let win = null;
        for (let i = 0; i < 40 && !win; i++) {
            await wait(250);
            win = global.display.focus_window?.get_title() === 'Paste Target' ? global.display.focus_window : null;
        }
        this._log({check: 'test window focused', value: !!win});
        if (!win) return;

        // Window command through the launcher: type it, press Enter.
        await this._press([Clutter.KEY_Control_L, Clutter.KEY_Super_L, Clutter.KEY_space]);
        lx.panel.query = 'left half';
        await wait(500);
        const firstRow = lx.items[0] ? `${lx.items[0].type} | ${lx.items[0].title} | ${lx.items[0].subtitle}` : null;
        await this._press([Clutter.KEY_Return]);
        await wait(500);
        const r = win.get_frame_rect();
        const wa = win.get_work_area_for_monitor(win.get_monitor());
        this._log({check: 'left half via launcher', firstRow, frame: [r.x, r.y, r.width, r.height], workArea: [wa.x, wa.y, wa.width, wa.height],
            ok: r.x === wa.x && r.width === Math.round(wa.width / 2) && r.height === wa.height});
        await this._shot('20-left-half');

        // Window keybinding path: maximize, then restore.
        lx.backends.windows.run('maximize', win);
        await wait(400);
        const maximized = win.is_maximized?.() ?? win.get_maximized() !== 0;
        lx.backends.windows.run('restore', win);
        await wait(400);
        const r2 = win.get_frame_rect();
        this._log({check: 'maximize then restore', maximized, frameAfterRestore: [r2.x, r2.y, r2.width, r2.height]});

        // Clipboard: copy three things the way an app would.
        const cb = St.Clipboard.get_default();
        for (const text of ['first copy', '#ff8800', 'hello isildak']) {
            cb.set_text(St.ClipboardType.CLIPBOARD, text);
            await wait(400);
        }
        this._log({check: 'clipboard history', entries: lx.backends.clipboard.search('').map(e => `${e.kind}:${e.text}`)});

        // Open it directly with Ctrl+Super+V.
        await this._press([Clutter.KEY_Control_L, Clutter.KEY_Super_L, Clutter.KEY_v]);
        await wait(400);
        this._log({check: 'clipboard mode via shortcut', visible: lx.panel.isOpen, mode: lx.mode?.id ?? null,
            rows: this._rows(lx), footer: lx.panel._barNote?.text});

        // Pin the second row ("#ff8800") with Ctrl+Shift+P.
        await this._press([Clutter.KEY_Down]);
        await this._press([Clutter.KEY_Control_L, Clutter.KEY_Shift_L, Clutter.KEY_P]);
        await wait(200);
        this._log({check: 'pin with Ctrl+Shift+P', rows: this._rows(lx), selected: lx.cursor});
        await this._shot('21-clipboard');

        // Filter, then Enter pastes into the test window.
        lx.panel.query = 'hello';
        await wait(400);
        await this._press([Clutter.KEY_Return]);
        await wait(900);
        let pasted = null;
        try {
            pasted = new TextDecoder().decode(GLib.file_get_contents(pastedFile)[1]);
        } catch (_e) {}
        this._log({check: 'Enter pastes into previous window', visible: lx.panel.isOpen, pasted});

        // Typing "clipboard" in the root search offers the mode; Backspace leaves it.
        await this._press([Clutter.KEY_Control_L, Clutter.KEY_Super_L, Clutter.KEY_space]);
        lx.panel.query = 'clipboard';
        await wait(500);
        const offered = this._rows(lx).slice(0, 2);
        await this._press([Clutter.KEY_Return]);
        await wait(400);
        const modeAfterEnter = lx.mode?.id ?? null;
        await this._press([Clutter.KEY_BackSpace]);
        await wait(300);
        this._log({check: 'clipboard command + backspace back', offered, modeAfterEnter, modeAfterBackspace: lx.mode?.id ?? null});
        await this._press([Clutter.KEY_Escape]);
        await this._stage4(lx, win, pastedFile);
    }

    async _stage4(lx, win, pastedFile) {
        const settings = lx.settings;
        const dir = `${this._out}/corpus`;
        GLib.mkdir_with_parents(`${dir}/docs`, 0o755);
        GLib.file_set_contents(`${dir}/docs/notes.txt`, 'first line\nthe isildak needle is here\nthird line\n');
        GLib.file_set_contents(`${dir}/report-2026.md`, '# Report\nnothing to see\n');
        settings.set_strv('file-search-roots', [dir]);
        const open = async () => {
            if (!lx.panel.isOpen) await this._press([Clutter.KEY_Control_L, Clutter.KEY_Super_L, Clutter.KEY_space]);
            if (lx.mode) lx.enterMode(null);
            await wait(150);
        };
        const pick = rows => rows.slice(0, 3);

        // Files mode via the "fd " prefix
        await open();
        lx.panel.query = 'fd note';
        await wait(1500);
        this._log({check: 'fd prefix -> files mode', mode: lx.mode?.id ?? null, entry: lx.panel.query, rows: pick(this._rows(lx)),
            previewVisible: lx.panel.previewVisible, previewHasContent: !!lx.panel._side?.get_child()});
        await this._shot('30-files-preview');

        // Contents mode via "rg " with the matching line highlighted in the preview
        lx.enterMode(null);
        lx.panel.query = 'rg needle';
        await wait(2000);
        this._log({check: 'rg prefix -> contents mode', mode: lx.mode?.id ?? null, rows: pick(this._rows(lx)), selectedLine: lx.items[0]?.line ?? null});
        await this._shot('31-contents-preview');

        // Ctrl+Y toggles the pane
        await this._press([Clutter.KEY_Control_L, Clutter.KEY_y]);
        const afterToggle = lx.panel.previewVisible;
        await this._press([Clutter.KEY_Control_L, Clutter.KEY_y]);
        this._log({check: 'Ctrl+Y toggles preview', afterFirst: afterToggle, afterSecond: lx.panel.previewVisible});

        // Snippet by keyword in the root search, Enter pastes the expanded text
        settings.set_value('snippets', new GLib.Variant('a(sss)', [['Signature', 'sig', 'Best,\n{date}']]));
        await this._press([Clutter.KEY_Escape]);
        await this._press([Clutter.KEY_Escape]);
        await this._press([Clutter.KEY_Escape]);
        await wait(300);
        win.activate(global.get_current_time());
        await wait(300);
        await open();
        lx.panel.query = 'sig';
        await wait(500);
        const snippetRow = this._rows(lx)[0];
        await this._press([Clutter.KEY_Return]);
        await wait(900);
        let pasted = null;
        try {
            pasted = new TextDecoder().decode(GLib.file_get_contents(pastedFile)[1]);
        } catch (_e) {}
        this._log({check: 'snippet keyword + Enter pastes expanded text', snippetRow, pasted});

        // System toggle (isolated keyfile settings, safe to run)
        const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        const before = iface.get_string('color-scheme');
        await open();
        lx.panel.query = 'dark mode';
        await wait(500);
        const darkRow = this._rows(lx)[0];
        await this._press([Clutter.KEY_Return]);
        await wait(400);
        this._log({check: 'dark mode command', darkRow, before, after: iface.get_string('color-scheme')});

        // Only look at radio/power commands, never run them against the real system
        await open();
        for (const q of ['wifi', 'bluetooth', 'shut down', 'lock']) {
            lx.panel.query = q;
            await wait(400);
            this._log({check: `system command listed: ${q}`, rows: this._rows(lx).filter(r => r.startsWith('command')).slice(0, 2)});
        }

        // systemd services (real system bus, read-only listing)
        lx.panel.query = 'svc dbus';
        await wait(1500);
        this._log({check: 'svc prefix -> services', mode: lx.mode?.id ?? null, rows: pick(this._rows(lx))});

        // PackageKit search (read-only)
        lx.enterMode(null);
        lx.panel.query = 'pkg ripgrep';
        await wait(4000);
        this._log({check: 'pkg prefix -> packages', mode: lx.mode?.id ?? null, rows: pick(this._rows(lx))});
        await this._shot('32-packages');
        await this._stage5(lx);
    }

    async _stage5(lx) {
        const settings = lx.settings;
        const enter = async (text, ms = 600) => {
            if (!lx.panel.isOpen) {
                await this._press([Clutter.KEY_Control_L, Clutter.KEY_Super_L, Clutter.KEY_space]);
                await wait(200);
            }
            if (lx.mode) lx.enterMode(null);
            lx.panel.query = text;
            await wait(ms);
        };
        const pick = rows => rows.slice(0, 3);

        // Recent projects from the real editors' records (read-only)
        await enter('pj ', 3500);
        this._log({check: 'pj -> projects', mode: lx.mode?.id ?? null, count: lx.items.filter(i => i.type === 'project').length, rows: pick(this._rows(lx))});

        // Inline shell command
        await enter('>echo isildak-$((6*7)) && pwd', 400);
        const shellMode = lx.mode?.id ?? null;
        await this._press([Clutter.KEY_Return]);
        await wait(1500);
        const run = lx.items[0];
        this._log({check: '>command runs inline', mode: shellMode, row: this._rows(lx)[0], accessory: run?.accessory,
            output: run?.preview?.text, status: run?.preview?.facts?.[0]?.[1]});
        await this._shot('40-shell');

        settings.set_int('terminal-timeout', 2);
        await enter('>sleep 30', 400);
        await this._press([Clutter.KEY_Return]);
        await wait(3200);
        this._log({check: 'shell timeout kills', accessory: lx.items[0]?.accessory, status: lx.items[0]?.preview?.facts?.[0]?.[1]});

        // Script command with an argument and full output
        const scripts = `${this._out}/scripts`;
        GLib.mkdir_with_parents(scripts, 0o755);
        GLib.file_set_contents(`${scripts}/greet.sh`, '#!/bin/sh\n# @raycast.title Greet Someone\n# @isildak.mode fullOutput\n# @isildak.icon 👋\n# @isildak.argument1 { "type": "text", "placeholder": "name" }\necho "Hello, $1 from a script"\n');
        GLib.chmod(`${scripts}/greet.sh`, 0o755);
        settings.set_strv('script-dirs', [scripts]);
        await wait(1200);
        await enter('greet', 500);
        const scriptRow = this._rows(lx)[0];
        await this._press([Clutter.KEY_Return]);
        await wait(300);
        const argMode = lx.mode?.id ?? null;
        lx.panel.query = 'Ada';
        await wait(400);
        await this._press([Clutter.KEY_Return]);
        await wait(1200);
        this._log({check: 'script command with argument', scriptRow, argMode, outputMode: lx.mode?.id ?? null, output: lx.items[0]?.preview?.text});

        // AI against the local mock: streaming, markdown, follow-up keeps thinking blocks
        await enter('ai ', 300);
        lx.panel.query = 'Merhaba?';
        await wait(300);
        await this._press([Clutter.KEY_Return]);
        await wait(2500);
        const first = lx.backends.chat.turns[0];
        lx.panel.query = 'Bir daha';
        await wait(300);
        await this._press([Clutter.KEY_Return]);
        await wait(2500);
        let requests = [];
        try {
            requests = new TextDecoder().decode(GLib.file_get_contents(`${this._out}/claude-requests.jsonl`)[1]).trim().split('\n').map(l => JSON.parse(l));
        } catch (_e) {}
        const r1 = requests[0], r2 = requests[1];
        this._log({check: 'AI streams via SSE', mode: lx.mode?.id ?? null, status: first?.status, answer: first?.answer, turns: lx.backends.chat.turns.length, second: lx.backends.chat.turns[1]?.answer,
            rows: pick(this._rows(lx))});
        this._log({check: 'AI request shape', requests: requests.length, version: r1?.headers['anthropic-version'], beta: r1?.headers['anthropic-beta'],
            model: r1?.body.model, stream: r1?.body.stream, fallbacks: r1?.body.fallbacks, effort: r1?.body.output_config?.effort,
            followUpRoles: r2?.body.messages.map(m => m.role), followUpThinkingSig: r2?.body.messages[1]?.content?.[0]?.signature});
        await this._shot('41-ai');

        // MCP connector: a configured server must appear in the request
        settings.set_value('ai-mcp-servers', new GLib.Variant('a(ss)', [['docs', 'https://mcp.example.com/mcp']]));
        lx.backends.chat.reset();
        lx.panel.query = 'mcp?';
        await wait(300);
        await this._press([Clutter.KEY_Return]);
        await wait(2000);
        try {
            const all = new TextDecoder().decode(GLib.file_get_contents(`${this._out}/claude-requests.jsonl`)[1]).trim().split('\n').map(l => JSON.parse(l));
            const r3 = all.at(-1);
            this._log({check: 'MCP connector request', beta: r3.headers['anthropic-beta'], mcp_servers: r3.body.mcp_servers, tools: r3.body.tools, messages: r3.body.messages.length});
        } catch (e) {
            this._log({check: 'MCP connector request', error: String(e)});
        }

        // GitHub mode (gh may not reach the keyring inside this isolated session)
        await enter('gh ', 6000);
        this._log({check: 'gh mode (informational)', mode: lx.mode?.id ?? null, rows: pick(this._rows(lx))});
    }
}
