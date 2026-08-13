# WO-ITEM-02-006-A Runtime lifecycle source types 与 total-budget scheduler amendment

> 本文件只建立 `WO-ITEM-02-007` 所消费的 source types/scheduler；不实现 Runtime lifecycle state machine。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-006-A` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 直接前置 | `WO-ITEM-01-011`、`WO-ITEM-02-002-C` 均验收完成 |
| 后继 | `WO-ITEM-02-007` |
| 迁移分类 | `借鉴 + 全新实现`；不复制 Adeptify 源码 |
| 冻结设计版本 | `WO-ITEM-01-011` 设计修订 `3`（内嵌 ITEM-01 contract `1.0.0-rc.29` / behavior `1.0.0-rc.23`）；ITEM-02 plan `1.0.0-rc.24`、contract `1.0.0-rc.26`、behavior `1.0.0-rc.22` |

## 1. 功能与目标

在 lifecycle 实现之前建立两个单一职责 source owner：

1. `composition/runtime-contract.ts` 唯一声明六个 Runtime public types；
2. `kernel/lifecycle-scheduler.ts` 唯一实现 startup/shutdown total-budget 与 startup `AbortSignal` race。

用户结果：`WO-ITEM-02-007` 执行者只能 type-import 一套 Runtime types，并对整条 startup 和整条 shutdown 各调用 scheduler 一次；不会自行选择每阶段重置 deadline、解析 exception 文本或认为 timeout 取消了 Host mutation。

## 2. 必要背景与系统边界

### 2.1 唯一允许读取的 accepted source

```text
packages/sdk/src/host/contract.ts                   # Host/Clock types；type-only
packages/sdk/src/kernel/identity.ts                 # RuntimeIdentity/ExactRef；type-only
packages/sdk/src/kernel/clock.ts                    # WO-ITEM-02-002-C accepted；仅核对前置，不导入
packages/sdk/src/kernel/runtime-error.ts            # central RuntimeHostError factory；value import
packages/sdk/src/composition/capability-presets.ts  # WO-ITEM-01-011 accepted 后；仅 RuntimeModuleId type
packages/sdk/src/composition/capability-truth.ts    # WO-ITEM-01-011 accepted 后；仅 RuntimeCapabilityTruthReceipt type
```

最后两个 current-registry source 在本任务中只提供上述两个 type；禁止 runtime import、调用、发现或修改它们。`lifecycle-scheduler.ts` 不依赖 current-registry、Host 或 Clock。无论 `host/errors.ts` 的 compatibility re-export 是否存在，scheduler 都必须直接从 `kernel/runtime-error.ts` 导入唯一 factory，不建立第二 error owner。

### 2.2 非目标

- 不实现 `createRuntime`、controller、operation gate、attach stack、shutdown receipt 生成或 late cleanup。
- 不修改 Host/identity/clock/current-registry source，不增加 timer Port 或 public scheduler。
- 不修改 package entrypoint/exports/package metadata/API report；public binding 要等 WO-007 accepted 后由 ITEM-01 source-binding revision 单独处理。
- 不使用 Date/timeOrigin/environment 作 budget truth，不取消、重放或调和 durable mutation。
- 不生成 artifact/evidence/manifest。

### 2.3 Adeptify 两轮窄查与迁移边界

- Round 1 定位的 model/capability wait 可借鉴 already/later abort、first-terminal 和 timer/listener cleanup；Tool `withTimeout` 可借鉴“waiter 结束不等于底层 Promise 被取消”。
- Adeptify Host command timeout 会终止并回收进程树，model/capability timeout 会 abort 当前 work；二者都不能直接迁移为本 scheduler，因为本 Contract 只裁决 JS 等待终点，不取消 Host/durable mutation。
- Adeptify 没有对等的六个 Runtime type owner 或可整体复用的 one-total-budget scheduler；因此 types/scheduler 全新实现，只借鉴上述行为，不做 vendor-in。retry/backoff 与 lifecycle total budget 无关，不进入本任务。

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

该文件只用下列 type imports：`kernel/identity.ts` 的 `RuntimeIdentity/ExactRef`、`host/contract.ts` 的 `HostCapabilityManifest/HostCapabilityRequest/PrologueHost/ClockReading`、以及 `WO-ITEM-01-011` accepted source 的 `RuntimeModuleId/RuntimeCapabilityTruthReceipt`。它不重声明任一上游 type，不包含 factory、state 或 package export 配置。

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

`lifecycle-scheduler.ts` 只对 `kernel/runtime-error.ts#createRuntimeHostError` 建立 value import；不导入 Host/Clock/composition source，不创建自定义 timeout/cancel error class。

### 4.3 Scheduler 固定顺序与边界

1. outer input 必须是 `Object.prototype` plain object，只有 own enumerable data properties，无 symbol/accessor/inherited/extra/missing key。startup 的 exact variant 是 `phase/deadlineMs/operation` 加缺省或真实 platform-brand `AbortSignal`；显式 `signal: undefined`、structural fake 或 shutdown 携 signal 均非法。`deadlineMs` 是 integer `1..300000`，`operation` 必须是 function。
2. 任一 invalid input 都在 thunk/listener/timer 前以 fresh `createRuntimeHostError("RUNTIME_OPTIONS_INVALID")` 无 context reject 返回 Promise；不抛裸 `TypeError`，不读 caller accessor 或 exception name/message/stack。
3. startup signal 已 aborted 时，在调用 operation thunk 之前返回 frozen `cancelled`，operation/Host call 为 0。注册 listener 后、调用 thunk 前必须再读一次 aborted，关闭 precheck→listener 之间的 lost-abort window。
4. 只用相对 `setTimeout/clearTimeout` 与 signal listener 建立一次 race；不读 `Date/performance/timeOrigin` 或返回 timestamp。operation thunk 最多调用一次，且 scheduler 不向 thunk 传 signal。
5. sync throw/Promise reject 返回 frozen `failed` + original reason；scheduler 不读 reason name/message/stack，不转 RuntimeHostError。
6. 同一 settle owner 中实际先执行的 terminal callback 决定唯一 frozen outcome；除 already-aborted 在 thunk 前必定为 `cancelled` 外，不为“同时” deadline/abort 虚构第二优先级。`completed/failed/deadline/cancelled` 每个分支都清理 timer/listener。
7. operation Promise 的 resolve/reject handler 在唯一调用链上持续消费 late settlement；outcome 已定后只 no-op，不产生 unhandled rejection、不二次变更 outcome。scheduler 不新建/abort `AbortController`、不调用 Host cancel、不声称 Host mutation 已取消；late cleanup 仅由 WO-007 controller 固定 matrix 处理。

