/**
 * @file GPO 注入脚本：Console helper API（BTS_GPO）（MAIN world）。
 */

(function () {
  "use strict";

  /** @type {any} */
  const I = window.__BTS_GPO_INTERNAL__;
  if (!I || !I.__coreReady) return;
  if (I.__helpersReady) return;
  I.__helpersReady = true;

  const cfg = I.cfg;
  const ctx = I.ctx;
  const store = I.store;
  const emit = I.emit;

  /**
   * @returns {{ doc: Document, via: string }[]}
   */
  function collectDocsForScan() {
    /** @type {{ doc: Document, via: string }[]} */
    const docs = [];
    /** @type {Set<Document>} */
    const seen = new Set();

    const pushDoc = (doc, via) => {
      if (!doc || seen.has(doc)) return;
      seen.add(doc);
      docs.push({ doc, via });
    };

    pushDoc(document, "self");
    try {
      if (window.parent && window.parent !== window) pushDoc(window.parent.document, "parent");
    } catch {}
    try {
      if (window.top && window.top !== window) pushDoc(window.top.document, "top");
    } catch {}

    for (let i = 0; i < docs.length && docs.length < 30; i++) {
      const { doc, via } = docs[i];
      /** @type {HTMLIFrameElement[]} */
      let frames = [];
      try {
        frames = Array.from(doc.querySelectorAll("iframe,frame")).slice(0, 25);
      } catch {
        frames = [];
      }
      for (const f of frames) {
        try {
          const cd = f.contentDocument;
          if (!cd) continue;
          const label = f.id || f.name || (f.getAttribute("src") || "").slice(0, 80) || "frame";
          pushDoc(cd, `${via} > frame(${label})`);
        } catch {
          // ignore
        }
      }
    }
    return docs;
  }

  /**
   * 暴露可手动调用的 helper（默认不自动触发）。
   *
   * @returns {void}
   */
  function exposeHelpers() {
    /** @type {any} */
    const api = {};

    api.getContext = () => ({ ...ctx });

    api.gotoBlock = (block) => {
      const b = String(block || "");
      if (!b) return false;
      const ok = typeof I.openBlockInSeatFrame === "function" ? I.openBlockInSeatFrame(b) : false;
      if (!ok) emit("warn", "GOTO_BLOCK_FAILED", { block: b, ctx: { ...ctx } });
      return ok;
    };

    api.dumpForms = () => {
      const forms = Array.from(document.forms || []);
      const snap = forms.slice(0, 10).map((f) => {
        const items = [];
        for (const el of Array.from(f.elements || []).slice(0, 200)) {
          const name = el && el.name ? String(el.name) : "";
          const id = el && el.id ? String(el.id) : "";
          if (!name && !id) continue;
          let value = "";
          try {
            value = "value" in el ? String(el.value || "") : "";
          } catch {
            value = "";
          }
          items.push({ name, id, type: el.type || "", value: value.slice(0, 80) });
        }
        return { name: f.name || "", id: f.id || "", action: f.action || "", method: (f.method || "").toUpperCase(), items };
      });
      emit("log", "FORMS_DUMP", { forms: snap });
      return { forms: snap };
    };

    api.scanDatetimeDocs = () => {
      const docs = collectDocsForScan();
      const out = docs.map(({ doc, via }) => {
        let cellPlayDateCount = 0;
        let cellPlaySeqCount = 0;
        try {
          cellPlayDateCount = doc.querySelectorAll("a[name='CellPlayDate'],a#CellPlayDate").length;
        } catch {}
        try {
          cellPlaySeqCount = doc.querySelectorAll("a[name='CellPlaySeq'],a#CellPlaySeq").length;
        } catch {}
        return {
          via,
          url: String(doc.URL || "").slice(0, 260),
          readyState: String(doc.readyState || ""),
          cellPlayDateCount,
          cellPlaySeqCount,
        };
      });
      emit("log", "DATETIME_DOCS_SCAN", { docs: out });
      return { docs: out };
    };

    api.scanDatetimeCandidates = () => {
      const docs = collectDocsForScan();
      /** @type {{ via: string, url: string, dates: { text: string, onclick: string, href: string }[] }[]} */
      const items = [];
      for (const { doc, via } of docs) {
        /** @type {HTMLAnchorElement[]} */
        let links = [];
        try {
          links = Array.from(doc.querySelectorAll("a[name='CellPlayDate'],a#CellPlayDate")).slice(0, 40);
        } catch {
          links = [];
        }
        if (!links.length) continue;
        items.push({
          via,
          url: String(doc.URL || "").slice(0, 260),
          dates: links.map((a) => ({
            text: (a.textContent || "").trim(),
            onclick: (a.getAttribute("onclick") || "").slice(0, 240),
            href: (a.getAttribute("href") || "").slice(0, 240),
          })),
        });
      }
      emit("log", "DATETIME_CANDIDATES_SCAN", { items });
      return { items };
    };

    api.getStore = () => ({
      captchaVerified: store.captchaVerified,
      allBlocks: (store.allBlocks || []).slice(),
      autoStage: store.autoStage || "",
      autoPilot: store.autoPilot,
      autoConfirm: store.autoConfirm,
      blockStatsTop: Array.from(store.blockStatsById.values())
        .sort((a, b) => b.availableCount - a.availableCount)
        .slice(0, 20),
    });

    api.setAutoPilot = (on) => {
      store.autoPilot = Boolean(on);
      emit("warn", "AUTO_PILOT_SET", { autoPilot: store.autoPilot });
    };

    api.setAutoConfirm = (on) => {
      store.autoConfirm = Boolean(on);
      emit("warn", "AUTO_CONFIRM_SET", { autoConfirm: store.autoConfirm });
    };

    try {
      Object.defineProperty(window, "BTS_GPO", { value: api, configurable: true });
      emit("log", "HELPERS_READY", {
        note:
          "Console 可用：BTS_GPO.getContext()/gotoBlock()/dumpForms()/scanDatetimeDocs()/scanDatetimeCandidates()/getStore()/setAutoPilot()/setAutoConfirm()",
      });
    } catch {
      // ignore
    }
  }

  I.exposeHelpers = exposeHelpers;
})();
