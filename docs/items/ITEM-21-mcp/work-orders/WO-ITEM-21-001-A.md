# WO-ITEM-21-001-A 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-21` / `ACT-ITEM-21-001` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M6` |

## 当前结论

**不可开始开发。** 不得标 `ready/ready`。完整 ACT-001 含 snapshot identity、limits 与多个 reducer。

独立切片 [`WO-ITEM-21-001-C`](./WO-ITEM-21-001-C.md) 已验收连接 9 边分类。独立切片 [`WO-ITEM-21-001-D`](./WO-ITEM-21-001-D.md) 已验收 toolPolicy `default` 的 `ask|deny`。独立切片 [`WO-ITEM-21-001-E`](./WO-ITEM-21-001-E.md) 已验收 transport `kind` 的 `stdio|http|process-local`。独立切片 [`WO-ITEM-21-001-F`](./WO-ITEM-21-001-F.md) 已验收 content `trust` 的 `untrusted-mcp-resource|untrusted-mcp-prompt`。独立切片 [`WO-ITEM-21-001-G`](./WO-ITEM-21-001-G.md) 已验收：只收 `McpServerConfig.limits` 三键。独立切片 [`WO-ITEM-21-001-CORE`](./WO-ITEM-21-001-CORE.md) 已验收 leftover **server-config 核心信封 Domain** 半边（必须调用 001-D / 001-G；不解 autoAllow / transport / snapshot）。独立切片 [`WO-ITEM-21-001-LOCAL`](./WO-ITEM-21-001-LOCAL.md) 已验收 leftover **process-local transport 信封 Domain** 半边（必须调用 001-E；`attachmentRef` leftover 钉 ExactRef；不解 argv / fingerprint / http endpointRef）。独立切片 [`WO-ITEM-21-001-CONFIG`](./WO-ITEM-21-001-CONFIG.md) 已验收 leftover **process-local config 信封 Domain** 半边（必须调用 CORE / LOCAL；抽出 CORE 四键与 `{ transport }`；不解 autoAllow / protocolRevisions / snapshot）。独立切片 [`WO-ITEM-21-001-TOOL`](./WO-ITEM-21-001-TOOL.md) 已验收 leftover **Tool snapshot 核心信封 Domain** 半边（两枚 ExactRef + `remoteName` identity；`schemaFingerprint` extra）。独立切片 [`WO-ITEM-21-001-CAP`](./WO-ITEM-21-001-CAP.md) 已设计闭合 leftover **Tool snapshot capabilityReceiptRef 信封 Domain** 半边（闭集恰好 `{ ref, serverRef, remoteName, capabilityReceiptRef }`；必须抽出 TOOL 三键；`schemaFingerprint` extra）。**autoAllow 仍不可冻**（无成员表长度/tokenizer/文法）。**snapshot identity 仍不可冻**（`schemaFingerprint` 无公式，禁止发明 digest）。**stdio argv / http `OpaqueEndpointRef` / `expectedFingerprint` 仍不可冻**（argv 长度未钉；opaque endpoint 键/界未钉；fingerprint leftover 禁止）。**protocolRevisions 仍不可冻**（数组长度未钉）。后四项 limits（`resourceBytes` / `promptBytes` / `pageLimit` / subscription buffer）数值界在 CTR-ITEM-21-012，但 **不是** `McpServerConfig.limits` 的键，且 buffer 属性名未写；不得发明父 DTO。**本页仍 `incomplete/blocked`，不得标 ready。** 10-002 / 12-005 / 13-004 / 08-004 / 20-001 / 31-001 不得借本页标 ready。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

Freeze MCP core domain values, reducers, limits and exact snapshot identities.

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
