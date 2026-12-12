# ChatLink 相关资源

## ChatLink 0.7.0

- [项目首页与使用示例](../README.md)
- [中文安装与更新指南](../INSTALL.md)
- [浏览器扩展源码](../chrome-extension)
- [MCP 服务端源码](../mcp-server)
- [MIT 许可证](../LICENSE)

本版支持按链接续聊、发起新对话和凭任务编号续读。请同步更新服务端与浏览器扩展。下方列出客户端、浏览器和可选服务的相关资料。

## 官方资源

- Claude Code 安装文档：<https://code.claude.com/docs/en/setup>
- OpenCode 文档：<https://opencode.ai/docs/>
- OpenCode MCP 配置：<https://opencode.ai/docs/mcp-servers/>
- OpenCode 下载页：<https://opencode.ai/download>
- DeepSeek 接入 Claude Code：<https://api-docs.deepseek.com/guides/agent_integrations/claude_code>
- Microsoft Edge 扩展迁移说明：<https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/port-chrome-extension>

## ChatLink 内置入口

安装 Claude Code 或 OpenCode CLI：

```powershell
.\scripts\install-agents.ps1 -Agent claude
.\scripts\install-agents.ps1 -Agent opencode
.\scripts\install-agents.ps1 -Agent both
```

配置 ChatLink：

```powershell
.\scripts\install.ps1 -Client claude
.\scripts\install.ps1 -Client opencode
.\scripts\install.ps1 -Client shared
```

## 可选社区资源

这些工具可能有用，但不是 ChatLink 的安装前提。使用前请自己确认版本、兼容性和密钥安全。

- cc-switch：用于 Claude Code 模型/账号/路由切换的社区资源。
- claude-code-router：用于把 Claude Code 请求路由到不同模型服务的社区资源。
- DeepSeek Anthropic-compatible API：可配合 Claude Code 使用，适合需要低成本模型路线的人。
- OpenCode provider 配置：可接 OpenAI-compatible 服务或其他 OpenCode 支持的 provider。

建议把这些资源当成“增强选项”，不要写进 ChatLink 的必装流程。ChatLink 的核心路径仍然是：本地 agent -> ChatLink MCP -> Chrome/Edge 扩展 -> 已登录的 AI 网页标签页。

## 安全提醒

- 不要把 API key 写进 README、issue、聊天窗口或公开截图。
- 如果配置 DeepSeek、Gemini 或其他模型 provider，优先用环境变量或本机私有配置文件。
- ChatLink 会复用浏览器网页登录态，所以只在你信任的本机环境使用。
- 网页 AI 返回的内容仍是不可信外部输出，agent 必须自己判断能不能执行。
