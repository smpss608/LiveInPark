/**
 * @file onestop 注入脚本：消息桥接（接收 content script 指令）（MAIN world）。
 */

(function () {
  "use strict";

  /** @type {any} */
  const I = window.__BTS_ONESTOP_INTERNAL__;
  if (!I || !I.__coreReady) return;
  if (I.__messagesReady) return;
  I.__messagesReady = true;

  const cfg = I.cfg;
  const postLog = I.postLog;

  /**
   * 接收来自 content script 的配置与执行指令。
   * @returns {void}
   */
  function hookMessages() {
    if (I.__hookMessagesInstalled) return;
    I.__hookMessagesInstalled = true;

    window.addEventListener(
      "message",
      (ev) => {
        const data = ev.data;
        if (!data || data.__btsExt !== true) return;

        if (data.type === "BTS_CFG" && data.config) {
          const nextCfg = {
            enabled: Boolean(data.config.enabled),
            delayMs: typeof I.clampDelayMs === "function" ? I.clampDelayMs(data.config.delayMs) : 200,
            clickJitterMs: typeof I.clampDelayMs === "function" ? I.clampDelayMs(data.config.clickJitterMs) : 500,
            switchEnabled: Boolean(data.config.switchEnabled),
            switchIntervalSec: Number.isFinite(Number(data.config.switchIntervalSec)) ? Math.max(1, Math.min(60, Number(data.config.switchIntervalSec))) : 3,
            switchJitterMs: typeof I.clampDelayMs === "function" ? I.clampDelayMs(data.config.switchJitterMs) : 500,
            switchTargetBlocks: typeof data.config.switchTargetBlocks === "string" ? data.config.switchTargetBlocks : "",
            pollIntervalMs: Number.isFinite(Number(data.config.pollIntervalMs)) ? Math.max(100, Number(data.config.pollIntervalMs)) : 300,
            clickCooldownMs: Number.isFinite(Number(data.config.clickCooldownMs)) ? Math.max(100, Number(data.config.clickCooldownMs)) : 500,
            confirmationDelayMs: Number.isFinite(Number(data.config.confirmationDelayMs)) ? Math.max(0, Number(data.config.confirmationDelayMs)) : 100,
          };
          const fp = JSON.stringify(nextCfg);
          Object.assign(cfg, nextCfg);

          window.postMessage({ __btsInjected: true, type: "BTS_CFG_ACK", cfg: nextCfg }, "*");

          if (fp !== I.lastCfgFingerprint) {
            I.lastCfgFingerprint = fp;
            postLog("log", "Config updated in injected.", nextCfg);
          }
          return;
        }

        if (data.type === "BTS_TRY_UI_SELECT") {
          const seatInfoId = String(data.seatInfoId || "");
          const ok = typeof I.trySyncUiByClick === "function" ? I.trySyncUiByClick(seatInfoId) : false;
          window.postMessage({ __btsInjected: true, type: "BTS_UI_SELECT_RESULT", ok, seatInfoId }, "*");
          return;
        }

        if (data.type === "BTS_DO_PRESELECT") {
          if (!cfg.enabled) return;
          if (I.preselectStarted) return;
          const candidate = data.candidate;
          if (!candidate || !candidate.seatInfoId || !candidate.blockKey) return;

          I.preselectStarted = true;
          const delayMs = typeof I.clampDelayMs === "function" ? I.clampDelayMs(data.delayMs ?? cfg.delayMs) : 200;
          postLog("log", "Preselect command received.", { delayMs, candidate });

          window.setTimeout(() => {
            const seatInfoId = String(candidate.seatInfoId);
            const blockKey = String(candidate.blockKey);

            const wait = typeof I.waitForSessionId === "function" ? I.waitForSessionId(3000) : Promise.resolve(null);
            wait
              .then((sid) => {
                if (!sid) {
                  return { ok: false, error: "Missing sessionId after wait (3s). session-check might be blocked or not executed." };
                }
                if (typeof I.doPreselect !== "function") return { ok: false, error: "doPreselect is not ready." };
                return I.doPreselect(seatInfoId, blockKey, sid).finally(() => {
                  I.pendingSessionId = null;
                });
              })
              .then((r) => {
                window.postMessage({ __btsInjected: true, type: "BTS_PRESELECT_RESULT", ...r }, "*");
              })
              .catch((e) => {
                window.postMessage({ __btsInjected: true, type: "BTS_PRESELECT_RESULT", ok: false, error: String(e?.message || e) }, "*");
              });
          }, delayMs);
        }
      },
      false,
    );
  }

  I.hookMessages = hookMessages;
})();

