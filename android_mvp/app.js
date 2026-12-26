(function () {
  "use strict";

  const SESSION_PASS_KEY = "tw_android_passphrase_session";
  const cfg = window.TrilogySupabase.loadConfig();
  const client = new window.TrilogySupabase.SupabaseClient(cfg);
  let store = window.TrilogySync.loadStore();
  let currentTab = "home";
  let planFilter = "all";
  let selectedNotebookUid = "";
  let toastTimer = null;
  let syncing = false;

  const $ = (id) => document.getElementById(id);

  function getPassphrase() {
    const inp = $("inputPassphrase");
    return (inp && inp.value) || sessionStorage.getItem(SESSION_PASS_KEY) || "";
  }

  function setPassphrase(val) {
    if (val) sessionStorage.setItem(SESSION_PASS_KEY, val);
    else sessionStorage.removeItem(SESSION_PASS_KEY);
    if ($("inputPassphrase")) $("inputPassphrase").value = val;
  }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtIdr(val) {
    const num = Number(val || 0);
    const sign = num < 0 ? "-" : "";
    return `${sign}Rp ${Math.round(Math.abs(num)).toLocaleString("id-ID")}`;
  }

  function fmtTime(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function showToast(msg, kind = "") {
    const el = $("toast");
    el.textContent = msg;
    el.className = `toast ${kind}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 3400);
  }

  function switchTab(tab) {
    currentTab = tab;
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    document.querySelectorAll(".nav-item").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    const target = $(`view-${tab}`);
    if (target) target.classList.add("active");
    renderAll();
  }

  function renderHeader() {
    const signed = client.isSignedIn();
    $("headerStatus").textContent = signed
      ? cfg.user_email || "Terhubung"
      : "Belum login";
    const dirty = window.TrilogySync.countDirty(store);
    const badge = $("dirtyBadge");
    badge.textContent = String(dirty);
    badge.classList.toggle("hidden", dirty === 0);
  }

  function renderHome() {
    const signed = client.isSignedIn();
    $("syncDot").classList.toggle("online", signed);
    $("homeGreeting").textContent = signed
      ? "Terhubung ke Supabase"
      : "Login untuk mulai sync";
    $("homeLastSync").textContent = store.last_full_sync_at
      ? `Sync terakhir: ${fmtTime(store.last_full_sync_at)}`
      : "Belum pernah sinkron di perangkat ini.";

    const plans = window.TrilogySync.listRecords(store, "planer", "plans");
    const donePlans = plans.filter((p) => (p.data || {}).status === "Done").length;
    $("kpiPlans").textContent = String(plans.length - donePlans);
    $("kpiPlansDone").textContent = `${donePlans} selesai`;

    const txs = window.TrilogySync.listRecords(store, "keuangan", "transactions");
    let income = 0;
    let expense = 0;
    for (const r of txs) {
      const d = r.data || {};
      const amt = Number(d.amount_idr ?? d.amount ?? 0);
      if (d.tx_type === "income") income += amt;
      else if (d.tx_type === "expense") expense += amt;
    }
    $("kpiCashflow").textContent = fmtIdr(income - expense);
    $("kpiTxCount").textContent = `${txs.length} transaksi`;

    const notebooks = window.TrilogySync.listRecords(store, "catatan", "notebooks");
    const pages = window.TrilogySync.listRecords(store, "catatan", "pages");
    $("kpiNotes").textContent = String(pages.length);
    $("kpiNotebooks").textContent = `${notebooks.length} notebook`;

    $("kpiDirty").textContent = String(window.TrilogySync.countDirty(store));
    $("kpiEncMode").textContent = cfg.encrypt_records ? "Enkripsi TWENC1" : "Tanpa enkripsi";

    const mBox = $("manifestList");
    if (!store.manifests || store.manifests.length === 0) {
      mBox.innerHTML = `<p class="muted small">Belum ada manifest backup laptop yang dimuat.</p>`;
    } else {
      mBox.innerHTML = store.manifests
        .map((m) => {
          const kb = ((Number(m.byte_size || 0)) / 1024).toFixed(1);
          const shortHash = String(m.sha256 || "").slice(0, 12);
          return `
            <div class="item-card">
              <div class="item-main">
                <p class="item-title">${esc(m.module_key)}</p>
                <p class="item-sub mono">sha256: ${esc(shortHash)}… · ${kb} KB</p>
              </div>
              <div class="item-right">
                <span class="pill ${m.encrypted ? "" : "subtle"}">${m.encrypted ? "ENC" : "RAW"}</span>
                <p class="item-sub">${esc(fmtTime(m.updated_at))}</p>
              </div>
            </div>`;
        })
        .join("");
    }
  }

  function renderPlaner() {
    const allPlans = window.TrilogySync.listRecords(store, "planer", "plans")
      .sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")));
    const filtered = planFilter === "all"
      ? allPlans
      : allPlans.filter((p) => ((p.data || {}).status || "Belum") === planFilter);

    const list = $("planList");
    if (filtered.length === 0) {
      list.innerHTML = `<div class="empty-state">Belum ada rencana pada filter ini.</div>`;
    } else {
      list.innerHTML = filtered
        .map((rec) => {
          const d = rec.data || {};
          const done = d.status === "Done";
          return `
            <div class="item-card ${done ? "done" : ""}" data-plan-card="${esc(rec.sync_id)}">
              <button type="button" class="check-btn ${done ? "checked" : ""}" data-toggle-plan="${esc(rec.sync_id)}" aria-label="Tandai selesai">
                ${done ? "✓" : ""}
              </button>
              <div class="item-main" data-edit-plan="${esc(rec.sync_id)}">
                <p class="item-title">${esc(d.name || "(Tanpa judul)")}</p>
                <p class="item-sub">${esc(d.plan_type || "Tanpa Tenggat")} · ${Number(d.progress || 0)}%${d.target_datetime ? " · " + esc(d.target_datetime) : ""}</p>
              </div>
              <div class="item-right">
                ${rec.is_dirty ? '<span class="pill dirty">Sync</span>' : `<span class="pill subtle">${esc(d.status || "Belum")}</span>`}
              </div>
            </div>`;
        })
        .join("");
    }

    const goals = window.TrilogySync.listRecords(store, "planer", "goals");
    $("goalsCount").textContent = String(goals.length);
    const gList = $("goalList");
    if (goals.length === 0) {
      gList.innerHTML = `<p class="muted small">Belum ada target tersinkron.</p>`;
    } else {
      gList.innerHTML = goals
        .map((rec) => {
          const d = rec.data || {};
          return `
            <div class="item-card">
              <div class="item-main">
                <p class="item-title">${esc(d.title || "(Goal)")}</p>
                <p class="item-sub">${esc(d.description || d.target_date || "Aktif")}</p>
              </div>
            </div>`;
        })
        .join("");
    }
  }

  function renderKeuangan() {
    const txs = window.TrilogySync.listRecords(store, "keuangan", "transactions")
      .sort((a, b) => String((b.data || {}).occurred_at || b.updated_at || "")
        .localeCompare(String((a.data || {}).occurred_at || a.updated_at || "")));

    let income = 0;
    let expense = 0;
    for (const r of txs) {
      const d = r.data || {};
      const amt = Number(d.amount_idr ?? d.amount ?? 0);
      if (d.tx_type === "income") income += amt;
      else if (d.tx_type === "expense") expense += amt;
    }
    $("finIncome").textContent = fmtIdr(income);
    $("finExpense").textContent = fmtIdr(expense);
    $("txCountBadge").textContent = String(txs.length);

    const txList = $("txList");
    if (txs.length === 0) {
      txList.innerHTML = `<div class="empty-state">Belum ada transaksi tersinkron.</div>`;
    } else {
      txList.innerHTML = txs
        .slice(0, 60)
        .map((rec) => {
          const d = rec.data || {};
          const amt = Number(d.amount_idr ?? d.amount ?? 0);
          const isIn = d.tx_type === "income";
          const isTrf = d.tx_type === "transfer";
          const cls = isIn ? "text-ok" : isTrf ? "accent-gold" : "text-danger";
          const prefix = isIn ? "+" : isTrf ? "↔ " : "-";
          return `
            <div class="item-card">
              <div class="item-main">
                <p class="item-title">${esc(d.item_name || d.counterparty || d.tx_type || "Transaksi")}</p>
                <p class="item-sub">${esc(d.counterparty || d.notes || "")} · ${esc(fmtTime(d.occurred_at || rec.updated_at))}</p>
              </div>
              <div class="item-right">
                <strong class="${cls}" style="font-size:13px">${prefix}${esc(fmtIdr(amt))}</strong>
                ${rec.is_dirty ? '<div><span class="pill dirty">Sync</span></div>' : ""}
              </div>
            </div>`;
        })
        .join("");
    }

    const debts = window.TrilogySync.listRecords(store, "keuangan", "debts");
    const savings = window.TrilogySync.listRecords(store, "keuangan", "savings_goals");
    const dgList = $("debtGoalList");
    const items = [];
    for (const r of debts) {
      const d = r.data || {};
      items.push(`
        <div class="item-card">
          <div class="item-main">
            <p class="item-title">Hutang: ${esc(d.source_name || "-")}</p>
            <p class="item-sub">Status: ${esc(d.status || "Aktif")} · Cicilan ${esc(fmtIdr(d.installment_amount || 0))}</p>
          </div>
          <span class="pill ${d.status === "Lunas" ? "ok" : ""}">${esc(d.status || "Aktif")}</span>
        </div>`);
    }
    for (const r of savings) {
      const d = r.data || {};
      items.push(`
        <div class="item-card">
          <div class="item-main">
            <p class="item-title">Tabungan: ${esc(d.name || "-")}</p>
            <p class="item-sub">${esc(fmtIdr(d.current_saved || 0))} / ${esc(fmtIdr(d.target_amount || 0))}</p>
          </div>
          <span class="pill subtle">Goal</span>
        </div>`);
    }
    dgList.innerHTML = items.length > 0
      ? items.join("")
      : `<p class="muted small">Belum ada data hutang atau target tabungan.</p>`;
  }

  function renderCatatan() {
    const notebooks = window.TrilogySync.listRecords(store, "catatan", "notebooks");
    const nbBox = $("notebookChips");
    nbBox.innerHTML = [
      `<button type="button" class="chip ${selectedNotebookUid === "" ? "active" : ""}" data-nb="">Semua (${notebooks.length})</button>`,
      ...notebooks.map((nb) => {
        const d = nb.data || {};
        const uid = String(d.uid || nb.sync_id);
        return `<button type="button" class="chip ${selectedNotebookUid === uid ? "active" : ""}" data-nb="${esc(uid)}">${esc(d.icon || "📓")} ${esc(d.title || "Notebook")}</button>`;
      }),
    ].join("");

    let pages = window.TrilogySync.listRecords(store, "catatan", "pages")
      .sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")));

    const pageBox = $("pageList");
    if (pages.length === 0) {
      pageBox.innerHTML = `<div class="empty-state">Belum ada halaman catatan tersinkron.</div>`;
      return;
    }

    pageBox.innerHTML = pages
      .map((rec) => {
        const d = rec.data || {};
        let tags = [];
        try {
          tags = Array.isArray(d.tags_json) ? d.tags_json : JSON.parse(d.tags_json || "[]");
        } catch { tags = []; }
        return `
          <div class="item-card" data-edit-note="${esc(rec.sync_id)}">
            <div class="item-main">
              <p class="item-title">${esc(d.icon || "📄")} ${esc(d.title || "(Tanpa judul)")}</p>
              <p class="item-sub">${esc(tags.length ? tags.join(", ") : d.default_mode || "plain")} · ${esc(fmtTime(rec.updated_at))}</p>
            </div>
            ${rec.is_dirty ? '<span class="pill dirty">Sync</span>' : ""}
          </div>`;
      })
      .join("");
  }

  function renderAkun() {
    const signed = client.isSignedIn();
    $("authBadge").textContent = signed ? "Online" : "Offline";
    $("authBadge").className = `pill ${signed ? "ok" : "subtle"}`;
    $("signedOutBox").classList.toggle("hidden", signed);
    $("signedInBox").classList.toggle("hidden", !signed);
    if (signed) {
      $("signedInEmail").textContent = cfg.user_email || "(tanpa email)";
      $("signedInUid").textContent = `uid: ${cfg.user_id}`;
    }
    $("chkEncrypt").checked = Boolean(cfg.encrypt_records);
    $("inputSupabaseUrl").value = cfg.supabase_url || "";
    $("inputSupabaseKey").value = cfg.supabase_key || "";
    const sessPass = sessionStorage.getItem(SESSION_PASS_KEY);
    if (sessPass && !$("inputPassphrase").value) {
      $("inputPassphrase").value = sessPass;
    }

    const metaBox = $("syncMetaList");
    metaBox.innerHTML = ["planer", "keuangan", "catatan"]
      .map((m) => `
        <div class="item-card">
          <div class="item-main"><p class="item-title">${m}</p></div>
          <span class="item-sub">${esc(fmtTime((cfg.last_sync_at || {})[m]))}</span>
        </div>`)
      .join("");
  }

  function renderAll() {
    renderHeader();
    if (currentTab === "home") renderHome();
    else if (currentTab === "planer") renderPlaner();
    else if (currentTab === "keuangan") renderKeuangan();
    else if (currentTab === "catatan") renderCatatan();
    else if (currentTab === "akun") renderAkun();
  }

  async function doSync() {
    if (syncing) return;
    if (!client.isSignedIn()) {
      switchTab("akun");
      showToast("Login ke akun Supabase terlebih dahulu.", "error");
      return;
    }
    const pass = getPassphrase();
    if (cfg.encrypt_records && !pass) {
      switchTab("akun");
      $("inputPassphrase").focus();
      showToast("Isi passphrase enkripsi terlebih dahulu.", "error");
      return;
    }
    if (pass) setPassphrase(pass);

    syncing = true;
    $("btnTopSync").classList.add("spinning");
    try {
      const res = await window.TrilogySync.runDeltaSync(client, store, pass);
      let msg = `Sync selesai: ↑ ${res.pushed} push, ↓ ${res.pulled} pull`;
      if (res.decryptErrors > 0) {
        msg += ` (${res.decryptErrors} gagal dekripsi — cek passphrase)`;
        showToast(msg, "error");
      } else {
        showToast(msg, "ok");
      }
      renderAll();
    } catch (err) {
      showToast(`Sync gagal: ${err.message || err}`, "error");
    } finally {
      syncing = false;
      $("btnTopSync").classList.remove("spinning");
    }
  }

  function openPlanDialog(syncId = "") {
    $("planSyncId").value = syncId;
    if (syncId && store.planer.plans[syncId]) {
      const d = store.planer.plans[syncId].data || {};
      $("planDialogTitle").textContent = "Edit Rencana";
      $("planName").value = d.name || "";
      $("planType").value = d.plan_type || "Tanpa Tenggat";
      $("planTarget").value = d.target_datetime ? String(d.target_datetime).slice(0, 16) : "";
      $("planStatus").value = d.status || "Belum";
      $("planProgress").value = Number(d.progress || 0);
      $("planNotes").value = d.notes || "";
    } else {
      $("planDialogTitle").textContent = "Tambah Rencana";
      $("planForm").reset();
      $("planProgress").value = 0;
    }
    $("planDialog").showModal();
  }

  function openNoteDialog(syncId = "") {
    $("noteSyncId").value = syncId;
    const preview = $("noteMetaPreview");
    if (syncId && store.catatan.pages[syncId]) {
      const d = store.catatan.pages[syncId].data || {};
      let tags = [];
      try {
        tags = Array.isArray(d.tags_json) ? d.tags_json : JSON.parse(d.tags_json || "[]");
      } catch { tags = []; }
      $("noteDialogTitle").textContent = "Edit Halaman";
      $("noteTitle").value = d.title || "";
      $("noteTags").value = tags.join(", ");
      preview.textContent = `Mode: ${d.default_mode || "plain"} · Update: ${fmtTime(d.updated_at)}`;
      preview.classList.remove("hidden");
    } else {
      $("noteDialogTitle").textContent = "Tambah Halaman";
      $("noteForm").reset();
      preview.classList.add("hidden");
    }
    $("noteDialog").showModal();
  }

  function bindEvents() {
    // Nav
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });
    document.querySelectorAll("[data-nav]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.nav));
    });

    // Dialog close buttons
    document.querySelectorAll("[data-close-dialog]").forEach((btn) => {
      btn.addEventListener("click", () => $(btn.dataset.closeDialog).close());
    });

    // Sync buttons
    $("btnTopSync").addEventListener("click", doSync);
    $("btnHomeSync").addEventListener("click", doSync);
    $("btnAcctSync").addEventListener("click", doSync);
    $("btnHomeAccount").addEventListener("click", () => switchTab("akun"));

    // Planer filters & actions
    document.querySelectorAll("[data-plan-filter]").forEach((chip) => {
      chip.addEventListener("click", () => {
        planFilter = chip.dataset.planFilter;
        document.querySelectorAll("[data-plan-filter]").forEach((c) => c.classList.toggle("active", c === chip));
        renderPlaner();
      });
    });
    $("btnAddPlan").addEventListener("click", () => openPlanDialog());
    $("planList").addEventListener("click", (e) => {
      const tBtn = e.target.closest("[data-toggle-plan]");
      if (tBtn) {
        const sid = tBtn.dataset.togglePlan;
        const entry = store.planer.plans[sid];
        if (!entry) return;
        const isDone = entry.data.status === "Done";
        window.TrilogySync.upsertLocalRecord(store, "planer", "plans", sid, {
          ...entry.data,
          status: isDone ? "Belum" : "Done",
          progress: isDone ? 0 : 100,
          completed_at: isDone ? null : window.TrilogySync.nowIso(),
        });
        renderAll();
        showToast(isDone ? "Status dikembalikan ke Belum." : "Rencana ditandai selesai!", "ok");
        return;
      }
      const editEl = e.target.closest("[data-edit-plan]");
      if (editEl) openPlanDialog(editEl.dataset.editPlan);
    });

    $("planForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const sid = $("planSyncId").value || window.TrilogySync.newUuid();
      const existing = (store.planer.plans[sid] && store.planer.plans[sid].data) || {};
      const status = $("planStatus").value;
      const progress = status === "Done" ? 100 : Math.min(100, Math.max(0, Number($("planProgress").value || 0)));
      window.TrilogySync.upsertLocalRecord(store, "planer", "plans", sid, {
        ...existing,
        name: $("planName").value.trim(),
        plan_type: $("planType").value,
        target_datetime: $("planTarget").value || null,
        status,
        progress,
        notes: $("planNotes").value.trim(),
        created_at: existing.created_at || window.TrilogySync.nowIso(),
      });
      $("planDialog").close();
      renderAll();
      showToast("Rencana disimpan lokal. Tekan Sync untuk mengirim ke Supabase.", "ok");
    });

    // Keuangan
    $("btnAddTx").addEventListener("click", () => {
      $("txForm").reset();
      $("txDialog").showModal();
    });
    $("txForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const amount = Number($("txAmount").value || 0);
      if (amount <= 0) return;
      const sid = `tx-m-${window.TrilogySync.newUuid().slice(0, 12)}`;
      const now = window.TrilogySync.nowIso();
      window.TrilogySync.upsertLocalRecord(store, "keuangan", "transactions", sid, {
        tx_type: $("txType").value,
        amount,
        currency: "Rp",
        amount_idr: amount,
        item_name: $("txItem").value.trim(),
        counterparty: $("txCounterparty").value.trim(),
        notes: $("txNotes").value.trim(),
        occurred_at: now,
        created_at: now,
      });
      $("txDialog").close();
      renderAll();
      showToast("Transaksi disimpan lokal. Tekan Sync untuk kirim.", "ok");
    });

    // Catatan
    $("btnAddNote").addEventListener("click", () => openNoteDialog());
    $("notebookChips").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-nb]");
      if (!chip) return;
      selectedNotebookUid = chip.dataset.nb || "";
      renderCatatan();
    });
    $("pageList").addEventListener("click", (e) => {
      const el = e.target.closest("[data-edit-note]");
      if (el) openNoteDialog(el.dataset.editNote);
    });
    $("noteForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const sid = $("noteSyncId").value || `pg-${window.TrilogySync.newUuid().slice(0, 12)}`;
      const existing = (store.catatan.pages[sid] && store.catatan.pages[sid].data) || {};
      const tags = $("noteTags").value
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const now = window.TrilogySync.nowIso();
      window.TrilogySync.upsertLocalRecord(store, "catatan", "pages", sid, {
        ...existing,
        uid: existing.uid || sid,
        title: $("noteTitle").value.trim(),
        icon: existing.icon || "📄",
        default_mode: existing.default_mode || "plain",
        tags_json: JSON.stringify(tags),
        created_at: existing.created_at || now,
      });
      $("noteDialog").close();
      renderAll();
      showToast("Halaman disimpan lokal. Tekan Sync untuk kirim.", "ok");
    });

    // Akun & Auth
    $("btnSignIn").addEventListener("click", async () => {
      const email = $("inputEmail").value.trim();
      const pass = $("inputPassword").value;
      if (!email || !pass) return showToast("Isi email & password.", "error");
      try {
        await client.signIn(email, pass);
        showToast("Login berhasil!", "ok");
        renderAll();
      } catch (err) {
        showToast(`Login gagal: ${err.message}`, "error");
      }
    });

    $("btnSignUp").addEventListener("click", async () => {
      const email = $("inputEmail").value.trim();
      const pass = $("inputPassword").value;
      if (!email || !pass) return showToast("Isi email & password.", "error");
      try {
        await client.signUp(email, pass);
        showToast(client.isSignedIn() ? "Akun dibuat & login!" : "Cek email untuk konfirmasi akun.", "ok");
        renderAll();
      } catch (err) {
        showToast(`Daftar gagal: ${err.message}`, "error");
      }
    });

    $("btnSignOut").addEventListener("click", () => {
      client.signOut();
      showToast("Berhasil logout.");
      renderAll();
    });

    $("inputPassphrase").addEventListener("input", (e) => {
      setPassphrase(e.target.value);
    });

    $("chkEncrypt").addEventListener("change", (e) => {
      cfg.encrypt_records = Boolean(e.target.checked);
      window.TrilogySupabase.saveConfig(cfg);
      renderHeader();
    });

    $("btnSaveServerCfg").addEventListener("click", () => {
      cfg.supabase_url = $("inputSupabaseUrl").value.trim() || window.TrilogySupabase.DEFAULT_SUPABASE_URL;
      cfg.supabase_key = $("inputSupabaseKey").value.trim() || window.TrilogySupabase.DEFAULT_SUPABASE_KEY;
      window.TrilogySupabase.saveConfig(cfg);
      showToast("Konfigurasi Supabase disimpan.", "ok");
    });

    $("btnResetCache").addEventListener("click", () => {
      if (!confirm("Hapus seluruh cache data lokal di perangkat ini? (Data di Supabase tetap aman.)")) return;
      store = window.TrilogySync.resetStore();
      cfg.last_sync_at = {};
      window.TrilogySupabase.saveConfig(cfg);
      renderAll();
      showToast("Cache lokal direset.");
    });
  }

  function registerSW() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
  }

  bindEvents();
  registerSW();
  renderAll();
})();
