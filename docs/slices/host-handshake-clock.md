# Slice：握手能力表与时钟读数

> 状态：done
> 完成等级：握手按完成门验收；时间带前提（见下）
> 队列位置：第 1 段 ·「[Host 握手](../product/requirements/modules/host/handshake.md)」与「[时间](../product/requirements/modules/host/clock.md)」
> 落点：`host/`（原生侧 `crates/`）、`kernel/`（时钟值类型）、`composition/`（缺能力时创建失败）

## 用户结果

App 创建 Runtime 时可以声明「我需要哪些 Host 能力」。Host 诚实报出每一项到底是有、无、不可用还是未确定；缺了 App 要的，创建就失败，**后续 Host 命令次数为零**。能力表里没有的隔离不会被写成已有。

时钟读数由 Host 提供且单调可核对；测试可以拨快。

## 当前问题与证据

现役实现四处对不上完成门：

1. **`createRuntime` 完全不检查能力表。** 拿到 receipt 就直接 `state = "ready"`（`composition/core/runtime.ts`）。完成门要求「缺能力时 Runtime 创建失败」。
2. **能力表是扁平字符串数组。** `capabilities: readonly string[]`，Node Host 报 `["handshake","credential","model.network","workspace"]`。只能表达「有」，无法表达「沙箱不可用」或「未确定」。完成门要求「能力表里没有的隔离不会被写成已有」，分册要求「未确定不能当有」。
3. **JS 侧不核协议版本。** `readHandshake` 校验字段但不比 `protocol.major/minor`。分册第 2 步要求「对不上就失败，后续命令次数为零」。
4. **`monotonicMs` 是假的。** Rust 侧硬编码 `monotonic_ms: 0.0`，Node 和内存 Host 都写 `monotonicMs: 0`。分册要求「返回单调、可核对的时间」。

## 调用链与 owner

```text
App → createRuntime({ app, host, require })
→ Host.handshake            （Host 写：能力四态 + 协议版本 + 时钟基线）
→ 核协议版本                 （对不上 → 失败，后续命令为零）
→ 求交 require ∩ 能力表      （缺 → 失败，后续命令为零）
→ Runtime ready
→ Host.readClock            （领域问「现在几点」，不直取系统时钟）
```

- **Host 写**能力声明、协议版本、时钟读数。Runtime 只消费。
- **`composition/` 写**创建失败的判定。它不发明能力，只求交。
- 能力表的**对外查询入口**归第 2 段「能力是否可用」，本刀不做。

## 包含

- `HostCapability` 闭集与 `HostCapabilityState`（`present` / `absent` / `unavailable` / `undetermined`）。
- 能力表覆盖分册点名的 `secrets`、`network`、`clock`、`storage`、`sandbox`，加现役的 `workspace.read`；`workspace.write`、`workspace.command` 诚实报 `absent`。
- `createRuntime` 的 `require` 参数与求交；协议版本核对；两者失败都零后续命令。
- `Host.readClock()`：Node 与 Tauri 用真实单调钟，内存 Host 可注入虚拟钟并拨快。
- `shutdown()` 之后 Runtime 不再放行任何 Host 命令。

## 不包含

- 能力表的对外查询入口、调用前核对、请求 vs 实际进回执 → 第 2 段「能力是否可用」。
- 原子存储、沙箱的**实现** → 本刀只诚实声明它们现在没有。
- 多窗口锁、无界面 Host 的独立形态（分册标为「应有」）。
- 领域侧的过期/租约/定时消费者 → 见下方前提。

## 行为

- **正常**：协议对上、`require` 全部 `present`，Runtime ready；`readClock` 返回单调递增读数。
- **失败**：协议对不上 → `HOST_PROTOCOL_MISMATCH`；`require` 里有非 `present` 的 → `HOST_CAPABILITY_MISSING`，错误里说清哪一项是什么状态。两种失败之后 Host 命令次数为零。
- **`undetermined` 不当有**：`require` 里的项若是 `undetermined`，按缺处理，创建失败。
- **取消**：握手未完成时放弃不留半开 Runtime（`state` 不进 `ready`）。
- **恢复**：不沿用上一进程的能力表。`shutdown()` 后命令一律 `RUNTIME_NOT_READY`。

## 前提

时钟完成门第一条「测试里拨快能使等待过期」**需要一个领域侧过期消费者**。当前生产路径上唯一的超时是模型发网，由 Host 自己用系统时钟强制——这符合分册（Host 可以用真实钟，领域不行）。本刀交付 Port 与虚拟钟，**「拨快使等待过期」到第 6 段「等人」有真实过期语义时复验**，届时把该项退回 `[~]`。

## 允许修改路径

`packages/sdk/src/{kernel,host,composition,testing}/`、`packages/sdk/test/`、`crates/prologue-host-contract/`、`crates/prologue-host-tauri/`、`docs/slices/`、`docs/slices/requirement-order.md`。

## 验证

```bash
pnpm exec tsc -p tsconfig.typecheck.json --noEmit && pnpm exec vitest run packages/sdk/test && cd crates && cargo check
```

真实证据：Node Host 上 `readClock` 两次读数单调递增且与墙钟一致；`require: ["sandbox"]` 在真实 Host 上创建失败（沙箱确实没有）；已有的两协议与只读 Agent live 测试不回退。

内存 Host 只测求交、协议不匹配、零后续命令和虚拟钟拨快，不算真实证据。

## 完成情况

已跑：`tsc`（0 error）、`vitest run packages/sdk/test`（33 passed）、`cargo check`（通过）。

真实证据（`host-handshake-clock.live.test.ts`，真实 Node Host、真实进程）：

- 能力表诚实——`sandbox`、`storage`、`workspace.write` 报 `absent`，`workspace.read`、`clock` 报 `present`。
- `require: ["sandbox"]` 在真实 Host 上创建失败，错误说清 `sandbox is absent`。
- 单调钟真的在走：`setTimeout(25)` 之后前进 ≥20ms，且单调钟不是墙钟的复制品（`monotonicMs < wallTimeMs`）。硬编码 `0` 会被这条抓住。
- 身份由握手派生：`runtimeInstanceId` 含真实进程号，App 传不进来。

内存 Host 侧（`host-handshake-clock.test.ts`，10 项）：协议 major 不匹配失败且**后续命令数为 0**、minor 前进仍可用、`undetermined` 与 `unavailable` 都按缺处理、时钟永远必需、拨快后读数看到新值、`shutdown` 后拒绝命令。

Tauri Host 实现同一合同（真实 `Instant` 单调钟 + 同一份四态声明），本刀未在桌面窗口里跑——**桌面 smoke 未跑**，不计入完成证据。
