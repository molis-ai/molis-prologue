# WO-ITEM-12-009-C permission-snapshot persist-intent + exact-ref get

> 本页是 ACT-ITEM-12-009 的 **009-C** 唯一开工入口。实现者只读本页、CTR-ITEM-12-022、已验收 `computePermissionSnapshotContentHashV1`、CTR-ITEM-12-011 已写死 `PublishedPermissionSnapshotV1` / `PermissionSnapshotV1` / relation snapshot 形。这是一份可独立观察的纯 Domain 切片：把已冻 snapshot value 编成 **不带 owner / 不 attach** 的 content persist-intent，再按 exact ref 读回 published candidate。**不得把 12-009 / 12-005 / 10-002 / 07-009 整页标 ready。** 不得 issue / attach / revalidate，不得读 Host，不得占用 `FX-ITEM-12-003` / `FX-ITEM-12-017` / `CTR-ITEM-12-021`。不得让 ITEM-10 把未 attach 的 candidate 当 identity fact。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-009` 切片 `12-009-C` / `CTR-ITEM-12-022` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain persist-intent + exact-ref get。**不覆盖** issue / current / revalidate / 12-009 整页 |
| 已完成前置 | 12-009-A relation **产品不改**；12-009-B hash **产品不改**；009 §4.1 value / publication / get 形已写死 |
| 直接后继 | [`009-D`](./WO-ITEM-12-009-D.md) 切片已 `done`（candidate persist/get）。issue / attach 仍 blocked。12-009 / 10-002 整页仍 blocked |
| 迁移分类 | `全新实现` 已写死 persist/get 形；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 009-A publish/get 形 + 009-B hash + 011 publication/get 字面 | **closed** |
| `02` composition / Host ceiling / island / Start / subset | **out of scope**（`BLOCK-12-009-01/02/04`） |
| `03` current attach / inspect / ITEM-10 verified handoff | **out of scope**（`BLOCK-12-009-01/06`、`BLOCK-10-002-02`） |
| `04` 12-009 / 12-005 / 10-002 / 07-009 整页 | **out of scope** |

本页关闭 12-009 的 **content persist-intent + exact-ref get 半边**。不把 12-009 标 ready。不关闭 `BLOCK-10-002-02`（仍缺 current-binding revalidate / verified handoff）。

**最终验收：`ACCEPT`。** focused 7/7；009-B 回归 5/5；`ARCHITECTURE_VALID`。12-009 / 10-002 整页仍 blocked。`BLOCK-10-002-02` 仍开。

未选另外两半边：`issue` 信封仍要 `compositionRef` kind，属 01；revalidate 纯函数若收“当前 source digest”会提前冻 01/02/04 exact fixture，若对 current binding 动手则属 01/06。二者都还被外国 owner 卡住。

## 1. 功能与目标

009-A 已能对任意 codec 做 typed publish/get。009-B 已能对已冻 value 算出 `hash` 与 `ref.id=hash`。仓库里还没有把二者接成 **candidate content row**：issue 不能在此刀出现，因为 caller 不得自报权威 digest，且 composition/Host/island 仍未 accepted。

本刀只做 Domain 编译与 exact-ref 读回。caller 自报的 binding 只用于编 persist-intent / 重算 hash，**不是** source 权威，也不是 context current。成功 persist-intent 只产生 `PublishedPermissionSnapshotV1`（`candidateRef` / `contentHash`）。成功 get 只产生 `PermissionSnapshotV1`。二者都不得长成 `VerifiedPermissionSnapshotV1`。ITEM-10 不得消费本刀输出。

根闭集：

1. `compilePermissionSnapshotPersistIntentV1({schemaVersion,value})`
2. `readPermissionSnapshotExactRefV1({schemaVersion,ref,snapshot})`

`schemaVersion` 必须为 `1`。`value` 交给已验收 009-B；009-B 失败则本刀原样 `SNAPSHOT_INVALID`，无 persist、无 get。

persist-intent 成功闭集恰好 4 键，递归 freeze：

`schemaVersion, snapshotCommit, ruleSetBindings, publication`

`snapshotCommit` 恰好 8 键，**无** `owner` / `codec` 函数 / `leaseKey` / `leaseFence` / `current`：

- `kind="permission-snapshot"`
- `id=hash`
- `expectedRevision=0`
- `value`：009-B 收过的 frozen value
- `codecId="permission-snapshot-value-v1"`
- `codecVersion=1`
- `idempotencyKey=hash`
- `inputFingerprint=hash`

`ruleSetBindings` 从收过的 `value.ruleSets` 投影：每项恰好 `{ruleSetRef,contentDigest}`，`ruleSetRef=sourceRef`。009-B 已按 exact ref tuple 排序并 collapse；本刀保持该序，不二次发明 sort。空 `ruleSets` → 空 bindings。条数 `0..1024`；超界 `SNAPSHOT_INVALID`。

`publication` 恰好 CTR-ITEM-12-011 `PublishedPermissionSnapshotV1`：`schemaVersion=1`、`publicationVersion="permission-snapshot-publication-v1"`、`candidateRef={kind:"permission-snapshot",id:hash,revision:1}`、`contentHash=hash`。禁止输出 `ref`/`hash` 这种 verified 形。

exact-ref get 的 `snapshot` 恰好 009-A typed get 的 snapshot 五键：`ref,codecId,codecVersion,value,valueDigest`。必须：

1. 请求 `ref` 与 `snapshot.ref` 逐字段相同，且 `kind="permission-snapshot"`、`revision=1`
2. `codecId/codecVersion` 与上列 persist 字面相同
3. 对 `snapshot.value` 再跑 009-B；`hash` 必须等于 `ref.id` 且等于 `valueDigest`
4. 成功 `{schemaVersion:1,snapshotVersion:"permission-snapshot-v1",ref,hash,value}`，递归 freeze

extra-key / `current` / `verified` / `contextRef` / `issue` / `revalidate` / `attach` / `latest` / `owner` / `execute` / `path` / `origin` / `grant` / `fence` / `lease` = `SNAPSHOT_INVALID`。不读 Port、不读 Host、不写 store。

### 1.1 非目标

`issue({compositionRef})`；context attach/replace/`inspect`；revalidate / verified handoff；改 009-A / 009-B 产品；发明 Host semantic digest；冻 composition / island / Start / `contextRef` kind；`PERMISSION_SNAPSHOT_*` service 错误矩阵；12-009 / 10-002 / 12-005 / 07-009 整页；005-C Host-private lease 表。

## 2. 必要背景与系统边界

Architecture §9 要单数 permission snapshot hash；§10 把 content row 与 context current 拆开。CTR-ITEM-12-011 已写死：publication candidate ≠ current ≠ verified handoff；`get` 不声称 source current 或已 attach。ITEM-12 Domain 只许 kernel / 同域 domain。不 import `agent/**`、`composition/`、`host/`、`model/domain`。不占用 12-005-C 的 Host plugin / sandbox / lease allowlist（`sandbox.rs` / `item_12_sandbox_lease.rs` / `FX-ITEM-12-017` / `CTR-ITEM-12-021`）。

测试里的 `kind:"composition"`、空 island、`startInputOverride=null`、`hostPhysicalCapability.sourceRef=null` 只是 009-B 已用的占位，**不是** 01/02/04 accepted locator / ceiling / island fixture。

## 3. 架构位置与调用链

```text
compilePermissionSnapshotPersistIntentV1({schemaVersion,value})
→ computePermissionSnapshotContentHashV1
→ 投影 ruleSetBindings
→ {snapshotCommit,ruleSetBindings,publication}

readPermissionSnapshotExactRefV1({schemaVersion,ref,snapshot})
→ 核对照片五键与请求 ref
→ computePermissionSnapshotContentHashV1
→ PermissionSnapshotV1
```

未来 `issue` 在 01/02/04 解除后才把 persist-intent 补上 Runtime owner 与 009-A `publish`。本刀不调用 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-12-policy-sandbox/contract.md
docs/items/ITEM-12-policy-sandbox/behavior.md
docs/items/ITEM-12-policy-sandbox/README.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-009.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-009-C.md
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-002.md
packages/sdk/src/policy/domain/permission-snapshot-content.ts
packages/sdk/test/fixtures/item-12/permission-snapshot-content.v1.json
packages/sdk/test/item-12/p0/permission-snapshot-content.test.ts
```

禁止改 009-A / 009-B / 006-A 产品。禁止改 Host plugin / sandbox / lease / Cargo / lock。禁止改 `roadmap.md`。禁止改 005-C allowlist。fixture `FX-ITEM-12-018`。禁止占用 `FX-ITEM-12-001`～`017` 与 `FX-ITEM-12-003`。

数字字面不得下划线。源码不得出现 `https://`、`host/`、`fetch(`、`new Date`。不得扫描 content latest，不得发明 current。

## 5. Contract

### CTR-ITEM-12-022

**Surface：** `packages/sdk/src/policy/domain/permission-snapshot-content.ts#compilePermissionSnapshotPersistIntentV1` 与 `#readPermissionSnapshotExactRefV1`。无 public export。

**输入 / 输出：** persist `{schemaVersion,value}` → `{schemaVersion,snapshotCommit,ruleSetBindings,publication}`。get `{schemaVersion,ref,snapshot}` → `PermissionSnapshotV1`。

**稳定错误：** `SNAPSHOT_INVALID`。不实现 `PERMISSION_SNAPSHOT_*`。

**Mock / 消费方：** focused `FX-ITEM-12-018`。不要冻 12-009 / 10-002 / 12-005 / 07-009 整页。不要关 `BLOCK-10-002-02`。ITEM-10 不得把 `publication` 当 identity fact。

**版本：** `1`。issue / attach / revalidate / 改 publication 形 / 12-009 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret、Clock、Store。同输入两次 persist-intent 逐字段相同。get 不声明 current。publication 与 verified 结构不兼容。

## 7. 验收

`permission-snapshot-content.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-12-018",contractVersion:1,cases:[...]}`。至少：合法 persist 出 `candidateRef.id===contentHash` 且 `revision===1`；extra-key 写 0；hardDeny 错 digest 非法；persist 后再 exact-ref get 得同一 value/hash/ref；请求 ref 与 snapshot.ref 不一致非法。组合：12-009-B 回归仍绿。legal value 可复用 009-B 测试占位，不得把那些 kind 写成 01/02/04 accepted fixture。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/permission-snapshot-content.test.ts packages/sdk/test/item-12/p0/permission-snapshot-hash.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 issue / attach / 发明 current / 让 ITEM-10 自签 digest / 改 07/08/17/18/20 context owner / 把 12-009 / 10-002 / 12-005 / 07-009 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。12-009 / 10-002 整页保持 blocked。
