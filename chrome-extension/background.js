/**
 * ChatLink background service worker.
 * Connects to the local MCP server via WebSocket and handles requests.
 * Modified: added chrome.storage.local diagnostics log system.
 */

const MCP_TOKEN_URL = "http://127.0.0.1:27182/token";
const MCP_SERVER_BASE = "ws://127.0.0.1:27182";
const PROTO_VERSION = 2;
const EXPECTED_EXTRACTOR_VERSION = 27;
const MAX_SEND_TEXT_LENGTH = 512 * 1024;
const connectionTimings = Object.freeze({
  reconnectMs: 3000,
  pingMs: 20000,
  keepaliveAlarmMinutes: 1,   // Chrome 116 minimum alarm period is 1 min (30s requires Chrome 120+)
  inactiveTabFocusDelayMs: 600,
  injectionProbeIntervalMs: 100,
  injectionProbeAttempts: 10,
});

const KEEPALIVE_ALARM = "chatlink-keepalive";
const VERSION = chrome.runtime.getManifest().version;
const MAX_LOG_ENTRIES = 200;

const AI_HOSTNAMES = new Set([
  "chat.openai.com","chatgpt.com","gemini.google.com",
  "grok.com","chat.deepseek.com",
]);

const PLATFORM_NAMES = {
  "chat.openai.com":"ChatGPT","chatgpt.com":"ChatGPT",
  "gemini.google.com":"Gemini","grok.com":"Grok","chat.deepseek.com":"DeepSeek",
};

let ws = null, reconnectTimer = null, pingTimer = null, connected = false;
const tabUrlCache = new Map(); // tabId → last known URL, for navigation detection

// ── Diagnostic log system ─────────────────────────────────────────────
async function diagLog(event, detail) {
  try {
    const { diagnostics } = await chrome.storage.local.get("diagnostics");
    const logs = (diagnostics || []).slice(-(MAX_LOG_ENTRIES - 1));
    logs.push({
      ts: new Date().toISOString(),
      event,
      detail: typeof detail === "string" ? detail : JSON.stringify(detail).slice(0, 500),
    });
    await chrome.storage.local.set({ diagnostics: logs, lastConnected: connected, lastUpdate: Date.now() });
  } catch (e) {
    console.warn("[ChatLink] Failed to write diagnostics log:", e);
  }
}

function classifyErrorCode(message) {
  const lower = String(message || "").toLowerCase();
  for (const code of ["TARGET_CHANGED", "NEW_CHAT_NOT_CONFIRMED", "DRAFT_PRESENT", "TASK_CONFLICT", "TAB_BUSY"]) {
    if (lower.startsWith(code.toLowerCase())) return code;
  }
  if (lower.includes("content script") || lower.includes("receiving end") || lower.includes("could not establish connection") || lower.includes("no response from content script")) {
    return "CONTENT_SCRIPT_MISSING";
  }
  if (lower.includes("input") || lower.includes("输入框")) return "INPUT_NOT_FOUND";
  if (lower.includes("提交确认超时") || lower.includes("submission") || lower.includes("confirm")) {
    return "SUBMISSION_NOT_CONFIRMED";
  }
  if (lower.includes("tab not found")) return "TAB_NOT_FOUND";
  return "UNKNOWN_ERROR";
}

function isRetryableErrorCode(code) {
  return code === "CONTENT_SCRIPT_MISSING" || code === "TAB_NOT_FOUND";
}

function sendError(requestId, stage, errOrMessage, details) {
  const message = errOrMessage && errOrMessage.message ? errOrMessage.message : String(errOrMessage);
  const code = classifyErrorCode(message);
  send({ type: "error", requestId, code, stage, message, retryable: isRetryableErrorCode(code), details });
}

function parseHostname(url) {
  try {
    return new URL(url).hostname;
  } catch (e) {
    return "";
  }
}

function isSupportedAiChatUrl(url) {
  if (!url) return false;
  let parsed;
  try {
    parsed = new URL(url);
  } catch (e) {
    return false;
  }
  if (!AI_HOSTNAMES.has(parsed.hostname) || parsed.protocol !== "https:" || parsed.port || parsed.username || parsed.password) return false;
  return true;
}

