# WO-ITEM-23-001-JOIN Artifact mutation intent POLICY+previewRef 信封 Domain（抽出 POLICY / ExactRef result-resource / 无 expiresAt）

> 本页是 ACT-ITEM-23-001 的 **001-JOIN** 唯一开工入口。实现者只读本页、CTR-ITEM-23-023、公共类型 `ArtifactMutationIntent` 的 POLICY 四键 + `previewRef`、已验收 [`001-POLICY`](./WO-ITEM-23-001-POLICY.md)、[`001-EXPIRE`](./WO-ITEM-23-001-EXPIRE.md) 兄弟信封、[`001-PREVIEW`](./WO-ITEM-23-001-PREVIEW.md) 另一闭集、16-JOIN wrapping COVER leftover-pin parentCheckpointRef / 31-JOIN wrapping RECEIPT leftover-pin resultingObservationRef 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ ref, artifactRef, expectedRevision, policyRevision, previewRef }` → **必须抽出** POLICY 四键。**不是** POLICY 再包一层 policyRevision。**不是** 独立 `{ previewRef }` wrap。**不是** 抽出 EXPIRE。**不是** wrapping POLICY leftover-pin expiresAt（重冻 EXPIRE）。**不是** wrapping EXPIRE leftover-pin previewRef（重冻 PREVIEW）。**不是** wrapping PREVIEW leftover-pin mutationHash。**不是** wrapping INTENT leftover-pin policyRevision（重冻 POLICY）。**不是** wrapping INTENT leftover-pin previewRef（一次跳过 `policyRevision` **和** `expiresAt`）。**不是** leftover 钉 `mutationHash` 公式。**不是** leftover 钉 `expiresAt`。**不是** leftover 钉 `fields` schema。**不是** leftover 钉 persist。**不是** leftover 钉 ArtifactRelation 键。**不是** dual-required `previewRef`+`expiresAt`（那是 PREVIEW）。**不是** 可选缺省退回 POLICY。**不是** classify 微 WO。**不得把 23-001-A / 001-B / 20-001 / 22-001-A / 21-001-A / 28-001 / 31-001 / 29-001 / 16-001 / 15-001 / 17-001 / 18-001 / 19-001 整页标 ready。** 不得改 001-C / CORE / REF / OWNER / INTENT / POLICY / STAMP / EXPIRE / ASSET / PREVIEW 产品函数体。不得占用 `FX-ITEM-23-001`～`023`。字母名是 **`JOIN`**。路径 `WO-ITEM-23-001-JOIN`。不得用 PREVIEW（`WO-ITEM-23-001-PREVIEW` 已存在 wrapping EXPIRE leftover-pin previewRef）。不得用 EXPIRE（`WO-ITEM-23-001-EXPIRE` 已存在 wrapping POLICY leftover-pin expiresAt）。路径与 `WO-ITEM-15-001-JOIN` / `WO-ITEM-16-001-JOIN` / `WO-ITEM-17-001-JOIN` / `WO-ITEM-20-001-JOIN` / `WO-ITEM-29-001-JOIN` / `WO-ITEM-31-001-JOIN` 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-23` / `ACT-ITEM-23-001` 切片 `23-001-JOIN` / `CTR-ITEM-23-023` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + POLICY 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M7` |
| 覆盖 | Domain `validateArtifactMutationIntentJoinV1`。**不覆盖** mutationHash 公式 / persist / 转移表 / fields / wrapping POLICY leftover-pin expiresAt / wrapping EXPIRE leftover-pin previewRef / wrapping PREVIEW leftover-pin mutationHash / wrapping INTENT leftover-pin policyRevision / wrapping INTENT leftover-pin previewRef / leftover 钉 expiresAt / 001-A 整页 |
| 已完成前置 | `WO-ITEM-23-001-POLICY` `done/accepted`。本刀必须调用 POLICY。不得把 `previewRef` 喂给 POLICY。**禁止**调用 EXPIRE / PREVIEW / INTENT / OWNER / STAMP / ASSET / REF / CORE / 001-C / kernel `validateExactRef` |
| 直接后继 | leftover mutation intent JOIN+mutationHash identity 信封已由 [`WO-ITEM-23-001-HASH`](./WO-ITEM-23-001-HASH.md) 领取。extra `mutationHash` 仍为本刀 extra。leftover digest tag / fields schema / persist / ArtifactRelation 键 / 转移表仍开。001-A / 001-B 整页仍 blocked。不得把 23-001-A / 001-B / 20-001 / 22-001-A / 21-001-A / 28-001 / 31-001 / 29-001 / 16-001 / 15-001 / 17-001 / 18-001 / 19-001 标 ready |
| 迁移分类 | `适配复用` 001-POLICY + ExactRef leftover（16-JOIN wrapping COVER leftover-pin parentCheckpointRef / 31-JOIN wrapping RECEIPT leftover-pin resultingObservationRef 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 POLICY 四键 + `previewRef` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"result-resource"`） |
| `02` mutationHash 公式 / fields schema / persist / 转移表 | **out of scope** |
| `03` wrapping POLICY leftover-pin expiresAt / wrapping EXPIRE leftover-pin previewRef / wrapping PREVIEW leftover-pin mutationHash / wrapping INTENT leftover-pin policyRevision / wrapping INTENT leftover-pin previewRef / leftover 钉 expiresAt / dual-required | **out of scope** |
| `04` 23-001-A / 001-B / 20-001 / 22-001-A / 21-001-A / 28-001 / 31-001 / 29-001 / 16-001 / 15-001 / 17-001 / 18-001 / 19-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **mutation intent POLICY+previewRef 信封 Domain** 半边。不把 001-A 标 ready。mutationHash / fields / persist / 转移表仍开。禁止独立 `{ previewRef }` wrap。禁止可选缺省退回 POLICY（缺 `previewRef` 必须 `ARTIFACT_SCHEMA_INVALID`，不得当 POLICY 成功）。禁止发明 `ARTIFACT_JOIN_INVALID` / `ARTIFACT_PREVIEW_INVALID` / `ARTIFACT_POLICY_INVALID` / `ARTIFACT_INTENT_INVALID` / `ARTIFACT_INTENT_EXPIRED`。禁止 leftover 钉 `mutationHash` 公式。禁止 leftover 钉 `expiresAt`。禁止 leftover 钉 `fields` schema。禁止 leftover 钉 persist。禁止 leftover 钉 ArtifactRelation 键。禁止 leftover 钉 `expiresAt`。禁止 dual-required `previewRef`+`expiresAt`。禁止缺 `previewRef` 退回 POLICY。禁止把 POLICY 整包喂（POLICY FORBIDDEN 含 `previewRef` 与 `expiresAt`）。禁止调用 EXPIRE 产品。禁止调用 PREVIEW 产品。禁止调用 INTENT / OWNER / STAMP / ASSET / REF / CORE / 001-C。禁止调用 kernel `validateExactRef`。禁止另建 classify。禁止 `new Date`。禁止重冻 EXPIRE。禁止重冻 PREVIEW。禁止 wrapping POLICY leftover-pin expiresAt。禁止 wrapping EXPIRE leftover-pin previewRef。禁止 wrapping PREVIEW leftover-pin mutationHash。禁止 wrapping INTENT leftover-pin policyRevision。禁止 wrapping INTENT leftover-pin previewRef。禁止 wrapping STAMP leftover-pin contentRef。

