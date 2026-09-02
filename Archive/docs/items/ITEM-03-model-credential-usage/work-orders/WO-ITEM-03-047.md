# WO-ITEM-03-047 start pair-after-prepare operation_settle leftover-pin

> 让 `model.start` 在 pair 之后、mark 之前，把未 attach 的 `prepareUse` 收成 `kind=failed` `ATTACHMENT_MISSING`。046 后 WebView `prepare` 已 `ready`；`start` 仍 `stage=operation_settle` recon，因为 `ATTACHMENT_MISSING` 解码失败后走了 `settleFailed`。本页只修 attachment 解码，复用已有 `failPreparedStart`。不是改 malformed-lease 的 `settleFailed`，不是发网，不是解冻 05-007。Memory Host `start` 的 `dispatch_prepare` 不是本页。不得把 M2 标 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-03` / `ACT-ITEM-03-047` / `CTR-ITEM-03-103` / `BEH-ITEM-03-067` / focused start classification + attachment decode |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused start `13/13` + adapters `144/144` + compose `6/6`。persist start=`ATTACHMENT_MISSING`。不把 M2 标 complete |
| 设计复核 | revision 1 实现前 WO 闭合；implementation 时未另开 design REJECT |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/1`；P2：start harness stamp 不穿过真实 prepareUse 解码，adapters 测试兜住 |
| 风险 / 完成等级 | `A` / `功能可用：pair 后未 attach 的 start=ATTACHMENT_MISSING；Host execute=0；smoke 仍 not_run` |
| 直接前置 | `WO-ITEM-03-041`、`WO-ITEM-03-044`、`WO-ITEM-03-046` 均 `done/accepted` |
| 后继 | persist 观察；不解冻 03-012/05-007；不把 M2 标 complete |
| 迁移分类 | `适配复用`：复用 CTR-097 分类表与 BEH-034 `ATTACHMENT_MISSING`；vendor copy=`0` |

本页计入 executable buffer，直到 accepted。command/ACL/public 增量=0。

## 1. 功能与目标

046 + credential-first harness 后，WebView `prepare.seeded`=`ready`。同一 Runtime `model.start` purpose=`chat` 仍：

```text
kind=reconciliation_required
stage=operation_settle
```

调用链：inspectBinding `MODEL_NETWORK_NOT_FOUND`（首次）→ `resolve` 成功 → `prepareUse` 未 attach。registry/Provider 抛 `ATTACHMENT_MISSING`。`readOwnerErrorCode` / `readProviderCode` 要求 exact own keys（或把 JSC 非枚举 `line`/`column`/`sourceURL` 当 unknown extra）→ recon。start catch 对未分类错误走 `settleFailed` → prepared 上 `settleAttempt` 非法 → `operation_settle` recon。

Node Memory Host 同一 `start` 卡在 `dispatch_prepare`（composition inspectBinding 缺行抛 `RUNTIME_OPTIONS_INVALID`，不是 `MODEL_NETWORK_NOT_FOUND`）。那是外国 inspectBinding leftover，**不是本页**。

完成后：pair 后、mark 前，未 attach 的 `prepareUse` `ATTACHMENT_MISSING`（含 JSC 三键）→ 已有 `classifyPreDispatchResolutionError` + `failPreparedStart` → `kind=failed` `ATTACHMENT_MISSING`，`settleAttempt=0`，`execute=0`。enumerable extra 仍走未分类 `settleFailed`（malformed lease 的 `MODEL_INPUT_INVALID` 路径保持）。Memory Host `dispatch_prepare` 不修。

非目标：解冻 05-007；改 Host inspectBinding；attachProvider / openai 进 tarball；发网；M2 complete。

## 2. 必要背景与系统边界

```text
今日（WebView，prepare 已 ready）
start pair
  → prepareUse 未 attach
  → ATTACHMENT_MISSING 解码失败
  → settleFailed(prepared)
  → operation_settle recon

正确
忽略非枚举 JSC 三键
  → ATTACHMENT_MISSING
  → failPreparedStart
  → kind=failed ATTACHMENT_MISSING
未分类不得 settleAttempt
```

owner=ITEM-03 start 分类 + attachment 错误解码。041 已禁止 prepared `settleAttempt`；本页闭合 unclassified 漏网。

## 3. 架构位置与调用链

