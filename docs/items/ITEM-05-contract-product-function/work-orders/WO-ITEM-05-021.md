# WO-ITEM-05-021 M2 Product Function production source

> M2 Function module source 的唯一实现入口。revision 4 按 accepted `WO-ITEM-03-037` actual exports 冻结 Function factory、Model Pick、投影表与 failure matrix；本 WO 仍不得改 Model/Session/Admin/public。Function runtime source 已实现，public/composition 仍 unavailable。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-05` / `ACT-ITEM-05-021` / `CTR-ITEM-05-178` / `BEH-ITEM-05-023` |
| 设计修订 | `4` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/2` |
| Milestone / 风险 / 完成等级 | `M2` / `A` / `内部完整、module source` |
| 已关闭前置 | `WO-ITEM-04-031`、`WO-ITEM-03-029`、`WO-ITEM-05-022`、`WO-ITEM-05-023`、`WO-ITEM-03-038`、`WO-ITEM-04-034`、`WO-ITEM-03-037` 均 `done/accepted`；`BLOCK-05-021-MODEL-CONTEXT-01` 由 03-037 `8c8d02c4` 满足 |
| 后继 | `WO-ITEM-01-026`；它仍是唯一 global construction / activation / package / public writer |
| 迁移分类 | `部分直接迁移 + 全新组装`；复用 accepted Function/Session/Model owners，不新增 vendor copy |

## 1. 功能与目标

内部 Runtime 向一个 Function source 提交 exact Function ref、Session ref、Model call ids、typed JSON input 与 idempotency key。source 冻结 exact Function/Contract/attachment/model facts，只执行一次 Model call，按 frozen output Contract 校验同一 ResultResource，并返回 typed value 及可追查的 Function/Model refs、receipt digests。response loss 或重启后只能恢复同一命令；dispatch 不确定时只能对账，不能自动重发。

控制顺序固定为：Function 先 `prepare` 取得 owner-confirmed Operation/Attempt 与 resolution facts，仅在 `prepareAttempt` 首次 `applied` 后调用 PromptBuilder 一次，再 `resume` 绑定 messages；builder 失败走同一 pair 的 generic `abandon`。Function 不调用 legacy `M2ModelCallSourceV1.start`。

非目标：不增加 public/package export、composition、Provider/Host/Session/Model 状态机、Function planner/Agent loop、fallback retry、Tool execution、产品 entity 或 UI；不修改 legacy `run-function.ts`、既有 prepare DAG、05-022/05-023/03-037 accepted owner；不实现 01-026；不宣称 `composed/public/consumer_proven`。

## 2. 必要背景与系统边界

本切片属于 ITEM-05 Function module source。owner 是 Function；durable `model_call` Operation/Attempt、resolution、Provider、Usage 归 Model；ResultResource 归 Session；Clock 归 Kernel `ClockPort`；01-026 仍是唯一 trusted construction。

`BLOCK-05-021-MODEL-CONTEXT-01` 已关闭：accepted `M2ModelCallSourceV1` exact methods 为 `start,prepare,resume,abandon`。Function 只消费后三个。`start` 仍存在且仍要求 `messages`，021 不得调用、转调或探测。

禁止的伪解法：伪造 Operation/Attempt/ref/digest；在 Function 复制 Model resolution/Application；session-scope 预解析后假定等于 later operation-scope 结果；先以空 messages 调 `start`；调用两次 Model execute；`unknown`/`any` cast、optional probing、shim、deep import Model Application；新建第二 ProductFunction Operation/Attempt 或 idempotency ledger；改 public/Host/schema/row。

允许依赖：Function core 既有 catalog/compiler/schema/attachment owner；Kernel ExactRef/canonical JSON/SHA-256/`ClockPort`；Function adapter 从 `model/core/index.ts` 消费下表 named declarations；Session 仅 structurally 消费 `inspectResultResource`。Function core（domain/application/ports/index）Model import = 0。

## 3. 架构位置与调用链

