# 缺口落点

把 [`missing.md`](./missing.md) 的每一条放进**已有的 29 个终态包**，并说清三件事：

1. **落哪个包**，主人是谁；
2. **落点是 `core` / `api` / `plugin` 还是其他**；
3. **要不要拆到几个包**——拆的话谁是主人、谁只是参与方。

## 判断依据

- **包只有这 29 个。** `live-tree.test.ts` 的 `TERMINAL` 是闭集，「模块集合正好是终态清单，不多不少」。所以**没有任何一条缺口可以靠新开一个包解决**；放不进去只说明主人认错了。
- **`core` 是规则和状态机**，不碰 I/O；**`plugin` 是可换的实现**（传输、驱动、后端、内置表）；**`api` 是对外那层窄口**。判据不是「它复不复杂」，而是「第二家 App 会不会要另一种实现」——会，就是 `plugin`（AGENTS.md §3.7 第 2 层）。
- **要不要新开一份子册**，看 `requirements/README.md` 第 7 条：**独立状态机或独立失败/恢复语义**才算不可再分功能，「不是每个动词一份文件」。同一条生命周期上的一组动作合住一册。
- **跨包只走 Port**（AGENTS.md §3.6）。一条功能横跨两个包时，**主人只有一个**，另一边写「依赖什么」，不把对方的状态机抄过来（README 正交规则 4）。

## 三种处理

| 记号 | 意思 |
|---|---|
| **补进已有子册** | 这条是已有分册里缺的一档，不新开文件。占大多数。 |
| **新开子册** | 有自己的状态机或失败/恢复语义。 |
| **已有分册，整册未开工** | 分册写过，代码是空的。队列里本来就没勾，不动分册，只在队列上确认。 |

---

## 一、整块模块还不存在

这 15 条**分册都已经写过**，缺的是代码。队列里对应的段本来就没勾，所以这一节不新增分册，只确认落点。

| 缺口 | 包 | 子册 | 落点 | 备注 |
|---|---|---|---|---|
| 数据源查看结构 / 只读查询 / 改写 | `data-source` | `inspect` / `query` / `mutate` | `core` 规则 + `plugin` 驱动缝 | 驱动由 App 注入 = §3.7 第 2 层。改写走 `effect-policy` 的链，主人仍是 data-source |
| 插件清单 | `plugin` | `manifest` | `core` | 声明包本身不执行 |
| 插件安装启用停用卸载 | `plugin` | `install` | `core` + `plugin`（取包的来源） | 失败不半启用是 core 的不变量 |
| 插件目录源 | `plugin` | **新开 `catalog`** | `plugin` | 只产「待校验草稿」，和 `install` 的状态机分开 |
| 场景包 | `scenario-pack` | `pack` | `core` + `plugin` | 收成执行剖面，不是「多装几个 Skill」 |
| 浏览器观察与动作 / 桌面观察与动作 | `ui-control` | `observe-act` | `core` 合同 + `plugin` 两种适配 | **共用一条合同**，所以是一册两个适配，不拆两册 |
| 运行中心跳 | `orchestration` | `heartbeat` | `core` | |
| 本地后台队列与定时 | `orchestration` | `queue` | `core` + `plugin` | |
| 外部执行后端 | `orchestration` | `harness` | `plugin` | 「换执行位置不改语义」正是 plugin 的定义 |
| 隔离评审 | `orchestration` | `detached-refine` | `core` | |
| 无界面 Host | `host` | **新开 `headless`** | `plugin` | 和桌面 Host 同一握手合同，但能力表不同 |
| 旧消费者迁移层 | 不新增包 | `programs/migration.md` | — | 程序，不是产品功能 |

---

## 二、有名字或状态机，缺真正执行

### host

