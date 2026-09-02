# WO-ITEM-18-003-G Character replaceBindings persist-intent store

> 本页是 ACT-ITEM-18-003 的 **003-G** 唯一开工入口。实现者只读本页、CTR-ITEM-18-032、已验收 [`001-BINDING`](./WO-ITEM-18-001-BINDING.md) 与 003-A / 003-F。这是一份可独立观察的组合切片：先 001-BINDING，再把 `replaceBindings` persist-intent CAS 进同一 `character-entry` 行。**不得把 18-001 / 18-002 / 18-003 整页标 ready。** 不得 live resolver、不得 `modelBinding`、不得改 001-BINDING / 003-F 产品。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-003` 切片 `18-003-G` / `CTR-ITEM-18-032` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT-WITH-P2`；Blocker/P1=`0/0`；P2=`2`（create/update replay 拒 replaceBindings 未测；成功路径未再 get lastCommand，later）；focused 6/6 + 003-A 6/6 + BINDING 11/11；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Application `persistCharacterBindingWriteV1`：BINDING → AtomicStore CAS。**不覆盖** live resolver、catalog、003 整页 |
| 已完成前置 | `WO-ITEM-18-001-BINDING` / `WO-ITEM-18-003-A` / `WO-ITEM-18-003-F` `done/accepted` |
| 直接后继 | 001 / 002 / 003 整页仍 blocked。不得把 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 001-BINDING + 003-F persist 姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-BINDING persist-intent | **closed** |
| `02` 003-A / 003-F character-entry codec | **closed**（本刀只扩 `lastCommand.command` 含 `replaceBindings`） |
| `03` live Skill/Tool/MCP Port / catalog | **out of scope** |
| `04` 18-001 / 003 整页 | **out of scope** |

本页关闭 003 leftover 的 **binding persist-intent 可 durable 半边**。003 整页仍 blocked。catalog / `disabled→tombstoned` 仍开。

## 1. 功能与目标

调用方给出 store + 001-BINDING 输入（**不带 `current`**）。本刀从 Store 读 current，再 BINDING，再 CAS。

- 根闭集：`store`、`runtimeOwner`、`command`、`replaceBindings`、`resolvedTargets`
- `command` 必须是 `"replaceBindings"`
- 禁止键同 001-BINDING，外加 `current`、`create`、`update`、`delete`、`disable`、`enable`
- `store` 必须有 `get` / `commit`
- extra-key / 非法 store：`CHARACTER_INPUT_INVALID`，BINDING=0，写 0
- id=`replaceBindings.characterRef.id`；无行 → `CHARACTER_INPUT_INVALID`
- 有行：envelope 还原成 BINDING `current` 再调 001-BINDING
- BINDING 错误原样返回，写 0（含 missing/stale/denied）
- 同 key + 同 fingerprint replay：写 0
- 成功 CAS：`expectedRevision`=stored ref.revision
- envelope 同 003-A，但 `lastCommand.command="replaceBindings"`
- 成功 `characterRef.revision`=`persistIntent.revision`
- Store `REVISION_CONFLICT` → `CHARACTER_STALE_REVISION`
- 不 import `host/`、`storage/`、`session/**`、`agent/**`、`memory/**`、`skill/**`、`tool/**`
- 无 `Date`；不 live resolve

成功 `{status:"ok", value:{ persistIntent, characterRef, storeRevision }}`。

003-A codec 只扩 `lastCommand.command` 含 `"replaceBindings"`，以及 `persistIntent` 联合 `CharacterBindingPersistIntentV1`。create/update replay 若 `persistIntent.command==="replaceBindings"` 必须拒绝。不改 001-BINDING / 003-F 产品行为。

### 1.1 非目标

live resolver；catalog；`modelBinding`；改 001-BINDING / 003-F 产品行为；003 整页。

## 2. 必要背景与系统边界

必须沿用 `kind="character-entry"` / `codecId="character-entry-v1"`。resolvedTargets 仍由调用方注入，与 001-BINDING 相同。

## 3. 架构位置与调用链

```text
persistCharacterBindingWriteV1({
  store, runtimeOwner, command:"replaceBindings", replaceBindings, resolvedTargets
})
→ get character-entry
→ 001-BINDING（带 current）
→ store.commit
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-BINDING.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-003.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-003-G.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/application/persist-character.ts
packages/sdk/src/character/application/persist-bindings.ts
packages/sdk/test/fixtures/item-18/persist-bindings.v1.json
packages/sdk/test/item-18/p0/persist-bindings.test.ts
```

fixture `FX-ITEM-18-026`。禁止占用 `FX-ITEM-18-001`～`025`。禁止把 001 / 003 整页标 ready。

## 5. Contract

### CTR-ITEM-18-032

**Surface：** `packages/sdk/src/character/application/persist-bindings.ts#persistCharacterBindingWriteV1`。无 public export。

**输入 / 输出：** store + BINDING 输入（无 current）→ replaceBindings persistIntent + characterRef + storeRevision。

**稳定错误：** BINDING 码 + `CHARACTER_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-18-026`。测试注入 `createAtomicStoreKernel`。001-BINDING / 003-A 回归。不要冻 003 整页。

**版本：** `1`。live Port / 003 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host 发网。N/A：secret。只写一行。无 `Date`。

## 7. 验收

`persist-bindings.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-026",contractVersion:1,cases:[...]}`。至少：create 后再 replaceBindings 落盘 `command=replaceBindings`；extra-key 写 0。组合：missing 目标写 0；同 key replay 写 0；003-A / 001-BINDING 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/persist-bindings.test.ts packages/sdk/test/item-18/p0/persist-character.test.ts packages/sdk/test/item-18/p0/binding-write.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 live Port / catalog / 标 003 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认本页 `ready / ready`。001 / 003 整页仍 blocked。
2. 扩 codec + 新建 persist-bindings + FX-026 + focused。
3. 跑 §7。不得 commit。
