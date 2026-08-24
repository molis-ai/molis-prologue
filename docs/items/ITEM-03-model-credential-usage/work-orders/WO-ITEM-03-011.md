# WO-ITEM-03-011 技术任务书

> 本页是 ACT-ITEM-03-011 **父页**剩余 **duck-type `resources.readBounded` before `contracts.validate`** 的唯一开工入口。**不得**新建 `011-A`。实现者只读本页 leftover remaining unique、CTR-ITEM-03-071、已验收 leftover `contracts.validate`、04-007 `ResultResourceApi.read`。不得 import `session/application/resource-service` / `function/domain`。不得 iterate Resource 正文。不得占用 `FX-ITEM-03-007` / `FX-ITEM-03-022`。不得把 05-009 / 03-019 / 04-011 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-011` leftover resources.readBounded |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover resources.readBounded：readBounded=1 再 validate=1；缺 resources MODEL_INPUT_INVALID；read throw validate=0；focused 11/11；dispatch 38/38；isolated tsc 0；ARCHITECTURE_VALID；无 `011-A`；未占用 `FX-ITEM-03-007` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-03 Contract `1.0.0-rc.10` / ITEM-05 Contract `1.0.0-rc.1` / structured-output target schema `1` |

## 0. 当前裁决与精确 blockers

**不可开始开发。** ACT-011只能拥有ModelCall到统一Contract validation能力的窄适配；不能在ITEM-03创建第二Schema dialect、Contract lookup、validator attachment registry、ResultResource reader或terminal owner。

### 2026-08-23 leftover 核对（03-010 leftover dispatch 之后；不冻）

03-010 leftover `createModelCallV1` dispatch 已 `ready/done`。本 leftover 领取 sink/settle 仍归 010 父页。本轮再核：

- **不能冻本页 ready。** wrapping `ResultResourceApi.create` 作 typed `T` 过薄。ITEM-05 schema/semantic validator 仍开。`BLOCK-03-011-01` 等 010 sink leftover 关后才是本页 output-mode seam，不是本页现在的 unique。
- **不得新建字母页。** 不得占用 `FX-ITEM-03-007`。不得把 03-010 / 05-001 / 04-011 整页标 ready。

### 2026-08-23 leftover 核对（03-010 leftover settle 之后；不冻）

03-010 leftover settle 已关：dispatched 一次 `resources.create` + `settleAttempt`。本轮再核：

- **当时不能冻本页 ready。** 010 sink leftover 关闭不等于 ACT-011 output-mode seam。wrapping settle 当 typed `T` 过薄。
- **不得新建字母页。** 不得占用 `FX-ITEM-03-007`。不得把 03-010 / 05-001 / 04-011 整页标 ready。

### 2026-08-23 leftover 核对（03-010 leftover digest pairing / 05-001～004 之后；冻 contracts.validate）

03-010 leftover sink / finalize / usage pairing 已关。`WO-ITEM-05-001` / `002` / `003` / `004` 已 `ready / done`。`BLOCK-03-011-01` / `02` 把它们写成 incomplete **过期**。本轮 **Contract/owner 纠偏**：wrapping `parseAndValidateJsonValueV1` 当 leftover **过薄**。剩余 03-011-owned unique 是 **duck-type `contracts.validate` 恰好一次**，消费已验收 03-010 `resultRef`。OutputContractValidationPort 整表 / Resource 正文 read / semantic invoke / public typed `T` **诚实 out of scope**。禁止 `011-A`。不得占用 `FX-ITEM-03-007` / `FX-ITEM-03-022`。

- wrapping 05-002 Domain validator 再当产品 **过薄**。今天 `createStructuredOutputServiceV1` 不存在，validate=0。
- wrapping 03-010 `resultRef` 当 typed `T` **过薄**。03-010 leftover 不调 validate。
- wrapping public barrel **过薄**。03-019 仍开。
- **剩余 unique 现可独立观察：** factory duck-type `contracts.validate`；finalize leftover-pin `{schemaVersion, resultRef}` 后 validate=1；缺 contracts → `MODEL_INPUT_INVALID`。

## leftover（011 剩余 unique：contracts.validate）

**本轮领取：**

```text
createStructuredOutputServiceV1({ contracts })
finalize({ schemaVersion:1, resultRef })
→ contracts.validate leftover-pin 恰好一次
  { schemaVersion:1, kind:"output-contract", resultRef }
→ leftover-pin { schemaVersion:1, status:"valid" }
```

- factory 闭集 `{ contracts }`。`contracts.validate` 必须是 function。缺 → `MODEL_INPUT_INVALID`。
- finalize 闭集 `{ schemaVersion, resultRef }`。`resultRef` leftover-pin ExactRef `"result-resource"`。extra `origin` / `path` / `fetch` / `value` / `T` 非法。
- validate throw → `MODEL_INPUT_INVALID`。
- leftover-pin 不读 Resource 正文。production 不得 import `schema-validation` / `compiled-schema-validation` / `function/domain` / `session/application`。
- 禁止 `Date`。禁止 `011-A`。不占用 `FX-ITEM-03-007`。
- 不接线 OutputContractValidationPort 整表。不消费 typed `T`。不 public。

**CTR-ITEM-03-070。** fixture `FX-ITEM-03-062`。不得占用 `FX-ITEM-03-007` / `FX-ITEM-03-022`。

允许修改：

```text
packages/sdk/src/model/application/structured-output-service.ts
packages/sdk/test/fixtures/item-03/structured-output-validate.v1.json
packages/sdk/test/item-03/structured-output.test.ts
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-011.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
```

禁止改 03-010 产品、05-002 产品、04-007 产品、Host crate、public facade。不得新建 `011-A`。数字字面不得下划线。

### leftover 验收

`structured-output-validate.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-062",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `validate-once` | finalize；validateCount=1；`status:"valid"` |
| `factory-missing-contracts` | `MODEL_INPUT_INVALID`；validate=0 |
| `extra-value` | finalize extra `value` → `MODEL_INPUT_INVALID`；validate=0 |
| `validate-throw` | validate throw → `MODEL_INPUT_INVALID`；validateCount=1 |

另证：SOURCE 含 `validate`；不含 `schema-validation` / `compiled-schema-validation` / `function/domain` / `session/application` / `Date.now` / `011-A` / `FX-ITEM-03-007`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/structured-output.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-call-dispatch.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/model/application/structured-output-service.ts packages/sdk/test/item-03/structured-output.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：validate=1 且不读正文；无 `011-A`；无 `FX-ITEM-03-007`；05-009 / 03-019 / 04-011 页首未改成整页 ready。越界则 `contract_review`。本 WO 不改 roadmap、不 push origin。整页仍不得标为完整 typed `T`。

### 2026-08-23 leftover 核对（contracts.validate 产品之后；不冻）

leftover `contracts.validate` 已交付。本轮再核 Resource read / semantic / public / typed `T`：

- wrapping validate 当 OutputContractValidationPort 整表 **过薄**。`WO-ITEM-05-009` 仍开。
- wrapping 04-007 `resource-service.read` 当 leftover **过薄**。
- wrapping validate 当 semantic `output_only_v1` invoke **过薄**。05-003 kind 已关；invoke 仍开。
- wrapping validate 当 public typed `T` **过薄**。`WO-ITEM-03-019` 仍开。
- **当时 KEEP_BLOCKED wrapping Resource 正文。** 禁止 `011-A`。不得占用 `FX-ITEM-03-007` / `FX-ITEM-03-022`。

