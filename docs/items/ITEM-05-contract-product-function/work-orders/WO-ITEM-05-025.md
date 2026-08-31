# WO-ITEM-05-025 public Contract catalog create leftover-pin

> 让 public `runtime.functions.createContract` 把已组装的 Contract catalog 写成 durable 行，随后 `run` 在 Function 已 create 时不再是 `CONTRACT_NOT_FOUND`。不是解冻 `WO-ITEM-05-007`，不是新建 `007-PUBLIC`，不是 public prepare。不把 M2 标 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-05` / `ACT-ITEM-05-025` / `CTR-ITEM-05-182` / `BEH-ITEM-05-027` / focused source + composition create→contract→run |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。实现已落地；Node public create→createContract→run 不再是 `CONTRACT_NOT_FOUND`。01-109 WebView tarball 重跑是后继。05-007 整页仍 `incomplete/blocked`。不把 M2 标 complete |
| 设计复核 | revision 1 fresh scoped A 级 `ACCEPT 0/0/2` |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/2`；DoD focused contract-create `2/2`、function-create `2/2`、production `12/12`、composition `14/14` |
| 风险 / 完成等级 | `A` / `功能可用：public createContract 写入 catalog 后 run 越过 CONTRACT_NOT_FOUND` |
| 直接前置 | `WO-ITEM-05-006`、`WO-ITEM-05-024`、`WO-ITEM-01-026` 均 `done/accepted`；01-109 观察 `CONTRACT_NOT_FOUND` |
| 后继 | `WO-ITEM-01-109` 含本页 tarball persist 已重跑：create→contract→run=`MODEL_RESOLUTION_FAILED`。不把 M2 标 complete；不解锁 05-007 |
| 迁移分类 | `适配复用`：复用 `createContractAdminServiceV1.create` 与已组装 `createContractRepositoryAdapterV1`；vendor copy=`0` |

本页 `ready/done/accepted` 不计 executable buffer。不把 M2 标 complete。

## 1. 功能与目标

01-109 含 05-024 的 WebView persist 已 public `functions.create` 写出 `catalog.get`。随后 `functions.run` 返回 `kind=failed` `CONTRACT_NOT_FOUND`。composition 已经构造 durable `createContractRepositoryAdapterV1`，但 public 只把该对象当 Function source 的 `contracts.get`。consumer 没有 Contract catalog create 表面。

`WO-ITEM-05-007` 整页仍 blocked。**不得**标 ready，**不得**新建 `007-PUBLIC`。本页只 leftover-pin **Contract Admin catalog write**。不新增 Runtime 键；方法挂在已有 `runtime.functions` 上，名为 `createContract`，避免和 Function `create` 撞名。

完成后：public `functions.createContract({ definition, idempotencyKey })` 把 accepted Contract definition 写成 catalog 行并返回 snapshot。同一 Runtime 在 Function 已 create、input/output Contract 均 create 后 `run` 不得再是 `CONTRACT_NOT_FOUND`。未 create 的 Contract ref 仍 `CONTRACT_NOT_FOUND`。run 随后的 attachment/Model 失败是后继缺口。

非目标：007 public prepare；`007-PUBLIC`；新 `runtime.contracts` 键；prompt builder 真 attachment；发网；改 `start()`；解冻 007/008/012；新 package specifier；把 M2 标 complete。

## 2. 必要背景与系统边界

```text
今日
createContractRepositoryAdapterV1   // composition 已有 create/get
→ createM2ProductFunctionSourceV1 只捕获 contracts.get
→ public functions = { run, create }
→ run → contracts.get(input/output ref) → CONTRACT_NOT_FOUND

正确
同一 repository 交给 accepted Contract Admin create
→ public functions = { run, create, createContract }
→ createContract({ definition, idempotencyKey }) → snapshot.ref
→ run 在 Function+Contracts 已写入后不再 CONTRACT_NOT_FOUND
```

05-024 已证明：Admin **不得**在 source factory 构造。本页从 revision 1 就写死同一控制序。owner=ITEM-05 Contract catalog/Admin。composition 已注入完整 contracts repository。

## 3. 架构位置与调用链

```text
createM2ProductFunctionSourceV1
→ 仍只 capture contracts.get 给 run
→ 返回 { run, create, createContract }
createContract(unknown)
→ createContractAdminServiceV1({ repository: originalContractsReceiver })
→ admin.create(unknown)
   closed decode CREATE_KEYS { definition, idempotencyKey }
   → compileContractDefinitionV1
   → repository.create({ resourceId: contractId, compiled, idempotencyKey })
→ frozen snapshot 或抛 Admin 错误
```

`originalContractsReceiver` 是 composition 注入的那份完整 Contract repository Port，不是 `captureMethods` bag。所属层：Function adapter leftover-pin + 已有 Contract Admin/repository。不是 public package 新入口，不是 007 prepare，不是新 Runtime 键。

## 4. 技术逻辑

source factory **继续只 capture `get`** 给 Function/Contract `run` 路径。缺 `get` 仍是既有 factory `FUNCTION_NOT_EXECUTABLE`。factory **不得**要求或 capture `create/update/delete/list`，也 **不得**在构造时调用 Contract Admin。get-only contracts stub 仍能构出 `{ run, create, createContract }`。

