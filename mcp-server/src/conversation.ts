import { createHash } from "node:crypto";
import { normalizeForComparison } from "./completion-tracker.js";
import type { AiTab, ChatContent, ChatMessage } from "./protocol.js";
import { ChatLinkError, type ChatLinkErrorCode } from "./types.js";

export const platforms = ["chatgpt", "gemini", "deepseek", "grok"] as const;
export type Platform = typeof platforms[number];

export interface Destination {
  tabId?: number;
  platform?: Platform;
  conversationUrl?: string;
  startNewChat?: boolean;
}

const sites: Record<string, Platform> = {
  "chatgpt.com": "chatgpt", "chat.openai.com": "chatgpt",
  "gemini.google.com": "gemini", "chat.deepseek.com": "deepseek", "grok.com": "grok",
};

export const startUrls: Record<Platform, string> = {
  chatgpt: "https://chatgpt.com/", gemini: "https://gemini.google.com/app",
  deepseek: "https://chat.deepseek.com/", grok: "https://grok.com/",
};

const conversations: Record<Platform, RegExp> = {
  chatgpt: /^\/(?:g\/[^/]+\/)?c\/[\w-]+$/,
  gemini: /^\/(?:u\/\d+\/)?app\/[\w-]+$/,
  deepseek: /^\/a\/chat\/s\/[\w-]+$/,
  grok: /^\/(?:c|chat)\/[\w-]+$/,
};

const landings: Record<Platform, RegExp> = {
  chatgpt: /^\/(?:g\/[^/]+(?:\/project)?)?$/,
  gemini: /^\/(?:u\/\d+\/)?app$/,
  deepseek: /^\/(?:a\/chat)?$/,
  grok: /^\/(?:chat)?$/,
};

export function failure(code: ChatLinkErrorCode, message: string, stage = "conversation") {
  return new ChatLinkError({ code, stage, message, retryable: code === "TAB_BUSY" });
}

export function route(raw: string, expected?: string) {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw failure("INVALID_REQUEST", "Invalid conversation URL.");
  }
  const platform = Object.hasOwn(sites, parsed.hostname) ? sites[parsed.hostname] : undefined;
  if (!platform || parsed.protocol !== "https:" || parsed.port || parsed.username || parsed.password ||
      (expected && platform !== expected.toLowerCase())) {
    throw failure("TARGET_CHANGED", "The requested platform and page do not match.");
  }
  const path = parsed.pathname.replace(/\/+$/, "") || "/";
  const saved = conversations[platform].test(path);
  if (!saved && !landings[platform].test(path)) {
    throw failure("TARGET_CHANGED", "Open a supported chat page or use its private conversation link.");
  }
  return { platform, url: parsed.origin + path, saved };
}

export function selectTab(tabs: AiTab[], dest: Destination): AiTab | undefined {
  if (dest.startNewChat && dest.conversationUrl) {
    throw failure("INVALID_REQUEST", "Choose a new conversation or an existing URL.");
  }
  const requested = dest.conversationUrl ? route(dest.conversationUrl, dest.platform) : undefined;
  if (requested && !requested.saved) throw failure("INVALID_REQUEST", "A saved conversation URL is required.");
  const matches = tabs.filter((tab) => {
    if (dest.tabId && tab.tabId !== dest.tabId) return false;
    if (dest.platform && tab.platform.toLowerCase() !== dest.platform) return false;
    try {
      const candidate = route(tab.url, tab.platform);
      return !requested || candidate.url === requested.url;
    } catch {
      return false;
    }
  });
  if (!matches.length) {
    if (!dest.tabId && (requested || (dest.startNewChat && dest.platform))) return undefined;
    throw failure("TAB_NOT_FOUND", "No open conversation matches all target fields. Check list_ai_tabs.");
  }
  if (matches.length > 1) {
    throw failure("AMBIGUOUS_TARGET", "Multiple tabs match. Use list_ai_tabs and specify tabId or a unique conversationUrl.");
  }
  return matches[0];
}

export function digest(text: string) {
  return createHash("sha256").update(text).digest("hex");
}

function promptHash(text: string) {
  return digest(normalizeForComparison(text));
}

// Match the new user turn by its position and text, then stop before the next
// user turn. A manual follow-up must never become an answer to this task.
export class TurnAnchor {
  private readonly previousUsers: string[];
  private readonly prompt: string;
  private messageId?: string;
  readonly sinceIndex: number;

  constructor(baseline: ChatContent, prompt: string, fresh: boolean) {
    this.prompt = promptHash(prompt);
    this.previousUsers = fresh ? [] : baseline.messages
      .filter(message => message.role === "user").map(message => promptHash(message.content));
    this.sinceIndex = !fresh && baseline.extractionMeta?.matchedTier === 1
      ? baseline.totalMessageCount ?? 0 : 0;
  }

  read(chat: ChatContent, incremental = false): ChatMessage[] | undefined {
    if (chat.extractionMeta?.confidence === "low") return undefined;
    let userIndex = incremental ? this.previousUsers.length : 0;
    let found = false;
    const reply: ChatMessage[] = [];
    for (const message of chat.messages) {
      if (message.role === "user") {
        if (found) break;
        const hash = promptHash(message.content);
        if (userIndex < this.previousUsers.length) {
          if (hash !== this.previousUsers[userIndex++]) return undefined;
          continue;
        }
        if (hash !== this.prompt || (this.messageId && this.messageId !== message.messageId)) {
          throw failure("TURN_NOT_CONFIRMED", "The next user message does not match the submitted task.");
        }
        this.messageId ??= message.messageId;
        found = true;
      } else if (found) {
        reply.push(message);
      } else if (incremental) {
        return undefined;
      }
    }
    return found ? reply : undefined;
  }
}
