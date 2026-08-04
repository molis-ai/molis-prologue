# Prologue 技术方案

| 字段 | 内容 |
|---|---|
| 状态 | Proposed，待开放决策确认后冻结 |
| 版本 | v0.4-draft |
| 日期 | 2026-08-04 |
| 设计目标 | 替换并优化 Adeptify SDK；同时成为独立第三方 App 可嵌入的无 UI Runtime |
| 产品范围 | [`requirements.md`](./requirements.md) |
| 交付控制 | [`development/ssot.md`](./development/ssot.md) |

## 1. 结论

Prologue 采用“一个公开 SDK facade + 领域内部分层 + 原生 Host 强边界”的架构：

- 对 App 只发布 `@prologue/sdk` 及少量稳定子路径，不复制 Adeptify 当前过宽的 public surface。
- 内部按 `domain → application → port → adapter` 组织；状态机和 Contract 与具体 Provider、Tauri、SQLite、UI 解耦。
- Model Call、Product Function 和 Agent 共用 Session、Operation、Attempt、ResultResource、事件、错误与恢复内核。
- 所有副作用共用一条 `prepare → policy → approval → execute → receipt/reconcile` 链路；Tool、MCP、Hook、Artifact mutation 不建立第二套执行语义。
- Host 最终强制 credential、网络、authorized root、文件、命令、加密存储和 OS sandbox。JS 策略只能收紧，不能冒充 OS 安全。
- Adeptify 是替换目标与主要行为基线；迁移按纵向闭环逐步切换，不做双写和生产双调用。CodePilot/Pi/qm 用来补足能力，不决定 Prologue 的产品边界。
- Flyleaf、Elsewhere、Collision、Pocket Museum 是发布级真实消费者，不只是 examples；它们共同要求 canonical SDK 支持 App-owned typed data、finite AI workflow、multimodal resource、跨 Session delivery 与可删除迁移兼容层。
- Nexus 虽然作为原生产品将退休，但它是重要 capability mine：可跨 App 的 Session/TaskBoard/Character/Plan/Intervention/Context/Result/Harvest/HITL/Host callback/privacy/usage/worker 行为必须逐项下沉或重塑，只有 UI/Shell/产品 Owner 被丢弃。
- SDK 对照 Vercel AI SDK/OpenAI Agents SDK/LangGraph/Mastra 保留短 bootstrap、typed schema、durable state 与 HITL，但 V1 是否暴露通用 graph DSL 仍由 D-12 决定；任何 middleware/callback/graph node 都不能绕过统一 Effect owner。

## 2. 系统上下文与信任边界

```mermaid
flowchart LR
    App["Consumer App<br/>UI / Prompt / product policy"]
    SDK["@prologue/sdk<br/>public facades"]
    Kernel["Runtime kernels<br/>domain + application"]
    Ports["Narrow ports<br/>Host / Provider / MCP / Clock"]
    Host["Native Host<br/>Keychain / storage / network / FS / process / sandbox"]
    External["Providers / MCP / public web / OS"]

    App --> SDK --> Kernel --> Ports --> Host --> External
    Host --> Ports --> Kernel --> SDK --> App
```

| 层 | 生产什么 | 消费什么 | 明确不做 |
|---|---|---|---|
| Consumer App | Prompt、UI、产品流程、自动响应策略、领域映射、AppData schema/migrator、App-owned adapters | 公开 snapshot、event、receipt、typed result | 读 secret、裸路径、Provider raw stream、Host/internal repository |
| Public facade | 稳定命令、查询、handle、错误、mock contract | Application services | 存储/网络实现、产品文案、任意 transport |
| Domain | entity、value object、纯状态机、不变量 | 纯输入和已验证事实 | I/O、clock/random 直取、Provider SDK |
| Application | 用例编排、事务边界、policy 求交、receipt | Domain + Ports | UI、协议差异、裸 SQL/路径 |
| Port | 最窄外部能力合同 | Domain/Application 需要的输入 | 通用万能 `invoke()`、泄漏底层对象 |
| Adapter/Host | Provider/协议/OS/存储实现 | Port contract | App 业务实体语义、静默降级 |

## 3. 仓库与发布结构

