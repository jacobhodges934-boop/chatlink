#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "http";
import { z } from "zod";
import { ExtensionBridge } from "./bridge.js";
import { ChatLinkError, type ChatLinkErrorCode, type StructuredError } from "./types.js";
import { resolveToken, getConfigPath } from "./config.js";
import { platforms, route } from "./conversation.js";
import { ConversationTasks } from "./tasks.js";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { SERVER_VERSION } from "./version.js";
import { MAX_SEND_TEXT_LENGTH } from "./protocol.js";

const HTTP_PORT = 27183;
const processArgs = process.argv.slice(2);
const daemonMode = processArgs.includes("--daemon");
const HTTP_TOKEN = resolveToken();
const MAX_MCP_BODY_BYTES = 1_048_576; // 1 MB
const HTTP_SESSION_IDLE_TTL_MS = 30 * 60 * 1000;
const MAX_HTTP_SESSIONS = 10;

const bridge = new ExtensionBridge(HTTP_TOKEN);

const tasks = new ConversationTasks(bridge);
const tabIdParam = z.number().int().positive().optional().describe("Exact browser tab. Must match any URL and platform.");
const conversationParam = z.string().url().max(8192).optional()
  .describe("Private chat URL. Reuse that exact conversation, opening it in a background tab if closed.");
const operationParam = z.string().regex(/^[a-zA-Z0-9._-]{1,128}$/).optional()
  .describe("Unique per intentional send. Reuse this ID on retries. Prefer get_task_status to resume.");
const freshParam = z.boolean().default(false).describe("Require a blank conversation. An explicit platform can open a missing tab. Incompatible with conversationUrl.");

function forwardedReceipt(meta?: Record<string, unknown>) {
  return z.string().uuid().safeParse(meta?.["chatlink/receiptId"]).data;
}

function asToolResult(result: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
    ...(result.code ? { isError: true } : {}),
  };
}

const DEFAULT_CONTEXT_IGNORE_PATTERNS = [
  ".env",
  ".env.*",
  "**/.env",
  "**/.env.*",
];

let ignoredContextPatternsPromise: Promise<string[]> | null = null;

function structuredError(
  err: unknown,
  stage: string,
  fallbackCode: ChatLinkErrorCode = "UNKNOWN_ERROR",
  retryable = false
): StructuredError {
  if (err instanceof ChatLinkError) return err.toJSON();
  const message = err instanceof Error ? err.message : String(err);
  return {
    code: fallbackCode,
    stage,
    message,
    retryable,
    // Never include stack traces — they leak local paths and runtime internals
  };
}

function toolError(err: unknown, stage: string, fallbackCode: ChatLinkErrorCode = "UNKNOWN_ERROR", retryable = false) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(structuredError(err, stage, fallbackCode, retryable), null, 2) }],
    isError: true,
  };
}

function notConnectedError(stage: string) {
  return toolError(
    new ChatLinkError({
      code: "EXTENSION_DISCONNECTED",
      stage,
      message: "The MCP service is running. The browser bridge is disconnected. Check extension_status and reconnect the browser extension.",
      retryable: true,
    }),
    stage
  );
}

function validateBearerToken(req: IncomingMessage): { valid: boolean; reason?: string } {
  const auth = req.headers["authorization"];
  if (!auth) {
    return { valid: false, reason: "Missing Authorization header. Use: Authorization: Bearer <token>" };
  }
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return { valid: false, reason: "Invalid Authorization format. Use: Bearer <token>" };
  }
  const provided = match[1];
  if (Buffer.byteLength(provided, "utf8") !== Buffer.byteLength(HTTP_TOKEN, "utf8")) {
    return { valid: false, reason: "Invalid token" };
  }
  try {
    const valid = timingSafeEqual(Buffer.from(provided), Buffer.from(HTTP_TOKEN));
    return valid ? { valid: true } : { valid: false, reason: "Invalid token" };
  } catch {
    return { valid: false, reason: "Invalid token" };
  }
}

function globPatternToRegExp(pattern: string): RegExp {
  const normalized = pattern.replace(/\\/g, "/").replace(/^\/+/, "");
  let source = "";
  for (let i = 0; i < normalized.length; i++) {
    const char = normalized[i];
    const next = normalized[i + 1];
    if (char === "*" && next === "*") {
      source += ".*";
      i++;
    } else if (char === "*") {
      source += "[^/]*";
    } else {
      source += char.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
    }
  }
  return new RegExp(`^${source}$`);
}

