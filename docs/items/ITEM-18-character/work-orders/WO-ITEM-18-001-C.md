# WO-ITEM-18-001-C Character binding-availability domain（available|missing|disabled|stale|denied，无 persist）

> 本页是 ACT-ITEM-18-001 的 **001-C** 唯一开工入口。实现者只读本页、CTR-ITEM-18-016、以及 `ResolvedBinding.availability` 五字面。不得从 001 整页 draft/binding persist、001-A/B 或 fingerprint 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-001` 切片 `18-001-C` / `CTR-ITEM-18-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifyCharacterBindingAvailabilityV1`：闭集 `{ availability }`。**不覆盖** binding persist、fingerprint、001 整页 |
| 已完成前置 | `WO-ITEM-18-001-A` / `001-B` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 整页仍 blocked。不得把 18-001 / 10-002 / 08-004 / 19-001 / 21-001-A / 29-001 标 ready |
| 迁移分类 | `全新实现` availability 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `availability = available \| missing \| disabled \| stale \| denied` | **closed**（本页收窄到 `CHARACTER_INPUT_INVALID`） |
| `02` binding persist / fingerprint / exact ref 解析 | **out of scope** |
| `03` 001-A limit / 001-B state / 转移表 | **out of scope** |
| `04` 10-002 / 08-004 / 18-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 10/10；001-B 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 binding persist / fingerprint / exact ref 解析。不得把 001 整页或 10-002 / 08-004 标 ready。未知字面与 extra-key 只发 `CHARACTER_INPUT_INVALID`。

## 1. 功能与目标

给 Character binding 一条同步 Domain 分类：closed `{ availability }` → 冻结字面量或稳定错误。不写 persist，不算 digest，不读 Date。

合同已写死：

- `availability ∈ available | missing | disabled | stale | denied`
- 本切片把未知字面钉到已有码 `CHARACTER_INPUT_INVALID`，不发明 `CHARACTER_AVAILABILITY_INVALID`
- 本切片不发 `CHARACTER_BINDING_NOT_FOUND` / `CHARACTER_BINDING_DENIED` / `CHARACTER_BINDING_STALE` / `CHARACTER_DISABLED`（那些是 binding persist / new Run 的 runtime 码）

extra-key / 缺字段 / 未知字面 / 禁止键 `fingerprint` / `callback` / `execute` / `grant` / `latest` / `draft` / `bindings` / `cursor` / `path` → `CHARACTER_INPUT_INVALID`。

成功 `{ status:"ok", value:{ availability } }`，递归 freeze。

### 1.1 非目标

binding persist；fingerprint；001-A limit；001-B state；public facade。

## 2. 必要背景与系统边界

`ResolvedBinding.availability` 已写死五字面。CTR-ITEM-18-007 已命名 `CHARACTER_INPUT_INVALID`。binding persist 与 fingerprint 仍归 001 整页。

ITEM-18 独占 `packages/sdk/src/character/**` 与 `packages/sdk/test/item-18/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyCharacterBindingAvailabilityV1({ availability })
→ decode 闭集
→ available | missing | disabled | stale | denied
→ frozen { availability } 或 CHARACTER_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import list-limit / character-state。

### 3.1 只读 accepted source

`ResolvedBinding.availability`；CTR-ITEM-18-007。禁止发明 `CHARACTER_AVAILABILITY_INVALID`。禁止占用 `FX-ITEM-18-001`～`010`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-C.md
packages/sdk/src/character/domain/binding-availability.ts
packages/sdk/test/fixtures/item-18/binding-availability.v1.json
packages/sdk/test/item-18/p0/binding-availability.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A/B 产品文件。

root 闭集：`availability`。

## 5. Contract

### CTR-ITEM-18-016

**Surface：** `packages/sdk/src/character/domain/binding-availability.ts#classifyCharacterBindingAvailabilityV1`。无 public export。

**输入 / 输出：** closed `{ availability }` → frozen `{ availability }` 或 `{ status:"error", code }`。

**稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `CHARACTER_BINDING_NOT_FOUND` / `CHARACTER_BINDING_DENIED` / `CHARACTER_BINDING_STALE` / `CHARACTER_DISABLED`。

**Mock / 消费方：** focused `FX-ITEM-18-011`。后继 001 binding。Memory ≠ Host。

**版本：** `1`。把 binding persist / fingerprint / 001 整页放进本切片，或把 18-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。

## 7. 验收

`binding-availability.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-011",contractVersion:1,cases:[...]}`。至少：`available` 合法、`missing` 合法、`disabled` 合法、`stale` 合法、`denied` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/binding-availability.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/character-state.test.ts
git diff --check -- packages/sdk/src/character/domain/binding-availability.ts packages/sdk/test/fixtures/item-18/binding-availability.v1.json packages/sdk/test/item-18/p0/binding-availability.test.ts
```

DoD：仅本切片；persist/fingerprint=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 binding persist / fingerprint / exact ref 解析，或把 18-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
