# WO-ITEM-27-006-D compatibility fence 覆盖全部 ready dataClass

> 唯一开工入口。本刀只放宽 scan/applyFence 的 collection dataClass，让后继 004 fence 能用。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-006` 第四刀 |
| Design anchor / revision | `app-data-fence-any-dataclass-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 前置 | 006 / 006-B `done/accepted` |
| 迁移分类 | `借鉴` 006-B；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 3/3；006/006-B 回归 26/26；review Blocker/P1=`0/0`。isolate 仍只 metadata。

**可开始开发。** 不得与 005-A 抢文件：本刀只改 `app-data-compatibility-service.ts`。005-A 只改 `app-data-batch-service.ts`。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 006-B | **closed** |
| `02` isolate 扩到 secure body | **out of scope**（isolate 仍只 metadata） |
| `03` 004 接线 | **out of scope**（本刀只让 applyFence 能打在 secure collection 上） |

## 1. 目标

`scan` / `applyFence` / `assertWritable` / `readFence` 接受任何 ready collection（`metadata | secure_content | mixed`）。`isolate` 仍拒绝非 metadata（保持 006 第一刀）。

## 2. 允许修改

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-006-D.md
packages/sdk/src/app-data/application/app-data-compatibility-service.ts
packages/sdk/test/item-27/app-data-fence-dataclass.test.ts
```

禁止改 003/004/005 产品文件、`errors.ts`、Domain。

`scan`/`applyFence` 的 collection 闸：ready 即可，去掉 `dataClass==="metadata"`。`isolate` 保留 metadata-only。

## 3. 验收

至少 3 个 focused 测试：
- `secure_content` ready collection + applyFence → `open`
- 同 collection isolate → `APP_DATA_RECORD_INVALID`
- metadata 回归：006-B `CAS-01` 形仍 `open`

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-fence-dataclass.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-compatibility-fence.test.ts packages/sdk/test/item-27/app-data-compatibility.test.ts
```

DoD：三测绿；006/006-B 回归绿；isolate 仍拒 secure；review Blocker/P1=0。
