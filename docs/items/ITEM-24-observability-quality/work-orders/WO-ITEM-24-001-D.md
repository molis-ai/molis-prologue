# WO-ITEM-24-001-D Audit-gate domain（auditBeforeCommit|auditAfterCommitRecoverable，无写闸）

> 本页是 ACT-ITEM-24-001 的 **001-D** 唯一开工入口。实现者只读本页、CTR-ITEM-24-018、以及 `AuditGate` 二字面。不得从 001-A projector、003/008 写闸、001-B Eval/Card 或 009 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-24` / `ACT-ITEM-24-001` 切片 `24-001-D` / `CTR-ITEM-24-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifyAuditGateV1`：闭集 `{ auditGate }`。**不覆盖** before-commit 写闸、Eval/Card、009 整页 |
| 已完成前置 | `WO-ITEM-24-001-A` / `001-C` `done/accepted`。本刀不调用它们，也不改 `schemas.ts` |
| 直接后继 | 001-B / 009 整页 / 010-B 仍 blocked。不得把它们标 ready |
| 迁移分类 | `全新实现` audit gate 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `AuditGate` 二字面 | **closed**（本页收窄到 `OBS_EVENT_INVALID`） |
| `02` before-commit 写闸 | **out of scope**（003 / 008） |
| `03` Eval / Card / 001-B | **out of scope** |
| `04` 009 整页 / 12-005 / 07-009 / 10-002 / 08-004 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；001-C 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001-B / 009 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 before-commit 写闸 / Host。不得把 001-B / 009 整页标 ready。未知字面（含 `beforeCommit`）与 extra-key 只发 `OBS_EVENT_INVALID`。

## 1. 功能与目标

给 AuditGate 一条同步 Domain 分类：closed `{ auditGate }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：

- `auditGate ∈ auditBeforeCommit | auditAfterCommitRecoverable`
- 本切片把未知字面钉到已有码 `OBS_EVENT_INVALID`，不发明 `OBS_AUDIT_GATE_INVALID`
- 本切片不实现 before-commit 业务 commit=0
- `beforeCommit` / `afterCommit` / `audit-before-commit` 非法

extra-key / 缺字段 / 未知字面 / 禁止键 `privacy` / `event` / `auditKind` / `payload` / `fingerprint` / `callback` / `execute` / `content` / `digest` / `sourceEventRef` / `projectionKind` → `OBS_EVENT_INVALID`。

成功 `{ status:"ok", value:{ auditGate } }`，递归 freeze。

### 1.1 非目标

001-A projector；001-C privacy；003/008 写闸；001-B Eval/Card；009 整页。

## 2. 必要背景与系统边界

`AuditGate` 已写死二字面。CTR-ITEM-24-003 已命名 `OBS_EVENT_INVALID`。001-A 只把 `auditGate` 当投影字段。本刀抽出独立 classify，不改 `schemas.ts`。

ITEM-24 独占 `packages/sdk/src/observability/**` 与 `packages/sdk/test/item-24/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyAuditGateV1({ auditGate })
→ decode 闭集
→ auditBeforeCommit|auditAfterCommitRecoverable
→ frozen { auditGate } 或 OBS_EVENT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `schemas.ts` / privacy-profile / secret-scan。

### 3.1 只读 accepted source

`AuditGate`；CTR-ITEM-24-003。禁止发明 `OBS_AUDIT_GATE_INVALID`。禁止占用 `FX-ITEM-24-001`～`012`、`FX-ITEM-24-016`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-24-observability-quality/contract.md
docs/items/ITEM-24-observability-quality/behavior.md
docs/items/ITEM-24-observability-quality/README.md
docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-001-A.md
docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-001-D.md
packages/sdk/src/observability/domain/audit-gate.ts
packages/sdk/test/item-24/fixtures/audit-gate.v1.json
packages/sdk/test/item-24/audit-gate.test.ts
```

禁止改 001-B / 009 整页页首为 ready；禁止改 `schemas.ts` / 001-A / 001-C / 008 产品文件。

root 闭集：`auditGate`。

## 5. Contract

### CTR-ITEM-24-018

**Surface：** `packages/sdk/src/observability/domain/audit-gate.ts#classifyAuditGateV1`。无 public export。

**输入 / 输出：** closed `{ auditGate }` → frozen `{ auditGate }` 或 `{ status:"error", code }`。

**稳定错误：** `OBS_EVENT_INVALID`。本切片不发 Host 码，不发 `OBS_AUDIT_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-24-013`。后继 001-A projector / 008 sink。Memory ≠ Host。

**版本：** `1`。把 before-commit 写闸 / 001-B / 009 整页放进本切片，或把 001-B / 009 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不实现写闸。

## 7. 验收

`audit-gate.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-24-013",contractVersion:1,cases:[...]}`。至少：二字面各合法、未知字面非法（含 `beforeCommit`）、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-24/audit-gate.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-24/privacy-profile.test.ts
git diff --check -- packages/sdk/src/observability/domain/audit-gate.ts packages/sdk/test/item-24/fixtures/audit-gate.v1.json packages/sdk/test/item-24/audit-gate.test.ts
```

DoD：仅本切片；写闸 / Host=0；001-B / 009 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 before-commit 写闸 / Eval / Host，或把 001-B / 009 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001-B / 009 整页页首。
