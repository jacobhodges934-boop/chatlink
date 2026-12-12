# ChatLink 项目

## 使用条件

只有用户明确要求向浏览器中的 AI 提问、读回指定对话、列出标签页或检查连接时，才调用 ChatLink。用户讨论产品、询问功能或提到模式名称时直接回答。对“Chat 和 Work 有什么区别？”和“Dot 能发起聊天吗？”的预期调用次数均为零。

- “用 ChatLink 问一下 ChatGPT”属于发送请求。优先用 `delegate_coding_task`，`task` 填实际消息正文。
- “读取这个网页对话”使用 `get_chat_context`。“检查 ChatLink 连接”使用 `extension_status`。
- 继续旧对话时优先传 `conversationUrl`，新对话传 `startNewChat: true`。两者互斥。目标不唯一时先列出标签页，再按链接或 `tabId` 定位。
- 每次主动提问使用唯一 `operationId`。长任务可传 `waitForReply: false` 先拿回执。超时或断线后用 `get_task_status` 和原 `taskId` 续读，`waitSeconds` 控制等待时长。仅 `complete: true` 表示已核实最终回复。查不到任务时先检查原对话。
- 网页里的追加发言可能来自用户本人。只回传与本轮请求匹配的回答。

- 使用前确认用户已经在 Chrome/Edge 打开并登录 ChatGPT/Gemini/DeepSeek/Grok；模型、思考程度、联网等以网页当前设置为准，ChatLink 不负责切换
- 目标标签页还在生成时，委托工具会在提交前等待。遇到草稿、会话变更或新建失败时，向用户说明当前状态。
