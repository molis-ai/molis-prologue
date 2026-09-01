# ITEM-10 HITL、Effect Ledger 与对账 Plan

## 1. Outcome 与边界

建立单一 durable `Pending`（`text | single_choice | confirmation | effect_approval`）、one-shot approval 与 Effect Ledger 的唯一状态/receipt owner。Tool、MCP Tool、command Hook、Artifact/DataSource mutation 都必须走 `prepare → policy/approval → dispatch fence → execute → receipt/reconcile`。X-01 canonical Effect class 固定为 `safe_read | mutating_local | mutating_external | user_visible_effect | unknown`；X-05 依赖固定为 ITEM-10 → ITEM-14。旧 `PendingInput/DecisionGate` 仅作读取迁移 alias，不存在第二 reducer/repository。

本 Item 不求值 Policy（ITEM-12）、不执行 Tool/Host（ITEM-14/13）、不拥有 UI、event sequence/cursor（ITEM-04）或产品文案。

Nexus capability disposition：`NXC-005/NXC-006 = reshape`；保留等人、Effect prepare/confirm/receipt/reconcile 行为并收敛为 `Pending`，排除 modal/toast/Tool Card、Shell composition 与产品 DTO。

迁移分类：**部分直接迁移（统一 reducer 本身全新实现）**。可迁移Adeptify的Pending kind/response exact匹配、option id+value冻结、invalid零变化、legacy缺responseMode只读按confirmation，以及DecisionGate的allow/adjust/deny/later和CapabilityOperation的unknown→reconcile/零自动重放行为；Prologue必须重做单一Pending+Effect records、expected revision proposal、Grant/Fence分离与全部cross-record edge。只借鉴行为与测试，不复制源码；路径与分类由WO-001记录，vendor-in=`N/A`。

## 2. 冻结前置

| 前置 | Version | 使用 |
|---|---:|---|
| CTR-ITEM-02-002/005 | 1 | Runtime-derived owner、error shape、CAS storage |
| CTR-ITEM-04-004/005 | 1 | Operation/Attempt/journal/outbox/recovery scan |
| CTR-ITEM-12-001/002/004/006 | 1 | accepted capability/effect-class vocabulary、PolicyDecision、rule-set与evaluator facts；不冒充permission-snapshot hash owner |
| CTR-ITEM-12-003 / WO-ITEM-12-008 | 1 | PolicyReceipt authority source已`done/accepted`；`authorize`/`beginDispatch`只消费Host-private authority seam，不得以ref shape或JS object替代 |
| ITEM-05 CanonicalJson/JCS value seam | **done/accepted；BLOCK-10-002-01 closed** | `kernel/canonical-json.ts#encodeCanonicalJsonValueV1`是ITEM-05唯一同步、descriptor-safe、bounded canonical JSON bytes owner；ITEM-10只调用不复制算法 |
| Permission snapshot hash truth | **缺失 / BLOCK-10-002-02** | Architecture §9需要snapshot hash，不能以`ExactRef<"permission-snapshot">`或PolicyReceipt digest替代；需语义owner冻结exact digest fact/source/version |
| Architecture §9 / X-01/X-05/X-06 | 1 | Effect states/vocabulary、10→14、lower-kebab refs |

## 3. 原子 Actions