```text
01-026 构造 actual Function/Contract repositories、attachment lifecycles、
        M2SessionSourceV1、createM2ModelCallSourceV1、ClockPort
→ object inject createM2ProductFunctionSourceV1
→ run(M2ProductFunctionRunInputV1)
   → functions.get / compileProductFunctionDefinitionV1
   → contracts.get ×2 / compileContractDefinitionV1
   → validateJsonValueV1(input)
   → promptBuilders.resolveUseLease / validators.resolveUseLease
   → model.prepare (no messages)
      → only prepareAttempt disposition=applied: builder once
      → model.resume(continuation, messages) | model.abandon(disposition)
   → session.inspectResultResource + bounded range read
   → parseAndValidateJsonValueV1 / optional semantic validator
→ M2ProductFunctionTerminalV1
```

Function adapter 是 `prepare/resume/abandon` 与 `computeCapabilityRequirementDigest` 的唯一 Function 侧 Model index consumer。Model production 对 Function specifier 保持 0。

## 4. 技术逻辑

Factory 对 root 做 closed own-data 校验，捕获每个 dependency method 与 original receiver 一次；运行期不重读 raw root。`run` 把 caller 当 unknown 做 closed decode。随后按 §5 固定控制顺序投影 Function definition → Model prepared input，只在 owner-confirmed fresh claim 上调用 builder，再用同一 opaque continuation `resume` 或 `abandon`。

Function 不拥有 Session row、Model resolution/Operation/Attempt/Provider/Usage/Host facts，也不生成 attemptId。deadline 只比较 Kernel monotonic clock，不做整数舍入；timeout/cancel 之后的 late fulfillment 丢弃。

## 5. Contract

### CTR-ITEM-05-178

**Surface：** source-internal `createM2ProductFunctionSourceV1`、`M2ProductFunctionSourceV1`、`M2ProductFunctionFactoryDependenciesV1`、`M2ProductFunctionRunInputV1<TInput>`、`M2ProductFunctionTerminalV1<TOutput>`、`M2ProductFunctionEvidenceV1` 及 failure/stage family。定义在 `function/core/{domain,application,ports}/m2-function.ts`，经 `function/core/index.ts` exact named 投影；生产 factory 在 `function/adapters/m2-function-source.ts`。不进入 public/package/API Report。

**输入 / 输出：** `run` required keys 恰为 `schemaVersion,sessionRef,functionRef,modelOperationId,modelAttemptId,input,idempotencyKey`，optional 恰为 `signal`。caller 不提交 deadline/fingerprint、Model resolution、foreign refs/receipts、Port、Host 或 secret。success `completed` exact keys 为 `schemaVersion,kind,value,evidence,outputValidationReceiptDigest,receiptDigest`。`failed` exact required keys 为 `schemaVersion,kind,code,issueRefs,receiptDigest`，`evidence` 仅 post-prepare 出现。`cancelled` required `schemaVersion,kind,code,receiptDigest`；`reconciliation_required` required `schemaVersion,kind,stage,receiptDigest`。只有 schema+semantic 均 valid 后可出现 typed `value`。

**稳定错误：** 只用 existing `ContractFunctionError.code` 闭集。完整 dependency→terminal matrix 见 §5.4；不得把未列 owner code 折进 `FUNCTION_NOT_EXECUTABLE` 兜底。Model 精确 code 在需要映射时写入 `issueRefs[0].code`。安全 terminal 不得含 raw error/body/prompt/stack/URL/header/absolute path/secret。

**Mock / 消费方：** focused production/recovery tests 必须装配 actual Model `createM2ModelCallSourceV1` prepared-call graph、actual Session Memory owner 与 actual Function repositories/attachment lifecycles。手写 fake terminal 只可作 negative unit double，不能作为主集成证据。真实后继消费者为 `WO-ITEM-01-026`。Mock 不证明 Host secret、TLS、DNS/SSRF 或 OS sandbox。

**版本：** design revision `4`；internal V1。public/Port/wire/05-022/05-023/03-037 均不变。改变 factory keys、Model Pick、投影表、failure matrix、evidence variant 或控制顺序必须先修订 CTR-178 与本 WO。

### 5.1 factory 与 Model Pick

`createM2ProductFunctionSourceV1` root exact own-data keys 恰为：

```text
schemaVersion, functions, contracts, promptBuilders, validators, session, model, clock
```

