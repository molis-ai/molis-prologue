# WO-ITEM-03-046 JSC credential inspect extra keys leftover-pin

> 让 Credential inspect 四条闭集解码忽略 JavaScriptCore 在 `new Error` 上注入的非枚举 `line`/`column`/`sourceURL`，使 WebView catalog seed（create+bindPurpose、尚未 createCredential）给出 `CREDENTIAL_NOT_FOUND`。045 已让空 catalog 给出 `AMBIGUOUS`/`STALE`；seed persist 上 Host 已写入 model/purpose/credential/freeze bundle，prepare 仍 recon 是因为 credential 路径把 JSC 三键当 unknown extra。不是改 Host、不是解冻 05-007、不是把 recon 改成成功。Memory Host 不能关闭本切片。不得把 M2 标 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-03` / `ACT-ITEM-03-046` / `CTR-ITEM-03-102` / `BEH-ITEM-03-066` / focused credential inspect decode |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused credential-admin `27/27` + adapters `141/141` + compose `6/6`。干净 persist seed prepare=`CREDENTIAL_NOT_FOUND`。不把 M2 标 complete |
| 设计复核 | revision 1 fresh scoped A 级 `ACCEPT 0/0/1`；P2：provenance 闸不得用 clone-stamp 当正码，也不得要求 Error constructor patch；persist+shape 测试足够 |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/0` |
| 风险 / 完成等级 | `A` / `功能可用：WebView create+bindPurpose 后 prepare=CREDENTIAL_NOT_FOUND；Host execute 仍 0；smoke 仍 not_run` |
| 直接前置 | `WO-ITEM-03-045`、`WO-ITEM-01-109` 均 `done/accepted`；seed persist Host 已写入 catalog/freeze |
| 后继 | 01-109 persist 观察下一诚实码；不解冻 03-012/018/019/05-007；不把 M2 标 complete |
| 迁移分类 | `适配复用`：复用 045 闭集三键谓词与已冻结 `CREDENTIAL_NOT_FOUND` 映射；vendor copy=`0` |

本页计入 executable buffer，直到 accepted。command/ACL/public 增量=0。

## 1. 功能与目标

干净 WebView seed persist（`observe-run-046-seed-persist.json`）在 045 之后：

- `model.create` ok：`model:model-1` rev 1
- `bindPurpose` ok：purpose=`chat`
- freeze `frozen-resource-bundle` 已 4 行
- `createCredential` ok：`credential:alpha` **rev 2**（definition 钉 rev 1；第一刀 prepare 在 credential 写入前，rev mismatch 不是本页根因）
- `prepare.seeded` / `prepare.afterCredential` 仍 `kind=reconciliation_required` `stage=resolution`

Node Memory Host 同一 composition：create+bindPurpose → `CREDENTIAL_NOT_FOUND`；createCredential 后再 prepare=`ready`。WebView 仍 recon。

JSC `new Error` 注入非枚举 own keys `line`/`column`/`sourceURL`。credential inspect 调用链四道闸都要求 exact own keys，或把 JSC 三键的 **value**（行号不同）当成 mismatch：

1. `readAcceptedAdminError`：`sameOwnKeys` + 逐键 `sameDescriptor`（含 `line` 值）
2. `isCredentialAdminPortError`：exact `stack,message,name,code`（provenance 过了仍因 7 键失败）
3. `isCredentialDomainError`：actual vs 新造 canonical 的 keys/values（行号不同）
4. `decodeCredentialError`：exact 六键 `name,message,stack,code,retry,recovery`

缺 credential 时：

```text
admin.get RESOURCE_NOT_FOUND
  → readAcceptedAdminError 失败 → port reconciliation_required
  → isCredentialAdminPortError 失败 → CREDENTIAL RECONCILIATION_REQUIRED
  → decodeCredentialError 失败 → Resolution recon
```

只修 `decodeCredentialError` 不够：上游已经把 `RESOURCE_NOT_FOUND` 收成 recon。

完成后：带 JSC 三键的 Admin `RESOURCE_NOT_FOUND` / domain `CREDENTIAL_NOT_FOUND` 仍投影 Resolution `CREDENTIAL_NOT_FOUND`。enumerable 或未知 extra 仍 recon。不改 Host。不把 `createCredential` 后 rev 1 vs rev 2 收成成功。

非目标：解冻 05-007；改 `createAdminError`（ITEM-06）；改分类表把 `CREDENTIAL_REVISION_CONFLICT` 当成功；发网；attachProvider / openai adapter 进 tarball；M2 complete。

## 2. 必要背景与系统边界

```text
今日（WebView JSC）
catalog/freeze 已写入
→ inspect 缺 credential → Admin RESOURCE_NOT_FOUND
→ own keys 含 line/column/sourceURL
→ 四道闸失败
→ prepare stage=resolution recon

正确
忽略非枚举 line/column/sourceURL
→ RESOURCE_NOT_FOUND → not_found → CREDENTIAL_NOT_FOUND
→ prepare CREDENTIAL_NOT_FOUND
```

owner=ITEM-03 credential inspect 错误解码。Host/catalog/045 已闭合。不是 05-007。

## 3. 架构位置与调用链