| Action | 精确输入 | 唯一输出 / 完成条件 | 前置 CTR | BEH |
|---|---|---|---|---|
| ACT-ITEM-10-001 | accepted ExactRef/CanonicalJson owners + CTR-ITEM-12-001/CTR-004/X-01 frozen capability/effect-class literal vocabularies + frozen state tables | schema-v1 internal Pending/Effect records、descriptor-safe closed decoders/safe projections、exhaustive pure proposal reducers与247-row literal oracle；cross-record只输出atomic proposal，adjust只输出non-committable intent；已`done/accepted` | CTR-ITEM-02-001；CTR-ITEM-04-002；CTR-ITEM-05-001；CTR-ITEM-12-001；CTR-ITEM-10-004 | BEH-ITEM-10-001～006、008、009的pure state slice |
| ACT-ITEM-10-002 | Runtime-derived owner、exact session/operation/implementation refs、canonical capability/input、permission snapshot hash；request另消费exact Effect ref/effect class/expiry | 候选`EffectIdentityV1`、canonical input hash、identity fingerprint与request fingerprint；BLOCK-10-002-01已关闭，当前仅因BLOCK-10-002-02不可实现 | accepted ITEM-02 SHA/OwnerScope、ITEM-05 JCS seam、ITEM-06 ref bytes、ITEM-12 vocabulary；待permission hash truth | BEH-ITEM-10-002、BEH-ITEM-10-004、BEH-ITEM-10-007、BEH-ITEM-10-008 |
| ACT-ITEM-10-003 | reducers、PolicyDecision、PolicyReceipt、executor receipt protocol | Effect application service methods；expiry固定deny，unknown固定reconcile | CTR-ITEM-12-002；CTR-ITEM-12-003 accepted source；CTR-ITEM-04-004 | BEH-ITEM-10-001～BEH-ITEM-10-006、BEH-ITEM-10-008、BEH-ITEM-10-009 |
| ACT-ITEM-10-004 | ITEM-04 journal/repository/outbox ports | durable ledger adapter + startup classifier；不自动replay | CTR-ITEM-04-004；CTR-ITEM-04-005 | BEH-ITEM-10-004、BEH-ITEM-10-005、BEH-ITEM-10-006、BEH-ITEM-10-009 |
| ACT-ITEM-10-005 | public Runtime identity、Pending/Effect refs、CAS commands | `respondPending/getPending/reconcileEffect` public facade + safe projections；legacy read adapter 不双写 | CTR-ITEM-02-002；CTR-ITEM-04-005 | BEH-ITEM-10-001～BEH-ITEM-10-004、BEH-ITEM-10-007、BEH-ITEM-10-009 |
| ACT-ITEM-10-006 | FX-ITEM-10-001～FX-ITEM-10-004、production reducers | 写 `packages/sdk/src/testing/mock-effect-ledger.ts`、`packages/sdk/src/testing/mock-hitl-controller.ts`、`packages/sdk/test/item-10/contract/effect-contract.test.ts`、`pending-contract.test.ts`、`mock-parity.test.ts`；禁止目录 glob | CTR-ITEM-10-001～CTR-ITEM-10-010 | BEH-ITEM-10-001～BEH-ITEM-10-009 |
| ACT-ITEM-10-007 | redaction policy、concurrent schedule、expiry clock | 写 `packages/sdk/test/item-10/security/redaction.test.ts`、`hard-deny.test.ts`、`packages/sdk/test/item-10/concurrency/cas-race.test.ts`、`expiry-race.test.ts`；正文/path/secret泄漏0；禁止目录 glob | CTR-ITEM-04-005 | BEH-ITEM-10-002、BEH-ITEM-10-003、BEH-ITEM-10-006、BEH-ITEM-10-007 |
| ACT-ITEM-10-011 | original prepared Effect ref + accepted Atomic Store/OwnerScope | ITEM-10-owned `EffectCurrentLineagePortV1.inspectCurrent`；按同一Effect id投影current exact ref/state/lineage，稳定错误恰`EFFECT_INVALID | EFFECT_NOT_FOUND`，不list/latest、不复制codec、不写第二owner；fresh A级Contract review `ACCEPT 0/0/0`，当前`ready/ready` | accepted 10-001、004-A/G/J/K/L/M/N | BEH-ITEM-10-010 |
| ACT-ITEM-10-012 | 003-A-A issue 信封 + 003-A-F 七键 snapshot + 12-016 accepted | composition in-memory dispatch-fence Port；`issue` 七键 active；不再 `FENCE_UNAVAILABLE`；persist `item-10-012-observe-1` start=`network_prepare`（authorized 之后）；不解冻 10-003-A / 12-005 / 03-012 | 12-016 persist + 003-A-A/C/F accepted → `ready/done/accepted`；design=`ACCEPT 0/0/1`；implementation=`ACCEPT 0/0/1` | BEH-ITEM-10-013 |

## 4. 唯一 future file owner

| Action | write allowlist |
|---|---|
| 001 | `packages/sdk/src/agent/domain/pending.ts`、`effect.ts`、`packages/sdk/test/fixtures/item-10/state-transitions.v2.json`、`packages/sdk/test/item-10/p0/state-transitions.test.ts` |
| 002 | `packages/sdk/src/kernel/effect-identity.ts` |
| 003 | `packages/sdk/src/agent/application/effect-service.ts`、`pending-service.ts` |
| 004 | `packages/sdk/src/agent/ports/effect-ledger-repository.ts`、`packages/sdk/src/agent/application/recover-effects.ts` |
| 005 | `packages/sdk/src/public/agent/hitl.ts`、`packages/sdk/src/public/agent/effect.ts` |
| 006 | `packages/sdk/src/testing/mock-effect-ledger.ts`、`mock-pending-controller.ts`、`packages/sdk/test/item-10/contract/**` |
| 007 | `packages/sdk/test/item-10/security/**`、`packages/sdk/test/item-10/concurrency/**` |
| 011 | `packages/sdk/src/agent/core/application/get-effect-current-lineage.ts`、`packages/sdk/src/agent/core/index.ts`、`packages/sdk/test/item-10/p0/get-effect-current-lineage.test.ts`、`packages/sdk/test/fixtures/item-10/effect-current-lineage.v1.json` |

