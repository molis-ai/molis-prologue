# WO-ITEM-31-001-KINDS UI-control observation kinds 数组 Domain（无 observe / 无 Host）

> 本页是 ACT-ITEM-31-001 的 **001-KINDS** 唯一开工入口。实现者只读本页、CTR-ITEM-31-010、公共类型 `UiObserveInput.kinds`、已验收 [`001-A`](./WO-ITEM-31-001-A.md)。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ kinds }` → **必须调用** 001-A。**不是** classify 微 WO。**不是** 001-A 再包一层单字面。**不是** bounds。**不是** observe I/O。**不得把 31-001 / 10-002 / 12-005 / 13-004 / 08-004 整页标 ready。** 不得改 001-A / 001-B / 001-C 产品函数体。不得占用 `FX-ITEM-31-001`～`009`。字母名是 **`KINDS`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-31` / `ACT-ITEM-31-001` 切片 `31-001-KINDS` / `CTR-ITEM-31-010` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 10/10 + 001-A 9/9；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateUiObservationKindsV1`。**不覆盖** bounds / abortSignal / observe / 001 整页 |
| 已完成前置 | `WO-ITEM-31-001-A` `done/accepted`。本刀必须调用 001-A。不调用 001-B / 001-C |
| 直接后继 | leftover bounds 数值界 / adapter / Host 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` 001-A 四字面 + 15-001-G 数组姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `UiObserveInput.kinds` + 001-A 四字面 | **closed**（本刀 leftover 钉） |
| `02` `UiObservationBounds` 数值界 / abortSignal | **out of scope** |
| `03` observe I/O / adapter / Host | **out of scope** |
| `04` 31-001 / 10-002 / 12-005 / 13-004 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **observation kinds 数组 Domain** 半边。不把 001 标 ready。bounds / Host 仍开。

## 1. 功能与目标

给 UI-control observe 一条同步 Domain 校验：closed `{ kinds }` → 冻结 unique 数组或稳定错误。不读 bounds，不 observe，不 persist。

### 1.1 leftover 钉

根闭集恰好一键：`kinds`。

- `kinds` leftover 钉：`Array.prototype`、dense、数据描述符、own keys 仅下标+`length`
- 长度 leftover 钉：`1..4`（四字面闭集 unique 子集；空 observe fail closed）
- 每个成员 **必须**调用 `classifyUiObservationKindV1({ kind })`。只传 `{ kind }`。001-A 错误原样返回
- 成员必须唯一，保持输入序；重复 → `UI_OBSERVATION_INVALID`
- extra-key（含 `targetRef` / `bounds` / `abortSignal` / `fingerprint` / `callback` / `execute` / `grant`）/ 非 dense / 非数组 / 空 / `length>4` → `UI_OBSERVATION_INVALID`
- 不发明 `UI_KINDS_INVALID`
- **禁止**调用 `classifyUiActionKindV1` / `classifyUiPointerButtonV1` / `sha256Digest`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`

成功 `{ status:"ok", value:{ kinds } }`，递归 freeze。

优先级：根信封 → 数组结构 / 空 / 超长 → 001-A → 唯一性。

### 1.2 非目标

bounds 数值界；abortSignal；observe I/O；001-B/C；001 整页。

## 2. 必要背景与系统边界

`UiObserveInput.kinds` 已写死 `readonly UiObservationKind[]`。001-A 已钉四字面。本刀只组合数组，不发明第五 kind，不钉 width/height。架构 `classifyPath` 只认 `ui-control/domain/`。

## 3. 架构位置与调用链

```text
validateUiObservationKindsV1({ kinds })
→ 根一键
→ dense unique 1..4
→ classifyUiObservationKindV1({ kind }) 逐项
→ freeze 或 UI_OBSERVATION_INVALID
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-31-ui-control/contract.md
docs/items/ITEM-31-ui-control/behavior.md
docs/items/ITEM-31-ui-control/README.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-A.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-KINDS.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/ui-control/domain/observation-kinds.ts
packages/sdk/test/item-31/fixtures/observation-kinds.v1.json
packages/sdk/test/item-31/p0/observation-kinds.test.ts
```

禁止改 001-A / 001-B / 001-C 产品函数体。禁止占用 `FX-ITEM-31-001`～`009`。禁止把 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`targetRef` / `bounds` / `abortSignal` / `fingerprint` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-31-010

**Surface：** `packages/sdk/src/ui-control/domain/observation-kinds.ts#validateUiObservationKindsV1`。无 public export。

**输入 / 输出：** closed `{ kinds }` → frozen unique `UiObservationKind[]`。

**稳定错误：** `UI_OBSERVATION_INVALID`。本切片不发 `UI_CONTROL_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-31-010`。001-A 回归。后继 observe bounds。不要冻 001 整页。

**版本：** `1`。bounds / observe / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 observe。不 persist。

## 7. 验收

`observation-kinds.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-31-010",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-dom` | `["dom"]` → `ok` |
| `legal-two` | `["dom","screenshot"]` 保序 → `ok` |
| `empty` | `[]` → `UI_OBSERVATION_INVALID` |
| `extra-key` | 根含 `targetRef` → `UI_OBSERVATION_INVALID` |
| `unknown-kind` | 含 `"video"` → `UI_OBSERVATION_INVALID` |
| `duplicate` | `["dom","dom"]` → `UI_OBSERVATION_INVALID` |
| `too-long` | length 5 → `UI_OBSERVATION_INVALID` |
| `not-array` | `kinds={}` → `UI_OBSERVATION_INVALID` |

另证：源码含 `classifyUiObservationKindV1` 调用；不得含 `classifyUiActionKindV1` / `classifyUiPointerButtonV1` / `sha256Digest` / `new Date` / `from "../../host`。001-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/observation-kinds.test.ts packages/sdk/test/item-31/p0/observation-kind.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/ui-control/domain/observation-kinds.ts packages/sdk/test/item-31/p0/observation-kinds.test.ts
git diff --check -- packages/sdk/src/ui-control/domain/observation-kinds.ts packages/sdk/test/item-31/fixtures/observation-kinds.v1.json packages/sdk/test/item-31/p0/observation-kinds.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-A；不调 001-B / 001-C
- [x] 单/两项合法；empty / extra / unknown / duplicate / too-long 为 `UI_OBSERVATION_INVALID`
- [x] 不改 001-A/B/C 产品；001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 bounds 数值界 / observe / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