function platformForUrl(url) {
  if (!isSupportedAiChatUrl(url)) return "";
  let parsed;
  try {
    parsed = new URL(url);
  } catch (e) {
    return "";
  }
  const host = parsed.hostname;
  return PLATFORM_NAMES[host] ?? host;
}

async function clearDiagLog() {
  await chrome.storage.local.remove(["diagnostics", "lastConnected", "lastUpdate"]);
  await diagLog("init", "Diagnostics log started v" + VERSION);
}

// ── Keepalive alarm ─────────────────────────────────────────────────────
chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: connectionTimings.keepaliveAlarmMinutes });

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== KEEPALIVE_ALARM) return;
  // Only log state changes, not every keepalive (~4800/day saved)
  if (!connected) {
    connect();
  } else if (ws && ws.readyState === WebSocket.OPEN) {
    send({ type: "ping" });
  }
});

// ── Tab lifecycle listeners — notify server immediately on close/navigate ──
chrome.tabs.onRemoved.addListener((tabId) => {
  tabUrlCache.delete(tabId);
  if (connected && ws && ws.readyState === WebSocket.OPEN) {
    send({ type: "tab_closed", tabId });
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo.url) return;
  if (!connected || !ws || ws.readyState !== WebSocket.OPEN) return;
  // Notify if tab navigated to a different host.
  // Use cached previous URL because tab.url is already the new URL at this point.
  const newHost = parseHostname(changeInfo.url);
  const prevUrl = tabUrlCache.get(tabId);
  const oldHost = prevUrl ? parseHostname(prevUrl) : "";
  tabUrlCache.set(tabId, changeInfo.url);
  if (oldHost && oldHost !== newHost) {
    send({ type: "tab_navigated", tabId, url: changeInfo.url });
  }
});

// ── WebSocket connection ────────────────────────────────────────────────
async function fetchToken() {
  try {
    const res = await fetch(MCP_TOKEN_URL);
    if (!res.ok) {
      await diagLog("token_fetch_fail", "HTTP " + res.status + " " + res.statusText);
      return null;
    }
    const text = await res.text();
    if (!text || text.length < 10) {
      await diagLog("token_fetch_fail", "empty or short token: " + text.length + " chars");
      return null;
    }
    await diagLog("token_fetch_ok", "token len=" + text.length);
    return text;
  } catch (e) {
    await diagLog("token_fetch_error", e.message);
    return null;
  }
}

async function connect() {
  if (ws) {
    try {
      ws.close();
    } catch (e) {
      await diagLog("ws_close_error", e.message || String(e));
    }
    ws = null;
  }
  connected = false;
  updateBadge(false);
  await diagLog("connect", "attempting...");

  const token = await fetchToken();
  if (!token) { await diagLog("connect_fail", "no token, scheduling retry in " + connectionTimings.reconnectMs + "ms"); scheduleReconnect(); return; }

  try {
    ws = new WebSocket(MCP_SERVER_BASE + "?token=" + encodeURIComponent(token));
  } catch (e) {
    await diagLog("ws_ctor_error", e.message);
    scheduleReconnect();
    return;
  }

  const connection = ws;
  ws.addEventListener("open", async () => {
    if (ws !== connection) return;
    connected = true;
    clearTimeout(reconnectTimer);
    clearInterval(pingTimer);
    send({ type: "connected", version: VERSION });
    updateBadge(true);
    await diagLog("ws_open", "WebSocket connected, badge=ON");
    pingTimer = setInterval(() => {
      if (ws && ws.readyState === WebSocket.OPEN) send({ type: "ping" });
    }, connectionTimings.pingMs);
  });

  ws.addEventListener("message", (event) => {
    if (ws !== connection) return;
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch (e) {
      diagLog("ws_bad_json", e.message || String(e));
      return;
    }
    handleServerMessage(msg);
  });

  ws.addEventListener("close", async (event) => {
    if (ws !== connection) return;
    connected = false;
    ws = null;
    clearInterval(pingTimer);
    pingTimer = null;
    updateBadge(false);
    await diagLog("ws_close", "code=" + event.code + " reason=" + event.reason + " wasClean=" + event.wasClean);
    scheduleReconnect();
  });

  ws.addEventListener("error", async (e) => {
    await diagLog("ws_error", "WebSocket error event fired");
  });
}

