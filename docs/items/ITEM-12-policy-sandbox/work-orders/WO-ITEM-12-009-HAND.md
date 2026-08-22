# WO-ITEM-12-009-HAND VerifiedPermissionSnapshot `{ref,hash}` 信封 Domain（无 current / 无 revalidate）

> 本页是 ACT-ITEM-12-009 的 **009-HAND** 唯一开工入口。实现者只读本页、CTR-ITEM-12-028、公共类型 `VerifiedPermissionSnapshotV1` 四键、已验收 [`009-B`](./WO-ITEM-12-009-B.md) `ref.id=hash` 纪律。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, snapshotVersion, ref, hash }` → leftover 钉数字 `1` + 闭集字面 + ExactRef + PermissionDigest，且 `hash === ref.id`。**不是** revalidate。**不是** current-binding。**不是** 009-C get。**不是** 把 `publication` / candidate 当 identity。**不是** `009-E`。**不是** inspect。**不得把 12-009 / 10-002 / 12-005 / 07-010 / 08-011 整页标 ready。** 不得关 `BLOCK-10-002-02`。字母名是 **`HAND`**。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-009` 切片 `12-009-HAND` / `CTR-ITEM-12-028` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/1`（P2 later）；focused 11/11；`ARCHITECTURE_VALID`；`ref.revision` leftover 钉 `1` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateVerifiedPermissionSnapshotV1`。**不覆盖** revalidate / current / issue / attach / `BLOCK-10-002-02` / 12-009 整页 |
| 已完成前置 | `009-B` / `009-C` / `009-D` `done`。**禁止**调用 009-B / 009-C / 009-D / kernel `validateExactRef` |
| 直接后继 | leftover current-binding revalidate 仍开。`BLOCK-10-002-02` 仍开。12-009 / 10-002 整页仍 blocked |
| 迁移分类 | `适配复用` CTR-ITEM-12-011 `VerifiedPermissionSnapshotV1` + 009-B `ref.id=hash`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 verified `{ref,hash}` 信封 | **closed**（本刀 leftover 钉） |
| `02` current-binding revalidate / source digest / `contextRef` kind | **out of scope**（`BLOCK-12-009-01/02/04/06`、`BLOCK-10-002-02`） |
| `03` 12-009 / 10-002 整页 | **out of scope** |

本页关闭 12-009 leftover 的 **verified handoff 值形状 Domain** 半边。不把 candidate / 009-C get 写成 current。ITEM-10 仍不得把本刀输出当 identity fact。禁止 `009-E`。禁止 inspect。

**为什么能冻：** CTR-ITEM-12-011 已写死 `VerifiedPermissionSnapshotV1` 四键，且故意与 `PublishedPermissionSnapshotV1` 的 `candidateRef/contentHash` 不兼容。009-B 已写死 `ref.id=hash` 与 `sha256:` digest。本刀只把该四键收成闭集编译器。不读 current，不收 source digest，不发明 `contextRef` kind。

**为什么不是 revalidate：** 无 `contextRef`，不 get store，不重算六层 source。缺四键之外的任何键即 `SNAPSHOT_INVALID`。

**为什么不是 009-B 再包一层：** 009-B 根闭集是 `{schemaVersion,value}`。本刀四键对本刀合法、对 009-B 非法。009-B 成功三键 `{schemaVersion,hash,ref}` 缺 `snapshotVersion`，对本刀非法。

## 1. 功能与目标

`packages/sdk/src/policy/domain/permission-snapshot-handoff.ts#validateVerifiedPermissionSnapshotV1`。无 public export。

```text
validateVerifiedPermissionSnapshotV1(input)
→ 根四键
→ leftover 钉 schemaVersion=1、snapshotVersion="permission-snapshot-v1"
→ leftover 钉 ref ExactRef "permission-snapshot" revision=1
→ leftover 钉 hash lowercase sha256: + 64 hex，且 hash === ref.id
→ 冻结四键或 SNAPSHOT_INVALID
```

- extra `value` / `candidateRef` / `contentHash` / `publication` / `contextRef` / `current` / `verified` / `issue` / `revalidate` / `attach` / `owner` / `execute` / `path` → `SNAPSHOT_INVALID`
- 009-B 合法 `{schemaVersion,value}` 对本刀非法
- 009-B 成功三键对本刀非法
- `PermissionSnapshotV1` 五键（含 `value`）对本刀非法
- publication 四键对本刀非法
- 禁止调用 `computePermissionSnapshotContentHashV1` / 009-C / 009-D / `validateExactRef`
- 禁止输出 `value` / `candidateRef` / `contentHash`
- 不关 `BLOCK-10-002-02`

### 1.2 非目标

revalidate；current attach；issue；把本刀当 ITEM-10 identity；12-009 整页 ready。

## 2–3. 边界与调用链

ITEM-12 Domain 只许 kernel / 同域 domain。不 import `agent/**`、`composition/`、`host/`、`model/domain`。测试只读本页 + 009-B 纪律；不得把 composition kind 写成 01 accepted fixture。

## 4. 允许修改

```text
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-009-HAND.md
packages/sdk/src/policy/domain/permission-snapshot-handoff.ts
packages/sdk/test/item-12/p0/permission-snapshot-handoff.test.ts
packages/sdk/test/fixtures/item-12/permission-snapshot-handoff.v1.json
```

禁止改 009-A / 009-B / 009-C / 009-D / VIEW / `lib` public / 42/13 / roadmap。禁止占用 `FX-ITEM-12-001`～`023`，尤其 `003` / `016` / `018` / `023`。fixture `FX-ITEM-12-024`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date`。

与 VIEW 正交：VIEW 不改本 allowlist。

## 5. Contract

### CTR-ITEM-12-028

**Surface：** `packages/sdk/src/policy/domain/permission-snapshot-handoff.ts#validateVerifiedPermissionSnapshotV1`。无 public export。

**输入 / 输出：** closed 四键 → frozen `VerifiedPermissionSnapshotV1` 或 `SNAPSHOT_INVALID`。`hash` leftover 钉等于 `ref.id`。

**Mock：** `FX-ITEM-12-024`。不要冻 12-009 / 10-002。不要关 `BLOCK-10-002-02`。ITEM-10 不得把本刀当 current identity。

## 6. 行为

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不声明 current。

## 7. 验收

至少：legal-min 四键 `hash===ref.id` 且 `snapshotVersion="permission-snapshot-v1"`；缺 `snapshotVersion` 非法；带 `value` 非法；`candidateRef`/`contentHash` 非法；`hash !== ref.id` 非法；非 `sha256:` 非法；`COMMAND` 无关。源码不得含 `computePermissionSnapshotContentHashV1` / `revalidate` / `issue(` / `attach`。error 无绝对路径。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/permission-snapshot-handoff.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 四键 verified 信封；`hash===ref.id`；零 I/O
- [x] 不是 revalidate / current / `009-E`；不关 `BLOCK-10-002-02`
- [x] 12-009 / 10-002 整页仍 blocked
- [x] review Blocker/P1=0

## 执行结果

focused 11/11；`ARCHITECTURE_VALID`。独立复核先报 P1：`ref.revision` 必须钉 `1`。主 Session 已改 `Object.is(revision, 1)` 并加 `revision-not-one` 负例后 11/11。Blocker/P1=`0/0`。P2 later。12-009 / 10-002 整页仍 `incomplete/blocked`。`BLOCK-10-002-02` 仍开。

## 8–9

需要 current-binding / `contextRef` kind / 关 `BLOCK-10-002-02` / 标 12-009 ready 时停止。页首已 `ready / done`。整页保持 blocked。不得标 ACCEPT。
