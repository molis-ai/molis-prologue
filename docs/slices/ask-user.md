# AskUser：原等待、原答案、原 Run 续跑

状态：执行合同。2026-09-16前序负责人已正式集成58个SDK路径，SDK build、消费 App联合535项及构建通过，并明确释放Agent/loop/runtime给本项；正式唯一队列已同步。当前从正式仓新建隔离副本，只有一个Grok writer；另一消费 App任务只处理core Artifact/inputs与bootstrap，不改本项。主会话负责合同、独立真实Node消费者验收和集成。

## 用户结果与证据

消费 App 的 Coding Agent 真正问人：当前 Run 发出文本或选择题后停住；用户在界面提交答案，答案作为该次工具结果进入同一 Run，模型继续处理。消费者只走 `@prologue/sdk`，不解析 waiting 字符串、不自造 Pending、不把问题当批准。

已通过真实 Node Host、构建 SDK 公开入口复现：`runtime.createSystemToolRunner` 的 `ask-user({why})` 在未回答时 11–17ms 返回 waiting 文本，原 Pending 仍 open/text。复现脚本：`/Users/yijunwang/code/flyleaf/specs/ui-upgrade/work-items/ask-user/probe.mjs`。`tool/core/system.ts` 声明 wait，但 `composition/core/system-tools.ts` 只 open 后 return；Agent loop 仅有 Effect 的 awaiting-approval。现行 Pending 已有 questionnaire 冻结、编号校验和持久提交，应扩展其原主人。

依据：[等人](../product/requirements/kernel/effect-policy/pending.md)、[系统工具](../product/requirements/modules/tool/system.md)、[Effect/Pending 恢复](effect-pending-recovery.md)、相关 `packages/sdk/src/{effect-policy,tool,agent,session}/README.md`。实现前按本合同更新受影响 owner 的完成门，不能保留“已完整”等旧声明覆盖此次已证缺口。

## 行为合同

1. **真实等待。** `ask-user` 成功打开原 Pending 后，Agent 发独立的输入等待事件（建议 `awaiting-input`，携带 Pending 稳定引用、种类、安全摘要及实际来源）。不能借用 awaiting-approval 或生成虚构 Effect。回答前没有后续模型调用、没有工具成功或 Run 终态。工具执行期限不吞掉用户回答时间；问题自身期限使用 Host 时钟。
2. **文本和问卷。** 保留 `{why}` 文本调用；可选 `questions` 使用原 PendingQuestion 的冻结题目、选项编号、multiple、allowOther 和 QUESTIONNAIRE_LIMITS。无模型可控 Session/Run/Character 字段。正文和列表沿既有有界规则，不能通过大字符串绕过。问卷结果由已冻结选项取值，回传原 `PendingOutcome.value/picked` 的明确文本表示，不让模型重新猜选择结果。
3. **观察与回答。** Run 的公开事件能定位问题；消费方用原公开 Pending 读取和回答入口。等待接口属于 Pending 主人，必须在持久提交成功后唤醒。不得轮询未公开 map 或把问题账搬到 composition/Agent/App。订阅和等待注册必须处理“事件处理器立即回答”的真实交错，不能丢答案；结束后释放监听。
4. **持久结果。** 已提交答案必须能由 Pending 主人给等待执行者读取，包含注册等待前已提交的情况。当前 HeldPending 不保存 value/picked，不能以另一张持久答案表补洞；如需新增字段，放进原持久记录并说明旧记录无答案时的明确不可恢复语义。存储失败不报告答复成功、不唤醒模型，仍可在原问题上重试。
5. **取消与过期。** 当前 Run Stop、工具取消及 Runtime 关闭要结束这笔等待，停止原链并释放订阅/计时器。普通问题取消不触发任何批准或目标副作用。答案、取消、过期交错由原提交次序裁决，单一结果、单一 Run 终态；迟到答复不能复活已结束 Run。问题过期必须主动观察 Host 期限并结束等待，不能只在下一次 get 时发现。
6. **恢复。** 新 Runtime 读取原问题及期限；过期/取消/已答不进入可回答集合。重启不自动重放模型、工具或副作用。当前没有活执行者的旧 open 问题必须明确标记需显式恢复/结束，不能让消费者展示永远不能续跑的题；本项不创造通用跨进程执行恢复引擎。已答但工具回执尚未提交的窗口不能重复收答案。
7. **隔离。** 来源由执行层从真实 Session/Run/Character 绑定，不从工具参数声明；问答授权不扩大原 Run 的工具权限。父子并行问答各归自己的实际 Run。普通答案的 `authorized` 始终 false，永远不能进入 Effect approve 通道。

