# 子 Agent 深度与父子关系恢复

状态：2026-09-13 SDK 前置已验收并集成。修复已完成队列项「子 Agent」的深度、恢复、父任务隔离与持久派出边界，不开新场景，不推进 Prologue 后续队列。

## 目标、证据与依赖

消费方是 消费 App V0.1 的「子 Agent 可观察、可取消、可验收」。沿用 [子 Agent 需求](../product/requirements/engines/orchestration/subagent.md) 与 [orchestration Contract](../../packages/sdk/src/orchestration/README.md)。解除的阻塞是：应用不能可靠限制递归，也不能在重启后展示原子任务来源。

主会话通过正式 SDK 公开入口独立复现：配置 maxDepth=1 / maxConcurrent=3，父亲派孩子、孩子派孙子，登记表出现两级且孙子完成；真实 Node Host 存储上完成一次派出，shutdown 后重建 Runtime，subagents.list 从 1 变 0，父子 Session 本身仍可用先前保存的引用打开。公开起停事件只有子 ref/key/state，不能完整找回对应的 Session/Run。复现脚本在 /private/tmp/flyleaf-subagent-preflight/probe.mjs，结果在同目录 probe-results.json。

保留同一 startAgentRun、权限求交、独立预算、Character、幂等、取消与有界摘要语义。修复实际谱系深度和可恢复的子任务登记。不引入另一条执行循环、App 账本、自动重启任务或 UI。

## 主人和四层

- orchestration 拥有父子登记、深度与控制；Session/Run 拥有执行账；Host/ScopedStorage 拥有真实持久化。应用只有公开只读观察和取消请求。
- 硬边界：深度由引擎真实派生，模型/公开开始输入不能伪造；权限只能收窄；未知执行不自动重放；取消不等于撤销副作用。
- 可替换：沿用现有 Host 存储窄口和 collaboration 装配，不增加槽或执行后端。
- 应用可配：沿用 config.orchestration.subagent 与 maxReportSummaryChars，不写死 消费 App 的角色或人数。
- 用户可调：仍由消费 App 表达派活、观察和取消；本切片不新增 App 给孩子发话的入口。

## 冻结行为和公开合同

1. 根运行深度为 0，一次真实派出为父深度+1。maxDepth=0 不派出，1 只容许直接孩子，2 允许孙子但禁止再下一层。不能从幂等键中点号数量猜层级。并发计数仍是 Runtime 共享真实活跃子运行，不能每层重置后绕过上限。子任务继承的限制不能放宽父侧有效上限。两个无关根运行、同父不同孩子互不串深度。
2. 同键重试在已达到深度/并发限制时仍应返回已存在的同一孩子；不得为查已存在对象占新名额。真实 claim 失败必须释放本次名额，避免派出一次失败后永远不能继续。保持并发同键只开一次。
3. SubagentHandle 保留现有字段，并公开精确的 parentSession 和 parentRun 引用用于归属判断；旧 parent 幂等键保留兼容。真实子 ref、子 Session/Run、父 Session/Run、角色在重启后稳定。字段须由执行引擎写，不能由模型冒充。给出运行/终态事件到可查询登记的一致顺序。
4. 持久 Session 的子任务登记随 Host 存储保留。Runtime 创建完成后，既有同步 list/get 即可读回；应用不需要自己保存全量把手或扫描内部存储。ephemeral Session 仍不承诺恢复。登记是关系/引用索引，不能复制另一份完整 Run 或事件账。持久化仅走已有存储窄口，正文与完整子输入不能塞进公开元数据或普通事件。
5. 恢复时依据原子 Run 的已提交事实确认 completed/failed/cancelled；已完成子 Session 可以用把手引用读取原输入/输出。原来活跃但没有可靠终态的孩子不能继续显示 running，也不能假冒 completed/cancelled：效果账读全、子树里没有结果未知的写时收成 failed（`RUN_INTERRUPTED`，回报只说结果读不出来、可能做了一部分），落盘时已记终态的照它的终态；子树里有结果未知的写、效果账读不全、或停放在题上等回答的，显式为 reconcile-required（113-7 `OM-O02`）。SubagentReport 仍只代表三种已知终态。恢复未知孩子不会调用 Provider、执行工具或自动重派。对 reconcile-required 且没有活控制的恢复对象，取消/转向明确失败（沿用稳定 SUBAGENT_NOT_RUNNING 等），不能假装杀掉远端动作。已知 completed/failed/cancelled 的重复取消保持现役幂等空操作，包括已恢复对象。等待不得无限卡住或谎报全部成功。
6. 关系必须能从原 Host 事实恢复。关系/终态保存与关闭须等待必要提交，不能靠 fire-and-forget 报完成后掉账。失败应明确可观察，不静默吞掉持久化错误。若最小实现确需新的 Session 公开窄口或无法在允许路径保持失败一致性，先给出具体调用链和提案，主会话更新合同后继续，不暗中扩大范围。
7. 父取消仍向自己的后代传播，单独取消一个孩子不碰兄弟和无关父运行。超过限制的拒绝是零子执行、零外部动作。父/子摘要保持有界，终态不代表业务验收通过。

