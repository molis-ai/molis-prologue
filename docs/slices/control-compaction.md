# Prologue 控制与压缩前置

状态：命令执行、真实进程取消和工具期限原因已验收并集成，以下 SDK 修正接口与文件边界冻结。命令界面 writer 结束后才串行执行本页。真实桌面验收正在等待 Mac 解锁，保持未完成；这一环境等待不阻塞不依赖界面的 SDK 修正。

## 目标与依据

消费 [父项](../../../flyleaf/specs/flyleaf-v01/work-items/run-controls/spec.md) 中同 Run 的暂停、继续、转向及长任务压缩。依据 Prologue Agent control、Context compaction 与 Session/Run 合同。继续使用现役循环、模型执行和会话账，不在 Flyleaf 重造暂停或压缩机制。

## 已复现问题

- public-path.mjs：真实 SDK Agent 读文件的 tool-result 边界调用 control.pause，先读到 paused，随后循环发 cancelled，控制状态也变 cancelled。循环把暂停和停止走成同一终态，无法继续原 Run。
- compaction.mjs：12 条开场消息、compactAboveTokens=1、摘要器返回两个空格，实际事件发 compacted，旧指令消失并继续请求模型。Context 的纯 compact 函数虽拒绝空摘要，真实 Agent 循环没有执行该校验。
- 同脚本把摘要器挂起，调用 run.cancel：取消不能传给摘要器。释放摘要后仍切换历史、发 compacted 并新增一次模型请求，最后才 cancelled。取消后应零新增请求，不能提交该次摘要。
- 当前 ContextCompactor 仅接收 older，无取消信号和归属；仅有 Runtime 级默认实现，startAgentRun 没有对应的按次绑定入口。多个插件/会话共享 Runtime 时，adapter 无法可靠地为一次摘要绑定该 Run 冻结的模型配置和父取消。不能靠“当前活动会话”全局变量猜归属。

上述脚本只用公开 SDK 和本地脚本 Provider，没有外发用户材料。命令前置可能修复共用取消通知，但仍须在完整 Agent 路径复验这里的结果。

## 应保持的行为

暂停请求立即可观察，在下一个安全模型边界真正停住。请求暂停和已经暂停要区分，当前已派出的操作仍按原审批完成或明确取消。边界暂停不写成终态，不发新模型请求；继续从同一位置执行，Run/Session 不变，已有回执不重放。暂停期间取消也能收尾，不永久等待。转向仍进入下一安全模型边界，不改变冻结的模型、目录、工具和权限。

沿命令前置已验证的取消通知做可取消的边界等待，不另加轮询循环，不复制 Run 状态机。控制状态变化可订阅；操作无效或已终态时给稳定错误，不能伪造成功。暂停/继续不干扰别的 Run。

压缩只处理历史，保留现役配方/最近尾段和必要不变量。摘要成功、非空、在有界范围内且父 Run 未取消时才原子切换。失败或取消不改旧历史，不发 compacted 成功事件，不再请求模型；不可把空摘要当成“删掉过去”。真实开始、成功、失败/取消应可供 App 观察。保存的 Session 事件不删改。

应用仍通过既有 ContextCompactor 槽提供摘要策略。需要按 Run 冻结实现和取消的明确窄口，优先沿用 startAgentRun 已有按次执行器装配形状，不新增槽类别或无归属全局 registry。摘要实现由受信任 adapter 使用 SDK 的公开模型入口调用，无工具执行权；使用本次冻结的模型连接与指令，不读取运行中改变的全局设置。业务摘要指令和阈值声明归 Coding Agent，执行、取消和原子提交归 Prologue。重启时由装配根重新提供实现，不序列化闭包。

具体新增字段、事件和方法见下方冻结接口。ContextCompactor 也被分支摘要使用，本项不改变分支语义。没有装摘要器要明确显示不可用，而非声明装了却从不执行。

## 摘要模型入口预检

已沿公开路径验证 `runtime.sessions.create({ ephemeral: true }) → session.startRun(...)`：同一 Host 可执行单次无工具模型调用，订阅文本和实际终态；调用 `run.cancel()` 能取消挂起的模型请求。临时 Session 不出现在持久会话列表。该路径由 Prologue 管理模型连接、用量和取消，adapter 无需自行实现网络循环或把摘要插入用户会话。

