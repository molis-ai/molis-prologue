# WO-ITEM-03-010 技术任务书

> 本页是 ACT-ITEM-03-010 **父页**剩余 **dispatched create 后 duck-type `structuredOutput.finalize`** 的唯一开工入口。**不得**新建 `010-H` / `010-L` / `013-F`。实现者只读本页 leftover remaining unique、CTR-ITEM-03-072、已验收 leftover usage pairing、03-011 leftover `createStructuredOutputServiceV1`。不得 import `structured-output-service`。不得 iterate 正文。不得发明 typed `T`。不得把 12-005 / 04-011 / 03-011 / 03-013 / 03-019 / 05-007 / 05-009 整页标 ready。不得占用 `FX-ITEM-03-022` / `FX-ITEM-03-007`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-010` leftover structuredOutput.finalize |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover structuredOutput.finalize：dispatched finalize=1 再 usage.commit=1；unknown finalize=0；缺 structuredOutput MODEL_INPUT_INVALID；throw commit=0 settle=0；focused 44/44；structured-output 11/11；isolated tsc 0；ARCHITECTURE_VALID；无 `010-H`/`010-L`/`013-F`；未占用 `FX-ITEM-03-007` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-03 Contract `1.0.0-rc.20` / Behavior `1.0.0-rc.18` / call-options schema `1` / model-call schema `1` |
| 迁移分类 | Adeptify call loop=`借鉴`；ITEM-04 prepare/prepareAttempt/markDispatched/settle=`适配复用`；options/preimage/reducer=`全新实现`。不复制 Adeptify 源码，不发明 `beginAttempt`/`recordGuardDigest` |
| 已验收可消费 | `WO-ITEM-03-001/002/003/004/008`、`WO-ITEM-04-004/005/007`、ITEM-02 Clock / `WO-ITEM-02-012` VirtualClock 均为 `ready / done / accepted` |

## 0. 当前裁决与精确 blockers

`ResolvedModelInputV1`、leftover consume、leftover dispatch、leftover settle、leftover adapter.finalize、leftover `usage.commit`、leftover-pin `{ref}` 与 leftover-pin digest pairing 已关。**本 leftover 领取 dispatched create 后 duck-type `structuredOutput.finalize`。** wrapping 03-011 leftover remaining unique 当 typed `T` **过薄**。wrapping iterate 正文 / public / Clock **诚实 out of scope**。不得把整页标为已完成 ModelCall orchestrator。

独立切片 [`WO-ITEM-03-010-A`](./WO-ITEM-03-010-A.md) 已验收空 tools 的 Domain options 预检。独立切片 [`WO-ITEM-03-010-B`](./WO-ITEM-03-010-B.md) 已验收 reasoning `effort` 的 `minimal|low|medium|high|xhigh`。独立切片 [`WO-ITEM-03-010-C`](./WO-ITEM-03-010-C.md) 已验收 timeout 三整数界。独立切片 [`WO-ITEM-03-010-D`](./WO-ITEM-03-010-D.md) 只编译 existing-attempt intent，不调 transport。独立切片 [`WO-ITEM-03-010-E`](./WO-ITEM-03-010-E.md) 注入 adapter.prepare 且 Provider effect=0。独立切片 [`WO-ITEM-03-010-F`](./WO-ITEM-03-010-F.md) 已验收：010-E 后再 012-H，一次 prepare 交出 `request + requestBodyDigest + profileRef`，`execute` 不可达。[`WO-ITEM-05-008-SPLICE`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SPLICE.md) 已验收。独立切片 [`WO-ITEM-03-010-G`](./WO-ITEM-03-010-G.md) 已验收：010-D 后再整把 010-F，一次 prepare 交出 `intent + request + requestBodyDigest + profileRef`，`execute` 不可达。独立切片 [`WO-ITEM-03-010-I`](./WO-ITEM-03-010-I.md) 已验收：010-G 后再外层 012-H，一次 prepare 交出 `profile` 七键。字母跳过 `010-H`。独立切片 [`WO-ITEM-03-010-J`](./WO-ITEM-03-010-J.md) 已验收：只编译 existing-attempt execute-intent 闭集。独立切片 [`WO-ITEM-03-010-K`](./WO-ITEM-03-010-K.md) 已验收：绑定 timeout 三界与 Attempt 身份。[`WO-ITEM-05-008-ADMIT`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ADMIT.md) 已验收：008 注入 010-J。[`WO-ITEM-04-004-AP`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AP.md) 已验收：五键 durable。[`WO-ITEM-05-008-BOUND`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-BOUND.md) / [`WO-ITEM-05-008-READ`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-READ.md) 已验收：008 persist + Operation-ref 核验。[`012-V`](./WO-ITEM-03-012-V.md) 已关 execute → consume+ambiguous，仍 `SEND_CLOSED`。**JS execute-intent 半边已停。012-V 不解 `05` / `07`。本轮不冻新字母切片。本页仍 `incomplete/blocked`，不得标 ready。**

### 2026-08-23 leftover 核对（本轮；不冻）

03-012 planted live send 与 05-008 Function Host-execute compose 已 `ready/done`：Host 十九键三态已被 Function leftover 消费。本轮核对：

- **不能冻本页 ready。** 剩余 03-owned unique 仍是非空 Tool freeze（`BLOCK-03-010-05` / ITEM-14+06）与 output sink / ResultResource（`BLOCK-03-010-07` 消费裁决不等于 ACT-011/04-011 已关）。再冻「再调一次 03-012 execute」过薄，05-008 leftover 已做。
- **不得新建 `010-H`。** 字母 H 跳过仍生效。
- **不得占用** `FX-ITEM-03-022`。不得把 12-005 / 04-011 / 14-007 整页标 ready。

### 2026-08-23 leftover 核对（14-002 freeze 之后；不冻）

`WO-ITEM-14-002` leftover `FrozenModelToolBundleV1` 已 `ready/done`：ITEM-14+06 freeze **producer** 半边已关。本页仍只投影。本轮再核：

- **不能冻本页 ready。** wrapping `freezeModelToolBundleV1` 作 ModelCall preflight 过薄（14 已交付 bundle；本页再包一层不解 sink / 三态 / `markDispatched`）。wrapping `ResultResourceApi.create` 过薄（04-007 已交付；`BLOCK-03-010-08` 已关「不发明 incremental writer」）。再调 03-012 execute 过薄，05-008 leftover 已做。
- **`BLOCK-03-010-05` producer 已关；consume/投影与 `07` sink 仍开。** typed `T` 仍归 ACT-011。
- **不得新建 `010-H` / `010-L`。** 不得占用 `FX-ITEM-03-022`。不得把 03-010 / 03-011 / 04-011 / 12-005 整页标 ready。

### 2026-08-23 leftover 核对（13-006 leftover spawn 之后；不冻）

`WO-ITEM-13-006` leftover spawn 已 `ready/done`：allowlist `true` `spawnCount=1`。14-006 leftover 领取 `createRunCommandBuiltin` duck-type 该 Port。本页仍只投影。本轮再核：

- wrapping `CommandPort.execute` / `createRunCommandBuiltin` 作 ModelCall **过薄**。wrapping `freezeModelToolBundleV1` 再当产品 **过薄**（14 已交付 producer）。
- **`BLOCK-03-010-05` producer 已关。** consume/投影是 03-owned unique，见 §0.7。`07` sink 仍开。
- **不得新建 `010-H` / `010-L`。** 不得占用 `FX-ITEM-03-022`。不得把 03-012 / 12-005 / 04-011 整页标 ready。

### 2026-08-23 leftover 核对（consume/投影；冻父页 leftover）

上一轮把 wrapping freeze 当 consume **过薄**是对的：不得再调 `freezeModelToolBundleV1`。本轮 **Contract/owner 纠偏**：producer 已关；剩余 03-owned unique 是 **duck-type 已冻 bundle 并证明 `MODEL_TOOL_DEFINITION_STALE`**。`07` sink / `markDispatched` / `call-model.ts` 全 Action **诚实 out of scope**。禁止 `010-H` / `010-L`。不得占用 `FX-ITEM-03-022`。

## leftover（010 剩余 consume/投影）

**已关闭：** leftover consume；leftover dispatch prepare→markDispatched→execute。

**本轮已交付：** dispatched 后一次 duck-type `resources.create` + `settleAttempt`。

**本轮明确不另冻：**

- wrapping `ResultResourceApi.create` 当 typed `T`（ACT-011）
- incremental writer / journal 正文
- usage ledger / ACT-013
- 12-005 per-touch
- `010-H` / `010-L` 字母页

### 2026-08-23 leftover 核对（leftover settle 之后；不冻）

leftover settle 已交付：dispatched `create=1` + `settleAttempt` completed；unknown `create=0` + `markAttemptUnknown`。本轮再核剩余 typed `T` / usage / public：

- wrapping `resources.create` 当 typed `T` **过薄**。ACT-011 + ITEM-05 schema/semantic validator 仍开。未验证值不得成为 `T`。
- wrapping 013-E persist 当 usage ledger **过薄**。`013-F` 已否决；terminal CAS / Clock / 008 pricing / Tokenizer 仍开。本 leftover 仍 `usageReceiptRefs:[]`。
- wrapping public barrel **过薄**。ACT-019：Runtime publication、P1 field leak、ITEM-01 `@prologue/sdk/model` unavailable cut。
- **不能冻本页再开 leftover ready。** 不得把整页标为已完成 ModelCall orchestrator（options/tools/adapter.finalize/usage 全链仍开）。
- **不得新建 `010-H` / `010-L`。** 不得占用 `FX-ITEM-03-022`。不得把 03-011 / 03-013 / 03-019 / 12-005 整页标 ready。

### 2026-08-23 leftover 核对（13-004 leftover writeCount=1 设计冻结之后；不冻）

13-004 leftover 领取公共 SWAP `writeCount=1`。本轮再核 typed T / usage / public：

- wrapping settle / `resources.create` 当 typed `T` **过薄**。ITEM-05 validator 仍开。
- wrapping 013-E persist 当 usage **过薄**。terminal CAS 仍开。
- wrapping public barrel **过薄**。ACT-019 仍开。
- **不能冻本页再开 leftover ready。** 禁止 `010-H` / `010-L`。不得占用 `FX-ITEM-03-022`。

### 2026-08-23 leftover 核对（13-004 leftover writeCount=1 产品之后；不冻）

13-004 leftover 公共 SWAP `writeCount=1` 已 `ready/done`。24-009 leftover 领取 fingerprint bind。本轮再核 typed T / usage / public：

- wrapping settle / `resources.create` 当 typed `T` **过薄**。ITEM-05 validator 仍开。
- wrapping 013-E persist 当 usage **过薄**。terminal CAS 仍开。
- wrapping public barrel **过薄**。ACT-019 仍开。
- **不能冻本页再开 leftover ready。** 禁止 `010-H` / `010-L`。不得占用 `FX-ITEM-03-022`。不得把 03-011 / 24-009 / 13-004 整页标 ready。

### 2026-08-23 leftover 核对（13-004 leftover HOLD hash 之后；不冻）

13-004 leftover HOLD hash 已关。14-004 leftover 领取后续波。本轮再核 typed T / usage / public：

- wrapping settle / `resources.create` 当 typed `T` **过薄**。ITEM-05 validator 仍开。
- wrapping 013-E persist 当 usage **过薄**。terminal CAS 仍开。
- wrapping public barrel **过薄**。ACT-019 仍开。
- **KEEP_BLOCKED。** 禁止 `010-H` / `010-L`。不得占用 `FX-ITEM-03-022`。不得把 03-011 / 14-004 整页标 ready。

### 2026-08-23 leftover 核对（08-008 leftover tools.dispatch 设计冻结之后；不冻）

08-008 leftover 领取 tools.dispatch。本轮再核 typed T / usage / public：

- wrapping settle 当 typed `T` **过薄**。ITEM-05 validator 仍开。
- wrapping 013-E persist 当 usage **过薄**。
- wrapping public barrel **过薄**。ACT-019 仍开。
- **KEEP_BLOCKED。** 禁止 `010-H` / `010-L`。不得占用 `FX-ITEM-03-022`。

### 2026-08-23 leftover 核对（08-008 leftover tools.dispatch 产品之后；冻 adapter.finalize）

08-008 leftover `tools.dispatch` 已 `ready/done`。本轮再核 Host execute / observation persist / public / typed T：

- wrapping wait-input 当 observation persist **过薄**。ITEM-04 journal 仍开。归 08-008 leftover remaining unique。
- wrapping 03-012 十九键 Host execute 当 ModelCall leftover **过薄**。05-008 leftover 已消费 Host 三态。
- wrapping 012-H 脚本化 `execute` 当 Channel 译帧 **过薄**。012-H 仍 `MODEL_INPUT_INVALID`。JS Channel 困在 bridge，yield=0。归 03-012 leftover remaining unique（等本 leftover copyOpen 接受 `frames`）。
- wrapping settle / `resources.create(finalize blob)` 当 typed `T` **过薄**。ITEM-05 validator 仍开。
- wrapping 013-E persist 当 usage **过薄**。
- wrapping public barrel **过薄**。ACT-019 仍开。
- **剩余 unique 现可独立观察：** `createModelCallV1` 今天 `resources.create(root.get("finalize"))`，`adapter.finalize` 调用数=0。factory duck-type 已验收 `ProviderAdapter.finalize`；dispatched 后 `finalize` 恰好一次，create 吃 finalize 输出不是 start blob。unknown / known_not_dispatched finalize=0。typed `T` / usage / public / 012-H / Channel 运输 **诚实 out of scope**。禁止 `010-H` / `010-L`。

## leftover（010 剩余 unique：adapter.finalize）

**已关闭：** leftover consume；leftover dispatch prepare→markDispatched→execute；leftover settle create+settleAttempt。

**本轮领取：**

```text
createModelCallV1({ operations, modelNetwork, resources, adapter })
start({ ..., execute, state, terminalFingerprint })
→ leftover dispatch / settle 顺序不变
→ open.status=dispatched
   → 若 open 含 frames：adapter.consume(frame, state) 按序；transition 必须有 state
   → adapter.finalize(state) 恰好一次
   → resources.create(finalize 输出) 恰好一次
   → settleAttempt completed
