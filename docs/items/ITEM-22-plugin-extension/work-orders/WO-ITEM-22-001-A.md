# WO-ITEM-22-001-A 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-22` / `ACT-ITEM-22-001` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M6` |

## 当前结论

**不可开始开发。** 不得标 `ready/ready`。完整 ACT-001-A 含 Plugin manifest、permission 与 lifecycle。

独立切片 [`WO-ITEM-22-001-D`](./WO-ITEM-22-001-D.md) 已验收 secret `kind` 的 `environment|credential-file`。独立切片 [`WO-ITEM-22-001-E`](./WO-ITEM-22-001-E.md) 已验收 secret setup `status` 的 `configured|missing|denied|unavailable`。独立切片 [`WO-ITEM-22-001-F`](./WO-ITEM-22-001-F.md) 已验收 lifecycle `state` 的 `installed-disabled|enabled|disabled|uninstalled|reconciliation-required`。独立切片 [`WO-ITEM-22-001-REQ`](./WO-ITEM-22-001-REQ.md) 已验收 leftover **单条 PluginSecretRequirement 信封 Domain** 半边（必须调用 001-D；不解数组冲突 / Host 注入）。独立切片 [`WO-ITEM-22-001-ID`](./WO-ITEM-22-001-ID.md) 已验收 leftover **PluginManifest 身份信封 Domain** 半边（闭集 `{ schemaVersion, id, version }`；不解 requiredSecrets 数组 / persist / 001-A 整页）。独立切片 [`WO-ITEM-22-001-TICKET`](./WO-ITEM-22-001-TICKET.md) 已设计闭合 leftover **Plugin install intent 核心信封 Domain** 半边（闭集恰好 `{ ref, policyRevision, expiresAt }`；ExactRef + 两身份串；不解 hash digest / permissionDiff / Date / persist / 调用 ID / 001-A 整页）。**本页仍 `incomplete/blocked`，不得标 ready。** leftover：requiredSecrets 数组冲突 / Host 注入 / fingerprint。10-002 / 08-004 / 13-004 不得借本页标 ready。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

Freeze local Plugin manifest, permission and lifecycle domain values.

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
