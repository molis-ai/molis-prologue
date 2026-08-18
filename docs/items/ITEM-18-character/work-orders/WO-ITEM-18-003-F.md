# WO-ITEM-18-003-F Character enable persist-intent store

> 本页是 ACT-ITEM-18-003 的 **003-F** 唯一开工入口。实现者只读本页、CTR-ITEM-18-029、已验收 001-ENABLE 与 003-A / 003-E。这是一份可独立观察的组合切片：先 001-ENABLE，再把 `active` persist-intent CAS 进同一 `character-entry` 行。**不得把 18-001 / 18-002 / 18-003 整页标 ready。** 不得 `disabled→tombstoned`、不得改 public delete 边、不得改 001-ENABLE / 003-E 产品。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-003` 切片 `18-003-F` / `CTR-ITEM-18-029` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Application `persistCharacterEnableV1`：ENABLE → AtomicStore CAS。**不覆盖** `disabled→tombstoned`、catalog、003 整页 |
| 已完成前置 | `WO-ITEM-18-001-ENABLE` / `WO-ITEM-18-003-A` / `WO-ITEM-18-003-E` `done/accepted` |
| 直接后继 | 001 / 002 / 003 整页仍 blocked。不得把 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 001-ENABLE + 003-E persist 姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-ENABLE persist-intent | **closed** |
| `02` 003-A / 003-E character-entry codec | **closed**（本刀只扩 `lastCommand.command` 含 `enable`） |
| `03` `disabled→tombstoned` / catalog | **out of scope** |
| `04` 18-001 / 003 整页 | **out of scope** |

本页关闭 003 leftover 的 **单条 enable 可 durable 半边**。003 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 5/5；003-A 回归 6/6；001-ENABLE 回归 6/6；`ARCHITECTURE_VALID`。003 整页仍 `incomplete/blocked`。

## 1. 功能与目标

调用方给出 store + 001-ENABLE 输入（**不带 `current`**）。本刀从 Store 读 current，再 ENABLE，再 CAS。

- 根闭集：`store`、`runtimeOwner`、`command`、`enable`
- `command` 必须是 `"enable"`
- 禁止键同 001-ENABLE，外加 `current`、`delete`、`disable`
- `store` 必须有 `get` / `commit`
- extra-key / 非法 store：`CHARACTER_INPUT_INVALID`，写 0
- id=`enable.characterRef.id`；无行 → `CHARACTER_INPUT_INVALID`
- 有行：envelope 还原成 ENABLE `current` 再调 001-ENABLE
- ENABLE 错误原样返回，写 0
- 同 key + 同 fingerprint replay：写 0
- 成功 CAS：`expectedRevision`=stored ref.revision
- envelope 同 003-A，但 `lastCommand.command="enable"`
- 成功 `characterRef.revision`=`persistIntent.revision`
- Store `REVISION_CONFLICT` → `CHARACTER_STALE_REVISION`
- 不 import `host/`、`storage/`、`session/**`、`agent/**`、`memory/**`
- 无 `Date`；不复活 tombstone

成功 `{status:"ok", value:{ persistIntent, characterRef, storeRevision }}`。

003-A codec 只扩 `lastCommand.command` 含 `"enable"`，以及 `persistIntent` 联合 `CharacterEnablePersistIntentV1`。write replay 若 `persistIntent.command==="enable"` 必须拒绝，才能窄化 create/update 类型。不改 001-ENABLE / 003-E 产品行为。

### 1.1 非目标

`disabled→tombstoned`；改 001-ENABLE / 003-E 产品行为；003 整页。

## 2. 必要背景与系统边界

必须沿用 `kind="character-entry"` / `codecId="character-entry-v1"`。public delete 仍是 `active→tombstoned`。`tombstoned` 行 enable 必须 STALE。

## 3. 架构位置与调用链

```text
persistCharacterEnableV1({ store, runtimeOwner, command:"enable", enable })
→ get character-entry
→ 001-ENABLE（带 current）
→ store.commit
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-ENABLE.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-003.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-003-E.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-003-F.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/application/persist-character.ts
packages/sdk/src/character/application/persist-enable.ts
packages/sdk/test/fixtures/item-18/persist-enable.v1.json
packages/sdk/test/item-18/p0/persist-enable.test.ts
```

fixture `FX-ITEM-18-023`。禁止占用 `FX-ITEM-18-001`～`022`。

## 5. Contract

### CTR-ITEM-18-029

**Surface：** `packages/sdk/src/character/application/persist-enable.ts#persistCharacterEnableV1`。无 public export。

**输入 / 输出：** store + ENABLE 输入（无 current）→ active persistIntent + characterRef + storeRevision。

**稳定错误：** ENABLE 码 + `CHARACTER_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-18-023`。不要冻 003 整页。

**版本：** `1`。`disabled→tombstoned` / 003 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host 发网。N/A：secret。只写一行。无 `Date`。

## 7. 验收

`persist-enable.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-023",contractVersion:1,cases:[...]}`。至少：create 后 disable 再 enable 落盘 `state=active`；extra-key 写 0。组合测试再覆盖：同 key replay 写 0；旧 revision get=`CHARACTER_NOT_FOUND`；enable revision 可读 `state=active`；003-A / 001-ENABLE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/persist-enable.test.ts packages/sdk/test/item-18/p0/persist-character.test.ts packages/sdk/test/item-18/p0/enable-cas.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 `disabled→tombstoned` / 003 整页，或把 18-001 / 18-003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 / 003 整页保持 blocked。
