# 为什么做 ChatLink

ChatLink 的出发点很简单：把浏览器里的 GPT 和其他网页 AI 当成一个外接模型大脑，让本地 agent 能读它、问它、把任务交给它，再把结果带回本地工作流。

很多人已经在浏览器里登录了 ChatGPT、Gemini、DeepSeek 或 Grok，也可能已经在 OpenCode 里接入了一些免费或低成本模型。ChatLink 把这些资源接到 Claude Code 或 OpenCode 上，让一个普通本地 agent 也能获得比较像“多模型协作”的能力。

## 它解决什么

- 让 Claude Code 或 OpenCode 直接读取当前 AI 网页对话。
- 让 agent 把代码任务、解释任务、审查任务交给已打开的 AI 标签页。
- 让一个人电脑上的 Claude Code 和 OpenCode 可以共享同一个浏览器桥。
- 在不额外配置模型 API key 的情况下，复用已有网页登录状态。

这里的“零成本”更准确地说，是“零新增模型 API 成本”：ChatLink 自己不需要模型 API key，但浏览器平台本身的免费额度、订阅限制、地区限制和风控规则仍然由各平台决定。

## 和 Codex 的关系

ChatLink 不是 Codex 的完全替代品。Codex 的优势在于完整的桌面工作流、原生连接器、执行环境、权限体验和更稳定的一体化协作。

ChatLink 更像一个压力缓解工具：

- 当 Codex 额度紧张时，可以让 Claude Code 或 OpenCode 分担普通阅读、解释、草稿、审查和部分代码修改任务。
- 当你想对同一个问题问多个模型时，可以让 agent 调用浏览器里的 ChatGPT、Gemini、DeepSeek 或 Grok 做第二意见。
- 当任务不需要 Codex 的完整能力时，可以用 OpenCode + ChatLink 跑一个更轻、更低成本的工作流。

适合用 ChatLink 替代或分流的场景：

- 阅读项目结构和生成初步方案。
- 让网页 AI 对一段代码做解释或 review。
- 把重复性修改、文档润色、错误分析交给低成本模型先跑。
- Claude Code 和 OpenCode 之间共享同一个浏览器 AI 上下文。

不建议说它已经完全替代 Codex 的场景：

- 需要 Codex 原生插件、连接器或桌面深度集成。
- 需要高可靠的本地执行、沙箱、权限和回滚体验。
- 需要强一致的长期任务编排和跨工具状态管理。

## 本地协作经验

如果本机同时使用 Codex、Claude Code 和 OpenCode，建议让一个 agent 做主协调，另一个 agent 做审查、第二意见或低成本执行。不要让多个 agent 同时改同一批文件。

如果 Claude Code 连接 Codex 时提示 `No shared Codex runtime is active yet`，这不一定是坏了。先运行 `/codex:setup`，如果返回 ready，再用真实的 `/codex:*` 命令测试，不要一开始就重装。

ChatLink 的 shared mode 也是类似思路：Claude Code 和 OpenCode 都配置 `connect`，谁先使用谁启动本机 shared daemon，后来的 agent 复用同一个 daemon。

## 适合谁

- 想在本地用 Claude Code 或 OpenCode，但希望复用浏览器 AI 能力的人。
- 想把 ChatGPT、Gemini、DeepSeek、Grok 作为外部脑来辅助编码的人。
- Codex 额度不够用，希望把一部分任务分流给其他 agent 和网页模型的人。
- 想搭一个低成本、可手动验证、可本地掌控的多 agent 工作流的人。
