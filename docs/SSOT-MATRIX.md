# Prologue 架构与文档 SSOT 索引

> 状态：现行（对齐 `origin/main` `8197b0ff6` 收敛后树结构）。
> 本文是全仓**「文档各管什么」**、**自动化门禁清单**、**封闭 29 模块 + 双 Rust Crate 归属**与**文档冲突裁决顺序**的唯一索引。具体规则正文由各自权威文档维护，本页只做路由与归属索引，不抄第二份正文。

---

## 1. 全仓文档各管什么（唯一权威分工表）

任务型快速导航见 [`docs/README.md`](./README.md)；判断任一规则或事实以哪份文档为准，唯一查下表：

| 问题 | 唯一权威来源 |
| --- | --- |
| 仓库长期行为宪章、五条硬安全底线、D-59 三问、Git/停止/交付红线 | [`AGENTS.md`](../AGENTS.md) |
| 产品最终目标、执行主线、真实 Host 完成证据下限、验证里程碑 | [`GOAL.md`](../GOAL.md) |
| 仓库总览与快速验证入口 | [`README.md`](../README.md) |
| 可信 App 交接会话、承接未知写入、同键重试与停写恢复 | [干净交接](./product/requirements/kernel/session/lifecycle.md#干净交接) · [SDK 变更日志](../packages/sdk/README.md#变更日志) |
| 产品定位、四种用法、分层与长期功能需求总纲及 175 份分册 | [`docs/product/requirements.md`](./product/requirements.md) · [`docs/product/requirements/README.md`](./product/requirements/README.md) |
| 单次 Run 与 Agent 的模型派发、重试、备选与逐次结算 | [备选链与派发](./product/requirements/kernel/model/fallback.md) · [重试](./product/requirements/kernel/model/retry.md) · [用量](./product/requirements/kernel/model/usage.md) · [各 Host 的派发核准与时限](../packages/sdk/src/host/README.md#模型派发前的核准) |
| Agent 停机时的工具调用与中断结果 | [流式工具调用](./product/requirements/engines/agent/loop.md#流式边收边跑) · [取消、打断与对账](./product/requirements/engines/agent/control.md) |
| 系统调用链、物理结构、封闭 29 模块、四层可配、槽位表与三级装配 | [`docs/product/architecture.md`](./product/architecture.md)（含 §16） |
| 扩展接缝总览、洁净室参考边界与旧消费者迁移台账 | [`docs/product/requirements/programs/extension-seams.md`](./product/requirements/programs/extension-seams.md) · [`reference-matrix.md`](./product/requirements/programs/reference-matrix.md) · [`migration.md`](./product/requirements/programs/migration.md) · [`migration-ledger.md`](./product/requirements/programs/migration-ledger.md) |
| 工具链（Node 24.14 / pnpm 11.9 / Rust 1.96）、V0/V1/V2 验证档位、能力变更与 Host IPC 同步流程 | [`docs/development/DEVELOPMENT.md`](./development/DEVELOPMENT.md) |
| 代码质量、D-59 三问展开、Postel 宽容、长期授权、UUID 无版本、`L5` 物理护栏登记表、零死代码、防退化与真行为测试治理 | [`docs/development/CODE-QUALITY-AND-ANTICORRUPTION.md`](./development/CODE-QUALITY-AND-ANTICORRUPTION.md) |
| 五条硬安全底线（`HF1..HF5` + Window C OS 隔离 + 取消撤权零写 + 副作用对账单链）的代码位置与拒绝测试映射 | [`docs/development/SECURITY-INVARIANTS.md`](./development/SECURITY-INVARIANTS.md) |
| 桌面 Tauri 消费 App 集成接线、ACL 权限集与 `tauri.conf.json` 配置 | [`docs/embedding-desktop.md`](./embedding-desktop.md) |
| 执行顺序队列、当前完成状态与剩余缺口 | [`docs/slices/requirement-order.md`](./slices/requirement-order.md) |
| Active 切片短合同模板（当前仅在有未完切片时于 `docs/slices/` 新增） | [`docs/slices/README.md`](./slices/README.md) |
| `@prologue/sdk` 公开包说明、6 个子路径与稳定度分级 | [`packages/sdk/README.md`](../packages/sdk/README.md) |
| 封闭 29 模块清单、模块层归属与旧包名去向对照 | [`packages/sdk/src/README.md`](../packages/sdk/src/README.md)（及各模块 `packages/sdk/src/<module>/README.md`） |
| Host 协议 5.0 线协议与 Tauri 原生 Host 契约 | [`crates/prologue-host-contract/README.md`](../crates/prologue-host-contract/README.md) · [`crates/prologue-host-tauri/README.md`](../crates/prologue-host-tauri/README.md) |
| 全仓 / 模块 / PR 源码深度审查、多轮退化接缝与测试断言侵蚀审计 | [`skills/prologue-code-review/SKILL.md`](../skills/prologue-code-review/SKILL.md) |

---

## 2. 自动化门禁与 CI 映射（唯一总览）

门禁脚本位于 [`scripts/`](../scripts/quality.mjs)，CI 编排位于 [`.github/workflows/quality.yml`](../.github/workflows/quality.yml)：

| 门禁 / 守卫 | 唯一实现 | 验证内容 | 所属档位 / CI 作业 |
| --- | --- | --- | --- |
| **总门禁入口** | [`scripts/quality.mjs`](../scripts/quality.mjs) | 编排 `ts` / `consumer` / `docs` / `rust` / `host-cage` | `pnpm quality` · CI 全作业 |
| **公开 API 形状快照** | [`scripts/public-api.mjs`](../scripts/public-api.mjs) · `packages/sdk/test/public-api.snapshot.txt` | 校验 `packages/sdk/package.json#exports` 全部 5 入口导出名与完整 `.d.ts` 声明 | `quality:ts` · CI `ts` |
| **增量类型安全债棘轮** | [`scripts/quality-ratchet.mjs`](../scripts/quality-ratchet.mjs) | 相对 `merge-base` 改动文件集合上 `explicit-any` / `as unknown as` / `@ts-ignore\|@ts-nocheck` 只降不升（零行数锁） | `quality:ts` · CI `ts` |
| **门禁脚本自测** | [`scripts/quality-gates.test.mjs`](../scripts/quality-gates.test.mjs) | 验证 `public-api.mjs`、`quality-ratchet.mjs`、`check-doc-links.mjs` 与 `prune-sdk-output.mjs` 自身对变异敏感 | `quality:ts` · CI `ts` |
| **干净包离线消费验收** | [`scripts/clean-consumer.mjs`](../scripts/clean-consumer.mjs) · [`scripts/prune-sdk-output.mjs`](../scripts/prune-sdk-output.mjs) | 清理陈旧构建产物、校验零运行时依赖与 `index`/`experimental`/`tauri` 零 `node:*`、`pnpm pack` 离线安装后实跑公开入口与 OS 沙箱冒烟 | `quality:consumer` · CI `ts` |
| **活文档相对链接与锚点检查** | [`scripts/check-doc-links.mjs`](../scripts/check-doc-links.mjs) | 校验仓库内全部现存已跟踪及未忽略 `.md` 文件的相对链接存在性与 `#anchor` 片段（跳过未暂存删除） | `quality:docs` · CI `ts` |
| **29 模块结构与层依赖守卫** | [`packages/sdk/test/live-tree.test.ts`](../packages/sdk/test/live-tree.test.ts) | 封闭 29 模块、非空 `core/api/plugin`、5 入口规则、`index.ts`/`experimental.ts`/`tauri.ts` 传递零 `node:*`、barrel 边界、层方向（解析 `> 层：`）、Tarjan SCC 无环、确定性时钟/随机、零字面 NUL、AST 禁裸定时器 | `quality:ts` · CI `ts` |
| **Host 副作用单链与窄口守卫** | [`packages/sdk/test/host-call-sites.test.ts`](../packages/sdk/test/host-call-sites.test.ts) | 校验所有改外界 Host 方法仅由登记门控文件调用；校验域模块不拿完整 `PrologueHost` | `quality:ts` · CI `ts` |
| **TS↔Rust IPC / ACL / 常量对账** | [`packages/sdk/test/tauri-contract.test.ts`](../packages/sdk/test/tauri-contract.test.ts) | 机械对账 `#[tauri::command]`、参数/响应结构体字段、`build.rs` 命令表、默认 ACL 最小档与双端共享常量 | `quality:ts` · CI `ts` |
| **macOS 路径笼子与 Seatbelt 专项** | `scripts/quality.mjs host-cage` | 11 份真实 Node Host 路径/符号链接/APFS 大小写/存储并发与 Seatbelt 命令隔离用例（含 `command-buttons.live.test.ts` 与 `host-sandbox.live.test.ts`） | `quality:host-cage` · CI `host-cage-macos` |
| **Rust 格式化 / Lint / 实测** | `scripts/quality.mjs rust` | `cargo fmt --check`、`cargo clippy --all-targets --locked -- -D warnings`、`cargo test --workspace --locked` | `quality:rust` · CI `rust` |
| **真实外部 Provider / OS 实测** | [`evals/vitest.config.ts`](../evals/vitest.config.ts) | `evals/live-provider` 与 `evals/os-smoke`（显式运行，缺环境跳过须报「未跑」） | `test:live-provider` / `test:os-smoke`（非默认 CI） |

---

## 3. 物理包、封闭 29 模块与双 Rust Crate 归属

### 3.1 发布包与公开子路径

| 物理单元 | 路径 | 公开面 / 职责 | 权威说明 |
| --- | --- | --- | --- |
| **`@prologue/sdk`** | [`packages/sdk/`](../packages/sdk/README.md) | 唯一 npm 包；6 个公开子路径：`.`（host-agnostic 根）、`./node`（Node Host）、`./native`（原生应用模型宿主）、`./tauri`（Tauri Host，零 `node:*`）、`./testing`（测试替身）、`./experimental`（试验性导出） | [`packages/sdk/package.json`](../packages/sdk/package.json) · [`packages/sdk/README.md`](../packages/sdk/README.md) |
| **`prologue-host-contract`** | [`crates/prologue-host-contract/`](../crates/prologue-host-contract/README.md) | Host 协议 `5.0` 线数据结构、常量、`ProviderReason`、进程窗口常量与编译期 Tauri ACL 扫描器 | [`crates/prologue-host-contract/README.md`](../crates/prologue-host-contract/README.md) |
| **`prologue-host-tauri`** | [`crates/prologue-host-tauri/`](../crates/prologue-host-tauri/README.md) | 原生桌面 Host（系统钥匙串、捆绑 SQLite WAL、网络/SSRF、工作区/检查点、Seatbelt/`bwrap`+seccomp 隔离、伴随程序 `prologue-command-job` & `prologue-connect-relay`） | [`crates/prologue-host-tauri/README.md`](../crates/prologue-host-tauri/README.md) · [`docs/embedding-desktop.md`](./embedding-desktop.md) |

### 3.2 封闭 29 模块分层索引（唯一清单归 [`packages/sdk/src/README.md`](../packages/sdk/src/README.md)）

所有 29 个模块均已落地实现；各自合同与唯一写主人详见对应 `packages/sdk/src/<module>/README.md`：

| 层 | 模块数 | 封闭模块成员 | 允许依赖方向（`live-tree.test.ts` 守卫） |
| --- | ---: | --- | --- |
| **内核层** | 8 | `kernel`、`runtime`、`composition`、`session`、`model`、`resource`、`effect-policy`、`context` | 除 `composition` 外，内核层仅可依赖内核层与 `host/core`；`composition` 作为唯一装配根可接其他模块 `core/index.ts` 与 `plugin/`（不直连 `data-source`/`plugin` 领域模块） |
| **引擎层** | 3 | `function`、`agent`、`orchestration` | 可依赖内核层、模块层与同层无环模块，不可依赖 `composition`/`testing` |
| **模块层** | 17 | `host`、`workspace`、`tool`、`skill`、`mcp`、`hooks`、`plugin`、`character`、`memory`、`artifact`、`source`、`app-data`、`delivery`、`data-source`、`ui-control`、`observability`、`scenario-pack` | 不得依赖引擎层、`composition` 或 `testing`；全图零环 |
| **测试替身** | 1 | `testing` | 仅服务测试（可复用 `host/core/workspace-path.ts`），任何生产模块不得依赖 `testing` |

---

## 4. 文档冲突裁决、树结构收敛与历史退役政策

1. **权威裁决优先级**（与 [`AGENTS.md` §5](../AGENTS.md#5-事实从哪来) 一致）：
   `用户当次明确指令 → AGENTS.md → docs/product/{requirements,architecture}.md & docs/development/* → docs/slices/requirement-order.md → 现役代码与真实 Host 证据 → Git 历史参考`。
2. **一事一主、零副本扩散**：
   - `docs/` 下保持清晰收敛后的现役结构（**186 份活文档**：`docs/{README,SSOT-MATRIX,embedding-desktop}.md` 3 份、`docs/development/` 3 份、`docs/product/` 178 份、`docs/slices/{README,requirement-order}.md` 2 份），外加根入口、29 个模块 README、2 个 Crate README 与 [`skills/prologue-code-review/`](../skills/prologue-code-review/SKILL.md)。
   - 严禁在仓库根、`docs/` 或模块目录随手新建 `notes`/`summary`/`progress`/`plan` 等散落野文档，也不允许把另一份权威表复制成第二份副本。
3. **已完成切片退役至 Git 历史（禁建树内 `Archive/`）**：
   - 切片完成后先将其仍有效的独有规则提炼并入对应权威文档（`architecture.md`、`docs/development/*`、`docs/product/requirements/**`、模块/Crate `README.md`）并清理全部入链，随后直接从工作树移除。
   - 历史旧实现（原 `Archive/`）、旧已完成切片与工作交接记录统一保留在 Git 历史中，按需只读检索，**永不迁回工作树**。
