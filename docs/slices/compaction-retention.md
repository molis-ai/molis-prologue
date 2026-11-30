2026-09-16 补充：显式空 excerpts 的语义由 [空选择合同](compaction-empty-selection.md) 覆盖本页旧的“空结果一律无效”规定；空 string 与分支文字摘要的非空要求保持。

# 压缩保留用户原文与可核对摘录

当前裁决（2026-09-11）：本合同压缩路径达到内部完整。正式 SDK 源码与已审查候选一致并重建成功；Main 10 项公开 SDK 验收及 消费 App 真实 Tauri 质量门通过。完整 SDK typecheck 仍有既有 14 条测试诊断，未新增；旧未定因故障不宣称均已修复。详见页末最终验收。

## 目标、证据与完成等级

消费 App 当前 run-controls 项的长任务事实保留门。用户已要求在 v2 实验失败后继续；本页是重审后的 SDK 执行合同，取代仅改 JSON 编码与摘要 Prompt 的修复假设。目标为该压缩路径内部完整，不能用脚本模型通过代替真实模型结果。

真实 MiniMax-M3/Tauri 证据：第一次摘要已有完整用户原话与工具事实，仍虚构用户只读 start 即停止；第三次摘要输入仍含六条事实，输出改成不存在的第二段并丢掉事实。均 completed/end，未达到 2048 输出上限。SDK compactOnce 将生成摘要作为 user 再次提供；当前任务和 steer 会进入可压 history。Main 的公开 SDK 独立用例使用七次真实 MemoryHost 文件读取和故意遗漏任务的脚本摘要，父任务完成且经历四次压缩，最终请求中原任务及纠正已消失。此用例只证明确定性保留缺口，不证明模型质量。

依据：Context compaction/untrusted、Agent loop/control、现役 control-compaction 合同。事件账不删、工具批次配对、无副作用摘要、按 Run 冻结、暂停/取消/失败原子性继续成立。

## 选择与非目标

保留配方、真实会话账和现役模型入口。当前用户原话不再交由摘要代写。新增原文摘录结果：模型选择旧记录中的连续原文，SDK 验证确实来自那条记录，按来源和原相对顺序放回上下文；这些已经提交的摘录在本 Run 后续压缩中保留原文，不再作为可被摘要改写的旧记录。

没有另一本事实库：用户原话、摘录和最近尾段仍是同一份当前模型上下文；Session 仍持有原始执行账。摘要器不写状态、不发明来源。完整工具正文不全部常驻，否则主体体积不能缩短。模型第一次选择是否充分仍是质量问题，必须真实验证；精确匹配只保证被选文字确实存在，不证明它是真实世界事实或足够完整。

不新增回查工具、全局记忆、模型校验代理、自动重试、Provider 协议、审批、网络、Native 或持久化机制。不开新槽，不改模型、2048 输出预算或 消费 App 12000 触发阈值。本 Run 摘录超限明确失败，不自动删最旧事实。旧 S42→S22 和终态停滞不追认同因。

## 主人、调用链与四层

Runtime 从原 ContextPack 与 conversation 区分本次真正的用户输入、继承历史、资料数据；Agent 为新工具结果、steer 和运行时提示打来源。Context 提供摘要输入/结果类型与原文选择校验。Agent 冻结候选，调用同一 ContextCompactor，成功后原子替换当前 history。消费 App adapter 仅通过 SDK ephemeral Session 的无工具模型调用产生摘录选择，Coding Agent 提供选择策略 Prompt。

硬边界：来源不能由模型改标、用户原话不被摘要改写、提交摘录不被后续摘要静默删除、选择必须逐字匹配原输入、预算不足/取消/失败不提交、协议批次合法、零工具重放。可替换：原有 compactor 实现；原有返回 string 的实现仍可用，来源和用户原文保留规则同样适用。App 可声明：现有阈值/窗口预算与选择摘要实现。用户仍拥有任务、纠正、暂停与取消，无新设置或审批。

## 摘要窄口