独立脚本 `/private/tmp/flyleaf-run-controls-preflight/summary-public-path.mjs` 的正常返回与挂起取消两项已通过，使用脚本 Provider，没有真实摘要质量证据。后续绑定需保存本次配置快照，在父取消到来时取消该模型 Run，并且只在成功终态后接受有界、非空摘要；失败/取消不提交。摘要策略和阈值仍由 CA 声明。该预检不替代前述 Agent 循环修复和真实模型长任务验收。

## 验证范围

真实公开 SDK 测试应在已落下文件/命令回执后暂停，证明边界期间零新派出、继续仍为同 Run 且不重放；转向要在下一次实际模型请求体中可见，冻结权限不变；暂停中取消可结束。不能只测 createAgentControl 对象的局部方法。

压缩测试实际调用 Agent 循环，覆盖有效摘要、空白摘要、摘要失败和挂起时取消；核对下一次请求内容、请求次数、旧事件账和状态。双 Run 交错，分别消费自己的冻结模型/策略，取消一方不干扰另一方。最终在 Flyleaf 真 Tauri + 真实模型上完成长任务压缩后的后续工作，并验证界面状态。

生产范围为下方六个 SDK 文件及定向测试；不改命令、补丁、检查点或分支算法。不涉及 Native、网络协议、凭据或 Flyleaf UI。

## 接口收敛依据

命令界面验收期间继续核对了当前源码，以下为本切片的方案依据：

- AgentControl.pause 直接把 state 写成 paused；loop 看到 shouldHaltAtBoundary 就发 cancelled。工具派出前也使用同一 shouldHaltAtBoundary 作为 recheck。因此只改循环的一处 return 不够：需要区分已请求暂停与真正到达安全边界，且暂停不能误作工具拒绝或 Run 终态。
- 控制面应增加 pausing，保留 paused 表示确已停住；提供同一控制面的状态订阅和可唤醒边界等待。resume 可撤回 pausing 或解除 paused；stop、Run.cancel 与终态都唤醒等待。模型边界之外不会假称 paused，已批准操作继续按原语义收尾，下一模型请求在真正恢复前为零。
- 现役 RunDriver.onCancelRequest 已能立即通知取消。下一切片沿此通知解除边界等待，并取消当前摘要请求，不另加轮询、全局 Run 登记或第二个计时器。
- startAgentRun 已有按次 runTool，可按同一层级接收可选 compactor；本次显式提供时优先于 Runtime 默认槽，引用在起跑时冻结。ContextCompactor 的输入保留 older，并增加可选 signal；Agent 循环必须提供真实取消信号，现有只消费 older 的实现及分支摘要调用保持兼容。
- 阈值现在只有 Runtime/Session pack 配置。若插件按 Run 声明压缩策略，AgentContextOptions 需增加本次 compactAboveTokens，未提供则沿用已有配置，起跑前校验正整数并冻结。无需向调用方暴露整套 Runtime 配置。
- Agent 循环的实际 compactOnce 直接接受摘要文本，绕过了 context.compact 的非空校验。修复必须在循环提交旧段替换前校验非空、有界与取消，并发出真实开始、成功、失败/取消事件；失败不得继续新增模型请求。基础角色/工具/权限配方原本与 history 分开，应保留此结构。摘要仍以数据身份进入模型，不能提升为系统指令。

已确认的最窄生产影响面为 agent/core/{control,loop}.ts、context/core/compaction.ts、composition/core/{runtime,agent-context}.ts 与 model/core/types.ts。现役 RunDriver 的取消接口应足够，除非真实验证证明还有缺口，否则不改 session/run 或 Native。摘要模型仍走上文已验过的 ephemeral Session → startRun 路径。

## 冻结接口与行为

### 同一 Run 的控制

