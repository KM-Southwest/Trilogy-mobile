/**
 * Rise with Purpose — Web Replica matching the PC Desktop layout & tabs.
 * Tabs:
 *  1. Catat Transaksi (2-column: inline entry form + Saldo Akun Simpanan + 5 Transaksi Terakhir)
 *  2. Komitmen Finansial (Hutang & Piutang)
 *  3. Perencanaan & Budgeting (Target Tabungan & Jadwal Pemasukan)
 *  4. Summary Interaktif (Donut + 6-month Bar SVG + Ringkasan per Kategori)
 *  5. Arsip Audit (searchable full transaction table + edit/delete)
 */
(function (global) {
  "use strict";

  let activeTab = "entry"; // entry | commit | plan | summary | audit
  let formMode = "income"; // income | expense | transfer
  let auditQuery = "";

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function fmtIdr(val) {
    const num = Number(val || 0);
    return `${num < 0 ? "-" : ""}Rp ${Math.round(Math.abs(num)).toLocaleString("id-ID")}`;
  }

  function nowLocalInput() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function computeAccountBalances(store) {
    const accounts = window.TrilogySync.listRecords(store, "keuangan", "accounts")
      .map((r) => r.data || {});
    const txs = window.TrilogySync.listRecords(store, "keuangan", "transactions")
      .map((r) => r.data || {});
    const byId = new Map();
    const balances = new Map();

    for (const a of accounts) {
      byId.set(Number(a.id), a.name);
      balances.set(a.name, Number(a.initial_balance || 0));
    }

    for (const tx of txs) {
      const amt = Number(tx.amount_idr ?? tx.amount ?? 0);
      const src = tx.account_name || byId.get(Number(tx.account_id)) || "Belum Ditentukan";
      const dst = tx.target_account_name || byId.get(Number(tx.target_account_id)) || "";
      if (!balances.has(src)) balances.set(src, 0);
      if (tx.tx_type === "income") {
        balances.set(src, balances.get(src) + amt);
      } else if (tx.tx_type === "expense") {
        balances.set(src, balances.get(src) - amt);
      } else if (tx.tx_type === "transfer") {
        balances.set(src, balances.get(src) - amt);
        if (dst) {
          if (!balances.has(dst)) balances.set(dst, 0);
          balances.set(dst, balances.get(dst) + amt);
        }
      }
    }
    const list = Array.from(balances.entries()).map(([name, bal]) => ({ name, bal }));
    const total = list.reduce((s, x) => s + x.bal, 0);
    return { list, total, accounts, byId };
  }

  function renderEntryTab(store) {
    const { list: balList, total, accounts } = computeAccountBalances(store);
    const cats = window.TrilogySync.listRecords(store, "keuangan", "categories")
      .map((r) => r.data || {})
      .filter((c) => c.kind === (formMode === "income" ? "income" : "expense"));
    const recent = window.TrilogySync.listRecords(store, "keuangan", "transactions")
      .sort((a, b) => String((b.data || {}).occurred_at || b.updated_at || "")
        .localeCompare(String((a.data || {}).occurred_at || a.updated_at || "")))
      .slice(0, 5);

    const accOpts = accounts.map((a) => `<option value="${esc(a.name)}">${esc(a.name)}</option>`).join("");
    const catOpts = cats.map((c) => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join("");
    const modeLabel = formMode === "income" ? "Pemasukan" : formMode === "expense" ? "Pengeluaran" : "Transfer";

    return `
      <div class="rwp-mode-row">
        <button type="button" class="rwp-mode-btn ${formMode === "income" ? "active" : ""}" data-rwp-mode="income">+ Pemasukan</button>
        <button type="button" class="rwp-mode-btn ${formMode === "expense" ? "active" : ""}" data-rwp-mode="expense">− Pengeluaran</button>
        <button type="button" class="rwp-mode-btn ${formMode === "transfer" ? "active" : ""}" data-rwp-mode="transfer">⇄ Transfer Antar Akun</button>
      </div>

      <div class="rwp-split">
        <form id="rwpEntryForm" class="section-card rwp-form-card">
          <h3>Catat ${modeLabel} Baru</h3>
          <p class="muted tiny mb-12">Hanya Nominal yang wajib diisi. Data otomatis tersimpan lokal &amp; siap sync.</p>

          <label class="rwp-field">
            <span>Nominal *:</span>
            <input type="number" id="rwpAmount" min="1" step="any" required placeholder="Nominal ${modeLabel.toLowerCase()} wajib diisi" />
          </label>
          ${formMode !== "transfer" ? `
          <label class="rwp-field">
            <span>Kategori:</span>
            <input type="text" id="rwpCategory" list="rwpCatList" placeholder="Pilih atau ketik kategori (opsional)" />
            <datalist id="rwpCatList">${catOpts}</datalist>
          </label>` : ""}
          <label class="rwp-field">
            <span>${formMode === "transfer" ? "Akun Asal:" : "Akun Simpanan:"}</span>
            <input type="text" id="rwpAccount" list="rwpAccList" placeholder="Pilih atau ketik akun (Cash, Gopay, BNI...)" />
            <datalist id="rwpAccList">${accOpts}</datalist>
          </label>
          ${formMode === "transfer" ? `
          <label class="rwp-field">
            <span>Akun Tujuan:</span>
            <input type="text" id="rwpTargetAccount" list="rwpAccList" placeholder="Pilih atau ketik akun tujuan" />
          </label>` : ""}
          <div class="rwp-field">
            <span>Waktu:</span>
            <div style="display:flex;gap:8px;flex:1;">
              <input type="datetime-local" id="rwpWhen" value="${nowLocalInput()}" style="flex:1;" />
              <button type="button" class="btn btn-ghost btn-sm" id="rwpNowBtn">Sekarang</button>
            </div>
          </div>
          <label class="rwp-field">
            <span>${formMode === "income" ? "Sumber:" : "Pihak / Toko:"}</span>
            <input type="text" id="rwpParty" placeholder="${formMode === "income" ? "Gaji, Klien, Orang Tua..." : "Nama toko / penerima"}" />
          </label>
          <label class="rwp-field">
            <span>Keterangan:</span>
            <input type="text" id="rwpNotes" placeholder="Keterangan tambahan (opsional)" />
          </label>
          <div class="btn-row mt-12" style="justify-content:space-between;">
            <button type="reset" class="btn btn-ghost btn-sm" style="flex:0 0 auto;">Reset Form</button>
            <button type="submit" class="btn btn-primary" style="flex:0 0 auto;">💾 Simpan ${modeLabel}</button>
          </div>
        </form>

        <div class="section-card rwp-side-card">
          <h3 style="color:var(--secondary);margin:0 0 4px;">Saldo Akun Simpanan (Rp)</h3>
          <p class="muted tiny mb-12">Dihitung dari saldo awal + seluruh transaksi tersinkron.</p>
          <div class="stack-list">
            ${balList.map((b) => `
              <div class="rwp-bal-row">
                <span>${esc(b.name)}</span>
                <strong class="${b.bal < 0 ? "text-danger" : ""}">${esc(fmtIdr(b.bal))}</strong>
              </div>`).join("") || `<p class="muted tiny">Belum ada akun tersinkron. Tekan Sinkronkan &amp; Backup di laptop.</p>`}
          </div>
          <div class="rwp-total-row">
            <span>Total Saldo:</span>
            <strong class="accent-gold">${esc(fmtIdr(total))}</strong>
          </div>

          <h3 style="color:var(--secondary);margin:16px 0 8px;">5 Transaksi Terakhir</h3>
          <div class="stack-list">
            ${recent.map((r) => {
              const d = r.data || {};
              const isIn = d.tx_type === "income";
              const sign = isIn ? "+" : d.tx_type === "transfer" ? "↔ " : "− ";
              const acc = d.account_name || "Belum Ditentukan";
              const cat = d.category_name ? ` [${d.category_name}]` : "";
              const label = d.item_name || d.counterparty || d.notes || "";
              const dt = String(d.occurred_at || r.updated_at || "").replace("T", " ").slice(0, 16);
              return `<div class="rwp-recent-item" data-edit-tx="${esc(r.sync_id)}">${sign}${esc(fmtIdr(d.amount_idr ?? d.amount ?? 0))} · ${esc(acc)}${esc(cat)}${label ? ` · ${esc(label)}` : ""} <span class="muted">(${esc(dt)})</span></div>`;
            }).join("") || `<p class="muted tiny">Belum ada transaksi.</p>`}
          </div>
        </div>
      </div>`;
  }

  function renderCommitTab(store) {
    const debts = window.TrilogySync.listRecords(store, "keuangan", "debts");
    const recvs = window.TrilogySync.listRecords(store, "keuangan", "receivables");
    return `
      <div class="split-desktop">
        <div class="section-card">
          <div class="section-head"><h3>Hutang Aktif &amp; Lunas</h3><span class="pill subtle">${debts.length}</span></div>
          <div class="stack-list">
            ${debts.map((r) => {
              const d = r.data || {};
              return `<div class="item-card"><div class="item-main"><p class="item-title">${esc(d.source_name || "-")}</p><p class="item-sub">Cicilan ${esc(fmtIdr(d.installment_amount || 0))} · Jatuh tempo ${esc(d.next_due_date || "-")}</p></div><span class="pill ${d.status === "Lunas" ? "ok" : ""}">${esc(d.status || "Aktif")}</span></div>`;
            }).join("") || `<p class="muted small">Belum ada data hutang.</p>`}
          </div>
        </div>
        <div class="section-card">
          <div class="section-head"><h3>Piutang</h3><span class="pill subtle">${recvs.length}</span></div>
          <div class="stack-list">
            ${recvs.map((r) => {
              const d = r.data || {};
              return `<div class="item-card"><div class="item-main"><p class="item-title">${esc(d.borrower_name || "-")}</p><p class="item-sub">Pokok ${esc(fmtIdr(d.principal_amount || 0))} · Target ${esc(fmtIdr(d.expected_total_amount || 0))}</p></div><span class="pill subtle">${esc(d.status || "Aktif")}</span></div>`;
            }).join("") || `<p class="muted small">Belum ada data piutang tersinkron.</p>`}
          </div>
        </div>
      </div>`;
  }

  function renderPlanTab(store) {
    const goals = window.TrilogySync.listRecords(store, "keuangan", "savings_goals");
    const planned = window.TrilogySync.listRecords(store, "keuangan", "planned_incomes");
    return `
      <div class="split-desktop">
        <div class="section-card">
          <div class="section-head"><h3>Target Tabungan</h3><span class="pill subtle">${goals.length}</span></div>
          <div class="stack-list">
            ${goals.map((r) => window.TrilogyKeuanganPro.renderSavingsItem(r.data || {})).join("") || `<p class="muted small">Belum ada target tabungan.</p>`}
          </div>
        </div>
        <div class="section-card">
          <div class="section-head"><h3>Jadwal Pemasukan</h3><span class="pill subtle">${planned.length}</span></div>
          <div class="stack-list">
            ${planned.map((r) => {
              const d = r.data || {};
              return `<div class="item-card"><div class="item-main"><p class="item-title">${esc(d.title || "-")}</p><p class="item-sub">${esc(d.expected_date || "-")} · ${esc(d.source_category || "")}</p></div><strong class="text-ok" style="font-size:13px">${esc(fmtIdr(d.amount || 0))}</strong></div>`;
            }).join("") || `<p class="muted small">Belum ada jadwal pemasukan.</p>`}
          </div>
        </div>
      </div>`;
  }

  function renderSummaryTab(store) {
    const allTxs = window.TrilogySync.listRecords(store, "keuangan", "transactions")
      .sort((a, b) => String((b.data || {}).occurred_at || b.updated_at || "").localeCompare(String((a.data || {}).occurred_at || a.updated_at || "")));
    const txs = window.TrilogyKeuanganPro.filterTransactions(allTxs);
    let income = 0, expense = 0;
    const catTotals = {};
    for (const r of txs) {
      const d = r.data || {};
      const amt = Number(d.amount_idr ?? d.amount ?? 0);
      if (d.tx_type === "income") income += amt;
      else if (d.tx_type === "expense") {
        expense += amt;
        const c = d.category_name || "Tanpa Kategori";
        catTotals[c] = (catTotals[c] || 0) + amt;
      }
    }
    const catRows = Object.entries(catTotals).sort((a, b) => b[1] - a[1]).slice(0, 10);
    return `
      <div class="kpi-grid two-col">
        <div class="kpi-card static"><span class="kpi-label">Pemasukan</span><strong class="kpi-value text-ok">${esc(fmtIdr(income))}</strong></div>
        <div class="kpi-card static"><span class="kpi-label">Pengeluaran</span><strong class="kpi-value text-danger">${esc(fmtIdr(expense))}</strong></div>
      </div>
      ${window.TrilogyKeuanganPro.renderChartSvg(allTxs, income, expense)}
      <div class="section-card">
        <div class="section-head"><h3>Pengeluaran per Kategori</h3></div>
        <div class="stack-list">
          ${catRows.map(([name, val]) => {
            const pct = expense > 0 ? Math.round((val / expense) * 100) : 0;
            return `<div class="rwp-bal-row"><span>${esc(name)} <span class="muted tiny">(${pct}%)</span></span><strong class="text-danger">${esc(fmtIdr(val))}</strong></div>`;
          }).join("") || `<p class="muted small">Belum ada pengeluaran.</p>`}
        </div>
      </div>`;
  }

  function renderAuditTab(store) {
    const q = auditQuery.toLowerCase();
    const txs = window.TrilogySync.listRecords(store, "keuangan", "transactions")
      .sort((a, b) => String((b.data || {}).occurred_at || b.updated_at || "").localeCompare(String((a.data || {}).occurred_at || a.updated_at || "")))
      .filter((r) => {
        if (!q) return true;
        const d = r.data || {};
        return `${d.item_name || ""} ${d.counterparty || ""} ${d.account_name || ""} ${d.category_name || ""} ${d.notes || ""}`.toLowerCase().includes(q);
      });
    return `
      <div class="section-card">
        <input type="text" id="rwpAuditSearch" value="${esc(auditQuery)}" placeholder="🔍 Cari transaksi, akun, kategori, toko..." class="mb-12" />
        <div class="stack-list">
          ${txs.slice(0, 120).map((r) => {
            const d = r.data || {};
            const amt = Number(d.amount_idr ?? d.amount ?? 0);
            const isIn = d.tx_type === "income", isTrf = d.tx_type === "transfer";
            return `
              <div class="item-card" data-edit-tx="${esc(r.sync_id)}" style="cursor:pointer;">
                <div class="item-main">
                  <p class="item-title">${esc(d.item_name || d.counterparty || d.tx_type || "Transaksi")}</p>
                  <p class="item-sub">${esc(d.account_name || "Belum Ditentukan")}${d.category_name ? ` [${esc(d.category_name)}]` : ""} · ${esc(String(d.occurred_at || r.updated_at || "").replace("T", " ").slice(0, 16))}</p>
                </div>
                <strong class="${isIn ? "text-ok" : isTrf ? "accent-gold" : "text-danger"}" style="font-size:13px">${isIn ? "+" : isTrf ? "↔ " : "− "}${esc(fmtIdr(amt))}</strong>
              </div>`;
          }).join("") || `<div class="empty-state">Tidak ada transaksi cocok.</div>`}
        </div>
      </div>`;
  }

  function render(container, store, callbacks) {
    const tabs = [
      ["entry", "💳 Catat Transaksi"],
      ["commit", "💎 Komitmen Finansial"],
      ["plan", "🎯 Perencanaan & Budgeting"],
      ["summary", "📊 Summary Interaktif"],
      ["audit", "📋 Arsip Audit"],
    ];
    let body = "";
    if (activeTab === "entry") body = renderEntryTab(store);
    else if (activeTab === "commit") body = renderCommitTab(store);
    else if (activeTab === "plan") body = renderPlanTab(store);
    else if (activeTab === "summary") body = renderSummaryTab(store);
    else body = renderAuditTab(store);

    container.innerHTML = `
      <div class="rwp-hero-head">
        <div>
          <h2 style="margin:0;letter-spacing:0.6px;">RISE WITH PURPOSE</h2>
          <p class="muted tiny" style="margin:2px 0 0;">Manajemen Keuangan Pribadi Terarah</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-ghost btn-sm" id="rwpExportBtn">⬇ CSV</button>
        </div>
      </div>
      <div class="rwp-tabs">
        ${tabs.map(([k, lbl]) => `<button type="button" class="rwp-tab ${activeTab === k ? "active" : ""}" data-rwp-tab="${k}">${lbl}</button>`).join("")}
      </div>
      ${body}`;

    container.querySelectorAll("[data-rwp-tab]").forEach((btn) => {
      btn.addEventListener("click", () => { activeTab = btn.dataset.rwpTab; render(container, store, callbacks); });
    });
    container.querySelectorAll("[data-rwp-mode]").forEach((btn) => {
      btn.addEventListener("click", () => { formMode = btn.dataset.rwpMode; render(container, store, callbacks); });
    });
    container.querySelectorAll("[data-edit-tx]").forEach((el) => {
      el.addEventListener("click", () => callbacks.onEditTx(el.dataset.editTx));
    });
    const expBtn = container.querySelector("#rwpExportBtn");
    if (expBtn) expBtn.addEventListener("click", callbacks.onExportCsv);
    const nowBtn = container.querySelector("#rwpNowBtn");
    if (nowBtn) nowBtn.addEventListener("click", () => { container.querySelector("#rwpWhen").value = nowLocalInput(); });

    const form = container.querySelector("#rwpEntryForm");
    if (form) {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const amount = Number(container.querySelector("#rwpAmount").value || 0);
        if (amount <= 0) return;
        const cat = (container.querySelector("#rwpCategory") || {}).value || "";
        const acc = (container.querySelector("#rwpAccount") || {}).value || "Belum Ditentukan";
        const tgt = (container.querySelector("#rwpTargetAccount") || {}).value || "";
        const when = container.querySelector("#rwpWhen").value || nowLocalInput();
        const party = container.querySelector("#rwpParty").value.trim();
        const notes = container.querySelector("#rwpNotes").value.trim();
        callbacks.onQuickSaveTx({
          tx_type: formMode,
          amount,
          currency: "Rp",
          amount_idr: amount,
          category_name: cat.trim(),
          account_name: acc.trim() || "Belum Ditentukan",
          target_account_name: tgt.trim(),
          counterparty: party,
          item_name: notes || party || (formMode === "income" ? "Pemasukan" : formMode === "expense" ? "Pengeluaran" : "Transfer"),
          notes,
          occurred_at: when.replace("T", " "),
        });
      });
    }

    if (activeTab === "summary") {
      window.TrilogyKeuanganPro.bindMonthEvents(container, () => render(container, store, callbacks));
    }
    const searchEl = container.querySelector("#rwpAuditSearch");
    if (searchEl) {
      searchEl.addEventListener("input", (e) => {
        auditQuery = e.target.value;
        const pos = e.target.selectionStart;
        render(container, store, callbacks);
        const re = container.querySelector("#rwpAuditSearch");
        if (re) { re.focus(); re.setSelectionRange(pos, pos); }
      });
    }
  }

  global.TrilogyRiseWeb = { render };
})(window);
