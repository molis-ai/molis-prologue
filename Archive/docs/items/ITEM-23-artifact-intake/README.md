# ITEM-23-artifact-intake

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-23-001-A](./work-orders/WO-ITEM-23-001-A.md) | `incomplete` | `blocked` |
| 2 | [WO-ITEM-23-001-B](./work-orders/WO-ITEM-23-001-B.md) | `incomplete` | `blocked` |
| 2C | [WO-ITEM-23-001-C](./work-orders/WO-ITEM-23-001-C.md) | `ready` | `done` |
| 2CORE | [WO-ITEM-23-001-CORE](./work-orders/WO-ITEM-23-001-CORE.md) | `ready` | `done` |
| 2REF | [WO-ITEM-23-001-REF](./work-orders/WO-ITEM-23-001-REF.md) | `ready` | `done` |
| 2OWNER | [WO-ITEM-23-001-OWNER](./work-orders/WO-ITEM-23-001-OWNER.md) | `ready` | `done` |
| 2INTENT | [WO-ITEM-23-001-INTENT](./work-orders/WO-ITEM-23-001-INTENT.md) | `ready` | `done` |
| 2POLICY | [WO-ITEM-23-001-POLICY](./work-orders/WO-ITEM-23-001-POLICY.md) | `ready` | `done` |
| 2STAMP | [WO-ITEM-23-001-STAMP](./work-orders/WO-ITEM-23-001-STAMP.md) | `ready` | `done` |
| 2EXPIRE | [WO-ITEM-23-001-EXPIRE](./work-orders/WO-ITEM-23-001-EXPIRE.md) | `ready` | `done` |
| 2ASSET | [WO-ITEM-23-001-ASSET](./work-orders/WO-ITEM-23-001-ASSET.md) | `ready` | `done` |
| 2PREVIEW | [WO-ITEM-23-001-PREVIEW](./work-orders/WO-ITEM-23-001-PREVIEW.md) | `ready` | `done` |
| 2JOIN | [WO-ITEM-23-001-JOIN](./work-orders/WO-ITEM-23-001-JOIN.md) | `ready` | `done` |
| 2HASH | [WO-ITEM-23-001-HASH](./work-orders/WO-ITEM-23-001-HASH.md) | `ready` | `done` |
| 3 | [WO-ITEM-23-002-A](./work-orders/WO-ITEM-23-002-A.md) | `incomplete` | `blocked` |
| 4 | [WO-ITEM-23-002-B](./work-orders/WO-ITEM-23-002-B.md) | `incomplete` | `blocked` |
| 5 | [WO-ITEM-23-003](./work-orders/WO-ITEM-23-003.md) | `incomplete` | `blocked` |
| 6 | [WO-ITEM-23-004](./work-orders/WO-ITEM-23-004.md) | `incomplete` | `blocked` |
| 7 | [WO-ITEM-23-005](./work-orders/WO-ITEM-23-005.md) | `incomplete` | `blocked` |
| 8 | [WO-ITEM-23-006](./work-orders/WO-ITEM-23-006.md) | `incomplete` | `blocked` |
| 9 | [WO-ITEM-23-007](./work-orders/WO-ITEM-23-007.md) | `incomplete` | `blocked` |
| 10 | [WO-ITEM-23-015-A](./work-orders/WO-ITEM-23-015-A.md) | `incomplete` | `blocked` |
| 11 | [WO-ITEM-23-016-A](./work-orders/WO-ITEM-23-016-A.md) | `incomplete` | `blocked` |
| 12 | [WO-ITEM-23-017-A](./work-orders/WO-ITEM-23-017-A.md) | `incomplete` | `blocked` |
| 13 | [WO-ITEM-23-018](./work-orders/WO-ITEM-23-018.md) | `ready` | `done` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

`WO-ITEM-23-001-C` 已 `ready / done / accepted`：纯 Domain `classifyArtifactPublicationV1`（`draft|published|archived`）。focused 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-23-014`。不得把 001-A / 001-B 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-23-001-CORE` 已 `ready / done / accepted`：Domain `validateArtifactSnapshotCoreV1`。必须调用 001-C。`typeRef` leftover 钉 ExactRef artifact-type。`title` leftover 钉 identity。`fields` extra。不解 persist。focused 11/11，001-C 回归 8/8，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-23-015` / `CTR-ITEM-23-014`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001-A / 001-B 整页标 ready。

`WO-ITEM-23-001-REF` 已 `ready / done / accepted`：Domain `validateArtifactSnapshotRefV1`。闭集 `{ typeRef, title, publication, ref }`。必须调用 CORE。`ref` leftover 钉 ExactRef `"artifact"`。`fields` / `contentRef` extra。不解转移 / persist / owner。不发明 `ARTIFACT_REF_INVALID`。focused 11/11，001-CORE 回归 11/11，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-23-016` / `CTR-ITEM-23-015`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001-A / 001-B 整页或 20-001 / 22-001-A / 28-001 / 31-001 标 ready。

