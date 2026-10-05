# Runtime 质量修复与职责收敛

> 状态：completed（2026-10-02）。基线：`3f9d5ff6`。用户已授权本轮质量修复与架构防腐；本合同替代本次任务的文件 spec，进度只记在原执行队列。

## 目标与边界

完成等级为本轮涉及路径的**内部完整**：公开 SDK 入口在真实 Host 上保持权限边界，并发和部分提交不会重复执行或丢掉已接受的结果，后台进程能有界观察、取消和收口。修复审计复现的六项 P1、两项预算合同差异，排查 Chrome live 加载失败，并收紧涉及的职责边界。它们影响现役 App 已在用的执行主链，因此按用户当次目标优先于新的需求项；串行完成每个可观察结果。

保留 29 个模块、一个 npm SDK 包、已有 Host crate、公开入口名称和唯一副作用链。不修改 Archive、消费 App、提交历史或发布。不增加通用执行后端、服务定位器、第二套恢复账或进度系统。

依据：AGENTS.md §3–§7；architecture.md §3、§7–§9、§12–§13；Runtime [身份与幂等](../product/requirements/kernel/runtime/identity.md)、[能力装配](../product/requirements/kernel/runtime/composition.md)；Agent [循环与预算](../product/requirements/engines/agent/loop.md)；Memory [提炼](../product/requirements/modules/memory/extract.md)；Delivery [信封](../product/requirements/modules/delivery/envelope.md)；Workspace [命令](../product/requirements/modules/workspace/command.md)。稳定规则同步到对应模块 README/需求分册。

## 分步行为、写主人与验收

1. **循环能力边界。** App → startAgentRun → Session → 选定 AgentLoop/执行后端，只得到四方法、仅允许 model 通道的 ModelNetworkPort 独立对象；文件、凭据、命令、授权与派出栅栏不进入该对象。方法委托保留 Host 的 this，终态关闭本轮网络窄口，句柄只允许本 Run 使用。plan/空工具名单下直接写盘不可达；正常模型调用仍能完成。
2. **幂等命令。** Runtime 拥有键账，Host CAS 先确认唯一执行权再调用回调。同键不同内容冲突；完成后回放；已占用而结果未知的键明确拒绝自动重执行。回调失败或结果保存失败不得释放键并默默重跑；新记录使用无歧义的命令/键地址并保存二者身份，避免点号拼接把不同命令误当同一键。旧无歧义完成记录仍可读；缺少身份且点号寻址有歧义的旧记录需对账，不猜测归属或自动重放。并发、跨 Runtime 与重开均验证回调最多执行一次。
   真实多进程探查确认 Node Host 的 CAS 尚未原子化（4 个进程对同一版本全部提交成功）。本轮同时修复 Node/Native 存储：同一记录的版本检查与写入由 Host 的独占文件声明覆盖，批次先占全体记录再写。声明由 OS 的 exclusive-create 裁决，正常返回释放；崩溃遗留不按时限自动抢占，下一次写明确冲突/需对账，不能把未知写当成可重放。读口仍可检查已提交事实，无新增 Runtime 恢复账。
3. **记忆候选。** Memory 仍是正式记忆唯一写主人。接受/晋升有稳定的候选到条目的关联；并发和候选状态保存失败后的重试不会新建第二条记忆；重开后能恢复原条目与批准来源。未批准仍零正式写入，同候选竞争的决定不得互相覆盖。
   唯一写入口 `MemoryStore.write` 增加可选 `idempotencyKey`，碰撞范围为 scope × owner × key；候选使用自己的稳定 id。正式记录保存最初输入的规范表示，重试只回原条目，内容或批准来源不同明确拒绝，删除后不得复活。有键记录清除正文时保留同一条 Host 墓碑的身份（不留正文或原始输入），不另建键账；无键清除保持原物理删除。底层行写增加可选期望存储版本，创建使用 0，由 Host CAS 保证；候选箱串行处理决定，正式记录成功而候选保存失败时可补交候选状态。无键的普通写入保持原语义。
   正式写入前先 CAS 保存候选的决定（公开状态仍 pending，不伪造已接受）；丢弃/过期不能覆盖已开始的决定。行读取带存储版本 at，候选每次决定重读并按该版本提交；同一决定可恢复，换正文、批准来源或并入目标明确拒绝。跨 Runtime 验证接受与丢弃竞争，不能只依赖进程内队列。
