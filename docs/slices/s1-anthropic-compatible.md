# Slice：Anthropic-compatible 真实流式调用

> 状态：done
> 完成等级：功能可用
> 对应：里程碑「真实模型调用」第二刀；队列见 [第 4 段 · 只调模型](./requirement-order.md)

## 用户结果

FlyLeaf 里选 `anthropic-compatible`，填 Messages URL、API Key、model，点开始，看到真实字流出来；能取消；失败可懂。JavaScript 读不回 Key。OpenAI-compatible 上一刀保持可用。

## 当前问题

第一刀只认 OpenAI Chat Completions，Host 只注入 `Authorization: Bearer`。Anthropic 用 `x-api-key` 和另一套 SSE。

## 调用链

与上一刀相同。差别只在：adapter 组 Messages 请求体、解析 `content_block_delta`；Host 按 `authScheme` 注入密钥头，JS 不传 Key。

## 包含

- 协议字面量增加 `anthropic-compatible`。
- `endpoint` 仍是完整 HTTPS URL（例如 `https://api.anthropic.com/v1/messages`）。
- Host prepare 增加 `authScheme`: `bearer` | `x-api-key`；禁止 JS 自带 Authorization / x-api-key。
- FlyLeaf 增加协议选择，切换时换默认 endpoint/model。

## 不包含

协议探测、失败换协议、工具调用、思考块过滤、模型目录。

## 允许修改路径

与上一刀相同：`packages/sdk` 的 kernel/host/composition/session/model/testing 与 test、`crates/prologue-host-contract`、`crates/prologue-host-tauri`、`docs/slices/`、FlyLeaf 面板与 Host 接线。

## 验证

```bash
pnpm exec vitest run packages/sdk/test
cd crates && cargo check
```

真实 Anthropic-compatible smoke 已通过：FlyLeaf 对 MiniMax-M3 Messages 口（`https://api.minimaxi.com/anthropic/v1/messages`）流式输出。Host 注入 `x-api-key`。Mock 不计入。

## 后续修正（路线重置时补记）

- 当时记为「已跑」的 `tsc -p tsconfig.typecheck.json` 实际有 5 个 error（Node Host 的 fetch/流类型与跨闭包收窄）。已修，现在这条门是真绿。
- 现役树的 22 个空模块壳、90 个占位文件、`prologue-storage` 与 `adeptify-compat` 已移入 `Archive/`。强制补齐 Archive 旧包的 `package-shells` 测试已换成守「零空壳」的结构测试。
- 完成证据标准改为真实 Host + 真实 Provider + 真实磁盘；消费 App 降为可选展示。
- 推进顺序改由 [`requirement-order.md`](./requirement-order.md) 决定。**本刀是里程碑验证记录，不等于队列上相关各项已按分册完成门落地**——那些项在队列里标 `[~]`。
