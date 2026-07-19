import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { PROTOCOL_VERSION } from "./protocol.js";
import { SERVER_VERSION } from "./version.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

async function readJson(path: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
}

test("package, server, and extension release versions stay aligned", async () => {
  const packageJson = await readJson(join(repoRoot, "mcp-server", "package.json"));
  const manifest = await readJson(join(repoRoot, "chrome-extension", "manifest.json"));
  const background = await readFile(join(repoRoot, "chrome-extension", "background.js"), "utf8");

  assert.equal(packageJson.version, SERVER_VERSION);
  assert.equal(manifest.version, SERVER_VERSION);
  assert.match(background, /const VERSION = chrome\.runtime\.getManifest\(\)\.version;/);
});

test("plain JavaScript protocol and extractor constants match their authoritative peers", async () => {
  const background = await readFile(join(repoRoot, "chrome-extension", "background.js"), "utf8");
  const extractor = await readFile(join(repoRoot, "chrome-extension", "content-scripts", "extractor.js"), "utf8");
  const backgroundProtocol = background.match(/const PROTO_VERSION = (\d+);/);
  const expectedExtractor = background.match(/const EXPECTED_EXTRACTOR_VERSION = (\d+);/);
  const actualExtractor = extractor.match(/var EXTRACTOR_VERSION = (\d+);/);

  assert.equal(Number(backgroundProtocol?.[1]), PROTOCOL_VERSION);
  assert.equal(Number(expectedExtractor?.[1]), Number(actualExtractor?.[1]));
});
