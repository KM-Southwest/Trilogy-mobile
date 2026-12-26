/**
 * Client Supabase ringan untuk Android MVP (PWA).
 * Kompatibel dengan endpoint pada `shell/cloud/client.py` & `supabase_schema.sql`.
 */

(function (global) {
  "use strict";

  const DEFAULT_SUPABASE_URL = "https://gjvaytafdfooeskvpwuz.supabase.co";
  const DEFAULT_SUPABASE_KEY = "sb_publishable_9wQ2WiStCQv4hWKgDMMPUw_HqqO3ITL";
  const CFG_STORAGE_KEY = "tw_android_cloud_cfg_v1";

  function loadConfig() {
    const defaults = {
      supabase_url: DEFAULT_SUPABASE_URL,
      supabase_key: DEFAULT_SUPABASE_KEY,
      user_id: "",
      user_email: "",
      access_token: "",
      refresh_token: "",
      encrypt_records: true,
      last_sync_at: {},
    };
    try {
      const raw = localStorage.getItem(CFG_STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      return { ...defaults, ...parsed, last_sync_at: parsed.last_sync_at || {} };
    } catch {
      return defaults;
    }
  }

  function saveConfig(cfg) {
    localStorage.setItem(CFG_STORAGE_KEY, JSON.stringify(cfg));
  }

  class SupabaseError extends Error {
    constructor(message, status = 0) {
      super(message);
      this.name = "SupabaseError";
      this.status = status;
    }
  }

  class SupabaseClient {
    constructor(cfg) {
      this.cfg = cfg || loadConfig();
    }

    isSignedIn() {
      return Boolean(this.cfg.user_id && this.cfg.access_token);
    }

    _base() {
      return String(this.cfg.supabase_url || DEFAULT_SUPABASE_URL).replace(/\/+$/, "");
    }

    _headers({ auth = true, contentType = "application/json", extra = {} } = {}) {
      const h = {
        apikey: this.cfg.supabase_key || DEFAULT_SUPABASE_KEY,
        "Content-Type": contentType,
        ...extra,
      };
      if (auth && this.cfg.access_token) {
        h["Authorization"] = `Bearer ${this.cfg.access_token}`;
      }
      return h;
    }

    async _request(method, path, { body = null, headers = null, auth = true, retry = true } = {}) {
      const url = `${this._base()}${path}`;
      const res = await fetch(url, {
        method,
        headers: headers || this._headers({ auth }),
        body: body != null ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
      });

      if (res.status === 401 && auth && retry && this.cfg.refresh_token) {
        const refreshed = await this.refreshSession();
        if (refreshed) {
          return this._request(method, path, { body, headers: null, auth, retry: false });
        }
      }

      if (!res.ok) {
        let detail = "";
        try {
          detail = await res.text();
        } catch {}
        throw new SupabaseError(`HTTP ${res.status}: ${detail || res.statusText}`, res.status);
      }

      if (res.status === 204) return null;
      const text = await res.text();
      if (!text) return null;
      try {
        return JSON.parse(text);
      } catch {
        return text;
      }
    }

    _applyAuth(data, fallbackEmail = "") {
      if (data && data.access_token) {
        this.cfg.access_token = data.access_token;
        this.cfg.refresh_token = data.refresh_token || this.cfg.refresh_token || "";
        const user = data.user || {};
        this.cfg.user_id = String(user.id || this.cfg.user_id || "");
        this.cfg.user_email = String(user.email || fallbackEmail || this.cfg.user_email || "");
        saveConfig(this.cfg);
      }
    }

    async signIn(email, password) {
      const cleanEmail = String(email || "").trim();
      const data = await this._request("POST", "/auth/v1/token?grant_type=password", {
        body: { email: cleanEmail, password },
        auth: false,
      });
      this._applyAuth(data, cleanEmail);
      return data;
    }

    async signUp(email, password) {
      const cleanEmail = String(email || "").trim();
      const data = await this._request("POST", "/auth/v1/signup", {
        body: { email: cleanEmail, password },
        auth: false,
      });
      this._applyAuth(data, cleanEmail);
      return data;
    }

    async refreshSession() {
      if (!this.cfg.refresh_token) return false;
      try {
        const data = await this._request("POST", "/auth/v1/token?grant_type=refresh_token", {
          body: { refresh_token: this.cfg.refresh_token },
          auth: false,
          retry: false,
        });
        this._applyAuth(data);
        return true;
      } catch {
        return false;
      }
    }

    signOut() {
      this.cfg.access_token = "";
      this.cfg.refresh_token = "";
      this.cfg.user_id = "";
      this.cfg.user_email = "";
      saveConfig(this.cfg);
    }

    async pushDeltaRecords(records) {
      if (!this.isSignedIn()) {
        throw new SupabaseError("Silakan login ke akun Supabase terlebih dahulu.");
      }
      if (!records || records.length === 0) return 0;
      await this._request("POST", "/rest/v1/sync_records", {
        body: records,
        headers: this._headers({
          extra: { Prefer: "resolution=merge-duplicates,return=minimal" },
        }),
      });
      return records.length;
    }

    async pullDeltaRecords(moduleKey, sinceIso = "") {
      if (!this.isSignedIn()) {
        throw new SupabaseError("Silakan login ke akun Supabase terlebih dahulu.");
      }
      const params = new URLSearchParams({
        user_id: `eq.${this.cfg.user_id}`,
        module_key: `eq.${moduleKey}`,
        order: "updated_at.asc",
      });
      if (sinceIso) {
        params.append("updated_at", `gt.${sinceIso}`);
      }
      const data = await this._request("GET", `/rest/v1/sync_records?${params.toString()}`);
      return Array.isArray(data) ? data : [];
    }

    async fetchBackupManifests() {
      if (!this.isSignedIn()) return [];
      const params = new URLSearchParams({
        user_id: `eq.${this.cfg.user_id}`,
        order: "updated_at.desc",
      });
      const data = await this._request("GET", `/rest/v1/backup_manifests?${params.toString()}`);
      return Array.isArray(data) ? data : [];
    }
  }

  global.TrilogySupabase = {
    DEFAULT_SUPABASE_URL,
    DEFAULT_SUPABASE_KEY,
    loadConfig,
    saveConfig,
    SupabaseClient,
    SupabaseError,
  };
})(window);
