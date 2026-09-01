# WO-ITEM-03-051 pre-dispatch authority failAttemptPreparation leftover-pin

> 让 pair 后、mark 前的 `authority.prepare` `deny|ask|unavailable` 走 `failAttemptPreparation`，不再对 prepared Attempt 做 `settleAttempt`。050 persist 的 `operation_settle` / Function `model_resume` 是这条非法 settle。不是解冻 03-012 execute，不是改 Host/Policy，不是发网。不得把 Host/Provider smoke `not_run` 写成 pass，不得把 M2 标 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-03` / `ACT-ITEM-03-051` / `CTR-ITEM-03-107` / `BEH-ITEM-03-071` / FX-072 start + FX-075 compose |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused start `20/20` + compose `8/8`。persist start=`NETWORK_ENFORCEMENT_UNAVAILABLE`；run=`FUNCTION_NOT_EXECUTABLE`。不把 M2 标 complete |
| 设计复核 | revision 1 `REJECT 0/1/2`；revision 2 fresh scoped A 级 `ACCEPT 0/0/1`（P2 开工顺序编号已折入） |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/1`；P2 source oracle 已折入 failPreparedResume proof |
| 风险 / 完成等级 | `A` / `功能可用：pre-dispatch authority 三态 = kind=failed 既有 NETWORK_*；settleAttempt=0；execute=0；Function 投影 FUNCTION_NOT_EXECUTABLE；smoke 仍 not_run` |
| 直接前置 | `WO-ITEM-03-041`、`WO-ITEM-03-047`、`WO-ITEM-03-050` 均 `done/accepted` |
| 后继 | persist 观察下一诚实码；不解冻 03-012/05-007；不把 M2 标 complete |
| 迁移分类 | `适配复用`：复用 CTR-029 三态码、041 `failPreparedStart`、043 `failAttemptPreparation`；vendor copy=`0` |

本页计入 executable buffer，直到 accepted。command/ACL/public specifier 增量=0。src 生产路径增量=0（只改 `m2-model-call-source.ts`）。计数 559/622 不变。不解冻 007 / 012。

## 1. 功能与目标

050 persist：`createOpenAIProvider`+`attachProvider` ok；`prepare.seeded`=`ready`；`model.start`=`reconciliation_required` `stage=operation_settle`（attempt `m2.observe` revision 1，inspectRefs 空 result/usage，无 networkPreparationRef/dispatchReceiptRef）；`functions.run`=`stage=model_resume`。

根因：composition `approvalPolicy=disabled` + `sandboxMode=none` 使 `authority.prepare` 诚实 `kind=unavailable`。`start`/`resume` 对该三态调用 `settleFailed` → prepared 上 `settleAttempt` 非法 → `operation_settle` recon。Function 把 Model resume recon 一律投影 `model_resume`。

完成后：pair 后、`markDispatched` 未 applied、Host execute 未发出时，`authority.kind==="deny"|"ask"` → `failAttemptPreparation` + `kind=failed` `NETWORK_DENIED`；`kind==="unavailable"` → 同出口 `NETWORK_ENFORCEMENT_UNAVAILABLE`。`settleAttempt=0`，`execute=0`。Memory Host `functions.run` 投影 `kind=failed` `FUNCTION_NOT_EXECUTABLE`，`issueRefs` 含 `NETWORK_ENFORCEMENT_UNAVAILABLE` path=`/model`。Memory Host `start` 的 `dispatch_prepare`（inspectBinding 缺行）不是本页。Host execute 仍不可达。

非目标：解冻 03-012 execute；改 Host/ACL/Policy/sandbox；改 Function 映射表；改 `classifyPreDispatchResolutionError`；修 Memory Host inspectBinding；发网；05-007；M2 complete。

## 2. 必要背景与系统边界

```text
今日（WebView start / Memory Host resume）
authority.prepare → unavailable|deny|ask
  → settleFailed(NETWORK_*)
  → settleAttempt(prepared) 非法
  → operation_settle recon
  → Function 投影 model_resume

正确
unavailable → failAttemptPreparation NETWORK_ENFORCEMENT_UNAVAILABLE
deny|ask    → failAttemptPreparation NETWORK_DENIED
  → kind=failed；settle=0；execute=0
Function    → FUNCTION_NOT_EXECUTABLE + /model issue
```

owner=ITEM-03 ModelCall pre-dispatch authority 出口。041 已禁止 prepared `settleAttempt`（Resolution 窗口）；本页闭合 authority 窗口漏网。CTR-097 的 `authority.prepare` **损坏** 仍 `reconTerminal(dispatch_prepare)`；本页只改闭集三态，不改 throw/malformed/`kind=error`。

## 3. 架构位置与调用链

```text
model.start / model.resume
  → pair 已 applied；inspectBinding 首次 NOT_FOUND 后继续
  → resolve + prepareUse + provider.prepare + authorizeUse
  → authority.prepare
      deny|ask → failPreparedStart|failPreparedResume(NETWORK_DENIED)
      unavailable → failPreparedStart|failPreparedResume(NETWORK_ENFORCEMENT_UNAVAILABLE)
      其他/throw/缺行 → reconTerminal(dispatch_prepare)
  → 未达 host.prepare / markDispatched / host.execute
functions.run = prepare + resume；resume 才到 authority
```

