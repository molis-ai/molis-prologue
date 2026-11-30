# 调用归属：每一笔副作用的归属上记着是哪次工具调用、哪次模型调用、哪一步

> 状态：工程通过（2026-10-19，BL-162；#54 已合并，其评审记下的 K1 至 K5 由「调用归属 K1–K5」这一刀补完，见落地记录）。不进队列：[等人](./requirement-order.md)那一条「说得出是谁在要」的延伸，消费 App（Molis Work）按它把一次写盘对到任务图的一步或一次模型调用。

## 完成后能做什么

- 一笔副作用（待批、效果、钩子看到的 `origin`）的归属 `EffectOrigin` 在原来的 `session / run / character` 之外，多三项可选的（引擎那几条路由引擎盖；**只作关联，不作授权**，见「调用链与写主人」）：
  - `toolCall`：模型回复里的 tool call id（就是 `tool-call` / `tool-result` 事件上的 `callId`）。
  - `modelCall`：产生这次工具调用的那一次模型调用，值就是同一跑里那次调用的 `usage-recorded.callId`。
  - `step`：`{ board, node, generation }`——准备这一笔的那一刻这一跑绑着的那一步：**只认绑定节点**，它在 `running`、代次还是这一跑开尝试时的那一代才有这一栏；后代不看。
- App 拿到一笔待批或一份效果，不用再靠「时间上大概是哪一轮」去猜：`modelCall` 能对回 `usage-recorded`（用量、模型、轮次），`toolCall` 能对回 `tool-call` 事件，`step` 能对回任务图。
- 提问（`ask-user`）的 `awaiting-input` 事件上的 `origin` 带同样三项。
- 三项跟着落盘：重启读回来还在；写坏了的（有这一栏但读不成）整条记录按「库里的账不可信」拒绝，不悄悄当成没有。收的时候用同一个判据：读不回来的值在 `effects.prepare`、开等待和工作区的 `gate.origin` 进门那一刻就拒（`EFFECT_ORIGIN_INVALID`，零写入），SDK 不收一个重启后自己读不回来的归属。
- 编号有长度上限：`toolCall`、`modelCall`、`step.board`、`step.node` 各自最多留 256 个字符（`ORIGIN_STAMP_CHARS`），也是上面那个共用取法（`originStamp`）的一部分：超长的截到 256 再收（不劈开代理对），进门、读回、引擎盖章都一样，调用照常完成。（2026-11-30 起，113-7 `E-06`；原来进门超长当场拒、引擎不盖那一项。下文落地记录里「超长拒 / 不盖」的描述是当时的行为。）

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
- **`step` 只认绑定节点。** 绑定节点此刻在 `running`、代次还是这一跑开尝试时的那一代才盖；不在跑（例如这一跑已经用 `board-report` 把它报成 `blocked` 或 `succeeded`）或换了手（代次变了），这一跑此刻就不是哪一步的执行者，不盖。**后代不看**：子任务那一步由子 Run 自己绑、自己盖（`composition/core/surfaces.ts` 派子任务时给子 Run 的 `collaboration`），父 Run 的写经过的是父 Run 自己的门（每个 Run 一份），所以后代在跑既不盖后代，也不挡绑定节点——看后代只会把父 Run 的写记到子任务头上。板已经不在（`TASKBOARD_NOT_FOUND`）不抛，只是不盖：归属是附带的，不能让过门因它失败；**读板时别的错误照常抛出**（存储不可用、实现的缺陷），不当成「没有步骤」吞掉（BL162-47）。每次过门现看，不冻住。
- **不进指纹。** 三项都不进 `inputFingerprint`：同一件事换一次调用要，仍是同一笔（见下面的「已知限度」第一条；BL162-15 钉住）。
- **（E-06 前）编号的长度上限是 256 个字符，一个常量、一个判据。** `toolCall` 是服务商回复里的 id，`modelCall` 是 Host 句柄的 id：都不归我们管，却会原样写进等待、效果和 `awaiting-input` 事件，Host 存储又不限一条记录的大小。接一个会吐超长 id 的服务商，每笔副作用的账都会跟着变大，所以和 `about` 的两段（200）、任务图的输入引用一样给一个有界的写法：`pending-state.ts` 的 `ORIGIN_STAMP_CHARS = 256` 与 `isOriginStamp`，`freezeOrigin` 收和读都用它。取 256，因为它是 SDK 里引用 id 的上限（`kernel/core/identity.ts` 的 `ID`），比任务图绑定时板与节点编号的 200（`COLLABORATION_ID_CHARS`）宽，绑定过的步骤一定收得下；真实服务商的 tool call id 在几十个字符之内。引擎盖章（`invoke.ts` 的 `originNow`）用**同一个** `isOriginStamp`：超长的编号不盖，不让整次工具调用失败；App 经 `effects.prepare` 和 `gate.origin` 给的超长值，按 `EFFECT_ORIGIN_INVALID` 当场拒（BL162-06、07）。BL162-16、17 钉住引擎那一路：超长的 tool call id 与超长的 Host 句柄 id 各自不盖那一项、调用照常完成，正好等于上限的照盖。`session` / `run` / `character` 是 SDK 自己造的引用 id，不在这个上限里。

