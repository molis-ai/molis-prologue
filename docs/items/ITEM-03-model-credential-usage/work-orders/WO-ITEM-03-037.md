# WO-ITEM-03-037 Model prepared-call internal seam

> `WO-ITEM-05-021` 的 Model owner correction。在同一 `M2ModelCallSourceV1` 上增加 message-independent prepare、single-consumer resume与generic abandon，并消费04-034 retry owner及03-038 historical resolution replay；不建立第二source、pair、ledger、prompt row或消息状态机。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-03` / `ACT-ITEM-03-037` / `CTR-ITEM-03-093` / `BEH-ITEM-03-057` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/2` |
| 执行门 | `WO-ITEM-03-038`与`WO-ITEM-04-034`均`done/accepted`；actual-export preflight match；fresh scoped A级Contract review=`ACCEPT 0/0/0` |
| 优先级 / Milestone / 风险 | `P0` / `M2` / `A`：Operation identity、retry、resolution replay、并发、恢复、dispatch fence |
| 前置 | `WO-ITEM-03-029`、`WO-ITEM-04-033`、`WO-ITEM-05-023`、`WO-ITEM-03-038`、`WO-ITEM-04-034`均accepted |
| 后继 DAG | `04-034 + 03-038 → 03-037 → 05-021 → 01-026`；`06-018 → 03-038`且06/04可并行 |
| 迁移分类 / 完成等级 | `全新组装`，vendor copy=`0` / Model Module Kit=`internal_implemented`；public/composition仍unavailable |

## 1. 功能与目标

Product Function可在PromptBuilder前取得同一Model Operation/Attempt与exact resolution facts；只有owner-confirmed fresh Attempt可授权一次process-local builder continuation。retryable credential failure保留Operation running并要求caller提供fresh attemptId；final pre-resolution failure稳定terminalize但不伪造resolution context。builder成功后同一opaque continuation才继续03-029 downstream；builder失败则以Model-neutral durable disposition结束same pair。response loss、restart与并发均不能重复builder或在owner binding前dispatch。

保留：03-029 `start(input)` DTO、full-input fingerprint、calls、terminal与replay逐字不变；legacy start不转调prepared path。改变：同一source新增internal `prepare/resume/abandon`。非目标：不改public/package/API Report、composition、Function、Session source、Host/Rust、Provider、schema、budget enforcement或owner state machine；不新增Function业务码、prompt artifact、row/table/column/cache/ledger。01-026仍是唯一actual composition/injection owner。

## 2. 必要背景与系统边界

直接前置 03-029、04-033、05-023、03-038、04-034 均 accepted。本切片只在 Model call source 上增加 prepare/resume/abandon，消费既有 Operation fail/retry inspect 与 Model replayByKey。public/composition 仍 unavailable。

## 3. 架构位置与调用链

```text
Product Function
→ M2ModelCallSourceV1.prepare
   → operations.prepare / replayTerminal / inspectRetryableAttemptFailure / prepareAttempt / failAttemptPreparation
   → resolution.resolve | replayByKey
→ resume(continuation) → prepareUse → modelInput.resolve → 03-029 downstream
→ abandon(continuation) → failAttemptPreparation(final) | cancel
```

## 4. 技术逻辑

closed validation 后按 §5 固定控制顺序选择 fresh / same-retry / retry-successor / ongoing。只有 owner-confirmed fresh Attempt 才 resolve 并 mint continuation。retryable 走 inspect 显式 flags；final pre-resolution 走 failAttemptPreparation(final=true) 且 terminal proof 不投影 retryEligible/final。

## 5. Contract

### CTR-ITEM-03-093

**Surface：** `M2ModelCallSourceV1.prepare/resume/abandon` 与 `model/core/index.ts` named declarations；Model-owned `M2OperationSourceV1` 投影 `failAttemptPreparation`/`inspectRetryableAttemptFailure`；factory `resolution.replayByKey`。不进入 public/package/API Report。

**输入 / 输出：** prepared input/context/continuation 与 closed prepare result union 见下文 §2.1；resume/abandon 见 §2.4/§2.5。