`schemaVersion` 必须为 `1`。其余七键均为 object，factory 只捕获下列 method + original receiver：

| root key | captured methods | 类型来源 |
|---|---|---|
| `functions` | `get` | `Pick<ProductFunctionRepositoryPortV1,"get">` |
| `contracts` | `get` | `Pick<ContractRepositoryPortV1,"get">` |
| `promptBuilders` | `resolveUseLease` | `Pick<PromptBuilderAttachmentLifecycleV1,"resolveUseLease">` |
| `validators` | `resolveUseLease` | `Pick<ValidatorAttachmentLifecycleV1,"resolveUseLease">` |
| `session` | `inspectResultResource` | structural `Pick<M2SessionSourceV1,"inspectResultResource">`；Function core 不 import Session module |
| `model` | `prepare`, `resume`, `abandon` | `Pick<M2ModelCallSourceV1,"prepare" \| "resume" \| "abandon">` |
| `clock` | `now` | Kernel `ClockPort` |

禁止捕获或调用 `model.start`。root extra/missing/symbol/accessor/non-function 在任何 I/O 前 factory 失败，code `FUNCTION_NOT_EXECUTABLE` / `never` / `recompose_runtime`。Function adapter 允许从 `model/core/index.ts` 只 named import：

```text
type M2ModelCallSourceV1, M2ModelCallPreparedInputV1, M2ModelCallPrepareResultV1,
     M2ModelCallResumeInputV1, M2ModelCallAbandonInputV1, M2ModelCallAbandonDispositionV1,
     M2ModelCallPreparedContextV1, M2ModelCallPreparedContinuationV1,
     M2ModelCallTerminalV1, M2ModelCallFailureCodeV1, M2ModelCallReconciliationStageV1,
     ModelCapabilityRequirementV1, ResolveModelSelectionV1, ModelResolutionSource,
     ModelCallOptionsV1, ModelCallTimeoutsValueV1
value computeCapabilityRequirementDigest
```

禁止 import `createM2ModelCallSourceV1`、`M2ModelCallStartInputV1` 作为调用入口、Model Application/adapters、`function/public`。`01-026` 才构造两侧 production objects。

`M2ProductFunctionSourceV1` exact method set 只有 `run`。

### 5.2 投影表（Function definition → Model prepare）

caller/command fingerprints 与 prepared input 在首次 Model 调用前由 Function owner 派生。`frozenTools` 对本 M2 profile **omit**。`signal` 透传真实 `AbortSignal`，不入任何 digest。

**selection**

| definition.modelSelection | Model `selection` |
|---|---|
| `{kind:"exact", modelRef}` | `{kind:"exact", modelRef}` 同 ref |
| `{kind:"purpose", purpose, requirementsFingerprint}` | `{kind:"purpose", purpose}`；**删除** `requirementsFingerprint` |

purpose 在 `prepare` 前证明 `computeCapabilityRequirementDigest(requiredCapabilities) === definition.modelSelection.requirementsFingerprint`。exact 也把同一 digest 绑定 caller/prepared command，但不把 digest 写入 Model selection。

**requiredCapabilities**（唯一 profile，closed）

```text
schemaVersion=1
input=["text"]
toolCalls=false
nativeStructuredOutput=(definition.structuredMode.kind==="native_required")
reasoning="none"
options={ seed:false, toolChoice:"none", parallelToolCalls:false }
minOutputTokens = definition.budget.maxOutputTokens   // present 则两处同一整数；absent 则两处都 omit
minInputTokens omit
```

canonical preimage 即 Model `canonicalRequirementJson`；digest tag 为 Model owner `prologue-model-capability-requirement-v1\0`。Function 不得自写第二份 canonicalizer。

**options**

| source | Model `options` |
|---|---|
| `budget.maxOutputTokens` present | exact copy `maxOutputTokens` |
| `budget.maxOutputTokens` absent | omit |
| prompt policy | `toolChoice={kind:"none"}` required |
| prompt policy | `parallelToolCalls=false` required |
| 其他 option 键 | omit |

不得把 budget 值只放 capability 而漏掉 option。

**structuredMode** 逐字 copy definition。`timeouts` 固定：

