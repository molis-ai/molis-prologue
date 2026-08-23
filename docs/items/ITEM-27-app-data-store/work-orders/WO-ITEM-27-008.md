# WO-ITEM-27-008 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-008` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |

## 当前结论

**不可开始开发。** 不得标 `ready/ready`。Plan `ACT-008` 的单一 outcome 是窄 `AppDataCommitPort` **和** Host adapter，前置含 `CTR-ITEM-12-005`。

| 精确 blocker | Owner | 状态 |
|---|---|---|
| `CTR-ITEM-12-005` 未冻 | ITEM-12 | 12-005 页首 `incomplete/blocked`；`BLOCK-12-005-03` Host sandbox topology、`04` ITEM-10 dispatch/fence 仍开 |
| `app-data@1` 未登记 | ITEM-02 | 27 不得发明 Host command/capability；`02-015` 明确不加 `app-data@1` |
| 第二 writer | ITEM-27 | 003/005/006 已用 generic `AtomicStorePort` kind `app-data-record` 写同一批行 |
| Rust `app_data/**` | ITEM-02 + 27 | 只写 TS Memory 不是本 ACT |

Memory-only 门面若要另开，必须是新的 `008-A` 切片并 N/A Host；不能把本 stub 标 ready。10-002 / 12-005 / 13-004 不得借本页标 ready。

独立切片 [`WO-ITEM-27-008-A`](./WO-ITEM-27-008-A.md) 只做 Memory 门面（Host N/A）。**本页仍 `incomplete/blocked`，不得标 ready。**

### 0.1 2026-08-19 leftover 核对（本轮；不冻）

对照 `03-012-S` / `005-D` / `009-D`：只有独立可观察半边 + 外国 blocker 可诚实标 out of scope 才能冻字母页。**本 leftover 不是那种半边。不建 `008-B`。不解 blocker。不把页首改为 ready。** 不得发明 `app-data@1`。不得把 Memory-only 冒充本 ACT。不得把 008 / 009 / 12-005 / 03-012 整页标 ready。

过期事实（原文 blocker 表）：`BLOCK-12-005-03` 登记半边已由 02-016 关；`04` fence 源 + 产品已由 10-003-A-E/F 关；lease 产品已由 005-D 关「不可达」。**这不解本 leftover。** 12-005 真剩余是 OS / same-command+touch / digest 预像；其 leftover 否决 `005-E`。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| Memory `AppDataCommitPort` | **已关，不再切** | [`008-A`](./WO-ITEM-27-008-A.md) `hostAdapter==="unavailable"`。再包一层 composition / 改名 factory 过薄 |
| Host adapter / `app-data@1` command 表 | **不能冻** | 27 不得发明 Host command/capability。`02-015` 明确不加 `app-data@1`。第二 writer：003/005/006 已用 generic `AtomicStorePort` kind `app-data-record` 写同一批行。再切 Host-private 表冒充 durable AppData 否决 |
| 零 touch 再包 12-005 lease | **过薄 / 错 owner** | 005-D 已接线。AppData 不是 12-005 per-touch leftover 的独立半边 |
| Rust `app_data/**` | **不能冻** | 只写 TS Memory 不是本 ACT。Host crate / command 归 ITEM-02，且 command 表未登记 |

外国事实仍缺：12-005 per-touch/OS、ITEM-02 `app-data@1` 登记、Host adapter 与 generic Atomic 的单一写 owner 裁决。08 整页单一 outcome 是窄 Port **和** Host adapter；不能把 Host 诚实标 out of scope 还声称关闭本 ACT。

本 leftover 没有产品 allowlist、没有新 CTR/FX。页首保持 `incomplete/blocked`。

### 0.2 2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 产品之后；不冻）

03-010 leftover `structuredOutput.finalize` 已交付。本轮再核 Host adapter / `app-data@1`：

- wrapping leftover-pin finalize 当 AppData Host adapter **过薄**。`02-015` 明确不加 `app-data@1`。
- wrapping Memory `008-A` 再当产品 **过薄**。
- wrapping leftover-pin 当 12-005 OS isolation **过薄**。007-B P1。
- **KEEP_BLOCKED。** 不建 `008-B`。不得把 008 / 009 / 12-005 / 03-010 整页标 ready。

本 leftover 没有产品 allowlist、没有新 CTR/FX。页首保持 `incomplete/blocked`。

## 1. 功能与目标

Implement ITEM-27 Action 8 AppData boundary.

> 这是候选描述，不代表 Contract 已冻结。

## 2. 必要背景与系统边界

待设计：说明为什么做、处于哪一层、真实消费者、上游/下游 owner，以及明确不做什么。

## 3. 架构位置与调用链

待设计：给出实际组件、输入输出、副作用边界，以及从 public/application/domain/port/adapter 到 receipt/event 的完整调用链。

## 4. 技术逻辑

待设计：写清模块职责、关键算法和顺序、状态转换、幂等/并发/失败/恢复机制，以及禁止的替代实现。

## 5. Contract

待设计：逐项写出本任务消费或产出的 Contract，包括 input、output、stable error、Mock、consumer 和 versioning。

Contract 未完成前不得编码；实现者不能自行补猜公共 API 或 Port 语义。

## 6. 行为与边界

待设计：覆盖正常、校验失败、取消/超时、并发、崩溃恢复、安全与隐私行为，并列出唯一允许修改的文件。

## 7. 验收

待设计：至少提供正向、负向、边界、恢复和并发案例，以及可直接运行的 typecheck/lint/test 命令与 Definition of Done。

## 8. 失败与恢复

- 当前状态下任何产品写入都属于越界。
- 若已有试验代码，只能作为设计输入，不能用它反向替代 Contract 或验收标准。
- 设计完成后将本页更新为 `设计状态=ready`；前置完成后再将执行状态更新为 `ready`。

## 9. 开工顺序

1. 维护者补齐第 1～8 节，并确认前置 Work Order。
2. 评审功能目标、技术逻辑、Contract、边界、文件清单和验收案例。
3. 只有页首同时为 `ready / ready` 时，执行者才开始修改代码。
