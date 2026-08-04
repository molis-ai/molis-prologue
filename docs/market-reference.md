# 市场与参考实现快照

| 字段 | 值 |
|---|---|
| 快照日期 | 2026-08-04 |
| 用途 | 记录外部事实、采用边界与可复核 revision；不替代 requirements/architecture |
| 原则 | exact commit、许可先行、无 runtime/path/git dependency；来源变化须新快照 |

## 本地参考仓

| 参考 | 本地路径 | 当前 commit | 许可结论 | 采用 | 不采用 / 限制 |
|---|---|---|---|---|---|
| Adeptify | /Users/yijunwang/code/adeptify | 409f9ff2efb1b8748aeff363757e4fcfd7c71271 | 仓库根未发现公开 LICENSE；作者已明确授权 Prologue 为替换 SDK 复制、修改和再发布 | 行为基线、消费者迁移顺序、ResultResource/恢复/五域边界、按 Item 最小 vendor-in | 不整仓复制；每个 vendored 文件先登记来源/改造/归属；不作为运行时/path 依赖 |
| Pi | /Users/yijunwang/code/reference/pi | 32850ef7c5edff7a6eee0214516fbb7382bf292d | MIT，Copyright 2025 Mario Zechner | 统一 provider/loop、agentLoopContinue、coding tools、mutation queue、compaction/branch summary、Skill discovery、dynamic tools 的边界参考 | 不采用 TUI/CLI 产品壳、默认弱权限、远程 CBOR server；若未来复制具体文件，先写 VENDOR/NOTICE、固定文件与 commit |
| qm | /Users/yijunwang/code/reference/qm | 7f2c916360f1797a8ff2a77ce2ce40c5fabab087 | MIT，Copyright 2026 QM contributors | Strict/Auto/Dangerous 姿态、全姿态 command hard deny、skill pack、cron/worker、Harness capability truth | 多人 channel/team/group、跨人 grant、Slack/Web 与 Postgres 多租户均后置 P2；若复制具体文件先登记 VENDOR/NOTICE |
| CodePilot | /Users/yijunwang/reference/CodePilot | 73a7f880dcc7f10e8980e9f8b88cb2bd58d2aef9 | BUSL-1.1；Additional Use Grant 排除商业用途；Change Date 2029-03-16，之后 Apache-2.0 | 仅采用可独立表达的行为需求：requested/effective truth receipt、unknown event、opaque adapter session、permission attribution、capability matrix | **Clean-room only**：不复制源码、fixture、API 形状、命名或派生实现；不 vendor-in，不作为依赖 |

以上 commit 由本地 git rev-parse HEAD 获取。许可判断基于各快照根 LICENSE；Adeptify 因根许可缺失而采取最保守结论。依赖包自身的许可证不构成 Adeptify 仓库代码的再发布授权。

## 采用规则

1. 参考仓只用于理解行为与失败语义；Prologue 的 public contract 由本仓 requirements、architecture 与 Item 文档定义。
2. MIT 来源若需要复制具体实现，必须先新增 docs/VENDOR.md，逐文件记录 source path、commit、license、notice 与改造点；本快照不是复制授权清单。
3. Adeptify 已获作者授权，但仍只允许先登记后最小 vendor-in；CodePilot 无论技术相似度如何均为 **clean-room only**。
4. 禁止 npm/git/path runtime dependency 指向任一参考仓；CI 必须在这些仓库不存在时通过。
5. 市场产品只借鉴 capability 与安全语义，不复制 UI、品牌工作流或专有云。

## TypeScript AI SDK / Runtime 对照

