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
  - **可用性：** `host` ✅ 已建。**别读成「今天就能换」**——判据和整张表见 [AGENTS.md §3.7.1](../../../../AGENTS.md)。
- **可配（`config.<模块>`）：** 受控命令名单、脚本上限、`config.workspace.secretPatterns`（写前扫密钥的额外模式，只能加）、`config.workspace.leaseWaitMs`（补丁租约被别的窗口占着时最多等多久，默认 0 = 立刻报 `LEASE_HELD`；等到之后 Host 仍核基础内容，不覆盖）、`config.workspace.commandTimeoutMs`（调用方不给 `timeoutMs` 的命令跑多久，默认 120 秒；模型的 `run-command` 跟调用期限）、`config.workspace.read`（`maxFindPaths` / `maxFindDirs` / `maxSearchFiles` 默认各 5000，`maxSearchMatches` 默认 100，`wholeReadBytes` 不取行窗的整份读交多少字节、默认 64 KiB，超了交前段并标 `truncated`）。不是正数的配置按下层的值，不拒装配。
- **App / 用户可调：** `authorize` / `adopt` 收 `trusted?: boolean`——App 在自己的界面问过人就在授权时直接信任，不给照旧不信任；读者的 `list` / `search` / `find` 收 `includeIgnored`。
- **宽松处（`W-01` ～ `W-07`，`W-07` 的检索正则放宽撤回）：** 点名读不过忽略规则（只拒硬敏感）；`.prologue` / `.claude` / `.husky` 按档位可写；行窗超 2000 行夹紧；无变化的补丁不报错（`preparePatch` 交回没有改动块的计划，模型的 `write` / `edit` 答「没变」、不送进链）；授权根上的忽略文件坏行只跳过那一行。
- **不可配（硬边界）：** 授权根外一律失败（`..`、绝对路径、符号链接逃逸由 Host 拦）；硬敏感（真 `.env`、私钥、`.ssh`、`.aws`……）点名、`includeIgnored` 都读不到；`.git`（含 hooks、config、对象库）与 `node_modules` 即使档位可写也只读（`READ_ONLY_METADATA`，与 Host 的 `PROTECTED_SEGMENTS` 同一份）；Host 自己的存储目录落在根里时整块进不去（Host 判，单一写主人）；正则检索拒「带量词的分组外面又套一个量词」（`L5`，判据不变）；单一写主人；写前扫密钥的内置名单（`HARD_SECRET_PATTERNS`）关不掉、减不掉；命令的 `escalate` 与 `grants` 都进指纹（带了的是另一笔，一起给时按出沙箱那一笔算）；隔离副本（`copyOf`）的档位不得宽于原根，回写原根不绕队列与基础核对。写后检查没有开关：会话的包里有一样标了 `afterWriteCheck`（名字由包定，官方编码包的是 `coding.diagnose-after-write`；只能是 `read`，一个包至多一样）、这条会话给了它的执行器才查；执行器只回一条命令，SDK 核过（不许 `grants` / `escalate`、可执行文件是裸名、目录在授权根里）再经命令审查跑。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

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

`workspace.adopt(grant, options?)` 只接 Host 签发的不透明授权；先由同一 Host 核验可用，再复用 authorize 的忽略规则、档位、工作目录和未信任初始化。失败不登记，输入副本固定。原生消费入口与完成门见 [补充合同](../../../../docs/slices/host-grant-adoption.md)。不新增阈值或默认授权。

## Checkpoint ownership across Host restarts

Current authorization and durable directory identity have separate lifetimes. The Host privately binds checkpoints to the canonical directory and its filesystem identity, and checks current authorization on every access. Reauthorization may recover the same directory; reused grant ids, another directory, replacement directories and legacy records without durable identity cannot grant access. Private identity never appears in public receipts or events. Native assembly stores checkpoints under the current App private data directory. See the bounded [contract](../../../../docs/slices/checkpoint-ownership.md).

## 受控检查点回退合同

检查点的可审查确认使用既有 Host 预览的可选有界完整内容，由 workspace 发布不可变 RewindReview 资源并进入唯一 Effect/Pending。绑定 Session 的 mutator 不得读写其他 Session 的检查点；批准绑定当前根、检查点、实际范围和预览正文。Host 在写入串行区内完成全体路径预检与基线复验；读失败不是不存在，未知/部分执行进入既有需对账语义。可配置上限来自现有 resource 配置，不新增槽或恢复账。接口、边界与验收见 [本次合同](../../../../docs/slices/checkpoint-review.md)。

## 命令回执消费

命令持久消费文档 workspace-command-receipt v1 保存授权根、executable、argv 和原 WorkspaceCommandReceipt。执行事实仍由 Host 返回；消费方不能从模型文字还原退出码。
