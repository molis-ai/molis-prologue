# WO-ITEM-14-007-A Output placement domain（inline / resource，无 AskUser / persist）

> 本页是 ACT-ITEM-14-007 的 **007-A** 唯一开工入口。实现者只读本页、CTR-ITEM-14-017、以及 CTR-ITEM-14-008 的 32KiB / binary 规则。不得从 007 整页 AskUser、10-002 Pending 或 ResultResource persist 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-14` / `ACT-ITEM-14-007` 切片 `14-007-A` / `CTR-ITEM-14-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | 纯 Domain `classifyToolOutputPlacementV1`：inline vs ResultResource。**不覆盖** AskUser、Pending、observation persist |
| 已完成前置 | `WO-ITEM-14-001` / `003`（003-A）`done/accepted`。CTR-ITEM-14-008 已写明 32KiB / binary |
| 直接后继 | 007 整页 / AskUser 仍 blocked。不得把 14-007 整页 / 10-002 / 13-004 / 08-004 标 ready |
| 迁移分类 | `全新实现` 放置分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-14-008 32KiB / binary | **closed**（本页收窄） |
| `02` AskUser / ITEM-10 Pending | **out of scope** |
| `03` ResultResource persist / 04 journal | **out of scope** |
| `04` 007 整页 projector + observation | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；004-A 回归 11/11；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 AskUser / Pending / Resource persist。不得把 007 / 10-002 / 13-004 整页标 ready。json/text 未过 schema/redaction 不得 inline。

## 1. 功能与目标

给 Tool output 一条同步 Domain 分类：closed `{ kind, bytes, schemaOk, redacted }` → `{ placement }` 或稳定错误。不写 Resource，不建 Pending。

- 32 KiB = `32768`。
- `kind ∈ json|text` 且 `schemaOk=true` 且 `redacted=true` 且 `bytes ≤ 32768` → `placement=inline`。
- `kind ∈ json|text` 且 `bytes > 32768` → `placement=resource`。
- `kind ∈ binary|multimodal` → `placement=resource`（不论 bytes）。
- `kind ∈ json|text` 且 `schemaOk=false` 或 `redacted=false` → `TOOL_OUTPUT_INVALID`。不得把未过 schema/redaction 的正文标 inline。

### 1.1 非目标

`ask-user.ts`；`output-projector.ts` persist；ITEM-10 Pending；改 001/003/004-A/006-A 产品文件；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-14-008：inline ≤32KiB 且过 schema/redaction；超过或 binary/multimodal 必须 Resource。本刀只判定放置，不创建 Resource，不投影 observation。

## 3. 架构位置与调用链

```text
classifyToolOutputPlacementV1({ kind, bytes, schemaOk, redacted })
→ decode closed facts
→ frozen { placement }
```

无 I/O、无 Promise、无 `Date`。

### 3.1 只读 accepted source

CTR-ITEM-14-008。禁止改 broker / 001 manifest。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-14-tool-runtime/contract.md
docs/items/ITEM-14-tool-runtime/behavior.md
docs/items/ITEM-14-tool-runtime/README.md
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-007.md
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-007-A.md
packages/sdk/src/tool/domain/output-placement.ts
packages/sdk/test/fixtures/item-14/output-placement.v1.json
packages/sdk/test/item-14/p0/output-placement.test.ts
```

禁止改 001/003/004-A/006-A 产品文件、007 整页页首。

root 闭集：`kind`、`bytes`、`schemaOk`、`redacted`。

- `kind` ∈ `json|text|binary|multimodal`
- `bytes` 非负整数，禁 `-0`，`≤ Number.MAX_SAFE_INTEGER`
- `schemaOk` / `redacted` boolean

32 KiB = `32768`。`bytes=32768` 的合法 json/text 仍 inline。extra-key / 缺字段 / 禁止键 `body` / `text` / `path` / `pending` → `TOOL_OUTPUT_PLACEMENT_INVALID`。

输出闭集：`placement` ∈ `inline|resource`。成功 `{ status:"ok", value }`。

## 5. Contract

### CTR-ITEM-14-017

**Surface：** `packages/sdk/src/tool/domain/output-placement.ts#classifyToolOutputPlacementV1`。无 public export。

**输入 / 输出：** closed facts → frozen `{ placement }` 或 `{ status:"error", code }`。

**稳定错误：** `TOOL_OUTPUT_PLACEMENT_INVALID`、`TOOL_OUTPUT_INVALID`。本切片不发 `TOOL_CONFIRMATION_REQUIRED`。

**Mock / 消费方：** focused `FX-ITEM-14-011`。后继 007 projector。Memory ≠ Host。

**版本：** `1`。把 AskUser / persist / 007 整页放进本切片，或把 14-007 / 10-002 整页标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Pending、Clock。无 `Date`。不读正文。

## 7. 验收

`output-placement.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-14-011",contractVersion:1,cases:[...]}`。至少：json 32KiB inline、32KiB+1 resource、binary resource、schema fail、redacted false、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/output-placement.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/tool-schedule.test.ts
git diff --check -- packages/sdk/src/tool/domain/output-placement.ts packages/sdk/test/fixtures/item-14/output-placement.v1.json packages/sdk/test/item-14/p0/output-placement.test.ts
```

DoD：仅本切片；AskUser/persist=0；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 AskUser、Resource persist 或把 14-007 / 10-002 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 007 整页页首。
