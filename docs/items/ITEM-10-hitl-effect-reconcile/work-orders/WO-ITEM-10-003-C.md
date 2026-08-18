# WO-ITEM-10-003-C prepared record 组装半边

> 本页是 ACT-ITEM-10-003 的 **003-C** 唯一开工入口。实现者只读本页、CTR-ITEM-10-029、已验收 [`WO-ITEM-10-003-B`](./WO-ITEM-10-003-B.md)、已验收 10-001 `decodeEffectRecordV1`。这是一份可独立观察的组合切片：003-B 信封 + caller `effectRef` → 10-001 prepared record。**不得把 10-003 / 10-002 整页标 ready。** 不得算 identity / request，不得吐 `policyRequestFingerprint`，不得 persist，不得 mint ref，不得占用 `FX-ITEM-10-002`。不得把 007 / 008 / 03-012 / 12-005 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-003` 切片 `10-003-C` / `CTR-ITEM-10-029` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `assemblePreparedEffectRecordV1`：003-B → 10-001 decode。**不覆盖** persist、identity、Grant、fence、10-003 整页 |
| 已完成前置 | `WO-ITEM-10-003-B` / `WO-ITEM-10-001` `done` |
| 直接后继 | 10-003 / 10-002 整页仍 blocked。不得把 12-005 / 03-012 标 ready |
| 迁移分类 | `适配复用` 003-B + 10-001 decode；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 003-B 信封 + 10-001 prepared 不变式 | **closed** |
| `02` identity / request / `policyRequestFingerprint` | **out of scope** |
| `03` persist / 10-004 CAS / Grant / fence 产品 | **out of scope** |
| `04` 10-003 / 10-002 / 12-005 / 03-012 整页 | **out of scope** |

本页关闭 10-003 的 **prepared record 组装半边**。service / persist 仍开。

**最终验收：`ACCEPT`。** focused 8/8；003-B 回归 8/8；10-001 回归 263/263；`ARCHITECTURE_VALID`。10-003 整页仍 `incomplete/blocked`。不得占用 `FX-ITEM-10-002`。

## 1. 功能与目标

003-B 已交出信封 + `inputHash`。10-001 已能 decode prepared 行，但没有 create-prepared 命令。本刀把二者收成一次 Domain 调用：合法则交出 10-001 prepared `EffectRecordV1`；非法一律 `EFFECT_INVALID`。

根闭集 3 键：`schemaVersion`、`prepare`、`effectRef`

- `schemaVersion=1`
- `prepare`：原样交给 `compilePrepareEffectInputV1`；失败原样 `EFFECT_INVALID`，decode=0
- `effectRef`：`validateExactRef(..., "effect")`；`revision` 必须是 `1`；Admin 错误收成 `EFFECT_INVALID`
- extra-key / `permissionSnapshotHash` / `identityFingerprint` / `requestFingerprint` / `policyRequestFingerprint` / `execute` / `path` / `origin` / `fetch` / `grant` / `fence` / `policyReceiptRef`：`EFFECT_INVALID`，003-B=0
- 合法：003-B 一次 → 组装 `{schemaVersion:1,ref:effectRef,sessionRef,operationRef,capability,implementationRef,effectClass,state:"prepared",inputHash,permissionSnapshotRef,expiresAt?}` → **一次** `decodeEffectRecordV1`
- 不把 `idempotencyKey` / `canonicalInput` 写入 record
- 不带 policy / approval / grant / fence / terminal / denial 键
- decode 失败原样 `EFFECT_INVALID`
- 不 persist；不 mint id；无 `Date`；数字字面不得下划线
- 源码不得出现 `https://`、`host/`、`fetch(`、`prologue-effect-identity-v1`、`prologue-effect-request-v1`
- 不复制 003-B / 10-001 公式

### 1.1 非目标

identity / request / `policyRequestFingerprint`；CAS / 10-004；Grant / fence；改 003-B / 10-001 产品；10-003 整页；占用 `FX-ITEM-10-002`。

## 2. 必要背景与系统边界

ITEM-10 独占 `agent/**` 与 `test/item-10/**`。Domain 只许 kernel 或同域 domain。必须调用已验收 003-B 与 10-001 decode，不得改它们，不得 import `policy/**`。

## 3. 架构位置与调用链

```text
assemblePreparedEffectRecordV1({schemaVersion,prepare,effectRef})
→ compilePrepareEffectInputV1(prepare)
→ decodeEffectRecordV1(prepared 行)
→ EffectRecordV1 state=prepared
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-C.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/domain/prepare-effect-record.ts
packages/sdk/test/fixtures/item-10/prepare-effect-record.v1.json
packages/sdk/test/item-10/p0/prepare-effect-record.test.ts
```

禁止改 10-001 / 003-B / 002-A 产品 / Host。fixture `FX-ITEM-10-007`。禁止占用 `FX-ITEM-10-001`～`006`。

## 5. Contract

### CTR-ITEM-10-029

**Surface：** `packages/sdk/src/agent/domain/prepare-effect-record.ts#assemblePreparedEffectRecordV1`。无 public export。

**输入 / 输出：** `{schemaVersion,prepare,effectRef}` → 10-001 prepared `EffectRecordV1` 或 `EFFECT_INVALID`。

**稳定错误：** `EFFECT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-10-007`。003-B / 10-001 回归。不要冻 10-003 整页。

**版本：** `1`。identity / persist / 10-003 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 tag。不读 snapshot hash。

## 7. 验收

`prepare-effect-record.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-10-007",contractVersion:1,cases:[...]}`。至少：合法无 expiry 的 record.`inputHash` 与同 `prepare` 调 003-B 相等且 `state="prepared"`；合法带 expiry；extra-key；`permissionSnapshotHash` 非法；`identityFingerprint` 非法。不把字面 digest 写进 fixture。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/prepare-effect-record.test.ts packages/sdk/test/item-10/p0/prepare-effect-input.test.ts packages/sdk/test/item-10/p0/state-transitions.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要算 identity / persist / 吐 fingerprint / 占用 `FX-ITEM-10-002` / 把 10-003 / 10-002 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。10-003 / 10-002 整页保持 blocked。
