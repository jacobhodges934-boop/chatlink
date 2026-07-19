# ChatLink

ChatLink lets Claude Code or OpenCode use the AI chat tabs already open in Chrome or Edge.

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

### Upgrading From 0.5.x

ChatLink 0.6.0 adds a required internal protocol version. Update the MCP server and browser extension together, click **Reload** for ChatLink in `chrome://extensions` or `edge://extensions`, then refresh every open AI chat tab before reconnecting an agent.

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

If the target AI page is already answering a previous question, ChatLink Mode should wait for that answer to finish before sending your new request. The agent should not ask you to decide whether to wait; `delegate_coding_task` handles that automatically. If waiting times out, open a fresh tab for that AI platform or manually stop the current webpage generation, then try again.

After sending, ChatLink also reads the AI answer back automatically. The normal path uses `delegate_coding_task`: it watches browser generation signals, checks that the answer text has stopped changing, performs a final read, and returns the new assistant reply. If structured chat extraction ever looks incomplete or stale, ask the agent to read the page content from that same tab; ChatLink can fall back to `get_page_content` to capture the visible AI webpage text.

### Mode Words You Can Use

The recommended user-facing name is **ChatLink Mode**. When you say any of the following, the agent should use ChatLink MCP tools instead of answering only with its own built-in model:

| What you say | Meaning |
|---|---|
| `ChatLink 模式` / `ChatLink mode` | Use ChatLink and pick from the currently open supported AI tabs |
| `GPT 模式` / `ChatGPT 模式` | Use the open ChatGPT tab by default |
| `Gemini 模式` | Use the open Gemini tab |
| `DeepSeek 模式` | Use the open DeepSeek tab |
| `Grok 模式` | Use the open Grok tab |
| `chat 模式` | Alias for ChatLink Mode; prefer saying ChatLink Mode when possible |

Examples:

```text
进入 ChatLink 模式，帮我问 ChatGPT：这个实现哪里最危险？
```

```text
用 GPT 模式问一下这段代码有没有 bug。
```

```text
用 Gemini 模式给这个方案一个第二意见。
```

```text
用 DeepSeek 模式 review 当前实现风险。
```

```text
用 chat 模式列出当前打开的 AI 标签页。
```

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

### OpenCode Solo

Write or merge this into `%USERPROFILE%\.config\opencode\opencode.json`:

```json
{
  "mcp": {
    "chatlink": {
      "type": "local",
      "command": ["node", "C:\\path\\to\\chatlink\\mcp-server\\dist\\index.js"],
      "enabled": true,
      "timeout": 15000
    }
  }
}
```

### Shared Mode

Configure both Claude Code and OpenCode to run:

```text
node <repo-root>\mcp-server\dist\cli.js connect
```

For OpenCode, the equivalent config is:

```json
{
  "mcp": {
    "chatlink": {
      "type": "local",
      "command": ["node", "C:\\path\\to\\chatlink\\mcp-server\\dist\\cli.js", "connect"],
      "enabled": true,
      "timeout": 15000
    }
  }
}
```

## MCP Tools

| Tool | What it does |
|---|---|
| `extension_status` | Checks whether the browser extension is connected |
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
| OpenCode cannot see tools | Confirm config uses `mcp.chatlink.command` as an array |
| Shared Mode does not connect | Run `node <repo-root>\mcp-server\dist\cli.js doctor` |
| Port conflict | Run `status`, then `doctor`; if a stale ChatLink daemon is running, run `stop` and restart the agent |
| Agent asks what to do when an AI tab is busy | Restart/update the agent and tell it to use ChatLink Mode. Normal sends should go through `delegate_coding_task`, which waits automatically |

If ChatLink worked before but suddenly shows disconnected, the browser extension may simply need a reload. This is common after installing, updating, restarting the browser, or refreshing agent configuration.

## Security Notes

- ChatLink runs locally.
- Do not expose `127.0.0.1:27182` or `127.0.0.1:27183` to a public network.
- Do not paste secrets into browser AI chats.
- Delegated task text and context are scanned for common secret patterns before sending.
