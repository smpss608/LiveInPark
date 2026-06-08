/**
 * @file 插件设置页逻辑
 */

/* global chrome */

const DEFAULTS = Object.freeze({
  enabled: true,
  delayMs: 200,
  clickJitterMs: 500,
  switchEnabled: false,
  switchIntervalSec: 3,
  switchJitterMs: 500,
  switchTargetBlocks: "",
  pushFeishuEnabled: false,
  pushFeishuWebhookUrl: "",
  pushDiscordEnabled: false,
  pushDiscordWebhookUrl: "",
});

function getEls() {
  const enabledEl = /** @type {HTMLInputElement} */ (document.getElementById("enabled"));
  const saveBtn = /** @type {HTMLButtonElement} */ (document.getElementById("save"));
  const resetBtn = /** @type {HTMLButtonElement} */ (document.getElementById("reset"));
  const delayMsEl = /** @type {HTMLInputElement} */ (document.getElementById("delayMs"));
  const clickJitterMsEl = /** @type {HTMLInputElement} */ (document.getElementById("clickJitterMs"));
  const switchEnabledEl = /** @type {HTMLInputElement} */ (document.getElementById("switchEnabled"));
  const switchIntervalSecEl = /** @type {HTMLInputElement} */ (document.getElementById("switchIntervalSec"));
  const switchJitterMsEl = /** @type {HTMLInputElement} */ (document.getElementById("switchJitterMs"));
  const switchTargetBlocksEl = /** @type {HTMLInputElement} */ (document.getElementById("switchTargetBlocks"));
  const pushFeishuEnabledEl = /** @type {HTMLInputElement} */ (document.getElementById("pushFeishuEnabled"));
  const pushFeishuWebhookUrlEl = /** @type {HTMLInputElement} */ (document.getElementById("pushFeishuWebhookUrl"));
  const pushFeishuTestBtn = /** @type {HTMLButtonElement} */ (document.getElementById("pushFeishuTest"));
  const pushDiscordEnabledEl = /** @type {HTMLInputElement} */ (document.getElementById("pushDiscordEnabled"));
  const pushDiscordWebhookUrlEl = /** @type {HTMLInputElement} */ (document.getElementById("pushDiscordWebhookUrl"));
  const pushDiscordTestBtn = /** @type {HTMLButtonElement} */ (document.getElementById("pushDiscordTest"));
  return {
    enabledEl,
    saveBtn,
    resetBtn,
    delayMsEl,
    clickJitterMsEl,
    switchEnabledEl,
    switchIntervalSecEl,
    switchJitterMsEl,
    switchTargetBlocksEl,
    pushFeishuEnabledEl,
    pushFeishuWebhookUrlEl,
    pushFeishuTestBtn,
    pushDiscordEnabledEl,
    pushDiscordWebhookUrlEl,
    pushDiscordTestBtn,
  };
}

function setStatus(msg) {
  const el = document.getElementById("status");
  if (el) {
    el.textContent = msg;
    setTimeout(() => {
      if (el.textContent === msg) el.textContent = "";
    }, 3000);
  }
}

async function testPush(channel, urlEl, btn) {
  const url = urlEl.value.trim();
  if (!url) {
    alert("请先输入 Webhook URL");
    return;
  }
  btn.disabled = true;
  const oldText = btn.textContent;
  btn.textContent = "发送中...";
  try {
    const resp = await chrome.runtime.sendMessage({ type: "BTS_PUSH_TEST", channel, webhookUrl: url });
    if (resp && resp.ok) {
      alert("发送成功，请检查目标频道。");
    } else {
      alert("发送失败: " + (resp?.error || "未知错误"));
    }
  } catch (e) {
    alert("请求失败: " + String(e));
  } finally {
    btn.disabled = false;
    btn.textContent = oldText;
  }
}

