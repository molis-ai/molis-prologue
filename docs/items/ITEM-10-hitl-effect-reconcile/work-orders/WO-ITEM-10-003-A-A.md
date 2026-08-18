# WO-ITEM-10-003-A-A issue 信封 + Domain assert_active

> 本页是 ACT-ITEM-10-003-A 的 **A-A** 唯一开工入口。实现者只读本页、CTR-ITEM-10-030、已验收 10-001 `inputHash` 形、已写死 003-A 三元组、ITEM-13 Host safe-ASCII。这是一份可独立观察的组合切片：闭集 issue 信封 + 对已给 snapshot 做 `assert_active` 比较。**不得把 10-003-A / 10-003 / 10-002 / 12-005 / 03-012 / 07-009 整页标 ready。** 不得 mint、不得写 Host 表、不得改 31/10、不得发明 digest、不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-003` 切片 `10-003-A-A` / `CTR-ITEM-10-030` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `compileIssueDispatchFenceIntentV1` + `assertDispatchFenceActiveV1`。**不覆盖** Host mint / Port / ACL / 12-005 lease |
| 已完成前置 | `WO-ITEM-10-001` `done`；`WO-ITEM-02-019` 只关登记；`WO-ITEM-12-008` 姿势已验收 |
| 直接后继 | 003-A 产品表 / 10-003 / 12-005 / 03-012 / 07-009 仍 blocked |
| 迁移分类 | `适配复用` 003-A 三元组 + 12-008 assert 姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 003-A 三元组 + 10-001 `inputHash` 形 + Host idempotency | **closed** |
| `02` Host mint / `HostState` 表 / 02-019 产品接线 | **out of scope** |
| `03` Grant / executorRef / Clock `fencedAt` / snapshot hash | **out of scope** |
| `04` 10-003-A / 12-005 / 03-012 / 07-009 整页 | **out of scope** |

本页关闭 003-A 的 **issue 信封 + Domain assert 比较半边**。Host 产品仍开。不关 `BLOCK-12-005-04`。

**最终验收：`ACCEPT`。** focused 8/8；003-C 回归 8/8；10-001 回归 263/263；`ARCHITECTURE_VALID`。003-A 整页仍 `incomplete/blocked`。不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。

## 1. 功能与目标

003-A 已写死：fence 行只绑 `effectRef` / `effectRevision` / `inputHash`。本刀先把 issue 输入收成冻结信封，再对 caller 给出的 snapshot 做同一 mutex 语义的纯比较。不 mint ref，不声称 Host 权威。

### 1.1 `compileIssueDispatchFenceIntentV1`

根闭集 5 键：`schemaVersion, effectRef, effectRevision, inputHash, idempotencyKey`

- `schemaVersion=1`
- `effectRef`：`validateExactRef(..., "effect")`；Admin 错误收成 `FENCE_INPUT_INVALID`
- `effectRevision`：整数、finite、safe、非 `-0`、`1..2147483647`，且必须等于 `effectRef.revision`
- `inputHash`：`sha256:` + 64 小写 hex，**原样绑定**，不发明预像
- `idempotencyKey`：ITEM-13 Host safe-ASCII，UTF-8 `1..256`，文法 `^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`
- extra-key / `permissionSnapshotHash` / `identityFingerprint` / `requestFingerprint` / `execute` / `path` / `origin` / `fetch` / `grant` / `lease` / `executorRef` / `fencedAt`：`FENCE_INPUT_INVALID`

合法交出冻结 `{schemaVersion:1,effectRef,effectRevision,inputHash,idempotencyKey}`。

### 1.2 `assertDispatchFenceActiveV1`

根闭集 5 键：`schemaVersion, snapshot, effectRef, effectRevision, inputHash`

- `snapshot` 闭集 7 键：`schemaVersion, fenceVersion, ref, effectRef, effectRevision, inputHash, status`
- `fenceVersion` exact `dispatch-fence-v1`
- `ref`：`validateExactRef(..., "dispatch-fence")`
- snapshot 的 `effectRef` / `effectRevision` / `inputHash` 规则同 1.1
- `status` 只接受 `active|revoked`
- 期望三元组规则同 1.1（无 idempotency）
- snapshot 畸形 / extra-key / 禁止键：`FENCE_INPUT_INVALID`，比较=0
- `status=revoked`：`FENCE_REVOKED`，不比较三元组
- `status=active` 且三元组逐项相等：`{status:"ok"}`
- `status=active` 且任一不等：`FENCE_MISMATCH`

不读 Grant / lease / PolicyReceipt。不 persist。无 `Date`。数字字面不得下划线。源码不得出现 `https://`、`host/`、`fetch(`、`prologue-effect-identity-v1`、`prologue-effect-request-v1`。

### 1.3 非目标

Host `DispatchFenceState` / CSPRNG mint / `lib.rs` / ACL / `createTauriDispatchFencePort`；把 31/10 写成 34/11；关 `BLOCK-12-005-04`；改 10-001；占用 `FX-ITEM-10-003`。

## 2. 必要背景与系统边界

ITEM-10 独占 `agent/**` 与 `test/item-10/**`。Domain 只许 kernel 或同域 domain。不得 import `policy/**`。02-019 登记字面量本刀不消费。`BLOCK-10-002-02` 不阻塞。

## 3. 架构位置与调用链

```text
compileIssueDispatchFenceIntentV1(5 键)
→ 冻结 issue 信封

assertDispatchFenceActiveV1({snapshot, 期望三元组})
→ FENCE_REVOKED | FENCE_MISMATCH | ok
```

未来 Host 表只消费这两条，不得再写第二套比较。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A-A.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/domain/dispatch-fence-intent.ts
packages/sdk/test/fixtures/item-10/dispatch-fence-intent.v1.json
packages/sdk/test/item-10/p0/dispatch-fence-intent.test.ts
```

禁止改 10-001 / 003-B / 003-C 产品 / Host / ACL。fixture `FX-ITEM-10-008`。禁止占用 `FX-ITEM-10-001`～`007`。

## 5. Contract

### CTR-ITEM-10-030

**Surface：** `packages/sdk/src/agent/domain/dispatch-fence-intent.ts#compileIssueDispatchFenceIntentV1` 与 `assertDispatchFenceActiveV1`。无 public export。

**输入 / 输出：** 见 §1。成功分别为冻结 issue 信封或 `{status:"ok"}`。

**稳定错误：** `FENCE_INPUT_INVALID`、`FENCE_REVOKED`、`FENCE_MISMATCH`。本刀不发 `FENCE_NOT_FOUND` / `FENCE_AUTHORITY_INVALID` / `FENCE_IDEMPOTENCY_CONFLICT` / `FENCE_UNAVAILABLE` / `FENCE_PROTOCOL_INVALID`（Host 产品才有）。

**Mock / 消费方：** focused `FX-ITEM-10-008`。未来 Host 表。不要冻 003-A 整页。

**版本：** `1`。Host mint / 003-A 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 digest。snapshot 不是权威。

## 7. 验收

`dispatch-fence-intent.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-10-008",contractVersion:1,cases:[...]}`。至少：合法 issue；issue extra-key；assert active 命中；assert mismatch；assert revoked。不把字面 digest 当独立 oracle 写进 fixture（`inputHash` 只作绑定形）。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/dispatch-fence-intent.test.ts packages/sdk/test/item-10/p0/prepare-effect-record.test.ts packages/sdk/test/item-10/p0/state-transitions.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 Host mint / 改 31/10 / 发明 snapshot digest / 把 003-A / 12-005 / 03-012 / 07-009 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。003-A / 10-003 / 12-005 整页保持 blocked。