```text
prologue/
├── packages/sdk/                     # 唯一正式 TS 发布包 @prologue/sdk
│   ├── src/public/                   # root 与子路径 facade/type exports
│   ├── src/kernel/                   # identity/error/event/operation/resource
│   ├── src/model/                    # domain/application/ports/adapters
│   ├── src/session/
│   ├── src/app-data/                 # App-owned typed collections over safe storage
│   ├── src/function/
│   ├── src/agent/
│   ├── src/policy/
│   ├── src/tool/
│   ├── src/checkpoint/
│   ├── src/character/
│   ├── src/memory/
│   ├── src/skill/
│   ├── src/mcp/
│   ├── src/plugin/
│   ├── src/artifact/
│   ├── src/source/                   # P1 ContextSource ingestion/index/search/citation
│   ├── src/delivery/                 # same-App Session/Agent messages and handoff receipts
│   ├── src/data-source/              # P1 driver/query contracts and Tool adapter
│   ├── src/observability/
│   ├── src/host/tauri/               # 仅窄 JS bridge；无 secret
│   ├── src/testing/                  # 与生产 Contract 对等的 mock/fixture
│   └── src/composition/              # createRuntime 唯一装配根
├── crates/
│   ├── prologue-host-contract/       # Host protocol types/version/handshake
│   ├── prologue-host-tauri/          # Tauri commands 与 OS enforcement
│   ├── prologue-storage/             # CAS、journal、encrypted resource
│   ├── prologue-network/             # redirect/DNS/credential-safe transport
│   └── prologue-sandbox/             # platform-specific sandbox capability
├── packages/adeptify-compat/         # temporary migration package; never a sdk dependency
├── examples/
│   ├── minimal-model/
│   ├── minimal-agent/
│   ├── five-domains/
│   └── tauri-thin-shell/
└── docs/
```

发布的 TS entrypoint：

```text
@prologue/sdk
@prologue/sdk/model
@prologue/sdk/session
@prologue/sdk/function
@prologue/sdk/agent
@prologue/sdk/app-data
@prologue/sdk/character
@prologue/sdk/memory
@prologue/sdk/skill
@prologue/sdk/tool
@prologue/sdk/artifact
@prologue/sdk/mcp
@prologue/sdk/source
@prologue/sdk/delivery
@prologue/sdk/data-source
@prologue/sdk/host/tauri
@prologue/sdk/testing
```

内部目录不是 entrypoint。`package.json#exports`、API Report 与 architecture tests 同时阻止 deep import。Canonical runtime 只发布一个 `@prologue/sdk` npm 包，避免消费者处理十几个相互锁版本的包。`@prologue/adeptify-compat` 是唯一例外：它是有删除 Gate 的迁移期包，不得成为 SDK 或新 App 的依赖，版本与支持的 Adeptify API snapshot 明确绑定。

## 4. 依赖规则

同一领域内：

```text
public → application → domain
                    ↘ ports ← adapters/composition
```

跨领域只允许两种连接：

1. Application service 调用另一个领域的公开内部 use-case interface。
2. 通过 kernel 中的稳定 ref/event/receipt 交换事实。

禁止：

- Domain 导入 Adapter、Tauri、Node/Electron、Provider SDK 或另一个领域的 repository。
- App 或 public facade 直接访问 storage/Keychain/network/file/command port。
- Tool、MCP、Artifact Tool 各自实现审批、幂等、事件或恢复。
- Character/Skill 绑定保存可变实现对象；只保存精确版本 ref/snapshot fingerprint。

## 5. 共享运行内核

### 5.1 统一身份

所有 durable 对象必须带：

```ts
type ExactRef<K extends string> = Readonly<{
  kind: K;
  id: string;
  revision: number;
}>;

interface OwnerScope {
  appId: string;
  ownerSubjectId: string;
}
```

`OwnerScope` 的 wire 字段只允许 `appId + ownerSubjectId`；`principalId`、`subjectId` 和 `owner` public input 均不是 alias。`appId` 在 Runtime 创建后不可变，并参与 storage namespace、Keychain service、audit、permission 和 resource AAD。`createRuntime` 只接受 App identity、Host、adapter/module/policy 配置；`ownerSubjectId` 只能来自 Host authentication/handshake receipt。公共 API 不接受调用方伪造或覆盖 owner；application service 从当前 Runtime identity 与已验证 Session/Run ref 派生 `OwnerScope`，只有 internal Port/record 可以携带该值。

`ExactRef.kind` 使用 lower-kebab-case canonical vocabulary（例如 `mcp-server`、`permission-snapshot`、`network-endpoint`），不得在同一 wire contract 混用 underscore alias。兼容层可读旧 kind，但输出和 canonical API 一律归一化；owner/session 等安全身份只能由 Runtime 派生，不能由 public command 覆盖。

### 5.2 统一错误

```ts
interface PrologueErrorShape {
  code: string;                 // 稳定机器码
  category: "validation" | "policy" | "conflict" | "unavailable" |
            "provider" | "persistence" | "reconciliation" | "internal";
  retryable: boolean;
  recovery: "none" | "retry" | "resume" | "reauth" | "reconcile";
  safeContext?: Readonly<Record<string, string | number | boolean>>;
  causeRef?: string;            // 安全诊断 ref，不暴露 raw cause
}
```

Public API 统一 reject/throw `PrologueError`；业务失败不混入任意字符串。Provider raw error、secret、私有路径和正文只允许在 Host 内部受控证据中出现。

### 5.3 Operation / Attempt

Model Call、Product Function、Agent Run 和后台 Run 共用：

```text
Operation: prepared → running → completed | failed | cancelled | reconciliation_required
Attempt:   prepared → dispatched → receiving → committed | failed | cancelled | unknown
```

