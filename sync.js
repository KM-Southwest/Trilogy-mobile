/**
 * Mesin Level 2 Delta Sync lokal untuk Android MVP (PWA).
 * Kompatibel dengan skema `public.sync_records` pada `shell/cloud/delta_sync.py`.
 */

(function (global) {
  "use strict";

  const STORE_KEY = "tw_android_local_store_v1";

  const EMPTY_STORE = () => ({
    planer: {
      plans: {},   // sync_id -> { sync_id, updated_at, deleted_at, is_dirty, data: {...} }
      goals: {},
      security_pins: {},
    },
    keuangan: {
      transactions: {},
      debts: {},
      savings_goals: {},
      accounts: {},
      categories: {},
      receivables: {},
      planned_incomes: {},
    },
    catatan: {
      notebooks: {},
      notes: {},
      pages: {},
      page_blocks: {},
    },
    manifests: [],
    last_full_sync_at: "",
    schema_version: 3,
  });

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return EMPTY_STORE();
      const parsed = JSON.parse(raw);
      const base = EMPTY_STORE();
      for (const mod of ["planer", "keuangan", "catatan"]) {
        if (parsed[mod]) {
          for (const tbl of Object.keys(base[mod])) {
            base[mod][tbl] = parsed[mod][tbl] && typeof parsed[mod][tbl] === "object"
              ? parsed[mod][tbl]
              : {};
          }
        }
      }
      base.manifests = Array.isArray(parsed.manifests) ? parsed.manifests : [];
      base.last_full_sync_at = parsed.last_full_sync_at || "";
      base.schema_version = Number(parsed.schema_version || 1);
      return base;
    } catch {
      return EMPTY_STORE();
    }
  }

  function saveStore(store) {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  }

  function resetStore() {
    const empty = EMPTY_STORE();
    saveStore(empty);
    return empty;
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function newUuid() {
    if (global.crypto && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function upsertLocalRecord(store, moduleKey, tableName, syncId, dataObj, { dirty = true, deletedAt = null } = {}) {
    if (!store[moduleKey] || !store[moduleKey][tableName]) {
      throw new Error(`Tabel tidak dikenal: ${moduleKey}.${tableName}`);
    }
    const ts = nowIso();
    const sid = String(syncId || dataObj.sync_id || dataObj.uid || `${tableName}-${newUuid()}`);
    const payload = {
      ...dataObj,
      updated_at: ts,
    };
    if (moduleKey === "planer") {
      payload.sync_id = sid;
      payload.is_dirty = dirty ? 1 : 0;
    }
    store[moduleKey][tableName][sid] = {
      sync_id: sid,
      updated_at: ts,
      deleted_at: deletedAt,
      is_dirty: dirty,
      data: payload,
    };
    saveStore(store);
    return store[moduleKey][tableName][sid];
  }

  async function encodeRecordPayload(dataObj, encrypt, passphrase) {
    if (encrypt) {
      if (!passphrase) {
        throw new Error("Passphrase enkripsi wajib diisi saat mode enkripsi aktif.");
      }
      const b64 = await global.TrilogyCrypto.encryptJsonToBase64(dataObj, passphrase);
      return { payload_json: null, payload_enc: b64 };
    }
    return { payload_json: dataObj, payload_enc: null };
  }

  async function decodeRecordPayload(rec, passphrase) {
    if (rec.payload_enc) {
      if (!passphrase) {
        return { error: "Passphrase dibutuhkan untuk mendekripsi record ini.", data: null };
      }
      try {
        const data = await global.TrilogyCrypto.decryptJsonFromBase64(rec.payload_enc, passphrase);
        return { error: null, data };
      } catch (err) {
        return { error: err.message || "Gagal dekripsi", data: null };
      }
    }
    if (rec.payload_json && typeof rec.payload_json === "object") {
      return { error: null, data: rec.payload_json };
    }
    return { error: "Payload kosong", data: null };
  }

  async function runDeltaSync(client, store, passphrase = "") {
    const cfg = client.cfg;
    if (!client.isSignedIn()) {
      throw new Error("Silakan login ke akun Supabase terlebih dahulu.");
    }
    const encrypt = Boolean(cfg.encrypt_records);
    if (encrypt && !passphrase) {
      throw new Error("Passphrase enkripsi wajib diisi saat enkripsi aktif.");
    }

    const syncTs = nowIso();
    const perModule = {};
    let totalPushed = 0;
    let totalPulled = 0;
    let decryptErrors = 0;

    const modules = ["planer", "keuangan", "catatan"];

    // Auto-reset cursor sekali saat naik versi schema agar tabel baru ikut tertarik tanpa Reset Cache Lokal
    if (Number(store.schema_version || 1) < 2) {
      cfg.last_sync_at = cfg.last_sync_at || {};
      cfg.last_sync_at.catatan = "";
    }
    if (Number(store.schema_version || 1) < 3) {
      cfg.last_sync_at = cfg.last_sync_at || {};
      cfg.last_sync_at.keuangan = "";
      store.schema_version = 3;
    }

    for (const mod of modules) {
      // 1. Collect & Push dirty local records (chunks of 100)
      const dirtyRows = [];
      const dirtyRefs = [];
      for (const tbl of Object.keys(store[mod])) {
        const bucket = store[mod][tbl];
        for (const sid of Object.keys(bucket)) {
          const entry = bucket[sid];
          if (!entry || !entry.is_dirty) continue;
          const { payload_json, payload_enc } = await encodeRecordPayload(
            entry.data,
            encrypt,
            passphrase
          );
          dirtyRows.push({
            user_id: cfg.user_id,
            module_key: mod,
            table_name: tbl,
            sync_id: entry.sync_id,
            payload_json,
            payload_enc,
            updated_at: entry.updated_at || syncTs,
            deleted_at: entry.deleted_at || null,
          });
          dirtyRefs.push(entry);
        }
      }

      let pushed = 0;
      for (let i = 0; i < dirtyRows.length; i += 100) {
        const chunk = dirtyRows.slice(i, i + 100);
        pushed += await client.pushDeltaRecords(chunk);
      }
      for (const entry of dirtyRefs) {
        entry.is_dirty = false;
        if (entry.data && typeof entry.data === "object" && "is_dirty" in entry.data) {
          entry.data.is_dirty = 0;
        }
      }

      // 2. Pull remote delta records since last_sync_at[mod]
      const sinceIso = (cfg.last_sync_at && cfg.last_sync_at[mod]) || "";
      const remoteRows = await client.pullDeltaRecords(mod, sinceIso);
      let pulled = 0;

      for (const rec of remoteRows) {
        const tbl = rec.table_name;
        const sid = String(rec.sync_id || "");
        if (!sid || !store[mod][tbl]) continue;

        const existing = store[mod][tbl][sid];
        const remoteTs = String(rec.updated_at || "");
        if (existing && existing.updated_at && remoteTs && remoteTs <= existing.updated_at && !existing.is_dirty) {
          continue;
        }
        if (existing && existing.is_dirty && existing.updated_at && remoteTs && remoteTs < existing.updated_at) {
          // Local edit is newer — keep local dirty version
          continue;
        }

        const { error, data } = await decodeRecordPayload(rec, passphrase);
        if (error || !data) {
          decryptErrors += 1;
          continue;
        }

        store[mod][tbl][sid] = {
          sync_id: sid,
          updated_at: remoteTs || syncTs,
          deleted_at: rec.deleted_at || null,
          is_dirty: false,
          data,
        };
        pulled += 1;
      }

      cfg.last_sync_at = cfg.last_sync_at || {};
      cfg.last_sync_at[mod] = syncTs;
      perModule[mod] = { pushed, pulled };
      totalPushed += pushed;
      totalPulled += pulled;
    }

    // 3. Also refresh read-only backup manifests from desktop app (optional)
    try {
      store.manifests = await client.fetchBackupManifests();
    } catch {
      // Non-fatal if manifests request fails
    }

    store.last_full_sync_at = syncTs;
    saveStore(store);
    global.TrilogySupabase.saveConfig(cfg);

    return {
      pushed: totalPushed,
      pulled: totalPulled,
      decryptErrors,
      perModule,
      timestamp: syncTs,
    };
  }

  function listRecords(store, moduleKey, tableName) {
    const bucket = (store[moduleKey] && store[moduleKey][tableName]) || {};
    return Object.values(bucket).filter((r) => r && !r.deleted_at);
  }

  function countDirty(store) {
    let n = 0;
    for (const mod of ["planer", "keuangan", "catatan"]) {
      for (const tbl of Object.keys(store[mod])) {
        for (const r of Object.values(store[mod][tbl])) {
          if (r && r.is_dirty) n += 1;
        }
      }
    }
    return n;
  }

  global.TrilogySync = {
    loadStore,
    saveStore,
    resetStore,
    nowIso,
    newUuid,
    upsertLocalRecord,
    runDeltaSync,
    listRecords,
    countDirty,
  };
})(window);
