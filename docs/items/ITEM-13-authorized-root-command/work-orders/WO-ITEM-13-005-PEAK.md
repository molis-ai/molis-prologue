# WO-ITEM-13-005-PEAK Host assert_head 四键 Domain（无 LOOK wrap / 无 MATCH / 无 durable）

> 本页是 ACT-ITEM-13-005 的 **005-PEAK** 唯一开工入口。实现者只读本页、CTR-ITEM-13-031、已验收 [`005-A`](./WO-ITEM-13-005-A.md) `assert_head` 四键、[`005-LOOK`](./WO-ITEM-13-005-LOOK.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, queueVersion, ref, status }` → leftover 钉数字 `1` + 闭集字面 + ExactRef + `status="queued"`。**不是** LOOK 九键。**不是** MATCH。**不是** BIND/SEAL wrap。**不是** durable。**不是** leftover 钉 `started` / `cancelled`。**不是** `005-B`。**不得把 13-005 / 13-004 / 12-005 / 10-003 整页标 ready。** 禁止占用 `FX-ITEM-13-005`。字母名是 **`PEAK`**。不得用 `B`。不得用 `C`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-005` 切片 `13-005-PEAK` / `CTR-ITEM-13-031` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13；主 Session 回归 29/29；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateFileMutationQueueHeadFactV1`。**不覆盖** LOOK 产品 / MATCH / durable / 005 整页 |
| 已完成前置 | `WO-ITEM-13-005-A` `done`。`assert_head` 四键已写死 |
| 直接后继 | leftover durable / started / touch 仍开。13-005 整页仍 blocked |
| 迁移分类 | `适配复用` 005-A `assert_head` 四键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 005-A `assert_head` 四键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` LOOK wrap / MATCH / durable / started / `005-B` | **out of scope** |
| `03` 13-005 / 13-004 整页 | **out of scope** |

本页关闭 13-005 leftover 的 **Host `assert_head` 四键 Domain** 半边。不把 005 标 ready。不关 durable reclaim。禁止独立 `{ ref }` wrap。禁止抽出 LOOK。禁止发明 `QUEUE_PEAK_INVALID`。禁止 leftover 钉 `started`。禁止占用 `FX-ITEM-13-005`。

**为什么能冻：** 005-A 已写死 `assert_head` 成功四键 `schemaVersion, queueVersion, ref, status`，`queueVersion="file-mutation-queue-v1"`，`status` 仅 `"queued"`，`ref.kind="file-mutation-queue-item"`，`revision=1`。该 fact 不能授权写盘。本刀只把该四键收成闭集编译器。

**为什么不是 LOOK：** LOOK 根是九键，且允许 `status=cancelled`。本刀只有四键，`status` 只能 `queued`。LOOK 合法九键对本刀非法。本刀合法四键对 LOOK 非法。禁止调用 `validateFileMutationQueueSnapshotV1`。

**为什么不是 MATCH：** MATCH 根是 `{schemaVersion,queueRef,proposalRef,idempotencyKey}`。本刀无 `proposalRef`。MATCH 合法四键对本刀非法。

## 1. 功能与目标

`packages/sdk/src/agent/domain/mutation-queue-head-fact.ts#validateFileMutationQueueHeadFactV1`。无 public export。

```text
validateFileMutationQueueHeadFactV1(input)
→ 根四键
→ leftover 钉 schemaVersion=1、queueVersion="file-mutation-queue-v1"
→ leftover 钉 ref ExactRef "file-mutation-queue-item" revision=1、id 以 "qitem:" 开头
→ leftover 钉 status="queued"
→ 冻结四键或 QUEUE_INPUT_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好四键。缺一键 / extra-key / 禁止键 → `QUEUE_INPUT_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `queueVersion` leftover 钉 `"file-mutation-queue-v1"`
- `ref` 三键：`kind==="file-mutation-queue-item"`；`id` UTF-8 `1..256` 且 ExactRef 正则且以 `"qitem:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`
- 嵌套 ExactRef 走空 forbidden 集
- `status` leftover 钉 `"queued"`。`cancelled` 非法
- extra `rootRef` / `pathIdentityFingerprint` / `operationRef` / `expectedTargetFingerprint` / `queuePosition` / `proposalRef` / `started` / `claim` / `durable` / `path` / `lease` / `execute` → `QUEUE_INPUT_INVALID`
- LOOK 九键对本刀非法
- MATCH 四键对本刀非法
- 禁止调用 LOOK / MATCH / BIND / SEAL / `validateExactRef` / `sha256Digest` / `assert_head`
- 禁止 import `host/` / `checkpoint/**` / `policy/**`
- 禁止占用 `FX-ITEM-13-005`