- Operation 是用户意图和幂等边界；Attempt 是一次可能计费/有副作用的尝试。
- retry 创建新 Attempt，不覆盖旧证据，不重用新的 resolution receipt。
- 已完成 typed Operation 可 replay 本地结果，不再次调用 Provider。
- `unknown` 只可进入 reconcile，默认不得自动创建新 Attempt。

### 5.4 Event stream

所有事件带 `operationId`、`attemptId?`、`sequence`、`cursor`、`occurredAt`、`type` 和有界安全 payload。订阅使用 cursor 恢复，不以 WebSocket 连接本身作为事实源。大内容只传 `ResultResourceRef`。

Adapter 遇到不能归一的来源事件时必须发出 `source_event_unknown`，保留来源类型、adapter ref 与受控 raw resource ref；不得静默丢弃。并行 Tool 的完成事件可按真实完成顺序流出，但写回模型 transcript 的 Tool Result 必须按原始 tool-call 顺序稳定。

## 6. Runtime 启动调用链

```text
createRuntime(options)
→ validate immutable app identity
→ Host.handshake(protocol range + capability manifest)
→ open app/owner namespace
→ validate/migrate schema versions
→ restore registries and exact snapshots
→ attach executable validators/hooks supplied by App
→ scan non-terminal Operations/Effects
→ classify each as resumable | terminal-local | reconciliation_required
→ RuntimeReady
```

启动不发 Provider 请求、不执行 Tool、不恢复一次性 grant、不自动重试不确定副作用、不静默切换 adapter/model。

## 7. Model 与 Product Function 调用链

```text
App input
→ Function/Input Contract validation
→ create Operation + Attempt(prepared)
→ exact Model resolution receipt
→ capability and budget preflight
→ Host reads opaque credential and injects auth
→ Provider Adapter builds canonical request
→ Host network policy checks every DNS/redirect hop
→ stream parser emits canonical events
→ output Contract + semantic validation
→ ResultResource commit + usage/cost receipt
→ terminal Operation + typed result
```

Provider Adapter 只做协议翻译、能力声明、stream/error/usage 归一，不持有 Prompt、Credential、App store 或产品对象。Structured output 明确为 `native_required | validated_json`；不允许从 required 静默降级到 prompt-only JSON。

每次调用还必须生成 Capability Truth Receipt，记录 requested/effective runtime、provider、adapter、model、capability 状态与拒绝/降级原因。状态至少区分 `executable | perception_only | unavailable | undetermined`；显式选择不可用时 fail closed，不能暗换 Runtime 或 Provider。每个执行 adapter 单独保存 opaque resume ref，并绑定会影响恢复的 provider/model/MCP/config fingerprint，只失效对应 adapter 的 ref。

## 8. Agent 调用链

```text
agent.start(StartInput)
→ freeze Character/Skill/Tool/MCP/Model exact snapshots
→ intersect Runtime defaults × Character × StartInput × Host capabilities
→ load scoped instructions/rules/ignore
→ build bounded ContextPack
→ create Session Run + TaskBoard root + budget
→ model turn
→ normalize text/reasoning/tool events
→ Tool scheduler
→ effect pipeline / PendingInput / DecisionGate
→ observations + ResultResource refs
→ continue loop or compact
→ terminal receipt + completion evidence
```

Plan mode、Ask mode、Debug mode不是 Prompt 提示，而是有效 Tool/Permission/Sandbox profile。`plan → build` 必须持久化 Exit Plan approval；批准前写文件、命令和 Tool/Host 网络副作用调用为零。用于产生 Plan 的 Provider transport 仍可由 ITEM-03 在模型网络策略下发起，但它不会给 Agent 暴露任意 network Tool。


Subagent 获得独立上下文、TaskBoard assignment、精确 Character/model、父权限的真子集和独立预算。父 Agent 只接收有界 summary、structured result、evidence 与 resource refs，不接收原始子对话。所有子 Agent permission/tool/result 事件同时带 parent session、agentRunId、childSessionId、agent identity 与 requested/effective model，避免并发串台或执行者冒充。

## 9. 副作用、审批与恢复

所有 Tool、MCP Tool、command Hook、Artifact mutation 使用同一 Effect Ledger：

```mermaid
stateDiagram-v2
    [*] --> prepared
    prepared --> denied: hard rule / policy deny
    prepared --> awaiting_approval: policy asks
    prepared --> authorized: policy allows
    awaiting_approval --> authorized: one-shot approval
    awaiting_approval --> denied: deny / expiry
    authorized --> dispatching: persist dispatch fence
    dispatching --> succeeded: durable receipt
    dispatching --> failed: proven no/known effect
    dispatching --> reconciliation_required: crash or unknown outcome
    succeeded --> [*]
    failed --> [*]
    denied --> [*]
```

Effect identity 绑定 `owner + session + operation + capability + exact implementation ref + canonical input hash + permission snapshot hash`。Approval 只允许消费一次，输入被 Hook 改写后必须重新计算并复验。

