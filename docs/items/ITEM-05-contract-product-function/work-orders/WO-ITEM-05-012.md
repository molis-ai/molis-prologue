# WO-ITEM-05-012 技术任务书

> 这是本 Work Order leftover remaining unique 的唯一技术需求书。实现者只需读本 leftover 与第 2.2 节列出的 accepted source。禁止 `007-PUBLIC`。不得 wrapping leftover-pin。

## leftover（012 剩余 unique：type-only ProductFunctionP0PartialV1）

**2026-08-23 leftover 核对（05-008 leftover Host execute 已 done；ITEM-01 `/model` type source-binding 已 done；冻 prepare+run P0 types）：** wrapping PIPE / leftover-pin finalize / Host execute 当 command 或 `@prologue/sdk/function` **过薄**。envelope-only unknown action/version deny **微 WO**。typed `T` / `requiredCapabilities` / replay/retry **诚实 out of scope**。**剩余 unique 现可独立观察：** 已验收 `ProductFunctionPreparePort.prepare(unknown)` 与 `ProductFunctionRunPort.run(unknown)`；public type 缺。本 leftover 领取闭集 type-only `ProductFunctionP0PartialV1`。禁止 `007-PUBLIC`。不得 command。不得 factory。不得改 package.json / API Report / Runtime。

```text
packages/sdk/src/function/public/product-function-p0-partial.ts
→ type exports exact: ProductFunctionP0PartialV1, ProductFunctionPrepareP0ApiV1, ProductFunctionRunP0ApiV1
→ value=[]
→ keys exact: prepare, run
→ ProductFunctionPreparePort assignable → ProductFunctionPrepareP0ApiV1
→ ProductFunctionRunPort assignable → ProductFunctionRunP0ApiV1
→ replay / retry / commands / create / attachPromptBuilder / ProductFunctionResult / OperationHandle / generic T exact-absent
```

- prepare 输入 type-import 自 accepted `ProductFunctionPreparePort`（`Parameters<Service>`）。run 闭集 `unknown`，与 accepted `ProductFunctionRunPort.run` 同形；public 不得 import ports。不 re-export Port / PIPE handle / Host execute factory。
- leftover exact-absent：`requiredCapabilities`、`modelOverride`、`runtime.functions`、`createProductFunctionRun`、`project`。
- 不得 value factory、WeakMap、command router、`export *` / default / namespace。
- 不得改 007 leftover 产品、008 leftover Host execute 产品、Host crate、package、API Report、Runtime。

**CTR-ITEM-05-172。** fixture `FX-ITEM-05-172`。不得占用 `FX-ITEM-05-015` / `009` / `171`。

允许修改：

```text
packages/sdk/src/function/public/product-function-p0-partial.ts
packages/sdk/test/item-05/product-function-p0-partial.test.ts
packages/sdk/test/fixtures/item-05/product-function-p0-partial-v1.json
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-012.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
```

禁止改 Host / Runtime / package.json / API Report / 007 leftover 产品 / 008 leftover Host execute 产品。不得新建 `007-PUBLIC`。数字字面不得下划线。整页 012 仍 `incomplete/blocked`。

### leftover 验收

`product-function-p0-partial-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-172",contractVersion:1,cases:[...]}`。至少：

1. type exports exact 三名；value=[]
2. keys exact prepare / run
3. 两 producer assignable → 本表面
4. extra replay/retry/commands/typed T exact-absent

VAL：focused `product-function-p0-partial.test.ts`；isolated tsc 本 allowlist；`ARCHITECTURE_VALID`。

---

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-012` leftover type-only `ProductFunctionP0PartialV1` |
| 设计修订 | leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover type-only ProductFunctionP0PartialV1：三 type export、value=[]、keys prepare/run、两 Port assignable；focused 6/6；ARCHITECTURE_VALID；无 `007-PUBLIC`；未占用 `FX-ITEM-05-015` |
| 优先级 / Milestone | `P0` / `M2` + Function P0 type surface |
| 迁移分类 | `全新实现`；不复制 Adeptify 源码；vendor copy=`0` |

---

> 本页是 ACT-ITEM-05-012 **父页**剩余 typed command leftover remaining unique 的唯一设计入口。**不得**新建航海词 / `007-PUBLIC`。字母页不存在。05-008 leftover Host execute 已 `ready/done`；`copyOpen` leftover-pin 忽略 extra `frames`。command / public barrel / typed `T` leftover **KEEP_BLOCKED**。不得把 007 / 008 / 009 / 010 / 013 / 04-011 / 03-010 / 03-012 / 12-005 整页标 ready。不得占用 `FX-ITEM-05-015`。不得改 package.json / API Report / Runtime。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-012` leftover typed command |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | `CTR-ITEM-05-008` / `BEH-ITEM-05-012`（整页仍未冻 leftover unique） |
| 直接前置 | WO-ITEM-05-007、WO-ITEM-05-008、WO-ITEM-05-010；007/009/010 整页仍 `incomplete/blocked` |