### 2026-08-23 leftover 核对（file/command/loop/public 之后；冻 resources.readBounded）

file commit leftover / loop wait-input / public facade 仍 KEEP_BLOCKED。本轮 **Contract/owner 纠偏**：wrapping 04-007 `read` 当 leftover **过薄**。剩余 03-011-owned unique 是 **finalize 先 duck-type `resources.readBounded` 恰好一次，再 leftover `contracts.validate`**。今天 factory 无 `resources`，readBounded=0。iterate 正文 / 04-007 实现体 / semantic / public **诚实 out of scope**。禁止 `011-A`。不得占用 `FX-ITEM-03-007` / `FX-ITEM-03-022`。

- wrapping leftover `validate` 再当产品 **过薄**。今天 readBounded=0。
- wrapping `resource-service.read` 当 leftover **过薄**。04-007 已交付 `read`。
- wrapping public / file hunk / wait-input **过薄**。
- **剩余 unique 现可独立观察：** factory 闭集加 `resources.readBounded`；finalize leftover-pin `{schemaVersion, kind:"validation-read", resultRef}` 后 readBounded=1 且 validate=1。缺 resources → `MODEL_INPUT_INVALID` readBounded=0 validate=0。

## leftover（011 剩余 unique：resources.readBounded）

**已关闭：** leftover `contracts.validate`。

**本轮领取：**

```text
createStructuredOutputServiceV1({ contracts, resources })
finalize({ schemaVersion:1, resultRef })
→ resources.readBounded leftover-pin 恰好一次
  { schemaVersion:1, kind:"validation-read", resultRef }
→ leftover contracts.validate 顺序不变
→ leftover-pin { schemaVersion:1, status:"valid" }
```

- factory 闭集 `{ contracts, resources }`。`resources.readBounded` 必须是 function。缺 → `MODEL_INPUT_INVALID`。
- readBounded throw → `MODEL_INPUT_INVALID`；validate=0。
- leftover-pin 不 iterate 正文。production 不得 import `resource-service` / `session/application` / `schema-validation`。
- 禁止 `Date`。禁止 `011-A`。不占用 `FX-ITEM-03-007`。
- 不接线 OutputContractValidationPort 整表。不消费 typed `T`。不 public。

**CTR-ITEM-03-071。** fixture `FX-ITEM-03-063`。FX-062 必须仍绿（factory 补 leftover-pin `resources`）。不得占用 `FX-ITEM-03-007` / `FX-ITEM-03-022`。

允许修改：

```text
packages/sdk/src/model/application/structured-output-service.ts
packages/sdk/test/fixtures/item-03/structured-output-validate.v1.json
packages/sdk/test/fixtures/item-03/structured-output-read.v1.json
packages/sdk/test/item-03/structured-output.test.ts
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-011.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
```

禁止改 03-010 产品、04-007 产品、05-002 产品、Host crate、public facade。不得新建 `011-A`。数字字面不得下划线。

### leftover 验收

