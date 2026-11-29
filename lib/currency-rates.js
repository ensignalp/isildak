/*
 * Işıldak, exchange-rate provider
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Daily ECB reference rates from api.frankfurter.dev (no API key). Rates are
 * kept in memory and in ~/.cache/isildak/rates.json, refreshed at
 * most every RATE_TTL_MS, and fetched asynchronously with libsoup so a slow
 * network never stalls the shell. Only the base currency goes over the wire.
 */

import GLib from "gi://GLib";
import Gio from "gi://Gio";

import { cachePath, readJson, writeJson } from "./storage.js";

const BASE = "EUR";
const RATES_URL = `https://api.frankfurter.dev/v1/latest?base=${BASE}`;
const RATE_TTL_MS = 12 * 60 * 60 * 1000;
const RETRY_AFTER_FAILURE_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_S = 8;
const CACHE_FILE = "rates.json";

export class CurrencyRates {
  constructor() {
    this._rates = null; // { base, date, fetchedAt, rates }
    this._pending = null;
    this._lastFailure = 0;
    this._cancellable = new Gio.Cancellable();
    this._session = null;
    this._loadedFromDisk = false;
  }

  /** Rates if already known (possibly stale), otherwise null. Never blocks. */
  get current() {
    return this._rates;
  }

  /** True right after a failed fetch, so callers can say "offline". */
  get recentlyFailed() {
    return Date.now() - this._lastFailure < RETRY_AFTER_FAILURE_MS;
  }

  get isFresh() {
    return !!this._rates && Date.now() - this._rates.fetchedAt < RATE_TTL_MS;
  }

  /**
   * Resolves with rates, loading from disk and the network as needed.
   * Concurrent callers share one request.
   */
  ensure() {
    if (this.isFresh) return Promise.resolve(this._rates);
    if (this._pending) return this._pending;
    this._pending = this._refresh().finally(() => {
      this._pending = null;
    });
    return this._pending;
  }

  dispose() {
    this._cancellable.cancel();
    this._session?.abort();
    this._session = null;
  }

  async _refresh() {
    if (!this._loadedFromDisk) {
      this._loadedFromDisk = true;
      const cached = await readJson(cachePath(CACHE_FILE));
      if (cached && cached.rates && cached.base === BASE) this._rates = cached;
      if (this.isFresh) return this._rates;
    }
    if (Date.now() - this._lastFailure < RETRY_AFTER_FAILURE_MS) return this._rates;

    try {
      const body = await this._fetch(RATES_URL);
      const parsed = JSON.parse(body);
      if (!parsed || typeof parsed.rates !== "object") throw new Error("bad payload");
      this._rates = {
        base: parsed.base || BASE,
        date: parsed.date || "",
        fetchedAt: Date.now(),
        rates: parsed.rates,
      };
      writeJson(cachePath(CACHE_FILE), this._rates);
    } catch (error) {
      if (!this._cancellable.is_cancelled())
        console.debug(`[Işıldak] Currency rates unavailable: ${error.message}`);
      this._lastFailure = Date.now();
    }
    return this._rates;
  }

  async _fetch(url) {
    const { default: Soup } = await import("gi://Soup?version=3.0");
    if (!this._session) {
      this._session = new Soup.Session({
        timeout: REQUEST_TIMEOUT_S,
        user_agent: "isildak",
      });
    }
    const message = Soup.Message.new("GET", url);
    const bytes = await new Promise((resolve, reject) => {
      this._session.send_and_read_async(
        message,
        GLib.PRIORITY_DEFAULT,
        this._cancellable,
        (session, result) => {
          try {
            resolve(session.send_and_read_finish(result));
          } catch (error) {
            reject(error);
          }
        },
      );
    });
    if (message.get_status() !== Soup.Status.OK)
      throw new Error(`HTTP ${message.get_status()}`);
    return new TextDecoder().decode(bytes.get_data());
  }
}