function isIgnoredContextPath(filePath: string, patterns: string[]): boolean {
  const normalized = filePath
    .replace(/\\/g, "/")
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/^[ab]\//, "")
    .replace(/^\.?\//, "");
  const basename = normalized.split("/").pop() ?? normalized;

  return patterns.some((rawPattern) => {
    const pattern = rawPattern.trim().replace(/\\/g, "/").replace(/^\/+/, "");
    if (!pattern || pattern.startsWith("#") || pattern.startsWith("!")) return false;

    if (pattern.endsWith("/")) {
      const dir = pattern.slice(0, -1);
      return normalized === dir || normalized.startsWith(`${dir}/`) || normalized.includes(`/${dir}/`);
    }

    if (!pattern.includes("/") && !pattern.includes("*")) {
      return basename === pattern || normalized === pattern || normalized.includes(`/${pattern}/`);
    }

    if (!pattern.includes("/") && pattern.includes("*")) {
      return globPatternToRegExp(pattern).test(basename);
    }

    return globPatternToRegExp(pattern).test(normalized);
  });
}

function extractContextPaths(line: string): string[] {
  const trimmed = line.trim();
  const patterns = [
    /^diff --git a\/(.+?) b\/(.+)$/,
    /^(?:\+\+\+|---) [ab]\/(.+)$/,
    /^Index: (.+)$/,
    /^(?:File|Path):\s+(.+)$/i,
    /^#{1,6}\s+(?:File:\s*)?`?([^`]+?)`?\s*$/,
    /^```(?:[a-zA-Z0-9_-]+)?\s+(.+)$/,
    /^={3,}\s*(.+?)\s*={3,}$/,
  ];

  for (const pattern of patterns) {
    const match = trimmed.match(pattern);
    if (match) return match.slice(1).filter(Boolean);
  }
  return [];
}

async function loadIgnoredContextPatterns(): Promise<string[]> {
  if (!ignoredContextPatternsPromise) {
    ignoredContextPatternsPromise = (async () => {
      const candidates = [join(process.cwd(), ".gitignore"), join(process.cwd(), "..", ".gitignore")];
      const loaded: string[] = [];
      for (const candidate of candidates) {
        try {
          const content = await readFile(candidate, "utf8");
          loaded.push(
            ...content
              .split(/\r?\n/)
              .map((line) => line.trim())
              .filter((line) => line && !line.startsWith("#"))
          );
        } catch {
          // Missing .gitignore is fine; default secret-file patterns still apply.
        }
      }
      return Array.from(new Set([...DEFAULT_CONTEXT_IGNORE_PATTERNS, ...loaded]));
    })();
  }
  return ignoredContextPatternsPromise;
}

function stripIgnoredContextSections(context: string, patterns: string[]): { context: string; strippedPaths: string[] } {
  const strippedPaths = new Set<string>();
  const output: string[] = [];
  let skippingIgnoredFile = false;

  for (const line of context.split(/\r?\n/)) {
    const paths = extractContextPaths(line);
    if (paths.length > 0) {
      const ignoredPath = paths.find((path) => isIgnoredContextPath(path, patterns));
      if (ignoredPath) {
        skippingIgnoredFile = true;
        strippedPaths.add(ignoredPath.replace(/\\/g, "/").replace(/^[ab]\//, ""));
        continue;
      }
      skippingIgnoredFile = false;
    }

    if (!skippingIgnoredFile) output.push(line);
  }

  return { context: output.join("\n").trim(), strippedPaths: Array.from(strippedPaths) };
}

function findContextSecretFindings(context: string): string[] {
  const checks: Array<[string, RegExp]> = [
    ["private key block", /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/],
    ["OpenAI-style API key", /\bsk-[A-Za-z0-9_-]{20,}\b/],
    ["JWT token", /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/],
    ["GitHub token", /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/],
    ["AWS access key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
    ["password assignment", /^\s*["']?(?:password|passwd|pwd)["']?\s*[:=]\s*["']?[^"'\s]{6,}/im],
    ["secret env assignment", /^\s*[A-Z0-9_]*(?:API[_-]?KEY|SECRET|TOKEN|PASSWORD|PASS|PWD|CREDENTIAL)[A-Z0-9_]*\s*=\s*["']?[^"'\s]{6,}/im],
  ];

  return checks.filter(([, pattern]) => pattern.test(context)).map(([label]) => label);
}

async function sanitizeDelegateContext(context: string): Promise<{ context: string; strippedPaths: string[]; findings: string[] }> {
  const ignoredPatterns = await loadIgnoredContextPatterns();
  const stripped = stripIgnoredContextSections(context, ignoredPatterns);
  const findings = findContextSecretFindings(stripped.context);
  return { ...stripped, findings };
}

// ── Tool registration factory ──────────────────────────────────────────────
// Creates a fully-configured McpServer instance. Called once for stdio mode,
// or once per stateless HTTP session.

function registerTools(server: McpServer) {
  // ── list_ai_tabs ──────────────────────────────────────────────────────────
  server.tool(
    "list_ai_tabs",
    "List open ChatGPT, Gemini, DeepSeek, and Grok tabs. Use this to see which supported AI chats are currently open before pulling context.",
    {},
    async () => {
      if (!bridge.isConnected()) {
        return notConnectedError("list_ai_tabs.preflight");
      }

      try {
        const tabs = await bridge.listAiTabs();

        if (tabs.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: "No supported AI chat tabs are currently open. Open ChatGPT, Gemini, DeepSeek, or Grok in your browser and try again.",
              },
            ],
          };
        }

        const lines = tabs.map(
          (t, i) =>
            `${i + 1}. [${t.platform}] ${t.title}\n   Tab ID: ${t.tabId} | ${t.url}${t.active ? " (active)" : ""}`
        );

        return {
          content: [
            {
              type: "text",
              text: `Found ${tabs.length} AI chat tab(s):\n\n${lines.join("\n\n")}`,
            },
          ],
        };
      } catch (err) {
        return toolError(err, "list_ai_tabs");
      }
    }
  );

  // ── get_chat_context ────────────────────────────────────────────────────
  server.tool(
    "get_chat_context",
    "Read a chat only when the user asks to inspect it. Specify a tab or an exact conversation URL for multiple open chats.",
    {
      tabId: tabIdParam,
      conversationUrl: conversationParam,
      maxMessages: z
        .number()
        .optional()
        .default(50)
        .describe("Maximum number of messages to return (most recent). Default: 50."),
      summaryOnly: z
        .boolean()
        .optional()
        .default(false)
        .describe(
          "If true, return a brief summary instead of the full transcript. Useful for large chats."
        ),
    },
    async ({ tabId, conversationUrl, maxMessages, summaryOnly }) => {
      if (!bridge.isConnected()) {
        return notConnectedError("get_chat_context.preflight");
      }

      try {
        const tab = await tasks.target({ tabId, conversationUrl });
        const chat = await bridge.getChat(tab.tabId);
        if (chat.tabId !== tab.tabId || route(chat.url, tab.platform).url !== route(tab.url).url) {
          return toolError(new Error("The tab changed conversations during the read."), "get_chat_context", "TARGET_CHANGED");
        }
        let messages = chat.messages.slice(-(maxMessages ?? 50));

        if (messages.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: `No messages found in the ${chat.platform} chat. Make sure the chat is visible on screen and try again.`,
              },
            ],
          };
        }

        const header = `## Context from ${chat.platform}\n**Source:** ${chat.url}\n**Captured:** ${chat.extractedAt}\n**Messages:** ${messages.length}\n\n---\n\n`;

        if (summaryOnly) {
          const userMessages = messages.filter((m) => m.role === "user").map((m) => m.content);
          const summary = `Topics discussed:\n${userMessages.map((m) => `- ${m.slice(0, 120)}${m.length > 120 ? "…" : ""}`).join("\n")}`;
          return {
            content: [{ type: "text", text: header + summary }],
          };
        }

        const transcript = messages
          .map((m) => `**${m.role === "user" ? "You" : chat.platform}:** ${m.content}`)
          .join("\n\n");

        return {
          content: [{ type: "text", text: header + transcript }],
        };
      } catch (err) {
        return toolError(err, "get_chat_context");
      }
    }
  );

  // ── get_page_content ────────────────────────────────────────────────────
  server.tool(
    "get_page_content",
    "Fetch the full readable text content from any browser tab — not just AI chats. Works on documentation pages, GitHub issues, articles, Stack Overflow, any URL. If structured chat extraction is incomplete or fails, use this as a fallback to read the visible AI page text. If no tabId is provided it reads the currently active tab.",
    {
      tabId: z
        .number()
        .optional()
        .describe(
          "Specific tab ID to read (get from list_ai_tabs or ask user). Omit to read the currently active tab."
        ),
    },
    async ({ tabId }) => {
      if (!bridge.isConnected()) {
        return notConnectedError("get_page_content.preflight");
      }

      try {
        const page = await bridge.getPage(tabId);

        if (!page.text || page.text.length < 10) {
          return {
            content: [
              {
                type: "text",
                text: `No readable content found on "${page.title}". The page may require interaction or be behind a login.`,
              },
            ],
          };
        }

        const header = `## Page: ${page.title}\n**URL:** ${page.url}\n**Captured:** ${page.extractedAt}\n\n---\n\n`;
        return {
          content: [{ type: "text", text: header + page.text }],
        };
      } catch (err) {
        return toolError(err, "get_page_content");
      }
    }
  );

  // ── list_tabs ────────────────────────────────────────────────────────────
  server.tool(
    "list_tabs",
    "List ALL currently open browser tabs (not just AI chats). Useful when you want to get_page_content from a specific tab and need its tabId.",
    {},
    async () => {
      if (!bridge.isConnected()) {
        return notConnectedError("list_tabs.preflight");
      }

      try {
        const tabs = await bridge.listAllTabs();
        if (tabs.length === 0) {
          return { content: [{ type: "text", text: "No tabs found." }] };
        }
        const lines = tabs.map(
          (t, i) => `${i + 1}. [${t.platform || "page"}] ${t.title}\n   Tab ID: ${t.tabId} | ${t.url}${t.active ? " (active)" : ""}`
        );
        return {
          content: [{ type: "text", text: `${tabs.length} open tab(s):\n\n${lines.join("\n\n")}` }],
        };
      } catch (err) {
        return toolError(err, "list_tabs");
      }
    }
  );

  // ── extension_status ────────────────────────────────────────────────────
  server.tool(
    "extension_status",
    "Check local service, browser connection, versions and chat page readiness. Does not send messages.",
    { tabId: tabIdParam },
    async ({ tabId }) => {
      const diagnostics = bridge.diagnostics();
      const status = { service: "running", serverVersion: SERVER_VERSION, ...diagnostics };
      if (!diagnostics.connected) {
        return asToolResult({
          ...status, pages: null, ready: false,
          action: diagnostics.lastIssue
            ? "Reload the matching ChatLink extension and refresh the chat page."
            : "Open the ChatLink popup in Chrome or Edge and select Reconnect. Check the extension is enabled.",
        });
      }
      try {
        const tabs = await bridge.listAiTabs(true);
        const pages = tabs.filter(t => !tabId || t.tabId === tabId)
          .map(({ tabId, platform, readiness }) => ({ tabId, platform, readiness }));
        const ready = pages.some(page => page.readiness === "ready");
        let action = "Refresh the chat page and check its message box.";
        if (!pages.length) action = "Open a supported chat and check its tab ID.";
        else if (pages.some(page => page.readiness === "sign_in")) action = "Sign in on the indicated chat page.";
        else if (pages.every(page => page.readiness === "busy")) action = "Wait for the current reply to finish.";
        return asToolResult({ ...status, pages, ready, action: ready ? undefined : action });
      } catch (error) {
        return asToolResult({ ...status, ready: false, pages: null, issue: structuredError(error, "extension_status.probe"),
          action: "Reconnect the extension and refresh the target page." });
      }
    }
  );

  // ── dom_dump ────────────────────────────────────────────────────
  server.tool(
    "dom_dump",
    "Dump DOM structure of an AI chat page — returns tags, classes, data-testid, and text previews for message-like elements. Diagnostic tool for debugging platform adapters.",
    {
      tabId: z.number().optional().describe("Specific browser tab ID. Omit to use the active tab."),
    },
    async ({ tabId }) => {
      if (!bridge.isConnected()) {
        return notConnectedError("dom_dump.preflight");
      }
      try {
        const result = await bridge.domDump(tabId);
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      } catch (err) {
        return toolError(err, "dom_dump");
      }
    }
  );

  // ── send_chat_message ────────────────────────────────────────────────────
  server.tool(
    "send_chat_message",
    "Only for explicit browser message sends. Returns a receipt without waiting for a reply. Use get_task_status to read it.",
    {
      text: z.string().trim().min(1).max(MAX_SEND_TEXT_LENGTH),
      tabId: tabIdParam,
      conversationUrl: conversationParam,
      operationId: operationParam,
      startNewChat: freshParam,
      confirmation: z
        .enum(["dispatch", "confirmed"])
        .optional()
        .default("confirmed")
        .describe(
          "dispatch: return immediately after triggering send. confirmed: wait for page to confirm submission (default)."
        ),
    },
    async ({ text, ...options }, extra) => {
      if (!bridge.isConnected()) return notConnectedError("send_chat_message.preflight");
      try {
        return asToolResult(await tasks.start({ ...options, receiptId: forwardedReceipt(extra._meta), prompt: text, timeout: 25, waitForIdle: false, waitForReply: false }));
      } catch (err) {
        return toolError(err, "send_chat_message");
      }
    }
  );

  server.tool(
    "get_task_status",
    "Check or resume a retained task without sending anything. Use taskId from its receipt or your operationId. Retention is one hour in this server process.",
    {
      taskId: z.string().min(1).max(128),
      waitSeconds: z.number().int().min(0).max(900).default(0).describe("0 checks once. A positive value waits for verification."),
    },
    async ({ taskId, waitSeconds }) => {
      try {
        return asToolResult(await tasks.status(taskId, waitSeconds));
      } catch (err) {
        return toolError(err, "get_task_status");
      }
    }
  );

  // ── delegate_coding_task ──────────────────────────────────────────────────
  server.tool(
    "delegate_coding_task",
    "Only when explicitly asked to send to a browser AI chat. Mode names, comparisons and questions about features do not request a send. Checks the target, waits for idle and verifies the matching reply. Use get_task_status after a timeout.",
    {
      platform: z.enum(platforms),
      task: z.string().min(1).max(MAX_SEND_TEXT_LENGTH).describe("Exact message to send."),
      tabId: tabIdParam,
      conversationUrl: conversationParam,
      context: z.string().max(MAX_SEND_TEXT_LENGTH).optional().describe("Optional context: file contents, error logs, git diff."),
      timeout: z.number().int().min(5).max(900).default(180).describe("Seconds to wait, including pre-send idle time."),
      startNewChat: freshParam,
      operationId: operationParam,
      waitForReply: z.boolean().default(true).describe("False returns a task receipt after submission. Resume with get_task_status."),
    },
    async ({ task, context, ...options }, extra) => {
      if (!bridge.isConnected()) return notConnectedError("delegate_coding_task.preflight");
      try {
        // Scan task text for secrets before sending
        const taskFindings = findContextSecretFindings(task);
        if (taskFindings.length > 0) {
          return toolError(
            new ChatLinkError({
              code: "UNKNOWN_ERROR",
              stage: "delegate_coding_task.task_security",
              message:
                "Refusing to send delegate_coding_task because the task text appears to contain secrets (" +
                taskFindings.join(", ") +
                "). Remove secrets from the task and try again.",
              retryable: false,
              details: { findings: taskFindings },
            }),
            "delegate_coding_task.task_security"
          );
        }

        let prompt = task;
        if (context) {
          const sanitizedContext = await sanitizeDelegateContext(context);
          if (sanitizedContext.findings.length > 0) {
            return toolError(
              new ChatLinkError({
                code: "UNKNOWN_ERROR",
                stage: "delegate_coding_task.context_security",
                message:
                  "Refusing to send delegate_coding_task context because it appears to contain secrets. Remove secrets from the context and try again.",
                retryable: false,
                details: { findings: sanitizedContext.findings },
              }),
              "delegate_coding_task.context_security"
            );
          }
          prompt = "## Context\n\n" + sanitizedContext.context + "\n\n## Task\n\n" + task;
          if (sanitizedContext.strippedPaths.length > 0) {
            prompt =
              "Context note: omitted files matched .gitignore/default secret-file patterns: " +
              sanitizedContext.strippedPaths.join(", ") +
              "\n\n" +
              prompt;
          }
        }
        if (prompt.length > MAX_SEND_TEXT_LENGTH) {
          return toolError(
            new ChatLinkError({
              code: "INVALID_REQUEST",
              stage: "delegate_coding_task.prompt_size",
              message: "Combined task and context exceed the ChatLink wire limit.",
              retryable: false,
              details: { maxCharacters: MAX_SEND_TEXT_LENGTH, actualCharacters: prompt.length },
            }),
            "delegate_coding_task.prompt_size"
          );
        }
        return asToolResult(await tasks.start({ ...options, receiptId: forwardedReceipt(extra._meta), prompt, waitForIdle: true }));
      } catch (err) {
        return toolError(err, "delegate_coding_task");
      }
    }
  );
}
// ── Port ownership & lifecycle management ──────────────────────────────────
const CHATLINK_PORT = 27182;
const OWNER_FILE = join(tmpdir(), `chatlink-${CHATLINK_PORT}.owner.json`);
const instanceId = randomUUID();
let shuttingDown = false;
let parentMonitor: ReturnType<typeof setInterval> | undefined;

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (e: any) { return e?.code === "EPERM"; }
}

