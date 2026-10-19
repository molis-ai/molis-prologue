# 调用归属：每一笔副作用的归属上记着是哪次工具调用、哪次模型调用、哪一步

> 状态：工程通过（2026-10-19，BL-162；本地提交，等评审）。不进队列：[等人](./requirement-order.md)那一条「说得出是谁在要」的延伸，消费 App（Molis Work）按它把一次写盘对到任务图的一步或一次模型调用。

## 完成后能做什么

- 一笔副作用（待批、效果、钩子看到的 `origin`）的归属 `EffectOrigin` 在原来的 `session / run / character` 之外，多三项**引擎盖的**：
  - `toolCall`：模型回复里的 tool call id（就是 `tool-call` / `tool-result` 事件上的 `callId`）。
  - `modelCall`：产生这次工具调用的那一次模型调用，值就是同一跑里那次调用的 `usage-recorded.callId`。
  - `step`：`{ board, node, generation }`——准备这一笔的那一刻，这一跑绑着的任务图子树里**恰好只有它一个**在 `running` 的那一步。零个或多个就没有这一栏。
- App 拿到一笔待批或一份效果，不用再靠「时间上大概是哪一轮」去猜：`modelCall` 能对回 `usage-recorded`（用量、模型、轮次），`toolCall` 能对回 `tool-call` 事件，`step` 能对回任务图。
- 提问（`ask-user`）的 `awaiting-input` 事件上的 `origin` 带同样三项。
- 三项跟着落盘：重启读回来还在；写坏了的（有这一栏但读不成）整条记录按「库里的账不可信」拒绝，不悄悄当成没有。

## 当前问题与证据

- 归属只有 `session / run / character`（`effect-policy/core/pending-state.ts:53` 的 `EffectOrigin`）。同一个 Run 里的几十次写盘，待批上看不出哪一笔是哪次调用要的、哪一次模型回复里的、对应任务图哪一步。
- 事实循环手里都有，只是没往下递：
  - `ToolCallRequest.callId`（`tool/core/invoke.ts:72`）注释写着「只作关联」，`invoke.ts` 里六处 `input.origin?.()`（501、510、546、616、720、761）取归属时从来没把它放进去。
  - 模型调用的编号是 Host 句柄 id（`agent/core/loop-model-call.ts:400` 的 `usage-recorded.callId: handle.id`；流式期间 `state.liveHandle`，同文件 416 行起设、540 行清），工具调用批次走 `invokeCall(call, now)`（`loop-state.ts:356`），不带它。
  - 任务图的位置：`runCells.collaboration?.binding`（`agent-run-collaborators.ts:226` 起的归属闭包就在旁边），归属闭包没看过它。
- 工作区那条路（`workspace/core/mutate-context.ts:48` 的 `boundOrigin(gate)`）只认 `gate.origin` 的三项，上游盖了新的也会被丢在这里。

## 三项为什么这样取

- **不读工具参数，不按时间先后推。** 三项都来自引擎手里已有的事实：请求上的 `callId`（模型回复里的 id）、循环按自己这一轮的 `turnState.callId` 填的 `modelCallId`、任务图此刻的状态。模型在参数里写 `toolCall: "forged"` 也盖不进去（`call-attribution.test.ts` 的 BL162-13 钉住）。
- **`modelCall` 就是 `usage-recorded.callId`。** 一次工具调用批次来自哪一次模型调用，循环在 `loop-tools.ts` 里用这一轮的 `turnState.callId`。**提前开跑的读**（流式边收边跑，只有 `safe-read`）是在流还没结束时、从解析回调里起的：这时那一次模型调用的 Host 句柄就是 `state.liveHandle`，起的那一刻同步取它的 id。能这样取，是因为提前开跑只发生在已经收到过帧字节之后，而 `readRetrySignal` 在 `frameBytes > 0` 时不再给重试或换目标信号——这一次调用不会被丢掉重来，后面写进 `usage-recorded` 的就是同一个 id（失败收场也一样记账）。BL162-20 钉住：第 1 轮提前开跑的读和第 2 轮 `[写, 读]` 里的写、读，各自的 `modelCall` 是它所在那一轮的。
- **`step` 只在说得清的时候盖。** 候选是绑定节点和它按 `parent` 往下的所有后代；其中恰好一个 `running` 才盖，零个或多个都不盖（例如这一跑派出了子任务，绑定节点和子任务节点同时在跑——这一笔算哪一步说不清，不替模型挑）。恰好一个且就是绑定节点自己时，它的代次不是这一跑开尝试时的（节点换了手）也不盖。板读不到不抛，只是不盖：归属是附带的，不能让过门因它失败。每次过门现看，不冻住。
- **不进指纹。** 三项都不进 `inputFingerprint`：同一件事换一次调用要，仍是同一笔（见下面的「已知限度」第一条）。

