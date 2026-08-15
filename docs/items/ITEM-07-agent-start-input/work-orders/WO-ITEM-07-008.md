# WO-ITEM-07-008 testing builders / conformance / mock parity

> 本页是 ACT-ITEM-07-008 的唯一开工入口。实现者只读本页、`contract.md` CTR-ITEM-07-001～005 / CTR-ITEM-07-008 / CTR-ITEM-07-009，以及第 3.1 节 listed source。不得从 WO-009/010、ITEM-08 `start-agent`/`continue-agent`、ITEM-01 package cut 或 Adeptify TestKit 补猜 public subpath、第二套 reducer 或 Host 安全声称。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-008` / 消费 CTR-ITEM-07-001～005（含 004 的 CTR-008、006 的 CTR-009） |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | BEH-ITEM-07-012；BEH-ITEM-07-001～011 的 catalog/parity 切片。不覆盖 BEH-013/014（009）、BEH-015～017（010） |
| 已完成前置 | `WO-ITEM-07-001`～`007` 均 `done/accepted`。`WO-ITEM-02-012` VirtualClock `done/accepted`（只消费 Clock 读数） |
| 直接后继 | 009/010 仍 blocked。ITEM-08 可消费本页 source-internal builders，不得把本页当成 `@prologue/sdk/testing` 已激活 |
| 迁移分类 | `借鉴`；只借鉴「同一 fixture 打 production 与 scripted double」。无 TestKit 可迁。vendor copy=`0` |

## 0. 裁决

**无外国 producer / Host topology blocker。** 001～007 的 production 函数与 owner fixture 已冻结。Plan 的 `FX-ITEM-07-004` 文件尚未落地，但 004 已用 test-local `two-pass-mixed-rev` 接受「一整套 revision 或整单 `REF_STALE`」；本页只把该已接受行为收成显式 catalog 行。

| ID | 处理 |
|---|---|
| `BLOCK-07-008-01` 001～007 reducers/fixtures | **关闭**：页首前置均为 `done/accepted` |
| `BLOCK-07-008-02` `@prologue/sdk/testing` | **关闭（收窄）**：ITEM-01 WO-012 仍 `incomplete/blocked`；current cut 里 testing=`unavailable`。本页与 001～007 / WO-02-010 相同：source-internal only。**不写** `packages/sdk/src/testing.ts`，不改 `package.json` / API Report / export map |
| `BLOCK-07-008-03` FX-004 缺文件 | **关闭（收窄）**：本页新建 `freeze-races.v1.json`；不改 004 production |
| `BLOCK-07-008-04` 009/010 | **关闭（排除）**：不解释 refinement/strategy，不写 composition/current |

**可开始开发。** Mock ≠ 第二套 merge/resolve。Mock = 注入的 scripted ports / session / snapshots / freeze / in-process AtomicStore / VirtualClock。Parity = 同一 fixture 两次独立装配后，fingerprint / code / reasonCode / field / selected-removed 序 byte-equivalent。

## 1. 功能与目标

给 001～007 提供一份 **source-internal TestKit**：显式路径加载 owner fixture、用 builder 装配 closed envelope、用同一套 production 函数跑 conformance 与 mock parity。

用户结果：

- 手写 Start/Continue plan 经 builder 后的 `inputFingerprint` 等于 001 `canonicalize*`。
- 004 receipt 的 `receiptFingerprint` / `ref.id` 由测试按 WO-004 §4.4 **独立复算**，Mock 与 production 相同。
- 007 selected/removed 的 field/reason/ref 序在两条装配路径上相同。
- freeze 要么一个完整 revision set，要么整单 `REF_STALE`，receipt 不混版。
- 源码与测试 **零** `readdir` / `glob` / `**/*.json` 目录扫描。
- error/receipt/explanation JSON 无 prompt、path、secret。

### 1.1 非目标

- 不激活 `@prologue/sdk/testing` 或 `@prologue/sdk/agent`，不改 API Report / export map / `src/testing.ts`。
- 不重写 001～007 production，不改 `p0/*` 与既有 7 份 owner fixture。
- 不实现 009 execution profile、010 composition、public `AgentResolutionService`。
- 不 import ITEM-08 `start-agent.ts` / `continue-agent.ts`。
- 不声称 scripted store 具备跨进程 crash durability 或 Host sandbox。

## 2. 背景

```text
owner JSON（显式 URL）
→ loadResolutionFixtureV1
→ materializeResolutionCaseV1（builder 装配 envelope / scripted ports）
→ 001 canonicalize* / 002 resolveDefaultExecutorV1 / 003 mergeResolutionV1
  / 004 resolveStartInputV1 / 005 verifyPreparedIntentV1
  / 006 mergeContinueResolutionV1 / 007 projectResolutionExplanationV1
→ conformance 断言 expected；parity 再跑一条独立装配路径
```

## 3. 文件

唯一 write allowlist（只创建，不改既有 p0/fixture）：

```text
packages/sdk/src/testing/agent-input-builder.ts
packages/sdk/src/testing/resolution-fixtures.ts
packages/sdk/test/item-07/resolution-conformance.test.ts
packages/sdk/test/item-07/mock-parity.test.ts
packages/sdk/test/fixtures/item-07/freeze-races.v1.json
```

禁止：`src/testing.ts`、barrel、package export、`src/agent/**`、`public/`、ITEM-08/12/18/20 source、改 7 份已 accepted fixture、改 `p0/*`。

### 3.1 只读 source

| Owner | 消费 |
|---|---|
| 001 | **调用** `canonicalizeAgentStartInput` / `canonicalizeAgentContinueInput`；type-only command |
| 002 | **调用** `resolveDefaultExecutorV1`；type-only ports |
| 003 | **调用** `mergeResolutionV1`；type-only layers |
| 004 | **调用** `resolveStartInputV1`、`computeReceiptRowId`、`computeReceiptFingerprint`、`buildCommittedReceipt`（007 装配） |
| 005 | **调用** `verifyPreparedIntentV1`、`hashPreparedIntentArgs` |
| 006 | **调用** `mergeContinueResolutionV1` |
| 007 | **调用** `projectResolutionExplanationV1` |
| 02 | `createAtomicStoreKernel`、`createVirtualClock`、`ExactRef`、`encodeCanonicalJsonValueV1`、`sha256Digest` |
| 06 | `createAdminError` 仅 scripted freeze **throw** |

路径漂移则零产品写入并 `contract_review_required`。

## 4. 技术逻辑

两份 testing 文件都是 **纯装配 / 纯加载**。不实现 merge、fingerprint、freeze 或 explain 算法。同步 builder 不 throw；非法 plan → `{status:"invalid", field, reasonCode}`（`invalid_shape` / `unknown_key` / `missing_field`）。不是 `Error`，不进 ITEM-07 production factory。

### 4.1 `agent-input-builder.ts`

```ts
buildAgentStartInputV1(plan: unknown): AgentInputBuilderResultV1<unknown>
buildAgentContinueInputV1(plan: unknown): AgentInputBuilderResultV1<unknown>
buildResolutionRuntimeV1(plan: unknown): AgentInputBuilderResultV1<{schemaVersion:1; owner: OwnerScope; hostLimits?: unknown}>
buildScriptedResolverPortsV1(script: unknown): AgentInputBuilderResultV1<AgentResolverPortsV1>
buildScriptedResolveStartHarnessV1(plan: unknown): AgentInputBuilderResultV1<{
  envelope: unknown;
  observers: { freezeCalls: Readonly<Record<string, number>>; capabilityCalls: number };
}>
buildScriptedIntentEnvelopeV1(plan: unknown): AgentInputBuilderResultV1<unknown>
buildExplainEnvelopeV1(plan: unknown): AgentInputBuilderResultV1<unknown>
```

`ready` 值 recursively frozen、无 alias。getter=0。禁止键扫描同 001 §1.1.7；出现 snapshot/owner/composition/hash 键 → invalid，不得写入 envelope。

**Start/Continue plan**：closed 字段与 001 相同；缺省键 absent。builder **不** canonicalize；测试再调 001。

**Ports script**（与 `default-executor.v1.json` 的 `ports` 同形）：

```ts
{
  capability: { availability?: Record<module, "assembled"|"unavailable">; outcome?: "ready"|"timeout"|"cancelled" };
  character: { outcome: "selected"|"stale"|"not-found"|"disabled"|"timeout"|"cancelled"|"silent-latest"; reasonCode?: "ref_stale"|"ref_not_found"|"ref_disabled" };
  policy: { outcome: "selected"|"timeout"|"cancelled" };
}
```

`silent-latest` = selected 但改 revision（002 已拒）。availability 缺模块默认 `assembled`。调用序仍由 002 决定。

**Resolve-start harness plan** own keys ⊆ `schemaVersion,startInput,runtime,layers,session,lookup,freezeThrow,skillUnavailable,aborted,store,clock,capabilityContextDigest`。`session`：`"active"` | `"throw-not-found"`。`lookup`：`"ok"` | `"stale"` | `"mixed-rev"`。`freezeThrow` 仅 `"REF_STALE"`（`createAdminError`）。`mixed-rev`：同一 skill 两次 `inspect` fingerprint 不同，**freeze 不得被调用**。缺 `store` 则 `createAtomicStoreKernel({cursorEpoch: sha256:cd×32})`。缺 `clock` 则 `createVirtualClock`（`schemaVersion:1`，`seed`=`sha256:`+`"aa"×32`，`wallTimeMs=1000`，`monotonicMs=1000`）。`capabilityContextDigest` 缺省 `sha256:`+`"ab"×32`。

**Intent plan**：variant 闭集 = 005 fixture：`min` / `hash-mismatch` / `expired` / `ref-stale` / `owner-mismatch` / `run-mismatch` / `run-absent-ok` / `args-not-in-error`。字面量与 005 测试相同（`OWNER`、`SKILL_A/B`、`NOW_MS=1577836800000`、`EXP_FUTURE/PAST`）。Clock = VirtualClock，`wallTimeMs=NOW_MS`。

**Explain plan**：007 fixture 的 `input`（无手写 receipt）。内部：001 fingerprint → 003 merge → 004 `buildCommittedReceipt`。负向篡改仍由测试在 ready 之后做，builder 不提供 `tamper` API。

### 4.2 `resolution-fixtures.ts`

```ts
type ResolutionFixtureIdV1 =
  | "FX-ITEM-07-001-schema" | "FX-ITEM-07-001-executor" | "FX-ITEM-07-001-merge"
  | "FX-ITEM-07-001" | "FX-ITEM-07-002" | "FX-ITEM-07-003"
  | "FX-ITEM-07-001-explain" | "FX-ITEM-07-004";

loadResolutionFixtureV1(input: { fixtureId: ResolutionFixtureIdV1; url: URL }): loaded | invalid
materializeResolutionCaseV1(row + loaded): { operation; productionArgs; expected }
```

`RESOLUTION_FIXTURE_PATHS_V1` 冻结相对仓库根的 8 条路径。`url` 的 pathname **必须以后缀精确等于**该路径，否则 invalid。禁止 `readdir` / `fs.glob` / 目录通配。

`operation` 闭集：`canonicalize-start` `canonicalize-continue` `resolve-default-executor` `merge-resolution` `resolve-start` `verify-intent` `merge-continue` `explain-resolution` `freeze-race`。按 `operation` switch 调对应 production 函数；**禁止**按 `caseId` 分派 fake。

Owner fixture 的 case id **必须**与各 p0 `REQUIRED_IDS` 逐字相等。本页不得增删那些行。`FX-ITEM-07-004` 仅两行：`same-revision-set`、`mixed-revision`。

Variant fixture（`FX-ITEM-07-001` / `FX-ITEM-07-002` / `FX-ITEM-07-004`）的 materialize 必须走 §4.1 builder，不得在 test 里再写第三份 harness。

### 4.3 FX-004

`freeze-races.v1.json` root exact `{schemaVersion:1,fixtureId:"FX-ITEM-07-004",contractVersion:1,cases:[...]}`。

| id | input | expected |
|---|---|---|
| `same-revision-set` | 004 `skills` 命令 + `lookup:"ok"` | committed；`skillFreeze=1`；其他 kind 0；`skillRefs` 为排序后的 A+B |
| `mixed-revision` | 同命令 + `lookup:"mixed-rev"` | `REF_STALE` / `ref_stale`；`freezeCalls=0`；无 receipt |

### 4.4 Mock parity

两条路径都调用 **同一** production 函数：

1. **catalog 路径**：`load` → `materialize` → production。
2. **twin 路径**：对同一 case **再** `build*` 一次（新 store / 新 ports / 新 clock 实例；replay/conflict 行按 004 共享 store 规则）。

比较：`inputFingerprint`；committed 的 `receiptFingerprint`/`ref.id`/lists/mode/executor；rejected 的 `code`/`reasonCode`/`field`/`capability`/`ref*`；explained 的 selected/removed 序与 `truncated`。独立复算 004 §4.4 与 007 `runtimeCeilingHash`。禁止用 candidate 回填 expected。

Host capability 必须出现在 harness plan 里（session/snapshots/freeze/store/clock）。builder 不得导出 `secure` / `sandbox` / `crash-durable` 声称。

## 5. Contract

不新增 public CTR。消费 CTR-001～005 / CTR-008 / CTR-009。Surface = internal `agent-resolution-testkit-v1`。把本页符号写入 package export 须 Contract review。

## 6. 行为与边界

- 无 Provider/Tool/network。scripted store 只证明 in-process replay，不证明 Host crash。
- N/A：生产崩溃恢复、幂等 ledger（本页不 persist 新产品行）。
- 安全：JSON 无 prompt/path/secret；无 `permission-snapshot`。
- 并发：twin harness 无共享 alias；同 key replay 走显式共享 store。

## 7. 验收

| id | 区分 | expected |
|---|---|---|
| `catalog-explicit-paths` | 8 个 `fixtureId`↔path | load 成功；错 path invalid |
| `start-min-fingerprint` | builder Start-min → 001 | `inputFingerprint` 相等 |
| `merge-min-default` | catalog | 003 merged；五 list 空；`mode:"build"` |
| `resolve-min-default` | catalog + 独立复算 | committed；default；freeze=0 |
| `explain-min-reasons` | catalog | `/executor` `default_executor` + `/mode` `default_mode_build`；removed=`[]` |
| `continue-min` | catalog | lists=ceiling；mode `plan` |
| `same-revision-set` | FX-004 | committed；skill freeze=1 |
| `mixed-revision` | FX-004 | `REF_STALE`；freeze=0 |
| `skill-expand` | 006 | `OVERRIDE_NOT_ALLOWED` / skill |
| `start-skill-outside-runtime` | 003 | `POLICY_ESCALATION_DENIED` |
| `hash-mismatch` | 005 | `INTENT_HASH_MISMATCH` |
| `owner-mismatch` | 007 | `EXPLANATION_NOT_AUTHORIZED` |
| `prompt-not-in-error` | 任一 secret 行 | JSON 无 token |
| `no-snapshot-key` | receipt/explain ownKeys | 无 permission-snapshot / current / `operationRef` |
| `no-directory-glob` | 五 allowlist 源 | 无 `readdir`/`readdirSync`/`glob`/`**/*.json` |
| `twin-min-default` | 两独立 harness | fingerprint/lists byte-equivalent；无 alias |
| `replay-same` | 共享 store | 同 `ref.id`；freeze Δ=0 |

`cwd=/Users/yijunwang/code/prologue`，`CI=1` `NO_COLOR=1`，exit `0`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-07/resolution-conformance.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-07/mock-parity.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-07/p0"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--strict","--exactOptionalPropertyTypes","--module","NodeNext","--moduleResolution","NodeNext","--target","ES2024","packages/sdk/src/testing/agent-input-builder.ts","packages/sdk/src/testing/resolution-fixtures.ts","packages/sdk/test/item-07/resolution-conformance.test.ts","packages/sdk/test/item-07/mock-parity.test.ts"]
```

## 8. DoD

设计：001–007 accepted；testing 包不激活；FX-004 两行已冻；Mock=scripted double。  
执行：五文件；focused + p0 回归全绿；无 skip/todo；无 glob；无 public export。

## 9. 开工顺序

1. 只建五文件。
2. builder fail-closed → fixture load/materialize → FX-004 → conformance → twin parity。
3. 跑第 7 节 argv。失败不改 001–007 Contract 凑绿。
