# 需求执行顺序

> **这是全量需求的标准执行顺序，也是唯一的开发队列。**
> 每一项对应 `docs/product/requirements/` 里一份分册，并**预先指定了落点包**。
> **做什么、算不算做完，只看该分册自己的「怎样才算这块可用」**，本文不复述完成门。
> 86 个功能分册 + 1 项迁移约束 + 9 个场景验收，分成**主干**和**扩展**两部分。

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
  1. 读该项的需求分册，特别是「怎样才算这块可用」和「对照旧版与参考」。
  2. 按 [`旧实现参考索引`](../../Archive/README.md) 找对应旧代码，只读最窄相关文件，提取仍要具备的行为。**参考行为，不迁目录、不改名复用。**
  3. 代码只能落在本项标注的落点包里。落点不对就是设计没想清楚，先想清楚再写。
  4. 按 [`AGENTS.md`](../../AGENTS.md) §4 写一份切片合同，再动手。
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

主干共 39 个功能项。**主干没推完，不要开扩展段。**

## 第 1 段 · Host 地基

电脑上的真值。全部功能都压在这一段上，缺一项后面都是假的。整段落点 `host/`，原生侧在 `crates/`。

- [x] [Host 握手](../product/requirements/modules/host/handshake.md) → `host/` — 能力四态诚实声明；协议 major 对不上或缺 App 要的能力则创建失败且后续命令为零。**桌面命令层已验**（真实 Tauri 插件 + ACL）
- [x] [时间](../product/requirements/modules/host/clock.md) → `host/` — 真实单调钟 + `readClock` Port + 虚拟钟可拨快；「拨快使等待过期」由第 6 段真验；「领域不直取系统时钟」由守护测试守住。**桌面命令层已验**
- [x] [密钥库](../product/requirements/modules/host/secrets.md) → `host/` — 只进不出；一次性许可用过即废、过期作废；状态五态；空字节清除；写入串行。**桌面命令层已验**（回执里无明文）
- [x] [网络放行](../product/requirements/modules/host/network.md) → `host/` — 默认拒绝；通道分类；地址闸拒私网/明文/回环；**关掉自动重定向改手动每跳复核 + 核密钥来源**。**前提一：`web` 通道尚无出网路径，网页抓取真的进来时复验。前提二：DNS 重绑定未覆盖，随沙箱落地一起做。桌面 smoke 未跑** **web 通道已验**：只放行 model 时同一地址走 web 被拒、走 model 过闸。
- [x] [原子存储](../product/requirements/modules/host/storage.md) → `host/` — CAS 冲突不覆盖；AES-256-GCM 加密体，加密不可用则失败不降级明文；先墓碑后清除；寻址只给 kind+id，App 拿不到路径；磁盘满稳定错误。真实磁盘 + 跨实例解密已验。**前提一：追加与租约无必须档消费者，第 13 段补。前提二：桌面 smoke 未跑，钥匙串那一支要桌面环境** **磁盘满已在真实 ram disk 上验**：写满后提交给出 `STORAGE_QUOTA_EXCEEDED`，且先前提交的记录完好——临时文件加原子改名的意义就在这里。
- [x] [沙箱落地](../product/requirements/modules/host/sandbox.md) → `host/` — 能力诚实报 `absent`；读取「打开一次只认句柄」堵住「校验之后再换」；**桌面 Host 真实挡住越根已验**。**前提：中间目录换名竞赛要逐段 `openat`，随真 OS 隔离一起做（不在完成门内）**

## 第 2 段 · Runtime 内核

把 Host 能力装配成一个可用的执行入口。

- [~] [创建与关闭](../product/requirements/kernel/runtime/bootstrap.md) → `composition/ + runtime/` — 创建时出网与工具为零；关闭回执分「已取消」与「需对账」，封口后派出为零。**前提：干净安装未验，第 5 段收口时补；结构升级栅栏等第 12 段** **留 `[~]`：JS 侧还没对真实 Tauri Host 完成过握手**（无 webview 进程），Node Host 那条已验。
- [x] [能力装配](../product/requirements/kernel/runtime/composition.md) → `composition/` — 三个预设（默认 `model-only`）；未装配域入口不可用；五个硬边界不可关且在握手前就核。**前提：运行默认（并发 Agent 数、子任务模型）等第 14、15 段**
- [x] [能力是否可用](../product/requirements/kernel/runtime/capability.md) → `runtime/` — 请求 vs 实际都进回执；调用前核对，不可用则零副作用；随机源改走 Port 且有守护测试。**桌面 smoke 未跑**
- [x] [应用身份与幂等](../product/requirements/kernel/runtime/identity.md) → `runtime/` — 身份只由握手派生；`ScopedStorage` 按身份隔离，越权报「没有」不报「不许」；幂等碰撞范围 = 身份 × 命令 × 键，跨重启有效。**桌面 smoke 未跑**

