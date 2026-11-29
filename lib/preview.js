/*
 * Işıldak, Quick Look style preview pane
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Builds the preview widget for the selected item. All file access is
 * asynchronous and reads at most READ_LIMIT bytes, so previewing a huge or
 * slow file never blocks the shell.
 */

import Clutter from "gi://Clutter";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import Pango from "gi://Pango";
import St from "gi://St";

import { markdownToPango } from "./ai/markup.js";

const READ_LIMIT = 48 * 1024;
const TEXT_LINES = 120;
const CONTEXT_BEFORE = 8;
const CONTEXT_AFTER = 30;
const FOLDER_LIMIT = 60;
const INFO_ATTRIBUTES = "standard::content-type,standard::size,standard::type,standard::icon,time::modified";

const HOME = GLib.get_home_dir();
const tilde = (p) => (p === HOME || p.startsWith(`${HOME}/`) ? `~${p.slice(HOME.length)}` : p);
const escape = (t) => GLib.markup_escape_text(t, -1);

function promisify(start, finish) {
  return new Promise((resolve, reject) => {
    start((source, res) => {
      try {
        resolve(finish(source, res));
      } catch (error) {
        reject(error);
      }
    });
  });
}

function queryInfo(file, cancellable) {
  return promisify(
    (cb) => file.query_info_async(INFO_ATTRIBUTES, Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, cancellable, cb),
    (f, res) => f.query_info_finish(res),
  );
}

async function readHead(file, cancellable) {
  const stream = await promisify((cb) => file.read_async(GLib.PRIORITY_DEFAULT, cancellable, cb), (f, res) => f.read_finish(res));
  try {
    const bytes = await promisify(
      (cb) => stream.read_bytes_async(READ_LIMIT, GLib.PRIORITY_DEFAULT, cancellable, cb),
      (s, res) => s.read_bytes_finish(res),
    );
    return bytes.get_data() ?? new Uint8Array();
  } finally {
    stream.close_async(GLib.PRIORITY_DEFAULT, null, null);
  }
}

async function listFolder(file, cancellable) {
  const enumerator = await promisify(
    (cb) => file.enumerate_children_async("standard::name,standard::type", Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, cancellable, cb),
    (f, res) => f.enumerate_children_finish(res),
  );
  try {
    const infos = await promisify(
      (cb) => enumerator.next_files_async(FOLDER_LIMIT + 1, GLib.PRIORITY_DEFAULT, cancellable, cb),
      (e, res) => e.next_files_finish(res),
    );
    return infos.map((i) => ({ name: i.get_name(), dir: i.get_file_type() === Gio.FileType.DIRECTORY }));
  } finally {
    enumerator.close_async(GLib.PRIORITY_DEFAULT, null, null);
  }
}

/* ───────────── widgets ───────────── */

function pane() {
  return new St.BoxLayout({ orientation: Clutter.Orientation.VERTICAL, style_class: "isildak-preview-body", x_expand: true });
}

function label(text, styleClass, { markup = false, wrap = true } = {}) {
  const l = new St.Label({ style_class: styleClass, x_expand: true });
  if (markup) l.clutter_text.set_markup(text);
  else l.text = text;
  l.clutter_text.set_line_wrap(wrap);
  l.clutter_text.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR);
  l.clutter_text.set_ellipsize(wrap ? Pango.EllipsizeMode.NONE : Pango.EllipsizeMode.END);
  return l;
}

function title(text) {
  return label(text, "isildak-preview-title");
}

function metadata(rows) {
  const box = new St.BoxLayout({ orientation: Clutter.Orientation.VERTICAL, style_class: "isildak-preview-meta" });
  for (const [key, value] of rows) {
    if (value === undefined || value === null || value === "") continue;
    const row = new St.BoxLayout({ style_class: "isildak-preview-meta-row" });
    row.add_child(new St.Label({ text: key, style_class: "isildak-preview-meta-key" }));
    row.add_child(label(String(value), "isildak-preview-meta-value"));
    box.add_child(row);
  }
  return box;
}

