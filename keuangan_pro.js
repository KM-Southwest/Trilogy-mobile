/**
 * Keuangan Pro Module untuk Trilogy Workspace PWA (Pure Vanilla JS + SVG Charts).
 * Fitur:
 *  - Filter bulan (< / > / Semua)
 *  - Grafik SVG Pemasukan vs Pengeluaran + Bar chart 6 bulan terakhir
 *  - Progress bar Tabungan (savings_goals)
 *  - Edit & Hapus transaksi
 */
(function (global) {
  "use strict";

  let activeMonth = ""; // "" = semua, atau "YYYY-MM"

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function fmtIdr(val) {
    const num = Number(val || 0);
    return `${num < 0 ? "-" : ""}Rp ${Math.round(Math.abs(num)).toLocaleString("id-ID")}`;
  }

  function monthOf(iso) {
    const m = /^(\d{4}-\d{2})/.exec(String(iso || ""));
    return m ? m[1] : "";
  }

  function monthLabel(ym) {
    if (!ym) return "Semua Bulan";
    const [y, mo] = ym.split("-");
    const names = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
    return `${names[Math.max(0, parseInt(mo, 10) - 1)] || mo} ${y}`;
  }

  function shiftMonth(ym, delta) {
    const now = new Date();
    const base = ym ? ym.split("-").map(Number) : [now.getFullYear(), now.getMonth() + 1];
    let y = base[0], m = base[1] + delta;
    if (m < 1) { m = 12; y -= 1; }
    if (m > 12) { m = 1; y += 1; }
    return `${y}-${String(m).padStart(2, "0")}`;
  }

  function filterTransactions(txs) {
    if (!activeMonth) return txs;
    return txs.filter((r) => monthOf((r.data || {}).occurred_at || r.updated_at) === activeMonth);
  }

  function renderChartSvg(allTxs, income, expense) {
    const total = Math.max(1, income + expense);
    const inPct = Math.round((income / total) * 100);
    const exPct = 100 - inPct;
    const radius = 34;
    const circ = 2 * Math.PI * radius;
    const inLen = (income / total) * circ;

    // 6-month bars
    const months = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    }
    const totals = months.map((ym) => {
      let inc = 0, exp = 0;
      for (const r of allTxs) {
        const d = r.data || {};
        if (monthOf(d.occurred_at || r.updated_at) !== ym) continue;
        const amt = Number(d.amount_idr ?? d.amount ?? 0);
        if (d.tx_type === "income") inc += amt;
        else if (d.tx_type === "expense") exp += amt;
      }
      return { ym, label: ym.slice(5), inc, exp };
    });
    const maxBar = Math.max(1, ...totals.flatMap((t) => [t.inc, t.exp]));

    const barsHtml = totals.map((t) => {
      const ih = Math.round((t.inc / maxBar) * 56);
      const eh = Math.round((t.exp / maxBar) * 56);
      return `
        <div class="fin-bar-col">
          <div class="fin-bar-pair">
            <span class="fin-bar in" style="height:${ih}px" title="Masuk ${esc(fmtIdr(t.inc))}"></span>
            <span class="fin-bar ex" style="height:${eh}px" title="Keluar ${esc(fmtIdr(t.exp))}"></span>
          </div>
          <span class="fin-bar-lbl">${t.label}</span>
        </div>`;
    }).join("");

    return `
      <div class="section-card fin-chart-card">
        <div class="fin-month-bar">
          <button type="button" class="mini-btn" data-fin-month="prev">‹</button>
          <strong>${esc(monthLabel(activeMonth))}</strong>
          <button type="button" class="mini-btn" data-fin-month="next">›</button>
          <button type="button" class="mini-btn" data-fin-month="all">Semua</button>
        </div>
        <div class="fin-chart-grid">
          <div class="fin-donut-wrap">
            <svg viewBox="0 0 92 92" width="92" height="92" aria-label="Rasio pemasukan dan pengeluaran">
              <circle cx="46" cy="46" r="${radius}" fill="none" stroke="#f06c7a" stroke-width="11" opacity="0.82"/>
              <circle cx="46" cy="46" r="${radius}" fill="none" stroke="#5dd39e" stroke-width="11"
                stroke-dasharray="${inLen.toFixed(1)} ${circ.toFixed(1)}"
                transform="rotate(-90 46 46)"/>
              <text x="46" y="49" text-anchor="middle" fill="#f4eef1" font-size="11" font-weight="700">${inPct}%</text>
            </svg>
            <div class="fin-legend">
              <span><i class="lg-dot ok"></i> Masuk ${inPct}%</span>
              <span><i class="lg-dot ex"></i> Keluar ${exPct}%</span>
            </div>
          </div>
          <div class="fin-bars-wrap">${barsHtml}</div>
        </div>
      </div>`;
  }

  function renderSavingsItem(d) {
    const cur = Number(d.current_saved || 0);
    const tgt = Math.max(1, Number(d.target_amount || 1));
    const pct = Math.min(100, Math.round((cur / tgt) * 100));
    return `
      <div class="item-card">
        <div class="item-main">
          <p class="item-title">🎯 ${esc(d.name || "-")}</p>
          <p class="item-sub">${esc(fmtIdr(cur))} / ${esc(fmtIdr(d.target_amount || 0))} (${pct}%)</p>
          <div class="mini-progress"><div class="mini-progress-bar" style="width:${pct}%"></div></div>
        </div>
        <span class="pill ${pct >= 100 ? "ok" : "subtle"}">${pct}%</span>
      </div>`;
  }

  function bindMonthEvents(container, rerender) {
    container.querySelectorAll("[data-fin-month]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const act = btn.dataset.finMonth;
        if (act === "all") activeMonth = "";
        else if (act === "prev") activeMonth = shiftMonth(activeMonth, -1);
        else if (act === "next") activeMonth = shiftMonth(activeMonth, 1);
        rerender();
      });
    });
  }

  global.TrilogyKeuanganPro = {
    filterTransactions,
    renderChartSvg,
    renderSavingsItem,
    bindMonthEvents,
    getActiveMonth: () => activeMonth,
  };
})(window);