| 缺口 | 子册 | 落点 | 跨包 |
|---|---|---|---|
| Host 物理日志追加 | **新开 `log`** | `core` 合同 + `plugin` 实现 | 主人 host；`observability` 的事件账**建在它上面**，不是同一件事 |
| Host 租约原语 / 多窗口锁 / 文件变更串行队列的跨进程部分 | **新开 `lease`** | `core` + `plugin` | 主人 host；`workspace/patch` 只是消费者 |
| Host 派出权威（这一笔到底派出没有） | **新开 `dispatch`** | `core` + `plugin` | 主人 host。`effect-policy/chain` 现在用 JS 计数器判「已派出」，**那不算**；chain 改成问 host |
| 完整 OS 隔离 / 每次执行再核沙箱 / 沙箱内点名扩权 | `sandbox` | `plugin` | 「JS 不能自己宣布已隔离」是硬边界 |
| 桌面 Host 原子批量提交 / 存储命名空间迁移与写入恢复检查 / 按握手主人隔离 | `storage` | `core` + `plugin` | 主人隔离要 `runtime/identity` 的握手事实 |
| 敏感正文未发布台与按条毁钥 / 凭证按引用替换与毁钥删除 / 凭证刷新单飞 | `secrets` | `core` + `plugin` | 未发布台和 `resource/publish` 是同一条正文的两端 |
| 模型出网钉死路由 | `network` | `plugin` | |
| JS 对桌面窗口握手 | `handshake` | — | **已完成**（FlyLeaf 桌面窗口跑通） |

### model

| 缺口 | 子册 | 落点 | 跨包 |
|---|---|---|---|
| 多 Provider 备选链真切换 | **新开 `fallback`** | `core` | 「每一次发出都是新尝试、新回执」是独立状态机 |
| 原生结构化输出（三态） | **新开 `structured-output`** | `core` + `plugin`（各协议怎么表达） | 和 `function/contract` 的「输出对照输入验」不是一回事 |
| 限流、Retry-After、可测退避 | **新开 `retry`** | `core` | 独立失败语义：只在未派出或明确可安全重试时重试 |
| 用量对方报数 / 用量明细查询 | `usage` | `core` | 未知不能当零 |
| 提示缓存命中 token 记入账本 | `prompt-cache` | `core` | |
| 中途换模型 / 模型流连接与空闲超时 / 图片先转描述再进编码模型（`应有`） | `call` | `core` | |
| 模型连通探测 / 就绪五态与失败后建议解析 | `catalog` | `core` | |
| 流式推理事件 / 未知帧发 unknown / 停止原因与内容过滤终态 / 对方执行的工具 / 网页搜索（`应有`） | `protocol` | `core` + `plugin` | `providerExecuted` 要 `tool/invoke` 认这种延迟结果 |

### session

| 缺口 | 子册 | 落点 | 跨包 |
|---|---|---|---|
| 会话全文检索（含被压缩拿掉的段） | **新开 `search`** | `core` + `plugin` | 检索的是事件账正文，不是当前前缀 |
| 标签、收藏、元数据 / 隐私模式 | **新开 `metadata`** | `core` | 同一条生命周期上的一组，合一册 |
| 按消息回退会话 | **新开 `rewind`** | `core` | 主人 session；工作区回到那一刻要 `workspace/checkpoint` |
| 会话目标强制续跑 | **新开 `objective`** | `core` | 主人 session（登记在会话上）；`agent/loop` 消费它决定能不能自然收工 |
| 跨重启目录与资源正文 / 清除预览 | `lifecycle` | `core` + `plugin` | |
| 注入条目真正写入对方 Session | `lifecycle` | `core` | 投递回执归 `delivery/envelope` |

### context

全部**补进已有子册**，一份新的都不开——这些都是已有分册里缺的一档。

| 缺口 | 子册 |
|---|---|
| 压缩接到循环 / 溢出后压缩再试同一轮 / 微压缩旧工具结果 | `compaction` |
| 上下文卸载到资源 / 用户提及注入工作区文件 | `pack` |
| 嵌套规则的四种生效方式 | `nested-rules` |
| 项目指令从根拼到工作目录 | `instructions` |
| 忽略文件从工作区读入 | `ignore` |
| 不可信入站筛选 | `untrusted` |
| 本次 Run 的用量、费用与墙钟熔断 | `budget` |
| 分支摘要真正生成 | `branch-summary` |
| 工具后确定性提醒 | **新开 `reminder`** —— 引擎主动附加，和「打包」的触发点、失败语义都不同 |

