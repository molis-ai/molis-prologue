# Prologue 技术方案

| 字段 | 内容 |
|---|---|
| 状态 | Frozen design baseline；D-01～D-24 已全部确认 |
| 版本 | v0.8 |
| 日期 | 2026-08-16 |
| 设计目标 | 替换并优化 Adeptify SDK；同时成为独立第三方 App 可嵌入的无 UI Runtime |
| 产品范围 | [`requirements.md`](./requirements.md) |
| 交付控制 | [`ITEM-01 roadmap.md`](../items/ITEM-01-repository-governance/roadmap.md) |

## 1. 结论

Prologue 采用“一个公开 SDK facade + 领域内部分层 + 原生 Host 强边界”的架构：

- 对 App 只发布 `@prologue/sdk` 及少量稳定子路径，不复制 Adeptify 当前过宽的 public surface。
- 内部按 `domain → application → port → adapter` 组织；状态机和 Contract 与具体 Provider、Tauri、SQLite、UI 解耦。
- Model Call、Product Function 和 Agent 共用 Session、Operation、Attempt、ResultResource、事件、错误与恢复内核。
- 所有副作用共用一条 `prepare → policy → approval → execute → receipt/reconcile` 链路；Tool、MCP、Hook、Artifact mutation 不建立第二套执行语义。
- Host 最终强制 credential、网络、authorized root、文件、命令、加密存储和 OS sandbox。JS 策略只能收紧，不能冒充 OS 安全。
- Adeptify 是替换目标与主要行为基线；迁移按纵向闭环逐步切换，不做双写和生产双调用。CodePilot、Pi v2、Apache Maka、qm 用来补足能力，不决定 Prologue 的产品边界。
- Flyleaf、Elsewhere、Collision、Pocket Museum 是发布级真实消费者，不只是 examples；它们共同要求 canonical SDK 支持 App-owned typed data、finite AI workflow、multimodal resource、跨 Session delivery 与可删除迁移兼容层。
- Nexus 虽然作为原生产品将退休，但它是重要 capability mine：可跨 App 的 Session/TaskBoard/Character/Plan/Intervention/Context/Result/Harvest/HITL/Host callback/privacy/usage/worker 行为必须逐项下沉或重塑，只有 UI/Shell/产品 Owner 被丢弃。
- SDK 对照 Vercel AI SDK/OpenAI Agents SDK/LangGraph/Mastra 保留短 bootstrap、typed schema、durable state 与 HITL，但 V1 是否暴露通用 graph DSL 仍由 D-12 决定；任何 middleware/callback/graph node 都不能绕过统一 Effect owner。
- Runtime 1.0 用 exact Core Profile 先闭合安全内核与编码 Agent 内核；完整 P0 能力矩阵另由 M9 闭合，两套 Gate 都直接读取当前文档、代码、自动化测试与 CI/消费者审计，不生成独立 trace/evidence manifest。
- 执行流程由可版本化 strategy slots 组成，SDK 内置 `standard` 预设；Effect/Policy/Host/Operation-Attempt/`Pending`/单写 owner/`system-tooling` 是硬边界，不是策略槽。
- Browser 与 Desktop/Computer Use 作为 P0 UI-control 系统 Tool 下沉，共用 observe/action/receipt 合同和同一 Effect 链；用户界面、编辑器和远程执行位置仍归 App/Host adapter。
- Prologue 只负责“AI 怎么干活”：原生 Runtime、安全、执行事实、Harness 与外部 adapter；App Plugin 拥有产品对象和唯一写入，Flyleaf 拥有用户理解、直接操作、审阅和恢复这些工作的应用交互 Runtime。三者不共享业务状态机。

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
│   ├── src/goal/                     # future Goal protocol core/adapters；不与 TaskBoard 共用写 owner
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
│   ├── src/ui-control/               # P0 browser/desktop observe-action contract + adapters
│   ├── src/observability/
│   ├── src/host/tauri/               # 仅窄 JS bridge；无 secret
│   ├── src/testing/                  # 与生产 Contract 对等的 mock/fixture
│   └── src/composition/              # createRuntime 唯一装配根
├── crates/
│   ├── Cargo.toml / Cargo.lock       # Rust workspace/lock；Tauri-capable npm cut映射到native/
│   ├── prologue-host-contract/       # Host protocol types/version/handshake
│   ├── prologue-host-tauri/          # Tauri plugin、generated command ACL 与 OS enforcement
│   ├── prologue-storage/             # CAS、journal、encrypted resource；opaque StorageTransactionHandle 是 ITEM-02 的 BEGIN IMMEDIATE / read-snapshot attach 缝；ITEM-04 leftover `Item04Storage::attach` 只消费该 handle 并闸 `item04-storage-v1` schema，不是 Session ledger，不向 JS 暴露 SQL/path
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
@prologue/sdk/plugin
@prologue/sdk/hooks
@prologue/sdk/permissions
@prologue/sdk/ui-control
@prologue/sdk/host/tauri
@prologue/sdk/testing
```

内部目录不是 entrypoint。`package.json#exports`、API Report 与 architecture tests 同时阻止 deep import。Canonical runtime 只发布一个 `@prologue/sdk` npm 包，避免消费者处理十几个相互锁版本的包。`@prologue/adeptify-compat` 是唯一例外：它是有删除 Gate 的迁移期包，不得成为 SDK 或新 App 的依赖，版本与支持的 Adeptify API snapshot 明确绑定。

### 3.1 Module core package boundary

Canonical module 只由 requirements 与本架构声明；Runtime module registry 只能登记和投影这些模块，不能反向定义产品范围。每个进入当前正向实现范围、已装配或公开声称可用的 module，都在 `packages/sdk` 内拥有一个明确的内部 core package boundary：

```text
src/<module>/
├── core/
│   ├── domain/          # entity、value object、纯状态机与不变量
│   ├── application/     # 最小生产 use case 与事务边界
│   ├── ports/           # core 真正需要的窄外部合同
│   └── index.ts         # 模块内部稳定 core surface
├── extensions/<name>/   # 可选横向能力，只经已冻结 seam 挂接
├── adapters/<name>/     # owner Port 的协议/平台实现
├── public/              # consumer facade 投影
└── testing/             # module fixture、double 与 conformance
```

这是内部 package boundary，不是每个模块一个 npm 包，也不要求为未使用类别创建空目录、空 barrel 或单层 wrapper。现有 `domain/application/ports` 平铺目录按主链路和 Work Order just-in-time 迁入 `core/`；迁移前后 public Contract、状态机、wire、owner 与恢复行为必须相同。未来 P1/P2 module 可以只冻结 owner/core boundary并稳定 unavailable，不提前生成实现文件。

依赖方向固定为：module core可依赖Kernel稳定原语；跨领域调用只经owner module冻结的internal use-case interface，或交换Kernel稳定ref/event/receipt。Adapter实现owner Port；extension只能经owner已冻结的Contract、use-case、Port、Strategy或attachment seam，由唯一`src/composition/`根注册。core不得import可选extension、adapter、public、testing或composition；extension不得复制core状态、另建写owner或绕过Effect/Policy/Receipt。

Kernel、Host、Storage、Composition、Testing与Observability是跨模块平台包，不自动成为public module。Kernel core只保存稳定共享原语，包括由ITEM-02唯一拥有、Host与module core共同消费且runtime-zero的`SecretIngress` type；Host core保存协议/capability与最终安全边界；Storage保存CAS/journal/lease/migration primitives；Composition是唯一registry/resolution/attachment根；Testing保存确定性Harness；Observability只消费安全事实并投影。平台包不得反向依赖feature实现或演化为万能shared层。纯Host/Provider/协议adapter实现既有Port，不为adapter伪造新的Domain core。

`ExactRef<K>` declaration、canonical closed object/byte decode和canonical bytes属于Kernel稳定ref原语；各领域只能在该decode结果上做自己的错误映射，不得新增grammar/byte parser或让Kernel反向依赖Admin。R-C按模块迁移当前历史内嵌object reader：在对应module-local core WO accepted前，它们是明确架构债务而不是第二canonical owner；任何单刀不得把未触及reader宣称清零。Admin是ITEM-06拥有的共享管理能力，后续以独立`src/admin/core`组织，但它不新增RuntimeModuleId、不自动成为public或可启停产品module。

Admin迁移不得把current `kernel/admin`的隐式Kernel特权改写成新的cross-domain core许可。foreign core/domain只消费本域domain DTO或Kernel；foreign core/ports只以本域DTO/Kernel stable type声明窄边界；foreign core/application通过该Port调用local registration adapter，adapter映射Admin internal use-case，composition只负责构造和注入。Admin core再通过Admin-owned narrow Port连接Host/Storage/Clock/attachment adapter。Phase A先让foreign core/domain/application/ports与module-owned testing的旧Admin import清零，仅允许各WO冻结的adapter/registration/composition importer和两份Admin-owned global conformance/fixture暂时连接唯一旧owner；Phase B原子改写这些边并用AST/import-resolution gate证明旧路径和双owner为0。未闭合consumer集合前Admin物理移动保持blocked，不允许scanner exemption、旧路径re-export壳或新旧双owner。由于consumer detachment同时属于对应module的core整理，R-C Admin dependency inversion可与R-D/R-E的module-local边界切片合并验收，但产品功能不得越过M2/M3 Gate提前横向扩张。

Module Kit是现有事实源的交付投影，不是新manifest或状态库。适用项从对应Item Contract/Behavior和当前Gate派生，至少回答core owner、依赖/Host capability、attachment与unavailable、public surface、durable state/migration owner、Testing parity和指定consumer。成熟度`designed → internal_implemented → composed → public → consumer_proven`只从文档、代码、composition、API Report、安装包和消费者结果派生；较低证据不得宣称较高阶段。

新的物理workspace package只有在独立平台依赖、权限边界、发布节奏或第三方分发价值已经成立时才能建立，并需先完成architecture/API/release review。单纯文件数量、目录对称或“可能复用”不是拆包理由。

### 3.2 R-F current production ownership projection

本节的 `RFProductionOwnership/1` fenced JSON 是 R-F current production owner、layout、requirement disposition 与 durable mutation authority 的唯一 machine-readable 声明；Gate直接解析本 block，不另建 fixture。它不记录里程碑、成熟度、实现状态或测试结果，也不反向定义产品范围。Production/platform root union必须唯一且互不重叠，全部`ownerItem`必须命中roadmap Item Registry exact one row；mutation family的`ownerRoot`必须命中exact one root row且`ownerItem`相同。