## 第 3 段 · Session 与 Run

Run 是一切执行的载体：模型调用、有限函数、Agent、副作用都挂在同一种 Run 上。**必须在模型调用之前做**，否则会长出第二套账。整段落点 `session/`。

- [x] [Session 生命周期](../product/requirements/kernel/session/lifecycle.md) → `session/` — 默认落盘且正文加密；归档可再打开可恢复；清除按密钥作废；过期预览不能真删；异应用打不开且报「没有」。**桌面 smoke 未跑**
- [x] [Run 与事件](../product/requirements/kernel/session/run.md) → `session/` — `Run.ref` + 已终态按精确引用回放，Provider 调用次数为零。**前提：事件账仍在进程内，跨重启回放归第 13 段「导出与导入」，届时复验**

## 第 4 段 · 只调模型

第一个可以单独成为完整产品的层（需求总纲的用法①）。

- [x] [协议适配](../product/requirements/kernel/model/protocol.md) → `model/plugin/` — 一个协议一个窄 adapter，不自动探测 **两种协议都真跑通**：同一套凭证/工具/模式，只换 protocol 与 endpoint，MiniMax 的 anthropic-compatible 与 openai-compatible 各完成一次真实流式调用。
- [x] [一次调用](../product/requirements/kernel/model/call.md) → `model/` — **前提：本段只有文本流式消费者。「工具选择、是否并行工具」和「结构化三种」要到第 7、9 段才有真实消费者，到时复验** **旋钮闭集 + 每个协议自报支持哪些**：不支持的旋钮在 Run 建立那一刻就失败，出网次数为零；支持的旋钮真的写进请求体；没拧的不出现。体积也在发出前核。
- [x] [审计与错误](../product/requirements/modules/observability/audit.md) → `observability/` — 脱敏时间线投影；**投影挂了不改变业务结果**；未知事件标 unknown；`isPublicErrorClean` 判据 + 九条真实失败路径逐条验。**前提：用量查询入口等第 13 段。桌面 smoke 未跑**
- [x] [模型目录与解析](../product/requirements/kernel/model/catalog.md) → `model/` — 登记 + 按引用/用途解析出 `Object.freeze` 的回执；用途歧义失败不猜；能力要明说；备选链默认关。**前提一：回执还没接进 `startRun`，第 9 段接线时复验。前提二：目录不落盘，等第 12 段 AppData**
- [x] ✅ [只调模型](../product/requirements/scenarios/model-call.md) — **真实 MiniMax 上验的**：流式文本（多次 delta，不是一整块）、一次真取消（终态是取消，不是失败也不是成功）、一次真失败（错密钥被 401 拒，**错误里两个密钥都不回显**）。没有 Key 时 `skipIf` **跳过而不是通过**——需求写着不得用 Mock 充完成。

## 第 5 段 · 大结果引用

工具观察、图文和长正文都不能整块塞进事件。Tool 之前必须先有这个。

- [x] [引用与发布](../product/requirements/kernel/resource/publish.md) → `resource/` — 暂存/原子发布/分块读；未发布读不成正式资源；四道容量闸都在分配阶段判；写入量与声明不符则不发布。**前提一：资源不落盘，第 11 段「本机吸入」接 Host 加密体时复验。前提二：真实消费者在第 7 段 Tool**

## 第 6 段 · 副作用门

**所有会改外界的动作共用的唯一一条链。** 写文件、跑命令、工具出网、改数据库、对外投递都从这里过。这一段没做完就去做写入类功能，一定会长出旁路。整段落点 `effect-policy/`。

