# WO-ITEM-04-001-D Session-state domain（active|archived|purging|purged，无转移表）

> 本页是 ACT-ITEM-04-001 的 **001-D** 唯一开工入口。实现者只读本页、CTR-ITEM-04-017、以及 `SessionState` 四字面。不得从 001 session core、转移表 / purge 或 011 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-001` 切片 `04-001-D` / `CTR-ITEM-04-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifySessionStateV1`：闭集 `{ state }`。**不覆盖** 转移表、purge、key destroy、011 整页 |
| 已完成前置 | `WO-ITEM-04-001` / `001-A` / `001-B` / `001-C` `done/accepted`。本刀不调用它们，也不改 `session.ts` |
| 直接后继 | 011 整页仍 blocked。不得把它标 ready |
| 迁移分类 | `全新实现` session state 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `SessionState` 四字面 | **closed**（本页收窄到 `SESSION_INVALID`） |
| `02` 转移表 / purge | **out of scope**（001） |
| `03` Host / 011 整页 | **out of scope** |
| `04` 12-005 / 07-009 / 10-002 / 08-004 | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；001-C 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。011 整页仍 `incomplete/blocked`。

**已完成。** 不得实现转移表 / purge / Host。不得把 011 整页标 ready。未知字面（含 `running`）与 extra-key 只发 `SESSION_INVALID`。

## 1. 功能与目标

给 SessionState 一条同步 Domain 分类：closed `{ state }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：

- `state ∈ active | archived | purging | purged`
- 本切片把未知字面钉到已有码 `SESSION_INVALID`，不发明 `SESSION_STATE_INVALID`
- 本切片不实现转移表或 purge
- `running` / `deleted` / `live` 非法

extra-key / 缺字段 / 未知字面 / 禁止键 `persistence` / `keyRef` / `fingerprint` / `callback` / `execute` / `digest` / `owner` / `title` → `SESSION_INVALID`。

成功 `{ status:"ok", value:{ state } }`，递归 freeze。

### 1.1 非目标

001 session core；001-C persistence；011 native storage。

## 2. 必要背景与系统边界

`SessionState` 已写死四字面。001 session record 只把 `state` 当字段。本刀抽出独立 classify，不改 `session.ts`。

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifySessionStateV1({ state })
→ decode 闭集
→ active|archived|purging|purged
→ frozen { state } 或 SESSION_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `session.ts` / `session-persistence.ts` / application / Host。

### 3.1 只读 accepted source

`SessionState`；CTR-ITEM-04-001 已命名 `SESSION_INVALID`。禁止发明 `SESSION_STATE_INVALID`。禁止占用 `FX-ITEM-04-001`～`026`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-001.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-001-D.md
packages/sdk/src/session/domain/session-state.ts
packages/sdk/test/fixtures/item-04/session-state.v1.json
packages/sdk/test/item-04/session-state.test.ts
```

禁止改 011 整页页首为 ready；禁止改 `session.ts` / 001-C 产品文件。

root 闭集：`state`。

## 5. Contract

### CTR-ITEM-04-017

**Surface：** `packages/sdk/src/session/domain/session-state.ts#classifySessionStateV1`。无 public export。

**输入 / 输出：** closed `{ state }` → frozen `{ state }` 或 `{ status:"error", code }`。

**稳定错误：** `SESSION_INVALID`。本切片不发 Host 码。

**Mock / 消费方：** focused `FX-ITEM-04-027`。后继 001 session core。Memory ≠ Host。

**版本：** `1`。把转移表 / 011 整页放进本切片，或把 011 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不实现转移表。

## 7. 验收

`session-state.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-027",contractVersion:1,cases:[...]}`。至少：四字面各合法、未知字面非法（含 `running`）、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/session-state.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/session-persistence.test.ts
git diff --check -- packages/sdk/src/session/domain/session-state.ts packages/sdk/test/fixtures/item-04/session-state.v1.json packages/sdk/test/item-04/session-state.test.ts
```

DoD：仅本切片；转移表 / Host=0；011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要转移表 / Host，或把 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 011 整页页首。
