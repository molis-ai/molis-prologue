---
name: prologue-code-review
description: 在明确要求审查 Prologue SDK 源码、PR 多轮退化回归、五条硬安全底线、双端 Host/Rust 契约、29 模块架构边界、公开 API 合同、测试断言有效性或文档一致性时使用。支持全仓审计与 PR/模块专项深审，默认只读并用可复现证据区分现行缺陷、队列待建项与非阻断建议。
---

# Prologue 全仓与专项源码审查（prologue-code-review）

对 Prologue（`@prologue/sdk` 封闭 29 模块 + `crates/prologue-host-contract` & `crates/prologue-host-tauri` 双 Rust Crate）执行源码级深度审查并交付独立可读的中文报告。最小审查单元是模块、Crate、文件、公开符号、类型、Host IPC 命令、配置项与规范文档。

固定第一性推导顺序：**先弄清每处实现做了什么决定 → 再核对谁拥有该事实的唯一写权与权限边界 → 查清哪些上下游模块、消费 App、TS/Rust 对端与文档依赖它 → 推导在何种具体输入、并发交错或平台条件下会失效**。用真实调用链与消费方后果定性，不凭表面风格臆断。

## 双模式路由

收到审查任务后先确定运行模式，并在报告首节写清受检边界：

- **模式 A（全仓 / 阶段关口总审）**：按 [`references/01-inventory-seams-and-anticorruption.md`](references/01-inventory-seams-and-anticorruption.md) 列全受检 SHA 的 Git 跟踪树（`packages/sdk/` 29 模块、`crates/` 双 Crate、`scripts/`、`evals/`、`.github/workflows/` 与活文档），按模块/Crate 分批推进并逐文件销账（`已通读 / 仅检索 / 待读`）。只有全部应审文件均达「已通读」才可宣称完成全仓审查；中途交付必须标为「阶段报告」并保留精确续审位置。
- **模式 B（PR / 指定模块 / 多轮叠加改动深审）**：审单个 PR、多轮演进窗口、瘦身重构或指定模块/专项（如 Host 5.0、OS 隔离、副作用单链、记忆/压缩、TaskBoard、公开面收口）时启用。通读变更差异并强制执行[多轮迭代退化与跨层接缝五类排查](references/01-inventory-seams-and-anticorruption.md#多轮迭代退化与跨层接缝检查)与[多轮迭代测试断言侵蚀排查](references/04-public-api-consumer-and-testing.md#多轮迭代下的测试断言侵蚀排查)，沿受影响调用链端到端核对真实行为、TS↔Rust 对端、公开快照与拒绝测试，确认删除行与跨层组合未静默退化。

## 红线与权威裁决链

1. **只读隔离纪律**：固定受检提交（默认核实 `origin/main` 完整 40 位 SHA；另有未提交改动单独说明）。需要跑定向验证时在独立 Git worktree 中执行；**默认只读，严禁越权 `commit` / `push` / `merge` / `reset --hard` 或修改主检出目录**。
2. **唯一权威链**：实现、测试与文档冲突时，严格按 [`AGENTS.md`](../../AGENTS.md) → [`GOAL.md`](../../GOAL.md) → [`docs/SSOT-MATRIX.md`](../../docs/SSOT-MATRIX.md) → [`docs/product/architecture.md`](../../docs/product/architecture.md) & [`docs/product/requirements.md`](../../docs/product/requirements.md) → [`docs/development/CODE-QUALITY-AND-ANTICORRUPTION.md`](../../docs/development/CODE-QUALITY-AND-ANTICORRUPTION.md) & [`SECURITY-INVARIANTS.md`](../../docs/development/SECURITY-INVARIANTS.md) → [`docs/slices/requirement-order.md`](../../docs/slices/requirement-order.md) 裁决。

## 严厉度标尺：该死卡的寸步不让，该放开的留足弹性

### 1. 铁面死卡、零妥协项（P0 / P1 / 必抓 P2）

- **五条硬安全底线与双端 Host 失守**：任何 `HF1..HF5` 破口（密钥进返回值/事件/日志/报错、`useTokens` 未一次性清零、MCP/模型密钥混槽、AEAD AAD 漏绑定；`realpath`/`O_NOFOLLOW`/符号链接 `cwd`/`HARD_SENSITIVE`/`.git` 逃逸；SSRF 漏检、重定向未逐跳复验或跨源未剥认证头；`shell: true`、环境变量注入族或相对 `PATH` 漏滤；Window C OS 命令隔离未授权即裸跑或静默降级；Tauri 默认 ACL 漏含写/命令/租约；JS↔Rust 安全常量或 IPC 契约漂移）。
- **副作用单链破口、取消撤权后写盘与不可信数据提权**：绕过 `effect-policy` 直接调 Host 写/命令/凭据入口、`tool-before` 改参未重算 `replayKey` 与指纹、未知外部写自动重放或纯只读误进对账、子树未知写未暂停整树非只读写入、取消/撤权（含同步 `onRevoked` 与撤权后立刻重授权竞态）/停用/清除后仍有业务写盘、终态/换代 Run 被迟到结果改写、子代理越权扩权或跨根传播 `projectTrusted`、不可信数据或 `context-data` 提权为系统指令、模型自批记忆入库。
- **违反 `D-59` 与 SDK 无 UI / 原语定位**：未书面通过三问准入的运行期硬拦截/业务墙钟强杀/机械熔断器、业务大小/条数/字数硬上限与静默截断、`disable()`/`uninstall()` 撤长期授权、私建第二套权限表或 TTL、恢复已退役的版本号/运行期签名/Schema 硬锁、把消费 App 产品判断或 UI 文案塞进 SDK、存盘资源占用运行时内存池。
- **多轮 PR 隐性退化、跨层接缝断裂与测试断言侵蚀**：跨层包装/钩子/IPC 载荷碰撞、冷启动/恢复旁路预建破坏干净前置条件、跨边界抛裸 `Error` 或丢失 `PrologueErrorCode`/`HostError`、重构瘦身顺手删掉仍在用的能力或遗留半迁移双轨、无已批准合同变更而删减/跳过/放宽回归断言（或以 `MemoryHost`/源码正则冒充真实 Host 行为验证）。
- **公开面泄露与跨活文档失控**：未评审破坏 `public-api.snapshot.txt`、`./tauri` 传递引入 `node:*`、干净 Node 安装拉入 `@tauri-apps/api`、跨活文档事实冲突（尤其 `architecture.md`/`embedding-desktop.md`/`crates/*/README.md`/29 模块 `README.md` 与现役代码打架）、破坏 `> 层：` 声明、在树内新建 `Archive/` 或散落野文档、保留已退役切片断链。

### 2. 实事求是分界项（区分现行缺陷 vs 队列项与已知平台敞口）

- 对照 [`docs/slices/requirement-order.md`](../../docs/slices/requirement-order.md) 与对应需求分册「怎样才算这块可用」，区分「已交付能力回归」与「明确标为未开工/后续项」。
- 对照 [`SECURITY-INVARIANTS.md` §6](../../docs/development/SECURITY-INVARIANTS.md#6-已知物理与平台敞口诚实登记) 如实标注已知物理敞口（Node 同进程密钥闭包、Tauri 原生重定向暂不回 JS、Windows 伴随程序非文件系统沙箱、外部 `evals/` 缺 Key 未跑），不把物理限度误报为回归 Bug。

### 3. 明确放开、反对过度挑刺的弹性区（不报缺陷，至多 P3）

- **不卡机械体量**：`D-59` 已废除文件/函数/类行数与文件数锁，天然内聚的协议表、错误码表或清晰顺序编排绝不硬拆碎文件，也绝不为单消费者强造空壳包装层。
- **不误杀合法 `L5` 护栏与确定性代码**：登记在 [`CODE-QUALITY-AND-ANTICORRUPTION.md` §4](../../docs/development/CODE-QUALITY-AND-ANTICORRUPTION.md#prologue-现役-l5-物理与-dos-护栏唯一登记表) 的物理防 OOM/ReDoS/溢出护栏（如 `armBoundedTimeout`、`MAX_DECODED_BYTES`、进程输出滑动窗口）与纯格式解析属正确设计。
- **不替消费 App 加产品逻辑**：SDK 故意不内置审批弹窗、用户文案或业务限额，绝不以此报缺漏。

## 六大审查门禁与分册路由

按审查范围按需加载对应分册：

1. **受检树盘点、多轮 PR 退化与跨层接缝五类排查、D-59 / 限制前移 / `L5` / 零死代码**：必读 [`references/01-inventory-seams-and-anticorruption.md`](references/01-inventory-seams-and-anticorruption.md)。
2. **五条硬安全底线（`HF1..HF5`）、双端 Host（Node & Tauri）、Window C OS 隔离与双 Rust Crate / IPC / ACL**：涉及安全、Host、网络、命令、凭据、存储或 Rust 时必读 [`references/02-security-host-cage-and-rust.md`](references/02-security-host-cage-and-rust.md)。
3. **29 模块层边界与四层可配/槽位/三级装配、副作用单链与对账、并发取消撤权/迟到结果/子代理/TaskBoard/压缩/记忆**：涉及内核、引擎、编排或并发恢复时必读 [`references/03-runtime-harness-and-concurrency.md`](references/03-runtime-harness-and-concurrency.md)。
4. **公开 API 5 入口与干净离线消费、真实 Host 证据下限、多轮测试断言侵蚀与反假测**：审 PR、改公开面或评测试时必读 [`references/04-public-api-consumer-and-testing.md`](references/04-public-api-consumer-and-testing.md)。
5. **跨文档 SSOT 冲突与防扩散收口（含 29 模块 README）、V0/V1/V2 验证取证与五节中文报告交付**：文档对账、收尾验证与出报告前必读 [`references/05-docs-ssot-and-delivery.md`](references/05-docs-ssot-and-delivery.md)。

## 标准审查执行七步

1. **定基线与模式**：固定 40 位 SHA 与工作树，确定模式 A 或模式 B，对照 `docs/slices/requirement-order.md` 与 `SECURITY-INVARIANTS.md` §6 校准基线。
2. **读实现与查接缝**：通读目标范围 TS/Rust 源码与合同；模式 B 同步逐项执行 5 类跨层接缝检查与「删行必追活路」。
3. **卡死五条硬安全底线与双端一致**：逐条核对 `HF1..HF5`、Node↔Tauri 行为一致性、Window C OS 隔离与 Host 5.0 IPC/ACL。
4. **深审执行笼与并发恢复**：核查副作用单链、对账态与子树停写、取消/撤权零写、迟到结果隔离、四层配置链、子代理继承、TaskBoard/压缩/记忆边界。
5. **过筛 D-59 防腐与零死代码**：抓出未过三问的运行期锁、业务硬上限、墙钟强杀、假正则与自测孤岛死代码。
6. **核公开面、测试断言侵蚀与跨文档 SSOT**：查 `public-api.snapshot.txt`、干净包消费、`tests/` 断言侵蚀四类红旗与活文档冲突/断链。
7. **定向取证与交付五节中文报告**：按 V0/V1/V2 如实记录实跑与未跑项，交付独立可读五节中文报告与小粒度修复路线。

## 本 Skill 维护铁律（严禁做成历史错题集）

后续维护本 Skill 及 `references/` 时必须严格遵守反膨胀纪律：

1. **只写原理、权威边界与通用审查直觉，禁堆单次 Bug 流水账**：严禁每次修完 PR 就把具体故障个例、局部函数名或历史修复编号抄成一条新细则，防止制造锚定效应与注意力稀释。
2. **新增条文三问准入（缺一不入）**：① 是否属于新拍板的架构/安全裁定？② 若源自实战盲区，是否已彻底提炼为不依赖具体案例的一句通用原则？③ 现有自动化门禁（`live-tree` / `host-call-sites` / `tauri-contract` / `public-api` / `quality-ratchet`）与第一性推导是否确实无法覆盖？阶段性过渡注记在合入收官后及时清除。
