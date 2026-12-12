import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";

const mode = process.argv[2] ?? "solo";
if (!["solo", "shared"].includes(mode)) throw new Error("Expected solo or shared mode.");
const entry = new URL(mode === "shared" ? "../dist/cli.js" : "../dist/index.js", import.meta.url);
const args = [fileURLToPath(entry)];
if (mode === "shared") args.push("connect");
const client = new Client({ name: "chatlink-install-check", version: "1" }, { capabilities: {} });
const env = getDefaultEnvironment();
for (const key of ["CHATLINK_CONFIG_DIR", "CHATLINK_TOKEN"]) {
  if (process.env[key]) env[key] = process.env[key];
}
const transport = new StdioClientTransport({ command: process.execPath, args, env });
try {
  await client.connect(transport, { timeout: 20_000 });
  const { tools } = await client.listTools();
  const names = new Set(tools.map(tool => tool.name));
  for (const name of ["extension_status", "get_chat_context", "delegate_coding_task", "get_task_status"]) {
    if (!names.has(name)) throw new Error("Missing MCP tool " + name);
  }
  console.log("ChatLink MCP tools discovered (" + mode + "): " + [...names].join(", "));
} finally {
  await client.close();
}
