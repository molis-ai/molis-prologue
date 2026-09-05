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

**主链跑得通**——六个里程碑在真实 Provider、真实磁盘、真实进程上验过。但**队列上的勾按严判据重算过了**。

这一轮按 [`docs/function-reivew`](../function-reivew/) 对照补进 42 项（主干 10、扩展 32），并把 50 项从 `[x]` 退回 `[~]`。现在：**主干 49 项，`[x]` 9 项、`[~]` 30 项、未开工 10 项。**

判据改严了，写在这里免得下次又松回去：

> **分册的「还缺什么」里只要有一条 `必须`，这一项就不算完成。**

以前用的是「缺口只有推翻了当初那道完成门才算数」。那条太松——**那些门是范围小的时候写的,一道没覆盖到别人已有能力的门,是门写得不够,不是我们做到了**。目标是最好的 harness、别人有的我们都得有,就不能拿弱门盖章。

`[~]` 不是「坏了」。它的定义本来就是「有验证级实现,或前提已被推翻,需要重新验收」——主链照常跑,但按分册**现在**这份完成门,这一项还差东西。`code-completeness.md` 早就写过这个差距：内存库当完成、闭集有名无执行器、传输和桌面全链路没接上。

「主干没推完，不要开扩展段」**按依赖读，不按段号读**：§6.10 是「从上往下找第一个没完成的」，补进来的每一项都在依赖上该在的段里。落点判断、退回名单、以及**为什么 git 一类的编码能力不进横向模块**，见 [`placement.md`](../function-reivew/placement.md)。

## 第 1 段 · Host 地基

电脑上的真值。全部功能都压在这一段上，缺一项后面都是假的。整段落点 `host/`，原生侧在 `crates/`。

