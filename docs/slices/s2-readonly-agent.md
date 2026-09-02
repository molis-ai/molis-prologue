# Slice：只读 Coding Agent（SDK 内调通）

> 状态：done
> 完成等级：功能可用
> 对应：里程碑「只读代码问答」；队列见 [第 7～9 段](./requirement-order.md)。本刀不动消费 App

## 用户结果

不打开 FlyLeaf。SDK 里授权一个真实本地目录后，一次 Agent Run 能 list / search / read，并基于文件内容回答。越界和符号链接逃逸失败。取消有效。Key 不进 JS 读回。

本刀由开发者脚本/测试跑通，不需要人点 UI。

## 当前问题

S1 只会调模型。没有授权根，没有工具循环，Host 不碰磁盘。

## 调用链

```text
测试或 Node 脚本
→ createRuntime / Session.startRun（rootRef）
→ 单 Agent 循环（公开 SDK）
→ 模型若要工具：list / search / read
→ Host 在授权根内读盘
→ 工具结果回到同一 Run
→ 文本 / 工具活动 / 完成或失败
```

授权根和路径沙箱的 owner 是 Host，不是 policy，不新建 authorization 包。

## 包含

- Host：`authorizeRoot`、`listDir`、`searchFiles`、`readFile`。
- Node Host：真实 HTTPS + 真实文件系统，供本刀验证。
- Tauri Host 实现同一合同，供以后前端用；本刀不改 FlyLeaf。
- 三个只读工具；单 Agent 循环；OpenAI `tool_calls` 与 Anthropic `tool_use`。
- Memory Host 虚拟文件，测循环和越界。

## 不包含

FlyLeaf UI、写文件、命令、policy 包、MCP、多 Agent、协议探测、思考块过滤。

## 允许修改路径

`packages/sdk` 的 kernel/host/composition/session/model/testing/agent/tool 与 test、`crates/prologue-host-contract`、`crates/prologue-host-tauri`、`docs/slices/`。

## 验证

```bash
pnpm exec vitest run packages/sdk/test
cd crates && cargo check
```

真实证据已通过：Node Host 授权 `packages/sdk/test/fixtures/s2-project`，MiniMax-M3 Anthropic-compatible 用工具读到 `ORANGE-QUINCE-42`。Memory Host 只测循环和越界，不算读盘证据。FlyLeaf 未改。

## 后续修正（路线重置时补记）

- 当时记为「已跑」的 `tsc -p tsconfig.typecheck.json` 实际有 5 个 error（Node Host 的 fetch/流类型与跨闭包收窄）。已修，现在这条门是真绿。
- 现役树的 22 个空模块壳、90 个占位文件、`prologue-storage` 与 `adeptify-compat` 已移入 `Archive/`。强制补齐 Archive 旧包的 `package-shells` 测试已换成守「零空壳」的结构测试。
- 完成证据标准改为真实 Host + 真实 Provider + 真实磁盘；消费 App 降为可选展示。
- 推进顺序改由 [`requirement-order.md`](./requirement-order.md) 决定。**本刀是里程碑验证记录，不等于队列上相关各项已按分册完成门落地**——那些项在队列里标 `[~]`。