## 模块、窄口与四层

- effect-policy：Pending 状态、持久答案、等到提交完成的观察接口；不持有 Agent 或 UI。
- tool：声明输入 schema，并将执行者的“等人”状态纳入原调用期限/取消协议；不自建等待实体。
- agent/session：原 Run 事件、暂停模型边界、工具结果与终态；不保存第二份问答状态机。
- composition：把以上窄口和 Host clock 接到当前 Runner/Run；不把具体 消费 App UI 习惯写进 SDK。
- 硬边界：一个 Pending 主人、持久成功才续跑、来源不可伪造、答案非审批。
- 可替换：现有 Host/协议/工具执行器；缺装配明确不可用。
- App 可配：输入等待期限沿原运行配置或补一个有当前消费者的窄配置，开跑冻结；默认不设期限（113-7 起取消原 10 分钟默认，一直等到人答、取消或这一跑结束），只有 App 显式配的有限值才计时，不让模型自行改变期限。
- 用户可调：选择、自由答案、提交、取消都归消费 UI，SDK 不预选或自动提交。

允许代码范围：上述模块的现役 core/api 接口、`model/core/types.ts` 的共用 Run 事件及公开出口、对应测试；正式改动清单在对齐前序候选后冻结。不得修改 消费 App UI、Host 权限、凭据、MCP elicitation、其他工具语义、无关场景或分包。

## 验收与交接

| 场景 | 证据 |
|---|---|
| 真停、真续 | 公共 Agent 入口和真实 Node Host；收到输入事件后模型调用数不变，答后同一 Run 的下一请求包含实际答案 |
| 两种输入 | 文本与单/多选、允许其他；无效/漏答/越界零变化，有效答案来自冻结选项 |
| 立即答/重复答/存储失败 | 事件内立即回答不丢失；并发答只提交一次；注入真实提交失败不唤醒，重试后续跑一次 |
| 时间/取消 | 等人超过普通工具 timeout 仍在；问题自己的 Host 期限到点结束；Stop 与答复交错单一终态，无迟到模型调用 |
| 来源/父子 | 实际 Session/Run/Character；两个同时等待互不答错，取消一条不影响另一条；普通答案不授权 Effect |
| 重启 | 真实落盘、关闭并新建 Runtime；原期限不刷新，已结束不复活，无自动模型或副作用；明确处理无活执行者问题 |
| 消费可用 | 正式 SDK build、干净安装的公开类型与运行脚本；消费 App adapter 可仅用公开事件和 Pending 入口完成绑定 |

验证命令：`pnpm --filter @prologue/sdk build`、相关 `pnpm --filter @prologue/sdk exec vitest run <affected>`、上述公共 Node 脚本；随后由 消费 App UI 主会话接 core/adapter/Coding 并完成真实 Tauri 提问→回答→流式继续。SDK 单项通过不代表整个 消费 App UI 升级完成。

交付需列实际公开签名、修改文件、正常/失败/取消/恢复结果和未跑项。无 Git commit/push；不读取真实凭据，不调用收费模型来替代确定性的等待协议测试。


## 本次冻结的接口方向与代码范围