`WO-ITEM-23-001-OWNER` 已 `ready / done / accepted`：Domain `validateArtifactSnapshotOwnerV1`。闭集 `{ typeRef, title, publication, ref, owner }`。必须抽出 REF 四键。不得把 owner 喂给 REF。REF 合法四键缺 owner 为 `ARTIFACT_SCHEMA_INVALID`。`owner` leftover 钉 identity `{ appId, ownerSubjectId }`。`fields` / `contentRef` extra。不解转移 / persist / contentRef。不发明 `ARTIFACT_OWNER_INVALID`。不调用 CORE / 001-C 产品。focused 11/11，001-REF 回归 11/11，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-23-017` / `CTR-ITEM-23-016`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001-A / 001-B 整页或 20-001 / 22-001-A / 28-001 / 31-001 标 ready。

`WO-ITEM-23-001-INTENT` 已 `ready / done / accepted`：Domain `validateArtifactMutationIntentCoreV1`。闭集 `{ ref, artifactRef, expectedRevision }`。`ref` leftover 钉 ExactRef `"artifact-mutation-intent"`。`artifactRef` leftover 钉 ExactRef `"artifact"`。`expectedRevision` leftover 钉 identity string。`mutationHash` / `previewRef` / `expiresAt` extra。不解 mutationHash 公式 / persist。不调用 OWNER。不发明 `ARTIFACT_INTENT_INVALID`。focused 13/13，001-OWNER 回归 11/11，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-23-018` / `CTR-ITEM-23-017`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001-A / 001-B 整页或 20-001 / 22-001-A / 28-001 / 31-001 标 ready。

`WO-ITEM-23-001-POLICY` 已 `ready / done / accepted`：Domain `validateArtifactMutationIntentPolicyV1`。闭集 `{ ref, artifactRef, expectedRevision, policyRevision }`。必须抽出 INTENT 三键。不得把 policyRevision 喂给 INTENT。`policyRevision` leftover 钉 identity string。`mutationHash` / `previewRef` / `expiresAt` extra。不解 mutationHash 公式 / persist。不调用 OWNER。不发明 `ARTIFACT_POLICY_INVALID`。focused 12/12，001-INTENT 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-23-019` / `CTR-ITEM-23-018`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001-A / 001-B 整页或 20-001 / 22-001-A / 28-001 / 31-001 标 ready。

`WO-ITEM-23-001-STAMP` 已 `ready / done / accepted`：Domain `validateArtifactSnapshotStampV1`。闭集 `{ typeRef, title, publication, ref, owner, createdAt, updatedAt }`。必须抽出 OWNER 五键。`createdAt` / `updatedAt` leftover 钉 identity。`fields` / `contentRef` extra。不解 Date / persist。不调用 REF / CORE。不发明 `ARTIFACT_STAMP_INVALID`。focused 12/12，001-OWNER 回归 11/11，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-23-020` / `CTR-ITEM-23-019`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001-A / 001-B 整页或 20-001 / 22-001-A / 28-001 / 31-001 标 ready。

`WO-ITEM-23-001-EXPIRE` 已 `ready / done / accepted`：Domain `validateArtifactMutationIntentExpiryV1`。闭集 `{ ref, artifactRef, expectedRevision, policyRevision, expiresAt }`。必须抽出 POLICY 四键。`expiresAt` leftover 钉 identity。`mutationHash` / `previewRef` extra。不解 Date / digest / persist。不调用 INTENT / OWNER / STAMP。不发明 `ARTIFACT_INTENT_EXPIRED`。focused 12/12，001-POLICY 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-23-021` / `CTR-ITEM-23-020`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001-A / 001-B 整页或 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 标 ready。

`WO-ITEM-23-001-ASSET` 已 `ready / done / accepted`：Domain `validateArtifactSnapshotAssetV1`。闭集 `{ typeRef, title, publication, ref, owner, createdAt, updatedAt, contentRef }`。必须抽出 STAMP 七键。`contentRef` leftover 钉 ExactRef `"result-resource"`。`fields` extra。不解 Date / persist / fields schema。不调用 OWNER / REF / CORE / EXPIRE。不发明 `ARTIFACT_ASSET_INVALID`。focused 12/12，001-STAMP 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-23-022` / `CTR-ITEM-23-021`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001-A / 001-B 整页或 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 标 ready。