## 调用链与写主人

```text
模型回复（一次模型调用，Host 句柄 id = usage-recorded.callId）
  → loop-tools：invokeCall(call, now, turnState.callId)                      // 提前开跑的读：startEarly 同步取 state.liveHandle.id
  → loop-state.invokeCall：ToolCallRequest { callId: call.id, modelCallId }
  → tool/core/invoke.ts one()：originNow() = input.origin() + { toolCall: request.callId, modelCall: request.modelCallId }   // 编号过 originStamp：非空才盖，超 256 截断（E-06）
        input.origin() 由 agent-run-collaborators 的归属闭包给：{ session, run, character?, step? }   // step = runningStepOf(boards, binding)
  → 六处取归属（safe-read 求值与钩子、proposalFor、hookOrigin、ask-user、owner gate）各调一次 originNow()：同一个取法，每次现取、不是同一份快照
  → 非 owner：effects.prepare(proposalFor(args))；owner（工作区）：gate.origin → mutate-context.boundOrigin(gate) → prepare
  → 链的 prepare 先收提案（freezeOrigin 核归属，不合规就 EFFECT_ORIGIN_INVALID），再按指纹找
  → Pending.origin / Effect.proposal.origin → stored-policy：body 里的 origin；读回来用同一个 freezeOrigin（meta 列仍只有原来的 session / run / character）
```

- 写主人：`EffectOrigin` 与 `freezeOrigin`（收和读共用的判据）归 `effect-policy/core/pending-state.ts`；落盘形状与严格读归 `effect-policy/core/stored-policy.ts`（读用同一个 `freezeOrigin`）；取这一刻的位置归 `composition/core/agent-run-collaboration.ts` 的 `runningStepOf`；盖章归 `tool/core/invoke.ts`。
- 三项的来路：引擎那几条路由引擎盖（`ToolCallRequest.callId` 来自模型回复，`modelCallId` 是循环填的字段，都不来自工具参数）；App 经 `effects.prepare` 的 `proposal.origin` 和 `gate.origin`（例如 `createSystemToolRunner`）给的原样收，只在 `freezeOrigin` 的判据之内。**三项只作关联，不作授权**：`origin` 从不用来放行，只用来说明和记账。`toolCall` 是服务商回复里的 id，本地或 OpenAI 兼容的服务商那里它就在模型输出里；要按 `step` 做授权或计费，得另有一条可信的事实，不能拿这三项。

## 四层

- **硬边界：** 引擎那几条路由引擎盖，不读工具参数，盖的编号也过同一把尺（非空、不超 256）；App 经 `effects.prepare` 和 `gate.origin` 给的原样收（在 `freezeOrigin` 的判据之内，编号不超 256）；三项只作关联，不作授权；不进指纹；`step` 只认绑定节点（在跑、代次相符），后代不看；收和读同一个判据——在却不合规的栏进门就拒（`EFFECT_ORIGIN_INVALID`，零写入），落盘的这一栏读不成，整条记录拒绝（`STORAGE_RECONCILE_REQUIRED`），没有这一栏才是没有；已冻住的归属（含 `step`）不可变。
- **可替换：** 无新增。
- **App 可配：** 无新增。App 读到的是归属上的新字段。
- **用户可调：** 无。

