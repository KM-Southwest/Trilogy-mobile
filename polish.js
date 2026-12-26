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

  let orbitRafId = 0;

  function renderTrioOrbitHtml() {
    return `
      <div class="trio-orbit-wrap" aria-label="Trio Orbit 3D Navigasi">
        <canvas class="trio-orbit-canvas" width="440" height="220" style="width:220px;height:110px;display:block;"></canvas>
        <div class="muted tiny" style="text-align:center;">Trio Orbit 3D · Hover &amp; klik</div>
      </div>`;
  }

  function mountTrioOrbit3D(container, onSelect) {
    if (!container) return;
    const canvas = container.querySelector(".trio-orbit-canvas");
    if (!canvas) return;
    if (orbitRafId) cancelAnimationFrame(orbitRafId);

    const ctx = canvas.getContext("2d");
    const dpr = 2;
    const W = canvas.width / dpr;
    const H = canvas.height / dpr;
    const cx = W / 2;
    const cy = H / 2 - 2;
    const rx = 74;
    const ry = 24;

    const nodes = [
      { key: "planer", label: "Planer", icon: "✓", color: "#E53935", phase: 0.0 },
      { key: "keuangan", label: "Keuangan", icon: "Rp", color: "#F97316", phase: 2.094395 },
      { key: "catatan", label: "Catatan", icon: "✎", color: "#FACC15", phase: 4.188790 },
    ];

    let angle = 0;
    let hoveredKey = null;
    let hitBoxes = [];

    function shadeHex(hex, amt) {
      const n = parseInt(hex.slice(1), 16);
      const r = Math.min(255, Math.max(0, ((n >> 16) & 255) + amt));
      const g = Math.min(255, Math.max(0, ((n >> 8) & 255) + amt));
      const b = Math.min(255, Math.max(0, (n & 255) + amt));
      return `rgb(${r},${g},${b})`;
    }

    function drawFrame() {
      if (!canvas.isConnected) { orbitRafId = 0; return; }
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, W, H);

      // Ambient glow halo
      const aura = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx * 1.25);
      aura.addColorStop(0, "rgba(126,30,58,0.42)");
      aura.addColorStop(0.55, "rgba(126,30,58,0.12)");
      aura.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, W, H);

      // Orbital rings
      ctx.strokeStyle = "rgba(217,185,155,0.28)";
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = "rgba(166,43,79,0.34)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * 0.68, ry * 0.68, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Central 3D diamond core
      const cg = ctx.createLinearGradient(cx, cy - 12, cx, cy + 12);
      cg.addColorStop(0, "#d9b99b");
      cg.addColorStop(0.5, "#7e1e3a");
      cg.addColorStop(1, "#0c0a0d");
      ctx.beginPath();
      ctx.moveTo(cx, cy - 11);
      ctx.lineTo(cx + 11, cy);
      ctx.lineTo(cx, cy + 11);
      ctx.lineTo(cx - 11, cy);
      ctx.closePath();
      ctx.fillStyle = cg;
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.45)";
      ctx.lineWidth = 0.9;
      ctx.stroke();

      // Depth-sorted 3D spheres
      const projected = nodes.map((nd) => {
        const a = angle + nd.phase;
        const x = cx + Math.cos(a) * rx;
        const y = cy + Math.sin(a) * ry;
        const depth = (Math.sin(a) + 1) / 2;
        let scale = 0.72 + 0.42 * depth;
        if (nd.key === hoveredKey) scale += 0.16;
        return { ...nd, x, y, depth, r: 13.5 * scale };
      }).sort((a, b) => a.depth - b.depth);

      hitBoxes = [];
      for (const s of projected) {
        // Connector line
        ctx.strokeStyle = s.key === hoveredKey ? "rgba(255,255,255,0.55)" : "rgba(217,185,155,0.22)";
        ctx.lineWidth = s.key === hoveredKey ? 1.5 : 0.9;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(s.x, s.y);
        ctx.stroke();

        // Outer glow
        const gl = ctx.createRadialGradient(s.x, s.y, s.r * 0.4, s.x, s.y, s.r * 1.9);
        gl.addColorStop(0, `${s.color}66`);
        gl.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = gl;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r * 1.9, 0, Math.PI * 2);
        ctx.fill();

        // 3D sphere shading
        const sg = ctx.createRadialGradient(s.x - s.r * 0.32, s.y - s.r * 0.35, s.r * 0.1, s.x, s.y, s.r);
        sg.addColorStop(0, "#ffffff");
        sg.addColorStop(0.22, shadeHex(s.color, 35));
        sg.addColorStop(0.68, s.color);
        sg.addColorStop(1, shadeHex(s.color, -90));
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "rgba(255,255,255,0.48)";
        ctx.lineWidth = s.key === hoveredKey ? 1.6 : 0.85;
        ctx.stroke();

        // Icon glyph
        ctx.fillStyle = s.key === "catatan" ? "#1d1416" : "#ffffff";
        ctx.font = `700 ${Math.round(s.r * 0.78)}px system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(s.icon, s.x, s.y + 0.5);

        hitBoxes.push({ key: s.key, x: s.x, y: s.y, r: s.r });
      }

      ctx.restore();
      angle = (angle + (hoveredKey ? 0.006 : 0.02)) % (Math.PI * 2);
      orbitRafId = requestAnimationFrame(drawFrame);
    }

    canvas.addEventListener("mousemove", (e) => {
      const rect = canvas.getBoundingClientRect();
      const mx = (e.clientX - rect.left) * (W / rect.width);
      const my = (e.clientY - rect.top) * (H / rect.height);
      let hit = null;
      for (let i = hitBoxes.length - 1; i >= 0; i--) {
        const hb = hitBoxes[i];
        const dx = mx - hb.x, dy = my - hb.y;
        if (dx * dx + dy * dy <= (hb.r + 6) * (hb.r + 6)) { hit = hb.key; break; }
      }
      hoveredKey = hit;
      canvas.style.cursor = hit ? "pointer" : "default";
    });
    canvas.addEventListener("mouseleave", () => { hoveredKey = null; canvas.style.cursor = "default"; });
    canvas.addEventListener("click", () => { if (hoveredKey && onSelect) onSelect(hoveredKey); });

    drawFrame();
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
    mountTrioOrbit3D,
    exportTransactionsCsv,
  };
})(window);
