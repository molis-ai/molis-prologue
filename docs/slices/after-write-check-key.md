# 写后检查的身份交给执行器、导出认它的函数；三种工作区资源的种类导出成常量

> 历史切片。当前按 [Agent 的写后检查合同](../../packages/sdk/src/agent/README.md) 使用 `resolveCheck`。旧开关、工具、标记和 JSON 协议均已退役，审查键和回执键保留。

> 状态：工程通过（2026-10-18）。不进队列：消费 App（Molis Work）写后检查的前置一刀，接着 [`coding-diagnose-command.md`](./coding-diagnose-command.md)。

后续：写后检查改成按包里的标记认，不按工具名认，见 [`after-write-check-marker.md`](./after-write-check-marker.md)。

## 完成后能做什么

- App 的执行器被 SDK 问「这一份该跑哪条命令」时，拿到这一次检查的身份：`afterWriteCheck.operationKey`（和这条命令审查资源上的 `operationKey` 一字不差），以及触发它的那次写入的 callId（`afterWriteCheck.writeCallId`，有才给）。App 按它把审查卡、自己的配置和回执对上，不用猜。
- `isAfterWriteCheckOperationKey(key)` 认一张命令审查卡是不是写后检查；`afterWriteCheckReceiptKey(writeCallId)` 给出那次写入的检查回执挂在哪。App 用这两个，不自己拼 `after-write-check:` 或 `:diagnostics`。
- `WORKSPACE_COMMAND_KIND`、`WORKSPACE_COMMAND_RECEIPT_KIND`、`WORKSPACE_REWIND_KIND`：审查资源与回执 JSON 的 `kind`，App 按它分辨是哪一种，不再自己写字面量。

## 当前问题与证据

- 键在 `system-tools-workspace.ts` 里现拼（`after-write-check:<n>`），没导出；执行器拿到的只有 `{ registration, args: { path }, signal }`。App 要认出审查卡是写后检查，只能自己写死这个前缀；要知道是哪个检查器、哪一版配置，只能按命令长相去对。
- 消费 App 里写死了三种资源的 `kind`（`workspace-rewind`、`workspace-command-receipt`、`workspace-command`）。

## 键为什么按次序数，不用写入的 callId

键进命令的指纹（`mutate-command.ts`：`operation` 一栏），指纹要它在同一跑里每次都不同：同一条命令修完再查是新的一笔。`mutate-contract.ts` 的 `CommandPlan.operationKey` 也写明「不用模型给的 tool call id」。callId 做不到这一点：

- **有的写入没有 callId。** 模型那一路（`loop-state.ts` 的 `invokeCall`）带 `callId: call.id`；脚本（`run-script`，`agent-run-tool-runner.ts` 的 `runScript`）和配方（`invoke-skill`，同文件的 `runRecipeStep`）里的每一步经 `invoker.invoke({ request: { name, args }, … })` 调工具，`ToolCallRequest.callId` 本来就是可选的「只作关联」，这两处不给——它们是一次工具调用里的子步骤，没有模型给的 id。
- **有 callId 时同一跑里也会重。** callId 是服务商给的。服务商没给时，OpenAI 兼容那一路用工具名当 id（`openai-compatible.ts`：`acc.id.length > 0 ? acc.id : acc.name`），Anthropic 兼容那一路按这一条回复里的次序编（`anthropic-compatible.ts`：`tool-${flushed.length + 1}`，每一轮从 1 起）。
- 实测：把键改成 `after-write-check:<callId>`，同一跑里两次写入（callId 都是 `c1`）、执行器两次回同一条命令，第二次检查是同一笔，报 `EFFECT_ALREADY_DISPATCHED`，进程只起了一次。

所以键只有一种形状：`after-write-check:<这一份执行器里第几次写后检查>`，和 `run-command:<n>` 同一个做法。callId 另给（`writeCallId`），回执仍挂在 `<写入的 callId>:diagnostics` 上（没有 callId 的写入不存回执，和原来一样）。

## 调用链与写主人

```text
write / edit 落盘 → applyFilePatch：checkInvocations += 1，operationKey = afterWriteCheckOperationKey(n)
  → checkAfterWrite：about = { operationKey, writeCallId?: call.callId }
  → askChecker → afterWrite.resolve(path, signal, about)
  → agent-run-tool-runner：executor({ registration, args: { path }, signal, afterWriteCheck: about })   // 执行器拿到的
  → prepareCommand({ …, operationKey }) → 审查资源 workspace-command 的 operationKey             // 审查卡上的
  → onCommandReceipt(afterWriteCheckReceiptKey(writeCallId), { kind: WORKSPACE_COMMAND_RECEIPT_KIND, … })  // 回执挂的
```

