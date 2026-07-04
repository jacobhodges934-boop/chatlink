# ChatLink 安装指南

本项目对外只支持：

- Agent：Claude Code、OpenCode
- AI 平台：ChatGPT、Gemini、DeepSeek、Grok

## 前提

- Node.js 18+
- Chrome 116+ 或 Edge 116+
- 已安装 Claude Code 或 OpenCode
- 至少打开并登录一个 AI 标签页：ChatGPT、Gemini、DeepSeek 或 Grok

## 推荐安装

ChatLink 不会自动猜用户要几个 agent 共用。安装前先选一种模式：

- 只用 Claude Code：`-Client claude`
- 只用 OpenCode：`-Client opencode`
- Claude Code 和 OpenCode 都要用：`-Client shared`

如果你是帮别人安装的 agent，先确认用户属于哪一种模式，再修改本机 MCP 配置。

在项目根目录运行：

```powershell
cd C:\path\to\chatlink
```

### 只有 Claude Code

```powershell
.\scripts\install.ps1 -Client claude
```

Claude Code 会通过 stdio 直接启动 ChatLink。

### 只有 OpenCode

```powershell
.\scripts\install.ps1 -Client opencode
```

OpenCode 会通过 local MCP command 直接启动 ChatLink。

### Claude Code + OpenCode 都要用

```powershell
.\scripts\install.ps1 -Client shared
```

两边都会配置为 `connect` 模式。谁先启动，谁自动拉起 shared daemon；后启动的 agent 复用同一个 daemon。用户不需要手动先启动 daemon。

## 加载浏览器扩展

1. 打开 `chrome://extensions` 或 `edge://extensions`。
2. 开启开发者模式。
3. 点击“加载已解压的扩展程序”。
4. 选择：

```text
<项目根目录>\chrome-extension
```

## 验证

1. 打开 ChatGPT、Gemini、DeepSeek 或 Grok 标签页。
2. 重启 Claude Code 或 OpenCode。
3. 对 agent 说：

```text
使用 ChatLink 检查扩展状态
```

4. 再说：

```text
用 ChatLink 列出我当前打开的 AI 标签页
```

能看到扩展连接成功和 AI 标签页列表，就说明可用。

## 手动配置

### Claude Code Solo

```powershell
claude mcp add chatlink -- node "<项目根目录>\mcp-server\dist\index.js"
```

### OpenCode Solo

写入 `%USERPROFILE%\.config\opencode\opencode.json`：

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

Claude Code 和 OpenCode 都配置为：

```text
node <项目根目录>\mcp-server\dist\cli.js connect
```

`connect` 会自动启动或复用本机 shared daemon。

## 常见问题

| 问题 | 解决 |
|---|---|
| 扩展显示 OFF | 重新加载扩展，刷新 AI 标签页，再检查状态 |
| 工具不可用 | 重启 agent，确认 MCP 配置路径正确 |
| 找不到 AI 标签页 | 打开 ChatGPT、Gemini、DeepSeek 或 Grok |
| shared 模式异常 | 运行 `node <项目根目录>\mcp-server\dist\cli.js doctor` |
| 端口被占用 | 运行 `node <项目根目录>\mcp-server\dist\cli.js status` 查看状态 |

## 更新

```powershell
git pull
cd mcp-server
npm install
npm run build
```

然后在 `chrome://extensions` 或 `edge://extensions` 刷新扩展，并刷新 AI 标签页。
