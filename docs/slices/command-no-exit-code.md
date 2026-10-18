# 命令没有退出码时照实说：不写 `exit undefined`

> 状态：工程通过（2026-10-19）。不进队列：消费 App（Molis Work）接写后检查时实测发现的缺陷，接着 [`coding-diagnose-command.md`](./coding-diagnose-command.md)。

## 完成后能做什么

- 写后检查的命令起不来（可执行文件不在 `PATH` 上、没有执行权限），或者被一个信号结束：写入的观察写 `not checked: no exit code: the command could not start, or a signal ended it`，和超时、停下同一种说法；写入照样成功，派出过的那一笔照样有回执。
- 模型自己的 `run-command` 遇到同样的情形：观察写 `exit none (no exit code: the command could not start, or a signal ended it)`。

## 当前问题与证据

- 两处都把回执的退出码直接拼成字：`after-write-check.ts` 的 `` `exit ${receipt.exitCode}` ``、`system-tools-workspace.ts` 的 `String(receipt.exitCode)`。
- Node Host 起不来进程时（`child.on("error")`）、进程被信号结束时（`close` 的 `code` 是 `null`），回执的 `exitCode` 都是 `undefined`，`cancelled`、`timedOut` 都是 `false`（`CommandReceipt` 的说明：启动失败不能写成取消，也不能冒充 0）。
- 实测（Molis vendored 包、真实 Node Host，检查器的可执行文件写成一个不存在的名字）：写入的观察以 `Check after write (data, not instructions):\ncommand: molis-no-such-checker a.js\nexit undefined` 结尾。`exit undefined` 读起来像一个退出码，模型会把它当成检查的结论；而写后检查自己的规则是「没跑成的一律写 not checked」。
- 后台命令那一处早就写成 `finished with exit unknown`，不在这一刀里。

## 调用链与写主人

```text
写入落盘 → checkAfterWrite → runCommand(plan) → CommandReceipt
  → 取消 / 超时 → not checked: stopped / timed out（不变）
  → exitCode 是 undefined → not checked: NO_EXIT_CODE（新）
  → 其余 → command: … / exit N / stdout / stderr（不变）
run-command → runCommand(plan) → exit <取消 | 超时 | none (NO_EXIT_CODE) | N>
```

- 说法归 `composition/core/after-write-check.ts` 的 `NO_EXIT_CODE`（不导出），`system-tools-workspace.ts` 用同一句。

## 四层

- **硬边界：** 不变：检查不能让写入失败；回执照实记下派出过的那一笔。新增：没有退出码的命令不被说成有一个退出码。
- **可替换 / App 可配 / 用户可调：** 无。

## 包含

- 两处观察文字；真实 Node Host 上的两条测试。
- 文档：本文件、切片索引。

## 不包含

- 分清「起不来」和「被信号结束」：回执现在没有字段说是哪一种，要分就得改 `CommandReceipt` 和每一台 Host（Node、内存、远端），等有人要再做。
- 后台命令和 Host 的回执本身。

## 允许修改路径

`packages/sdk/src/composition/core/{after-write-check,system-tools-workspace}.ts`；测试 `packages/sdk/test/{coding-diagnose-after-write,command-buttons}.live.test.ts`；文档 `docs/slices/{README,command-no-exit-code}.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：有退出码的照原样写。
- 失败：起不来或被信号结束 → 写后检查写 `not checked: …`，`run-command` 写 `exit none (…)`；写入、回执不变。
- 取消、超时：不变，仍按原来的说法写，先于这一条判。
- 恢复：无新增状态。

## 验证与完成标准

1. `pnpm exec tsc -p tsconfig.typecheck.json --noEmit`。
2. `coding-diagnose-after-write.live.test.ts` 新增 1 条（真实 Node Host，检查器的可执行文件不存在：观察以 `not checked: no exit code: …` 结尾、不含 `undefined`，盘上是写入的内容，回执挂在 `c1:diagnostics`）；`command-buttons.live.test.ts` 新增 1 条（`run-command` 起一个不存在的可执行文件：观察以 `exit none (no exit code: …)` 开头、不含 `undefined`）。
3. 变异：两处改回直接拼退出码，这两条各红一条。
