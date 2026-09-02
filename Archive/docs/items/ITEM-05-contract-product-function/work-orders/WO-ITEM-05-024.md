# WO-ITEM-05-024 public Function catalog create leftover-pin

> 让 public `runtime.functions.create` 把已组装的 Product Function catalog 写成 durable 行，随后 `run` 对同一 ref 不再是 `FUNCTION_NOT_FOUND`。不是解冻 `WO-ITEM-05-007` 整页，不是新建 `007-PUBLIC`，不是 public prepare/execute。不把 M2 标 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-05` / `ACT-ITEM-05-024` / `CTR-ITEM-05-181` / `BEH-ITEM-05-026` / focused source + composition create→run |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。实现已落地；Node public create 后再 run 同一 ref 不是 `FUNCTION_NOT_FOUND`。01-109 WebView tarball 重跑是后继。05-007 整页仍 `incomplete/blocked`。不把 M2 标 complete |
| 设计复核 | revision 1 纠偏后 fresh scoped A 级 `ACCEPT 0/0/3` |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/3`；DoD focused catalog-create `2/2`、production `12/12`（只跑不改）、composition `14/14` |
| 风险 / 完成等级 | `A` / `功能可用：public create 写入 catalog 后 run 越过 FUNCTION_NOT_FOUND` |
| 直接前置 | `WO-ITEM-05-006`、`WO-ITEM-05-021`、`WO-ITEM-01-026`、`WO-ITEM-02-048` 均 `done/accepted`；01-109 观察 `FUNCTION_NOT_FOUND` |
| 后继 | `WO-ITEM-01-109` 用含本页的 RC tarball 重跑 persist；不把 M2 标 complete；不解锁 05-007 / 05-008 / 05-012 整页 |
| 迁移分类 | `适配复用`：复用 `createProductFunctionAdminServiceV1.create` 与已组装 `createProductFunctionRepositoryAdapterV1`；vendor copy=`0` |

本页 `ready/done/accepted` 不计 executable buffer。不把 M2 标 complete。

## 1. 功能与目标

01-109 scratch WebView 已 `createRuntime` ready。harness 直接 `functions.run({ functionRef: catalog.get rev 1 })`，得到 `kind=failed` `FUNCTION_NOT_FOUND`。composition 已经构造 durable `createProductFunctionRepositoryAdapterV1`，但 public `runtime.functions` 只投影 `createM2ProductFunctionSourceV1.run`（factory 只捕获 `get`）。consumer 没有 catalog create 表面。

`WO-ITEM-05-007` 整页仍是 public prepare/run leftover，外国事实未关，**不得**标 ready，**不得**新建 `007-PUBLIC`。本页只 leftover-pin **Admin catalog write**。

完成后：public `functions.create({ definition, idempotencyKey })` 把 accepted definition 写成 catalog 行并返回 snapshot。同一 Runtime 再 `run({ functionRef: snapshot.ref })` 不得再是 `FUNCTION_NOT_FOUND`。未 create 的 ref 仍 `FUNCTION_NOT_FOUND`。run 随后的 Contract/attachment/Model 失败是后继缺口。

非目标：007 public prepare；`007-PUBLIC`；Contract catalog create；prompt builder 真 attachment；发网；改 `start()`；解冻 007/008/009/012/013；新 package specifier；把 M2 标 complete。

## 2. 必要背景与系统边界

```text
今日
createProductFunctionRepositoryAdapterV1   // composition 已有 create/get
→ createM2ProductFunctionSourceV1 只捕获 get
→ public functions = { run }
→ run → functions.get(catalog.get) → FUNCTION_NOT_FOUND

正确
同一 repository 交给 accepted Admin create
→ public functions = { run, create }
→ create({ definition, idempotencyKey }) → snapshot.ref
→ run({ functionRef: snapshot.ref }) 不再 FUNCTION_NOT_FOUND
```

Node composition 测试已经用 **内部** repository.create 证明 create 后 run 不是 `FUNCTION_NOT_FOUND`。本页把同一写路径投影到 public 对象。owner=ITEM-05 catalog/Admin。composition 已注入完整 repository，本页不改 Host/ACL。

## 3. 架构位置与调用链

```text
createM2ProductFunctionSourceV1
→ 仍只 capture functions.get 给 run
→ 返回 { run, create }
create(unknown)
→ createProductFunctionAdminServiceV1({ repository: originalReceiver })
→ admin.create(unknown)
   closed decode CREATE_KEYS { definition, idempotencyKey }
   → compileProductFunctionDefinitionV1
   → repository.create({ resourceId: functionId, compiled, idempotencyKey })
→ frozen snapshot 或抛 Admin 错误
```

`originalReceiver` 是 composition 注入的那份完整 repository Port，不是 `captureMethods` 的 `{ receiver, methods }` bag。所属层：Function adapter leftover-pin + 已有 Admin/repository。不是 public package 新入口，不是 007 prepare Application，不是 composition 第二 catalog。

## 4. 技术逻辑

source factory **继续只 capture `get`** 给 `run`。缺 `get` 仍是既有 factory `FUNCTION_NOT_EXECUTABLE`。factory **不得**要求或 capture `create/update/delete/list`，也 **不得**在构造时调用 Admin。get-only catalog stub 仍能构出 `{ run, create }`。

