# WO-ITEM-04-004-B Dispatch fence same-txn use revalidation

> 关闭 ITEM-03 `BLOCK-03-009-04` 的最小 ACT-004 amendment：`markDispatched` 必须在**同一 Host transaction** 复验 007-B `useGuardDigest` / `batchGuardDigest`，并写入 durable in-use，使以后的 008 purge 与本次 fence 只有一个 winner。本页**不实现** 008 purge/GC。不改 ITEM-03 `WO-ITEM-03-009` 状态。第 4～8 节是 target Contract；`BLOCK-04-004-B-01` 关闭前零产品写入。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-004-B` |
| 设计状态 | `ready` |
| 执行状态 | `done` |

**最终验收：`ACCEPT`。** focused 21/21；004 回归 32/32；review Blocker/P1=`0/0`。`unknown` 持有 in-use；enter unknown 不 close，reconcile 到 terminal 同事务 close。不改 ITEM-03 WO-009 页首。
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-04 Contract `1.0.0-rc.14` / Behavior `1.0.0-rc.15` / Plan `1.0.0-rc.14` / 007-B use-guard preimage `1` / `FX-ITEM-04-023` `1` |
| 直接前置 | `WO-ITEM-04-004` `done/accepted`；`WO-ITEM-04-007-B` `done/accepted`（`e91d855`） |
| 直接后继 | ITEM-03 `BLOCK-03-009-04` 在本页 **accepted** 后关闭；`WO-ITEM-04-008` 只读本页 in-use，仍 blocked on Host resource authority |
| 迁移分类 | 007-B guards=`适配复用`；dispatch/in-use same-txn=`全新实现`。无 Adeptify vendor 写入 |

## 0. 当前裁决与 exact blockers

**可开始开发。** `WO-ITEM-02-013` 已 `done/accepted`：`ResourceReferenceTxnPort.commitDispatchedWithUse` 在一次 `BEGIN IMMEDIATE` 内重读 published-head、打开 in-use、CAS `operation.aggregate`。本页只做 ITEM-04 application 接线，不扩 AtomicStore。

### 0.1 blockers

| ID | 状态 | 事实 |
|---|---|---|
| `BLOCK-04-004-B-01` | **closed** | ITEM-02-013 accepted：typed txn + reserved kinds + failpoint rollback |
| `BLOCK-04-004-B-02` | **closed as design** | 013 的 `inspectOpen` / use index 是中心 relation；本页只写 `resource-use.ts` 消费它。008 仍不在本 WO 实现 purge |

解锁顺序：`ITEM-02 接受 fence/reference transaction → 本页设计改为 ready → 本页 source accepted → 维护者才关闭 ITEM-03 BLOCK-03-009-04`。只关 `01` 才能改页首 `ready`；execution 仍等该 primitive 的 accepted adapter。`WO-ITEM-04-008` **不是**本页前置，也不得由本页实现。

### 0.2 已具备（不再当 blocker）

| source | 本页只消费 |
|---|---|
| `WO-ITEM-04-004` | `MarkDispatchedInput` / `executeExisting` / 单 aggregate `guard.commit`；`applied` 才授权一次 dispatch |
| `WO-ITEM-04-007-B` | `bindForUse` metadata-only；007-B §5.2 preimage 与五枚 hex；`bodyReadsDuringBind=0` |
| `WO-ITEM-04-003` Domain | prepared→dispatched 仍只由 accepted `transitionOperation`；本页不改 Domain |
| `WO-ITEM-04-008` | 以后读 in-use；本页不跑 008 五文件，不关 008 blockers |

current 004 source 在 `packages/sdk/src/session/application/operation-service.ts`、`ports/operation-repository.ts`；Domain `operation.ts` / `attempt.ts` 存在且 **denylist**。`MarkDispatchedInput` 现无 use/batch 字段。即使这些文件仍是工作树 untracked backlog，本页也不 checkpoint 004/007。

## 1. 功能与目标

给 ITEM-03/05/14/23 的 dispatch 一条唯一 fence：caller 把 007-B bindings 交给 `markDispatched` 后，要么 **dispatch 与 in-use 同时 durable**，要么 **二者都没有**。

用户结果：

- 无 `resourceUse`：行为与 accepted 004 相同，in-use writes=0，仍走单 aggregate CAS。
- 有 `resourceUse`：同一 transaction 复验 published + 007-B guards，打开 per-ref in-use，CAS dispatched。purge 先赢 → 零 dispatch、零 in-use。fence 先赢 → 008 见 in-use，`RESOURCE_IN_USE`，Host destroy=0。
- bind 本身仍不写 in-use。成功 fence 不含 body/path/lease token/capability。
- Attempt 离开 dispatched/receiving（settle / cancel / fail-validation / reconcile）时，同一 Host transaction **关闭**该 Attempt 的 open uses，否则资源将永久 in-use。

### 1.1 非目标

- 不实现 008 `setRetention` / `purge` / `runGc` / key-first destroy / orphan。
- 不改 `bindForUse` 字段、`ResultResourceApi`、FX-006/023、007 test。
- 不改 Domain `operation.ts` / `attempt.ts` / `transitions.ts`。
- 不扩写 ITEM-02 `AtomicStorePort`，不发明 multi-record Atomic API。
- 不改 ITEM-03 WO-009 状态，不改 ITEM-07 / ITEM-27 / `roadmap.md`。
- 禁止 JS boolean、process Memory map、先读后写、mutex 冒充 one-winner。

## 2. 必要背景与系统边界

007 owner 矩阵已写：in-use **writer = ACT-004**，Resource 仍是唯一 manifest/guard producer。008 `preparePublishedPurge` 必须在同一 purge transaction 看到中心 reference gate，且 **禁止反查** Operation/Artifact repository。因此 in-use 不能只活在 aggregate 里，也不能写进 immutable manifest。

```text
ITEM-03/05/14
→ bindForUse（007-B；无 in-use）
→ markDispatched({ ..., resourceUse })
→ Operation application（本页）
→ 无 resourceUse：既有 004 single-record CAS
→ 有 resourceUse：OperationDispatchUseFencePort.commitDispatchedWithUse
   └ 同一 Host txn：re-read published → 复验 guards → open in-use → CAS aggregate
