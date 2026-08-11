# ITEM-10 HITL、Effect Ledger 与对账 Plan

## 1. Outcome 与边界

建立单一 durable `Pending`（`text | single_choice | confirmation | effect_approval`）、one-shot approval 与 Effect Ledger 的唯一状态/receipt owner。Tool、MCP Tool、command Hook、Artifact/DataSource mutation 都必须走 `prepare → policy/approval → dispatch fence → execute → receipt/reconcile`。X-01 canonical Effect class 固定为 `safe_read | mutating_local | mutating_external | user_visible_effect | unknown`；X-05 依赖固定为 ITEM-10 → ITEM-14。旧 `PendingInput/DecisionGate` 仅作读取迁移 alias，不存在第二 reducer/repository。

本 Item 不求值 Policy（ITEM-12）、不执行 Tool/Host（ITEM-14/13）、不拥有 UI、event sequence/cursor（ITEM-04）或产品文案。

Nexus capability disposition：`NXC-005/NXC-006 = reshape`；保留等人、Effect prepare/confirm/receipt/reconcile 行为并收敛为 `Pending`，排除 modal/toast/Tool Card、Shell composition 与产品 DTO。

## 2. 冻结前置

| 前置 | Version | 使用 |
|---|---:|---|
| CTR-ITEM-02-002/005 | 1 | Runtime-derived owner、error shape、CAS storage |
| CTR-ITEM-04-004/005 | 1 | Operation/Attempt/journal/outbox/recovery scan |
| CTR-ITEM-12-001～004 | 1 | PolicyDecision/Receipt、permission snapshot、hard deny |
| Architecture §9 / X-01/X-05/X-06 | 1 | Effect states/vocabulary、10→14、lower-kebab refs |

## 3. 原子 Actions

| Action | 精确输入 | 唯一输出 / 完成条件 | 前置 CTR | BEH |
|---|---|---|---|---|
| ACT-ITEM-10-001 | frozen state tables | 单一 Pending/Effect pure reducers；kind 与 response union exhaustive；全部 transition exhaustive | CTR-ITEM-04-004 | BEH-ITEM-10-001～BEH-ITEM-10-006、BEH-ITEM-10-008、BEH-ITEM-10-009 |
| ACT-ITEM-10-002 | CanonicalValue、ExactRef、Effect class、owner/session/op/capability facts | `EffectIdentity` + JCS hash/fingerprint value object | CTR-ITEM-02-002；CTR-ITEM-12-002 | BEH-ITEM-10-002、BEH-ITEM-10-004、BEH-ITEM-10-007、BEH-ITEM-10-008 |
| ACT-ITEM-10-003 | reducers、PolicyDecision、executor receipt protocol | Effect application service methods；expiry固定deny，unknown固定reconcile | CTR-ITEM-12-002；CTR-ITEM-04-004 | BEH-ITEM-10-001～BEH-ITEM-10-006、BEH-ITEM-10-008、BEH-ITEM-10-009 |
| ACT-ITEM-10-004 | ITEM-04 journal/repository/outbox ports | durable ledger adapter + startup classifier；不自动replay | CTR-ITEM-04-004；CTR-ITEM-04-005 | BEH-ITEM-10-004、BEH-ITEM-10-005、BEH-ITEM-10-006、BEH-ITEM-10-009 |
| ACT-ITEM-10-005 | public Runtime identity、Pending/Effect refs、CAS commands | `respondPending/getPending/reconcileEffect` public facade + safe projections；legacy read adapter 不双写 | CTR-ITEM-02-002；CTR-ITEM-04-005 | BEH-ITEM-10-001～BEH-ITEM-10-004、BEH-ITEM-10-007、BEH-ITEM-10-009 |
| ACT-ITEM-10-006 | FX-ITEM-10-001～FX-ITEM-10-004、production reducers | 写 `packages/sdk/src/testing/mock-effect-ledger.ts`、`packages/sdk/src/testing/mock-hitl-controller.ts`、`packages/sdk/test/item-10/contract/effect-contract.test.ts`、`pending-contract.test.ts`、`mock-parity.test.ts`；禁止目录 glob | CTR-ITEM-10-001～CTR-ITEM-10-010 | BEH-ITEM-10-001～BEH-ITEM-10-009 |
| ACT-ITEM-10-007 | redaction policy、concurrent schedule、expiry clock | 写 `packages/sdk/test/item-10/security/redaction.test.ts`、`hard-deny.test.ts`、`packages/sdk/test/item-10/concurrency/cas-race.test.ts`、`expiry-race.test.ts`；正文/path/secret泄漏0；禁止目录 glob | CTR-ITEM-04-005 | BEH-ITEM-10-002、BEH-ITEM-10-003、BEH-ITEM-10-006、BEH-ITEM-10-007 |