POLICY 已收口四键，把 `previewRef` 当 extra（FORBIDDEN 含 `previewRef` 与 `expiresAt`）。POLICY extra-preview 仍为 POLICY extra。公共类型写 `previewRef: ResultResourceRef`，仓库无独立 `ResultResourceRef` 闭集；本刀 leftover 钉与 INLINE / ASSET / PREVIEW 同形的 `ExactRef<"result-resource">`。EXPIRE 已 leftover 钉 POLICY 四键 + `expiresAt` 兄弟信封（PARENT 形）。PREVIEW wrapping EXPIRE leftover-pin `previewRef` 是另一闭集（EXPIRE 五键再加 `previewRef`，LINE 形六键含 `expiresAt`）；不得重冻 PREVIEW。本刀 leftover 钉该 ExactRef 为新信封必填键（sequential optional-as-required **一枚 NEW 键**）。`expiresAt` 已由 EXPIRE 领取，本刀 **只** NEW 一枚 `previewRef`，根上 **无** `expiresAt`。这与 16-JOIN 抽出 COVER leftover 钉 `parentCheckpointRef`（该字段已由兄弟 LINE leftover 钉在 SKIP wrap 上）同形；与 31-JOIN 抽出 RECEIPT leftover 钉 `resultingObservationRef` 同形。wrapping POLICY leftover-pin `expiresAt` 会重冻 EXPIRE。wrapping EXPIRE leftover-pin `previewRef` 会重冻 PREVIEW。wrapping PREVIEW leftover-pin mutationHash 禁止。wrapping INTENT leftover-pin previewRef 一次跳过 `policyRevision` **和** `expiresAt`，比 16/31-JOIN 多跳一层，禁止。dual-required `previewRef`+`expiresAt` 是 PREVIEW。本刀独立可观察：POLICY 合法四键对本刀非法。本刀合法五键对 POLICY 非法。缺 `previewRef` 不得退回 POLICY。EXPIRE 合法五键对本刀非法。PREVIEW 合法六键对本刀非法。INTENT 合法三键对本刀非法。

