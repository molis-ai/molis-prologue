# WO-ITEM-13-005-SEEK Host queue inspect 输入两键 Domain（无 005-A wrap / 无 LOOK wrap / 无 FURL wrap）

> 本页是 ACT-ITEM-13-005 的 **005-SEEK** 唯一开工入口。实现者只读本页、CTR-ITEM-13-045、已验收 [`005-A`](./WO-ITEM-13-005-A.md) inspect 两键、[`005-FURL`](./WO-ITEM-13-005-FURL.md) / [`005-LOOK`](./WO-ITEM-13-005-LOOK.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, ref }` → leftover 钉数字 `1` + decode_item_ref。**不是** 005-A 表。**不是** LOOK 九键输出。**不是** FURL 三键。**不是** PEAK 四键。**不是** durable。**不是** `005-B`。**不是** 独立 `{ ref }` wrap：两键已是 Host `decode_inspect` 既有闭集。**不得把 13-005 / 13-004 整页标 ready。** 禁止占用 `FX-ITEM-13-005`。字母名是 **`SEEK`**。不得用 `B`。不得用 `C`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-005` 切片 `13-005-SEEK` / `CTR-ITEM-13-045` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12；主 Session 回归 28/28；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateFileMutationQueueInspectInputV1`。**不覆盖** 005-A 产品 / LOOK / durable / 005 整页 |
| 已完成前置 | `WO-ITEM-13-005-A` `done`。inspect 两键已写死 |
| 直接后继 | leftover durable / started / touch 仍开。13-005 整页仍 blocked |
| 迁移分类 | `适配复用` 005-A inspect 两键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 005-A inspect 两键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` 005-A wrap / LOOK wrap / FURL wrap / durable / `005-B` | **out of scope** |
| `03` 13-005 / 13-004 整页 | **out of scope** |

本页关闭 13-005 leftover 的 **queue inspect 输入两键 Domain** 半边。不把 005 标 ready。不关 durable reclaim。禁止抽出 005-A 表。禁止发明 `QUEUE_SEEK_INVALID`。禁止占用 `FX-ITEM-13-005`。

**为什么能冻：** 005-A 已写死 inspect 两键 `schemaVersion, ref`。`ref` 走 Host `decode_item_ref`（`kind="file-mutation-queue-item"`，id 以 `qitem:` 开头，revision 仅 `1`）。LOOK leftover 钉 inspect **九键输出**。FURL leftover 钉 revoke **三键输入**。本刀钉 inspect **输入**。对照 TREAD 输入 vs WALK 输出。零 I/O。

**为什么不是独立 `{ ref }` wrap：** 两键已是 Host inspect 输入闭集的既有键，不是在旧信封上新钉 `{ ref }`。FURL 合法三键对本刀非法（多 `idempotencyKey`）。本刀合法两键对 FURL 非法。

**为什么不是 LOOK / PEAK / FURL：** LOOK 九键有 `queueVersion`/`status`/`queuePosition`。PEAK 四键有 `status=queued`。FURL 有 `idempotencyKey`。三者合法根对本刀非法。

## 1. 功能与目标

`packages/sdk/src/agent/domain/mutation-queue-inspect-input.ts#validateFileMutationQueueInspectInputV1`。无 public export。

```text
validateFileMutationQueueInspectInputV1(input)
→ 根两键
→ leftover 钉 schemaVersion=1
→ leftover 钉 ref：kind + qitem: 前缀 + revision=1 + owner_part
→ 冻结两键或 QUEUE_INPUT_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好两键。缺一键 / extra-key / 禁止键 → `QUEUE_INPUT_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `ref` 三键：`kind==="file-mutation-queue-item"`；`id` 非空 string，UTF-8 `1..256`，无 NUL，且以 `"qitem:"` 开头（Host `decode_item_ref`；**不**发明 ExactRef 正则）；`revision` leftover 钉 `Object.is(..., 1)`
- 嵌套 ref 用 `Object.freeze([])` 空 forbidden
- extra `idempotencyKey` / `queueVersion` / `status` / `queuePosition` / `proposalRef` / `queueRef` / `pathIdentityFingerprint` / `started` / `durable` / `path` / `lease` / `execute` / `text` / `bytes` → `QUEUE_INPUT_INVALID`
- FURL 三键对本刀非法
- PEAK 四键对本刀非法
- LOOK 九键对本刀非法
- ENQ 六键对本刀非法
- 禁止调用 005-A / LOOK / FURL / PEAK / `validateExactRef` / `sha256Digest` / `assert_head`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 禁止占用 `FX-ITEM-13-005`

