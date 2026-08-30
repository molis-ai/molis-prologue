# ITEM-23 Artifact / Intake 行为

## 状态约束

Artifact publication 为 `draft → published → archived`，只能由明确 mutation 产生新 revision；Candidate 为 `proposed → promoted | rejected`；MutationIntent 为 `prepared → confirmed | expired | superseded`。没有隐式 confirm。ContextSource revision/binding 状态归 ITEM-32。

`WO-ITEM-23-001-C` 已验收 Domain `publication`：`draft|published|archived`。未知字面为 `ARTIFACT_SCHEMA_INVALID`。转移表 / persist 仍归 001-A / 003。

`WO-ITEM-23-001-CORE` 只证明 snapshot 核心信封：必须调用 001-C。`typeRef` leftover 钉 ExactRef。`title` leftover 钉 identity。`fields` extra。不 persist。不得把 001-A 整页标 ready。fixture `FX-ITEM-23-015`。

`WO-ITEM-23-001-REF` 只证明 snapshot ref 信封：闭集 `{ typeRef, title, publication, ref }`。必须调用 CORE。`ref` leftover 钉 ExactRef `"artifact"`。`fields` / `contentRef` extra。不 persist。不得把 001-A 整页标 ready。fixture `FX-ITEM-23-016`。

`WO-ITEM-23-001-OWNER` 只证明 snapshot owner 信封：闭集 `{ typeRef, title, publication, ref, owner }`。必须抽出 REF 四键。不得把 owner 喂给 REF。REF 合法四键缺 owner 为 `ARTIFACT_SCHEMA_INVALID`。`owner` leftover 钉 identity。`fields` / `contentRef` extra。不 persist。不得把 001-A 整页标 ready。fixture `FX-ITEM-23-017`。

`WO-ITEM-23-001-INTENT` 已验收 mutation intent 核心信封：闭集 `{ ref, artifactRef, expectedRevision }`。`ref` leftover 钉 ExactRef `"artifact-mutation-intent"`。`artifactRef` leftover 钉 ExactRef `"artifact"`。`expectedRevision` leftover 钉 identity string。`mutationHash` / `previewRef` / `expiresAt` extra。不解 digest / persist。不调用 OWNER。不发明 `ARTIFACT_INTENT_INVALID`。不得把 001-A 整页标 ready。fixture `FX-ITEM-23-018`。

`WO-ITEM-23-001-POLICY` 已验收 mutation intent policyRevision 信封：闭集 `{ ref, artifactRef, expectedRevision, policyRevision }`。必须抽出 INTENT 三键。不得把 policyRevision 喂给 INTENT。`policyRevision` leftover 钉 identity string。`mutationHash` / `expiresAt` extra。`previewRef` extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 验收。extra-preview 仍为本刀 extra。不解 digest / persist。不调用 OWNER。不发明 `ARTIFACT_POLICY_INVALID`。不得把 001-A 整页标 ready。fixture `FX-ITEM-23-019`。

`WO-ITEM-23-001-STAMP` 已验收 snapshot 时间戳信封：闭集 `{ typeRef, title, publication, ref, owner, createdAt, updatedAt }`。必须抽出 OWNER 五键。`createdAt` / `updatedAt` leftover 钉 identity。`fields` / `contentRef` extra。不解 Date / persist。不调用 REF / CORE。不发明 `ARTIFACT_STAMP_INVALID`。不得把 001-A 整页标 ready。fixture `FX-ITEM-23-020`。

`WO-ITEM-23-001-EXPIRE` 已验收 mutation intent expiresAt 信封：闭集 `{ ref, artifactRef, expectedRevision, policyRevision, expiresAt }`。必须抽出 POLICY 四键。不得把 `expiresAt` 喂给 POLICY。POLICY 合法四键缺 `expiresAt` 为 `ARTIFACT_SCHEMA_INVALID`。`expiresAt` leftover 钉 identity。`mutationHash` / `previewRef` extra。不解 Date / digest / persist。不调用 INTENT / OWNER / STAMP。不发明 `ARTIFACT_INTENT_EXPIRED`。不得把 001-A 整页标 ready。fixture `FX-ITEM-23-021`。

