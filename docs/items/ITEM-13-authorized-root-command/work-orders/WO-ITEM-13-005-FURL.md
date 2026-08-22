# WO-ITEM-13-005-FURL Host queue revoke 三键 Domain（无 005-A wrap / 无 LOOK wrap / 无 durable）

> 本页是 ACT-ITEM-13-005 的 **005-FURL** 唯一开工入口。实现者只读本页、CTR-ITEM-13-044、已验收 [`005-A`](./WO-ITEM-13-005-A.md) revoke 三键、[`005-PEAK`](./WO-ITEM-13-005-PEAK.md) / [`005-ENQ`](./WO-ITEM-13-005-ENQ.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, ref, idempotencyKey }` → leftover 钉数字 `1` + decode_item_ref + Host safe-ASCII。**不是** 005-A 表。**不是** PEAK 四键。**不是** LOOK 九键。**不是** ENQ 六键。**不是** durable。**不是** `005-B`。**不是** 独立 `{ ref }` wrap。**不得把 13-005 / 13-004 整页标 ready。** 禁止占用 `FX-ITEM-13-005`。字母名是 **`FURL`**。不得用 `B`。不得用 `C`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-005` 切片 `13-005-FURL` / `CTR-ITEM-13-044` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12；主 Session 回归 28/28；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateFileMutationQueueRevokeInputV1`。**不覆盖** 005-A 产品 / LOOK / durable / 005 整页 |
| 已完成前置 | `WO-ITEM-13-005-A` `done`。revoke 三键已写死 |
| 直接后继 | leftover durable / started / touch 仍开。13-005 整页仍 blocked |
| 迁移分类 | `适配复用` 005-A revoke 三键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 005-A revoke 三键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` 005-A wrap / LOOK wrap / durable / `005-B` | **out of scope** |
| `03` 13-005 / 13-004 整页 | **out of scope** |

本页关闭 13-005 leftover 的 **queue revoke 三键 Domain** 半边。不把 005 标 ready。不关 durable reclaim。禁止独立 `{ ref }` wrap。禁止抽出 005-A 表。禁止发明 `QUEUE_FURL_INVALID`。禁止占用 `FX-ITEM-13-005`。

**为什么能冻：** 005-A 已写死 revoke 三键 `schemaVersion, ref, idempotencyKey`。`ref` 走 Host `decode_item_ref`（`kind="file-mutation-queue-item"`，id 以 `qitem:` 开头，revision 仅 `1`）。`idempotencyKey` 为 Host safe-ASCII。LOOK leftover 钉 inspect **九键输出**。PEAK leftover 钉 `assert_head` **四键输出**。本刀钉 revoke **输入**。零 I/O。

**为什么不是独立 `{ ref }` wrap：** 三键已是 Host revoke 闭集的既有键，不是在旧信封上新钉 `{ ref }`。对照 MARK / LACE。

**为什么不是 005-A wrap：** 005-A 是 process-private 表 mint/FIFO。本刀无 Host、无 tombstone。禁止调用 `FileMutationQueueState.revoke`。

**为什么不是 PEAK / LOOK / ENQ / MARK：** PEAK 有 `queueVersion`/`status`。LOOK 九键。ENQ 六键有 fingerprint。MARK 有 `queueRef`/`proposalRef`。四者合法根对本刀非法。

## 1. 功能与目标

`packages/sdk/src/agent/domain/mutation-queue-revoke-input.ts#validateFileMutationQueueRevokeInputV1`。无 public export。

```text
validateFileMutationQueueRevokeInputV1(input)
→ 根三键
→ leftover 钉 schemaVersion=1
→ leftover 钉 ref：kind + qitem: 前缀 + revision=1 + owner_part
→ leftover 钉 idempotencyKey Host safe-ASCII
→ 冻结三键或 QUEUE_INPUT_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好三键。缺一键 / extra-key / 禁止键 → `QUEUE_INPUT_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `ref` 三键：`kind==="file-mutation-queue-item"`；`id` 非空 string，UTF-8 `1..256`，无 NUL，且以 `"qitem:"` 开头（Host `decode_item_ref`；**不**发明 ExactRef 正则）；`revision` leftover 钉 `Object.is(..., 1)`
- 嵌套 ref 用 `Object.freeze([])` 空 forbidden
- `idempotencyKey` leftover 钉 Host safe-ASCII：UTF-8 `1..256`，`^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`
- extra `queueVersion` / `status` / `queuePosition` / `proposalRef` / `queueRef` / `pathIdentityFingerprint` / `started` / `durable` / `path` / `lease` / `execute` / `text` / `bytes` → `QUEUE_INPUT_INVALID`
- PEAK 四键对本刀非法
- LOOK 九键对本刀非法
- ENQ 六键对本刀非法
- MARK 四键对本刀非法
- 禁止调用 005-A / LOOK / PEAK / ENQ / `validateExactRef` / `sha256Digest` / `assert_head`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 禁止占用 `FX-ITEM-13-005`