function send(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ ...msg, protocolVersion: PROTO_VERSION }));
  }
}

function scheduleReconnect() {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(connect, connectionTimings.reconnectMs);
}

function updateBadge(isConnected) {
  chrome.action.setBadgeText({ text: isConnected ? "ON" : "OFF" });
  chrome.action.setBadgeBackgroundColor({ color: isConnected ? "#22c55e" : "#6b7280" });
}

// ── Tab send queue & dedup cache ───────────────────────────────────────
const tabSendQueues = new Map();
const completedSendOps = new Map();
const inFlightSendOps = new Set(); // prevent concurrent same-operation sends
const SEND_OP_TTL_MS = 60 * 60 * 1000;
const DEDUP_STORAGE_KEY = "completedSendOps";

// Restore dedup cache from session storage on Service Worker startup
const dedupReady = (async function restoreDedupCache() {
  try {
    const stored = await chrome.storage.session.get(DEDUP_STORAGE_KEY);
    const entries = stored[DEDUP_STORAGE_KEY];
    if (Array.isArray(entries)) {
      const now = Date.now();
      for (const entry of entries) {
        if (entry && entry.op && now - entry.ts < SEND_OP_TTL_MS) {
          completedSendOps.set(entry.op, { ts: entry.ts, result: entry.result });
        }
      }
    }
  } catch (_) { /* storage unavailable — continue with empty cache */ }
})();

function enqueueTabSend(tabId, fn) {
  const prev = tabSendQueues.get(tabId) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  tabSendQueues.set(tabId, next);
  const clear = () => { if (tabSendQueues.get(tabId) === next) tabSendQueues.delete(tabId); };
  next.then(clear, clear);
  return next;
}

function getDedupResult(operationId) {
  if (!operationId) return null;
  // Reject concurrent in-flight duplicates
  if (inFlightSendOps.has(operationId)) throw new Error("TAB_BUSY: this operation is already in flight.");
  const c = completedSendOps.get(operationId);
  if (!c) return null;
  if (Date.now() - c.ts > SEND_OP_TTL_MS) { completedSendOps.delete(operationId); return null; }
  return c.result;
}

function setDedupResult(operationId, result) {
  if (!operationId) return;
  completedSendOps.set(operationId, { ts: Date.now(), result });
  for (const [key, entry] of completedSendOps) {
    if (Date.now() - entry.ts >= SEND_OP_TTL_MS || completedSendOps.size > 128) completedSendOps.delete(key);
  }
  // Persist to session storage so cache survives Service Worker restart
  try {
    const entries = [];
    completedSendOps.forEach((v, k) => {
      if (Date.now() - v.ts < SEND_OP_TTL_MS) {
        entries.push({ op: k, ts: v.ts, result: v.result });
      }
    });
    chrome.storage.session.set({ [DEDUP_STORAGE_KEY]: entries }).catch(() => {});
  } catch (_) { /* storage unavailable — continue with memory-only */ }
}

// ── Server message handlers ─────────────────────────────────────────────

// ── Protocol validation guards (lightweight, no Zod) ────────────────────
const SUPPORTED_SERVER_TYPES = new Set(["list_ai_tabs", "open_conversation", "list_all_tabs", "get_chat", "get_page", "get_artifacts", "send_message", "dom_dump"]);
const MAX_REQ_ID = 128;

