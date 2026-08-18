# WO-ITEM-12-009-B permission-snapshot content hash + ref↔hash

> 本页是 ACT-ITEM-12-009 的 **009-B** 唯一开工入口。实现者只读本页、CTR-ITEM-12-020、已写死 CTR-ITEM-12-011 preimage、已验收 `sha256Digest` / `canonicalExactRefBytes` / `getCurrentHardDenyCorpus`。这是一份可独立观察的纯 Domain 切片：把已冻结的 snapshot value 编成 content hash，并令 `ref.id=hash`。**不得把 12-009 / 12-005 / 10-002 / 007 / 008 / 03-012 整页标 ready。** 不得 issue / attach / revalidate，不得发明第二 tag，不得占用 `FX-ITEM-12-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-009` 切片 `12-009-B` / `CTR-ITEM-12-020` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `computePermissionSnapshotContentHashV1`。**不覆盖** issue / current / revalidate / 12-009 整页 |
| 已完成前置 | 12-006-A / 12-001-A / 12-001-B / 12-009 §4.1 / 009-A relation **产品不改** |
| 直接后继 | 12-009 / 10-002 整页仍 blocked |
| 迁移分类 | `全新实现` 已写死 frame；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-12-011 preimage / ref↔hash 字面 | **closed** |
| `02` composition/Host/island/current write owner | **out of scope**（`BLOCK-12-009-01/02/04/06`） |
| `03` issue / attach / revalidate / ITEM-10 verified handoff | **out of scope** |
| `04` 12-009 / 12-005 / 10-002 / 007 / 008 / 03-012 整页 | **out of scope** |

本页关闭 12-009 的 **content hash 公式可调用 + ref↔hash 半边**。不把 12-009 标 ready。不关闭 `BLOCK-10-002-02`（仍缺 current-binding revalidate）。

**最终验收：`ACCEPT`。** focused 5/5；001-A 回归 8/8；`ARCHITECTURE_VALID`。12-009 / 10-002 整页仍 blocked。

## 1. 功能与目标

12-009 已写死 preimage，但仓库里没有可调用函数。10-002-A 同构：本刀只算官方 content hash，不声称 current 或 authority。

**persist 根闭集 2 键：** `schemaVersion, value`

`schemaVersion` 必须为 `1`。`value` 是 CTR-ITEM-12-011 `PermissionSnapshotValueV1` 的 12 键闭集。

1. 闭集 decode；非法 `SNAPSHOT_INVALID`，无 SHA
2. `value.snapshotVersion` 必须为 `permission-snapshot-v1`
3. binding：`sourceVersion` 1..64 UTF-8、lower-kebab 且以 `-v<positive integer>` 结尾；`contentDigest` 必须 lowercase `sha256:` + 64 hex
4. `composition.sourceRef` 必填；`hostPhysicalCapability.sourceRef` 允许 `null`；`ruleSets[].sourceRef.kind=permission-rule-set`；island / present Start member 的 `sourceRef` 必填
5. `hardDeny` 必须 **exact** 等于 `getCurrentHardDenyCorpus()` 的 `{schemaVersion:1,sourceVersion:"hard-deny-corpus-v1",sourceRef:null,contentDigest}`
6. `sandboxMode` / `approvalPolicy` 只接受已验收字面
7. list 先按 exact ref tuple（kind、id、revision）code-unit 升序；同 ref+version+digest collapse；同 ref 异 fact = `SNAPSHOT_INVALID`
8. 按 CTR-ITEM-12-011 唯一顺序拼 preimage；`hash=sha256Digest(preimage)`；`ref={kind:"permission-snapshot",id:hash,revision:1}`
9. 成功 `{schemaVersion:1,hash,ref}`，递归 freeze

本刀 **不是** issuer：不读 composition/Host/island owner，不写 store，不 attach current。caller 自报的 binding 只用于编字节；权威签发仍归未解除的 01/02/04/06。

禁止 `JCS` / `encodeCanonicalJsonValueV1`。CAS fingerprint / Clock / Host / path / origin / PolicyReceipt 均为 0。

### 1.1 非目标

`issue` / `get` / `revalidate`；current attach/replace；改 009-A 产品；改 006-A corpus；发明 Host semantic digest；12-009 / 10-002 整页。

## 2. 必要背景与系统边界

Architecture §9 要单数 permission snapshot hash。CTR-ITEM-12-011 已写死 tag `prologue-permission-snapshot-v1\0`、`U32`/`F`/`T`/`X`/`O`/`L`/`D`/`B`/`P` 与 ref↔hash。ITEM-12 Domain 只许 kernel / 同域 domain。不 import `agent/**`、`composition/`、`host/`、`model/domain`。

## 3. 架构位置与调用链

```text
computePermissionSnapshotContentHashV1({schemaVersion,value})
→ decode 12 键 value
→ 核对 hardDeny current
→ 排序/collapse list
→ preimage
→ sha256Digest
→ {hash,ref}
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-12-policy-sandbox/contract.md
docs/items/ITEM-12-policy-sandbox/behavior.md
docs/items/ITEM-12-policy-sandbox/README.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-009.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-009-B.md
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-002.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/policy/domain/permission-snapshot-hash.ts
packages/sdk/test/fixtures/item-12/permission-snapshot-hash.v1.json
packages/sdk/test/item-12/p0/permission-snapshot-hash.test.ts
```

禁止改 009-A / 006-A 产品。fixture `FX-ITEM-12-016`。禁止占用 `FX-ITEM-12-001`～`015` 与 `FX-ITEM-12-003`。

数字字面不得下划线。源码不得出现 `https://`、`host/`、`fetch(`、`new Date`。`validateExactRef` 抛 ADMIN 错误时映射 `SNAPSHOT_INVALID`。

## 5. Contract

### CTR-ITEM-12-020

**Surface：** `packages/sdk/src/policy/domain/permission-snapshot-hash.ts#computePermissionSnapshotContentHashV1`。无 public export。

**输入 / 输出：** `{schemaVersion,value}` → `{schemaVersion:1,hash,ref}`。

**稳定错误：** `SNAPSHOT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-12-016`。不要冻 12-009 / 10-002 整页。不要关 `BLOCK-10-002-02`。

**版本：** `1`。改 tag / 加 JCS / issue / current / 12-009 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不读 Clock。hardDeny 与 current corpus 不一致 = `SNAPSHOT_INVALID`。同输入两次 hash 逐字节相同。

## 7. 验收

至少：合法 value 出 `sha256:` hash 且 `ref.id===hash`、`ref.revision===1`；extra-key 写 0；hardDeny 错 digest 非法；只改 `sandboxMode` 则 hash 变；同输入重跑相同。组合：12-001-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/permission-snapshot-hash.test.ts packages/sdk/test/item-12/p0/sandbox-mode.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 issue / attach / 发明 digest tag / 把 12-009 / 10-002 / 12-005 / 007 / 008 / 03-012 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。12-009 / 10-002 整页保持 blocked。
