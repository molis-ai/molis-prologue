# WO-ITEM-18-001-ENABLE Character enable persist-intent

> 本页是 ACT-ITEM-18-001 的 **001-ENABLE** 唯一开工入口。实现者只读本页、CTR-ITEM-18-028、已验收 001-DISABLE / 001-B、已裁定 CTR-ITEM-18-023。这是一份可独立观察的组合切片：enable fingerprint + owner CAS + `active` persist-intent。**不得写 Host / AtomicStore，不得实现 `disabled→tombstoned`，不得改 public delete 边，不得改 001-DISABLE / 001-DELETE / 003-E 产品，不得把 18-001 / 18-003 整页标 ready。**

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-001` 切片 `18-001-ENABLE` / `CTR-ITEM-18-028` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `intersectAndPrepareCharacterEnableV1`（同一文件内 enable fingerprint）。**不覆盖** Store 写入、`disabled→tombstoned`、001 整页 |
| 已完成前置 | `WO-ITEM-18-001-DISABLE` / `001-B` `done/accepted`；CTR-ITEM-18-023 已裁定 |
| 直接后继 | [`WO-ITEM-18-003-F`](./WO-ITEM-18-003-F.md) 已 `done`。001 / 002 / 003 整页仍 blocked。不得把 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 001-DISABLE CAS 姿势 + 001-OWNER 同构 fingerprint + 001-B state；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-DISABLE / 001-B / CTR-023 | **closed** |
| `02` Host AtomicStore / 003 persist | **out of scope** |
| `03` `disabled→tombstoned` / public `enable()` | **out of scope** |
| `04` 18-001 / 003 整页 | **out of scope** |

本页关闭 001 leftover 的 **`disabled → active` persist-intent 半边**。001 整页仍 blocked。Host execute / 008 航海词 / 007-009 求交仍开，本页不解。

**最终验收：`ACCEPT`。** focused 6/6；001-DISABLE 回归 6/6；`ARCHITECTURE_VALID`。001 整页仍 `incomplete/blocked`。

## 1. 功能与目标

同一组 owner / current / exact ref，永远得到同一份 `active` persist-intent 或稳定拒绝。

根闭集：`runtimeOwner`、`command`、`enable`、`current`。

- `command` 必须是 `"enable"`
- `runtimeOwner`：闭集 `{appId,ownerSubjectId}`，规则同 001-OWNER
- `enable` 闭集：`characterRef`、`expectedRevision`、`idempotencyKey`
- `characterRef` 闭集 `{kind,id,revision}`：`kind="character"`
- `current` 必有：`owner`、`revision`、`state`；可选 `inputFingerprint` / `lastIdempotencyKey`
- `current.state` 走一次 001-B
- `current.owner` 必须 sameOwner runtime，否则 `CHARACTER_INPUT_INVALID`。**不发明** `CHARACTER_SCOPE_DENIED`
- **先算一次** enable fingerprint，再 CAS
- fingerprint 写死：tag=`prologue.character.enable.v1\0`；`encodeCanonicalJsonValueV1({schemaVersion:1,value:{command:"enable",characterRef},limits})`；`sha256Digest(UTF8(tag)||FRAME(encoded.bytes))`。limits 与 001-OWNER 相同。不含 `expectedRevision` / `idempotencyKey` / owner
- 同 key 同 fingerprint → replay，revision 不涨，`state="active"`
- 同 key 异 fingerprint → `IDEMPOTENCY_CONFLICT`
- `current.state!=="disabled"` 且不是合法 replay → `CHARACTER_STALE_REVISION`（含 `active`、`tombstoned`）
- `expectedRevision!==current.revision` → `CHARACTER_STALE_REVISION`
- 成功下一 revision=`current.revision+1`，`state="active"`
- 不发 `CHARACTER_NOT_FOUND`，不发 `CHARACTER_DISABLED`
- 无 `Date`；不 import `host/`、`storage/`、`session/**`、`agent/**`、`memory/**`、`model/domain`、`policy/`
- 不改 001-DISABLE / 001-DELETE / 003-E 产品

成功：

```text
{
  status: "accepted",
  owner,
  state: "active",
  revision,
  inputFingerprint,
  persistIntent: {
    schemaVersion: 1,
    owner, state: "active", revision,
    command: "enable", inputFingerprint, characterRef
  }
}
```

replay 的 `persistIntent.revision` 是 `current.revision`。`characterRef` 取输入 exact ref。

### 1.1 非目标

Host / AtomicStore；`disabled→tombstoned`；public `enable()`；改 001-DISABLE / 001-DELETE；001 / 003 整页。

## 2. 必要背景与系统边界

ITEM-18 独占 `character/**`。CTR-023：public delete 仍是 `active→tombstoned`，不经 disable。本刀只开 `disabled→active`。`tombstoned` 不复活。

## 3. 架构位置与调用链

```text
intersectAndPrepareCharacterEnableV1({ runtimeOwner, command:"enable", enable, current })
→ 001-B state
→ owner
→ 一次 enable fingerprint
→ CAS
→ active persist-intent
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-DISABLE.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-ENABLE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/domain/enable-cas.ts
packages/sdk/test/fixtures/item-18/enable-cas.v1.json
packages/sdk/test/item-18/p0/enable-cas.test.ts
```

禁止改 001 / 003 整页页首为 ready。fixture `FX-ITEM-18-022`。禁止占用 `FX-ITEM-18-001`～`021`。

## 5. Contract

### CTR-ITEM-18-028

**Surface：** `packages/sdk/src/character/domain/enable-cas.ts#intersectAndPrepareCharacterEnableV1`。无 public export。

**输入 / 输出：** 上列闭集 → accepted active persist-intent。

**稳定错误：** `CHARACTER_INPUT_INVALID`、`CHARACTER_STALE_REVISION`、`IDEMPOTENCY_CONFLICT`。不发 `CHARACTER_NOT_FOUND` / `CHARACTER_DISABLED`。

**Mock / 消费方：** focused `FX-ITEM-18-022`。不要冻 001 整页。

**版本：** `1`。Store 写入 / `disabled→tombstoned` / 001 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。无 Promise。

## 7. 验收

`enable-cas.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-022",contractVersion:1,cases:[...]}`。至少：disabled enable revision+1 且 state=`active`；同 key replay revision 不涨；extra-key。组合测试再覆盖：revision 冲突；`tombstoned` current → `CHARACTER_STALE_REVISION`；非 replay 的 `active` current → `CHARACTER_STALE_REVISION`；同 key 异 fingerprint；001-DISABLE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/enable-cas.test.ts packages/sdk/test/item-18/p0/disable-cas.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 Store 写入 / `disabled→tombstoned` / 001 整页，或把 18-001 / 18-003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 / 003 整页保持 blocked。
