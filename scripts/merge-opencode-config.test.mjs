import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { buildMcpEntry, mergeOpenCodeConfig, stripJsonComments } from "./merge-opencode-config.mjs";

const serverPath = "C:\\ChatLink\\mcp-server\\dist\\index.js";
const connectorPath = "C:\\ChatLink\\mcp-server\\dist\\cli.js";

async function withTempDir(run) {
  const directory = await mkdtemp(join(tmpdir(), "chatlink-config-test-"));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("JSONC stripping preserves URL and comment markers inside strings", () => {
  const input = `{
    // real comment
    "url": "https://example.com/a//b",
    "label": "keep /* this */ text"
  }`;
  assert.deepEqual(JSON.parse(stripJsonComments(input)), {
    url: "https://example.com/a//b",
    label: "keep /* this */ text",
  });
});

test("solo and shared entries retain the documented command shape", () => {
  assert.deepEqual(buildMcpEntry("solo", serverPath, connectorPath).command, ["node", serverPath]);
  assert.deepEqual(buildMcpEntry("shared", serverPath, connectorPath).command, ["node", connectorPath, "connect"]);
});

test("merges JSONC while preserving unrelated MCP entries and creating a backup", async () => {
  await withTempDir(async (directory) => {
    const configPath = join(directory, "opencode.json");
    const original = `{
      // user setting
      "theme": "dark",
      "homepage": "https://example.com/docs",
      "mcp": { "other": { "enabled": true } },
      "mcpServers": { "chatlink": { "command": "old" }, "legacy": { "command": "keep" } }
    }`;
    await writeFile(configPath, original, "utf8");

    const result = await mergeOpenCodeConfig({ configPath, mode: "shared", serverPath, connectorPath });
    const written = JSON.parse(await readFile(configPath, "utf8"));

    assert.equal(written.theme, "dark");
    assert.equal(written.homepage, "https://example.com/docs");
    assert.deepEqual(written.mcp.other, { enabled: true });
    assert.deepEqual(written.mcp.chatlink.command, ["node", connectorPath, "connect"]);
    assert.deepEqual(written.mcpServers, { legacy: { command: "keep" } });
    assert.equal(await readFile(result.backupPath, "utf8"), original);
  });
});

test("creates a new solo config when no file exists", async () => {
  await withTempDir(async (directory) => {
    const configPath = join(directory, "nested", "opencode.json");
    const result = await mergeOpenCodeConfig({ configPath, mode: "solo", serverPath, connectorPath });
    const written = JSON.parse(await readFile(configPath, "utf8"));

    assert.equal(result.backupPath, undefined);
    assert.deepEqual(written.mcp.chatlink.command, ["node", serverPath]);
  });
});

test("malformed config is left unchanged", async () => {
  await withTempDir(async (directory) => {
    const configPath = join(directory, "opencode.json");
    const original = '{ "mcp": ';
    await writeFile(configPath, original, "utf8");

    await assert.rejects(
      mergeOpenCodeConfig({ configPath, mode: "solo", serverPath, connectorPath }),
      /Cannot parse existing OpenCode config/,
    );
    assert.equal(await readFile(configPath, "utf8"), original);
    await assert.rejects(readFile(`${configPath}.chatlink.bak`, "utf8"), { code: "ENOENT" });
  });
});

test("invalid MCP container is rejected without changing the file", async () => {
  await withTempDir(async (directory) => {
    const configPath = join(directory, "opencode.json");
    const original = '{ "mcp": [] }';
    await writeFile(configPath, original, "utf8");

    await assert.rejects(
      mergeOpenCodeConfig({ configPath, mode: "solo", serverPath, connectorPath }),
      /property "mcp" must be a JSON object/,
    );
    assert.equal(await readFile(configPath, "utf8"), original);
  });
});
