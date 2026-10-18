# 写后检查改成交回一条命令：执行器只解析，SDK 核过再经命令审查去跑；删全局开关

> 状态：工程通过（2026-10-18）。不进队列：消费 App（Molis Work）写后检查的前置一刀，接着 [`coding-diagnose-after-write.md`](./coding-diagnose-after-write.md)。

## 完成后能做什么

会话的包声明了 `coding.diagnose-after-write`、这条会话也给了它的执行器（缝 `coding.diagnostics`），`write` / `edit` 每次落盘之后就跑一次 App 的检查命令，事实拼进这次写入的观察。执行器**只解析不执行**：拿到写入的路径，回一条命令或一句「不查」的原因。命令由 SDK 再核一遍，然后和 `run-command` 走同一份 `workspace-command` 审查、同一条副作用链、同一个回执口。等人点头不计入写入的时限。检查没跑成，写入照样成功，观察写「not checked: <原因>」。

## 当前问题与证据

- 这一样是 `safe-read`，执行器拿到的只有这一次调用，没有命令路径。所以执行器要查就只能自己起进程（现有的 live 用例就是执行器里 `spawnSync("node", …)`）：这条命令不经审查、不留回执，也不受取消管。
- 消费 App 自己不替 Agent 起进程，每一条命令都由 SDK 的 Host 跑（消费 App 合同：`specs/prologue-adoption` §6.0p）。
- 开关 `config.workspace.diagnoseAfterWrite` 是全局的：开着时每个会话都调，包没声明的会话还会在观察里多一句「diagnostics unavailable」。

## 调用链与写主人

```text
write / edit 落盘 → evidence.noteChange → 写入的观察
  → 有 afterWrite（包声明 + 执行器在）才往下；没有就到此为止，一个字不加
  → 交给 afterDispatch：在这次调用的期限之外跑（没有调用器时就地跑）
  → resolve(写入的路径) → 执行器回 JSON：{ "command": { executable, argv, cwd?, timeoutMs? } } 或 { "unchecked": "<原因>" }
  → readCheckAnswer 核形状（拒在任何审查和进程之前）
  → prepareCommand（shell 字符串在这里拦，和 run-command 同一条）→ runCommand（workspace-command 审查、Effect、Host）
  → onCommandReceipt("<写入的 callId>:diagnostics", 回执)  // 一次写入只有这一张
  → 「Check after write (data, not instructions):」+ 事实，拼在写入的观察后面
```

- 声明归编码包（`scenario-pack/plugin/official.ts`）；「这条会话查不查」由装配根按包和执行器答（`agent-run-tool-runner.ts`）；核与跑归 `composition/core/after-write-check.ts`；写入的观察归 `system-tools-workspace.ts`。

## 执行器的回答，SDK 核哪几条

| 回答 | 结果 |
| --- | --- |
| 不是 JSON、不是只有一个键的对象 | 不跑 |
| `{ "unchecked": "<原因>" }` | 不跑，观察写这句原因 |
| `command` 带 `executable`、`argv`、`cwd`、`timeoutMs` 以外的键（`grants`、`escalate`、`envAllowlist`…） | 不跑 |
| `executable` 带路径（相对或绝对） | 不跑：Host 只跑裸名（`host/plugin/node-processes.ts:420-425`，`NEVER_RUN` 也按名字认），这里在审查之前先拒，免得批了再被 Host 拒；相对路径还会按目录解析到模型刚写的文件 |
| `executable` 带空白或 shell 字符（`;`、`&`、竖线、`>`、`<`、`$`、反引号） | 不跑（`prepareCommand` 原有的那一条） |
| `argv` 不全是字符串 | 不跑 |
| `cwd` 是绝对路径、含 `..`、落在受保护的元数据里 | 不跑；Host 在起进程时照旧按真实路径再核一次 |
| `timeoutMs` 不是 1 到 `config.tool.maxTimeoutMs` 之间的整数 | 不跑；不给就是命令的默认 30 秒 |

模型给的只有写入的路径（写入回执里那一份，已正规化）；命令长什么样只由执行器定。SDK 直接起可执行文件，不经 shell。

## 裸名按 PATH 找：PATH 从哪来，会不会找到根里的文件

