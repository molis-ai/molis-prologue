# WO-ITEM-03-043 public Model prepare unassembled Resolution leftover-pin

> 让 public `runtime.functions.run` 走的 `model.prepare` 在 Resolution 未组装时给出与 `model.start` 相同的闭集码 `ATTACHMENT_MISSING`，而不是把缺方法 / 未分类 stub 写成 `RECONCILIATION_REQUIRED` 再被 Function 打成 `MODEL_RESOLUTION_FAILED`。不是发网、不是 catalog、不是解冻 05-007。Memory Host 不能关闭本切片。不得把 Host/Provider smoke `not_run` 写成 pass，不得把 M2 标 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-03` / `ACT-ITEM-03-043` / `CTR-ITEM-03-099` / `BEH-ITEM-03-063` / `FX-ITEM-03-074` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused `10/10` + start `12/12` + composition `14/14` + 01-110 `20/20`。01-109 WebView 重跑仍是后继观察。不把 M2 标 complete |
| 设计复核 | revision 1=`REJECT 0/1/0`；revision 2 correction=`ACCEPT 0/0/0` |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/1`；P2 为事实源散文状态，本页标 accepted 时已对齐 |
| 风险 / 完成等级 | `A` / `功能可用：shipped prepare 把未组装 Resolution 收成 terminal_without_context ATTACHMENT_MISSING；public functions.run 投影同码；Host/Provider smoke 仍 not_run；01-109 WebView 观察未跑` |
| 直接前置 | `WO-ITEM-03-041`、`WO-ITEM-03-042`、`WO-ITEM-05-025` 均 `done/accepted`；`WO-ITEM-01-109` 观察 `functions.run`=`MODEL_RESOLUTION_FAILED` |
| 后继 | `WO-ITEM-01-109` 重跑 create→createContract→run；不把 M2 标 complete；不解锁 `WO-ITEM-03-018`/`019`/`012` 整页、不解锁 `WO-ITEM-05-007` |
| 迁移分类 | `适配复用`：复用 `classifyPreDispatchResolutionError`、`failAttemptPreparation`、已验收 ITEM-04 `inspectRetryableAttemptFailure({schemaVersion,operationRef})`；vendor copy=`0` |

本页计入 executable buffer，直到 accepted。composition 只允许投影/透传已有 Operation 方法。不改 Resolution stub、不注入 catalog、不改 Function 映射表、不改 `start()` 分类。

## 1. 功能与目标

01-109 含 05-025 的 WebView persist：`functions.create` 与 `createContract` 已越过 catalog 缺席；`functions.run` **return** `kind=failed` `MODEL_RESOLUTION_FAILED`，`issueRefs=[{code:RECONCILIATION_REQUIRED,path:/model}]`。同一 Runtime 上 `model.start` 已是 `ATTACHMENT_MISSING`。

Function `run` 调 `model.prepare`，不调 `start`。今日两刀：

1. composition `kit.operations` 未投影 `inspectRetryableAttemptFailure`。`prepare()` 在 pair 前因缺 optional 方法 `reconcile()` throw。Function `mapCodedThrow(pairPresent=false)` 把任意非 input-class throw 打成 `MODEL_RESOLUTION_FAILED`。
2. 即便透传该方法，`resolveAndMint` catch 只认 `FINAL_RESOLUTION_CODE_SET` / `RETRY_RESOLUTION_CODE_SET`。composition stub `RUNTIME_CAPABILITY_UNAVAILABLE` 走 `preparedRecon("resolution")`，不会像 `start()` 那样 `classifyPreDispatchResolutionError` → `failAttemptPreparation` `ATTACHMENT_MISSING`。

