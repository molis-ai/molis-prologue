# ITEM-16 Checkpoint 与 Rewind Contract

Contract version：1。公开入口为 runtime.agent.checkpoints。

## CTR-ITEM-16-001 创建输入

    interface CreateCheckpointInput {
      sessionRef: ExactRef<"session">; // leftover 钉闭集 { kind, id, revision }；kind==="session"；create 信封 P0 Domain validateCreateCheckpointInputV1：闭集恰好 { sessionRef, operationRef, rootRef, reason, expectedSessionRevision, idempotencyKey }。必须抽出 { reason } 调用 classifyCheckpointReasonV1，不得把 refs/revision/key 喂给 001-D。禁止独立 { reason }
      operationRef: ExactRef<"operation">; // leftover 钉闭集 { kind, id, revision }；kind==="operation"
      rootRef: ExactRef<"authorized-root">; // leftover 钉闭集 { kind, id, revision }；kind==="authorized-root"
      reason: "before_mutation" | "after_batch" | "manual"; // P1 Domain classifyCheckpointReasonV1({ reason })；未知字面 CHECKPOINT_INPUT_INVALID
      targetRefs?: readonly OpaquePathRef[]; // 001-CREATE extra；Opaque 数组未钉
      expectedSessionRevision: number; // leftover 钉整数 1..2147483647 非 -0；字符串 "1" 非法
      idempotencyKey: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate
    }

自动 before_mutation checkpoint 由 ITEM-13 mutation pipeline 创建；App 不能提交绝对路径。

## CTR-ITEM-16-002 Checkpoint 输出

CheckpointSnapshot 包含 exact checkpoint ref、Session/root refs、manifest fingerprint、parent checkpoint、covered/excluded counts、createdAt 和关联 Tool/Effect receipts。文件内容存于加密 content-addressed resource；公开 snapshot 不含路径或正文。

## CTR-ITEM-16-003 Rewind preview 输入/输出

    interface PreviewRewindInput {
      sessionRef: ExactRef<"session">; // leftover 钉闭集 { kind, id, revision }；kind==="session"；rewind preview 信封 P0 Domain validatePreviewRewindInputV1：闭集恰好 { sessionRef, targetCheckpointRef, expectedSessionRevision, conflictPolicy, idempotencyKey }。禁止独立 { sessionRef }。禁止调用 CREATE/001-D
      targetCheckpointRef: ExactRef<"checkpoint">; // leftover 钉闭集 { kind, id, revision }；kind==="checkpoint"
      expectedSessionRevision: number; // leftover 钉整数 1..2147483647 非 -0；字符串 "1" 非法
      conflictPolicy: "fail"; // leftover 钉字面 "fail"；force / 未知字面 REWIND_INPUT_INVALID。不另建 classify
      idempotencyKey: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate
    }

输出 RewindProposal，列出 create/update/delete/unchanged/conflict/excluded 的安全计数和每项 opaque ref，附 expected current fingerprints。P0 conflictPolicy 固定 fail，不提供 force 覆盖。

## CTR-ITEM-16-004 Confirm rewind

confirm 输入 proposal exact ref、expectedRevision 与 ITEM-10 grant。每个文件通过 ITEM-13 mutation queue 和 atomic replace；产生 RewindReceipt、逐文件 mutation receipt 与新 checkpoint。多文件整体不宣称 OS 原子事务。

## CTR-ITEM-16-005 状态与恢复

Checkpoint 状态为 capturing、ready、failed。Rewind 状态为 prepared、awaiting_approval、dispatching、completed、failed、reconciliation_required。

dispatching 记录每个文件的 planned、started、committed、unknown；恢复只能继续尚未开始且前置 fingerprint 仍成立的项。started 无 receipt 的项进入 reconcile。

## CTR-ITEM-16-006 外部副作用边界

Rewind 只处理 manifest 中受支持的文件内容/存在性。网络请求、已执行命令、Provider 调用、Git remote、系统配置和未接入 ITEM-13 的外部修改均不回滚；receipt 必须返回 exclusions。

## CTR-ITEM-16-007 错误

| code | category | retryable | recovery |
|---|---|---|---|
| CHECKPOINT_NOT_FOUND | validation | false | none |
| CHECKPOINT_INCOMPLETE | conflict | false | none |
| CHECKPOINT_SESSION_MISMATCH | policy | false | none |
| CHECKPOINT_CAPTURE_FAILED | persistence | true | retry |
| REWIND_CONFLICT | conflict | true | resume |
| REWIND_APPROVAL_REQUIRED | policy | false | resume |
| REWIND_UNSUPPORTED_FILE | validation | false | none |
| REWIND_OUTCOME_UNKNOWN | reconciliation | false | reconcile |
| REWIND_STALE_PROPOSAL | conflict | true | resume |

## CTR-ITEM-16-008 Mock

MockCheckpointHost 使用生产 manifest、fingerprint、state machine 与 mutation queue contract，可注入逐文件 crash。Mock 不证明真实文件系统 atomicity、symlink 或权限位行为。

## CTR-ITEM-16-009 Consumer

Consumer 可列出 checkpoint、显示安全 preview、请求 confirm、展示 exclusions/conflicts。Consumer 不读取 snapshot blob、伪造 file receipt 或声称外部副作用已回滚。

## CTR-ITEM-16-010 Versioning

manifest、supported file kinds、fingerprint、rewind conflict policy 与 receipt 版本化。新增覆盖文件类型必须 capability negotiate；改变默认冲突处理、外部副作用边界或多文件原子性声明属于 breaking change。

## CTR-ITEM-16-011 P0 file support / multi-file boundary

P0 `supported` 只包括 authorized root 内、单文件逻辑大小不超过 16 MiB 的 regular file（空文件、UTF-8/非 UTF-8/binary 都按完整 bytes snapshot），以及这些文件的 create/update/delete/same-root rename。snapshot 保存 bytes hash/length/existence 与 rename lineage，不承诺保存 mtime、owner、mode、ACL、xattr、resource fork、sparse layout。directory、symlink、hardlink topology、socket/FIFO/device、跨 root/volume rename 和超限文件必须 `excluded`，mutation 若要求可 rewind 则在 dispatch 前 `REWIND_UNSUPPORTED_FILE`。

多文件 confirm 先按 canonical opaque path hash 排序获取全部 mutation leases并复验全部 expected fingerprint；任一 preflight 失败时写入为零。dispatch 开始后按该顺序逐文件 atomic replace/rename，**不**宣称跨文件事务原子；取消/崩溃停止尚未开始项，已 started 项按 receipt/fingerprint 分类，整体可能 `reconciliation_required`。同一 batch 的每个 P0 mutation 都必须引用同一个 ready before-checkpoint manifest 和逐文件 entry。

### CTR-ITEM-16-012 File-support classify（001-A）

`WO-ITEM-16-001-A` 已验收 `classifyCheckpointFileSupportV1`。不实现 Host snapshot 或 rewind。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/file-support.ts#classifyCheckpointFileSupportV1`。无 public export。
- **输入 / 输出：** closed `{ kind, op, logicalSize, sameRoot? }` → `{ verdict, reasonCode }`。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID`。不发 `REWIND_UNSUPPORTED_FILE`。
- **Mock / 消费方：** focused `FX-ITEM-16-007`。后继 001 reducer。
- **版本：** `1`。Host/rewind 进入本切片为 breaking。

### CTR-ITEM-16-013 Checkpoint state（001-B）

`WO-ITEM-16-001-B` 已验收 `transitionCheckpointV1` 的 capturing/ready/failed。不实现 rewind 或 Host。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/checkpoint.ts#transitionCheckpointV1`。无 public export。
- **输入 / 输出：** closed `{ record, command }` → frozen next record。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID`、`CHECKPOINT_INVALID_TRANSITION`。
- **Mock / 消费方：** focused `FX-ITEM-16-008`。后继 rewind domain。
- **版本：** `1`。rewind/Host 进入本切片为 breaking。

### CTR-ITEM-16-014 Rewind state（001-C）

`WO-ITEM-16-001-C` 已验收 `transitionRewindV1` 的六态。不实现 Host 或 per-file dispatch。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/rewind.ts#transitionRewindV1`。无 public export。
- **输入 / 输出：** closed `{ record, command }` → frozen next record。
- **稳定错误：** `REWIND_INPUT_INVALID`、`REWIND_INVALID_TRANSITION`。
- **Mock / 消费方：** focused `FX-ITEM-16-009`。后继 Host apply。
- **版本：** `1`。Host/per-file/10-002 进入本切片为 breaking。