- `afterWriteCheck` 是 `ToolRunner` 入参的一栏，**由 SDK 填，不来自模型的参数**。模型直接调 `coding.diagnose-after-write` 时没有它；参数只有 `path`。
- 键与回执键归 `composition/core/after-write-check.ts`；种类常量归 `workspace/core/resource-kinds.ts`，三个类型（`CommandReview`、`WorkspaceCommandRecord`、`RewindReview`）的 `kind` 取自它，写入资源的那几处也用它。

## 四层

- **硬边界：** 执行器拿到的身份只由 SDK 给；键在同一跑里每次不同；一次写入一张回执，挂在写入的 callId 上；种类的值就是已经存下来的那几个字，常量只是给它起名。
- **可替换：** 无新增。
- **App 可配：** 无新增。
- **用户可调：** 无。

## 包含

- `composition/core/after-write-check.ts`：`afterWriteCheckOperationKey`、`isAfterWriteCheckOperationKey`、`afterWriteCheckReceiptKey`，身份递给执行器；`system-tools-context.ts` 的 `afterWrite.resolve` 多一个 `about`；`agent-run-tool-runner.ts` 把它放进执行器入参；`tool/core/invoke.ts` 的 `ToolRunner` 入参加 `afterWriteCheck`。
- `workspace/core/resource-kinds.ts` 与它在 `mutate-contract.ts`、`checkpoint.ts`、`mutate-command.ts`、`system-tools-workspace.ts`、`after-write-check.ts`、`assemble-tooling.ts` 的用处。
- 公开入口：两个函数、三个常量；公开面快照。

## 不包含

- `run-command`、`start-command` 的键（同样按次序数，App 现在不需要认它们）。
- 一次写入跑几个检查器（执行器仍只回一条命令）。
- 消费 App 改用这些常量（App 那边自己的待办）。

## 允许修改路径

`packages/sdk/src/composition/core/{after-write-check,system-tools-context,system-tools-workspace,agent-run-tool-runner,assemble-tooling,index}.ts`、`packages/sdk/src/composition/api/index.ts`、`packages/sdk/src/tool/core/invoke.ts`、`packages/sdk/src/workspace/core/{resource-kinds,mutate-contract,mutate-command,checkpoint,index}.ts`、`packages/sdk/src/workspace/api/index.ts`、`packages/sdk/src/index.ts`；测试 `packages/sdk/test/{coding-diagnose-after-write,gate-closers}.test.ts`、`packages/sdk/test/__snapshots__/public-surface.txt`；文档 `docs/product/requirements/modules/scenario-pack/pack.md`、`docs/slices/{README,coding-diagnose-command,after-write-check-key}.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：执行器拿到 `{ operationKey, writeCallId }`；它回的命令的审查资源上是同一个 `operationKey`；回执在 `afterWriteCheckReceiptKey(writeCallId)`。
- 失败：执行器回 `unchecked` 或回答被拒时没有那张审查卡，键只到执行器为止。其余不变。
- 取消、恢复：不变，无新增状态。

## 验证与完成标准

1. `pnpm exec tsc -p tsconfig.typecheck.json --noEmit`。
2. `coding-diagnose-after-write.test.ts` 新增 6 条：三处一份键（执行器拿到的 = 审查资源上的，认得出；回执挂在 `afterWriteCheckReceiptKey(writeCallId)`，种类是常量）；同一跑两次写入用同一个 callId 仍是两次检查、两份键、两次进程；没有 callId 的写入照样有键、没有 `writeCallId`、不存回执；模型直接调这个工具拿不到身份；认键的边界；三个常量的值。`gate-closers.test.ts` 的回退那条加读审查资源，种类是 `WORKSPACE_REWIND_KIND`。
3. 变异：每条用例各对应一处改动，记红绿。

## 落地记录

- 代码与证据：`coding-diagnose-after-write.test.ts` 37 条全过，`gate-closers.test.ts` 11 条、`command-review.test.ts` 2 条、`public-surface.test.ts` 4 条全过；`tsc` 过。9 处变异全红：键改成按 callId（三条红，含两次写入那条：只起一次进程、第二次 `EFFECT_ALREADY_DISPATCHED`）、执行器拿不到身份、执行器拿到的和审查卡上的不一样、没有 callId 时也带 `writeCallId` 一栏、回执键换后缀、认键改成只看前缀、模型直接调也给身份、回执种类的值改掉、回退审查不用常量。
- 跑了哪些：两份 `tsc` 过；全部非 live 用例 206 个文件、2851 条全过、无类型错误。live 没跑：这一刀不加 Host 行为，真实 Node Host 那一条由现有的 `workspace-node.live.test.ts` 管。