```text
prepare → resolution.resolve → credential.inspect
  → CredentialAdminService.inspect
    → admin.get
      → translateCredentialAdminError / readAcceptedAdminError
      → createCredentialAdminPortError
      → mapAdminErrorToCredential / isCredentialAdminPortError
        / isCredentialDomainError
  → createModelResolutionCredentialAdapter.decodeCredentialError
  → CREDENTIAL_NOT_FOUND
```

所属层：Credential domain/application/adapter 错误解码。不是 Host bridge、不是 public 新 export。

## 4. 技术逻辑

闭集引擎键（恰好三）：`line`、`column`、`sourceURL`。仅当 own descriptor `enumerable===false` 且 `"value" in descriptor` 时忽略。enumerable 的同名键仍算 extra → recon。比较 actual vs canonical 时先丢掉这三键，**不得**用三键的 value 做 mismatch。

改四处，禁止新 public export；谓词按文件内复制，与 045 同形：

1. `model/adapters/credential-admin-registration.ts` `readAcceptedAdminError`：过滤后再 `sameOwnKeys` / `sameDescriptor`。
2. `model/core/application/credential-admin.ts` `isCredentialAdminPortError`：过滤后再对四键。
3. `model/core/domain/credential.ts` `isCredentialDomainError`：actual 与 canonical 都过滤后再比 keys/descriptor。
4. `model/adapters/model-resolution-credential.ts` `decodeCredentialError`：过滤后再对六键。

禁止：改 ITEM-06 `createAdminError`；用 `Object.create(Error.prototype)` 绕过而不改解码；忽略任意 extra 键；把 freeze `RESOURCE_NOT_FOUND` 改成 absent；把 `CREDENTIAL_REVISION_CONFLICT` 改映射。

## 5. Contract

### CTR-ITEM-03-102

- **Surface：** 无新 public/command/ACL。credential inspect 错误解码忽略 JSC 三键。
- **输入 / 输出：** 带非枚举 `line`/`column`/`sourceURL` 的 Admin `RESOURCE_NOT_FOUND` / domain `CREDENTIAL_NOT_FOUND` → Resolution `CREDENTIAL_NOT_FOUND`。enumerable extra 或未知键仍 `RECONCILIATION_REQUIRED`。
- **稳定错误：** 不新增码。分类表其余行不变，含 `CREDENTIAL_REVISION_CONFLICT`→recon。
- **Mock / 消费方：** focused 在 Node 上 stamp JSC 三键。01-109 WebView 观察。Memory Host 不能关闭。
- **版本：** `1`。继续把 JSC 三键当 unknown extra 为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 seed | create+bindPurpose、无 credential、JSC 三键 `RESOURCE_NOT_FOUND` | `CREDENTIAL_NOT_FOUND` |
| 正向 domain | JSC 三键 domain `CREDENTIAL_NOT_FOUND` | Resolution `CREDENTIAL_NOT_FOUND` |
| 负向 enumerable extra | own enumerable `line` | 仍 recon |
| 边界 045 | 空 catalog purpose/exact | 仍 AMBIGUOUS/STALE |
| 恢复 persist | seed prepare | 后继 `CREDENTIAL_NOT_FOUND`；本页不把 persist 当唯一 DoD；afterCredential rev mismatch 不是本页 |

设计允许：

```text
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-046.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现额外允许：

```text
packages/sdk/src/model/adapters/model-resolution-credential.ts
packages/sdk/src/model/adapters/credential-admin-registration.ts
packages/sdk/src/model/core/domain/credential.ts
packages/sdk/src/model/core/application/credential-admin.ts
packages/sdk/test/item-03/credential-admin.test.ts
packages/sdk/test/item-03/model-resolution-adapters.test.ts
```

禁止：`crates/**`、`createAdminError`、045 catalog 解码、05-007、push。

## 7. 验收

设计-ready：九章；`### CTR-ITEM-03-102` 五字段；`check-docs` 0；design `ACCEPT` Blocker/P1=`0/0`。

实现：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-03/credential-admin.test.ts packages/sdk/test/item-03/model-resolution-adapters.test.ts packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
```

DoD：

- [x] JSC 三键 Admin `RESOURCE_NOT_FOUND` → `translateCredentialAdminError`=`not_found`；inspect → `CREDENTIAL_NOT_FOUND`
- [x] JSC 三键 domain `CREDENTIAL_NOT_FOUND` → adapter inspect=`CREDENTIAL_NOT_FOUND`
- [x] enumerable extra 仍 recon
- [x] 044/045 回归：空 catalog AMBIGUOUS/STALE；Node seed `CREDENTIAL_NOT_FOUND`
- [x] `check-docs` 0
- [x] persist 观察：seed prepare=`CREDENTIAL_NOT_FOUND`；空 catalog purpose=`MODEL_RESOLUTION_AMBIGUOUS`、exact=`MODEL_REF_STALE`；不把 M2 标 complete

## 8. 失败与恢复

畸形 extra 仍 recon。失败只回滚本页 allowlist。不解冻 05-007。

## 9. 开工顺序

1. 四处解码忽略非枚举三键。
2. focused stamp 向量。
3. `check-docs`。
4. persist 后继。
5. 不把 M2 标 complete。

现在的问题：Host catalog/freeze 已写入，WebView seed prepare 仍 recon，因为 credential inspect 把 JSC Error 三键当 unknown extra。完成后同一路径给出 `CREDENTIAL_NOT_FOUND`。
