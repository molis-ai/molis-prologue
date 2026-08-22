# WO-ITEM-13-004-INK Host SWAP 五键 fact Domain（无 SWAP wrap / 无 WALK wrap / 无 004-C）

> 本页是 ACT-ITEM-13-004 的 **004-INK** 唯一开工入口。实现者只读本页、CTR-ITEM-13-037、已验收 [`004-SWAP`](./WO-ITEM-13-004-SWAP.md) 成功五键、[`004-WALK`](./WO-ITEM-13-004-WALK.md) / [`004-GRIP`](./WO-ITEM-13-004-GRIP.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, snapshotVersion, proposalRef, snapshotRef, status }` → leftover 钉数字 `1` + 闭集字面 + 两枚 typed ref + `status="written"`。**不是** SWAP Host I/O。**不是** WALK 五键。**不是** STAGE 八键。**不是** `004-C`。**不是** 新 command。**不得把 13-004 / 12-005 / 16-001 整页标 ready。** 字母名是 **`INK`**。不得用 `C`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-INK` / `CTR-ITEM-13-037` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/1`（P2 later：README 执行列在 ACCEPT 前仍 `ready`）；focused 15/15；主 Session 回归 29/29；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateHeldTextWriteFactV1`。**不覆盖** SWAP 产品 / WALK / STAGE / 004 整页 |
| 已完成前置 | `WO-ITEM-13-004-SWAP` `done`。成功五键已写死 |
| 直接后继 | leftover secret-scan / Grant / Host commit 仍开。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` SWAP 成功五键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` SWAP 成功五键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` SWAP wrap / WALK wrap / `004-C` / 新 command | **out of scope** |
| `03` 13-004 / 12-005 整页 | **out of scope** |

本页关闭 13-004 leftover 的 **SWAP 成功五键 Domain** 半边。不把 004 标 ready。禁止独立 `{ ref }` wrap。禁止抽出 SWAP Host。禁止发明 `PATCH_INK_INVALID`。禁止 `004-C`。禁止占用 `FX-ITEM-13-005`。本刀不是 `checkpointRef` ready。

**为什么能冻：** SWAP 已写死成功五键 `schemaVersion, snapshotVersion, proposalRef, snapshotRef, status`，`snapshotVersion="held-text-write-v1"`，`status` 仅 `"written"`，`proposalRef.kind="patch-proposal"` 且 id 以 `"proposal:"` 开头 `revision=1`，`snapshotRef.kind="checkpoint-snapshot"` 且 id 以 `"snapshot:"` 开头 `revision=1`。本刀只把该五键收成闭集编译器。零 I/O。

**为什么不是 SWAP wrap：** SWAP 产品是 LOCK + stored_text + rename。本刀无 `writeIdempotencyKey` / 十二键输入。SWAP 合法十二键对本刀非法。本刀合法五键对 SWAP 输入非法。禁止调用 `apply_held_text_atomically`。

**为什么不是 dual-required NEW keys：** `proposalRef` 与 `snapshotRef` 已是 SWAP 成功信封的既有键，不是在旧信封上新钉一对互为必填键。对照 MARK。

**为什么不是 WALK / GRIP / STAGE：** WALK `snapshotVersion="write-path-v1"` 且有 `kind`/`rootRef`。GRIP 四键 `status="held"`。STAGE 八键 `status="staged"`。三者合法根对本刀非法。

## 1. 功能与目标

`packages/sdk/src/agent/domain/held-text-write-fact.ts#validateHeldTextWriteFactV1`。无 public export。

```text
validateHeldTextWriteFactV1(input)
→ 根五键
→ leftover 钉 schemaVersion=1、snapshotVersion="held-text-write-v1"
→ leftover 钉 proposalRef / snapshotRef 三键 + prefix + revision=1
→ leftover 钉 status="written"
→ 冻结五键或 PATCH_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好五键。缺一键 / extra-key / 禁止键 → `PATCH_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `snapshotVersion` leftover 钉 `"held-text-write-v1"`
- `proposalRef` 三键：`kind==="patch-proposal"`；`id` UTF-8 `1..256` 且 ExactRef 正则且以 `"proposal:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`
- `snapshotRef` 三键：`kind==="checkpoint-snapshot"`；id 同形且以 `"snapshot:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`
- 嵌套 ExactRef 走空 forbidden 集。禁止调用 `validateExactRef`
- `status` leftover 钉 `"written"`。`asserted` / `held` / `staged` 非法
- extra `kind` / `rootRef` / `baseFingerprint` / `nextFingerprint` / `text` / `bytes` / `path` / `lease` / `execute` / `writeIdempotencyKey` → `PATCH_INVALID`
- WALK 五键对本刀非法
- GRIP 四键对本刀非法
- STAGE 八键对本刀非法
- SWAP 十二键对本刀非法
- 禁止调用 SWAP / WALK / GRIP / STAGE / `sha256Digest` / `apply_held_text_atomically`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 禁止占用 `FX-ITEM-13-005`

