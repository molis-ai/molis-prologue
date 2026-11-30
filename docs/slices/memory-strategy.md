# 记忆策略首期：分类矩阵、持久候选与有界召回

> **2026-11-29（113-7）：** 本页描述的`memoryStorageFormat: "indexed-v1"`、`mountMemory()`、`NodeRecoveryCloseFailure` 与恢复句柄的前后双轨复鉴已被替换为所有 kind 共用的单一 SQLite 引擎、幂等的 `closeStorage()` （见 [`slimming-batch-113.md`](./slimming-batch-113.md) `PS-09` / `OM-C18`）。**2026-11-30（113-7 `HP-32`）：** 下文的 Node 离线恢复入口（`openNodeRecoveryInspection` / `openNodeRecoveryMaintenance`，即 inspection 与 maintenance 句柄）已整体删除，替代见 [errors-exports 换包清单](./slimming-batch-113-work-swap/errors-exports.md) A2。下文保留原文作历史记录。

## 2026-11-29 第 113-7 批瘦身更正（优先于下文旧条款）

[瘦身合同](./slimming-batch-113.md)（`PS-11`、`OM-M03`/`M04`/`M08`/`M09`/`M10`/`M14`/`M16`、`XC-P21`）已在本模块落地以下变化；下文历史短合同中与之冲突的句子失效，不再逐段改写：

- **决定对账删除**：`memoryCandidates.reconcileDecision`、取消回执与 `cancelled` 候选态已删除；待决候选（含半途占用的决定）可直接 `discard` / `expire` / `purge`，删除预览把它列为普通可清除项。关闭一条已占用决定的候选时，先用正式写主人自己的 CAS 封住该决定的正式目标（创建地址留无正文墓碑，未动过的替换目标前进一版），另一 Runtime 迟到的提交因此失败、不留正式条目（底线 #4）；已提交的正式条目保留由 App 决定。封存只在这条候选自己已获准、可撤权中止的删除检查下提交，不再向 App 为正式条目另要一次 `delete`（正式条目并未被删除）。替换封存保留正文、元数据与 `updatedAtMs`，只把领域版本前进一版：仍持有旧版本的读者/编辑者下一次修改会得到 `STORAGE_CONFLICT`，该条历史（含导出）多一条与当前相同的修订。创建封存的无正文墓碑不带 `sessionRef`，不会出现在 Session 删除预览里，且保留的身份照样挡住 `expectedAt: 0` 的迟到创建。恢复的策略晋升若被重跑的策略 hold 或拒绝，占用在未提交时 CAS 释放回无决定的 pending，人仍可接受。旧 `cancelled` 候选按 `discarded` 读出，正式记录上旧的取消屏障操作被忽略。
- **owner coverage 删除**：`verifyPurgeCoverage` 已删除。清除时只有在调用方点名的身份上保留了已清除墓碑才幂等返回 `already-absent`；点名身份上什么都没有（含点错 scope/owner）报 `STORAGE_NOT_FOUND`，不报成功。Session 选择清除只做一次 purge-inspection 授权，同步当前检查仍随每次删除派发。
- **策略晋升改原子**：`memoryPromotion` 为 `{ policy, version, decide, onPromoted? }`，删除 `undo.prepare` / `undo.record` 与 `MEMORY_PROMOTION_RECORD_PENDING`；推断或无来源候选能否晋升由 App `decide` 判断。恢复一条已占用的策略晋升时，正式写主人在新提交前重跑已登记策略（名称、版本与 `decide`），崩溃后改了策略不会提交旧批准。
- **策略动作 7 → 3**：`read | write | approve`；删除不受矩阵拦截。授权请求另带细粒度 `operation`（`save`/`propose`/`accept`/`promote`/`read`/`manage-read`/`delete`），App authority 可据此只拒删除。`manual` 预设因 `write` 涵盖提议而允许 propose；`deniedActions: ["read"]` 同时关掉管理读。`read.unclassifiedModes` 删除，缺分类条目按同配方 explicit/task 模式可读。
- **装配不再因可选件缺失失败**：提炼器、晋升策略未装配只在调用时 `unavailable`；任何配置的预算都执行（删除 `enforcedBudgets` 拒配）。
- **形成与召回放宽**：草稿逐条独立校验，每条被拒草稿都是可见的 `rejected` 项（未声明槽按位置记 `#<序号>`），`maxDrafts` 默认 16（`config.memory.formation`）；来源按不同目标逐个解析，结果不一致即拒绝；引文按空白/全半角归一比对；关键词保留两字符技术词，上限 `config.memory.limits.maxKeywords`。
- **同血缘子代理**：子代理 Run 可读（不可写）祖先 Session 的 `sessionRef` 记忆，其它 Session 仍关闭。
- **App 权限口 8 → 1（`OM-M03` 授权部分）**：`MemoryAuthority` 只剩 `authorize(request) → { allowed, revoked? }`（及 `defaultContext`）。删除 `assertCurrent`、`authorizeEach`、`authorizeRecall`、`authorizeManagement`、`authorizeAdoption`、`authorizePurgeInspection`、`assertPurgeInspectionCurrent` 与 `readInput`。请求为封闭只读形状 `{ appId, action, operation, origin, context, scopes, refs?, purgeSelection? }`，不含正文、分类与证据；撤权用 `revoked: AbortSignal`，在返回与提交前同步检查。`origin: "model"` 只能 read / propose，approve、正式写入与删除由 SDK 在问 App 前拒绝（底线 #5）。未传 authority 时记忆照旧不可用；App 显式传 `createLocalMemoryAuthority()` 才得到单用户本机记忆，未给分类时只在这时套用 `DEFAULT_MEMORY_TAXONOMY`（默认配方读 explicit + task）；`manual` 预设不变。
- **读路径单次授权、单次读取（`OM-M01`）**：每次操作向 App 问一次；list/page/recall/预览在读存储前按范围问，之后逐条只走 SDK 规则；删除初次许可后的持久重读、第二次与最终全集许可、两轮恢复、canonical 二次刷新与 `stableStringify` 逐字段比较。`storageCost` 脱敏随回调一起删除，物理成本照实报告（`OM-M13` 的这一部分）。
- **读路径法医删除（`OM-M05`）**：行解码只核对形状号、行身份/scope/owner 与读取用到的字段；不再重算业务 key 摘要与候选创建 ID、不再逐行校验 meta/lastOperation/创建意图，修订历史在 `history`/`restore` 时才校验。整范围读取遇到读不了的单行跳过且不改写。

- **单表 `MemoryRecord`（`PS-11` / `OM-M06`）**：候选与正式记忆合为一种记录、一个存储 kind（`memories`）与一个写主人，`status: "candidate" | "active" | "disabled"`（paused 并入 disabled）。`candidate → active` 是同一记录上的一次 CAS，只由人（accept）或 App 登记策略（promote）触发；删除跨表晋升账本、预占、决定封存与 `memory-candidates` registry。旧两表数据不迁移。

尚未落地、仍待后续刀的部分（平铺 `AgentStartInput.memory`、`expectedVersion`/`operationId`/`reason` 改可选等）见瘦身合同原条款。下文凡提到上述已删除回调、二次复读、逐行法医校验、候选与正式两表、预占 / 封存 / 补交关联、paused 状态的历史条款均失效。

## MEM-10 / MEM-11 / MEM-19：单条有界版本、恢复与版本化导出导入 v2（2026-11-14）

**本刀合同。** 消费 App（Molis Work 第 31 批）落齐 Memory P1 单条版本恢复、结构化导出导入 v2、单写主人收口与通用关联对象条件。

1. **有界历史与指定版本恢复（MEM-10、MEM-19）：**
   - 正式记忆记录本身是历史正文的唯一写主人（shape 9）：每次领域版本推进（`update`、`setMeta`、业务 key `replace`、候选 `settleInto`、`renew`、`restore`）在单条加密记录内保留有界历史快照 `revisions` 并推进 `prunedThroughVersion`；窗口上限由 `config.memory.maxRevisionsPerEntry`（或 `config.memory.limits.maxRevisionsPerEntry`，默认 `DEFAULT_MEMORY_MAX_REVISIONS_PER_ENTRY = 20`）控制。
   - `memory.history(ref, options?)` 在 `management` 用途与当前 `manage-read` 授权下返回 `{ ref, scope, owner, key?, currentVersion, prunedThroughVersion, revisions }`。
   - `memory.restore(ref, { version, expectedVersion, operationId, note?, signal? })`（及批量 `preview` / `mutateBatch` 的 `restore` 动作）在当前管理与保存授权、版本 CAS 下将正文/出处/标签/元数据恢复到保留窗口内的指定版本并生成新领域版本，保留当前 `paused` / `disabled` 状态；已裁剪版本（`version <= prunedThroughVersion`）明确报 `MEMORY_REVISION_PRUNED`，不存在版本报 `MEMORY_NOT_FOUND`。
   - `remove`（墓碑）与 `purge` 清空 `revisions` 与 `prunedThroughVersion`，不残留历史正文。
2. **版本化导出与有界批量导入 v2（MEM-11）：**
   - `MEMORY_EXPORT_VERSION = 2`：每条导出项携带 `key`、脱敏后的结构化 `meta`（含 `classification`、`namespace`、`kind`、`source`、`basis`、`appliesWhen`、`evidence`；不含跨机无效的 `sessionRef` 与旧 `appliesWhen.goals`）及 `state`（`active` / `paused` / `disabled` 及其脱敏原因）。
   - `assertPackageUsable` 与 `importMemories` 只接受 `version: 2`，未知版本（含 v1）整包拒绝，零兼容读取；写前统一检查 `maxEntries`（或 `limits.maxEntries`）与全量内容门，超界时零写入。（2026-11-29 `OM-M15`：SDK 不再设默认 5000 条上界，App 不传就不设；单条形状不合法只跳过那一条并记进回执 `unreadable`，不废全包。）
3. **通用关联对象条件（`appliesWhen.objects` / `facts.objects`）：**
   - `MemoryMeta["appliesWhen"]` 与 `MemoryCallerContext["facts"]`（含 `AgentStartInput.memory.facts`）支持通用对象引用 `objects?: readonly { plugin: string; kind: string; id: string }[]`，在唯一访问门按结构求交匹配。

当前交接（2026-11-07）：按用户要求，将现有已验证增量保存为本地提交，结束本轮继续实现和测量。暖读组合的工程结果见文末；性能与完整 V0 未验收。未完成事项统一转入消费仓 Molis Work `specs/BACKLOG.md` 的 BL-1054～BL-1060，跨仓依赖和原完成门保留，不因入 backlog 变成已完成或自动降为后续版本。下文“未提交”等均为对应日期的历史记录；本次授权仅解除本地提交限制，不包含推送、正式换包、Full/180、新采样、付费或真实 Home 操作。

## MEM-40 冷恢复的归属覆盖与固定 Session 选择

**2026-10-25 实施前合同。** 准确主线基底 `0ff107a616efd88e4e489727cf6f2b00581992a7`。消费 App 恢复旧 Home 时，需在关闭原件所属 Session 后继续发现、清理原 Memory，并在项目 Ledger 收尾前证明不存在未知归属；不能为此启动普通 Runtime，不能把 scoped 页穷尽或全库采用验证冒充 metadata coverage。沿原 Node inspection/maintenance 接出已有 Memory 能力，同一 PR 完成，不新增扫描器、状态机或跨项目执行阶段。

（2026-11-29 已被本文顶部「第 113-7 批瘦身更正」取代）两个 Node handle 增加 `verifyPurgeCoverage(MemoryPurgeCoverageInput)`，只复用原 `createMemoryPurgeCoverage` 与 Registry `scanIdentities`，保持 status/issues/cursor/exhausted 及原分页语义；unknown owner/header/shape 为 needs-reconcile，不交 owner/ref/正文。`NodeRecoveryInspection.previewMemoryPurge` 扩为已有 `MemoryPurgePreviewInput` 的互斥 scope 或 Session selection；两个工厂的 memory 输入增加可选 `purgeSelections`，在首个 await 前校验、复制并冻结原 `{kind,sessionRef,operationId}`。`NodeRecoveryMaintenance.purgeMemory` 可带同一 selection，原 owner 沿 `prepareSessionPurge` 核原 tuple 和 canonical binding；无 selection 的 scoped 行为保留。

新权限必须同时有原 `authorizePurgeInspection` 和同步 `assertPurgeInspectionCurrent`。工厂保留这两个真实 callback 并叠加本实例 current/取消/close；缺任一口在扫描前拒绝，异步或非 void current 拒绝。adoption、普通 management、scopes 或 person 标识不授新权限。coverage 的 knownScopes 必须属于打开时固定 scopes，App 专用 callback 仍核原 operation 与可信完整关系集。Session selection 必须属于打开时集合、通过本 purpose 的当前许可；entry delete policy/authority 与固定 scope 仍求交。Session 删除仍另受 sessionPurges 原 preview 集合限制。

Session 选择只认严格 canonical sessionRef，包含 raw、missing/purged Session 绑定的原件，不把 source/evidence 当绑定。匹配但 scope 未授权的原件不能静默过滤为完整页；不相关身份不交付。selected purge 的 cleared 仅可在 App 同一持久原决定完整 tuple/current 授权下收口；absent、错版本、错 selection、未决候选仍拒绝。SDK 不从墓碑重建 operation、Session 或 domain version。

所有页保留原扫描后最终授权、metadata page.verify 和最后同步 current；外层不能在页复核后新增未经复核的异步授权窗口。覆盖 metadata 空页、已清条目、未选条目的末次等待变化；变化拒绝并由调用方重新开始，不能用后一页抹掉 earlier partial。打开与关闭不运行恢复/接续，纯读取零写；明确 purge 只进原 owner/Host CAS。close 阻断新操作并等在途结束，取消/撤权后不交付旧结果；已提交副作用按原决定对账，不宣称回滚。

**同句柄关闭失败重试。** Home 父 owner 必须等 SDK 实际清理成功才归还执行借用。inspection/maintenance 的首次 close 永久取消原实例，等待在途工作，然后关闭原 reader/store 并清零原 key；清零失败不得把 rejected Promise 永久当作关闭完成。后续显式 close 只重试同对象尚未完成的资源处置，成功后幂等；stop/closed 不复位，不重新打开 factory、读取 key、恢复读写或调用 App 发布。NodeExistingStorage 已在清零前禁读，清零失败仍保留原 key 字段可再次处置；ScopedStorage.close 的写屏障本就幂等。仅修改两处工厂 close、原合同/README 与真实公开 Node 测试；真实 Buffer.fill 一次失败后验证同 key 最终清零、在途先收敛、拒后操作始终拒绝及磁盘不变。App 的借用与发布重试仍由 App 原主人负责。

当前必须的是以上公开窄接缝。完整可信的同 Home、同历史 T1 Catalog 原计划已固定 raw/unindexed Session 的 parent_run、owner 与拓扑关系；消费 App 只将原选集与 T0 exactRef、当前 preview/CAS、Index 存在性及固定 owner 求交，不按 T0 当前图扩选。恢复原删除不额外要求旧 T0 parent 已 terminal，也不启动旧 pending Run；SDK inspectSession preview 本身不承诺拒绝历史 pending。没有可信 Catalog/Index 原关系的独立 raw Session 终止事实仍为 unknown，不能猜 owner。本刀不新增关系分页、terminal 读口或伪造 App Index。无新 package/module/slot/Host协议/表/registry/锁/通用 Runtime。权限、原选择和CAS不可配；Node Host沿原口，App提供策略、范围、原选择和当前许可，用户确认留在App，分页限额沿现Memory配置。

允许路径：composition/plugin/node-recovery-* 与必要同职责接线、composition/core/memory-owners、memory/core 原 recovery-inspection/purge-preview/purge-selection/access/index 类型与Port、runtime/core/registry-store 原 scanIdentities 的只读依赖与 RegistryReader 接线、node及现Memory公开出口，相关模块README、本合同、生成API快照及直接真实Node测试。原算法尽量不动，不改App/vendor/质量门。验证：真实非空隔离Node的coverage所有页/未知owner/坏header/shape/无权限零扫描；两类selected原件在active/archived/purged/missing Session下发现与删除、source-only保持、旧scoped回归；原决定重试/cleared与absent/CAS/未决候选；最后授权等待撤权/取消/close/输入篡改和metadata空页/cleared/未选变化；读取与未选全文件字节保持。随后原types/build/API、准确基底ratchet、干净安装公开消费者和完整quality，构建遵守统筹FIFO。未完成这些之前不宣称可交付；SDK工程证据不替代App完整MEM-40或用户验收。

本次冷接缝的本地工程验证：固定 Node 24.14.0 / pnpm 11.9.0，完整原 quality 的类型、build、API、精确 `0ff107a616efd88e4e489727cf6f2b00581992a7` 棘轮、370 份文档链接、门禁自测、70 文件 723 项、原干净消费者与 Cargo fmt/clippy 通过；另 6 文件 137 项恢复影响面通过，其中新增冷入口 23 项。独立安装的公开包另实跑无正文 selection、两种冷 handle 的 coverage、原完整 tuple 重开与未选原件保留。首轮缺 dist 的两项夹具失败、固定 PATH 缺 Cargo 的中断及后续补齐记录均保留，未作通过证据。未运行外部模型、浏览器、真实 Home 或 App MEM-40 完整恢复；这些 SDK 证据不替代消费 App 接线和用户验收。

关闭重试的最终补验（2026-10-25）：生产修正 `328329e0`、测试类型修正 `54bff7db` 上，相关 6 文件 139 项通过；独审在同一公开 Node 入口注入真实 key 清零单次失败，确认并行 close 共用在途 Promise、第二次 close 只重试原资源且成功、后续关闭幂等、读写和授权永久不重开。准确 `0ff107a` 基底的原 `pnpm quality` 再次完整通过，70 文件 723 项、类型/build/API/棘轮/文档/原干净消费者及 Cargo 检查均保持；新 tgz 的独立消费者验证固定选择、coverage、原决定重试，并再次验证同句柄关闭失败恢复。日志 `/private/tmp/prologue-cold-close-finish-quality-20261025.log`、`/private/tmp/prologue-cold-close-finish-consumer-20261025.log` 和 `/private/tmp/prologue-cold-close-finish-installed-close-20261025.log`；独审 `/private/tmp/prologue-memory-c63-independent-review-20261025.md`。旧检查因测试 spy 类型与沙箱回环端口权限失败的日志保留；同 Node 的最小回环对照证实未授权 listen 为 EPERM，授权后 HTTP 和原失败文件通过，未放宽超时或断言。此处只关闭 SDK 资源处置缺口，App 父 owner、Ledger/Catalog 发布以及最终采用恢复仍待各自验收。

## 单 Session 清除与 owner 归属覆盖

**2026-10-25 独审后的必要修补。** 22d79b9 的公开包证明：旧 metadata 缺 revision 或公开写入 revision 2 的 Session 绑定会被当作不相关；本页最后授权等待内 metadata 变化也可能交旧完整结果。现统一收紧原 assertMemoryMeta 的 canonical Session ref 校验（含候选及 deletedIdentity），新坏输入拒绝，旧坏原件由原 decoder 报 partial/needs-reconcile，不按 id 猜选中。新 exact preview 与 owner coverage 在最终授权后，沿原 Registry 有界 metadata 页复核全部实际扫描身份/版本，包含未选中、清除及空页；变化明确 STORAGE_CONFLICT，调用方从头重取。只增加原扫描结果携带的本页复核能力，不增全局锁/epoch、循环重试、正文读取或持久账。授权/取消在复核等待后再次同步检查；承诺是每页有限复核与 App hold，不是多页或跨记录原子快照。正文 update 反例只证明版本合同，目标重新绑定的 SDK 反例不能声称已经绕过 App hold。

Session inspection 原主人另保留每次 exact/termination 页的版本证明，Node 外层在最后 authorize 等待后再调用它，再复核 current/取消/close。覆盖 present/absent/purged 及 termination 页内已排除项与空页，不删除原权限检查、不启动恢复、不复制 Session 状态。Runtime shutdown 后只读 coverage 的生命周期扩大未冻结，本修补不纳入。允许沿现 Registry/Memory/Session/composition 相关文件、短合同/README、API 快照和真实 Node 回归修改；保留原独审红材料，最终构建按统筹槽顺序执行。

本次修补工程证据：同一公开修复探针在原 22d 包为 6 红/6 绿，新包为 12/12；原能力探针继续 3/3。源码定向影响面 16 文件 293 项（本次各文件最后结果汇总，非全量一次运行）通过，类型/build/API/结构及精确父棘轮通过。Runtime shutdown 只读项未纳入、不计 pass；未知历史 owner 仍明确阻断，metadata coverage 不证明正文/decision 健康，跨页仍靠 App hold。原独审和首轮夹具失败日志保留。未跑全量、模型/付费网络、真实 Home、浏览器或消费 App 旅程。

**2026-10-25 已冻结合同。** 沿 Memory 与 Registry 原主人补齐 Molis 清除范围与归属覆盖（App spec eb8004d）。旧 Session 原件没有 App Index 或 Session 已缺失，仍须按 canonical sessionRef 找到；纯 source/evidence 关联不属于选择。项目清除须证明全部现存 Memory/候选元数据 owner 都在可信 App 关系投影中；无法归属的历史原件明确 needs-reconcile，不猜项目或逆 hash。

（2026-11-29 已被本文顶部「第 113-7 批瘦身更正」取代）原 bindMemory.previewPurge 增加互斥 selection={kind:"session",sessionRef,operationId}；原 scope/owner/sessionRef 模式不变。MemoryPurgeOptions 可带同一 selection，同时必须给精确 identity、原 domain expectedVersion、子 operationId。新 authorizePurgeInspection/assertPurgeInspectionCurrent 明确区分 session-preview、session-purge、owner-coverage；缺任一口在扫描前拒绝。实际删除仍经原逐 entry policy/authority、owner 队列、domain version 和 Registry/Host CAS，selection 仅供受限 delete 授权，不授创建/修改/接受权限。交付及提交前同步复核撤权和取消。

（2026-11-29 已被本文顶部「第 113-7 批瘦身更正」取代）bindMemory.verifyPurgeCoverage({operationId,knownScopes,limit?,cursor?,signal?}) 只返回 status/issues/cursor/exhausted，不返 owner、ref、正文或数量。它沿现 scanIdentities 证明 metadata owner/shape 覆盖；选中对象才经原 decoder 检查 pending decision/reservation，不能称全库正文健康。Session 扫描内部按合法 header 地址 get，再从 row.scope/owner 重算完整地址核对，不从点号推业务归属。坏 header、地址冲突、未知 shape 不当空。游标绑定 caller、原 operation 与完整 knownScopes/selection；关系集变化须重取第一页。Host 游标不是快照：App 持目标 hold，合法新写先记不可重绑定关系，不可跨变更丢页，也不可用最后一页覆盖先前失败。

新 selection 删除遇 absent 失败；canonical cleared 仅在 App 对同一原持久计划完整 tuple（ref/identity/expectedVersion/parent+child operation）授权且当前有效时允许原操作重试收口。墓碑没有 Session/operation，SDK 不捏造这种证明，不以 Host version 代替 domain version，不加删除 registry。旧 scoped absent 行为不变。

允许改 memory/core 对应选择/扫描/权限/清除主人及 api、runtime Registry 既有 scanIdentities/inspectIdentity 窄口、composition 原 bindMemory/owners 接线、模块 README、本合同、API 快照与聚焦公开测试。无新模块/槽/Host 协议/全局 owner dump/registry/锁/通用 readonly Runtime。匹配、授权、CAS 不可配；Host 沿原口可换，App 传原决定和可信 scopes，用户确认及归属判断归 App。回滚新接线不改 shape。公开 Runtime+真实 Node 验旧无映射绑定、source-only 保留、未知 owner 阻断、无权限零扫描、晚撤权、混合 selector、游标变更、坏 header/shape、未决候选、实际删除绑定/版本/原决定重试/absent/取消/CAS；复跑原 scoped 与相关 purge、类型/build/API/结构/精确父 ratchet。全量由统筹统一，局部证据不替代 App 旅程。

局部工程验证：公开 Runtime + 真实 Node 新覆盖 19 项、原 scoped preview 17 项、inspection 36 项（含 active/archived 原件零写）、maintenance 13 项，另原 mutation/Session purge/Registry/management/candidate settlement 100 项及结构/公开面/Host 调用点 20 项通过；均是本树影响面，不是完整 quality。跨 Runtime 的后继修改使旧删除 CAS 失败，成功提交为零，后继正文/版本保留；物理删除已完成但最后 await 撤权时拒绝交付，恢复同一原决定可凭 canonical cleared 收口。metadata coverage 对 pending acceptance 仍只证明 owner/shape，选中预览与实际删除继续拒绝未决决定。类型、build、API、精确 4ac 父棘轮与文档链接检查通过。干净安装最终公开包 3/3；同探针在原 4ac 包 0/3，分别缺 exact selector、coverage 方法和 archived 状态字段。未跑全量、外部模型/网络、真实 Home、浏览器或 Molis 全旅程，不能称 App 清除完整性已验收。

## MEM-40 目标维护装配

