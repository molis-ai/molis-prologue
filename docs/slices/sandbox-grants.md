# 沙箱内点名扩权：这一笔再要几条路径或网络，批准后按声明跑，不摘沙箱

> 状态：done（2026-09-30）。队列项：[沙箱落地](../product/requirements/modules/host/sandbox.md)「应有：沙箱内点名扩权」由应有落地；来源是 2026-09-30 对照别家 harness 的第 9 项。

## 完成后能做什么

一条命令可以**点名**说「除了沙箱里已有的，这一笔还要读 `/Users/me/.npmrc`、还要出网」。人批的就是这句话；批准之后命令**仍在沙箱里跑**，Host 只按声明放开点名的那几处。它和「逃出沙箱」（`escalate`）是**两件事**：一个是「多给我这几样」，一个是「别管我了」。

调用方有两个：App 经 `createMutator(...).prepareCommand({ grants })`；模型经系统工具 `run-command` 的 `grants` 参数。两条路进的是同一个 `prepareCommand`，同一道门。

## 当前问题与证据

- [sandbox.md](../product/requirements/modules/host/sandbox.md) 标应有：「命令仍在沙箱里跑，但这一笔可以点名再要若干路径或网络；批准后按声明执行，不是把沙箱摘掉。要等策略侧的等待实体接进来才有真实消费者。」等待实体早已接进来（队列第 188 条），前提已满足。
- 现役只有 `escalate`：要么整个出沙箱，要么什么都不加。Codex 的 `with_escalated_permissions` 也是整个出去；Claude Code 的 additionalDirectories 是会话级。这里做的是**一笔一份**的点名。
- 两台现役 Host（Node、Tauri crate）都诚实报 `sandbox: absent`：它们本来就没在挡。所以本刀在 Host 侧能证明的是**声明进了 Host、坏声明零派出**；「按声明放开」的 OS 落地随真 OS 隔离一起来，本刀不假装。

## 调用链与写主人

```text
App / 模型 → prepareCommand({ grants })      // 工作区：校验形状、正规化、进指纹（另一笔）
  → runCommand → effects.prepare({ grants }) // 策略：点名要的不在冻住档位里 → 再问一次；never → 拒
  → 等人（why 说清要了什么；Review 资源带 grants）
  → dispatch → host.runCommand({ ..., grants }) // Host：再核（绝对路径、形状），有 OS 隔离时按声明放开
```

- **写主人：** 声明的形状与正规化归 Host 合同（`host/core/sandbox-grants.ts`），两处边界（工作区准备、Host 执行）各核一次，用的是同一份实现。
- 策略求值归 `effect-policy/core/rules.ts`，新加一档 `sandbox-grant`，排在「逃出沙箱」之后、「人批过的」之前。
- 落盘：`grants` 跟着 Effect 提案进 `stored-policy`，重启读回来还在。

## 四层

- **硬边界：** 点名要的不在冻住档位里就**必须再问一次**——显式 allow、沙箱里批过的批准都盖不过，只有当时一并批了这些点名的批准（带盖得住的 `grants`，或带 `escalation`）免得掉；点名里有真凭据路径的整笔硬拒；拒绝照样拒；`never` 把它变成拒绝。`escalate` 和 `grants` 不能同时给。声明进指纹：带点名的是另一笔。
- **可替换：** 无。Host 按自己的隔离能力落实；报 `absent` 的 Host 照跑、不假装已隔离。
- **App 可配：** 无新配置——这是每一笔的输入，不是阈值。
- **用户可调：** 人对着那笔等待点头或拒绝，归 App UI。

## 包含

