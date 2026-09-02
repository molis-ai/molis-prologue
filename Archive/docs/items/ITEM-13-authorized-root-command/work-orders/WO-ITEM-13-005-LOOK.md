# WO-ITEM-13-005-LOOK Host queue inspect 九键 Domain（无 durable / 无 started / 无 MATCH wrap）

> 本页是 ACT-ITEM-13-005 的 **005-LOOK** 唯一开工入口。实现者只读本页、CTR-ITEM-13-030、已验收 [`005-A`](./WO-ITEM-13-005-A.md) inspect 九键。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, queueVersion, ref, rootRef, pathIdentityFingerprint, operationRef, expectedTargetFingerprint, queuePosition, status }` → leftover 钉数字 `1` + 闭集字面 + ExactRef + digest 形 + `queuePosition`。**不是** MATCH。**不是** BIND/SEAL wrap。**不是** durable。**不是** `005-B`。**不是** leftover 钉 `started`。**不是** 新 command。**不是** 要求两枚 fingerprint 相等。**不得把 13-005 / 13-004 / 12-005 / 10-003 整页标 ready。** 禁止占用 `FX-ITEM-13-005`。字母名是 **`LOOK`**。不得用 `B`。不得用 `C`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-005` 切片 `13-005-LOOK` / `CTR-ITEM-13-030` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/2`（P2 later）；focused 14/14；主 Session 回归 31/31；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateFileMutationQueueSnapshotV1`。**不覆盖** durable / claim / started / MATCH / 005 整页 |
| 已完成前置 | `WO-ITEM-13-005-A` `done`。inspect 九键已写死 |
| 直接后继 | leftover durable / started / touch 仍开。13-005 整页仍 blocked |
| 迁移分类 | `适配复用` 005-A inspect 九键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 005-A inspect 九键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` durable / started / MATCH wrap / `005-B` | **out of scope** |
| `03` 13-005 / 13-004 整页 | **out of scope** |

本页关闭 13-005 leftover 的 **Host inspect 九键 Domain** 半边。不把 005 标 ready。不关 durable reclaim。禁止独立 `{ ref }` wrap。禁止抽出 MATCH。禁止发明 `QUEUE_LOOK_INVALID`。禁止 leftover 钉 `started`。禁止占用 `FX-ITEM-13-005`。

**为什么能冻：** 005-A 已写死 inspect 九键 `schemaVersion, queueVersion, ref, rootRef, pathIdentityFingerprint, operationRef, expectedTargetFingerprint, queuePosition, status`，`queueVersion="file-mutation-queue-v1"`，`ref.kind="file-mutation-queue-item"`，`ref.revision=1`，`status=queued|cancelled`，cancelled 的 `queuePosition` 为 JSON `null`，queued 为 1-based 序且容量 `16384`。两枚 fingerprint 都是 `sha256:` 原样绑定，**不得**要求相等。本刀只把该九键收成闭集编译器。

**为什么不是 MATCH：** MATCH 根是 `{schemaVersion,queueRef,proposalRef,idempotencyKey}`。本刀九键无 `proposalRef`。MATCH 合法四键对本刀非法。本刀合法九键对 MATCH 非法。

**为什么不是 durable / started：** `status` 只有 `queued|cancelled`。extra `started` / `claim` / `durable` 非法。不写 `prologue-storage`。

## 1. 功能与目标

`packages/sdk/src/agent/domain/mutation-queue-snapshot.ts#validateFileMutationQueueSnapshotV1`。无 public export。

```text
validateFileMutationQueueSnapshotV1(input)
→ 根九键
→ leftover 钉 schemaVersion=1、queueVersion="file-mutation-queue-v1"
→ leftover 钉 ref ExactRef "file-mutation-queue-item" revision=1、id 以 "qitem:" 开头
→ leftover 钉 rootRef / operationRef ExactRef
→ leftover 钉两枚 sha256: fingerprint（不得互比）
→ leftover 钉 status queued|cancelled 与 queuePosition
→ 冻结九键或 QUEUE_INPUT_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好九键。缺一键 / extra-key / 禁止键 → `QUEUE_INPUT_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `queueVersion` leftover 钉 `"file-mutation-queue-v1"`
- `ref` 三键：`kind==="file-mutation-queue-item"`；`id` UTF-8 `1..256` 且 ExactRef 正则且以 `"qitem:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`
- `rootRef` leftover 钉 `ExactRef<"authorized-root">`；revision `1..2147483647` 非 `-0`
- `operationRef` leftover 钉 `ExactRef<"operation">` 同形
- 嵌套 ExactRef 走空 forbidden 集
- `pathIdentityFingerprint` 与 `expectedTargetFingerprint` leftover 钉 `/^sha256:[0-9a-f]{64}$/`。**禁止**要求二者相等。禁止调用 `sha256Digest`
- `status` leftover 钉 `"queued"` 或 `"cancelled"`
- `queuePosition` leftover 钉：`status==="queued"` 则整数 `1..16384` 非 `-0`；`status==="cancelled"` 则 JSON `null`（`Object.is(..., null)`）。queued+null 非法。cancelled+数字非法
- extra `path` / `lease` / `execute` / `touch` / `started` / `claim` / `durable` / `proposalRef` / `text` / `bytes` → `QUEUE_INPUT_INVALID`
- MATCH 四键对本刀非法
- 005-A apply 六键对本刀非法
- 禁止调用 MATCH / BIND / SEAL / 005-A 产品 / `validateExactRef`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 禁止占用 `FX-ITEM-13-005`

