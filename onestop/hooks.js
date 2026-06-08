/**
 * @file onestop 注入脚本：hook 与解析（MAIN world）。
 */

(function () {
  "use strict";

  /** @type {any} */
  const I = window.__BTS_ONESTOP_INTERNAL__;
  if (!I || !I.__coreReady) return;
  if (I.__hooksReady) return;
  I.__hooksReady = true;

  const cfg = I.cfg;
  const debugOnce = I.debugOnce;
  const lastHeaders = I.lastHeaders;
  const seatPos = I.seatPos;
  const postLog = I.postLog;

  /**
   * 尝试在当前 document 内把座位“点一下”，让前端渲染选中态。
   *
   * @param {string} seatInfoId
   * @returns {boolean}
   */
  function trySyncUiByClick(seatInfoId) {
    const sid = String(seatInfoId || "");
    if (!sid) return false;

    const selectors = [
      `[data-seat-info-id="${CSS.escape(sid)}"]`,
      `[data-seatinfoid="${CSS.escape(sid)}"]`,
      `[data-seat-id="${CSS.escape(sid)}"]`,
      `[data-seat="${CSS.escape(sid)}"]`,
      `[data-id="${CSS.escape(sid)}"]`,
      `[id="${CSS.escape(sid)}"]`,
      `[id*="${CSS.escape(sid)}"]`,
    ];
    for (const sel of selectors) {
      try {
        const el = document.querySelector(sel);
        if (el) {
          el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
          // eslint-disable-next-line no-console
          console.log("[BTS-INJ] UI sync click (by selector).", { seatInfoId: sid, selector: sel, frame: window === window.top ? "top" : "subframe" });
          postLog("warn", `已自動嘗試點擊座位: ${sid}`);
          return true;
        }
      } catch {
        // ignore selector error
      }
    }

    const pos = seatPos.get(sid);
    if (pos && Number.isFinite(pos.posLeft) && Number.isFinite(pos.posTop)) {
      try {
        const svgs = Array.from(document.querySelectorAll("svg"));
        let bestSvg = null;
        let bestArea = 0;
        for (const svg of svgs) {
          const r = svg.getBoundingClientRect();
          const area = Math.max(0, r.width) * Math.max(0, r.height);
          if (area > bestArea) {
            bestArea = area;
            bestSvg = svg;
          }
        }
        if (bestSvg && bestArea > 10_000) {
          const rect = bestSvg.getBoundingClientRect();
          const x = rect.left + rect.width * (pos.posLeft / 100);
          const y = rect.top + rect.height * (pos.posTop / 100);
          const target = document.elementFromPoint(x, y);
          if (target) {
            target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y }));
            // eslint-disable-next-line no-console
            console.log("[BTS-INJ] UI sync click (by coords).", {
              seatInfoId: sid,
              x,
              y,
              pos,
              target: target.tagName,
              frame: window === window.top ? "top" : "subframe",
            });
            return true;
          }
        }
      } catch {
        // ignore
      }
    }
    return false;
  }

  /**
   * @param {string} name
   * @returns {string|null}
   */
  function readCookie(name) {
    try {
      const m = document.cookie.match(new RegExp(`(?:^|; )${name.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")}=([^;]*)`));
      return m ? decodeURIComponent(m[1]) : null;
    } catch {
      return null;
    }
  }

  /**
   * @param {any} v
   * @returns {number}
   */
  function clampDelayMs(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 200;
    return Math.max(0, Math.min(60_000, Math.floor(n)));
  }

  /**
   * @param {any} headers
   * @returns {Record<string, string>}
   */
  function normalizeHeaders(headers) {
    /** @type {Record<string, string>} */
    const out = Object.create(null);
    if (!headers) return out;

    try {
      if (headers instanceof Headers) {
        headers.forEach((v, k) => {
          out[String(k).toLowerCase()] = String(v);
        });
        return out;
      }
    } catch {
      // ignore
    }

    if (Array.isArray(headers)) {
      for (const pair of headers) {
        if (!Array.isArray(pair) || pair.length < 2) continue;
        out[String(pair[0]).toLowerCase()] = String(pair[1]);
      }
      return out;
    }

    if (typeof headers === "object") {
      for (const [k, v] of Object.entries(headers)) {
        out[String(k).toLowerCase()] = String(v);
      }
    }
    return out;
  }

  /**
   * @param {Record<string,string>} hs
   * @returns {void}
   */
  function rememberHeaders(hs) {
    for (const [k, v] of Object.entries(hs)) {
      if (!v) continue;
      if (k === "x-onestop-channel" || k === "x-ticket-bff-language" || k === "x-onestop-trace-id") {
        lastHeaders[k] = v;
      }
    }
  }

  /**
   * @param {string} seatInfoId
   * @returns {{ goodsCode: string, placeCode: string, playSeq: string } | null}
   */
  function parseSeatInfoId(seatInfoId) {
    const s = String(seatInfoId || "");
    const parts = s.split(":");
    if (parts.length < 3) return null;
    return { goodsCode: parts[0], placeCode: parts[1], playSeq: parts[2] };
  }

  /**
   * @param {string} url
   * @returns {"seatMeta"|"seatPlainStatus"|"sessionCheck"|"preselect"|null}
   */
  function classifyUrl(url) {
    try {
      const u = new URL(url, location.href);
      const p = u.pathname || "";
      if (p.includes("/onestop/api/seatMeta")) return "seatMeta";
      if (p.includes("/onestop/api/seatPlainStatus")) return "seatPlainStatus";
      if (p.includes("/onestop/api/session-check/")) return "sessionCheck";
      if (p.includes("/onestop/api/seats/preselect")) return "preselect";
      return null;
    } catch {
      return null;
    }
  }

  /**
   * @param {any} json
   * @returns {void}
   */
  function handleSessionCheck(json) {
    const sid = json && typeof json.session_id === "string" ? json.session_id : null;
    if (!sid) return;
    I.pendingSessionId = sid;
    postLog("log", "Session id captured from session-check.", { sessionId: sid });
    // eslint-disable-next-line no-console
    console.log("[BTS-INJ] sessionId captured.", { sessionId: sid });
  }

  /**
   * @param {any} json
   * @returns {void}
   */
  function handleSeatMeta(json) {
    if (!Array.isArray(json)) return;
    /** @type {string[]} */
    const ids = [];
    for (const block of json) {
      if (!block || !Array.isArray(block.seats)) continue;
      for (const seat of block.seats) {
        if (!seat || seat.isExposable !== true) continue;
        if (seat.seatInfoId) {
          const id = String(seat.seatInfoId);
          ids.push(id);
          const pl = Number(seat.posLeft);
          const pt = Number(seat.posTop);
          if (Number.isFinite(pl) && Number.isFinite(pt)) {
            seatPos.set(id, { posLeft: pl, posTop: pt });
          }
        }
      }
    }
    if (ids.length > 0) window.postMessage({ __btsInjected: true, type: "BTS_META_EXPOSABLE", seatInfoIds: ids }, "*");
    if (!debugOnce.has("seatMeta")) {
      debugOnce.add("seatMeta");
      // eslint-disable-next-line no-console
      console.log("[BTS-INJ] seatMeta parsed.", { count: ids.length, href: location.href });
    }
  }

  /**
   * @param {any} json
   * @returns {void}
   */
  function handleSeatPlainStatus(json) {
    if (!cfg.enabled) return;
    if (!Array.isArray(json)) return;

    /** @type {{ seatInfoId: string, blockKey: string }[]} */
    const released = [];

    for (const block of json) {
      if (!block || !Array.isArray(block.seats)) continue;
      const blockKey = String(block.blockKey || "");
      for (const seat of block.seats) {
        if (!seat) continue;
        if (seat.statusInfo === "RELEASED" && seat.seatInfoId) {
          released.push({ seatInfoId: String(seat.seatInfoId), blockKey });
        }
      }
    }

    if (released.length > 0) {
      window.postMessage({ __btsInjected: true, type: "BTS_RELEASED", released }, "*");
    }
    if (!debugOnce.has("seatPlainStatus")) {
      debugOnce.add("seatPlainStatus");
      // eslint-disable-next-line no-console
      console.log("[BTS-INJ] seatPlainStatus parsed.", { released: released.length, href: location.href });
    }
  }

  /**
   * @param {string} seatInfoId
   * @param {string} blockKey
   * @param {string} sessionId
   * @returns {Promise<any>}
   */
  async function doPreselect(seatInfoId, blockKey, sessionId) {
    const parsed = parseSeatInfoId(seatInfoId);
    if (!sessionId) {
      return { ok: false, error: "Missing sessionId (session-check). session-check might be blocked or not executed." };
    }

    const channel = lastHeaders["x-onestop-channel"] || readCookie("ent_onestop_channel") || null;
    const language = lastHeaders["x-ticket-bff-language"] || "ZH";

    /** @type {Record<string,string>} */
    const headers = {
      "content-type": "application/json",
      accept: "application/json, text/plain, */*",
      "x-requested-with": "XMLHttpRequest",
      "x-ticket-bff-language": language,
      "x-onestop-session": sessionId,
    };
    if (channel) headers["x-onestop-channel"] = channel;
    if (lastHeaders["x-onestop-trace-id"]) headers["x-onestop-trace-id"] = lastHeaders["x-onestop-trace-id"];

    const body = {
      blockKey: String(blockKey || ""),
      goodsCode: parsed?.goodsCode || "",
      placeCode: parsed?.placeCode || "",
      playSeq: parsed?.playSeq || "",
      seatInfoId: String(seatInfoId || ""),
      sessionId: String(sessionId),
    };

    const resp = await fetch("/onestop/api/seats/preselect", { method: "POST", headers, body: JSON.stringify(body), credentials: "include" });

    /** @type {any|null} */
    let respJson = null;
    try {
      respJson = await resp.clone().json();
    } catch {
      respJson = null;
    }

    const ok = Boolean(resp.ok);
    if (ok) {
      try {
        I.uiBc?.postMessage({ type: "SYNC_UI", seatInfoId: String(seatInfoId) });
      } catch {
        // ignore
      }
    }

    return { ok, status: resp.status, response: respJson, seatInfoId: String(seatInfoId) };
  }

  /**
   * @param {number} maxWaitMs
   * @returns {Promise<string|null>}
   */
  async function waitForSessionId(maxWaitMs) {
    const start = Date.now();
    while (Date.now() - start <= maxWaitMs) {
      if (I.pendingSessionId) return I.pendingSessionId;
      await new Promise((r) => setTimeout(r, 80));
    }
    return null;
  }

  /**
   * @param {string} url
   * @param {Response} resp
   * @returns {void}
   */
  function tapFetchResponse(url, resp) {
    const type = classifyUrl(url);
    if (!type) return;
    try {
      if (!debugOnce.has(`fetch:${type}`)) {
        debugOnce.add(`fetch:${type}`);
        // eslint-disable-next-line no-console
        console.log("[BTS-INJ] fetch matched.", { type, url });
      }

      if (type === "preselect" && !debugOnce.has("preselect_observed_fetch")) {
        debugOnce.add("preselect_observed_fetch");
        // eslint-disable-next-line no-console
        console.log("[BTS-INJ] preselect observed (fetch).", { url, status: resp?.status });
      }

      resp
        .clone()
        .json()
        .then((json) => {
          if (type === "seatMeta") handleSeatMeta(json);
          else if (type === "seatPlainStatus") handleSeatPlainStatus(json);
          else if (type === "sessionCheck") handleSessionCheck(json);
        })
        .catch(() => {});
    } catch {
      // ignore
    }
  }

  /**
   * @returns {void}
   */
  function hookFetch() {
    const orig = window.fetch;
    if (typeof orig !== "function") return;

    window.fetch = function patchedFetch(input, init) {
      try {
        const url = typeof input === "string" ? input : input?.url;
        const hs = normalizeHeaders(init?.headers);
        rememberHeaders(hs);
        return orig.call(this, input, init).then((resp) => {
          if (url && resp) tapFetchResponse(url, resp);
          return resp;
        });
      } catch {
        return orig.call(this, input, init);
      }
    };
  }

  /**
   * @returns {void}
   */
  function hookXHR() {
    const XHR = window.XMLHttpRequest;
    if (!XHR) return;

    const origOpen = XHR.prototype.open;
    const origSend = XHR.prototype.send;
    const origSetHeader = XHR.prototype.setRequestHeader;

    XHR.prototype.open = function patchedOpen(method, url) {
      this.__btsUrl = url;
      this.__btsMethod = String(method || "");
      this.__btsHeaders = Object.create(null);
      return origOpen.apply(this, arguments);
    };

    XHR.prototype.setRequestHeader = function patchedSetRequestHeader(k, v) {
      try {
        if (this.__btsHeaders) this.__btsHeaders[String(k).toLowerCase()] = String(v);
      } catch {}
      return origSetHeader.apply(this, arguments);
    };

    XHR.prototype.send = function patchedSend() {
      try {
        rememberHeaders(this.__btsHeaders || {});
      } catch {}

      this.addEventListener(
        "load",
        function () {
          const url = this.__btsUrl;
          const type = url ? classifyUrl(url) : null;
          if (!type) return;

          try {
            if (type === "preselect") {
              window.postMessage(
                {
                  __btsInjected: true,
                  type: "BTS_PRESELECT_OBSERVED",
                  ok: this.status >= 200 && this.status < 300,
                  status: this.status,
                  method: this.__btsMethod || "",
                  url: String(url || ""),
                },
                "*",
              );
              // eslint-disable-next-line no-console
              console.log("[BTS-INJ] preselect observed (xhr).", { status: this.status, method: this.__btsMethod, url });
              return;
            }

            const ct = this.getResponseHeader("content-type") || "";
            if (!ct.includes("application/json")) return;

            const txt = this.responseText;
            if (!txt) return;
            if (!debugOnce.has(`xhr:${type}`)) {
              debugOnce.add(`xhr:${type}`);
              // eslint-disable-next-line no-console
              console.log("[BTS-INJ] xhr matched.", { type, url });
            }
            const json = JSON.parse(txt);
            if (type === "seatMeta") handleSeatMeta(json);
            else if (type === "seatPlainStatus") handleSeatPlainStatus(json);
            else if (type === "sessionCheck") handleSessionCheck(json);
          } catch {
            // ignore
          }
        },
        { once: true },
      );

      return origSend.apply(this, arguments);
    };
  }

  /**
   * 安装 WebSocket 消息旁路监听（不修改消息、不发送额外请求，仅打印/上报）。
   * @returns {void}
   */
  function installWebSocketTap() {
    if (I.wsTapInstalled) return;
    I.wsTapInstalled = true;

    const OrigWebSocket = window.WebSocket;
    if (typeof OrigWebSocket !== "function") return;

    // eslint-disable-next-line no-console
    console.log("[BTS-INJ] WebSocket tap installed.");

    /** @type {any} */
    function PatchedWebSocket(url, protocols) {
      // @ts-ignore
      const ws = protocols ? new OrigWebSocket(url, protocols) : new OrigWebSocket(url);

      try {
        ws.addEventListener("message", (ev) => {
          const raw = ev?.data;
          if (typeof raw !== "string") return;
          let msg;
          try {
            msg = JSON.parse(raw);
          } catch {
            return;
          }
          if (!msg || msg.event !== "default" || typeof msg.data !== "string") return;

          let arr;
          try {
            arr = JSON.parse(msg.data);
          } catch {
            return;
          }
          if (!Array.isArray(arr) || arr.length === 0) return;

          const items = arr
            .map((x) => ({
              seatInfoId: x?.seatInfoId ? String(x.seatInfoId) : "",
              blockKey: x?.blockKey ? String(x.blockKey) : "",
              status: x?.status ? String(x.status) : "",
              createdAt: x?.createdAt ? String(x.createdAt) : "",
            }))
            .filter((x) => x.seatInfoId && x.status);

          if (items.length === 0) return;

          window.postMessage({ __btsInjected: true, type: "BTS_WS_SEAT_EVENTS", channel: msg.channel || "", items }, "*");
          // eslint-disable-next-line no-console
          console.log("[BTS-INJ] WS default seat events.", { channel: msg.channel || "", count: items.length, sample: items[0] });
        });
      } catch {
        // ignore
      }
      return ws;
    }

    Object.setPrototypeOf(PatchedWebSocket, OrigWebSocket);
    PatchedWebSocket.prototype = OrigWebSocket.prototype;
    try {
      // @ts-ignore
      window.WebSocket = PatchedWebSocket;
    } catch {
      // ignore
    }
  }

  /**
   * 安装 hook（仅一次）。
   * @returns {void}
   */
  function ensureHooks() {
    if (I.hooksInstalled) return;
    I.hooksInstalled = true;
    hookFetch();
    hookXHR();
    installWebSocketTap();
    // eslint-disable-next-line no-console
    console.log("[BTS-INJ] Hooks installed.", { href: location.href });
    postLog("log", "Injected initialized.", { href: location.href, frame: window === window.top ? "top" : "subframe" });
  }

  /**
   * 监听 SPA 路由变化（pushState/replaceState/popstate）。
   * @returns {void}
   */
  function installUrlWatcher() {
    const notify = () => {
      // eslint-disable-next-line no-console
      console.log("[BTS-INJ] URL changed.", { href: location.href });
    };

    const patchHistory = (name) => {
      const orig = history[name];
      if (typeof orig !== "function") return;
      history[name] = function patchedHistory() {
        const ret = orig.apply(this, arguments);
        notify();
        return ret;
      };
    };

    patchHistory("pushState");
    patchHistory("replaceState");
    window.addEventListener("popstate", notify, false);
  }

  /**
   * 监听页面弹窗并自动确认（alert/confirm 及常见 HTML modal）。
   * @returns {void}
   */
  function installPopupAutoClick() {
    if (I.popupsHooked) return;
    I.popupsHooked = true;

    // 1) Hook native dialogs
    window.alert = function patchedAlert(msg) {
      // eslint-disable-next-line no-console
      console.log("[BTS-INJ] alert auto-closed:", msg);
      postLog("warn", `已自動關閉彈窗: ${msg}`);
      return;
    };
    window.confirm = function patchedConfirm(msg) {
      // eslint-disable-next-line no-console
      console.log("[BTS-INJ] confirm auto-ok:", msg);
      postLog("warn", `已自動確認彈窗: ${msg}`);
      return true;
    };

    // 2) Periodic scan for HTML-based modals
    const scanHtmlPopups = () => {
      if (!cfg.enabled) return;
      try {
        const selectors = [
          "button.btn-confirm", "a.btn-confirm",
          "button.btn-ok", "a.btn-ok",
          ".modal-footer button.primary",
          ".alert-dialog-button-confirm",
          "button#SkyS_Msg_Btn_OK",
          ".btn_area a", ".btn_area button",
          ".pop_wrap .btn_area a", ".pop_wrap .btn_area button",
          "a#btn_ok", "button#btn_ok",
        ];
        for (const sel of selectors) {
          const el = /** @type {HTMLElement} */ (document.querySelector(sel));
          if (el && el.offsetParent !== null) {
            const text = (el.textContent || "").trim();
            const isConfirmText = /확인|OK|Confirm|确定|繼續|继续/i.test(text);
            if (text.length <= 10 || isConfirmText) {
              // eslint-disable-next-line no-console
              console.log("[BTS-INJ] HTML popup auto-clicked:", sel, text);
              postLog("warn", `檢測到 HTML 彈窗按鈕(${text})，已自動點擊。`);
              el.click();
              return;
            }
          }
        }

        // 兜底：關鍵字掃描
        const allBtns = document.querySelectorAll("a, button");
        for (const btn of allBtns) {
          const el = /** @type {HTMLElement} */ (btn);
          if (el.offsetParent !== null) {
            const text = (el.textContent || "").trim();
            if (/확인|OK|Confirm|确定/i.test(text) && text.length <= 6) {
              const isInsidePopup = el.closest("[class*='pop' i], [class*='layer' i], [class*='modal' i], [class*='dialog' i]");
              if (isInsidePopup) {
                // eslint-disable-next-line no-console
                console.log("[BTS-INJ] HTML popup auto-clicked (keyword):", text);
                postLog("warn", `透過關鍵字檢測到彈窗按鈕(${text})，已自動點擊。`);
                el.click();
                return;
              }
            }
          }
        }
      } catch {
        // ignore
      }
    };
    window.setInterval(scanHtmlPopups, 1000);
  }

  I.trySyncUiByClick = trySyncUiByClick;
  I.readCookie = readCookie;
  I.clampDelayMs = clampDelayMs;
  I.normalizeHeaders = normalizeHeaders;
  I.rememberHeaders = rememberHeaders;
  I.parseSeatInfoId = parseSeatInfoId;
  I.classifyUrl = classifyUrl;
  I.handleSessionCheck = handleSessionCheck;
  I.handleSeatMeta = handleSeatMeta;
  I.handleSeatPlainStatus = handleSeatPlainStatus;
  I.doPreselect = doPreselect;
  I.waitForSessionId = waitForSessionId;
  I.tapFetchResponse = tapFetchResponse;
  I.hookFetch = hookFetch;
  I.hookXHR = hookXHR;
  I.installWebSocketTap = installWebSocketTap;
  I.ensureHooks = ensureHooks;
  I.installUrlWatcher = installUrlWatcher;
})();