`create(unknown)` **内部**才 `createProductFunctionAdminServiceV1({ repository: originalReceiver })`，再 `admin.create(unknown)`。originalReceiver 必须是注入对象本身。Admin 五方法检查只在调用 `create()` 时发生；get-only stub 上调用 `create()` → `FUNCTION_INVALID` 且零写。`resourceId` 只来自 compiled `functionId`。

`create` **抛** 006 Admin 错误（`code/retry/recovery` 原样），不要包成 `run` 的 `{ kind: "failed" }`。同一 facade 上 create 抛、run 返回 terminal，允许。

禁止把 `run` 在 miss 时静默 create。禁止 composition stub catalog.get。禁止 Host `src/host` import Function。禁止改 `default.toml`。禁止改 05-021 production catalogs() stub。

## 5. Contract

### CTR-ITEM-05-181

- **Surface：** 无新 package specifier。`runtime.functions` 仍是 Runtime 上的 unknown facade；本页只给该对象增加 `create`。`M2ProductFunctionSourceV1` 增加 `create`。
- **输入 / 输出：** `create` own enumerable keys 恰好 `definition,idempotencyKey`，与 Admin `CREATE_KEYS` 相同。`definition` 交给既有 compiler。success 返回 Admin snapshot（含 `ref: ExactRef<"product-function">`）。`run` 输入输出不变。
- **稳定错误：** `create` 抛 006 Admin 错误，不返回 `{ kind: "failed" }`。形状/definition 非法=`FUNCTION_INVALID`。同 key 冲突=`IDEMPOTENCY_CONFLICT`。get-only catalog 上调用 `create()`=`FUNCTION_INVALID` 零写。缺席 `get` 的 `run` 仍返回 `FUNCTION_NOT_FOUND`。
- **Mock / 消费方：** focused factory + 01-026 composition 的 public `functions.create` 后 `run`。01-109 WebView 是产品消费者。内部 repository.create 不能单独关闭本条。
- **版本：** `1`。把 007 prepare 包成 public、解冻 007 整页、静默 seed catalog.get 为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 create→run | 合法 definition + 同 Runtime run(snapshot.ref) | create 得 ref；run **不是** `FUNCTION_NOT_FOUND` |
| 负向 未 create | 直接 run `catalog.get` rev 1 | 仍 `FUNCTION_NOT_FOUND` |
| 负向 畸形 create | extra-key / 缺 definition | `FUNCTION_INVALID`；catalog 零写 |
| 边界 idempotent | 同 definition + 同 idempotencyKey | 同一 snapshot.ref |
| 边界 007 父页 | 本页 accepted | 007/008/012 整页仍 blocked；无 `007-PUBLIC` |
| 恢复 | 同 sqlite 第二进程 get/run 该 ref | 不因缺 create 表面而 NOT_FOUND（01-109 后继观察） |
| 并发 | N/A | 复用 Admin CAS；本页不新锁 |

设计阶段允许：

```text
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/plan.md
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-024.md
docs/items/ITEM-01-repository-governance/roadmap.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-109.md
```

实现阶段额外允许：

```text
packages/sdk/src/function/core/ports/m2-function.ts
packages/sdk/src/function/adapters/m2-function-source.ts
packages/sdk/test/item-05/m2-function-catalog-create.test.ts
packages/sdk/test/item-01/m2-runtime-composition.test.ts
```

禁止：`WO-ITEM-05-007.md` 页首改 ready；新建 `007-PUBLIC`；`permissions/default.toml`；`m2-model-call-source.ts`；public package 新 export；发网；push。

## 7. 验收

设计-ready：九章存在；`### CTR-ITEM-05-181` 五字段；`check-docs` 0；design review `ACCEPT` Blocker/P1=`0/0`。

实现：

```bash
node --disable-warning=ExperimentalWarning node_modules/vitest/vitest.mjs run \
  packages/sdk/test/item-05/m2-function-catalog-create.test.ts \
  packages/sdk/test/item-05/m2-function-production.test.ts \
  packages/sdk/test/item-01/m2-runtime-composition.test.ts
```

`m2-function-production.test.ts` 只跑、不改，锁住 get-only factory 仍能构造。

DoD：

- [x] public `functions.create` 写入 catalog 并返回 `product-function` ref
- [x] 同 Runtime 对该 ref `run` 不再是 `FUNCTION_NOT_FOUND`
- [x] 未 create 的 `catalog.get` 仍 `FUNCTION_NOT_FOUND`
- [x] 05-007 / 05-012 整页仍 `incomplete/blocked`；无 `007-PUBLIC`
- [x] `check-docs` 退出 0
- [x] 不把 M2 标 complete

## 8. 失败与恢复

create 失败零行。create 成功后 run 的 Contract/Model 失败保持既有码，不得改写成 `FUNCTION_NOT_FOUND`。实现失败只回滚 source/adapter 与两个测试文件。

## 9. 开工顺序

1. source `create` leftover-pin Admin。
2. focused：create→run 非 NOT_FOUND；未 create 仍 NOT_FOUND。
3. composition 用 public `functions.create` 替换内部 repository.create 证明。
4. RC tarball；01-109 persist 先 create 再 run。
5. 不把 M2 标 complete。

现在的问题：catalog 仓库已在 Runtime 里，但 App 不能 public 写入，所以 `catalog.get` 永远 NOT_FOUND。完成后 App 能 create 再 run，越过缺席 catalog。不解冻 007 prepare，不发网。
