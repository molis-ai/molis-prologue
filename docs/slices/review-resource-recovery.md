# 重启后仍能按原引用读取完整审查正文

状态：2026-09-11 已独立验收并集成 15 个代码/测试文件。SDK 构建与 164 项定向回归、Main 15 项真实 Node Host/强杀验收、原 SDK 重建、Flyleaf 299 项 check 与构建通过。完成等级为 Resource 持久发布和 Workspace Review 消费入口功能可用。Effect/Pending 执行恢复与最终 Flyleaf 真实桌面重启继续按后续合同验收。

## 用户结果、依据和证据

消费 Flyleaf run-controls 父项及 Resource publish/gc 分册：用户已经收到并读过的补丁、命令或检查点完整提案，进程退出后仍能用同一个 resource ref 分块读回原文与来源；读取不产生模型、命令或目标写入。

独立 acceptance/review-resource-restart-public.test.ts 使用真实 Node Host 存储和合成项目。子进程实际把 draft.txt 改为 Edited，再提出人工回退并经公开回调读完全部 Review 正文；此边界立即 SIGKILL，不调用 shutdown 或额外刷盘。新 Runtime 下 Host 明确 not-dispatched、文件仍为 Edited，但按原资源引用读取失败为 RESOURCE_NOT_PUBLISHED。原完整 Review 只存在于 JS published 表；现有 ResourcePersistence 仅保存血缘与保留窗口，不保存正文。该基线不依赖 Effect/Pending 是否恢复。

另一条独立公开消费基线 resource-durability-public.test.ts 的 Workspace 场景在已集成的旧 SDK 上运行：真实 Host storage.commit/commitBatch 被挂起时，命令审批回调已被调用一次（预期 0），命令尚未执行。该失败直接证明 Review 公布没有等待存储确认；验收同时保留拒绝提交零审批/零命令和后续明确新请求能正常执行的断言。

## 保留、替换与非目标

保留现有精确引用、JSON Review 格式、分块限额、同步暂存/内存发布、Host 吸入、血缘、租约与加密存储。替换 Workspace Review 的进程内发布为提交成功后才交出引用的持久发布；恢复读取仍由 Resource 主人完成。

不实现 Effect/Pending 状态持久化，不恢复原闭包/Run/目录授权，不批准或重放旧操作，不修改 Prompt、模型、检查点目标写入与 Host 实现。不把 Review 正文塞进 Effect、Session 或 Flyleaf 的状态。不做通用附件迁移、存储后端替换或历史资源猜测。

## 主人和四层

- 硬边界：未完成持久提交不能把资源作为完整待审材料公布；正文走 Host 加密体，元数据不复制完整提案；原精确引用不可改写；跨 App 隔离、限额、未发布不可读、撤销和回收后不可恢复为有效资源。
- 可替换实现：Resource 通过限定的已发布资源存储口使用现役 ScopedStorage/Host，不直接调用 OS。纯内存使用仍可不装该口；请求持久发布时缺口必须明确失败。
- 消费方声明：Workspace 的 Patch/Command/Rewind Review 选择持久发布；保留现有内容结构和有界配置，不在 Resource 解析业务内容。
- 用户行为：重启后读原提案；撤销/过期/回收仍服从现役公开语义和租约。没有新增自动执行或自动回收流程。

## 冻结接口与行为

