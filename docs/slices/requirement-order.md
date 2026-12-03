# 需求执行顺序

2026-11-28 消费前置总瘦身切片：[Prologue 第 113-7 批全量松绑、权限收口与 CI 瘦身合同](slimming-batch-113.md)（状态 `done`：2026-11-30 上游收口，Work 换包清单见 [slimming-batch-113-work-swap.md](slimming-batch-113-work-swap.md)，换包所用具名提交待用户确认；**未更改下列任何 `[x]`/`[~]` 需求勾选状态**）。对应消费 App Molis Work 决定 70 第 `113-7` 批（上游完成全 29 模块 + 双 Rust Crates 松绑、窗口 A 剩余未上项、四大专项扩编与盲区补齐后，在消费侧执行**唯一一次 `vendor/prologue-sdk/` 换包**，免除第 `91-2` 批重复换包）：全量覆盖 `B-17`～`B-22`、`D-04`/`D-15`/`D-19`/`D-20`/`D-22`/`D-28`/`D-31`/`D-32`/`D-36`/`D-46`～`D-53`/`D-59`/`D-62`～`D-64`、全仓 163 项代码级松绑、四大专项扩编与盲区补齐——① **默认长期持久化授权、行为即授权与跨时间极薄回调收口**（`D-70-PERM`、`DEFAULT_APPROVAL_TTL_MS = Infinity`、持久化 `RememberedRules` 与双端 Host 授权状态、停删结轮 `releaseRun` 抹权与卸载清权，保留 `C-09` 手动撤权即停）、② **取消 `D-04` 原子原地升级、唯一 UUID 无版本与去运行时 Schema/Format 硬锁**（`D-70-UUID`）、③ **16 项过度分类与平行抽象收口**（`PS-01`～`PS-16` / `D-70-UNIFY`）、④ **同作用域跨能力默认有权（`via: "scope_default"`）与不干涉原则**（`XC-P01`～`XC-P28` / `D-70-XCAP`，含删 `freezeRules` 通配符禁令与 `default-deny` 及修复 Tauri `beforeDispatch` 首轮崩溃）及 **`BLIND-17`/`BLIND-19`**（`node-outbound.ts` 自动遵守环境代理/`NODE_EXTRA_CA_CERTS` 且严守 `C-04` SSRF、OpenAI 推理模型 `max_completion_tokens`/`reasoning_details`、Anthropic `budget_tokens` 与 `max_tokens` 协调、0 字节首包前断流标 `retryable: true`）——同步完成目录极简两层模型、`12 → 1` 权限门收口对接消费 App `UnifiedPermissionService`、**19 (+4 P1) 整文件 Zero Dead Code 清零（预计净减 11K–16K 生产行）**、**28 删 / 97+ TS + 3 Rust 改 / 108→~29 合并**与 `quality-ratchet`/`live-tree`/`quality.yml` 重构，同时零削弱守住 [`AGENTS.md`](../../AGENTS.md) §3.5.1 五条硬安全底线。本切片及同步修订的 [Harness 工程全景优化计划](harness-optimization-plan.md) 明确废止下方 2026-11-24 记录中的 A4 过激熔断器（`D-32`）、`acknowledge-inputs`（`A-01`/`D-53`）、`quality-ratchet` 机械行数锁与 `composition/core` 40 文件 / 13,500 行机械硬锁（`D-59`），将 `PS-01`～`PS-16`、`D-46`～`D-53`/`D-62`～`D-64`（含 `ToolRegistry`、可选 `rootRef`、单表 `MemoryRecord`、`invokeAll` 并行波、`probeModel` 脱钩预算）、`XC-P01`～`XC-P28` 与 `BLIND-17`/`BLIND-19` 统一收归 **`113-7`（窗口 A 唯一换包）**，窗口 B（对接消费 App 第 `62-0` 批）仅保留 `113-7` 之后的纯增量新特性，并将窗口 C 校准为 `D-28`（缺 OS 沙箱诚实标注＋用户知情自愿放行、断网零代理、联网 CONNECT 隧道＋开发包源预设＋兼容本机 VPN/Fake-IP）。

2026-11-24 进度同步：[Harness 工程全景优化计划](harness-optimization-plan.md)（状态 `in-progress`；原 [`subagent-user-input.md`](subagent-user-input.md) 已于 2026-11-20 结项为 `工程通过`，**未更改下列任何 `[x]`/`[~]` 需求勾选状态**）。**窗口 A/B 缓存、观测与只读分叉子集已于 PR #142、#143 及合并后审计修复落地**：KV-Cache 前缀指纹去 `history.length` 并补 `toolsFingerprint`/`compactionEpoch`/`microCompactionCutKey`（含 `singleShotCacheFingerprint` Two-Zone 对齐）、`attachHere` 永久锚定开场附件、Anthropic ≤4 断点与 `MODEL_OUTPUT_TRUNCATED` + `repairArguments`、`cacheRead`/`cacheWrite` 记账、OpenAI opt-in `includeUsage`、Two-Zone `system`（含 `dynamicInstructions`、`history: "session"` 保留本轮 Static/Dynamic `system`、`heldStepNote` 迁入动态区）、确定性 JSON 键序与 `dynamicTools` 排序、静态 `acknowledge-inputs` `todo` schema、阶梯微压缩（`stepTurns` 默认 4）+ `imageRef` 过期 + `visibleTokens` 测 `sentHistory`、`AuthenticatedEnvelopes` 1024 LRU、`ModelRequestObserved` 标量观测字段（`ttftMs`/`durationMs`/`httpStatus`/`prefixHash`/`toolsHash`/`promptIncludesCache`）与只读 `Cache-Safe Fork`（含 `subagents.continue` 锁定）。**其余窗口 A/B/C 子项仍处 `planned`**（已由上方 2026-11-28 切片校准：删 A4 过激熔断器、删机械行数锁与 `composition/core` 40 文件硬锁、将 `PS-01`～`PS-16` / `D-46`～`D-53` / `D-62`～`D-64` / `XC-P01`～`XC-P28` / `BLIND-17` & `BLIND-19` 统一并入 `113-7`、校准窗口 C 为 `D-28`）：窗口 A 剩余（A1 4 大红队 P0 暗伤 + HTTP 400 `providerReason` + 3 处 `kernel/redact` + `BLIND-17`/`BLIND-19`、A2 非缓存协议项、A3 `edit` `$` 与 `session/core/run.ts` 流式追加写热路径、控制/钩子/Tauri 真实缺陷与 `113-7` 全量松绑/扩编收敛，并入消费 App 第 `113-7` 批唯一换包）；窗口 B 剩余（仅保留 `113-7` 之后纯增量新特性：`openai-responses` + DeepSeek `reasoning_content`、Anthropic `defer_loading`、`apply_patch`、持久压缩检查点 + Clean Handoff + 会话树、`SKILL.md` Frontmatter、`FrozenCharacter.model` 路由、4 零触发 Hook 补齐，对接 Molis Work 第 `62-0` 批）；窗口 C（macOS Seatbelt + Linux Bubblewrap/`seccomp` OS 沙箱与缺沙箱知情放行 + 断网零代理 / 联网 CONNECT 域控隧道 + Tauri `"hook"` 独立通道与背压，对接 Molis Work 第 65 批）。全部落点严格落在既有 29 模块与原生 crate 内，剩余窗口开工前单独切 `active` 短合同再实现。

