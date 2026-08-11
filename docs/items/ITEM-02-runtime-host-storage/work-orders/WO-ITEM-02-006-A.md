# WO-ITEM-02-006-A Runtime lifecycle source types 与 total-budget scheduler amendment

> 本文件只建立 `WO-ITEM-02-007` 所消费的 source types/scheduler；不实现 Runtime lifecycle state machine。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-006-A` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 直接前置 | `WO-ITEM-01-011`、`WO-ITEM-02-002-C` 均验收完成 |
| 后继 | `WO-ITEM-02-007` |
| 冻结设计版本 | ITEM-01 plan `1.0.0-rc.15`、contract `1.0.0-rc.16`；ITEM-02 plan `1.0.0-rc.15`、contract `1.0.0-rc.17`、behavior `1.0.0-rc.12` |

## 1. 功能与目标

在 lifecycle 实现之前建立两个单一职责 source owner：

1. `composition/runtime-contract.ts` 唯一声明六个 Runtime public types；
2. `kernel/lifecycle-scheduler.ts` 唯一实现 startup/shutdown total-budget 与 startup `AbortSignal` race。

用户结果：`WO-ITEM-02-007` 执行者只能 type-import 一套 Runtime types，并对整条 startup 和整条 shutdown 各调用 scheduler 一次；不会自行选择每阶段重置 deadline、解析 exception 文本或认为 timeout 取消了 Host mutation。

## 2. 必要背景与系统边界

### 2.1 唯一允许读取的 accepted source

```text
packages/sdk/src/host/contract.ts
packages/sdk/src/host/errors.ts
packages/sdk/src/kernel/identity.ts
packages/sdk/src/kernel/clock.ts                 # WO-ITEM-02-002-C accepted
packages/sdk/src/composition/capability-presets.ts  # WO-ITEM-01-011 accepted
packages/sdk/src/composition/capability-truth.ts    # WO-ITEM-01-011 accepted
```

最后两个 current-registry seams 只是前置存在性/依赖边界；本任务不导入、调用或修改它们。

### 2.2 非目标

- 不实现 `createRuntime`、controller、operation gate、attach stack、shutdown receipt 生成或 late cleanup。
- 不修改 Host/identity/clock/current-registry source，不增加 timer Port 或 public scheduler。
- 不修改 package entrypoint/exports/package metadata/API report；public binding 要等 WO-007 accepted 后由 ITEM-01 source-binding revision 单独处理。
- 不使用 Date/timeOrigin/environment 作 budget truth，不取消、重放或调和 durable mutation。
- 不生成 artifact/evidence/manifest。

## 3. 架构位置与调用链

```text
App adapter
→ createRuntime / lifecycle controller                 # WO-007
→ Runtime types imported from runtime-contract.ts      # 本任务
→ lifecycleScheduler.race(one whole chain thunk)       # 本任务
→ completed | failed | deadline | cancelled
→ lifecycle maps branch + observes late settlement     # WO-007
```

types owner 不持有状态；scheduler 只决定 JS 等待终点，不产生 Runtime error、receipt 或 cleanup。

## 4. 技术逻辑

### 4.1 Runtime type source owner

`packages/sdk/src/composition/runtime-contract.ts` 唯一 source-export下列六个 symbol，shape exact 复制 ITEM-02 Contract：

```ts
export type RuntimeState = "starting" | "ready" | "stopping" | "stopped" | "failed";

export interface Runtime {
  readonly identity: RuntimeIdentity;
  readonly state: RuntimeState;
  readonly hostCapabilities: HostCapabilityManifest;
  readonly capabilityTruth: RuntimeCapabilityTruthReceipt;
  shutdown(input: { readonly deadlineMs: number }): Promise<ShutdownReceipt>;
}

