# ITEM-10 HITL、Effect Ledger 与对账 Plan

## 1. Outcome 与边界

建立 PendingInput、DecisionGate、one-shot approval 与 Effect Ledger 的唯一状态/receipt owner。Tool、MCP Tool、command Hook、Artifact/DataSource mutation 都必须走 `prepare → policy/approval → dispatch fence → execute → receipt/reconcile`。X-01 canonical Effect class固定为 `safe_read | mutating_local | mutating_external | user_visible_effect | unknown`；X-05 依赖固定为 ITEM-10 → ITEM-14。

本 Item 不求值 Policy（ITEM-12）、不执行 Tool/Host（ITEM-14/13）、不拥有 UI、event sequence/cursor（ITEM-04）或产品文案。

Nexus capability disposition：`NXC-005/NXC-006 = reshape`；保留 PendingInput、DecisionGate、Effect prepare/confirm/receipt/reconcile，排除 modal/toast/Tool Card、Shell composition 与产品 DTO。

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
| ACT-ITEM-10-001 | frozen state tables | PendingInput/DecisionGate/Effect pure reducers；全部transition exhaustive | CTR-ITEM-04-004 | BEH-ITEM-10-001～BEH-ITEM-10-006、BEH-ITEM-10-008、BEH-ITEM-10-009 |
| ACT-ITEM-10-002 | CanonicalValue、ExactRef、Effect class、owner/session/op/capability facts | `EffectIdentity` + JCS hash/fingerprint value object | CTR-ITEM-02-002；CTR-ITEM-12-002 | BEH-ITEM-10-002、BEH-ITEM-10-004、BEH-ITEM-10-007、BEH-ITEM-10-008 |
| ACT-ITEM-10-003 | reducers、PolicyDecision、executor receipt protocol | Effect application service methods；expiry固定deny，unknown固定reconcile | CTR-ITEM-12-002；CTR-ITEM-04-004 | BEH-ITEM-10-001～BEH-ITEM-10-006、BEH-ITEM-10-008、BEH-ITEM-10-009 |
| ACT-ITEM-10-004 | ITEM-04 journal/repository/outbox ports | durable ledger adapter + startup classifier；不自动replay | CTR-ITEM-04-004；CTR-ITEM-04-005 | BEH-ITEM-10-004、BEH-ITEM-10-005、BEH-ITEM-10-006、BEH-ITEM-10-009 |
| ACT-ITEM-10-005 | public Runtime identity、request/gate refs、CAS commands | respond/get/reconcile public facade + safe projections | CTR-ITEM-02-002；CTR-ITEM-04-005 | BEH-ITEM-10-001～BEH-ITEM-10-004、BEH-ITEM-10-007、BEH-ITEM-10-009 |
| ACT-ITEM-10-006 | FX-ITEM-10-001～FX-ITEM-10-004、production reducers | Mock ledger/controller + shared contract suite | CTR-ITEM-10-001～CTR-ITEM-10-010 | BEH-ITEM-10-001～BEH-ITEM-10-009 |
| ACT-ITEM-10-007 | redaction policy、concurrent schedule、expiry clock | security/concurrency/expiry corpus；正文/path/secret泄漏0 | CTR-ITEM-04-005 | BEH-ITEM-10-002、BEH-ITEM-10-003、BEH-ITEM-10-006、BEH-ITEM-10-007 |

## 4. 唯一 future file owner

| Action | write allowlist |
|---|---|
| 001 | `packages/sdk/src/agent/domain/effect.ts`、`pending-input.ts`、`decision-gate.ts` |
| 002 | `packages/sdk/src/kernel/effect-identity.ts` |
| 003 | `packages/sdk/src/agent/application/effect-service.ts`、`input-response-service.ts` |
| 004 | `packages/sdk/src/agent/ports/effect-ledger-repository.ts`、`packages/sdk/src/agent/application/recover-effects.ts` |
| 005 | `packages/sdk/src/public/agent/hitl.ts`、`packages/sdk/src/public/agent/effect.ts` |
| 006 | `packages/sdk/src/testing/mock-effect-ledger.ts`、`mock-hitl-controller.ts`、`packages/sdk/test/item-10/contract/**` |
| 007 | `packages/sdk/test/item-10/security/**`、`packages/sdk/test/item-10/concurrency/**` |

