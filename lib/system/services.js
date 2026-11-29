/*
 * Işıldak, systemd services
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Lists loaded .service units from the system and user managers over D-Bus.
 * Start/stop/restart on system units goes through polkit, which shows
 * GNOME's authentication dialog when needed.
 */

import Gio from "gi://Gio";
import GLib from "gi://GLib";

import { busFor, call, errorMessage } from "./dbus.js";

const SYSTEMD = ["org.freedesktop.systemd1", "/org/freedesktop/systemd1", "org.freedesktop.systemd1.Manager"];
const CACHE_MS = 4000;

export class Services {
  constructor() {
    this._cache = null;
    this._cachedAt = 0;
    this._pending = null;
  }

  invalidate() {
    this._cache = null;
  }

  /** [{name, description, active, sub, scope}] from both managers. */
  list() {
    if (this._cache && Date.now() - this._cachedAt < CACHE_MS) return Promise.resolve(this._cache);
    if (this._pending) return this._pending;
    const one = (scope) =>
      call(busFor(scope), ...SYSTEMD, "ListUnits", null, "(a(ssssssouso))")
        .then(([units]) =>
          units
            .filter(([name, , load]) => name.endsWith(".service") && load === "loaded")
            .map(([name, description, , active, sub]) => ({ name, description, active, sub, scope })))
        .catch(() => []);
    this._pending = Promise.all([one("user"), one("system")])
      .then(([user, system]) => {
        this._cache = [...user, ...system];
        this._cachedAt = Date.now();
        return this._cache;
      })
      .finally(() => (this._pending = null));
    return this._pending;
  }

  /** method: StartUnit | StopUnit | RestartUnit */
  run(unit, method) {
    this.invalidate();
    return call(busFor(unit.scope), ...SYSTEMD, method, new GLib.Variant("(ss)", [unit.name, "replace"]), "(o)", {
      flags: Gio.DBusCallFlags.ALLOW_INTERACTIVE_AUTHORIZATION,
      timeout: 60000,
    }).catch((error) => {
      throw new Error(errorMessage(error));
    });
  }
}
