# TODO

## Architecture

- [x] **Solo stdio mode** — Claude Code or OpenCode can start ChatLink directly with `node dist/index.js`.
- [x] **Shared connector mode** — Claude Code and OpenCode can both use `node dist/cli.js connect`; the first agent starts the shared local daemon and the second reuses it.
- [x] **Local HTTP daemon** — the shared daemon serves MCP on `127.0.0.1:27183` with Bearer authentication.

## Public Scope

- [x] **Supported agents narrowed** — public docs and install scripts only describe Claude Code and OpenCode.
- [x] **Supported AI platforms narrowed** — public docs and tool descriptions only describe ChatGPT, Gemini, DeepSeek, and Grok.
- [x] **Chrome/Edge wording** — public docs describe one Chromium browser extension that can be loaded from Chrome or Edge.
- [x] **OpenCode MCP config shape** — installers write `mcp.chatlink.command` as an array and migrate the old `mcpServers.chatlink` entry.
- [x] **Agent installer helper** — optional Windows helper installs Claude Code and/or OpenCode CLI without changing model keys or login state.
- [x] **Project positioning docs** — README stays short while `docs/WHY_CHATLINK.md` and `docs/RESOURCES.md` carry philosophy, Codex comparison, and optional resources.
- [ ] **Internal adapter cleanup** — untested adapters remain in the codebase for now but are not public product commitments.

## Tools

- [x] **`extension_status`** — checks whether the browser extension is connected.
- [x] **`list_ai_tabs`** — lists open ChatGPT, Gemini, DeepSeek, and Grok tabs.
- [x] **`get_chat_context`** — pulls conversation transcript from an AI chat tab.
- [x] **`get_page_content`** — reads readable text from a browser tab.
- [x] **`list_tabs`** — lists all open browser tabs with their tab IDs.
- [x] **`send_chat_message`** — sends a message to a supported AI chat tab.
- [x] **`delegate_coding_task`** — sends a task, waits for completion, and returns the new assistant response.
- [x] **Busy-tab auto wait** — `delegate_coding_task` waits for a generating target tab to become idle before sending the next task.
- [ ] **`screenshot_tab`** — capture a screenshot of an open tab and return MCP image content.

## Security

- [x] **Bridge crash on EADDRINUSE** — port-in-use retry no longer crashes via unhandled WebSocket server errors.
- [ ] **Rotate token on demand** — add a `chatlink-server --rotate-token` flag or MCP tool for invalidating existing local connections without restarting.
