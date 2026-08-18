# WO-ITEM-19-003-A Memory persist-intent store

> 本页是 ACT-ITEM-19-003 的 **003-A** 唯一开工入口。实现者只读本页、CTR-ITEM-19-025、已验收 001-OWNER 与 08-006-B persist 姿势。这是一份可独立观察的组合切片：先 001-OWNER，再把 persist-intent CAS 进 AtomicStore。**不得把 19-001 / 19-002 / 19-003 整页标 ready。** 不得 purge、不得 query、不得实现 cursor、不得冻 001-K。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-003` 切片 `19-003-A` / `CTR-ITEM-19-025` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Application `persistMemoryWriteV1`：OWNER → AtomicStore CAS。**不覆盖** purge、query、002 ports、003 整页 |
| 已完成前置 | `WO-ITEM-19-001-OWNER` `done/accepted` |
| 直接后继 | [`WO-ITEM-19-003-B`](./WO-ITEM-19-003-B.md)。001 / 002 / 003 整页仍 blocked。不得冻 001-K。不得把 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 001-OWNER + 08-006-B AtomicStore；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-OWNER persist-intent | **closed** |
| `02` 002 ports / search / crypto | **out of scope** |
| `03` purge / list cursor / query | **out of scope** |
| `04` 19-001 / 002 / 003 整页 | **out of scope** |

本页关闭 003 leftover 的 **persist-intent 可 durable 半边**。003 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 7/7；001-OWNER 回归 9/9；`ARCHITECTURE_VALID`。003 整页仍 `incomplete/blocked`。

## 1. 功能与目标

调用方给出 store + OWNER 输入（**不带 `current`**）。本刀从 Store 读出 current，再 OWNER，再 CAS。

- 根闭集：`store`、`runtimeOwner`、`command`、`scope`，以及 `create` / `update` / `characterOwner` / `sessionOwner`
- 禁止键同 001-OWNER，外加 `current`（本刀自己 load）
- `store` 必须有 `get` / `commit`
- extra-key / 非法 store：`MEMORY_INVALID_INPUT`，OWNER=0，写 0
- 先按 command 决定 id：update 用 `update.memoryRef.id`；create 先 OWNER（无 current）得 fingerprint，id=`m`+64 hex
- `kind="memory-entry"`，`codecId="memory-entry-v1"`，id 如上
- get 行：有行则把 envelope 还原成 OWNER `current`（owner/scope/revision/state/inputFingerprint/lastIdempotencyKey）再调 OWNER；无行且 update → `MEMORY_INVALID_INPUT`；无行且 create → OWNER 无 current
- OWNER 错误原样返回，写 0
- 成功 CAS：`expectedRevision` 无行=0，有行=stored ref.revision
- envelope `{schemaVersion:1, memoryRef, persistIntent, lastCommand:{idempotencyKey,command,inputFingerprint}}`
- 同 key + 同 fingerprint replay：写 0，交回 stored persistIntent
- Store `REVISION_CONFLICT` → `MEMORY_REVISION_CONFLICT`；`IDEMPOTENCY_CONFLICT` 原样
- 不 import `host/` 路径、`storage/`、`session/**`、`agent/**`
- 无 `Date`；不发明第二套 fingerprint；commit `inputFingerprint` 只走 `computeAtomicCommitFingerprint`

成功 `{status:"ok", value:{ persistIntent, memoryRef, storeRevision }}`。

### 1.1 非目标

purge；query；002 ports；改 001-OWNER 产品；003 整页。

## 2. 必要背景与系统边界

ITEM-19 独占 `memory/**` 与 `test/item-19/**`。`memory/application` 只许同域 domain/application/ports 或 kernel。Store Port 来自 `kernel/store.js`。

## 3. 架构位置与调用链

```text
persistMemoryWriteV1({ store, runtimeOwner, command, scope, create|update, ... })
→ create：OWNER 无 current → id
→ get memory-entry
→ OWNER（有行则带 current）
→ store.commit
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-OWNER.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-003.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-003-A.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/memory/application/persist-memory.ts
packages/sdk/test/fixtures/item-19/persist-memory.v1.json
packages/sdk/test/item-19/p0/persist-memory.test.ts
```

禁止改 001 / 002 / 003 整页页首为 ready；禁止改 001-OWNER 产品。fixture `FX-ITEM-19-021`。禁止占用 `FX-ITEM-19-001`～`020`。

## 5. Contract

### CTR-ITEM-19-025

**Surface：** `packages/sdk/src/memory/application/persist-memory.ts#persistMemoryWriteV1`。无 public export。

**输入 / 输出：** store + OWNER 输入（无 current）→ persistIntent + memoryRef + storeRevision。

**稳定错误：** OWNER 码 + `MEMORY_INVALID_INPUT`。

**Mock / 消费方：** focused `FX-ITEM-19-021`。不要冻 003 整页。

**版本：** `1`。purge / query / 003 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host 发网。N/A：secret。只写 AtomicStore 一行。无 `Date`。

## 7. 验收

`persist-memory.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-021",contractVersion:1,cases:[...]}`。至少：create 落盘 revision 1 且 get 回同一 persistIntent；同 key replay 写 0；update 成功 storeRevision 增；OWNER deny 写 0；extra-key 写 0；001-OWNER 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/persist-memory.test.ts packages/sdk/test/item-19/p0/owner-cas.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 purge / query / 003 整页，或把 19-001 / 19-003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 / 002 / 003 整页保持 blocked。