`structured-output-read.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-063",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `read-then-validate` | finalize；readBounded=1；validate=1；`status:"valid"` |
| `factory-missing-resources` | `MODEL_INPUT_INVALID`；readBounded=0 validate=0 |
| `read-throw` | readBounded throw → `MODEL_INPUT_INVALID`；readBounded=1 validate=0 |
| `extra-value` | extra `value` → `MODEL_INPUT_INVALID`；readBounded=0 validate=0 |

另证：SOURCE 含 `readBounded`；不含 `resource-service` / `session/application` / `schema-validation` / `Date.now` / `011-A` / `FX-ITEM-03-007`。FX-062 回归。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/structured-output.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-call-dispatch.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/model/application/structured-output-service.ts packages/sdk/test/item-03/structured-output.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：readBounded=1 且仍不 iterate 正文；无 `011-A`；无 `FX-ITEM-03-007`；05-009 / 03-019 / 04-011 页首未改成整页 ready。越界则 `contract_review`。本 WO 不改 roadmap、不 push origin。整页仍不得标为完整 typed `T`。

### 2026-08-23 leftover 核对（resources.readBounded 产品之后；不冻）

leftover `resources.readBounded` 已交付。本轮再核 iterate 正文 / semantic / public：

- wrapping leftover-pin readBounded 当 iterate 正文 **过薄**。04-007 `read` 实现体仍不由本页 import。
- wrapping readBounded 当 OutputContractValidationPort 整表 **过薄**。`WO-ITEM-05-009` 仍开。
- wrapping readBounded 当 semantic invoke **过薄**。
- wrapping readBounded 当 public typed `T` **过薄**。`WO-ITEM-03-019` 仍开。
- **KEEP_BLOCKED。** 禁止 `011-A`。不得占用 `FX-ITEM-03-007` / `FX-ITEM-03-022`。不得把 05-009 / 03-019 / 04-011 整页标 ready。

### 2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 之后；不冻）

03-010 leftover remaining unique 已关：`createModelCallV1` dispatched create 后 duck-type `structuredOutput.finalize` leftover-pin `{schemaVersion, resultRef}`。本页 leftover remaining unique `resources.readBounded` 仍 `ready/done`，仍不 iterate。本轮再核：

- wrapping leftover-pin finalize 当 typed `T` **过薄**。`WO-ITEM-05-009` / OutputContractValidationPort 整表仍开。
- wrapping leftover-pin finalize 当 iterate 正文 **过薄**。本页 leftover remaining unique 仍不 iterate。04-007 `read` 实现体仍不由本页 import。
- wrapping leftover-pin finalize 当 semantic invoke **过薄**。
- wrapping leftover-pin finalize 当 public typed `T` **过薄**。`WO-ITEM-03-019` 仍开。
- wrapping leftover-pin finalize 当 Clock / 008 pricing / Tokenizer **过薄**。
- **KEEP_BLOCKED。** 禁止 `011-A`。不得占用 `FX-ITEM-03-007` / `FX-ITEM-03-022`。不得把 03-010 / 03-011 / 03-019 / 05-009 / 04-011 整页标 ready。

### leftover remaining unique（2026-08-24；readBounded leftover 已 `ready/done`；KEEP_BLOCKED）

页首 leftover `resources.readBounded` 仍 `ready / done`。父页整页仍 `incomplete / blocked`。本 leftover remaining unique **不是**再冻 typed `T`。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| wrapping leftover-pin readBounded / finalize 当 iterate 正文 | **过薄** | 本页 leftover 仍不 iterate。04-007 `read` 实现体仍不由本页 import |
| wrapping leftover-pin 当 OutputContractValidationPort 整表 | **过薄** | `WO-ITEM-05-009` `BLOCK-05-009-01～12` 仍开 |
| wrapping leftover-pin 当 semantic `output_only_v1` invoke | **过薄** | 05-003 kind 已关；at-most-once invoke / fence 仍开 |
| wrapping leftover-pin 当 public typed `T` | **过薄** | `WO-ITEM-03-019` leftover 仍 KEEP_BLOCKED `@prologue/sdk/model` |

**leftover remaining unique exact：** OutputContractValidationPort invoke；ITEM-04 validation-read 迭代正文；semantic at-most-once fence；public typed `T`。这些外国事实关不了本 leftover。禁止 `011-A`。

**KEEP_BLOCKED。** 不得占用 `FX-ITEM-03-007` / `FX-ITEM-03-022`。不得把 05-009 / 03-019 / 04-011 整页标 ready。整页仍不得标为完整 typed `T`。本 leftover 没有新产品 allowlist、没有新 CTR/FX。迁移分类=`全新实现`（本 leftover 不冻；不得在 ITEM-03 建第二 schema engine）。

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-03-011-01` | direct predecessor `WO-ITEM-03-010`仍为`incomplete / blocked`；其`ModelCallOutputModePort`、safe output sink、typed result与terminal/recovery seam只是candidate | ITEM-03 ACT-010 + ITEM-04 source owners | 关闭WO-010全部blocker并把第4.6节output-mode consumer seam上收；ACT-011签名必须与accepted seam byte-equivalent |
| `BLOCK-03-011-02` | ITEM-05已声明为Contract schema/semantic validator唯一owner，但ACT-011 Plan未列任何ITEM-05依赖；`WO-ITEM-05-001/002/003/004`全为`incomplete / blocked` | ITEM-05 Contract/schema/attachment；ITEM-03 Plan只修依赖 | ITEM-05四个producer先达到design `ready`并冻结第4.2节窄consumer Port或等价source；ACT-011不得复制schema engine/registry |
| `BLOCK-03-011-03` | 当前ITEM-05 `SemanticValidator`硬编码ProductFunction `functionRef + original input` context；direct ModelCall没有functionRef/input。descriptor也未声明validator是output-only还是function-context | ITEM-05 CTR-ITEM-05-002 | 冻结consumer-neutral output validation invocation或显式`output_only_v1` attachment kind；ModelCall只消费output-only，ProductFunction专用callback不伪造functionRef或空input |
| `BLOCK-03-011-04` | `JsonSchema`在ITEM-03/14/20/21/27被引用但无唯一声明/import；ITEM-05另用`ContractDefinition.schema: CanonicalJson`和`prologue-json-schema-2020-12@1`，两者identity/dialect/fingerprint不闭合 | ITEM-05 Contract schema owner + shared public type owner | 冻结唯一`JsonSchema`/canonical JSON source、dialect1 keyword subset、canonical bytes与fingerprint；ITEM-03只import并投影，不声明alias |
| `BLOCK-03-011-05` | `ContractSnapshot`只有schema fingerprint，没有definition fingerprint/use guard；direction/state/limits/semantic descriptor与attachment lease无法在dispatch fence前冻结。Contract update/delete/detach race语义未闭合 | ITEM-05 + ITEM-06 freeze/use + ITEM-04 fence | 冻结exact output Contract use receipt：active output direction、definition/schema/limits、semantic descriptor/use lease、snapshot/guard digests；Attempt fence原子复验或接受已冻结snapshot policy |
| `BLOCK-03-011-06` | `StructuredMode.outputContract`与optional `outputValidator.contractRef/schemaFingerprint/attachmentFingerprint`重复且关系未定义；`start<T>` phantom可声称任意T，none/non-none返回类型也未冻结 | ITEM-03 CTR-004 / ACT-010/011/019 | 接受第4.3节closed relation和typed terminal投影；none不得带validator，non-none必须绑定same exact Contract/schema/attachment，未验证值不成为T |
| `BLOCK-03-011-07` | Provider capability只有`nativeStructuredOutput:boolean`；没有validated-json mode、schema dialect/profile或keyword support。OpenAI-compatible v1支持`json_object`却声明native=false，application无法在dispatch前closed判定有效encoding | ITEM-03 CTR-001及built-in adapter Contracts | capability增加closed structured-output modes/profile receipt，或提供byte-equivalent exact adapter preflight receipt；`native_required`只接受native schema，validated_json的实际encoding必须显式记录 |
| `BLOCK-03-011-08` | Provider output只以正文事件/`textResourceRef`出现；当前没有validation-only bounded read Port、expected content digest、invalid-body retention或validation receipt→Attempt terminal atomic path | ITEM-04 ResultResource/Operation + WO-010 output sink | 冻结第4.4节source read与terminal binding；raw/invalid output只以exact resource ref保留，ACT-011不读repository/path或写manifest |
| `BLOCK-03-011-09` | syntax→schema→semantic只是一句话；strict UTF-8/JSON grammar、duplicate keys、Markdown/prose、number/unicode、value limits、issue ordering与warning语义未冻结 | ITEM-05 syntax/schema owner；ITEM-03只映射 | 接受第4.5～4.7节grammar/limits/issue rules；numeric hard caps必须由ITEM-05 Contract limits与Host/resource上限给出，ACT-011不自定第二套 |
| `BLOCK-03-011-10` | semantic callback的deadline、cancel、throw、response loss、restart reattach、determinism/effect-free要求和rerun条件未冻结；无validation identity/receipt recovery语义 | ITEM-05 attachment invocation + ITEM-02 Clock + ITEM-04 recovery | 冻结第4.8节invocation identity与recovery；callback无Host/Tool/network/repository capability，restart只可用same exact attachment+resource local resume，绝不重发Provider |
| `BLOCK-03-011-11` | Plan只列3文件，无法在不违反“Domain无I/O”下实现Contract lookup/resource read；FX-007无closed schema/count，ACT-011无focused direct gates | ITEM-03 Plan | 增加`application/structured-output-service.ts`，接受第7节四文件allowlist、FX-007与四个direct gate并分配validation IDs |

解锁顺序固定：先关闭ITEM-05/06/04的source（`02/03/04/05/08/09/10`）和Provider capability（`07`），再关闭WO-010（`01`），最后上收ITEM-03本地投影（`06/11`）。十一项全部accepted后才可把设计状态改为`ready`；执行仍等待所有真实producer实现accepted。

## 1. 功能与目标

本任务把`native_required | validated_json`变成同一条可验证、可恢复的ModelCall output pipeline：dispatch前冻结exact output Contract/schema/validator和Provider encoding；Provider完成后从ITEM-04 exact ResultResource读取受限UTF-8，严格执行syntax→schema→semantic，只有完整valid receipt才能产生typed value。

用户结果：

- `native_required`只有Model、adapter和exact schema profile同时支持native schema时才dispatch；不降级为json_object、Tool或prompt instruction。
- `validated_json`可以使用Contract允许且adapter明确声明的native schema或json-object encoding，但无论Provider声称什么，响应仍完整执行本地syntax/schema/semantic验证。
- Contract missing/tombstoned/direction错误、schema/attachment fingerprint漂移或validator未重挂全部在dispatch fence前失败，Provider call count=0。
- syntax/schema/semantic任一失败时Attempt为failed，typed value不存在；raw body只以受控ResultResource ref保留，public error/journal没有正文。
- terminal replay不重新读取resource、不重新调用validator、不重新请求Provider；crash未有terminal receipt时只允许从同raw resource+same attachment恢复本地验证。

非目标：

