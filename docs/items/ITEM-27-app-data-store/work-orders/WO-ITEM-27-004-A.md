# WO-ITEM-27-004-A AppData secure commit compatibility fence

> 唯一开工入口。公共事实以 Contract §0.4.5 / §0.6.6 为准。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-004` 补刀（secure commit 接 fence） |
| Design anchor / revision | `app-data-secure-commit-fence-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.4.5；§0.6.6；§1.6.1；BEH-011 |
| 前置 | 004、006-B、006-D `done/accepted` |
| 迁移分类 | `借鉴` 003/005-A 可选 fence；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 7/7；004 8/8；006-D 3/3；review Blocker/P1=`0/0`。无 fence 时 004 不变。

**可开始开发。**

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004 / 006-B / 006-D | **closed**（006-D 已让 applyFence 打在 secure collection 上） |
| `02` 12-005 / 27-008 | **N/A**（本刀不发明 Host sandbox / AppDataCommitPort） |
| `03` Operation / ResultResource / `write()` | **out of scope** |

## 1. 功能与目标

004 create/replace/purge 与 003/005-A 使用同一 `AppDataCompatibilityFencePortV1`。注入 fence 后，`older` / `newer` 在 `beginStage` 与 header commit 前 fail closed。未注入时 004 既有 8 focused + 10 fixture 行行为不变。

### 1.1 非目标

改 006 scan/isolate 语义；改 004 unpublished 顺序；Host command；public facade。

## 2. 调用链

```text
create/replace/purge
→ closed-read → ready secure collection → validate metadata/body
→ fence?.assertWritable(collectionRef)
→ beginStage（purge 跳过）→ header commit → publish
```

## 3. 允许修改

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-004-A.md
packages/sdk/src/app-data/application/secure-record-commit-service.ts
packages/sdk/test/item-27/secure-commit-fence.test.ts
packages/sdk/test/item-27/fixtures/secure-commit-fence-v1.json
```

禁止改 `secure-record-commit.test.ts` / `secure-record-commit-v1.json`、`app-data-compatibility-service.ts`（只调用）、`errors.ts`、Domain。

`AppDataSecureRecordCommitDepsV1` 追加可选 `fence?: AppDataCompatibilityFencePortV1`，从 `./app-data-service.js` type-import。

控制顺序逐字 §0.4.2 步骤 4 + §0.4.5。

## 4. 验收

`FX-ITEM-27-016` 六行全过。004 既有 focused 回归绿。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/secure-commit-fence.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/secure-record-commit.test.ts packages/sdk/test/item-27/app-data-fence-dataclass.test.ts
git diff --check -- packages/sdk/src/app-data/application/secure-record-commit-service.ts packages/sdk/test/item-27/secure-commit-fence.test.ts packages/sdk/test/item-27/fixtures/secure-commit-fence-v1.json
```

DoD：六行 + 004/006-D 回归绿；无 fence 时 004 不变；older/newer stage=0 store=0；无 `write()`；review Blocker/P1=0。

## 5. 开工顺序

1. 确认无 writer 占 `secure-record-commit-service.ts`。
2. 加可选 fence，再 fixture/test。
3. 跑 §4。
