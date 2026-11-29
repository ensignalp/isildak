/*
 * Işıldak, long-lived services the launcher talks to
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Everything that outlives one search: file index access, exchange rates,
 * launch history, clipboard history, window placement, system services,
 * editor projects, GitHub, script commands and the AI conversation.
 */

import { AIChat } from "../ai/chat.js";
import { ClipboardService } from "../clipboard/service.js";
import { CurrencyRates } from "../currency-rates.js";
import { GitHub } from "../dev/github.js";
import { ProjectIndex } from "../dev/projects.js";
import { FileFinder } from "../files/finder.js";
import { AppCatalog } from "../providers/apps.js";
import { ScriptIndex } from "../scripts/loader.js";
import { SystemControls } from "../system/controls.js";
import { PackageSearch } from "../system/packages.js";
import { Services } from "../system/services.js";
import { WindowManager } from "../windows/manager.js";
import { LaunchHistory } from "./history.js";

export class Backends {
  /**
   * @param {Gio.Settings} settings
   * @param {{notify, osd, lock}} shell  small shell helpers (Main.notify, OSD, lock)
   */
  constructor(settings, shell) {
    this.apps = new AppCatalog();
    this.files = new FileFinder();
    this.rates = new CurrencyRates();
    this.history = new LaunchHistory();
    this.clipboard = new ClipboardService(settings);
    this.windows = new WindowManager(settings);
    this.services = new Services();
    this.packages = new PackageSearch();
    this.system = new SystemControls(shell);
    this.projects = new ProjectIndex();
    this.github = new GitHub();
    this.scripts = new ScriptIndex(() => settings.get_strv("script-dirs"));
    this.chat = new AIChat(settings);

    this.clipboard.start();
    this.windows.enableKeybindings();
    this.scripts.start();
  }

  close() {
    this.chat.dispose();
    this.scripts.dispose();
    this.clipboard.stop();
    this.windows.disable();
    this.files.close();
    this.rates.dispose();
    this.history.close();
    this.apps.destroy();
  }
}
