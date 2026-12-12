import { strict as assert } from "node:assert";
import test from "node:test";
import { ConversationTasks } from "./tasks.js";
import { failure, route, selectTab } from "./conversation.js";
import type { AiTab, ChatContent, ChatMessage } from "./protocol.js";

const alpha = "https://chatgpt.com/c/alpha";
const beta = "https://chatgpt.com/c/beta";
const user = (content: string, messageId?: string): ChatMessage => ({ role: "user", content, messageId });
const answer = (content: string): ChatMessage => ({ role: "assistant", content });
const tab: AiTab = { tabId: 11, windowId: 1, title: "Fixture", platform: "ChatGPT", active: true, url: alpha };
const request = {
  platform: "chatgpt" as const, prompt: "next", operationId: "test-op", waitForReply: true,
  timeout: 15, waitForIdle: true,
};

function fixture() {
  let now = 1000;
  const chat: ChatContent = {
    ...tab, extractedAt: "fixture", messages: [user("first"), answer("old")], isGenerating: false,
    extractionMeta: { confidence: "high", matchedTier: 1, adapter: "chatgpt" },
  };
  const fake = {
    tabs: [tab], sends: 0, opens: 0, failFinal: false,
    onSend: () => { chat.messages.push(user("next", "our-turn"), answer("reply")); },
    onRead: (_since?: number) => {},
    async listAiTabs() { return fake.tabs; },
    async openConversation(url: string) {
      fake.opens++;
      chat.url = url;
      return { ...tab, url };
    },
    async getChat(_id?: number, since?: number) {
      fake.onRead(since);
      if (fake.sends && fake.failFinal && since === undefined) throw failure("REQUEST_TIMEOUT", "Offline");
      return { ...chat, totalMessageCount: chat.messages.length, messages: chat.messages.slice(since ?? 0) };
    },
    async sendChatMessage() {
      fake.sends++;
      fake.onSend();
      return { success: true, confirmationSignal: "generation_started", url: chat.url };
    },
  };
  const tasks = new ConversationTasks(fake, () => now, async ms => { now += ms; });
  return { tasks, fake, chat, advance: (ms: number) => { now += ms; } };
}

test("a new chat returns the actual conversation link, never the original URL", async () => {
  const { tasks, fake, chat } = fixture();
  fake.onSend = () => {
    chat.url = "https://chatgpt.com/";
    chat.messages = [];
    fake.onRead = () => {
      chat.url = beta + "?model=selected#reply";
      chat.messages = [user("next"), answer("new reply")];
    };
  };
  const result = await tasks.start({ ...request, startNewChat: true });
  assert.equal(result.complete, true);
  assert.deepEqual(result.source, { type: "external_ai_webpage", platform: "chatgpt", tabId: 11, url: beta });
  assert.equal(result.text, "new reply");
});

test("navigating to a different thread blocks polling and can be resumed after returning", async () => {
  const { chat, tasks, fake } = fixture();
  await tasks.start({ ...request, waitForReply: false });
  chat.url = beta;
  const wrong = await tasks.status(request.operationId, 10);
  assert.equal(wrong.code, "TARGET_CHANGED");
  assert.equal(wrong.text, undefined);
  chat.url = alpha;
  const result = await tasks.status(request.operationId, 10);
  assert.equal(result.text, "reply");
  assert.equal(fake.sends, 1);
});

test("an empty or busy final read cannot confirm the previous snapshot", async () => {
  for (const variant of ["empty", "busy", "low"]) {
    const { tasks, fake, chat } = fixture();
    fake.onRead = since => {
      if (!fake.sends) return;
      chat.isGenerating = since === undefined && variant === "busy";
      if (since === undefined && variant === "empty") chat.messages = [];
      if (since === undefined && variant === "low") chat.extractionMeta!.confidence = "low";
    };
    const result = await tasks.start(request);
    assert.equal(result.complete, false);
    assert.equal(result.code, "REQUEST_TIMEOUT");
  }
});

test("a navigation on the full final read cannot return a different answer", async () => {
  const { tasks, fake, chat } = fixture();
  fake.onRead = since => {
    if (fake.sends && since === undefined) chat.url = beta;
  };
  const result = await tasks.start(request);
  assert.equal(result.code, "TARGET_CHANGED");
  assert.equal(result.complete, false);
});

