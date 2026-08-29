# WO-ITEM-08-017 M3 Agent run-key namespace

> ITEM-08 唯一 production loop start source 的 Runtime Core 纠偏。leftover-pin 08-016 准入与 handle digest。`startAgentRunV1` 的 AtomicStore idempotencyKey **不再**原样使用 bootstrap 的 StartInput key，改为唯一派生 run-key，使 07-004 receipt commit 与 run commit 不共享 owner ledger。不 activate-turn、不写 `src/composition/**` 产品函数体。不得占用 `CTR-ITEM-08-016` / `039` / `FX-ITEM-08-033`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-08` / `ACT-ITEM-08-017` / `CTR-ITEM-08-040` / `BEH-ITEM-08-032` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/2` then P2 closed |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `module source` |
| 前置 | `WO-ITEM-08-016`、`WO-ITEM-01-029` accepted |
| 后继 | 后续 unique turn/continue；不把 08-006 leftover / 01-014 / 01-015 标 ready |
| 迁移分类 | `适配复用` startAgentRunV1；vendor copy=`0` |

01-029 冻结：same StartInput key 的 production bootstrap `start` 因 AtomicStore `(ownerDigest,idempotencyKey)` ledger 被 08-016 catch 映射为 `AGENT_INPUT_INVALID`。本页唯一 supersede 该 fail-closed：派生 run-key 后同 raw key 的 prepare→start 必须 ok。

## 1. 功能与目标

调用方仍提交 08-016 三键 `{schemaVersion,bootstrap,toolCallHandle}`。外层 handle 八键与 handleDigest 预像仍用 **bootstrap.idempotencyKey**（08-016 leftover-pin）。内层 `startAgentRunV1` 只改 `idempotencyKey` 为派生 run-key。

用户结果：07-011 `prepare` 签发的 production bootstrap，用同一 StartInput key 再 `start`，得到 prepared `m3-agent-loop` handle，不再撞 receipt ledger。

非目标：不改 07-011/07-004 公式。不改 handle 键/digest tag/NUL。不发明第二 public start 键。不 activate-turn / scripted driver / Model start / Tool execute。不写 composition 产品函数体。Host command 增量=`0`。

## 2. 必要背景与系统边界

AtomicStore owner ledger 只按 `(ownerDigest,idempotencyKey)`。07-004 receipt commit 用 raw StartInput key。08-016 把同一 raw key 交给 `startAgentRunV1` 的 run commit。第二次不同 `inputFingerprint` 抛 `IDEMPOTENCY_CONFLICT`；08-016 catch → `AGENT_INPUT_INVALID`。`operations.prepare` 不占用该 raw key。

禁止：把 raw StartInput key 继续交给 run commit；把派生 key 写进 handleDigest 预像；伪造 08-016 才诞生的 Run/operation refs。

## 3. 架构位置与调用链

```text
createM3AgentLoopSourceV1 工厂闭集 = 08-016
start leftover-pin 08-016 三键 / bootstrap 八键 / tool-call 八键
→ runKey = computeM3AgentRunIdempotencyKeyV1({idempotencyKey, bootstrapDigest})
→ startAgentRunV1({…, idempotencyKey: runKey})
→ handleDigest leftover-pin 08-016（idempotencyKey = bootstrap 原 key）
```

adapter 仍 `packages/sdk/src/agent/adapters/m3-agent-loop-source.ts`。helper 在 `agent/core/domain/m3-agent-loop.ts`，经 `agent/core/index.ts` 具名导出。factory 不上 barrel。

## 4. 技术逻辑

`computeM3AgentRunIdempotencyKeyV1` 唯一算法（独立 oracle 不得只用生产 helper）：

```text
value = {
  schemaVersion: 1,
  kind: "m3-agent-run-idempotency",
  idempotencyKey,
  bootstrapDigest
}
encoded = encodeCanonicalJsonValueV1({ schemaVersion:1, value, limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS })
encoded.status !== "valid" → start {status:"error", code:"AGENT_INPUT_INVALID"} persist run=0
runKey = sha256Digest( UTF8("prologue-m3-agent-run-idempotency-v1\0") CONCAT encoded.bytes )
         branded `sha256:` + 64 lowercase hex
```

`runKey` 满足 `isDomainId` / AtomicStore `isKey`（`sha256:`+64 hex）。预像不含 prompt、path、receipt 对象、tool-call。同 raw key + 同 bootstrapDigest 字节稳定。

