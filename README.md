# Prologue

Prologue 是可独立嵌入 App 的无 UI AI Client / Agent Runtime SDK。

它负责模型调用、Session/Run、Agent 执行、Tool、安全审批和 Host 边界；不提供产品 UI，也不拥有消费 App 的业务对象和交互状态。

## 当前状态

- `packages/sdk`：唯一 npm 包（`@prologue/sdk`），提供 `.`、`./node`、`./tauri`、`./testing`、`./experimental` 五个公开子路径；终态 29 个模块均已按 [`packages/sdk/src/README.md`](./packages/sdk/src/README.md) 落地实现，并由 `packages/sdk/test/live-tree.test.ts` 机械守卫单向层依赖、无环与 barrel 边界。
- `crates/prologue-host-contract`、`crates/prologue-host-tauri`：Host 线协议与桌面 Host（`@tauri-apps/api` 为可选 `peerDependency`，Node 消费方零运行时依赖）。
- 已跑通：多协议真实流式模型调用、授权根内读改文件与命令执行闭环、副作用审批/对账/恢复、MCP（stdio/HTTP）、多 Agent 编排与干净离线包消费验证。
- 旧实现在 [`Archive/`](./Archive/README.md)，全部 `RETIRED`，只作参考，不整树迁回。

当前阶段和开发顺序只看 [`GOAL.md`](./GOAL.md)。

## 现役文档

- [产品需求](./docs/product/requirements.md)（总纲与 [`docs/product/requirements/`](./docs/product/requirements/) 分册）
- [技术架构](./docs/product/architecture.md)
- [开发协议](./AGENTS.md)
- [当前切片](./docs/slices/README.md)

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
- 一个 npm 包 `@prologue/sdk`；按真实需要逐块实现，不预建全量模块。

## 验证

固定工程门禁为 `pnpm quality`：严格类型与构建、公开 API 形状、相对 merge-base 的复杂度/静态欠账、活文档链接、关键合同与恢复回归、离线安装消费者，以及 Rust fmt/clippy。CI 使用同一入口。公开合同确需变化时，先评审差异，再运行 `pnpm quality:api:update`；增长比较基线可用 `QUALITY_BASE` 指定。

全量测试另外运行（包括需要凭据或桌面环境的测试）：

```bash
pnpm exec tsc -p tsconfig.typecheck.json --noEmit && pnpm exec vitest run packages/sdk/test && cd crates && cargo check
```

真实证据（Provider / 磁盘 / 命令）走 `*.live.test.ts`，需要本机 `.env.local` 里的 Key；缺 Key 时这些测试跳过，**跳过不得当成完成证据**。