- 不拥有Contract CRUD、schema dialect/engine、semantic attachment registry或callback lifecycle；这些只属于ITEM-05/06。
- 不拥有ResultResource read/write/publish、Operation/Attempt/Event或recovery classifier；这些只属于ITEM-04。
- 不修改Provider adapter映射、Model capability、public facade或ProductFunction validator；source变更由其owner先完成。
- 不从Markdown code fence/prose提取JSON，不repair、coerce、trim-to-valid、retry Provider或改写schema。
- 不运行arbitrary executable schema、`eval`/`Function`/dynamic import，不让validator取得Host/Tool/network/Store/secret/path capability。
- 不把raw JSON、parsed value、schema正文、validator stack或callback object写入error/log/journal/fixture expected字段。

需求：`M-08`、`S-04`、`S-05`、`REL-01`、`REL-05`、`REL-06`、`SEC-05`、`SEC-07`。行为：`BEH-ITEM-03-004/005/006/007/011/012/021`。

## 2. 必要背景与系统边界

### 2.1 accepted source fixed point

| source | 本任务只消费 |
|---|---|
| accepted WO-ITEM-03-010 | `ModelCallOutputModePort`、Operation/Attempt refs、remaining deadline、safe output/terminal callbacks |
| accepted WO-ITEM-03-008 | exact Model/adapter capability projections与resolution receipt |
| accepted WO-ITEM-03-001～004 | structured-output capability/profile和adapter对`ResolvedStructuredOutput`的pure request mapping |
| accepted WO-ITEM-05-001/002 | unique JSON syntax/schema/canonical value validator、limits、safe issues |
| accepted WO-ITEM-05-003/004 + ITEM-06 | exact Contract output-use freeze、output-only semantic attachment lease与restart reattach |
| accepted WO-ITEM-04-004/007/009 | Attempt terminal/recovery、bounded validation read、ResultResource truth |
| CTR-ITEM-02-002/004 | ExactRef/SHA与accepted Clock/deadline；本任务不复制 |

任一source export/path/signature/preimage/error/state漂移时停止，不写compat shim、local schema parser、Ajv私有实例、callback Map、`as unknown as T`、resource cache或Provider fallback。

### 2.2 owner与文件职责

| 文件 | 唯一职责 | 禁止承担 |
|---|---|---|
| `domain/structured-output.ts` | ModelCall structured plan/result/receipt closed values、canonical preimages、source receipt复验、safe error projection | Contract/resource I/O、schema engine、callback调用、Clock、Operation write |
| `application/structured-output-service.ts` | 实现accepted `ModelCallOutputModePort`；按固定顺序调ITEM-05 output Contract Port与ITEM-04 resource Port | direct repository/registry、第二parser、Provider/terminal owner |
| `structured-output-v1.json` | FX-007 independent literal syntax/schema/semantic/preimage/race oracle | production helper生成expected、真实用户正文/secret/path/callback |
| `structured-output.test.ts` | focused domain/application/source-call-count/recovery/mutation-kill | 第二schema engine、真实network/Host声明、修改fixture |

ITEM-05仍是Contract/schema/validator唯一owner；ITEM-04仍是Resource/Attempt唯一owner；ACT-010仍是single terminal orchestrator。本任务只拥有ModelCall structured-output projection与两者之间的调用顺序。

## 3. 架构位置与调用链

```text
ModelCall new Operation / prepared Attempt
→ StructuredOutputService.prepare
→ closed relation: structuredMode ↔ outputValidator
→ ITEM-05 OutputContractValidationPort.prepareForUse
   exact active output Contract + schema dialect/fingerprint/limits
   + optional output-only semantic attachment use lease
→ check Model ∩ adapter structured-output capability/profile
→ StructuredOutputPlanV1 + ResolvedStructuredOutput
→ ACT-010 includes Contract/resource/attachment guards in Attempt fence
→ Provider Adapter maps exact native_schema or json_object request
→ Provider dispatch/stream → ITEM-04 raw output ResultResource
→ StructuredOutputService.finalize
→ ITEM-04 ResultResourceValidationReadPort.open exact ref/digest/bounds
→ ITEM-05 OutputContractValidationPort.validate
   fatal UTF-8 + one strict JSON value
   → schema dialect1
   → optional output-only semantic callback
→ valid value + StructuredOutputValidationReceiptV1
→ ACT-010/ITEM-04 settle typed terminal
```

Provider-native validation永远不是local validation receipt。Schema、callback和resource都由exact frozen facts绑定；任一latest lookup、current attachment替换或resource正文直接进入event都越界。

## 4. 技术逻辑

本节是条件target；source API未accepted前不得在ITEM-03实现其owner。

### 4.1 ACT-011 owned closed values

```ts
export type StructuredOutputEncodingV1 = "native_schema" | "json_object";

export interface StructuredOutputPlanV1 {
  readonly schemaVersion: 1;
  readonly mode: "native_required" | "validated_json";
  readonly outputContractRef: ExactRef<"contract">;
  readonly contractDefinitionFingerprint: `sha256:${string}`;
  readonly schemaDialect: "prologue-json-schema-2020-12@1";
  readonly schemaFingerprint: `sha256:${string}`;
  readonly semanticAttachmentFingerprint?: `sha256:${string}`;
  readonly contractUseGuardDigest: `sha256:${string}`;
  readonly attachmentUseGuardDigest?: `sha256:${string}`;
  readonly encoding: StructuredOutputEncodingV1;
  readonly capabilityReceiptDigest: `sha256:${string}`;
  readonly limitsFingerprint: `sha256:${string}`;
  readonly planFingerprint: `sha256:${string}`;
}

export type StructuredOutputValidationStageV1 =
  | "source" | "syntax" | "schema" | "semantic" | "complete";

export interface StructuredOutputIssueV1 {
  readonly stage: "syntax" | "schema" | "semantic";
  readonly code: string;
  readonly path: string;
  readonly severity: "error" | "warning";
}

export interface StructuredOutputValidationReceiptV1 {
  readonly schemaVersion: 1;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly planFingerprint: `sha256:${string}`;
  readonly rawResourceRef: ExactRef<"result-resource">;
  readonly rawContentDigest: `sha256:${string}`;
  readonly rawUtf8Bytes: number;
  readonly outcome: "valid" | "invalid";
  readonly completedStage: StructuredOutputValidationStageV1;
  readonly parsedValueFingerprint?: `sha256:${string}`;
  readonly issues: readonly StructuredOutputIssueV1[];
  readonly issuesDigest: `sha256:${string}`;
  readonly semanticAttachmentReceiptDigest?: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

export type StructuredOutputValidationResultV1<T> =
  | Readonly<{
      status: "valid";
      value: Readonly<T>;
      receipt: StructuredOutputValidationReceiptV1 & Readonly<{ outcome: "valid" }>;
    }>
  | Readonly<{
      status: "invalid";
      errorCode: "OUTPUT_VALIDATION_FAILED";
      rawResourceRef: ExactRef<"result-resource">;
      receipt: StructuredOutputValidationReceiptV1 & Readonly<{ outcome: "invalid" }>;
    }>;

export interface StructuredOutputService {
  prepare(input: Readonly<{
    mode: Extract<StructuredMode, { kind: "native_required" | "validated_json" }>;
    binding: StructuredOutputValidatorBindingV1;
    modelResolution: ModelResolutionUseReceiptV1;
    modelCapabilities: ModelCapabilities;
    adapterCapabilities: ProviderAdapterCapabilities;
  }>): Promise<Readonly<{
    plan: StructuredOutputPlanV1;
    resolvedStructuredOutput: ResolvedStructuredOutput;
  }>>;

  finalize<T>(input: Readonly<{
    plan: StructuredOutputPlanV1;
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    modelResolution: ModelResolutionUseReceiptV1;
    providerResult: CanonicalModelResult;
    rawResourceRef: ExactRef<"result-resource">;
    rawContentDigest: `sha256:${string}`;
    remainingDeadlineMs: number;
    signal?: AbortSignal;
  }>): Promise<StructuredOutputValidationResultV1<T>>;
}

export declare function createStructuredOutputService(input: Readonly<{
  contracts: OutputContractValidationPort;
  resources: ResultResourceValidationReadPort;
}>): StructuredOutputService;
```

