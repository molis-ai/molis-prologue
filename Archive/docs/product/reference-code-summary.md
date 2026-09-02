# 对标项目真实实现摘要

| 字段 | 内容 |
|------|------|
| 日期 | 2026-08-24 |
| 源码 | Adeptify `409f9ff2e`；Pi v2 `5cd93f688`；Apache Maka `8801edc32`（remote fixed snapshot）；qm `7f2c9163`；CodePilot `73a7f880` |
| 用途 | Adeptify 是替换/优化主基线；Pi v2、Apache Maka、qm、CodePilot 用于补齐设计证据；**均非**运行时依赖 |
| 授权边界 | 一骏已以 Adeptify 作者身份明确授权 Prologue 复制、修改和再发布必要源码；仍须按 Item 最小 vendor-in 并逐文件登记。Pi v2/qm 为 MIT；Apache Maka 为 Apache-2.0 / Incubating，需保留 LICENSE/NOTICE；CodePilot 为 BUSL-1.1，只作 clean-room 行为参考 |

---

## 1. Pi v2（earendil-works/pi）

### 1.0 v2 当前差异

本页所称 **Pi v2** 是 `@earendil-works/pi-agent-core` 已默认导出的 `AgentHarness` v2 / session v2 profile，不是另一个仓库。当前固定源码为 `5cd93f688aaab89dbb6dfa4aca535f21796ae185`，package release 为 `0.84.2`；底层 Session 已演进为 lane-based v4 storage model。

- `AgentHarness` v2 与 durable `Session` / `SessionRepo` 成为默认 surface，旧 experimental subpath与legacy repository已移除。
- append-only JSONL、atomic publication、torn-tail recovery、open-operation query与SQLite backend提供恢复/并发参考。
- typed telemetry、testing subpath和provider-neutral schema可作为 Module Testing Harness与安全 capture 的对照。
- 部分 operation path仍显式 `HarnessNotImplemented`；Pi 默认进程权限也不构成Prologue Host、Policy、sandbox或真实恢复证据。

### 1.1 包结构（实码）

| 包 | npm 名 | 职责 |
|----|--------|------|
| `packages/ai` | `@earendil-works/pi-ai` | 统一 LLM API、多 Provider、model catalog、auth/credential、images、retry/overflow |
| `packages/agent` | `@earendil-works/pi-agent-core` | loop、`AgentHarness`、session repository、compaction、tools/skills 与事件流 |
| `packages/coding-agent` | `@earendil-works/pi-coding-agent` | CLI coding agent：session、tools、skills、compaction、extensions |
| `packages/tui` | `@earendil-works/pi-tui` | 终端 UI（产品壳，Prologue 不抄） |
| `packages/telemetry` | `@earendil-works/pi-telemetry` | vendor-neutral telemetry Contract、schema、testing 与 conformance |
| `packages/session-backends/sqlite-node` | `@earendil-works/pi-session-backend-sqlite-node` | AgentHarness v2 Session 的 Node SQLite backend |
| `packages/protocol` / `client` / `server` | 远程 session 协议（CBOR） | 可选远程 harness，非 V1 必须 |

### 1.2 Agent 循环（真实行为）

- 入口：`packages/agent/src/agent-loop.ts`
  - `agentLoop(prompts, context, config, signal, streamFn)`：带新 user 消息开跑
  - `agentLoopContinue`：无新 user 消息续跑（retry / 已有 toolResult）
  - 全程 `EventStream` 推送事件；LLM 边界才转 provider Message
- agent 包本身已包含 `AgentHarness`、session repository、compaction 与一组 tools/skills；coding-agent 再组合 `AgentSession` 管 cwd、历史、reload
- **无内置 FS/网络权限系统**（README 明示）：默认等同启动用户权限；隔离靠 Docker / micro-VM / OpenShell 外挂

### 1.3 Coding 内置工具（`coding-agent/src/core/tools`）

| 工具 | 文件 | 说明 |
|------|------|------|
| read | `read.ts` | 读文件 |
| write | `write.ts` | 写文件 |
| edit | `edit.ts` + `edit-diff.ts` | 编辑 / diff |
| bash | `bash.ts` + `bash-executor.ts` | shell |
| grep | `grep.ts` | 内容搜索 |
| find | `find.ts` | 找文件 |
| ls | `ls.ts` | 列目录 |
| — | `file-mutation-queue.ts` | 文件变更串行队列，防并发写乱 |

另有：`output-accumulator`、`truncate` 控制工具输出体积。

### 1.4 其它实装能力

