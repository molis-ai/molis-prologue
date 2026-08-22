# WO-ITEM-13-005-ENQ Host queue apply 六键 Domain（无 005-A wrap / 无 LOOK wrap / 无 durable）

> 本页是 ACT-ITEM-13-005 的 **005-ENQ** 唯一开工入口。实现者只读本页、CTR-ITEM-13-042、已验收 [`005-A`](./WO-ITEM-13-005-A.md) apply 六键、[`005-LOOK`](./WO-ITEM-13-005-LOOK.md) / [`005-MARK`](./WO-ITEM-13-005-MARK.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, rootRef, pathIdentityFingerprint, operationRef, expectedTargetFingerprint, idempotencyKey }` → leftover 钉数字 `1` + identity + digest 形。**不是** 005-A 表。**不是** LOOK 九键。**不是** MARK 四键。**不是** durable。**不是** `005-B`。**不得把 13-005 / 13-004 整页标 ready。** 禁止占用 `FX-ITEM-13-005`。字母名是 **`ENQ`**。不得用 `B`。不得用 `C`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-005` 切片 `13-005-ENQ` / `CTR-ITEM-13-042` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13；主 Session 回归 26/26；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateFileMutationQueueApplyInputV1`。**不覆盖** 005-A 产品 / LOOK / durable / 005 整页 |
| 已完成前置 | `WO-ITEM-13-005-A` `done`。apply 六键已写死 |
| 直接后继 | leftover durable / started / touch 仍开。13-005 整页仍 blocked |
| 迁移分类 | `适配复用` 005-A apply 六键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 005-A apply 六键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` 005-A wrap / LOOK wrap / durable / `005-B` | **out of scope** |
| `03` 13-005 / 13-004 整页 | **out of scope** |

本页关闭 13-005 leftover 的 **queue apply 六键 Domain** 半边。不把 005 标 ready。不关 durable reclaim。禁止独立 `{ ref }` wrap。禁止抽出 005-A 表。禁止发明 `QUEUE_ENQ_INVALID`。禁止占用 `FX-ITEM-13-005`。

**为什么能冻：** 005-A 已写死 apply 六键 `schemaVersion, rootRef, pathIdentityFingerprint, operationRef, expectedTargetFingerprint, idempotencyKey`。两枚 fingerprint 为 `sha256:` 原样绑定，**不得**要求相等。`rootRef`/`operationRef` 为 Host `owner_part` + revision range。`idempotencyKey` 为 Host safe-ASCII。LOOK leftover 钉的是 inspect **九键输出**。本刀钉 apply **输入**。对照 LOOK/PEAK 与 LACE/TIE。零 I/O。

**为什么不是 005-A wrap：** 005-A 是 process-private 表 mint/FIFO。本刀无 Host、无 `qitem:` mint。apply 成功九键 inspect 对本刀非法。本刀合法六键对 LOOK 非法。禁止调用 `FileMutationQueueState.apply`。

**为什么不是 LOOK / MARK：** LOOK 九键有 `queueVersion`/`ref`/`status`/`queuePosition`。MARK 有 `queueRef`/`proposalRef`。二者合法根对本刀非法。

## 1. 功能与目标

`packages/sdk/src/agent/domain/mutation-queue-apply-input.ts#validateFileMutationQueueApplyInputV1`。无 public export。

```text
validateFileMutationQueueApplyInputV1(input)
→ 根六键
→ leftover 钉 schemaVersion=1
→ leftover 钉 rootRef / operationRef 三键 identity + revision range
→ leftover 钉两枚 sha256:（不得互比）
→ leftover 钉 idempotencyKey Host safe-ASCII
→ 冻结六键或 QUEUE_INPUT_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好六键。缺一键 / extra-key / 禁止键 → `QUEUE_INPUT_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `rootRef` 三键：`kind==="authorized-root"`；`id` 非空 string，UTF-8 `1..256`，无 NUL（**不**发明 ExactRef 正则，005-A Host `owner_part`）；`revision` 整数 `1..2147483647` 非 `-0`
- `operationRef` 三键：`kind==="operation"`；id 同形；revision 同 range
- `pathIdentityFingerprint` 与 `expectedTargetFingerprint` leftover 钉 `/^sha256:[0-9a-f]{64}$/`。**禁止**要求二者相等。禁止调用 `sha256Digest`
- `idempotencyKey` leftover 钉 Host safe-ASCII：UTF-8 `1..256`，`^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`
- extra `queueVersion` / `ref` / `status` / `queuePosition` / `proposalRef` / `started` / `durable` / `path` / `lease` / `execute` / `text` / `bytes` → `QUEUE_INPUT_INVALID`
- LOOK 九键对本刀非法
- PEAK 四键对本刀非法
- MARK 四键对本刀非法
- DOCK 六键对本刀非法
- 禁止调用 005-A / LOOK / PEAK / MARK / `validateExactRef` / `sha256Digest` / `assert_head`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 禁止占用 `FX-ITEM-13-005`