```text
connectMs = idleMs = totalMs = definition.timeouts.modelTotalMs
```

不 clamp、不猜默认、不从 remaining deadline 改写。因 Model connect 上限 120000ms，本 profile 只接受 `modelTotalMs ∈ [100, 120000]`；definition 允许但越界的值在任何 Model/Session 调用前失败（§5.4）。`operationTotalMs` 只控制 Function 组合 deadline/AbortSignal，不进入这三个字段。

**budget.maxCostMicros** present：Model prepare 前 fail-closed，dispatch=0。absent 才允许本 profile 继续。不得静默丢弃或要求 03-037 实现 budget。

**callerInputFingerprint** Function-owned。domain tag exact `prologue-m2-product-function-caller-input-v1\0`。canonical preimage 顺序：

```text
schemaVersion=1, sessionRef, functionRef, modelOperationId,
canonical input, idempotencyKey
```

明确排除 `modelAttemptId` 与 `signal`，以便同一 Operation 跨 retry 稳定。`attemptId` 仍是 `run` 与 Model `prepare` 的 required caller 字段。

**messagesFingerprint** tag `prologue-m2-product-function-messages-v1\0`，preimage 为 builder 输出 owned messages copy；写入 abandon `reasonDigest` 相关 receipt，不作为 Model prepared command 的一部分。

**idempotencyKey / ids**：Function 把 caller `idempotencyKey`、`modelOperationId`、`modelAttemptId`、`sessionRef` 原样交给 Model prepare。same key/same canonical command 复用 Model 唯一 ledger；different session/function/operationId/input/projection 冲突稳定 `IDEMPOTENCY_CONFLICT`。fresh retry 只更换 `modelAttemptId`。

### 5.3 evidence、receipt、Clock

Evidence 是 closed union，`kind` 为 discriminant：

1. **omit**（pre-prepare）：failed/cancelled/reconciliation 对象不出现 `evidence` 键。
2. `pair_without_resolution`：`kind,functionRef,inputContractRef,outputContractRef,modelOperationRef,modelAttemptRef,resultResourceRefs:[],usageReceiptRefs:[],preparedCommandFingerprint,callerInputFingerprint,modelCode,terminalFingerprint`。用于 `terminal_without_context` 与 `retry_required_without_context`。
3. `partial_prepared`：`kind,functionRef,inputContractRef,outputContractRef,modelOperationRef,modelAttemptRef,resultResourceRefs:[],usageReceiptRefs:[],modelRef,source,resolutionReceiptDigest,preparedCommandFingerprint,callerInputFingerprint`，abandon 后另含 `dispositionDigest`。用于 prepare `ready` 之后、Model execute 之前的 builder 失败。
4. `full_model_terminal`：`kind,functionRef,inputContractRef,outputContractRef,modelOperationRef,modelAttemptRef,resultResourceRefs,usageReceiptRefs,modelReceiptDigest,modelRef,source,resolutionReceiptDigest`。`completed` 两数组各为 exact singleton。Model `failed|cancelled` 拷贝其数组（可空）。semantic/schema invalid 发生在 Model `completed` 之后时保留 full。

`completed` 对外 evidence 字段仍投影为 CTR 已公布的八项 plus 内部 `kind="full_model_terminal"`；typed `value` 不进 receipt。

Function receipt digest tag `prologue-m2-product-function-receipt-v1\0`。preimage 顺序：`schemaVersion, kind, final code|stage|null, evidence variant or null, bounded issueRefs, related validation/attachment/claim/bind/disposition digest`。不含 typed value/body/prompt/secret。

Clock：`clock.now()` 读取 `monotonicMs`。`operationDeadline = startMonotonic + operationTotalMs`；builder/validator deadline 为 `min(remaining, builderMs|validatorMs)`。比较只用整数 ms，不 round remaining。timeout/cancel 后到达的 builder/validator/Model late fulfillment 丢弃。deadline evidence 只编码 monotonic 差值与 clockFingerprint，不编码 wall clock 作为权威。