```json
{
  "schemaVersion": 1,
  "projectionId": "RFProductionOwnership/1",
  "productionRoots": [
    { "root": "admin", "ownerItem": "ITEM-06", "requirementRefs": ["ADM-01"], "allowedLayouts": ["core/**"], "disposition": "requirement-owned" },
    { "root": "agent", "ownerItem": "ITEM-08", "requirementRefs": ["A-01"], "allowedLayouts": ["adapters/**", "core/**"], "disposition": "requirement-owned" },
    { "root": "app-data", "ownerItem": "ITEM-27", "requirementRefs": ["APP-01"], "allowedLayouts": ["adapters/**", "core/**"], "disposition": "requirement-owned" },
    { "root": "artifact", "ownerItem": "ITEM-23", "requirementRefs": ["AR-01"], "allowedLayouts": ["core/**"], "disposition": "requirement-owned" },
    { "root": "character", "ownerItem": "ITEM-18", "requirementRefs": ["C-01"], "allowedLayouts": ["core/**"], "disposition": "requirement-owned" },
    { "root": "checkpoint", "ownerItem": "ITEM-16", "requirementRefs": ["CP-01"], "allowedLayouts": ["core/**"], "disposition": "requirement-owned" },
    { "root": "context-source", "ownerItem": "ITEM-32", "requirementRefs": ["SRC-01"], "allowedLayouts": ["core/**"], "disposition": "requirement-owned" },
    { "root": "data-source", "ownerItem": "ITEM-28", "requirementRefs": ["DS-01"], "allowedLayouts": ["core/**"], "disposition": "requirement-owned" },
    { "root": "delivery", "ownerItem": "ITEM-29", "requirementRefs": ["DLV-01"], "allowedLayouts": ["core/**"], "disposition": "requirement-owned" },
    { "root": "function", "ownerItem": "ITEM-05", "requirementRefs": ["F-01"], "allowedLayouts": ["adapters/**", "application/**", "core/**", "domain/**", "ports/**", "public/**"], "disposition": "requirement-owned" },
    { "root": "headless", "ownerItem": "ITEM-25", "requirementRefs": ["R-08"], "allowedLayouts": ["core/**"], "disposition": "requirement-owned" },
    { "root": "hooks", "ownerItem": "ITEM-15", "requirementRefs": ["HK-01"], "allowedLayouts": ["core/**"], "disposition": "requirement-owned" },
    { "root": "mcp", "ownerItem": "ITEM-21", "requirementRefs": ["MCP-01"], "allowedLayouts": ["core/**"], "disposition": "requirement-owned" },
    { "root": "memory", "ownerItem": "ITEM-19", "requirementRefs": ["MEM-01"], "allowedLayouts": ["core/**"], "disposition": "requirement-owned" },
    { "root": "model", "ownerItem": "ITEM-03", "requirementRefs": ["M-01"], "allowedLayouts": ["adapters/**", "application/**", "core/**", "domain/**", "extensions/**", "ports/**", "public/**"], "disposition": "requirement-owned" },
    { "root": "plugin", "ownerItem": "ITEM-22", "requirementRefs": ["PL-01"], "allowedLayouts": ["core/**"], "disposition": "requirement-owned" },
    { "root": "policy", "ownerItem": "ITEM-12", "requirementRefs": ["P-01"], "allowedLayouts": ["adapters/**", "core/**"], "disposition": "requirement-owned" },
    { "root": "scenario-pack", "ownerItem": "ITEM-35", "requirementRefs": ["SCEN-01"], "allowedLayouts": ["core/**"], "disposition": "requirement-owned" },
    { "root": "session", "ownerItem": "ITEM-04", "requirementRefs": ["S-01"], "allowedLayouts": ["adapters/**", "application/**", "core/**", "domain/**", "extensions/**", "ports/**", "public/**"], "disposition": "requirement-owned" },
    { "root": "skill", "ownerItem": "ITEM-20", "requirementRefs": ["SK-01"], "allowedLayouts": ["core/**"], "disposition": "requirement-owned" },
    { "root": "subagent", "ownerItem": "ITEM-17", "requirementRefs": ["A-06"], "allowedLayouts": ["core/**"], "disposition": "requirement-owned" },
    { "root": "taskboard", "ownerItem": "ITEM-09", "requirementRefs": ["A-04"], "allowedLayouts": ["core/**"], "disposition": "requirement-owned" },
    { "root": "tool", "ownerItem": "ITEM-14", "requirementRefs": ["T-01"], "allowedLayouts": ["adapters/**", "core/**"], "disposition": "requirement-owned" },
    { "root": "ui-control", "ownerItem": "ITEM-31", "requirementRefs": ["H-13"], "allowedLayouts": ["core/**"], "disposition": "requirement-owned" }
  ],
  "platformRoots": [
    { "root": "composition", "ownerItem": "ITEM-01", "allowedLayouts": ["*.ts", "core/**"], "disposition": "architecture-hard-boundary" },
    { "root": "host", "ownerItem": "ITEM-02", "allowedLayouts": ["*.ts", "tauri/**"], "disposition": "architecture-hard-boundary" },
    { "root": "kernel", "ownerItem": "ITEM-02", "allowedLayouts": ["*.ts", "core/**"], "disposition": "architecture-hard-boundary" },
    { "root": "observability", "ownerItem": "ITEM-24", "allowedLayouts": ["adapters/**", "core/**"], "disposition": "architecture-hard-boundary" },
    { "root": "storage", "ownerItem": "ITEM-02", "allowedLayouts": ["*.ts"], "disposition": "architecture-hard-boundary" },
    { "root": "testing", "ownerItem": "ITEM-01", "allowedLayouts": ["testing-only"], "disposition": "testing-only" }
  ],
  "mutationFamilies": [
    { "family": "atomic-store-primitive", "ownerItem": "ITEM-02", "ownerRoot": "storage", "sinkSymbols": ["packages/sdk/src/kernel/store.ts#AtomicBatchStorePort.commitBatch", "packages/sdk/src/kernel/store.ts#AtomicStorePort.commit"], "writerBoundaries": ["packages/sdk/src/storage/atomic-store.ts"], "adapterImplementationBoundaries": ["packages/sdk/src/host/tauri/adapter.ts"], "delegationBoundaries": ["packages/sdk/src/app-data/adapters/admin-registration.ts", "packages/sdk/src/app-data/adapters/memory-collection-reference-truth.ts", "packages/sdk/src/composition/**", "packages/sdk/src/function/adapters/contract-admin-repository.ts", "packages/sdk/src/function/adapters/product-function-admin-repository.ts", "packages/sdk/src/host/tauri/adapter.ts", "packages/sdk/src/model/adapters/credential-admin-registration.ts", "packages/sdk/src/model/adapters/model-catalog-admin-registration.ts", "packages/sdk/src/model/adapters/model-resolution-freeze.ts", "packages/sdk/src/policy/adapters/admin-registration.ts", "packages/sdk/src/tool/adapters/admin-registration.ts"], "delegationRef": null },
    { "family": "journal-store-primitive", "ownerItem": "ITEM-02", "ownerRoot": "storage", "sinkSymbols": ["packages/sdk/src/kernel/store.ts#JournalStorePort.append"], "writerBoundaries": ["packages/sdk/src/storage/journal-store.ts"], "adapterImplementationBoundaries": ["packages/sdk/src/host/tauri/adapter.ts"], "delegationBoundaries": ["packages/sdk/src/composition/**"], "delegationRef": null },
    { "family": "resource-content-authority-primitive", "ownerItem": "ITEM-02", "ownerRoot": "storage", "sinkSymbols": ["packages/sdk/src/storage/resource-content-authority.ts#ResourceContentAuthorityPort.destroyContentAuthority", "packages/sdk/src/storage/resource-content-authority.ts#ResourceContentAuthorityPort.destroyOrphanAuthority"], "writerBoundaries": ["packages/sdk/src/storage/resource-content-authority.ts"], "adapterImplementationBoundaries": [], "delegationBoundaries": [], "delegationRef": null },
    { "family": "resource-reference-txn-primitive", "ownerItem": "ITEM-02", "ownerRoot": "storage", "sinkSymbols": ["packages/sdk/src/storage/resource-reference-txn.ts#ResourceReferenceTxnPort.closeAttemptUses", "packages/sdk/src/storage/resource-reference-txn.ts#ResourceReferenceTxnPort.commitDispatchedWithUse", "packages/sdk/src/storage/resource-reference-txn.ts#ResourceReferenceTxnPort.preparePublishedPurge"], "writerBoundaries": ["packages/sdk/src/storage/resource-reference-txn.ts"], "adapterImplementationBoundaries": [], "delegationBoundaries": [], "delegationRef": null },
    { "family": "admin-definition", "ownerItem": "ITEM-06", "ownerRoot": "admin", "sinkSymbols": ["packages/sdk/src/admin/core/application/delete-service.ts#AdminDeleteService.delete", "packages/sdk/src/admin/core/application/mutation-service.ts#AdminMutationService.create", "packages/sdk/src/admin/core/application/mutation-service.ts#AdminMutationService.update", "packages/sdk/src/kernel/store.ts#AtomicStorePort.commit"], "writerBoundaries": ["packages/sdk/src/admin/core/application/**"], "adapterImplementationBoundaries": [], "delegationBoundaries": [], "delegationRef": "CTR-ITEM-06-009" },
    { "family": "agent-state", "ownerItem": "ITEM-08", "ownerRoot": "agent", "sinkSymbols": ["packages/sdk/src/agent/core/ports/authorization-grant-port.ts#AuthorizationGrantPort.issue", "packages/sdk/src/agent/core/ports/authorization-grant-port.ts#AuthorizationGrantPort.revoke", "packages/sdk/src/agent/core/ports/authorized-root-port.ts#AuthorizedRootPort.revoke", "packages/sdk/src/agent/core/ports/dispatch-fence-port.ts#DispatchFencePort.issue", "packages/sdk/src/agent/core/ports/dispatch-fence-port.ts#DispatchFencePort.revoke", "packages/sdk/src/agent/core/ports/file-port.ts#FilePort.commitPatch", "packages/sdk/src/agent/core/ports/file-port.ts#FilePort.preparePatch", "packages/sdk/src/kernel/store.ts#AtomicStorePort.commit"], "writerBoundaries": ["packages/sdk/src/agent/adapters/resolve-start-input.ts", "packages/sdk/src/agent/core/application/**"], "adapterImplementationBoundaries": ["packages/sdk/src/host/tauri/authorization-grant.ts", "packages/sdk/src/host/tauri/authorized-root.ts", "packages/sdk/src/host/tauri/dispatch-fence.ts", "packages/sdk/src/host/tauri/file-write.ts"], "delegationBoundaries": [], "delegationRef": null },
    { "family": "app-data", "ownerItem": "ITEM-27", "ownerRoot": "app-data", "sinkSymbols": ["packages/sdk/src/admin/core/application/delete-service.ts#AdminDeleteService.delete", "packages/sdk/src/admin/core/application/mutation-service.ts#AdminMutationService.create", "packages/sdk/src/admin/core/application/mutation-service.ts#AdminMutationService.update", "packages/sdk/src/app-data/adapters/app-data-batch-service.ts#AppDataAtomicHeaderCommitPortV1.commitAtomic", "packages/sdk/src/app-data/adapters/app-data-commit-port.ts#AppDataCommitPortV1.commitBatch", "packages/sdk/src/app-data/adapters/app-data-commit-port.ts#AppDataCommitPortV1.commitRecord", "packages/sdk/src/host/contract.ts#SecureContentHostPort.beginStage", "packages/sdk/src/host/contract.ts#SecureContentHostPort.publish", "packages/sdk/src/kernel/store.ts#AtomicBatchStorePort.commitBatch", "packages/sdk/src/kernel/store.ts#AtomicStorePort.commit"], "writerBoundaries": ["packages/sdk/src/app-data/adapters/**"], "adapterImplementationBoundaries": [], "delegationBoundaries": [], "delegationRef": "CTR-ITEM-06-009" },
    { "family": "character-state", "ownerItem": "ITEM-18", "ownerRoot": "character", "sinkSymbols": ["packages/sdk/src/kernel/store.ts#AtomicStorePort.commit"], "writerBoundaries": ["packages/sdk/src/character/core/application/**"], "adapterImplementationBoundaries": [], "delegationBoundaries": [], "delegationRef": null },
    { "family": "checkpoint-state", "ownerItem": "ITEM-16", "ownerRoot": "checkpoint", "sinkSymbols": ["packages/sdk/src/kernel/store.ts#AtomicStorePort.commit"], "writerBoundaries": ["packages/sdk/src/checkpoint/core/application/**"], "adapterImplementationBoundaries": [], "delegationBoundaries": [], "delegationRef": null },
    { "family": "memory-state", "ownerItem": "ITEM-19", "ownerRoot": "memory", "sinkSymbols": ["packages/sdk/src/kernel/store.ts#AtomicStorePort.commit"], "writerBoundaries": ["packages/sdk/src/memory/core/application/**"], "adapterImplementationBoundaries": [], "delegationBoundaries": [], "delegationRef": null },
    { "family": "function-contract", "ownerItem": "ITEM-05", "ownerRoot": "function", "sinkSymbols": ["packages/sdk/src/admin/core/application/delete-service.ts#AdminDeleteService.delete", "packages/sdk/src/admin/core/application/mutation-service.ts#AdminMutationService.create", "packages/sdk/src/admin/core/application/mutation-service.ts#AdminMutationService.update", "packages/sdk/src/function/core/ports/contract-repository.ts#ContractRepositoryPortV1.create", "packages/sdk/src/function/core/ports/contract-repository.ts#ContractRepositoryPortV1.delete", "packages/sdk/src/function/core/ports/contract-repository.ts#ContractRepositoryPortV1.update", "packages/sdk/src/function/core/ports/function-repository.ts#ProductFunctionRepositoryPortV1.create", "packages/sdk/src/function/core/ports/function-repository.ts#ProductFunctionRepositoryPortV1.delete", "packages/sdk/src/function/core/ports/function-repository.ts#ProductFunctionRepositoryPortV1.update"], "writerBoundaries": ["packages/sdk/src/function/adapters/**", "packages/sdk/src/function/core/application/**"], "adapterImplementationBoundaries": [], "delegationBoundaries": [], "delegationRef": "CTR-ITEM-06-009" },
    { "family": "model-usage-secret", "ownerItem": "ITEM-03", "ownerRoot": "model", "sinkSymbols": ["packages/sdk/src/admin/core/application/delete-service.ts#AdminDeleteService.delete", "packages/sdk/src/admin/core/application/mutation-service.ts#AdminMutationService.create", "packages/sdk/src/admin/core/application/mutation-service.ts#AdminMutationService.update", "packages/sdk/src/host/contract.ts#SecureContentHostPort.destroy", "packages/sdk/src/host/contract.ts#SecureContentHostPort.write", "packages/sdk/src/kernel/store.ts#AtomicStorePort.commit", "packages/sdk/src/model/adapters/model-catalog-admin-registration.ts#RawModelCatalogAdminPort.create", "packages/sdk/src/model/adapters/model-catalog-admin-registration.ts#RawModelCatalogAdminPort.delete", "packages/sdk/src/model/adapters/model-catalog-admin-registration.ts#RawModelCatalogAdminPort.update", "packages/sdk/src/model/adapters/provider-result-resource.ts#ProviderArtifactResultResourceWriterV1.create", "packages/sdk/src/model/core/application/credential-admin.ts#AdminPort.create", "packages/sdk/src/model/core/application/credential-admin.ts#AdminPort.delete", "packages/sdk/src/model/core/application/credential-admin.ts#AdminPort.update", "packages/sdk/src/model/core/ports/credential-host.ts#CredentialHostPort.destroySecret", "packages/sdk/src/model/core/ports/credential-host.ts#CredentialHostPort.writeSecret", "packages/sdk/src/model/core/ports/model-admin.ts#ModelCatalogAdminPort.create", "packages/sdk/src/model/core/ports/model-admin.ts#ModelCatalogAdminPort.delete", "packages/sdk/src/model/core/ports/model-admin.ts#ModelCatalogAdminPort.update", "packages/sdk/src/model/core/ports/model-call.ts#ModelCallOperationPort.markAttemptUnknown", "packages/sdk/src/model/core/ports/model-call.ts#ModelCallOperationPort.markDispatched", "packages/sdk/src/model/core/ports/model-call.ts#ModelCallOperationPort.prepareAttempt", "packages/sdk/src/model/core/ports/model-call.ts#ModelCallOperationPort.settleAttempt", "packages/sdk/src/model/core/ports/model-call.ts#ModelCallResultResourcePort.create", "packages/sdk/src/model/core/ports/model-call.ts#ModelCallUsageCommitRuntimePort.commit"], "writerBoundaries": ["packages/sdk/src/model/adapters/**", "packages/sdk/src/model/core/application/**"], "adapterImplementationBoundaries": [], "delegationBoundaries": [], "delegationRef": "CTR-ITEM-06-009" },
    { "family": "policy-state", "ownerItem": "ITEM-12", "ownerRoot": "policy", "sinkSymbols": ["packages/sdk/src/admin/core/application/delete-service.ts#AdminDeleteService.delete", "packages/sdk/src/admin/core/application/mutation-service.ts#AdminMutationService.create", "packages/sdk/src/admin/core/application/mutation-service.ts#AdminMutationService.update", "packages/sdk/src/policy/adapters/admin-registration.ts#PermissionRuleSetAdminPort.create", "packages/sdk/src/policy/adapters/admin-registration.ts#PermissionRuleSetAdminPort.replace", "packages/sdk/src/policy/adapters/permission-snapshot-relation-port.ts#PermissionSnapshotRelationPort.publish", "packages/sdk/src/policy/core/ports/host-sandbox-port.ts#HostSandboxPort.revoke", "packages/sdk/src/policy/core/ports/policy-receipt-port.ts#PolicyReceiptPort.issue", "packages/sdk/src/policy/core/ports/policy-receipt-port.ts#PolicyReceiptPort.revoke"], "writerBoundaries": ["packages/sdk/src/policy/adapters/**", "packages/sdk/src/policy/core/application/**"], "adapterImplementationBoundaries": ["packages/sdk/src/host/tauri/host-sandbox.ts", "packages/sdk/src/host/tauri/permission-snapshot-relation.ts", "packages/sdk/src/host/tauri/policy-receipt.ts"], "delegationBoundaries": [], "delegationRef": "CTR-ITEM-06-009" },
    { "family": "session-state-event-resource", "ownerItem": "ITEM-04", "ownerRoot": "session", "sinkSymbols": ["packages/sdk/src/kernel/store.ts#AtomicStorePort.commit", "packages/sdk/src/kernel/store.ts#JournalStorePort.append", "packages/sdk/src/session/core/application/event-journal.ts#CanonicalEventJournalWriter.append", "packages/sdk/src/session/core/application/operation-service.ts#OperationCommandPort.markAttemptUnknown", "packages/sdk/src/session/core/application/operation-service.ts#OperationCommandPort.markDispatched", "packages/sdk/src/session/core/application/operation-service.ts#OperationCommandPort.prepareAttempt", "packages/sdk/src/session/core/application/operation-service.ts#OperationCommandPort.settleAttempt", "packages/sdk/src/session/core/ports/agent-lifecycle.ts#AgentLifecycleEventPortV1.append", "packages/sdk/src/session/core/ports/event-journal-store.ts#EventJournalStorePort.append", "packages/sdk/src/session/core/ports/operation-repository.ts#OperationMutationGuard.commit", "packages/sdk/src/session/core/ports/operation-resource-use.ts#OperationDispatchUseFencePort.closeAttemptUses", "packages/sdk/src/session/core/ports/operation-resource-use.ts#OperationDispatchUseFencePort.commitDispatchedWithUse", "packages/sdk/src/session/core/ports/result-resource-prerequisites.ts#PreparedAttemptBindingPort.bindPreparedAttempt", "packages/sdk/src/session/core/ports/result-resource-prerequisites.ts#ResultResourceAttemptBindingPort.bindDispatchedAttempt", "packages/sdk/src/session/core/ports/result-resource-prerequisites.ts#ResultResourceSessionBindingPort.bindForResource", "packages/sdk/src/session/core/ports/result-resource-retention.ts#ResultResourcePurgeEffectsPort.destroyContentAuthority", "packages/sdk/src/session/core/ports/result-resource-retention.ts#ResultResourcePurgeEffectsPort.destroyOrphanAuthority", "packages/sdk/src/session/core/ports/result-resource-retention.ts#ResultResourceRetentionStorePort.commitRetention", "packages/sdk/src/session/core/ports/result-resource-retention.ts#ResultResourceRetentionStorePort.prepareOrphanPurge", "packages/sdk/src/session/core/ports/result-resource-retention.ts#ResultResourceRetentionStorePort.preparePublishedPurge", "packages/sdk/src/session/core/ports/result-resource-store.ts#ResultResourceStorePort.appendChunk", "packages/sdk/src/session/core/ports/result-resource-store.ts#ResultResourceStorePort.beginStage", "packages/sdk/src/session/core/ports/result-resource-store.ts#ResultResourceStorePort.finalizeIndex", "packages/sdk/src/session/core/ports/result-resource-store.ts#ResultResourceStorePort.publish", "packages/sdk/src/session/core/ports/session-repository.ts#SessionRepository.commitCreateClaim", "packages/sdk/src/session/core/ports/session-repository.ts#SessionRepository.commitSession", "packages/sdk/src/session/core/ports/session-repository.ts#SessionRepository.reserveCommand", "packages/sdk/src/session/core/ports/session-repository.ts#SessionRepository.reserveCreateClaim", "packages/sdk/src/storage/resource-content-authority.ts#ResourceContentAuthorityPort.destroyContentAuthority", "packages/sdk/src/storage/resource-content-authority.ts#ResourceContentAuthorityPort.destroyOrphanAuthority", "packages/sdk/src/storage/resource-reference-txn.ts#ResourceReferenceTxnPort.closeAttemptUses", "packages/sdk/src/storage/resource-reference-txn.ts#ResourceReferenceTxnPort.commitDispatchedWithUse", "packages/sdk/src/storage/resource-reference-txn.ts#ResourceReferenceTxnPort.preparePublishedPurge"], "writerBoundaries": ["packages/sdk/src/session/adapters/**", "packages/sdk/src/session/core/application/**"], "adapterImplementationBoundaries": ["packages/sdk/src/host/tauri/item04-result-resource.ts"], "delegationBoundaries": ["packages/sdk/src/composition/item04-result-resource-application.ts", "packages/sdk/src/composition/m2-runtime.ts"], "delegationRef": null },
    { "family": "taskboard-state", "ownerItem": "ITEM-09", "ownerRoot": "taskboard", "sinkSymbols": ["packages/sdk/src/kernel/store.ts#AtomicStorePort.commit", "packages/sdk/src/kernel/store.ts#JournalStorePort.append", "packages/sdk/src/taskboard/core/application/persist-goal.ts#PreparedGoalMutationPort.mutateGoal", "packages/sdk/src/taskboard/core/ports/board-events.ts#BoardEventPort.append"], "writerBoundaries": ["packages/sdk/src/taskboard/core/application/**"], "adapterImplementationBoundaries": [], "delegationBoundaries": [], "delegationRef": null },
    { "family": "tool-definition-file-effect", "ownerItem": "ITEM-14", "ownerRoot": "tool", "sinkSymbols": ["packages/sdk/src/admin/core/application/delete-service.ts#AdminDeleteService.delete", "packages/sdk/src/admin/core/application/mutation-service.ts#AdminMutationService.create", "packages/sdk/src/admin/core/application/mutation-service.ts#AdminMutationService.update", "packages/sdk/src/agent/core/ports/file-port.ts#FilePort.commitPatch", "packages/sdk/src/agent/core/ports/file-port.ts#FilePort.preparePatch", "packages/sdk/src/tool/adapters/tool-admin.ts#ToolAdminPort.create", "packages/sdk/src/tool/adapters/tool-admin.ts#ToolAdminPort.delete", "packages/sdk/src/tool/adapters/tool-admin.ts#ToolAdminPort.update"], "writerBoundaries": ["packages/sdk/src/tool/adapters/**"], "adapterImplementationBoundaries": [], "delegationBoundaries": [], "delegationRef": "CTR-ITEM-06-009" },
    { "family": "audit-event", "ownerItem": "ITEM-24", "ownerRoot": "observability", "sinkSymbols": ["packages/sdk/src/observability/core/ports/audit-sink.ts#AuditSinkPort.append"], "writerBoundaries": ["packages/sdk/src/observability/core/application/**"], "adapterImplementationBoundaries": [], "delegationBoundaries": [], "delegationRef": null },
    { "family": "schema-migration", "ownerItem": "ITEM-02", "ownerRoot": "storage", "sinkSymbols": ["packages/sdk/src/kernel/store.ts#SchemaMigrationHostPort.apply"], "writerBoundaries": ["packages/sdk/src/storage/schema-migration.ts"], "adapterImplementationBoundaries": ["packages/sdk/src/host/tauri/adapter.ts"], "delegationBoundaries": ["packages/sdk/src/composition/create-runtime.ts"], "delegationRef": null },
    { "family": "session-host-bridge", "ownerItem": "ITEM-02", "ownerRoot": "host", "sinkSymbols": ["packages/sdk/src/host/tauri/item04-session.ts#Item04SessionPort.commitSession"], "writerBoundaries": ["packages/sdk/src/host/tauri/item04-session.ts"], "adapterImplementationBoundaries": [], "delegationBoundaries": [], "delegationRef": null },
    { "family": "secure-content-host", "ownerItem": "ITEM-02", "ownerRoot": "host", "sinkSymbols": ["packages/sdk/src/host/contract.ts#SecureContentHostPort.beginStage", "packages/sdk/src/host/contract.ts#SecureContentHostPort.destroy", "packages/sdk/src/host/contract.ts#SecureContentHostPort.publish", "packages/sdk/src/host/contract.ts#SecureContentHostPort.write"], "writerBoundaries": ["packages/sdk/src/host/**"], "adapterImplementationBoundaries": [], "delegationBoundaries": ["packages/sdk/src/composition/item04-result-resource-application.ts"], "delegationRef": null }
  ]
}
```