1. ResourceStage 保留 write / publish / discard；新增 publishDurable(): Promise<ResourceHandle>，复用同一份已校验暂存输入及限制。其 Promise 只在全部正文与发布记录持久完成后成功；提交前 inspect/readChunk 不得把它当作成功发布。失败不得交出可批准的 Review 引用，目标写入/命令为零。普通 publish 继续是现有内存行为，不静默把所有资源改成持久化。
2. Resource 主人保存精确 ref、类型、长度与有界正文。存储表示只服务已发布资源，使用当前 Host 的加密体和原子提交能力；跨记录时用同一事务或明确提交边界，不能把缺块索引当成功。分块读取不一次性把所有恢复正文装入 Runtime，不增加第二套 digest/证据机制。
3. 新 Runtime 的 Resource 装配恢复已发布描述，按原 ref 经 readChunk 读取完全相同字节；inspect 返回原句柄，公开资源版本不重签。缺失、损坏或不可读明确失败，不能返回空正文充当成功。未发布暂存块与缺失的旧内存资源不猜测恢复。读取不需要旧目录授权，也不能由正文中的旧 rootRef 签发新权限。
4. Workspace 的 publishReview 窄口改为返回 Promise<ExactRef<resource>>；applyPatch、runCommand 与 rewind 的原异步调用链等待该口后才准备/公布对应 Effect 或调用 awaitApproval。提案内容与原审批指纹保持。存储错误从原异步调用入口返回稳定安全错误，不使用后台 flush 或要求消费者调用 restorePendings/shutdown 才持久化。
5. 新持久正文必须遵守已有撤销与回收。ResourceStore.revoke(ref) 和 collect(nowMs) 改为 Promise，真正持久销毁失败必须失败，不报告已清除；Runtime.collectResources 保留既有 Promise 签名并经 Resource 自己的入口等待完成，不能绕过存储主人的收口。ResourceLifecycle 的规则、租约和纯状态仍由该模块拥有，Host 物理销毁只经限定口。未 await 的持久操作不宣称完成；同步内存发布的现役测试与实际调用方同步适配。过期窗口沿用现有持久化合同，重启不恢复旧进程租约。
6. 一条持续发布、失败或撤销的资源只有一个状态写主人。发布与丢弃/回收实际交错时，不得在已确认撤销后由迟到提交重新变成可读。复用现有身份和存储 CAS，不引入一般锁服务、恢复管理器或平行资源库。
7. SDK 公开增量通过 resource/core 与 api 的窄出口。composition 只装配 ScopedStorage 和 Workspace 消费口，不把资源存储布局、读取和清理状态机堆入 Runtime 大文件。

## 文件范围

允许生产修改：
- packages/sdk/src/resource/core/publish.ts、gc.ts、intake.ts、index.ts；可新增 stored-resource.ts，只负责已发布资源的存储记录、分块读写与清除。
- packages/sdk/src/resource/api/index.ts；packages/sdk/src/index.ts 仅必要公开类型转出。
- packages/sdk/src/composition/core/runtime.ts 仅 Resource 存储装配、Review await 和 collectResources 接线。
- packages/sdk/src/workspace/core/mutate.ts、checkpoint.ts 仅等待持久 Review 发布，不改目标操作、审批/指纹或权限策略。

允许测试修改：
- packages/sdk/test/resource-publish.test.ts、resource-gc.test.ts、resource-gc.live.test.ts、resource-lineage.live.test.ts、resource-intake.live.test.ts、workspace-mutate.live.test.ts、checkpoint-review.live.test.ts。
- 可新增 packages/sdk/test/review-resource-recovery.live.test.ts 与 packages/sdk/test/fixtures/review-resource-recovery-child.mjs，后者只通过已构建公开 SDK 使用自己的临时目录和子进程。

其他文件只读；若签名改变引出范围外实际调用方或错误码需要，先报告具体诊断，由主会话调整合同，不能放宽类型或产品断言。Main 维护 docs、独立验收和集成。仍用 Grok CLI / grok-4.6 / xhigh 单 writer；禁止子 agent、MCP、Git、发布、凭据访问及用户项目操作。

## 验收与验证

- 真实 Workspace Review 公布并读完后立即 SIGKILL，新 Runtime 按原 ref 得到完整原文、Session/检查点来源；磁盘仍处于原实际状态，恢复读零目标副作用。覆盖非空、空正文和跨块内容，不以字段存在或可解析代替内容一致性。
- 在实际持久发布提交上挂起/拒绝：公布待审与目标执行均为零，拒绝有明确错误；后续明确新操作可继续。不得通过正常 shutdown 或旁路读取来刷盘。
- 普通内存 stage/publish、未完成块、超限、Host 吸入、血缘与实际派生消费保持；跨 App 不能读回该资源。
- 真实撤销/回收成功后重建 Runtime 仍不能读原资源；存储销毁失败不能报告成功；有效租约阻止回收，不复活旧进程租约。
- 真实 Node 存储与公开 SDK 证明持久内容；单测验证实际异步交错与失败。Native 未改，不以 Node 代替父项真实 Tauri 验收。

命令：./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json；./node_modules/.bin/vitest run --configLoader native --config vitest.config.ts 后接上述允许测试及只读消费回归 pending.test.ts / effect-policy.test.ts / effect-dispatch-cancellation.live.test.ts。Main 独立运行 review-resource-restart-public.test.ts，并在接入后复验 Flyleaf Review 消费。通过当前必要检查即交回，不跑无关全量或改低层 Host。

## 当前完成结论

本切片完成等级为功能可用，已集成到原 Prologue 工作区：原精确引用在真实消费者读完 Review 后立即强杀，仍能在新 Runtime 分块读回完整原文和来源。存储提交挂起/拒绝时零审批、零目标执行；合法 EOF 和截短块错误明确；撤销与回收在途交错、实际销毁失败重试、租约和跨 App 隔离均通过。未修改 Host。

