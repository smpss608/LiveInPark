/**
 * @file GPO 注入脚本：解析器（MAIN world）。
 * @description
 * 仅保留“从网络/XML/HTML/DOM 抽取结构化信息”的纯解析函数：
 * - AllBlock XML → blocks + remainHint
 * - RGN000 HTML → blocks
 * - SeatDetail HTML → SeatN 统计 + 少量样本
 *
 * 注意：不再包含“主动分析/跳分区/bestBlock”等流程控制逻辑（已在策略上移除）。
 */

(function () {
  "use strict";

  /** @type {any} */
  const I = window.__BTS_GPO_INTERNAL__;
  if (!I || !I.__coreReady) return;
  if (I.__analyzeReady) return;
  I.__analyzeReady = true;

  /**
   * @param {string} s
   * @returns {string}
   */
  function norm(s) {
    return String(s || "").trim();
  }

  /**
   * @param {string} html
   * @returns {Document|null}
   */
  function parseHtmlDoc(html) {
    try {
      // DOMParser 在 MAIN world 可用
      const dp = new DOMParser();
      return dp.parseFromString(String(html || ""), "text/html");
    } catch {
      return null;
    }
  }

  /**
   * 解析 BookInfoXml.asp?Flag=AllBlock 的 XML（NewDataSet/Table...）。
   *
   * @param {string} xmlText
   * @returns {{ blocks: string[], remainHintByBlock: Record<string, number> }}
   */
  function parseAllBlockXml(xmlText) {
    const text = String(xmlText || "");
    /** @type {string[]} */
    const blocks = [];
    /** @type {Record<string, number>} */
    const remainHintByBlock = {};

    // 最稳：正则扫描（避免 XML 命名空间/大小写/解析器差异导致漏抓）
    const blockRe = /<\s*SelfDefineBlock\s*>\s*([^<]+?)\s*<\s*\/\s*SelfDefineBlock\s*>/gi;
    const remainRe = /<\s*RemainCnt\s*>\s*([^<]+?)\s*<\s*\/\s*RemainCnt\s*>/gi;

    /** @type {string[]} */
    const allBlocks = [];
    for (let m = blockRe.exec(text); m; m = blockRe.exec(text)) {
      const b = norm(m[1]);
      if (b) allBlocks.push(b);
    }

    /** @type {number[]} */
    const allRemain = [];
    for (let m = remainRe.exec(text); m; m = remainRe.exec(text)) {
      const n = Number(String(m[1] || "").replace(/[^\d.-]+/g, ""));
      allRemain.push(Number.isFinite(n) ? n : 0);
    }

    // 尝试按“表行顺序”配对：SelfDefineBlock/RemainCnt 通常都在 <Table> 内且一一对应。
    // 若 remain 数量不一致，remainHintByBlock 仅记录能配对到的部分。
    for (let i = 0; i < allBlocks.length; i += 1) {
      const b = allBlocks[i];
      if (!blocks.includes(b)) blocks.push(b);
      const r = i < allRemain.length ? allRemain[i] : undefined;
      if (typeof r === "number" && Number.isFinite(r)) remainHintByBlock[b] = Math.max(0, Math.floor(r));
    }

    return { blocks, remainHintByBlock };
  }

  /**
   * 解析 RGN000 地图页 HTML，提取分区 ID（GetBlockSeatList 的第三个参数）。
   *
   * @param {string} html
   */
  function parseBlocksFromRgn000Html(html) {
     const text = String(html || "");
     /** @type {string[]} */
     const blocks = [];

     // 兼容单/双引号、空白、参数变化：
     // GetBlockSeatList('', '', '001')
     // GetBlockSeatList("", "", "A01")
     const re = /GetBlockSeatList\s*\(\s*(['"])[^'"]*\1\s*,\s*(['"])[^'"]*\2\s*,\s*(['"])([^'"]+)\3\s*\)/gi;
     let matchCount = 0;
     for (let m = re.exec(text); m; m = re.exec(text)) {
       matchCount++;
       const b = norm(m[4]);
       if (!b) continue;
       if (!blocks.includes(b)) blocks.push(b);
     }

     // Debug: 如果沒有找到，嘗試打印部分 HTML 內容以便除錯
     if (matchCount === 0 && text.length > 0) {
         console.log("[BTS-GPO] parseBlocksFromRgn000Html: No match found. HTML sample:", text.substring(0, 500));
     } else {
         console.log(`[BTS-GPO] parseBlocksFromRgn000Html: Found ${matchCount} matches, parsed ${blocks.length} blocks.`);
     }

     // 兜底：少数页面可能用 fnBlockSeatUpdate('', '', '001') 触发切换
     const re2 = /fnBlockSeatUpdate\s*\(\s*['"][^'"]*['"]\s*,\s*['"][^'"]*['"]\s*,\s*['"]([^'"]+)['"]\s*\)/gi;
     for (let m = re2.exec(text); m; m = re2.exec(text)) {
       const b = norm(m[1]);
       if (!b) continue;
       if (!blocks.includes(b)) blocks.push(b);
     }
     return blocks;
   }

  /**
   * 解析 SelectSeat(...) 的参数串（不含外层括号），抽取少量可用于日志/取证的字段。
   *
   * 典型：SelectSeat(this,'3','3층','29구역 13열','16','029')
   * @param {string} argsText
   * @returns {{ seatGrade: string, floor: string, rowNo: string, seatNo: string } | null}
   */
  function parseSelectSeatArgs(argsText) {
    const s = String(argsText || "").trim();
    if (!s) return null;

    /** @type {string[]} */
    const tokens = [];
    let i = 0;
    while (i < s.length) {
      // skip spaces and commas
      while (i < s.length && /[\s,]/.test(s[i])) i += 1;
      if (i >= s.length) break;

      const ch = s[i];
      if (ch === "'" || ch === '"') {
        const quote = ch;
        i += 1;
        let buf = "";
        while (i < s.length) {
          const c = s[i];
          if (c === "\\" && i + 1 < s.length) {
            buf += s[i + 1];
            i += 2;
            continue;
          }
          if (c === quote) {
            i += 1;
            break;
          }
          buf += c;
          i += 1;
        }
        tokens.push(buf);
        continue;
      }

      // bare token (e.g. this)
      let buf = "";
      while (i < s.length && s[i] !== ",") {
        buf += s[i];
        i += 1;
      }
      tokens.push(norm(buf));
    }

    // 去掉可能的 this
    const t = tokens.filter((x) => norm(x) !== "this" && x !== "");
    if (t.length < 5) return null;

    const seatGrade = norm(t[0]);
    const floor = norm(t[1]);
    const rowText = norm(t[2]);
    const seatNo = norm(t[3]);

    // rowNo：尽量从 “xx열” / “Row 13” 等文本中提取
    let rowNo = "";
    const m1 = rowText.match(/(\d+)\s*열/);
    if (m1) rowNo = m1[1];
    if (!rowNo) {
      const m2 = rowText.match(/row\s*(\d+)/i);
      if (m2) rowNo = m2[1];
    }

    return { seatGrade, floor, rowNo, seatNo };
  }

  /**
   * 解析 BookSeatDetail.asp?Block=<id> 的 HTML：统计可点 SeatN，并抽取少量样本。
   *
   * @param {string} html
   * @param {string} block
   * @returns {{ block: string, availableCount: number, seatClassCounts: Record<string, number>, seatsSample: any[] } | null}
   */
  function parseSeatDetailHtml(html, block) {
    const doc = parseHtmlDoc(html);
    if (!doc) return null;

    /** @type {Record<string, number>} */
    const seatClassCounts = {};
    /** @type {any[]} */
    const seatsSample = [];

    const spans = Array.from(doc.querySelectorAll("span"));
    let availableCount = 0;

    for (const el of spans) {
      const classAttr = String(el.getAttribute("class") || "");
      const tokens = classAttr.split(/\s+/g).map((x) => x.trim()).filter(Boolean);
      for (const t of tokens) {
        if (!t) continue;
        if (!t.toLowerCase().startsWith("seat")) continue;
        seatClassCounts[t] = (seatClassCounts[t] || 0) + 1;
      }

      const hasSeatN = tokens.includes("SeatN") || tokens.includes("SeatN_Daegu");
      if (!hasSeatN) continue;

      const onclick = String(el.getAttribute("onclick") || "");
      if (!/SelectSeat\s*\(/i.test(onclick)) continue;

      availableCount += 1;
      if (seatsSample.length < 30) {
        const m = onclick.match(/SelectSeat\s*\(([\s\S]{0,400})\)\s*;?\s*$/i);
        const args = m ? String(m[1] || "").trim() : "";
        const parsed = args ? parseSelectSeatArgs(args) : null;
        seatsSample.push({
          block: String(block || ""),
          seatGrade: parsed ? parsed.seatGrade : "",
          floor: parsed ? parsed.floor : "",
          rowNo: parsed ? parsed.rowNo : "",
          seatNo: parsed ? parsed.seatNo : "",
        });
      }
    }

    return { block: String(block || ""), availableCount, seatClassCounts, seatsSample };
  }

  /**
   * 解析 BookInfoXml 的基本信息（用于日志/取证；不做重逻辑）。
   *
   * @param {URL} u
   * @param {string} xmlText
   * @returns {Record<string, any>}
   */
  function parseBookInfoXml(u, xmlText) {
    const flag = norm(u?.searchParams?.get?.("Flag") || "");
    const playDate = norm(u?.searchParams?.get?.("PlayDate") || "");
    const playSeq = norm(u?.searchParams?.get?.("PlaySeq") || "");
    const block = norm(u?.searchParams?.get?.("Block") || "");
    const xmlLen = String(xmlText || "").length;
    const head = String(xmlText || "").slice(0, 180);
    return { flag, playDate, playSeq, block, xmlLen, head };
  }

  I.parseAllBlockXml = parseAllBlockXml;
  I.parseBlocksFromRgn000Html = parseBlocksFromRgn000Html;
  I.parseSelectSeatArgs = parseSelectSeatArgs;
  I.parseSeatDetailHtml = parseSeatDetailHtml;
  I.parseBookInfoXml = parseBookInfoXml;
})();