### effect-policy

| 缺口 | 子册 | 落点 |
|---|---|---|
| 权限快照落盘 | **新开 `snapshot`** | `core` + `plugin` |
| 等人跨重启 / 循环停住等人 / 命令逃出沙箱二次批准 / 结构化多选题问人 | `pending` | `core` |
| 权限模式（自动允许集合）/ 结构化目标匹配与硬拒绝语料 / 按工具输入通配与批准写回 / 读写命令分开的默认策略 | `rules` | `core` |
| 安全姿态命名预设 | `sandbox` | `core` |
| 对账凭证明收口 | `chain` | `core` |

### runtime

| 缺口 | 子册 | 落点 | 跨包 |
|---|---|---|---|
| 领域注册表落盘 | **新开 `registry-store`** | `core` | **统一合同**：作用域隔离、按握手主人、迁移。Goal / 图 / Character / Skill / Artifact / 投递各自的分册**引用它**，不各写一遍（正交规则 1） |
| 运行中冻结登记与停用墓碑 | `registry-store` | `core` | 同一份合同的另一半：Run 用它开始时那一版，**登记表后来怎么改都不影响这一次**；版本号是形状指纹，停用过的不能复用 |
| 仓库本地自动化信任门 | **新开 `workspace-trust`** | `core` | 未信任仓库不许跑它自带的钩子 / MCP / 插件脚本——一个门管三家，主人只能是 runtime |
| 编排默认 / 九槽策略解析与模块装配回执 | `composition` | `core` |

### agent

| 缺口 | 子册 | 落点 |
|---|---|---|
| 连续错误熔断 / 循环与重复调用检测 / 生成文本重复熔断 | **新开 `circuit-breaker`** | `core` |
| 同 Run 接管交接 | **新开 `handoff`** | `core` |
| 输入输出护栏绊停 | **新开 `guardrail`** | `core` + `plugin`（护栏可插拔） |
| Run 内待办清单 | **新开 `todo`**（推翻了「只投影任务图」那条，见第三节） | `core` |
| 公开续跑 / 公开重试 / 进行中的用户后续输入 / 循环终态写回控制面 / 同 Run 自节奏休眠 | `control` | `core` |
| 可替换执行策略 / 无工具轻推、截断续写、坏回合回滚 / 明文或畸形工具调用修复 / 流式边收边跑工具 | `loop` | `core` + `plugin` |
| Ask / Debug 真正剖面 | `modes` | `core` |
| 执行指定 / 幂等提交 | `start-input` | `core` |

### tool

| 缺口 | 子册 | 落点 |
|---|---|---|
| Code mode（沙箱脚本编排） | **新开 `code-mode`** | `core` + `plugin` |
| 系统工具闭集缺的执行器：网页抓取、有界脚本、离开/进入计划、转向、任务图吸入计划、Artifact 领域工具、多模态产出、密钥工具、结构化多选题 | `system` | `core` 闭集 + `plugin` 执行器 |
| 并行工具波次与兄弟取消 / 观测顺序 / 工具执行进度 / 超时、幂等回放、派出后钩子 / 结果当终态 / 中断的结果占位 | `invoke` | `core` |
| 动态工具只加不减 / 延迟绑定工具 / 工具检索 | `catalog` | `core` |

### workspace

