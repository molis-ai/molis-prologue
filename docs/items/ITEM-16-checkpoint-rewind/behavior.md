# ITEM-16 Checkpoint 与 Rewind 行为

`WO-ITEM-16-001-A` 已验收 P0 file-support 分类。Host inspect/assert_ready 产品缝归 parent `CTR-ITEM-16-042`。rewind / list / 16-003 / ITEM-13 mutation 仍归后继 WO。

`WO-ITEM-16-001-B` 已验收 Checkpoint 三态。rewind apply / Host 仍归后继。

`WO-ITEM-16-001-C` 已验收 Rewind 六态。Host / per-file / ITEM-10 仍归后继。

`WO-ITEM-16-001-D` 已验收 Domain create `reason`：`before_mutation|after_batch|manual`。未知字面为 `CHECKPOINT_INPUT_INVALID`。Host / rewind 仍归 001 整页。

`WO-ITEM-16-001-E` 已验收：checkpoint record persist。不 Host。不 rewind。不得把 001 整页标 ready。

`WO-ITEM-16-001-F` 已验收：rewind record persist。不 Host。不 per-file。不得把 001 整页标 ready。

`WO-ITEM-16-001-G` 已验收：checkpoint exact-ref get。不 list。不 Host。不得把 001 整页标 ready。

`WO-ITEM-16-001-H` 已验收：rewind exact-ref get。不 list。不 Host。不得把 001 整页标 ready。

`WO-ITEM-16-001-I` 已验收：checkpoint session/operation 索引 persist。不 list。不 Host。不得把 001 整页标 ready。

`WO-ITEM-16-001-J` 已验收：rewind session/target 索引 persist。不 list。不 Host。不得把 001 整页标 ready。

`WO-ITEM-16-001-K` 已实现 Host-private snapshot 表：注入 bytes，不读盘，不领写 command，不 list。restart 清空。crate 图 / `HostState.checkpoints` 归 parent `CTR-ITEM-16-042`。不得把 13-004 / 12-005 标 ready。

`WO-ITEM-16-001-CREATE` 已验收 create 输入信封：闭集 `{ sessionRef, operationRef, rootRef, reason, expectedSessionRevision, idempotencyKey }`。必须抽出 `{ reason }` 调用 001-D。不得把 refs / revision / key 喂给 001-D。001-D 合法 `{ reason }` 缺五键为 `CHECKPOINT_INPUT_INVALID`。三枚 ExactRef leftover。`expectedSessionRevision` leftover 钉正整数非 `-0`。`idempotencyKey` leftover 钉 identity。`targetRefs` extra。不解 persist / Host / digest。不调用 001-E～K。不发明 `CHECKPOINT_CREATE_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-16-018`。

`WO-ITEM-16-001-PREVIEW` 已验收 rewind preview 输入信封：闭集 `{ sessionRef, targetCheckpointRef, expectedSessionRevision, conflictPolicy, idempotencyKey }`。两枚 ExactRef leftover。`expectedSessionRevision` leftover 钉正整数非 `-0`。`conflictPolicy` leftover 钉字面 `"fail"`。`idempotencyKey` leftover 钉 identity。CREATE 合法六键对本刀非法。本刀合法五键对 CREATE 非法。不解 persist / Host / digest。不调用 CREATE / 001-D。不发明 `REWIND_PREVIEW_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-16-019`。

`WO-ITEM-16-001-CONFIRM` 已验收 rewind confirm 输入信封：闭集 `{ proposalRef, expectedRevision, authorizationGrantRef, idempotencyKey }`。两枚 ExactRef leftover。`expectedRevision` leftover 钉正整数非 `-0`。`idempotencyKey` leftover 钉 identity。`abortSignal` extra。PREVIEW 合法五键对本刀非法。本刀合法四键对 PREVIEW 非法。不解 persist / Host / digest。不调用 PREVIEW / CREATE。不发明 `REWIND_CONFIRM_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-16-020`。

`WO-ITEM-16-001-SNAP` 已验收 Checkpoint snapshot 核心信封：闭集 `{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision }`。`schemaVersion` leftover 钉数字 `1`。四枚 ExactRef leftover。`revision` leftover 钉正整数非 `-0`。`state` / `createdAt` extra。CREATE 合法六键对本刀非法。本刀合法六键对 CREATE 非法。不解 persist / Host / digest。不调用 CREATE / 001-D / PREVIEW / CONFIRM。不发明 `CHECKPOINT_SNAPSHOT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-16-021`。