function bigIcon(props, size) {
  return new St.Icon({ icon_size: size, style_class: "isildak-preview-icon", x_align: Clutter.ActorAlign.CENTER, ...props });
}

function codeBlock(lines, firstLine, highlightLine = -1) {
  const width = String(firstLine + lines.length).length;
  const markup = lines
    .map((text, i) => {
      const n = firstLine + i;
      const number = `<span alpha="45%">${String(n).padStart(width)}</span>  `;
      const body = escape(text.replace(/\t/g, "    ").slice(0, 400));
      return n === highlightLine ? `${number}<b><span background="#ffd60a55">${body || " "}</span></b>` : `${number}${body}`;
    })
    .join("\n");
  return label(markup, "isildak-preview-code", { markup: true, wrap: false });
}

/* ───────────── builders ───────────── */

async function filePreview(path, line, size, cancellable) {
  const file = Gio.File.new_for_path(path);
  const info = await queryInfo(file, cancellable);
  const type = info.get_content_type() ?? "";
  const isDir = info.get_file_type() === Gio.FileType.DIRECTORY;
  const modified = info.get_modification_date_time()?.to_local().format("%Y-%m-%d %H:%M");
  const box = pane();

  if (isDir) {
    box.add_child(title(`${GLib.path_get_basename(path)}/`));
    const children = await listFolder(file, cancellable);
    children.sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name));
    const shown = children.slice(0, FOLDER_LIMIT).map((c) => `${c.dir ? "▸ " : "   "}${c.name}${c.dir ? "/" : ""}`);
    if (children.length > FOLDER_LIMIT) shown.push("   …");
    box.add_child(label(shown.join("\n") || "(empty folder)", "isildak-preview-code", { wrap: false }));
    box.add_child(metadata([["Where", tilde(GLib.path_get_dirname(path))], ["Modified", modified]]));
    return box;
  }

  const meta = metadata([
    ["Kind", Gio.content_type_get_description(type)],
    ["Size", GLib.format_size(info.get_size())],
    ["Modified", modified],
    ["Where", tilde(GLib.path_get_dirname(path))],
  ]);

  if (type.startsWith("image/")) {
    box.add_child(bigIcon({ gicon: Gio.FileIcon.new(file) }, size));
    box.add_child(title(GLib.path_get_basename(path)));
    box.add_child(meta);
    return box;
  }

  const isText = Gio.content_type_is_a(type, "text/plain") || type === "application/json" || type.endsWith("+xml");
  if (isText || line) {
    const data = await readHead(file, cancellable);
    if (!data.includes(0)) {
      const lines = new TextDecoder("utf-8", { fatal: false }).decode(data).split("\n");
      box.add_child(title(GLib.path_get_basename(path)));
      if (line && line <= lines.length) {
        const from = Math.max(1, line - CONTEXT_BEFORE);
        box.add_child(codeBlock(lines.slice(from - 1, line + CONTEXT_AFTER), from, line));
      } else {
        box.add_child(codeBlock(lines.slice(0, TEXT_LINES), 1));
      }
      box.add_child(meta);
      return box;
    }
  }

  box.add_child(bigIcon({ gicon: info.get_icon() }, Math.min(size, 128)));
  box.add_child(title(GLib.path_get_basename(path)));
  box.add_child(meta);
  return box;
}

