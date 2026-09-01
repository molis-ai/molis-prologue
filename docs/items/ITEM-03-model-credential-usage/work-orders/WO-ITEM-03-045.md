# WO-ITEM-03-045 JSC thrown Error extra keys leftover-pin

> 让 ITEM-03 catalog/Resolution 错误闭集解码忽略 JavaScriptCore 在 `new Error` 上注入的非枚举 `line`/`column`/`sourceURL`，使 WebView 空 catalog 给出 `MODEL_RESOLUTION_AMBIGUOUS` / `MODEL_REF_STALE`。049/050 已让 freeze 缺行与 catalog 空 list/get 成为 JS `null`/空页；正码仍 recon 是因为 `isModelError` / Admin 解码要求 exact own keys。不是改 Host、不是解冻 05-007、不是改分类表把 recon 当成功。Memory Host 不能关闭本切片。不得把 M2 标 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-03` / `ACT-ITEM-03-045` / `CTR-ITEM-03-101` / `BEH-ITEM-03-065` / focused catalog/admin error decode |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused `22/22` + adapters `139/139` + compose `6/6`。干净 persist purpose=`MODEL_RESOLUTION_AMBIGUOUS`、exact=`MODEL_REF_STALE`。不把 M2 标 complete |
| 设计复核 | revision 1 fresh scoped A 级 `ACCEPT 0/0/1`；P2：不要改 `acceptedModelRuntimeErrorCode` rebuilt 逐键比对，Runtime JSC 不是本页 DoD |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/0` |
| 风险 / 完成等级 | `A` / `功能可用：WebView 空 catalog purpose=AMBIGUOUS、exact=STALE；Host execute 仍 0；smoke 仍 not_run` |
| 直接前置 | `WO-ITEM-03-044`、`WO-ITEM-02-049`、`WO-ITEM-02-050` 均 `done/accepted`；diag051 persist Host 已 null/空页 |
| 后继 | 01-109 persist 观察；不解冻 03-012/018/019/05-007；不把 M2 标 complete |
| 迁移分类 | `适配复用`：复用已冻结 Admin `RESOURCE_NOT_FOUND`→`MODEL_NOT_FOUND`→`AMBIGUOUS`/`STALE` 表；vendor copy=`0` |

本页计入 executable buffer，直到 accepted。command/ACL/public 增量=0。

## 1. 功能与目标

干净 WebView persist（`observe-run-diag051-persist.json`）在 050 之后：

- freeze `get:frozen-resource-bundle` raw `valueType=null`，decoded JS `null` → `{kind:"absent"}`
- purpose 下一步 `list:model` 空页 `{items,snapshotDigest}` decoded ok，`itemCount=0`
- exact 下一步 `get:model` id=`model:model-1` decoded JS `null`

Host 投影已正确。Node Memory Host 同一 composition 已是 `MODEL_RESOLUTION_AMBIGUOUS` / `MODEL_REF_STALE`。WebView 仍 `kind=reconciliation_required` `stage=resolution`。

JSC `new Error` 在构造时注入非枚举 own keys `line`/`column`/`sourceURL`（diag051b：native `["message","line","column","sourceURL","stack"]`；frozen ModelAdminError 仍带这三键）。`isModelError` 要求 exact `name,message,stack,code,retry,recovery`；`acceptedModelAdminErrorCode` 允许表不含这三键。因此：

- catalog get `envelope===null` → `createAdminError({code:"RESOURCE_NOT_FOUND",kind:"model"})` 无法被解码 → `RECONCILIATION_REQUIRED`
- empty purpose page → `createModelAdminError("MODEL_NOT_FOUND")` 无法被 `isModelError` 认领 → `mapModelAdminError` → `RECONCILIATION_REQUIRED`
- `mapPurposeLookupError` / `mapModelLookupError` 再把该码收成 recon

完成后：带 JSC 三键的 `RESOURCE_NOT_FOUND` / `MODEL_NOT_FOUND` 仍投影 `AMBIGUOUS`（purpose）与 `STALE`（exact）。enumerable 或未知 extra 键仍 recon。不改 Host。不改 freeze 映射表把 freeze `RESOURCE_NOT_FOUND` 当 absent。

非目标：解冻 05-007；改 `createAdminError`（ITEM-06）；改 `isModelResolutionError`（已不查 exact keys）；发网；M2 complete。

## 2. 必要背景与系统边界

```text
今日（WebView JSC）
atomicGet 缺行 = null；list 空页 ok
→ Admin RESOURCE_NOT_FOUND / ModelAdminError MODEL_NOT_FOUND
→ own keys 含 line/column/sourceURL
→ isModelError / acceptedModelAdminErrorCode 失败
→ RECONCILIATION_REQUIRED → prepare stage=resolution recon

正确
忽略非枚举 line/column/sourceURL
→ MODEL_NOT_FOUND 仍认领
→ purpose AMBIGUOUS；exact STALE
```

owner=ITEM-03 catalog/Resolution 错误解码。Host 已闭合。049/050 不是本页。