完成后：同一 closed `prepare` 在 owner-confirmed pair 之后、Resolution 第一次未组装时，返回 `kind=terminal_without_context` `code=ATTACHMENT_MISSING`（execute=0）。public `functions.run` 经既有 `mapFinalResolutionFunctionCodeV1` 投影为 `kind=failed` `ATTACHMENT_MISSING`。`HOST_RESPONSE_INVALID` / 未列码仍 recon。Host/Provider smoke 默认 `not_run`。本页不产生一次成功的 Provider 调用。

非目标：真实 Provider 发网；读 secret；改 Resolution stub / catalog；改 Function 映射表或 `start()`；解冻 05-007 / 03-012 / 03-018 / 03-019；新建 `007-PUBLIC`；新 public 码；把 M2 标 complete。

## 2. 必要背景与系统边界

已确认生产路径（`observe-run-025-persist.json`，`functions.run` 13ms return）：

```text
runtime.functions.run
→ M2ProductFunctionSourceV1.run
→ model.prepare                    // 不是 start
→ createM2ModelCallSourceV1.prepare
   今日：缺 inspectRetryableAttemptFailure → reconcile() throw RECONCILIATION_REQUIRED
   Function pairPresent=false → MODEL_RESOLUTION_FAILED

ITEM-04 OperationApplicationService 已有
  inspectRetryableAttemptFailure({schemaVersion:1, operationRef})   // 不是 ExactRef，无需 042 解包
composeItem04SessionOperationEventResourceV1.operations Pick 没有该方法
m2-runtime.ts operations 只透传了 failAttemptPreparation
```

CTR-097 只闭合 `start()`。CTR-093 `prepare` 已有 `failPreparedAttempt`，但 catch 未复用 CTR-097 的 Resolution 三码表。ITEM-04 `inspectRetryableAttemptFailure` 入参已是 `{schemaVersion, operationRef}`，禁止再套 042 解包。

owner=ITEM-03 Model `prepare` 分类。composition 例外见 §4：ITEM-04 Pick 投影 + `m2-runtime.ts` 透传已有方法。不改 Resolution stub。Host command/ACL 增量=0。

## 3. 架构位置与调用链

```text
createRuntime(...)
→ composeItem04SessionOperationEventResourceV1.operations
   增加 inspectRetryableAttemptFailure bind（已有 service 方法）
→ m2-runtime.ts Model attachment.operations 透传 bind
→ runtime.functions.run → model.prepare
   → pair applied
   → inspectRetryableAttemptFailure：无 retryable 行 → INVALID_TRANSITION 继续
   → resolution.resolve 未组装
   → classifyPreDispatchResolutionError
   → failPreparedAttempt(ATTACHMENT_MISSING, retry=false, final=true)
   → kind=terminal_without_context ATTACHMENT_MISSING
→ Function mapFinalResolutionFunctionCodeV1 → kind=failed ATTACHMENT_MISSING
```

所属层：Model adapter `m2-model-call-source.ts`。composition 只投影/透传已有 Operation 方法。不是 public 新 export，不是 catalog，不是 Host topology。

## 4. 技术逻辑

`prepare()` 继续要求 `failAttemptPreparation` **与** `inspectRetryableAttemptFailure` 均 captured；缺任一仍 pair 前 `reconcile()` throw。禁止把该 gate 改成「缺 inspect 就跳过」，以免打掉 CTR-093 retry inspect。

composition 两处最小例外（不是 01-026 激活、不改 stub、不注入 catalog）：

1. `item04-result-resource-application.ts`：`Item04SessionOperationEventResourceV1["operations"]` Pick **只增加** `inspectRetryableAttemptFailure`；frozen 对象 **只增加** `inspectRetryableAttemptFailure: Function.prototype.bind.call(operationService.inspectRetryableAttemptFailure, operationService)`。
2. `m2-runtime.ts` 现有 operations 对象 **只增加** `inspectRetryableAttemptFailure: kit.operations.inspectRetryableAttemptFailure.bind(kit.operations)`。

禁止对 inspect 再做 `{schemaVersion, operationRef}` → ExactRef 解包。

