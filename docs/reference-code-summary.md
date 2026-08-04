# 对标项目真实实现摘要

| 字段 | 内容 |
|------|------|
| 日期 | 2026-08-04 |
| 源码 | Adeptify `409f9ff2e`；Pi `32850ef7`；qm `7f2c9163`；CodePilot `73a7f880` |
| 用途 | Adeptify 是替换/优化主基线；Pi、qm、CodePilot 用于补齐设计证据；**均非**运行时依赖 |
| 授权边界 | 一骏已以 Adeptify 作者身份明确授权 Prologue 复制、修改和再发布必要源码；仍须按 Item 最小 vendor-in 并逐文件登记。Pi/qm 为 MIT；CodePilot 为 BUSL-1.1，只作 clean-room 行为参考 |

---

## 1. Pi（earendil-works/pi）

### 1.1 包结构（实码）

| 包 | npm 名 | 职责 |
|----|--------|------|
| `packages/ai` | `@earendil-works/pi-ai` | 统一 LLM API、多 Provider、model catalog、auth/credential、images、retry/overflow |
| `packages/agent` | `@earendil-works/pi-agent-core` | loop、`AgentHarness`、session repository、compaction、tools/skills 与事件流 |
| `packages/coding-agent` | `@earendil-works/pi-coding-agent` | CLI coding agent：session、tools、skills、compaction、extensions |
| `packages/tui` | `@earendil-works/pi-tui` | 终端 UI（产品壳，Prologue 不抄） |
| `packages/protocol` / `client` / `server` | 远程 session 协议（CBOR） | 可选远程 harness，非 V1 必须 |
| `packages/storage` | sqlite 等 | 本地存储实验 |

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

## 4. 与 Adeptify / Prologue 对照一句话

| 维度 | Pi | qm | Adeptify 参考 | Prologue 目标 |
|------|----|----|---------------|---------------|
| 定位 | 可嵌套 agent 工具包 + coding CLI | 组织级 multiplayer harness | 桌面产品 + 厚引擎 | **独立无 UI SDK** |
| 权限 | 默认弱 | 姿态 + command policy 强 | 审批/Pending 强 | **强（学 qm 姿态 + 自研沙箱）** |
| 工具 | 经典 coding 七件套 | 小 tool 面 + sandbox execute | 丰富 builtin + Artifact | coding 七件套 + 五域 |
| 多人 | 无 | 核心 | 弱/产品 | **后置 P2** |
| 依赖 | 自包含 monorepo | 依赖 Pi/Codex/Claude/OpenCode harness | monorepo | **复制自包含，零 `@adeptify/*`** |

---

## 5. 修订

| 版本 | 日期 | 说明 |
|------|------|------|
| v2 | 2026-08-04 | 明确 Adeptify 主基线、CodePilot clean-room 边界，并校正 Pi 当前 agent 包能力 |
| v1 | 2026-08-04 | 首次基于 reference/pi、reference/qm shallow clone 的实码摘要 |
