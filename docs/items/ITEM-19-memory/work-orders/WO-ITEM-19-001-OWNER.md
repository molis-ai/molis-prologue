# WO-ITEM-19-001-OWNER Memory owner ∩ CAS persist-intent

> 本页是 ACT-ITEM-19-001 的 **001-OWNER** 唯一开工入口。实现者只读本页、CTR-ITEM-19-024、已验收 001-J / 001-A / 001-INPUT。这是一份可独立观察的组合切片：Runtime owner 与 MemoryScope 求交、CAS 决胜、装配 persist-intent。**不得冻 `001-K`。** 不得写 Host / AtomicStore，不得实现 cursor / purge，不得把 19-001 / 10-002 / 08-004 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-001` 切片 `19-001-OWNER` / `CTR-ITEM-19-024` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `intersectAndPrepareMemoryWriteV1`。**不覆盖** Host 写入、002 ports、purge、cursor、001 整页 |
| 已完成前置 | `WO-ITEM-19-001-A`～`001-J` / `001-INPUT` `done/accepted` |
| 直接后继 | [`WO-ITEM-19-003-A`](./WO-ITEM-19-003-A.md) 已 `done`。[`WO-ITEM-19-001-DELETE`](./WO-ITEM-19-001-DELETE.md)。001 整页仍 blocked。下一步不是 001-K。不得把 19-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 001-J + 001-INPUT + ITEM-02 `OwnerScope`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-J / 001-A / 001-INPUT | **closed** |
| `02` Host AtomicStore / 002 ports | **out of scope** |
| `03` purge / cursor / 001-K | **out of scope** |
| `04` 19-001 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **owner∩ + CAS 决胜 + persist-intent 装配半边**。001 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 9/9；001-INPUT 14/14；001-J 13/13；`ARCHITECTURE_VALID`。001 整页仍 `incomplete/blocked`。不得冻 001-K。

## 1. 功能与目标

同一组 owner / scope / current / expectedRevision，永远得到同一份 accepted persist-intent 或稳定拒绝。形状失败则求交=0、CAS=0、001-INPUT=0。

根闭集：`runtimeOwner`、`command`、`scope`，以及按 command 出现的 `create` / `update` / `current` / `characterOwner` / `sessionOwner`。

- `runtimeOwner`：闭集 `{appId,ownerSubjectId}`，二者 non-empty 无 NUL，UTF-8 `1..256`
- `command`：`create` | `update`
- `scope` 先走 001-J；形状失败只发 001-J 的 `MEMORY_INVALID_INPUT`
- `owner` / `app`：只绑 `runtimeOwner`；出现 `characterOwner` / `sessionOwner` → `MEMORY_INVALID_INPUT`
- `character`：必须 `characterOwner` 且 `sameOwner(characterOwner, runtimeOwner)`，否则 `MEMORY_SCOPE_DENIED`
- `session`：必须 `sessionOwner` 且 `sameOwner`，否则 `MEMORY_SCOPE_DENIED`
- `sameOwner`：`appId` 与 `ownerSubjectId` 精确相等。不比 fingerprint
- public 根不得另有 `owner` / `appId` / `subjectId` / `ownerFingerprint`
- 禁止键：`execute` / `path` / `cursor` / `permissionSnapshot` / `Date` / `queryFingerprint`

`create` 闭集：`kind`、`content`、`retention`、`idempotencyKey`，可选 `tags` / `artifactRefs`。无 `current`：revision=1、`state=active`。有 `current`：必须带 `lastIdempotencyKey`；同 key 同 fingerprint → replay、revision 不涨、001-INPUT 仍算 1 次；同 key 异 fingerprint → `IDEMPOTENCY_CONFLICT`；异 key → `MEMORY_INVALID_INPUT`。

`update` 闭集：`memoryRef`、`expectedRevision`、`idempotencyKey`，可选 `kind` / `content` / `tags` / `artifactRefs` / `retention`。`current` 必有：`owner`、`scope`、`revision`、`state`，可选 `inputFingerprint` / `lastIdempotencyKey`。`current.owner` 必须 sameOwner runtime；`current.scope` 必须等于本次 scope。`expectedRevision` 整数 `1..2147483647`，禁 `-0`。`expectedRevision !== current.revision` 或 `state!=="active"` → `MEMORY_REVISION_CONFLICT`。同 key 同 fingerprint → replay。同 key 异 fingerprint → `IDEMPOTENCY_CONFLICT`。成功下一 revision=`current.revision+1`。

成功后 **只调一次** 001-INPUT。create 把 `command="create"` + scope + create 字段交给它；update 同理。`MEMORY_CONTENT_TOO_LARGE` 原样上抛。

成功：

```text
{
  status: "accepted",
  owner: runtimeOwner,
  scope,
  state: "active",
  revision,
  inputFingerprint,
  persistIntent: {
    schemaVersion: 1,
    owner, scope, state, revision,
    command, inputFingerprint,
    create 字段或 update 出现的字段 + memoryRef
  }
}
```

replay 的 persistIntent.revision 是 current.revision。无 `createdAt` / `updatedAt`。无 Host 写。

### 1.1 非目标

Host / AtomicStore；002 ports；purge；cursor；改 001-J / 001-INPUT 产品；001-K；001 整页。

## 2. 必要背景与系统边界

ITEM-19 独占 `memory/**` 与 `test/item-19/**`。`memory/domain` 只许同域 domain 或 kernel。`OwnerScope` 只 `import type`。无 `Date`、无 Promise、无 Host。

## 3. 架构位置与调用链

```text
intersectAndPrepareMemoryWriteV1({ runtimeOwner, command, scope, ... })
→ 001-J scope
→ owner 求交
→ CAS
→ 一次 001-INPUT
→ persist-intent
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-J.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-INPUT.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-OWNER.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/memory/domain/owner-cas.ts
packages/sdk/test/fixtures/item-19/owner-cas.v1.json
packages/sdk/test/item-19/p0/owner-cas.test.ts
```

禁止改 001 整页页首为 ready；禁止新建 `001-K`；禁止改 001-A～J / INPUT 产品。fixture `FX-ITEM-19-020`。禁止占用 `FX-ITEM-19-001`～`019`。

求交、CAS、persist-intent 必须留在本 WO 内一起验收。

## 5. Contract

### CTR-ITEM-19-024

**Surface：** `packages/sdk/src/memory/domain/owner-cas.ts#intersectAndPrepareMemoryWriteV1`。无 public export。

**输入 / 输出：** 上列闭集 → accepted persist-intent。

**稳定错误：** `MEMORY_INVALID_INPUT`、`MEMORY_SCOPE_DENIED`、`MEMORY_REVISION_CONFLICT`、`MEMORY_CONTENT_TOO_LARGE`、`IDEMPOTENCY_CONFLICT`。不发 `MEMORY_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-19-020`。不要冻 001-K。

**版本：** `1`。Host 写入 / cursor / 001 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist 到 Store。无 `Date`。

## 7. 验收

`owner-cas.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-020",contractVersion:1,cases:[...]}`。至少：create owner 合法 revision=1；character owner 匹配；character 不匹配 `MEMORY_SCOPE_DENIED`；update revision 冲突；update 成功 revision+1；extra-key；001-INPUT 过大原样；001-J / 001-INPUT 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/owner-cas.test.ts packages/sdk/test/item-19/p0/input.test.ts packages/sdk/test/item-19/p0/scope.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 Host 写入 / cursor / purge，或把 19-001 / 10-002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。不得冻 001-K。