所有data values必须closed plain own-enumerable、fresh copied、recursively frozen；拒绝missing/extra/symbol/inherited/accessor/class/proxy/coercion/explicit undefined/nonfinite/negative zero/cycle。`value`只来自ITEM-05 accepted parser/schema/semantic success，ACT-011不得cast caller/provider object为T。

### 4.2 ITEM-05唯一source必须提供的consumer Port

下列是ACT-011需要的最小能力shape，不是本WO可实现的schema/registry：

```ts
export interface OutputContractValidationPort {
  prepareForUse(input: Readonly<{
    consumer: "model_call";
    contractRef: ExactRef<"contract">;
    expectedSchemaFingerprint: `sha256:${string}`;
    expectedAttachmentFingerprint?: `sha256:${string}`;
  }>): Promise<FrozenOutputContractUseV1>;

  validate<T>(input: Readonly<{
    use: FrozenOutputContractUseV1;
    invocation: Readonly<{
      consumer: "model_call";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      modelResolution: ModelResolutionUseReceiptV1;
    }>;
    source: AsyncIterable<Readonly<Uint8Array>>;
    sourceRef: ExactRef<"result-resource">;
    expectedContentDigest: `sha256:${string}`;
    expectedUtf8Bytes: number;
    deadlineMs: number;
    validationIdempotencyKey: `sha256:${string}`;
    signal?: AbortSignal;
  }>): Promise<OutputContractValidationResultV1<T>>;
}

export interface FrozenOutputContractUseV1 {
  readonly schemaVersion: 1;
  readonly contractRef: ExactRef<"contract">;
  readonly direction: "output";
  readonly schemaDialect: "prologue-json-schema-2020-12@1";
  readonly schema: JsonSchema;
  readonly schemaFingerprint: `sha256:${string}`;
  readonly definitionFingerprint: `sha256:${string}`;
  readonly limits: OutputValueValidationLimitsV1;
  readonly semanticDescriptor?: Readonly<{
    kind: "output_only_v1";
    key: string;
    version: string;
    fingerprint: `sha256:${string}`;
  }>;
  readonly semanticAttachmentReceiptDigest?: `sha256:${string}`;
  readonly contractUseGuardDigest: `sha256:${string}`;
  readonly attachmentUseGuardDigest?: `sha256:${string}`;
  readonly useReceiptDigest: `sha256:${string}`;
}

export interface OutputValueValidationLimitsV1 {
  readonly maxValueBytes: number;
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxObjectProperties: number;
  readonly maxArrayItems: number;
  readonly maxStringUtf8Bytes: number;
  readonly maxIssues: number;
}
```

limits键集exact如上，各值均为positive safe integer；各字段hard maximum仍属于`BLOCK-03-011-09`并必须由ITEM-05 source冻结，ACT-011只接受source值与Host/resource更窄上限。Port必须只返回accepted Contract projection和opaque attachment use facts；不返回callback、registry、repository、owner、path或raw validator error。`validate`内部唯一执行syntax/schema/semantic，ACT-011/test不得复制算法。

### 4.3 structuredMode / outputValidator exact relation

```ts
export type StructuredOutputValidatorBindingV1 = Readonly<{
  contractRef: ExactRef<"contract">;
  schemaFingerprint: `sha256:${string}`;
  attachmentFingerprint?: `sha256:${string}`;
}>;
```

- `structuredMode.kind="none"`时binding必须absent，StructuredOutputService调用0；ACT-010返回closed raw `CanonicalModelResult` projection。
- `native_required|validated_json`时binding必须present，`binding.contractRef` exact等于`structuredMode.outputContract`；ref/fingerprint语法在任何I/O前验证。
- Frozen Contract无semantic descriptor时binding的attachment fingerprint必须absent；有`output_only_v1` descriptor时必须present且exact match。ProductFunction-only descriptor对direct ModelCall稳定拒绝。
- Contract必须active、direction output、exact revision、schema fingerprint matching；foreign/absent/tombstoned同safe stale projection，不latest lookup。
- Public generic T只锁到调用者持有的exact Contract revision；runtime只把Port返回的valid value作为T。phantom字段永不进入runtime input/fingerprint。

### 4.4 ITEM-04 validation read source需求

```ts
export interface ResultResourceValidationReadPort {
  openForValidation(input: Readonly<{
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    resourceRef: ExactRef<"result-resource">;
    expectedContentDigest: `sha256:${string}`;
    maxBytes: number;
    signal?: AbortSignal;
  }>): Promise<Readonly<{
    resourceRef: ExactRef<"result-resource">;
    mediaType: string;
    byteLength: number;
    contentDigest: `sha256:${string}`;
    chunks: AsyncIterable<Readonly<Uint8Array>>;
  }>>;
}
```

这是ITEM-04窄read capability，不是ACT-011可定义的repository。Port只接受同Operation/Attempt已发布raw output；先验证metadata/limit/digest，再流式copy chunks。无raw path、manifest writer、staging ref或arbitrary resource get。invalid output仍保留原resource；validation不创建第二body/resource revision。

### 4.5 strict syntax target（由ITEM-05实现）

- source必须fatal UTF-8；拒绝BOM、invalid/overlong sequence、unpaired surrogate、truncated multibyte。chunk切分不得改变结果。
- 只接受RFC 8259 whitespace包围的一个JSON value；拒绝空、多个value、trailing token/prose、Markdown fence、XML/YAML、comment、NaN/Infinity/undefined。
- object duplicate key按decoded exact string判重；`"a"`与`"\u0061"`视为duplicate。key `__proto__`/`constructor`只是data key，不能改变prototype。
- string拒绝unescaped control与unpaired surrogate；escape decode后计UTF-8 bytes。number grammar严格JSON，parse后必须finite且非negative zero；超出accepted canonical-number范围按limits拒绝，不coerce string/bigint。
- parser逐byte/node/depth/property/array/string计数，在分配或追加前比较accepted Contract/Host更窄limit；越限不返回partial value，不截断成功。
- parsed graph必须fresh ordinary data objects/arrays、无getter/toJSON/prototype pollution并递归冻结；canonical value bytes/fingerprint只由ITEM-05唯一helper产生。

### 4.6 schema target（由ITEM-05实现）

