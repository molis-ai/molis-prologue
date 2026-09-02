# WO-ITEM-24-002-C SecretScanner Port

> 唯一开工入口。公共事实以 Contract CTR-ITEM-24-012 的 SecretScannerPort 与 009-B receipt 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-24` / `ACT-ITEM-24-002` 补刀（SecretScanner Port） |
| Design anchor / revision | `secret-scanner-port-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | CTR-012 Port 子集；CTR-010.2 / CTR-013；BEH-009 |
| 前置 | 002-A / 009-A / 009-B `done/accepted` |
| 迁移分类 | `借鉴` 002-A Port 形状 + 009-B issuer；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 3/3；009-B/002-A 回归 16/16；主 Session scoped self-review Blocker/P1=`0/0`。无 ITEM-13 / Eval。009 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 002-B Eval。不得把 009 整页标 ready。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 002-A / 009-B | **closed** |
| `02` 002-B Eval / Card | **out of scope** |
| `03` ITEM-13 / Host | **out of scope** |
| `04` 本刀 Port 形状 | **closed**（本轮写入） |

## 1. 功能与目标

给已验收的 `issueSecretScanDecisionV1` 一份 Port：`SecretScannerPort.scan` 只接受 009-B 同一闭集，返回同一 receipt。

### 1.1 非目标

Eval Port；ITEM-13；ResultResource；改 009-A/B 语义；009 整页 ready。

## 2. 必要背景与系统边界

002-A 因当时没有 scan schema 而禁止 `SecretScanner` 标识符。009-B 已拥有 receipt。本刀只 type-import 009-B 类型并包装 issuer。禁止 `/session/`、`/host/`、`Date`。

## 3. 架构位置与调用链

```text
createMemorySecretScanner().scan(input)
→ issueSecretScanDecisionV1(input)
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-24-observability-quality/contract.md
docs/items/ITEM-24-observability-quality/behavior.md
docs/items/ITEM-24-observability-quality/README.md
docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-002-C.md
packages/sdk/src/observability/ports/secret-scanner.ts
packages/sdk/test/item-24/secret-scanner-port.test.ts
```

禁止改 `secret-scan.ts`、002-A 三 Port、ITEM-13、009 整页页首。

Port 零 I/O。`scan` 可同步包装为 Promise。

## 5. Contract

### CTR-ITEM-24-012

**Surface：** `SecretScannerPort` + `createMemorySecretScanner`。无 public export。

**输入 / 输出：** 与 `issueSecretScanDecisionV1` 相同。

**稳定错误：** 复用 `OBS_EVENT_INVALID`。无新码。

**Mock / 消费方：** 本 Item focused test。后继 13-004。Memory ≠ Host。

**版本：** `1`。Port 改去读文件系统或 ResultResource 为 breaking。

## 6. 行为与边界

适用 BEH-009 无原文。N/A：ITEM-13 write、Host journal。源码标识符不得出现 `EvalReplay` / `CompletionEvidence`。

## 7. 验收

focused 包装 009-B 的 allow / extra / 无原文。009-B 回归绿。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-24/secret-scanner-port.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-24/secret-scan-drift.test.ts
git diff --check -- packages/sdk/src/observability/ports/secret-scanner.ts packages/sdk/test/item-24/secret-scanner-port.test.ts
```

DoD：Port scan 与 issuer 同形；无原文；002-A 源码禁令不回退；review Blocker/P1=0。

## 8. 失败与恢复

若必须实现 Eval、ITEM-13，或把 009 整页标 ready，停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Port + focused test。
3. 跑 §7。