Deny：ITEM-04 journal实现、ITEM-12 evaluator、ITEM-13 Host执行、ITEM-14 broker/executable、ITEM-15 Hook、ITEM-23 Artifact、shared composition/barrels、共享文档和未登记 vendor。其他领域只消费 `EffectPipeline`，不得写本目录。

依赖方向固定为ITEM-12 evaluator → ITEM-12 PolicyReceipt authority → ITEM-10 dispatch fence → ITEM-12 sandbox/ITEM-13 native executor；ITEM-10不反向拥有或签发PolicyReceipt，因此不形成依赖环。

## 5. Fixtures

| ID | Path | 验收测试 |
|---|---|---|
| FX-ITEM-10-001 | `packages/sdk/test/fixtures/item-10/state-transitions.v2.json` | ACT-001 accepted hand-authored 247-row closed literal：四种Pending kind×response family与Effect state×command family的全部legal/illegal矩阵、adjust/later/cancel/expiry pair、projection/revision/lineage边界；hostile descriptor由test-local真实对象补充，legacy迁移不在pure writer内 |
| FX-ITEM-10-002 | `packages/sdk/test/fixtures/item-10/effect-hash.v1.json` | **blocked candidate，尚未登记为ACT-002 write allowlist**；待accepted JCS bytes/permission hash truth后才冻结经独立oracle计算的key order/Unicode/number/ref revision vectors |
| FX-ITEM-10-003 | `packages/sdk/test/fixtures/item-10/crash-windows.v1.json` | prepared/awaiting/authorized/dispatching/terminal每kill point恢复state与executor replay count |
| FX-ITEM-10-004 | `packages/sdk/test/fixtures/item-10/respond-races.v1.json` | allow/adjust/deny/later/expiry/cancel并发只有一个CAS winner；expiry精确denied |
| FX-ITEM-10-042 | `packages/sdk/test/fixtures/item-10/pending-response-receipt-ledger.v1.json` | 005 leftover 已 done：TIME 校验后再 persist receipt；fingerprint persist=0；不得占用 FX-002/003/039 |
| FX-ITEM-10-043 | `packages/sdk/test/fixtures/item-10/mock-hitl-pair.v1.json` | 006 leftover 已 done：bindMockHitlPairV1 调 shipped pair/list；不得占用 FX-002/003/039 |
| FX-ITEM-10-044 | `packages/sdk/test/fixtures/item-10/effect-current-lineage.v1.json` | ACT-011 hand-authored literal：`prepared-no-lineage`、`awaiting-approval-policy-lineage`、`authorized-policy-lineage`、`dispatching-policy-fence-lineage`、`succeeded-policy-fence-terminal-lineage`、`failed-policy-fence-terminal-lineage`、`reconciliation-required-policy-fence-lineage`、`cancelled-no-fence-terminal`、`denied-no-fence-terminal`；runner逐值断言current ref/state与optional refs，且`awaiting-approval | authorized | dispatching | succeeded | failed | reconciliation-required`缺Policy的negative rows一律`EFFECT_INVALID` |
| FX-ITEM-10-045 | `packages/sdk/test/fixtures/item-10/m3-prepared-effect-source.v1.json` | ACT-009 hand-authored：legal prepare handle + independent digest oracle、same-key replay、extra-key persist=0、inspect ok/absent、factory extra throw、post-factory store replacement |

FX-001 hand-authored；其余fixture在各自WO冻结时裁决hand-authored/generated。均无真实input正文/secret/path；schema `item-10-fixture/1`。固定case数不是质量指标，runner必须按row声明的operation实际调用candidate，禁止按caseId返回结果、用expected反配fake、source scan或candidate output生成expected。

### 5.1 ACT-ITEM-10-002 已裁决候选边界与解锁条件