- dialect exact为`prologue-json-schema-2020-12@1` frozen keyword subset；unknown/remote `$ref`、dynamic code/regex或format callback未登记即pre-dispatch schema unsupported，不能等Provider返回再猜。
- schema canonical bytes/fingerprint、limits和direction来自same `FrozenOutputContractUseV1`；Provider adapter收到fresh copied schema，但不能修改或重新解释。
- syntax成功后恰好调用schema validator一次。schema issues只含closed code + RFC6901 path + severity；不含actual/expected value、schema片段或body。
- any schema error立即invalid且semantic calls=0；warning可保留并继续。issue count达到limit前fail closed，不丢弃更多error后伪装valid。
- native Provider返回仍完整执行同schema validator；Provider-native success不减少任何local stage。

### 4.7 semantic target（由ITEM-05 attachment执行）

- 只在syntax/schema均valid且Contract声明`output_only_v1`时调用一次；无descriptor时semantic calls=0且schema-valid即valid。
- callback input只有deep-frozen parsed output和closed ModelCall context refs；没有ProductFunction input/functionRef，也没有Runtime/Host/Tool/network/Store/Clock/path capability。
- return必须是closed issue array；按`path code severity originalIndex`稳定排序，path为RFC6901且UTF-8≤256 bytes，code为`^[A-Z][A-Z0-9_.:-]{0,63}$`，数量不超过Contract maxIssues。
- any semantic error→invalid；warnings-only→valid并进入receipt。throw/reject/malformed issues映射safe failure，raw message/stack/output不公开。
- callback不得transform output；typed value永远是schema-valid parsed value。需要normalization时App必须在Contract外显式建新Function/Tool，不在validator静默改值。

### 4.8 service控制顺序、deadline与recovery identity

#### prepare（dispatch前）

1. closed-copy mode/binding/capabilities并验证第4.3节relation；失败ITEM-05/Resource calls=0。
2. non-none恰好调用一次`prepareForUse`；复验closed shape、exact ref/direction/dialect/schema/definition/limits/descriptor/guards。
3. 选择encoding：`native_required`只允许capability receipt exact `native_schema`；`validated_json`按accepted adapter profile选择其声明的`native_schema|json_object`，不能按provider/model name猜。
4. 复算plan preimage两次；byte drift→reconcile。返回deep-frozenplan与fresh `ResolvedStructuredOutput` schema copy。
5. ACT-010把contract/attachment guards纳入同Attempt fence；fence前drift零Provider。fence后只用frozen use/lease，不current lookup。

#### finalize（Provider完成后）

1. 复验plan、Attempt、Provider result和raw resource ref/digest/size；非finished terminal不读取resource/调用validator。
2. 以Contract value limit与remaining total deadline调用`openForValidation`一次；metadata drift/foreign/oversize零chunk read或reconcile。
3. 逐chunk copy/count/hash并传给ITEM-05 `validate`；validation key绑定attempt+plan+resource digest，不含body。
4. Port必须按syntax→schema→semantic返回closed result；ACT-011复验receipt preimage、stage/issue/value关系。
5. valid才把value+receipt交ACT-010 settle；invalid只交error/resource/receipt，typed value field必须物理absent。
6. cancel/total deadline和validation result竞态交ACT-010/ITEM-04 single terminal CAS；late callback/result/resource chunk写入0。

`validationIdempotencyKey`只标识同一local validation：same attempt/plan/resource必须same key，任一字段不同必须不同。terminal已提交时replay callback/read calls=0；无terminal但raw resource已发布时，restart只能在same Contract use可恢复且same attachment fingerprint重新附着后重跑local validation。不能证明same source/attachment或receipt outcome时进入reconcile，不重发Provider。

## 5. Contract

### 5.1 canonical preimages

可变段使用4-byte unsigned big-endian`FRAME`；ExactRef使用CTR-ITEM-02-002唯一bytes；optional用`0x00` absent或`0x01 || FRAME(value)` present；strings exact UTF-8/code-unit语义由其owner冻结。

```text
structuredOutputPlanFingerprint = SHA256(
  UTF8("prologue-structured-output-plan-v1\0")
  || FRAME(mode) || FRAME(outputContractRef)
  || FRAME(contractDefinitionFingerprint) || FRAME(schemaDialect)
  || FRAME(schemaFingerprint) || OPTIONAL(semanticAttachmentFingerprint)
  || FRAME(contractUseGuardDigest) || OPTIONAL(attachmentUseGuardDigest)
  || FRAME(encoding) || FRAME(capabilityReceiptDigest)
  || FRAME(limitsFingerprint)
)

validationIdempotencyKey = SHA256(
  UTF8("prologue-structured-output-validation-key-v1\0")
  || FRAME(operationRef) || FRAME(attemptRef)
  || FRAME(planFingerprint) || FRAME(rawResourceRef)
  || FRAME(rawContentDigest)
)

issuesDigest = SHA256(
  UTF8("prologue-structured-output-issues-v1\0")
  || FRAME(base10IssueCount)
  || FRAME(stage) || FRAME(code) || FRAME(path) || FRAME(severity)
  || ... in accepted stable order
)

validationReceiptDigest = SHA256(
  UTF8("prologue-structured-output-validation-receipt-v1\0")
  || FRAME(operationRef) || FRAME(attemptRef) || FRAME(planFingerprint)
  || FRAME(rawResourceRef) || FRAME(rawContentDigest)
  || FRAME(base10RawUtf8Bytes) || FRAME(outcome) || FRAME(completedStage)
  || OPTIONAL(parsedValueFingerprint) || FRAME(issuesDigest)
  || OPTIONAL(semanticAttachmentReceiptDigest)
)
```

raw JSON/schema正文、parsed value、callback object、Clock reading、signal、owner、path、Provider/secret facts不进入公开receipt；只通过exact digests绑定。

### 5.2 error precedence

| 顺序 | trigger | stable ModelCall result | Provider / validator calls |
|---:|---|---|---|
| 1 | malformed mode/binding/ref/fingerprint/extra field | `MODEL_INPUT_INVALID` | 0 / 0 |
| 2 | Contract absent/foreign/tombstone/not-output/ref stale | `OUTPUT_VALIDATION_FAILED (refresh_ref)` | 0 / 0 |
| 3 | schema fingerprint/definition/use receipt drift | `OUTPUT_VALIDATION_FAILED (refresh_ref)`或contract violation→reconcile | 0 / 0 |
| 4 | semantic descriptor kind不适用、attachment missing/mismatch | `OUTPUT_VALIDATION_FAILED (contract_review)` | 0 / 0 |
| 5 | schema dialect/profile/keyword与adapter不兼容 | `MODEL_OPTION_UNSUPPORTED` | 0 / 0 |
| 6 | `native_required` capability不足 | `MODEL_OPTION_UNSUPPORTED` | 0 / 0 |
| 7 | Contract/attachment guard在Attempt fence漂移 | accepted stale/lease code projection | 0 / 0 |
| 8 | Provider非finished terminal | 原Provider/cancel/timeout/reconcile结果 | ≤1 / 0 |
| 9 | resource ref/digest/bytes/integrity/read failure | `RECONCILIATION_REQUIRED` | 1 / 0 |
| 10 | fatal UTF-8/JSON syntax/limit | `OUTPUT_VALIDATION_FAILED (retry_as_new)` | 1 / 0 |
| 11 | schema error/issue overflow | `OUTPUT_VALIDATION_FAILED (retry_as_new)` | 1 / 0 |
| 12 | semantic error | `OUTPUT_VALIDATION_FAILED (retry_as_new)` | 1 / 1 |
| 13 | semantic throw/timeout/malformed response | `OUTPUT_VALIDATION_FAILED`或outcome unknown→reconcile | 1 / 1 |
| 14 | cancel/total timeout vs valid receipt | ITEM-04 first terminal CAS winner | 1 / ≤1 |
| 15 | validation/terminal commit response loss | local query/reconcile | 1 / no Provider replay |