## 调用链与写主人

```text
模型回复（一次模型调用，Host 句柄 id = usage-recorded.callId）
  → loop-tools：invokeCall(call, now, turnState.callId)                      // 提前开跑的读：startEarly 同步取 state.liveHandle.id
  → loop-state.invokeCall：ToolCallRequest { callId: call.id, modelCallId }
  → tool/core/invoke.ts one()：originNow() = input.origin() + { toolCall: request.callId, modelCall: request.modelCallId }
        input.origin() 由 agent-run-collaborators 的归属闭包给：{ session, run, character?, step? }   // step = runningStepOf(boards, binding)
  → 六处取归属（safe-read 求值与钩子、proposalFor、hookOrigin、ask-user、owner gate）用同一个 originNow()
  → 非 owner：effects.prepare(proposalFor(args))；owner（工作区）：gate.origin → mutate-context.boundOrigin(gate) → prepare
  → freezeOrigin → Pending.origin / Effect.proposal.origin → stored-policy：body 里 origin + meta 列
```

- 写主人：`EffectOrigin` 与 `freezeOrigin` 归 `effect-policy/core/pending-state.ts`；落盘形状与严格读归 `effect-policy/core/stored-policy.ts`；取这一刻的位置归 `composition/core/agent-run-collaboration.ts` 的 `runningStepOf`；盖章归 `tool/core/invoke.ts`。
- 三项是引擎盖的：`ToolCallRequest.modelCallId` 是循环填的字段，不来自参数；`EffectGate.origin` 是调用方（经纪人那一层）给的，**不当授权**（`origin` 从不用来放行，只用来说明和记账）。

## 四层

- **硬边界：** 三项只由引擎盖，不读参数；不进指纹；`step` 只在恰好一个在跑时盖；落盘严格读——这一栏有但读不成，整条记录拒绝（`STORAGE_RECONCILE_REQUIRED`），没有这一栏才是没有；已冻住的归属（含 `step`）不可变。
- **可替换：** 无新增。
- **App 可配：** 无新增。App 读到的是归属上的新字段。
- **用户可调：** 无。

## 包含

- `EffectOrigin` 加 `toolCall?`、`modelCall?`、`step?`；`freezeOrigin` 复制；`stored-policy` 的严格 `parseOrigin`、meta 列（`toolCall`、`modelCall`、`stepBoard`、`stepNode`、`stepGeneration`）与从 meta 重建；待批继承（`reopened` 继承原 `origin`）。
- `ToolCallRequest.modelCallId`；`invoke.ts` 的 `originNow()`；循环 `invokeCall` / `startEarly` 带上模型调用的编号。
- `agent-run-collaboration.ts` 的 `runningStepOf`；`agent-run-collaborators.ts` 的归属闭包盖 `step`。
- 工作区 `boundOrigin` 原样带过这三项。
- `awaiting-input` 事件 `origin` 的类型加三栏（`model/core/types.ts` 里是内联结构类型：`model` 不能反向依赖 `effect-policy`）。
- 公开入口：导出类型 `EffectOrigin`；公开面快照。