### 1.2 非目标

durable；started；MATCH wrap；`005-B`；13-005 整页 ready。

## 2. 必要背景与系统边界

ITEM-13 Domain 落在 `packages/sdk/src/agent/domain/**`。无 `Date`、无 Promise、无 Host。005-A inspect 九键是 consume-side 形状，不是 durable claim 授权。

## 3. 架构位置与调用链

```text
validateFileMutationQueueSnapshotV1(九键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"QUEUE_INPUT_INVALID" }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-005-LOOK.md
packages/sdk/src/agent/domain/mutation-queue-snapshot.ts
packages/sdk/test/item-13/p0/mutation-queue-snapshot.test.ts
packages/sdk/test/fixtures/item-13/mutation-queue-snapshot.v1.json
```

禁止改 005-A / MATCH / BIND / SEAL 产品、`file_mutation_queue.rs`、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`023` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-024`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `assert_head` / `assert_head_held_proposal`。

与 16-001-SHOT 正交：SHOT 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-030

**Surface：** `packages/sdk/src/agent/domain/mutation-queue-snapshot.ts#validateFileMutationQueueSnapshotV1`。无 public export。

**输入 / 输出：** closed 九键 → frozen 同九键或 `{status:"error", code:"QUEUE_INPUT_INVALID"}`。cancelled 成功值 `queuePosition` 为 `null`。

**稳定错误：** `QUEUE_INPUT_INVALID`。禁止发明 `QUEUE_LOOK_INVALID`。禁止发 `PATCH_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-13-024`。不要冻 13-005 / 13-004。不要占用 `FX-ITEM-13-005`。

**版本：** `1`。durable / started / MATCH wrap / 两枚 fingerprint 互比 / 标 005 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不声明 durable。error 无绝对路径。

## 7. 验收

`mutation-queue-snapshot.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-024",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 九键 `status=queued` `queuePosition=1` → ok 且冻结
2. `legal-cancelled` `status=cancelled` `queuePosition=null` → ok
3. queued + `queuePosition=null` 非法
4. cancelled + `queuePosition=1` 非法
5. extra `started` 非法
6. extra `proposalRef` 非法
7. MATCH 四键非法
8. 两枚 fingerprint 合法且可以不相等
9. `schemaVersion` 字符串 `"1"` 非法
10. kind 非 `file-mutation-queue-item` 非法
11. 源码不得含 `validateExactRef` / `sha256Digest` / `assert_head` / `host/` / `new Date`

另：`ref.revision=2` 非法；`queuePosition=0` 对 queued 非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/mutation-queue-snapshot.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 九键 queue inspect 信封；零 I/O
- [x] 不是 MATCH wrap / durable / started / `005-B`
- [x] 13-005 / 13-004 整页仍 blocked
- [x] review Blocker/P1=0

## 执行结果

focused 14/14；`ARCHITECTURE_VALID`。`validateFileMutationQueueSnapshotV1` 闭集九键 leftover 钉；`status=queued|cancelled`；queued `queuePosition=1..16384`；cancelled `queuePosition=null`；两枚 fingerprint 不相等仍 ok；MATCH 四键 / apply 六键 / extra `started` / extra `proposalRef` 均 `QUEUE_INPUT_INVALID`。源码无 `validateExactRef` / `sha256Digest` / `assert_head` / `host/` / `new Date`。fixture `FX-ITEM-13-024`。未占用 `FX-ITEM-13-005`。13-005 / 13-004 整页仍 blocked。本刀不写 review / ACCEPT。

## 8. 失败与恢复

需要 leftover 钉 started / durable / MATCH wrap / 把 13-005 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。13-005 整页保持 `incomplete/blocked`。独立复核 `ACCEPT`。P2 later。禁止 `005-B`。
