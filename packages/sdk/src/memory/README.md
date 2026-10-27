# memory

开场 task 读取与 chooseMemory 准备可经现 `AuditSink.memoryPhase?` 分别同步观察；该观测不进入 Memory 选择、授权、最终 fence 或存储，不改变原回执/失败。App 自选是否装配并采本机单调钟；原读取约束不可配掉，不新增 Memory slot 或用户设置。两段嵌套不可相加，未执行不等于 0 ms，旧 B1 保持不可比；精确边界及工程证据见[二阶段合同](../../../../docs/slices/memory-strategy.md#开场-memory-二阶段同步观测)。App 接线与性能仍待验收。

## 完整集合读取与热缓存草案

已审进入实现的 listScopes 在同一 bound Runtime/caller 下读取固定多个 scope 的完整获准集合，保留原 scope/held 顺序、单项初次拒绝过滤和最终整批当前授权，不替 App 排序或裁 omitted。MemoryRecords 只在 Host 当次完整字节证明未变、Registry/领域 decoder 曾通过且整个 Held 私有身份配对有效时复用不可变 canonical；unchanged 仍守 assertRestorable、新版本与清除防复活。动态 grant、Session、时钟及发送前复核不缓存。

方法、Host/Registry 窄口与 config.memory.readCache.maxBytes 已实现，已述 SDK 工程组件通过；原 quality 单命令未以 exit 0 结束，App 性能验收仍待完成，见[草案](../../../../docs/slices/memory-strategy.md#整集合读取与当前字节证明复用草案)。可替换仍为原 Host；预算归 App，0 只关闭跨命令保留；当前字节/权限/版本不可配置，范围开关仍属 App UI。纯 policy memo 只活在单次命令，不成为长期 bound view 的授权缓存。

`memory-observations.ts` 拥有证明预算、一次观察的安装与释放，canonical 仍只在 MemoryRecords。MemoryRecords.setHeld 统一比较完整 at/entry/deletedIdentity/lastOperation，事实等价时保留 Held 身份；所有新安装事实深冻，包含写回执与取消对账。proof 配对固定 retention 时的 creationKnown/creationInput，私有事实变化即 miss，最终仍复核这些事实；同 domain version 的新 at/正文不能与旧正文错配。预算裁剪不冒充业务变化。listScopes 的失败与取消会释放该次新采用的证明，最终许可仍在返回前同步执行；原 hydrate 的可选 signal 在每次 list/decode 等待后检查，回退路径取消后不派发下一 scope。

公开 Runtime + 真实 Node 的有效并集为 7 文件 172 项（先 170 项整批，再最后 Host 3 文件 43 项更新）；初次失败、审查红例和修正后证据均保留。SDK 原质量组件已分别验证，整体 quality 的临时安装环境错误与 Cargo PATH 错误仍按 exit 1 记录；最终直接干净安装已实际调用新集合入口，Rust 原门也通过。App 接线与 B1+5ms 仍未验证，完整说明见[本次合同的工程证据](../../../../docs/slices/memory-strategy.md#当前工程证据实现中尚未-app-性能验收)。

## Session 清除与 owner 覆盖

`previewPurge({kind,selection:{kind:"session",sessionRef,operationId},limit?,cursor?,signal?})` 是与旧 scope/owner 输入互斥的可信维护模式。它在本 App 的原 Registry 内发现 canonical Session 绑定，包含旧无 App Index/缺失 Session 原件；source/evidence 不命中。新权限 `authorizePurgeInspection` 与必填同步 `assertPurgeInspectionCurrent` 共同区分 session-preview、session-purge 和 owner-coverage；普通管理或 entry 授权不隐含它。逐项 delete policy/authority 保留，只有新选择的删除 request 带 `purgeSelection`。

`verifyPurgeCoverage({operationId,knownScopes,limit?,cursor?,signal?})` 只报 status/issues/cursor/exhausted，metadata 无法归属或 shape/header 无法验证则 needs-reconcile，不交发现的 owner/ref/正文。covered 只证明当前页 metadata 归属/shape，不证明正文健康或候选决定已结算；选中的 decoder 继续拒绝未决接受。App 必须累积所有页问题，固定已授权原决定；knownScopes 变化从第一页重取，目标 hold 与新写前可信不可重绑定映射由 App 负责。

实际 purge 带同一 selection、精确 identity、原 expectedVersion、子 operationId；继续由原主人队列/当前授权/CAS 处理。canonical Session 不符拒绝。absent 不证明完成；严格 cleared 仅可与 App 同一持久原决定完整 tuple/current 证明一起收口原重试。SDK 不从墓碑推 Session、operation 或 domain version。旧 scoped 查询/删除行为不变；Node 只有显式冻结 purgeSelections 且提供独立 purge-inspection 当前授权后才可使用同一 Session 发现模式，仍与固定 scopes 及逐项 delete 权限求交。硬边界、App 配置与验收见[短合同](../../../../docs/slices/memory-strategy.md#单-session-清除与-owner-归属覆盖)及[冷入口接线合同](../../../../docs/slices/memory-strategy.md#mem-40-冷恢复的归属覆盖与固定-session-选择)。

## 目标恢复维护

维护工厂只复用现 adopt/verify/cleanup/purge owner，不向 App 提供普通写入或候选形成；精确 scope/owner/id、domain version、原操作和 beforeCommit 授权沿原合同。可配范围/策略归 App，删除身份与当前授权不可关闭。见[本片合同](../../../../docs/slices/memory-strategy.md#mem-40-目标维护装配)。

候选 decoder 对旧格式和当前格式都将 pending + decision 标为未决：adoptStorage 为 partial/needs-reconcile，verifyAdoption 为 needs-reconcile，不能因形状已是 current 就放行。已结束候选的历史决定不受该规则影响；原公开采用和新维护使用同一语义。

## 离线恢复 inspection

恢复 inspection 按精确 ref.kind/id、scope/owner 读取 present/cleared/absent；present 返回当前无正文 purge identity/domain version，cleared 需同地址墓碑证明。声明范围与离线采用授权求交，present继续逐项delete检查；复用previewPurge找target绑定原件，另复用原 MemoryAdoptionCleanup 提供 previewAdoptionCleanup 的孤儿/墓碑预览，沿严格 Registry reader、不升级旧记录。不导出全局registry或正文。具体边界、四层与验收见[本片合同](../../../../docs/slices/memory-strategy.md#mem-40-离线恢复的只读-inspection)。

可信 App 可在 `startAgentRun` 返回后调用 `started.memory.expand({ references, signal? })`，把已授权 explicit 记忆排入下一模型边界。工具执行器只返回无正文回执，正文由 Runtime 私有待用集合进入原 history 和 compaction；工具名称不授予 explicit 许可。queued 不代表已发送，具体请求沿 memory-context 回执确认。初始与展开共用累计额度，摘要/删除不退款，终态后不再装入，详见 [按需展开短合同](../../../../docs/slices/memory-strategy.md#s3-c2b同一-run-的按需展开)。

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/memory/`](../../../../docs/product/requirements/modules/memory.md)
> 进入队列：第 15 段

## 唯一职责

可复用记忆的唯一写入、召回、热缓存和候选决定。短期/长期由 App 的保留策略决定，不把临时上下文自动变成记忆。

正式写入口可带 `idempotencyKey`，按 scope/owner/key 固定首次记录与输入；重试回放，内容或批准来源不同拒绝，已删除的不复活。候选接受/晋升使用候选 id，因此正式写入后候选状态保存失败可补交，且不会重复创建记忆。候选决定由同一箱串行处理。见 [修复合同](../../../../docs/slices/runtime-quality-repair.md)。

正式 append 保留所有现有合法短键的地址；完整 Registry 地址过长时才用稳定摘要寻址，保留完整 owner 和操作输入比对，不改变权限、CAS 或删除防重放。见 [有界幂等地址短合同](../../../../docs/slices/memory-strategy.md#正式-append-的有界幂等地址)。

候选接受、晋升和取消对账共用这个地址选择：合法的历史 `candidate.<id>` / `once` 地址保留，超限才缩短寻址部分，完整候选幂等键仍持久核对。正式创建与恢复不能各算一条地址；不截断 owner、候选 id 或放宽 Host 上限。见 [候选地址短合同](../../../../docs/slices/memory-strategy.md#候选正式创建地址)。

候选自身期限独立于正式记忆的新 meta。首次决定及最终新提交均复核原 expiresAt，已到期报 `MEMORY_CANDIDATE_EXPIRED`；授权拒绝先于期限披露。正式提交已经生效时，原操作可在当前授权下补交候选关联，即使候选或正式条目后来到期，也不重发正式写；普通 write 不能使用这条内部对账权限。见 [候选期限短合同](../../../../docs/slices/memory-strategy.md#s2-前置候选自身期限独立交付)。

## 不拥有

不是模型 Prompt cache，不是上下文摘要，不是大结果分块。不拥有 App 分类文案、场景判断、后台定时器、设置页或产品历史账。默认不悄悄记。

## 可配与可换

`config.memory.modelOrigin` 默认为 `description`，使用原来源描述；App 可选择 `label`，首次召回和按需展开只把本轮模型上下文的 `origin` 设为固定 `memory`。正文、存储来源及 receipt/ref/version 不变；本轮整理沿用同一投影，包装 token 和最终派出回执仍按真实消息计量。配置按既有优先级解析并随 Run 冻结，未知值装配拒绝。它不改写旧文本历史，不将来源标签当成身份或授权。

- **可换执行逻辑：** `vectorRecall` 只覆盖已授权候选的向量排序；`memoryAuthority.authorize(requests)` 由 App 对整批身份投影查询同一份当前许可快照，不能绕过分类、状态、期限和唯一写口。旧 assistant 回复提取及 `memoryPromotion` 自动装配已移除，显式请求失败；持久候选由获准的 App 决定。
- **首期策略槽：** Runtime 级 `memory-recaller` 已接通异步查询，按需经授权分页/指定引用 reader 读取，返回本次签发的 canonical ref/version；`memory-extractor` 接收可信来源与固定目标槽位，一次产出有界草稿并由 SDK 沿候选唯一写口保存。槽不拥有写库/批准/权限/预算；场景包只声明配置和策略标识，不持久化活对象。
- **App 配置：** `config.memory` 的分类字典、读写分离矩阵、配方及保留语义，SDK 默认 manual，具体场景词典归 App。有界 recall 执行 maxScanned/maxCandidates/maxItems/maxChars/timeoutMs，Runtime 最终消息路径执行 budgetTokens；形成的资源上限归 `config.memory.formation`。显式配置未装配的策略或尚未接通的晋升、撤销时装配失败。后续能力与验收仍见短合同，不能用接受配置冒充执行。
- **不可配（硬边界）：** Host 授权、唯一写口、模型不自批、数据的信任等级、删除与到期即时不可用、来源校验、秘密检查及硬预算。场景包/角色/使用方只能收紧。
- **用户在 App 调：** 使用范围、分类读/形成开关、接受/编辑/改类/停用/遗忘、来源和撤销。SDK 只收已授权决定并返回真实结果。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 模块 Contract

缺分类的 canonical 旧候选由本人明确选择完整分类后，`accept` / `settleInto` 可沿旧身份的管理读许可、新目标接受许可和同一 authority 双身份复核采用；限 management、person 批准、同一个候选 ref，旧 Session 引用不可剥离。已分类但禁用、自动 promote、未知新目标及未知正式 replacement 不获此例外。无新 adopted 标记、状态或写口；细节、工程证据及消费侧验收边界见[本人明确采用短合同](../../../../docs/slices/memory-strategy.md#s2-未分类旧候选的本人明确采用)。

动态 App 权限的最终同步复核及固定替换候选的 canonical-before 由[最终授权短合同](../../../../docs/slices/memory-strategy.md#s2s3-最终授权分类关闭后的候选与网络边界)约束，当前实施中。新增可选 `MemoryAuthority.assertCurrent` 只能对本次已获准请求收紧；旧 authorizer 保留其 decision-point 语义，不虚称实时撤权。读取交付、写入派发与实际网络使用复用同一批精确请求的复核，不缓存最后请求、不新增授权账本。Molis 分类限制必须装配此复核；现有唯一写口、生命周期、来源、版本及取消不可配置掉。

本 Run 已装入的记忆在每轮模型准备和压缩前由唯一读取主人复核。删除、改版、暂停或停用使关联消息整块移除；旧身份及当前身份的实时许可、期限和 Session 错误仍明确拒绝。快照只来自已授权 canonical 选择，不重建分类；不替换新正文、不退款、不改最终发送门。详见[同 Run 投影合同](../../../../docs/slices/memory-strategy.md#s3同一-run-移除失效记忆投影)。

稳定语义由 [写入与召回](../../../../docs/product/requirements/modules/memory/write-recall.md) 和 [提炼](../../../../docs/product/requirements/modules/memory/extract.md) 拥有。命令/事件、状态、窄口、失败/取消/恢复与采用边界冻结在 [首期短合同](../../../../docs/slices/memory-strategy.md)。修改与候选决定必填 operationId / expectedVersion；Registry 保留持久 shape / at 并校验索引与正文同版。`bindMemory` 绑定可信调用上下文，共用写主人和队列；查询、候选、导入导出与提交重查同一授权。查询与上下文打包为异步；getMany 供跨范围导出与 Run 使用前复核同一集合，最终判断后检查已观察版本，不把跨主人观察宣称为原子事务。Run 配置冻结而撤权、删除、期限和 Session 状态在当前使用前检查。完整形成质量、上下文与晋升闭环仍依后续切片，不因此宣称首期完成。

## 业务 key

App 声明单值域并通过矩阵分别许可创建与覆盖。write 的 append 保留操作幂等键，reject/replace 使用独立业务 key；同 key 绑定稳定 ref，替换以旧 version/operationId 沿现役唯一写主人和 Host CAS 生效。scope/owner/namespace/domain/key 不可迁移，分类不改变身份；update/setMeta/候选 settleInto 不能绕覆盖门。短摘要只用于满足 Host 寻址长度，完整身份持久核对；删除不复用 key，不新增历史或控制表。具体接口、形状和工程验收见 [业务 key 短合同](../../../../docs/slices/memory-strategy.md#s1-第三片业务-key-的单值创建与条件替换)。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/memory.ts` — 正式记忆合同和共享主人装配；`memory-storage.ts` 管持久读取、缓存与队列，`memory-mutations.ts` 管状态转换，`memory-read.ts` 管授权读取和上下文条目。
- `core/access.ts` / `policy.ts` — 可信调用门与纯配置求解；分类标签不能授予权限。
- `core/candidates.ts` — 候选决定和正式写口衔接；`candidate-records.ts` 拥有候选持久 CAS/关联，`candidate-proposals.ts` 拥有条件创建与重放，`candidate-sources.ts` 拥有可信来源 Port 校验。模型不能自行批准。删除清除正文、证据和旧操作输入，只在墓碑保留后续授权需要的最小身份。

## 分类管理

异步自定义召回由 [S3-C3 短合同](../../../../docs/slices/memory-strategy.md#s3-c3异步自定义召回槽) 定义：`slots["memory-recaller"].impl` 提供算法名和异步 recall，矩阵 `read.algorithm` 显式选择。reader 不暴露原始存储游标或物理计数；每个查询共用工作量和截止时间，返回或终止后不能继续读取。`cost.recallerCalls` 是 SDK 实际调用数，`recallerUsage` 是实现报告，缺项表示未知。提前停止查询明确报告 algorithm-stop，不当作已扫描完整范围。

精确引用召回由 [S3-C1 短合同](../../../../docs/slices/memory-strategy.md#s3-c1有界精确引用召回) 定义：`references` 按 App 指定顺序读取并去重，复用有界召回的权限、分类、生命周期、版本及成本检查，不扫描整个范围。`resident` 必须指定具体引用；空数组零存储读取，resident 许可不能用于 list 枚举。引用读取无需 keyword/vector 排序器。

Run 开场可将 resident 精确引用与 task 检索组合；全部候选先按各自读取模式重读并求有效条数、字符和 token 上限交集，再按来源顺序去重装入同一 Context 预算，不能给每个来源重复发放分类或 App 的完整额度。最终使用时由内部混合读取窄口统一核验当前 grant。App 选择来源、skip 及更紧的字符/token 上限，不能借组合扩大分类或权限。公开 `getMany` 及 `toContextItems` 返回形状不变，运行中 expand 沿上面的 C2b 合同使用同一读取及发送门，详见 [S3-C2a 短合同](../../../../docs/slices/memory-strategy.md#s3-c2a同一-run-的开场读取组合)。

可信来源候选由 [S2 首片短合同](../../../../docs/slices/memory-strategy.md#s2-首片可信来源候选与可恢复提议) 定义：propose 的必填操作身份和 CAS 负责幂等，可信 MemorySourcePort 解析稳定事件/版本并复核撤回与遗忘。来源原文不重复落入候选；候选保留必要身份及接受后的正式 entry 关联。原件与遗忘抑制仍由 App 现有主人维护，不增加 SDK 来源账；未装配的带来源操作不可用，人工管理旧候选仍可进行。extractor 已由下方切片接通；生产 App 适配与正式来源全链撤销仍是后续 P0。

待定决定无法继续时，`memoryCandidates.reconcileDecision(ref, options)` 使用原目标的同一正式 CAS 封住迟到写入，再按候选原读版本提交 cancelled；不另开写库或历史账。回执分别说明未来提交是否已封住、过去是否确认提交，以及正式目标当前引用。closed 不等于从未写入；已存在或后来编辑的正式记忆保留，由 App 另行决定。存储失联时返回 needs-reconcile，同操作可重启续办。cancelled 不再接受/晋升，显式 purge 才清掉候选正文和旧操作输入。取消凭据只保存无正文身份，旧内容不能阻止清理。正式 shape 7、候选 shape 4 的恢复与旧 writer 拒写见 [决定对账短合同](../../../../docs/slices/memory-strategy.md#s2-决定对账取消待定决定并允许清除候选)；这不宣称完整来源遗忘。

有界召回由 [S3-A 短合同](../../../../docs/slices/memory-strategy.md#s3-a跨范围有界召回独立交付) 定义：跨 scopes 共用计算上限，必须装配 authorizeRecall，条目当前授权仍保留。App 可授予单独的存储工作量诊断权，默认及异常出口返回脱敏 unknown 物理成本；缺少有界 scan/read 或单调时钟不回退全库查询。结构化适用条件来自可信绑定，查询仅收窄。Agent 的 `memory-recalled.retrieval` 仅带 receiptId/outcome/安全错误码；事件发生在 Provider 请求前，旧 injected/omitted 不证明最终派发。最终包装 token 预算与逐请求使用回执由 S3-B 的 Runtime/Context/Agent 同一路径执行；既有 list/hydrate 不因本片而变成有界检索。

停用与恢复切片沿现有修改主人区分 paused（依据待复核）和 disabled（显式停用）；公开命令、shape 6、状态转换与旧 writer 拒绝以 [状态短合同](../../../../docs/slices/memory-strategy.md#s1-停用与恢复独立交付) 为准。非 active 不参加任务读取，管理仍能查看和删除；编辑与改类不得暗中恢复。

过期正式条目仍可在获准 management 用途下 pause / disable，沿原 save 授权和 CAS 只减少可用性，原期限保持不变。这个内部状态转换例外不适用于 resume、正文修改、改类或替换；Session、范围、命名空间和当前许可仍须成立，不能借管理停用续期或恢复召回。

`renew(ref, expiresAtMs, options)` 是管理者对已到期正式条目的明确续期，沿原版本、操作身份和提交授权只改绝对期限，不恢复 paused/disabled、不重建墓碑，不给普通编辑或候选决定续期许可。新期限及当前保留策略、Session 和 grant 仍须成立；重放不重新计算期限。正式 shape 8 保留原 lastOperation 单条恢复身份，旧 reader 拒绝新形状；不新增迁移账本。期限和本人确认归 App，SDK 不提供默认天数或可关闭的授权门；详细边界见 [明确续期短合同](../../../../docs/slices/memory-strategy.md#s1-到期正式记忆的明确续期)。

`page` 按分类、来源、命名空间和状态查询当前获准条目，返回续页游标；实际读取成本缺省隐藏，只有明确诊断许可时才返回；只有一次从头到尾完成的查询才报告 exact 总量。跨页不承诺一致快照，当前文件 Host 仍会枚举整个目录。`preview` 固定选择的 ref、版本、操作和 operationId；`mutateBatch` 沿同一写主人逐项检查并执行，报告冲突、未执行和需对账结果，不把部分成功伪装成原子批量。

`page` 必须装配独立的 `memoryAuthority.authorizeManagement` 范围许可，缺少或拒绝时零存储查询；off 不关闭获准管理。开始和返回前都复核该许可，逐条/整批授权仍执行。只有两次都明确 `storageCost: "visible"` 才交还物理工作量；缺省或撤回时 scanned/cost 与物理停止原因返回 unknown，不把未知填 0。该诊断权可能涵盖本 App 其他 owner 的存储工作量，不能由查询参数授予。见 [管理查询范围短合同](../../../../docs/slices/memory-strategy.md#s1-管理查询范围与成本可见性独立交付)。

App 在 `config.memory.limits` 设置 maxPageItems、maxScanRecords、maxBatchItems；它们约束管理分页与批量，不代表 S3 召回的扫描/token 硬预算。确认界面、筛选交互和重试选择归 App。缺少 Registry 有界扫描或计成本单条读取时，分页明确不可用。范围、取消、重启和真实 Host 验收见 [管理短合同](../../../../docs/slices/memory-strategy.md#s1-管理分页与固定批量独立交付)。

## 旧实现做过什么（行为参考）

下面是 `memory` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **一条记忆。** scope（owner / app / 某 character / 某 session）、状态（active / tombstoned / purge_pending / purged）、内容、标签、时间、和产物的关系。按 owner CAS 写入，删除同样比版本。
- **先候选，再收下。** candidate 是 prepared / accepted / rejected / expired。**Agent 想记一件事，先立候选，人接受了才变成正式条目。**
- **怎么找。** query-strategy：keyword / full_text / vector / auto，带 query-limit。检索实现可以换，写入仍只有这一处 owner。
- **导出要脱敏。** 可选带不带正文；redaction-profile 是 standard 或 private。删一个 scope 要写原因，不静默清空。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

## 未分类条目的读取

App 可在现矩阵 `read.unclassifiedModes` 显式允许缺分类正式条目的 explicit/task 读取，缺省关闭、resident 不包含。该许可不补 scene/lifecycle，也不改变已分类条目的 visible 规则；查询分类筛选仍严格不匹配缺字段。原 kind/范围/namespace/来源许可、真实期限/Session、appliesWhen、状态和最终当前授权保持，无法确定的分类/retention 限制保守拒绝。使用同一有界召回、Context 预算与网络前复核链，详见[未分类只读短合同](../../../../docs/slices/memory-strategy.md#s1-未分类正式记忆的显式只读许可)。

## 写前内容门

所有新持久输入在序列化与候选决定占用前经过普通 JSON 快照、资源上限及共享 `HARD_SECRET_PATTERNS` 检查；模式不可关闭，不是通用秘密识别器。`config.memory.limits` 的 maxContentChars/maxContentDepth/maxContentNodes 默认由 Memory 的内容门定义，与召回预算独立；元数据原上限不变。导入先检查完整包，旧数据仍可读删。范围与真实 Host 验收见 [MEM-01 短合同](../../../../docs/slices/memory-strategy.md#mem-01-独立片写前硬秘密与有界数据检查)。

### 最终模型请求的记忆预算

Runtime 的 `contextTokenCounter` 为实现注入；每个 Run 固定同一计数器，`config.memory.budgets.budgetTokens`、有效分类上限与 `agent.memory.budgetTokens` 取较小值。`toContextItems` 返回所选条目的共同策略 token 上限，正文字符裁剪不冒充最终计数。SDK 在可替换 context-pack 处理完非记忆材料后附上 canonical 引用与包装，逐次 prepared handle 绑定实际消息投影，并在 Host 派发前重核当前版本、整批授权与生命周期。摘要/摘录继承来源，完整包装计入上限。

`memory-context` 事件区分 prepared、not-dispatched、dispatched-or-unknown 与 response-observed，包含引用、计数基础及消息位置，不含正文；它不证明模型在推理中采用记忆。第三方 loop/Harness 与自动携带记忆的组合目前明确不可用，不影响关闭记忆的原组合；App 摘要器内部自行出网不属于父 Run 网络门的证明范围。详见 [S3-B 短合同](../../../../docs/slices/memory-strategy.md#s3-bcontext-的记忆关联与实际包装计数)。

## 在线无正文删除预览

`bindMemory(managementContext).previewPurge({ kind, scope, owner, sessionRef?, limit?, cursor?, signal? })` 以现有管理范围许可和逐项 delete 授权有界枚举 canonical 删除身份；包括绑定 missing/purged Session、普通管理列表不可见的原件。只交 ref、原版本、范围身份、原状态及 canonical sessionRef，候选另交现存 eventId/version；候选 sources 为 null 表示没有持久来源身份，不能推断无来源，正式条目的来源仍由 App 原主人维护。不返回正文、origin、通用 meta 或 evidence，不放宽 manage-read，也不借用离线采用权限。可选单个 sessionRef 只匹配严格解码后的 canonical 绑定；不匹配者不要求 delete 授权也不交身份，evidence 引用不能命中。未知/坏行仍 partial，cursor 绑定原筛选，换 Session 拒绝。

未知形状、损坏身份和未决 reservation 不构造清理项；partial/cancelled/错误不得作为完整范围，最终 exhausted 不能覆盖前页问题。每页复核原 at、当前授权与原 Session proof，Session ABA 及条目变化拒绝，取消不前进 cursor、零写入。预览不是授权令牌或跨页快照；App 先停住相关写入并固定完整 owner 范围，保存原决定，再用既有 purge/原版本执行。无可信个人/Character 项目归属仍未解决，SDK 不猜项目映射。详见[在线预览短合同](../../../../docs/slices/memory-strategy.md#在线无正文删除预览)。

此入口必须装配 Registry 的 `scanValidated`：在 scope 过滤前拒绝无法归属的坏索引，foreign 不读正文。若既存点号键也可能属于请求 scope 而 header 声称 foreign，明确报归属歧义需对账；合法前缀重叠 owner 也不能据此证明完整，不猜归属。不歧义 foreign 仍直接跳过。旧 scanner 缺少该能力时明确不可用，不能把 ordinary scan 的空页作为完整证明；离线采用继续使用原扫描合同。

现有 Host/authority 可替换，config.memory.limits 控制页与扫描上限；原身份、当前 delete 权限、取消、无正文和 CAS 不能配置掉。范围选择、跨页累计、项目 hold、确认和重试由消费 App 提供；没有新存储形状、Host 协议、槽或全局锁。

## 显式离线采用

旧条目绑定的 Session 已 missing/purged 时，管理读及格式采用仍拒绝；现 `memory.purge` / `candidates.purge` 可用 `MemoryPurgeOptions.identity: { scope, owner }` 精确定位既存删除决定，在同一删除队列内严格解码旧形状并按原版本/at、当前 delete 许可及 CAS 清除。定位不授予权限，不放宽普通 hydrate/list/get，不返回正文；未决旧 reservation 与身份不明墓碑仍不可删。详见[永久清除短合同](../../../../docs/slices/memory-strategy.md#session-永久清除的原决定恢复)。

`bindMemory(managementContext).adoptStorage` 为停写后的旧格式采用入口：SDK 保留旧引用、领域版本、正文和已完成候选关联，App 只映射分类并提供当前管理授权。逐行原 at CAS，可从已采用行继续；旧未决 reservation 返回 needs-reconcile，不猜提交事实。已有当前格式不可借此重分类；维护结束后须销毁 Runtime 并重开。它不自动在 hydrate 执行，也不阻止忽略 shape 的任意旧 SDK；消费 App 写入口保护和回退由独立采用合同约束。范围、失败和真实旧包验收见 [离线采用短合同](../../../../docs/slices/memory-strategy.md#显式离线采用保留旧记忆身份与已完成候选)。

离线采用还需 `verifyAdoption` 遍历当前 App 两库的元数据覆盖，不能用 App 已知 scope 清单假定没有残留记录。它要求独立的 `authorizeAdoption` 整 App 维护许可，并继续求交每个声明 scope 的管理许可；未知 owner 不解密、不披露身份。结果按页区分 complete/incomplete/needs-reconcile/cancelled，App 累计所有页，最后一页成功不能覆盖前页问题。停止旧写主人、完成后销毁维护 Runtime 再重开仍是前提；不增加索引或迁移账。
### 有信号的候选形成

形成 slot 可冻结 replacement 的正式 ref/expectedVersion；候选持久保留它，只能沿 settleInto 修改原目标，不能改成创建或追最新版本。草稿 task 只补缺或与 slot 完全相同；candidate 专属 suggestedBasis 不写 meta.basis，inferred 阻止新自动晋升，explicit 仍须独立策略批准。shape 5 防旧 writer 丢失这些决定语义；取消管理与显式 purge 的原正文清理边界不变。字段、兼容与验收见 [形成意图短合同](../../../../docs/slices/memory-strategy.md#s2形成候选的固定替换与保守提示)。

`memory-extractor` 的候选形成沿 [S2 有信号形成短合同](../../../../docs/slices/memory-strategy.md#s2-有信号形成一次提取固定槽位与持久候选)：App 决定触发、固定目标槽位和来源引用，SDK 复核权限并解析完整原件，一次提取后逐槽委托现役 propose。无信号零来源/模型读取；模型只能产草稿，不能批准或扩大分类/范围。形成上限由 `config.memory.formation` 配置，原件身份、秘密、当前授权和取消门不可配置掉。重放只保证固定槽位，额外模型调用如实计量；候选 TTL 和用户选择归 App。相关旧记忆/候选的 canonical context 接入、语义质量和 assisted 仍须后续闭环，不以本片替代。

App 可通过 `AgentStartInput.memory.facts` 传入可信 plugins / objectKinds / goals，复用 MemoryCallerContext 的字段与有界校验。Run 在首个 await 前深快照并计入幂等指纹；模型查询不能改写，子任务只继承父冻结范围并继续服从自身角色，当前授权仍在使用前核验。恢复只沿既有配方回执，详见 [Run 适用事实合同](../../../../docs/slices/memory-strategy.md#s3run-的可信适用事实)。


## 策略晋升与撤销记录

`memoryPromotion` 是可信 App 装配的版本化策略和历史 Port：`decide` 只判断 SDK 解析的来源与 canonical 候选，`undo.prepare` 在正式 CAS 前准备真实逆操作，`undo.record` 在确认提交后保存历史并返回匹配引用/版本的回执。完整实例才可开启矩阵 promote；hold 不占用候选，没有来源不能新自动批准。已提交同操作重试只补记录和关联，保留当前授权及版本门；取消或补账失败不抹去已提交事实。App 沿现有 ledger 和公开 CAS 撤销，后继人工编辑不得被覆盖。它不恢复旧 assistant 回复自动写入，也不新增 SDK 历史表。可换的是产品规则与 App 历史实现；来源、内容、权限、期限、CAS 和回执检查不可配置掉，配方与用户撤销仍归 App。详见 [策略晋升短合同](../../../../docs/slices/memory-strategy.md#s2-版本化策略晋升与可恢复撤销记录)。

## Session 生命周期最终检查

Session 主人每 Runtime 共享按 id 的 generation 与在途转换计数，不缓存持久状态。archive/restore/purge 开始和结束（包括失败）都使既有 proof 失效；所有句柄共用，转换中不发可用 proof。Memory 在持久 active 读取前捕获同一 proof，跨授权/时钟等待保留到最终同步 fence，即使 App 未提供 assertCurrent 也检查；管理读和删除保留例外。重启和另一 Runtime 读取已完成的持久状态，不承诺跨进程全时线性化。该失效规则不可配置，不增加槽、Host 协议、表或公开状态查询参数。详见[短合同](../../../../docs/slices/memory-strategy.md#session-最终失效边界)。

公开独立 `createMemoryStore` 的 `MemoryStandaloneBinding.sessionState` 继续只提供 App 的异步状态观察，签名与既有行为保持；它不经过 Runtime 的 Session 主人，也不承诺上述同 Runtime 的最终失效 fence。只有 Runtime 装配路径注入内部 proof，且该路径必须统一注入，不能静默退回 standalone 观察语义。

永久清除与归档分开：归档仍允许获准 manage-read；Session 永久结束后，绑定正式条目及候选的管理读取也不得交出正文，delete 仍可沿原当前授权清理。修改同时检查 canonical before 与 target 的 Session，移除或替换 sessionRef 不能复活已结束 Session 的旧内容；最终 fence 覆盖异步等待，不能只检查页面输入。Session 清理不级联 Memory 存储，实际 formal / candidate 清除继续由 Memory 唯一写主人负责。该消费前置目标与验收见[清除恢复短合同](../../../../docs/slices/memory-strategy.md#session-永久清除的原决定恢复)，不以暂时不可读代替物理清理完成。

### 离线采用清理预览（合同冻结，实现待验）

M1 将沿现有有界采用扫描补充无正文的准确清理预览，仅发现当前授权范围内、原 Session 已 missing/purged 的合法旧条目；不放开管理正文读取、不自动删除。App 保留用户固定决定并调用现 identity purge，再执行整 App verifyAdoption。硬权限与版本不可配，复用现 Host/authority，用户选择归 App；见[本片合同](../../../../docs/slices/memory-strategy.md#m1-离线采用的无正文清理预览)。

Session 绑定必须通过同一 assertMemoryMeta 校验为 kind=session、有效 id、revision=1 的 canonical ExactRef，字段不扩展。新 formal/candidate 输入非法时拒绝写；历史 meta 与 tombstone deletedIdentity 走同一 decoder，坏原件在预览中报 partial，不按 id 猜测选中或当不相关跳过。exact-Session 与 owner coverage 在最后授权后复核本页全部 metadata（含未选中、cleared、空页），变化报 STORAGE_CONFLICT；之后再同步复核当前权限与取消。此保证与 App hold 组合，不能当多页或跨进程原子快照。