ContextCompactor 继续是函数，保留 older 和可选 signal；现有函数只消费 role/text 仍可被调用。新增公开 ContextCompactionRecord 与 ContextCompactionResult 类型并经现有 context/core、context/api、SDK root 导出。

记录保留 role、text，增加可选 source 与 origin。source 为闭集 user / assistant / tool-result / generated-summary / context-data / runtime；origin 是运行时给出的有界出处说明（工具名/真实 callId、授权根内的相对路径或已有来源，中文等任意文字的名字照留），不得包含密钥、绝对路径、家目录或越根的 `..`。Agent 实际调用每条必须携带正确来源，分支摘要由其已有用户/助手角色提供来源。旧生成摘要不能再标 source=user，不能通过正文前缀匹配判断身份。工具请求仍是 assistant，真实结果为 tool-result；不能把助手计划升级为结果。材料来源为 context-data，即使其线路角色为 user。

输入增加可选 instructions（本 Run 当前用户输入与已生效 steer 的有序原文字符串数组）与 retained（已提交摘录记录）。这两组只帮助选择本次相关事实，不属于可改写或重新选择的 older；兼容未提供它们的分支/旧调用。生成摘要 input 中不存在秘密的第二份执行账。

返回为 string 或 `{ readonly excerpts: readonly { readonly record: number; readonly text: string }[] }`。string 沿现役非空/64KiB 检查和数据摘要路径；现役消费者继续可用。excerpts 中 record 是本次 older 的从零索引，text 必须非空且为对应 older.text 中逐字连续片段。SDK 校验安全整数索引、范围及原文匹配：先逐字找，找不到再按空白宽松归一（首尾空白不计、连续空白当一个）定位，提交的永远是原记录里的那段原文；不接受模型提供的 role/source/origin。越界、改词、空文字或畸形的那一条单条跳过，其余照收；交了摘录却一条都对不上、非数组或过大时 CONTEXT_COMPACTION_INVALID，旧段不动（2026-11-29，`C-01`）。允许同一记录的多个不同摘录；相同记录同一文字只保留一次，按原记录顺序、同记录中的原文位置排列，模型不能靠返回次序颠倒证据。

SDK 从原记录复制 text 与真实来源生成摘要数据；不把摘录作为孤立 tool-result 发到 Provider。以前已经提交的摘录随原 history 位置保留。本次所选摘录加入对应旧记录的位置，当前用户/纠正与旧摘录的相对顺序保持，最近完整工具批次原样保留。生成摘要字符串是 generated-summary 数据，之后压缩可再概括；原文摘录是保留的来源数据，之后不可再改写。

string 返回与 excerpts 返回共存只为现有公开调用方：本 Run 先前已提交的摘录即使后一次返回 string 也仍保留，不能借结果类型切换删除。分支摘要需要文字时，仅复用本次选择校验/有来源的文字渲染，不引入跨轮摘录状态，沿原分支长度限制；不把对象强转为字符串。

## 用户原文、顺序、预算与提交

保护范围为本次 startAgentRun 的 ContextPack 中 source=user 的所有实际输入，以及本 Run 安全边界 FIFO 接收的 steer。继承 conversation 的 user/assistant 是旧历史，不自动全部钉住；材料、记忆和运行时合成提示不能因为线路 role=user 获得保护。不要从 start.messages 的字面匹配推断来源，使用 Runtime 已有打包来源。AgentLoopInput.recipe.opening 在现有 role/text 上增加可选 source、origin、preserve 字段。preserve=true 仅表示本 Run 的原始用户输入或已生效 steer；实际 Runtime 从 ContextPack 来源填充，继承历史明确 preserve=false。直接旧 loop 调用缺省按真实 user 保护；有材料的自定义装配必须明确 source=context-data、preserve=false。现有自定义 loop 仍可只消费 role/text。AgentLoopInput.guards 增加可选 windowTokens；真实 Runtime 从既有 AgentContextOptions 传入已解析窗口值，直接调用沿原窗口默认。不要把来源扩散到 Provider 协议或制造 Model 层的新业务状态。

