/*
 * Işıldak, small promise wrappers around Gio.DBus
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 */

import Gio from "gi://Gio";
import GLib from "gi://GLib";

export function busFor(scope) {
  return scope === "system" ? Gio.DBus.system : Gio.DBus.session;
}

/** Resolves with the unpacked reply tuple. */
export function call(bus, name, path, iface, method, params = null, replyType = null, {
  flags = Gio.DBusCallFlags.NONE, timeout = 10000, cancellable = null,
} = {}) {
  return new Promise((resolve, reject) => {
    bus.call(name, path, iface, method, params, replyType ? new GLib.VariantType(replyType) : null,
      flags, timeout, cancellable, (connection, res) => {
        try {
          const reply = connection.call_finish(res);
          resolve(reply ? reply.deepUnpack() : []);
        } catch (error) {
          reject(error);
        }
      });
  });
}

export async function getProperty(bus, name, path, iface, prop) {
  const [value] = await call(bus, name, path, "org.freedesktop.DBus.Properties", "Get",
    new GLib.Variant("(ss)", [iface, prop]), "(v)");
  return value.deepUnpack();
}

export function setProperty(bus, name, path, iface, prop, variant) {
  return call(bus, name, path, "org.freedesktop.DBus.Properties", "Set",
    new GLib.Variant("(ssv)", [iface, prop, variant]), null,
    { flags: Gio.DBusCallFlags.ALLOW_INTERACTIVE_AUTHORIZATION });
}

/** Human-readable reason from a GDBus error. */
export function errorMessage(error) {
  if (error instanceof GLib.Error) Gio.DBusError.strip_remote_error(error);
  return error?.message ?? String(error);
}
