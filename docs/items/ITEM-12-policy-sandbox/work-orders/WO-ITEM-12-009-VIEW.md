# WO-ITEM-12-009-VIEW PermissionSnapshot `{ref,hash,value}` 自洽信封 Domain（调用 009-B / 无 current）

> 本页是 ACT-ITEM-12-009 的 **009-VIEW** 唯一开工入口。实现者只读本页、CTR-ITEM-12-029、公共类型 `PermissionSnapshotV1` 五键、已验收 [`009-B`](./WO-ITEM-12-009-B.md)。这是一份可独立观察的 **Host-无关 Domain 组合**：同一函数内抽出 `{schemaVersion,value}` 调用 `computePermissionSnapshotContentHashV1`，立刻 CAS `hash` 与 `ref`。**不是** revalidate。**不是** current。**不是** HAND。**不是** 009-C get。**不是** `009-E`。**不得把 12-009 / 10-002 / 12-005 整页标 ready。** 不得关 `BLOCK-10-002-02`。字母名是 **`VIEW`**。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-009` 切片 `12-009-VIEW` / `CTR-ITEM-12-029` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 6/6；009-B 5/5；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validatePermissionSnapshotV1`：五键 → 009-B CAS。**不覆盖** revalidate / current / HAND / 12-009 整页 |
| 已完成前置 | `009-B` `done`。**不**等 HAND / current owner |
| 直接后继 | leftover current-binding revalidate 仍开。`BLOCK-10-002-02` 仍开。12-009 / 10-002 整页仍 blocked |
| 迁移分类 | `适配复用` 009-B + CTR-ITEM-12-011 `PermissionSnapshotV1`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 snapshot 自洽 + 009-B CAS | **closed**（本刀组合） |
| `02` current-binding revalidate / HAND / 009-C store get | **out of scope** |
| `03` 12-009 / 10-002 整页 | **out of scope** |

本页关闭 12-009 leftover 的 **PermissionSnapshot 自洽核验** 半边。009-B 不算根上的 `ref/hash`。HAND 不看 `value`。本刀先 009-B 再比对调用方 `ref/hash`。必须调用 `computePermissionSnapshotContentHashV1`。不得复制 009-B 函数体。不得调用 HAND。ITEM-10 仍不得把本刀当 current identity。

**为什么能冻：** `PermissionSnapshotV1` 已写死五键。009-B 已能从 `value` 算出 `ref/hash`。合在一次调用内：调用方声称的 `hash/ref` 必须等于官方 content hash。不读 current。

**为什么不是 HAND：** HAND 四键无 `value`，不能重算。本刀缺 `value` 非法。HAND 合法四键对本刀非法。

**为什么不是 009-C get：** 009-C get 根是 `{schemaVersion,ref,snapshot}` store 记录。本刀根是五键 `PermissionSnapshotV1`。009-C 合法 get 对本刀非法。

## 1. 功能与目标

`packages/sdk/src/policy/domain/permission-snapshot-view.ts#validatePermissionSnapshotV1`。无 public export。

```text
validatePermissionSnapshotV1(input)
→ 根五键 {schemaVersion, snapshotVersion, ref, hash, value}
→ leftover 钉 schemaVersion=1、snapshotVersion="permission-snapshot-v1"
→ computePermissionSnapshotContentHashV1({schemaVersion:1, value})
→ 失败则原样 SNAPSHOT_INVALID，不得声称 CAS 成功
→ computed.hash === input.hash 且 computed.ref 逐字段等于 input.ref
→ 冻结五键 PermissionSnapshotV1
```

- 喂给 009-B 的对象 **只**含 `{schemaVersion,value}`。禁止把 `ref` / `hash` / `snapshotVersion` 放进 009-B 输入
- extra `candidateRef` / `contentHash` / `contextRef` / `current` / `issue` / `revalidate` / `attach` / `owner` / `execute` / `path` → `SNAPSHOT_INVALID`
- HAND 四键对本刀非法
- 009-B 合法 `{schemaVersion,value}` 对本刀非法
- `hash` 或 `ref` 与 009-B 结果不等 → `SNAPSHOT_INVALID`
- 禁止调用 HAND / 009-C / 009-D / `validateExactRef` / `sha256Digest`（hash 只来自 009-B）
- 禁止输出 `candidateRef` / `contentHash` / current
- 不关 `BLOCK-10-002-02`

### 1.2 非目标

revalidate；current；HAND 产品；009-C store；12-009 整页 ready。

## 2–3. 边界与调用链

测试复用 009-B `legalValue()` 姿势：先 009-B 算出 hash/ref，再组五键。Temp 不需要。composition kind 仍是占位，不得写成 01 accepted fixture。

## 4. 允许修改

```text
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-009-VIEW.md
packages/sdk/src/policy/domain/permission-snapshot-view.ts
packages/sdk/test/item-12/p0/permission-snapshot-view.test.ts
packages/sdk/test/fixtures/item-12/permission-snapshot-view.v1.json
```

禁止改 009-A / 009-B / 009-C / 009-D / HAND / public / 42/13 / roadmap。禁止占用 `FX-ITEM-12-001`～`024`，尤其 `003` / `016` / `018` / `023` / `024`。fixture `FX-ITEM-12-025`。数字字面不得下划线。源码必须含 `computePermissionSnapshotContentHashV1`。源码不得含 `revalidate` / `issue(` / `attach` / `validateVerifiedPermissionSnapshotV1`。

与 HAND 正交：HAND 不改本 allowlist。

## 5. Contract

### CTR-ITEM-12-029

**Surface：** `packages/sdk/src/policy/domain/permission-snapshot-view.ts#validatePermissionSnapshotV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen `PermissionSnapshotV1` 或 `SNAPSHOT_INVALID`。必须调用 `computePermissionSnapshotContentHashV1`。

**Mock：** `FX-ITEM-12-025`。不要冻 12-009 / 10-002。不要关 `BLOCK-10-002-02`。

## 6. 行为

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不声明 current。CAS 失败不得返回 `value` 原文泄漏。

## 7. 验收

至少：legal-min 五键 → 与单独 009-B 的 `ref/hash` 相等且带回 `value`；HAND 四键非法；009-B 两键非法；改 `hash` 一位 → `SNAPSHOT_INVALID`；extra `current`/`contextRef` 非法；源码含 `computePermissionSnapshotContentHashV1(` 恰好一次；009-B 回归仍绿。error 无绝对路径。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/permission-snapshot-view.test.ts packages/sdk/test/item-12/p0/permission-snapshot-hash.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 五键自洽；必须调用 009-B；零 I/O
- [x] 不是 revalidate / current / HAND / `009-E`；不关 `BLOCK-10-002-02`
- [x] 12-009 / 10-002 整页仍 blocked
- [x] review Blocker/P1=0

## 执行结果

focused 6/6；009-B 回归 5/5；合计 11/11；`ARCHITECTURE_VALID`。独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`。12-009 / 10-002 整页仍 blocked。`BLOCK-10-002-02` 仍开。

## 8–9

需要 current-binding / 关 `BLOCK-10-002-02` / 标 12-009 ready 时停止。页首已 `ready / done`。整页保持 blocked。不得标 ACCEPT。
