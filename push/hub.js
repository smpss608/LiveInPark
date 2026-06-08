/**
 * @file Push hub (service worker)
 * @description Routes "queue done" event to enabled webhook channels.
 */

(function () {
  "use strict";

  const root = /** @type {any} */ (self);
  if (!root.BTS_PUSH) root.BTS_PUSH = {};
  const NS = root.BTS_PUSH;

  const QUEUE_DONE_TEXT = "排队已完成，请开始进行选票";

  /**
   * @typedef {{
   *  pushFeishuEnabled: boolean,
   *  pushFeishuWebhookUrl: string,
   *  pushDiscordEnabled: boolean,
   *  pushDiscordWebhookUrl: string
   * }} PushCfg
   */

  /**
   * @returns {Promise<PushCfg>}
   */
  async function loadCfg() {
    const raw = await chrome.storage.sync.get([
      "pushFeishuEnabled",
      "pushFeishuWebhookUrl",
      "pushDiscordEnabled",
      "pushDiscordWebhookUrl",
    ]);
    return {
      pushFeishuEnabled: Boolean(raw.pushFeishuEnabled),
      pushFeishuWebhookUrl: String(raw.pushFeishuWebhookUrl || "").trim(),
      pushDiscordEnabled: Boolean(raw.pushDiscordEnabled),
      pushDiscordWebhookUrl: String(raw.pushDiscordWebhookUrl || "").trim(),
    };
  }

  /**
   * @param {PushCfg} cfg
   * @param {string} text
   * @returns {Promise<{ ok: boolean, results: Record<string, any> }>}
   */
  async function sendToEnabled(cfg, text) {
    /** @type {Record<string, any>} */
    const results = {};
    const tasks = [];

    if (cfg.pushFeishuEnabled && cfg.pushFeishuWebhookUrl && NS.feishu?.isValidWebhookUrl(cfg.pushFeishuWebhookUrl)) {
      tasks.push(
        NS.feishu
          .send(cfg.pushFeishuWebhookUrl, text)
          .then(() => {
            results.feishu = { ok: true };
          })
          .catch((e) => {
            results.feishu = { ok: false, error: String(e) };
          }),
      );
    }

    if (cfg.pushDiscordEnabled && cfg.pushDiscordWebhookUrl && NS.discord?.isValidWebhookUrl(cfg.pushDiscordWebhookUrl)) {
      tasks.push(
        NS.discord
          .send(cfg.pushDiscordWebhookUrl, text)
          .then(() => {
            results.discord = { ok: true };
          })
          .catch((e) => {
            results.discord = { ok: false, error: String(e) };
          }),
      );
    }

    if (tasks.length === 0) return { ok: false, results: { none: { ok: false, error: "No push channel enabled/configured" } } };
    await Promise.all(tasks);
    return { ok: Object.values(results).some((x) => x && x.ok), results };
  }

  /**
   * @returns {Promise<{ ok: boolean, results: Record<string, any> }>}
   */
  async function sendQueueDone() {
    const cfg = await loadCfg();
    return await sendToEnabled(cfg, QUEUE_DONE_TEXT);
  }

  /**
   * @param {"feishu"|"discord"} channel
   * @param {string} webhookUrl
   * @returns {Promise<{ ok: boolean, results: Record<string, any> }>}
   */
  async function sendTest(channel, webhookUrl) {
    const text = "BTS Push Test";
    if (channel === "feishu") {
      const url = String(webhookUrl || "").trim();
      await NS.feishu.send(url, text);
      return { ok: true, results: { feishu: { ok: true } } };
    }
    if (channel === "discord") {
      const url = String(webhookUrl || "").trim();
      await NS.discord.send(url, text);
      return { ok: true, results: { discord: { ok: true } } };
    }
    return { ok: false, results: { unknown: { ok: false, error: "Unknown channel" } } };
  }

  NS.hub = Object.freeze({
    loadCfg,
    sendQueueDone,
    sendTest,
  });
})();

