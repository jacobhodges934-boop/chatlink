import assert from "node:assert/strict";
import test from "node:test";

import {
  DomDumpElementSchema,
  ExtensionMessageSchema,
  MAX_SEND_TEXT_LENGTH,
  PROTOCOL_VERSION,
  SendTextSchema,
  ServerMessageSchema,
} from "./protocol.js";

test("server messages require the current protocol version", () => {
  const current = { type: "list_ai_tabs", requestId: "req_1", protocolVersion: PROTOCOL_VERSION };
  assert.equal(ServerMessageSchema.safeParse(current).success, true);
  assert.equal(ServerMessageSchema.safeParse({ type: "list_ai_tabs", requestId: "req_1" }).success, false);
  assert.equal(ServerMessageSchema.safeParse({ ...current, protocolVersion: PROTOCOL_VERSION + 1 }).success, false);
});

test("extension messages require the current protocol version", () => {
  const current = { type: "connected", version: "0.6.0", protocolVersion: PROTOCOL_VERSION };
  assert.equal(ExtensionMessageSchema.safeParse(current).success, true);
  assert.equal(ExtensionMessageSchema.safeParse({ type: "connected", version: "0.6.0" }).success, false);
  assert.equal(ExtensionMessageSchema.safeParse({ ...current, protocolVersion: PROTOCOL_VERSION + 1 }).success, false);
});

test("send text schema enforces the wire limit", () => {
  assert.equal(SendTextSchema.safeParse("ok").success, true);
  assert.equal(SendTextSchema.safeParse("").success, false);
  assert.equal(SendTextSchema.safeParse("x".repeat(MAX_SEND_TEXT_LENGTH + 1)).success, false);
});

test("DOM attributes must be strings of at most 512 characters", () => {
  const node = { kind: "composer", tag: "textarea" };
  const valid = { ...node, attrs: { "aria-label": "输入", title: "x".repeat(512) } };
  assert.deepEqual(DomDumpElementSchema.parse(valid), valid);
  assert.equal(DomDumpElementSchema.safeParse(node).success, true);
  assert.equal(DomDumpElementSchema.safeParse({ ...node, attrs: { title: "x".repeat(513) } }).success, false);
  assert.equal(DomDumpElementSchema.safeParse({ ...node, attrs: { title: 1 } }).success, false);
});

test("v2 routing, tab readiness and send receipts survive validation", () => {
  const base = { protocolVersion: PROTOCOL_VERSION, requestId: "r" };
  const url = "https://chatgpt.com/c/final";
  const tab = { tabId: 3, platform: "ChatGPT", active: true, windowId: 2, title: "Q", url, readiness: "ready" };
  ServerMessageSchema.parse({ ...base, type: "open_conversation", url });
  ServerMessageSchema.parse({ ...base, type: "list_ai_tabs", probe: true });
  ExtensionMessageSchema.parse({ ...base, type: "conversation_opened", tab });
  ExtensionMessageSchema.parse({ ...base, type: "send_message_result", success: true, url });
  const list = ExtensionMessageSchema.parse({ ...base, type: "ai_tabs_result", tabs: [tab] });
  assert.equal(list.type === "ai_tabs_result" && list.tabs[0].readiness, "ready");
});
