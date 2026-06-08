/**
 * @file GPO 注入脚本：core（MAIN world）。
 * @description
 * - 初始化共享状态（cfg/ctx/store/once）
 * - 提供通用工具：emit/toUrl/mergeContextFrom/mergeContextFromDom/ensureProbeFrame/URL builder/classify
 *
 * 说明：本项目不使用 import/export；各模块通过 window.__BTS_GPO_INTERNAL__ 共享。
 */

(function () {
  "use strict";

  // 站点硬门禁：避免误注入造成开销
  if (location.hostname !== "gpoticket.globalinterpark.com") return;
  if (!location.pathname.startsWith("/Global/Play/Book/")) return;

  /** @type {any} */
  const I = (window.__BTS_GPO_INTERNAL__ = window.__BTS_GPO_INTERNAL__ || {});
  if (I.__coreReady) return;
  I.__coreReady = true;

  // 用于你在 Console / 日志里快速确认“是否已运行到最新代码”
  I.BTS_GPO_BUILD = String(I.BTS_GPO_BUILD || "gpoInjected@2026-01-16.14");

  /** @type {{ enabled: boolean, delayMs: number, clickJitterMs: number, switchEnabled: boolean, switchIntervalSec: number, switchJitterMs: number, switchTargetBlocks: string }} */
  I.cfg = I.cfg || { enabled: true, delayMs: 200, clickJitterMs: 500, switchEnabled: false, switchIntervalSec: 3, switchJitterMs: 500, switchTargetBlocks: "" };

  /** @type {Set<string>} */
  I.once = I.once || new Set();

  /** @type {Record<string, any>} */
  I.ctx = I.ctx || {};

  /** @type {any} */
  I.store =
    I.store ||
    ({
      captchaVerified: false,
      captchaVerifiedSessionId: "",
      // 分区 ID：会被不同来源增量补齐
      allBlocks: [],
      blocksFromAllBlock: [],
      blocksFromMap: [],
      blockStatsById: new Map(),
      // 默认开启：用户不希望再通过 Console 手动触发
      autoPilot: true,
      // 是否在自动点到 SeatN 后自动调用页面 fnSelect() 进行“确认/锁座”
      autoConfirm: true,
      // 自动化流程阶段标记（仅用于日志与避免重复触发）
      autoStage: "INIT",
      lastAutoError: "",
    });

  // 兼容：如果 store 已存在（例如页面不刷新仅切 frame），补齐新增字段
  if (!Array.isArray(I.store.allBlocks)) I.store.allBlocks = [];
  if (!Array.isArray(I.store.blocksFromAllBlock)) I.store.blocksFromAllBlock = [];
  if (!Array.isArray(I.store.blocksFromMap)) I.store.blocksFromMap = [];
  if (typeof I.store.captchaVerifiedSessionId !== "string") I.store.captchaVerifiedSessionId = "";

  const store = I.store;
  const ctx = I.ctx;

  const CAPTCHA_OK_PREFIX = "bts_gpo_captcha_ok:";

  /**
   * @param {string} sessionId
   * @returns {string}
   */
  function captchaOkKey(sessionId) {
    return `${CAPTCHA_OK_PREFIX}${String(sessionId || "")}`;
  }

  /**
   * 跨 frame 共享“验证码已通过”状态：写入 sessionStorage（同源共享）。
   *
   * @param {string} sessionId
   * @returns {void}
   */
  function markCaptchaVerified(sessionId) {
    const sid = String(sessionId || "");
    if (!sid) return;
    try {
      sessionStorage.setItem(captchaOkKey(sid), String(Date.now()));
    } catch {
      // ignore
    }
  }

  /**
   * 从 sessionStorage 同步 captchaVerified（用于解决“验证码通过发生在另一个 frame，当前 frame 不知道”的问题）。
   *
   * @returns {boolean}
   */
  function syncCaptchaVerifiedFromStorage() {
    const sid = String(ctx.sessionId || "");
    if (!sid) return false;

    // 若 sessionId 切换，先重置本 frame 的状态，避免旧状态误触发自动点座
    if (store.captchaVerifiedSessionId && store.captchaVerifiedSessionId !== sid) {
      store.captchaVerified = false;
      store.captchaVerifiedSessionId = sid;
    }

    let raw = "";
    try {
      raw = String(sessionStorage.getItem(captchaOkKey(sid)) || "");
    } catch {
      raw = "";
    }
    const t = Number(raw || 0);
    if (!Number.isFinite(t) || t <= 0) return false;

    // 30 分钟内有效（避免旧 tab 残留影响）
    if (Date.now() - t > 30 * 60_000) return false;

    store.captchaVerified = true;
    store.captchaVerifiedSessionId = sid;
    return true;
  }

  /** @type {HTMLIFrameElement|null} */
  I.probeIFrame = I.probeIFrame || null;

  /**
   * @returns {Document|null}
   */
  function getSelfDocument() {
    try {
      return document || null;
    } catch {
      return null;
    }
  }

  /**
   * 获取/创建用于“分区探测”的隐藏 iframe。
   *
   * 为什么需要它：
   * - `BookSeatDetail.asp` 是 iframe navigate 请求（`sec-fetch-mode: navigate`）
   * - 某些站点会对 XHR/fetch 返回不同内容，导致 DevTools 里看到“Response Failed to load / 空响应”
   * - 用真实 iframe 导航最贴近页面行为，可最大化一致性
   *
   * @returns {HTMLIFrameElement|null}
   */
  function ensureProbeFrame() {
    // 注意：不要插到 top 文档，避免影响老站点 frameset 的 frame 索引/返回按钮等逻辑。
    const doc = getSelfDocument();
    if (!doc) return null;
    if (I.probeIFrame && doc.contains(I.probeIFrame)) return I.probeIFrame;
    try {
      const el = /** @type {HTMLIFrameElement} */ (doc.createElement("iframe"));
      el.id = "bts_gpo_probe_iframe";
      el.style.position = "fixed";
      el.style.left = "-9999px";
      el.style.top = "-9999px";
      el.style.width = "1px";
      el.style.height = "1px";
      el.style.opacity = "0";
      el.style.pointerEvents = "none";
      el.setAttribute("aria-hidden", "true");
      const mount = doc.body || doc.documentElement;
      mount.appendChild(el);
      I.probeIFrame = el;
      emit("log", "PROBE_IFRAME_READY", { note: "已创建隐藏 iframe，用于分区导航探测。", frame: "self" });
      return el;
    } catch (e) {
      emit("error", "PROBE_IFRAME_CREATE_FAILED", { error: String(e?.message || e) });
      return null;
    }
  }

  /**
   * @param {"log"|"warn"|"error"} level
   * @param {string} event
   * @param {Record<string, any>=} extra
   * @returns {void}
   */
  function emit(level, event, extra) {
    const tagForEvent = (ev) => {
      const e = String(ev || "").toUpperCase();
      if (e.includes("DATETIME") || e.startsWith("AUTO_DATETIME_")) return "DATETIME";
      if (e.startsWith("SEAT")) return "SEAT";
      if (e.includes("CAPTCHA")) return "CAPTCHA";
      if (e.includes("ANALYZE") || e.includes("ALLBLOCK") || e.includes("BLOCKSTATS")) return "ANALYZE";
      if (e.startsWith("AUTO_PILOT_")) return "ANALYZE";
      if (e.includes("AUTO_PICK") || e.includes("AUTO_OPEN_BLOCK") || e.includes("AUTO_CONFIRM") || e.includes("SEAT_")) return "SEAT";
      if (e.startsWith("PROBE_")) return "PROBE";
      if (e.startsWith("CTX_")) return "CTX";
      if (e === "CFG") return "CFG";
      if (e.startsWith("NET_") || e.includes("RESOURCE_SEEN") || e === "BOOKINFOXML" || e === "BOOKINFO_POST") return "NET";
      if (e.startsWith("PAGE_") || e.endsWith("_ENTER")) return "FLOW";
      return "OTHER";
    };

    const tag = tagForEvent(event);
    const payload = {
      site: "GPO",
      build: I.BTS_GPO_BUILD,
      tag,
      event,
      href: location.href,
      at: Date.now(),
      ctx: { ...(I.ctx || {}) },
      extra: extra ?? null,
    };
    // eslint-disable-next-line no-console
    console[level === "error" ? "error" : level === "warn" ? "warn" : "log"](`[BTS-GPO][${tag}] ${event}`, payload);

    // 同步到页面右下角的终端悬浮窗
    if (typeof I.logToOverlay === "function") {
      const msg = extra?.note || event;
      I.logToOverlay(msg, level);
    }

    try {
      window.postMessage({ __btsInjected: true, type: "BTS_GPO_EVENT", payload }, "*");
    } catch {
      // ignore
    }
  }

  /**
   * @param {string} url
   * @returns {URL|null}
   */
  function toUrl(url) {
    try {
      return new URL(url, location.href);
    } catch {
      return null;
    }
  }

  /**
   * 从 URL/query 或表单字段中尽可能提取上下文（用于后续“构造跳转/模拟点击”）。
   *
   * @param {URL|null} u
   * @param {string=} bodyText
   * @returns {void}
   */
  function mergeContextFrom(u, bodyText) {
    emit("log", "DEBUG_MERGE_CTX_START", { url: u?.toString() || "N/A", bodyTextLen: bodyText?.length || 0, ctxBefore: { ...I.ctx } });
    if (u) {
      const q = u.searchParams;
      if (q.get("GoodsCode")) ctx.goodsCode = q.get("GoodsCode") || ctx.goodsCode;
      if (q.get("PlaceCode")) ctx.placeCode = q.get("PlaceCode") || ctx.placeCode;
      if (q.get("PlayDate")) ctx.playDate = q.get("PlayDate") || ctx.playDate;
      if (q.get("PlaySeq")) ctx.playSeq = q.get("PlaySeq") || ctx.playSeq;
      if (q.get("SessionId") || q.get("SessionID")) ctx.sessionId = (q.get("SessionId") || q.get("SessionID") || "") || ctx.sessionId;
      if (q.get("LanguageType")) ctx.languageType = q.get("LanguageType") || ctx.languageType;
      if (q.get("MemBizCode")) ctx.memBizCode = q.get("MemBizCode") || ctx.memBizCode;
      if (q.get("BizCode")) ctx.bizCode = q.get("BizCode") || ctx.bizCode;
      if (q.get("GoodsBizCode")) ctx.goodsBizCode = q.get("GoodsBizCode") || ctx.goodsBizCode;

      // Captcha/Check 的 JSONP 参数名常是 p1/p2/p3：
      // - p2: SessionId
      // - p3: GoodsCode
      if (q.get("p2") && !ctx.sessionId) ctx.sessionId = q.get("p2") || ctx.sessionId;
      if (q.get("p3") && !ctx.goodsCode) ctx.goodsCode = q.get("p3") || ctx.goodsCode;
    }

    // application/x-www-form-urlencoded
    if (bodyText && typeof bodyText === "string" && bodyText.includes("=")) {
      try {
        const params = new URLSearchParams(bodyText);
        if (params.get("GoodsCode")) ctx.goodsCode = params.get("GoodsCode") || ctx.goodsCode;
        if (params.get("PlaceCode")) ctx.placeCode = params.get("PlaceCode") || ctx.placeCode;
        if (params.get("PlayDate")) ctx.playDate = params.get("PlayDate") || ctx.playDate;
        if (params.get("PlaySeq")) ctx.playSeq = params.get("PlaySeq") || ctx.playSeq;
        if (params.get("SessionId") || params.get("SessionID")) {
          ctx.sessionId = (params.get("SessionId") || params.get("SessionID") || "") || ctx.sessionId;
        }
        if (params.get("LanguageType")) ctx.languageType = params.get("LanguageType") || ctx.languageType;
        if (params.get("MemBizCode")) ctx.memBizCode = params.get("MemBizCode") || ctx.memBizCode;
        if (params.get("BizCode")) ctx.bizCode = params.get("BizCode") || ctx.bizCode;
        if (params.get("GoodsBizCode")) ctx.goodsBizCode = params.get("GoodsBizCode") || ctx.goodsBizCode;
      } catch {
        // ignore
      }
    }
    emit("log", "DEBUG_MERGE_CTX_END", { ctxAfter: { ...I.ctx } });

    // 若其他 frame 已通过验证码，尽量同步到当前 frame（依赖 sessionId）
    syncCaptchaVerifiedFromStorage();
  }

  /**
   * 尽力从 DOM 的 hidden input 中补齐 ctx。
   *
   * @returns {void}
   */
  function mergeContextFromDom() {
    emit("log", "DEBUG_MERGE_CTX_DOM_START", { ctxBefore: { ...I.ctx } });
    const tryDoc = (doc, via) => {
      if (!doc) return;

      const pick = (key) => {
        try {
          const sel = [
            `input[name='${key}']`,
            `input#${key}`,
            `select[name='${key}']`,
            `select#${key}`,
            `textarea[name='${key}']`,
            `textarea#${key}`,
          ];
          for (const s of sel) {
            const el = doc.querySelector(s);
            if (!el) continue;
            // @ts-ignore
            const v = "value" in el ? String(el.value || "").trim() : "";
            if (v) return v;
          }
        } catch {
          // ignore
        }
        return "";
      };

      const got = {
        goodsCode: pick("GoodsCode") || pick("Goods_Code"),
        placeCode: pick("PlaceCode") || pick("Place_Code"),
        playDate: pick("PlayDate"),
        playSeq: pick("PlaySeq"),
        sessionId: pick("SessionId") || pick("SessionID"),
        languageType: pick("LanguageType"),
        memBizCode: pick("MemBizCode"),
        bizCode: pick("BizCode"),
        goodsBizCode: pick("GoodsBizCode"),
      };

      let changed = false;
      for (const k of Object.keys(got)) {
        const v = got[k];
        if (!v) continue;
        if (!ctx[k]) {
          ctx[k] = v;
          changed = true;
        }
      }
      if (changed) emit("log", "CTX_MERGED_FROM_DOM", { via, got, ctx: { ...ctx } });

      syncCaptchaVerifiedFromStorage();
    };

    tryDoc(document, "self");
    try {
      if (window.parent && window.parent !== window) tryDoc(window.parent.document, "parent");
    } catch {}
    try {
      if (window.top && window.top !== window) tryDoc(window.top.document, "top");
    } catch {}
    emit("log", "DEBUG_MERGE_CTX_DOM_END", { ctxAfter: { ...I.ctx } });
  }

  /**
   * @param {string} flag
   * @returns {string}
   */
  function normalizeFlag(flag) {
    return String(flag || "").trim();
  }

  /**
   * @param {string} flag
   * @returns {string|null}
   */
  function buildBookInfoXmlUrl(flag) {
    const ctx = I.ctx;
    const f = normalizeFlag(flag);
    if (!f) return null;
    if (!ctx.goodsCode || !ctx.placeCode || !ctx.playSeq) return null;
    const base = "https://gpoticket.globalinterpark.com/Global/Play/Book/Lib/BookInfoXml.asp";
    const p = new URLSearchParams();
    p.set("Flag", f);
    p.set("GoodsCode", String(ctx.goodsCode || ""));
    p.set("PlaceCode", String(ctx.placeCode || ""));
    if (ctx.languageType) p.set("LanguageType", String(ctx.languageType || ""));
    if (ctx.memBizCode) p.set("MemBizCode", String(ctx.memBizCode || ""));
    p.set("PlaySeq", String(ctx.playSeq || ""));
    p.set("Tiki", "N");
    p.set("TmgsOrNot", "D2003");
    if (ctx.sessionId) p.set("SessionId", String(ctx.sessionId || ""));

    // 贴近站点行为：AllBlock 通常不需要/不接受额外参数（例如 PlayDate/BizCode/GoodsBizCode）
    // 过度拼参可能导致返回空数据集（表现为 ALLBLOCK_EMPTY）。
    if (String(f || "").toLowerCase() !== "allblock") {
      if (ctx.bizCode) p.set("BizCode", String(ctx.bizCode || ""));
      if (ctx.playDate) p.set("PlayDate", String(ctx.playDate || ""));
      if (ctx.goodsBizCode) p.set("GoodsBizCode", String(ctx.goodsBizCode || ""));
    }
    return `${base}?${p.toString()}`;
  }

  /**
   * @param {string|number} block
   * @returns {string|null}
   */
  function buildSeatDetailUrl(block) {
    const ctx = I.ctx;
    const b = String(block || "");
    if (!b) {
      emit("error", "DEBUG_BUILD_URL_FAIL", { reason: "Block is null/empty", ctx: { ...ctx } });
      return null;
    }
    if (!ctx.goodsCode || !ctx.placeCode || !ctx.playSeq || !ctx.sessionId) {
      emit("error", "DEBUG_BUILD_URL_FAIL", { reason: "Missing essential ctx parameters", ctx: { ...ctx }, required: { goodsCode: ctx.goodsCode, placeCode: ctx.placeCode, playSeq: ctx.playSeq, sessionId: ctx.sessionId } });
      return null;
    }
    const base = "https://gpoticket.globalinterpark.com/Global/Play/Book/BookSeatDetail.asp";
    const p = new URLSearchParams();
    p.set("GoodsCode", String(ctx.goodsCode || ""));
    p.set("PlaceCode", String(ctx.placeCode || ""));
    if (ctx.languageType) p.set("LanguageType", String(ctx.languageType || ""));
    if (ctx.memBizCode) p.set("MemBizCode", String(ctx.memBizCode || ""));
    p.set("PlaySeq", String(ctx.playSeq || ""));
    p.set("SeatGrade", "");
    p.set("Block", b);
    p.set("TmgsOrNot", "D2003");
    p.set("LocOfImage", "");
    p.set("Tiki", "N");
    p.set("UILock", "Y");
    p.set("SessionId", String(ctx.sessionId || ""));
    if (ctx.bizCode) p.set("BizCode", String(ctx.bizCode || ""));
    if (ctx.goodsBizCode) p.set("GoodsBizCode", String(ctx.goodsBizCode || ""));
    p.set("GlobalSportsYN", "N");
    p.set("SeatCheckCnt", "0");
    p.set("InterlockingGoods", "");
    return `${base}?${p.toString()}`;
  }

  /**
   * @param {string} url
   * @returns {null|"BookInfoXml"|"CaptchaImage"|"CaptchaCheck"|"BookSeatDetail"|"BookInfo"|"BookPrice"|"BookDelivery"|"BookEncrypt"|"BookPayment"}
   */
  function classify(url) {
    const u = toUrl(url);
    if (!u) return null;
    const p = (u.pathname || "").toLowerCase();
    if (p.endsWith("/global/play/book/lib/bookinfoxml.asp")) return "BookInfoXml";
    if (p.includes("/commonapi/captcha/ipcaptcha")) return "CaptchaImage";
    if (p.includes("/commonapi/captcha/check")) return "CaptchaCheck";
    if (p.endsWith("/global/play/book/bookseatdetail.asp")) return "BookSeatDetail";
    if (p.endsWith("/global/play/book/lib/bookinfo.asp")) return "BookInfo";
    if (p.endsWith("/global/play/book/bookprice.asp")) return "BookPrice";
    if (p.endsWith("/global/play/book/bookdelivery.asp")) return "BookDelivery";
    if (p.endsWith("/global/play/book/lib/bookencrypt.asp")) return "BookEncrypt";
    if (p.endsWith("/global/play/book/bookpayment.asp")) return "BookPayment";
    return null;
  }

  I.getSelfDocument = getSelfDocument;
  I.ensureProbeFrame = ensureProbeFrame;
  I.emit = emit;
  I.toUrl = toUrl;
  I.mergeContextFrom = mergeContextFrom;
  I.mergeContextFromDom = mergeContextFromDom;
  I.markCaptchaVerified = markCaptchaVerified;
  I.syncCaptchaVerifiedFromStorage = syncCaptchaVerifiedFromStorage;
  I.buildBookInfoXmlUrl = buildBookInfoXmlUrl;
  I.buildSeatDetailUrl = buildSeatDetailUrl;
  I.classify = classify;
})();