async function readPortOwner(): Promise<{ service: string; port: number; pid: number; parentPid: number; instanceId: string; startedAt: string } | null> {
  try {
    const c = JSON.parse(await readFile(OWNER_FILE, "utf8"));
    if (c.service !== "chatlink" || c.port !== CHATLINK_PORT || !c.pid || !c.parentPid || !c.instanceId) return null;
    return c;
  } catch (err) {
    process.stderr.write(`[ChatLink] Ignoring unreadable owner file: ${String(err)}\n`);
    return null;
  }
}
async function writePortOwner(): Promise<void> {
  const parentPid = daemonMode ? process.pid : process.ppid;
  await writeFile(OWNER_FILE, JSON.stringify({ service: "chatlink", port: CHATLINK_PORT, pid: process.pid, parentPid, instanceId, startedAt: new Date().toISOString() }, null, 2), { encoding: "utf8", mode: 0o600 });
}
async function removeOwnPortOwner(): Promise<void> {
  const o = await readPortOwner();
  if (o?.pid !== process.pid || o.instanceId !== instanceId) return;
  try {
    await unlink(OWNER_FILE);
  } catch (err) {
    process.stderr.write(`[ChatLink] Failed to remove owner file: ${String(err)}\n`);
  }
}
function sleep(ms: number): Promise<void> { return new Promise(r => setTimeout(r, ms)); }
async function waitForProcessExit(pid: number, timeoutMs = 2000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) { if (!isProcessAlive(pid)) return true; await sleep(100); }
  return !isProcessAlive(pid);
}