→ 只有 disposition=applied 才 external dispatch
```

008 以后：`preparePublishedPurge` 读本页 relation；本页 calls=0。

## 3. 架构位置与调用链

| 模块 | 职责 | 禁止 |
|---|---|---|
| `application/operation-service.ts` | 扩展 `MarkDispatchedInput`；无 use 走 004；有 use 只调第 5.2 节 Port 一次 | 组合 `getPublished`+`guard.commit`；读 body |
| `ports/operation-repository.ts` | 无 use 路径保持 004 `openMutation`/`commit` | 把 use rows 做成第二次 Atomic commit |
| `ports/resource-use.ts`（解锁后新建） | 中心 in-use types + 008 只读 inspect | Resource store / manifest / 第二 resource owner |
| Domain `operation.ts` / `attempt.ts` / `transitions.ts` | 不改 | 把 in-use 嵌进 Domain record |

## 4. 技术逻辑

### 4.1 `resourceUse` 输入

`MarkDispatchedInput` 增加 **optional** `resourceUse`。出现则必须是 plain own enumerable，恰好三键：

```ts
resourceUse: {
  purpose: "model-input" | "function-input" | "tool-input" | "artifact-read" | "export";
  bindings: ResultResourceUseBinding[]; // 007-B 八字段，first-occurrence，1..32
  batchGuardDigest: `sha256:${string}`;
}
```

缺省 / `undefined` 键不存在：004 路径。`bindings=[]`、重复 ref、乱序 batch、extra key → `OPERATION_INVALID`，Port/Clock=0。

### 4.2 有 `resourceUse` 的控制顺序（Host txn 存在之后）

1. 同步 closed-copy 004 字段 + `resourceUse`。失败 I/O=0。
2. `openMutation` + 004 fact replay / revision / Attempt 检查。replay/conflict 时 use Port=0。
3. Clock 一次；`transitionOperation(mark-dispatched)` 一次。Domain error 不调 use Port。
4. **恰好一次** `commitDispatchedWithUse`。adapter 在同一 transaction：
   1. 按 first-occurrence 重读每个 published manifest（`openVerifiedRead`/body=0）。
   2. 用 007-B §5.2 重算 use/batch digest，必须与 caller 字面相等。
   3. `retention.kind==="until"` 且 `expiresAtMs <=` 本命令 Clock → `RESOURCE_EXPIRED`，dispatch=0。
   4. absent / foreign Session / 已 purge-prepare / purged → 同形 `RESOURCE_NOT_FOUND`（对 Operation 调用方映射见 4.4）。
   5. 打开 per-ref in-use row（第 5.1 节）；CAS `operation.aggregate` 到 dispatched。
5. 任一步失败：transaction 不提交，aggregate 与 in-use 保持旧值。
6. 成功只返 004 receipt。无 capability / path / 行内容。

### 4.3 close

`settleAttempt` / `cancel` / `failValidation` / `reconcileAttempt` 在该 Attempt 离开 dispatched/receiving 且 command `applied` 时，必须在**同一** Host transaction 关闭 `attemptRef` 下全部 `state="open"` rows。`replayed`/`no_change` close=0。本页不提供独立 public release。008 永不写这些 rows。

### 4.4 错误优先级（有 `resourceUse`）

| 顺序 | 条件 | code | 后续 |
|---:|---|---|---|
| 1 | 输入畸形 / `resourceUse` 形状非法 | `OPERATION_INVALID` | 全部 I/O=0 |
| 2 | 004 fact / missing / revision / Attempt / Domain / Clock / lease | 既有 004 / ITEM-02 码 | use txn=0 |
| 3 | published absent/foreign/purged/purging | `OPERATION_RESOURCE_STALE` | dispatch/in-use=0 |
| 4 | expired | `OPERATION_RESOURCE_EXPIRED` | dispatch/in-use=0 |
| 5 | substrate unavailable | `OPERATION_RESOURCE_UNAVAILABLE` | dispatch/in-use=0 |
| 6 | guard/manifest/batch 与 007-B 复验不一致 | `RECONCILIATION_REQUIRED` | dispatch/in-use=0 |

`message===code`。safe context 最多本次 `operationRef` / `attemptRef` / 失败 `resourceRef`。无 digest / owner / path / body / 存在性泄漏。ITEM-03 把 3/4 → `MODEL_INPUT_RESOURCE_STALE`，5 → `UNAVAILABLE`，6 → `RECONCILIATION_REQUIRED`；本页不改 009。

### 4.5 明确拒绝的伪实现

- `getPublished` 后单独 `guard.commit`。
- 两次 Atomic commit，或 commit 失败后补偿 delete in-use。
- `Map<resourceId, boolean>`、module 单例、lease 代替 reference truth。
- 把 in-use 写入 published manifest 或 007 control record。
- 只把 use refs 塞进 `commandFacts` / Domain Attempt，当作 008 可扫的中心 relation。

## 5. Contract

### CTR-ITEM-04-002

**Surface：** 004 `markDispatched` + optional `resourceUse`；`OperationDispatchUseFencePort` 接到 accepted `ResourceReferenceTxnPort`。中心 in-use writer=本页；008 只读 `inspectOpen`。

**输入 / 输出：** 004 字段 ± 007-B bindings/batch/purpose → 004 receipt。无 body/path。无 `resourceUse` 时 Port=0，行为与 accepted 004 相同。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_RESOURCE_STALE`、`OPERATION_RESOURCE_EXPIRED`、`OPERATION_RESOURCE_UNAVAILABLE`、`RECONCILIATION_REQUIRED` 与既有 004/ITEM-02 码。

