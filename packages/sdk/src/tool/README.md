# tool

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/tool/`](../../../../docs/product/requirements/modules/tool.md)
> 进入队列：第 7 段

## 唯一职责

工具的形状和一次工具调用：目录登记、参数核对、过门后执行、观察回灌、并行调度、系统工具闭集。

参数核对只看 schema 声明了的：必填在不在、类型对不对。**没声明的键不拒，按白名单剥掉**：schema 列了 `properties` 且没把 `additionalProperties` 设成 `true` 或一份 schema，就只把声明了的键交给执行器（系统、App、插件、MCP 工具一视同仁；`board-wait` 的检查器参数同理）；没列 `properties` 或明说开放的，原样交。系统工具 schema 不带 `additionalProperties: false`。唯一拒的是改落点的键：落在工作区里的系统工具（`WORKSPACE_TOOL_NAMES`）没声明 `workspace` 却被点名时拒，不悄悄改落到这一跑自己的根上。

## 不拥有

工具拿不到无限 Host 能力。`execute` 回调不是安全门。写入类工具的真正写入发生在过门之后。

原问题等待、持久答案、独立Run输入事件与取消/重启的现役消费合同见 [AskUser](../../../../docs/slices/ask-user.md)。该合同不把UI或第二套等待状态搬入模块。

## 可配与可换

同步子任务在关系提交后先收口原派出 Effect，再由执行器 afterDispatch 收取原结果；Host 许可不跨越子任务执行与人工等待。子 Run 仍拥有预算、审批和取消，无新阈值或权限。见[同步子任务等待合同](../../../../docs/slices/model-facing-gaps.md)。

- **槽（可换执行逻辑）：** `tool-executor`——工具**怎么**执行；`tool-source`——工具**从哪来**（**闭集里还没有**）。
  - **可用性：** `tool-executor` ✅ 已建（Runtime 级 + Run 级两处，Run 级优先）；`tool-source` 📋 已设计未建。**别读成「今天就能换」**——判据和整张表见 [AGENTS.md §3.7.1](../../../../AGENTS.md)。
- **可配（`config.<模块>`）：** `config.tool.observation`（默认 200 行 / 32KB）、`config.tool.maxTimeoutMs`、`config.tool.deferToolSchemasBeyond`。工具名单与绑定支持三级：Runtime 全局目录、Session 级场景包与临时动态工具（`sessions.create({ pack, tools })` / `sessions.open(ref, { pack, tools })`），以及 Run 级临时动态工具覆盖与收窄名单（`startAgentRun({ tools, agent: { toolNames } })`）——动态工具按规范名确定性排序以保持入模工具面稳定，不污染全局目录或包注册表，仍走同一条 `ToolInvoker` / `HookBus` / `EffectChain` 笼子。
- **不可配（硬边界）：** `SYSTEM_TOOL_NAMES` 系统工具闭集——插件不能移除；`acknowledge-inputs` 的 `acknowledgementTargets` 静态包含 `todo`（不随轮中待办变化改写 `tools[]`）；`dispatch-subagent` 支持 `cacheSafeFork: true`，硬约束只读 `safe-read` 工具集合、`mode: "plan"`、`sandbox: "read-only"` 与 `network.web: false`。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/deferral.ts` — **工具按需带 schema**。一份登记进模型时带着完整 JSON Schema，一条几百 token，接三四台 MCP 就有上百条而一轮里真会用的通常两三个。延后的**不是「不存在」**：名字和那一句话照样进，省掉的只有形状。**闭集不延后**（硬边界，不看配置），搜索入口自己也永远带着形状。**默认关着**，由 `config.tool.deferToolSchemasBeyond` 打开。没有「取过才准调」那道闩——那要一本跨不过重启和分支的账。

## 旧实现做过什么（行为参考）

下面是 `tool` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **工具长什么样。** manifest：id、版本、输入输出 schema、副作用级别（safe_read / mutating_local / mutating_external / user_visible_effect）、超时、并行还是串行、需要哪些能力。attachment 把进程里的实现挂到登记上。
- **一次调用。** prepared → 可能 awaiting-approval → authorized → dispatching → observing → 终态，和 effect 成对，输入有哈希。broker 按策略评 allow / ask / deny 再往下派。
- **一波工具怎么排。** tool-wave / schedule 并行或串行，带锁键。completion-order 记谁先完成。sibling-cancel：一个失败要不要取消兄弟。
- **内置那几把。** ask-user、read-file、search-files、write-file、run-command、web-fetch。都是登记 + 实现挂接，**写文件和跑命令仍走 Host 的补丁/进程口，不在 JS 里直接 syscall**。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

## 命令回执消费

ToolCallRequest 与 ToolRunner 可传递可选 callId，仅关联本轮工具结果，不授予权限、不成为幂等键。执行器替换语义不变。
