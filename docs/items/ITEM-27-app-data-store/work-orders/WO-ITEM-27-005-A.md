# WO-ITEM-27-005-A AppData batch compatibility fence

> 唯一开工入口。公共事实以 Contract §0.5.5 / §0.6.6 为准。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-005` 补刀（batch 接 fence） |
| Design anchor / revision | `app-data-batch-fence-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.5.5；§0.6.6；BEH-011 |
| 前置 | 005、006-B `done/accepted` |
| 迁移分类 | `借鉴` 003 可选 fence；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 7/7；005 13/13；006-B 13/13；review Blocker/P1=`0/0`。无 fence 时 005 不变。

**可开始开发。**

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 005 / 006-B | **closed** |
| `02` Operation | **out of scope** |
| `03` 改 006 scan | **out of scope**（本刀不改 compatibility-service） |
| `04` 004 secure fence | **out of scope**（006 scan 仍只接受 metadata） |

## 1. 功能与目标

005 `commit` 与 003 使用同一 `AppDataCompatibilityFencePortV1`。注入 fence 后，`older` / `newer` 在 `commitAtomic` 前 fail closed。未注入时 005 既有 13 行行为不变。

### 1.1 非目标

改 006/003/004 产品语义；改 Memory `commitAtomic`；Operation；public facade。

## 2. 调用链

```text
commit → closed-read → collection ready → validate/reduce
→ fence?.assertWritable(collectionRef)
→ capability → commitAtomic
```

## 3. 允许修改

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-005-A.md
packages/sdk/src/app-data/application/app-data-batch-service.ts
packages/sdk/test/item-27/app-data-batch-fence.test.ts
packages/sdk/test/item-27/fixtures/batch-fence-v1.json
```

禁止改 `app-data-compatibility-service.ts`（只调用）、`errors.ts`、Domain、005 既有 fixture。

`AppDataBatchServiceDepsV1` 追加可选 `fence?: AppDataCompatibilityFencePortV1`（从 `app-data-service.ts` type-import，不要复制第二份 interface）。

控制顺序逐字 §0.5.2 步骤 6 + §0.5.5。

## 4. 验收

`FX-ITEM-27-015` 六行全过。005 既有 13 行回归绿。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-batch-fence.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-batch.test.ts packages/sdk/test/item-27/app-data-compatibility-fence.test.ts
git diff --check -- packages/sdk/src/app-data/application/app-data-batch-service.ts packages/sdk/test/item-27/app-data-batch-fence.test.ts packages/sdk/test/item-27/fixtures/batch-fence-v1.json
```

DoD：六行 + 005/006-B 回归绿；无 fence 时 005 不变；older/newer `commitAtomic=0`；review Blocker/P1=0。

## 5. 开工顺序

1. 确认无 writer 占 `app-data-batch-service.ts`。
2. 加可选 fence，再 fixture/test。
3. 跑 §4。