## 当前结论

**KEEP_BLOCKED。不可开始开发。** 本 leftover 不解任何 blocker，不把页首改为 ready。不得新建 `007-PUBLIC` 或航海词。不得占用 `FX-ITEM-05-015`。不得冻新 CTR/FX。本 leftover 不改 Plan / CTR / BEH。

对照 `03-012-S`：只有「独立可观察半边 + 外国 blocker 可诚实标 out of scope」才能冻。本 leftover 不是那种半边。wrapping 已交付 PIPE / leftover-pin finalize / Host execute **过薄**。envelope-only unknown action/version deny **微 WO**。public barrel / typed `T` / `requiredCapabilities` **不能诚实标 out of scope 还声称 CTR-008 unique**。

## 0. leftover remaining unique（本轮；不冻）

05-007 public prepare 仍 blocked：`requiredCapabilities` / BEH-002 / CTR-005 public 类型。05-008 leftover Host execute 已 `ready/done`；factory 仍 `{operation, modelNetwork}`。typed `T` / 05-009 仍 blocked。ITEM-02 leftover `projectModule` 已 `ready/done`；仍无 `runtime.functions` 属性。`@prologue/sdk/function` 是 ITEM-01 unavailable。`packages/sdk/src/function/public/` 已有 `compiled-schema-validation.ts` 与 `contract.ts`（`compileJsonSchemaV1` / `JsonSchema`）。

### 0.1 候选半边

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| wrapping PIPE 当 `action:"prepare"` command | **过薄，不冻** | `007-PIPE` 已从 Operation ref 投影 `PreparedProductFunctionRunV1`。再包一层 command 无新可观察行为。四键 public prepare 仍缺 `requiredCapabilities` 抽取、BEH-002、CTR-005 `modelOverride` / 瘦 `PreparedProductFunctionRun`。true owner 是 007 leftover，已 KEEP_BLOCKED |
| wrapping Host execute 当 `action:"run"` command | **过薄，不冻** | 05-008 leftover `createProductFunctionRun` 已关 READ → 十九键 execute → 三态 `open`。command 原样转发 `run.run` 是 wrapping Host execute。wrapping leftover-pin 当 public **过薄** |
| wrapping leftover-pin finalize 当 Function command | **过薄，不冻** | wrapping 03-010 leftover unique。今天 Function factory 无 `resources` / `structuredOutput`。05-009 OutputContractValidationPort / typed `T` 仍开 |
| wrapping `copyOpen` leftover-pin extra `frames` 当 iterate | **过薄，不冻** | 05-008 `copyOpen` 已忽略 extra `frames`。03-010 leftover consume 已关 frames |
| wrapping leftover-pin `open` 当 `markDispatched` / durable `run.open` | **过薄，不冻** | wrapping leftover-pin 当 command。Host-execute 主链 leftover remaining unique 归 [`WO-ITEM-05-008.md`](./WO-ITEM-05-008.md)。仓库无 `record-product-function-execute-open`。禁止 `04-011-A` |
| envelope-only unknown action/version pre-dispatch deny | **微 WO，不冻** | AGENTS.md：leftover remaining unique 必须独立可观察；不得再拆单函数微 WO。CTR-008 unique 含「delegates the same ProductFunction application service」。无成功 dispatch 的 decoder 是 007-A / 007-M 分类器 |
| duck-type 注入 `prepare`/`run` Port 当 command router | **过薄，不冻** | 成功路径仍 wrapping 已交付 PIPE / Host execute。BEH-012 command/direct parity 没有第三套 writer，只是信封。信封本身不够独立观察 unique |
| public barrel `@prologue/sdk/function` | **不能冻** | ITEM-01 unavailable。不得改 package.json / API Report。ITEM-02 leftover `projectModule` 在飞；无 `runtime.functions`。不得改 Runtime。`function/public/` 已 re-export compile/validate，再包一层过薄 |
| typed `T` / `ProductFunctionResult<T>` | **不能冻** | `WO-ITEM-05-009` / OutputContractValidationPort 仍开。不得把 `unknown` cast 成 `TOutput` |
| `requiredCapabilities` / 四键 public prepare | **不能冻** | true owner 是 007 leftover。Function 只有 `modelSelection`；purpose 只有 opaque `requirementsFingerprint`。不得在 012 领取 |
| `replay` / `retry` command | **不能冻** | `WO-ITEM-05-010` 仍 incomplete/blocked。无 durable completed Product Function result projection |
| `FX-ITEM-05-009` 整表 / `FX-ITEM-05-015` 44 cases | **不能冻整表** | 仍绑未验收外国 owner。本轮不得领取 |