function validateServerMessage(msg) {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
    console.warn("[ChatLink] Invalid server message: not a plain object");
    return false;
  }
  if (msg.protocolVersion !== PROTO_VERSION) {
    console.warn("[ChatLink] Protocol version mismatch:", msg.protocolVersion);
    diagLog("protocol_version_mismatch", { received: msg.protocolVersion, expected: PROTO_VERSION });
    try { ws?.close(4001, "PROTOCOL_VERSION_MISMATCH"); } catch (_) {}
    return false;
  }
  if (typeof msg.type !== "string" || !SUPPORTED_SERVER_TYPES.has(msg.type)) {
    console.warn("[ChatLink] Unsupported message type:", msg.type);
    return false;
  }
  if (typeof msg.requestId !== "string" || msg.requestId.length > MAX_REQ_ID) {
    console.warn("[ChatLink] Invalid or oversized requestId");
    return false;
  }
  if (msg.type === "send_message") {
    if (typeof msg.text !== "string" || msg.text.length === 0 || msg.text.length > MAX_SEND_TEXT_LENGTH) {
      console.warn("[ChatLink] send_message text is empty or exceeds the wire limit");
      return false;
    }
    if (msg.confirmation !== undefined && msg.confirmation !== "dispatch" && msg.confirmation !== "confirmed") {
      console.warn("[ChatLink] Invalid confirmation value:", msg.confirmation);
      return false;
    }
    if (msg.startNewChat !== undefined && typeof msg.startNewChat !== "boolean") {
      console.warn("[ChatLink] Invalid startNewChat value:", msg.startNewChat);
      return false;
    }
  }
  if ((msg.type === "get_chat" || msg.type === "get_page" || msg.type === "get_artifacts" || msg.type === "dom_dump") && msg.tabId !== undefined) {
    if (!Number.isInteger(msg.tabId) || msg.tabId <= 0) {
      console.warn("[ChatLink] Invalid tabId:", msg.tabId);
      return false;
    }
  }
  return true;
}
function handleServerMessage(raw) {
  if (!validateServerMessage(raw)) {
    diagLog("invalid_server_message", { type: raw && raw.type, problem: "validation failed" });
    return;
  }
  const msg = raw;
  switch (msg.type) {
    case "list_ai_tabs":    return handleListAiTabs(msg.requestId, msg.probe);
    case "open_conversation": return handleOpenConversation(msg.requestId, msg.url);
    case "list_all_tabs":   return handleListAllTabs(msg.requestId);
    case "get_chat":        return handleGetContent(msg.requestId, msg.tabId, "chat", msg.sinceIndex);
    case "get_page":        return handleGetContent(msg.requestId, msg.tabId, "page");
    case "get_artifacts":   return handleGetArtifacts(msg.requestId, msg.tabId, msg.includeLinks ?? false, msg.maxLinks ?? 10);
    case "send_message":    return handleSendMessage(msg.requestId, msg.tabId, msg.text, msg.platform, msg.operationId, msg.confirmation, msg.startNewChat ?? false, msg.expectedUrl);
    case "dom_dump":        return handleDomDump(msg.requestId, msg.tabId);
    default:
      console.warn("[ChatLink] Unknown message type:", msg.type);
  }
}

async function handleListAllTabs(requestId) {
  try {
    const allTabs = await chrome.tabs.query({});
    const tabs = allTabs
      .filter((tab) => tab.url && !tab.url.startsWith("chrome://") && !tab.url.startsWith("chrome-extension://"))
      .map((tab) => {
        return { tabId: tab.id, url: tab.url, title: tab.title ?? "", platform: platformForUrl(tab.url), active: tab.active, windowId: tab.windowId };
    });
    send({ type: "all_tabs_result", requestId, tabs });
  } catch (err) { sendError(requestId, "background.list_all_tabs", err); }
}

function describeTab(tab) {
  return {
    tabId: tab.id, url: tab.url, title: tab.title ?? "", platform: platformForUrl(tab.url),
    active: tab.active, windowId: tab.windowId,
  };
}

function pageAddress(value) {
  const url = new URL(value);
  return url.origin + (url.pathname.replace(/\/+$/, "") || "/");
}

async function probeTab(tab) {
  if (tab.status === "loading") return "loading";
  const info = await chrome.tabs.sendMessage(tab.id, { type: "__CHATLINK_DIAGNOSTICS__", probe: true }).catch(() => null);
  if (info?.version !== EXPECTED_EXTRACTOR_VERSION || info.cfgName !== platformForUrl(tab.url).toLowerCase()) return "refresh";
  return info.readiness ?? "refresh";
}

async function handleListAiTabs(requestId, probe) {
  try {
    const allTabs = await chrome.tabs.query({});
    const tabs = await Promise.all(allTabs.filter(tab => isSupportedAiChatUrl(tab.url)).map(async tab => ({
      ...describeTab(tab), readiness: probe ? await probeTab(tab) : undefined,
    })));
    send({ type: "ai_tabs_result", requestId, tabs });
  } catch (err) { sendError(requestId, "background.list_ai_tabs", err); }
}