**稳定错误：** 沿用 Operation `OPERATION_INVALID|NOT_FOUND|ATTEMPT_NOT_FOUND|REVISION_CONFLICT|INVALID_TRANSITION|IDEMPOTENCY_CONFLICT|RECONCILIATION_REQUIRED|STORAGE_CORRUPT` 与 Model resolution closed codes；不得新增 Function 业务码。

**Mock / 消费方：** focused Model call source tests 与 `FX` prepared-seam fixture；真实消费者为 `WO-ITEM-05-021`。Mock 必须与 Operation/Model owner Contract 同构，不得伪造 retry authorization 或 historical resolve proof。

**版本：** design revision `3`；prepared command fingerprint v2；prepared terminal proof v1。stored Operation schema/fact kind 不升版。

### 2.1 command、keys、context与continuation

`M2ModelCallSourceV1` exact method set扩为`start,prepare,resume,abandon`；factory仍返回同一frozen object。新增declarations仅从`model/core/index.ts` named export，不进入public/package。

`M2ModelCallPreparedInputV1` required keys恰为`schemaVersion,sessionRef,operationId,attemptId,selection,requiredCapabilities,options,structuredMode,timeouts,idempotencyKey,callerInputFingerprint`；optional恰为`frozenTools,signal`。它是start input删除messages后增加caller-owned canonical fingerprint。所有nested values在首次dependency前closed copy/freeze；signal验证为真实`AbortSignal`但不入digest。

`preparedCommandFingerprint`升级v2，domain tag exact为`prologue-m2-model-prepared-command-v2\0`；canonical preimage按顺序包含：

```text
schemaVersion, sessionRef, operationId, selection, requiredCapabilities,
options, structuredMode, timeouts, base idempotencyKey,
callerInputFingerprint, frozenTools|null
```

它明确排除`attemptId`和signal，因此同一Operation跨retry稳定；`attemptId`仍是每次prepare的required caller input，Model不生成。legacy start继续旧full-input tag。legacy与prepared复用same IDs/key因fingerprint family不同稳定conflict。

Operation keys全部domain-separated：`operations.prepare`使用base key且key preimage中的`attemptId=null`；`prepareAttempt`、`failAttemptPreparation`、`settleAttempt`、`cancel`各使用method-specific tag + base key + actual attemptId。所有Attempt（含retry successor）的Resolution调用都复用同一base resolution idempotency key，不把attemptId加入resolution key。

`M2ModelCallPreparedContextV1` exact keys仍为`schemaVersion,operationRef,attemptRef,modelRef,source,resolutionReceiptDigest,preparedCommandFingerprint,callerInputFingerprint`，且只允许resolution-bearing branch；context不得optional。opaque continuation visible own keys恰为`schemaVersion`，private brand + source-local WeakMap绑定original source receiver、runtime binding、prepared command、context与original resolution receipt；copy/clone/Proxy/cast/cross-source/cross-runtime均fail closed。

`M2ModelCallPrepareResultV1` closed union为：

```text
ready { context, continuation }
terminal { context, terminal }
abandoned { context, disposition, dispositionDigest }
terminal_without_context { operationRef, attemptRef, code,
  terminalFingerprint }
retry_required_without_context { operationRef, attemptRef, code,
  terminalFingerprint, retryEligible:true, final:false }
reconciliation_required { operationRef, attemptRef|null, stage, receiptDigest }
```

每个branch另含`schemaVersion:1,kind`且closed/frozen。前三支context required；后三支禁止context/continuation。`terminal_without_context`不投影`retryEligible/final`；`retry_required_without_context`的true/false来自inspect显式字段。

### 2.2 executable prepare与retry control

closed validation后，控制顺序固定为：

```text
operations.prepare
→ replayTerminal（若Operation terminal，走§2.4 proof）
→ inspectRetryableAttemptFailure（若Operation仍running）
→ choose fresh / same-retry / retry-successor / ongoing-attempt
→ prepareAttempt或existing authority recovery
→ only newly owner-confirmed Attempt: resolution.resolve(base resolution key)
```

逐态规则：