## 1. 功能与目标

给 Artifact mutation intent 一条同步 Domain：closed 五键 → 抽出 POLICY 四键，leftover 钉 `previewRef` ExactRef `"result-resource"`，冻结 POLICY 成功值 + `previewRef` 或稳定错误。不算 digest，不 persist，不解析 Date，不钉 mutationHash / expiresAt / fields / persist。

用户结果：合法五键得到 frozen intent；缺 `previewRef`、extra-key、错误 kind、或 POLICY 失败则稳定 `ARTIFACT_SCHEMA_INVALID`（POLICY 原样码）。

### 1.1 leftover 钉

根闭集恰好五键：POLICY 四键 + `previewRef`。

Root closed set = `{ ref, artifactRef, expectedRevision, policyRevision, previewRef }`。

LEGAL_JOIN = LEGAL_POLICY + `previewRef:{kind:"result-resource",id:"res.1",revision:1}` = `{ ref:{kind:"artifact-mutation-intent",id:"mut.note",revision:1}, artifactRef:{kind:"artifact",id:"art.note",revision:1}, expectedRevision:"1", policyRevision:"pol.1", previewRef:{kind:"result-resource",id:"res.1",revision:1} }`。LEGAL_POLICY = `{ ref:{kind:"artifact-mutation-intent",id:"mut.note",revision:1}, artifactRef:{kind:"artifact",id:"art.note",revision:1}, expectedRevision:"1", policyRevision:"pol.1" }`。LEGAL_JOIN 即 POLICY extra-preview 输入。LEGAL_EXPIRE = LEGAL_POLICY + `expiresAt:"exp.1"`。LEGAL_PREVIEW = LEGAL_EXPIRE + `previewRef:{kind:"result-resource",id:"res.1",revision:1}`。LEGAL_INTENT = `{ ref:{kind:"artifact-mutation-intent",id:"mut.note",revision:1}, artifactRef:{kind:"artifact",id:"art.note",revision:1}, expectedRevision:"1" }`。

优先级：根信封 → 抽出 POLICY 四键 → leftover 钉 `previewRef` ExactRef `"result-resource"`。