Tool manifest 不使用单一 `sideEffect: boolean`，而使用 `safe_read | mutating_local | mutating_external | user_visible_effect | unknown`；`unknown` 默认 ask。Approval transport 还必须绑定 expiry、single-use nonce 和响应通道真实性，且跨进程重启仍能验证。

自动恢复规则：

| 崩溃点 | 恢复行为 |
|---|---|
| `prepared` / `awaiting_approval` | 可恢复等待或安全取消 |
| `authorized` 且未进入 dispatch fence | grant 失效；重新求值/审批 |
| `dispatching` 无 durable receipt | `reconciliation_required`；不自动重放 |
| Host 能按幂等键证明已有 receipt | 读取并提交已有 receipt |
| `succeeded/failed/denied` | 本地 replay，绝不再次执行 |

## 10. Sandbox、Policy 与 authorized root

最终决策为以下交集：

```text
Host physical capability
∩ sandbox mode
∩ managed/user/project/runtime rules
∩ Character/Skill/Subagent capability island
∩ StartInput allow/deny override
∩ hard deny command/network/path rules
```

- Sandbox：`read_only | workspace_write | danger_full_access`。
- Approval：`untrusted | on_request | never`。
- Security posture 是命名 preset，只展开为上述两轴和规则，不能成为第三套并行策略。
- 求值优先级固定为 `hard deny → deny → ask → allow → default deny`；更具体 allow 不能覆盖 deny。
- `never` 表示不弹审批，不表示越权：越界调用仍 deny。
- authorized root 在 JS/App 中只暴露 opaque ref。Symlink、canonicalization、敏感目录、redirect/DNS 和 command argv 验证由 Host 每次执行时复验。
- P0 每个文件 mutation 必须在 commit 前绑定同 owner/session/root/proposal 的 before-mutation checkpoint；Checkpoint 创建失败或失效时写入 fail closed。多文件变更不暗示跨文件原子性，外部网络/命令副作用永远不可 rewind。

## 11. 存储与资源

Host 对 Runtime 提供窄存储能力：`get/list/commit(expectedVersion)`、append journal、encrypted blob/resource 和 lease；不提供裸 SQL 或任意路径。

```ts
interface EntityEnvelope<T> {
  schemaVersion: number;
  revision: number;
  owner: OwnerScope;
  createdAt: string;
  updatedAt: string;
  value: T;
  integrity: string;
}
```

- Registry/entity 使用 CAS snapshot；Operation/Effect/Audit 使用 atomic append journal + checksum + checkpoint snapshot；尾部 torn record 可隔离/修复，不得因一行损坏令整份 Session 永久不可读。
- ResultResource 分块、加密、可 range read，含 lineage、retention、expiry、orphan 与 purge ledger。
- Purge 先销毁/撤销内容密钥，再清理密文；Keychain unavailable 不得被解释为“没有 key”。
- 多窗口/Worker 写入必须使用 CAS/lease；文件写使用 root/path mutation queue。

### 11.1 AppData：给产品对象的安全持久化面

Host Storage Port 仍是内部边界；App 不得到裸 repository。`runtime.appData` 在其上提供注册过 schema 的 typed collection：

```text
App collection definition + executable validator/migrator
→ register exact collection revision
→ canonical command validation
→ optional SecureContent write/inspect receipt
→ atomic header + content-reference mutation
→ CAS/journal commit
→ immutable AppData snapshot/receipt
```

- collection 必须声明 `collectionId`、schema/version、data class、limits、validator 和 migration chain。
- `metadata` 只保存可安全查询字段；`secure_content` 正文只通过 opaque ref 关联。App 不能用“自定义字段”绕过 secret/正文限制。
- Atomic batch 最多操作有界 collection/mutation 数，并绑定一个 operation id；部分失败必须整体回滚或进入明确 reconciliation，不能返回模糊成功。
- AppData 支持 typed CRUD、stable list/cursor、CAS、atomic batch、export/import/purge，但不暴露 SQL、DB 路径、加密 key 或 Host transaction。
- Runtime 启动时先验证 collection compatibility，再开放消费者 facade。未知较新 schema fail closed；坏记录隔离到 collection/record，不令整个 App 无法启动。
- Elsewhere 的 Journey header/body、Flyleaf 的 Project/Document/Thread 投影、Collision 的 Preference、Pocket Museum 的 source index 都通过 App-owned repository 使用本合同；这些产品实体不进入 Prologue Domain。

### 11.2 Session Delivery

单 App 内的 Session/Agent 协作使用 durable delivery service，而不是互相修改 transcript 或 TaskBoard：

```text
source Session
→ enqueue typed envelope(exact recipient, correlation, TTL, hop, resource refs)
→ durable queued receipt
→ recipient accept | reject | expire
→ optional correlated response
→ delivery event
→ TaskBoard/App projection reads the same receipt
```