- AgentControlState 增加 pausing。pause 请求进入 pausing，到下一个模型边界才进入 paused；pause 不终结 Run。重复请求暂停可保持当前暂停状态。resume 接受 pausing/paused，回到 running；其他不合法操作保留现有稳定错误。
- AgentControl 增加 subscribe(listener: () => void): () => void，用于观察 state 与 queuedSteers，订阅时立即通知。控制本身仍是唯一状态主人，不把状态副本写进 Flyleaf。
- AgentControl 增加 waitAtBoundary(): Promise<boolean>：真正暂停时等待；恢复后为 true，终态为 false。增加 shouldStop(): boolean 表示终态，供当前工具批次派出检查使用。shouldHaltAtBoundary 保留“在模型边界停下”的含义，包含 pausing/paused。暂停请求不得被工具 recheck 误读成权限拒绝或取消。
- Runtime 通过现役 onCancelRequest 通知前台命令、取消本次压缩，并使暂停等待收尾；不依赖下一条模型事件才能响应取消。原对账优先级和终态不可改写继续生效。
- ModelEvent 增加 agent-control，state 为 running | pausing | paused。只记录真实控制转换；终态仍用既有 completed/failed/cancelled 等事件，不重复制造终态。控制订阅不向其他 Run 发通知。
- steer 沿现有 FIFO 在下一模型边界一次消费全部指示；在暂停期间可排入，恢复后实际请求包含它们。冻结的模型、根、工具与权限不变。不在本切片新增转向队列持久化或任意中断 UI；Prologue 分册明确该持久化不属于完成门。

### 每次运行的压缩装配

- Runtime.startAgentRun 增加可选 compactor: ContextCompactor；起跑时冻结，显式值优先于 Runtime 默认实现。显式实现可以填补未装配的默认槽，不能绕过明确 disabled 的槽；此时在起跑前以稳定的槽不可用错误拒绝。
- AgentContextOptions 增加可选 compactAboveTokens；提供时为本次阈值，必须是正整数，未提供保持 Runtime/Session 配置。无摘要实现时不声称具备压缩能力。该参数不影响分支摘要。
- ContextCompactor 输入保留 older，增加可选 signal: AbortSignal。真实 Agent 路径必须提供绑定本 Run 的取消信号；已有只接受 older 的实现仍可被调用，分支摘要调用保持原样。模型选择和摘要指令由按次 closure 冻结，不增加全局“当前 Run”变量，也不需要额外归属 registry。
- AgentLoopInput.run 增加可选 signal，Runtime 真实装配始终提供；旧的直接 loop 调用方仍兼容。本次信号复用 RunDriver 的立即取消通知，listener 在 Run 收尾时释放。
- compactOnce 只在确有可压旧段且前钩子允许后开始摘要。新增 compaction-started、compaction-failed（稳定安全错误）和 compaction-cancelled 事件；保留原 compacted 成功事件。摘要正文不放进增量事件。
- 有效摘要必须非空白且不超过 64 KiB UTF-8；超限或失败保留原 history，结束为明确失败，不再派出模型请求。取消在等待摘要期间可结束，即使摘要器迟到返回也不能改写旧段或发 compacted。信号必须送到摘要器，真实 adapter 实现据此取消它的模型 Run。
- 成功提交仍只替换 older，保留现役配方与最近尾段，摘要以数据身份进入模型；Session 原事件账完整保留。阈值触发与模型报告上下文溢出的两条入口使用同一取消/校验规则，不能在失败后继续发缺历史的请求。

## 生产范围、交接与完成标准

唯一 writer 仍为 Grok CLI / grok-4.6 / xhigh，候选使用当前已集成命令修正的 Prologue 副本。主会话先保存本切片基线，只集成经过审查的差异；共享需求、队列、合同由主会话维护。

允许生产路径：packages/sdk/src/agent/core/{control,loop}.ts、packages/sdk/src/context/core/compaction.ts、packages/sdk/src/composition/core/{runtime,agent-context}.ts、packages/sdk/src/model/core/types.ts。允许测试：packages/sdk/test/{agent-start-modes-control,loop-compaction,runtime-slots,branch-summary}.test.ts，以及必要的新 agent-control-public.test.ts、agent-compaction-public.test.ts。如新公开导出确实需要额外 barrel 文件，先报告主会话收窄批准路径，不通过 deep import 绕过。

验收必须通过 Runtime.startAgentRun/Session 的真实公共路径：

