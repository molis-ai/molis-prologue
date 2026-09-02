# WO-ITEM-04-007-F Prepared-input write-intent domain（§3.4 字面 role，无 persist）

> 本页是 ACT-ITEM-04-007 的 **007-F** 唯一开工入口。实现者只读本页、CTR-ITEM-04-023、以及 05-007 §3.4 已写死的 `preparation_input` write 字段。不得从 Resource persist、Port、body 或 011 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-007` 切片 `04-007-F` / `CTR-ITEM-04-023` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `compilePreparedInputResourceWriteIntentV1`：闭集 `{ resourceId, canonicalJsonUtf8Bytes, valueFingerprint, idempotencyKey }`。**不覆盖** persist、body、Port、011 整页 |
| 已完成前置 | `WO-ITEM-04-007-E` / `WO-ITEM-02-017` `done/accepted`。本刀不改 `result-resource.ts` |
| 直接后继 | 05-007 整页仍 blocked。不得把它或 011 / 02-011 / 12-009 标 ready |
| 迁移分类 | `全新实现` 已写死 write 字面；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 05-007 §3.4 `role` / `mediaType` / write 字段 | **closed**（本页按已写死字面收口 ITEM-04 Domain owner） |
| `02` Resource persist / body / Port | **out of scope** |
| `03` 05-007-E receipt digest | **out of scope**（ITEM-05 已验收） |
| `04` 05-007 / 04-011 / 02-011 / 12-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；007-E 回归 10/10；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得实现 persist / body / Port。不得把 007 / 011 整页标 ready。非法只发 `RESOURCE_INVALID`。

## 1. 功能与目标

给 `preparation_input` write 一条同步 Domain 意图编译：closed 四键 → 冻结意图或稳定错误。不读 Host，不写 Store，不读 body。

05-007 §3.4 已写死、且指定 ITEM-04 为 persist owner：

- `role` 字面 = `preparation_input`（不是输入键）
- `mediaType` 字面 = `application/json`（不是输入键）
- `resourceId` / `idempotencyKey` 服从 007 derived-key：`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` 且 UTF-8 `1..256`
- `valueFingerprint` 已是 `sha256:` + 64 lowercase hex
- `canonicalJsonUtf8Bytes` 只调用 accepted `canonicalSafeIntegerDecimalBytes`；`undefined` → `RESOURCE_INVALID`
- 不把 `source` / `callContext` / `contentDigest` 放进本闭集（body 与 process-local capability 归 persist）

extra-key / 缺字段 / 非法 id / 非法 digest / 整数 helper `undefined` / 禁止键 `source` / `body` / `callback` / `execute` / `purpose` / `role` / `mediaType` → `RESOURCE_INVALID`。

成功输出冻结 `{ resourceId, role:"preparation_input", mediaType:"application/json", canonicalJsonUtf8Bytes, valueFingerprint, idempotencyKey }`。

### 1.1 非目标

Resource persist / body / Port；05-007-E digest；007-B bind；011 整页。

## 2. 必要背景与系统边界

05-007 整页仍 blocked。§3.4 write 字面只依赖已写死 role/type、007 derived-key 与 02-017 整数 bytes，是 ITEM-04 最近可解的 persist-seam 合同纠偏。

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。kernel helper 只读 import。

## 3. 架构位置与调用链

```text
compilePreparedInputResourceWriteIntentV1({ resourceId, canonicalJsonUtf8Bytes, valueFingerprint, idempotencyKey })
→ closed decode
→ 整数 bytes + digest/key 闸
→ 字面 role/type
→ frozen intent 或 RESOURCE_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `result-resource.ts` / application / Host / `function/**`。

### 3.1 只读 accepted source

05-007 §3.4；`canonicalSafeIntegerDecimalBytes`；CTR-ITEM-04-005 已命名 `RESOURCE_INVALID`。禁止发明新码。禁止占用 `FX-ITEM-04-001`～`032`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-007.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-007-F.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/domain/prepared-input-write-intent.ts
packages/sdk/test/fixtures/item-04/prepared-input-write-intent.v1.json
packages/sdk/test/item-04/prepared-input-write-intent.test.ts
```

禁止改 007 / 011 / 02-011 / 12-009 整页页首为 ready；禁止改 `result-resource.ts`。

root 闭集：`resourceId`、`canonicalJsonUtf8Bytes`、`valueFingerprint`、`idempotencyKey`。

## 5. Contract

### CTR-ITEM-04-023

**Surface：** `packages/sdk/src/session/domain/prepared-input-write-intent.ts#compilePreparedInputResourceWriteIntentV1`。无 public export。

**输入 / 输出：** closed 四键 → frozen write intent 或 `{ status:"error", code }`。

**稳定错误：** `RESOURCE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-04-033`。后继 persist Port。

**版本：** `1`。persist / body / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不读 body。

## 7. 验收

`prepared-input-write-intent.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-033",contractVersion:1,cases:[...]}`。至少：一组合法、非法 bytes、extra-key（`source`）。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/prepared-input-write-intent.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/result-resource-purpose.test.ts
git diff --check -- packages/sdk/src/session/domain/prepared-input-write-intent.ts packages/sdk/test/fixtures/item-04/prepared-input-write-intent.v1.json packages/sdk/test/item-04/prepared-input-write-intent.test.ts
```

DoD：仅本切片；persist / Host=0；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 persist / Host，或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 007 / 011 整页页首。