## 包含

- `EffectOrigin` 加 `toolCall?`、`modelCall?`、`step?`；`freezeOrigin` 复制、冻住，并且是收和读共用的判据（编号非空、不超 `ORIGIN_STAMP_CHARS`）：在却不合规的栏报 `EFFECT_ORIGIN_INVALID`（新错误码，登记在 `kernel/core/error.ts`），一栏都没有就是没有归属、不留空对象；`effect-policy/core/index.ts` 把它给工作区用。`stored-policy` 的严格 `parseOrigin` 就是它。链的 `prepare` 先收提案（核归属）再按指纹找。待批继承（`reopened` 继承原 `origin`）。**meta 列不加**：仍只有原来的 `session / run / character`。
- `ToolCallRequest.modelCallId`；`invoke.ts` 的 `originNow()`；循环 `invokeCall` / `startEarly` 带上模型调用的编号。
- `agent-run-collaboration.ts` 的 `runningStepOf`（只看绑定节点；读板时只认「板不在」`TASKBOARD_NOT_FOUND`，别的错误照常抛）；`agent-run-collaborators.ts` 的归属闭包盖 `step`。
- 工作区 `boundOrigin` 不逐栏列举：`freezeOrigin({ ...gate.origin, session, run })`，门给的几栏原样带过，Session、Run 门没给时用工作区的兜底，一栏都没有就是没有。归属以后再多一栏，这里不用跟着改。
- `awaiting-input` 事件 `origin` 的类型加三栏（`model/core/types.ts` 里是内联结构类型：`model` 不能反向依赖 `effect-policy`）。
- 公开入口：导出类型 `EffectOrigin`；公开面快照。错误码 `EFFECT_ORIGIN_INVALID` 进 `PrologueErrorCode` 联合（公开面快照只列导出的名字和种类，不变）。

## 不包含

- `turn-changes`（`loop-tools.ts` 里每轮一条的「这一轮改了哪些文件」，见 [`evidence-turn-changes.md`](./evidence-turn-changes.md)）：它按轮汇总，不按副作用记，不带这三项。要按调用或步骤对账，用待批和效果上的归属，不改它。
- 指纹与去重语义：同一指纹只准备一次（`effect-policy/core/chain.ts` 的 `prepare` 里的 `byFingerprint`），**第二次来要同一笔，回的是已有的那笔，归属仍是第一个提案人的**，三项也一样（见下）。
- 子 Agent 到父亲的映射：子 Run 上的写带**子 Run 自己**的 `run`、`toolCall`、`modelCall`，不映射回父亲那次派出它的调用。
- `awaiting-approval` 事件（只有 `character`）和 `listOpenWork` 的 `OpenWorkItem.origin`（另一个形状）：不动。App 要三项走 `pendings.read(ref)` 的 `origin`。
- 一跑自己推进子步骤（不派子任务，自己把孩子报成 `running`）时盖那个孩子：要另一条事实（这一跑自己报进 `running` 的是哪一步），从板面推不出来，另开一刀。
- 原来那三列 meta（`session / run / character`）同样只写不读；删不删另开一刀，这一刀不扩大。

## 已知限度（不是缺陷，下面各有测试或文档钉着）