**Mock / 消费方：** 测试注入 013 Memory Port（不声称 crash）；Rust 013 才是 one-winner 证据。ITEM-03 只消费 receipt。

**版本：** use-relation `1`；007-B guard preimage `1` 不改。

下列 5.1 / 5.2 是本切片实现形状。

### 5.1 中心 in-use relation（008 只读）

```ts
export type ResourceUsePurposeV1 =
  | "model-input" | "function-input" | "tool-input" | "artifact-read" | "export";

export type ResourceUseStateV1 = "open" | "closed";

export interface ResourceUseRecordV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly purpose: ResourceUsePurposeV1;
  readonly useGuardDigest: `sha256:${string}`;
  readonly batchGuardDigest: `sha256:${string}`;
  readonly state: ResourceUseStateV1;
}

export interface ResourceUseInspectPort {
  inspectOpen(ref: ExactRef<"result-resource">): Promise<"none" | "in-use">;
}
```

- 物理 key 含 resource exact ref，008 按 ref 看 gate，不扫 Operation。
- `inspectOpen` 只返 `"none" | "in-use"`，无 count、consumer ref、guard hex。
- 同一 `(attemptRef, resourceRef)` 至多一条 `open`。
- 008 `preparePublishedPurge` 必须与此 inspect 同事务；本页不实现 purge。

### 5.2 fence transaction Port（ITEM-04 consumer；ITEM-02 实现）

```ts
export interface OperationDispatchUseFencePort {
  commitDispatchedWithUse(input: Readonly<{
    expectedAggregateRevision: number;
    nextAggregate: OperationStoredRecordV1;
    resourceUse: Readonly<{
      purpose: ResourceUsePurposeV1;
      bindings: readonly ResultResourceUseBinding[];
      batchGuardDigest: `sha256:${string}`;
    }>;
    acceptedClock: OperationAcceptedClockV1;
  }>): Promise<Readonly<{
    envelope: OperationStoredEnvelope;
    opened: number; // 1..32；error/log 不得回显
  }>>;
}
```

