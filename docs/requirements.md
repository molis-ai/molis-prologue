# Prologue 完整需求文档

| 字段 | 内容 |
|------|------|
| 项目名 | Prologue |
| 文档版本 | **v1.8-draft**（执行追踪优先级原子化 + 四消费者迁移 + Nexus 248 项能力闭环） |
| 状态 | 完整需求（背景 / 范围 / 能力矩阵 / 管理与执行指定 / 端到端对照 / 验收 / 里程碑） |
| 日期 | 2026-08-04 |
| 最近修订 | 2026-08-04：把 Nexus 248 个 exact feature ID 固定为封闭 capability mine；新增通用 ContextSource `SRC-01～10` 与 P2 External Agent / Destination / Sync ports；将混合优先级的 Hook 实现类型与 Memory 导出拆成独立原子需求 |
| 参考源码 | `/Users/yijunwang/code/adeptify`（主基线）、`/Users/yijunwang/code/reference/{pi,qm}`、`/Users/yijunwang/reference/CodePilot` |
| 路径 | `/Users/yijunwang/code/prologue` |
| 本文定位 | **Prologue 唯一需求真相源**（已合并原 `01-requirements` 与 `02-e2e-capability-comparison`） |
| 技术方案 | `docs/architecture.md`（Proposed；关键决策确认后冻结） |

### 文档导读

| 章节 | 内容 |
|------|------|
| §1–3 | 背景、目标/非目标、用户与场景 |
| §4 | 与 Adeptify **源码参考/复制**关系、包结构、业界对标对象 |
| §5 | **功能需求能力矩阵**（含 Admin CRUD、执行指定） |
| §6 | **端到端对照**：Adeptify 现状 × 市面产品 × 防遗漏 |
| §7–9 | 架构原则、API 面、安全 |
| §10–12 | 交付与验收、里程碑、风险 |
| §13–16 | 决策、术语、修订、下一步 |

---

## 1. 背景与问题

### 1.1 背景

行业与参考实现已沉淀大量 **客户端优先 / Agent Runtime** 能力。Adeptify monorepo 中的 `client-core`（模型与凭证、Session、TaskBoard/ReAct、Character/Memory/Skill/Tool/Artifact、Host 安全边界等）是重要的 **功能与实现参考**，但 **不是** Prologue 的运行时依赖。

当前问题：

1. 需要一个 **独立仓库、可独立演进** 的无 UI 引擎 SDK，不被 Adeptify 产品发布节奏与 monorepo 绑定。
2. 业界 Codex / Claude Code / Grok Build / OpenCode / OpenClaw / **Pi** / **qm** 等已形成 Agent Runtime 能力预期；Prologue 对齐 **引擎层**，不复制产品壳。
3. 能力面要覆盖：安全模型调用、Agent 编排、五域管理（Character/Memory/Skill/Tool/Artifact）、人在回路、沙箱与审批等。
4. Adeptify 现有 SDK 已验证部分 Runtime/Host/恢复能力，但公开面与产品内部实现仍有重复和耦合；Prologue 要成为其下一代替换内核，而不是长期并存的第四套 Runtime。
5. Flyleaf 等真实本地优先 AI App 还需要 App 自有数据的安全持久化、跨 Session 投递、数据源查询、产品自定义 Function/Tool 和可删除的迁移兼容层；仅有 Agent loop 不能支撑快速产品迭代。

### 1.2 要解决什么

> 在 **不提供产品交互面**、**不依赖 Adeptify 已发布 SDK / monorepo 运行时** 的前提下，交付 **可安装、可版本化、可装配的 Prologue SDK**；默认按 Prologue Contract 独立实现。只有复制、修改与再发布授权明确成立时，才可将最小 Adeptify 源码 vendor-in 后改造。

### 1.3 一句话定位

**Prologue = 独立的、无 UI 的 AI Client + Agent Runtime SDK。**  
与 Adeptify 的关系：主要替换目标与行为基线；作者已授权为 Prologue 替换 SDK 复制、修改和再发布源码，但它仍不是 npm/git 依赖。

---

## 2. 目标与非目标

### 2.1 目标

| ID | 目标 | 成功信号 |
|----|------|----------|
| G1 | 对外提供完整引擎能力面（见第 5 章能力矩阵） | 能力矩阵 P0 项均有稳定 public API 与文档 |
| G2 | **零产品 UI**：不捆绑 Nexus/Cognia/Notebook 等交互 | 包内无业务壳、无产品路由、无产品文案体系依赖 |
| G3 | 支持 **独立第三方 App** 嵌入 | 至少 1 个不依赖 Adeptify 的 starter / 消费者 example |
| G4 | 安全默认：密钥、副作用、恢复语义可承诺 | 密钥不进 JS 明文；不确定副作用不自动重放 |
| G5 | 对标主流 Agent Runtime 的 **引擎能力**（非 UI） | 见第 6 章；含 Pi、qm 等 |
| G6 | **仓库与运行时完全独立于 Adeptify** | 无 `@adeptify/*` 运行时依赖；无 monorepo 子路径依赖 |
| G7 | 作者已授权将 Adeptify 最小相关源码 **vendor-in** 再改造 | 逐文件登记来源/许可；不以改名或移动代码替代登记；不双向 submodule 绑死 |
| G8 | **替换并优化 Adeptify SDK** | Adeptify 消费者按纵向闭环迁到 Prologue 单一调用链；旧 owner/双写/双调用可删除 |
| G9 | 支持 Flyleaf 一类本地优先 AI App 的完整引擎底座 | Flyleaf-shaped consumer 覆盖 AppData、Product Function、Source/Change/Command、Thread/Run、恢复与迁移 |
| G10 | 支持新 AI App 快速迭代 | starter + test kit + capability preset + App-defined Function/Tool/Data 形成短调用链，Mock 与真实 Host 可替换 |

### 2.2 非目标（明确不做）

| ID | 非目标 | 说明 |
|----|--------|------|
| N1 | Nexus / Quiet Shell / Working Tabs 等产品 UI | 交互面归消费方 |
| N2 | Cognia / 资料库 / Notebook 等业务产品 | 可提供 Artifact/Memory API，不内置产品模块 |
| N3 | 云端运营后台 web-ops、完整 IM 产品 | 若有 relay/sync，仅协议级可选，V1 不强制 |
| N4 | 移动端 Runtime | 当前 PC / 桌面 Host 优先 |
| N5 | 保证 Provider 级 exactly-once | 与业界一致：提供幂等键与对账，不承诺模型侧绝对一次 |
| N6 | 开箱即用「某一个」产品人格/工作流 | Prompt、产品流程归 App；Runtime 只提供机制 |
| N8 | **运行时依赖 Adeptify SDK 或 monorepo** | 禁止 `npm i @adeptify/client-core`、禁止从 adeptify 仓库 path 引用作为生产依赖 |
| N9 | 与 Adeptify 产品版本强制同步发布 | Prologue 独立版本与发布节奏 |
| N10 | **V1 多人协同 / 共享 channel 产品** | qm 的 channel/team/group 协作、Slack 多人会话等 **后置 P2**；V1 聚焦单用户/单 App 引擎 |

---

## 3. 用户与使用场景

### 3.1 目标用户

| 角色 | 诉求 |
|------|------|
| 第三方桌面 AI App 开发者 | 装 Prologue 包 → 配 Host → 调 Agent/模型/工具，自己画 UI |
| 多产品/内部业务线 | 共用同一引擎，避免各产品复制 TaskBoard/凭证/审批（**可不依赖 Adeptify**） |
| 平台/集成方 | 嵌入 Agent 能力到自有 IDE、CLI、IM 网关（仅引擎，自备通道 UI） |
| 本地优先工作台开发者 | 用 App 自有对象和 UI 组合 Document/Source/Change/Data/Thread 等产品面，Prologue 只提供安全能力与 durable facts |

### 3.2 核心场景（无 UI，仅 API）

| 场景 | 行为 | 归属能力 |
|------|------|----------|
| S1 安全调模型 | 注册模型与凭证 → 流式调用 → usage/cost | Runtime / Model |
| S2 类型化有限能力 | 定义 Product Function → 跑完拿到 typed 结果 → 重启可回放 | Runtime / Function |
| S3 单 Agent 干活 | 在授权根下读文件、改文件、跑命令；有副作用先审批 | Agent + Tool + Host |
| S4 多步任务图 | 拆子任务、依赖、等待子任务、汇总 | Agent / TaskBoard |
| S5 人在回路 | 确认执行、文本/选项回答、策略 allow/adjust/deny/later | PendingInput / DecisionGate |
| S6 角色化执行 | 绑定 Character（人设、能力、模型、Skill/Tool）执行 | Character + Agent |
| S7 记忆增强 | 写入/召回 Memory，注入上下文策略 | Memory |
| S8 技能与工具 | 注册 Skill/Tool/MCP，目录可发现，执行有策略 | Skill / Tool / MCP |
| S9 资产管理 | Artifact CRUD、关联、发布状态、Intake 候选（无资料库 UI） | Artifact |
| S10 崩溃恢复 | 进程退出后恢复 Session/Board/审批态，不重复危险副作用 | Session / Recovery |
| S11 Adeptify 迁移 | 录制行为 fixture → 单一纵切切换到 Prologue → 删除旧 owner；不做生产双请求/双写 | Migration / Conformance |
| S12 Flyleaf 纵切 | AppData 保存 Project/Document/Thread 投影 → Product Function 研究文档 → Source/Change/Command 走统一 Effect → 重启恢复 | AppData / Function / Tool / Host / Migration |
| S13 快速新建 AI App | 选择 capability preset → 用 TestKit 开发 → 接 Tauri Host → 保持同一 Contract 切换真实 Provider | App Kit / Testing / Host |
| S14 数据工作台 | 注册 App-owned DataSource adapter → inspect schema → 执行有界查询 → 结果进 ResultResource → Agent/产品消费 | DataSource / Tool / Resource |
| S15 跨 Session 协作 | 对精确 recipient 投递 request/handoff → durable receipt → accept/reject/respond → TaskBoard 投影同一事实 | Session Delivery / TaskBoard |

---

## 4. 独立实现策略与业界关系

### 4.1 与 Adeptify：行为替换，不依赖；源码复用已获作者授权

| 项 | 约定 |
|----|------|
| 仓库 | Prologue 为 **独立 Git 仓库**（如 `adeptify/prologue` / 本地 `/code/prologue`） |
| 运行时依赖 | **禁止** 依赖 `@adeptify/client-core` 或任何 Adeptify monorepo 包作为 npm/runtime 依赖 |
| 开发方式 | 作者已确认复制、修改与再发布授权；仅把最小相关源码 vendor-in，去除产品耦合并按 Prologue 边界改造 |
| 复制原则 | 分批 vendor-in；必须记录来源 path/commit/license/file/改造点；**不**以 git submodule / monorepo path 作为生产装配方式 |
| 后续演进 | Prologue 与 Adeptify **可分叉**；不保证 API 与 Adeptify 内部 AiApi 永久一致 |
| 品牌 | 对外仅 **Prologue** 包名与文档；不要求安装 Adeptify 才能用 |

**验收（工程）：**

- `package.json` / lockfile 中 **无** `@adeptify/*` 依赖  
- CI 与 example 在 **无 adeptify 仓库 checkout** 的环境下可构建与测试  
- 源码树内 `VENDOR.md`/NOTICE 对所有复制内容为必需；作者授权已记录，但每次复制仍须先完成文件级登记和 Prologue 归属审查

### 4.2 能力分层（对外包结构，推荐）

```text
@prologue/sdk  （包名最终可调整，需求层用此指代）
├── .                    默认：非 Agent 安全 Runtime
│                         Model / Credential / Session /
│                         Product Function / ResultResource
├── ./agent              可选：Agent 执行面
│                         TaskBoard / ReAct / TaskCommand /
│                         PendingInput / DecisionGate
├── ./character          Character 目录与绑定
├── ./memory             Memory 写入 / 召回 / 策略
├── ./skill              Skill 注册 / 调用
├── ./tool               Tool 注册 / 执行 / 审批钩子
├── ./artifact           Artifact 类型化管理
├── ./mcp                MCP 客户端能力
├── ./app-data           App-owned typed collection 与迁移
├── ./source             ContextSource ingestion/index/search/citation（P1）
├── ./delivery           Session/Agent durable delivery
├── ./data-source        App/plugin-owned query driver 合同（P1）
└── ./host/tauri         桌面 Host 适配（可扩 CLI Host 后续）
```

**原则**：默认 root **可**只装「安全调模型」；Agent 与领域模块 **opt-in 装配**，但 **全部属于 Prologue 正式对外能力**。

### 4.3 业界对标对象（引擎层，非产品壳）