### 1.2 非目标

LOOK 产品；MATCH wrap；durable；started；13-005 整页 ready。

## 2. 必要背景与系统边界

ITEM-13 Domain 落在 `packages/sdk/src/agent/domain/**`。无 `Date`、无 Promise、无 Host。四键 fact 不是 durable claim 权。

## 3. 架构位置与调用链

```text
validateFileMutationQueueHeadFactV1(四键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"QUEUE_INPUT_INVALID" }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-005-PEAK.md
packages/sdk/src/agent/domain/mutation-queue-head-fact.ts
packages/sdk/test/item-13/p0/mutation-queue-head-fact.test.ts
packages/sdk/test/fixtures/item-13/mutation-queue-head-fact.v1.json
```

禁止改 LOOK / MATCH / BIND / SEAL / 005-A 产品、`file_mutation_queue.rs`、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`024` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-025`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateFileMutationQueueSnapshotV1` / `assert_head`。

与 16-001-FACT 正交：FACT 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-031

**Surface：** `packages/sdk/src/agent/domain/mutation-queue-head-fact.ts#validateFileMutationQueueHeadFactV1`。无 public export。

**输入 / 输出：** closed 四键 → frozen `{schemaVersion:1, queueVersion:"file-mutation-queue-v1", ref, status:"queued"}` 或 `{status:"error", code:"QUEUE_INPUT_INVALID"}`。

**稳定错误：** `QUEUE_INPUT_INVALID`。禁止发明 `QUEUE_PEAK_INVALID`。禁止发 `PATCH_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-13-025`。不要冻 13-005 / 13-004。不要占用 `FX-ITEM-13-005`。

**版本：** `1`。LOOK wrap / MATCH wrap / durable / started / 标 005 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不声明 durable。error 无绝对路径。

## 7. 验收

`mutation-queue-head-fact.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-025",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 四键 `status=queued` → ok 且冻结
2. 缺 `queueVersion` 非法
3. `status=cancelled` 非法
4. extra `queuePosition` 非法
5. extra `started` 非法
6. LOOK 九键形非法
7. MATCH 四键非法
8. kind 非 `file-mutation-queue-item` 非法
9. `schemaVersion` 字符串 `"1"` 非法
10. `ref.revision=2` 非法
11. 源码不得含 `validateFileMutationQueueSnapshotV1` / `validateExactRef` / `sha256Digest` / `assert_head` / `host/` / `new Date`

另：同输入两次相等。id 不以 `qitem:` 开头非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/mutation-queue-head-fact.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 四键 `assert_head` 信封；`status` 仅 `queued`；零 I/O
- [x] 不是 LOOK wrap / MATCH / durable / started / `005-B`
- [x] 13-005 / 13-004 整页仍 blocked
- [x] review Blocker/P1=0

## 执行结果

focused 13/13；`ARCHITECTURE_VALID`。`validateFileMutationQueueHeadFactV1` 闭集四键 leftover 钉；`status` 仅 `queued`；`cancelled` / extra `queuePosition` / extra `started` / LOOK 九键 / MATCH 四键 / 缺 `queueVersion` / kind 非 queue-item / `schemaVersion="1"` / `revision=2` / id 不以 `qitem:` 开头均 `QUEUE_INPUT_INVALID`。源码无 `validateFileMutationQueueSnapshotV1` / `validateExactRef` / `sha256Digest` / `assert_head` / `host/` / `new Date`。fixture `FX-ITEM-13-025`。未占用 `FX-ITEM-13-005`。13-005 / 13-004 整页仍 blocked。本刀不写 review / ACCEPT。

## 8. 失败与恢复

需要 LOOK wrap / leftover 钉 started / durable / 把 13-005 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。13-005 整页保持 `incomplete/blocked`。独立复核 `ACCEPT`。
