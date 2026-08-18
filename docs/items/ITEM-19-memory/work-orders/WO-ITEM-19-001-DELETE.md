# WO-ITEM-19-001-DELETE Memory delete tombstone persist-intent

> 本页是 ACT-ITEM-19-001 的 **001-DELETE** 唯一开工入口。实现者只读本页、CTR-ITEM-19-028、已验收 001-OWNER / 001-E / 001-J。这是一份可独立观察的组合切片：delete fingerprint + owner 求交 + CAS + `tombstoned` persist-intent。**不得冻 `001-K`。** 不得写 Host / AtomicStore，不得 purge，不得改 001-INPUT / 001-OWNER / 003-A 产品，不得把 19-001 / 19-003 / 10-002 / 08-004 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-001` 切片 `19-001-DELETE` / `CTR-ITEM-19-028` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `intersectAndPrepareMemoryDeleteV1`（同一文件内 delete fingerprint）。**不覆盖** Store 写入、purge、scope-delete preview、001 整页 |
| 已完成前置 | `WO-ITEM-19-001-OWNER` / `001-E` / `001-J` `done/accepted` |
| 直接后继 | [`WO-ITEM-19-003-D`](./WO-ITEM-19-003-D.md)。001 / 002 / 003 整页仍 blocked。不得冻 001-K。不得把 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 001-OWNER CAS 姿势 + 001-INPUT 同构 fingerprint + 001-E state；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-OWNER / 001-E / 001-J | **closed** |
| `02` Host AtomicStore / 003 persist | **out of scope** |
| `03` purge / scope-delete preview / 001-K | **out of scope** |
| `04` 19-001 / 003 整页 | **out of scope** |

本页关闭 001 leftover 的 **单条 delete → tombstone persist-intent 半边**。001 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 7/7；001-OWNER 回归 9/9；`ARCHITECTURE_VALID`。001 整页仍 `incomplete/blocked`。不得冻 001-K。

## 1. 功能与目标

同一组 owner / scope / current / exact ref，永远得到同一份 `tombstoned` persist-intent 或稳定拒绝。形状失败则求交=0、CAS=0、fingerprint=0。

根闭集：`runtimeOwner`、`command`、`scope`、`delete`、`current`，可选 `characterOwner` / `sessionOwner`。

- `command` 必须是 `"delete"`
- `runtimeOwner` / scope 求交规则同 001-OWNER
- `delete` 闭集：`memoryRef`、`expectedRevision`、`idempotencyKey`
- `memoryRef` 闭集 `{kind,id,revision}`：`kind="memory"`；id 与 001-OWNER 同构；revision 整数 `1..2147483647`，禁 `-0`
- `expectedRevision` 同构整数；`idempotencyKey` 同 001-OWNER
- `current` 必有：`owner`、`scope`、`revision`、`state`；可选 `inputFingerprint` / `lastIdempotencyKey`
- `current.state` 走一次 001-E；非法字面 `MEMORY_INVALID_INPUT`
- `current.owner` 必须 sameOwner runtime；`current.scope` 必须等于本次 scope；否则 `MEMORY_SCOPE_DENIED`
- **先算一次** delete fingerprint，再 CAS
- fingerprint 写死：tag=`prologue.memory.delete.v1\0`；`encodeCanonicalJsonValueV1({schemaVersion:1,value:{command:"delete",memoryRef},limits})`；`sha256Digest(UTF8(tag)||FRAME(encoded.bytes))`。limits 写死与 001-INPUT 相同。encoder invalid → `MEMORY_INVALID_INPUT`。不含 `expectedRevision` / `idempotencyKey` / owner / purge / permission snapshot
- 同 key 同 fingerprint → replay，revision 不涨，state 保持 `current.state` 对应的已接受 tombstone（见下）
- 同 key 异 fingerprint → `IDEMPOTENCY_CONFLICT`
- `current.state!=="active"` 且不是合法 replay → `MEMORY_REVISION_CONFLICT`
- `expectedRevision!==current.revision` → `MEMORY_REVISION_CONFLICT`
- 成功下一 revision=`current.revision+1`，`state="tombstoned"`
- 不发 `MEMORY_NOT_FOUND`
- 无 `Date`；不 import `host/`、`storage/`、`session/**`、`agent/**`、`persist-memory`
- 不改 001-INPUT / 001-OWNER 产品

成功：

```text
{
  status: "accepted",
  owner, scope,
  state: "tombstoned",
  revision,
  inputFingerprint,
  persistIntent: {
    schemaVersion: 1,
    owner, scope,
    state: "tombstoned",
    revision, command: "delete",
    inputFingerprint,
    memoryRef
  }
}
```

replay 的 `persistIntent.revision` 是 `current.revision`。`memoryRef` 取输入 exact ref。

### 1.1 非目标

Host / AtomicStore；purge；scope-delete preview；改 001-INPUT / OWNER / 003-A 产品；001-K；001 / 003 整页。

## 2. 必要背景与系统边界

ITEM-19 独占 `memory/**` 与 `test/item-19/**`。`memory/domain` 只许同域 domain 或 kernel。单条 delete 先变成 tombstone；purge pipeline 仍归 001 / 003 整页。

## 3. 架构位置与调用链

```text
intersectAndPrepareMemoryDeleteV1({ runtimeOwner, command:"delete", scope, delete, current, ... })
→ 001-J scope
→ owner 求交
→ 一次 delete fingerprint
→ CAS
→ tombstoned persist-intent
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-OWNER.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-DELETE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/memory/domain/delete-cas.ts
packages/sdk/test/fixtures/item-19/delete-cas.v1.json
packages/sdk/test/item-19/p0/delete-cas.test.ts
```

禁止改 001 / 003 整页页首为 ready；禁止新建 `001-K`；禁止改 001-A～J / INPUT / OWNER / 003-A～C 产品。fixture `FX-ITEM-19-024`。禁止占用 `FX-ITEM-19-001`～`023`。

fingerprint、求交、CAS、persist-intent 必须留在本 WO 内一起验收。

## 5. Contract

### CTR-ITEM-19-028

**Surface：** `packages/sdk/src/memory/domain/delete-cas.ts#intersectAndPrepareMemoryDeleteV1`。无 public export。

**输入 / 输出：** 上列闭集 → accepted tombstone persist-intent。

**稳定错误：** `MEMORY_INVALID_INPUT`、`MEMORY_SCOPE_DENIED`、`MEMORY_REVISION_CONFLICT`、`IDEMPOTENCY_CONFLICT`。不发 `MEMORY_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-19-024`。不要冻 001-K。

**版本：** `1`。Store 写入 / purge / 001 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist 到 Store。无 `Date`。无 Promise。

## 7. 验收

`delete-cas.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-024",contractVersion:1,cases:[...]}`。至少：active delete revision+1 且 state=`tombstoned`；同 key replay revision 不涨；extra-key。组合测试再覆盖：revision 冲突；同 key 异 fingerprint `IDEMPOTENCY_CONFLICT`；character owner 不匹配 `MEMORY_SCOPE_DENIED`；001-OWNER 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/delete-cas.test.ts packages/sdk/test/item-19/p0/owner-cas.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 Store 写入 / purge / scope-delete，或把 19-001 / 19-003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 / 003 整页保持 blocked。不得冻 001-K。
