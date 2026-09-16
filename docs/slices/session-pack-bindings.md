# Session 场景包重新绑定与执行器隔离

状态：Accepted and integrated，2026-09-12。真实消费者是 Flyleaf 当前 Git Work Item 的 Coding Agent Git 方法。仅修复第 20 段已完成场景包的消费缺口，不启动新场景，不改变工具副作用或审批语义。

## 目标和证据

同一个 App 能给多个 Session 提供同一场景包及各自的执行器；已经开始的 Run 始终使用开跑时的绑定。Runtime 重启后，App 能把原来的包和新构建的回调重新交给原 Session，然后继续使用原会话历史。

需求依据：`docs/product/requirements/modules/scenario-pack/pack.md` 的「换包只对下一个 Run 生效」及「重启后按已启用包重挂，回调类贡献必须当场再提供」；`AGENTS.md` §3.7.2；`packages/sdk/src/scenario-pack/README.md`、`packages/sdk/src/composition/README.md`。

公开 SDK 独立脚本已复现：

- Session A 的第一次包工具调用保持等待，在另一 Session 为相同执行器名提供不同回调后，A 的第二次调用进入了 B 的回调。根因：Session 只保存 pack，实际 dispatch 在调用时查询 Runtime 全局 `packExecutors`。
- 关闭 Runtime 再打开同一存储中的 Session，`sessions.open(ref, { pack, executors })` 的第二个参数当前被忽略，公开类型也不接受它；原会话能找到，但贡献执行器未被调用。
- 第二次 `sessions.create` 使用同一个 pack 会重新 prepare/enable，撞上工具已登记；失败清理还可能移除另一会话正在用的全局执行器。

最初独立探针使用公共构建 SDK、受控模型帧和真实 Run/工具分派复现上述问题。修复后同一探针通过；另以两个真实 Node 进程、Node Host 磁盘存储和本机 HTTPS 模型替身完成原会话重开验收。此处不作为真实 Provider 或 Flyleaf 桌面验收。

## 输入、输出、窄口与主人

- `sessions.create({ ephemeral?, pack?, executors? })` 保持兼容。
- `sessions.open(ref, options?)` 增加可选 `{ pack?, executors? }` 的 Session 绑定选项；类型可复用现有声明。返回相同持久 Session 身份和原始历史；不新建、不迁移、不替换 Session 账。
- 未提供 options 时保持原 open 行为和当前进程已安装的绑定。明确提供 pack 时，先验证和准备全部依赖，成功后原子替换该 Session 对下一次 Run 的绑定。没有找到 Session 不登记包或执行器；失败不改变原绑定或其他 Session。
- 执行器是应用提供的活对象，只存进程内 Session 绑定。包不自动落盘；重启由 App 重新提供。此项不增加插件市场、动态代码加载、回调序列化或 Session 槽实现。
- 每条 Session 保存其完整已校验场景声明及自己的执行器集合。Run 开始冻结这份集合；后续 open/create、调用方修改原 Map/对象、另一会话安装成功或失败，都不能替换已经开始的 Run。不得在工具调用时再次查全局可变执行器表。
- 场景包和共享工具登记由 scenario-pack/tool 现有主人完成。相同已登记、兼容的 pack 可被多个 Session 复用，不重复注册工具。不同内容占同一包身份/版本或工具名时明确拒绝且不破坏已有登记；本项不实现热升级/卸载协调。不得用进程随机工具名或每会话虚构包 ID 绕过登记冲突。
- 缺少当前 Session 所需的执行器，在 create/open 绑定时整体失败；另一条 Session 提供同名执行器不算本条已提供。失败不泄漏新 Session、覆盖回调或停用其他 Session 工具。
- 模型工具可见性、角色/权限求交、目录版本快照、缺工具错误、Effect/审批/取消链仍用现有路径。执行器的取消/超时仍由原 ToolRunner 调用协议负责，不能绕过调用器。

## 四层

硬边界是 Session 隔离、每 Run 冻结、统一目录与审批、失败无半安装。可替换的是 App 提供的执行器实现。App 配置的是当前 Session 的包与回调。终端用户选择任务和恢复哪个会话，由消费 App 呈现；SDK 不增加 Flyleaf/Git 业务。

## 允许修改范围

生产：`packages/sdk/src/composition/core/session-surface.ts`、`runtime.ts` 中 Session 绑定和 Run 分派；`packages/sdk/src/scenario-pack/core/pack.ts` 中兼容复用与失败处理；必要的现有公开类型出口。只在上述职责不能保持清楚时增加一个非空、完整职责的 Session 绑定文件。测试：对应 scenario-pack 和 Session/runtime 测试。共享需求、模块 README/合同和队列由 Main 更新。禁止写 Git、Host/OS 执行、工具审批策略、MCP、Skill、模型协议或无关模块，不改锁文件、依赖、正式 Git 元数据。

## 验收与验证

1. 相同 pack 两条 Session 各自调用自己的执行器；不同 pack 使用同名执行器也互不串用。真实 Run 中制造等待与交错，第一条 Run 的后续调用保持原绑定。
2. 对同一 Session 显式重新绑定只影响下一次 Run；正在跑的原 Run 不变，历史和 Session id 不变。
3. 无执行器、无 Host 能力、非法/冲突 pack、存储创建失败时，当前及其他 Session 的已装绑定和目录可用性不受损，无多余持久 Session。
4. Node Host 真实存储中创建 Session/完成一轮 → Runtime 关闭 → 新 Runtime 明确 open 原 ref 并重新提供包/回调 → 再执行贡献工具且保留原历史。只调用 create 新 Session 不算恢复。
5. bare Session 看不到别人的贡献；原包的工具照常过 Effect/审批，拒绝时执行计数为零；原内置工具仍能用。原有场景包定向回归通过。

命令：定向 `vitest run packages/sdk/test/scenario-pack.test.ts` 及新增相关文件；`pnpm --filter @prologue/sdk build`；Main 公开 SDK 独立探针和真实 Node 存储验收。通过后才集成并更新此合同；Flyleaf 真实模型与 Tauri Git 结果仍由父 Work Item 验证。


## 验收结果（2026-09-12）

- 通过：相同/不同包的 Session 执行器隔离、真实 Run 等待交错、原 Session 重新绑定和每 Run 冻结；调用方后来修改 Map/声明不改变原 Run。
- 通过：缺执行器、缺 Host 能力、非法/冲突包、存储创建失败不破坏既有绑定；bare Session 不得调用别人贡献，原工具实际进入 Pending，拒绝前后执行计数为零。
- 通过：两个独立 Node 进程使用真实 Node Host 存储；第二进程打开原 Session id，保留首轮用户历史，调用重新提供的执行器，最终由一轮增加为两轮。使用公共构建 SDK 入口和真实工具分派；模型帧由本机 HTTPS 替身提供。
- 通过：正式 SDK TypeScript 构建；正式工作树场景包与绑定测试 76 项；正式编译产物上的独立 Run 隔离/重开与 Node 双进程验收。
- 扩大定向回归：124 项中 122 项通过；`runtime-preset-shutdown` 的创建计数及 `approval-attribution` 的三角色审批各一项失败，已在改动前快照独立复现相同断言，作为既有问题保留，本项未改其语义。
- 已按六文件白名单集成生产与行为测试，集成前正式允许路径无独立漂移。没有 commit/push。Flyleaf 的真实 Provider、Git 审批与原生结果由其父 Work Item 继续验收。