## 文件边界和调度

Grok CLI / grok-4.6 / xhigh 为唯一 production writer，使用 fresh 隔离当前副本；主会话负责本合同、需求/队列、独立验收和集成。无 ForkLight、内建子 Agent、commit/push/merge/发布。保留所有既有改动。

允许修改：
- packages/sdk/src/orchestration/core/subagent.ts；必要时新增同职责持久登记实现 subagent-persistence.ts，通过类型化窄口访问存储；相关 core/index.ts 与 api/index.ts 导出。
- packages/sdk/src/composition/core/runtime.ts、surfaces.ts：只限子任务接线、实际深度来源、父 Run 身份、恢复装配及关闭等待。可新增 composition/core/subagent-recovery.ts，集中完整恢复职责，禁止顺手重构大 Runtime。
- packages/sdk/src/model/core/types.ts：必要起停事件的精确引用信息；packages/sdk/src/kernel/core/error.ts 仅若现有错误无法表达当前恢复失败；packages/sdk/src/index.ts 必要公开导出。
- packages/sdk/test/subagent*.test.ts（仅本项行为与真实 Node 持久化）；新增 packages/sdk/test/fixtures/subagent-recovery-child.mjs 用于真实跨进程验证。

不改 Host/Rust、Session 状态机、Agent 公开开始输入、Skill/custom catalog、文件/命令、Taskboard、插入动作、依赖/锁文件或其他模块；不改生产默认角色/模型。实现如需跨出边界，报告证据后等主会话修订。

## 验收与验证

- 公开 Runtime 的 maxDepth 0/1/2 实际递归，确认被拒层的模型请求与工具副作用为零；带点号的普通根键不误计深度。
- 真实运行中的并发边界、同键重试和一次失败后的新键可用；父子/无关根运行的控制隔离。
- 真实 Node Host 的两个独立进程：第一进程终态派出后退出，第二进程同 app/store 重开 list/get，父子精确引用/角色/状态正确、子原输出可读，Provider 与工具调用为零。
- 非优雅退出留下活跃孩子：第二进程关系仍在，状态需对账，不自动执行；恢复后的控制/等待给明确结果。不能只修改 fixture 里的状态来代替真实未终态过程。
- 既有 subagent、idempotent、character、visible、agent subagent 控制与公开导出/结构回归。

命令：`./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json`；`./node_modules/.bin/vitest run packages/sdk/test/subagent*.test.ts`（真实 Provider live 如无当前受控凭据则明确未运行，不能冒充通过）。主会话追加公开 SDK 独立测试并故意移除深度传递/恢复接线验证故障敏感性。最终真实 Tauri + Provider 在 消费 App 父合同验收，不用本切片的脚本模型宣称完成那一门。完整 SDK typecheck 已知有既有测试诊断，按基线区分。

完成等级：本前置目标是 SDK 公开行为与真实持久恢复可用；消费 App 整项仍需实现和真实桌面验收。

## 2026-09-13 补充：模型侧父任务归属

主会话继续沿公开调用链复现：同一 Runtime 两条独立父 Session，第一条派出孩子并收得 FIRST-PROJECT-PRIVATE-EVIDENCE；第二条未派孩子，仅调用 await-subagents({mode:"all",timeoutMs:0})，却收到第一条的摘要。源码对应 Runtime 把模型侧 await/steer 直接接到全局 registry，未绑定父执行身份。复现脚本 parent-scope.mjs 与结果在 /private/tmp/flyleaf-subagent-preflight。

