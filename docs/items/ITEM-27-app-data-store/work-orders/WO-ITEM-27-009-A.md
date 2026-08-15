# WO-ITEM-27-009-A source-internal AppData application module

> 唯一开工入口。公共事实以 Contract §0.9.1 / CTR-ITEM-27-011 为准。本页不激活 public facade，不写 27-008 Host。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-009` 第一刀（internal module） |
| Design anchor / revision | `app-data-application-module-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.9.1；CTR-011；BEH-001 |
| 前置 | 002–007-C、002-B `done/accepted` |
| 迁移分类 | `借鉴` 002 factory；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 5/5；002/003 回归 46/46；review Blocker/P1=`0/0`。无 public/composition/008。

**可开始开发。**

## 1. 功能与目标

一个 source-internal factory 用同一 owner/store/clock/attachments 装配已验收的 collections / records / batches / compatibility / portability。调用方不必手拼六套 deps。不进入 `@prologue/sdk`，不加 `composition/app-data-module.ts`（那是全量 009）。

### 1.1 非目标

public facade、API Report、Operation、27-008 Host、`app-data@1`、SecureContent 装配（缺 Host port）、把 009 整页标 ready。

## 2. 必要背景与系统边界

001–007-C / 002-B 已 accepted。009 全量依赖 008 Operation 与 ITEM-01 export。本刀只做 application 装配。N/A：12-005、27-008。

## 3. 架构位置与调用链

```text
createAppDataApplicationModule
→ createAppDataCollectionRegistryService
→ createAppDataRecordService
→ createMemoryAppDataAtomicHeaderCommit + createAppDataBatchService
→ createAppDataCompatibilityService
→ createAppDataPortabilityService（注入 batches）
→ frozen module
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-009-A.md
packages/sdk/src/app-data/application/app-data-application-module.ts
packages/sdk/test/item-27/app-data-application-module.test.ts
packages/sdk/test/item-27/fixtures/application-module-v1.json
```

禁止改 002–007 产品文件、`public/**`、`composition/**`、`host/**`、`crates/**`、roadmap。

控制顺序逐字 §0.9.1.2。

## 5. Contract

### CTR-ITEM-27-011

**Surface：** `createAppDataApplicationModule`。无 public export。

**输入 / 输出：** deps 闭集 `owner,runtimeInstanceId,store,clock,attachments`，可选 `fence`。输出五服务：`collections,records,batches,compatibility,portability`。`atomicBatch` 只内部注入，不出现在 module。无 SQL/path/key。

**稳定错误：** 非法 deps → `RUNTIME_OPTIONS_INVALID`（factory throw）。业务错误仍走各服务既有码。

**Mock / 消费方：** Memory AtomicStore + VirtualClock。直接消费者是本 Item test harness。

**版本：** `1`。public composition / Operation 为后继 009。

## 6. 行为与边界

装配后一条 metadata 竖切：register → create → exportInventory → purgeHeaders → purgeCollection 必须成功。N/A：Host 加密。安全：fixture 无正文。

## 7. 验收

`FX-ITEM-27-020` 五行全过。002/003 回归绿。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-application-module.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/collection-registry.test.ts packages/sdk/test/item-27/app-data-record.test.ts
git diff --check -- packages/sdk/src/app-data/application/app-data-application-module.ts packages/sdk/test/item-27/app-data-application-module.test.ts packages/sdk/test/item-27/fixtures/application-module-v1.json
```

DoD：五行绿；无 public/composition 文件；review Blocker/P1=0。

## 8. 失败与恢复

若必须写 public export、Operation 或 27-008，停止 `contract_review`。

## 9. 开工顺序

1. 写 module factory。
2. fixture + 竖切测试。
3. 跑 §7。