`startAgentRunV1` 只把 `idempotencyKey` 换成 `runKey`。其它 08-016 映射、四码、handle 八键、digest tag `prologue-m3-agent-loop-v1` 不变。handleDigest 预像的 `idempotencyKey` 仍是 bootstrap 原 key。

08-016 leftover-pin 合成 bootstrap（无先 receipt commit）仍 ok：派生 key 与空 ledger 不冲突。same bootstrap replay 同 derived key → 同 runRef / handleDigest。

## 5. Contract

### CTR-ITEM-08-040

- **Surface：** `packages/sdk/src/agent/adapters/m3-agent-loop-source.ts#createM3AgentLoopSourceV1` 同一函数。`computeM3AgentRunIdempotencyKeyV1` 在 `agent/core/domain/m3-agent-loop.ts`，经 `agent/core/index.ts` 具名导出。factory 不上 barrel。无 public/package。不占用 CTR-ITEM-08-016 / 039。
- **输入 / 输出：** `start` 三键 leftover-pin 08-016。内层 `startAgentRunV1.idempotencyKey` 恰为 §4 run-key。外层 handle / handleDigest 预像 leftover-pin 08-016（原 bootstrap key）。07-011 production bootstrap + 同 raw key `start` → `{status:"ok",handle}`。
- **稳定错误：** 同 08-016 四码。encode 失败 → `AGENT_INPUT_INVALID`。factory `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-08-034` + Memory AtomicStore + 真实 `createM3StartSourceV1` 与 `startAgentRunV1`。01-029 `FX-ITEM-01-035` same-key 公链改为 ok。08-016 `FX-ITEM-08-033` leftover-pin 回归。
- **版本：** `1`。把 raw StartInput key 交回 run commit、把派生 key 写入 handleDigest 预像、改 digest tag、升 public/composition、scripted/activate-turn 进入本页为 breaking。CTR-039 的 raw-key run commit 与 CTR-044 same-key `AGENT_INPUT_INVALID` 由本条唯一 supersede。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/agent/adapters/m3-agent-loop-source.ts
packages/sdk/src/agent/core/domain/m3-agent-loop.ts
packages/sdk/src/agent/core/index.ts
packages/sdk/test/item-08/p0/m3-agent-loop-source.test.ts
packages/sdk/test/item-08/p0/m3-agent-run-key.test.ts
packages/sdk/test/fixtures/item-08/m3-agent-run-key.v1.json
packages/sdk/test/item-01/p0/m3-start-prepare.test.ts
packages/sdk/test/fixtures/item-01/m3-start-prepare.v1.json
docs/items/ITEM-08-agent-loop-control/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-017.md
docs/items/ITEM-01-repository-governance/{contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 `start-agent.ts` 公式、07-011、composition 产品函数体、`architecture.md`、`crates/**`。禁止占用 `FX-ITEM-08-001`～`033`。禁止 `new Date`、`composition/` import、`activateAgentTurnV1`、`scriptedAgentTurn`。禁止发明第二 public start 键。数字字面不得下划线。

N/A：Host/Provider/Tauri（无新 command）。secret：error/handle 不得含 prompt 正文。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-08-034",contractVersion:1,cases:[...]}`。至少：

1. 同 Memory store：07-011 legal-min prepare 后，同 raw key production bootstrap `start` → ok prepared handle
2. run-key 独立 oracle 与 §4 一致；handleDigest 独立 oracle 仍用 **原** bootstrap key
3. same bootstrap replay digest/runRef 不变 extra run commit=0
4. 08-016 leftover-pin extra-key / factory extra / digest 回归
5. 01-029 public same-key production `start` → ok（不再 `AGENT_INPUT_INVALID`）
6. 源码无 `composition/` / `host/` / `scriptedAgentTurn` / `activateAgentTurnV1`

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/m3-agent-run-key.test.ts packages/sdk/test/item-08/p0/m3-agent-loop-source.test.ts packages/sdk/test/item-01/p0/m3-start-prepare.test.ts packages/sdk/test/item-07/p0/m3-start-source.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
```

## 8. 失败与恢复

run-key encode 失败不创建 Run。response-loss 后同 bootstrap `start` 走 `startAgentRunV1` 同 derived-key replay。本页无独立 ledger。崩溃后 caller 再 start。

## 9. 开工顺序

08-016 + 01-029 accepted → 冻结 CTR-040 → Contract review `ACCEPT 0/0/0` → 实现派生 + 测试 → 08-016/07-011/01-029 回归 27/27 两次 → implementation review `ACCEPT 0/0/2` 后 P2 oracle/commit 断言已关 → 状态 `done`。当前 `ready / done / accepted`。
