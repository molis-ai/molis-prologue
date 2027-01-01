# Prologue 开发与验证手册

> 状态：现行（对齐 [`AGENTS.md`](../../AGENTS.md)、[`GOAL.md`](../../GOAL.md) 与 [`docs/product/architecture.md`](../product/architecture.md)）。
> 本文是 Prologue 仓库日常开发、构建、多档验证、双端 Host 同步与工作树协作的唯一操作手册；代码质量与防腐判断见 [`CODE-QUALITY-AND-ANTICORRUPTION.md`](./CODE-QUALITY-AND-ANTICORRUPTION.md)，五条硬安全底线与拒绝测试映射见 [`SECURITY-INVARIANTS.md`](./SECURITY-INVARIANTS.md)，全仓文档与模块归属见 [`docs/SSOT-MATRIX.md`](../SSOT-MATRIX.md)。

---

## 1. 工具链与本机前置条件

| 组件 | 锁定基线 | 来源文件 | 说明 |
| --- | --- | --- | --- |
| **Node.js** | `24.14.0` | [`package.json`](../../package.json) (`engines.node`) | TS 门禁、Vitest 与 Node Host 运行基线 |
| **pnpm** | `11.9.0` | [`package.json`](../../package.json) (`packageManager`) | 依赖安装统一 `pnpm install --frozen-lockfile` |
| **TypeScript / Vitest** | `5.9.3` / `4.1.10` | [`package.json`](../../package.json) | 严格类型检查与测试运行器 |
| **Rust 工具链** | `1.96.0`（edition `2024`） | [`rust-toolchain.toml`](../../rust-toolchain.toml) · [`crates/Cargo.toml`](../../crates/Cargo.toml) | 含 `rustfmt` 与 `clippy` 组件 |
| **桌面可选对等依赖** | `@tauri-apps/api` `>=2.0.0 <3.0.0`（optional peer） | [`packages/sdk/package.json`](../../packages/sdk/package.json) | 纯 Node 消费方零运行时依赖，不得被干净安装拉入 |

### 命令隔离的操作系统前提

- **macOS**：依赖系统自带 `/usr/bin/sandbox-exec`（Seatbelt，策略模板 [`seatbelt.json`](../../packages/sdk/src/host/plugin/seatbelt.json) 由 Node 与 Tauri 共用）。
- **Linux**：文件系统与网络命名空间隔离依赖 `/usr/bin/bwrap`（Bubblewrap）+ seccomp BPF（[`scripts/linux-seccomp.c`](../../scripts/linux-seccomp.c) 与 [`linux-isolation.json`](../../packages/sdk/src/host/plugin/linux-isolation.json)，支持 `x86_64` / `aarch64`）；隔离态申请联网时需随应用部署与主程序同目录的 [`prologue-connect-relay`](../../crates/prologue-host-tauri/src/bin/prologue-connect-relay.rs)。
- **Windows**：不提供文件系统内核隔离，桌面 Host 需随应用部署同目录生命周期伴随程序 [`prologue-command-job.exe`](../../crates/prologue-host-tauri/src/bin/prologue-command-job.rs) 保障进程树清理，握手诚实报告 `capabilities.sandbox = "absent"`，用户知情确认后方可放行无隔离命令。

---

## 2. 物理布局与封闭模块边界

```text
packages/sdk/                     唯一 npm 发布包 @prologue/sdk（入口见 package.json 的 exports）
  ├── src/index.ts                根入口（host-agnostic，仅从各模块 api/index.ts 转出）
  ├── src/experimental.ts         试验性公开入口（仅从各模块 api/index.ts 转出）
  ├── src/node.ts                 Node Host 子入口（api/ 或 plugin/）
  ├── src/native.ts               模型专用原生 Host 子入口（传递依赖零 node:* 内置模块）
  ├── src/tauri.ts                Tauri Host 子入口（传递依赖零 node:* 内置模块）
  ├── src/testing/api/index.ts    测试替身子入口（MemoryHost 等；不代表真实 Host 安全）
  └── src/<29 个封闭模块>/         完整职责清单见 packages/sdk/src/README.md
crates/
  ├── Cargo.toml                  Rust workspace（resolver = 3）
  ├── prologue-host-contract/     Host 线协议 5.0：命令名、握手、常量、ACL 扫描
  └── prologue-host-tauri/        桌面原生 Host：钥匙串、SQLite WAL、网络、工作区、OS 隔离
scripts/                          quality / public-api / quality-ratchet / clean-consumer / check-doc-links
evals/                            真实外部 Provider（live-provider）与本机 OS/GUI（os-smoke）验证
```

