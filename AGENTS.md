# Prologue 开发协议

本文是 Prologue 仓库的长期行为宪章与高频执行手册。详细槽位表、三级装配、配置树与完整架构边界见 [`docs/product/architecture.md`](docs/product/architecture.md)。

## 1. 这是什么

Prologue 是嵌入各类 AI 应用的无 UI Runtime SDK。消费 App 拥有 UI、产品对象与交互；Prologue 负责 AI 安全、可靠、可观察执行（Harness 工程：将模型、工具、副作用、人工决定、取消与恢复纳入同一可控、可观察、可对账的执行笼）。用法由薄到厚皆可成产品：① 安全调模型 → ② 有限结构化 AI 函数 → ③ 大图/长文/有界工具/Skill/MCP → ④ 开放 Agent（项目读写、审批、命令、多步编排）。

默认**插件优先**：内核保持薄，能力按需装配；未装配能力明确不可用且外部副作用为零；可装配件永不可关闭硬安全边界。

## 2. 五条硬安全底线、三问准入与限制前移（硬红线）

SDK 执行笼**只用于硬守不可退让的五条安全底线**（永不可配掉、永不可被插件或消费 App 绕过）：

1. **密钥只进不出（Secret Isolation）**：API Key、OAuth Token 与原生凭据留在原生 Host 钥匙串（Node Host 为同进程开发/headless Host，密钥仅留 Host 闭包，见 `packages/sdk/src/host/README.md`），永不进 JS 返回值、模型上下文、事件、日志、导出或报错；取消即清零飞行中 `useTokens`；MCP OAuth 与模型密钥分槽。
2. **Host 路径、SSRF 与命令注入边界（Host Hard Cage）**：`realpath` + `O_NOFOLLOW` 硬拦 `../` 与符号链接逃逸；硬保 `~/.ssh`、真私钥（非 `.pub`）、真 `.env`（非 `.env.example`）与 `.git` 核心对象库；默认拦 `169.254.169.254` 与未授权内网探测，重定向逐跳复验且跨源剥认证头；严禁 `shell: true`，硬拦 `LD_*`/`DYLD_*`/`NODE_OPTIONS`/`RUBYOPT`/`PERL5OPT` 与 `.`/相对 `PATH`；OS 命令隔离（macOS Seatbelt / Linux `bwrap`+seccomp / 无隔离须显式知情同意 + 受控 `commandHosts` 中继）；Git 安装保留 `SAFE_GIT_FLAGS`（`core.hooksPath=/dev/null`）；OAuth 仅回环回调 + `state`/PKCE。
3. **不可逆外部写副作用单链与真未知不自动重放**：外部写动作统一走 `准备 → 策略 / 审批 → 执行 → 回执` 单链（钩子只加严、改参重算指纹）；仅确实存在已派出且回执真丢失的外部写副作用时才入对账态，纯只读、问答过期、纯流式中断绝不推进对账态。
4. **单一写主人、跨作用域隔离、取消/撤权零写入与迟到结果隔离**：跨 App/项目/作用域强隔离；取消/撤权/停用/清除后立即阻断后续业务写盘；已终态/取消/换代 Run 不被迟到流或工具结果改写；子代理与场景包默认继承父级与同域已启用能力（只禁越权扩权与跨作用域，绝不静默清零父权或叠二次白名单）。
5. **指令与不可信数据来源分级**：工具观察、外部网页、召回记忆、子代理结果与 MCP Resource/Prompt 保持不可信数据级，不提权为系统指令；模型永不自批正式记忆入库。

### 运行期限制三问准入门槛（`D-59`）

任何改动想在运行期新增拦截报错、超时强杀、确认弹窗、只读锁、冷却死区或拒存/拒装规则，作者与评审**必须书面通过三问**，任一不成立即驳回：
1. 是否直接守住上述五条硬安全底线之一，或防范真实不可逆外部损毁？
2. 能否前移至开发规范、TypeScript 严格类型、构建期检查 CLI 或开发期非阻断诊断？
3. 能否改为「默认宽松放开 + 安全夹紧/求交降级/撤销提示」，或交由消费 App 统一权限服务处理？

### 限制前移、授权长期有效、原语解耦与零死代码（详参 `architecture.md` §16.1）