`WO-ITEM-23-001-ASSET` 已验收 snapshot contentRef 信封：闭集 `{ typeRef, title, publication, ref, owner, createdAt, updatedAt, contentRef }`。必须抽出 STAMP 七键。不得把 `contentRef` 喂给 STAMP。STAMP 合法七键缺 `contentRef` 为 `ARTIFACT_SCHEMA_INVALID`。`contentRef` leftover 钉 ExactRef `"result-resource"`。`fields` extra。不解 Date / persist / fields schema。不调用 OWNER / REF / CORE / EXPIRE。不发明 `ARTIFACT_ASSET_INVALID`。不得把 001-A 整页标 ready。fixture `FX-ITEM-23-022`。

`WO-ITEM-23-001-PREVIEW` 已验收 mutation intent previewRef 信封：闭集 `{ ref, artifactRef, expectedRevision, policyRevision, expiresAt, previewRef }`。必须抽出 EXPIRE 五键。不得把 `previewRef` 喂给 EXPIRE。EXPIRE 合法五键缺 `previewRef` 为 `ARTIFACT_SCHEMA_INVALID`。`previewRef` leftover 钉 ExactRef `"result-resource"`。`mutationHash` extra。不解 Date / digest / persist。不调用 POLICY / INTENT / ASSET。不发明 `ARTIFACT_PREVIEW_INVALID`。不得把 001-A 整页标 ready。fixture `FX-ITEM-23-023`。

`WO-ITEM-23-001-JOIN` 已验收 mutation intent POLICY+previewRef 信封：闭集 POLICY 四键 + `previewRef`。必须抽出 POLICY 四键调用 `validateArtifactMutationIntentPolicyV1`。不得把 `previewRef` 喂给 POLICY。POLICY 合法四键缺 `previewRef` 为 `ARTIFACT_SCHEMA_INVALID`。本刀合法五键对 POLICY 非法。EXPIRE 合法五键对本刀非法。PREVIEW 合法六键对本刀非法。INTENT 合法三键对本刀非法。`previewRef` leftover 钉 ExactRef `"result-resource"`。EXPIRE 已 leftover 钉 POLICY+expiresAt 兄弟信封；JOIN 是 POLICY 四键 + previewRef。PREVIEW wrapping EXPIRE leftover-pin previewRef 是另一闭集，不得重冻。缺 `previewRef` 不得退回 POLICY。不解 persist / digest / Date。不调用 EXPIRE / PREVIEW / INTENT / OWNER / STAMP / ASSET / kernel `validateExactRef`。不发明 `ARTIFACT_JOIN_INVALID` / `ARTIFACT_PREVIEW_INVALID` / `ARTIFACT_POLICY_INVALID`。禁止 wrapping POLICY leftover-pin expiresAt。禁止 wrapping EXPIRE leftover-pin previewRef。禁止 wrapping PREVIEW leftover-pin mutationHash。禁止 wrapping INTENT leftover-pin policyRevision。禁止 wrapping INTENT leftover-pin previewRef。禁止 dual-required。不得 leftover 钉 mutationHash / expiresAt / fields / persist。不得把 001-A 整页标 ready。fixture `FX-ITEM-23-024`。

`WO-ITEM-23-001-HASH` 冻结 mutation intent JOIN+mutationHash 信封：闭集 JOIN 五键 + `mutationHash`。必须抽出 JOIN 五键调用 `validateArtifactMutationIntentJoinV1`。不得把 `mutationHash` 喂给 JOIN。JOIN 合法五键缺 `mutationHash` 为 `ARTIFACT_SCHEMA_INVALID`（不得退回 JOIN）。本刀合法六键对 JOIN 非法。`mutationHash` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate，不算 digest。PREVIEW 合法六键对本刀非法。缺 `previewRef` 不得 wrapping JOIN leftover-pin mutationHash。空串 / 超长 / NUL / unpaired surrogate 为 `ARTIFACT_SCHEMA_INVALID`。不解 persist / digest tag / Date。不调用 PREVIEW / EXPIRE / POLICY / kernel `validateExactRef`。不发明 `ARTIFACT_HASH_INVALID` / `ARTIFACT_DIGEST_INVALID` / `ARTIFACT_JOIN_INVALID`。禁止 wrapping JOIN leftover-pin previewRef。禁止 wrapping PREVIEW leftover-pin mutationHash。不得 leftover 钉 digest tag / persist / fields。不得把 001-A 整页标 ready。fixture `FX-ITEM-23-025`。