`WO-ITEM-16-001-TIME` 已验收 Checkpoint snapshot createdAt 信封：闭集 SNAP 六键 + `createdAt`。必须抽出 SNAP 六键。`createdAt` leftover 钉 identity。`parentCheckpointRef` / `state` extra。SNAP 合法六键对本刀非法。本刀合法七键对 SNAP 非法。缺 `createdAt` 不得退回 SNAP。不解 Date / persist / Host。不调用 CREATE / 001-D / PREVIEW / CONFIRM。不发明 `CHECKPOINT_TIME_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-16-022`。

`WO-ITEM-16-001-PARENT` 已验收 Checkpoint snapshot parentCheckpointRef 信封：闭集 TIME 七键 + `parentCheckpointRef`。必须抽出 TIME 七键。`parentCheckpointRef` leftover 钉 ExactRef `"checkpoint"`。`state` extra。TIME 合法七键对本刀非法。本刀合法八键对 TIME 非法。缺 `parentCheckpointRef` 不得退回 TIME。不解 Date / persist / Host / state 转移。不调用 SNAP / CREATE。不发明 `CHECKPOINT_PARENT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-16-023`。

`WO-ITEM-16-001-PROPOSAL` 已验收 Rewind proposal 核心信封：闭集 `{ schemaVersion, ref, revision, sessionRef, targetCheckpointRef, expectedSessionRevision, expiresAt }`。`schemaVersion` leftover 钉数字 `1`。三枚 ExactRef leftover。两枚正整数 leftover。`expiresAt` leftover 钉 identity。`entries` / `proposalFingerprint` extra。PREVIEW 合法五键对本刀非法。本刀合法七键对 PREVIEW 非法。不解 persist / Host / digest / Date。不调用 PREVIEW / CONFIRM / CREATE。不发明 `REWIND_PROPOSAL_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-16-024`。

`WO-ITEM-16-001-TRACE` 已验收 Rewind snapshot 核心信封：闭集 `{ schemaVersion, ref, revision, proposalRef, effectRef }`。`schemaVersion` leftover 钉数字 `1`。三枚 ExactRef leftover。`revision` leftover 钉正整数非 `-0`。`state` / `fileReceipts` extra。PROPOSAL 合法七键对本刀非法。本刀合法五键对 PROPOSAL 非法。不解 persist / Host / digest / Date / 转移表。不调用 PROPOSAL / PREVIEW / CONFIRM。不发明 `REWIND_SNAPSHOT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-16-025`。

`WO-ITEM-16-001-COVER` 已验收 Checkpoint snapshot coveredCount 信封：闭集 TIME 七键 + `coveredCount`。必须抽出 TIME 七键。`coveredCount` leftover 钉整数 `0..2147483647` 非 `-0`（`0` 合法）。`parentCheckpointRef` extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 领取。extra-parent 仍为本刀 extra。`excludedCount` leftover 已由 001-SKIP 领取。TIME 合法七键对本刀非法。本刀合法八键对 TIME 非法。缺 `coveredCount` 不得退回 TIME。不解 Date / persist / Host。不调用 PARENT / SNAP / CREATE。不发明 `CHECKPOINT_COVER_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-16-026`。

`WO-ITEM-16-001-SKIP` 已验收 Checkpoint snapshot excludedCount 信封：闭集 COVER 八键 + `excludedCount`。必须抽出 COVER 八键。`excludedCount` leftover 钉整数 `0..2147483647` 非 `-0`（`0` 合法）。`parentCheckpointRef` leftover 已由 001-LINE 领取。COVER 合法八键对本刀非法。本刀合法九键对 COVER 非法。缺 `excludedCount` 不得退回 COVER。不解 Date / persist / Host。不调用 TIME / PARENT / SNAP / CREATE。不发明 `CHECKPOINT_SKIP_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-16-027`。

`WO-ITEM-16-001-LINE` 已验收 Checkpoint snapshot SKIP+parentCheckpointRef 信封：闭集 SKIP 九键 + `parentCheckpointRef`。必须抽出 SKIP 九键。`parentCheckpointRef` leftover 钉 ExactRef `"checkpoint"`。`toolReceiptRefs` extra。SKIP 合法九键对本刀非法。本刀合法十键对 SKIP 非法。PARENT 合法八键对本刀非法。缺 `parentCheckpointRef` 不得退回 SKIP。不解 Date / persist / Host。不调用 PARENT / COVER / TIME / SNAP / CREATE。不发明 `CHECKPOINT_LINE_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-16-028`。