async function reclaimStaleChatLink(): Promise<void> {
  let owner = await readPortOwner();
  if (!owner || owner.pid === process.pid) return;
  if (!isProcessAlive(owner.pid)) {
    try {
      await unlink(OWNER_FILE);
    } catch (err) {
      process.stderr.write(`[ChatLink] Failed to remove stale owner file: ${String(err)}\n`);
    }
    return;
  }
  for (let i = 0; i < 20; i++) {
    if (!isProcessAlive(owner.pid)) {
      try {
        await unlink(OWNER_FILE);
      } catch (err) {
        process.stderr.write(`[ChatLink] Failed to remove stale owner file: ${String(err)}\n`);
      }
      return;
    }
    if (!isProcessAlive(owner.parentPid)) break;
    await sleep(100);
    const lo = await readPortOwner();
    if (lo && lo.instanceId !== owner.instanceId) owner = lo;
  }
  if (isProcessAlive(owner.parentPid)) return; // another session still alive
  process.stderr.write(`[ChatLink] Auto-reclaiming stale process PID=${owner.pid}\n`);
  try {
    process.kill(owner.pid, "SIGTERM");
  } catch (err) {
    process.stderr.write(`[ChatLink] Failed to signal stale process PID=${owner.pid}: ${String(err)}\n`);
  }
  if (!(await waitForProcessExit(owner.pid, 2000))) throw new Error(`Unable to terminate stale ChatLink PID=${owner.pid}`);
  const lo = await readPortOwner();
  if (lo?.instanceId === owner.instanceId) {
    try {
      await unlink(OWNER_FILE);
    } catch (err) {
      process.stderr.write(`[ChatLink] Failed to remove reclaimed owner file: ${String(err)}\n`);
    }
  }
}