- **宽容与不干涉**：仅安全越界 `fail-closed`；非安全偏差、未知扩展键、单条损坏历史记录优先宽容解析、剥离/夹紧、单条隔离跳过；不把同进程可信消费 App 当敌对攻击者；SDK 不替消费 App 或插件做产品判断。
- **授权默认长期有效 + 薄三口收口**：除 `once` 或手动撤销（`onRevoked` 零后续写盘）外默认长期有效，跨 Run/重启/升级/同 UUID 重装不清理、无 TTL、无环境/inode 失效；`disable()`/`uninstall()` 禁撤长期权；跨时间执行经 `check / recordGrant / onRevoked` 对接 `UnifiedPermissionService`，禁第二套胶水。
- **同域默认有权（`scope_default`）**：同作用域已启用能力互调默认放行，仅触五条底线或手动撤销设门；禁通配放行拒错与 `inputGlob` 锁。
- **UUID 无版本 + 去运行期 Schema 硬锁 + 反过度分类**：插件/场景包/技能/角色统一 UUID 无版本、零运行期签名/摘要/扫描门；技能与角色只留最新版；插件升级 = 新 UUID（可选 `supersedes`）；去除 `additionalProperties: false`/`MCP_SHAPE_DRIFTED`/`strictFields`/刚性版本拒读（仅留 Tauri IPC 握手防护）；Host 统一单库 SQLite WAL、单表 `MemoryRecord`、可选 `rootRef`、零来源行为分层（仅展示标签 `official`）。
- **只提供原语，不硬编码业务限额与刷新策略**：仅定义执行、`AbortSignal`、流式/分块、游标分页、事件原语与五条底线 + `L5` 物理/DoS 护栏；禁业务限额硬顶、静默截断、固定轮询或消费 App 特例；**禁命令/查询业务墙钟强杀，重复调用与连续失败不自动中止 Run（如实入上下文交模型与人手动停），断线重试默认 ≤2（可配），存盘产物不占 512 MiB 内存池**；进入 `reconcile-required` 必配核销出口。
- **零死代码 & 反机械锁（`D-59`）**：裁撤限制同 PR 清死分支、僵尸码与旧负面测试；废行数/文件数棘轮，守卫只留层方向、禁 deep import、Tarjan 无环、确定性时钟/随机、`host-call-sites`、`tauri-contract`、`public-api.mjs` 与增量类型安全。

## 3. 什么叫可用与真实 Host 验证（不可退让）

能力必须同时满足：① 有公开入口与真实消费者；② 正常、拒绝、失败、取消语义清晰；③ 涉及本机/网络时走真实 Host（不可用 Mock 顶替）；④ 未装配时明确不可用且外部副作用为零。

验证深度按风险递增：
1. 格式、类型、现役结构与静态边界（`live-tree`、`host-call-sites`、`tauri-contract`、`public-api`）；
2. 当前模块行为测试（断言公开输入/输出/状态/事件/副作用/回执，禁源码正则冒充行为）；
3. package / build 与干净包安装冒烟；
4. **真实 Host 证据（下限而非加分项）**：涉及 Provider、credential、文件、命令或恢复时，跑 `packages/sdk/test/*.live.test.ts` 或同等公开入口实测（真实网络、磁盘、进程）；缺 Key 或环境未跑必须明写「未跑」，跳过不等于通过；
5. 有消费 App 时补跑生产调用链。

## 4. Git、工作树与停止/交付红线

- **工作树保护**：不回滚、不覆盖、不夹带无关改动；禁用 `git add -A`、`git add .`、`reset --hard` 或未授权清理。
- **严禁越权 Git 操作**：未经用户明确要求，不 `commit`、`push`、`merge`、发布或改写历史。
- **退役 `Archive/` 隔离**：`Archive/` 已移出工作树，仅必要时按 Git 历史检索最窄文件，永不迁回或进 build/test/package。
- **立即停止并报告**：需求或完成标准不清；真实消费者无法运行；同一阻塞两次验证无新证据；需改公开合同、Host 安全边界或写主人；补丁开始互相补偿；实现超出当前合同。报告症状、事实、影响、尝试与最小待决问题，不靠第二套框架绕过。
- **诚实交付**：写清现可做什么、完成等级、改动、实跑与未跑验证、剩余风险与下一步，绝不用低等级证据宣称高等级完成。

---

## 5. 事实从哪来

