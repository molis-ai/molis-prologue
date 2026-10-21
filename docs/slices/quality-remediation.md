# 质量整改：边界修复、持续门禁与职责拆分

状态：A1–A9 本地验证通过（2026-10-20），PR #58 按用户授权合入 main；CI 账单不作为本次合并门槛。负责人：Codex。基线：023a45a。用户授权连续完成以下三阶段；本合同是本次唯一任务说明，优先于新增功能队列。

目标为涉及路径的内部完整；工程验证和真实 Host 验证分别记录，真实模型和桌面实操证据如下，不代替一骏本人验收。依据 AGENTS.md、app-data 集合合同、Runtime bootstrap、Session 生命周期和导入合同及现有模块 Port。

## 范围与验收

1. **边界修复。** App → Runtime → collection / Session → 现有存储 Port → Host，写主人不变。
   - A1：header 为普通 JSON 对象，可含嵌套对象、数组、有限数、字符串、布尔值、null；拒绝非 JSON 对象、循环、裸字节及任意层级已声明敏感字段。创建、更新、批量和迁移共用检查；拒绝不写入。字段检查不是任意秘密识别器。
   - A2：旧 Session 和同类变更句柄遵守 Runtime 关闭合同；异步等待后的提交也受约束。真实交错、关闭后调用及磁盘重开证明异步准备不会在关闭后新增派出写入；清理和关闭自身必要落盘继续按已有合同完成。已经派给 Host 的 I/O 无法撤回，不承诺 shutdown 等待挂死的 Host。
   - A3：Session 导入首次写入前检查完整 Run、事件和条目，拒绝返回稳定领域错误且零新增；合法导入可回放。校验在接纳边界，投影不掩盖坏账。
2. **防腐门禁。** A4：固定质量入口和 CI，覆盖严格 TS、结构/合同/关键回归、构建及干净包消费者；公开 API 签名快照覆盖形状。A5：相对 merge-base 的复杂度和静态欠账不得增长，门禁回归证明会拒绝实际增长；清理 unused 时保留编译期断言。A6：Rust fmt/clippy 通过；活文档链接与已确认过期装配需求修正。只准备本地 CI 配置，不改远端保护。
3. **职责收敛。** A7：按图约束/尝试接续、策略审批/派出回执、Session 状态/输入/账本、子任务编排/装配划分完整职责，收敛 createTaskBoardStore、createEffectChain、makeSession、subagentDispatcher；每次拆分前明确状态 owner 和窄依赖。保留29模块、公开合同、单一写主人和副作用链；不按行数机械搬函数。

补充验收（用户要求修复原真实用例失败）：A8：真实 Provider 完成任务板规划/共享进展和子任务角色说明，不改成 mock、不绕过节点绑定。A9：真实 macOS 计算器切换、点击、输入、按键、截图通过；保留人在操作、锁屏、旧观察及非目标落点的拒绝。

允许路径：现役 packages/sdk/src、packages/sdk/test、scripts、工程配置、.github/workflows、crates（卫生修改）、相关 docs 与模块 README。禁止修改 grok、Archive、Molis Work、目录位置、Git 历史；原阶段不提交、推送、合并或发布；2026-10-20 用户新增授权：复验后创建 PR 并合入 main，仍不发布包。不新增产品功能、发布包或通用执行框架。

硬边界不可配置；已有 Host/模块 Port 保持可替换；App 继续提供数据和装配选择；本轮无新增用户配置。

## 验证与记录

按阶段运行定向 `pnpm exec vitest run`、`pnpm exec tsc -p tsconfig.typecheck.json --noEmit`、`pnpm build`，最终运行固定质量入口。原生检查使用 `cargo fmt --manifest-path crates/Cargo.toml --all -- --check` 与 `cargo clippy --manifest-path crates/Cargo.toml --workspace --all-targets --offline --locked -- -D warnings`。真实 Node Host 三项回归、磁盘恢复、构建后离线安装消费者必须跑；阶段间复用未受后续改动影响的证据。