`WO-ITEM-23-001-PREVIEW` 已 `ready / done / accepted`：Domain `validateArtifactMutationIntentPreviewV1`。闭集 `{ ref, artifactRef, expectedRevision, policyRevision, expiresAt, previewRef }`。必须抽出 EXPIRE 五键。`previewRef` leftover 钉 ExactRef `"result-resource"`。`mutationHash` extra。不解 Date / digest / persist。不调用 POLICY / INTENT / ASSET。不发明 `ARTIFACT_PREVIEW_INVALID`。缺 `previewRef` 不得退回 EXPIRE。focused 12/12，001-EXPIRE 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-23-023` / `CTR-ITEM-23-022`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001-A / 001-B 整页或 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 标 ready。

`WO-ITEM-23-001-HASH` 已 `ready / done / accepted`：Domain `validateArtifactMutationIntentHashV1`。闭集 JOIN 五键 + `mutationHash`。必须抽出 JOIN 五键调用 `validateArtifactMutationIntentJoinV1`。不得把 `mutationHash` 喂给 JOIN。`mutationHash` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate，不算 digest。`persist` / `expiresAt` extra。不解 persist / digest tag。不调用 PREVIEW / EXPIRE / POLICY / kernel `validateExactRef`。不发明 `ARTIFACT_HASH_INVALID` / `ARTIFACT_DIGEST_INVALID` / `ARTIFACT_JOIN_INVALID`。缺 `mutationHash` 不得退回 JOIN。JOIN 合法五键对本刀非法。本刀合法六键对 JOIN 非法。PREVIEW 合法六键对本刀非法。禁止 wrapping JOIN leftover-pin previewRef。禁止 wrapping PREVIEW leftover-pin mutationHash。字母是 **`HASH`**。focused 14/14，JOIN 回归 12/12，`ARCHITECTURE_VALID`。fixture `FX-ITEM-23-025` / `CTR-ITEM-23-025`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得 leftover 钉 digest tag / persist / fields。不得把 001-A / 001-B 整页标 ready。

`WO-ITEM-23-001-JOIN` 已 `ready / done / accepted`：Domain `validateArtifactMutationIntentJoinV1`。闭集 POLICY 四键 + `previewRef`。必须抽出 POLICY 四键调用 `validateArtifactMutationIntentPolicyV1`。`previewRef` leftover 钉 ExactRef `"result-resource"`。EXPIRE 已 leftover 钉 POLICY+expiresAt 兄弟信封；JOIN 抽出 POLICY，不是 wrapping POLICY leftover-pin expiresAt。PREVIEW wrapping EXPIRE leftover-pin previewRef 是另一闭集，不得重冻。不解 persist / digest / Date。不调用 EXPIRE / PREVIEW / INTENT / OWNER / STAMP / ASSET / kernel `validateExactRef`。不发明 `ARTIFACT_JOIN_INVALID` / `ARTIFACT_PREVIEW_INVALID` / `ARTIFACT_POLICY_INVALID`。POLICY 合法四键对本刀非法。本刀合法五键对 POLICY 非法。EXPIRE 合法五键对本刀非法。PREVIEW 合法六键对本刀非法。缺 `previewRef` 不得退回 POLICY。禁止 wrapping POLICY leftover-pin expiresAt。禁止 wrapping EXPIRE leftover-pin previewRef。禁止 wrapping PREVIEW leftover-pin mutationHash。禁止 wrapping INTENT leftover-pin policyRevision。禁止 wrapping INTENT leftover-pin previewRef。禁止 dual-required。不得 leftover 钉 mutationHash / expiresAt / fields / persist。字母名是 **`JOIN`**。focused 12/12，001-POLICY 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-23-024` / `CTR-ITEM-23-023`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001-A / 001-B 整页或 20-001 / 22-001-A / 21-001-A / 28-001 / 31-001 / 29-001 / 16-001 / 15-001 标 ready。

`WO-ITEM-23-018` 已 `ready / done`：R-F Artifact module-core 收口。生产文件收入 `core/{domain,index.ts}`；无 application/ports/adapter 空壳。topology `3/3`，item-23/p0 两次 `12/129`，`ARCHITECTURE_VALID`。不解冻 001-A/B 与 002～017，不进入 M2。