1. 已实际落下文件或命令回执后请求暂停，在 paused 期间零新模型请求；恢复为同一 Run，原副作用不重放；暂停请求期间的工具操作不误报权限拒绝。
2. 暂停期间连续两条转向在恢复后的请求按序出现，模型/根/工具/权限快照不变；暂停期间取消能够结束；其他 Run 不受影响。
3. 每 Run 的 compactor 与阈值各自生效，默认槽仍兼容，disabled 不可绕过。两条 Run 实际交错压缩，取消一条只通知自己的 signal，另一条正常完成。
4. 有效摘要后下一次请求保留角色约束、关键任务与最近尾段，旧事件账完整；空白、超限、抛错与挂起后取消均不提交、不新增模型请求，迟到摘要也不提交。
5. SDK build 与上述受影响定向测试通过；原命令取消行为不退化。Flyleaf 真实摘要模型与桌面控制在下一消费合同中验收，本 SDK 完成不冒充整个父项完成。

命令：./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json；./node_modules/.bin/vitest run --configLoader native 加上述具体测试路径。主会话追加独立公共路径验证。无需 Cargo、全仓 typecheck、网络或重写其他模块。

## 候选独立验收与必须收尾（2026-09-10）

Grok 候选 SDK build 与六套定向测试共 88 项通过。主会话通过公开 SDK + 真实 Node 文件和命令追加九项验收，其中八项通过：同一模型轮次两次命令均真实落盘后暂停；保持同 Run 继续且不重放；两条 FIFO 转向；暂停中取消；另一 Run 不受影响；每 Run 摘要与默认槽的选择；有效摘要保留配方/尾段/原事件；空白、超限、异常、挂起取消与迟到返回；双 Run 实际交错取消隔离。该脚本最初遗漏角色发布及精确工具清单，已按公开 Character 使用规则修正测试夹具；未修改生产权限语义来使测试通过。

剩余失败：摘要器正在等待时请求 pause，释放有效摘要后实际状态直接 completed，已经发出下一次模型请求，没有进入 paused。根因是 loop 在轮次开头检查暂停，之后异步 compactOnce 结束到模型准备之间没有再经过安全边界；摘要等待期间的新指示因此漏过。此为本页既有“下一个模型边界生效”的未覆盖组合，不新增控制模式。

收尾保持同一控制主人，明确在异步压缩完成后、下一次模型请求准备之前处理暂停/取消和已排队转向。恢复后仍使用成功提交的摘要，FIFO 指示进入这一次后续模型请求，不重新压缩或重放原工具。阈值压缩与溢出压缩两条入口都须保持这个语义。校验用户在摘要等待期间请求暂停，实际 paused 时零新增模型请求；此时排入两条指示并 resume，只有一次后续请求、顺序正确、Run 不变。暂停后取消必须零后续请求。

本次收尾生产范围仅 agent/core/loop.ts；另将 context/core/compaction.ts 中本候选额外增加的纯 compact 函数上限/常量导出撤回，只保留已冻结的 ContextCompactor.signal 扩展。64 KiB 上限按本页合同在实际 compactOnce 中验证，不借机改变另一公开函数的行为。允许更新 agent-compaction-public.test.ts、agent-control-public.test.ts、loop-compaction.test.ts；其余生产文件不动。候选尚未集成，未称 SDK 整体完成。

## SDK 集成验收（2026-09-10）

两个串行 Grok writer 完成初稿与压缩后暂停边界修正。主会话审查 6 个源码和 5 个测试文件，确认允许范围以外没有 SDK 改动；逐文件核对原仓内容未被并行更改后集成。纯 compact() 保留原语义，64 KiB 校验仅在真实循环的 compactOnce 执行。

- SDK 构建及六套控制/压缩测试通过：96 tests，含阈值与溢出两入口、暂停期间转向和取消；原仓集成后重建通过。
- 独立公共 SDK + 真实 Node Host 验收 9 个场景全部通过：实际命令批次收尾后暂停、同 Run 继续且无重复副作用、FIFO 转向、暂停取消、每 Run 摘要与前缀/尾段/历史保持、压缩期间暂停、空白/超限/失败/取消不提交、双 Run 摘要交错隔离。
- 既有真实父/子/孙进程取消回归两场景通过，分别调用 Run.cancel 与 control.stop。
- 独立摘要公开路径预检确认临时 Session 不进入持久会话列表、无工具请求，以及 startRun 的 maxOutputTokens 真正进入请求。初始化时钟和网络准备两个异步边界收到父取消后，真实 executeModelNetwork 调用次数均为零。

独立脚本为 /private/tmp/flyleaf-run-controls-preflight/accept-controls.mjs、accept-commands.mjs 与 summary-start-cancel.mjs。脚本 Provider 只证明执行和归属语义；尚未证明真实模型摘要质量或 Flyleaf 界面完整。后者由 Flyleaf 控制界面合同 继续，父项仍未完成。