Gate的grain与验证顺序固定：

1. 每个non-testing production source file必须是current entrypoint CLI plan中的implemented `sourceRefs[].path`，或命中exact one root row与exact one layout；root source不维护第二白名单。Layout通常只接受`*.ts`或literal直属目录`/**`；`testing-only`是唯一特殊token，只能由`root=testing / disposition=testing-only / allowedLayouts=["testing-only"]`组合使用并排除global testing root，不是glob。
2. `requirement-owned` ID必须在requirements §5唯一存在并出现在roadmap同一owner Item row；未来`production-consumer`必须由current foreign incoming edge证明。Platform只能使用`architecture-hard-boundary`；testing只排除global root或declared root直属`testing/**`，unknown root直属`testing/**`与更深同名目录仍是production。`packages/sdk/src`内`.generated/coverage/dist/node_modules/target`只作为普通目录名扫描；通用工具产物跳过不得缩小SDK production source universe。
3. durable Program的`rootNames`来自canonical八extension全量source枚举减去上述exact testing exclusion；`tsconfig.typecheck.json`及其`extends`只提供compiler options，不提供include/files/rootNames。Program与scanner production set必须exact相等；config/options/global/syntactic diagnostic、orphan source遗漏、candidate dependency/symbol/declaration无法唯一解析均fail closed。与owner/sink解析无关的既有semantic diagnostic不充当ownership结果，strict typecheck仍是独立Gate。
4. durable edge由TypeScript Program从accepted platform sink declarations独立发现，再与`mutationFamilies`做exact-one匹配；family row不能减少discovery结果。Named interface/class/type alias采用两阶段扫描：先登记direct declarations，再由checker枚举wrapped/intersection/Pick/inherited callable property；若property/signature能唯一锚回已登记sink则复用原sink，否则以当前named declaration形成新candidate，避免wrapper既漏扫又重复发明owner。Gate先从sink declaration source的首层root row派生`canonicalSinkOwnerItem`。Call/capture/delegate/implementation共用fail-closed unique resolver；unresolved candidate dependency、symbol或declaration在任一mode都失败。Call/capture按source semantic writer匹配；implementation包含explicit/contextual object/function与被赋给或返回到declared/contextual Port slot的structural class，且必须先筛`family.ownerItem=canonicalSinkOwnerItem`，再分别匹配owner `writerBoundaries`或foreign `adapterImplementationBoundaries`。Delegate也先筛canonical owner，再匹配`delegationBoundaries`：跨production root传参，或任何production source把captured callable/whole Port放入module-exported binding、exported object property、exported return或其他outward assignment slot，都必须发delegate；writer/adapter authority不能放行该edge。Helper call只沿可证明的identity return lineage传播，pure inspector不算escape。三类authority按edge mode互斥，后两者不能取得semantic writer身份；因此Item04 composition中的Atomic delegate只归ITEM-02 physical family，Session binding delegate只归ITEM-04。Current正例另含schema migration wiring、Tauri ResultResource adapter implementation、Storage primitive implementation、Host Item04 session bridge，以及Model raw/Pick admin ports。ITEM-06六kind只从`CTR-ITEM-06-009`展开，不在这里复制。
5. ITEM-02 AtomicStore、Journal、SecureContent、ResourceContent authority与ResourceReference transaction各自只拥有physical primitive family；共享sink可同时被上层semantic family引用，但同一source edge必须靠互斥boundary命中exact one family。`typeof`/equality callability观察不是capture；同root helper移动不新增whole-port delegate。Foreign shadow writer、cross-root/exported whole-port delegate、unknown caller、missing/duplicate family均失败。
6. ITEM-01 composition不是任何mutation family的semantic writer。当前仅允许两条额外exact delegation seam：`item04-result-resource-application.ts`把receiver-preserving SecureContent destroy capability交给Session owner，`m2-runtime.ts`把Item04 owner构造的exact Operation callable交给Model/M3 consumer；两者不得以direct mutation call、glob、第二Port、第二状态机或writerBoundary扩权替代。