所属层：Model adapter leftover-pin。不是 Host execute，不是 Policy 实现。

## 4. 技术逻辑

1. `start`：`authority.kind === "deny" || kind === "ask"` 改 `failPreparedStart("NETWORK_DENIED")`；`kind === "unavailable"` 改 `failPreparedStart("NETWORK_ENFORCEMENT_UNAVAILABLE")`。`kind !== "authorized"` 其余仍 `reconTerminal(..., "dispatch_prepare")`。throw 重试一次后仍 recon。现有 `failPreparedStart` 保持 `retryEligible=false` `final=true`。
2. `resumeAfterResolution`：补 `operationKeys.failPreparation = preparedOperationKey("fail-preparation", idempotencyKey, attemptId)`。新增 `failPreparedResume`，抄 resume 侧 `settleFailed`/`abandon` 的 CTR-093 proof，不得抄 `failPreparedAttempt`（它返回 PrepareResult，且 `resolutionBinding=null`）：
   - `terminalProofFor(payload.preparedCommandFingerprint, payload.callerInputFingerprint, sessionRef, operationId, attemptId, resolutionBindingFrom(payload.receipt), failedOperationBinding(code))`
   - `failAttemptPreparation({ errorCode, retryEligible:false, final:true, terminalFingerprint, idempotencyKey: operationKeys.failPreparation })`
   - 成功 → `failedTerminal`；catch / `acceptCurrentPair` 失败 → `reconTerminal(..., "attempt_prepare")`
   deny/ask/unavailable 改走该出口。
3. 禁止改 mark 后 `known_not_dispatched` 的 `settleFailed("NETWORK_ENFORCEMENT_UNAVAILABLE")`（attempt 已 dispatched，settle 合法）。禁止改 credential/provider_prepare 的 `settleFailed`。禁止改 Host/Policy。
4. source oracle：start/resume 上 pre-dispatch 四行 `authority.kind`→`settleFailed("NETWORK_DENIED"|"NETWORK_ENFORCEMENT_UNAVAILABLE")` 全部删除。mark 后 `known_not_dispatched` 的 `settleFailed("NETWORK_ENFORCEMENT_UNAVAILABLE")` 必须保留。compose 钉 Function 码，不是 Model recon。
5. FX-072 本页必须扩展 focused start harness（不拉 production 全量）：在既有 `inspectBinding=MODEL_NETWORK_NOT_FOUND` 之上补齐 (a) `prepareUse` 完整 `providerUseLease`+adapter 六键，(b) `adapter.prepare` 返回合法 `routeKey`/`body:Uint8Array`/`bodyDigest`（openai=`openai.chat-completions.v1`），(c) `credential.authorizeUse` closed receipt（`credentialRef`/`credentialUseTokenRef`/`receiptDigest`/`expiresAtMs`），然后 `authority.prepare` 分别返回闭集 `unavailable|deny|ask`、throw、`kind=error`、malformed。今日 harness 缺 lease 会 `invalid()` 抛 `MODEL_INPUT_INVALID`，碰不到 authority；只写「完整 lease」不够。041 既有 unassembled/inspect-damage 向量保持。
6. Memory Host `start` 先 `inspectBinding`，缺行仍可 `dispatch_prepare`；本页不修。compose 正向用 `functions.run`。
7. 禁止用 Host execute / 发网成功证明本页。下一码由 compose 钉死并 persist 观察。

禁止：解冻 03-012；改 `crates/**`；改 Function `mapWithoutContextFailure`；改 composition context policy/sandbox；自动 attach。

## 5. Contract

### CTR-ITEM-03-107

