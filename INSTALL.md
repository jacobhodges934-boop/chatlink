# ChatLink 安装指南

本项目对外只支持：

- Agent：Claude Code、OpenCode
- AI 平台：ChatGPT、Gemini、DeepSeek、Grok
- 浏览器：Chrome、Microsoft Edge

## 0. 没装过的人先看这里

安装顺序是：

1. 安装 Node.js 18+。
2. 安装 Claude Code 或 OpenCode。
3. 从 GitHub 获取 ChatLink。
4. 运行 ChatLink 安装脚本。
5. 在 Chrome 或 Edge 加载浏览器扩展。
6. 打开一个 AI 标签页并让 agent 验证连接。

全新电脑建议先这样拿项目：

```powershell
git clone https://github.com/jacobhodges934-boop/chatlink.git
cd chatlink
```

如果 Claude Code 或 OpenCode 还没装，可以先运行可选助手：

```powershell
.\scripts\install-agents.ps1 -Agent claude
.\scripts\install-agents.ps1 -Agent opencode
.\scripts\install-agents.ps1 -Agent both
```

这个助手只安装 CLI，不配置 API key、不处理登录、不配置 DeepSeek/Gemini 路由。

远程一行安装也可以用，但建议有 agent 帮你安装时优先采用上面的 `git clone` 本地路径，因为 agent 能先检查脚本内容再执行：

```powershell
irm https://raw.githubusercontent.com/jacobhodges934-boop/chatlink/master/scripts/bootstrap.ps1 | iex
```

如果远程一行安装也要直接选择 shared mode：

```powershell
$s = irm https://raw.githubusercontent.com/jacobhodges934-boop/chatlink/master/scripts/bootstrap.ps1; & ([scriptblock]::Create($s)) -Client shared
```

## 1. 选择模式

ChatLink 不会自动猜用户要几个 agent 共用。安装前先选一种模式：

| 用户情况 | 模式 | 命令 |
|---|---|---|
| 只用 Claude Code | Solo Mode | `.\scripts\install.ps1 -Client claude` |
| 只用 OpenCode | Solo Mode | `.\scripts\install.ps1 -Client opencode` |
| Claude Code 和 OpenCode 都要用 | Shared Mode | `.\scripts\install.ps1 -Client shared` |

如果你是帮别人安装的 agent，先问用户属于哪一种，再修改本机 MCP 配置。

在项目根目录运行：

```powershell
cd C:\path\to\chatlink
```

然后按用户情况执行上表里的命令。

## 2. 三种模式说明

### 只有 Claude Code

```powershell
.\scripts\install.ps1 -Client claude
```

Claude Code 会通过 stdio 直接启动 ChatLink：

```text
Claude Code -> node dist/index.js -> 浏览器扩展
```

### 只有 OpenCode

```powershell
.\scripts\install.ps1 -Client opencode
```

OpenCode 会通过 local MCP command 直接启动 ChatLink：

```text
OpenCode -> node dist/index.js -> 浏览器扩展
```

### Claude Code + OpenCode 都要用

```powershell
.\scripts\install.ps1 -Client shared
```

两边都会配置为 `connect` 模式：

```text
Claude Code -> stdio connector -> shared HTTP daemon -> 浏览器扩展
OpenCode    -> stdio connector -> shared HTTP daemon -> 浏览器扩展
```

用户不需要手动先启动 daemon。谁先使用 ChatLink，谁自动拉起 shared daemon；后启动的 agent 复用同一个 daemon。

## 3. 加载 Chrome/Edge 扩展

打开其中一个页面：

- Chrome：`chrome://extensions`
- Edge：`edge://extensions`

然后：

1. 开启开发者模式。
2. 点击“加载已解压的扩展程序”。
3. 选择：

```text
<项目根目录>\chrome-extension
```

Chrome 和 Edge 使用同一个扩展目录。ChatLink 是 Chromium Manifest V3 扩展，不需要单独的 Edge 版本。

## 4. 验证

1. 打开并登录 ChatGPT、Gemini、DeepSeek 或 Grok 标签页。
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

## 5. 平时怎么用

使用 ChatLink 前，本地浏览器里必须打开并登录对应 AI 网页。你想用哪个模型、思考程度、联网/深度思考等设置，就先在网页里自己选好：

- ChatGPT：打开 `chatgpt.com`，在页面里选择模型和思考程度。
- Gemini：打开 `gemini.google.com`，在页面里选择模型和设置。
- DeepSeek：打开 `chat.deepseek.com`，在页面里选择模型和设置。
- Grok：打开 `grok.com`，在页面里选择模型和设置。

ChatLink 不会替你切换网页模型，也不会绕过网页账号、额度或订阅限制。它做的是让 Claude Code 或 OpenCode 能读这个网页、向这个网页发消息、拿回回复。

可以直接对 Claude Code 或 OpenCode 这样说：

```text
用 ChatLink 问一下 ChatGPT：这段代码有没有明显 bug？
```

```text
用 ChatLink 把当前问题发给 GPT，让它给一个第二意见。
```

```text
使用 ChatLink 读取我当前 ChatGPT 标签页的对话，总结一下它刚才的建议。
```

```text
用 ChatLink 把这个任务交给 DeepSeek：请从实现风险角度 review 当前方案。
```

如果同时打开了多个 AI 标签页，先说：

```text
用 ChatLink 列出我当前打开的 AI 标签页
```