4. **子任务回灌。** Delivery 拥有信封状态，父 Session 拥有注入队列。已接受但尚未写入 Session 的信封可重试；写回成功后才标完成。相同 envelope 注入幂等，临时失败后补投一次，取消/让出/叫醒路径保留原控制语义。
   Session 将注入回执与队列一起提交，消费后仍保留 envelope/beforeRun 回执；重试或重开不能再注入已消费的信封。子任务写回允许重试 accepted 信封，Session 提交确认后才 complete，完成标记与在途去重分别处理。下一次父 Agent 开跑前修复已接受但未完成的注入，使报告在真实下一轮进入上下文。预检/开始记录失败时不清注入队列。Session 在唯一写链里准备开跑，跨实例消费须确认本次读取的信仍在队列；竞争落败在派模型前失败并撤销未派出的开始记录。回放等待该 Run 的已开始终态提交，不把尚在保存的终态当成不存在；提交失败由原事件账失败口报告，回放仍只消费已提交事实，保持原公开失败码。取消请求当场关模型窄口，已准备或迟到准备不能在取消之后继续派出。
5. **Rust 进程输出。** 真实后台与交互进程同时排空 stdout/stderr，读取时有界保留；UTF-8 解码、截断和游标合法且不会 panic。取消杀进程树，结束如实报告退出码，失败仍可观察。输出量超过管道容量及多字节跨上限须真实复现。
6. **预算。** Agent 是每 Run 的预算主人。设置 maxCost 后未知费用不能继续发出下一次请求；maxWallClockMs 约束在途模型调用、退避和后续派出，到期以 AGENT_BUDGET_EXCEEDED 收口并取消实际网络。墙钟由 Agent 的单一定时器裁决，并关闭在途网络；Host 保留 App 自己的单次超时，二者以先到者为准，不把墙钟剩余另抄成 Host 请求超时造成两个钟竞争；未设预算保持原行为。
7. **职责与装配。** Runtime 装配阶段只消费已构造的阶段输入，去掉用完整强转掩盖尚未装配成员的做法。Rust 文件修改/检查点与进程生命周期分开，原调用链和 Host 强制保持。其他热点按独立生命周期与写主人评估并收敛职责混杂，不以行数作为唯一标准。
8. **浏览器验证。** 用当前 Chrome/CDP 的实际目标和导航状态定位加载失败；修复夹具的错误目标选择、就绪或清理问题，保持测试真实页面与真实传输断言。

## 四层归属

不可配：单一写主人、能力最小化、副作用单链、Host 最终强制、幂等不重放未知执行、合法 UTF-8、有界输出。可替换：已有 agent-loop/执行后端、Host、协议 adapter；本轮无新槽。App 继续传入现有 budget、timeout、posture、工具名单和记忆晋升策略；默认仍归所属模块。终端用户的批准、候选接受和恢复决定归消费 App UI，SDK 只接决定和发状态/回执。

## 修改落点与验证

允许路径：composition/core、runtime/core、agent/core、memory/core、session/core、delivery/core（仅相关收口）、host/core/plugin 的相关边界；现有 Rust Host crate 的 mutation/进程/检查点、storage 与入口；对应模块 README、需求分册、原执行队列；packages/sdk/test、其 Chrome 夹具、Rust tests。发现需要改变公开类型/状态/错误时先更新该模块合同和本合同，再实现。

每步先补能发现原错误的定向回归，运行现有相邻测试；文件/存储/进程/取消恢复走真实 Node Host 或 Rust 生产实现。命令：`pnpm exec tsc -p tsconfig.typecheck.json --noEmit`；`pnpm --filter @prologue/sdk build`；`pnpm exec vitest run packages/sdk/test --maxWorkers=4`；`cargo test --offline -p prologue-host-tauri`（crates/）；`git diff --check`。最终在干净安装包上复验相关公开入口。缺失真实 Provider 或完整桌面 App 验证时明确注明范围，不能用局部证据宣称可发布。

