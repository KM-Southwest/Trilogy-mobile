/**
 * Catatan Pro Module untuk Trilogy Workspace PWA (Pure Vanilla JS).
 * Fitur:
 *  - Mini Excel Formula Engine (SUM, AVERAGE, MIN, MAX, COUNT, IF, +, -, *, /)
 *  - Spreadsheet interaktif dengan dukungan rowspan/colspan (merges), + Baris, + Kolom
 *  - Kanvas Corat-Coret / Ink (touch & mouse)
 *  - Gerbang Passphrase untuk notebook terkunci (🔒)
 */
(function (global) {
  "use strict";

  const unlockedNotebookUids = new Set();

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function colToIndex(letters) {
    let idx = 0;
    const s = String(letters || "").toUpperCase();
    for (let i = 0; i < s.length; i++) {
      idx = idx * 26 + (s.charCodeAt(i) - 64);
    }
    return idx - 1;
  }

  function indexToCol(idx) {
    let n = idx + 1;
    let out = "";
    while (n > 0) {
      const rem = (n - 1) % 26;
      out = String.fromCharCode(65 + rem) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  }

  function parseRef(ref) {
    const m = /^\$?([A-Z]{1,3})\$?(\d+)$/i.exec(String(ref || "").trim());
    if (!m) return null;
    return { c: colToIndex(m[1]), r: parseInt(m[2], 10) - 1 };
  }

  function toNum(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : 0;
    if (typeof v === "boolean") return v ? 1 : 0;
    const cleaned = String(v == null ? "" : v).replace(/[Rp,\s]/g, "");
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : NaN;
  }

  function evalFormula(rawFormula, getCell, depth = 0) {
    if (depth > 8) return "#CYCLE!";
    const expr = String(rawFormula || "").trim().slice(1).trim();
    if (!expr) return "";

    const getRangeNums = (argStr) => {
      const vals = [];
      for (const part of String(argStr || "").split(",")) {
        const seg = part.trim();
        if (!seg) continue;
        if (seg.includes(":")) {
          const [a, b] = seg.split(":");
          const p1 = parseRef(a), p2 = parseRef(b);
          if (!p1 || !p2) continue;
          const r1 = Math.min(p1.r, p2.r), r2 = Math.max(p1.r, p2.r);
          const c1 = Math.min(p1.c, p2.c), c2 = Math.max(p1.c, p2.c);
          for (let r = r1; r <= r2; r++) {
            for (let c = c1; c <= c2; c++) {
              const raw = getCell(r, c);
              const val = (typeof raw === "string" && raw.startsWith("="))
                ? evalFormula(raw, getCell, depth + 1)
                : raw;
              const n = toNum(val);
              if (Number.isFinite(n)) vals.push(n);
            }
          }
        } else {
          const p = parseRef(seg);
          if (p) {
            const raw = getCell(p.r, p.c);
            const val = (typeof raw === "string" && raw.startsWith("="))
              ? evalFormula(raw, getCell, depth + 1)
              : raw;
            const n = toNum(val);
            if (Number.isFinite(n)) vals.push(n);
          } else {
            const n = toNum(seg);
            if (Number.isFinite(n)) vals.push(n);
          }
        }
      }
      return vals;
    };

    const fnMatch = /^([A-Z]+)\((.*)\)$/i.exec(expr);
    if (fnMatch) {
      const fn = fnMatch[1].toUpperCase();
      const args = fnMatch[2];
      if (fn === "SUM") return getRangeNums(args).reduce((a, b) => a + b, 0);
      if (fn === "AVERAGE" || fn === "AVG") {
        const ns = getRangeNums(args);
        return ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : 0;
      }
      if (fn === "MIN") {
        const ns = getRangeNums(args);
        return ns.length ? Math.min(...ns) : 0;
      }
      if (fn === "MAX") {
        const ns = getRangeNums(args);
        return ns.length ? Math.max(...ns) : 0;
      }
      if (fn === "COUNT") return getRangeNums(args).length;
      if (fn === "ABS") {
        const ns = getRangeNums(args);
        return ns.length ? Math.abs(ns[0]) : 0;
      }
      if (fn === "ROUND") {
        const parts = args.split(",");
        const val = getRangeNums(parts[0] || "")[0] || 0;
        const dec = Math.max(0, Math.min(8, Math.round(toNum(parts[1] || 0) || 0)));
        const f = Math.pow(10, dec);
        return Math.round(val * f) / f;
      }
      if (fn === "CONCAT") {
        return args.split(",").map((part) => {
          const s = part.trim();
          const p = parseRef(s);
          if (p) {
            const raw = getCell(p.r, p.c);
            return raw == null ? "" : String(raw);
          }
          return s.replace(/^"|"$/g, "");
        }).join("");
      }
      if (fn === "COUNTIF") {
        const idx = args.indexOf(",");
        if (idx > 0) {
          const rng = args.slice(0, idx).trim();
          const crit = args.slice(idx + 1).trim().replace(/^"|"$/g, "").toLowerCase();
          if (rng.includes(":")) {
            const [a, b] = rng.split(":");
            const p1 = parseRef(a), p2 = parseRef(b);
            if (p1 && p2) {
              let cnt = 0;
              for (let r = Math.min(p1.r, p2.r); r <= Math.max(p1.r, p2.r); r++) {
                for (let c = Math.min(p1.c, p2.c); c <= Math.max(p1.c, p2.c); c++) {
                  const raw = String(getCell(r, c) ?? "").trim().toLowerCase();
                  if (raw === crit) cnt += 1;
                }
              }
              return cnt;
            }
          }
        }
        return 0;
      }
      if (fn === "IF") {
        const parts = args.split(",");
        if (parts.length >= 3) {
          const condRaw = parts[0].trim();
          const cm = /^(.+?)(>=|<=|!=|<>|=|>|<)(.+)$/.exec(condRaw);
          let ok = false;
          if (cm) {
            const lv = getRangeNums(cm[1])[0] ?? NaN;
            const rv = getRangeNums(cm[3])[0] ?? NaN;
            const op = cm[2];
            if (Number.isFinite(lv) && Number.isFinite(rv)) {
              ok = op === ">" ? lv > rv : op === "<" ? lv < rv : op === ">=" ? lv >= rv : op === "<=" ? lv <= rv : op === "=" ? lv === rv : lv !== rv;
            } else {
              const ls = cm[1].trim().replace(/^"|"$/g, "").toLowerCase();
              const rs = cm[3].trim().replace(/^"|"$/g, "").toLowerCase();
              ok = op === "=" ? ls === rs : ls !== rs;
            }
          }
          const picked = (ok ? parts[1] : parts[2]).trim();
          return picked.replace(/^"|"$/g, "");
        }
      }
    }

    // Simple arithmetic expression with cell references (safe whitelist)
    const replaced = expr.replace(/\$?[A-Z]{1,3}\$?\d+/gi, (tok) => {
      const p = parseRef(tok);
      if (!p) return "0";
      const raw = getCell(p.r, p.c);
      const val = (typeof raw === "string" && raw.startsWith("="))
        ? evalFormula(raw, getCell, depth + 1)
        : raw;
      const n = toNum(val);
      return Number.isFinite(n) ? String(n) : "0";
    });
    if (/^[0-9+\-*/().\s]+$/.test(replaced)) {
      try {
        const res = Function(`"use strict"; return (${replaced});`)();
        if (typeof res === "number" && Number.isFinite(res)) {
          return Math.round(res * 10000) / 10000;
        }
      } catch {}
    }
    return rawFormula;
  }

  function formatCellDisplay(val) {
    if (typeof val === "number" && Number.isFinite(val)) {
      return Number.isInteger(val) ? val.toLocaleString("id-ID") : val.toLocaleString("id-ID", { maximumFractionDigits: 2 });
    }
    return val == null ? "" : String(val);
  }

  function renderSpreadsheetHtml(blockRec, showFormulas = false) {
    let sheetData = {};
    try {
      sheetData = typeof blockRec.data.content_json === "string"
        ? JSON.parse(blockRec.data.content_json || "{}")
        : (blockRec.data.content_json || {});
    } catch { sheetData = {}; }

    const rows = Math.max(1, Number(sheetData.rows || 1));
    const cols = Math.max(1, Number(sheetData.cols || 1));
    const headers = Array.isArray(sheetData.headers) ? sheetData.headers : [];
    const cells = sheetData.cells || {};
    const merges = Array.isArray(sheetData.merges) ? sheetData.merges : [];

    const getCell = (r, c) => cells[`${r},${c}`];
    const skip = new Set();
    const spanMap = new Map();
    for (const m of merges) {
      const r = Number(m.r || 0), c = Number(m.c || 0);
      const rs = Math.max(1, Number(m.rs || 1)), cs = Math.max(1, Number(m.cs || 1));
      spanMap.set(`${r},${c}`, { rs, cs });
      for (let rr = r; rr < r + rs; rr++) {
        for (let cc = c; cc < c + cs; cc++) {
          if (rr !== r || cc !== c) skip.add(`${rr},${cc}`);
        }
      }
    }

    const headCells = [`<th style="width:28px;opacity:.6;">#</th>`];
    for (let c = 0; c < cols; c++) {
      const colLet = indexToCol(c);
      const hName = headers[c] && headers[c] !== colLet ? `${colLet}: ${headers[c]}` : colLet;
      headCells.push(`<th>${esc(hName)}</th>`);
    }

    const bodyRows = [];
    for (let r = 0; r < rows; r++) {
      const tds = [`<th style="opacity:.6;text-align:center;">${r + 1}</th>`];
      for (let c = 0; c < cols; c++) {
        const key = `${r},${c}`;
        if (skip.has(key)) continue;
        const sp = spanMap.get(key);
        const spanAttrs = sp
          ? `${sp.rs > 1 ? ` rowspan="${sp.rs}"` : ""}${sp.cs > 1 ? ` colspan="${sp.cs}"` : ""}`
          : "";
        const raw = cells[key];
        const isFormula = typeof raw === "string" && raw.startsWith("=");
        const disp = isFormula && !showFormulas
          ? formatCellDisplay(evalFormula(raw, getCell))
          : (raw == null ? "" : String(raw));
        tds.push(
          `<td${spanAttrs} contenteditable="true" data-sheet-block="${esc(blockRec.sync_id)}" data-cell-key="${key}" title="${isFormula ? esc(raw) : `${indexToCol(c)}${r + 1}`}">${esc(disp)}</td>`
        );
      }
      bodyRows.push(`<tr>${tds.join("")}</tr>`);
    }

    const title = sheetData.title || "Tabel / Spreadsheet";
    return `
      <div class="sheet-card" data-sheet-wrap="${esc(blockRec.sync_id)}">
        <div class="sheet-head-bar">
          <span class="sheet-title">📊 ${esc(title)}</span>
          <div class="sheet-mini-actions">
            <button type="button" class="mini-btn" data-sheet-add-row="${esc(blockRec.sync_id)}">+ Baris</button>
            <button type="button" class="mini-btn" data-sheet-add-col="${esc(blockRec.sync_id)}">+ Kolom</button>
          </div>
        </div>
        <div class="sheet-scroll">
          <table class="sheet-table">
            <thead><tr>${headCells.join("")}</tr></thead>
            <tbody>${bodyRows.join("")}</tbody>
          </table>
        </div>
      </div>`;
  }

  function createInkCanvasWidget(container, initialStrokes, onSaveStrokes) {
    const strokes = Array.isArray(initialStrokes) ? JSON.parse(JSON.stringify(initialStrokes)) : [];
    let color = "#d9b99b";
    let width = 3;
    let drawing = false;
    let current = null;

    container.innerHTML = `
      <div class="ink-card">
        <div class="sheet-head-bar">
          <span class="sheet-title">✏️ Kanvas Corat-Coret</span>
          <div class="sheet-mini-actions">
            <button type="button" class="ink-swatch active" data-ink-col="#d9b99b" style="background:#d9b99b" title="Gold"></button>
            <button type="button" class="ink-swatch" data-ink-col="#f4eef1" style="background:#f4eef1" title="Putih"></button>
            <button type="button" class="ink-swatch" data-ink-col="#e53935" style="background:#e53935" title="Merah"></button>
            <button type="button" class="ink-swatch" data-ink-col="#facc15" style="background:#facc15" title="Kuning"></button>
            <button type="button" class="mini-btn" data-ink-undo="1">Undo</button>
            <button type="button" class="mini-btn" data-ink-clear="1">Hapus</button>
          </div>
        </div>
        <canvas class="ink-canvas" width="520" height="220"></canvas>
      </div>`;

    const canvas = container.querySelector(".ink-canvas");
    const ctx = canvas.getContext("2d");

    function redraw() {
      ctx.fillStyle = "#0e0b10";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const st of strokes) {
        if (!st || !Array.isArray(st.points) || st.points.length < 2) continue;
        ctx.strokeStyle = st.color || "#d9b99b";
        ctx.lineWidth = Number(st.width || 3);
        ctx.beginPath();
        ctx.moveTo(st.points[0][0], st.points[0][1]);
        for (let i = 1; i < st.points.length; i++) {
          ctx.lineTo(st.points[i][0], st.points[i][1]);
        }
        ctx.stroke();
      }
    }

    function getPt(e) {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      return [
        Math.round((e.clientX - rect.left) * scaleX * 10) / 10,
        Math.round((e.clientY - rect.top) * scaleY * 10) / 10,
      ];
    }

    canvas.addEventListener("pointerdown", (e) => {
      drawing = true;
      canvas.setPointerCapture(e.pointerId);
      current = { color, width, points: [getPt(e)] };
      strokes.push(current);
      redraw();
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!drawing || !current) return;
      current.points.push(getPt(e));
      redraw();
    });
    const endDraw = () => {
      if (!drawing) return;
      drawing = false;
      current = null;
      if (onSaveStrokes) onSaveStrokes(strokes);
    };
    canvas.addEventListener("pointerup", endDraw);
    canvas.addEventListener("pointercancel", endDraw);

    container.querySelectorAll("[data-ink-col]").forEach((btn) => {
      btn.addEventListener("click", () => {
        color = btn.dataset.inkCol;
        container.querySelectorAll("[data-ink-col]").forEach((b) => b.classList.toggle("active", b === btn));
      });
    });
    container.querySelector("[data-ink-undo]").addEventListener("click", () => {
      strokes.pop();
      redraw();
      if (onSaveStrokes) onSaveStrokes(strokes);
    });
    container.querySelector("[data-ink-clear]").addEventListener("click", () => {
      strokes.length = 0;
      redraw();
      if (onSaveStrokes) onSaveStrokes(strokes);
    });

    redraw();
  }

  function isNotebookUnlocked(nbUid, isLocked) {
    if (!isLocked) return true;
    return unlockedNotebookUids.has(String(nbUid || ""));
  }

  function unlockNotebook(nbUid) {
    if (nbUid) unlockedNotebookUids.add(String(nbUid));
  }

  global.TrilogyCatatanPro = {
    evalFormula,
    renderSpreadsheetHtml,
    createInkCanvasWidget,
    isNotebookUnlocked,
    unlockNotebook,
  };
})(window);
