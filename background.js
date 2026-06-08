/**
 * @file MV3 Service Worker。
 * @description
 * 使用 chrome.scripting.registerContentScripts 在 document_start 注入（仅当 enabled=true）：
 * - `injected.js`：MAIN world（hook 页面自身 fetch/XHR）
 * - `contentScript.js`：ISOLATED world（桥接配置/日志）
 *
 * 设计原因：
 * - 避免通过 DOM <script src="chrome-extension://..."> 注入时被页面 CSP 阻断
 * - 避免 web_accessible_resources 的 match pattern / 资源暴露问题
 */

/* global chrome */

importScripts("push/channels/feishu.js", "push/channels/discord.js", "push/hub.js");

const SCRIPT_ID_INJECTED = "bts_seat_injected_main";
const SCRIPT_ID_GPO_INJECTED = "bts_gpo_injected_main";
const SCRIPT_ID_BRIDGE = "bts_seat_bridge_isolated";

/**
 * @typedef {{ enabled: boolean, delayMs: number }} ExtensionConfig
 */

/** @type {ExtensionConfig} */
const DEFAULT_CONFIG = Object.freeze({ enabled: true, delayMs: 200 });

/**
 * 用于避免 applyEnabledState 并发导致 registerContentScripts 竞态（Duplicate script ID）。
 * @type {Promise<void>}
 */
let applyQueue = Promise.resolve();

/**
 * @param {boolean} enabled
 * @returns {Promise<void>}
 */
async function setBadge(enabled) {
  try {
    await chrome.action.setBadgeBackgroundColor({ color: enabled ? "#16a34a" : "#6b7280" });
    await chrome.action.setBadgeText({ text: enabled ? "ON" : "OFF" });
  } catch {
    // ignore
  }
}

/**
 * @returns {Promise<ExtensionConfig>}
 */
async function loadConfig() {
  const cfg = await chrome.storage.sync.get(["enabled", "delayMs"]);
  const enabled = typeof cfg.enabled === "boolean" ? cfg.enabled : DEFAULT_CONFIG.enabled;
  const delayMs = Number.isFinite(Number(cfg.delayMs)) ? Math.max(0, Math.min(60_000, Math.floor(Number(cfg.delayMs)))) : DEFAULT_CONFIG.delayMs;
  return { enabled, delayMs };
}

/**
 * @returns {Promise<void>}
 */
async function registerBridge() {
  const def = {
    id: SCRIPT_ID_BRIDGE,
    matches: ["<all_urls>"],
    js: ["contentScript.js"],
    runAt: "document_start",
    world: "ISOLATED",
    allFrames: true,
  };
  try {
    await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID_BRIDGE] });
  } catch { /* ignore */ }
  await chrome.scripting.registerContentScripts([def]);
}

/**
 * @returns {Promise<void>}
 */
async function registerInjectedScripts() {
  /** @type {chrome.scripting.RegisteredContentScript[]} */
  const defs = [
    {
      id: SCRIPT_ID_INJECTED,
      matches: ["https://tickets.interpark.com/onestop*"],
      js: ["onestop/core.js", "onestop/hooks.js", "onestop/messages.js", "injected.js"],
      runAt: "document_start",
      world: "MAIN",
      allFrames: true,
    },
    {
      id: SCRIPT_ID_GPO_INJECTED,
      matches: ["https://gpoticket.globalinterpark.com/Global/Play/Book/Book*.asp*"],
      js: [
        "gpo/core.js",
        "gpo/analyze.js",
        "gpo/seat.js",
        "gpo/captcha.js",
        "gpo/datetime.js",
        "gpo/hooks.js",
        "gpo/helpers.js",
        "gpoInjected.js",
      ],
      runAt: "document_start",
      world: "MAIN",
      allFrames: true,
    },
  ];

  try {
    await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID_INJECTED, SCRIPT_ID_GPO_INJECTED] });
  } catch { /* ignore */ }
  await chrome.scripting.registerContentScripts(defs);
}

/**
 * @returns {Promise<void>}
 */
async function unregisterInjectedScripts() {
  try {
    await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID_INJECTED, SCRIPT_ID_GPO_INJECTED] });
  } catch {
    // ignore
  }
}

/**
 * 开关语义：
 * - enabled=true：注入并监听
 * - enabled=false：不注入、不监听
 *
 * @returns {Promise<void>}
 */
async function applyEnabledState() {
  const cfg = await loadConfig();
  await setBadge(cfg.enabled);

  // eslint-disable-next-line no-console
  console.log("[BTS-SW] applyEnabledState", cfg);

  // Bridge (UI) 始终注册
  await registerBridge();

  if (cfg.enabled) await registerInjectedScripts();
  else await unregisterInjectedScripts();
}

/**
 * 串行化 apply，避免并发。
 * @returns {void}
 */
function queueApplyEnabledState() {
  applyQueue = applyQueue
    .then(() => applyEnabledState())
    .catch((e) => {
      // eslint-disable-next-line no-console
      console.error("[BTS-SW] applyEnabledState failed", e);
    });
}

chrome.runtime.onInstalled.addListener(() => {
  // 首次安装/更新/重新加载：只在未初始化时写默认值，避免触发额外 onChanged 导致并发 apply
  void chrome.storage.sync.get(["enabled", "delayMs"]).then((cfg) => {
    /** @type {Record<string, any>} */
    const patch = {};
    if (typeof cfg.enabled !== "boolean") patch.enabled = DEFAULT_CONFIG.enabled;
    if (!Number.isFinite(Number(cfg.delayMs))) patch.delayMs = DEFAULT_CONFIG.delayMs;
    const p = Object.keys(patch).length > 0 ? chrome.storage.sync.set(patch) : Promise.resolve();
    void p.then(() => queueApplyEnabledState());
  });
});

chrome.runtime.onStartup.addListener(() => {
  queueApplyEnabledState();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "sync") return;
  if (changes.enabled || changes.delayMs) queueApplyEnabledState();
});

// 保险：扩展被“重新加载”后，service worker 启动时也应用一次开关状态
queueApplyEnabledState();

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg !== "object") return;

  if (msg.type === "BTS_PUSH_QUEUE_DONE") {
    void self.BTS_PUSH.hub
      .sendQueueDone()
      .then((r) => sendResponse({ ok: Boolean(r && r.ok), results: (r && r.results) || {} }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }

  if (msg.type === "BTS_PUSH_TEST") {
    const channel = String(msg.channel || "");
    const webhookUrl = String(msg.webhookUrl || "");
    void self.BTS_PUSH.hub
      .sendTest(channel === "feishu" ? "feishu" : "discord", webhookUrl)
      .then((r) => sendResponse({ ok: Boolean(r && r.ok), results: (r && r.results) || {} }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
});
