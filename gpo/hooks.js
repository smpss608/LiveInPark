/**
 * @file GPO 注入脚本：网络/消息 hook（MAIN world）。
 */

(function () {
  "use strict";

  /** @type {any} */
  const I = window.__BTS_GPO_INTERNAL__;
  if (!I || !I.__coreReady) return;
  if (I.__hooksReady) return;
  I.__hooksReady = true;

  const cfg = I.cfg;
  const once = I.once;
  const ctx = I.ctx;
  const store = I.store;

  const emit = I.emit;
  const toUrl = I.toUrl;
  const mergeContextFrom = I.mergeContextFrom;
  const classify = I.classify;

  /**
   * 接收来自 content script 的配置。
   * @returns {void}
   */
  function hookMessages() {
    if (once.has("hook:messages")) return;
    once.add("hook:messages");

    window.addEventListener(
      "message",
      (ev) => {
        const data = ev.data;
        if (!data || data.__btsExt !== true) return;
        if (data.type !== "BTS_CFG_GPO") return;
        if (!data.config) return;

        cfg.enabled = Boolean(data.config.enabled);
        cfg.delayMs = Number.isFinite(Number(data.config.delayMs)) ? Math.max(0, Math.min(60_000, Math.floor(Number(data.config.delayMs)))) : 100;
        cfg.clickJitterMs = Number.isFinite(Number(data.config.clickJitterMs)) ? Math.max(0, Math.min(5000, Math.floor(Number(data.config.clickJitterMs)))) : 200;
        cfg.pollIntervalMs = Number.isFinite(Number(data.config.pollIntervalMs)) ? Math.max(100, Math.min(10_000, Math.floor(Number(data.config.pollIntervalMs)))) : 300;
        cfg.clickCooldownMs = Number.isFinite(Number(data.config.clickCooldownMs)) ? Math.max(100, Math.min(10_000, Math.floor(Number(data.config.clickCooldownMs)))) : 500;
        cfg.confirmationDelayMs = Number.isFinite(Number(data.config.confirmationDelayMs)) ? Math.max(0, Math.min(10_000, Math.floor(Number(data.config.confirmationDelayMs)))) : 100;
        cfg.switchEnabled = Boolean(data.config.switchEnabled);
        cfg.switchIntervalSec = Number.isFinite(Number(data.config.switchIntervalSec)) ? Math.max(1, Math.min(60, Math.floor(Number(data.config.switchIntervalSec)))) : 3;
        cfg.switchJitterMs = Number.isFinite(Number(data.config.switchJitterMs)) ? Math.max(0, Math.min(5000, Math.floor(Number(data.config.switchJitterMs)))) : 500;
        cfg.switchTargetBlocks = typeof data.config.switchTargetBlocks === "string" ? data.config.switchTargetBlocks : "";
        emit("log", "CFG", { cfg: { ...cfg } });
        if (typeof I.updateStatusOverlay === "function") {
          I.updateStatusOverlay({});
        }

        window.postMessage({ __btsInjected: true, type: "BTS_CFG_ACK_GPO", cfg: { ...cfg } }, "*");

      },
      false,
    );
  }

  /**
   * Hook fetch：用于捕获可能的 XML/JSON 响应。
   * @returns {void}
   */
  function hookFetch() {
    if (once.has("hook:fetch")) return;
    once.add("hook:fetch");

    const orig = window.fetch;
    if (typeof orig !== "function") return;

    window.fetch = function patchedFetch(input, init) {
      const url = typeof input === "string" ? input : input?.url;
      const bodyText = init && typeof init.body === "string" ? init.body : "";
      const u = url ? toUrl(url) : null;
      if (u) mergeContextFrom(u, bodyText);

      return orig.call(this, input, init).then((resp) => {
        try {
          if (!url || !resp) return resp;
          const type = classify(url);
          if (!type) return resp;

          if (!once.has(`fetch:${type}`)) {
            once.add(`fetch:${type}`);
            emit("log", "NET_FIRST_SEEN", { via: "fetch", type, url });
          }

          if (type === "BookInfoXml") {
            resp
              .clone()
              .text()
              .then((txt) => {
                const u2 = toUrl(url);
                if (!u2) return;
                const parsed = typeof I.parseBookInfoXml === "function" ? I.parseBookInfoXml(u2, txt) : {};
                emit("log", "BOOKINFOXML", { url, parsed });

                // 被动解析 AllBlock：尽量在“页面自然加载”或“后续分析触发 fetch”时更新 blocks 缓存
                try {
                  const flag = String(u2.searchParams.get("Flag") || "");
                  if (flag && flag.toLowerCase() === "allblock" && typeof I.parseAllBlockXml === "function") {
                    const ab = I.parseAllBlockXml(txt);
                    if (ab && Array.isArray(ab.blocks) && ab.blocks.length) {
                      store.blocksFromAllBlock = ab.blocks.slice();
                      store.allBlocks = Array.from(
                        new Set([...(store.blocksFromMap || []), ...(store.blocksFromAllBlock || [])].map((x) => String(x || "")).filter(Boolean)),
                      );
                      emit("log", "ALLBLOCK_PARSED_PASSIVE", {
                        via: "fetch",
                        blocksCount: ab.blocks.length,
                        remainHintTop: Object.entries(ab.remainHintByBlock || {})
                          .sort((a, b) => Number(b[1] || 0) - Number(a[1] || 0))
                          .slice(0, 8),
                      });
                    }
                  }
                } catch {
                  // ignore
                }
              })
              .catch(() => {});
          } else if (type === "BookSeatDetail") {
            resp
              .clone()
              .text()
              .then((txt) => {
                const u2 = toUrl(url);
                const block = u2 ? String(u2.searchParams.get("Block") || "") : "";
                if (!block) return;
                if (typeof I.parseSeatDetailHtml !== "function") return;
                const stats = I.parseSeatDetailHtml(txt, block);
                if (stats) store.blockStatsById.set(block, stats);
                emit("log", "SEATDETAIL_PARSED_PASSIVE", { via: "fetch", block, availableCount: stats ? stats.availableCount : 0 });
              })
              .catch(() => {});
          }
        } catch {
          // ignore
        }
        return resp;
      });
    };
  }

  /**
   * Hook XHR：大站点老页面更可能用 XHR/JSONP 加载验证码或 XML。
   * @returns {void}
   */
          function hookXHR() {
    if (once.has("hook:xhr")) return;
    once.add("hook:xhr");

    const XHR = window.XMLHttpRequest;
    if (!XHR) return;

    const origOpen = XHR.prototype.open;
    const origSend = XHR.prototype.send;

    XHR.prototype.open = function patchedOpen(method, url) {
      this.__btsGpoUrl = String(url || "");
      this.__btsGpoMethod = String(method || "");
      return origOpen.apply(this, arguments);
    };

    XHR.prototype.send = function patchedSend(body) {
      try {
        const url = this.__btsGpoUrl;
        const type = url ? classify(url) : null;
        const u = url ? toUrl(url) : null;
        const bodyText = typeof body === "string" ? body : "";
        if (u) mergeContextFrom(u, bodyText);

        if (type && !once.has(`xhr:${type}`)) {
          once.add(`xhr:${type}`);
          emit("log", "NET_FIRST_SEEN", { via: "xhr", type, url });
        }

        this.addEventListener(
          "load",
          () => {
            if (!type) return;
            const status = Number(this.status || 0);
            const url2 = this.__btsGpoUrl;

            if (type === "CaptchaImage") {
              const u2 = toUrl(url2);
              emit("log", "CAPTCHA_IMAGE_REQUESTED", {
                url: url2,
                params: u2 ? Object.fromEntries(u2.searchParams.entries()) : null,
                status,
                note: "验证码必须手动输入；此日志用于确认挑战与 SessionId 绑定方式。",
              });
              // 轻量检查 UI 是否已渲染（200 但 UI 不显示时用于排障）
              try {
                window.setTimeout(() => {
                  I.scanCaptchaUi?.();
                }, 350);
              } catch {
                // ignore
              }
              return;
            }

            if (type === "CaptchaCheck") {
              const u2 = toUrl(url2);
              const respText = String(this.responseText || "");
              const ok = respText.includes('"result":"Y"') || respText.includes("'result':'Y'") || respText.includes("result\\\":\\\"Y");
              if (ok && typeof I.onCaptchaVerified === "function") {
                I.onCaptchaVerified({
                  via: "xhr",
                  url: url2,
                  status,
                  params: u2 ? Object.fromEntries(u2.searchParams.entries()) : null,
                  responseSample: respText.slice(0, 120),
                });
              } else {
                emit("log", "CAPTCHA_CHECK", {
                  url: url2,
                  params: u2 ? Object.fromEntries(u2.searchParams.entries()) : null,
                  status,
                  via: "xhr",
                  result: "UNKNOWN",
                  responseSample: respText.slice(0, 120),
                  note: "验证码校验请求已观测到，但结果未解析为 Y。",
                });
              }
              return;
            }

            if (type === "BookInfo") {
              const txt = String(bodyText || "");
              /** @type {Record<string,string>} */
              let kv = {};
              try {
                kv = Object.fromEntries(new URLSearchParams(txt).entries());
              } catch {
                kv = {};
              }
              const flag = kv.Flag || kv.flag || "";
              if (String(flag).toLowerCase() === "blocking") {
                emit("log", "SEAT_BLOCKING_SUBMIT", {
                  url: url2,
                  status,
                  seatCnt: kv.SeatCnt || "",
                  seatGrade: kv.SeatGrade || "",
                  rowNo: kv.RowNo || "",
                  seatNo: kv.SeatNo || "",
                  sessionId: kv.SessionId || kv.SessionID || ctx.sessionId || "",
                  note:
                    "这是“确认座位/锁座”的最明确网络标志。若该请求成功且后续进入 BookPrice，通常代表座位已被后端锁定。",
                });
              } else {
                emit("log", "BOOKINFO_POST", { url: url2, status, flag });
              }
              return;
            }

            if (type === "BookPrice") {
              emit("log", "BOOKPRICE_ENTER", {
                url: url2,
                status,
                note: "价格页进入后，通常说明锁座已生效；后续个人信息/支付属于下游阶段。",
              });
              return;
            }

            if (type === "BookDelivery") {
              emit("log", "BOOKDELIVERY_SUBMIT", {
                url: url2,
                status,
                note: "个人信息提交阶段（可视为下游）。关注是否在此之前已完成锁座。",
              });
              return;
            }

            if (type === "BookEncrypt") {
              emit("log", "BOOKENCRYPT_FETCH", {
                url: url2,
                status,
                note: "出现该请求后，后续 PhoneNo/Email 等字段可能以密文形式提交到 BookPayment。",
              });
              return;
            }

            if (type === "BookPayment") {
              emit("log", "BOOKPAYMENT_SUBMIT", {
                url: url2,
                status,
                note: "进入付款页/提交付款参数阶段。此处若看到 phone/email 为密文，说明加密链路工作正常。",
              });
              return;
            }

            if (type === "BookInfoXml") {
              try {
                const textResp = String(this.responseText || "");
                const u2 = u || toUrl(url2);
                if (u2 && textResp && typeof I.parseBookInfoXml === "function") {
                  const parsed = I.parseBookInfoXml(u2, textResp);
                  emit("log", "BOOKINFOXML", { url: url2, parsed, via: "xhr" });

                  // 被动解析 AllBlock（同 fetch）
                  try {
                    const flag = String(u2.searchParams.get("Flag") || "");
                    if (flag && flag.toLowerCase() === "allblock" && typeof I.parseAllBlockXml === "function") {
                      const ab = I.parseAllBlockXml(textResp);
                      if (ab && Array.isArray(ab.blocks) && ab.blocks.length) {
                        store.blocksFromAllBlock = ab.blocks.slice();
                        store.allBlocks = Array.from(
                          new Set([...(store.blocksFromMap || []), ...(store.blocksFromAllBlock || [])].map((x) => String(x || "")).filter(Boolean)),
                        );
                        emit("log", "ALLBLOCK_PARSED_PASSIVE", { via: "xhr", blocksCount: ab.blocks.length });
                      }
                    }
                  } catch {
                    // ignore
                  }
                }
              } catch {
                // ignore
              }
              return;
            }

            if (type === "BookSeatDetail") {
              try {
                const textResp = String(this.responseText || "");
                const u2 = u || toUrl(url2);
                const block = u2 ? String(u2.searchParams.get("Block") || "") : "";
                if (block && textResp && typeof I.parseSeatDetailHtml === "function") {
                  const stats = I.parseSeatDetailHtml(textResp, block);
                  if (stats) store.blockStatsById.set(block, stats);
                  emit("log", "SEATDETAIL_PARSED_PASSIVE", { via: "xhr", block, availableCount: stats ? stats.availableCount : 0 });
                }
              } catch {
                // ignore
              }
              return;
            }
          },
          { once: true },
        );
      } catch {
        // ignore
      }
      return origSend.apply(this, arguments);
    };
  }

  /**
   * 监听页面级资源：补足 iframe 导航类请求的可观测性。
   *
   * @returns {void}
   */
  function installPerfObserver() {
    if (once.has("hook:perf")) return;
    once.add("hook:perf");
    if (typeof PerformanceObserver !== "function") return;
    try {
      const obs = new PerformanceObserver((list) => {
        for (const ent of list.getEntries()) {
          const name = String(ent.name || "");
          if (!name) continue;
          const type = classify(name);
          if (!type) continue;
          if (once.has(`perf:${type}:${name}`)) continue;
          once.add(`perf:${type}:${name}`);
          const u = toUrl(name);
          if (u) mergeContextFrom(u);
          emit("log", "RESOURCE_SEEN", {
            initiatorType: /** @type {any} */ (ent).initiatorType || "",
            type,
            url: name,
            duration: ent.duration,
          });
        }
      });
      obs.observe({ entryTypes: ["resource"] });
    } catch {
      // ignore
    }
  }

  /**
   * 监听页面弹窗并自动确认（alert/confirm 及常见 HTML modal）。
   * @returns {void}
   */
  function installPopupAutoClick() {
    if (once.has("hook:popups")) return;
    once.add("hook:popups");

    // 1) Hook native dialogs
    const origAlert = window.alert;
    window.alert = function patchedAlert(msg) {
      emit("warn", "POPUP_ALERT_AUTO_CLOSED", { message: String(msg || ""), note: "已自动关闭 alert 弹窗。" });
      I.lastPopupTime = Date.now();
      return;
    };

    const origConfirm = window.confirm;
    window.confirm = function patchedConfirm(msg) {
      emit("warn", "POPUP_CONFIRM_AUTO_OK", { message: String(msg || ""), note: "已自动对 confirm 彈窗點擊「確定」。" });
      I.lastPopupTime = Date.now();
      return true;
    };

    // 2) Periodic scan for HTML-based modals (Interpark common selectors)
    const scanHtmlPopups = () => {
      if (!cfg.enabled) return;
      try {
        // 常见确认按钮选择器
        const selectors = [
          "a.btn-confirm", "button.btn-confirm", 
          "a.btn_confirm", "button.btn_confirm",
          "#btn_confirm", "#btn-confirm",
          "a.btn-ok", "button.btn-ok",
          ".layer_wrap .btn_area a",
          ".pop_wrap .btn_area button",
          "button#SkyS_Msg_Btn_OK",
          ".btn_area a", ".btn_area button", // 廣泛匹配
          ".ly_pop .btn_area a", ".ly_pop .btn_area button",
          "a#btn_ok", "button#btn_ok",
        ];
        for (const sel of selectors) {
          const el = /** @type {HTMLElement} */ (document.querySelector(sel));
          if (el && el.offsetParent !== null) { // 確保可見
            const text = (el.textContent || "").trim();
            // 增加常見關鍵字檢查，確保是確認性質按鈕
            const isConfirmText = /확인|OK|Confirm|确定|繼續|继续/i.test(text);
            if (text.length <= 10 || isConfirmText) {
              emit("warn", "POPUP_HTML_AUTO_CLICK", { selector: sel, text, note: `檢測到 HTML 彈窗確認按鈕(${text})，已自動點擊。` });
              el.click();
              I.lastPopupTime = Date.now();
              return; // 一次只點一個
            }
          }
        }

        // 兜底方案：掃描所有可見按鈕，如果包含「確認」類關鍵字且在彈窗容器內
        const allBtns = document.querySelectorAll("a, button");
        for (const btn of allBtns) {
          const el = /** @type {HTMLElement} */ (btn);
          if (el.offsetParent !== null) {
            const text = (el.textContent || "").trim();
            if (/확인|OK|Confirm|确定/i.test(text) && text.length <= 6) {
              // 檢查父層是否有彈窗特徵的 class
              const parentHtml = el.parentElement?.innerHTML || "";
              if (parentHtml.length < 2000) { // 避免過大計算
                 const isInsidePopup = el.closest("[class*='pop' i], [class*='layer' i], [class*='modal' i], [class*='dialog' i]");
                 if (isInsidePopup) {
                   emit("warn", "POPUP_KEYWORD_AUTO_CLICK", { text, note: `透過關鍵字檢測到彈窗按鈕(${text})，已自動點擊。` });
                   el.click();
                   I.lastPopupTime = Date.now();
                   return;
                 }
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

  I.hookMessages = hookMessages;
  I.hookFetch = hookFetch;
  I.hookXHR = hookXHR;
  I.installPerfObserver = installPerfObserver;
  I.installPopupAutoClick = installPopupAutoClick;
})();
