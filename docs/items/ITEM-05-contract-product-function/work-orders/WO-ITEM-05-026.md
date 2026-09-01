# WO-ITEM-05-026 PromptBuilder lifecycle leftover-pin

> 让 shipped `createRuntime` 把已验收 `createPromptBuilderAttachmentLifecycleV1` 套在 registry Port 上，使未 attach 的 `functions.run` 成为 `PROMPT_BUILDER_MISSING`，不再是 `PROMPT_BUILDER_THREW`。不是 public `attachPromptBuilder`，不是解冻 05-007，不是新建 `007-PUBLIC`。不得把 M2 标 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-05` / `ACT-ITEM-05-026` / `CTR-ITEM-05-183` / `BEH-ITEM-05-028` / composition lifecycle wrap + seeded `functions.run` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused compose `23/23`。persist `functions.run`=`PROMPT_BUILDER_MISSING`。不把 M2 标 complete |
| 设计复核 | revision 1=`REJECT 1/0/1`；revision 2=`REJECT 0/1/2`；revision 3 fresh scoped A 级 `ACCEPT 0/0/2` |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/2` |
| 风险 / 完成等级 | `A` / `功能可用：未 attach 的 run=PROMPT_BUILDER_MISSING；Host execute=0；smoke 仍 not_run` |
| 直接前置 | `WO-ITEM-05-016`、`WO-ITEM-05-021`、`WO-ITEM-05-025`、`WO-ITEM-03-048`、`WO-ITEM-01-026` 均 `done/accepted` |
| 后继 | persist 观察；public attach 仍后继；不解冻 05-007；不把 M2 标 complete |
| 迁移分类 | `适配复用`：复用 `createPromptBuilderAttachmentLifecycleV1` + 已组装 registry Port；vendor copy=`0` |

本页计入 executable buffer，直到 accepted。command/ACL/public 增量=0。不解冻 007。

## 1. 功能与目标

03-048 persist：`functions.run`=`PROMPT_BUILDER_THREW`。Function `run` 在 `model.prepare` 前调用 `resolveUseLease({functionRef,descriptor})`，再 `lease.builder()`。

composition 注入的是 `createPromptBuilderRegistryPortV1`。该 Port 返回 `{ok,fault}` / `{ok,value}`，缺行是 `ok:false fault=missing`，**不抛**。Function 读 `lease.builder` 得到 `undefined`，prepare 已 ready 后调用 `builder()` → TypeError → `PROMPT_BUILDER_THREW`。

已验收 `createPromptBuilderAttachmentLifecycleV1` 才是 Function 的 Port：`resolveUseLease` 返回带 `builder` 的 lease，缺行 **抛** `PROMPT_BUILDER_MISSING`。production 测试走 lifecycle；composition 没套。

完成后：同一 public composition，**未 attach** 的 `functions.run`（空 catalog 与 048 seed 都算）=`PROMPT_BUILDER_MISSING`，`model.prepare`=0，不得再是 `PROMPT_BUILDER_THREW` 或（空 catalog 上的）`MODEL_REF_STALE`。`runtime.model.prepare` / `start` 空 catalog 仍归 ITEM-03：purpose=`AMBIGUOUS`、exact=`STALE`。revision 2 显式修订 CTR-ITEM-03-100/104、BEH-ITEM-03-064/068 的 **functions.run** 空 catalog 句。不提供 public attach。

非目标：`attachPromptBuilder` public leftover-pin；解冻 05-007 / `007-PUBLIC`；Validator lifecycle；发网；改 Function `minOutputTokens`；M2 complete。

## 2. 必要背景与系统边界

```text
今日
createPromptBuilderRegistryPortV1(promptRegistry)
  → resolveUseLease → {ok:false,fault:"missing"}
  → lease.builder === undefined
  → builder() TypeError
  → PROMPT_BUILDER_THREW（prepare 已发生）

正确
createPromptBuilderAttachmentLifecycleV1(registryPort)
  → resolveUseLease 缺行抛 PROMPT_BUILDER_MISSING
  → run failed 同码；prepare=0
```

owner=ITEM-05 PromptBuilder lifecycle leftover。composition 只套已验收 factory。不是 007 prepare。

## 3. 架构位置与调用链

```text
createRuntime
  → functions attach
      promptBuilders = createPromptBuilderAttachmentLifecycleV1(
        createPromptBuilderRegistryPortV1(promptRegistry))
  → functions.run
      → lifecycle.resolveUseLease({functionRef,descriptor})
      → missing → throw PROMPT_BUILDER_MISSING
      → mapPromptLeaseCodeV1 → failed PROMPT_BUILDER_MISSING
```