async function shutdown(reason: string, exitCode = 0): Promise<never> {
  if (shuttingDown) process.exit(exitCode);
  shuttingDown = true;
  if (parentMonitor) { clearInterval(parentMonitor); parentMonitor = undefined; }
  process.stderr.write(`[ChatLink] Shutting down: ${reason}\n`);
  const force = setTimeout(() => process.exit(exitCode), 1500); force.unref();
  try {
    await bridge.close(reason);
  } catch (err) {
    process.stderr.write(`[ChatLink] Bridge close failed: ${String(err)}\n`);
  }
  try {
    await removeOwnPortOwner();
  } catch (err) {
    process.stderr.write(`[ChatLink] Owner cleanup failed: ${String(err)}\n`);
  }
  process.exit(exitCode);
}

process.once("SIGINT", () => { void shutdown("SIGINT"); });
process.once("SIGTERM", () => { void shutdown("SIGTERM"); });
process.once("uncaughtException", (err) => { process.stderr.write(`Fatal: ${err.message}\n`); void shutdown("uncaughtException", 1); });
process.once("unhandledRejection", (reason) => { process.stderr.write(`Rejection: ${reason}\n`); void shutdown("unhandledRejection", 1); });

if (!daemonMode) {
  process.stdin.once("end", () => { void shutdown("stdin ended"); });
  process.stdin.once("close", () => { void shutdown("stdin closed"); });
  process.once("disconnect", () => { void shutdown("parent IPC disconnected"); });
  process.once("SIGHUP", () => { void shutdown("SIGHUP"); });
  parentMonitor = setInterval(() => { if (!isProcessAlive(process.ppid)) void shutdown("parent process exited"); }, 1000);
  parentMonitor.unref();
}

