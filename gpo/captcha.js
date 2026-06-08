/**
 * @file GPO 注入脚本：验证码监听（MAIN world）。
 */

(function () {
  "use strict";

  /** @type {any} */
  const I = window.__BTS_GPO_INTERNAL__;
  if (!I || !I.__coreReady) return;
  if (I.__captchaReady) return;
  I.__captchaReady = true;

  const once = I.once;
  const store = I.store;

  const emit = I.emit;
  const toUrl = I.toUrl;

  /**
   * @returns {{ blocksCount: number, seatStatsCount: number }}
   */
  function getSeatSignals() {
    const blocksCount = Array.isArray(store.allBlocks) ? store.allBlocks.length : 0;
    const seatStatsCount = store.blockStatsById && typeof store.blockStatsById.size === "number" ? store.blockStatsById.size : 0;
    return { blocksCount, seatStatsCount };
  }

  /**
   * 验证码通过后，做一次“是否已拿到 blocks/seat 数据”的检查：
   * - 仅输出快照日志（不再做任何主动探测/跳转/循环重试）
   *
   * @returns {void}
   */
  function schedulePostCaptchaCheck() {
    if (once.has("auto:postcaptcha_check_scheduled")) return;
    once.add("auto:postcaptcha_check_scheduled");

    const check = (phase) => {
      if (!store.captchaVerified) return;

      const sig = getSeatSignals();
      emit("log", "POSTCAPTCHA_SIGNAL_SNAPSHOT", {
        phase,
        ...sig,
        note:
          sig.seatStatsCount > 0
            ? "已捕获到 SeatN/可点座位线索（通常已进入具体分区页）。"
            : sig.blocksCount > 0
              ? "已捕获到分区 ID 列表（blocks）线索。"
              : "尚未捕获到 blocks/seat 线索：预期行为（通常要等进入 RGN000 或手动进入具体分区后才会出现）。",
      });
      return;
    };

    // 先给页面一点时间完成“验证码通过后的自然加载/网络请求”
    window.setTimeout(() => check("initial"), 1200);
  }

  /**
   * 验证码通过后，尽快把“已捕获到的分区ID列表”打印出来（若 AllBlock 已被动解析到）。
   * 注意：不是主动请求/探测；只读 store.allBlocks，最多轮询一小段时间避免无限等待。
   *
   * @returns {void}
   */
  function schedulePostCaptchaBlocksReport() {
    if (once.has("auto:postcaptcha_blocks_report")) return;
    once.add("auto:postcaptcha_blocks_report");

    let tries = 0;
    const maxTries = 25; // 约 5 秒

    const tick = () => {
      if (!store.captchaVerified) return;
      const blocks = Array.isArray(store.blocksFromAllBlock)
        ? store.blocksFromAllBlock.map((x) => String(x || "")).filter(Boolean)
        : Array.isArray(store.allBlocks)
          ? store.allBlocks.map((x) => String(x || "")).filter(Boolean)
          : [];
      if (blocks.length) {
        emit("log", "SEAT_BLOCKS_AFTER_CAPTCHA", {
          blocksCount: blocks.length,
          blocks,
          source: "AllBlock",
          note: "验证码通过后已捕获到分区ID列表（来自 BookInfoXml?Flag=AllBlock 的被动解析）。若需更全的“可点击分区”，请看后续 RGN000 的 SEAT_BLOCKS_LISTED。",
        });
        return;
      }
      if (tries >= maxTries) {
        emit("warn", "SEAT_BLOCKS_AFTER_CAPTCHA_EMPTY", {
          tries,
          note: "验证码通过后暂未捕获到 AllBlock 分区ID：这是可能情况；进入 RGN000 后可从页面 GetBlockSeatList(...) 解析到更全的 blocks。",
        });
        return;
      }
      tries += 1;
      window.setTimeout(tick, 200);
    };

    window.setTimeout(tick, 200);
  }

  /**
   * 统一处理“验证码校验通过”时机（支持 XHR 或 JSONP）。
   *
   * @param {{ url?: string, status?: number, via: "xhr"|"fetch"|"jsonp", params?: Record<string, any>, responseSample?: string }} meta
   * @returns {void}
   */
  function onCaptchaVerified(meta) {
    if (store.captchaVerified) return;
    store.captchaVerified = true;
    store.autoStage = "CAPTCHA_OK";

    I.mergeContextFromDom();
    try {
      const sid = String(I?.ctx?.sessionId || "");
      if (sid) {
        store.captchaVerifiedSessionId = sid;
        I.markCaptchaVerified?.(sid);
      }
    } catch {
      // ignore
    }

    emit("log", "CAPTCHA_CHECK", {
      url: meta.url || "",
      params: meta.params || null,
      status: Number.isFinite(Number(meta.status)) ? Number(meta.status) : 0,
      via: meta.via,
      result: "Y",
      responseSample: meta.responseSample || "",
      note: "验证码校验通过（触发后续分析/跳转）。",
    });

    // 阶段性策略（基于 HAR 验证）：进入具体分区前拿不到可靠 SeatN；
    // 因此验证码通过后不做“全分区扫描找 bestBlock”，仅保持监听：
    // - 进入 RGN000 时输出 blocks（分区ID列表）
    // - 你手动进入某个 Block 后，再按 SeatN 判断并尝试自动点座/确认
    store.autoStage = "POSTCAPTCHA_WAIT_BLOCK";
    emit("log", "CAPTCHA_OK_WAIT_MANUAL_BLOCK", {
      note: "验证码通过：不做全分区扫描；等待进入 RGN000 输出分区ID列表，或你手动进入某个分区后再自动判断 SeatN。",
    });

    schedulePostCaptchaCheck();
    schedulePostCaptchaBlocksReport();

    // 你通常在输入验证码时 RGN000 地图页已在后台 iframe 加载完成。
    // 这里在验证码通过后主动扫描同源 frame 树，找到 Block=RGN000 的文档并解析 blocks。
    try {
      window.setTimeout(() => {
        try {
          // @ts-ignore
          if (typeof I.tryListBlocksFromRgn000Anywhere === "function") I.tryListBlocksFromRgn000Anywhere({ reason: "captcha_ok" });
        } catch {
          // ignore
        }
      }, 300);
    } catch {
      // ignore
    }
  }

  /**
   * 针对 Captcha/Check 的 JSONP 形态：包装全局回调（常见为 jsonCallback/JsonCallback）。
   *
   * @returns {void}
   */
  function installCaptchaJsonpHook() {
    if (once.has("jsonp:captcha")) return;
    once.add("jsonp:captcha");

    const okFromArg = (arg) => {
      try {
        if (!arg) return false;
        if (typeof arg === "string") return arg.includes('"result":"Y"') || arg.includes("'result':'Y'") || arg.includes("result\\\":\\\"Y");
        if (typeof arg === "object") return String(arg.result || arg.Result || "").toUpperCase() === "Y";
        return false;
      } catch {
        return false;
      }
    };

    const hookedNames = new Set();
    const hookCallbackName = (name) => {
      if (!name || hookedNames.has(name)) return;
      hookedNames.add(name);
      /** @type {any} */
      let assigned = typeof window[name] === "function" ? window[name] : null;
      /** @type {any[][]} */
      const pendingCalls = [];
      let warnedBuffered = false;

      const wrapper = (...args) => {
        try {
          const ok = okFromArg(args[0]);
          if (ok) {
            onCaptchaVerified({
              via: "jsonp",
              responseSample:
                typeof args[0] === "string"
                  ? String(args[0]).slice(0, 120)
                  : args[0]
                    ? JSON.stringify(args[0]).slice(0, 120)
                    : "",
            });
          }
        } catch {
          // ignore
        }
        if (typeof assigned === "function") return assigned.apply(window, args);

        // 关键兜底：某些页面会先加载 JSONP（立刻调用 jsonCallback），再在后续脚本里定义 window.jsonCallback。
        // 如果我们不缓存这次调用，验证码图片/初始化数据可能被“吞掉”，导致 UI 迟迟不渲染。
        try {
          if (pendingCalls.length < 5) pendingCalls.push(args);
          if (!warnedBuffered) {
            warnedBuffered = true;
            emit("warn", "CAPTCHA_JSONP_CALL_BUFFERED", {
              name,
              note: "在页面回调尚未赋值前收到了 JSONP 调用，已缓存等待页面回调就绪后重放（避免验证码 UI 丢失）。",
            });
          }
        } catch {
          // ignore
        }
        return undefined;
      };

      try {
        Object.defineProperty(window, name, {
          configurable: true,
          get() {
            return wrapper;
          },
          set(v) {
            assigned = typeof v === "function" ? v : null;
            if (typeof assigned === "function" && pendingCalls.length) {
              const calls = pendingCalls.splice(0, pendingCalls.length);
              for (const c of calls) {
                try {
                  assigned.apply(window, c);
                } catch {
                  // ignore
                }
              }
              emit("log", "CAPTCHA_JSONP_CALL_REPLAYED", { name, count: calls.length });
            }
          },
        });
        emit("log", "CAPTCHA_JSONP_HOOKED", { name, note: "已为 JSONP 回调安装 hook（仅在检测到 captcha JSONP script 后才会启用）。" });
      } catch {
        try {
          const orig = typeof window[name] === "function" ? window[name] : null;
          assigned = orig;
          window[name] = wrapper;
          emit("warn", "CAPTCHA_JSONP_HOOKED_FALLBACK", { name });
        } catch {
          // ignore
        }
      }
    };

    const observeScripts = (doc, via) => {
      if (!doc) return;
      try {
        const mo = new MutationObserver((mutations) => {
          for (const m of mutations) {
            const nodes = Array.from(m.addedNodes || []);
            for (const n of nodes) {
              // @ts-ignore
              const tag = n && n.tagName ? String(n.tagName).toLowerCase() : "";
              if (tag !== "script") continue;
              // @ts-ignore
              const src = String(n.src || n.getAttribute?.("src") || "");
              if (!src) continue;
              const lower = src.toLowerCase();
              if (!lower.includes("/commonapi/captcha/")) continue;

              const u = toUrl(src);
              I.mergeContextFrom(u, "");
              emit("log", "CAPTCHA_JSONP_SCRIPT_SEEN", {
                via,
                src: src.slice(0, 300),
                path: u ? u.pathname : "",
                params: u ? Object.fromEntries(u.searchParams.entries()) : null,
              });

              // 只有在确实看到 captcha JSONP script 时才 hook callback，避免无谓干扰页面（尤其是验证码 UI）
              try {
                const cb = u ? String(u.searchParams.get("callback") || u.searchParams.get("Callback") || "") : "";
                const cbName = cb || "jsonCallback";
                if (cbName) hookCallbackName(cbName);
              } catch {
                // ignore
              }
            }
          }
        });
        mo.observe(doc.documentElement || doc, { childList: true, subtree: true });
      } catch {
        // ignore
      }
    };

    observeScripts(document, "self");
    try {
      if (window.parent && window.parent !== window) observeScripts(window.parent.document, "parent");
    } catch {}
    try {
      if (window.top && window.top !== window) observeScripts(window.top.document, "top");
    } catch {}

    emit("log", "CAPTCHA_JSONP_HOOK_ARMED", {
      note: "已开始观察 captcha JSONP <script>；只有检测到 script 后才会 hook 对应 callback，避免影响验证码 UI。",
    });
  }

  /**
   * 轻量检查验证码 UI 是否已渲染（用于排障：200 但 UI 不显示）。
   * @returns {void}
   */
  function scanCaptchaUi() {
    if (once.has("captcha:ui_scan")) return;
    once.add("captcha:ui_scan");

    const pickDoc = (doc, via) => {
      if (!doc) return null;
      try {
        /** @type {HTMLInputElement|null} */
        const input =
          doc.querySelector("input[id*='captcha' i],input[name*='captcha' i],input[id*='Captcha' i],input[name*='Captcha' i]") || null;
        /** @type {HTMLImageElement|null} */
        const img = doc.querySelector("img[src*='/CommonAPI/Captcha/' i],img[src*='IPCaptcha' i]") || null;
        const el = input || img;
        const style = el ? doc.defaultView?.getComputedStyle?.(el) : null;
        const vis = style
          ? { display: style.display, visibility: style.visibility, opacity: style.opacity }
          : { display: "", visibility: "", opacity: "" };
        const box = el
          ? // @ts-ignore
            { w: Number(el.offsetWidth || 0), h: Number(el.offsetHeight || 0) }
          : { w: 0, h: 0 };
        return { via, hasInput: Boolean(input), hasImg: Boolean(img), vis, box };
      } catch {
        return { via, hasInput: false, hasImg: false, vis: { display: "", visibility: "", opacity: "" }, box: { w: 0, h: 0 } };
      }
    };

    const out = [];
    out.push(pickDoc(document, "self"));
    try {
      if (window.parent && window.parent !== window) out.push(pickDoc(window.parent.document, "parent"));
    } catch {}
    try {
      if (window.top && window.top !== window) out.push(pickDoc(window.top.document, "top"));
    } catch {}

    emit("warn", "CAPTCHA_UI_SCAN", {
      out: out.filter(Boolean),
      note:
        "用于排障：若 CAPTCHA_IMAGE_REQUESTED=200 但 UI 不显示，看这里是否 hasInput/hasImg 为 false（未渲染）或尺寸为 0（被隐藏/布局问题）。",
    });
  }

  I.onCaptchaVerified = onCaptchaVerified;
  I.installCaptchaJsonpHook = installCaptchaJsonpHook;
  I.scanCaptchaUi = scanCaptchaUi;
})();