Resource read：`inspectResultResource` 后 snapshot 必须 `state="published"`、`kind` 兼容 JSON、`sessionRef` 等于 caller；`producedByAttemptRef` 若 present 必须等于 Model attempt。按 snapshot `byteLength`、output Contract limit、Function `resultPolicy` 三重上限，连续 range 且每个 `length ≤ 4_194_304`。owned-copy 每个 chunk；最终长度与 whole-body SHA-256 必须等于 snapshot。随后才 `parseAndValidateJsonValueV1`。

### 5.4 failure matrix

`issueRefs` 最多 16 项 frozen `{code,path}`；无 issue 则 exact `[]`。warning 不导致失败。`evidence` 列：`omit` / `pair` / `partial` / `full`。

| # | 依赖事件 | Function `kind` | `code` | source→target | issueRefs | evidence | Model/Session |
|---|---|---|---|---|---|---|---|
| 1 | caller closed decode 失败 | failed | `FUNCTION_INPUT_INVALID` | keep | first illegal path | omit | 0/0 |
| 2 | Function get `FUNCTION_NOT_FOUND` | failed | `FUNCTION_NOT_FOUND` | keep | [] | omit | 0/0 |
| 3 | Function get stale/tombstone/revision | failed | `FUNCTION_REVISION_UNAVAILABLE` | keep | [] | omit | 0/0 |
| 4 | recompile/fingerprint/ref/id drift | failed | `FUNCTION_INVALID` | keep | compiler issues | omit | 0/0 |
| 5 | Contract get not found | failed | `CONTRACT_NOT_FOUND` | keep | [] | omit | 0/0 |
| 6 | Contract compile/direction/fingerprint | failed | `CONTRACT_INVALID` 或 `CONTRACT_MISMATCH` | keep owner | owner issues | omit | 0/0 |
| 7 | input schema/syntax invalid | failed | `FUNCTION_INPUT_INVALID` | keep | schema `{code,path}` | omit | 0/0 |
| 8 | Prompt lifecycle `FUNCTION_INVALID/PROMPT_BUILDER_MISSING/PROMPT_BUILDER_FINGERPRINT_MISMATCH/PROMPT_BUILDER_DUPLICATE/CONTRACT_MISMATCH` | failed | 同 owner | keep | owner issues | omit | 0/0 |
| 9 | Validator lifecycle `CONTRACT_INVALID/VALIDATOR_MISSING/VALIDATOR_FINGERPRINT_MISMATCH/VALIDATOR_DUPLICATE/CONTRACT_MISMATCH`（pre-prepare lease） | failed | 同 owner | keep | owner issues | omit | 0/0 |
| 10 | `modelTotalMs ∉ [100,120000]` | failed | `FUNCTION_NOT_EXECUTABLE` | definition timeout → existing unavailable | `[{code:"FUNCTION_TIMEOUT_INVALID",path:"/timeouts/modelTotalMs"}]` | omit | 0/0 |
| 11 | `budget.maxCostMicros` present | failed | `FUNCTION_NOT_EXECUTABLE` | no Model budget seam | `[{code:"FUNCTION_BUDGET_INVALID",path:"/budget/maxCostMicros"}]` | omit | 0/0 |
| 12 | purpose digest ≠ computed profile digest | failed | `FUNCTION_INVALID` | keep | `[{code:"FUNCTION_MODEL_SELECTION_INVALID",path:"/modelSelection/requirementsFingerprint"}]` | omit | 0/0 |
| 13 | pre-prepare abort | cancelled | `FUNCTION_CANCELLED` | keep | [] | omit | 0/0 |
| 14 | pre-prepare operation/builder deadline | cancelled | `FUNCTION_TIMEOUT` | keep | [] | omit | 0/0 |
| 15 | Model prepare `terminal_without_context` 八码 `MODEL_RESOLUTION_DENIED\|AMBIGUOUS\|MODEL_REF_STALE\|MODEL_CAPABILITY_MISMATCH\|IDEMPOTENCY_CONFLICT\|CREDENTIAL_NOT_FOUND\|ATTACHMENT_MISSING\|ATTACHMENT_MISMATCH` | failed | `IDEMPOTENCY_CONFLICT` 保持；`ATTACHMENT_*`→`ATTACHMENT_MISSING`；其余 `MODEL_RESOLUTION_FAILED` | Model code 进 issueRefs | `[{code:<Model code>,path:"/model"}]`；IDEMPOTENCY 可 `[]` | pair | prepare only；Validator/038 consumer=0 |
| 16 | Model prepare `retry_required_without_context` `REAUTH_REQUIRED\|CREDENTIAL_UNAVAILABLE` | failed | `RETRY_NOT_SAFE` | inspect flags already on Model result；Function 不读 hidden Operation fields | `[{code:<Model code>,path:"/model"}]` | pair | builder=0；same attempt replay 不得重新 resolve |
| 17 | Model prepare `reconciliation_required` | reconciliation_required | n/a | keep | [] | pair 若 refs present 否则 omit | Validator=0 |
| 18 | Model prepare `ready` 后 builder throw/reject | failed | `PROMPT_BUILDER_THREW` | keep after `abandon(input_source_failed)` | [] | partial + dispositionDigest | settle=0 |
| 19 | builder output invalid | failed | `PROMPT_OUTPUT_INVALID` | keep after `abandon(input_source_invalid)` | bounded prompt issues if safe else [] | partial + dispositionDigest | settle=0 |
| 20 | builder abort | cancelled | `FUNCTION_CANCELLED` | keep after `abandon(input_source_cancelled)` | [] | partial + dispositionDigest | cancel path |
| 21 | builder deadline | cancelled | `PROMPT_BUILDER_TIMEOUT` | keep after `abandon(input_source_timed_out)` | [] | partial + dispositionDigest | cancel path |
| 22 | Model resume `failed` resolution-family 同 #15 | failed | 同 #15 | 同 #15 | 同 #15 | full if context else pair | 不读 Resource |
| 23 | Model resume `failed` `MODEL_INPUT_*\|MODEL_OPTION_UNSUPPORTED\|MODEL_TOOL_*\|NETWORK_*\|PROVIDER_ERROR\|OUTPUT_VALIDATION_FAILED\|USAGE_UNAVAILABLE` | failed | `FUNCTION_NOT_EXECUTABLE` | existing execution-unavailable；**不是**漏列兜底，每码显式映射 | `[{code:<Model code>,path:"/model"}]` | full if context else pair | 不读 Resource；`OUTPUT_VALIDATION_FAILED` 不升为 `FUNCTION_OUTPUT_INVALID`（那是 Function 在 Model completed 之后的 schema/semantic） |
| 24 | Model resume `cancelled` `MODEL_CANCELLED` | cancelled | `FUNCTION_CANCELLED` | keep | [] | full/pair | 不跑 validator |
| 25 | Model resume `cancelled` `MODEL_TIMEOUT` | cancelled | `FUNCTION_TIMEOUT` | keep | [] | full/pair | 不跑 validator |
| 26 | Model resume `reconciliation_required` | reconciliation_required | n/a | stage 透传 Model stage 到 Function `model_<stage>` 或 generic `model_call` | [] | pair/full inspect refs 不伪造 | 不自动 retry |
| 27 | Resource inspect/read truncated/overrun/gap/digest/session/attempt/kind drift | reconciliation_required | n/a | `stage="result_resource"` | [] | full Model completed evidence 若已有 | 不 execute |
| 28 | JSON syntax/schema invalid after Model completed | failed | `FUNCTION_OUTPUT_INVALID` | keep | schema `{code,path}` ≤16 | full | validator=0 |
| 29 | semantic validator throw/reject | failed | `VALIDATOR_THREW` | keep | [] | full | once |
| 30 | semantic validator deadline | cancelled | `VALIDATOR_TIMEOUT` | keep | [] | full | once |
| 31 | semantic error issues | failed | `FUNCTION_OUTPUT_INVALID` | keep | error `{code,path}` ≤16 | full | warning ignored |
| 32 | Model prepare/resume 抛 `MODEL_INPUT_INVALID` 等 coded owner error 且尚无 pair | failed | `FUNCTION_INPUT_INVALID` 或 `MODEL_RESOLUTION_FAILED` | 有 pair 走 #15/23；无 pair 且 input 类 → `FUNCTION_INPUT_INVALID` | Model code in issueRefs | omit or pair | |
| 33 | unknown/malformed Model result or uncoded throw after pair | reconciliation_required | n/a | keep | [] | pair if refs else omit | 038/Validator/builder/dispatch 不补调 |