### 1.2 非目标

005-A 表；LOOK wrap；durable；started；13-005 整页 ready。

## 2–3. 边界与调用链

ITEM-13 Domain 落在 `packages/sdk/src/agent/domain/**`。无 `Date`、无 Promise、无 Host。六键输入不是 durable claim 权。

```text
validateFileMutationQueueApplyInputV1(六键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"QUEUE_INPUT_INVALID" }
```

错误码是 `QUEUE_INPUT_INVALID`（005-A apply 形状码），不是 `PATCH_INVALID`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-005-ENQ.md
packages/sdk/src/agent/domain/mutation-queue-apply-input.ts
packages/sdk/test/item-13/p0/mutation-queue-apply-input.test.ts
packages/sdk/test/fixtures/item-13/mutation-queue-apply-input.v1.json
```

禁止改 005-A / LOOK / PEAK / MARK / DOCK 产品、`file_mutation_queue.rs`、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`035` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-036`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateFileMutationQueueSnapshotV1` / `assert_head`。

与 004-TREAD 正交：TREAD 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-042

**Surface：** `packages/sdk/src/agent/domain/mutation-queue-apply-input.ts#validateFileMutationQueueApplyInputV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen 同六键或 `{status:"error", code:"QUEUE_INPUT_INVALID"}`。

**稳定错误：** `QUEUE_INPUT_INVALID`。禁止发明 `QUEUE_ENQ_INVALID`。禁止发 `PATCH_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-13-036`。不要冻 13-005 / 13-004。不要占用 `FX-ITEM-13-005`。

**版本：** `1`。005-A wrap / LOOK wrap / durable / started / 标 005 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不声明 durable。error 无绝对路径。

## 7. 验收

`mutation-queue-apply-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-036",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 六键 两枚 fingerprint 不相等 → ok 且冻结
2. 缺 `idempotencyKey` 非法
3. extra `status` 非法
4. LOOK 九键非法
5. PEAK 四键非法
6. MARK 四键非法
7. DOCK 六键非法
8. 两枚 fingerprint 合法且可以不相等
9. `schemaVersion` 字符串 `"1"` 非法
10. `rootRef.revision=0` 非法
11. 源码不得含 `validateFileMutationQueueSnapshotV1` / `validateExactRef` / `sha256Digest` / `assert_head` / `host/` / `new Date`

另：同输入两次相等。idempotencyKey 含空格非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/mutation-queue-apply-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 六键 queue apply 输入信封；零 I/O
- [x] 不是 005-A wrap / LOOK wrap / durable / started
- [x] 13-005 / 13-004 整页仍 blocked
- [x] review Blocker/P1=0

## 执行结果

focused 13/13；`ARCHITECTURE_VALID`。`validateFileMutationQueueApplyInputV1` 闭集六键 leftover 钉；缺 `idempotencyKey` / extra `status` / LOOK 九键 / PEAK 四键 / MARK 四键 / DOCK 六键 / `schemaVersion="1"` / `rootRef.revision=0` / idempotencyKey 含空格均 `QUEUE_INPUT_INVALID`。legal-min 与 fingerprints-unequal 两枚 `sha256:` 不相等仍 ok。源码无 `validateFileMutationQueueSnapshotV1` / `validateExactRef` / `sha256Digest` / `assert_head` / `PATCH_INVALID` / `QUEUE_ENQ_INVALID` / `host/` / `new Date`。fixture `FX-ITEM-13-036`。未占用 `FX-ITEM-13-005`。13-005 / 13-004 整页仍 blocked。未写 `ACCEPT`。

## 8. 失败与恢复

需要 leftover 钉 started / durable / 把 13-005 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done / accepted`。13-005 整页保持 `incomplete/blocked`。禁止 `005-B`。
