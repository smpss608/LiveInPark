/**
 * @file GPO 注入脚本：日期页自动化（BookDatetime.asp）（MAIN world）。
 */

(function () {
  "use strict";

  /** @type {any} */
  const I = window.__BTS_GPO_INTERNAL__;
  if (!I || !I.__coreReady) return;
  if (I.__datetimeReady) return;
  I.__datetimeReady = true;

  const once = I.once;
  const ctx = I.ctx;
  const store = I.store;
  const emit = I.emit;

  /**
   * @param {any} el
   * @param {Document} doc
   * @returns {boolean}
   */
  function triggerClick(el, doc) {
    if (!el) return false;
    try {
      if (typeof el.click === "function") {
        el.click();
        return true;
      }
    } catch {}
    try {
      if (typeof el.dispatchEvent === "function") {
        const w = doc && doc.defaultView ? doc.defaultView : window;
        // @ts-ignore
        el.dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true, view: w }));
        return true;
      }
    } catch {}
    return false;
  }

  /**
   * @param {Document} baseDoc
   * @param {any} baseWin
   * @returns {{ doc: Document, via: string }[]}
   */
  function collectSameOriginDocs(baseDoc, baseWin) {
    /** @type {{ doc: Document, via: string }[]} */
    const out = [];
    /** @type {Set<Document>} */
    const seen = new Set();
    const push = (doc, via) => {
      if (!doc || seen.has(doc)) return;
      seen.add(doc);
      out.push({ doc, via });
    };

    push(baseDoc, "self");
    try {
      if (baseWin.parent && baseWin.parent !== baseWin) push(baseWin.parent.document, "parent");
    } catch {}
    try {
      if (baseWin.top && baseWin.top !== baseWin) push(baseWin.top.document, "top");
    } catch {}

    for (let i = 0; i < out.length && out.length < 25; i++) {
      const { doc, via } = out[i];
      /** @type {HTMLIFrameElement[]} */
      let frames = [];
      try {
        // 老站点可能混用 frame/iframe（frameset）
        frames = Array.from(doc.querySelectorAll("iframe,frame")).slice(0, 25);
      } catch {
        frames = [];
      }
      for (const f of frames) {
        try {
          const cd = f.contentDocument;
          if (!cd) continue;
          const label = f.id || f.name || (f.getAttribute("src") || "").slice(0, 80) || "frame";
          push(cd, `${via} > frame(${label})`);
        } catch {
          // cross-origin or blocked
        }
      }
    }
    return out;
  }

  /**
   * @param {Document} doc
   * @returns {HTMLElement[]}
   */
  function findDateLinksIn(doc) {
    // 最稳的已知结构：直接抓 CellPlayDate 锚点
    try {
      const direct = Array.from(doc.querySelectorAll("a[name='CellPlayDate'],a#CellPlayDate"));
      if (direct.length) return /** @type {any} */ (direct);
    } catch {}

    const reFn = /fnselectplaydate\s*\(|selectplaydate\s*\(/i;
    const reDate8 = /(20\d{6})/;
    const reDateSep = /(20\d{2}[./-]\d{2}[./-]\d{2})/;
    /** @type {Element[]} */
    const pool = (() => {
      try {
        return Array.from(doc.querySelectorAll("a,area,span,td,div,button,input,li,img"));
      } catch {
        return [];
      }
    })();
    const linksFn = pool.filter((el) => {
      const on = (el.getAttribute && (el.getAttribute("onclick") || "")) || "";
      const href = (el.getAttribute && (el.getAttribute("href") || "")) || "";
      return reFn.test(`${on} ${href}`);
    });
    const linksIdHint = linksFn.length
      ? []
      : pool.filter((el) => {
          const id = ((el.getAttribute && el.getAttribute("id")) || "").toLowerCase();
          const name = ((el.getAttribute && el.getAttribute("name")) || "").toLowerCase();
          const cls = ((el.getAttribute && el.getAttribute("class")) || "").toLowerCase();
          if (!(id.includes("cellplaydate") || name.includes("cellplaydate") || cls.includes("cellplaydate"))) return false;
          return true;
        });
    const linksDateToken = linksFn.length || linksIdHint.length
      ? []
      : pool.filter((el) => {
          const on = (el.getAttribute && (el.getAttribute("onclick") || "")) || "";
          const href = (el.getAttribute && (el.getAttribute("href") || "")) || "";
          return reDate8.test(`${on} ${href}`) || reDateSep.test(`${on} ${href}`);
        });

    const links = linksFn.length ? linksFn : linksIdHint.length ? linksIdHint : linksDateToken;
    /** @type {HTMLElement[]} */
    const uniq = Array.from(new Set(links))
      // @ts-ignore
      .filter((x) => x && typeof x.getAttribute === "function");
    return uniq;
  }

  /**
   * @param {Document} doc
   * @returns {HTMLElement[]}
   */
  function findSeqLinksIn(doc) {
    // 若页面已渲染 CellPlaySeq，直接使用
    try {
      const direct = Array.from(doc.querySelectorAll("a[name='CellPlaySeq'],a#CellPlaySeq"));
      if (direct.length) return /** @type {any} */ (direct);
    } catch {}

    const re = /fnselectplayseq\s*\(|selectplayseq\s*\(/i;
    /** @type {Element[]} */
    const pool = (() => {
      try {
        return Array.from(doc.querySelectorAll("a,area,span,td,div,button,input,li,img"));
      } catch {
        return [];
      }
    })();
    const linksFn = pool.filter((el) => {
      const on = (el.getAttribute && (el.getAttribute("onclick") || "")) || "";
      const href = (el.getAttribute && (el.getAttribute("href") || "")) || "";
      return re.test(`${on} ${href}`);
    });
    const linksIdHint = linksFn.length
      ? []
      : pool.filter((el) => {
          const id = ((el.getAttribute && el.getAttribute("id")) || "").toLowerCase();
          const name = ((el.getAttribute && el.getAttribute("name")) || "").toLowerCase();
          const cls = ((el.getAttribute && el.getAttribute("class")) || "").toLowerCase();
          if (!(id.includes("cellplayseq") || name.includes("cellplayseq") || cls.includes("cellplayseq"))) return false;
          return true;
        });
    const links = linksFn.length ? linksFn : linksIdHint;
    /** @type {HTMLElement[]} */
    const uniq = Array.from(new Set(links))
      // @ts-ignore
      .filter((x) => x && typeof x.getAttribute === "function");
    return uniq;
  }

  /**
   * @param {{ docs: any[], candidates: any[] }} r
   * @returns {string}
   */
  function formatDatetimeReportText(r) {
    const lines = [];
    lines.push(`[BTS-GPO-REPORT] build=${String(I.BTS_GPO_BUILD || "")}`);
    lines.push(`[BTS-GPO-REPORT] DATETIME href=${String(r.href || "")}`);
    lines.push(`[BTS-GPO-REPORT] DATETIME selfDocUrl=${String(r.selfDocUrl || "")}`);
    lines.push(`[BTS-GPO-REPORT] DATETIME isTop=${String(r.isTop)} frameElement=${r.frameElement ? JSON.stringify(r.frameElement) : "null"}`);
    lines.push(`[BTS-GPO-REPORT] DATETIME docs=${r.docs.length}`);
    for (const d of r.docs.slice(0, 20)) {
      lines.push(
        `[BTS-GPO-REPORT] DOC via=${d.via} dateLinks=${d.dateLinks} seqLinks=${d.seqLinks} cellDate=${d.cellPlayDateCount} cellSeq=${d.cellPlaySeqCount} url=${d.url}`,
      );
    }
    lines.push(`[BTS-GPO-REPORT] DATETIME candidatesDocs=${r.candidates.length}`);
    for (const it of r.candidates.slice(0, 10)) {
      lines.push(`[BTS-GPO-REPORT] CAND via=${it.via} url=${it.url}`);
      for (const a of (it.dates || []).slice(0, 10)) {
        lines.push(
          `[BTS-GPO-REPORT]   DATE text=${a.text} getAttribute=${a.getAttributeType} click=${a.clickType} dispatch=${a.dispatchType} onclick=${a.onclick} href=${a.href}`,
        );
      }
    }
    return lines.join("\n");
  }

  /**
   * @param {Document} baseDoc
   * @param {any} baseWin
   * @returns {any}
   */
  function buildDatetimeReport(baseDoc, baseWin) {
    const docs = collectSameOriginDocs(baseDoc, baseWin);
    const docsSummary = docs.map(({ doc, via }) => {
      let dateLinks = 0;
      let seqLinks = 0;
      let cellPlayDateCount = 0;
      let cellPlaySeqCount = 0;
      try {
        dateLinks = findDateLinksIn(doc).length;
      } catch {}
      try {
        seqLinks = findSeqLinksIn(doc).length;
      } catch {}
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
        dateLinks,
        seqLinks,
        cellPlayDateCount,
        cellPlaySeqCount,
      };
    });

    const candidates = [];
    for (const { doc, via } of docs) {
      let links = [];
      try {
        links = Array.from(doc.querySelectorAll("a[name='CellPlayDate'],a#CellPlayDate")).slice(0, 20);
      } catch {}
      if (!links.length) continue;
      candidates.push({
        via,
        url: String(doc.URL || "").slice(0, 260),
        dates: links.map((a) => ({
          text: (a.textContent || "").trim(),
          getAttributeType: typeof a.getAttribute,
          clickType: typeof a.click,
          dispatchType: typeof a.dispatchEvent,
          onclick: (a.getAttribute("onclick") || "").slice(0, 240),
          href: (a.getAttribute("href") || "").slice(0, 240),
        })),
      });
    }

    return {
      at: Date.now(),
      href: String(location.href || ""),
      selfDocUrl: String(baseDoc.URL || ""),
      isTop: (() => {
        try {
          return baseWin.top === baseWin;
        } catch {
          return false;
        }
      })(),
      frameElement: (() => {
        try {
          const fe = baseWin.frameElement;
          if (!fe) return null;
          return { tag: fe.tagName || "", id: fe.id || "", name: fe.name || "" };
        } catch {
          return null;
        }
      })(),
      docs: docsSummary,
      candidates,
    };
  }

  /**
   * 在日期页完成“已选择日期+场次”后，尝试触发 parent 的“下一步”。
   *
   * @param {Document=} dateDoc
   * @param {any=} dateWin
   * @returns {void}
   */
  function tryTriggerParentNextFromDatetime(dateDoc, dateWin) {
    const doc = dateDoc || document;
    const win = dateWin || window;
    let ok = false;
    try {
      // @ts-ignore
      ok = typeof win.fnSelect === "function" ? Boolean(win.fnSelect()) : false;
    } catch {
      ok = false;
    }

    emit("warn", "AUTO_DATETIME_VALIDATE", {
      ok,
      playDate: (() => {
        try {
          const el = doc.getElementById("PlayDate");
          return el && "value" in el ? String(el.value || "") : "";
        } catch {
          return "";
        }
      })(),
      playSeq: (() => {
        try {
          const el = doc.getElementById("PlaySeq");
          return el && "value" in el ? String(el.value || "") : "";
        } catch {
          return "";
        }
      })(),
      note: "自动模式：在日期页调用 fnSelect() 校验是否可进入下一步。",
    });

    if (!ok) {
      emit("warn", "AUTO_DATETIME_NOT_READY_FOR_NEXT", {
        note: "日期/场次未满足进入下一步条件，停止自动下一步（你仍可手动选择后继续）。",
      });
      return;
    }

    const tryClickIn = (w, via) => {
      try {
        const d = w.document;
        const cands = Array.from(d.querySelectorAll("a,button,input[type='button'],input[type='submit'],img"))
          .filter((el) => {
            const on = (el.getAttribute && (el.getAttribute("onclick") || "")) || "";
            const alt = (el.getAttribute && (el.getAttribute("alt") || "")) || "";
            const title = (el.getAttribute && (el.getAttribute("title") || "")) || "";
            const text = (el.textContent || "").trim();
            const val = el instanceof HTMLInputElement ? String(el.value || "") : "";
            return /fnselect\(|fnnext|next|다음|확인|下一步|继续/i.test(on + " " + alt + " " + title + " " + text + " " + val);
          })
          .slice(0, 20);
        if (!cands.length) return false;
        const btn = /** @type {any} */ (cands[0]);
        emit("warn", "AUTO_DATETIME_CLICK_PARENT_NEXT", {
          via,
          tag: btn.tagName,
          id: btn.id || "",
          alt: btn.getAttribute ? btn.getAttribute("alt") || "" : "",
          title: btn.getAttribute ? btn.getAttribute("title") || "" : "",
          onclick: btn.getAttribute ? (btn.getAttribute("onclick") || "").slice(0, 160) : "",
          text: (btn.textContent || "").trim().slice(0, 80),
          value: btn instanceof HTMLInputElement ? String(btn.value || "").slice(0, 80) : "",
          note: "自动模式：尝试在 parent/top 点击“下一步”候选控件（启发式匹配）。",
        });
        btn.click();
        return true;
      } catch {
        return false;
      }
    };

    const okParent = win.parent && win.parent !== win ? tryClickIn(win.parent, "parent") : false;
    const okTop = !okParent && win.top && win.top !== win ? tryClickIn(win.top, "top") : false;
    const okSelf = !okParent && !okTop ? tryClickIn(win, "self") : false;

    if (okParent || okTop || okSelf) {
      store.autoStage = "DATETIME_TRIGGERED_NEXT";
      return;
    }

    try {
      const p = win.parent;
      const fns = ["fnNext", "fnNextStep", "fnNextPage", "fnSetNext", "fnGoNext"];
      for (const name of fns) {
        if (p && typeof p[name] === "function") {
          emit("warn", "AUTO_DATETIME_CALL_PARENT_FN", { name, note: "自动模式：尝试直接调用 parent 的 next 函数（兜底）。" });
          p[name]();
          store.autoStage = "DATETIME_TRIGGERED_NEXT";
          return;
        }
      }
    } catch {
      // ignore
    }

    emit("warn", "AUTO_DATETIME_NEXT_NOT_FOUND", {
      note: "已完成日期+场次选择，但未找到可点击的 parent“下一步”控件/函数。此时页面通常已把下一步按钮点亮，你可手动点一次继续。",
    });
  }

  /**
   * @param {{ preferredDoc?: Document }=} opt
   * @returns {void}
   */
  function tryAutoPickDateAndNext(opt) {
    if (!store.autoPilot) return;
    if (once.has("auto:datetime")) return;
    once.add("auto:datetime");
    store.autoStage = "DATETIME_TRY";

    /** @type {Document} */
    const baseDoc = (opt && opt.preferredDoc) || document;
    /** @type {any} */
    const baseWin = baseDoc && baseDoc.defaultView ? baseDoc.defaultView : window;

    // 自动输出一份“日期页诊断报告”
    if (!once.has("auto:datetime_report_scheduled")) {
      once.add("auto:datetime_report_scheduled");
      window.setTimeout(() => {
        try {
          const r = buildDatetimeReport(baseDoc, baseWin);
          // @ts-ignore
          window.__BTS_GPO_LAST_DATETIME_REPORT__ = r;
          // @ts-ignore
          window.__BTS_GPO_LAST_DATETIME_REPORT_TEXT__ = formatDatetimeReportText(r);
          emit("log", "DATETIME_AUTO_REPORT", { report: r });
          // eslint-disable-next-line no-console
          console.log(window.__BTS_GPO_LAST_DATETIME_REPORT_TEXT__);
        } catch (e) {
          emit("warn", "DATETIME_AUTO_REPORT_FAILED", { error: String(e?.message || e) });
        }
      }, 1500);
    }

    const scanDateLinks = () => {
      const docs = collectSameOriginDocs(baseDoc, baseWin);
      /** @type {{ via: string, url: string, readyState: string, dateLinks: number, seqLinks: number, cellPlayDateCount: number, cellPlaySeqCount: number }[]} */
      const docsMeta = [];
      for (const d of docs) {
        const dateLinks = findDateLinksIn(d.doc);
        const seqLinks = findSeqLinksIn(d.doc);
        let cellPlayDateCount = 0;
        let cellPlaySeqCount = 0;
        try {
          cellPlayDateCount = d.doc.querySelectorAll("a[name='CellPlayDate'],a#CellPlayDate").length;
        } catch {}
        try {
          cellPlaySeqCount = d.doc.querySelectorAll("a[name='CellPlaySeq'],a#CellPlaySeq").length;
        } catch {}
        docsMeta.push({
          via: d.via,
          url: String(d.doc.URL || "").slice(0, 220),
          readyState: String(d.doc.readyState || ""),
          dateLinks: dateLinks.length,
          seqLinks: seqLinks.length,
          cellPlayDateCount,
          cellPlaySeqCount,
        });
        if (dateLinks.length) return { links: dateLinks, doc: d.doc, via: d.via, docsMeta };
      }
      return { links: /** @type {HTMLElement[]} */ ([]), doc: /** @type {any} */ (null), via: "", docsMeta };
    };

    const scanSeqLinks = (preferredDoc) => {
      const docs = collectSameOriginDocs(baseDoc, baseWin);
      if (preferredDoc) {
        const idx = docs.findIndex((x) => x.doc === preferredDoc);
        if (idx > 0) {
          const [hit] = docs.splice(idx, 1);
          docs.unshift(hit);
        }
      }
      /** @type {{ via: string, url: string, readyState: string, dateLinks: number, seqLinks: number }[]} */
      const docsMeta = [];
      for (const d of docs) {
        const seqLinks = findSeqLinksIn(d.doc);
        const dateLinks = findDateLinksIn(d.doc);
        docsMeta.push({
          via: d.via,
          url: String(d.doc.URL || "").slice(0, 220),
          readyState: String(d.doc.readyState || ""),
          dateLinks: dateLinks.length,
          seqLinks: seqLinks.length,
        });
        if (seqLinks.length) return { links: seqLinks, doc: d.doc, via: d.via, docsMeta };
      }
      return { links: /** @type {HTMLElement[]} */ ([]), doc: /** @type {any} */ (null), via: "", docsMeta };
    };

    const startedAt = Date.now();
    const tryFindAndPickDate = () => {
      const scanned = scanDateLinks();
      const dateLinks = scanned.links;
      const dateDoc = scanned.doc || baseDoc;
      const dateVia = scanned.via || "self";
      /** @type {any} */
      const dateWin = dateDoc && dateDoc.defaultView ? dateDoc.defaultView : baseWin;

      if (!dateLinks.length) {
        if (Date.now() - startedAt > 20000) {
          const any = Array.from(baseDoc.querySelectorAll("[onclick],[href]"));
          const frames = Array.from(baseDoc.querySelectorAll("iframe,frame"))
            .map((f) => ({ id: f.id || "", name: f.name || "", src: (f.getAttribute("src") || "").slice(0, 240) }))
            .slice(0, 20);
          const hints = any
            .map((el) => {
              const tag = (el.tagName || "").toLowerCase();
              const id = (el.getAttribute && (el.getAttribute("id") || "")) || "";
              const name = (el.getAttribute && (el.getAttribute("name") || "")) || "";
              const on = (el.getAttribute && (el.getAttribute("onclick") || "")) || "";
              const href = (el.getAttribute && (el.getAttribute("href") || "")) || "";
              return { tag, id, name, on: on.slice(0, 120), href: href.slice(0, 120) };
            })
            .filter((x) => /playdate|selectplaydate|20\d{6}|20\d{2}[./-]\d{2}[./-]\d{2}/i.test(`${x.on} ${x.href}`))
            .slice(0, 8);

          let report = null;
          try {
            report = buildDatetimeReport(baseDoc, baseWin);
            // eslint-disable-next-line no-console
            console.log(formatDatetimeReportText(report));
          } catch {
            report = null;
          }

          emit("warn", "AUTO_DATETIME_NO_DATE_CANDIDATE", {
            note:
              "20 秒内未找到可选日期链接（可能 DOM 尚未渲染/结构变化/日期在子 iframe）。你可手动选日期继续；如需适配新结构请提供 BookDatetime 页的 outerHTML 样本。",
            debug: {
              readyState: baseDoc.readyState,
              anyClickableCount: any.length,
              frames,
              hints,
              docsMeta: scanned.docsMeta,
              report,
            },
          });
          return;
        }
        window.setTimeout(tryFindAndPickDate, 120);
        return;
      }

      if (typeof dateWin.fnSelectPlayDate !== "function") {
        if (!once.has("auto:datetime_wait_fn")) {
          once.add("auto:datetime_wait_fn");
          emit("warn", "AUTO_DATETIME_WAIT_FN", {
            via: dateVia,
            note: "已找到日期候选，但 fnSelectPlayDate 尚未就绪；等待脚本加载后再自动点击。",
          });
        }
        window.setTimeout(tryFindAndPickDate, 120);
        return;
      }

      const extractDateToken = (el) => {
        try {
          const on = (el.getAttribute && (el.getAttribute("onclick") || "")) || "";
          const href = (el.getAttribute && (el.getAttribute("href") || "")) || "";
          const s = `${on} ${href}`;
          const m8 = s.match(/(20\\d{6})/);
          if (m8) return m8[1];
          const mSep = s.match(/(20\\d{2}[./-]\\d{2}[./-]\\d{2})/);
          if (mSep) return mSep[1];
          return "";
        } catch {
          return "";
        }
      };

      const describeEl = (el) => ({
        tag: (el.tagName || "").toLowerCase(),
        id: (el.getAttribute && (el.getAttribute("id") || "")) || "",
        name: (el.getAttribute && (el.getAttribute("name") || "")) || "",
        text: (el.textContent || "").trim().slice(0, 80),
        dateToken: extractDateToken(el),
        onclick: (el.getAttribute && (el.getAttribute("onclick") || "")).slice(0, 160),
        href: (el.getAttribute && (el.getAttribute("href") || "")).slice(0, 200),
      });

      const pickDateByIndex = (idx) => {
        const pickDateEl = dateLinks[idx];
        if (!pickDateEl) return false;
        emit("warn", "AUTO_DATETIME_PICK_DATE", {
          count: dateLinks.length,
          idx,
          via: dateVia,
          chosen: describeEl(pickDateEl),
          candidatesTop: dateLinks.slice(0, 8).map((x) => describeEl(x)),
          note: "自动模式：选择一个候选日期（可售日期链接/控件）。",
        });
        try {
          const on = (pickDateEl.getAttribute && (pickDateEl.getAttribute("onclick") || "")) || "";
          const m = on.match(/fnselectplaydate\\s*\\(\\s*(\\d+)\\s*,\\s*['\"]?(20\\d{6})['\"]?\\s*\\)/i);
          if (m && typeof dateWin.fnSelectPlayDate === "function") {
            const nIdx = Number(m[1]);
            const d8 = String(m[2] || "");
            // @ts-ignore
            dateWin.fnSelectPlayDate(nIdx, d8);
            return true;
          }
          if (!triggerClick(pickDateEl, dateDoc)) throw new Error("click/dispatch failed");
        } catch (e) {
          emit("warn", "AUTO_DATETIME_PICK_DATE_FAILED", { error: String(e?.message || e), idx });
          return false;
        }
        return true;
      };

      store.autoStage = "DATETIME_WAIT_PLAYSEQ";
      const start = Date.now();
      let dateIdx = 0;
      pickDateByIndex(dateIdx);
      const tryPickSeq = () => {
        const seqScanned = scanSeqLinks(dateDoc);
        const seqLinks = seqScanned.links;
        if (seqLinks.length) {
          const seqEl = seqLinks[0];
          emit("warn", "AUTO_DATETIME_PICK_PLAYSEQ", {
            count: seqLinks.length,
            via: seqScanned.via || "",
            chosenText: (seqEl.textContent || "").trim().slice(0, 80),
            chosenOnclick: (seqEl.getAttribute("onclick") || "").slice(0, 180),
            chosenHref: (seqEl.getAttribute("href") || "").slice(0, 200),
            note: "自动模式：选择第一个可用 场次(PlaySeq)。",
          });
          try {
            if (!triggerClick(seqEl, dateDoc)) throw new Error("click/dispatch failed");
          } catch (e) {
            emit("warn", "AUTO_DATETIME_PICK_PLAYSEQ_FAILED", { error: String(e?.message || e) });
          }
          store.autoStage = "DATETIME_TRY_NEXT";
          tryTriggerParentNextFromDatetime(dateDoc, dateWin);
          return;
        }

        if (Date.now() - start > 4500) {
          if (dateIdx + 1 < dateLinks.length && dateIdx < 5) {
            emit("warn", "AUTO_DATETIME_WAIT_PLAYSEQ_TIMEOUT", {
              dateIdx,
              note: "该日期未在 4.5 秒内渲染出可选 场次(PlaySeq)，尝试切换到下一个日期候选。",
            });
            dateIdx += 1;
            pickDateByIndex(dateIdx);
            window.setTimeout(tryPickSeq, 200);
            return;
          }
          emit("warn", "AUTO_DATETIME_WAIT_PLAYSEQ_TIMEOUT", {
            dateIdx,
            note:
              "尝试多个日期后仍未渲染可选 场次(PlaySeq)。可能网络慢/接口失败/该日期范围无场次。请手动选择或提供日期页 DOM 供适配。",
          });
          return;
        }
        window.setTimeout(tryPickSeq, 120);
      };
      window.setTimeout(tryPickSeq, 120);
    };

    window.setTimeout(tryFindAndPickDate, 120);
  }

  I.tryTriggerParentNextFromDatetime = tryTriggerParentNextFromDatetime;
  I.tryAutoPickDateAndNext = tryAutoPickDateAndNext;
})();