async function handleOpenConversation(requestId, address) {
  try {
    const paths = {
      ChatGPT: /^\/(?:g\/[^/]+\/)?c\/[\w-]+$/,
      Gemini: /^\/(?:u\/\d+\/)?app\/[\w-]+$/,
      DeepSeek: /^\/a\/chat\/s\/[\w-]+$/,
      Grok: /^\/(?:c|chat)\/[\w-]+$/,
    };
    const platform = platformForUrl(address);
    const fresh = ["https://chatgpt.com/", "https://gemini.google.com/app",
      "https://chat.deepseek.com/", "https://grok.com/"].includes(address);
    if (!platform || (!fresh && !paths[platform].test(new URL(address).pathname)) || pageAddress(address) !== address) {
      throw new Error("TARGET_CHANGED: expected a private conversation or supported start page.");
    }
    const opened = await chrome.tabs.create({ url: address, active: false });
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      const tab = await chrome.tabs.get(opened.id);
      if (tab.status === "complete" && tab.url && tab.url !== "about:blank") {
        if (pageAddress(tab.url) !== address) throw new Error("TARGET_CHANGED: check the login and conversation URL.");
        const info = await ensureContentScript(tab.id);
        if (info.cfgName !== platform.toLowerCase()) throw new Error("TARGET_CHANGED: unexpected chat platform.");
        if (fresh) {
          // The content script checks for a stable empty conversation again immediately before sending.
          if (await probeTab(tab) === "ready") {
            send({ type: "conversation_opened", requestId, tab: describeTab(tab) });
            return;
          }
          await sleep(200);
          continue;
        }
        const chat = await chrome.tabs.sendMessage(tab.id, { type: "EXTRACT_CHAT", sinceIndex: 0 });
        if (chat?.url && pageAddress(chat.url) === address && chat.extractionMeta?.confidence !== "low" &&
            chat.messages?.some(turn => turn.role === "user")) {
          send({ type: "conversation_opened", requestId, tab: describeTab(tab) });
          return;
        }
      }
      await sleep(200);
    }
    throw new Error("Chat page is not ready. Check login and refresh the tab.");
  } catch (err) { sendError(requestId, "background.open_conversation", err); }
}

async function handleGetContent(requestId, targetTabId, mode, sinceIndex) {
  try {
    let tab;
    if (targetTabId) {
      tab = await chrome.tabs.get(targetTabId);
    } else if (mode === "chat") {
      const allTabs = await chrome.tabs.query({});
      const aiTabs = allTabs.filter((t) => {
        return isSupportedAiChatUrl(t.url);
      });
      if (aiTabs.length === 0) { sendError(requestId, "background.get_content.find_tab", "No AI chat tabs are open."); return; }
      tab = aiTabs.find((t) => t.active) ?? aiTabs[0];
    } else {
      const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (!activeTab) { sendError(requestId, "background.get_content.find_tab", "No active tab found."); return; }
      tab = activeTab;
    }
    if (!tab?.id) { sendError(requestId, "background.get_content.find_tab", "Tab not found."); return; }
    if (mode === "chat" && !isSupportedAiChatUrl(tab.url)) {
      sendError(requestId, "background.get_content.find_tab", "Target tab is not a supported AI chat page. Use get_page_content for non-chat pages.");
      return;
    }

    let result;
    if (mode === "chat") {
      // Content script is authoritative — has per-platform extractors, stop/busy/error detection
      await ensureContentScript(tab.id);
      result = await chrome.tabs.sendMessage(tab.id, { type: "EXTRACT_CHAT", sinceIndex: sinceIndex ?? 0 }).catch(() => null);
    } else {
      // Content script also handles generic page extraction
      await ensureContentScript(tab.id);
      result = await chrome.tabs.sendMessage(tab.id, { type: "EXTRACT_PAGE" }).catch(() => null);
    }
    if (!result) { sendError(requestId, "background.get_content.content_script", "No response from content script."); return; }
    if (result.error) { sendError(requestId, "background.get_content.content_script", result.error); return; }

    const host = parseHostname(tab.url);
    const platform = platformForUrl(tab.url) || PLATFORM_NAMES[host] || host || "Unknown";

    if (result.type === "page") {
      send({ type: "page_result", requestId, content: { tabId: tab.id, platform, url: result.url, title: result.title, text: result.text, extractedAt: result.extractedAt } });
    } else {
      send({ type: "chat_result", requestId, content: { tabId: tab.id, platform: result.platform ?? platform, url: result.url, title: result.title, messages: result.messages, extractedAt: result.extractedAt, isGenerating: result.isGenerating, errorState: result.errorState, totalMessageCount: result.totalMessageCount, extractionMeta: result.extractionMeta } });
    }
  } catch (err) { sendError(requestId, "background.get_content", err); }
}