合入 `f1753ec8` 的 Host 全库认证后，恢复读取/维护沿 Host 内部 existing-only 读取边界持有关闭状态和 key；普通 NodeStorageReader 不再暴露 inspection 生命周期。仍复用原分页/解密及同一 NodeStorage CAS，只有维护实例自己的 claim 可以进入写段。主线全库认证保留独立清单与原 keyRoot，其权限不替代此处固定 scopes 和 App 屏障；详见[共享 Host 边界](host-storage.md#node-离线全库密封认证c2-sdk-inspect)。

**2026-10-25 固定 App Index 写口补齐合同。** SDK purge 后，App 的原 SessionIndex 主人仍需删除自己加密正文中的副本；现维护入口没有它所需的存储写口，不能为此重开普通 Runtime 或 NodeHost。只给原 `NodeRecoveryMaintenanceInput` 增加可选 `appStorageKind`，沿 inspection 的 storage segment 校验并禁止 SDK owner 分隔符；打开时冻结一个 App kind。输出 `storage` 仅为 `Pick<HostStorage, "get" | "list" | "readSecure" | "commit">`，未装 kind 或跨 kind 一律拒绝，不给 remove/purge/commitBatch、任意 registry、路径或 key。App 仍拥有 Index 解码、单写主人/adopting、选中目标和清理语义，SDK 不识别消费方字段。

每次请求先复制 kind/id/metadata/body，再进入同一个 `perform` 权限、取消、current 与 close 生命周期。读取最后一次异步授权后再同步复核；readSecure 被拒绝交付时清零自有正文。commit 在最后授权等待后同步核对 current，再调用现 NodeStorage.commit 的同步 CAS/I/O 段，不另开写链；正文先复制，成功或失败都清零私有副本，不改调用者 bytes。派发后的提交不可假称回滚，旧版本、缺/坏 key、未决 CAS 沿原 Host 错误，交付失败后由 App 原决定对账。

独审公开探针另证明 `structuredClone` 不隔离 metadata 内 TypedArray 的共享背板；最后授权等待中改字节会改变落盘。窄修采用原 Node envelope 的 metadata 浅拷贝与 JSON 持久化表示，在首个 await 前冻结实际可持久化内容；保留 Date、TypedArray、未定义字段等原 JSON 语义及安全的序列化失败，不收窄公开 metadata 类型、不新建递归 clone。加密正文仍单独自有复制与清零。原探针红材料保留，修后须同探针复验。

该 P2 已独立提交 `3c08f9d25d5f074b141af5e6627405624c35a3eb`。同一公开独审探针在修前复现 13/14、修后 14/14，合并 Host 主线后仍 14/14；新增 JSON 表示/SAB 和安全序列化失败回归连同原 App storage 24 项通过。后续合并补入两项真实目录边界回归，共 26 项及原恢复影响面复验通过，细节见[Host 合并证据](host-storage.md#node-离线全库密封认证c2-sdk-inspect)。原独审报告、原失败及复验日志各自保留，不把作者复跑当成新的独立 no-findings 结论。

这是当前必须的既有 Host 窄口接线，不新增模块、槽、锁、持久表、阈值或普通启动分支；固定 kind、当前授权、CAS、无自动恢复与密钥保管是硬边界。App 传 kind/目录/授权和原 Index 主人，Host 实现沿原口，终端用户的确认与重试留在 App。允许只改维护装配及必要同目录职责文件、Node 公开类型/API、composition/Host README、本合同和直接测试；不改 Memory/Session 选集、协议或普通 Runtime 恢复。回滚该附加装配口不改持久格式。

验收用公开 Node 入口及临时非空加密 App index：无 kind/跨 kind/SDK kind 拒绝零写；授权最后等待期间撤权、取消或 close 时零提交；输入在等待期间变更不能换目标或正文；成功 CAS 后重开可见新状态，旧版本冲突保留后继。原有效 retained 测试复验未选 SDK Memory/Session/board/queue 等原件字节不变。只跑定向影响面、types/build/API、精确父 0b33 棘轮和文档检查；完整 App Index 投影、T0/T1/T2 冷清理及 MEM-40 完整交付由消费方单独验证。

本次局部工程证据：Node 24.14.0 / pnpm 11.9.0 下新 App storage 22 项、原 maintenance 13 项/retained 3 项/inspection 41 项、Host 存储与跨进程 CAS 11 项、结构/公开面/调用点 20 项共 110 项通过。新口从公开 Node 入口访问真实加密文件，含共享正文快照、最后许可等待拒绝、私有正文清零与提交后撤权再重开对账；只有选中 App index 文件变化。最终微调测试使 kind mutation 确实改到 open 原对象后，22 项与类型复验通过；生产代码未再改。types、build、API、精确父 `0b33ad130b92cbf9891808c7b0c56d0987114c2f` 棘轮、370 文档链接通过。首轮类型检查遗漏测试 spy 的 this 注解，以及夹具对既有 CAS 错误优先级的两次误判均保留原日志，修正夹具而未改 Host 错误。未跑本增量的完整 quality、干净安装、模型/网络、真实 Home、浏览器或 Molis 全旅程；这仍只是 SDK 维护窄口的工程证据。

**2026-10-25 Session 当前状态补齐。** App 原 Index 生命周期决定必须绑定目标 canonical expected_state，不能从 T1 或旧 Index 猜测。SessionInspection 的 present 分支追加 sessionState: active|archived，仅取本 Session decoder 已验证的同一 record；原最后 await 后版本稳定、取消和 Node 当前许可检查不变。purged/absent 不添加伪状态。允许 Session 原 inspection、其 README、当前真实 active/archived 用例及 API 快照；无新入口/状态/配置/恢复执行。该字段是主人事实，不可配；App 仍拥有 Index 决定与用户确认。

**2026-10-25 合同。** 普通 Runtime 启动恢复会将未选 board dispatching attempt 改为 refused，并使到期 queue 尝试派发后写 failed；仅打开旧 Molis 采用桥即可触发，模型调用为零也不能声称无副作用。本片在既有 composition 内提供 `@prologue/sdk/node.openNodeRecoveryMaintenance`，仅装同一 ScopedStorage、Registry、Memory/Candidate owners、MemoryAccess 和 Session lifecycle/purge；不构造普通 Runtime、hydrate、timer、continuation 或 Runtime shutdown。普通 Runtime 启动行为不变。

输入为显式 storageRoot/app、固定 management context/policy/scopes/current authority、`sessionPurges` 原 preview 集合、必填同步 `assertCurrent` 和可选取消信号。Session 集合由可信 App 原计划提供，open 前冻结；同 ref 的不同 preview 拒绝。`purgeSession({ref,signal})` 只使用集合内原 preview，保留原决定重试和 cleaning barrier，Memory 权限不授予任意 Session 删除。Memory 只暴露 adoptStorage、verifyAdoption、previewAdoptionCleanup 和 purgeMemory（精确 kind/id/scope/owner、expectedVersion、operationId）；新清理 preview 由只读入口提供，App 持久计划后再开 writer。

Host 使用现有 NodeStorage 的 existing-only 打开：不 mkdir 根、不新 key、不清遗留 CAS；真实写只由明确命令经过原 owner/CAS 发生。与在线 adapter 的独占锁、先持久 adopting、所有主人收口及最终发布归 App；SDK 不造第二锁、ledger 或恢复状态库。未知、坏记录、缺钥、未决候选和旧版本不能当作成功；普通缺失也不成为清除证明。每次异步等待后及提交前复核取消/close/同步屏障与当前授权；已派发提交不可撤销，失败后沿原决定对账。close 停新命令、取消未派发工作、等在途、关写口和释放 key，不结算其他执行状态。

当前必须是窄装配和必要的共享 Memory owners 接线；可换逻辑仍属现 Host/owner，App 传目录、固定范围、原决定、policy 和 authority，UI 确认与重试由 App。零自动执行、当前授权、CAS、固定 Session 决定不可配置。无新模块/插件槽/通用 skipRecovery、全局 registry、兼容状态或额外资源门。允许路径沿上一片，加现 assemble-domains 中真实共用 owner 装配、目标维护工厂和对应公开测试。真实 Node 验收要覆盖非空未选 board/queue/wait/effect/parked/eligible 接续在 open、选中清理及 close 后正文与版本不变，明确清理/原决定重试、取消/撤权/关闭/未知/冲突；只跑影响面、类型/build/API，最终 quality 由统筹完成。Molis 全主人 T0/T1/T2、SQLite/WAL、真实 Home/模型及用户验收仍不由本片局部证据替代。

当前格式候选的真实 accept 已写正式条目、但候选完成提交失败时，原 legacyCandidateRow 只识别旧 decision.input，导致 adoptStorage 回 current/completed、verifyAdoption 回 complete。修正在同一 decoder：已经解码的 pending 且 decision 存在时统一 needsReconcile，使原采用与新维护都回 partial/needs-reconcile；精确检查与清理预览沿已有拒绝语义。已 settled 的历史决定不因此变未决，不改正常恢复或决定对账算法。以公开 accept 的真实落盘故障保留 red→green，并直接回归原 adopt/verify 消费。

2026-10-25 局部工程验证：目标维护 16 项公开 Node 磁盘测试覆盖非空采用/删除、原决定重试、缺钥/CAS/坏身份、未决接受、取消/撤权/close，以及未选 board/queue/wait/eligible/parked Run/pending Effect 的全文件集合与字节不变。parked 使用现有确定性协议，Effect 使用本地工作区回退准备，未调外部模型；子进程停写后才开维护。相关 Memory 采用/候选采用/preview/决定对账 142 项、Host/Registry/Session 86 项及类型/build/结构/API/棘轮/文档通过。完整 quality、干净包与 Molis 全主人接入由统筹继续；局部结果不表示已解除 App adopting 或完成 MEM-40。

## MEM-40 离线恢复的只读 inspection

**已授权实施边界（2026-10-25）。** Molis 的 T0 非空备份在 T1 删除后恢复时，先保留 adopting，由各主人取得 T1 终止事实，并用目标当前版本形成新的维护决定。SDK 本片只提供读取前置；App 的停 writer、完整副本、SQLite、ledger/Catalog 投影、目标写入编排与解除阻断归消费方。原 T1/T0 零写，scratch 不启动普通 Runtime。完整复制一致性是操作者停写前提，不由 inspection 证明；目标使用上节窄维护装配，不能先开普通 Runtime 再固定来源事实。

**入口与主人。** `@prologue/sdk/node.openNodeRecoveryInspection` 显式接 storageRoot、app、management context、Memory authority/policy/固定 scopes，可选单个 appStorageKind。Host 只读取既有 key，缺失即拒绝；不 mkdir、不创建 key、不清 CAS、不初始化普通 NodeHost/Runtime。App kind 打开时固定且拒绝 SDK 保留分隔符；get/list/readSecure 只供 Molis AgentHost 解自己的 `molis-agent-index-...`，未声明或跨 kind 拒绝。SDK Session/Registry 形状仍由自身 owner 解码，App 不读私有 envelope、key 或 SDK kind。

**2026-10-25 当前许可修复短合同。** 独审在最后异步management授权后撤权时，present拒绝而cleared/absent仍交付，故同一Node入口新增必填同步 `assertCurrent: () => void`，只收紧App既有可信授权、不新增授权。open在任何读取前及最后await后核对；每次perform在等待后交付前与取消/close一起核对，保留原present逐entry复核。返回非undefined（包括thenable）拒绝并消费其迟到rejection，不调用authorize([])或假删除、不改普通MemoryAuthority。App提供可撤权当前许可，测试显式提供受控barrier；无新阈值、槽、状态表或第二执行核。允许本composition入口/README、原Node真实回归与本合同、直接消费者和生成API快照。验收沿原真实Node窗口覆盖present/cleared/absent、空Session/App Index读取、open撤权、错误同步口/thenable、取消与close，前后T1文件集合及字节不变；类型/结构/API/棘轮/build与干净包消费，维护工厂未改不重跑全套或磁盘满。旧d57验证不能充当修后证据。

修后局部工程证据：独立树准确父d57c2f5055d9dcabbeb4d40591a8312203970e2f。先补真实Node读取窗口，present正确拒绝，cleared/absent及空Session/App Index七例仍交付，1/8通过；原red保留。修复后原inspection整文件34/34通过，逐例保留文件集合和字节；首次33/34中的新thenable-read夹具因未产生既有key失败，种入真实非空条目后复验通过，未改缺钥合同。现仓直接消费者只有inspection自身fixture和maintenance两处调用，后者原options已带同步assertCurrent；只定向这两处维护消费2/2，其余11项未选，不记为全文件重跑。根types、SDK build、结构/公开面/Host调用点20项、API快照、精确父棘轮及文档链接检查通过。API仅新增该必填字段；普通MemoryAuthority、维护工厂与原present逐entry检查未变。

最终构建的干净离线打包安装，经公开`@prologue/sdk`/`@prologue/sdk/node`复用原独审probe，仅补真实当前许可callback并另存结果，present/cleared/absent 3/3，三份源目录均逐文件字节不变。日志/命令索引为会话`/private/tmp/prologue-memory-inspection-current-*-20261025.*`；原独审树与材料未修改。构建槽已释放，无浏览器/真实Home/外部模型；未重跑全套、全部Memory/maintenance或磁盘满，也不把d57旧全套通过当作修后结果，Molis采用桥接及MEM-40全主人恢复仍由消费方验收。

Session 提供全 App 有界终止分页及 exact 检查：复用原 purge decoder，返回原 preview、cleaning/complete、canonical version；active/archived 不在终止页，exact 检查可返回目标当前 purge preview。Host tombstone/坏记录不是合法 Session purge，普通 list 缺失不是完成。Memory 按 ref.kind/ref.id + scope/owner 精确检查 present/cleared/absent；present 只返回无正文 purge identity 和 domain version；retained 墓碑须经精确地址与严格 registry 验证才证明 cleared，absent 不证明已清。复用 #101 previewPurge 在无 Runtime 装配中按固定 scopes/sessionRef 找全 target 旧原件，不增加全局 registry 导出。

原 Molis 采用清理预览也改由该只读装配消费 `previewAdoptionCleanup`：沿现 MemoryAdoptionCleanup、legacy decoder、原分页与 MemoryAccess，只选 canonical Session 已 missing/purged 的条目，保留原 tombstone/旧格式规则；不得用全范围 previewMemoryPurge 替代。该类只需要 Registry get/scan 与 Session 观察，无写依赖；本入口将严格 reader 的 scanValidated 接入，不装写主人、不升级旧形状。非空旧孤儿/墓碑页应与原入口相同，读取前后全文件字节不变，撤权/取消/close 拒绝交付。

**失败与恢复。** SDK 已成功但 App 回执失败时，精确身份检查可确认 canonical cleared；App 原决定证明应删，不冒称原回执完成。仅 id marker、缺 key、坏 envelope/version、遗留 CAS、未知状态、未决 candidate reservation 明确失败/partial，不能当空。Session cleaning 单独返回，由 App 保持阻断而不自动续清。读取前后身份/版本和授权复核，取消不交部分成功；close 阻断新读取、等待已发读取、释放 key，不做 Runtime shutdown/恢复。

**复杂度与四层。** 当前必须是 Host existing-only读取、Session/Memory现owner投影和composition专用接线；复用原解密、scope、registry身份、purge decoder、MemoryAccess及分页，不造第二实现。无新模块、槽、持久表、通用readonly Runtime、兼容形状或任意decoder。专用入口本刀只装Node；App选择目录、app、管理上下文、权限和scope，已有Memory limits控制分页；无写、精确身份、当前授权、未知不放行不可配置。确认与重试归App UI。

**路径与验收。** 允许 host/plugin Node读取、runtime/core scoped/registry读取Port、session/core inspection、memory/core inspection/现preview复用、composition装配、node出口及对应README/需求/唯一队列/API快照/定向测试。普通NodeStorage默认构造和写语义保持。真实Node非空独立source/target经公开入口形成原件，再验文件集合/字节零变化，缺key零新建、purged/missing区分、当前domain version、raw SDK Session分页、坏行不可过滤、权限/取消/close。固定Node24.14/pnpm11.9，独立离线依赖，定向Memory/Session/Host及类型/build/API；统筹最后跑完整quality。本片不打包、不改Molis vendor、不触真实Home/模型/浏览器，不据此声明MEM-40完整交付。

2026-10-25 局部工程验证：22 项公开 Node 磁盘测试通过，含原采用清理预览的非空旧孤儿/墓碑结果一致及全字节不变；相关 Host/Registry/Session/Memory 回归及构建后 4 项真实多进程 CAS 通过，类型、build、现役结构、API 快照、质量棘轮和文档链接通过。磁盘满 suite 的 `hdiutil attach` 在本沙箱报告设备未配置，2 项未执行；没有修改断言或申请挂载。完整 quality、干净安装消费和 Molis 接入不属于这份读取证据。

> 2026-10-23，C0 合同已冻结；S1 基础与 S3-A 已分批进入主线，S2 可信来源及 S3-B 最终预算分别交付，**首期尚未验收**。本项已进入 [唯一执行队列](requirement-order.md)，不是第二份 roadmap。
> 需求主人：[Memory](../product/requirements/modules/memory.md)、[写入与召回](../product/requirements/modules/memory/write-recall.md)、[提炼](../product/requirements/modules/memory/extract.md)。
> 消费范围和 MEM 编号唯一来源：[Molis Work 已合并 spec](https://github.com/molis-ai/molis-work/blob/f6b2ff4bfba4f7ceb5aeaf95495a5e41fe85ea10/specs/prologue-memory-strategy/spec.md)。Molis 产品词典、门表、UI、质量样本及采用说明在消费仓维护，本合同不重复定义。

## S2：形成候选的固定替换与保守提示

消费 App 需要用同一次提取保留“修正哪条记忆”、任务适用条件与模型的保守提示。本刀沿现 `memory-extractor → form → propose → settleInto`，不新增模型循环、context 读取 API 或持久账。App 在形成 slot 声明可选 `replacement: { ref, expectedVersion }`，只能是 canonical memory revision 1 与正整数版本。SDK 在首个 await 前冻结，与来源引用、草稿和槽位操作一起进入候选创建身份；公开候选保留同一引用和版本。带 replacement 的候选只能 settleInto 此精确目标，不能改目标、追新版本，或用 accept/promote 另建正式条目。同 scope/owner、跨 kind 的现有替换能力保持；实际写入仍重读目标并核当前权限、来源、期限及唯一正式 CAS。

提取草稿可返回 `appliesWhen: { task }`，仅能补入 slot 原来缺失的 task，或逐字相同；不同 task 拒绝，不推断语义等价，也不允许模型提供 plugins/objectKinds/goals/时间。合并后沿既有 metadata 长度、内容与适用条件门保存。App 负责按当前管理授权读取 learningContext 的 canonical ref/version/body，并将模型关联映射到预先固定的 slots；SDK 不接 App 裸正文作为可信来源，也不另造 context API。固定 slots 重试与额外模型调用计量沿原合同。

草稿和候选增加可选 `suggestedBasis: explicit | inferred`，作为候选专属提示持久化并公开，绝不写入 `meta.basis`。inferred 硬拒新自动晋升，即使调用方另传 explicit/repeated；explicit 也不能自证批准，仍由版本化 App 策略独立核完整 canonical 本人原件与最终 basis。人工接受/替换仍走当前全部门。缺提示保持旧手工候选语义；已经提交的原操作补账不重新判定新准入。

候选写入 shape 5；旧 writer 须在读改写前拒绝，不静默丢掉固定目标或保守提示。当前 decoder 对新字段形状及其与 creation.input 的一致性只校验一次，shape 1–4 不得携带新字段；真正旧行无新字段继续可管理。普通 cancelled 正文保留、显式 purge/遗忘清正文的既有合同不变；清除时 replacement/suggestedBasis、creation 和旧决定正文不能残留在保留身份中。无正文 resolution 仍只说明原决定未来已封住，不声称完整来源遗忘。

允许路径为 Memory 形成类型/执行、候选创建/持久解码/决定、晋升新准入及采用格式目标，现模块 README、唯一队列、公开 API 快照、真实 Node 和干净安装测试。不可配置的是固定身份、保守提示不能提升信任、来源/授权/期限/CAS；提取实现沿现槽替换，目标、触发、资源上限和上下文由 App 提供，人工接受与撤销归 App UI。验证包括公开 Runtime + 真实 Node 的形成/重启/重放、跨 kind 固定替换、同 op 目标变化冲突、后继版本/删除/撤权/取消零错写、提示不泄入正式 metadata、人工接受与新晋升分界、旧包零降写和清除后不可复活。无付费模型或真实 Home，不以工程证据代替形成质量或用户验收。

2026-10-23 工程验证：新增 23 项真实 Node 专项及 8 文件 193 项相关回归通过；新增字段缺口先红后绿。完整 `pnpm quality` 通过（68 文件 684 项稳定回归、API/类型/粒度/文档、干净安装实际形成与固定替换、Rust）。上一版 PR93 实包仍产生 shape 4，当前包可继续人工接受；新 shape 5 的 hydrate、同操作 propose 及旧实例持有引用的 accept/discard/purge 均被旧包以 REGISTRY_SHAPE_AHEAD 拒绝，相关提交为零、磁盘字节不变，新包重开保留意图并可按固定目标接受。不宣称任意旧 SDK 的无关写入也被停止。环境 Node 24.19.0 / pnpm 11.9.0，仓库声明 Node 24.14.0；Molis 接线与真实提炼质量仍由消费验收负责。

## 正式 append 的有界幂等地址

消费 App 的真实角色 owner（43 字符）与操作键在旧 `once` 地址中重复展开，再加 Registry 作用域前缀会超过 Host 的寻址上限，正常保存被拒绝。本片只修正式 append 的地址选择：旧完整存储地址合法时保持逐字节不变；只有超过现役 Host 段约束才用 scope / owner / idempotencyKey 的稳定 SHA-256 短地址。摘要只寻址，原 owner 不缩短，完整输入及该键仍持久核对；不同输入或碰撞不得合并。超出缩短后仍可表示的 owner 范围，沿 Host 原错误拒绝，不放宽其限制。

复用 Registry 唯一地址构造与 Host 段校验，不抄 128 或另建存储协议。新短地址只在创建时使用，旧合法地址和原 creationInput 保持兼容；业务 key、无键随机记录均不改。删除仍清掉 creationInput 并保留现存储身份以挡重放，不新增 shape、索引或迁移账。取消、未知回执与跨进程竞争仍走现正式写主人、当前授权和 CAS 0。

允许修改本合同、既有队列与 Memory README、Memory 持久寻址/创建输入、Registry 地址构造的内部导出及专项测试；不新增公开 API、配置或策略槽。地址与完整身份检查不可配置，App 仍选择 owner 与操作键；用户界面和业务归属留在 App。验收用公开 Runtime + 真实 Node 验旧短键重启沿原 ref、真实角色与长操作键写入/重开、跨 owner 隔离、竞争只一条、碰撞拒绝及删除后不复活；另用修复前发行产物创建短键再由新包重试，不能仅靠源码字符串证明兼容。

### 候选正式创建地址

合法项目 owner 为 55 字符、来源候选 id 为 53 字符时，原 `candidate.<id>` 加 Registry 前缀超过 Host 上限。本刀使候选接受、策略晋升及决定对账共用上述正式创建地址选择：已有合法 `candidate.<id>` 和旧候选 `once` 地址保持不变，仅不可表示的地址回退至同一 scope / owner / 原候选幂等键摘要。完整候选键进入新短地址的 creationInput，碰撞或不同创建输入拒绝；对账证明也核对这一完整身份，不把旧地址另写一条。

允许修改现 Memory 持久寻址、正式创建和决定对账三个职责及对应测试/干净包探针。本片不改公开 API、shape、Host 上限、owner、候选 id 或来源门。当前授权、策略准备/记录、取消及 CAS 仍沿原链；未提交决定用同一地址封住迟到正式写，已提交但关联失败可重启补交。验收以公开 Runtime + 真实 Node 的长 owner 接受/晋升、合法旧地址恢复、跨 Runtime 竞争、回执故障与取消对账、碰撞拒绝及持久结果为准；不把工程验证称为消费 App 完整验收。

## S3：Run 的可信适用事实

App 可在 `AgentStartInput.memory.facts` 提供既有 `MemoryCallerContext["facts"]` 的 plugins / objectKinds / goals。它们描述当前可信业务对象，不是查询过滤、模型自述或新的授权；当前 MemoryAuthority 仍逐次求交。SDK 在首个异步准备前按 plain-data 边界复制并深冻结，与 consumer / currentScene 一起进入 FrozenStart、幂等指纹和 Run 绑定。复用 Memory metadata 的边界：每组最多 20 个非空、至多 200 字符的值，整个 facts 最多 4096 个 JSON 字符；未知字段、getter / toJSON 及非数组拒绝，不能执行这些入口。缺省不增加字段、不改变原指纹。

同一绑定供开场、展开与最终发送复核使用，appliesWhen 的三组结构条件仍由 Memory 唯一访问门判定。模型的 recall / expand / dispatch 输入不能替换 facts。父 Run 提供 facts 时，子任务只沿父冻结的身份、范围及读取配方，且继续服从自己的 Character 读取开关；父已关闭读取时子任务不能开启。不提供 facts 的旧子任务语义不变。暂停/继续沿当前冻结对象；重启只恢复既有 findAgentStart 配方回执，不能据此声称恢复了运行中的 Agent。新 Run 或改变同键 facts 仍走原幂等冲突门。

本片只改 Agent 开始输入与冻结、composition 的 Run / 子任务记忆接线、Memory 同一 facts 校验及内部导出、两模块 README 和专项测试；不增槽、配置 registry、持久来源账、召回算法或第二执行链。事实值归 App，用户选择与业务权限解释归 App UI；plain-data、冻结、不能扩权为硬边界。验收通过公开 Runtime + 真实 Node / 本机 HTTP 证明正确适用条目进请求、不匹配条目不进请求、外部数组在异步准备中改动不影响本 Run、查询/模型输入不能扩权、子任务不能扩大，以及重启配方与同键冲突。无真实 Home 或外部模型调用。

## S3：同一 Run 移除失效记忆投影

实际消费链中，工具已经停用本轮读入的记忆，下一请求仍携旧版本并被最终门拒绝，导致业务无法继续。本片在每轮模型准备及压缩分区之前，经 Memory 唯一读取主人复核本 Run 已实际装入的 canonical 身份；仅缺失、后继版本、paused / disabled / tombstone 返回无正文 invalid。原身份快照只能在已授权 Context 选择之后由 Memory 主人生成，并留在既有 Run admission 内；包含 namespace、分类与期限，不来自 App 裸 metadata 或旧索引。当前仍有正文的行也以真实当前身份参与许可判断，不用旧分类覆盖它。

原消费身份及当前存在条目的 App grant、分类、Session、期限和适用条件仍须通过。内部“保留投影复核”只允许识别已停用状态以移除旧投影，不授予读取当前正文的能力，不 catch 所有 MEMORY_SCOPE_DENIED。删除后的原安全身份仍核当前许可；未知来源或不属于本 Run 已装入关联的 summary 拒绝。每次复核的最终批量 grant 后仅做必要生命周期检查及同步已观察版本 fence，不宣称跨主人原子事务。

Agent 仅移除带 SDK memory.sources 的整条 history 消息；摘要或摘录只要任一来源失效，整块移除。普通消息、工具调用/结果协议及已落审计事件不改；不替换为新版本正文，不退已占用的累计额度。待用项和后续重新打包不能重新加入已失效关联。安全 unavailable 引用沿既有 memory-recalled 事件报告；每个实际 prepared handle 的 memory-context 仍报告真实发送投影，不把移除当作曾经发送的撤销。

最后一次 checkReads 与发送前同步版本 fence 完全保留；准备之后再发生的修改或撤权仍明确拒绝派发。取消关闭等待，迟到复核不能改 history 或发请求。本片不改变 App 自行复制到普通文字的来源边界，不实现无关联正文识别、不新增持久账/索引/槽或公开 Memory API。需要新增的是既有 Memory owner 和内置 Agent guards 的窄口；读取策略和计数实现仍由原装配提供，硬授权/版本/来源核对不可配置，用户修改或遗忘动作仍由 App UI 决定。

允许路径：memory/core 读取、访问与内部 owner 类型；composition 的 Run admission、绑定和发送前准备；agent/core 的模型准备、压缩与历史投影窄口；Memory/Context Contract、队列、API 快照、干净包消费者及聚焦测试。不改 Memory 写入、候选、持久 shape 或 Molis。公开 Runtime + 真实 Node / 本机 HTTP 验收工具停用/编辑/删除后正常继续且旧投影不再发送，混源摘要整块移除、不退款、真实撤权/取消仍拒绝及最终门交错零派发；保留既有扩展、预算、压缩和回执回归。外部模型质量和最终 App 用户验收不由本片工程测试代替。

工程验收：`memory-current-projection.live.test.ts` 以真实 Node 磁盘和本机 HTTP 覆盖状态改变、混源摘要、取消、期限、原/后继授权、发送前竞争和不退款；相关读取/展开/压缩回归 14 文件 167 项通过。完整 `pnpm quality`（679 项稳定回归、API/粒度/文档门、干净安装、Rust）通过；安装包消费者实际执行工具停用后第二次请求不含旧正文且 Run 完成。运行环境 Node 24.19.0 / pnpm 11.9.0，仓库声明 Node 24.14.0；未据此声称消费 App 或外部模型已验收。

## S3-C2b：同一 Run 的按需展开

可信 App 在 `await startAgentRun(...)` 返回后调用 `started.memory.expand({ references, signal? })`。它只按冻结的 scopes、consumer、currentScene 与角色读取上限执行 explicit 精确引用召回；`skip` 仅关闭自动开场读取。App 的 MemoryAuthority 必须依据可信调用上下文及用户授权决定 explicit，模型调用某个工具不产生授权。未装配或角色禁止读取时零 Memory I/O 并明确 unavailable。不接受新 scope、正文或模型声称的权限。

返回只有 receiptId、outcome、可选安全 errorCode、queued/omitted 的 ref/version、完整包装 tokens、basis 及 remainingTokens。queued 表示已进入 Run 私有待用集合，不表示模型已经收到；下一次实际请求的 memory-context handle 回执才说明派发。调用开始时已有请求不改变；自然终态不因待用项额外启动一轮。App 可先暂停，等待 expand 完成再恢复；工具执行器可以 await expand，再让现有循环继续。

所有 expand 按进入顺序串行读取及装入；初始实际入包项与后续新增项共同使用 Memory 的混合 contextItems 条数/字符交集、同一完整包装 TokenCounter 和 Run 累计额度。相同 ref/version 不重复装入，不同版本冲突；Context 省略的初始项不收取额度。删除、摘要或重排不退款。更紧分类限额不能抹掉已收取的额度；当前授权/版本仍在每个实际模型请求前按混合读取模式统一检查。压缩前核验来源、当前授权和版本，允许 compactor 缩减超预算历史；每次实际网络请求仍须满足完整包装后的最终额度，不因允许压缩而放宽。取消、停止、终态及墙钟结束关闭待用集合，排队或异步读取的迟到结果不能再装入。请求 signal 只取消尚未装入的本次操作，已装入项不撤回或退款。

正文只经 Runtime 私有 pending → 内置 Agent 模型边界 → 原 history/compaction → 同一 prepared handle 发送门。App 工具返回无正文回执，不能把 Memory 正文作为普通 tool result 绕开计量；SDK 无法识别 App 在任意普通文本里自行复制的内容，不能把协议形状校验称为内容来源识别。自定义 loop 仍不能绕过记忆投影门，自定义 pack 不获得原记忆正文。不新增 Memory 存储、来源账、全局 receipt registry 或第二执行循环。

本刀修改 composition 的 Run 记忆编排、Agent 边界窄口、公开返回类型与对应模块说明及真实 Node/HTTP 测试，不修改 recall 算法或 Memory 写门。验收包含真实多轮工具、初始与展开共同预算、重复/并发、请求取消与终态迟到、当前撤权/版本、摘要继承及不退款，以及工具回执无正文而下一次 HTTP 请求含 canonical 包装。完整构建/公共包/交付由统筹完成。

## S3-C2a：同一 Run 的开场读取组合

本片让可信 App 在 `AgentStartInput.memory` 声明 `resident` 精确引用及 `task` 布尔选择；出现其中任一字段即采用新配方，task 缺省 false。原 recall 仍是角色与 Run 的总读取上限，新配方不能与旧 pinned/readMode 混用；未声明新配方时保持原行为。`skip: true` 跳过本次所有自动 resident/task 读取和注入，显式回忆不能借 skip 改变语义。resident 复用 C1 references/readMode resident，随后 task 沿原任务查询；不扫描所有偏好凑常驻集合，不新增 recaller 或执行循环。

两个来源分别保留实际查询 receipt，按 resident、task 顺序合并。相同 ref/version 只保留一次，不同版本明确冲突；引用使用时仍按首次被选中的读取模式复核，不把 task 权限当 resident 权限。Memory 的内部 checkReads 窄口重读 canonical 条目，并以一次 checkMany 对全部混合模式查询当前 grant，随后同步版本 fence；public getMany 不改变。Run 配置冻结不阻止实时撤权、到期或删除生效。

所选分类上限与 App/Run 上限共同取小，所有开场来源共用同一 TokenCounter、完整包装 token 预算和 Context 窗口；不得每个来源各领取完整总额。Memory 的内部混合 contextItems 窄口对 resident/task 的全部候选先重读、去重并求有效 maxItems/maxChars/budgetTokens 交集，再按来源顺序一次装入；不能只在外层合计 Run 的 budgetChars，也不能用仅 App 默认值代替分类行限制。公开 toContextItems 复用同一规则，返回形状不变。Context 省略项不记为已注入，实际派发仍沿 S3-B 的每 handle 回执。自定义 pack 看不到原记忆正文；自定义 loop 与启用记忆的组合仍明确不可用。动态展开及其 Run 剩余额度属于后续 C2b，本片不暴露空 expand 配置或宣称完整三策略组合完成。

允许路径为 Agent 开始输入、composition 开场选择/可信绑定/发送前复核、MemoryStoreOwner/MemoryReads 的混合读取窄口、上述模块说明与聚焦测试；不修改 recall reader、recaller 槽、候选或来源写入。硬授权、版本和预算不可配置掉；App 选择引用、是否检索和是否 skip，用户 UI 由 App 拥有。真实 Node 与本机 HTTP 验收：不同模式条目同时进入实际请求、跨来源重复/版本冲突、App 及分类行的共享条数/字符上限、完整包装共同预算、skip 零自动存储读取、Context 省略与真实 receipt、打包/最终授权等待中的撤权或修改零派发，以及旧 pinned/explicit 路径不回归。存储观察匹配真实 ScopedStorage 的 appId~memories kind，须有合法读取计数大于零的正对照，不能用未命中 kind 的恒零计数证明 skip。只跑定向最多两 worker，不调用外部 Provider；完整构建、公共包及 Git 交付由统筹收口。

2026-10-23 工程验证：整合 main `c2a07835`（异步 recaller 与候选决定对账）后，完整 `pnpm quality` 通过，含 67 文件 679 项稳定检查、类型/公开 API/结构、干净安装 SDK/真实 Node/本机 HTTP 及 Rust fmt/clippy；Memory/Agent/Context 相关 31 文件 453 项通过。安装包公开入口实际组合不同读取模式，核对两份检索回执、完整包装的共用预算、skip 零自动存储读取和独立显式读取的正对照。审查发现的跨来源重复领取条数/字符额度已有先红后绿反例，App 及两类策略上限均统一取小；这不替代运行中 expand、Molis 生产接入或真实模型与用户验收。

## S3-C3：异步自定义召回槽

本片接通已批准的 Runtime `memory-recaller` 槽。场景可选择不同召回实现，但实现只得到本次查询及 SDK 提供的有界候选 reader，不接收全库数组、原始 Registry 游标、物理总量或任意 Host 回调。复用 MemoryRecords、RecallWindow 与当前授权，新增代码只负责查询期受控访问及结果校验，不创建持久账、索引或另一执行循环。

槽实例声明一个有界算法标识及异步 `recall`；矩阵 `read.algorithm` 显式选择，未选择不调用。reader 提供按需下一页及指定 scope/owner/ref 重读；页大小由调用者给出并与共享剩余 maxScanned/maxCandidates 求交。所有分页、重读、内置排序和插件调用共用同一超时/取消窗口与工作预算。每次向插件返回正文前重新核验该批当前权限、分类/状态/期限及版本；只暴露本算法的授权条目。其他矩阵行仍走已选择的内置算法，不将不同分数当成同一量纲。

插件只返回本次 reader 已发出的 canonical ref/version 和有限分数；SDK 明确拒绝变造正文、未知引用、超量或非有限结果。结果再次重读及授权后才交给 Context。槽返回、失败、取消或超时后关闭 reader；缓存的窄口和迟到调用不能继续 I/O。skip 和精确引用读取（包括空引用集合）不启动插件；不存在或关闭的算法不可在配置中启用，不静默回落 keyword。插件自身外部调用的报告只作带来源的用量事实，SDK 可证实的是调用次数、真实存储成本和最终注入，不能将未报告成本记零。

硬边界是权限前置、唯一存储主人、canonical 校验和共享预算；可替换的是算法执行；App 在已有矩阵选择算法及预算，用户开关由 App UI 提交。允许路径为 memory 的读取合同/reader/召回执行、Runtime slots 与装配根、公开导出、现模块说明及真实 Node/干净包测试。验证覆盖 lazy/分批读取、不可见条目和成本不泄露、混合算法、重读/重复调用共同预算、并发 reader 调用、撤权/修改、迟到回调、缺实现与 disabled、伪造结果及包安装；不调用付费模型。Run 组合另由 S3-C2 实现。

2026-10-23 工程验证：以 main `59cda085` 为基线，最终 `pnpm quality` 通过（类型、构建、API/结构门、67 文件 679 项、干净安装 SDK/真实 Node/本地 HTTP、Rust fmt/clippy）；Memory/Agent/Context 相关 26 文件 408 项通过。15 项新真实 Node 专项包含独立审查发现的算法隔离问题：指定其他算法的引用时，版本差异不会向插件披露，也不会吞掉原算法结果；本算法仍保留版本冲突。安装后的公开 SDK 实际验证分页、精确重读、重启 canonical 读取、关闭 reader 与未知模型用量。不涉及付费模型或真实 Home，App 接入和产品/人工验收未完成。

## S3-C1：有界精确引用召回

本片引用 Memory 的读取合同及 S3-A/B，给可信 App 一个无需 hydrate 的精确引用入口：`recall({ receiptId, scopes, references: [{ scope, owner, ref, version? }], readMode })`。复用同一 MemoryRecords、RecallWindow、当前授权、分类过滤与成本回执，不新增索引、状态账或执行链。`resident` 必须显式给出 references；空数组零存储读取，list 不能用 resident 许可整类枚举。references 与 text/keywords 互斥，返回按请求顺序、`by: "reference"`，不调用 keyword/vector 排序。Run 的 resident/task/expand 组合与异步自定义 recaller 不在本片，不因本片增加 resident 类型而宣称已完成组合。

引用不是读取许可。每项必须属于已声明 scopes，查询许可仍在任何存储 I/O 前求交，读取后和返回前保留当前条目许可、分类、生命周期与版本复核。给定 version 的当前可读条目不符时报 STORAGE_CONFLICT；缺失或当前不可读不披露正文、引用或版本差异。相同 scope/owner/ref/version 重复只读取一次，同一 ref 声明不同范围或不同 version 明确拒绝，不能按表顺序选一个。所有输入在首次 await 前固定；skip:true 只适用于 task。

精确读取共用 maxScanned/maxCandidates/maxItems/maxChars/timeoutMs；缺失及拒绝引用仍消耗一个精确读取槽，跨 scope 不重置。持久 store 必须提供可计量 read，不需要 scan，也不回退全库 list/hydrate；无诊断许可仍以 unknown 脱敏物理成本。已关闭或超时的查询不接纳迟到结果，不继续下一次读取；取消、失败及未知成本沿用 S3-A 语义。SDK 不配置掉授权与版本边界；App 选择具体引用、模式、矩阵与更紧上限，终端用户选择由 App UI 提交。

允许路径为 memory/core 的 memory-recall、recall-reader、policy、memory-read 及聚焦测试；统筹接 access、memory.ts 公开面、barrels、API 与 composition。验收用公开 Runtime 和真实 Node 存储覆盖全新 Runtime 精确读取、空数组零读取、顺序/去重/版本、授权前置、不可读不披露、跨范围共同预算、取消/超时迟到与当前 canonical 再校验；不调用外部模型。定向最多两 worker，完整构建、公开包消费及后续 Run 组合由统筹验收。

本片工程验证：完整 `pnpm quality` 通过，包含 67 文件 679 项稳定回归、公开 API/结构/文档门、干净安装及 Rust fmt/clippy；Memory/Agent/Context 集成 32 文件 510 项通过。干净包使用公开 Runtime 和真实 Node 磁盘重启，验证无需 hydrate 的指定引用读取、顺序/去重、空数组零存储工作、版本冲突及 resident 不可枚举。尚无 Molis 生产采用、外部模型收益或用户验收证据。

## S3-A：跨范围有界召回（独立交付）

本片把公开 Runtime 的 recall 从整库 hydrate 改为现役 Registry scan/read；复用唯一 MemoryRecords、分类策略和当前授权，不新增索引、存储、执行循环或自定义槽。对应 MEM-05/07/13/14/20/26/27/29 的读取边界；完整 token 总账、resident/task/expand 组合及实际模型注入回执仍属于 S3-B/C，不因本片出现 receiptId 而宣称完成。

查询必填 receiptId 与 scopes，携 readMode、text/keywords、分类和 namespace 收窄、已使用 ref/version、较小 limits 与 signal；替换旧单 scope/limit/atMs 形状，不留无界兼容入口。skip 只允许自动 task 意图；explicit+skip 拒绝。结果返回 ready/none/skip/unavailable/failed/timeout/cancelled、当前 canonical hits、策略版本、停止原因与真实成本，尚不报告 tokens 或 injected。toContextItems 只收 hits/readMode，仍重读授权当前版本；其字符预算不冒充 token 预算。

Agent 的 scopes 读取改为一次多范围 recall，receiptId 由 Runtime 生成。现有 `memory-recalled` 事件可带 `retrieval: { receiptId, outcome, errorCode? }`；后续 S3-C4 增加有界 attempts 和按当前诊断授权脱敏的 cost，均不携正文；pinned 仍经过 get/toContextItems，未执行 recall 时不伪造 retrieval。当前 Agent 将后端 failed/timeout/unavailable 作为可缺省的记忆上下文继续主任务，取消以及权限/版本错误仍明确失败，不悄悄换另一检索策略。该事件在 Provider 请求前发出，旧 injected/omitted 仅表示当时 Context 打包结果，不能作为实际网络派发或最终 token 使用的凭据；S3-B/C 再完成结构化关联与终态结算。

App 在可信 MemoryAuthority 上提供 authorizeRecall，对本次 scope/filter/readMode 先许可；缺失即 unavailable 且零查询，拒绝即 scope denied 且零查询。返回前复核一次范围许可，沿既有整批条目许可、生命周期与同步已观察版本 fence 收口；不用无限复核模拟跨主人原子事务。查询不能替换绑定的 app/consumer/scene/session 或 facts（plugins/objectKinds/goals）。结构化 appliesWhen 与当前可信事实、Host 时间求交；自然语言 task 仅参与相关性，不作等值硬过滤。

readPlan 在 I/O 前对有限矩阵行与查询分类求交，取可能适用读配方的计算预算共同较小值，不枚举分类笛卡尔积。能确定不相交的 kind/lifecycle/单值额外维度与不适用 consumer/currentScene 不压本次上限；多值维度及未被单条规则完全覆盖的默认区域保守纳入，可能较真实结果更严，不因此放大预算。有持久 store 却无完整有界能力明确不可用，不回退全量 list；既有不落盘的 standalone store 在唯一 held 迭代器上消费同一上限，不先数组化全库，磁盘开销为零。

maxScanned 约束本次跨所有 scopes 消费的记录槽，maxCandidates 约束暴露给排序器的已授权条目；maxItems/maxChars 约束返回载荷，timeoutMs 约束异步读取窗口。内置关键词与既有 vectorRecall 都只能消费同一已过滤候选集合，向量不能伪造正文或越过当前版本门；不同算法保留各自顺序并轮流取候选，不直接比较不同量纲的分数。当前文件 Host 每页仍会 readdir/排序整个目录，实际目录枚举和读取开销如实累计；这不是索引，也不承诺 maxScanned 限制目录枚举或同步 CPU。

物理成本默认 redacted：directory/metadata/body/recordsScanned 均报 unknown，仅披露授权候选数和耗时；耗时（`elapsedMs`）是这台机器这一次的测量，只在实时事件里，存下的 Run 和导出的 Session 不带它（2026-11-11）；end/scan-limit 同样投影为 unknown 停止原因，避免结合查询上限反推物理槽数。authorizeRecall 明确授予 storageCost:visible 才能报告当前 App 存储工作量（包含其他 scope 的目录枚举）；该诊断权不能由 query/model 取得。异常、取消、超时出口一律隐藏物理成本，不沿用首次许可，也不在关闭窗口外等待补授权。内部预算始终用真实计数，未返回的中断 I/O 成本标 complete:false 和 unknown，不算零。未来 recaller reader 只取得授权条目和本次不透明续页，不取得物理总量或原始 Registry 游标。

读取窗口使用 Host 单调时间、取消信号和有界计时器；一般异步步骤后复核时间，向排序器交付及最终返回前则先检查 deadline，再完成整批授权/生命周期，之后只有同步中断与版本检查，不插入额外 Host 等待。取消/超时竞速覆盖最终授权等待，关闭窗口后丢弃迟到结果，不开始后续读或注入；elapsedMs 是最后已确认的 Host 单调耗时，不能为补齐最终耗时重新打开异步间隙。已经派发的 Host 读取仍可能完成，成本可能未知；同步 OS/CPU 无法被 JavaScript 强行中断。失败与超时不返回部分正文；配置/参数错误和最终撤权/版本冲突仍明确失败，正常空集合有 none 回执。

允许路径：memory/core 的完整召回/读取职责、policy/readPlan/access/types 及定向测试；统筹拥有 memory.ts 入口、composition、Runtime 槽、公开导出与快照、现役消费者迁移。真实 Node Host 证明跨 scope 共同上限、授权与成本脱敏、关闭/空/失败/取消/超时、迟到结果丢弃、并发修改与重启；不用管理 page 的 manage-read 许可冒充 task reader。定向最多两 worker；完整质量、包外消费和 Model/Context 接线由统筹完成。

本片只改变 recall 的工作边界；既有 hydrate/list/getMany 不因此成为分页检索，pinned 与 resident/task/expand 的统一 token 总账也未在此片完成。公开 standalone store 调 recall 必须显式提供单调时钟；未提供时 unavailable。既有 VectorBackend 仍为同步排序函数，不能据异步 recall 宣称已提供异步自定义 recaller 槽；新槽、形成与消费 App 新 SDK 采用保持后续依赖。

## S2 首片：可信来源候选与可恢复提议

本片让 App 通过现有 `memoryCandidates.propose` 持久保存带可信来源的候选，并在接受/晋升/纠正前复核来源。复用 CandidateRecords 的队列、Registry CAS 与唯一正式写主人；不增加提炼执行器、模型调用、来源数据库或遗忘抑制表。正式条目接受后的全链来源撤销、Molis 的生产来源适配、extractor 槽和 assisted 自动批准仍属后续 P0，不能以本片代替。

propose 必填 `MemoryMutationOptions`，创建的 expectedVersion 为 0。operationId 在 App 分区、scope/owner 内确定稳定候选身份；同操作同输入复用原候选，异输入拒绝，重启和跨实例竞争仍只有一条。摘要只用于短寻址，持久完整创建身份必须核对；原有同文去重不能替代操作身份或独立事件计数。输入及 signal 在首个 await/入队前固定，取消在 Host 提交派发前阻止写入，派发后的已提交事实不伪装成零副作用。

新增可选的 `MemorySourcePort` 是可信 App 的原件窄口。propose 只收 eventId/不透明 version 引用；resolve 返回完整有界原文、可信说话者、原始/派生属性、发生时间和可选 about 关联，SDK 不接受模型自报这些事实。候选只保存去正文的来源身份，接受后的 entry 关联继续保留在同一候选上。check 在当前 MemoryAuthority 许可之后复核精确来源仍可用于记忆，必须涵盖撤回、来源 Run 取消、当前形成关闭及遗忘；首次持久写和决定的新正式提交前再查。没接 Port 的带来源操作明确不可用，不回退为无来源写入；管理读/丢弃/删除不因来源不可用而被堵住。

about 只保留关联，不推断为纠正或自动覆盖；正文相等、quote 命中和本人身份都不能单独证明语义上的 explicit。模型标签不批准自身，本片不新增自动晋升资格。来源事件的独立性由 eventId 而非 job、重试、切块或版本数量决定，派生材料不伪装为新本人表达。旧候选没有 sources 时继续保留管理及现有人工决定，不补虚假来源，也不据此宣称可信 repeated。

候选持久 shape 升为 3，旧 shape 1/2 可读；旧 shape 不能携带新的创建/来源身份。shape 3 的原始创建输入和来源身份由候选主人维护，读取时核对原创建引用与持久来源身份一致，缺失或变更不能伪装成人工候选；接受时编辑正文或 meta 不得改掉它们。已接受的候选仍保留 sources 与 entry 关联，供消费 App 清理。新创建身份的正式接受优先使用内部 `candidate.<候选 id>` 地址，完整 Registry 地址超限时按上方候选地址合同缩短；完整 scope/owner/规范创建输入仍由正式唯一 writer 核验。旧候选没有 creation 时保留原合法正式幂等地址，已提交的旧关联可以补交。该内部寻址不新增公开写入口，正式记忆 shape 6 本片不变。

来源 Port 的等待（含同操作重放）可取消，迟到响应不触发后续写；取消核验不撤销此前已经提交的记录。来源判断之后仍须重新核当前授权和期限。新正式提交把正式目标与候选目标交给同一 MemoryAccess 批量授权；全部必要 Session 查询完成后，用同一次 Host 时钟同步检查正式期限与候选自身期限，然后直接派发。候选自身期限仍先授权、再用独立稳定错误披露。来源、授权及 Session 属于不同主人，各自判断的快照不能被称为跨主人的原子事务；不通过无限重查伪造同步。原操作只有经正式唯一 writer 确认已提交，才可在当前授权下补交关联；来源后来撤回不阻断这个清理所需的关联，也不授权任何新的正式提交。

遗忘的持久抑制事实归 App 现有主人。Molis 后续在既有 MemoryLedger marker 先写不含正文的来源 event 抑制，再清正式/候选正文和历史；清理失败保留抑制并按原操作恢复，不能自动解封或因换 operationId/版本重学。SDK 每次新提交前经 Source Port 检查；不把跨 App ledger/SDK 存储说成原子事务。已派发提交、未知结果和未完成决定仍沿既有补交/对账规则处理，本片不发明“来源失效即证明正式写未发生”。尤其已有 reservation、来源随后永久撤回而正式结果未获唯一 writer 确认时，候选仍保留需对账，不能直接 purge 潜在在途决定；这部分清理尚未闭环，由后续 S2 确定性对账承接，不能报告为遗忘完成。

允许路径：memory/core 候选与完整来源校验职责、唯一正式 writer 的内部候选提交/寻址窄口、Access 的联合提交复核、相关候选专项/调用方测试及本 README；Runtime 装配、公共导出/快照由统筹接线。真实 Node Host 验同操作重启/跨实例 CAS、固定输入、撤回/改版本/遗忘后不同 job 重放拒绝、取消和迟到提交、旧格式管理与旧 writer 拒写、接受后来源关联保留；来源适配器采用隔离持久记录，不碰真实 Home。定向最多两个 worker，最终包和整仓质量由统筹完成。

2026-10-23 工程验证：整合 S3-B main `cc138457` 后，完整 `pnpm quality` 通过（类型/build/API/结构与质量门、67 文件 679 项稳定回归、干净安装公开 SDK/真实 Node/本地 HTTP、Rust fmt/clippy），Memory 定向 22 文件 340 项通过。新来源专项 25 项包含真实持久坏行、撤回/取消交错、已提交关联补交与重启；干净包验证来源创建、同操作复用、接受关联及遗忘抑制后重放拒绝。实际 shape 2 旧包（构建头 `00c73328`）与新包均离线安装，在隔离盘验证旧包四个已观察候选入口和冷 hydrate 对 shape 3 拒绝、目标写入为零；新包仍能采用旧无来源候选。这不证明阻止同权限旧程序写入其他记录，也不替代消费 App 的采用门。未调用外部模型或真实 Home，未完成的遗忘对账与 App 接入保持上述后续边界。

## 结果、边界与复杂度判断

Coding 的项目约定与助理的个人偏好按各自场景形成、查询和管理。纠正后只用新值，遗忘后不因重试学回；简单任务可零记忆调用，需要记忆时在预算内给出可解释的最终注入结果。首期完成是消费 spec 的 P0-A + P0-B 联合闭环，不是只交付两个槽。

- **复用：** `runtime.memory` 单一正式写主人、`memoryCandidates` 的持久决定和幂等补交、RegistryStore/Host CAS、Context TokenCounter/数据包装、Run 冻结、现有队列/用量/删除收据，以及 Molis 现有历史与撤销。
- **必须补：** 通用分类与动作矩阵、全部写入口的同一门、可恢复单值替换、来源核验、真实异步有界读取、最终回执、分类管理和受支持旧 writer 的格式拒绝。这些分别对应明确的分类隔离、陈旧覆盖、迟到写回和 token 成本问题。
- **首期不做：** 新数据库、通用事务平台、记忆专用 Agent 循环、任意策略 DSL、Session 活对象注册、自动分类本体、向量/图依赖、模型重排、周期性反思、历史正文搬迁、SDK history/restore 或导出 v2。已有 Molis history/undo/import/export 继续工作并过新门，不因 SDK 功能在 P1 而删除。

Prologue 核对基线为 `f481d53726b3a896a525386d8e93225f6091e947`；Molis 消费基线为 `f6b2ff4bfba4f7ceb5aeaf95495a5e41fe85ea10`。该基线的 `MemoryStore.recall` 同步、按字符裁剪，Agent 最终回复进内存 `memoryInbox`。这是开工前事实；本文件后续切片明确迁移，不作为新合同的实现证据。

## 写主人、调用链与四层

```text
可信 App / Run 上下文 → 有效分类与动作策略
  → 形成：有界来源 → extractor 草稿 → SDK 校验 → 持久候选 → 人 / 版本化 promotion
  → 修改：统一修改门 → Memory 领域版本与 canonical 条目 → RegistryStore / Host
  → 读取：授权候选窄口 → recaller → SDK 当前条目复核 → TokenCounter → Context → 最终回执
```

Memory 拥有正式条目、候选决定、key 的唯一有效值及领域变更结果；Context 拥有最终模型资料包；Host 拥有磁盘/密钥与原子单记录 CAS。Molis 拥有形成触发、可信业务来源、产品开关/分类、既有队列、历史/撤销账、使用投影和界面。跨存储通过操作身份与结果对账，不共享可变对象或宣称跨库原子事务。

| 层 | 本刀合同 |
| --- | --- |
| 不可配置 | Host 授权、单一写主人、模型不自批、正文为 data、秘密/来源检查、删除/到期即时不可用、版本条件和硬预算 |
| 可替换 | Runtime 级 `memory-extractor`、`memory-recaller`、受控晋升策略及 Host 实现。两个槽已分别落入公开类型；旧 `memoryPromotion` 自动接线在 S1 第二片收束，禁止空声明冒充可用 |
| App 配置 | `config.memory` 的 taxonomy、matrix、preset、允许来源/key 域、触发、期限、保留和载荷/查询/token 上限；默认值归 memory 模块 |
| 人在 App 调 | 读取/形成/自动批准开关、使用范围、候选决定、编辑/改类/停用/遗忘、查看依据与撤销 |

SDK 默认 manual；四预设是动作配方，不按名字排序权限。Molis 新用户 reviewed 及旧有效开关采用归消费合同。启用形成必须有 extractor，启用策略晋升必须有 promotion，启用自动修改必须有可验证的撤销接线；缺少时装配失败。off 拒绝任务召回、新写、形成和接受/晋升，仍允许管理读取与删除。关闭形成不妨碍单独获准的人工保存。

## C0 冻结的跨仓窄口

下表冻结语义与沿用的入口名；TypeScript 公开导出在 S1/S2/S3 随实现落地。本合同没有发布新 API，也不要求为未实现能力增加占位函数。

| 入口 | 入参和出参的必要约束 |
| --- | --- |
| `config.memory` | `taxonomy`、`matrix`、`preset` 与所属上限；每份定义有版本。taxonomy 有稳定分类/值 ID、显示名、单/多值限制和生命周期映射；`kind` 沿用 `meta.kind` |
| `memory.write` | 保留 `idempotencyKey`；模式 append / reject / replace。业务 key 为已声明 `keyDomain + key`，replace 必须带旧 ref/expectedVersion。operationId 用于整个变更及消费账关联，不把它当事实 key |
| `update / setMeta / reclassify / pause / disable / resume / remove` | 现有入口沿用，补齐统一命令上下文、operationId、expectedVersion 和取消边界；只接受允许变更字段，不能换 owner/namespace。所有可观察修改推进领域 version，未变更的幂等重放不重复推进 |
| `memoryCandidates.propose / accept / promote / settleInto` | propose 接来源与分类草稿；其余决定携候选当前版本。accept/promote 仍调用唯一正式写用例，settleInto 不再依赖 App 先自行改正文再补批准的两段旁路 |
| `memory.page / preview / mutateBatch` | 管理查询按分类/状态/来源过滤，有界 limit/cursor；total 为 exact 或 unknown，不能把页长当总量。预览固定授权内 ref/version；批量逐项返回 completed/conflict/not-executed，失败保留已完成/剩余 |
| `memory.recall` | **Promise**；query 含 receiptId、任务/显式回忆意图、分类/pinned、授权 scope 收窄、预算窗口、signal/deadline。结果区分选中引用与最终注入；不能返回一个“先成功、后台再补”的同步壳 |
| `memory-extractor` | 有界材料、独立来源身份、说话者/版本/时间、允许分类和目标 scope、有界相关记忆/候选；返回草稿与实际用量/诊断，不取得存储或批准能力 |
| `memory-recaller` | 只访问本次授权候选窄口及 query；返回 ref/version、score/reason、method、扫描/调用成本。不可返回正式正文替身或取得任意 Host callback |
| 最终注入回执 | 同一 receiptId、Run 与策略/分类定义版本，candidate/selected/injected/omitted 分开；只含可见引用、版本、安全原因及 token 口径。Molis 使用账以最终结果幂等结算 |

可信 appId 来自 Host 握手；consumer/scene、来源说话者和使用方 grant 由可信 App adapter / Runtime 绑定，不能从模型工具参数、recaller 或候选正文取得。模型能请求查询的收窄条件，不能构造授权上下文。Run 外的管理调用也由 App 权限入口绑定；分类名称不是权限凭据。

新增稳定失败码随公开错误闭集一并实现，至少区分配置冲突、无权限、未知分类/格式、版本冲突、候选过期、策略不可用和提交待对账；沿用已适用的 `STORAGE_CONFLICT` / `STORAGE_RECONCILE_REQUIRED`，不靠解析错误文案分支。

## 分类矩阵与时间

1. 一条正文可适用多场景，类型与生命周期各有一个有效值，附加维度有界。新分类不需改 SDK 枚举；改显示名不换稳定 ID。未知新值拒绝或进入明确待分类候选，不映射为 common。
2. 优先级沿现有配置链。Host/角色/场景包/总开关/矩阵授权共同求交；同级多个精确规则取动作与可见集合交集、禁止优先、审批较严、预算较小，同保留方式 TTL 较短。不能合并的算法/保留方式冲突在装配时失败。
3. 没有匹配行只能用该 App 的显式默认行；没有默认行则关闭操作。read/write/retention 独立，不因一次写入开启读取，不因读取延长保存。
4. Run 冻结配置版本，普通配置变化影响下一 Run；删除、撤权、项目关闭、来源失效仍在查询、注入和提交前重查。配置快照不是过期授权凭据。
5. lifecycle 映射到 session 结束、明确 expiresAt 或持续保留。短期跨会话必须有可信决定的到期时刻；SDK 不猜保留天数。读取方只能收窄使用时间，不能改共享原件 TTL；短期转长期重新过批准门。
6. session 生命周期绑定一个可信 Session ref；仅该逻辑会话 active 时可用于任务。现役 archive 是可恢复暂停，不改成永久结束：unarchive 在原期限未到时可继续，purge 为不可逆结束并进入清理。Run 成功/停止或进程退出都不等于 Session 结束。App 若有更早的可信 session-end 决定，沿同一修改门持久化到期时刻；该决定不因重启/unarchive 被清除或续期。

## 版本、业务 key 与故障恢复

先重读当前领域记录并比较 expectedVersion，再以对应存储版本 CAS；不能用临提交才读到的存储版本覆盖一份陈旧正文。创建使用已有 CAS 0 与 `idempotencyKey`；更新的 operationId 也固定首次输入和结果，重试改变输入/批准来源拒绝。候选接受沿用决定占用＋正式条目幂等创建＋补交关联。

有 key 的唯一性范围为授权 App 分区、scope/owner、namespace、声明 key 域和 key。首期使用该 key 唯一确定的**稳定 canonical 条目**：replace 保持 ref，以同一条目的 version 条件更新正文、状态和必要 meta，Host 单记录 CAS 为生效点，`supersedes` 指向同一 ref 的前一 version。不默认新建 ref 或额外 key 控制记录，避免把现役按 memory_id 关联的 ledger/使用/撤销变成两套身份。

创建一个有 key 的单值事实须将该授权 key 绑定到确定的存储身份并 CAS 0，不能由每个竞争者随机新建一条。存量采用如发现同域同 key 多条 active，明确返回冲突供合法决定，不任意保留一条或静默丢弃。Molis 的旧正文可追溯性继续由已有 history/undo 记录承担，SDK P0 不另建历史链。异步查询/注入/提交用持久窄口重读当前条目与版本，缓存不替代该复核。

首期业务 key 是**创建时的不可变身份**。现役随机 ref 的无 key 条目保留原 ref 和无 key 状态；分类采用不自动附 key，纠错继续按其 ref/version 更新。`setMeta` / reclassify 不新增、迁移或改写业务 key；可选 key 不等于必须给全部存量建立二级映射。将来有明确存量绑定需求时另作显式采用，不在本刀偷偷改身份。

Memory 的持久窄口必须交还 `value + shape + at`，写入回执必须带实际 `at`；不能在类型里丢掉形状或存储观察版本。Registry 读 metadata 与加密正文是两个 Host 调用，须有界复核它们属于同一存储版本：读取前后的 version/shape 不一致即返回冲突，不装入可写缓存、不盲重试。只有识别 shape 后才能按该版解码领域内容，未来/未知 shape 不能降格保存。

replace 的必要可恢复输入是 operationId、canonical ref/旧 version、已验证的新内容/批准/来源及提交结果。失败前后通过同一操作重读确定未提交、已生效需补交消费账或需对账；不能自动当作新操作重放。并发替换只有一个旧 version 的 CAS 获胜；取消在提交生效前阻止修改，生效后返回已提交事实，不伪装零副作用。

现役 Node `commitBatch` 只保证捕获失败时尝试回滚，**不保证进程崩溃原子**。本刀复用单记录 CAS 和原子文件替换，不把多行批次当上述不变量的证明；真实中断/重启必须核对同一 canonical 条目的版本与读取。若现役单记录 Host 证据发现缺口，只补该边界，不扩大为通用事务平台。

assisted 的消费侧变更/撤销信息在正式自动修改生效前可恢复地准备，SDK 结果以同一 operationId 补交；账未就绪则不执行自动修改，已经生效但结算失败则明确待对账，不报告可完整撤销的成功。Molis 继续拥有这份账，P0 不搬历史正文。人工后续编辑推进版本，旧自动变更的 undo 因版本不符拒绝。

## 形成与持久候选

触发为 explicit / run-end / session-end / app-scheduled，none 表示无自动形成。产品先判是否有学习信号，无信号 extractor/模型调用为零；有信号也允许零草稿。输入长度不够容纳来源的否定/条件/说话者语境时，跳过该材料或拒绝，不截成更确定的事实。

来源至少区分事件 ID、来源版本、主体/说话者、发生/观察时间与支持片段/引用。explicit 必须回指可核对的本人表达或可信显式保存；extractor 给出的 explicit 标签不是批准，也不自动成为 Molis 的 `source=said`。repeated 只数不同独立事件；重试、重放、切块、摘要/记忆派生不增加支持数。inferred 不策略晋升；缺 basis 不补 explicit。未知来源草稿不能直接正式保存，尚可核查时可待审并标原因。

形成作业沿用 App 既有队列，持有稳定作业/来源身份、signal 与 deadline；SDK 不自带定时器。正常业务 Run 成功后允许 run-end 作业继续，但提交前须再次确认 Run 没有被取消、授权/形成开关仍允许、项目/来源未遗忘。关闭或删除后的迟到结果不能写候选/正式库。

新管线仅进 `memoryCandidates`。候选有 expiresAt、版本与稳定独立来源集合；App 默认期限/每次条数不写死进 SDK。accept/promote 时重新读期限、来源与有效策略。老 `memoryInbox` 的现役消费者逐一迁移或明确移除，同批更新公开合同和 tests；不长期保留两个自动入口。

## 读取窗口、token 与最终回执

查询窗口把**检索计算**和**注入**分开：maxCandidates/maxScanned、超时/deadline、可用检索方式约束前者，条数、分类份额及 budgetTokens 约束后者。全部上限有界，来自模块默认与 App/Run 收窄；常驻、任务相关与按需展开共享一次 Run 的总预算，不能按分类重复领取。

recaller 的候选 reader 仅提供授权范围内的分页候选和指定 ref 重读；不暴露全库 entries、裸 SQL 或 Host。实际底层全扫描仍须报告，扫描上限到达时停止并明确 truncated/预算原因，不能编造完整 total。现役 Tauri cursor/RegistryStore 全量扫描缺口由管理/读取实现按真实路径补齐，不用前端分页掩盖。

自然语言 `appliesWhen.task` 仅作相关性提示；项目、namespace、类型、状态、到期等结构化条件可硬过滤。skip 由可信任务策略决定，显式回忆/点名不能被简单任务规则误挡。常驻集合须 App 明确选择，SDK 不把所有 preference/convention 默认常驻。

| outcome | 行为 |
| --- | --- |
| selected / none / skip | 选中、无相关结果、无需自动记忆是不同有效结果；selected 尚不是已注入 |
| unavailable / failed / timeout | 不注入未完成结果；按 App 已配置的主任务继续/失败行为处理；显式 fallback 才能继续另一策略，并标实际 method |
| cancelled | 后续检索/注入停止；异步晚到结果丢弃，不改终态或替换后的 Run |

SDK 将 ref/version 重新解析为当前正式条目；不存在/过期/停用/替换/撤权的一律不注入。TokenCounter 计数以真正送往 Context 的正文、来源/标题和数据包装为准，硬上限不能被第一条结果突破。字符上限仍限制单条与总载荷，不能作为 token 成本替身；计数的 basis 与 Provider 实际 usage 分列。

同一 receiptId 先记录候选和选中，再在 Context 打包/复核后结算 injected、omitted、unavailable 及原因。Context 二次裁剪或前置取消都产生最终空/部分结果，不能把 earlier selected 写入“最近参考”。重复最终事件以 receiptId/Run 幂等；receipt 不保存正文或无权引用，不声称证明模型在推理中采用了某条。

按需展开走原 get/来源工具链，复核来源权限和剩余预算，同一 ref/version 不重复注入。后台模型成本、检索成本、展开与主任务用量沿既有用量账关联，质量对照由消费 spec §9.2/Q0 负责；不得额外建立业务事件账或把自己的相关性分数当评测真值。

### S3-B：Context 的记忆关联与实际包装计数

本刀引用 Context 的[预算合同](../product/requirements/kernel/context/budget.md)，实现记忆进入 Context 后的结构化来源、无状态选择、最终消息计量及 Runtime/Agent 的压缩变换、按 handle 绑定和实际派发复核。Memory 仍拥有 canonical 正文、版本与当前授权。resident/task/expand 组合与按需展开共享剩余额度沿后续 S3-C 交付；本刀不报告 S3 整体完成。

- `ContextItem.memory` 只允许出现在 `memory-recall` 数据上，保存 `receiptId`、memory exact ref 与独立条目 version，校验后复制冻结；receiptId 沿召回合同保留原值（非空、最多 200 字符）。它是关联，不是授权，也不从 origin 或正文推断。
- `fitMemoryItems` 接收 canonical Context items、现役 TokenCounter、已由调用方求交并扣减的 `budgetTokens` 与已见 ref/version。按原顺序取舍，重复引用或完整包装放不下均省略；零预算和第一条不能例外。只返回本次选择与测量，不持久化状态，也不写使用回执。
- `projectMemoryItems(items, canonical)` 从实际 pack.items 生成消息投影并核对 canonical 内容；memory-recall 丢失关联或关联被挪到其他来源时明确拒绝。不能从任意无标注文本推断记忆，custom pack 的原始记忆输入与可变换范围须由统筹装配约束，不能据本函数宣称旁路已封闭。`measureMemoryMessages` 重新计量最终实际 message text，并与调用方的 canonical items 核对来源；原文投影必须与 `contextItemMessageText` 完全一致，不信任自定义 pack 的 tokens/omitted。摘录继承真实原记录关联；摘要继承实际被替换记录的记忆依赖集合，整段包装保守计入一次，不拆算来源份额。同一引用多个摘录的每条包装都计入，不因引用去重而少算。
- TokenCounter 的返回必须是与其 basis 一致的非负安全整数；超限或非法计数明确失败，不补零。选择数与 token 数仍不等于 Provider usage；所有结果不声称模型在推理中采用了记忆。
- App 决定计数器与更小预算，不能配置掉来源关联、完整包装与硬上限。没有全局 registry、缓存或第二份账。Runtime/Agent 沿 actual pack → opening/history → compaction → actual messages → prepared handle 接线；当前授权、取消、版本同步门和发送事实由该路径复核，未知派发保持 unknown。

纯 Context 执行位允许修改 provenance、同模块 memory-projection、模块 README 与聚焦测试。统筹集成片扩展到既有 Agent history/compaction/loop 的消息窄口、composition 的打包与网络边界、Memory 的有效 token 上限以及公开导出和事件；不新建模块、Host 协议、全局 registry 或持久使用账。

**最终发送闭环。** App 可注入现役 TokenCounter，Runtime 每 Run 冻结同一实例用于初始选择、完整包装和最终消息计量；数值上限来自 config.memory 与所选分类共同求交。custom context-pack 只取得非记忆材料；SDK 随后以现役 packContext 合并 canonical memory，重新计算窗口和省略结果。origin 只供展示，结构化关联随 opening/history 传递；摘录保留原引用，摘要继承实际被替换记录的来源并集，整段包装计费。

Agent 网络窄口的 prepare 增加同一次实际 wire 消息投影，不改 Host 协议。每个 prepared handle 固定自己的不可变投影和计数；execute 按该 handle 重读当前条目、整批授权与生命周期，最后同步核版本并直接交 Host，不能使用共享“最新请求”。重试/fallback 各自绑定，同一 Run 不重复登记同 ref/version，但每次携带成本分别报告。最终实际 loop 若不是受控内置实现，带记忆的组合明确不可用；同时检查 slot 和 Harness 冻结后的实现，不能只看名字。

沿现有 ModelEvent 报有界、无正文的准备/尝试/响应事实，receiptId 与 ref/version/token basis 同行。Host 明确 dispatched:false 才能报未派发；dispatched:true 无响应证据仍为派发或未知，不冒充模型收到/使用。观察不能改变非 2xx 语义，不为了记录而新增 onResponse。取消、迟到 prepare/frame 和失败不更新已终态结果。摘要器仍由 App 装配，给它材料前复核当前来源；它自行调用模型的发送证据不由父 Run 网络口提供，reportUsage 仅证明归账，不能据此宣称第三方回调内部经过同一网络门。

验证先用真实 contextItem/packContext/wrapper 与 Counter 覆盖完整包装、零/超限、去重、自定义 pack 裁剪、摘录/摘要、变造关联与计数失败，再用真实 Node/本机 HTTP 覆盖最终请求、撤权/到期/修改、并发 prepared handles、重试/fallback、压缩后再发送与取消。无外部模型或真实 Home 写入；纯函数通过不能代替发送闭环。resident/task/expand 配方与自定义 recaller 仍按后续 S3-C 交付，既定 P0 完成门不变。

2026-10-23 工程验证：`pnpm quality` 通过（类型、构建、公开 API、结构与文档门、67 文件 679 项稳定检查、干净包及 Rust）；`pnpm exec vitest run memory workstation agent-compaction agent-wire-history model-fallback prompt-cache --maxWorkers=4` 30 文件 468 项通过。真实 Node/本机 HTTP 已覆盖按 handle 独立计量、撤权后零派发、迟到结果不复活、实际摘要包装超额零重试/回退、App 总预算不能被分类行放大。追加的 `pnpm quality:consumer` 通过：干净安装包经公开入口发送真实本机 HTTP，正文可放下但完整包装超额时零记忆注入，足额时实际包装与终态回执逐字计数一致。首轮暴露的包外 Context 字段与旧 origin 字符串预期已迁至结构化关联，原正文、授权和版本断言保留；追加探针的变量重名和重启 Host 后旧临时凭据问题修正后重跑通过。外部模型收益、Molis 最终 App 路径与用户验收仍未完成。

## 管理、遗忘与格式采用

page/count/候选列表/preview/export 共享授权过滤。改类、TTL 延长、scope 使用范围扩大都是写决定；不能改 owner/namespace；批量动作固定授权 refs+expectedVersions，执行前复核，逐项结果能续做剩余项，不删除预览后的新条目。

遗忘先撤销条目及派生可读性，再清 SDK 条目/候选/缓存与 Molis 历史/变更正文/使用/配对。两侧沿已有删除收据以幂等步骤清理，状态区分不可读、清理中、失败可重试、完成；未完成不冒充完成。防同来源重放只保留必要操作/来源身份，不保留被遗忘正文；后来用户明确重记是新事件。

采用的两层保护与顺序冻结如下：

1. SDK 读持久行先识别 shape；未知或更高 shape 不得进入可写的内存对象。合法旧行只通过明确分类/状态映射采用，不双写旧 state/paused 假装可安全降级；采用失败不推进格式或丢原件。
2. 对 Molis **受支持产品入口**，现役 MemoryLedger 严格 schema 作为启动栅栏，采用时提升其严格版本。前置校验须发生于模型/提炼绑定、SDK 初始化和 handlers 可用之前；失败退出且无半装配。web / MCP / Home sidecar 的旧发行包必须在新版本库拒绝启动，探针证明其目标 SDK storageRoot 零写入。
3. 先停止使用该库的所有 owner，在隔离副本完成采用、重启、旧包拒绝与失败回退演练，再由受支持的新 owner 独占启动。本合同只授权隔离数据验证，**不授权真实 Home 操作**。不新增第二 root、不复制/搬迁历史正文。
4. Prologue 当前 Host handshake `schemaVersion=1` 只是协议形状，不是已有磁盘版本门；单加 minWriter/meta 标记挡不住已发行旧代码。MEM-40 的保证范围是受支持 App/Host 入口及实际旧包探针，不承诺阻止持有同 OS 权限/磁盘密钥的任意旧程序。
5. 安全回退是关闭新记忆写路径、只读排障，或经过明确数据维护的相容快照；恢复同时带回后续遗忘决定，不能复活已删内容。新 gate/映射未实测前保持新格式未启用，不宣布采用完成。

2026-10-23 用户明确确认上述支持边界：Molis 采用完成后提交 ledger4，受支持的旧 Home/Web/MCP 入口及延迟绑定必须在 SDK 初始化前被严格版本检查拒绝。直接绕过 App 使用旧 SDK 打开已采用存储属于禁止且不受支持的路径；真实 753d 反向写探针已经证明旧 SDK 可将 shape 7 降写为 2，不能把产品入口保护说成任意旧 SDK 零写。新 SDK 的格式校验、旧 App 实际拒绝、失败恢复与完整采用仍须分别验证；本次确认没有授权访问真实 Home，也不代表 Molis 采用验收已通过。

## 依赖、文件主人与验收

C0 合同与 Q0 基线可并行。实现依赖为 S1 分类/统一写门/状态与管理基础 → S2 形成和 S3 读取并行 → SDK 包/实际消费集成；并行工作只能消费已冻结窄口。Molis UI/基线/产品配方可按合同先行，真实闭环依赖可用 SDK 包。

- memory 写入/管理核心与候选决定由同一写入 owner 管理；读取/预算实现按完整职责独立，不同时改同一文件。禁止为了分工制造空模块或通用框架。
- `composition/core/{runtime,config,assemble-domains,agent-run-drive,start-agent-run}.ts`、`runtime/core/slots.ts`、事件联合类型/校验、公开导出与 API 快照只由统筹集成人合并。存在其他任务变更时对最终 head 串行复核。
- C0 本轮允许修改本合同、memory 需求/README、AGENTS 槽设计状态及唯一队列；**不改代码/公开 types，不调用模型**；用户随后已授权按可独立验收部分提交、推送、开 PR，并按依赖合并。实现时具体文件与责任在对应短片范围内由统筹分配；本刀不授权顺手改其他模块行为。

### S1 首片：陈旧修改不得覆盖新记忆

Q0 基线冻结后，本片只完成领域版本、持久形状与 CAS 写门。可观察结果是：两个进程读到同一版本后，较迟提交的陈旧修改被拒绝；正文、meta、暂停、恢复、删除都推进领域版本；重启后同一最后操作可以确认已提交，不重复生效。分类矩阵、分页、业务 key、异步召回不在本片。

`MemoryMutationOptions = { operationId, expectedVersion, signal? }` 为已有条目的必填条件，不保留无条件 overload。`update(ref, { text, origin?, meta? }, options)` 将正文及来源/批准信息一次 CAS 提交；`setMeta`、`pause`、`resume`、`remove`、`purge` 同样带条件。创建仍经 `write` 的 CAS 0 与既有 `idempotencyKey`，不把创建重试变成更新。持久窄口必须交付 `{ id, value, shape, at }`，校验正文与行身份一致；正文与索引版本不一致时有界失败，不盲重试或装入缓存。

每条记录只保留最后操作的 ID、原领域版本、命令种类和规范输入。候选决定占用时固化继承的 meta；同操作省略 meta 的重试沿首次固化值，不因目标后来编辑而重算输入，显式更改请求仍拒绝。输入比较包含正文、origin、meta 与批准来源，不包含 signal 或 SDK 生成的时间。相同操作/原版本/输入返回已提交结果；相同 ID 改输入拒绝；后续修改替换最后操作后，旧重试因版本不符冲突。删除命令仅比较删除参数，墓碑不保留已删正文、meta 或含正文的旧操作输入。signal 贯穿 Registry 异步准备，最终 Host commit 派发前取消为零目标写；commit 已派发则按结果返回已提交事实或待确认失败，取消不伪装回滚。

候选决定携候选领域版本；合并另携目标版本及完整变更，经同一正式写门一次更新，再补交候选关联。决定占用不额外推进公开版本，完成决定推进一次。首次占用前复用正式写门的确定性内容/元数据/身份校验并核对目标版本；校验失败候选零写入。占用后的正式写若失败，不凭错误文案或单独 version+1 释放决定：仅 Memory 写主人重读后确认目标的紧邻下一领域版本及持久 lastOperation 都指向另一个基于原版本的 CAS 获胜操作，才证明本操作未生效且在途同操作再不能生效。候选用占用时固定的存储 at 做条件清除，仍为 pending、公开 version 推进一次，然后返回冲突，供调用方重读后重新决定；清除 CAS 失败不得覆盖别人的完成状态。原操作已提交按既有最后操作确认补交；版本已跨多次、读取失败或无确定证据时保留原决定待对账，不猜测历史。内部证明由写主人生成，不成为 App 可填的参数或新增公共恢复框架。导入仍只创建，不覆盖现有条目，逐条走 CAS 0；批量删除逐条传入预览版本，不宣称跨记录原子性。候选的完整形成协议与批次管理在后续片接入。

允许文件为 `memory/core/memory.ts`、该目录下按完整职责确有必要的内部文件、`candidates.ts` / `export.ts` 的现役调用适配、`runtime/core/registry-store.ts` 的形状及一致读取窄口，以及对应现有/新增行为测试。装配、公开 barrel、API 快照由统筹单独接线。本片定向测试以 `--maxWorkers=2` 运行，包含真实 Node Host 的双进程观察屏障、提交前后取消、重启补交和 Registry 读写屏障；不调用模型、不操作真实 Home。统筹负责完整构建、独立复核和本片提交/PR；执行位不自行提交，避免混入其他切片。

### S1 已提交人工修改的到期后确认

**2026-11-04 短合同。** 消费 App 人工改类的 `setMeta` 及正文/适用条件/分类组合修改、历史恢复的 `update` 已在 SDK 提交，而 App Ledger 失败；跨期限重启后原请求须能核验原提交以补账。沿上方最后操作恢复和写入与召回的统一修改门修补，不新增公开查询/回执 API、持久 shape、历史表、锁或第二写主人。

仅正式唯一写口重读当前 canonical 条目，并确认持久 lastOperation 的 operationId、expectedVersion、命令种类及完整规范输入都匹配，才能使用内部 committed 检查返回原结果，豁免条目后来到期这一条件；真实 Host 提交后丢回执也以同一证明确认，不重发目标写。不得用 version+1、App 自报成功或相同分类推断提交。当前 management/save 授权、分类/来源与保留策略、scope/owner/namespace、业务 key 覆盖门、Session 与最终同步撤权仍检查。相同 ID 改正文、出处、meta、批准或适用条件拒绝；后继修改冲突，删除/清除不复活。新提交及未提交请求仍执行当前期限门；create、replace、renew 不纳入，普通读取不因此恢复，取消不将已提交事实伪称回滚。

原请求匹配与丢 Host 回执确认这两个返回出口，在最后一次异步授权后还须复用 MemoryRecords 已观察版本检查；同一主人通过公开读取已观察到后继更新、墓碑或清除时，拒绝旧结果。只检查既有观察，不新增持久读取、授权重试循环、全局锁或跨 Runtime 原子快照承诺；当前授权和原取消语义保持。

硬边界为原操作证明、当前授权、单一写主人及 Host CAS；复用现 Host/authority，不新增槽或配置阈值。App 提供完整原决定、当前许可并拥有 Ledger；用户确认与重试入口仍归 App。允许修改 `memory/core/memory-mutations.ts`、`memory/core/access.ts`、模块 README、本节及 `packages/sdk/test/memory-edit-replay.live.test.ts`。回滚仅撤去这两命令的内部接线，无存储迁移；不改 vendor、App 锁文件、性能实现或质量门。

验证使用公开 Runtime/Node 与非空临时磁盘，固定 Node 24.14.0 / pnpm 11.9.0。两个命令均先证明“真实提交、调用方 Ledger 故障、shutdown、跨 TTL 重开、同请求回原版本且零新写”的反例，再验证 Host 提交后丢回执、未提交到期、输入变更、后继/删除、当前授权与最后等待撤权、调用身份及 Session 失效；实际落盘状态保持，任务读取仍拒绝过期条目。经统一 machine-slot 串行运行 `pnpm exec vitest run packages/sdk/test/memory-edit-replay.live.test.ts --maxWorkers=1` 和相关 mutation/state/candidate-expiry/final-authority 回归，再做类型、build、公开 API/结构及干净包公开消费者检查；不运行 Full、付费模型或真实 Home。本地 SDK 工程结果不等于 Molis 已采用或 B1 产品验收，原 App 故障断言保留。

本片局部工程证据（2026-11-04）：准确 `ccafbb74` 基底上，两命令的跨 TTL 重启与 Host 已提交丢回执共 4 条反例先报 `MEMORY_SCOPE_DENIED`，修补后通过；定向 7 文件 143 项通过，补齐取消对照后本片文件 34/34，零跳过。最终类型、当前源码 build、公开 API、相同基底棘轮、文档链接与现役结构通过。独立临时消费者离线安装本树 tgz，只从 `@prologue/sdk` / `@prologue/sdk/node` 调用，两个命令均证明原结果、零再次提交、撤权及新到期修改拒绝。取消不伪装回滚：新写入前 abort 零提交，已提交且获准的原操作即使 signal 已 abort 仍返回既有事实。没有运行 Full、付费模型、真实 Home 或 Molis 换包后的完整产品旅程，不标 App 已采用、B1 产品完成或用户验收。

**同日独审后的必要修正。** 上述初版证据没有覆盖最后授权等待期间的已观察状态：另一真实 Runtime 已提交删除，原主人公开 get 已观察到删除，原重放仍可能返回旧正文；初版 tgz 不作为采用候选。两命令、两个返回出口、后继更新/删除/清除的 12 条真实交错反例先全部失败，再沿原 assertCurrent 修补后通过；不把取消当作已提交回滚。最终同树定向 7 文件 157 项、类型/build/API/精确基底棘轮/文档通过。重新构建打包并独立离线安装后，原两命令恢复消费者和独审删除交错均通过，后者返回 `MEMORY_NOT_ACCEPTED` 且零再次提交。该修正仍待原独审复核，不扩大到未观察变化的跨 Runtime 原子快照或 Molis 产品验收。

### S1 第二片：分类由 App 定义，所有入口服从同一授权

本片依赖第一片的版本/CAS/恢复合同。独立可观察结果是：App 可保存并按自己定义的场景、类型和生命周期读写记忆；Coding 与助理使用方的并行调用不串权限；撤销 grant、停用分类、到期和 Session 暂停后，后续读取或尚未派发的写入被阻止。现有关键词/字符上限继续如实标示，**不宣称已完成 S3 的扫描预算、token 预算或最终回执**。先通过本片公开入口验收，再交付形成与读取扩展。

**唯一身份与公开入口。** `MemoryCallerContext` 含可信 `consumer`、`currentScene`、`purpose: management | task` 及可选 `sessionRef`；Runtime 从 Host 握手取得 appId，不允许 query/meta/model 替换。App 在 `createRuntime` 注入 `memoryAuthority`，其 `authorize(requests)` 是查询当前 grant 的只读批量窄口，单条使用长度 1 的数组；App 必须以同一份当前 grant 快照决定整批是否允许。请求只有规范的动作、scope/owner/namespace、ref/version、分类及来源/批准/期限必要投影，不得到正文、Host 或写库能力。Runtime 的 `bindMemory(context)` 只绑定并冻结调用身份，返回同一写主人下的 memory/candidates 视图，不创建第二份持久库或独立队列。现有 `runtime.memory` / `memoryCandidates` 只使用 authority 显式给出的 defaultContext；缺 authority/context 时明确不可用，不回落全库权限。模型工具参数只能收窄查询，不能选择 management 身份。

**分类与配方。** `config.memory` 装配有版本的 taxonomy/matrix，沿已有配置优先级；`meta.kind` 仍是类型唯一真值，`meta.classification` 保存 scenes/lifecycle/extra，Session 生命周期另携可信 Session ref。仅新写/新候选可物化 App 显式默认分类；hydrate/修改旧数据不补默认。未知/停用值不能参与任务读取、新保存或晋升，仍可在独立授权下管理读取、删除和改类。写入多场景必须获准全部场景；currentScene 决定规则匹配，条目标签不是 grant。off 保留独立授权的管理读/删；没有 taxonomy 只开放上述管理能力，不能用旧无分类数据绕过任务门。SDK 默认 manual；显式要求本片未装配的 formation/promotion/recaller/token/scan/undo 能力必须装配失败，不能接受配置但不执行。后续片接通后再开放对应选择。

**同一道门。** write/update/setMeta/pause/resume 使用 save；候选 propose/accept/promote 保留各自真实动作，即使最终委托正式写主人也不能退化成 save 绕开批准限制；remove/purge/removeScope、discard/expire 经过 delete；get/list/preview/export 根据可信目的走 read 或 manage-read。导入逐项走正式 save，管理查询也不能绕过 owner/namespace 和 App grant。task 视图不可取得管理读取、直接正式保存、批准、晋升或删除能力。候选补交与幂等重试仍重查当前授权，不能因 operationId 已知而泄漏结果。settleInto 按 by.person/by.policy 保留 accept/promote 动作，候选与正式目标的 before/after 各自授权；候选 get/list 正文仅供 management 视图，task 视图拒绝。

**当前性、异步与取消。** get/list/preview/recall、候选 get/list 和 export 改为 Promise；同批迁移所有现役调用，不留同步壳。读取从持久窄口重读 canonical 当前记录，返回前复核权限/期限/Session；旧缓存不作真值。修改在规范输入与 CAS 条件检查后求授权，将不可由公开参数替换的提交检查交给 Registry 窄口，在异步准备完成后、Host commit 派发前再次检查 grant 和 signal。派发后的撤权/取消不能倒写已发生事实，沿第一片的结果/待对账语义交还。只有删除后的墓碑保存授权与幂等所需最小内部身份投影（scope/owner/namespace、kind/classification、Session ref）；活条目身份从 meta 读取，墓碑形成时才保存投影，不能持有两份可变分类真值。删除仍清空正文、证据、旧操作内容；缺身份时不能扩大为 owner 全域授权。

**整批使用的复核。** `getMany(refs, options)` 提供正式条目的有界调用方集合重读，缺失条目不返回，越权或集合内版本变更则整次失败；不是全库分页或跨记录事务。list/recall/toContextItems、候选 list、跨范围 export 与 Run 最终使用先完成 canonical 重读和生命周期检查，再对实际返回/使用的整组条目作一次当前 grant 判断；不能以逐条授权或 Promise.all 代替这一判断。最终批量判断后仍须复核等待期间可能到期或归档的生命周期，随后执行同步的已观察版本检查与结果组装/派发；除必要的 Session/Host 时钟再核外，不再插入持久重读、Context 打包或 Provider 准备。迟到的持久读或写回执不得降低该写主人已观察到的版本或恢复已清除正文。这里的授权生效点是授权主人的整批判断；派发前检查不宣称把独立 grant、Session、时钟、持久库与网络 Host 合成原子事务。该判断之后发生的外部变更遵守既有派发后语义，不增加全局授权台账、无限复查或分布式锁。

**Session 与 Run。** Session 活跃性从已有 Session 主人窄口读取，不能以 App 自报 active 替代。archive 是可恢复暂停，unarchive 仅在原期限内恢复；purge 为结束。expiry 生命周期要求明确 expiresAt，读取不续期。AgentStart 的 memory 上下文仅由可信 App 输入 consumer/currentScene，Session ref 由当前 SDK Session 绑定，purpose 固定 task；沿既有 Run 冻结机制保存策略/词典版本、上下文和角色收紧条件。普通 label/默认分类/算法配置变化作用于下一 Run，撤权/删除/Session/到期仍实时重查。App 的“立即停用分类”同时撤销该分类当前读写许可，由 authority 根据请求中的 canonical 分类检查；不能只改下一 Run 的 taxonomy 配置却声称已立即撤权，SDK 不另存第二份 live taxonomy。Context 组装前重读被选条目，不能把旧 recall 的正文对象直接当当前授权。每次实际模型网络派发前再次检查本 Run 已携带的 memory ref/version 及当前使用许可；异步 pack、首轮后工具执行或模型重试期间失效时，停止后续模型请求并明确失败，不要求本片实现 S3 重排或回执。已经派发的请求仍按事实交还，不追溯撤销。explicit/task 读取意图由可信 App 选择并冻结，pinned 不自动获得 explicit 或 management 权限。

**旧自动入口收束。** 最终 assistant 回复直接进入 memoryInbox 的路径与新来源协议冲突，本片从 Runtime 自动装配/Agent 链移除；显式旧 extraction/auto-promotion 请求报不可用，不默默当作新 extractor。若保留任何公开 legacy inbox 能力，必须经同一门并迁移现役消费者；没有真实消费者必要时连同公开入口移除并同步测试/API 合同。不增加第二种自动形成入口，S2 再接持久候选的可信形成协议。

**现役读取预算。** `toContextItems` 异步返回 `MemoryContextItem = { ref, version, text, origin }`，引用与正文来自同一次 canonical 重读，不能以调用方 hit 正文替换。对整批引用去重并核对授权/版本后，先求有效 maxItems/maxChars 的交集再装入；pinned、单范围及跨范围召回合并都走此入口。放不下的条目跳过，不删持久数据。已装关键词/向量执行必须服从有效算法选择，实际未执行向量时不能报告 vectorised。模型派发前撤权或版本失效保留 Memory 稳定错误，不误报 Provider 网络失败。本片字符预算仍不代表 token 预算或最终使用回执。

共享热缓存的同步全库 `cacheSize` 不能经过异步授权，且没有产品消费者，本片移除该诊断字段；删除与失效以实际后续读取结果验证，不另加第二种计数 API。pinned 缺失引用可记为不可用，权限、到期或暂停拒绝则终止本次使用并返回通用 Memory 拒绝码，不披露细分原因。

**职责与验证。** Memory 执行位拥有 core 的分类/授权/正式写/候选/导入导出及专项测试；统筹拥有 Registry 提交窄口、composition/Agent 接线、公开导出、API 快照与安装消费者。新增内部文件只按完整职责拆分，不增加包/槽/全局 registry。定向验证覆盖两个自定义分类 App、重启、并行绑定隔离、多场景部分授权零写、无 authority/未知分类/越权查询、off 与旧数据管理、Session archive/unarchive/purge、到期、读前与 Registry 准备屏障撤权、候选/导入导出/批删全入口。真实 Node Host 与干净安装公开入口必须覆盖主链；脚本化本地 Provider 只证明最终 Context 中实际送入的内容，不作为真实模型质量证据。不操作真实 Home、不调用外部模型。质量门通过并独立评审后另开依赖第一片的 PR；不把该片并入已经提交的第一片。

业务 key 单值替换、分页/count/batch 完整管理、可信形成、可替换 recaller、token 与最终回执、Molis SDK 采用仍按既有承诺在后续依赖片实现；本片没有删减这些完成门。

### S1 管理分页与固定批量（独立交付）

本片给真实 App 提供分类查询、可继续翻页的结果，以及确认后只修改预览集合的批量入口。复用唯一 Memory 写主人和 Registry，不新增索引数据库、游标表、批次账或 disabled 字段；暂停沿用 paused，改类沿用 setMeta，删除沿用 tombstone。管理实现复用已交付的业务 key 写门，不复制其写规则。

**Host 前置。** Node 和 Tauri 的 storage.list 同义：按记录身份字典序，从上一页最后消费的身份之后继续，删除上一页末条也不能回到第一页。游标由 Host 使用现有存储加密能力封装 kind 与最后身份，并作独立用途绑定；不把原始身份、路径或密钥交给 SDK/App。游标可经 JSON 传递并跨同一存储重启，不是授权凭据；篡改、其他 kind/存储的游标明确失败。测试 Host 遵循同一语义，但不冒充原生密钥边界。每次返回实际枚举的目录名数量及读取的记录头数量；当前文件目录仍会全量枚举排序，不能宣称已经满足 S3 全部检索计算的硬上限。未提供成本的第三方 Host 必须标为 unknown，不能用页长冒充底层成本。

**Registry 窄口。** scan(scope,{limit,cursor,signal}) 一次最多消费一页 Host 记录头，仅解密该 scope 的正文，并维持 metadata/body/metadata 同版本复核。返回 rows、continuation 与实际目录枚举/记录头读取/正文读取成本；允许空 rows 但仍有下一页。limit 约束消费的记录头数量，不是授权后的结果条数。取消停止后续读取，不改持久数据。既有 list 保留，page 不调用全量 list/hydrate，也不因本页缺席清共享缓存。

**管理 page。** 查询有界过滤 scope/owner、namespace、场景、类型、生命周期、附加维度、来源以及现役 active/paused/expired/tombstone 状态。分页正文经 canonical 恢复、逐条过滤和最终整批授权/已观察版本检查；无权条目不返回，也不在 cursor 暴露其身份。可序列化 cursor 绑定规范查询、可信 App/consumer/scene/purpose 与 policy/taxonomy 版本，续页重新授权；跨页不是 MVCC，期间插入/删除不会被包装成一致快照。page 的结果条数和记录消费预算分开约束，耗尽返回 exhausted:false、stopped:limit 或 scan-limit 及 cursor；总量仅在本次调用未传 cursor 且本次穷尽授权枚举时 exact，续页到终点仍为 unknown，不提供跨页累计 count。底层枚举成本由同一读取链真实计数，仅在 App 明确授予存储工作量诊断权时交还；缺省隐藏，见下述查询范围门。

**管理读一致性补充。** namespace 精确筛选保留现役身份语义：空串与缺省不同，null 仅选缺省；长度沿用记忆元数据校验。expired 筛选以本次 page 查询开始时的一次 Host 时钟快照为准，所有内部扫描页共用该时点；续页是新的查询时点，管理读取本身不因到期而失权。初筛授权后、最终整批授权前，对本页拟返回的有限集合再作一次 canonical 单条重读；已经缺失的条目不返回，版本变化整页拒绝。重读成本由同一 Registry 读链计数，不能按返回条数推断解密次数；最终授权后不再插入持久读取。App 的总页大小及扫描预算可以大于底层单页上限，管理层按每次至多 1000 个记录槽继续扫描，仍受原总预算限制。按明确 scope/ref 确认的单条缺失由唯一记录主人更新已有的缺失标记与单调性投影，阻止迟到回执返回已经观察到被清除的正文；不因不完整页缺席而清缓存。

**预览和执行。** preview 固定有限 ref/version 与动作；执行 mutateBatch 只消费这份集合，不能重新查询扩张。预览不授予权限，每项仍经过相同写门和 CAS。返回逐项 completed/conflict/not-executed/unknown，物理清除后仅可确认缺失的项另标 already-absent；不能把缺失推断成该 operation 已成功。取消保留已提交事实并把剩余项列为未执行；不明提交停止后续项，沿同 operationId 重查/续做。没有跨记录原子承诺，也不自动回滚已完成项。批次的输入与 operationId 必须稳定，不建立第二写队列或持久台账。

**可配与可换。** Host 的列表执行沿现有 host 槽；目录与正文不泄漏、授权、版本和取消边界不可配。管理 limit/扫描消费与批次上限属于 config.memory 的管理配置，由 App 收紧；不混用尚未实现的 S3 maxScanned/token 算法承诺。筛选、确认和重试界面归 Molis，本片提供公开 SDK 窄口。

**验收与文件主人。** 覆盖多页、空匹配页、末条删除后续页、同存储重启、篡改/跨 kind 游标、跨 owner/namespace 不泄漏、真实底层成本、到期/撤权、并发版本冲突、固定预览后新增不受影响、批次中途取消及不明提交。真实 Node 磁盘、原生 Rust Storage、Tauri 适配边界和干净安装 SDK 均验证；不以 Mock 代替原生分页。Host 执行位拥有 node-storage/tauri-storage/testing memory-storage、原生 storage/command 和定向测试；管理执行位拥有 memory/core/management 与其测试；统筹拥有 Registry、scope、共享类型/装配/导出、文档及最终质量门。本片不调用外部模型，不操作真实 Home。

### S1 管理查询范围与成本可见性（独立交付）

`memory.page` 在任何 Host 时钟/存储读取前调用可信 `MemoryAuthority.authorizeManagement({ appId, context, scope, owner, filter })`。它是独立的管理查询许可，不能借用 task/explicit recall 的许可；off 仍允许获准管理。缺装配稳定 unavailable，拒绝稳定 scope denied，均零存储 I/O。scope、规范化 filter 和绑定 context 在首 await 前固定，交给 App 的投影与内部查询不共享可变对象。逐条及最终整批 manage-read 许可仍不可省略。

该窄口复用 `{ allowed, storageCost?: "visible" | "redacted" }`，不是新策略槽。`visible` 明确授予本 App 存储工作量诊断权，可能包含其他 owner 的物理记录槽/目录量。开始与 canonical 重读完成后各检查一次查询范围；只有两次都明确 visible 才返回真实成本，否则 `scanned` 和全部 cost 字段为 unknown，end/scan-limit 的 stopped 也为 unknown。授权内条目 cap 的 limit 可保留；cursor/exhausted 继续表达能否续页，不承诺跨页事务或时序隐私。返回前最终条目 grant 后仅同步版本 fence 和组装结果，不增加异步读取。

总量合同不变：只有无输入 cursor 且本次穷尽时，total 才为授权返回集合的 exact；其他情况 unknown，不累加跨页、不新增 count/index。批量 preview/mutateBatch 仍沿固定 ref/version 和唯一写主人。本片只改 memory/core 的 access/management、实际 page 消费夹具、相关真实 Node 专项及本 README；公共导出、API 快照和干净包由统筹接线。验证 alice/bob 物理计数隔离、拒绝零 I/O、off 管理、末次撤权/诊断撤回、异步等待中的固定 scope/filter；不操作真实 Home或外部模型。

2026-10-23 工程验证：整合 main `d75250719a84fdeaf3df92821a20fa5be06552b1` 后完整 `pnpm quality` 通过（67 文件 679 项、类型/API/结构、干净安装真实 Node/本地 HTTP、Rust fmt/clippy），相关 Memory/Agent/Context 32 文件 461 项通过。8 项新真实 Node 用例先复现缺查询许可仍扫描、Alice 可见条目不变但 Bob 新增使 scanned 从 1 增至 4，再验证拒绝零 I/O、默认 unknown、显式诊断、末次撤权、off 管理与异步输入隔离。公开新增两类型和管理成本 unknown 形状已刷新两份快照；首次仅因名字快照未刷新失败，原记录保留。App 接入、最终产品与用户验收尚未完成。

### S1 停用与恢复（独立交付）

消费 App 必须区分「依据待复核而暂停」和「用户或策略主动停用」。本片沿用同一 Memory 写主人、领域版本、Host CAS 与管理入口，补 `disable(ref, reason, options)`；不以 paused 代替 disabled，也不新增状态表或另一条恢复写链。对应消费验收 MEM-04、MEM-15、MEM-28、MEM-29、MEM-34、MEM-40 的状态部分。

持久条目以现有 paused 和新增 disabled 的互斥记录表示非 active 状态，二者都含有界原因及可信时刻；没有非 active 记录时为 active，墓碑仍优先。disable 可以从 active 或 paused 进入 disabled；pause 不得把 disabled 降成 paused；只有显式 resume 能从 disabled 恢复。正文修改、改类和 key 替换保留当前停用状态，不能借这些写入恢复任务读取。resume 重新检查当前分类、期限、授权和不可变 key，使用调用方的 expectedVersion 和 operationId；过期、撤权或陈旧观察失败时不推进持久版本。删除清除两种状态的说明，避免保留已遗忘内容。

Memory 行 shape 升级到 6，旧 shape 只按已有字段解码；新状态不能写成旧 shape，也不能同时保留 paused/disabled。真实旧 shape5 writer 读取 shape6 必须拒绝，不用双写字段声称安全降级。现有 Molis 停用状态的采用与 ledger 严格版本升级由后续接入片负责，本片不操作存量 Home。

管理 page 的状态过滤、固定 preview/mutateBatch 同步支持 disabled/disable；任务 get/list/recall、pinned 和 Context 重读不能返回 disabled 正文，管理读取仍能查看与删除。沿用现有 reason 大小界，不另加产品阈值。暂停与停用的意义是硬合同，App 决定何时发命令，用户界面归 Molis。

验证覆盖公开入口状态转换、状态保持、陈旧版本/并发、取消、到期与实时撤权、固定批量、真实 Node 持久化重启和旧 writer 拒绝。允许路径为 memory/core 的记录/修改/读取/授权/管理与定向测试；统筹负责 memory.ts 公开入口、API 快照、模块 Contract、唯一队列和最终质量门。不实现 SDK 历史恢复、候选 TTL/来源屏障、提炼槽或召回预算；这些仍是后续 P0 的必要项，不因本片交付而省略。

2026-10-23 工程验证：完整 `pnpm quality` 通过，包含类型/build/API/结构与质量门、67 文件 679 项稳定回归、干净安装公开 SDK 的真实 Node/本地 HTTP，以及 Rust fmt/clippy；Memory 定向 15 文件 219 项通过，其中状态新增 20 项。另以保存的 shape5 SDK 包创建旧条目，再由 shape6 包停用：旧包 hydrate/update/同键 write/purge 全部 `REGISTRY_SHAPE_AHEAD`、Host commit 为零；新包重启后仍停用，显式 resume 到 version 3。首轮沙箱真实 HTTP 监听被 `EPERM` 拒绝，保留失败日志，改在获准的本机环境完成同一检查，未放宽测试。使用 Node 24.19.0/pnpm 11.9.0，Node 与声明 24.14.0 有版本差异。本片尚不证明 Molis 接入、真实模型收益或用户验收；SDK 导出 v1 的既有字段范围保持，完整分类/状态导出合同仍按 P1 处理，Molis 现有导入导出能力须在接入片保留。

#### 过期条目的管理停用

消费 App 的到期维护需要将已过期条目标为 disabled，当前 pause / disable 被普通修改的期限门拒绝。本刀只修正式条目的这两项已有命令：management 用途、原 save 策略与当前 App grant 仍全部成立时，可以减少可用性；只豁免目标已到期，不清除/延长 expiresAtMs、不替换正文或分类、不恢复读取。resume、update、setMeta、业务 key replace 仍按当前期限拒绝。Session 当前性、scope/owner/namespace、内容门、expectedVersion/operationId、取消与最终提交前撤权检查保持。新状态及同操作重放沿同一 Memory 写主人和 Host CAS，不增加公开参数、shape、授权动作、状态表或后台任务。

硬边界是只读入原 canonical 身份、保留期限与现授权；App 决定何时请求暂停/停用，用户界面与维护调度仍归 App，不新增配置或槽。允许改 memory/core/access.ts 与 memory-mutations.ts、现模块 Contract/本短合同/执行队列、状态真实 Node 测试和干净包消费者。验收覆盖到期 pause/disable 后重启、期限不变且不召回、普通改写/恢复拒绝、scope/namespace/撤权/取消与旧版本零写，以及已提交同操作不重写。只用隔离 Node 存储，不调用付费模型、不操作真实 Home。

2026-10-23 工程验证：新增真实 Node 反例修前 7 项失败，修后状态 27 项通过；访问、管理、业务 key、普通修改、候选期限/来源/决定、晋升与 Run 投影共 10 文件 218 项通过。完整 `pnpm quality` exit 0，包含类型、构建、API 快照、结构/粒度、68 文件 684 项稳定回归、干净安装公开入口和 Rust fmt/clippy。安装包实际验证到期 pause/disable、重启状态/原期限保留、同 op 重放以及恢复/清 TTL/任务读取拒绝。Node 24.19.0 与仓库声明 24.14.0 不同，pnpm 11.9.0；无付费模型、真实 Home 或消费 App 实操，不以工程证据宣称 Memory P0 完成。

### S2 前置：候选自身期限（独立交付）

候选是否仍可决定，和接受后正式记忆采用哪种保留期限，是两个已有事实。accept、promote、settleInto 必须先按可信 Host 当前时刻检查持久候选自身 expiresAt，不能用修改后的 meta 或目标条目的长期期限替代该检查。对应 MEM-21、MEM-29、MEM-34。候选缺省期限仍由 App 决定，SDK 不猜 14 天，也不新增第二个 TTL 字段。

复用候选决定预占、正式 Memory 唯一写口、beforeCommit、版本 CAS 和同 operationId 补交。候选在首次决定或等待授权/持久准备期间到期，禁止新的正式写入；修改目标期限不能复活它。若正式写已经确定生效而候选关联补交失败，重试仍只对账已提交事实，不因后续到期重复副作用或把已提交结果伪装为零。结果无法确认时保留需对账，不以新 operation 重放。

候选自身到期使用 `MEMORY_CANDIDATE_EXPIRED` 稳定码；先核当前动作/分类/范围授权，再报告该状态，不让无权调用方从期限错误获知条目事实。内部对账授权只免除已到期的时间条件，仍要求当前动作与分类、来源批准、Session 和 grant 有效；只有正式唯一写口确认同输入同操作已提交，才可返回其旧回执，所有新提交仍执行完整生命周期检查和最后的候选期限检查。

本片仅改 candidates 的期限复核及必要的窄口接线、聚焦真实 Node/故障/取消测试；不改 Runtime 槽、策略晋升规则、来源模型或新提炼流程。先复现过期候选更换 meta 的公开入口反例，再证明正常接受、三个决定入口、等待期间到期及已提交补账语义。统筹维护 Contract/公开快照，执行位不更改全局时钟或放宽期限。

2026-10-23 工程验证：整合状态片 main `8f67623a` 后，`pnpm quality` 通过（类型/build/API/结构与质量门、67 文件 679 项稳定回归、干净安装公开 SDK/真实 Node/本地 HTTP、Rust fmt/clippy），Memory 定向 16 文件 245 项通过。本片新增 26 项，覆盖过期时换长期 meta、授权与 Registry 等待、取消、已提交后到期、关联失败后跨 Runtime 补账、未知创建回执及撤权；普通 formal write 不获得候选补账权限。公共 Runtime 的 promotion 仍未装配，其拒绝零写已验证；promotion 期限语义仅由生产核心＋真实 Registry/Node 接缝验证，不声称完整自动晋升可用。干净包实际完成到期拒绝、候选保持 pending 和已提交原操作回放，未调用外部 Provider。Node 24.19.0/pnpm 11.9.0，真实模型收益、Molis 接入与用户验收仍待后续片。

### S1 并行职责：分类与策略计算

分类载体为 `meta.classification = { scenes: string[], lifecycle: string, extra? }`，类型继续只存 `meta.kind`。字典声明 scenes/kinds/lifecycles 与可选维度的稳定 ID、label、enabled/default，生命周期值映射 session/expiry/persistent；附加维度声明 one/many。显示名变化不换 ID。停用值退出任务读取、形成、新保存和晋升，原件仍可授权管理读取、删除或由人改类；不自动删除或映射成 common。未知存量分类不暗填默认。

`core/policy.ts` 拥有完整的校验与策略求解职责；不独立建包、服务、DSL 或动态 registry。`compileMemoryPolicy` 绑定装配根提供的 appId 和已装能力，产出分类校验与 `resolve`。调用 consumer/currentScene 由可信 facade 绑定；本次 currentScene 决定匹配行，条目的多场景标签只参与可见集合过滤，不将不适用场景的规则交进来。common 没有特殊放权语义。

（2026-11-29 已被本文顶部「第 113-7 批瘦身更正」取代）动作区分 save/propose/accept/promote/read/manage-read/delete；编辑、恢复、改类经 save 及对应扩权批准。off 保留授权管理读/删；manual 无自动形成，矩阵可允许可信显式保存/接受和 explicit read；reviewed 可形成候选并 task/explicit read；assisted 另可策略晋升。resident 要显式选择具体条目，不能从整类推断。没有匹配行/default 则业务动作关闭；默认配方和矩阵许可仍受 Host/角色/使用方/总开关求交。

精确行先覆盖默认配方中显式给出的字段，再对同时命中的精确行求交；动作/可见值取交集、deny 优先、审批更严、预算较小、同方式 TTL 较短。潜在重叠的算法或保留方式冲突在编译配置时失败，不能依赖行顺序。数值默认属于 memory，场景可变上限进配置；身份、唯一写口、来源核验、CAS、期限与撤权不能被策略计算关闭。

该并行执行位只改 `memory/core/policy.ts` 及定向行为测试；统筹接 `config.memory`、公开导出和生产门。先测规则不是 SDK 公共调用完成；最终必须通过两种 App 自定义分类、无匹配拒绝、多值场景不串类、上位禁止不被放宽、缺能力装配失败及重启后的真实消费者链验证。策略函数本身无 I/O；失败返回既有稳定配置/元数据错误，取消与提交事实仍由写入用例负责。

验收引用消费 spec，不重复维护编号清单：写门/生命周期对应 MEM-01～05、08/09/18/20/24～29/34/35/40；形成对应 MEM-01/02/12/13/21/24/30/31/34/35；读取/回执对应 MEM-05～07/13/14/16/20/26/27/29/32/33；合同与公开包对应 MEM-22/23，完整质量/成本/用户控制对应 MEM-36～39。MEM-10/11/19 属 P1。

工程验证按改动选择既有 memory/候选/Host 并发与故障测试，新增断言走生产入口；不能只检源码字符串。必须覆盖真实 Node Host 的重启、跨进程冲突、替换生效点中断、删除与迟到形成、包外两种 App 分类装配和所有同步消费者的异步采用。最终干净包走公开入口；涉及 Tauri 的查询/存储需真实 Host 证据，Mock 不代替。

当前仓库命令：定向 `pnpm exec vitest run <相关测试文件>`、`pnpm exec tsc -p tsconfig.typecheck.json --noEmit`、`pnpm build`、`pnpm quality:consumer`；集成后按原要求执行 `pnpm quality`。`quality` 稳定子集不直接选择全部 memory 测试，不能省略专项。S1 首片的构建、公开 API 快照和 11 个文件 182 项专项回归已通过，含最终构建包的真实双进程冲突与逻辑删除后的候选恢复；完整质量门及外部 CI 的最终结果随本片 PR 记录。未操作真实 Home、未调用模型，Molis 尚未采用本片 SDK。

完成记录分别写工程结果、Molis 最终 App 实操和用户验收。C0/Q0 已完成；本次 C0 交付只包含合同。S1/M1 及后续分类实现分别交付，审查中发现的恢复问题解决并完成最终验证后再交付对应片。具体任务状态与证据只回填消费 spec §13。没有真实模型/Host 的 B0/B1/B2 成对任务序列与全部成本，不宣称更精准或更省 token；MEM-37/39 的人工判断不能以自动测试替代。

## S1 第三片：业务 key 的单值创建与条件替换

本片对应 MEM-03/04 及写入分册的单值纠正：App 声明单值域，创建与纠正始终更新同一 canonical 条目。只新增现役写主人的命令和身份校验，不新增控制表、历史链、槽、队列或自动形成。

- `MemoryInput` 为判别联合：缺省/append 保留无业务 key 的现役创建与 idempotencyKey；reject 必填 `{domain,key}`、expectedVersion 0、operationId；replace 还必填旧 ref、旧 expectedVersion，以及完整新 tags/meta。两个 keyed 模式不能同时带 idempotencyKey。operationId 只保留在该条目的最后操作，不是全库操作索引或事实身份；后续编辑后旧命令重试冲突。
- `config.memory.keyDomains` 声明单值域；矩阵 write.keyDomains 许可子集，write.modes 为 append/reject/replace 子集并求交，缺省只有 append。域不含分类，跨场景需要不同值时由 App 声明不同域。未知/未许可域、模式、分类或当前 grant 拒绝；管理读删仍沿自己的许可，不因域停用无法遗忘。
- 业务 key 是 `MemoryEntry.key` 的不可变创建身份。App 分区由握手隔离；scope/owner/namespace/domain/key 共同确定条目，namespace 缺失与空串不同，不 trim、折叠大小写或 Unicode 归一化。旧无 key 记录不采用 key，update/setMeta 不得偷偷绑定或迁移身份。
- 现役 Host storage id 上限为 128，Registry 还拼 scope/owner 与行版本。使用 `key1.` 加版本化身份元组 SHA-256 的 base64url 摘要作短寻址，完整身份仍在加密记录内，每次持久读取核对。摘要只解决真实寻址长度，不证明授权、完整性或原子性；身份不一致拒绝，不合并。仍受现役 Host 长度约束，常见 UUID owner 必须真实 Node 验证，不扩大存储协议。
- replace 保持 ref、创建时间、paused 状态，以领域旧 version 和对应 storage at 单记录 CAS 更新内容及 `supersedes:{ref:同一ref,version:旧version}`。既有 update/setMeta/settleInto 修改 keyed 正文或元数据也需要 replace 许可；pause/resume 重核域及状态许可，不暗自换 key 或复活墓碑。删除清空内容、证据、原操作输入及 supersedes；逻辑墓碑只留授权必要身份，purge 后保留原 Host 墓碑，不复用该 key。
- 候选 settleInto 在首个异步边界前固定候选引用及目标 canonical memory ref；预检、决定占用、正式写入和补交关联使用同一组固定身份，调用方随后修改引用不能换目标。
- key 创建 lastOperation 固定规范化输入与 expectedVersion 0；同一最后操作的完全相同重试返回已提交事实，改变正文/meta/批准/来源拒绝。另一个操作或旧版本冲突。提交前取消零写；回执失联只重读确认，不重复派发；未知结果保留需对账。重启直接按 key 身份读取，无需全库 hydrate。
- 正式行 shape 升到 5；旧 1–4 保持无 key 语义，未知未来 shape 拒绝；旧 writer 对新行拒写。存量生产采用仍须消费 App 受支持 writer 门，本片不写真实 Home。

允许路径：memory/core 的 record/mutations/storage/access/policy、完整业务 key 职责文件、必要 candidates 接线和专项 tests；装配根、公开导出和 API 快照由统筹集成。本片不实现 S2 秘密/来源提炼门、候选 key 草稿、page/count/batch、SDK 历史或 token 召回。配置/域由 App 定义，用户在 App 决定保存/纠正/停用/遗忘；身份不变、CAS、当前授权和删除不复活是不可配置边界。

验收通过公开 Runtime 与真实 Node Host：同 key reject 冲突；并发同版本 replace 仅一个提交且 ref 不变；同操作重试不增版、改变输入拒绝、旧重试不覆盖后续编辑；namespace/域/旧 API 不能绕覆盖授权；回执丢失、重启、提交准备期取消与删除后重放；完整身份碰撞/格式伪装拒绝；真实 UUID owner 存储 ID 合法。定向测试最多两 worker，完整 build/API/干净消费者由统筹完成。工程证据不等于 Molis 已采用或产品验收。

## MEM-01 独立片：写前硬秘密与有界数据检查

正式 create/update/setMeta/replace、暂停原因，以及候选 propose/accept/promote/settleInto 在序列化、候选决定占用及 Registry 写入前检查所有新持久字符串，包括正文、出处、tags、嵌套元数据与键、owner、引用、业务 key 和操作身份。复用 Workspace 已公开的 `HARD_SECRET_PATTERNS`，不复制第二份模式；命中只返回无原文的稳定拒绝，不写正式正文、候选决定或 SDK 操作输入。SDK 不拥有 Molis 历史账：M2 接入必须让历史/撤销准备发生在本受控内容门通过后、正式自动修改生效前；门拒绝时 Molis 账也须零正文写入，不能以提前记账绕过本门，也不新增万能公开 validate 接口。本片尚未实现或验收消费侧的该接线。旧记录的读取与删除不扫描旧正文，不能因为有待清除内容而阻断遗忘。模式只能识别已列明的高精度形状，不承诺识别所有秘密。

输入必须是普通 JSON 数据：先以属性描述符核查和快照，再序列化；拒绝访问器、toJSON、循环、非 JSON 实例及超限结构，不执行 getter/toJSON。JavaScript Proxy 的反射陷阱不是本 plain-data 合同可隔离的 OS 边界。可选字段的 undefined 沿用省略语义；AbortSignal 是根层非持久控制对象，不参与序列化。元数据仍受原 4096 JSON 字符及字段限制。新 `config.memory.limits.maxContentChars/maxContentDepth/maxContentNodes` 默认 32768/16/4096，由 Memory 自己拥有，用于每条命令的序列化与遍历资源防护，App 可调整；不复用召回 budget、不截断内容，硬秘密规则不能配置关闭。

非清除写还检查最终复制的旧正文、元数据、创建输入和候选决定，不能以安全新正文夹带旧秘密再次落盘；有 key 条目的 creationInput 按现有重试合同保留，命中时拒绝编辑，不静默篡改。正式 remove/purge 与候选关闭/purge 仍可处理旧数据；discard/expire 现役语义只是关闭候选，正文清除需 purge，本片不把状态关闭宣称为遗忘完成。

已编码的 creationInput 与候选 decision.input 先按原始编码长度限界，再解析成原命令数据检查；不将整个 JSON 字符串再次转义计费，避免合法首写在重试或后续编辑时被同一上限误拒绝。非法编码、编码中的转义秘密和超限仍拒绝；当前授权检查先于旧候选内容检查。

导入包先按有界包资源窗口（2026-11-29 起按包内条数计，不再有 5000 条默认上限）完整检查结构与硬模式，再逐条进入实际绑定的唯一 writer 和其上限；后条秘密命中也必须零条导入，不能把整包套进单条字符上限。该预检不新增万能公开校验接口，不保证逐条授权或写入失败时跨条目原子回滚。

允许路径为 memory/core/content.ts、record/mutations/candidates/export/policy/access/management，以及 memory.ts 的 removeScope 输入边界、模块 README 与本合同及专项测试；公开导出/API 快照/composition 最终集成由统筹处理。并行 state 的 disable 原因应与 pause 共用命令检查；候选到期的 beforeNewCommit 及已提交补交语义不得被覆盖。没有新包、槽、存储或后台执行。验收使用公开 Runtime 和真实 Node 临时存储：各入口秘密反例、后条导入、深/大/循环/访问器、可配置上限、正常写与重启、拒绝前后存储字节与版本不变、旧含秘密记录可删除。只测隔离数据，不调用外部模型，不写真实 Home。

## S2 决定对账：取消待定决定并允许清除候选

（2026-11-29 已被本文顶部「第 113-7 批瘦身更正」取代）`memoryCandidates.reconcileDecision(ref, options)` 是管理命令：停止既有待定决定，封住它将来的正式写入，不重新执行接受或晋升。options 继续使用 expectedVersion / operationId / signal；原决定及正式目标只从持久 reservation 解析，调用方不能替换目标、正文或授权。未占用的候选继续使用 discard / purge。本片不称完整来源遗忘，不删除已提交或后来编辑的正式记忆。

回执只带候选与目标引用、观察版本、原决定及本次操作身份，以及 `outcome: closed | needs-reconcile`、`futureCommit: blocked | unknown`、`pastCommit: committed | not-committed | unknown`。closed 必须已证明原决定不能再产生正式写入；它不代表历史从未提交。目标当前版本高于旧条件、最后操作已不可辨时，可以报告未来已封住、历史未知，保留当前正式条目供 App 另行明确决定。存储或取消使证明/候选收尾不完整时返回 needs-reconcile；同操作可跨重启继续。

唯一正式写主人复用原记录与 Host CAS：创建目标不存在时按同一地址 CAS0 写无用户正文的领域墓碑；settleInto 目标仍为原版本时按原 storage at 推进一版，保留原正文、meta、key、停用状态和独立创建输入，只替换 lastOperation 为无正文取消命令。CAS 只能有一方获胜。精确原创建输入/最后操作可确认已提交；紧邻另一操作可确认未提交；更高版本只证明旧写不能再赢，不猜历史。Registry 的单条 identity 窄口只返回真实 Host 头的 at/tombstoned，不读取正文或扫描；该地址确有保留墓碑时，可确认未来已封住而历史未知。普通缺失、任意同码异常或读失败不能作此证明，缺该能力只报告未知。此保证限定支持的 Memory 写入口保留身份墓碑，不覆盖调用者绕过主人显式物理删除 Host 记录。

正式证明之后，候选按最初读取的 storage at 条件提交 `cancelled` 终态、version + 1，并以无正文决定身份和取消回执替换旧 decision.input。cancelled 后 accept / promote / settleInto 都拒绝。正文仍按现管理合同保留到显式 purge；purge 清除 text / origin / tags / meta / creation / decision 及来源投影，仅保留 Host 身份墓碑防重提复活。正式取消 lastOperation 不复制候选正文、证据、creation.input 或 decision.input；完整身份只含 App/范围、候选引用与决定版本/操作、正式引用与原版本。取消不对旧正文执行新写内容检查，以免旧秘密阻断清除。

候选 delete 与正式目标对应的当前管理/删除许可共同检查，提交派发前再核；来源撤回、到期或 formation 关闭不阻止管理清理，也不能代替当前授权。所有 reserve / finish / reconcile 写入固定读时 at，不能跨 await 从共享缓存取新 at 覆盖他人的终态。正式屏障与候选收尾不宣称跨记录原子：前者已发生、后者失败时用同操作对账；未知在途提交不能因本实例未派发而被抹掉。

候选 shape 4、正式 shape 7 守住新终态和内部取消命令，旧格式按原语义管理，旧 writer 对新行零写拒绝。允许路径为 memory/core 的候选记录/决定对账、正式记录/同一写主人/存储窄口、必要 Registry 身份证明、模块 README 与定向测试；公开导出/API 快照与最终包门由统筹接线。无新槽、队列、历史表或后台重试。验收走公开 Runtime + 真 Node 临时盘：迟到创建/更新两种 CAS 胜负、重启与丢回执、后续编辑保留、来源永久撤回、授权/取消、清除后重放、旧 row 配新 at 的真实交错，以及实际旧包 shape 拒写。定向最多两 worker，不调用外部模型，不写真实 Home。

2026-10-23 工程验证：整合 main `58931a5b` 后，完整 `pnpm quality` 通过（67 文件 679 项稳定回归、类型/build/API/结构、干净安装 SDK/真实 Node/本地 HTTP、Rust fmt/clippy）；Memory/Agent/Context/Registry 28 文件 457 项通过。新决定专项 18 项覆盖原 row/新 at 的真实磁盘降版反例及取消/提交两种 CAS 胜负。干净安装公开包验证占用后来源撤回、取消、重启复用回执、清除后重提拒绝。另将实际旧 shape 6/3 包与新 7/4 包离线安装到独立目录，8 个旧定向入口与 2 个冷 hydrate 均拒绝新格式、目标写入为零且 metadata 不变；新包重启清除与恢复来源后的原操作重放仍受阻。该证据限受支持入口，不替代 Molis 严格采用、完整遗忘或产品/用户验收；未调用付费模型、未操作真实 Home。

## 显式离线采用：保留旧记忆身份与已完成候选

公开维护命令统一命名为 `adoptStorage`，表达停写后显式采用存储；不保留旧名称别名。此命名收口只改模块命令、Runtime 绑定、公开声明及现役调用，不改变下述授权、格式、CAS、取消、逐页恢复与验证语义。消费 App 与 SDK 包须同步更新；沿现有采用专项、公开 API 快照和干净包验证，不新增兼容层或门禁例外。

本刀落实 MEM-40 存量采用，不是在线编辑或导入。App 先停所有写主人、保留完整可回退副本并隔离旧 writer，再通过 `runtime.bindMemory(managementContext).adoptStorage` 按 scope/owner、正式或候选类别逐页采用；完成后销毁维护 Runtime 并重开普通 Runtime。SDK 不在 hydrate 时迁移，不新增来源账、迁移状态 DB、索引或第二执行链。旧 753d 包忽略 shape 的真实行为与消费 App 启动保护分别验收；本入口不承诺阻止持有同磁盘权限的任意旧程序，兼容范围按下文已确认的旧 Molis 入口边界执行。

SDK 解析旧正式 shape 1/2 与旧候选 shape 1/2，保留 ref、领域 version、正文、出处、标签、来源、批准、原期限、状态、时间和已完成 entry 关联。旧候选没有领域 version 时沿现役读取语义取 1。App 的 classify 只收到已授权的引用、版本、状态及安全 meta 投影，不含正文、证据或旧操作输入；只可提供 classification，不能改变 kind、namespace、source 或期限，也不从正文猜场景/说话者。未分类或未知旧类别可保持未分类管理，不填 App 默认。已有采用形状只严格验证并返回 current，不能重新映射分类。

采用保持领域 version，仅由原读 storage at CAS 推进格式；这是停写后的显式 format epoch 转换，不是普通 setMeta 不推进版本的例外。所有普通编辑仍按既有 CAS/内容/分类门执行。旧合法正文和证据无损保留，不把原有秘密或旧内容当作新生成内容拒收；新增分类单独有界校验。形状未知、坏身份或无法证实的字段拒绝，不截断、不清除。

旧候选终态 accepted/promoted 且关联与时间合法时，保留终态和 entryId，仅退休不具备新版操作身份的旧 decision.input；不以当前正式版本伪造当时 entryVersion。discarded/expired 同样保留事实。pending 携不完整旧 reservation 返回 needs-reconcile，原行零修改，不能猜已经提交或为继续采用重放目标。物理身份墓碑没有正文，沿现存储语义保留，不伪造来源或已删条目的授权身份。

旧正式 tombstoned 与 paused 同时存在时，本刀返回 needs-reconcile，原行零改，不能为通过采用擅自退休其状态；旧墓碑仍有 meta 时只从其真实字段投影删除授权身份，没有身份时也阻断。该限制意味着本刀不承诺所有旧 Home 都能自动完成采用。

采用先检查当前管理范围许可，缺少或拒绝时零扫描；每条在分类回调之前及提交前核 before/after 管理授权，最终结果再复核当前范围和条目许可。按现管理上限分页，游标绑定调用者、类型与范围；不回传物理成本或总量。逐条结果区分 adopted/current/needs-reconcile/conflict/unknown；取消或中途故障保留实际已提交结果，未执行项不伪装完成。回执丢失后仅由同一行当前形状和完整转换结果证实提交，无法确认则 unknown；重启从已转换行继续，不宣称跨行原子或批次恰好一次。消费 App 只有完整遍历且无未决/冲突/未知项后才能完成其采用事务。

可替换的是可信 App 分类映射与管理授权；上限复用 config.memory.limits，用户的采用/回退确认归 App。不可配掉身份保留、原 at CAS、当前授权、旧未决决定阻断和未知结果边界。允许路径：memory/core 的采用解析/编排、现正式及候选 owner 的窄口、access 分类验证、必要 RowStore scan、模块 README 与专项测试；Runtime bound 方法、公开导出和 API 快照由统筹接线。验收用真实 753d 包产生正式更新/暂停/删除/幂等记录与各候选状态，新包公开入口逐页采用、重开验证关联与历史版本；覆盖旧 pending reservation、取消、丢回执、跨 Runtime CAS、撤权、未知形状及旧 SDK 反向写探针。不得写真实 Home或调用模型。

`verifyAdoption({scopes,limit?,cursor?,signal?})` 是整 App 离线覆盖检查。先由独立 `MemoryAuthority.authorizeAdoption({appId,context,scopes})` 授权，缺装配 unavailable、拒绝零存储读取，再对每个声明范围求当前管理许可。SDK 只通过现 Registry 的 metadata-only 有界页检查自身 App 的正式和候选库；未知 owner、坏身份或不支持形状返回 needs-reconcile，不解密未知 owner，也不向调用方返回其引用、身份或数量。已知范围的旧行返回 incomplete，未决旧决定返回 needs-reconcile；已采用行严格验证和逐条授权。返回前再复核范围与条目许可。Node 目录枚举仍可能全量，记录槽有界不等于目录枚举有界。

verify 返回每页 `outcome: complete | incomplete | needs-reconcile | cancelled`、`exhausted` 和可续 cursor；cursor 绑定管理调用者与完整声明范围，并先遍历正式库再遍历候选库。单页 complete 或最后 exhausted 都不证明此前各页成功，App 必须累计所有页，仅所有页 complete 且最终 exhausted 才可结束 adopting。离线停止写主人是完整遍历的前提，本检查不伪装并发快照或全局写锁。该额外范围只增加 memory 内只读编排、现 Registry 元数据扫描窄口和真实未知 owner/分页回归，不建清单数据库。

Host 明确 `tombstoned && !hasSecureBody` 的物理 retained-identity 墓碑视为已经无正文，不推断其已清空 metadata 的 owner；仍有密文的领域 tombstone 不适用。普通行缺 metadata 或 Host 墓碑仍声称有正文均 needs-reconcile。adopt 页的坏形状/坏身份以 `issues:[{code}]` 返回，不能伪造引用，也不抹掉该页此前已发生的 adopted 项。

2026-10-23 本片工程证据：新增 21 项公开 Runtime + 真 Node 采用专项及现 Registry/Access/Management 4 文件共 101 项通过；严格类型、复杂度门和 SDK build 通过。实际 Molis vendor 753d 包生成 7 条正式、6 条候选，用新公开构建逐页采用并重开，引用、领域版本、旧 metadata/期限/创建输入/终态关联均保留，独立 App 历史记录未变；旧正式提交前故障留下的 reservation 返回 needs-reconcile、目标零写且原行不变。另在副本重跑 753d，仍可一次写将正式 shape 7 降回 2：这是任意旧 SDK 不受本入口保护的反证，不是采用完成或消费 App 启动门已验收。全包质量与 Molis 真实采用组合由集成继续验证。
## S2/S3 最终授权：分类关闭后的候选与网络边界

本刀服务 Molis 分类限制的既有 P0 验收：关闭某一类后，仍在等待中的提炼、写入或带该记忆的模型请求不得继续使用旧许可。2026-10-24 在 main `d94a99fb`、官方 Node 24.14.0 上的真实 Node/本机 HTTP 反例确认：Runtime 的记忆授权已完成，随后 Host 的 `beforeModelDispatch` 或 `beforeNetworkDispatch` 等待期间撤权，释放后仍发出正文。原两项零请求断言失败，日志保留；这是直接生产边界证据，尚不是 Molis 完整旅程。候选 canonical-before 和提交后的异步等待分别补反例，未运行前不计已复现。

**复杂度与主人。** 复用 MemoryAccess 的整批授权、正式与候选唯一写主人、现 guard/beforeCommit、Registry CAS、每个 prepared handle 的实际 Context 投影，以及 Host 已有取消/超时。当前必须补的是这些既有窄口之间的最终同步复核与等待顺序；不新建授权账本、全局 currentCaller、最后请求缓存、存储事务框架、策略槽或持久 shape。分类语义归 App，canonical 目标与提交归 Memory，实际派发归 Host。后续续期、历史、批量及 Coding 形成触发不混入本刀。

**同步当前许可。**（2026-11-29 已被本文顶部「第 113-7 批瘦身更正」取代） `MemoryAuthority.authorize(requests)` 保留原异步 boolean 合同；新增可选 `assertCurrent(requests): void`，仅对同次已获准的精确请求收紧，不能授予被拒权限，必须同步完成。Access 冻结本批请求并返回捕获该批请求的同步复核函数；不得跨并发调用借用身份或目标。缺少此口的旧 authorizer 仍只承诺原授权 decision point，不能声称同时覆盖之后的 App 权限变化。Molis 的动态分类策略必须装配该口，以同次可信 caller/attempt 和当前策略复核全部 target/before。生命周期、当前来源等异步核验仍保留；普通读取在交付前执行复核，写入把最后一次 guard 的复核经现 beforeCommit 交给 Registry，在 await 完成后、取消检查与 Host commit 派发的同一同步段执行。无持久 store 的路径也必须执行；晋升 undo.prepare 之后使用重新检查得到的复核，不复用准备前结果。原已提交事实、App 历史准备与待对账语义保持，不把跨库流程宣称为原子事务。

**逐条答复（2026-11-12）。** `MemoryAuthority` 新增可选 `authorizeEach(requests): Promise<readonly boolean[]>`，只为 read/manage-read 而问：第 i 项为 true 当且仅当对 `authorize([requests[i]])` 会给出许可，一次调用答复一页里的每条请求。召回在扫描页（合格条目多于一条且身份不重复）上、管理列表在逐页读取时先用它。每条照旧先过本地策略，并在第一次等待之前各自捕获 Session 证明（同 checkMany）；再过两次生命周期检查（同一页共用一次时间），证明在交付前再核一次；任一项不过只去掉该条。答复先取一份快照，须恰为每条一个 boolean，否则 `HOST_RESPONSE_INVALID`，整次失败而非跳过；Authority 抛错同样失败，不变成被拒。获准的条目合成一次 `assertCurrent` 同步复核；这次合并复核拒绝时，这一页退回原来的整批与逐条授权。没有这个方法的 Authority 不进入这条路径，Host 调用次序与改前相同。它只减少等待次数，不新增授权，不改变哪条条目可见。

**替换候选。** 固定 replacement 的原 ref/expectedVersion 由正式 Memory owner 读取、核版并生成 canonical-before；形成准入和最终候选创建都通过已有 `MemoryAuthorizationRequest.before` 同时核原分类与目标分类。授权投影的 scope/owner/namespace/key 保持原身份约束；候选无 business key 时，从 canonical 原条目派生此次 prospective target 的 key，仅用于授权，不新增候选持久字段，不接受模型自报 key。这里核形成/替换权限，不额外借正文 read 权限拒绝合法提议；冲突、撤权、来源失效和取消均不得创建新的候选。

**实际网络边界。** `ModelNetworkPort.executeModelNetwork` 增加可选、只属同一 handle 的 `beforeDispatch: () => Promise<() => void>`。Runtime 回调复核该 handle 实际携带的精确记忆投影，合成当前许可、canonical 版本、预算和 Run 状态的同步复核。Node 在附件处理及现有 App guards 等待完成后、每次初始或重定向发送前调用；等待结果后同步复核、检查取消、标记 dispatched 并调用 transport。等待仍受原取消/期限约束；拒绝保持未派发，无新请求，无伪造已注入回执。回调不可替代 Host 的网络/密钥/地址边界。测试 MemoryHost 遵循同一语义。Tauri 在 JS 侧执行同一合同（[113-7](./slimming-batch-113.md) `HP-28` / `XC-P26`）：等待复核与派发前取消赛跑，取消即回 `cancelled`、零派发；通过后在发起 IPC 的同一拍同步运行围栏，再建通道、派发，拒绝或抛错时零派发。原生侧重定向逐跳不回 JS 复核，这一同次复核桥是已知缺口，留给后续 Rust 切片；SSRF / 地址等硬边界仍由 Rust 逐跳强制，无该附加约束的既有网络合同不变。

**可配与范围。** 当前授权、取消、版本、唯一写口和派发事实是硬边界；App 可替换现 memoryAuthority 的业务判断，声明分类/矩阵及用户限制，SDK 不写死 Molis 类别。终端用户仍在 App 决定读/form 开关。允许路径为 memory 的 access/read/record/mutation/candidate 与内部 owner 窄口、runtime 的既有 Registry beforeCommit、composition 的 memory/network 边界、Host contract/Node/MemoryHost/Tauri 明确拒绝分支、相应公开导出/快照、现合同/队列及测试。Molis 另在其既有第三片合同中调整 effects/authority：Memory 异步 beforeEffect 在当前授权前完成，最终 storage 包装保留同步执行检查；Session/start 等其它调用不放开。

**验收。** 两个真实 Node guard 等待期间撤销实际引用，初始及重定向均零新请求、正确未派发回执；准备两条不同 caller/目标的请求并倒序释放，禁止复核串单。真实 SDK 候选提炼等待期间只关闭 canonical-before 的形成许可，或在最终授权之后的生命周期等待中只关闭实际目标，重开后候选与正式数据符合零新写；正常 keyed replacement 仍可用。覆盖同步口错误地返回 Promise、取消、期限、晋升准备/补账、无持久 store 以及 Tauri 不支持时零 IPC 派发。定向先红后绿后，运行原 quality、干净包公开入口、真实 Node/本机 HTTP，并在 Molis 生产调用链复验。脚本模型不替代真实模型质量、成本或用户验收。

2026-10-24 本地进度：上述真实 Node 网络、canonical-before、最终生命周期等待及采用反例均先复现再修复；相邻网络 59 项、形成 52 项、采用 26 项、Memory 提交相关 107 项及最终目标 7 项定向通过（这些集合有重叠，不相加作为独立覆盖数）。独立深度评审发现无持久存储 purge 最后等待中取消、MemoryHost 同句柄重放拒绝清掉原等待两项 P2，均已有先红后绿证据并关闭；评审未发现剩余阻塞。完整类型、复杂度及 diff 检查通过，复杂度基线未调整。完整 build、API 快照和原 `pnpm quality` 已通过（68 文件 684 项稳定回归、无类型错误、干净包真实 Node/本机 HTTP、Rust fmt/clippy）。补充 Memory/Registry/网络批次 47 文件中 46 文件通过，唯一投影夹具文件 5/10；独立基线 `d94a99fb` 复现相同失败：自定义 opening 未提供对应 canonical 来源。仅修夹具来源接线并沿生产校验后，该文件 10/10 通过，原预算、重试和取消断言保留，拒绝断言加严为 `MEMORY_SCOPE_DENIED`。失败日志保留，不把修复前批次记为全绿；其余 46 文件证据仍对应未变生产源码。Molis 新包集成、生产链及最终验收仍待完成。实际运行 Node 24.14.0，未使用真实 Home 或付费模型。

## S2 有信号形成：一次提取、固定槽位与持久候选

本片只闭合 App 明确信号 → 已授权完整来源 → 一次 `memory-extractor` → 持久候选，不开启 assisted、不新增后台循环、形成批次账或来源库。App 复用既有作业队列及 worthLearning；`trigger: none` 在原件读取和 extractor 调用前返回 skipped，调用次数为零。有信号也允许零草稿。旧 Agent 最终回复的无消费者提取回调移除，不作为可信材料。

**公开入口与装配。** `bindMemory(...).candidates.form` 与默认候选视图共用 CandidateRecords、Source Port 和唯一 propose 写口。Runtime 装配 `memory-extractor` 活对象；开启非空 formation 触发必须有该槽，缺槽/来源 Port 明确 unavailable，不回落为人工无来源写。App 提供 operationId、形成触发、稳定来源引用和有限 slots。每个 slot 固定 id、scope/owner、origin、kind/classification、namespace、产品 source 标签、Session 与期限；模型只能选择 slot id 并提供正文及本次来源的支持引用，不能更改目标身份、批准、说话者或来源派生属性。所有槽位先经过 prospective propose、形成触发与当前许可，再由 Source Port 解析完整有界原文；所有类别共享一次 extractor 调用，不能按类别分次调用冒充该闭环。

**逐项重放。** App 必须在同一 operation 重试时保持 slot→目标映射；SDK 对同一固定目标下的 operationId+slotId 沿现役候选 CAS 0 和完整创建输入执行。已填槽只有相同输入可 replay，异输入冲突；后续首次填写空槽明确为 created，不称整批 replay。现候选存储按 scope/owner 寻址，SDK 不宣称能从这些记录证明恶意 App 没有跨范围更换映射。App 队列可能再次调用模型，回执如实记录每次实际槽调用和已报告 token；没有形成批次恰好一次承诺。不同 slot、重试或切块仍不能把同一 source event 算成独立证据。

**来源与内容。** SDK 从可信 Port 解码来源，extractor 无自报 speaker/derived/explicit 权。草稿必须指向本次已解析的来源及其中的非空支持片段；片段匹配只证明材料存在，不证明否定、引用、条件或语义明确性，因此本片不补 explicit/repeated、不自动批准。持久 evidence 的 `source:N` 只定位同一候选 sources 数组中的原件身份，完整 eventId/version 不截断。先完整验证本批结构、上限、秘密与支持引用，再开始逐条候选写入；每次提交仍复用当前来源、权限、期限和取消门。相关旧记忆/候选裸正文暂不进入此槽；后续 Molis 形成整合须通过 canonical ref/version 和当前读取权限接回既有 learningContext，本片不能据此声称 MEM-31 或完整形成质量已验收。

**配置与失败。** `config.memory.formation` 提供有界 sources/slots/drafts/sourceChars/draftChars/timeoutMs，默认分别为 32/64/3/32768/1000/120000；Molis 可明确选择现役每 work 3 条及自己的候选 TTL。内容仍受既有硬秘密/整体内容门。整个调用有 signal 与有限期限，取消/超时后不消费迟到模型结果，不产生新的提交；已经派发或已持久的逐项事实不抹掉。结果区分 skipped/completed/partial/failed/cancelled/timeout/unavailable，逐槽区分 created/replayed/rejected/unknown；未知存储结果保持可按原槽操作恢复，不以异常猜测未写。用量只称实现报告的 tokens，缺失为 unknown；SDK 自己的 calls 是实际 extractor 调用数，不冒充底层 Provider 尝试数。形成失败不改已完成业务 Run 的终态。

**本刀范围与验收。** memory/core 的形成完整职责、candidate-sources/proposals/records/candidates、policy/access 与专项测试；Runtime 槽闭集、composition、公开导出/快照及无消费者 Agent 回调收束由统筹接线。证明无信号/缺装配/越权零模型调用、一次调用跨分类形成且正式写为零、完整原文与独立事件保留、非法草稿整批零写、相同槽重启重放与异输入冲突、取消/撤权/撤回/遗忘的迟到结果零新写、部分提交和回执丢失真实恢复。真实 Node Host 与干净包沿公开 Runtime 入口验证；脚本 extractor 证明协议和副作用边界，Molis 生产模型/质量/成本及 assisted 另行验收。

2026-10-23 工程验证：整合 main `b266fddf` 后，完整 `pnpm quality` 通过（67 文件 679 项、类型/build/API/结构、干净安装、Rust fmt/clippy）；Memory 专项 31 文件 493 项通过。安装包公开入口实际走无信号零调用、一次 extractor 产生两条未批准候选、重启原操作 replay 与来源撤回拒绝，正式记忆始终零新写。首次公开面检查识别 `MEMORY_META_LIMITS` 已有生产消费者却仍标 experimental，修正该状态与快照后通过；未放宽检查。专项覆盖原 malformed usage 反例，cachedInputTokens 不得大于已知 inputTokens，缺项保留未知。脚本 extractor 与本机 HTTP 不代表真实模型语义质量或 Molis 产品验收。

2026-10-23 统筹整合与复核：合入实际 main `883b8354`，保留运行中展开与有信号提炼的装配、合同及公开入口。新增公开 kind/owner/classify getter 三个反例先红（执行访问器并写库）后绿；复用现 `memoryDataFields` 在入队前拒绝，路由不读取访问器。完整 `pnpm quality` 通过（67 文件 679 项、类型/build/API/结构、干净安装真实 Node/本机 HTTP、Rust fmt/clippy）；全部 `memory-*.test.ts` 30 文件 481 项通过，采用/Registry/Access/Management 四文件 104 项通过。新增干净安装公开包逐页采用、全 App 核验和重启回读，原引用/领域版本保留。Node 实际 24.19.0，仓库声明 24.14.0 警告保留；未修改声明或放宽检查。仍不代表全部旧 Home 自动可采用、任意旧 SDK 拒写、Molis 生产采用、模型收益或用户验收。


## S2 版本化策略晋升与可恢复撤销记录

（2026-11-29 已被本文顶部「第 113-7 批瘦身更正」取代）本刀闭合可信 App 策略决定 → 撤销准备 → 原正式 CAS → App 历史回执 → 候选关联。复用 `createRuntime({memoryPromotion})` 实例，不新增槽、注册表、持久表或存储 shape。完整实例必须提供固定 policy/version、decide 与 undo.prepare/record；装配根据此推导 promotionAvailable/undoAvailable，不接受调用方 capability 布尔值。旧仅有 decide 的自动回复门闩仍拒绝，Agent 最终回复自动管道不恢复。Molis 的来源、assisted 配方和现有 ledger 接线另行验收。

`decide` 只收到当前获准的 canonical 候选、预期创建/替换、原 operation 身份及由 SDK Source Port 解析的完整有界原件；新自动决定必须有可信来源。它返回 promote 或 hold，hold 抛明确拒绝且不占用候选。来源引用相等不证明语义 explicit，独立重复按 eventId 而非重试/版本计数；是否满足产品规则由版本化 App 实现决定，模型无批准入口。调用 by 必须与实际实例一致，新策略不能接管旧未提交决定。

`undo.prepare` 在唯一正式写主人内收到 exact before（替换时）与 after、固定候选/原版本/operation/策略身份。它须沿 App 现有历史/撤销主人幂等持久准备，不可凭 SDK 返回一个 capability 标记。准备前复核当前候选和正式目标许可、期限与 signal；准备后再次复核来源，再经现联合候选/正式授权和同次时钟检查，最后 signal 与原 storage at CAS。异步 App 准备与 SDK 提交不是跨库原子事务：准备失败零正式提交；准备后取消/撤权可能留下 App 的未应用准备，不能宣称 App 零写或删除潜在并发提交。

正式写确认后 `undo.record` 接收已提交 canonical entry 和同一决定身份，必须幂等保存实际版本、历史与逆操作，返回匹配 operation/candidate/策略/entry 引用及版本、非空 changeId 的无正文回执。SDK 校验回执后才完成候选关联。回调能力不能证明任意 App 真的持久化，真实消费者须以自己的现役 ledger/公开 undo 验证。错回执、记录失败或提交后取消明确报告 `MEMORY_PROMOTION_RECORD_PENDING`，只带已提交引用/版本和操作身份，不以取消伪称零写；同操作重启可补账。

已提交原操作由正式唯一写主人识别后，只走当前权限、record 与关联恢复；不重新运行 decide/prepare，不把新策略版本或来源撤回当作新批准。尚未提交的原决定仍须原策略与当前来源、期限、权限。后来人工编辑导致版本变化时保持冲突，禁止用后继正文补原自动历史，也不自动撤销后继版本。显式撤销由 App 根据回执的 applied version 经现正式 CAS 命令完成；本刀不新增 SDK 历史或 undo API。未决决定仍用既有 reconcileDecision，不宣称完整遗忘。

允许路径为 memory/core 的策略实例合同/候选衔接/正式提交窄口、composition 的装配与能力推导、公开类型出口/快照、现 Memory README/提炼需求/执行队列和对应测试。硬边界为唯一写主人、当前授权/来源/期限/取消、CAS、已提交重放与无假回执；App 可替换 decide 与现有历史 Port，配置矩阵和批准规则，用户撤销选择归 App。真实 Node 公开 Runtime 验证创建/替换、hold 零占用、缺装配、准备/记录故障、重启并发、撤权/来源撤回/到期/取消及版本保护的公开撤销；完整 quality 与干净安装验证。无模型调用，不操作真实 Home。

稳定拒绝/待补码需要扩展现 kernel 错误闭集；将完整代码类型与运行时集合职责移至同目录 `error-codes.ts`，`error.ts` 保留实例和安全编解码。公开出口不变，原代码集合/顺序保持，只新增晋升 held/pending 两码；不放宽文件粒度门。

新自动决定的最终拟写 meta.basis 必须为 explicit 或 repeated；缺失/inferred 留待审，不补默认标签。App 可在 promote/settleInto 的 change.meta 提供经本次版本化 decide 核准的依据；字符串不自证，完整来源和语义判断仍执行。原已提交操作只补账，不把新准入要求追溯为新批准。decide 只读且支持 signal，不产生 App 业务副作用。

回调错误是外部信任边界：decide / undo.prepare 的同步抛错或异步拒绝一律转换为既有 MEMORY_NOT_ACCEPTED 与固定安全消息，不透传其 message、safeMessage、stack、cause 或自报错误码。SDK 自身 signal 取消保留 CANCELLED；正式提交后的 record 失败仍为已提交待补，不称零写。本次安全收口仅改现 promotion 等待边界、对应真实 Runtime/Node 专项及本合同；验证无 signal / 有 signal 下的两种回调失败均零正式提交、公开错误不含私密输入，同操作重启恢复和既有取消行为保持，完整 quality 与干净安装通过后交付。

2026-10-23 工程验证：新增 22 项公开 Runtime + 真 Node 晋升专项通过，Memory/Registry 34 文件 552 项通过且无 skip；完整 `pnpm quality` 通过（67 文件 679 项稳定回归、类型/build/API/结构/文档、干净安装真实 Node/本机 HTTP、Rust fmt/clippy）。干净包实际执行准备持久化、正式提交后记录失败、重启后原操作补账、新策略/来源撤回不重复批准，以及按已应用版本公开 CAS 撤销。真实交错证明 record 等待中人工编辑保持后继版本，原操作返回待对账且重启不能拿后继正文补原历史。Node 实际 24.19.0，仓库声明 24.14.0 的警告保留；未更改声明或放宽检查。App 历史用隔离文件实现，未验 Molis 真实 ledger/assisted 接线、模型语义收益或用户体验，未调用模型、未操作真实 Home。

## S2 未分类旧候选的本人明确采用

本刀补齐 Molis 旧候选的明确采用：旧格式经过现离线采用后，canonical 候选仍可没有 classification；本人在 App 决定完整 kind/classification 与正式期限后，应沿原 `accept` 或 `settleInto` 成为正式记忆。原 `access` 只为 `save` 的旧身份提供管理重分类许可，导致该候选在 `accept` 的 canonical-before 检查中拒绝。这里不把缺分类补成默认值，不增加 adopted 标记或声称可认证某条记录的采用历史。

**合同与复杂度。** 对齐提炼分册「接受」和写入与召回「统一修改门」，只补 MemoryAccess 对旧身份的窄判断；CandidateRecords、正式 Memory、来源 Port、Session proof、Registry/Host CAS 继续是原主人和原调用链。当前必须是本人采用许可与反例；新 API、状态、存储 shape、迁移流程、第二份正文或来源账均不需要。允许修改 `memory/core/access.ts`、Memory 模块 Contract、相关需求、本短合同和公开入口测试；不改消费 App、vendor、锁文件、Host、Session 或其它切片。

**MCA-01 正常。** 只有可信 management 上下文中的 `accept`、目标 `approvedBy.by=person`、同一个 canonical memory-candidate ref、旧 classification 完全缺失时，旧身份才可按现 `managementActions` 的 `manage-read` 许可进入原授权。完整合法的新 kind/classification 独立通过既有目标策略；旧 scope/owner/namespace/key 和原始 before 仍原样交给 App authority，来源、候选原期限和正式期限继续分别核验。旧候选已有 Session 引用时必须原样保留到目标，继续经现 Session 绑定与最终失效检查；新目标不能借此剥掉旧 Session 权限。新正文、正式期限、目标版本与操作身份继续由原候选决定固定，不覆盖原件或重建来源。

**MCA-02 拒绝。** 本例外不适用于未知新 target、非 management、policy/promote、未知 owner、没有旧身份管理读许可、已有 classification 但不被当前策略允许、未知正式 replacement 的 before、不同候选 ref，或移除/更换旧 Session 引用。没有装配 authority、当前 grant/来源拒绝、撤权、到期、取消和 CAS 冲突继续失败。原 `save` 管理重分类语义不变，不把任意 accept 变成管理读回落。

**MCA-03 等待与恢复。** authorize 与 assertCurrent 继续核同一批新旧身份；在联合正式提交的最后等待中撤销旧身份或目标身份时，正式新增/替换为零。已持久的原接受可跨重启用同 operation/version/input 返回同一结果，原 candidate 状态/关联与正式版本保持，改决定或后继版本拒绝。未知结果仍按原候选恢复和取消对账合同，不新增重放权限。

**可配与可换。** 当前身份、同一 ref、本人批准、完整目标、旧 Session 约束、唯一写主人和最终权限不可配置关闭；沿现 Host/Source/authority Port 可装配实现。分类词典、管理读/接受矩阵和正式期限归 App 现配置与调用输入；本人在消费 App 选择采用内容、分类和期限，SDK 不预选 UI。没有新插件或阈值。

**验证与边界。** 新 `memory-candidate-adoption.live.test.ts` 只从公开 Runtime/Node Host/Store/adoptStorage 构造真实持久旧候选，覆盖 append 与 settleInto、拒绝反例、提交前撤权和重启原结果；相邻 access、candidate-expiry、candidate-settlement、final-authority、adoption、state-lifecycle 必须保持。随后运行原 `pnpm quality` 与干净包公开消费者门，检查新增公开面为零。

2026-10-24 工程验证（Node 24.14.0 / pnpm 11.9.0，主干基点 `d46e76c6`）：先保留新测试、恢复原 access 策略，accept/settleInto 两项真实 Node 原件采用均在 canonical-before 权限检查失败；恢复本片窄补丁后，九个相关文件 211/211 通过，其中新增 28 项。完整 quality 通过（68 文件 684 项、类型/build/API/粒度/文档、干净安装及 Rust fmt/clippy）；全部 Memory 42 文件 708 项通过，零跳过。独立离线安装实际 tgz 的公开消费者另行验证：旧候选明确采用、task 拒绝不改原件、正式提交后候选收尾失败、重启复用原操作完成且不追加第二条。独立深度源码评审及统筹差异检查无确定阻塞；只新增旧候选的本人采用许可，无公开签名或存储 shape 变化。逐步记录为 `/private/tmp/prologue-candidate-adoption-verify-20261024-<phase>.results.json`（red/green/quality/memory/installed）。本片达到 SDK 工程合并条件；Molis 候选编辑、真实产品旅程、模型收益和用户验收仍待消费侧验证，未操作真实 Home 或调用付费模型。

## S1 未分类正式记忆的显式只读许可

（2026-11-29 已被本文顶部「第 113-7 批瘦身更正」取代）本片补齐存量采用后保留原合法读取范围的 P0 合同。App 在既有矩阵 recipe.read 显式声明 `unclassifiedModes: ["explicit", "task"]` 的子集，缺省为空；只对 canonical 正式条目的 classification 完全缺失生效，不给 candidate、resident、保存、形成或晋升增加许可。已有存储没有逐条 adopted 标记，本入口不伪称证明采用来源；普通新写继续要求合法分类。scope/owner/namespace/source/kind 与当前消费方许可仍由原 authority 复核，App 只能在已确认的旧合法范围启用。

未分类只读许可与同一 recipe 的 actions、read.modes、算法、预算求交，按可信 consumer/currentScene 和实际 kind 匹配；off、未知/停用 kind、停用当前 scene 和匹配 deny 仍拒绝。缺分类不能证明 lifecycle/extra/retention 约束：同一已知范围若有依赖这些未知事实的 selector、visible 或 retention 规则，则保守拒绝该未分类读取，不忽略限制而扩大权限。`read.visible.scenes` 仍只约束已分类成员；unclassifiedModes 是独立显式许可，不把未分类条目解释成当前 scene 或 common。已分类 resolve/validateClassification 路径保持原规则，包括同一 scene 下 visible 排除仍拒绝。

查询 filter 的 scenes/lifecycles/extra 始终严格匹配，缺字段即不命中；namespace/kind 仍按原值匹配。只读策略投影复用现 resolved read/budgets/版本字段，不伪造 classification 或 retention.mode。真实 expiresAt/sessionRef、appliesWhen、paused/disabled/tombstone 与当前授权沿统一 access 门；无期限不补长期分类，有期限不抹除或续期。readPlan 在首次 I/O 前纳入同一显式许可和共同计算上限，最终 Context/Run 继续 canonical 重读、整批授权、版本 fence、共享字符/token 预算及现有回执。

允许路径为 memory/core policy/access/read/recall 的现职责与必要只读类型投影、候选形成消费已验证策略的类型收窄、公开 API 快照、模块 README/本合同/执行队列及专项和干净包测试；不改 Molis、不新增存储形状、槽、索引或执行链。验收走真实旧 753d 生成数据→显式采用→重开、公开 task/explicit 有界 recall/Context/本机 HTTP Agent Run；正文、meta/ref/version 保留。覆盖缺 opt-in、resident、分类过滤、未知/停用 kind、classified deny、未知限制、跨 owner/namespace、applies/期限/Session/状态、撤权/并发版本变化、混合预算及零写。脚本 Provider 只证明发送边界，不冒充模型收益或用户验收。


## S1 到期正式记忆的明确续期

本片落实既定 P0 的“本人对原 ref/版本明确决定新绝对期限”，引用写入与召回需求、本文统一写门及 memory README。消费 App 从原条目管理页取得本人决定，经现受保护 change/adapter 调用 `memory.renew(ref, expiresAtMs, { expectedVersion, operationId, signal? })`；SDK 不接收自报本人身份，管理身份与 save grant 仍由 App 的可信绑定提供。Molis 产品接线另片交付，本片不修改消费仓库。

续期只适用于有原绝对期限且已到期的正式条目。新期限必须是有限的非负整数、晚于可信当前时间及原期限；不接受 null、默认时长或清除期限。写入复用 MemoryMutations、原记录 CAS 和最终提交 fence，原 ref、正文、origin、tags、owner、namespace、key、分类、Session、来源、创建时间与 paused/disabled 均保持，仅 expiresAtMs、领域版本和更新时间变化。raw active 且仅因期限不可读的条目，在明确续期后可重新读取；paused/disabled 不被恢复，墓碑不重建。普通 update/setMeta/resume、候选接受/晋升、读取、历史恢复与撤销没有此例外。

续期内部只豁免 before 的旧期限，新的 target 期限、当前分类/保留策略（包括从原 createdAtMs 计算的 maxTtlMs）、owner/namespace、可信且 active 的原 Session、管理用途与当前 save 授权仍在异步检查后及最终提交前求交。task 调用拒绝。取消、撤权、Session 失效或新期限在等待中到期均不能提交；已发生写入不伪称零副作用。保持原操作输入和 expectedVersion，完全相同重试只返回可确认的原结果，不重新计算期限；重试时新期限已过仍受正常期限拒绝，后继编辑导致冲突，不自动改用新版本重做。

存储沿原单条 lastOperation 加 renew 命令，正式 shape 升为 8；新 reader 接受既有 shape 1–7，旧 shape 内的 renew 非法，未知 kind 继续拒绝。支持的旧 shape 7 reader/writer 对 shape 8 明确拒绝，不加迁移账本、兼容写旁路或历史正文副本；任意绕过 App 使用更早 SDK 的既有限制不变。批量命令显式排除 renew；不扩大到候选或消费 App 的 Session 管理。

硬边界是原身份、CAS、当前授权/取消和单一写主人，不可配置。复用现 Host/authority 可替换口，不增槽；期限值、保留上限和管理入口由 App 决定，时间选择与确认留给用户界面。允许路径为 memory/core 的 memory、memory-mutations、access、memory-record、management，模块 README、本合同/执行队列、现有 Memory live 回归与公开 API 生成快照。无新状态库、后台任务或阈值。

验收沿公开 Runtime 与真实 Node 临时存储：到期续期、三个 raw state、重启保持、原操作重放/换期限拒绝、并发 CAS、丢回执后重启、取消/撤权/Session 变化/等待到期零提交、无期限/非法期限/保留上限/任务及跨身份拒绝、墓碑拒绝；普通编辑到期拒绝保持，旧 shape 解码与真实旧包拒写另核。定向命令为 `pnpm exec vitest run packages/sdk/test/memory-state-lifecycle.live.test.ts packages/sdk/test/memory-mutation.live.test.ts packages/sdk/test/memory-adoption.live.test.ts packages/sdk/test/memory-unclassified-read.live.test.ts --maxWorkers=1`，随后由统筹排 build、API 快照、质量与干净包验证。本片准备期间不运行构建、测试全量或浏览器；没有实际执行的验证不记通过。

### Session 最终失效边界

每个 Runtime 装配一份由 Session 主人拥有的生命周期控制，所有 create/open/recovery 句柄经同一 SessionDeps 共用。按 Session id 只保留单调 generation 与在途转换计数，不复制或缓存持久 active/archived/purged 状态。archive/restore/purge 一开始即使旧 proof 失效并计数，成功或失败结束再次使旧 proof 失效并释放本次计数；转换中不能取得可用的 active proof，archive→restore 不会让旧 proof 复活。

Memory 在异步 Session 状态读取之前取得同一 proof，仍读取持久状态确认 active；该 proof 跨越当前授权和时钟等待，最终同步 fence 必须检查，不依赖 App 是否提供 assertCurrent。该片原先为 manage-read/delete 保留例外；下方永久清除片收紧 manage-read，只保留稳定归档读取与 delete 清理。Session 状态、授权和 Memory 提交仍属于不同主人：本 Runtime 内失效受同步 fence 保护，重启或另一 Runtime 用持久观察确认已完成状态；不承诺跨 Runtime/进程的全时线性化。

本片补充允许 session/core/session.ts、core/lifecycle.ts、core/index.ts、Session README、composition/core/assemble-domains.ts 与现有 SessionDeps 必要接线；lifecycle 仅集中同 Runtime 的 proof 失效及归档/恢复包装，仍调用 Session 原唯一持久写链。不新增持久表、Host 协议或公开 MemorySessionState 签名。真实 Node 回归覆盖时钟屏障中归档、另一句柄归档/清除、在途转换、新旧 proof、失败后的新读恢复，以及重启和另一 Runtime 的持久观察；未运行 build/quality/浏览器不得宣称其通过。

公开独立 `createMemoryStore` 的 `MemoryStandaloneBinding.sessionState` 继续只提供 App 的异步状态观察，签名与既有行为保持；它不经过 Runtime 的 Session 主人，也不承诺上述同 Runtime 的最终失效 fence。只有 Runtime 装配路径注入内部 proof，且该路径必须统一注入，不能静默退回 standalone 观察语义。

本片工程证据（2026-10-24，Node 24.14.0 / pnpm 11.9.0）：原真实 Node 三文件 86/86 和归档屏障先红后绿保留。首次 quality 在五处函数/类/文件粒度门失败，未放宽基线；复用装配结果、集中命令校验和 Session 生命周期职责后，完整 quality 通过（68 文件 684 项、类型/build/API/粒度/文档、干净安装、Rust fmt/clippy），Memory 专项 41 文件 680 项通过，零跳过。独立深度源码评审和统筹差异复核未发现确定阻塞。

独立离线安装的实际 tgz 再通过公开 SDK/Node 消费探针；续期产生 shape 8、原 ref/正文/创建时间保持，上一版 PR95 shape 7 实包 hydrate/update 拒绝且正式提交为零、磁盘字节不变，新包重开与续期结果相同。包 SHA-256 `bb0b6b79c3f744a2bb64c214472a53b74b0a50d5c61d5f0b026c1f02b5a086c5` 仅用于交付产物完整性，大小 1,359,578 B。本片达到 SDK 工程合并条件，Molis 产品入口另片接入；没有真实 Home、付费模型或用户验收，不标完整 P0 完成。

## Session 永久清除的原决定恢复

2026-10-24 已授权消费前置：SDK 工程验证已通过，消费 App 清理与完整 P0 验收仍待后续。场景：Molis 用户删除一条 Coding / Assistant 工作后，即使 SDK 清理中断或回应丢失，重开仍能沿原决定完成清理，旧会话及记忆正文不能从管理入口或迟到写入复活。原现役路径先清子记录，再 remove / purge Session；最后 purge 失败会留下 open 无法返回的墓碑，不能靠 missing 证明原操作完成。

**最小范围与责任。** Session 拥有永久结束决定及自己 Run / entries / inputs 的清理；Memory 拥有绑定正式条目、候选及当前读取/修改门。Runtime 装配公开窄口，Host 继续执行存储，不新增 Host 协议或权限旁路。Molis 的业务对象、SessionIndex 正文、Memory ledger 及删除收据由其原主人另片接线；SDK 本片不能代写 App，也不能因此删去 P0 的这些完成门。当前必须是可恢复原决定、持久结束屏障与 Memory 不复活；通用 history / 恢复 UI / 自动后台修复可后延；新表、通用事务框架、第二执行队列与完整正文恢复快照不引入。

**公开合同。** 新增 `Runtime.sessions.purge(preview): Promise<SessionPurgeReceipt>`；receipt 仅含 `state: purged`、原完整 `preview` 和完成记录 `version`；重放返回同一完成事实，不另增 replay 旗标。原 `Session.purge(preview): Promise<void>` 保持调用形状并委托同一 Session 主人，临时 Session 仍只承诺进程内。App 身份来自 Runtime 隔离；每个 Session 最多接受一个永久清除决定，原 ref + atVersion + 完整 preview 足以固定它，不再增加 SDK operationId。Molis 自己的业务 operation_id 和生命周期 revision 仍由其现 Index 保存。输入必须有界并在首次 await 前固定；不能让调用方随后改写预览。previewPurge 从 canonical root 读取版本，不沿用旧句柄缓存；首次接纳仍核 ref / atVersion，计数用于展示，不是固定成员清单或内容指纹。接受后完整 preview 固定并用于每次恢复比对。

**持久状态。** 第一次清除先重读原 Session，以 preview.atVersion CAS 接受决定；该写整份替换旧元数据、去掉 secureBody，只留下 `state: purged` 与原 preview、`cleaning` 阶段，不保留标题、目标、注入文字、Run 列表或旧请求。原记录已经被后继修改时拒绝且不清子记录。只清同一 Session 归属的 Run / entries / inputs；现 Run 记录的身份与 Session id 前缀用于重找已 remove、尚未 purge 的墓碑，不另存正文或新索引。所有清理完成后 CAS 同一记录为 `complete`，保留最小无正文删除回执，不再把最后一份决定物理删掉。普通 open / list / search / export 均不把这份记录当作可用 Session。

**预览字段快照修复（2026-10-24）。** 输入的每个公开字段及引用字段先读取一次到普通值，再对同一份值校验和构造冻结预览；不得校验 getter 的一次返回后，再把另一次未校验返回持久化。合法首次快照按原决定完成清理及重启重读，非法首次快照在接纳前拒绝，原正文与版本保留；首次 await 后调用方改写不改变决定。只修改现 `purge.ts`、真实 Node 恢复回归与本段，不新增协议、状态、配置或存储；先红后绿，以原 Session 的持久决定、子正文与重启恢复验证，不用 getter 调用次数代替结果。

该修复工程证据：`41c6ed365` 上新增真实 Node 红测确认，合法非空 Session 的 runs getter 首次返回 1、再次返回 -1，旧实现已清根正文却持久化 `cleaning.preview.runs=-1`，首次调用及关闭重开后的原预览恢复均报 `STORAGE_RECONCILE_REQUIRED`。红日志 `/private/tmp/prologue-purge-snapshot-red-20261024.log` 原样保留。修复后两个 getter 用例通过，涵盖调用方随后改引用/资源数、非法首次值零写与重启正文保留；完整 recovery/lifecycle unit/lifecycle live/memory-session-purge 四文件 69/69 通过，SDK build 与 diff 检查通过。绿例、相关回归和构建日志分别为 `/private/tmp/prologue-purge-snapshot-green-20261024.log`、`/private/tmp/prologue-purge-snapshot-related-20261024.log`、`/private/tmp/prologue-purge-snapshot-build-20261024.log`。使用 Node 24.14.0 与机器 build FIFO；统筹随后补跑最终完整 quality（70 文件 718 项）与新 tgz 独立安装，清除恢复、旧格式删除和 getter 快照三条真实 Node 消费路径全部通过；独立复审关闭该 P2，完整差异无剩余确定 SDK P1/P2。不替代消费 App 与用户验收，未调用付费模型或真实 Home。

**故障、取消与重启。** 接受决定前失败且原版本未变可用原预览重试；接受后任意子记录 remove 前、remove 后或 purge 后回应丢失，均读取同一 cleaning 决定继续幂等清理；complete 写已提交但回应丢失，重启读原回执返回。实际存储版本因本次清理推进可以变化，原确认 atVersion 与完整 preview 不变。不同 preview、错误引用、旧无决定墓碑及 missing 不能被当作原操作完成，也不取新版本重新授权。Runtime 关闭后不继续未派发写入；本公开窄口没有独立 AbortSignal，未额外声明调用级取消，已有永久结束事实不回滚为 active；恢复仍经过当前调用/Host 权限。无后台自动重试，不宣称跨存储事务或恰好执行一次。

**旧句柄与迟到写。** 沿用 App 独占其 Runtime 存储的既有前提，不新增两个独立 Runtime 同时写同 App 存储的支持。同一 Session 的原写链提升为 Runtime 内各句柄共用的唯一 lane，Run 开始/过程/终态、输入、条目与 purge 在此排定；原 Run 恢复 batch 已包含 Session 根 CAS，不另建恢复队列。清除先排在已接纳的子写之后，再持久接受决定和清理；排在其后的旧句柄先读结束屏障，不再创建子记录。原在途 start 在派出前还检查同一 proof，避免清除请求后派出模型。同 Runtime 的 lifecycle proof 继续失效；持久结束决定另守住重启与另一句柄。Session 所有读取、输入/条目/元数据/归档恢复、启动与终态提交在最终读写处识别原记录的永久结束，不能把当前新 version 当成自己的新授权再写 active。已经读到旧版本的提交依原 CAS 失败；清除接受后启动的新写在创建子记录前拒绝。读正文后发生清除的在途读取，交付前也复核，不回填旧缓存。屏障后的迟到终态明确失败，不能以无写入的成功回调继续发布旧事件或触发 onRunSettled；已有交付给 App 的正文无法追回，App 自己仍须封住迟到回填。归档恢复仍无 SDK 操作号保证，业务动作先后顺序由 App 主人管理。临时 Session 的 purge 也保留同样 begin / finish 的 proof 失效，不承诺持久恢复。

**Memory 边界。** 当前管理读的归档例外保留；永久 purged 或已不可核验的已绑定 Session 不交管理正文，delete 仍可按原授权与版本清理。保存/改类/恢复/候选决定同时核 canonical before 与 target 的 Session，去掉 sessionRef、换成另一 Session 或 long-term 不能绕过原生命周期；已授权的 active Session 改类能力保持。最终 Session proof 覆盖授权/时钟/读取等待。此门不自动物理删除 Memory，Molis 后续仍须固定合法范围内的正式/候选引用与版本，经现删除 marker 清 SDK 与 ledger 副本，冲突不能静默采用新版本。

**旧形状的明确删除定位。** M1 显式采用及本片 delete-only 承诺包含合法旧正式墓碑与已终结候选。Session 已不可管理读取时，不能为了删除先采用或交还正文。现 `memory.purge` / `candidates.purge` 的 `MemoryPurgeOptions` 可带 `identity: { scope, owner }`，与既有 ref、expectedVersion、operationId 一起固定删除对象；定位不是许可，也不支持范围自动删除。相同唯一写主人在原队列里精确读取，沿现严格 legacy 解码保留真实 ref、身份、领域版本及持久 at，仅删除路径允许使用旧墓碑 metadata 的最小身份和退休已终结旧候选 reservation；未决 reservation、身份不明墓碑及现解码拒绝的形状继续拒绝。普通 hydrate/list/get 不放宽，manage-read 不豁免 Session；删除仍过原 delete policy、当前授权、取消和 Host CAS，不另建迁移账本或删除状态机。正式删除继续沿原墓碑及物理清除两阶段，未知结果按原回执重读；候选沿原 CAS 清除并保留 Host 无正文身份。没有 locator 的既有调用行为保留，已不存在的行只表示当前无正文，不证明某次旧操作成功。App 提供既存删除 marker 的固定身份，用户决定仍归 App；硬门不可配、不加槽或阈值。允许落点为 Memory core/API 类型导出、模块 README、本短合同及现 adoption/Session Memory 测试；验收覆盖真实 Node 两类旧终态在 missing/purged Session 后明确清除、重启双阶段 verifyAdoption、错误身份/版本/撤权零写、取消、原 CAS 冲突与未决 reservation 拒绝，不能提前报告跨库采用完成。

**已交付句柄的边界。** 本片不新增撤销已交付 `Run.subscribe` 的协议；既有 Run 句柄可重放其原进程内已发布缓冲，SDK 不声称抹除了调用方已经取得的正文。这不允许新的持久写或 Session 管理读取。Molis 完整 P0 仍须先停用原运行/观察，清 AgentHost runs / sessions / restoring 与 Index / 业务缓存，封住迟到回调；产品重开、列表、回调不能复活旧正文，该完成门不后延或豁免。

**App 后续依赖。** Molis 从 Coding / Assistant 业务主人解析 canonical Session 并核现 Index owner，不接受输入自报会话。Index 只记录无正文原决定和单调 revision；前项未收口不接受相反动作，防止迟到 archive 盖过 restore。永久结束接受后封住 Index 与视图的普通读写，原 attempts / original_input / task / frozen / review_decisions 等副本清空并阻止迟到缓存回填；原删除收据只有在 SDK、Memory / ledger、Index 和业务记录各自完成后才报完整完成。项目删除不得先删唯一业务映射再猜 Session 集合。上述 Molis 代码不在本 SDK 补丁中修改。

**可配与可换。** 永久结束、原预览、CAS、当前授权、无正文回执与旧内容不复活不可配置；复用 Host/Memory authority 的现窄口，不增槽。App 提供原预览、可信业务绑定与重试决定；用户确认、分类选择和显示清理进度归 App。没有新增阈值或默认保留期限。

**允许路径与验收。** Session core/公开类型、Runtime Session 装配与现生命周期依赖；Memory access 与必要的当前读写窄口；相关公开导出/API 快照、现模块 README、生命周期需求、本合同与原队列，以及对应 Session/Memory 测试。先补真实 Node 故障反例，覆盖原版本后继修改零删除、接受前失败、每类子记录 remove / purge 失败、complete 回应丢失、重启同预览恢复与异预览冲突、无原回执不猜成功、双句柄迟到 archive/restore/输入/条目/终态写不复活、当前授权/关闭、归档管理读仍可用、purged 管理/导出无正文、去除 canonical-before sessionRef 的修改拒绝、delete 仍能清理。检查原存储结果与重开后行为，不能只验返回码。定向候选命令：`pnpm exec vitest run packages/sdk/test/session-lifecycle.live.test.ts packages/sdk/test/session-lifecycle.test.ts packages/sdk/test/session-purge-recovery.live.test.ts packages/sdk/test/memory-state-lifecycle.live.test.ts packages/sdk/test/memory-mutation.live.test.ts packages/sdk/test/memory-session-purge.live.test.ts packages/sdk/test/memory-access.live.test.ts --maxWorkers=1`；新增专项若拆文件须同片纳入。源码准备阶段未运行的项目已按下方证据补验；最终 App 实操、物理跨库清理及用户验收仍待后续。


**本片工程验证（2026-10-24，Node 24.14.0 / pnpm 11.9.0）。** 修复快照后的最终完整 `pnpm quality` 通过：70 文件 718 项稳定测试、类型、构建、API/公开面、粒度、文档、干净安装与 Rust fmt/clippy；全部 Memory 回归在快照修复前为 43 文件 742 项通过，零跳过；快照修复后的受影响 Session/Memory 四文件 69 项复验通过，未机械重复无关 Memory 回归。最终公开面为 1268 项，仅按真实导出更新快照；未调整粒度或质量上限。真实 Node 的旧格式删除回归 52 项覆盖 shape 1/2 的旧正式墓碑和终态候选、missing/purged Session、错误身份/版本/撤权、取消、CAS 竞争及丢回执恢复。输入定位 6 项覆盖 canonical 读屏障和跨 Runtime 归档后恢复，未知输入、非法输入与已清除句柄保持各自原语义。

独立 tgz 离线安装后，只从公开 SDK/Node 入口创建非空 Session、Run、entries、inputs；在子记录 purge 已发生后丢回应，持久根仅剩无正文 `cleaning` 决定，重启沿同一 preview 收尾并返回稳定 receipt，异预览拒绝、所有子记录清除、旧句柄/open/list/search 不复活。另一路对旧正式墓碑与终态候选证明：管理读取拒绝保持、错版本零清理、准确 locator 后物理正文清除、重启 `verifyAdoption` 完成。安装产物及脚本位于最终临时消费者 `prologue-purge-installed-bmgjt34t`；未调用付费模型、未操作真实 Home。

原失败保留：粒度门失败后按现有完整职责复用，未放宽门禁；受限环境的 loopback listen `EPERM` 在相同测试获准本机网络后通过。输入恢复回归前两次测试脚本把只读 Map 当数组使用，不计为产品反例；修正观测后实际旧实现报 `SESSION_NOT_ACTIVE`，仅将外层检查改为未永久清除、刷新 canonical 后仍核 active，修复后通过。独立静态评审覆盖完整 Session/Memory 差异及最终 getter 修复，原确定 P2 已关闭，没有剩余确定 SDK P1/P2 合并阻塞。

**仍未闭合的消费采用路径。** 有既存删除 marker 的 App 必须把原 ref/version/scope/owner 直接接到 delete locator，不能先要求普通 hydrate/get 交正文。SDK 提交与 App ledger 记录之间存在中断窗口，ledger 不是所有 SDK 条目的完整清单；无 marker 且绑定 missing/purged Session 的旧条目在 adoption 返回 item 前即被拒绝，目前没有可审查的合法发现入口。这是 M1 后续必须补齐的 P0 缺口，不能扫描 SDK 原始存储、推算 ID/版本、放开管理读或跳过行宣称采用完成。本 SDK 切片只完成原决定恢复、持久结束屏障和准确目标的删除，不代签 Molis 采用、业务/Index/ledger 清理或用户验收。


## M1 离线采用的无正文清理预览

2026-10-24，承接已合并的 Session 永久清除恢复，状态为 SDK 工程验证通过、待独立交付；Molis 采用桥接尚未验收。真实中断窗口是 SDK 保存成功但 App ledger 尚未登记；若原 Session 随后 missing/purged，普通管理读与 adoptStorage 正确拒绝，现 App 也就无法提出准确清理决定。本片补齐合法已知 scope 中的发现，不放开正文读、不自动删除、不把未知 owner 当成获准范围。

**最小完整结果。** Runtime 的现 bound Memory 公开入口新增 `previewAdoptionCleanup({ kind, scope, owner, limit?, cursor?, signal? })`，停写维护期按现限额有界扫描并严格解码。回执只含固定 `ref`、`expectedVersion`、`identity: { scope, owner }`、真实 canonical `sessionRef`、状态和 `reason: session-missing | session-purged`，另有无身份 issues、续页和 exhausted/outcome。没有正文、证据、旧操作输入或原始存储键。active/archived 不成为清理项，普通 adoptStorage/hydrate/list/get 的拒绝语义保持。用户确认与写入原固定 marker 由 App 完成，执行仍走现 purge identity locator，当前版本变化不得换成新版本删除。

**权限和真实状态。** 调用者必须是 management，并在扫描前和返回前复核当前 scope 管理权限；逐行先严格解码，再核当前 delete 许可，最后交付前复核存储 at、Session 观察与保留的当前授权 fence。不把任意 MEMORY_SCOPE_DENIED 捕获成可清理，也不从异常文案猜 Session 状态。Memory 使用现 Session 状态窄口；装配根通过 Session 主人内部的 canonical 状态读取区分 missing 与 purged，读取失败或坏 metadata 明确失败，不能伪装 missing。普通 sessions.open 仍不返回 purged 句柄。已知目标的 delete 例外保持，管理读不获豁免；无 Session 观察装配时明确不可用。旧墓碑用 decoded.target 的真实 deletedIdentity，未决 reservation、未知形状和身份不明行只报现有稳定问题码，不生成动作。

**复杂度与边界。** 当前必须的是现 MemoryAdoption 有界扫描/严格 decoder 的预览分支和 Session 主人无正文内部读取；复用现 cursor、限额、队列、当前授权及 Host CAS。没有新 registry、表、格式、槽、配置、后台任务或自动清理。全 App verifyAdoption 仍由原独立维护授权执行，未知 owner 保持不解密/不披露并阻塞采用完成；未知 owner 的恢复授权不在本片。硬权限、版本、无正文、真实 Session 状态不可配置；Host/authority 仍沿现插件口，App 提供范围和后续明确决定，用户确认界面归 App。

**允许路径与验收。** Memory core、必要公开类型/API 与 Runtime 装配；Session 主人内部状态窄口及现导出；模块 README、本合同、原队列与相关测试/API 快照。不改普通写入、删除状态机或 Host 协议。真实 Node 非空旧存储覆盖无 ledger 的正式条目/候选、旧墓碑 deletedIdentity、missing/purged 两类、active/archived 不披露为清理项、分页不丢行、未决/坏形状不生成动作、错范围/撤权/取消零写零身份泄露、返回前版本或 Session 改变拒绝、读失败不当 missing。通过公开包执行预览→用户固定目标的 purge→重启 verifyAdoption；该工程证据不代签 Molis ledger 3 维护桥接、完整 Home 采用或用户验收。


**本片工程验证与边界（2026-10-24）。** 同一产品源码的定向 4 文件 137 项与其余 Memory 38 文件 597 项通过，包含真实 Node、公开 Host、故障交错、撤权/取消、旧 shape 3/4/5 的 pending reservation 拒绝。完整 quality 首轮的类型、build、公开 API、质量不增长、文档链接和门禁自测通过，工程套件 717/718；唯一失败是新增三个已声明类型的名称快照未同步。按既有 public-surface 生成方式补齐后，该文件 4/4 通过，差异只有三个名称与总数；未修改产品代码或放宽断言，已通过的其余 69 文件未重复运行。随后完成原 quality 未执行的 clean consumer、Rust fmt/clippy，全部通过。首败和分步结果分别保留在 `/private/tmp/prologue-adoption-cleanup-final-validation-20261024.results.json` 与 `/private/tmp/prologue-adoption-cleanup-snapshot-finish-20261024.results.json`，不将分次执行改写为一次全绿。

另在全新安装目录 `/private/tmp/prologue-adoption-cleanup-installed-aj846epq` 只经打包后公开入口验证类型与真实磁盘：有界无正文预览四个 missing/purged 正式/候选目标，错范围拒绝，旧版本删除零变化，明确固定目标物理清除，关闭重启后 verifyAdoption 完成。包尚待以最终提交登记来源。统筹复核实际差异和结果；独立源码复核未发现确定剩余 P1/P2（未额外运行测试），此前 pending reservation 漏判已修复。结论以停写维护期和 App 独占存储为前提，不证明跨 Runtime 并发，也不代签 Molis ledger 桥接、完整用户旅程或用户验收；没有操作真实 Home、调用付费模型或发布。

## 在线无正文删除预览

2026-10-25 已授权的跨仓删除边界修复，基点 a83e0476。引用 Memory README、写入与召回的统一修改门/保留与遗忘/分类管理以及上方 Session 永久清除合同。消费 Molis 的真实反例：raw SDK 保存后没有 App ledger/index，Session purge 使 ordinary page/list 隐藏仍持久的 canonical 原件，项目删除误报 complete。本片只补在线可授权的准确身份发现；不放宽正文管理读，不把缺少个人/Character 项目归属的历史数据视为已覆盖。

**接口与主人。** `runtime.bindMemory(managementContext).previewPurge({kind,scope,owner,sessionRef?,limit?,cursor?,signal?})` 只读，按 kind 返回正式或候选的判别联合：原 ref、expectedVersion、identity、state、canonical sessionRef；候选 sources 为已有 eventId/version 列表或 null（未记录，不能推断无来源）。不交正文、origin、tags、通用 meta、evidence、操作输入或裸存储 at。正式原件没有统一来源列，来源抑制依 App 原 ledger。Runtime 装配分派到同一 Memory/Candidate owner lane，现 Registry/Host 仍是存储窄口，执行清除用现 purge 和原 operation/version，不增第二写主人。

**授权与交错。** 管理用途和当前 authorizeManagement(scope/owner) 在首次 I/O 前、返回前成立；逐项及最终批次走 action delete，保留 assertCurrent。拒绝项使本页失败，不跳过后称完整；authorizeAdoption 不调用、不授予。严格复用现删除 decoder，仅支持当前已可删除的格式；未知/损坏/身份缺失/needs-reconcile 或 pending decision reservation 报 partial 安全问题码，不自动采用、对账或删除。无 reservation 的 pending 候选仍可成为原删除目标。扫描原 at 返回前重读，变化则冲突；canonical sessionRef 保留原 Session generation proof，跨授权/读取等待最终核对，不能用后来同状态掩盖 archive→restore ABA。缺失状态观察能力或读取失败不伪装 missing。

**有界与取消。** maxPageItems/maxScanRecords 沿现配置与 Registry 扫描上限；只扫一段，空页可有推进 cursor。新 cursor 绑定 purge-preview/v2、kind、scope/owner、管理 context/policy binding，不能与离线、普通 page 或未验证索引的 v1 cursor 混用。completed 只指本页；App 累计每页，任一 partial/cancelled/error 不能在末页 exhausted 时消除。取消零写，清空当前页 items、exhausted=false、保留输入页起点；Host限流/不可用沿原错误，不新增 throttle/pending 状态或自动调度。不存在跨页一致快照，App hold 是固定完整计划的前提，SDK 不给未知 owner/项目映射补事实。

**复杂度、配置与范围。** 必须新增的是一项完整在线预览用例及公开类型，复用纯有界扫描、严格解码、权限、owner lane、Session proof；不复用离线清理用例的授权，不增加筛选 DSL、表、格式、Host 协议、slot、全局锁、只读 Runtime 或来源账。Host/authority 可换，页上限归 config.memory.limits；身份/权限/无正文/取消/版本门不可配置。owner范围、跨页累计、固定决定、用户确认与重试归 App。允许修改 Memory core/API、现 Runtime 装配/类型、模块 README/本合同、公开 API 快照与直接相关测试；不修改 Molis 或扩大 MEM40 编排。

**验收。** Node 24.14.0 的真实临时存储与打包公开入口：raw Session purge 后普通列表空而新预览返回原身份，错误version物理清除拒绝、正确原版本清除、重开无原件，另一个 owner保留；结果不含植入正文，preview零写。覆盖 formal状态/候选来源与pending reservation、manage/delete权限分离、scope拒绝零scan、撤权/取消/Session ABA/存储at竞争、limit/cursor和未知/损坏行。异常shape fixture只作严格解码证据，不冒称公开写入口可产生。定向 Memory purge preview、adoption cleanup、management authorization、Session purge及类型/build/API/质量结构门；不反复全量、无模型/浏览器/真实Home。最后 Molis采用新包另验真实项目删除链，不把SDK工程绿当作消费完整完成。

**已核当前消费的必要范围收窄。** 同一个人 owner 内同时存在项目关联与无关记忆，现 App 仅授予固定 canonical Session 集合中的删除权；无筛选的全 owner delete 会正确拒绝，却无法准备合法项目删除。因此本口新增可选单个 canonical sessionRef 精确选择：严格解码后按完整引用比较，只有选中目标进入 delete grant/原 at/Session proof；已知不匹配者不要求 delete 权限、不输出身份，evidence-only 相似引用不匹配。坏/未知行不能假定不匹配，仍 partial；选中的未决reservation仍需对账。cursor绑定原选择，换ref拒绝。App按冻结Session逐个枚举并去重，不能扩权限或猜未映射个人/Character归属；不加数组或筛选DSL。真实个人owner目标/无关/evidence-only三项验证目标预览及物理删除成功、无关保留，坏行与换cursor仍拒绝完整。

**本片工程验证与边界（2026-10-25）。** 基点 a83e0476 的真实安装包先复现普通列表为空后新入口不存在；候选包从公开 `@prologue/sdk` 与 `/node` 入口完成无 App ledger/index 原件的预览、错误原版本拒绝、固定原版本物理清除、关闭重开为空，以及其他 owner 和个人 evidence-only 原件保留。预览零写、离线采用授权调用为零；独立安装的声明编译确认 kind 同时收窄 ref/state，正式原件不能读取候选 sources 字段。最终同一生产源码的 6 个定向文件 111 项、现役结构/公开表面 18 项、类型检查、API快照、build、文档链接与以 a83e0476 为基线的质量不增长检查通过。真实 Node 13 项与 Port 故障 3 项属于这 111 项，不重复计数；pending reservation 经真实候选提交故障形成，版本竞争经同目录第二 Runtime 的公开写入形成，未使用模型。

过程中的公开 Promise 同步抛出、Session ref 验证缺少 kind 两项由定向检查暴露并修复；fixture 的过宽正文正则、权限接线及首空页误当 exhausted 均已收窄为对应合同，原失败日志保留，不把首轮写成全绿。最终打包清除重命名前的两个生成文件，不带旧 scan 产物。未跑全量 quality、Rust、浏览器、真实 Home 或模型；本片不改 Host 协议/原生实现，当前结论仅为 SDK 此入口的有界工程验证通过，待独立评审及 Molis 新包生产链复验。跨页快照、个人/Character 无可信项目归属、候选未持久来源身份的抑制完备性仍不由此入口证明。

**独审反例及必要修复合同。** 独立公开包诊断在真实 Memory 写入后仅用 Store fixture 删除 metadata.scope，保留加密正文；1f3100c6 的 Registry.scan 在 Memory decoder 前跳过该行，使在线预览误报 completed/empty/exhausted。前述验证未覆盖损坏索引层，不能据此关闭完整性缺口。当前修复新增 Registry.scanValidated 与 MemoryRowStore 对应可选能力，内部复用现 scanIdentities 的纯 header 身份校验、同一有界扫描和原读取；按 scope 过滤前及目标当前读取时先验证。缺/坏 scope、索引与存储键不对应等损坏明确 STORAGE_RECONCILE_REQUIRED；墓碑仅现有效证据 hasSecureBody=false 才能当已清。合法 foreign 仍不读正文、不交身份。在线预览必须用新能力，缺失报 unavailable，不给旧 scan 加可被忽略的布尔开关；普通 scan/list、离线采用和权限不变。页上限/opaque cursor 不变，在线游标格式升为 purge-preview/v2，拒绝旧 v1 游标续读，防止以前已跳过的坏页被带入新的完整计划。允许路径补充 Runtime Registry 窄口及 README、Memory store 合同、相关 API 快照和真实 Registry/预览回归；不改 Host 协议/持久格式。验收为独审同反例从假完整变稳定错误、正文与存储零变化，合法 foreign 无正文读取、旧扫描保持原行为、缺新能力不可用，以及当前预览与离线直接影响面通过。

索引的 scope 还须属于现 RegistryScope 闭集。现存点号连接格式允许合法名字重分割，例如 owner=review.project 的键可被改成 scope=owner.project-review、rowId=project.<原id>，仍通过拼接等式。因此仅有合法语法不足以证明 foreign：若 header 声称另一 scope，但物理键以本次完整 scope 加分隔符开头，validated scan 明确报归属歧义需对账，不读取正文、不猜哪一个 owner 为真。这会让合法前缀重叠的 foreign 也需要显式对账，是当前无正文窄口的保守边界；合法 owner 值本身仍可写入，不改格式或限制名称。不歧义的 foreign 继续零正文跳过，旧 scan/offline 不变。

**独审修复后的实际验证。** 最终生产源码直接影响回归 4 文件 59 项通过（真实 Node 预览 17、Registry 37、Port 4、离线清理 Port 1）；另选定旧离线采用/覆盖 9 项通过、70 项明确未运行。此前同一普通扫描路径的 management 24 项已通过，未因严格分支继续修改而重复跑完整 111 项。最终类型、API、结构/公开表面 18 项、质量不增长及文档链接通过。清空未跟踪的 dist 后通过机器槽完整构建，新的隔离安装包 JS 与声明消费通过：旧隐藏原件、原版本删除/重开、个人 canonical 选择、坏 scope 拒绝且正文保留。独立评审者另以公开包复跑 missing scope、wrong rowId、非法和合法 scope 重分割、有正文墓碑 Host fault，均稳定需对账且预览正文读取/写入为零；不歧义 foreign 的空页续读与 v1 游标拒绝通过，并确认合法点号前缀重叠也会需对账。原假完整 P2 的这组反例已关闭；Molis采用及历史 owner 命名不由此 SDK 局部结论代签。

**统筹完整质量检查（2026-10-25）。** 在生产提交 `28e6f049` 上，原 `pnpm quality` 完整通过：类型、构建、API/质量/文档门、70 文件 723 项稳定测试、干净安装公开消费者，以及 Rust fmt/clippy。命令经现有机器构建槽运行，Node 固定 24.14.0，未更改 quality、超时、重试或断言。日志为 `/private/tmp/prologue-online-preview-root-quality-isolated-20261025.log`。最初两次启动被 pnpm 依赖自动校验拒绝（共享 node_modules 指向另一 workspace），没有开始测试；诊断后仅移除本树的符号链接，原目标保留，按原锁文件离线安装独立依赖，再完成上述检查。前文“未跑全量 quality、Rust”保留为当时结果，本段补足这两项；未调用外部模型、未访问真实 Home，不代替 Molis 删除完整链和用户验收。


## Session 永久清除的等待正文与恢复派出（2026-10-26）

真实缺口：原 Session purge 只清本体、Run、entries 与 inputs，Orchestration 的 waits 仍保存 reason、note 和观察；旧 eligible continuation 在重开后仍可能调用 App。此刀在原 Session 永久决定下，调用原 Orchestration 主人清同 canonical Session 的 wait 正文，并封住迟到写、checker 派出和恢复 continuation 派出。普通归档保留 wait；不扩大成删除整个 task board、queue、长久 Memory 或消费 App 业务副本。

Session 的 `purgeOrchestrationRecords(ref, current): Promise<void>` 是装配注入的内部窄口；Runtime 与 Node maintenance 复用同一 wait retention。Session 接纳原 preview 并建立持久 purged 屏障之后执行；包括旧 root 已 complete 的重试也必须重新核并清旧 wait，不能只凭 root complete 推断正文已清。清理失败保留原决定；不新增 phase、版本方案、registry、删除核或普通 Runtime 冷启动。wait 正文由现 Registry CAS 移除，保留其无正文身份，首次创建按 expectedAt=0 拒绝复用已清 ID。清理不等待 wait checking 整条链：在 Session 原 lane 内同步移除 live wait、abort 原 checker，再直接调用持久清理，避免与等待 Session lane 的 checker 互等。

wait 的登记身份在首次 await 前隔离，交付快照不能改变它。board/Registry/checkLane 的实际 wait effect 复用同一个 Session lifecycle lane、generation 和持久 nonpurged 校验；外部 checker 与 App startContinuation 不在持 lane 时等待，派出前与结果落地前分别核原捕获/current。hydrate 只恢复当前 nonpurged Session 的 wait；旧 queue job 可无业务副作用结束。eligible continuation 的原派出门核同屏障，不清整个图、不声称抹除已经交付给调用方的内容或取消已经发出的外部未知动作。临时 Session 仍只承诺本进程，由原 Session 状态主人供只读状态，不能把 missing 当可用。

**2026-10-26 独审补正。** 已复现 material 在 clock await 期间 purge 完成，随后 send 将原 wait 正文复制进 envelope；原后置 current 太晚。界限是已 purged 后旧 wait 不得再产生新的持久副本，不是清所有此前合法交付的独立 envelope。material 固定原 Session current，异步准备后由原 Session effect lane 包住 delivery 的同步 send/mark、respond、complete，各段在释放 lane 前等待原 delivery.flush（部分同步写后的失败也先 drain 原 tail）。Session.acceptInjected 走自己的写入口，在 lane 外等待；App startContinuation 也不持 lane。内部 acceptSessionInjection 只接可选的 deliveryEffect 窄口，不向 App 暴露通用 effect。flush 失败沿原 continuation 失败报告，不把未知持久结果当成功，也不自动重放。真实 clock 与 Host 持久写交错验收，等待原 continuation Promise 的可观察终结而非固定时间负观察。此前 e4d27f3 工程测试未覆盖该窗口，独审失败；补正须重新验证和复审。

**持久失败的接续前置（独审 P2 补正）。** 原 materialOnce 把 Host envelope commit/flush 错误只记为附加物失败，接着调用 App，实际可得到零注入却起跑。continuation 的 material（等待本身及本次接续要求的子任务回报）是起跑前置：任一步失败，原错误沿 push/claimAtStart 失败通路返回；不改成 SESSION_NOT_ACTIVE、不继续派出或开跑。自动 push 在 claim 前失败时仍为 eligible，原 continuation-failed 诊断保留原因；本进程相同 requestKey 复用原 rejected Promise，不重放未知写。已产生的 Delivery 事实留原主人对账，不声称回滚；重启仍沿现身份和注入回执恢复，不新增 phase、队列或补偿。独立 subagent-writeback 对已结束子 Run 的回报失败报告语义保持，不能用该附加物边界吞掉本次接续的起跑前置。

公开只读 `NodeRecoveryInspection.inspectSessionWaits({ref, preview, limit?, cursor?, signal?})` 返回 `{waits: readonly ExactRef<"wait">[], cursor?, exhausted}`；只交同 App、同 Session 的固定身份，不交 reason、note、check 参数。原 Registry 负责行身份与既有分页，原 Session inspection 负责 preview/termination 对账及最终 current。cursor 是 global wait 扫描延续，不自带 ref/preview 绑定、不是完整选集证明；SDK 清理与 App 收集均从 undefined 开始，固定原 ref/preview 并穷尽。不能拿不同 preview 的续页拼成原件证明。App 必须在 SDK 删除前固定并持久化原 wait IDs 和可信业务绑定；此口不授任何 App KV 删除权。已无原 ID 计划的业务副本不能由缺席倒推为完成。

永久屏障、当前授权、CAS、坏行拒绝和原决定恢复不可配置；复用现 Host/Registry 与 checker/CollaborationHost 装配，不新增槽或阈值。App 提供原 preview、页大小、取消与既有权限；删除确认和业务副本计划归 App。允许落点为 Session / Orchestration 原 core、composition 原装配与 Node recovery、公开类型/API 快照及对应 README/需求队列/测试。验收使用真实 Node 非空 wait，覆盖终态/在途 checker、旧 complete、错 App/Session、坏行、撤权/取消、同资源 close 重试、邻居与 archived 保持、两份已复现红例和晚派出零业务副作用；跑原 `pnpm quality`、准确 b544 ratchet、干净包公开入口。独审补正后的源码工程验证通过：原 `pnpm quality` 的 71 文件 748 项、准确 b544 基线 ratchet、公开 API / 文档链接、真实 loopback / 磁盘 / 进程、Rust fmt / clippy 与干净包公开 wait inspection → cold purge → 原决定重试 → 重开无正文；追加 3 个投递与 App wait 影响文件 24 项通过。wait purge 原文件现有 25 项真实 Node 回归，新增 clock/关闭、真实 Host 投递写等待、同步取消后的部分写、注入后迟到回执与 App 回调重入；新增真实首笔 envelope commit 失败后零派出，同进程同 requestKey 再次触发保留原失败、持久写计数不增。原独审 material 红脚本未改，修后返回零 envelope，重开不留 reason；既有误派出反例仍为零 App 调用。此前 e4d27f3 的 5 个 Node 恢复影响文件 108 项未因本次仅 composition 变化重复运行。320144 首笔 envelope commit 失败却派出的 P2 原红保留；四模式公开探针只适配失败等待为 continuation-push 诊断，零派出期望未改，修后全过。原红与独审失败结论保留，补正仍待同一独审复验；正式合并/发布及 Molis 全主人采用未完成，不能据此报告完整 P0 或用户验收完成。


## Memory V0 受控入队、开场与最终派发（2026-11-04，本地增量）

本刀消费 Molis 现 Memory V0 C2/C3：Coding 完成观察沿原持久队列形成；旧自动记忆不能借下一 Run 的 caller 历史复活；来源撤回须在 Node 最后允许发送点拒绝。引用 [Orchestration 合同](../../packages/sdk/src/orchestration/README.md)、[Session 合同](../../packages/sdk/src/session/README.md) 和 [网络短合同](network-dispatch-authority.md)。独立审查对象为 86ad75e1 与候选 4ee5b912；中文审查及原始反例在临时文件 prologue-c2-c3-minimal-sdk-review-20261104.md、prologue-c3-final-send-review.log。本合同授权的结果是隔离、本地、未提交源码与工程验证，不是 SDK 采用、Molis 交付或用户验收。

复杂度取舍：86ad 的 Registry.put/get、同 handle SDK beforeDispatch、Session 事件主人及 memory.expand 已足够，沿原 Port 复用；只补 Queue 首次接纳、Session caller opening 投影和 Node 私有 transport 围栏，不新增 Registry/Memory 核心机制、槽、存储、阈值或第二执行链。明确排除 listScopes/readObservations/readCache/modelOrigin/memoryPhase 及性能实验，保留 86ad 的编辑对账实现与 memory-edit-replay 测试逐字节。

**受控入队。** enqueue 的可选 signal/beforeCommit 只属于本次首次接纳，入口首次 await 前固定 input/control。原 Registry 在 commit 前完成异步准备与同步尾检；尾检返回非 void（包括 Promise）明确拒绝。无 store 同样先检查。同 key 首次保存未确认共用原 Promise，未提交不发布 held/byKey、不可 tick。未知提交固定原 ID/key/input，经原 get 核实；读不明不派出，已存在采用真实状态、running 保持需对账，不改回 queued。仅完整读取确认 absence 后，下一调用才能以 fresh input/control、原 ID 和 expectedAt:0 接纳。合法提交后取消不伪回滚；timer 不持久化或复用原临时许可，App 的 runner 每次核当前授权。TaskRowStore.get 是必需精确读 Port，自定义 store 不能用假 absence 代替。Molis 自己沿现 schedule/effects.detach 接线，不因 SDK 增量自动获得后台权限。

**开场与原件。** Agent 交 Session 记账的是经现钩子处理的 caller promptMessages；history=session 只记本轮 user。执行循环仍收 packed recipe，Context、日期、预算与 receipt 不变。App 提供精确 Session/Run 的 SessionOpeningReader，只有有依据的 not-applicable 才保留原投影，original/user[] 只允许无歧义对齐无身份旧 user opening。peer/steer/carried、助手/工具顺序与原 replay/export 字节不改；错误、缺失或歧义是 SESSION_HISTORY_UNAVAILABLE，零派发且不消费开跑键。history/reader 必须在 parked/collaboration 首次等待前冻结。Session 对自己实际消费的 peer injection 使用现 source:peer；遗漏记本次无正文 history-projected 事件并 flush 后才能发模型。caller 原件不自动等于本人原话，App 不得用 latest/子任务回填/猜 JSON 作原件证明。

**实际派发。** App beforeNetworkDispatch 可返回本次同步只读否决 fence。所有异步准备之后依次 SDK fence、App fence、取消检查，transport 在 fetch/request 调用前复核，HTTPS proxy 在 CONNECT await 后再核。Host 是派发事实唯一主人。独立反例证明候选在 transport 第二次检查拒绝时实际零 request，却因提前置位返回 dispatched=true；本刀必须修为在 transport 确实开始 fetch/request/CONNECT 时才登记，不能按权限错误码泛化清零。CONNECT 或先前重定向已发生仍 true；拒绝不新增自动重试。细节归原网络短合同。

四层不新增：同 key/当前检查/未知不重放/原账不改/真实派发不可配置；原 Host/store/runner 与 caller Reader 可装配；App 传当次 control、历史原件与同步当前来源；本人开关、原件可见性及遗漏提示归消费 App。SDK 不代替 A2/source owner 当前性，也不宣称抵御恶意 App 回调。

允许实现仅 orchestration/core/{queue,queue-admission}、composition/core/{assemble-orchestration,runtime,start-agent-run,agent-run-admission,agent-run-launch,agent-run-drive}、session/core/{opening,conversation,session,run}、model/core/{types,event-validation}、host/plugin/{node-network,node-outbound}，以及原 orchestration/session/root index 类型导出。相关 README/两份原短合同、公开生成快照和直接测试可改；不改 gate、vendor、lock、其他仓库或 Memory 核心。agent-run-tool-runner 的记账说明仅在必要时同步，不改执行行为。

验证经共同 build/browser 槽单 worker、零重试：原 tsc --noEmit、pnpm build、public-api、QUALITY_BASE=86ad75e1 quality-ratchet 与文档链接；三主题定向测试 queue/runtime-queue-admission、session-opening/memory-session-history/session-rewind、host-dispatch-fence/host-enterprise-network，及 86ad memory-edit-replay、原 memory-run-expand/context-compaction 相关影响面。公开表面由原生成器同步。原 clean-consumer 与必要的干净安装三能力消费只在临时目录，产物标记 dirty；不跑 Full、付费或真实 Home，不提交/推送/换包。只有改动、失败或未解决疑点才补验，不把历史整套通过继承到新树。

回退：尚无新持久记录时撤本地接线；已接纳 Queue 保留原行/终态，不清库或重放。history-projected 是新增持久 ModelEvent，86ad 旧包不能读取含它的 v2 事件账或导出；不得删事件回退，须保留能读新事件的版本或前向修复。新开场 caller-only 也改变 replay/rewind 的公开视野，日期仍在实际 Context。后续提交/候选包采用要单独审准确源码、包、Molis 接线和此兼容边界。本片不解决所有旧构建采用、跨进程全时线性化、平台差异或最终产品验收。

## Memory V0 C1：可寻址 canonical Context（2026-11-04，本地增量）

沿原 requirement-order 的 Memory 记忆策略队列，不另建队列。真实用途是模型从本 Run 已获准正文取得准确 ID / scope，供 App 的 forget / replaces 寻址；本刀只实现 SDK，App 的 opt-in 与无身份工具回执另片采用。`agent.memory.addressable?: boolean` 缺省 false，开始时校验并冻结；不会增加读取、范围或权限。true 时 task / resident / expand 同一 admission 的 canonical entry 在原不可信 JSON 中携带 `memory: { id, scope }`，只从同 ref/version/readMode 的授权 snapshot 派生 scope，ID 来自 canonical ref。

Context association 可选 `modelIdentity: { scope }` 是本 Run 投影事实，不是授权。Context 同时验证 canonical 注解和完整包装：不可伪造 scope、删注解或将可寻址来源标成 summary / excerpt；只能单源 entry 且文字与 canonical 完全一致。完整身份包装与 JSON 转义计入原 Memory token 额度及每次窗口；字符选择、累计硬额度和不退款不变，不提高默认额度。

Agent 保留这个单源 canonical 数据块，但维持 context-data / preserve=false；既不交给摘要器 older、instructions、retained，也不新增 history 状态或第二身份表。string / excerpts 压缩都保留原块及相对顺序。refresh / retire 与最终 checkReads / 版本 / Node fence 优先，失效时身份和正文整块退出。不能为装下窗口静默删除身份或正文。默认 false 保持原包装及可摘要行为。Session 只持久 caller prompt，新 Run 不从旧 wrapper 或回执重建 canonical 身份。

硬边界是同源、当前授权、完整计量及整块退场；recaller / compactor 仍走现槽，App 按 Run 选择是否启用，用户界面归 App。不开新槽、config、存储、Host / Session 协议或 Memory owner。允许实现为 agent/core/start-input、compaction-history、memory-expansion，context/core/provenance、memory-projection，composition/core/agent-memory-context、agent-memory-expansion；对应三模块 README、原 compaction-retention 合同、直接测试及原生成 API 快照可改。验证：聚焦默认/冻结、canonical 伪造与计量、真实 Node/loopback 的重复额度、压缩后当前 payload 寻址、失效后有效条目继续发送，以及既有取消/发送前围栏和 caller-only Session 路径。SDK 工程验证不代签 App P2、C3 或模型质量。

`expand.omitted` 仍是本次未新增 queued 的历史候选引用，混含 duplicate 和 budget omission；不是返回时可读保证，不能直接作为模型回执。公开 receipt 形状不改，安全 App 投影与完整消费闭环尚待采用。

## Memory V0 索引存储隔离候选（2026-11-05，已批准实施，定向工程验证通过）

本刀仅在 `7155836f563407d01a4d9a0e134cac84359096b6` 的新隔离工作树实现。依据统筹提案 `specs/prologue-memory-strategy/spec.md:2016–2067` 及字节当前性、预算、恢复收束和最终独审；模块合同沿 Host / Runtime / Memory README，以及本文件原读取、管理、Session 和冷维护条款。目标是公开 Memory 读取在两完整 App kind 上使用索引有界页和阶段批读，并保持当前授权、最多两轮和删除恢复语义。性能收益未知，工程验证不代表 App 采用。

复杂度审查：当前必须是 Node Host 内一份普通 `records(kind,id,envelope)` 表及完整主键、完整 AEAD 封套、当前字节观察、原 Registry / Memory 两轮与费用接线、原维护材料返回；不加新模块、槽、全局 cache、业务索引真值或恢复日志。WAL、checkpoint、跨重启混合事务日志、后台恢复和迁移均不做。

- Host 显式选择 `memoryStorageFormat: "indexed-v1"`，Memory 装配经 ScopedStorage 声明且只声明 `memories` / `memory-candidates` 的完整 App kind；其余及默认布局仍逐文件。没有 Memory 操作不创建数据库。Node 24.14 macOS/Linux 为本次目标；不支持的运行时明确不可用，Windows/Tauri 未验证。新格式禁止直接旧 SDK 访问；采用前由受支持旧 App 初始化门拒开，本 SDK 候选不能证明旧二进制都能识别新格式；不转换旧库。库文件自带格式版本 `PRAGMA user_version=1`，建库时与表同一事务写入；其它值（含 0）一律 `STORAGE_RECONCILE_REQUIRED` 拒绝，零写，不兼容、不迁移（2026-11-11）。
- 新观察窄口只交固定地址的当前完整记录/缺失、原页游标与真实成本。每次 capture/refresh 新建 `cache=private` 的只读连接，同步复制完整 BLOB、关闭后才跨 await。只有原 owner/root/DB 身份和逐字节相等才可重用已认证行；不以 version/hash/mtime/change-counter 代替。hot journal / WAL / SHM 普通读和 inspection 零写拒绝。普通页 SQL keyset + LIMIT，不先全取后 slice。
- 普通 get/list 保留每条 found → 许可 → 当前持久值 → 许可；最多两轮，变化项第二轮必须新 found。list 同阶段可批量，批 false 逐项筛选，末次实际返回全集授权失败整次失败；同步 canonical / Session / 取消门保留。task 仅复核已选固定地址，真实 metadata/body 成本进同一 RecallReader / RecallWindow、不重复发现槽。新发现先有 remaining，foreign/missing/denied 不退款；维护整页/空页/未选成员复核保持。没有新增旧合法数据容量拒绝。
- 写使用不可调的 DELETE + EXTRA + secure_delete ON 并读回，COMMIT、close、journal 消除和身份/持久确认后才成功。未知 COMMIT、回滚/close/补偿不明报 STORAGE_RECONCILE_REQUIRED 并失效句柄；普通读取不恢复，不凭缓存墓碑成功。现授权 maintenance 或关闭重开的可写 owner 先就绪，再继续原操作；缺席不变成成功回执。
- 混合 batch 保留全批 CAS/封套/before-images，SQL 未提交时写文件，SQL 最后 COMMIT。确定未提交时逆序补偿所有可能 rename 的文件；未知不盲补偿。无新增跨重启原子承诺。
- 公共维护增量是 `purgeMemory` 成功返回 `{ storageFiles: readonly string[] }`，只含该原固定逻辑目标经本次维护确认的仍存权威材料相对路径。DB 返回不授予整库删除。App 完整 Home registry/retain/Session inventory/journal 接线是以后采用的前置，本刀不碰 Molis。

硬边界为原单写 owner、权限/CAS/取消、身份、完整字节、零外 scope 解密、提交分类与失败封闭；可换的仍是现 Host 与 Memory 策略槽；App 仅显式选择格式、原分页/预算配置；用户选择及恢复确认归 App。无新可关闭硬边界旋钮。

允许路径：`packages/sdk/src/host/core/{storage-contract,index}.ts`，`host/plugin/{node,node-storage,node-storage-reader,node-storage-existing,node-storage-inspection,node-storage-verification,node-indexed-records}.ts`；`runtime/core/{scope,registry-store,index}.ts`；`memory/core/{index,memory-record,memory-storage,memory-read,recall-candidates}.ts`；`composition/core/{memory-owners,assemble-domains}.ts`，`composition/plugin/node-recovery-{inspection,maintenance}.ts`；必要的 `src/{node,index}.ts` 和上述模块 README / 本切片；直接 `packages/sdk/test/{host-indexed-storage,host-indexed-verification,memory-indexed-storage}.live.test.ts`、原生成 `public-api.snapshot.txt`、相关既有直接测试和其 `fixtures/`（本片包消费为 `memory-indexed-consumer.mjs`）。若拆 Node 索引的完整读/写职责可在同一 host/plugin 内具名拆分，不新增落点模块。

原 `verifyNodeStorageContents` 沿现离线 owner / 原 keyRoot 验证完整归档，承接两个布局；索引 kind 清单只认完整 App Memory kind，逐页有界取回，解密前重读完整封套比较，失败不修改归档。固定 DELETE 文件头在 SQLite 打开前以短只读 fd 判格式并关闭，避免意外 WAL 库的只读打开创建 sidecar；这不是当前正文认证。固定 schema 拒绝额外 trigger/view/index 或改变主键语义的布局。观察入口固定私有地址数组，调用者后续突变不能改已签发身份。首次 SQL 页不以空串伪造下界，持久 id 必须原本就是合法 string，空值或 BLOB 不被跳过或转换；归档开始时的 DB/精确 sidecar 缺席也在完成前复核。冷 inspection/maintenance 在首次 await 前固定并校验格式选项，授权等待不能改变已选布局。上述是原身份、错误布局与零写合同的实现收束，不新增格式或恢复流程。

验证依赖：先完整 BLOB / 同长同版同 counter 裸改写 / root 与 DB 替换 / hot journal 零写 / close；再公共 Host CAS、混合普通回滚和未知、原 key live 材料去正文及重开；再 scope、list 两轮/最终撤权、maxScanned 1/200 与维护整页；最后原 build、公开干净包消费者。准确直接命令随实际 diff 收束，所有目录由 mkdtemp 新建；本片直接用例及索引包消费者零网络/模型，原 clean-consumer 仅 loopback 合成协议、零真实/付费模型；不跑 Full、bench、规模/参数扫描、不用真实 Home。原构建槽协调后运行。无法满足原不变量时保留失败并停止本候选，不改布局/降门。禁止提交、push/merge/发布或替换现用 SDK。

冻结结果（本地未提交）：Node 24.14/macOS 上本片 Host、Memory、整库验真用例及原明确影响面通过；原 14 文件兼容/结构批与最后 7 文件影响面批保留原断言和时限。原 build、生成 API 校验、相对 `7155836f` 的原 ratchet、文档链接和 diffcheck 通过，未提高旧门槛。原 clean-consumer 及新 `fixtures/memory-indexed-consumer.mjs` 均消费实际打包并离线安装的公开入口；新消费者重开后按原合同 hydrate 原 scope，再精确读取，验证撤权、两 kind 冷清理材料和完整归档零写。真实反例与首次失败保留在本次临时实现报告中；独审提出的地址突变、schema、WAL、缺席文件、格式冻结和非法持久 ID 均已修正并定向复核。性能收益、Linux/Windows/Tauri、Molis 采用、真实 Home、产品实操及用户验收仍未验证。

### S3-C4：显式 keyword 备用

本刀补齐读取窗口表的显式 fallback，复用 Memory/Context 的既有 Contract。范围限一个 keyword 备用，不增加槽、存储、索引、第二窗口、子 deadline 或跨调用缓存。允许修改现 policy/recall/plugin/reader、事件公开类型和转发、对应测试与 API 快照。

`read.fallback?: false | { algorithm: "keyword"; on: readonly ("unavailable" | "failed")[] }` 严格 shape，on 非空无重复。省略继承 default，显式 false 关闭；同候选多行算法仍不得冲突，备用 false 优先/on 交集，restriction 只可缩小。主算法须明确且非 keyword。只有内置 vector 缺后端且有效许可 unavailable 可以装配；未装/关闭 custom 仍零调用拒绝。

普通 callback 失败或明确 unavailable 仅在主端口永久关闭、读取无失败/未结束且共享窗口仍开时备用一次。插件吞读取错误不能抹去失败。总 timeout/cancel、权限/版本/非法输出/Host 时钟存储故障不备用。已取得 canonical 候选在 maxCandidates 内保留。追加扫描许可对本查询同主算法仍可能适用的配方保守取交，false/on 空交集不得借另一行开启；不同算法不交。无法证明追加许可时，无已取候选就原失败零新增 I/O；已有且逐项允许的前缀可 keyword，并明确 algorithm-stop，后续 native 分支也不得重开扫描。这是有界前缀结果，不宣称完整召回。获准追加才沿原游标及剩余额度继续，不重扫/不重领预算；分类各自求许可，任一已启动组不可恢复则整次失败无半份正文。引用/resident 不走备用。排序后仍统一重读、当前 query grant、逐项授权、version 和实际派发门。

`RecallResult.attempts` 有界记录 algorithm/outcome/fallbackFrom/errorCode；by 记录真正命中方式，vectorised 仍表示实际调用。memory-recalled.retrieval 转发安全 attempts 与脱敏 cost（cost 里的 elapsedMs 只在实时事件里，存下与导出都不带），一个 receiptId 串联 Context 与最终发送。主调用已耗读取与 usage 不丢失；失败/中断而未知成本时 complete=false。正常成功的 complete 保留原物理 I/O 完整性语义，未报告 usage 字段仍为未知。硬边界不可配，主策略插件沿原槽，App 配触发，用户界面归 App。

正常/失败/取消/恢复验收沿公开 Runtime/NodeHost 的 policy、recaller、bounded-recall 与一份 Context/Agent 文件：缺 vector 正控、默认拒绝、custom 未安装零调用；先读后失败共用游标/额度和旧端口关闭；矩阵求交/否决/冻结；撤权/改版/删除/超时/取消/读取失败吞错或 pending/伪结果不借备用通过。Context 核完整包装 token、同 receiptId、事件成本。原单 worker/no-file-parallelism，原超时断言不放宽；真实打包消费者另行确认。无付费/Full/换 App 包/真实 Home。工程结果不等于 App 采用或 V0 用户验收。

### Memory V0：indexed 与显式备用的单一候选整合

本片只在干净7918的新树叠加已独审的S3-C4增量，不改变两份能力的合同、存储或策略。真实调用链仍为MemoryRecall → 同一RecallReader/RecallWindow → Registry observation → Node indexed Host；Memory保留候选/许可/预算/成本和最终canonical主人，Host保留完整字节、当前观察及失败封闭。追加冲突只保留双方README/短合同/出口；API快照最终由原工具生成。

最小组合验收使用新合成indexed-v1目录：主策略先读后失败时原候选/游标/剩余额度和真实成本不丢失；缺vector显式备用与默认/未装custom拒绝；宽前缀/窄filter及native分支共享保守停止；真实observation的page/capture/refresh屏障下撤权/改版/删除/读取失败、pending/吞错/取消/timeout不借备用通过；一条loopback Context路径核完整包装预算和同receiptId。不能用文件布局的list/get计数代替indexed I/O。验证沿原单worker/时限，不复制全部双格式矩阵，不跑Full/规模测量/付费/真实Home。独立能力既有绿色不当作组合已验；I1/I2未冻结前不取其实现，最终build/API和包消费者待根调度。

## MEM-40 索引冷恢复采用前置（2026-11-05，独立后继本地合同）

本刀从准确干净 `7918e515d7f02c0a6a7d0e54588ac61d46e2819d` 创建独立后继；原27文件提交、715、App已采用包及keyword备用树保持不变，不提交或换包。实际问题是Molis保存完整Home原件前必须读取同root的Session终止事实，Memory hot journal却在cold inspection打开时挡住它；另有已获准关闭故障注入证明，indexed局部连接关闭两次失败后，公开maintenance.close仍能虚报结束。后者是注入的原合同失败分支，不是已证实的原生Node自然故障。

**I1，已核准实施。** 沿原Node只读inspection，把两个完整App Memory kind的mount推迟到首次实际Memory get/list/readSecure。格式仍在首次await之前固定且校验；Session/Wait/App非SDK kind读取不挂Memory、不查Memory表、不写恢复。真正进入Memory时仍走原root/DB/sidecar围栏、完整字节和授权；hot journal/WAL/坏封套拒绝、源零写。不改变完整verifyNodeStorageContents的整库检查，也不让App省略format、提前写恢复或以空结果代替原Session事实。Runtime与可写maintenance保持原Memory挂载时点。

**I2，factory与公开close方案已获统筹核准。** 原NodeIndexedRecords只持有一个未确认关闭的DatabaseSync；业务失败后句柄仍失效，显式close封住业务并尝试关闭原连接，失败不丢引用、再次close只收尾同对象。cold factory从获得资源开始负责失败清理：如果初始化失败且清理也未确认，以标准STORAGE_RECONCILE_REQUIRED错误附非枚举close():Promise<void>交回唯一清理能力，公开NodeRecoveryCloseFailure类型；不返回Runtime/读写/密钥/路径/原生连接。App保留原owner与journal，只有显式close成功后才能移动材料或释放owner；不重开factory。初始化失败但清理成功仍抛原错误。

已返回的inspection/maintenance.close失败也附相同NodeRecoveryCloseFailure能力，保持与原handle完全相同的close回调，使局部finally退出后仍能明确收尾。二者都不能无条件释放App owner，不能将错误换码后继续raw rollback。Molis需在原restore控制面保留该能力直至显式收尾成功；这项跨仓接线另外独占实施，本SDK不代App移动文件、释放锁或写journal。

整库verifyNodeStorageContents遵守同一收尾合同：NodeStorageInspection构造期间首次kind扫描已获得的连接由构造者负责，已交回reader后的读取由verifier负责；两处异常都先清理同一原资源，仅未确认关闭时附同一个受限close能力。统一类型与错误构造归原NodeIndexedRecords所在Host文件，composition单向引用，不新建异常平台或改变整库扫描、逐条认证与零写顺序。

硬边界为零隐式恢复、原owner、逐条权限、未知关闭不得成功、关闭后业务永久拒绝；可替换实现仍是原Node Host，不新增slot或阈值。App提供原格式、范围、原决定和同步当前屏障；用户的恢复/收尾决定仍归App。无全局连接表、第二恢复日志、缓存、后台恢复或旧库转换。

允许路径：现composition/plugin/node-recovery-inspection.ts、node-recovery-maintenance.ts，Host的node-indexed-records.ts、node-storage-inspection.ts、node-storage-verification.ts及必要node-storage-reader.ts；I2异常类型仅从现node.ts公开；对应Host/composition README、本合同、public-api.snapshot.txt与现真实Node indexed/recovery直接测试。验证仅Node24.14新建合成目录、零模型：正常/坏DB但无sidecar/真实子进程崩溃hot journal下同Session事实对照；Memory首访问的真实拒绝与目录字节不变、格式固定与撤权；close前故障、close后报错、并发close、同句柄重试、factory失败及整库核验构造/已交接reader两断点的唯一收尾。保留原红例和时限，构建协调后串行，禁止Full、规模采集、付费、提交及换包。通过仅支持指定工程路径，Molis完整Home采用仍须其原生产恢复链。

### I2 普通 Node Host 存储收尾增量（2026-11-05，已核准）

真实公开反例证明普通indexed读取失败留下未确认连接时，Runtime.shutdown只结束Runtime，不关闭Host；已有库createRuntime的ready失败也可能发生在Runtime返回之前。App如果此时归还原排他owner，会丢失连接归属。保留上述13文件冻结候选，本增量在其独立后继仅为NodeHost增加closeStorage():Promise<void>，createNodeHost返回公开NodeHost extends PrologueHost；不改变通用Runtime.shutdown、Host合同或IPC。

调用者必须先停止所有共用此Host的Runtime和App I/O，再显式closeStorage。成功仅证明该Host原Node存储资源结束，可以在其余业务也已停止后提前归还原排他owner；不代表恢复、核验成功，不销毁Host其他服务，不允许重新使用已结束的indexed存储。exclusiveOwner前提仍是原进程寿命内保持OS排他锁，或上述停止与存储收尾全部成功后才归还。普通文件I/O没有持续native连接，不为本刀引入一般Host生命周期。

实现复用原NodeStorage.closeIndexed与唯一未确认连接，关闭失败沿NodeRecoveryCloseFailure交回同一closeStorage能力；并发、重复与显式重试只收尾同对象，不重开数据库或重放业务。硬边界、可换Host、App选格式与原owner保证均不变，无新增slot/阈值/全局表/持久日志。Molis只在原Node装配获得host后立即登记现onFailureClose，在createRuntime之前取得收尾归属；正常路径先停止原业务和Runtime，成功closeStorage后原relinquish才能归还owner。初始化失败沿原反向cleanup与可重试Promise处理，不新增App错误或清理平台。

空状态也遵守结束语义：原NodeStorageReader.closeIndexed先封住后续mount，即便此前尚未挂载Memory；再收尾已存在的原连接。重复close仍能重试，不扩到普通文件I/O或新的Host生命周期。

本增量允许Host的node.ts/node-storage-reader.ts、现src/node.ts公开类型、Host README/本合同和现host-indexed-storage.live.test.ts；App仅原prologue-node.ts与现owner/初始化清理直接测试。源码公开入口验证正常关闭、首次Runtime前关闭的零写拒绝、未知读取/ready失败后同Host收尾、并发与重复close、失败后业务永久封闭和原Runtime.shutdown边界；App实际包验证原owner外部排他与初始化/正常关闭重试。最终组合统一build/API与实际包，不单独多轮build、提交、换包、Full或规模采集。


## Memory V0：同批读取的纯分类配方复用（2026-11-06，本地性能收束）

本刀沿 Memory 模块 Contract 与上文 indexed-v1 普通读取合同，解决已实测显式 MemoryService recall 的 SDK list 主成本中重复分类配方解析；现有单次 list 包含 scope 读取、初次授权、当前持久观察、再次授权与最终全集授权。App 前轮诊断1000条时两次 backend.list 约106ms，CPU profile 指向 resolvePolicy/stableStringify 与观察/冻结。CPU采样不是精确调用计数或本刀性能收益；原性能门不放宽，本刀不运行新的App recall或规模测量。

只在单次 `MemoryAccess.checkMany` 的同步配方阶段，对无 canonical before 的 read/manage-read，以完整 kind＋classification（含 scenes/lifecycle/extra）复用已成功的 `ResolvedMemoryPolicy`。compiled policy 与可信 consumer/currentScene 已固定，同批键集合至多等于本批条目数；Map 不放入 Runtime/Session、模块全局或持久化，不跨调用留存。只缓存静态配方，不缓存当前 grant、拒绝、Session、时间、期限、正文、版本、存储原件或使用回执。未知/非法分类、未分类旧读及所有写/候选决定仍走原路径。动作、readMode、身份及每条生命周期仍独立检查，公开对象的深冻结与快照隔离保持。

硬边界是所有前后授权、最终同步 assertCurrent、Session proof、Host now/expiry、record版本与最多两轮当前持久观察，不可关闭。可替换实现仍为现 Host/authority/Memory策略槽；App沿现分类矩阵与分页/预算配置，无新增阈值或槽。终端用户的分类、开关和决定归 App。本刀不改公开类型/Port、异常/调用次数合同、布局、Host实现、恢复/采用、预算、排序、回执和用户界面；不引入预编译registry或跨调用缓存。稳定行跨调用复用需要保留完整字节等价证明，当前最小方案无法闭环，明确延后。

允许修改现 `memory/core/access.ts`、既有直接行为测试与本节；只有实际根因确实需要时才扩大到同模块policy/record纯实现，须另述边界。测试优先复用真实公开 Runtime/NodeHost：同类/异类分类不串许可，未知/disabled保留管理/任务区别；expiry与Session、授权 await 中撤权、记录变化/删除、失败后再次读取仍取得当前事实。必要补例断言真实结果与拒绝，不以源码扫描或仅编译次数证明行为。验证沿原单worker/no-file-parallelism、Node24.14、mkdtemp新目录，无模型端口；构建与SDK定向用例经统筹同机槽串行。Full、付费、真实Home、当前App换SDK、commit/push/merge仍禁止。通过只支持本地指定读取工程行为，性能收益、正式门、最终Context及产品/用户验收留待统一采用后的原验证。

本轮集中补充的纯内部消重仅限：`memory/core/memory-record.ts` 复用原递归冻结，让 `access.checkMany` 对已由原 stableStringify/copy 独占的快照直接冻结，保留规范化顺序、边界复制和深冻结；`host/plugin/node-storage-reader.ts`、`runtime/core/registry-store.ts` 与 `memory/core/memory-storage.ts` 在单次观察内为已有快照建立局部 Map/Set，替代反复线性定位。索引不延长观察生命周期、不缓存跨调用原件；重复身份仍取第一项，原排序、完整 envelope 字节比较、解密失败、权限与当前性复核、重试/回落语义不变。上述路径及其既有直接测试纳入允许修改范围，不引入模块、公开导出、Port、阈值或数据缓存。App 原 ledger DB 生命周期内仅复用 marker SELECT 的编译对象，每条 accepted.read 与 SQL .get 保留；App 合同由原规范主人记录。


### 同步读取批次安全合同（2026-11-06，用户批准本地实现）

用户结果：只修App遗忘/偏好重复读取、SDK授权快照重建、Host逐条正文核验三项热点；基点App9a12、SDK6785。1000条仍交相同8条返回、744条遗漏及752条持久回执，原性能门、权限、版本、取消、遗忘与恢复保证不变。不承诺本片性能达标。复杂度审查：沿现Memory/Storage/Registry/Host主人，不新建库、全局缓存或后台任务，不改布局、scope查询、页尺寸或策略，不做跨调用正文缓存和长驻SQLite连接。

- App：初次范围过滤、最后一次等待后的交付复核、回执事务各自从Storage原read取得当前不可变事实；同一无await、无外部callback同步阶段内共享事实，逐条身份仍检查。阶段末、COMMIT前再次由原owner检查事实未变化；关闭、替换/链接/损坏、恢复屏障或未知结果仍拒绝/回滚。原marker、回执强度和CAS不省略。偏好按完整actor/scope/project键仅在同阶段共享，逐条分类/适用性不省略。优先复用原read；不能让Memory直接碰文件/SQL，不可把开头快照跨await沿用。
- SDK：仅本次list内按真实canonical对象/版本共享只读target；对象或版本改变必须重建。不缓存授权结果、拒绝、Session或时间。三轮动态许可、初次许可后持久重读、最多两轮变化恢复、最终全集许可仍保持原次序。已独占快照避免重复排序序列化；真实协议指纹/分类键/持久格式的stableStringify不变。外部authority副本不得改写SDK内部或最终检查快照，深层隔离必须验证；写和候选路径不顺带优化。
- Host：扩展现StorageObservation的可选窄口，同步、有界地读取已签发身份集合；未实现的Host仍走原严格单条路径。Node Host批首/批末检查root/owner/DB/sidecar，逐项地址、完整当前封套字节关系、AEAD、缺失/损坏拒绝不变。批次无await、无调用方callback；新观察/外部回调/等待后重新验证。任一条或尾检失败不交部分正文，已解出的临时字节清零；成功字节由Registry原finally清零。单条readSecure语义不变，不用全局开关或mtime/version代替完整字节；不宣称跨进程全时原子性。

写主人不变：App Memory管筛选/排序，Storage管遗忘接受和回执事务；SDK Memory管canonical/授权，Host管真实文件/加密。跨域经现公开入口/窄Port。硬检查不可配置；Host可替换并可选批读，App和用户不新增开关。

允许App路径：horizontal/memory现役读取/遗忘/范围，packages/storage的ledger/retention及对应README、原测试。允许SDK路径：memory/core/access、memory-read及必要record快照辅助，host/core/storage-contract、host/plugin/node-storage-reader、runtime/core/registry-store和实际Port包装层，相关模块README/短合同/API快照及原测试。先同步模块合同再改行为，其它必要路径须说明直接调用关系，不做无关重构。App与SDK快照可独立实现，Host与Registry配套集成；同树构建/测试由统筹串行安排。

验收保留既有断言，补真实风险：await期间遗忘/撤权/分类改变/归档/过期/取消，批中owner释放或文件/sidecar变化，同版本完整正文篡改、跨scope、authority副本突变、末次许可拒绝、回执冲突与事务回滚。真实Node/SQLite、新合成Home、canonical TMPDIR、原机器槽和单worker；检查持久化和后续行为，不只看调用计数。

用户本次授权合同、本地实现、定向验证和少量诊断；不恢复提交、推送、CI/Full、付费、真实Home或正式180读。原App vendor固定6785。联合诊断可在一次性隔离测试副本临时装配本地SDK构建，明确dirty候选来源，不改主候选vendor/lock/provenance，不冒充干净正式换包。正确性通过后最多6次1000条局部召回，同原分布、零模型；先确认重复工作消除及阶段成本。不达线停止追加采样；局部达线也不能替代原正式性能、真实质量/token和用户验收。

本地实现结果（2026-11-06）：上述SDK三模块补丁未提交。只读authority上下文保留旧版普通对象形状、深冻结及外部副本隔离，修复真实App严格身份比较发现的回归；最终同步authority/Session复核仍在最后生命周期检查之后。Host可选批读进入原公开StorageObservation合同，未实现的Host走原单条路径，公共快照仅新增该可选方法。真实Host/Registry/Access/Indexed storage/Recall五文件最新相关结果123/123，构建、类型、API、ratchet、文档检查通过；独审未发现剩余源码阻塞，不冒充干净包采用或产品验收。

联合App通过进程内临时公开exports装配此dirty构建，未修改vendor/lock/provenance。原1000条种子新副本只执行3次召回（0模型、0付费）；同计时/CPU探针的两次暖读138.468/130.564ms→48.128/45.636ms，Host fence834→92，App遗忘read2256→8。逐项结果和实际SQLite回执仍为8 returned+744 omitted，身份、版本、分数及遗漏理由保持。原10.660ms门未获通过，停止追加采样，不跑正式180读。余下两scope全量元数据扫描、752条canonical恢复、15次读取事务和12批动态许可仍是现实现，不在本片继续修改。完整联合结果与原失败分类在App现spec的同名合同小节；临时原件`/private/tmp/memory-v0-batch-20261106/diagnostic-run/`。

最终现役结构14项通过。公开面4项检查发现基点6785已有的MemoryReadFallback、MemoryRecallAttempt、NodeHost、NodeRecoveryCloseFailure未同步名称快照；核对HEAD的index/node导出后只补原快照，公开入口代码未改，原失败日志保留。此修正不新增本片生产能力。

### 范围查询与观察内解码复用（2026-11-06，用户批准本地后继）

结果与范围：在前述SDK未提交补丁之上，仅减少普通Memory范围list的无关发现，以及Host同一观察内同一完整封套的重复JSON解码。App9a12及其现有未提交改动全部冻结，包括spec、vendor、lock和测试；最终交付一个SDK组合补丁。当前诊断46–48ms不满足原10.660ms门，不预先承诺本片达标。继续禁止commit/push、CI/Full、180次测量、付费、真实Home及正式App换包。

复杂度审查：复用原records表的(kind,id)索引、原分页游标、观察与Storage写主人；不增加表、迁移、后台任务、全局缓存或连接寿命。只需Host观察读口的可选前缀分页能力，Registry以现scopeKey生成候选地址前缀；不向App暴露SQL/内部路径，不给Memory增加第二读取核。本片不改Memory解码规则、授权快照或排序/分类/预算策略，不做跨调用正文缓存。页尺寸与所有原门不变。

- **SD-01 查询范围。** 仅普通Registry观察list使用可选前缀分页；前缀是候选地址筛选，不是归属/许可。前缀由Registry实际scopeKey加原地址分隔符生成，经ScopedStorage校验，Host使用绑定参数与区间查询；相似前缀、带点owner、大小写及特殊可用字符不可串范围。仍检查返回记录的exact scope、元数据与记录地址关系、完整canonical身份和后续权限。Host不支持新能力时沿原全量分页筛选，不假称有优化。
- **SD-02 完整性与分页。** 游标绑定原root、完整App kind、此次前缀与分页用途；换范围、App、root或在普通/范围分页间混用必须拒绝。more查询与当前页用同一范围，不能因过滤后空页提前结束，也不能重复/遗漏边界记录。页上限、单页观察及原变更恢复次数不变，不宣称跨页快照。capture/refresh仍只处理已签发固定身份，refresh不可发现新项，读取成本如实记录。
- **SD-03 坏数据与权限。** 候选页内的坏封套仍明确拒绝。普通list保持原检查次序：先按metadata.scope筛选，exact scope目标继续核header/地址关系、正文篡改、解密及版本；非目标相似前缀项过原封套解码后跳过，不解密、不授予使用，也不把这种跳过当作清除完整性证明。它不新增scanValidated的归属歧义规则；后者仍在过滤前检查所有header与地址。明确的本片行为变化是：普通范围list不再把物理地址范围之外的封套当成此次读取对象；它不出具整库健康结论。整库校验/恢复、scanValidated、受预算的召回发现、管理分页与严格purge preview继续原路径，未缩减它们的检查；原previewScope/removeScope及候选普通list/hydrate调用普通list，因而随之采用候选地址范围，它们不新增完整性证明。最终全体动态授权、时间/Session/版本复核、遗忘拒读、原顺序与全部返回/遗漏回执不变；不能以范围过滤代替许可。
- **SD-04 解码复用。** Host私有观察仅保留本次原完整字节及其一次校验后的封套解析值（含加密正文，不保留解密明文）；公开metadata投影不得成为可修改内部封套的引用。refresh仍实际重读完整BLOB；只以完整字节相等及原owner证明复用公开record身份，不以版本、mtime、计数或digest替代。字节变化重新解码；新的观察不沿用上一查询解析值。readSecure/readSecureMany继续实际AEAD、原围栏与全部临时明文字节清零，任一项/尾检失败不交部分结果；不得用移除解码绕开关闭、替换或损坏检查。
- **SD-05 验证与止损。** 先真实Node/SQLite定向回归：范围边界及跨App、分页/游标混用、目标坏数据、原全库检查、metadata引用突变、同版本同长度字节篡改、权限等待中变化、删除/遗忘/过期、整批失败清零及回执一致性。只有正确性/构建/类型/API/结构通过后，使用冻结App和临时公开exports装配本地SDK，在原合成种子的新副本上最多3次1000条局部召回（0模型/0付费）；逐项对照原8 returned、744 omitted和752持久回执，诊断前固定次数，不自动扩大。未达线停止追加采样，局部结果不作正式性能/产品/用户验收。

职责及可配性：Registry拥有scope地址约定，ScopedStorage拥有App命名空间，Host拥有参数化查询、字节、解密和生命周期；Memory仍拥有canonical与许可，App/Storage仍拥有遗忘和回执。完整性/授权/游标绑定为硬边界；Host前缀能力可选且可替换，旧Host保留原路径；App与终端用户不新增配置项。只改SDK的host/core/storage-contract、host/plugin/node-indexed-records与node-storage-reader、runtime/core/registry-store与scope、对应README/原测试/API快照和本节。首轮审查若发现范围内地址损坏无法保持原承诺，先收敛合同，不用静默漏项过关。

本地结果（2026-11-07）：实现、定向工程验证及独立源码审查完成，仍未提交。范围 SQL 与 `more` 共用原索引和绑定区间，普通游标格式不变，范围游标独立绑定 root/App kind/prefix/用途；旧 Host 或原合法但无法表达成地址的空范围沿原分页。观察内部按身份解码一次，公开 metadata 深层副本与内部封套分离；新观察重新解码，refresh 完整重读和逐字节比较保留。未修改 App、Memory 生产规则、存储布局或任何验收门。

SDK 12 个相关文件的最终有效结果合计226/226（首次225通过，补强同密钥跨root与真实indexed跨App用例后，仅复验两个变化文件69/69）；覆盖拒绝、篡改、权限交错、预算、清除与回执链。冻结 App 原9文件111/111通过，仅在测试进程中临时装配公开SDK导出；App HEAD 9a12bc8e及原未提交diff逐字不变，vendor/lock/provenance没有修改。最终SDK构建、类型、公开API、现役结构、质量ratchet与文档链接检查通过，离线新安装包的原indexed公开消费者通过（读写/撤权/重开/候选/清除/只读核验，0模型）。独立审查无剩余源码阻塞；以上不是正式App采用、完整App产品实操或用户验收。

本轮固定3次局部召回已全部执行，随后停止：同一1000条合成种子新副本、Node24.14、原逻辑时钟及同计时/CPU探针，首读52.126ms，两次暖读42.690/39.034ms；上轮相同探针暖读48.128/45.636ms。发现页10→5，读取事务15→10，封套解码2752→1504，Host围栏92→67，文件系统探针调用891→651；权限批次仍12、遗忘事实read仍8。每次8条返回、744条遗漏的身份/版本/分数/原因与原件逐项相等，关闭真实owner后直接只读核验SQLite，每次752条持久回执身份/版本/状态全部相等。模型与付费调用均0。记录在`/private/tmp/memory-v0-scope-decode-20261106/diagnostic/`，包含全部3个read、CPU profile、result及receipt-verification；不筛掉首读或较慢样本。

性能仍未获验收：这两次暖读是带探针的局部诊断，不能替代原180读或p95门，原10.660ms标准不变。实际瓶颈仍在SDK范围list整链（两暖样本32.096–35.324ms），其中12批动态许可及副本7.290–7.684ms、10次索引读取5.370–6.590ms、1504次封套解码3.381–3.651ms、752次canonical恢复3.023–3.053ms；回执事务另为3.629–3.646ms。CPU采样也指向外部authority副本、内容快照和Memory恢复，但样本不足以给这些子项作稳定占比结论，各层包含时间不能重复相加。后续若继续收口，应先围绕已选752条的对象复制/重复纯处理评估更小改法，必须保留动态许可和完整字节关系；本片不继续改Memory或App，不添加缓存、长驻连接或采样，不以切掉授权/回执达标。正式性能、真实质量/token、完整App及用户验收仍待完成。

交付为基于SDK6785a84b的一个本地组合补丁，包含前述未提交批次优化与本次范围/解码增量；App保持冻结。没有commit/push、CI/Full、正式180次测量、付费调用、真实Home操作或正式换包。
### 受限暖读复用与只读授权输入合同（2026-11-07，用户批准本地实现）

用户结果：减少普通 Memory list 对未变化记忆重复解密、解码、恢复和授权输入复制；App 排序、预算及完整遗漏回执不变。前次只读审查后的“好的，冲”批准本节合同和隔离实现/定向正确性验证；不授权新测量、180读、Full、提交、推送、正式换包、付费或真实 Home。局部性能仍未验收，不承诺本片达标。

复杂度审查：复用现 Host/Registry/MemoryRecords 单一主人和现有 Port，不新增存储布局、数据库、全局缓存、后台失效总线或跨仓状态机。仅普通 list 采用；维护、恢复检查、候选和其他读取路径保留原严格行为。放弃只省局部复制却不足以覆盖成本的零碎切片，本地最终交付为一个组合补丁。

- **WARM-01 完整字节与生命周期。** 每次查询仍重新发现当前范围候选，Host 真实读取全部封套字节。仅同一活 Host、同一实际密钥保管期、同一 root/完整 App kind/id 且完整字节一致，可以延长此前成功认证的证明；mtime、版本、公开实例字符串不能代替。只观察 metadata 不产生认证证明。字节改变/缺失/损坏、写入或 purge、关闭、恢复换主人使旧证明失效；冷路径失败不得回旧正文。现合同“只在单次观察链复用”仅在此明确边界扩展。
- **WARM-02 领域主人。** Host 只保留有界密文/解析封套及 opaque 证明；Registry 不新增长期明文副本。Memory 只在同一主人仍持有原深冻结 canonical、当前身份/版本有效且 assertRestorable 通过时复用。保留删除哨兵，不覆盖并发新 Held；若另一读者已在同一主人恢复完全相同 opaque proof/at/scope/owner，可经 assertRestorable 直接引用该当前 Held。没有有效 proof 的原严格冷路径保持原并发语义，不能把两个 undefined 当成等价证明。证明容量有界且可淘汰，淘汰只增加冷读，不改变业务事实；不能把每页上限冒充累计容量。对未实现此可选能力的 Host 保留严格冷路径，不能在 Host 拒绝后降级绕过。
- **WARM-03 权限。** 所有动态许可、时间、Session、生命周期、遗忘与最终当前性检查保留，不复用授权结果。MemoryAuthority 新可选 readInput: "frozen" 由 App 装配显式采用，仅 owned read/manage-read 请求直接传已深冻结、普通 prototype 输入；缺省每次独立 mutable 副本不变。其他动作不采用；异常不重试 mutable，不静默改变策略。
- **WARM-04 同步 I/O。** 只合并同一同步阶段已授权且有界的读取准备工作，保留批首/批末文件和 owner 检查、逐项完整字节、当前范围与身份验证。连接不跨 await/外部 callback，不缓存文件安全检查结果。不改变对外分页、排序、预算或原重试上限；若无法在现调用链直接合并，保留原路径，不另造执行通道。
- **WARM-05 验收。** 新合成 Home、真实 Node/SQLite、canonical TMPDIR，定向验证新查询字节变化/同版本篡改/损坏/缺失、跨 App/范围、撤权/到期/Session 变化、并发写/删除、关闭/恢复换实例、容量淘汰、只读 opt-in 与缺省副本隔离；验证实际后续行为，不以缓存命中计数代替安全结果。构建、公开面、现役结构和相关质量门保持；不自动运行全量或性能采集。

硬边界是全部上述身份、字节、授权和失败规则，不可配置关闭。Host 可替换且可不提供复用能力；App 只选择是否接受冻结授权输入，容量由可选 NodeHostOptions.memoryObservationCache.maxEntries/maxBytes 配置，默认 1024 条/16 MiB 完整封套序列化字节（非 JS heap 估计），任一为 0 保持严格冷路径；终端用户没有新增开关。允许修改现 host observation/Node reader/indexed storage、runtime Registry/scoped Port、memory owner/access、必要装配配置、相关模块 README/公开面与对应测试；无关代码保持冻结。App 配套只解除授权装配与原账本事务的冻结，具体见消费仓现 spec。

并发纯读细化：list 固定本次送出的 Held/proof；refresh 固定上一 observation 实际送出的配对，不重读可能被并发查询更新的 WeakMap。已认证 bodyless 结果只对应仍然相同的 Held 或当前同一真实 proof，仍核 at/scope/owner 和删除哨兵。严格冷读完整解码确认所有领域字段、持久时间、删除身份、原操作及创建输入均相同时保留原 Held；只发生内部证明替换不制造业务冲突。真实写入/删除导致的不同 Held 或删除哨兵不能借旧 proof 通过。

本轮本地结果（2026-11-07）：生产构建、完整类型检查、原 quality-ratchet、公开 API/名称快照、现役结构及文档链接通过。12 个 SDK 定向文件的最新结果为 247/247；覆盖 Host/Registry/Memory 复用、默认与 frozen 输入、并发、遗忘、恢复、实际 Context/派发当前性。包含两份需要本机回环的文件：首次因 listen EPERM 失败，取得原执行权限后同文件/断言/超时 28/28 通过；原失败日志保留。新增测试曾误从根入口引用非公开类型，已改用既有内部类型入口，未扩大生产导出。

App 联合验证先暴露两个等价纯读被误判为冲突，使原并发 upkeep 屏障无法完成；修复本节 Held/proof 绑定后，原 App upkeep 26/26 通过，未改其测试或超时。其余 8 个受影响 App 文件用最终 SDK 构建重新验证，89/89 通过。干净离线安装产物通过原公开消费者的持久化、撤权、重开、清理与只读核验；这是本地 dirty SDK 包验证，不是 App 正式采用。

WARM-04 的 SDK I/O 合并未扩展：现有阶段跨 await/授权回调，因此保留原有界页数和复核轮次，不另造跨阶段连接；App 同一事务内的集合 SQL 已实现。源码独立深审无剩余阻塞。本轮未采集任何新性能样本，不证明 10.660ms 门槛已满足，也不代表 V0、完整 App 或用户验收通过。原件在 `/private/tmp/memory-v0-warm-read-20261107/`，只作临时验证材料；不提交、推送、跑 Full/180、正式换包或访问真实 Home。


## 完整集合读取与模型来源标签（2026-11-13 从 PR #108 迁入）

`runtime.memory.listScopes({ scopes, readMode, signal })` 在一次调用里读取固定的多个 scope：重复的 `[scope, owner]` 去重并按给定顺序返回；单项 `MEMORY_SCOPE_DENIED` 只丢掉那一项；返回前对**整个结果集合**做一次当前授权与版本断言，任一项不再获准就整次拒绝。空集合直接返回 `[]`；`resident` 模式与非法 scope 形状在进入读取前拒绝。该入口沿用现有读取门与取消，不引入第二个正文库。

`memory.modelOrigin` 只影响模型看到的来源包装：默认 `description`（沿用记忆原来源），设为 `label` 时本轮召回与按需展开把上下文项的 `origin` 记成固定 `memory`。存储来源、canonical ref/version、回执和 token 计量都不变；未知值在 Runtime 装配时以 `RUNTIME_OPTIONS_INVALID` 拒绝。

原 PR #108 的证明缓存、`readCache` 预算与宿主观察层未迁入（main 已有自己的读取授权/观察实现）；本片只交付上面两项行为，避免把两套缓存叠在一起。