builder invocation 确定失败只能先通过 Model generic preparation disposition/digest 关闭 same pair；Model 不得持有 Function 业务码。`PROMPT_BUILDER_TIMEOUT` 是 existing ContractFunctionError，保留 exact code 而不是折成 `FUNCTION_TIMEOUT`，以便与 pre-prepare operation timeout 区分。

Function reconciliation `stage` closed：`caller_decode|function_catalog|contract_catalog|input_validation|attachment_lease|model_prepare|prompt_builder|model_resume|result_resource|output_validation|semantic_validator|model_call`。

### 5.5 控制顺序

```text
pre-I/O caller decode
→ exact Function get + recompile
→ exact input/output Contract get + recompile
→ input schema validate
→ builder/validator lease freeze
→ profile/timeout/budget gates (#10–12)
→ model.prepare
→ only owner-confirmed prepareAttempt applied: builder exactly once
→ resume(messages) | abandon(disposition)
→ Model completed: Session inspect/read
→ parseAndValidateJsonValueV1
→ optional semantic validator once
→ Function terminal
```

`replayed|no_change`、restart 或不确定 claim **不得**调用 builder。same-key 重启若 prepare 直接返回 resolution-bearing `terminal.completed`，builder=0，Function 从 Resource 重读并重校验。`retry_required_without_context` 不得重跑 builder；caller 必须换 fresh `modelAttemptId`。

