# 五、跨文档 SSOT 对账、防扩散收口、分层验证取证与五节中文报告交付

本分册核查全仓活文档事实一致性与防扩散收口，规范审查期间的分层验证取证，并规定最终独立可读中文审查报告的五节结构。

---

## 1. 跨文档内容冲突与防扩散收口核查

`scripts/check-doc-links.mjs`（`pnpm quality:docs`）只保证相对路径存在，**跨文档内容冲突、过期口径与文档扩散必须由代码审查严把**。对照 [`docs/SSOT-MATRIX.md`](../../../docs/SSOT-MATRIX.md) 在全部活文档（`AGENTS.md`、`GOAL.md`、`README.md`、`docs/`、`packages/sdk/README.md`、`packages/sdk/src/README.md`、29 个模块 `README.md`、2 个 Crate `README.md`、`skills/`）之间交叉对账：

### 1.1 六类高频文档与代码冲突必查项

1. **核心文档与现役代码打架**：核查 [`docs/product/architecture.md`](../../../docs/product/architecture.md)（29 模块、12+1 槽位状态、16 个 `ModuleConfig` 键与默认值、Host 协议 `5.0`、OS 隔离）、[`docs/embedding-desktop.md`](../../../docs/embedding-desktop.md)（`HostPluginConfig` 全键、5 个子路径、真实能力表、ACL 权限集、原生 Rust API）、[`crates/*/README.md`](../../../crates/prologue-host-tauri/README.md) 与真实 TS/Rust 实现是否完全一致。
2. **29 个模块 `README.md` 结构与契约漂移**：
   - 每个模块 `README.md` 顶部必须保留 `> 层：<层名>`（`live-tree.test.ts` 机械解析）；
   - 核查「唯一职责 / 不拥有 / 可配与可换」是否与真实实现同步，清除过时章节编号（如旧 `AGENTS.md §3.7`）、已退役概念（如固定 `Goal`/`Heartbeat`/`Planner`、旧 Host `4.0` 候选代号）与阶段流水账。