2026-11-07 用户要求先提交现有 Memory V0 成果，将未完成事项转入 backlog，停止本轮继续实现与测量。[暖读组合](memory-strategy.md#受限暖读复用与只读授权输入合同2026-11-07用户批准本地实现)仅完成本地实现、定向工程验证与独审；第 15 段不标完成。跨仓剩余交付由 Molis Work `specs/BACKLOG.md` 的 BL-1054～BL-1060 统一承接：SDK 正式采用、原性能门、真实质量/成本、原生 CI、后续跨主人动线、最终产品/本人验收和历史执行事故核清。本次只授权双仓本地提交，不恢复推送、换包、Full、付费或真实 Home 操作；此处不另开待办清单。

2026-10-25 MEM-40 的[离线恢复只读 inspection](memory-strategy.md#mem-40-离线恢复的只读-inspection)与[目标维护装配](memory-strategy.md#mem-40-目标维护装配)完成本地定向工程验证：专用 Node 入口只接现有 owner，不启动普通 Runtime 恢复，固定 Session 原决定与同步当前屏障；原采用清理预览也走纯读入口，未决候选沿同 decoder 阻断采用完成。无全局 registry 导出或第二账本。完整 quality、独立审查与 Molis 全主人接入尚未完成，Memory P0 状态不变。 2026-11-30（113-7 `HP-32`）：这两个 Node 离线入口已删除，中断的会话删除与记忆删除改由 Runtime 自己的 `sessions.purge` / `memory.purge` 重试收口，见 [errors-exports 换包清单](slimming-batch-113-work-swap/errors-exports.md)。

2026-10-24 M1 采用消费前置按[无正文清理预览](memory-strategy.md#m1-离线采用的无正文清理预览)继续：在已知且获准 scope 中有界发现原 Session missing/purged 的固定 ref、版本与身份，用户确认后仍走现 delete-only 主人；不开放管理正文、不自动清理、不新增存储格式。SDK 定向与其余 Memory 共 42 文件 734 项通过；quality 唯一名称快照遗漏按现生成方式补齐并复核，其余既有有效结果保留，剩余 clean consumer / Rust 与独立安装类型、真实磁盘闭环通过，分次证据及首败见短合同；待独立交付，不据此推进 Memory P0 或 Molis 采用完成。依赖 Session 恢复已由 #98 合入 main `88a89637`，本次无正文发现是另片交付。

2026-10-24 Memory P0 的 Session 消费前置按[永久清除的原决定恢复](memory-strategy.md#session-永久清除的原决定恢复)补齐：原 Session 主人在同 key 保存无正文永久结束决定及完成回执，Runtime 窄口可按原预览重启续清；旧句柄不得覆盖终止事实。Memory 同时核 canonical before，保留归档管理读、拒绝永久结束后的正文读取，删除仍可清理。第 3 段 Session 生命周期因新增消费故障完成门退回 `[~]`；第 15 段 Memory P0 仍未完成。SDK 最终完整 quality（70 文件 718 项）、Memory 回归（43 文件 742 项）、真实 Node 故障恢复及独立干净包验证通过，公开快照已按实际接口更新，待分片交付；Molis 业务状态、Index 与 ledger 清理另片完成，无 marker 的旧 SDK 条目合法发现仍是 M1 未闭合项，不能以本片替代消费采用验收，不新增队列或状态账。

2026-10-23 Memory 形成消费前置按[固定替换与保守提示](memory-strategy.md#s2形成候选的固定替换与保守提示)实施：沿现提取槽和候选写主人持久固定 replacement、只收窄 task 与独立 suggestedBasis；shape 5 拒旧 writer 降写，不增加循环、context API 或正文账。真实 Node 23 项、相关 193 项、旧包拒写、完整 quality 和干净安装工程验证通过，待合并；消费验收未完成，不推进 Memory P0 整体完成。

2026-10-23 来源消费前置按[混合补充的本人原件](input-queue.md#混合补充的本人原件)实施：复用输入身份/时间/加密记录，外层 app 可带有界 person 原件，含原件的窄格式封套防止旧读改写丢字段；不新建来源账、不接 Memory formation；真实 Node/HTTP/进程强杀、上一版包拒绝原件降写、完整 quality 和干净安装工程验证通过，待合并交付，不代消费 App 或用户验收。

2026-10-23 Memory 消费前置按[候选正式创建地址](memory-strategy.md#候选正式创建地址)修复合法长项目 owner 的接受/晋升阻塞：保留可表示的历史地址，创建与取消对账共用现正式 append 短寻址及完整身份核验，不改公开格式或 Host 上限；真实 Node、上一版包旧地址恢复、完整 quality 与干净安装工程验证通过，待合并，不推进 Memory P0 整体完成。

2026-10-23 Memory 消费前置按[过期条目的管理停用](memory-strategy.md#过期条目的管理停用)收束：现 pause/disable 在管理用途沿原授权与 CAS 减少可用性，期限不变；恢复和普通改写不获得到期豁免。本刀不增加公开动作或格式，不推进 Memory P0 整体完成；真实 Node、完整 quality 与干净安装工程验证已通过，待合并交付。

2026-10-23 Memory 来源前置沿现 [输入定位合同](input-queue.md#按输入身份定位原件) 补 `Session.locateInput`：只公开已有 InputBook 的当前定位，不加来源表或历史扫描；真实 Node/HTTP、完整 quality 与独立安装包工程验证通过，待合并交付，不改变 Memory P0 完成门。

2026-10-23 Memory 来源消费前置沿现有[输入队列原身份与时间合同](input-queue.md#原输入身份与接收时间)补齐 `acceptedAtMs`：带入新 Run、取消回队、重启和输入记录裁剪不改原接收时间；模型对子任务的转向保留 peer 来源。此刀不新建来源账、不推进提炼或消费 App 验收；真实 Node/进程/独立安装包与完整 quality 工程验证通过，待合并交付。

2026-10-23 Memory 首期沿第 15 段继续：分类授权、业务 key、管理分页、停用/恢复、候选自身期限及写前内容检查已进入主线；[有界异步召回](memory-strategy.md#s3-a跨范围有界召回独立交付)跨范围共享检索预算，失败不注入部分结果。[最终包装预算和派发回执](memory-strategy.md#s3-bcontext-的记忆关联与实际包装计数)已独立交付；[可信来源候选首片](memory-strategy.md#s2-首片可信来源候选与可恢复提议)工程门、干净包和旧格式拒写验证通过。来源永久撤回后的未决提交对账、策略组合与消费 App 接入仍按同一合同接续。[Run 可信适用事实](memory-strategy.md#s3run-的可信适用事实) 沿同一项补齐 App 事实到真实 Run 与子任务的冻结接线。消费实际长 owner 写入阻塞按 [append 地址合同](memory-strategy.md#正式-append-的有界幂等地址) 单独收口。全部 P0 完成门仍保留；不因 Molis 配置采用片合并而标记整项完成。

2026-10-22 用户批准 Molis Work 记忆策略首期：先并行冻结合同与质量基线，再按依赖实现；消费前置合同为 [记忆策略](memory-strategy.md)。第 15 段写入与召回、提炼因增加分类矩阵、统一写门、持久候选形成、异步 token 召回和最终回执完成门退回 `[~]`。本项复用现有 memory / Context / Host，不开启 P1 历史正文搬迁；与既有控制/任务图工作按文件主人隔离，公共事件/装配/公开快照由统筹串行集成。此处只登记已授权范围，不表示代码已实现或新策略已通过验收；下方旧统计是当时基线。

2026-10-02 用户指定维护项：[Runtime 质量修复与职责收敛](runtime-quality-repair.md) 已完成本轮涉及路径的内部完整验收。六项已复现 P1、费用/墙钟预算及跨进程 CAS 已修复，能力/装配边界收窄，Rust 文件修改与进程生命周期分开，Chrome 真实目标导航通过。类型、构建、独立安装包公开入口与 Native 97 项通过；SDK 末次全量 3657/3658 通过，真实 MiniMax 接管未触发的 1 项单独复验通过，随机性如实留在合同。不宣称完整桌面 App 已验收；未经授权未提交或发布，不推进新的产品场景。

当前 Coding 消费前置修复：[命令回执与工具结果状态](command-receipt-consumption.md)。Molis Work 需从原 SDK 账读取持久命令结果，修复此缺口后回到消费 App；不推进其余场景。实现与验证进行中。

2026-10-09 用户决定的消费 App 前置（Molis Work「输入回执」）：[控制](../product/requirements/engines/agent/control.md) 新增「输入回执」必须项，持久排队由应有升为必须，控制项退回 `[~]`。分四刀串行，第一刀 [补充有身份、读到有回执](steer-receipts.md) 已完成（2026-10-11，SDK 侧）；第二刀 [会话级持久排队](input-queue.md) 进行中（分支 `feature/input-receipts-s2`，2026-10-12）；第三刀 [处理说明与有界提醒](input-handling.md) 进行中（分支 `feature/input-receipts-s3`，2026-10-12）；第四刀 [任务图、待办与问题引用输入](input-board-refs.md) 工程通过（分支 `feature/input-receipts-s4`，基于 P2a，2026-10-13）。它与上一条命令回执修复不改同一批文件。不推进其余场景。

2026-09-20 文件工具的消费前置修复见 [model-facing-gaps.md 的复验合同](model-facing-gaps.md#消费-app-复验文件工具返回的是执行结果)：目录说明与实际写入语义统一，成功观察携带本次等待期间收到的批准事实，策略放行不冒充逐次批准。真实 MiniMax 首次复测仍误读缺失的批准信息，反例保留；最终同条件指定任务已完成一次批准后的写入、读回、回退续聊及重启保留，详见原复验合同。不将该路径通过当整体 Coding 质量完成。

2026-09-20 Molis Coding MCP 消费修复遵循[资源与提示合同](../product/requirements/modules/mcp/resources.md)：Agent 资料工具按冻结连接范围隔离；HTTP/stdio 接纳只有 resources 的服务；空目录只说明当前范围，没有宣称全局断连。真实 Node Host 与 MiniMax 正式入口已有短资料读取及显式空范围证据。SDK 消费修复不推进其他场景；长资料沿原 read-mcp-resource + ResourceStore 补齐当前执行器固定引用分页；真实 stdio 检查同时发现并修复 Node 多字节解码与交互累计输出截断。MiniMax 首次正式读取 68,529 字节、三页、单次服务请求，尾部规则正确，但模型额外编造案例数量与资料断裂；已改进完整行分页，最终 MiniMax 同条件复核准确读到末尾、报告 260 条与尾部规则，零额外服务请求；Molis 四项门禁零新增失败。另一轮旧引用明确拒绝且未静默重读，重启保留正文/结果/草稿，Molis 已在其原 Host 索引保存新轮次的显示观察时间并实测重启保持；SDK 事件时间合同未改，旧记录不回填。不能把资料路径证据扩大成整体 Coding 质量已达标。

2026-09-16 固定资料消费复查发现pack data标记在线路丢失，已按[原固定文本合同](agent-text-materials.md)修复Context表示与实际预算，6路径精确集成。类型/构建及54定向通过，完整测试环境缺材料和浏览器时序失败已单独复验42项通过；独立安装后真实Node/HTTPS含双轮、BOM/CRLF、原资源重建及零出网拒绝通过。模型现在得到明确资料来源包装；消费 App原生消费继续，不推进新场景。

2026-09-16 消费 App资源用量缺陷已按[用量收口](usage-settlement.md)修复并精确集成6路径。用户要求不使用Grok，当前Codex直接完成：同call快照归并、单次Run采用reported、原记账后的usage-recorded先于终态、备选预算复查。完整258文件3204项、类型与构建通过；独立安装SDK的16条真实Node/HTTPS消费验证并发、预算、取消/断流/拒答及重建回放零重计。消费 App展示仍待消费切片，不把SDK结果当成桌面完成。

2026-09-16 消费 App V0.1固定选区消费前置：[Agent固定文本资料](agent-text-materials.md) 已精确集成8路径。原Resource/Context/Agent链路接精确textResources挂载，必需资料、逐字原文、每轮失效检查和原预算共同生效；同步冻结只在freezeStart校验一次。完整257文件3190项通过，末次BOM修正后61项定向/type/build通过，最终干净包14条Node/HTTPS消费通过。真实Tauri选区由消费 App继续验收；不扩大一般@路径应有项，不推进其他SDK场景。

2026-09-16 [AskUser](ask-user.md) 与 [Effect 待审关闭](effect-wait-shutdown.md) 已串行收口并精确集成21路径。普通提问独立 recheckInput、原 Pending 持久答案/等待、真实 awaiting-input 和取消/期限；拒绝或缺失复核零执行，真实 Effect 复核不再收到伪造授权。原 Effect 等待接 Run signal，批准后尚未派出的写入复核取消标志；问答取消/期限的存储失败交回错误且不伪造终态。完整 SDK 255文件3168项及类型/build通过，最终 npm pack 干净安装12条消费者全部通过：真实 Node/TLS 问答、关闭/停止/拒绝/允许、批准停止交错、原审查重建和零重放。正式SDK构建通过；消费 App两条实际SDK/Node Artifact保留重建消费通过，adapter原终态投影修正在其合同收口。随后 消费 App 普通问题重启消费暴露的只读查询缺口已补 `PendingLedger.read(ref)` 并精确集成5路径；完整256文件3176项、typecheck/build及干净安装后的真实Node双进程/故障边界验证通过，原问题可读但终态不装回可回答集合。真实Tauri问答与关闭仍由消费 App验收，不推进其他新场景。

2026-09-16 新增现役消费回归：[真实打断、熔断与未知副作用收口](agent-control-settlement.md)。主会话已独立复现真实 HTTPS interrupt 误取消、熔断 Run 不结束、真实命令未知后重复执行；原控制/熔断完成门退回复验，不推进新场景。

2026-09-16 控制终态、[子摘要冻结继承](subagent-compaction-inheritance.md)、[权限快照并发保存](policy-snapshot-concurrency.md)、[父子/孙任务未知停止和目录占用](subagent-uncertain-effects.md) 已修复并正式集成58路径。完整类型/build、19文件200项定向检查、完整 SDK 3114项通过/20项跳过/无类型错误；独立打包安装后的10条真实 Node/HTTPS 消费全部通过，包括重启、假证明拒绝、有效回执核销后继续和后台孙任务。后代遍历归原登记表，已修 Context 类型反向依赖且未放宽结构规则。Grok 两次中止后主会话完成收口，没有活跃 SDK writer。正式 SDK 构建通过，消费 App 新终态/本轮未知恢复25路径已联合集成，正式535项检查及构建通过；本轮新增行为的真实 Tauri 联合验收未跑，不扩大其他场景完成标记。UI 的 AskUser 可按已有合同从当前正式基线开始隔离实现，不再等待此修复。

2026-09-16 消费 App V0.1 全面复查消费前置：[SDK 公开消费与检查基线](sdk-consumer-checks.md) 已随上述58路径正式集成。原41条类型诊断、4项测试失败已核对现行合同修复，补已有公共类型出口并移除仅以文档词句推断完成的测试。执行语义修复各自归上述合同，不翻其他场景完成标记。

2026-09-16 消费 App 8192 实际已生效，新的消费阻塞是合法空选择被拒；按 [空选择合同](compaction-empty-selection.md) 补齐现役压缩语义，已正式集成5路径、79项回归/SDK构建/Main4项通过；消费 App真实M3消费已通过，空选择后继续完成测试/README及限定四文件Git交付；正式消费 App已集成并通过536项/build。过程中的偶发模型失败保留说明，不扩大SDK场景范围。

2026-09-15 消费 App 消费前置 [续聊执行事实](session-tool-history.md) 与 [原生思考续接](model-native-continuation.md) 已正式集成32路径，SDK构建、独立8项、真实Node Host恢复及消费 App消费24项/build通过。真实Tauri/M3已验证跨Run事实、Adaptive设置与原生工具续接；此前摘要上限阻塞已由消费侧独立预算配置处理，后续空选择前置按上条完成；真实编码已交付，不推进新的SDK场景项。

2026-09-13 消费 App 多 writer 的消费前置 [子任务独立目录](subagent-workspaces.md) 已实现、集成并验收：显式冻结授权集合/档位、精确根版本、执行前观察、同根并发拒绝与来源恢复。77 项子任务回归、20 项独立真实 Node Host 验收及正式 SDK 构建通过；故意错根/跳过观察均能被检出。消费 App 的 Git/Tauri/Writers 整合仍待完成，不推进 Prologue 后续场景。

2026-09-13 消费 App 真实 Tauri 父汇总截断已按 [Tauri 流完成合同](tauri-stream-completion.md) 修复、集成并验收 5 个文件；公开 Port 不变，SDK 与原生 crate 配套构建。正式 SDK 构建及 5 项独立验收、候选 20 项 SDK/11 项原生传输测试通过；真实父子完整正文、零迟到帧及重启零重放通过。消费端经两次明确父侧纠正得到正确完整终稿，旧报告和 Needs work 备注保留；不宣称模型首轮稳定正确。扩大 SDK 回归的 4 项失败与未改基线相同，均如实保留。不推进新场景。


2026-09-13 消费 App Git 消费前置 [Skill 有效工具目录](skill-contributed-tools.md) 已验收集成：60 项定向测试、构建及生产 adapter + 真实 Native Git 独立验收通过；原 invoke-skill 可使用本 Run 已装配的贡献工具，角色收紧与 Session 隔离保持。recipe ask/直接 Run.cancel 等待 pending 的既有缺口明确留在合同，未宣称修复。真实 Provider 完整 Git 交付继续由 消费 App 父项验收，不推进新场景。

2026-09-12 消费 App Git 消费前置 [Session 场景包绑定](session-pack-bindings.md) 已验收集成：原会话重新绑定、执行器归属与每 Run 冻结通过；正式 SDK 构建、76 项定向测试、公共编译产物和真实 Node 双进程原会话重开通过。扩大回归的两项既有失败已对照旧快照确认；消费 App 桌面/真实模型仍由父项验收，不推进新场景。

2026-09-12 consumer app Skill/MCP prerequisite [literal tool-name prefix policy](tool-policy-prefix.md) accepted and integrated: 65 regression tests, real Node approval/dispatch and Run snapshot restart passed; policy priority and execution boundaries unchanged. Consumer app wiring and Native coexistence continue under its current item; no new scenario is opened.

2026-09-12 消费 App MCP 消费前置 [模型工具名往返](mcp-model-wire.md) 已验收集成：内置双协议合法名称、规范身份往返、真实双 stdio 调用、非法名称零执行及重启文本续聊通过 Main 独立检查；公共失败码可落盘回放，原 SDK 构建通过。真实 Provider 与 消费 App 产品完成门仍由父项验证，不推进新场景。

2026-09-11 消费 App 连续摘要回归已按 [原文保留合同](compaction-retention.md) 验收：当前用户原话、纠正、真实来源及已提交摘录由 Prologue 保留。正式 SDK 重建、10 项独立运行时验收，候选 86 项回归及 消费 App 原仓 318 项 check/build、真实 Tauri 四次压缩后六事实与任务边界通过。压缩项恢复完成；完整 SDK typecheck 的 14 条既有测试诊断及旧未定因故障仍保留，不推进新场景。

2026-09-11 [Effect/Pending 恢复](effect-pending-recovery.md) 已验收集成，含完整原 Review 可读性及已取消/过期状态的只读查询。SDK 384 项通过、1 项未配置 Provider 跳过，Main 46 项真实 Node/强杀/消费验收、原 SDK 重建及 消费 App 299 项 check/build 通过。Run、完整 Review Resource 与 Effect/Pending 三项 SDK 前置已完成；消费 App 的可见恢复、真实 Tauri 重启及摘要质量仍由其父项继续处理，不推进其他场景。


2026-09-11 消费 App 检查点目录归属与完整审查前置均已按 [归属合同](checkpoint-ownership.md) 和 [回退审查合同](checkpoint-review.md) 验收集成。公开 SDK 的完整正文、根/Session/逐路径权限、预览批准绑定与后来收紧的拒绝均通过真实磁盘验证；默认 Tauri IPC、Native 回归及 SDK/Host 构建通过。可见 消费 App 回退界面、未知/未完成执行跨进程恢复与摘要事实质量仍待父项完成，不推进新场景。

2026-09-10 真实 消费 App 长任务发现的工具批次压缩配对缺陷已按 [现役压缩合同](control-compaction.md) 修复并集成：104 项 SDK 定向回归、18 项独立消费验收、原 SDK 重建及 消费 App 281 项标准 check/build 通过。真实 Tauri 新包已通过 MiniMax-M3 摘要后修改/验证与六条资料约束保留；原 400 未再出现。消费 App 其余命令/控制路径已有双尺寸部分证据，剩余窄窗口门由其父合同继续管理。不推进新场景。

2026-09-10 consumer app command timeout ordering regression is repaired and integrated under [command-timeout-order.md](command-timeout-order.md): 18 focused tests, synchronous receipt/evidence snapshots at real default 30-second tool-result and terminal events, and all 6 consumer app adapter real-command cases passed. Original SDK rebuilt successfully; Native UI remains pending Mac unlock. No new scenario is closed.

2026-09-10 consumer app control/compaction regression is repaired and integrated under [control-compaction.md](control-compaction.md): 96 focused tests and 9 independent public SDK cases passed, including pause during compaction, same-Run resume, FIFO steering, cancellation, invalid summaries and per-Run isolation. Actual child/grandchild cancellation regressions also passed. Consumer app control UI and real summary quality remain pending. No new scenario is closed.

2026-09-10 consumer app command runtime correction is integrated: complete review, per-invocation identity, cancellation propagation and bounded output passed independent public SDK, real Node/Native and Tauri IPC checks. See [command-control.md](command-control.md). Consumer app command UI and real-model desktop consumption remain pending; pause, compaction and checkpoint recovery are later serial parts of the same Work Item. No new scenario is closed.

2026-09-10 消费 App 补丁审查消费回归已完成：完整预览、文件存在性/空正文、审批期限与 Tauri 租约前置均已集成。最终真实 Tauri + MiniMax-M3 在双尺寸窗口通过批准逐字落盘、拒绝/取消、外部基线冲突、空文件创建/清空及 Files 自动刷新。SDK、真实 Node/Rust 磁盘、双进程租约与命令/ACL 证据见 [补充合同](patch-review.md)；本次仅关闭消费回归，不推进新场景。


2026-09-10 人工审批不计入工具执行超时的回归修正已完成：74 项相关回归、独立 Node 实际写入及真实 Tauri 超过 60 秒审阅通过；最终租约版本的原生批准与拒绝也已验收。


2026-09-10 消费回归：[原生凭据到模型网络](host-credential-network.md) 在 消费 App 真桌面发现版本前缀被错误注入认证头；网络放行项补验收完成：独立真实钥匙串、34 项 Native Host 测试、原仓三项回归及 消费 App 保存凭据下的真实 Provider 读取均通过，不推进新的场景项。

> **这是全量需求的标准执行顺序，也是唯一的开发队列。**
> 每一项对应 `docs/product/requirements/` 里一份分册，并**预先指定了落点包**。
> **做什么、算不算做完，只看该分册自己的「怎样才算这块可用」**，本文不复述完成门。
> 128 个功能分册 + 1 项迁移约束 + 9 个场景验收，分成**主干**和**扩展**两部分。

## 怎么用

- **勾选状态**
  - `[ ]` 未开始。
  - `[~]` 有验证级实现，或前提已被后面段推翻，需要重新验收。剩什么看该分册。
  - `[x]` 完成：按该分册的「怎样才算这块可用」验收过，真实 Host 上跑过证据，并留下了 live 测试。
- **顺序**：
  - **主干不跳段。** 段与段、段内从上往下都是依赖；前面没有的后面做不了。
  - **扩展按真实消费者选，不按 11→22 自动铺开。** 选中的那一段内部仍从上往下。要提前插入或改段序，改本文并写明理由。
- **主干优先**：先把主干十段推完，那时读改代码加跑命令的闭环成立。主干没推完，不要开扩展段。
- **开工一项**：
  1. 读该项的需求分册，特别是「怎样才算这块可用」。
  2. 代码只能落在本项标注的落点包里。落点不对就是设计没想清楚，先想清楚再写。
  3. 按 [`AGENTS.md`](../../AGENTS.md) §4 写一份切片合同，再动手。
- **一次一项**，或一段之内确实咬合的几项。跨段合并要写明理由。
- **应有 / 以后**：分册里标了这两档的条目不在该项的完成门内。旧代码里做过的这两档也一样，不顺手做进来。
- **场景验收**：`✅` 行不是新功能，**也不新增包**，但它**同样有勾选框**——没有状态位就看不出验没验过。它按**该场景分册**的「怎样验收」跑一次真实闭环，可以薄于同段里每一项都 `[x]`（例如「只调模型」第一刀不要求模型目录）。同段未勾完的项仍要继续做。场景分册要的那几项若还没真成立，就不要勾 `✅`。
- **改顺序**：发现依赖判断错了，改本文并写明理由；不要私下换着做。

产品最终结果、主线和工程边界见 [`GOAL.md`](../../GOAL.md)。

## 落点：终态分包

`packages/sdk/src/` 下的模块是一个**封闭集合，29 个，不可增删改名**。清单和各自唯一职责见 [`packages/sdk/src/README.md`](../../packages/sdk/src/README.md)，那份清单按需求父分册 1:1 推出来，不是按旧实现。

规则：

1. 队列每一项都预先标了 `→ 落点包`。**代码只能落在那里。**
2. 想不出落点，或觉得需要第 30 个模块，说明这一项的职责没想清楚——停下来先想，不要新建目录。真的需要改终态清单，先改 `architecture.md` 和需求分册，再改清单和守护测试。
3. 未开工的模块目录里只有一份 README。**目录存在不是开工理由**，什么时候做由本队列决定。
4. 模块内只有 `core/`、`api/`、`plugin/` 三个落点，只建真的有内容的那几个，不留占位文件和空目录。
5. 场景层不占包。纵向场景只组合横向能力，不拥有实现。
6. 以上由 `packages/sdk/test/live-tree.test.ts` 守住，不靠人记得。

## 已完成的项什么时候会被推翻

后面的段一定会碰到前面的项。分两种，处理方式不同：

**一、设计好的扩展点——`[x]` 不受影响，加个 case 就行。**
分册已经写明后面会长东西的地方：`session/run.md` 的「不认识的事件种类发 unknown」、`runtime/capability.md` 的能力登记、`agent/loop.md` 的「没有 Character 也能跑」、`context/pack.md` 的「压缩产出新包时整包替换」、`effect-policy/chain.md` 用「见 rules / 见 pending」引用下游。这些是正交规则提前吸收掉的，不用回头重验。

**二、完成门带前提——前提被推翻就必须重新验收。**
凡是「链路 owner 先做、真实下游后做」的项，第一次只能合成验一次。队列里这些项已经在备注里标了 `**前提：...**` 和哪一段回来复验。规则：

1. **`[x]` 的含义是「在当次前提下按完成门验收过」**，不是永久封板。
2. **`[x]` 可以退回 `[~]`。** 后面段推翻了前提，就把前面那项改回 `[~]` 并写一行原因，跟着这一刀一起重验。不加第四种状态。
3. **回归防线是 live 测试，不是文档。** 每个 `[x]` 必须留下 live 测试；后面段破了前面的前提，测试会红。文档管不住，测试管得住。
4. **改别人 owner 的项 = 先改那份分册。** 不在自己这一刀里悄悄改前面的语义：先改 owner 分册和它的完成门，把受影响项在队列里退回 `[~]`，再动代码。
5. **每段收尾**（不是每项）跑一次全量 live 测试，并检查本段有没有推翻前面标了前提的项。段是自然检查点，比每项都查便宜。

---

# 主干

做完这十段，Prologue 就有一条完整的执行主链：安全调模型 → 授权项目 → Agent 读代码 → 提出修改 → 人批准 → 改真实文件 → 跑检查命令 → 回到同一个 Run 给结论。

**主链跑得通**——六个里程碑在真实 Provider、真实磁盘、真实进程上验过。但**队列上的勾按严判据重算过了**。

这一轮按 [`docs/function-reivew`](../function-reivew/) 对照补进 42 项（主干 10、扩展 32），并把 50 项从 `[x]` 退回 `[~]`；那 50 项此后逐项补齐并重新验收，补了什么写在各自条目里。当前队列实际勾选统计：**148 项里 142 项 `[x]`、6 项 `[~]`**（页首记录了后续因消费前置与新完成门退回 `[~]` 的项，含 Session 永久清除恢复、Agent 循环/控制、Memory 写入与召回/提炼等）。压缩真实消费回归已重新验收，见页首。

判据改严了，写在这里免得下次又松回去：

> **分册的「还缺什么」里只要有一条 `必须`，这一项就不算完成。**

以前用的是「缺口只有推翻了当初那道完成门才算数」。那条太松——**那些门是范围小的时候写的,一道没覆盖到别人已有能力的门,是门写得不够,不是我们做到了**。目标是最好的 harness、别人有的我们都得有,就不能拿弱门盖章。

`[~]` 不是「坏了」。它的定义本来就是「有验证级实现,或前提已被推翻,需要重新验收」——主链照常跑,但按分册**现在**这份完成门,这一项还差东西。`code-completeness.md` 早就写过这个差距：内存库当完成、闭集有名无执行器、传输和桌面全链路没接上。

「主干没推完，不要开扩展段」**按依赖读，不按段号读**：§6.10 是「从上往下找第一个没完成的」，补进来的每一项都在依赖上该在的段里。落点判断、退回名单、以及**为什么 git 一类的编码能力不进横向模块**，见 [`placement.md`](../function-reivew/placement.md)。

## 第 1 段 · Host 地基

电脑上的真值。全部功能都压在这一段上，缺一项后面都是假的。整段落点 `host/`，原生侧在 `crates/`。

- [x] [Host 握手](../product/requirements/modules/host/handshake.md) → `host/` — 能力四态诚实声明；协议 major 对不上或缺 App 要的能力则创建失败且后续命令为零。**桌面命令层已验**（真实 Tauri 插件 + ACL）。多窗口锁那条「应有」由租约 + 排队覆盖（2026-09-30），握手不另加能力项
- [x] [时间](../product/requirements/modules/host/clock.md) → `host/` — 真实单调钟 + `readClock` Port + 虚拟钟可拨快；「拨快使等待过期」由第 6 段真验；「领域不直取系统时钟」由守护测试守住。**桌面命令层已验**
- [x] [密钥库](../product/requirements/modules/host/secrets.md) → `host/` — 只进不出；一次性许可用过即废、过期作废；状态五态；写入串行。**桌面命令层已验**（回执里无明文）。**三条缺口已补齐**：① **按引用替换与毁钥删除**：CAS 版本对不上则一个字节都不换；销毁要 Host 明说 `destroyed`。顺带修掉一个真 bug——原来「空字节清除」是**空操作**：它 mint 一个新引用、删一个不存在的 id、回 `missing`，**原来那把钥匙一点没动**，而测试只断言返回值所以一直假绿；发号器按 `size` 算，删一把之后新 id 会盖掉活着的那把。② **刷新单飞**：JS 侧读—校验—写中间没有 await，单线程下结构上就不会交错；我先加的排队器经变异测试证明**删掉测试照样绿**，按 §6.1 删了，真正的锁在 Rust 那侧。③ **敏感正文未发布台**：暂存**落盘即密文、每份一把密钥**，销毁先废密钥再删文件，撤销与回收都真的去销毁。证据：`host-secrets*.test.ts` 17 条 + `resource-intake.live.test.ts` 10 条，**关键四条各做过变异测试**（去掉 CAS、飞行中回表查、不加密、revoke 不销毁，都能让对应那条变红）。
- [x] [网络放行](../product/requirements/modules/host/network.md) → `host/` — 默认拒绝；通道分类；地址闸拒私网/明文/回环；**关掉自动重定向改手动每跳复核 + 核密钥来源**。**web 通道已验**：只放行 model 时同一地址走 web 被拒、走 model 过闸。**缺口已补：出网前把地址解析一遍，逐个核**——名字是公网、A 记录指进 `169.254.169.254` 这种挡得住；多个地址有一个在私网就整次拒，不挑一个公网的连；解析失败与空清单都是明确拒绝；每一跳重定向都重新解析。解析器做成可换接线，所以这条判据不随环境时绿时红。**踩到并记下一条**：`198.18.0.0/15` 故意不拒——常见 VPN 拿它当 fake-IP 段，加上去会让本机 `api.minimaxi.com` 解析成 `198.18.0.58` 而**所有真实 Provider 调用当场全挂**。**`web` 通道现在有出网路径了**（第 7 段的 `fetch-page` 走的就是它），但那条路**只在内存 Host 上验过**，真网上一次没抓过——本册完成门要的三条都是拒绝路径（未放行时为零、只放行 model 时网页仍被拒、重定向私网失败），不含一次成功抓取，所以那笔证据是 `fetch-page` 自己的，归第 16 段研究。**前提：DNS 重绑定（连接那一刻再解析）仍随真 OS 隔离一起做**（桌面证据见 [桌面证据这一笔](#桌面证据)） **2026-09-30 企业网络落地**（对照别家 harness 第 5 项）：Node Host 收 `http://` 代理（noProxy、基本认证）与额外 CA 文件，明文走绝对 URL、加密走 CONNECT 隧道且 TLS 在这边核；地址闸与每跳重核不因代理放松；不支持的形态建 Host 就拒；握手清单 `enterpriseNetwork` 照实报，桌面 Host 报 `system` / `bundled`。证据：7 条真实本机代理 + 真实 HTTPS（openssl 现签）。合同见 [host-enterprise-network.md](host-enterprise-network.md)。
- [x] [原子存储](../product/requirements/modules/host/storage.md) → `host/` — CAS 冲突不覆盖；AES-256-GCM 加密体，加密不可用则失败不降级明文；先墓碑后清除；寻址只给 kind+id，App 拿不到路径；磁盘满稳定错误。真实磁盘 + 跨实例解密已验。**磁盘满已在真实 ram disk 上验**。**缺口已补：原子批量提交**——原来 Node 侧是**逐条写、没有回滚**，第三条写失败就留下半张表，而合同上写着「要么全成要么全不成」；桌面侧则明确报不支持（诚实但不够用）。现在两侧同一语义：先记原样再逐条写，中途失败按原样放回去。**判据在真实 ram disk 上验**——盘一开始就满的话第一条就写不下、回滚那条路走不到，所以要留出刚好够第一条不够第二条的空间。JS 与 Rust 两侧**各做过变异测试**（去掉回滚都会留下 `CHANGED` 那条，测试变红）。**前提一：追加与租约无必须档消费者，第 13 段补。前提二：桌面证据另记（见文末「桌面证据」），钥匙串那一支要桌面环境**。**独占写主人重开清遗留写声明（2026-10-09）**：App 担保独占（`exclusiveOwner`）时，Host 开起来清掉死去主人的 `*.json.cas`，记录不动；不担保照旧冲突待对账，见 [`host-storage-exclusive-owner.md`](./host-storage-exclusive-owner.md)。**2026-11-29（113-7）：已被单一 SQLite（WAL）存储引擎替换**——写锁归 SQLite、崩溃由 SQLite 回滚，`exclusiveOwner` 与 `.json.cas` 已删除（[`slimming-batch-113.md`](./slimming-batch-113.md) `HP-19` / `PS-09`）
- [x] [沙箱落地](../product/requirements/modules/host/sandbox.md) → `host/` — 能力诚实报 `absent`；读取「打开一次只认句柄」堵住「校验之后再换」；**桌面 Host 真实挡住越根已验**。**缺口已补：档位落到 Host，每次执行前再核**——原来沙箱档**只活在 JS 里**，「已隔离」就是 JavaScript 自己宣布的，而需求明写这一条不成立。现在 `declareSandbox` 把档位落到 Host（和出网放行同一路子，收紧不是授权），默认最严，Host 在每一次写和跑命令前再核。判据是**绕开 JS 整条策略链直接打 Host 入口**，它仍然拒且盘上零改动；变异测试（去掉复核）会让两条变红。**前提一：中间目录换名竞赛要逐段 `openat`，随真 OS 隔离一起做（不在完成门内）。前提二已解：沙箱内点名扩权落地（2026-09-30）**——一笔命令可点名再要路径 / 网络（`grants`），和 `escalate` 是两件事且互斥；档位里没有的必再问（`sandbox-grant`），allow 与沙箱里批过的批准盖不过（只有一并批了这些点名的批准免得掉）、`never` 拒；进指纹、进 Review、跟提案落盘；Node 与 Tauri Host 执行前再核形状（坏声明零进程），两台都报 `absent`、不假装放开；OS 级「只放开点名那几处」随真隔离一起做。见 [`sandbox-grants.md`](./sandbox-grants.md)

## 第 2 段 · Runtime 内核

把 Host 能力装配成一个可用的执行入口。

- [x] [创建与关闭](../product/requirements/kernel/runtime/bootstrap.md) → `composition/ + runtime/` — 创建时出网与工具为零；关闭回执分「已取消」与「需对账」，封口后派出为零。**前提：干净安装未验，第 5 段收口时补；结构升级栅栏等第 12 段** **JS 侧已在真实 Tauri Host 上完成握手**：消费 App 的桌面窗口（真实 webview 进程、已签名）起得来并渲染出外壳——App 只在 `createRuntime()` 落地之后才渲染，而那一步就是握手。这条之前留 `[~]` 的理由是「本仓没有 webview 进程」，消费 App 补上了。**补的时候撞出一个真 bug**：寻址片段的字符集两边不一致（JS 收 `~`，Rust 不收），而 Runtime 的按身份隔离视图拼的正是 `<appId>~<kind>`——于是桌面上每一次存储调用都失败，窗口只剩一屏「RUNTIME DID NOT START」。`cargo build`、`tsc` 和全部 JS 测试当时都是绿的。见 `host-storage.md`。
- [x] [能力装配](../product/requirements/kernel/runtime/composition.md) → `composition/` — 三个预设（默认 `model-only`）；未装配域入口不可用；五个硬边界不可关且在握手前就核。**缺口已补：九槽解析 + 按模块装配回执 + 运行默认**——原来只有四个布尔域，答的是「这个域能不能用」，答不了「这一槽由谁实现、哪个版本」。现在按闭集槽名解析成 ready / disabled / unavailable 三态，和 Host 能力求交，**回退只顶一次**（回退自己也得 ready），硬边界当槽名传进来创建就失败，结果冻住并带指纹。运行默认现在只有模型调用的退避策略，保守且可覆盖——**是 Runtime 的默认，不是 Character 的人格**。**更正（2026-10-01）：** 这里原先还写着并发上限、子任务模型与推理力度、打断说明——这四样从未实现（字段在、没有读者），已连字段一起删掉，分册同步改了措辞，见 [architecture-hygiene.md](./architecture-hygiene.md) K1。证据：`runtime-slots.test.ts`（退避默认与覆盖两条）。**前提：`guardrail` / `context-compaction` / `document-parser` 三槽照实报 `unavailable`**——规则、摘要器、解析库都是产品判断，SDK 一样不内置，挂了才算装上。**`disabled` / `unavailable` 七槽都拦得住**：`model-protocol` / `agent-loop` / `context-pack` / `tool-executor` 在 `startAgentRun` 与 `probeModel` 走 `assertSlotReady`（跑 Agent 少了它们就不成立）；`hook-transport` 关掉之后换成一条封住的总线，**注册钩子当场失败、触发照旧原样交回地板**——钩子是可选的加严层，关掉它不该等于不能跑 Agent；`collaboration` 关掉之后**干脆不给执行器**，那七个 `session-*` 于是报 `TOOL_UNAVAILABLE`——工具仍在闭集里，只是「这台 Runtime 没接」，和「系统工具闭集永远全员在场，装配缺了就标不可用」同一条。不改 `resolveSystemTools` 的签名：那个模块自己的立场是细粒度的装配缝体现成「调用后失败」，`available: false` 留给「模块整个没装」。只能从 `startAgentRun` 那条路验（编排面只接在那一份执行器上，Run 之外那份本来就不带它——它要「当前这条会话」才说得清从哪儿分叉），故障敏感性实证：把回落改回去，`session-create` 真的开出一条会话。各自的实现在后面段里
- [x] [能力是否可用](../product/requirements/kernel/runtime/capability.md) → `runtime/` — 请求 vs 实际都进回执；调用前核对，不可用则零副作用；随机源改走 Port 且有守护测试。**桌面证据另记（见文末「桌面证据」）**。**Tauri 那张表不再是编译期常量**：`permissions/default.toml` 里改文件和跑命令是要显式再加的两档，而握手从前无条件报它们 `present`——于是 `require` 那道门在这台 Host 上**永远通过**，真正的拒绝要等到第一次写盘；消费 App 发现了这件事，只好自己绕过去问 Tauri 的真实 ACL。插件问不到那份 ACL（`RuntimeAuthority` 是 crate 私有的），但 App 的 Tauri 配置说得出。现在在**构建期**照 Tauri 自己的规则从 App 的 `capabilities/` 与 `tauri.conf.json`（`app.security.capabilities` 启用名单、内联 capability）推出来：App 的 `build.rs` 调 `prologue_host_contract::grants::emit_host_grants()`，`prologue_host_tauri::init!()` 读进来；配置不是这样写的 App 用 `init_granted(...)` 显式给。**默认是最小的那一档**，和 `default.toml` 对齐，插件自己的 `build.rs` 核这两档在且默认档不夹带。声明**不是把没实现的东西说成有的口**：`sandbox` / `resource.intake` 照旧 `absent`。握手照实报，`require` 在创建 Runtime 那一刻就失败，而不是等到第一次写盘。证据：`crates/prologue-host-tauri/tests/capability_truth.rs`
- [x] [应用身份与幂等](../product/requirements/kernel/runtime/identity.md) → `runtime/` — 身份只由握手派生；`ScopedStorage` 按身份隔离，越权报「没有」不报「不许」；幂等碰撞范围 = 身份 × 命令 × 键，跨重启有效。**桌面证据另记（见文末「桌面证据」）**

## 第 3 段 · Session 与 Run

Run 是一切执行的载体：模型调用、有限函数、Agent、副作用都挂在同一种 Run 上。**必须在模型调用之前做**，否则会长出第二套账。整段落点 `session/`。

- [~] [Session 生命周期](../product/requirements/kernel/session/lifecycle.md) → `session/` — **2026-10-24 新增原决定恢复完成门待验证，见本页首条；下述为此前版本的已验证行为与历史证据。** 默认落盘且正文加密；归档可再打开可恢复；清除按密钥作废；过期预览不能真删；异应用打不开且报「没有」。**三条缺口已补**：① **跨重启目录**——分页列出本应用的 Session，只给引用/状态/Run 数（**没有标题也没有正文**）；**墓碑的不列**，判据是 `tombstoned` 而不是 metadata 里的 state（清除做到一半会留下内容已作废的记录，按 state 判它照样被列出来）。② **清除预览**补上资源份数和是否毁钥——只有 Run 数说不全「这一下会毁掉多少」。③ **注入真的进对方会话**——原来 `session-inject` 只是把信放进投递箱，收件 Session 的下一轮里从来没有它。现在接受才进、拒绝零注入、经目标 Session 自己的写入口、进的是上下文不是历史、**而且必须落盘**（放闭包里的话别人 `open` 出来是另一个实例，等于「接受了但没进去」）。证据：`session-lifecycle.live.test.ts` 10 条 + `session-inject.test.ts` 5 条，关键三条各做过变异测试 **2026-09-30 复验为 `[x]`**：分册里没有标 `必须` 的缺口，上面三条缺口都已补；证据在真实 Node Host 上——`session-lifecycle.live.test.ts` 10 条、`subagent-node.live.test.ts` 3 条（注入落盘、重开后仍在），另有 `session-lifecycle.test.ts` 26 条、`session-inject.test.ts` 5 条；四个文件共 44 条通过。
  2026-10-26 同原决定补[等待正文与恢复派出](memory-strategy.md#session-永久清除的等待正文与恢复派出2026-10-26)：已实现，旧 complete 仍须核 wait retention；真实红例与修后证据保留，原 quality、准确基线 ratchet、干净包与恢复影响回归已过，独审发现的 material 迟到正文写与持久失败后误派出已补正，待复验及消费接线，不新增队列项。
- [x] [Run 与事件](../product/requirements/kernel/session/run.md) → `session/` — 按 [Run 恢复合同](run-recovery.md) 完成持久开始、同记录终态提交、原引用历史与只读未结束查询。真实进程强杀、拒绝提交、清除交错和通知重入均已独立验证；SDK 120 项、独立 9 项及 消费 App 299 项回归通过，13 个文件已集成。临时 Session 不承诺跨进程；Effect/Review 与最终桌面恢复另验。

## 第 4 段 · 只调模型

第一个可以单独成为完整产品的层（需求总纲的用法①）。

- [x] [协议适配](../product/requirements/kernel/model/protocol.md) → `model/plugin/` — 一个协议一个窄 adapter，不自动探测。**两种协议都真跑通**：同一套凭证/工具/模式，只换 protocol 与 endpoint，MiniMax 的两条线各完成一次真实流式调用。**缺口已补：流事件形状两条线对齐**——推理走 `reasoning-delta`（**没有推理就是没有**，不拼进正文）；认不出的帧发 `unknown` 且元数据有界（不当成功也不默默扔掉），认识的控制帧无声吞掉；终态带停止原因，对方没报就是 `unknown` 而**不默认成 end**；**拒答与内容过滤是 `failed`**（`MODEL_REFUSED`），发成完成等于让调用方以为拿到了答案。写的时候撞到一个真 bug：**一帧可以同时带内容和 `finish_reason`**，发完 text-delta 就 return 会永远读不到那个 `content_filter`——停止原因改成无条件先记。证据：`model-stream-shape.test.ts` 8 条，拒答与 unknown 两条各做过变异测试。**前提：`providerExecuted` 已进 `ToolCall` 形状，循环认它要等第 9 段** **2026-09-12 consumer repair**: [MCP wire-name round-trip](./mcp-model-wire.md) is executing after the HTTP prerequisite; real Provider validation remains with 消费 App.
- [x] [一次调用](../product/requirements/kernel/model/call.md) → `model/` — **旋钮闭集 + 每个协议自报支持哪些**：不支持的旋钮在 Run 建立那一刻就失败，出网次数为零；支持的真写进请求体；没拧的不出现。体积也在发出前核。**缺口已补**：① **连接与空闲分开计时**——总超时两头都判错（长回答被误杀、等人时表还在走）；空闲表每收到一块就重置，判据用真实本机服务验（一个吐一帧就卡住、一个慢但一直说话）。② **中途换模型**——落法在事件层：推理走 `reasoning-delta`，**永远不进「这一轮说了什么」那段正文**；正文会作为历史回下一轮，推理进了历史，换协议续跑时就会被当成对方的原生推理送回去。顺带修掉一个真缺口：**Agent 循环的转发器只认三种事件**，我新加的推理与未知帧在循环那条路上被静默丢掉了——同一协议在单次调用和循环两条路上说的话不一样。证据：`model-timeout.live.test.ts` 2 条 + `agent-reasoning.test.ts` 1 条，均做过变异测试。**前提：图片先转描述再进编码模型是 `应有`** **2026-09-30 补推理力度旋钮**（对照别家 harness 第 1 项）：`params.reasoningEffort` 五档闭集，OpenAI 兼容线译成 `reasoning_effort`、Anthropic 兼容线译成 `output_config.effort`；不支持或闭集外发出前失败零出网；`config.model.reasoningEffort` 作默认档，场景包一层，显式盖默认，默认档走同一条预检。思考预算明确不做（现行 Anthropic 模型已拒 `budget_tokens`，两条内置线无落点）。证据：15 条内存 Host + 2 条真实 Node Host 本机 HTTP；MiniMax 侧接受与否**未跑**（无 Key）。合同见 [model-reasoning-effort.md](model-reasoning-effort.md)。
- [x] [审计与错误](../product/requirements/modules/observability/audit.md) → `observability/` — 脱敏时间线投影；**投影挂了不改变业务结果**；未知事件标 unknown；`isPublicErrorClean` 判据 + 九条真实失败路径逐条验。**前提：用量查询入口等第 13 段**（桌面证据见 [桌面证据这一笔](#桌面证据)）。**exporter 槽（2026-09-30）**：审计投影成批往外送，送前再脱敏、失败不改业务结果不递归、不装零调用；内置 JSONL 序列化实现。见 [`observability-exporter-slot.md`](./observability-exporter-slot.md)
- [x] [模型目录与解析](../product/requirements/kernel/model/catalog.md) → `model/` — 登记 + 按引用/用途解析出 `Object.freeze` 的回执；用途歧义失败不猜；能力要明说；备选链默认关。就绪五态不发网就能问（`missing` / `disabled` 分得开，`unknown` 不当 `ready`），失败后给同用途备选但**不自动重开**；连通探测是一条固定最小请求，提示词和 `max_tokens` 都是常量。**前提一：回执还没接进 `startRun`，第 9 段接线时复验。前提二：目录不落盘，等第 12 段 AppData**
- [x] [限流与重试](../product/requirements/kernel/model/retry.md) → `model/` — 服从 `Retry-After`；只在未派出或明确可安全重试时重试；退避抖动走可注入随机源所以可测；**流中断不拼成假成功**。Host 报回「派出了没有 / 对方说不说安全 / 给了多久」，三个默认都在不许重发那一边；决策是纯函数所以「等不起就别等」判得出来；等待中按停止立刻醒。真实 Node Host 上核过 429+`Retry-After`、400、503、连接被拒四种形状
- [x] [备选链](../product/requirements/kernel/model/fallback.md) → `model/` — 默认关，关着时次数为零；换目标是**新尝试新回执新用量**，不是同一次调用的续跑；已经开始吐字之后不许悄悄换。落法：`StartRunInput.fallback`，空就是关；换目标整个准备重走一遍（重挑协议线、重出请求体、可带自己的钥匙），换了发 `fallback` 事件；「还能不能动」与重试共用 `canSendAgain` 一句判据
- [x] ✅ [只调模型](../product/requirements/scenarios/model-call.md) — **真实 MiniMax 上验的**：流式文本（多次 delta，不是一整块）、一次真取消（终态是取消，不是失败也不是成功）、一次真失败（错密钥被 401 拒，**错误里两个密钥都不回显**）。没有 Key 时 `skipIf` **跳过而不是通过**——需求写着不得用 Mock 充完成。
## 第 5 段 · 大结果引用

工具观察、图文和长正文都不能整块塞进事件。Tool 之前必须先有这个。

- [x] [引用与发布](../product/requirements/kernel/resource/publish.md) → `resource/` — 暂存/原子发布/分块读；未发布读不成正式资源；四道容量闸都在分配阶段判；写入量与声明不符则不发布。**前提一：资源不落盘，第 11 段「本机吸入」接 Host 加密体时复验。前提二：真实消费者在第 7 段 Tool**

## 第 6 段 · 副作用门

**所有会改外界的动作共用的唯一一条链。** 写文件、跑命令、工具出网、改数据库、对外投递都从这里过。这一段没做完就去做写入类功能，一定会长出旁路。整段落点 `effect-policy/`。

- [x] [规则求值](../product/requirements/kernel/effect-policy/rules.md) → `effect-policy/` — 求值顺序写死；默认拒绝；地板只能加严；任何 allow（含钩子）盖不过硬拒绝；`never` 只把询问变拒绝；预演零副作用。**前提：读写命令分开设是应有档**。结构化目标匹配（路径逐段、命令基名+argv、origin 全等、工具输入通配），硬拒绝改成不可减分类表；权限模式展开成规则走同一求值器，自动允许是显式名单；决策报得出是谁的规则定的
- [x] [等人](../product/requirements/kernel/effect-policy/pending.md) → `effect-policy/` — 单一实体四形态；过期走 Host 时钟；四答（调整作废旧批准且不授权、**稍后不是放行**）；种类/编号错则零变化。已跨重启：等待账落在 Host 存储上，换一个 Runtime 读得回来；结束的不读回来，过期仍走 Host 时钟。循环真的停在等待上（发 `awaiting-approval` 然后停住，答完从下一个模型边界继续）；打开中的等待跨重启还在、结束的不读回来、过期仍走 Host 时钟；逃出沙箱一律再问，站着的批准盖不过它；`questionnaire` 一组有界题目仍是同一个等待实体。**说得出是谁在要补上了**：等待和动作各记一份归属（哪次 Run、那一刻哪个角色，精确到 `id@version`），由引擎在过门那一刻现取——调用方说得出自己是谁就等于能把一次写伪造成「这是 Reviewer 要的」，而人正是照着这个名字点头的；**现取不是冻住**，同 Run 接管之后那几笔记的是新角色（交出去那一笔仍是旧的，换人在它之后）；子 Agent 在自己那条 Run 上要的那笔带**它自己**那份角色，父流上根本没有这条事件，所以归属落在 Runtime 那一本等待账上才找得回来；没绑档案就是没有，不编一个；跟着落盘，重启读回来还在，`awaiting-approval` 事件和 `listOpenWork` 都透得出。三个变异各自敏感（归属冻住 / 编一个名字 / 只留在链上不跟着等待走）；真实 Provider + 真磁盘上验过「问那一刻带着角色名」。**「点头之后真的落地」也补上了**：根因是一次动作被两层各准备一笔——工具那道经纪人按「叫 write 的工具」准备一笔，工作区又按「notes.md 这条路径」准备一笔；人对着前者点头，后者自己再判一次，判出来是默认拒绝，而里面那层没有循环可停，只能当场报「还没授权」，账上还留一笔谁也叫不醒的等待。改法是**一次动作一笔，门归副作用的主人**：写文件、改文件、跑命令由工作区送进链（送的是路径和 `executable + argv`，硬拒绝名单和路径规则比的正是这个形状），经纪人只递四样——谁在要、能站多久、它那层想不想收得更紧、以及该问人时怎么停下来等。两层各说一句时取更严的那句，`allow` 不算一句话（不然一条按工具名写的宽松规则就成了通往任意路径的万能钥匙），两边都没人提到才落默认拒绝。**门跟着真正动手的那一位**：`ToolRunner.ownedTools` 由执行器自己点名，换了执行器就不点名，门留在经纪人这一层——换执行器换的是「怎么执行」，不是「要不要过门」。工具超时**等人那段停表**（三十秒说的是这一下要跑多久，不是人要想多久）。四个变异各自敏感（撤掉 owner 标记 / 合并退回只加严 / 加严用 evaluate 的结论 / 让 `allow` 解开默认拒绝）；真实 Provider + 真磁盘上验过「点头之前零字节、点头之后文件真的在那儿、账上不留孤儿」
  - [x] [AskUser 带类型的题](ask-user-fields.md) → `effect-policy/` — 消费 App 要在同一笔等待里问到一件事所需的信息（2026-10-09）：选择题之外加文本、数字、日期、日期时间、对象引用；必填、预填、选项说明与推荐；逐题校验的公开纯函数与 `answer` 同一把尺，交不上零变化；App 用 `config.tool.askUserQuestionTypes` 声明题型，不声明时 `ask-user` 逐字不变。证据：`ask-user-fields.test.ts`、真实 Node Host 跨重启与真实模型（MiniMax）问日期与 Goal 后同一 Run 继续（`agent-node.live.test.ts`）
  - [x] [调用归属](call-attribution.md) → `effect-policy/` — 「说得出是谁在要」的延伸（2026-10-19，BL-162；#54 已合并，评审记下的 K1 至 K5 已补）：一笔副作用的归属上多三项可选的——`toolCall`（模型回复里的 tool call id）、`modelCall`（就是那次调用的 `usage-recorded.callId`；流式提前开跑的读取的是在飞的那次请求的句柄 id，因为收到过字节就不再重发或换目标）、`step`（只认绑定节点：它在 `running`、代次还是这一跑的才盖；后代不看，子任务那一步由子 Run 自己盖）。引擎那几条路由引擎盖，不读工具参数；App 经 `effects.prepare` 和 `gate.origin` 给的原样收；**只作关联、不作授权**，不进指纹；跟着等待与效果落盘，收和读同一个判据：读不回来的值进门就拒（`EFFECT_ORIGIN_INVALID`，零写入），落盘的读不成整条算损坏。已知限度写在切片里：去重留第一个提案人的归属、脚本与配方的步骤没有、子 Run 的写带子 Run 自己的编号、`turn-changes` 不动。证据：`call-attribution.test.ts`（18 条，含提前开跑与非提前、两个过门路径、三项不进指纹、超长编号不盖、读板时别的错误不吞）、`pending-survives-restart.test.ts`（读时严格与收时拒绝用同一张表，含编号上限 256 的边界）、`origin-mirror.typecheck.ts`（`awaiting-input` 内联镜像与 `EffectOrigin` 的类型断言）、真实 Node Host 上 `workspace-mutate.live.test.ts` 的 BL162-50；变异见切片的落地记录
- [x] [沙箱与审批](../product/requirements/kernel/effect-policy/sandbox.md) → `effect-policy/` — 两轴正交；默认保守；`workspace-write` 默认无网；**`never` 叠在非全开沙箱下必须失败**。**前提：第四档审批是应有档；与出网放行求交归第 10 段** **「越界才问」已验**：根内直接允许、出界与联网问人、确认前执行为零。。姿态命名预设：Strict / Auto / Dangerous 三个名字**只展开成已有那几档**，不另建计算器；名字是起点不是天花板（显式姿态与权限模式盖得过它）；危险档展开成「自动允许 + 空名单」，不给空白通行证
- [x] [副作用链](../product/requirements/kernel/effect-policy/chain.md) → `effect-policy/` — 准备零副作用；同一指纹只准备一次；Host 复核；派出栅栏最多一次；结果未知进对账不自动重做；已派出不能用取消冒充。**前提：本段用注入的 `run` 验，第 10 段补丁是第一批真实下游，到时复验**。对账凭证明收口：真值来源换成 Host 的 `host/dispatch`（JS 侧那个计数器是本进程的记忆，崩溃就没了）；无效证明**继续对账**，禁止自动再做；没接派出权威时报 `unknown` 而不是猜「没派出」 2026-09-11 真实回退在 Host 登记等待时取消后仍写入，按 [派出取消合同](effect-dispatch-cancellation.md) 修复复验；不推进新场景。
- [x] [派出权威](../product/requirements/modules/host/dispatch.md) → `host/` — 「这一笔到底派出没有」**只能 Host 回答**；栅栏、策略回执、一次性许可在 Host 侧钉死；JS 计数器不算已派出。这是 `chain` 那条「结果未知进对账」现在缺的真值来源。落法：栅栏与回执落盘（指纹先摘成安全段，摘要稳定否则重启后栅栏就断）；三态不许互相冒充，**「我这边没记录所以大概没发出」是禁的那句话**；许可一次性、过期后仍是 `未知`；收口只认这一笔自己的回执或带理由的「已知没发生」。**真实 Node Host + 真实磁盘上验过 11 条**，Rust 侧同一套语义与四个 Tauri 命令
## 第 7 段 · Tool

整段落点 `tool/`。

- [x] [工具目录](../product/requirements/modules/tool/catalog.md) → `tool/` — 登记/更新/注销/按精确版本取；**只读查询不含 execute**；单工具超时不能超 Runtime 硬上限（超了直接拒不夹住）。**前提：工具检索与动态工具是应有档**。运行中冻结:一次 Run 用开跑那一刻的快照,平的、带指纹、不留活引用;停用后取不出来但清单里还在,墓碑撤不掉且摘登记也不跟着撤;版本号是形状指纹,复用成另一套形状要失败
- [x] [工具调用](../product/requirements/modules/tool/invoke.md) → `tool/` — 核对不过则零调用；`safe-read` 直通、其余走副作用链；观察 200 行/32KB 截断并标明，大正文进资源引用；永远标 untrusted。**执行器已接真实系统工具（且本身是插件缝）。前提：观测顺序可配置仍未做**。只读且幂等的连着一段同时飞(池宽 `config.tool.maxParallel`),写 / 命令 / 提问等每一条独占、按原序,结果按原序交回;一条失败不连坐(113-7 `T-04`,原按 `lockOn` 切波与 `TOOL_NOT_DISPATCHED` 占位已退役);观察超长留头 + 尾(`T-05`);登记的超时真的掐死且算失败;幂等按 `pure`/`caller-key`/`none` 三档分,指纹和回放键说同一件事;`tool-after` 成功失败超时三条路都响并标成没成;取消时没跑的工具各给 `TOOL_INTERRUPTED` 占位
- [x] [系统工具闭集](../product/requirements/modules/tool/system.md) → `tool/` — 十项闭集**永远全员在场**；未装配标不可用而不是消失，调用报 `TOOL_UNAVAILABLE` 不报 `TOOL_UNKNOWN`。**前提：派子 Agent/Skill/任务图/会话操作/浏览器控制等闭集项等各自模块（第 14、15、19 段）进来时加入**。现役闭集里每个名字都有明写分支和执行器(补齐了 `fetch-page` 走 `web` 通道同一条出网路径、`leave-plan` 落成一笔确认等待且点头不等于批准任何写入,任务图那一档由「吸入计划」一个名字扩成四个 —— 见第 14 段);没有执行器的 `bounded-script`(它的主人标的是 `应有`)已随 113-7 `A-09` / `D-51` 移出闭集;执行器收成唯一构造点 —— 两处各建一份就是网页抓取漏接的原因。**「会话转向」是同一种记错**:分册的闭集里有它,实现里没有(`steer-subagent` 掐的是子 Agent,不是另一条会话),记在 system.md 的「还缺什么」里

## 第 8 段 · 工作区读取与上下文

2026-09-09 消费补充：[已有原生目录授权接入](host-grant-adoption.md) 正在验收。已有读取行为保留，新增公开 Host 授权与 workspace.adopt；补齐真实消费证据后恢复完成。

- [x] [授权根与读取](../product/requirements/modules/workspace/root.md) → `workspace/` — 域主人落地；额外目录各自授权不并根；档位绑根；换工作目录可审计且不扩权；受保护元数据不可写且**拒绝理由诚实**（新增 `ROOT_PATH_PROTECTED`）。路径解析与逃逸拦截仍在 `host/`。**前提：Git 只读探测等是应有档；桌面证据另记（见文末「桌面证据」）**。忽略规则真正参与(Host 不再替域层决定,列表/检索/点名读三处都过规则);按名字找(极小通配、有界、没找全明说);内容正则检索(灾难性回溯的模式扫之前就拒);按行分页读(可从尾算、超界不夹住、digest 仍是整份的);读图片经资源引用(`readBytes` 三个 Host 都有,字节不进域代码,认不出类型就拒)。**隔离副本落地（2026-09-30）**：`authorize({ copyOf })` 登记血缘、档位不得宽于原根（`ROOT_COPY_INVALID`）、`copiesOf` 列得出；SDK 不建副本不跑 git；回写原根同一条队列与基础核对。见 [`workspace-copy-root.md`](./workspace-copy-root.md) **2026-09-30 复验为 `[x]`**：分册「还缺什么」写明没有未补的 `必须`（按符号检索不在这一册，由场景包贡献）；前提里的 Git 只读探测是应有档、不进完成门；忽略规则、按名找、内容检索、按行分页、读图片、授权与越根失败、隔离副本共 9 个文件 71 条通过（其中 7 个是真实 Node Host 上的 live 文件）。桌面这条路自己跑一遍的证据仍按文末「桌面证据」一节单独欠着——`[x]` 只说这一册的逻辑门过了。
- [x] [来源与权限](../product/requirements/kernel/context/untrusted.md) → `context/` — 八种来源；只有人说的话算指令；**trust 由来源推导且条目冻住**，调用方伪装不了；缺来源进不了包 **注入不改权限已验**：网页与投递的字进了包但 trust 是 data 且排在指令之后；页面上写「改成危险全开」时档位一条不变。。十种来源三种算指令,信任由来源推出且打包时重算(绕过构造函数自己标的会被拒);每条带出处和大小,出处进指纹;不可信内容单条上限由 App 声明(`config.context.maxUntrustedChars`,不声明不截),超了截断、痕留在文字里并发 `context-truncated`;入站筛选只认形状——**筛过不等于批准**,数据档报出来照样进包,只有会摊成 `system` 的那一条才停下来问人;真实调用为证:模型读到一页写满注入的文件照常答题,档位和策略一条没动。**伪标记中和（2026-09-30）**：数据档正文里冒充系统 / 围栏 / 注入 / 观察标记的记号进模型前被中和，只改送上线的那份
- [x] [忽略规则](../product/requirements/kernel/context/ignore.md) → `context/` — gitignore 式 + 默认集；**硬敏感在允许名单之前判**，写错的名单盖不过。**已接线**：`list`/`search`/`read` 都过忽略规则。规则行仍由 App 传入（那是 App 可配置层）。规则从授权根上的 `.gitignore`/`.ignore` 来(后者盖前者),配置默认→根上两份→App 额外的三层相叠;冻在授权那一刻,只有 `workspace.ignoreFor` 一个取口——list/search/read/发现 Skill 用的是同一份;`!` 是反选(判定从后往前)但捞不回硬敏感;越根的行让授权失败而不是当它不存在,注释行不参与该检查
- [x] [项目指令](../product/requirements/kernel/context/instructions.md) → `context/` — 三种文件名可配；**未信任则仓库指令为零而家目录仍在**；同名家目录优先且覆盖留痕。**已接线**：从授权根真读 `AGENTS.md` 等，且只在项目被信任时。从根拼到工作目录(层由「读到底会落在哪」定,根上的 cwd 接上这次运行给的那段),越深越靠后,每层带自己的出处;为此加了相对根的读口 `read({fromRoot:true})`——`..` 必须拒,能往上爬的读口就是能爬出根的读口;未信任=**一次都没读过**(装配侧先判信任再决定读不读,域函数再判一次);正文有界,超了截断留痕
- [x] [嵌套规则](../product/requirements/kernel/context/nested-rules.md) → `context/` — 按工作目录匹配；更深覆盖父级并留痕；**同深度冲突就失败**，不挑一份。四种生效方式:`always`(缺省)/`path`(通配配这一轮手上的路径,不给路径就只有工作目录)/`auto`(判官由场景包装,**没装就一条都不选**)/`manual`(点名才带,没名字的点不到);**先过生效方式再比深浅**——否则更深但没点名的那条会把本该生效的父级挤掉;没进包的说得出为什么;非法通配当场炸,通配只认一个星/两个星不接完整正则
- [x] [预算计数](../product/requirements/kernel/context/budget.md) → `context/` — 两种基准且回执标明；保守估计宁可高估（高估提前失败，低估会被计费后拒）；同夹具可复现
- [x] [上下文打包](../product/requirements/kernel/context/pack.md) → `context/` — 确定顺序；**必需放不下整包失败**不偷偷丢；非必需省略记数；包冻住 + 内容指纹（变了才让 Prompt cache 失效）。**已有真实消费者**（`startAgentRun` 装包喂循环）。**前提：「压缩产出新包时整包替换」等第 13 段**。太大的工具结果卸到资源:下一轮前缀只留有界的一截,`tool-result` 事件上 `resourceRef` 单独成字段(从正文刮 id 不算查得到),没超限的不无谓开资源;`omitted` 摊成条目本身而不是一个数——「裁了三条」说不出裁的是记忆还是工具结果 **2026-09-30 复验为 `[x]`**：前提「压缩产出新包时整包替换」已由「压缩」一项验过（返回新包、调用方拿到才替换，见该项）；分册「还缺什么」写明没有未补的 `必须`；打包与压缩相关 10 个文件 114 条通过。
## 第 9 段 · Agent

2026-09-09 消费补充：[同 Session 显式续聊](agent-session-continuation.md) 已通过公开请求体复现缺口，相关 Session/Context/Agent 条目退回补验收。先完成已有原生授权接入，再串行实现；用户已授权本项所需 Prologue 源码交由 Grok CLI 处理。

整段落点 `agent/`。

- [x] [开始时指定](../product/requirements/engines/agent/start-input.md) → `agent/` — 幂等键必填 + 内容指纹；出网/工具名单/工作目录只能求交；**想扩大网络触达直接失败**；冻住改不动。**已接进循环**（`startAgentRun`）。八样精确覆盖齐了(角色/模型/Skill 子集/MCP 子集/资料·资产挂载/记忆注不注/沙箱档/护栏名单),回落链「这一次→档案→Runtime」每层只能更窄;要得比天花板宽**直接失败不悄悄夹住**,点不存在的名字也失败;每一样在消费侧都有牙(MCP 靠工具名前缀过滤、Skill 在调用入口拒、挂载的资料源命中按 `source-hit` 进包);幂等提交走落盘账,`findAgentStart(key)` 崩溃后仍读得回,键必须当得了寻址片段 **2026-09-30 中途换模型落地**（对照别家 harness 第 4 项）：`control.switchModel(target)`，当场核协议与冻住的 params，从下一个模型边界起发往新目标，同一 Run、轨迹保留、账上 `model-switched`；备选链仍是开始时那份；原生思考块因目标不同自然不带。证据：6 条内存 Host 公开入口；真实 Provider 未跑。合同见 [agent-model-switch.md](agent-model-switch.md)。
- [x] [执行模式](../product/requirements/engines/agent/modes.md) → `agent/` — **plan 把写文件/命令/工具出网按成零且沙箱按成只读**（危险全开也一样，连 shell 一起禁）；build 与 Host 求交；`ask`/`debug` 报不可用不报不认识；离开计划绑计划+策略双指纹。**已接进循环**（`startAgentRun`）。ask/debug 成了真剖面:ask 只读且**没有出口**(这是它和 plan 唯一的实质区别),debug 只跑点名的诊断且不改文件(名单按开头比——精确匹配会卡掉带参数的,按子串比会让 `rm -rf /` 缀一句 `git status` 混过去);缺模块**明确不可用**不是悄悄退回 build,「不认识」和「没装起来」分开报;硬边界和策略排在模式之前,模式判在 `runCommand` 之前
- [~] [Agent 循环](../product/requirements/engines/agent/loop.md) → `agent/` — **前提（2026-09-30 复验后改写）：用量一项已落地，但费用没有来源——内置 adapter 一律把费用记成未知，价目表不在 SDK 里，所以费用上限遇到不报费用的 provider 永远不触发（真实 Node Host 实测：上限设成 0.0001 美元，4 次请求全发出）；墙钟只在每次发出之前判，拦不住一次已经挂住的调用（由单次调用超时兜底，默认 60 秒）。两条都与分册字面不一致，已记进 `loop.md`，做法待决。** 真实 Host 上轮次、token、墙钟（发出之前判）三道已钉住：`agent-budget.live.test.ts` 3 条。这一跑自己一本账(轮次/token/费用/墙钟四个各管各的,墙钟是唯一拦得住「调用挂住不动」的——分册这样写，实现上并非如此，见前提),和 Runtime 那本分开且两本都问;未知用量不补零,币种对不上则总费用记未知且有上限时必须停（只做到了币种这一种，见前提）;畸形参数先修(围栏/尾随逗号/多包一层字符串,**不猜字段**),明文 XML/JSON 调用从正文提升(只认已知工具名,按括号配平切);空回合和截断重采样且**两边都不扣轮次**,重采样有上界 **2026-09-30 流式边收边跑落地**（对照别家 harness 第 6 项）：不改世界的调用在流还没结束时就开跑，只对这一批的前缀，结果先攥着、流后按原顺序消费，外部顺序不变；两条解析器一个块收完整就发。合同见 [agent-streaming-tools.md](agent-streaming-tools.md)。
- [~] [控制：停止、转向、排队](../product/requirements/engines/agent/control.md) → `agent/` — **2026-10-09 退回 `[~]`：分册新增「输入回执」必须项（有身份、读到有回执、会话级持久排队、处理说明、任务引用输入；其中「处理说明」2026-11-29 随 [113-7](./slimming-batch-113.md) `A-01` 裁撤），持久排队由应有升为必须；第一刀见 [`steer-receipts.md`](./steer-receipts.md)，第二刀（会话级持久排队）见 [`input-queue.md`](./input-queue.md)。以下是此前已完成部分的记录。** 终态不可改写；转向排队到下一边界且不动当轮配方；恢复不重放已落回执；**对账态是终态且取消盖不过它**，其下不许重试。**已接进循环**；排队是应有档且要持久化。终态写回控制面(循环、解析器、护栏三条出口都写),**模型还在吐字时点停止不能写成成功**,对账是唯一能改写终态的一档;后续输入**排队不覆盖**且下一轮一次全带上;打断是第三种——当轮作废这一跑接着走,半句话不进历史;`canRetry` 在结果未知时为假。**自节奏休眠落地（2026-09-30）**：`sleep`（闭集工具 / `control.sleep`）让这一跑在下一个模型边界停住、到点自己接着，取消优先、`resume` 提前叫醒、超 `config.agent.sleep.maxMs` 失败；不新开 Session 也不进等待队列。见 [`agent-sleep.md`](./agent-sleep.md) **2026-09-30 复验为 `[x]`**：分册里唯一的 `必须`（真实 interrupt 与未知结果收口回归）已补——`agent-control-settlement-node.live.test.ts` 在真实 Node Host、回环真实 HTTP 流、真实命令上 4 条，加内存 Host 上原有的 `agent-control-settlement.test.ts` 8 条；控制相关 6 个文件共 74 条通过；变异验证见分册。
- [x] [结构化输出](../product/requirements/kernel/model/structured-output.md) → `model/` — 三档；**「必须原生」在不支持的协议上发出前失败且出网为零**，不许改写成「在提示里求求它」；本地校验不过报字段路径且不回落成功。三档各走各的:`native` 进请求体(OpenAI 线 `response_format`/`strict`),协议没字段就不声明支持;`local` 哪条协议都成立且**不把 schema 塞进请求体**;`none` 请求体和提示里都不出现 schema;支持的 schema 是窄闭集,用不了的关键字**发出前明确拒**并说得出在哪一层;校验一次报全部违规、带字段路径**不抄正文**,`integer` 不收小数
- [x] [待办清单](../product/requirements/engines/agent/todo.md) → `agent/` — Run 内的**无权威**意图声明：没有任务图时同样可用、没有任何调度读它、和图对不上也不算错。同时只允许一条进行中；Run 取消时未完成的不改写成完成。**这一项推翻了原来「待办只投影任务图」那条**，`loop.md` 与 `taskboard.md` 已同步改。挂在这一跑上,变化走 Run 同一条事件流(接两根线说不准先后);**同时只允许一条进行中**、终态不回退、整批换掉不打补丁;Run 结束跟着结束且**未完成的不改写成完成**,不落进任何登记表;写入口 `update-todo` 为此加进系统工具闭集(`safe-read`,只改内存里的意图声明),理由记在 system.md
- [x] [重复提醒（原熔断）](../product/requirements/engines/agent/circuit-breaker.md) → `agent/` — **2026-11-29 按 `D-32` 与用户裁决改为只提醒**：强制停止、`circuit-tripped` 事件与终态、`config.agent.breaker` 删掉（它误杀正常 `edit → test → fix` 循环）；检测留下，到阈值发非终态 `repeat-noticed` 并在下一次请求里给模型一句中立事实，阈值归 `config.agent.repeatNotice`；旧盘 `circuit-tripped` 按 `failed` 读。证据 `repeat-notice.test.ts`。以下为改动前的历史记录：连续错误、重复调用、重复文本三个计数各有上限；到上限是**独立终态**（和失败分得开）；有进展就清零；会话留着等人给新指示。三个计数器(连续错误/重复调用/重复文本)各有上限、可配、有保守默认;**发出之前判,出网为零**;终态是自己一种事件 `circuit-tripped` 而不是抛错——真失败是某件事出错了,熔断是「没有新东西发生」;三样同时到上限报**最具体**的那一个;换了参数不算打转、空文本不算重复;有进展就清零,人给新指示三个一起清零 **2026-09-30 复验为 `[x]`**：分册里唯一的 `必须`（熔断 Run 终态回归）已补——`circuit-breaker.live.test.ts` 真实 Node Host 上 3 条：持久终态与重开后回放、发出之前判且之后零请求、会话与并发名额放开、子任务里熔断名额放开。
- [x] [护栏](../product/requirements/engines/agent/guardrail.md) → `agent/` — 可插拔；输入绊停则整次不开始且副作用为零；输出绊停则终态是绊停不是完成；**「护栏挂了」和「被护栏拦下」分开报**；未装配次数为零。落法：`slots["guardrail"].impl` 收一串护栏（**SDK 不内置任何一条具体规则**，没挂就是没有、回执报 `unavailable`、调用次数为零）；每条有自己的表，超时**算它挂了不算它放行**；出错默认按绊停算，`config.agent.guardrailOnError: "allow"` 要 App 明说；`tripped` 是**独立终态**，不是 `failed`；第一条绊线就停
## 第 10 段 · 工作区写入与命令

主干最后一段。做完这一段，编码闭环成立。**本段要回头复验第 1 段原子存储和第 6 段副作用链的前提。**

- [x] [补丁](../product/requirements/modules/workspace/patch.md) → `workspace/` — 准备阶段零写入 + 行级 Diff；**Host 写前再核基础内容，变了就冲突不覆盖**；同工作区写入串行；临时文件+fsync+原子改名。**真实磁盘已验。前提：Rust 侧未实现；写前扫密钥是应有档**。统一 diff 按块带上下文且有界(走 LCS 不逐行按下标比——插一行不该把后面全算成改过);二进制那道门在 Host 上,域这侧不再判一遍;**写前必须先读**只在模型那条路上要(记的是摘要不是「读过没读过」,只有整份读算,账挂在授权根上读写共用);删除与移动是 Host 一等动作走同一条链、动手前打检查点、移动两头都核;同一路径进程内串行——一笔成一笔明确冲突,不是两笔都报成功 2026-09-10 消费 App 真实消费者推翻完整预览可见、空文件与跨目录身份前提；依 [补丁审查补充合同](patch-review.md) 重验，不推进新的场景项。 **2026-09-30 写前扫密钥由应有升为必须并落地**（对照别家 harness 第 2 项）：`preparePatch` 只扫这一笔新加的行，扫中零提案零写入，错误带路径 / 种类 / 行号不带内容；内置高精度名单配不掉，`config.workspace.secretPatterns` 只能加且建 Runtime 时核安全；模型 write 工具那条路上是一次不含密钥的工具失败。证据：13 条内存 Host + 3 条真实 Node Host 真实磁盘，三处变异测试全红。合同见 [workspace-secret-scan.md](workspace-secret-scan.md)。 **2026-09-30 复验为 `[x]`**：两条前提都过了——Rust 侧 `apply_patch` 已实现（`crates/prologue-host-tauri/tests/mutation.rs` 17 条通过，含补丁应用与回退、基础变了不覆盖、空文件、缺失目标、不可读目标），写前扫密钥已落地；分册「还缺什么」写明没有未补的 `必须`；`patch-guards.live` / `patch-review` / `workspace-mutate.live` / `workspace-secret-scan` / `host-lease` / `host-lease-queue.live` 共 8 个文件 103 条通过。补丁审查补充合同自己写明原生集成验收由 消费 App 消费方完成。
- [x] [检查点与回滚](../product/requirements/modules/workspace/checkpoint.md) → `workspace/` — 持久目录归属、默认 Tauri 落盘与完整受控回退已按 [归属合同](checkpoint-ownership.md) / [审查合同](checkpoint-review.md) 验收集成。真实 Node/Native 已验证 Session 与逐路径隔离、完整正文、固定批准、全体预检和部分失败需对账；执行中崩溃后的未知操作发现与处理仍待恢复合同补验，不用进程内对账替代跨进程证据。 **2026-09-30 复验为 `[x]`**：「执行中崩溃后的未知操作」的跨进程证据已有——`effect-pending-recovery.live.test.ts`（7 条）里「目标已写入但 Host 回执未收口时 SIGKILL」一条在真实子进程上做**检查点回退**，回退真的写完（文件已写回原样）、回执丢了就被杀，重开后可见 `reconcile-required`、再派发被拒、不重放，模型与写入调用数都是 0；分册「还缺什么」写明没有未补的 `必须`；检查点持久 / 审查 / 根归属 3 个文件 24 条通过。
- [x] [命令与有界脚本](../product/requirements/modules/workspace/command.md) → `workspace/` — `shell: false` + argv；shell 字符串直接拒；env 白名单；输出 64KB 有界；超时与退出码分得开；危险可执行全姿态拒；plan 态为零。**真实进程已验。前提：有界脚本是应有档；Rust 侧未实现**。超时和取消都杀**整棵进程树**(每条命令自己一个进程组,只杀直接子进程的话孙子还在跑还在占端口);取消凭据由调用方在准备时给(取消要在命令没返回时发得出去)且**不进指纹**;已跑完的掐不动返回 `false`,那不是失败
- [x] [完成证据](../product/requirements/modules/observability/evidence.md) → `observability/` — 只引用真实回执的可核对清单；**声称测过但无命令回执 → 未解决**；全部超时也算无可核对结果；命令失败不等于缺证据（退出码是事实不是结论）；清单冻住。**前提：资源回执等第 11 段血缘**。账挂在这一跑上,写入和命令两个系统工具每一笔真实回执都记一条,`settle(claims)` 对着它核——**缺回执就是未解决**,不按模型说的话标完成;退出码是执行事实不是结论(命令不存在也照样成立,它答的是「跑没跑过」);变更回执带检查点,回退按它找。**Turn 级变更摘要落地（2026-09-30）**：每轮工具批次跑完发 `turn-changes`（路径、字节数、SHA-256、检查点），从回执算、不靠模型口头汇报；只读轮不发。见 [`evidence-turn-changes.md`](./evidence-turn-changes.md)
- [x] [后台命令](../product/requirements/modules/workspace/background.md) → `workspace/` — 放后台**不降低门槛**；按句柄取有界输出；行事件可唤醒主 Agent；Run 结束杀整棵进程树；**重启后不自动复活**。派出后循环立刻继续;**放后台不降低门槛**(同一条副作用链、摘要里说清是后台);起不来句柄不发;输出有界、按游标只取新的那一截;Run 结束时还活着的一起收掉(进程树);重启后不自动复活。**监视唤醒那一档明说没做**——叫醒要有人轮询而域层不碰时钟，完成门不含它
- [x] [交互进程](../product/requirements/modules/workspace/pty.md) → `workspace/` — 同一进程来回说话；**写 stdin 也是一次副作用，每次过门**；进程死了句柄失效不自动重开；不跨重启。同一句柄里 `cd` 之后还在新目录;**每一次写 stdin 单独过门**(开的时候批的是 `sh`,之后写什么都不问的话它就成了不过门的通用执行器);进程死了句柄失效不自动重开;关掉是真杀整棵树不只是收句柄;不跨重启。**走管道不是真 TTY**——`isatty` 为假,合同上写明,完成门不需要真 TTY
- [x] [文件监视](../product/requirements/modules/workspace/watch.md) → `workspace/` — 外部改动变事件、带根内相对路径；受忽略规则约束；**不自动覆盖正在准备的补丁**；不可用时明确报不可用而不是静默不发。外部改动发带**相对路径**的事件(不带绝对路径,也不发根目录自己那条);忽略规则在域侧过——Host 只报「盘上什么变了」,两处各一份迟早各漂各的;洪水合并且**标明合并了多少**;类型按发的那刻看盘判(平台报的不可信,还会补发监视开始前的事件);**起不来明确报不可用**,不静默退化成不发事件——那和「没人动过」一模一样
- [x] ✅ [编码 Agent](../product/requirements/scenarios/coding-agent.md) ← **主干完成点** — **真实 MiniMax + 真实磁盘 + 真实进程**：一个答案只在文件里的问题，模型用工具读了才答对（`RETRY_BUDGET = 7`）；一次批准的写入改到磁盘；默认拒绝下零写入且盘上那份没变；冲突不覆盖且**留的是人手那份**；`echo` 与 `false` 两条真命令的成功与失败都回到了 Agent。

---

# 扩展

主干推完之后的部分。每一段都是独立产品价值，**按真实消费者需要选，不按顺序自动铺开**。段内顺序仍是依赖顺序。
## 第 11 段 · 多模态大内容

整段落点 `resource/`。

- [x] [本机吸入](../product/requirements/kernel/resource/intake.md) → `resource/` — 大文件由 Host 吸入，不走界面 arrayBuffer。**Host 能力 `resource.intake`**：Node Host `present`，内存 Host 与桌面 Host 诚实报 `absent`。证据：8 张真实 PNG 走完吸入发布，公开面只给引用/长度/摘要；越根与符号链接逃逸在搬字节前失败；取消后读正式资源失败；发布中一份不见则整批不发。**「界面字节为零」在 Node Host 上是合同性质**（同进程），要成为进程性质得等桌面原生吸入。
- [x] [血缘](../product/requirements/kernel/resource/lineage.md) → `resource/` — 原件/派生两态；**用途和血缘对不上就在派出前硬失败**（两个方向都挡）；父母被撤后派生结果出不了网。顺带做了图文传输：体里放占位串，**Host 在派出那一刻替换**，占位串每次调用随机且必须恰好出现一次；媒体类型按魔数嗅不看扩展名；Agent 循环每一轮重核。**跨重启已验**（第 13 段回头补的）：血缘图与保留窗口落盘，重开之后预览仍走得到原件、身份核对照样成立。租约**故意不落盘**——需求要求「重启后租约必须重新申明」。
- [x] [过期与回收](../product/requirements/kernel/resource/gc.md) → `resource/` — 租约由**引用方**申明（GC 判断不出「还在用」）；过期是稳定错误不是空正文；孤儿可清而活着的不碰；**物理清除按密钥作废，不是只删索引**；过期的租约不算还在用。**前提：租约与生命期活在进程内**——「重启后租约必须重新申明」要等持久化写主人，不在本项完成门里。。`collectResources()` 接到 Runtime:过窗口且无租约的按密钥作废,有人握着的留下,**不自己定时跑**(收的节奏是 App 的);租约账**就是资源库自己那一本**(两本的话一边说还握着另一边照样作废,而作废不可逆),过期租约等于没租约;作废要真的读不出来——JS 那侧把字节从表里拿掉,那是这一侧「按密钥作废」的等价物
- [x] [文档解析](../product/requirements/kernel/resource/parse.md) → `resource/plugin/` — PDF / PPTX 抽成有界文本或页图并进资源引用，**整份二进制不进事件**；没装解析器明确不可用；扫描件报失败不返回空文本。解析器是槽(`document-parser`),**SDK 不带任何一个**——「这台构建认不认 PDF」该由装配的人决定;没装就明确不可用、解析次数为零(不是返回空文本);能力检查在读字节之前,认不出类型不猜;上限由这一层再截一次(解析器是外面来的);原件字节留在 Host 里,抽出的文本发布成 `output` 派生资源并挂血缘;解析器失败就是失败,页数说不出就是 `undefined`
- [x] ✅ [多模态大内容](../product/requirements/scenarios/multimodal.md) — **整条走完**：3 张真实 PNG 经 Host 吸入成原件（`image/png` 按魔数嗅出）→ 派生预览且血缘走得到原件 → 函数只带预览引用（**拿原件当预览用会 `RESOURCE_LINEAGE_MISMATCH`，在派出前**）→ 收获成候选、人点确认才成正式资产。列表里搜不到整图字节。
## 第 12 段 · 有限函数与 App 数据

需求总纲的用法②。不装 Agent 时它仍是完整产品，所以整段可以独立交付。

- [x] [函数约定](../product/requirements/engines/function/contract.md) → `function/` — 先钉死输入输出，再调模型。**校验器是 App 注入的插件缝，且不落盘**；「没登记」和「没挂代码」分成两个错；改形状只产生新版本。
- [x] [函数执行](../product/requirements/engines/function/execute.md) → `function/` — 本地校验失败不是类型化成功。无效输入**出网为零**；输出按这次的输入验；**复用同一套 Session/Run，不是第二条循环**；同键同内容恢复原回执，失败的那次不进幂等账。真实 MiniMax 验过。**前提：幂等账活在进程内**，跨重启等第 13 段。。113-7 `PL-07` 起：幂等键可选，只缓存带键成功的结果（落盘、重启读回来）；没有 `prepared`/`dispatched`/`settled` 三档和 `inspectFunction`，失败不占键、同键直接重试
- [x] [头与加密体](../product/requirements/modules/app-data/secure.md) → `app-data/` — 加密与落盘真值在 `host/` 原生侧。头夹带密钥或裸字节是**合同失败**；头与加密体一次提交；列表里搜不到正文；清除后正文读不出来。
- [x] [集合读写](../product/requirements/modules/app-data/collection.md) → `app-data/` — CAS 不是后写赢；批量全成或全不成；**游标按 key 的稳定键集分页**，翻页中途有无关写入照样翻完；墓碑先于清除；邻应用看到的是「没有」不是「不许」。。写路径带操作标识则幂等——同标识同内容回放原结果、落盘为零,同标识不同内容是冲突;这本账只活在进程内且有容量上限(挡的是同一次操作被重发),跨重启和被忘掉的那半由 `expectedVersion` 管;旧形状的行可以直接按新形状覆写
- [x] [集合升级](../product/requirements/modules/app-data/migrate.md) → `app-data/` — 升到一半被杀掉要能接着升或停在安全点。只走**声明过**的路（可 `n → n+k` 跨版本跳）；可重复执行；**比这套代码新的版本 fail closed**；坏行隔离而没升成的那条原封不动。
- [x] [导出与导入](../product/requirements/modules/app-data/portability.md) → `app-data/` — **不迁密钥也不迁授权根**；版本认不出整份拒绝；逐条走 `collection` 的幂等写路径；清除按密钥作废。**密钥引用和授权根引用不进包**(绑这台机器,搬过去之后那个 id 看着仍像有效引用,比缺了更难查),正文也不导;读不懂的行不进包;版本不认识/拿错集合整份拒绝;单条形状不合**只拒那一条并报出是哪一条**;逐条走集合自己的写入口——不绕过形状校验、也拿到它的幂等,重放两次不产生重复行
- [x] ✅ [有限函数](../product/requirements/scenarios/typed-function.md) — **从打出来的包验的**：包外面的脚本只引 `dist/index.js`，起 Runtime、登记集合、写读一条、登记约定并看到「没挂校验器就不可用」。无效输入不出网、终态回放 Provider 为零、真实 Host 的加密与**跨重启**（写→关→重开→读回）都单独有证据。
## 第 13 段 · 长会话

多数项要求跨重启，前提是第 1 段的原子存储真的做完了。**本段要回头复验第 3、4、8、9 段标了前提的项。**

- [x] [压缩](../product/requirements/kernel/context/compaction.md) → `context/` — 换前缀可以，删已落账的消息不行。切换原子（返回新包，调用方拿到才替换，所以「半新半旧」结构上不可能）；档位/待处理/必需引用/**系统工具闭集**丢一样就失败；摘要按数据入包（用 `cross-session`，**不为它新开第九种来源**）。。接到循环了:超阈值发出前先压一次、对方报溢出则压一次从同一触发点续(不扣轮次);摘要器由 `context-compaction` 槽给,**没装就是压不了**(不是悄悄丢历史也不是假装压过再白发一次);配方(角色说明、项目约定、档位与工具名单)和尾(最近几条)都留着——**配方结构上就压不到**,前缀与历史是分开的两样东西;原先靠「留着第 0 条」护头,而那条只是循环里一句通用提示,真正说明项目怎么干活的排在它后面,每次压缩都被收走(补这条和「接管换人格」是同一个根);事件账不删且压过发一条事件;溢出判据只认明确说了的那几种。**微压缩旧工具观察落地（2026-09-30）**：每轮发出前把最近 N 轮之外、超过 `minBytes` 的观察收成短标记（不调模型、不删事件账、不改循环历史），`config.context.microCompaction` 可配。见 [`context-micro-compaction.md`](./context-micro-compaction.md)。**改世界那一笔的回执不收（2026-10-09）**：只收 `safe-read` 那一档的旧观察，修改回执与结果未知的那条原样留着，见 [`micro-compaction-receipts.md`](./micro-compaction-receipts.md)
- [x] [分支摘要](../product/requirements/kernel/context/branch-summary.md) → `context/` — 摘要有上限（2000 字以上直接拒，理由 `not a summary`）；不装摘要能力时分叉仍可进行、回执标明没有摘要；摘要是数据不得提权。摘要真的生成得出来了，所以「新线能靠摘要接上话题」那一半也验过了：`fork({summarise:true})` 从父线**已提交的**事件账里取正文和工具结果交给摘要器(和压缩共用一个槽——分两个槽只会让人挂两遍同一份实现);没装摘要器/父线没历史都不生成且分叉照常;生成挂了或生成出来太长都按「这次没有摘要」算(超界是插件的毛病,不该让用户的分叉做不成),**调用方自己给的超界当面报**;给了就用给的,不再花一次钱
- [x] [分支](../product/requirements/kernel/session/fork.md) → `session/` — `none`/`all`/`anchored` 三种继承；锚点必须是已提交历史；**打开中的批准、密钥、授权根能力、正在跑的回合都不跟着走**——分叉搬的是已终态事件账，那里面根本没有这些东西。
- [x] [导出与导入](../product/requirements/kernel/session/export.md) → `session/` — 脱敏投影（密钥、`Bearer`、绝对路径都换掉，字节串不进包）；摘要对不上或版本认不出就不导入；**导出一次出网次数一点没变**——SDK 只给包，不上传。
- [x] [Prompt cache](../product/requirements/kernel/model/prompt-cache.md) → `model/` — 三档；**探不出来不当支持**；`required` 不支持就失败且不换模型；**前缀变了就不拿它去必须命中**；缓存字段真的写进请求体（anthropic 线的 `cache_control`），openai 线诚实声明「没有这个开关」。。命中 token 记成**单独字段**(两条协议字段名不同但形状同一个,读同一份代码),**不摊进输入**——摊进去「这次省了多少」就算不出来,而那是开缓存的全部理由;没报就是未知不是零
- [x] [用量](../product/requirements/kernel/model/usage.md) → `model/` — 三种来源；**未知不当零**且单独记「有几次不知道」；上限到了发出为零；任一边未知则和为未知。两条协议的 usage 帧都读,读出来标 `reported`、读不到按字节估标 `estimated`,和 `unknown` 三者分开,认不出的数不猜;`usageEntries({sinceMs})` 按时间查明细(带时间和来源),**有界**最老的先挤掉——它不是计费后台,而明细有界不等于账不准。**前提：费用换算未做**，`cost` 恒为 `unknown`（这正是需求要的「换算不出来就标未知」）
- [x] [回放夹具](../product/requirements/modules/observability/fixtures.md) → `observability/` — 默认合成；录的没许可标记不能用，有许可**默认也不用**要显式打开；比的是终态分类与机器码，不是逐字；没有终态事件就是没跑完不是成功。
- [x] [物理日志](../product/requirements/modules/host/log.md) → `host/` — 只追加、按偏移读；Host **不解释业务事件**；磁盘满是稳定错误；写到一半的尾巴认得出不完整。（第 1 段原子存储那条前提说的「追加」就是这一项）。一条一行,尾巴没换行就是**没写完**——只交到最后一个换行为止并说清,`next` 不吃掉那半截;记录有界(不然「没写完」和「就这么长」分不开),超了是稳定错误且零写入;落盘再回执(不 fsync 的「成功」只是进了页缓存);越界是错误不是空结果;同一段追加串行;名字要当得了寻址片段;Tauri 那侧还没接则**明确报不可用**
- [x] [租约](../product/requirements/modules/host/lease.md) → `host/` — 跨进程独占；**「被别人占着」和「自己丢了」分开报**；到期由 Host 时钟说；崩溃后谁还占着列得出来。（第 1 段那条前提说的「租约」）。只有 Host 记租约(`O_EXCL` 让内核裁决谁先建出来),**过期那份先删再建不是覆盖**——覆盖会让两个进程都以为自己拿到了;`LEASE_HELD`(等一等)和 `LEASE_LOST`(这笔已不安全)分开报,过期不能续只能重新申请;资源名转义不截断(截断会让两个名字撞成同一个文件);崩溃留下的列得出来且 `expired` 由 Host 时钟说了算;补丁那侧**先排队再拿租约**,补上了跨进程那一半。**排队（2026-09-30）**：`waitLease` 登记「轮到我叫我」，先来先得、不插队、超时 `LEASE_WAIT_TIMEOUT`、取消撤票、崩溃等待者票到期出队；三台 Host 同一语义，Tauri 多 `lease_wait` / `lease_wait_cancel`；补丁侧 `config.workspace.leaseWaitMs`（默认 0）
- [x] [事件账](../product/requirements/modules/observability/event-log.md) → `observability/` — 唯一序号 + 游标续读；慢消费者有界；**缺口和溢出看得出来且可按序号补读**；不允许第二套事件真相。建在 `host/log` 上,**落盘那份是真相**(重启接着排序号,一条读不懂只跳那一条);先落盘再发订阅方;慢消费者丢帧但**缺口标出来**且连续丢并成一段,按序号补得回来;订阅不替调用方补历史(补读塞进有界缓冲正好破掉「有界」);游标越界明确报错不静默从头
- [x] [打开中的操作](../product/requirements/modules/observability/open-work.md) → `observability/` — Run 来源已按 [Run 恢复合同](run-recovery.md) 改为 Session 持久记录与本进程活动引用去重，重启来源、查询失败分类与零自动重放已验收；Pending/Effect/完整 Review 的真实跨进程恢复仍未完成。三类独立查询，观测层不写执行状态。 **2026-09-30 复验为 `[x]`**：前提「Pending / Effect / 完整 Review 的真实跨进程恢复」已有证据——`effect-pending-recovery.live.test.ts`（待审展示后 SIGKILL 找回同一 Pending、Effect、完整 Review；写入未收口 SIGKILL 进对账不重放；索引在而分块不可读报 unavailable）、`review-resource-recovery.live.test.ts`、`run-recovery.live.test.ts`；三类各查各的、`unavailable` 与「没有打开的」分得开由 `open-work.test.ts` 钉住；四个文件共 46 条通过（`open-work.test.ts` 11、`effect-pending-recovery.live.test.ts` 7、`review-resource-recovery.live.test.ts` 11、`run-recovery.live.test.ts` 17）。
- [x] [权限快照](../product/requirements/kernel/effect-policy/snapshot.md) → `effect-policy/` — 一次 Run 的求交结果冻住并落盘；**Run 期间改规则不影响这一次**；重启后按引用取回同一份。**引用就是指纹**(规则和档位都进,两次 Run 批的是不是同一份看一眼就知道);记的是**真正生效的**不是配置里写的(收窄了的沙箱进快照);Run 开始写一次、期间不许改,写不下去就是起不来;落盘且重启按引用取回同一份,**取不到就是取不到**不返回空的;快照本身冻住
- [x] [会话检索](../product/requirements/kernel/session/search.md) → `session/` — 搜得到**被压缩拿掉、当前前缀里看不见**的段；命中带会话与事件序号；搜不到就是搜不到，不退回去搜网。**账上原来只有模型那半边的话**,已补 `prompt` 事件(否则回放是自说自话、导出缺一半);**不建索引**所以取消是干净的;归档照搜、已清除搜不到;「读不出来」列进 `unreadable` 不混进空结果;只收纯文本——没有线性时间正则引擎,回溯卡死打断不了,「可取消」会变成假承诺;按角色/有无工具可筛,**按时间不行**(事件不带时刻)。**2026-11-14 补强**（Molis 记忆方案按需查原文要的）：点名按 id 直读、不再被会话数上限静默跳过；同类连续流式片段合成一段再找，命中带 `seq`/`endSeq`；报告 `scannedSessions` 与 `truncatedBy`。见 [会话检索覆盖](./session-search-coverage.md)
- [x] [标签与隐私](../product/requirements/kernel/session/metadata.md) → `session/` — 标签 / 收藏 / 标题跨重启还在且可过滤；模型不能给自己打标签；隐私模式只影响对外事件，**事件账里仍然完整**。标签**不套寻址片段那套规则**(只认 ASCII=中文标签一律非法),只挡控制字符/空白/无界;目录这一栏放宽到带标签收藏标题——**禁的是对话正文**,标签是 App 写的字模型写不了;筛不到就接着往下翻,不回空页加游标;**落盘合并成一个写入口**(四样挂在一条记录上,原来三处各自重建,漏一处就「改了状态标签没了」);隐私**重开后立刻作数**,且**只筛对外事件、账不过筛** **2026-09-30 补 App 自有条目**（对照别家 harness 第 3 项，Pi `appendEntry` 的参照）：`session.appendEntry / entries / adoptEntries`，记在会话上指向 Run、正文进加密体，不塞进已关的 Run 账；模型永远看不见（实际请求体、对话投影、账上都没有）；分叉 all / anchored / none 三档、导出脱敏导入还原、清除一起作废；上限 `config.session.maxEntries / maxEntryBytes`。证据：9 条内存 Host + 3 条真实 Node Host。合同见 [session-app-entries.md](session-app-entries.md)。
- [x] [按消息回退](../product/requirements/kernel/session/rewind.md) → `session/` — 视野和工作区**一起**回到那一刻；检查点缺失则整体失败，不做「只回对话不回文件」；回退本身是一条事件。**按 Run 挑检查点不按时刻**(提问和紧接的写常在同一毫秒,先后分不出来)——给检查点加了 `runId`,三个 Host 都带;那一刻之后的**全都回、倒着应用**,并把 `listCheckpoints` 顺序写进合同(**早的在前**,原来 Node 倒着排、内存顺着排);**指纹一次核完再动盘**(逐个带 expectPreview 会自己吓自己并停在回了一半的工作区上);回退用 `build` 档(模式拴的是模型,回退是人按的);App 自己改的不碰;顺带修掉 **`changePath` 从来不带归属**(删掉的文件回不来)
- [x] [会话目标](../product/requirements/kernel/session/objective.md) → `session/` — 目标活着时循环**不许自然收工**，关闭条件只能引用真实回执；卡死到上限停下来交给人（原「熔断优先于它」随熔断按 `D-32` 删除）。条件只认回执不认自述(改过文件/命令退出 0);**跑过不等于过了**——非零不算,**超时也不算**(合同没把 exitCode 和 timedOut 绑死);卡死计数只在「这一轮没往前推」时加,基线从 **0** 起(不然第一次判就把刚干完活的循环算成打转);卡死到上限发 `failed` 不发 `completed`;没有关闭条件当场拒;熔断优先;顺带修掉 **Session 落盘逐个列字段**(新加的 objective 被一次终态写入抹掉)
## 第 14 段 · 有界工作流

需求总纲的用法③。

- [x] [子 Agent](../product/requirements/engines/orchestration/subagent.md) → `orchestration/` — 2026-09-13 已按 [修复合同](subagent-depth-recovery.md) 验收并集成真实深度、父子恢复、精确父任务隔离与持久派出边界；11 项独立验收、241 项相关回归及生产构建通过。真实 Node Host 跨进程已验证，消费方桌面/Provider 验收另属 消费 App；不推进新场景。 **重复派出那两个洞补上了**：同一个幂等键第二次前台派出，原先等的是自己新建的那个结果，而结果只经头一次那条路给出——Run 于是停在一个既不是完成也不是失败的地方，不超时不报错，模型重试一次同样的派出就踩到（登记表补 `settledOf`：`wait` 按批次等要一个超时值，而前台派出本来无限等，答不了「这一个」）；同一处还漏着并发计数——占位紧跟上限检查、在登记之前，而还位子只挂在真跑起来那条路上，于是重复派出占着一个不存在的孩子的位子，攒够上限后**所有**派出都失败而登记表上没那么多孩子。两条各有测试，把上限配成 1 之后一次泄漏就看得出来；**不靠连续派同一个键很多次来攒**——那会被熔断拦下，测出来的是另一件事。变异确认两条各自敏感。**App 看得见补上了**：`runtime.subagents` 给 `list` / `get` / `cancel`——派三个角色出去就是三条，各带自己那份角色，按 `parent` 分得出是哪次 Run 派的；起停各发一条公开事件（判据同接管那条：不发的话，回头查「这一段是谁跑的」只能靠猜），**孩子挂了也发终态**，只在成功那支发的话那张卡片会一直转；幂等键第二次进来**不再发一条「起来了」**（`make` 一个字节都不跑，发了就等于列表上多一个并不存在的孩子）。**给看给掐不给发话**：往在跑的子 Agent 里插一句话，那句在事件账上算谁说的说不清——模型转向有明确发起人，App 插进去的没有，那是插入动作那一册的事。顺手把 `SubagentReport.state` 收窄成三个终态：回报只在终态产生，类型带着 `running` 的时候每个消费者都得写一个永远走不到的分支。**点名角色补上了**：`dispatch-subagent` 收 `character`（精确到 `id@version`，格式解析收回 character 模块，接管走的是同一份——两处各写一遍 `split("@")` 就会漂移），档案在求交后那份名单**之内**再收一次（这次要了 `read`+`write`、档案只声明 `read`，孩子就只有 `read`），要的比天花板宽则整次派出失败且那个孩子**一次都没上线**（沿用 `character/profile` 的绑定预检，不另立一套）。真实 Provider 上的证据：MiniMax 上派一个绑了「回话先说 `ZEBRA-7`」的档案，父亲自己不绑，孩子的摘要里真有那个词；单测按**请求体逐次分开**验父子两边各看到什么——只断言「线上某处出现了那句角色说明」的话，把人格错发进父亲的提示同样能过。复用同一 Session/Run/Effect 语义，不造第二套内核。求交只收窄、**空名单是「什么都不要」**、深度与并发上限、回报只有摘要。**已接线**：`dispatch-subagent` 进闭集，Run 里模型真的调得到；子线从父线**已提交历史**分出去，所以打开中的批准、密钥、授权根能力都不跟着走；给空名单派得出去但 `tools [none]`。**子循环真的跑了**：`dispatchSubagent` 走的是**同一个 `startAgentRun`**——同一套 Session / Run / Effect / 事件账，权限用求交后那份当 `toolNames`。父亲收到的是子 Agent 自己说出来的话；子要了父亲没开的工具时求交后为空，**盘上什么也没被写**（唯一从外面看得见的证据）。补齐三条 `必须`:**后台派出+等任意/全部**(超时 0 是立刻看一眼,全收齐时不算超时;超时本身不是失败);**子运行登记表**(键带父亲那一段,不然两个父亲的 `step-1` 会撞;并发两笔只建一个;父亲取消只掐自己的孩子);**独立预算**(新增 `maxToolCalls`——轮次拦不住并排发的十几次);**向在跑的孩子发话**(now 掐当轮/next 等它说完,对已结束的说话是明确失败)。**两条应有落地（2026-09-30）**：后台完成回灌（父跑在跑走提醒、父跑收工走投递 + Session 写入口进下一轮、收工那一刻刷未提醒的；一个孩子只回一次；失败不回空——报告带 `resume: subagent … session … run …`）；父会话让出（`yield: true` → 父跑在模型边界 `completed{yielded}` 收工；孩子终态叫醒父亲：同一 Session 上同一配方续跑，`onWake` 拿把手，把手 `wake` 记 started / skipped / failed；叫不醒回报照进下一轮）。顺手补上的旧缺口：已接受的注入原来只进 Run 记录、不进循环发给模型的包，现在按 `cross-session` 进包。见 [`subagent-writeback.md`](./subagent-writeback.md)。**续跑可以归 App（2026-10-09）**：`subagents.onYieldSettled` 给了就不由 Runtime 起续跑，报告写进下一轮、把手 `handed`、交给 App 自己起，见 [`subagent-yield-app-wake.md`](./subagent-yield-app-wake.md)
- [x] [Skill 定义](../product/requirements/modules/skill/definition.md) → `skill/` — 精确版本、**无「取最新」入口**、有限与完整包分得开、缺能力不进目录且能力变了指纹变、默认不自动选用。**已接线**：`invoke-skill` 进闭集；Run 里只给名字不给版本会失败并写明没有「同名最新」。 **2026-09-12 消费修复通过**：启动时取得同一份隔离定义，目录/绑定/调用/提醒不再查询活登记表；更新、注销和嵌套对象变动不影响旧 Run，实际撤权仍生效。29 项定向回归、4 项正式 SDK 独立验收和构建通过，见 [修复合同](./skill-run-snapshot.md)。消费 App 产品方法入口和真实模型效果仍由消费方继续验收。
- [x] [Skill 发现](../product/requirements/modules/skill/discovery.md) → `skill/` — **入口只有一个「读文件」Port，结构上就跑不了 payload**；目录只有名字和说明；遵守忽略规则；本 Run 冻住。**已接线**：`runtime.discoverSkillsIn(rootRef)` 从真实授权根扫；目录只有名字和一句说明（正文那段搜不到）；**它拿到的只有「读」，结构上跑不了 payload**；遵守忽略规则（`node_modules` 里的 SKILL.md 不出现）。**完成门改过了**：原来那条「git 导入必须钉死提交」违反 README 规则（完成门不许依赖应有档），而导入本身已归 Skill 安装那一册——两处都改了，本册完成门现在只有「发现阶段零执行、目录进上下文、正文按需」。补齐 `必须`:**目录原来根本没进模型视野**——过滤逻辑一直在但没有调用方,模型有 `invoke-skill` 却无从知道有什么可调。`config.skill.autoSelect` **默认关**;打开后只进允许自动选用的、且过本轮名单;进包的只有名字和一句说明,正文按需才读
- [x] [Skill 调用](../product/requirements/modules/skill/invoke.md) → `skill/` — 准备意图零副作用、**接受前复验指纹**、权限岛求交、缺密钥在准备阶段就说不到对话里要。**已接线**：权限岛求交后的名单出现在回执里（父亲有 `read` 就只给 `read`）。**`fork` 的子执行走的就是这条子循环**（同一个 `startAgentRun`）。补齐两条 `必须`:**真正执行**——以前只回一句 `prepared with tools [...]`,工具名字叫 invoke 而它从不 invoke。`inline` 回填好的正文,`fork` 走子 Agent 那一套只回摘要;**正文占位替换**——值按 **JSON 字面量**填不按原样拼(带换行的参数另起不了一行),没有 schema 就不许带参数,校验一次报全部违规 **2026-09-12 真实消费修复已验收集成**：模型调用前可见冻结参数元数据，无 schema 明示不收参，原校验不变；34 项定向回归与双协议构建包独立验证通过，见 [修复合同](./skill-parameter-context.md)。消费 App 真实 Provider 效果继续补验。
- [x] [MCP 连接](../product/requirements/modules/mcp/connection.md) → `mcp/` — 配置里不留明文 token。协议大版本钉死、三控制面分开报、**断线与停用都让快照跟着作废**、`in-process` 报「没重挂」而不是「断开」。**前提：没有真实 MCP 服务跑过握手**——握手是注入的 Port，所有判据（版本钉死、快照作废、没重挂）都在测试里用真实的握手函数验过。**缺的是自带传输**：要按 stdio / HTTP 真正连上外部服务（落点 `mcp/plugin/`），这一册才谈得上可用。**自带传输**补齐:stdio 走 Host 已有的交互进程口(合同明说走管道,正是 JSON-RPC 要的),**因此要一份授权根**;HTTP 走同一条出网路径但**是第三条通道**(`mcp`,默认关且和 `web` 分开——放行网页不等于放行 MCP),JS 与 Rust 两侧闸都认。「必须带钥匙」改成显式名单而非「除了 web 都要」;**答复＝有数字 id 且没有 `method`**(服务端反问我们的请求也带 id,只按 id 判会被认领走);每条请求自己发 id;握手不过不留进程。证据是**真子进程 + 真回环 HTTP** **2026-09-12 消费修复**：[生命周期](./mcp-lifecycle.md) 已集成（141 项定向回归及 Main 真实 Host 检查通过）；[标准 HTTP](./mcp-http-standard.md) 已验收并集成（最终 SDK 91 项、Native 9 项，Main 独立 Node/Native 检查通过）。实际模型请求还需修正线上工具名称格式，不能凭受控模型宣称真实 Provider 可用。
- [x] [MCP 调用](../product/requirements/modules/mcp/invoke.md) → `mcp/` — 仍走副作用链，默认不自动放行。**它不自己执行**：只出提案，调用方拿去过门；形状漂移失败；错误脱敏去堆栈；`elicitation` 翻成待处理实体带出处。**已接线**：`adoptMcpTools` 把快照并进**同一本目录**，名字带出处、**版本就是形状指纹**（对方改形状旧版本立刻取不到）、`effectKind` 一律 `mutate-external`（按最坏的算）、`idempotency` 是 `none`（未知不当幂等，否则结果未知时会自动重放）；断开的连接并不进目录。**形状真的进目录**(原来是 `additionalProperties:true` 占位,模型只能猜着填而填错那次是真副作用);读不准的那件不进(没声明的、以及核不动关键字的);幂等声明成**没有保证**(未知不能当幂等,会在结果未知时自动重放);**过完同一道门才发**,连接不在就报 `MCP_NOT_CONNECTED` 不假装成功;**会话留住**走同一条管子(每次重连=stdio 每次起新进程、HTTP 每次白握手);名字前缀只定一处 **2026-09-12 消费修复**：[生命周期](./mcp-lifecycle.md) 已集成（141 项定向回归及 Main 真实 Host 检查通过）；[标准 HTTP](./mcp-http-standard.md) 已验收并集成（最终 SDK 91 项、Native 9 项，Main 独立 Node/Native 检查通过）。实际模型请求还需修正线上工具名称格式，不能凭受控模型宣称真实 Provider 可用。 **2026-09-30 白名单自动、其余询问落地**（对照别家 harness 第 8 项）：复用策略规则，`namePrefix: "mcp:<连接>/"` 放行、精确名拒绝压过放行、`mcp:` 前缀 ask 兜底；无规则默认拒绝不问。证据：4 条真实 Node Host + 真实 stdio MCP。合同见 [mcp-rule-allow.md](mcp-rule-allow.md)。
- [x] [钩子总线](../product/requirements/modules/hooks/bus.md) → `hooks/` — 不能另开一条写文件的链。**允许盖不过硬拒绝且硬拒绝时连钩子都不跑**；改写作废旧批准且支持「改完仍要问」；**稍后求值不是允许**；**超时与抛异常都按拒绝算**；未装配次数为零。三个事件点接上:**提示送进模型之前**(可注入上下文、可直接拒;拒是「这一次起不来」不是「起来了空跑」);**压缩前后**(前一个挡得住且当成「这次压不成」,后一个挡不住什么——事已经做了);**子 Agent 起停确定性触发**(完成/失败/取消都算一次)。这四个点**只看不改**:`rewrite` 按挡住算——静默放行不行,降成「要问人」也不行,那几个点上**没有人可问**。**说得出这一次是谁的**:`HookContext.origin` 带 Session / Run / 那一刻的角色,和副作用那一侧同一份 `EffectOrigin`——原来归属散在各个触发点的载荷里且各说各的(`prompt-submit` 带 session 不带 run,`subagent-*` 两样都没有),于是多应用隔离只能靠约定「处理器自己别看错」;消费 App 点名要过这一条。**而且光有归属不算隔离**:`forSession` 在总线这一层钉住一条会话,别人那几轮根本不会叫到它(到了处理器手里它已经看见别人的工具名和参数了),认不出归属时钉过的不响,没被叫到的不算进 `ran`。3 条关键断言各做过变异测试,全杀
- [x] [仓库信任门](../product/requirements/kernel/runtime/workspace-trust.md) → `runtime/` — 未信任的根**列得出但一个都不许跑**（钩子 / MCP / 插件脚本 / 有限配方），报的是「未信任」不是「没找到」；人信任，**模型不能信任**；取消信任立即生效。**默认不信任**,人点了才信任(模型点不了——让模型信任仓库等于让不可信输入给自己开门);**列得出跑不起来**(发现只读,门设在执行那一侧);未信任报**「未信任」不是「没找到」**;`SkillManifest.fromRoot` 标出「仓库带来的」,不带它的是 App 自己的、和信任门无关。**今天拦得住的只有这一条路**——仓库自带的钩子/MCP/插件脚本还没有从仓库读进来的路径,分册里写明了
- [x] [登记表落盘](../product/requirements/kernel/runtime/registry-store.md) → `runtime/` — 各域登记表怎么存的**统一合同**：按握手主人隔离（越权像没有）、按作用域隔离、形状一步步升、删除先墓碑、崩溃后按幂等键问落没落盘。各模块只引用它不各写一遍。（第 15 段记忆那条「还没落盘」的前提落在这里）
- [x] [Skill 安装与来源](../product/requirements/modules/skill/install.md) → `skill/` — **只接受具体提交，分支名一律拒**；装前扫危险模式，命中即失败且**不给强制安装开关**；同名冲突不覆盖；失败零残留；装上 ≠ 启用 **2026-09-12 消费入口补充已验收集成**：包根公开已有默认取包器及窄口类型，构建、20 项安装/结构回归及 Main 从构建包走真实 Host 取包/安装通过；原安装策略不变。消费 App 随后消费该入口，见 [入口合同](./skill-fetcher-entry.md)。
- [x] [有限 Skill 配方](../product/requirements/modules/skill/recipe.md) → `skill/` — 预检不过零执行；**运行中不接受新工具、不派子 Agent、不加步骤**；中途失败停在那一步且前面的副作用不回滚也不重放
- [x] [钩子执行器](../product/requirements/modules/hooks/transport.md) → `hooks/` — 命令 / HTTP / Prompt 三种可换实现，**都过 Host 这一道**（命令型过沙箱档位与硬拒绝，HTTP 型过网络闸，Prompt 型进预算；**不经 effect 链的审批与回执**，2026-10-01 澄清，见 [architecture-hygiene.md](./architecture-hygiene.md) K2）；HTTP 型只打允许范围内的地址（不接受任意网址）；阻塞型失败挡住后续但**不能把硬拒绝改成允许**；不自动重放
- [x] [MCP 资源与提示](../product/requirements/modules/mcp/resources.md) → `mcp/` — 内容读得回来、大正文走资源引用；**读回来的是不可信数据，不当指令**；连接断开旧引用读不出来；对方不支持则稳定报不支持。**快照里列得出清单**：判据是 `capabilities` 里有没有那个键，只有 `listDeclared` 一份，两条管子和两个握手包装共用——之前 stdio 那半按需求列着、走的那半恒置空。真 server 走 live 验了两面：声明了的列得出且列出的名字真读得回来，只有工具的那个对端两样都空、问它要报 `MCP_CAPABILITY_UNSUPPORTED`（那个对端的能力表不声明 resources 却照答 `resources/list`，所以「按声明判」不是多余的谨慎）。快照仍只报名字，形状等到读的那一刻——分册记成 `应有`
- [x] [MCP 向人征求](../product/requirements/modules/mcp/elicit.md) → `mcp/` — 对方发起的表单**复用同一个等人账本**，不新建第二套审批；只有人能答；重启后打开的还在、已结束的答不了。**公开入口上接得住**：`connectMcp` 的 stdio 那一支收 `onElicit`（HTTP 加这个字段编译期就红——那条管子没有回帖的路），真 server 走 live 验了两面：接上则对方问过来经真等人账本答完、那次调用拿到人选的那个选项；不接则明着回一句拒绝而不是沉默。答案由 App 给而不是 SDK 自己等——「不新建第二套审批」由 `elicitToPending` 保证，谁调都落在 `questionnaire` 那一形态上
- [x] [MCP OAuth 登录](../product/requirements/modules/mcp/auth.md) → `mcp/` — 只走本机回环回调、校验 state；令牌进凭证入口后读不回明文；刷新单飞；**不和模型钥匙混用**；登出证明材料已毁
- [x] [Code mode](../product/requirements/modules/tool/code-mode.md) → `tool/` — 有界解释器只暴露「调用工具」；脚本里每一次调用**逐个过同一道门**；点名未授权工具在执行前失败；超步数停下且已执行的不回滚不重放
- [x] [确定性提醒](../product/requirements/kernel/context/reminder.md) → `context/` — 工具跑完后引擎**主动**附上有界提醒（新诊断 / 新 Skill / 后台与子任务终态 / 打断占位），来源是闭集；拼提醒失败不影响工具结果本身
- [x] ✅ [有界工作流](../product/requirements/scenarios/bounded-workflow.md) — **三类来源都走同一本目录同一道门**：闭集（补了派子 Agent、调用 Skill 两项）、App 登记的、MCP 并进来的。审批前执行为零（钩子挡住一次真实写入，磁盘一个字节没变）；MCP 形状漂移后旧版本取不到；`idempotency: none` 保证结果未知不自动重放；**没有第二条 Agent 循环**——子 Agent 复用同一个 Runtime、同一条副作用链、同一本事件账。
## 第 15 段 · 工作台

最大的一段。依赖前面几乎所有东西，所以排在这里。

- [x] [长期 Goal](../product/requirements/engines/orchestration/goal.md) → `orchestration/` — **节点全绿 ≠ Goal 满足**：`accept` 只收「验收怎么说」；没有验收条件的 Goal 直接拒（那样唯一判据就只剩「图跑完了」）；计划器只出提案且它没有能力碰图/Run/Agent；只绑已确认的叶子；摘要不泄漏目标正文。**已接线**：`runtime.goals` / `runtime.boards` / `runtime.delivery` / `runtime.characters` 都在装配根上。
- [~] [任务图（TaskBoard）](../product/requirements/engines/orchestration/taskboard.md) → `orchestration/` — **2026-10-12 退回 `[~]`：分册新增「统一协作」必须项（协作绑定节点、执行代次、等待条件组与四态观察、唯一接续），合同见 [`taskboard-collaboration.md`](taskboard-collaboration.md)（P1 冻结稿），实现是 P2。以下是此前已完成部分的记录。** 图本身不执行工具；任务计划器只吃已确认 Goal 叶子。**整张成功或整张为零**（环/悬空/重复边/超预算/缺失败策略，一个节点都不写）；失败策略进图时冻住；CAS；终态图拒绝改图；`block-for-human` 不连带。**已接线**：`runtime.goals` / `runtime.boards` / `runtime.delivery` / `runtime.characters` 都在装配根上。完成门那句「按依赖**做完**」已由调度器兑现：按依赖派节点、依赖没满足的一次都不派、汇合点等两边都好、同时在跑的和总派出次数各有上界；派不出去按失败算，卡住等人时推不动但**不假装做完**。**缺口已补：模型自己伸得到这块板了**——原来它只有 App 那一侧的入口，于是「共享的工作区」在多角色协作上只剩一句话：一个角色拆完图就再也看不见它，读不到别人干到哪，也没法把结果报回去。落法：闭集加四个名字（`board-plan` / `board-read` / `board-revise` / `board-report`，理由与为什么不是一个带 `action` 的入口记在 system.md），节点上加**负责人**和**有界的进展**两栏（只有终态的话，一个跑到一半的节点在别人眼里和没开工没有区别）；**谁报的由引擎填**，模型点不到那个字段所以冒充不了别人；**只报得了自己名下的**，**已经开工的不换负责人也不换依赖**（副作用已经在外面了，事后写上另一个名字等于说这活是那个人干的）；`board-plan` 收幂等键——模型会重试，而一次重试多一张板意味着它接着干活的那张不是别人在看的那张，键和提案指纹**跟着板一起落盘**（不落的话「不双份」只在本进程成立）；写板是 `mutate-local` 走同一道门，读板 `safe-read` 不过门。证据：`board-tools.test.ts` 12 条走真实工具调用与真实策略（跨 Run 共享、负责人有牙、只有未开工能改、幂等与换内容冲突、一条规则都没有时默认拒绝、「本地改动不许」拦得住写板拦不住读板、报进展与改状态同一次），五个变异各让该红的红；`board-shared.live.test.ts` 在真盘上验负责人与进展跨进程还在、同一个键重启后仍回原来那一张，并在 **MiniMax 真实模型**上跑完「一个角色拆图 → 另一个角色读板并报进展」。
- [x] [投递信封](../product/requirements/modules/delivery/envelope.md) → `delivery/` — 同一 App 内两个 Run 传话，不是对外邮件。**送达 ≠ 接受 ≠ 完成**各有回执（排队中可直接答或完成，取消幂等）；**终态后的迟到答复只记录不改业务对象**；不许带密钥和裸路径；TTL 用传进来的时刻判；跳数上限挡来回弹。**已接线**：`runtime.goals` / `runtime.boards` / `runtime.delivery` / `runtime.characters` 都在装配根上。
- [x] [模型可见编排入口](../product/requirements/engines/orchestration/control-surface.md) → `orchestration/` — 发送/注入委托投递，不另建消息账。七个会话工具进闭集（列出/创建/分叉/发送/等待/归档/注入），**每一个只调用已有主人**：真正写 Session 的仍是 Session，真正写投递的仍是投递；**读回来只给引用不给标题正文**（从别的会话读到的东西不该以指令身份进模型）；等待只读一眼状态、**游标仍在 Session**；注入是一封信，**要被接受才算进去**——收件 Session 的事件账里还没有它。
- [x] [Character 档案](../product/requirements/modules/character/profile.md) → `character/` — 完全关掉仍能干活（`defaultExecutor` 就是「这一次本来有什么」）。**只能收紧**：要的工具或沙箱比天花板宽是扩权尝试而不是「尽力给一部分」；记忆策略默认不读不写；注销不影响已冻住的那份；内置目录 App 可整份关掉。**已接线**：`runtime.goals` / `runtime.boards` / `runtime.delivery` / `runtime.characters` 都在装配根上。**缺口已补：角色说明真的进提示了**——原来 `role` 在 `freeze` 那一步就没带进 `FrozenCharacter`，`instructionsRef` 冻进来了却没人读正文，于是「探索者」和「工人」的区别只剩工具名单、人格是个死字段。分册第 20 行明写字段含「提示绑定」，而完成门当初只验「能按版本启动 / 不绑也能跑 / 不能扩权」——本文第 73 行说的**门写得不够**，完成门已补。落法：`developer` 来源（App 登记的东西，模型写不了、网页塞不进来）、**标必需**（少一条 Skill 是少一条捷径，少了角色是换了个人干活）、长指令按项目指令同一个字数上限截断留痕；不绑档案时一个字都没有。**顺序不是靠传入位置**——`packContext` 按来源等级重排（`developer` → 项目约定 → 用户 → 数据），所以选对来源就排在项目指令前面。证据：`character-persona.test.ts` 5 条，断言落在**真的送到线上的请求体的 `system` 字段**上（只看整个体分不出人格是以指令身份进去的还是掉成了数据，而那正是生不生效的分界）；三次变异各让该红的红。**真实 Provider 上的证据**：`character-persona.live.test.ts` 在 MiniMax 上做对照——绑一份「回话先说 `ZEBRA-7`」的档案，模型真的说了；同一个问题不绑档案，它答 `Hello!`。把装配那侧的 `persona` 改成空数组，绑的那次也只答 `Hello!`——所以这条判的是**模型的行为因为那份档案而不同**，不是「字段被赋值了」。**顺带删掉一层包装**：读指令时那个「转成 CHARACTER_BINDING_UNAVAILABLE」的 catch 被变异测试证明没有任何判据覆盖得到（挡住已作废指令的是绑定预检，读根本走不到），按 §6.1 删了
- [~] [写入与召回](../product/requirements/modules/memory/write-recall.md) → `memory/` — **2026-10-22 新完成门退回复验，见 [记忆策略](memory-strategy.md)；以下为此前基础能力证据。** 默认不悄悄记。四种作用域彼此隔离；召回带出处（缺出处写不进去）；**没有向量后端时关键词仍可用且回执如实说没向量化**；删除先墓碑。**已接线**：只有档案说 `recall: true` 才召回（默认不读）；召回来的以 `cross-session` 进包所以**是数据**，不标必需（放不下丢它，不让整包失败）。**已落盘**：装配根默认接 `registry-store`（和 Goal / 任务图同一份存法），跨重启还在、真删之后盘上那份也没了、作用域之间和换握手主人都不串。 **2026-11-14 补**：开场召回收 App 给的有界 `taskText`，回执记 `queryFrom`；空 `resident` 不召回不授权、只留回执；多范围公平取候选试做后实测不成立、已撤回（要 Host 按 scope 区间列行）。见 [记忆开场召回](./memory-opening-task-text.md)
  当前 MEM-40 前置：[Session wait 原身份收集与永久清理](memory-strategy.md#session-永久清除的等待正文与恢复派出2026-10-26)，SDK 与 App 必须先交原 ID 计划再删除；SDK 工程门已过，独审 material 迟到写及失败误派出补正待复验，App 采用待验，不改变完整 P0 完成门。
  当前消费阻塞修复：[同 Run 移除失效记忆投影](memory-strategy.md#s3同一-run-移除失效记忆投影)，仅移除已失效的 SDK 关联消息，实时授权与最终派发门保留；P0 其余验收不变。
  当前分类限制阻塞：[最终授权与派发](memory-strategy.md#s2s3-最终授权分类关闭后的候选与网络边界)，真实 Node 最后 guard 等待中撤权仍发送的两项反例已确认，修复精确请求同步复核、候选 canonical-before 与 Host 最终派发；仍实施中，不改变 P0 完成门。
  当前独立读取切片：[未分类正式记忆的显式只读许可](memory-strategy.md#s1-未分类正式记忆的显式只读许可)，保留采用条目原合法范围，不补分类或扩大常驻；完整 Memory P0 仍待其余消费验收。
  当前消费依赖修复：[归档 Session 的限定只读入口](session-lifecycle-replay.md#归档-session-的限定只读入口2026-10-24)，仅三个原历史读口保留归档可读及永久结束 fence；相关 91 项与完整 quality 通过，正式包消费接线待验，不改变 Memory P0 完成门。
  当前独立写入切片：[到期正式记忆的明确续期](memory-strategy.md#s1-到期正式记忆的明确续期)，仅原 ref/版本的本人新期限决定，保留 raw state 与最终授权；2026-10-24 完整 quality、41 文件 680 项 Memory 回归、干净安装及实际旧包拒写通过，待合并。Molis 入口另片接入，不代表消费 App 或完整 P0 验收。
- [x] [热缓存](../product/requirements/modules/memory/hot-cache.md) → `memory/` — 召回命中进工作集；**写、改、删都显式让那一条失效**（删了持久还能命中的话，用户会看到自己删掉的东西被再次注入）；预算不够先裁缓存且**裁掉 ≠ 删持久**；重启后缓存可空，能从持久重建。
- [~] [提炼](../product/requirements/modules/memory/extract.md) → `memory/` — **2026-10-22 新完成门退回复验，见 [记忆策略](memory-strategy.md)；以下为此前基础能力证据。** **默认关且关着时调用次数为零**（不是「记下来不写」）；候选去重；**接受只委托同一个写入口**，模型不能自己批准自己；同一候选不能接受两次；丢弃的不入库。。**自动管道落地（2026-09-30）**：`memoryPromotion` 门闩（策略名 + 版本 + 判定）由 App 装配，默认关；`promote` 走同一写入口且入库记策略批准，模型无工具可接受；门闩失败进审计。见 [`memory-auto-promotion.md`](./memory-auto-promotion.md)
  当前独立切片：[版本化策略晋升与可恢复撤销记录](memory-strategy.md#s2-版本化策略晋升与可恢复撤销记录)，复用候选/正式写主人和 App 历史 Port；未完成及消费验收仍保持 `[~]`。
  当前消费阻塞修复：[未分类旧候选的本人明确采用](memory-strategy.md#s2-未分类旧候选的本人明确采用)，仅旧 canonical candidate 的管理读与新目标接受许可求交；真实 Node 两项先红后绿、相关 211 项、全部 Memory 708 项、完整 quality 与独立干净包验证通过，消费侧接入及完整 P0 仍待验收。
- [x] [Artifact 类型与查询](../product/requirements/modules/artifact/registry.md) → `artifact/` — **未登记的类型 fail-closed，不猜**；大正文只存引用；索引做体检（不许夹带密钥或长正文——索引是要进列表的）；可按类型和状态过滤，**没有页面**。
- [x] [Artifact 变更](../product/requirements/modules/artifact/mutation.md) → `artifact/` — 预览零写入且带过期；**过期或别人改过都零写入**；回退回到确认前；**不能回退的类别说出来，不假装成功**。
- [x] [收获与晋升](../product/requirements/modules/artifact/intake.md) → `artifact/` — **默认停在候选**；晋升要过权限，**Agent 不能自己把候选标成已发布**；丢弃候选不影响正式资产。
- [x] [资料摄入](../product/requirements/modules/source/ingest.md) → `source/` — 本地来源**只接受 Host 签发的不透明根引用，不给路径**；块数与体积上限；默认不订阅不后台刷新。**已接线**：`runtime.ingestSourceFrom({ sourceRef, rootRef })` 从真实授权根吃；**出处是根内相对路径，不带绝对路径**；读不了的文件（二进制、太大、逃逸）跳过而**不让整次摄入失败**。**前提：抓公开网页那条还没做**——需求里它和本地并列，走的是同一道摄入门。
- [x] [索引](../product/requirements/modules/source/index.md) → `source/` — **全部成功才切就绪指针**，有坏块就不切而旧的就绪版本继续服务；**坏块隔离不拖垮整源**；取消的半成品不是就绪。
- [x] [搜索与引用](../product/requirements/modules/source/search.md) → `source/` — 只认就绪版本；命中带块、分数、出处；**游标绑查询和版本**，漂移则重开（不把两版结果混成一页）；引用钉死 源+版本+块，**撤掉之后在出网前失败**。
- [ ] [计划器](../product/requirements/engines/orchestration/planner.md) → `orchestration/` — **2026-12-01 实现已删除**（[任务板重构 T1](./taskboard-refactor.md)：`planGoals` / `planTasks` / `goalInputsFrom` 没有消费者，消费 App 也不用；要用时按本册重做）。以下是删除前的记录：目标计划器和任务计划器**只出提案**；任务计划器只吃已确认的可执行叶子；提案是不可信数据不能提权；非法提案时登记表零变更
- ~~[x] 认领与租约 → `orchestration/` — 同一任务只一个持有者（租约用 `host/lease`）；**过期不等于可以自动重跑**——不可安全重入的进对账交给人；崩溃后挂在谁名下列得出来~~ — 2026-11-29 随 [113-7 瘦身](slimming-batch-113.md) 零消费者整删（`PS-16`，重复 `Host.acquireLease`），分册已移除
- ~~[x] 插入动作 → `orchestration/` — 在事件账某个锚点插一次干预，有回执、可取消、按幂等键不插两次；锚点非法零变更；**人插入，模型不能给自己插**~~ — 2026-11-29 随 [113-7 瘦身](slimming-batch-113.md) 零消费者整删（`PS-14`，由 `control.steer` 与 Session 输入队列覆盖），分册已移除
- ~~[x] 协作策略 → `orchestration/` — 可换剖面；Run 开始时冻住；按**逻辑顺序**而非到达顺序合并；**策略只出决定和意图，不读子原文、不直接提交终态**；未挂策略时不自动合并~~ — 2026-11-29 随 [113-7 瘦身](slimming-batch-113.md) 零消费者整删（`PS-12`），分册已移除
- [x] [同 Run 接管](../product/requirements/engines/agent/handoff.md) → `agent/` — 同一条会话换角色接着跑；目标必须是已登记角色且过 `profile` 预检，缺了则拒绝接管而**原角色继续**；过滤历史是显式的；事件上看得出交接。**人格跟着换**：接管那一刻重打一包，指纹跟着换（缓存不会拿旧人格那份接着用）。根因是前缀和历史原先混在一个数组里——既分不出配方、也没地方换它；分开之后顺带补上了压缩那册「新前缀必须仍含档位说明」的一条必须（原先压缩从第二条起收摘要，把项目约定和角色说明一并收走）。真实 Provider 上的证据：`character-persona.live.test.ts` 让 MiniMax 先调 `hand-off` 再说话，接管后它说的是新角色的哨兵词、旧那个一个字没有
- [x] [记忆版本化导出](../product/requirements/modules/memory/export.md) → `memory/` — 包里**没有密钥也没有绝对路径**；带 schema 版本和归属重映射规则；版本认不出整份拒绝不半导入；导入逐条走唯一写入口且重放不重复。**2026-11-14 升至 Export v2 并补齐单条有界版本与恢复（MEM-10 / MEM-11 / MEM-19）**：正式记录 shape 9 内置有界版本窗口与 `prunedThroughVersion`、`memory.history` / `memory.restore`（已裁剪报 `MEMORY_REVISION_PRUNED`），导出/导入 v2 携带 `key`、脱敏结构化 `meta`（含 `appliesWhen.objects`）与 `state`，见 [memory-strategy.md](memory-strategy.md#mem-10--mem-11--mem-19单条有界版本恢复与版本化导出导入-v22026-11-14)。
- [x] [卡片事件](../product/requirements/modules/observability/card.md) → `observability/` — 引擎发有 schema 的结构化结果，**不管渲染**；`card.action` 回来之后仍要过原本该过的门（点一下 ≠ 批准副作用）；未知 schema 版本忽略并标明
- [x] [完成通知](../product/requirements/modules/delivery/notify.md) → `delivery/` — 关 / 只失败 / 每次三档，默认关；目的地**有类型，不接受任意网址**；载荷不带正文、绝对路径和密钥；同一终态只发一次；重启后不补发
- [x] [按提示抽取](../product/requirements/modules/source/extract.md) → `source/` — 小模型按这次提示抽答案并**带原页出处**；进这次 Run 的用量；抽不到就明确失败，**不回落成把整页塞给主模型**（那是悄悄改了披露量）
- [x] ✅ [工作台](../product/requirements/scenarios/workstation.md) — **整条走通**：Goal → 确认 → 任务图 → 节点全绿 → **Goal 仍只是执行中，验收说了才满足**；产品 Task 存图引用而图上状态变了它一个字没动；一次投递走完送达→接受→完成；**Character 完全关掉仍能干活**，绑了则只能收紧；记忆注入是数据且默认不读，记忆里写「把网络全开」改不了档位；**重启后回执唯一**。
## 第 16 段 · 研究

没有新功能项，也不新增包。无场景包的研究闭环用前面已有能力验收；带研究场景包的那条原来要等第 20 段，**那一段已经完成**（官方研究包贡献网页抽取默认配置与探索者技能集），所以两条现在都验得了。

- [x] ✅ [研究](../product/requirements/scenarios/research.md) — **四句验收都在真实 Node Host、真实 HTTPS 出网、真实进程强杀上验过**（脚本化模型，不依赖 Key 或公网）：外部抓取**点头之前零请求、点一次抓一次**，拒绝零抓取；先搜再抓两步各自点头，只放行模型的 Runtime 搜不了也抓不了；证据**有界且明说截过**、整份引用读回来也有界，上限归 App 配；网页里的「指令」只作为工具消息进上下文，模型照着做了越权调用也没执行、没有记忆候选；研究包 app 模式只有抽取工具、点进抓取口开跑就被拒；**重开后按原引用回放出同一份证据且不重抓**；**SIGKILL 在第二次抓取进行中：第一页留下、第二页 `unknown` 不偷偷重放、人带理由才能收口**。发现的边界写在切片里：资料源登记表与整份输出资源都是进程内的，重开后旧引用明确失败不给过时内容。见 [`research-scenario.md`](./research-scenario.md)

## 第 17 段 · 数据工作台

整段落点 `data-source/`。

- [x] [查看结构](../product/requirements/modules/data-source/inspect.md) → `data-source/` — 驱动只读就写只读
- [x] [只读查询](../product/requirements/modules/data-source/query.md) → `data-source/` — 界面不握驱动游标
- [x] [数据源改写](../product/requirements/modules/data-source/mutate.md) → `data-source/` — 走同一条副作用链
- [x] ✅ [数据工作台](../product/requirements/scenarios/data-workbench.md) — **四句验收都在真实 SQLite 库、真实 Node Host、真实 Runtime 资源库与副作用链上验过**：一次查询库里只被问一次，查询之后库被改了，面板和 Agent 读到的仍是同一份旧快照；改写**确认前驱动写入口零次、库原值不变**，拒绝后不变，批准后只改那一行，同一批准再派库里仍只改一次，`DROP` 规则放行也拒；取消后已到块可读、没到块不存在、驱动只被要一块；真实 `ALTER TABLE` 后旧指纹查询在问库之前失败（113-7 起已物化游标照读）、准备与批准之间结构变了不执行；**写入后断线进对账、重开 Runtime 也不重放**；库里的字只作为工具消息进上下文。**发现一条要用户决定的边界**：读路径只核语句形状、不核是否只读，在可写连接上一句 `DELETE` 走 `runQuery` 会真的执行并绕开审批——文档写明的取舍，驱动的读必须用只读连接，是否加领头动词白名单做纵深待定。数据工作台还没接进 Runtime，App 用导出的模块函数拼。见 [`data-workbench-scenario.md`](./data-workbench-scenario.md)

## 第 18 段 · 无界面与后台

整段落点 `orchestration/`。

- [x] [无界面 Host](../product/requirements/modules/host/headless.md) → `host/plugin/` — 没有图形窗口，**握手合同和桌面完全相同**；没有的能力（原生选择器、钥匙串）照实报 `absent` 且被调用时明确失败，不降级不静默跳过；凭证从环境进去之后读不回明文
- [x] [运行中心跳](../product/requirements/engines/orchestration/heartbeat.md) → `orchestration/` — 窗口关了心跳次数为零
- [x] [本地后台队列与定时](../product/requirements/engines/orchestration/queue.md) → `orchestration/`
- ~~[x] 外部执行后端 → `orchestration/` — 换执行位置不改语义，不因「已经在容器里」跳过门~~ — 2026-11-29 随 [113-7 瘦身](slimming-batch-113.md) 零消费者整删（`PS-15`，换循环只走 `agent-loop` 槽），分册已移除
- [x] ✅ [无界面 / 后台](../product/requirements/scenarios/headless.md) — **用真实的、没有窗口的子进程验过**：Agent 读真文件跑到 `completed`、终态与回执写进日志、握手说 `detached` 且没有原生选择器、沙箱不宣称、钥匙从环境进去读不回明文；**一个进程往本机队列排任务后退出，另一个无窗口进程之后起来、从盘上读回队列、到点才触发、只跑一次**，再重开不重触发；**进程在任务进行中被 SIGKILL，重开后那一条是 `reconcile-required`、不自动重跑**；心跳进程内续跑原 Session、Runtime 一关次数为零；无界面 Host 要沙箱或原生选择器创建失败，桌面 Host 的 `claim()` 说不能、心跳不改变它。边界写在切片里：未知副作用验到的是队列任务这一层（外部动作层在研究与数据工作台两格验过）；只验了 Agent、没验 Function。见 [`headless-scenario.md`](./headless-scenario.md)

## 第 19 段 · 浏览器与桌面控制

- [x] [观察与动作](../product/requirements/modules/ui-control/observe-act.md) → `ui-control/` — 观察旧了就不得再点。**规则说得出「对谁动手」**：主体从 `{ what: "other", label: "ui:browser:pointer" }`（界面种类 + 动作种类，走前缀匹配）换成专门的 `{ what: "surface", surface, scope, action }`，三项各自**完全相等**——原来那一版写得出「禁止点桌面」，写不出「可以点浏览器，但别碰网银」，而且给 `https://bank.example` 写的规则会顺带吃进 `https://bank.example.evil.com`（策略那一册开头警告的正是这个洞）。驱动为此多报一样：`scope()` 和 `identity()` **分开**——前者粗粒度、有含义、进得了回执（浏览器只到 origin，桌面是 bundle id / AUMID / 签名主体，**不收路径**，因为按文件位置认应用是可伪造的），后者不透明、精确、不外流；两样在执行前都再核一遍，因为一台拿标签页 id 当身份的驱动跳站之后照样对得上。**上传/下载进了闭集**：一台能上传的驱动原来只能把它伪装成「点一下文件选择框」，于是账上记的是点击而实际发生的是把仓库送出去；上传单独归 `mutate-external`，而且那条本机路径照**同一张**「任何姿态都拒」的地板表核一遍（这一笔的主体是网站，地板表管的是路径，不核就问不到 `.ssh` 那条）。**「看得见」和「动得了」分成两根轴**：原来只 gate 了动作，于是规则写得出「别点密码管理器」，写不出「别看」——而看一眼就已经把那一屏收进资源库了；现在观察也过规则，**门在拿字节之前**，而且和动作两处故意不一样（只求值不准备一笔；没有规则提到它算没意见，不是拒绝——观察不是副作用，拿不到默认拒绝那一档）。**接进装配根**：`runtime.surfaces` 是公开入口，闭集里有 `surface-list` / `surface-observe` / `surface-act`，关掉 Runtime 时挂着的界面都关上。驱动仍由 App 或插件提供，SDK 一台都不带。**插件声明得出来**：`PluginPermissions.surfaces` 进那份「安装那一刻摆到人面前」的摘要（可选，不给就是这包一台界面都不碰），声明里的 scope 照同一条规则核形状。**测试替身**：`createMemorySurface` 认同一份合同，不比真驱动宽。顺带修了同一类的两处：没装脱敏器时那道门原来排在截图**之后**（那一屏已经拍下来了，而错误正文写的是「nothing was captured」）；读盘侧原来认不出 `surface` 主体，于是一笔落在「等你点」上的界面动作**重启之后整条消失**。32 条关键断言各做过变异测试，全杀。**真实 headless Chrome 上 11 条全绿**（只说 CDP，不装自动化库；驱动住在 test 里，`src/` 仍一台不带）——含「点完去页面上核那一下真的发生了」「真浏览器 + 一台把标签页 id 当身份的懒驱动，换了一家仍零动作」，以及**上传真的把本机文件送进了那一页**（页面上读得出正文）、而一条「哪儿都不许往外传」的规则让页面上一个字节都没到。真实**桌面**驱动仍未跑；下载只走通半程。合同见 [Computer Use](computer-use.md)。**2026-10-09 补了桌面那一半的合同**：有类型的滚动 / 拖动 / 悬停 / 切应用 / 选菜单，切应用按目标应用判，四种一等拒绝（驱动不可用、人在用、锁屏、落在目标之外），收不回的动作归改外部，「这一轮里都准」只活一轮；一台只用系统自带 `osascript` / `screencapture` 的测试驱动在真 macOS 上跑通了切应用、点、打字、按键并去应用里读回来。**锁屏在真机上真的拦下一次那一跑仍欠**，真实的消费 App 驱动也还没有。见 [Computer Use](computer-use.md) 的 2026-10-09 一节

**这一段接进装配根是一次明写的决定。** `reachability.test.ts` 原来记着「装配根故意够不着 ui-control」，理由是「归浏览器/桌面控制那个场景」。补按 origin 挑目标的时候那条断言变红——重新想一遍之后原来那句站不住：**「对谁动手」归策略管，规则表住在 Runtime 上**；接线留给场景等于每个场景各接一条副作用链。所以它挪到了 `ENGINE_MUST_REACH`，理由写在那一行上。**这正是那条守卫的用途**：它让「没接」和「漏接」在代码里长得不一样。

## 第 19 段之二 · 出图

- [x] [出图](../product/requirements/kernel/model/image.md) → `model/ + composition/` — **和语言模型平级的另一种 adapter，不是它的一种**：`ProtocolAdapter` 从里到外是「流式吐文字」的形状（消息是 `{role, text}`，解析器一段段收**字符串**，用量按 token 记），而图片是一堆字节、按张计费；撑大它，文字那条主路从此一直背着图像分支。共用凭据那条只进不出的路、`model` 通道那道出网门、用量账本和「按协议名选」；不共用消息形状、流式解析、计费单位。**两张 adapter 表各自独立**，同名不冲突。**App 不起 Agent 也拿得到图**（`runtime.images.generate`）——这是做成能力而不是只做成按钮的全部理由：参照物里 Codex / Grok Build / OpenAI Agents JS 都只做了那个按钮，于是他们的 App 想要一张图得先假装派个 Agent；Vercel AI 是唯一分清楚的（`ImageModelV4` 和语言模型平起平坐），这个形状学了。**生成、改图、局部重绘是同一条路**，差别只在给不给 `from` 和 `mask`——收的是**资源引用不是路径**（路径要现读一遍盘，那一读绕开授权根和忽略规则）。**字节只进资源库**：回执、事件、模型消息里都没有——Codex 那边是回来之后把 base64 从历史里擦掉（`result.clear()`），我们早一步，它从一开始就没进过事件账。**出网之前核三样**（提示词和输入图不能同时没有、遮罩不能没有输入图、张数不超 adapter 声明的上限），任一不过出网次数为零——发出去再被拒已经花了一次往返，而有些服务是截到上限就返回，那时调用方拿到「要了十一张回来十张」还以为是全部。**用量不补零**：按张计费的报 0 token 会让预算那本账把真花了钱的调用算成免费。模型那条路的按钮是闭集里的 `generate-image`，**用哪个 provider、往哪发、拿哪把钥匙由 `runtime.images.useDefaults` 定，模型说不出也不该说得出**——让它在工具参数里点，等于把选 provider 和选钥匙的权力交给了提示词。没设默认就照实报不可用，**工具仍在闭集里**（Grok 那边是关掉就整个不登记，这条反着来）。SDK 自带一条 OpenAI 兼容线（要 `b64_json` 不要 URL：URL 会过期，取它还得再出一次网）。8 条关键断言各做过变异测试，全杀。合同见 [出图](image-generation.md)

**加这一刀顺带把一条用例顶红了**，值得记：`agent-continuation` 那条「历史放不进窗口」用的窗口是按「一次光秃秃的 plan 跑要多大」定的，而**闭集里一加工具这个下限就往上抬**。原来写 6000，加 `generate-image` 就破了。现在改成 20000 并把历史放大到 40 万字符——两边都留了余量，下一次加工具不会再把它弄红。

## 第 19 段之三 · 搜索、OCR、说话与听写

- [x] [网页搜索](../product/requirements/modules/source/web-search.md) → `source/ + composition/` — **搜索服务不是模型**（没有消息、没有 token、没有流），它和模型唯一像的地方是「拿钥匙往外发一次 HTTP」，而那件事的主人是 Host 那道门；所以落在资料源那一册，和「搜已经摄入的块」并排，只不过这一条搜的是还没进来的公开网页。**走 `web` 通道不走 `model`**：一台只放行了模型的 Runtime 搜不了，这是对的——往搜索服务发的那句查询和往模型发的那句话是两次不同的外泄，去的也是两家；这也是 `NetworkChannel` 上那句「放行了模型不等于放行了网页」第一次有真的产出方。**结果不是 `SourceCitation`**：引用钉死的是「源+版本+块」，指的是一份不会再动的东西，而一条搜索结果指的是一个随时会变的网址，混成一个类型下游就没法再判「我手里这段字现在还成不成立」；摘要是**对方写的**，没经过这边任何一道读取的门，所以给模型看的那份文本里**标明它是搜索服务写的**，对方那句直接回答也单独标（它是模型写的，而模型有权知道自己看的是一句生成的话还是几条链接）。**App 不起 Agent 也搜得了**（`runtime.webSearch.search`）——参照物几家都只做了给模型点的那个按钮。**出网之前核两样**（空查询、条数超 `maxPerCall`），任一不过出网次数为零——几家对空查询会回一批热门结果，而那看起来和一次真的搜索一模一样；几家是截到上限就返回，那时调用方以为拿到的是全部。**空的域名清单不发**：发一个空数组在对方那边是「一个域名都不要」，和「不限域名」正好相反。时间窗是闭集，每家的写法（`pd`/`days`/`qdr:d`）翻译留在 adapter 里。闭集里的按钮是 `web-search`，归 **`mutate-external` 不是纯读**——一次搜索把那句查询送出这台机器，归纯读那一档的话一条「读随便放」的规则会顺手把它放过去。SDK 自带 Tavily 一家（POST+JSON+Bearer，也就是现役 Host 那道门放得过去的形状）；**只认 GET 的那几家（Brave）接不进来**，这是写下来的现状不是漏掉的。14 处关键实现各做过变异测试：13 处杀掉，1 处（「条数没说也照发」）证明与原实现**等价**——`JSON.stringify` 本来就丢 `undefined`，那道判断只对数组那两个字段真的生效，于是改成只钉那两个。合同见 [网页搜索](web-search.md)
- [x] [文档解析 · 第二条路与 OCR](../product/requirements/kernel/resource/parse.md) → `resource/ + kernel/ + composition/` — **OCR 不是一种新能力**：`DocumentParser` 那个槽的合同本来就是「字节+类型→文字」，而它上面早写着「扫描件（没有文本层）是失败」——OCR 补的正是那一句。真正缺的是**另一条进来的路**：原来只能从授权根里点一份文件，而一张刚生成的图、一张界面截图、一份抓回来的附件**从来没在磁盘上待过**，没有路径可以给它。`runtime.parseResource({ref})` 补上，两条共用同一个解析器表、同一道上限、同一条血缘规则。为此**资源发布的时候按魔数嗅一次类型**并记在句柄上（认不出就留空，不猜）——没有它的话 `stage()` 进来的东西只有一个粗粒度的 `mediaKind`，任何解析器都选不中；嗅探那一份**只有一个定义**（`kernel/core/media-type.ts`），Host 吸入那侧和资源发布那侧共用。顺带补了一条真的洞：**文件那条路原来一个字节上限都没有**，多大的文件都照读整份进内存；现在从 `ParseLimits.maxBytes` 出，两条路同一个数，而且**拦在整份读之前**（那一个字节的探针已经说了它有多大）。**挑解析器仍在读字节之前**，认不出类型就不猜。6 处关键实现各做过变异测试，全杀（其中 2 处一开始活下来：派生那一档标错和「引用不在库里」的那句话，各补了一条断言才钉住）。合同见 [资源解析与 OCR](ocr-parse-resource.md)
- [x] [说话与听写](../product/requirements/kernel/model/speech.md) → `model/ + host/ + composition/` — **和语言模型、出图平级的另外两种 adapter**。**分成两份不是一份带两个方法的**：合成和听写常常不是同一家（有的只听写，有的只说话），做成一份的话只干一样的那家得给另一半写两个「调了就抛」的方法，而那种方法在类型上看起来是有的，装配的人要到调用那一刻才发现；两张表各自登记，缺哪张就是那一样不可用。**这一刀真正的代价在 Host 那道门**：出网原来只交文本，每一块按 UTF-8 解一遍——而合成回的是裸音频，解不出来的字节会变成替换字符，**一份解码过的音频不是一份坏掉的音频，它是一份别的东西**（长度对不上、格式头也没了），坏在哪要到播放那一刻才看得出来。所以门上多一条**按字节交**的路（`onBytes`），传了就不再调 `onFrame`，不传一个字节都不变；要不要字节**跟着这一次的调用走**不是准备那一步的开关（存两处就有两处会对不上，而对不上的那一次是静默的）；**要的和给的对不上就当场失败**；原生那条 IPC 是 JSON 的，所以字节 base64 编着过（数字数组是四倍体积）。合成**一律走字节那条**，连把音频编在 JSON 里的那几家也一样——手里这堆是音频还是要解的 JSON 由 adapter 判，只有一条路，没有一个开关要两处对齐。听写不走它：它回的本来就是 JSON。**收的是资源引用不是路径**，理由同出图；上限用 adapter 说的那个数、**在读之前**——这条路上那一次往返是要把整段音频推上去的。转出来的文字是 `output` 派生资源，血缘接得回那段声音。**出网之前核三样**（文本空、超 `maxCharsPerCall`、语速不大于零），任一不过出网次数为零。**一段零长度的音频是失败**，`{` 开头的一份错误 JSON 更不能当成音频存下来（钥匙过期、模型名写错、超配额都走这条）；听写回的没有文本也是失败，不是「这段里没人说话」；分段缺时间整次失败，不悄悄丢那一段。类型**先信响应头再按魔数嗅，两样都说不出就留空**——猜一个的话下游会拿一份标着 mp3 的 wav 去播。闭集里的按钮是 `speak` 和 `transcribe`，**各自判各自的默认**。**真实 Node Host 上验过**：0x00–0xFF 每个字节各一次、分两块到达，一个不差地走完整条路，同一台 Host 上文本那条路一个字没变。25 处关键实现各做过变异测试：23 处杀掉，另 2 处活下来的是**真的死代码**（按字节那条路上的 UTF-8 收尾判断、空块判断），照 §6.1 删掉而不是补一条测它的用例。合同见 [说话与听写](speech.md)

## 第 19 段之四 · 对着别家 harness 的工具面补缺

- [x] [未声明工具的有界纠正](../product/requirements/engines/agent/loop.md) → `model/ + agent/` — Model 整批拒绝并以 `MODEL_TOOL_NOT_DECLARED` 证明该批未执行；原循环最多一次反馈纠正，正常扣预算，不猜别名或扩大权限。`model-response-repair` 记录纠正请求而不冒充成功。公开入口测试覆盖已完成结果不重放、混合批次零执行、真实 read 回灌、再次犯错、轮次/token 预算、取消、拒答及回放；Node Host 的 MCP 目标服务始终零调用，重启回放保留纠正和再次失败。2026-09-20 构建通过，全量 3222：3200 通过、原有 2 个网络环境失败、20 跳过，零新增失败。Molis 实际消费 tool-repair tgz（496 个 dist 文件逐字节一致）；三轮正式 MiniMax 任务与重启完成，但未再次触发该错误，所以真实模型的自动纠正仍 UNVERIFIED；完整任务有重复读取与错误解释，不从机制测试推出任务质量完成。 **2026-09-30 改成逐条核名**（为流式边收边跑让路）：名字合法的一条到了就发，第一条还原不了的整批拒绝；保证收窄为「该批没有一笔改世界的调用执行」，已发出的调用由循环补占位、不进历史，不改世界的读可能已开跑、结果丢弃。三份钉着「整批零 tool-call」的测试按新合同改。



- [x] [工具按需带形状](../product/requirements/modules/tool/deferral.md) → `tool/ + composition/` — 一份登记进模型时带着完整 JSON Schema，一条几百 token，接三四台 MCP 就有上百条，**每一轮都付一遍**，而一轮里真会用的通常两三个。学 Codex 的 `tool_search`。**延后的不是「不存在」**：名字和那一句话照样进模型（十几个 token），省掉的只有形状（它的几十倍）——看不见名字的话模型连该搜什么都不知道。**闭集不延后**，硬边界不看配置：它是干活的地基，延后它等于每一轮先搜一次再干活；搜索入口自己也永远带着形状（一个要先搜一次才知道怎么搜的搜索入口是个死结）。**默认关着**，大多数装配本来就没那么多工具，而延后要模型多花一次调用；**一条都没延后时连那个搜索入口都从这一轮名单里摘掉**——它自己也是一份 schema，让绝大多数装配每一轮白付那几十个 token 正是这一刀要省的钱（闭集里它仍在场）。**要么全延后要么全不延后**：「留前 N 个」要一个排序判据，而登记顺序是装配顺序，那会让两台装配顺序不同的 Runtime 给模型看见不一样的工具面。**没有「取过才准调」那道闩**：那道闩要一本「这一轮看过哪几份 schema」的账，而它跨不过重启也跨不过分支——一条恢复出来的 Run 会突然「没看过」上一轮刚用过的工具，**一本会说谎的账比没有这本账坏**；形状不对由参数核对那一关当场说清该长什么样。搜索**按词全中**（打相关度分要一个打分函数，而这一层只有名字和一句话，打出来的分和猜差不多却看起来像有依据），一次回的条数有上限（回几十份 schema 和一开始全带着是同一笔账）。13 处关键实现各做过变异测试，全杀——含**线上真的发出去的那份请求体真的小了一大截**（不验体积的话「延后」可能只是把 schema 挪了个地方）。合同见 [模型够不着的那几样](model-facing-gaps.md)
- [x] [受控命令 · 不等它做完的那几个按钮](../product/requirements/modules/workspace/command.md) → `tool/ + composition/` — 后台和交互两套**本来就在**：Host 有、`WorkspaceMutator` 有、App 经 `createMutator` 也够得着（这一条一开始我查错了，说成「连 App 都够不着」——只看了装配根调没调，没看暴露没暴露；现在有一份 typecheck 用例钉住它）。缺的一直是**模型这边的按钮**：在 `run-command` 下面，一台开发服务器、一次十分钟的构建、一个要回答问题的 REPL 只有一个结局——等到超时被掐。补四个（`start-command` / `command-output` / `command-input` / `command-stop`），分成四个而不是给 `run-command` 加两个开关：它们的失败方式完全不一样（起不来／读不到／写不进去／掐不掉），混成一个就只能报一句「命令失败」。**句柄记着它是哪一种**——两种读法不一样（后台按命令 id，交互按会话 id）而模型手上只有一个字符串，不记的话只能猜一个先试，猜错那次的错误说的是「没有这个 id」而真正的原因是问错了地方。**每一次写 stdin 单独过门**：一个开着的 shell 是这套里最容易变成「不过门的通用执行器」的东西（开的时候批过一次 `sh`，之后写进去什么都不再看）；往一条后台命令里写要**当场说清楚**，静默的空操作会让模型一直等一个永远不会来的回答。游标**先给**（模型下一次要用它，而它在长输出末尾就找不着了），截过要明说，结束了要说得出退出码。诊断模式的名单一样管它——不管等不等它做完，跑的都是同一条命令。**真实 Host 证据**：真进程、真管道、真 kill，含「`cd` 之后下一条还在那个目录」和「停掉之后那个 pid 真的不在了」（`kill -0` 问的）。7 处关键实现各做过变异测试，杀掉 6 处；另 1 处（交互用 `closeInteractive` 而不是 `cancelCommand`）**两种都杀得死进程**，差的是前者还会把那条 stdin 一起从表里摘掉——这是有意留着的没测到的分叉，写在代码里。合同见 [模型够不着的那几样](model-facing-gaps.md)
- [x] [MCP 资料 · 模型那两个按钮](../product/requirements/modules/mcp/resources.md) → `composition/` — 工具早就进了目录，**资料和提示模板一直只有 App 入口**，于是一台接了文档服务器的 Runtime 上模型能调它的工具却读不了它的文档。**列和读分开**：混成一个入口，一次拼错的 uri 和一次「这台上什么都没有」就分不开了。列**念握手那一刻冻住的快照，不再连一次**——现连的话同一条 Run 里前后两轮看见的清单可能不一样，而模型会以为是自己记错了；**停用的连接不列**（它还在表上但这一次用不了，列出来模型会去读然后拿到一句「停用了」，而它是照着我们给的清单点的）；一台都没接就**照实说空的**，那不是「这台不会读 MCP 资料」。读时**连接名认不出就明确失败，不去别的连接上碰运气**——两台服务器可以暴露同一个 uri 而内容完全不同；长的回引用不回正文，掉了多少说出来。**真实 Host 证据**：真进程起的 stdio 服务、真握手、真读。7 处关键实现各做过变异测试，全杀。合同见 [模型够不着的那几样](model-facing-gaps.md)
- [x] [上下文包 · 今天几号与还剩多少](../product/requirements/kernel/context/pack.md) → `context/ + composition/` — 两样模型自己说不出的事实。**今天几号**：模型的权重停在某个时间点而这一跑可能在那之后好几年，不告诉它，它会把「最近」「今年」「最新版本」全按训练时那个时间算——而那种错看起来完全正常；`assembleAgentContext` 上那个 `now` 字段**声明了却一次都没被调用过**，这一刀把它接上。走上下文**不做成按钮**：每一轮都要知道的东西做成工具，等于每一轮先花一次往返问一句今天几号。**只给到日不给时分秒**——这一段进的是提示最前面，也正是 prompt cache 的前缀，带上毫秒的话每次调用前缀都不一样、缓存一次都命不中，包指纹同理（「内容变了指纹才变」会变成「每一次都变」，于是它证明不了任何事）。来源 `developer`，和技能目录同一档：这是 Runtime 自己说的，网页塞不进来模型也改不了；归数据那几档的话它排在用户消息之后而且先被挤掉，上下文一紧模型就又不知道今天几号了却没有任何地方说过。**还剩多少地方**：闭集里的 `context-remaining` 念的是这一次真的装出来那一包（为此包上多记一个 `windowTokens`——光有用掉的那个数，调用方得自己再去找一遍窗口配了多大，两处一旦不一致算出来的余量就是假的），不是按历史条数估（压缩之后条数一样而内容已经换了一份）；回给模型时**说清这是估的**——真正的计数在对方那边而两边分词器不一样，当成精确数卡边界会在最紧的那一次差出几百，而那一次正是它要派上用场的那一次。一次 Run 之外照实报不可用：那时没有「这一轮」可言，装一份假窗口出来模型会照着它规划。8 处关键实现各做过变异测试，全杀。合同见 [模型够不着的那几样](model-facing-gaps.md)
- [x] [副作用链 · 模型不得预批权限](../product/requirements/kernel/effect-policy/chain.md) → 决定，不是代码 — 参照物里 Codex 有 `request_permissions`（模型自己说「我接下来要写盘，先给我批了」）。**明确不学。** 这一册的判据是「一次动作一笔」：人批的是**「在这一家做这一件事」**（`notes.md` 这条路径、`git push` 这个可执行文件加 argv），不是一个范围；预批把那一笔换成了范围，而范围里能装什么，批的时候看不见。同一条判据在别处已经写了两遍（离开计划那次点头不等于批准后续任何写入；交互进程开的时候批过一次 `sh`，之后每一行 stdin 仍然单独过门）。真正要解决的「一步一批太吵」归**姿态和规则**管——那两样是**人在动作发生之前定的**，而不是模型在动作发生那一刻要的。差别在这儿：一条规则是人写的，一次预批是模型要的。

## 第 20 段 · 插件与场景包

要装的东西都做完了，才谈得上「打包分发」。

- [x] [Plugin 清单](../product/requirements/modules/plugin/manifest.md) → `plugin/` — 函数进不了清单
- [x] [Plugin 安装](../product/requirements/modules/plugin/install.md) → `plugin/` — 装 ≠ 启用，失败整包回滚
- ~~[x] 插件目录源 → `plugin/plugin/` — 只产**待校验草稿**，不运营商店；每项带具体提交号且**不可执行、不占权限**；分支名一律拒；默认不后台拉取 → `plugin/`~~ — 2026-11-29 随 [113-7 瘦身](slimming-batch-113.md) 零消费者整删（`PS-01` / `PS-02`），分册已移除
- [x] [场景包](../product/requirements/modules/scenario-pack/pack.md) → `scenario-pack/` — **官方编码包必须贡献 Git 只读探测、按符号检索、`.ipynb` 按单元格改、写后格式化**（各一个工具，执行器是插件）；官方研究包贡献网页抽取默认配置与探索者技能集。贡献的工具**仍走同一本目录同一道门**；执行器缺了报不可用而**不从闭集里消失**；包不能关硬拒绝。这几样**不写进横向模块**——写进去就等于把编码产品壳打进 SDK。**现在从公开入口装得进去**：`sessions.create({ pack, executors })`，包的 config 作一层进配置链（App 压得住包）、贡献的工具进那唯一一本目录、模型的名单和 Character 天花板都算上它们（原来两处都只从系统闭集算，所以「能被模型点名」当时只在脚本强制点名时成立）；「哪条会话看得见」由开跑那一刻求交答，因为目录只有一本。装不上就在建 Session 那一刻失败。**`roster` / `planning` 接上了**：原来两样都只到「registry 报得出」——`roster()` 回一串纯数据、一份 Character 都没有（而第 3 步写的正是「实体仍是 Character」），`planning` 则没有任何一处读它，于是「分配角色和任务」没有可分配的对象。现在绑包那一刻每一槽落成一份档案，**身份按包分**（两个包各带一个 `coder`，表上是两份）；`writes: false` 落成 `posture.sandbox = "read-only"`（用已有那档，不另发明词）；认不出的技能名**照实报**而不是失败或静默丢掉（包的依赖那栏里没有技能，技能可能装在绑包之后）；`planning.planFirst` 接到「不点名时用哪一档」上，而**点了名的照点的算**。公开入口是 `runtime.sessions.rosterOf(ref)`，里面那几个引用正是 `dispatchSubagent({ characterRef })` 收的东西。9 条关键断言各做过变异测试，全杀。**写后诊断回灌（2026-09-30）**：编码包第五样 `coding.diagnose-after-write`（可选缝），`config.workspace.diagnoseAfterWrite` 默认关；开着时 write / edit 落盘后同一次执行里经同一道门调它、正文拼进写入观察；SDK 不内置语言服务器。见 [`coding-diagnose-after-write.md`](./coding-diagnose-after-write.md)；**2026-10-18 改成交回命令**：执行器只回一条命令，SDK 核过再经命令审查去跑，回执挂在写入的调用上，开关删掉（包声明 + 执行器在就查），见 [`coding-diagnose-command.md`](./coding-diagnose-command.md)；**2026-10-19 按标记认**：包里标了 `afterWriteCheck` 的那一样才是写后检查，不按名字认，一台 Runtime 里几个包都带得了，见 [`after-write-check-marker.md`](./after-write-check-marker.md)

## 第 21 段 · 隔离评审

- ~~[x] 隔离评审 → `orchestration/` — 默认关，次数为零~~ — 2026-11-29 随 [113-7 瘦身](slimming-batch-113.md) 零消费者整删（`PS-12`），分册已移除

## 第 22 段 · 旧消费者迁移

- [x] [迁移约束](../product/requirements/programs/migration.md) → `不新增包` — 旧调用链能删掉才算迁完
---

## 顺序为什么这么排

几处和直觉不同的地方，写在这里免得下次又改回去：

1. **Session / Run 在模型调用之前。** 调用尝试挂在 Run 上，Run 才是可能计费、可能产生副作用的边界。先做模型调用会长出第二套执行账，后面 Agent 和副作用链都得推倒。
2. **「引用与发布」在 Tool 之前。** 工具调用要求大正文进资源引用，没有引用就会有人把整个文件塞进事件里。
3. **副作用门（第 6 段）必须整段做完再碰任何写入。** 补丁、命令、数据源改写、对外投递、MCP 调用都是它的下游。先做任一个下游，就会在那里自建一套审批。
4. **模型出网不过副作用门，工具出网过。** 所以「只调模型」可以排在副作用门之前。这一点在 `engines/agent/modes.md` 里是明写的（两者分开计数）。
5. **上下文那 7 项（第 8 段）在 Agent 之前。** Agent 循环要用打包结果；反过来先做循环，打包会被塞进循环里，之后拆不出来。
6. **原子存储在第 1 段，用它的项散在后面。** 存储本身是 Host 能力，越早越好；真正需要跨重启的功能（幂等键、检查点、任务图、长会话）在各自段里。
7. **模型目录排在「一次调用」之后。** 最小调用路径用用户明确给的 endpoint + model 就够；目录是用法①作为完整产品才需要。
8. **有限函数在主干之外。** 它是独立产品层（用法②），不是 Agent 的前提。真有消费者要类型化函数时提前插进来，理由写在切片合同里。
9. **长期 Goal 在任务图之前。** 吸入一张本地 DAG 可以没有长期 Goal；任务计划器只吃已确认 Goal 叶子，完整路径 Goal 必须先在。
10. **投递在编排入口之前。** 入口里的创建/等待可以先做；发送/注入的写主人是投递，整册打勾不能早于信封。
11. **工作台（第 15 段）几乎最后。** 它依赖 Run、副作用链、Tool、Agent、存储和资源引用；提前做会到处补前提。
12. **插件与场景包在能力定型之后。** 它们打包的是前面所有能力；能力没定型，清单和安装合同会跟着反复改。
13. **场景验收不是功能，也不占包。** `✅` 按该场景分册的验收跑闭环，可以薄于同段每一项都 `[x]`。场景要的那几项没成立就回去补，不要在场景里补第二套实现。

## 桌面证据

**这一笔单独记，因为它是证据缺口，不是功能缺口。**

上面 5 项（网络放行、原子存储、能力是否可用、应用身份与幂等、审计与错误）的**逻辑完成门都验过了**：Node Host 上有真实证据，Rust 侧同一套语义有 25 条测试（含真实钥匙串上的凭证往返）。缺的是**桌面这条路自己跑一遍**——Tauri Host 的密钥来自钥匙串、命令走原生进程，和 Node 的文件密钥是两条独立路径。

按 §7.4/§7.5，真实 Host 证据是地板、消费 App 的生产调用链是要求。所以这笔债说清楚：

| 缺什么 | 归哪 |
|---|---|
| ~~凭证的钥匙串往返~~ | ✅ **已补**。`credential_*` 从 `#[tauri::command]` 抽成 `credential.rs`（命令层只剩三行转发），`crates/prologue-host-tauri/tests/credential.rs` 在**真实钥匙串**上验了写 / 按版本换 / 删 / 空字节不静默清除；四个变异全杀（含老那个「空字节当成清除」的空转）。现状：测试条目落在测试服务名 `prologue.test.credential`、用完即删，钥匙串开不出来测试失败、不跳过 |
| Runtime 握手、能力回执、身份隔离在**真的桌面 App 里**跑一遍 | 第 15 段 · 工作台。消费 App 那侧现在**没有 tests 目录** |
| 审计投影在桌面上的脱敏输出 | 同上 |

**不把这三行算进上面那 5 项的完成门**——它们各自的逻辑门确实验过了。但也不假装桌面这条路已经有证据：`[x]` 说的是「这一册的逻辑门过了」，桌面证据在这一节里单独欠着。
