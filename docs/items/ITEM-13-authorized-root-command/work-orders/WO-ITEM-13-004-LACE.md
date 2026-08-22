# WO-ITEM-13-004-LACE Host STAGE 输入四键 Domain（无 STAGE wrap / 无 TIE wrap / 无 004-C）

> 本页是 ACT-ITEM-13-004 的 **004-LACE** 唯一开工入口。实现者只读本页、CTR-ITEM-13-039、已验收 [`004-STAGE`](./WO-ITEM-13-004-STAGE.md) 输入四键、[`004-TIE`](./WO-ITEM-13-004-TIE.md) / [`005-MARK`](./WO-ITEM-13-005-MARK.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, proposalRef, snapshotRef, idempotencyKey }` → leftover 钉数字 `1` + 两枚 typed ref + Host safe-ASCII。**不是** STAGE Host I/O。**不是** TIE 八键。**不是** INK 五键。**不是** MARK 四键。**不是** `004-C`。**不是** 新 command。**不得把 13-004 / 12-005 / 16-001 整页标 ready。** 字母名是 **`LACE`**。不得用 `C`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-LACE` / `CTR-ITEM-13-039` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 15/15；主 Session 回归 29/29；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateStagedPatchInputV1`。**不覆盖** STAGE 产品 / TIE / SWAP / 004 整页 |
| 已完成前置 | `WO-ITEM-13-004-STAGE` `done`。输入四键已写死 |
| 直接后继 | leftover secret-scan / Grant / Host commit 仍开。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` STAGE 输入四键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` STAGE 输入四键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` STAGE wrap / TIE wrap / `004-C` / 新 command | **out of scope** |
| `03` 13-004 / 12-005 整页 | **out of scope** |

本页关闭 13-004 leftover 的 **STAGE/RESULT 输入四键 Domain** 半边。不把 004 标 ready。禁止独立 `{ ref }` wrap。禁止抽出 STAGE Host。禁止发明 `PATCH_LACE_INVALID`。禁止 `004-C`。禁止占用 `FX-ITEM-13-005`。本刀不是 `checkpointRef` ready。

**为什么能冻：** STAGE 已写死输入四键 `schemaVersion, proposalRef, snapshotRef, idempotencyKey`。`proposalRef.kind="patch-proposal"`，id 以 `"proposal:"` 开头，`revision=1`。`snapshotRef.kind="checkpoint-snapshot"`，id 以 `"snapshot:"` 开头，`revision=1`。`idempotencyKey` 为 ITEM-13 Host safe-ASCII。Host 用 `owner_part`（UTF-8 `1..256` 无 NUL），**不**发明 ExactRef 正则。本刀只把该四键收成闭集编译器。RESULT 输入同形，不另切。

**为什么不是 STAGE wrap：** STAGE 产品 inspect 两表并 CAS。本刀无 Host、无 `status`/`baseFingerprint`。STAGE 合法八键输出对本刀非法。本刀合法四键对 TIE 非法。禁止调用 `stage_proposal`。

**为什么不是 dual-required NEW keys：** `proposalRef` 与 `snapshotRef` 已是 STAGE 输入闭集的既有键。对照 MARK。

**为什么不是 MARK：** MARK 有 `queueRef` 无 `snapshotRef`。MARK 合法四键对本刀非法。

## 1. 功能与目标

`packages/sdk/src/agent/domain/staged-patch-input.ts#validateStagedPatchInputV1`。无 public export。

```text
validateStagedPatchInputV1(input)
→ 根四键
→ leftover 钉 schemaVersion=1
→ leftover 钉 proposalRef / snapshotRef 三键 identity + prefix + revision=1
→ leftover 钉 idempotencyKey Host safe-ASCII
→ 冻结四键或 PATCH_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好四键。缺一键 / extra-key / 禁止键 → `PATCH_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `proposalRef` 三键：`kind==="patch-proposal"`；`id` 非空 string，UTF-8 `1..256`，无 NUL，且以 `"proposal:"` 开头（**不**发明 ExactRef 正则，STAGE Host `owner_part`）；`revision` leftover 钉 `Object.is(..., 1)`
- `snapshotRef` 三键：`kind==="checkpoint-snapshot"`；id 同形且以 `"snapshot:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`
- `idempotencyKey` leftover 钉 Host safe-ASCII：UTF-8 `1..256`，`^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`
- extra `status` / `snapshotVersion` / `baseFingerprint` / `nextFingerprint` / `queueRef` / `text` / `bytes` / `path` / `lease` / `execute` → `PATCH_INVALID`
- TIE 八键对本刀非法
- INK 五键对本刀非法
- MARK 四键对本刀非法
- WALK 五键对本刀非法
- 禁止调用 STAGE / TIE / INK / MARK / `validateExactRef` / `sha256Digest` / `stage_proposal`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 禁止占用 `FX-ITEM-13-005`