证据：SDK 12 个文件 164 项回归通过；Main resource-durability-public.test.ts 与 review-resource-restart-public.test.ts 共 15 项通过；原 SDK 构建、Flyleaf 37 文件 299 项 check 与构建通过。真实 Tauri 重启未运行，本结果不关闭 Flyleaf run-controls 父项。下一依赖见 [Effect/Pending 恢复合同](effect-pending-recovery.md)，新源码外发授权待确认。

## 第一候选独立验收后的收尾（2026-09-11）

首个 Grok 候选通过 SDK 构建与 144 项定向回归；Main 独立证明真实 SIGKILL 后完整 Review 可读，提交挂起/拒绝零审批与零命令，空/跨块内容、跨 App 隔离、存储撤销失败重试与租约回收成立。Main 另跑未改动的 patch-review.test.ts，11 项通过。尚未集成。

Main 在公开 SDK + 真实 Node Host 上复现以下四项，均在本合同原有读取/撤销语义内：

1. 正文长度恰为 65,536 字节时，读到 offset=byteLength 的合法末尾误报缺块；现役分块读的完成边界应返回空块且 done=true。
2. 实际持久分块被截短一字节后，首次返回 65,535 字节，随后返回 0 字节且 done=false。必须明确报存储不可读/需对账，不能进入不前进的读取循环或把缺字节当完整正文。
3. 发布提交尚未写入时 revoke 已成功；随后 Host 真正提交但扣住回执，让 SDK 无机会做迟到清理，新 Runtime 又能 inspect 原资源。撤销完成后不能依赖旧进程接收未来回执再清理。可以等待在途提交收口后再确认撤销，不能用早报成功加事后补偿冒充完成。
4. Host 吸入资源的 destroy 首次真实拒绝，revoke 返回失败；第二次 revoke 却成功且不再调用 destroy，Host 原正文仍可读。原因是可读表删除同时丢掉唯一销毁回调。撤销可立即阻止当前读，但销毁完成/失败/明确重试必须仍由同一资源主人管理，真实失败不能丢掉后续销毁所需的信息。

收尾只允许修改 resource/core/publish.ts、stored-resource.ts 与 resource-publish.test.ts、review-resource-recovery.live.test.ts 四个原合同范围内文件。修复资源发布/撤销协调和持久读取，不扩成通用恢复框架、不改 Host 或 Effect/Pending、不放宽独立断言。Main 维护验收文件及最终集成。

文件中的 Workspace 等待行为对应现役 applyPatch / runCommand / rewind；preparePatch 只产生补丁计划。此前接口段对 preparePatch 的点名按此现役调用链澄清，无需另造发布入口。

## 回收路径的共同清理边界（2026-09-11）

上一轮四项修正已通过 SDK 163 项定向回归和 Main 独立验收。Main 将同一个真实迟到提交场景用于 orphan 回收后，完整独立结果为 14 通过、1 失败：stage.publishDurable 的 Host commit 尚未写入时，discard 后 collectResources 已回报 purged；随后真实 commit 完成而回执仍扣住，新 Runtime 又能 inspect 原 55 字节资源。未集成。

调用链根因已确认：revoke 等待 inflightDurable，collect 的 purge 回调却直接销毁当时能找到的记录，没有经过相同的在途发布收口。两条入口对同一资源承诺的销毁完成边界不同。这里先补清合同再继续实现：资源主人统一保证所有成功清理入口都在在途发布和实际销毁收口之后返回；不能只保护 revoke，把 collect 留作第二条遗漏时序的路径。不增加一般锁服务、后台补偿或独立恢复账。

保留现有各入口的可见性语义：revoke 可立即阻止本进程读取，但失败后保留物理重试所需状态；collect 仍保留已有销毁失败与租约语义，失败不得报告 purged。普通 discard 仍只放弃暂存并标为 orphan，不伪称已经完成物理销毁。不得等候当前发布 Promise 自己而形成死锁，不得因解决回收而放宽此前四项验收。

这次允许修改仅 resource/core/publish.ts 与 test/review-resource-recovery.live.test.ts，均属于已授权的原 19 文件。只补同一场景的真实公开回归，可将既有迟到回执用例同时用于 revoke 与 collect。其他生产代码、测试、Host、Effect/Pending、Workspace 与公开签名只读。Main 的 acceptance 文件只读；最终重跑 15 项独立验收、相关 SDK 回归并核对范围，通过后才集成。