所属层：composition leftover-pin accepted lifecycle。Function application 映射表不改。

## 4. 技术逻辑

`m2-runtime.ts` functions attach：**套** lifecycle，禁止再把裸 registry Port 交给 `createM2ProductFunctionSourceV1`。

lifecycle 已从 `function/core/index.ts` 导出。composition 已 type-import 该 index；本页补 value import。

禁止：在 Function application 里把 TypeError 改写成 MISSING（根因是 composition 接错 Port）；静默 attach 默认 builder；public `attachPromptBuilder`；改 registry Port 返回形状。

## 5. Contract

### CTR-ITEM-05-183

- **Surface：** 无新 package specifier、无新 Runtime 键。composition PromptBuilder 注入改走 accepted lifecycle。
- **输入 / 输出：** 未 attach 的 `functions.run`（空 catalog 与 seed 都算）=`kind=failed` `PROMPT_BUILDER_MISSING`。不得 `PROMPT_BUILDER_THREW`。prepare=0。`runtime.model.prepare`/`start` 空 catalog 仍 `AMBIGUOUS`/`STALE`。
- **稳定错误：** 不新增码。`mapPromptLeaseCodeV1` 已含 `PROMPT_BUILDER_MISSING`。THREW 仍只表示 builder **被调用后** throw。空 catalog `functions.run` 不再是 `MODEL_REF_STALE`（那是 Result-Port 不抛才看得到的 044/048 观察）。
- **Mock / 消费方：** shipped `createRuntime` compose；01-109 WebView。裸 registry Port 不能关闭本条。
- **版本：** `2`。composition 继续注入裸 registry Port 为 breaking。不修订 03 `functions.run` 空 catalog 句为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向未 attach | 048 seed，无 PromptBuilder attach | `run`=`PROMPT_BUILDER_MISSING`；非 THREW；prepare=0 |
| 正向空 catalog run | exact 缺行、未 attach | `run`=`PROMPT_BUILDER_MISSING`；prepare=0；不得再是 STALE |
| 负向 THREW | 已 attach 的 builder throw | 仍 `PROMPT_BUILDER_THREW`（本页不改 production 测试） |
| 边界 model 空 catalog | `model.prepare`/`start` purpose/exact | 仍 `AMBIGUOUS`/`STALE`（ITEM-03） |
| 恢复 persist | 同款 seed | `run`=`PROMPT_BUILDER_MISSING`；不把 persist 当唯一 DoD |

设计允许：

```text
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/plan.md
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-026.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现额外允许：

```text
packages/sdk/src/composition/m2-runtime.ts
packages/sdk/test/item-05/m2-prompt-builder-lifecycle-compose.test.ts
packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
packages/sdk/test/fixtures/item-03/m2-model-catalog-resolution-compose-v1.json
packages/sdk/test/item-01/m2-runtime-composition.test.ts
```

禁止：`crates/**`、05-007、Function 映射、public attach、push。

## 7. 验收

设计-ready：九章；`### CTR-ITEM-05-183` 五字段；`check-docs` 0；design `ACCEPT` Blocker/P1=`0/0`。

实现：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-05/m2-prompt-builder-lifecycle-compose.test.ts packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts packages/sdk/test/item-01/m2-runtime-composition.test.ts
```

DoD：

- [x] `m2-runtime.ts` 含 `createPromptBuilderAttachmentLifecycleV1`；裸 `createPromptBuilderRegistryPortV1(promptRegistry)` 不得作为 `promptBuilders` 值
- [x] seeded `functions.run`=`PROMPT_BUILDER_MISSING`，不是 `PROMPT_BUILDER_THREW`
- [x] 空 catalog exact `functions.run`=`PROMPT_BUILDER_MISSING`；`model.prepare` 空 catalog 仍 `AMBIGUOUS`/`STALE`
- [x] `check-docs` 0
- [x] persist 观察：`run`=`PROMPT_BUILDER_MISSING`；start 仍 `ATTACHMENT_MISSING`；`model.prepare` 空 catalog 仍 AMBIGUOUS/STALE；不把 M2 标 complete

## 8. 失败与恢复

已 attach 且 builder throw 仍 THREW。失败只回滚本页 allowlist。不解冻 05-007。

## 9. 开工顺序

1. composition 套 lifecycle。
2. focused + 03 compose 钉 MISSING。
3. `check-docs`。
4. persist 后继。
5. 不把 M2 标 complete。

现在的问题：未 attach 被写成 THREW，因为 composition 把 Result-Port 当成了 lifecycle。完成后同一路径给出 `PROMPT_BUILDER_MISSING`。
