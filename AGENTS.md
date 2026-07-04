# ChatLink Agent Instructions

These rules apply to any agent using this repository: Claude Code, OpenCode, Codex, or another MCP-capable coding agent.

## Supported Public Scope

- Agents documented for users: Claude Code and OpenCode
- Browser AI platforms: ChatGPT, Gemini, DeepSeek, Grok
- Browsers: Chrome and Microsoft Edge

Do not present untested clients or AI platforms as public ChatLink support.

## When The User Says ChatLink/GPT Mode

If the user says any of these phrases, use ChatLink MCP tools instead of answering only with your own built-in model:

- `问 GPT`
- `问 ChatGPT`
- `GPT模式`
- `ChatGPT模式`
- `Gemini模式`
- `DeepSeek模式`
- `Grok模式`
- `chat模式`
- `ChatLink模式`

Recommended mapping:

- `ChatLink模式` or `chat模式`: use ChatLink and select from open supported AI tabs.
- `GPT模式` or `ChatGPT模式`: use the ChatGPT tab.
- `Gemini模式`: use the Gemini tab.
- `DeepSeek模式`: use the DeepSeek tab.
- `Grok模式`: use the Grok tab.

## Tool Rules

- To send a new task to a browser AI page, prefer `delegate_coding_task`.
- `delegate_coding_task.task` is the exact message body sent to the AI page.
- If the target tab is currently generating a previous answer, do not ask the user whether to wait. `delegate_coding_task` automatically waits for the page to become idle before sending.
- `delegate_coding_task` also waits for the new AI answer to finish. It uses browser generation signals plus content-stability checks, then re-reads the final answer before returning.
- Use `get_chat_context` only when the user asks to read, inspect, summarize, or monitor the current conversation.
- If structured chat reading is incomplete, stale, or looks wrong, use `get_page_content` on the same tab as a fallback to read the visible AI page text.
- Do not repeatedly call `delegate_coding_task` as a polling tool. That sends new messages and can pollute the AI chat.
- `send_chat_message` is a low-level direct send tool. For normal user requests like "ask GPT" or "ChatLink mode", use `delegate_coding_task`.
- If the user specifies a platform but no matching tab is open, tell the user to open and log in to that AI page in Chrome or Edge.
- If several matching tabs are open and the intended one is unclear, call `list_ai_tabs` and ask the user to choose the platform/tab.

## Browser Page Settings

ChatLink uses the model, thinking level, browsing mode, account, quota, and other settings already selected in the AI webpage. It does not switch those settings for the user.

Before expecting ChatLink to work, the user must:

1. Load the ChatLink browser extension in Chrome or Edge.
2. Open and log in to ChatGPT, Gemini, DeepSeek, or Grok.
3. Select the model/thinking settings in that webpage.
4. Restart the agent after MCP installation.

If the extension appears disconnected, first reload ChatLink in `chrome://extensions` or `edge://extensions`, then refresh the AI tab and retry `extension_status`.
