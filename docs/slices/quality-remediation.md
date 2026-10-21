# 质量整改：边界修复、持续门禁与职责拆分

状态：PR 准备完成；桌面按用户要求等待实操复验（2026-10-20）。负责人：Codex。基线：023a45a。用户授权连续完成以下三阶段；本合同是本次唯一任务说明，优先于新增功能队列。

目标为涉及路径的内部完整；工程验证和真实 Host 验证分别记录，不声明外部模型或桌面体验已验收。依据 AGENTS.md、app-data 集合合同、Runtime bootstrap、Session 生命周期和导入合同及现有模块 Port。

## 范围与验收

1. **边界修复。** App → Runtime → collection / Session → 现有存储 Port → Host，写主人不变。
   - A1：header 为普通 JSON 对象，可含嵌套对象、数组、有限数、字符串、布尔值、null；拒绝非 JSON 对象、循环、裸字节及任意层级已声明敏感字段。创建、更新、批量和迁移共用检查；拒绝不写入。字段检查不是任意秘密识别器。
   - A2：旧 Session 和同类变更句柄遵守 Runtime 关闭合同；异步等待后的提交也受约束。真实交错、关闭后调用及磁盘重开证明异步准备不会在关闭后新增派出写入；清理和关闭自身必要落盘继续按已有合同完成。已经派给 Host 的 I/O 无法撤回，不承诺 shutdown 等待挂死的 Host。
   - A3：Session 导入首次写入前检查完整 Run、事件和条目，拒绝返回稳定领域错误且零新增；合法导入可回放。校验在接纳边界，投影不掩盖坏账。
2. **防腐门禁。** A4：固定质量入口和 CI，覆盖严格 TS、结构/合同/关键回归、构建及干净包消费者；公开 API 签名快照覆盖形状。A5：相对 merge-base 的复杂度和静态欠账不得增长，门禁回归证明会拒绝实际增长；清理 unused 时保留编译期断言。A6：Rust fmt/clippy 通过；活文档链接与已确认过期装配需求修正。只准备本地 CI 配置，不改远端保护。
3. **职责收敛。** A7：按图约束/尝试接续、策略审批/派出回执、Session 状态/输入/账本、子任务编排/装配划分完整职责，收敛 createTaskBoardStore、createEffectChain、makeSession、subagentDispatcher；每次拆分前明确状态 owner 和窄依赖。保留29模块、公开合同、单一写主人和副作用链；不按行数机械搬函数。

允许路径：现役 packages/sdk/src、packages/sdk/test、scripts、工程配置、.github/workflows、crates（卫生修改）、相关 docs 与模块 README。禁止修改 grok、Archive、Molis Work、目录位置、Git 历史；原阶段不提交、推送、合并或发布；2026-10-20 用户新增授权：复验后创建 PR 并合入 main，仍不发布包。不新增产品功能、发布包或通用执行框架。

硬边界不可配置；已有 Host/模块 Port 保持可替换；App 继续提供数据和装配选择；本轮无新增用户配置。

## 验证与记录

按阶段运行定向 `pnpm exec vitest run`、`pnpm exec tsc -p tsconfig.typecheck.json --noEmit`、`pnpm build`，最终运行固定质量入口。原生检查使用 `cargo fmt --manifest-path crates/Cargo.toml --all -- --check` 与 `cargo clippy --manifest-path crates/Cargo.toml --workspace --all-targets --offline --locked -- -D warnings`。真实 Node Host 三项回归、磁盘恢复、构建后离线安装消费者必须跑；阶段间复用未受后续改动影响的证据。

| 验收 | 结果与证据 |
| --- | --- |
| A1 | 通过。创建/批量/迁移共用递归 header 检查；真实 Node Host App-data 17 项含嵌套合法值、敏感字段、拒绝和磁盘重开。 |
| A2 | 通过。旧句柄关闭后拒绝；条目等待时钟、归档等待旧版本读取两种真实交错均拒绝后续提交，归档检查 Host 零写且重开仍 active。正常停放/结算与挂起 Host 恢复回归通过。 |
| A3 | 通过。完整包接纳检查、非法事件/条目/Run 零新增；合法导入可回放。干净安装消费者验证同一公开入口。 |
| A4 | 通过本地验证。`pnpm quality` 退出 0：严格 TS、构建、公开 API 形状、67 文件 678 项回归、离线安装消费者、fmt/clippy 全通过。随后新增归档交错回归 3/3 通过（其中两项重复已跑场景）；最终类型检查通过。CI 配置已写入，未推送，未声称远端已运行。 |
| A5 | 通过。相对 merge-base 023a45a 的增长检查通过；4 项门禁回归证明同名 API 形状变化、既有/新增复杂度、静态欠账和重复搬迁能被拒绝。unused 开启于生产构建，既有编译期断言保留。 |
| A6 | 通过。368 份活文档链接检查、Rust fmt 与 clippy `-D warnings`；15 个原生 Host 集成目标共 104 项通过，覆盖磁盘/CAS/多进程竞争、命令、租约、工作区、检查点和 MCP 等。6 个既有多参数入口使用带原因的 expect 保留线协议，无全局 lint 放宽。 |
| A7 | 通过。四个入口按下述职责拆分，原写主人/派出链保留；公开 API 差异仅内部声明位置及导出修饰，结构/Host 调用边界/恢复回归通过。函数体行数（仅辅助观察）TaskBoard 1223→37、Effect 1130→656、Session 924→678、子任务派出 809→575；剩余生命周期逻辑不以行数为由继续拆散。 |