同一validation path只报告最早failed stage；schema失败不调用semantic。public error只含existing safe Model fields/causeRef，issue code/path只存在bounded safe terminal projection；raw body/schema/value/callback stack均缺失。

### 5.3 Contract六要素

- **Input / output：** exact mode+binding+capability→plan/resolved schema；exact raw resource→valid typed value或invalid receipt/resource ref。
- **Errors：** 只用第5.2节现有Model codes/recovery；source contradiction和unknown fail closed。
- **Mock：** scripted Contract/Resource Ports与output-only validator共用production plan/receipt/error；不声称real Host/resource durability或arbitrary App callback purity。
- **Consumers：** ACT-010 ModelCall、ITEM-05 ProductFunction、ITEM-08 Agent、ITEM-11 Context/Tokenizer、ITEM-30四consumer迁移。
- **Version：** plan/validation receipt/preimage schema1；dialect/profile/limits/order/issue/typed-result/rerun变化为breaking/security review。
- **Owner：** ITEM-03只写projection/service；ITEM-05/04/06 owners不变。

## 6. 行为与边界

### 6.1 idempotency、CAS与并发

- prepare无write；same exact Contract/attachment/capability facts返回byte-equivalent plan。不同revision/fingerprint不合并、不latest。
- Contract update/delete vs freeze：mutation先赢则new call predispatch fail；freeze/fence先赢则本Attempt只用frozen exact snapshot，后续call见new truth。
- attachment detach vs use：detach先赢则dispatch=0；accepted use lease先赢则本Attempt持有exact callback直到terminal，restart仍需same fingerprint reattach。
- validation同attempt/plan/resource使用same key；concurrent duplicate只允许一个ITEM-04 terminal winner，另一结果必须digest-equivalent或reconcile，不能last-write-wins。
- cancel/timeout vs semantic return由terminal CAS线性化；cancel winner后late issue/value/receipt不publish typed result。
- caller mutation、resource chunk buffer reuse、validator返回array mutation均因seam copy/revalidation不影响plan/value/receipt。
- warning order或callback scheduling不能改变receipt；semantic issues先closed-copy再stable sort。

### 6.2 crash、response loss与restart

| point | durable truth | restart action | forbidden |
|---|---|---|---|
| prepareForUse前 | no new fact | same-key ModelCall重入 | local Contract cache |
| prepareForUse response loss、fence前 | Provider 0 | exact source query/reprepare | dispatch on guessed lease |
| plan后、fence前 | prepared Operation/Attempt | re-freeze exact source | reuse old process callback |
| fence后、Provider前/中 | WO-010 Attempt truth | 按WO-010 unknown/reconcile | 本WO重发Provider |
| raw resource publish response loss | ITEM-04 manifest truth | exact ref/digest query | duplicate body resource |
| raw resource durable、syntax/schema前 | Provider already occurred | same source local resume | new Provider request |
| parsed/schema success、semantic前 crash | no validation terminal | rerun full pipeline | persist unvalidated parsed value |
| semantic response loss | callback outcome unproven | same exact local invocation only if source contract allows；否则reconcile | assume valid/rerun Provider |
| validation receipt后、terminal commit前 | receipt/resource/Attempt facts | exact query then settle/reconcile | typed value without receipt |
| terminal commit response loss | ITEM-04 terminal truth | local replay/query | validator/Provider call |
| terminal after restart | immutable terminal result | replay calls=0 | reparse/revalidate |

### 6.3 security、privacy与limits

- validation source按accepted `maxValueBytes/depth/nodes/properties/arrayItems/stringBytes/issues`逐步计数；任一上限在分配/append前fail closed。
- raw output和invalid value只存在ITEM-04受控resource；journal/error/receipt只有exact refs、counts、digests、issue code/path。
- schema是inert canonical data；remote ref/network format/regex callback/code generation全部禁止或由dialect固定safe实现，ACT-011不安装插件。
- semantic callback无secret/credential/endpoint/header/prompt/Host/Tool/Store/path；throw/reject不得泄漏closure data/stack。
- fixture只含synthetic UTF-8 hex、小型schema case ids和literal expected digests；不得含真实用户内容、绝对路径或callback source。

## 7. 验收

### 7.1 FX-ITEM-03-007 target schema

```ts
interface StructuredOutputFixtureV1 {
  readonly schemaVersion: 1;
  readonly positiveCases: readonly Readonly<{
    caseId: string;
    mode: "native_required" | "validated_json";
    encoding: "native_schema" | "json_object";
    sourceUtf8Hex: string;
    schemaCaseId: string;
    semantic: "absent" | "pass" | "warnings";
    expectedValueFingerprint: `sha256:${string}`;
    expectedReceiptDigest: `sha256:${string}`;
  }>[];
  readonly negativeCases: readonly Readonly<{
    caseId: string;
    trigger: "input-shape" | "mode-binding-mismatch" | "contract-absent" |
      "contract-tombstone" | "contract-direction" | "schema-fingerprint" |
      "schema-profile" | "attachment-kind" | "attachment-missing" |
      "attachment-mismatch" | "native-capability" | "resource-digest" |
      "resource-limit" | "utf8" | "bom" | "empty" | "multiple-values" |
      "trailing-prose" | "markdown-fence" | "duplicate-key" |
      "number" | "depth-nodes" | "schema-error" | "semantic-error" |
      "semantic-throw" | "semantic-timeout" | "semantic-issues-shape" |
      "receipt-tamper";
    sourceUtf8Hex?: string;
    expectedCode: "MODEL_INPUT_INVALID" | "MODEL_OPTION_UNSUPPORTED" |
      "OUTPUT_VALIDATION_FAILED" | "RECONCILIATION_REQUIRED";
    expectedProviderCalls: 0 | 1;
    expectedSchemaCalls: 0 | 1;
    expectedSemanticCalls: 0 | 1;
    expectedTypedValues: 0;
  }>[];
  readonly recoveryCases: readonly Readonly<{
    caseId: string;
    point: "contract-use-response-loss" | "attachment-reattach" |
      "raw-publish-response-loss" | "pre-validation-crash" |
      "semantic-response-loss" | "validation-receipt-loss" |
      "terminal-commit-loss" | "terminal-replay";
    expectedProviderReplays: 0;
    expectedValidatorCalls: 0 | 1 | 2;
    outcome: "resume_local" | "replay_local" | "reconciliation_required";
  }>[];
  readonly concurrencyCases: readonly Readonly<{
    caseId: string;
    race: "contract-update-vs-freeze" | "contract-delete-vs-fence" |
      "attachment-detach-vs-use" | "cancel-vs-validation";
    winner: "left" | "right";
    expectedProviderCalls: 0 | 1;
    expectedTypedValues: 0 | 1;
    expectedTerminalWrites: 0 | 1;
  }>[];
}
```