projection变化必须同时有requirements或architecture/owner Contract依据和对抗测试；普通source digest、完整文件白名单、mtime/inode、测试fixture或scanner exemption不得作为ownership evidence。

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

Tauri v2 plugin ACL是Host transport的第一道门，不是ITEM-12业务Policy的替代品。`prologue-host` plugin只生成Contract闭集command permission，default set只聚合这些command；App capability必须显式授予`prologue-host:default`。ACL通过后仍需owner/nonce/proof、Port输入、lease/fence与Policy验证；ACL缺失时不得复制App command、使用core alias或扩大default scope绕过。Tauri-capable package必须同时携带`native/Cargo.toml`/lock、三crate production source、plugin `build.rs`与`permissions/default.toml`，否则package compile不能代表可调用Host。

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

### 5.5 Clock 与 Tokenizer：确定性横切 Port

Domain/Application 代码不得直接读取 wall clock、`Date.now()`、系统时区或 Provider 私有 tokenizer。Runtime composition 必须冻结两个窄 Port：

```ts
interface ClockPort {
  now(): Readonly<{ wallTimeMs: number; monotonicMs: number; clockFingerprint: string }>;
}

interface TokenizerPort {
  count(input: Readonly<{
    modelResolutionRef: ExactRef<"model-resolution-receipt">;
    messages: readonly CanonicalModelMessage[];
    toolDefinitions: readonly ModelToolDefinition[];
  }>): Promise<Readonly<{
    tokens: number;
    quality: "exact" | "estimated";
    tokenizerFingerprint: string;
  }>>;
}
```