### CTR-ITEM-16-015 Checkpoint create-reason domain（001-D）

`WO-ITEM-16-001-D` 已验收 `classifyCheckpointReasonV1` 的三字面。不实现 Host snapshot 或 rewind。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/reason.ts#classifyCheckpointReasonV1`。无 public export。
- **输入 / 输出：** closed `{ reason }` → frozen `{ reason }`。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-010`。后继 001 create。
- **版本：** `1`。Host/rewind/001 整页进入本切片为 breaking。

### CTR-ITEM-16-016 Checkpoint record persist（001-E）

`WO-ITEM-16-001-E` 已验收 Application `persistCheckpointV1`：001-B 后再 AtomicStore CAS。不 Host。不 rewind。

- **Surface：** `packages/sdk/src/checkpoint/core/application/persist-checkpoint.ts#persistCheckpointV1`。无 public export。
- **输入 / 输出：** store + owner + id + command + key → `{ record, checkpointRef, storeRevision }`。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID`、`CHECKPOINT_INVALID_TRANSITION`、`IDEMPOTENCY_CONFLICT`、`CHECKPOINT_STALE_REVISION`。
- **Mock / 消费方：** focused `FX-ITEM-16-011`。不要冻 001 整页。
- **版本：** `1`。Host / rewind / 001 整页进入本切片为 breaking。

### CTR-ITEM-16-017 Rewind record persist（001-F）

`WO-ITEM-16-001-F` 已验收 Application `persistRewindV1`：001-C 后再 AtomicStore CAS。不 Host。不 per-file。

- **Surface：** `packages/sdk/src/checkpoint/core/application/persist-rewind.ts#persistRewindV1`。无 public export。
- **输入 / 输出：** store + owner + id + command + key → `{ record, rewindRef, storeRevision }`。
- **稳定错误：** `REWIND_INPUT_INVALID`、`REWIND_INVALID_TRANSITION`、`IDEMPOTENCY_CONFLICT`、`REWIND_STALE_REVISION`。
- **Mock / 消费方：** focused `FX-ITEM-16-012`。不要冻 001 整页。
- **版本：** `1`。Host / per-file / 001 整页进入本切片为 breaking。

### CTR-ITEM-16-018 Checkpoint get by exact ref（001-G）

`WO-ITEM-16-001-G` 已验收 Application `getCheckpointV1`：exact ref 读回 001-E record。不 list。不 Host。

- **Surface：** `packages/sdk/src/checkpoint/core/application/get-checkpoint.ts#getCheckpointV1`。无 public export。
- **输入 / 输出：** store + runtimeOwner + exact checkpointRef → `{ record, checkpointRef, storeRevision }`。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID`、`CHECKPOINT_NOT_FOUND`。不发 `CHECKPOINT_STALE_REVISION`。
- **Mock / 消费方：** focused `FX-ITEM-16-013`。不要冻 001 整页。
- **版本：** `1`。CheckpointSnapshot / list / Host / 001 整页进入本切片为 breaking。

### CTR-ITEM-16-019 Rewind get by exact ref（001-H）

`WO-ITEM-16-001-H` 已验收 Application `getRewindV1`：exact ref 读回 001-F record。不 list。不 Host。

- **Surface：** `packages/sdk/src/checkpoint/core/application/get-rewind.ts#getRewindV1`。无 public export。
- **输入 / 输出：** store + runtimeOwner + exact rewindRef → `{ record, rewindRef, storeRevision }`。
- **稳定错误：** `REWIND_INPUT_INVALID`、`REWIND_NOT_FOUND`。不发 `REWIND_STALE_PROPOSAL`。
- **Mock / 消费方：** focused `FX-ITEM-16-014`。不要冻 001 整页。
- **版本：** `1`。RewindSnapshot / list / Host / 001 整页进入本切片为 breaking。

### CTR-ITEM-16-020 Checkpoint session index persist（001-I）

`WO-ITEM-16-001-I` 已验收 Application `persistCheckpointSessionIndexV1`：001-E 行存在后再 CAS session/operation 索引。不 list。不 Host。

- **Surface：** `packages/sdk/src/checkpoint/core/application/persist-checkpoint-session-index.ts#persistCheckpointSessionIndexV1`。无 public export。
- **输入 / 输出：** store + owner + id + sessionRef + operationRef + key → `{ checkpointRef, sessionRef, operationRef, storeRevision }`。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID`、`CHECKPOINT_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`CHECKPOINT_STALE_REVISION`。
- **Mock / 消费方：** focused `FX-ITEM-16-015`。不要冻 001 整页。不要冻 list。
- **版本：** `1`。list / Host / 001 整页进入本切片为 breaking。

### CTR-ITEM-16-021 Rewind session index persist（001-J）

`WO-ITEM-16-001-J` 已验收 Application `persistRewindSessionIndexV1`：001-F 行存在后再 CAS session/target 索引。不 list。不 Host。

- **Surface：** `packages/sdk/src/checkpoint/core/application/persist-rewind-session-index.ts#persistRewindSessionIndexV1`。无 public export。
- **输入 / 输出：** store + owner + id + sessionRef + targetCheckpointRef + key → `{ rewindRef, sessionRef, targetCheckpointRef, storeRevision }`。
- **稳定错误：** `REWIND_INPUT_INVALID`、`REWIND_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`REWIND_STALE_REVISION`。
- **Mock / 消费方：** focused `FX-ITEM-16-016`。不要冻 001 整页。不要冻 list。
- **版本：** `1`。list / Host / 001 整页进入本切片为 breaking。

### CTR-ITEM-16-022 Host-private snapshot 表（001-K）

`WO-ITEM-16-001-K` 已验收 `CheckpointSnapshotState` apply/inspect/revoke + private `assert_ready`。注入 bytes，不读盘，不领写 command，不 list。001-K 切片本身不挂 `lib.rs` / `HostState`。crate 图与 `HostState.checkpoints` 归 `CTR-ITEM-16-042`。不得把 13-004 / 12-005 标 ready。

- **Surface：** `crates/prologue-host-tauri/src/checkpoint.rs` 的 `CheckpointSnapshotState`。无 public JS export。无 Tauri command。
- **输入 / 输出：** apply 七键 + 注入 bytes → 九键 snapshot；inspect 两键；revoke 三键；`assert_ready` 成功四键 bounded fact。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID`、`CHECKPOINT_SNAPSHOT_NOT_FOUND`、`CHECKPOINT_SNAPSHOT_REVOKED`、`CHECKPOINT_ASSERT_MISMATCH`、`CHECKPOINT_AUTHORITY_INVALID`、`CHECKPOINT_IDEMPOTENCY_CONFLICT`、`CHECKPOINT_UNAVAILABLE`、`CHECKPOINT_PROTOCOL_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-017` + Rust `item_16_checkpoint_snapshot`。不要冻 list。HostState 接线见 16-042。
- **版本：** `1`。改 apply/inspect/revoke/assert_ready 语义 / 加 JS command / 读盘进入本切片为 breaking。`lib.rs` / `HostState` 接线不是 001-K，是 16-042。

### CTR-ITEM-16-023 Checkpoint create 输入信封 domain（001-CREATE）