→ open.status=unknown → markAttemptUnknown；finalize=0 consume=0 create=0
→ open.status=known_not_dispatched → settleAttempt failed；finalize=0 consume=0 create=0
→ 对外 open 不含 frames
```

- factory 闭集 `{ operations, modelNetwork, resources, adapter }`。`adapter.finalize` 与 `adapter.consume` 必须是 function。缺 adapter → `MODEL_INPUT_INVALID`。
- start 闭集把 leftover settle 的 `finalize` blob 换成 opaque `state`。extra `finalize` / `sink` / `origin` / `fetch` 仍非法。
- `copyOpen` 允许 dispatched 额外 own key `frames`（iterable 或 async iterable）。其它 extra key 仍非法。非 dispatched 不得带 `frames` / `dispatchReceiptRef`。
- 无 frames：consume=0，仍 `finalize` 一次。
- 禁止 import `adapters/` 实现体（测试可注入 shipped adapter）。禁止 import `session/application/resource-service`。禁止 `Date`。禁止 `010-H` / `010-L`。
- 不消费 typed `T`。不 append usage。不译 Host Channel（归 012 leftover）。scripted Port ≠ Host 安全。

**CTR-ITEM-03-065。** fixture `FX-ITEM-03-057`。`FX-ITEM-03-055` / `FX-ITEM-03-056` 必须仍绿（factory 增 `adapter`；start 改 `state`）。不得占用 `FX-ITEM-03-022`。

允许修改：

```text
packages/sdk/src/model/application/call-model.ts
packages/sdk/test/fixtures/item-03/model-call-dispatch.v1.json
packages/sdk/test/fixtures/item-03/model-call-settle.v1.json
packages/sdk/test/fixtures/item-03/model-call-finalize.v1.json
packages/sdk/test/item-03/model-call-dispatch.test.ts
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
```

禁止改 010-A / leftover consume、05-008、Host crate、012-H 产品、public facade。不得新建 `010-H` / `010-L`。数字字面不得下划线。

### leftover 验收

`model-call-finalize.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-057",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `finalize-ok` | dispatched；finalizeCount=1；create=1；create 输入 === finalize 输出 |
| `frames-consume` | dispatched + 两帧；consumeCount=2；finalizeCount=1 |
| `unknown-no-finalize` | unknown；finalize=0 consume=0 create=0；markAttemptUnknown=1 |
| `not-dispatched-no-finalize` | known_not_dispatched；finalize=0 create=0 |
| `factory-missing-adapter` | `MODEL_INPUT_INVALID`；下游=0 |
| `extra-finalize-blob` | start extra `finalize` → `MODEL_INPUT_INVALID`；execute=0 |

另证：SOURCE 含 `finalize`；不含 `ResultResourceApi` / `session/application/resource-service` / `Date.now` / `010-H` / `010-L` / `FX-ITEM-03-022`。FX-055 / FX-056 回归。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-call-dispatch.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/frozen-model-tools.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/model/application/call-model.ts packages/sdk/test/item-03/model-call-dispatch.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：dispatched finalize=1 且 create 吃 finalize 输出；unknown / known_not_dispatched finalize=0；无 `010-H`/`010-L`；无 `FX-ITEM-03-022`；12-005 / 03-012 / 03-019 页首未改成整页 ready。越界则 `contract_review`。本 WO 不改 roadmap、不 push origin。

### 2026-08-23 leftover 核对（adapter.finalize 产品之后；不冻）

leftover `adapter.finalize` 已交付。本轮再核 typed T / usage / public / Channel：

- wrapping finalize 当 typed `T` **过薄**。ITEM-05 validator 仍开。
- wrapping 013-E persist 当 usage **过薄**。
- wrapping public barrel **过薄**。ACT-019 仍开。
- wrapping 012-H 脚本化 execute 当 Host Channel **过薄**。JS Channel 译帧归 03-012 leftover remaining unique。
- **不能冻本页再开 leftover ready。** 禁止 `010-H` / `010-L`。不得占用 `FX-ITEM-03-022`。不得把 03-011 / 03-012 / 03-019 整页标 ready。

### 2026-08-23 leftover 核对（03-012 leftover Channel 译帧之后；不冻）

03-012 leftover JS Channel 译帧已关。本轮再核 typed T / usage / public：

- wrapping finalize + Channel frames 当 typed `T` **过薄**。ITEM-05 `WO-ITEM-05-009` / `WO-ITEM-03-011` output-mode seam 仍开。05-001/002 Domain validator 已关；wrapping 它们当 typed `T` **过薄**。
- wrapping 013-E persist 当 usage ledger **过薄**。
- wrapping public barrel **过薄**。ACT-019 仍开。
- **当时 KEEP_BLOCKED。** 禁止 `010-H` / `010-L`。不得占用 `FX-ITEM-03-022`。

### 2026-08-23 leftover 核对（08-008 leftover observation persist 之后；冻 usage.commit）

08-008 leftover `journal.append` 已关。013-E persist 已关。本轮 **Contract/owner 纠偏**：wrapping 013-E persist 当 usage ledger **过薄**。剩余 03-owned unique 是 **dispatched finalize 后 duck-type `usage.commit` 恰好一次**。仍 `usageReceiptRefs:[]`。typed `T` / public / 04-011 / terminal CAS / Clock / 008 pricing / Tokenizer **诚实 out of scope**。禁止 `010-H` / `010-L` / `013-F`。不得占用 `FX-ITEM-03-022`。

- wrapping 013-E persist 再当产品 **过薄**。今天 factory 无 `usage`，commit=0，`usageReceiptRefs:[]`。
- wrapping finalize 当 typed `T` **过薄**。05-009 / 03-011 仍开。
- wrapping public barrel **过薄**。03-019 仍开。
- **剩余 unique 现可独立观察：** factory duck-type `usage.commit`；dispatched 后 commit=1；unknown / known_not_dispatched commit=0；settle 仍 `usageReceiptRefs:[]`。

## leftover（010 剩余 unique：usage.commit）

**已关闭：** leftover consume；leftover dispatch prepare→markDispatched→execute；leftover settle create+settleAttempt；leftover adapter.finalize。

**本轮领取：**

```text
createModelCallV1({ operations, modelNetwork, resources, adapter, usage })
start({ ..., execute, state, terminalFingerprint })
→ leftover finalize 顺序不变
→ open.status=dispatched
   → adapter.finalize + resources.create 不变
   → usage.commit leftover-pin 恰好一次
     { schemaVersion:1, kind:"usage-receipt", attemptRef }
   → settleAttempt completed 仍 usageReceiptRefs:[]
→ open.status=unknown → markAttemptUnknown；commit=0
→ open.status=known_not_dispatched → settleAttempt failed；commit=0
```

- factory 闭集 `{ operations, modelNetwork, resources, adapter, usage }`。`usage.commit` 必须是 function。缺 usage → `MODEL_INPUT_INVALID`。
- leftover-pin 不构造 013-B source。production 不得 import `commit-usage` / `bindUsageReceiptCommitV1` / `prepareUsageReceiptV1`。
- commit throw → `MODEL_INPUT_INVALID`；settleAttempt=0。unknown / known_not_dispatched 不得调 commit。
- 禁止 `Date`。禁止 `010-H` / `010-L` / `013-F`。
- 不接线 terminal CAS。不消费 typed `T`。不 public。

**CTR-ITEM-03-067。** fixture `FX-ITEM-03-059`。`FX-ITEM-03-055` / `056` / `057` 必须仍绿（factory 补 leftover-pin `usage`）。不得占用 `FX-ITEM-03-022`。

允许修改：

```text
packages/sdk/src/model/application/call-model.ts
packages/sdk/test/fixtures/item-03/model-call-dispatch.v1.json
packages/sdk/test/fixtures/item-03/model-call-settle.v1.json
packages/sdk/test/fixtures/item-03/model-call-finalize.v1.json
packages/sdk/test/fixtures/item-03/model-call-usage.v1.json
packages/sdk/test/item-03/model-call-dispatch.test.ts
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
```

禁止改 010-A / leftover consume、013-E 产品、05-008、Host crate、012-H 产品、public facade。不得新建 `010-H` / `010-L` / `013-F`。数字字面不得下划线。

### leftover 验收

`model-call-usage.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-059",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `usage-commit-once` | dispatched；commitCount=1；create=1；settleAttempt=1；`usageReceiptRefs:[]` |
| `unknown-no-commit` | unknown；commit=0；markAttemptUnknown=1 |
| `not-dispatched-no-commit` | known_not_dispatched；commit=0 |
| `factory-missing-usage` | `MODEL_INPUT_INVALID`；execute=0 commit=0 |
| `usage-commit-throw` | commit throw → `MODEL_INPUT_INVALID`；commitCount=1；settleAttempt=0 |

另证：SOURCE 含 `usage`/`commit`；不含 `commit-usage` / `bindUsageReceiptCommitV1` / `prepareUsageReceiptV1` / `Date.now` / `010-H` / `010-L` / `FX-ITEM-03-022`。FX-055 / FX-056 / FX-057 回归。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-call-dispatch.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/frozen-model-tools.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/model/application/call-model.ts packages/sdk/test/item-03/model-call-dispatch.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：dispatched commit=1 且仍 `usageReceiptRefs:[]`；unknown / known_not_dispatched commit=0；无 `010-H`/`010-L`/`013-F`；无 `FX-ITEM-03-022`；03-013 / 03-019 / 04-011 页首未改成整页 ready。越界则 `contract_review`。本 WO 不改 roadmap、不 push origin。

### 2026-08-23 leftover 核对（usage.commit 产品之后；不冻）

leftover `usage.commit` 已交付。本轮再核 typed T / public / terminal CAS：

- wrapping commit 当 typed `T` **过薄**。`WO-ITEM-05-009` / `WO-ITEM-03-011` 仍开。
- wrapping commit 当 public facade **过薄**。`WO-ITEM-03-019` 仍开。
- wrapping duck-type commit 当 013-B source / Clock **过薄**。
- **当时 KEEP_BLOCKED wrapping 013-B source。** 禁止 `010-H` / `010-L` / `013-F`。不得占用 `FX-ITEM-03-022`。

### 2026-08-23 leftover 核对（typed T / public 之后；冻 leftover-pin usageReceiptRefs）

typed `T` / public facade 仍 KEEP_BLOCKED。本轮 **Contract/owner 纠偏**：wrapping 013-B source / Clock 当 terminal CAS **过薄**。剩余 03-owned unique 是 **dispatched `usage.commit` 输出 leftover-pin `{ref}` 后 `settleAttempt.usageReceiptRefs` 恰好一枚**。Clock / 008 pricing / Tokenizer / digest pairing / typed `T` / public **诚实 out of scope**。禁止 `010-H` / `010-L` / `013-F`。不得占用 `FX-ITEM-03-022`。

- wrapping `usage.commit` 再当产品 **过薄**。今天 commit 返回值被丢弃，`usageReceiptRefs:[]`。
- wrapping 013-B fat source 当 leftover **过薄**。Clock / pricing / Tokenizer 仍开。
- wrapping commit 当 typed `T` / public **过薄**。05-009 / 03-011 / 03-019 仍开。
- **剩余 unique 现可独立观察：** commit 输出 duck-type `{ref}` ExactRef `"usage-receipt"` revision=`1`；`settleAttempt` 传 `[ref]` 不是 `[]`。unknown / known_not_dispatched 仍 `[]`。缺 ref → `MODEL_INPUT_INVALID` settle=0。

## leftover（010 剩余 unique：usageReceiptRefs）

**已关闭：** leftover consume；leftover dispatch；leftover settle；leftover adapter.finalize；leftover `usage.commit`。

**本轮领取：**

```text
createModelCallV1({ operations, modelNetwork, resources, adapter, usage })
start({ ..., execute, state, terminalFingerprint })
→ leftover usage.commit 顺序不变
→ open.status=dispatched
   → usage.commit leftover-pin 输入不变
   → 读 commit 输出 leftover-pin { ref: ExactRef<"usage-receipt"> }
   → settleAttempt completed
     usageReceiptRefs: [ref]
     仍不传 usageReceiptDigests
