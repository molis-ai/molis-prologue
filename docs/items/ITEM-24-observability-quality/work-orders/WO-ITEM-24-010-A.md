# WO-ITEM-24-010-A Memory OBS 装配（无 public / Eval / 写闸）

> 本页是 ACT-ITEM-24-010 的 **010-A** 唯一开工入口。实现者只读本页、CTR-ITEM-24-016、以及已验收 001-A / 002-A / 002-C / 003 / 004-A / 005 / 008 / 009-A / 009-B。不得从 010-B、006 Eval、007 Card 或 009 整页补猜 public / ITEM-13。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-24` / `ACT-ITEM-24-010` 切片 `24-010-A` / `CTR-ITEM-24-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 已验收投影 / redact / catalog / Memory sink / secret-scan Port 的 source-internal 装配。**不覆盖** Eval、Card、009 写闸、public facade |
| 已完成前置 | `WO-ITEM-24-001-A` / `002-A` / `002-C` / `003` / `004-A` / `005` / `008` / `009-A` / `009-B` `done/accepted` |
| 直接后继 | 010-B / 009 整页 / 006 / 007 仍 blocked。不得把 009 / 13-004 / 10-002 / 12-005 标 ready |
| 迁移分类 | `借鉴` 已验收 factory；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 已验收 OBS 切片 | **closed** |
| `02` 006 Eval / 007 Card | **out of scope** |
| `03` 009 整页 / ITEM-13 写闸 | **out of scope** |
| `04` public / package 激活 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；002-C/003 回归 13/13；scoped architecture 0 finding。主 Session scoped self-review Blocker/P1=`0/0`。009 整页仍 `incomplete/blocked`。allowlist tsc 因已验收 004-A/009-B 既有类型误差未能在本切片内清零，本文件自身无新增诊断。

**已完成。** 不得实现 Eval/Card/public/ITEM-13。不得把 009 整页标 ready。装配落在 `adapters/`，避免 application→adapter 越层。

## 1. 功能与目标

给已验收的 OBS 能力一份 source-internal Memory 装配：`createMemoryObservabilityModule()` 返回 frozen 五键。

用户结果：一次 factory 拿到 `redactor` / `catalog` / `audit` / `telemetry` / `secretScanner`，分别委托已验收 factory。缺省五键都在。

### 1.1 非目标

`@prologue/sdk` export；Eval / Card / CompletionEvidence；ITEM-13 写闸；Host journal；改 001～009 产品文件；009 整页 ready。

## 2. 必要背景与系统边界

Plan 写 010 依赖 003–009，所以必须排除 006 Eval、007 Card、009 写闸。本刀只装配已验收 Memory 纵切。

## 3. 架构位置与调用链

```text
createMemoryObservabilityModule()
→ redactor = createRedactionService()
→ catalog = createErrorCatalogService()
→ audit = createMemoryAuditSinkV1()
→ telemetry = createMemoryTelemetrySinkV1()
→ secretScanner = createMemorySecretScanner()
```

无 I/O 超出已验收 Memory sink。

### 3.1 只读 accepted source

上列五个 factory。禁止 import `Eval` / `CompletionEvidence` 标识符。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-24-observability-quality/contract.md
docs/items/ITEM-24-observability-quality/behavior.md
docs/items/ITEM-24-observability-quality/README.md
docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-010-A.md
packages/sdk/src/observability/adapters/memory-observability-module.ts
packages/sdk/test/fixtures/item-24/observability-module-v1.json
packages/sdk/test/item-24/observability-module.test.ts
```

禁止改 001-A/002/003/004-A/005/008/009-A/B 产品文件、`public/**`、009 整页页首。

Factory 无参数。返回 deep-frozen 恰好五键。不发明第六键。不包装第二套 redact/scan 语义。

## 5. Contract

### CTR-ITEM-24-016

**Surface：** `createMemoryObservabilityModule`。无 public export。

**输入 / 输出：** `()` → frozen `{ redactor, catalog, audit, telemetry, secretScanner }`。

**稳定错误：** 无新码。委托已验收 factory。

**Mock / 消费方：** focused test。后继 010-B public。Memory ≠ Host。

**版本：** `1`。加入 Eval/Card 或 public export 为 breaking。

## 6. 行为与边界

适用 BEH-009 无原文。N/A：ITEM-13、Eval。源码不得出现 `EvalReplay` / `CompletionEvidence`。

## 7. 验收

`observability-module-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-24-016",contractVersion:1,cases:[...]}`。至少：五键存在、secret-scan allow、redact canary、catalog 可 index、源码无 Eval。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-24/observability-module.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-24/secret-scanner-port.test.ts packages/sdk/test/item-24/projection.test.ts
git diff --check -- packages/sdk/src/observability/adapters/memory-observability-module.ts packages/sdk/test/fixtures/item-24/observability-module-v1.json packages/sdk/test/item-24/observability-module.test.ts
```

DoD：仅本切片文件；五键委托已验收 factory；无 public；009 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 Eval、ITEM-13，或把 009 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 module + fixture + focused test。
3. 跑 §7。
4. 不得改 009 整页页首。