`WO-ITEM-16-001-JOIN` 冻结 Checkpoint snapshot COVER+parentCheckpointRef 信封：闭集 COVER 八键 + `parentCheckpointRef`。必须抽出 COVER 八键调用 `validateCheckpointSnapshotCoverV1`。不得把 `parentCheckpointRef` 喂给 COVER。COVER 合法八键缺 `parentCheckpointRef` 为 `CHECKPOINT_INPUT_INVALID`。本刀合法九键对 COVER 非法。PARENT 合法八键对本刀非法。LINE 合法十键对本刀非法。SKIP 合法九键对本刀非法。`parentCheckpointRef` leftover 钉 ExactRef `"checkpoint"`。PARENT 已 leftover 钉 TIME+parentCheckpointRef 兄弟信封；JOIN 是 COVER 八键 + parentCheckpointRef。`excludedCount` extra。缺 `parentCheckpointRef` 不得退回 COVER。不解 Date / persist / Host。不调用 PARENT / SKIP / LINE / TIME / SNAP / CREATE / PREVIEW / CONFIRM / TRACE / kernel `validateExactRef`。不发明 `CHECKPOINT_JOIN_INVALID` / `CHECKPOINT_PARENT_INVALID` / `CHECKPOINT_COVER_INVALID`。禁止 wrapping PARENT leftover-pin coveredCount。禁止 dual-required。不得 leftover 钉 toolReceiptRefs/effectRefs 数组 / state 转移表 / hashes / persist / Host / Date / excludedCount。不得把 001 整页标 ready。fixture `FX-ITEM-16-029`。

`WO-ITEM-16-001-CAPTURE` 已实现 Host-internal disk capture：闭集七键 + attested grant → 同一函数内 `assert_path`（Existing / Read）→ no-follow 读盘 → 001-K `apply`（磁盘计算 `bytesHash` / `logicalSize`）。无新 Tauri command。不调 `SandboxLeaseState.assert_active`。不改 `files.rs` / 42/13。`lib.rs` `mod checkpoint_capture` 归 parent 16-042。001-K 对不存在 path 的注入仍成功；本刀对缺文件失败。capture 后原文件 bytes 不变。不得把 13-004 / 12-005 标 ready。fixture `FX-ITEM-16-030`。

`WO-ITEM-16-001-SHOT` 冻结 Domain 九键 Host inspect 信封：`schemaVersion=1` + `snapshotVersion="checkpoint-snapshot-v1"` + `ref.kind="checkpoint-snapshot"`。不是 SNAP，不是 CAPTURE。不得把 16-001 / 13-004 整页标 ready。fixture `FX-ITEM-16-031`。

`WO-ITEM-16-001-FACT` 冻结 Domain 四键 `assert_ready` 信封：`status` 仅 `ready`。SHOT 九键对本刀非法。不得把 16-001 / 13-004 整页标 ready。fixture `FX-ITEM-16-032`。

`WO-ITEM-16-001-DRAW` leftover-pin Domain 七键 CAPTURE 输入信封：`validateCheckpointCaptureInputV1` 只编译 `{schemaVersion, checkpointId, rootRef, pathRef, relativeSegments, targetFingerprint, idempotencyKey}`。GATE 十键 / TREAD 九键 / SHOT 九键对本刀非法。不是 CAPTURE wrap，不是 leftover 钉 `state`。不得把 16-001 / 13-004 整页标 ready。不是 `checkpointRef` ready。fixture `FX-ITEM-16-033`。

`WO-ITEM-16-001-PACK` leftover-pin Domain 七键 001-K apply 输入信封：`validateCheckpointApplyInputV1` 只编译 `{schemaVersion, checkpointId, rootRef, pathRef, bytesHash, logicalSize, idempotencyKey}`。`logicalSize` 为 `0..16777216`。DRAW 七键 / SHOT 九键对本刀非法。不是 001-K wrap，不是 leftover 钉 `state`。不得把 16-001 / 13-004 整页标 ready。不是 `checkpointRef` ready。fixture `FX-ITEM-16-034`。

`WO-ITEM-16-001-REEF` leftover-pin Domain 三键 001-K revoke 输入信封：`validateCheckpointRevokeInputV1` 只编译 `{schemaVersion, ref, idempotencyKey}`。`ref.kind` 仅 `checkpoint-snapshot`，id 以 `snapshot:` 开头，`revision` 仅 `1`。`idempotencyKey` 为 owner_part。FURL 三键 / SEEK 两键 / SHOT 九键对本刀非法。不是 001-K wrap，不是 leftover 钉 `state`。不得把 16-001 / 13-004 整页标 ready。不是 `checkpointRef` ready。fixture `FX-ITEM-16-035`。