→ open.status=unknown → markAttemptUnknown；refs 不写
→ open.status=known_not_dispatched → settleAttempt failed；usageReceiptRefs:[]
```

- commit 输出缺 `ref` / kind 不是 `"usage-receipt"` / revision 不是整数 → `MODEL_INPUT_INVALID`；settleAttempt=0。
- leftover-pin 不构造 013-B source。production 不得 import `commit-usage` / `bindUsageReceiptCommitV1` / `prepareUsageReceiptV1`。
- 禁止 `Date`。禁止 `010-H` / `010-L` / `013-F`。
- 不接线 digest pairing / 004-AT get。不消费 typed `T`。不 public。

**CTR-ITEM-03-068。** fixture `FX-ITEM-03-060`。`FX-ITEM-03-055` / `056` / `057` / `059` 必须仍绿（commit 输出补 leftover-pin `{ref}`；FX-059 `usage-commit-once` 的 `usageReceiptRefs:[]` 作 consequential 更新）。不得占用 `FX-ITEM-03-022`。

允许修改：

```text
packages/sdk/src/model/application/call-model.ts
packages/sdk/test/fixtures/item-03/model-call-usage.v1.json
packages/sdk/test/fixtures/item-03/model-call-usage-refs.v1.json
packages/sdk/test/item-03/model-call-dispatch.test.ts
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
```

禁止改 010-A / leftover consume、013-E 产品、04-004 产品、05-008、Host crate、public facade。不得新建 `010-H` / `010-L` / `013-F`。数字字面不得下划线。

### leftover 验收

`model-call-usage-refs.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-060",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `usage-refs-once` | dispatched；commit=1；settleAttempt=1；`usageReceiptRefs=[USAGE_REF]` |
| `unknown-no-refs` | unknown；commit=0 |
| `not-dispatched-empty-refs` | known_not_dispatched；settleAttempt `usageReceiptRefs:[]` |
| `commit-missing-ref` | commit 无 `ref` → `MODEL_INPUT_INVALID`；settleAttempt=0 |

另证：SOURCE 含 `usageReceiptRefs`；不含 `commit-usage` / `bindUsageReceiptCommitV1` / `prepareUsageReceiptV1` / `Date.now` / `010-H` / `010-L` / `FX-ITEM-03-022`。FX-055 / FX-056 / FX-057 / FX-059 回归。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-call-dispatch.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/frozen-model-tools.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/model/application/call-model.ts packages/sdk/test/item-03/model-call-dispatch.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：dispatched `usageReceiptRefs` 长度 1；unknown / known_not_dispatched 不写非空 refs；无 `010-H`/`010-L`/`013-F`；无 `FX-ITEM-03-022`；03-013 / 03-019 / 04-011 / 03-011 页首未改成整页 ready。越界则 `contract_review`。本 WO 不改 roadmap、不 push origin。

### 2026-08-23 leftover 核对（usageReceiptRefs 产品之后；不冻）

leftover-pin `usageReceiptRefs` 已交付。本轮再核 typed T / public / digest pairing：

- wrapping refs 当 typed `T` **过薄**。`WO-ITEM-05-009` / `WO-ITEM-03-011` 仍开。
- wrapping refs 当 public facade **过薄**。`WO-ITEM-03-019` 仍开。
- wrapping leftover-pin refs 当 013-B FRAME / Clock **过薄**。
- **当时 KEEP_BLOCKED wrapping 013-B FRAME。** 禁止 `010-H` / `010-L` / `013-F`。不得占用 `FX-ITEM-03-022`。

### 2026-08-23 leftover 核对（typed T / public / Clock 之后；冻 leftover-pin usageReceiptDigests）

typed `T` / public / Clock / 008 pricing 仍 KEEP_BLOCKED。本轮 **Contract/owner 纠偏**：wrapping 013-B FRAME / Clock 当 digest **过薄**。剩余 03-owned unique 是 **dispatched commit 输出 leftover-pin `{ref, receiptDigest}` 后 `settleAttempt.usageReceiptDigests` 与 refs 同长度 1**。今天省略 digest，真实 `compileUsageSettleBindingV1` 会因长度不匹配失败。Clock / 008 pricing / Tokenizer / 004-AT get / typed `T` / public **诚实 out of scope**。禁止 `010-H` / `010-L` / `013-F`。不得占用 `FX-ITEM-03-022`。

- wrapping leftover-pin `{ref}` 再当产品 **过薄**。今天 `usageReceiptDigests` 省略。
- wrapping 013-B FRAME 当 leftover **过薄**。Clock / pricing / Tokenizer 仍开。
- wrapping refs 当 typed `T` / public **过薄**。05-009 / 03-011 / 03-019 仍开。
- **剩余 unique 现可独立观察：** commit 输出 leftover-pin `{ref, receiptDigest}`；`receiptDigest` 是 `sha256:`+64 小写 hex；`settleAttempt` 传 `usageReceiptDigests:[digest]` 与 refs 同长度。缺 digest / 非法形 → `MODEL_INPUT_INVALID` settle=0。unknown / known_not_dispatched 不写非空 digests。

## leftover（010 剩余 unique：usageReceiptDigests pairing）

**已关闭：** leftover consume；leftover dispatch；leftover settle；leftover adapter.finalize；leftover `usage.commit`；leftover-pin `{ref}`。

**本轮领取：**

```text
createModelCallV1({ operations, modelNetwork, resources, adapter, usage })
start({ ..., execute, state, terminalFingerprint })
→ leftover-pin {ref} 顺序不变
→ open.status=dispatched
   → usage.commit leftover-pin 输入不变
   → 读 commit 输出 leftover-pin { ref, receiptDigest }
   → settleAttempt completed
     usageReceiptRefs: [ref]
     usageReceiptDigests: [receiptDigest]
→ open.status=unknown → markAttemptUnknown；digests 不写
→ open.status=known_not_dispatched → settleAttempt failed；refs=[]；不传非空 digests
```

- `receiptDigest` 必须匹配 `sha256:[0-9a-f]{64}`。缺 / 非法 → `MODEL_INPUT_INVALID`；settleAttempt=0。
- leftover-pin 不构造 013-B FRAME。production 不得 import `commit-usage` / `bindUsageReceiptCommitV1` / `prepareUsageReceiptV1`。
- 禁止 `Date`。禁止 `010-H` / `010-L` / `013-F`。
- 不接线 004-AT get。不消费 typed `T`。不 public。

**CTR-ITEM-03-069。** fixture `FX-ITEM-03-061`。`FX-ITEM-03-055` / `056` / `057` / `059` / `060` 必须仍绿（commit 输出补 leftover-pin `receiptDigest`；FX-060 `usage-refs-once` 的省略 digest 作 consequential 更新）。不得占用 `FX-ITEM-03-022`。

允许修改：

```text
packages/sdk/src/model/application/call-model.ts
packages/sdk/test/fixtures/item-03/model-call-usage-refs.v1.json
packages/sdk/test/fixtures/item-03/model-call-usage-digests.v1.json
packages/sdk/test/item-03/model-call-dispatch.test.ts
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
```

禁止改 010-A / leftover consume、013-E 产品、04-004 产品、05-008、Host crate、public facade。不得新建 `010-H` / `010-L` / `013-F`。数字字面不得下划线。

### leftover 验收

`model-call-usage-digests.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-061",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `usage-digests-once` | dispatched；commit=1；settleAttempt=1；`usageReceiptDigests` 与 refs 同长度 1 |
| `unknown-no-digests` | unknown；commit=0 |
| `not-dispatched-no-digests` | known_not_dispatched；settleAttempt 无非空 digests |
| `commit-missing-digest` | commit 无 `receiptDigest` → `MODEL_INPUT_INVALID`；settleAttempt=0 |

另证：SOURCE 含 `usageReceiptDigests`；不含 `commit-usage` / `bindUsageReceiptCommitV1` / `prepareUsageReceiptV1` / `Date.now` / `010-H` / `010-L` / `FX-ITEM-03-022`。FX-055 / FX-056 / FX-057 / FX-059 / FX-060 回归。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-call-dispatch.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/frozen-model-tools.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/model/application/call-model.ts packages/sdk/test/item-03/model-call-dispatch.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：dispatched `usageReceiptDigests` 与 refs 同长度 1；unknown / known_not_dispatched 不写非空 digests；无 `010-H`/`010-L`/`013-F`；无 `FX-ITEM-03-022`；03-013 / 03-019 / 04-011 / 03-011 页首未改成整页 ready。越界则 `contract_review`。本 WO 不改 roadmap、不 push origin。

### 2026-08-23 leftover 核对（usageReceiptDigests pairing 产品之后；不冻）

leftover-pin `usageReceiptDigests` pairing 已交付。本轮再核 typed T / public / Clock / 004-AT：

- wrapping pairing 当 typed `T` **过薄**。当时 `WO-ITEM-03-011` leftover remaining unique 仍开。
- wrapping pairing 当 public facade **过薄**。`WO-ITEM-03-019` 仍开。
- wrapping leftover-pin digest 当 Clock / 008 pricing / Tokenizer / 013-B FRAME **过薄**。
- wrapping leftover-pin digest 当 004-AT store get **过薄**。
- **当时 KEEP_BLOCKED 本页再开 leftover。** 禁止 `010-H` / `010-L` / `013-F`。不得占用 `FX-ITEM-03-022`。

### 2026-08-23 leftover 核对（03-011 leftover readBounded 之后；冻 structuredOutput.finalize）

03-011 leftover remaining unique 已关：`createStructuredOutputServiceV1.finalize` duck-type `readBounded` 再 `validate`。file commit / loop wait-input / public facade 仍 KEEP_BLOCKED。本轮 **Contract/owner 纠偏**：wrapping 03-011 leftover remaining unique 当 typed `T` **过薄**。剩余 03-010-owned unique 是 **dispatched `resources.create` 后 duck-type `structuredOutput.finalize` 恰好一次**。今天 ModelCall structuredOutput.finalize=0。iterate 正文 / semantic / public / Clock **诚实 out of scope**。禁止 `010-H` / `010-L` / `013-F`。不得占用 `FX-ITEM-03-022` / `FX-ITEM-03-007`。

- wrapping leftover-pin digest pairing 再当产品 **过薄**。今天 structuredOutput.finalize=0。
- wrapping `createStructuredOutputServiceV1` 当 leftover **过薄**。03-011 leftover remaining unique 已交付 factory。
- wrapping iterate 正文 / public barrel **过薄**。
- **剩余 unique 现可独立观察：** factory 闭集加 `structuredOutput.finalize`；dispatched create 后 leftover-pin `{schemaVersion, resultRef}` 恰好一次；unknown / known_not_dispatched finalize=0。缺 structuredOutput → `MODEL_INPUT_INVALID`。

## leftover（010 剩余 unique：structuredOutput.finalize）

**已关闭：** leftover consume；leftover dispatch；leftover settle；leftover adapter.finalize；leftover `usage.commit`；leftover-pin `{ref}`；leftover-pin digest pairing。

**本轮领取：**

```text
createModelCallV1({ operations, modelNetwork, resources, adapter, usage, structuredOutput })
start({ ..., execute, state, terminalFingerprint })
→ leftover adapter.finalize + create 顺序不变
→ open.status=dispatched
   → resources.create(adapter.finalize) 不变
   → structuredOutput.finalize leftover-pin 恰好一次
     { schemaVersion:1, resultRef }
   → leftover usage.commit 顺序不变
