# WO-ITEM-18-003-A Character persist-intent store

> 本页是 ACT-ITEM-18-003 的 **003-A** 唯一开工入口。实现者只读本页、CTR-ITEM-18-020、已验收 001-OWNER 与 19-003-A persist 姿势。这是一份可独立观察的组合切片：先 001-OWNER，再把 persist-intent CAS 进 AtomicStore。**不得把 18-001 / 18-002 / 18-003 整页标 ready。** 不得解析 binding 存在性，不得验 effort/sandbox，不得实现 catalog。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-003` 切片 `18-003-A` / `CTR-ITEM-18-020` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Application `persistCharacterWriteV1`：OWNER → AtomicStore CAS。**不覆盖** binding 存在性、catalog、003 整页 |
| 已完成前置 | `WO-ITEM-18-001-OWNER` `done/accepted` |
| 直接后继 | [`WO-ITEM-18-003-B`](./WO-ITEM-18-003-B.md)。001 / 002 / 003 整页仍 blocked。不得把 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 001-OWNER + 19-003-A AtomicStore；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-OWNER persist-intent | **closed** |
| `02` binding resolver / catalog | **out of scope** |
| `03` effort / sandbox / permission | **out of scope** |
| `04` 18-001 / 002 / 003 整页 | **out of scope** |

本页关闭 003 leftover 的 **persist-intent 可 durable 半边**。003 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 6/6；001-OWNER 回归 6/6；`ARCHITECTURE_VALID`。003 整页仍 `incomplete/blocked`。

## 1. 功能与目标

调用方给出 store + OWNER 输入（**不带 `current`**）。本刀从 Store 读出 current，再 OWNER，再 CAS。

- 根闭集：`store`、`runtimeOwner`、`command`，以及 `create` / `update`
- 禁止键同 001-OWNER，外加 `current`（本刀自己 load）
- `store` 必须有 `get` / `commit`
- extra-key / 非法 store：`CHARACTER_INPUT_INVALID`，OWNER=0，写 0
- 先按 command 决定 id：update 用 `update.characterRef.id`；create 先 OWNER（无 current）得 fingerprint，id=`c`+64 hex
- `kind="character-entry"`，`codecId="character-entry-v1"`，id 如上
- get 行：有行则把 envelope 还原成 OWNER `current`（owner/revision/state/inputFingerprint/lastIdempotencyKey）再调 OWNER；无行且 update → `CHARACTER_INPUT_INVALID`；无行且 create → OWNER 无 current
- OWNER 错误原样返回，写 0
- 成功 CAS：`expectedRevision` 无行=0，有行=stored ref.revision
- envelope `{schemaVersion:1, characterRef, persistIntent, lastCommand:{idempotencyKey,command,inputFingerprint}}`
- 同 key + 同 fingerprint replay：写 0，交回 stored persistIntent
- Store `REVISION_CONFLICT` → `CHARACTER_STALE_REVISION`；`IDEMPOTENCY_CONFLICT` 原样
- 不 import `host/` 路径、`storage/`、`session/**`、`agent/**`、`memory/**`、`model/domain`、`policy/`
- 无 `Date`；不发明第二套 fingerprint；commit `inputFingerprint` 只走 `computeAtomicCommitFingerprint`

成功 `{status:"ok", value:{ persistIntent, characterRef, storeRevision }}`。

### 1.1 非目标

binding 存在性；catalog；effort/sandbox；改 001-OWNER 产品；003 整页。

## 2. 必要背景与系统边界

ITEM-18 独占 `character/**` 与 `test/item-18/**`。`character/application` 只许同域 domain/application/ports 或 kernel。Store Port 来自 `kernel/store.js`。

## 3. 架构位置与调用链

```text
persistCharacterWriteV1({ store, runtimeOwner, command, create|update })
→ create：OWNER 无 current → id
→ get character-entry
→ OWNER（有行则带 current）
→ store.commit
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-OWNER.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-003.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-003-A.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/application/persist-character.ts
packages/sdk/test/fixtures/item-18/persist-character.v1.json
packages/sdk/test/item-18/p0/persist-character.test.ts
```

禁止改 001 / 002 / 003 整页页首为 ready；禁止改 001-OWNER 产品。fixture `FX-ITEM-18-015`。禁止占用 `FX-ITEM-18-001`～`014`。

## 5. Contract

### CTR-ITEM-18-020

**Surface：** `packages/sdk/src/character/application/persist-character.ts#persistCharacterWriteV1`。无 public export。

**输入 / 输出：** store + OWNER 输入（无 current）→ persistIntent + characterRef + storeRevision。

**稳定错误：** OWNER 码 + `CHARACTER_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-18-015`。不要冻 003 整页。

**版本：** `1`。binding 存在性 / catalog / 003 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host 发网。N/A：secret。只写 AtomicStore 一行。无 `Date`。

## 7. 验收

`persist-character.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-015",contractVersion:1,cases:[...]}`。至少：create 落盘 storeRevision 1；同 key replay 写 0；extra-key 写 0。组合测试再覆盖：update 成功 storeRevision 增；001-OWNER 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/persist-character.test.ts packages/sdk/test/item-18/p0/owner-cas.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 binding 存在性 / catalog / 003 整页，或把 18-001 / 18-003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 / 002 / 003 整页保持 blocked。