1. **fresh Operation、无Attempt**：以caller attemptId调用`prepareAttempt`。只有owner receipt=`applied`且本次可确认fresh claim，才调用operation-scoped `resolution.resolve`；成功后mint一次continuation。
2. **same retryable Attempt、same attemptId**：04-034 inspect返回owner fact后逐字投影same `retry_required_without_context`；不再resolve、不mint continuation/builder authority。
3. **retryable Attempt、fresh attemptId**：Model从fresh owner facts计算canonical `safeRetryFingerprint`：`[preparedCommandFingerprint,currentOperationRef,priorAttemptRef,priorTerminalFingerprint,priorErrorCode,nextAttemptId]`，使用独立domain tag并交existing `prepareAttempt({operationRef:currentOperationRef,attemptId:nextAttemptId,safeRetryFingerprint,...})`创建next ordinal。04只closed投影这些consumer inputs；aggregate只要求fingerprint present并绑定new prepare command，不直接重算或比较prior fingerprint。success后只有new Attempt调用一次same base-key `resolution.resolve`。caller必须明确提供fresh attemptId。
4. **active/ongoing Attempt或claim response loss**：只能terminal replay、retry inspect或03-029 existing durable authority recovery；`replayed|no_change`不自行mint新builder authority、不重新resolve。owner不能证明fresh claim或existing downstream binding时返回reconciliation，builder=0。
5. **第65个Attempt、concurrent successor、stale operationRef或stale prior fact**：沿04-034/03-029 accepted Operation error/reconciliation fail closed；无new Attempt、resolve、builder或dispatch。两个fresh retry IDs并发最多一个CAS winner；loser重读owner，若winner已成为current Attempt则只能ongoing/reconciliation，不能创建平行ordinal。

resolution deterministic failure必须消费04-034 `failAttemptPreparation`：

- final exact 8-code set：`MODEL_RESOLUTION_DENIED|MODEL_RESOLUTION_AMBIGUOUS|MODEL_REF_STALE|MODEL_CAPABILITY_MISMATCH|IDEMPOTENCY_CONFLICT|CREDENTIAL_NOT_FOUND|ATTACHMENT_MISSING|ATTACHMENT_MISMATCH`。调用`failAttemptPreparation(retryEligible=false,final=true,...)`，Operation/Attempt durable terminal，投影`terminal_without_context`。
- retry exact 2-code set：`REAUTH_REQUIRED|CREDENTIAL_UNAVAILABLE`。调用`failAttemptPreparation(retryEligible=true,final=false,...)`，Attempt failed但Operation running，投影`retry_required_without_context`。
- `MODEL_INPUT_INVALID|RECONCILIATION_REQUIRED`、throw、malformed或unknown result保持contextless reconciliation `stage="resolution"`，不得调用fail/settle/cancel；builder、historical replay、dispatch=0。

fail response loss后same attempt重入必须先由`inspectRetryableAttemptFailure`或terminal owner重证，返回same branch；不得再次resolve/authorize。retryable current credential后来恢复也必须由caller换fresh attemptId，新Attempt才经03-038 bundle-first ordinary resolve重新inspect credential。

### 2.3 unified prepared terminal proof

所有prepared terminal family统一domain tag exact为`prologue-m2-model-prepared-terminal-proof-v1\0`。proof canonical preimage只含fresh source可恢复facts：

```text
preparedCommandFingerprint, callerInputFingerprint,
stable sessionRef, operationId, attemptId,
resolutionBinding,
terminalBinding
```

禁止使用pre-settle exact operation/attempt revisions。`resolutionBinding`只能为`null`或exact tuple`[modelRef,source,resolutionReceiptDigest]`。Operation terminal的`terminalBinding`明确不含owner `terminalFingerprint`、`retryEligible`或`final`，也不得从hidden Operation state注入flags。closed variants只绑定fresh legacy DTO可见facts：completed含kind、terminalResult与result/usage refs/digests；failed含kind、errorCode、causeRef与result/usage refs/digests；cancelled含kind、reasonCode与result/usage refs/digests。projection `kind`本身证明Operation terminal。retryable非终态另以inspect-visible preparation-failure binding逐字包含`retryEligible=true,final=false`。