- Clock 的 wall time 只用于展示/绝对 deadline；TTL、lease、timeout、Heartbeat 与重试窗口比较只使用 monotonic time。进程重启后 monotonic epoch 改变，旧 lease/短期 grant 不可据此续期；持久 deadline 由 wall time + 写入时 clock receipt 重新分类，clock rollback/unsafe 必须 fail closed。
- ITEM-02 拥有 `ClockPort`、Host capability truth 与 deterministic virtual clock；ITEM-10/11/12/25 等只消费它，不建立第二时间源。
- ITEM-11 拥有 `TokenizerPort` 的上下文预算合同；ITEM-03 的 model/provider adapter 提供 model-specific implementation 与 capability fingerprint。`estimated` 不能伪装成 Provider reported usage，两者分别用于 dispatch 前预算与 dispatch 后计量。
- Tokenizer unavailable、counter 溢出、model/tokenizer fingerprint 漂移或 serialized wire bytes 已超限时，Provider dispatch 为零；Mock 与生产必须运行同一 count contract。
- **Prompt cache（M-11 / R11）归属 ITEM-33**：opt-in control、跨 Provider cache usage 归一（可 `unknown`）、compaction/model-switch/prefix 漂移后的本地 invalidation。ITEM-03 拥有 base Model Call 与 base usage tokens；ITEM-33 经 capability + extension seam 增量挂载，不得把 absent cache 计数填 0，也不得要求 ITEM-03 P0 adapter 回改「不实现 prompt cache」完成定义。
- **Memory 自动长期提炼（MEM-04b）归属 ITEM-34**：opt-in refine policy/job、抽取/去重/升格、manual_batch 或硬门闩 auto_promote；**默认关闭**。ITEM-19 拥有 Memory CRUD 与 candidate→accept 最小提取面，并保持默认零静默长期写；ITEM-34 promote 只委托 ITEM-19，禁止第二 write path 与模型 self-accept。
- **场景/能力包（SCEN-01～06）归属 ITEM-35**：标准结构 + 安装编排，使 App 一包适配 Coding/科研/数据分析等；组合策略剖面、Character、recipe、权限、Memory 与内容贡献，**不唯 Skill**。策略 registry 仍归 ITEM-01，内容落地多委托 ITEM-22；不自营商店、不第二 Runtime、不关闭硬边界。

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

### 6.1 Composable Core

Runtime composition 在启动期解析并冻结下列 strategy slots：

| Slot | 默认 owner / `standard` 实现 | 可替换 / 可关 |
|---|---|---|
| `agent-loop-driver` | ITEM-08 | 可替换单 Agent execution driver；Run/Turn/Operation 状态机不可换 |
| `tool-scheduler` | ITEM-14 | 可替换并发度/排序；mutation queue/Effect 不可绕过 |
| `compaction` | ITEM-11 | 可替换；不可删除 system-tooling/Pending/exact refs |
| `context-pack-assembler` | ITEM-11 | 可替换预算/排序；provenance/权限过滤不可绕过 |
| `model-resolution` | ITEM-03 | 可替换选择策略；不支持 option 与非显式 failover 仍 fail-closed |
| `taskboard-plan-ingestion`（`TaskPlanner`） | ITEM-09 | 可替换 confirmed executable Goal leaf→TaskBoard DAG planner；只产 proposal，Board 单写 owner/DAG 不可换 |
| `background-scheduler` | ITEM-25 | Heartbeat 可关；Cron/Headless 按 P1 capability truth |
| `refinement` | ITEM-08/17 | P0 verification 默认 on 可关；P1 detached workflow 显式启用 |
| `ui-control` | ITEM-31 | 模块可关；关闭后稳定 unavailable/零动作 |

`StrategyResolutionReceipt` 绑定 Runtime/Run、exact strategy refs、version、fingerprint、requested/effective/unavailable 与 fallback 声明。唯一优先级是显式 composition override → Runtime default → registry 中同 slot 唯一 `standard` descriptor → unavailable；registry 只是 exact candidate pool，不是另一层优先级。preflight unavailable 与 execution failure 只能按 receipt 中冻结的同-slot exact fallback/trigger/error allowlist各执行至多一次；无合法实现返回 `STRATEGY_UNAVAILABLE`，不临时加载“同名最新”。

`collaboration-orchestration` 是 ITEM-17 已登记的 **future P1 strategy seam**：输入 exact TaskBoard/assignment/child/result/budget/capability 快照，输出有界 `spawn | wait | cancel | synthesize | complete` intents。它允许 standard serial manager-worker、显式 parallel map/reduce 与 review-repair 等实现，但不拥有 Subagent、TaskBoard、Session、Effect 或 Synthesis terminal write。该 seam 当前不计入已实现九槽 registry；只有 ITEM-17 standard 实现与至少一个真实替换 profile 的 Contract、Mock parity 和 consumer 都冻结后，才通过 versioned ITEM-01 integration WO 加入 registry，禁止先放空 descriptor 或动态 callback。

长期 Goal 的分解与 Task 拆分不是同一策略。future `goal-planner` seam（产品名 `GoalPlanner`）生成 GoalBoard proposal：Candidate child Goals、`part_of/depends_on/conflicts_with` 等关系、coverage、open questions、decision/rewire proposal，并由 Goal authority/用户决定后提交；`taskboard-plan-ingestion`（产品名 `TaskPlanner`）只把一个 confirmed executable Goal leaf 转成当前 TaskBoard DAG proposal。两者都不得直接写各自 owner，也不得把另一类节点混入自己的输出。

双层 Planner 的固定顺序是：

```text
accepted/abstract Goal
→ GoalPlanner
→ GoalBoard proposal
→ Goal authority / user decisions
→ confirmed executable Goal leaf
→ TaskPlanner
→ TaskBoard proposal
→ TaskBoard validate + CAS
→ Agent execution / collaboration
```

Task 执行发现新范围、目标语义变化或新上游依赖时，只能向 GoalPlanner/Goal authority提交 Candidate Goal/rewire proposal；不能让 TaskPlanner直接扩大 Goal。GoalPlanner 不产 `TaskNodeDraft`、不启动 Run/Agent；TaskPlanner 不产 Goal、Goal relation、acceptance 或 user decision。

Effect 单链、Policy 唯一 evaluator、Host enforcement、Operation/Attempt 状态机、`Pending`、每资源单写 owner、frozen resolution 和 `system-tooling` atom 是不可替换硬边界，不注册为 strategy slot。

## 7. Model 与 Product Function 调用链

```text
App input
→ Function/Input Contract validation
→ create Operation + Attempt(prepared)
→ exact Model resolution receipt
→ ModelCallOptions / Tool definitions capability preflight
→ Tokenizer + serialized-wire budget preflight
→ Host reads opaque credential and injects auth
→ Provider Adapter builds canonical request
→ Host network policy checks every DNS/redirect hop
→ stream parser emits canonical events
→ output Contract + semantic validation
→ ResultResource commit + usage/cost receipt
→ terminal Operation + typed result
```

Provider Adapter 只做协议翻译、能力声明、stream/error/usage 归一，不持有 Prompt、Credential、App store 或产品对象。Structured output 明确为 `native_required | validated_json`；不允许从 required 静默降级到 prompt-only JSON。

`ModelCallOptions` 是 closed、versioned public type，至少覆盖 `maxOutputTokens`、`temperature`、`topP`、`stopSequences`、`seed`、`toolChoice`、`parallelToolCalls` 与 `reasoningEffort`。Agent 模型可见工具必须以 frozen exact Tool ref + schema fingerprint 进入 request；adapter/model capability receipt 必须逐字段声明支持范围。任一显式 option 或 tool-choice 不受支持时在 dispatch fence 前返回稳定错误，禁止删除字段、猜默认或把 required tool/structured mode降为 prompt 提示。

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
→ effect pipeline / Pending
→ observations + ResultResource refs
→ consume queued steer at a safe model boundary
→ standard same-Run verification / Goal verification
→ continue loop, append Board tasks, compact, wait, or terminal
→ terminal receipt + completion evidence
```

Plan mode、Ask mode、Debug mode不是 Prompt 提示，而是有效 Tool/Permission/Sandbox profile。`plan → build` 必须持久化 Exit Plan approval；批准前写文件、命令和 Tool/Host 网络副作用调用为零。用于产生 Plan 的 Provider transport 仍可由 ITEM-03 在模型网络策略下发起，但它不会给 Agent 暴露任意 network Tool。


Subagent 获得独立上下文、TaskBoard assignment、精确 Character/model、父权限的有效子集和独立预算；`childEffective ⊆ parentFrozen ∩ requested ∩ Host ∩ Policy`，允许与该交集相等，但不得扩大任一分量。父 Agent 只接收有界 summary、structured result、evidence 与 resource refs，不接收原始子对话。所有子 Agent permission/tool/result 事件同时带 parent session、agentRunId、childSessionId、agent identity 与 requested/effective model，避免并发串台或执行者冒充。

`steer` 只向 running Turn 的有界消息队列追加方向，在下一个安全模型边界消费；它不新建 Turn，不修改当前 Turn 已冻结的 model/cwd/outputSchema，不重解析权限。空闲 Session 使用 continue/delivery；Intervention 仍是新 continuation 的锚点级重定向，可产生新 resolution receipt，但不得改写已提交事实。

### 8.1 Goal、Task 与超长程工作边界

Goal 是跨 Board、Session、Run 与 Runtime 重启保持稳定的结果承诺；Task 是某个 TaskBoard 中为了推进一个 exact Goal leaf 而创建的有界执行单元。Goal 的 accepted outcome、business logic、scope、constraints、required inputs/outputs 与 acceptance criteria 属 Goal authority；Task 的 DAG、状态、依赖、重试与结果 refs 属 TaskBoard。Task terminal、Board succeeded 或 Agent terminal 都不自动等于 Goal satisfied。

Prologue 为长期 Goal 冻结独立 `goal` module boundary，但本阶段不创建空目录、public export 或第二 repository。最小协议只交换 exact refs 和有界安全投影：

```text
GoalAuthorityPort
  read exact Goal/Contract/validity/fulfillment
  read role-specific executable frontier
  submit decomposition/relationship/risk proposal
  claim/renew/release one executable leaf
  report Run/Evidence/Review refs
  request completion check

