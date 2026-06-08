/**
 * @file 页面主世界注入脚本（onestop）（MAIN world）入口。
 * @description
 * - 目标站点：`https://tickets.interpark.com/onestop*`
 * - 本文件只负责 boot；实际逻辑拆分在 `chrome-extension/onestop/*.js`
 */

(function () {
  "use strict";

  /** @type {any} */
  const I = window.__BTS_ONESTOP_INTERNAL__;
  if (!I || !I.__coreReady) return;

  // init
  I.hookMessages?.();
  I.installUrlWatcher?.();
  I.ensureHooks?.();
  I.installPopupAutoClick?.();
})();