Deny：ITEM-04 journal实现、ITEM-12 evaluator、ITEM-13 Host执行、ITEM-14 broker/executable、ITEM-15 Hook、ITEM-23 Artifact、shared composition/barrels、共享文档和未登记 vendor。其他领域只消费 `EffectPipeline`，不得写本目录。

## 5. Fixtures

| ID | Path | Oracle |
|---|---|---|
| FX-ITEM-10-001 | `packages/sdk/test/fixtures/item-10/state-transitions.v1.json` | Pending/Gate/Effect全部legal/illegal transitions与精确error |
| FX-ITEM-10-002 | `packages/sdk/test/fixtures/item-10/effect-hash.v1.json` | JCS key order/Unicode/number/ref revision生成固定sha256；任一identity field变化hash变化 |
| FX-ITEM-10-003 | `packages/sdk/test/fixtures/item-10/crash-windows.v1.json` | prepared/awaiting/authorized/dispatching/terminal每kill point恢复state与executor replay count |
| FX-ITEM-10-004 | `packages/sdk/test/fixtures/item-10/respond-races.v1.json` | allow/adjust/deny/later/expiry/cancel并发只有一个CAS winner；expiry精确denied |

Hand-authored/generated，无真实input正文/secret/path；schema `item-10-fixture/1`。

## 6. Exact validation

`cwd=/Users/yijunwang/code/prologue`，expected exit `[0]`。

| ID | argv | Timeout | Proves | Evidence |
|---|---|---:|---|---|
| VAL-ITEM-10-001 | `pnpm --filter @prologue/sdk test -- item-10` | 180s | CTR-ITEM-10-001～CTR-ITEM-10-010；BEH-ITEM-10-001～BEH-ITEM-10-009 | `artifacts/evidence/ITEM-10/VAL-ITEM-10-001.json` |
| VAL-ITEM-10-002 | `pnpm --filter @prologue/sdk test:contract -- hitl-effect` | 180s | Runtime/Mock/consumer Effect parity | `artifacts/evidence/ITEM-10/VAL-ITEM-10-002.json` |
| VAL-ITEM-10-003 | `pnpm --filter @prologue/sdk api-report` | 120s | HITL/Effect public API v1 | `artifacts/evidence/ITEM-10/VAL-ITEM-10-003.json` |

## 7. Failure / rollback / contract-review / handoff

- Action实现失败：不发布 state/schema；Action diff、fixtures、tests一并 `revert_patch`。禁止以 consumer-specific branch绕开 reducer。
- Runtime partial：`beginDispatch`前可取消/deny；dispatch fence后无法证明结果属于不可回滚事实，只能 reconcile。已知 durable receipt可commit，不重新execute。
- crash恢复完全由 FX-10-003 oracle；authorized无fence时grant失效，awaiting expiry时确定denied，terminal只local replay。
- 调整 canonical input必须新 revision回prepared，旧grant失效；不能对旧Effect原地改hash。
- 需要新增Effect class/state、把expiry改成重prepare、允许public构造grant、引入第二receipt owner或改变unknown replay时必须停止并 `contract_review`。
- Handoff：Action diff、3 validation receipts、4 fixture digests、transition coverage、executor-before-confirm/unknown-replay counters、API Report、ITEM-14/15/21～23 integration type list；未决项为空。

## 8. 退出门

所有副作用消费者只走一个 `EffectPipeline`；confirmation前executor=0；expiry确定denied；adjust旧grant失效；dispatch unknown自动replay=0；Runtime/Mock共用reducers；public事件只有ITEM-04 sequence和安全摘要。
