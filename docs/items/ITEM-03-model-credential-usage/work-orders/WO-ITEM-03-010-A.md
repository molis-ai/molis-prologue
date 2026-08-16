# WO-ITEM-03-010-A 空 tools 的 ModelCall Domain 预检

> 本页是 ACT-ITEM-03-010 的 **010-A** 唯一开工入口。实现者只读本页、CTR-ITEM-03-016、以及 010 第 4.3 / 5.1 的 options/empty-tools 段。不得从 010 整页、011/012、ITEM-14 freeze 或 ITEM-04 Operation 补猜 dispatch。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-010` 切片 `03-010-A` / `CTR-ITEM-03-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 010 §4.3 空 tools + options 闭集；BEH-ITEM-03-021 的 unsupported/range/empty-tool 切片。**不覆盖** 非空 Tool freeze、Operation、transport |
| 已完成前置 | `WO-ITEM-03-001`～`009`、`007-A`、`008` `done/accepted` |
| 直接后继 | 010 整页仍 blocked（`BLOCK-03-010-05` 非空 Tool、`07` 两阶段 transport）。不得把 010 / 13-004 / 10-002 / 12-005 标 ready |
| 迁移分类 | `全新实现`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008/009 options + resolved input types | **closed** |
| `02` 010 §4.3 空 tools | **closed**（本页收口） |
| `03` 非空 `FrozenModelToolBundleV1` | **out of scope** |
| `04` ITEM-04 Operation / 012 transport | **out of scope** |

**最终验收：`ACCEPT`。** focused 12/12；009 `multipart-input` 18/18；allowlist tsc 0；scoped architecture 0 finding。主 Session scoped self-review Blocker/P1=`0/0`。010 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 Operation / transport / 非空 Tool。不得把 010 整页标 ready。

## 1. 功能与目标

交付纯 Domain `preflightModelCallOptionsV1`：闭集校验 options + **空** `toolDefinitions`，产出 `ModelOptionResolutionReceipt` 与 requested/effective/tool/capability fingerprints。

用户结果：合法空 tools 得到 `unsupportedFields=[]` 且 effective `toolChoice=none`、`parallelToolCalls=false`；unsupported/out-of-range/required-absent 稳定拒绝；非空 definitions 不假装 freeze。

### 1.1 非目标

`call-model.ts`；Operation `prepare` / `markDispatched`；Provider adapter `prepare`；两阶段 dispatch Port；非空 Tool / ITEM-14；typed `T` / ACT-011；usage/budget ledger；public facade。

## 2. 必要背景与系统边界

010 整页仍被 `BLOCK-03-010-05/07` 挡住。010 已写明：空 definitions 由 §4.3 关闭，不等待 ITEM-14。本刀只实现那一段的 Domain 函数。

## 3. 架构位置与调用链

```text
preflightModelCallOptionsV1(input)
→ closed-copy options / empty tools / capabilities
→ range + capability 交集
→ fingerprints（010 §5.1 requested/tools）
→ ModelOptionResolutionReceipt
```

无 I/O、Clock、AbortSignal、Operation。

### 3.1 只读 accepted source