## 4. 唯一 future file owner

| Action | write allowlist |
|---|---|
| 001 | `packages/sdk/src/agent/domain/effect.ts`、`pending.ts` |
| 002 | `packages/sdk/src/kernel/effect-identity.ts` |
| 003 | `packages/sdk/src/agent/application/effect-service.ts`、`pending-service.ts` |
| 004 | `packages/sdk/src/agent/ports/effect-ledger-repository.ts`、`packages/sdk/src/agent/application/recover-effects.ts` |
| 005 | `packages/sdk/src/public/agent/hitl.ts`、`packages/sdk/src/public/agent/effect.ts` |
| 006 | `packages/sdk/src/testing/mock-effect-ledger.ts`、`mock-pending-controller.ts`、`packages/sdk/test/item-10/contract/**` |
| 007 | `packages/sdk/test/item-10/security/**`、`packages/sdk/test/item-10/concurrency/**` |

Deny：ITEM-04 journal实现、ITEM-12 evaluator、ITEM-13 Host执行、ITEM-14 broker/executable、ITEM-15 Hook、ITEM-23 Artifact、shared composition/barrels、共享文档和未登记 vendor。其他领域只消费 `EffectPipeline`，不得写本目录。

## 5. Fixtures

| ID | Path | 验收测试 |
|---|---|---|
| FX-ITEM-10-001 | `packages/sdk/test/fixtures/item-10/state-transitions.v2.json` | 四种 Pending kind/response 与 Effect 全部 legal/illegal transitions、legacy alias 只读、新写为0 |
| FX-ITEM-10-002 | `packages/sdk/test/fixtures/item-10/effect-hash.v1.json` | JCS key order/Unicode/number/ref revision生成固定sha256；任一identity field变化hash变化 |
| FX-ITEM-10-003 | `packages/sdk/test/fixtures/item-10/crash-windows.v1.json` | prepared/awaiting/authorized/dispatching/terminal每kill point恢复state与executor replay count |
| FX-ITEM-10-004 | `packages/sdk/test/fixtures/item-10/respond-races.v1.json` | allow/adjust/deny/later/expiry/cancel并发只有一个CAS winner；expiry精确denied |

Hand-authored/generated，无真实input正文/secret/path；schema `item-10-fixture/1`。

## 6. Exact validation

`cwd=/Users/yijunwang/code/prologue`，expected exit `[0]`。

| ID | argv | Timeout | Proves | Evidence |
|---|---|---:|---|---|
| VAL-ITEM-10-001 | `pnpm --filter @prologue/sdk test -- item-10` | 180s | CTR-ITEM-10-001～CTR-ITEM-10-010；BEH-ITEM-10-001～BEH-ITEM-10-009 | Git/CI test result |
| VAL-ITEM-10-002 | `pnpm --filter @prologue/sdk test:contract -- hitl-effect` | 180s | Runtime/Mock/consumer Effect parity | Git/CI test result |
| VAL-ITEM-10-003 | `pnpm --filter @prologue/sdk api-report` | 120s | HITL/Effect public API v1 | Git/CI test result |

## 7. Failure / rollback / contract-review / handoff

- Action实现失败：不发布 state/schema；Action diff、fixtures、tests一并 `revert_patch`。禁止以 consumer-specific branch绕开 reducer。
- Runtime partial：`beginDispatch`前可取消/deny；dispatch fence后无法证明结果属于不可回滚事实，只能 reconcile。已知 durable receipt可commit，不重新execute。
- crash恢复完全由 FX-10-003 oracle；authorized无fence时grant失效，awaiting expiry时确定denied，terminal只local replay。
- 调整 canonical input必须新 revision回prepared，旧grant失效；不能对旧Effect原地改hash。
- 需要新增Effect class/state、把expiry改成重prepare、允许public构造grant、引入第二receipt owner或改变unknown replay时必须停止并 `contract_review`。
- Handoff：Action diff、3 validation receipts、4 fixture digests、transition coverage、executor-before-confirm/unknown-replay counters、API Report、ITEM-14/15/21～23 integration type list；未决项为空。

## 8. 退出门

全部等人状态只有一个 `Pending` ledger/reducer/event family；所有副作用消费者只走一个 `EffectPipeline`；confirmation 前 executor=0；expiry 确定 denied；adjust 旧 grant 失效；dispatch unknown 自动 replay=0；Runtime/Mock 共用 reducers；public 事件只有 ITEM-04 sequence 和安全摘要。
