# workspace

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/workspace/`](../../../../docs/product/requirements/modules/workspace.md)
> 进入队列：第 8 段（读）、第 10 段（写与命令）

## 唯一职责

用户点名授权的那棵目录上的事：授权根与读取、补丁提案与应用、检查点与回滚、受控命令与有界脚本。

## 不拥有

不拥有审批链（`effect-policy/` 拥有），不拥有产品 Change Set 或 Project 页面。

## 可配与可换

- **槽（可换执行逻辑）：** **不另设槽。** 补丁怎么应用、命令怎么跑，缝在 `host` 上。
  - **可用性：** `host` ✅ 已建（经 `createRuntime({ host })` 注入）。完整槽位状态表见 [architecture.md §16.2](../../../../docs/product/architecture.md#162-插件槽形态与当前落地状态)。
- **可配（`config.<模块>`）：** 受控命令名单、脚本上限、`config.workspace.secretPatterns`（写前扫密钥的额外模式，只能加）、`config.workspace.leaseWaitMs`（补丁租约被别的窗口占着时最多等多久，默认 0 = 立刻报 `LEASE_HELD`；等到之后 Host 仍核基础内容，不覆盖）、`config.workspace.commandTimeoutMs`（调用方不给 `timeoutMs` 的命令跑多久，默认不设业务截止。明确给 `Infinity` 按最长可精确存储的整毫秒处理。模型的 `run-command` 跟调用期限）、`config.workspace.read`（`maxFindPaths` / `maxFindDirs` 只管按名找，`maxSearchFiles` / `maxSearchMatches` 只管内容搜索，默认不设数量限制，`maxSearchExcerptChars` 默认在命中附近展示 200 个 UTF-16 码元，Infinity 交整行，`wholeReadBytes` 不取行窗的整份读交多少字节、默认不截，显式配置超了交前段并标 `truncated`）。不是正数的配置按下层的值，不拒装配。
- **App / 用户可调：** `authorize` / `adopt` 收 `trusted?: boolean`——App 在自己的界面问过人就在授权时直接信任，不给照旧不信任；读者的 `list` / `search` / `find` 收 `includeIgnored`。
- **宽松处（`W-01` ～ `W-07`）：** 点名读不过忽略规则（只拒硬敏感）；`.prologue` / `.claude` / `.husky` 按档位可写；行窗跟随调用方 take，不额外夹紧；无变化的补丁不报错（`preparePatch` 交回没有改动块的计划，模型的 `write` / `edit` 答「没变」、不送进链）；授权根上的忽略文件坏行只跳过那一行。
- `reader.search({query, regex: true, signal})` 与应用追加的写前扫描共用可中止的执行口。按 Runtime 的 `config.tool.quickTimeoutMs` 控制一次匹配。Node 与 Web Worker 两种实现随环境选择，失败或超时终止本次检查，不把未扫描的补丁当作已通过。用户可选项归应用，普通查询按字面。
- **不可配（硬边界）：** 授权根外一律失败（`..`、绝对路径、符号链接逃逸由 Host 拦）；硬敏感（真 `.env`、私钥、`.ssh`、`.aws`……）点名、`includeIgnored` 都读不到；`.git`（含 hooks、config、对象库）与 `node_modules` 即使档位可写也只读（`READ_ONLY_METADATA`，与 Host 的 `PROTECTED_SEGMENTS` 同一份）；Host 自己的存储目录落在根里时整块进不去（Host 判，单一写主人）；用户模式只能在独立线程匹配；单一写主人；写前扫密钥的内置名单（`HARD_SECRET_PATTERNS`）关不掉、减不掉；命令的 `escalate` 与 `grants` 都进指纹（带了的是另一笔，一起给时按出沙箱那一笔算）；隔离副本（`copyOf`）的档位不得宽于原根，回写原根不绕队列与基础核对。写后检查由 [Agent](../agent/README.md) 的 `resolveCheck` 按 Run 选择。只有落盘后才解析，检查与保存分开授权，执行和取消走同一条命令链。外层脚本或技能截止时，解析停止、迟到回答丢弃、在途检查按命令编号停止。

判据见 [architecture.md §16.5](../../../../docs/product/architecture.md#165-每个模块开工前必答四问写入模块-readme可配与可换与短合同)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

**写入口（`createWorkspaceMutator`）按职责分在并列文件里。** 合同（公开形状）在 `core/mutate-contract.ts`；共用的底座（授权根、「写盘那一刻是哪一次 Run」、把归属带上、送一笔进链并在该等人时停在那儿、取消状态）在 `mutate-context.ts`；补丁与路径改动 `mutate-patch.ts`、命令与进程 `mutate-command.ts`、检查点 `checkpoint.ts` 各管各的状态；`mutate.ts` 只把它们装成一个 `WorkspaceMutator`。取消状态是补丁（等租约时）和命令（派出前）**共同读写**的一格，所以放在共用底座里；其余状态各簇自己持有，簇与簇之间不共享。

## 旧实现做过什么（行为参考）

下面是 旧 `checkpoint` + 旧 `agent` 的补丁侧 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **补丁不直接写。** prepare-patch / commit-patch：在授权根内对一条路径准备替换文本，进 mutation-queue，再提交。队列和补丁只认路径指纹和期望内容，**不把明文路径或文件字节散在意图里**。
- **检查点有生命周期。** capturing → ready / failed。为什么打：before_mutation、after_batch、manual。快照绑 session / operation / authorized-root，可以有父检查点形成一条线。
- **Host 才真正抓盘。** host-snapshot 只记不透明路径、字节哈希和大小。symlink、目录、套接字、过大文件、跨根改名判 excluded，**不假装能回退**。covered / skipped 分开记账。
- **回退是另一次受控动作。** rewind 先立 proposal，等人批准，再派给 Host：prepared → awaiting_approval → dispatching → completed / failed / reconciliation_required。可先 preview 再 confirm，也可 revoke 还没执行的提案。
- **落盘的是索引和状态，不是整棵树。**

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

## 已有 Host 授权接入合同

`workspace.authorize` 每次返回独立的授权句柄。同一物理目录可以同时有只读和可写两份授权。`durableKey` 用于持久路径权限，可由 App 指定；Host 从规范根路径派生 `leaseKey`，同目录的补丁、删除和移动以它和相对路径申请写入租约。App 跨入口交接授权时传递完整的 Host 回执。

`workspace.adopt(grant, options?)` 只接 Host 签发的不透明授权；先由同一 Host 核验可用，再复用 `authorize` 的忽略规则、档位、工作目录和未信任初始化。失败不登记，输入副本固定。桌面原生授权入口见 [`docs/embedding-desktop.md`](../../../../docs/embedding-desktop.md)。不新增阈值或默认授权。

## Checkpoint ownership across Host restarts

Current authorization and durable directory identity have separate lifetimes (`WorkspaceGrant.ref` vs `durableKey`). The Host privately binds checkpoints to the canonical directory and its filesystem identity, and checks current authorization on every access. Reauthorization may recover the same directory; reused grant ids, another directory, replacement directories and legacy records without durable identity cannot grant access. Private identity never appears in public receipts or events. Native assembly stores checkpoints under the current App private data directory.

## 受控检查点回退合同

检查点的可审查确认使用既有 Host 预览的可选有界完整内容，由 `workspace` 发布不可变 `RewindReview`（或 `DigestRewindReview`）资源并进入唯一 Effect/Pending。绑定 Session 的 mutator 不得读写其他 Session 的检查点；批准绑定当前根、检查点、实际范围和预览正文。Host 在写入串行区内完成全体路径预检与基线复验；读失败不是不存在，未知/部分执行进入既有需对账语义。可配置上限来自现有 `resource` 配置，不新增槽或恢复账。详细需求见 [检查点](../../../../docs/product/requirements/modules/workspace/checkpoint.md)。

## 命令回执消费

命令持久消费文档 workspace-command-receipt v1 保存授权根、executable、argv 和原 WorkspaceCommandReceipt。执行事实仍由 Host 返回；消费方不能从模型文字还原退出码。

补丁、路径和检查点回退使用同一前台取消信号，等审批或 Host 许可时被叫停的操作不得进入文件写入口。

`apply_patch` 与 `edit` 共用精确定位和提案。先核对全部基础、边界与敏感行，按文件过门，已确认的写入单独保留，未知效果不重做。`applyPatch` 支持更严格的单次取消信号，不影响其他写入。

独立预检使用 `preparePatch({ path, edits })` 对同次 Host 读取的原文定位，不给随后的整份写入授予已读版本。`nextText` 仍执行原有已读检查。目录在工具调用开始时取得，授权与落盘始终用同一条根相对路径。写入已确认、租约释放未确认时在回执标 `leaseReleaseFailed`，本批停止，禁止重复提交。

`runCommand` 的可选进度回调观察已授权、已派出、Host 确认运行、结束。状态观察不授予权限、不中断派出，尾行不替代退出码，停用后的结果不重放。

目录摄入可以显式用 `list({ fromRoot: true })` 跟随已经列到的根内路径，与 `read` 使用同一语义。只改变相对路径的起点，忽略规则、敏感过滤和 Host 检查不变。

工作区向上游合并前台输出样本，适用于自带 Host。生命周期不合并，最新累计数在有效结束前刷出，取消或撤权后直接丢弃排队样本。

W-04 回退默认要求正文。App 选用摘要审查后，Host 对已保留的原件及当前文件返回摘要和长度，确认前复核两端。缺失和零字节分别表示，缺少可验证原件时不能承诺恢复。见[工作区合同](../../../../docs/product/requirements/modules/workspace/checkpoint.md)。

补丁、移动、删除和回退共用排列路径、等待和释放的规则。审批在租约之前，写入前 Host 仍要检查基线。释放失败不覆盖写入回执。

内部变更器仅在 Host 给出真实文件或命令回执后，按需通知运行编排有关标识。任务归属和索引归编排模块。通用变更器不开放索引写口，不改变原执行、撤销或审批规则。

### 免审批修改的审阅材料

只接受同一写入器在本次执行中完成核验的原计划。补丁准备先扫新增行，访问 `plan.preview` 才计算显示差异，不生成持久资源。策略要求等人时保存完整审查快照，原请求再次到达复用原件。App 如果明确要保留直接放行的补丁和命令审阅，设置 `config.workspace.retainAllowedReviews: true`。默认不保留，拒绝不发布。文件回执、检查点和命令回执不依赖这些快照。交互、后台及是否随 Run 结束是批准内容，不能借同参数前台命令的授权。

工作区授权的读取观察仅归该授予。接续换根时从原观察账判断是否已有读取依据，不能把其他运行的已读结果借给新尝试。原授权中的普通读取和写前观察合同保持不变。

命令准备和写后检查的命令名形状共用 workspace 的静态判定。一般命令可按合同运行工作区相对脚本，写后检查只接收裸名。命令行不能代替分离的程序名和参数。

写后检查由同一工作区把本次写入回执绑定到前台命令计划。身份只在当前实例和当前 Run 可用。`operationKey` 只作关联，不代表审批。实际命令仍受[效果策略](../effect-policy/README.md)和 Host 复核。

`prepareCommand({ stdin })` 给命令一份标准输入，写完即关，前台和后台都能用。它进指纹，也进 `CommandReview.stdin`。交互进程的输入是活的，带 `stdin` 的计划拿去开交互进程会报 `RUNTIME_OPTIONS_INVALID`。模型的命令工具没有这个参数。

观察记录只归工作区。直接整读成功或读工具成功交付可访问全文才登记，`observedOn` 仅可查询。项目说明、发现与跨根读取不给写权限。运行中的 reader 使用本次解析后的配置。

Mutator 将首次停止原因与准备的命令计划绑定。只要原计划仍可被交回就不能按数量遗忘取消，回收无引用的计划不改变任何仍可见的状态。Host 最终停止进程。

前台取消按仍在途的调用登记，同一计划的重复请求退出不能解除原调用的取消绑定。共享停止原因的交互句柄和原计划独立释放。

后台停止和交互关闭在 Host 确认后解除收场登记。Host 未完成时仍可经 reapBackground 再收，期间已请求关闭的交互进程不接受输入。

后台及交互进程自 Host 发出句柄到 App 收到期间，清场仍归 Mutator。派出收尾失败也要停止进程，错误按原 Effect 事实报告，不能自动再派一次。

Host 启动回执未知时，同一调用的 commandId 是清场依据。清场不消除 Effect 的未知状态。明确拒绝及未派出的重试不会取消原进程。

`read-image` 按当前摄入配置和可选的 `config.tool.maxImageBytes` 读取一张已授权图片，Host 识别实际类型，资源池核容量。不因超过旧的四百万字节而拒绝。需要旧额度的应用可明确设置 `config: { tool: { maxImageBytes: 4_000_000 } }`。

字面和正则检索按同一套目录与权限规则，先判可见再计入预算。未读完或确有多余命中时报告 `truncated`。通过 `reader.read({ path: hit.path, fromRoot: true, lines: { from: "head", skip: hit.line - 1, take: 1 } })` 回读整行。应用可传 `signal` 取消，关闭 Runtime 也会停止检索。

公开 `unifiedDiff`、`preparePatch` 与持久化审阅同源，保留所有增删行及所有块。`UnifiedDiff.omittedHunks` 已退役，应用可按完整 `hunks` 选择展示范围。相同首尾只保留标准三行上下文，差异区域匹配表沿用原工作量阈值，超过时改用线性比较，内容不截断。

申请工作区外的命令只在 Host 明确提供能力时接受准备，沿用原命令审批和原有回执，详见[执行合同](../../../../docs/product/requirements/modules/workspace/command.md)。

工作区观察归当前 Runtime。关闭订阅或执行 shutdown 时同步停止向 App 交付，等待挂起的订阅释放。只对仍在授权根内的相对路径按场景过滤。重开后需重新订阅。

Session 文件回退先逐项预检文字审查材料和应用的单份发布预算，再动盘。force 可忽略当前内容变化，不能换掉每条原件的来源、路径或恢复摘要。预检不预占全局资源，不保证运行中外部故障或撤权后整批原子完成。