然后再告诉 agent 要用哪个平台或哪个标签页。

如果目标 AI 网页正在回答上一条问题，ChatLink 模式应该自动等待当前回答结束后再发送新任务。agent 不应该把“要不要等待”这个选择抛给用户；正常发任务应使用 `delegate_coding_task`，它会在发送前等待页面空闲。如果等待超时，再让用户打开一个新的对应 AI 标签页，或者手动停止当前网页生成。

发送以后，ChatLink 也会自动读取 AI 的新回答。正常路径是 `delegate_coding_task`：它会结合网页“正在生成/已停止”信号、回答内容稳定检查和最终复读，尽量判断回答确实完成后再返回结果。如果结构化对话读取偶发失效、内容不完整或看起来不对，可以让 agent 读取同一个标签页的页面内容，使用 `get_page_content` 把可见网页文本读回来作为兜底。

### 常用口令

建议公开叫法统一为 **ChatLink 模式**。用户说下面这些话时，agent 应该使用 ChatLink MCP 工具，而不是只用自己内置模型回答：

| 你怎么说 | 含义 |
|---|---|
| `ChatLink 模式` | 使用 ChatLink，根据当前打开的 AI 标签页选择或让用户指定 |
| `GPT 模式` / `ChatGPT 模式` | 默认使用当前打开的 ChatGPT 标签页 |
| `Gemini 模式` | 使用当前打开的 Gemini 标签页 |
| `DeepSeek 模式` | 使用当前打开的 DeepSeek 标签页 |
| `Grok 模式` | 使用当前打开的 Grok 标签页 |
| `chat 模式` | ChatLink 模式的别名，但建议优先说 ChatLink 模式 |

例子：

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

## 6. 端口说明

ChatLink 使用两个固定的本机端口：

- `127.0.0.1:27182`：浏览器扩展连接 ChatLink 的 WebSocket/token bridge。
- `127.0.0.1:27183`：shared daemon / 本机 MCP HTTP 复用入口，用于 Claude Code + OpenCode 共用。

普通用户一般不会遇到端口冲突。真的遇到时，通常是其他程序占用了端口，或者旧的 ChatLink 进程还在。

查看状态：

```powershell
node <项目根目录>\mcp-server\dist\cli.js status
node <项目根目录>\mcp-server\dist\cli.js doctor
```

停止旧 daemon，然后重启 agent：

```powershell
node <项目根目录>\mcp-server\dist\cli.js stop
```

当前公开版本先不做可配置端口，因为浏览器扩展、server、安装脚本和文档都要同步改，公开前容易增加回归风险。如果后面真实用户频繁遇到冲突，再单独做环境变量方案。

## 7. 手动配置

### Claude Code Solo

```powershell
claude mcp add chatlink -- node "<项目根目录>\mcp-server\dist\index.js"
```

### OpenCode Solo

写入或合并到 `%USERPROFILE%\.config\opencode\opencode.json`：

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

Claude Code 和 OpenCode 都配置为：

```text
node <项目根目录>\mcp-server\dist\cli.js connect
```

OpenCode 对应配置：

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

## 8. 常见问题

| 问题 | 解决 |
|---|---|
| 扩展显示 OFF / 未连接 | 打开 `chrome://extensions` 或 `edge://extensions`，找到 ChatLink 点“刷新/重新加载”，再刷新 AI 标签页，然后重新检查状态 |
| 工具不可用 | 重启 agent，确认 MCP 配置路径正确 |
| 找不到 AI 标签页 | 打开 ChatGPT、Gemini、DeepSeek 或 Grok |
| OpenCode 找不到工具 | 确认配置写在 `mcp.chatlink`，并且 `command` 是数组 |
| shared 模式异常 | 运行 `node <项目根目录>\mcp-server\dist\cli.js doctor` |
| 端口被占用 | 先运行 `status` 和 `doctor`；如果是旧 ChatLink 进程，运行 `stop` 后重启 agent |
| Edge 加载后无效 | 在 `edge://extensions` 里刷新扩展，再刷新 AI 标签页 |
| agent 不知道该问谁 | 先运行 `list_ai_tabs`，再指定 ChatGPT、Gemini、DeepSeek 或 Grok |
| AI 标签页正在生成时 agent 反问怎么办 | 这是旧用法；重启/更新 agent 后，发任务应使用 `delegate_coding_task` 自动等待，不需要用户手动选择 |
| AI 回答读取不完整 | 先用 `get_chat_context` 读结构化对话；如果仍不对，让 agent 对同一 tab 使用 `get_page_content` 读取页面可见文本 |
| 回答质量不对 | 到对应 AI 网页里手动切换模型、思考程度或联网设置后再试 |

如果之前能用，后来突然显示未连接，通常不是安装坏了，而是浏览器扩展或内容脚本状态旧了。优先到扩展管理页点一下 ChatLink 的刷新按钮，再刷新 AI 网页标签页。

## 9. 更新

```powershell
git pull
cd mcp-server
npm install
npm run build
```

然后在 `chrome://extensions` 或 `edge://extensions` 刷新扩展，并刷新 AI 标签页。

从 0.5.x 升级到 0.6.0 时，服务端和扩展必须一起更新。构建后在扩展管理页点击 ChatLink 的“重新加载”，刷新所有已打开的 AI 标签页，再重启 Claude Code 或 OpenCode；旧协议客户端会被明确拒绝，避免新旧代码静默混用。
