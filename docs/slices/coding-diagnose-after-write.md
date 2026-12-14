# 写后诊断回灌：编码包声明、插件出执行器，SDK 不内置语言服务器；默认关；和写后格式化同一条副作用链

> 历史切片。当前按 [Agent 的写后检查合同](../../packages/sdk/src/agent/README.md) 使用 `resolveCheck`。旧开关、工具、标记和 JSON 协议均已退役，审查键和回执键保留。

> 状态：done（2026-09-30）；2026-10-18 由 [`coding-diagnose-command.md`](./coding-diagnose-command.md) 改成执行器交回命令、删全局开关，下面写的是当时的做法。队列项：[场景包](../product/requirements/modules/scenario-pack/pack.md)「官方编码包必须贡献什么」加第五样；来源是 2026-09-30 对照别家 harness 的第 16 项。

## 完成后能做什么

官方编码包多声明一样 **`coding.diagnose-after-write`**（执行器缝 `coding.diagnostics`，**可选**：不在 `needs.executors` 里，缺了只是这一样标不可用，整包照常）。App 打开 `config.workspace.diagnoseAfterWrite`（默认关）并提供执行器后，`write` / `edit` 每次落盘，**同一次工具执行里**经同一个调用器、同一道门调这一样，诊断正文拼进这次写入的观察回给模型——「刚写完的文件报了两条类型错」在写入那一下就到模型眼前，不靠模型记得去查。SDK 自己一个语言服务器都不带：跑 tsc、eslint 还是 LSP，是执行器的事。

## 当前问题与证据

- [pack.md](../product/requirements/modules/scenario-pack/pack.md)：编码包四样里有写后格式化，没有写后诊断；[reminder.md](../product/requirements/kernel/context/reminder.md) 的诊断提醒只覆盖「刚跑过的检查命令」，写完文件本身不触发任何诊断。
- Claude Code / Cline 都在写后把诊断回灌；这里的落法是包声明 + 插件执行器 + 默认关。

## 调用链与写主人

```text
write / edit 落盘 → evidence.noteChange → afterWrite(path)（开关开 + 包声明 + 执行器在场）
  → invoker.invoke({ name: "coding.diagnose-after-write", args: { path } }, run: 同一个执行器链)  // 同一道门
  → 诊断正文（有界）拼进这次写入的观察
```

- 声明归编码包（`scenario-pack/plugin/official.ts`）；开关归 `config.workspace`；接线归装配根；`afterWrite` 是系统工具运行器的窄口。

## 四层

- **硬边界：** 诊断经同一道门；不改写入的结果（诊断失败或不可用只是观察里多一句）；SDK 不内置语言服务器；关着时零调用。
- **可替换：** 执行器是插件缝（第 2 层）。
- **App 可配：** `config.workspace.diagnoseAfterWrite`（默认 false）。
- **用户可调：** 无。

## 包含

- 编码包第五样 + `CODING_EXECUTORS.diagnostics`；`config.workspace.diagnoseAfterWrite`；`createSystemToolRunner({ afterWrite })` 与 `applyFilePatch` 的接入；装配根接线；分册、README、队列、切片索引；包测试清单更新。

## 不包含

- 任何内置诊断实现；对 `.ipynb` 单元格改写或格式化之后再诊断（执行器自己可以）；把诊断写进事件账以外的地方。

## 允许修改路径

`packages/sdk/src/scenario-pack/plugin/official.ts`、`runtime/core/config.ts`、`composition/core/{system-tools,runtime}.ts`；测试 `packages/sdk/test/coding-diagnose-after-write.test.ts`、`workspace-node.live.test.ts`、`scenario-pack.test.ts`（清单）；文档 `docs/product/requirements/modules/scenario-pack/pack.md`、`packages/sdk/src/workspace/README.md`、`docs/slices/{requirement-order,README}.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：开关开 + 执行器在 → 写入观察末尾带 `Diagnostics after write:` 与执行器给的正文。
- 失败：开关关 → 零调用；执行器缺 → 写入照常，观察多一句「diagnostics unavailable」；执行器炸了 → 写入照常，观察多一句失败码。
- 取消 / 恢复：跟随写入。

## 验证与完成标准

1. `tsc` 两份；`vitest run packages/sdk/test/coding-diagnose-after-write.test.ts packages/sdk/test/workspace-node.live.test.ts packages/sdk/test/scenario-pack.test.ts packages/sdk/test/session-pack-bindings.test.ts`。
2. 真实 Node Host：真文件写入后执行器真的跑 `node --check`，语法错原文回到模型的观察里。
3. 变异：不调 afterWrite、忽略开关，对应用例变红。

## 落地记录

- 代码：编码包第五样 `coding.diagnose-after-write`（`safe-read`，执行器缝 `coding.diagnostics`，`optional: true`）；`PackTool.optional`——**可选缝要在形状上说清**，绑定时 `requiredExecutorNames` 跳过它（原来任何声明的工具执行器都算必需，「可选」无处落）；`config.workspace.diagnoseAfterWrite`（默认 false）；`createSystemToolRunner({ afterWrite })`，`applyFilePatch` 在回执入账之后、返回之前调一次并把正文拼进观察；装配根只在开关开着时给这个字段，经同一个调用器、同一道门调包工具，执行器缺了 / 炸了只是观察里多一句。
- 证据：`coding-diagnose-after-write.test.ts` 5 条（默认关零调用、开着同一次执行里回灌且写入照常、可选缝缺执行器包照样绑上、执行器炸了写入不受影响、包形状）；`workspace-node.live.test.ts` 1 条真实 Node Host（真文件、执行器真跑 `node --check`，`SyntaxError` 原文回到写入观察）。两处变异各自敏感：写完不调 3 红、忽略开关 1 红。包测试清单从四样改成五样（两处执行器辅助函数补诊断缝，重启用少一个执行器时可调数 3→4）。
- 未跑：真实 Provider；真正的语言服务器执行器（归 App / 编码包仓库）。
