# WO-ITEM-27-009 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-009` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |

## 当前结论

**不可开始开发。** 不得标 `ready/ready`。不得创建或冻 `WO-ITEM-27-009-E`。Plan `ACT-009` 的单一 outcome 是 public facade **和** composition module（`src/public/app-data/**`、`src/composition/app-data-module.ts`），验证含 API Report / `@prologue/sdk/app-data` export；共享 export 归 ITEM-01。

| 精确 blocker | Owner | 状态 |
|---|---|---|
| `CTR-ITEM-01-001` source-binding / export | ITEM-01 | `@prologue/sdk/app-data` 仍是 current 20 个 `unavailable` 之一；current 15-module registry 的 `app-data` 行是 `ENTRYPOINT_SOURCE_UNAVAILABLE`。source 文件存在 ≠ `implemented` |
| `runtime.appData` 装配 | ITEM-01 / ITEM-02 | `Runtime` 无 `appData` 字段；`create-runtime.ts` / package barrel / API Report 禁止 ITEM-27 并发写入 |
| Public DTO 未冻 | ITEM-27 | Contract §1–2 只是后继 target。仓库里没有 `RegisterAppDataCollectionInput` / `CreateAppDataInput` / `AppDataAtomicBatchInput` 等实现类型 |
| `CTR-ITEM-27-008` Operation | ITEM-04 + 27 leftover | target `AppDataRuntime` 的 `migrate` / `export` / `import` / `purge` 返回 `OperationHandle`。009-A/B 已写明全量 009 等 Operation |
| `CTR-ITEM-12-005` / `app-data@1` / 008 Host | ITEM-12 / ITEM-02 / 008 | 与 [`WO-ITEM-27-008`](./WO-ITEM-27-008.md) 相同。27 不得发明 Host command |

独立切片 [`WO-ITEM-27-009-A`](./WO-ITEM-27-009-A.md)～[`009-D`](./WO-ITEM-27-009-D.md) 已验收 **source-internal** application module（六键 + 可选 `secure` / 可选 Memory `commit`，`hostAdapter==="unavailable"`）。**本页仍 `incomplete/blocked`，不得标 ready。**

2026-08-19 leftover 核对：**否决 `009-E`。** 字母下一空位是 `E`，保留给 blocker 关闭后的 fresh 设计，现在不得建文件、不得标 ready。

不能冻的理由（任一已足够；本次同时成立）：

1. 父页未关的真实半边是 **可观察的 public / composition**（`@prologue/sdk/app-data` 或 `runtime.appData`），不是再装配一次 009-D。
2. 该半边必须绑 ITEM-01 export / `create-runtime` 才能按 Contract 观察。deep import `src/public/app-data/**` 不算 public；ITEM-01 明确：目录、`export {}`、import success 都不是 capability evidence。
3. Memory-only `createAppDataApplicationModule({ memoryCommit: true })` 已由 009-D 验收。再包一层 composition / 改名 factory **过薄**，不构成独立 leftover 半边。
4. 若把 target `AppDataRuntime` 缩成「不要 Operation、不要 Runtime owner」的第二套 facade，会静默改 §2，且仍无法证明 public 边界。

已占用 fixture（后继不得复用）：`FX-ITEM-27-020`（superseded）、`024`、`030`、`032`（009-A～D）；`FX-ITEM-27-031`（008-A）。001-A～D 已用到 `033`～`036`。

12-005 / 008 Host / `app-data@1` / 10-002 不得借本页标 ready。

### 0.1 2026-08-19 leftover 核对（本轮；不冻）

对照 009-A～D accepted + 008 leftover：**仍否决 `009-E`。** 字母下一空位是 `E`，保留给 ITEM-01 export / `runtime.appData` / public DTO / Operation 关闭后的 fresh 设计。现在不得建文件、不得标 ready。不解 blocker。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| source-internal module（六键 + 可选 secure + Memory commit） | **已关，不再切** | 009-A～D 已验收。`hostAdapter==="unavailable"` |
| 再包 009-D 一层 composition / 改名 factory | **过薄，不新建** | 无新可观察 public 行为。deep import 不算 `@prologue/sdk/app-data` |
| public facade / `runtime.appData` | **不能冻** | 必须绑 ITEM-01 export / `create-runtime`。current 20 个 `unavailable` 之一；`Runtime` 无 `appData` 字段。ITEM-01：目录、`export {}`、import success 都不是 capability evidence |
| 缩成「不要 Operation、不要 Runtime owner」的第二套 facade | **禁止** | 静默改 §2，仍无法证明 public 边界 |
| 把 008-A Memory commit 再挂一次 | **过薄** | 009-D 已可选装配。不解 008 Host |

