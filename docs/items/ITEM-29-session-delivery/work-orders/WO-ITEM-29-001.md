# WO-ITEM-29-001 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-29` / `ACT-ITEM-29-001` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M5` |

## 当前结论

**不可开始开发。** 不得标 `ready/ready`。完整 ACT-001 含 ExactRef、owner 派生、fingerprint。

独立切片 [`WO-ITEM-29-001-A`](./WO-ITEM-29-001-A.md) 已 `done/accepted`：只交付 body/inject 形状。独立切片 [`WO-ITEM-29-001-B`](./WO-ITEM-29-001-B.md) 已验收状态边分类。独立切片 [`WO-ITEM-29-001-ENDPOINT`](./WO-ITEM-29-001-ENDPOINT.md) 已验收 leftover **DeliveryEndpoint 信封 Domain** 半边（`session|agent-run` + ExactRef；不解 hop / fingerprint / persist）。独立切片 [`WO-ITEM-29-001-CORE`](./WO-ITEM-29-001-CORE.md) 已验收 leftover **envelope 核心信封 Domain** 半边（必须调用 ENDPOINT；owner leftover 钉形状；不解 hop 派生 / fingerprint / persist）。独立切片 [`WO-ITEM-29-001-ENVELOPE`](./WO-ITEM-29-001-ENVELOPE.md) 已验收 leftover **envelope draft 信封 Domain** 半边（必须调用 CORE / 001-A；不解 hop 派生 / fingerprint / persist / context）。独立切片 [`WO-ITEM-29-001-SNAPSHOT`](./WO-ITEM-29-001-SNAPSHOT.md) 已验收 leftover **snapshot 核心信封 Domain** 半边（必须调用 ENVELOPE；state leftover 钉九字面；不解 hop / fingerprint / persist / dispatchAttempt）。独立切片 [`WO-ITEM-29-001-MUTATION`](./WO-ITEM-29-001-MUTATION.md) 已验收 leftover **mutation receipt 信封 Domain** 半边（必须抽出 SNAPSHOT 三键；schemaVersion leftover 钉数字 `1`；replayed leftover 钉 boolean；不解 hop / fingerprint digest / persist / 001 整页）。独立切片 [`WO-ITEM-29-001-TIME`](./WO-ITEM-29-001-TIME.md) 已验收 leftover **envelope createdAt 信封 Domain** 半边（必须抽出 CORE 六键；`createdAt` leftover 钉 identity；不解 Date / hop 派生 / persist / 调用 ENVELOPE / 001 整页）。独立切片 [`WO-ITEM-29-001-TTL`](./WO-ITEM-29-001-TTL.md) 已验收 leftover **envelope expiresAt 信封 Domain** 半边（必须抽出 TIME 七键；`expiresAt` leftover 钉 identity；不解 Date / hop 派生 / persist / 调用 CORE / ENVELOPE / 001 整页）。独立切片 [`WO-ITEM-29-001-SEAL`](./WO-ITEM-29-001-SEAL.md) 已验收 leftover **timed shape 信封 Domain** 半边（必须抽出 TTL 八键与 001-A shape；不解 Date / hop 派生 / persist / 调用 ENVELOPE / 001 整页）。独立切片 [`WO-ITEM-29-001-SPAN`](./WO-ITEM-29-001-SPAN.md) 已验收 leftover **timed snapshot 信封 Domain** 半边（必须抽出 envelope 调用 SEAL 与 SNAPSHOT 三键；不解 Date / hop 派生 / persist / 调用 ENVELOPE / 001 整页）。独立切片 [`WO-ITEM-29-001-APPLY`](./WO-ITEM-29-001-APPLY.md) 已验收 leftover **timed mutation receipt 信封 Domain** 半边（闭集恰好 `{ schemaVersion, snapshot, replayed }`；必须抽出 snapshot 调用 SPAN 与 MUTATION 三键；不解 Date / hop 派生 / persist / 调用 SNAPSHOT/ENVELOPE/SEAL / 001 整页）。独立切片 [`WO-ITEM-29-001-CAS`](./WO-ITEM-29-001-CAS.md) 已验收 leftover **timed mutation receipt beforeRevision 信封 Domain** 半边（闭集恰好 `{ schemaVersion, snapshot, replayed, beforeRevision }`；必须抽出 APPLY 三键；`beforeRevision` leftover 钉正整数非 `-0`；不解 Date / hop 派生 / persist / 调用 SPAN/MUTATION / 001 整页）。独立切片 [`WO-ITEM-29-001-TERM`](./WO-ITEM-29-001-TERM.md) 已验收 leftover **timed snapshot terminalReceiptRef 信封 Domain** 半边（闭集恰好 `{ envelope, state, revision, terminalReceiptRef }`；必须抽出 SPAN 三键；`terminalReceiptRef` leftover 钉 ExactRef `"delivery-receipt"`；不解 Date / hop 派生 / persist / dispatchAttempt / 缺 terminalReceiptRef 缺省退回 SPAN / 调用 SNAPSHOT/SEAL/APPLY / 001 整页）。独立切片 [`WO-ITEM-29-001-REPLY`](./WO-ITEM-29-001-REPLY.md) 已验收 leftover **timed snapshot responseRef 信封 Domain** 半边（闭集恰好 `{ envelope, state, revision, terminalReceiptRef, responseRef }`；必须抽出 TERM 四键；`responseRef` leftover 钉 ExactRef `"delivery"`；不解 Date / hop 派生 / persist / dispatchAttempt / 缺 responseRef 缺省退回 TERM / 调用 SPAN/SNAPSHOT/SEAL / 001 整页）。独立切片 [`WO-ITEM-29-001-LINK`](./WO-ITEM-29-001-LINK.md) 已验收 leftover **envelope replyTo 信封 Domain** 半边（闭集恰好 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, replyTo }`；必须抽出 TTL 八键；`replyTo` leftover 钉 ExactRef `"delivery"`；不解 Date / hop 派生 / persist / parentDeliveryRef / 缺 replyTo 缺省退回 TTL / 调用 TIME/SEAL/REPLY / 001 整页）。独立切片 [`WO-ITEM-29-001-PARENT`](./WO-ITEM-29-001-PARENT.md) 已验收 leftover **envelope parentDeliveryRef 信封 Domain** 半边（闭集恰好 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, parentDeliveryRef }`；必须抽出 TTL 八键；`parentDeliveryRef` leftover 钉 ExactRef `"delivery"`；不解 Date / hop 派生 / persist / replyTo / 缺 parentDeliveryRef 缺省退回 TTL / 调用 LINK/TIME/SEAL / 001 整页）。独立切片 [`WO-ITEM-29-001-JOIN`](./WO-ITEM-29-001-JOIN.md) 已验收 leftover **envelope LINK+parentDeliveryRef 信封 Domain** 半边（闭集恰好 LINK 九键 + `parentDeliveryRef`；必须抽出 LINK 九键；`parentDeliveryRef` leftover 钉 ExactRef `"delivery"`；不解 Date / hop 派生 / persist / leftover 钉 hopCount / wrapping SEAL leftover-pin parentDeliveryRef / wrapping PARENT leftover-pin replyTo / 缺 parentDeliveryRef 缺省退回 LINK / 调用 PARENT/TTL/SEAL / dual-required / 001 整页）。独立切片 [`WO-ITEM-29-001-ATTEMPT`](./WO-ITEM-29-001-ATTEMPT.md) 已验收 leftover **timed snapshot dispatchAttempt 信封 Domain** 半边（闭集恰好 SPAN 三键 + `dispatchAttempt`；必须抽出 SPAN 三键；`dispatchAttempt` leftover 钉整数 `0..2147483647` 非 `-0`（`0` 合法）；不解 Date / hop 派生 / persist / 缺 dispatchAttempt 退回 SPAN / 抽出 TERM/REPLY / leftover 钉 hopCount / 001 整页）。独立切片 [`WO-ITEM-29-001-CLAIM`](./WO-ITEM-29-001-CLAIM.md) 已验收 leftover **timed snapshot ATTEMPT+terminalReceiptRef 信封 Domain** 半边（闭集恰好 ATTEMPT 四键 + `terminalReceiptRef`；必须抽出 ATTEMPT 四键；`terminalReceiptRef` leftover 钉 ExactRef `"delivery-receipt"`；不解 Date / hop 派生 / persist / 缺 terminalReceiptRef 退回 ATTEMPT / 抽出 TERM/REPLY/SPAN / leftover 钉 hopCount / leftover 钉 responseRef / 001 整页）。独立切片 [`WO-ITEM-29-001-ACK`](./WO-ITEM-29-001-ACK.md) 已验收 leftover **timed snapshot CLAIM+responseRef 信封 Domain** 半边（闭集恰好 CLAIM 五键 + `responseRef`；必须抽出 CLAIM 五键；`responseRef` leftover 钉 ExactRef `"delivery"`；不解 Date / hop 派生 / persist / 缺 responseRef 退回 CLAIM / 抽出 REPLY/TERM/ATTEMPT / leftover 钉 hopCount / 001 整页）。独立切片 [`WO-ITEM-29-001-TIE`](./WO-ITEM-29-001-TIE.md) 已验收 leftover **timed snapshot ATTEMPT+responseRef 信封 Domain** 半边（闭集恰好 ATTEMPT 四键 + `responseRef`；必须抽出 ATTEMPT 四键；`responseRef` leftover 钉 ExactRef `"delivery"`；不解 Date / hop 派生 / persist / leftover 钉 hopCount / leftover 钉 terminalReceiptRef / wrapping ATTEMPT leftover-pin terminalReceiptRef / wrapping CLAIM leftover-pin responseRef / wrapping PARENT leftover-pin replyTo / wrapping ACK leftover-pin hopCount / wrapping 29-JOIN leftover-pin hopCount/fingerprint/persist / 缺 responseRef 缺省退回 ATTEMPT / 调用 ACK/CLAIM/REPLY/TERM/SPAN / dual-required / 001 整页）。独立切片 [`WO-ITEM-29-001-CTX`](./WO-ITEM-29-001-CTX.md) 已验收 leftover **envelope JOIN+context nested labels 信封 Domain** 半边（必须抽出 JOIN 十键；`context` leftover 钉闭集 `{ labels }`；labels leftover 钉最多 16 项、key UTF-8 `1..64`、value UTF-8 `1..256`；不算 digest；不解 hop / persist / leftover 钉 hopCount / leftover 钉 extra refs 数组）。**本页仍 `incomplete/blocked`，不得标 ready。** leftover：hopCount 派生 / fingerprint digest / persist / DeliveryContext extra refs。10-002 / 08-004 / 31-001 / 20-001 不得借本页标 ready。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

Freeze local delivery public types and stable errors.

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
