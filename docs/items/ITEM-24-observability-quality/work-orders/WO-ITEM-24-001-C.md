# WO-ITEM-24-001-C Privacy-profile domain（standard|private，无 redaction）

> 本页是 ACT-ITEM-24-001 的 **001-C** 唯一开工入口。实现者只读本页、CTR-ITEM-24-017、以及 `PrivacyProfile` 二字面。不得从 001-A deny-key、001-B Eval/Card、004-A redactor 或 009 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-24` / `ACT-ITEM-24-001` 切片 `24-001-C` / `CTR-ITEM-24-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifyPrivacyProfileV1`：闭集 `{ privacy }`。**不覆盖** private 子集 redaction、Eval/Card、009 整页 |
| 已完成前置 | `WO-ITEM-24-001-A` `done/accepted`。本刀不调用它，也不改 `schemas.ts` |
| 直接后继 | 001-B / 009 整页 / 010-B 仍 blocked。不得把它们标 ready |
| 迁移分类 | `全新实现` privacy profile 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `PrivacyProfile` 二字面 | **closed**（本页收窄到 `OBS_EVENT_INVALID`） |
| `02` private 子集 redaction | **out of scope**（001-A / 004-A） |
| `03` Eval / Card / 001-B | **out of scope** |
| `04` 009 整页 / 12-005 / 07-009 / 10-002 / 08-004 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；001-A 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001-B / 009 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 private 子集 redaction / Host。不得把 001-B / 009 整页标 ready。未知字面（含 `public`）与 extra-key 只发 `OBS_EVENT_INVALID`。

## 1. 功能与目标

给 PrivacyProfile 一条同步 Domain 分类：closed `{ privacy }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：

- `privacy ∈ standard | private`
- 本切片把未知字面钉到已有码 `OBS_EVENT_INVALID`，不发明 `OBS_PRIVACY_INVALID`
- 本切片不实现 private 子集 redaction
- `public` / `none` / `standard_private` 非法

extra-key / 缺字段 / 未知字面 / 禁止键 `event` / `auditKind` / `auditGate` / `payload` / `fingerprint` / `callback` / `execute` / `content` / `digest` / `sourceEventRef` / `projectionKind` → `OBS_EVENT_INVALID`。

成功 `{ status:"ok", value:{ privacy } }`，递归 freeze。

### 1.1 非目标

001-A projector；004-A redactor；001-B Eval/Card；009 整页。

## 2. 必要背景与系统边界

`PrivacyProfile` 已写死二字面。CTR-ITEM-24-003 已命名 `OBS_EVENT_INVALID`。001-A 只把 `privacy` 当投影字段。本刀抽出独立 classify，不改 `schemas.ts`。

ITEM-24 独占 `packages/sdk/src/observability/**` 与 `packages/sdk/test/item-24/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyPrivacyProfileV1({ privacy })
→ decode 闭集
→ standard|private
→ frozen { privacy } 或 OBS_EVENT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `schemas.ts` / redactor / secret-scan。

### 3.1 只读 accepted source

`PrivacyProfile`；CTR-ITEM-24-003。禁止发明 `OBS_PRIVACY_INVALID`。禁止占用 `FX-ITEM-24-001`～`011`、`FX-ITEM-24-016`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-24-observability-quality/contract.md
docs/items/ITEM-24-observability-quality/behavior.md
docs/items/ITEM-24-observability-quality/README.md
docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-001-A.md
docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-001-C.md
packages/sdk/src/observability/domain/privacy-profile.ts
packages/sdk/test/item-24/fixtures/privacy-profile.v1.json
packages/sdk/test/item-24/privacy-profile.test.ts
```

禁止改 001-B / 009 整页页首为 ready；禁止改 `schemas.ts` / 001-A / 004-A 产品文件。

root 闭集：`privacy`。

## 5. Contract

### CTR-ITEM-24-017

**Surface：** `packages/sdk/src/observability/domain/privacy-profile.ts#classifyPrivacyProfileV1`。无 public export。

**输入 / 输出：** closed `{ privacy }` → frozen `{ privacy }` 或 `{ status:"error", code }`。

**稳定错误：** `OBS_EVENT_INVALID`。本切片不发 Host 码，不发 `OBS_PAYLOAD_REDACTED`。

**Mock / 消费方：** focused `FX-ITEM-24-012`。后继 001-A projector / 004-A redactor。Memory ≠ Host。

**版本：** `1`。把 private 子集 redaction / 001-B / 009 整页放进本切片，或把 001-B / 009 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不实现 redaction。

## 7. 验收

`privacy-profile.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-24-012",contractVersion:1,cases:[...]}`。至少：二字面各合法、未知字面非法（含 `public`）、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-24/privacy-profile.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-24/core-schema.test.ts
git diff --check -- packages/sdk/src/observability/domain/privacy-profile.ts packages/sdk/test/item-24/fixtures/privacy-profile.v1.json packages/sdk/test/item-24/privacy-profile.test.ts
```

DoD：仅本切片；redaction / Host=0；001-B / 009 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 private 子集 redaction / Eval / Host，或把 001-B / 009 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001-B / 009 整页页首。