→ open.status=unknown → markAttemptUnknown；structuredOutput.finalize=0
→ open.status=known_not_dispatched → settleAttempt failed；structuredOutput.finalize=0
```

- factory 闭集 `{ operations, modelNetwork, resources, adapter, usage, structuredOutput }`。`structuredOutput.finalize` 必须是 function。缺 → `MODEL_INPUT_INVALID`。
- leftover-pin 不 import `structured-output-service`。production 不得 import `structured-output-service`。
- finalize throw → `MODEL_INPUT_INVALID`；usage commit=0 settle=0。
- 禁止 `Date`。禁止 `010-H` / `010-L` / `013-F`。不占用 `FX-ITEM-03-022` / `FX-ITEM-03-007`。
- 不接线 typed `T`。不 public。不 iterate 正文。

**CTR-ITEM-03-072。** fixture `FX-ITEM-03-064`。FX-055 / 056 / 057 / 059 / 060 / 061 必须仍绿（factory 补 leftover-pin `structuredOutput`）。不得占用 `FX-ITEM-03-022` / `FX-ITEM-03-007`。

允许修改：

```text
packages/sdk/src/model/application/call-model.ts
packages/sdk/test/fixtures/item-03/model-call-output.v1.json
packages/sdk/test/item-03/model-call-dispatch.test.ts
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
```

禁止改 010-A / leftover consume、03-011 产品、013-E 产品、04-004 产品、05-008、Host crate、public facade。不得新建 `010-H` / `010-L` / `013-F`。数字字面不得下划线。

### leftover 验收

`model-call-output.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-064",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `output-finalize-once` | dispatched；structuredOutput.finalize=1；create=1；commit=1 |
| `unknown-no-output` | unknown；structuredOutput.finalize=0 |
| `not-dispatched-no-output` | known_not_dispatched；structuredOutput.finalize=0 |
| `factory-missing-structured-output` | `MODEL_INPUT_INVALID`；execute=0 |
| `output-finalize-throw` | finalize throw → `MODEL_INPUT_INVALID`；create=1；commit=0 settle=0 |

另证：SOURCE 含 `structuredOutput`；不含 `structured-output-service` / `schema-validation` / `Date.now` / `010-H` / `010-L` / `FX-ITEM-03-022`。FX-055 / FX-056 / FX-057 / FX-059 / FX-060 / FX-061 回归。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-call-dispatch.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/structured-output.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/model/application/call-model.ts packages/sdk/test/item-03/model-call-dispatch.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：dispatched structuredOutput.finalize=1 且仍不 iterate 正文；unknown / known_not_dispatched finalize=0；无 `010-H`/`010-L`/`013-F`；无 `FX-ITEM-03-022` / `FX-ITEM-03-007`；03-011 / 03-019 / 04-011 页首未改成整页 ready。越界则 `contract_review`。本 WO 不改 roadmap、不 push origin。

### 2026-08-23 leftover 核对（structuredOutput.finalize 产品之后；不冻）

leftover `structuredOutput.finalize` 已交付。本轮再核 iterate 正文 / typed T / public / Clock：

- wrapping leftover-pin finalize 当 iterate 正文 **过薄**。03-011 leftover remaining unique 仍不 iterate。
- wrapping leftover-pin finalize 当 typed `T` **过薄**。`WO-ITEM-05-009` / OutputContractValidationPort 整表仍开。
- wrapping leftover-pin finalize 当 public facade **过薄**。`WO-ITEM-03-019` 仍开。
- wrapping leftover-pin finalize 当 Clock / 004-AT get **过薄**。
- **KEEP_BLOCKED。** 禁止 `010-H` / `010-L` / `013-F`。不得占用 `FX-ITEM-03-022` / `FX-ITEM-03-007`。不得把 03-011 / 03-019 / 04-011 整页标 ready。

### 0.1 已关闭（本页不再当作开工缺口）

| ID | 原 gap | 裁决 | 本页消费的 accepted 事实 |
|---|---|---|---|
| `BLOCK-03-010-01` | Plan 只列 `WO-ITEM-04-009`；004/005/007 未冻结 | **关闭。** 004/005/007 均 `ready / done / accepted`。Plan 改为直接源。`WO-ITEM-04-009` 只是 recovery classifier，不是 command producer | `OperationCommandPort` / `OperationQueryApi`；eventIntent 由 ITEM-04 从 command fact 派生；`ResultResourceApi.create` |
| `BLOCK-03-010-02` | snapshot 无 revision；prepare 无 new/join/replay；无 handle；ID 未冻结 | **关闭。** 不发明 `prepareOrReplay` / `beginAttempt` / 第二 fence。revision 在 `ExactRef`；new/join/replay 由 `prepare` 的 `disposition` + `operation.state` 判定 | 见第 4.2、4.4 节 |
| `BLOCK-03-010-03` | WO-008 未冻结 receipt / lease / capability | **关闭。** 008 `done / accepted`。**禁止**发明 `recordGuardDigest`、第二 resolution row 或把 Policy/fence 写回 receipt。008 已把 fence 明确后置为本页 + ITEM-04 `prepareAttempt`/`markDispatched` | 每次 dispatch 重跑 `prepareUse`；`dispatchFingerprint` 纳入 `receiptDigest + frozenBundleRef + frozenBundleReceiptDigest + capabilityRequirementDigest + capabilityFingerprint + modelUseDigest + providerLeaseDigest` |
| `BLOCK-03-010-06` | options bounds / absent / budget / unsupportedFields | **关闭。** 接受第 4.3、5.1～5.3 节；Contract/Behavior 已同步 | 显式值不 clamp/drop/provider-default；success `unsupportedFields` exact `[]` |
| `BLOCK-03-010-08` | 无 journal / 无正文 sink | **关闭（ITEM-03 消费裁决）。** 不发明 incremental writer 或第二 live-body channel。005 禁止正文入 journal；007 明确 incremental sink 须另改 CTR，本页不创建 | 正文只在 adapter `finalize` 后一次 `ResultResourceApi.create`；safe progress 只经 ITEM-04 command→eventIntent；live handle/subscribe 归 ACT-014/006 |
| `BLOCK-03-010-09` | typed `T` / validator 关系 | **关闭。** 接受第 4.6 节 consumer seam。ACT-011 仍是 validator producer | `none` 只返回 closed `CanonicalModelResult`；typed `T` 必须等 ACT-011 exact attachment |
| `BLOCK-03-010-10` | 无 Clock owner | **关闭。** 接受第 4.7 节。Clock 只采 accepted ITEM-02 monotonic reading | Host connect/idle/total 仍归 ACT-012；本页只做一次 terminal CAS |
| `BLOCK-03-010-11` | 无 fixture schema / VAL | **关闭。** 接受第 7 节 schema/counts 与 `VAL-ITEM-03-041～045` | allowlist 六文件；argv 以第 7.4 节为准 |