- [x] [Host 握手](../product/requirements/modules/host/handshake.md) → `host/` — 能力四态诚实声明；协议 major 对不上或缺 App 要的能力则创建失败且后续命令为零。**桌面命令层已验**（真实 Tauri 插件 + ACL）
- [x] [时间](../product/requirements/modules/host/clock.md) → `host/` — 真实单调钟 + `readClock` Port + 虚拟钟可拨快；「拨快使等待过期」由第 6 段真验；「领域不直取系统时钟」由守护测试守住。**桌面命令层已验**
- [x] [密钥库](../product/requirements/modules/host/secrets.md) → `host/` — 只进不出；一次性许可用过即废、过期作废；状态五态；写入串行。**桌面命令层已验**（回执里无明文）。**三条缺口已补齐**：① **按引用替换与毁钥删除**：CAS 版本对不上则一个字节都不换；销毁要 Host 明说 `destroyed`。顺带修掉一个真 bug——原来「空字节清除」是**空操作**：它 mint 一个新引用、删一个不存在的 id、回 `missing`，**原来那把钥匙一点没动**，而测试只断言返回值所以一直假绿；发号器按 `size` 算，删一把之后新 id 会盖掉活着的那把。② **刷新单飞**：JS 侧读—校验—写中间没有 await，单线程下结构上就不会交错；我先加的排队器经变异测试证明**删掉测试照样绿**，按 §6.1 删了，真正的锁在 Rust 那侧。③ **敏感正文未发布台**：暂存**落盘即密文、每份一把密钥**，销毁先废密钥再删文件，撤销与回收都真的去销毁。证据：`host-secrets*.test.ts` 17 条 + `resource-intake.live.test.ts` 10 条，**关键四条各做过变异测试**（去掉 CAS、飞行中回表查、不加密、revoke 不销毁，都能让对应那条变红）。
- [x] [网络放行](../product/requirements/modules/host/network.md) → `host/` — 默认拒绝；通道分类；地址闸拒私网/明文/回环；**关掉自动重定向改手动每跳复核 + 核密钥来源**。**web 通道已验**：只放行 model 时同一地址走 web 被拒、走 model 过闸。**缺口已补：出网前把地址解析一遍，逐个核**——名字是公网、A 记录指进 `169.254.169.254` 这种挡得住；多个地址有一个在私网就整次拒，不挑一个公网的连；解析失败与空清单都是明确拒绝；每一跳重定向都重新解析。解析器做成可换接线，所以这条判据不随环境时绿时红。**踩到并记下一条**：`198.18.0.0/15` 故意不拒——常见 VPN 拿它当 fake-IP 段，加上去会让本机 `api.minimaxi.com` 解析成 `198.18.0.58` 而**所有真实 Provider 调用当场全挂**。**前提：`web` 通道尚无出网路径，网页抓取真的进来时复验；DNS 重绑定（连接那一刻再解析）仍随真 OS 隔离一起做**（桌面证据见 [桌面证据这一笔](#桌面证据)）
- [x] [原子存储](../product/requirements/modules/host/storage.md) → `host/` — CAS 冲突不覆盖；AES-256-GCM 加密体，加密不可用则失败不降级明文；先墓碑后清除；寻址只给 kind+id，App 拿不到路径；磁盘满稳定错误。真实磁盘 + 跨实例解密已验。**磁盘满已在真实 ram disk 上验**。**缺口已补：原子批量提交**——原来 Node 侧是**逐条写、没有回滚**，第三条写失败就留下半张表，而合同上写着「要么全成要么全不成」；桌面侧则明确报不支持（诚实但不够用）。现在两侧同一语义：先记原样再逐条写，中途失败按原样放回去。**判据在真实 ram disk 上验**——盘一开始就满的话第一条就写不下、回滚那条路走不到，所以要留出刚好够第一条不够第二条的空间。JS 与 Rust 两侧**各做过变异测试**（去掉回滚都会留下 `CHANGED` 那条，测试变红）。**前提一：追加与租约无必须档消费者，第 13 段补。前提二：桌面证据另记（见文末「桌面证据」），钥匙串那一支要桌面环境**
- [x] [沙箱落地](../product/requirements/modules/host/sandbox.md) → `host/` — 能力诚实报 `absent`；读取「打开一次只认句柄」堵住「校验之后再换」；**桌面 Host 真实挡住越根已验**。**缺口已补：档位落到 Host，每次执行前再核**——原来沙箱档**只活在 JS 里**，「已隔离」就是 JavaScript 自己宣布的，而需求明写这一条不成立。现在 `declareSandbox` 把档位落到 Host（和出网放行同一路子，收紧不是授权），默认最严，Host 在每一次写和跑命令前再核。判据是**绕开 JS 整条策略链直接打 Host 入口**，它仍然拒且盘上零改动；变异测试（去掉复核）会让两条变红。**前提一：中间目录换名竞赛要逐段 `openat`，随真 OS 隔离一起做（不在完成门内）。前提二：沙箱内点名扩权是 `应有`，等策略侧等待实体接进来**

## 第 2 段 · Runtime 内核

把 Host 能力装配成一个可用的执行入口。

- [x] [创建与关闭](../product/requirements/kernel/runtime/bootstrap.md) → `composition/ + runtime/` — 创建时出网与工具为零；关闭回执分「已取消」与「需对账」，封口后派出为零。**前提：干净安装未验，第 5 段收口时补；结构升级栅栏等第 12 段** **JS 侧已在真实 Tauri Host 上完成握手**：FlyLeaf 的桌面窗口（真实 webview 进程、已签名）起得来并渲染出外壳——App 只在 `createRuntime()` 落地之后才渲染，而那一步就是握手。这条之前留 `[~]` 的理由是「本仓没有 webview 进程」，消费 App 补上了。**补的时候撞出一个真 bug**：寻址片段的字符集两边不一致（JS 收 `~`，Rust 不收），而 Runtime 的按身份隔离视图拼的正是 `<appId>~<kind>`——于是桌面上每一次存储调用都失败，窗口只剩一屏「RUNTIME DID NOT START」。`cargo build`、`tsc` 和全部 JS 测试当时都是绿的。见 `host-storage.md`。
- [x] [能力装配](../product/requirements/kernel/runtime/composition.md) → `composition/` — 三个预设（默认 `model-only`）；未装配域入口不可用；五个硬边界不可关且在握手前就核。**缺口已补：九槽解析 + 按模块装配回执 + 运行默认**——原来只有四个布尔域，答的是「这个域能不能用」，答不了「这一槽由谁实现、哪个版本」。现在按闭集槽名解析成 ready / disabled / unavailable 三态，和 Host 能力求交，**回退只顶一次**（回退自己也得 ready），硬边界当槽名传进来创建就失败，结果冻住并带指纹。运行默认（并发上限、子任务模型与推理力度、打断说明）保守且可覆盖——**是 Runtime 的默认，不是 Character 的人格**。证据：`runtime-slots.test.ts` 12 条。**前提：只剩 `guardrail` 一槽照实报 `unavailable`（确实没做）；其余八槽已声明，且 `disabled` / `unavailable` 现在真的拦得住调用**，各自的实现在后面段里
- [x] [能力是否可用](../product/requirements/kernel/runtime/capability.md) → `runtime/` — 请求 vs 实际都进回执；调用前核对，不可用则零副作用；随机源改走 Port 且有守护测试。**桌面证据另记（见文末「桌面证据」）**
- [x] [应用身份与幂等](../product/requirements/kernel/runtime/identity.md) → `runtime/` — 身份只由握手派生；`ScopedStorage` 按身份隔离，越权报「没有」不报「不许」；幂等碰撞范围 = 身份 × 命令 × 键，跨重启有效。**桌面证据另记（见文末「桌面证据」）**

## 第 3 段 · Session 与 Run

Run 是一切执行的载体：模型调用、有限函数、Agent、副作用都挂在同一种 Run 上。**必须在模型调用之前做**，否则会长出第二套账。整段落点 `session/`。

- [x] [Session 生命周期](../product/requirements/kernel/session/lifecycle.md) → `session/` — 默认落盘且正文加密；归档可再打开可恢复；清除按密钥作废；过期预览不能真删；异应用打不开且报「没有」。**三条缺口已补**：① **跨重启目录**——分页列出本应用的 Session，只给引用/状态/Run 数（**没有标题也没有正文**）；**墓碑的不列**，判据是 `tombstoned` 而不是 metadata 里的 state（清除做到一半会留下内容已作废的记录，按 state 判它照样被列出来）。② **清除预览**补上资源份数和是否毁钥——只有 Run 数说不全「这一下会毁掉多少」。③ **注入真的进对方会话**——原来 `session-inject` 只是把信放进投递箱，收件 Session 的下一轮里从来没有它。现在接受才进、拒绝零注入、经目标 Session 自己的写入口、进的是上下文不是历史、**而且必须落盘**（放闭包里的话别人 `open` 出来是另一个实例，等于「接受了但没进去」）。证据：`session-lifecycle.live.test.ts` 10 条 + `session-inject.test.ts` 5 条，关键三条各做过变异测试
- [x] [Run 与事件](../product/requirements/kernel/session/run.md) → `session/` — `Run.ref` + 已终态按精确引用回放，Provider 调用次数为零。**前提：事件账仍在进程内，跨重启回放归第 13 段「导出与导入」，届时复验**

## 第 4 段 · 只调模型

第一个可以单独成为完整产品的层（需求总纲的用法①）。

- [x] [协议适配](../product/requirements/kernel/model/protocol.md) → `model/plugin/` — 一个协议一个窄 adapter，不自动探测。**两种协议都真跑通**：同一套凭证/工具/模式，只换 protocol 与 endpoint，MiniMax 的两条线各完成一次真实流式调用。**缺口已补：流事件形状两条线对齐**——推理走 `reasoning-delta`（**没有推理就是没有**，不拼进正文）；认不出的帧发 `unknown` 且元数据有界（不当成功也不默默扔掉），认识的控制帧无声吞掉；终态带停止原因，对方没报就是 `unknown` 而**不默认成 end**；**拒答与内容过滤是 `failed`**（`MODEL_REFUSED`），发成完成等于让调用方以为拿到了答案。写的时候撞到一个真 bug：**一帧可以同时带内容和 `finish_reason`**，发完 text-delta 就 return 会永远读不到那个 `content_filter`——停止原因改成无条件先记。证据：`model-stream-shape.test.ts` 8 条，拒答与 unknown 两条各做过变异测试。**前提：`providerExecuted` 已进 `ToolCall` 形状，循环认它要等第 9 段**
- [x] [一次调用](../product/requirements/kernel/model/call.md) → `model/` — **旋钮闭集 + 每个协议自报支持哪些**：不支持的旋钮在 Run 建立那一刻就失败，出网次数为零；支持的真写进请求体；没拧的不出现。体积也在发出前核。**缺口已补**：① **连接与空闲分开计时**——总超时两头都判错（长回答被误杀、等人时表还在走）；空闲表每收到一块就重置，判据用真实本机服务验（一个吐一帧就卡住、一个慢但一直说话）。② **中途换模型**——落法在事件层：推理走 `reasoning-delta`，**永远不进「这一轮说了什么」那段正文**；正文会作为历史回下一轮，推理进了历史，换协议续跑时就会被当成对方的原生推理送回去。顺带修掉一个真缺口：**Agent 循环的转发器只认三种事件**，我新加的推理与未知帧在循环那条路上被静默丢掉了——同一协议在单次调用和循环两条路上说的话不一样。证据：`model-timeout.live.test.ts` 2 条 + `agent-reasoning.test.ts` 1 条，均做过变异测试。**前提：图片先转描述再进编码模型是 `应有`**
- [x] [审计与错误](../product/requirements/modules/observability/audit.md) → `observability/` — 脱敏时间线投影；**投影挂了不改变业务结果**；未知事件标 unknown；`isPublicErrorClean` 判据 + 九条真实失败路径逐条验。**前提：用量查询入口等第 13 段**（桌面证据见 [桌面证据这一笔](#桌面证据)）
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
- [x] [等人](../product/requirements/kernel/effect-policy/pending.md) → `effect-policy/` — 单一实体四形态；过期走 Host 时钟；四答（调整作废旧批准且不授权、**稍后不是放行**）；种类/编号错则零变化。已跨重启：等待账落在 Host 存储上，换一个 Runtime 读得回来；结束的不读回来，过期仍走 Host 时钟。循环真的停在等待上（发 `awaiting-approval` 然后停住，答完从下一个模型边界继续）；打开中的等待跨重启还在、结束的不读回来、过期仍走 Host 时钟；逃出沙箱一律再问，站着的批准盖不过它；`questionnaire` 一组有界题目仍是同一个等待实体
- [x] [沙箱与审批](../product/requirements/kernel/effect-policy/sandbox.md) → `effect-policy/` — 两轴正交；默认保守；`workspace-write` 默认无网；**`never` 叠在非全开沙箱下必须失败**。**前提：第四档审批是应有档；与出网放行求交归第 10 段** **「越界才问」已验**：根内直接允许、出界与联网问人、确认前执行为零。。姿态命名预设：Strict / Auto / Dangerous 三个名字**只展开成已有那几档**，不另建计算器；名字是起点不是天花板（显式姿态与权限模式盖得过它）；危险档展开成「自动允许 + 空名单」，不给空白通行证
- [x] [副作用链](../product/requirements/kernel/effect-policy/chain.md) → `effect-policy/` — 准备零副作用；同一指纹只准备一次；Host 复核；派出栅栏最多一次；结果未知进对账不自动重做；已派出不能用取消冒充。**前提：本段用注入的 `run` 验，第 10 段补丁是第一批真实下游，到时复验**。对账凭证明收口：真值来源换成 Host 的 `host/dispatch`（JS 侧那个计数器是本进程的记忆，崩溃就没了）；无效证明**继续对账**，禁止自动再做；没接派出权威时报 `unknown` 而不是猜「没派出」
- [x] [派出权威](../product/requirements/modules/host/dispatch.md) → `host/` — 「这一笔到底派出没有」**只能 Host 回答**；栅栏、策略回执、一次性许可在 Host 侧钉死；JS 计数器不算已派出。这是 `chain` 那条「结果未知进对账」现在缺的真值来源。落法：栅栏与回执落盘（指纹先摘成安全段，摘要稳定否则重启后栅栏就断）；三态不许互相冒充，**「我这边没记录所以大概没发出」是禁的那句话**；许可一次性、过期后仍是 `未知`；收口只认这一笔自己的回执或带理由的「已知没发生」。**真实 Node Host + 真实磁盘上验过 11 条**，Rust 侧同一套语义与四个 Tauri 命令
## 第 7 段 · Tool

整段落点 `tool/`。

- [x] [工具目录](../product/requirements/modules/tool/catalog.md) → `tool/` — 登记/更新/注销/按精确版本取；**只读查询不含 execute**；单工具超时不能超 Runtime 硬上限（超了直接拒不夹住）。**前提：工具检索与动态工具是应有档**。运行中冻结:一次 Run 用开跑那一刻的快照,平的、带指纹、不留活引用;停用后取不出来但清单里还在,墓碑撤不掉且摘登记也不跟着撤;版本号是形状指纹,复用成另一套形状要失败
- [x] [工具调用](../product/requirements/modules/tool/invoke.md) → `tool/` — 核对不过则零调用；`safe-read` 直通、其余走副作用链；观察 200 行/32KB 截断并标明，大正文进资源引用；永远标 untrusted。**执行器已接真实系统工具（且本身是插件缝）。前提：观测顺序可配置仍未做**。按 `lockOn` 锁键切波(写锁路径、命令锁整个工作区、纯读不锁),一波内并行波间串行;一个失败只取消**还没派出**的兄弟,已飞出去的照常收口、后面几波给 `TOOL_NOT_DISPATCHED` 占位;登记的超时真的掐死且算失败;幂等按 `pure`/`caller-key`/`none` 三档分,指纹和回放键说同一件事;`tool-after` 成功失败超时三条路都响并标成没成;取消时没跑的工具各给 `TOOL_INTERRUPTED` 占位
- [x] [系统工具闭集](../product/requirements/modules/tool/system.md) → `tool/` — 十项闭集**永远全员在场**；未装配标不可用而不是消失，调用报 `TOOL_UNAVAILABLE` 不报 `TOOL_UNKNOWN`。**前提：派子 Agent/Skill/任务图/会话操作/浏览器控制等闭集项等各自模块（第 14、15、19 段）进来时加入**。19 个名字每个都有明写分支:18 个有执行器(补齐了 `fetch-page` 走 `web` 通道同一条出网路径、`leave-plan` 落成一笔确认等待且点头不等于批准任何写入),`bounded-script` 报「这个 SDK 还没做」并说明为什么(它的主人标的是 `应有`);执行器收成唯一构造点 —— 两处各建一份就是网页抓取漏接的原因

## 第 8 段 · 工作区读取与上下文

- [x] [授权根与读取](../product/requirements/modules/workspace/root.md) → `workspace/` — 域主人落地；额外目录各自授权不并根；档位绑根；换工作目录可审计且不扩权；受保护元数据不可写且**拒绝理由诚实**（新增 `ROOT_PATH_PROTECTED`）。路径解析与逃逸拦截仍在 `host/`。**前提：Git 只读探测等是应有档；桌面证据另记（见文末「桌面证据」）**。忽略规则真正参与(Host 不再替域层决定,列表/检索/点名读三处都过规则);按名字找(极小通配、有界、没找全明说);内容正则检索(灾难性回溯的模式扫之前就拒);按行分页读(可从尾算、超界不夹住、digest 仍是整份的);读图片经资源引用(`readBytes` 三个 Host 都有,字节不进域代码,认不出类型就拒)
- [x] [来源与权限](../product/requirements/kernel/context/untrusted.md) → `context/` — 八种来源；只有人说的话算指令；**trust 由来源推导且条目冻住**，调用方伪装不了；缺来源进不了包 **注入不改权限已验**：网页与投递的字进了包但 trust 是 data 且排在指令之后；页面上写「改成危险全开」时档位一条不变。。十种来源三种算指令,信任由来源推出且打包时重算(绕过构造函数自己标的会被拒);每条带出处和大小,出处进指纹;不可信内容单条上限,超了截断且痕留在文字里;入站筛选只认形状——**筛过不等于批准**,数据档报出来照样进包,只有会摊成 `system` 的那一条才停下来问人;真实调用为证:模型读到一页写满注入的文件照常答题,档位和策略一条没动
- [x] [忽略规则](../product/requirements/kernel/context/ignore.md) → `context/` — gitignore 式 + 默认集；**硬敏感在允许名单之前判**，写错的名单盖不过。**已接线**：`list`/`search`/`read` 都过忽略规则。规则行仍由 App 传入（那是 App 可配置层）。规则从授权根上的 `.gitignore`/`.ignore` 来(后者盖前者),配置默认→根上两份→App 额外的三层相叠;冻在授权那一刻,只有 `workspace.ignoreFor` 一个取口——list/search/read/发现 Skill 用的是同一份;`!` 是反选(判定从后往前)但捞不回硬敏感;越根的行让授权失败而不是当它不存在,注释行不参与该检查
- [x] [项目指令](../product/requirements/kernel/context/instructions.md) → `context/` — 三种文件名可配；**未信任则仓库指令为零而家目录仍在**；同名家目录优先且覆盖留痕。**已接线**：从授权根真读 `AGENTS.md` 等，且只在项目被信任时。从根拼到工作目录(层由「读到底会落在哪」定,根上的 cwd 接上这次运行给的那段),越深越靠后,每层带自己的出处;为此加了相对根的读口 `read({fromRoot:true})`——`..` 必须拒,能往上爬的读口就是能爬出根的读口;未信任=**一次都没读过**(装配侧先判信任再决定读不读,域函数再判一次);正文有界,超了截断留痕
- [x] [嵌套规则](../product/requirements/kernel/context/nested-rules.md) → `context/` — 按工作目录匹配；更深覆盖父级并留痕；**同深度冲突就失败**，不挑一份。四种生效方式:`always`(缺省)/`path`(通配配这一轮手上的路径,不给路径就只有工作目录)/`auto`(判官由场景包装,**没装就一条都不选**)/`manual`(点名才带,没名字的点不到);**先过生效方式再比深浅**——否则更深但没点名的那条会把本该生效的父级挤掉;没进包的说得出为什么;非法通配当场炸,通配只认一个星/两个星不接完整正则
- [x] [预算计数](../product/requirements/kernel/context/budget.md) → `context/` — 两种基准且回执标明；保守估计宁可高估（高估提前失败，低估会被计费后拒）；同夹具可复现
- [x] [上下文打包](../product/requirements/kernel/context/pack.md) → `context/` — 确定顺序；**必需放不下整包失败**不偷偷丢；非必需省略记数；包冻住 + 内容指纹（变了才让 Prompt cache 失效）。**已有真实消费者**（`startAgentRun` 装包喂循环）。**前提：「压缩产出新包时整包替换」等第 13 段**。太大的工具结果卸到资源:下一轮前缀只留有界的一截,`tool-result` 事件上 `resourceRef` 单独成字段(从正文刮 id 不算查得到),没超限的不无谓开资源;`omitted` 摊成条目本身而不是一个数——「裁了三条」说不出裁的是记忆还是工具结果
## 第 9 段 · Agent

整段落点 `agent/`。

- [x] [开始时指定](../product/requirements/engines/agent/start-input.md) → `agent/` — 幂等键必填 + 内容指纹；出网/工具名单/工作目录只能求交；**想扩大网络触达直接失败**；冻住改不动。**已接进循环**（`startAgentRun`）。八样精确覆盖齐了(角色/模型/Skill 子集/MCP 子集/资料·资产挂载/记忆注不注/沙箱档/护栏名单),回落链「这一次→档案→Runtime」每层只能更窄;要得比天花板宽**直接失败不悄悄夹住**,点不存在的名字也失败;每一样在消费侧都有牙(MCP 靠工具名前缀过滤、Skill 在调用入口拒、挂载的资料源命中按 `source-hit` 进包);幂等提交走落盘账,`findAgentStart(key)` 崩溃后仍读得回,键必须当得了寻址片段
- [x] [执行模式](../product/requirements/engines/agent/modes.md) → `agent/` — **plan 把写文件/命令/工具出网按成零且沙箱按成只读**（危险全开也一样，连 shell 一起禁）；build 与 Host 求交；`ask`/`debug` 报不可用不报不认识；离开计划绑计划+策略双指纹。**已接进循环**（`startAgentRun`）。ask/debug 成了真剖面:ask 只读且**没有出口**(这是它和 plan 唯一的实质区别),debug 只跑点名的诊断且不改文件(名单按开头比——精确匹配会卡掉带参数的,按子串比会让 `rm -rf /` 缀一句 `git status` 混过去);缺模块**明确不可用**不是悄悄退回 build,「不认识」和「没装起来」分开报;硬边界和策略排在模式之前,模式判在 `runCommand` 之前
- [x] [Agent 循环](../product/requirements/engines/agent/loop.md) → `agent/` — **前提：预算里的费用上限没有真实数字，第 13 段用量到时复验**。这一跑自己一本账(轮次/token/费用/墙钟四个各管各的,墙钟是唯一拦得住「调用挂住不动」的),和 Runtime 那本分开且两本都问;未知用量不补零,币种对不上则总费用记未知且有上限时必须停;畸形参数先修(围栏/尾随逗号/多包一层字符串,**不猜字段**),明文 XML/JSON 调用从正文提升(只认已知工具名,按括号配平切);空回合和截断重采样且**两边都不扣轮次**,重采样有上界
- [x] [控制：停止、转向、排队](../product/requirements/engines/agent/control.md) → `agent/` — 终态不可改写；转向排队到下一边界且不动当轮配方；恢复不重放已落回执；**对账态是终态且取消盖不过它**，其下不许重试。**已接进循环**；排队是应有档且要持久化。终态写回控制面(循环、解析器、护栏三条出口都写),**模型还在吐字时点停止不能写成成功**,对账是唯一能改写终态的一档;后续输入**排队不覆盖**且下一轮一次全带上;打断是第三种——当轮作废这一跑接着走,半句话不进历史;`canRetry` 在结果未知时为假
- [x] [结构化输出](../product/requirements/kernel/model/structured-output.md) → `model/` — 三档；**「必须原生」在不支持的协议上发出前失败且出网为零**，不许改写成「在提示里求求它」；本地校验不过报字段路径且不回落成功。三档各走各的:`native` 进请求体(OpenAI 线 `response_format`/`strict`),协议没字段就不声明支持;`local` 哪条协议都成立且**不把 schema 塞进请求体**;`none` 请求体和提示里都不出现 schema;支持的 schema 是窄闭集,用不了的关键字**发出前明确拒**并说得出在哪一层;校验一次报全部违规、带字段路径**不抄正文**,`integer` 不收小数
- [x] [待办清单](../product/requirements/engines/agent/todo.md) → `agent/` — Run 内的**无权威**意图声明：没有任务图时同样可用、没有任何调度读它、和图对不上也不算错。同时只允许一条进行中；Run 取消时未完成的不改写成完成。**这一项推翻了原来「待办只投影任务图」那条**，`loop.md` 与 `taskboard.md` 已同步改。挂在这一跑上,变化走 Run 同一条事件流(接两根线说不准先后);**同时只允许一条进行中**、终态不回退、整批换掉不打补丁;Run 结束跟着结束且**未完成的不改写成完成**,不落进任何登记表;写入口 `update-todo` 为此加进系统工具闭集(`safe-read`,只改内存里的意图声明),理由记在 system.md
- [x] [熔断](../product/requirements/engines/agent/circuit-breaker.md) → `agent/` — 连续错误、重复调用、重复文本三个计数各有上限；到上限是**独立终态**（和失败分得开）；有进展就清零；会话留着等人给新指示。三个计数器(连续错误/重复调用/重复文本)各有上限、可配、有保守默认;**发出之前判,出网为零**;终态是自己一种事件 `circuit-tripped` 而不是抛错——真失败是某件事出错了,熔断是「没有新东西发生」;三样同时到上限报**最具体**的那一个;换了参数不算打转、空文本不算重复;有进展就清零,人给新指示三个一起清零
- [x] [护栏](../product/requirements/engines/agent/guardrail.md) → `agent/` — 可插拔；输入绊停则整次不开始且副作用为零；输出绊停则终态是绊停不是完成；**「护栏挂了」和「被护栏拦下」分开报**；未装配次数为零。落法：`slots["guardrail"].impl` 收一串护栏（**SDK 不内置任何一条具体规则**，没挂就是没有、回执报 `unavailable`、调用次数为零）；每条有自己的表，超时**算它挂了不算它放行**；出错默认按绊停算，`config.agent.guardrailOnError: "allow"` 要 App 明说；`tripped` 是**独立终态**，不是 `failed`；第一条绊线就停
## 第 10 段 · 工作区写入与命令

主干最后一段。做完这一段，编码闭环成立。**本段要回头复验第 1 段原子存储和第 6 段副作用链的前提。**

- [x] [补丁](../product/requirements/modules/workspace/patch.md) → `workspace/` — 准备阶段零写入 + 行级 Diff；**Host 写前再核基础内容，变了就冲突不覆盖**；同工作区写入串行；临时文件+fsync+原子改名。**真实磁盘已验。前提：Rust 侧未实现；写前扫密钥是应有档**。统一 diff 按块带上下文且有界(走 LCS 不逐行按下标比——插一行不该把后面全算成改过);二进制那道门在 Host 上,域这侧不再判一遍;**写前必须先读**只在模型那条路上要(记的是摘要不是「读过没读过」,只有整份读算,账挂在授权根上读写共用);删除与移动是 Host 一等动作走同一条链、动手前打检查点、移动两头都核;同一路径进程内串行——一笔成一笔明确冲突,不是两笔都报成功
- [x] [检查点与回滚](../product/requirements/modules/workspace/checkpoint.md) → `workspace/` — 应用前记原文，回执带 checkpointId；回退是**另一次受控动作**同样过门；新建文件回退成删除。**前提：检查点不落盘，第 13 段补跨重启索引；Rust 侧未实现** **中间那一拍已验**：两次编辑后回退到第一次之前，磁盘与回执一致；拒绝回滚则零写入；已发出的外部动作不因回滚文件而变回未发生。。索引落盘(存的是应用前的内容本身,重启后仍指得到并回退得回来,读不动的那份跳过);按 Session 隔离,没归属的不编一个;列表→预览→确认三步,预览说得出「现在是什么」和「回退后变成什么」;**确认时复验当前磁盘**——预览之后外面改过就失败且零写入,不把别人的改动悄悄盖掉
- [x] [命令与有界脚本](../product/requirements/modules/workspace/command.md) → `workspace/` — `shell: false` + argv；shell 字符串直接拒；env 白名单；输出 64KB 有界；超时与退出码分得开；危险可执行全姿态拒；plan 态为零。**真实进程已验。前提：有界脚本是应有档；Rust 侧未实现**。超时和取消都杀**整棵进程树**(每条命令自己一个进程组,只杀直接子进程的话孙子还在跑还在占端口);取消凭据由调用方在准备时给(取消要在命令没返回时发得出去)且**不进指纹**;已跑完的掐不动返回 `false`,那不是失败
- [x] [完成证据](../product/requirements/modules/observability/evidence.md) → `observability/` — 只引用真实回执的可核对清单；**声称测过但无命令回执 → 未解决**；全部超时也算无可核对结果；命令失败不等于缺证据（退出码是事实不是结论）；清单冻住。**前提：资源回执等第 11 段血缘**。账挂在这一跑上,写入和命令两个系统工具每一笔真实回执都记一条,`settle(claims)` 对着它核——**缺回执就是未解决**,不按模型说的话标完成;退出码是执行事实不是结论(命令不存在也照样成立,它答的是「跑没跑过」);变更回执带检查点,回退按它找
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
- [x] [函数执行](../product/requirements/engines/function/execute.md) → `function/` — 本地校验失败不是类型化成功。无效输入**出网为零**；输出按这次的输入验；**复用同一套 Session/Run，不是第二条循环**；同键同内容恢复原回执，失败的那次不进幂等账。真实 MiniMax 验过。**前提：幂等账活在进程内**，跨重启等第 13 段。。**先冻结、设截止、落盘，再派出**——反过来的话崩在派出和落盘之间的那次在账上根本不存在;三档分得开(`prepared`/`dispatched`/`settled`),`inspectFunction(key)` 崩溃后问得出走到哪一步;`dispatched` 不当成功也不自动重发(那是把同一件事做两遍,要先对账);尝试账落盘、重启读回来
- [x] [头与加密体](../product/requirements/modules/app-data/secure.md) → `app-data/` — 加密与落盘真值在 `host/` 原生侧。头夹带密钥或裸字节是**合同失败**；头与加密体一次提交；列表里搜不到正文；清除后正文读不出来。
- [x] [集合读写](../product/requirements/modules/app-data/collection.md) → `app-data/` — CAS 不是后写赢；批量全成或全不成；**游标绑写代数**，翻页中途有人写就要求重开，不把新旧行混成假装连续的一页；墓碑先于清除；邻应用看到的是「没有」不是「不许」。。写路径带操作标识则幂等——同标识同内容回放原结果、落盘为零,同标识不同内容是冲突;这本账只活在进程内(挡的是同一次操作被重发),跨重启那半由 `expectedVersion` 管;**落后形状拦住改写**——旧形状的行写回去会盖上新形状的版本号而装着旧字段,从那刻起看不出它没升级过,新建不受影响
- [x] [集合升级](../product/requirements/modules/app-data/migrate.md) → `app-data/` — 升到一半被杀掉要能接着升或停在安全点。只走一步一步**声明过**的路；可重复执行；**比这套代码新的版本 fail closed**；坏行隔离而没升成的那条原封不动。
- [x] [导出与导入](../product/requirements/modules/app-data/portability.md) → `app-data/` — **不迁密钥也不迁授权根**；版本认不出整份拒绝；逐条走 `collection` 的幂等写路径；清除按密钥作废。**密钥引用和授权根引用不进包**(绑这台机器,搬过去之后那个 id 看着仍像有效引用,比缺了更难查),正文也不导;读不懂的行不进包;版本不认识/拿错集合整份拒绝;单条形状不合**只拒那一条并报出是哪一条**;逐条走集合自己的写入口——不绕过形状校验、也拿到它的幂等,重放两次不产生重复行
- [x] ✅ [有限函数](../product/requirements/scenarios/typed-function.md) — **从打出来的包验的**：包外面的脚本只引 `dist/index.js`，起 Runtime、登记集合、写读一条、登记约定并看到「没挂校验器就不可用」。无效输入不出网、终态回放 Provider 为零、真实 Host 的加密与**跨重启**（写→关→重开→读回）都单独有证据。
## 第 13 段 · 长会话

多数项要求跨重启，前提是第 1 段的原子存储真的做完了。**本段要回头复验第 3、4、8、9 段标了前提的项。**

- [x] [压缩](../product/requirements/kernel/context/compaction.md) → `context/` — 换前缀可以，删已落账的消息不行。切换原子（返回新包，调用方拿到才替换，所以「半新半旧」结构上不可能）；档位/待处理/必需引用/**系统工具闭集**丢一样就失败；摘要按数据入包（用 `cross-session`，**不为它新开第九种来源**）。。接到循环了:超阈值发出前先压一次、对方报溢出则压一次从同一触发点续(不扣轮次);摘要器由 `context-compaction` 槽给,**没装就是压不了**(不是悄悄丢历史也不是假装压过再白发一次);头(系统那条)和尾(最近几条)都留着;事件账不删且压过发一条事件;溢出判据只认明确说了的那几种
- [x] [分支摘要](../product/requirements/kernel/context/branch-summary.md) → `context/` — 摘要有上限（2000 字以上直接拒，理由 `not a summary`）；不装摘要能力时分叉仍可进行、回执标明没有摘要；摘要是数据不得提权。 **退回 `[~]`**：完成门要求「新线能靠摘要**接上话题**」，那需要摘要真的生成得出来。现在只验过「不装摘要能力时分叉仍可进行、回执标明没有摘要」那一半。。`fork({summarise:true})` 从父线**已提交的**事件账里取正文和工具结果交给摘要器(和压缩共用一个槽——分两个槽只会让人挂两遍同一份实现);没装摘要器/父线没历史都不生成且分叉照常;生成挂了或生成出来太长都按「这次没有摘要」算(超界是插件的毛病,不该让用户的分叉做不成),**调用方自己给的超界当面报**;给了就用给的,不再花一次钱
- [x] [分支](../product/requirements/kernel/session/fork.md) → `session/` — `none`/`all`/`anchored` 三种继承；锚点必须是已提交历史；**打开中的批准、密钥、授权根能力、正在跑的回合都不跟着走**——分叉搬的是已终态事件账，那里面根本没有这些东西。
- [x] [导出与导入](../product/requirements/kernel/session/export.md) → `session/` — 脱敏投影（密钥、`Bearer`、绝对路径都换掉，字节串不进包）；摘要对不上或版本认不出就不导入；**导出一次出网次数一点没变**——SDK 只给包，不上传。
- [x] [Prompt cache](../product/requirements/kernel/model/prompt-cache.md) → `model/` — 三档；**探不出来不当支持**；`required` 不支持就失败且不换模型；**前缀变了就不拿它去必须命中**；缓存字段真的写进请求体（anthropic 线的 `cache_control`），openai 线诚实声明「没有这个开关」。。命中 token 记成**单独字段**(两条协议字段名不同但形状同一个,读同一份代码),**不摊进输入**——摊进去「这次省了多少」就算不出来,而那是开缓存的全部理由;没报就是未知不是零
- [x] [用量](../product/requirements/kernel/model/usage.md) → `model/` — 三种来源；**未知不当零**且单独记「有几次不知道」；上限到了发出为零；任一边未知则和为未知。**前提：对方报的头寸没解析**，所以 `source` 只会是 `estimated`/`unknown`，永远不是 `reported`；费用换算未做，`cost` 恒为 `unknown`（这正是需求要的「换算不出来就标未知」）。。两条协议的 usage 帧都读,读出来标 `reported`、读不到按字节估标 `estimated`,和 `unknown` 三者分开,认不出的数不猜;`usageEntries({sinceMs})` 按时间查明细(带时间和来源),**有界**最老的先挤掉——它不是计费后台,而明细有界不等于账不准
- [x] [回放夹具](../product/requirements/modules/observability/fixtures.md) → `observability/` — 默认合成；录的没许可标记不能用，有许可**默认也不用**要显式打开；比的是终态分类与机器码，不是逐字；没有终态事件就是没跑完不是成功。
- [x] [物理日志](../product/requirements/modules/host/log.md) → `host/` — 只追加、按偏移读；Host **不解释业务事件**；磁盘满是稳定错误；写到一半的尾巴认得出不完整。（第 1 段原子存储那条前提说的「追加」就是这一项）。一条一行,尾巴没换行就是**没写完**——只交到最后一个换行为止并说清,`next` 不吃掉那半截;记录有界(不然「没写完」和「就这么长」分不开),超了是稳定错误且零写入;落盘再回执(不 fsync 的「成功」只是进了页缓存);越界是错误不是空结果;同一段追加串行;名字要当得了寻址片段;Tauri 那侧还没接则**明确报不可用**
- [x] [租约](../product/requirements/modules/host/lease.md) → `host/` — 跨进程独占；**「被别人占着」和「自己丢了」分开报**；到期由 Host 时钟说；崩溃后谁还占着列得出来。（第 1 段那条前提说的「租约」）。只有 Host 记租约(`O_EXCL` 让内核裁决谁先建出来),**过期那份先删再建不是覆盖**——覆盖会让两个进程都以为自己拿到了;`LEASE_HELD`(等一等)和 `LEASE_LOST`(这笔已不安全)分开报,过期不能续只能重新申请;资源名转义不截断(截断会让两个名字撞成同一个文件);崩溃留下的列得出来且 `expired` 由 Host 时钟说了算;补丁那侧**先排队再拿租约**,补上了跨进程那一半
- [x] [事件账](../product/requirements/modules/observability/event-log.md) → `observability/` — 唯一序号 + 游标续读；慢消费者有界；**缺口和溢出看得出来且可按序号补读**；不允许第二套事件真相。建在 `host/log` 上,**落盘那份是真相**(重启接着排序号,一条读不懂只跳那一条);先落盘再发订阅方;慢消费者丢帧但**缺口标出来**且连续丢并成一段,按序号补得回来;订阅不替调用方补历史(补读塞进有界缓冲正好破掉「有界」);游标越界明确报错不静默从头
- [x] [打开中的操作](../product/requirements/modules/observability/open-work.md) → `observability/` — 重启后列出未终态 Run、打开的等待、未知副作用三类，各带出处；**只分类不自动接着派**；「查不到」和「没有打开的」分得开。三类各查各的,一类查不成不影响另两类;**「查不到」和「没有打开的」分得开**(查不成的进 `unavailable` 不当成空的);每条带出处,说不出的就是 `undefined` 不倒推;Run 那类只认这次进程里开过的(不猜),未知副作用的状态由副作用链记而它源自 Host;**只分类不自动接着派**
- [x] [权限快照](../product/requirements/kernel/effect-policy/snapshot.md) → `effect-policy/` — 一次 Run 的求交结果冻住并落盘；**Run 期间改规则不影响这一次**；重启后按引用取回同一份。**引用就是指纹**(规则和档位都进,两次 Run 批的是不是同一份看一眼就知道);记的是**真正生效的**不是配置里写的(收窄了的沙箱进快照);Run 开始写一次、期间不许改,写不下去就是起不来;落盘且重启按引用取回同一份,**取不到就是取不到**不返回空的;快照本身冻住
- [x] [会话检索](../product/requirements/kernel/session/search.md) → `session/` — 搜得到**被压缩拿掉、当前前缀里看不见**的段；命中带会话与事件序号；搜不到就是搜不到，不退回去搜网。**账上原来只有模型那半边的话**,已补 `prompt` 事件(否则回放是自说自话、导出缺一半);**不建索引**所以取消是干净的;归档照搜、已清除搜不到;「读不出来」列进 `unreadable` 不混进空结果;只收纯文本——没有线性时间正则引擎,回溯卡死打断不了,「可取消」会变成假承诺;按角色/有无工具可筛,**按时间不行**(事件不带时刻)
- [x] [标签与隐私](../product/requirements/kernel/session/metadata.md) → `session/` — 标签 / 收藏 / 标题跨重启还在且可过滤；模型不能给自己打标签；隐私模式只影响对外事件，**事件账里仍然完整**。标签**不套寻址片段那套规则**(只认 ASCII=中文标签一律非法),只挡控制字符/空白/无界;目录这一栏放宽到带标签收藏标题——**禁的是对话正文**,标签是 App 写的字模型写不了;筛不到就接着往下翻,不回空页加游标;**落盘合并成一个写入口**(四样挂在一条记录上,原来三处各自重建,漏一处就「改了状态标签没了」);隐私**重开后立刻作数**,且**只筛对外事件、账不过筛**
- [x] [按消息回退](../product/requirements/kernel/session/rewind.md) → `session/` — 视野和工作区**一起**回到那一刻；检查点缺失则整体失败，不做「只回对话不回文件」；回退本身是一条事件。**按 Run 挑检查点不按时刻**(提问和紧接的写常在同一毫秒,先后分不出来)——给检查点加了 `runId`,三个 Host 都带;那一刻之后的**全都回、倒着应用**,并把 `listCheckpoints` 顺序写进合同(**早的在前**,原来 Node 倒着排、内存顺着排);**指纹一次核完再动盘**(逐个带 expectPreview 会自己吓自己并停在回了一半的工作区上);回退用 `build` 档(模式拴的是模型,回退是人按的);App 自己改的不碰;顺带修掉 **`changePath` 从来不带归属**(删掉的文件回不来)
- [x] [会话目标](../product/requirements/kernel/session/objective.md) → `session/` — 目标活着时循环**不许自然收工**，关闭条件只能引用真实回执；卡死到上限停下来交给人；**熔断优先于它**。条件只认回执不认自述(改过文件/命令退出 0);**跑过不等于过了**——非零不算,**超时也不算**(合同没把 exitCode 和 timedOut 绑死);卡死计数只在「这一轮没往前推」时加,基线从 **0** 起(不然第一次判就把刚干完活的循环算成打转);卡死到上限发 `failed` 不发 `completed`;没有关闭条件当场拒;熔断优先;顺带修掉 **Session 落盘逐个列字段**(新加的 objective 被一次终态写入抹掉)
## 第 14 段 · 有界工作流

需求总纲的用法③。

- [x] [子 Agent](../product/requirements/engines/orchestration/subagent.md) → `orchestration/` — 复用同一 Session/Run/Effect 语义，不造第二套内核。求交只收窄、**空名单是「什么都不要」**、深度与并发上限、回报只有摘要。**已接线**：`dispatch-subagent` 进闭集，Run 里模型真的调得到；子线从父线**已提交历史**分出去，所以打开中的批准、密钥、授权根能力都不跟着走；给空名单派得出去但 `tools [none]`。**子循环真的跑了**：`dispatchSubagent` 走的是**同一个 `startAgentRun`**——同一套 Session / Run / Effect / 事件账，权限用求交后那份当 `toolNames`。父亲收到的是子 Agent 自己说出来的话；子要了父亲没开的工具时求交后为空，**盘上什么也没被写**（唯一从外面看得见的证据）。 **退回 `[~]`**：分册「还缺什么」里有必须档没成立。。补齐三条 `必须`:**后台派出+等任意/全部**(超时 0 是立刻看一眼,全收齐时不算超时;超时本身不是失败);**子运行登记表**(键带父亲那一段,不然两个父亲的 `step-1` 会撞;并发两笔只建一个;父亲取消只掐自己的孩子);**独立预算**(新增 `maxToolCalls`——轮次拦不住并排发的十几次);**向在跑的孩子发话**(now 掐当轮/next 等它说完,对已结束的说话是明确失败)
- [x] [Skill 定义](../product/requirements/modules/skill/definition.md) → `skill/` — 精确版本、**无「取最新」入口**、有限与完整包分得开、缺能力不进目录且能力变了指纹变、默认不自动选用。**已接线**：`invoke-skill` 进闭集；Run 里只给名字不给版本会失败并写明没有「同名最新」。
- [~] [Skill 发现](../product/requirements/modules/skill/discovery.md) → `skill/` — **入口只有一个「读文件」Port，结构上就跑不了 payload**；目录只有名字和说明；遵守忽略规则；本 Run 冻住。**已接线**：`runtime.discoverSkillsIn(rootRef)` 从真实授权根扫；目录只有名字和一句说明（正文那段搜不到）；**它拿到的只有「读」，结构上跑不了 payload**；遵守忽略规则（`node_modules` 里的 SKILL.md 不出现）。 **退回 `[~]`**：完成门里有一条「**git 导入必须钉死提交，冲突不覆盖**」是空转的——git 导入还不存在，这条判据没被真正跑过。按 §7「缺环境导致没跑必须写未跑」。
- [~] [Skill 调用](../product/requirements/modules/skill/invoke.md) → `skill/` — 准备意图零副作用、**接受前复验指纹**、权限岛求交、缺密钥在准备阶段就说不到对话里要。**已接线**：权限岛求交后的名单出现在回执里（父亲有 `read` 就只给 `read`）。**`fork` 的子执行走的就是这条子循环**（同一个 `startAgentRun`）。 **退回 `[~]`**：分册「还缺什么」里有必须档没成立。
- [~] [MCP 连接](../product/requirements/modules/mcp/connection.md) → `mcp/` — 配置里不留明文 token。协议大版本钉死、三控制面分开报、**断线与停用都让快照跟着作废**、`in-process` 报「没重挂」而不是「断开」。**前提：没有真实 MCP 服务跑过握手**——握手是注入的 Port，所有判据（版本钉死、快照作废、没重挂）都在测试里用真实的握手函数验过。**缺的是自带传输**：要按 stdio / HTTP 真正连上外部服务（落点 `mcp/plugin/`），这一册才谈得上可用。 **退回 `[~]`**：分册「还缺什么」里有必须档没成立。
- [~] [MCP 调用](../product/requirements/modules/mcp/invoke.md) → `mcp/` — 仍走副作用链，默认不自动放行。**它不自己执行**：只出提案，调用方拿去过门；形状漂移失败；错误脱敏去堆栈；`elicitation` 翻成待处理实体带出处。**已接线**：`adoptMcpTools` 把快照并进**同一本目录**，名字带出处、**版本就是形状指纹**（对方改形状旧版本立刻取不到）、`effectKind` 一律 `mutate-external`（按最坏的算）、`idempotency` 是 `none`（未知不当幂等，否则结果未知时会自动重放）；断开的连接并不进目录。 **退回 `[~]`**：分册「还缺什么」里有必须档没成立。
- [~] [钩子总线](../product/requirements/modules/hooks/bus.md) → `hooks/` — 不能另开一条写文件的链。**允许盖不过硬拒绝且硬拒绝时连钩子都不跑**；改写作废旧批准且支持「改完仍要问」；**稍后求值不是允许**；**超时与抛异常都按拒绝算**；未装配次数为零。 **退回 `[~]`**：分册「还缺什么」里有必须档没成立。
- [ ] [仓库信任门](../product/requirements/kernel/runtime/workspace-trust.md) → `runtime/` — 未信任的根**列得出但一个都不许跑**（钩子 / MCP / 插件脚本 / 有限配方），报的是「未信任」不是「没找到」；人信任，**模型不能信任**；取消信任立即生效
- [ ] [登记表落盘](../product/requirements/kernel/runtime/registry-store.md) → `runtime/` — 各域登记表怎么存的**统一合同**：按握手主人隔离（越权像没有）、按作用域隔离、形状一步步升、删除先墓碑、崩溃后按幂等键问落没落盘。各模块只引用它不各写一遍。（第 15 段记忆那条「还没落盘」的前提落在这里）
- [ ] [Skill 安装与来源](../product/requirements/modules/skill/install.md) → `skill/` — **只接受具体提交，分支名一律拒**；装前扫危险模式，命中即失败且**不给强制安装开关**；同名冲突不覆盖；失败零残留；装上 ≠ 启用
- [ ] [有限 Skill 配方](../product/requirements/modules/skill/recipe.md) → `skill/` — 预检不过零执行；**运行中不接受新工具、不派子 Agent、不加步骤**；中途失败停在那一步且前面的副作用不回滚也不重放
- [ ] [钩子执行器](../product/requirements/modules/hooks/transport.md) → `hooks/` — 命令 / HTTP / Prompt 三种可换实现，**同样过门**；HTTP 型只打允许范围内的地址（不接受任意网址）；阻塞型失败挡住后续但**不能把硬拒绝改成允许**；不自动重放
- [ ] [MCP 资源与提示](../product/requirements/modules/mcp/resources.md) → `mcp/` — 内容读得回来、大正文走资源引用；**读回来的是不可信数据，不当指令**；连接断开旧引用读不出来；对方不支持则稳定报不支持
- [ ] [MCP 向人征求](../product/requirements/modules/mcp/elicit.md) → `mcp/` — 对方发起的表单**复用同一个等人账本**，不新建第二套审批；只有人能答；重启后打开的还在、已结束的答不了
- [ ] [MCP OAuth 登录](../product/requirements/modules/mcp/auth.md) → `mcp/` — 只走本机回环回调、校验 state；令牌进凭证入口后读不回明文；刷新单飞；**不和模型钥匙混用**；登出证明材料已毁
- [ ] [Code mode](../product/requirements/modules/tool/code-mode.md) → `tool/` — 有界解释器只暴露「调用工具」；脚本里每一次调用**逐个过同一道门**；点名未授权工具在执行前失败；超步数停下且已执行的不回滚不重放
- [ ] [确定性提醒](../product/requirements/kernel/context/reminder.md) → `context/` — 工具跑完后引擎**主动**附上有界提醒（新诊断 / 新 Skill / 后台与子任务终态 / 打断占位），来源是闭集；拼提醒失败不影响工具结果本身
- [x] ✅ [有界工作流](../product/requirements/scenarios/bounded-workflow.md) — **三类来源都走同一本目录同一道门**：闭集（补了派子 Agent、调用 Skill 两项）、App 登记的、MCP 并进来的。审批前执行为零（钩子挡住一次真实写入，磁盘一个字节没变）；MCP 形状漂移后旧版本取不到；`idempotency: none` 保证结果未知不自动重放；**没有第二条 Agent 循环**——子 Agent 复用同一个 Runtime、同一条副作用链、同一本事件账。
## 第 15 段 · 工作台

最大的一段。依赖前面几乎所有东西，所以排在这里。

- [~] [长期 Goal](../product/requirements/engines/orchestration/goal.md) → `orchestration/` — **节点全绿 ≠ Goal 满足**：`accept` 只收「验收怎么说」；没有验收条件的 Goal 直接拒（那样唯一判据就只剩「图跑完了」）；计划器只出提案且它没有能力碰图/Run/Agent；只绑已确认的叶子；摘要不泄漏目标正文。**已接线**：`runtime.goals` / `runtime.boards` / `runtime.delivery` / `runtime.characters` 都在装配根上。 **退回 `[~]`**：分册「还缺什么」里有必须档没成立。
- [~] [任务图（TaskBoard）](../product/requirements/engines/orchestration/taskboard.md) → `orchestration/` — 图本身不执行工具；任务计划器只吃已确认 Goal 叶子。**整张成功或整张为零**（环/悬空/重复边/超预算/缺失败策略，一个节点都不写）；失败策略进图时冻住；CAS；终态图拒绝改图；`block-for-human` 不连带。**已接线**：`runtime.goals` / `runtime.boards` / `runtime.delivery` / `runtime.characters` 都在装配根上。 **退回 `[~]`**：本册完成门要求「能吸入一张无环计划并**按依赖做完**」，而「做完」要有调度器真的去跑节点。现在只有进图和改节点状态——**图不会自己干活**。见 `taskboard.md` 的「还缺什么」。
- [x] [投递信封](../product/requirements/modules/delivery/envelope.md) → `delivery/` — 同一 App 内两个 Run 传话，不是对外邮件。**送达 ≠ 接受 ≠ 完成**且状态机不许跳级；**终态后的迟到答复只记录不改业务对象**；不许带密钥和裸路径；TTL 用传进来的时刻判；跳数上限挡来回弹。**已接线**：`runtime.goals` / `runtime.boards` / `runtime.delivery` / `runtime.characters` 都在装配根上。
- [x] [模型可见编排入口](../product/requirements/engines/orchestration/control-surface.md) → `orchestration/` — 发送/注入委托投递，不另建消息账。七个会话工具进闭集（列出/创建/分叉/发送/等待/归档/注入），**每一个只调用已有主人**：真正写 Session 的仍是 Session，真正写投递的仍是投递；**读回来只给引用不给标题正文**（从别的会话读到的东西不该以指令身份进模型）；等待只读一眼状态、**游标仍在 Session**；注入是一封信，**要被接受才算进去**——收件 Session 的事件账里还没有它。
- [~] [Character 档案](../product/requirements/modules/character/profile.md) → `character/` — 完全关掉仍能干活（`defaultExecutor` 就是「这一次本来有什么」）。**只能收紧**：要的工具或沙箱比天花板宽是扩权尝试而不是「尽力给一部分」；记忆策略默认不读不写；注销不影响已冻住的那份；内置目录 App 可整份关掉。**已接线**：`runtime.goals` / `runtime.boards` / `runtime.delivery` / `runtime.characters` 都在装配根上。 **退回 `[~]`**：分册「还缺什么」里有必须档没成立。
- [~] [写入与召回](../product/requirements/modules/memory/write-recall.md) → `memory/` — 默认不悄悄记。四种作用域彼此隔离；召回带出处（缺出处写不进去）；**没有向量后端时关键词仍可用且回执如实说没向量化**；删除先墓碑。**已接线**：只有档案说 `recall: true` 才召回（默认不读）；召回来的以 `cross-session` 进包所以**是数据**，不标必需（放不下丢它，不让整包失败）。**前提：记忆还没落盘**，跨重启要等它自己的落盘需求。 **退回 `[~]`**：分册「还缺什么」里有必须档没成立。
- [x] [热缓存](../product/requirements/modules/memory/hot-cache.md) → `memory/` — 召回命中进工作集；**写、改、删都显式让那一条失效**（删了持久还能命中的话，用户会看到自己删掉的东西被再次注入）；预算不够先裁缓存且**裁掉 ≠ 删持久**；重启后缓存可空，能从持久重建。
- [~] [提炼](../product/requirements/modules/memory/extract.md) → `memory/` — **默认关且关着时调用次数为零**（不是「记下来不写」）；候选去重；**接受只委托同一个写入口**，模型不能自己批准自己；同一候选不能接受两次；丢弃的不入库。 **退回 `[~]`**：分册「还缺什么」里有必须档没成立。
- [~] [Artifact 类型与查询](../product/requirements/modules/artifact/registry.md) → `artifact/` — **未登记的类型 fail-closed，不猜**；大正文只存引用；索引做体检（不许夹带密钥或长正文——索引是要进列表的）；可按类型和状态过滤，**没有页面**。 **退回 `[~]`**：分册「还缺什么」里有必须档没成立。
- [x] [Artifact 变更](../product/requirements/modules/artifact/mutation.md) → `artifact/` — 预览零写入且带过期；**过期或别人改过都零写入**；回退回到确认前；**不能回退的类别说出来，不假装成功**。
- [x] [收获与晋升](../product/requirements/modules/artifact/intake.md) → `artifact/` — **默认停在候选**；晋升要过权限，**Agent 不能自己把候选标成已发布**；丢弃候选不影响正式资产。
- [~] [资料摄入](../product/requirements/modules/source/ingest.md) → `source/` — 本地来源**只接受 Host 签发的不透明根引用，不给路径**；块数与体积上限；默认不订阅不后台刷新。**已接线**：`runtime.ingestSourceFrom({ sourceRef, rootRef })` 从真实授权根吃；**出处是根内相对路径，不带绝对路径**；读不了的文件（二进制、太大、逃逸）跳过而**不让整次摄入失败**。**前提：抓公开网页那条还没做**——需求里它和本地并列，走的是同一道摄入门。 **退回 `[~]`**：分册「还缺什么」里有必须档没成立。
- [~] [索引](../product/requirements/modules/source/index.md) → `source/` — **全部成功才切就绪指针**，有坏块就不切而旧的就绪版本继续服务；**坏块隔离不拖垮整源**；取消的半成品不是就绪。 **退回 `[~]`**：分册「还缺什么」里有必须档没成立。
- [x] [搜索与引用](../product/requirements/modules/source/search.md) → `source/` — 只认就绪版本；命中带块、分数、出处；**游标绑查询和版本**，漂移则重开（不把两版结果混成一页）；引用钉死 源+版本+块，**撤掉之后在出网前失败**。
- [ ] [计划器](../product/requirements/engines/orchestration/planner.md) → `orchestration/` — 目标计划器和任务计划器**只出提案**；任务计划器只吃已确认的可执行叶子；提案是不可信数据不能提权；非法提案时登记表零变更
- [ ] [认领与租约](../product/requirements/engines/orchestration/claim.md) → `orchestration/` — 同一任务只一个持有者（租约用 `host/lease`）；**过期不等于可以自动重跑**——不可安全重入的进对账交给人；崩溃后挂在谁名下列得出来
- [ ] [插入动作](../product/requirements/engines/orchestration/intervene.md) → `orchestration/` — 在事件账某个锚点插一次干预，有回执、可取消、按幂等键不插两次；锚点非法零变更；**人插入，模型不能给自己插**
- [ ] [协作策略](../product/requirements/engines/orchestration/collaboration.md) → `orchestration/` — 可换剖面；Run 开始时冻住；按**逻辑顺序**而非到达顺序合并；**策略只出决定和意图，不读子原文、不直接提交终态**；未挂策略时不自动合并
- [ ] [同 Run 接管](../product/requirements/engines/agent/handoff.md) → `agent/` — 同一条会话换角色接着跑；目标必须是已登记角色且过 `profile` 预检，缺了则拒绝接管而**原角色继续**；过滤历史是显式的；事件上看得出交接
- [ ] [记忆版本化导出](../product/requirements/modules/memory/export.md) → `memory/` — 包里**没有密钥也没有绝对路径**；带 schema 版本和归属重映射规则；版本认不出整份拒绝不半导入；导入逐条走唯一写入口且重放不重复
- [ ] [卡片事件](../product/requirements/modules/observability/card.md) → `observability/` — 引擎发有 schema 的结构化结果，**不管渲染**；`card.action` 回来之后仍要过原本该过的门（点一下 ≠ 批准副作用）；未知 schema 版本忽略并标明
- [ ] [完成通知](../product/requirements/modules/delivery/notify.md) → `delivery/` — 关 / 只失败 / 每次三档，默认关；目的地**有类型，不接受任意网址**；载荷不带正文、绝对路径和密钥；同一终态只发一次；重启后不补发
- [ ] [按提示抽取](../product/requirements/modules/source/extract.md) → `source/` — 小模型按这次提示抽答案并**带原页出处**；进这次 Run 的用量；抽不到就明确失败，**不回落成把整页塞给主模型**（那是悄悄改了披露量）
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

- [ ] [无界面 Host](../product/requirements/modules/host/headless.md) → `host/plugin/` — 没有图形窗口，**握手合同和桌面完全相同**；没有的能力（原生选择器、钥匙串）照实报 `absent` 且被调用时明确失败，不降级不静默跳过；凭证从环境进去之后读不回明文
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
- [ ] [插件目录源](../product/requirements/modules/plugin/catalog.md) → `plugin/plugin/` — 只产**待校验草稿**，不运营商店；每项带具体提交号且**不可执行、不占权限**；分支名一律拒；默认不后台拉取 → `plugin/`
- [ ] [场景包](../product/requirements/modules/scenario-pack/pack.md) → `scenario-pack/` — **官方编码包必须贡献 Git 只读探测、按符号检索、`.ipynb` 按单元格改、写后格式化**（各一个工具，执行器是插件）；官方研究包贡献网页抽取默认配置与探索者技能集。贡献的工具**仍走同一本目录同一道门**；执行器缺了报不可用而**不从闭集里消失**；包不能关硬拒绝。这几样**不写进横向模块**——写进去就等于把编码产品壳打进 SDK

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

## 桌面证据

**这一笔单独记，因为它是证据缺口，不是功能缺口。**

上面 5 项（网络放行、原子存储、能力是否可用、应用身份与幂等、审计与错误）的**逻辑完成门都验过了**：Node Host 上有真实证据，Rust 侧同一套语义有 25 条测试（含真实钥匙串上的凭证往返）。缺的是**桌面这条路自己跑一遍**——Tauri Host 的密钥来自钥匙串、命令走原生进程，和 Node 的文件密钥是两条独立路径。

按 §7.4/§7.5，真实 Host 证据是地板、消费 App 的生产调用链是要求。所以这笔债说清楚：

| 缺什么 | 归哪 |
|---|---|
| ~~凭证的钥匙串往返~~ | ✅ **已补**。`credential_*` 从 `#[tauri::command]` 抽成 `credential.rs`（命令层只剩三行转发），`crates/prologue-host-tauri/tests/credential.rs` 在**真实钥匙串**上验了写 / 按版本换 / 删 / 空字节不静默清除；四个变异全杀（含老那个「空字节当成清除」的空转） |
| Runtime 握手、能力回执、身份隔离在**真的桌面 App 里**跑一遍 | 第 15 段 · 工作台。FlyLeaf 那侧现在**没有 tests 目录** |
| 审计投影在桌面上的脱敏输出 | 同上 |

**不把这三行算进上面那 5 项的完成门**——它们各自的逻辑门确实验过了。但也不假装桌面这条路已经有证据：`[x]` 说的是「这一册的逻辑门过了」，桌面证据在这一节里单独欠着。
