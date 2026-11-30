# Slice：装配预设、硬边界与关闭排空

> 状态：done
> 完成等级：按两份完成门验收（干净安装与桌面 smoke 未跑）
> 队列位置：第 2 段 ·「[创建与关闭](../product/requirements/kernel/runtime/bootstrap.md)」与「[能力装配](../product/requirements/kernel/runtime/composition.md)」
> 落点：`runtime/`（预设与硬边界）、`composition/`（装配与关闭回执）、`session/`（未装配入口不可用）

## 用户结果

零配置创建的 Runtime 只装「跑到第一个真实结果」所需的最小模块——要 Agent 就明确选。未装配的域入口稳定不可用，不是调了没反应。想关掉副作用单链这类硬边界，创建直接失败。关闭时尚未派出的取消掉、已经派出的报对账，**不把半拆说成成功**；封口之后再派出次数为零。

## 当前问题与证据

1. **预设完全不存在。** `createRuntime` 没有预设概念，`Session.startRun` 带上 `rootRef` 就直接走 Agent 那条路——不管有没有「装」过 Agent。`composition.md` 的完成门第一条「只调模型的预设能创建成功且 Agent 入口不可用」无从验。
2. **硬边界没有守。** 完成门第二条「试图关掉副作用单链的预设创建失败」没有对应入口，也没有拒绝。
3. **`shutdown()` 只把 state 改成 `"stopped"`。** `bootstrap.md` 第 5 步要求「时限内取消尚未派出的工作；已经派出的进入对账，不得假装没发生；不把半拆说成成功」——现役一条都没做，也没有关闭回执。

## 调用链与 owner

```text
createRuntime({ preset, disable })
→ resolvePreset：点到硬边界就失败（**在握手之前**，Host 命令为零）
→ 握手 → 能力求交 → 放行声明
→ Runtime.assembled 冻住
→ sessions.create() → Session 带着 assembled
→ startRun：带 rootRef 就要求 agent + workspace，否则不可用
→ shutdown()：排空 → ShutdownReceipt
```

- **`runtime/` 写**预设解析和硬边界闭集。
- **`composition/` 写**装配顺序与关闭回执。
- **`session/` 消费** `assembled`，在开 Run 之前核；它不自己发明「装了没装」。

## 包含

- `RuntimePreset`：`model-only`（默认）/ `typed-function` / `local-agent`。
- `AssembledModules` 与 `assertAssembled`：未装配的域入口抛 `RUNTIME_MODULE_UNAVAILABLE`，外部副作用为零。
- `HARD_BOUNDARIES` 闭集（副作用单链、等人、Host 强制、单一写主人）：拿它当槽名装配当场失败。（原先还有系统工具闭集和一个 `disable` 入口、错误码 `RUNTIME_HARD_BOUNDARY_LOCKED`；113-7 `PL-06` 删掉了——系统工具名单是可装配清单，`disable` 对别的名字什么也不做。）
- `ShutdownReceipt { cancelled, reconcileRequired }`：先封口再排空。已派出的算对账，不记成「干净取消」。

## 不包含

- 「结构升级栅栏」（`bootstrap.md` 第 2 步）——schema 版本升级要有持久化 schema 才谈得上，第 12 段 AppData 集合升级才有真实产出方。
- 「运行默认」（`composition.md` 第 5 步：同一 Session 并发 Agent 数、子任务默认模型、打断说明）——并发 Agent 在第 14 段，子任务默认在第 15 段。（**2026-10-01 更正：** 这两段都没有接上读者，四样默认连字段已删，见 [architecture-hygiene.md](./architecture-hygiene.md) K1。）
- 槽位的六要素与版本冻结——策略槽的第二实现还不存在，现在做就是空 registry。
- 关闭的**时限**：现役排空是即时的，没有在飞的长任务需要限时等待。

## 前提

1. **「干净安装只通过公开入口」未验。** `bootstrap.md` 完成门第一条要求干净安装。现役包是 `private: true`、按路径消费。**第 5 段收口时验**，届时这一项退回 `[~]`。
2. **桌面 smoke 未跑。**

## 行为

- **正常**：默认预设创建成功，只调模型走得通；`local-agent` 下 Agent 入口才有。
- **失败**：预设不认识 → `RUNTIME_OPTIONS_INVALID`（Host 命令为零）；拿硬边界当槽名 → `RUNTIME_OPTIONS_INVALID`；未装配的域入口 → `RUNTIME_MODULE_UNAVAILABLE`；封口后 → `RUNTIME_NOT_READY`。
- **关闭**：尚未派出 → 取消并计入 `cancelled`；已派出 → 计入 `reconcileRequired`；已终态 → 两项都不计。

## 验证

已跑：`tsc`（0 error）、`vitest run packages/sdk/test`（134 passed）、`cargo check`（通过）。

状态机单测 16 项（`runtime-preset-shutdown.test.ts`）：

- 默认预设只装最小模块且只调模型走得通；`model-only` 下 Agent 入口报 `RUNTIME_MODULE_UNAVAILABLE`；`local-agent` 下才有；`typed-function` 装了函数没装 Agent；不认识的预设失败。
- **五个硬边界逐一验**：关任一个都创建失败，且 `commandCount() === 0`——硬边界在握手之前就核。关非硬边界的不影响创建。
- 创建过程出网和工具次数为零。
- **已派出的 Run 关闭时进对账**（用 `script.hang` 让请求真停在派出中），不记成干净取消；已终态的不算在排空里；封口后 `sessions.create()` 报 `RUNTIME_NOT_READY`；无在飞时回执是 `{0, 0}` 而不是随便报成功。

### 顺带

既有三条 S2 Agent 测试因为默认预设变成 `model-only` 而变红——**正说明「未装配的域入口不可用」真在生效**，已改成明确 `preset: "local-agent"`。