| 问题 | 唯一来源 |
|---|---|
| 文档路由与总索引 | [`docs/SSOT-MATRIX.md`](docs/SSOT-MATRIX.md) |
| 产品能力与非目标 | [`docs/product/requirements.md`](docs/product/requirements.md) 与 `docs/product/requirements/` |
| 架构、依赖方向、槽位与配置细则 | [`docs/product/architecture.md`](docs/product/architecture.md)（含 §16） |
| 开发、验证门禁与发包流程 | [`docs/development/DEVELOPMENT.md`](docs/development/DEVELOPMENT.md) |
| 工程质量与防腐红线 | [`docs/development/CODE-QUALITY-AND-ANTICORRUPTION.md`](docs/development/CODE-QUALITY-AND-ANTICORRUPTION.md) |
| 可验证安全不变量矩阵 | [`docs/development/SECURITY-INVARIANTS.md`](docs/development/SECURITY-INVARIANTS.md) |
| 代码与 PR 审查规范 | [`skills/prologue-code-review/SKILL.md`](skills/prologue-code-review/SKILL.md) |
| 怎样干活、判断与红线 | 本文件 |
| 执行队列、完成门与最终目标 | [`docs/slices/requirement-order.md`](docs/slices/requirement-order.md)、各需求分册与 [`GOAL.md`](GOAL.md) |
| 实际行为 | 现役代码、真实 Host 证据与测试 |

优先级：用户当次明确指令 → 本文件 → 需求/架构/开发与安全规范 → 执行队列 → 现役代码与真实证据 → Git 历史参考。不从空目录、旧包名或历史工单猜需求。

## 6. 结构、分包、合同与 Harness

- **横向 vs 纵向**：通用能力进横向模块，纵向场景只写组合与专属约束，禁止在场景里再长一套 Session、审批或密钥处理。
- **物理包与封闭 29 模块**：唯一 npm 包 `@prologue/sdk`，Rust crate 按语言/权限边界拆分为 `prologue-host-contract` 与 `prologue-host-tauri`。`packages/sdk/src/` 下 **29 个模块为封闭集合**（不可增删改名，见 [`packages/sdk/src/README.md`](./packages/sdk/src/README.md)），未开工模块仅留 README，已开工模块仅建有内容的 `core/`、`api/`、`plugin/`。
- **Contract、Port 与职责粒度**：各模块维护清晰 Contract（拥有/不拥有、命令与事件、不变量、失败与取消、Port）；跨模块与对外部只走窄口 Port，禁 deep import；Adapter 不长第二套状态机；按完整职责拆分，禁 huge class 与无意义转发层。
- **单一执行笼与交接**：消费 App（UI/业务对象）↔ Prologue（Session/Run/Agent/Effect/Receipt）↔ Host（密钥/网络/文件/命令/本机真值），一事实一写主人，跨边界只传校验后输入、稳定引用、事件或回执；测试笼与生产笼同合同，变动同步更新文档与 `packages/sdk/src/*/README.md`。

## 7. SDK 四层可配模型

每个功能点先按四层拆清（完整槽位现状表、三级装配、`config` 树与开工前四问见 [`docs/product/architecture.md` §16](docs/product/architecture.md#16-限制前移细则sdk-插件槽三级装配与配置链)）：

1. **硬边界**：五条底线，永不可配掉或插件绕过。
2. **插件 / 可装配**：闭集 `SLOT_NAMES` 窄口实例注入，未装配明确不可用且零副作用。
3. **App 可配置**：统一挂 `createRuntime({ config })` 按模块分组（默认值归各模块，超限安全夹紧）。优先级链无例外：**硬边界 › 组织与项目地板 › App 显式 config › 场景包 config › 模块默认**。
4. **终端用户可调**：归消费 App UI，SDK 只收决定结果并发出事件与回执。

## 8. 调用链、迭代与开发判断

公共调用链：`消费 App → @prologue/sdk 公开入口 → Runtime/用例编排 → 窄口 Port → Host/协议 Adapter → Provider/OS/存储`。

- **迭代纪律**：只读问答不改代码；模糊想法先定边界；开发按队列选第一项未完用户结果（不跳队），行为变化前写短合同对齐调用链/写主人/四层/正常失败取消恢复与验收，一次交付一个可观察结果，不建第二套进度台账。
- **工程判断**：① 先讲清完整行为再写最小清晰实现，删无用抽象；② 生产概念用人话（Runtime/Session/Run/Tool/Approval/Receipt），不用阶段代号；③ 只修真实发生、合同要求或信任边界风险；④ 同一问题两次修不好或补丁互补立即回调用链与合同；⑤ 禁拿 SHA/checksum/版本号/inode/TTL 证明「流程正确」，仅协议或真实安全需要时用 digest；⑥ 不阻塞主链的旁支只记录不扩范围；⑦ 旧实现仅作参考，不整树迁移。