## 真实模型回归：压缩保留完整工具批次（2026-09-10）

Mac 解锁后，最终组合 Tauri + MiniMax-M3 长任务实际读完六份 dossier 与两个脚本，多次显示摘要成功，随后继续请求返回安全错误 400；尚未提出命令或修改文件。独立公共 SDK 复现确认：先四轮单文件读取，再一轮两个 read，压缩后请求里 `r-3-0` 的 tool_result 存在，对应 tool_use 已被压走。根因在 compactOnce 按固定六条 WireMessage 截断历史，没有尊重一次 assistant-tools 及其全部 tool-result 的边界。脚本 Provider 原先宽松接受残缺请求，所以以前的通过不能覆盖真实协议合法性。

本次只修最近尾段的选择：保留至少现役最近消息目标，但分界不得穿过工具批次；同批调用和所有结果共同保留或共同进入摘要，顺序不变、没有工具重放。若为保留完整批次而扩大尾段后没有能缩短的旧段，则跳过本次摘要，沿既有预算/溢出失败语义处理；不能反复摘要同一前缀来空转。阈值和溢出两入口复用同一选择结果。保留已有摘要非空/有界、取消不提交、压缩后暂停/FIFO 边界、配方独立和原会话事件账；不改摘要输出预算、Provider 容错、纯 compact()、网络或 Flyleaf UI。

这是原合同“原子替换并保留最近尾段”的缺陷修复，不新增公开接口、写主人或配置。硬边界为工具协议配对与零重放；可替换摘要器和 App 阈值沿用原口；用户操作和 UI 不变。唯一生产允许路径是 `packages/sdk/src/agent/core/loop.ts`；允许测试为 `packages/sdk/test/agent-compaction-public.test.ts`、`packages/sdk/test/loop-compaction.test.ts` 及新 `packages/sdk/test/compaction-tool-groups.test.ts`。主会话维护文档，Grok CLI/grok-4.6/xhigh 单 writer 只写隔离候选。

验收：公开 startAgentRun 产生单工具和多工具混合历史，检查压缩后 Anthropic 与 OpenAI 实际请求中的调用/结果精确配对，最近事实保留，事件账和真实工具副作用不重复；覆盖切点落在批次中间、整个大批次无法再缩短、阈值与溢出两入口。原控制/压缩六套回归与 SDK build 通过后，再跑 Flyleaf 长任务真实摘要质量。复现脚本的第一轮 cleanup 误写 dispose 已改为公共 shutdown，随后失败明确为孤立 tool_result；不能把前一次夹具错误当作生产证据。


## 工具批次切点修复集成（2026-09-10）

最终集成只含 `packages/sdk/src/agent/core/loop.ts` 和新 `packages/sdk/test/compaction-tool-groups.test.ts`。切点向前对齐完整工具批次，不能缩短时跳过；原来的控制、取消、配方和原子提交逻辑保持原语义。主会话去掉重复测试，保留同一公开套件的两协议 × 混合批次/大批次 × 阈值/溢出场景，并明确要求切点处的最近文件事实仍在，不能靠删结果消除孤立调用。

SDK 构建、7 套 104 项定向测试通过；独立 7 套 18 场景全部通过，包括之前稳定失败的两个协议请求、完整最近结果保留，以及全部真实 Node 命令/控制/摘要消费回归。原仓逐文件确认未发生并行修改后集成，原 SDK 重建通过；Flyleaf 组合候选标准 `npm run check`（281 项）和 `npm run build` 再次通过。没有范围外生产修改。

2026-09-11 新打包的真实 Tauri 1440 应用已通过 MiniMax-M3 摘要质量复验：读取六份合成资料后实际摘要，继续完成失败检查、单行修正、再次检查成功；最终保留 S42、Cedar 等六条资料事实，显示已摘要 8 条历史，原工具配对 400 未再出现。1440 命令拒绝、默认超时、大输出，以及 720 完整审批、输出和暂停/纠正/继续也已验证。Flyleaf 剩余窄窗口场景受桌面工具菜单操作影响，尚未完成；检查点/重启仍在后续。SDK 修复质量已获得真实模型消费证据，不用剩余 UI 验收替代或降低父项完成门。
