# Prologue

Prologue 是可独立嵌入 App 的无 UI AI Client / Agent Runtime SDK。

它负责模型调用、Session/Run、Agent 执行、Tool、安全审批和 Host 边界；不提供产品 UI，也不拥有消费 App 的业务对象和交互状态。

## 当前状态

- `packages/sdk`：唯一 npm 包（`@prologue/sdk`），提供 `.`、`./node`、`./tauri`、`./native`、`./testing`、`./experimental` 和 `./illustration` 等公开入口；终态 29 个模块均已按 [`packages/sdk/src/README.md`](./packages/sdk/src/README.md) 落地实现，并由 `packages/sdk/test/live-tree.test.ts` 机械守卫单向层依赖、无环与 barrel 边界。
- `crates/prologue-host-contract`、`crates/prologue-host-tauri`：Host 协议 5.0 线契约与桌面 Host（支持 macOS Seatbelt / Linux Bubblewrap+seccomp OS 命令隔离、受控出网与原生吸入；`@tauri-apps/api` 为可选 `peerDependency`，Node 消费方零运行时依赖）。
- 已跑通：多协议真实流式模型调用、授权根内读改文件与 OS 隔离命令执行闭环、副作用审批/对账/恢复、MCP（stdio/HTTP）、多 Agent 编排与干净离线包消费验证。

目标与推进顺序看 [`GOAL.md`](./GOAL.md) 与 [`docs/slices/requirement-order.md`](./docs/slices/requirement-order.md)。

## 现役文档

- [文档总索引（SSOT）](./docs/SSOT-MATRIX.md) 与 [文档路由](./docs/README.md)
- [产品需求](./docs/product/requirements.md)（总纲与 [`docs/product/requirements/`](./docs/product/requirements/) 分册）
- [技术架构](./docs/product/architecture.md)
- [桌面嵌入指南](./docs/embedding-desktop.md)
- [开发协议](./AGENTS.md) 与 [开发手册](./docs/development/DEVELOPMENT.md)（含 [代码质量与防腐](./docs/development/CODE-QUALITY-AND-ANTICORRUPTION.md)、[安全不变量](./docs/development/SECURITY-INVARIANTS.md)）
- [代码审查 Skill](./skills/prologue-code-review/SKILL.md)
- [当前切片规范与执行队列](./docs/slices/README.md)

## 核心边界

```text
Consumer App
→ @prologue/sdk public API
→ Runtime / Session / Agent
→ narrow Port
→ Native Host
→ Model provider / filesystem / process
```

- API Key 与 secret 不进入 JavaScript 域代码（Tauri / 原生 Host）；Node Host 是同进程开发 / headless Host，密钥只留在 Host 闭包里，同进程代码仍读得到，见 [`host/README`](./packages/sdk/src/host/README.md)。
- 文件和命令由 Host 在用户授权范围内执行。
- 副作用经过准备、策略/审批、执行和回执；结果不确定时不自动重放。
- 一个 npm 包 `@prologue/sdk`（终态 29 模块封闭集合），按真实需要演进，不为对称建空壳。

## 验证

固定工程门禁为 `pnpm quality`：严格类型与构建、公开 API 形状（`scripts/public-api.mjs`）、相对 merge-base 的增量类型安全欠账（`scripts/quality-ratchet.mjs`）、活文档相对链接、关键合同与恢复回归、干净离线包消费者验收，以及 Rust `fmt` / `clippy` / `test`。CI 使用同一入口（另在 macOS 跑 `pnpm quality:host-cage`）。公开合同确需变化时，先评审差异，再运行 `pnpm quality:api:update`；增量类型安全比较基线可用 `QUALITY_BASE` 指定。

主测试套件可单独运行。

```bash
pnpm exec tsc -p tsconfig.typecheck.json --noEmit && pnpm exec vitest run packages/sdk/test && cd crates && cargo check
```

SDK 的 live 测试覆盖真实存储、文件、进程和本机回环。真实服务单独运行 pnpm test:live-provider，需要已授权的凭据和费用。操作系统实测另走 pnpm test:os-smoke。桌面应用的实际握手与执行另验，跳过项均不计作通过。
