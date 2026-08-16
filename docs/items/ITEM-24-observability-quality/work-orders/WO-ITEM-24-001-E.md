# WO-ITEM-24-001-E Critical-audit-kind domain（15 字面，无 unknown）

> 本页是 ACT-ITEM-24-001 的 **001-E** 唯一开工入口。实现者只读本页、CTR-ITEM-24-019、以及 `CriticalAuditKind` 15 字面。不得从 001-A projector、event `kind`、001-B Eval/Card 或 009 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-24` / `ACT-ITEM-24-001` 切片 `24-001-E` / `CTR-ITEM-24-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifyCriticalAuditKindV1`：闭集 `{ auditKind }`。**不覆盖** 从 kind 推断、Host handshake、009 整页 |
| 已完成前置 | `WO-ITEM-24-001-A` / `001-C` / `001-D` `done/accepted`。本刀不调用它们，也不改 `schemas.ts` |
| 直接后继 | 001-B / 009 整页 / 010-B 仍 blocked。不得把它们标 ready |
| 迁移分类 | `全新实现` critical audit kind 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `CriticalAuditKind` 15 字面 | **closed**（本页收窄到 `OBS_EVENT_INVALID`） |
| `02` 从 event `kind` 推断 | **out of scope** |
| `03` Eval / Card / 001-B | **out of scope** |
| `04` 009 整页 / 12-005 / 07-009 / 10-002 / 08-004 | **out of scope** |

**最终验收：`ACCEPT`。** focused 21/21；001-D 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001-B / 009 整页仍 `incomplete/blocked`。

**已完成。** 不得从 `kind` 推断 / 实现 Host。不得把 001-B / 009 整页标 ready。未知字面（含 `unknown` 与 `host-handshake`）与 extra-key 只发 `OBS_EVENT_INVALID`。

## 1. 功能与目标

给 CriticalAuditKind 一条同步 Domain 分类：closed `{ auditKind }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：

- `auditKind ∈ host_handshake | credential_lifecycle | policy_deny | policy_grant | approval_decision | effect_prepare | effect_dispatch | effect_terminal | effect_reconcile | secret_scan_decision | secret_scan_override | secure_delete | key_destroy | migration_cutover | release_verdict`
- 本切片把未知字面钉到已有码 `OBS_EVENT_INVALID`，不发明 `OBS_AUDIT_KIND_INVALID`
- 本切片不接受 legal `unknown`，不从 `kind` 推断
- `host-handshake` / `audit` / `unknown` 非法

extra-key / 缺字段 / 未知字面 / 禁止键 `privacy` / `event` / `auditGate` / `payload` / `fingerprint` / `callback` / `execute` / `content` / `digest` / `sourceEventRef` / `projectionKind` / `kind` → `OBS_EVENT_INVALID`。

成功 `{ status:"ok", value:{ auditKind } }`，递归 freeze。

### 1.1 非目标

001-A projector；001-C privacy；001-D gate；001-B Eval/Card；009 整页。

## 2. 必要背景与系统边界

`CriticalAuditKind` 已写死 15 字面、无 legal unknown。CTR-ITEM-24-003 已命名 `OBS_EVENT_INVALID`。001-A 只把 `auditKind` 当投影字段。本刀抽出独立 classify，不改 `schemas.ts`。

ITEM-24 独占 `packages/sdk/src/observability/**` 与 `packages/sdk/test/item-24/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyCriticalAuditKindV1({ auditKind })
→ decode 闭集
→ 15 字面之一
→ frozen { auditKind } 或 OBS_EVENT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `schemas.ts` / privacy-profile / audit-gate / secret-scan。

### 3.1 只读 accepted source

`CriticalAuditKind`；CTR-ITEM-24-003。禁止发明 `OBS_AUDIT_KIND_INVALID`。禁止占用 `FX-ITEM-24-001`～`013`、`FX-ITEM-24-016`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-24-observability-quality/contract.md
docs/items/ITEM-24-observability-quality/behavior.md
docs/items/ITEM-24-observability-quality/README.md
docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-001-A.md
docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-001-E.md
packages/sdk/src/observability/domain/audit-kind.ts
packages/sdk/test/item-24/fixtures/audit-kind.v1.json
packages/sdk/test/item-24/audit-kind.test.ts
```

禁止改 001-B / 009 整页页首为 ready；禁止改 `schemas.ts` / 001-A / 001-C / 001-D 产品文件。

root 闭集：`auditKind`。

## 5. Contract

### CTR-ITEM-24-019

**Surface：** `packages/sdk/src/observability/domain/audit-kind.ts#classifyCriticalAuditKindV1`。无 public export。

**输入 / 输出：** closed `{ auditKind }` → frozen `{ auditKind }` 或 `{ status:"error", code }`。

**稳定错误：** `OBS_EVENT_INVALID`。本切片不发 Host 码，不发 `OBS_AUDIT_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-24-014`。后继 001-A projector / 008 sink。Memory ≠ Host。

**版本：** `1`。把从 kind 推断 / 001-B / 009 整页放进本切片，或把 001-B / 009 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不从 `kind` 推断。

## 7. 验收

`audit-kind.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-24-014",contractVersion:1,cases:[...]}`。至少：15 字面各合法、未知字面非法（含 `unknown` 与 `host-handshake`）、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-24/audit-kind.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-24/audit-gate.test.ts
git diff --check -- packages/sdk/src/observability/domain/audit-kind.ts packages/sdk/test/item-24/fixtures/audit-kind.v1.json packages/sdk/test/item-24/audit-kind.test.ts
```

DoD：仅本切片；推断 / Host=0；001-B / 009 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要从 kind 推断 / Eval / Host，或把 001-B / 009 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001-B / 009 整页页首。