| Owner | Source | 本任务只消费 |
|---|---|---|
| 03-007 | `model/domain/model.ts` | `ModelCapabilities` / option ranges |
| 03-001 | `model/domain/canonical-model.ts` / provider descriptor options | capability 交集 |
| kernel | `kernel/sha256.ts`、`kernel/identity.ts` | SHA / ExactRef |

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-A.md
packages/sdk/src/model/domain/model-call.ts
packages/sdk/test/fixtures/item-03/model-call-options-v1.json
packages/sdk/test/item-03/model-call-options.test.ts
```

禁止改 008/009 产品文件、`application/call-model.ts`、adapter、010 整页页首。

§4.3 对本刀全部适用：

- `maxOutputTokens` integer `1..2147483647`；`temperature` finite `0..2`；`topP` finite `0..1`；`seed` integer `-2147483648..2147483647` 且非 `-0`。
- `stopSequences` 若存在：items `1..64`，每项 UTF-8 `1..1024`，总 `1..16384`；保序不去重。
- absence ≠ provider default。空 tools：effective `toolChoice={kind:"none"}`、`parallelToolCalls=false`，并进入 receipt/preimage。
- `options.maxOutputTokens` 与 `budget.maxOutputTokens` 都在时前者必须 `<=` 后者；budget 不 clamp。
- 每个显式 option 必须落在 Model ∩ adapter capability；success `unsupportedFields` exact `[]`。
- `toolDefinitions` 必须是空数组或缺省。非空 → `MODEL_INPUT_INVALID`，不调用 ITEM-14。
- 显式 `required|auto|exact_tool` → `MODEL_TOOL_CHOICE_UNAVAILABLE`。显式 `parallelToolCalls=true` 且 capability 不足 → `MODEL_OPTION_UNSUPPORTED`。
- `reasoningEffort` 必须在 Model/adapter 交集；否则 `MODEL_OPTION_UNSUPPORTED`。
- malformed → `MODEL_INPUT_INVALID`。

Fingerprints 按 010 §5.1 的 `requestedOptionsFingerprint` / `toolDefinitionsFingerprint`（空 tools 仍哈希 count=0）。`effectiveOptionsFingerprint` 对 effective 闭集做同一 options preimage。`capabilityFingerprint` = SHA256(`prologue-model-call-capability-v1\0` + FRAME(modelRef) + FRAME(adapterRef) + FRAME(canonical capability bytes))。不得手写 hex oracle；测试独立 `crypto`。

## 5. Contract

### CTR-ITEM-03-016

**Surface：** `preflightModelCallOptionsV1`。无 public export。无 Port。

**输入 / 输出：** closed `{ modelRef, adapterRef, options, toolDefinitions, modelCapabilities, adapterOptions, budget? }` → frozen `ModelOptionResolutionReceipt`。`toolDefinitions` 只允许 `[]`。

**稳定错误：** `MODEL_INPUT_INVALID`、`MODEL_OPTION_UNSUPPORTED`、`MODEL_TOOL_CHOICE_UNAVAILABLE`。无新码。

**Mock / 消费方：** focused test。后继 010 application。无 Host 声称。

**版本：** schema `1` / `FX-ITEM-03-016` 的 Domain 行。把非空 Tool 或 dispatch 放进本切片，或把 010 整页标 ready，均须 review。

## 6. 行为与边界

适用 BEH-021。N/A：Operation、network、secret。无 `Date` / `Math.random`。error message = code。JSON 无 prompt/secret/path。

## 7. 验收

`model-call-options-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-016",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `empty-tools-defaults` | receipt；effective none/false；`unsupportedFields=[]` |
| `temperature-ok` | success |
| `temperature-out-of-range` | `MODEL_OPTION_UNSUPPORTED` |
| `max-tokens-over-budget` | `MODEL_OPTION_UNSUPPORTED` |
| `required-tool-on-empty` | `MODEL_TOOL_CHOICE_UNAVAILABLE` |
| `nonempty-definitions` | `MODEL_INPUT_INVALID` |
| `unsupported-seed` | `MODEL_OPTION_UNSUPPORTED` |
| `stop-too-long` | `MODEL_INPUT_INVALID` |
| `extra-key` | `MODEL_INPUT_INVALID` |

`cwd=/Users/yijunwang/code/prologue`：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-call-options.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/model/domain/model-call.ts packages/sdk/test/item-03/model-call-options.test.ts
git diff --check -- packages/sdk/src/model/domain/model-call.ts packages/sdk/test/fixtures/item-03/model-call-options-v1.json packages/sdk/test/item-03/model-call-options.test.ts
```

DoD：仅 Domain；非空 Tool / Operation / transport 调用次数=0；010 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

无 durable 状态。需要 dispatch、非空 freeze，或把 010 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 010 整页页首。