### BEH-ITEM-23-001 — happy path

Given Agent 产出 ResultResource，When harvest 建 candidate、App preview/promote 并确认，Then 先得到带 SourceTrace 的 Candidate，再得到 exact Artifact snapshot 与 mutation/checkpoint receipt；Context 消费者只读 ref。

### BEH-ITEM-23-002 — validation / deny

Given fields 不符 type schema、relation 跨 owner、connector 未授权或 Tool 越权限，When create/associate/harvest，Then Artifact commit 前返回稳定 validation/deny；Admin 与 Tool 结果一致，审计无正文。

### BEH-ITEM-23-003 — cancel / timeout

Given connector fetch、Harvest 或 confirm 进行中，When caller 取消或 deadline 到达，Then 未提交 Candidate/Artifact 不出现；若外部 connector 已 dispatch 且 terminal unknown，进入 reconciliation-required，不报告安全取消。

### BEH-ITEM-23-004 — idempotency

Given 相同 owner、source/content hash、action 与 idempotencyKey 重复 Harvest/promote，When fingerprint 一致，Then 返回原 Candidate/Artifact receipt；输入改变拒绝 key reuse，不产生重复 Artifact。

### BEH-ITEM-23-005 — crash / recovery

Given content resource 已移动、Artifact CAS 尚未确认或反之时崩溃，When Runtime 重启，Then journal 对账并补齐可证明步骤；无法证明 ownership/commit 的 Operation 进入 `ARTIFACT_RECONCILIATION_REQUIRED`，GC 不删除仍被引用资源。

### BEH-ITEM-23-006 — concurrency

Given 两个 mutation intent 基于同一 expectedRevision，When 同时 confirm，Then 仅一个成功，另一个 `ARTIFACT_PREVIEW_STALE`/`ARTIFACT_REVISION_CONFLICT`；revert 与 update 同理，不覆盖后来 revision。

### BEH-ITEM-23-007 — redaction / privacy

Given Artifact/SourceTrace 含私人正文、URL query、token 或本机路径，When 发 trace、Card、错误或 evidence，Then 只发 ref/type/state/size/hash/source kind/redaction marker；正文经授权 ResultResource 读取。

### BEH-ITEM-23-008 — preview / revert boundary

Given preview 后 Artifact、policy 或 type schema 改变，When confirm，Then intent stale 并要求重新 preview。Given revert 关联过外部副作用，Then 只创建本地补偿 revision，并明确 `externalEffectsNotReverted`。

### BEH-ITEM-23-009 — connector lifecycle / partial fetch

Given authorized connector 返回 descriptor 后在内容 fetch 中断，When discover/fetch/restart，Then cursor/receipt 可对账，未提交内容不形成 Candidate/Artifact；无 remote status 时 reconciliation-required 且自动 refetch=0。disable/revoke 阻止新请求，不改写已冻结 provenance。

### BEH-ITEM-23-010 — local-first、ContextSource promotion 与产品边界

Given Runtime 未装配 network/process/cloud/sync port，When 执行 type registry、CRUD、existing ResultResource intake、Harvest、restart/export/purge，Then 本地能力完成且外部请求为零。Given ITEM-32 source 被用户显式 promotion，When 建 Artifact，Then 只由 ArtifactApplicationService 写入且 ContextSource repository write=0。Given 敏感字段或 Flyleaf/Nexus/Pocket Museum 产品 DTO，When list/event/error/adapter 接入，Then 只返回 safe metadata/ref；产品字段/lifecycle 不进入 SDK Artifact schema。

### BEH-ITEM-23-011 — mutation intent JOIN+mutationHash identity leftover-pin

Given JOIN 合法五键 + `mutationHash` identity UTF-8 1..256，When `validateArtifactMutationIntentHashV1`，Then frozen 六键。Given 缺 hash / extra persist/expiresAt，Then `ARTIFACT_SCHEMA_INVALID`。不算 digest。Host command 增量=0。