## 不包含

- `turn-changes`（`loop-tools.ts` 里每轮一条的「这一轮改了哪些文件」，见 [`evidence-turn-changes.md`](./evidence-turn-changes.md)）：它按轮汇总，不按副作用记，不带这三项。要按调用或步骤对账，用待批和效果上的归属，不改它。
- 指纹与去重语义：同一指纹只准备一次（`effect-policy/core/chain.ts:1097` 起的 `byFingerprint`），**第二次来要同一笔，回的是已有的那笔，归属仍是第一个提案人的**，三项也一样（见下）。
- 子 Agent 到父亲的映射：子 Run 上的写带**子 Run 自己**的 `run`、`toolCall`、`modelCall`，不映射回父亲那次派出它的调用。
- `awaiting-approval` 事件（只有 `character`）和 `listOpenWork` 的 `OpenWorkItem.origin`（另一个形状）：不动。App 要三项走 `pendings.read(ref)` 的 `origin`。

## 已知限度（不是缺陷，下面各有测试或文档钉着）

1. **去重保留第一个提案人的归属。** 同一指纹的第二次提案拿到已有的效果，它的 `toolCall` / `modelCall` / `step` 是第一次的。指纹要这么定（同一件事不因为换了次调用就算两件）；要看第二次是谁来要的，看调用事件，不看效果。
2. **脚本和配方里的步骤没有这三项。** `run-script`（`agent-run-tool-runner.ts:484` 的 `runScript`）和配方（同文件 527 行的 `runRecipeStep`）里每一步经 `invoker.invoke({ request: { name, args } })` 调工具，请求上本来就没有 `callId`，也没有 `modelCallId`：它们是一次工具调用里的子步骤，不是某次模型回复里的调用。将来如要让子步骤继承外层那次工具调用的编号，是另一刀。
3. **没过门的调用没有这三项。** 工作区的 `changePath`、交互进程（stdin）等调 `boundOrigin()` 时没有 `gate`，没有可带的东西，不补不猜。
4. **子 Run 的写带子 Run 自己的编号**（见「不包含」）。
5. **绑定节点在跑但代次不符时不盖 `step`**；子树里别的节点在跑时也不盖。宁可没有，不盖错。

## 允许修改路径