type HttpMcpSession = {
  transport: StreamableHTTPServerTransport;
  server: McpServer;
  lastActivity: number;
};

function jsonResponse(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function textResponse(res: ServerResponse, statusCode: number, text: string, headers: Record<string, string> = {}): void {
  res.writeHead(statusCode, { "Content-Type": "text/plain; charset=utf-8", ...headers });
  res.end(text);
}

function healthPayload(sessionCount: number) {
  return {
    status: "ok",
    pid: process.pid,
    instanceId,
    version: SERVER_VERSION,
    bridgeConnected: bridge.isConnected(),
    bridge: bridge.diagnostics(),
    sessionCount,
    uptime: process.uptime(),
  };
}

async function readMcpJsonBody(req: IncomingMessage, res: ServerResponse): Promise<{ ok: true; body?: Record<string, unknown> } | { ok: false }> {
  const chunks: Buffer[] = [];
  let size = 0;
  let bodyTooLarge = false;

  return await new Promise((resolve) => {
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_MCP_BODY_BYTES) {
        bodyTooLarge = true;
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (bodyTooLarge) {
        textResponse(res, 413, "Request body too large. Maximum size is 1 MB.");
        resolve({ ok: false });
        return;
      }

      if (chunks.length === 0) {
        resolve({ ok: true });
        return;
      }

      try {
        const rawBuffer = Buffer.concat(chunks);
        const rawString = rawBuffer.toString("utf8");
        const parsed = JSON.parse(rawString);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          textResponse(res, 400, "Invalid JSON body");
          resolve({ ok: false });
          return;
        }
        resolve({ ok: true, body: parsed as Record<string, unknown> });
      } catch (err) {
        process.stderr.write(`Invalid MCP HTTP JSON body: ${String(err)}\n`);
        textResponse(res, 400, "Invalid JSON body");
        resolve({ ok: false });
      }
    });

    req.on("error", (err) => {
      process.stderr.write(`MCP HTTP request error: ${String(err)}\n`);
      if (!res.headersSent) textResponse(res, 400, "Request error");
      resolve({ ok: false });
    });
  });
}

