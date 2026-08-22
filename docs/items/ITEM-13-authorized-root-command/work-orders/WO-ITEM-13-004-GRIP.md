# WO-ITEM-13-004-GRIP Host assert_held 四键 Domain（无 NOTE wrap / 无 004-C / 无内容写）

> 本页是 ACT-ITEM-13-004 的 **004-GRIP** 唯一开工入口。实现者只读本页、CTR-ITEM-13-033、已验收 [`004-HOLD`](./WO-ITEM-13-004-HOLD.md) `assert_held` 四键、[`004-NOTE`](./WO-ITEM-13-004-NOTE.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, snapshotVersion, ref, status }` → leftover 钉数字 `1` + 闭集字面 + ExactRef + `status="held"`。**不是** NOTE 九键。**不是** `004-C`。**不是** 004-A 七键。**不是** FACT / PEAK wrap。**不是** 内容写。**不是** atomic replace。**不得把 13-004 / 12-005 / 16-001 整页标 ready。** 字母名是 **`GRIP`**。不得用 `C`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-GRIP` / `CTR-ITEM-13-033` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 16/16；主 Session 回归 33/33；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validatePatchProposalHeldFactV1`。**不覆盖** NOTE 产品 / HOLD 表 / 004-A / 004 整页 |
| 已完成前置 | `WO-ITEM-13-004-HOLD` `done`。`assert_held` 四键已写死 |
| 直接后继 | leftover 内容写 / atomic replace / Host commit 仍 forbidden。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` HOLD `assert_held` 四键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` HOLD `assert_held` 四键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` NOTE wrap / `004-C` / 内容写 / atomic replace | **out of scope** |
| `03` 13-004 / 12-005 整页 | **out of scope** |

本页关闭 13-004 leftover 的 **Host `assert_held` 四键 Domain** 半边。不把 004 标 ready。禁止独立 `{ ref }` wrap。禁止抽出 NOTE。禁止发明 `PATCH_GRIP_INVALID`。禁止 `004-C`。禁止占用 `FX-ITEM-13-005`。

**为什么能冻：** HOLD 已写死 `assert_held` 成功四键 `schemaVersion, snapshotVersion, ref, status`，`snapshotVersion="patch-proposal-v1"`，`status` 仅 `"held"`，`ref.kind="patch-proposal"`，`revision=1`。该 fact 不能授权写盘。本刀只把该四键收成闭集编译器。

**为什么不是 NOTE：** NOTE 根是九键，且允许 `status=revoked`。本刀只有四键，`status` 只能 `held`。NOTE 合法九键对本刀非法。本刀合法四键对 NOTE 非法。禁止调用 `validatePatchProposalSnapshotV1`。

**为什么不是 004-C / 004-A：** 004-A 根是七键且含 `patch` text。本刀无 `patch`。004-A 合法七键对本刀非法。禁止调用 `compilePreparePatchIntentV1`。

**为什么不是 FACT / PEAK：** FACT `snapshotVersion="checkpoint-snapshot-v1"` 且 `status="ready"`。PEAK 根有 `queueVersion` 无 `snapshotVersion`。二者合法四键对本刀非法。

## 1. 功能与目标

`packages/sdk/src/agent/domain/patch-proposal-held-fact.ts#validatePatchProposalHeldFactV1`。无 public export。

```text
validatePatchProposalHeldFactV1(input)
→ 根四键
→ leftover 钉 schemaVersion=1、snapshotVersion="patch-proposal-v1"
→ leftover 钉 ref ExactRef "patch-proposal" revision=1、id 以 "proposal:" 开头
→ leftover 钉 status="held"
→ 冻结四键或 PATCH_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好四键。缺一键 / extra-key / 禁止键 → `PATCH_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `snapshotVersion` leftover 钉 `"patch-proposal-v1"`
- `ref` 三键：`kind==="patch-proposal"`；`id` UTF-8 `1..256` 且 ExactRef 正则且以 `"proposal:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`
- 嵌套 ExactRef 走空 forbidden 集
- `status` leftover 钉 `"held"`。`revoked` 非法
- extra `rootRef` / `operationRef` / `baseFingerprint` / `textHash` / `textLength` / `patch` / `text` / `targetRef` / `idempotencyKey` / `path` / `lease` / `execute` / `touch` / `queue` / `grant` / `bytes` → `PATCH_INVALID`
- NOTE 九键对本刀非法
- 004-A 七键对本刀非法
- FACT 四键对本刀非法
- PEAK 四键对本刀非法
- MATCH 四键对本刀非法
- 禁止调用 NOTE / 004-A / MATCH / HOLD 产品 / `validateExactRef` / `sha256Digest` / `assert_held`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 禁止占用 `FX-ITEM-13-005`