### 0.2 仍阻塞

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-03-010-04` | **关闭。** `WO-ITEM-03-009` `done/accepted`（`4783a9f`）。本页只消费 `ResolvedModelInputV1` / fingerprints / batch guard | ITEM-03 ACT-009 | 不重做 resolve；不读 body |
| `BLOCK-03-010-05` | 非空 `ModelToolDefinition[]` 无 Runtime-scoped freeze/use guard/delete-vs-fence producer，无法证明 `MODEL_TOOL_DEFINITION_STALE`。空 definitions 由本页第 4.3 节关闭，不等待 ITEM-14 | **剩余唯一 owner = ITEM-14 + ITEM-06 freeze**。本页只投影 | 冻结 metadata-only `FrozenModelToolBundleV1` 或 byte-equivalent：exact ref/revision/name/description/schema fingerprint/snapshot digest/use guard。本页不读 Tool repository。见本节 leftover |
| `BLOCK-03-010-07` | 现有 `ModelNetworkHostPort.dispatch(): AsyncIterable` 仍是一阶段，不能区分 `known_not_dispatched` / `dispatched` / `unknown`；ITEM-12 / Host network / ACT-012 无 producer | **剩余唯一 owner = ACT-012 + ITEM-12 / ITEM-02 Host**（`012-01` / `012-03` 产品 / `012-04` / `012-08` + `12-005`）。本页只消费 | **prepare 消费半边已由 `WO-ITEM-03-010-F` 关闭**。**execute-intent 编译半边已由 `WO-ITEM-03-010-J` 关闭**。**execute-intent 绑定半边已由 `WO-ITEM-03-010-K` 关闭**。**五键 durable 半边已由 `WO-ITEM-04-004-AP` 关闭**。**008 persist / Operation-ref 核验半边已由 `WO-ITEM-05-008-BOUND` / `READ` 关闭**。**execute → consume+ambiguous 半边已由 [`012-V`](./WO-ITEM-03-012-V.md) 关闭**（仍 `SEND_CLOSED`；`dispatching_ambiguous` 不是本页三态）。`execute` 三态 / sink / live write / `12-005` per-touch 仍归上述 owner；`execute` 只在 `markDispatched(applied)` 之后。JS execute-intent 半边已停。见本节 leftover。scripted double 不能声称真实 network |

`04` 已关。解锁顺序：先关闭 `05/07` 的真实 producer，两项全部 accepted 后才可把设计状态改为 `ready`。执行还必须等待这些 producer 实现 accepted。不得把 008 已拒绝的 `recordGuardDigest` / Policy-on-receipt 或 ITEM-04 已否定的 `beginAttempt` 当作解锁条件。

### 0.3 2026-08-19 leftover：012-V 之后仍不能再切 JS 半边

**本轮禁止新建字母切片。** 不冻 `010-L`（下一空字母；本轮不建该页）。不得占用 `010-H` / `012-G` / `004-AO`。不得再拆 008 航海词孪生。不得在本页建 Host-private 表。不得让 JS `execute()` 可达外呼。不得把 `WO-ITEM-03-010` / `WO-ITEM-03-012` / `WO-ITEM-05-008` / `WO-ITEM-04-011` / `WO-ITEM-12-005` 整页标 ready。

[`012-V`](./WO-ITEM-03-012-V.md) 已 `ready/done`：八键 execute + `claim_dispatch` + `promote_dispatch_ambiguous` 后仍 `MODEL_NETWORK_SEND_CLOSED`；inspect=`dispatching_ambiguous`；token `consumed=1`。**这不解本页 `05` / `07`，也不授权冻新切片。** `dispatching_ambiguous` + 0 request byte 不是本页三态 `known_not_dispatched | dispatched | unknown`。

010-A～K（跳过 H）已关 options / effort / timeout / existing-attempt / prepare / execute-intent compile+bind。JS execute-intent 半边（编译 / 绑定 / durable / Operation-ref 核验）已停。本页仍没有可独立观察、能关 `05` 或 `07`、且不解 Host send 的 leftover。

对下一刀逐项否决：

1. **再编译 / 再绑定 / 再装配 execute-intent 或补 `useTokenRef`：** 010-J/K 已交出闭集 + 两 ref + 三 timeout。把 012-V 第八键编进 010 是单个纯函数微 WO，解不开 `05` / `07`，也不解 live write。
2. **008 再包一层航海词孪生：** ADMIT/APPLY/BOUND/READ 已消费 010-J/K 与 durable 五键。再包 012-V `SEND_CLOSED` 只是 008 编排镜像，不是 Host execute / transport / sink / 三态。
3. **本页 Host-private 表或让 JS `execute()` 可达外呼：** 010 的 `execute()` 仍不可达。012-V 的 Host handler 可达但 0 request byte。进程内 latch/Map/AtomicStore 行不能区分三态，且与否决的 `012-R` 同形。Host-private 表归 ACT-012，本页禁止新建。
4. **`markDispatched` 后调 execute / sink / 三态：** leftover 的剩余唯一 owner 仍是 ACT-012 + ITEM-12 / ITEM-02 Host。本页只消费，不能在 JS 里把 `dispatching_ambiguous` 伪造成本页三态。
5. **非空 Tool freeze 投影：** 空 definitions 已由 010-A / §4.3 关。`FrozenModelToolBundleV1` 的剩余唯一 owner 是 ITEM-14 + ITEM-06 freeze；本页只投影。再切 Domain classify 不产生 Runtime-scoped freeze/use guard/delete-vs-fence。
6. **消费 012-W IP 分类：** 012-W 是 Host-only 分类半边，无 JS export。006 把 IP 表归 Host。本页再切 Domain 孪生不解 `07`。

012-V 之后仍缺、不得借本页标 ready：

| leftover | 剩余唯一 owner | 本页角色 |
|---|---|---|
| `BLOCK-03-010-05` `FrozenModelToolBundleV1` | ITEM-14 + ITEM-06 freeze | 只投影；不读 Tool repository |
| `BLOCK-03-010-07` Host execute 三态 `known_not_dispatched \| dispatched \| unknown` | ACT-012 + ITEM-12 / ITEM-02（`012-01` / `012-04` live write / `012-08` after-dispatch cancel + `12-005` per-touch） | 只消费；012-V 的 `dispatching_ambiguous` + `SEND_CLOSED` 不是本页三态 |
| live write / DNS / TLS / HTTP | ACT-012 `012-04`（012-T 只关 fail-closed；012-W 只关分类） | 不发网 |
| output sink / ResultResource / terminal | `BLOCK-05-008-13` + ACT-011/013/014；本页 `08` 已关「不发明 incremental writer」 | 不新建 sink |
| `12-005` per-touch | ITEM-12 ACT-005：005-D 只关 lease 产品「不可达」；OS / same-command / per-touch 仍开 | 不倒逼 12-005 ready；不领 §4.3 |

**本页仍 `incomplete/blocked`，不得标 ready。**

### 0.4 2026-08-19 leftover 核对（012-Y 之后；本轮不冻）

012-W/X/Y 已关 IP 分类 / Host 查表 / planted resolver。**这不解本页 `05` / `07`。** 本 leftover **禁止新建 `010-L`**（下一空字母；本轮不建该页）。不得占用 `010-H` / `012-G` / `004-AO`。不得再拆 008 航海词孪生。不得在本页建 Host-private 表。不得让 JS `execute()` 可达外呼。不得接线 execute → planted resolver。不得把 `010` / `012` / `008` / `04-011` / `12-005` 整页标 ready。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| 再编译 / 再绑定 execute-intent 或补 `useTokenRef` | **微 WO，不新建** | 010-J/K 已交出闭集。把 012-V 第八键编进 010 解不开 `05` / `07` / live write |
| 008 再包一层航海词 | **否决** | ADMIT/APPLY/BOUND/READ 已停 JS execute-intent 半边。再包 `SEND_CLOSED` 不是 Host 三态 |
| 本页 Host-private 表 / JS `execute()` 外呼 | **禁止** | 010 的 `execute()` 仍不可达。进程内 latch 不能区分三态，与否决的 `012-R` 同形 |
| 非空 Tool freeze 投影 | **不能冻** | 空 definitions 已由 010-A / §4.3 关。`FrozenModelToolBundleV1` 剩余唯一 owner = ITEM-14 + ITEM-06 freeze |
| 消费 012-W/Y 作 JS Domain 孪生 | **不能冻** | 012-W/Y 是 Host-only；006 把 IP 表归 Host。不解 `07` |
| `markDispatched` 后调 execute / sink / 三态 | **外国 owner** | ACT-012 + ITEM-12 / ITEM-02。012-Y 之后仍缺 12-005 per-touch、live write、after-dispatch cancel。`dispatching_ambiguous` + 0 byte 不是本页三态 |

本 leftover 没有产品 allowlist、没有新 CTR/FX。页首保持 `incomplete/blocked`。

## 1. 功能与目标

本任务是 Model 调用的唯一 application orchestrator。它把 already-closed 用户意图绑定到唯一 Operation/Attempt，完成 resolution/input/Tool/options/output-mode preflight，准备 Provider request，在 `markDispatched(applied)` 之后才调用 transport，并把资源、usage 摘要和 terminal 交回各自唯一 owner。

用户结果：

- 同一 `idempotencyKey + commandFingerprint` 只 `prepare` 一个 Operation，至多一次 P0 dispatch；running 调用 join，terminal 调用 `replayTerminal`。
- unsupported option、stale Tool/resource/model、structured 不足、budget deny、Credential/Policy unavailable 全部在 dispatch 前失败，Provider call count=0。
- cancel/connect/idle/total timeout、Provider terminal、resource failure 与 caller race 只有一个 ITEM-04 terminal CAS winner；late frames 不改变结果。
- `markDispatched(applied)` 之后无法证明 Provider 结果时 `markAttemptUnknown`，不自动创建第二个可能计费的请求。
- Runtime 与 scripted transport 共用同 domain validator、preimage、state reducer 和 error projection；scripted 实现不声称真实 network/secret/Host durability。

非目标：

- 不实现真实 network / Credential 注入 / Policy enforcement（ACT-012），不实现 structured validator（ACT-011），不追加 usage ledger（ACT-013），不做 automatic retry/failover（ACT-018）。
- 不直接 new/persist Operation、Attempt、Event 或 ResultResource，不读其 repository/Store，不 mint sequence/cursor/resource manifest，不调用 CanonicalEventJournalWriter。
- 不读取 secret、endpoint、authorization/header、raw path、resource bytes，不把 Provider raw frame/body/error 写入 public error 或 journal。
- 不建立第二 Tool/Model/Resource freeze registry、第二 event emitter、第二 terminal latch 或 module-global idempotency Map。
- 不发明 `beginAttempt`、`prepareOrReplay`、`recordGuardDigest` 或 incremental ResultResource writer。
- 不联网，不要求真实 Provider key，不修改任何 built-in adapter 或 public facade。

需求：`M-02`、`M-05`、`M-07`、`M-08`、`S-04`、`S-05`、`REL-02`、`REL-05`、`REL-06`、`SEC-01`、`SEC-04`、`SEC-05`、`SEC-14`。行为：`BEH-ITEM-03-005/006/007/008/012/021`。

## 2. 必要背景与系统边界

### 2.1 accepted source fixed point

| source | 本任务只消费 |
|---|---|
| WO-ITEM-03-001/002/003/004 | canonical Provider request/frame/event/result、exact adapter、safe ProviderFailure |
| WO-ITEM-03-008 | `ModelResolutionReceipt`、`prepareUse` → `ModelResolvedUseV1`；无 Policy proof、无 `recordGuardDigest` |
| WO-ITEM-03-009（仍 blocked；ITEM-03 design 已收口，等 ITEM-04 `07/04`） | resolved messages / `messageIntentFingerprint` / `messagesFingerprint` / `batchGuardDigest` |
| WO-ITEM-04-004 | `prepare` / `prepareAttempt` / `markDispatched` / `markReceiving` / `settleAttempt` / `markAttemptUnknown` / `reconcileAttempt` / `cancel` / `failValidation` / `get` / `replayTerminal` |
| WO-ITEM-04-005 | command fact 内派生的 safe eventIntent；本页不 append journal |
| WO-ITEM-04-007 | `ResultResourceApi.create` 一次发布正文；`bindForUse` 由 009 调用后交给本页 |
| ITEM-14 + ITEM-06（仍 blocked） | 非空 Tool 的 `FrozenModelToolBundleV1` |
| CTR-ITEM-02-002/003 | ExactRef/SHA、accepted Clock |
| ACT-011 consumer seam | 第 4.6 节；本页不实现 validator |
| ACT-012 consumer seam | 第 4.5 节；本页只有 scripted test double |

任一 source export/path/signature/preimage/error/state 漂移时停止，不写 shim、overload、`as unknown as`、local Map、fake lease 或 direct repository fallback。

### 2.2 owner 与文件职责

| 文件 | 唯一职责 | 禁止承担 |
|---|---|---|
| `domain/model-call.ts` | closed intent/preflight/dispatch/terminal values、option/Tool checks、canonical bytes/digests、pure reducer、safe error projection | I/O、Clock、AbortController、Operation/Event/Resource persistence、adapter/network |
| `application/call-model.ts` | 唯一控制顺序、只调用 accepted capabilities、single-terminal coordinator | direct Store/repository、sequence mint、secret/network、parser、automatic retry、journal append |
| `model-call-races-v1.json` | FX-006 independent literal call-count/fence/race/recovery oracle | raw prompt/response/secret/header、production helper 生成 expected |
| `model-call-options-v1.json` | FX-016 independent literal option/Tool/preimage oracle | provider-name heuristic、dynamic defaults、production helper 生成 expected |
| `model-call.test.ts` | orchestration/Operation/transport/resource/event/recovery tests | 第二 state machine、real network/Host claim |
| `model-call-options.test.ts` | pure closed validator/preimage/capability mutation-kill | 改 adapter/source Contract、联网 |

ITEM-04 始终是 Operation/Attempt/Event/ResultResource 唯一 writer；ITEM-14/06 始终是 Tool truth owner；ITEM-12/Host 始终是 network enforcement owner。ACT-010 只拥有 ModelCall 用例与 pure request policy。

## 3. 架构位置与调用链

```text
App / Function / Agent
→ future runtime.modelCalls.start (ACT-019 thin facade → ITEM-04 OperationHandle)
→ ModelCall application
→ closed copy + commandFingerprint
→ OperationCommandPort.prepare(kind="model_call", operationId, inputFingerprint=commandFingerprint, idempotencyKey)
   replayed + running  → 下游 0，返回 committedOperationRef
   replayed + terminal → replayTerminal，下游 0
   applied + prepared  → 继续
→ WO-008 prepareUse + WO-009 resolved input + ITEM-14 Tool freeze
→ ACT-011 output-mode prepare + option/Tool/budget preflight
→ exact ProviderAdapter.prepare（纯 request bytes）
→ ModelCallDispatchPort.prepare（Credential/Policy，Provider effect=0）
→ OperationCommandPort.prepareAttempt
→ OperationCommandPort.markDispatched（唯 applied 授权 execute）
→ ModelCallDispatchPort.execute
→ ProviderWireFrame → exact adapter.consume/finalize
→ first content → markReceiving
→ ResultResourceApi.create（finalize 后一次）
→ settleAttempt 或 markAttemptUnknown
→ committedOperationRef / snapshot（public handle 后置 ACT-019/014）
```

硬顺序是 `prepare Operation → complete preflight → prepare authorization → prepareAttempt → markDispatched(applied) → execute once → terminal once`。任何分支都不得先调用 Provider 再补 fence，也不得把 preflight bool 当作 durable guard。

## 4. 技术逻辑

本节是待上收 target。`04/05/07` 未 accepted 前，类型名只表达消费要求，不允许在 ACT-010 本地实现其 owner。

### 4.1 本任务拥有的 closed domain values

```ts
export interface ModelCallIntentV1 {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly resolutionReceiptDigest: `sha256:${string}`;
  /** Pure fingerprint over caller text/resource refs/Tool history before any resource I/O. */
  readonly messageIntentFingerprint: `sha256:${string}`;
  readonly toolDefinitionsFingerprint: `sha256:${string}`;
  readonly structuredModeIntentFingerprint: `sha256:${string}`;
  readonly requestedOptionsFingerprint: `sha256:${string}`;
  readonly timeoutsFingerprint: `sha256:${string}`;
  readonly budgetFingerprint: `sha256:${string}`;
  readonly failoverPolicyRef?: ExactRef<"failover-policy">;
  readonly outputValidatorFingerprint?: `sha256:${string}`;
  readonly commandFingerprint: `sha256:${string}`;
}