不复制一份常驻任务再保留旧副本；同一原文只在对应位置保留一次。steer 未生效前不算保护链的一部分，安全边界生效后纳入有序链；摘要等待期间的新 steer 仍在后续安全边界进入，不能被先前快照吃掉。

切点继续复用完整工具批次规则。older 只收切点前真正可被替换的记录；保留的用户原文和摘录另留，不能因前缀已有保留项而无限空压。没有可缩短的旧段则 skip。提交前验证新模型可见上下文确实更短；无法缩短沿现役 skip/溢出失败语义，不发 compacted 成功。不以记录数量缩短代替正文实际缩短。

已提交摘录加本次新摘录的模型可见正文合计不超过现役 64KiB 摘要上限（UTF-8，包含来源包装）；超限拒绝整次。用户原文不按摘要预算截断。完整配方、保留项、近期尾段按 AgentContextOptions.windowTokens（未提供沿现役默认120000）计入每次请求前的上下文预算；必要内容装不下则 CONTEXT_BUDGET_EXCEEDED，零后续模型请求。compactAboveTokens 只是触发点，不等于窗口硬上限；不把12000当成模型容量。

候选验证、大小校验与原子切换前重查父取消。失败/取消保留完整旧 history 与所有原有摘录，不发 compacted，不派后续模型；迟到结果不提交。有效摘要完成后仍经过既有暂停/steer 安全边界。工具执行及 Session 事件账不变。

## 允许范围与执行顺序

唯一 SDK writer 为 Grok CLI / grok-4.6 / xhigh，在隔离副本实施；Main 管本页、独立验收、审查和原仓集成。

允许生产：packages/sdk/src/context/core/{compaction,index}.ts、context/api/index.ts、agent/core/loop.ts、composition/core/{runtime,agent-context}.ts、session/core/session.ts（仅分支摘要消费新返回类型）；SDK root 仅当现有再导出不能覆盖新类型时可增加导出。可以新建 agent/core/compaction-history.ts，以完整的纯历史分类/选择/原子候选职责拆开 loop，不能把状态复制到两个主人；不为每个函数单开文件。不改 Model WireMessage/Provider serializers、tool 执行、Run 终态、存储、Host 或 Native。

允许测试：现役 agent-compaction-public、loop-compaction、compaction-tool-groups、branch-summary、agent-control-public、runtime-slots，以及新增 compaction-retention.test.ts。旧用例用多条 start.user 消息假装历史的，需改成真实继承历史或真实工具过程；不得通过取消用户原文保护让旧断言通过。不批量改无关断言。

先 SDK 实现/独立验证并构建，再由单独 消费 App writer 实现返回选择的 compactor 和对应 Prompt；最后组合真 Tauri 长任务验收。SDK 部分完成不能关闭 消费 App 质量门。

## 验收与命令

1. 公开 startAgentRun：摘要故意遗漏/虚构任务后，实际下一请求仍有原用户原话与工具间两条纠正，原顺序且无重复；资料伪装用户不能被钉住，旧生成摘要来源不再是 user。
2. 原文摘录：模型选择真实工具结果中的六条事实；第二次压缩请求只提供新旧段，原摘录仍在 retained 及最终主模型请求中逐字保留。返回改词、假来源、越界或上限失败时不提交，原事实与执行账不变。
3. 真并发/等待：两个 Run 交错选择互不串摘录；取消一条后另一条仍提交；等待中 steer/pause 生效正确；迟到选择不提交。
4. 两协议与混合工具批次，阈值/溢出入口仍无孤立结果、无重复操作；旧 string compactor、未装配和分支文字摘要保持可消费。
5. 窗口预算不足和累计摘录过大：明确失败、原文不丢、后续模型/目标操作为零；选择不缩短时不空转。
6. `./node_modules/.bin/tsc -p tsconfig.typecheck.json`；受影响 Vitest 套件；`./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json`。Main 的独立公开 SDK 用例先在原实现失败，再在候选通过；Native/真实模型门在 消费 App 后续合同中执行。

## 限制