01-110 活 oracle（`m2-composition-private-root-strict.test.ts`）必须同刀改成十键，不得让 043 DoD 绿而 01-110 仍红。041 已把 `failAttemptPreparation` 加进生产 Pick，但未改该 oracle；本页一并收口。冻死：

- `assertFactoryPick("operations", "createOperationApplicationService", …)` exact 十键（顺序不敏感，集合必须相等）=`prepare, prepareAttempt, get, markDispatched, settleAttempt, markAttemptUnknown, cancel, replayTerminal, failAttemptPreparation, inspectRetryableAttemptFailure`。
- kit type `exact-signature` 路径同样覆盖后两键。
- `m2-runtime.ts` attachment.operations 对象仍被识别为唯一 `kit-cache:model-consumes-kit-operations-once`：`prepare`/`cancel` 保持直接 `kit.operations.X`；`prepareAttempt`/`markDispatched`/`settleAttempt`/`markAttemptUnknown`/`failAttemptPreparation`/`inspectRetryableAttemptFailure` 必须是 `.bind(kit.operations)`；`replayTerminal` 必须继续调用生产 `projectM2ModelReplayTerminalRefV1`（042），不得退回直传。不得把后两键当成 unknown extras 而丢掉整个 operations 对象。

`resolveAndMint` catch 必须调用已有 `classifyPreDispatchResolutionError`：

| 分类结果 | 出口 |
|---|---|
| `ATTACHMENT_MISSING`（三码 `RUNTIME_CAPABILITY_UNAVAILABLE` / `HOST_CAPABILITY_MISSING` / `HOST_COMMAND_MISSING`） | `failPreparedAttempt(..., retry=false, final=true)` → `terminal_without_context` |
| `FINAL_RESOLUTION_CODE_SET`（含 DENIED/AMBIGUOUS/STALE） | 同上 final fail，原码 |
| `RETRY_RESOLUTION_CODE_SET` | `failPreparedAttempt(..., retry=true, final=false)` |
| 其它（含 `HOST_RESPONSE_INVALID`） | 仍 `preparedRecon("resolution")` |

`failPreparedAttempt` 继续写 CTR-093 `terminalProofFor`，不改成 CTR-092 settlement-intent。禁止对 `prepared` 走 `settleAttempt`。禁止改 `start()`。禁止改 Function `mapCodedThrow` / `mapFinalResolutionFunctionCodeV1`。

禁止：catalog create；发网；把 unassembled 留在 recon / throw；改 Resolution stub。

## 5. Contract

### CTR-ITEM-03-099

