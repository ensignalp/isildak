/*
 * Işıldak, system toggles, power actions and Bluetooth devices
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Everything goes through the same D-Bus services and GSettings keys that
 * GNOME's own Quick Settings use, so states stay in sync with the panel.
 * Shut down, restart and log out ask GNOME's session manager, which shows
 * its usual confirmation dialog.
 */

import Gio from "gi://Gio";
import GLib from "gi://GLib";

import { busFor, call, errorMessage, getProperty, setProperty } from "./dbus.js";

const NM = ["org.freedesktop.NetworkManager", "/org/freedesktop/NetworkManager", "org.freedesktop.NetworkManager"];
const RFKILL = ["org.gnome.SettingsDaemon.Rfkill", "/org/gnome/SettingsDaemon/Rfkill", "org.gnome.SettingsDaemon.Rfkill"];
const SESSION = ["org.gnome.SessionManager", "/org/gnome/SessionManager", "org.gnome.SessionManager"];
const LOGIN1 = ["org.freedesktop.login1", "/org/freedesktop/login1", "org.freedesktop.login1.Manager"];

function lookupSettings(schemaId) {
  const schema = Gio.SettingsSchemaSource.get_default().lookup(schemaId, true);
  return schema ? new Gio.Settings({ settings_schema: schema }) : null;
}

function spawn(argv) {
  try {
    Gio.Subprocess.new(argv, Gio.SubprocessFlags.NONE);
  } catch (error) {
    console.debug(`[Işıldak] Could not run ${argv[0]}: ${error.message}`);
  }
}

export class SystemControls {
  /** @param {{notify: (title: string, body?: string) => void, osd: (icon: string, label: string) => void, lock: () => void}} ui */
  constructor(ui) {
    this._ui = ui;
    this._interface = lookupSettings("org.gnome.desktop.interface");
    this._notifications = lookupSettings("org.gnome.desktop.notifications");
    this._color = lookupSettings("org.gnome.settings-daemon.plugins.color");
    this._state = { wifi: null, bluetoothOff: null, airplane: null, devices: [] };
  }

  /** Re-reads radio states and paired devices; cheap, called when the launcher opens. */
  refresh() {
    const sys = Gio.DBus.system;
    const ses = Gio.DBus.session;
    getProperty(sys, ...NM, "WirelessEnabled").then((v) => (this._state.wifi = v)).catch(() => (this._state.wifi = null));
    getProperty(ses, ...RFKILL, "BluetoothAirplaneMode").then((v) => (this._state.bluetoothOff = v)).catch(() => (this._state.bluetoothOff = null));
    getProperty(ses, ...RFKILL, "AirplaneMode").then((v) => (this._state.airplane = v)).catch(() => (this._state.airplane = null));
    call(sys, "org.bluez", "/", "org.freedesktop.DBus.ObjectManager", "GetManagedObjects", null, "(a{oa{sa{sv}}})")
      .then(([objects]) => {
        this._state.devices = Object.entries(objects)
          .map(([path, ifaces]) => [path, ifaces["org.bluez.Device1"]])
          .filter(([, dev]) => dev && (dev.Paired?.deepUnpack() || dev.Bonded?.deepUnpack()))
          .map(([path, dev]) => ({
            path,
            name: (dev.Alias ?? dev.Name)?.deepUnpack() ?? "Device",
            connected: dev.Connected?.deepUnpack() ?? false,
            icon: dev.Icon?.deepUnpack() ?? "bluetooth",
          }));
      })
      .catch(() => (this._state.devices = []));
  }

