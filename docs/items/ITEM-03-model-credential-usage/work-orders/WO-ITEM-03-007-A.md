# WO-ITEM-03-007-A Model Admin Port / Application convergence correction

> Accepted Model catalog行为不变。本 correction 只把Admin Port移入Ports，并把list service/page projection从Domain移到Application。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-007-A` |
| Design anchor / revision | `model-admin-layer-owner-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 唯一前置 | `WO-ITEM-03-005-B` 已 `done/accepted`（共享`admin-registration.ts`串行门已释放） |
| 直接消费者 | ITEM-01 WO-007 architecture gate |

## 1. 功能与目标

创建 `model/ports/model-admin.ts` 成为`ModelCatalogAdminPort`唯一声明 owner；composition实现、Application消费。Domain删除Host `StablePage`与Application service/list page projection，Application从Port `list`返回类型派生页面并承担closed projection。

## 2. 必要背景与系统边界

Current `model-admin.ts`有两条非法edge：Host StablePage与composition admin-registration；`model/domain/model.ts`也因放错层的service/page projection import Host。Model CRUD、purpose singleton、22+19 fixture、ledger/CAS/no-active semantics均不重开。

不新增page type、public facade、registry/Store；不改Provider/credential/freeze/use；不复制ModelCatalogAdminPort。

## 3. 架构位置与调用链

```text
model/domain/model.ts → model/ports/model-admin.ts
                           ↑
model/admin-registration.ts implements
                           ↓
model/application/model-admin.ts projects service/page
```

## 4. 技术逻辑

- Port exact保留create/update/delete/get/list签名；原composition声明删除且不re-export。
- Application以`Awaited<ReturnType<ModelCatalogAdminPort["list"]>>`及其item类型派生页面，不import Host。
- `ModelAdminService`与`projectModelListPage`归Application；Domain保留pure definition/patch/filter/summary/ref/error helpers。
- purpose singleton cursor/error/reconciliation顺序及all 37 executions不变。

## 5. Contract

### CTR-ITEM-03-003

- **Surface：** internal Model Admin Port唯一位于`model/ports/model-admin.ts`；public surface不变。
- **输入 / 输出：** Model CRUD/list/purpose input、snapshot/page/receipt byte semantics不变。
- **稳定错误：** Model/Admin/Runtime codes与priority不变。
- **Mock / 消费方：** Model focused fixture/test、registration composition、architecture scanner。
- **版本：** source-owner correction `1`；catalog/fixture版本不变。

## 6. 行为与边界

Exact write allowlist：

```text
packages/sdk/src/model/ports/model-admin.ts
packages/sdk/src/model/admin-registration.ts
packages/sdk/src/model/application/model-admin.ts
packages/sdk/src/model/domain/model.ts
packages/sdk/test/item-03/model-admin.test.ts
```

禁止修改Credential、Provider、Host、Function、public/package/lock/docs/status；禁止新page declaration或compat shim。

## 7. 验收

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-03/model-admin.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/model/ports/model-admin.ts","packages/sdk/src/model/admin-registration.ts","packages/sdk/src/model/application/model-admin.ts","packages/sdk/src/model/domain/model.ts","packages/sdk/test/item-03/model-admin.test.ts"]
```

```json
["node","scripts/check-architecture.mjs","--verify-only"]
```

```json
["git","diff","--check","--","packages/sdk/src/model/ports/model-admin.ts","packages/sdk/src/model/admin-registration.ts","packages/sdk/src/model/application/model-admin.ts","packages/sdk/src/model/domain/model.ts","packages/sdk/test/item-03/model-admin.test.ts"]
```

DoD：22/22、strict、diff通过；两source findings/三illegal edges消失；Port唯一；Domain无Host；无业务/API漂移。Final independent review=`ACCEPT`，Blocker/P1/P2=`0/0/0`。

## 8. 失败与恢复

若Application无法从Port派生exact page或projection依赖Domain私有state，停止并修订Contract；不得复制StablePage/Port或放宽scanner。失败无durable state。

## 9. 开工顺序

等待005-B accepted；先迁Port，再移动service/projection，最后跑四门并交独立review。