`delivered`、`accepted`、`responded`、`completed` 是不同事实。重启恢复 receipt；dispatch 是否成功不确定时不得自动重发。P0 只支持同 `appId + ownerSubjectId` 内投递，跨 App、多人和远程 transport 留在 P2 port。

### 11.3 DataSource / Query（P1）

DataSource 是 App/plugin 提供 driver、Prologue 提供安全执行合同的扩展面。SDK 不内置产品 Data 模型，也不把自己的 SQLite 暴露为数据源。

- schema inspect 和 query 都是 Operation，有 capability truth、deadline、cancel、cursor/backpressure、row/column/byte limits。
- read query 默认只读且参数化；mutation query 必须进入统一 Effect Ledger 和 approval。
- driver credential 只由 Host 注入，错误/事件不泄露 connection string、SQL engine raw stack 或数据正文。
- 大结果、schema snapshot 与 provenance 进入 ResultResource；Agent Tool adapter 只消费安全摘要/ref。
- Flyleaf 的 Data/SQL Surface 由 Flyleaf 拥有；Prologue 只提供 driver/query/receipt/Tool 机制。

### 11.4 ContextSource（P1）

`ContextSource` 处理“把本地文件、文件夹、网页或 connector 内容安全变成可搜索、可引用的模型上下文”；它不是 DataSource query driver，也不是 App 的 Source/Knowledge 产品对象。

```text
App/product Source intent
→ Source provider + opaque Host/connector authorization
→ bounded ingest Operation
→ versioned chunk/index manifest
→ search/summary/citation receipt
→ exact ContextPack binding
→ Provider dispatch preflight revalidates revision/grant
```

- local file/folder 只接受 Host opaque refs；raw path、grant、正文不进入公共事件、Tool metadata 或 AppData header。
- web intake 复用统一 URL/redirect/DNS/MIME/bytes Policy，默认 one-shot，不自动订阅或刷新。
- 新 revision 只有在全部 chunk/index 和 manifest 校验后原子切换；失败继续读取旧 ready revision，不能让半成品成为 current。
- search cursor 绑定 actor、query、filter、source revision 和 index scope；citation 固定 source/chunk exact refs，stale/revoked 在模型 dispatch 前拒绝。
- App 可以把产品 Source 元数据放在 AppData，把正文放在 ResultResource；Prologue 不接管 Flyleaf Source、Pocket Museum Exhibit 或 Nexus Source DTO 生命周期。

### 11.5 P2 扩展 Ports：External Agent、Destination 与 Sync

Nexus 的 Local Agent、Destination 与 Sync 不是因为原生产品退役就删除，而是降为 **P2 internal/testing-only Contract**。ITEM-26 是 connector/transport port 的唯一 owner；V1 public facade、package export 和 production composition 不暴露这些能力，未装配时必须返回结构化 `P2_CAPABILITY_UNAVAILABLE` 且外部副作用为 0。P2 port 不能获得 App repository、Host credential 明文、裸路径或完整 transcript。

**External / Local Agent connector** 的调用链固定为：

```text
parent Run + exact assignment + frozen permission ceiling
→ ITEM-17 prepare external delegation
→ ITEM-26 negotiate connector/agent capability + verify endpoint attestation
→ prepare/commit narrowed per-capability grant
→ canonical Effect dispatch
→ status/reconcile external attempt
→ ITEM-17 bounded SubagentResultEnvelope + evidence/gap refs
```

- ITEM-17 只拥有编排、parent/child isolation、result envelope 与 synthesis；ITEM-26 只拥有 connector/session/grant/remote attempt protocol，双方都不能建立第二个 Agent、Event 或 Task owner。
- 有效权限必须满足 `externalGranted ⊆ childRequested ⊆ parentFrozen ∩ Host ∩ Policy`。连接或调用结果不确定时进入 `reconciliation-required`，worker 不得 reclaim 后自动重放。
- Nexus 的本地模型/Agent 选择 UI、面板和产品 session DTO 留在 App；negotiate、attestation、grant、cancel、collect、bounded result 与恢复语义下沉 SDK。

**Destination / OutboundEffect** 的调用链固定为：

```text
typed destination address ref + safe payload/resource ref
→ ITEM-24 privacy classification/redaction
→ ITEM-26 destination capability/address validation + prepare intent
→ ITEM-10/12 approval and canonical Effect grant
→ outbound adapter dispatch
→ provider status/reconcile receipt
```

- Destination 只接受版本化 kind、opaque address ref、typed template 与有界 payload/ref；不接受 raw URL、token 或 arbitrary protocol body。
- `dispatch` 是 `user_visible_effect | mutating_external`，未知结果不得自动重发；cancel 不能伪称已送达内容被撤回。
- ITEM-25 `NotificationPort` 只负责本地 App callback。远程 email/message/webhook 必须显式适配 ITEM-26，不能从本地通知暗中升级为外部效果。

**Remote Sync** 的调用链固定为：

```text
ITEM-04 immutable redacted/encrypted projection
→ ITEM-26 preparePush/push/status/reconcile

ITEM-26 pull
→ content-addressed staging + digest/schema/owner/base validation
→ ITEM-04 verified import use-case
→ canonical local journal append receipt
```

