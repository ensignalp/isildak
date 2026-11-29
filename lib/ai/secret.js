/*
 * Işıldak, API keys and tokens in the GNOME keyring
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Secrets never go into GSettings (plain text in dconf). Used from both the
 * shell (lookup) and the preferences window (store/clear).
 */

import GLib from "gi://GLib";
import Secret from "gi://Secret?version=1";

const SCHEMA = new Secret.Schema("org.gnome.shell.extensions.isildak", Secret.SchemaFlags.NONE, {
  kind: Secret.SchemaAttributeType.STRING,
  name: Secret.SchemaAttributeType.STRING,
});

/** kind: "anthropic" (name "api-key") or "mcp" (name = server name). */
export function lookupSecret(kind, name) {
  return new Promise((resolve) => {
    Secret.password_lookup(SCHEMA, { kind, name }, null, (_s, res) => {
      try {
        resolve(Secret.password_lookup_finish(res) || null);
      } catch (_error) {
        resolve(null);
      }
    });
  });
}

export function storeSecret(kind, name, label, value) {
  return new Promise((resolve, reject) => {
    Secret.password_store(SCHEMA, { kind, name }, Secret.COLLECTION_DEFAULT, label, value, null, (_s, res) => {
      try {
        resolve(Secret.password_store_finish(res));
      } catch (error) {
        reject(error);
      }
    });
  });
}

export function clearSecret(kind, name) {
  return new Promise((resolve) => {
    Secret.password_clear(SCHEMA, { kind, name }, null, (_s, res) => {
      try {
        resolve(Secret.password_clear_finish(res));
      } catch (_error) {
        resolve(false);
      }
    });
  });
}

/** The Anthropic key: keyring first, then ANTHROPIC_API_KEY from the session environment. */
export async function anthropicKey() {
  return (await lookupSecret("anthropic", "api-key")) ?? GLib.getenv("ANTHROPIC_API_KEY") ?? null;
}
