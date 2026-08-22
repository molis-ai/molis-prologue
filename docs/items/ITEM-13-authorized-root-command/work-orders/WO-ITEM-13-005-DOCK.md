# WO-ITEM-13-005-DOCK Host MATCH 六键 fact Domain（无 MATCH wrap / 无 MARK wrap / 无 durable）

> 本页是 ACT-ITEM-13-005 的 **005-DOCK** 唯一开工入口。实现者只读本页、CTR-ITEM-13-040、已验收 [`005-MATCH`](./WO-ITEM-13-005-MATCH.md) 成功六键、[`005-MARK`](./WO-ITEM-13-005-MARK.md) / [`005-PEAK`](./WO-ITEM-13-005-PEAK.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, snapshotVersion, queueRef, proposalRef, baseFingerprint, status }` → leftover 钉数字 `1` + 闭集字面 + 两枚 typed ref + digest 形 + `status="matched"`。**不是** MATCH Host I/O。**不是** MARK 四键。**不是** PEAK 四键。**不是** LOOK 九键。**不是** durable。**不是** BIND/SEAL wrap。**不得把 13-005 / 13-004 整页标 ready。** 禁止占用 `FX-ITEM-13-005`。字母名是 **`DOCK`**。不得用 `B`。不得用 `C`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-005` 切片 `13-005-DOCK` / `CTR-ITEM-13-040` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 14/14；主 Session 回归 29/29；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateQueueProposalMatchFactV1`。**不覆盖** MATCH 产品 / MARK / durable / 005 整页 |
| 已完成前置 | `WO-ITEM-13-005-MATCH` `done`。成功六键已写死 |
| 直接后继 | leftover durable / started / touch 仍开。13-005 整页仍 blocked |
| 迁移分类 | `适配复用` MATCH 成功六键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` MATCH 成功六键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` MATCH wrap / MARK wrap / durable / started | **out of scope** |
| `03` 13-005 / 13-004 整页 | **out of scope** |

本页关闭 13-005 leftover 的 **MATCH 成功六键 Domain** 半边。不把 005 标 ready。不关 durable reclaim。禁止独立 `{ ref }` wrap。禁止抽出 MATCH Host。禁止发明 `QUEUE_DOCK_INVALID`。禁止占用 `FX-ITEM-13-005`。

**为什么能冻：** MATCH 已写死成功六键 `schemaVersion, snapshotVersion, queueRef, proposalRef, baseFingerprint, status`，`snapshotVersion="queue-proposal-match-v1"`，`status` 仅 `"matched"`。`queueRef` / `proposalRef` 回显 inspect，id 前缀 `qitem:` / `proposal:`，`revision=1`。`baseFingerprint` 为 HOLD `sha256:` 原样绑定。本刀只把该六键收成闭集编译器。零 I/O。

**为什么不是 MATCH wrap：** MATCH 产品 inspect 两表 + `assert_head`。本刀无 `idempotencyKey`、无 Host。MATCH 合法四键输入对本刀非法。本刀合法六键对 MARK 非法。禁止调用 `assert_head_held_proposal`。

**为什么不是 dual-required NEW keys：** `queueRef` 与 `proposalRef` 已是 MATCH 成功信封的既有键。对照 INK / MARK。

**为什么不是 MARK / PEAK / LOOK：** MARK 根是输入四键，有 `idempotencyKey` 无 `snapshotVersion`/`status`。PEAK 有 `queueVersion`/`ref`，`status="queued"`。LOOK 九键。三者合法根对本刀非法。

## 1. 功能与目标

`packages/sdk/src/agent/domain/queue-proposal-match-fact.ts#validateQueueProposalMatchFactV1`。无 public export。

```text
validateQueueProposalMatchFactV1(input)
→ 根六键
→ leftover 钉 schemaVersion=1、snapshotVersion="queue-proposal-match-v1"
→ leftover 钉 queueRef / proposalRef 三键 identity + prefix + revision=1
→ leftover 钉 baseFingerprint sha256:、status="matched"
→ 冻结六键或 PATCH_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好六键。缺一键 / extra-key / 禁止键 → `PATCH_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `snapshotVersion` leftover 钉 `"queue-proposal-match-v1"`
- `queueRef` 三键：`kind==="file-mutation-queue-item"`；`id` 非空 string，UTF-8 `1..256`，无 NUL，且以 `"qitem:"` 开头（**不**发明 ExactRef 正则，MATCH Host `owner_part`）；`revision` leftover 钉 `Object.is(..., 1)`
- `proposalRef` 三键：`kind==="patch-proposal"`；id 同形且以 `"proposal:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`
- `baseFingerprint` leftover 钉 `/^sha256:[0-9a-f]{64}$/`。禁止调用 `sha256Digest`
- `status` leftover 钉 `"matched"`。`queued` / `held` / `written` / `staged` 非法
- extra `idempotencyKey` / `queueVersion` / `ref` / `queuePosition` / `text` / `bytes` / `path` / `lease` / `execute` / `started` / `durable` → `PATCH_INVALID`
- MARK 四键对本刀非法
- PEAK 四键对本刀非法
- LOOK 九键对本刀非法
- INK 五键对本刀非法
- 禁止调用 MATCH / MARK / PEAK / LOOK / `validateExactRef` / `sha256Digest` / `assert_head_held_proposal` / `assert_head`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 禁止占用 `FX-ITEM-13-005`