| 缺口 | 子册 | 落点 |
|---|---|---|
| 后台命令与稍后取输出 / 后台监视唤醒 | **新开 `background`** | `core` + `plugin` |
| 持久 PTY / 统一 exec 会话 | **新开 `pty`** | `core` + `plugin` |
| 工作区文件监视 | **新开 `watch`** | `core` + `plugin` |
| Git 只读探测 | **新开 `git`** | `plugin` |
| 按名字找文件 / 内容正则检索 / 按行分页读文件 / 忽略文件参与 / 目录切换进事件账 / 原生选择器与不跟随路径卫兵 / 读图片给模型 | `root` | `core` + `plugin` |
| 统一 diff / 拒绝二进制 / 写前必须先读 / 写后自动格式化 / 写前扫密钥 / 删除与移动文件 / 串行队列 | `patch` | `core` |
| 取消与进程树杀掉 / 命令间 shell 状态复用 | `command` | `core` + `plugin` |
| 索引落盘 / 列表与回退预览 / 回退确认复验当前磁盘 | `checkpoint` | `core` + `plugin` |
| Notebook 单元格读写 | `patch`（**`应有`**） | `core` | `.ipynb` 是 JSON，过得了「拒绝二进制」那道判据，**但整份文本补丁会把它弄坏**——所以规则该和二进制那条放一起 |
| 代码符号检索 | `root`（**`应有`**） | `core` + `plugin` | 和按名字找 / 正则搜同一册；LSP 产品面仍在后置口子 |

### orchestration

| 缺口 | 子册 | 落点 |
|---|---|---|
| 任务计划器 / 目标计划器 | **新开 `planner`** | `core` | 只出提案，**不能直接确认会改世界的变更** |
| 工人认领与租约 | **新开 `claim`** | `core` | 租约原语来自 `host/lease` |
| 轨迹上插入动作 | **新开 `intervene`** | `core` |
| 多子结果汇总 / 可替换协作策略 | **新开 `collaboration`** | `core` + `plugin` |
| 图调度 / 增量改图与分页订阅 | `taskboard` | `core` |
| 等待任意或全部 / 子运行登记取消与独立预算 / 向进行中的子 Agent 发话 / 后台完成回灌 / 父会话让出 | `subagent` | `core` |
| Goal 验收与有界补任务 | `goal` | `core` |
| 同轮产物校验开关 | `detached-refine` | `core` | **「谁来审产物」是一个决定的两档**：同轮（默认开、可关）和隔离（默认关、要显式开）。分两册会长出两套评审 |

### 其余模块

| 缺口 | 包 | 子册 | 落点 |
|---|---|---|---|
| 记忆版本化导出 | `memory` | **新开 `export`** | `core` |
| 落盘 / 指向资产 / 按范围删除 | `memory` | `write-recall` | `core` + `plugin` |
| 抽取接到循环 / 自动提炼管道 | `memory` | `extract` | `core` |
| MCP 资源与提示真正读取 | `mcp` | **新开 `resources`** | `core` + `plugin` |
| MCP 向人征求（elicitation） | `mcp` | **新开 `elicit`** | `core` |
| MCP OAuth 登录 | `mcp` | **新开 `auth`** | `core` + `plugin` |
| 自带传输（stdio / HTTP） | `mcp` | `connection` | `plugin` |
| 白名单自动其余询问 / 工具形状进目录并真正派出 | `mcp` | `invoke` | `core` |
| 有限 Skill 配方执行器 | `skill` | **新开 `recipe`** | `core` |
| 安装安全扫描 / 从 git 钉死导入 | `skill` | **新开 `install`** | `core` + `plugin` |
| 真正执行 / 占位替换 / 斜杠或 `$` 点名注入 | `skill` | `invoke` | `core` |
| 自动选用真正发生 / 渐进披露 | `skill` | `discovery` | `core` |
| 命令型 / HTTP / Prompt 型钩子 | `hooks` | **新开 `transport`** | `plugin` |
| 用户提交提示 / 压缩前后 / 子 Agent 起停 三个事件点 | `hooks` | `bus` | `core` |
| 事件账游标、背压、溢出 | `observability` | **新开 `event-log`** | `core`（建在 `host/log` 上） |
| 引擎 Card 事件 | `observability` | **新开 `card`** | `core` |
| 打开中的操作查询 | `observability` | **新开 `open-work`** | `core` |
| 完成证据接到 Run / Turn 级变更摘要 | `observability` | `evidence` | `core` |
| Eval 夹具驱动回放 | `observability` | `fixtures` | `core` + `plugin` |
| 网页按提示抽取 | `source` | **新开 `extract`** | `core` + `plugin` |
| 公开网页资料摄入 | `source` | `ingest` | `plugin` |
| 索引操作（进度、取消、部分失败）/ 从上下文拿掉 ≠ 删除源 | `source` | `index` | `core` |
| 导出与导入 | `app-data` | **新开 `portability`** | `core` |
| 写路径幂等 / 落后形状拦住改写 | `app-data` | `collection` + `migrate` | `core` |
| 完成后通知 | `delivery` | **新开 `notify`** | `core` + `plugin` |
| 领域工具 + 落盘 | `artifact` | `registry` | `core`（工具本体归 `tool/system`） |
| 推理力度绑定 / 绑定预检并冻进这次执行 | `character` | `profile` | `core` |
| 有限函数准备与崩溃恢复 | `function` | `execute` | `core` |
| 工作区文档解析（PDF / PPTX） | `resource` | **新开 `parse`** | `plugin` |
| 回收接到 Runtime | `resource` | `gc` | `core` |

