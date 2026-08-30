# WO-ITEM-23-001-A 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-23` / `ACT-ITEM-23-001` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M7` |

## 当前结论

**不可开始开发。** 当前只有候选目标，尚未把 Item 级设计收敛成可执行任务。独立切片 [`WO-ITEM-23-001-C`](./WO-ITEM-23-001-C.md) 已验收 leftover **publication 三字面 Domain** 半边。独立切片 [`WO-ITEM-23-001-CORE`](./WO-ITEM-23-001-CORE.md) 已验收 leftover **snapshot 核心信封 Domain** 半边（必须调用 001-C；不解转移 / fields / persist / 001-A 整页）。独立切片 [`WO-ITEM-23-001-REF`](./WO-ITEM-23-001-REF.md) 已验收 leftover **snapshot ref 信封 Domain** 半边（必须调用 CORE；不解转移 / fields / persist / owner / contentRef / 001-A 整页）。独立切片 [`WO-ITEM-23-001-OWNER`](./WO-ITEM-23-001-OWNER.md) 已验收 leftover **snapshot owner 信封 Domain** 半边（闭集恰好 `{ typeRef, title, publication, ref, owner }`；必须抽出 REF 四键；不解转移 / fields / persist / contentRef / 独立 `{ owner }` / 001-A 整页）。独立切片 [`WO-ITEM-23-001-INTENT`](./WO-ITEM-23-001-INTENT.md) 已验收 leftover **mutation intent 核心信封 Domain** 半边（闭集恰好 `{ ref, artifactRef, expectedRevision }`；两枚 ExactRef + identity string；`mutationHash` extra；不解 persist / 001-A 整页）。独立切片 [`WO-ITEM-23-001-POLICY`](./WO-ITEM-23-001-POLICY.md) 已验收 leftover **mutation intent policyRevision 信封 Domain** 半边（闭集恰好 `{ ref, artifactRef, expectedRevision, policyRevision }`；必须抽出 INTENT 三键；`mutationHash` extra；不解 persist / 001-A 整页）。独立切片 [`WO-ITEM-23-001-STAMP`](./WO-ITEM-23-001-STAMP.md) 已验收 leftover **snapshot 时间戳信封 Domain** 半边（闭集恰好 `{ typeRef, title, publication, ref, owner, createdAt, updatedAt }`；必须抽出 OWNER 五键；两串 leftover 钉 identity；不解 Date / persist / 001-A 整页）。独立切片 [`WO-ITEM-23-001-EXPIRE`](./WO-ITEM-23-001-EXPIRE.md) 已验收 leftover **mutation intent expiresAt 信封 Domain** 半边（闭集恰好 `{ ref, artifactRef, expectedRevision, policyRevision, expiresAt }`；必须抽出 POLICY 四键；`expiresAt` leftover 钉 identity；不解 Date / mutationHash / persist / 调用 INTENT / 001-A 整页）。独立切片 [`WO-ITEM-23-001-ASSET`](./WO-ITEM-23-001-ASSET.md) 已验收 leftover **snapshot contentRef 信封 Domain** 半边（闭集恰好 `{ typeRef, title, publication, ref, owner, createdAt, updatedAt, contentRef }`；必须抽出 STAMP 七键；`contentRef` leftover 钉 ExactRef result-resource；不解 fields / persist / 调用 OWNER / 001-A 整页）。独立切片 [`WO-ITEM-23-001-PREVIEW`](./WO-ITEM-23-001-PREVIEW.md) 已验收 leftover **mutation intent previewRef 信封 Domain** 半边（闭集恰好 `{ ref, artifactRef, expectedRevision, policyRevision, expiresAt, previewRef }`；必须抽出 EXPIRE 五键；`previewRef` leftover 钉 ExactRef result-resource；不解 mutationHash / persist / 缺 previewRef 缺省退回 EXPIRE / 调用 POLICY / 001-A 整页）。独立切片 [`WO-ITEM-23-001-JOIN`](./WO-ITEM-23-001-JOIN.md) 已验收 leftover **mutation intent POLICY+previewRef**（闭集恰好 POLICY 四键 + `previewRef`；必须抽出 POLICY 四键调用 `validateArtifactMutationIntentPolicyV1`；`previewRef` leftover 钉 ExactRef result-resource；根上无 `expiresAt`；不解 persist / digest / Date / leftover 钉 mutationHash / leftover 钉 expiresAt / wrapping POLICY leftover-pin expiresAt / wrapping EXPIRE leftover-pin previewRef / wrapping PREVIEW leftover-pin mutationHash / wrapping INTENT leftover-pin policyRevision / wrapping INTENT leftover-pin previewRef / 缺 previewRef 退回 POLICY / 整包喂 POLICY / 独立 `{ previewRef }` / dual-required / 重冻 EXPIRE / 重冻 PREVIEW / 001-A 整页）。独立切片 [`WO-ITEM-23-001-HASH`](./WO-ITEM-23-001-HASH.md) 已验收 leftover **mutation intent JOIN+mutationHash identity 信封 Domain** 半边（必须抽出 JOIN 五键；`mutationHash` leftover 钉 identity UTF-8 `1..256`，不算 digest；不解 persist / digest tag / fields）。**本页仍 `incomplete/blocked`，不得标 ready。** leftover：转移表 / fields schema / persist / mutationHash digest tag / ArtifactRelation 键。10-002 / 08-004 / 20-001 / 31-001 不得借本页标 ready。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

Freeze extensible Artifact registry, mutation and candidate domain reducers.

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