## 6. 行为与边界

- 实现 allowlist 恰为：

```text
packages/sdk/src/function/core/domain/m2-function.ts
packages/sdk/src/function/core/application/m2-function.ts
packages/sdk/src/function/core/ports/m2-function.ts
packages/sdk/src/function/core/index.ts
packages/sdk/src/function/adapters/m2-function-source.ts
packages/sdk/test/item-05/m2-function-production.test.ts
packages/sdk/test/item-05/m2-function-recovery.test.ts
packages/sdk/test/item-05/function-core-boundary.test.ts
```

前两份 M2 test 目前不存在，由本 WO writer 创建。`function-core-boundary.test.ts` 只登记新 core 三文件 + adapter、index named exports、Function core→Model=0、adapter→`model/core/index.js` 从 1 条增加到 **2** 条（既有 wire validator + 本 adapter）、new source singleton SCC、public 零投影；不得放宽 05-022 tiny-adapter predicate。

- Function core 禁止 import `model/*`、`session/adapters|public`、`function/public|testing|composition`、Host。adapter 除上表 Model index names 外，Session 只 structural capture。
- 不得修改 Model/Session/Admin/public/package/API/05-022/05-023/03-037 source。
- 禁止 `any`、double cast、`@ts-ignore`、dynamic import/require、第二 ledger/compiler/validator/resource owner。
- Module Kit 只到 `internal_implemented`。

## 7. 验收

风险 A。实现前本页已 `ready/ready`；实现后须 fresh scoped A 级 implementation review，Blocker/P1=`0/0`。

必须覆盖：

- happy path：actual Model production prepared-call、actual Session Memory owner、actual Function repositories/lifecycles；
- 只有 existing `prepareAttempt` 首次 owner-confirmed `applied` 才 fresh continuation；五窗口（prepare 回包丢失、callback 中 crash、callback 返回后 resume/bind 前 crash、resume/bind 回包丢失、两并发 claim）builder 全局 ≤1、owner binding 前 dispatch=0、same terminal/reconciliation 可 same key 重放；`replayed/no_change` 从不授权 builder；
- projection：text/no-tools/no-reasoning、native-required boolean、purpose digest 等式、option+minOutputTokens、`connect=idle=total=modelTotalMs`、`100/120000` 边界、maxCostMicros present fail-closed；
- failure matrix #1–33 与 abandon 四 disposition；prepared proof fixture 不含 hidden `retryEligible/final`；`terminal_without_context` 无这两键；`retry_required_without_context` 只拷贝可见 true/false；
- Model completed 及 restart 的 resolution-bearing replay：先用 Operation terminal kind/code/fingerprint 闸门，再从 038 historical exact context 取 `operationRef/attemptRef/modelRef/source/resolutionReceiptDigest` 给 semantic Validator；current catalog drift 重建原 context，absent/corrupt → reconciliation；
- 八个 final code、两个 retry code、same attempt replay、fresh attempt successor、64 上限/concurrency/stale/response loss；resolution unknown 保持 reconciliation；
- hostile pre-I/O、snapshot/compiler/attachment drift、Resource 0/limit/多 range/digest/attempt/session、invalid UTF-8/JSON/schema/semantic、body leakage；
- receiver capture、dependency exact keys/order/count、Model/Session deep import=0、Model→Function=0、public/API diff=0；
- 05-022 accepted strict regression。05-022 source literal 必须指 `packages/sdk/src/app-data/adapters/secure-record-commit-service.ts`。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-05/m2-function-production.test.ts packages/sdk/test/item-05/m2-function-recovery.test.ts packages/sdk/test/item-05/function-core-boundary.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-05
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest packages/sdk/src/function/adapters/m2-function-source.ts packages/sdk/src/app-data/adapters/secure-record-commit-service.ts
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

