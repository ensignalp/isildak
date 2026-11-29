// Test-only GTK window used by the e2e run: records what gets pasted into it.
import Gtk from "gi://Gtk?version=4.0";
import GLib from "gi://GLib";

const out = ARGV[0];
const app = new Gtk.Application({ application_id: "dev.isildak.PasteTarget" });
app.connect("activate", () => {
  const win = new Gtk.ApplicationWindow({ application: app, title: "Paste Target", default_width: 700, default_height: 500 });
  const view = new Gtk.TextView();
  view.buffer.connect("changed", () => GLib.file_set_contents(out, view.buffer.text));
  win.set_child(view);
  win.present();
  view.grab_focus();
});
app.run([]);
