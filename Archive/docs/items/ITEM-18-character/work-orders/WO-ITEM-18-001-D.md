# WO-ITEM-18-001-D Executor kind domain（character|default，无 resolution）

> 本页是 ACT-ITEM-18-001 的 **001-D** 唯一开工入口。实现者只读本页、CTR-ITEM-18-017、以及 `FrozenExecutorSnapshot.kind` 二字面。不得从 001 整页 draft/binding、001-A～C 或 fingerprint 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-001` 切片 `18-001-D` / `CTR-ITEM-18-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifyExecutorKindV1`：闭集 `{ kind }`。**不覆盖** resolution、fingerprint、001 整页 |
| 已完成前置 | `WO-ITEM-18-001-A`～`001-C` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 整页仍 blocked。不得把 18-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` executor kind 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `kind = character \| default` | **closed**（本页收窄到 `CHARACTER_INPUT_INVALID`） |
| `02` resolution / characterRef / fingerprint | **out of scope** |
| `03` 001-A limit / 001-B state / 001-C availability | **out of scope** |
| `04` 10-002 / 08-004 / 18-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；001-C 回归 10/10；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 resolution / characterRef / fingerprint。不得把 001 整页或 10-002 / 08-004 标 ready。未知字面与 extra-key 只发 `CHARACTER_INPUT_INVALID`。

## 1. 功能与目标

给 Frozen executor 一条同步 Domain 分类：closed `{ kind }` → 冻结字面量或稳定错误。不写 persist，不算 digest，不读 Date。

合同已写死：

- `kind ∈ character | default`
- 本切片把未知字面钉到已有码 `CHARACTER_INPUT_INVALID`，不发明 `CHARACTER_EXECUTOR_KIND_INVALID`
- 本切片不发 `CHARACTER_SNAPSHOT_UNAVAILABLE`
- 本切片不验 `characterRef`（那是 resolution）

extra-key / 缺字段 / 未知字面 / 禁止键 `characterRef` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `bindings` / `latest` → `CHARACTER_INPUT_INVALID`。

成功 `{ status:"ok", value:{ kind } }`，递归 freeze。

### 1.1 非目标

resolution；characterRef；001-A～C；public facade。

## 2. 必要背景与系统边界

`FrozenExecutorSnapshot.kind` 已写死二字面。CTR-ITEM-18-007 已命名 `CHARACTER_INPUT_INVALID`。resolution / fingerprint 仍归 001 整页。

ITEM-18 独占 `packages/sdk/src/character/**` 与 `packages/sdk/test/item-18/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyExecutorKindV1({ kind })
→ decode 闭集
→ character | default
→ frozen { kind } 或 CHARACTER_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import list-limit / character-state / binding-availability。

### 3.1 只读 accepted source

`FrozenExecutorSnapshot.kind`；CTR-ITEM-18-007。禁止发明 `CHARACTER_EXECUTOR_KIND_INVALID`。禁止占用 `FX-ITEM-18-001`～`011`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-D.md
packages/sdk/src/character/domain/executor-kind.ts
packages/sdk/test/fixtures/item-18/executor-kind.v1.json
packages/sdk/test/item-18/p0/executor-kind.test.ts
```

禁止改 001 整页页首为 ready；禁止改 07/08/10 产品文件；禁止改 001-A～C 产品文件。

root 闭集：`kind`。

## 5. Contract

### CTR-ITEM-18-017

**Surface：** `packages/sdk/src/character/domain/executor-kind.ts#classifyExecutorKindV1`。无 public export。

**输入 / 输出：** closed `{ kind }` → frozen `{ kind }` 或 `{ status:"error", code }`。

**稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `CHARACTER_SNAPSHOT_UNAVAILABLE` / `CHARACTER_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-18-012`。后继 001 resolver。Memory ≠ Host。

**版本：** `1`。把 resolution / fingerprint / 001 整页放进本切片，或把 18-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。

## 7. 验收

`executor-kind.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-012",contractVersion:1,cases:[...]}`。至少：`character` 合法、`default` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/executor-kind.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/binding-availability.test.ts
git diff --check -- packages/sdk/src/character/domain/executor-kind.ts packages/sdk/test/fixtures/item-18/executor-kind.v1.json packages/sdk/test/item-18/p0/executor-kind.test.ts
```

DoD：仅本切片；resolution/fingerprint=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 resolution / characterRef / fingerprint，或把 18-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
