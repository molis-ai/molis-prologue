# WO-ITEM-12-007-A MockPolicyEvaluator 半边

> 本页是 ACT-ITEM-12-007 的 **007-A** 唯一开工入口。实现者只读本页、CTR-ITEM-12-024、已验收 [`012-002`](./WO-ITEM-12-002.md)、CTR-ITEM-12-008 两句 Mock 约束。这是 policy 的 **Memory MockPolicyEvaluator**半边：factory 捕获后，`evaluate` 必须调用生产 `evaluatePolicy`，与 `FX-ITEM-12-001` 矩阵逐案同形。**不** `mock-sandbox-host`、**不** `crates/prologue-sandbox`、**不** OS isolation、**不** 12-005-E、**不** Host execute、**不** Grant。**不得把 12-005 / 12-007-B / 12-009 / 03-012 整页标 ready。** 不得占用 `FX-ITEM-12-001`～`019`（只只读消费 `FX-ITEM-12-001`）。字母是 **`A`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-007` 切片 `12-007-A` / `CTR-ITEM-12-024` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | testing `bindMockPolicyEvaluatorV1`。**不覆盖** sandbox Host mock / crate / OS / 007-B |
| 已完成前置 | 12-002 production `evaluatePolicy`；`FX-ITEM-12-001` |
| 直接后继 | [`007-C`](./WO-ITEM-12-007-C.md) MockSandboxHost。007-B / 12-005 整页仍 blocked |
| 迁移分类 | `适配复用` CTR-ITEM-12-008 + 12-002；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 12-002 `evaluatePolicy` + `FX-ITEM-12-001` | **closed** |
| `02` mock-sandbox-host / crate / OS / 005-E | **out of scope**（007-B / 12-005 leftover） |
| `03` Host execute / Grant / 12-009 attach | **out of scope** |

本页关闭 ACT-007 的 **MockPolicyEvaluator**半边。Plan 里的 `mock-sandbox-host.ts`、`crates/prologue-sandbox/**`、P1 split/OS 测试仍开，归 007-B 或后续页。不把 12-005 标 ready。

**最终验收：`ACCEPT`。** focused `10/10` + parity `17/17`；12-002 回归 `29/29`；合计 `56/56`；allowlist tsc 0；`ARCHITECTURE_VALID`。`evaluate` 调用生产 `evaluatePolicy(`；`FX-ITEM-12-001` 14/8 只读同形。无 crate / `mock-sandbox-host` / OS 声称。12-005 / 007-B / 12-009 整页仍 blocked。

## 1. 功能与目标

`bindMockPolicyEvaluatorV1(input)`：

1. 闭集键恰好 `schemaVersion`。`schemaVersion` 恰好 `1`。
2. extra-key / `evaluate` / `list` / `title` / `Date` / accessor / 非 `Object.prototype` → `RUNTIME_OPTIONS_INVALID`。
3. 合法输出冻结 `{ evaluate }`。
4. `evaluate(raw)` **必须**调用生产 `evaluatePolicy(raw)` 并原样返回（含 throw `PolicyDomainError`）。禁止重写 precedence / never 变换 / reason。
5. bind 后改原 input 不得影响已绑定方法。

禁止 `Date.now` / HMAC / 发明 queryDigest / 复制 12-002 决策表 / 创建 `crates/prologue-sandbox` / 声称 `osAdapter` 不是 `"none"`。

### 1.1 非目标

`mock-sandbox-host.ts`、Tauri conformance crate、P1 split-policy、OS isolation、12-005-E、Host execute、标 12-005 / 007-B ready。

## 2. 必要背景

CTR-ITEM-12-008：`MockPolicyEvaluator` 运行 production pure evaluator。12-002 已写：Mock 不能重写 precedence。`FX-ITEM-12-001` 已是 002 的 14-case/8-mutant oracle；本刀只读消费，不得改 expected。12-005 leftover 否决 crate 与 005-E。

## 3. 架构位置

```text
future TestKit / ITEM-10 consumer
→ bindMockPolicyEvaluatorV1
→ evaluatePolicy（012-002 生产函数）
→ PolicyEvaluationResult | throw PolicyDomainError
```

必须放在 `packages/sdk/src/testing/`。禁止放进 `policy/domain`。禁止 public export。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/testing/mock-policy.ts
packages/sdk/test/item-12/p0/mock-policy.test.ts
packages/sdk/test/item-12/p0/mock-parity.test.ts
packages/sdk/test/fixtures/item-12/mock-policy.v1.json
docs/items/ITEM-12-policy-sandbox/contract.md
docs/items/ITEM-12-policy-sandbox/behavior.md
docs/items/ITEM-12-policy-sandbox/README.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-007-A.md
```

禁止改 12-001～006 / 008 / 009 / 005 产品、roadmap、`FX-ITEM-12-001` 正文。禁止新建 `007-C`。禁止 leftover junk。

### 4.2 API

```ts
export function bindMockPolicyEvaluatorV1(input: unknown): Result;
```

稳定错误：factory `RUNTIME_OPTIONS_INVALID`。`evaluate` 错误仍归 12-002（throw `PolicyDomainError`）。

## 5. Contract

### CTR-ITEM-12-024

**Surface：** testing `bindMockPolicyEvaluatorV1`。无 public export。无 sandbox Host。

**输入 / 输出：** `{schemaVersion}` → `{ evaluate }`。`evaluate` = 生产 `evaluatePolicy`。

**稳定错误：** factory 仅 `RUNTIME_OPTIONS_INVALID`。

**Mock / 消费方：** `FX-ITEM-12-020` + 只读 `FX-ITEM-12-001`。后继 TestKit。不得当 OS / 12-005 已通。

**版本：** `1`。重写 precedence / 加 Host mock / 标 12-005 ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。Mock 不能关闭 Tauri gate，也不能把 `osAdapter` 写成非 `none`。本刀不返回 capabilities。

## 7. 验收

fixture `FX-ITEM-12-020`。至少：

- `bind-ok`：合法 bind 得到 `evaluate`
- `extra-key`：根带 `evaluate` 或 `list` → `RUNTIME_OPTIONS_INVALID`
- `parity`：`FX-ITEM-12-001` 每个 case 的 mock `evaluate(input)` 与直接 `evaluatePolicy(input)` 深等（含 winner / reason / fingerprint）
- `throw-parity`：非法 input 与生产函数抛同一 `PolicyDomainError` reason
- `no-rewrite`：产品源含 `evaluatePolicy(`，不含 precedence 字面重排

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-12/p0/mock-policy.test.ts packages/sdk/test/item-12/p0/mock-parity.test.ts packages/sdk/test/item-12/p0/policy-evaluator.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/testing/mock-policy.ts packages/sdk/test/item-12/p0/mock-policy.test.ts packages/sdk/test/item-12/p0/mock-parity.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] Mock 调用生产 `evaluatePolicy`；`FX-ITEM-12-001` 矩阵同形；不改 001 正文
- [x] 无 crate / mock-sandbox-host / OS 声称
- [x] 12-005 / 007-B / 12-009 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 10/10；parity 17/17；012-002 回归 29/29；allowlist tsc 0；`ARCHITECTURE_VALID`。`evaluate` 调用生产 `evaluatePolicy`。`FX-ITEM-12-001` 只读且 14/8 同形。无 crate / mock-sandbox-host / OS 声称。12-005 / 007-B / 12-009 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 crate、OS isolation、005-E、改 12-002、标 12-005 ready 时停止。

## 9. 开工顺序

1. 页首已 `ready / done`。12-005 / 007-B / 12-009 整页仍 blocked。
2. testing factory + `FX-ITEM-12-020` + focused/parity 已交付。
3. §7 已跑绿。不得改 roadmap。不得 commit。