## 验收结果

本轮涉及路径达到上述内部完整目标；以下八项均已核对生产 diff 和行为回归。没有新增模块、槽、npm 包或第二套执行核。

| 验收项 | 结果与证据 |
|---|---|
| 循环能力边界 | 通过。`agent-loop-boundary.live.test.ts` 经公开入口、真实 Node Host 验证独立冻结的模型窄口、文件能力不可达、非 model 通道与其他 Run 句柄拒绝、终态后零派出；正常模型调用与取消回归通过。 |
| 幂等与跨进程 CAS | 通过。`runtime-idempotency.live.test.ts` 验证同键竞争、部分副作用失败、结果提交失败、重开回放与旧格式歧义；`host-storage-concurrency.live.test.ts` 和 Rust `storage_concurrency.rs` 用独立 OS 进程验证唯一获胜者、批次先占写权、SIGKILL 后不抢占未知写。 |
| 记忆候选 | 通过。`memory-candidate-settlement.live.test.ts` 验证并发决定、正式写成功而候选提交失败后的重开补交、改变原输入拒绝、更新不改首次输入、清除后原键不能复活；真实加密存储中只有一条正式记录。 |
| 子任务回灌与 Session | 通过。`subagent-writeback.live.test.ts` 验证临时落盘失败补投、下一轮真正消费、预检失败保留报告、同实例及跨 Runtime 竞争只消费一次、失败竞争不留未派出的 Run；现有回放、取消与事件账失败码保持。 |
| Rust 进程输出 | 通过。`processes.rs` 的 15 项真实进程测试覆盖双管道超容量、多字节跨块/上限、非法游标、早期输出、退出码、交互输入与取消进程树；文件修改的 7 项测试保持。 |
| 费用与墙钟预算 | 通过。`agent-budget.live.test.ts` 的 8 项真实 Node/HTTP 回归覆盖未知费用停止后续请求、在途请求取消、重试退避、App 更短超时与 Host 读钟回执延迟。独立安装包再次验证墙钟耗尽稳定返回 `AGENT_BUDGET_EXCEEDED`。 |
| 职责与装配 | 通过。装配与 Agent 启动按实际阶段输入收窄，移除未装配完整对象的强转；Runtime 发布前访问明确失败。Mutation 从 1386 行收敛到 689 行，进程生命周期由独立 Processes 拥有。EffectChain、TaskBoard 等热点按写主人与状态机复核，保留内聚职责，不按行数机械拆分。类型及现役结构/依赖方向/公开入口守卫通过。 |
| Chrome 页面加载 | 通过。夹具创建专用 CDP 目标后显式导航并检查实际 URL/就绪状态；每例关闭自己启动的浏览器与临时 profile。真实 Chrome 的 11 项用例通过。 |

最终验证：类型检查、SDK 构建及 `git diff --check` 通过；Native 全量 97 项通过、无跳过。SDK 全量 324 文件、3658 项中 3657 项通过，1 项真实 MiniMax 角色接管用例因模型没有发起 `hand-off` 失败；未修改该断言，单独复验该文件的 3 项全部通过。前一轮全量 3657 项全部通过，之后新增读钟延迟回归也通过；不将这一记录表述为末次全量零失败。真实 Provider 用例已运行，但这一处模型调用选择仍有随机性。

SDK 打包后在仓库外独立安装，仅从 `@prologue/sdk` 与 `/node` 消费，真实磁盘/HTTP 验证能力边界、同键唯一副作用、记忆部分提交与清除、注入消费/回放及费用/墙钟预算通过。该消费 smoke 使用本机脚本化 Provider；本轮未单独运行 Flyleaf/Molis 或完整桌面 WebView 的生产联调，不能宣称整体 SDK 或消费 App 可发布。

已明确的恢复限制：崩溃遗留的 Host 写声明、已占用但结果未知的幂等键，以及无法验证归属的旧歧义地址，需要对账后再作决定；不自动夺权或重放。相关读取仍可用于检查已提交事实。未 commit、push、merge 或发布。