async function load() {
  const { enabledEl, delayMsEl, clickJitterMsEl, switchEnabledEl, switchIntervalSecEl, switchJitterMsEl, switchTargetBlocksEl, pushFeishuEnabledEl, pushFeishuWebhookUrlEl, pushDiscordEnabledEl, pushDiscordWebhookUrlEl } = getEls();
  const cfg = await chrome.storage.sync.get([
    "enabled",
    "delayMs",
    "clickJitterMs",
    "switchEnabled",
    "switchIntervalSec",
    "switchJitterMs",
    "switchTargetBlocks",
    "pushFeishuEnabled",
    "pushFeishuWebhookUrl",
    "pushDiscordEnabled",
    "pushDiscordWebhookUrl",
  ]);
  enabledEl.checked = typeof cfg.enabled === "boolean" ? cfg.enabled : DEFAULTS.enabled;
  delayMsEl.value = String(typeof cfg.delayMs === "number" ? cfg.delayMs : DEFAULTS.delayMs);
  clickJitterMsEl.value = String(typeof cfg.clickJitterMs === "number" ? cfg.clickJitterMs : DEFAULTS.clickJitterMs);
  switchEnabledEl.checked = typeof cfg.switchEnabled === "boolean" ? cfg.switchEnabled : DEFAULTS.switchEnabled;
  switchIntervalSecEl.value = String(typeof cfg.switchIntervalSec === "number" ? cfg.switchIntervalSec : DEFAULTS.switchIntervalSec);
  switchJitterMsEl.value = String(typeof cfg.switchJitterMs === "number" ? cfg.switchJitterMs : DEFAULTS.switchJitterMs);
  switchTargetBlocksEl.value = typeof cfg.switchTargetBlocks === "string" ? cfg.switchTargetBlocks : DEFAULTS.switchTargetBlocks;
  pushFeishuEnabledEl.checked = typeof cfg.pushFeishuEnabled === "boolean" ? cfg.pushFeishuEnabled : DEFAULTS.pushFeishuEnabled;
  pushFeishuWebhookUrlEl.value = typeof cfg.pushFeishuWebhookUrl === "string" ? cfg.pushFeishuWebhookUrl : DEFAULTS.pushFeishuWebhookUrl;
  pushDiscordEnabledEl.checked = typeof cfg.pushDiscordEnabled === "boolean" ? cfg.pushDiscordEnabled : DEFAULTS.pushDiscordEnabled;
  pushDiscordWebhookUrlEl.value = typeof cfg.pushDiscordWebhookUrl === "string" ? cfg.pushDiscordWebhookUrl : DEFAULTS.pushDiscordWebhookUrl;

  /** @type {Record<string, any>} */
  const patch = {};
  if (typeof cfg.delayMs !== "number") patch.delayMs = DEFAULTS.delayMs;
  if (typeof cfg.clickJitterMs !== "number") patch.clickJitterMs = DEFAULTS.clickJitterMs;
  if (typeof cfg.switchEnabled !== "boolean") patch.switchEnabled = DEFAULTS.switchEnabled;
  if (typeof cfg.switchIntervalSec !== "number") patch.switchIntervalSec = DEFAULTS.switchIntervalSec;
  if (typeof cfg.switchJitterMs !== "number") patch.switchJitterMs = DEFAULTS.switchJitterMs;
  if (typeof cfg.switchTargetBlocks !== "string") patch.switchTargetBlocks = DEFAULTS.switchTargetBlocks;
  if (typeof cfg.pushFeishuEnabled !== "boolean") patch.pushFeishuEnabled = DEFAULTS.pushFeishuEnabled;
  if (typeof cfg.pushFeishuWebhookUrl !== "string") patch.pushFeishuWebhookUrl = DEFAULTS.pushFeishuWebhookUrl;
  if (typeof cfg.pushDiscordEnabled !== "boolean") patch.pushDiscordEnabled = DEFAULTS.pushDiscordEnabled;
  if (typeof cfg.pushDiscordWebhookUrl !== "string") patch.pushDiscordWebhookUrl = DEFAULTS.pushDiscordWebhookUrl;
  if (Object.keys(patch).length) await chrome.storage.sync.set(patch);
  setStatus("");
}

