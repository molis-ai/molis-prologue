# WO-ITEM-13-005-MARK Host MATCH 输入四键 Domain（无 MATCH wrap / 无 PEAK wrap / 无 durable）

> 本页是 ACT-ITEM-13-005 的 **005-MARK** 唯一开工入口。实现者只读本页、CTR-ITEM-13-035、已验收 [`005-MATCH`](./WO-ITEM-13-005-MATCH.md) 输入四键、[`005-PEAK`](./WO-ITEM-13-005-PEAK.md) / [`005-LOOK`](./WO-ITEM-13-005-LOOK.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, queueRef, proposalRef, idempotencyKey }` → leftover 钉数字 `1` + 两枚 typed ref + Host safe-ASCII。**不是** MATCH Host I/O。**不是** PEAK 四键。**不是** LOOK 九键。**不是** MATCH 六键输出。**不是** durable。**不是** BIND/SEAL wrap。**不得把 13-005 / 13-004 整页标 ready。** 禁止占用 `FX-ITEM-13-005`。字母名是 **`MARK`**。不得用 `B`。不得用 `C`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-005` 切片 `13-005-MARK` / `CTR-ITEM-13-035` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 15/15；主 Session 回归 28/28；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateFileMutationQueueMatchInputV1`。**不覆盖** MATCH 产品 / PEAK / durable / 005 整页 |
| 已完成前置 | `WO-ITEM-13-005-MATCH` `done`。输入四键已写死 |
| 直接后继 | leftover durable / started / touch 仍开。13-005 整页仍 blocked |
| 迁移分类 | `适配复用` MATCH 输入四键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` MATCH 输入四键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` MATCH Host wrap / durable / started / BIND/SEAL | **out of scope** |
| `03` 13-005 / 13-004 整页 | **out of scope** |

本页关闭 13-005 leftover 的 **MATCH 输入四键 Domain** 半边。不把 005 标 ready。不关 durable reclaim。禁止独立 `{ ref }` wrap。禁止抽出 MATCH 六键输出。禁止发明 `QUEUE_MARK_INVALID`。禁止占用 `FX-ITEM-13-005`。

**为什么能冻：** MATCH 已写死输入四键 `schemaVersion, queueRef, proposalRef, idempotencyKey`。`queueRef.kind="file-mutation-queue-item"`，id 以 `"qitem:"` 开头，`revision=1`。`proposalRef.kind="patch-proposal"`，id 以 `"proposal:"` 开头，`revision=1`。`idempotencyKey` 为 ITEM-13 Host safe-ASCII。本刀只把该四键收成闭集编译器，不调用 `assert_head` / inspect。

**为什么不是 MATCH wrap：** MATCH 产品是 Host 组合（inspect 两表 + `assert_head` + 六键 `status=matched`）。本刀无 `status` / `baseFingerprint` / `snapshotVersion`。MATCH 合法六键输出对本刀非法。本刀合法四键对 MATCH 输出非法。禁止调用 `assert_head_held_proposal`。

**为什么不是 PEAK / LOOK：** PEAK 根是 `{schemaVersion, queueVersion, ref, status}`。LOOK 根是九键。二者合法根对本刀非法。本刀无 `queueVersion` / `status`。禁止调用 `validateFileMutationQueueHeadFactV1` / `validateFileMutationQueueSnapshotV1`。

**为什么不是 dual-required NEW keys：** `queueRef` 与 `proposalRef` 已是 MATCH 输入闭集的既有键，不是在旧信封上新钉一对互为必填键。

## 1. 功能与目标

`packages/sdk/src/agent/domain/mutation-queue-match-input.ts#validateFileMutationQueueMatchInputV1`。无 public export。

```text
validateFileMutationQueueMatchInputV1(input)
→ 根四键
→ leftover 钉 schemaVersion=1
→ leftover 钉 queueRef / proposalRef 三键 identity + prefix + revision=1
→ leftover 钉 idempotencyKey Host safe-ASCII
→ 冻结四键或 PATCH_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好四键。缺一键 / extra-key / 禁止键 → `PATCH_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `queueRef` 三键：`kind==="file-mutation-queue-item"`；`id` 非空 string，UTF-8 `1..256`，无 NUL，且以 `"qitem:"` 开头（**不**发明 ExactRef 正则，MATCH Host `owner_part`）；`revision` leftover 钉 `Object.is(..., 1)`
- `proposalRef` 三键：`kind==="patch-proposal"`；id 同形且以 `"proposal:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`
- `idempotencyKey` leftover 钉 Host safe-ASCII：UTF-8 `1..256`，`^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`（首字符字母数字；其后允许 `. _ : @ / -`）
- extra `status` / `queueVersion` / `ref` / `baseFingerprint` / `snapshotVersion` / `path` / `lease` / `execute` / `touch` / `started` / `claim` / `durable` / `text` / `bytes` → `PATCH_INVALID`
- PEAK 四键对本刀非法
- LOOK 九键对本刀非法
- MATCH 六键输出对本刀非法
- GRIP 四键对本刀非法
- 禁止调用 MATCH / PEAK / LOOK / BIND / SEAL / `validateExactRef` / `sha256Digest` / `assert_head` / `assert_head_held_proposal`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 禁止占用 `FX-ITEM-13-005`