`WO-ITEM-16-001-CREATE` 冻结 `validateCreateCheckpointInputV1`：闭集 `{ sessionRef, operationRef, rootRef, reason, expectedSessionRevision, idempotencyKey }`。必须抽出 `{ reason }` 调用 001-D。`sessionRef` leftover 钉 ExactRef `"session"`。`operationRef` leftover 钉 ExactRef `"operation"`。`rootRef` leftover 钉 ExactRef `"authorized-root"`。`expectedSessionRevision` leftover 钉正整数非 `-0`。`idempotencyKey` leftover 钉 identity。`targetRefs` extra。不解 persist / Host / digest。不调用 001-E～K。不发明 `CHECKPOINT_CREATE_INVALID`。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/create-input.ts#validateCreateCheckpointInputV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen 同六键。`reason` 为 001-D frozen value。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID` 及 001-D 原样码。本切片不发 `CHECKPOINT_CREATE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-018`。001-D 回归。不要冻 001 整页。
- **版本：** `1`。persist / Host / leftover 钉 targetRefs / 独立 `{ reason }` / 整包喂 001-D / 调用 001-E / 标 001 ready 为 breaking。

### CTR-ITEM-16-024 Rewind preview 输入信封 domain（001-PREVIEW）

`WO-ITEM-16-001-PREVIEW` 冻结 `validatePreviewRewindInputV1`：闭集 `{ sessionRef, targetCheckpointRef, expectedSessionRevision, conflictPolicy, idempotencyKey }`。`sessionRef` leftover 钉 ExactRef `"session"`。`targetCheckpointRef` leftover 钉 ExactRef `"checkpoint"`。`expectedSessionRevision` leftover 钉正整数非 `-0`。`conflictPolicy` leftover 钉字面 `"fail"`。`idempotencyKey` leftover 钉 identity。不解 persist / Host / digest。不调用 CREATE / 001-D。不发明 `REWIND_PREVIEW_INVALID`。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/preview-input.ts#validatePreviewRewindInputV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen 同五键。
- **稳定错误：** `REWIND_INPUT_INVALID`。本切片不发 `REWIND_PREVIEW_INVALID` / `CHECKPOINT_PREVIEW_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-019`。001-CREATE 回归。不要冻 001 整页。
- **版本：** `1`。persist / Host / leftover 钉 force / 独立 `{ sessionRef }` / 调用 CREATE / 另建 classify / 标 001 ready 为 breaking。

### CTR-ITEM-16-025 Rewind confirm 输入信封 domain（001-CONFIRM）

`WO-ITEM-16-001-CONFIRM` 冻结 `validateConfirmRewindInputV1`：闭集 `{ proposalRef, expectedRevision, authorizationGrantRef, idempotencyKey }`。`proposalRef` leftover 钉 ExactRef `"rewind-proposal"`。`authorizationGrantRef` leftover 钉 ExactRef `"authorization-grant"`。`expectedRevision` leftover 钉正整数非 `-0`。`idempotencyKey` leftover 钉 identity。`abortSignal` extra。不解 persist / Host / digest。不调用 PREVIEW / CREATE。不发明 `REWIND_CONFIRM_INVALID`。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/confirm-input.ts#validateConfirmRewindInputV1`。无 public export。
- **输入 / 输出：** closed 四键 → frozen 同四键。
- **稳定错误：** `REWIND_INPUT_INVALID`。本切片不发 `REWIND_CONFIRM_INVALID` / `REWIND_PREVIEW_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-020`。001-PREVIEW 回归。不要冻 001 整页。
- **版本：** `1`。persist / Host / leftover 钉 abortSignal / 独立 `{ proposalRef }` / 调用 PREVIEW / 标 001 ready 为 breaking。

### CTR-ITEM-16-026 Checkpoint snapshot 核心信封 domain（001-SNAP）

`WO-ITEM-16-001-SNAP` 冻结 `validateCheckpointSnapshotCoreV1`：闭集 `{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision }`。`schemaVersion` leftover 钉数字 `1`。四枚 ExactRef leftover。`revision` leftover 钉正整数非 `-0`。`state` / `createdAt` extra。不解 persist / Host / digest。不调用 CREATE / 001-D / PREVIEW / CONFIRM。不发明 `CHECKPOINT_SNAPSHOT_INVALID`。CREATE 合法六键对本刀非法。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/snapshot-core.ts#validateCheckpointSnapshotCoreV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen 同六键。`schemaVersion` 为 `1`。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID`。本切片不发 `CHECKPOINT_SNAPSHOT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-021`。001-CREATE 回归。不要冻 001 整页。
- **版本：** `1`。persist / Host / leftover 钉 state / createdAt / 独立 `{ ref }` / 抽出 CREATE / 调用 001-D / 标 001 ready 为 breaking。

### CTR-ITEM-16-027 Checkpoint snapshot createdAt 信封 domain（001-TIME）

`WO-ITEM-16-001-TIME` 冻结 `validateCheckpointSnapshotTimeV1`：闭集 SNAP 六键 + `createdAt`。必须抽出 SNAP 六键。`createdAt` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate，不解 Date / ISO。`parentCheckpointRef` / `state` extra。不解 persist / Host。不调用 CREATE / 001-D / PREVIEW / CONFIRM。不发明 `CHECKPOINT_TIME_INVALID`。SNAP 合法六键对本刀非法。缺 `createdAt` 不得退回 SNAP。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/snapshot-time.ts#validateCheckpointSnapshotTimeV1`。无 public export。
- **输入 / 输出：** closed 七键 → frozen 同七键。SNAP 六键为 SNAP frozen 成功值。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID` 及 SNAP 原样码。本切片不发 `CHECKPOINT_TIME_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-022`。001-SNAP 回归。不要冻 001 整页。
- **版本：** `1`。Date / parentCheckpointRef / persist / Host / 独立 `{ createdAt }` / 整包喂 SNAP / 缺 createdAt 退回 SNAP / 调用 CREATE / leftover 钉 state / 标 001 ready 为 breaking。

### CTR-ITEM-16-028 Checkpoint snapshot parentCheckpointRef 信封 domain（001-PARENT）

`WO-ITEM-16-001-PARENT` 冻结 `validateCheckpointSnapshotParentV1`：闭集 TIME 七键 + `parentCheckpointRef`。必须抽出 TIME 七键。`parentCheckpointRef` leftover 钉 ExactRef `"checkpoint"`。`state` extra。不解 Date / persist / Host / state 转移。不调用 SNAP / CREATE。不发明 `CHECKPOINT_PARENT_INVALID`。TIME 合法七键对本刀非法。缺 `parentCheckpointRef` 不得退回 TIME。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/snapshot-parent.ts#validateCheckpointSnapshotParentV1`。无 public export。
- **输入 / 输出：** closed 八键 → frozen 同八键。TIME 七键为 TIME frozen 成功值。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID` 及 TIME 原样码。本切片不发 `CHECKPOINT_PARENT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-023`。001-TIME 回归。不要冻 001 整页。
- **版本：** `1`。Date / persist / Host / leftover 钉 state / 独立 `{ parentCheckpointRef }` / 整包喂 TIME / 缺 parentCheckpointRef 退回 TIME / 抽出 SNAP / 调用 CREATE / 标 001 ready 为 breaking。

### CTR-ITEM-16-029 Rewind proposal 核心信封 domain（001-PROPOSAL）

`WO-ITEM-16-001-PROPOSAL` 冻结 `validateRewindProposalCoreV1`：闭集 `{ schemaVersion, ref, revision, sessionRef, targetCheckpointRef, expectedSessionRevision, expiresAt }`。`schemaVersion` leftover 钉数字 `1`。三枚 ExactRef leftover。两枚正整数 leftover。`expiresAt` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate，不解 Date / ISO。`entries` / `proposalFingerprint` extra。不解 persist / Host。不调用 PREVIEW / CONFIRM / CREATE。不发明 `REWIND_PROPOSAL_INVALID`。PREVIEW 合法五键对本刀非法。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/proposal-core.ts#validateRewindProposalCoreV1`。无 public export。
- **输入 / 输出：** closed 七键 → frozen 同七键。`schemaVersion` 为 `1`。
- **稳定错误：** `REWIND_INPUT_INVALID`。本切片不发 `REWIND_PROPOSAL_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-024`。001-PREVIEW 回归。不要冻 001 整页。
- **版本：** `1`。persist / Host / leftover 钉 entries / leftover 钉 proposalFingerprint identity / 独立 `{ ref }` / 抽出 PREVIEW / Date / 标 001 ready 为 breaking。