  /** Command descriptors: {id, title, subtitle, iconName, keywords, run}. */
  commands() {
    const list = [];
    const add = (id, title, subtitle, iconName, keywords, run) => list.push({ id, title, subtitle, iconName, keywords, run });
    const s = this._state;

    if (this._interface) {
      const dark = this._interface.get_string("color-scheme") === "prefer-dark";
      add("dark-mode", `Turn Dark Mode ${dark ? "Off" : "On"}`, "Appearance", "weather-clear-night-symbolic", "theme light style karanlık",
        () => this._toggleSetting(this._interface, "color-scheme", dark ? "default" : "prefer-dark", "weather-clear-night-symbolic", dark ? "Light style" : "Dark style"));
    }
    if (this._notifications) {
      const dnd = !this._notifications.get_boolean("show-banners");
      add("dnd", `Turn Do Not Disturb ${dnd ? "Off" : "On"}`, "Notifications", "notifications-disabled-symbolic", "dnd focus quiet notifications",
        () => this._toggleSetting(this._notifications, "show-banners", dnd, "notifications-disabled-symbolic", dnd ? "Notifications on" : "Do Not Disturb"));
    }
    if (this._color) {
      const night = this._color.get_boolean("night-light-enabled");
      add("night-light", `Turn Night Light ${night ? "Off" : "On"}`, "Display", "night-light-symbolic", "blue light warm screen",
        () => this._toggleSetting(this._color, "night-light-enabled", !night, "night-light-symbolic", night ? "Night Light off" : "Night Light on"));
    }
    if (s.wifi !== null) {
      add("wifi", `Turn Wi-Fi ${s.wifi ? "Off" : "On"}`, "Network", "network-wireless-symbolic", "wifi wi-fi wireless wlan internet kablosuz",
        () => this._setRadio(Gio.DBus.system, NM, "WirelessEnabled", !s.wifi, "network-wireless-symbolic", s.wifi ? "Wi-Fi off" : "Wi-Fi on"));
    }
    if (s.bluetoothOff !== null) {
      add("bluetooth", `Turn Bluetooth ${s.bluetoothOff ? "On" : "Off"}`, "Bluetooth", "bluetooth-active-symbolic", "bt wireless",
        () => this._setRadio(Gio.DBus.session, RFKILL, "BluetoothAirplaneMode", !s.bluetoothOff, "bluetooth-active-symbolic", s.bluetoothOff ? "Bluetooth on" : "Bluetooth off"));
    }
    if (s.airplane !== null) {
      add("airplane", `Turn Airplane Mode ${s.airplane ? "Off" : "On"}`, "Network", "airplane-mode-symbolic", "flight offline uçak",
        () => this._setRadio(Gio.DBus.session, RFKILL, "AirplaneMode", !s.airplane, "airplane-mode-symbolic", s.airplane ? "Airplane mode off" : "Airplane mode on"));
    }
    for (const dev of s.devices) {
      const verb = dev.connected ? "Disconnect" : "Connect";
      add(`bt-${dev.path}`, `${verb} ${dev.name}`, `Bluetooth device · ${dev.connected ? "connected" : "paired"}`,
        "bluetooth-active-symbolic", `bluetooth bt device headphones ${dev.icon}`, () => this._bluetoothDevice(dev, verb));
    }

    add("lock", "Lock Screen", "Power", "system-lock-screen-symbolic", "power kilitle", () => this._ui.lock());
    add("suspend", "Suspend", "Power", "media-playback-pause-symbolic", "sleep power uyku",
      () => this._callAndReport(Gio.DBus.system, LOGIN1, "Suspend", new GLib.Variant("(b)", [true]), "Suspend"));
    add("logout", "Log Out…", "Power · asks for confirmation", "system-log-out-symbolic", "sign out session power",
      () => this._callAndReport(Gio.DBus.session, SESSION, "Logout", new GLib.Variant("(u)", [0]), "Log out"));
    add("restart", "Restart…", "Power · asks for confirmation", "system-reboot-symbolic", "reboot power yeniden",
      () => this._callAndReport(Gio.DBus.session, SESSION, "Reboot", null, "Restart"));
    add("shutdown", "Shut Down…", "Power · asks for confirmation", "system-shutdown-symbolic", "power off halt kapat",
      () => this._callAndReport(Gio.DBus.session, SESSION, "Shutdown", null, "Shut down"));

    add("wifi-settings", "Wi-Fi Settings", "Settings", "network-wireless-symbolic", "wifi wi-fi networks connect ssid",
      () => spawn(["gnome-control-center", "wifi"]));
    add("bluetooth-settings", "Bluetooth Settings", "Settings", "bluetooth-active-symbolic", "pair devices",
      () => spawn(["gnome-control-center", "bluetooth"]));
    add("trash", "Open Trash", "Files", "user-trash-symbolic", "bin deleted çöp",
      () => Gio.AppInfo.launch_default_for_uri("trash:///", null));
    return list;
  }

  _toggleSetting(settings, key, value, icon, label) {
    if (typeof value === "boolean") settings.set_boolean(key, value);
    else settings.set_string(key, value);
    this._ui.osd(icon, label);
  }

  _setRadio(bus, target, prop, value, icon, label) {
    setProperty(bus, ...target, prop, new GLib.Variant("b", value))
      .then(() => this._ui.osd(icon, label))
      .catch((error) => this._ui.notify(`${label} failed`, errorMessage(error)));
  }

  _callAndReport(bus, target, method, params, label) {
    call(bus, ...target, method, params, null, { flags: Gio.DBusCallFlags.ALLOW_INTERACTIVE_AUTHORIZATION })
      .catch((error) => this._ui.notify(`${label} failed`, errorMessage(error)));
  }

  _bluetoothDevice(dev, verb) {
    this._ui.osd("bluetooth-active-symbolic", `${verb === "Connect" ? "Connecting" : "Disconnecting"} ${dev.name}…`);
    call(Gio.DBus.system, "org.bluez", dev.path, "org.bluez.Device1", verb, null, null, { timeout: 30000 })
      .then(() => this._ui.osd("bluetooth-active-symbolic", `${dev.name} ${verb === "Connect" ? "connected" : "disconnected"}`))
      .catch((error) => this._ui.notify(`${verb} ${dev.name} failed`, errorMessage(error)));
  }
}
