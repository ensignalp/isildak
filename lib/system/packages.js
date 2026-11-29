/*
 * Işıldak, package search via PackageKit
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Distribution-neutral: asks PackageKit (dnf, apt, zypper, … backends) over
 * D-Bus. Only searching happens here; installing is handed to GNOME Software.
 */

import Gio from "gi://Gio";
import GLib from "gi://GLib";

import { call } from "./dbus.js";

const PK = "org.freedesktop.PackageKit";
const TRANSACTION = "org.freedesktop.PackageKit.Transaction";
// PK_FILTER_ENUM: NEWEST = 16, ARCH = 18, NOT_SOURCE = 21 (bitfield = 1 << enum)
const FILTER = (1 << 16) | (1 << 18) | (1 << 21);
const INFO_INSTALLED = 1;
const TIMEOUT_MS = 20000;

/** "name;version;arch;repo" -> parts */
export function parsePackageId(id) {
  const [name = "", version = "", arch = "", repo = ""] = id.split(";");
  return { name, version, arch, repo };
}

export class PackageSearch {
  /**
   * @returns {Promise<{name, version, arch, repo, summary, installed}[]>}
   */
  async search(query, cancellable) {
    const bus = Gio.DBus.system;
    const [path] = await call(bus, PK, "/org/freedesktop/PackageKit", PK, "CreateTransaction", null, "(o)");
    const found = new Map();

    return new Promise((resolve, reject) => {
      let timeoutId = 0;
      let cancelId = 0;
      const subscription = bus.signal_subscribe(PK, TRANSACTION, null, path, null, Gio.DBusSignalFlags.NONE,
        (_c, _sender, _path, _iface, signal, params) => {
          if (signal === "Package") {
            const [info, id, summary] = params.deepUnpack();
            const pkg = parsePackageId(id);
            const installed = info === INFO_INSTALLED || pkg.repo.startsWith("installed");
            const previous = found.get(pkg.name);
            if (!previous || installed) found.set(pkg.name, { ...pkg, summary, installed });
          } else if (signal === "Finished") {
            finish(null);
          } else if (signal === "ErrorCode") {
            finish(new Error(params.deepUnpack()[1]));
          }
        });
      let done = false;
      const finish = (error) => {
        if (done) return; // ErrorCode is followed by Finished
        done = true;
        bus.signal_unsubscribe(subscription);
        if (timeoutId) GLib.Source.remove(timeoutId);
        timeoutId = 0;
        if (cancelId) cancellable.disconnect(cancelId);
        cancelId = 0;
        if (error) reject(error);
        else resolve([...found.values()]);
      };
      timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TIMEOUT_MS, () => {
        timeoutId = 0;
        finish(new Error("PackageKit timed out"));
        return GLib.SOURCE_REMOVE;
      });
      if (cancellable) {
        cancelId = cancellable.connect(() => {
          call(bus, PK, path, TRANSACTION, "Cancel").catch(() => {});
        });
      }
      call(bus, PK, path, TRANSACTION, "SearchNames", new GLib.Variant("(tas)", [FILTER, [query]])).catch(finish);
    });
  }
}

/** Install command for the clipboard, matched to the system's package tool. */
export function installCommand(name, findProgram) {
  if (findProgram("dnf")) return `sudo dnf install ${name}`;
  if (findProgram("apt")) return `sudo apt install ${name}`;
  if (findProgram("zypper")) return `sudo zypper install ${name}`;
  if (findProgram("pacman")) return `sudo pacman -S ${name}`;
  return name;
}
