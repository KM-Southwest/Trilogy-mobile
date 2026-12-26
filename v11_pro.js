/**
 * v11 Pro Module untuk Trilogy Workspace PWA (Pure Vanilla JS).
 * Fitur:
 *  - Knowledge Graph (Peta Koneksi tautan [[Nama Halaman]]) interaktif (SVG)
 *  - Kanban View untuk Planer (Belum | On Progress | Done) dengan pindah status cepat
 */
(function (global) {
  "use strict";

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function parseJsonSafe(raw, fallback) {
    if (raw && typeof raw === "object") return raw;
    try { return JSON.parse(raw || ""); } catch { return fallback; }
  }

  function buildLinkGraph(store) {
    const pages = window.TrilogySync.listRecords(store, "catatan", "pages");
    const blocks = window.TrilogySync.listRecords(store, "catatan", "page_blocks");
    const byTitle = new Map();
    const nodes = pages.map((p) => {
      const d = p.data || {};
      const title = String(d.title || "(Tanpa judul)").trim();
      const uid = String(d.uid || p.sync_id);
      byTitle.set(title.toLowerCase(), uid);
      return { sid: p.sync_id, uid, title, icon: d.icon || "📄", deg: 0 };
    });

    const nodeByUid = new Map(nodes.map((n) => [n.uid, n]));
    const edges = [];
    const seenEdge = new Set();
    const linkRe = /\[\[([^\]]+)\]\]/g;

    for (const b of blocks) {
      const bd = b.data || {};
      const srcUid = String(bd.page_uid || "");
      if (!nodeByUid.has(srcUid)) continue;
      const cj = parseJsonSafe(bd.content_json, {});
      const text = String(cj.html || "") + " " + String(bd.title || "");
      let m;
      while ((m = linkRe.exec(text)) !== null) {
        const targetTitle = m[1].split("|")[0].trim().toLowerCase();
        const dstUid = byTitle.get(targetTitle);
        if (!dstUid || dstUid === srcUid) continue;
        const ek = `${srcUid}->${dstUid}`;
        if (seenEdge.has(ek)) continue;
        seenEdge.add(ek);
        edges.push({ from: srcUid, to: dstUid });
        nodeByUid.get(srcUid).deg += 1;
        nodeByUid.get(dstUid).deg += 1;
      }
    }
    return { nodes, edges };
  }

  function renderKnowledgeGraphHtml(store) {
    const { nodes, edges } = buildLinkGraph(store);
    if (nodes.length === 0) {
      return `<div class="empty-state">Belum ada halaman catatan untuk dipetakan.</div>`;
    }
    const W = 560, H = 340, cx = W / 2, cy = H / 2;
    const rx = Math.min(210, 75 + nodes.length * 10);
    const ry = Math.min(125, 50 + nodes.length * 6);
    const pos = new Map();
    nodes.forEach((n, i) => {
      const a = (i / Math.max(1, nodes.length)) * Math.PI * 2 - Math.PI / 2;
      pos.set(n.uid, { x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
    });

    const lines = edges.map((e) => {
      const p1 = pos.get(e.from), p2 = pos.get(e.to);
      return `<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="rgba(217,185,155,0.45)" stroke-width="1.5"/>`;
    }).join("");

    const circles = nodes.map((n) => {
      const p = pos.get(n.uid);
      const r = Math.min(22, 11 + n.deg * 2.5);
      const short = n.title.length > 14 ? n.title.slice(0, 12) + "…" : n.title;
      const fill = n.deg > 0 ? "#a62b4f" : "#2b212e";
      return `
        <g class="kg-node" data-kg-open="${esc(n.sid)}" style="cursor:pointer;">
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r}" fill="${fill}" stroke="#d9b99b" stroke-width="1.2"/>
          <text x="${p.x.toFixed(1)}" y="${(p.y + r + 13).toFixed(1)}" text-anchor="middle" fill="#f4eef1" font-size="10">${esc(short)}</text>
        </g>`;
    }).join("");

    return `
      <div class="kg-wrap">
        <p class="muted tiny mb-12">🕸 ${nodes.length} halaman · ${edges.length} tautan <code>[[Nama Halaman]]</code>. Klik node untuk membuka halaman.</p>
        <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;background:#0e0b10;border:1px solid var(--border);border-radius:12px;">
          ${lines}
          ${circles}
        </svg>
      </div>`;
  }

  function renderKanbanHtml(plans) {
    const cols = [
      { key: "Belum", title: "📌 Belum", next: "On Progress", prev: "" },
      { key: "On Progress", title: "⚡ Progress", next: "Done", prev: "Belum" },
      { key: "Done", title: "✅ Done", next: "", prev: "On Progress" },
    ];
    return `<div class="kanban-board">${cols.map((col) => {
      const items = plans.filter((r) => ((r.data || {}).status || "Belum") === col.key);
      return `
        <div class="kanban-col">
          <div class="kanban-col-head"><span>${col.title}</span><span class="pill subtle">${items.length}</span></div>
          <div class="stack-list">
            ${items.map((r) => {
              const d = r.data || {};
              return `
                <div class="kanban-card">
                  <p class="item-title" data-edit-plan="${esc(r.sync_id)}" style="cursor:pointer;">${esc(d.name || "(Tanpa judul)")}</p>
                  <p class="item-sub">${Number(d.progress || 0)}%${d.target_datetime ? " · " + esc(String(d.target_datetime).slice(0, 10)) : ""}</p>
                  <div class="kanban-actions">
                    ${col.prev ? `<button type="button" class="mini-btn" data-kb-move="${esc(r.sync_id)}" data-kb-status="${col.prev}">‹</button>` : ""}
                    ${col.next ? `<button type="button" class="mini-btn" data-kb-move="${esc(r.sync_id)}" data-kb-status="${col.next}">›</button>` : ""}
                  </div>
                </div>`;
            }).join("") || `<p class="muted tiny">Kosong</p>`}
          </div>
        </div>`;
    }).join("")}</div>`;
  }

  global.TrilogyV11 = {
    buildLinkGraph,
    renderKnowledgeGraphHtml,
    renderKanbanHtml,
  };
})(window);
