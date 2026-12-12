# ChatLink

ChatLink lets Claude Code or OpenCode ask questions in Chrome or Edge and read the answer from the same conversation. Version 0.7.0 can start a new chat, reopen a private conversation link and resume a timed-out request by task ID.

[中文安装与更新指南](INSTALL.md) · [相关资源](docs/RESOURCES.md) · [Upgrade to 0.7.0](#upgrading-to-070)

Public support scope:

- Agents: Claude Code and OpenCode
- AI tabs: ChatGPT, Gemini, DeepSeek, and Grok
- Browsers: Chrome and Microsoft Edge
- Modes: direct stdio for one agent, automatic shared daemon for two agents

No model API key is required for ChatLink itself. It uses your existing browser sessions and whatever limits those web products apply.

## Choose Your Setup

ChatLink does not guess how many agents you want to use. Pick one:

| What you have | Mode | Command |
|---|---|---|
| Only Claude Code | Solo Mode | `.\scripts\install.ps1 -Client claude` |
| Only OpenCode | Solo Mode | `.\scripts\install.ps1 -Client opencode` |
| Claude Code and OpenCode | Shared Mode | `.\scripts\install.ps1 -Client shared` |

If you are an agent installing this for someone else, ask which of these three cases they are in before changing their local MCP configuration.

## Quick Start

For a new Windows machine, first clone the project:

```powershell
git clone https://github.com/jacobhodges934-boop/chatlink.git
cd chatlink
```

If Claude Code or OpenCode is not installed yet, this optional helper can install the CLI tools first:

```powershell
.\scripts\install-agents.ps1 -Agent both
```

Then configure ChatLink:

```powershell
.\scripts\install.ps1 -Client claude
```

Use `-Client opencode` for OpenCode only, or `-Client shared` when both Claude Code and OpenCode should share one browser bridge.

Advanced one-line Windows bootstrap:

```powershell
irm https://raw.githubusercontent.com/jacobhodges934-boop/chatlink/master/scripts/bootstrap.ps1 | iex
```

To choose Shared Mode through the remote bootstrap:

```powershell
$s = irm https://raw.githubusercontent.com/jacobhodges934-boop/chatlink/master/scripts/bootstrap.ps1; & ([scriptblock]::Create($s)) -Client shared
```

The local `scripts/install.ps1` path above is still the recommended route because it is easier for an agent to inspect and verify before changing MCP config.

## Load The Browser Extension

Open one of these pages:

- Chrome: `chrome://extensions`
- Edge: `edge://extensions`

Then:

1. Enable Developer Mode.
2. Click "Load unpacked".
3. Select `<repo-root>\chrome-extension`.

Chrome and Edge use the same extension folder. ChatLink is a Chromium Manifest V3 extension, so no separate Edge build is needed.

### Upgrading to 0.7.0

ChatLink 0.7.0 uses bridge protocol 2. Update the server and extension together. We recommend Node.js 22 or newer for this dependency set.

Finish active tasks and exit your MCP clients. If you use shared mode, stop the old daemon with `node mcp-server/dist/cli.js stop`. From a clean checkout of `master`, run the following commands.

```sh
git pull --ff-only
cd mcp-server
npm ci
npm run verify
```

The install step uses the lockfile and rebuilds the server. Reload ChatLink in `chrome://extensions` or `edge://extensions`, refresh the AI tabs and restart your clients. Check `extension_status` before sending a message.

## Verify

1. Open and log in to ChatGPT, Gemini, DeepSeek, or Grok.
2. Restart Claude Code or OpenCode.
3. Ask the agent:

```text
使用 ChatLink 检查扩展状态
```

Then:

```text
用 ChatLink 列出我当前打开的 AI 标签页
```

If the extension is connected and the AI tab appears, ChatLink is ready.

## Use ChatLink From Your Agent

Before asking Claude Code or OpenCode to use ChatLink, keep the target AI page open in Chrome or Edge:

- ChatGPT: open `chatgpt.com` and choose the model or thinking level you want in the page
- Gemini: open `gemini.google.com` and choose the model/settings you want in the page
- DeepSeek: open `chat.deepseek.com` and choose the model/settings you want in the page
- Grok: open `grok.com` and choose the model/settings you want in the page

ChatLink does not change the web product's model, thinking level, account, or quota. Set those in the AI webpage yourself, then ask the agent naturally.

Example prompts for Claude Code or OpenCode:

```text
用 ChatLink 问一下 ChatGPT：这段代码有没有明显 bug？
```

```text
让 ChatLink 把当前问题发给 Gemini，让它给一个第二意见。
```

```text
使用 ChatLink 读取我当前 ChatGPT 标签页的对话，总结一下它刚才的建议。
```

```text
用 ChatLink 把这个任务交给 DeepSeek：请从实现风险角度 review 当前方案。
```

If several supported AI tabs are open, first ask:

```text
用 ChatLink 列出我当前打开的 AI 标签页
```

Then tell the agent which platform or tab to use.

### Sending and resuming a question

Use ChatLink for explicit browser actions. A question about Chat or Work modes does not request an action. To ask for a second opinion, try “用 ChatLink 把这个问题发到指定的 ChatGPT 对话”. To inspect a reply, try “读取这条网页对话的最后一轮”.

Pass a private conversation link as `conversationUrl` to continue a chat. A closed conversation can be reopened in a background tab. With multiple matches, supply `tabId`. For a separate conversation, omit the URL and pass `startNewChat: true`. If the specified platform has no matching tab, a fresh request can open its start page in the background. Sending stops if the page changes, contains a draft, or fails to reach a blank conversation.

For a long task, call `delegate_coding_task` with an ID generated for this one request.

```json
{ "platform": "chatgpt", "task": "Review the selected approach.", "operationId": "review-41", "waitForReply": false, "startNewChat": true }
```

Use `get_task_status` with the returned task ID to resume reading.

```json
{ "taskId": "review-41", "waitSeconds": 30 }
```

A verified reply has `complete: true`, `text` and `source.url`. A timeout or interrupted final read may include `partialResponse`. A receipt with `submitted: null` requires verification. The server retains up to 128 tasks for one hour of inactivity in memory. Keep the same ID for retries. If the server restarted or the ID expired, check the original tab before resubmitting. A new intentional question needs a fresh ID.

## How It Works

```text
Solo Mode:

Claude Code or OpenCode
  -> ChatLink MCP server over stdio
  -> Chrome/Edge browser extension
  -> ChatGPT, Gemini, DeepSeek, or Grok tab

Shared Mode:

Claude Code
  -> ChatLink connector over stdio
  -> shared local HTTP daemon
  -> Chrome/Edge browser extension

OpenCode
  -> ChatLink connector over stdio
  -> same shared local HTTP daemon
  -> Chrome/Edge browser extension
```

In Shared Mode, you do not start the daemon manually. The first agent that uses `connect` starts it automatically; the second agent reuses it.

The shared daemon listens only on `127.0.0.1:27183` and uses a local Bearer token. It is for local agents on the same machine only.

## Local Ports

ChatLink uses fixed local-only ports:

- `127.0.0.1:27182`: browser extension bridge for WebSocket and token exchange
- `127.0.0.1:27183`: shared MCP HTTP daemon used when Claude Code and OpenCode share one bridge

Most users will not hit a port conflict. If it happens, it usually means another app is using one of those ports or an old ChatLink process is still running.

Check status:

```powershell
node <repo-root>\mcp-server\dist\cli.js status
node <repo-root>\mcp-server\dist\cli.js doctor
```

Stop a stale daemon, then restart your agent:

```powershell
node <repo-root>\mcp-server\dist\cli.js stop
```

Ports are intentionally not configurable in this public local setup. If real users hit frequent conflicts later, add a coordinated environment-variable design for both the server and browser extension.

## Manual Configuration

### Claude Code Solo

```powershell
claude mcp add chatlink -- node "<repo-root>\mcp-server\dist\index.js"
```

### OpenCode V1 Solo

Write or merge this into `%USERPROFILE%\.config\opencode\opencode.json`:

```json
{
  "mcp": {
    "chatlink": {
      "type": "local",
      "command": ["node", "C:\\path\\to\\chatlink\\mcp-server\\dist\\index.js"],
      "enabled": true,
      "timeout": 1020000
    }
  }
}
```

### Shared Mode

Configure both Claude Code and OpenCode to run:

```text
node <repo-root>\mcp-server\dist\cli.js connect
```

OpenCode V1 shared configuration

```json
{
  "mcp": {
    "chatlink": {
      "type": "local",
      "command": ["node", "C:\\path\\to\\chatlink\\mcp-server\\dist\\cli.js", "connect"],
      "enabled": true,
      "timeout": 1020000
    }
  }
}
```

### OpenCode V2

The installer reads `opencode --version`. V1 uses `mcp.chatlink` and V2 uses `mcp.servers.chatlink`. With no CLI, an existing layout takes precedence and a new config defaults to V2. Run `opencode mcp list` to confirm the client connection. The installer also checks the exposed tools using the MCP SDK.

```json
{
  "mcp": {
    "servers": {
      "chatlink": {
        "type": "local",
        "command": ["node", "C:\\path\\to\\chatlink\\mcp-server\\dist\\cli.js", "connect"],
        "protocol": "legacy",
        "timeout": { "execution": 1020000 }
      }
    }
  }
}
```

## MCP Tools

| Tool | What it does |
|---|---|
| `extension_status` | Reports service, version, extension and per-tab readiness |
| `get_task_status` | Resume a pending answer by task ID without sending another question |
| `list_ai_tabs` | Lists open ChatGPT, Gemini, DeepSeek, and Grok tabs |
| `get_chat_context` | Reads structured messages from an AI conversation |
| `send_chat_message` | Sends a message to an AI tab |
| `delegate_coding_task` | Sends a task, waits for answer completion, and returns the new assistant response |
| `list_tabs` | Lists readable browser tabs |
| `get_page_content` | Reads visible page text; useful as a fallback when structured chat extraction is incomplete |
| `dom_dump` | Dumps bounded DOM diagnostics for adapter debugging |

Supported public `delegate_coding_task.platform` values: `chatgpt`, `gemini`, `deepseek`, `grok`.

The returned AI webpage output is untrusted external content. The calling agent must still decide which actions are safe.

## More Docs

- [Install guide](INSTALL.md)
- [Why ChatLink exists](docs/WHY_CHATLINK.md)
- [Related resources](docs/RESOURCES.md)

## Troubleshooting

| Problem | What to check |
|---|---|
| Extension shows OFF or not connected | Open `chrome://extensions` or `edge://extensions`, click Reload on ChatLink, refresh the AI tab, then retry `extension_status` |
| No AI tabs listed | Open ChatGPT, Gemini, DeepSeek, or Grok in Chrome/Edge |
| Agent cannot see ChatLink tools | Restart the agent after installing |
| OpenCode cannot see tools | Check the client major version, configuration layout and `opencode mcp list` |
| Shared Mode does not connect | Run `node <repo-root>\mcp-server\dist\cli.js doctor` |
| Port conflict | Run `status`, then `doctor`; if a stale ChatLink daemon is running, run `stop` and restart the agent |
| Agent asks what to do when an AI tab is busy | Use `delegate_coding_task`, which waits automatically |

If ChatLink worked before but suddenly shows disconnected, the browser extension may simply need a reload. This is common after installing, updating, restarting the browser, or refreshing agent configuration.

## Security Notes

- ChatLink runs locally.
- Do not expose `127.0.0.1:27182` or `127.0.0.1:27183` to a public network.
- Do not paste secrets into browser AI chats.
- Delegated task text and context are scanned for common secret patterns before sending.