- Pending公开窄口新增等到原问题落定并返回持久答案的能力；可以命名 `whenSettled`，读取已答结果与等待仍开放记录必须同一主人处理。支持执行者取消并在提交成功后清监听；工具通过自己的一次调用等待回调暂停普通执行计时。不能让 effect-policy 反向 import Tool/Agent，不能借用 Effect.approve。
- Run新增独立 `awaiting-input` 事件，带 `pendingRef`、`kind`、安全 `why` 和实际来源；类型、事件存取与消费使用同一契约。问卷完整题目通过 Pending 公开读取；事件不复制另一份答案或题目账。
- App的问题期限配置放 `config.tool`，默认沿现有10分钟，按Runtime/Session/Run既有配置链冻结；模型参数不提供期限与身份。未绑定运行的公开SystemToolRunner同样真等且能取消，不靠Agent才修正行为。
- 旧open问题与真实活执行者区别必须通过公开运行恢复事实或Pending主人暴露；消费方能明确判断不可续跑并允许结束/新任务。允许用现有Run恢复语义完成此项，禁止造跨进程自动续跑引擎。答案持久但无活执行者时不得重新执行工具。

允许生产文件：`packages/sdk/src/effect-policy/core/{pending.ts,pending-state.ts,stored-policy.ts,chain.ts,index.ts}`，`tool/core/{invoke.ts,system.ts,index.ts}`，`agent/core/{loop.ts,index.ts}`，`model/core/{types.ts,index.ts}`，`session/core/{run.ts,run-journal.ts,records.ts,export.ts,index.ts}`，`runtime/core/config.ts`，`composition/core/{system-tools.ts,runtime.ts}`，`packages/sdk/src/index.ts`。如职责所需，允许在上述已有模块core内增加单一完整职责的 `pending-wait.ts` 或 `ask-user.ts`，不拆通用Helper。对应现役测试及 `ask-user*.test.ts` 可写。只改AskUser涉及的字段、方法和事件分支，禁止修改其他控制、摘要、权限、命令或MCP语义；新增故意回归若不相关只报告。

需求、模块README、队列由主会话维护，writer不得改。变更若确实需要超出上述文件或改动冻结行为，先交回具体方案，不自行绕过。当前执行协议以本合同为准，最终实际导出签名在交付后补入本节并用于消费 App精确接线。

2026-09-16主会话接口审查补正：冻结清单漏列了公开类型经过的 `effect-policy/api/index.ts` 与 `tool/api/index.ts`。现役根SDK入口通过这两层API出口导入，新增Pending等待结果及Tool输入等待类型必须沿原出口链暴露，不能改成跨层deep import。补列这两处**仅类型/符号转导出**为允许路径，不扩大状态机、业务语义或Host权限；完整签名与最终scoped diff仍在交付时审查。隔离候选已出现这两处改动，尚未集成，不能据此视为整体验收通过。

## 独立消费者验收与必要修正（2026-09-16）

首个writer已终止（exit0），19个生产/测试路径形成候选。主会话通过npm pack及干净离线安装，在独立消费者目录运行真实NodeHost和本机HTTPS SSE：文本、问卷、Stop三项通过；文本/问卷回答前1次模型请求，答后同一Run第2次请求包含原工具答案，重建Runtime后Session回放保留答案且零重放；Stop只有1次模型请求和单一cancelled。直接公开Runner同样未答不返回、答后返回实际答案、authorized=false。日志在 `/tmp/flyleaf-ui-ask-user/{agent-candidate-text,agent-candidate-questionnaire,agent-candidate-cancel,runner-candidate}.log`。这是SDK候选证据，不是消费 App UI或原生验收。

**候选暂不集成：** 独立公共ToolInvoker消费者复现专用 `registration.name === "ask-user"` 分支绕过现役tool-before钩子、Host recheck，以及同名自定义mutate-local工具所需的审批。正式旧SDK三项均调用执行器0次；候选三项均调用1次，拒绝钩子甚至未被询问。脚本 `/tmp/flyleaf-ui-ask-user/consumer/gate-consumer.mjs`，对照日志 `gate-baseline.log` / `gate-candidate.log`。没有实际OS写入，计数记录的是真实公开Invoker是否调用了执行器。

