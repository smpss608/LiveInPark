/**
 * @file Feishu/Lark webhook sender (service worker)
 */

(function () {
  "use strict";

  const root = /** @type {any} */ (self);
  if (!root.BTS_PUSH) root.BTS_PUSH = {};
  const NS = root.BTS_PUSH;

  /**
   * @param {string} url
   * @returns {boolean}
   */
  function isValidWebhookUrl(url) {
    const s = String(url || "").trim();
    return s.startsWith("https://");
  }

  /**
   * @param {string} webhookUrl
   * @param {string} text
   * @returns {Promise<void>}
   */
  async function send(webhookUrl, text) {
    const url = String(webhookUrl || "").trim();
    if (!isValidWebhookUrl(url)) throw new Error("Invalid Feishu webhook url");

    const body = { msg_type: "text", content: { text: String(text || "") } };
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Feishu webhook HTTP ${res.status}`);
  }

  NS.feishu = Object.freeze({ send, isValidWebhookUrl });
})();