- **Surface：** 无新 public export、command、ACL。`runtime.model.start` 与 Function 映射表不变。`M2ModelCallSourceV1.prepare` 输入闭集不变。ITEM-04 `inspectRetryableAttemptFailure({schemaVersion:1, operationRef})` 不变。
- **输入 / 输出：** 输入是 Function `run` 已用的 closed `prepare` 对象。pair 前缺 `failAttemptPreparation` 或 `inspectRetryableAttemptFailure` 仍可 throw `RECONCILIATION_REQUIRED`。pair 后、Resolution 第一次未组装 → `failPreparedAttempt` 后 `kind=terminal_without_context` `code=ATTACHMENT_MISSING`。真实 resolve 的 DENIED/AMBIGUOUS/STALE 原码透传为 `terminal_without_context`。未分类码仍 `kind=reconciliation_required` `stage=resolution`。public `functions.run` 对 `ATTACHMENT_MISSING` 投影 `kind=failed` 同码。
- **稳定错误：** 不新增 public 码。禁止对 `prepared` 走 `settleAttempt`。禁止把 missing Provider / 未组装 Resolution 写成 `RECONCILIATION_REQUIRED`、`MODEL_RESOLUTION_FAILED` 或 `completed`。禁止把 inspect 入参解包成 ExactRef。
- **Mock / 消费方：** `FX-ITEM-03-074` 驱动 shipped `createM2ModelCallSourceV1.prepare`（scripted Operation/resolution，禁止按 caseId 分派）。source oracle：ITEM-04 Pick 与 `m2-runtime.ts` 必须投影/透传 `inspectRetryableAttemptFailure`；Resolution stub 字面不变。01-110 `m2-composition-private-root-strict.test.ts` 必须把 operations Pick 冻成上述十键，且 kit-cache 把 `failAttemptPreparation`/`inspectRetryableAttemptFailure` bind 与 042 `replayTerminal` helper 认作 owner callable。Node `m2-runtime-composition` create→createContract→run 与 01-109 WebView 是消费者。Memory Host 不能关闭本条。
- **版本：** 把 CTR-097 的 pre-dispatch 三码表延伸到 `prepare`/`resolveAndMint`。该窗口 recon 或伪造成功为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 未组装 Resolution | composition stub `RUNTIME_CAPABILITY_UNAVAILABLE` | `terminal_without_context` `ATTACHMENT_MISSING`；`failAttemptPreparation`=1；execute=0；不 throw、不 recon、不 `settleAttempt` |
| 正向 真实 resolve 已有码 | `MODEL_RESOLUTION_DENIED` / `AMBIGUOUS` / `MODEL_REF_STALE` | `terminal_without_context` 原码；execute=0 |
| 正向 public functions.run | create→createContract×2→run，Resolution stub | `kind=failed` `ATTACHMENT_MISSING`；不得 `MODEL_RESOLUTION_FAILED` / `FUNCTION_NOT_FOUND` / `CONTRACT_NOT_FOUND` |
| 负向 缺 inspect 方法 | factory 未 capture | pair 前 throw `RECONCILIATION_REQUIRED`；resolve=0 |
| 负向 未分类码 | `HOST_RESPONSE_INVALID` / `MODEL_INPUT_INVALID` | 仍 `reconciliation_required` `stage=resolution`；fail=0 |
| 边界 无 Provider smoke | 不读 secret、不发网 | smoke 仍 `not_run` |
| 恢复 01-109 | 同 create→createContract→run | persist `functions.run`=`ATTACHMENT_MISSING`；`model.start` 仍 `ATTACHMENT_MISSING` |
| 并发 / 幂等 | 同 key | 不新增 failover；CTR-093 retry inspect 仍要求该方法存在 |

设计阶段允许修改：