- ITEM-04 始终是 local Session/Event/Resource journal 的唯一 writer；Sync adapter 不能直接写 repository、复刻原 sequence 或创建第二 local truth。
- pull/import 或 push 的结果不确定时只根据 exact receipt/status 对账，不自动重复网络或 journal 写入。未装配 Sync 时，本地 history/replay/export 必须完整可用且 network=0。
- 账号、设备设置、协作 UI、冲突呈现和产品 sync DTO 归 App；协议握手、device/attestation、cursor/base revision、conflict set、effect receipt 与恢复语义下沉 SDK。

这些 P2 Contract 只冻结未来可实现边界和 conformance fake。任何 production adapter、真实远程 identity/credential/data-residency/billing 或 V1 public entrypoint 都必须另立 Item、威胁模型和发布决策；不得用 test fake 或 Nexus 旧实现冒充已交付能力。

## 12. 公共 API 形态

```ts
const runtime = await createRuntime({
  app: { id, version, dataCompatibilityVersion },
  host: createTauriHost(),
  providers: [openAIAdapter(), anthropicAdapter()],
  modules: { agent: true, character: true, memory: true },
  policies: { defaultProfile: "safe_workspace" },
});

runtime.models
runtime.credentials
runtime.modelCalls
runtime.sessions
runtime.operations
runtime.resultResources
runtime.appData
runtime.contracts
runtime.functions
runtime.agent
runtime.characters
runtime.memory
runtime.skills
runtime.tools
runtime.mcp
runtime.artifacts
runtime.sources
runtime.deliveries
runtime.dataSources
runtime.permissions
runtime.hooks
runtime.plugins
runtime.diagnostics
runtime.shutdown()
```

公共命令统一规则：

- create/start：`idempotencyKey` 必填。
- update/delete/confirm：`expectedRevision` 或 prepare receipt 必填。
- get/execute/bind：使用 exact ref；不接受 silent latest。
- list/query：稳定排序 + opaque cursor + 有界 limit。
- 长操作返回 `OperationHandle<T>`；CRUD 返回 immutable snapshot/receipt。
- 每个 facade 必须有同合同 mock；Mock 不能声称具备未注入的 Host capability。

具体签名在各 Item `contract.md` 冻结并进入生成式 API Report；本文件不复制完整接口表。

## 13. 五域与写入 owner

| 域 | 唯一写入 owner | Agent 如何使用 | 关键边界 |
|---|---|---|---|
| Character | Character application service | TaskBoard assignment / exact snapshot | 可关闭；默认 executor 不伪造 Character |
| Memory | Memory application service | query → safe injection；显式 write policy | 默认不从对话静默写长期记忆 |
| Skill | Skill registry + invocation service | INLINE 或 FORK | Skill 权限只收紧；accept 前复验 hash |
| Tool | Tool registry + Effect pipeline | canonical tool call | 自定义/内置/MCP 共用审批与 receipt |
| Artifact | Artifact application service | Artifact domain tools 调同一 owner | Admin 与 Agent Tool 不形成双写通道 |

Plugin 是 Skills、MCP refs、Hooks 和默认权限声明的本地打包/安装单元，不拥有独立执行权限。启用时计算有效权限并显式扩展信任边界。

## 14. Adeptify 替换路径

目标是行为迁移，不是机械复制全部 API。当前 Adeptify `@adeptify/client-core` API Report 有 442 个导出位置、289 个不同名称；root 与 `model-runtime` 存在大量重复。Prologue 先从真实消费者反推最小 facade，详见 [`migration/adeptify-api-inventory.md`](./migration/adeptify-api-inventory.md)。

```text
Adeptify public API/consumer inventory
→ 按 Prologue Contract 建行为 fixture
→ 选择一个纵向闭环
→ vendor-in 最小实现或重新实现
→ Prologue clean consumer 通过
→ Adeptify consumer 加迁移 adapter
→ 录制 fixture/显式测试账号验证
→ 单写、单调用切到 Prologue
→ 删除该切片的旧 owner/adapter
→ 下一个切片
```

迁移顺序：

1. Runtime/Host handshake + Model/Credential。
2. Session/Operation/ResultResource + Product Function。
3. Agent/TaskBoard/HITL/Tool authorized-root。
4. Policy/Sandbox/Instructions/Checkpoint/Subagent。
5. Character/Memory/Skill/MCP/Plugin。
6. Artifact/Intake/Harvest。
7. 全量 consumer、包与发布替换。

禁止生产双请求、双写 Session/Artifact、把 Adeptify path package 当依赖、或在 Prologue canonical API 中保留产品专属对象。迁移 adapter 应位于 Adeptify consumer 边界并最终删除；提供有界、可删除的 compat package，但不承诺 442 个符号的永久 drop-in。

### 14.1 四个真实消费者不是同一类 App