- 迁移分类=`借鉴`，vendor copy=`0`。Adeptify只提供“输入/绑定变化必须改fingerprint、adjust后重算、tamper拒绝”的行为参考；其recursive key sort/`stableJson`/WebCrypto不是accepted JCS，不复制。
- Architecture §9的Effect identity exact绑定`owner + session + operation + capability + exact implementation ref + canonical input hash + permission snapshot hash`。`effectClass`、`effectRef`/revision和optional expiry不改该identity，但必须进入单独request fingerprint，所以任一变化都使旧Policy/approval/grant binding失效。
- Adjust必须用accepted JCS seam重算input hash与identity fingerprint，再以下一个exact Effect revision算request fingerprint。即使adjusted input与原input canonical-equivalent，Effect revision变化仍使request fingerprint变化，旧grant不得复活。
- BLOCK-10-002-01已由ITEM-05 WO-002-A关闭；只有BLOCK-10-002-02的exact source path/export/signature/version均`done/accepted`，且独立复核证明ITEM-10无第二permission truth owner时，才能冻结精确function/test/fixture allowlist并把WO-002改为`ready/ready`。

## 6. Exact validation

`cwd=/Users/yijunwang/code/prologue`，expected exit `[0]`。

| ID | argv | Timeout | Proves | Evidence |
|---|---|---:|---|---|
| VAL-ITEM-10-000 | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/state-transitions.test.ts` | 180s | ACT-001 records/decoders/projections/reducers/literal oracle | Git/CI test result |
| VAL-ITEM-10-001 | `pnpm --filter @prologue/sdk test -- item-10` | 180s | CTR-ITEM-10-001～CTR-ITEM-10-010；BEH-ITEM-10-001～BEH-ITEM-10-009 | Git/CI test result |
| VAL-ITEM-10-002 | `pnpm --filter @prologue/sdk test:contract -- hitl-effect` | 180s | Runtime/Mock/consumer Effect parity | Git/CI test result |
| VAL-ITEM-10-003 | `pnpm --filter @prologue/sdk api-report` | 120s | HITL/Effect public API v1 | Git/CI test result |

## 7. Failure / rollback / contract-review / handoff

- Action实现失败：不发布 state/schema；Action diff、fixtures、tests一并 `revert_patch`。禁止以 consumer-specific branch绕开 reducer。
- Runtime partial：`beginDispatch`前可取消/deny；dispatch fence后无法证明结果属于不可回滚事实，只能 reconcile。已知 durable receipt可commit，不重新execute。
- crash恢复完全由 FX-10-003 oracle；authorized无fence时grant失效，awaiting expiry时确定denied，terminal只local replay。
- 调整 canonical input必须新 revision回prepared，旧grant失效；不能对旧Effect原地改hash。
- 需要新增Effect class/state、把expiry改成重prepare、允许public构造grant、引入第二receipt owner或改变unknown replay时必须停止并 `contract_review`。
- Handoff：Action scoped diff、validation结果、transition coverage、executor-before-confirm/unknown-replay counters、API Report、ITEM-14/15/21～23 integration type list；不生成fixture digest、evidence目录或独立验收档案。

## 8. 退出门

全部等人状态只有一个 `Pending` ledger/reducer/event family；所有副作用消费者只走一个 `EffectPipeline`；confirmation 前 executor=0；expiry 确定 denied；adjust 旧 grant 失效；dispatch unknown 自动 replay=0；Runtime/Mock 共用 reducers；public 事件只有 ITEM-04 sequence 和安全摘要。

## ACT-ITEM-10-009 / 010 — M3 Effect主链

| Action | 输出 | 前置 / 后继 |
|---|---|---|
| `ACT-ITEM-10-009` | `CTR-ITEM-10-071` M3 prepared Effect source | 24-015 + 003-C + 004-A + 011 accepted → revision 2 `ready/done/accepted`（Contract `ACCEPT 0/0/2`，implementation `ACCEPT 0/0/3`）→ 12-013 / 10-010 / 01-027 |
| `ACT-ITEM-10-010` | `CTR-ITEM-10-072` M3 authorized Effect source | 10-009 + 12-013 + 16-013 accepted → `ready/done/accepted`（Contract `ACCEPT 0/0/3`，implementation `ACCEPT 0/0/1`）→ 13-012 / 14-013 / 01-027 |

ITEM-10保留prepared Effect与 authorize-by-policy source 的唯一owner。009 只到 prepared handle；010 只到 authorized handle。不 mint Grant/Fence/PolicyReceipt，不 begin-dispatch。不得复用 CTR-071。