export interface RuntimeAdapter {
  readonly module: RuntimeModuleId;
  readonly adapterId: string;
  readonly version: string;
  readonly fingerprint: string;
  readonly requiredCapabilities: readonly HostCapabilityRequest[];
  attach(input: Readonly<{
    identity: RuntimeIdentity;
    host: PrologueHost;
    operations: RuntimeOperationGate;
  }>): Promise<RuntimeAdapterAttachment>;
}

export interface RuntimeOperationGate {
  begin(ref: ExactRef<"operation">): Readonly<{ complete(): void }>;
}

export interface RuntimeAdapterAttachment {
  readonly module: RuntimeModuleId;
  readonly adapterId: string;
  readonly fingerprint: string;
  detach(): Promise<void>;
}

export type ShutdownReceipt = Readonly<{
  readonly schemaVersion: 1;
  readonly storageFlushed: boolean;
  readonly unfinishedOperationRefs: readonly ExactRef<"operation">[];
  readonly incompleteAdapterIds: readonly string[];
  readonly completedAt: ClockReading;
} & (
  | { readonly state: "stopped"; readonly errorCode?: never }
  | { readonly state: "failed"; readonly errorCode: "SHUTDOWN_TIMEOUT" | "SHUTDOWN_INCOMPLETE" }
)>;
```

该文件只用 type imports，不重声明 Host/identity/module/capability/ref/clock types，不包含 factory、state 或 package export 配置。

### 4.2 Scheduler source owner

`packages/sdk/src/kernel/lifecycle-scheduler.ts` 唯一 source-export：

```ts
export type RuntimeLifecycleBudgetOutcome<T> =
  | Readonly<{ status: "completed"; value: T }>
  | Readonly<{ status: "failed"; reason: unknown }>
  | Readonly<{ status: "deadline" }>
  | Readonly<{ status: "cancelled" }>;

export interface RuntimeLifecycleScheduler {
  race<T>(input: Readonly<{
    phase: "startup" | "shutdown";
    deadlineMs: number;
    signal?: AbortSignal;
    operation: () => Promise<T>;
  }>): Promise<RuntimeLifecycleBudgetOutcome<T>>;
}