3. **安全不变量与 `L5` 登记表漂移**：核查 [`SECURITY-INVARIANTS.md`](../../../docs/development/SECURITY-INVARIANTS.md) 与 [`CODE-QUALITY-AND-ANTICORRUPTION.md` §4](../../../docs/development/CODE-QUALITY-AND-ANTICORRUPTION.md#prologue-现役-l5-物理与-dos-护栏唯一登记表) 中的文件路径、常量值、测试名与现役代码是否一一吻合。
4. **队列与需求分册一致性**：核查 [`docs/slices/requirement-order.md`](../../../docs/slices/requirement-order.md) 状态与 [`docs/product/requirements/`](../../../docs/product/requirements/README.md) 父→子索引完整无孤儿、已退役能力是否已收口为明确退役说明而非仍写成待实现需求。
5. **`AGENTS.md` 体积红线与定位纯净**：`AGENTS.md` 作为高频执行宪章须保持精炼（`<= 13 KB`），详表下沉至 `docs/product/architecture.md`、`docs/development/*` 与 `docs/SSOT-MATRIX.md`。
6. **失效 `#锚点` 与隐性环境污染**：除 `check-doc-links.mjs` 检查的文件存在性外，人工抽查跨文档 `#锚点` 是否有效，并全仓排查带本机用户名的开发机私有绝对路径（形如 macOS `Users/<name>` 或 Linux `home/<name>` 的开发机私有绝对路径）。

### 1.2 防扩散收口四条硬规

1. **一事一主、导航页不抄正文**：`docs/README.md`、`docs/SSOT-MATRIX.md`、`AGENTS.md` 只做路由与索引，绝不复制第二份 `L5` 表、安全映射表或详细开发步骤。
2. **零散落野文档与零树内 `Archive/`**：严禁在仓库根、`docs/`、模块目录随手新建 `notes.md`/`summary.md`/`progress.md`/`plan-*.md` 等野文档，严禁重建树内 `Archive/` 或平行 `specs/` 根目录。
3. **已完成切片「先提炼、清入链、再退役至 Git」**：任何切片完成后，必须先将仍有效的独有规则提炼写入对应权威文档并清空全仓入链，再从工作树移除（保留完整 Git 历史），绝不留数百份历史切片污染现役文档树。
4. **模块 `README.md` 拒绝流水账**：模块 README 只记长期职责、不变量与可配边界，严禁把单次 PR 修复日记或候选窗口编号往 README 末尾无限追加。

---

## 2. 分层验证取证纪律（V0 / V1 / V2）

优先复用同一受检 SHA 已有且可验证的证据；对影响结论的疑点，在独立 Git worktree 中运行最小定向验证：

- **V0（快速定向验证）**：`pnpm exec tsc -p tsconfig.typecheck.json --noEmit`、`pnpm exec vitest run packages/sdk/test/<file>.test.ts`、`cargo test --manifest-path crates/Cargo.toml -p <crate> --test <name>`。
- **V1（标准工程门禁）**：`pnpm quality:docs`、`pnpm quality:ts`、`pnpm quality:consumer`、`pnpm quality:rust`、`pnpm quality:host-cage`（或 `pnpm quality` 全项），以及 `QUALITY_BASE=<sha> pnpm quality:ratchet`。
- **V2（外部实测）**：`pnpm test:live-provider` / `pnpm test:os-smoke` 仅在获授权且凭据/环境具备时执行；未跑或被跳过一律诚实记为「未跑」及原因。

---

## 3. 交付物规范：独立可读五节中文报告

交付一份脱离对话仍可独立阅读的中文 Markdown 报告（放至用户指定路径，或未指定时放至主检出外的隔离输出目录，绝不污染工作树），严格按以下五节结构组织：

1. **结论与范围**
   - 写明运行模式（模式 A 全仓总审 / 模式 B PR 或专项深审）、受检分支与完整 40 位 SHA、工作区未提交状态、通读覆盖是否完成、整体质量判断与最影响决策的核心事实。
   - 阅读覆盖与严重度分开表述；未读完关键区域须标明「阶段报告」与精确续审位置。
2. **代码与文档覆盖销账表**
   - 按模块 / Crate / 文档区列：`范围 | 应审文件数 | 已通读 | 仅检索 | 待读 | 排除及依据 | 关键符号或明细位置`。
   - 满足 `已通读 + 仅检索 + 待读 == 应审文件数`，能精确对回受检 SHA 的 Git 清单，并注明哪些结论有隔离实跑证据。
3. **审查发现（四分法单列，绝不把建议和未建项混充现行缺陷）**
   - **(A) 已确认的现行缺陷（P0 - P2，必须有源码/文档实锤或复现证据）**：
     - **P0（死卡阻断）**：`HF1..HF5` 安全底线破口、绕过副作用单链、未知写自动重放、取消/撤权后写盘、TS↔Rust 安全边界失配、未经批准削弱安全拒绝测试断言（`HF1..HF5`）。
     - **P1（高优修复）**：违反 D-59 三问的运行期硬限制/墙钟强杀/机械熔断、公开 API 意外破坏或 `./tauri` 泄露 `node:*`、多轮迭代隐性退化/跨层接缝断裂/删行丢功能/回归测试断言侵蚀、以 `MemoryHost`/源码正则冒充真实 Host 证据、核心架构/桌面集成/Crate README 与现役代码严重矛盾。
     - **P2（中优收敛）**：未登记业务上限或遗留死代码/自测孤岛、跨模块重复实现分叉、模块 README 漂移/失效锚点/散落野文档或已完切片未退役。
     - 每项均写明：**门禁标签**、**优先级**、**触发条件与消费方后果**、**应有行为（权威口径）vs 实际行为**、**受检版本精确 `文件:行号` 与符号（跨文件分叉/冲突列全所有位置）**、**根因推导**、**最小修复位置**与**可抓住回归的行为测试或核验命令**；同一根因合并叙述。
   - **(B) 队列待建项与已知平台敞口核对（不计入现行 Bug）**：对照 `requirement-order.md` 与 `SECURITY-INVARIANTS.md` §6，说明当前代码有无给后续项埋反向阻碍。
   - **(C) 待用户裁定的合同/边界取舍 & 仍缺证据的疑点**：取舍项给 2–3 个清晰选项与后果；疑点写明最小验证实验。
   - **(D) 非阻断优化与品味备注（P3，可做可放）**：不影响正确性与主链的低成本清理建议。
4. **具体处置路线（小粒度、按依赖有序切分）**
   - 按依赖排清顺序：先 P0 安全与取消/对账/双端一致 → 再 P1 接缝退化、D-59 防腐、公开面与断言补强 → 再 P2 死代码清理与跨文档 SSOT 收口（合并或退役文档时逐项写清独有规则迁移目标与全仓入链清理）。
   - 按独立模块或独立能力切分为小 PR 建议，写明负责模块、改动边界、验证档位（V0/V1/V2）与验收标准；同时明确指出值得保留的优秀设计及其正在保护的不变量，避免后续演进误拆。
5. **验证证据与未决项**
   - 分层写清：① 源码与活文档交叉推导；② 隔离定向回归（V0/V1 实际命令与结果）；③ 受检版本 CI（`ts` / `host-cage-macos` / `rust`）；④ 真实 Provider / OS / 消费 App 实测（V2，未跑必明写「未跑」及原因）。
   - 写清未验证项对结论的影响范围；未发现问题的区域如实写明核查过的实现与不变量。