TaskBoard GoalBinding
  exact Goal ref + accepted Contract ref/digest
  Goal authority/claim/run receipts
  bound Board/Run identity + revalidation state
```

accepted Goal 语义不可被 Runtime 静默改写；含义变化创建新的 Goal，并用 `extends | replaces | corrects | invalidates` 等 audited relation 连接历史。抽象/compound Goal 不可执行，只有 authority 标记为 executable 的 closed leaf 才可 claim。Runtime 可以提出 Candidate Goal、child、dependency、risk 或 rewire，但 material decision 必须由 Goal authority按配置取得用户确认；Prologue 只保存 proposal/decision receipt，不伪造确认。

GoalBoard 是首个外部 authority/adapter 参考：它保存 Goal ledger、树/依赖、Claim/Run/Evidence/Review 与完成判定，但不运行模型、不调度 Agent。Prologue 继续拥有 Agent execution 与 ITEM-17 collaboration；GoalBoard adapter 只实现上述 Port，不能成为 Prologue 运行时 path/git 依赖、读取 GoalBoard SQLite 或复制其状态机。App-local Goal authority 可作为第二实现，但必须通过同一 conformance。

restart 时只从已绑定的 exact Goal/Contract/claim/run receipts 恢复；authority unavailable、exact revision失效、Goal `needs_revalidation|invalidated` 或 completion outcome unknown 时停止领取新 Task/child，并返回 stable unavailable/reconciliation，不追 latest、不把 Board-local GoalSpec 或 Artifact Goal 静默升级为长期 Goal。现有 `GoalSpec{outcome,constraints,verification}` 保留为 `board-local-goal-v1` compatibility，只随单个 Board CAS，不拥有跨 Board identity、Goal tree、Claim、Evidence 或 Review。

所有 required Task 终态后，TaskBoard只能请求 Goal completion check；未满足且仍有预算时可经冻结 strategy 提议/追加有界 repair Task，否则进入 blocked/`Pending`，不能自行把 Goal 标 satisfied。`waitAny/waitAll` 仅组合 ITEM-04 canonical cursor，最多 8 targets，`timeoutMs=0` 返回当前快照；waitAll 只循环 waitAny，“终态”不等于“正确”。

Refinement 有两层：P0 `off|on` 开关默认 on，仅在同 Run 内用 outputSchema/validator 执行 `standard` verification；P1 detached/full workflow 才启动隔离 reviewer、有界循环与修复回投。P1 流程使用终止前可 block 的 finalize hook，不改写已终态的 SubagentStop 事实。

### 8.2 Marketing Research Integration Profile（跨仓引用，不改变 critical path）

首个已确认的三层产品纵切由 `adeptify/flyleaf` 的 `MR-001` 协调：

```text
Flyleaf App Interaction Runtime
↕ controlled context / review / recovery
Founder Lab / Alchemist
↕ typed Invocation / ResultResource refs
Prologue Research Harness
↕ SearchEvidencePort（只在需要外部证据时）
SEL
```

- Founder Lab 唯一拥有 Direction、IdeaVersion、MvpScopeVersion、Claim、Evidence、Research Result 与后续 Decision；Prologue 不把这些类型放进 Domain 或 AppData 公共模型。
- Research Harness 拆解研究问题、Evidence Targets、反方检查、预算和停止条件；它返回候选结构化结果或 ResultResource refs，不直接写 Founder Lab。
- SEL 负责搜索、来源、去重、Evidence Map、Gap、预算和 checkpoint；它不是每个 Research Run 的强制依赖，也不形成 Build / Hold / Drop Decision。
- Flyleaf 负责受控上下文、运行状态、来源阅读、Claim/Evidence 对照、批注、修改、部分接受、撤回和恢复；不读取 Prologue internal 或 Founder Lab 私有数据库。
- 每次 Invocation 在 dispatch 前执行逐项 capability preflight。Receipt 至少记录 requested/effective runtime、provider、adapter、model，以及每项能力的 native/emulated/unavailable/undetermined 状态、替换或拒绝原因、允许的 Effect 和必须返回的 evidence。
- 正式写回、Artifact 晋升或 Delivery 所需能力不满足时 fail closed；UI 由 Flyleaf 说明原因和可操作选择。不能暗换 Runtime，也不能把 emulated 输出冒充正式交付。

这个 Profile 只引用现有 ITEM-04/08/10/12/14/24/25/29/35 等 owner，不创建第二 Runtime、第二 Ledger 或第二 App writer；当前不新增 Prologue Item，不改变任何 Item 状态、依赖或实施波次。

## 9. 副作用、审批与恢复

系统只有一个 durable HITL 实体 `Pending`，`kind=text | single_choice | confirmation | effect_approval`。四种 kind 共用 owner/session/operation binding、CAS、expiry、cancel、consume-once 与事件投影，但输入 schema 和授权规则按 kind 分离。`effect_approval` 使用 `allow | adjust | deny | later`；旧 `PendingInput` / `DecisionGate` 只是 compat adapter 的输入别名，canonical storage/public API 不保存双状态机。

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

`permission-snapshot` immutable value/hash、content store与复验语义的唯一 owner 是 ITEM-12。owner-scoped store允许同时保留多个historical snapshot；发布content row或它对rule-set的active-reference edges都不表示该row已成为某个context的current snapshot。对一个可执行的root Run、child Run或Skill/Subagent context，恰好只有一个authoritative current snapshot ref：对应context的既有owner唯一持有“exact context locator → current snapshot exact ref”mutable relation，并以durable CAS随context state/lineage原子attach或replace；ITEM-12不得从content row、reference edge或latest scan自行宣布current。该relation的exact owner/schema/transaction必须由context owner Contract冻结后才能实现。

child/Skill 的父快照只作为 lineage 与 subset 输入，不能再产生并行的 `execution permission snapshot` 身份。ITEM-12签发只先发布immutable candidate；context owner成功attach后，ITEM-12的`revalidate`必须同时证明传入ref仍是该exact context locator的current binding并复验全部source，才能向ITEM-10交付hash。ITEM-10 的 Effect identity只消费这个verified `permission snapshot hash`。任何profile名称、rule-set Admin fingerprint、单次PolicyReceipt、approval grant、dispatch fence、sandbox lease、Host process-private row或未attach的published candidate都不是该hash handoff的别名。

该快照是 owner-scoped durable、content-addressed immutable aggregate：版本化 value 必须显式绑定可选 parent ref+hash、Host physical capability（含所选opaque authorized-root revision与可证明boundary）的稳定语义 digest、sandbox/approval 两轴、managed/user/project/runtime 各层 exact rule-set ref+content digest、Character/Skill/Subagent island、StartInput allow/deny override，以及 hard-deny corpus version+digest；不适用的可选层也必须以 canonical absent 值进入编码。缺少任一适用层、来源变化、Host capability loss 或 hard-deny 升级都使旧快照在下一次 use 前 fail closed，不能让 ceiling 改变而 identity 不变。快照 preimage 不包含 owner 明文、时间、单次 decision/receipt/grant/fence/lease、某次 Effect 的 capability/target、raw path/argv/network body 或 secret；Host 实例与短期 authority 仍在每次真实执行时现验，durable snapshot 不能恢复或替代它们。ITEM-12 通过 source-owner Port 签发、持久化、get 与 revalidate，不把上述层复制成第二权限事实源，也不为此扩张 ITEM-06 的 Admin resource-kind topology。

- Sandbox：`read_only | workspace_write | danger_full_access`。
- Approval：`untrusted | on_request | never`。
- Security posture 是命名 preset，只展开为上述两轴和规则，不能成为第三套并行策略。
- 求值优先级固定为 `hard deny → deny → ask → allow → default deny`；更具体 allow 不能覆盖 deny。
- Hardline deny 是可版本化、不可被用户减少的安全地板；`never` approval、Dangerous posture、always-allow rule、Plugin/Skill 建议规则均不能覆盖它。
- `never` 表示不弹审批，不表示越权：越界调用仍 deny。
- authorized root 在 JS/App 中只暴露 opaque ref。Symlink、canonicalization、敏感目录、redirect/DNS 和 command argv 验证由 Host 每次执行时复验。
- P0 每个文件 mutation 必须在 commit 前绑定同 owner/session/root/proposal 的 before-mutation checkpoint；多文件 batch 先完成全部 capture/bind preflight，任一失败则整批写入 0。只有 Host dispatch 后的崩溃窗口才可能 partial/reconcile；外部网络/命令副作用永远不可 rewind。
- P0 sandbox 承诺是 Host 可验证的 root/network/process capability 边界与 truth receipt；完整 OS/process isolation 属 P1。无论 Host 是 local、container 还是 remote，副作用都继续通过同一 Policy/Approval/Effect 链，“已进容器”不是跳过策略的理由。

### 10.1 UI-control 威胁边界

Browser 和 Desktop/Computer Use 共用 ITEM-31 合同，只在 adapter target 上区分：

```text
model/App request
→ observe(target, bounds)
→ bounded/redacted UiObservationReceipt + revision/fingerprint
→ prepare typed action(observationRef, targetRef, args)
→ Policy/Approval + Host capability revalidation
→ dispatch fence
→ execute/status/cancel/close
→ UiActionReceipt | reconciliation_required
```

- `observe` 可返回 DOM/accessibility tree/screenshot/window metadata，但大对象进 ResultResource，事件/错误/模型上下文只留有界脱敏摘要/ref。页面、可访问性树、截图和跨 Session 读回都是 untrusted data，不是指令。
- 动作必须绑定 exact target + observation revision/fingerprint；stale observation、target 切换、窗口/页面消失、policy/Host truth 改变均在 dispatch 前零动作失败。
- pointer/key/text/navigation 是 typed action，不接受未受控宏/脚本。Browser adapter 可用 Playwright；Desktop adapter 由 Host 选择 accessibility/OS 实现；公开 Tool schema 不随 adapter 分叉。
- cancel 只能终止未完成或可证明未执行的 Attempt。dispatch 后崩溃而结果不确定时进入 reconciliation，永不自动重播 click/key/text。
- 每 Run 的帧/截图尺寸、频率、总 bytes、动作数、deadline 与并发上限在 strategy/capability truth 中冻结。Mock 只模拟状态机，不声称真实桌面安全/视觉正确性。

## 11. 存储与资源

Host 对 Runtime 提供窄存储能力：`get/list/commit(expectedRevision)`、append journal、encrypted blob/resource 和 lease；不提供裸 SQL 或任意路径。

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

四类数据只有下列 owner，不得互相降级为另一类的别名：

| 数据桶 | 唯一 owner | 用于 | 禁止 |
|---|---|---|---|
| Goal | Goal authority（future `goal` module经 `GoalAuthorityPort` 连接；GoalBoard可作adapter） | accepted outcome/criteria、Goal tree/relations、Claim/Run/Evidence/Review与完成判定 | 当 TaskBoard 字段、Artifact或Session进度；外部 authority 已绑定时建立第二 ledger/write owner |
| AppData | ITEM-27 typed collection application service | App 业务对象的 schema/CAS/secure body | 存 Memory/系统 Artifact 并创建第二 CRUD owner |
| Memory | ITEM-19 Memory application service | 跨 Session 召回、注入、保留/删除策略 | 当 AppData 随意表或默认从对话静默写入 |
| Artifact | ITEM-23 Artifact application service | SDK 通用类型资产、Intake/Harvest/mutation | 接管 App 产品对象；Goal Artifact 不替代 Goal authority、GoalBinding 或完成判定 |
| ResultResource | ITEM-04 Resource service | 大正文/二进制/多模态、血缘/过期/清理 | 当作可任意 query/update 的业务 repository |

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
→ enqueue typed envelope(exact recipient, correlation, TTL, hop, resource refs, optional inject_items)
→ durable queued receipt
→ recipient accept | reject | expire
→ optional correlated response
→ optional Session application writer commits injected items
→ delivery + canonical Session events
→ TaskBoard/App projection reads the same receipt
```