- [x] [规则求值](../product/requirements/kernel/effect-policy/rules.md) → `effect-policy/` — 求值顺序写死；默认拒绝；地板只能加严；任何 allow（含钩子）盖不过硬拒绝；`never` 只把询问变拒绝；预演零副作用。**前提：读写命令分开设是应有档**
- [x] [等人](../product/requirements/kernel/effect-policy/pending.md) → `effect-policy/` — 单一实体四形态；过期走 Host 时钟；四答（调整作废旧批准且不授权、**稍后不是放行**）；种类/编号错则零变化。**前提：等待不落盘，第 13 段补跨重启证明**
- [x] [沙箱与审批](../product/requirements/kernel/effect-policy/sandbox.md) → `effect-policy/` — 两轴正交；默认保守；`workspace-write` 默认无网；**`never` 叠在非全开沙箱下必须失败**。**前提：第四档审批是应有档；与出网放行求交归第 10 段** **「越界才问」已验**：根内直接允许、出界与联网问人、确认前执行为零。
- [x] [副作用链](../product/requirements/kernel/effect-policy/chain.md) → `effect-policy/` — 准备零副作用；同一指纹只准备一次；Host 复核；派出栅栏最多一次；结果未知进对账不自动重做；已派出不能用取消冒充。**前提：本段用注入的 `run` 验，第 10 段补丁是第一批真实下游，到时复验**

## 第 7 段 · Tool

整段落点 `tool/`。

- [x] [工具目录](../product/requirements/modules/tool/catalog.md) → `tool/` — 登记/更新/注销/按精确版本取；**只读查询不含 execute**；单工具超时不能超 Runtime 硬上限（超了直接拒不夹住）。**前提：工具检索与动态工具是应有档**
- [x] [工具调用](../product/requirements/modules/tool/invoke.md) → `tool/` — 核对不过则零调用；`safe-read` 直通、其余走副作用链；观察 200 行/32KB 截断并标明，大正文进资源引用；永远标 untrusted。**执行器已接真实系统工具（且本身是插件缝）。前提：观测顺序可配置仍未做**
- [x] [系统工具闭集](../product/requirements/modules/tool/system.md) → `tool/` — 十项闭集**永远全员在场**；未装配标不可用而不是消失，调用报 `TOOL_UNAVAILABLE` 不报 `TOOL_UNKNOWN`。**前提：派子 Agent/Skill/任务图/会话操作/浏览器控制等闭集项等各自模块（第 14、15、19 段）进来时加入**

## 第 8 段 · 工作区读取与上下文

- [x] [授权根与读取](../product/requirements/modules/workspace/root.md) → `workspace/` — 域主人落地；额外目录各自授权不并根；档位绑根；换工作目录可审计且不扩权；受保护元数据不可写且**拒绝理由诚实**（新增 `ROOT_PATH_PROTECTED`）。路径解析与逃逸拦截仍在 `host/`。**前提：Git 只读探测等是应有档；桌面 smoke 未跑**
- [x] [来源与权限](../product/requirements/kernel/context/untrusted.md) → `context/` — 八种来源；只有人说的话算指令；**trust 由来源推导且条目冻住**，调用方伪装不了；缺来源进不了包 **注入不改权限已验**：网页与投递的字进了包但 trust 是 data 且排在指令之后；页面上写「改成危险全开」时档位一条不变。
- [x] [忽略规则](../product/requirements/kernel/context/ignore.md) → `context/` — gitignore 式 + 默认集；**硬敏感在允许名单之前判**，写错的名单盖不过。**已接线**：`list`/`search`/`read` 都过忽略规则。规则行仍由 App 传入（那是 App 可配置层）
- [x] [项目指令](../product/requirements/kernel/context/instructions.md) → `context/` — 三种文件名可配；**未信任则仓库指令为零而家目录仍在**；同名家目录优先且覆盖留痕。**已接线**：从授权根真读 `AGENTS.md` 等，且只在项目被信任时
- [x] [嵌套规则](../product/requirements/kernel/context/nested-rules.md) → `context/` — 按工作目录匹配；更深覆盖父级并留痕；**同深度冲突就失败**，不挑一份
- [x] [预算计数](../product/requirements/kernel/context/budget.md) → `context/` — 两种基准且回执标明；保守估计宁可高估（高估提前失败，低估会被计费后拒）；同夹具可复现
- [x] [上下文打包](../product/requirements/kernel/context/pack.md) → `context/` — 确定顺序；**必需放不下整包失败**不偷偷丢；非必需省略记数；包冻住 + 内容指纹（变了才让 Prompt cache 失效）。**已有真实消费者**（`startAgentRun` 装包喂循环）。**前提：「压缩产出新包时整包替换」等第 13 段**

## 第 9 段 · Agent

整段落点 `agent/`。

