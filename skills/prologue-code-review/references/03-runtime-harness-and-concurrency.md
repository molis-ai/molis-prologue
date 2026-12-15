# 三、29 模块运行内核、四层可配、副作用单链与并发恢复深审

本分册核查 Prologue 作为无 UI Agent Runtime SDK 的架构骨架、四层可配与插件槽模型、副作用与对账状态机，以及异步并发交错下的正确性。对照 [`docs/product/architecture.md`](../../../docs/product/architecture.md)（含 §16）与对应模块 `README.md` 核查。

---

## 1. 封闭 29 模块、层边界与窄口装配

1. **封闭结构与层方向**：
   - 核实未私增第 30 个模块、未建空 `core/`/`api/`/`plugin/` 目录、每个模块 `README.md` 顶部均保留 `> 层：<层名>` 声明；
   - 核实跨模块仅经 `core/index.ts`（除 `composition -> plugin/` 与 `testing -> host/core/workspace-path.ts` 两处点名例外）、内核层不依赖上层、模块层不依赖引擎层、全图 Tarjan SCC 无环（含 `import type` 与动态 `import()`）；
   - 核实 `composition/core/` 只负责装配与生命周期协调，未再次堆积领域状态机；纵向场景零独立包与第二套执行循环。
2. **窄口 Port 与消费面收窄**：
   - 核实域模块（如 `agent/core/loop-*`、`session/core/run.ts`、`workspace/core/root.ts`）只拿最小所需 Port，不拿整个 `PrologueHost`；
   - 核实消费 App 拿到的门面是运行时真正收窄的对象（`AppResources`、`AppEffects`、`AppDelivery`、`AppBackground`、`AppWaits`、`AppBoards`、`runtime.subagents`、`runtime.collections` 等），统一执行 `Object.freeze` 并在写入口上挂载生命周期就绪守卫（`assertReady`），而非仅靠 TypeScript 类型省略掩盖可从 JS 触及的内部写口；内部编排与关机路径须直接调用内部 `scope.*` 主人，不得穿透公开 `runtime.<getter>` 误触就绪或能力守卫。

---

## 2. 四层可配、插件槽与三级装配

1. **优先级链与配置快照**：
   - 核查配置优先级无例外：`硬边界 › 组织与项目地板 › App 显式 config › 场景包 config › 模块默认`；
   - `ModuleConfig` 精确落在 16 个模块键（不含 `host`），默认值归各模块 `DEFAULT_*`，`composition/core/config.ts` 只引用不抄数；`createRuntime` 握手前同步深拷贝配置（防调用方后续修改原对象漂移），超界配置走安全夹紧与开发期诊断而非越权拒跑。
2. **闭集 `SLOT_NAMES` 与官方标准默认件**：
   - 核查全部 12 个 App 槽（`model-protocol` / `tool-executor` / `guardrail` / `hook-transport` / `context-pack` / `agent-loop` / `context-compaction` / `collaboration` / `document-parser` / `exporter` / `memory-extractor` / `memory-recaller`）+ `createRuntime({ host })` 注入；
   - 核查未装配或显式 `disabled` 的槽是否明确不可用且零外部副作用，**绝不静默回落到默认件**；槽实现绝不可绕过五条硬底线或副作用单链；`guardrailOnError` 默认 `"trip"`（`"allow"` 时放行跳过），`exporter` 抛出仅记 `exporter-failed` 不改写业务结果，事后观测 Hook 默认异步非阻塞不杀业务。
3. **三级装配与每 Run 冻结**：
   - Runtime（`createRuntime` 冻）→ Session（场景包 `packId` + 动态工具，每 Run 开跑时快照，换装仅影响后续 Run）→ Run（当次覆盖如 `runTool` 开跑即冻）；
   - 重启恢复通过 `packResolver` 还原 `{ pack, tools }`，无法还原时会话仍可打开、缺失工具报不可用；以可选 `rootRef` 取代三态 `workspace` 模式，无 `rootRef` 时仅工作区工具不可用，Skill/MCP/Sources/Artifacts/场景包/动态工具/子代理照常可用。

---

## 3. 副作用单链、对账态与并发交错深审

在每一个 `await`、流式回调、队列、批提交与跨进程边界构造并发交错反例：

1. **副作用单链（`prepare → policy/approval → dispatch fence → execute → receipt`）**：
   - 核实准备阶段零写入；审批精准绑定提案指纹；`tool-before` 钩子只能加严，改参后必须重算 `replayKey` 与指纹并重跑预检/求值；`ONE_SHOT_READS`（`board-open`、`await-commands` 等）严禁并发投机；
   - 核实 Host 派出栅栏（`openDispatch`/`settleDispatch`）保证同指纹动作在并发交错与重启恢复下最多真实执行一次；
   - 核实 `ask-user` `authorized` 永为 `false`（问答回答绝不授权 Effect）、默认无等待截止时间（工具超时不吞用户思考时间）；`ui-control` `prepare(..., assertCurrent)` 同步围栏与 `detach`/`close` 生命周期边界不删除历史 Effect/Pending/Resource 事实。