### 1.2 非目标

005-A 表；LOOK wrap；durable；started；13-005 整页 ready。

## 2–3. 边界与调用链

ITEM-13 Domain 落在 `packages/sdk/src/agent/domain/**`。无 `Date`、无 Promise、无 Host。三键输入不是 durable claim 权。

```text
validateFileMutationQueueRevokeInputV1(三键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"QUEUE_INPUT_INVALID" }
```

错误码是 `QUEUE_INPUT_INVALID`（005-A revoke 形状码），不是 `PATCH_INVALID`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-005-FURL.md
packages/sdk/src/agent/domain/mutation-queue-revoke-input.ts
packages/sdk/test/item-13/p0/mutation-queue-revoke-input.test.ts
packages/sdk/test/fixtures/item-13/mutation-queue-revoke-input.v1.json
```

禁止改 005-A / LOOK / PEAK / ENQ / MARK 产品、`file_mutation_queue.rs`、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`037` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-038`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateFileMutationQueueSnapshotV1` / `assert_head`。

与 16-001-PACK 正交：PACK 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-044

**Surface：** `packages/sdk/src/agent/domain/mutation-queue-revoke-input.ts#validateFileMutationQueueRevokeInputV1`。无 public export。

**输入 / 输出：** closed 三键 → frozen 同三键或 `{status:"error", code:"QUEUE_INPUT_INVALID"}`。

**稳定错误：** `QUEUE_INPUT_INVALID`。禁止发明 `QUEUE_FURL_INVALID`。禁止发 `PATCH_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-13-038`。不要冻 13-005 / 13-004。不要占用 `FX-ITEM-13-005`。

**版本：** `1`。005-A wrap / LOOK wrap / durable / started / 标 005 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不声明 durable。error 无绝对路径。

## 7. 验收

`mutation-queue-revoke-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-038",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 三键 `ref.id` 以 `qitem:` 开头 `revision=1` → ok 且冻结
2. 缺 `idempotencyKey` 非法
3. extra `status` 非法
4. PEAK 四键非法
5. LOOK 九键非法
6. ENQ 六键非法
7. MARK 四键非法
8. `ref.id` 不以 `qitem:` 开头非法
9. `schemaVersion` 字符串 `"1"` 非法
10. `ref.revision=2` 非法
11. 源码不得含 `validateFileMutationQueueSnapshotV1` / `validateExactRef` / `sha256Digest` / `assert_head` / `host/` / `new Date`

另：同输入两次相等。idempotencyKey 含空格非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/mutation-queue-revoke-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 三键 queue revoke 输入信封；零 I/O
- [x] 不是 005-A wrap / LOOK wrap / durable / started
- [x] 13-005 / 13-004 整页仍 blocked
- [x] review Blocker/P1=0

## 执行结果

focused 12/12；`ARCHITECTURE_VALID`。`validateFileMutationQueueRevokeInputV1` 闭集三键 leftover 钉；缺 `idempotencyKey` / extra `status` / PEAK 四键 / LOOK 九键 / ENQ 六键 / MARK 四键 / `ref.id` 不以 `qitem:` 开头 / `schemaVersion="1"` / `ref.revision=2` / idempotencyKey 含空格均 `QUEUE_INPUT_INVALID`。legal-min `qitem:abc1` revision `1` 冻结三键，`result.value` 不是 input。源码无 `validateFileMutationQueueSnapshotV1` / `validateExactRef` / `sha256Digest` / `assert_head` / `PATCH_INVALID` / `QUEUE_FURL_INVALID` / `ID_PATTERN` / `host/` / `new Date`。fixture `FX-ITEM-13-038`。未占用 `FX-ITEM-13-005`。13-005 / 13-004 整页仍 blocked。未写 `ACCEPT`。

## 8. 失败与恢复

需要 leftover 钉 started / durable / 把 13-005 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done / accepted`。13-005 整页保持 `incomplete/blocked`。禁止 `005-B`。
