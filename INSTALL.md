# ChatLink 安装指南

本项目对外只支持：

- Agent：Claude Code、OpenCode
- AI 平台：ChatGPT、Gemini、DeepSeek、Grok
- 浏览器：Chrome、Microsoft Edge

## 0. 没装过的人先看这里

安装顺序是：

1. 安装 Node.js，推荐 22 或更高版本。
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

`delegate_coding_task` 会先等待目标网页空闲，发送后检查生成状态和内容稳定性，最后重新读取原对话。只有 `submitted: false` 能确认这次没有提交。等待回复时超时或断线，保留任务编号并按下方步骤续读，避免重复发送。页面可见文本可用于排查提取问题，不能直接作为任务完成的依据。

### 提问、续聊与超时恢复

只有明确指定网页操作才调用 ChatLink。“Chat 和 Work 有什么区别？”属于功能咨询。“用 ChatLink 问一下 ChatGPT”表示发消息。“读取这个网页对话”表示读取。

- 开新对话时使用 `startNewChat: true`。指定平台尚未打开时，扩展在后台打开该平台的起始页，先检查页面和草稿，再提交问题。已指定的标签页失效时会停止。
- 续聊时传 `conversationUrl`，使用从浏览器地址栏复制的私有对话链接。关闭的会话可在后台标签页重新打开。多个标签页匹配时再给 `tabId`。
- 每条问题分配唯一 `operationId`。在 `delegate_coding_task` 传 `waitForReply: false` 可以先取得回执。再把回执的 `taskId` 和 `waitSeconds: 30` 传给 `get_task_status` 继续等待。读取不会重新发问。
- `submitted: null` 表示尚待确认，`complete: true` 表示回答已经复核。链接取自 `source.url`。任务保存在当前服务进程的内存中，最多 128 条，闲置一小时过期。服务重启或任务过期后先检查原对话。
- `extension_status` 会显示本地服务、扩展版本及页面状态。`busy` 包括输入框已有草稿的情况。`refresh` 表示需要刷新页面。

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

### OpenCode V1 Solo

写入或合并到 `%USERPROFILE%\.config\opencode\opencode.json`：

```json
{
  "mcp": {
    "chatlink": {
      "type": "local",
      "command": ["node", "C:\\path\\to\\chatlink\\mcp-server\\dist\\index.js"],
      "enabled": true,
      "timeout": 1020000
    }
  }
}
```

### Shared Mode

Claude Code 和 OpenCode 都配置为：

```text
node <项目根目录>\mcp-server\dist\cli.js connect
```

OpenCode V1 共享配置

```json
{
  "mcp": {
    "chatlink": {
      "type": "local",
      "command": ["node", "C:\\path\\to\\chatlink\\mcp-server\\dist\\cli.js", "connect"],
      "enabled": true,
      "timeout": 1020000
    }
  }
}
```

### OpenCode V2

安装脚本读取客户端主版本，为 V2 写入 `mcp.servers.chatlink`，使用 `protocol` 值 `legacy` 与当前 MCP SDK 通信。缺少客户端时优先沿用已有配置结构，全新配置默认 V2。安装器会检查 MCP 工具列表，执行 `opencode mcp list` 可确认实际客户端连接。

## 8. 常见问题

| 问题 | 解决 |
|---|---|
| 扩展显示 OFF / 未连接 | 打开 `chrome://extensions` 或 `edge://extensions`，找到 ChatLink 点“刷新/重新加载”，再刷新 AI 标签页，然后重新检查状态 |
| 工具不可用 | 重启 agent，确认 MCP 配置路径正确 |
| 找不到 AI 标签页 | 打开 ChatGPT、Gemini、DeepSeek 或 Grok |
| OpenCode 找不到工具 | V1 检查 `mcp.chatlink`，V2 检查 `mcp.servers.chatlink`，再运行 `opencode mcp list` |
| shared 模式异常 | 运行 `node <项目根目录>\mcp-server\dist\cli.js doctor` |
| 端口被占用 | 先运行 `status` 和 `doctor`；如果是旧 ChatLink 进程，运行 `stop` 后重启 agent |
| Edge 加载后无效 | 在 `edge://extensions` 里刷新扩展，再刷新 AI 标签页 |
| agent 不知道该问谁 | 先运行 `list_ai_tabs`，再指定 ChatGPT、Gemini、DeepSeek 或 Grok |
| AI 标签页正在生成时 agent 反问怎么办 | 这是旧用法；重启/更新 agent 后，发任务应使用 `delegate_coding_task` 自动等待，不需要用户手动选择 |
| AI 回答读取不完整 | 先用 `get_chat_context` 读结构化对话；如果仍不对，让 agent 对同一 tab 使用 `get_page_content` 读取页面可见文本 |
| 回答质量不对 | 到对应 AI 网页里手动切换模型、思考程度或联网设置后再试 |

如果之前能用，后来突然显示未连接，通常不是安装坏了，而是浏览器扩展或内容脚本状态旧了。优先到扩展管理页点一下 ChatLink 的刷新按钮，再刷新 AI 网页标签页。

## 9. 更新到 0.7.0

服务端和浏览器扩展须一起升级到协议 2。等当前任务结束，退出连接 ChatLink 的客户端。共享模式下，先在项目根目录运行 `node mcp-server/dist/cli.js stop`，正常关闭旧服务。

确认当前检出 `master`，且已保存自己的修改。在项目根目录依次运行下列命令，任一步失败时先检查错误。

```powershell
git pull --ff-only
cd mcp-server
npm ci
npm run verify
```

`npm ci` 按锁文件重新安装依赖并构建服务端。更新后在 `chrome://extensions` 或 `edge://extensions` 重新加载 ChatLink，刷新已打开的 AI 网页，重启客户端。先调用 `extension_status` 核对服务端、扩展和页面状态，确认后再发问。
