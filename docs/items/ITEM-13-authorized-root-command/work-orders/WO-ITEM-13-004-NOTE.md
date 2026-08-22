# WO-ITEM-13-004-NOTE Host HOLD inspect 九键 Domain（无 004-C / 无 text / 无 GRIP wrap）

> 本页是 ACT-ITEM-13-004 的 **004-NOTE** 唯一开工入口。实现者只读本页、CTR-ITEM-13-032、已验收 [`004-HOLD`](./WO-ITEM-13-004-HOLD.md) inspect 九键、[`004-A`](./WO-ITEM-13-004-A.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, snapshotVersion, ref, rootRef, operationRef, baseFingerprint, textHash, textLength, status }` → leftover 钉数字 `1` + 闭集字面 + ExactRef + digest 形 + 整数界。**不是** `004-C`。**不是** 004-A 七键。**不是** GRIP 四键。**不是** MATCH wrap。**不是** 内容写。**不是** atomic replace。**不是** 新 command。**不得把 13-004 / 12-005 / 16-001 / 10-003 整页标 ready。** 字母名是 **`NOTE`**。不得用 `C`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-NOTE` / `CTR-ITEM-13-032` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/1`（P2 later：`legal-min` 与 `fingerprints-unequal` 同形）；focused 17/17；主 Session 回归 33/33；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validatePatchProposalSnapshotV1`。**不覆盖** 004-A 产品 / HOLD 表 / GRIP / persist twin / 004 整页 |
| 已完成前置 | `WO-ITEM-13-004-HOLD` `done`。inspect 九键已写死 |
| 直接后继 | leftover 内容写 / atomic replace / Host commit 仍 forbidden。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` HOLD inspect 九键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` HOLD inspect 九键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` `004-C` / 内容写 / atomic replace / Host commit | **out of scope** |
| `03` 13-004 / 12-005 整页 | **out of scope** |

本页关闭 13-004 leftover 的 **HOLD inspect 九键 Domain** 半边。不把 004 标 ready。禁止独立 `{ ref }` wrap。禁止抽出 004-A。禁止发明 `PATCH_NOTE_INVALID`。禁止 `004-C`。禁止占用 `FX-ITEM-13-005`。

**为什么能冻：** HOLD 已写死 inspect 九键 `schemaVersion, snapshotVersion, ref, rootRef, operationRef, baseFingerprint, textHash, textLength, status`，`snapshotVersion="patch-proposal-v1"`，`ref.kind="patch-proposal"`，`ref.revision=1`，`ref.id` 以 `"proposal:"` 开头，`status=held|revoked`，`textLength` 为 text 字节 `0..1048576`，两枚 fingerprint 都是 `sha256:` 原样绑定。inspect **不含** text。本刀只把该九键收成闭集编译器。

**为什么不是 004-C：** `004-C` 会再冻 004-A 七键 persist 双胞胎（含 `patch` text）。本刀无 `patch` / `targetRef` / `idempotencyKey`，有 `snapshotVersion` / `ref` / `textHash` / `textLength` / `status`。004-A 合法七键对本刀非法。本刀合法九键对 004-A 非法。禁止调用 `compilePreparePatchIntentV1`。

**为什么不是 GRIP：** GRIP 根是四键且 `status` 仅 `"held"`。本刀九键允许 `revoked`。GRIP 合法四键对本刀非法。本刀合法九键对 GRIP 非法。禁止调用 `validatePatchProposalHeldFactV1`。

## 1. 功能与目标

`packages/sdk/src/agent/domain/patch-proposal-snapshot.ts#validatePatchProposalSnapshotV1`。无 public export。

```text
validatePatchProposalSnapshotV1(input)
→ 根九键
→ leftover 钉 schemaVersion=1、snapshotVersion="patch-proposal-v1"
→ leftover 钉 ref ExactRef "patch-proposal" revision=1、id 以 "proposal:" 开头
→ leftover 钉 rootRef / operationRef ExactRef
→ leftover 钉两枚 sha256: fingerprint（不得互比）
→ leftover 钉 textLength 0..1048576、status held|revoked
→ 冻结九键或 PATCH_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好九键。缺一键 / extra-key / 禁止键 → `PATCH_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `snapshotVersion` leftover 钉 `"patch-proposal-v1"`
- `ref` 三键：`kind==="patch-proposal"`；`id` UTF-8 `1..256` 且 ExactRef 正则且以 `"proposal:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`
- `rootRef` leftover 钉 `ExactRef<"authorized-root">`；revision `1..2147483647` 非 `-0`
- `operationRef` leftover 钉 `ExactRef<"operation">` 同形
- 嵌套 ExactRef 走空 forbidden 集
- `baseFingerprint` 与 `textHash` leftover 钉 `/^sha256:[0-9a-f]{64}$/`。**禁止**要求二者相等。禁止调用 `sha256Digest`
- `textLength` leftover 钉整数 `0..1048576` 非 `-0`。`0` 合法。字符串 `"0"` 非法
- `status` leftover 钉 `"held"` 或 `"revoked"`
- extra `patch` / `text` / `targetRef` / `idempotencyKey` / `path` / `lease` / `execute` / `touch` / `queue` / `grant` / `bytes` / `checkpoint` / `sessionRef` → `PATCH_INVALID`
- 004-A 七键对本刀非法
- GRIP 四键对本刀非法
- MATCH 四键对本刀非法
- 禁止调用 004-A / GRIP / MATCH / HOLD 产品 / `validateExactRef`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 禁止占用 `FX-ITEM-13-005`

