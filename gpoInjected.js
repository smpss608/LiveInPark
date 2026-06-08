/**
 * @file 大型演唱会（老站点）订票页注入脚本（MAIN world）入口。
 * @description
 * - 目标站点：`https://gpoticket.globalinterpark.com/Global/Play/Book/*`
 * - 本文件只负责 boot；实际逻辑拆分在 `chrome-extension/gpo/*.js`
 */

(function () {
  "use strict";

  if (location.hostname !== "gpoticket.globalinterpark.com") return;
  if (!location.pathname.startsWith("/Global/Play/Book/")) return;

  /** @type {any} */
  const I = window.__BTS_GPO_INTERNAL__;
  if (!I || !I.__coreReady) return;

  const once = I.once;
  const store = I.store;
  const emit = I.emit;
  const toUrl = I.toUrl;

  // 兜底：部分关键参数藏在 hidden input；Captcha/Check 可能以 JSONP 方式触发
  // 更積極地呼叫 mergeContextFromDom，確保 ctx 盡早被補齊
  I.mergeContextFromDom?.();
  I.installCaptchaJsonpHook?.();

  I.hookMessages?.();
  I.hookFetch?.();
  I.hookXHR?.();
  I.installPerfObserver?.();
  I.exposeHelpers?.();
  I.installPopupAutoClick?.();

  // 通知 content script 已准备就绪，请求配置推送
  window.postMessage({ __btsInjected: true, type: "BTS_READY_GPO" }, "*");

  // 页面阶段提示（你关心的 5 个节点的“可观测标志”）
  const p = location.pathname.toLowerCase();
  if (p.endsWith("/bookdatetime.asp")) {
    emit("log", "PAGE_DATETIME", {
      node: 1,
      marker: "进入 BookDatetime.asp 即日期选择页",
      canAutomate: "可能。将尝试自动选日期/场次并进入下一步（失败不阻断）。",
    });
    I.mergeContextFromDom?.(); // 在此階段再次補齊 ctx
    I.tryAutoPickDateAndNext?.({ preferredDoc: document });
  } else if (p.endsWith("/bookseat.asp")) {
    emit("log", "PAGE_SEAT", {
      node: 2,
      marker: "进入 BookSeat.asp 即进入验证码/选座入口页（随后会加载 IPCaptcha / BookSeatDetail 等）",
      canAutomate: "验证码必须手动；默认不做验证码前探测（避免影响验证码加载/页面初始化）。",
    });
    I.mergeContextFromDom?.(); // 在此階段再次補齊 ctx
  } else if (p.endsWith("/bookseatdetail.asp")) {
    emit("log", "PAGE_SEAT_DETAIL", {
      node: 3,
      marker: "进入 BookSeatDetail.asp（通常由 Block=RGN000 或具体 Block 触发）",
      canAutomate: "RGN000：验证码通过后输出分区ID列表；具体 Block：快速检查 SeatN（有则随机点并可选自动确认/锁座）。",
    });
    I.mergeContextFromDom?.(); // 在此階段再次補齊 ctx
    I.tryAutoPickSeatOnSeatDetailPage?.();
  } else if (p.endsWith("/bookprice.asp")) {
    emit("log", "PAGE_PRICE", { node: 4, marker: "进入 BookPrice.asp（通常发生在 Blocking 成功后）" });
    I.mergeContextFromDom?.(); // 在此階段再次補齊 ctx
  } else if (p.endsWith("/bookdelivery.asp")) {
    emit("log", "PAGE_DELIVERY", { node: 5, marker: "进入 BookDelivery.asp（下游：个人信息）" });
    I.mergeContextFromDom?.(); // 在此階段再次補齊 ctx
  } else if (p.endsWith("/bookpayment.asp")) {
    emit("log", "PAGE_PAYMENT", { node: 5, marker: "进入 BookPayment.asp（下游：支付/加密字段）" });
    I.mergeContextFromDom?.(); // 在此階段再次補齊 ctx
  } else {
    if (!once.has("page:other")) {
      once.add("page:other");
      emit("log", "PAGE_OTHER", { path: location.pathname });
    }
  }

  // 总览：启动时输出一次当前自动模式与阶段（便于排障）
  if (!once.has("auto:summary")) {
    once.add("auto:summary");
    emit("warn", "AUTO_SUMMARY", {
      autoPilot: store.autoPilot,
      autoStage: store.autoStage,
      note:
        "autoPilot 默认开启：日期页将尝试自动下一步；验证码必须手动；验证码通过后不做全分区扫描（bestBlock），仅在 RGN000 输出分区ID列表；进入具体分区后按 SeatN 判断并尝试自动点座/确认。",
    });
  }
})();