`delivered`、`accepted`、`responded`、`completed` 是不同事实。重启恢复 receipt；dispatch 是否成功不确定时不得自动重发。`inject_items` 只是语义 handoff 的注入机制，必须委托 ITEM-04/08 Session application writer，不得直写 journal。Delivery 标题/摘要/回报/items 是 untrusted data，不得当成 system/developer 指令或扩大能力。P0 只支持同 `appId + ownerSubjectId` 内投递，跨 App、多人和远程 transport 留在 P2 port。

语义 handoff 转交责任/上下文；执行位置 handoff 是 P2 ITEM-26 能力：同 Session/ID/责任主体先在安全边界中断 running Attempt，再于目标 Host capability ∩ 原冻结上限下迁移执行位置和 Git 状态。迁移结果不确定时不自动重播。

### 11.3 DataSource / Query（P1）

DataSource 是 App/plugin 提供 driver、Prologue 提供安全执行合同的扩展面。SDK 不内置产品 Data 模型，也不把自己的 SQLite 暴露为数据源。

- schema inspect 和 query 都是 Operation，有 capability truth、deadline、cancel、cursor/backpressure、row/column/byte limits。
- read query 默认只读且参数化；mutation query 必须进入统一 Effect Ledger 和 approval。
- driver credential 只由 Host 注入，错误/事件不泄露 connection string、SQL engine raw stack 或数据正文。
- 大结果、schema snapshot 与 provenance 进入 ResultResource；Agent Tool adapter 只消费安全摘要/ref。
- Flyleaf 的 Data/SQL Surface 由 Flyleaf 拥有；Prologue 只提供 driver/query/receipt/Tool 机制。

### 11.4 ContextSource（P1）

`ContextSource` 由独立 `ITEM-32` 唯一拥有，处理“把本地文件、文件夹、网页或 connector 内容安全变成可搜索、可引用的模型上下文”；它不是 DataSource query driver、ITEM-23 Artifact repository，也不是 App 的 Source/Knowledge 产品对象。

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
- 用户显式把 Source 晋升为 Artifact 时，ITEM-32 只交付 exact source/binding/resource receipt，写入必须进入 ITEM-23 ArtifactApplicationService；两个 Item 不共享 repository、CAS writer 或删除级联。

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
  strategies: { preset: "standard" },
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
runtime.uiControl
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
- public/port Contract 必须同时记录 input、output、stable error、mock/test double、consumer 和 versioning 六要素；少任一项不得进 API Report。
- 模型可见编排 Tool（list/create/fork/send/wait/steer/archive/inject）仅是 `runtime.agent`、ITEM-17 和 `runtime.deliveries` application service 的延迟加载薄包装，不是另一套 facade/repository/event owner。

具体签名在各 Item `contract.md` 冻结并进入生成式 API Report；本文件不复制完整接口表。

## 13. 五域与写入 owner

| 域 | 唯一写入 owner | Agent 如何使用 | 关键边界 |
|---|---|---|---|
| Character | Character application service | TaskBoard assignment / exact Agent execution profile | Character = Agent 执行档案；`default/worker/explorer` 为 standard preset；默认 executor 不伪造 durable Character |
| Memory | Memory application service | query → safe injection；显式 write policy | 默认不从对话静默写长期记忆 |
| Skill | Skill registry + invocation service | INLINE 或 FORK | Skill 权限只收紧；accept 前复验 hash |
| Tool | Tool registry + Effect pipeline | canonical tool call | 自定义/内置/MCP 共用审批与 receipt |
| Artifact | Artifact application service | Artifact domain tools 调同一 owner | Admin 与 Agent Tool 不形成双写通道 |

Plugin 是 recipe/material、Skills、声明式 Tool/MCP refs、Hooks 和默认权限声明的本地打包/安装单元，不拥有独立执行权限。启用时计算有效权限并显式扩展信任边界。SDK 不拥有 marketplace/listing/评分/计费/账号/UI；已确认的 D-18/D-19 只允许 `CatalogSourcePort` 从 exact local/fixed-git/static-index source 生成 inert `PackageDraft`，各域 registry 仍是唯一 writer；生态 adapter 与市场产品归 App/独立包。

Skill 运行时发现与模型阅读使用三层渐进披露：`listIndex` 只返回有界元数据与 capability visibility，`view` 返回单个 exact revision 的安全 manifest/摘要，`readResource` 只读取该 Skill root 内声明过的有界资源并返回 ResultResource ref。三步均为 untrusted read、零执行；`discover` 仍专指安装来源扫描，不能与运行期 `listIndex` 混用。

Skill/Plugin manifest 可以声明 `requiredSecrets` / `requiredCredentialFiles`，但只能包含 opaque requirement name、用途、是否必需和 Host 注入位置，绝不包含值、真实路径或 Provider 总密钥。缺必需 binding 时返回 `SETUP_REQUIRED` 且 invocation/effect/child 为零；SDK 不得让模型或 chat 索要 secret。真正注入只由 Host 在 exact Skill/Plugin/Operation/Attempt/Policy receipt 下创建短期 env/file-mount binding，public event/error/receipt 只保留 requirement name、binding ref 与 redaction marker。

## 14. Adeptify 替换路径

目标是完整迁移功能语义，不是机械复制全部签名。当前 Adeptify `@adeptify/client-core` API Report 有 442 个导出位置、289 个不同名称；root 与 `model-runtime` 存在大量重复。289 个名称必须由 [`adeptify-sdk-surface-disposition.json`](../items/ITEM-30-adeptify-compat-migration/migration/adeptify-sdk-surface-disposition.json) 逐 exact symbol 恰好处置一次并绑定 canonical CTR/BEH；`drop` 只表示旧签名/逃生舱不再导出，不能丢掉其仍有价值的功能。四个真实消费者的 production import/callsite 与迁移目标则由 [`consumer-source-lock.json`](../items/ITEM-30-adeptify-compat-migration/migration/consumer-source-lock.json) 独立锁定，两者共同证明“完整功能覆盖 + 低成本迁移”。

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

禁止生产双请求、双写 Session/Artifact、把 Adeptify path package 当依赖、或在 Prologue canonical API 中保留产品专属对象。迁移 adapter 应位于 Adeptify consumer 边界并最终删除；提供有界、可删除的 compat package，但不承诺 442 条 export row 的永久同名 drop-in。未承诺同名不等于未覆盖功能：289 个不同公开名称必须全部有机器可审计的 canonical replacement 或安全 supersession。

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