- **必须**调用 `validateArtifactMutationIntentPolicyV1`。只传 POLICY 四键。POLICY 错误原样返回。**禁止**把 `previewRef` 放进喂给 POLICY 的对象
- **禁止**把同一根对象整包喂给 POLICY。这不是薄 concat
- **禁止**独立闭集 `{ previewRef }`（ExactRef wrap 过薄）。**禁止**独立 POLICY 四键 wrap（POLICY 已验收）
- **禁止**调用 `validateArtifactMutationIntentExpiryV1`。EXPIRE 与本刀是兄弟，不是前置抽出
- **禁止**调用 `validateArtifactMutationIntentPreviewV1`。抽出 PREVIEW / wrapping EXPIRE leftover-pin `previewRef` 会重冻 PREVIEW
- **禁止**调用 `validateArtifactMutationIntentCoreV1` / `validateArtifactSnapshotAssetV1` / `validateArtifactSnapshotStampV1` / `validateArtifactSnapshotOwnerV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `previewRef` leftover 钉 ExactRef `"result-resource"` 三键 `{kind,id,revision}`：`kind==="result-resource"`；id UTF-8 1..256 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision 整数 1..2147483647 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 ASSET / PREVIEW 同一套 in-domain ExactRef leftover，**不**调用 kernel `validateExactRef`
- extra including `expiresAt` / `mutationHash` / `fields` / `contentRef` / `owner` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `ARTIFACT_SCHEMA_INVALID`，子 Domain=0
- POLICY 合法四键缺 `previewRef` → 本刀 `ARTIFACT_SCHEMA_INVALID`（POLICY 会接受；本刀独立可观察）。**禁止**缺省退回 POLICY
- 本刀合法五键对 POLICY 非法（POLICY extra `previewRef`；POLICY extra-preview 仍为 POLICY extra）
- EXPIRE 合法五键出现在根 → 本刀 `ARTIFACT_SCHEMA_INVALID`（含 `expiresAt`、缺 `previewRef`；不得抽出 EXPIRE）
- PREVIEW 合法六键出现在根 → 本刀 `ARTIFACT_SCHEMA_INVALID`（含 `expiresAt`；不得抽出 PREVIEW）
- INTENT 合法三键出现在根 → 本刀 `ARTIFACT_SCHEMA_INVALID`
- 不发明 `ARTIFACT_JOIN_INVALID` / `ARTIFACT_PREVIEW_INVALID` / `ARTIFACT_POLICY_INVALID` / `ARTIFACT_INTENT_INVALID` / `ARTIFACT_INTENT_EXPIRED` / `ARTIFACT_ASSET_INVALID`。POLICY 错误原样
- **禁止** leftover 钉 persist / Date / digest / mutationHash / expiresAt / fields / ArtifactRelation
- **禁止** wrapping POLICY leftover-pin expiresAt（callee 必须是 POLICY；那是 EXPIRE）
- **禁止** wrapping EXPIRE leftover-pin previewRef（那是 PREVIEW）
- **禁止** wrapping PREVIEW leftover-pin mutationHash
- **禁止** wrapping INTENT leftover-pin policyRevision（那是 POLICY）
- **禁止** wrapping INTENT leftover-pin previewRef（一次跳过 `policyRevision` **和** `expiresAt`）
- **禁止** wrapping STAMP leftover-pin contentRef（那是 ASSET）
- **禁止** dual-required。`expiresAt` 已由 EXPIRE 领取。本刀只 NEW `previewRef`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `hooks/domain` / `skill/domain` / `ui-control/domain` / `delivery/domain` / `plugin/domain`

缺必填 → `ARTIFACT_SCHEMA_INVALID`。

成功 `{ status:"ok", value:{ ref, artifactRef, expectedRevision, policyRevision, previewRef } }`，其中前四键为 POLICY frozen 成功值，`previewRef` leftover frozen。成功值不得含 `expiresAt` / `mutationHash` / `persist`。

### 1.2 非目标

mutationHash 公式；expiresAt；fields schema；persist；转移表；抽出 EXPIRE；抽出 PREVIEW；抽出 INTENT / OWNER / STAMP / ASSET；独立 `{ previewRef }` wrap；缺 previewRef 退回 POLICY；wrapping POLICY leftover-pin expiresAt；wrapping EXPIRE leftover-pin previewRef；wrapping PREVIEW leftover-pin mutationHash；wrapping INTENT leftover-pin policyRevision；wrapping INTENT leftover-pin previewRef；wrapping STAMP leftover-pin contentRef；dual-required；leftover 钉 expiresAt；重冻 EXPIRE；重冻 PREVIEW；001-A 整页。

## 2. 必要背景与系统边界

公共类型已写死 `previewRef: ResultResourceRef`，与 `expiresAt: string` 独立。POLICY FORBIDDEN 含 `previewRef` 与 `expiresAt`。extra-preview 仍为 POLICY extra。`expiresAt` 已由 EXPIRE leftover 钉，本刀只 NEW 一枚键。EXPIRE 已 leftover 钉 POLICY+expiresAt 兄弟信封；JOIN 是 POLICY 四键 + previewRef。PREVIEW wrapping EXPIRE leftover-pin previewRef 是另一闭集，不得重冻。`mutationHash` 公式不得 leftover 钉 identity。架构 `classifyPath` 只认 `artifact/domain/`。路径 `WO-ITEM-23-001-JOIN`。不 import EXPIRE / PREVIEW / INTENT / OWNER / STAMP / ASSET / ITEM-15 / ITEM-16 / ITEM-20 / ITEM-31 产品。POLICY 四键信封保持关闭；本刀是新的五键包装信封，不改 POLICY 产品。本刀不解 persist / digest / Date。15-JOIN / 16-JOIN / 17-JOIN / 20-JOIN / 29-JOIN / 31-JOIN 是其他 Item 路径，不得混用。

## 3. 架构位置与调用链

```text
validateArtifactMutationIntentJoinV1(LEGAL_JOIN)
→ 根五键
→ extract POLICY 四键
→ validateArtifactMutationIntentPolicyV1
→ previewRef ExactRef "result-resource"
→ freeze POLICY value + previewRef
   或 ARTIFACT_SCHEMA_INVALID / POLICY 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-23 Domain。上游：POLICY。下游：focused 测试。不跨 ITEM-15 / ITEM-16 / ITEM-20 / ITEM-31。