function createHttpMcpHandler() {
  const sessions = new Map<string, HttpMcpSession>();

  async function closeSession(sessionId: string, reason: string, closeTransport = true): Promise<boolean> {
    const session = sessions.get(sessionId);
    if (!session) return false;
    sessions.delete(sessionId);
    process.stderr.write(`[ChatLink] Closing HTTP MCP session ${sessionId}: ${reason}\n`);
    if (closeTransport) {
      try {
        await session.server.close();
      } catch (err) {
        process.stderr.write(`[ChatLink] Failed to close MCP server for session ${sessionId}: ${String(err)}\n`);
      }
    }
    return true;
  }

  async function cleanupIdleSessions(): Promise<void> {
    const now = Date.now();
    const expired = [...sessions.entries()]
      .filter(([, session]) => now - session.lastActivity > HTTP_SESSION_IDLE_TTL_MS)
      .map(([sessionId]) => sessionId);
    for (const sessionId of expired) {
      await closeSession(sessionId, "idle timeout");
    }
  }

  const ttlTimer = setInterval(() => {
    void cleanupIdleSessions().catch((err) => {
      process.stderr.write(`[ChatLink] Idle session cleanup failed: ${String(err)}\n`);
    });
  }, 60_000);
  ttlTimer.unref();

  async function createSession(req: IncomingMessage, res: ServerResponse, parsedBody: Record<string, unknown>): Promise<void> {
    await cleanupIdleSessions();
    if (sessions.size >= MAX_HTTP_SESSIONS) {
      textResponse(res, 429, `Too many active MCP sessions. Limit is ${MAX_HTTP_SESSIONS}.`);
      return;
    }

    let managedSessionId: string | undefined;
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
    });
    const server = new McpServer({ name: "chatlink", version: SERVER_VERSION });
    registerTools(server);

    transport.onclose = () => {
      if (managedSessionId) {
        void closeSession(managedSessionId, "transport closed", false);
      }
    };
    transport.onerror = (err) => {
      process.stderr.write(`[ChatLink] HTTP MCP transport error: ${String(err)}\n`);
    };

    await server.connect(transport);

    const originalSetHeader = res.setHeader.bind(res);
    res.setHeader = (name: string, value: number | string | readonly string[]) => {
      if (name.toLowerCase() === "mcp-session-id") {
        managedSessionId = String(value);
        sessions.set(managedSessionId, { transport, server, lastActivity: Date.now() });
      }
      return originalSetHeader(name, value);
    };

    await transport.handleRequest(req, res, parsedBody);

    if (!managedSessionId && transport.sessionId) {
      managedSessionId = transport.sessionId;
      sessions.set(managedSessionId, { transport, server, lastActivity: Date.now() });
    }
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    res.setHeader("Content-Type", "application/json; charset=utf-8");

    const url = new URL(req.url ?? "/", "http://127.0.0.1");

    if (req.method === "GET" && url.pathname === "/health") {
      jsonResponse(res, 200, healthPayload(sessions.size));
      return;
    }

    if (url.pathname === "/shutdown") {
      if (req.method !== "POST") {
        textResponse(res, 405, "Method not allowed. Use POST.", { Allow: "POST" });
        return;
      }
      const authResult = validateBearerToken(req);
      if (!authResult.valid) {
        textResponse(res, 401, authResult.reason ?? "Unauthorized", { "WWW-Authenticate": 'Bearer realm="chatlink-mcp"' });
        return;
      }
      jsonResponse(res, 202, { status: "shutting_down", pid: process.pid, instanceId });
      void shutdown("HTTP shutdown requested");
      return;
    }

    if (url.pathname !== "/mcp") {
      textResponse(res, 404, "Not found. ChatLink MCP endpoint is at /mcp");
      return;
    }

    if (req.method !== "POST" && req.method !== "GET" && req.method !== "DELETE") {
      textResponse(res, 405, "Method not allowed. Use POST, GET, or DELETE.", { Allow: "GET, POST, DELETE" });
      return;
    }

    const authResult = validateBearerToken(req);
    if (!authResult.valid) {
      textResponse(res, 401, authResult.reason ?? "Unauthorized", { "WWW-Authenticate": 'Bearer realm="chatlink-mcp"' });
      return;
    }

    const sessionId = req.headers["mcp-session-id"] as string | undefined;

    if (req.method === "DELETE") {
      if (!sessionId) {
        textResponse(res, 400, "Missing Mcp-Session-Id.");
        return;
      }
      const deleted = await closeSession(sessionId, "client DELETE");
      jsonResponse(res, deleted ? 200 : 404, { deleted, sessionId });
      return;
    }

    if (req.method === "GET") {
      if (!sessionId || !sessions.has(sessionId)) {
        textResponse(res, 400, "Missing or invalid Mcp-Session-Id. Initialize first.");
        return;
      }
      const session = sessions.get(sessionId)!;
      session.lastActivity = Date.now();
      await session.transport.handleRequest(req, res);
      return;
    }

    const bodyResult = await readMcpJsonBody(req, res);
    if (!bodyResult.ok) return;

    const parsedBody = bodyResult.body;
    const isInitialize = parsedBody?.method === "initialize";
    if (isInitialize && parsedBody) {
      await createSession(req, res, parsedBody);
      return;
    }

    if (sessionId && sessions.has(sessionId)) {
      const session = sessions.get(sessionId)!;
      session.lastActivity = Date.now();
      await session.transport.handleRequest(req, res, parsedBody);
      return;
    }

    textResponse(res, 400, "Missing or invalid Mcp-Session-Id. Initialize first.");
  }

  async function closeAll(reason: string): Promise<void> {
    clearInterval(ttlTimer);
    for (const sessionId of [...sessions.keys()]) {
      await closeSession(sessionId, reason);
    }
  }

  return {
    handle,
    closeAll,
    get sessionCount() {
      return sessions.size;
    },
  };
}

