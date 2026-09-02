# 市场与参考实现快照

| 字段 | 值 |
|---|---|
| 快照日期 | 2026-08-24（在 2026-08-16 基础上新增 Pi v2 与 Apache Maka 固定参考快照） |
| 用途 | 记录外部事实、采用边界与可复核 revision；不替代 requirements/architecture |
| 原则 | exact commit、许可先行、无 runtime/path/git dependency；来源变化须新快照 |
| SDK 立场 | **Prologue 不运营** Skill/Plugin/MCP「商店」或 Hub；只定义引擎 registry + **Catalog Source Adapter** 合同，由 App/生态 adapter 对接各市场（见 plan-review **R124～R125**） |

## 本地参考仓

| 参考 | 本地路径 | 本快照冻结 commit | 许可结论 | 采用 | 不采用 / 限制 |
|---|---|---|---|---|---|
| Adeptify | /Users/yijunwang/code/adeptify | 409f9ff2efb1b8748aeff363757e4fcfd7c71271（仅 Nexus 248 identity baseline） | 仓库根未发现公开 LICENSE；作者已明确授权 Prologue 为替换 SDK 复制、修改和再发布 | 行为基线、消费者迁移顺序、ResultResource/恢复/五域边界、按 Item 最小 vendor-in | 当前 SDK/Host/migration replacement surface 不由本表拥有，只能读取 `migration/consumer-source-lock.json` 的 current source role；不整仓复制或作为运行时/path 依赖 |
| Pi v2 | /Users/yijunwang/code/reference/pi | 5cd93f688aaab89dbb6dfa4aca535f21796ae185 | MIT，Copyright 2025 Mario Zechner | AgentHarness v2、lane-based durable Session/SessionRepo、open-operation recovery、typed telemetry，以及统一 provider/loop、coding tools、mutation queue、compaction/branch summary、Skill discovery、dynamic tools 的边界参考 | 不采用 TUI/CLI 产品壳、默认弱权限、远程 CBOR server或尚未完成的operation path；若未来复制具体文件，先写 VENDOR/NOTICE、固定文件与 commit |
| qm | /Users/yijunwang/code/reference/qm | 7f2c916360f1797a8ff2a77ce2ce40c5fabab087 | MIT，Copyright 2026 QM contributors | Strict/Auto/Dangerous 姿态、全姿态 command hard deny、skill pack、cron/worker、Harness capability truth | 多人 channel/team/group、跨人 grant、Slack/Web 与 Postgres 多租户均后置 P2；若复制具体文件先登记 VENDOR/NOTICE |
| CodePilot | /Users/yijunwang/reference/CodePilot | 73a7f880dcc7f10e8980e9f8b88cb2bd58d2aef9 | BUSL-1.1；Additional Use Grant 排除商业用途；Change Date 2029-03-16，之后 Apache-2.0 | 仅采用可独立表达的行为需求：requested/effective truth receipt、unknown event、opaque adapter session、permission attribution、capability matrix | **Clean-room only**：不复制源码、fixture、API 形状、命名或派生实现；不 vendor-in，不作为依赖 |

上表 Adeptify/qm/CodePilot 是 2026-08-04 frozen snapshot，Pi v2 是 2026-08-24 frozen snapshot；均不表示仓库未来 HEAD。许可判断基于各快照根 LICENSE；Adeptify 因根许可缺失而采取最保守结论。Adeptify 的 current replacement surface 及四消费者 current HEAD 只由 `migration/consumer-source-lock.json` 持有，不能用本表的 Nexus identity revision 覆盖。依赖包自身的许可证不构成 Adeptify 仓库代码的再发布授权。

### 远程固定源码快照（尚未本地检出）