### CTR-ITEM-16-030 Rewind snapshot 核心信封 domain（001-TRACE）

`WO-ITEM-16-001-TRACE` 冻结 `validateRewindSnapshotCoreV1`：闭集 `{ schemaVersion, ref, revision, proposalRef, effectRef }`。`schemaVersion` leftover 钉数字 `1`。三枚 ExactRef leftover。`revision` leftover 钉正整数非 `-0`。`state` / `fileReceipts` extra。不解 persist / Host / 转移表。不调用 PROPOSAL / PREVIEW / CONFIRM。不发明 `REWIND_SNAPSHOT_INVALID`。PROPOSAL 合法七键对本刀非法。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/rewind-snapshot.ts#validateRewindSnapshotCoreV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen 同五键。`schemaVersion` 为 `1`。
- **稳定错误：** `REWIND_INPUT_INVALID`。本切片不发 `REWIND_SNAPSHOT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-025`。001-PROPOSAL 回归。不要冻 001 整页。
- **版本：** `1`。persist / Host / leftover 钉 state / leftover 钉 fileReceipts / 独立 `{ ref }` / 抽出 PROPOSAL / 改 rewind.ts / 标 001 ready 为 breaking。

### CTR-ITEM-16-031 Checkpoint snapshot coveredCount 信封 domain（001-COVER）