| 能力 | 位置/机制 |
|------|-----------|
| Skills | `core/skills.ts`：目录发现、frontmatter、ignore（`.gitignore`/`.ignore`/`.fdignore`） |
| Compaction | `core/compaction/`：长会话压缩；**branch-summarization** 切分支时摘要 |
| Extensions | `core/extensions` + examples：动态 tools、tool override、deferred tools |
| Slash commands | `slash-commands.ts` |
| Session | session-manager、export-html、usage-totals、cache-stats |
| Model | multi-provider registry、resolver、runtime credentials |
| Trust | project-trust / trust-manager（项目信任，非完整 sandbox 策略机） |
| SDK | `core/sdk.ts` + `examples/sdk`：无 TUI 可编程入口 |

### 1.5 对 Prologue 的启示

| 应学 | 应避免/加强 |
|------|-------------|
| LLM 与 agent-core 分包清晰 | **必须自带** sandbox×approval（Pi 默认无） |
| 标准工具集 read/write/edit/bash/grep/find/ls | 不抄 TUI/CLI 产品 |
| file mutation queue、工具输出截断 | 远程 CBOR server 可 P2 |
| skills + ignore 文件发现 | — |
| compaction + 分支摘要 | — |
| extensions 扩展工具 | 与 Hooks/Plugin 对齐 |

---

## 2. qm（yc-software/qm）

### 2.1 架构（实码）

- **Headless core**（`src/`）：Fastify API + orchestrator + harness 路由
- **可插拔 harness**（`src/harness/`）：
  - `pi-harness.ts`（依赖 `@earendil-works/pi-*`）
  - `opencode-harness.ts`
  - `codex-harness.ts` + `codex-app-server.ts`（JSON-RPC 子进程）
  - `claude-harness.ts`（`@anthropic-ai/claude-agent-sdk`）
  - `harness-router.ts`、`mock-harness.ts`、`context-compaction.ts`、`replay.ts`
- **持久化**：Postgres + pg-boss（sessions / memory / queue / audit / budget…）
- **Sandbox**：`local-sandbox`、`aws-sandbox`、docker、sprites；per-scope 计算机
- **产品插件**：Slack、Web UI、admin（**Prologue 不做**）

### 2.2 Scope 模型（多人协同的根基）

`src/types.ts`：

```text
ScopeKind = personal | channel | team | org | group
ScopeId = `${kind}:${ref}`
```

- 每人 `personal` scope；channel/group 为 **共享协作 scope**
- ACL / grant：skill、artifact、权限在 scope 间授予
- Session 绑定 scope + conversation kind（dm/channel/group）
- **「多人协同」主要落在 channel/team/group + Slack/Web 表面**，不是单机 SDK 刚需

### 2.3 安全姿态（可独立于多人）

`src/security/security-posture.ts`：

| 姿态 | 行为（实码） |
|------|----------------|
| `dangerous` | 无 inbound 筛选、无 tool 审批暂停 |
| `auto`（默认） | 对 **外部/provenance 内容** 做 classifier 筛选；tool 默认不逐个 pause |
| `strict` | 几乎所有 harness tool 需人批（除无副作用 turn ender） |

另有：`command-policy` 硬拒绝（递归删、危险 SQL 等）**在所有姿态生效**。
org 可设 floor，scope 只能 **收紧** 不能放宽。

### 2.4 Skills / Memory / 后台

| 模块 | 实码要点 |
|------|----------|
| Skills | skill-store、pack-fetcher（**git 拉 skill pack**）、bundle、collision、materialize、seed |
| Memory | memory-service + strategies + postgres；notebook；scope 隔离 |
| Cron | scheduler + pg-boss job queue |
| Runs/worker | 后台 worker、signals、tool-ledger、idempotency |
| Tools | 小而固定的 core tool 面；`execute` 进 scope sandbox；background exec/monitor |
| Policy | command-policy、approval grants、egress |
| Connectors | OAuth、service creds、reach |

### 2.5 对 Prologue 的启示与优先级

| 能力 | 建议优先级 | 理由 |
|------|------------|------|
| 安全姿态 Strict/Auto/Dangerous + command 硬规则 | **P0/P1** | 单用户也需要；可映射 P-01..04 |
| 可插拔 harness 接口 | **P1** | V1 自有 loop；接口预留对齐 qm |
| 本地/容器 sandbox | **P0** | 与 Pi 差异化刚需 |
| Skill pack 从 git 导入 | **P1** | 增强 SK/PL |
| Cron / 后台 run 队列 | **P1** | A-34 |
| Compaction / replay | **P0/P1** | 与 Pi 一致 |
| **多人 scope（channel/team/group）协同** | **P2 后置** | 依赖 IM/Web 与 org 身份；非无 UI SDK 首版 |
| **跨人 skill grant / org 推广** | **P2** | 多人组织能力 |
| Slack/Web/admin 部署 | **OUT** | 产品壳 |
| Postgres 多租户全套 | **P2** | V1 可用本地存储 |

---

## 3. CodePilot（clean-room 参考）