1. **去重保留第一个提案人的归属。** 同一指纹的第二次提案拿到已有的效果，它的 `toolCall` / `modelCall` / `step` 是第一次的。指纹要这么定（同一件事不因为换了次调用就算两件）；要看第二次是谁来要的，看调用事件，不看效果。BL162-15 钉住：同一个 `pure` 工具、同样的参数，两次模型回复里各发一次，第二次拿到同一个效果、同一条等待，归属仍是第一次的。
2. **脚本和配方里的步骤没有这三项。** `run-script`（`agent-run-tool-runner.ts:484` 的 `runScript`）和配方（同文件 527 行的 `runRecipeStep`）里每一步经 `invoker.invoke({ request: { name, args } })` 调工具，请求上本来就没有 `callId`，也没有 `modelCallId`：它们是一次工具调用里的子步骤，不是某次模型回复里的调用。将来如要让子步骤继承外层那次工具调用的编号，是另一刀。
3. **没过门的调用没有这三项。** 工作区的 `changePath`、交互进程（stdin）等调 `boundOrigin()` 时没有 `gate`，没有可带的东西，不补不猜。
4. **子 Run 的写带子 Run 自己的编号**（见「不包含」）。
5. **`step` 只认绑定节点。** 绑定节点不在跑（例如报成了 `blocked`、`succeeded`）或代次不符时不盖；后代在跑时不盖后代（后代那一步由它自己的执行者盖），也不因此不盖绑定节点。宁可没有，不盖错。
6. **同一个值，三套叫法；统一留给以后的命名清理。** 不改任何公开字段名（改名会打断消费方，也是合同变更）。对照：**工具调用**的编号——`ToolCallRequest.callId`、`tool-call` 事件的 `call.id`、`tool-result.callId`、`inputs-acknowledged.toolCallId`、`awaiting-input.origin.toolCall`、`EffectOrigin.toolCall`；**模型调用**的编号——`usage-recorded.callId`、`steer-read.callId`、`inputs-acknowledged.callId`、`ToolCallRequest.modelCallId`、`awaiting-input.origin.modelCall`、`EffectOrigin.modelCall`。事件上的 `callId` 有时是模型调用、有时是工具调用，看事件类型；同一个 `ModelEvent` 联合里 `awaiting-input.origin.toolCall` 和 `inputs-acknowledged.toolCallId` 是同一个值的两个名字。`model/core/types.ts` 与 `invoke.ts` 的字段旁各写了一句。
7. **六处取归属各调一次 `originNow()`，同一个取法，不是同一份快照。** 钩子、策略求值、提问、副作用链每处现取、现看板：板在这几处之间变了（例如这一跑刚把自己那一步报成 `blocked`），几处看到的 `step` 可能不同；`character` 以前就是这样。每一处记下的是它自己那一刻的事实。
8. **`awaiting-input` 事件上的 `origin` 是 `EffectOrigin` 的内联镜像**（`model` 不能反向依赖 `effect-policy`）。两边栏对不上编译不过：`packages/sdk/test/origin-mirror.typecheck.ts` 查两个方向的赋值，也查栏的名字一一对应（可选栏多一个，赋值看不出来）。

## 允许修改路径