`WO-ITEM-16-001-COVER` 冻结 `validateCheckpointSnapshotCoverV1`：闭集 TIME 七键 + `coveredCount`。必须抽出 TIME 七键。`coveredCount` leftover 钉整数 `0..2147483647` 非 `-0`（`0` 合法）。`parentCheckpointRef` extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 领取。extra-parent 仍为本刀 extra。`excludedCount` leftover 已由 001-SKIP 领取。不解 Date / persist / Host。不调用 PARENT / SNAP / CREATE。不发明 `CHECKPOINT_COVER_INVALID`。TIME 合法七键对本刀非法。缺 `coveredCount` 不得退回 TIME。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/snapshot-cover.ts#validateCheckpointSnapshotCoverV1`。无 public export。
- **输入 / 输出：** closed 八键 → frozen TIME 七键 + `coveredCount`。前七键为 TIME frozen 成功值。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID` 及 TIME 原样码。本切片不发 `CHECKPOINT_COVER_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-026`。001-TIME 回归。不要冻 001 整页。
- **版本：** `1`。Date / persist / Host / leftover 钉 state / leftover 钉 excludedCount / 独立 `{ coveredCount }` / 整包喂 TIME / 缺 coveredCount 退回 TIME / 抽出 PARENT/SNAP / 标 001 ready 为 breaking。

### CTR-ITEM-16-032 Checkpoint snapshot excludedCount 信封 domain（001-SKIP）

`WO-ITEM-16-001-SKIP` 冻结 `validateCheckpointSnapshotSkipV1`：闭集 COVER 八键 + `excludedCount`。必须抽出 COVER 八键。`excludedCount` leftover 钉整数 `0..2147483647` 非 `-0`（`0` 合法）。`parentCheckpointRef` extra。不解 Date / persist / Host。不调用 TIME / PARENT / SNAP / CREATE。不发明 `CHECKPOINT_SKIP_INVALID`。COVER 合法八键对本刀非法。缺 `excludedCount` 不得退回 COVER。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/snapshot-skip.ts#validateCheckpointSnapshotSkipV1`。无 public export。
- **输入 / 输出：** closed 九键 → frozen COVER 八键 + `excludedCount`。前八键为 COVER frozen 成功值。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID` 及 COVER 原样码。本切片不发 `CHECKPOINT_SKIP_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-027`。001-COVER 回归。不要冻 001 整页。
- **版本：** `1`。Date / persist / Host / leftover 钉 state / leftover 钉数组 / 独立 `{ excludedCount }` / 整包喂 COVER / 缺 excludedCount 退回 COVER / 抽出 TIME/PARENT / 标 001 ready 为 breaking。

### CTR-ITEM-16-033 Checkpoint snapshot SKIP+parentCheckpointRef 信封 domain（001-LINE）

`WO-ITEM-16-001-LINE` 冻结 `validateCheckpointSnapshotLineV1`：闭集 SKIP 九键 + `parentCheckpointRef`。必须抽出 SKIP 九键。`parentCheckpointRef` leftover 钉 ExactRef `"checkpoint"`。`toolReceiptRefs` extra。不解 Date / persist / Host。不调用 PARENT / COVER / TIME / SNAP / CREATE。不发明 `CHECKPOINT_LINE_INVALID`。SKIP 合法九键对本刀非法。缺 `parentCheckpointRef` 不得退回 SKIP。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/snapshot-line.ts#validateCheckpointSnapshotLineV1`。无 public export。
- **输入 / 输出：** closed 十键 → frozen SKIP 九键 + `parentCheckpointRef`。前九键为 SKIP frozen 成功值。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID` 及 SKIP 原样码。本切片不发 `CHECKPOINT_LINE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-028`。001-SKIP 回归。不要冻 001 整页。
- **版本：** `1`。Date / persist / Host / leftover 钉 state / leftover 钉数组 / 独立 `{ parentCheckpointRef }` / 整包喂 SKIP / 缺 parentCheckpointRef 退回 SKIP / 抽出 PARENT/COVER/TIME / 标 001 ready 为 breaking。

### CTR-ITEM-16-034 Checkpoint snapshot COVER+parentCheckpointRef 信封 domain（001-JOIN）

`WO-ITEM-16-001-JOIN` 冻结 `validateCheckpointSnapshotJoinV1`：闭集 COVER 八键 + `parentCheckpointRef`。必须抽出 COVER 八键。`parentCheckpointRef` leftover 钉 ExactRef `"checkpoint"`。PARENT 已 leftover 钉 TIME+parentCheckpointRef 兄弟信封；JOIN 抽出 COVER，不是 wrapping PARENT leftover-pin coveredCount。不解 Date / persist / Host。不调用 PARENT / SKIP / LINE / TIME / SNAP / CREATE / PREVIEW / CONFIRM / TRACE / kernel `validateExactRef`。不发明 `CHECKPOINT_JOIN_INVALID` / `CHECKPOINT_PARENT_INVALID` / `CHECKPOINT_COVER_INVALID`。缺 `parentCheckpointRef` 不得退回 COVER。COVER 合法八键对本刀非法。本刀合法九键对 COVER 非法。PARENT 合法八键对本刀非法。LINE 合法十键对本刀非法。SKIP 合法九键对本刀非法。禁止 wrapping PARENT leftover-pin coveredCount。禁止 dual-required。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/snapshot-join.ts#validateCheckpointSnapshotJoinV1`。无 public export。
- **输入 / 输出：** closed 九键 → frozen COVER 八键 + `parentCheckpointRef`。前八键为 COVER frozen 成功值。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID` 及 COVER/TIME 原样码。本切片不发 `CHECKPOINT_JOIN_INVALID` / `CHECKPOINT_PARENT_INVALID` / `CHECKPOINT_COVER_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-029`。001-COVER 回归。不要冻 001 整页。
- **版本：** `1`。Date / persist / Host / leftover 钉 state / leftover 钉数组 / leftover 钉 hashes / leftover 钉 excludedCount / wrapping PARENT leftover-pin coveredCount / 独立 `{ parentCheckpointRef }` / 整包喂 COVER / 缺 parentCheckpointRef 退回 COVER / 抽出 PARENT/SKIP/LINE/TIME / dual-required / 重冻 LINE / 标 001 ready 为 breaking。

### CTR-ITEM-16-035 Host-internal disk capture（001-CAPTURE）

`WO-ITEM-16-001-CAPTURE` 已验收 `capture_from_path`：同一 native 调用内 `assert_path`（Existing / Read）→ no-follow 读盘 → 001-K `apply`。注入 bytes 仍归 001-K。无 public JS export。无 Tauri command。CAPTURE 切片不改 `capture_from_path` 函数体。crate 图接线归 `CTR-ITEM-16-042`。不得把 13-004 / 12-005 标 ready。

- **Surface：** `crates/prologue-host-tauri/src/checkpoint_capture.rs#capture_from_path`。无 public JS export。无 Tauri command。CAPTURE 本身不加 `HostState` 字段。
- **输入 / 输出：** closed 七键 `{ schemaVersion, checkpointId, rootRef, pathRef, relativeSegments, targetFingerprint, idempotencyKey }` + attested `HostPrivateGrant` 参数 + authority → 001-K 九键 snapshot。`bytesHash` / `logicalSize` 由磁盘计算，不进输入闭集。`schemaVersion` leftover 钉数字 `1`。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID`、`CHECKPOINT_*`（001-K 原样）及 `assert_path` 原样 path 码。本切片不发 `CAPTURE_INVALID` / `SANDBOX_*` / `REWIND_*`。
- **Mock / 消费方：** focused `FX-ITEM-16-030` + Rust `item_16_checkpoint_capture`。001-K 回归。不要冻 13-004。HostState 接线见 16-042。
- **版本：** `1`。改 `capture_from_path` 语义 / 加 JS command / 改 42/13 / `SandboxLeaseState.assert_active` / 标 13-004 ready 为 breaking。`lib.rs` `mod checkpoint_capture` 不是 CAPTURE 切片，是 16-042。

### CTR-ITEM-16-036 Host checkpoint inspect 九键 Domain（001-SHOT）

`WO-ITEM-16-001-SHOT` 已验收 Domain `validateCheckpointHostSnapshotV1`：闭集九键 001-K inspect 信封。不是 SNAP。不是 CAPTURE。Host 产品缝见 `CTR-ITEM-16-042`。13-004 不得把本 Domain 刀当 `checkpointRef` ready。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/host-snapshot.ts#validateCheckpointHostSnapshotV1`。无 public export。
- **输入 / 输出：** closed 九键 `{schemaVersion, snapshotVersion, ref, checkpointId, rootRef, pathRef, bytesHash, logicalSize, status}` → frozen 同九键或 `CHECKPOINT_INPUT_INVALID`。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-031`。不要冻 16-001 / 13-004。
- **版本：** `1`。CAPTURE wrap / persist / leftover 钉数组 / 新 command / 标 001 ready 为 breaking。

### CTR-ITEM-16-037 Host assert_ready 四键 Domain（001-FACT）

`WO-ITEM-16-001-FACT` 已验收 Domain `validateCheckpointReadyFactV1`：闭集四键 001-K `assert_ready` 信封。`status` 仅 `"ready"`。不是 SHOT wrap。不是 CAPTURE。Host 产品缝见 `CTR-ITEM-16-042`。13-004 不得把本 Domain 刀当 `checkpointRef` ready。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/ready-fact.ts#validateCheckpointReadyFactV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, snapshotVersion, ref, status}` → frozen `{schemaVersion:1, snapshotVersion:"checkpoint-snapshot-v1", ref, status:"ready"}` 或 `CHECKPOINT_INPUT_INVALID`。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-032`。不要冻 16-001 / 13-004。
- **版本：** `1`。SHOT wrap / CAPTURE / persist / 16-003 / 标 001 ready 为 breaking。

### CTR-ITEM-16-038 Host CAPTURE 输入七键 Domain（001-DRAW）

`WO-ITEM-16-001-DRAW` 已验收 Domain `validateCheckpointCaptureInputV1`：闭集七键 CAPTURE 输入信封。不是 CAPTURE wrap。不是 SHOT wrap。不是 leftover 钉 `state`。不要冻 16-001 整页。13-004 不得把本刀当 `checkpointRef` ready。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/capture-input.ts#validateCheckpointCaptureInputV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, checkpointId, rootRef, pathRef, relativeSegments, targetFingerprint, idempotencyKey}` → frozen 同七键或 `CHECKPOINT_INPUT_INVALID`。`rootRef`/`pathRef` 为 owner_part + revision `1..2147483647`。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-033`。不要冻 16-001 / 13-004。
- **版本：** `1`。CAPTURE wrap / SHOT wrap / leftover 钉 `state` / 16-003 / 标 001 ready 为 breaking。

### CTR-ITEM-16-039 Host 001-K apply 输入七键 Domain（001-PACK）

`WO-ITEM-16-001-PACK` 已验收 Domain `validateCheckpointApplyInputV1`：闭集七键 001-K apply 输入信封。不是 001-K wrap。不是 DRAW wrap。不是 leftover 钉 `state`。不要冻 16-001 整页。13-004 不得把本刀当 `checkpointRef` ready。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/apply-input.ts#validateCheckpointApplyInputV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, checkpointId, rootRef, pathRef, bytesHash, logicalSize, idempotencyKey}` → frozen 同七键或 `CHECKPOINT_INPUT_INVALID`。`logicalSize` 为 `0..16777216`。`rootRef`/`pathRef` 为 owner_part + revision `1..2147483647`。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-034`。不要冻 16-001 / 13-004。
- **版本：** `1`。001-K wrap / DRAW wrap / leftover 钉 `state` / 16-003 / 标 001 ready 为 breaking。

### CTR-ITEM-16-040 Host 001-K revoke 输入三键 Domain（001-REEF）

`WO-ITEM-16-001-REEF` 已验收 Domain `validateCheckpointRevokeInputV1`：闭集三键 001-K revoke 输入信封。不是 001-K wrap。不是 SHOT wrap。不是 leftover 钉 `state`。不要冻 16-001 整页。13-004 不得把本刀当 `checkpointRef` ready。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/revoke-input.ts#validateCheckpointRevokeInputV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, ref, idempotencyKey}` → frozen 同三键或 `CHECKPOINT_INPUT_INVALID`。`ref.kind` 为 `"checkpoint-snapshot"`；id 以 `"snapshot:"` 开头；`revision` 仅 `1`。`idempotencyKey` 为 owner_part。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-035`。不要冻 16-001 / 13-004。
- **版本：** `1`。001-K wrap / SHOT wrap / leftover 钉 `state` / 16-003 / 标 001 ready 为 breaking。

### CTR-ITEM-16-041 Host 001-K inspect 输入两键 Domain（001-PEER）

`WO-ITEM-16-001-PEER` 已验收 Domain `validateCheckpointInspectInputV1`：闭集两键 001-K inspect 输入信封。不是 001-K wrap。不是 SHOT wrap。不是 SEEK wrap。不是 leftover 钉 `state`。Host 产品缝见 `CTR-ITEM-16-042`。13-004 不得把本 Domain 刀当 `checkpointRef` ready。

- **Surface：** `packages/sdk/src/checkpoint/core/domain/inspect-input.ts#validateCheckpointInspectInputV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, ref}` → frozen 同两键或 `CHECKPOINT_INPUT_INVALID`。`ref.kind` 为 `"checkpoint-snapshot"`；id 以 `"snapshot:"` 开头；`revision` 仅 `1`。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-16-036`。不要冻 16-001 / 13-004。
- **版本：** `1`。001-K wrap / SHOT wrap / SEEK wrap / leftover 钉 `state` / 16-003 / 标 001 ready 为 breaking。

### CTR-ITEM-16-042 Host checkpoint inspect/assert_ready 产品缝（16-001 parent）