| Consumer | 必须保持的 Prologue 能力 | 必须留在 App | 关键迁移 Gate |
|---|---|---|---|
| Elsewhere | Model/Credential、Atomic AppData + SecureContent、Contract/Product Function、Session/Operation、privacy cleanup | Journey、有限四段流程、Prompt、安全文案、export/revisit | 五个 finite Functions、save/delete crash windows、no plaintext、restart replay |
| Pocket Museum | multipart/large ResultResource、preview lineage、Function、generation CAS、key-first purge | Exhibition/Exhibit、curatorial validator、确认/编辑 | 8–30 sources、resource limits、late CAS conflict、restart/export/delete |
| Collision | public web、App Tool/finite Skill/MCP、Preference compatibility、Effect/HITL、Resource lineage | Product Concept/Creative Seed、有限顺序、keep/discard 含义 | capability snapshot drift、approval/reconcile、multimodal lineage、typed candidate replay |
| Flyleaf | AppData、Function、Source/Change/Command primitives、Thread/Run facts、Delivery、Task/Agent、DataSource port | Project/Document/Source/Change/Task/Knowledge/Artifact 产品生命周期、Working Laboratory UI | SDK adapter-only cutover、真实 Tauri、late-result isolation、M3/M4/M5/M8 gates |

一个消费者通过不能替代另外三个。每个 consumer 都必须使用 packed public artifacts 做 compile/behavior conformance，并在其真实 Host 范围单独验收。

### 14.2 Nexus capability mining

Nexus 的处理单位是 capability，不是目录。每项先固定源码、tests、消费方和现状，再选择：

- `vendor`：行为和 owner 本身属于通用 Runtime，可最小复制后重构；
- `reshape`：能力通用，但 API/状态混有 Nexus 产品语义，先提取纯 Contract；
- `app-owned`：机制可由 Prologue 支持，产品对象和生命周期留在 Flyleaf/其他 App；
- `drop`：纯 UI、Shell、Deck、route、文案或无真实 owner 的 stub。

必须审计的能力族至少包括 Session/continuation、Character、Plan、Intervention、Tool/Skill、approval、events/recovery、Result actions/Branch、TaskBoard/assignment/synthesis、cross-Session delivery、model diagnostics、ContextPack、references、ResultResource、history/replay、Harvest、Host callback/writeback、pending input/repair、Local Agent、privacy/usage 和 worker lifecycle。`drop Nexus product` 不等于 `drop these capabilities`。

每个 `NX-*` 必须按同一条“能力下沉”算法拆解，禁止按原目录或原页面整体处置：

1. 先写清用户可观察行为、durable fact、安全/恢复不变量和真实 source/test evidence。
2. 剥离 React 组件、Shell composition、路由、主题、文案、快捷键与产品 view-model；这些不是 SDK Contract。
3. 判断剥离后是否仍存在跨 App 可复用的状态机、协议、查询、effect、恢复或 Host 边界。存在则必须进入 `vendor` 或 `reshape` 评估，不能因为原 UI 被删而 `drop`。
4. 产品对象/锚点/工作流留在 App 时，SDK 只拥有 typed port、opaque ref、receipt 或 AppData 机制，feature disposition 为 `app-owned`，并同时写出 SDK mechanism owner 与 excluded product owner。
5. 只有剥离后不剩通用行为的纯展示/导航/文案，或已证明无真实 owner 的 stub，才允许 `drop`。`drop` 条目也必须有 negative package/import evidence。

下沉后的唯一调用链固定为：`App UI/product state → App adapter → @prologue/sdk public facade → application service/state machine → Port → Host/Provider/connector adapter → canonical receipt/event`。Nexus Shell、view-model 或产品 repository 不能被搬进这条链；反过来，App 也不能绕过 public facade 直接取得 repository、secret、裸路径或 transport。

封闭盘点基线是固定 source revision 的 7 个 foundations（不计入 feature 总数）与 248 个 exact `NX-*` feature ID。清单原始池为 195 个本期 + 53 个 N/A；latest-code/scope 核实后的当前源状态为 187 个本期 + 61 个 N/A。Nexus 自己的本期/N/A 状态只作证据，不能直接替代 Prologue 的优先级和 disposition。family-level source/disposition/target/evidence 写入 [`migration/nexus-capability-manifest.yaml`](./migration/nexus-capability-manifest.yaml)，248 项逐 ID 索引写入 `migration/nexus-feature-disposition.yaml`；任何缺失、重复或仅用 prefix/range 代替都使 MIG-07 fail closed。调用链说明在 [`migration/consumer-migration.md`](./migration/consumer-migration.md)，候选 vendor 边界在 [`migration/vendor-slices.md`](./migration/vendor-slices.md)。这些文件只记录设计证据，实际复制仍必须先在 `VENDOR.md` 登记精确文件。

### 14.3 临时兼容包

`@prologue/adeptify-compat` 只服务迁移：