`packages/sdk/src/effect-policy/core/{pending-state,stored-policy,chain,index}.ts`、`packages/sdk/src/kernel/core/error.ts`、`packages/sdk/src/effect-policy/api/index.ts`、`packages/sdk/src/index.ts`、`packages/sdk/src/tool/core/invoke.ts`、`packages/sdk/src/agent/core/{loop-state,loop-tools,loop-model-call}.ts`、`packages/sdk/src/composition/core/{agent-run-collaboration,agent-run-collaborators}.ts`、`packages/sdk/src/workspace/core/mutate-context.ts`、`packages/sdk/src/model/core/types.ts`；测试 `packages/sdk/test/{call-attribution,pending,pending-survives-restart}.test.ts`、`packages/sdk/test/origin-mirror.typecheck.ts`、`packages/sdk/test/workspace-mutate.live.test.ts`、`packages/sdk/test/__snapshots__/public-surface.txt`；文档 `packages/sdk/src/effect-policy/README.md`、`docs/slices/{README,requirement-order,call-attribution}.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：待批和效果的 `origin` 带 `toolCall`、`modelCall`，绑了任务图并且绑定节点在跑（代次相符）时带 `step`；`awaiting-input` 事件同。
- 失败：板已经不在、没有 Run、没有 `callId`（脚本、配方）、编号超长或为空（服务商或 Host 给的）时那一项就没有，过门照常；读板时遇到「板不在」之外的错误，错误照常抛出（BL162-47）。调用方不用判断这些栏是否在。App 给的归属有一栏在却不合规：`effects.prepare`、开等待、工作区的写当场拒绝（`EFFECT_ORIGIN_INVALID`），什么都没写。
- 取消、过期：不改归属；归属随等待走完它的生命周期。
- 恢复（重启）：三项随等待和效果落盘。读回来时：有这一栏且读得成就原样回；没有这一栏就是没有；**有但读不成**（例如 `step.generation` 不是正整数、`toolCall` 是空串）整条记录被当成损坏的账拒绝，和其他读不懂的栏同一个做法。收的时候用同一个判据，所以 SDK 自己收下的不会落到这一步。

## 验证与完成标准

1. `pnpm exec tsc -p tsconfig.typecheck.json --noEmit`。
2. `call-attribution.test.ts`（新）：绑了任务图的跑待批归属三项齐全且和效果上的是同一份，第二笔时后代 `c1` 也在跑，仍盖绑定节点 `root`（BL162-10）；没绑任务图只有两个编号（11）；一次回复里两个调用 `modelCall` 相同、`toolCall` 各是各的（12）；参数里写的归属不算数（13）；App 自己的执行器那条经纪人层过门的路同样带着（14）；同一个 `pure` 工具、同样的参数在两次模型回复里各发一次，第二次拿到第一次那笔效果和那条等待、归属仍是第一次的——三项不进指纹（15）；提前开跑的读和不提前的写、读各带自己那一轮的 `modelCall`（20）；`awaiting-input` 事件带三项且和待答那笔一致（30）；`runningStepOf` 的板面（40 至 46：只认绑定节点；后代在跑不盖后代、也不挡绑定节点；绑定节点报成 `blocked` / `succeeded` 或换了手都不盖）；编号超长（服务商给的 tool call id、Host 给的模型调用编号）引擎不盖那一项、调用照常完成，正好等于上限的照盖（16、17）；绑定上限不超过归属编号上限（18）；读板时只认「板不在」，存储不可用、普通 Error、非 Error 的抛出值都照常抛出（47）。
3. `pending.test.ts`（BL162-04、05）：归属冻住并复制，`readByOrigin` 不受新栏影响，未盖章的归属不多出键。`pending-survives-restart.test.ts`（BL162-01 至 03、06、07）：盖章的归属跨重启原样回来；没盖的原样回来；十五种读不回来的归属（含四种编号超长一个字符的），读时整笔算损坏（03），收时 `prepare` 和开等待当场拒绝、零写入，重启后账上干净、好的那笔照样报得出来（06）——两条用同一张表；编号有长度上限 256（07）：正好 256 个字符的 `toolCall`、`modelCall`、`step.board`、`step.node` 照收、重启后读得回来，多一个字符 `prepare` 和开等待都拒（`EFFECT_ORIGIN_INVALID`，信息点栏名、不回显值，零写入）。
4. `workspace-mutate.live.test.ts`（BL162-50，真实 Node Host + 真磁盘）：写的待批带门给的三项，经 Host 存储读回来一项不少。
5. `origin-mirror.typecheck.ts`（新，K4）：`awaiting-input.origin` 的内联镜像与 `EffectOrigin` 两个方向都能赋值，并且栏的名字（顶层和 `step` 里的）一一对应；任何一边多出一栏，`tsc -p tsconfig.typecheck.json` 就红，报错里的字面量类型是多出来那一栏的名字。
6. （E-06 前）`public-surface.test.ts`：快照只多 `type EffectOrigin` 一行（新错误码不在快照里；`isOriginStamp`、`ORIGIN_STAMP_CHARS` 只在包内部的 `effect-policy/core`，这一刀快照不变）。
7. 变异：每组断言各对应一处改动，记红绿（落地记录）。

## 落地记录

- 第一版（`90c22e03`，评审前）：`call-attribution.test.ts` 14 条、`pending.test.ts` 21 条、`pending-survives-restart.test.ts` 9 条、`public-surface.test.ts` 4 条全过；真实 Node Host + 真磁盘的 `workspace-mutate.live.test.ts` 30 条全过（含 BL162-50）；`tsc` 过。与这一刀相关的 106 个非 live 文件（凡提到归属、`usage-recorded`、等待、`createToolInvoker` 的，加 agent / tool / taskboard / workspace / hook / effect / subagent 各组）共 1599 条全过——其中 5 条（`subagent-recovery`、`subagent-workspaces` 里换进程的夹具）要先 `pnpm --filter @prologue/sdk run build` 才有 `dist`，建好后重跑通过。公开面快照只多一行 `type EffectOrigin`。
  - 变异：25 处，24 处红。三项各自不盖（M01 至 M03）；提前开跑那一路不带或带错编号（M04、M05）；`step` 的六处（M06 至 M11）；六处取归属各自退回旧写法（M12 至 M17，M12 活下来：只读调用的策略求值不暴露归属）；落盘读的严格（M18、M19、M21）、meta 列（M20）、冻结（M22、M23）；工作区 `boundOrigin` 漏栏（M24、M25）。
  - **按评审修之后这份清单不再全部成立**：M07（不看后代）现在就是代码本身；M08（取第一个）、M10（子树外的算上）针对的子树扩展已删；M20（少一列 meta）随那五个 meta 列一起删了；M24、M25 现在对应「`boundOrigin` 退回逐栏列举、漏掉门给的一栏」；M06、M09、M11 的含义换成只看绑定节点之后的版本，这一轮没有重跑。
- 按 #54 评审修（2026-10-19，`d16eceb9`）：
  - Y1：`runningStepOf` 只认绑定节点（在跑、代次相符），删掉子树扩展；BL162-10、42、43、45 改成新的期望。
  - Y2：`freezeOrigin` 是收和读共用的判据；`prepare`、开等待、工作区的门遇到在却不合规的栏报 `EFFECT_ORIGIN_INVALID`、零写入；`parseOrigin` 就是它。BL162-06 用和 BL162-03 同一张表（十一种，含 `toolCall: ""`）钉住。副作用：`prepare` 先收提案再按指纹找，指纹相同的第二次提案带着坏归属（或坏 `reviewRef`）也当场拒，不再借已有的那笔过关。
  - Y3：BL162-15（见「已知限度」第一条）。
  - J1：来路写成「引擎那几条路由引擎盖；App 经 `effects.prepare` 和 `gate.origin` 给的原样收（在 `freezeOrigin` 的判据之内）；三项只作关联，不作授权」。J2：meta 列退回原来三列，`originMeta` / `originFromMeta` 删掉。J3：`boundOrigin = freezeOrigin({ ...gate?.origin, session, run })`。
  - 证据：`tsc` 过；9 个文件 147 条全过——`public-surface` 4、`pending` 21、`approval-remember` 8、`tool-idempotency` 7、`effect-policy` 31、`pending-survives-restart` 10、`tool` 21、`call-attribution` 15、`workspace-mutate.live` 30。公开面快照不变（新错误码只进联合类型，快照不列）。
  - 变异（照评审写法，跑完 `git checkout -- packages/sdk/src` 还原）：`fingerprint`（把 `origin?.toolCall` 接到 `inputFingerprint` 末尾）——`call-attribution` 1 条红（BL162-15：第二次拿到的是另一笔效果），14 条过；`nodesc`（只看绑定节点）就是现在的代码，上面全绿。
  - 评审记下、另开一刀的（K1 至 K5，这一轮不改；下面「K1 至 K5」那一条补完）：`invoke.ts` 那句「同一份」应为「同一个取法」；`toolCall` 没有长度上限；调用编号在事件、`ToolCallRequest`、归属上是三套命名；`awaiting-input` 的内联镜像缺双向类型断言；`runningStepOf` 的 `catch` 只该认 `TASKBOARD_NOT_FOUND`。
- 调用归属 K1–K5（2026-10-19，#54 合并后另开的一刀，补评审记下的五条）：
  - K1：`tool/core/invoke.ts` 的 `originNow` 注释「同一份」改成「同一个取法，不是同一份快照」，写明 `step` 是现看板的、几处看到的可能不同（`character` 以前就是这样）。只改注释。
  - K2（E-06 前）：`toolCall`、`modelCall`、`step.board`、`step.node` 各自非空、最长 `ORIGIN_STAMP_CHARS`（256）个字符，放进 `freezeOrigin` 的判据（`isOriginStamp`，`effect-policy/core/pending-state.ts`）：收（`prepare`、开等待、`gate.origin`、工作区的写）和读（`parseOrigin`）同一把尺，超长进门拒（`EFFECT_ORIGIN_INVALID`，信息点栏名与期望、不回显值，零写入）。引擎盖章（`originNow`）用同一个 `isOriginStamp`：服务商或 Host 给的 id 超长就不盖那一项、调用照常，不会让工具调用因归属失败。取 256 的理由：与 SDK 引用 id 的上限一致（`kernel/core/identity.ts`），比任务图绑定时板与节点编号的 200（`COLLABORATION_ID_CHARS`，现在导出、两处注释互指）宽，所以绑定过的步骤一定收得下——`step` 由 `runningStepOf` 直接盖上、不经 `isOriginStamp`，这条关系是承重的，BL162-18 钉住 `COLLABORATION_ID_CHARS <= ORIGIN_STAMP_CHARS`；`session` / `run` / `character` 是 SDK 自己造的引用 id，不在此列。取舍：已落盘的归属里若有超过 256 的编号，读时按损坏处理（`STORAGE_RECONCILE_REQUIRED`），不兜底——#54 之前没有调用方写这三栏，没有存量。
  - K3：不改名。`ToolCallRequest.callId` / `modelCallId`、`inputs-acknowledged.callId` / `toolCallId`、`awaiting-input.origin.toolCall` / `modelCall`、`EffectOrigin.toolCall` / `modelCall` 旁各加一句，写明是同一个值的不同叫法；命名统一留给以后的命名清理（「已知限度」第 6 条）。
  - K4：新增 `test/origin-mirror.typecheck.ts`（见「验证」第 5 条）。
  - K5：`runningStepOf`（`composition/core/agent-run-collaboration.ts`）的 `catch` 只认 `TASKBOARD_NOT_FOUND`，其余错误照常抛出；BL162-47。
  - 证据：`tsc -p tsconfig.typecheck.json --noEmit` 过；16 个文件 251 条全过（评审后补 BL162-18，`call-attribution` 19 条，见下），另有 `origin-mirror.typecheck.ts` 无类型错误——`call-attribution` 18、`pending` 21、`pending-survives-restart` 11、`public-surface` 4、`workspace-mutate.live` 30、`effect-policy` 31、`approval-remember` 8、`tool` 21，以及 `tool-*` 八个文件（`tool-deferral` 30、`tool-timeout-hooks` 18、`tool-catalog-frozen` 18、`tool-policy-prefix` 15、`tool-waves` 10、`tool-approval-duration` 7、`tool-idempotency` 7、`tool-interrupted` 2）。公开面快照不变。
  - 变异（每次改一处，跑完用备份还原并核对；还原后 `tsc` 再过）：K2 引擎退回只判非空——BL162-16、17 红，其余 16 条过；K2 判据去掉上限——5 条红（BL162-03、06、07 与 16、17）；K2 上限错一位（`<=` 改 `<`，正好 256 的不再收）——3 条红（BL162-07、16、17）；K5 全部吞掉——BL162-47 红，其余 17 条过；K4 四处各红（`tsc` 的 TS2344，在 `origin-mirror.typecheck.ts` 的四条断言上，错误里是多出来那一栏的名字）——`EffectOrigin` 顶层多一栏、镜像顶层多一栏、`EffectOrigin.step` 多一栏、镜像 `step` 多一栏。K1、K3 是注释，没有变异。
  - 评审后补（#55）：BL162-18 断言 `COLLABORATION_ID_CHARS <= ORIGIN_STAMP_CHARS`，并断言 K2 测试写死的 256 就是 `ORIGIN_STAMP_CHARS`。
- 没跑：**真实 Provider。** 真实模型回复里盖 `toolCall`、`modelCall` 的整条路只在内存 Host 的脚本回复上验过；真实 Node Host 上验的是「门给了三项，落盘读回来一项不少」（BL162-50）。全量非 live 套件没跑；第一版那 106 个相关文件这一轮没重跑，只跑了上面 9 个（K1–K5 这一刀同样没跑全量，也没跑真实 Provider）。