async function save() {
  const { enabledEl, delayMsEl, clickJitterMsEl, switchEnabledEl, switchIntervalSecEl, switchJitterMsEl, switchTargetBlocksEl, pushFeishuEnabledEl, pushFeishuWebhookUrlEl, pushDiscordEnabledEl, pushDiscordWebhookUrlEl } = getEls();
  const enabled = Boolean(enabledEl.checked);
  const delayMs = Math.max(0, Math.min(5000, Number(delayMsEl.value) || DEFAULTS.delayMs));
  const clickJitterMs = Math.max(0, Math.min(5000, Number(clickJitterMsEl.value) || DEFAULTS.clickJitterMs));
  const switchEnabled = Boolean(switchEnabledEl.checked);
  const switchIntervalSec = Math.max(1, Math.min(60, Number(switchIntervalSecEl.value) || DEFAULTS.switchIntervalSec));
  const switchJitterMs = Math.max(0, Math.min(5000, Number(switchJitterMsEl.value) || DEFAULTS.switchJitterMs));
  const switchTargetBlocks = String(switchTargetBlocksEl.value || "").trim();
  const pushFeishuEnabled = Boolean(pushFeishuEnabledEl.checked);
  const pushFeishuWebhookUrl = String(pushFeishuWebhookUrlEl.value || "").trim();
  const pushDiscordEnabled = Boolean(pushDiscordEnabledEl.checked);
  const pushDiscordWebhookUrl = String(pushDiscordWebhookUrlEl.value || "").trim();

  await chrome.storage.sync.set({
    enabled,
    delayMs,
    clickJitterMs,
    switchEnabled,
    switchIntervalSec,
    switchJitterMs,
    switchTargetBlocks,
    pushFeishuEnabled,
    pushFeishuWebhookUrl,
    pushDiscordEnabled,
    pushDiscordWebhookUrl,
  });
  setStatus(enabled ? "已保存。" : "已保存。插件已关闭。");
}

function main() {
  const {
    enabledEl,
    saveBtn,
    resetBtn,
    delayMsEl,
    clickJitterMsEl,
    switchEnabledEl,
    switchIntervalSecEl,
    switchJitterMsEl,
    switchTargetBlocksEl,
    pushFeishuEnabledEl,
    pushFeishuWebhookUrlEl,
    pushFeishuTestBtn,
    pushDiscordEnabledEl,
    pushDiscordWebhookUrlEl,
    pushDiscordTestBtn,
  } = getEls();

  enabledEl.addEventListener("change", () => void save());
  delayMsEl.addEventListener("change", () => void save());
  clickJitterMsEl.addEventListener("change", () => void save());
  switchEnabledEl.addEventListener("change", () => void save());
  switchIntervalSecEl.addEventListener("change", () => void save());
  switchJitterMsEl.addEventListener("change", () => void save());
  switchTargetBlocksEl.addEventListener("change", () => void save());
  pushFeishuEnabledEl.addEventListener("change", () => void save());
  pushFeishuWebhookUrlEl.addEventListener("change", () => void save());
  pushDiscordEnabledEl.addEventListener("change", () => void save());
  pushDiscordWebhookUrlEl.addEventListener("change", () => void save());

  saveBtn.addEventListener("click", () => void save());
  resetBtn.addEventListener("click", async () => {
    if (!confirm("确定要恢复默认设置吗？")) return;
    await chrome.storage.sync.set(DEFAULTS);
    await load();
  });

  pushFeishuTestBtn.addEventListener("click", () => testPush("feishu", pushFeishuWebhookUrlEl, pushFeishuTestBtn));
  pushDiscordTestBtn.addEventListener("click", () => testPush("discord", pushDiscordWebhookUrlEl, pushDiscordTestBtn));

  void load();
}

main();