async function handleGetArtifacts(requestId, targetTabId, includeLinks, maxLinks) {
  try {
    let tab;
    if (targetTabId) { tab = await chrome.tabs.get(targetTabId); }
    else {
      const allTabs = await chrome.tabs.query({});
      const claudeTabs = allTabs.filter((t) => t.url && parseHostname(t.url) === "claude.ai");
      if (claudeTabs.length === 0) { sendError(requestId, "background.get_artifacts.find_tab", "No claude.ai tabs are open."); return; }
      tab = claudeTabs.find((t) => t.active) ?? claudeTabs[0];
    }
    if (!tab?.id) { sendError(requestId, "background.get_artifacts.find_tab", "Tab not found."); return; }
    const hostname = parseHostname(tab.url);
    if (hostname !== "claude.ai") { sendError(requestId, "background.get_artifacts.find_tab", "Tab is on " + hostname + ", not claude.ai."); return; }

    await ensureContentScript(tab.id);
    let result = await chrome.tabs.sendMessage(tab.id, { type: "EXTRACT_ARTIFACTS", includeLinks, maxLinks }).catch(() => null);
    if (!result && !tab.active) {
      await chrome.tabs.update(tab.id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
      await sleep(600);
      result = await chrome.tabs.sendMessage(tab.id, { type: "EXTRACT_ARTIFACTS", includeLinks, maxLinks }).catch(() => null);
    }
    if (!result) { sendError(requestId, "background.get_artifacts.content_script", "No response from content script."); return; }
    if (result.error) { sendError(requestId, "background.get_artifacts.content_script", result.error); return; }
    send({ type: "artifacts_result", requestId, content: { tabId: tab.id, platform: "Claude", url: result.url, title: result.title, artifacts: result.artifacts, count: result.count, extractedAt: result.extractedAt, note: result.note ?? null } });
  } catch (err) { sendError(requestId, "background.get_artifacts", err); }
}

async function handleDomDump(requestId, targetTabId) {
  try {
    let tab;
    if (targetTabId) { tab = await chrome.tabs.get(targetTabId); }
    else {
      const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      tab = activeTab;
    }
    if (!tab?.id) { sendError(requestId, "background.dom_dump", "Tab not found."); return; }
    await ensureContentScript(tab.id);
    const result = await chrome.tabs.sendMessage(tab.id, { type: "__CHATLINK_DOM_DUMP__" }).catch(() => null);
    if (!result) { sendError(requestId, "background.dom_dump", "No response from content script."); return; }
    send({ type: "dom_dump_result", requestId, content: { tabId: tab.id, url: tab.url ?? "", title: tab.title ?? "", ...result } });
  } catch (err) { sendError(requestId, "background.dom_dump", err); }
}

const injectionPromises = new Map();

async function ensureContentScript(tabId) {
  // Dedup: return existing injection promise for this tab
  const existing = injectionPromises.get(tabId);
  if (existing) return existing;

  const promise = (async () => {
    // Try existing content script first
    let ready = await chrome.tabs.sendMessage(tabId, { type: "__CHATLINK_DIAGNOSTICS__" }).catch(() => null);
    if (ready?.version === EXPECTED_EXTRACTOR_VERSION) return ready;

    if (ready?.version !== undefined) {
      await diagLog("extractor_version_mismatch", {
        tabId,
        received: ready.version,
        expected: EXPECTED_EXTRACTOR_VERSION,
      });
    }

    // Not injected yet — force injection
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content-scripts/extractor.js"] });

    // Poll until ready
    for (let i = 0; i < connectionTimings.injectionProbeAttempts; i++) {
      await new Promise(r => setTimeout(r, connectionTimings.injectionProbeIntervalMs));
      ready = await chrome.tabs.sendMessage(tabId, { type: "__CHATLINK_DIAGNOSTICS__" }).catch(() => null);
      if (ready?.version === EXPECTED_EXTRACTOR_VERSION) return ready;
    }

    throw new Error(
      "Chat page content script version mismatch after injection. Expected " +
      EXPECTED_EXTRACTOR_VERSION + ", received " + String(ready?.version ?? "none") + "."
    );
  })();

  injectionPromises.set(tabId, promise);
  const clear = () => injectionPromises.delete(tabId);
  promise.then(clear, clear);
  return promise;
}

async function handleSendMessage(requestId, targetTabId, text, platform, operationId, confirmation, startNewChat, expectedUrl) {
  let reserved = false;
  try {
    if (!text?.trim() || !targetTabId || !platform || !expectedUrl || !operationId) {
      throw new Error("TARGET_CHANGED: a complete destination and operation ID are required.");
    }
    await dedupReady;
    const previous = getDedupResult(operationId);
    if (previous) throw new Error("TASK_CONFLICT: this ID has already been dispatched. Check the original conversation.");
    inFlightSendOps.add(operationId);
    reserved = true;
    const result = await enqueueTabSend(targetTabId, async () => {
      const tab = await chrome.tabs.get(targetTabId);
      if (platformForUrl(tab.url).toLowerCase() !== platform || pageAddress(tab.url) !== expectedUrl) {
        throw new Error("TARGET_CHANGED: tab no longer matches the requested conversation.");
      }
      await ensureContentScript(tab.id);
      // Record dispatch before crossing into the page, including ambiguous disconnects.
      setDedupResult(operationId, { dispatched: true });
      return chrome.tabs.sendMessage(tab.id, {
        type: "SEND_MESSAGE", text: text.trim(), platform, expectedUrl,
        confirmation: confirmation ?? "confirmed", startNewChat: !!startNewChat,
      });
    });
    if (!result) throw new Error("No response from content script. Check the original tab.");
    if (result.error) throw new Error(result.error);
    if (result.platform !== platform || platformForUrl(result.url).toLowerCase() !== platform) {
      throw new Error("TARGET_CHANGED: unexpected page after submission.");
    }
    send({
      type: "send_message_result", requestId, success: !!result.ok, sent: !!result.sent,
      url: result.url, platform: result.platform, method: result.method, confirmationSignal: result.confirmationSignal,
    });
  } catch (err) {
    sendError(requestId, "background.send_message", err);
  } finally {
    if (reserved) inFlightSendOps.delete(operationId);
  }
}

// extractChatInline removed — content script extractor.js is now authoritative for chat extraction

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

// ── Popup status channel ────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "get_status") {
    sendResponse({ connected, readyState: ws?.readyState ?? null, version: VERSION });
    return false;
  }
  if (msg?.type === "probe_tab" && Number.isInteger(msg.tabId)) {
    chrome.tabs.get(msg.tabId).then(tab => isSupportedAiChatUrl(tab.url) ? probeTab(tab) : "refresh")
      .then(sendResponse, () => sendResponse("refresh"));
    return true;
  }
  if (msg?.type === "last_connection_issue") {
    chrome.storage.local.get("diagnostics").then(({ diagnostics }) => {
      const issue = (diagnostics ?? []).reverse().find(log => ["ws_close", "token_fetch_error", "token_fetch_fail"].includes(log.event));
      sendResponse(issue?.event ?? null);
    }, () => sendResponse(null));
    return true;
  }
  if (msg?.type === "force_reconnect") {
    clearTimeout(reconnectTimer);
    connect();
    sendResponse({ ok: true });
    return false;
  }
});

// ── Init ────────────────────────────────────────────────────────────────
updateBadge(false);
clearDiagLog().then(() => connect());
