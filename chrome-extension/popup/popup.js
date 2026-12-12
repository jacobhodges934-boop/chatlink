const dot = document.getElementById("dot");
const statusText = document.getElementById("statusText");
const tabList = document.getElementById("tabList");
const refreshBtn = document.getElementById("refreshBtn");
const reconnectBtn = document.getElementById("reconnectBtn");

const AI_HOSTNAMES = new Set([
  "chat.openai.com",
  "chatgpt.com",
  "gemini.google.com",
  "grok.com",
  "chat.deepseek.com",
]);

const PLATFORM_NAMES = {
  "chat.openai.com": "ChatGPT",
  "chatgpt.com": "ChatGPT",
  "gemini.google.com": "Gemini",
  "grok.com": "Grok",
  "chat.deepseek.com": "DeepSeek",
};

async function checkConnection() {
  // Ask the background service worker for its current connection state.
  // Do NOT open a WebSocket from the popup — it would steal the background's
  // client slot on the server and invalidate the real connection.
  try {
    const res = await chrome.runtime.sendMessage({ type: "get_status" });
    return Boolean(res?.connected);
  } catch {
    return false;
  }
}

async function loadTabs() {
  const tabs = await chrome.tabs.query({});
  const aiTabs = tabs.filter((tab) => {
    if (!tab.url) return false;
    try {
      return AI_HOSTNAMES.has(new URL(tab.url).hostname);
    } catch {
      return false;
    }
  });

  if (aiTabs.length === 0) {
    tabList.innerHTML = '<div class="empty-state">No AI chat tabs open</div>';
    return;
  }

  const readinessLabels = {
    ready: "Ready", busy: "Busy / draft", loading: "Loading",
    sign_in: "Sign in", refresh: "Refresh tab", no_input: "No editor",
  };
  const items = await Promise.all(aiTabs.map(async tab => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "tab-item";
    item.dataset.tabId = tab.id;
    item.dataset.windowId = tab.windowId;
    const badge = document.createElement("span");
    badge.className = "platform-badge";
    badge.textContent = PLATFORM_NAMES[new URL(tab.url).hostname];
    const title = document.createElement("span");
    title.className = "tab-title";
    title.textContent = tab.title?.replace(/ - (ChatGPT|Gemini|Grok|DeepSeek).*/, "") || "Untitled";
    title.title = tab.title;
    const state = document.createElement("span");
    state.className = "page-state";
    const readiness = await chrome.runtime.sendMessage({ type: "probe_tab", tabId: tab.id }).catch(() => "refresh");
    state.textContent = readinessLabels[readiness] ?? "Refresh tab";
    item.append(badge, title, state);
    if (tab.active) {
      const indicator = document.createElement("span");
      indicator.className = "active-indicator";
      item.append(indicator);
    }
    return item;
  }));
  tabList.replaceChildren(...items);

  // Click to focus tab
  for (const item of tabList.querySelectorAll(".tab-item")) {
    item.addEventListener("click", async () => {
      const tabId = parseInt(item.dataset.tabId);
      const windowId = parseInt(item.dataset.windowId);
      await chrome.tabs.update(tabId, { active: true });
      await chrome.windows.update(windowId, { focused: true });
      window.close();
    });
  }
}

async function init() {
  const isConnected = await checkConnection();
  dot.className = `dot ${isConnected ? "connected" : "disconnected"}`;
  statusText.textContent = "Browser linked to MCP";
  if (!isConnected) {
    const issue = await chrome.runtime.sendMessage({ type: "last_connection_issue" }).catch(() => null);
    if (issue === "token_fetch_error") statusText.textContent = "Local service unreachable. Start the agent.";
    else if (issue === "token_fetch_fail") statusText.textContent = "Pairing failed. Check the local service.";
    else statusText.textContent = "Browser disconnected. Reconnect or reload the extension.";
  }

  // Show Reconnect button only when disconnected
  reconnectBtn.disabled = isConnected;
  reconnectBtn.style.display = isConnected ? "none" : "inline-block";

  await loadTabs();
}

reconnectBtn.addEventListener("click", async () => {
  reconnectBtn.disabled = true;
  reconnectBtn.textContent = "Connecting…";
  try {
    await chrome.runtime.sendMessage({ type: "force_reconnect" });
  } catch { /* background may have been restarted */ }
  // Give it a moment then re-check
  setTimeout(async () => {
    await init();
    reconnectBtn.textContent = "Reconnect";
  }, 2000);
});

refreshBtn.addEventListener("click", init);

document.getElementById("diagLink").addEventListener("click", (e) => {
  e.preventDefault();
  chrome.tabs.create({ url: chrome.runtime.getURL("diagnostics.html") });
});

init();
