import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

const script = await readFile(new URL("../chrome-extension/content-scripts/extractor.js", import.meta.url), "utf8");

// Run the shipping message handler without browser credentials or a running daemon.
function page({ withButton = false, draft = "" } = {}) {
  const location = new URL("https://chatgpt.com/c/old");
  let listener;
  let clock = 0;
  let clicks = 0;
  class Textarea {
    tagName = "TEXTAREA";
    value = draft;
    getClientRects() { return [{ width: 100, height: 24 }]; }
    focus() { throw new Error("Unexpected focus on the old composer"); }
  }
  const input = new Textarea();
  const button = {
    tagName: "BUTTON", textContent: "New chat",
    closest: () => button,
    getAttribute: name => name === "aria-label" ? "New chat" : null,
    hasAttribute: () => false,
    getClientRects: () => [{ width: 100, height: 24 }],
    click() { clicks++; },
  };
  const document = {
    documentElement: { dataset: {} },
    querySelectorAll(selector) {
      if (selector === "#prompt-textarea") return [input];
      if (withButton && selector.includes("new chat")) return [button];
      return [];
    },
    querySelector: () => null,
  };
  const window = { document, getComputedStyle: () => ({}) };
  runInNewContext(script, {
    window, document, location, HTMLTextAreaElement: Textarea,
    performance: { now: () => clock },
    requestAnimationFrame(done) { clock += 250; queueMicrotask(done); },
    setTimeout, clearTimeout, console,
    chrome: { runtime: { onMessage: { addListener(handler) { listener = handler; } } } },
  });
  return {
    input, clicks: () => clicks,
    send(overrides = {}) {
      return new Promise(resolve => listener({
        type: "SEND_MESSAGE", expectedUrl: location.href, platform: "chatgpt",
        text: "destination check", startNewChat: true, ...overrides,
      }, {}, resolve));
    },
  };
}

test("a missing new-chat control never falls back to a previous composer", async () => {
  const fixture = page();
  const reply = await fixture.send();
  assert.match(reply.error, /^NEW_CHAT_NOT_CONFIRMED/);
  assert.equal(fixture.input.value, "");
  assert.equal(fixture.clicks(), 0);
});

test("a click without a route change does not submit into the previous conversation", async () => {
  const fixture = page({ withButton: true });
  const reply = await fixture.send();
  assert.equal(fixture.clicks(), 1);
  assert.match(reply.error, /^NEW_CHAT_NOT_CONFIRMED/);
  assert.equal(fixture.input.value, "");
});

test("both send paths preserve the user's existing draft", async () => {
  for (const startNewChat of [true, false]) {
    const fixture = page({ withButton: true, draft: "personal note" });
    const reply = await fixture.send({ startNewChat });
    assert.match(reply.error, /^DRAFT_PRESENT/);
    assert.equal(fixture.input.value, "personal note");
    assert.equal(fixture.clicks(), 0);
  }
});

test("stale URL and platform requests stop at the content script before any click", async () => {
  const fixture = page({ withButton: true });
  assert.match((await fixture.send({ expectedUrl: "https://chatgpt.com/c/other" })).error, /^TARGET_CHANGED/);
  assert.match((await fixture.send({ platform: "gemini" })).error, /^TARGET_CHANGED/);
  assert.equal(fixture.clicks(), 0);
});