一个 invocation = 一个 Host transaction。factory 绑定 Runtime owner。input/output 无 owner、raw fence、SQL、path、body。本页不在 ITEM-02 文件发明该方法的 Host 形状。

### 5.3 六要素（target）

- **Surface：** 004 `markDispatched` + optional `resourceUse`；中心 in-use writer=ACT-004-B；008 只读 inspect。
- **输入 / 输出：** 004 字段 ± 007-B bindings/batch/purpose → 004 receipt。无 body。
- **稳定错误：** 4.4 节三枚 resource 码 + 既有 004/ITEM-02 码。
- **Mock / 消费方：** scripted fence/purge barrier；ITEM-03/05/14 只消费 receipt；Memory 不声称 crash durability。
- **版本：** use-relation `1`；007-B guard preimage `1` 不改。

## 6. 行为与边界

- same-key + same `resourceUse` fingerprint → `replayed`，use txn=0。
- same-key + 任一 binding/purpose/batch 变化 → `IDEMPOTENCY_CONFLICT`。
- `applied` 才 external dispatch；`replayed`/`no_change` 的 Provider/Tool=0。
- bind 与 fence 之间的 purge/expiry：只由本事务复验裁决；不能两边成功。
- 并发两个 `markDispatched` 带重叠 refs：Host txn 串行化；一个 applied，另一个 stale/conflict，不得两份 open 后双 dispatch。
- `openVerifiedRead` / `arrayBuffer` / path / `node:fs` 在 fence 路径恒 0。
- 无 `Date.now` / `Math.random` / 第二 Operation owner。

## 7. 验收

当前产品 / fixture / test write allowlist **为空**。`01` 关闭并改 `ready` 前不得创建下列文件。

解锁后目标 allowlist：

```text
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/src/session/ports/resource-use.ts
packages/sdk/test/fixtures/item-04/operation-dispatch-use-v1.json
packages/sdk/test/item-04/operation-dispatch-use.test.ts
```

denylist：Domain 三文件、007 六文件 + 007-B 四文件、008 五文件、ITEM-02 Host/Atomic Contract、ITEM-03/07/27、`roadmap.md`。

目标 fixture `FX-ITEM-04-024`（解锁后才写）：schema `1`，约 16 行，至少覆盖：无 `resourceUse` 回归 004；单 ref / 32 refs 打开；U-001 hex 复验成功；expired / absent / purged 同形；guard drift → reconcile；scripted purge-vs-fence 左右各一 winner；response loss 只 replay；settle 关闭后 inspect=`none`；真实 `openVerifiedRead` spy=0；无 `Map`/boolean in-use。

在 Host txn 存在前，**任何** 声称 one-winner 的 Memory 双 commit 测试都不是证据。

## 8. 失败与恢复

- 现在任何产品写入都越界。
- `01` 仍在时不得用 004 CAS 顶替、不得标 ready、不得关闭 `BLOCK-03-009-04`。
- 解锁后：txn 提交前失败 = 旧 aggregate + 无 in-use；提交后 response loss = same-key replay，external dispatch=0。
- close 失败不得留下“已 terminal 但仍 open”；unknown 只 reconcile，不补偿 delete。

Definition of Done（仅 `01` 关闭且实现后）：

- [x] 五文件 only；Domain / 007 / 008 / ITEM-02 Contract byte-identical。
- [x] 有 `resourceUse` 时恰好一次 `commitDispatchedWithUse`；无第二次 Atomic commit。
- [x] purge-vs-fence 单 winner 由真实 txn/barrier 证明，不是 JS latch。
- [x] 不改 ITEM-03 WO-009 页首；accepted 后由维护者关 `BLOCK-03-009-04`。

## 9. 开工顺序

1. 停止。把 `BLOCK-04-004-B-01` 交给 ITEM-02 transaction owner（与 008-19 / 011-08 同一缺口）。
2. ITEM-02 accepted 后：核对本页 §5.1–5.2 与 adapter 是否逐字可实现；可则改页首 `ready/ready`，并补 `### CTR-ITEM-04-002` 六要素（amendment，不另开 CTR）。
3. 先红灯 fixture（含 fence/purge barrier 与 body spy），再改 service + 新 Port。
4. 无 `resourceUse` 必须保持 004 focused 32/32。
5. 不实现 008，不改 03-009 状态。