`createContract(unknown)` **内部**才 `createContractAdminServiceV1({ repository: originalContractsReceiver })`，再 `admin.create(unknown)`。Admin 五方法检查只在调用 `createContract()` 时发生；get-only stub 上调用 → `CONTRACT_INVALID` 且零写。`resourceId` 只来自 compiled `contractId`。

`createContract` **抛** 006 Contract Admin 错误（`code/retry/recovery` 原样），不要包成 `run` 的 `{ kind: "failed" }`。Function `create` 行为不变。

禁止 `run` 在 miss 时静默 createContract。禁止 composition stub contracts。禁止 Host import Function。禁止改 `default.toml`。禁止改 05-021 `catalogs()` stub。

## 5. Contract

### CTR-ITEM-05-182

- **Surface：** 无新 package specifier，无新 Runtime 键。`M2ProductFunctionSourceV1` 增加 `createContract`。`create` / `run` 不变。
- **输入 / 输出：** `createContract` own enumerable keys 恰好 `definition,idempotencyKey`（Contract Admin `CREATE_KEYS`）。`definition` 交给既有 `compileContractDefinitionV1`。success 返回 Admin snapshot，含 `ref: ExactRef<"contract">`。
- **稳定错误：** `createContract` 抛 006 Contract Admin 错误，不返回 `{ kind: "failed" }`。形状/definition 非法=`CONTRACT_INVALID`。同 key 冲突=`IDEMPOTENCY_CONFLICT`。get-only catalog 上 `createContract()`=`CONTRACT_INVALID` 零写。未 create 的 `run` 仍返回 `CONTRACT_NOT_FOUND`。source factory 构造时不得调用 Admin。
- **Mock / 消费方：** focused factory；01-026 composition 经 public `create` + `createContract` 再 `run`。01-109 WebView。内部 repository.create 不能关闭本条。
- **版本：** `1`。解冻 007 整页、新建 `007-PUBLIC`、静默 seed contracts、新增 `runtime.contracts` 键为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 create→contract→run | Function create + input/output createContract + run | run **不是** `CONTRACT_NOT_FOUND` / `FUNCTION_NOT_FOUND` |
| 负向 未 createContract | Function create 后直接 run | 仍 `CONTRACT_NOT_FOUND` |
| 负向 畸形 | extra-key / 缺 definition | `CONTRACT_INVALID`；零写 |
| 边界 get-only | get-only contracts 上 createContract() | `CONTRACT_INVALID`；factory 仍能构造 |
| 边界 007 父页 | 本页 accepted | 007/008/012 仍 blocked；无 `007-PUBLIC` |
| 恢复 | N/A 本页 | 01-109 后继 WebView persist |
| 并发 | N/A | 复用 Admin CAS |

设计阶段允许：

```text
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/plan.md
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-025.md
docs/items/ITEM-01-repository-governance/roadmap.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-109.md
```

实现阶段额外允许：

```text
packages/sdk/src/function/core/ports/m2-function.ts
packages/sdk/src/function/adapters/m2-function-source.ts
packages/sdk/test/item-05/m2-contract-catalog-create.test.ts
packages/sdk/test/item-01/m2-runtime-composition.test.ts
```

禁止：`WO-ITEM-05-007.md` 页首改 ready；新建 `007-PUBLIC`；`permissions/default.toml`；`m2-model-call-source.ts`；public package 新 export；发网；push。

## 7. 验收

设计-ready：九章存在；`### CTR-ITEM-05-182` 五字段；`check-docs` 0；design review `ACCEPT` Blocker/P1=`0/0`。

实现：

```bash
node --disable-warning=ExperimentalWarning node_modules/vitest/vitest.mjs run \
  packages/sdk/test/item-05/m2-contract-catalog-create.test.ts \
  packages/sdk/test/item-05/m2-function-catalog-create.test.ts \
  packages/sdk/test/item-05/m2-function-production.test.ts \
  packages/sdk/test/item-01/m2-runtime-composition.test.ts
```

`m2-function-production.test.ts` 与 `m2-function-catalog-create.test.ts` 只跑、不改。

DoD：

- [x] public `functions.createContract` 写入 catalog 并返回 `contract` ref
- [x] Function create + input/output createContract 后 `run` 不再是 `CONTRACT_NOT_FOUND`
- [x] 未 createContract 时 `run` 仍 `CONTRACT_NOT_FOUND`
- [x] 05-007 / 05-012 整页仍 `incomplete/blocked`；无 `007-PUBLIC`
- [x] `check-docs` 退出 0
- [x] 不把 M2 标 complete

## 8. 失败与恢复

createContract 失败零行。成功后 run 的 attachment/Model 失败保持既有码，不得改写成 `CONTRACT_NOT_FOUND`。实现失败只回滚 source/adapter 与两个测试文件。

## 9. 开工顺序

1. source `createContract` leftover-pin Contract Admin；factory 仍只 capture get。
2. focused：get-only 仍能构造；createContract() → `CONTRACT_INVALID`。
3. composition：create → createContract×2 → run 非 `CONTRACT_NOT_FOUND`。
4. RC tarball；01-109 persist create→contract→run。
5. 不把 M2 标 complete。

现在的问题：Contract 仓库已在 Runtime 里，但 App 不能 public 写入，所以 run 在 Function 已存在时仍 `CONTRACT_NOT_FOUND`。完成后 App 能 createContract 再 run，越过缺席 Contract catalog。不解冻 007 prepare，不发网。
