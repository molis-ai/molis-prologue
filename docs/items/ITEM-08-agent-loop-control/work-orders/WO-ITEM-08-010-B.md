# WO-ITEM-08-010-B Verification record persist

> 本页是 ACT-ITEM-08-010 的 **010-B** 唯一开工入口。实现者只读本页、CTR-ITEM-08-018、已验收 010-A / 006-B。这是一份可独立观察的组合切片：先 010-A，再把 verification record CAS 进独立 Atomic kind。**不得把 08-004 / 08-010 整页标 ready。** 不得实现 Host verifier、evidence persist、loop 或 detached Run。不得改 010-A / 006-B 产品。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-010` 切片 `08-010-B` / `CTR-ITEM-08-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Application `persistAgentVerificationV1`：010-A → AtomicStore CAS。**不覆盖** Host verifier、evidence、loop、010 整页 |
| 已完成前置 | `WO-ITEM-08-010-A` / `002` / `006-B` `done/accepted` |
| 直接后继 | [`WO-ITEM-08-010-C`](./WO-ITEM-08-010-C.md)。010 / 004 整页仍 blocked。不得把 08-004 / 10-002 标 ready |
| 迁移分类 | `适配复用` 010-A reducer + 006-B persist 姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 010-A record / 006-B persist 姿势 | **closed** |
| `02` Host verifier / evidence persist | **out of scope** |
| `03` 004 loop / detached Run | **out of scope** |
| `04` 010 / 004 整页 | **out of scope** |

本页关闭 010 leftover 的 **单条 verification record 可 durable 半边**。010 整页仍缺 Host verifier。

**最终验收：`ACCEPT`。** focused 5/5；010-A 回归 11/11；`ARCHITECTURE_VALID`。010 整页仍 `incomplete/blocked`。

## 1. 功能与目标

同一 `runRef` 至多一行 `kind="agent-verification"`。调用方给出 store + 010-A 的 `command` / `facts`（**不带 current record**）。本刀确认 Run 行存在，读 verification 行或 `record=null`，再 010-A，再 CAS。

- 根闭集：`store`、`owner`、`runRef`、`command`、`facts`、`idempotencyKey`
- extra-key / 缺字段 / 非法 store / 无 Run 行：`VERIFICATION_INPUT_INVALID`，写 0
- 无 verification 行：`record=null` 再调 010-A（只允许 `begin-verify`）
- 有行：envelope.record 作为 010-A `record`
- 010-A 错误原样返回，写 0
- 同 key + 同 command replay：写 0，交回落盘 record
- 同 key 异 command：`IDEMPOTENCY_CONFLICT`
- Store `REVISION_CONFLICT` 且非 replay：`RUN_REVISION_CONFLICT`
- envelope `{schemaVersion:1, runRef, record, lastCommand:{idempotencyKey,command}}`
- `codecId="agent-verification-v1"`
- 不 import `host/`、`storage/`、`session/**`、`function/**`
- 无 `Date`；不发明 digest；CAS fingerprint 只走 `computeAtomicCommitFingerprint`
- 不写 evidence；不调 Host verifier

成功 `{status:"ok", value:{ record, runRef, storeRevision }}`。

### 1.1 非目标

Host verifier；evidence persist；loop；改 010-A / 006-B / 002 产品；010 / 004 整页。

## 2. 必要背景与系统边界

ITEM-08 独占 `agent/**`。不改 002 codec。只证明 Run 行存在，不读 Run state。`off` 精确 `skipped`。

## 3. 架构位置与调用链

```text
persistAgentVerificationV1({ store, owner, runRef, command, facts, idempotencyKey })
→ get kind=agent-run 只确认存在
→ get kind=agent-verification / id=runRef.id
→ transitionVerificationV1({ record, command, facts })
→ store.commit
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-010.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-010-A.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-010-B.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/application/verification-ledger.ts
packages/sdk/test/fixtures/item-08/verification-ledger.v1.json
packages/sdk/test/item-08/p0/verification-ledger.test.ts
```

禁止改 `verification.ts` / `budget-ledger.ts` / `start-agent.ts`。fixture `FX-ITEM-08-016`。禁止占用 `FX-ITEM-08-001`～`015`。

## 5. Contract

### CTR-ITEM-08-018

**Surface：** `packages/sdk/src/agent/application/verification-ledger.ts#persistAgentVerificationV1`。无 public export。

**输入 / 输出：** store + runRef + command + facts + key → `{ record, runRef, storeRevision }`。

**稳定错误：** `VERIFICATION_INPUT_INVALID`、`VERIFICATION_INVALID_TRANSITION`、`IDEMPOTENCY_CONFLICT`、`RUN_REVISION_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-08-016`。不要冻 010 整页。

**版本：** `1`。Host verifier / evidence / 010 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不写 Run。无 `Date`。

## 7. 验收

`verification-ledger.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-08-016",contractVersion:1,cases:[...]}`。至少：`begin-verify mode=off` 落盘 `skipped`；extra-key 写 0。组合测试再覆盖：on 后再 `mark-pass`；同 key replay 写 0；缺 Run 行；终态再 pass=`VERIFICATION_INVALID_TRANSITION`；010-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/verification-ledger.test.ts packages/sdk/test/item-08/p0/verification.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 Host verifier / evidence / 010 整页，或把 08-004 / 08-010 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。010 / 004 整页保持 blocked。