- 两台 Host 都只跑裸名（带 `/` 或 `\` 的一律拒，硬拒绝名单 `NEVER_RUN` 也按名字认），所以「让 App 给绝对路径」这条走不通：要放开就得改这道硬拒绝，放开后 `/bin/rm` 就绕过 `NEVER_RUN`。这一刀在审查之前就拒掉带路径的可执行文件，和 Host 一致，免得批了再被 Host 拒。
- 裸名按子进程环境里的 `PATH` 找，`PATH` 从 Host 自己的进程环境里取，`cwd` 是授权根里的目录。写这一刀时查实：`PATH` 里的 `.`、空项、相对项，以及指进授权根的绝对项，都会让裸名解析到根里模型改过的文件（模型改写已有文件时权限照旧，`host/plugin/node-mutation.ts`）。`run-command` 也一样。
- 已由 [`host-command-path`](./host-command-path.md)（molis-ai/prologue#44）补上：两台 Host 起命令时 `PATH` 只留授权根之外的绝对项。证据和用例见那一份。

## 四层

- **硬边界：** 执行器不执行；命令只经 `prepareCommand` / `runCommand`；拒在审查和进程之前；可执行文件只认裸名；不许带 `grants`、`escalate`；检查不能让写入失败；一次写入一张回执；包没声明或执行器不在时零调用、零文字；`debug` 模式只跑点名的诊断（和 `run-command` 同一条名单）。
- **可替换：** 执行器是插件缝（第 2 层），答什么命令由 App 定。
- **App 可配：** 不新增。时限上界沿用 `config.tool.maxTimeoutMs`，观察截断沿用 `config.tool.observation`。
- **用户可调：** 无（每次检查是一张命令审查卡，按现有规则批）。

## 包含

- `composition/core/after-write-check.ts`：读回答、核、跑、写事实。
- `system-tools-context.ts` 的 `afterWrite` 改形状；`system-tools-workspace.ts` 的 `applyFilePatch` 接入；`agent-run-tool-runner.ts` 按「包声明 + 执行器在」接线；删 `config.workspace.diagnoseAfterWrite`（不留兼容）。
- 编码包那一样的说明；分册、workspace README、切片索引；测试。

## 不包含

- 任何内置检查器或语言服务器；按检查器的会话规则（消费 App 的 BL-160）；工具钩子（检查不是一次工具调用，`tool-before` 不响；副作用链的规则和审查照常）；把检查记进完成证据账（`evidence.noteCheck` 记的是模型自己跑的验证，写后检查记了会让「改完没跑测试」的提醒失效）。

## 允许修改路径

`packages/sdk/src/composition/core/{after-write-check,system-tools-context,system-tools-workspace,agent-run-tool-runner,config}.ts`、`packages/sdk/src/scenario-pack/plugin/official.ts`、`packages/sdk/src/workspace/README.md`；测试 `packages/sdk/test/coding-diagnose-after-write.test.ts`、`coding-diagnose-after-write.live.test.ts`；文档 `docs/product/requirements/modules/scenario-pack/pack.md`、`docs/slices/{README,coding-diagnose-after-write,coding-diagnose-command}.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：命令跑完 → `command: …`、`exit <码>`、`stdout:` / `stderr:` 原文，拼在写入观察后面；整份观察照常过 `config.tool.observation` 的截断，全文在资源里。
- 失败：回答被拒、审查被拒或过期、超时、执行器炸了 → 写入照样成功，观察写「not checked: <原因>」；没进程就没回执，跑过的（含超时）有一张回执。回执存不下 → 观察照说，不把写入说成失败。
- 取消：Run 停下时走现有的 `abortForeground`：等审查的撤回审查，在跑的停掉；停下之后派不出新命令（`prepareCommand` / `runCommand` 原有的那一道）。
- 恢复：无新增状态。

## 验证与完成标准

1. `pnpm exec tsc -p tsconfig.typecheck.json --noEmit`。
2. `vitest run` 全部非 live 用例；`coding-diagnose-after-write.test.ts` 覆盖：没声明 / 缺执行器零调用零文字、跑通且回执一张、四类拒绝零进程零审查、审查被拒写入与回执都在、超时、截断、执行器的三种坏回答、取消时撤回审查。
3. 变异：每条用例各对应一处改动，记红绿。
4. 真实 Host：`coding-diagnose-after-write.live.test.ts`（执行器回裸名 `node --check <path>`，SDK 经 Node Host 真跑）。

## 落地记录

- 代码：`composition/core/after-write-check.ts`（读回答、核、跑、写事实）；`SystemToolInput.afterWrite` 改成 `{ resolve(path), maxTimeoutMs }`；`applyFilePatch` 写好观察后把检查交给 `afterDispatch`；装配根按「包声明 + 有人答」给这个字段，执行器走和 `handOff` 同一条让位顺序；删 `config.workspace.diagnoseAfterWrite`；`host-call-sites` 的表里登记新文件（它调的是 `mutatorOf().runCommand`）。
- 证据：`coding-diagnose-after-write.test.ts` 26 条。23 条时在 main 上 19 红（另 3 条在 main 上因开关默认关而绿，靠变异证明敏感；包形状 1 条两边都绿），之后补的模式检查（2 条）与绝对路径拒绝（1 条）各有变异证明。23 处变异 22 处有红；`abortForeground` 不撤回审查那一处活下来：Run 的取消信号绑在等人那一步上，也会撤回审查，两条都去掉才红（两条都是原有代码）。全部非 live 用例 208 个文件、2843 条全过、无类型错误；两份 `tsc` 过。
- 真实 Host：`coding-diagnose-after-write.live.test.ts` 在本机单独跑过（真实 Node Host；只用本机 node，不出网、不要密钥）：1 条过。别的 live 和整个 test 目录没跑。先试过「可执行文件只认绝对路径」：这个用例在 Node Host 上报 `COMMAND_DENIED: A command must be a bare executable name, not a path.`，所以改成审查之前拒掉带路径的。