- 每个 export 绑定 Adeptify exact source snapshot、真实 consumer 和 canonical Prologue owner；
- 兼容层只做参数/错误/ref 投影，不拥有存储、Provider transport、Effect 或产品状态；
- 不能放宽 Prologue policy、secret、recovery 和 exact-ref 语义来模仿旧行为；
- 新 App 禁止依赖；旧 consumer 切片迁完且生产 import 为零后删除对应 export；
- 兼容包整体删除条件是四消费者迁移完成、Nexus capability manifest 全部关闭、零生产 import 和旧数据回滚窗口通过。

## 15. 参考实现策略

| 来源 | 用途 | 复制策略 |
|---|---|---|
| Adeptify | 主行为基线；Model/Session/Operation/TaskBoard/五域/Host | 作者已授权；按 Item 最小 vendor-in，逐文件登记并去品牌/产品依赖 |
| CodePilot | runtime adapter、permission、checkpoint、provider catalog、产品实战场景 | BUSL-1.1，仅行为与架构参考，禁止复制实现 |
| Pi | Provider/agent loop、七件套、mutation queue、compaction、skill discovery | MIT；优先重写，复制时保留 notice |
| qm | posture/command policy、harness、worker/cron、sandbox 分层 | MIT；V1 只借鉴单用户引擎部分 |
| 官方 Codex/Claude/OpenCode/MCP 文档 | 当前行为与协议 | 只转化为 Contract/Behavior，不复制产品壳 |

来源 commit、许可证和文件级处置在实现前写入 `docs/VENDOR.md`。

## 16. 质量与发布门

每个 P0 requirement 必须映射到 Item、Contract、Behavior、原子 Work Order 和自动化证据。Work Order 使用 [`development/work-order-schema.md`](./development/work-order-schema.md)，每个 revision 绑定 source digest、唯一写入范围、exact validation argv、失败处置和 Evidence Manifest；实现模型不能自行修改 public/port Contract、状态机、安全或恢复语义。统一门禁：

- TypeScript strict、lint、单元与状态机分支测试。
- Public API Report / breaking-change review / package exports 检查。
- Runtime 与 Mock contract parity。
- Provider request/response/stream/error/usage fixtures。
- Host contract、credential secrecy、redirect/DNS、path/symlink、command argv 测试。
- crash-window、idempotency、CAS、lease、mutation queue 和 reconciliation 测试。
- clean tarball consumer、Tauri thin shell、Adeptify migration consumer。
- 包内容无 `@adeptify/*` runtime dependency、产品 UI、secret、测试垃圾、deep import 与未登记来源。

## 17. 待确认后冻结的决策

| ID | 问题 | 推荐默认 |
|---|---|---|
| D-01 | Prologue 是否需要与 `@adeptify/client-core` 签名级 drop-in 兼容？ | 不做永久全量 drop-in；提供按真实消费者调用族生成、可逐 export 删除的 `@prologue/adeptify-compat` |
| D-02 | 首个正式 Host 的 OS 范围？ | Tauri 2，先 macOS；Contract 同时锁定 Windows/Linux 可实现性 |
| D-03 | npm 包名/发布范围？ | `@prologue/sdk`，先 private/internal RC，再决定 public registry |
| D-04 | Prologue 与 vendor-in Adeptify 代码的授权/发布许可证？ | **已确认**作者授权复制、修改、再发布；当前 private/proprietary RC，公开许可证另行评审 |
| D-05 | V1 Artifact 类型 | 核心注册表 + Goal/Task/Knowledge/Material/Note；其他类型作为后续套件 |
| D-06 | Headless Host 是否提前到 V1 | 保持 P1；P0 用 Mock + Tauri 证明，避免两套 Host 同时拖慢主链 |
| D-07 | P0 Provider 集合 | OpenAI、Anthropic、通用 OpenAI-compatible；DeepSeek 至少有独立 fixture |
| D-08 | P0 命令模型 | Host 只允许 executable + argv；任意 shell 延后到有真实 sandbox 的 profile |
| D-09 | P0 sandbox 的真实保证 | macOS OS/process enforcement + authorized root + no network；软规则不得称 sandbox |
| D-10 | P0 多 Character/Subagent 并发 | P0 保证 Board、权限岛、独立上下文，可串行；同工程真并行为 P1 |
| D-11 | 1.0 是否要求所有 P0 | 是；纵向 alpha 可提前发布，但 1.0 不静默缩减 P0 |
| D-12 | V1 是否内置通用 durable workflow graph DSL | 不内置；finite workflow 的状态机/顺序归 App，SDK 复用 Function、Agent、Operation、Checkpoint、AppData；未来 graph DSL 独立评估 |
| D-13 | Collision 的 official-SDK in-memory MCP 如何下沉 | 保留为受信任的 process-local attachment：公开配置只持 exact descriptor ref/fingerprint；callback/object 仅在 Runtime composition 期挂接，统一经过 Tool broker/Policy/Approval/Effect；禁止 Plugin attach、对象持久化、stdio/HTTP 静默 fallback 与 unknown 自动重放 |