```text
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-043.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现阶段额外允许：

```text
packages/sdk/src/composition/item04-result-resource-application.ts
packages/sdk/src/composition/m2-runtime.ts
packages/sdk/src/model/adapters/m2-model-call-source.ts
packages/sdk/test/item-03/model-call-prepare-classification.test.ts
packages/sdk/test/fixtures/item-03/model-call-prepare-classification-v1.json
packages/sdk/test/item-01/m2-runtime-composition.test.ts
packages/sdk/test/item-01/m2-composition-private-root-strict.test.ts
```

`item04-result-resource-application.ts` 只允许在 operations Pick/对象上增加 `inspectRetryableAttemptFailure` 投影。`m2-runtime.ts` 只允许在现有 operations 对象上增加该方法透传。`m2-model-call-source.ts` 只允许 `resolveAndMint` catch 改走 `classifyPreDispatchResolutionError`。`m2-runtime-composition.test.ts` 只允许把 create→createContract→run 的终态钉成 `ATTACHMENT_MISSING`。`m2-composition-private-root-strict.test.ts` 只允许把 operations Pick/kit-cache 十键与 bind/042 helper 识别改成 §4 冻死的集合。禁止改 Resolution stub、Function 映射、`start()`、public/API/ACL/`createTauriHost`。

禁止：`packages/sdk/src/host/**`、`crates/**`、`permissions/default.toml`、`WO-ITEM-03-012`/`018`/`019`/`05-007` 整页 ready、01-109 改 SDK、push、Memory Host 升格、读 secret、发网。

## 7. 验收

设计-ready：

1. 九个必需章节存在；`### CTR-ITEM-03-099` 五字段闭合。
2. 页首冻死：prepare pair 后未组装 Resolution → `failPreparedAttempt` + `terminal_without_context` `ATTACHMENT_MISSING`；缺 inspect 仍 pair 前 throw；未分类码仍 recon。
3. Host/Provider smoke 默认 `not_run`；本页完成 ≠ typed Model 成功 ≠ M2 complete。
4. `node scripts/check-docs.mjs` 退出 0。
5. fresh scoped A 级 design review=`ACCEPT` 且 Blocker/P1=`0/0`。

实现（review 通过且执行状态=`ready` 后）：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-03/model-call-prepare-classification.test.ts packages/sdk/test/item-03/model-call-start-classification.test.ts packages/sdk/test/item-01/m2-runtime-composition.test.ts packages/sdk/test/item-01/m2-composition-private-root-strict.test.ts
```

DoD：

- [x] stub `RUNTIME_CAPABILITY_UNAVAILABLE` → `terminal_without_context` `ATTACHMENT_MISSING`；`failAttemptPreparation`=1；execute=0；不得 throw / `settleAttempt`
- [x] 真实 resolve 的 DENIED/AMBIGUOUS/STALE 原码透传；execute=0
- [x] 缺 `inspectRetryableAttemptFailure` → throw `RECONCILIATION_REQUIRED`；resolve=0
- [x] `HOST_RESPONSE_INVALID` 仍 `reconciliation_required` `stage=resolution`
- [x] source oracle：ITEM-04 与 `m2-runtime.ts` 投影/透传 inspect；Resolution stub 不变；不得解包 inspect 入参
- [x] Node create→createContract→run = `kind=failed` `ATTACHMENT_MISSING`
- [x] 01-110 operations Pick exact 十键；kit-cache 识别 fail/inspect bind 与 042 replayTerminal helper；`model-consumes-kit-operations-once`=1
- [x] 041 start 分类回归仍绿
- [x] 不读 secret、不发网；smoke 仍 `not_run`
- [x] `node scripts/check-docs.mjs` 退出 0
- [x] 01-109 重跑 create→createContract→run 不再是 `MODEL_RESOLUTION_FAILED`（`observe-run-043-persist.json`：`kind=failed` `ATTACHMENT_MISSING`；本页不把 M2 标 complete）

## 8. 失败与恢复

pair 后未组装 Resolution 必须被 `failPreparedAttempt` 终态，避免泄漏可重放半开 Operation。缺 optional 方法继续 fail-closed throw，禁止跳过 inspect 顶替 retry 语义。未分类损坏继续 recon，禁止改写成 MISSING。post-dispatch 未知不在本页窗口。01-109 WebView 重跑失败则保持本页对 prepare 分类的验收、把观察缺口留在 01-109，不回滚 041/042。

## 9. 开工顺序

1. ITEM-04 composition Pick/对象投影 `inspectRetryableAttemptFailure`。
2. `m2-runtime.ts` 透传 bind。
3. `resolveAndMint` catch 走 `classifyPreDispatchResolutionError` → `failPreparedAttempt`。
4. `FX-ITEM-03-074` + focused vitest 驱动 shipped `prepare`；钉 composition run；回归 041 start。
5. check-docs；01-109 重跑 create→createContract→run。不把 M2 标 complete。

现在的问题：Function `run` 的 `prepare` 在缺 inspect 时 throw recon，即使透传也不会把 stub 收成 MISSING。完成后调用方拿到 `kind=failed` `ATTACHMENT_MISSING`，Host 没有发网，Attempt 被 fail-preparation 终态。保留缺方法 throw 与未分类 recon。不做 Provider 发网、不注入 catalog、不把缺模型写成成功。