### 1.2 非目标

005-A 表；LOOK wrap；FURL wrap；durable；started；13-005 整页 ready。

## 2–3. 边界与调用链

ITEM-13 Domain 落在 `packages/sdk/src/agent/domain/**`。无 `Date`、无 Promise、无 Host。两键输入不是 durable claim 权。

```text
validateFileMutationQueueInspectInputV1(两键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"QUEUE_INPUT_INVALID" }
```

错误码是 `QUEUE_INPUT_INVALID`（005-A inspect 形状码），不是 `PATCH_INVALID`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-005-SEEK.md
packages/sdk/src/agent/domain/mutation-queue-inspect-input.ts
packages/sdk/test/item-13/p0/mutation-queue-inspect-input.test.ts
packages/sdk/test/fixtures/item-13/mutation-queue-inspect-input.v1.json
```

禁止改 005-A / LOOK / FURL / PEAK / ENQ 产品、`file_mutation_queue.rs`、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`038` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-039`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateFileMutationQueueRevokeInputV1` / `assert_head`。

与 16-001-REEF 正交：REEF 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-045

**Surface：** `packages/sdk/src/agent/domain/mutation-queue-inspect-input.ts#validateFileMutationQueueInspectInputV1`。无 public export。

**输入 / 输出：** closed 两键 → frozen 同两键或 `{status:"error", code:"QUEUE_INPUT_INVALID"}`。

**稳定错误：** `QUEUE_INPUT_INVALID`。禁止发明 `QUEUE_SEEK_INVALID`。禁止发 `PATCH_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-13-039`。不要冻 13-005 / 13-004。不要占用 `FX-ITEM-13-005`。

**版本：** `1`。005-A wrap / LOOK wrap / FURL wrap / durable / started / 标 005 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不声明 durable。error 无绝对路径。

## 7. 验收

`mutation-queue-inspect-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-039",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 两键 `ref.id` 以 `qitem:` 开头 `revision=1` → ok 且冻结
2. 缺 `ref` 非法
3. extra `idempotencyKey` 非法
4. FURL 三键非法
5. PEAK 四键非法
6. LOOK 九键非法
7. ENQ 六键非法
8. `ref.id` 不以 `qitem:` 开头非法
9. `schemaVersion` 字符串 `"1"` 非法
10. `ref.revision=2` 非法
11. 源码不得含 `validateFileMutationQueueRevokeInputV1` / `validateExactRef` / `sha256Digest` / `assert_head` / `host/` / `new Date`

另：同输入两次相等。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/mutation-queue-inspect-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 两键 queue inspect 输入信封；零 I/O
- [x] 不是 005-A wrap / LOOK wrap / FURL wrap / durable / started
- [x] 13-005 / 13-004 整页仍 blocked
- [x] review Blocker/P1=0

## 执行结果

focused 12/12；`ARCHITECTURE_VALID`。`validateFileMutationQueueInspectInputV1` 闭集两键 leftover 钉；缺 `ref` / extra `idempotencyKey` / FURL 三键 / PEAK 四键 / LOOK 九键 / ENQ 六键 / `ref.id` 不以 `qitem:` 开头 / `schemaVersion="1"` / `ref.revision=2` 均 `QUEUE_INPUT_INVALID`。legal-min `qitem:abc1` revision `1` 冻结两键，`result.value` 不是 input。同输入两次相等。源码无 `validateFileMutationQueueRevokeInputV1` / `validateExactRef` / `sha256Digest` / `assert_head` / `PATCH_INVALID` / `QUEUE_SEEK_INVALID` / `ID_PATTERN` / `ExactRef` / `host/` / `new Date`。fixture `FX-ITEM-13-039`。未占用 `FX-ITEM-13-005`。13-005 / 13-004 整页仍 blocked。未写 `ACCEPT`。

## 8. 失败与恢复

需要 leftover 钉 started / durable / 把 13-005 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done / accepted`。13-005 整页保持 `incomplete/blocked`。禁止 `005-B`。
