/**
 * @file 仅在选座页运行的 content script。
 */

/* global chrome */

/**
 * @typedef {Object} ExtensionConfig
 * @property {boolean} enabled
 * @property {number} delayMs
 * @property {number} clickJitterMs
 * @property {number} pollIntervalMs
 * @property {number} clickCooldownMs
 * @property {number} confirmationDelayMs
 * @property {boolean} switchEnabled
 * @property {number} switchIntervalSec
 * @property {number} switchJitterMs
 * @property {string} switchTargetBlocks
 * @property {boolean} pushFeishuEnabled
 * @property {string} pushFeishuWebhookUrl
 * @property {boolean} pushDiscordEnabled
 * @property {string} pushDiscordWebhookUrl
 */

/** @type {ExtensionConfig} */
const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  delayMs: 200,          // 選座點擊延時
  clickJitterMs: 500,    // 選座點擊隨機延時
  pollIntervalMs: 1000,  // 輪詢間隔
  clickCooldownMs: 3000, // 點擊冷卻
  confirmationDelayMs: 500, // 鎖座確認延時
  switchEnabled: false,
  switchIntervalSec: 3,
  switchJitterMs: 500,
  switchTargetBlocks: "",
  pushFeishuEnabled: false,
  pushFeishuWebhookUrl: "",
  pushDiscordEnabled: false,
  pushDiscordWebhookUrl: "",
});

const CONFIG_KEYS = Object.keys(DEFAULT_CONFIG);

let currentConfig = { ...DEFAULT_CONFIG };

function toMs(value, def) {
  const n = Number(value);
  if (!Number.isFinite(n)) return def;
  return Math.max(0, Math.min(60_000, Math.floor(n)));
}

async function loadConfig() {
  const cfg = await chrome.storage.sync.get(CONFIG_KEYS);
  const out = { ...DEFAULT_CONFIG };
  for (const key of CONFIG_KEYS) {
    if (typeof DEFAULT_CONFIG[key] === "boolean") {
      out[key] = typeof cfg[key] === "boolean" ? cfg[key] : DEFAULT_CONFIG[key];
    } else if (typeof DEFAULT_CONFIG[key] === "number") {
      out[key] = typeof cfg[key] === "number" ? cfg[key] : DEFAULT_CONFIG[key];
    } else {
      out[key] = typeof cfg[key] === "string" ? cfg[key] : DEFAULT_CONFIG[key];
    }
  }
  return out;
}

function pushConfigToInjected(isOnestopHost, isGpoHost) {
  if (isOnestopHost) {
    window.postMessage({ __btsExt: true, type: "BTS_CFG", config: currentConfig }, "*");
  } else if (isGpoHost) {
    window.postMessage({ __btsExt: true, type: "BTS_CFG_GPO", config: currentConfig }, "*");
  }
}