`WO-ITEM-16-001` parent 冻结 crate-internal Host 查找缝：001-K 表 + CAPTURE 挂进 `lib.rs` / `HostState.checkpoints`，handshake bind attested authority。CAPTURE 成功后同一 process 内 `inspect` 为 SHOT 九键 `status=ready`，`assert_ready` 为 FACT 四键 `status=ready`。无新 Tauri command。无 JS Port。无 public facade。不是 16-003 durable。不得把 13-004 / 12-005 / 16-003 标 ready。

- **Surface：** `crates/prologue-host-tauri/src/checkpoint.rs` 的 `CheckpointSnapshotState`（`inspect` / `assert_ready` / additive `bind_transport` / `authority_for`）；`crates/prologue-host-tauri/src/checkpoint_capture.rs#capture_from_path`；`lib.rs` `mod checkpoint;` + `mod checkpoint_capture;` + `HostState.checkpoints` + `handshake_v1` bind。无 public JS export。无 Tauri command。13-004 file-write 必须消费这张表，不得再挂第二张 snapshot 表。
- **输入 / 输出：**
  - `capture_from_path`：DRAW 七键 + attested grant + authority → SHOT 九键。
  - `inspect`：PEER 两键 `{schemaVersion, ref}` → SHOT 九键。`ref.kind` 仅 `"checkpoint-snapshot"`；id 以 `"snapshot:"` 开头；`revision` 仅 `1`。
  - `assert_ready`：`snapshot_id` + binding `{checkpointId, root id/revision, path id/revision, bytesHash, logicalSize}` → FACT 四键 `{schemaVersion:1, snapshotVersion:"checkpoint-snapshot-v1", ref, status:"ready"}`。
  - 13-004 commit 信封 leftover-pin `checkpointRef: ExactRef<"checkpoint">` **不是** Host inspect 键。same-command 把 `checkpointRef.id` 当作 `assert_ready` 的 `checkpointId`（001-E owner_part）。`inspect` 收到 `kind="checkpoint"` → `CHECKPOINT_INPUT_INVALID`。禁止 list/cursor/返回集合。crate-internal unique point lookup 见 `CTR-ITEM-16-043`。
- **稳定错误：** 001-K 八码及 CAPTURE / `assert_path` 原样码。本缝不发 `CHECKPOINT_REQUIRED` / `CHECKPOINT_NOT_FOUND` / `REWIND_*` / `SANDBOX_*` / `CAPTURE_INVALID`。`CHECKPOINT_REQUIRED` 由 13-004 在 write=0 时映射。
- **耐久：** process-private。`restart()` / 新 `HostState` / 进程退出后旧 `snapshot:` 为 `CHECKPOINT_SNAPSHOT_NOT_FOUND`。13-004 跨进程必须 fail-closed。durable blob 仍归 16-003，本缝不接线 `prologue-storage/src/checkpoint/`。
- **Mock / 消费方：** focused `FX-ITEM-16-037` + Rust `item_16_checkpoint_lookup`。真实消费者为 13-004 same-command file-write。不要冻 13-004 / 12-005 / 16-003。本 FACT 不能授权写盘。
- **版本：** `1`。加 checkpoint JS command / 改 49/16 / 第二张 snapshot 表 / list/cursor / 把 process-private 行当 durable ready / 标 13-004 ready 为 breaking。crate-internal unique point lookup 归 `CTR-ITEM-16-043`。

### CTR-ITEM-16-043 leftover checkpointId unique point lookup（16-001 leftover）

`WO-ITEM-16-001` leftover 剩余唯一产品：crate-internal `lookup_ready_by_checkpoint_id`。inspect/`assert_ready` 仍按 `snapshot_id`。本 leftover 让未来 13-004 用 `checkpointRef.id` 做唯一点查，**不**返回集合。禁止 `001-LOOKUP`。不得把 13-004 / 12-005 / 16-003 标 ready。

- **Surface：** `crates/prologue-host-tauri/src/checkpoint.rs#lookup_ready_by_checkpoint_id`。无 JS export。无 Tauri command。不改 `apply`/`inspect`/`revoke`/`assert_ready` 函数体。
- **输入 / 输出：** attested `CheckpointAuthority` + `checkpointId`（001-E owner_part，identity UTF-8 `1..256` 无 NUL）。恰好一行 ready → FACT 四键 `{schemaVersion:1, snapshotVersion:"checkpoint-snapshot-v1", ref, status:"ready"}`。0 行 → `CHECKPOINT_SNAPSHOT_NOT_FOUND`。仅 revoked → `CHECKPOINT_SNAPSHOT_REVOKED`。多于一行 ready → `CHECKPOINT_PROTOCOL_INVALID`。非法 `checkpointId` → `CHECKPOINT_INPUT_INVALID`。error/fact 无 bytes、无绝对路径、无数组。
- **稳定错误：** `CHECKPOINT_SNAPSHOT_NOT_FOUND` / `CHECKPOINT_SNAPSHOT_REVOKED` / `CHECKPOINT_PROTOCOL_INVALID` / `CHECKPOINT_INPUT_INVALID` / `CHECKPOINT_UNAVAILABLE`。本缝不发 `CHECKPOINT_REQUIRED`（仍由 13-004 映射）。
- **Mock / 消费方：** focused `FX-ITEM-16-038` + Rust `item_16_checkpoint_lookup`。真实消费者为后继 13-004 leftover；本页不改 `file_write.rs`。
- **版本：** `1`。返回集合 / cursor / 新 command / 改 001-K 四函数体 / `001-LOOKUP` / 标 13-004 ready 为 breaking。

### CTR-ITEM-16-044 Checkpoint module-local core（012）

`WO-ITEM-16-012` 把已验收 Domain/Application 收入 `checkpoint/core/{domain,application,index.ts}`。不改变 persist/get/Domain 行为、错误码、CAS/fingerprint；无 public export、无 ports/adapter 空壳、无旧路径 shim。Host Rust capture/inspect 不在本切片。

- **Surface：** source-internal `packages/sdk/src/checkpoint/core/index.ts`。既有文件改挂 `core/` 下同名路径。不是 package public。
- **输入 / 输出：** 既有函数/类型/错误保持；只改 specifier。core index 精选导出，不用 `export *`。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-16/p0 topology + 既有 focused suites。无真实 public/composition consumer。
- **版本：** topology revision `1`。恢复旧路径 shim、core 再 import Host/Admin/adapters、空 ports 壳为 breaking。

### CTR-ITEM-16-045 M3 before-mutation checkpoint source（16-013）

`WO-ITEM-16-013` 唯一拥有 `createM3CheckpointSourceV1`。factory 捕获 `store.get`/`commit` 与 owner。`prepare` 要求 `create.reason==="before_mutation"` 后委托 `persistCheckpointV1` `begin-capture`。`inspect` 原样 `getCheckpointV1`。handleDigest 唯一算法见 WO §4（tag `prologue-m3-before-mutation-checkpoint-v1\0` + 本地六键 limits）。不 capture_from_path、不 rewind、不写 composition。

- **Surface：** `packages/sdk/src/checkpoint/core/application/m3-checkpoint-source.ts#createM3CheckpointSourceV1`。types/digest 从 `checkpoint/core/index.ts` 具名导出。无 public/package/composition。
- **输入 / 输出：** factory `{schemaVersion,store,runtimeOwner}`。`prepare` `{schemaVersion,create,checkpointId}` → ok handle 或错误码。`inspect` 原样 get 结果。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID`、`CHECKPOINT_INVALID_TRANSITION`、`IDEMPOTENCY_CONFLICT`、`CHECKPOINT_STALE_REVISION`、`CHECKPOINT_NOT_FOUND`。factory throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。
- **Mock / 消费方：** focused `FX-ITEM-16-039`；Memory AtomicStore + 真实 persist/get。
- **版本：** `1`。改 handle 键、digest tag/preimage/branding/NUL、升 public/composition、Host capture 进入本页为 breaking。

## 完整 public / port signatures

```ts
type CheckpointState = "capturing" | "ready" | "failed";
type RewindState =
  | "prepared"
  | "awaiting_approval"
  | "dispatching"
  | "completed"
  | "failed"
  | "reconciliation_required";