已占用 fixture 不得复用：`020`（superseded）、`024`、`030`、`032`、`031`、`033`～`036`。本 leftover 没有产品 allowlist、没有新 CTR/FX。页首保持 `incomplete/blocked`。

### leftover remaining unique（2026-08-24；009-A～D accepted；KEEP_BLOCKED）

27-008 leftover remaining unique KEEP_BLOCKED Host topology。本页 009-A～D 已关 source-internal module。本 leftover remaining unique **不是**再装配 009-D。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| wrapping 009-D composition / 改名 factory | **过薄** | `hostAdapter==="unavailable"`。deep import 不算 `@prologue/sdk/app-data` |
| type-only `AppDataP0PartialV1` 把 009-D 六键当 public | **过薄 / 第二事实源** | Plan 单一 outcome 是 public facade **和** composition，验证含 API Report。ITEM-01：目录、`export {}`、import success 都不是 capability evidence |
| public facade / `runtime.appData` | **不能冻** | `@prologue/sdk/app-data` 仍 unavailable；`Runtime` 无 `appData`。必须绑 ITEM-01 export / `create-runtime` |
| 缩成不要 Operation / Runtime owner 的第二套 facade | **禁止** | 静默改 §2 |

**leftover remaining unique exact：** ITEM-01 `@prologue/sdk/app-data` implemented cut + `runtime.appData`；public DTO；`CTR-ITEM-27-008` OperationHandle for migrate/export/import/purge；008 Host / `app-data@1`。这些外国事实关不了本 leftover。

**KEEP_BLOCKED。** 否决 `009-E`。页首保持 `incomplete/blocked`。不得把 008 / 009 整页标 ready。本 leftover 没有产品 allowlist、没有新 CTR/FX。迁移分类=`全新实现`（本 leftover 不冻；不得绕过 ITEM-01 export）。

## 1. 功能与目标

Implement ITEM-27 Action 9 AppData boundary.

> 这是候选描述，不代表 Contract 已冻结。

## 2. 必要背景与系统边界

待设计：说明为什么做、处于哪一层、真实消费者、上游/下游 owner，以及明确不做什么。全量 009 仍等 ITEM-01 export 与 Operation；不得用 009-A～D 的 Memory module 冒充 public。

## 3. 架构位置与调用链

待设计：给出实际组件、输入输出、副作用边界，以及从 public/application/domain/port/adapter 到 receipt/event 的完整调用链。目标链是 `App adapter → @prologue/sdk/app-data | runtime.appData → application module → Port`；当前只验收到 application module。

## 4. 技术逻辑

待设计：写清模块职责、关键算法和顺序、状态转换、幂等/并发/失败/恢复机制，以及禁止的替代实现。禁止 Host-private 表，禁止发明 `app-data@1`。

## 5. Contract

待设计：逐项写出本任务消费或产出的 Contract，包括 input、output、stable error、Mock、consumer 和 versioning。

Contract 未完成前不得编码；实现者不能自行补猜公共 API 或 Port 语义。§1–2 仍是 target，不是本页 implementation Contract。

## 6. 行为与边界

待设计：覆盖正常、校验失败、取消/超时、并发、崩溃恢复、安全与隐私行为，并列出唯一允许修改的文件。当前任何 `public/**`、`composition/app-data-module.ts`、ITEM-01 export、Host/`app-data@1` 产品写入都属于越界。

## 7. 验收

待设计：至少提供正向、负向、边界、恢复和并发案例，以及可直接运行的 typecheck/lint/test 命令与 Definition of Done。不得占用已用 fixture ID。

## 8. 失败与恢复

- 当前状态下任何产品写入都属于越界。
- 若已有试验代码，只能作为设计输入，不能用它反向替代 Contract 或验收标准。
- 设计完成后将本页更新为 `设计状态=ready`；前置完成后再将执行状态更新为 `ready`。
- leftover 核对不得把本页或 008 / 12-005 标 ready。

## 9. 开工顺序

1. 维护者在 ITEM-01 export / `runtime.appData` / public DTO / Operation 四条 blocker 关闭后，用 fresh context 重读 §1–2 与 009-A～D，再决定是否冻 `009-E`。
2. 评审功能目标、技术逻辑、Contract、边界、文件清单和验收案例。
3. 只有页首同时为 `ready / ready` 时，执行者才开始修改代码。