function initSettingsUI() {
  const mountUI = () => {
    if (document.getElementById("bts-settings-container")) return;

    const mountPoint = document.body || document.documentElement;
    if (!mountPoint) return;

    const container = document.createElement("div");
    container.id = "bts-settings-container";
    container.style.cssText = "all: initial; position: fixed; bottom: 0; right: 0; z-index: 2147483647;";

    const shadow = container.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      #btn-toggle {
        position: fixed;
        bottom: 80px;
        right: 20px;
        z-index: 2147483647;
        width: 44px;
        height: 44px;
        border-radius: 22px;
        background: #2563eb;
        color: white;
        border: none;
        cursor: pointer;
        box-shadow: 0 2px 12px rgba(0,0,0,0.4);
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 24px;
        transition: transform 0.2s;
      }
      #btn-toggle:hover { transform: scale(1.1); }
      #panel {
        position: fixed;
        bottom: 135px;
        right: 20px;
        width: 320px;
        max-height: 70vh;
        overflow-y: auto;
        background: #fff;
        color: #1f2937;
        border: 1px solid #e5e7eb;
        border-radius: 12px;
        box-shadow: 0 10px 25px rgba(0,0,0,0.2);
        z-index: 2147483646;
        padding: 16px;
        display: none;
        font-family: system-ui, -apple-system, sans-serif;
        font-size: 13px;
      }
      #panel.show { display: block; }
      .section-title { font-weight: 700; margin-bottom: 12px; font-size: 14px; color: #111; border-bottom: 1px solid #eee; padding-bottom: 4px; }
      .row { margin-bottom: 12px; display: flex; flex-direction: column; gap: 4px; }
      .row-inline { flex-direction: row; align-items: center; justify-content: space-between; }
      .label { font-weight: 600; color: #374151; }
      .hint { font-size: 11px; color: #6b7280; }
      input[type="number"], input[type="text"], input[type="url"] {
        padding: 6px 8px;
        border: 1px solid #d1d5db;
        border-radius: 6px;
        outline: none;
        width: 100%;
        box-sizing: border-box;
      }
      input:focus { border-color: #2563eb; ring: 2px #bfdbfe; }
      .checkbox-wrap { display: flex; align-items: center; gap: 8px; cursor: pointer; }
      input[type="checkbox"] { width: 16px; height: 16px; cursor: pointer; }
      .flex-group { display: flex; align-items: center; gap: 6px; }
      .test-btn { cursor: pointer; padding: 4px 8px; background: #eee; border: none; border-radius: 4px; }
    `;

    const panel = document.createElement("div");
    panel.id = "panel";
    panel.innerHTML = `
      <div class="section-title">插件即時設定</div>
      
      <div class="row row-inline">
        <label class="checkbox-wrap"><input type="checkbox" data-key="enabled"> <span class="label">總開關</span></label>
      </div>

      <div class="row">
        <div class="label">選座點擊延時 (ms)</div>
        <div class="flex-group">
          <input type="number" data-key="delayMs" style="width: 80px;">
          <span class="hint">+</span>
          <input type="number" data-key="clickJitterMs" style="width: 80px;">
          <span class="hint">隨機</span>
        </div>
      </div>

      <div class="row">
        <div class="label">鎖座確認延時 (ms)</div>
        <input type="number" data-key="confirmationDelayMs" style="width: 80px;">
      </div>

      <div class="row">
        <label class="checkbox-wrap"><input type="checkbox" data-key="switchEnabled"> <span class="label">自動換區</span></label>
        <div class="flex-group" style="margin-top:4px">
          <input type="number" data-key="switchIntervalSec" style="width: 60px;">
          <span class="hint">秒 +</span>
          <input type="number" data-key="switchJitterMs" style="width: 70px;">
          <span class="hint">ms隨機</span>
        </div>
      </div>

      <div class="row">
        <div class="label">輪詢間隔 (ms)</div>
        <input type="number" data-key="pollIntervalMs" style="width: 80px;">
      </div>
      <div class="row">
        <div class="label">點擊冷卻 (ms)</div>
        <input type="number" data-key="clickCooldownMs" style="width: 80px;">
      </div>

      <div class="row">
        <div class="label">指定區域 ID</div>
        <input type="text" data-key="switchTargetBlocks" placeholder="RGN001, RGN002...">
        <div class="hint">留空則循環全區域</div>
      </div>

      <div class="section-title" style="margin-top:16px">消息推送 (Webhook)</div>
      
      <div class="row">
        <label class="checkbox-wrap"><input type="checkbox" data-key="pushFeishuEnabled"> <span class="label">飛書 (Feishu)</span></label>
        <input type="url" data-key="pushFeishuWebhookUrl" placeholder="https://...">
        <button class="test-btn" data-channel="feishu">測試</button>
      </div>

      <div class="row">
        <label class="checkbox-wrap"><input type="checkbox" data-key="pushDiscordEnabled"> <span class="label">Discord</span></label>
        <input type="url" data-key="pushDiscordWebhookUrl" placeholder="https://...">
        <button class="test-btn" data-channel="discord">測試</button>
      </div>
    `;

    const toggleBtn = document.createElement("button");
    toggleBtn.id = "btn-toggle";
    toggleBtn.innerHTML = "⚙️";
    toggleBtn.title = "插件設定";
    toggleBtn.addEventListener("click", () => panel.classList.toggle("show"));

    panel.addEventListener("click", async (ev) => {
      const btn = /** @type {HTMLButtonElement} */ (ev.target);
      if (!btn.classList.contains("test-btn")) return;
      const channel = btn.getAttribute("data-channel");
      const url = channel === "feishu" ? panel.querySelector('[data-key="pushFeishuWebhookUrl"]').value : panel.querySelector('[data-key="pushDiscordWebhookUrl"]').value;
      if (!url.trim()) { window.alert("請先輸入 Webhook URL"); return; }
      btn.disabled = true; btn.textContent = "發送中...";
      try {
        const resp = await chrome.runtime.sendMessage({ type: "BTS_PUSH_TEST", channel, webhookUrl: url });
        if (resp && resp.ok) window.alert("發送成功。");
        else window.alert("發送失敗: " + (resp?.error || "未知錯誤"));
      } catch (e) {
        console.warn("[BTS-UI] Failed to send test (context likely invalidated):", e);
        window.alert("請求失敗 (插件可能已更新，請重新整理頁面): " + String(e));
      }
      finally { btn.disabled = false; btn.textContent = "測試"; }
    });

    const updateUI = (cfg) => {
      panel.querySelectorAll("[data-key]").forEach((el) => {
        const key = el.getAttribute("data-key");
        const val = cfg[key];
        if (el instanceof HTMLInputElement) {
          if (el.type === "checkbox") el.checked = Boolean(val);
          else el.value = String(val ?? "");
        }
      });
    };

    panel.addEventListener("change", (ev) => {
      const el = /** @type {HTMLInputElement} */ (ev.target);
      const key = el.getAttribute("data-key");
      if (!key) return;
      const val = el.type === "checkbox" ? el.checked : el.type === "number" ? Number(el.value) : el.value.trim();
      try {
        chrome.storage.sync.set({ [key]: val });
      } catch (e) {
        console.warn("[BTS-UI] Failed to save setting (context likely invalidated):", e);
      }
    });

    shadow.appendChild(style);
    shadow.appendChild(toggleBtn);
    shadow.appendChild(panel);
    mountPoint.appendChild(container);

    updateUI(currentConfig);
  };

  const mountWithRetry = () => {
    if (document.body || document.documentElement) mountUI();
    else requestAnimationFrame(mountWithRetry);
  };
  mountWithRetry();
}

function initTerminalUI() {
  const mountUI = () => {
    if (document.getElementById("bts-terminal-container")) return;

    const mountPoint = document.body || document.documentElement;
    if (!mountPoint) return;

    const container = document.createElement("div");
    container.id = "bts-terminal-container";
    container.style.cssText = "all: initial;";

    const shadow = container.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      #terminal-wrap {
        position: fixed;
        bottom: 10px;
        left: 10px;
        z-index: 2147483640;
        display: none;
        flex-direction: column;
      }
      #terminal-wrap.show { display: flex; }
      #terminal-header {
        background: #333;
        color: #eee;
        padding: 4px 8px;
        font-size: 11px;
        font-family: system-ui, sans-serif;
        border-radius: 6px 6px 0 0;
        display: flex;
        justify-content: space-between;
        align-items: center;
        cursor: pointer;
        width: 350px;
        box-sizing: border-box;
      }
      #terminal {
        width: 350px;
        height: 180px;
        background: rgba(0, 0, 0, 0.85);
        color: #0f0;
        font-family: Consolas, "Courier New", monospace;
        font-size: 11px;
        padding: 8px;
        overflow-y: auto;
        pointer-events: auto;
        box-shadow: 0 4px 12px rgba(0,0,0,0.5);
        border: 1px solid #333;
        border-top: none;
        border-radius: 0 0 6px 6px;
        box-sizing: border-box;
        transition: height 0.2s;
      }
      #terminal.collapsed {
        height: 0;
        padding-top: 0;
        padding-bottom: 0;
        border: none;
        overflow: hidden;
      }
      #btn-collapse {
        background: none;
        border: none;
        color: #eee;
        cursor: pointer;
        padding: 0 4px;
        font-size: 12px;
      }
      .log-entry { margin-bottom: 2px; line-height: 1.2; word-break: break-all; }
      .log-time { color: #888; margin-right: 6px; }
      .log-warn { color: #ff0; }
      .log-error { color: #f55; }
      ::-webkit-scrollbar { width: 6px; }
      ::-webkit-scrollbar-thumb { background: #444; border-radius: 3px; }
    `;

    const wrap = document.createElement("div");
    wrap.id = "terminal-wrap";
    if (currentConfig.enabled) wrap.classList.add("show");

    const header = document.createElement("div");
    header.id = "terminal-header";
    header.innerHTML = `<span>活動終端</span><button id="btn-collapse">➖</button>`;

    const terminal = document.createElement("div");
    terminal.id = "terminal";

    const toggleCollapse = () => {
      const isCollapsed = terminal.classList.toggle("collapsed");
      header.querySelector("#btn-collapse").textContent = isCollapsed ? "➕" : "➖";
      try { chrome.storage.local.set({ terminalCollapsed: isCollapsed }); } catch {}
    };

    header.addEventListener("click", toggleCollapse);
    try { chrome.storage.local.get(["terminalCollapsed"], (res) => { if (res.terminalCollapsed) { terminal.classList.add("collapsed"); header.querySelector("#btn-collapse").textContent = "➕"; } }); } catch {}

    shadow.appendChild(style);
    wrap.appendChild(header);
    wrap.appendChild(terminal);
    shadow.appendChild(wrap);
    mountPoint.appendChild(container);

    window.btsLogToTerminal = (msg, level = "info") => {
      const entry = document.createElement("div");
      entry.className = "log-entry";
      const time = new Date().toLocaleTimeString("zh-TW", { hour12: false });
      let levelClass = "";
      if (level === "warn") levelClass = "log-warn";
      else if (level === "error") levelClass = "log-error";

      const html = `<span class="log-time">[${time}]</span><span class="${levelClass}">${msg}</span>`;
      entry.innerHTML = html;
      terminal.appendChild(entry);

      terminal.scrollTop = terminal.scrollHeight;

      // 保存到 sessionStorage
      try {
        const logs = JSON.parse(sessionStorage.getItem("bts_terminal_logs") || "[]");
        logs.push({ html, level });
        if (logs.length > 50) logs.shift();
        sessionStorage.setItem("bts_terminal_logs", JSON.stringify(logs));
      } catch {}

      if (terminal.childNodes.length > 50) terminal.removeChild(terminal.firstChild);
    };

    // 恢復歷史日誌
    try {
      const logs = JSON.parse(sessionStorage.getItem("bts_terminal_logs") || "[]");
      logs.forEach(l => {
        const entry = document.createElement("div");
        entry.className = "log-entry";
        let levelClass = "";
        if (l.level === "warn") levelClass = "log-warn";
        else if (l.level === "error") levelClass = "log-error";
        entry.innerHTML = l.html;
        terminal.appendChild(entry);
      });
      terminal.scrollTop = terminal.scrollHeight;
    } catch {}

    window.btsLogToTerminal("活動終端已就緒");
  };

  const mountWithRetry = () => {
    if (document.body || document.documentElement) mountUI();
    else requestAnimationFrame(mountWithRetry);
  };
  mountWithRetry();
}

async function main() {
  if (window.__BTS_UI_INITIALIZED) return;
  window.__BTS_UI_INITIALIZED = true;

  currentConfig = await loadConfig();
  const host = location.hostname;
  const isOnestopHost = host === "tickets.interpark.com";
  const isGpoHost = host === "gpoticket.globalinterpark.com";

  // 僅在頂層窗口初始化 UI
  if (window === window.top) {
    initSettingsUI();
    initTerminalUI();
  }

  // 僅在目標站點推送配置
  if (isOnestopHost || isGpoHost) {
    pushConfigToInjected(isOnestopHost, isGpoHost);
  }

  // 监听来自页面（MAIN world）的消息
  window.addEventListener("message", (ev) => {
    const data = ev.data;
    if (!data || data.__btsInjected !== true) return;

    if (typeof window.btsLogToTerminal === "function") {
      if (data.type === "BTS_LOG") {
        window.btsLogToTerminal(data.message, data.level);
      } else if (data.type === "BTS_GPO_EVENT") {
        const payload = data.payload;
        // 只記錄重要的彈窗與換區事件到終端
        const importantEvents = [
          "POPUP_ALERT_AUTO_CLOSED", "POPUP_CONFIRM_AUTO_OK", "POPUP_HTML_AUTO_CLICK", "POPUP_KEYWORD_AUTO_CLICK", 
          "AUTO_SWITCH_TO", "AUTO_REFRESH_BLOCK", "AUTO_PICK_TRY_CLICK", "AUTO_PICK_CLICK_AFTER",
          "AUTO_CONFIRM_OK", "AUTO_CONFIRM_RESULT_FALSEY", "AUTO_CONFIRM_TRY", "AUTO_CONFIRM_FAILED"
        ];
        if (importantEvents.includes(payload.event)) {
          const note = payload.extra?.note || payload.extra?.message || payload.event;
          window.btsLogToTerminal(note, payload.tag === "SEAT" ? "warn" : "info");
        }
      }
    }
    if (data.type === "BTS_READY_GPO") {
      pushConfigToInjected(isOnestopHost, isGpoHost);
    }
  });

  // 監聽 storage 變化
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync") return;
    for (const key of CONFIG_KEYS) {
      if (changes[key]) {
        if (typeof DEFAULT_CONFIG[key] === "boolean") {
          currentConfig[key] = changes[key].newValue;
        } else if (typeof DEFAULT_CONFIG[key] === "number") {
          currentConfig[key] = toMs(changes[key].newValue, DEFAULT_CONFIG[key]);
        } else {
          currentConfig[key] = typeof changes[key].newValue === "string" ? changes[key].newValue : DEFAULT_CONFIG[key];
        }
      }
    }
    
    if (isOnestopHost || isGpoHost) {
      pushConfigToInjected(isOnestopHost, isGpoHost);
    }

    // 同步終端顯示狀態
    if (changes.enabled) {
      const terminalContainer = document.getElementById("bts-terminal-container");
      if (terminalContainer && terminalContainer.shadowRoot) {
        const termWrap = terminalContainer.shadowRoot.getElementById("terminal-wrap");
        if (termWrap) {
          if (changes.enabled.newValue) termWrap.classList.add("show");
          else termWrap.classList.remove("show");
        }
      }
    }
  });
}

void main();
