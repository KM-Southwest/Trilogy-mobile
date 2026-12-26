/**
 * Polish Module (v10) untuk Trilogy Workspace PWA (Pure Vanilla JS).
 * Fitur:
 *  - Preset Tema (Black & Maroon, Midnight Navy, Forest Emerald, Warm Gold, Soft Paper)
 *  - Widget Trio Orbit (Planer Merah, Keuangan Oren, Catatan Kuning) di Beranda
 *  - Export CSV Keuangan
 *  - Kontrol warna teks & ukuran font sederhana untuk editor Catatan
 */
(function (global) {
  "use strict";

  const THEME_KEY = "tw_pwa_theme_preset";
  const PRESETS = {
    maroon: {
      name: "Black & Maroon",
      "--bg-root": "#0c0a0d",
      "--bg-surface": "#151117",
      "--bg-card": "#1c1620",
      "--bg-input": "#100d12",
      "--accent": "#7e1e3a",
      "--accent-bright": "#a62b4f",
      "--secondary": "#d9b99b",
      "--text-primary": "#f4eef1",
      "--text-muted": "#9f929b",
      "--border": "rgba(255, 255, 255, 0.08)",
      "--border-accent": "rgba(126, 30, 58, 0.45)",
    },
    navy: {
      name: "Midnight Navy",
      "--bg-root": "#080c14",
      "--bg-surface": "#101726",
      "--bg-card": "#162033",
      "--bg-input": "#0b101b",
      "--accent": "#1e4b8f",
      "--accent-bright": "#2a65bd",
      "--secondary": "#93c5fd",
      "--text-primary": "#eef3fb",
      "--text-muted": "#91a0ba",
      "--border": "rgba(255, 255, 255, 0.09)",
      "--border-accent": "rgba(59, 130, 246, 0.45)",
    },
    emerald: {
      name: "Forest Emerald",
      "--bg-root": "#08100d",
      "--bg-surface": "#101b17",
      "--bg-card": "#15251f",
      "--bg-input": "#0b1411",
      "--accent": "#1f6f54",
      "--accent-bright": "#2b8f6e",
      "--secondary": "#a7f3d0",
      "--text-primary": "#ecf7f2",
      "--text-muted": "#8fa99e",
      "--border": "rgba(255, 255, 255, 0.09)",
      "--border-accent": "rgba(45, 160, 120, 0.45)",
    },
    gold: {
      name: "Obsidian Gold",
      "--bg-root": "#0c0b09",
      "--bg-surface": "#171410",
      "--bg-card": "#211c16",
      "--bg-input": "#110f0c",
      "--accent": "#9a6f28",
      "--accent-bright": "#bd8933",
      "--secondary": "#f2d08b",
      "--text-primary": "#f7f3eb",
      "--text-muted": "#a99e8e",
      "--border": "rgba(255, 255, 255, 0.09)",
      "--border-accent": "rgba(217, 173, 95, 0.45)",
    },
    light: {
      name: "Soft Paper",
      "--bg-root": "#f4f1ee",
      "--bg-surface": "#ffffff",
      "--bg-card": "#faf7f4",
      "--bg-input": "#f0ece7",
      "--accent": "#7e1e3a",
      "--accent-bright": "#9f284b",
      "--secondary": "#6e4e35",
      "--text-primary": "#1d1518",
      "--text-muted": "#6e6167",
      "--border": "rgba(29, 21, 24, 0.12)",
      "--border-accent": "rgba(126, 30, 58, 0.35)",
    },
  };

  function applyTheme(presetKey) {
    const key = PRESETS[presetKey] ? presetKey : "maroon";
    const vars = PRESETS[key];
    const root = document.documentElement;
    for (const [prop, val] of Object.entries(vars)) {
      if (prop.startsWith("--")) root.style.setProperty(prop, val);
    }
    document.documentElement.style.colorScheme = key === "light" ? "light" : "dark";
    localStorage.setItem(THEME_KEY, key);
    return key;
  }

  function getActiveTheme() {
    const saved = localStorage.getItem(THEME_KEY) || "maroon";
    return PRESETS[saved] ? saved : "maroon";
  }

  function renderThemePickerHtml() {
    const active = getActiveTheme();
    return Object.entries(PRESETS).map(([k, v]) => `
      <button type="button" class="chip ${k === active ? "active" : ""}" data-theme-preset="${k}">
        <i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${v["--accent"]};margin-right:6px;"></i>${v.name}
      </button>`).join("");
  }

  function renderTrioOrbitHtml() {
    return `
      <div class="trio-orbit-wrap" aria-label="Trio Orbit Navigasi">
        <svg viewBox="0 0 180 96" width="170" height="90">
          <ellipse cx="90" cy="46" rx="68" ry="22" fill="none" stroke="rgba(217,185,155,0.28)" stroke-width="1.2"/>
          <ellipse cx="90" cy="46" rx="46" ry="15" fill="none" stroke="rgba(166,43,79,0.3)" stroke-width="1" stroke-dasharray="3 3"/>
          <polygon points="90,36 100,46 90,56 80,46" fill="#7e1e3a" stroke="rgba(255,255,255,0.4)" stroke-width="0.9"/>
          <g class="orbit-node" data-nav="planer" style="cursor:pointer">
            <circle cx="152" cy="48" r="14" fill="#e53935" stroke="rgba(255,255,255,0.55)" stroke-width="1"/>
            <text x="152" y="52" text-anchor="middle" fill="#fff" font-size="11" font-weight="700">✓</text>
          </g>
          <g class="orbit-node" data-nav="keuangan" style="cursor:pointer">
            <circle cx="56" cy="65" r="15" fill="#f97316" stroke="rgba(255,255,255,0.55)" stroke-width="1"/>
            <text x="56" y="69" text-anchor="middle" fill="#fff" font-size="10" font-weight="700">Rp</text>
          </g>
          <g class="orbit-node" data-nav="catatan" style="cursor:pointer">
            <circle cx="62" cy="24" r="13" fill="#facc15" stroke="rgba(255,255,255,0.65)" stroke-width="1"/>
            <text x="62" y="28" text-anchor="middle" fill="#1b1417" font-size="10" font-weight="800">✎</text>
          </g>
        </svg>
        <div class="muted tiny" style="text-align:center;">Trio Orbit · Klik bola untuk buka</div>
      </div>`;
  }

  function exportTransactionsCsv(txs) {
    const headers = ["tanggal", "jenis", "nominal_idr", "item", "pihak", "catatan"];
    const escCsv = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
    const rows = txs.map((r) => {
      const d = r.data || {};
      return [
        d.occurred_at || r.updated_at || "",
        d.tx_type || "",
        d.amount_idr ?? d.amount ?? 0,
        d.item_name || "",
        d.counterparty || "",
        d.notes || "",
      ].map(escCsv).join(",");
    });
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `trilogy_keuangan_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  global.TrilogyPolish = {
    PRESETS,
    applyTheme,
    getActiveTheme,
    renderThemePickerHtml,
    renderTrioOrbitHtml,
    exportTransactionsCsv,
  };
})(window);