### 1.2 非目标

MATCH Host I/O；PEAK wrap；durable；started；13-005 整页 ready。

## 2. 必要背景与系统边界

ITEM-13 Domain 落在 `packages/sdk/src/agent/domain/**`。无 `Date`、无 Promise、无 Host。四键输入不是 durable claim 权，也不是 MATCH 执行权。

## 3. 架构位置与调用链

```text
validateFileMutationQueueMatchInputV1(四键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"PATCH_INVALID" }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-005-MARK.md
packages/sdk/src/agent/domain/mutation-queue-match-input.ts
packages/sdk/test/item-13/p0/mutation-queue-match-input.test.ts
packages/sdk/test/fixtures/item-13/mutation-queue-match-input.v1.json
```

禁止改 MATCH / PEAK / LOOK / BIND / SEAL 产品、`patch_queue_match.rs`、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`028` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-029`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateFileMutationQueueHeadFactV1` / `validateFileMutationQueueSnapshotV1` / `assert_head_held_proposal`。

与 004-WALK 正交：WALK 不改本 allowlist。错误码是 `PATCH_INVALID`（MATCH Host 形状码），不是 `QUEUE_INPUT_INVALID`。

## 5. Contract

### CTR-ITEM-13-035

**Surface：** `packages/sdk/src/agent/domain/mutation-queue-match-input.ts#validateFileMutationQueueMatchInputV1`。无 public export。

**输入 / 输出：** closed 四键 → frozen `{schemaVersion:1, queueRef, proposalRef, idempotencyKey}` 或 `{status:"error", code:"PATCH_INVALID"}`。

**稳定错误：** `PATCH_INVALID`。禁止发明 `QUEUE_MARK_INVALID`。禁止发 `QUEUE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-13-029`。不要冻 13-005 / 13-004。不要占用 `FX-ITEM-13-005`。

**版本：** `1`。MATCH wrap / PEAK wrap / durable / started / 标 005 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不声明 durable。error 无绝对路径。

## 7. 验收

`mutation-queue-match-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-029",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 四键 → ok 且冻结
2. 缺 `idempotencyKey` 非法
3. extra `status` 非法
4. PEAK 四键非法
5. LOOK 九键非法
6. MATCH 六键输出非法
7. GRIP 四键非法
8. queueRef kind 非 `file-mutation-queue-item` 非法
9. proposalRef id 不以 `proposal:` 开头非法
10. `schemaVersion` 字符串 `"1"` 非法
11. `queueRef.revision=2` 非法
12. 源码不得含 `validateFileMutationQueueHeadFactV1` / `validateFileMutationQueueSnapshotV1` / `validateExactRef` / `sha256Digest` / `assert_head_held_proposal` / `host/` / `new Date`

另：同输入两次相等。idempotencyKey 含空格非法。queueRef id 不以 `qitem:` 开头非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/mutation-queue-match-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 四键 MATCH 输入信封；零 I/O
- [x] 不是 MATCH wrap / PEAK wrap / durable / started
- [x] 13-005 / 13-004 整页仍 blocked
- [x] review Blocker/P1=0

## 执行结果

focused 15/15；`ARCHITECTURE_VALID`。`validateFileMutationQueueMatchInputV1` 闭集四键 leftover 钉；缺 `idempotencyKey` / extra `status` / PEAK 四键 / LOOK 九键 / MATCH 六键输出 / GRIP 四键 / queueRef kind 非 queue-item / proposalRef id 不以 `proposal:` 开头 / `schemaVersion="1"` / `queueRef.revision=2` / queueRef id 不以 `qitem:` 开头 / idempotencyKey 含空格均 `PATCH_INVALID`。源码无 `validateFileMutationQueueHeadFactV1` / `validateFileMutationQueueSnapshotV1` / `validateExactRef` / `sha256Digest` / `assert_head_held_proposal` / `assert_head` / `host/` / `new Date`。fixture `FX-ITEM-13-029`。未占用 `FX-ITEM-13-005`。13-005 / 13-004 整页仍 blocked。独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`。

## 8. 失败与恢复

需要 MATCH wrap / leftover 钉 started / durable / 把 13-005 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。13-005 整页保持 `incomplete/blocked`。独立复核 `ACCEPT`。禁止 `005-B`。
