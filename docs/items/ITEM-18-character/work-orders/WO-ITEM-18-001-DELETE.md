# WO-ITEM-18-001-DELETE Character delete tombstone persist-intent

> 本页是 ACT-ITEM-18-001 的 **001-DELETE** 唯一开工入口。实现者只读本页、CTR-ITEM-18-024、已验收 001-OWNER / 001-B、已裁定 CTR-ITEM-18-023。这是一份可独立观察的组合切片：delete fingerprint + owner CAS + `tombstoned` persist-intent。**不得写 Host / AtomicStore，不得实现 disable，不得改 001-OWNER / 003-A 产品，不得把 18-001 / 18-003 整页标 ready。**

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-001` 切片 `18-001-DELETE` / `CTR-ITEM-18-024` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `intersectAndPrepareCharacterDeleteV1`（同一文件内 delete fingerprint）。**不覆盖** Store 写入、disable 边、001 整页 |
| 已完成前置 | `WO-ITEM-18-001-OWNER` / `001-B` `done/accepted`；CTR-ITEM-18-023 已裁定 |
| 直接后继 | [`WO-ITEM-18-001-DELETE-B`](./WO-ITEM-18-001-DELETE-B.md) 已 `done`。[`WO-ITEM-18-003-D`](./WO-ITEM-18-003-D.md) 已 `done`。001 / 002 / 003 整页仍 blocked。不得把 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 19-001-DELETE CAS 姿势 + 001-OWNER 同构 fingerprint + 001-B state；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-OWNER / 001-B / CTR-023 | **closed** |
| `02` Host AtomicStore / 003 persist | **out of scope** |
| `03` disable 边 / 001 整页 | **out of scope** |
| `04` 18-001 / 003 整页 | **out of scope** |

本页关闭 001 leftover 的 **public delete → tombstone persist-intent 半边**。001 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 6/6；001-OWNER 回归 6/6；`ARCHITECTURE_VALID`。001 整页仍 `incomplete/blocked`。

## 1. 功能与目标

同一组 owner / current / exact ref，永远得到同一份 `tombstoned` persist-intent 或稳定拒绝。

根闭集：`runtimeOwner`、`command`、`delete`、`current`。

- `command` 必须是 `"delete"`
- `runtimeOwner`：闭集 `{appId,ownerSubjectId}`，规则同 001-OWNER
- `delete` 闭集：`characterRef`、`expectedRevision`、`idempotencyKey`
- `characterRef` 闭集 `{kind,id,revision}`：`kind="character"`；id / revision 同 001-OWNER
- `current` 必有：`owner`、`revision`、`state`；可选 `inputFingerprint` / `lastIdempotencyKey`
- `current.state` 走一次 001-B；非法字面 `CHARACTER_INPUT_INVALID`
- `current.owner` 必须 sameOwner runtime，否则 `CHARACTER_INPUT_INVALID`。**不发明** `CHARACTER_SCOPE_DENIED`
- **先算一次** delete fingerprint，再 CAS
- fingerprint 写死：tag=`prologue.character.delete.v1\0`；`encodeCanonicalJsonValueV1({schemaVersion:1,value:{command:"delete",characterRef},limits})`；`sha256Digest(UTF8(tag)||FRAME(encoded.bytes))`。limits 与 001-OWNER 相同。不含 `expectedRevision` / `idempotencyKey` / owner
- 同 key 同 fingerprint → replay，revision 不涨，`state="tombstoned"`
- 同 key 异 fingerprint → `IDEMPOTENCY_CONFLICT`
- `current.state!=="active"` 且不是合法 replay → `CHARACTER_STALE_REVISION`（含 `disabled`）
- `expectedRevision!==current.revision` → `CHARACTER_STALE_REVISION`
- 成功下一 revision=`current.revision+1`，`state="tombstoned"`
- 不发 `CHARACTER_NOT_FOUND`
- 无 `Date`；不 import `host/`、`storage/`、`session/**`、`agent/**`、`memory/**`、`model/domain`、`policy/`
- 不改 001-OWNER / 003-A 产品

成功：

```text
{
  status: "accepted",
  owner,
  state: "tombstoned",
  revision,
  inputFingerprint,
  persistIntent: {
    schemaVersion: 1,
    owner, state: "tombstoned", revision,
    command: "delete", inputFingerprint, characterRef
  }
}
```

replay 的 `persistIntent.revision` 是 `current.revision`。`characterRef` 取输入 exact ref。

### 1.1 非目标

Host / AtomicStore；disable；binding 存在性；改 001-OWNER / 003-A 产品；001 / 003 整页。

## 2. 必要背景与系统边界

ITEM-18 独占 `character/**`。Character 只绑 Runtime owner。public delete 不经 `disabled`。

## 3. 架构位置与调用链

```text
intersectAndPrepareCharacterDeleteV1({ runtimeOwner, command:"delete", delete, current })
→ 001-B state
→ owner
→ 一次 delete fingerprint
→ CAS
→ tombstoned persist-intent
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-OWNER.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-DELETE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/domain/delete-cas.ts
packages/sdk/test/fixtures/item-18/delete-cas.v1.json
packages/sdk/test/item-18/p0/delete-cas.test.ts
```

禁止改 001 / 003 整页页首为 ready。fixture `FX-ITEM-18-018`。禁止占用 `FX-ITEM-18-001`～`017`。

## 5. Contract

### CTR-ITEM-18-024

**Surface：** `packages/sdk/src/character/domain/delete-cas.ts#intersectAndPrepareCharacterDeleteV1`。无 public export。

**输入 / 输出：** 上列闭集 → accepted tombstone persist-intent。

**稳定错误：** `CHARACTER_INPUT_INVALID`、`CHARACTER_STALE_REVISION`、`IDEMPOTENCY_CONFLICT`。不发 `CHARACTER_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-18-018`。不要冻 001 整页。

**版本：** `1`。Store 写入 / disable / 001 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。无 Promise。

## 7. 验收

`delete-cas.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-018",contractVersion:1,cases:[...]}`。至少：active delete revision+1 且 state=`tombstoned`；同 key replay revision 不涨；extra-key。组合测试再覆盖：revision 冲突；`disabled` current → `CHARACTER_STALE_REVISION`；同 key 异 fingerprint；001-OWNER 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/delete-cas.test.ts packages/sdk/test/item-18/p0/owner-cas.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 Store 写入 / disable / 001 整页，或把 18-001 / 18-003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 / 003 整页保持 blocked。
