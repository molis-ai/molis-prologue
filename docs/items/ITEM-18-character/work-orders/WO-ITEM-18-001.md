# WO-ITEM-18-001 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-18` / `ACT-ITEM-18-001` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M6` |

## 当前结论

**不可开始开发。** 不得标 `ready/ready`。完整 ACT-001 含 draft、binding 与 fingerprint。

独立切片 [`WO-ITEM-18-001-A`](./WO-ITEM-18-001-A.md) 已验收 list/catalog `limit 1..200`。独立切片 [`WO-ITEM-18-001-B`](./WO-ITEM-18-001-B.md) 已验收 `CharacterState` 的 `active|disabled|tombstoned`。独立切片 [`WO-ITEM-18-001-C`](./WO-ITEM-18-001-C.md) 已验收 binding `availability` 的 `available|missing|disabled|stale|denied`。独立切片 [`WO-ITEM-18-001-D`](./WO-ITEM-18-001-D.md) 已验收 executor `kind` 的 `character|default`。独立切片 [`WO-ITEM-18-001-E`](./WO-ITEM-18-001-E.md) 已验收 execution-profile `preset` 的 `default|worker|explorer`。独立切片 [`WO-ITEM-18-001-OWNER`](./WO-ITEM-18-001-OWNER.md) 已验收：draft 闭集 + fingerprint + persist-intent。独立切片 [`WO-ITEM-18-001-DELETE`](./WO-ITEM-18-001-DELETE.md) 已验收：public delete → tombstone persist-intent。独立切片 [`WO-ITEM-18-001-DELETE-B`](./WO-ITEM-18-001-DELETE-B.md) 已验收：同一 delete 允许 `disabled` 源状态。独立切片 [`WO-ITEM-18-001-DISABLE`](./WO-ITEM-18-001-DISABLE.md) 已验收：`active → disabled` persist-intent。独立切片 [`WO-ITEM-18-001-ENABLE`](./WO-ITEM-18-001-ENABLE.md) 已验收：`disabled → active` persist-intent。独立切片 [`WO-ITEM-18-001-BINDING`](./WO-ITEM-18-001-BINDING.md) 已验收 binding 存在性 persist-intent 半边。独立切片 [`WO-ITEM-18-001-SNAP`](./WO-ITEM-18-001-SNAP.md) 已验收 leftover **CharacterSnapshot 核心信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, state, revision, metadata }`；必须抽出 `{ state }` 调用 001-B；`schemaVersion` leftover 钉数字 `1`；`ref` leftover 钉 ExactRef `"character"`；`revision` leftover 钉整数 `1..2147483647` 非 `-0` 且不要求等于 `ref.revision`；`metadata` leftover 钉 `{ name }` UTF-8 `0..1024`；`integrityFingerprint` extra；不解 persist / digest / Date / 数组 / 缺 state 退回 001-B / 整包喂 001-B / 001 整页）。独立切片 [`WO-ITEM-18-001-BIND`](./WO-ITEM-18-001-BIND.md) 已验收 leftover **CharacterSnapshot binding 数组信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs }`；必须抽出 SNAP 五键；三数组 leftover 钉 dense `0..128` ExactRef；空数组合法；不发明 unique；`integrityFingerprint` extra；不解 persist / digest / Date / unique / 缺三数组退回 SNAP / 整包喂 SNAP / BINDING persist-intent / 001 整页）。独立切片 [`WO-ITEM-18-001-TIME`](./WO-ITEM-18-001-TIME.md) 已验收 leftover **CharacterSnapshot createdAt 信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt }`；必须抽出 BIND 八键；`createdAt` leftover 钉 identity UTF-8 `1..256`；不解 Date；`updatedAt` extra；不解 persist / digest / Date / 缺 createdAt 退回 BIND / 整包喂 BIND / leftover 钉 `updatedAt` 双必填 / 001 整页）。独立切片 [`WO-ITEM-18-001-STAMP`](./WO-ITEM-18-001-STAMP.md) 已验收 leftover **CharacterSnapshot updatedAt 信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt }`；必须抽出 TIME 九键；`updatedAt` leftover 钉 identity UTF-8 `1..256`；不解 Date；`integrityFingerprint` extra；不解 persist / digest / Date / 缺 updatedAt 退回 TIME / 整包喂 TIME / 抽出 BIND / 001 整页）。独立切片 [`WO-ITEM-18-001-PROMPT`](./WO-ITEM-18-001-PROMPT.md) 已验收 leftover **CharacterSnapshot promptRef 信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef }`；必须抽出 STAMP 十键；`promptRef` leftover 钉 ExactRef `"prompt-template"`；`integrityFingerprint` extra；不解 persist / digest / Date / 缺 promptRef 退回 STAMP / 整包喂 STAMP / 抽出 TIME / leftover 钉 digest / 001 整页）。独立切片 [`WO-ITEM-18-001-INSTR`](./WO-ITEM-18-001-INSTR.md) 已验收 leftover **CharacterSnapshot developerInstructionsRef 信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef }`；必须抽出 PROMPT 十一键；`developerInstructionsRef` leftover 钉 ExactRef `"result-resource"`；`integrityFingerprint` extra；不解 persist / digest / Date / 缺 developerInstructionsRef 退回 PROMPT / 整包喂 PROMPT / 抽出 STAMP / leftover 钉 digest / 001 整页）。独立切片 [`WO-ITEM-18-001-PERM`](./WO-ITEM-18-001-PERM.md) 已验收 leftover **CharacterSnapshot permissionProfileRef 信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef, permissionProfileRef }`；必须抽出 INSTR 十二键；`permissionProfileRef` leftover 钉 ExactRef `"permission-profile"`；`integrityFingerprint` extra；不解 persist / digest / Date / 缺 permissionProfileRef 退回 INSTR / 整包喂 INSTR / leftover 钉 sandboxMode / leftover 钉 memoryPolicyRef / leftover 钉 digest / 001 整页）。独立切片 [`WO-ITEM-18-001-MPOL`](./WO-ITEM-18-001-MPOL.md) 已验收 leftover **CharacterSnapshot memoryPolicyRef 信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef, permissionProfileRef, memoryPolicyRef }`；必须抽出 PERM 十三键；`memoryPolicyRef` leftover 钉 ExactRef `"memory-policy"`；`integrityFingerprint` extra；不解 persist / digest / Date / 缺 memoryPolicyRef 退回 PERM / 整包喂 PERM / leftover 钉 sandboxMode / leftover 钉 modelBinding / leftover 钉 digest / wrapping INSTR leftover-pin 两枚 NEW optional / 001 整页）。独立切片 [`WO-ITEM-18-001-JOIN`](./WO-ITEM-18-001-JOIN.md) 设计已 `ready/ready`，领取 leftover **CharacterSnapshot INSTR+memoryPolicyRef**（闭集恰好 INSTR 十二键 + `memoryPolicyRef`；必须抽出 INSTR 十二键调用 `validateCharacterSnapshotInstrV1`；`memoryPolicyRef` leftover 钉 ExactRef memory-policy；根上无 `permissionProfileRef`；不解 persist / digest / Date / leftover 钉 modelBinding / leftover 钉 sandboxMode / wrapping INSTR leftover-pin permissionProfileRef / wrapping PERM leftover-pin memoryPolicyRef / wrapping MPOL leftover-pin digest/modelBinding/sandboxMode / wrapping PROMPT leftover-pin memoryPolicyRef / 缺 memoryPolicyRef 退回 INSTR / 整包喂 INSTR / 独立 `{ memoryPolicyRef }` / dual-required / 重冻 PERM / 重冻 MPOL / 001 整页）。产品未写。**本页仍 `incomplete/blocked`，不得标 ready。** leftover：integrityFingerprint digest / modelBinding / sandboxMode / persist。10-002 / 08-004 不得借本页标 ready。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

Deliver Character snapshot, binding and executor domain with exact refs, bounded outputs, stable errors and evidence for the frozen ACT-ITEM-18-001 boundary.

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
