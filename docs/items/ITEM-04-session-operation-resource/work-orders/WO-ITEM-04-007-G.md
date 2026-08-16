# WO-ITEM-04-007-G Prepared-input persist-record domain（§3.4 size/digest，无 Store）

> 本页是 ACT-ITEM-04-007 的 **007-G** 唯一开工入口。实现者只读本页、CTR-ITEM-04-025、以及 05-007 §3.4 已写死的 persist 字段。不得从 Store write、chunk、encryption 或 011 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-007` 切片 `04-007-G` / `CTR-ITEM-04-025` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `compilePreparedInputResourcePersistRecordV1`：闭集 `{ resourceId, canonicalJsonUtf8Bytes, valueFingerprint, sourceHex, attemptRef }`。**不覆盖** Store / chunk / 011 整页 |
| 已完成前置 | `WO-ITEM-04-007-F` / `02-017` `done/accepted`。本刀不改 `result-resource.ts` |
| 直接后继 | 05-007 整页仍 blocked。不得把它或 011 / 12-009 标 ready |
| 迁移分类 | `全新实现` 已写死 persist 字面；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 05-007 §3.4 size `1..16777216` / kind/json / contentDigest | **closed**（本页按已写死规则收口） |
| `02` Store / chunk / encryption | **out of scope** |
| `03` 05-007 / 04-011 / 12-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；007-F 回归 6/6；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得实现 Store write。不得把 007 / 011 整页标 ready。非法只发 `RESOURCE_INVALID`。expected digest 为独立 oracle。

## 1. 功能与目标

给 `preparation_input` persist 一条同步 Domain 记录编译：closed 五键 → 冻结 persist 记录或稳定错误。不写 Store。

05-007 §3.4 已写死：

- `write` 只接受 canonical JSON bytes，size `1..16777216` 且与 `canonicalJsonUtf8Bytes` exact
- published record 固定 `kind=json`、`mediaType=application/json`、`lineage=[]`、`producedByAttemptRef=prepared attempt`、`retention={kind:"session"}`、`role=preparation_input`
- `contentDigest` 只调用 `sha256Digest(source)`
- `sourceHex` 是 even lowercase hex，decode 后即 source
- `resourceId` 服从 007 derived-key；`valueFingerprint` 已是 `sha256:` + 64 hex
- `canonicalJsonUtf8Bytes` 先走 `canonicalSafeIntegerDecimalBytes`，再闭区间 `1..16777216`
- `attemptRef` 只经 `canonicalExactRefBytes(...,"attempt")`；throw 映射为本页码

extra-key / 缺字段 / 非法 hex / 长度不匹配 / 越界 / 禁止键 `source` / `body` / `callback` / `execute` / `chunk` / `ciphertext` → `RESOURCE_INVALID`。

成功冻结 `{ resourceId, role, kind, mediaType, byteLength, contentDigest, valueFingerprint, lineage:[], producedByAttemptRef, retention:{kind:"session"} }`。

### 1.1 非目标

Store write / chunk / encryption；007-F 字面闸；011 整页。

## 2. 必要背景与系统边界

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。kernel SHA / integer / ExactRef 只读 import。

## 3. 架构位置与调用链

```text
compilePreparedInputResourcePersistRecordV1(...)
→ closed decode
→ hex→bytes + 整数闸 + SHA
→ 字面 kind/role/retention
→ frozen record 或 RESOURCE_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `result-resource.ts` / application / Host。

### 3.1 只读 accepted source

05-007 §3.4；`sha256Digest`；`canonicalSafeIntegerDecimalBytes`；`canonicalExactRefBytes`；`RESOURCE_INVALID`。禁止占用 `FX-ITEM-04-001`～`034`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-007.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-007-G.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/domain/prepared-input-persist-record.ts
packages/sdk/test/fixtures/item-04/prepared-input-persist-record.v1.json
packages/sdk/test/item-04/prepared-input-persist-record.test.ts
```

禁止改 007 / 011 / 12-009 整页页首；禁止改 `result-resource.ts`。

## 5. Contract

### CTR-ITEM-04-025

**Surface：** `packages/sdk/src/session/domain/prepared-input-persist-record.ts#compilePreparedInputResourcePersistRecordV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen persist record 或 `{ status:"error", code }`。

**稳定错误：** `RESOURCE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-04-035`。后继 Store write。

**版本：** `1`。Store / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host。无 `Date`。

## 7. 验收

`prepared-input-persist-record.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-035",contractVersion:1,cases:[...]}`。至少：一组独立 oracle 合法、长度不匹配非法、extra-key。expected digest 必须是 fixture 字面量。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/prepared-input-persist-record.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/prepared-input-write-intent.test.ts
git diff --check -- packages/sdk/src/session/domain/prepared-input-persist-record.ts packages/sdk/test/fixtures/item-04/prepared-input-persist-record.v1.json packages/sdk/test/item-04/prepared-input-persist-record.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 Store，或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 007 / 011 整页页首。