## 3. 架构位置与调用链

```text
catalog get null
  → queries.get createAdminError RESOURCE_NOT_FOUND
  → mapModelCatalogAdminAdapterError / acceptedModelAdminErrorCode
  → MODEL_NOT_FOUND
  → mapModelLookupError → MODEL_REF_STALE

purpose list 空页
  → getPurposeBinding createModelAdminError MODEL_NOT_FOUND
  → mapModelAdminError / isModelError
  → mapPurposeLookupError → MODEL_RESOLUTION_AMBIGUOUS
```

所属层：Model domain/adapter 错误解码。不是 Host bridge、不是 public 新 export。

## 4. 技术逻辑

闭集引擎键（恰好三）：`line`、`column`、`sourceURL`。仅当 own descriptor `enumerable===false` 且 `"value" in descriptor` 时忽略。enumerable 的同名键仍算 extra → recon。

改两处，禁止新 public export：

1. `model/core/domain/model.ts` `isModelError` / `hasExactOwnKeys`：比较前丢掉可忽略引擎键。
2. `model/adapters/model-catalog-admin-registration.ts` `acceptedModelAdminErrorCode`：own keys 过滤后再对允许表。

不改 `acceptedModelRuntimeErrorCode` rebuilt 逐键比对（design P2：Runtime JSC 不是本页 DoD）。

禁止：改 ITEM-06 `createAdminError`；用 `Object.create(Error.prototype)` 绕过而不改解码；忽略任意 extra 键；把 freeze `RESOURCE_NOT_FOUND` 改成 absent。

## 5. Contract

### CTR-ITEM-03-101

- **Surface：** 无新 public/command/ACL。catalog/Resolution 错误解码忽略 JSC 三键。
- **输入 / 输出：** 带非枚举 `line`/`column`/`sourceURL` 的 `RESOURCE_NOT_FOUND`/`MODEL_NOT_FOUND` → purpose `MODEL_RESOLUTION_AMBIGUOUS`、exact `MODEL_REF_STALE`。enumerable extra 或未知键仍 `RECONCILIATION_REQUIRED`。
- **稳定错误：** 不新增码。分类表其余行不变。
- **Mock / 消费方：** focused 在 Node 上 stamp JSC 三键。01-109 WebView 观察。Memory Host 不能关闭。
- **版本：** `1`。继续把 JSC 三键当 unknown extra 为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 purpose | 空 catalog + JSC 三键 `MODEL_NOT_FOUND` | `MODEL_RESOLUTION_AMBIGUOUS` |
| 正向 exact | 空 catalog + JSC 三键 Admin `RESOURCE_NOT_FOUND` | `MODEL_REF_STALE` |
| 负向 enumerable extra | own enumerable `line` | 仍 recon |
| 边界 Host | freeze/catalog 缺行仍 JS null/空页 | 049/050 回归 |
| 恢复 persist | 空 catalog prepare | 后继 AMBIGUOUS/STALE；本页不把 persist 当唯一 DoD |

设计允许：

```text
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-045.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现额外允许：

```text
packages/sdk/src/model/core/domain/model.ts
packages/sdk/src/model/adapters/model-catalog-admin-registration.ts
packages/sdk/test/item-03/model-admin.test.ts
packages/sdk/test/item-03/model-resolution-adapters.test.ts
```

禁止：`crates/**`、`createAdminError`、049/050 bridge、05-007、push。

## 7. 验收

设计-ready：九章；`### CTR-ITEM-03-101` 五字段；`check-docs` 0；design `ACCEPT` Blocker/P1=`0/0`。

实现：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-03/model-admin.test.ts packages/sdk/test/item-03/model-resolution-adapters.test.ts packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
```

DoD：

- [x] JSC 三键 `MODEL_NOT_FOUND` → `isModelError` true；`mapPurposeLookupError`=`AMBIGUOUS`
- [x] JSC 三键 Admin `RESOURCE_NOT_FOUND` → `mapModelCatalogAdminAdapterError`=`MODEL_NOT_FOUND`；`mapModelLookupError`=`STALE`
- [x] enumerable extra 仍 recon
- [x] 044 空 catalog Memory Host 回归 AMBIGUOUS/STALE
- [x] `check-docs` 0
- [x] persist 观察：purpose=`MODEL_RESOLUTION_AMBIGUOUS`、exact=`MODEL_REF_STALE`、run=`MODEL_RESOLUTION_FAILED`/`MODEL_REF_STALE`；不把 M2 标 complete

## 8. 失败与恢复

畸形 extra 仍 recon。失败只回滚本页 allowlist。不解冻 05-007。

## 9. 开工顺序

1. `isModelError` / Admin+runtime 解码忽略非枚举三键。
2. focused stamp 向量。
3. `check-docs`。
4. persist 后继。
5. 不把 M2 标 complete。

现在的问题：Host 空 catalog 已是 null/空页，WebView 仍 recon，因为 JSC Error 多了三键。完成后同一路径给出 Resolution 正码。
