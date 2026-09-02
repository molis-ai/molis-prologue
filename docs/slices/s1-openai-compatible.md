# Slice：OpenAI-compatible 真实流式调用

> 状态：done
> 完成等级：功能可用
> 对应：里程碑「真实模型调用」第一刀；队列见 [第 4 段 · 只调模型](./requirement-order.md)

## 用户结果

FlyLeaf 用户填 endpoint、API Key、model，点开始，看到真实字一个个出来；能取消；失败原因能看懂。JavaScript 读不回 API Key。

## 当前问题

现役 `@prologue/sdk` 和 Host crate 是空壳。没有握手、没有只写密钥、没有发网。Mock 不能当完成证据。

## 调用链与 owner

```text
FlyLeaf UI（产品交互）
→ @prologue/sdk 公开 API（Runtime / Session / Run）
→ Host 握手、只写 credential、发 HTTP、回流式字节（原生真值）
→ OpenAI-compatible adapter 解析公开事件（SDK）
→ FlyLeaf 展示
```

- FlyLeaf 拥有输入框、按钮和展示。
- Prologue 拥有 Runtime / Session / Run 状态和公开事件。
- Host 拥有密钥和网络。

## 包含

- 公开 `createRuntime`、`createTauriHost`、Session、Run、只写 credential、流式 `text-delta` / 终态。
- 协议字面量只有 `openai-compatible`。`endpoint` 是 Chat Completions 的完整 URL。
- Host 命令：handshake、credential_write、model_network_prepare / execute / cancel / inspect。
- 内存 Host 只测状态机，不算完成证据。

## 不包含

Anthropic、协议探测、Agent/Tool、模型目录、Session 持久化、Archive 整树迁回、另外 24 个空模块、`prologue-storage`。

## 允许修改路径

Prologue：`packages/sdk/package.json`、`packages/sdk/src/index.ts`、`packages/sdk/src/{kernel,host,composition,session,model,testing}/{core,api,plugin}/`、`packages/sdk/test/`、`crates/prologue-host-contract/`、`crates/prologue-host-tauri/`、`docs/slices/`。

FlyLeaf：`package.json`、`src-tauri/Cargo.toml`、`src-tauri/src/lib.rs`、`src-tauri/capabilities/`、`src/App.tsx`、新建 `src/` 面板、`src/styles.css`。

不碰 GOAL S0 未提交清场 diff。

## 行为

- 正常：握手 → 只写 Key → 开 Session/Run → 流式文本 → `completed`。
- 失败：公开错误，不含 Key 和 raw 正文。
- 取消：`cancelled`，不写成 Provider 失败或成功。
- 不支持的协议：立即失败，不发网。
- 进程内 Session/Run；不承诺重启恢复。

## 验证

```bash
pnpm exec vitest run packages/sdk/test
cd crates && cargo check
```

真实 smoke：经 Tauri Host 打真实 OpenAI-compatible endpoint；再测取消和一次失败。没有 Key 时标明未跑，不得用 Mock 充完成。

已跑：`pnpm exec tsc -p tsconfig.typecheck.json --noEmit`、`pnpm exec vitest run packages/sdk/test`（5 passed）、`cd crates && cargo check`。真实 Provider smoke 未跑（本环境没有用户 Key）。

FlyLeaf 只从 `@prologue/sdk` 包根 import。

## 后续修正（路线重置时补记）

- 当时记为「已跑」的 `tsc -p tsconfig.typecheck.json` 实际有 5 个 error（Node Host 的 fetch/流类型与跨闭包收窄）。已修，现在这条门是真绿。
- 现役树的 22 个空模块壳、90 个占位文件、`prologue-storage` 与 `adeptify-compat` 已移入 `Archive/`。强制补齐 Archive 旧包的 `package-shells` 测试已换成守「零空壳」的结构测试。
- 完成证据标准改为真实 Host + 真实 Provider + 真实磁盘；消费 App 降为可选展示。
- 推进顺序改由 [`requirement-order.md`](./requirement-order.md) 决定。**本刀是里程碑验证记录，不等于队列上相关各项已按分册完成门落地**——那些项在队列里标 `[~]`。