test("an unverified final read remains partial and continuation does not resend", async () => {
  const { tasks, fake } = fixture();
  fake.failFinal = true;
  const partial = await tasks.start(request);
  assert.equal(partial.code, "FINAL_READ_FAILED");
  assert.equal(partial.complete, false);
  assert.equal(partial.partialResponse, "reply");
  fake.failFinal = false;
  assert.equal((await tasks.status(request.operationId, 10)).complete, true);
  assert.equal(fake.sends, 1);
});

test("a timeout can be resumed, including when the prompt was asked before", async () => {
  const { tasks, fake, chat } = fixture();
  chat.messages = [user("next", "earlier"), answer("old")];
  fake.onSend = () => { chat.messages.push(user("next", "later")); chat.isGenerating = true; };
  const pending = await tasks.start(request);
  assert.equal(pending.code, "REQUEST_TIMEOUT");
  assert.equal(pending.submitted, true);
  assert.equal(pending.retryable, false);
  chat.messages.push(answer("reply to second turn"));
  chat.isGenerating = false;
  const result = await tasks.status(request.operationId, 12);
  assert.equal(result.text, "reply to second turn");
  assert.deepEqual(await tasks.start(request), result);
  assert.equal(fake.sends, 1);
});

test("a manual follow-up never replaces the answer to the requested turn", async () => {
  const { tasks, fake, chat } = fixture();
  const receipt = await tasks.start({ ...request, waitForReply: false });
  assert.equal(receipt.status, "submitted");
  chat.messages.push(user("manual question"), answer("personal reply"));
  assert.equal((await tasks.status(request.operationId, 10)).text, "reply");
  const next = await tasks.start({ ...request, operationId: "followup", conversationUrl: alpha });
  assert.equal(next.text, "reply");
  assert.equal(fake.sends, 2);
});

test("changed prompt or changed message ID is not accepted as the target turn", async () => {
  const { chat, tasks } = fixture();
  await tasks.start({ ...request, waitForReply: false });
  await tasks.status(request.operationId);
  chat.messages[2] = user("next", "another-branch");
  assert.equal((await tasks.status(request.operationId)).code, "TURN_NOT_CONFIRMED");
  chat.messages[2] = user("other question");
  assert.equal((await tasks.status(request.operationId)).code, "TURN_NOT_CONFIRMED");
});

test("conflicting platform and explicit tab ID abort before sending", async () => {
  const { tasks, fake } = fixture();
  const result = await tasks.start({ ...request, platform: "gemini", tabId: 11 });
  assert.equal(result.code, "TAB_NOT_FOUND");
  assert.equal(fake.sends, 0);
});

test("a private URL reopens the right conversation, and conflicting options fail closed", async () => {
  const { tasks, fake } = fixture();
  assert.equal((await tasks.start({ ...request, conversationUrl: beta })).text, "reply");
  assert.equal(fake.opens, 1);
  assert.throws(() => selectTab([tab], { conversationUrl: beta, tabId: 11 }), /No open/);
  assert.throws(() => selectTab([tab], { conversationUrl: beta, startNewChat: true }), /Choose a new/);
  assert.throws(() => selectTab([tab, { ...tab, tabId: 12 }], {}), /Multiple/);
});

test("only private HTTPS chat routes are eligible for reopening", () => {
  for (const value of ["https://other.test/c/a", "http://chatgpt.com/c/x", "https://chatgpt.com/share/a",
    "https://chatgpt.com:3000/c/x", "https://chatgpt.com/dots", "https://a@chatgpt.com/c/abc"]) {
    assert.throws(() => route(value));
  }
  for (const value of ["https://chatgpt.com/g/g-project/c/id", "https://gemini.google.com/u/0/app/ab",
    "https://chat.deepseek.com/a/chat/s/aa", "https://grok.com/c/id"]) assert.equal(route(value).saved, true);
});

test("same ID is reserved before awaiting the browser, duplicate starts never resend", async () => {
  const { tasks, fake } = fixture();
  const [a, b] = await Promise.all([tasks.start(request), tasks.start(request)]);
  assert.equal(a.taskId, b.taskId);
  assert.equal(fake.sends, 1);
  await assert.rejects(tasks.start({ ...request, prompt: "something else" }), /different request/);
});