| 验收 | 结果与证据 |
| --- | --- |
| A1 | 通过。创建/批量/迁移共用递归 header 检查；真实 Node Host App-data 17 项含嵌套合法值、敏感字段、拒绝和磁盘重开。 |
| A2 | 通过。旧句柄关闭后拒绝；条目等待时钟、归档等待旧版本读取两种真实交错均拒绝后续提交，归档检查 Host 零写且重开仍 active。正常停放/结算与挂起 Host 恢复回归通过。 |
| A3 | 通过。完整包接纳检查、非法事件/条目/Run 零新增；合法导入可回放。干净安装消费者验证同一公开入口。 |
| A4 | 本地通过。最终 `pnpm quality` 退出 0：严格 TS、构建、公开 API 形状、67 文件 679 项回归、离线安装消费者、fmt/clippy 全通过。CI 已提交，但账单问题导致作业未启动，不声称远端通过。 |
| A5 | 通过。相对 merge-base 023a45a 的增长检查通过；4 项门禁回归证明同名 API 形状变化、既有/新增复杂度、静态欠账和重复搬迁能被拒绝。unused 开启于生产构建，既有编译期断言保留。 |
| A6 | 通过。368 份活文档链接检查、Rust fmt 与 clippy `-D warnings`；15 个原生 Host 集成目标共 104 项通过，覆盖磁盘/CAS/多进程竞争、命令、租约、工作区、检查点和 MCP 等。6 个既有多参数入口使用带原因的 expect 保留线协议，无全局 lint 放宽。 |
| A7 | 通过。四个入口按下述职责拆分，原写主人/派出链保留；公开 API 差异仅内部声明位置及导出修饰，结构/Host 调用边界/恢复回归通过。函数体行数（仅辅助观察）TaskBoard 1223→37、Effect 1130→656、Session 924→678、子任务派出 809→575；剩余生命周期逻辑不以行数为由继续拆散。 |
| A8 | 通过。旧用例未给 Run 绑定任务节点，现行工具合同因此不暴露 board-plan/dispatch-subagent。改用现有 bound(runtime) 装配；两个文件 6 项真实 Provider 测试通过，目标的板/子任务用例无重试，既有角色接管用例重试一次。 |
| A9 | 通过。6 项真实桌面测试全运行通过；仅非 macOS 分支跳过。切换 completed，旧观察零动作，非目标落点拒绝且动作数不增，点击 7、输入后 9、清除后 0，PNG 81046 字节。相关桌面合同 80 项通过；随后独立冷启动复验同一路径再次通过。 |

### 职责与写主人

TaskBoard：板仓库仍独占内存图、CAS、串行写链和持久化；图编辑、进展、执行尝试、等待接续经同一个窄仓库口提交。Effect：同一条链持有状态与持久化；拆出授权规则的生命周期和派出/对账，批准仍通过原 pending/effect 原子提交。Session：Session 记录与 Run 账仍由原写链拥有，App 条目/元数据与目标回退按完整职责组织。子任务：工作区/节点放置、启动与终态收口分别组织，装配根连接这些职责，原关系登记和启动屏障不变。

### 桌面根因与验证边界

冷启动曾出现 Calculator 已有进程和窗口，但前台仍为 Finder；测试驱动改为启动后等待目标进程，重查会话安全状态，再激活并置前台，依旧核对实际前台身份。测试有界等待窗口编号和只读观察，不自动重试点击/输入。

随后定位落点误判：计算器前台及按键坐标正确，但 CGWindow 表里的 Dock 透明全屏矩形在计算器之上，矩形扫描把落点归给 Dock；同坐标的系统 AX 命中测试返回 Calculator PID。驱动改用 [AXUIElementCopyElementAtPosition](https://developer.apple.com/documentation/applicationservices/1462077-axuielementcopyelementatposition) 的系统级命中结果，再核对 PID。查询失败一律拒绝，未按应用名豁免 Dock。真实用例同时验证非目标落点零注入和计算器按键成功。临时窗口列表诊断已移除，保留必要驱动错误。

初次全量 368 文件中有 5 个失败文件：本轮引入的摘要消息/存储无限排空已修正并定向重验，原两个真实模型文件和桌面文件也已按 A8/A9 修复重验。未再次运行整个混合外部环境的 368 文件全集；不把固定质量集等同于全集或产品可发布。

本地日志：`/tmp/prologue-pr-quality.log`、`/tmp/prologue-rust-host-tests.log`、`/tmp/prologue-model-fixed.log`、`/tmp/prologue-desktop-safe-hit.log`、`/tmp/prologue-desktop-contracts-final.log`。额外协作/角色/UI 合同 153 项、subagent-depth 13 项已通过。类型、增长和文档检查通过。

### Git 与远端

PR：[molis-ai/molis-prologue#58](https://github.com/molis-ai/molis-prologue/pull/58)。用户明确授权本地复验通过后直接合并，CI 账单暂不处理。GitHub Actions 39538762080 因账户付款/额度问题未启动任何步骤；未修改账单或仓库保护。未发布包，未改 grok 或 Archive。