consumer 规则：每条 startup 和 shutdown 最外层各调用 `race` exact 一次，必须把整条异步链放入一个 thunk；不允许逐 stage 调用、重置 deadline 或用 `Promise.race` 建立第二 budget owner。

## 5. Contract

### CTR-ITEM-02-001

- **Surface：** six Runtime source types in `composition/runtime-contract.ts`; internal lifecycle budget scheduler in `kernel/lifecycle-scheduler.ts`
- **输入 / 输出：** type-only Runtime shapes；closed phase/deadline/signal/operation thunk → frozen `completed/failed/deadline/cancelled` outcome
- **稳定错误：** invalid scheduler input rejects with fresh central `kernel/runtime-error.ts#createRuntimeHostError("RUNTIME_OPTIONS_INVALID")` and no context before operation；operation rejection remains internal `failed.reason`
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
| startup later aborted | `cancelled`; timer/listener disposed；underlying operation 不被 abort |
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
| CASE-03 | completed/failed/deadline race | first terminal branch frozen，thunk exact once；四分支都释放 timer/listener |
| CASE-04 | already-aborted startup | operation exact zero |
| CASE-05 | later abort/deadline + late resolve/reject | one terminal outcome，无 unhandled rejection；不 abort thunk、不调 Host cancel |
| CASE-06 | extra/missing/symbol/accessor/inherited input、fake/explicit-undefined/shutdown signal、invalid deadline | operation/listener/timer exact zero，fresh central validation error |
| CASE-07 | inspect source/package map | 无 Date/performance/timeOrigin/AbortController/Host cancel，无 package export 改动 |
| CASE-08 | signal 在 precheck 后、thunk 前 aborted | 二次 aborted 检查收口 `cancelled`，operation exact zero |

Fixture：`N/A`。本切片是 pure source contract，使用直接行为测试；不创建 fixture runner、`caseId/expected` 分派或 Host fake，不将 timeout 验收成“Host work 已取消”。

### Definition of Done

- [x] Runtime types 只在 exact owner 声明一次，source 不含 state machine。
- [x] scheduler exact surface/closed validation/frozen outcome 与 one-thunk semantics 验收。
- [x] already-aborted/lost-window signal 在 operation 前截断；所有 terminal branch 释放 timer/listener。
- [x] deadline/cancel 不 abort/cancel underlying operation，late settlement 被消费且不修改 outcome。
- [x] package exports/API report、lifecycle product source 和 accepted predecessors 无改动。

### 必跑命令

- **VAL-ITEM-02-021** `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/runtime-source-contract.test.ts` (cwd `.`, timeout 120s, exit 0)
- **Scoped strict TypeScript** `node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest packages/sdk/src/composition/runtime-contract.ts packages/sdk/src/kernel/lifecycle-scheduler.ts packages/sdk/test/item-02/runtime-source-contract.test.ts` (cwd `.`, timeout 120s, exit 0)

两条命令都只读取已安装 binary，不运行 install/package script；当前 `@prologue/sdk` 没有 `typecheck` script，不得改回 `pnpm --filter @prologue/sdk typecheck` 或用 Vitest 转译成功代替真实 typecheck。

### 验收结果（2026-08-14）

- exact 三文件 allowlist 已交付；未修改 package exports、API report、lifecycle 产品 source 或 accepted predecessors。
- `VAL-ITEM-02-021` 为 `7/7`，`NODE_OPTIONS=--unhandled-rejections=strict` 定点回归同为 `7/7`，scoped strict TypeScript exit `0`。
- correction 已关闭 stateful phase Proxy 与 hostile branded signal 两项 P1；独立定点复核确认 thunk/timer/listener preflight、captured intrinsics、cleanup exception、late rejection 与 first-terminal identity 均符合本页 Contract。
- fresh scoped review Blocker/P1/P2=`0/0/0`；scoped diff-check exit `0`。

## 8. 失败与恢复

两个前置未验收、source 漂移或需要改 Runtime public shape/current-registry/Clock/error Contract 时，零产品写入并报告 `contract_review_required`。scheduler test 失败不得通过使用 wall clock、解析 exception、abort underlying work 或放宽 one-total-budget 解决。此 pure wait primitive 不负责恢复 durable effect。

## 9. 开工顺序

1. `WO-ITEM-01-011` revision 3 与 `WO-ITEM-02-002-C` 均已 `done/accepted`；本任务依其冻结输入完成实现。
2. exact 三文件、focused/strict/strict-unhandled 门和 fresh scoped review 均已完成。
3. 本页现为 `ready / done / accepted`；后继 `WO-ITEM-02-007` 仍须按其 current design authority blocker 单独解锁，不因本任务完成而自动升为 execution-ready。