### 3.1 只读 accepted source

`ArtifactMutationIntent.previewRef`；001-POLICY；001-EXPIRE 兄弟纪律；001-PREVIEW 另一闭集不得重冻；16-JOIN wrapping COVER leftover-pin parentCheckpointRef；31-JOIN wrapping RECEIPT leftover-pin resultingObservationRef；CTR-ITEM-23 `ARTIFACT_SCHEMA_INVALID`。禁止发明 `ARTIFACT_JOIN_INVALID` / `ARTIFACT_PREVIEW_INVALID` / `ARTIFACT_POLICY_INVALID`。禁止占用 `FX-ITEM-23-001`～`023`。禁止调用 EXPIRE / PREVIEW / INTENT / OWNER / STAMP / ASSET / kernel `validateExactRef`。禁止重冻 PREVIEW。禁止重冻 EXPIRE。禁止另建 classify。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-23-artifact-intake/contract.md
docs/items/ITEM-23-artifact-intake/behavior.md
docs/items/ITEM-23-artifact-intake/README.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-A.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-POLICY.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-JOIN.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/artifact/domain/mutation-intent-join.ts
packages/sdk/test/fixtures/item-23/mutation-intent-join.v1.json
packages/sdk/test/item-23/p0/mutation-intent-join.test.ts
```

禁止改 001-C / CORE / REF / OWNER / INTENT / POLICY / STAMP / EXPIRE / ASSET / PREVIEW 产品函数体。禁止占用 `FX-ITEM-23-001`～`023`。禁止把 23-001-A / 001-B / 20-001 / 22-001-A / 21-001-A / 28-001 / 31-001 / 29-001 / 16-001 / 15-001 / 17-001 / 18-001 / 19-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句；主 Session 串行；**本刀设计关闭不写 roadmap**。禁止改 ITEM-15 产品或文档。禁止改 ITEM-16 产品或文档。禁止改 ITEM-20 产品或文档。禁止改 ITEM-31 产品或文档。禁止改 `docs/wyj-verify/`。禁止改 `docs/ox-check/`。禁止改 `packages/sdk/src/hooks/**`。禁止 import `session/domain` / `skill/domain` / `hooks/domain` / `ui-control/domain`。

禁止键：`expiresAt` / `mutationHash` / `fields` / `contentRef` / `owner` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

模块职责：根闭集校验；抽出 POLICY 四键；in-domain ExactRef leftover；冻结成功值。不复制 POLICY 四键校验。不调用 EXPIRE。不调用 PREVIEW。不调用 INTENT / OWNER / STAMP / ASSET。

## 5. Contract

### CTR-ITEM-23-023

**Surface：** `packages/sdk/src/artifact/domain/mutation-intent-join.ts#validateArtifactMutationIntentJoinV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen POLICY 成功值 + `previewRef`。前四键为 POLICY frozen 成功值。`previewRef` leftover ExactRef `"result-resource"`。

**稳定错误：** `ARTIFACT_SCHEMA_INVALID` 及 POLICY 原样码。本切片不发 `ARTIFACT_JOIN_INVALID` / `ARTIFACT_PREVIEW_INVALID` / `ARTIFACT_POLICY_INVALID` / `ARTIFACT_INTENT_INVALID` / `ARTIFACT_INTENT_EXPIRED`。

**Mock / 消费方：** focused `FX-ITEM-23-024`。POLICY 回归。不要冻 001-A 整页。

**版本：** `1`。mutationHash / persist / Date / leftover 钉 expiresAt / leftover 钉 fields / leftover 钉 mutationHash / wrapping POLICY leftover-pin expiresAt / wrapping EXPIRE leftover-pin previewRef / wrapping PREVIEW leftover-pin mutationHash / wrapping INTENT leftover-pin policyRevision / wrapping INTENT leftover-pin previewRef / wrapping STAMP leftover-pin contentRef / 独立 `{ previewRef }` / 整包喂 POLICY / 缺 previewRef 退回 POLICY / 抽出 EXPIRE/PREVIEW / dual-required / 重冻 EXPIRE / 重冻 PREVIEW / 标 001-A ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数，无共享可变状态。幂等：无副作用。失败：稳定码，不抛。崩溃 / 恢复 / 回滚：N/A，无 I/O。不 persist。不算 digest。不解 Date。不钉 mutationHash / expiresAt / fields / persist。

## 7. 验收

`mutation-intent-join.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-23-024",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | POLICY 四键 + `previewRef={kind:"result-resource",id:"res.1",revision:1}` → `ok` |
| `extra-expire` | 根含 `expiresAt`（PREVIEW/EXPIRE 形）→ `ARTIFACT_SCHEMA_INVALID` |
| `extra-hash` | 根含 `mutationHash` → `ARTIFACT_SCHEMA_INVALID` |
| `missing-preview` | 无 `previewRef`（POLICY 四键）→ `ARTIFACT_SCHEMA_INVALID` |
| `missing-policy` | 有 `previewRef`、无 `policyRevision` → `ARTIFACT_SCHEMA_INVALID` |
| `wrong-kind` | `previewRef.kind="artifact"` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-root` | 根含 `fingerprint` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-persist` | 根含 `persist` → `ARTIFACT_SCHEMA_INVALID` |

另证：源码必须含 `validateArtifactMutationIntentPolicyV1`。源码不得含 `validateArtifactMutationIntentExpiryV1` / `validateArtifactMutationIntentPreviewV1` / `validateArtifactMutationIntentCoreV1` / `validateArtifactSnapshotAssetV1` / `validateExactRef` / `ARTIFACT_JOIN_INVALID` / `ARTIFACT_PREVIEW_INVALID` / `ARTIFACT_INTENT_EXPIRED` / `sha256Digest` / `new Date` / `from "../../host` / `hooks/domain` / `skill/domain` / `ui-control/domain`。POLICY 回归仍绿。POLICY 合法四键对本刀非法。本刀合法五键对 POLICY 非法。EXPIRE 合法五键作为根对本刀非法。PREVIEW 合法六键作为根对本刀非法。INTENT 合法三键作为根对本刀非法。`previewRef.revision=-0` 在 focused TS 另证，不进 JSON。不得 leftover 钉 mutationHash / expiresAt / fields / persist。不得 wrapping POLICY leftover-pin expiresAt。不得 wrapping EXPIRE leftover-pin previewRef。不得 wrapping PREVIEW leftover-pin mutationHash。不得 wrapping INTENT leftover-pin policyRevision。不得 wrapping INTENT leftover-pin previewRef。不得 wrapping STAMP leftover-pin contentRef。不得 dual-required。不得重冻 EXPIRE。不得重冻 PREVIEW。不得冻 001-A 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-23/p0/mutation-intent-join.test.ts packages/sdk/test/item-23/p0/mutation-intent-policy.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/artifact/domain/mutation-intent-join.ts packages/sdk/test/item-23/p0/mutation-intent-join.test.ts
git diff --check -- packages/sdk/src/artifact/domain/mutation-intent-join.ts packages/sdk/test/fixtures/item-23/mutation-intent-join.v1.json packages/sdk/test/item-23/p0/mutation-intent-join.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 POLICY；抽出四键，不整包喂；不 persist / digest / Date；不发明 `ARTIFACT_JOIN_INVALID` / `ARTIFACT_PREVIEW_INVALID` / `ARTIFACT_POLICY_INVALID` / `ARTIFACT_INTENT_INVALID` / `ARTIFACT_INTENT_EXPIRED`；缺 previewRef 不得退回 POLICY；不调用 EXPIRE / PREVIEW / INTENT / OWNER / STAMP / ASSET / kernel `validateExactRef`；不钉 mutationHash / expiresAt / fields / persist；不 wrapping POLICY leftover-pin expiresAt；不 wrapping EXPIRE leftover-pin previewRef；不 wrapping PREVIEW leftover-pin mutationHash；不 wrapping INTENT leftover-pin policyRevision；不 wrapping INTENT leftover-pin previewRef；不 wrapping STAMP leftover-pin contentRef；不 dual-required；不重冻 EXPIRE；不重冻 PREVIEW
- [x] legal-min 合法；extra expire/hash/root/persist；missing-preview / missing-policy / wrong-kind 为 `ARTIFACT_SCHEMA_INVALID`
- [x] 不改 POLICY / EXPIRE / PREVIEW / INTENT / ASSET 产品；23-001-A / 001-B / 20-001 / 22-001-A / 21-001-A / 28-001 / 31-001 / 29-001 / 16-001 / 15-001 / 17-001 / 18-001 / 19-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 mutationHash / leftover 钉 expiresAt / leftover 钉 fields / leftover 钉 persist / wrapping POLICY leftover-pin expiresAt / wrapping EXPIRE leftover-pin previewRef / wrapping PREVIEW leftover-pin mutationHash / wrapping INTENT leftover-pin policyRevision / wrapping INTENT leftover-pin previewRef / wrapping STAMP leftover-pin contentRef / 调用 EXPIRE 产品 / 调用 PREVIEW 产品 / 独立 `{ previewRef }` wrap / 缺 previewRef 退回 POLICY / dual-required / 重冻 EXPIRE / 重冻 PREVIEW / 另建 classify / 把 001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001-A 整页保持 blocked。

1. 确认页首 `ready/ready`。
2. 本刀设计关闭不写产品、不 commit、不改 roadmap。
3. 实现阶段写 Domain + fixture + focused test，跑 §7。
4. 不得改 23-001-A / 001-B / 20-001 / 22-001-A / 21-001-A / 28-001 / 31-001 / 29-001 / 16-001 / 15-001 / 17-001 / 18-001 / 19-001 页首为 ready。