test("unconfirmed submission can be reconciled by reading the same operation", async () => {
  const { tasks, fake, chat } = fixture();
  fake.onSend = () => {
    chat.messages.push(user("next"), answer("arrived"));
    throw failure("SUBMISSION_NOT_CONFIRMED", "Disconnected");
  };
  const result = await tasks.start(request);
  assert.equal(result.submitted, null);
  assert.equal(result.status, "unconfirmed");
  assert.equal((await tasks.status(request.operationId, 12)).text, "arrived");
  assert.equal(fake.sends, 1);
});

test("no untracked resend for an identical retained pending request", async () => {
  const { tasks, fake } = fixture();
  const submit = { ...request, operationId: undefined, waitForReply: false };
  const a = await tasks.start(submit);
  const b = await tasks.start(submit);
  assert.equal(a.taskId, b.taskId);
  assert.equal(fake.sends, 1);
});

test("a cached verified result stays available for an hour after the latest read", async () => {
  const { tasks, fake, advance } = fixture();
  assert.equal((await tasks.start(request)).complete, true);
  advance(3_500_000);
  assert.equal((await tasks.status(request.operationId)).text, "reply");
  advance(3_500_000);
  assert.equal((await tasks.status(request.operationId)).text, "reply");
  assert.equal(fake.sends, 1);
});

test("a failed read after dispatch cannot mark an already sent message as unsent", async () => {
  const { tasks, fake } = fixture();
  fake.onRead = () => { if (fake.sends) throw failure("INPUT_NOT_FOUND", "Editor disappeared"); };
  const failed = await tasks.start(request);
  assert.equal(failed.submitted, true);
  assert.equal(failed.complete, false);
  fake.onRead = () => {};
  assert.equal((await tasks.status(request.operationId, 10)).text, "reply");
  assert.equal(fake.sends, 1);
});

test("tasks expire after an hour without a read", async () => {
  const { tasks, advance } = fixture();
  await tasks.start(request);
  advance(3_600_001);
  await assert.rejects(tasks.status(request.operationId), /No retained task/);
});

test("an occupied tab is never reassigned while waiting for it to become idle", async () => {
  const { tasks, fake, chat } = fixture();
  chat.isGenerating = true;
  let reads = 0;
  fake.onRead = () => { if (++reads === 3) chat.url = beta; };
  const result = await tasks.start(request);
  assert.equal(result.code, "TARGET_CHANGED");
  assert.equal(result.submitted, false);
  assert.equal(fake.sends, 0);
});

test("a fresh request with an explicit platform can start from zero tabs", async () => {
  const { tasks, fake, chat } = fixture();
  fake.tabs = [];
  fake.onSend = () => {
    assert.equal(chat.url, "https://chatgpt.com/");
    chat.url = beta;
    chat.messages = [user("next"), answer("first reply")];
  };
  const first = await tasks.start({ ...request, startNewChat: true });
  assert.equal(first.text, "first reply");
  assert.equal(fake.opens, 1);
  assert.equal(fake.sends, 1);
  const stale = await tasks.start({ ...request, startNewChat: true, tabId: 33, operationId: "stale" });
  assert.equal(stale.code, "TAB_NOT_FOUND");
  assert.equal(fake.opens, 1);
  assert.equal(fake.sends, 1);
});

test("a redirected start page cannot be used to send a question", async () => {
  const { tasks, fake } = fixture();
  fake.tabs = [];
  fake.openConversation = async () => tab;
  const receipt = await tasks.start({ ...request, startNewChat: true });
  assert.equal(receipt.code, "TARGET_CHANGED");
  assert.equal(fake.sends, 0);
});

test("automatic connector receipt IDs keep pending request deduplication intact", async () => {
  const { tasks, fake } = fixture();
  const command = { ...request, operationId: undefined, waitForReply: false };
  const a = await tasks.start({ ...command, receiptId: "auto-1" });
  const b = await tasks.start({ ...command, receiptId: "auto-2" });
  assert.equal(a.taskId, "auto-1");
  assert.equal(b.taskId, a.taskId);
  assert.equal(fake.sends, 1);
});