2. **对账态（`reconcile-required`）与子树止写**：
   - 核实仅已派出且回执真丢失的外部写（含非 `ownerGated` 写超时、`code-mode`/`recipe` 与工具后置回调/写后检查内部未知写）进入 `reconcile-required` 且永不自动重放（延迟回调期间保持未知写追踪存活并原样向上传播 `EFFECT_RECONCILE_REQUIRED`）；纯只读、问答过期与纯流式中断绝不误进对账；
   - 核实落盘失败时的真值保护（已知完成落盘失败记 `ledger-write-failed` 按 Host 栅栏恢复，真未知落盘失败仍留对账）；每条对账路径必配有效核销出口（`person-confirmed-happened` / `proven-not-happened` / `resolveUnreadable`）；
   - 核实任一子代理（含孙级）出现未知写时暂停整棵会话树的所有非只读写入与模型分叉直至核销。
3. **取消 / 撤权零写入与迟到结果隔离**：
   - 核实 `onRevoked` 同步生效并立即阻断未派出动作、中止运行中 Run、触发派发前围栏拦截；
   - **必查竞态**：**撤权后立刻重新授权（revoke → immediate re-grant）**时，撤权前已在途的旧动作/旧 Run 仍必须失效、绝不借新授权写盘；`applyRemember` 等待 `recordGrant` 绑定 `grantId` 后再唤醒，期间撤权当场拒绝；
   - 核实终态/已取消/换代 Run、已归档/已清除会话与已关闭交互进程彻底隔离迟到模型帧、迟到工具观察、迟到 `stdin` 写入与迟到续跑（`continuationCoalesceMs` 取消/撤权/归档零派发）；
   - 核实正常完成、报错、取消、`createRuntime` 装配半途失败回滚与 `runtime.shutdown()` 五条路径上定时器、监听器、流、进程组、文件句柄与待提交批次均精确排空释放；每处与超时/取消竞速的 `Promise.race` 必须为落败分支挂 `.catch(() => undefined)`（防 Node 24 致命 `UnhandledPromiseRejection`）；
   - 核实跨会话交接/迁移不携带前驱版本号进入新 `version = 1` 版本空间；并发幂等校验以可变状态追踪真实重放而非依赖 `await` 前的 `prior` 初始快照；无截止时间的轮询通道遭遇瞬时存储/时钟错误时按重试退避处理，绝不单次失败即永久放弃。

---

## 4. Agent 循环、子代理、TaskBoard、压缩与记忆专项

- **请求重试与逐次授权**。沿调用链核对同一逻辑调用只有一层负责重试。首次、重发、切换目标均在实际派发前把当次目标和可用的失败原因交给 App 复核。检查等待期间取消、权限变化、部分输出和结果未知时能否阻止后续发送。每次派出应先独立结算，再决定是否继续。
- **Agent 循环与工具**：检查流式失败已发出 `tool-call` 时补齐未执行占位结果、取消当前工具索引前刷盘 `turn-changes`、`session-stop` 钩子后复查停止态、重复调用/失败仅写入上下文提示不自动杀 Run、`resolveCheck` 写后检查沿工作区策略链执行且普通模型工具与异步钩子不参与选择。
- **子代理、TaskBoard × SessionObjective × Clean Handoff**：
  - 子代理默认单调继承父级冻结授权与挂载（只收窄不扩权，跨根绝不传播 `projectTrusted`）；
  - 任务板每格独立行 + 头与格原子批提交 CAS + 单格坏行隔离（`stored-row-skipped`）；`SessionObjective` 四态优先级（`park > stalled > continue > met`）；`handoffSession` 仅交接未完成格与输入队列头并递增代次；`waits.arm` 支持无 `deadlineMs`，已终态结果后挂 wait 立即 `satisfied`（RR-10），命中 `archived` 会话绝不新起 Run（RR-11）；已退役固定 `Goal`/`Heartbeat`/`Planner` 无残留。
- **上下文打包、KV-Cache 与压缩**：
  - 静态前缀与工具面跨轮字节稳定；压缩遵循显式 `maxSummaryBytes` 或窗口与严格缩短条件，绝不因 SDK 写死字符数静默裁中段；`beforeCompaction` 报错/超时不阻断压缩；压缩与 `context-data` steer 绝不把不可信数据提权为指令，跨会话摘要显式标 `source: "cross-session"`；冷压缩重启后以同一复原投影核算字节。
- **单表长期记忆（`MemoryRecord`）**：
  - 单表 `candidate | active | disabled`；`memory-extractor` 只产草稿不写正式库、模型永无 accept 工具；`candidate → active` 经人或 App 策略按引用+版本原子提交；召回按每作用域 `restrictions.scopes` 独立过滤且正文保持不可信数据包装；`HARD_SECRET_PATTERNS` 防真密钥入库且不误杀普通开发文本。