| 参考 | 官方能力事实 | Prologue 采用 | 明确差异 |
|---|---|---|---|
| [Vercel AI SDK Core](https://ai-sdk.dev/docs/reference/ai-sdk-core) | provider registry、middleware、typed tool schema、streaming、MCP client | provider-neutral types、typed schema、stream/tool fixture 与 clean consumer DX | 不把 tool `execute` callback 当作安全边界；本机/外部副作用仍必须经过 Host、Policy、Approval、Receipt |
| [OpenAI Agents SDK](https://openai.github.io/openai-agents-js/) | Agent/Tool/Handoff、Session/RunState、HITL interruption、Guardrail、Tracing | serialized resumable state、approval 前后复验、tool/agent boundary、safe tracing | Provider-neutral；handoff/delivery 不绕开 Effect；pending state 绑定 exact definition version，不要求并装两版 SDK |
| [LangGraph JS](https://docs.langchain.com/oss/javascript/langgraph/) | thread/checkpoint、interrupt、time travel、durable graph execution | checkpointed durable state、interrupt/resume、branch/replay evidence | V1 不默认暴露通用 graph DSL；resume/replay 不允许未登记副作用随 node 重跑 |
| [Mastra](https://mastra.ai/en/reference/workflows/snapshots) | typed workflow、snapshot、suspend/resume、agent/tool/memory/MCP 组合 | finite workflow starter、snapshot 引用、长任务 suspend/resume 语义 | 产品流程留在 App；大数据只存 ResultResource/AppData ref，不塞进 workflow snapshot |

市场 SDK 的“方便调用”与桌面 Runtime 的“可以承诺副作用和恢复”是两层问题。Prologue 会保留前者的短 bootstrap，但不会为了 API 简短而让 callback、graph node 或 middleware 绕过统一 Effect owner。

## 官方资料

- OpenAI Codex：[Approvals and security](https://learn.chatgpt.com/docs/agent-approvals-security)、[Sandboxing](https://learn.chatgpt.com/docs/sandboxing)、[AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md)、[MCP](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
- Anthropic Claude Code：[Permissions](https://code.claude.com/docs/en/permissions)、[Hooks](https://code.claude.com/docs/en/hooks-guide)、[Subagents](https://code.claude.com/docs/en/sub-agents)、[Checkpointing](https://code.claude.com/docs/en/checkpointing)
- OpenCode：[Agents](https://opencode.ai/docs/agents)、[V2 Permissions](https://opencode.ai/v2/docs/permissions)
- Model Context Protocol：[Current specification 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25)、[Tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)、[Versioning](https://modelcontextprotocol.io/docs/learn/versioning)
- Pi source：[earendil-works/pi](https://github.com/earendil-works/pi)
- qm source：[yc-software/qm](https://github.com/yc-software/qm)

MCP 版本必须通过 initialize 协商；本文记录的 current specification 链接不授权实现期静默升级。实现与 fixture 应固定支持版本，并在合同变更时重新审计。

## 2026-08-04 在线复核结论

| 官方事实 | 对 Prologue 的约束 |
|---|---|
| Codex 把 sandbox 与 approval 分开描述，并提供分层 `AGENTS.md` | 保持 `Sandbox ∩ Policy ∩ Approval` 三层求交；仓库规则不能代替 OS enforcement |
| Claude Code 的 permission modes、细粒度 deny/ask、deterministic hooks 与 subagent 独立上下文仍是正式能力 | Permission 必须支持 hard deny；Hook 需要结构化输入输出与生命周期事件；Subagent 权限只能收窄 |
| Claude Code checkpoint 明确不覆盖 shell、副 Agent、外部变更、symlink/hardlink 等边界 | ITEM-16 的 supported/excluded file matrix 和“外部副作用不可 rewind”必须写成 Contract，不能承诺泛化 undo |
| OpenCode V2 使用有序 permission rules，并采用 deny-dominant 解析 | Prologue Policy 冲突解析固定为 hard deny 优先，不能让后置 allow 覆盖禁止项 |
| MCP current protocol revision 仍为 `2025-11-25`，Resources、Prompts、Tools 是不同控制面，版本在 initialize 协商 | ITEM-21 必须分别实现 Resources/Prompts/Tools capability truth，并固定 fixture 协议版本；禁止 silent upgrade |