### 两层门与 29 模块结构铁律（由 [`live-tree.test.ts`](../../packages/sdk/test/live-tree.test.ts) 机械守卫）

1. **封闭 29 模块不可增删改名**：内核层 8（`kernel` / `runtime` / `composition` / `session` / `model` / `resource` / `effect-policy` / `context`）、引擎层 3（`function` / `agent` / `orchestration`）、模块层 17（`host` / `workspace` / `tool` / `skill` / `mcp` / `hooks` / `plugin` / `character` / `memory` / `artifact` / `source` / `app-data` / `delivery` / `data-source` / `ui-control` / `observability` / `scenario-pack`）、测试替身 1（`testing`）。纵向场景只组合横向能力，不占目录。
2. **模块内三落点**：仅建真有内容的 `core/`（规则与状态机）、`api/`（对外入口）、`plugin/`（可替换适配器），严禁空目录。每个模块 `README.md` 顶部必须保留 `> 层：<层名>` 声明（`live-tree.test.ts` 机械解析该行校验层方向）。
3. **两层依赖门**：
   - **对消费 App**：只能走 `packages/sdk/package.json#exports` 声明的公开子路径，严禁 deep import `core/` 或 `plugin/`。
   - **对兄弟模块**：跨模块只走对方 `core/index.ts` barrel；仅两处点名例外——`composition/` 可接其他模块的 `plugin/`（且不直接依赖 `data-source`/`plugin` 领域模块），`testing/` 可复用 `host/core/workspace-path.ts`。
   - **单向无环**：内核层只依赖内核层与 `host/core`；模块层不依赖引擎层；任何模块不依赖 `composition`/`testing`；Tarjan SCC 强制全图零环（含 `import type` 与动态 `import()`）。
4. **干净构建产物**：`pnpm build` 执行 `tsc -p tsconfig.build.json && node ../../scripts/prune-sdk-output.mjs`，自动清除无源码对应的陈旧 `.js`/`.d.ts` 文件。

---

## 3. 分层验证体系与命令速查

验证按真实风险递增执行，**低等级证据绝不能替代高等级完成证明**。

### V0 · 秒级编码快环（改动开发中高频使用）

```bash
# TypeScript 严格类型检查
pnpm exec tsc -p tsconfig.typecheck.json --noEmit

# 定向单文件 Vitest（可针对普通单测或真实本地 *.live.test.ts）
pnpm exec vitest run packages/sdk/test/<target>.test.ts

# Rust 快速编译与定向测试（仅改 crates/ 或 Host 契约时）
cargo check --manifest-path crates/Cargo.toml --workspace
cargo test --manifest-path crates/Cargo.toml -p prologue-host-tauri --test <test_name>
```

### V1 · 标准工程门禁（`pnpm quality`，与 CI 同一入口）

统一由 [`scripts/quality.mjs`](../../scripts/quality.mjs) 编排，单次调用多项时只构建一次 SDK：

