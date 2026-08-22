# WO-ITEM-13-004-WALK Host PATH 五键 fact Domain（无 PATH wrap / 无 NOTE wrap / 无 004-C）

> 本页是 ACT-ITEM-13-004 的 **004-WALK** 唯一开工入口。实现者只读本页、CTR-ITEM-13-034、已验收 [`004-PATH`](./WO-ITEM-13-004-PATH.md) 成功五键、[`004-NOTE`](./WO-ITEM-13-004-NOTE.md) / [`004-GRIP`](./WO-ITEM-13-004-GRIP.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, snapshotVersion, rootRef, kind, status }` → leftover 钉数字 `1` + 闭集字面 + identity + `status="asserted"`。**不是** PATH 九键输入。**不是** NOTE 九键。**不是** GRIP 四键。**不是** `004-C`。**不是** 内容写。**不是** atomic replace。**不是** 新 command。**不得把 13-004 / 12-005 整页标 ready。** 字母名是 **`WALK`**。不得用 `C`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-WALK` / `CTR-ITEM-13-034` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/1`（P2 later：README 执行列在 ACCEPT 前仍 `ready`）；focused 13/13；主 Session 回归 28/28；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateWritePathFactV1`。**不覆盖** PATH 产品 / NOTE / GRIP / 004 整页 |
| 已完成前置 | `WO-ITEM-13-004-PATH` `done`。成功五键已写死 |
| 直接后继 | leftover 内容写 / atomic replace 仍 forbidden。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` PATH 成功五键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` PATH 成功五键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` PATH wrap / `004-C` / 内容写 / atomic replace | **out of scope** |
| `03` 13-004 / 12-005 整页 | **out of scope** |

本页关闭 13-004 leftover 的 **PATH 成功五键 Domain** 半边。不把 004 标 ready。禁止独立 `{ ref }` wrap。禁止抽出 PATH 九键输入。禁止发明 `PATCH_WALK_INVALID`。禁止 `004-C`。禁止占用 `FX-ITEM-13-005`。

**为什么能冻：** PATH 已写死成功五键 `schemaVersion, snapshotVersion, rootRef, kind, status`，`snapshotVersion="write-path-v1"`，`kind` 仅 `"file"` / `"absent-leaf"`，`status` 仅 `"asserted"`，`rootRef` 回显 PATH 输入（`kind="authorized-root"`，id UTF-8 `1..256` 无 NUL，revision `1..2147483647`）。该 fact 不能授权写盘。本刀只把该五键收成闭集编译器。

**为什么不是 PATH wrap：** PATH 根是九键输入（含 `relativeSegments` / `leaseRef` / `mode`）。本刀只有五键输出。PATH 合法九键对本刀非法。本刀合法五键对 PATH 非法。禁止调用 `assert_write_path_with_lease`。

**为什么不是 NOTE / GRIP / 004-C：** NOTE 九键有 `snapshotVersion="patch-proposal-v1"` 与 `textHash`。GRIP 四键 `status="held"`。004-A 七键含 `patch`。三者合法根对本刀非法。

## 1. 功能与目标

`packages/sdk/src/agent/domain/write-path-fact.ts#validateWritePathFactV1`。无 public export。

```text
validateWritePathFactV1(input)
→ 根五键
→ leftover 钉 schemaVersion=1、snapshotVersion="write-path-v1"
→ leftover 钉 rootRef 三键 identity（无 ExactRef 正则）
→ leftover 钉 kind=file|absent-leaf、status="asserted"
→ 冻结五键或 PATCH_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好五键。缺一键 / extra-key / 禁止键 → `PATCH_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `snapshotVersion` leftover 钉 `"write-path-v1"`
- `rootRef` 三键：`kind==="authorized-root"`；`id` 非空 string，UTF-8 `1..256`，无 NUL（**不**发明 ExactRef 正则，PATH Host `owner_part`）；`revision` 整数 `1..2147483647` 非 `-0`
- `kind` leftover 钉 `"file"` 或 `"absent-leaf"`
- `status` leftover 钉 `"asserted"`。其它字面非法
- extra `relativeSegments` / `leaseRef` / `mode` / `targetFingerprint` / `idempotencyKey` / `ref` / `textHash` / `patch` / `text` / `path` / `lease` / `execute` / `touch` / `queue` → `PATCH_INVALID`
- PATH 九键对本刀非法
- NOTE 九键对本刀非法
- GRIP 四键对本刀非法
- MATCH 四键对本刀非法
- 禁止调用 PATH / NOTE / GRIP / `validateExactRef` / `sha256Digest` / `assert_active` / `assert_path`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 禁止占用 `FX-ITEM-13-005`

