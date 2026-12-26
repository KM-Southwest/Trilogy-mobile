/**
 * Rebound with Pride — Web Replica matching the PC Desktop 3-column layout.
 * Layout (Desktop):
 *   [ NOTEBOOKS (left) ] | [ NOTES tabs + Multi-page tabs + Editor + Tables + Ink (center) ] | [ PAGES (right) ]
 */
(function (global) {
  "use strict";

  let selectedNbUid = "";
  let selectedNoteUid = "";
  let activePageSid = "";
  let openTabs = []; // array of page sync_id
  let pageSearch = "";
  let splitOpen = false;
  let splitPageSid = "";

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function parseJsonSafe(raw, fallback) {
    if (raw && typeof raw === "object") return raw;
    try { return JSON.parse(raw || ""); } catch { return fallback; }
  }

  function countWordsChars(html) {
    const tmp = document.createElement("div");
    tmp.innerHTML = String(html || "");
    const text = (tmp.textContent || "").trim();
    const words = text ? text.split(/\s+/).length : 0;
    const mins = Math.max(1, Math.round(words / 200));
    return { words, chars: text.length, mins };
  }

  function getBlocks(store, pageRec) {
    const pd = pageRec.data || {};
    const pUid = String(pd.uid || pageRec.sync_id || "");
    return window.TrilogySync.listRecords(store, "catatan", "page_blocks")
      .filter((b) => {
        const bd = b.data || {};
        if (pUid && bd.page_uid) return String(bd.page_uid) === pUid;
        return pd.id != null && bd.page_id != null && Number(bd.page_id) === Number(pd.id);
      })
      .sort((a, b) => Number((a.data || {}).sort_order || 0) - Number((b.data || {}).sort_order || 0));
  }

  function render(container, store, callbacks) {
    const hideLocked = callbacks.shouldHideLocked();
    const notebooks = window.TrilogySync.listRecords(store, "catatan", "notebooks")
      .filter((nb) => !hideLocked || Number((nb.data || {}).is_locked || 0) !== 1)
      .sort((a, b) => Number((a.data || {}).sort_order || 0) - Number((b.data || {}).sort_order || 0));
    const notes = window.TrilogySync.listRecords(store, "catatan", "notes")
      .filter((n) => !hideLocked || Number((n.data || {}).notebook_is_locked || 0) !== 1)
      .sort((a, b) => Number((a.data || {}).sort_order || 0) - Number((b.data || {}).sort_order || 0));
    const allPages = window.TrilogySync.listRecords(store, "catatan", "pages")
      .filter((p) => !hideLocked || Number((p.data || {}).notebook_is_locked || 0) !== 1);

    if (!selectedNbUid && notebooks.length) {
      selectedNbUid = String((notebooks[0].data || {}).uid || notebooks[0].sync_id);
    }
    const nbNotes = selectedNbUid
      ? notes.filter((n) => String((n.data || {}).notebook_uid || "") === selectedNbUid)
      : notes;
    if (selectedNoteUid && !nbNotes.some((n) => String((n.data || {}).uid || n.sync_id) === selectedNoteUid)) {
      selectedNoteUid = "";
    }

    const activeNb = notebooks.find((nb) => String((nb.data || {}).uid || nb.sync_id) === selectedNbUid);
    const activeNote = nbNotes.find((n) => String((n.data || {}).uid || n.sync_id) === selectedNoteUid);

    const q = pageSearch.toLowerCase();
    const visiblePages = allPages
      .filter((p) => {
        const d = p.data || {};
        if (selectedNbUid && d.notebook_uid && String(d.notebook_uid) !== selectedNbUid) return false;
        if (selectedNoteUid && d.note_uid && String(d.note_uid) !== selectedNoteUid) return false;
        if (q && !String(d.title || "").toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")));

    if (activePageSid && !store.catatan.pages[activePageSid]) activePageSid = "";
    openTabs = openTabs.filter((sid) => Boolean(store.catatan.pages[sid]));
    const activePage = activePageSid ? store.catatan.pages[activePageSid] : null;
    const blocks = activePage ? getBlocks(store, activePage) : [];
    const textBlock = blocks.find((b) => (b.data || {}).block_type !== "spreadsheet");
    const sheetBlocks = blocks.filter((b) => (b.data || {}).block_type === "spreadsheet");
    const rawHtml = textBlock ? (parseJsonSafe((textBlock.data || {}).content_json, {}).html || "") : "";
    const stats = countWordsChars(rawHtml);

    const breadcrumb = [
      activeNb ? (activeNb.data || {}).title : "Semua Notebook",
      activeNote ? (activeNote.data || {}).title : "Semua Grup",
      activePage ? (activePage.data || {}).title : "Pilih Halaman",
    ].filter(Boolean).join("  ›  ");

    container.innerHTML = `
      <div class="rwp-hero-head">
        <div>
          <h2 style="margin:0;letter-spacing:0.6px;">REBOUND WITH PRIDE</h2>
          <p class="muted tiny" style="margin:2px 0 0;">${esc(breadcrumb)}</p>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn btn-ghost btn-sm" id="rbGraphBtn">🕸 Graph</button>
          <button type="button" class="btn btn-ghost btn-sm" id="rbSplitBtn">⧉ Split</button>
          <button type="button" class="btn btn-primary btn-sm" id="rbAddPageBtn">+ Halaman</button>
        </div>
      </div>

      <div class="rb-grid">
        <!-- LEFT: NOTEBOOKS -->
        <aside class="rb-panel rb-nb-col">
          <div class="rb-panel-head"><span>NOTEBOOKS</span><span class="pill subtle">${notebooks.length}</span></div>
          <div class="stack-list">
            ${notebooks.map((nb) => {
              const d = nb.data || {};
              const uid = String(d.uid || nb.sync_id);
              const isSel = uid === selectedNbUid;
              const isLock = Number(d.is_locked || 0) === 1;
              return `
                <button type="button" class="rb-list-btn ${isSel ? "active" : ""}" data-rb-nb="${esc(uid)}">
                  <span>${esc(d.icon || "📓")}</span>
                  <span class="rb-trunc">${esc(d.title || "Notebook")}</span>
                  ${isLock ? '<span class="lock-tag">🔒</span>' : ""}
                </button>`;
            }).join("") || `<p class="muted tiny">Belum ada notebook.</p>`}
          </div>
        </aside>

        <!-- CENTER: NOTES TABS + MULTI-PAGE TABS + EDITOR -->
        <div class="rb-center">
          <div class="rb-notes-bar">
            <span class="rb-notes-lbl">NOTES:</span>
            <button type="button" class="chip ${selectedNoteUid === "" ? "active" : ""}" data-rb-note="">Semua</button>
            ${nbNotes.map((n) => {
              const d = n.data || {};
              const uid = String(d.uid || n.sync_id);
              return `<button type="button" class="chip ${uid === selectedNoteUid ? "active" : ""}" data-rb-note="${esc(uid)}">${esc(d.icon || "📝")} ${esc(d.title || "Note")}</button>`;
            }).join("")}
          </div>

          ${openTabs.length ? `
          <div class="rb-page-tabs">
            ${openTabs.map((sid) => {
              const pr = store.catatan.pages[sid];
              const pd = (pr && pr.data) || {};
              return `
                <div class="rb-page-tab ${sid === activePageSid ? "active" : ""}">
                  <button type="button" class="rb-page-tab-btn" data-rb-open="${esc(sid)}">${esc(pd.icon || "📄")} ${esc(String(pd.title || "Halaman").slice(0, 18))}</button>
                  <button type="button" class="rb-tab-close" data-rb-close="${esc(sid)}" aria-label="Tutup tab">&times;</button>
                </div>`;
            }).join("")}
          </div>` : ""}

          <div class="rb-editor-card">
            ${activePage ? `
              <div class="inline-editor-head">
                <input type="text" id="rbTitleInput" class="inline-title-input" value="${esc((activePage.data || {}).title || "")}" />
                <button type="button" class="btn btn-primary btn-sm" id="rbSaveBtn">Simpan</button>
              </div>
              <div class="rte-toolbar" role="toolbar">
                <button type="button" data-rb-rte="bold"><strong>B</strong></button>
                <button type="button" data-rb-rte="italic"><em>I</em></button>
                <button type="button" data-rb-rte="underline"><u>U</u></button>
                <button type="button" data-rb-rte="strikeThrough"><s>S</s></button>
                <button type="button" data-rb-rte="formatBlock:H3">H</button>
                <button type="button" data-rb-rte="insertUnorderedList">•</button>
                <button type="button" data-rb-rte="insertOrderedList">1.</button>
                <button type="button" data-rb-rte="hiliteColor:#7e1e3a">🖍</button>
              </div>
              <div id="rbRichEdit" class="rte-surface" contenteditable="true" spellcheck="true">${callbacks.sanitizeHtml(rawHtml)}</div>
              <div id="rbTablesBox" class="stack-list mt-12"></div>
              <div id="rbInkBox" class="mt-12"></div>
              ${splitOpen ? `
                <div class="split-view-pane">
                  <div class="section-head">
                    <h3>⧉ Split View</h3>
                    <select id="rbSplitSel" style="max-width:220px;min-height:32px;">
                      ${allPages.map((p) => `<option value="${esc(p.sync_id)}" ${p.sync_id === splitPageSid ? "selected" : ""}>${esc((p.data || {}).title || "Halaman")}</option>`).join("")}
                    </select>
                  </div>
                  <div id="rbSplitBody" class="note-preview"></div>
                </div>` : ""}
              <div class="rb-statusbar">
                <span>${stats.words} kata · ${stats.chars} kar · ~${stats.mins} mnt baca</span>
                <span>Blok: ${blocks.length}</span>
              </div>
            ` : `<div class="empty-state" style="padding:42px 18px;">Pilih halaman di kolom <strong>PAGES</strong> sebelah kanan untuk mulai membaca atau mengedit.</div>`}
          </div>
        </div>

        <!-- RIGHT: PAGES -->
        <aside class="rb-panel rb-pages-col">
          <div class="rb-panel-head"><span>PAGES</span><span class="pill subtle">${visiblePages.length}</span></div>
          <input type="text" id="rbPageSearch" value="${esc(pageSearch)}" placeholder="Filter halaman..." style="min-height:34px;font-size:12px;margin-bottom:8px;" />
          <div class="stack-list">
            ${visiblePages.map((p) => {
              const d = p.data || {};
              const sel = p.sync_id === activePageSid;
              return `
                <button type="button" class="rb-list-btn ${sel ? "active" : ""}" data-rb-open="${esc(p.sync_id)}">
                  <span>${esc(d.icon || "📄")}</span>
                  <span class="rb-trunc">${esc(d.title || "Halaman")}</span>
                  ${p.is_dirty ? '<span class="pill dirty" style="padding:1px 6px;font-size:9px;">•</span>' : ""}
                </button>`;
            }).join("") || `<p class="muted tiny">Tidak ada halaman.</p>`}
          </div>
        </aside>
      </div>`;

    // Bindings
    container.querySelectorAll("[data-rb-nb]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedNbUid = btn.dataset.rbNb;
        selectedNoteUid = "";
        render(container, store, callbacks);
      });
    });
    container.querySelectorAll("[data-rb-note]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedNoteUid = btn.dataset.rbNote;
        render(container, store, callbacks);
      });
    });
    container.querySelectorAll("[data-rb-open]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sid = btn.dataset.rbOpen;
        const pageRec = store.catatan.pages[sid];
        if (!pageRec || !callbacks.ensureLockedAccess(pageRec)) return;
        activePageSid = sid;
        if (!openTabs.includes(sid)) openTabs.push(sid);
        if (!callbacks.isDesktop()) callbacks.openMobileModal(sid);
        render(container, store, callbacks);
      });
    });
    container.querySelectorAll("[data-rb-close]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const sid = btn.dataset.rbClose;
        openTabs = openTabs.filter((x) => x !== sid);
        if (activePageSid === sid) activePageSid = openTabs[openTabs.length - 1] || "";
        render(container, store, callbacks);
      });
    });
    const addBtn = container.querySelector("#rbAddPageBtn");
    if (addBtn) addBtn.addEventListener("click", () => callbacks.openMobileModal("", selectedNbUid, selectedNoteUid));
    const gBtn = container.querySelector("#rbGraphBtn");
    if (gBtn) gBtn.addEventListener("click", () => callbacks.onOpenGraph((sid) => {
      activePageSid = sid;
      if (!openTabs.includes(sid)) openTabs.push(sid);
      render(container, store, callbacks);
    }));
    const spBtn = container.querySelector("#rbSplitBtn");
    if (spBtn) spBtn.addEventListener("click", () => { splitOpen = !splitOpen; render(container, store, callbacks); });

    const sInput = container.querySelector("#rbPageSearch");
    if (sInput) {
      sInput.addEventListener("input", (e) => {
        pageSearch = e.target.value;
        const pos = e.target.selectionStart;
        render(container, store, callbacks);
        const re = container.querySelector("#rbPageSearch");
        if (re) { re.focus(); re.setSelectionRange(pos, pos); }
      });
    }

    if (activePage) {
      container.querySelectorAll("[data-rb-rte]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const ed = container.querySelector("#rbRichEdit");
          ed.focus();
          const [cmd, arg] = btn.dataset.rbRte.split(":");
          document.execCommand(cmd, false, arg || null);
        });
      });
      const saveBtn = container.querySelector("#rbSaveBtn");
      if (saveBtn) {
        saveBtn.addEventListener("click", () => {
          callbacks.onSavePage(
            activePageSid,
            textBlock ? textBlock.sync_id : "",
            container.querySelector("#rbTitleInput").value,
            container.querySelector("#rbRichEdit").innerHTML
          );
        });
      }
      const tbBox = container.querySelector("#rbTablesBox");
      if (tbBox) {
        tbBox.innerHTML = sheetBlocks.map((sb) => window.TrilogyCatatanPro.renderSpreadsheetHtml(sb)).join("");
        callbacks.bindSheetEdits(tbBox, () => render(container, store, callbacks));
      }
      const inkBox = container.querySelector("#rbInkBox");
      if (inkBox) {
        callbacks.mountInk(inkBox, textBlock, String((activePage.data || {}).uid || activePageSid));
      }
      if (splitOpen) {
        const sel = container.querySelector("#rbSplitSel");
        const body = container.querySelector("#rbSplitBody");
        const drawSplit = () => {
          splitPageSid = sel.value;
          const spRec = store.catatan.pages[splitPageSid];
          if (!spRec) { body.innerHTML = ""; return; }
          const sb = getBlocks(store, spRec).find((b) => (b.data || {}).block_type !== "spreadsheet");
          const cj = sb ? parseJsonSafe((sb.data || {}).content_json, {}) : {};
          body.innerHTML = cj.html ? callbacks.sanitizeHtml(cj.html) : `<p class="muted tiny">(Kosong)</p>`;
        };
        if (sel) { sel.addEventListener("change", drawSplit); drawSplit(); }
      }
    }
  }

  global.TrilogyReboundWeb = {
    render,
    openPage: (sid) => { activePageSid = sid; if (sid && !openTabs.includes(sid)) openTabs.push(sid); },
  };
})(window);