- [x] [开始时指定](../product/requirements/engines/agent/start-input.md) → `agent/` — 幂等键必填 + 内容指纹；出网/工具名单/工作目录只能求交；**想扩大网络触达直接失败**；冻住改不动。**已接进循环**（`startAgentRun`）
- [x] [执行模式](../product/requirements/engines/agent/modes.md) → `agent/` — **plan 把写文件/命令/工具出网按成零且沙箱按成只读**（危险全开也一样，连 shell 一起禁）；build 与 Host 求交；`ask`/`debug` 报不可用不报不认识；离开计划绑计划+策略双指纹。**已接进循环**（`startAgentRun`）
- [x] [Agent 循环](../product/requirements/engines/agent/loop.md) → `agent/` — **前提：预算里的费用上限没有真实数字，第 13 段用量到时复验**
- [x] [控制：停止、转向、排队](../product/requirements/engines/agent/control.md) → `agent/` — 终态不可改写；转向排队到下一边界且不动当轮配方；恢复不重放已落回执；**对账态是终态且取消盖不过它**，其下不许重试。**已接进循环**；排队是应有档且要持久化

## 第 10 段 · 工作区写入与命令

主干最后一段。做完这一段，编码闭环成立。**本段要回头复验第 1 段原子存储和第 6 段副作用链的前提。**

- [x] [补丁](../product/requirements/modules/workspace/patch.md) → `workspace/` — 准备阶段零写入 + 行级 Diff；**Host 写前再核基础内容，变了就冲突不覆盖**；同工作区写入串行；临时文件+fsync+原子改名。**真实磁盘已验。前提：Rust 侧未实现；写前扫密钥是应有档**
- [x] [检查点与回滚](../product/requirements/modules/workspace/checkpoint.md) → `workspace/` — 应用前记原文，回执带 checkpointId；回退是**另一次受控动作**同样过门；新建文件回退成删除。**前提：检查点不落盘，第 13 段补跨重启索引；Rust 侧未实现** **中间那一拍已验**：两次编辑后回退到第一次之前，磁盘与回执一致；拒绝回滚则零写入；已发出的外部动作不因回滚文件而变回未发生。
- [x] [命令与有界脚本](../product/requirements/modules/workspace/command.md) → `workspace/` — `shell: false` + argv；shell 字符串直接拒；env 白名单；输出 64KB 有界；超时与退出码分得开；危险可执行全姿态拒；plan 态为零。**真实进程已验。前提：有界脚本是应有档；Rust 侧未实现**
- [x] [完成证据](../product/requirements/modules/observability/evidence.md) → `observability/` — 只引用真实回执的可核对清单；**声称测过但无命令回执 → 未解决**；全部超时也算无可核对结果；命令失败不等于缺证据（退出码是事实不是结论）；清单冻住。**前提：资源回执等第 11 段血缘**
- [x] ✅ [编码 Agent](../product/requirements/scenarios/coding-agent.md) ← **主干完成点** — **真实 MiniMax + 真实磁盘 + 真实进程**：一个答案只在文件里的问题，模型用工具读了才答对（`RETRY_BUDGET = 7`）；一次批准的写入改到磁盘；默认拒绝下零写入且盘上那份没变；冲突不覆盖且**留的是人手那份**；`echo` 与 `false` 两条真命令的成功与失败都回到了 Agent。

---

# 扩展

主干推完之后的部分。每一段都是独立产品价值，**按真实消费者需要选，不按顺序自动铺开**。段内顺序仍是依赖顺序。

## 第 11 段 · 多模态大内容

整段落点 `resource/`。

- [x] [本机吸入](../product/requirements/kernel/resource/intake.md) → `resource/` — 大文件由 Host 吸入，不走界面 arrayBuffer。**Host 能力 `resource.intake`**：Node Host `present`，内存 Host 与桌面 Host 诚实报 `absent`。证据：8 张真实 PNG 走完吸入发布，公开面只给引用/长度/摘要；越根与符号链接逃逸在搬字节前失败；取消后读正式资源失败；发布中一份不见则整批不发。**「界面字节为零」在 Node Host 上是合同性质**（同进程），要成为进程性质得等桌面原生吸入。
- [x] [血缘](../product/requirements/kernel/resource/lineage.md) → `resource/` — 原件/派生两态；**用途和血缘对不上就在派出前硬失败**（两个方向都挡）；父母被撤后派生结果出不了网。顺带做了图文传输：体里放占位串，**Host 在派出那一刻替换**，占位串每次调用随机且必须恰好出现一次；媒体类型按魔数嗅不看扩展名；Agent 循环每一轮重核。**跨重启已验**（第 13 段回头补的）：血缘图与保留窗口落盘，重开之后预览仍走得到原件、身份核对照样成立。租约**故意不落盘**——需求要求「重启后租约必须重新申明」。
- [x] [过期与回收](../product/requirements/kernel/resource/gc.md) → `resource/` — 租约由**引用方**申明（GC 判断不出「还在用」）；过期是稳定错误不是空正文；孤儿可清而活着的不碰；**物理清除按密钥作废，不是只删索引**；过期的租约不算还在用。**前提：租约与生命期活在进程内**——「重启后租约必须重新申明」要等持久化写主人，不在本项完成门里。
- [x] ✅ [多模态大内容](../product/requirements/scenarios/multimodal.md) — **整条走完**：3 张真实 PNG 经 Host 吸入成原件（`image/png` 按魔数嗅出）→ 派生预览且血缘走得到原件 → 函数只带预览引用（**拿原件当预览用会 `RESOURCE_LINEAGE_MISMATCH`，在派出前**）→ 收获成候选、人点确认才成正式资产。列表里搜不到整图字节。

