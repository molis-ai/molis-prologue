# WO-ITEM-27-006-B AppData compatibility fence（无 Operation）

> 唯一开工入口。公共事实以 Contract §0.6.6 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-006` 第二刀（fence） |
| Design anchor / revision | `app-data-compatibility-fence-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.6.6；CTR-006/009；BEH-011 + §1.8.1 |
| 前置 | 001–006 `done/accepted` |
| 迁移分类 | `借鉴 + 全新实现`；006 scan / 003 persist `借鉴`；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 13/13；006/003 回归 36/36；review Blocker/P1=`0/0`。无 Operation。无 fence 时 003 行为不变。

**可开始开发。**

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 001–006 | **closed** |
| `02` Operation / lease | **out of scope** |
| `03` Domain collection state 落盘 | **out of scope**（002 禁止） |
| `04` 005 batch fence | **out of scope** |
| `05` 跑 migrator / 半迁移 | **out of scope** |
| `06` Contract §0.6.6 | **closed** |

## 1. 功能与目标

scan 之后留下可执行的写门闩：`older` 挡新写（`APP_DATA_MIGRATION_REQUIRED`），`newer` fail closed（`APP_DATA_COLLECTION_INCOMPATIBLE`），`open` 不挡。003 只在调用方注入 `fence` 时 enforce。未 apply 的 collection 对旧 003 测试零行为变化。

### 1.1 非目标

Operation、migrator、Domain collection reducer 落盘、005 batch、public facade、改 006 scan/isolate 语义、改 002 inspect。

## 2. 必要背景

006 只报告、不挡 003。002 不持久化 `migration_required` 行。本刀用独立 generic store kind，不发明 Host command。

## 3. 调用链

```text
applyFence → scan → store.commit(kind=app-data-compatibility-fence)
assertWritable → store.get fence → ok | MIGRATION_REQUIRED | INCOMPATIBLE
003 create/update/delete →（可选）fence.assertWritable → 原 003 路径
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-006-B.md
packages/sdk/src/app-data/application/app-data-compatibility-service.ts
packages/sdk/src/app-data/application/app-data-service.ts
packages/sdk/test/item-27/app-data-compatibility-fence.test.ts
packages/sdk/test/item-27/fixtures/compatibility-fence-v1.json
```

禁止改 Domain、002、004、005、007、`errors.ts`（无新码）、006 既有 fixture、roadmap。

003 只追加可选 `fence?`，并在 create/update/delete 的 collection ready 之后、`store.commit` 之前调用。get/list 零改动。未注入 fence 时 003 既有 23 行必须仍过。

kind 字面 `app-data-compatibility-fence`。codec 可放在 compatibility-service 内，不要改 `record-store-codec.ts`。禁止 `commit(null)`。

控制顺序逐字 §0.6.6。

## 5. Contract

- **Surface：** 006 service 追加 `applyFence` / `readFence` / `assertWritable`。003 可选 `fence`。
- **错误：** 既有码。无新码。
- **版本：** fence schema `1`。把 fence 改成 Operation 为 breaking。

## 6. 行为与边界

适用 BEH-011 fail closed。N/A：migrator、Operation。并发：同 collection 两 applyFence 一 winner。安全：fence value 无 metadata/body/owner 原文。

## 7. 验收

`FX-ITEM-27-013` 十行全过。003 回归 23/23。006 回归 13/13。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-compatibility-fence.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-compatibility.test.ts packages/sdk/test/item-27/app-data-record.test.ts
git diff --check -- packages/sdk/src/app-data/application/app-data-compatibility-service.ts packages/sdk/src/app-data/application/app-data-service.ts packages/sdk/test/item-27/app-data-compatibility-fence.test.ts packages/sdk/test/item-27/fixtures/compatibility-fence-v1.json
```

DoD：十行 + 003/006 回归绿；无 fence 时 003 行为不变；有 fence 时 older/newer 挡写、get 仍可读；无 Operation；review Blocker/P1=0。

## 8. 失败与恢复

若必须改 002 Admin 状态机或创建 Operation，停止 `contract_review`。

## 9. 开工顺序

1. 确认无其他 writer 占 `app-data-service.ts` / `app-data-compatibility-service.ts`。
2. 先 fence 方法，再 003 可选注入，再 fixture/test。
3. 跑 §7。
