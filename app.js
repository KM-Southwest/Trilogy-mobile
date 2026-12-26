(function () {
  "use strict";

  const SESSION_PASS_KEY = "tw_android_passphrase_session";
  const LAYOUT_MODE_KEY = "tw_pwa_layout_mode";
  const cfg = window.TrilogySupabase.loadConfig();
  const client = new window.TrilogySupabase.SupabaseClient(cfg);
  let store = window.TrilogySync.loadStore();
  let currentTab = "home";
  let planFilter = "all";
  let planViewMode = "list";
  let planSearchQuery = "";
  let selectedNotebookUid = "";
  let selectedNoteUid = "";
  let activePageSyncId = "";
  let activeBlockSyncId = "";
  let deferredInstallPrompt = null;
  let toastTimer = null;
  let syncing = false;

  const $ = (id) => document.getElementById(id);

  function getLayoutMode() {
    return localStorage.getItem(LAYOUT_MODE_KEY) || "auto";
  }

  function applyLayoutMode(mode) {
    const valid = ["auto", "desktop", "mobile"].includes(mode) ? mode : "auto";
    localStorage.setItem(LAYOUT_MODE_KEY, valid);
    document.body.dataset.layout = valid;
    const labels = { auto: "Auto", desktop: "🖥️ Desktop", mobile: "📱 HP" };
    if ($("layoutToggleLabel")) $("layoutToggleLabel").textContent = labels[valid];
    if ($("kpiLayoutMode")) $("kpiLayoutMode").textContent = labels[valid];
  }

  function isDesktopActive() {
    const m = getLayoutMode();
    if (m === "desktop") return true;
    if (m === "mobile") return false;
    return window.matchMedia("(min-width: 900px)").matches;
  }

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
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function fmtIdr(val) {
    const num = Number(val || 0);
    return `${num < 0 ? "-" : ""}Rp ${Math.round(Math.abs(num)).toLocaleString("id-ID")}`;
  }

  function fmtTime(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  }

  function showToast(msg, kind = "") {
    const el = $("toast");
    el.textContent = msg;
    el.className = `toast ${kind}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 3400);
  }

  function parseJsonSafe(raw, fallback) {
    if (raw && typeof raw === "object") return raw;
    try { return JSON.parse(raw || ""); } catch { return fallback; }
  }

  function htmlToPlainText(html) {
    const tmp = document.createElement("div");
    tmp.innerHTML = String(html || "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n");
    return (tmp.textContent || tmp.innerText || "").replace(/\n{3,}/g, "\n\n").trim();
  }

  function sanitizeNoteHtml(html) {
    const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
    doc.querySelectorAll("script, style, iframe, object, embed, form, input, button").forEach((el) => el.remove());
    doc.querySelectorAll("*").forEach((el) => {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith("on") || (name === "href" && /^\s*javascript:/i.test(attr.value))) {
          el.removeAttribute(attr.name);
        }
      }
    });
    return doc.body.innerHTML;
  }

  function getBlocksForPage(pageRec) {
    const pData = pageRec.data || {};
    const pageUid = String(pData.uid || pageRec.sync_id || "");
    const pageId = pData.id;
    return window.TrilogySync.listRecords(store, "catatan", "page_blocks")
      .filter((b) => {
        const bd = b.data || {};
        if (pageUid && bd.page_uid) return String(bd.page_uid) === pageUid;
        return pageId != null && bd.page_id != null && Number(bd.page_id) === Number(pageId);
      })
      .sort((a, b) => Number((a.data || {}).sort_order || 0) - Number((b.data || {}).sort_order || 0));
  }

  function renderSpreadsheetHtml(blockRec) {
    return window.TrilogyCatatanPro.renderSpreadsheetHtml(blockRec);
  }

  function bindSheetCellEdits(container) {
    container.querySelectorAll("td[data-sheet-block]").forEach((td) => {
      td.addEventListener("blur", () => {
        const bSid = td.dataset.sheetBlock;
        const key = td.dataset.cellKey;
        const rec = store.catatan.page_blocks[bSid];
        if (!rec) return;
        const cj = parseJsonSafe((rec.data || {}).content_json, {});
        cj.cells = cj.cells || {};
        const nextVal = td.textContent.trim();
        if (String(cj.cells[key] ?? "") === nextVal) return;
        if (nextVal === "") delete cj.cells[key];
        else cj.cells[key] = nextVal;
        window.TrilogySync.upsertLocalRecord(store, "catatan", "page_blocks", bSid, {
          ...rec.data,
          content_json: JSON.stringify(cj),
        });
        renderHeader();
        showToast("Sel tabel disimpan lokal. Tekan Sync untuk kirim.", "ok");
      });
    });

    container.querySelectorAll("[data-sheet-add-row]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const bSid = btn.dataset.sheetAddRow;
        const rec = store.catatan.page_blocks[bSid];
        if (!rec) return;
        const cj = parseJsonSafe((rec.data || {}).content_json, {});
        cj.rows = Math.max(1, Number(cj.rows || 1)) + 1;
        window.TrilogySync.upsertLocalRecord(store, "catatan", "page_blocks", bSid, {
          ...rec.data,
          content_json: JSON.stringify(cj),
        });
        if (activePageSyncId && isDesktopActive()) loadInlineEditor(activePageSyncId);
        else if (activePageSyncId) openNoteDialog(activePageSyncId);
        renderHeader();
      });
    });

    container.querySelectorAll("[data-sheet-add-col]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const bSid = btn.dataset.sheetAddCol;
        const rec = store.catatan.page_blocks[bSid];
        if (!rec) return;
        const cj = parseJsonSafe((rec.data || {}).content_json, {});
        const nextCols = Math.max(1, Number(cj.cols || 1)) + 1;
        cj.cols = nextCols;
        cj.headers = Array.isArray(cj.headers) ? cj.headers : [];
        while (cj.headers.length < nextCols) cj.headers.push(String.fromCharCode(65 + ((cj.headers.length) % 26)));
        window.TrilogySync.upsertLocalRecord(store, "catatan", "page_blocks", bSid, {
          ...rec.data,
          content_json: JSON.stringify(cj),
        });
        if (activePageSyncId && isDesktopActive()) loadInlineEditor(activePageSyncId);
        else if (activePageSyncId) openNoteDialog(activePageSyncId);
        renderHeader();
      });
    });
  }

  function ensureLockedNotebookAccess(pageRec) {
    const d = pageRec.data || {};
    const isLocked = Number(d.notebook_is_locked || 0) === 1;
    const nbUid = String(d.notebook_uid || "");
    if (!isLocked || window.TrilogyCatatanPro.isNotebookUnlocked(nbUid, true)) return true;
    const expected = getPassphrase();
    const entered = prompt("🔒 Notebook ini terkunci. Masukkan passphrase untuk membukanya:");
    if (!entered) return false;
    if (expected && entered !== expected) {
      showToast("Passphrase tidak cocok dengan sesi aktif.", "error");
      return false;
    }
    setPassphrase(entered);
    window.TrilogyCatatanPro.unlockNotebook(nbUid);
    return true;
  }

  function mountInkForBlock(container, textBlockRec, pageUid) {
    if (!container) return;
    const cj = textBlockRec ? parseJsonSafe((textBlockRec.data || {}).content_json, {}) : {};
    window.TrilogyCatatanPro.createInkCanvasWidget(container, cj.ink_strokes || [], (strokes) => {
      if (textBlockRec) {
        const latest = store.catatan.page_blocks[textBlockRec.sync_id] || textBlockRec;
        const lcj = parseJsonSafe((latest.data || {}).content_json, {});
        lcj.ink_strokes = strokes;
        window.TrilogySync.upsertLocalRecord(store, "catatan", "page_blocks", latest.sync_id, {
          ...latest.data,
          content_json: JSON.stringify(lcj),
        });
      } else {
        const newSid = `pb-${window.TrilogySync.newUuid().slice(0, 12)}`;
        window.TrilogySync.upsertLocalRecord(store, "catatan", "page_blocks", newSid, {
          uid: newSid,
          page_uid: pageUid,
          block_type: "plain",
          sort_order: 0,
          content_json: JSON.stringify({ html: "", ink_strokes: strokes }),
        });
      }
      renderHeader();
    });
  }

  async function switchTab(tab) {
    if (["planer", "keuangan", "catatan"].includes(tab) && tab !== currentTab && window.TrilogyPlanerPro) {
      const labelMap = { planer: "Planer", keuangan: "Keuangan", catatan: "Catatan" };
      const ok = await window.TrilogyPlanerPro.ensureModuleUnlocked(store, tab, labelMap[tab]);
      if (!ok) return;
    }
    currentTab = tab;
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    document.querySelectorAll(".nav-item, .sb-item[data-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    const target = $(`view-${tab}`);
    if (target) target.classList.add("active");
    const titles = {
      home: "Beranda — Trilogy Workspace",
      planer: "Planer — Walk the Talk",
      keuangan: "Keuangan — Rise with Purpose",
      catatan: "Catatan — Rebound with Pride",
      akun: "Akun & Pengaturan",
    };
    if ($("headerTitle")) $("headerTitle").textContent = isDesktopActive() ? (titles[tab] || "Trilogy") : "Trilogy";
    renderAll();
  }

  function renderHeader() {
    const signed = client.isSignedIn();
    $("headerStatus").textContent = signed ? (cfg.user_email || "Terhubung") : "Belum login";
    const dirty = window.TrilogySync.countDirty(store);
    const badge = $("dirtyBadge");
    badge.textContent = String(dirty);
    badge.classList.toggle("hidden", dirty === 0);

    const sbAcc = $("sbAccountBtn");
    const sbTxt = $("sbAccountText");
    if (sbAcc && sbTxt) {
      sbAcc.classList.toggle("online", signed);
      sbTxt.textContent = signed ? (cfg.user_email || "Akun Cloud") : "Belum Login";
    }
  }

  function renderHome() {
    const signed = client.isSignedIn();
    $("syncDot").classList.toggle("online", signed);
    $("homeGreeting").textContent = signed ? "Selamat datang kembali!" : "Login untuk mulai sync";
    $("homeLastSync").textContent = store.last_full_sync_at
      ? `Sync terakhir: ${fmtTime(store.last_full_sync_at)}`
      : "Belum pernah sinkron di perangkat ini.";

    const plans = window.TrilogySync.listRecords(store, "planer", "plans");
    const donePlans = plans.filter((p) => (p.data || {}).status === "Done").length;
    $("kpiPlans").textContent = `${plans.length - donePlans} aktif`;
    $("kpiPlansDone").textContent = `${donePlans} selesai`;

    const txs = window.TrilogySync.listRecords(store, "keuangan", "transactions");
    let income = 0, expense = 0;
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
    $("kpiNotes").textContent = `${pages.length} halaman`;
    $("kpiNotebooks").textContent = `${notebooks.length} notebook`;

    $("kpiDirty").textContent = String(window.TrilogySync.countDirty(store));
    $("kpiEncMode").textContent = cfg.encrypt_records ? "Enkripsi TWENC1" : "Tanpa enkripsi";

    if ($("trioOrbitBox") && window.TrilogyPolish) {
      $("trioOrbitBox").innerHTML = window.TrilogyPolish.renderTrioOrbitHtml();
      $("trioOrbitBox").querySelectorAll("[data-nav]").forEach((el) => {
        el.addEventListener("click", () => switchTab(el.dataset.nav));
      });
    }

    const mBox = $("manifestList");
    if (!store.manifests || store.manifests.length === 0) {
      mBox.innerHTML = `<p class="muted small">Belum ada manifest backup laptop yang dimuat.</p>`;
    } else {
      mBox.innerHTML = store.manifests.map((m) => {
        const kb = (Number(m.byte_size || 0) / 1024).toFixed(1);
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
      }).join("");
    }
  }

  function renderPlaner() {
    const allPlans = window.TrilogySync.listRecords(store, "planer", "plans")
      .sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")));

    const controls = $("planListControls");
    const split = $("planListSplit");
    const proBox = $("planProContainer");

    if (planViewMode === "today" || planViewMode === "calendar" || planViewMode === "kanban") {
      controls.classList.add("hidden");
      split.classList.add("hidden");
      proBox.classList.remove("hidden");
      if (planViewMode === "today") proBox.innerHTML = window.TrilogyPlanerPro.renderTodayHtml(allPlans);
      else if (planViewMode === "calendar") proBox.innerHTML = window.TrilogyPlanerPro.renderCalendarHtml(allPlans);
      else proBox.innerHTML = window.TrilogyV11.renderKanbanHtml(allPlans);

      if (planViewMode === "calendar") window.TrilogyPlanerPro.bindCalendarEvents(proBox, renderPlaner);
      proBox.querySelectorAll("[data-toggle-plan]").forEach((btn) => btn.addEventListener("click", () => togglePlanDone(btn.dataset.togglePlan)));
      proBox.querySelectorAll("[data-edit-plan]").forEach((el) => el.addEventListener("click", () => openPlanDialog(el.dataset.editPlan)));
      proBox.querySelectorAll("[data-kb-move]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const sid = btn.dataset.kbMove, nextStatus = btn.dataset.kbStatus;
          const entry = store.planer.plans[sid];
          if (!entry) return;
          window.TrilogySync.upsertLocalRecord(store, "planer", "plans", sid, {
            ...entry.data,
            status: nextStatus,
            progress: nextStatus === "Done" ? 100 : nextStatus === "On Progress" ? Math.max(25, Number(entry.data.progress || 0)) : 0,
          });
          renderAll();
        });
      });
      return;
    }

    controls.classList.remove("hidden");
    split.classList.remove("hidden");
    proBox.classList.add("hidden");

    const q = planSearchQuery.toLowerCase();
    const filtered = allPlans.filter((p) => {
      const d = p.data || {};
      if (planFilter !== "all" && (d.status || "Belum") !== planFilter) return false;
      if (q && !`${d.name || ""} ${d.notes || ""}`.toLowerCase().includes(q)) return false;
      return true;
    });

    $("planList").innerHTML = filtered.length === 0
      ? `<div class="empty-state">Belum ada rencana pada filter ini.</div>`
      : filtered.map((rec) => window.TrilogyPlanerPro.renderPlanCard(rec)).join("");

    const goals = window.TrilogySync.listRecords(store, "planer", "goals");
    $("goalsCount").textContent = String(goals.length);
    $("goalList").innerHTML = goals.length === 0
      ? `<p class="muted small">Belum ada target tersinkron.</p>`
      : goals.map((rec) => {
          const d = rec.data || {};
          return `<div class="item-card"><div class="item-main"><p class="item-title">${esc(d.title || "(Goal)")}</p><p class="item-sub">${esc(d.description || d.target_date || "Aktif")}</p></div></div>`;
        }).join("");
  }

  function togglePlanDone(sid) {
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
  }

  function renderKeuangan() {
    const allTxs = window.TrilogySync.listRecords(store, "keuangan", "transactions")
      .sort((a, b) => String((b.data || {}).occurred_at || b.updated_at || "").localeCompare(String((a.data || {}).occurred_at || a.updated_at || "")));
    const txs = window.TrilogyKeuanganPro ? window.TrilogyKeuanganPro.filterTransactions(allTxs) : allTxs;
    let income = 0, expense = 0;
    for (const r of txs) {
      const d = r.data || {};
      const amt = Number(d.amount_idr ?? d.amount ?? 0);
      if (d.tx_type === "income") income += amt;
      else if (d.tx_type === "expense") expense += amt;
    }
    $("finIncome").textContent = fmtIdr(income);
    $("finExpense").textContent = fmtIdr(expense);
    $("txCountBadge").textContent = String(txs.length);

    if ($("finChartBox") && window.TrilogyKeuanganPro) {
      $("finChartBox").innerHTML = window.TrilogyKeuanganPro.renderChartSvg(allTxs, income, expense);
      window.TrilogyKeuanganPro.bindMonthEvents($("finChartBox"), renderKeuangan);
    }

    $("txList").innerHTML = txs.length === 0
      ? `<div class="empty-state">Belum ada transaksi pada periode ini.</div>`
      : txs.slice(0, 80).map((rec) => {
          const d = rec.data || {};
          const amt = Number(d.amount_idr ?? d.amount ?? 0);
          const isIn = d.tx_type === "income", isTrf = d.tx_type === "transfer";
          return `
            <div class="item-card" data-edit-tx="${esc(rec.sync_id)}" style="cursor:pointer;">
              <div class="item-main">
                <p class="item-title">${esc(d.item_name || d.counterparty || d.tx_type || "Transaksi")}</p>
                <p class="item-sub">${esc(d.counterparty || d.notes || "")} · ${esc(fmtTime(d.occurred_at || rec.updated_at))}</p>
              </div>
              <div class="item-right">
                <strong class="${isIn ? "text-ok" : isTrf ? "accent-gold" : "text-danger"}" style="font-size:13px">${isIn ? "+" : isTrf ? "↔ " : "-"}${esc(fmtIdr(amt))}</strong>
                ${rec.is_dirty ? '<div><span class="pill dirty">Sync</span></div>' : ""}
              </div>
            </div>`;
        }).join("");

    const debts = window.TrilogySync.listRecords(store, "keuangan", "debts");
    const savings = window.TrilogySync.listRecords(store, "keuangan", "savings_goals");
    const items = [
      ...debts.map((r) => {
        const d = r.data || {};
        return `<div class="item-card"><div class="item-main"><p class="item-title">Hutang: ${esc(d.source_name || "-")}</p><p class="item-sub">${esc(d.status || "Aktif")} · Cicilan ${esc(fmtIdr(d.installment_amount || 0))}</p></div><span class="pill ${d.status === "Lunas" ? "ok" : ""}">${esc(d.status || "Aktif")}</span></div>`;
      }),
      ...savings.map((r) => window.TrilogyKeuanganPro
        ? window.TrilogyKeuanganPro.renderSavingsItem(r.data || {})
        : `<div class="item-card"><div class="item-main"><p class="item-title">Tabungan: ${esc((r.data || {}).name || "-")}</p></div></div>`),
    ];
    $("debtGoalList").innerHTML = items.length ? items.join("") : `<p class="muted small">Belum ada hutang atau target tabungan.</p>`;
  }

  function openTxDialog(syncId = "") {
    $("txSyncId").value = syncId;
    const delBtn = $("btnDeleteTx");
    if (syncId && store.keuangan.transactions[syncId]) {
      const d = store.keuangan.transactions[syncId].data || {};
      $("txType").value = d.tx_type || "expense";
      $("txAmount").value = Number(d.amount_idr ?? d.amount ?? 0);
      $("txItem").value = d.item_name || "";
      $("txCounterparty").value = d.counterparty || "";
      $("txNotes").value = d.notes || "";
      delBtn.classList.remove("hidden");
    } else {
      $("txForm").reset();
      delBtn.classList.add("hidden");
    }
    $("txDialog").showModal();
  }

  function openCommandPalette() {
    $("cmdInput").value = "";
    renderCommandResults("");
    $("cmdDialog").showModal();
    setTimeout(() => $("cmdInput").focus(), 40);
  }

  function renderCommandResults(query) {
    const q = String(query || "").trim().toLowerCase();
    const hits = [];
    const actions = [
      { label: "⚡ Sinkron Sekarang (Delta Sync)", sub: "Aksi cepat", run: () => doSync() },
      { label: "+ Tambah Rencana Baru", sub: "Planer", run: () => openPlanDialog() },
      { label: "+ Tambah Transaksi Cepat", sub: "Keuangan", run: () => openTxDialog() },
      { label: "+ Tambah Halaman Catatan", sub: "Catatan", run: () => openNoteDialog() },
    ];
    for (const a of actions) {
      if (!q || a.label.toLowerCase().includes(q)) hits.push(a);
    }
    for (const r of window.TrilogySync.listRecords(store, "planer", "plans")) {
      const d = r.data || {};
      if (!q || `${d.name || ""} ${d.notes || ""}`.toLowerCase().includes(q)) {
        hits.push({ label: `📅 ${d.name || "Rencana"}`, sub: `Planer · ${d.status || "Belum"}`, run: () => { switchTab("planer"); openPlanDialog(r.sync_id); } });
      }
    }
    for (const r of window.TrilogySync.listRecords(store, "catatan", "pages")) {
      const d = r.data || {};
      if (!q || `${d.title || ""}`.toLowerCase().includes(q)) {
        hits.push({ label: `📄 ${d.title || "Halaman"}`, sub: "Catatan", run: () => { switchTab("catatan"); if (isDesktopActive()) { loadInlineEditor(r.sync_id); renderCatatan(); } else { openNoteDialog(r.sync_id); } } });
      }
    }
    for (const r of window.TrilogySync.listRecords(store, "keuangan", "transactions")) {
      const d = r.data || {};
      if (q && `${d.item_name || ""} ${d.counterparty || ""}`.toLowerCase().includes(q)) {
        hits.push({ label: `💳 ${d.item_name || d.counterparty || "Transaksi"}`, sub: `Keuangan · ${fmtIdr(d.amount_idr ?? d.amount ?? 0)}`, run: () => { switchTab("keuangan"); openTxDialog(r.sync_id); } });
      }
    }
    const box = $("cmdResults");
    box.innerHTML = hits.slice(0, 20).map((h, i) => `
      <div class="item-card" data-cmd-idx="${i}" style="cursor:pointer;">
        <div class="item-main"><p class="item-title">${esc(h.label)}</p><p class="item-sub">${esc(h.sub)}</p></div>
      </div>`).join("") || `<div class="empty-state">Tidak ditemukan.</div>`;
    box.querySelectorAll("[data-cmd-idx]").forEach((el) => {
      el.addEventListener("click", () => {
        $("cmdDialog").close();
        hits[Number(el.dataset.cmdIdx)].run();
      });
    });
  }

  function shouldHideLockedOnDevice() {
    return localStorage.getItem("tw_hide_locked_notebooks") === "1";
  }

  function renderCatatan() {
    const hideLocked = shouldHideLockedOnDevice();
    const notebooks = window.TrilogySync.listRecords(store, "catatan", "notebooks")
      .filter((nb) => !hideLocked || Number((nb.data || {}).is_locked || 0) !== 1)
      .sort((a, b) => Number((a.data || {}).sort_order || 0) - Number((b.data || {}).sort_order || 0));
    const notes = window.TrilogySync.listRecords(store, "catatan", "notes")
      .filter((n) => !hideLocked || Number((n.data || {}).notebook_is_locked || 0) !== 1)
      .sort((a, b) => Number((a.data || {}).sort_order || 0) - Number((b.data || {}).sort_order || 0));

    $("notebookChips").innerHTML = [
      `<button type="button" class="chip ${selectedNotebookUid === "" ? "active" : ""}" data-nb="">Semua (${notebooks.length})</button>`,
      ...notebooks.map((nb) => {
        const d = nb.data || {};
        const uid = String(d.uid || nb.sync_id);
        return `<button type="button" class="chip ${selectedNotebookUid === uid ? "active" : ""}" data-nb="${esc(uid)}">${esc(d.icon || "📓")} ${esc(d.title || "Notebook")}${Number(d.is_locked || 0) === 1 ? " 🔒" : ""}</button>`;
      }),
    ].join("");

    const filteredNotes = selectedNotebookUid
      ? notes.filter((n) => String((n.data || {}).notebook_uid || "") === selectedNotebookUid)
      : notes;
    const ngBox = $("noteGroupChips");
    if (filteredNotes.length > 0) {
      ngBox.classList.remove("hidden");
      ngBox.innerHTML = [
        `<button type="button" class="chip ${selectedNoteUid === "" ? "active" : ""}" data-ng="">Semua Grup</button>`,
        ...filteredNotes.map((n) => {
          const d = n.data || {};
          const uid = String(d.uid || n.sync_id);
          return `<button type="button" class="chip ${selectedNoteUid === uid ? "active" : ""}" data-ng="${esc(uid)}">${esc(d.icon || "📝")} ${esc(d.title || "Catatan")}</button>`;
        }),
      ].join("");
    } else {
      ngBox.classList.add("hidden");
    }

    let pages = window.TrilogySync.listRecords(store, "catatan", "pages");
    if (hideLocked) pages = pages.filter((p) => Number((p.data || {}).notebook_is_locked || 0) !== 1);
    if (selectedNotebookUid) pages = pages.filter((p) => !((p.data || {}).notebook_uid) || String(p.data.notebook_uid) === selectedNotebookUid);
    if (selectedNoteUid) pages = pages.filter((p) => String((p.data || {}).note_uid || "") === selectedNoteUid);
    pages.sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")));

    $("pageList").innerHTML = pages.length === 0
      ? `<div class="empty-state">Belum ada halaman pada filter ini.</div>`
      : pages.map((rec) => {
          const d = rec.data || {};
          const blocks = getBlocksForPage(rec);
          const textBlock = blocks.find((b) => (b.data || {}).block_type !== "spreadsheet");
          const sheetCount = blocks.filter((b) => (b.data || {}).block_type === "spreadsheet").length;
          let snippet = "";
          if (textBlock) {
            const cj = parseJsonSafe((textBlock.data || {}).content_json, {});
            if (cj.html) snippet = htmlToPlainText(cj.html).slice(0, 130);
          }
          const sel = rec.sync_id === activePageSyncId ? "selected" : "";
          const lock = Number(d.notebook_is_locked || 0) === 1 ? ' <span class="lock-tag">🔒 Vault</span>' : "";
          return `
            <div class="item-card ${sel}" data-edit-note="${esc(rec.sync_id)}" style="cursor:pointer;">
              <div class="item-main">
                <p class="item-title">${esc(d.icon || "📄")} ${esc(d.title || "(Tanpa judul)")}${lock}</p>
                ${snippet ? `<p class="note-snippet">${esc(snippet)}</p>` : ""}
                <p class="item-sub">${sheetCount ? `📊 ${sheetCount} tabel · ` : ""}${esc(fmtTime(rec.updated_at))}</p>
              </div>
              ${rec.is_dirty ? '<span class="pill dirty">Sync</span>' : ""}
            </div>`;
        }).join("");

    if (activePageSyncId && store.catatan.pages[activePageSyncId] && isDesktopActive()) {
      loadInlineEditor(activePageSyncId);
    }
  }

  function loadInlineEditor(syncId) {
    const pageRec = store.catatan.pages[syncId];
    if (!pageRec) return;
    activePageSyncId = syncId;
    const d = pageRec.data || {};
    $("inlineEditorEmpty").classList.add("hidden");
    $("inlineEditorBody").classList.remove("hidden");
    $("inlineTitle").value = d.title || "";

    const blocks = getBlocksForPage(pageRec);
    const textBlock = blocks.find((b) => (b.data || {}).block_type !== "spreadsheet");
    activeBlockSyncId = textBlock ? textBlock.sync_id : "";
    const cj = textBlock ? parseJsonSafe((textBlock.data || {}).content_json, {}) : {};
    $("inlineRichEdit").innerHTML = cj.html ? sanitizeNoteHtml(cj.html) : "";

    const sheetBlocks = blocks.filter((b) => (b.data || {}).block_type === "spreadsheet");
    const box = $("inlineTablesContainer");
    box.innerHTML = sheetBlocks.map((sb) => renderSpreadsheetHtml(sb)).join("");
    bindSheetCellEdits(box);
    mountInkForBlock($("inlineInkContainer"), textBlock, String(d.uid || syncId));

    $("inlineMeta").textContent = `Mode: ${d.default_mode || "plain"} · Blok: ${blocks.length} · Update: ${fmtTime(d.updated_at)}`;
  }

  function savePageContent(syncId, blockSyncId, title, richHtml, tagsText = null) {
    const sid = syncId || `pg-${window.TrilogySync.newUuid().slice(0, 12)}`;
    const existing = (store.catatan.pages[sid] && store.catatan.pages[sid].data) || {};
    const now = window.TrilogySync.nowIso();
    const pageUid = existing.uid || sid;
    const patch = {
      ...existing,
      uid: pageUid,
      note_uid: existing.note_uid || selectedNoteUid || "",
      notebook_uid: existing.notebook_uid || selectedNotebookUid || "",
      title: title.trim() || "(Tanpa judul)",
      icon: existing.icon || "📄",
      default_mode: existing.default_mode || "plain",
      created_at: existing.created_at || now,
    };
    if (tagsText !== null) {
      patch.tags_json = JSON.stringify(tagsText.split(",").map((t) => t.trim()).filter(Boolean));
    }
    window.TrilogySync.upsertLocalRecord(store, "catatan", "pages", sid, patch);

    const cleanHtml = sanitizeNoteHtml(richHtml);
    if (blockSyncId && store.catatan.page_blocks[blockSyncId]) {
      const bData = store.catatan.page_blocks[blockSyncId].data || {};
      const cj = parseJsonSafe(bData.content_json, {});
      cj.html = cleanHtml;
      window.TrilogySync.upsertLocalRecord(store, "catatan", "page_blocks", blockSyncId, {
        ...bData,
        page_uid: bData.page_uid || pageUid,
        content_json: JSON.stringify(cj),
      });
    } else if (cleanHtml.replace(/<[^>]*>/g, "").trim()) {
      const newBlockSid = `pb-${window.TrilogySync.newUuid().slice(0, 12)}`;
      window.TrilogySync.upsertLocalRecord(store, "catatan", "page_blocks", newBlockSid, {
        uid: newBlockSid,
        page_uid: pageUid,
        block_type: "plain",
        title: "",
        sort_order: 0,
        content_json: JSON.stringify({ html: cleanHtml }),
      });
    }
    renderAll();
    showToast("Catatan disimpan lokal. Tekan Sync untuk kirim.", "ok");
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
    if ($("chkHideLocked")) $("chkHideLocked").checked = shouldHideLockedOnDevice();
    $("inputSupabaseUrl").value = cfg.supabase_url || "";
    $("inputSupabaseKey").value = cfg.supabase_key || "";
    const sessPass = sessionStorage.getItem(SESSION_PASS_KEY);
    if (sessPass && !$("inputPassphrase").value) $("inputPassphrase").value = sessPass;
    $("syncMetaList").innerHTML = ["planer", "keuangan", "catatan"]
      .map((m) => `<div class="item-card"><div class="item-main"><p class="item-title">${m}</p></div><span class="item-sub">${esc(fmtTime((cfg.last_sync_at || {})[m]))}</span></div>`)
      .join("");
    if ($("themePickerRow") && window.TrilogyPolish) {
      $("themePickerRow").innerHTML = window.TrilogyPolish.renderThemePickerHtml();
      $("themePickerRow").querySelectorAll("[data-theme-preset]").forEach((btn) => {
        btn.addEventListener("click", () => {
          window.TrilogyPolish.applyTheme(btn.dataset.themePreset);
          renderAkun();
          showToast(`Tema: ${window.TrilogyPolish.PRESETS[btn.dataset.themePreset].name}`, "ok");
        });
      });
    }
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
    if (!client.isSignedIn()) { switchTab("akun"); showToast("Login ke akun Supabase terlebih dahulu.", "error"); return; }
    const pass = getPassphrase();
    if (cfg.encrypt_records && !pass) { switchTab("akun"); $("inputPassphrase").focus(); showToast("Isi passphrase enkripsi terlebih dahulu.", "error"); return; }
    if (pass) setPassphrase(pass);
    syncing = true;
    $("btnTopSync").classList.add("spinning");
    try {
      const res = await window.TrilogySync.runDeltaSync(client, store, pass);
      const msg = `Sync selesai: ↑ ${res.pushed} push, ↓ ${res.pulled} pull${res.decryptErrors > 0 ? ` (${res.decryptErrors} gagal dekripsi)` : ""}`;
      showToast(msg, res.decryptErrors > 0 ? "error" : "ok");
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
    $("noteBlockSyncId").value = "";
    const preview = $("noteMetaPreview");
    const tablesBox = $("noteTablesContainer");
    tablesBox.innerHTML = "";
    if (syncId && store.catatan.pages[syncId]) {
      const pageRec = store.catatan.pages[syncId];
      const d = pageRec.data || {};
      let tags = parseJsonSafe(d.tags_json, []);
      if (!Array.isArray(tags)) tags = [];
      $("noteDialogTitle").textContent = `${d.icon || "📄"} ${d.title || "Halaman"}`;
      $("noteTitle").value = d.title || "";
      $("noteTags").value = tags.join(", ");
      const blocks = getBlocksForPage(pageRec);
      const textBlock = blocks.find((b) => (b.data || {}).block_type !== "spreadsheet");
      $("noteBlockSyncId").value = textBlock ? textBlock.sync_id : "";
      const cj = textBlock ? parseJsonSafe((textBlock.data || {}).content_json, {}) : {};
      $("noteContentEdit").innerHTML = cj.html ? sanitizeNoteHtml(cj.html) : "";
      const sheetBlocks = blocks.filter((b) => (b.data || {}).block_type === "spreadsheet");
      tablesBox.innerHTML = sheetBlocks.map((sb) => renderSpreadsheetHtml(sb)).join("");
      bindSheetCellEdits(tablesBox);
      mountInkForBlock($("noteInkContainer"), textBlock, String(d.uid || syncId));
      preview.textContent = `Mode: ${d.default_mode || "plain"} · Blok: ${blocks.length} · Update: ${fmtTime(d.updated_at)}`;
      preview.classList.remove("hidden");
    } else {
      $("noteDialogTitle").textContent = "Tambah Halaman Baru";
      $("noteForm").reset();
      $("noteContentEdit").innerHTML = "";
      preview.classList.add("hidden");
    }
    $("noteDialog").showModal();
  }

  function execRte(cmdSpec, targetEl) {
    targetEl.focus();
    const [cmd, arg] = cmdSpec.split(":");
    document.execCommand(cmd, false, arg || null);
  }

  function bindEvents() {
    document.querySelectorAll(".nav-item, .sb-item[data-tab], .sb-account[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });
    document.querySelectorAll("[data-nav]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.nav));
    });
    document.querySelectorAll("[data-close-dialog]").forEach((btn) => {
      btn.addEventListener("click", () => $(btn.dataset.closeDialog).close());
    });

    // Layout mode toggle (Auto -> Desktop -> HP)
    $("btnLayoutToggle").addEventListener("click", () => {
      const order = ["auto", "desktop", "mobile"];
      const next = order[(order.indexOf(getLayoutMode()) + 1) % order.length];
      applyLayoutMode(next);
      showToast(`Tampilan: ${next === "auto" ? "Auto" : next === "desktop" ? "Mode Desktop" : "Mode HP"}`, "ok");
    });

    // Rich-text toolbars
    document.querySelectorAll("[data-rte]").forEach((btn) => {
      btn.addEventListener("click", () => execRte(btn.dataset.rte, $("inlineRichEdit")));
    });
    document.querySelectorAll("[data-rte-modal]").forEach((btn) => {
      btn.addEventListener("click", () => execRte(btn.dataset.rteModal, $("noteContentEdit")));
    });

    $("btnInlineSave").addEventListener("click", () => {
      if (!activePageSyncId) return;
      savePageContent(activePageSyncId, activeBlockSyncId, $("inlineTitle").value, $("inlineRichEdit").innerHTML);
    });

    // Sync
    $("btnTopSync").addEventListener("click", doSync);
    $("btnHomeSync").addEventListener("click", doSync);
    $("btnAcctSync").addEventListener("click", doSync);
    $("btnHomeAccount").addEventListener("click", () => switchTab("akun"));

    // Planer
    document.querySelectorAll("[data-plan-view]").forEach((chip) => {
      chip.addEventListener("click", () => {
        planViewMode = chip.dataset.planView;
        document.querySelectorAll("[data-plan-view]").forEach((c) => c.classList.toggle("active", c === chip));
        renderPlaner();
      });
    });
    if ($("planSearch")) {
      $("planSearch").addEventListener("input", (e) => {
        planSearchQuery = e.target.value.trim();
        renderPlaner();
      });
    }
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
        togglePlanDone(tBtn.dataset.togglePlan);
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
        status, progress,
        notes: $("planNotes").value.trim(),
        created_at: existing.created_at || window.TrilogySync.nowIso(),
      });
      $("planDialog").close();
      renderAll();
      showToast("Rencana disimpan lokal.", "ok");
    });

    // Keuangan
    if ($("btnExportCsv")) {
      $("btnExportCsv").addEventListener("click", () => {
        const allTxs = window.TrilogySync.listRecords(store, "keuangan", "transactions");
        const filtered = window.TrilogyKeuanganPro ? window.TrilogyKeuanganPro.filterTransactions(allTxs) : allTxs;
        if (!filtered.length) return showToast("Belum ada transaksi untuk diekspor.", "error");
        window.TrilogyPolish.exportTransactionsCsv(filtered);
        showToast(`Diekspor ${filtered.length} transaksi ke CSV.`, "ok");
      });
    }
    $("btnAddTx").addEventListener("click", () => openTxDialog());
    $("txList").addEventListener("click", (e) => {
      const el = e.target.closest("[data-edit-tx]");
      if (el) openTxDialog(el.dataset.editTx);
    });
    $("btnDeleteTx").addEventListener("click", () => {
      const sid = $("txSyncId").value;
      if (!sid || !store.keuangan.transactions[sid]) return;
      if (!confirm("Hapus transaksi ini?")) return;
      const entry = store.keuangan.transactions[sid];
      entry.deleted_at = window.TrilogySync.nowIso();
      entry.is_dirty = true;
      window.TrilogySync.saveStore(store);
      $("txDialog").close();
      renderAll();
      showToast("Transaksi ditandai hapus.");
    });
    $("txForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const amount = Number($("txAmount").value || 0);
      if (amount <= 0) return;
      const sid = $("txSyncId").value || `tx-m-${window.TrilogySync.newUuid().slice(0, 12)}`;
      const existing = (store.keuangan.transactions[sid] && store.keuangan.transactions[sid].data) || {};
      const now = window.TrilogySync.nowIso();
      window.TrilogySync.upsertLocalRecord(store, "keuangan", "transactions", sid, {
        ...existing,
        tx_type: $("txType").value, amount, currency: "Rp", amount_idr: amount,
        item_name: $("txItem").value.trim(), counterparty: $("txCounterparty").value.trim(),
        notes: $("txNotes").value.trim(), occurred_at: existing.occurred_at || now, created_at: existing.created_at || now,
      });
      $("txDialog").close();
      renderAll();
      showToast("Transaksi disimpan lokal.", "ok");
    });

    // Global Command Palette (Ctrl+K)
    if ($("btnCmdOpen")) $("btnCmdOpen").addEventListener("click", openCommandPalette);
    if ($("cmdInput")) $("cmdInput").addEventListener("input", (e) => renderCommandResults(e.target.value));
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openCommandPalette();
      }
    });

    // Catatan
    if ($("btnOpenGraph")) {
      $("btnOpenGraph").addEventListener("click", () => {
        $("graphBody").innerHTML = window.TrilogyV11.renderKnowledgeGraphHtml(store);
        $("graphBody").querySelectorAll("[data-kg-open]").forEach((node) => {
          node.addEventListener("click", () => {
            const sid = node.dataset.kgOpen;
            $("graphDialog").close();
            activePageSyncId = sid;
            if (isDesktopActive()) { loadInlineEditor(sid); renderCatatan(); }
            else openNoteDialog(sid);
          });
        });
        $("graphDialog").showModal();
      });
    }
    if ($("btnToggleSplit")) {
      $("btnToggleSplit").addEventListener("click", () => {
        const pane = $("splitViewPane");
        pane.classList.toggle("hidden");
        if (!pane.classList.contains("hidden")) {
          const pages = window.TrilogySync.listRecords(store, "catatan", "pages");
          const sel = $("splitPageSelect");
          sel.innerHTML = pages.map((p) => `<option value="${esc(p.sync_id)}">${esc((p.data || {}).title || "Halaman")}</option>`).join("");
          const renderSplit = () => {
            const pRec = store.catatan.pages[sel.value];
            if (!pRec) { $("splitPageContent").innerHTML = ""; return; }
            const blocks = getBlocksForPage(pRec);
            const tb = blocks.find((b) => (b.data || {}).block_type !== "spreadsheet");
            const cj = tb ? parseJsonSafe((tb.data || {}).content_json, {}) : {};
            $("splitPageContent").innerHTML = cj.html ? sanitizeNoteHtml(cj.html) : `<p class="muted tiny">(Kosong)</p>`;
          };
          sel.onchange = renderSplit;
          renderSplit();
        }
      });
    }
    $("btnAddNote").addEventListener("click", () => openNoteDialog());
    $("notebookChips").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-nb]");
      if (!chip) return;
      selectedNotebookUid = chip.dataset.nb || "";
      selectedNoteUid = "";
      renderCatatan();
    });
    $("noteGroupChips").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-ng]");
      if (!chip) return;
      selectedNoteUid = chip.dataset.ng || "";
      renderCatatan();
    });
    $("pageList").addEventListener("click", (e) => {
      const el = e.target.closest("[data-edit-note]");
      if (!el) return;
      const sid = el.dataset.editNote;
      const pageRec = store.catatan.pages[sid];
      if (!pageRec || !ensureLockedNotebookAccess(pageRec)) return;
      activePageSyncId = sid;
      if (isDesktopActive()) {
        loadInlineEditor(sid);
        renderCatatan();
      } else {
        openNoteDialog(sid);
      }
    });
    $("noteForm").addEventListener("submit", (e) => {
      e.preventDefault();
      savePageContent($("noteSyncId").value, $("noteBlockSyncId").value, $("noteTitle").value, $("noteContentEdit").innerHTML, $("noteTags").value);
      $("noteDialog").close();
    });

    // Akun & Auth
    $("btnSignIn").addEventListener("click", async () => {
      const email = $("inputEmail").value.trim(), pass = $("inputPassword").value;
      if (!email || !pass) return showToast("Isi email & password.", "error");
      try { await client.signIn(email, pass); showToast("Login berhasil!", "ok"); renderAll(); }
      catch (err) { showToast(`Login gagal: ${err.message}`, "error"); }
    });
    $("btnSignUp").addEventListener("click", async () => {
      const email = $("inputEmail").value.trim(), pass = $("inputPassword").value;
      if (!email || !pass) return showToast("Isi email & password.", "error");
      try { await client.signUp(email, pass); showToast(client.isSignedIn() ? "Akun dibuat & login!" : "Cek email konfirmasi.", "ok"); renderAll(); }
      catch (err) { showToast(`Daftar gagal: ${err.message}`, "error"); }
    });
    $("btnSignOut").addEventListener("click", () => { client.signOut(); showToast("Berhasil logout."); renderAll(); });
    $("inputPassphrase").addEventListener("input", (e) => setPassphrase(e.target.value));
    $("chkEncrypt").addEventListener("change", (e) => { cfg.encrypt_records = Boolean(e.target.checked); window.TrilogySupabase.saveConfig(cfg); renderHeader(); });
    if ($("chkHideLocked")) {
      $("chkHideLocked").addEventListener("change", (e) => {
        localStorage.setItem("tw_hide_locked_notebooks", e.target.checked ? "1" : "0");
        selectedNotebookUid = "";
        selectedNoteUid = "";
        renderAll();
        showToast(e.target.checked ? "Notebook terkunci disembunyikan di perangkat ini." : "Notebook terkunci ditampilkan (🔒).");
      });
    }
    $("btnSaveServerCfg").addEventListener("click", () => {
      cfg.supabase_url = $("inputSupabaseUrl").value.trim() || window.TrilogySupabase.DEFAULT_SUPABASE_URL;
      cfg.supabase_key = $("inputSupabaseKey").value.trim() || window.TrilogySupabase.DEFAULT_SUPABASE_KEY;
      window.TrilogySupabase.saveConfig(cfg);
      showToast("Konfigurasi Supabase disimpan.", "ok");
    });
    $("btnResetCache").addEventListener("click", () => {
      if (!confirm("Hapus seluruh cache data lokal di perangkat ini?")) return;
      store = window.TrilogySync.resetStore();
      cfg.last_sync_at = {};
      window.TrilogySupabase.saveConfig(cfg);
      activePageSyncId = "";
      renderAll();
      showToast("Cache lokal direset.");
    });

    // Install Prompt
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    const installBanner = $("installBanner");
    if (!isStandalone && installBanner) {
      installBanner.classList.remove("hidden");
      $("btnInstallApp").addEventListener("click", async () => {
        if (deferredInstallPrompt) {
          deferredInstallPrompt.prompt();
          await deferredInstallPrompt.userChoice.catch(() => {});
          deferredInstallPrompt = null;
          installBanner.classList.add("hidden");
        } else {
          showToast("Ketuk menu ⋮ di Chrome → 'Tambahkan ke layar utama' / 'Install app'.");
        }
      });
    }
    window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstallPrompt = e; if (installBanner && !isStandalone) installBanner.classList.remove("hidden"); });
    window.addEventListener("appinstalled", () => { if (installBanner) installBanner.classList.add("hidden"); showToast("Trilogy berhasil dipasang!", "ok"); });
  }

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
  if (window.TrilogyPolish) window.TrilogyPolish.applyTheme(window.TrilogyPolish.getActiveTheme());
  applyLayoutMode(getLayoutMode());
  bindEvents();
  renderAll();
})();