`WO-ITEM-16-001-PEER` leftover-pin Domain 两键 001-K inspect 输入信封：`validateCheckpointInspectInputV1` 只编译 `{schemaVersion, ref}`。`ref.kind` 仅 `checkpoint-snapshot`，id 以 `snapshot:` 开头，`revision` 仅 `1`。REEF 三键 / SEEK 两键 / SHOT 九键对本刀非法。不是 001-K wrap，不是 SHOT wrap，不是 leftover 钉 `state`。不得把 16-001 / 13-004 整页标 ready。不是 `checkpointRef` ready。fixture `FX-ITEM-16-036`。

`WO-ITEM-16-001` parent 冻结 Host inspect/assert_ready 产品缝：`HostState.checkpoints` + handshake bind；CAPTURE 后 `inspect` 九键 `status=ready`，`assert_ready` 四键 `status=ready`。Domain `kind="checkpoint"` 不是 inspect 键。process-private；restart 后 `CHECKPOINT_SNAPSHOT_NOT_FOUND`。无新 command。不是 rewind / list / 16-003 durable / public facade。leftover remaining unique 见 `CTR-ITEM-16-043` / `BEH-ITEM-16-016`。不得把 13-004 / 12-005 / 16-003 标 ready。fixture `FX-ITEM-16-037`。

## BEH-ITEM-16-001 Happy path：回到中间点

Given 同一 Session 对文件完成两次已记录编辑并各有 checkpoint，When preview/confirm 回到中间 checkpoint，Then磁盘内容与中间 fingerprint 一致，产生逐文件 receipt 和新的当前 checkpoint。

## BEH-ITEM-16-002 Validation 与 deny

Given checkpoint 属于其他 owner/Session、proposal stale、文件不受支持或存在外部修改，Then rewind 执行前拒绝。Given Policy/approval deny，Then文件写入次数为零。

## BEH-ITEM-16-003 Cancel 与 timeout

Given proposal 等待确认时取消，Then proposal 不可消费且不修改文件。Given多文件 rewind 执行中 timeout，Then停止尚未开始项；已 started 项按 receipt 分类，Operation 可能进入 reconcile。

## BEH-ITEM-16-004 Idempotency

Given同一 checkpoint create 或 rewind confirm 已完成，When重复相同 idempotencyKey，Then返回原 snapshot/receipt，不创建重复 checkpoint或重复写文件。同 key 不同目标返回冲突。

## BEH-ITEM-16-005 Crash 与 recovery

Given crash 在单文件 atomic replace 前，Then旧内容保持。Given replace 后无 receipt，Then通过 fingerprint/journal 对账；无法证明则该项 unknown 且整个 rewind reconciliation_required。已 committed 文件不重写。

## BEH-ITEM-16-006 Concurrency

Given同一路径上正常 mutation 与 rewind 并发，Then共享 ITEM-13 mutation queue；后执行者必须复验 fingerprint。两个 Session 的 rewind 不因 Session 隔离而绕过物理 path 锁。

## BEH-ITEM-16-007 Redaction

Given manifest 含敏感文件名/正文，When list、preview、event、error/audit，Then只出现 opaque refs、分类、计数、fingerprint 与安全摘要；blob 不进入 JS 日志。

## BEH-ITEM-16-008 Unsupported 与外部副作用

Given checkpoint 范围含 symlink、超限 binary 或已发网络请求，Then preview 明确列为 excluded/unsupported。完成 rewind 后 receipt 仍声明网络/命令未回滚。

## BEH-ITEM-16-009 Artifact 对齐

Given P1 Artifact revert 与 file rewind 同时请求，Then两者各自产生 receipt并通过关联 ref 展示；任何一方失败都不得宣称跨域原子回滚。

## BEH-ITEM-16-010 Supported matrix / all-preflight-before-write

Given regular text/binary/empty files within 16 MiB plus create/delete/same-root rename，When checkpoint→multi-file mutate→rewind，Then bytes/existence/name lineage 回到目标 fingerprint，metadata exclusions 明示。Given其中任一 path 是 symlink/device/directory/oversize/cross-root rename 或 fingerprint stale，Then获取/验证阶段失败且整个 batch 写入为零。Given第三个文件 dispatch 后 crash，Then前两项按 committed receipt保留、第三项对账、后续未开始，绝不宣称全批原子回滚。

## BEH-ITEM-16-011 Mandatory before checkpoint