这属于当前消费方隔离硬边界，纳入同一回归合同，未增加产品功能。模型侧 await-subagents 省略 refs 时只能等待当前父 Run 自己派出的直接孩子；显式 refs 中存在无归属或外来孩子时整次稳定拒绝，不能返回对方摘要或存在性详情。steer-subagent 同样只能作用于当前父 Run 自己的孩子，检查必须在实际 steer 前，外来控制次数为零。仅依赖可猜的幂等键文本不够，使用引擎传递的父 Session/Run 身份。父侧并发多个孩子的 any/all/0 快照仍正确。App runtime.subagents 的可信全 Runtime list/get/cancel 权限保持，由 消费 App 受限 adapter 对插件进一步绑定归属。

允许路径仍为本合同的子任务、surfaces 与 runtime 接线，不扩 Host/Session/Agent 公开输入。增加独立公开测试：A/B 两个父 Session，B 的空列表等待不会泄漏 A 摘要，B 显式引用或转向 A 稳定拒绝，A 仍正常收回/控制自己的孩子。

## 2026-09-13 独立验收补充：派出前落盘边界

首版候选的深度 0/1/2 和两个独立 Node 进程的已完成/中断恢复已通过。但在真实 Node Host 首笔 subagents 关系提交处制造异步阻塞，孩子仍在提交返回前进入 Provider；随后终态与起始保存同时使用 expectedVersion=0，出现版本冲突和未处理拒绝。独立脚本 acceptance.test.mjs 的 durable-start 用例与 durable-start-candidate.log 均在 /private/tmp/flyleaf-subagent-preflight。

关系提交未成功前，子 Provider/工具执行必须为零；提交成功后同一子 Run 执行，不能另开一次。提交失败收回尚未开始的孩子，不留孤立活控制；取消须能解除等待，不使关闭挂住。起始与终态保存按同一记录的真实顺序完成，不能竞写后吞错误。仍在现役 composition/orchestration 允许路径完成；如果必须修改 Session 公开协议，先报告最窄提案，不擅自扩展。

## Parent-scope dispatch reuse: independently reproduced key collision

The same exact-parent rule also applies when dispatch looks up an existing child. Main reproduced this through public Runtime: parent key `root.with.dots` + child key `child`, followed by a distinct parent Session/Run with parent key `root` + child key `with.dots.child`. Both produce the display key `root.with.dots.child`. Current registry `known/claim` returns the first parent's child and private report to the second parent instead of executing its independent task. The main test is key-scope.test.mjs; the first candidate fails with a leaked ALPHA-PRIVATE-EVIDENCE report.

A display/idempotency string is not parent authority. Child idempotent reuse must be scoped by actual parent Session AND Run identity, then the child's requested key. Preserve the public display key for compatibility if useful; do not add guessed prefix authorization or forbid ordinary dotted root keys to hide the collision. Concurrent same-parent/same-key still starts once, while distinct parents cannot share or read a child through key concatenation. This is the same parent-scope regression contract, not a new feature or scope for the consumer app. Allowed source paths and public input boundaries remain unchanged.


## 2026-09-13 验收结果

已在隔离候选完成修复，并与当前正式 SDK 的 UI control / policy 改动无冲突合并后重新验收，再逐文件集成。独立公开入口验收通过：深度 0/1/2，正常退出与强制中断后的真实 Node Host 跨进程恢复，模型侧等待/转向及显示键碰撞隔离，真实重叠运行的容量与取消，持久提交前零子请求，以及保存失败/提交期间父取消后零子执行并释放名额。相关 16 个测试文件的 241 项测试和生产构建通过。

公开 SubagentHandle 带精确 parentSession/parentRun，新增 SubagentParentIdentity；恢复未知把手为 reconcile-required，已知终态的重复 cancel 保持无操作（113-7 `OM-O02` 之后：没有可靠终态、子树里也没有未知写的收成 failed，见第 5 条）。App 的全局 list/get/cancel 保持可用，模型侧入口在 Runtime 中绑定实际父身份。未增加 Agent 公开 start 输入、Host/Rust 或 Session 协议。未运行本合同的独立真实 Provider live 用例；真实 Tauri 与已配置 Provider 主链由 消费 App 接入合同继续验收，当前不能据此宣称 消费 App 整项完成。