function clipPreview(entry, size) {
  const box = pane();
  if (entry.kind === "image") {
    box.add_child(bigIcon({ gicon: Gio.FileIcon.new(Gio.File.new_for_path(entry.path)) }, size));
    box.add_child(metadata([["Type", entry.mime], ["Size", GLib.format_size(entry.bytes ?? 0)]]));
    return box;
  }
  if (entry.kind === "color") {
    const swatch = new St.Widget({ style_class: "isildak-preview-swatch", height: 140, x_expand: true });
    swatch.set_style(`background-color: ${entry.text.trim().replace(/[;{}]/g, "")};`);
    box.add_child(swatch);
    box.add_child(title(entry.text.trim()));
    return box;
  }
  box.add_child(label(entry.text.slice(0, 20000), "isildak-preview-text"));
  box.add_child(metadata([["Characters", entry.text.length], ["Lines", entry.text.split("\n").length]]));
  return box;
}

function appPreview(appData) {
  const box = pane();
  const icon = appData.shellApp?.create_icon_texture(96) ?? bigIcon({ gicon: appData.desktopInfo.get_icon() }, 96);
  icon.x_align = Clutter.ActorAlign.CENTER;
  box.add_child(icon);
  box.add_child(title(appData.name));
  if (appData.description) box.add_child(label(appData.description, "isildak-preview-text"));
  box.add_child(metadata([
    ["Kind", appData.genericName],
    ["Command", appData.executable],
    ["Desktop file", appData.id],
    ["Keywords", appData.keywords.join(", ")],
  ]));
  return box;
}

function factsPreview(heading, text, facts) {
  const box = pane();
  box.add_child(title(heading));
  if (text) box.add_child(label(text, "isildak-preview-text"));
  box.add_child(metadata(facts));
  return box;
}

const OUTPUT_LINES = 400;

function outputPreview(p) {
  const box = pane();
  box.add_child(label(p.title, "isildak-preview-title", { wrap: true }));
  const lines = p.text.split("\n");
  const shown = lines.length > OUTPUT_LINES ? ["…", ...lines.slice(-OUTPUT_LINES)] : lines;
  box.add_child(label(shown.join("\n") || "(no output)", "isildak-preview-code", { wrap: true }));
  box.add_child(metadata(p.facts ?? []));
  return box;
}

const STATUS_NOTE = { streaming: "…", error: "⚠ ", refused: "⚠ ", cancelled: "⏹ " };

function chatPreview(p) {
  const box = pane();
  for (const turn of p.turns) {
    box.add_child(label(`<b>${GLib.markup_escape_text(turn.question, -1)}</b>`, "isildak-chat-question", { markup: true }));
    if (turn.tools?.length) box.add_child(label(`Used ${turn.tools.join(", ")}`, "isildak-chat-note"));
    if (turn.answer) box.add_child(label(markdownToPango(turn.answer), "isildak-chat-answer", { markup: true }));
    if (turn.status === "streaming" && !turn.answer) box.add_child(label("Thinking…", "isildak-chat-note"));
    if (turn.error) box.add_child(label(`${STATUS_NOTE[turn.status] ?? ""}${turn.error}`, "isildak-chat-note"));
  }
  if (p.turns.length === 0) box.add_child(label("Ask a question. Answers stream in here; follow-ups keep the context.", "isildak-chat-note"));
  box.add_child(metadata([["Model", p.model]]));
  return box;
}

/**
 * @returns {Promise<St.Widget|null>} null when the item has nothing to preview
 */
export async function buildPreview(item, { size = 300, cancellable = null } = {}) {
  if (!item) return null;
  if (item.previewLoader) {
    const p = await item.previewLoader(cancellable);
    return factsPreview(p.title, p.text, p.facts);
  }
  if (item.preview?.kind === "output") return outputPreview(item.preview);
  if (item.preview?.kind === "chat") return chatPreview(item.preview);
  if (item.preview?.kind === "facts") return factsPreview(item.preview.title, item.preview.text, item.preview.facts);
  if (item.preview?.kind === "text") return factsPreview(item.title, item.preview.text, item.preview.facts ?? []);
  if (item.entry) return clipPreview(item.entry, size);
  if (item.appData) return appPreview(item.appData);
  if (item.path) return filePreview(item.path, item.line ?? 0, size, cancellable);
  return null;
}
