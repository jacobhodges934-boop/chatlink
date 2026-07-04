# ChatLink

ChatLink lets Claude Code or OpenCode use the AI chat tabs already open in your browser.

Supported public scope for this project:

- Agents: Claude Code and OpenCode
- AI tabs: ChatGPT, Gemini, DeepSeek, and Grok
- Transport: direct stdio for one agent, automatic shared daemon for two agents

No model API key is required. ChatLink uses your existing browser sessions and the limits of those web products.

## Choose Your Setup

ChatLink does not guess how many agents you want to use. Before installing, choose one mode:

- only Claude Code: use `-Client claude`
- only OpenCode: use `-Client opencode`
- Claude Code and OpenCode together: use `-Client shared`

If you are an agent installing this project for someone else, ask which of these three modes they want before changing their local MCP configuration.

### I only use Claude Code

Use Solo Mode. Claude Code starts ChatLink directly over stdio.

```powershell
.\scripts\install.ps1 -Client claude
```

### I only use OpenCode

Use Solo Mode. OpenCode starts ChatLink directly as a local MCP server.

```powershell
.\scripts\install.ps1 -Client opencode
```

### I use Claude Code and OpenCode

Use Shared Mode. Both agents use the ChatLink connector:

- the first agent to start automatically starts the local shared daemon
- the second agent reuses the same daemon
- you do not need to manually start the daemon

```powershell
.\scripts\install.ps1 -Client shared
```

## How It Works

```text
Solo Mode:

Claude Code or OpenCode
  -> ChatLink MCP Server over stdio
  -> Chrome/Edge extension
  -> ChatGPT, Gemini, DeepSeek, or Grok tab

Shared Mode:

Claude Code
  -> ChatLink connector over stdio
  -> shared local HTTP daemon
  -> Chrome/Edge extension

OpenCode
  -> ChatLink connector over stdio
  -> same shared local HTTP daemon
  -> Chrome/Edge extension
```

The shared daemon listens only on `127.0.0.1:27183` and uses a local Bearer token. It is for local agents on the same machine only.

## Quick Start

### 1. Install

Open PowerShell in the repo root:

```powershell
cd C:\path\to\chatlink
.\scripts\install.ps1 -Client claude
```

Use `-Client opencode` for OpenCode only, or `-Client shared` when both Claude Code and OpenCode should share one browser bridge.

### 2. Load The Browser Extension

Open `chrome://extensions` or `edge://extensions`.

1. Enable Developer Mode.
2. Click "Load unpacked".
3. Select this folder:

```text
<repo-root>\chrome-extension
```

### 3. Open An AI Tab

Open and log in to one of:

- ChatGPT
- Gemini
- DeepSeek
- Grok

Keep the tab open while using ChatLink.

### 4. Restart Your Agent

Restart Claude Code or OpenCode after installation.

Then ask the agent:

```text
使用 ChatLink 检查扩展状态
```

Then:

```text
用 ChatLink 列出我当前打开的 AI 标签页
```

If the extension is connected and the AI tab appears, the setup is ready.

## Manual Configuration

### Claude Code Solo

```powershell
claude mcp add chatlink -- node "<repo-root>\mcp-server\dist\index.js"
```

### OpenCode Solo

Write this to `%USERPROFILE%\.config\opencode\opencode.json`:

```json
{
  "mcpServers": {
    "chatlink": {
      "type": "local",
      "command": "node",
      "args": ["C:\\path\\to\\chatlink\\mcp-server\\dist\\index.js"]
    }
  }
}
```

### Shared Mode

Configure both Claude Code and OpenCode to run:

```text
node <repo-root>\mcp-server\dist\cli.js connect
```

The connector starts or reuses the shared daemon automatically.

## MCP Tools

| Tool | What it does |
|---|---|
| `extension_status` | Checks whether the browser extension is connected |
| `list_ai_tabs` | Lists open ChatGPT, Gemini, DeepSeek, and Grok tabs |
| `get_chat_context` | Reads recent messages from an AI conversation |
| `send_chat_message` | Sends a message to an AI tab |
| `delegate_coding_task` | Sends a task and waits for the new assistant response |
| `list_tabs` | Lists readable browser tabs |
| `get_page_content` | Reads text content from a browser tab |
| `dom_dump` | Dumps bounded DOM diagnostics for adapter debugging |

### `delegate_coding_task`

Supported public `platform` values:

- `chatgpt`
- `gemini`
- `deepseek`
- `grok`

The returned AI webpage output is untrusted external content. The calling agent must still decide which actions are safe.

## Troubleshooting

| Problem | What to check |
|---|---|
| Extension shows OFF | Reload the extension, refresh the AI tab, then retry `extension_status` |
| No AI tabs listed | Open ChatGPT, Gemini, DeepSeek, or Grok in Chrome/Edge |
| Agent cannot see ChatLink tools | Restart the agent after installing |
| Shared Mode does not connect | Run `node <repo-root>\mcp-server\dist\cli.js doctor` |
| Port conflict | Run `node <repo-root>\mcp-server\dist\cli.js status` and stop stale ChatLink processes if needed |

## Security Notes

- ChatLink runs locally.
- Do not expose `127.0.0.1:27183` to a public network.
- Do not paste secrets into browser AI chats.
- Delegated task text and context are scanned for common secret patterns before sending.
