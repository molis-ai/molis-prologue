# 派出等待中的取消结果与真实执行一致

状态：2026-09-11 SDK 修复已独立验收并集成，原仓 SDK 已重建；真实 Node 派出/取消交错和未知结果消费通过。完成等级为 SDK 副作用派出/取消入口功能可用；不代替 Flyleaf 原生交互或跨进程恢复完成门。

## 目标与事实

依据 kernel/effect-policy/chain.md 的“已授权仍未执行”“取消尚未派出的提案”“已派出不能用取消冒充”及 Flyleaf run-controls/checkpoint-interface 合同。用户收到取消成功，就不能随后发生该次写入；若已进入不可撤回的派出窗口，API 必须明确拒绝取消并保留真实回执或需对账结果。

主会话独立测试 `/private/tmp/flyleaf-run-commands-m9vdrcnt/acceptance/checkpoint-dispatch-cancel-public.test.ts` 只导入公开 SDK/Node Host：真实修改 draft.txt 为 Edited，产生并批准真实检查点回退，在 Host.openDispatch 调用进入而实际登记还未完成处设置 Promise 门闩；此时目标写入计数为零。effects.cancel 返回 cancelled。放行后同一回退却成功把磁盘恢复为 Original。没有模型、外网或用户文件；合成目录已清理。

根因：EffectChain.dispatch 在 await recheck / await openDispatch 之间保留 authorized，等待后不再核已取消状态；cancel 改成 cancelled 后，dispatch 覆盖为 dispatching 并执行。这是 Effect 写主人的竞态，不能由 adapter 另记取消状态或从 Workspace 绕开同一 Effect。Flyleaf 的“批准后一刻还没进入 dispatch 时应调用 effects.cancel”另由当前界面合同收尾，不在此复述实现。

## 主人、范围与四层

EffectChain 唯一拥有操作状态和本进程派出互斥；Host 仍是跨进程指纹派出权威；Workspace 仍拥有真实文件写入和预览基线。保持 EffectProposal、EffectGate、WorkspaceMutator、Host DispatchAuthority 的公开签名。App/插件不获得新权限或证明接口。

- 硬边界：取消与派出只产生一种一致结果；同一 Effect 最多进入一次目标 run；cancelled 不能重新变成 dispatching/completed。外部结果未知不自动重放。
- 可替换实现：沿用既有 DispatchAuthority / Host，不加新的执行后端或插件槽。
- 应用声明/配置：保持现有规则、TTL 和审批输入，不新增时序阈值或“宽松取消”开关。
- 用户可调：继续使用现有取消操作。已派出的取消不冒充撤销；没有自动回退或自动新尝试。

不实现持久 Effect/Run/Resource 恢复，不修改模型、Prompt、命令进程收尾、工作区正文协议、Native/Node Host 派出实现、配置或其他模块。

## 明确行为

1. 等待 Host 复核期间仍可取消。复核返回后必须重新确认同一 Effect 仍可派出；已经取消则零 openDispatch、零目标 run，不用 failed 覆盖 cancelled。
2. 在调用异步 Host.openDispatch 前，同步占住该 Effect 的派出状态；从这一点起，取消明确返回既有 EFFECT_ALREADY_DISPATCHED，不能返回 cancelled 后继续执行。同步占槽也阻止第二个调用在同一等待窗口进入 Host 登记。没有 authority 的装配仍遵守同一进程内门。
3. Host 登记成功后仅执行一次目标，回执/未知结果继续按原合同。实际 target run 已开始时，取消不能把已发生的修改说成零写。
4. Host 登记失败时目标 run 为零，不能把 Effect 永久留在 dispatching。按同一 Host inspectDispatch 的事实区分“确定未派出”与“未知/不可查”：前者可明确失败，后者进入 reconcile-required。不得靠 JS 缺少回执就断言未派出，不自动补开另一笔或重试登记。保留安全、稳定错误。
5. 同一取消/过期/拒绝/完成引用的终态不复活；旧引用和指纹约束保持。只修这条已复现的异步状态交错，不重构整条策略链。

## 允许修改路径与依赖

- `packages/sdk/src/effect-policy/core/chain.ts`：派出/取消临界步骤和必要的同职责局部函数。
- `packages/sdk/test/effect-policy.test.ts`、`packages/sdk/test/effect-reconcile.test.ts`：必要回归，不降低既有断言。
- 可新增 `packages/sdk/test/effect-dispatch-cancellation.live.test.ts`：公开 SDK/真实 Node 文件与可控 Host 异步门闩。

其他生产路径不允许修改；需要改公开合同或 Host 语义时先报告具体证据。主会话维护本文、需求与唯一队列、独立验收、原仓集成；Grok CLI / grok-4.6 / xhigh 为单 writer，在现有隔离副本实现，不同时启动第二个 writer。无 commit/push/merge/发布。

## 验收与验证

- 已复現回退：Host 登记在途时，要么明确取消且实际零写，要么明确拒绝取消并报告真实一次恢复；禁止 cancelled → 实际写入。
- Host 复核真实等待期间取消：释放等待后零登记、零 target run，状态仍 cancelled。
- 两次同 Effect dispatch 构造真实交错：只有一次 Host 登记和一次实际目标执行；后一个返回稳定已派出错误，不干扰第一个回执。
- Host 登记明确失败与结果未知：目标零执行，实际 Host 事实决定 failed / reconcile-required，不留下无法处理的 dispatching，不自动重试。
- 既有审批/拒绝/过期、同指纹最多一次、未知对账、手动新操作 key 及已派出不能取消的回归保持。

在 Prologue 根目录运行 `./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json`；相关 Vitest 跑 effect-policy、effect-reconcile、pending、checkpoint-review、effect-dispatch-cancellation.live。主会话重跑独立 checkpoint-dispatch-cancel-public 及 Flyleaf adapter 的撤权场景。源码不改 Native，因此不为此重复整套 Rust 构建；Flyleaf 仍须完成自己的原生检查点验收。

## 已知未完成

本项不解决崩溃后 Run、Effect 和完整 Review 资源的持久恢复，也不解决摘要事实漂移。父项继续保持未完成，不以此局部竞态修复宣称执行恢复已完整。

2026-09-11 本切片已验收并集成：SDK build 通过；相关五文件 66 项通过；主会话公开 SDK/真实 Node/adapter 三文件 17 项通过。原仓 4 文件经并发改动检查后集成。Node/Native Host 代码未改，不重复 Rust 组。Flyleaf 另有未知登记结果投影为 unavailable 的消费问题，按其检查点合同收尾；该问题不改变已验证的 Effect 终态和取消边界。跨进程恢复仍未完成。