修正仍在原AskUser合同内：普通问题可以不生成虚构Effect，但必须经过已有工具前钩子及实际Host复核，拒绝/收紧/重写语义不削弱；不能凭名字把自定义有副作用工具认作内置普通提问，同名自定义执行仍按原Effect/审批链。允许修正 `tool/core/invoke.ts`、必要的原SystemToolRunner窄口及对应类型出口/测试，不扩展Host权限或重写其他工具策略。先通过上述三个拒绝场景，再复跑公开Node问答/Stop和原工具钩子/审批回归。修复不能重新引入ask-user的虚构审批或立即waiting返回。

### 复核接口纠偏与关闭回归交接（2026-09-16）

修正 writer 已真实结束（session 78244，exit 0）。重新打包并干净安装后，未修改的三项 gate 消费者、公开 Runner、真实 Node Agent 文本/问卷/Stop/输入等待 shutdown+restart 全通过；SDK 254 文件3162项、typecheck/build通过。候选仍未集成。

审查发现原限定“保留 HostRecheck 签名且普通问题仍调用它”把两种对象混在了一起。HostRecheck 的输入是已由 Effect 主人持有的 Effect；候选为了适配，在 invoke.ts 拼了固定 `ask-user-recheck` 引用、state=authorized 的未登记 Effect。独立公开消费者确认 `effects.get(ref)` 不存在，日志 `/tmp/flyleaf-ui-ask-user/recheck-contract-candidate.log`。不落账仍不使它成为真实授权事实；此实现不接受，停止继续在该假对象上补条件。

最小完整合同调整：Effect 的 `HostRecheck` 及现有有副作用工具调用语义保持。普通问题使用 ToolInvoker 的独立、无副作用输入复核回调（`recheckInput?: () => boolean | Promise<boolean>`），由实际执行方在问人前确认当前 Run/作用域仍可继续。只对已明确接线的内置问答执行器走该入口；未提供时明确 TOOL_UNAVAILABLE，拒绝时 POLICY_DENIED，均为零 Pending、零执行。Agent 在原调用点提供与当前停止/取消 guard 一致的复核；公开调用方可显式提供自身作用域判断。不得把回调缺失默认为 true，不调用 Effect 复核来伪造授权，不改变直接 SystemToolRunner 的原公开用法。名字相同的自定义工具仍走原 Effect/HostRecheck；前置 hook、重写、deny/later和策略收紧保留。

允许为此调整 tool/core/invoke.ts 的公开调用参数及实现、agent/core/loop.ts 的调用接线、composition/core/runtime.ts 与 system-tools.ts 中当前实际调用方、必要纯导出和相关测试。不是新增第二条 Agent/策略循环，不扩 Host 权限。用生产敏感测试证明输入复核缺失/拒绝为零 Pending、实际通过后同 Run 原答案续跑，Effect 复核只收到真实 Effect，原三项 gate 断言仍通过。结合已写 [Effect 待审关闭](effect-wait-shutdown.md) 合同串行验收，保留两项各自的失败证据与正常/取消/恢复语义。

SDK 写范围现交给维护上述关闭回归的协调任务；UI 主会话停止 SDK 源码写入并推进独立外观切片。交接 `/tmp/flyleaf-ui-ask-user/sdk-boundary-handoff.md` 包含隔离候选、正式基线、精确范围、消费者及命令。按原19路径及实际新增路径精确集成，保留正式仓其他改动；不得复制整个候选或测试临时产物。完成后明确通知新 SDK 基线，消费 App askUser 接线再从其上继续。