| 参考 | 官方源码 / frozen revision | 许可结论 | 采用 | 不采用 / 限制 |
|---|---|---|---|---|
| [Apache Maka](https://github.com/apache/maka) (Incubating) | [`8801edc32bd83740a2062b63e644ca5ca255e282`](https://github.com/apache/maka/tree/8801edc32bd83740a2062b63e644ca5ca255e282) | Apache License 2.0，仓库含 LICENSE/NOTICE/DISCLAIMER；复制具体文件必须登记适用的 NOTICE/DISCLAIMER 与 incubating 状态 | `Runtime Host`（Maka 术语）作为唯一 Runtime authority、canonical Runtime Event Log、SessionManager/AgentRun lifecycle、recovery projection、Agent Graph reconciliation、`core/storage/runtime/runtime-host/eval` package owner、immutable attempt/earliest-valid eval semantics | 不把 Maka `Runtime Host` 等同于 Prologue 原生 Host；不采用产品壳、Electron composition、Maka public schema/品牌/产品工作流；未完成本地源码审计前不 vendor-in、不作为依赖 |

### 文档级参考（无本地固定 commit）

| 参考 | 资料 | 许可/边界 | 采用（能力语义） | 明确不采用 |
|---|---|---|---|---|
| [Hermes Agent](https://github.com/nousresearch/hermes-agent)（Nous Research） | 官方文档 2026-08-07 复核：[Skills](https://hermes-agent.nousresearch.com/docs/user-guide/features/skills)、[Tools](https://hermes-agent.nousresearch.com/docs/user-guide/features/tools)、[Security](https://hermes-agent.nousresearch.com/docs/user-guide/security) | 仓库声明 MIT；**本快照未 shallow clone，未做源码级 digest** | progressive skill load、hardline deny 地板、skill 声明式 env/credential、包安全扫描思路、多 terminal backend 作为**执行环境**、Hub 安全扫描分级 | 产品 TUI/gateway/IM 壳、**自营 Skills Hub 运营**、容器内跳过 dangerous-cmd 检查、默认 Agent 自由 `skill_manage`、YOLO 产品开关原样复制 |
| [agentskills.io](https://agentskills.io) | Skill 开放包格式/互操作叙述 | 以站点与生态实践为准；实现期再钉规范版本 | SKILL.md + frontmatter 作为 **import profile** 输入（plan-review R134） | 不把该站点做成 SDK 内置商店 |
| Claude Code / Codex / OpenCode | 见下文「官方资料」 | 产品文档 | 权限、Hooks、Subagent、Sandbox×Approval、deny-dominant | UI/品牌工作流/专有云 |

若未来将 Hermes 升为「本地参考仓」，必须：shallow clone 固定 commit、更新本表、评估是否仅 clean-room、禁止 path/git 运行时依赖。

## 采用规则

1. 参考仓只用于理解行为与失败语义；Prologue 的 public contract 由本仓 requirements、architecture 与 Item 文档定义。
2. MIT / Apache-2.0 来源若需要复制具体实现，必须先更新 docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md，逐文件记录 source path、commit、license、NOTICE 与改造点；本快照不是复制授权清单。
3. Adeptify 已获作者授权，但仍只允许先登记后最小 vendor-in；CodePilot 无论技术相似度如何均为 **clean-room only**。
4. 禁止 npm/git/path runtime dependency 指向任一参考仓；CI 必须在这些仓库不存在时通过。
5. 市场产品只借鉴 capability 与安全语义，不复制 UI、品牌工作流或专有云。
6. **外部市场 / Hub / 目录**：只作为 Catalog Source Adapter 的对接目标；SDK 不内置 listing 运营、账号体系或「默认上架源」（plan-review R124）。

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
- Hermes Agent：[Docs home](https://hermes-agent.nousresearch.com/docs/)、[Skills](https://hermes-agent.nousresearch.com/docs/user-guide/features/skills)、[Tools & toolsets](https://hermes-agent.nousresearch.com/docs/user-guide/features/tools)、[Security](https://hermes-agent.nousresearch.com/docs/user-guide/security)、[GitHub](https://github.com/nousresearch/hermes-agent)
- Model Context Protocol：[Current specification 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25)、[Tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)、[Versioning](https://modelcontextprotocol.io/docs/learn/versioning)
- DeepSeek API：[Create Chat Completion](https://api-docs.deepseek.com/api/create-chat-completion)、[Reasoning Model](https://api-docs.deepseek.com/guides/reasoning_model)
- Skill 包生态：[agentskills.io](https://agentskills.io)、[skills.sh](https://skills.sh/)（Vercel 目录，**仅 adapter 目标**）
- Pi v2 source：[earendil-works/pi](https://github.com/earendil-works/pi)
- Apache Maka source：[apache/maka](https://github.com/apache/maka)、[Architecture](https://github.com/apache/maka/blob/main/ARCHITECTURE.md)、[License](https://github.com/apache/maka/blob/main/LICENSE)
- qm source：[yc-software/qm](https://github.com/yc-software/qm)

MCP 版本必须通过 initialize 协商；本文记录的 current specification 链接不授权实现期静默升级。实现与 fixture 应固定支持版本，并在合同变更时重新审计。

DeepSeek 文档仅用于校准一个已冻结的 OpenAI-compatible synthetic fixture：2026-08-09 复核到 `max_tokens`、stream `reasoning_content`、`stream_options.include_usage`、`[DONE]`、Tool 与 JSON output 等协议事实。Prologue ACT-ITEM-03-004 只承诺自身版本化的 `openai-compatible-chat-completions-v1` dialect，不承诺自动兼容任意 endpoint，也禁止以 DeepSeek 品牌、model、hostname 或 payload 猜测能力。运行时 Contract 仍只由 ITEM-03 的 `contract.md` / `behavior.md` 拥有。

## DeepSeek Harness 固定快照与当前决策（2026-08-16）

- 评估对象：`deepseek-ai/deepseek-harness@47f943859bef60e4160492346772ded9b24f765a`；这是 2026-08-14 已核对的源码快照，不代表今日远端 HEAD。
- 观察范围：Cordis 插件树、Profile、Preset、Bundle、Session、Goal、Subagent、ACP 与 Headless 示例；该快照用于比较 Runtime / Harness / 组合发行边界，没有复制代码，也没有完成构建、adapter 或真实运行验收。
- 产品决定：DSH 继续作为架构与竞争参考，**不进入当前外部 Runtime 适配计划**。第一轮真实外部 adapter 从 Claude Code 或 Grok 中选择，继续经 Prologue adapter 暴露给 Flyleaf。
- 重新评估条件：只有 Claude Code / Grok 无法暴露某项必须验证的合同差异，或出现明确用户价值时，才另行评估 DSH；不得因此提前 A-35、A-38 或 ITEM-35。

## Catalog / 市场生态（Adapter 目标，非 SDK 产品面）

下列生态说明「外面有什么可对接」；**Prologue core 不实现其商店/Hub**。

| 生态 / 源 | 典型载荷 | 建议对接层 | 备注 |
|---|---|---|---|
| 本地目录 / monorepo `**/SKILL.md` | Skill 包 | SkillSourcePort + import profile（已有 SK-04 方向） | P0 级摄入 |
| git 固定 commit pack | Skill/Plugin 树 | Host 网络 + immutable commit（SK-13） | 禁止 branch/tag 运行时漂移 |
| agentskills.io 形包 | SKILL.md + references/scripts | Catalog adapter → Skill registry | R134 import profile |
| skills.sh / GitHub skills 仓 | 第三方 Skill 目录 | **App adapter**；trust=community 默认 | 安装前 verify+scan |
| Hermes Skills Hub / ClawHub / LobeHub / browse.sh 等 | 多源 Hub | **仅 App/生态 adapter**；不进 `@prologue/sdk` 依赖 | 扫描分级可参考，不抄运营 |
| MCP server 目录 / mcp.json | server command/url/env schema | MCP descriptor adapter → ITEM-21 | env 默认剥离 |
| Claude/Codex plugin 市场概念 | plugin manifest 包 | Plugin adapter → ITEM-22 | UI 归 App |
| Provider model catalog | 模型列表/能力 | Provider adapter → ITEM-03 | 已有方向 |
| npm/插件包（若有） | tarball + signature | prepareInstall digest/签名（R114） | 无「应用商店」API |

统一摄入流水线（逻辑，非强制单 Port 名）：

```text
adapter.list/search (optional, App)
  → adapter.inspect (metadata only)
  → adapter.fetch (Host network / local read)
  → verify (digest / optional signature / optional PackageScanPort)
  → map to Prologue manifest
  → registry.register (Skill/Plugin/MCP/…) with provenance
  → never execute payload as code during install
```

## Hermes 对照摘要（2026-08-07 文档复核）

| 主题 | Hermes 事实（文档） | Prologue 建议采用 | 不采用 / 差异 |
|---|---|---|---|
| Skill 存储 | `~/.hermes/skills/` 单真相；bundled/hub/agent-created | 精确版本 registry + discover 不自动 register | 不默认用户家目录全局可变库为唯一 owner |
| 加载 | L0 list → L1 view → L2 reference file | progressive disclosure（R126） | 不把 Hub 浏览做成 SDK API |
| 格式 | SKILL.md + frontmatter；agentskills 兼容 | import profile（R134） | 运行时只认 Prologue SkillManifest |
| 自改进 | `skill_manage`；可选 write_approval | 默认关；可选 Pending 门（R131） | 不默认 Agent 任意改 Skill |
| Tool | toolsets 开关；terminal/file/web/browser… | catalog + StartInput allow/deny + 系统 Tool 闭集 | 不复制 toolset 品牌名 |
| 执行后端 | local/docker/ssh/singularity/modal/daytona/vercel | Execution Environment Port（R133）；P0 本机 | 不在 core 绑七云厂商 |
| 审批 | smart/manual/off；hardline；approvals.deny；timeout deny | hard deny 地板（R127）+ Policy×Approval | 不照搬 YOLO 产品语义 |
| 容器 | 容器 backend **跳过** dangerous-cmd 检查 | **禁止**跳过 Policy（R128） | 容器只增 Host 能力 |
| 写安全 | 保护路径；`HERMES_WRITE_SAFE_ROOT` | authorized-root + path hard deny | — |
| 网络 | SSRF、blocklist、redirect 复验 | Host 每跳 assert；web-fetch 合同 | — |
| Hub | 多源安装 + 安全扫描 + trust 级 | 扫描/ trust 作 adapter 输入；**不自营 Hub** | 商店 UI/运营 |

## 2026-08-04 在线复核结论

| 官方事实 | 对 Prologue 的约束 |
|---|---|
| Codex 把 sandbox 与 approval 分开描述，并提供分层 `AGENTS.md` | 保持 `Sandbox ∩ Policy ∩ Approval` 三层求交；仓库规则不能代替 OS enforcement |
| Claude Code 的 permission modes、细粒度 deny/ask、deterministic hooks 与 subagent 独立上下文仍是正式能力 | Permission 必须支持 hard deny；Hook 需要结构化输入输出与生命周期事件；Subagent 权限只能收窄 |
| Claude Code checkpoint 明确不覆盖 shell、副 Agent、外部变更、symlink/hardlink 等边界 | ITEM-16 的 supported/excluded file matrix 和“外部副作用不可 rewind”必须写成 Contract，不能承诺泛化 undo |
| OpenCode V2 使用有序 permission rules，并采用 deny-dominant 解析 | Prologue Policy 冲突解析固定为 hard deny 优先，不能让后置 allow 覆盖禁止项 |
| MCP current protocol revision 仍为 `2025-11-25`，Resources、Prompts、Tools 是不同控制面，版本在 initialize 协商 | ITEM-21 必须分别实现 Resources/Prompts/Tools capability truth，并固定 fixture 协议版本；禁止 silent upgrade |

## 2026-08-07 在线复核结论（增补）

| 官方 / 生态事实 | 对 Prologue 的约束 |
|---|---|
| Hermes 将 Skills Hub、messaging gateway、多云 terminal backend 做成**产品**，同时 Skill 包遵循开放 SKILL.md 形态 | SDK 只吸收引擎语义；Hub/IM/云后端用 **Adapter / Host environment**，不进 core 产品面 |
| Hermes hardline blocklist 在 yolo / approvals.off 之下仍生效；用户 `approvals.deny` 可增补 | hard deny 地板不可被 posture/never/always-allow 关闭（R127）；用户规则只增硬拒绝 |
| Hermes 在 **container** 后端跳过 dangerous-command 审批（容器当边界） | Prologue **不得**复制该捷径；换执行环境仍走 Effect/Policy/Host assert（R128） |
| 多源 Skill 市场（skills.sh、GitHub taps、well-known skills、ClawHub 等）并存 | 证明「多 adapter」需求真实；**禁止** SDK 绑定单一 Hub 或内置默认远程商店 |
| agentskills.io / SKILL.md 成为跨 agent 互操作常见形态 | 需要 import profile，而不是第二运行时 Skill 模型（R134） |
| Tool 执行在成熟 agent 中均触发审批、路径/命令策略、网络 SSRF 等 | 与现有 ITEM-12/13/14 一致：Tool 必经 Policy×Sandbox×Approval；本次复核**加强** hardline 与「后端切换不旁路」表述 |

可落地的优化项只写入 [`plan-review.md`](./plan-review.md) **R124～R134**；本文件不修改 requirements/architecture/SSOT。