export interface ModelCallPreflightReceiptV1 {
  readonly schemaVersion: 1;
  readonly commandFingerprint: `sha256:${string}`;
  readonly resolutionReceiptDigest: `sha256:${string}`;
  readonly messagesFingerprint: `sha256:${string}`;
  readonly toolDefinitionsFingerprint: `sha256:${string}`;
  readonly optionResolution: ModelOptionResolutionReceipt;
  readonly structuredOutputFingerprint: `sha256:${string}`;
  readonly requestBodyDigest: `sha256:${string}`;
  readonly requestMetadataBytes: number;
  readonly guardSetDigest: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

export type ModelCallReducerPhase =
  | "prepared" | "preflighted" | "fenced" | "dispatching"
  | "receiving" | "settling" | "terminal" | "unknown";

export type ModelCallTerminalV1 =
  | Readonly<{
      kind: "completed";
      resultResourceRefs: readonly ExactRef<"result-resource">[];
      providerResultFingerprint: `sha256:${string}`;
      terminalFingerprint: `sha256:${string}`;
    }>
  | Readonly<{
      kind: "failed";
      errorCode: ModelDomainError["code"];
      retryEligible: boolean;
      causeRef?: string;
      terminalFingerprint: `sha256:${string}`;
    }>
  | Readonly<{
      kind: "cancelled";
      reasonCode?: string;
      terminalFingerprint: `sha256:${string}`;
    }>
  | Readonly<{
      kind: "reconciliation_required";
      reasonCode: string;
      causeRef?: string;
      terminalFingerprint: `sha256:${string}`;
    }>;
```

所有 values 都是 closed plain own-enumerable graph、fresh copy、deep frozen；拒绝 extra/missing/symbol/inherited/accessor/class/proxy/coercion/explicit undefined/nonfinite/negative zero/cycle。`AbortSignal` 是 application-only capability：入口同步读取一次并保存 identity，不进入 domain graph、fingerprint、持久化或日志。

### 4.2 source-owned inputs 必须具备的最小 shape

ACT-010 不得重声明下列实体，只能从 accepted source import：

- `ModelResolutionReceipt` + `ModelResolvedUseV1`：每次 dispatch 重跑 `prepareUse`。能力来自 `frozenModel` 与 frozen adapter descriptor。lease 是 process-local，不持久化、不追溯撤销。**不得**新增 `recordGuardDigest`。
- WO-009 pure input（仍 blocked）：I/O 前的 `messageIntentFingerprint`；`ResolvedModelInputV1` 另含 resolved messages、resource bindings/guards 与 `messagesFingerprint`。正文 graph 不写 journal。
- 非空 Tool：`FrozenModelToolBundleV1`（仍 blocked）保持 caller order、unique exact refs/names、schema/snapshot fingerprints、guard set、bundle digest；无 attachment/execute capability。空 definitions 不调用 ITEM-14。
- ITEM-04 command/query：`prepare` 返回 `OperationMutationReceipt`。`applied` + `state="prepared"` = new；`replayed` + `running` = join；`replayed` + terminal = local replay。`IDEMPOTENCY_CONFLICT` 不创建新 Operation。`markDispatched` 只有 `disposition="applied"` 授权该 caller 一次 execute；`replayed/no_change` 的 Provider call=0。
- ITEM-04 正文：`ResultResourceApi.create` 在 finalize 后一次 publish；无 raw repository/path/chunk manifest。本页不传 `eventIntent`，不调用 journal writer。

这些 shape 有任何一项缺失都按第 0 节回到唯一 owner，禁止在 `model-call.ts` 创建 local substitute。

### 4.3 options 与 Tool closed policy target

P0 target 规则必须整体 accepted，不能挑一部分实现：

- `maxOutputTokens` 为 integer `1..2147483647`；`temperature` finite `0..2`；`topP` finite `0..1`；`seed` 为 integer `-2147483648..2147483647` 且非 negative zero。
- `stopSequences` 显式存在时 items `1..64`，每项 UTF-8 `1..1024` bytes，总 bytes `1..16384`；保持顺序与 duplicate，不 trim/dedupe。
- absence 不等于 provider default：除 Tool 字段外 effective 保持 absent。Tool definitions 为空时 effective choice 固定 `none` 且 parallel=false；非空且 caller 未给 choice 时固定 `auto` 且 parallel=false。这个 SDK default 必须进入 receipt/preimage。
- `options.maxOutputTokens` 是 Provider request 值；`budget.maxOutputTokens` 只是上限。二者都存在时前者必须 `<=` 后者；budget 不会静默 clamp 或补一个 required Provider option。需要 max tokens 而 effective 仍 absent 的 adapter 在 preflight 失败。
- 每个显式 option 都必须同时落在 exact Model 与 adapter capability 交集；unsupported、out-of-range 或 adapter-required absent 稳定拒绝。success 的 `unsupportedFields` 必须 exact `[]`，不得返回“成功但忽略”。
- Tool definitions `0..128`；exact ref 与 name 分别唯一；name 沿既有 regex；description UTF-8 `0..4096` bytes；canonical schema bytes `1..65536`；复算 schema fingerprint 并匹配 frozen snapshot。
- `exact_tool` 必须在 bundle 中按 exact ref 恰好命中一项；`required|auto|exact_tool` 要求 definitions 非空；`none` 要求 `parallelToolCalls=false`；显式 `parallelToolCalls=true` 要求 Model 与 adapter 都支持。
- Tool bundle/schema/guard drift 使用 `MODEL_TOOL_DEFINITION_STALE`；choice 关系错误使用 `MODEL_TOOL_CHOICE_UNAVAILABLE`；option support/range/required absent 使用 `MODEL_OPTION_UNSUPPORTED`；malformed graph/bounds 使用 `MODEL_INPUT_INVALID`。

### 4.4 pure reducer 与 application 控制顺序

ID 与 command key 必须确定性，禁止 `Date.now` / `Math.random`：

```text
operationId = "mcall_" || hex(SHA256(UTF8("prologue-model-call-operation-id-v1\0") || FRAME(ownerNamespaceDigest) || FRAME(idempotencyKey)))
attemptId   = "matt_"  || hex(SHA256(UTF8("prologue-model-call-attempt-id-v1\0") || FRAME(operationId) || FRAME("1")))
prepareKey          = caller idempotencyKey
prepareAttemptKey   = "mcall-attempt-1:"  || caller key
markDispatchedKey   = "mcall-dispatch:"   || caller key
markReceivingKey    = "mcall-receiving:"  || caller key
settleKey           = "mcall-settle:"     || caller key
failValidationKey   = "mcall-fail:"       || caller key
cancelKey           = "mcall-cancel:"     || caller key
markUnknownKey      = "mcall-unknown:"    || caller key
```

1. 在第一个 `await` 前 closed-copy public input，捕获 signal identity 与 entry-aborted fact，验证 Session/key/timeouts/budget/options/message/ref 形状并计算 command preimage。malformed 失败直接 reject `start`，Operation calls=0；aborted 不是 malformed，继续用于 same-key replay 判定。
2. 调 ITEM-04 `prepare({kind:"model_call", sessionRef, operationId, inputFingerprint:commandFingerprint, idempotencyKey:prepareKey})`。`IDEMPOTENCY_CONFLICT` 直接 reject 且后续 0。`replayed` 且 `operation.state` 为 running：立即返回 `committedOperationRef`，不重新 resolve/bind/freeze/prepare adapter 或 dispatch。`replayed` 且 terminal：`replayTerminal`，下游 0。只有 `applied` 且 `prepared` 继续。
3. new 分支若 entry 已 aborted，先 `cancel` prepared Operation 并返回 snapshot，所有 preflight/Provider 调用 0；否则只使用本页派生的 `attemptId`，按固定顺序取得 WO-008 `prepareUse`、WO-009 resolved input、Tool frozen bundle（空 Tool 跳过 ITEM-14）。任一失败经 `failValidation` 终结 Operation，Attempt 仍未 `markDispatched` 且 dispatch=0。
4. 调 output-mode prepare；再按 `input → Tool → structured mode → options → timeouts → budget` 顺序 preflight。P0 `failoverPolicyRef` 必须 absent；存在即 `FAILOVER_NOT_ALLOWED` 且 dispatch=0。P0 不调用 UsageBudget。
5. 组装 closed `CanonicalModelRequest`；调用 exact adapter `prepare` 一次。复验 body `1..1048576` bytes、body digest、route/public headers 与 initial state；纯失败 `failValidation`。
6. 调 dispatch Port `prepare` 一次，取得 Credential/Policy/network guards 和 expiry；它不得触达 Provider。若 signal 已 abort 或 deadline 不足，`cancel`，不写 `markDispatched`。
7. 构造 preflight/guard/dispatch fingerprints；`prepareAttempt` 一次，再 `markDispatched` 一次。`resolutionReceiptRef` = `receipt.receiptDigest`（string，不是第二 ledger ref）。只有 `markDispatched.disposition="applied"` 可 execute；`replayed/no_change` Provider=0。CAS/revision loser Provider=0。
8. fence 成功后恰好调用 dispatch Port `execute` 一次。`known_not_dispatched` 可 `settleAttempt` failed/cancelled；`unknown` 必须 `markAttemptUnknown`；只有 `dispatched` 消费 frames。
9. wire frame 只进 exact adapter `consume`。application 把正文留在内存直到 finalize；safe progress 只通过后续 ITEM-04 command 派生 event。首个 accepted content 调 `markReceiving`。任何 gap/reorder/parser/limit failure 只产生一个 terminal candidate。
10. exact adapter `finalize` 后，output-mode 完成验证，`ResultResourceApi.create` 一次得到 exact refs；再以 current revisions 调用 `settleAttempt` 一次。Usage 只作为 provider terminal fact 传递，ACT-013 另行 append immutable receipt。
11. 所有 terminal 候选经过 pure first-winner reducer；CAS loser 读取 ITEM-04 current terminal 并返回同 `committedOperationRef`。late frame、late timer、late cancel 调用数可见但 state/event/resource 写入 0。

只有步骤 1 的 malformed input、步骤 2 的 idempotency conflict 可让 `start` 本身 reject。new Operation 建立后发生的所有 preflight/dispatch/terminal 失败都必须成为 existing snapshot 可查询的 closed terminal/reconcile 状态，不能既 reject 又留下无人可找的 Operation。

### 4.5 两阶段 dispatch consumer Port target

```ts
export interface ModelCallDispatchPort {
  prepare(input: Readonly<{
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    resolution: ModelResolvedUseV1;
    request: ProviderWireRequest;
    requestBodyDigest: `sha256:${string}`;
    connectTimeoutMs: number;
    idleTimeoutMs: number;
    totalTimeoutMs: number;
  }>): Promise<ModelDispatchPreparationV1>;

  execute(input: Readonly<{
    attemptRef: ExactRef<"attempt">;
    preparation: ModelDispatchPreparationV1;
    request: ProviderWireRequest;
    signal?: AbortSignal;
  }>): Promise<ModelDispatchOpenResultV1>;
}

export interface ModelDispatchPreparationV1 {
  readonly schemaVersion: 1;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly credentialUseTokenRef: string;
  readonly enforcementLeaseRef: string;
  readonly requestBodyDigest: `sha256:${string}`;
  readonly expiresAtMs: number;
  readonly guardDigest: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

export type ModelDispatchOpenResultV1 =
  | Readonly<{
      outcome: "known_not_dispatched";
      failure: ProviderFailure;
      receiptDigest: `sha256:${string}`;
    }>
  | Readonly<{
      outcome: "dispatched";
      dispatchReceiptRef: string;
      dispatchReceiptDigest: `sha256:${string}`;
      frames: AsyncIterable<ProviderWireFrame>;
    }>
  | Readonly<{
      outcome: "unknown";
      reasonCode: string;
      causeRef?: string;
      receiptDigest?: `sha256:${string}`;
    }>;
```

`prepare` 只形成 opaque Host authorization facts；JS 不得读取 token 内容或持久化可复用 secret handle。`execute` invocation 本身是外部副作用起点：Promise pending 时进程退出、response loss 或畸形 outcome 一律 unknown。`known_not_dispatched.failure.dispatchKnown` 必须 false；`dispatched` 后任何 failure 的 `dispatchKnown` 必须 true；矛盾 shape 是 Contract violation 并进入 reconcile。本 Port 在 `BLOCK-03-010-07` 关闭前不得由本 WO 实现真实 Host。

### 4.6 output-mode seam 与 typed result

```ts
export interface ModelCallOutputModePort {
  prepare(input: Readonly<{
    structuredMode: StructuredMode;
    outputValidator?: ModelCallStartInput<unknown>["outputValidator"];
    adapterCapabilities: ProviderAdapterCapabilities;
    modelCapabilities: ModelCapabilities;
  }>): Promise<Readonly<{
    resolvedStructuredOutput?: ResolvedStructuredOutput;
    fingerprint: `sha256:${string}`;
  }>>;

