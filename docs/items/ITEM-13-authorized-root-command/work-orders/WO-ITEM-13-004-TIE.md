# WO-ITEM-13-004-TIE Host STAGE 八键 fact Domain（无 STAGE wrap / 无 INK wrap / 无 004-C）

> 本页是 ACT-ITEM-13-004 的 **004-TIE** 唯一开工入口。实现者只读本页、CTR-ITEM-13-038、已验收 [`004-STAGE`](./WO-ITEM-13-004-STAGE.md) 成功八键、[`004-INK`](./WO-ITEM-13-004-INK.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, snapshotVersion, proposalRef, snapshotRef, baseFingerprint, nextFingerprint, nextLogicalSize, status }` → leftover 钉数字 `1` + 闭集字面 + 两枚 typed ref + digest 形 + 整数界 + `status="staged"`。**不是** STAGE Host I/O。**不是** INK 五键。**不是** WALK 五键。**不是** `004-C`。**不是** 新 command。**不得把 13-004 / 12-005 / 16-001 整页标 ready。** 字母名是 **`TIE`**。不得用 `C`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-TIE` / `CTR-ITEM-13-038` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/3`（P2 later：fixture 负例比 INK 窄；kind 用 `!==` 等价 `Object.is`；README 执行列滞后）；focused 14/14；主 Session 回归 29/29；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateStagedPatchFactV1`。**不覆盖** STAGE 产品 / INK / SWAP / 004 整页 |
| 已完成前置 | `WO-ITEM-13-004-STAGE` `done`。成功八键已写死 |
| 直接后继 | leftover secret-scan / Grant / Host commit 仍开。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` STAGE 成功八键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` STAGE 成功八键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` STAGE wrap / INK wrap / `004-C` / 新 command | **out of scope** |
| `03` 13-004 / 12-005 整页 | **out of scope** |

本页关闭 13-004 leftover 的 **STAGE 成功八键 Domain** 半边。不把 004 标 ready。禁止独立 `{ ref }` wrap。禁止抽出 STAGE Host。禁止发明 `PATCH_TIE_INVALID`。禁止 `004-C`。禁止占用 `FX-ITEM-13-005`。本刀不是 `checkpointRef` ready。

**为什么能冻：** STAGE 已写死成功八键 `schemaVersion, snapshotVersion, proposalRef, snapshotRef, baseFingerprint, nextFingerprint, nextLogicalSize, status`，`snapshotVersion="staged-patch-v1"`，`status` 仅 `"staged"`，两枚 ref 回显 inspect，`baseFingerprint`/`nextFingerprint` 为 `sha256:` 原样绑定，`nextLogicalSize` 为 HOLD `textLength` 整数 `0..1048576`。本刀只把该八键收成闭集编译器。零 I/O。**禁止**要求两枚 fingerprint 相等（旧内容 vs 新 textHash）。

**为什么不是 STAGE wrap：** STAGE 产品 inspect 两表并 CAS。本刀无 Host。STAGE 合法四键输入对本刀非法。本刀合法八键对 STAGE 输入非法。禁止调用 `stage_proposal`。

**为什么不是 dual-required NEW keys：** `proposalRef` 与 `snapshotRef` 已是 STAGE 成功信封的既有键。对照 MARK / INK。

**为什么不是 INK / WALK：** INK 五键 `snapshotVersion="held-text-write-v1"` 且 `status="written"`。WALK 五键 `write-path-v1`。二者合法根对本刀非法。本刀八键对 INK 非法。

## 1. 功能与目标

`packages/sdk/src/agent/domain/staged-patch-fact.ts#validateStagedPatchFactV1`。无 public export。