| 命令 | 执行内容 | 对应 CI 作业（[`.github/workflows/quality.yml`](../../.github/workflows/quality.yml)） |
| --- | --- | --- |
| `pnpm quality` | 依次运行 `ts` + `consumer` + `docs` + `rust` | 全量本地预检 |
| `pnpm quality:ts` | `tsc --noEmit` → `pnpm build` → `scripts/public-api.mjs`（全量 `.d.ts` 快照）→ `scripts/quality-ratchet.mjs`（增量类型安全债）→ `node --test scripts/quality-gates.test.mjs` → 全量 `vitest run`（含 `live-tree` / `host-call-sites` / `tauri-contract` / `packages/sdk/test/*.live.test.ts`） | `ts`（`ubuntu-latest`：`node scripts/quality.mjs ts consumer docs`） |
| `pnpm quality:consumer` | `pnpm build` → `scripts/clean-consumer.mjs`（无 `file:`/`link:` 依赖、零运行时依赖、`sideEffects: false`、零残留产物、`dist/{index,experimental,tauri}.js` 零 `node:*` 传递依赖、`pnpm pack` + 离线 `--ignore-scripts` 干净安装、禁拉入 `@tauri-apps/api`、实跑 `by-name`/`quality-consumer`/`subagent-consumer` 与 OS 沙箱冒烟） | `ts`（`ubuntu-latest`） |
| `pnpm quality:docs` | `scripts/check-doc-links.mjs`（校验仓库全部现存已跟踪与未忽略 `.md` 文件的相对链接存在性与 `#anchor` 片段，跳过未暂存删除） | `ts`（`ubuntu-latest`） |
| `pnpm quality:rust` | `cargo fmt --all -- --check` → `cargo clippy --workspace --all-targets --locked -- -D warnings` → `cargo test --workspace --locked` | `rust`（`macos-latest`，路径过滤触及 `crates/**` / `rust-toolchain.toml` / `scripts/quality.mjs` / `scripts/linux-seccomp.c` / `tauri*.ts` / `host/core/**` / `seatbelt.json` / `linux-isolation.json` 时触发） |
| `pnpm quality:host-cage` | 针对 macOS 真实路径、文件系统与 Seatbelt 语义（`/var -> /private/var`、符号链接、大小写不敏感 APFS、硬敏感路径、Seatbelt + 原生 git 与多进程存储并发）运行 11 个 Host 笼子核心用例 | `host-cage-macos`（`macos-latest`，每次 PR / push 必跑） |

- `scripts/quality-ratchet.mjs` 默认以 `merge-base(HEAD, QUALITY_BASE || origin/main)` 为比较基线，按需可通过 `QUALITY_BASE=<sha> pnpm quality:ratchet` 指定基线。

### V2 · 真实外部 Provider 与本机 OS/GUI 实测（不进 `pnpm quality`，显式运行）

```bash
# 真实外部模型 Provider 实测（需要 MINIMAX_API_KEY 环境变量或仓库根 .env.local；产生真实网络调用与费用）
pnpm test:live-provider

# 本机桌面 GUI / 专用测试浏览器 / macOS RAM 盘实测（需要 PROLOGUE_TEST_CHROME 或 MOLIS_WORK_TEST_CHROME）
pnpm test:os-smoke
```

- **诚实底线**：[`evals/vitest.config.ts`](../../evals/vitest.config.ts) 下的用例在缺少凭据或本机条件时会 `skipIf`；**跳过绝不等于通过**，交付报告中必须明确标注「未跑」及原因。
- 涉及真实桌面 WebView 端到端握手、原生钥匙串与窗口事件时，另按 [`docs/embedding-desktop.md`](../embedding-desktop.md) 在真实 Tauri 消费 App 中验证。

---

## 4. 新增或修改能力的标准流程