// ── Main entry ────────────────────────────────────────────────────────────
async function main() {
  // ── Mode selection (lightweight: no bridge start needed) ────────────────
  const args = processArgs;

  // --token: print persisted token and exit (no bridge, no port binding)
  if (args.includes("--token")) {
    process.stderr.write(`Token config: ${getConfigPath()}\n`);
    process.stdout.write(`${HTTP_TOKEN}\n`);
    process.exit(0);
  }

  await reclaimStaleChatLink();
  await bridge.start();
  await bridge.ensureStarted();
  await writePortOwner();

  const httpMode = args.includes("--http") || daemonMode;
  const httpMcp = createHttpMcpHandler();
  const httpServer = createHttpServer((req, res) => {
    void httpMcp.handle(req, res).catch((err) => {
      process.stderr.write(`[ChatLink] HTTP handler failed: ${String(err)}\n`);
      if (!res.headersSent) textResponse(res, 500, "Internal server error");
    });
  });

  process.once("beforeExit", () => {
    void httpMcp.closeAll("process beforeExit");
  });

  if (httpMode) {
    httpServer.listen(HTTP_PORT, "127.0.0.1", () => {
      const masked = HTTP_TOKEN.slice(0, 4) + "…" + HTTP_TOKEN.slice(-4);
      process.stderr.write(
        `ChatLink HTTP server → http://127.0.0.1:${HTTP_PORT}/mcp\n` +
        `Health → http://127.0.0.1:${HTTP_PORT}/health\n` +
        `Bridge port 27182 — waiting for Chrome/Edge extension.\n` +
        `Token: ${masked}  (config: ${getConfigPath()})\n` +
        `  Run 'node dist/index.js --token' to print the full token.\n`
      );
    });
    return;
  }

  // ── stdio mode (default): Claude Code ──────────────────────────────────
  // Also serves HTTP on 27183 so other agents (OpenCode) can connect simultaneously.
  const stdioServer = new McpServer({ name: "chatlink", version: SERVER_VERSION });
  registerTools(stdioServer);
  const sharedTransport = new StdioServerTransport();
  await stdioServer.connect(sharedTransport);

  httpServer.listen(HTTP_PORT, "127.0.0.1", () => {
    process.stderr.write(
      `ChatLink stdio + HTTP → 127.0.0.1:${HTTP_PORT}/mcp (bridge:27182)\n` +
      `Health → http://127.0.0.1:${HTTP_PORT}/health\n`
    );
  });
}

void main().catch(err => { process.stderr.write("Fatal: " + (err?.message||err) + "\n"); void shutdown("main failed", 1); });