type RewindFileState = "planned" | "started" | "committed" | "unknown" | "not_started";

interface CheckpointFacade {
  create(input: CreateCheckpointInput): Promise<CheckpointSnapshot>;
  get(ref: ExactRef<"checkpoint">): Promise<CheckpointSnapshot>;
  list(input: {
    sessionRef: ExactRef<"session">;
    rootRef?: ExactRef<"authorized-root">;
    cursor?: string;
    limit: number;
  }): Promise<{ items: readonly CheckpointSnapshot[]; nextCursor?: string }>;
  previewRewind(input: PreviewRewindInput): Promise<RewindProposal>;
  confirmRewind(input: {
    proposalRef: ExactRef<"rewind-proposal">; // leftover 钉闭集 { kind, id, revision }；kind==="rewind-proposal"；confirm 信封 P0 Domain validateConfirmRewindInputV1：闭集恰好 { proposalRef, expectedRevision, authorizationGrantRef, idempotencyKey }。禁止独立 { proposalRef }。禁止调用 PREVIEW/CREATE
    expectedRevision: number; // leftover 钉整数 1..2147483647 非 -0；字符串 "1" 非法。不要求等于 proposalRef.revision
    authorizationGrantRef: ExactRef<"authorization-grant">; // leftover 钉同形；kind==="authorization-grant"
    idempotencyKey: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate
    abortSignal?: AbortSignal; // 001-CONFIRM extra
  }): Promise<RewindReceipt>;
  getRewind(ref: ExactRef<"rewind">): Promise<RewindSnapshot>;
}

interface CheckpointManifestEntry {
  pathRef: OpaquePathRef;
  state: "present" | "absent";
  kind: "regular-file";
  byteLength: number;
  bytesHash: string;
  contentRef?: ExactRef<"result-resource">;
  renameFromRef?: OpaquePathRef;
  exclusions: readonly CheckpointExclusionCode[];
}

interface CheckpointRepositoryPort {
  beginCapture(input: CheckpointCaptureRecord): Promise<CheckpointSnapshot>;
  commitReady(input: CheckpointManifestCommit): Promise<CheckpointSnapshot>;
  markFailed(input: CheckpointFailureCommit): Promise<CheckpointSnapshot>;
  get(ref: ExactRef<"checkpoint">): Promise<CheckpointSnapshot | undefined>;
  list(input: CheckpointRepositoryQuery): Promise<CheckpointRepositoryPage>;
  claimRewind(input: RewindClaim): Promise<RewindSnapshot>;
  appendFileReceipt(input: RewindFileReceiptCommit): Promise<RewindSnapshot>;
}

interface CheckpointHostPort {
  inspect(input: {
    rootRef: ExactRef<"authorized-root">;
    pathRefs: readonly OpaquePathRef[];
  }): Promise<readonly HostFileInspection[]>;
  captureBytes(input: HostCaptureInput): AsyncIterable<Uint8Array>;
  acquireMutationLeases(input: {
    orderedPathRefs: readonly OpaquePathRef[];
    deadlineAt: string;
  }): Promise<MutationLeaseSet>;
  apply(input: HostRewindMutation): Promise<FileMutationReceipt | "unknown">;
  verify(input: HostFileVerification): Promise<HostFileInspection>;
}
```

### Item-owned DTO 闭包

```ts
type CheckpointExclusionCode =
  | "directory" | "symlink" | "hardlink-topology" | "socket"
  | "fifo" | "device" | "cross-root-rename" | "cross-volume-rename"
  | "file-too-large" | "metadata-not-captured" | "external-side-effect";

interface CheckpointSnapshot {
  schemaVersion: 1; // leftover 钉数字 1；snapshot 核心信封 P0 Domain validateCheckpointSnapshotCoreV1：闭集恰好 { schemaVersion, ref, sessionRef, operationRef, rootRef, revision }。禁止抽出 CREATE。禁止独立 { ref }。禁止 leftover 钉 state（001-B 是转移表）
  ref: ExactRef<"checkpoint">; // leftover 钉闭集 { kind, id, revision }；kind==="checkpoint"
  state: CheckpointState;
  revision: number; // leftover 钉整数 1..2147483647 非 -0；不要求等于 ref.revision
  sessionRef: ExactRef<"session">; // leftover 钉同形；kind==="session"
  operationRef: ExactRef<"operation">; // leftover 钉同形；kind==="operation"
  rootRef: ExactRef<"authorized-root">; // leftover 钉同形；kind==="authorized-root"
  parentCheckpointRef?: ExactRef<"checkpoint">; // leftover 钉闭集 { kind, id, revision }；kind==="checkpoint"；snapshot parent 信封 P0 Domain validateCheckpointSnapshotParentV1：闭集恰好 TIME 七键 + parentCheckpointRef。必须抽出 TIME 七键。禁止独立 { parentCheckpointRef }。禁止抽出 SNAP。缺 parentCheckpointRef 不得退回 TIME。禁止 leftover 钉 state。SKIP+parent 信封 P0 Domain validateCheckpointSnapshotLineV1：闭集恰好 SKIP 九键 + parentCheckpointRef。必须抽出 SKIP 九键。禁止独立 { parentCheckpointRef }。禁止抽出 PARENT/COVER/TIME。缺 parentCheckpointRef 不得退回 SKIP。禁止 leftover 钉数组 / state。COVER+parent 信封 P0 Domain validateCheckpointSnapshotJoinV1：闭集恰好 COVER 八键 + parentCheckpointRef。JOIN 抽出 COVER，不是 wrapping PARENT leftover-pin coveredCount。必须抽出 COVER 八键调用 validateCheckpointSnapshotCoverV1，不得把 parentCheckpointRef 喂给 COVER。禁止独立 { parentCheckpointRef }。禁止抽出 PARENT/SKIP/LINE/TIME。禁止 wrapping PARENT leftover-pin coveredCount。禁止 dual-required。缺 parentCheckpointRef 不得退回 COVER。excludedCount extra
  manifestFingerprint?: string;
  coveredCount: number; // leftover 钉整数 0..2147483647 非 -0（0 合法）；snapshot coveredCount 信封 P0 Domain validateCheckpointSnapshotCoverV1：闭集恰好 TIME 七键 + coveredCount。必须抽出 TIME 七键。禁止独立 { coveredCount }。禁止抽出 PARENT/SNAP。缺 coveredCount 不得退回 TIME。禁止 leftover 钉 excludedCount / state
  excludedCount: number; // leftover 钉整数 0..2147483647 非 -0（0 合法）；snapshot excludedCount 信封 P0 Domain validateCheckpointSnapshotSkipV1：闭集恰好 COVER 八键 + excludedCount。必须抽出 COVER 八键。禁止独立 { excludedCount }。禁止抽出 TIME/PARENT。缺 excludedCount 不得退回 COVER。禁止 leftover 钉数组 / state
  toolReceiptRefs: readonly ExactRef<"tool-receipt">[];
  effectRefs: readonly ExactRef<"effect">[];
  createdAt: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不解 Date / ISO。snapshot 时间信封 P0 Domain validateCheckpointSnapshotTimeV1：闭集恰好 SNAP 六键 + createdAt。必须抽出 SNAP 六键。禁止独立 { createdAt }。禁止调用 CREATE。禁止 leftover 钉 parentCheckpointRef
}

interface RewindProposalEntry {
  pathRef: OpaquePathRef;
  mutation: "create" | "update" | "delete" | "rename" | "unchanged" | "excluded";
  expectedCurrentFingerprint: string;
  targetFingerprint?: string;
  renameFromRef?: OpaquePathRef;
  exclusionCode?: CheckpointExclusionCode;
}