首次选择可能遗漏资料，主模型仍可能忽略正确原文；上述结构保证不等于任意模型永不出错。真实完成门必须再次验证原六条事实以及正确任务边界，不能用结构测试、固定成功次数或 schema 通过替代。若真实选择仍漏掉事实，保留该次完整输入/选择/终态，重新裁决选择策略，不默认多加一层模型。

## SDK 候选阶段验收（2026-09-11）

该阶段候选已通过 Main 独立的 10 项公开 SDK 验收，含真实 MemoryHost 读取、两条已生效纠正、连续选择及 string 后续兼容、坏选择整批拒绝、并行 Session 的取消/暂停/FIFO、动态工具参数与定义预算、提交前窗口校验、安全来源，以及两次选择累计超过 64KiB 的原子拒绝。七个受影响套件共 86 项通过；SDK 构建通过。完整类型检查仍有原仓已有的 14 条测试诊断，未新增，不将其称为通过。

生产实现已由 Main 对照合同审查，改动仅在约定九个源码文件；测试修改在六个允许文件内。候选仍在隔离副本，尚未原仓集成。现在由 消费 App 消费公开窄口；原真实模型任务和内容质量门仍待组合验收，本项不记内部完整。此前 v1/v2 真实失败样本保留。


## 最终正式树与真实消费验收（2026-09-11）

正式 SDK 九个生产文件及六个测试文件与 Main 已审查候选逐文件一致，未重新覆盖。正式 SDK 重建成功；Main 10 项公开 SDK 验收在原仓通过，覆盖原话和两条纠正、反复选择及 string 后续保留、坏选择整批拒绝、两 Run 实际交错的取消/暂停/FIFO、工具参数与定义预算、提交前预算拒绝、来源与累计 64KiB 上限。候选七个受影响套件 86 项回归通过。完整 typecheck 仍有原仓已有 14 条测试诊断，不称全仓类型检查通过。

消费 App 正式接线的独立模型输入/选择边界验收通过，原仓类型检查、318 项回归与前端构建通过。真实 Tauri 使用原 MiniMax-M3、Reader、12,000 触发阈值及 2,048 输出上限，依原任务实际顺序读取 start → willow → amber → kite → moss → lake → copper；四次压缩均 completed/end，摘要工具调用为零。首份选择包含全部六条资料事实，之后逐次输入的 retained 保持这些原文与真实工具来源；后续选择只加入真实已读页的 NEXT 和说明。最终报告全部六条事实正确，准确停在 copper，明确 NEXT 为 birch 且全链未读完；没有虚构第二段用户要求、重读、编辑或命令。父 Run/control 均 completed，ledgerFailures 为空。

逐次输入、完整选择及实际最终回答由 Main 经真实原生 QA 面板核对；详见 消费 App 最终验收（历史消费方文档，已不在本仓维护）。观察器仅用于既有临时合成资料，未加入产品。Native 本次无源码变更，打包及真实运行通过，未重复 Native 单测。

本合同路径完成，恢复压缩条目的完成状态，不推进新场景。模型首次选择充分性与最终理解不由精确匹配保证；旧 S42→S22、一次摘要失败及偶发终态停滞保留各自未定因记录，本次不追认同因或宣称猜测修复。没有提交、推送、发布或另建执行账。

## 可寻址 Memory 数据块例外（2026-11-04）

引用 [Memory V0 C1 合同](memory-strategy.md#memory-v0-c1可寻址-canonical-context2026-11-04本地增量)。按 Run 显式启用的 canonical Memory 单源 entry 保留身份和完整正文，维持 context-data 与 preserve=false，不成为 instructions、older 或 retained 的摘要器输入。保护从已验证 association 的 modelIdentity 派生，不扫描正文、不加独立状态；string 与 excerpts 保留原块及相对位置。当前授权 refresh / retire 优先，失效整块移除；最终使用门不变。完整包装持续占原 Memory 与窗口预算，不退款、不扩大额度，装不下沿既有预算失败。默认 false 的记忆仍可沿原摘要/摘录路径压缩。