收口审查对现役新增等待做持久故障注入：取消和期限回调使用未接异常的异步提交；提交拒绝时同时出现 unhandled rejection 和未结束等待（`input-wait-storage-before.log` 两项复现）。限定 `pending-wait.ts` 原等待主人在这两条后台路径提交失败时拒绝当前执行等待、移除本次监听/计时器；原 Pending 保持 open，不报告取消/过期成功。持久恢复后仍可由原公开 cancel 重试。普通 answer 提交失败继续保持原等待，答复重试成功才唤醒，该语义不变。不增加自动重试、第二份状态或默认批准。

## 已结束问题的只读查询（2026-09-16）

消费 App 的真实 Node 消费再次暴露本项恢复缺口：普通文本问题已回答并持久化，关闭重建后 `get(ref)` 返回空；`restore` 故意不把 ended 装回现役账，`EffectChain.readRecovery` 只覆盖关联 Effect，不能读普通问题。复现 `terminal-pending-restart.log` 显示 before=settled、after=null。不能通过恢复工具正文猜问答状态，也不能让 消费 App 另存问题账。

新增 `PendingLedger.read(ref: ExactRef<"pending">): Promise<Pending | undefined>`，精确查询原问题的 kind、冻结题目、原来源和已提交状态。优先读当前主人已提交视图，否则经现有 StoredPolicy 从原作用域按 id 读取并复用同一持久格式解码。引用不存在或版本不匹配返回 undefined；读取失败与损坏分别报告稳定存储错误，不冒充不存在。只查询目标记录，不因其他坏记录导致这条可读问题消失。

独立公开Node消费已验证首版重启主路径与零写/跨App隔离，但发现错误kind/id仍触及Host、readSecure一般I/O失败被当成损坏，见 `/tmp/flyleaf-pending-history/candidate-boundaries.log`。初稿边界脚本还用重复选项号推断损坏，原解码器并不拒绝该数据，因此该项不能作为生产缺陷证据；最终改用原协议明确非法的负题号。原三文件内收口：公开read入口使用既有validateExactRef冻结合法引用，非法形状在Host前拒绝；链转发到原PendingBook同一算法并接原store；纯读取不改存储写版本缓存；解析异常统一安全损坏，一般读故障为不可用。保留get/answer旧语义，不借机横改其他查询。

`read` 不装回现役集合，不创建 waiter，不写盘，不触发模型、工具或 Effect；不延长期限，也不据当前墙钟重新裁定持久状态。旧 open 记录只表示最后提交事实，是否还能答由现役 get/hasLiveWaiter/Run 与 Host 时钟共同判断，终态只读永远不增加回答资格。已有 get/restore/answer/whenSettled 行为保持。答案仍从原工具结果显示，本接口不新建答案或 callId 映射。

允许生产改动仅 effect-policy/core/{pending.ts,stored-policy.ts,chain.ts}；若需要类型转导出沿已有 API，不新增模块。`StoredPolicy` 增加内部精确读取窄口并由生产实现兑现，现有注入测试按真实接口补齐。新增生产调用测试覆盖 text/questionnaire 终态、cancel/expiry、来源及冻结题、缺失/错版本/损坏/读失败、查询后仍不能回答及零写入；保留恢复可回答集合原断言。主会话再用构建后的公开包与真实 Node 存储关闭重建验证原记录，原生问答仍归 消费 App 验收。本项为原 AskUser 依赖修正，不推进其他 SDK 场景。

2026-09-16 收口：五个源码/测试路径已精确集成。完整256文件3176项、根typecheck与SDK构建通过。npm pack干净离线安装后，真实Node磁盘与两个独立进程验证原文本/问卷/取消/过期、固定来源、跨App隔离、零写、零回答资格；公开边界消费者验证非法引用在Host前拒绝、I/O不可用与原记录损坏分开报告。证据 `/tmp/flyleaf-pending-history/{final-full-tests,final-node,final-boundaries,typecheck,accepted-build}.log`，scoped差异为`accepted-source.diff`。最终源码不改旧数据格式、不生成新答案账。消费 App问答UI和真实Tauri门仍待消费验收。
