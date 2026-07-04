# TODO

## Architecture

- [x] **Solo stdio mode** — Claude Code or OpenCode can start ChatLink directly with `node dist/index.js`.
- [x] **Shared connector mode** — Claude Code and OpenCode can both use `node dist/cli.js connect`; the first agent starts the shared local daemon and the second reuses it.
- [x] **Local HTTP daemon** — the shared daemon serves MCP on `127.0.0.1:27183` with Bearer authentication.

## Public Scope

- [x] **Supported agents narrowed** — public docs and install scripts only describe Claude Code and OpenCode.
- [x] **Supported AI platforms narrowed** — public docs and tool descriptions only describe ChatGPT, Gemini, DeepSeek, and Grok.
- [ ] **Internal adapter cleanup** — untested adapters remain in the codebase for now but are not public product commitments.

## Tools

- [x] **`extension_status`** — checks whether the browser extension is connected.
- [x] **`list_ai_tabs`** — lists open ChatGPT, Gemini, DeepSeek, and Grok tabs.
- [x] **`get_chat_context`** — pulls conversation transcript from an AI chat tab.
- [x] **`get_page_content`** — reads readable text from a browser tab.
- [x] **`list_tabs`** — lists all open browser tabs with their tab IDs.
- [x] **`send_chat_message`** — sends a message to a supported AI chat tab.
- [x] **`delegate_coding_task`** — sends a task, waits for completion, and returns the new assistant response.
- [ ] **`screenshot_tab`** — capture a screenshot of an open tab and return MCP image content.

## Security

- [x] **Bridge crash on EADDRINUSE** — port-in-use retry no longer crashes via unhandled WebSocket server errors.
- [ ] **Rotate token on demand** — add a `chatlink-server --rotate-token` flag or MCP tool for invalidating existing local connections without restarting.