---

## 三、推翻的一条旧决策：Agent 待办

原来三处都写着同一条禁令（`orchestration/taskboard.md` 第 9、94 行，`engines/agent/loop.md` 第 24 行）：

> Agent 若展示检查清单，也**只投影本图节点，不另写状态**。
> 待办若给模型看，只能投影任务图节点，**不得另建 checklist**。没有任务图时该入口不可用。

**这一轮把它推翻了，改成新开 `agent/todo`。** 理由：

1. **它要防的东西是真的**——两处都能声称「这一步已完成」并被别人当真，那就是两个执行状态写主人。
2. **但它选的办法代价太大。** 绝大多数 Run 根本没有任务图（一次普通的编码 Run 就没有）。按旧决策，要看见三步清单，得先建 Goal → 确认 → 生成图提案 → 确认图。**最常见的场景反而什么都没有。**
3. **两者的生命周期本来就不同。** 任务图跨 Run、可调度、可派给别人、要落盘；Run 内清单随 Run 生随 Run 灭。让后者当前者的投影是把两种东西按同一个模型对待。
4. **换一个更省的办法就能防住同一件事：取消它的权威。** 新分册把这点写在最前面——没有任何调度读它，它不是任何东西的真相，和任务图对不上也没关系，**因为它没有声称在描述任务图**。禁令要挡的「被别人当真」不成立了。

按 `requirement-order.md` 那条「改别人 owner 的项 = 先改那份分册」，三处原文都改了，不是新开一册把旧决定架空：`loop.md` 第 6 条改成指向新分册并明说没有任务图时同样可用；`taskboard.md` 两处改成「Run 内清单不是本图的投影、不影响本图，本图仍是执行计划的唯一真相」。

另一条边界也补明了：`delivery/envelope` 里本来就有一种「交接」信封（跨 Session、有送达和接受）。`agent/handoff` 是**同一条会话内**换角色，不产生信封。两处在文里互相点名，避免被读成两个主人。

## 四、复查时补上的四条

第一遍写完之后，拿 `missing.md` 的 202 条标题逐条回查 `placement.md`，发现**四条真的漏了**（不是换了说法，是根本没落点）：

| 漏的 | 补到哪 | 为什么是那里 |
|---|---|---|
| 同轮产物校验开关 | `orchestration/detached-refine` | 它和隔离评审是**同一个决定的两档**，拆开会长出两套评审 |
| 运行中冻结登记与停用墓碑 | `kernel/runtime/registry-store` | 「Run 用开始时那一版」和「版本号不能复用」都是登记表合同的一半，跨 Tool / Skill / MCP 三家，所以不能塞进其中任何一家 |
| Notebook 单元格读写 | `scenario-pack/pack`（编码包必须档；通用补丁只留「认不出格式就拒绝改」） | `.ipynb` 是 JSON，**过得了「拒绝二进制」那道判据却会被整份文本补丁弄坏**——按第七节已挪到场景包，不进横向模块 |
| 代码符号检索 | `scenario-pack/pack`（编码包必须档） | 和按名字找、正则搜同一套有界检索语义，但要认语言；LSP 产品面仍在后置口子。按第七节已挪到场景包 |