Given ITEM-13 收到任一 P0 create/update/delete/same-root rename，When ready before-checkpoint ref/manifest entry 缺失、capture failed 或内容不覆盖该 path，Then返回 CHECKPOINT_REQUIRED/CHECKPOINT_INCOMPLETE 且 Host file write=0。不得把 mutation 降级为“成功但不可 rewind”。重复 mutation 只可复用指纹完全相同且仍 ready 的 checkpoint receipt。

## BEH-ITEM-16-012 Partial dispatch 与显式恢复

Given all-preflight 已通过且前两项 committed、第三项 started unknown、其余 not_started，When cancel/crash/restart，Then前两项不回滚，第三项只对账并令整体 reconciliation_required，其余不自动执行。用户显式 resume 时只允许 not_started 且 fingerprint/lease 仍有效；任一变化重新 preview/approval。

## BEH-ITEM-16-013 Runtime/Mock/consumer parity

Given 同一 manifest、fingerprint、preflight、crash schedule fixture 进入 Runtime 与 Mock，When capture/preview/confirm/recovery 执行，Then状态、排序、支持矩阵、稳定错误与逐文件 receipt 相同；Mock capability manifest 必须明确不证明真实 FS atomicity、symlink/权限位、加密 durability。Given consumer 仅使用 public facade，Then只能获得 opaque refs、安全计数/exclusions 与 receipts，不能读 blob、裸路径或伪造 mutation receipt。

## BEH-ITEM-16-014 From-middle / replay / retry identity

Given Session read-only replay 选择中间 canonical event 对应的 ready checkpoint，When preview/confirm restore，Then生成新 Rewind Operation、逐文件 receipts 与新 checkpoint lineage；历史 event、旧 Operation/Turn/Attempt 永不改写。Given restore 后 retry，Then必须经 ITEM-04/08 新 retry/Turn linkage，不能跨轮复用旧 grant/idempotency key；event gap/partial replay 时 confirm 写入为零。

## BEH-ITEM-16-015 Host checkpointRef 查找缝

Given 同一 Host process 内 CAPTURE 已把 regular file 读进 `HostState.checkpoints`，When 同一 attested authority 调用 `inspect`（PEER 两键）再 `assert_ready`（binding 的 `checkpointId` = 未来 13-004 `checkpointRef.id`），Then inspect 为 SHOT 九键 `status=ready` 且无 bytes，assert_ready 为 FACT 四键 `status=ready`。该 fact 不授权写盘。

Given 缺行、revoked、`restart()` / 新 `HostState` / 进程退出、authority mismatch、binding 的 `checkpointId` 或 hash 不符、或 inspect `ref.kind="checkpoint"`，Then 返回稳定 `CHECKPOINT_*`（`NOT_FOUND` / `REVOKED` / `AUTHORITY_INVALID` / `ASSERT_MISMATCH` / `INPUT_INVALID`），不得把写盘当成功。13-004 必须 fail-closed（write=0）。旧 snapshot 永不从 durable 自动恢复；16-003 仍开。

## BEH-ITEM-16-016 leftover checkpointId unique point lookup

Given 同一 Host process 内 CAPTURE 已把 regular file 读进 `HostState.checkpoints` 且该 `checkpointId` 恰好一行 `status=ready`，When 同一 attested authority 调用 `lookup_ready_by_checkpoint_id(checkpointId)`，Then 返回 FACT 四键 `status=ready`，无 bytes、无数组。该 fact 不授权写盘。

Given 未 CAPTURE、`restart()` 后、或其它 authority 的同行，When lookup 同一 `checkpointId`，Then `CHECKPOINT_SNAPSHOT_NOT_FOUND`。

Given 该 `checkpointId` 仅有 revoked 行，When lookup，Then `CHECKPOINT_SNAPSHOT_REVOKED`。

Given 同一 authority + 同一 `checkpointId` 有多于一行 ready，When lookup，Then `CHECKPOINT_PROTOCOL_INVALID` 且不返回集合。

Given `checkpointId` 为空或含 NUL，When lookup，Then `CHECKPOINT_INPUT_INVALID`。inspect 收到 `kind="checkpoint"` 仍 `CHECKPOINT_INPUT_INVALID`。禁止 list/cursor。13-004 commit 不在本行为。

## BEH-ITEM-16-017 — M3 before-mutation checkpoint source

`prepare` 只在 `reason==="before_mutation"` 时落盘 capturing 行并签发 handle；manual/after_batch persist=0。same key replay 不新增 revision。`inspect` 原样 get，commit=0。extra-key / 非法 create → `CHECKPOINT_INPUT_INVALID`。absent inspect → `CHECKPOINT_NOT_FOUND`。不把 Host process-private snapshot 当 durable proof。不 rewind、不 ITEM-13 write。