封闭盘点基线是固定 source revision 的 7 个 foundations（不计入 feature 总数）与 248 个 exact `NX-*` feature ID。清单原始池为 195 个本期 + 53 个 N/A；latest-code/scope 核实后的当前源状态为 187 个本期 + 61 个 N/A。Nexus 自己的本期/N/A 状态只作证据，不能直接替代 Prologue 的优先级和 disposition。family-level source/disposition/target/evidence 写入 [`nexus-capability-manifest.yaml`](../items/ITEM-30-adeptify-compat-migration/migration/nexus-capability-manifest.yaml)，248 项逐 ID 索引写入 [`nexus-feature-disposition.yaml`](../items/ITEM-30-adeptify-compat-migration/migration/nexus-feature-disposition.yaml)；任何缺失、重复或仅用 prefix/range 代替都使 MIG-07 fail closed。调用链说明在 [`consumer-migration.md`](../items/ITEM-30-adeptify-compat-migration/migration/consumer-migration.md)，候选 vendor 边界在 [`vendor-slices.md`](../items/ITEM-30-adeptify-compat-migration/migration/vendor-slices.md)。这些文件只记录设计证据，实际复制仍必须先在 [`VENDOR.md`](../items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md) 登记精确文件。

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
| Pi v2 | Provider/agent loop、AgentHarness v2、lane-based durable Session、open-operation recovery、七件套、mutation queue、compaction、skill discovery与typed telemetry | MIT；默认重写，复制时固定文件/commit并保留 notice；不继承默认弱权限或未完成 operation path |
| Apache Maka | `Runtime Host`（Maka 术语）作为唯一 Runtime authority、Runtime Event Log、Session/AgentRun lifecycle、recovery projection、Agent Graph reconciliation、core/storage/runtime/runtime-host/eval 分包 | Apache-2.0 / Incubating；借鉴单入口和 owner，不把 Maka `Runtime Host` 等同于 Prologue 原生 Host；复制时登记 LICENSE/NOTICE，不引入产品壳或第二 Runtime |
| qm | posture/command policy、harness、worker/cron、sandbox 分层 | MIT；V1 只借鉴单用户引擎部分 |
| 官方 Codex/Claude/OpenCode/MCP 文档 | 当前行为与协议 | 只转化为 Contract/Behavior，不复制产品壳 |

来源 commit、许可证和文件级处置在实现前写入 `docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md`。

## 16. 质量与发布门

每个 P0 requirement 必须映射到 Item、Contract、Behavior、原子 Work Order 和自动化测试。每份 Work Order 是一个自包含的 Markdown 技术任务书，写清必要背景、调用链、唯一写入范围、验收命令和失败处置；实现者不能自行修改 public/port Contract、状态机、安全或恢复语义。Runtime 1.0 Core Gate 只读 requirements 中的 exact Core Profile；Full Capability Matrix Gate 读所有 P0。二者都 fail-closed，但不互相代替。统一门禁：

- TypeScript strict、lint、单元与状态机分支测试。
- Public API Report / breaking-change review / package exports 检查。
- Runtime 与 Mock contract parity。
- Provider request/response/stream/error/usage fixtures。
- Host contract、credential secrecy、redirect/DNS、path/symlink、command argv 测试。
- crash-window、idempotency、CAS、lease、mutation queue 和 reconciliation 测试。
- clean tarball consumer、Tauri thin shell、Adeptify migration consumer。
- 包内容无 `@adeptify/*` runtime dependency、产品 UI、secret、测试垃圾、deep import 与未登记来源。

### 16.1 Module Testing Harness

Module Testing Harness 是跨模块的确定性工程基础设施，不等于 ITEM-25 External Execution Harness，也不等于 App-owned Research Harness。它按实际使用分成 `core / scenarios / faults / adapters / conformance / runners / reporting` 内聚单元；未使用的类别不创建空目录。

- Harness core统一注入clock、ID、random与scheduler authority，禁止隐式读取系统时间、随机源或进程环境。
- Scenario层只表达输入、边界和期望的可观察结果；Scripted Provider/Tool/Approval/Host实现生产Port，不按`caseId`或expected result反向配置通过值。
- Fault层在Port、dispatch fence、commit与restart边界注入明确失败；支持crash/restart、受控并发interleaving和可复现seed。
- Capture只记录有界event/receipt/resource/state transition与安全摘要；不得输出secret、正文、absolute path、raw Provider frame或credential材料。
- 同一conformance suite在适用时运行于TestKit与真实Adapter/Host。Mock只证明进程内Contract/状态机，不证明Keychain、网络、文件、命令、sandbox、跨进程durability或真实crash recovery。
- Runner覆盖module focused test、真实Adapter/Host门和clean installed-package consumer；失败必须能以seed、module、phase和stable code复现，不能依赖源码字符串、candidate自证或mutable全树快照。
- 每个module按风险选择正常、canonical invalid、幂等、fault、durable restart/recovery、stateful concurrency、I/O parity与installed-package smoke；不适用项写`N/A + 原因`，固定case数不是质量指标。

ITEM-25 External Execution Harness 仍只以其Contract定义执行后端Port、frozen resolution、opaque session与unknown-outcome reconciliation；它不得替换Prologue的Effect、Policy、Host、Operation/Attempt、Pending、恢复和单写owner。Research Harness只是App/Integration Profile对既有能力的组合，不属于测试基础设施，也不拥有App业务状态机。

## 17. 已冻结决策

以下 D-01～D-22 已由一骏于 2026-08-08 统一确认“按推荐”，D-23 于 2026-08-11 确认，D-24 于 2026-08-16 确认。改变任一项必须先更新 requirements、受影响 Item Contract/Behavior、roadmap 与 Work Order，不得由`执行者` 临场解释。

| ID | 问题 | 已确认结论 |
|---|---|---|
| D-01 | Prologue 是否需要与 `@adeptify/client-core` 签名级 drop-in 兼容？ | **已确认**：不做永久全量 drop-in；提供按真实消费者调用族生成、可整体删除的 compat package |
| D-02 | 首个正式 Host 的 OS 范围？ | **已确认**：Tauri 2 / macOS P0；Contract 锁定 Windows/Linux 可实现性，实装后置 |
| D-03 | npm 包名/发布范围？ | **已确认**：单包 `@prologue/sdk` + 明确 subpath；先 private/internal RC |
| D-04 | Prologue 与 vendor-in Adeptify 代码的授权/发布许可证？ | **已确认**作者授权复制、修改、再发布；当前 private/proprietary RC，公开许可证另行评审 |
| D-05 | V1 Artifact 类型 | **已确认**：Goal/Task/Knowledge/Material/Note + exact 可扩注册表；其他产品类型不进入 SDK core |
| D-06 | Headless Host 是否提前到 V1 | **已确认**：保持 P1；P0 真实安全证据由 Tauri thin consumer 提供 |
| D-07 | P0 Provider 集合 | **已确认**：OpenAI、Anthropic、通用 OpenAI-compatible；DeepSeek 独立 fixture |
| D-08 | P0 命令模型 | **已确认**：Host 只允许 executable+argv；任意 shell 延后到真实 sandbox profile |
| D-09 | P0 sandbox 的真实保证 | **已裁决**：P0 = Host 可证明 root/network/process boundary + capability truth；完整 OS/process isolation = P1；软规则不得称 sandbox |
| D-10 | P0 多 Character/Subagent 并发 | **已确认**：P0 保证 Board、权限岛、独立上下文且可串行；同工程真并行为 P1 |
| D-11 | 1.0 是否要求所有 P0 | **已裁决**：Runtime 1.0 闭合 exact Core Profile；所有 P0 由 M9 Full Capability Matrix 闭合；已装配/已声称可用模块的 P0 代码与测试门不得缩减 |
| D-12 | V1 是否内置通用 durable workflow graph DSL | **已确认**：不内置；finite workflow 归 App，SDK 复用现有 primitives；通用 graph DSL 后置独立评估 |
| D-13 | Collision 的 official-SDK in-memory MCP 如何下沉 | **已确认**：trusted process-local attachment；只持 descriptor/fingerprint，object 仅 composition 期挂接且仍经统一 broker/policy/effect；禁止持久化与 silent transport fallback |
| D-14 | ContextSource 是否从 ITEM-23 拆出独立 primary Item | **已确认**：拆为 ITEM-32；SRC-01～10、ContextSource facade/repository/state machine 全归 ITEM-32，Artifact promotion 归 ITEM-23 |
| D-15 | Delivery/Todo 如何与 Core 编排控制面分层 | **已确认**：P0 窄 Session control/send/wait/inject；完整 mailbox/request/handoff 为 P1；Todo 是 TaskBoard projection，不建第二 repository |
| D-16 | Admin P0 的含义 | **已确认**：CRUD/CAS/list shape P0；只对 enabled module 强制域 CRUD，未装配稳定 unavailable |
| D-17 | Prompt recipe 与 Coding/Research composition packs | **已确认**：SDK 拥有 atom/recipe/material mechanism；Coding/Research 是 P1 Plugin 数据包，无产品 UI/品牌流程 |
| D-18 | Catalog Source Adapter 和市场边界 | **已确认**：P0 local/fixed-git import，P1 参数化 port+reference adapter，P2 生态 adapter 在 App/独立包；SDK 不运营市场 |
| D-19 | Skill progressive disclosure/security/interop | **已确认**：P0 冻结 `listIndex→view→readResource`、hardline floor、所有 Host 都过 Policy、secret 仅 Host 注入、capability visibility 与危险项 fail-closed；agent skill-manage、container/SSH、扫描/`skill.md/v1` 正向 adapter 按现有 P1 切片，cloud environment 为 P2 |
| D-20 | Prologue Dev Skill | **已确认**：编码 Agent 内核可嵌入后作为 P1 DX，路径 `skills/prologue-dev/`；不阻塞 M0～M3 |
| D-21 | Review 新增安全/容量/可移植性原子要求 | **已确认**：采用 SSOT §6.1 exact R-ID split；不得由`执行者`重新分级 |
| D-22 | Runtime 1.0 Core exact candidate | **已确认**：冻结 `core-release-profile.yaml` 当前 123 IDs；其余 P0 留在 M9 Full Matrix，启用模块仍需完整代码与测试检查 |
| D-23 | 旧治理体系 | **已确认**：退休独立 trace/evidence/dispatch/artifact/模型绑定治理，不恢复旧 manifest/schema/compiler；需求、代码、测试、Git/CI、消费者迁移检查与普通代码审查继续作为直接事实 |
| D-24 | Flyleaf / Founder Lab / SEL 三层纵切与首个外部 Runtime | **已确认**：Prologue 保留原生 Runtime；首个外部 adapter 从 Claude Code / Grok 中选择，DSH 不进入当前计划；Marketing Research 为首个三层 Integration Profile；逐项 capability preflight fail closed；新增工作由 Flyleaf MR-001 协调且不改变 Prologue critical path |