```text
validateStagedPatchFactV1(input)
→ 根八键
→ leftover 钉 schemaVersion=1、snapshotVersion="staged-patch-v1"
→ leftover 钉 proposalRef / snapshotRef 三键 + prefix + revision=1
→ leftover 钉两枚 sha256: fingerprint（不得互比）
→ leftover 钉 nextLogicalSize 0..1048576、status="staged"
→ 冻结八键或 PATCH_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好八键。缺一键 / extra-key / 禁止键 → `PATCH_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `snapshotVersion` leftover 钉 `"staged-patch-v1"`
- `proposalRef` 三键：`kind==="patch-proposal"`；`id` UTF-8 `1..256` 且 ExactRef 正则且以 `"proposal:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`
- `snapshotRef` 三键：`kind==="checkpoint-snapshot"`；id 同形且以 `"snapshot:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`
- 嵌套 ExactRef 走空 forbidden 集。禁止调用 `validateExactRef`
- `baseFingerprint` 与 `nextFingerprint` leftover 钉 `/^sha256:[0-9a-f]{64}$/`。**禁止**要求二者相等。禁止调用 `sha256Digest`
- `nextLogicalSize` leftover 钉整数 `0..1048576` 非 `-0`。`0` 合法。字符串 `"0"` 非法
- `status` leftover 钉 `"staged"`。`written` / `held` / `asserted` 非法
- extra `kind` / `rootRef` / `text` / `bytes` / `path` / `lease` / `execute` / `writeIdempotencyKey` / `idempotencyKey` → `PATCH_INVALID`
- INK 五键对本刀非法
- WALK 五键对本刀非法
- GRIP 四键对本刀非法
- STAGE 四键输入对本刀非法
- 禁止调用 STAGE / INK / SWAP / `sha256Digest` / `stage_proposal`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 禁止占用 `FX-ITEM-13-005`

### 1.2 非目标

STAGE 产品；INK wrap；`004-C`；13-004 整页 ready；`checkpointRef` ready。

## 2. 必要背景与系统边界

ITEM-13 Domain 落在 `packages/sdk/src/agent/domain/**`。无 `Date`、无 Promise、无 Host。八键 fact 不是写盘权，也不是 public commit。

## 3. 架构位置与调用链

```text
validateStagedPatchFactV1(八键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"PATCH_INVALID" }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-TIE.md
packages/sdk/src/agent/domain/staged-patch-fact.ts
packages/sdk/test/item-13/p0/staged-patch-fact.test.ts
packages/sdk/test/fixtures/item-13/staged-patch-fact.v1.json
```

禁止改 STAGE / INK / SWAP / WALK 产品、`staged_patch.rs`、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`031` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-032`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateHeldTextWriteFactV1` / `stage_proposal`。

与 004-INK 正交：INK 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-038

**Surface：** `packages/sdk/src/agent/domain/staged-patch-fact.ts#validateStagedPatchFactV1`。无 public export。

**输入 / 输出：** closed 八键 → frozen 同八键（`status:"staged"`）或 `{status:"error", code:"PATCH_INVALID"}`。

**稳定错误：** `PATCH_INVALID`。禁止发明 `PATCH_TIE_INVALID`。禁止发 `QUEUE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-13-032`。不要冻 13-004 / 12-005。不要占用 `FX-ITEM-13-005`。不是 `checkpointRef` ready。

**版本：** `1`。STAGE wrap / 两枚 fingerprint 互比 / `004-C` / 标 004 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不写盘。error 无绝对路径。

## 7. 验收

`staged-patch-fact.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-032",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 八键 `status=staged` `nextLogicalSize=0` 两枚 fingerprint 不相等 → ok 且冻结
2. 缺 `snapshotVersion` 非法
3. `status=written` 非法
4. extra `text` 非法
5. INK 五键非法
6. WALK 五键非法
7. GRIP 四键非法
8. STAGE 四键输入非法
9. `nextLogicalSize` 字符串 `"0"` 非法
10. `nextLogicalSize=1048577` 非法
11. `schemaVersion` 字符串 `"1"` 非法
12. proposalRef `revision=2` 非法
13. 源码不得含 `stage_proposal` / `validateHeldTextWriteFactV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`

另：同输入两次相等。两枚 fingerprint 可以不相等。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/staged-patch-fact.test.ts
node scripts/check-architecture.mjs --verify-only
```

**执行结果：** focused `staged-patch-fact` 14/14；`ARCHITECTURE_VALID`。独立复核 ACCEPT，Blocker/P1/P2=`0/0/3`（P2 later）。13-004 整页仍 blocked。

### Definition of Done

- [x] 八键 STAGE fact 信封；`status` 仅 `staged`；零 I/O
- [x] 不是 STAGE wrap / INK wrap / `004-C`
- [x] 13-004 / 12-005 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 STAGE wrap / leftover 钉两枚 fingerprint 互比 / 把 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。13-004 整页保持 `incomplete/blocked`。独立复核 `ACCEPT`。P2 later。禁止 `004-C`。
