# WO-ITEM-05-027 public attachPromptBuilder leftover-pin

> 让 public `runtime.functions.attachPromptBuilder` 调用已组装 lifecycle 的 `attach`，使同一 Runtime 再 `run` 不再是 `PROMPT_BUILDER_MISSING`。不是解冻 `WO-ITEM-05-007`，不是新建 `007-PUBLIC`，不是 public prepare。不把 M2 标 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-05` / `ACT-ITEM-05-027` / `CTR-ITEM-05-184` / `BEH-ITEM-05-029` / focused source + composition attach→run |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused `26/26`。persist attach 后 `functions.run`=`reconciliation_required` `stage=model_resume`。不把 M2 标 complete |
| 设计复核 | revision 1 fresh scoped A 级 `ACCEPT 0/0/3` |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/3` |
| 风险 / 完成等级 | `A` / `功能可用：public attach 后 run 越过 PROMPT_BUILDER_MISSING；Host execute=0；smoke 仍 not_run` |
| 直接前置 | `WO-ITEM-05-026`、`WO-ITEM-05-016`、`WO-ITEM-05-025`、`WO-ITEM-01-026` 均 `done/accepted` |
| 后继 | persist 观察下一诚实码；不解冻 05-007；不 attachProvider；不把 M2 标 complete |
| 迁移分类 | `适配复用`：复用 `createPromptBuilderAttachmentLifecycleV1.attach`；vendor copy=`0` |

本页计入 executable buffer，直到 accepted。command/ACL 增量=0。不解冻 007。

## 1. 功能与目标

05-026 persist：lifecycle 已套上，未 attach 的 `functions.run`=`PROMPT_BUILDER_MISSING`。composition 的 lifecycle 已有 `attach`，但 public `runtime.functions` 只有 `run`/`create`/`createContract`。clean consumer 不能 deep import lifecycle。

完成后：public `functions.attachPromptBuilder({functionRef,descriptor,builder})` 对 original lifecycle receiver 调用 `attach`，返回 `PromptBuilderAttachmentReceiptV1`。同一 Runtime 再 `run` 不得再是 `PROMPT_BUILDER_MISSING`。未 attach 仍 MISSING。畸形输入抛 lifecycle `FUNCTION_INVALID`，不包成 `run` terminal。

非目标：007 public prepare；`007-PUBLIC`；Validator attach；静默默认 builder；发网；解冻 03-012；openai 进 tarball；M2 complete。

## 2. 必要背景与系统边界

```text
今日
lifecycle.attach 已在 composition
→ source 只 capture resolveUseLease
→ public functions = { run, create, createContract }
→ run 未 attach = PROMPT_BUILDER_MISSING

正确
source 仍只 capture resolveUseLease 给 run
→ leftover-pin attachPromptBuilder 对 original lifecycle.attach
→ attach 后 run 不再 MISSING
```

owner=ITEM-05 PromptBuilder public leftover-pin。026 已套 lifecycle。不是 007。

## 3. 架构位置与调用链

```text
createM2ProductFunctionSourceV1
→ 仍只 capture promptBuilders.resolveUseLease 给 run
→ 返回 { run, create, createContract, attachPromptBuilder }
attachPromptBuilder(unknown)
→ originalReceiver.attach(input)
   closed {functionRef,descriptor,builder}
→ PromptBuilderAttachmentReceiptV1 或抛 lifecycle 错
```

所属层：Function adapter leftover-pin。不是新 Runtime 键，不是 007 prepare。

## 4. 技术逻辑

factory **继续只 capture `resolveUseLease`** 给 run。不得 capture/要求 `attach` 才能构造。resolve-only stub 仍能构出 `{run,create,createContract,attachPromptBuilder}`。

`attachPromptBuilder(unknown)` 对 **original promptBuilders receiver** 取 own enumerable `attach` 再 `Reflect.apply`。缺 `attach` → `FUNCTION_NOT_EXECUTABLE`（需 026 lifecycle）。有 `attach` 时错误原样抛，不包 `run` terminal。

禁止：factory 构造时 attach；run miss 时静默 attach；改 lifecycle；解冻 007。

## 5. Contract

### CTR-ITEM-05-184

- **Surface：** 无新 package specifier、无新 Runtime 键。`M2ProductFunctionSourceV1` 增加 `attachPromptBuilder`。
- **输入 / 输出：** own enumerable keys 恰好 `{functionRef,descriptor,builder}`。success 返回 lifecycle receipt。随后 `run` 不得 `PROMPT_BUILDER_MISSING`。
- **稳定错误：** 抛 lifecycle 错，不返回 `{kind:failed}`。畸形=`FUNCTION_INVALID`。缺 attach 方法=`FUNCTION_NOT_EXECUTABLE`。未 attach 的 `run` 仍 `PROMPT_BUILDER_MISSING`。
- **Mock / 消费方：** focused source + shipped `createRuntime` compose；01-109 WebView。内部 lifecycle.attach 不能单独关闭本条。
- **版本：** `1`。解冻 007、新建 `007-PUBLIC`、静默默认 builder 为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 attach→run | 合法 functionRef+descriptor+builder 再 run | receipt；run **不是** `PROMPT_BUILDER_MISSING` |
| 负向未 attach | 026 同路径 | 仍 `PROMPT_BUILDER_MISSING` |
| 负向畸形 | extra-key / 缺 builder | 抛 `FUNCTION_INVALID` |
| 边界 resolve-only stub | 无 attach 方法 | 抛 `FUNCTION_NOT_EXECUTABLE`；factory 仍能构造 |
| 恢复 persist | 同款 seed + attach | `run` 不再是 MISSING；下一码观察 |

设计允许：

```text
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/plan.md
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-027.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现额外允许：

```text
packages/sdk/src/function/adapters/m2-function-source.ts
packages/sdk/src/function/core/ports/m2-function.ts
packages/sdk/test/item-05/m2-prompt-builder-attach.test.ts
packages/sdk/test/item-05/m2-prompt-builder-lifecycle-compose.test.ts
packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
packages/sdk/test/item-01/m2-runtime-composition.test.ts
```

禁止：`crates/**`、05-007、Function 映射、push。

## 7. 验收

设计-ready：九章；`### CTR-ITEM-05-184` 五字段；`check-docs` 0；design `ACCEPT` Blocker/P1=`0/0`。

实现：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-05/m2-prompt-builder-attach.test.ts packages/sdk/test/item-05/m2-prompt-builder-lifecycle-compose.test.ts packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts packages/sdk/test/item-01/m2-runtime-composition.test.ts
```

DoD：

- [x] public `attachPromptBuilder` 存在；factory 仍不 capture `attach`
- [x] attach 后 `run` 不是 `PROMPT_BUILDER_MISSING`
- [x] 未 attach 仍 `PROMPT_BUILDER_MISSING`；resolve-only stub 上 attach 抛 `FUNCTION_NOT_EXECUTABLE`
- [x] `check-docs` 0
- [x] persist 观察：attach 后 `run`=`reconciliation_required` `stage=model_resume`，不再是 MISSING；start 仍 `ATTACHMENT_MISSING`；不把 M2 标 complete

## 8. 失败与恢复

未 attach 仍 MISSING。失败只回滚本页 allowlist。不解冻 05-007。

## 9. 开工顺序

1. source leftover-pin `attachPromptBuilder`。
2. focused + compose。
3. `check-docs`。
4. persist 后继。
5. 不把 M2 标 complete。

现在的问题：lifecycle 已套上，consumer 没有 public attach。完成后同一 Runtime 可以挂 builder，再 `run` 越过 MISSING。