### 1.2 非目标

STAGE 产品；TIE wrap；`004-C`；13-004 整页 ready。

## 2–3. 边界与调用链

ITEM-13 Domain 落在 `packages/sdk/src/agent/domain/**`。无 `Date`、无 Promise、无 Host。

```text
validateStagedPatchInputV1(四键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"PATCH_INVALID" }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-LACE.md
packages/sdk/src/agent/domain/staged-patch-input.ts
packages/sdk/test/item-13/p0/staged-patch-input.test.ts
packages/sdk/test/fixtures/item-13/staged-patch-input.v1.json
```

禁止改 STAGE / TIE / INK / MARK 产品、`staged_patch.rs`、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`032` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-033`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateStagedPatchFactV1` / `stage_proposal`。

与 005-DOCK 正交：DOCK 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-039

**Surface：** `packages/sdk/src/agent/domain/staged-patch-input.ts#validateStagedPatchInputV1`。无 public export。

**输入 / 输出：** closed 四键 → frozen `{schemaVersion:1, proposalRef, snapshotRef, idempotencyKey}` 或 `{status:"error", code:"PATCH_INVALID"}`。

**稳定错误：** `PATCH_INVALID`。禁止发明 `PATCH_LACE_INVALID`。禁止发 `QUEUE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-13-033`。不要冻 13-004 / 12-005。不要占用 `FX-ITEM-13-005`。不是 `checkpointRef` ready。

**版本：** `1`。STAGE wrap / TIE wrap / `004-C` / 标 004 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不写盘。error 无绝对路径。

## 7. 验收

`staged-patch-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-033",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 四键 → ok 且冻结
2. 缺 `idempotencyKey` 非法
3. extra `status` 非法
4. TIE 八键非法
5. INK 五键非法
6. MARK 四键非法
7. WALK 五键非法
8. proposalRef kind 非 `patch-proposal` 非法
9. snapshotRef id 不以 `snapshot:` 开头非法
10. `schemaVersion` 字符串 `"1"` 非法
11. `proposalRef.revision=2` 非法
12. 源码不得含 `stage_proposal` / `validateStagedPatchFactV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`

另：同输入两次相等。idempotencyKey 含空格非法。proposalRef id 不以 `proposal:` 开头非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/staged-patch-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 四键 STAGE 输入信封；零 I/O
- [x] 不是 STAGE wrap / TIE wrap / `004-C`
- [x] 13-004 / 12-005 整页仍 blocked
- [x] review Blocker/P1=0

## 执行结果

focused 15/15；`ARCHITECTURE_VALID`。`validateStagedPatchInputV1` 闭集四键 leftover 钉；缺 `idempotencyKey` / extra `status` / TIE 八键 / INK 五键 / MARK 四键 / WALK 五键 / proposalRef kind 非 `patch-proposal` / snapshotRef id 不以 `snapshot:` 开头 / `schemaVersion="1"` / `proposalRef.revision=2` / proposalRef id 不以 `proposal:` 开头 / idempotencyKey 含空格均 `PATCH_INVALID`。源码无 `stage_proposal` / `validateStagedPatchFactV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date` / `QUEUE_INPUT_INVALID` / `PATCH_LACE_INVALID`。fixture `FX-ITEM-13-033`。未占用 `FX-ITEM-13-005`。13-004 / 12-005 整页仍 blocked。独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`。

## 8. 失败与恢复

需要 STAGE wrap / `004-C` / 把 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。13-004 整页保持 `incomplete/blocked`。独立复核 `ACCEPT`。禁止 `004-C`。