验证日志保留于本机 `/tmp/prologue-final-quality.log`、`/tmp/prologue-close-interleaving.log`、`/tmp/prologue-rust-host-tests.log`。最后一次只改 surfaces 排版后的类型及增长检查也通过。未提交、推送、合并或发布；grok 与 Archive 未改。

边界：全量初跑 368 文件中 363 通过，5 文件失败。本轮引入的摘要错误消息和存储无限排空已修正并定向重验；真实模型的 board-shared、character-persona，以及 macOS 桌面操作失败，原因未确认，不计为通过。固定门禁只声明其覆盖的工程及真实 Host 路径，不能代替外部模型/桌面验收；本次不声明整个产品可发布或一骏已验收。

### 第三阶段职责与写主人

TaskBoard：板仓库仍独占内存图、CAS、串行写链和持久化；图编辑、进展、执行尝试、等待接续经同一个窄仓库口提交，不新增存储。Effect：同一条链持有状态与持久化；拆出授权规则的生命周期和派出/对账，批准仍通过原 pending/effect 原子提交。Session：Session 记录与 Run 账仍由原写链拥有，App 条目/元数据与目标回退按各自完整职责组织。子任务：工作区/节点放置、启动与终态收口分别组织，装配根只连接这些职责，原关系登记和启动屏障不变。拆分保持输入输出、错误、微任务与提交顺序；定向恢复回归及固定门禁验证。

### 真实模型与桌面补充整改

用户要求关闭上轮留下的三个失败项。A8：真实模型完成任务板规划/跨角色进展和子任务角色说明验证，不改成 mock，不绕过任务节点绑定。A9：真实 macOS 计算器切换、点击、输入、按键及截图通过，保留人正在操作、锁屏和非目标窗口的拒绝。按当前调用链区分失效测试装配、驱动错误和产品回归；复现后修复，定向真实测试及相关合同回归通过，再更新最终结果。仍不提交/推送/发布。

补充结果：

- A8 通过。旧用例没有给 Run 绑定任务节点；现行 `BOUND_ONLY_TOOL_NAMES` 因此不向模型提供 board-plan/dispatch-subagent。使用现有 `bound(runtime)` 装配，保留真实 Provider 和所有原业务断言。两个文件 6 项真实测试通过（目标的子任务/板用例无重试；既有角色接管用例重试一次）。
- A9 未完成。单独重跑时原计算器路径通过：切换 completed、旧观察零动作、点击 7、输入后 9、清除后 0、PNG 81046 字节；原失败本次未重现，根因仍未知。另一个拒绝切换用例因“就绪后用户再次输入”在 observe 上报 person-present，已将初始只读观察改为有界重等（不重试动作、不放松拒绝），并保留 JXA stderr 和切换驱动错误用于下次定位。该修改尚未真实桌面复验。
- 用户明确要求“稍后再跑桌面测试”，因此此后暂停所有桌面实操，不把未跑记为通过。续作时先确认桌面时段，再运行 `pnpm exec vitest run packages/sdk/test/desktop-computer-use.live.test.ts`，核对 6 项真实桌面用例全部运行（“这台机器跑不了”分支在 macOS 应跳过），若再次切换失败依原始驱动诊断修复。
- 不触碰桌面的相关协作、角色、子任务和 UI 合同回归：8 文件 153 项通过；另 subagent-depth 13 项通过。类型检查通过。日志：`/tmp/prologue-model-fixed.log`、`/tmp/prologue-desktop-remaining.log`、`/tmp/prologue-remaining-contracts.log`。本轮仅改测试装配、桌面测试驱动诊断和本任务说明，未修改生产语义。

### PR 前复验

用户已授权复验后创建 PR 并合入 main。固定入口再次通过（67 文件 679 项、构建、API/增长/文档、离线消费者、Rust fmt/clippy），main 与本地基线一致。桌面保护项通过；计算器复验先被输入中断，定向再跑时切换成功后 observe 返回 person-present。未把这两轮记为计算器通过，正在等待明确的空闲时段。清理了上轮职责搬迁后遗留的无所属注释，无行为变化。

用户再次明确“暂时不方便”操作桌面。先创建草稿 PR 供审阅，桌面项通过前不合并；已有 main 合并授权保留，恢复后不重复索取。