1. **先对合同与四层拆分**：
   - 查看 [`docs/slices/requirement-order.md`](../slices/requirement-order.md) 与对应 [`docs/product/requirements/`](../product/requirements/README.md) 分册的「怎样才算这块可用」。
   - 行为改动前先按 [`docs/product/architecture.md` §16.5](../product/architecture.md#165-每个模块开工前必答四问写入模块-readme可配与可换与短合同) 回答四问（是否需插件槽 / 哪些阈值进 `config.<模块>` / 哪些硬边界绝不可配掉 / 哪些交消费 App UI），并确认不触碰 [`CODE-QUALITY-AND-ANTICORRUPTION.md`](./CODE-QUALITY-AND-ANTICORRUPTION.md) 的 D-59 三问红线。
2. **改动公开 API 面**：
   - 公开合同唯一权威快照为 `packages/sdk/test/public-api.snapshot.txt`（覆盖 `package.json#exports` 全部子路径的导出名与完整 `.d.ts` 类型形状）。
   - 确认改动有意且经评审后运行 `pnpm quality:api:update`；严禁把标注 `@internal` 的基础设施成员暴露为稳定 App 合同。
3. **新增或调整 Host 副作用调用点**：
   - 凡调用 `openDispatch`/`closeDispatch`/`settleDispatch`、`applyPatch`/`changePath`/`rewindToCheckpoint`/`startBackgroundCommand`、`runCommand`/`openInteractive`/`writeInteractive`、`executeModelNetwork`、`writeCredential`/`replaceCredential`/`deleteCredential`，必须经 `effect-policy` 单链（或明确属 App 驱动并受 Host 沙箱档位硬拦的传输），并同步登记在 [`packages/sdk/test/host-call-sites.test.ts`](../../packages/sdk/test/host-call-sites.test.ts) 的 `GATES` 表中写明所过门控；搬迁后及时删除过时行。
   - 改模型发送路径时，从单次 Run 和使用工具的 Agent 入口各跑一遍 [Model 派发测试](../../packages/sdk/test/model-attempts.live.test.ts)。用本地服务收到的请求核对 App 逐次核准、重试上限、跨源凭据和 `usage-recorded.callId`。确认拒绝、取消和回放不追加请求。策略只交给 Model 一层。
4. **改动 Host 协议（当前 `5.0`）或 Tauri 原生边界**：
   - 同步更新 TS 侧（`packages/sdk/src/host/core/`、`host/plugin/tauri*.ts`、`host/plugin/node*.ts`）与 Rust 侧（`crates/prologue-host-contract/`、`crates/prologue-host-tauri/`、`build.rs`、`permissions/`）。
   - `tauri-contract.test.ts` 会机械对账全部 `#[tauri::command]` 函数名/参数名/JS `invoke` 键、Rust 响应结构体字段与 JS 解码器、`build.rs` `COMMANDS` 与 `generate_handler!`、最小默认 ACL 档位（`default.toml` 不含写盘/命令/租约）以及双端共享常量（`HARD_SENSITIVE`、`PROTECTED_SEGMENTS`、`PROVIDER_REASON_PHRASES`、`REASON_READ_STATUSES`、`PROCESS_OUTPUT_WINDOW_*`、`MAX_RESPONSE_*`）。
   - 严禁手改 `crates/prologue-host-tauri/permissions/autogenerated/` 下的生成文件（通过 `cargo build` 触发 `build.rs` 重生成）。
5. **同步模块与架构文档**：
   - 行为或边界变更须同 PR 更新受影响的 `packages/sdk/src/<module>/README.md`、`crates/*/README.md`、[`docs/product/architecture.md`](../product/architecture.md)、[`SECURITY-INVARIANTS.md`](./SECURITY-INVARIANTS.md) 及 [`docs/SSOT-MATRIX.md`](../SSOT-MATRIX.md)，并跑通 `pnpm quality:docs`。

---

## 5. 工作树、Git 纪律与诚实交付

- **隔离工作树**：并行或专项开发统一使用独立 `git worktree`，避免污染主检出目录。
- **工作树保护红线**：严禁 `git add -A`、`git add .`、`git reset --hard` 或未授权清理；未经用户明确要求，严禁 `commit`、`push`、`merge`、打标签、发布或改写历史。
- **历史 `Archive/` 隔离**：退役旧实现与已完成切片均留在 Git 历史中，永不在工作树新建 `Archive/` 目录，也不引入 build/test/package。
- **立即停止并报告条件**：需求或完成门不清；真实消费者无法运行；同一阻塞两次验证无新证据；需改公开合同、Host 安全边界或单一写主人；补丁开始互相补偿；实现超出当前合同。
- **诚实交付五要素**：明确写清 ① 调用方现可做什么；② 达到的完成等级；③ 实际改动范围；④ 实跑命令与结果、未跑项及原因；⑤ 剩余风险与下一步。