### 1.2 非目标

`004-C`；004-A wrap；GRIP wrap；内容写；atomic replace；13-004 整页 ready。

## 2. 必要背景与系统边界

ITEM-13 Domain 落在 `packages/sdk/src/agent/domain/**`。无 `Date`、无 Promise、无 Host。HOLD inspect 九键是 consume-side 形状，不含 text，不是写盘权，也不是 `004-C`。

## 3. 架构位置与调用链

```text
validatePatchProposalSnapshotV1(九键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"PATCH_INVALID" }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-NOTE.md
packages/sdk/src/agent/domain/patch-proposal-snapshot.ts
packages/sdk/test/item-13/p0/patch-proposal-snapshot.test.ts
packages/sdk/test/fixtures/item-13/patch-proposal-snapshot.v1.json
```

禁止改 004-A / HOLD / GRIP / MATCH 产品、`patch_proposal.rs`、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`025` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-026`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `compilePreparePatchIntentV1` / `validatePatchProposalHeldFactV1` / `assert_held`。

与 004-GRIP 正交：GRIP 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-032

**Surface：** `packages/sdk/src/agent/domain/patch-proposal-snapshot.ts#validatePatchProposalSnapshotV1`。无 public export。

**输入 / 输出：** closed 九键 → frozen 同九键或 `{status:"error", code:"PATCH_INVALID"}`。

**稳定错误：** `PATCH_INVALID`。禁止发明 `PATCH_NOTE_INVALID`。禁止发 `QUEUE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-13-026`。不要冻 13-004 / 12-005。不要占用 `FX-ITEM-13-005`。

**版本：** `1`。`004-C` / 004-A wrap / GRIP wrap / 两枚 fingerprint 互比 / 标 004 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不读盘。error 无 text / 绝对路径。

## 7. 验收

`patch-proposal-snapshot.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-026",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 九键 `status=held` `textLength=0` → ok 且冻结
2. `legal-revoked` `status=revoked` → ok
3. 缺 `snapshotVersion` 非法
4. extra `patch` 非法
5. extra `text` 非法
6. 004-A 七键形非法
7. GRIP 四键非法
8. MATCH 四键非法
9. 两枚 fingerprint 合法且可以不相等
10. `schemaVersion` 字符串 `"1"` 非法
11. kind 非 `patch-proposal` 非法
12. 源码不得含 `compilePreparePatchIntentV1` / `validatePatchProposalHeldFactV1` / `validateExactRef` / `sha256Digest` / `assert_held` / `host/` / `new Date`

另：同输入两次相等。`ref.revision=2` 非法。id 不以 `proposal:` 开头非法。`textLength` 字符串 `"0"` 非法。`textLength=1048577` 非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/patch-proposal-snapshot.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 九键 HOLD inspect 信封；无 text；零 I/O
- [x] 不是 `004-C` / 004-A wrap / GRIP wrap / 内容写
- [x] 13-004 / 12-005 整页仍 blocked
- [x] review Blocker/P1=0

## 执行结果

focused 17/17；`ARCHITECTURE_VALID`。`validatePatchProposalSnapshotV1` 闭集九键 leftover 钉；`status=held|revoked`；`textLength=0..1048576`；两枚 fingerprint 不相等仍 ok；004-A 七键 / GRIP 四键 / MATCH 四键 / extra `patch` / extra `text` 均 `PATCH_INVALID`。源码无 `validateExactRef` / `sha256Digest` / `compilePreparePatchIntentV1` / `validatePatchProposalHeldFactV1` / `assert_held` / `host/` / `new Date`。fixture `FX-ITEM-13-026`。未占用 `FX-ITEM-13-005`。13-004 / 12-005 整页仍 blocked。独立复核 ACCEPT，Blocker/P1/P2=`0/0/1`（P2 later）。

## 8. 失败与恢复

需要 `004-C` / leftover 钉 text / 内容写 / 把 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。13-004 整页保持 `incomplete/blocked`。独立复核 `ACCEPT`。P2 later。禁止 `004-C`。
