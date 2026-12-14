# memory

## 单表 `MemoryRecord`（113-7 PS-11 / OM-M06）

候选与正式记忆是同一种记录 `MemoryRecord`，带 `status: "candidate" | "active" | "disabled"`，同一个存储 kind（`memories`）、同一个缓存与写队列、同一个写主人。

- **底线 #5：只有批准能让候选变成 active。** `propose`（模型 / 提炼器 / App）只产生 `candidate`；`accept`（人）或 `promote`（App 登记的策略 `decide` 返回 `"promote"`）在同一条记录上做一次 CAS：版本 +1、`status: "active"`、写上 `approvedBy`。`update` / `setMeta` / `disable` / `resume` / `restore` / `renew` 对候选一律拒绝；候选只能被批准或删除（`memory.remove` / `memory.purge`）。
- **状态转换都是对已观察版本的 CAS。** 同一操作重放只确认已提交结果；另一操作在提交后得到 `MEMORY_NOT_ACCEPTED`；跨 Runtime 同时提交时后到者 `STORAGE_CONFLICT`，不覆盖。没有跨表晋升账本、预占或决定封存。
- **`merge` 是一次原子提交。** 正式记录的操作输入同时绑定候选引用和所见版本，第二个同文候选不能复用前一次批准或回执。 目标的修改（写上批准者）与候选的消费（无正文墓碑）进同一个 Host `commitBatch`，两行各自 CAS 自己观察到的存储版本，前面只有一道检查（来源、权限、候选期限、撤权、取消）：两行都落地或都不落地，另一 Runtime 的并发决定使整批冲突、零写入，候选不会被应用两次。存储需提供多行原子提交（Registry `putBatch`），否则 `merge` 明确不可用。
- **停用只有一种。** 原 paused 并入 `disabled`（`disabled: { reason, atMs }` 只在 `status === "disabled"` 时出现）；`resume` 回到 `active`。
- **读面。** `memory.get` / `getMany` / `list` / `listScopes` / `recall` / `history` / 默认 `page` 只给批准过的记录；`candidates.get` / `list` 与 `page({ filter: { states: ["candidate"] } })` 给候选。删除预览、恢复检视与 `previewScope` / `removeScope` 包含候选。有界召回读到的候选、停用与墓碑行不计入 `maxScanned`（截止时间仍约束工作量）。批准后的记录不能 `restore` 回它的候选版本。
- **行形状 2，不迁移旧行。** 旧读者遇到形状 2 的行报 `REGISTRY_SHAPE_AHEAD`，不会把候选当正式记忆读出；本版遇到形状 1 的旧行同样按读不了处理（整范围读取跳过，点名读取报错）。0.1.0-rc 前的本机数据重建。


## App 权限口：一个 `authorize`（113-7 OM-M03/OM-M01/OM-M05）

App 的记忆许可只有一个回调 `MemoryAuthority.authorize(request) → { allowed, revoked?, restrictions? }`（另可带 `defaultContext`）。请求是封闭只读形状：`appId`、`action`（`read | write | approve`）、细粒度 `operation`（`save`/`propose`/`accept`/`promote`/`read`/`manage-read`/`delete`，App 可据此只拒删除）、`origin`（Run 的 task 调用为 `model`，登记的晋升策略为 `policy`，其余 `app`）、调用上下文、本次涉及的全部 `scopes`、点名时的 `refs`，以及 Session 删除的 `purgeSelection`。请求不含正文、分类、证据或来源；分类、生命周期、期限、Session 与适用条件由 SDK 的策略矩阵在本地判定。App 的统一权限服务可以挂在它后面，SDK 不依赖任何消费 App 的名字。

- **每次操作问一次。** 读：`get`/`getMany`/`history` 读出一次再问一次（点名 refs）；`list`/`listScopes`/`page`/`recall` 在任何存储读取前按范围问一次（不点名 refs），之后逐条只走 SDK 规则，被规则拒的单条跳过；引用召回点名 refs。写：一次修改或创建在准备时问一次，提交前的护栏复用这次决定。候选决定、清除等多步流程各步仍各自问一次。
- **撤权即停、零写入。** `revoked` 是可选 `AbortSignal`：App 撤销时中止它，SDK 在返回结果和每次提交前同步检查，已中止即 `MEMORY_SCOPE_DENIED`，不再写盘（替代旧 `assertCurrent` / `assertPurgeInspectionCurrent`）。
- **决定可带只收窄的读限制。** `restrictions` 是可选数组，只用 SDK 策略词汇：每条按 `scopes`（`{ scope, owner }` 名单：只圈这些空间里的条目）、`kinds` / `scenes` / `lifecycles` / `extra`（分类）与 `sources`（`MemoryMeta.source`）圈定条目（列出的维度都要命中；不带 `scopes` 即这次操作涉及的全部空间，所以一次跨个人与项目的召回里两边可以各带各的限制；一个都不列即全部条目；没有分类的条目在分类维度上算命中，没有来源的条目不命中来源清单），`read` 为 `"none"`（不读）或 `"explicit"`（只在点名时读：操作点名了该条，task 读还须 `readMode: "explicit"`）。SDK 冻结这份限制，只用于随它而来的这一次操作（一次 Run 的召回同理），在自己的策略矩阵之上逐条施加，取两者更严的一边：限制给不出矩阵没给的读法，多写的未知键丢掉（只会圈住更多条目）。只作用于面向调用方的读：只有 `read` / `manage-read` 操作的回答里的限制才生效，且只管这次操作自己的读请求；写、批准、删除的回答里带了也忽略，写 / 删除 / 范围清除为自己做的读（修改前读、按键创建的重放查找、`previewScope` 与 `removeScope`、批量修改的 `preview`）一律不收窄，所以暂停、编辑、删除被限制的条目照常成功，清空一个范围也会清掉被限制的条目。范围读（`list` / `listScopes` / `page` / 候选 `list` / `recall` 扫描）跳过被限制的条目；点名读被限制的条目报 `MEMORY_SCOPE_DENIED`。正在跑的 Run 在下一次模型派发前复核已带入的记忆时，被新限制挡住的条目从上下文里退下（记一条 `memory-recalled` 的 `unavailable`），不让整个 Run 失败；真正的撤权或范围拒绝仍照旧让 Run 失败。形状坏的限制（不是数组、有空洞、元素不是对象、`read` 不是这两个值、维度不是字符串数组、`scopes` 不是数组或含未知 scope / 空 owner）按拒绝处理：这次读操作报 `MEMORY_SCOPE_DENIED`，不崩溃，也不再问第二次。App 仍然每次操作只被问一次，仍不逐条判断。App 通常只在 task（`origin: "model"`）读的回答里带限制；管理读要不要带由 App 决定，带了的话管理界面里也会看不到这些条目。
- **底线 #5：模型永不自批。** `origin: "model"` 的请求只能 read / propose：要 `approve`、正式写入或删除时，SDK 在问 App 之前直接拒绝。App 的回答改变不了这一点。
- **未装配即不可用；单用户本机记忆须显式选用。** 不传 `memoryAuthority` 时记忆照旧 `RUNTIME_MODULE_UNAVAILABLE`，零调用、零副作用。App 想要单用户本机记忆就显式传 `memoryAuthority: createLocalMemoryAuthority()`：本 App 的操作都属于这一个本机用户；未给 `config.memory.taxonomy` 时只在这时套用 `DEFAULT_MEMORY_TAXONOMY`（一个场景、一个类型、一个长期生命周期，默认配方读 explicit + task），调用上下文为 `{ consumer: LOCAL_MEMORY_CONSUMER, currentScene: 分类默认场景, purpose: "management" }`。App 自带 authority 但不给分类时行为照旧（管理读可用、写入不可用），不套用默认分类。`manual` 预设不变（只读 explicit）。
- **读一次，信任 Host 存储。** 行解码只核对形状号、行身份/scope/owner 与读取路径用到的字段；业务 key 摘要不再重算，修订历史在 `history` / `restore` 用到时才校验。整范围读取（list、page、recall 扫描、候选列表）遇到读不了的单行跳过且不改写它，也不再用该行的旧缓存正文顶替（没有 observations 的 Host 亦然），不连坐整个范围；该行之后能读时自动恢复。点名读取同一行仍明确报错。适用条件或候选关联形状坏的单行同样只在整范围读取里单独跳过。返回前用本 owner 的内存规范缓存做同步栅栏，不做第二次存储读取。
- **物理成本照实报告。** recall 与 page 的扫描成本不再脱敏成 `unknown`（只有中断的 I/O 仍为 unknown）。

