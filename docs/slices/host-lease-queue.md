# 租约排队——拿不到可登记「轮到我叫我」

> 对照别家 harness 补缺第 18 项（最后一项）：多窗口锁与租约排队。
> 需求：[`host/lease.md`](../product/requirements/modules/host/lease.md) 「应有：排队等待」、[`host/handshake.md`](../product/requirements/modules/host/handshake.md) 「应有：多窗口锁」。
> 模块 Contract：[`host/README.md`](../../packages/sdk/src/host/README.md)、[`workspace/README.md`](../../packages/sdk/src/workspace/README.md)。
> 状态：done（2026-09-30）。

## 完成后能做什么

两个窗口（两个进程）同时改同一个授权根里的同一个文件时，今天第二个立刻收到 `LEASE_HELD`，模型只能自己重试。这一刀之后：

1. **Host 合同多一个口 `waitLease`**：拿不到就登记一张票，**轮到我叫我**——先来先得，轮到且资源空着时 Host 把租约交回来，形状和 `acquireLease` 一样。
2. **不插队。** 有人登记在前时，`acquireLease` 也报 `LEASE_HELD`（消息说明有人在等）。「后来的直接抢到」和「谁后写谁赢」是同一件事的两半。
3. **等不到就明确失败。** `timeoutMs` 到了还没轮到 → `LEASE_WAIT_TIMEOUT`，票撤掉；`signal` 取消 → `CANCELLED`，票撤掉。**已经拿到的不会因为取消悄悄留着**：取消和拿到撞车时，拿到的那份当场放开。
4. **崩溃的等待者不堵队。** 票带到期时刻（= 它自己的超时），过期的票不算数，后来者顺手清掉。
5. **补丁那一侧接上**：`config.workspace.leaseWaitMs`（默认 `0` = 照旧立刻报 `LEASE_HELD`）。大于零时 `applyPatch` 走 `waitLease`；等到之后 Host 仍比对基础内容——**另一个窗口真的改过就报 `PATCH_BASE_CHANGED`，不覆盖**。排队解决的是「瞬时撞上」，不是「合并冲突」。

## 调用链和写主人

```text
App / Agent 工具
→ WorkspaceMutator.applyPatch（进程内排队 → waitLease 或 acquireLease → dispatch → Host.applyPatch → releaseLease）
→ PrologueHost.waitLease
→ Node：<store>/leases/<stem>.waiters/<ticket>.wait + 定时复核（跨进程）+ 进程内释放即唤醒
   Tauri：lease_wait / lease_wait_cancel → Rust LeaseStore::wait（同一 guard flock，票在 <stem>.waiters/）
   Memory：进程内票，虚拟钟拨快即结算超时
```

只有 Host 记租约和票。JavaScript 侧不能宣布「轮到我了」；谁拿到仍由 `O_EXCL` / `create_new` 裁决。

## §3.7 四层

- **硬边界：** 只有 Host 记租约和票；先来先得不可配；等到之后 Host 仍核基础内容；没接 `waitLease` 的 Host 明确失败，不在 JS 侧凑一个轮询。
- **插件：** 三台 Host 各自实现同一语义（Node 票文件 + 定时复核；Tauri → Rust；Memory 进程内）。
- **App 可配：** `config.workspace.leaseWaitMs`（补丁最多等多久，0 = 不等）；`createNodeHost({ leaseWaitPollMs })`（Node Host 跨进程复核间隔，默认 50ms——换成 CI 跑批可以拉长）。
- **终端用户可调：** 无。「另一个窗口正在改」要不要提示，归消费 App。

## 包含 / 不包含

包含：`waitLease` 合同、三台 Host 实现、`acquireLease` 让位给登记在前的票、`LEASE_WAIT_TIMEOUT`、补丁路径接线与配置、Tauri 取消命令、Rust 两进程证据、文档与队列。

不包含：`orchestration/claim` 的任务认领改走排队（它有自己的过期 → 对账语义，等真有等待需求再接）；`listLeases` 列等待者；跨 Host 品种共享同一份票（Node 与 Tauri 各自的存储根本来就不同）；多窗口共享一份 Runtime（那是 App 进程模型的事）。

## 允许修改路径

`packages/sdk/src/kernel/core/error.ts`、`packages/sdk/src/host/{core/contract.ts,plugin/node-lease.ts,plugin/node.ts,plugin/tauri.ts,README.md}`、`packages/sdk/src/testing/api/memory-host.ts`、`packages/sdk/src/composition/core/config.ts`（原在 `runtime/core/`）、`packages/sdk/src/workspace/{core/mutate.ts,README.md}`、`packages/sdk/src/composition/core/runtime.ts`、`crates/prologue-host-tauri/{src/lease.rs,src/lib.rs,tests/lease.rs}`、`packages/sdk/test/{host-lease-queue.test.ts,host-lease-queue.live.test.ts,tauri-lease.test.ts}`、`docs/product/requirements/modules/host/{lease.md,handshake.md}`、`docs/slices/{requirement-order.md,README.md}`。

## 正常 / 失败 / 取消 / 恢复

- 正常：A 占着，B `waitLease`；A 放开 → B 拿到，形状同 `acquireLease`。三个等待者按登记顺序依次拿到。
- 失败：`timeoutMs` 内没轮到 → `LEASE_WAIT_TIMEOUT`，票撤掉，后来者不受影响；有人在等时 `acquireLease` → `LEASE_HELD`。
- 取消：`signal` 取消 → `CANCELLED`，票撤掉；撞上刚拿到的那份当场放开，不留。
- 恢复：等待者崩了，它的票到期即失效；持有者崩了，租约到期后队首拿到。都由 Host 时钟说了算。

## 验证

- `host-lease-queue.test.ts`（内存 Host，虚拟钟）：先来先得、超时、取消、不插队、补丁接线（配置 0 不等 / 大于 0 等）。
- `host-lease-queue.live.test.ts`（真实 Node Host，两三个 Host 实例共用一个落盘位置）：放开之后才拿到、三人排队顺序、超时撤票、不插队、取消撤票、崩溃等待者票过期、补丁路径等到即写 / 对方真改过报 `PATCH_BASE_CHANGED`。
- `tauri-lease.test.ts`：`lease_wait` / `lease_wait_cancel` 命令名与键；取消后迟到的租约当场放开。
- `cargo test -p prologue-host-tauri`：同一目录两个 `LeaseStore` 排队、超时、不插队、取消，两进程真实等待。
- 变异：去掉「不插队」判断、去掉超时撤票、去掉队首判断，各自至少一条测试红。
- typecheck、structure、build。

## 完成标准

上面的验证全绿（live 在真实 Node Host 上跑过）；lease.md 与 handshake.md 的两条「应有」改为已做；队列两行更新；slices README 记 done。