### 1.2 非目标

PATH 产品；NOTE wrap；`004-C`；内容写；atomic replace；13-004 整页 ready。

## 2. 必要背景与系统边界

ITEM-13 Domain 落在 `packages/sdk/src/agent/domain/**`。无 `Date`、无 Promise、无 Host。五键 fact 不是写盘权，也不是 `004-C`。

## 3. 架构位置与调用链

```text
validateWritePathFactV1(五键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"PATCH_INVALID" }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-WALK.md
packages/sdk/src/agent/domain/write-path-fact.ts
packages/sdk/test/item-13/p0/write-path-fact.test.ts
packages/sdk/test/fixtures/item-13/write-path-fact.v1.json
```

禁止改 PATH / NOTE / GRIP / MATCH 产品、`patch_write_path.rs`、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`027` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-028`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validatePatchProposalSnapshotV1` / `validatePatchProposalHeldFactV1` / `assert_write_path_with_lease`。

与 005-MARK 正交：MARK 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-034

**Surface：** `packages/sdk/src/agent/domain/write-path-fact.ts#validateWritePathFactV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen `{schemaVersion:1, snapshotVersion:"write-path-v1", rootRef, kind, status:"asserted"}` 或 `{status:"error", code:"PATCH_INVALID"}`。`kind` 为 `"file"` / `"absent-leaf"`。

**稳定错误：** `PATCH_INVALID`。禁止发明 `PATCH_WALK_INVALID`。禁止发 `QUEUE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-13-028`。不要冻 13-004 / 12-005。不要占用 `FX-ITEM-13-005`。

**版本：** `1`。PATH wrap / `004-C` / leftover 钉非 `asserted` / 标 004 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不 walk。error 无绝对路径。

## 7. 验收

`write-path-fact.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-028",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 五键 `kind=file` `status=asserted` → ok 且冻结
2. `legal-absent-leaf` `kind=absent-leaf` → ok
3. 缺 `snapshotVersion` 非法
4. `status=held` 非法
5. extra `leaseRef` 非法
6. PATH 九键形非法
7. NOTE 九键非法
8. GRIP 四键非法
9. MATCH 四键非法
10. `kind=directory` 非法
11. `schemaVersion` 字符串 `"1"` 非法
12. 源码不得含 `validatePatchProposalSnapshotV1` / `validatePatchProposalHeldFactV1` / `validateExactRef` / `sha256Digest` / `assert_write_path_with_lease` / `host/` / `new Date`

另：同输入两次相等。`rootRef.id` 含 NUL 非法。`rootRef.revision=0` 非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/write-path-fact.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 五键 PATH fact 信封；`status` 仅 `asserted`；零 I/O
- [x] 不是 PATH wrap / NOTE wrap / `004-C` / 内容写
- [x] 13-004 / 12-005 整页仍 blocked
- [x] review Blocker/P1=0

## 执行结果

focused 13/13；`ARCHITECTURE_VALID`。`validateWritePathFactV1` 闭集五键 leftover 钉；`status` 仅 `asserted`；`kind` 仅 `file|absent-leaf`；`status=held` / extra `leaseRef` / PATH 九键 / NOTE 九键 / GRIP 四键 / MATCH 四键 / `kind=directory` / 缺 `snapshotVersion` / `schemaVersion="1"` / `rootRef.id` 含 NUL / `revision=0` 均 `PATCH_INVALID`。源码无 `validatePatchProposalSnapshotV1` / `validatePatchProposalHeldFactV1` / `validateExactRef` / `sha256Digest` / `assert_write_path_with_lease` / `host/` / `new Date`。fixture `FX-ITEM-13-028`。未占用 `FX-ITEM-13-005`。13-004 / 12-005 整页仍 blocked。独立复核 ACCEPT，Blocker/P1/P2=`0/0/1`（P2 later）。

## 8. 失败与恢复

需要 PATH wrap / `004-C` / 内容写 / 把 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。13-004 整页保持 `incomplete/blocked`。独立复核 `ACCEPT`。P2 later。禁止 `004-C`。