### 0.2 外国事实仍缺（关不了本 leftover）

| 缺口 | 唯一 owner | 当前事实 |
|---|---|---|
| `requiredCapabilities` 抽取 | ITEM-05 WO-006 leftover + ITEM-03 ACT-008 | Function 无 accepted capability compiler。`007-N` 把 compiler 标 out of scope |
| BEH-002 builder/validator missing = prepare deny | ITEM-05 Behavior + WO-003/005/008 | `BLOCK-05-007-08` 要求改成 pre-dispatch run deny；未改 |
| CTR-005 public 类型 / command payload | CTR-005 + 本页 | `PrepareProductFunctionInput` 仍有 `modelOverride`；`PreparedProductFunctionRun` 仍是瘦类型。007 §1.3 禁止新增 facade/command |
| `@prologue/sdk/function` implemented cut | ITEM-01 source-binding | 当前 unavailable。不得改 package.json / API Report |
| Runtime Function module acquisition | ITEM-02 leftover `projectModule` | 无 `runtime.functions`。不得改 Runtime |
| typed `T` / output finalizer | WO-ITEM-05-009 | `BLOCK-05-009-01～12` 仍开 |
| terminal replay / linked retry | WO-ITEM-05-010 | 无 completed Function result projection |
| public facade / TestKit | WO-ITEM-05-013 | 仍占位。P0 facade 不是本 leftover |

与 `03-012-S` 的差别：`012-S` 能领已登记 JS command 接到已验收 P/Q 表，并把 HTTP/ledger/三态标 out of scope。Function typed command 不能把 public barrel / typed `T` / `requiredCapabilities` 诚实标 out of scope，还声称 CTR-008 交出 prepare/run/replay/retry 同一 service。wrapping 已交付 PIPE / Host execute 当 command **过薄**。envelope-only **微 WO**。

**KEEP_BLOCKED。** 禁止 `007-PUBLIC` / 航海词。不得占用 `FX-ITEM-05-015`。不解 blocker。页首保持 `incomplete/blocked`。不得把 `007` / `008` / `009` / `010` / `012` / `013` / `04-011` / `03-010` / `03-012` / `12-005` 整页标 ready。

### leftover remaining unique（2026-08-24；Host-execute 主链再核；不冻）

05-008 leftover Host execute 已 `ready/done`：READ → 十九键 execute → 三态 `open`。`copyOpen` leftover-pin 忽略 extra `frames`。factory 仍 `{operation, modelNetwork}`。本 leftover type-only `ProductFunctionP0PartialV1` 已 `ready/done`。本轮再核 Host-execute 主链剩余 unique：**无独立可观察半边**。wrapping leftover-pin `open` 当 `markDispatched` / durable `run.open` / iterate / finalize / typed `T` / public barrel / factory / `runtime.functions` **过薄或不能冻**。wrapping leftover-pin 当 command 仍 KEEP_BLOCKED。详细候选表见 [`WO-ITEM-05-008.md`](./WO-ITEM-05-008.md) leftover remaining unique。禁止 `007-PUBLIC` / `002-B` / `019-A` / `04-011-A` / `014-C`。不得占用 `FX-ITEM-05-015` / `171` / `172`。不解 blocker。页首保持 `incomplete/blocked`。不得把 `007` / `008` / `009` / `012` / `013` / `03-019` / `04-011` 整页标 ready。

### leftover remaining unique（2026-08-24；type-only P0Partial 已 `ready/done`；KEEP_BLOCKED typed command）

type-only `ProductFunctionP0PartialV1` leftover remaining unique 已关（`CTR-ITEM-05-172` / `FX-ITEM-05-172`）。本 leftover remaining unique **不是**再冻同一 type surface。CTR-008 typed command 仍 KEEP_BLOCKED。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| wrapping PIPE / Host execute / leftover-pin finalize 当 `action:"prepare"|"run"` command | **过薄，不冻** | 成功路径无新可观察行为。四键 public prepare 仍归 007 leftover |
| envelope-only unknown action/version deny | **微 WO，不冻** | 无成功 dispatch 的 decoder 不够独立观察 unique |
| public barrel `@prologue/sdk/function` | **不能冻** | ITEM-01 unavailable。不得改 package.json / API Report |
| typed `T` / `replay` / `retry` | **不能冻** | 05-009 / 05-010 仍 incomplete/blocked |
| 再冻一遍 type-only Partial | **过薄，不冻** | 本页 leftover type-only 已 `ready/done` |