## Session 清除与 owner 覆盖

（owner coverage 与离线采用已删除，见下方各节与[瘦身更正](../../../../docs/slices/memory-strategy.md)。）`previewPurge({kind,selection:{kind:"session",sessionRef,operationId},limit?,cursor?,signal?})` 是与旧 scope/owner 输入互斥的可信维护模式。它在本 App 的原 Registry 内发现 canonical Session 绑定，包含旧无 App Index/缺失 Session 原件；source/evidence 不命中。这次删除准备向 App 问一次 `authorize({ operation: "delete", scopes: [], purgeSelection })`：决定覆盖绑定在该 Session 上、任意 scope 的原件（决定点名了 scopes 时只覆盖那些 scope）；普通管理或 entry 授权不隐含它。逐条只走 SDK 规则，删除请求带 `purgeSelection`。

owner coverage 页（`verifyPurgeCoverage`）已删除。实际 purge 带同一 selection、精确 identity、原 expectedVersion、子 operationId；向 App 问一次 `authorize({ operation: "delete", scopes: [identity], refs: [ref], purgeSelection })`，之后墓碑、物理清除与决定封存都复用这次决定及其 `revoked` 信号（撤权即停、零写入），继续由原主人队列/CAS 处理。canonical Session 不符拒绝。点名了 identity 而那个地址上什么都没有时报 `STORAGE_NOT_FOUND`；目标已清除（同地址留着墓碑），或没点名 identity 而目标已不在时，幂等返回 `already-absent`，不再报 `STORAGE_RECONCILE_REQUIRED`；半途未完成决定的候选也可直接删除。SDK 不从墓碑推 Session、operation 或 domain version。旧 scoped 查询/删除行为不变；硬边界、App 配置与验收见[短合同](../../../../docs/slices/memory-strategy.md#单-session-清除与-owner-归属覆盖)。

待决候选是普通原件：删除预览把它列为可清除项，`purge` 可直接删除它。

可信 App 可在 `startAgentRun` 返回后调用 `started.memory.expand({ references, signal? })`，把已授权 explicit 记忆排入下一模型边界。工具执行器只返回无正文回执，正文由 Runtime 私有待用集合进入原 history 和 compaction；工具名称不授予 explicit 许可。queued 不代表已发送，具体请求沿 memory-context 回执确认。初始与展开共用累计额度，摘要/删除不退款，终态后不再装入，详见 [按需展开短合同](../../../../docs/slices/memory-strategy.md#s3-c2b同一-run-的按需展开)。

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/memory/`](../../../../docs/product/requirements/modules/memory.md)
> 进入队列：第 15 段

## 唯一职责

可复用记忆的唯一写入、召回、热缓存和候选决定。短期/长期由 App 的保留策略决定，不把临时上下文自动变成记忆。

正式写入口可带 `idempotencyKey`，按 scope/owner/key 固定首次记录与输入；重试回放，内容或批准来源不同拒绝，已删除的不复活。候选接受/晋升就是候选自己这条记录的一次 CAS，回执丢失时同操作重试只确认原提交。见 [修复合同](../../../../docs/slices/runtime-quality-repair.md)。

正式 append 保留所有现有合法短键的地址；完整 Registry 地址过长时才用稳定摘要寻址，保留完整 owner 和操作输入比对，不改变权限、CAS 或删除防重放。见 [有界幂等地址短合同](../../../../docs/slices/memory-strategy.md#正式-append-的有界幂等地址)。
候选自身期限独立于批准时给的新 meta。批准的提交门复核候选原 expiresAt，已到期报 `MEMORY_CANDIDATE_EXPIRED`；授权拒绝先于期限披露。已提交的批准到期后同操作重试只确认，不重写；普通 write 不能借这条重放。见 [候选期限短合同](../../../../docs/slices/memory-strategy.md#s2-前置候选自身期限独立交付)。

## 不拥有

不是模型 Prompt cache，不是上下文摘要，不是大结果分块。不拥有 App 分类文案、场景判断、后台定时器、设置页或产品历史账。默认不悄悄记。

## 可配与可换

- **可换执行逻辑：** `vectorRecall` 只覆盖已授权候选的向量排序；`memoryAuthority.authorize(request)` 由 App 对每次操作的封闭请求作答（见上文），不能绕过分类、状态、期限和唯一写口。旧 assistant 回复提取及 `memoryPromotion` 自动装配已移除，显式请求失败；持久候选由获准的 App 决定。
- **首期策略槽：** Runtime 级 `memory-recaller` 已接通异步查询，按需经授权分页/指定引用 reader 读取，返回本次签发的 canonical ref/version；`memory-extractor` 接收可信来源与固定目标槽位，一次产出有界草稿并由 SDK 沿候选唯一写口保存。槽不拥有写库/批准/权限/预算；场景包只声明配置和策略标识，不持久化活对象。
- **策略动作只有三种：** 矩阵 `actions` / `deniedActions` 与 App authority 收到的 `request.action` 只有 `read`（任务读与管理读）、`write`（新建、编辑、提议候选、删除）、`approve`（人接受或策略晋升）。删除从不被矩阵拦住，只由 App authority 决定；人/策略批准由 SDK 按条目的 `approvedBy.by` 区分，App 看到的是 `operation`（`accept` / `promote`）与 `origin`；策略晋升仍要求 `write.approval: "person-or-policy"`。`off` 预设只留管理读（删除照旧可用）；`manual` 预设因 `write` 涵盖提议而允许 propose；`deniedActions: ["read"]` 同时关掉管理读。授权请求另带细粒度 `request.operation`（`save`/`propose`/`accept`/`promote`/`read`/`manage-read`/`delete`），App authority 可据此例如只拒删除、放行编辑。
- **App 配置：** `config.memory` 的分类字典、读写分离矩阵、配方及保留语义；不给分类时用内置默认分类与 manual 预设，具体场景词典归 App。有界 recall 执行 maxScanned/maxCandidates/maxItems/maxChars/timeoutMs，Runtime 最终消息路径执行 budgetTokens；形成的资源上限归 `config.memory.formation`。未装配的提炼器或晋升策略不会让装配失败，只在调用时明确 `unavailable`；任何配了的预算都按值执行，不再因「未声明执行」拒配。
- **不可配（硬边界）：** Host 授权、唯一写口、模型不自批、数据的信任等级、删除与到期即时不可用、来源校验、秘密检查及硬预算。场景包/角色/使用方只能收紧。
- **用户在 App 调：** 使用范围、分类读/形成开关、接受/编辑/改类/停用/遗忘、来源和撤销。SDK 只收已授权决定并返回真实结果。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 模块 Contract

`list` 先按范围向 App 问一次，再读一次存储并逐条走 SDK 规则；单次调用内只共享已解码的规范条目，不跨调用保存许可。（原「初次许可后持久重读、第二次许可、最终全集许可、最多两轮变化恢复」及给 App 的独立可变副本已随 OM-M01 删除。）

缺分类的 canonical 旧候选由本人明确选择完整分类后，`accept` / `merge` 可沿旧身份的管理读许可、新目标接受许可和同一 authority 双身份复核采用；限 management、person 批准、同一个候选 ref，旧 Session 引用不可剥离。已分类但禁用、自动 promote、未知新目标及未知正式 replacement 不获此例外。无新 adopted 标记、状态或写口；细节、工程证据及消费侧验收边界见[本人明确采用短合同](../../../../docs/slices/memory-strategy.md#s2-未分类旧候选的本人明确采用)。

动态 App 权限的撤销靠本次决定的 `revoked` 信号：读取交付、写入派发与实际网络使用前同步检查同一次决定，不缓存、不新增授权账本。固定替换候选的 canonical-before 仍由[最终授权短合同](../../../../docs/slices/memory-strategy.md#s2s3-最终授权分类关闭后的候选与网络边界)约束；现有唯一写口、生命周期、来源、版本及取消不可配置掉。

本 Run 已装入的记忆在每轮模型准备和压缩前由唯一读取主人复核。删除、改版、暂停或停用使关联消息整块移除；旧身份及当前身份的实时许可、期限和 Session 错误仍明确拒绝。快照只来自已授权 canonical 选择，不重建分类；不替换新正文、不退款、不改最终发送门。详见[同 Run 投影合同](../../../../docs/slices/memory-strategy.md#s3同一-run-移除失效记忆投影)。

稳定语义由 [写入与召回](../../../../docs/product/requirements/modules/memory/write-recall.md) 和 [提炼](../../../../docs/product/requirements/modules/memory/extract.md) 拥有。命令/事件、状态、窄口、失败/取消/恢复与采用边界冻结在 [首期短合同](../../../../docs/slices/memory-strategy.md)。修改与候选决定必填 operationId / expectedVersion；Registry 保留持久 shape / at 并校验索引与正文同版。`bindMemory` 绑定可信调用上下文，共用写主人和队列；查询、候选、导入导出与提交重查同一授权。查询与上下文打包为异步；getMany 供跨范围导出与 Run 使用前复核同一集合，最终判断后检查已观察版本，不把跨主人观察宣称为原子事务。Run 配置冻结而撤权、删除、期限和 Session 状态在当前使用前检查。完整形成质量、上下文与晋升闭环仍依后续切片，不因此宣称首期完成。

`setMeta` / `update` 已提交但消费 App 补账失败时，原请求可在条目后来到期后确认同一结果。仅当唯一写主人证明当前 canonical 条目的持久 lastOperation 完整匹配原 operationId、expectedVersion、命令及规范输入时，复用已提交检查豁免到期；不再写库、不续期、不恢复召回。当前 management/save、分类/来源/保留策略、命名空间、业务 key 覆盖许可、Session 与最终授权仍须成立；改请求、后继版本、删除与未提交到期仍拒绝。普通创建、replace、renew 不获得此例外。App 历史账归 App，具体边界及验证见[已提交人工修改短合同](../../../../docs/slices/memory-strategy.md#s1-已提交人工修改的到期后确认)。

已提交人工修改的原请求重放与丢 Host 回执确认，在最后一次异步授权之后还须通过原 MemoryRecords 的已观察版本检查；同一主人已观察到后继版本、墓碑或清除时，不返回旧结果。该检查不新增 I/O，也不承诺未观察变化的跨 Runtime 原子快照。

## 业务 key

App 声明单值域并通过矩阵分别许可创建与覆盖。write 的 append 保留操作幂等键，reject/replace 使用独立业务 key；同 key 绑定稳定 ref，替换以旧 version/operationId 沿现役唯一写主人和 Host CAS 生效。scope/owner/namespace/domain/key 不可迁移，分类不改变身份；update/setMeta/候选 merge 不能绕覆盖门。短摘要只用于满足 Host 寻址长度，完整身份持久核对；删除不复用 key，不新增历史或控制表。具体接口、形状和工程验收见 [业务 key 短合同](../../../../docs/slices/memory-strategy.md#s1-第三片业务-key-的单值创建与条件替换)。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/memory.ts` — 正式记忆合同和共享主人装配；`memory-storage.ts` 管持久读取、缓存与队列，`memory-mutations.ts` 管状态转换，`memory-read.ts` 管授权读取和上下文条目。
- `core/access.ts` / `policy.ts` — 可信调用门与纯配置求解；分类标签不能授予权限。
- `core/candidates.ts` — 候选动词（提议、批准、固定替换、形成、App 晋升策略）；与正式记忆共用 `memory-storage.ts` 的记录主人和 `memory-mutations.ts` 的 CAS 写口，`candidate-sources.ts` 拥有可信来源 Port 校验。模型不能自行批准。删除清除正文、证据和旧操作输入，只在墓碑保留后续授权需要的最小身份。

## 分类管理

异步自定义召回由 [S3-C3 短合同](../../../../docs/slices/memory-strategy.md#s3-c3异步自定义召回槽) 定义：`slots["memory-recaller"].impl` 提供算法名和异步 recall，矩阵 `read.algorithm` 显式选择。reader 不暴露原始存储游标或物理计数；每个查询共用工作量和截止时间，返回或终止后不能继续读取。`cost.recallerCalls` 是 SDK 实际调用数，`recallerUsage` 是实现报告，缺项表示未知。提前停止查询明确报告 algorithm-stop，不当作已扫描完整范围。

精确引用召回由 [S3-C1 短合同](../../../../docs/slices/memory-strategy.md#s3-c1有界精确引用召回) 定义：`references` 按 App 指定顺序读取并去重，复用有界召回的权限、分类、生命周期、版本及成本检查，不扫描整个范围。`resident` 必须指定具体引用；空数组零存储读取，resident 许可不能用于 list 枚举。引用读取无需 keyword/vector 排序器。

Run 开场可将 resident 精确引用与 task 检索组合；全部候选先按各自读取模式重读并求有效条数、字符和 token 上限交集，再按来源顺序去重装入同一 Context 预算，不能给每个来源重复发放分类或 App 的完整额度。最终使用时由内部混合读取窄口统一核验当前 grant。App 选择来源、skip 及更紧的字符/token 上限，不能借组合扩大分类或权限。公开 `getMany` 及 `toContextItems` 返回形状不变，运行中 expand 沿上面的 C2b 合同使用同一读取及发送门，详见 [S3-C2a 短合同](../../../../docs/slices/memory-strategy.md#s3-c2a同一-run-的开场读取组合)。开场任务召回默认按开场消息找；App 可给有界的 `agent.memory.taskText` 代替它（只影响相关性，`retrieval.queryFrom` 记来源），空的 `resident` 不召回、不授权，只留 `outcome: "none"` 的回执，见[开场召回短合同](../../../../docs/slices/memory-opening-task-text.md)。召回查询的 `filter.namespace` 收一个值、`null` 或它们的名单（空名单一条都不选），由 `RecallReader` 对扫描、引用与 recaller 候选统一施加；Agent 把开跑冻结的 `memory.filter` 原样传给开场三条召回路与运行中展开，名单外的条目与不存在一样不报错、不暴露存在。

可信来源候选由 [S2 首片短合同](../../../../docs/slices/memory-strategy.md#s2-首片可信来源候选与可恢复提议) 定义：propose 的必填操作身份和 CAS 负责幂等，可信 MemorySourcePort 解析稳定事件/版本并复核撤回与遗忘。来源原文不重复落入候选；候选保留必要身份及接受后的正式 entry 关联。原件与遗忘抑制仍由 App 现有主人维护，不增加 SDK 来源账；未装配的带来源操作不可用，人工管理旧候选仍可进行。extractor 已由下方切片接通；生产 App 适配与正式来源全链撤销仍是后续 P0。

待定候选无法继续时，App 直接 `memory.remove` / `memory.purge` 这条候选；没有取消对账墓碑、回执、预占或封存。已经批准的记录由 App 另行决定是否删除。

有界召回由 [S3-A 短合同](../../../../docs/slices/memory-strategy.md#s3-a跨范围有界召回独立交付) 定义：跨 scopes 共用计算上限；扫描前向 App 按范围问一次（引用召回点名 refs），拒绝即 `MEMORY_SCOPE_DENIED` 且零存储读取，空 scopes 或空引用列表直接 none、不问。之后每个候选只走 SDK 规则，返回前用本次决定的撤权信号和内存规范缓存同步复核，不再二次读取存储。物理成本照实报告（中断的 I/O 仍为 unknown）；缺少有界 scan/read 或单调时钟不回退全库查询。结构化适用条件来自可信绑定，查询仅收窄。Agent 的 `memory-recalled.retrieval` 带 receiptId/outcome/安全错误码及有界 attempts 与 cost（其中实测耗时 `elapsedMs` 只在实时事件里，存下的 Run 和导出的 Session 不带）；事件发生在 Provider 请求前，旧 injected/omitted 不证明最终派发。最终包装 token 预算与逐请求使用回执由 S3-B 的 Runtime/Context/Agent 同一路径执行；既有 list/hydrate 不因本片而变成有界检索。

停用与恢复沿现有修改主人：`disable` 转为 `status: "disabled"`（原因可省；给了就记，空白当没给），`resume` 回到 `active`（原 paused 已并入 disabled）。非 active 不参加任务读取，管理仍能查看和删除；编辑与改类不得暗中恢复。

过期正式条目仍可在获准 management 用途下 disable，沿原 save 授权和 CAS 只减少可用性，原期限保持不变。这个内部状态转换例外不适用于 resume、正文修改、改类或替换；Session、范围、命名空间和当前许可仍须成立，不能借管理停用续期或恢复召回。

同一操作重放 disable 时，App 收到的问题与第一次相同（同一 operation、scopes、refs）；SDK 本地仍按 lastOperation 的可选 `before.status` 还原第一次调用前的状态做停用检查。没有这一项的行照旧不带 before 重放。

`renew(ref, expiresAtMs, options)` 是管理者对已到期正式条目的明确续期，沿原版本、操作身份和提交授权只改绝对期限，不恢复 disabled、不重建墓碑，不给普通编辑或候选决定续期许可。新期限及当前保留策略、Session 和 grant 仍须成立；重放不重新计算期限。正式 shape 8 保留原 lastOperation 单条恢复身份，旧 reader 拒绝新形状；不新增迁移账本。期限和本人确认归 App，SDK 不提供默认天数或可关闭的授权门；详细边界见 [明确续期短合同](../../../../docs/slices/memory-strategy.md#s1-到期正式记忆的明确续期)。

`page` 按分类、来源、命名空间和状态查询当前获准条目，返回续页游标；实际读取成本缺省隐藏，只有明确诊断许可时才返回；只有一次从头到尾完成的查询才报告 exact 总量。跨页不承诺一致快照，当前文件 Host 仍会枚举整个目录。`preview` 固定选择的 ref、版本、操作和 operationId；`mutateBatch` 沿同一写主人逐项检查并执行，报告冲突、未执行和需对账结果，不把部分成功伪装成原子批量。提交前同步复核明确因取消或撤权拒绝时，本项返回 not-executed、reason 与 code，余项停止。已派发而结果不明仍是 unknown，不能拿未派发结论覆盖上次的真实未知。

`page` 在任何 Host 时钟/存储读取前向 App 问一次 `authorize({ operation: "manage-read", scopes: [scope] })`，拒绝时零存储查询；off 不关闭获准管理。逐条只走 SDK 规则（被拒单条跳过），读不了的单行跳过，返回前同步检查本次决定的撤权信号。`scanned`/`cost` 照实报告 Host 的扫描工作量（可能含本 App 其他 owner 的物理记录槽），条目只来自所查范围。见 [管理查询范围短合同](../../../../docs/slices/memory-strategy.md#s1-管理查询范围与成本可见性独立交付)。

App 在 `config.memory.limits` 设置 maxPageItems、maxScanRecords、maxBatchItems；它们约束管理分页与批量，不代表 S3 召回的扫描/token 硬预算。确认界面、筛选交互和重试选择归 App。缺少 Registry 有界扫描或计成本单条读取时，分页明确不可用。范围、取消、重启和真实 Host 验收见 [管理短合同](../../../../docs/slices/memory-strategy.md#s1-管理分页与固定批量独立交付)。

## 旧实现做过什么（行为参考）

下面是 `memory` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **一条记忆。** scope（owner / app / 某 character / 某 session）、状态（active / tombstoned / purge_pending / purged）、内容、标签、时间、和产物的关系。按 owner CAS 写入，删除同样比版本。
- **先候选，再收下。** candidate 是 prepared / accepted / rejected / expired。**Agent 想记一件事，先立候选，人接受了才变成正式条目。**
- **怎么找。** query-strategy：keyword / full_text / vector / auto，带 query-limit。检索实现可以换，写入仍只有这一处 owner。
- **导出要脱敏。** 可选带不带正文；redaction-profile 是 standard 或 private。删一个 scope 要写原因，不静默清空。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

## 未分类条目的读取

`read.unclassifiedModes` 已删除：缺分类的正式条目按同一配方的 explicit/task 读取模式可读（resident 仍需已分类），不再要求单独开关。读取不补 scene/lifecycle，也不改变已分类条目的 visible 规则；查询分类筛选仍严格不匹配缺字段。原 kind/范围/namespace/来源许可、真实期限/Session、appliesWhen、状态和最终当前授权保持，无法确定的分类/retention 限制保守拒绝。使用同一有界召回、Context 预算与网络前复核链，详见[未分类只读短合同](../../../../docs/slices/memory-strategy.md#s1-未分类正式记忆的显式只读许可)。

## 写前内容门

所有新持久输入在序列化与候选决定占用前经过普通 JSON 快照、资源上限及共享 `HARD_SECRET_PATTERNS` 检查；模式不可关闭，不是通用秘密识别器。`config.memory.limits` 的 maxContentChars/maxContentDepth/maxContentNodes 默认由 Memory 的内容门定义，与召回预算独立；元数据原上限不变。导入先检查完整包，旧数据仍可读删。范围与真实 Host 验收见 [MEM-01 短合同](../../../../docs/slices/memory-strategy.md#mem-01-独立片写前硬秘密与有界数据检查)。

### 最终模型请求的记忆预算

Runtime 的 `contextTokenCounter` 为实现注入；每个 Run 固定同一计数器，`config.memory.budgets.budgetTokens`、有效分类上限与 `agent.memory.budgetTokens` 取较小值。`toContextItems` 返回所选条目的共同策略 token 上限，正文字符裁剪不冒充最终计数。SDK 在可替换 context-pack 处理完非记忆材料后附上 canonical 引用与包装，逐次 prepared handle 绑定实际消息投影，并在 Host 派发前重核当前版本、整批授权与生命周期。摘要/摘录继承来源，完整包装计入上限。

`memory-context` 事件区分 prepared、not-dispatched、dispatched-or-unknown 与 response-observed，包含引用、计数基础及消息位置，不含正文；它不证明模型在推理中采用记忆。经 `agent-loop` 槽替换的第三方循环同样可以带记忆（113-7 `OM-C02`）：它拿到的只有 SDK 召回、按预算与限制筛过、以不可信数据包装的那几条（`memory-recalled` 照记），撤权之后它起不来；关掉召回时它照常跑、不带记忆。它自己出网之后的派发前复核与 `memory-context` 回执目前没有专门的测试证明；App 摘要器内部自行出网不属于父 Run 网络门的证明范围。详见 [S3-B 短合同](../../../../docs/slices/memory-strategy.md#s3-bcontext-的记忆关联与实际包装计数)。

## 在线无正文删除预览

`bindMemory(managementContext).previewPurge({ scope, owner, sessionRef?, limit?, cursor?, signal? })` 以现有管理范围许可和逐项 delete 授权有界枚举 canonical 删除身份；包括绑定 missing/purged Session、普通管理列表不可见的原件。候选与批准过的记录一次列出。只交 ref、原版本、范围身份、原状态（candidate / active / disabled / tombstoned）及 canonical sessionRef，有持久来源身份时另交 eventId/version；缺 sources 不能推断无来源。不返回正文、origin、通用 meta 或 evidence，不放宽 manage-read，也不借用离线采用权限。可选单个 sessionRef 只匹配严格解码后的 canonical 绑定；不匹配者不要求 delete 授权也不交身份，evidence 引用不能命中。未知/坏行仍 partial，cursor 绑定原筛选，换 Session 拒绝。

未知形状和损坏身份不构造清理项（半途决定的候选照常列出）；partial/cancelled/错误不得作为完整范围，最终 exhausted 不能覆盖前页问题。每页向 App 问一次删除准备（`operation: "delete"`），逐条只走 SDK 规则与原 Session proof，返回前同步检查撤权与 Session proof；取消不前进 cursor、零写入。预览读一次，不做第二遍复读，不是授权令牌或跨页快照；App 先停住相关写入并固定完整 owner 范围，保存原决定，再用既有 purge/原版本执行（版本不符照旧 `STORAGE_CONFLICT`）。无可信个人/Character 项目归属仍未解决，SDK 不猜项目映射。详见[在线预览短合同](../../../../docs/slices/memory-strategy.md#在线无正文删除预览)。

此入口必须装配 Registry 的 `scanValidated`：在 scope 过滤前拒绝无法归属的坏索引，foreign 不读正文。若既存点号键也可能属于请求 scope 而 header 声称 foreign，明确报归属歧义需对账；合法前缀重叠 owner 也不能据此证明完整，不猜归属。不歧义 foreign 仍直接跳过。旧 scanner 缺少该能力时明确不可用，不能把 ordinary scan 的空页作为完整证明；离线采用继续使用原扫描合同。

现有 Host/authority 可替换，config.memory.limits 控制页与扫描上限；原身份、当前 delete 权限、取消、无正文和 CAS 不能配置掉。范围选择、跨页累计、项目 hold、确认和重试由消费 App 提供；没有新存储形状、Host 协议、槽或全局锁。

## 显式离线采用

旧条目绑定的 Session 已 missing/purged 时，管理读及格式采用仍拒绝；现 `memory.purge`（候选同样）可用 `MemoryPurgeOptions.identity: { scope, owner }` 精确定位既存删除决定，在同一删除队列内严格解码旧形状并按原版本/at、当前 delete 许可及 CAS 清除。定位不授予权限，不放宽普通 list/get，不返回正文；身份不明墓碑仍不可删。详见[永久清除短合同](../../../../docs/slices/memory-strategy.md#session-永久清除的原决定恢复)。

`bindMemory(managementContext).adoptStorage` 为停写后的旧格式采用入口：SDK 保留旧引用、领域版本、正文和已完成候选关联，App 只映射分类并提供当前管理授权。逐行原 at CAS，可从已采用行继续；旧未决 reservation 返回 needs-reconcile，不猜提交事实。已有当前格式不可借此重分类；维护结束后须销毁 Runtime 并重开。它不自动在读取时执行，也不阻止忽略 shape 的任意旧 SDK；消费 App 写入口保护和回退由独立采用合同约束。范围、失败和真实旧包验收见 [离线采用短合同](../../../../docs/slices/memory-strategy.md#显式离线采用保留旧记忆身份与已完成候选)。

离线采用的 `verifyAdoption` 与独立 `authorizeAdoption` 许可已删除；离线句柄打开时向 App 问一次其固定 scopes 的管理读，之后每次检查与删除各自问一次，并始终限在句柄的固定 scopes 与原 Session 选择内。停止旧写主人、完成后销毁维护 Runtime 再重开仍是前提；不增加索引或迁移账。
### 有信号的候选形成

形成 slot 可冻结 replacement 的正式 ref/expectedVersion；候选持久保留它，只能沿 merge 修改原目标，不能改成创建或追最新版本。草稿 task 只补缺或与 slot 完全相同；candidate 专属 suggestedBasis 不写 meta.basis，inferred 阻止新自动晋升，explicit 仍须独立策略批准。显式 purge 的原正文清理边界不变。字段、兼容与验收见 [形成意图短合同](../../../../docs/slices/memory-strategy.md#s2形成候选的固定替换与保守提示)。

`memory-extractor` 的候选形成沿 [S2 有信号形成短合同](../../../../docs/slices/memory-strategy.md#s2-有信号形成一次提取固定槽位与持久候选)：App 决定触发、固定目标槽位和来源引用，SDK 复核权限并解析完整原件，一次提取后逐槽委托现役 propose。无信号零来源/模型读取；模型只能产草稿，不能批准或扩大分类/范围。形成上限由 `config.memory.formation` 配置；草稿条数（`maxDrafts`）、单条草稿字数（`maxDraftChars`）与证据引文字数（`maxQuoteChars` / `config.memory.limits.maxEvidenceText`）不设 SDK 业务默认值，由调用方按需声明（不声明时仅受槽位数与 `contentLimits` L5 内容边界约束），原件身份、秘密、当前授权和取消门不可配置掉。每条草稿独立校验：一条格式错、引文对不上或含秘密只把该槽报 `rejected`，合法兄弟照常落候选，整体结果为 `partial`；来源原件只解析一次供所有槽共享，各目标仍逐个复核；引文按空白与全半角归一后比对。重放只保证固定槽位，额外模型调用如实计量；候选 TTL 和用户选择归 App。相关旧记忆/候选的 canonical context 接入、语义质量和 assisted 仍须后续闭环，不以本片替代。

App 可通过 `AgentStartInput.memory.facts` 传入可信 tags，复用 MemoryCallerContext 的字段与有界校验。Run 在首个 await 前深快照并计入幂等指纹；模型查询不能改写，子任务只继承父冻结范围并继续服从自身角色，当前授权仍在使用前核验。恢复只沿既有配方回执，详见 [Run 适用事实合同](../../../../docs/slices/memory-strategy.md#s3run-的可信适用事实)。


## 策略晋升与撤销记录

`memoryPromotion` 是可信 App 装配的晋升策略：`decide` 只判断 SDK 解析的当前来源与 canonical 候选，返回 `"promote"` 后由唯一写主人一次原子提交 `candidate → active`（批准者记为 `{ by: "policy", policy, version }`），不再有 SDK 侧的 prepare/record 两阶段账本。`hold` 不占用候选；推断（`inferred`）或无来源的候选能否晋升由 App 的 `decide` 判断，SDK 不另设门。可选 `onPromoted` 是事后观测钩子，失败只被忽略，不回滚、不重做提交。已提交的同一操作重试直接回放，不再调用 `decide`。未装配策略时 `promote` 报 `RUNTIME_MODULE_UNAVAILABLE`，不影响建 Runtime。模型和提炼器只能写候选，永不自批（底线 #5）；来源、内容、权限、期限和 CAS 检查不可配置掉，用户撤销沿公开 CAS 由 App 自行完成。

## Session 生命周期最终检查

子代理 Run 由 Runtime 绑定它的祖先 Session（同一血缘），可读（不可写）绑定在祖先 `sessionRef` 上的记忆；其它 Session、跨 App / 项目 / 账号的记忆仍关闭（C-11）。这份血缘只来自 Runtime 的子任务登记（派出时子会话一分出来就记下它的父会话，所以孩子第一跑冻结时登记行还没落也认得出父亲），App 或模型参数给不了。

Session 主人每 Runtime 共享按 id 的 generation 与在途转换计数，不缓存持久状态。archive/restore/purge 开始和结束（包括失败）都使既有 proof 失效；所有句柄共用，转换中不发可用 proof。Memory 在持久 active 读取前捕获同一 proof，跨授权/时钟等待保留到最终同步 fence，与本次决定的撤权信号一起检查；管理读和删除保留例外。重启和另一 Runtime 读取已完成的持久状态，不承诺跨进程全时线性化。该失效规则不可配置，不增加槽、Host 协议、表或公开状态查询参数。详见[短合同](../../../../docs/slices/memory-strategy.md#session-最终失效边界)。

公开独立 `createMemoryStore` 的 `MemoryStandaloneBinding.sessionState` 继续只提供 App 的异步状态观察，签名与既有行为保持；它不经过 Runtime 的 Session 主人，也不承诺上述同 Runtime 的最终失效 fence。只有 Runtime 装配路径注入内部 proof，且该路径必须统一注入，不能静默退回 standalone 观察语义。

永久清除与归档分开：归档仍允许获准 manage-read；Session 永久结束后，绑定正式条目及候选的管理读取也不得交出正文，delete 仍可沿原当前授权清理。修改同时检查 canonical before 与 target 的 Session，移除或替换 sessionRef 不能复活已结束 Session 的旧内容；最终 fence 覆盖异步等待，不能只检查页面输入。Session 清理不级联 Memory 存储，实际 formal / candidate 清除继续由 Memory 唯一写主人负责。该消费前置目标与验收见[清除恢复短合同](../../../../docs/slices/memory-strategy.md#session-永久清除的原决定恢复)，不以暂时不可读代替物理清理完成。

### 离线采用清理预览（合同冻结，实现待验）

M1 将沿现有有界采用扫描补充无正文的准确清理预览，仅发现当前授权范围内、原 Session 已 missing/purged 的合法旧条目；不放开管理正文读取、不自动删除。App 保留用户固定决定并调用现 identity purge，再执行整 App verifyAdoption。硬权限与版本不可配，复用现 Host/authority，用户选择归 App；见[本片合同](../../../../docs/slices/memory-strategy.md#m1-离线采用的无正文清理预览)。

Session 绑定必须通过同一 assertMemoryMeta 校验为 kind=session、有效 id、revision=1 的 canonical ExactRef，字段不扩展。新 formal/candidate 输入非法时拒绝写；历史 meta 与 tombstone deletedIdentity 走同一 decoder，坏原件在预览中报 partial，不按 id 猜测选中或当不相关跳过。exact-Session 与 owner coverage 在最后授权后复核本页全部 metadata（含未选中、cleared、空页），变化报 STORAGE_CONFLICT；之后再同步复核当前权限与取消。此保证与 App hold 组合，不能当多页或跨进程原子快照。

## 可寻址模型 Context

App 可按 Run 显式选择 `agent.memory.addressable`（默认 false、开跑冻结）。同一 canonical 授权 snapshot 的 ID / scope 与正文同块展示，task / resident / expand 共用原累计 admission，完整包装付原 token 与窗口成本；标识不授予修改权限。当前授权/版本、失效整块退场和发送前门不能配置掉；recaller / compactor 仍可换，界面归 App。`expand.omitted` 仅是历史候选引用，不是当前可读许可，不宜直接转发模型。见 [C1 短合同](../../../../docs/slices/memory-strategy.md#memory-v0-c1可寻址-canonical-context2026-11-04本地增量)。

索引候选的普通 get/list 只读一次：list 按范围问 App 一次后批取，被 SDK 规则拒的条目过滤，App 拒绝则整次拒绝（不回退逐条）。task canonical 只用内存规范缓存核固定已选身份，不做第二次 Host 读取；实际成本仍归原 RecallReader / RecallWindow，发现槽不重复消费。没有性能/采用承诺。

## 显式 keyword 备用

`memoryKeywords` 按两个字符起切英文/数字词，只滤常见英文虚词，保留 `AI`/`UI`/`Go`/`TS`/`PR`/`DB`/`CI` 这类短技术词；上限由 `config.memory.limits.maxKeywords`（默认 60）配置。

App 在矩阵 `read.fallback` 配置 `false` 或 `{ algorithm: "keyword", on: ["unavailable", "failed"] }`，缺省关闭；省略继承、false 否决、多行触发集合求交。仅明确非 keyword 主算法可用；未安装或关闭 custom 仍拒绝。SDK 仅在主策略安全结束、共享 reader 无失败或 pending 时接续一次 keyword，复用候选、游标和剩余额度；新扫描必须由同算法可能适用配方的保守交集许可，不能证明时仅可使用已获准前缀并报 algorithm-stop，无前缀则原失败零追加 I/O；总超时、取消、权限、版本、非法结果及 Host 故障不可备用。引用/resident 不备用。

Memory 拥有候选、读取窗口、最终 canonical/当前授权和成本，Context 仍拥有 Run 共享 token 与派发门。主策略通过已有插件替换；触发集合由 App 配置，用户选择留在 App UI。`attempts` 保留实际方法和失败，命中 `by` 表示实际检索方式；未知 usage 不补零、不把检索成功当成实际注入。详见[备用短合同](../../../../docs/slices/memory-strategy.md#s3-c4显式-keyword-备用)。




`runtime.memory.listScopes` 读取固定的多个 scope 的完整获准集合，返回前对整个集合做当前授权；`memory.modelOrigin` 只改模型看到的来源标签，不改存储来源与版本。

## 单条有界历史、恢复与导出导入 v2

正式记忆记录（shape 9）在单条加密体中维护有界历史快照与 `prunedThroughVersion`，窗口上限由 `config.memory.maxRevisionsPerEntry`（或 `config.memory.limits.maxRevisionsPerEntry`，默认 20）配置。`memory.history` 仅限获准管理读取；`memory.restore`（及批量 `restore`）恢复保留窗口内的指定历史版本并推进领域版本，保留当前 `status`（含 `disabled`），已裁剪版本明确报 `MEMORY_REVISION_PRUNED`，`remove` / `purge` 清空全部历史正文。`MEMORY_EXPORT_VERSION = 2` 导出并导入 `key`、脱敏 `meta`（含通用对象关联 `appliesWhen.objects`，不含 `sessionRef` 与 `goals`）及 `state`，未知版本（含 v1）整包拒绝。详见[本刀短合同](../../../../docs/slices/memory-strategy.md#mem-10--mem-11--mem-19单条有界版本恢复与版本化导出导入-v22026-11-14)。

压缩前候选只接受 App 明示可跨任务复用的事件原件，仍由 app-scheduled 授权、源版本与时效控制。禁止用临时授权或一次性做法代替长期偏好。不会因为触发压缩而引入自动采纳。

### 精确地址与候选决定

App 通过 `memory.get(ref, { scope, owner })`、`getMany` 和 `candidates.get` 重新定位持久记录。已知引用仍可直接读。写操作可传 `identity: { scope, owner }`，身份只做定位。按范围读取使用 `list`、`listScopes` 或 `page`。应用不调用内部预载。`toContextItems` 只投影授权材料和来源，注入职责仍由 Context 和 Run 拥有。

候选仅交出形成、提议、读取、采纳、晋升、合并和拒绝。`merge({ ref, scope, owner }, target, by, options)` 同时核对候选、目标和授权，以一次条件写结算，返回正式记录及其引用、状态、版本。`reject({ ref, scope, owner }, options)` 用删除门处理仍为候选的那一版，不会删掉已采纳条目。未定结果以原 operationId 查询或复验，不另起决定。

### 适用标签

`facts.tags` 和 `appliesWhen.tags` 同为 `Readonly<Record<string, readonly string[]>>`。例如图书馆可以用 `{ branch: ["north"], collection: ["reference"] }`，音频工具可以用 `{ channel: ["voice"] }`。跨维取交集，同维取并集。由 App 构造稳定的复合标识。授权、时间与作用域独立判断。查询不能伪造或扩张事实。

创建记忆策略只需 taxonomy 和 matrix 等实际策略值。策略、分类、开场和召回结果取消人为版本字段。分页和预览依据实际调用者，操作时复查当前授权。具体条目的乐观并发版本、来源身份、策略晋升时决定者与决策修订号仍需传递。

### 写入边界和内容预算

应用、插件和导入的原始数据在进入队列之前取值，拒绝访问器和非 JSON 数据。自有命令直接进入授权与条件提交，业务身份对比使用同一份规范输入。合并、恢复、提炼等拼装出的新内容须经过密钥检查与内容预算。取消、撤权和版本冲突仍由提交者复核。
应用通过记忆的内容预算与分类策略、引文选项设置自身限制。移除 `MEMORY_META_LIMITS` 和独立的停用原因长度限制。结构化字段仍须符合类型，不再单独限制来源字符数、分类项数或证据条数。

导入时，MemoryStore.contentLimits 只读报告目标的生效内容预算。包中每条记录按这份预算单独检查，短记录不能给超额记录借用空间。重开后查看历史不会因当前写入策略变化而丢失旧记录，重新采纳、恢复或激活时检查现行策略。

每次列表通过 Registry 读取当前作用域、当前版本的完整行。Host 缓存只存密文封套，所有正文走同一认证读取，消费后清零。存储修订号未变时 Memory 保留不可变业务对象。读取不能复活已删除条目或覆盖并发新值。清除预览按单页观察，不对多页作快照承诺，操作前再核对行身份、授权和修订号。

删除预览按实际页边界前进。损坏封套使所属范围预览或无法判定归属的会话预览返回 `partial`，问题不携带地址。`exhausted` 只表示最后一页。

应用可直接 `memory.removeScope({ scope, owner, operationId })`。需要展示影响时先 previewScope 再传 fingerprint。每次执行复核权限，Runtime 为首次决定加密保存原始引用与版本。不保留原文，重试不能扩大到之后的新增条目。移除仍是逐条 remove，部分完成时原操作可续做。物理清除使用 purge 的原合同。纯内存绑定的操作仅在本实例内有效。

独立 createMemoryStore 使用持久库时由 MemoryRowStore.scopeDecisions 原子保存首次选择，同号不同意图须拒绝。未提供此口可照旧先预览、带指纹提交。重启遇到已物理清除的原条目，需用同一作用域、同一引用的后续清除记录核实。缺行本身不代表成功。

管理分页、跨作用域列表和清除预览的读取在交付前复核选中行的会话代次与已观察到的版本，跨页期间清除或修改不能交出旧记录。同一查询只向应用取得一次范围授权。

显式选择 createLocalMemoryAuthority() 后，可只给 config.memory.budgets 或 limits，例如预算 maxItems 为 1 时每次召回最多一条。应用自带授权不隐式启用本机分类。Agent 场景、消费者标识与直接绑定使用同一分类规则。
