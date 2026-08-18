# WO-ITEM-18-001-OWNER Character owner ∩ CAS persist-intent

> 本页是 ACT-ITEM-18-001 的 **001-OWNER** 唯一开工入口。实现者只读本页、CTR-ITEM-18-019、已验收 001-B / 001-A。这是一份可独立观察的组合切片：draft 闭集 + Character 自有 `inputFingerprint` + owner CAS + persist-intent。**不得冻 classify 微切片。** 不得写 Host / AtomicStore，不得解析 binding 是否存在，不得验 effort/sandbox/permission，不得把 18-001 / 10-002 / 08-004 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-001` 切片 `18-001-OWNER` / `CTR-ITEM-18-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `intersectAndPrepareCharacterWriteV1`。**不覆盖** Store 写入、binding 存在性、effort/sandbox、001 整页 |
| 已完成前置 | `WO-ITEM-18-001-A`～`001-E` `done/accepted` |
| 直接后继 | [`WO-ITEM-18-003-A`](./WO-ITEM-18-003-A.md) 已 `done`。[`WO-ITEM-18-001-DELETE`](./WO-ITEM-18-001-DELETE.md)。001 整页仍 blocked。不得把 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 19-001-OWNER CAS 姿势 + 001-INPUT 同构 fingerprint + 001-B state；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-A / 001-B | **closed** |
| `02` Host AtomicStore / binding resolver | **out of scope** |
| `03` effort / sandbox / permission / modelBinding | **out of scope** |
| `04` 18-001 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **draft 闭集 + fingerprint + persist-intent 半边**。001 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 6/6；001-B 回归 8/8；001-E 回归 8/8；`ARCHITECTURE_VALID`。001 整页仍 `incomplete/blocked`。

## 1. 功能与目标

同一组 owner / draft / current / expectedRevision，永远得到同一份 accepted persist-intent 或稳定拒绝。

根闭集：`runtimeOwner`、`command`、`create` / `update` / `current`。

- `runtimeOwner`：闭集 `{appId,ownerSubjectId}`，二者 non-empty 无 NUL，UTF-8 `1..256`
- `command`：`create` | `update`
- 禁止键：`execute` / `path` / `cursor` / `permissionSnapshot` / `createdAt` / `updatedAt` / `queryFingerprint` / `owner` / `appId` / `subjectId` / `ownerFingerprint` / `latest` / `modelBinding` / `modelReasoningEffort` / `sandboxMode` / `permissionProfileRef`
- draft 闭集：`name` 必有；可选 `role` / `description` / `promptRef` / `developerInstructionsRef` / `memoryPolicyRef`；`skillRefs` / `toolRefs` / `mcpServerRefs` 必有（可空数组）
- `name` UTF-8 `1..256`，无 NUL；`role` / `description` 若出现 UTF-8 `0..1024`，无 NUL
- ref 闭集 `{kind,id,revision}`：`promptRef.kind="prompt-template"`；`developerInstructionsRef.kind="result-resource"`；`memoryPolicyRef.kind="memory-policy"`；skill/tool/mcp 数组各 ≤128，kind 分别为 `skill` / `tool` / `mcp-server`
- `create` 另需 `idempotencyKey`；无 `current`：revision=1、`state=active`。有 `current`：同 key 同 fingerprint replay；同 key 异 fingerprint → `IDEMPOTENCY_CONFLICT`
- `update` 另需 `characterRef`、`expectedRevision`、`idempotencyKey`；`current` 必有
- `current`：`owner`、`revision`、`state`；可选 `inputFingerprint` / `lastIdempotencyKey`。`current.state` 走一次 001-B。`current.owner` 必须 sameOwner runtime，否则 `CHARACTER_INPUT_INVALID`
- `expectedRevision!==current.revision` 或 `state!=="active"` → `CHARACTER_STALE_REVISION`
- fingerprint 写死：tag=`prologue.character.input.v1\0`；`encodeCanonicalJsonValueV1({schemaVersion:1,value:{command,...draft 出现的字段,update 时含 characterRef},limits})`；`sha256Digest(UTF8(tag)||FRAME(encoded.bytes))`。limits 与 19-001-INPUT 相同。不含 idempotencyKey / expectedRevision / owner / permission snapshot
- 成功只算一次 fingerprint
- 无 `Date`；不 persist；不 import `model/domain`、`policy/**`、`host/`、`memory/**`、`agent/**`

成功：

```text
{
  status: "accepted",
  owner, state: "active", revision, inputFingerprint,
  persistIntent: {
    schemaVersion: 1,
    owner, state, revision, command, inputFingerprint,
    draft 出现的字段, update 时含 characterRef
  }
}
```

### 1.1 非目标

Host / AtomicStore；binding 存在性；effort/sandbox/permission；public facade；001 整页。

## 2. 必要背景与系统边界

ITEM-18 独占 `character/**` 与 `test/item-18/**`。`character/domain` 只许同域 domain 或 kernel。Character 只绑 Runtime owner，没有 MemoryScope。

## 3. 架构位置与调用链

```text
intersectAndPrepareCharacterWriteV1({ runtimeOwner, command, create|update, current? })
→ draft 闭集
→ owner
→ CAS
→ 一次 fingerprint
→ persist-intent
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-E.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-OWNER.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/domain/owner-cas.ts
packages/sdk/test/fixtures/item-18/owner-cas.v1.json
packages/sdk/test/item-18/p0/owner-cas.test.ts
```

禁止改 001 整页页首为 ready。fixture `FX-ITEM-18-014`。禁止占用 `FX-ITEM-18-001`～`013`。

## 5. Contract

### CTR-ITEM-18-019

**Surface：** `packages/sdk/src/character/domain/owner-cas.ts#intersectAndPrepareCharacterWriteV1`。无 public export。

**输入 / 输出：** 上列闭集 → accepted persist-intent。

**稳定错误：** `CHARACTER_INPUT_INVALID`、`CHARACTER_STALE_REVISION`、`IDEMPOTENCY_CONFLICT`。不发 `CHARACTER_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-18-014`。不要冻 001 整页。

**版本：** `1`。Store 写入 / binding 存在性 / 001 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。无 Promise。

## 7. 验收

`owner-cas.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-014",contractVersion:1,cases:[...]}`。至少：create revision=1；update revision+1；extra-key。组合测试再覆盖：revision 冲突；同 key 异 fingerprint；001-B / 001-E 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/owner-cas.test.ts packages/sdk/test/item-18/p0/character-state.test.ts packages/sdk/test/item-18/p0/execution-profile-preset.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 Store 写入 / binding 存在性 / effort/sandbox，或把 18-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