### 1.2 非目标

MATCH Host I/O；MARK wrap；durable；started；13-005 整页 ready。

## 2–3. 边界与调用链

ITEM-13 Domain 落在 `packages/sdk/src/agent/domain/**`。无 `Date`、无 Promise、无 Host。六键 fact 不是 durable claim 权。

```text
validateQueueProposalMatchFactV1(六键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"PATCH_INVALID" }
```

错误码是 `PATCH_INVALID`（MATCH Host 形状码），不是 `QUEUE_INPUT_INVALID`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-005-DOCK.md
packages/sdk/src/agent/domain/queue-proposal-match-fact.ts
packages/sdk/test/item-13/p0/queue-proposal-match-fact.test.ts
packages/sdk/test/fixtures/item-13/queue-proposal-match-fact.v1.json
```

禁止改 MATCH / MARK / PEAK / LOOK 产品、`patch_queue_match.rs`、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`033` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-034`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateFileMutationQueueMatchInputV1` / `assert_head_held_proposal`。

与 004-LACE 正交：LACE 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-040

**Surface：** `packages/sdk/src/agent/domain/queue-proposal-match-fact.ts#validateQueueProposalMatchFactV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen `{schemaVersion:1, snapshotVersion:"queue-proposal-match-v1", queueRef, proposalRef, baseFingerprint, status:"matched"}` 或 `{status:"error", code:"PATCH_INVALID"}`。

**稳定错误：** `PATCH_INVALID`。禁止发明 `QUEUE_DOCK_INVALID`。禁止发 `QUEUE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-13-034`。不要冻 13-005 / 13-004。不要占用 `FX-ITEM-13-005`。

**版本：** `1`。MATCH wrap / MARK wrap / durable / started / 标 005 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不声明 durable。error 无绝对路径。

## 7. 验收

`queue-proposal-match-fact.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-034",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 六键 `status=matched` → ok 且冻结
2. 缺 `snapshotVersion` 非法
3. `status=queued` 非法
4. extra `idempotencyKey` 非法
5. MARK 四键非法
6. PEAK 四键非法
7. LOOK 九键非法
8. INK 五键非法
9. queueRef kind 非 `file-mutation-queue-item` 非法
10. proposalRef id 不以 `proposal:` 开头非法
11. `schemaVersion` 字符串 `"1"` 非法
12. `queueRef.revision=2` 非法
13. 源码不得含 `assert_head_held_proposal` / `validateFileMutationQueueMatchInputV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`

另：同输入两次相等。queueRef id 不以 `qitem:` 开头非法。digest 非 `sha256:` 非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/queue-proposal-match-fact.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 六键 MATCH fact 信封；`status` 仅 `matched`；零 I/O
- [x] 不是 MATCH wrap / MARK wrap / durable / started
- [x] 13-005 / 13-004 整页仍 blocked
- [x] review Blocker/P1=0

## 执行结果

focused 14/14；`ARCHITECTURE_VALID`。`validateQueueProposalMatchFactV1` 闭集六键 leftover 钉；`status` 仅 `matched`；缺 `snapshotVersion` / `status=queued` / extra `idempotencyKey` / MARK 四键 / PEAK 四键 / LOOK 九键 / INK 五键 / queueRef kind 非 queue-item / proposalRef id 不以 `proposal:` 开头 / `schemaVersion="1"` / `queueRef.revision=2` / queueRef id 不以 `qitem:` 开头 / digest 非 `sha256:` 均 `PATCH_INVALID`。源码无 `assert_head_held_proposal` / `assert_head` / `validateFileMutationQueueMatchInputV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`。fixture `FX-ITEM-13-034`。未占用 `FX-ITEM-13-005`。13-005 / 13-004 整页仍 blocked。独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`。

## 8. 失败与恢复

需要 MATCH wrap / leftover 钉 started / durable / 把 13-005 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。13-005 整页保持 `incomplete/blocked`。独立复核 `ACCEPT`。禁止 `005-B`。