- `SandboxGrants { paths?: [{ path, access: "read" | "write" }], network?: boolean }`；`CommandRequest.grants`、`CommandPlan.grants`、`CommandReview.grants`、`EffectProposal.grants`、`PolicyTarget.grants`。
- 求值：点名要的**已经在冻住档位里**（全开档下的路径、已开网时的网络）不再问；其余问一次，`never` 拒。
- `run-command` 系统工具多一个 `grants` 参数。
- Node Host：执行前再核声明；Tauri Host：线协议带 `grants`，Rust 侧收下并核绝对路径。
- 分册、README、队列、切片索引。

## 不包含

- OS 级「只放开点名那几处」的真实隔离（两台 Host 都报 `absent`；随真 OS 隔离一起做）。
- `start-command` / 交互会话的点名（同一条准备入口，本刀只接 `run-command`）。
- 「本轮以后都准」。

## 允许修改路径

`packages/sdk/src/host/core/{contract,index,sandbox-grants}.ts`、`host/api/index.ts`、`host/plugin/{node-mutation,tauri}.ts`；`effect-policy/core/{rules,chain,stored-policy}.ts`；`workspace/core/mutate.ts`；`tool/core/system.ts`；`composition/core/system-tools.ts`；`src/index.ts`；`crates/prologue-host-contract/src/lib.rs`、`crates/prologue-host-tauri/src/{lib,mutation}.rs`、`crates/prologue-host-tauri/tests/mutation.rs`；测试 `packages/sdk/test/sandbox-grants.test.ts`、`workspace-node.live.test.ts`；文档 `docs/product/requirements/modules/host/sandbox.md`、`kernel/effect-policy/{pending,rules}.md`、`modules/workspace/command.md`、三份模块 README、`docs/slices/{requirement-order,README}.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：点名 → 问一次 → 点头 → 命令跑，Host 收到的 `grants` 和人看到的一字不差。
- 失败：相对路径、空声明、`escalate + grants` 同给 → `COMMAND_DENIED`，零准备零派出；`never` 下未覆盖的点名 → `EFFECT_NOT_AUTHORIZED`，零派出；绕开 JS 直接给 Host 一份坏声明 → Host 自己拒，零进程。
- 取消：等人时取消，零派出。
- 恢复：带 `grants` 的提案落盘，重启读回来仍带着。

## 验证与完成标准

1. `tsc` 两份；`vitest run packages/sdk/test/sandbox-grants.test.ts packages/sdk/test/workspace-node.live.test.ts packages/sdk/test/sandbox-escalation.test.ts packages/sdk/test/command-review.test.ts packages/sdk/test/tool-*.test.ts`。
2. 真实 Node Host：点名读一个根外文件 → 问人 → 点头 → 真进程真的读到了它；坏声明直打 Host 入口零进程。
3. 变异测试：去掉「未覆盖就问」、去掉「进指纹」、去掉 Host 再核，对应用例变红。
4. `cargo test -p prologue-host-tauri`（能跑就跑；跑不了写「未跑」）。

## 落地记录

- 代码：`host/core/sandbox-grants.ts`（形状、正规化、描述；两道边界共用）；`CommandRequest.grants`；`rules.ts` 新档 `sandbox-grant`（只问档位里没有的那部分）；`chain.ts` / `stored-policy.ts` 跟提案落盘；`mutate.ts` 准备时核第一道、互斥、进指纹、进 Review、进提案摘要；`run-command` 工具多一个 `grants` 参数；Node Host 执行前再核；Tauri TS 过线、Rust `CommandGrants` 收下并核绝对路径（`cargo test --test mutation` 17 通过，含新用例）。
- 证据：`sandbox-grants.test.ts` 11 条（求值、指纹、形状、重启、经 `run-command` 的三条路）；`workspace-node.live.test.ts` 2 条真实 Node Host（点名读根外文件真的读到了；绕开 JS 的坏声明零进程）。四个变异各自敏感：去掉「档位里没有就问」7 红、覆盖判据 1 红、不进指纹 1 红、Host 不再核 1 红。
- 未跑：Tauri 桌面壳端到端（这里没有 Tauri App）；真实 Provider。