四条都是**补进已有子册**，没有一条需要新开文件——这也说明前面那 42 份的边界划得住。

## 五、这一轮不新开的，和为什么

- **「删除与移动文件」不新开 `file-ops`。** 它和补丁走**同一条**预览 → 批准 → 回执，失败语义也一样，属于 README 第 7 条说的「同一条生命周期上的一组动作」。
- **浏览器和桌面不拆两册。** `missing.md` 自己写着「和浏览器共用一条合同」，拆开就会长出第二套审批。
- **「领域注册表落盘」不写进六个模块。** 正交规则 1：一条功能只在一份文件里写。统一合同放 `runtime/registry-store`，各模块只写「依赖它」。
- **「Turn 级变更摘要」不新开。** 它就是完成证据的一个投影，归 `observability/evidence`。
- **MCP sampling / roots 不开半实现。** 旧版立场是明确不支持，对方要了就稳定报不支持。

## 六、判据改严之后：51 项待重验 `[~]`

第一版我用的判据是「**缺口只有推翻了该分册当初那道完成门时才算数**」，按它只有三项要退回。**这条判据太松,已经废掉。**

理由：那些门是当初范围小的时候写的。目标既然是做最好的 harness、「别人有的我们都得有」,那么**一道没覆盖到别人已有能力的门,是门写得不够,不是我们做到了**。拿弱门去盖章,盖出来的是「按当时的标准算过」,不是「可用」。

**现在的判据：分册的「还缺什么」里只要有一条 `必须`,这一项就不算完成。**

结果：54 份有缺口的分册里,52 份有 `必须` 缺口。除去本来就是 `[~]` 的 3 项和还没开工的 1 项,**48 项从 `[x]` 退回 `[~]`**,加上原有的 3 项,共 51 项待重验。

两份**只有 `应有` 缺口、门仍然成立**,不退回：

- `context/budget`——它只管上下文 token 预算。（顺带修掉一处我自己放错的：「本次 Run 的用量、费用与墙钟熔断」第一版塞进了这一册,而它的「不拥有」明写不含 Agent 轮次熔断和用量花费账。已挪到 `agent/loop`。）
- `observability/fixtures`——规则已成立,缺的是驱动器。

### 这不是说主链坏了

主链仍然跑得通,六个里程碑仍然是在真实 Provider、真实磁盘、真实进程上验的。退回 `[~]` 说的是**另一件事**：按分册现在这份完成门,这一项还差东西。队列里 `[~]` 的定义本来就是「有验证级实现,或前提已被推翻,需要重新验收」——正是这个意思。

## 七、场景特有的能力不进横向模块

`scenario-pack/pack.md` 自己写着「**不学把 Coding / Research 产品壳打进 SDK**」。所以这一轮把四条从核心分册里挪了出去：

| 原落点 | 现落点 | 为什么 |
|---|---|---|
| `workspace/git`（整册） | 编码包贡献 + 插件执行器 | 读 git 要认工具链。**子册已删** |
| `workspace/root` 的按符号检索 | 编码包贡献 | 要认语言,不是通用有界检索 |
| `workspace/patch` 的 Notebook 单元格改 | 编码包贡献 | 要认 `.ipynb` 格式。通用补丁那一册只留「**认不出格式就拒绝改**」 |
| `workspace/patch` 的写后自动格式化 | 编码包贡献 | 要认语言的格式化器 |

**挪出核心不等于不做。** 要求改成落在包上：`scenario-pack/pack.md` 新增一节「官方样例包必须贡献什么」,把这四样写成**编码包的必须档**,并加三条约束——贡献的工具仍走同一本目录同一道门、执行器缺了报不可用而**不从闭集里消失**、包不能关硬拒绝。完成门也跟着改了。

这里还露出一个机制缺口：`plugin/manifest.md` 现在只有「工具引用」,**没有「执行器来自哪个插件」**——引用指向的执行器没人提供,贡献就落不了地。已补进那一册。

同一条线上,几个**没有**挪走的,理由也记一下：