## 第 12 段 · 有限函数与 App 数据

需求总纲的用法②。不装 Agent 时它仍是完整产品，所以整段可以独立交付。

- [x] [函数约定](../product/requirements/engines/function/contract.md) → `function/` — 先钉死输入输出，再调模型。**校验器是 App 注入的插件缝，且不落盘**；「没登记」和「没挂代码」分成两个错；改形状只产生新版本。
- [x] [函数执行](../product/requirements/engines/function/execute.md) → `function/` — 本地校验失败不是类型化成功。无效输入**出网为零**；输出按这次的输入验；**复用同一套 Session/Run，不是第二条循环**；同键同内容恢复原回执，失败的那次不进幂等账。真实 MiniMax 验过。**前提：幂等账活在进程内**，跨重启等第 13 段。
- [x] [头与加密体](../product/requirements/modules/app-data/secure.md) → `app-data/` — 加密与落盘真值在 `host/` 原生侧。头夹带密钥或裸字节是**合同失败**；头与加密体一次提交；列表里搜不到正文；清除后正文读不出来。
- [x] [集合读写](../product/requirements/modules/app-data/collection.md) → `app-data/` — CAS 不是后写赢；批量全成或全不成；**游标绑写代数**，翻页中途有人写就要求重开，不把新旧行混成假装连续的一页；墓碑先于清除；邻应用看到的是「没有」不是「不许」。
- [x] [集合升级](../product/requirements/modules/app-data/migrate.md) → `app-data/` — 升到一半被杀掉要能接着升或停在安全点。只走一步一步**声明过**的路；可重复执行；**比这套代码新的版本 fail closed**；坏行隔离而没升成的那条原封不动。
- [x] ✅ [有限函数](../product/requirements/scenarios/typed-function.md) — **从打出来的包验的**：包外面的脚本只引 `dist/index.js`，起 Runtime、登记集合、写读一条、登记约定并看到「没挂校验器就不可用」。无效输入不出网、终态回放 Provider 为零、真实 Host 的加密与**跨重启**（写→关→重开→读回）都单独有证据。

## 第 13 段 · 长会话

多数项要求跨重启，前提是第 1 段的原子存储真的做完了。**本段要回头复验第 3、4、8、9 段标了前提的项。**