### 1.2 非目标

SWAP 产品；WALK wrap；`004-C`；13-004 整页 ready；`checkpointRef` ready。

## 2. 必要背景与系统边界

ITEM-13 Domain 落在 `packages/sdk/src/agent/domain/**`。无 `Date`、无 Promise、无 Host。五键 fact 不是写盘权，也不是 public commit。

## 3. 架构位置与调用链

```text
validateHeldTextWriteFactV1(五键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"PATCH_INVALID" }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-INK.md
packages/sdk/src/agent/domain/held-text-write-fact.ts
packages/sdk/test/item-13/p0/held-text-write-fact.test.ts
packages/sdk/test/fixtures/item-13/held-text-write-fact.v1.json
```

禁止改 SWAP / WALK / GRIP / STAGE 产品、`patch_swap.rs`、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`030` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-031`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateWritePathFactV1` / `validatePatchProposalHeldFactV1` / `apply_held_text_atomically`。

与 004-TIE 正交：TIE 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-037

**Surface：** `packages/sdk/src/agent/domain/held-text-write-fact.ts#validateHeldTextWriteFactV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen `{schemaVersion:1, snapshotVersion:"held-text-write-v1", proposalRef, snapshotRef, status:"written"}` 或 `{status:"error", code:"PATCH_INVALID"}`。

**稳定错误：** `PATCH_INVALID`。禁止发明 `PATCH_INK_INVALID`。禁止发 `QUEUE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-13-031`。不要冻 13-004 / 12-005。不要占用 `FX-ITEM-13-005`。不是 `checkpointRef` ready。

**版本：** `1`。SWAP wrap / `004-C` / leftover 钉非 `written` / 标 004 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不写盘。error 无绝对路径。

## 7. 验收

`held-text-write-fact.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-031",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 五键 `status=written` → ok 且冻结
2. 缺 `snapshotVersion` 非法
3. `status=asserted` 非法
4. extra `kind` 非法
5. WALK 五键非法
6. GRIP 四键非法
7. STAGE 八键非法
8. SWAP 十二键非法
9. proposalRef kind 非 `patch-proposal` 非法
10. snapshotRef id 不以 `snapshot:` 开头非法
11. `schemaVersion` 字符串 `"1"` 非法
12. `proposalRef.revision=2` 非法
13. 源码不得含 `apply_held_text_atomically` / `validateWritePathFactV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`

另：同输入两次相等。proposalRef id 不以 `proposal:` 开头非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/held-text-write-fact.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 五键 SWAP fact 信封；`status` 仅 `written`；零 I/O
- [x] 不是 SWAP wrap / WALK wrap / `004-C`
- [x] 13-004 / 12-005 整页仍 blocked
- [x] review Blocker/P1=0

## 执行结果

focused 15/15；`ARCHITECTURE_VALID`。`validateHeldTextWriteFactV1` 闭集五键 leftover 钉；`status` 仅 `written`；`asserted` / extra `kind` / WALK 五键 / GRIP 四键 / STAGE 八键 / SWAP 十二键 / 缺 `snapshotVersion` / proposalRef kind 非 patch-proposal / snapshotRef id 不以 `snapshot:` 开头 / `schemaVersion="1"` / `proposalRef.revision=2` / proposalRef id 不以 `proposal:` 开头均 `PATCH_INVALID`。源码无 `apply_held_text_atomically` / `validateWritePathFactV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`。fixture `FX-ITEM-13-031`。未占用 `FX-ITEM-13-005`。13-004 / 12-005 整页仍 blocked。独立复核 ACCEPT，Blocker/P1/P2=`0/0/1`（P2 later）。

## 8. 失败与恢复

需要 SWAP wrap / `004-C` / 把 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。13-004 整页保持 `incomplete/blocked`。独立复核 `ACCEPT`。P2 later。禁止 `004-C`。
