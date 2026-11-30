# 记忆单表 MemoryRecord（113-7 `PS-11` / `OM-M06`，含 `OM-M09` 收尾）

## A. 必须改

- 改名：`MemoryEntry` → `MemoryRecord`（所有返回记忆条目的入口：`write` / `get` / `getMany` / `list` / `listScopes` / `update` / `setMeta` / `disable` / `resume` / `renew` / `restore` / `remove`、`page().items`、`RecallHit.entry` 等）。新增必有字段 `status: MemoryStatus`。
- 新增类型 `MemoryStatus = "candidate" | "active" | "disabled"`。
- 删除导出：`ScopedCandidate`、`StoredCandidate`、`CandidateRowStore`。候选就是 `status: "candidate"` 的 `MemoryRecord`。
- 候选引用种类改为 `ExactRef<"memory">`（原 `ExactRef<"memory-candidate">` 不再存在）。`accept` / `promote` 返回的就是**同一个** ref，版本 +1、`status: "active"`；`MemoryFormationItem.candidate.ref`、`MemoryPromotionIdentity.candidate.ref`、`MemoryRecoveryInput.ref`、`MemoryAuthorizationRequest.refs`、`MemoryAccessTarget.ref` 同理只剩 `"memory"`。
- `MemoryRecord` 去掉 `paused` 字段；停用只有 `disabled: { reason, atMs }`，在 `status === "disabled"` 时出现。`MemoryStore.pause` 删除，改用 `disable`（同签名）；`MemoryManagementFilter.states` 取值改为 `MemoryStatus[]`；批量 `mutation.kind: "pause"` 删除。
- `MemoryRevision`：`paused` 删除，新增 `status`。
- `ExportedMemoryState`：`status: "paused"` 删除，只剩 `"active"` 与 `"disabled"`（含 `"paused"` 的包整包按非法项拒绝，不做映射）。
- `CandidateBox` 收窄：删除 `hydrate`、`discard`、`expire`、`purge`。
  - 读回候选：`memory.hydrate(scopes)`（同一张表，一次读回候选与正式记忆）。
  - 放弃 / 过期关闭候选：`memory.remove(ref, { expectedVersion, operationId })`（墓碑，无正文）；永久清除：`memory.purge(ref, …)`。
- `CandidateBox.get` / `list` 只返回仍待定的候选；接受后改用 `memory.get(ref)`（同一 ref）。旧的 `ScopedCandidate.state` / `settledAtMs` / `entry` 关联字段没有了。
- `CandidateBox.propose` 返回 `MemoryRecord`（`status: "candidate"`, `version: 1`）；`accept` / `promote` / `settleInto` 返回 `MemoryRecord`。
- 删除预览与恢复检视：`MemoryScopeScanInput.kind`、`MemorySessionPurgePreviewInput.kind` 删除（一个 registry 一次列出全部）；`MemoryPurgePreviewItem` 去掉 `kind`，`state` 取值改为 `"candidate" | "active" | "disabled" | "tombstoned"`，`sources` 改为只在有持久来源身份时出现（原 `null` 不再出现）。
- `MemoryAccessTarget`：`paused?` / `disabled?` 布尔删除，改为 `status: MemoryStatus`。
- 存储 kind：`memory-candidates` 删除，候选与正式记忆都在 `memories`。旧格式的行（缺 `status` 的行、旧候选 registry）不迁移：开发 Home 重建（0.1.0-rc 前的数据不读）。

## B. 行为变了

1. **一条记录一个写主人。** 候选与正式记忆共用同一缓存、同一写队列、同一 Host CAS；同一 Runtime 内候选写与正式写串行。
2. **`candidate → active` 是同一记录上的一次 CAS。** `accept`（人）与 `promote`（App 策略 `decide` 返回 `"promote"` 后）各提交一次；没有跨表的预占、补交关联或决定封存。回执丢失时同 `operationId` 重试只确认原提交；另一操作在提交后再来得到 `MEMORY_NOT_ACCEPTED`（不再待定）；跨 Runtime 两个决定同时提交时后到的得到 `STORAGE_CONFLICT`，不会覆盖。
3. **底线 #5 不变且更直接。** 模型 / 提炼器只能 `propose`（产生 `candidate`）；`accept` / `promote` 只允许管理用途。`update` / `setMeta` / `disable` / `resume` / `restore` / `renew` 对候选一律 `MEMORY_NOT_ACCEPTED`——只有批准或删除能改变候选。
4. **`settleInto`** 把候选的修改与批准者一次写进目标记录（目标版本 +1），然后在同一次决定下把候选记成无正文墓碑（消费）。消费回执丢失时同操作重试只确认，不再改目标版本。目标已改版本时 `STORAGE_CONFLICT`，候选保持待定。
5. **`memory.get` / `getMany` / `list` / `listScopes` / `recall` / `previewScope` / `page`（默认）不返回候选**；`page({ filter: { states: ["candidate"] } })` 可以按页列候选。
6. **候选期限照旧**：已到期的候选不能被接受或晋升（`MEMORY_CANDIDATE_EXPIRED`，权限拒绝先于期限披露）；已提交的批准到期后同操作重试只确认。
7. **提议重放仍复核来源**：带来源的候选在同 `operationId` 重放时若来源已撤回 / 被遗忘 / 未装配 Port，照实拒绝。
8. **删除预览与恢复检视**一次列出同一范围或同一 Session 的全部原件（候选与正式记忆），不再分两次按 `kind` 查。
9. **停用只有一种。** 原 `paused` 与 `disabled` 合为 `disabled`；对已停用的再 `disable` 只替换原因；`resume` 恢复为 `active`。`remove` 后墓碑保留原 `status`。
10. 删除的旧读兼容：读出时把旧 `cancelled` 候选当 `discarded`、忽略正式行上 `cancelCandidate` 操作的两处映射已删除（单表里没有这两种状态）。

## C. 新增

- `MemoryStatus` 类型与 `MemoryRecord.status`。
- `MemoryRecord.sources` / `replacement` / `suggestedBasis`（候选提议时写入；批准后 `sources` 作为来源保留）。

## D. 注意事项

- `expectedVersion` / `operationId` 仍然必填、`disable` 原因仍然必填（`OM-M06` 里「改可选」一项未做，见报告）。
- 旧本机数据不迁移：缺 `status` 的行在整范围读取中按坏行跳过、点名读取报错。