RC / clean-installed package Gate 使用 fresh scratch，locator 字段必须为 actual `rcCandidateLocatorRef`：

```bash
PROLOGUE_05_021_RC_ROOT="$(realpath "$(mktemp -d "${TMPDIR:-/tmp}/prologue-item05-021.XXXXXX")")"
PROLOGUE_05_021_RC_OUT="$(node scripts/build-sdk-rc.mjs --scratch "$PROLOGUE_05_021_RC_ROOT" --build-id item-05-021)"
PROLOGUE_05_021_RC_LOCATOR="$(node -e 'process.stdout.write(JSON.parse(process.argv[1]).rcCandidateLocatorRef)' "$PROLOGUE_05_021_RC_OUT")"
node scripts/test-clean-consumer.mjs --candidate-root "$PROLOGUE_05_021_RC_ROOT" --candidate-build-id item-05-021 --candidate-locator-ref "$PROLOGUE_05_021_RC_LOCATOR"
node -e 'require("node:fs").rmSync(process.argv[1], {recursive:true,force:true})' "$PROLOGUE_05_021_RC_ROOT"
unset PROLOGUE_05_021_RC_ROOT PROLOGUE_05_021_RC_OUT PROLOGUE_05_021_RC_LOCATOR
```

DoD：allowlist 外 diff=0；上列命令全绿；public/API=0；Function core→Model=0；adapter 不调用 `start`；fresh implementation review Blocker/P1=`0/0` 后协调者才标 `done/accepted`。01-026 前 clean-installed capability 仍 unavailable。

## 8. 失败与恢复

prepared 后任何 cancel/timeout/response loss 由 Model prepared-call Contract 决定，Function 不得猜测 pair 状态或自动重 dispatch。same attempt 的 retry_required 重入必须得到同一 `RETRY_NOT_SAFE` 且 builder=0。fail/abandon/resume 回包丢失只能 same-key replay 或 reconciliation。

若实现发现 actual `prepare/resume/abandon` keys 与本页不符、需要 public/Host/schema/Model/Session 改动、或 05-022 regression 失败，立即把执行状态改回 `blocked` 并回到 Contract，不加 shim。

## 9. 开工顺序

1. 复核 `WO-ITEM-03-037` 仍为 `done/accepted` at `8c8d02c4`，本页 factory/Pick/matrix 与 actual `model/core/index.ts` 无漂移。漂移则不开工。
2. 先写 Domain 投影/fingerprint/matrix 纯函数与 Ports 类型，再写 Application 控制顺序，最后 adapter factory 捕获 Model Pick/`computeCapabilityRequirementDigest`/Clock/Session。
3. 创建 production + recovery tests：happy 必须走 actual Model source，不得用 fake completed 冒充主证据。
4. 扩展 `function-core-boundary.test.ts` 登记新 source/adapter 与第二条 `model/core/index.js` import。
5. 依次跑 §7 命令；失败只在 allowlist 内修。
6. fresh scoped A 级 implementation review 清零 Blocker/P1 后，协调者同步 `done/accepted` 并交给 `WO-ITEM-01-026`。