interface RewindProposal {
  schemaVersion: 1; // leftover 钉数字 1；proposal 核心信封 P0 Domain validateRewindProposalCoreV1：闭集恰好 { schemaVersion, ref, revision, sessionRef, targetCheckpointRef, expectedSessionRevision, expiresAt }。禁止抽出 PREVIEW。禁止独立 { ref }。禁止 leftover 钉 entries / proposalFingerprint
  ref: ExactRef<"rewind-proposal">; // leftover 钉闭集 { kind, id, revision }；kind==="rewind-proposal"
  revision: number; // leftover 钉整数 1..2147483647 非 -0；不要求等于 ref.revision
  sessionRef: ExactRef<"session">; // leftover 钉同形；kind==="session"
  targetCheckpointRef: ExactRef<"checkpoint">; // leftover 钉同形；kind==="checkpoint"
  expectedSessionRevision: number; // leftover 钉整数 1..2147483647 非 -0；不要求等于 sessionRef.revision
  entries: readonly RewindProposalEntry[];
  proposalFingerprint: string;
  expiresAt: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不解 Date / ISO
}

interface RewindFileReceipt {
  pathRef: OpaquePathRef;
  state: RewindFileState;
  mutationReceiptRef?: ExactRef<"file-mutation-receipt">;
  observedFingerprint?: string;
  errorCode?: string;
}

interface RewindSnapshot {
  schemaVersion: 1; // leftover 钉数字 1；snapshot 核心信封 P0 Domain validateRewindSnapshotCoreV1：闭集恰好 { schemaVersion, ref, revision, proposalRef, effectRef }。禁止抽出 PROPOSAL。禁止独立 { ref }。禁止 leftover 钉 state（rewind.ts 是转移表）
  ref: ExactRef<"rewind">; // leftover 钉闭集 { kind, id, revision }；kind==="rewind"
  revision: number; // leftover 钉整数 1..2147483647 非 -0；不要求等于 ref.revision
  state: RewindState;
  proposalRef: ExactRef<"rewind-proposal">; // leftover 钉同形；kind==="rewind-proposal"
  effectRef: ExactRef<"effect">; // leftover 钉同形；kind==="effect"
  fileReceipts: readonly RewindFileReceipt[];
  exclusionCodes: readonly CheckpointExclusionCode[];
}

interface RewindReceipt {
  rewind: RewindSnapshot;
  resultingCheckpointRef?: ExactRef<"checkpoint">;
  replayed: boolean;
}

interface CheckpointCaptureRecord {
  input: CreateCheckpointInput;
  ownerFingerprint: string;
  inputFingerprint: string;
}

interface CheckpointManifestCommit {
  checkpointRef: ExactRef<"checkpoint">;
  expectedRevision: number;
  entries: readonly CheckpointManifestEntry[];
  manifestFingerprint: string;
}

interface CheckpointFailureCommit {
  checkpointRef: ExactRef<"checkpoint">;
  expectedRevision: number;
  errorCode: string;
}

interface CheckpointRepositoryQuery {
  ownerFingerprint: string;
  sessionRef: ExactRef<"session">;
  rootRef?: ExactRef<"authorized-root">;
  cursor?: string;
  limit: number;
}
interface CheckpointRepositoryPage { items: readonly CheckpointSnapshot[]; nextCursor?: string; }

interface RewindClaim {
  proposalRef: ExactRef<"rewind-proposal">; // leftover 钉闭集 { kind, id, revision }；kind==="rewind-proposal"；与 confirmRewind 四必填键同形
  expectedRevision: number; // leftover 钉整数 1..2147483647 非 -0
  authorizationGrantRef: ExactRef<"authorization-grant">; // leftover 钉同形；kind==="authorization-grant"
  idempotencyKey: string; // leftover 钉 identity UTF-8 1..256
}
interface RewindFileReceiptCommit {
  rewindRef: ExactRef<"rewind">;
  expectedRevision: number;
  receipt: RewindFileReceipt;
}

interface HostFileInspection {
  pathRef: OpaquePathRef;
  kind: "regular-file" | "directory" | "symlink" | "hardlink" | "socket" | "fifo" | "device";
  exists: boolean;
  byteLength?: number;
  bytesHash?: string;
  volumeFingerprint: string;
}
interface HostCaptureInput {
  rootRef: ExactRef<"authorized-root">;
  pathRef: OpaquePathRef;
  expectedBytesHash?: string;
  maxBytes: 16777216;
}
interface MutationLeaseSet {
  leaseRef: ExactRef<"mutation-lease-set">;
  orderedPathRefs: readonly OpaquePathRef[];
  fence: number;
  expiresAt: string;
}
interface HostRewindMutation {
  rewindRef: ExactRef<"rewind">;
  pathRef: OpaquePathRef;
  mutation: "create" | "update" | "delete" | "rename";
  targetContentRef?: ExactRef<"result-resource">;
  targetBytesHash?: string;
  expectedCurrentFingerprint: string;
  leaseRef: ExactRef<"mutation-lease-set">;
  fence: number;
}
interface FileMutationReceipt {
  ref: ExactRef<"file-mutation-receipt">;
  pathRef: OpaquePathRef;
  beforeFingerprint: string;
  afterFingerprint: string;
  committedAt: string;
}
```

`ExactRef`、`OpaquePathRef`、`AbortSignal` 为前置 Contract 类型；ITEM-16 不重定义其编码。时间为 RFC 3339 UTC，hash/fingerprint 使用公共 canonical digest contract。

Public methods 无 owner/app/principal override，无绝对路径/blob read。所有 ExactRef kind 使用 lower-kebab。

## mandatory checkpoint、状态与恢复不变量

- ITEM-13 的每个 P0 file mutation commit 必须携带 ready `ExactRef<"checkpoint">` 与对应 manifest entry；缺失返回 `CHECKPOINT_REQUIRED`，Host write count=0。before checkpoint capture 失败时禁止降级为“不可 rewind 但继续写”。Host 侧证明是 `CTR-ITEM-16-042` inspect/`assert_ready`（按 `snapshot_id`）加上 `CTR-ITEM-16-043` crate-internal unique point lookup（按 `checkpointRef.id`）。Domain `kind="checkpoint"` 不是 Host inspect 键。process restart 后 Host 行不恢复，13-004 必须 fail-closed。
- `capturing → ready | failed`；ready/failed 均 immutable。Rewind 主路径 `prepared → awaiting_approval → dispatching → completed|failed|reconciliation_required`；approval 前可 cancelled 只作为 Operation terminal，不发布 RewindSnapshot 新状态。
- Rewind 使用 canonical Effect class `mutating_local`；grant/fence/receipt 由 ITEM-10 持有。`dispatching` 文件 unknown 时 Effect=`reconciliation-required`，不自动重放。
- all-preflight 获取全部 lease、复验全部 fingerprint/支持矩阵后才执行第一写。dispatch 后不存在跨文件 rollback；已 committed 保留，unknown 对账，not_started 可在仍持有效 fingerprint/lease 时显式 resume。

扩展稳定错误：

| code | category | retryable | recovery |
|---|---|---:|---|
| `CHECKPOINT_REQUIRED` | policy | true | resume |
| `CHECKPOINT_FILE_TOO_LARGE` | validation | false | none |
| `CHECKPOINT_EXCLUSION_REQUIRED` | validation | false | none |
| `REWIND_PREFLIGHT_FAILED` | conflict | true | resume |
| `REWIND_LEASE_CONFLICT` | conflict | true | retry |
| `REWIND_LEASE_LOST` | conflict | true | resume |
| `REWIND_BATCH_PARTIAL` | reconciliation | false | reconcile |
| `IDEMPOTENCY_CONFLICT` | conflict | false | none |

错误/event 仅含 exact/opaque refs、hash、count、state、exclusion code。

manifest schema、hash algorithm、16 MiB ceiling、support matrix、lease ordering、proposal/receipt schema 独立版本化。改变 mandatory checkpoint、文件支持、preflight-before-write、conflict fail policy 或 partial recovery 属 breaking/security review。
