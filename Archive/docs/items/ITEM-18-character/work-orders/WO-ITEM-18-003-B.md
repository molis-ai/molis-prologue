# WO-ITEM-18-003-B Character get by exact ref

> 本页是 ACT-ITEM-18-003 的 **003-B** 唯一开工入口。实现者只读本页、CTR-ITEM-18-021、已验收 003-A。这是一份可独立观察的组合切片：按 exact `characterRef` 从 AtomicStore 读回 003-A persist-intent。**不得把 18-001 / 18-002 / 18-003 整页标 ready。** 不得 list、不得编解码 cursor、不得解析 binding 存在性、不得改 003-A 产品。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-003` 切片 `18-003-B` / `CTR-ITEM-18-021` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Application `getCharacterWriteV1`：exact ref → persist-intent。**不覆盖** CharacterSnapshot、list、catalog、binding 存在性、003 整页 |
| 已完成前置 | `WO-ITEM-18-003-A` `done/accepted` |
| 直接后继 | [`WO-ITEM-18-003-C`](./WO-ITEM-18-003-C.md)。001 / 002 / 003 整页仍 blocked。不得把 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 003-A codec + AtomicStore `get` + 19-003-B 姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 003-A persist-intent 落盘 | **closed** |
| `02` public CharacterSnapshot / createdAt | **out of scope** |
| `03` list cursor / catalog / binding 存在性 | **out of scope** |
| `04` 18-001 / 002 / 003 整页 | **out of scope** |

本页关闭 003 leftover 的 **exact-ref get 半边**。003 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 7/7；003-A 回归 6/6；`ARCHITECTURE_VALID`。003 整页仍 `incomplete/blocked`。

## 1. 功能与目标

调用方给出 store + Runtime owner + exact `characterRef`。本刀只读。

- 根闭集：`store`、`runtimeOwner`、`characterRef`
- 禁止键：`execute` / `path` / `cursor` / `permissionSnapshot` / `createdAt` / `updatedAt` / `queryFingerprint` / `owner` / `appId` / `subjectId` / `ownerFingerprint` / `current` / `latest` / `command` / `create` / `update` / `modelBinding` / `modelReasoningEffort` / `sandboxMode` / `permissionProfileRef`
- `store` 必须有 `get`。不要求 `commit`
- extra-key / 非法 store / 非法 owner / 非法 ref：`CHARACTER_INPUT_INVALID`，get=0
- `characterRef` 闭集 `{kind,id,revision}`：`kind="character"`；id 与 001-OWNER 同构；revision 整数 `1..2147483647`，禁 `-0`
- 复用 003-A `CHARACTER_ENTRY_STORE_CODEC`，`kind="character-entry"`，不发明第二 codec
- `store.get({ owner: runtimeOwner, kind, id: characterRef.id, codec })`
- 无行：`CHARACTER_NOT_FOUND`
- 行在，但 `persistIntent.owner` 与 `runtimeOwner` 不是 sameOwner：`CHARACTER_INPUT_INVALID`
- 行在，但 `characterRef.revision !== persistIntent.revision`，或 envelope ref 与请求 id / persist-intent 对不上：`CHARACTER_NOT_FOUND`。**禁止 silent latest**
- Store `get` 抛错：`CHARACTER_INPUT_INVALID`
- 不 persist、不 `commit`、不调 001-OWNER
- 不 import `host/`、`storage/`、`session/**`、`agent/**`、`memory/**`、`model/domain`、`policy/`
- 无 `Date`；不投影 public CharacterSnapshot

成功 `{status:"ok", value:{ persistIntent, characterRef, storeRevision }}`。`characterRef` 取 envelope 已存 ref。

### 1.1 非目标

list；catalog；binding 存在性；CharacterSnapshot；改 003-A 产品；003 整页。

## 2. 必要背景与系统边界

ITEM-18 独占 `character/**` 与 `test/item-18/**`。跨 owner Store miss 与缺行不可区分，一律 `CHARACTER_NOT_FOUND`。不发明 `CHARACTER_SCOPE_DENIED`。

## 3. 架构位置与调用链

```text
getCharacterWriteV1({ store, runtimeOwner, characterRef })
→ 闭集核验
→ store.get character-entry / character-entry-v1
→ owner / exact revision 核验
→ persistIntent + characterRef + storeRevision
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-003.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-003-A.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-003-B.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/application/get-character.ts
packages/sdk/test/fixtures/item-18/get-character.v1.json
packages/sdk/test/item-18/p0/get-character.test.ts
```

禁止改 001 / 002 / 003 整页页首为 ready；禁止改 003-A 产品。fixture `FX-ITEM-18-016`。禁止占用 `FX-ITEM-18-001`～`015`。

## 5. Contract

### CTR-ITEM-18-021

**Surface：** `packages/sdk/src/character/application/get-character.ts#getCharacterWriteV1`。无 public export。

**输入 / 输出：** store + runtimeOwner + exact characterRef → persistIntent + characterRef + storeRevision。

**稳定错误：** `CHARACTER_INPUT_INVALID`、`CHARACTER_NOT_FOUND`。不发 `CHARACTER_STALE_REVISION`。

**Mock / 消费方：** focused `FX-ITEM-18-016`。不要冻 003 整页。

**版本：** `1`。CharacterSnapshot / list / catalog / 003 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host 发网。N/A：secret。只读一行。无 `Date`。不写。跨 owner miss = `CHARACTER_NOT_FOUND`。

## 7. 验收

`get-character.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-016",contractVersion:1,cases:[...]}`。至少：create 后 get 回同一 persistIntent；缺行 `CHARACTER_NOT_FOUND`；extra-key `CHARACTER_INPUT_INVALID` 且 get=0。组合测试再覆盖：update 后按旧 revision get 不得 silent latest；异 runtimeOwner get=`CHARACTER_NOT_FOUND`；003-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/get-character.test.ts packages/sdk/test/item-18/p0/persist-character.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 CharacterSnapshot / list / catalog / 003 整页，或把 18-001 / 18-003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 / 002 / 003 整页保持 blocked。