export function createRuntimeLifecycleScheduler(): RuntimeLifecycleScheduler;
```

### 4.3 Scheduler 固定顺序与边界

1. closed-exact 验证 input；`deadlineMs` integer `1..300000`，`operation` 必须是 function，shutdown 禁止 signal，startup signal 只允许真实 `AbortSignal` 或缺省。
2. startup signal 已 aborted 时，在调用 operation thunk 之前返回 frozen `cancelled`，operation/Host call 为 0。
3. 只用相对 monotonic timer 机制和 signal listener 建立一次 race；operation thunk 最多调用一次。
4. sync throw/Promise reject 返回 frozen `failed` + original reason；scheduler 不读 reason name/message/stack，不转 RuntimeHostError。
5. first terminal branch 决定唯一 frozen outcome，清理 timer/listener；late settlement 不二次变更 outcome。
6. scheduler 不主动 abort operation、不声称 Host mutation 已取消。late settlement/cleanup 由 WO-007 controller 的固定 matrix 处理。

consumer 规则：每条 startup 和 shutdown 最外层各调用 `race` exact 一次，必须把整条异步链放入一个 thunk；不允许逐 stage 调用、重置 deadline 或用 `Promise.race` 建立第二 budget owner。

## 5. Contract

### CTR-ITEM-02-001

- **Surface：** six Runtime source types in `composition/runtime-contract.ts`; internal lifecycle budget scheduler in `kernel/lifecycle-scheduler.ts`
- **输入 / 输出：** type-only Runtime shapes；closed phase/deadline/signal/operation thunk → frozen `completed/failed/deadline/cancelled` outcome
- **稳定错误：** invalid scheduler input rejects with central `RUNTIME_OPTIONS_INVALID` before operation；operation rejection remains internal `failed.reason`
- **Mock / 消费方：** focused scheduler/type test；WO-007 createRuntime/controller and trusted lifecycle tests
- **版本：** Runtime types follow SDK SemVer；internal outcome/input/one-total-budget semantics require ACT-006-A/007 review

- Runtime type compatibility 随 SDK SemVer；六个 public types 的 field/union/optional semantics 变更是 contract review。
- scheduler 是 internal source Contract；outcome branch、input grammar、single-thunk/one-total-budget 语义变更需重签 ACT-006-A/007。
- `ShutdownReceipt` 是 discriminated closed union；`stopped` 禁止 own `errorCode`，`failed` 必须有且只有两个稳定 code 之一。
- `reason: unknown` 只在 internal scheduler outcome 传递；public Runtime error/receipt 不得暴露 raw reason。

## 6. 行为与边界

| 场景 | 结果 |
|---|---|
| operation resolves first | exact frozen `completed` |
| operation throws/rejects first | exact frozen `failed`; reason identity internal-only |
| deadline first | exact frozen `deadline`; late operation不改 outcome |
| startup already aborted | `cancelled`; operation invocation=0 |
| startup later aborted | `cancelled`; timer/listener disposed |
| shutdown carries signal / invalid deadline/input | Promise rejects with central `RUNTIME_OPTIONS_INVALID` before operation |

**允许修改**

- `packages/sdk/src/composition/runtime-contract.ts` (create)
- `packages/sdk/src/kernel/lifecycle-scheduler.ts` (create)
- `packages/sdk/test/item-02/runtime-source-contract.test.ts` (create)

**禁止修改**：上述清单外全部文件；尤其是 `create-runtime.ts`、`lifecycle.ts`、Host/clock/current-registry、package exports/API report/package metadata、artifact/evidence/manifest。

## 7. 验收

| Case | 触发 | 期望 |
|---|---|---|
| CASE-01 | type fixture imports six runtime symbols | 只由 `runtime-contract.ts` 解析 |
| CASE-02 | stopped receipt 携带 errorCode / failed receipt 缺 code | typecheck fail |
| CASE-03 | completed/failed/deadline race | first terminal branch frozen，thunk exact once |
| CASE-04 | already-aborted startup | operation exact zero |
| CASE-05 | later abort + late resolve/reject | one cancelled outcome，无 unhandled rejection |
| CASE-06 | invalid input/shutdown signal | operation zero，safe validation error |
| CASE-07 | inspect source/package map | 无 Date/timeOrigin，无 package export 改动 |

### Definition of Done

- [ ] Runtime types 只在 exact owner 声明一次，source 不含 state machine。
- [ ] scheduler exact surface/closed validation/frozen outcome 与 one-thunk semantics 验收。
- [ ] already-aborted signal 在 operation 前截断，late settlement 不修改 outcome。
- [ ] package exports/API report、lifecycle product source 和 accepted predecessors 无改动。

### 必跑命令

- **VAL-ITEM-02-021** `corepack pnpm exec vitest run packages/sdk/test/item-02/runtime-source-contract.test.ts` (cwd `.`, timeout 120s, exit 0)
- **Scoped typecheck** `corepack pnpm --filter @prologue/sdk typecheck` (cwd `.`, timeout 120s, exit 0)

## 8. 失败与恢复

两个前置未验收、source 漂移或需要改 Runtime public shape/current-registry/Clock Contract 时，零产品写入并报告 `contract_review_required`。scheduler test 失败不得通过使用 wall clock、解析 exception 或放宽 one-total-budget 解决。此 pure wait primitive 不负责恢复 durable effect。

## 9. 开工顺序

1. 确认 `WO-ITEM-01-011`、`WO-ITEM-02-002-C` 均 accepted，核对第 2.1 节 source。
2. 只创建三个 allowlist 文件；先固定 type/scheduler tests，再实现 exact sources。
3. 运行 VAL-ITEM-02-021，检查无 package export/lifecycle/predecessor drift。
4. 报告改动、测试和未决项；验收后才解锁 WO-007 execution。