### 1.2 非目标

NOTE 产品；`004-C`；内容写；atomic replace；13-004 整页 ready。

## 2. 必要背景与系统边界

ITEM-13 Domain 落在 `packages/sdk/src/agent/domain/**`。无 `Date`、无 Promise、无 Host。四键 fact 不是写盘权，也不是 `004-C`。

## 3. 架构位置与调用链

```text
validatePatchProposalHeldFactV1(四键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"PATCH_INVALID" }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-GRIP.md
packages/sdk/src/agent/domain/patch-proposal-held-fact.ts
packages/sdk/test/item-13/p0/patch-proposal-held-fact.test.ts
packages/sdk/test/fixtures/item-13/patch-proposal-held-fact.v1.json
```

禁止改 NOTE / 004-A / HOLD / MATCH 产品、`patch_proposal.rs`、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`026` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-027`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validatePatchProposalSnapshotV1` / `compilePreparePatchIntentV1` / `assert_held`。

与 004-NOTE 正交：NOTE 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-033

**Surface：** `packages/sdk/src/agent/domain/patch-proposal-held-fact.ts#validatePatchProposalHeldFactV1`。无 public export。

**输入 / 输出：** closed 四键 → frozen `{schemaVersion:1, snapshotVersion:"patch-proposal-v1", ref, status:"held"}` 或 `{status:"error", code:"PATCH_INVALID"}`。

**稳定错误：** `PATCH_INVALID`。禁止发明 `PATCH_GRIP_INVALID`。禁止发 `QUEUE_INPUT_INVALID`。禁止发 `CHECKPOINT_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-13-027`。不要冻 13-004 / 12-005。不要占用 `FX-ITEM-13-005`。

**版本：** `1`。NOTE wrap / `004-C` / leftover 钉 `revoked` / 标 004 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不读盘。error 无 text / 绝对路径。

## 7. 验收

`patch-proposal-held-fact.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-027",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 四键 `status=held` → ok 且冻结
2. 缺 `snapshotVersion` 非法
3. `status=revoked` 非法
4. extra `textHash` 非法
5. extra `rootRef` 非法
6. NOTE 九键形非法
7. 004-A 七键非法
8. FACT 四键非法
9. PEAK 四键非法
10. MATCH 四键非法
11. kind 非 `patch-proposal` 非法
12. `schemaVersion` 字符串 `"1"` 非法
13. `ref.revision=2` 非法
14. 源码不得含 `validatePatchProposalSnapshotV1` / `compilePreparePatchIntentV1` / `validateExactRef` / `sha256Digest` / `assert_held` / `host/` / `new Date`

另：同输入两次相等。id 不以 `proposal:` 开头非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/patch-proposal-held-fact.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 四键 `assert_held` 信封；`status` 仅 `held`；零 I/O
- [x] 不是 NOTE wrap / `004-C` / 内容写
- [x] 13-004 / 12-005 整页仍 blocked
- [x] review Blocker/P1=0

## 执行结果

focused 16/16；`ARCHITECTURE_VALID`。`validatePatchProposalHeldFactV1` 闭集四键 leftover 钉；`status` 仅 `held`；`revoked` / extra `textHash` / extra `rootRef` / NOTE 九键 / 004-A 七键 / FACT 四键 / PEAK 四键 / MATCH 四键 / 缺 `snapshotVersion` / kind 非 patch-proposal / `schemaVersion="1"` / `revision=2` / id 不以 `proposal:` 开头均 `PATCH_INVALID`。源码无 `validatePatchProposalSnapshotV1` / `compilePreparePatchIntentV1` / `validateExactRef` / `sha256Digest` / `assert_held` / `host/` / `new Date`。fixture `FX-ITEM-13-027`。未占用 `FX-ITEM-13-005`。13-004 / 12-005 整页仍 blocked。独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`。

## 8. 失败与恢复

需要 NOTE wrap / `004-C` / leftover 钉 `revoked` / 把 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。13-004 整页保持 `incomplete/blocked`。独立复核 `ACCEPT`。禁止 `004-C`。
