# WO-ITEM-12-007-D Mock policy+sandbox kit 半边

> 本页是 ACT-ITEM-12-007 的 **007-D** 唯一开工入口。实现者只读本页、CTR-ITEM-12-026、已验收 [`007-A`](./WO-ITEM-12-007-A.md)、[`007-C`](./WO-ITEM-12-007-C.md)。这是 policy 的 **MockPolicyEvaluator + MockSandboxHost 组合 factory**半边：一次绑定 `clock`，输出 `{ evaluate, capabilities, apply, assert, revoke, loseCapability }`。必须调用 007-A 与 007-C，不重写。**不** OS、**不** crate、**不** 007-B、**不** 12-005-E、**不** Host execute。**不得把 12-005 / 12-007-B / 03-012 整页标 ready。** 不得占用 `FX-ITEM-12-001`～`021` / `003`。字母是 **`D`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-007` 切片 `12-007-D` / `CTR-ITEM-12-026` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | testing `bindMockPolicyKitV1`。**不覆盖** OS / crate / 007-B / 12-005 整页 |
| 已完成前置 | 007-A evaluator mock；007-C sandbox mock |
| 直接后继 | 更宽 TestKit。007-B / 12-005 整页仍 blocked |
| 迁移分类 | `适配复用` 007-A + 007-C 组合；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-A + 007-C | **closed** |
| `02` OS / crate / 007-B / 005-E | **out of scope** |
| `03` Host execute / Grant | **out of scope** |

本页关闭 ACT-007 的 **kit factory**半边。007-B 仍是 P1 OS。不把 12-005 标 ready。

**实现验收事实。** focused `9/9`；007-A 回归 `10/10`；007-C 回归 `14/14`；合计 `33/33`；allowlist tsc 0；`ARCHITECTURE_VALID`。一次 bind 得到 `evaluate` + sandbox 四方法 + `loseCapability`；方法引用 007-A / 007-C，源含 `bindMockPolicyEvaluatorV1` 与 `bindMockSandboxHostV1`，不含 `evaluatePolicy(` / `compileApplySandboxIntentV1(`。capabilities `osAdapter="none"`。clock expire 仍 `SANDBOX_LEASE_EXPIRED`；`loseCapability` 后 capabilities=`SANDBOX_UNAVAILABLE`。无 crate / `Date.now`。007-B / 12-005 整页仍 `incomplete/blocked`。独立复核未跑。

## 1. 功能与目标

`bindMockPolicyKitV1(input)`：

1. 闭集键恰好 `schemaVersion, clock`。`schemaVersion` 恰好 `1`。
2. 必须调用 `bindMockPolicyEvaluatorV1({schemaVersion:1})` 与 `bindMockSandboxHostV1({schemaVersion:1, clock})`。任一失败 → `RUNTIME_OPTIONS_INVALID`。
3. extra-key / `list` / `title` / `Date` / accessor / 非 `Object.prototype` → `RUNTIME_OPTIONS_INVALID`。
4. 合法输出冻结 `{ evaluate, capabilities, apply, assert, revoke, loseCapability }`，方法引用来自 007-A / 007-C，不重写。
5. capabilities 仍必须是 `osAdapter="none"`。evaluate 仍必须走生产 `evaluatePolicy`。

禁止 HMAC / `Date.now` / 建 crate / 改 007-A / 007-C / 标 007-B ready。

### 1.1 非目标

007-B OS、crate、12-005-E、Host execute、public TestKit export、标 12-005 ready。

## 2. 必要背景

007-A 只绑 evaluator。007-C 只绑 sandbox Host mock。CTR-ITEM-12-008 要两者同时存在且不冒充 OS。本刀只组合，不发明第三套决策/lease。

## 3. 架构位置

```text
future TestKit
→ bindMockPolicyKitV1
→ 007-A evaluate + 007-C HostSandboxPort
```

必须放在 `packages/sdk/src/testing/mock-policy-kit.ts`。禁止 public export。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/testing/mock-policy-kit.ts
packages/sdk/test/item-12/p0/mock-policy-kit.test.ts
packages/sdk/test/fixtures/item-12/mock-policy-kit.v1.json
docs/items/ITEM-12-policy-sandbox/contract.md
docs/items/ITEM-12-policy-sandbox/behavior.md
docs/items/ITEM-12-policy-sandbox/README.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-007-C.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-007-D.md
```

禁止改 007-A / 007-C 产品、007-B、005、roadmap、`FX-001`～`021`。禁止 leftover junk。

### 4.2 API

```ts
export function bindMockPolicyKitV1(input: unknown): Result;
```

稳定错误：factory 仅 `RUNTIME_OPTIONS_INVALID`。方法错误码仍归 007-A / 007-C。

## 5. Contract

### CTR-ITEM-12-026

**Surface：** testing `bindMockPolicyKitV1`。无 public export。无 crate。

**输入 / 输出：** `{schemaVersion, clock}` → `{ evaluate, capabilities, apply, assert, revoke, loseCapability }`。

**稳定错误：** factory 仅 `RUNTIME_OPTIONS_INVALID`。

**Mock / 消费方：** `FX-ITEM-12-022`。不得当 OS / 12-005 已通。

**版本：** `1`。重写 evaluate/lease / 加 crate / 标 12-005 ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。不重写 007-A / 007-C 语义。capabilities 永不声称 OS。

## 7. 验收

fixture `FX-ITEM-12-022`。至少：

- `bind-ok`：evaluate 与单独 007-A 同形；capabilities `osAdapter="none"`；apply+assert 与单独 007-C 同形
- `clock-expire`：组合后 ttl 过期仍 `SANDBOX_LEASE_EXPIRED`
- `lose-capability`：组合后 `loseCapability` 仍使 capabilities = `SANDBOX_UNAVAILABLE`
- `bad-clock`：clock 缺 `sample` → `RUNTIME_OPTIONS_INVALID`
- `extra-key`：根带 `list` → `RUNTIME_OPTIONS_INVALID`

测试 clock 用 `createVirtualClock` + `{sample: () => clock.now()}`，与 007-C 相同。产品源必须含 `bindMockPolicyEvaluatorV1` 与 `bindMockSandboxHostV1`，不得含 `evaluatePolicy(` / `compileApplySandboxIntentV1(`（证明不重写）。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-12/p0/mock-policy-kit.test.ts packages/sdk/test/item-12/p0/mock-policy.test.ts packages/sdk/test/item-12/p0/mock-sandbox-host.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/testing/mock-policy-kit.ts packages/sdk/test/item-12/p0/mock-policy-kit.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 一次 bind 得到 evaluate + sandbox 四方法 + loseCapability；不重写 007-A/C
- [x] 12-005 / 007-B 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 9/9；007-A 回归 10/10；007-C 回归 14/14；allowlist tsc 0；`ARCHITECTURE_VALID`。调用 007-A 与 007-C，不重写。capabilities `osAdapter="none"`。12-005 / 007-B 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 OS、crate、改 007-A/C、标 12-005 / 007-B ready 时停止。

## 9. 开工顺序

1. 页首已 `ready / done`。12-005 / 007-B 仍 blocked。
2. testing factory + `FX-ITEM-12-022` + focused 已交付。
3. §7 已跑绿。不得改 roadmap。不得 commit。
