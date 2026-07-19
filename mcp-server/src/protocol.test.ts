import assert from "node:assert/strict";
import test from "node:test";

import {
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
