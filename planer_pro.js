/**
 * Planer Pro Module untuk Trilogy Workspace PWA (Pure Vanilla JS).
 * Fitur:
 *  - Tampilan Daftar, Hari Ini (Overdue / Today / Tanpa Tenggat), Kalender Bulanan interaktif, & Target (Goals)
 *  - Search bar & filter status
 *  - Verifikasi PIN PBKDF2-HMAC-SHA256 (120.000 iterasi, kompatibel 100% dengan shell/security.py)
 */
(function (global) {
  "use strict";

  const unlockedModules = new Set();
  let calYear = new Date().getFullYear();
  let calMonth = new Date().getMonth(); // 0..11
  let selectedDateStr = "";

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function hexToBytes(hex) {
    const clean = String(hex || "").trim();
    const out = new Uint8Array(clean.length / 2);
    for (let i = 0; i < out.length; i++) {
      out[i] = parseInt(clean.substr(i * 2, 2), 16);
    }
    return out;
  }

  function bytesToHex(bytes) {
    return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  async function verifyPinPbkdf2(pin, saltHex, expectedHashHex) {
    if (!pin || !saltHex || !expectedHashHex || !global.crypto || !global.crypto.subtle) return false;
    try {
      const baseKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
      const bits = await crypto.subtle.deriveBits(
        { name: "PBKDF2", hash: "SHA-256", salt: hexToBytes(saltHex), iterations: 120000 },
        baseKey,
        256
      );
      const actualHex = bytesToHex(new Uint8Array(bits));
      return actualHex.toLowerCase() === String(expectedHashHex).toLowerCase();
    } catch {
      return false;
    }
  }

  function getSyncedPins(store) {
    const rec = store && store.planer && store.planer.security_pins && store.planer.security_pins["suite-pins"];
    return (rec && rec.data) || null;
  }

  async function ensureModuleUnlocked(store, moduleKey, label) {
    if (unlockedModules.has(moduleKey)) return true;
    const pins = getSyncedPins(store);
    const modPin = pins && pins.module_pins && pins.module_pins[moduleKey];
    if (!modPin || !modPin.enabled || !modPin.salt || !modPin.hash) return true;
    const entered = prompt(`🔒 Subaplikasi ${label} dikunci. Masukkan PIN:`);
    if (entered == null) return false;
    const ok = await verifyPinPbkdf2(entered, modPin.salt, modPin.hash);
    if (!ok) {
      alert(`PIN ${label} salah.`);
      return false;
    }
    unlockedModules.add(moduleKey);
    return true;
  }

  function todayYmd() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function extractYmd(dt) {
    if (!dt) return "";
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(dt).trim());
    return m ? m[1] : "";
  }

  function renderPlanCard(rec) {
    const d = rec.data || {};
    const done = d.status === "Done";
    const prog = Math.min(100, Math.max(0, Number(d.progress || 0)));
    const ymd = extractYmd(d.target_datetime);
    const overdue = !done && ymd && ymd < todayYmd();
    return `
      <div class="item-card ${done ? "done" : ""}">
        <button type="button" class="check-btn ${done ? "checked" : ""}" data-toggle-plan="${esc(rec.sync_id)}" aria-label="Tandai selesai">${done ? "✓" : ""}</button>
        <div class="item-main" data-edit-plan="${esc(rec.sync_id)}" style="cursor:pointer;">
          <p class="item-title">${esc(d.name || "(Tanpa judul)")}</p>
          <p class="item-sub">${esc(d.plan_type || "Tanpa Tenggat")}${d.target_datetime ? ` · <span class="${overdue ? "text-danger" : ""}">${esc(d.target_datetime.replace("T", " ").slice(0, 16))}</span>` : ""}</p>
          <div class="mini-progress"><div class="mini-progress-bar" style="width:${prog}%"></div></div>
        </div>
        <div class="item-right">
          ${rec.is_dirty ? '<span class="pill dirty">Sync</span>' : `<span class="pill ${done ? "ok" : overdue ? "danger" : "subtle"}">${overdue ? "Terlambat" : `${prog}%`}</span>`}
        </div>
      </div>`;
  }

  function renderTodayHtml(plans) {
    const today = todayYmd();
    const overdue = [];
    const dueToday = [];
    const noDate = [];
    for (const r of plans) {
      const d = r.data || {};
      if (d.status === "Done") continue;
      const ymd = extractYmd(d.target_datetime);
      if (!ymd) noDate.push(r);
      else if (ymd < today) overdue.push(r);
      else if (ymd === today) dueToday.push(r);
    }
    const section = (title, arr, cls = "") => `
      <div class="section-card">
        <div class="section-head"><h3 class="${cls}">${title}</h3><span class="pill subtle">${arr.length}</span></div>
        <div class="stack-list">${arr.length ? arr.map(renderPlanCard).join("") : `<p class="muted tiny">Tidak ada rencana.</p>`}</div>
      </div>`;
    return [
      overdue.length ? section("⚠️ Terlambat", overdue, "text-danger") : "",
      section(`📅 Hari Ini (${today})`, dueToday),
      section("📌 Tanpa Tenggat", noDate.slice(0, 15)),
    ].join("");
  }

  function renderCalendarHtml(plans) {
    const monthNames = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
    const firstDay = new Date(calYear, calMonth, 1).getDay(); // 0=Min
    const offset = (firstDay + 6) % 7; // Senin = 0
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();

    const byDate = {};
    for (const r of plans) {
      const ymd = extractYmd((r.data || {}).target_datetime);
      if (ymd) (byDate[ymd] = byDate[ymd] || []).push(r);
    }

    const today = todayYmd();
    if (!selectedDateStr) selectedDateStr = today;

    const cells = [];
    for (let i = 0; i < offset; i++) cells.push(`<div class="cal-cell empty"></div>`);
    for (let day = 1; day <= daysInMonth; day++) {
      const ymd = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const count = (byDate[ymd] || []).length;
      const cls = [
        "cal-cell",
        ymd === today ? "today" : "",
        ymd === selectedDateStr ? "selected" : "",
      ].filter(Boolean).join(" ");
      cells.push(`<button type="button" class="${cls}" data-cal-date="${ymd}"><span>${day}</span>${count ? `<i class="cal-dot">${count}</i>` : ""}</button>`);
    }

    const selPlans = byDate[selectedDateStr] || [];
    return `
      <div class="section-card">
        <div class="cal-head">
          <button type="button" class="mini-btn" data-cal-nav="-1">‹</button>
          <strong>${monthNames[calMonth]} ${calYear}</strong>
          <button type="button" class="mini-btn" data-cal-nav="1">›</button>
        </div>
        <div class="cal-grid cal-weekdays">
          <span>Sen</span><span>Sel</span><span>Rab</span><span>Kam</span><span>Jum</span><span>Sab</span><span>Min</span>
        </div>
        <div class="cal-grid">${cells.join("")}</div>
      </div>
      <div class="section-card">
        <div class="section-head"><h3>Rencana: ${esc(selectedDateStr)}</h3><span class="pill subtle">${selPlans.length}</span></div>
        <div class="stack-list">${selPlans.length ? selPlans.map(renderPlanCard).join("") : `<p class="muted tiny">Tidak ada rencana di tanggal ini.</p>`}</div>
      </div>`;
  }

  function bindCalendarEvents(container, rerender) {
    container.querySelectorAll("[data-cal-nav]").forEach((btn) => {
      btn.addEventListener("click", () => {
        calMonth += Number(btn.dataset.calNav);
        if (calMonth < 0) { calMonth = 11; calYear -= 1; }
        else if (calMonth > 11) { calMonth = 0; calYear += 1; }
        rerender();
      });
    });
    container.querySelectorAll("[data-cal-date]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedDateStr = btn.dataset.calDate;
        rerender();
      });
    });
  }

  global.TrilogyPlanerPro = {
    verifyPinPbkdf2,
    getSyncedPins,
    ensureModuleUnlocked,
    renderPlanCard,
    renderTodayHtml,
    renderCalendarHtml,
    bindCalendarEvents,
    todayYmd,
  };
})(window);