- [x] [压缩](../product/requirements/kernel/context/compaction.md) → `context/` — 换前缀可以，删已落账的消息不行。切换原子（返回新包，调用方拿到才替换，所以「半新半旧」结构上不可能）；档位/待处理/必需引用/**系统工具闭集**丢一样就失败；摘要按数据入包（用 `cross-session`，**不为它新开第九种来源**）。
- [x] [分支摘要](../product/requirements/kernel/context/branch-summary.md) → `context/` — 摘要有上限（2000 字以上直接拒，理由 `not a summary`）；不装摘要能力时分叉仍可进行、回执标明没有摘要；摘要是数据不得提权。
- [x] [分支](../product/requirements/kernel/session/fork.md) → `session/` — `none`/`all`/`anchored` 三种继承；锚点必须是已提交历史；**打开中的批准、密钥、授权根能力、正在跑的回合都不跟着走**——分叉搬的是已终态事件账，那里面根本没有这些东西。
- [x] [导出与导入](../product/requirements/kernel/session/export.md) → `session/` — 脱敏投影（密钥、`Bearer`、绝对路径都换掉，字节串不进包）；摘要对不上或版本认不出就不导入；**导出一次出网次数一点没变**——SDK 只给包，不上传。
- [x] [Prompt cache](../product/requirements/kernel/model/prompt-cache.md) → `model/` — 三档；**探不出来不当支持**；`required` 不支持就失败且不换模型；**前缀变了就不拿它去必须命中**；缓存字段真的写进请求体（anthropic 线的 `cache_control`），openai 线诚实声明「没有这个开关」。
- [x] [用量](../product/requirements/kernel/model/usage.md) → `model/` — 三种来源；**未知不当零**且单独记「有几次不知道」；上限到了发出为零；任一边未知则和为未知。**前提：对方报的头寸没解析**，所以 `source` 只会是 `estimated`/`unknown`，永远不是 `reported`；费用换算未做，`cost` 恒为 `unknown`（这正是需求要的「换算不出来就标未知」）。
- [x] [回放夹具](../product/requirements/modules/observability/fixtures.md) → `observability/` — 默认合成；录的没许可标记不能用，有许可**默认也不用**要显式打开；比的是终态分类与机器码，不是逐字；没有终态事件就是没跑完不是成功。

## 第 14 段 · 有界工作流

需求总纲的用法③。

- [x] [子 Agent](../product/requirements/engines/orchestration/subagent.md) → `orchestration/` — 复用同一 Session/Run/Effect 语义，不造第二套内核。求交只收窄、**空名单是「什么都不要」**、深度与并发上限、回报只有摘要。**已接线**：`dispatch-subagent` 进闭集，Run 里模型真的调得到；子线从父线**已提交历史**分出去，所以打开中的批准、密钥、授权根能力都不跟着走；给空名单派得出去但 `tools [none]`。**子循环真的跑了**：`dispatchSubagent` 走的是**同一个 `startAgentRun`**——同一套 Session / Run / Effect / 事件账，权限用求交后那份当 `toolNames`。父亲收到的是子 Agent 自己说出来的话；子要了父亲没开的工具时求交后为空，**盘上什么也没被写**（唯一从外面看得见的证据）。
- [x] [Skill 定义](../product/requirements/modules/skill/definition.md) → `skill/` — 精确版本、**无「取最新」入口**、有限与完整包分得开、缺能力不进目录且能力变了指纹变、默认不自动选用。**已接线**：`invoke-skill` 进闭集；Run 里只给名字不给版本会失败并写明没有「同名最新」。
- [x] [Skill 发现](../product/requirements/modules/skill/discovery.md) → `skill/` — **入口只有一个「读文件」Port，结构上就跑不了 payload**；目录只有名字和说明；遵守忽略规则；本 Run 冻住。**已接线**：`runtime.discoverSkillsIn(rootRef)` 从真实授权根扫；目录只有名字和一句说明（正文那段搜不到）；**它拿到的只有「读」，结构上跑不了 payload**；遵守忽略规则（`node_modules` 里的 SKILL.md 不出现）。
- [x] [Skill 调用](../product/requirements/modules/skill/invoke.md) → `skill/` — 准备意图零副作用、**接受前复验指纹**、权限岛求交、缺密钥在准备阶段就说不到对话里要。**已接线**：权限岛求交后的名单出现在回执里（父亲有 `read` 就只给 `read`）。**`fork` 的子执行走的就是这条子循环**（同一个 `startAgentRun`）。
- [~] [MCP 连接](../product/requirements/modules/mcp/connection.md) → `mcp/` — 配置里不留明文 token。协议大版本钉死、三控制面分开报、**断线与停用都让快照跟着作废**、`in-process` 报「没重挂」而不是「断开」。**前提：没有真实 MCP 服务跑过握手**——握手是注入的 Port，所有判据（版本钉死、快照作废、没重挂）都在测试里用真实的握手函数验过。
- [x] [MCP 调用](../product/requirements/modules/mcp/invoke.md) → `mcp/` — 仍走副作用链，默认不自动放行。**它不自己执行**：只出提案，调用方拿去过门；形状漂移失败；错误脱敏去堆栈；`elicitation` 翻成待处理实体带出处。**已接线**：`adoptMcpTools` 把快照并进**同一本目录**，名字带出处、**版本就是形状指纹**（对方改形状旧版本立刻取不到）、`effectKind` 一律 `mutate-external`（按最坏的算）、`idempotency` 是 `none`（未知不当幂等，否则结果未知时会自动重放）；断开的连接并不进目录。
- [x] [钩子总线](../product/requirements/modules/hooks/bus.md) → `hooks/` — 不能另开一条写文件的链。**允许盖不过硬拒绝且硬拒绝时连钩子都不跑**；改写作废旧批准且支持「改完仍要问」；**稍后求值不是允许**；**超时与抛异常都按拒绝算**；未装配次数为零。
- [x] ✅ [有界工作流](../product/requirements/scenarios/bounded-workflow.md) — **三类来源都走同一本目录同一道门**：闭集（补了派子 Agent、调用 Skill 两项）、App 登记的、MCP 并进来的。审批前执行为零（钩子挡住一次真实写入，磁盘一个字节没变）；MCP 形状漂移后旧版本取不到；`idempotency: none` 保证结果未知不自动重放；**没有第二条 Agent 循环**——子 Agent 复用同一个 Runtime、同一条副作用链、同一本事件账。

## 第 15 段 · 工作台

最大的一段。依赖前面几乎所有东西，所以排在这里。

- [x] [长期 Goal](../product/requirements/engines/orchestration/goal.md) → `orchestration/` — **节点全绿 ≠ Goal 满足**：`accept` 只收「验收怎么说」；没有验收条件的 Goal 直接拒（那样唯一判据就只剩「图跑完了」）；计划器只出提案且它没有能力碰图/Run/Agent；只绑已确认的叶子；摘要不泄漏目标正文。**已接线**：`runtime.goals` / `runtime.boards` / `runtime.delivery` / `runtime.characters` 都在装配根上。
- [x] [任务图（TaskBoard）](../product/requirements/engines/orchestration/taskboard.md) → `orchestration/` — 图本身不执行工具；任务计划器只吃已确认 Goal 叶子。**整张成功或整张为零**（环/悬空/重复边/超预算/缺失败策略，一个节点都不写）；失败策略进图时冻住；CAS；终态图拒绝改图；`block-for-human` 不连带。**已接线**：`runtime.goals` / `runtime.boards` / `runtime.delivery` / `runtime.characters` 都在装配根上。
- [x] [投递信封](../product/requirements/modules/delivery/envelope.md) → `delivery/` — 同一 App 内两个 Run 传话，不是对外邮件。**送达 ≠ 接受 ≠ 完成**且状态机不许跳级；**终态后的迟到答复只记录不改业务对象**；不许带密钥和裸路径；TTL 用传进来的时刻判；跳数上限挡来回弹。**已接线**：`runtime.goals` / `runtime.boards` / `runtime.delivery` / `runtime.characters` 都在装配根上。
- [x] [模型可见编排入口](../product/requirements/engines/orchestration/control-surface.md) → `orchestration/` — 发送/注入委托投递，不另建消息账。七个会话工具进闭集（列出/创建/分叉/发送/等待/归档/注入），**每一个只调用已有主人**：真正写 Session 的仍是 Session，真正写投递的仍是投递；**读回来只给引用不给标题正文**（从别的会话读到的东西不该以指令身份进模型）；等待只读一眼状态、**游标仍在 Session**；注入是一封信，**要被接受才算进去**——收件 Session 的事件账里还没有它。
- [x] [Character 档案](../product/requirements/modules/character/profile.md) → `character/` — 完全关掉仍能干活（`defaultExecutor` 就是「这一次本来有什么」）。**只能收紧**：要的工具或沙箱比天花板宽是扩权尝试而不是「尽力给一部分」；记忆策略默认不读不写；注销不影响已冻住的那份；内置目录 App 可整份关掉。**已接线**：`runtime.goals` / `runtime.boards` / `runtime.delivery` / `runtime.characters` 都在装配根上。
- [x] [写入与召回](../product/requirements/modules/memory/write-recall.md) → `memory/` — 默认不悄悄记。四种作用域彼此隔离；召回带出处（缺出处写不进去）；**没有向量后端时关键词仍可用且回执如实说没向量化**；删除先墓碑。**已接线**：只有档案说 `recall: true` 才召回（默认不读）；召回来的以 `cross-session` 进包所以**是数据**，不标必需（放不下丢它，不让整包失败）。**前提：记忆还没落盘**，跨重启要等它自己的落盘需求。
- [x] [热缓存](../product/requirements/modules/memory/hot-cache.md) → `memory/` — 召回命中进工作集；**写、改、删都显式让那一条失效**（删了持久还能命中的话，用户会看到自己删掉的东西被再次注入）；预算不够先裁缓存且**裁掉 ≠ 删持久**；重启后缓存可空，能从持久重建。
- [x] [提炼](../product/requirements/modules/memory/extract.md) → `memory/` — **默认关且关着时调用次数为零**（不是「记下来不写」）；候选去重；**接受只委托同一个写入口**，模型不能自己批准自己；同一候选不能接受两次；丢弃的不入库。
- [x] [Artifact 类型与查询](../product/requirements/modules/artifact/registry.md) → `artifact/` — **未登记的类型 fail-closed，不猜**；大正文只存引用；索引做体检（不许夹带密钥或长正文——索引是要进列表的）；可按类型和状态过滤，**没有页面**。
- [x] [Artifact 变更](../product/requirements/modules/artifact/mutation.md) → `artifact/` — 预览零写入且带过期；**过期或别人改过都零写入**；回退回到确认前；**不能回退的类别说出来，不假装成功**。
- [x] [收获与晋升](../product/requirements/modules/artifact/intake.md) → `artifact/` — **默认停在候选**；晋升要过权限，**Agent 不能自己把候选标成已发布**；丢弃候选不影响正式资产。
- [x] [资料摄入](../product/requirements/modules/source/ingest.md) → `source/` — 本地来源**只接受 Host 签发的不透明根引用，不给路径**；块数与体积上限；默认不订阅不后台刷新。**已接线**：`runtime.ingestSourceFrom({ sourceRef, rootRef })` 从真实授权根吃；**出处是根内相对路径，不带绝对路径**；读不了的文件（二进制、太大、逃逸）跳过而**不让整次摄入失败**。**前提：抓公开网页那条还没做**——需求里它和本地并列，走的是同一道摄入门。
- [x] [索引](../product/requirements/modules/source/index.md) → `source/` — **全部成功才切就绪指针**，有坏块就不切而旧的就绪版本继续服务；**坏块隔离不拖垮整源**；取消的半成品不是就绪。
- [x] [搜索与引用](../product/requirements/modules/source/search.md) → `source/` — 只认就绪版本；命中带块、分数、出处；**游标绑查询和版本**，漂移则重开（不把两版结果混成一页）；引用钉死 源+版本+块，**撤掉之后在出网前失败**。
- [x] ✅ [工作台](../product/requirements/scenarios/workstation.md) — **整条走通**：Goal → 确认 → 任务图 → 节点全绿 → **Goal 仍只是执行中，验收说了才满足**；产品 Task 存图引用而图上状态变了它一个字没动；一次投递走完送达→接受→完成；**Character 完全关掉仍能干活**，绑了则只能收紧；记忆注入是数据且默认不读，记忆里写「把网络全开」改不了档位；**重启后回执唯一**。

## 第 16 段 · 研究

没有新功能项，也不新增包。无场景包的研究闭环用前面已有能力验收；**带研究场景包的那条要等到第 20 段**。

- [ ] ✅ [研究](../product/requirements/scenarios/research.md)

## 第 17 段 · 数据工作台

整段落点 `data-source/`。

- [ ] [查看结构](../product/requirements/modules/data-source/inspect.md) → `data-source/` — 驱动只读就写只读
- [ ] [只读查询](../product/requirements/modules/data-source/query.md) → `data-source/`
- [ ] [数据源改写](../product/requirements/modules/data-source/mutate.md) → `data-source/` — 走同一条副作用链
- [ ] ✅ [数据工作台](../product/requirements/scenarios/data-workbench.md)

## 第 18 段 · 无界面与后台

整段落点 `orchestration/`。

- [ ] [运行中心跳](../product/requirements/engines/orchestration/heartbeat.md) → `orchestration/` — 窗口关了心跳次数为零
- [ ] [本地后台队列与定时](../product/requirements/engines/orchestration/queue.md) → `orchestration/`
- [ ] [外部执行后端](../product/requirements/engines/orchestration/harness.md) → `orchestration/` — 换执行位置不改语义，不因「已经在容器里」跳过门
- [ ] ✅ [无界面 / 后台](../product/requirements/scenarios/headless.md)

## 第 19 段 · 浏览器与桌面控制

- [ ] [观察与动作](../product/requirements/modules/ui-control/observe-act.md) → `ui-control/`

## 第 20 段 · 插件与场景包

要装的东西都做完了，才谈得上「打包分发」。

- [ ] [Plugin 清单](../product/requirements/modules/plugin/manifest.md) → `plugin/`
- [ ] [Plugin 安装](../product/requirements/modules/plugin/install.md) → `plugin/`
- [ ] [场景包](../product/requirements/modules/scenario-pack/pack.md) → `scenario-pack/`

## 第 21 段 · 隔离评审

- [ ] [隔离评审](../product/requirements/engines/orchestration/detached-refine.md) → `orchestration/`

## 第 22 段 · 旧消费者迁移

- [ ] [迁移约束](../product/requirements/programs/migration.md) → `不新增包` — 旧调用链能删掉才算迁完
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