首次mutation从fresh DTO可见terminal facts及null/non-null resolutionBinding计算proof digest，并把该digest作为04 final failure调用的`terminalFingerprint`；调用仍显式传`retryEligible=false,final=true`，但这两个producer flags不进入proof。fresh Operation terminal replay只从legacy owner DTO实际可见kind/code/cause/reason/result/refs/digests重算，不重证hidden flags；fresh retry replay才从inspect projection逐字段重算含true/false的nonterminal preparation proof。随后与stored `terminalFingerprint` byte-equal比较。final pre-resolution failure使用null binding；resolution成功后的downstream terminal与generic abandon使用non-null binding。restart先试null proof，仅family可bearing且null不匹配时调用038一次恢复non-null binding。proof mismatch或bundle absent/conflict/corrupt/unavailable只reconciliation。

retryable Attempt不是Operation terminal：其`terminalFingerprint`使用同一domain proof、`resolutionBinding=null`及独立inspect-visible preparation-failure binding计算；`retryEligible=true,final=false`必须从04-034 `inspectRetryableAttemptFailure`显式读取并closed核对。它只能投影`retry_required_without_context`，不得调用038，也不得把legacy `replayTerminal`伪装成retry projection。

### 2.4 resume与durable message fence

`resume` required keys恰为`schemaVersion,continuation,context,callerInputFingerprint,messages`，optional仅signal。任何dependency前验证provenance/brand/runtime/source、single-consumption CAS、same context、caller fingerprint与prepared command，并用accepted `copyModelInputRequest`复制messages、计算intent digest；失败全部dependency/dispatch=0，并发仅一winner。

winner复用captured original resolution receipt，从`resolution.prepareUse → modelInput.resolve`继续03-029 downstream；不得再resolve Model、创建pair或改回legacy fingerprint。messages仅在03-029首个existing durable authority/network preparation relation明确绑定request body后成为owner-proven；之前crash/response loss只能reconciliation，不能重跑builder或新增prompt artifact。binding后复用existing `inspectBinding/recoverPrepared/terminal`；Host execute仍须owner-confirmed mark applied。

### 2.5 generic abandon

`abandon` required keys恰为`schemaVersion,continuation,context,callerInputFingerprint,disposition,reasonDigest`，无optional。neutral dispositions保持四类：`input_source_failed|input_source_invalid|input_source_cancelled|input_source_timed_out`；Model不接Function业务码/raw error。

failed两类禁止调用`settleAttempt`：分别以distinct internal code `MODEL_INPUT_SOURCE_FAILED`与`MODEL_INPUT_SOURCE_INVALID`调用04-034 `failAttemptPreparation(final=true,retryEligible=false,causeRef=reasonDigest)`。04 revision 2的causeRef为final-only optional：generic failed必须present；八个pre-resolution final code与两个retry code均absent。cancelled两类继续existing `cancel`，reasonCode exact为`m2-abandon:<disposition>:sha256:<64hex>`且不超过128 UTF-8 bytes。fresh replay以failed code+causeRef或cancelled reasonCode唯一恢复四类disposition，并用non-null resolutionBinding及不含stored fingerprint的terminal facts重算proof。

## 6. 行为与边界

必须table-drive五窗：prepare claim回包丢失、callback中crash、callback返回后resume/bind前crash、resume/bind回包丢失、两并发claim。每窗证明global builder≤1、dispatch=0直到owner binding、terminal/reconciliation可重放。另覆盖same/different messages/key/caller fingerprint、attemptId、selection/options/timeouts、revoked runtime、copied/cross-runtime/consumed handle、resume-vs-abandon、legacy start混用、64-attempt上限、same retry response loss、fresh retry并发/stale/current credential恢复。