CodePilot 的当前版本采用 BUSL-1.1（Change Date 为 2029-03-16）。因此 Prologue 不复制其源码、测试夹具、内部 API 形状或可识别实现细节，只记录可由公开行为独立验证的设计启示。

| 可吸收的行为证据 | Prologue 的独立设计方向 |
|------------------|------------------------|
| runtime override 显式且 fail-closed | 运行时选择不能静默回落 |
| capability truth matrix | adapter 启动时发布真实能力回执，调用前验证 |
| 未知事件的兼容兜底 | 保留原始事件元数据并发出 `unknown`，而不是丢弃 |
| opaque session ref + fingerprint | 每个 adapter 自有外部引用，稳定身份与运行指纹分离 |
| mutation taxonomy | 写操作在策略、审批、账本中使用同一分类 |
| permission token/HMAC/single-use | 审批票据带作用域、过期时间、nonce，并只能消费一次 |
| child attribution | 所有子 Agent 事件保留父子 provenance |

不沿用的内容包括：仅内存 checkpoint、未接线的并行安全、进程重启即失效的 permission secret，以及把产品 UI/远程编排面带进 SDK 核心。

---

## 4. Apache Maka（Incubating）

固定官方源码：[`apache/maka@8801edc32bd83740a2062b63e644ca5ca255e282`](https://github.com/apache/maka/tree/8801edc32bd83740a2062b63e644ca5ca255e282)。本轮未本地检出、未构建、未复制文件；结论来自该 fixed revision 的官方 README、ARCHITECTURE、LICENSE/NOTICE。

| 机制 | 对 Prologue 的参考价值 | 边界 |
|---|---|---|
| `Runtime Host`（Maka 术语）是唯一 Runtime API 与执行 authority | 强化所有调用回到同一权威 Runtime 的原则 | 不把它等同于 Prologue 原生 Host；Prologue 仍保持 facade → application → Port → Host 分层 |
| Runtime Event Log 是 model/tool/termination canonical fact | 对照 event、receipt、resource 与 recovery projection 的单一事实 | 不复制 transcript/event schema；继续遵守Prologue redaction/bounds |
| SessionManager / AgentRun / Agent Graph | lifecycle owner与child Session调度分开，所有activation回到同一 Runtime | 不新建第二 Session/Goal/Graph repository |
| `core/storage/runtime/runtime-host/eval` | 为Prologue module core、platform package和Harness分层提供实码对照 | 不机械照抄物理包；仍按Prologue dependency/consumer Gate拆分 |
| immutable eval attempt + earliest valid result | 对照可恢复Harness、infra retry与结果选择 | Eval不拥有产品Runtime状态，不把benchmark结果当产品行为证据 |

Apache Maka 使用 Apache License 2.0 且处于 Incubating。任何源码复用必须先固定文件和 commit，在 VENDOR 登记 LICENSE、适用的 NOTICE/DISCLAIMER 与改造点；Desktop/TUI/CLI、Electron 壳、品牌和产品工作流不进入 SDK。

---

## 5. 与 Adeptify / Prologue 对照一句话

| 维度 | Pi v2 | Apache Maka | qm | Adeptify 参考 | Prologue 目标 |
|------|----|----|----|---------------|---------------|
| 定位 | 可嵌入agent harness + coding CLI | local-first agent workspace + single Runtime Host | 组织级 multiplayer harness | 桌面产品 + 厚引擎 | **独立无 UI SDK** |
| 权限 | 默认弱 | Runtime Host集中拥有permissions | 姿态 + command policy强 | 审批/Pending强 | **Host×Policy×Approval正交强边界** |
| 持久化/恢复 | durable lane Session + repo | canonical Event Log + recovery projection | worker/ledger/replay | Host/Session/ResultResource | **Operation/Attempt/Event/Receipt单owner** |
| 工具 | 经典coding七件套 | Runtime tool layer | 小tool面 + sandbox execute | 丰富builtin + Artifact | coding七件套 + 五域 |
| 多人/Graph | lane/tree session | child Session Agent Graph | 多人scope核心 | 弱/产品 | **Board P0；同工程真并行P1** |
| 依赖 | 自包含monorepo | Apache多包workspace | 依赖多种external harness | monorepo | **独立单包，参考仓依赖为零** |

---

## 6. 修订

| 版本 | 日期 | 说明 |
|------|------|------|
| v3 | 2026-08-24 | 将 Pi v2 fixed snapshot 与 Apache Maka fixed remote snapshot纳入正式参考；补 durable Session/Harness、single Runtime Host、canonical event/recovery和package owner对照 |
| v2 | 2026-08-04 | 明确 Adeptify 主基线、CodePilot clean-room 边界，并校正 Pi 当前 agent 包能力 |
| v1 | 2026-08-04 | 首次基于 reference/pi、reference/qm shallow clone 的实码摘要 |