| 参考系 | 链接/说明 | 引擎层借鉴点 | Prologue 对应 |
|--------|-----------|--------------|---------------|
| **Codex** | OpenAI | 工作区授权、审批、沙箱、continuation | authorized-root + Tool + 恢复 |
| **Claude Code** | Anthropic | 权限、Skill、Hooks、Subagent、Plan 门、Checkpoint | P/HK/SK/A-08b/CP |
| **Grok Build** | xAI | 多 Agent/工作流、长任务 | TaskBoard + TaskCommand |
| **OpenCode** | 开源 coding agent | Plan/Build、多 Session、多模型 | A-08/09, S-07 |
| **OpenClaw** | 本机个人助理 | 通道解耦、插件、Memory | N1 + PL + MEM |
| **Cursor** | IDE Agent | Ask/Debug、嵌套 rules、BG Agent | A-09b/c, A-15b, A-34 |
| **Vercel AI SDK Core** | TypeScript provider/tool SDK | provider registry、typed schema、stream、middleware、MCP | M/T/MCP/KIT；不让 callback 绕过 Effect/Host |
| **OpenAI Agents SDK** | TypeScript Agent Runtime | Agent/Tool/Handoff、Session/RunState、HITL、Guardrail、Tracing | A/S/O；pending state 必须 exact-versioned |
| **LangGraph JS** | durable graph runtime | thread/checkpoint、interrupt、time travel、fault tolerance | S/CP/HI/A；副作用 replay 语义必须更严格 |
| **Mastra** | TypeScript workflow/agent framework | typed workflow snapshot、suspend/resume、memory/MCP composition | KIT/Product Function/AppData；通用 graph DSL 是否 V1 见 Q12 |
| **Pi** | [earendil-works/pi](https://github.com/earendil-works/pi) · 本地 `/code/reference/pi` | 见下「实码结论」 | M-01、A-01、T 七件套、A-25、SK 发现、extensions |
| **qm** | [yc-software/qm](https://github.com/yc-software/qm) · 本地 `/code/reference/qm` | 见下；**多人协同后置** | 安全姿态、command policy、cron、harness 接口；**channel/team 协同 P2** |
| **CodePilot** | 本地 `/Users/yijunwang/reference/CodePilot` | runtime/capability truth、permission attribution、provider proxy 分层 | 仅 clean-room 行为参考；BUSL-1.1，不复制实现/fixture/API |

对标含义：**能力与安全语义对齐**，不复制各家 UI、品牌工作流或专有云。  
完整实码摘要：[`docs/reference-code-summary.md`](./reference-code-summary.md)。

**Pi 实码结论（2026-08-04）：**

| 学 | 不照搬 / 加强 |
|----|----------------|
| `pi-ai` 统一多 Provider + model catalog | TUI / coding CLI 壳、远程 CBOR server（P2） |
| `agentLoop` / `agentLoopContinue` + EventStream | 「默认无内置 FS/网络权限」——**Prologue 必须自带沙箱×审批** |
| 工具：read/write/edit/bash/grep/find/ls + file-mutation-queue | — |
| skills 目录发现 + ignore 文件 | — |
| compaction + **branch summarization** | — |
| extensions 动态 tools | 对齐 Hooks/Plugin |

**qm 实码结论（2026-08-04）与优先级：**

| 学（引擎） | 优先级 | 不照搬 / 后置 |
|------------|--------|----------------|
| Strict / Auto / Dangerous 安全姿态 + 全姿态 command 硬规则 | **P0/P1** | Auto 可规则化，不强制 ML classifier |
| headless core + harness 路由（pi/opencode/codex/claude） | **P1** 接口；V1 自有 loop | 绑定外部 harness 二进制为可选 |
| 本地/容器/microVM sandbox | **P0** 本地/容器 | 云 microVM **P2** |
| Skill pack git 导入、cron/后台 worker | **P1** | — |
| **personal/channel/team/org/group 多人 scope、跨人 grant、channel 协同** | **P2 后置** | Slack/Web/admin **OUT** |
| Postgres 全套多租户 | **P2** | V1 本地存储即可 |

**CodePilot 实码结论（2026-08-04）：**

| 学 | 不照搬 / 加强 |
|----|----------------|
| requested/effective Runtime/Provider/Model 的 truth receipt | 显式选择不可用时 fail closed，不静默 fallback |
| canonical event 的 unknown fallback、per-adapter opaque session ref | 不复制 Electron/Next/UI/SQLite 产品层 |
| mutation class、子 Agent permission attribution、Provider proxy 分段 | approval 必须 durable；CodePilot 当前进程 secret 重启即失效不适用 |
| Capability Contract/Matrix 区分 executable/perception/unavailable/undetermined | BUSL-1.1 只作 clean-room 规格参考 |

---

## 5. 功能需求（能力矩阵）

图例：

- **P0**：V1 必须  
- **P1**：V1.x 应有  
- **P2**：后续  
- **来源**：A = Adeptify 主行为基线（作者已授权最小 vendor-in，仍须逐文件登记）；F/E/COL/PM = Flyleaf/Elsewhere/Collision/Pocket Museum 真实消费者；N = 需新建/对标补齐；H = 参考实现半有或需改造；P = 参考 Pi；Q = 参考 qm；C = CodePilot clean-room 行为参考

### 5.1 Runtime 与 Host（底座）

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| R-01 | Runtime 创建与 App 身份隔离 | P0 | A | `appId` / 数据兼容版本 / owner 隔离 |
| R-02 | Host 协议握手（能力声明） | P0 | A | Tauri Host v2 级；缺能力 fail-closed |
| R-03 | 原子存储 get/list/commit（CAS） | P0 | A | App 不暴露任意 SQL/裸路径 |
| R-04 | SecureContent / 敏感体加密 | P0 | A | Host 不可用不得降级明文 |
| R-05 | 诊断与稳定错误模型 | P0 | A | 脱敏日志、错误分类 |
| R-06 | 标准 bootstrap（一页装配） | P0 | H/N | 降低「后厨配菜」成本；文档 + starter |
| R-07 | Testing / Mock Host | P0 | A | 无真 Key 可测状态机 |
| R-08 | CLI / Headless Host | P1 | N | 服务无 UI 集成与 CI Agent |
| R-09 | 多窗口/多进程锁 | P1 | A | Worker / mutation lock |

### 5.2 Model / Credential / 调用

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| M-01 | 版本化 Provider Adapter | P0 | A | OpenAI / Anthropic / DeepSeek 兼容等 |
| M-02 | Model 注册、能力、purpose 解析 | P0 | A | 歧义 fail-closed；解析 receipt 不可变 |
| M-03 | Credential 只写不读 + Keychain | P0 | A | JS 仅 opaque ref；原生注入 auth |
| M-04 | 凭证状态机 | P0 | A | ready/missing/reauth/unavailable/reconcile |
| M-05 | Model Call 流式/取消/超时 | P0 | A | connect/idle/total；显式重试上限 |
| M-06 | usage / cost | P0 | A | reported/estimated/unknown |
| M-07 | 图文 multipart 输入 | P0 | A/PM | 经 ResultResource ref，不落 base64 持久态；本地大文件必须支持 Host opaque source→ResultResource 原生流式 intake，禁止 WebView `arrayBuffer()` 作为唯一生产路径 |
| M-08 | 原生 structured / validated_json | P0 | A | 不静默降级 |
| M-09 | 本地/任意 OpenAI 兼容 endpoint | P1 | A/H | 网络策略与 loopback 规则 |
| M-10 | 多 Provider 故障转移策略 | P1 | N | App 可配置；默认不静默切换 |

### 5.3 Session / Operation / ResultResource

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| S-01 | Session CRUD / 列表 / 归档 | P0 | A | owner 绑定 |
| S-02 | 默认加密 Session；ephemeral 显式 | P0 | A | |
| S-03 | Session purge（key-first） | P0 | A | 密码学擦除当前持久态 |
| S-04 | Operation / Attempt 状态机 | P0 | A | prepared / running / terminal / reconcile |
| S-05 | 终态 typed replay（不调 Provider） | P0 | A | Product Function 级 |
| S-06 | ResultResource | P0 | A | 分块、血缘、过期、purge、orphan |
| S-07 | 多 Session 并行 | P0 | A/N | 对齐 OpenCode multi-session（引擎级） |
| S-08 | 事件流订阅（安全元数据） | P0 | A | 无密钥/无随意正文泄漏策略 |

### 5.4 Product Function / Contract（非 Agent 有限能力）

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| F-01 | App Contract 注册（Schema + 可执行 validator） | P0 | A | 启动时重挂代码 |
| F-02 | Product Function 定义与执行 | P0 | A | Prompt 构建器归 App |
| F-03 | input-aware resultValidator | P0 | A | |
| F-04 | 与 Agent 共用 Session/Resource | P1 | H | 同一存储与安全边界 |

### 5.5 Agent Runtime（执行面，正式对外）

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| A-01 | Agent 循环（ReAct 类） | P0 | A | 可配置最大迭代；可取消 |
| A-02 | TaskCommand：start / continue | P0 | A | |
| A-03 | stop / pause / resume / retry | P0 | A/H | 语义与副作用对账明确 |
| A-04 | TaskBoard：DAG / 父子 / 依赖 | P0 | A | **正式公开**，非仅内部 |
| A-05 | TaskBoard snapshot / 恢复 | P0 | A | |
| A-06 | Worker claim / lease / cancel | P1 | A | 长任务与多进程 |
| A-07 | 子任务规划（Plan） | P0 | A | 对齐 Codex/Grok 拆任务 |
| A-08 | Plan-only 模式（只规划不改世界） | P0 | N | 对齐 OpenCode/Claude/Cursor Plan mode |
| A-08b | **Exit Plan 批准门** | P0 | N | 对标 Claude `ExitPlanMode`：用户/App 明确批准后才进入可写 Build |
| A-09 | Build/执行模式 | P0 | A | 默认可写策略受 Permission 约束 |
| A-09b | Ask 模式（只读问答，默认零写） | P1 | N | 对标 Cursor Ask |
| A-09c | Debug 模式（诊断优先，写受限） | P1 | N | 对标 Cursor Debug；可映射只读 Tool 集 |
| A-10 | PendingInput：text / single_choice / confirmation | P0 | A | **二次确认**一等公民；UI 归 App |
| A-11 | DecisionGate：allow/adjust/deny/later | P0 | A | 与 PendingInput 权限隔离 |
| A-12 | 副作用 one-shot approval | P0 | A | 绑 owner/session/op/capability/input 指纹 |
| A-13 | 不确定副作用 → reconciliation_required | P0 | A | **禁止**自动重放 |
| A-14 | 上下文打包 Context Pack | P0 | A/H | 预算、压缩策略可配置 |
| A-15 | 项目指令文件加载 | P0 | N | 对齐 AGENTS.md / CLAUDE.md 类（路径可配置） |
| A-15b | **嵌套目录指令 + glob 作用域 rules** | P0 | N | 对标 Cursor `.cursor/rules` + 嵌套 AGENTS.md：子目录覆盖父级；规则可 always/auto/glob/manual |
| A-16 | 权限模式（Permission Modes） | P0 | N | 对齐 Claude Code：default / 需确认 / 自动允许集合等 |
| A-17 | 权限规则（路径/命令/工具白黑名单） | P0 | N/H | glob / argv 策略；Host 强制 |
| A-18 | 子 Agent / 权限岛 | P0 | H/N | 对齐 Claude Code policy island；独立上下文窗口；只回传摘要给父；可映射 Character |
| A-19 | Intervention（在既有轨迹上插入动作） | P1 | A | |
| A-20 | Branch / Fork / Side session | P1 | A | 引擎级分支，无 UI |
| A-21 | Synthesis 汇总 | P1 | A | 多子任务结果汇总 |
| A-22 | 流式 reasoning / tool / text 事件归一 | P0 | A | 统一事件模型给 UI 消费 |
| A-23 | 预算与熔断（token/费用/迭代） | P0 | A/H | 对标长任务熔断；默认有上限 |
| A-24 | 并行 Tool 调用 | P0 | N | 同轮多 tool_use；调度与观测顺序可配置 |
| A-25 | 上下文压缩 / Compaction | P0 | N/P | 对标 Claude Code + Pi `compaction/`；Pre/PostCompact 钩子可观测 |
| A-25b | **分支/切点摘要**（branch summarization） | P1 | P | 对齐 Pi：导航/分支切换时摘要，避免丢上下文 |
| A-26 | 忽略规则（ignore） | P0 | N | 对齐 .gitignore / .claudeignore 类：路径不进搜索/读默认集合 |
| A-27 | 工作目录与 root 切换事件 | P1 | N | cwd 变更可审计；不默认扩大授权 |
| A-28 | 中途换模型 | P1 | N | 同 Session 切换 Model resolution；保留轨迹 |
| A-29 | Agent 内 Todo / 检查清单 | P1 | N | 对标 coding agent 任务列表；引擎状态可订阅，UI 自绘 |
| A-30 | Session 导出 / 导入（脱敏） | P1 | N | 对齐 OpenCode share 的引擎侧：可移植 transcript，无密钥 |
| A-31 | 完成后通知回调 | P1 | N | 对标 OpenClaw/长任务：App 接 webhook/本地回调，SDK 不绑 IM |
| A-32 | 多 Agent 并行（同工程） | P1 | H/N | 对齐 OpenCode multi-session / Claude teams；隔离上下文与授权 |
| A-33 | 远程/云沙箱委派接口 | P2 | N | 对标 Codex cloud task：仅定义 port，V1 不实现云 |
| A-35 | External / Local Agent connector port | P2 | A/N | Nexus Local Agent 能力下沉：握手、capability、逐能力 grant、invoke/cancel/collect/audit；不携带裸 credential/path/transcript |

### 5.5.1 权限与沙箱（对标 Codex × Claude Code，独立成组）

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| P-01 | **Sandbox mode** 与 **Approval policy** 正交 | P0 | N | 对标 Codex：沙箱管「碰得到什么」，审批管「要不要问人」 |
| P-02 | Sandbox 档位 | P0 | N | 至少：`read-only` / `workspace-write` / `danger-full-access`（命名可调整） |
| P-03 | 默认关网络（workspace 内可写时） | P0 | N | 对标 Codex 默认 no network；需网络走审批或升档 |
| P-04 | Approval 档位 | P0 | A/N | 至少：`untrusted`（几乎都问）/ `on-request`（越界才问）/ `never`（仅显式危险场景且需 App 声明） |
| P-04b | **安全姿态** Strict / Auto / Dangerous（可映射到 P-01..04） | P0 | Q | 对齐 qm `security-posture`；单用户可用，**不依赖多人** |
| P-04c | **Command 硬拒绝策略**（全姿态生效） | P0 | Q | 对齐 qm command-policy：危险命令硬 deny，Dangerous 也不能关 |
| P-05 | 读/写/命令可分策略 | P1 | N | 对标社区诉求：读自动、写确认、网络必确认等 |
| P-06 | Deny-first 规则求值 | P0 | N | 对标 Claude Code：默认拒绝，规则显式放行 |
| P-07 | 规则来源分层 | P0 | N | user / project / org(managed) / runtime 注入；冲突优先级写死 |
| P-08 | OS/进程级隔离（尽可能） | P1 | N | 对标 Codex OS-enforced；能力随 Host，不能假称已沙箱 |

### 5.5.2 Hooks 扩展点（对标 Claude Code / Codex plugins）

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| HK-01 | Hook 总线（确定性触发） | P0 | N | **不依赖模型是否记得**；与 Skill 区分 |
| HK-02 | Tool 生命周期钩子 | P0 | N | PreToolUse / PostToolUse / PostToolUseFailure：可 block、改写输入、附加注解 |
| HK-03 | Session 生命周期钩子 | P0 | N | SessionStart / SessionEnd / Stop / StopFailure |
| HK-04 | 用户输入钩子 | P1 | N | UserPromptSubmit：可注入上下文或拒绝 |
| HK-05 | 压缩钩子 | P1 | N | PreCompact / PostCompact |
| HK-06 | 子 Agent 钩子 | P1 | N | SubagentStart / SubagentStop / TaskCreated / TaskCompleted |
| HK-07 | P0 Hook 实现类型 | P0 | N | 至少：`callback`（SDK 内）、`command`（有界外部命令） |
| HK-07b | 扩展 Hook 实现类型 | P1 | N | `http` / `prompt`；必须经过统一模型/网络 Effect、Policy、Approval 与审计链，能力不可用时显式失败 |
| HK-08 | Hook 不可静默吞掉安全拒绝 | P0 | N | 安全类 deny 必须可审计 |

### 5.5.3 检查点与回滚（对标 Claude Code file checkpoint / rewind）

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| CP-01 | 文件系统检查点 | P0 | N | Agent 改文件前/批次后打 checkpoint；按 Session 隔离 |
| CP-02 | Rewind / 恢复到检查点 | P0 | N | API 级回滚工作区变更；**不**自动回滚外部副作用（已发网络等） |
| CP-03 | 检查点与 Tool receipt 关联 | P0 | N | 可回答「这次 edit 对应哪个 checkpoint」 |
| CP-04 | Artifact mutation revert 对齐 | P1 | A | 与 AR-04 语义一致、存储可分 |

### 5.5.4 插件包（对标 Claude Code plugins / Codex plugins / OpenClaw）

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| PL-01 | Plugin manifest | P0 | N | 可打包：Skills + MCP 引用 + Hooks + 默认权限声明 |
| PL-02 | 本地安装 / 启用 / 禁用 | P0 | N | 无商店 UI；API + 目录约定 |
| PL-03 | 远程市场 / 分享 | P2 | N | 对标 Codex marketplace；V1 不做 |
| PL-04 | 插件权限提示 | P0 | N | 安装时声明将获得的工具/网络/路径范围 |
| PL-05 | **Extensions 动态 Tool 注册**（进程内） | P1 | P | 对齐 Pi extensions/dynamic-tools；与 PL-01 可并存 |

### 5.6 统一资源管理 Admin（CRUD，P0 钉死）

> **Character / Skill / Tool / MCP Server / Memory / Artifact / Model** 均提供可脚本化管理面，**无 UI**（§6 端到端对照 GAP-01）。  
> 最低动词集：`create | update | delete | get | list`（注册表型资源可用 `register | unregister` 等价 delete）。  
> 一律：精确版本或 CAS `expectedVersion`、稳定错误码、owner 隔离、mock 对等。

| ID | 资源 | 管理 API（最低） | 绑定/关系管理 | 优先级 |
|----|------|------------------|---------------|--------|
| ADM-01 | Character | 完整 CRUD + snapshot list/get | 模型、Skill、Tool、MCP、Memory 策略绑定的增删改查 | P0 |
| ADM-02 | Skill | register/update/unregister/get/list（精确 version） | 与 Character 绑定；userInvocable/autoInvocable 标志 | P0 |
| ADM-03 | Tool | register/update/unregister/get/list | 副作用声明、超时、幂等 identity | P0 |
| ADM-04 | MCP Server | create/update/delete/get/list 连接配置 | 启用/禁用、工具快照刷新、健康状态 | P0 |
| ADM-05 | Memory | create/update/delete/get/list + query | 作用域；导出/保留策略 | P0（导出 P1 可后置） |
| ADM-06 | Artifact | 分类型 CRUD + list/filter | 关联、发布状态、mutation preview/confirm/revert | P0 |
| ADM-07 | Model + Credential | 已有 M-*；纳入 Admin 文档同一节 | Character 模型绑定 | P0 |
| ADM-08 | Permission rules | add/update/remove/list | 来源分层 user/project/org/runtime | P0 |
| ADM-09 | Hooks | register/update/remove/list | 按 event 订阅 | P0 |
| ADM-10 | Plugins | install/enable/disable/list/uninstall | 有效权限并集可查询 | P0 |

### 5.6.1 执行时指定（AgentStart / Continue 输入合同，P0）

每次 `agent.start` / `continue`（及等价 TaskCommand）必须能携带下列**可选覆盖**；未传则回落 Character 绑定 → Runtime 默认。全部为 **精确 ref + 版本**，禁止「同名最新」静默解析。

| 字段 | 含义 | 必填 |
|------|------|------|
| `sessionId` / `ownerSubjectId` | 会话与所有者 | 是 |
| `characterRef?` | 主执行 Character；省略则 default executor（C-08） | 否 |
| `collaboratorCharacterRefs?` | 多角色协作候选（Board 规划用） | 否 |
| `modelResolution?` | 覆盖模型 purpose/显式 model | 否 |
| `skillRefs?` / `skillIntents?` | 本 run 允许或强制带上的 Skill（可带已 prepare 的 argsHash） | 否 |
| `toolAllowlist?` / `toolDenylist?` | 收紧/排除工具；与 sandbox 求交 | 否 |
| `mcpServerIds?` | 本 run 启用的 MCP 连接子集 | 否 |
| `memory` | `{ inject: bool, scopes?, writePolicy? }` | 否 |
| `artifactRefs?` / `contextSourceRefs?` | 只读挂载进 ContextPack | 否 |
| `mode` | `plan` \| `build` \| `ask` \| `debug`（后两者 P1） | 否（默认 build）；`plan` 受 A-08b 批准门约束 |
| `permissionProfile?` | sandbox + approval 档或命名配置 | 否 |
| `budget?` | 迭代/token/费用上限 | 否 |
| `idempotencyKey` | 创建类命令幂等 | 是（start） |

**规则：**

1. StartInput 覆盖 ⊆ 权限与 sandbox 允许集；越权 fail-closed。  
2. Character 绑定是默认包；StartInput 只收紧或显式替换，不隐式扩大 Host 授权根。  
3. `prepareSkillIntent` / `prepareTool…` 类草稿必须在 accept 前 **复验 hash**（对齐 Adeptify SkillIntent）。

### 5.7 Character（必须纳入）

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| C-01 | Character CRUD / 版本 | P0 | A | 见 ADM-01 |
| C-02 | 人设字段（name/role/description/prompt 绑定） | P0 | A | Prompt 模板内容可外置 |
| C-03 | 模型绑定 | P0 | A | 可覆盖 runtime 默认 |
| C-04 | Skill / Tool / MCP 能力绑定 | P0 | A | 绑定关系 CRUD |
| C-05 | Memory 策略绑定 | P0 | A | 读哪些、写哪些 |
| C-06 | 内置 Character catalog（可选启用） | P1 | A | 不强制产品角色 |
| C-07 | 多 Character 协作任务 | P0 | A | TaskBoard assignment |
| C-08 | **可关闭 Character** | P0 | N | 单执行者模式：无 Character 也能跑 Agent（匿名/default executor） |

### 5.8 Memory（必须纳入）

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| MEM-01 | Memory 写入 API | P0 | A/H | 结构化条目 + 可选向量/全文（视 Host） |
| MEM-02 | 召回（query / 过滤 / 限额） | P0 | A/H | |
| MEM-02b | get / list / update 单条 | P0 | N | 完整管理；对照 GAP-01 |
| MEM-03 | 注入 Agent 上下文的策略钩子 | P0 | H | App 可自定义；默认安全模板 |
| MEM-04 | 提取（从对话/结果抽取记忆） | P1 | A/H | 可开关，默认不静默写 |
| MEM-05 | 作用域：user / app / character / session | P0 | H/N | 隔离与权限 |
| MEM-06 | 删除 / 保留策略 | P0 | N | 支持按 owner/scope 删除与明确的保留策略；不得把删除伪装为仅隐藏 |
| MEM-06b | 版本化导出 | P1 | N | 导出 manifest、schema version、redaction 与 owner remap 规则明确；不得泄露无权读取的数据 |
| MEM-07 | 与 Artifact 引用关联 | P1 | H | 记忆可指向资产 ref |

### 5.9 Skill（必须纳入）

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| SK-01 | Skill 定义（manifest：输入输出、权限、版本） | P0 | A/H | |
| SK-02 | 注册 / **更新** / **注销** / 列表 / 精确版本获取 | P0 | A | 见 ADM-02 |
| SK-03 | 调用与超时/幂等策略 | P0 | A | |
| SK-04 | 文件系统 Skills 发现 | P0 | N/P | 对齐 Claude Code + Pi（含 `.gitignore`/`.ignore` 类过滤） |
| SK-13 | Skill pack **从 git 导入** | P1 | Q | 对齐 qm pack-fetcher；非多人 grant |
| SK-05 | Skill 与 Character 绑定 | P0 | A | |
| SK-06 | Skill 权限岛（allowed tools） | P0 | N | 对标 Claude Code；Skill 激活时收紧工具集 |
| SK-07 | 有限 Skill（非开放 Agent 包）与完整 Skill 包区分 | P0 | A | 文档写清边界 |
| SK-08 | Skill 自动/手动触发策略 | P1 | N | 对标 auto-invocation vs slash/command |
| SK-09 | Skill 与 Hooks 打包进 Plugin | P0 | N | 见 PL-01 |
| SK-10 | SkillIntent prepare + accept 前 hash 复验 | P0 | A | 执行时指定；禁止 silent latest |
| SK-11 | Skill 执行模式 **INLINE / FORK** | P0 | A | Adeptify 已有：INLINE 注入当前会话；FORK 派生子任务隔离上下文 |
| SK-12 | `$ARGUMENTS`（或等价）参数注入 | P0 | A | Skill 正文占位替换；与 schema 校验一致 |

### 5.10 Tool（必须纳入）

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| T-01 | Tool 注册 / **更新** / **注销**（schema、副作用声明、超时） | P0 | A | 见 ADM-03 |
| T-02 | Tool 执行与 observation 回灌 Agent | P0 | A | |
| T-03 | needs_confirmation / confirm 链 | P0 | A | |
| T-04 | prepare → inspect → confirm（文件类） | P0 | A | |
| T-04b | **applyPatch / 统一 diff 应用** API | P0 | N | 可预览再 apply；对照 Cursor/CC |
| T-05 | 内置：读文件 / 写文件 / 编辑 / 搜索 / 命令 | P0 | A/H/P | 对齐 Pi：read/write/edit/bash/grep/find/ls；均经 authorized-root |
| T-05b | **文件变更串行队列**（file mutation queue） | P0 | P | 对齐 Pi `file-mutation-queue`；防并发写乱序 |
| T-06 | 内置：网页只读抓取（安全 inert） | P0 | A | 对标 Claude/OpenClaw 研究能力；非通用 HTTP 后门 |
| T-07 | 自定义 App Tool | P0 | A | |
| T-08 | operationId / idempotencyKey | P0 | A | 副作用工具应声明幂等边界 |
| T-09 | Tool 目录（catalog）只读查询 | P0 | A | 无 execute 伪装 |
| T-10 | 结果进 ResultResource（大正文不进 Board 明文） | P0 | A | |
| T-11 | 内置：glob / grep 类搜索 | P0 | A/H | 受 ignore 与 sandbox 约束 |
| T-12 | 内置：web_search（可选 Provider） | P1 | N | 需网络档位；默认关 |
| T-13 | Tool 结果可转 MCP/父 Agent 摘要 | P1 | N | 大结果不撑爆父上下文 |
| T-14 | 并行 Tool 调度器 | P0 | N | 与 A-24 配套 |
| T-16 | **ScriptTool** 有界脚本执行 | P0 | A | Adeptify builtin；沙箱/超时/输出有界；非任意 eval |
| T-17 | **ToolSearch** 工具发现 | P1 | A | 模型可检索可用 Tool；与 catalog 一致 |
| T-18 | AskUser / 结构化提问 Tool | P0 | A | 与 PendingInput 统一，不双栈 |
| T-19 | Artifact 领域 Tool（Goal/Task/Knowledge…） | P0 | A | Agent 经 Tool 管资产；与 AR Admin API 同权校验 |
| T-20 | 权限链 AlwaysAllow → DangerousCommand → PathSecurity | P0 | A | Adeptify tool/permission；可扩展 |

### 5.11 MCP（纳入 Tool 生态）

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| MCP-01 | MCP client（stdio / HTTP / trusted process-local attachment） | P0 | A/H/COL | process-local attachment 仅限 App composition 注入、exact descriptor/fingerprint、不可持久化 executable object，重启必须重挂 |
| MCP-01b | Server 连接配置 CRUD | P0 | A/H | 见 ADM-04 |
| MCP-02 | 工具发现与 schema 快照钉死 | P0 | A | 防漂移 |
| MCP-03 | 调用与错误脱敏 | P0 | A | |
| MCP-04 | auth 不落 SDK 明文记录 | P0 | A | |
| MCP-05 | 与 Permission 统一审批 | P0 | H/N | |
| MCP-06 | MCP **Resources / Prompts**（不仅 Tools） | P1 | H/N | 对标 MCP 全协议与 Cursor；Adeptify 有 resource reference 线索 |
| MCP-07 | MCP 工具 allowlist 自动执行 + 其余 ask | P1 | N | 对标 Cursor Auto-review / safety classifier 思路（规则化，非必须 ML） |

### 5.12 Artifact 管理（必须纳入）

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| AR-01 | 多类型 Artifact 注册表 | P0 | A | Goal/Task/Knowledge/Material/Note… 以 **引擎类型** 提供 |
| AR-02 | 分类型 CRUD | P0 | A | |
| AR-03 | 关联 / 引用 / 发布状态 | P0 | A | |
| AR-04 | Mutation preview / confirm / revert | P0 | A | 无 UI，API 级 |
| AR-05 | Library / 查询 / 过滤 | P0 | A/H | 无「资料库页面」 |
| AR-06 | Intake：候选 → 晋升 Artifact | P0 | A/H | SourceTrace / Harvest 类机制引擎化 |
| AR-07 | 与 Agent 结果 Harvest | P0 | A | ResultResource → 候选 → Artifact |
| AR-08 | 外部 Source 连接器接口 | P1 | A | RSS/Web/IM 等为 **connector 插件**，非产品页 |
| AR-09 | 不强制云同步 | P0 | — | V1 本地优先；sync 为 P2 |

### 5.12.1 Context Source / 本地资料机制（Nexus 能力下沉）

这里的 `ContextSource` 是通用 ingestion/index/citation 机制，不是 Flyleaf Source、资料库页面或 Nexus Source DTO。产品实体、标签、收藏、页面和业务生命周期仍归 App；SDK 只拥有 exact source revision、受控内容、索引与引用回执。

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| SRC-01 | Source provider/adapter 注册与 exact revision | P1 | A/N | local file/folder、public web、App/plugin connector 都通过 capability truth；不暴露 repository |
| SRC-02 | 本地文件/文件夹 intake | P1 | A/N | 只接受 Host 签发的 opaque file/root ref；有界 include/exclude、逐项 containment、symlink/sensitive/oversize 拒绝 |
| SRC-03 | public web one-shot intake | P1 | A/C | 复用安全 URL policy、redirect/DNS/content-type/bytes 限制；默认不订阅、不后台刷新 |
| SRC-04 | versioned chunk/index manifest | P1 | A/N | 新 revision 全部构建成功后原子切换；失败继续读旧 ready revision；坏 chunk 隔离 |
| SRC-05 | parsing/summary/index operation | P1 | A/N | 有界进度、取消、partial、restart/resume；长正文进入 ResultResource，不进事件 payload |
| SRC-06 | search/filter/cursor | P1 | A/F | exact source revision + chunk + score/provenance；cursor 与 actor/query/filter/scope 绑定，漂移显式重开 |
| SRC-07 | citation / ContextPack binding | P1 | A/F | 引用固定 source+revision+selected chunks；stale/missing/revoked 在 Provider dispatch 前 fail closed |
| SRC-08 | archive/remove binding/delete content 分权 | P1 | A/F | 从当前 Context 移除不等于删除 Source；delete 需影响预览、CAS、receipt 和 key-first cleanup |
| SRC-09 | connector checkpoint/auth/health | P1 | A | opaque authorization、incremental checkpoint、schema/MIME drift、unknown fetch reconciliation；具体 connector 归 App/plugin |
| SRC-10 | Runtime/Mock 与 hostile fixture | P1 | A/F/C/PM | directory interruption、replacement failure、permission loss、cursor drift、partial index、restart；Mock 不伪造 OS grant |

### 5.13 本机授权根与执行（Host 扩展）

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| H-01 | authorized-root 选择与 opaque ref | P0 | A(1.1) | 路径不进 WebView |
| H-02 | 有界搜索 / 按指纹读文本 | P0 | A(1.1) | |
| H-03 | atomic 文本修改 | P0 | A(1.1) | 需审批策略 |
| H-04 | 无 shell 命令执行（basename+argv） | P0 | A(1.1) | 对齐 Codex 安全命令 |
| H-05 | 命令取消 / 超时 / 输出有界 | P0 | A(1.1) | |
| H-06 | 重启后 grant 失效与 reauth | P0 | A | 进程级授权语义写清 |
| H-07 | Sandbox 档位落地（与 P-02 对齐） | P0 | N | Host 强制；SDK 不能仅「软开关」 |
| H-08 | 网络默认拒绝 + 显式放行 | P0 | N | 对标 Codex |
| H-09 | Git 只读探测（可选） | P1 | N | branch/status 供上下文；**写 git/发 PR 为 P2 且需审批** |
| H-10 | Worktree / 隔离工作副本 port | P2 | N | 对标 Claude worktree 事件；V1 可只留接口 |

### 5.14 可观测、安全、合规

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| O-01 | 统一 trace / 审计事件（可红acted） | P0 | A/H | |
| O-02 | 安全错误码稳定表 | P0 | A | |
| O-03 | 发布门禁（无密钥/无测试垃圾进包） | P0 | A | 参考 client-core RC |
| O-04 | 依赖漏洞阻断 | P0 | A | |
| O-05 | 隐私模式（隐藏 reasoning 等） | P1 | A | API 开关，UI 归 App |
| O-06 | Eval / fixture 回放（同输入回归） | P1 | N | 对照工程成熟度；非产品评测后台 |
| O-07 | 写文件前 Secrets 扫描（防泄露 key） | P1 | N | 可拦截或 warning 策略 |
| O-08 | Card 结果协议（引擎事件/schema，无渲染） | P1 | A | Adeptify Card；UI OUT |
| A-34 | Background agent / 任务队列 / **cron**（可脱离前台） | P1 | N/Q | 对齐 Cursor BG + qm cron/worker；**本地队列优先**；云 VM 仍 P2 |
| A-37 | **Completion evidence**（完成证据清单） | P1 | A | Adeptify completion-evidence：变更/测试回执可审计，防「口头完成」 |
| A-38 | **Harness 适配接口**（可插拔执行后端） | P1 | Q | 对齐 qm harness-router；V1 默认自有 loop，接口预留 Pi/Codex 等 |
| A-01b | `agentLoopContinue` 式无新 user 续跑 | P0 | P | 对齐 Pi：retry / 已有 toolResult 续转 |
| M-10b | Provider failover 链可配置 | P1 | N | 显式链，不静默乱跳 |
| T-15 | 多模态产出 Tool（图/文件生成，可选） | P1 | N | 输入多模态已有；产出可选 |
| H-11 | LSP/符号索引上下文 port（可选） | P1 | N | 不绑 IDE 产品 |
| H-12 | 浏览器/computer-use port | P2 | N | V1 不做实现 |
| DST-01 | typed Destination / OutboundEffect port | P2 | A | webhook/email/message/app callback 只通过版本化 adapter、opaque address、redaction、Effect/receipt/reconcile；不接受任意 URL/token/body |
| SYNC-01 | remote Sync port | P2 | A | 本地 Session/Event 仍由 ITEM-04 唯一拥有；只同步 content-addressed projection/ref，pull 经 domain import use-case，cursor/conflict/device/audit 显式 |
| S-09 | Session **tags / favorite / metadata** | P1 | A | Adeptify Session 元数据；列表过滤 |
| S-10 | Session **privacy** 模式 | P1 | A | 隐藏 reasoning/调试细节；API 开关 |
| U-01 | **Usage 明细/趋势查询 API** | P1 | A | Adeptify ai-usage；非商业计费后台 |
| WS-01 | **单用户 Workspace / personal scope**（可选） | P1 | A/Q | 本地工作区身份与 Memory 作用域；**无** 多人产品 UI |
| WS-02 | **多人协同 scope**（channel / team / group） | **P2 后置** | Q | qm 核心多人模型；依赖身份与通道；**V1 不做** |
| WS-03 | **跨人/跨 scope skill·资源 grant** | **P2 后置** | Q | qm ACL/grant；组织协作能力 |
| WS-04 | **共享会话 overheard / 多参与方上下文** | **P2 后置** | Q | qm harness turn 的协作语境 |
| FEED-01 | Feed/定时拉取 port | P2 | A | 有 FeedApi；V1 Agent 核心可不绑 |
| CARD-01 | Card 事件与 **card.action** 声明 | P1 | A | 见 O-08；Host 回调由 App 实现 |

### 5.15 AppData 与 AI App Kit（真实消费者底座）

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| APP-01 | App 自定义 typed collection 注册 | P0 | A/F | App 提供 collection id、schema/version、敏感度与迁移器；SDK 不认识产品对象 |
| APP-02 | AppData create/update/delete/get/list + CAS + atomic batch | P0 | A/F | 替代消费方自建 result-resource snapshot；稳定分页、operation id replay |
| APP-03 | `metadata` / `secure_content` 数据分类 | P0 | A/F/E | 敏感正文进入 SecureContent；普通 header 不得夹带正文或 credential |
| APP-04 | SecureContent write receipt 与业务 header/reference 原子提交 | P0 | A/E | 支持 Elsewhere save/delete 与 Flyleaf Project/Document 数据，不形成悬挂可读正文 |
| APP-05 | collection schema migration、损坏隔离与恢复 | P0 | A/F | 幂等、可重启；未知新版本 fail closed；坏记录不拖垮全部 AppData |
| APP-06 | AppData export/import/purge contract | P0 | F/E | 导出显式、版本化、可校验；purge key-first；不迁移 credential/root grant |
| APP-07 | AppData Runtime/Mock parity | P0 | F/E/COL/PM | 同一 repository contract tests；Mock 不伪造加密/跨重启能力 |
| APP-08 | AppData 不暴露 raw SQL、数据库路径或 Host repository | P0 | A/F | App 只持有 typed facade/snapshot/receipt |
| KIT-01 | capability preset + truth receipt | P0 | F/E/COL/PM | `model_only`、`finite_ai_workflow`、`local_agent` 等只展开装配；能力缺失显式报告 |
| KIT-02 | App-defined Contract / Product Function / Tool / finite Skill recipe | P0 | E/COL/PM | Prompt、Schema、validator、产品状态归 App；SDK 提供窄执行机制 |
| KIT-03 | deterministic TestKit 与真实 Host 同合同切换 | P0 | E/COL/PM | virtual clock/id/provider/failure；不得用测试 Host 冒充桌面安全 |
| KIT-04 | starter matrix | P0 | F/E/COL/PM | minimal model、finite workflow、multimodal、local-first data、agent、Flyleaf-shaped adapter |
| KIT-05 | clean tarball consumer matrix | P0 | F/E/COL/PM | 无 Prologue 源码 checkout、无 Adeptify checkout、只使用公开 exports |
| KIT-06 | App adapter boundary template | P0 | F/E/COL/PM | UI/domain 不直接消费 raw events/transport/repository；提供错误/状态投影示例 |

### 5.16 Session Delivery / Invocation（单 App 协作）

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| DLV-01 | exact source/recipient Session 或 Agent ref | P0 | F/A | 同 app/owner；不存在、关闭或越权时 dispatch 前拒绝 |
| DLV-02 | `notify/request/response/handoff/status/cancel_request` typed envelope | P0 | F/A | body 有界或使用 ResultResourceRef；含 correlation/replyTo |
| DLV-03 | queued→delivered→accepted/rejected/expired/responded 状态 | P0 | F/A | delivered 不等于 accepted/completed；状态有 durable receipt |
| DLV-04 | TTL、hop、fan-out 与循环限制 | P0 | F/Q | 防无限委派、消息风暴和跨 Session 自循环 |
| DLV-05 | idempotent enqueue/respond 与 CAS | P0 | F/Q | 相同 key+fingerprint replay；不同输入冲突 |
| DLV-06 | restart/recovery 与 unknown delivery | P0 | F/Q | 重启恢复 receipt；dispatch 结果不确定不自动重发 |
| DLV-07 | TaskBoard / Run binding projection | P0 | F/A | Board 只投影同一 delivery fact，不复制消息状态 owner |
| DLV-08 | permission/context narrowing | P0 | F/A | 不隐式携带 credential、裸路径、未授权 Source 或完整子对话 |
| DLV-09 | cancel/expiry/late response isolation | P0 | F/A | 迟到响应不能写错 Task/Thread/Run；取消不伪称撤销外部动作 |
| DLV-10 | 多人/跨 App/远程 transport | P2 | Q | V1 只做单 App owner 内 durable delivery；远程留 port |

### 5.17 DataSource / Query Port（Flyleaf Data 等产品面）

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| DS-01 | App-owned DataSource registry 与 exact driver ref | P1 | F/N | SDK 定义安全合同；数据库驱动由 App/plugin 提供 |
| DS-02 | opaque credential 与连接健康 | P1 | F/N | credential 只写不读；health 不泄露 host/schema secret |
| DS-03 | schema/catalog inspect | P1 | F/N | 有界、可取消、版本/指纹化；不返回数据库内部错误全文 |
| DS-04 | read-only parameterized query | P1 | F/N | 禁止字符串拼接参数；默认只读与行/列/时间/bytes 上限 |
| DS-05 | mutation query 经 Effect Ledger | P1 | F/N | prepare/preview/approval/execute/receipt；unknown 不自动重放 |
| DS-06 | cancel/timeout/backpressure/cursor | P1 | F/N | 大结果流式进入 ResultResource；UI 不持有 driver cursor |
| DS-07 | QueryResult / schema snapshot → ResultResource lineage | P1 | F/N | 支持 Data pane、Agent context 与 Artifact promotion |
| DS-08 | Agent Tool adapter | P1 | F/N | 复用 Tool/Policy；数据库描述和结果均视为 untrusted input |
| DS-09 | driver capability truth 与 fail-closed selection | P1 | C/Q | requested/effective driver、dialect、read/write 能力进入 receipt |
| DS-10 | Mock/conformance driver | P1 | F/N | deterministic tables、slow query、cancel、schema drift、disconnect、partial stream fixtures |

### 5.18 Adeptify 消费者迁移与兼容层

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| MIG-01 | Adeptify public API/consumer inventory 固定到 exact commit | P0 | A | 每组公开符号/调用/owner 分别记录 capability disposition=`vendor/reshape/app-owned/drop` 与 migration mechanism=`canonical/compat/data-migrate/none` |
| MIG-02 | 临时 `@prologue/adeptify-compat` 兼容面 | P0 | A | 只覆盖已证明的消费者调用族；canonical API 不继承历史宽 surface |
| MIG-03 | Flyleaf 迁移 conformance | P0 | F/A | Runtime/AppData/Function/Source/Change/Command/Thread/Resource/Host；产品对象仍归 Flyleaf |
| MIG-04 | Elsewhere 迁移 conformance | P0 | E/A | Model runtime、atomic AppData、SecureContent、五个 finite Product Functions、privacy cleanup |
| MIG-05 | Collision 迁移 conformance | P0 | COL/A | multimodal、public web、App Tool/Skill/MCP（含 trusted process-local attachment）、Preference adapter、Effect、lineage/recovery |
| MIG-06 | Pocket Museum 迁移 conformance | P0 | PM/A | 8–30 项 batch multimodal、Host-side streaming intake、original→preview lineage、typed curatorial Function、generation CAS、key-first purge；128/512 MiB 与取消/崩溃负例 |
| MIG-07 | Nexus capability mining + product retirement manifest | P0 | A | 以 source revision 中 7 个不计入 feature 总数的 foundations，以及 248 个 exact `NX-*` feature ID 为封闭基线逐项 disposition；清单原始池为 195 本期 + 53 N/A，当前源状态为 187 本期 + 61 N/A；提取 Session/TaskBoard/Character/Plan/Intervention/Context/Result/Harvest/HITL/Host callback/privacy/usage/worker 等可下沉能力；Nexus 的本期/N/A 只作证据，不替代 Prologue scope 决策；只有 UI/Shell/产品 Owner 为 drop |
| MIG-08 | 数据迁移 manifest | P0 | A/F/E/COL/PM | collection/schema/identity/import/rollback；credential 重新录入，authorized root 重新授权 |
| MIG-09 | 单调用链 cutover 与兼容层删除 Gate | P0 | A | 禁止生产双写/双 Provider 请求；零 consumer 后删除 compat slice |
| MIG-10 | consumer-by-consumer clean tarball/Tauri Gate | P0 | A/F/E/COL/PM | 四个 App 各自 build/test/真实 Host gate；一个通过不能代表全部兼容 |

### 5.19 可执行追踪、可靠性与开发者体验

| ID | 能力 | 优先级 | 来源 | 说明 |
|----|------|--------|------|------|
| REL-01 | schema migration fence 与 corruption isolation | P0 | A/F | 每个 durable schema 有 exact version、旧→新矩阵、幂等迁移、未知新版本 fail-closed、坏记录隔离与恢复证据 |
| REL-02 | canonical event cursor/backpressure/overflow | P0 | A/N | ITEM-04 是唯一 journal/sequence/cursor owner；慢消费者有界，gap/overflow 可恢复，不允许第二事件真相源 |
| REL-03 | ResultResource orphan/expiry/GC | P0 | A/PM | 未发布 chunk 不可读；JS chunk 与 Host opaque-source streaming 共用同一 staging/manifest owner；取消/崩溃仅留 fenced orphan；orphan/expiry 有 lease、重启与 key-first cleanup；GC 不删除有引用资源 |
| REL-04 | Checkpoint 支持边界与非原子窗口 | P0 | A/F | 明确支持/排除的文件类型、单/多文件 commit 顺序、外部副作用不可 rewind；所有 P0 文件 mutation 在 commit 前必须有 checkpoint 或稳定拒绝 |
| REL-05 | rate-limit / Retry-After / backoff | P0 | A/C | retry 只发生在未 dispatch 或 Provider 明确可安全重试的 Attempt；服从 deadline/budget、抖动可测试、stream 中断不拼接成伪成功 |
| REL-06 | 性能与容量基线 | P0 | F/PM | 为 startup、first function、event buffer、resource size、Host intake bytes/parts、Tool output、AppData page/batch 定上限；逐 chunk/累计计数，在分配或 publish 前 fail closed，超限返回稳定错误而非无界内存 |
| DX-01 | 一页 bootstrap 到首个 typed result | P0 | F/E | clean App 只用公开包、preset、App Contract/Prompt/validator；Mock 与真实 Host 装配差异显式且无需改产品域 |
| DX-02 | 渐进能力梯度 | P0 | E/COL/PM/F | typed Function → multimodal Resource → bounded Tool/Skill/MCP → Agent；每一级可独立成完整产品且不重写前一级生命周期 |
| DX-03 | App adapter template 与错误投影 | P0 | F/E/COL/PM | UI/domain 不直接依赖 transport/repository/raw event；adapter 把 snapshot/event/error/receipt 投影成 App-owned 状态 |
| TRC-01 | 机器可读需求追踪 manifest | P0 | P | 每个需求映射 exact Item/CTR/BEH/Work Order/test/evidence/consumer，引用含 revision/digest |
| TRC-02 | P0 覆盖 fail-closed | P0 | P | 任一 P0 缺 CTR、BEH、dispatchable Work Order 或 accepted evidence 时，M8/1.0 Gate 必须失败；P1/P2 只能以明确 gate/deferred 关闭 |
| TRC-03 | Evidence Manifest 与审核分权 | P0 | P | Luna Max 只能提交实现与证据；Sol XHigh 审核 Contract/Behavior/证据并更新 SSOT；未决项不得藏在成功状态内 |

---

## 6. 端到端对照与防遗漏

> 对照 **Adeptify 引擎现状** × **市面成熟 Agent Runtime** × **§5 需求**，防止能力遗漏。  
> 范围仅 **引擎/SDK**；Nexus 产品壳/TUI/IM 壳不纳入 Prologue，但 Nexus runtime/domain 是正式 capability mine，必须逐项 `vendor | reshape | app-owned | drop`。

### 6.0 图例与对照产品

| 符号 | 含义 |
|------|------|
| ● / ◐ / ○ / — | 有且完整 / 部分 / 弱 / 无 |
| **IN** | 已写入 §5 需求 |
| **GAP** | 对照后缺口（已并入 §5 或见 §6.5） |
| **OUT** | 明确非目标 |

| 代号 | 产品 | 定位摘要 |
|------|------|----------|
| CDX | OpenAI Codex | 沙箱×审批、工作区 Agent、AGENTS.md、云任务 |
| CC | Claude Code | 权限/Hooks/Skills/Subagent/Compaction/Checkpoint |
| GB | Grok Build | 多 Agent/工作流、长任务编排 |
| OC | OpenCode | Plan/Build、多 Session、多模型、开源可嵌 |
| OCL | OpenClaw | 本机助理、通道解耦、插件/Memory |
| CUR | Cursor Agent | IDE 内 Agent、多文件、规则、MCP |
| PI | [earendil-works/pi](https://github.com/earendil-works/pi) | 统一 LLM API + agent-core + coding-agent；包拆分清晰 |
| QM | [yc-software/qm](https://github.com/yc-software/qm) | 多玩家 scope harness、per-scope sandbox、可插拔 harness、org 安全姿态 |

「参考实现」列指 Adeptify `client-core` 等替换基线（约 2026-08）；作者已授权最小 vendor-in，但任何情况下都**不是** Prologue 依赖。

### 6.1 端到端 12 段链路

```text
身份与配置 → 模型与密钥 → 工作区/沙箱 → 指令与上下文
→ Agent 循环 → Tool/Skill/MCP → 人在回路 → 多任务/多角色
→ 记忆与资产 → 恢复与审计 → 扩展插件 → 交付形态
```

| # | 链路段 | Adeptify | 市面共性 | Prologue |
|---|--------|----------|----------|----------|
| L1 | 身份/App 隔离 | ● | ◐ 多单机 | **IN** R-01 |
| L2 | 模型/凭证 | ● | ● | **IN** M-* |
| L3 | 工作区/沙箱 | ◐ root 1.1；OS 沙箱未统一 | ● CDX/CC | **IN** H/P-* |
| L4 | 项目指令/规则 | ○ 无统一对外加载器 | ● | **IN** A-15 |
| L5 | 上下文/压缩 | ● ContextPack；compaction 中 | ● CC | **IN** A-14/25 |
| L6 | Agent 循环 | ● | ● | **IN** A-01..03 |
| L7 | Tool/Skill/MCP | ● | ● | **IN** + Admin |
| L8 | 审批/HITL | ● | ● | **IN** A-10..12 |
| L9 | TaskBoard/多角色 | ● | ◐～● | **IN** Board；**强项** |
| L10 | Character/Memory/Artifact | ● | ○～◐ | **IN**；**强项** |
| L11 | 恢复/不重放 | ● | ◐ | **IN**；**强项** |
| L12 | 无 UI SDK | ◐ 1.x 偏非 Agent | ◐ | **核心目标** |

### 6.2 Adeptify 能力盘点（引擎向摘要）

| 域 | 现状摘要 | Prologue |
|----|----------|----------|
| 底座 | Storage CAS、SecureContent、Keychain Host v2、原生 transport、Auth/Settings、Diagnostics | IN；i18n/theme 非 Agent 核心 |
| 模型 | Credential/Model CRUD、绑定、resolve、流式/usage、Diagnostic、Provider lifecycle | IN；failover 见 M-10 |
| Agent | TaskCommand 全套、ReAct、TaskBoard/Worker、Plan/Synthesis、Branch/Intervention、PendingInput、DecisionGate、ContextPack、Stream/Snapshot、ResultResource、SkillIntent/CommandRegistry | IN；Plan-only/Hooks/Checkpoint/统一沙箱 为补齐点 |
| 五域 | Character CRUD+关系；Memory 写召回；Skill/Tool/MCP；Artifact+Intake+多 Source | IN + §5.6 Admin 钉死 |
| 产品壳 | Nexus/Cognia/Notebook/Settings UI | **OUT** |

**Adeptify 相对市面必须保留的差异化：** Character 多角色 Board、Artifact/Intake、DecisionGate、强恢复与 reconciliation、ResultResource 血缘、飞书/Slack/RSS/Web 连接器引擎、SkillIntent 精确版本复验。

### 6.3 市面 × Adeptify × Prologue 总表

| 能力域 | CDX | CC | OC | OCL | CUR | PI | QM | 参考实现 | Prologue |
|--------|-----|----|----|-----|-----|----|----|----------|----------|
| 无 UI / headless core | ◐ | ● | ◐ | ○ | ○ | ● core | ● | ◐ | **目标 ●** |
| 统一多 Provider LLM | ◐ | ◐ | ● | ◐ | ● | ● | ● 可换 | ● | IN |
| 工作区读写 | ● | ● | ● | ● | ● | ● | ● | ● | IN |
| 细粒度沙箱×审批 | ● | ● | ○ | ◐ | ◐ | ○ 默弱 | ● 姿态 | ◐ | IN **必强于 Pi 默认** |
| per-scope 隔离 | ○ | ○ | ○ | ◐ | ○ | ○ | ● | ◐ WS | IN WS-01 |
| 可插拔 harness | ○ | ○ | ○ | ○ | ○ | 自身 | ● | ○ | P1 可选；V1 自有 loop |
| Agent 循环 | ● | ● | ● | ● | ● | ● | ● | ● | IN |
| Skills / 共享 skills | ● | ● | ◐ | ● | ◐ | ◐ | ● grant | ● | IN |
| Hooks | ● | ● | ◐ | ◐ | ○ | ◐ | ◐ | ○ | IN HK |
| Task 图 / 多角色 | ○ | ◐ | ◐ | ○ | ○ | ○ | ◐ | ● | IN **差异化** |
| Memory | ○ | ○ | ○ | ● | ○ | ○ | ● scope | ● | IN |
| Character / Artifact | ○ | ○ | ○ | ◐ | ○ | ○ | ○ | ● | IN **差异化** |
| 后台 cron/watch | ○ | ○ | ○ | ● | ● BG | ○ | ● | ○ | A-34 P1 |
| IM/Web UI | — | — | TUI | ● | IDE | TUI/CLI | ● | 产品 | **OUT** |
| 云/microVM | ● | ○ | ○ | ○ | ● | 可选容器 | ● 可选 | ○ | P2 |

### 6.4 管理 + 执行指定闭环

| 对象 | Adeptify 管理 | 执行指定 | Prologue |
|------|---------------|----------|----------|
| Character | ● CRUD | ● assignment/bind | ADM-01 + StartInput |
| Skill | ● registry+intent | ● prepare/auto | ADM-02 + SK-10 |
| Tool | ● register+catalog | ● allowlist/confirm | ADM-03 + StartInput |
| MCP | ● 配置 | ● tool pool | ADM-04 |
| Memory | ◐ 写召回 | ◐ 策略 | ADM-05 + MEM 完整 CRUD |
| Artifact | ● CRUD+intake | ● context/harvest | ADM-06 |
| Permission/Hooks/Plugin | ○～◐ | ○ | ADM-08..10 新建 |

### 6.5 遗漏处置（已并入 §5 的记 IN）

| ID | 缺口 | 优先级 | 处置 |
|----|------|--------|------|
| GAP-01 | 统一 Admin CRUD | P0 | **IN** §5.6 |
| GAP-02 | AgentStartInput 执行指定 | P0 | **IN** §5.6.1 |
| GAP-03 | Provider failover 链 | P1 | **IN** M-10 / M-10b |
| GAP-04 | applyPatch / diff 应用 | P0 | **IN** T-04b |
| GAP-05 | ignore 与 gitignore 合并 | P0 | **IN** A-26 |
| GAP-06 | Background agent 队列 | P1 | **IN** A-34 |
| GAP-07 | Eval / fixture 回放 | P1 | **IN** O-06 |
| GAP-08 | 浏览器 computer-use | P2 | **IN** H-12 |
| GAP-09 | LSP 上下文 port | P1 | **IN** H-11 |
| GAP-10 | 多模态产出 Tool | P1 | **IN** T-15 |
| GAP-11 | Rate limit 策略面 | P1 | **IN** M-05 扩展语义 |
| GAP-12 | Secrets 扫描 | P1 | **IN** O-07 |
| GAP-13 | Card 引擎协议无 UI | P1 | **IN** O-08 |
| GAP-14 | 团队共 Session | P2 | OUT/P2 |
| GAP-15 | 云 Sync 多端 Agent | P2 | 已 AR-09 |

**明确不做：** Nexus/Cognia/Notebook 页面、IM 通道 UI、完整插件商店商业、云 Dev 虚拟机产品、移动端 Runtime、团队实时共编（V1）。

### 6.6 场景覆盖检查

| 场景 | Adeptify | 市面 | Prologue 覆盖 |
|------|----------|------|----------------|
| 安全流式调模型 | ● | ● | ● |
| 读改文件 + 测试闭环 | ● | ● | ● |
| 二次确认再执行 | ● | ● | ● |
| Plan 不落盘 | ◐ | ● | ● A-08 |
| 多角色拆任务汇总 | ● | ◐ | ● |
| 指定 Skill/Tool 再跑 | ● | ● | ● StartInput |
| MCP | ● | ● | ● |
| Memory 召回 | ● | ◐ | ● |
| 结果升格 Artifact | ● | ○ | ● |
| 杀进程不重复命令 | ● | ◐ | ● |
| Hooks 拦危险操作 | ○ | ● | ● HK |
| Rewind 文件 | ○ | ● | ● CP |
| 第三方无 UI 嵌入 | ◐ | ◐ | **目标 ●** |
| IM 喊一句干活 | 产品 | ● OCL | 通道 OUT；回调 IN |

### 6.7 业界能力主题速查（Prologue V1）

| 能力主题 | 市面代表 | Prologue |
|----------|----------|----------|
| 工作区读写/命令/审批 | CDX/CC | P0 H/T/A-12 |
| 沙箱×审批正交 | CDX | P0 P-01..04 |
| Hooks / Skills / MCP / Plugins | CC/CDX/OCL | P0 |
| Subagent / Board 编排 | CC/GB | P0 |
| Plan/Build、多 Session | OC | P0/P1 |
| Memory/Character/Artifact | OCL + Adeptify | P0 **差异化** |
| IM/IDE 壳 | OCL/CUR | **不做** |
| 云沙箱 | CDX | P2 |

### 6.8 各参考系 → 需求 ID 映射

| 参考 | 关键映射 |
|------|----------|
| **Codex** | P-01..04, H-08, A-15, T-05, H-01..05, SK/MCP/PL, A-33(P2) |
| **Claude Code** | A-16, P-06/07, SK-*, HK-*, A-18, A-08, A-25, CP-*, PL-*, MCP |
| **Grok Build** | A-04, A-07, A-18, A-32, A-01..03, A-23 |
| **OpenCode** | A-08/09, S-07, A-32, M-01/09, A-28, A-30, H-11(P1) |
| **OpenClaw** | N1+A-31, PL/MCP/SK, MEM-*, P-04 保守默认 |
| **Cursor** | T-04b applyPatch, 规则/MCP；IDE UI OUT |
| **Pi** | 统一 LLM、agentLoopContinue、七件套工具、mutation queue、compaction/branch summary、extensions；**加强**权限 |
| **qm** | 安全姿态+command 硬规则、cron、harness 接口、skill pack git；**多人/channel/grant 后置 P2**；Slack/Web OUT |

### 6.9 共性 30 项是否纳入

| # | 共性能力 | V1 | ID |
|---|----------|----|----|
| 1–7 | Loop、读写、命令、搜索、HITL、沙箱网络、项目指令 | P0 | A/T/H/P |
| 8–16 | Skills、MCP、Hooks、Subagent、Board、Plan、压缩、Checkpoint、并行 Tool | P0 | 见 §5 |
| 17–21 | Session 恢复、多 Session、模型路由、usage 熔断、Plugins | P0/P1 | S/A/M/PL |
| 22–25 | Memory、Character、Artifact、Web | P0/P1 | MEM/C/AR/T |
| 26–27 | 通知、导出 | P1 | A-31/30 |
| 28–29 | Git 写、云沙箱 | P2 | H-09, A-33 |
| 30 | IM/TUI/IDE 壳 | **不做** | N1 |

### 6.10 二次复扫（2026-08-03 r2）— 防遗漏增补

> 方法：对照 `client-core` 实码目录（public-api types/runtime、tool/builtin、skill INLINE/FORK、memory facade、task-command cards/budget、artifact tools）与 Codex / Claude Code / Cursor / OpenCode / OpenClaw 2026 能力面。  
> 结论：v1.0 主干无结构性空洞；下列为 **写得不够硬** 或 **市面新增常见面** 的补丁，已写入 §5（本表为审计底稿）。

#### A. Adeptify 已有、需求原先偏弱 → 已补

| Adeptify 实码 | 说明 | 需求 ID |
|---------------|------|---------|
| Skill INLINE / FORK | 注入 vs 派生子任务 | SK-11 |
| `$ARGUMENTS` 注入 | Skill 参数 | SK-12 |
| ScriptTool | 有界脚本 | T-16 |
| ToolSearchTool | 工具发现 | T-17 |
| AskUserQuestionTool | 用户提问 | T-18 |
| goal/task/knowledge… artifact tools | Agent 管资产 | T-19 |
| tool/permission 链 | 危险命令/路径 | T-20 |
| completion-evidence-owner | 完成证据 | A-37 |
| Session tags/privacy | 元数据/隐私 | S-09, S-10 |
| ai-usage | 用量查询 | U-01 |
| Workspace + workspace memory | 作用域 | WS-01 |
| Card/action 事件 | 引擎 Card | CARD-01 / O-08 |
| MCP resource reference | 资源引用 | MCP-06 |

#### B. 市面常见、需求原先不足 → 已补

| 市面能力 | 代表 | 需求 ID |
|----------|------|---------|
| Exit Plan 用户批准再改代码 | Claude Code | A-08b |
| Ask / Debug 模式 | Cursor | A-09b/c |
| 嵌套 AGENTS.md + glob rules | Cursor / CC | A-15b |
| MCP Resources/Prompts | MCP / Cursor | MCP-06 |
| MCP allowlist 自动 + 其余审批 | Cursor | MCP-07 |
| Background 本地队列 | Cursor BG Agent（本地化） | A-34 |
| 云 VM Agent | Cursor Cloud / Codex cloud | 仍 A-33 **P2** |
| PR 自动审查 Bot | Cursor BugBot | **OUT/P2**（产品集成，非核心 Runtime） |
| Tab 补全 / 行内编辑 | Cursor Tab | **OUT**（IDE 产品） |
| Agent Teams 产品编排 UI | Claude Teams | 引擎用 Board/A-32；**UI OUT** |

#### C. 复扫后仍明确不做（防范围膨胀）

| 项 | 原因 |
|----|------|
| Nexus/Cognia/Notebook/Settings 页面 | 产品交互面 |
| IDE 内核、LSP UI、Tab 补全 | 属编辑器产品 |
| IM 通道/配对/多端聊天壳 | OpenClaw 产品层 |
| 商业计费/套餐后台 | 仅 usage 数据 API |
| PR Bot 即服务 | 可用 MCP+Git 组合，不内置 SaaS |
| 强制向量数据库 | Memory V1 结构化+关键词即可 |

#### D. 复扫结论（给评审）

| 问题 | 答案 |
|------|------|
| Adeptify 引擎是否仍覆盖「半个以上成熟 Agent Runtime」？ | **是**；Board/Character/Artifact/HITL/恢复仍是差异化强项 |
| 相对 Claude Code / Cursor 最大缺口是否仍成立？ | **是**：统一沙箱×审批、Hooks、Checkpoint、项目 rules 体系、Exit Plan 门、Plugin；**二次复扫无推翻** |
| 是否发现 v1.0 完全漏掉的整类能力？ | **否**；多为 Adeptify 已有细节（Skill FORK、ScriptTool、Artifact Tool）与模式细分（Ask/Debug、嵌套 rules）未写死 |
| Admin CRUD + 执行指定是否仍够？ | **够**；§5.6 / 5.6.1 保持；Skill FORK/Artifact Tool 强化「执行时能力包」 |

#### E. 二次复扫场景补丁

| 场景 | 覆盖 |
|------|------|
| Skill FORK 长任务不污染父上下文 | SK-11 |
| Plan 完成需显式批准再写盘 | A-08b |
| 子目录 rules 覆盖 monorepo 包约定 | A-15b |
| Agent 直接创建 Knowledge Artifact | T-19 + AR-* |
| 只问不改的代码讲解 | A-09b |
| 有界跑 node/python 脚本 | T-16 |
| 查本月 token/cost | U-01 |

### 6.11 参考仓实码复扫（2026-08-04）

> 源码：`/Users/yijunwang/code/reference/pi`、`/Users/yijunwang/code/reference/qm`
> 详文：[`reference-code-summary.md`](./reference-code-summary.md)

#### A. 从实码补进需求的能力

| 来源 | 能力 | 需求 ID | 优先级 |
|------|------|---------|--------|
| Pi | coding 七件套 + mutation queue | T-05, T-05b | P0 |
| Pi | agentLoopContinue | A-01b | P0 |
| Pi | compaction + branch summary | A-25, A-25b | P0/P1 |
| Pi | extensions 动态 tools | PL-05 | P1 |
| Pi | skills + ignore 发现 | SK-04 | P0 |
| qm | 安全姿态 + command 硬规则 | P-04b, P-04c | P0 |
| qm | skill pack git | SK-13 | P1 |
| qm | cron/worker 后台 | A-34 | P1 |
| qm | harness 适配接口 | A-38 | P1 |

#### B. 明确后置（QM 多人/组织）

| 能力 | 优先级 | 说明 |
|------|--------|------|
| channel/team/group 多人 scope | **P2** | WS-02 |
| 跨人 skill/resource grant | **P2** | WS-03 |
| overheard 多参与方上下文 | **P2** | WS-04 |
| Slack/Web 多会话产品 | **OUT** | N1/N10 |
| org 多租户 Postgres 全套 | **P2** | 非 V1 |

#### C. 结论

| 问题 | 答案 |
|------|------|
| Pi 对 V1 最有用的是什么？ | 统一 LLM + 标准 agent loop + coding 工具集 + compaction；**权限要我们自己做强** |
| qm 对 V1 最有用的是什么？ | 安全姿态、command policy、后台任务、skill pack、sandbox 分层；**不是多人协同** |
| 多人协同何时做？ | **P2**：在单用户引擎、安全与工具稳定之后 |

---

## 7. 架构原则（需求级）

### 7.1 三权分立

| 层 | 职责 | 不做什么 |
|----|------|----------|
| **Prologue SDK** | 状态机、安全边界、持久化、能力注册与执行 | 不规定产品文案、页面、导航 |
| **Host** | OS：Keychain、网络、路径、进程、加密存储 | 不承载业务实体语义 |
| **App（消费方）** | UI、产品流程、Prompt、业务策略、通道 | 不绕过 Host 自己读密钥/拼私网 |

### 7.2 公开 API 五要素（每个能力强制）

任一 public 接口必须具备：**input / output / error / mock 或测试替身 / 消费者说明**。

### 7.3 依赖方向

```text
App UI  →  Prologue public API  →  core engines  →  Host
                ↑
         禁止 deep import 未公开内部路径
```

### 7.4 Character 可选、能力仍完整

- **有 Character**：完整绑定模型/Skill/Tool/Memory/多角色 Board  
- **无 Character**：default executor + App 注入的工具集仍可跑 Agent（C-08）

### 7.5 审批与 UI 解耦

- Runtime 只发：`approval_required` / `input_required` + durable ref + 可展示安全摘要  
- App 渲染按钮/弹窗后调用 `respond` / `confirm`  
- **没有 UI 也能**用程序化策略自动 respond（权限模式允许时）

---

## 8. 对外 API 面（逻辑分组，非最终签名）

```text
prologue.createRuntime(options) → Runtime

Runtime
  .models / .credentials / .modelCalls
  .sessions / .operations / .resultResources
  .appData
  .functions / .contracts
  .agent          // opt-in module
  .characters
  .memory
  .skills
  .tools
  .mcp
  .artifacts
  .sources        // P1 ContextSource mechanism
  .deliveries
  .dataSources    // P1 adapter port
  .permissions    // modes + rules
  .diagnostics
  .shutdown()

Runtime.agent
  .start / .continue / .stop / .pause / .resume / .retry
  .respondInput / .respondDecision
  .getTaskBoard / .subscribeEvents
  .plan / .setMode(plan|build)
  .spawnSubagent / .listSubagents
  .compact(options?)
  .checkpoints.list|create|rewind
  .todos.*                    // P1

Runtime.permissions
  .setSandboxMode / .setApprovalPolicy
  .rules.add|remove|list
  .evaluate(toolCall) → allow|ask|deny

Runtime.hooks
  .register(event, handler)
  .list / .remove

Runtime.plugins
  .install|enable|disable|list   // 本地；无商店 UI

Runtime.artifacts
  .types / .create / .get / .update / .list
  .associate / .publish
  .mutations.preview|confirm|revert
  .intake.*

Runtime.appData
  .collections.register|migrate|inspect
  .create|update|delete|get|list|commitAtomic
  .export|import|purge

Runtime.deliveries
  .enqueue|accept|reject|respond|expire|get|list|subscribe

Runtime.dataSources
  .register|health|inspectSchema|query|mutate  // P1；driver 由 App/plugin 提供

Host (tauri | headless)
  .storage / .secureContent
  .credentials
  .network (model + public document)  // 默认拒绝，策略放行
  .authorizedRoot / .files / .command
  .sandbox.apply(mode)                // 能力随 OS
```

最终 TypeScript 签名在技术方案阶段冻结，并生成 API Report。

---

## 9. 安全与信任需求

| ID | 要求 |
|----|------|
| SEC-01 | 模型密钥：只写不读；Host 注入；日志/IPC 无 secret |
| SEC-02 | 本机路径：仅 opaque ref；拒绝敏感目录默认策略可配 |
| SEC-03 | 命令：无任意 shell；无解释器 eval 后门；输出有界 |
| SEC-04 | 网络：私网/降级重定向/HTTP 带凭证 fail-closed |
| SEC-05 | 副作用：approval 指纹绑定；超时崩溃不自动重做 |
| SEC-06 | Session/Artifact 敏感字段可加密；purge key-first |
| SEC-07 | MCP/网页为不可信输入；需 schema 与大小限制 |
| SEC-08 | 权限模式「全自动 / never 审批」必须显式用户/App 配置，默认保守 |
| SEC-09 | 审计：关键 Tool/命令/审批可追溯且可红acted |
| SEC-10 | Sandbox 与 Approval **同时**生效，不能只开一个冒充安全 |
| SEC-11 | Hooks 不得默认拥有比当前 sandbox 更高的权限 |
| SEC-12 | Checkpoint rewind **不**撤销已发生的外部网络/不可逆命令；需在 API 文档写明 |
| SEC-13 | Plugin 启用 = 显式信任边界扩展，需可查询有效权限并集 |
| SEC-14 | Admin 删除 Skill/Tool 时，正在运行的 Run 不得 silent 换新版本；仅 fail 或用已冻结 snapshot |
| SEC-15 | StartInput allowlist 不得绕过 sandbox 扩大磁盘/网络触达面 |

---

## 10. 交付物与质量要求

### 10.1 文档交付

| 交付物 | 说明 |
|--------|------|
| 本文 `docs/requirements.md` | **唯一需求真相源** |
| `docs/architecture.md` | Proposed 技术方案（含模块落点、调用链与迁移路径） |
| 实现前 `docs/VENDOR.md` | 从 Adeptify/Pi/qm 复制的 path/commit/license/file/改造点记录；有复制即必需 |
| `docs/development/work-order-schema.md` | 原子执行授权、文件 owner、验证命令、失败处置和 Evidence Manifest 唯一格式 |
| `docs/coverage/traceability-manifest.yaml` | requirement → CTR → BEH → Work Order → evidence 的机器真相；实现期持续更新 |
| 后续 API Report / Quickstart | 实现期 |

### 10.2 工程交付（实现期）

| 交付物 | 说明 |
|--------|------|
| npm 包（名待定） | 多 entry：root + agent + 领域模块；**零 `@adeptify/*` 依赖** |
| 源码树内实现 | clean-room 重写或经授权 vendor-in 的代码均在 Prologue 仓库内 |
| `examples/minimal-agent` | 无 UI 脚本以 Mock Host 证明公开 Contract；不冒充真实 OS 安全证据 |
| `examples/tauri-shell-thin` | 极薄壳完成真实 authorized-root/读改文件/审批/命令 Host 证据 |
| `examples/finite-ai-workflow` | Elsewhere/Collision/Pocket Museum 类 App-owned 有限流程：Contract、Function、Capability、AppData、恢复 |
| `examples/flyleaf-shaped-consumer` | Project/Document/Thread 等仍归 App，只通过 Prologue facade 完成持久化、Source/Change/Command/Run 纵切 |
| `packages/adeptify-compat` | 迁移期可选包；只覆盖迁移清单，不进入 canonical exports，满足删除 Gate 后退休 |
| 测试 | 状态机单测 + 契约测 + 可选真模型 smoke |
| RC 门禁 | 安全扫描、包清洁、dependency 禁 Adeptify 包 |

### 10.3 验收标准（V1）

| 验收项 | 标准 |
|--------|------|
| AC-1 无 UI | 包与 example 不依赖 Nexus/Cognia 模块 |
| AC-2 矩阵 P0 | 第 5 章所有 P0 有 API + 测试 + 文档段落 |
| AC-3 二次确认 | 程序可拦截 confirmation，确认前零副作用 |
| AC-4 恢复 | kill 进程后恢复 Session/Board；确定已执行的不重放，结果不确定的进入 reconciliation 且自动重放为 0 |
| AC-5 Character+Memory+Skill+Tool+Artifact | 五者均有端到端 example 路径（可同一 example 串联） |
| AC-6 独立消费者 | Tauri thin consumer 仅依赖 Prologue 公开包完成真实 S3；脚本 consumer 证明 Mock parity；均无 Adeptify 依赖 |
| AC-19 零 Adeptify 依赖 | lockfile 与 import 扫描无 `@adeptify/`；CI 无 adeptify checkout 可通过 build/test |
| AC-7 安全默认 | 未配置全自动时，写文件/命令必经 approval 回调 |
| AC-8 沙箱×审批 | 同一案例可证明：workspace-write + on-request 下，出界/联网必 ask |
| AC-9 Hooks | PreToolUse 可阻断一次危险调用，且留下审计 |
| AC-10 Checkpoint | 两次文件编辑后 rewind 到中间点，磁盘内容与 receipt 一致 |
| AC-11 Subagent | 子 Agent 工具集是父的真子集；父上下文不被子的原始大输出撑爆 |
| AC-12 对标覆盖 | 第 6.3 节 P0 行全部有测试或 example 证据 |
| AC-13 Admin CRUD | Character/Skill/Tool/MCP/Memory/Artifact 均能脚本完成增删改查并 list |
| AC-14 执行指定 | StartInput 指定 character+toolAllowlist+skill 后，未在名单内的 Tool 调用为 0 |
| AC-15 端到端对照 | 本文 §6.5 中 P0 GAP 已关闭或显式改期 |
| AC-16 二次复扫 P0 | §6.10 表 A/B 中标 P0 的项均有 API 或显式改期记录 |
| AC-17 Skill FORK | FORK Skill 不把子任务全文灌回父 messages；仅摘要/结果 ref |
| AC-18 Exit Plan | Plan 模式未批准前，写文件/命令 Tool 调用次数为 0 |
| AC-20 Adeptify 替换 | 至少一个真实 Adeptify 消费纵切已单调用链切到 Prologue，旧 owner/adapter 已删除且无双写/生产双请求 |
| AC-21 AppData | typed collection 的 create/update/delete/list/atomic batch、secure body+header commit、schema migration、corrupt row、restart 与 purge 全部通过 |
| AC-22 四消费者迁移 | Flyleaf、Elsewhere、Collision、Pocket Museum 分别通过 compile + behavior conformance；每个迁移表均无未分类 public 调用 |
| AC-23 Nexus 能力下沉 | Nexus 能力均有源码/测试/消费证据并映射 vendor/reshape/app-owned/drop；可复用引擎能力进入对应 Prologue Contract，产品 UI/Shell/Owner 不进入；无永久 Nexus runtime |
| AC-24 快速 App 迭代 | clean consumer 只改 App-owned Contract/Function/Tool 即完成 model-only 与 finite-workflow 两条路径，并可从 TestKit 换到 Tauri Host |
| AC-25 Session Delivery | request/handoff 在重启后保持唯一 receipt；TTL/hop/权限/迟到响应/未知投递测试通过，TaskBoard 只投影同一事实 |
| AC-26 DataSource（P1 Gate） | schema inspect、参数化 query、cancel/timeout、ResultResource、mutation approval 与 schema drift conformance 通过后方可宣称 Flyleaf Data adapter ready |

---

## 11. 里程碑（建议）

| 阶段 | 内容 | 产出 |
|------|------|------|
| **M0** | 需求冻结（本文评审） | 本文 v1.2+ 签字 |
| **M1** | 架构 + 授权/来源清单 + Item Contract/Behavior + 包边界 | `docs/architecture.md` + `docs/development/ssot.md` + Item 文档 |
| **M2** | Runtime/Host/Storage + AppData + Model/Session/Resource/Function + **Policy evaluator 基础** | 可安装包 alpha + finite-workflow consumer |
| **M3** | Host sandbox enforcement + authorized-root + before-mutation Checkpoint core + Tool/审批/Agent；安全门先于写/命令 | Tauri thin + minimal-agent example |
| **M4** | TaskBoard + Plan/Build + 项目指令/rules/ignore/compaction | 规划与上下文控制面 |
| **M5** | Hooks + Checkpoint/Rewind + Compaction + 并行 Tool + Subagent + Session Delivery | 对标 Claude Code 运行时深度与 Flyleaf Task/Session 协作 |
| **M6** | Character + Memory + Skill + Tool + MCP + Plugin 本地包 + DataSource P1 port | 五域 + 扩展 + Data 产品接入合同 |
| **M7** | Artifact + Intake/Harvest | 资产闭环 |
| **M8** | RC：文档、安全门禁、四消费者迁移、Nexus capability manifest 全关闭、兼容层删除条件、版本发布 | Prologue 1.0.0 |

> 实现排期与人员不在本文锁定；M0 通过前 **不写业务代码**（可另开 spike，不进主版本承诺）。

---

## 12. 风险与开放问题

### 12.1 风险

| 风险 | 影响 | 缓解 |
|------|------|------|
| 若获授权并复用代码，后续与 Adeptify 分叉 | 双份维护 | 接受分叉；不追求自动同步；VENDOR 记录来源 |
| Prologue 未来公开许可证尚未选择 | 公开发布时可能与 vendored 依赖/声明不兼容 | private/proprietary RC 阶段逐文件登记；公开发布前单独完成许可证审查 |
| CodePilot BUSL-1.1 | 直接复制可能污染 Prologue 许可与商业使用 | 仅行为参考；不复制代码、API、注释、fixture |
| 公开后 API 难收回 | 版本债 | 子路径 opt-in；严格 semver；experimental 标记 |
| 对标期望膨胀 | 范围失控 | 以第 5 章 P0 为界；P2 进 backlog |
| 复制范围过大 | 工期失控 | M1 按 P0 能力列最小复制清单，禁止整仓无脑粘贴 |
| 包体积与领域类型过多 | 第三方负担 | tree-shake 子路径；Artifact 类型可分套件 |

### 12.2 开放问题（实现前可再拍板，不阻塞需求方向）

| # | 问题 | 默认假设 |
|---|------|----------|
| Q1 | npm 作用域名 `@prologue/*`？ | 默认 `@prologue/*`，**不用** `@adeptify/*` 发引擎包 |
| Q2 | Artifact 全类型是否 V1 全开，还是 core 子集 + 扩展包？ | V1 注册表 + 主类型；其余按需复制 |
| Q3 | Memory 是否强制向量索引？ | V1 可先结构化+关键词；向量为 P1 |
| Q4 | Headless Host 是否 V1？ | P1；V1 以 Tauri Host 为主 |
| Q5 | 复制授权/许可证声明形式？ | 作者授权已确认；仓库内逐文件 NOTICE/VENDOR；Prologue 暂为 private/proprietary RC |
| Q6 | 是否签名级 drop-in 兼容 Adeptify？ | 推荐只保证关键行为迁移；adapter 留在 Adeptify consumer 边界 |
| Q7 | P0 Provider 精确集合？ | 推荐 OpenAI、Anthropic、通用 OpenAI-compatible；DeepSeek 独立 fixture |
| Q8 | P0 命令是否允许任意 shell？ | 推荐 Host 仅 executable+argv；shell 等真实 sandbox 后再开 |
| Q9 | P0 多 Character/Subagent 是否真并行？ | 推荐 P0 可串行编排；同工程真并行为 P1 |
| Q10 | P0 OS/sandbox 保证？ | 推荐 macOS 首发且需 OS/process enforcement；软规则不能称 sandbox |
| Q11 | 1.0 是否要求全部 P0？ | 推荐是；alpha 可纵向提前发，1.0 不缩减 |
| Q12 | V1 是否提供 LangGraph/Mastra 类通用 durable workflow graph DSL？ | 推荐不内置；Elsewhere/Collision 等 finite workflow 由 App 定义状态机，SDK 提供 Function、Agent、Operation、Checkpoint、AppData 组合；通用 graph DSL 后置独立评估 |

---

## 13. 已确认决策记录

| 决策 | 结论 | 来源 |
|------|------|------|
| 产品 UI | **不包含** Nexus 等交互面 | 用户 |
| 默认方案 | 独立项目 + 可选 Agent 子面 + 完整能力对外 | 用户「按推荐做」 |
| 对标 | Codex / Claude Code / Grok Build / OpenCode / OpenClaw / Cursor 引擎能力 | 用户 |
| 对标补充 | **Pi**、**qm** | 用户 2026-08-03 |
| Agent / Character / Memory / Skill / Tool / Artifact | **全部纳入**正式能力 | 用户 |
| Character | 完整支持，且可关闭走单执行者 | C-08 |
| authorized-root | V1 **纳入 P0** | 对标 coding agent |
| **不依赖 Adeptify** | 运行时/包依赖禁止；只允许文件级最小 vendor-in | 用户 2026-08-03；许可审计 2026-08-04 |
| **Adeptify 源码授权** | 一骏以作者身份授权 Prologue 为替换 SDK 复制、修改和再发布；Prologue 当前按 private/proprietary RC 管理 | 用户 2026-08-04 |
| 删除 N7 | 不再把「本阶段只写需求」写成非目标 | 用户 2026-08-03 |
| 参考仓实码 | `/code/reference/pi`、`qm`；摘要入文档 | 用户 2026-08-04 |
| **QM 多人协同后置** | channel/team/grant/overheard 等 **P2**；V1 不做多人产品 | 用户 2026-08-04 |
| **替换 Adeptify SDK** | Adeptify 为主要基线；Prologue 用于替换并优化其 SDK | 用户 2026-08-04 |
| CodePilot 路径与角色 | `/Users/yijunwang/reference/CodePilot`；补充参考，不取代 Adeptify 基线 | 用户 2026-08-04 |
| **Nexus 的角色** | 原生产品虽会退役，但 runtime/domain 是正式 capability mine；可跨 App 的机制必须下沉或重塑到对应 SDK Item，只有纯 UI/Shell/产品 owner 可淘汰 | 用户 2026-08-04 |
| 端到端对照 / 文档合并 / 二次复扫 | 见 v1.0–v1.1 | 既有 |

---

## 14. 术语表

| 术语 | 含义 |
|------|------|
| Prologue | 本项目：无 UI 的 AI Client + Agent Runtime SDK |
| Runtime | 一次 App 身份下的引擎实例 |
| Host | OS 侧能力（密钥、网络、路径、存储） |
| Agent | 可多步使用 Tool/Skill、可等人确认的执行循环 |
| TaskBoard | 任务依赖图与 Run 状态真相源 |
| Character | 可版本化的执行人格与能力绑定 |
| Memory | 跨会话可召回的记忆存储与策略 |
| Skill | 可注册的有名能力包/处理器 |
| Tool | 单次可调用的结构化动作 |
| Artifact | 类型化持久业务对象（目标、知识、材料等） |
| PendingInput | 等人输入/确认的 durable 请求 |
| DecisionGate | 策略型 allow/adjust/deny/later |
| Product Function | 非 Agent 的有限类型化 AI 调用 |
| ResultResource | 加密大对象与结果载体 |

---

## 15. 修订历史

| 版本 | 日期 | 说明 |
|------|------|------|
| v0.1 | 2026-08-03 | 首版：推荐方案 + 业界对标 + Agent/Character/Memory/Skill/Tool/Artifact 全纳入 |
| v0.2 | 2026-08-03 | 对标 Codex/Claude Code/Grok Build/OpenCode/OpenClaw **深度补强**：Sandbox×Approval、Hooks、Checkpoint/Rewind、Compaction、Plugins、Subagent 升 P0、并行 Tool、ignore、完成通知等；扩充第 6 章映射与 6.3 共性清单；里程碑调至 M8；验收 AC-8..12 |
| v0.3 | 2026-08-03 | 端到端对照防遗漏：Admin CRUD、AgentStartInput；Skill/Tool/Memory/MCP 管理动词；applyPatch 等 |
| **v1.0** | 2026-08-03 | **合并完整稿**：原 `01-requirements` + `02-e2e-capability-comparison` 并入本文；§6 为端到端对照与防遗漏；废止双文档并行 |
| **v1.1** | 2026-08-03 | **二次端到端复扫**：对照实码与 Claude Code/Cursor 等；§6.10；Skill FORK/Exit Plan/嵌套 rules 等 |
| **v1.2** | 2026-08-03 | **计划优化**：删除 N7；**整体不依赖 Adeptify**；对标 Pi/qm；§4 重写；G6/G7/N8/N9/AC-19 |
| **v1.3** | 2026-08-04 | 拉取 `/code/reference/{pi,qm}` 并写 `reference-code-summary.md`；按实码补 T-05b/A-01b/A-25b/P-04b/c/SK-13/PL-05/A-38 等；**QM 多人协同 WS-02..04 后置 P2**（N10）；§6.11 |
| **v1.4-draft** | 2026-08-04 | 明确 Prologue 替换/优化 Adeptify SDK；补 CodePilot clean-room 参考与许可；修正复制授权假设、恢复/消费者验收和安全 critical path；关键决策待确认 |
| **v1.5-draft** | 2026-08-04 | 记录 Adeptify 作者授权；以 Flyleaf/Elsewhere/Collision/Pocket Museum 四个真实消费者反推 AppData、AI App Kit、Session Delivery、DataSource 和可删除 compat/migration requirements |
| **v1.6-draft** | 2026-08-04 | Nexus 改为逐项 capability mine；新增 REL/DX/TRC 原子需求，把 migration、可靠性、开发者体验和 Work Order evidence 纳入 1.0 Gate |
| **v1.7-draft** | 2026-08-04 | Nexus checklist 以 248 个 exact `NX-*` feature ID fail-closed；新增 ContextSource 与 External Agent/Destination/Sync 通用 ports；补 Vercel AI SDK/OpenAI Agents SDK/LangGraph/Mastra 对照、Q12 workflow DSL 与 D-13 trusted process-local MCP 决策 |
| **v1.8-draft** | 2026-08-04 | 将 `HK-07` 拆为 P0 callback/command 与 P1 `HK-07b` http/prompt；将 `MEM-06` 拆为 P0 删除/保留与 P1 `MEM-06b` 版本化导出，使 Requirement、Work Order 与 release gate 保持单一优先级 |

---

## 16. 下一步

1. 确认 `docs/architecture.md` / `docs/development/ssot.md` 中 D-01～D-13。
2. Sol XHigh 完成四消费者/API/Nexus capability/需求追踪的最终机器审计；一骏确认 D-01～D-13 后冻结 v1.8、架构和各 Item Contract/Behavior/Work Order。
3. 一骏明确授权开始开发且 Luna Max 可用后，从 ITEM-01/M2 纵向切片执行。
4. 任何 vendor-in 先更新 `docs/VENDOR.md` 的文件级清单、改造点和归属，不得依赖 Adeptify runtime/path package。