  finalize<T>(input: Readonly<{
    modeFingerprint: `sha256:${string}`;
    providerResult: CanonicalModelResult;
    resultResourceRefs: readonly ExactRef<"result-resource">[];
  }>): Promise<T>;
}
```

最终 public target 必须区分：`structuredMode=none` 且无 validator 时只返回 closed `CanonicalModelResult` projection；typed `T` 要求 non-none mode、matching exact Contract ref/schema fingerprint 和 attached validator。`outputValidator` 不能只是 caller 声称的 fingerprint；attachment 由 ACT-011/Runtime composition 复验。未验证对象永不作为 `T` terminal value。本页内部返回 `committedOperationRef` + snapshot；`OperationHandle<T>` 由 ACT-019/014 包装。

### 4.7 deadline、cancel 与 single-terminal

- timeouts closed 范围沿 CTR-004：connect `100..120000`、idle `100..300000`、total `100..1800000`，connect/idle 均不大于 total。
- accepted Clock 在 new Operation 分支只取一个 monotonic start/deadline basis；wall time、`Date.now()`、test sleep 和 caller clock 不得参与裁决或 fingerprint。
- Host 负责 connect/idle/total 计时和 abort 真实 transport（ACT-012）；application 负责把 Host closed outcome 映射到唯一 terminal CAS。JS timer 只能作为 wake-up，不能凭自身声明 network 未 dispatch。
- entry 已 aborted：closed input 仍先进入 ITEM-04 idempotency 判定；existing running/terminal 照常返回原 ref，new 则 `cancel` prepared 并返回 snapshot，preflight/fence/Provider 均为 0。`markDispatched` 前后续 abort 同样 cancel prepared；其后 abort 必须等待 Host outcome，不能把 unknown 改成 cancelled。
- restart 不恢复旧 AbortSignal、timer 或 stream iterator。只读 ITEM-04 durable Attempt：pre-fence 允许 caller 同 key 重入，post-fence 非 terminal 进入 unknown/reconcile，terminal 只 local replay。

## 5. Contract

### 5.1 canonical preimages

所有可变段用 4-byte unsigned big-endian `FRAME`；exact string 为 UTF-8，不 normalize/trim；optional 用 single byte `0x00` absent、`0x01 || FRAME(value)` present；ExactRef 使用 CTR-ITEM-02-002 唯一 canonical bytes；SHA 只用唯一 kernel helper。

```text
requestedOptionsFingerprint = SHA256(
  UTF8("prologue-model-call-options-v1\0")
  || OPT(maxOutputTokens) || OPT(temperature) || OPT(topP)
  || OPT(stopSequenceCount + ordered framed strings)
  || OPT(seed) || OPT(toolChoice canonical bytes)
  || OPT(parallelToolCalls) || OPT(reasoningEffort)
)

toolDefinitionsFingerprint = SHA256(
  UTF8("prologue-model-call-tools-v1\0")
  || FRAME(base10DefinitionCount)
  || FRAME(toolRef) || FRAME(name) || FRAME(description) || FRAME(schemaFingerprint)
  || ... in caller/frozen order
)

commandFingerprint = SHA256(
  UTF8("prologue-model-call-command-v1\0")
  || FRAME(sessionRef) || FRAME(resolutionReceiptDigest)
  || FRAME(messageIntentFingerprint) || FRAME(toolDefinitionsFingerprint)
  || FRAME(structuredModeIntentFingerprint) || FRAME(requestedOptionsFingerprint)
  || FRAME(timeoutsFingerprint) || FRAME(budgetFingerprint)
  || OPTIONAL(failoverPolicyRef) || OPTIONAL(outputValidatorFingerprint)
)

guardSetDigest = SHA256(
  UTF8("prologue-model-call-guard-set-v1\0")
  || FRAME(resolutionGuardDigest) || FRAME(resourceBatchGuardDigest)
  || FRAME(toolGuardDigest) || FRAME(dispatchPreparationGuardDigest)
)

resolutionGuardDigest = SHA256(
  UTF8("prologue-model-call-resolution-guard-v1\0")
  || FRAME(receiptDigest) || FRAME(frozenBundleRef)
  || FRAME(frozenBundleReceiptDigest) || FRAME(capabilityRequirementDigest)
  || FRAME(capabilityFingerprint) || FRAME(modelUseDigest)
  || FRAME(providerLeaseDigest)
)

dispatchFingerprint = SHA256(
  UTF8("prologue-model-call-dispatch-v1\0")
  || FRAME(operationRef) || FRAME(attemptRef) || FRAME(commandFingerprint)
  || FRAME(preflightReceiptDigest) || FRAME(requestBodyDigest)
  || FRAME(guardSetDigest)
)

terminalFingerprint = SHA256(
  UTF8("prologue-model-call-terminal-v1\0")
  || FRAME(attemptRef) || FRAME(terminalKind)
  || FRAME(providerResultFingerprint-or-EMPTY)
  || FRAME(orderedResultResourceRefs)
  || FRAME(errorCode-or-EMPTY) || FRAME(causeRef-or-EMPTY)
)
```

`idempotencyKey`、signal、Clock reading、raw message/tool 正文、Provider body、secret/token、owner 原文不进入 command preimage。正文只通过既有 messages/schema/resource/body digest 间接绑定。

### 5.2 error precedence 与可观察结果

| 顺序 | trigger | stable result | Operation / Attempt / Provider |
|---:|---|---|---|
| 1 | malformed/extra/bounds/ref/signal shape | `MODEL_INPUT_INVALID` | 0 / 0 / 0；`start` reject |
| 2 | same key different command fingerprint | `IDEMPOTENCY_CONFLICT` | existing unchanged / 0 new / 0；`start` reject |
| 3 | same key running/terminal | existing ref join/replay | 0 new / 0 new / 0 new |
| 4 | stale resolution/attachment/model guard | `MODEL_REF_STALE` 或 accepted resolution code | prepared→failed / 0 dispatched / 0 |
| 5 | stale/missing/foreign resource binding | accepted WO-009 safe code | prepared→failed / 0 dispatched / 0 |
| 6 | stale Tool bundle/schema/use guard | `MODEL_TOOL_DEFINITION_STALE` | prepared→failed / 0 dispatched / 0 |
| 7 | Tool choice relation | `MODEL_TOOL_CHOICE_UNAVAILABLE` | prepared→failed / 0 dispatched / 0 |
| 8 | structured/output-mode unavailable | `MODEL_OPTION_UNSUPPORTED` 或 `OUTPUT_VALIDATION_FAILED` | prepared→failed / 0 dispatched / 0 |
| 9 | option capability/range/required absent | `MODEL_OPTION_UNSUPPORTED` | prepared→failed / 0 dispatched / 0 |
| 10 | budget deny/unknown fail-closed | accepted budget code | prepared→failed / 0 dispatched / 0 |
| 11 | Credential/Policy/network prepare deny | `REAUTH_REQUIRED\|NETWORK_DENIED\|NETWORK_ENFORCEMENT_UNAVAILABLE` | prepared→failed / 0 dispatched / 0 |
| 12 | guard/CAS/lease drift at `markDispatched` | source stale/`LEASE_LOST`/`REVISION_CONFLICT` projection | prepared/failed / 0 dispatched / 0 |
| 13 | execute known-not-dispatched | mapped cancelled/timeout/provider code | running→terminal / fenced but known zero provider / 0 |
| 14 | execute pending loss/unknown/contract violation | `RECONCILIATION_REQUIRED` | reconcile / unknown / ≤1 possible |
| 15 | stream Provider failure | `MODEL_TIMEOUT\|PROVIDER_ERROR\|MODEL_CANCELLED` | terminal CAS / failed/cancelled / exactly1 |
| 16 | output validation after dispatched response | `OUTPUT_VALIDATION_FAILED` | failed；raw output 只受控 resource / failed / exactly1 |
| 17 | resource/journal/terminal commit outcome unknown | `RECONCILIATION_REQUIRED` | reconcile / unknown / exactly1；不重发 |

同一时刻多个错误只返回表中较早且已被 durably observed 的 winner；不得为了返回更早 code 覆盖已提交 terminal。public error 只允许现有 safe fields，message exact 等于 code，stack/raw cause/body/header/prompt/response/token/path 不得出现。

### 5.3 Contract 六要素

- **Input / output：** closed public start input→ITEM-04 `committedOperationRef` + snapshot；public `OperationHandle<T>` 后置 ACT-019/014。internal preflight/dispatch/terminal values schema1。
- **Errors：** 只使用第 5.2 节 stable codes；source unknown 或 shape contradiction fail closed 为 reconcile。
- **Mock：** scripted Operation/Event/Resource/Tool/dispatch/output-mode/Clock capabilities 共用 production domain；不声明真实 Keychain/network/policy/durability。
- **Consumers：** direct App、ITEM-05 Function、ITEM-08 Agent、ITEM-11 Tokenizer/Context、ACT-015 diagnostics 与四个迁移 consumer。
- **Version：** call/options/receipt/preimage schema1；default、field bounds、error precedence、fence/terminal 或 dispatch outcome 变化为 breaking/security review。
- **Owner：** ITEM-03 only ModelCall orchestration/pure policy；ITEM-04/06/12/14 owner 不变。

## 6. 行为与边界

### 6.1 idempotency、CAS 与并发

- same key/same fingerprint 并发时 ITEM-04 linearize 一个 new `prepare` winner，其余 `replayed` join；resolution/input/Tool/adapter/dispatch call count 分别至多 1。
- same key/different fingerprint 无新 Operation/Attempt/freeze/Provider；key 不写 event/error/log。
- different keys 可并行且互不共享 mutable adapter state/output sink/timer；每次 adapter `prepare` 获得 fresh state。
- cancel vs finished、timeout vs Provider failure、resource publish vs terminal settle 均由 ITEM-04 expected revisions 决定一个 winner；ACT-010 不得以 JS boolean 覆盖 CAS。
- resolution/resource/Tool/dispatch 事实在 `markDispatched` 前改变：mutation 先赢则 dispatch=0；fence 先赢则本 Attempt 继续使用已纳入 `dispatchFingerprint` 的冻结 facts。本页不要求 ITEM-04 新增 guard 字段。
- same Provider frame 不得消费两次；frame/event/sink sequence 各自严格单调。
- explicit retry 不属于本任务；old terminal 不 reopen。P1 failover 不得修改本 P0 loop 加入隐藏 Attempt。

### 6.2 crash、response loss 与 restart

| crash / loss point | restart truth | 允许动作 | 禁止动作 |
|---|---|---|---|
| closed validation 前 | no durable write | caller 重调 | 恢复 caller object/signal |
| Operation prepare commit 前 | no Operation 或 same-key winner | same key 重入（同 operationId） | 猜 Operation id / 换 key |
| prepare commit response loss | ITEM-04 command truth | same key 取得 original receipt | new key 自动替代 |
| prepared、preflight/`markDispatched` 前 | prepared Attempt 或尚无 Attempt、Provider 0 | same key 重算 pure/bind facts | 使用旧 in-memory lease |
| dispatch prepare response loss、fence 前 | Provider effect 0；Host auth outcome 可能 unknown | source exact reconcile 或 `failValidation` | 进入 Provider execute |
| `markDispatched` response loss | Attempt 可能 dispatched | ITEM-04 query；`applied` 才可 execute；不能证明则 unknown | 调 execute“试试看” |
| fence 后、execute outcome 前 | ≤1 Provider effect 可能发生 | `markAttemptUnknown`/reconcile | 第二 execute |
| stream 中断/进程崩溃 | dispatched/receiving，无 terminal receipt | unknown/reconcile | 拼接新 response 或重发 |
| resource create response loss | Resource/manifest truth 由 ITEM-04 决定 | exact query + terminal reconcile | 新建同正文第二 resource 猜结果 |
| terminal commit response loss | ITEM-04 terminal 或 unknown | local replay/query | Provider replay |
| terminal 后 restart | immutable Operation/Attempt/resource refs | local replay | re-resolve/revalidate/rebill |

### 6.3 security、privacy 与 limits

- raw message/tool/response/reasoning 正文、wire bytes、authorization、cookie、endpoint、Credential token、Policy lease、owner、absolute path 永不进入 journal safe payload、public error 或 fixture。
- safe progress 事件最多含 exact refs、sequence、kind、UTF-8 byte count、cumulative count 与 domain-separated digest；正文只经 finalize 后的 ResultResource。
- canonical request metadata 最大 1MiB；wire body 最大 1MiB；single frame 与 adapter buffer 沿 CTR-001；ResultResource 上限由 ITEM-04/Policy 更窄值决定，超限不 truncate 成功。
- Host request digest 在 Credential authorization、Policy enforcement、`markDispatched` 与 execute 四处 exact 相同；任一漂移零 network 或 reconcile。
- script transport 只能返回 synthetic safe frames；测试不读取 environment key、不监听端口、不访问 DNS。

## 7. 验收

### 7.1 FX-ITEM-03-006 target schema

```ts
interface ModelCallRacesFixtureV1 {
  readonly schemaVersion: 1;
  readonly positiveCases: readonly Readonly<{
    caseId: string;
    path: "text-success" | "tool-success" | "local-replay" |
      "running-join" | "known-not-dispatched" | "provider-failure";
    expectedOperationCreates: 0 | 1;
    expectedAttemptFences: 0 | 1;
    expectedDispatchCalls: 0 | 1;
    expectedTerminal: "completed" | "failed" | "running";
  }>[];
  readonly negativeCases: readonly Readonly<{
    caseId: string;
    trigger: "input-invalid" | "idempotency-conflict" | "resolution-stale" |
      "resource-stale" | "tool-stale" | "tool-choice" | "option-unsupported" |
      "structured-unavailable" | "budget-denied" | "credential-denied" |
      "network-denied" | "guard-drift" | "wire-protocol" | "output-invalid" |
      "journal-conflict" | "resource-failure" | "late-frame" | "raw-leak";
    expectedCode: string;
    expectedFenceCalls: 0 | 1;
    expectedDispatchCalls: 0 | 1;
  }>[];
  readonly recoveryCases: readonly Readonly<{
    caseId: string;
    point: "prepare-response-loss" | "preflight-crash" | "dispatch-prepare-loss" |
      "fence-response-loss" | "execute-response-loss" | "stream-crash" |
      "sink-publish-loss" | "terminal-commit-loss";
    outcome: "same-key-resume" | "local-replay" | "reconciliation_required";
    expectedSecondDispatches: 0;
  }>[];
  readonly concurrencyCases: readonly Readonly<{
    caseId: string;
    race: "same-key-start" | "different-fingerprint" | "cancel-vs-finish" |
      "connect-timeout-vs-open" | "idle-timeout-vs-frame" |
      "total-timeout-vs-terminal" | "model-mutation-vs-fence" |
      "resource-purge-vs-fence" | "tool-delete-vs-fence" |
      "journal-append-vs-cancel";
    winner: "left" | "right";
    expectedTerminalWrites: 0 | 1;
    expectedDispatchCalls: 0 | 1;
  }>[];
}
```

fixture 恰好 6 positive、18 negative、8 recovery、20 concurrency（十类 race 各两个 winner）；caseId 全局唯一。每行写死 call counts 与 terminal，expected digest 由独立 Node `crypto` 离线计算，不调用 production helper。

### 7.2 FX-ITEM-03-016 target schema

```ts
interface ModelCallOptionsFixtureV1 {
  readonly schemaVersion: 1;
  readonly positiveCases: readonly Readonly<{
    caseId: string;
    feature: "empty" | "temperature-min" | "temperature-max" | "top-p" |
      "stop" | "seed" | "tool-auto-default" | "tool-none-default" |
      "exact-tool" | "parallel" | "reasoning" | "budget-boundary";
    expectedRequestedDigest: `sha256:${string}`;
    expectedEffectiveDigest: `sha256:${string}`;
  }>[];
  readonly negativeCases: readonly Readonly<{
    caseId: string;
    trigger: "shape" | "extra" | "undefined" | "nonfinite" | "negative-zero" |
      "max-output-range" | "temperature-range" | "top-p-range" |
      "stop-count" | "stop-bytes" | "seed-range" | "adapter-unsupported" |
      "model-unsupported" | "required-max-absent" | "budget-exceeded" |
      "tool-count" | "tool-ref-duplicate" | "tool-name-duplicate" |
      "tool-name-invalid" | "tool-description-limit" | "schema-limit" |
      "schema-digest-drift" | "tool-guard-drift" | "exact-tool-absent" |
      "choice-with-empty" | "none-parallel" | "parallel-unsupported" |
      "reasoning-unsupported";
    expectedCode: "MODEL_INPUT_INVALID" | "MODEL_OPTION_UNSUPPORTED" |
      "MODEL_TOOL_DEFINITION_STALE" | "MODEL_TOOL_CHOICE_UNAVAILABLE";
    expectedFenceCalls: 0;
    expectedDispatchCalls: 0;
  }>[];
  readonly recoveryCases: readonly Readonly<{
    caseId: string;
    point: "preflight-response-loss" | "restart-same-source" |
      "restart-source-drift" | "receipt-tamper";
    expectedResult: "same-digest" | "stale" | "reconciliation_required";
  }>[];
  readonly concurrencyCases: readonly Readonly<{
    caseId: string;
    race: "caller-mutation" | "tool-update" | "capability-update";
    winner: "copy-or-freeze" | "mutation";
    expectedDispatchCalls: 0 | 1;
  }>[];
}
```

fixture 恰好 12 positive、28 negative、4 recovery、6 concurrency（三类 race 各两个 winner）；caseId 全局唯一。fixture 不得含真实 prompt/response、secret/token/header/endpoint/path、raw owner 或 Provider body。

### 7.3 focused matrix

| Case | 必须证明 |
|---|---|
| `CASE-01` | new/join/replay 三分支 call count exact；replay 不触发任何下游 |
| `CASE-02` | same key 异 fingerprint conflict；same fingerprint 并发只有一个 fence/dispatch |
| `CASE-03` | resolution/resource/Tool guards 逐个 mutation，fence loser dispatch=0 |
| `CASE-04` | 每个 option min/max/absent/explicit false/unsupported/required 缺失语义 |
| `CASE-05` | Tool unique ref/name/schema/choice/parallel/default 与 preimage exact |
| `CASE-06` | adapter.prepare 只在全部 pure preflight 后调用一次且 body mutation 在 Host 前被捕获 |
| `CASE-07` | dispatch prepare 零 Provider effect；execute 只在 `markDispatched(applied)` 后一次 |
| `CASE-08` | known-not-dispatched/dispatched/unknown 三 outcome 及矛盾 shape fail closed |
| `CASE-09` | started/content/usage/terminal 顺序；正文不进入 safe journal |
| `CASE-10` | cancel/connect/idle/total/Provider terminal 两两 race 只有一个 terminal winner |
| `CASE-11` | journal/resource/output validation failure 保留真实 Provider side-effect truth |
| `CASE-12` | 八个 crash/response-loss 窗口 restart 动作与 second dispatch=0 |
| `CASE-13` | late frames/timers/cancel callbacks 写入 0，不污染下一 Operation |
| `CASE-14` | Runtime/scripted 同 reducer/preimage/error/call counts；scripted 无 Host 安全声明 |
| `CASE-15` | mutation kill 删除任一 guard/fence/body digest/terminal CAS/late-drop 时 suite 失败 |
| `CASE-16` | source scan 无 Map/mutex/Date.now/fetch/network/repository/raw log/automatic retry/`beginAttempt`/`recordGuardDigest` |

### 7.4 exact 文件边界与 direct commands

#### 产品实现 allowlist（`04/05/07` 关闭且本页 `ready` 后才生效）

- `packages/sdk/src/model/application/call-model.ts` (`create_or_modify`)
- `packages/sdk/src/model/domain/model-call.ts` (`create_or_modify`)
- `packages/sdk/test/fixtures/item-03/model-call-races-v1.json` (`create_or_modify`)
- `packages/sdk/test/fixtures/item-03/model-call-options-v1.json` (`create_or_modify`)
- `packages/sdk/test/item-03/model-call.test.ts` (`create_or_modify`)
- `packages/sdk/test/item-03/model-call-options.test.ts` (`create_or_modify`)

永久 deny：所有 predecessor source/tests；ITEM-02/04/06/12/14/24/27/30；Rust/Tauri/ACL/Host；public/testing exports、API Report、examples、migration/consumer、其他 fixture；adapter/provider parser；Operation/Event/Resource/Tool repository；第二 ref/SHA/error/registry/ledger/journal/terminal latch；fetch/undici/http/net/DNS/environment secret/path/Date/random/automatic retry。缺 seam 即 contract review，不扩大 allowlist。

全部命令 `cwd=/Users/yijunwang/code/prologue`、environment exact `CI=1`、`NO_COLOR=1`、expected exit0。Plan 已分配 `VAL-ITEM-03-041～045`。

FX-006 Node closed-fixture gate，timeout 60s；`VAL-ITEM-03-041`：

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const p='packages/sdk/test/fixtures/item-03/model-call-races-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));const g=[['positiveCases',6],['negativeCases',18],['recoveryCases',8],['concurrencyCases',20]];if(x.schemaVersion!==1||Object.keys(x).sort().join(',')!=='concurrencyCases,negativeCases,positiveCases,recoveryCases,schemaVersion')process.exit(1);const r=g.flatMap(([k,n])=>{if(!Array.isArray(x[k])||x[k].length!==n)process.exit(1);return x[k]});const ids=r.map(v=>v.caseId);if(new Set(ids).size!==ids.length||/authorization|bearer|secret|tokenValue|prompt|responseBody|rawOwner|endpoint|\\/Users\\//i.test(JSON.stringify(x)))process.exit(1);"]
```

FX-016 Node closed-fixture gate，timeout 60s；`VAL-ITEM-03-042`：

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const p='packages/sdk/test/fixtures/item-03/model-call-options-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));const g=[['positiveCases',12],['negativeCases',28],['recoveryCases',4],['concurrencyCases',6]];if(x.schemaVersion!==1||Object.keys(x).sort().join(',')!=='concurrencyCases,negativeCases,positiveCases,recoveryCases,schemaVersion')process.exit(1);const r=g.flatMap(([k,n])=>{if(!Array.isArray(x[k])||x[k].length!==n)process.exit(1);return x[k]});const ids=r.map(v=>v.caseId);if(new Set(ids).size!==ids.length||/authorization|bearer|secret|tokenValue|prompt|responseBody|rawOwner|endpoint|\\/Users\\//i.test(JSON.stringify(x)))process.exit(1);"]
```

Vitest focused gate，timeout 180s；`VAL-ITEM-03-043`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-03/model-call.test.ts","packages/sdk/test/item-03/model-call-options.test.ts"]
```

ES2024 / NodeNext strict TypeScript gate，timeout 180s；`VAL-ITEM-03-044`：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/model/domain/model-call.ts","packages/sdk/src/model/application/call-model.ts","packages/sdk/test/item-03/model-call.test.ts","packages/sdk/test/item-03/model-call-options.test.ts"]
```

allowlist whitespace gate，timeout 60s；`VAL-ITEM-03-045`：

```json
["git","diff","--check","--","packages/sdk/src/model/application/call-model.ts","packages/sdk/src/model/domain/model-call.ts","packages/sdk/test/fixtures/item-03/model-call-races-v1.json","packages/sdk/test/fixtures/item-03/model-call-options-v1.json","packages/sdk/test/item-03/model-call.test.ts","packages/sdk/test/item-03/model-call-options.test.ts"]
```

aggregate `VAL-ITEM-03-003` 不能代替上述五门。

## 8. 失败与恢复

### 8.1 Definition of Done 与交接

只有同时满足以下条件才可关闭：

1. 第 0.2 节剩余两项 blocker（`05` / `07`）全部由唯一 owner 关闭；Item Contract/Behavior/Plan/README、本页和 accepted source 无签名、owner、preimage、error、state 或 argv 漂移。
2. 六个 allowlist 文件是全部产品 diff；denylist 零修改，未新增 dependency/export/Host command/registry/repository。
3. 第 7.3 节全部自动化通过；`VAL-ITEM-03-041～045` exit0；fixture counts、independent digests 与 mutation kills 全部命中。
4. same-key new/join/replay/conflict 逐分支 call count exact；每个 guard 与 `markDispatched` 的 winner/loser 都可重现。
5. dispatch 三 outcome、四 timeout/cancel race、八个 crash/response-loss 窗口全部证明至多一次 Provider execute 与 single terminal。
6. Provider 正文/raw frame 不进入 journal/error/log；ResultResource 与 terminal 窗口由 ITEM-04 唯一 truth 恢复。
7. Runtime/scripted parity 覆盖 state/preimage/error/call count；scripted 测试不声称真实 Credential、Policy、network 或 durability。
8. public typed result 只有 ACT-011 exact validator 路径可产生；none 路径 closed result 不能被 phantom generic 伪装。
9. source 无 `beginAttempt`、`prepareOrReplay`、`recordGuardDigest`。

若实现需要改变 public/port Contract、owner、option default/bounds、preimage、error precedence、fence/terminal/stream/recovery 状态机或 allowlist，立即停止；报告 exact symbol、失败 case、唯一 owner 与最小修订，不在本 WO 修改相邻 Item 继续。

交接只包含 scoped Git diff、五个命令结果和未决问题列表；不生成额外目录或旁路状态文件。

## 9. 开工顺序

1. `04` 已关。ITEM-14/06 关闭 `05`；ACT-012 + ITEM-12/02 关闭 `07`。本轮不冻新 010 字母，不拆 008 航海词孪生，不建 Host-private 表，不占用 `010-H` / `012-G` / `004-AO`。
2. `05` / `07` 两项 remaining blocker accepted 后，维护者复核第 3～8 节与 accepted source byte-equivalent，再把设计状态改为 `ready`。不得把 010 / 012 / 008 整页提前标 ready。
3. 等所有 direct producer 实现 accepted 后，执行状态才改为 `ready`。
4. 执行者只改六个 allowlist 文件并运行 `VAL-ITEM-03-041～045`；任何漂移按第 8 节停止。
