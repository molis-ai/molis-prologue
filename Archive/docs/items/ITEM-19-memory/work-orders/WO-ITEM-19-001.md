# WO-ITEM-19-001 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-19` / `ACT-ITEM-19-001` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M6` |

## 当前结论

**不可开始开发。** 不得标 `ready/ready`。不得冻 `WO-ITEM-19-001-K`。

独立切片 [`WO-ITEM-19-001-A`](./WO-ITEM-19-001-A.md) 已验收 `tags` 计数/字节界。独立切片 [`WO-ITEM-19-001-B`](./WO-ITEM-19-001-B.md) 已验收 list/query `limit 1..200`。独立切片 [`WO-ITEM-19-001-C`](./WO-ITEM-19-001-C.md) 已验收 query `strategy` 的 `keyword|full_text|vector|auto`。独立切片 [`WO-ITEM-19-001-D`](./WO-ITEM-19-001-D.md) 已验收 candidate `state` 的 `prepared|accepted|rejected|expired`。独立切片 [`WO-ITEM-19-001-E`](./WO-ITEM-19-001-E.md) 已验收 entry `state` 的 `active|tombstoned|purge_pending|purged`。独立切片 [`WO-ITEM-19-001-F`](./WO-ITEM-19-001-F.md) 已验收 scope-delete `reason` 的 `owner-request|scope-retention|policy-expiry`。独立切片 [`WO-ITEM-19-001-G`](./WO-ITEM-19-001-G.md) 已验收 relation `relationKind` 的 `evidence|source|derived-from|related`。独立切片 [`WO-ITEM-19-001-H`](./WO-ITEM-19-001-H.md) 已验收 export `redactionProfile` 的 `standard|private`。独立切片 [`WO-ITEM-19-001-I`](./WO-ITEM-19-001-I.md) 已验收 export `includeContent` 的 `none|authorized`。独立切片 [`WO-ITEM-19-001-J`](./WO-ITEM-19-001-J.md) 已验收 `MemoryScope` 四变体 + ExactRef。

001-J 后三句合同纠偏已写入 CTR-ITEM-19-022：content 收回 Memory 自有闭集；`inputFingerprint` 由 Memory 自有公式计算（不等 10-002，不含 permission snapshot hash）；list cursor 复述 ITEM-06 Host token 往返，query cursor 归 ACT-004。独立切片 [`WO-ITEM-19-001-INPUT`](./WO-ITEM-19-001-INPUT.md) 已验收：同一 WO 内实现 content 闭集与 create/update fingerprint。独立切片 [`WO-ITEM-19-001-OWNER`](./WO-ITEM-19-001-OWNER.md) 已验收：owner 求交 + CAS + persist-intent 装配。独立切片 [`WO-ITEM-19-001-DELETE`](./WO-ITEM-19-001-DELETE.md) 已验收：单条 delete → tombstone persist-intent。独立切片 [`WO-ITEM-19-001-SNAP`](./WO-ITEM-19-001-SNAP.md) 已验收 leftover **MemorySnapshot 核心信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, state, revision, scope }`；必须抽出 `{ state }` 调用 001-E；必须抽出 nested `scope` 调用 001-J；`schemaVersion` leftover 钉数字 `1`；`ref` leftover 钉 ExactRef `"memory"`；`revision` leftover 钉整数 `1..2147483647` 非 `-0` 且不要求等于 `ref.revision`；`kind` / `artifactRefs` / `inputFingerprint` extra；不解 persist / digest / Date / 001-K / 缺 scope 退回 001-E / 整包喂 001-J / 001 整页）。独立切片 [`WO-ITEM-19-001-REFS`](./WO-ITEM-19-001-REFS.md) 已验收 leftover **MemorySnapshot artifactRefs 信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, state, revision, scope, artifactRefs }`；必须抽出 SNAP 五键；`artifactRefs` leftover 钉 dense `0..128` ExactRef `"artifact"`；空数组合法；不发明 unique；`kind` extra；不解 persist / digest / Date / unique / 缺 artifactRefs 退回 SNAP / 整包喂 SNAP / 001-K / 001 整页）。独立切片 [`WO-ITEM-19-001-TIME`](./WO-ITEM-19-001-TIME.md) 已验收 leftover **MemorySnapshot createdAt 信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt }`；必须抽出 REFS 六键；`createdAt` leftover 钉 identity UTF-8 `1..256`；不解 Date；`kind` extra；不解 persist / digest / Date / 缺 createdAt 退回 REFS / 整包喂 REFS / leftover 钉 `updatedAt` 双必填 / 001-K / 001 整页）。独立切片 [`WO-ITEM-19-001-STAMP`](./WO-ITEM-19-001-STAMP.md) 已验收 leftover **MemorySnapshot updatedAt 信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt }`；必须抽出 TIME 七键；`updatedAt` leftover 钉 identity UTF-8 `1..256`；不解 Date；`kind` extra；不解 persist / digest / Date / 缺 updatedAt 退回 TIME / 整包喂 TIME / 抽出 REFS / 001-K / 001 整页）。独立切片 [`WO-ITEM-19-001-TAGS`](./WO-ITEM-19-001-TAGS.md) 已验收 leftover **MemorySnapshot tags 信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags }`；必须抽出 STAMP 八键；必须抽出 nested `{ tags }` 调用 001-A；不解 unique；`kind` extra；不解 persist / digest / Date / 缺 tags 退回 STAMP / 整包喂 STAMP / 抽出 TIME / 001-K / 001 整页）。独立切片 [`WO-ITEM-19-001-BODY`](./WO-ITEM-19-001-BODY.md) 已验收 leftover **MemorySnapshot content 信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags, content }`；必须抽出 TAGS 九键；必须抽出 nested `content` 调用 INPUT `validateMemoryContentV1`；`kind` extra；不解 persist / digest / Date / 缺 content 退回 TAGS / 整包喂 TAGS / 抽出 STAMP / `computeMemoryInputFingerprintV1` / 001-K / 001 整页）。独立切片 [`WO-ITEM-19-001-KEEP`](./WO-ITEM-19-001-KEEP.md) 已验收 leftover **MemorySnapshot retention 信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags, content, retention }`；必须抽出 BODY 十键；必须抽出 nested `retention` 走 `RetentionPolicy` 三变体；不解 Date；不发明 days max；`kind` extra；不解 persist / digest / Date / 缺 retention 退回 BODY / 整包喂 BODY / 抽出 TAGS / leftover 钉 digest / 001-K / 001 整页）。**本页仍 `incomplete/blocked`，不得标 ready。不得冻 `001-K`。** leftover：kind 上界 / inputFingerprint digest / persist / Host 写入 / purge / cursor。10-002 / 08-004 不得借本页标 ready。

最小 I/O 纠偏（不可冻）：`MemoryScopeDeletePrepareInput` 仍缺 `previewDigest` tag/预像、`expectedScopeRevision` 行、`deadlineAt` Clock 与 prepare/commit 两阶段。list `scope/states` 过滤会拆坏 003-C Host 窗口。`queryFingerprint` 归 ACT-004。禁止发明 digest。不得冻 scope-delete / purge preview。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

Deliver Memory scope, entry, retention, query and recovery domain with exact refs, bounded outputs, stable errors and evidence for the frozen ACT-ITEM-19-001 boundary.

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
