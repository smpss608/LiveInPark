/**
 * @file onestop 注入脚本：core（MAIN world）。
 * @description
 * - 初始化共享状态（cfg/缓存/标志位）
 * - 提供 postLog
 *
 * 说明：不使用 import/export；各模块通过 window.__BTS_ONESTOP_INTERNAL__ 共享。
 */

(function () {
  "use strict";

  /** @type {any} */
  const I = (window.__BTS_ONESTOP_INTERNAL__ = window.__BTS_ONESTOP_INTERNAL__ || {});
  if (I.__coreReady) return;
  I.__coreReady = true;

  /** @type {{ enabled: boolean, delayMs: number, clickJitterMs: number, switchEnabled: boolean, switchIntervalSec: number, switchJitterMs: number, switchTargetBlocks: string, pollIntervalMs: number, clickCooldownMs: number, confirmationDelayMs: number }} */
  I.cfg = I.cfg || {
    enabled: true,
    delayMs: 100,
    clickJitterMs: 200,
    switchEnabled: false,
    switchIntervalSec: 3,
    switchJitterMs: 500,
    switchTargetBlocks: "",
    pollIntervalMs: 300,
    clickCooldownMs: 500,
    confirmationDelayMs: 100,
  };

  I.preselectStarted = Boolean(I.preselectStarted);
  I.pendingSessionId = typeof I.pendingSessionId === "string" ? I.pendingSessionId : null;

  /** @type {Record<string, string>} */
  I.lastHeaders = I.lastHeaders || Object.create(null);

  I.hooksInstalled = Boolean(I.hooksInstalled);
  I.wsTapInstalled = Boolean(I.wsTapInstalled);

  /** @type {Set<string>} */
  I.debugOnce = I.debugOnce || new Set();
  I.lastCfgFingerprint = typeof I.lastCfgFingerprint === "string" ? I.lastCfgFingerprint : "";

  /** @type {Map<string, { posLeft: number, posTop: number }>} */
  I.seatPos = I.seatPos || new Map();

  /** @type {BroadcastChannel|null} */
  I.uiBc = I.uiBc || null;
  /** @type {Set<string>} */
  I.uiSyncedSeatIds = I.uiSyncedSeatIds || new Set();

  /**
   * @param {string} level
   * @param {string} message
   * @param {Record<string, any>=} extra
   */
  function postLog(level, message, extra) {
    window.postMessage({ __btsInjected: true, type: "BTS_LOG", level, message, extra: extra ?? null }, "*");
  }

  I.postLog = postLog;
})();