**leftover remaining unique exact：** CTR-008 closed `prepare/run/replay/retry` envelope 委托同一 application service；ITEM-01 `@prologue/sdk/function` implemented cut；Runtime `runtime.functions`；typed `T`；007 leftover `requiredCapabilities`。这些不能诚实标 out of scope 还声称 CTR-008 unique。

**KEEP_BLOCKED。** 禁止 `007-PUBLIC` / 航海词。不得占用 `FX-ITEM-05-015` / `171` / `172`。页首保持 `incomplete/blocked`。迁移分类=type-only leftover 已 `全新实现`；本 remaining unique 不冻。

## 1. 功能与目标

候选（非整页授权）：closed typed command union + direct service ports；unknown action/version pre-dispatch deny；不复制 Agent TaskCommand/Nexus DTO；不建第二 writer。

本 leftover **不领取**该候选。用户结果、四键 prepare handle、Host execute、typed result、public barrel 均不由本页交付。

明确非目标：不实现 prepare/run/replay/retry 产品；不 wrapping PIPE / Host execute / leftover-pin finalize；不 export `@prologue/sdk/function`；不发明 typed `T`；不抽取 `requiredCapabilities`；不改 Runtime / package.json / API Report / Host crate。

## 2. 必要背景与系统边界

Architecture 固定 `App adapter → future facade → application → Port`。CTR-008 要 closed `prepare/run/replay/retry` envelope 委托同一 application service。BEH-012 要 command/direct fingerprint、receipt、state/error 相同，unknown action/version 零副作用。

当前可消费事实：007-PIPE handle 投影已关；008 leftover Host execute 已关；`function/public/` 只 re-export compile/validate。Command application `product-function-commands.ts` **不存在**。本 leftover 不能用信封分类器或再包一层 shipped factory 补 CTR-008。

真实消费者：未来 native shell / ITEM-30 / WO-013 facade。本 leftover 不是那些消费者的开工入口。

## 3. 架构位置与调用链

候选链：

```text
App adapter
→ future @prologue/sdk/function facade（WO-013 / ITEM-01）
→ ACT-012 command port
→ 同一 007 prepare / 008 run / 010 replay-retry application
→ ITEM-03/04/06 Ports
```

本 leftover **不接线**。不得让 command 成为第二 writer。不得 deep-import Host / `fetch` / `origin` / `path`。

## 4. 技术逻辑

N/A。本 leftover 不冻算法、状态机、幂等键或 commandId 预像。unknown action/version deny 不是可单独领取的 unique。成功 dispatch 会 wrapping 已交付 PIPE / Host execute，或撞上 009/010 外国 blocker。

禁止的替代实现：字母页、`007-PUBLIC`、public re-export shipped factory、`unknown as T`、envelope-only Domain classifier、改 Runtime / package exports。

## 5. Contract

本 leftover **不冻**新 CTR/FX。CTR-ITEM-05-008 整页仍是 Item 级候选，不是本 leftover 授权。不得占用 `FX-ITEM-05-015` / `FX-ITEM-05-009`。`FUNCTION_COMMAND_INVALID` / `FUNCTION_COMMAND_UNSUPPORTED_VERSION` 字面已在 Item contract 出现，本 leftover 不实现、不改表。

## 6. 行为与边界

N/A：secret、Host、crash recovery、并发 writer。本 leftover 零产品写入。允许修改的文件：无产品 allowlist。本页只记录 KEEP_BLOCKED。禁止改 Host crate、Runtime、package.json、API Report、007/008 已验收 source。

## 7. 验收

本 leftover **无验收命令、无 fixture、无 Definition of Done**。不得跑产品写入。页首保持 `incomplete/blocked` 即本轮结论。

## 8. 失败与恢复

- 当前状态下任何产品写入都属于越界。
- wrapping PIPE / Host execute / leftover-pin finalize 当 command 或 public 属于越界。
- envelope-only 微 WO 属于越界。
- 不得借本页把 007 / 008 / 009 / 010 / 013 标 ready。
- 本 WO 不改 roadmap，不 push origin。

## 9. 开工顺序

1. 本 leftover **停止**。KEEP_BLOCKED。
2. 007 leftover 仍拥有 public prepare；009 仍拥有 typed `T`；010 仍拥有 replay/retry；013 / ITEM-01 仍拥有 public barrel。
3. 只有独立可观察 unique 且外国 blocker 可诚实标 out of scope 时，才允许把本页 leftover 改 `ready/ready`。今天不是。