- **Surface：** 无新 public/command/ACL。`model.start` / `resume` pair 后、mark 前对 `authority.prepare` 闭集三态的失败出口。
- **输入 / 输出：** `kind=unavailable` → `kind=failed` `NETWORK_ENFORCEMENT_UNAVAILABLE`。`kind=deny|ask` → `kind=failed` `NETWORK_DENIED`。`failAttemptPreparation=1`，`settleAttempt=0`，`host.execute=0`。public `functions.run` 投影 `FUNCTION_NOT_EXECUTABLE`，`issueRefs` 含 `{code:NETWORK_ENFORCEMENT_UNAVAILABLE, path:"/model"}`（Memory Host 诚实 unavailable）。
- **稳定错误：** 不新增码。CTR-029 三态码不变。throw/malformed/`kind=error` 仍 `dispatch_prepare` recon。mark/execute 后未知仍 recon。禁止 `settleAttempt(prepared)`。
- **Mock / 消费方：** `FX-ITEM-03-072` 扩展 start classification：既有 `inspectBinding=MODEL_NETWORK_NOT_FOUND` + 完整 `providerUseLease` + adapter.prepare 合法 wire + closed `authorizeUse` receipt，再驱动 `authority.prepare` 闭集三态与 throw/`kind=error`/malformed。不拉 production 全量 harness。`FX-ITEM-03-075` shipped `createRuntime` compose（`functions.run`）。01-109 WebView 观察。Memory Host `start` `dispatch_prepare` ≠ 本条。
- **版本：** `1`。对该窗口 recon、或解冻 03-012 均为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 start unavailable | pair 后 authority `kind=unavailable` | `kind=failed` `NETWORK_ENFORCEMENT_UNAVAILABLE`；fail=1；settle=0；execute=0 |
| 正向 start deny/ask | `kind=deny` 或 `ask` | `kind=failed` `NETWORK_DENIED`；settle=0；execute=0 |
| 正向 compose run | createCredential+attachProvider+attachPromptBuilder | `kind=failed` `FUNCTION_NOT_EXECUTABLE`；issue `/model`=`NETWORK_ENFORCEMENT_UNAVAILABLE`；不是 `operation_settle` / `model_resume` |
| 负向 throw/malformed | authority throw 或 `kind=error` | 仍 `dispatch_prepare` recon；fail=0 |
| 边界 041 inspect-damage | inspectBinding 损坏 | 仍 `dispatch_prepare` |
| 边界 Memory Host start | inspectBinding 缺行 | 仍可 `dispatch_prepare`；不是本页 |
| 边界 mark 后 | `known_not_dispatched` | 仍既有 `settleFailed`；本页不改 |
| 恢复 persist | 同款 seed+attach | start/run 不再因该路径 recon；下一码观察 |

设计允许：

```text
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-051.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现额外允许：

```text
packages/sdk/src/model/adapters/m2-model-call-source.ts
packages/sdk/test/item-03/model-call-start-classification.test.ts
packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
packages/sdk/test/fixtures/item-03/model-call-start-classification-v1.json
packages/sdk/test/fixtures/item-03/m2-model-catalog-resolution-compose-v1.json
```

禁止：`crates/**`、05-007、03-012、Host/Policy/ACL、Function 映射、push、发网。

## 7. 验收

设计-ready：九章；`### CTR-ITEM-03-107` 五字段；`check-docs` 0；design `ACCEPT` Blocker/P1=`0/0`。

实现：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-03/model-call-start-classification.test.ts packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
```

DoD：

- [x] FX-072 扩展后 start 能调用 `authority.prepare`：unavailable/deny/ask → `kind=failed` 对应 NETWORK_*；failAttemptPreparation=1；settleAttempt=0；execute=0；authorizeUse=1；host.prepare=0
- [x] start：authority throw/`kind=error`/malformed 仍 `dispatch_prepare`；041 inspect-damage / unassembled 向量仍绿
- [x] compose：createCredential+attach 后 `functions.run`=`FUNCTION_NOT_EXECUTABLE`；issue `/model`=`NETWORK_ENFORCEMENT_UNAVAILABLE`；不是 ATTACHMENT_MISSING / CREDENTIAL_UNAVAILABLE / model_resume
- [x] source：start/resume pre-dispatch 四行 `authority.kind`→`settleFailed(NETWORK_*)` 删除；mark 后 `known_not_dispatched` 的 settleFailed 仍在
- [x] `check-docs` 0
- [x] persist 观察：identity `item-03-051-observe-1` digest `sha256:1a35af25…`。prepare.seeded=`ready`；attach ok；start=`kind=failed` `NETWORK_ENFORCEMENT_UNAVAILABLE`（attempt rev 2，空 result/usage）；`functions.run`=`kind=failed` `FUNCTION_NOT_EXECUTABLE` issue `/model`=`NETWORK_ENFORCEMENT_UNAVAILABLE`。不再是 `operation_settle` / `model_resume`。不把 M2 标 complete；smoke 仍 `not_run`

CLI identity（persist 只读）：

```text
scratchRoot=/Users/yijunwang/code/prologue-rc-m2-051obs
buildId=item-03-051-observe-1
tarballDigest=sha256:1a35af25d389e67b8bfe8a6bb14bc63c780416a05ef0fd8d391cb3de96e25b06
sourceRevision=46220083c25bb6c7f04bb077a5d101a731ea5569
tarPaths=622
locator.schemaVersion=1
```

## 8. 失败与恢复

authority 损坏仍 recon。失败只回滚本页 allowlist。不解冻 05-007 / 03-012。

## 9. 开工顺序

1. 扩展 FX-072 start harness 到 authority.prepare。
2. `start` 三态改 `failPreparedStart`。
3. `resume` 补 fail-preparation key 与 CTR-093 `failPreparedResume`。
4. focused start classification + compose。
5. `check-docs`。
6. persist 观察。不把 M2 标 complete。

现在的问题：lease 与 authorizeUse 已成功，authority 诚实 unavailable，却对 prepared 做 settleAttempt，把未发网收成 recon。完成后同一路径给出闭集 NETWORK_* failed。不发网、不解冻 03-012。