- `workspace/background`、`workspace/pty`、`tool/code-mode`——通用执行机制,不认语言,任何场景都要。
- `source/extract`——用小模型按提示抽取是通用机制;研究包贡献的是**默认配置**,不是执行器。
- `data-source`、`ui-control`——本来就是独立模块,而且驱动 / 适配已经是插件缝。
- 写前扫密钥——安全关切,对所有场景成立,留在 `workspace/patch`。

## 八、四项复查的结果

按「场景能力是否还有要挪的 / 所有项是否都在队列 / 依赖是否合理 / 文档是否齐」逐条机械查过。

**场景能力：又抓出两处。**

- `skill/discovery` 的完成门里写着「**git 导入必须钉死提交**」，而它的第 4 步是「git 导入（**应有**）」——同时违反 README 规则 3（编号步骤只写必须档）和规则 2（完成门不许依赖应有档）；而且导入已归新的 `skill/install`，留着就是两个主人。三处都改了。
- `workspace/root` 还留着一行「应有：Git 只读探测」——跟着挪到编码包。

其余出现的工具链名字（pytest、npm、pnpm、WebP）都是**例子**，模板本来就要求「举一个具体例子」，不是泄漏。`host/storage` 和 `app-data/collection` 里的 SQL 是**否定式**的（界面碰不到 SQL），也不是泄漏。

**队列覆盖：128 份子册全部有条目。** `programs/reference-matrix.md` 没有条目是对的——README 明写它「不是第二份功能清单」。

**文档齐不齐：三个终态包没有父分册，都是有意的**，`src/README.md` 里写着：`kernel`（共用原语，「无（架构要求的最底层）」）、`composition`（需求归 `kernel/runtime/`）、`testing`（「不具备真实安全，不算完成证据」，契约散在 `runtime/capability` 第 5 条和 `host/clock`）。没有孤儿子册，父分册也没有链到不存在的文件。

**依赖：查出 9 处「前面的段引用后面的段」，两处是真倒序，已拆开。**

| 处 | 问题 | 怎么改的 |
|---|---|---|
| 第 7 段 `tool/catalog` → 第 14 段 `registry-store` | 我把「运行中冻结」整条挂到了落盘合同上 | 冻结**只要进程内快照就成立**，不依赖落盘；只有跨进程存那半引用 registry-store，并写明「本册不等它」 |
| 第 10 段 `workspace/patch` → 第 13 段 `host/lease` | 「同一路径串行」整条挂到了租约上 | 拆成进程内（本册自足，进完成门）和跨进程（要租约，第 13 段，**不在本册完成门里**） |

其余 6 处是**指路不是依赖**（「这条能力挪到哪了」「见某某」），逐条确认过：`chain → modes` 是「模型出网不在这条链上，见执行模式」；`pack → compaction` 是「压缩产出新包时整包替换，见压缩」；三处指向 `scenario-pack` 是说「这一条不在本册」；`budget → agent/loop` 是我挪走那条的去向。另外 `scenarios/coding-agent` 已写明**本场景验收不依赖编码包那四样**，编码闭环用横向能力就能走完。

**顺带修掉一类系统性问题。** 全量扫两条档位规则，发现 **18 份分册把 25 条 `应有`/`以后` 混在了编号步骤里**——规则 3 存在的理由正是「否则切片作者会把想要的当成必须的做进 MVP」。全部移到各自的「应有 / 以后」小节并重排了编号。

## 新开子册合计

`host` 4（log / lease / dispatch / headless）、`model` 3、`session` 4、`context` 1、`effect-policy` 1、`runtime` 2、`agent` 4、`tool` 1、`workspace` 3（background / pty / watch；`git` 已删，归编码场景包贡献，见第七节）、`orchestration` 4、`memory` 1、`mcp` 3、`skill` 2、`hooks` 1、`observability` 3、`source` 1、`app-data` 1、`delivery` 1、`resource` 1、`plugin` 1 —— **共 42 份**。

其余约 190 条**补进已有子册**，不新增文件。每一份新子册都从它的父分册「逻辑说明」里链过去了——父分册永远是地图（README 正交规则 6）。
