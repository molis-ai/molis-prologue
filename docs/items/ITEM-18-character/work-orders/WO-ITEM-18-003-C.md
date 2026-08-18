# WO-ITEM-18-003-C Character list persist-intent page

> 本页是 ACT-ITEM-18-003 的 **003-C** 唯一开工入口。实现者只读本页、CTR-ITEM-18-022、已验收 003-A / 003-B / 001-A。这是一份可独立观察的组合切片：按 Runtime owner 列出 AtomicStore `character-entry` 窗口，Host cursor 原样往返。**不得把 18-001 / 18-002 / 18-003 整页标 ready。** 不得 states 过滤、不得编解码 cursor、不得解析 binding 存在性、不得改 003-A / 003-B 产品。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-003` 切片 `18-003-C` / `CTR-ITEM-18-022` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Application `listCharacterWriteV1`：owner 窗口 + Host token 往返。**不覆盖** states 过滤、CharacterSnapshot、catalog、003 整页 |
| 已完成前置 | `WO-ITEM-18-003-B` / `WO-ITEM-18-001-A` `done/accepted` |
| 直接后继 | 001 / 002 / 003 整页仍 blocked。不得把 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 003-A codec + 001-A limit + 19-003-C 姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 003-A persist + 003-B get | **closed** |
| `02` 001-A `limit 1..200` | **closed** |
| `03` states 过滤 / catalog / binding 存在性 | **out of scope** |
| `04` 18-001 / 002 / 003 整页 | **out of scope** |

本页关闭 003 leftover 的 **raw list 窗口 + cursor 往返半边**。003 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 6/6；003-B 回归 7/7；`ARCHITECTURE_VALID`。003 整页仍 `incomplete/blocked`。

## 1. 功能与目标

调用方给出 store + Runtime owner + `limit`，可选 Host `cursor`。本刀只读。

- 根闭集：`store`、`runtimeOwner`、`limit`；可选 `cursor`
- 禁止键：`execute` / `path` / `permissionSnapshot` / `createdAt` / `updatedAt` / `queryFingerprint` / `owner` / `appId` / `subjectId` / `ownerFingerprint` / `current` / `latest` / `command` / `create` / `update` / `states` / `modelBinding` / `modelReasoningEffort` / `sandboxMode` / `permissionProfileRef`
- 调用方不得提交 `queryFingerprint`。本刀内部计算
- `store` 必须有 `list`
- extra-key / 非法 store / 非法 owner：`CHARACTER_INPUT_INVALID`，list=0
- `limit` 只走一次 001-A `validateCharacterListLimitV1({ limit })`
- `cursor` 若出现：必须是 string，原样交给 Store
- 复用 003-A codec，`kind="character-entry"`
- `queryFingerprint` 写死：tag=`prologue.character.list.v1\0`；`encodeCanonicalJsonValueV1({schemaVersion:1,value:{kind:"character-entry"},limits})`；`sha256Digest(UTF8(tag)||FRAME(encoded.bytes))`。limits 与 19-003-C 相同。encoder invalid → `CHARACTER_INPUT_INVALID`
- Store `CURSOR_INVALID` / `STORAGE_CORRUPT` → `CHARACTER_CURSOR_INVALID`
- 其他 Store 抛错 → `CHARACTER_INPUT_INVALID`
- 行投影：`persistIntent.owner` 非 sameOwner，或 envelope id/kind/revision 对不上 → `CHARACTER_INPUT_INVALID`。**不发明** `CHARACTER_SCOPE_DENIED`
- 不 persist、不调 003-B / 001-OWNER 产品函数
- 不 import `host/`、`storage/`、`session/**`、`agent/**`、`memory/**`、`model/domain`、`policy/`
- 无 `Date`；不投影 CharacterSnapshot；不实现 states 过滤

成功 `{status:"ok", value:{ items, nextCursor? }}`。每项 `{ persistIntent, characterRef, storeRevision }`。

### 1.1 非目标

states 过滤；catalog；binding 存在性；delete/tombstone；改 003-A / 003-B 产品；003 整页。

## 2. 必要背景与系统边界

ITEM-18 独占 `character/**`。list cursor owner 是 ITEM-06 AtomicStore。跨 owner 窗口不相通，空页不是 NOT_FOUND。

## 3. 架构位置与调用链

```text
listCharacterWriteV1({ store, runtimeOwner, limit, cursor? })
→ 001-A limit
→ 内部 list queryFingerprint
→ store.list character-entry
→ 投影 persist-intent 页
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-003.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-003-B.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-003-C.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/application/list-character.ts
packages/sdk/test/fixtures/item-18/list-character.v1.json
packages/sdk/test/item-18/p0/list-character.test.ts
```

禁止改 001 / 002 / 003 整页页首为 ready。fixture `FX-ITEM-18-017`。禁止占用 `FX-ITEM-18-001`～`016`。

## 5. Contract

### CTR-ITEM-18-022

**Surface：** `packages/sdk/src/character/application/list-character.ts#listCharacterWriteV1`。无 public export。

**输入 / 输出：** store + runtimeOwner + limit + optional cursor → persist-intent 页 + optional nextCursor。

**稳定错误：** `CHARACTER_INPUT_INVALID`、`CHARACTER_CURSOR_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-18-017`。不要冻 003 整页。

**版本：** `1`。states 过滤 / CharacterSnapshot / catalog / 003 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host 发网。N/A：secret。只读窗口。无 `Date`。cursor 单次使用，重放发 `CHARACTER_CURSOR_INVALID`。

## 7. 验收

`list-character.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-017",contractVersion:1,cases:[...]}`。至少：空页；extra-key `CHARACTER_INPUT_INVALID` 且 list=0；非法 limit。组合测试再覆盖：两条 create 后第一页 + cursor 第二页；同一 cursor 重放 `CHARACTER_CURSOR_INVALID`；003-B 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/list-character.test.ts packages/sdk/test/item-18/p0/get-character.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 states 过滤 / catalog / 003 整页，或把 18-001 / 18-003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 / 002 / 003 整页保持 blocked。
