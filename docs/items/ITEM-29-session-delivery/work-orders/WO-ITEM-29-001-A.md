# WO-ITEM-29-001-A Delivery envelope shape（body / inject，无 journal / hop）

> 本页是 ACT-ITEM-29-001 的 **001-A** 唯一开工入口。实现者只读本页、CTR-ITEM-29-014、以及 CTR-ITEM-29-001/013 的 body/inject 界限。不得从 001 整页 fingerprint、hop/TTL 或 Session inject persist 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-A` / `CTR-ITEM-29-014` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | 纯 Domain `validateDeliveryEnvelopeShapeV1`：kind × body/inject 形状与字节界。**不覆盖** ExactRef、hop、TTL、journal、fingerprint |
| 已完成前置 | 无产品代码前置。只读 CTR-ITEM-29-001/013 字面界限 |
| 直接后继 | leftover envelope 核心已由 [`WO-ITEM-29-001-CORE`](./WO-ITEM-29-001-CORE.md) 关闭。leftover envelope draft 已由 [`WO-ITEM-29-001-ENVELOPE`](./WO-ITEM-29-001-ENVELOPE.md) 关闭。leftover timed shape 信封已由 [`WO-ITEM-29-001-SEAL`](./WO-ITEM-29-001-SEAL.md) 领取。001 整页 / hop / journal 仍 blocked。不得把 29-001 整页 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` shape 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-29-001 body/labels 界 | **closed**（本页收窄） |
| `02` 001 整页 fingerprint / ExactRef | **out of scope** |
| `03` hop / TTL / Date | **out of scope** |
| `04` Session injection persist | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 hop / TTL / fingerprint / journal。不得把 001 / 10-002 / 08-004 整页标 ready。inline `16384` 合法，`16385` 为 `DELIVERY_PAYLOAD_TOO_LARGE`。

## 1. 功能与目标

给 Delivery draft 一条同步 Domain 校验：closed `{ kind, body?, injectedItems?, labels? }` → 冻结 shape 或稳定错误。不 mint ref，不算 fingerprint，不读 Date。

- `kind ∈ notify|request|response|handoff|status|cancel_request|inject_items`
- 非 `inject_items`：必有 `body`，不得有 `injectedItems`
- `inject_items`：不得有 `body`，`injectedItems` 长度 `1..64`
- `body.kind=inline`：`mediaType ∈ text/plain|application/json`，`text` UTF-8 ≤ `16384`
- `body.kind=resource`：闭集仅 `{ kind:"resource" }`（本刀不验 ExactRef）
- `labels` 若出现：普通对象，项数 ≤16；key UTF-8 1..64，value UTF-8 0..256，无 NUL
- inject item：`{ kind:"text", text, provenanceCode, instructionRole:"data" }` 或 `{ kind:"resource", provenanceCode, instructionRole:"data" }`
- `instructionRole` 必须是 `"data"`
- extra `owner` / `appId` / `principalId` / `hopCount` / `createdAt` / `expiresAt` / `fingerprint` → `DELIVERY_INVALID`

### 1.1 非目标

ExactRef / OwnerScope；hop 派生；TTL / Clock；canonical fingerprint；journal；Session inject Port；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-29-001：inline ≤16 KiB、labels 16/64/256、普通 kind 与 inject 互斥。CTR-ITEM-29-013：inject 1..64、永远 untrusted data。本刀不派生 hop，不比较时间。

## 3. 架构位置与调用链

```text
validateDeliveryEnvelopeShapeV1({ kind, body?, injectedItems?, labels? })
→ decode closed draft
→ kind × body/inject 表 + 字节界
→ frozen { kind, body?, injectedItems?, labels? }
```

无 I/O、无 Promise、无 `Date`。

### 3.1 只读 accepted source

CTR-ITEM-29-001 / 013。禁止占用 `FX-ITEM-29-001`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-A.md
packages/sdk/src/delivery/domain/envelope-shape.ts
packages/sdk/test/fixtures/item-29/envelope-shape.v1.json
packages/sdk/test/item-29/p0/envelope-shape.test.ts
```

禁止改 08/10/12/14/15 产品文件、001 整页页首。

16 KiB = `16384`。`text` 超限 → `DELIVERY_PAYLOAD_TOO_LARGE`。inject 数量 0 或 >64 → `DELIVERY_INJECTION_TOO_LARGE`。inject 形状 / `instructionRole` 非法 → `DELIVERY_INJECTION_INVALID`。其余形状 → `DELIVERY_INVALID`。

`provenanceCode` 非空、无 NUL。缺省字段保持 absent。

成功 `{ status:"ok", value }`，递归 freeze。

## 5. Contract

### CTR-ITEM-29-014

**Surface：** `packages/sdk/src/delivery/domain/envelope-shape.ts#validateDeliveryEnvelopeShapeV1`。无 public export。

**输入 / 输出：** closed draft → frozen shape 或 `{ status:"error", code }`。

**稳定错误：** `DELIVERY_INVALID`、`DELIVERY_PAYLOAD_TOO_LARGE`、`DELIVERY_INJECTION_INVALID`、`DELIVERY_INJECTION_TOO_LARGE`。本切片不发 `DELIVERY_TTL_INVALID` / `DELIVERY_HOP_LIMIT_EXCEEDED`。

**Mock / 消费方：** focused `FX-ITEM-29-014`。后继 001 fingerprint。Memory ≠ Host。

**版本：** `1`。把 hop / Date / fingerprint / 001 整页放进本切片，或把 29-001 / 10-002 / 08-004 整页标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、Session。无 `Date`。

## 7. 验收

`envelope-shape.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-014",contractVersion:1,cases:[...]}`。至少：notify inline 合法、16384 合法、16385 payload too large、inject 合法、inject 65 超限、owner extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-29/p0/envelope-shape.test.ts
git diff --check -- packages/sdk/src/delivery/domain/envelope-shape.ts packages/sdk/test/fixtures/item-29/envelope-shape.v1.json packages/sdk/test/item-29/p0/envelope-shape.test.ts
```

DoD：仅本切片；journal/hop=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 hop、fingerprint 或把 29-001 / 10-002 / 08-004 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 整页页首。