fixture恰好10 positive、28 negative、8 recovery、8 concurrency（四类race各两个winner）；caseId全局唯一。`sourceUtf8Hex`只在需要post-dispatch parsing的case存在且必须lowercase even-length hex。expected fingerprints/digests由test author用independent Node `crypto`离线写死；运行时不调用production helper生成expected。

### 7.2 focused matrix

| Case | 必须证明 |
|---|---|
| `CASE-01` | none/non-none/binding relation、Contract direction/state/ref/fingerprint pre-I/O exact |
| `CASE-02` | native_required只native_schema；validated_json encoding来自frozen capability且无name heuristic |
| `CASE-03` | Contract/attachment guards在fence两个winner，mutation winner provider=0 |
| `CASE-04` | UTF-8任意chunk split、BOM/prose/fence/multi-value/duplicate escaped key严格拒绝 |
| `CASE-05` | number/string/depth/node/property/array/byte limits在分配前拒绝且无partial value |
| `CASE-06` | schema issues closed/order/limit；schema error使semantic=0 |
| `CASE-07` | semantic absent/pass/warnings/error/throw/timeout/malformed issue exact |
| `CASE-08` | native Provider成功仍执行syntax/schema/semantic全链 |
| `CASE-09` | invalid raw body只以resource ref保留；error/journal/receipt正文扫描0命中 |
| `CASE-10` | typed value只在valid receipt存在；删除任一stage/value guard时suite失败 |
| `CASE-11` | 八个recovery窗口provider replay=0；terminal replay resource/validator calls=0 |
| `CASE-12` | four races × two winners的call count/terminal/typed value exact |
| `CASE-13` | source receipt/schema/chunk/callback result caller mutation不改变digest |
| `CASE-14` | Runtime/scripted Port同plan/receipt/error；Mock不声明Host/resource durability |
| `CASE-15` | source scan无Ajv/local parser/registry Map/eval/Function/dynamic import/fetch/repository/cast T |

### 7.3 exact文件边界与direct commands

#### 产品实现allowlist（BLOCK-11关闭后才生效）

- `packages/sdk/src/model/domain/structured-output.ts` (`create_or_modify`)
- `packages/sdk/src/model/application/structured-output-service.ts` (`create_or_modify`)
- `packages/sdk/test/fixtures/item-03/structured-output-v1.json` (`create_or_modify`)
- `packages/sdk/test/item-03/structured-output.test.ts` (`create_or_modify`)

永久deny：ACT-001～010 predecessor source/tests；ITEM-02/04/05/06/12/14；Rust/Tauri/Host；Provider adapters；public/testing exports、API Report、examples、migration/consumer、其他fixture；Contract/Resource repository；schema engine/Ajv instance/validator registry/callback Map；second ExactRef/SHA/error/freeze/receipt ledger；`eval`/`Function`/dynamic import/fetch/network/environment/path/Clock implementation/automatic retry。缺seam即contract review，不扩大allowlist。

全部命令`cwd=/Users/yijunwang/code/prologue`、environment exact `CI=1`、`NO_COLOR=1`、expected exit0。

Node closed-fixture gate，timeout 60s：

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const p='packages/sdk/test/fixtures/item-03/structured-output-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));const g=[['positiveCases',10],['negativeCases',28],['recoveryCases',8],['concurrencyCases',8]];if(x.schemaVersion!==1||Object.keys(x).sort().join(',')!=='concurrencyCases,negativeCases,positiveCases,recoveryCases,schemaVersion')process.exit(1);const r=g.flatMap(([k,n])=>{if(!Array.isArray(x[k])||x[k].length!==n)process.exit(1);return x[k]});const ids=r.map(v=>v.caseId);if(new Set(ids).size!==ids.length||r.some(v=>'sourceUtf8Hex'in v&&(!/^(?:[0-9a-f]{2})*$/.test(v.sourceUtf8Hex)))||/authorization|bearer|secret|tokenValue|prompt|responseBody|rawOwner|endpoint|\\/Users\\//i.test(JSON.stringify(x)))process.exit(1);"]
```

Vitest focused gate，timeout 180s：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-03/structured-output.test.ts"]
```

ES2024 / NodeNext strict TypeScript gate，timeout 180s：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/model/domain/structured-output.ts","packages/sdk/src/model/application/structured-output-service.ts","packages/sdk/test/item-03/structured-output.test.ts"]
```

allowlist whitespace gate，timeout 60s：

```json
["git","diff","--check","--","packages/sdk/src/model/domain/structured-output.ts","packages/sdk/src/model/application/structured-output-service.ts","packages/sdk/test/fixtures/item-03/structured-output-v1.json","packages/sdk/test/item-03/structured-output.test.ts"]
```

Plan接受后必须给四条命令分配focused validation IDs；aggregate ITEM-03/05 gate不能代替。

## 8. 失败与恢复

### 8.1 Definition of Done 与交接

只有同时满足以下条件才可关闭：

1. 第0节十一项blocker由其唯一owner全部关闭；ITEM-03/04/05/06 Contract/Behavior/Plan/README与本页无签名、dialect、profile、limits、preimage、error、owner或argv漂移。
2. 四个allowlist文件是全部产品diff；denylist零修改，未新增dependency/export/schema engine/registry/repository/Host command。
3. 第7.2节全部自动化通过；四个direct命令exit0；fixture counts、literal digests和mutation kills全部命中。
4. native_required/validated_json每个Provider profile的pre-dispatch call count、encoding与no-downgrade exact。
5. syntax→schema→semantic固定顺序、issue/value/receipt关系与raw resource retention逐失败stage证明完整。
6. Contract/attachment/resource/cancel四类race两个winner与八个crash/response-loss窗口均无Provider replay、无第二terminal。
7. raw JSON/parsed value/schema/callback stack/secret/path在error/log/journal/receipt中零命中；invalid只保留exact resource ref。
8. Runtime/scripted parity共用source Ports与production projection；Mock不冒充真实Host/resource durability或App callback purity。
9. terminal replay resource read/schema/semantic/Provider calls全为0；typed value只能来自valid receipt。

若实现需要改变public/port Contract、schema dialect/profile/limits、callback context、preimage、error precedence、fence/terminal/recovery或allowlist，立即停止；报告exact symbol、失败case、唯一owner与最小修订，不在ACT-011修改上游继续。

交接只包含scoped Git diff、四个命令结果与未决问题列表；不生成额外目录或旁路状态文件。

## 9. 开工顺序

1. ITEM-05/06关闭`BLOCK-02/03/04/05/09/10`并冻结唯一output Contract validation Port。
2. ITEM-04/WO-010关闭`BLOCK-01/08`，Provider owner关闭`07`。
3. ITEM-03维护者关闭`06/11`，同步Contract/Behavior/Plan/README及受影响ACT-001～004/010/019输入。
4. Sol复审accepted source与第3～8节byte-equivalent，再把设计状态改为`ready`。
5. 等所有真实producer实现accepted后，执行状态才改为`ready`。
6. 执行者只改四个allowlist文件并运行四个direct命令；任何漂移按第8节停止。
