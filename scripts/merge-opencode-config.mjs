#!/usr/bin/env node

import { copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function stripJsonComments(input) {
  let output = "";
  let inString = false;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;

  for (let index = 0; index < input.length; index++) {
    const char = input[index];
    const next = input[index + 1];

    if (lineComment) {
      if (char === "\n" || char === "\r") {
        lineComment = false;
        output += char;
      } else {
        output += " ";
      }
      continue;
    }

    if (blockComment) {
      if (char === "*" && next === "/") {
        output += "  ";
        index++;
        blockComment = false;
      } else {
        output += char === "\n" || char === "\r" ? char : " ";
      }
      continue;
    }

    if (inString) {
      output += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }

    if (char === '"') {
      inString = true;
      output += char;
    } else if (char === "/" && next === "/") {
      output += "  ";
      index++;
      lineComment = true;
    } else if (char === "/" && next === "*") {
      output += "  ";
      index++;
      blockComment = true;
    } else {
      output += char;
    }
  }

  if (inString) throw new Error("OpenCode config contains an unterminated string.");
  if (blockComment) throw new Error("OpenCode config contains an unterminated block comment.");
  return output;
}

export function detectOpenCodeMajor(version, config = {}) {
  const match = String(version ?? "").trim().match(/^v?(\d+)(?:\.|$)/);
  if (match) {
    if (match[1] === "1" || match[1] === "2") return Number(match[1]);
    throw new Error("Unsupported OpenCode major version. Set the target to 1 or 2.");
  }
  if (version && version !== "auto") throw new Error("Unable to read the OpenCode version.");
  if (config.mcp?.servers !== undefined) return 2;
  if (config.mcp && Object.keys(config.mcp).length > 0) return 1;
  return 2;
}

export function buildMcpEntry(mode, serverPath, connectorPath, major = 1) {
  if (mode !== "solo" && mode !== "shared") throw new Error("Unsupported OpenCode mode.");
  const command = mode === "solo" ? ["node", serverPath] : ["node", connectorPath, "connect"];
  if (major === 2) return { type: "local", command, protocol: "legacy", timeout: { execution: 1_020_000 } };
  return { type: "local", command, enabled: true, timeout: 1_020_000 };
}

function validateConfig(config) {
  if (!isPlainObject(config)) throw new Error("OpenCode config root must be a JSON object.");
  if (config.mcp !== undefined && !isPlainObject(config.mcp)) {
    throw new Error('OpenCode config property "mcp" must be a JSON object.');
  }
  if (config.mcpServers !== undefined && !isPlainObject(config.mcpServers)) {
    throw new Error('OpenCode config property "mcpServers" must be a JSON object.');
  }
}

export async function mergeOpenCodeConfig({ configPath, mode, serverPath, connectorPath, version }) {
  const resolvedPath = resolve(configPath);
  let config = {};
  let original;

  try {
    original = await readFile(resolvedPath, "utf8");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  if (original !== undefined) {
    try {
      config = JSON.parse(stripJsonComments(original));
    } catch (error) {
      throw new Error(`Cannot parse existing OpenCode config at ${resolvedPath}: ${error.message}`);
    }
  }
  validateConfig(config);

  config.mcp = { ...(config.mcp ?? {}) };
  const major = version === undefined
    ? (config.mcp.servers === undefined ? 1 : 2)
    : detectOpenCodeMajor(version, config);
  const entry = buildMcpEntry(mode, serverPath, connectorPath, major);
  if (config.mcp.servers !== undefined && !isPlainObject(config.mcp.servers)) {
    throw new Error("OpenCode mcp.servers must be an object.");
  }
  if (major === 2) {
    config.mcp.servers = { ...config.mcp.servers, chatlink: entry };
    delete config.mcp.chatlink;
  } else {
    if (config.mcp.servers?.chatlink !== undefined) {
      delete config.mcp.servers.chatlink;
      if (Object.keys(config.mcp.servers).length === 0) delete config.mcp.servers;
    }
    config.mcp.chatlink = entry;
  }

  if (config.mcpServers?.chatlink !== undefined) {
    const remaining = { ...config.mcpServers };
    delete remaining.chatlink;
    if (Object.keys(remaining).length > 0) config.mcpServers = remaining;
    else delete config.mcpServers;
  }

  const configDir = dirname(resolvedPath);
  const backupPath = `${resolvedPath}.chatlink.bak`;
  const tempPath = `${resolvedPath}.chatlink.tmp-${process.pid}-${randomUUID()}`;
  await mkdir(configDir, { recursive: true });

  const serialized = JSON.stringify(config, null, 2) + "\n";
  if (original === serialized) return { configPath: resolvedPath, config, major };
  if (original !== undefined) await copyFile(resolvedPath, backupPath);
  try {
    await writeFile(tempPath, serialized, "utf8");
    await rename(tempPath, resolvedPath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => {});
    throw error;
  }

  return { configPath: resolvedPath, backupPath: original === undefined ? undefined : backupPath, config, major };
}

function parseArguments(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!key?.startsWith("--") || value === undefined) throw new Error(`Invalid argument near ${key ?? "end of command"}.`);
    options[key.slice(2)] = value;
  }
  for (const required of ["config", "mode", "server", "connector"]) {
    if (!options[required]) throw new Error(`Missing required argument --${required}.`);
  }
  return options;
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  const result = await mergeOpenCodeConfig({
    configPath: options.config,
    mode: options.mode,
    serverPath: options.server,
    connectorPath: options.connector,
    version: options.version ?? "auto",
  });
  process.stdout.write(`OpenCode V${result.major} config updated: ${result.configPath}\n`);
  if (result.backupPath) process.stdout.write(`Previous config backed up: ${result.backupPath}\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    process.stderr.write(`ChatLink installer: ${error.message}\n`);
    process.exitCode = 1;
  });
}