`packages/sdk/src/effect-policy/core/{pending-state,stored-policy,chain}.ts`、`packages/sdk/src/effect-policy/api/index.ts`、`packages/sdk/src/index.ts`、`packages/sdk/src/tool/core/invoke.ts`、`packages/sdk/src/agent/core/{loop-state,loop-tools,loop-model-call}.ts`、`packages/sdk/src/composition/core/{agent-run-collaboration,agent-run-collaborators}.ts`、`packages/sdk/src/workspace/core/mutate-context.ts`、`packages/sdk/src/model/core/types.ts`；测试 `packages/sdk/test/{call-attribution,pending,pending-survives-restart}.test.ts`、`packages/sdk/test/workspace-mutate.live.test.ts`、`packages/sdk/test/__snapshots__/public-surface.txt`；文档 `packages/sdk/src/effect-policy/README.md`、`docs/slices/{README,requirement-order,call-attribution}.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：待批和效果的 `origin` 带 `toolCall`、`modelCall`，绑了任务图并且子树里只有一步在跑时带 `step`；`awaiting-input` 事件同。
- 失败：板读不到、没有 Run、没有 `callId`（脚本、配方）时那一项就没有，过门照常。调用方不用判断这些栏是否在。
- 取消、过期：不改归属；归属随等待走完它的生命周期。
- 恢复（重启）：三项随等待和效果落盘。读回来时：有这一栏且读得成就原样回；没有这一栏就是没有；**有但读不成**（例如 `step.generation` 不是正整数、`toolCall` 是空串）整条记录被当成损坏的账拒绝，和其他读不懂的栏同一个做法。

## 验证与完成标准

1. `pnpm exec tsc -p tsconfig.typecheck.json --noEmit`。
2. `call-attribution.test.ts`（新）：绑了任务图的跑待批归属三项齐全且和效果上的是同一份、第二笔因 `c1` 也在跑所以不盖 `step`（BL162-10）；没绑任务图只有两个编号（11）；一次回复里两个调用 `modelCall` 相同、`toolCall` 各是各的（12）；参数里写的归属不算数（13）；App 自己的执行器那条经纪人层过门的路同样带着（14）；提前开跑的读和不提前的写、读各带自己那一轮的 `modelCall`（20）；`awaiting-input` 事件带三项且和待答那笔一致（30）；`runningStepOf` 的 7 种板面（40 至 46）。
3. `pending.test.ts`（BL162-04、05）：归属冻住并复制，`readByOrigin` 不受新栏影响，未盖章的归属不多出键。`pending-survives-restart.test.ts`（BL162-01 至 03）：盖章的归属跨重启原样回来，meta 列落了；没盖的原样回来；九种写坏的归属都拒绝。
4. `workspace-mutate.live.test.ts`（BL162-50，真实 Node Host + 真磁盘）：写的待批带门给的三项，经 Host 存储读回来一项不少。
5. `public-surface.test.ts`：快照只多 `type EffectOrigin` 一行。
6. 变异：每组断言各对应一处改动，记红绿（落地记录）。

## 落地记录

- 代码与证据：`call-attribution.test.ts` 14 条、`pending.test.ts` 21 条、`pending-survives-restart.test.ts` 9 条、`public-surface.test.ts` 4 条全过；真实 Node Host + 真磁盘的 `workspace-mutate.live.test.ts` 30 条全过（含 BL162-50）；`tsc` 过。与这一刀相关的 106 个非 live 文件（凡提到归属、`usage-recorded`、等待、`createToolInvoker` 的，加 agent / tool / taskboard / workspace / hook / effect / subagent 各组）共 1599 条全过——其中 5 条（`subagent-recovery`、`subagent-workspaces` 里换进程的夹具）要先 `pnpm --filter @prologue/sdk run build` 才有 `dist`，建好后重跑通过。公开面快照只多一行 `type EffectOrigin`。
- 变异：25 处，24 处红。三项各自不盖（M01 至 M03，BL162-10 至 14、20、30 红）；提前开跑那一路不带或带错编号（M04、M05，只有 BL162-20 红：这一条就是为它写的）；`step` 永远盖绑定（M06）、不看后代（M07）、取第一个（M08）、不比代次（M09）、子树外的算上（M10）、不要求在跑（M11）；六处取归属各自退回旧写法（M13 至 M17 红）；落盘读时丢掉写坏的 `step` 或 `toolCall`（M18、M19）、少一列 meta（M20）、代次 0 收下（M21）、`step` 不复制（M22）、冻结时丢 `toolCall`（M23）；工作区 `boundOrigin` 不带 `toolCall` 或 `step`（M24、M25，BL162-50 红）。**唯一活下来的是 M12**：只读调用的策略求值（`safe-read` 的 `evaluate`）取归属时退回旧写法——求值只回一个决定，不暴露归属，三项也不在任何规则可匹配的字段里，没有外部看得到的结果。留在原处是为了六处取同一份，不是因为有测试钉着。
- 没跑：**真实 Provider。** 真实模型回复里盖 `toolCall`、`modelCall` 的整条路只在内存 Host 的脚本回复上验过；真实 Node Host 上验的是「门给了三项，落盘读回来一项不少」（BL162-50）。全量非 live 套件也没跑（只跑了上面 106 个相关文件）。
- 去重（第一个提案人的归属留在已有效果上）、脚本与配方步骤、`changePath` 与交互进程、子 Run 的写：见上面「已知限度」，没有代码改动，也没有专门断言（它们是不盖，不是盖错）。
