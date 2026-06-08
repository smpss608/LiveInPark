/**
 * @file GPO 注入脚本：分区跳转/选座（MAIN world）。
 */

(function () {
  "use strict";

  /** @type {any} */
  const I = window.__BTS_GPO_INTERNAL__;
  if (!I || !I.__coreReady) return;
  if (I.__seatReady) return;
  I.__seatReady = true;

  const ctx = I.ctx;
  const once = I.once;
  const store = I.store;
  const emit = I.emit;
  const toUrl = I.toUrl;

  function mergeBlocksFromMapIntoStore(blocksFromMap) {
    store.blocksFromMap = Array.isArray(blocksFromMap) ? blocksFromMap.slice() : [];
    store.allBlocks = Array.from(
      new Set([...(store.blocksFromMap || []), ...(store.blocksFromAllBlock || [])].map((x) => String(x || "")).filter(Boolean)),
    );
  }

  function collectCandidateWindows() {
    const wins = [];
    const push = (w) => { if (!w || wins.includes(w)) return; wins.push(w); };
    push(window);
    try { if (window.parent && window.parent !== window) push(window.parent); } catch {}
    try { if (window.top && window.top !== window) push(window.top); } catch {}
    return wins;
  }

  function tryListBlocksFromRgn000Anywhere(opt) {
    I.syncCaptchaVerifiedFromStorage?.();
    if (!store.captchaVerified) return false;
    const sessionKey = String(I?.ctx?.sessionId || "");
    const onceKey = `seat:rgn000_scan_done:${sessionKey}`;
    if (I.once?.has?.(onceKey)) return false;

    const docs = [];
    const q = [];
    const pushWin = (w, via) => { if (!w || q.some((x) => x.w === w)) return; q.push({ w, via }); };
    try { pushWin(window.top, "top"); } catch { pushWin(window, "self"); }

    while (q.length && docs.length < 18) {
      const { w, via } = q.shift();
      try { const d = w.document; if (d && typeof d.URL === "string") docs.push({ doc: d, via }); } catch {}
      try {
        const frames = w.frames;
        const n = Math.min(Number(frames?.length || 0), 12);
        for (let i = 0; i < n; i += 1) try { pushWin(frames[i], `${via} > frame[${i}]`); } catch {}
      } catch {}
    }

    for (const { doc, via } of docs) {
      const u = toUrl(String(doc.URL || ""));
      // 如果是 loading 页面，跳过
      if (u && u.pathname.toLowerCase().includes("loading.asp")) {
          emit("log", "DEBUG_SCAN_DOC_SKIP", { url: String(doc.URL), reason: "Loading Page" });
          continue;
      }

      let html = "";
      try { html = doc.documentElement ? String(doc.documentElement.outerHTML || "") : ""; } catch { html = ""; }

      if (!html || html.length < 500) { // 如果 HTML 内容过少，很可能不是有效页面
          emit("log", "DEBUG_SCAN_DOC_SKIP", { url: String(doc.URL), reason: `Empty or short HTML (${html.length})` });
          continue;
      }

      const blocks = Array.isArray(I.parseBlocksFromRgn000Html?.(html)) ? I.parseBlocksFromRgn000Html(html) : [];

      emit("log", "DEBUG_SCAN_DOC_PARSE_RESULT", { via: `scan:${via}`, url: String(doc.URL), htmlLen: html.length, blocksFound: blocks.length, blocks });

      if (!blocks.length) continue;

      mergeBlocksFromMapIntoStore(blocks);
      try { I.once?.add?.(onceKey); } catch {}
      emit("log", "SEAT_BLOCKS_LISTED", { via: `scan:${via}`, blocksCount: blocks.length, note: "已解析到分区ID列表。" });
      return true;
    }
    return false;
  }

  function tryConfirmByFnSelect() {
    const wins = collectCandidateWindows();
    for (const w of wins) {
      try {
        if (typeof w.fnSelect === "function") {
          const r = w.fnSelect();
          const ok = r === undefined || r === null || r === true || r === 1 || String(r) === "1";
          emit(ok ? "warn" : "warn", ok ? "AUTO_CONFIRM_OK" : "AUTO_CONFIRM_RESULT_FALSEY", { via: "fnSelect", result: String(r ?? ""), note: ok ? "鎖座確認成功 (fnSelect)" : "鎖座確認失敗 (fnSelect falsey)" });
          if (ok) return true;
        }
      } catch (e) { emit("warn", "AUTO_CONFIRM_FAILED", { via: "fnSelect", error: String(e?.message || e), note: "鎖座確認發生異常" }); }
      try {
        const doc = w.document;
        const ifrmSeat = doc && doc.getElementById ? doc.getElementById("ifrmSeat") : null;
        const seatWin = (ifrmSeat && ifrmSeat.contentWindow ? ifrmSeat.contentWindow : null) || (w.frames && (w.frames["ifrmSeat"] || w.frames.ifrmSeat) ? w.frames["ifrmSeat"] || w.frames.ifrmSeat : null);
        if (seatWin && typeof seatWin.fnSelect === "function") {
          const r = seatWin.fnSelect();
          const ok = r === undefined || r === null || r === true || r === 1 || String(r) === "1";
          emit(ok ? "warn" : "warn", ok ? "AUTO_CONFIRM_OK" : "AUTO_CONFIRM_RESULT_FALSEY", { via: "ifrmSeat.fnSelect", result: String(r ?? ""), note: ok ? "鎖座確認成功 (ifrmSeat.fnSelect)" : "鎖座確認失敗 (ifrmSeat.fnSelect falsey)" });
          if (ok) return true;
        }
      } catch (e) { emit("warn", "AUTO_CONFIRM_FAILED", { via: "ifrmSeat.fnSelect", error: String(e?.message || e), note: "鎖座確認發生異常 (ifrmSeat)" }); }
    }
    emit("warn", "AUTO_CONFIRM_NOT_AVAILABLE", { note: "未找到可调用的 fnSelect()。" });
    return false;
  }

  function openBlockInSeatFrame(block) {
    let url = I.buildSeatDetailUrl(block);
    if (!url) {
      emit("error", "AUTO_OPEN_BLOCK_FAILED", { block, reason: "Missing ctx for BookSeatDetail URL (buildSeatDetailUrl returned null)." });
      return false;
    }
    emit("log", "AUTO_OPEN_BLOCK_START", { block, url, note: "開始嘗試換區" });
    
    // 強制 HTTPS
    if (url.startsWith('http:')) url = url.replace('http:', 'https:');

    const tryOpenInSeatOuter = (win, attemptName) => {
      emit("log", "DEBUG_NAV_ATTEMPT", { block, url, attempt: attemptName, via: win === window ? "self" : win === window.top ? "top" : (win === window.parent ? "parent" : "unknown"), note: `嘗試在 ${attemptName} 視窗導航` });
      try {
        const doc = win.document;
        const ifrmSeat = doc.getElementById("ifrmSeat");
        const seatWin = ifrmSeat && ifrmSeat.contentWindow ? ifrmSeat.contentWindow : null;
        if (!seatWin) {
            emit("log", "DEBUG_NAV_FAIL_IFRAME_NOT_FOUND", { block, url, attempt: attemptName, reason: "ifrmSeat not found", docUrl: doc.URL });
            return false;
        }
        
        // 優先使用頁面原生切換分區函數
        try {
          if (typeof seatWin.fnBlockSeatUpdate === "function") {
            seatWin.fnBlockSeatUpdate("", "", String(block || ""));
            emit("warn", "AUTO_OPEN_BLOCK_FN_SUCCESS", { block, via: "ifrmSeat.fnBlockSeatUpdate", note: "已成功呼叫原生 fnBlockSeatUpdate" });
            return true;
          }
        } catch (e) {
          emit("error", "AUTO_OPEN_BLOCK_FN_FAILED", { block, via: "ifrmSeat.fnBlockSeatUpdate", error: String(e?.message || e), note: "呼叫原生 fnBlockSeatUpdate 失敗" });
        }

        const seatDoc = seatWin.document;
        const iframe = seatDoc.getElementById("ifrmSeatDetail") || seatDoc.getElementById("ifrmSeatMap") || null;
        if (!iframe || !iframe.contentWindow) {
            emit("log", "DEBUG_NAV_FAIL_DETAIL_IFRAME_NOT_FOUND", { block, url, attempt: attemptName, reason: "ifrmSeatDetail/Map not found", docUrl: seatDoc.URL });
            return false;
        }
        iframe.contentWindow.location.href = url;
        emit("warn", "AUTO_OPEN_BLOCK_IFRAME_DETAIL_SUCCESS", { block, url, note: "已成功設定 ifrmSeatDetail/Map 導航" });
        return true;
      } catch (e) {
        emit("error", "AUTO_OPEN_BLOCK_ERR", { block, url, attempt: attemptName, error: String(e?.message || e), note: "導航嘗試中發生錯誤" });
        return false;
      }
    };

    const inTop = window === window.top;
    let success = false;
    
    // 優先嘗試當前視窗，再父層，再頂層
    if (tryOpenInSeatOuter(window, "self")) success = true;
    else if (!inTop && tryOpenInSeatOuter(window.top, "top")) success = true;
    else if (window.parent && window.parent !== window && tryOpenInSeatOuter(window.parent, "parent")) success = true;

    if (success) {
        emit("log", "AUTO_OPEN_BLOCK_SUCCESS_IFRAME", { block, url, note: "通過 iframe 導航成功" });
        return true;
    }

    // 兜底：如果上面的方法都失败了，尝试直接设定 iframe 的 location
    const trySetIFrame = (win, attemptName) => {
        emit("log", "DEBUG_NAV_ATTEMPT_FALLBACK", { block, url, attempt: attemptName, via: "fallback", note: `嘗試在 ${attemptName} 視窗直接設定 iframe` });
        try {
            const doc = win.document;
            const iframe = doc.getElementById("ifrmSeatDetail") || doc.getElementById("ifrmSeat") || doc.getElementById("ifrmSeatMap") || null;
            if (!iframe || !iframe.contentWindow) {
                emit("log", "DEBUG_NAV_FAIL_IFRAME_FALLBACK", { block, url, attempt: attemptName, reason: "Target iframe not found (fallback)", docUrl: doc.URL });
                return false;
            }
            iframe.contentWindow.location.href = url;
            emit("warn", "AUTO_OPEN_BLOCK_IFRAME_DIRECT_SUCCESS", { block, url, note: "已成功直接設定 iframe 導航 (Fallback)" });
            return true;
        } catch (e) {
            emit("error", "AUTO_OPEN_BLOCK_ERR_FALLBACK", { block, url, attempt: attemptName, error: String(e?.message || e), note: "Fallback 導航嘗試中發生錯誤" });
            return false;
        }
    };

    if (trySetIFrame(window, "self_direct") || (!inTop && trySetIFrame(window.top, "top_direct")) || (window.parent && window.parent !== window && trySetIFrame(window.parent, "parent_direct"))) {
        emit("log", "AUTO_OPEN_BLOCK_SUCCESS_IFRAME_DIRECT", { block, url, note: "通過直接設定 iframe 導航成功 (Fallback)" });
        return true;
    }

    // 最後的兜底：直接導航當前視窗
    try {
      location.href = url;
      emit("warn", "AUTO_OPEN_BLOCK_NAVIGATE_SUCCESS", { block, url, via: "self_navigate", note: "通過 window.location.href 導航成功" });
      return true;
    } catch (e) {
      emit("error", "AUTO_OPEN_BLOCK_FAILED_FINAL", { block, url, error: String(e?.message || e), note: "最終導航嘗試失敗" });
      return false;
    }
  }

  function parseSeatFromElement(el) {
    if (!el) return null;
    const on = el.getAttribute("onclick") || "";
    const m = on.match(/SelectSeat\s*\(([\s\S]{0,400})\)\s*;?\s*$/i);
    const args = m ? String(m[1] || "").trim() : "";
    const parsed = args ? I.parseSelectSeatArgs?.(args) : null;
    if (!parsed) return null;
    const u = toUrl(location.href);
    return { seatGrade: parsed.seatGrade, rowNo: parsed.rowNo, seatNo: parsed.seatNo, block: u ? String(u.searchParams.get("Block") || "") : "", title: el.getAttribute("title") || "" };
  }

  function createStatusOverlay() {
    let targetDoc = document;
    try { if (window.top && window.top.document) targetDoc = window.top.document; } catch {}
    if (targetDoc.getElementById("bts_status_overlay")) return;
    const div = targetDoc.createElement("div");
    div.id = "bts_status_overlay";
    div.style.cssText = "position: fixed; bottom: 10px; right: 10px; background: rgba(0, 0, 0, 0.8); color: #0f0; padding: 8px 12px; font-family: Consolas, monospace; font-size: 12px; z-index: 999999; border-radius: 4px; pointer-events: none; line-height: 1.5; box-shadow: 0 2px 10px rgba(0,0,0,0.5);";
    div.innerHTML = '<div id="bts_status_info">[GPO 自动选座已就绪]</div>';
    (targetDoc.body || targetDoc.documentElement).appendChild(div);
  }

  function updateStatusOverlay(data) {
    let targetDoc = document;
    try { if (window.top && window.top.document) targetDoc = window.top.document; } catch {}
    let div = targetDoc.getElementById("bts_status_info");
    if (!div) { createStatusOverlay(); div = targetDoc.getElementById("bts_status_info"); }
    if (div) {
      const isSwitchOn = I.cfg.switchEnabled ? '<span style="color:#0f0">ON</span>' : '<span style="color:#f55">OFF</span>';
      let html = `<div>自动换区: ${isSwitchOn}</div>`;
      if (data.curBlock) html += `<div>区域 ID: ${data.curBlock}</div>`;
      if (data.switchMs !== undefined) html += `<div>换区時間: ${Math.round(data.switchMs)}ms</div>`;
      div.innerHTML = html;
    }
  }

  function logToOverlay(msg, level = "log") {
    // 根据用户要求，不再显示详细日志滚动，仅打印到控制台
  }

  function pickRandomAvailableSeatOnPage(preFilteredEls) {
    const els = preFilteredEls || Array.from(document.querySelectorAll('.SeatN')).filter(el => el.getAttribute('onclick')?.includes('SelectSeat'));
    if (!els.length) return false;
    const idx = Math.floor(Math.random() * els.length);
    const el = els[idx];
    const seat = parseSeatFromElement(el);
    emit("warn", "AUTO_PICK_TRY_CLICK", { seat, note: `已自動嘗試點擊座位: ${seat?.seatNo || "未知"} (${seat?.seatGrade || "未知"})` });
    window.setTimeout(() => {
        try { el.click(); emit("warn", "AUTO_PICK_CLICKED", { note: "已執行點擊座位，鎖定中。" }); tryConfirmByFnSelect(); } catch (e) { emit("error", "AUTO_PICK_CLICK_FAILED", { error: String(e) }); }
    }, (I.cfg.delayMs || 0) + Math.random() * (I.cfg.clickJitterMs || 0));
    return true;
  }

  function tryAutoPickSeatOnSeatDetailPage() {
    I.syncCaptchaVerifiedFromStorage?.();
    const u = toUrl(location.href);
    const curBlock = u ? String(u.searchParams.get("Block") || "") : "";
    if (!curBlock) return;
    updateStatusOverlay({ curBlock });
    if (curBlock === "RGN000") {
      if (!store.captchaVerified) return;
      const doneKey = `seat:rgn000_blocks_listed_done:${String(I?.ctx?.sessionId || "")}`;
      if (once?.has?.(doneKey)) return;
      const html = document?.documentElement?.outerHTML || "";
      const blocks = Array.isArray(I.parseBlocksFromRgn000Html?.(html)) ? I.parseBlocksFromRgn000Html(html) : [];
      if (!blocks.length) { window.setTimeout(() => tryAutoPickSeatOnSeatDetailPage(), 250); return; }
      mergeBlocksFromMapIntoStore(blocks);
      once?.add?.(doneKey);
      emit("log", "SEAT_BLOCKS_LISTED", { blocksCount: blocks.length, note: "已解析到分区ID列表。" });
      return;
    }
    const blockKey = `seat:block_loop_started:${curBlock}`;
    if (once && once.has && once.has(blockKey)) return;
    try { once && once.add && once.add(blockKey); } catch {}
    const start = Date.now();
    const tryOnce = () => {
      const pollMs = I.cfg.pollIntervalMs || 500;
      if (!I.cfg.enabled) { window.setTimeout(tryOnce, pollMs); return; }
      if (!store.captchaVerified) { I.syncCaptchaVerifiedFromStorage?.(); if (!store.captchaVerified) { updateStatusOverlay({ curBlock }); window.setTimeout(tryOnce, pollMs); return; } emit("log", "AUTO_PICK_RESUMED", { note: "檢測到驗證碼已通過。" }); }
      if (store.isPicking) { window.setTimeout(tryOnce, 500); return; }
      
      // 1. 自动换区逻辑
      if (I.cfg.switchEnabled) {
        const finalIntervalMs = (I.cfg.switchIntervalSec || 3) * 1000 + (Math.random() * (I.cfg.switchJitterMs || 0));
        const elapsed = Date.now() - start;
        updateStatusOverlay({ curBlock, switchMs: finalIntervalMs });

        if (elapsed > finalIntervalMs) {
          emit("warn", "AUTO_SWITCH_BLOCK", { block: curBlock, note: `换区超时，尝试切换分区。` });
          
          let allBlocksForSwitch = store.allBlocks || []; // 獲取所有已知的 blocks
          // 如果分區列表為空，強制從全域上下文重新掃描一次
          if (allBlocksForSwitch.length === 0) {
              emit("log", "AUTO_RETRY_SCAN_BLOCKS", { note: "分區列表為空，強制從全域上下文重新掃描。" });
              I.tryListBlocksFromRgn000Anywhere({ reason: "auto_switch_retry" });
              allBlocksForSwitch = store.allBlocks || []; // 重新獲取可能已填充的 blocks
          }
          
          let effectiveBlocks = allBlocksForSwitch;
          const targetBlocks = (I.cfg.switchTargetBlocks || "").split(",").map(b => b.trim()).filter(Boolean);
          // 如果用戶指定了目標分區，則從所有分區中篩選
          if (targetBlocks.length > 0) {
              effectiveBlocks = allBlocksForSwitch.filter(b => targetBlocks.includes(b));
              if (effectiveBlocks.length === 0) {
                  emit("warn", "AUTO_SWITCH_FAILED", { note: "未能找到指定分區，請檢查設定。", targetBlocks, allBlocksForSwitch });
                  window.setTimeout(tryOnce, pollMs); // 等待下一次輪詢
                  return;
              }
          }
          
          emit("log", "DEBUG_BLOCK_LIST", { allBlocksForSwitch, effectiveBlocks, curBlock, note: `Block list size: ${effectiveBlocks.length}, Cur: ${curBlock}` });

          const idx = effectiveBlocks.indexOf(curBlock);
          const nextBlock = idx >= 0 && idx < effectiveBlocks.length - 1 ? effectiveBlocks[idx + 1] : effectiveBlocks[0];
          
          emit("log", "DEBUG_NEXT_BLOCK", { nextBlock, idx, curBlock, effectiveBlocks });
          
          if (nextBlock) {
            emit("log", "AUTO_SWITCH_TARGET", { nextBlock, curBlock });
            if (nextBlock === curBlock) {
              emit("log", "AUTO_REFRESH_BLOCK", { block: nextBlock, note: "指定區域僅有一個或列表循環，執行重複進入以刷新。" });
              const k = `seat:block_loop_started:${curBlock}`;
              try { once && once.delete && once.delete(k); } catch {}
            } else {
              emit("log", "AUTO_SWITCH_TO", { nextBlock });
            }
            I.openBlockInSeatFrame(nextBlock); 
            return;
          } else {
            emit("warn", "AUTO_SWITCH_FAILED", { note: "未能找到下一个分区，可能分区列表为空。", allBlocksForSwitch, effectiveBlocks });
          }
        }
      }
      
      const els = Array.from(document.querySelectorAll('.SeatN')).filter(el => el.getAttribute('onclick')?.includes('SelectSeat'));
      if (els.length > 0) {
        store.isPicking = true;
        pickRandomAvailableSeatOnPage(els);
        window.setTimeout(() => { store.isPicking = false; tryOnce(); }, I.cfg.clickCooldownMs || 1500);
        return;
      }
      window.setTimeout(tryOnce, pollMs);
    };
    window.setTimeout(tryOnce, 500);
  }

  I.openBlockInSeatFrame = openBlockInSeatFrame;
  I.tryConfirmByFnSelect = tryConfirmByFnSelect;
  I.tryListBlocksFromRgn000Anywhere = tryListBlocksFromRgn000Anywhere;
  I.parseSeatFromElement = parseSeatFromElement;
  I.pickRandomAvailableSeatOnPage = pickRandomAvailableSeatOnPage;
  I.tryAutoPickSeatOnSeatDetailPage = tryAutoPickSeatOnSeatDetailPage;
  I.updateStatusOverlay = updateStatusOverlay;
  I.logToOverlay = logToOverlay;
})();