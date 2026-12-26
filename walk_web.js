/**
 * Walk the Talk — Web Replica matching the PC Desktop tabs & layout.
 * Tabs:
 *  1. 📅 Hari Ini (Quick Add inline + Terlambat + Hari Ini + Tanpa Tenggat)
 *  2. 📊 Spreadsheet (tabel rencana interaktif + search & filter status)
 *  3. 📆 Kalender & Agenda (grid bulanan + rencana per tanggal)
 *  4. 🎯 Goals & Proyek (progress bar otomatis dari rencana terkait)
 *  5. 📈 Analitik & Review (KPI + Donut SVG penyelesaian)
 *  6. ⚡ Kanban (board 3 kolom)
 */
(function (global) {
  "use strict";

  let activeTab = "today"; // today | sheet | calendar | goals | analytics | kanban
  let searchQuery = "";
  let statusFilter = "all";

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function renderSpreadsheetTab(plans) {
    const q = searchQuery.toLowerCase();
    const filtered = plans.filter((r) => {
      const d = r.data || {};
      if (statusFilter !== "all" && (d.status || "Belum") !== statusFilter) return false;
      if (q && !`${d.name || ""} ${d.notes || ""} ${d.plan_type || ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const rows = filtered.map((r, idx) => {
      const d = r.data || {};
      const st = d.status || "Belum";
      const prog = Math.min(100, Math.max(0, Number(d.progress || 0)));
      const target = d.target_datetime ? String(d.target_datetime).replace("T", " ").slice(0, 16) : "—";
      return `
        <tr>
          <td style="opacity:.6;text-align:center;">${idx + 1}</td>
          <td data-edit-plan="${esc(r.sync_id)}" style="cursor:pointer;font-weight:600;min-width:190px;white-space:normal;">${esc(d.name || "(Tanpa judul)")}</td>
          <td>${esc(d.plan_type || "Tanpa Tenggat")}</td>
          <td>${esc(target)}</td>
          <td>
            <select class="wtt-inline-sel" data-wtt-status="${esc(r.sync_id)}">
              <option value="Belum" ${st === "Belum" ? "selected" : ""}>Belum</option>
              <option value="On Progress" ${st === "On Progress" ? "selected" : ""}>On Progress</option>
              <option value="Done" ${st === "Done" ? "selected" : ""}>Done</option>
            </select>
          </td>
          <td style="text-align:center;">${prog}%</td>
        </tr>`;
    }).join("");

    return `
      <div class="section-card">
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <input type="text" id="wttSearch" value="${esc(searchQuery)}" placeholder="🔍 Cari nama rencana atau catatan..." style="flex:1;min-width:180px;" />
          <select id="wttStatusFilter" style="width:140px;">
            <option value="all" ${statusFilter === "all" ? "selected" : ""}>Semua Status</option>
            <option value="Belum" ${statusFilter === "Belum" ? "selected" : ""}>Belum</option>
            <option value="On Progress" ${statusFilter === "On Progress" ? "selected" : ""}>On Progress</option>
            <option value="Done" ${statusFilter === "Done" ? "selected" : ""}>Done</option>
          </select>
        </div>
        <div class="sheet-scroll">
          <table class="sheet-table">
            <thead>
              <tr><th>#</th><th>Nama Rencana</th><th>Tipe</th><th>Target Waktu</th><th>Status</th><th>Progress</th></tr>
            </thead>
            <tbody>${rows || `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:16px;">Tidak ada rencana cocok.</td></tr>`}</tbody>
          </table>
        </div>
      </div>`;
  }

  function renderGoalsTab(store, plans) {
    const goals = window.TrilogySync.listRecords(store, "planer", "goals");
    if (!goals.length) {
      return `<div class="section-card"><div class="empty-state">Belum ada Goal/Proyek tersinkron.</div></div>`;
    }
    return `<div class="split-desktop">${goals.map((g) => {
      const gd = g.data || {};
      const linked = plans.filter((p) => (p.data || {}).goal_id != null && Number(p.data.goal_id) === Number(gd.id));
      const doneCnt = linked.filter((p) => (p.data || {}).status === "Done").length;
      const pct = linked.length ? Math.round((doneCnt / linked.length) * 100) : 0;
      return `
        <div class="section-card">
          <div class="section-head"><h3>🎯 ${esc(gd.title || "Goal")}</h3><span class="pill ${pct >= 100 ? "ok" : "subtle"}">${pct}%</span></div>
          <p class="muted small">${esc(gd.description || (gd.target_date ? `Target: ${gd.target_date}` : "Aktif"))}</p>
          <div class="mini-progress" style="height:6px;margin-top:8px;"><div class="mini-progress-bar" style="width:${pct}%"></div></div>
          <p class="muted tiny" style="margin-top:6px;">${doneCnt} / ${linked.length} rencana selesai</p>
        </div>`;
    }).join("")}</div>`;
  }

  function renderAnalyticsTab(plans) {
    const total = plans.length;
    const done = plans.filter((p) => (p.data || {}).status === "Done").length;
    const prog = plans.filter((p) => (p.data || {}).status === "On Progress").length;
    const belum = total - done - prog;
    const today = window.TrilogyPlanerPro.todayYmd();
    const overdue = plans.filter((p) => {
      const d = p.data || {};
      return d.status !== "Done" && d.target_datetime && String(d.target_datetime).slice(0, 10) < today;
    }).length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    const r = 34, circ = 2 * Math.PI * r, len = (pct / 100) * circ;

    return `
      <div class="kpi-grid">
        <div class="kpi-card static"><span class="kpi-label">Total Rencana</span><strong class="kpi-value">${total}</strong></div>
        <div class="kpi-card static"><span class="kpi-label">Selesai</span><strong class="kpi-value text-ok">${done}</strong></div>
        <div class="kpi-card static"><span class="kpi-label">On Progress</span><strong class="kpi-value accent-gold">${prog}</strong></div>
        <div class="kpi-card static"><span class="kpi-label">Terlambat</span><strong class="kpi-value text-danger">${overdue}</strong></div>
      </div>
      <div class="section-card">
        <div class="section-head"><h3>Ringkasan Penyelesaian</h3><span class="pill subtle">${pct}%</span></div>
        <div class="fin-donut-wrap">
          <svg viewBox="0 0 92 92" width="96" height="96">
            <circle cx="46" cy="46" r="${r}" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="11"/>
            <circle cx="46" cy="46" r="${r}" fill="none" stroke="#5dd39e" stroke-width="11"
              stroke-dasharray="${len.toFixed(1)} ${circ.toFixed(1)}" transform="rotate(-90 46 46)"/>
            <text x="46" y="49" text-anchor="middle" fill="#f4eef1" font-size="12" font-weight="700">${pct}%</text>
          </svg>
          <div class="fin-legend">
            <span><i class="lg-dot ok"></i> Selesai: ${done}</span>
            <span><i class="lg-dot" style="background:var(--secondary)"></i> On Progress: ${prog}</span>
            <span><i class="lg-dot" style="background:var(--text-muted)"></i> Belum: ${belum}</span>
          </div>
        </div>
      </div>`;
  }

  function render(container, store, callbacks) {
    const plans = window.TrilogySync.listRecords(store, "planer", "plans")
      .sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")));

    const tabs = [
      ["today", "📅 Hari Ini"],
      ["sheet", "📊 Spreadsheet"],
      ["calendar", "📆 Kalender & Agenda"],
      ["goals", "🎯 Goals & Proyek"],
      ["analytics", "📈 Analitik & Review"],
      ["kanban", "⚡ Kanban"],
    ];

    let body = "";
    if (activeTab === "today") {
      body = `
        <form id="wttQuickForm" class="section-card" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <input type="text" id="wttQuickTitle" placeholder="⚡ Tambah rencana cepat hari ini..." style="flex:1;min-width:200px;" required />
          <button type="submit" class="btn btn-primary btn-sm">+ Tambah</button>
        </form>
        ${window.TrilogyPlanerPro.renderTodayHtml(plans)}`;
    } else if (activeTab === "sheet") {
      body = renderSpreadsheetTab(plans);
    } else if (activeTab === "calendar") {
      body = window.TrilogyPlanerPro.renderCalendarHtml(plans);
    } else if (activeTab === "goals") {
      body = renderGoalsTab(store, plans);
    } else if (activeTab === "analytics") {
      body = renderAnalyticsTab(plans);
    } else {
      body = window.TrilogyV11.renderKanbanHtml(plans);
    }

    container.innerHTML = `
      <div class="rwp-hero-head">
        <div>
          <h2 style="margin:0;letter-spacing:0.6px;">WALK THE TALK</h2>
          <p class="muted tiny" style="margin:2px 0 0;">Manajemen Rencana, Jadwal &amp; Target Terarah</p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="wttAddBtn">+ Rencana Baru</button>
      </div>
      <div class="rwp-tabs">
        ${tabs.map(([k, lbl]) => `<button type="button" class="rwp-tab ${activeTab === k ? "active" : ""}" data-wtt-tab="${k}">${lbl}</button>`).join("")}
      </div>
      ${body}`;

    container.querySelectorAll("[data-wtt-tab]").forEach((btn) => {
      btn.addEventListener("click", () => { activeTab = btn.dataset.wttTab; render(container, store, callbacks); });
    });
    const addBtn = container.querySelector("#wttAddBtn");
    if (addBtn) addBtn.addEventListener("click", () => callbacks.onEditPlan(""));

    const qForm = container.querySelector("#wttQuickForm");
    if (qForm) {
      qForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const title = container.querySelector("#wttQuickTitle").value.trim();
        if (!title) return;
        callbacks.onQuickAddPlan(title);
      });
    }

    container.querySelectorAll("[data-toggle-plan]").forEach((btn) => {
      btn.addEventListener("click", () => callbacks.onToggleDone(btn.dataset.togglePlan));
    });
    container.querySelectorAll("[data-edit-plan]").forEach((el) => {
      el.addEventListener("click", () => callbacks.onEditPlan(el.dataset.editPlan));
    });
    container.querySelectorAll("[data-wtt-status]").forEach((sel) => {
      sel.addEventListener("change", () => callbacks.onChangeStatus(sel.dataset.wttStatus, sel.value));
    });
    container.querySelectorAll("[data-kb-move]").forEach((btn) => {
      btn.addEventListener("click", () => callbacks.onChangeStatus(btn.dataset.kbMove, btn.dataset.kbStatus));
    });

    if (activeTab === "calendar") {
      window.TrilogyPlanerPro.bindCalendarEvents(container, () => render(container, store, callbacks));
    }
    const sEl = container.querySelector("#wttSearch");
    if (sEl) {
      sEl.addEventListener("input", (e) => {
        searchQuery = e.target.value;
        const pos = e.target.selectionStart;
        render(container, store, callbacks);
        const re = container.querySelector("#wttSearch");
        if (re) { re.focus(); re.setSelectionRange(pos, pos); }
      });
    }
    const fEl = container.querySelector("#wttStatusFilter");
    if (fEl) {
      fEl.addEventListener("change", (e) => {
        statusFilter = e.target.value;
        render(container, store, callbacks);
      });
    }
  }

  global.TrilogyWalkWeb = { render };
})(window);