exact calls按state冻结：fresh applied Attempt=`prepare/replayTerminal/inspectRetryable/prepareAttempt=1/1/1/1`且ordinary resolve=1；same retry Attempt=`prepare/replayTerminal/inspectRetryable=1/1/1`，prepareAttempt/resolve/038=0；fresh retry successor额外prepareAttempt=1且只有applied winner resolve=1；non-applied ongoing claim resolve/038=0；null-proof final/retry replay的038=0；non-null terminal proof最多038=1且所有current Resolution dependencies=0；resolution reconciliation的fail/settle/cancel/038=0；resume不再resolve。generic failed abandon=`failAttemptPreparation=1,settleAttempt=0,cancel=0`；generic cancelled abandon=`cancel=1,failAttemptPreparation=0,settleAttempt=0`；两者Model downstream/dispatch=0。

Function semantic Validator在completed与restart只消费non-null proof附带的exact context；`terminal_without_context`稳定映射final Model pre-resolution error，`retry_required_without_context`要求新attemptId且不运行builder/Validator，resolution reconciliation也不运行Validator。

### 6.1 Implementation allowlist

仅允许：

```text
packages/sdk/src/model/core/ports/model-call.ts
packages/sdk/src/model/core/application/call-model.ts
packages/sdk/src/model/core/index.ts
packages/sdk/src/model/adapters/m2-model-call-source.ts
packages/sdk/test/item-03/model-call-prepared-seam.test.ts
packages/sdk/test/item-03/model-call-production.test.ts
packages/sdk/test/item-03/model-call-operation-ref.test.ts
packages/sdk/test/item-03/model-call-prepared-authority-recovery.test.ts
packages/sdk/test/item-03/model-core-boundary.test.ts
packages/sdk/test/fixtures/item-03/model-call-prepared-seam.v1.json
```

禁止Function、Session source、Admin、Host/Rust、public/composition/API/governance与scanner exemption。04-034和03-038 owner必须先accepted；若actual Port不足或必须改Session/Host/schema/row，停止并保持blocked，不能加兼容owner或process cache。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-call-prepared-seam.test.ts packages/sdk/test/item-03/model-call-production.test.ts packages/sdk/test/item-03/model-call-operation-ref.test.ts packages/sdk/test/item-03/model-call-prepared-authority-recovery.test.ts packages/sdk/test/item-03/model-core-boundary.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03 --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check -- packages/sdk/src/model/core/ports/model-call.ts packages/sdk/src/model/core/application/call-model.ts packages/sdk/src/model/core/index.ts packages/sdk/src/model/adapters/m2-model-call-source.ts packages/sdk/test/item-03/model-call-prepared-seam.test.ts packages/sdk/test/item-03/model-call-production.test.ts packages/sdk/test/item-03/model-call-operation-ref.test.ts packages/sdk/test/item-03/model-call-prepared-authority-recovery.test.ts packages/sdk/test/item-03/model-core-boundary.test.ts packages/sdk/test/fixtures/item-03/model-call-prepared-seam.v1.json
```

Security、idempotency、concurrency、crash/recovery适用。Migration/rollback=`N/A`：无schema/public/composition，legacy start不变。Host真实安全=`N/A`：不改Host/dispatch owner。Performance：bounded closed decode，no scan/latest，same attempt不重复Resolution。

## 8. 失败与恢复

五窗 crash/response-loss 证明 global builder≤1、dispatch=0 直到 owner binding。uncertain/corrupt 只 reconciliation。第65 Attempt 与并发 successor fail closed。

## 9. 开工顺序

页首 `ready / ready`。十路径 allowlist 实现；不得改 Session/Function/Admin/public。gates 全绿且 implementation review Blocker/P1=`0/0` 后才 `done/accepted`。

## 10. 验收结果

2026-08-29 已 `ready/done/accepted`。同一 frozen source 暴露 `start,prepare,resume,abandon`。retry 首次写入与 same-attempt replay 均对 inspect-visible proof 做 byte-equal `terminalFingerprint` 比较。focused 5 files / 168 tests。implementation review=`ACCEPT 0/0/2`。public/composition 不变。

revision 3 现为`ready / done`。03-038与04-034 implementation accepted；actual preflight match。fresh A级Contract review Blocker/P1=`0/0`。proof fixture必须断言Operation terminal binding key set不含`terminalFingerprint/retryEligible/final`且不注入hidden flags；retry preparation proof的true/false逐字来自inspect，并分别覆盖首次write与fresh replay compare。