```text
model.start
  → pair prepare/prepareAttempt
  → inspectBinding NOT_FOUND（首次继续）
  → resolution.resolve（已 ready）
  → resolution.prepareUse
      → registry.resolveUseLease
      → readOwnerErrorCode / mapAttachmentError / readProviderCode
  → classifyPreDispatchResolutionError
  → failPreparedStart(ATTACHMENT_MISSING)
```

所属层：Model adapter 分类 + Provider/Resolution 错误解码。不是 Host execute。

## 4. 技术逻辑

1. `readProviderCode` 与 `readOwnerErrorCode`：忽略非枚举 `line`/`column`/`sourceURL`（与 045/046 同谓词）。enumerable 同名键仍 extra。
2. 不改 start 未分类 `settleFailed`（malformed lease `MODEL_INPUT_INVALID` 仍走该路径）。`ATTACHMENT_MISSING` 进入已有分类表后自然 `failPreparedStart`。
3. 禁止新 public export。谓词按文件内复制。

禁止：改 ITEM-06 `createAdminError`；改 unclassified `settleFailed`；忽略任意 extra 键；把 Memory Host `dispatch_prepare` 改成 NOT_FOUND；解冻 execute。

## 5. Contract

### CTR-ITEM-03-103

- **Surface：** 无新 public/command/ACL。`model.start` pair 后未 attach 的 `prepareUse` 解码/分类。
- **输入 / 输出：** 未 attach + JSC 三键 `ATTACHMENT_MISSING` → `kind=failed` `ATTACHMENT_MISSING`。enumerable extra 仍未分类。
- **稳定错误：** 不新增码。BEH-034 `ATTACHMENT_MISSING` 不变。malformed lease `MODEL_INPUT_INVALID` 仍 `settleFailed`。
- **Mock / 消费方：** focused start harness（inspectBinding=`MODEL_NETWORK_NOT_FOUND`）。01-109 WebView 观察。Memory Host `dispatch_prepare` ≠ 本条。
- **版本：** `1`。继续把 JSC 三键当 unknown extra 为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 missing attach | pair 后 prepareUse `ATTACHMENT_MISSING`（含 JSC 三键） | `kind=failed` `ATTACHMENT_MISSING`；settle=0；execute=0 |
| 负向 enumerable extra | own enumerable `line` | 不得当 ATTACHMENT_MISSING |
| 边界 041 | inspectBinding 损坏 | 仍 `dispatch_prepare` |
| 边界 Memory Host | public start 无 attach | 仍可 `dispatch_prepare`；本页不修 |
| 恢复 persist | seed prepare ready 后 start | 后继 `ATTACHMENT_MISSING`；不把 persist 当唯一 DoD |

设计允许：

```text
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-047.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现额外允许：

```text
packages/sdk/src/model/core/domain/resolution.ts
packages/sdk/src/model/adapters/provider-adapter-registry.ts
packages/sdk/test/item-03/model-call-start-classification.test.ts
packages/sdk/test/item-03/model-resolution-adapters.test.ts
```

禁止：`crates/**`、05-007、Host inspectBinding、push。

## 7. 验收

设计-ready：九章；`### CTR-ITEM-03-103` 五字段；`check-docs` 0；design `ACCEPT` Blocker/P1=`0/0`。

实现：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-03/model-call-start-classification.test.ts packages/sdk/test/item-03/model-resolution-adapters.test.ts packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
```

DoD：

- [x] JSC 三键 Provider `ATTACHMENT_MISSING` → start=`kind=failed` `ATTACHMENT_MISSING`；settleAttempt=0；execute=0
- [x] enumerable extra 不得当 ATTACHMENT_MISSING
- [x] 041 inspect-damage 仍 `dispatch_prepare`
- [x] `check-docs` 0
- [x] persist 观察：prepare ready 后 start=`kind=failed` `ATTACHMENT_MISSING`；不把 M2 标 complete

## 8. 失败与恢复

畸形 extra 仍 recon。失败只回滚本页 allowlist。不解冻 05-007。

## 9. 开工顺序

1. attachment 解码忽略非枚举三键。
2. focused stamp + classification。
3. `check-docs`。
4. persist 后继。
5. 不把 M2 标 complete。

现在的问题：prepare 已 ready，start 对 prepared 做 settleAttempt，把未 attach 收成 operation_settle recon。完成后同一路径给出 ATTACHMENT_MISSING。
