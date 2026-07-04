# ChatLink 项目

## MCP 工具使用铁律

- `delegate_coding_task` 的 `task` 参数**就是发给 AI 聊天的消息正文**，不是内部指令
- **轮询 GPT 回复** → 只用 `get_chat_context`（只读，无副作用）
- **发任务给 GPT** → 用 `delegate_coding_task` 或 `send_chat_message`
- **检查页面状态** → 用 `get_page_content`（只读）
- `delegate_coding_task` 会自动等待 AI 回答完成：优先看网页生成状态，配合内容稳定检查，最后再读取一次最终答案
- ChatLink 可以自动读取 AI 回答；如果结构化对话读取失效、内容不完整或明显不对，用 `get_page_content` 读取同一标签页的可见页面文本兜底
- 使用前确认用户已经在 Chrome/Edge 打开并登录 ChatGPT/Gemini/DeepSeek/Grok；模型、思考程度、联网等以网页当前设置为准，ChatLink 不负责切换
- 用户说“问 GPT / 问 ChatGPT / GPT模式 / ChatGPT模式 / Gemini模式 / DeepSeek模式 / Grok模式 / chat模式 / ChatLink模式”时，优先理解为使用 ChatLink MCP 工具
- 目标 AI 标签页正在生成上一条回答时，不要反问用户“要不要等”；默认用 `delegate_coding_task` 自动等待页面空闲后再发送。只有用户明确要求读取当前生成内容或取消时，才改用只读工具
- 用户指定平台但没有对应标签页时，先提示用户在 Chrome/Edge 打开并登录对应 AI 网页；多个同平台标签页时先 `list_ai_tabs` 再指定
- 🚫 绝对不要把 `delegate_coding_task` 当轮询/等待工具用——会往对话里塞垃圾消息，打断 AI 生成
