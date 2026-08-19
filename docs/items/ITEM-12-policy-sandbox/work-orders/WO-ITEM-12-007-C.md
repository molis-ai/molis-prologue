# WO-ITEM-12-007-C MockSandboxHost 半边

> 本页是 ACT-ITEM-12-007 的 **007-C** 唯一开工入口。实现者只读本页、CTR-ITEM-12-025、已验收 [`005-D`](./WO-ITEM-12-005-D.md) Port 形、[`005-A`](./WO-ITEM-12-005-A.md) / [`005-B`](./WO-ITEM-12-005-B.md) compile、[`007-A`](./WO-ITEM-12-007-A.md)、CTR-ITEM-12-008 Mock 两句。这是 policy 的 **Memory MockSandboxHost**半边：实现 `HostSandboxPort` 四方法，capabilities 必须与 005-D 同形诚实 `osAdapter="none"` + `provenBoundaries=[]`。clock / revoke / capability loss 必须可注入。**不** OS isolation、**不** `crates/prologue-sandbox`、**不** 007-B、**不** 12-005-E、**不** Host execute。**不得把 12-005 / 12-007-B / 03-012 整页标 ready。** 不得占用 `FX-ITEM-12-001`～`020` / `003`。字母是 **`C`**。`007-B` 仍空给 P1 OS。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-007` 切片 `12-007-C` / `CTR-ITEM-12-025` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | testing `bindMockSandboxHostV1`。**不覆盖** OS / crate / 007-B / 12-005 整页 |
| 已完成前置 | 005-A/B compile；005-D Port 形 + `osAdapter="none"`；007-A evaluator mock |
| 直接后继 | [`007-D`](./WO-ITEM-12-007-D.md) kit factory。007-B / 12-005 整页仍 blocked |
| 迁移分类 | `适配复用` CTR-ITEM-12-008 + 005-D 可见形；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 005-D Port 四方法 + 005-A/B compile | **closed** |
| `02` OS / crate / 005-E / 007-B | **out of scope** |
| `03` Host execute / Grant / 03-012 | **out of scope** |

本页关闭 ACT-007 的 **MockSandboxHost**半边。007-B 仍是 P1 OS conformance，不得改其页首。不把 12-005 标 ready。

**实现验收事实。** focused `14/14`；005-D Port 回归 `14/14`；allowlist tsc 0；`ARCHITECTURE_VALID`。capabilities 诚实 `osAdapter="none"` 且 `provenBoundaries=[]`。VirtualClock `advanceBy` 过 ttl 后 assert=`SANDBOX_LEASE_EXPIRED`；revoke 后再 assert=`SANDBOX_LEASE_REVOKED`；`loseCapability` 后四方法=`SANDBOX_UNAVAILABLE`。源调用 `compileApplySandboxIntentV1(` 与 `compileRevokeSandboxLeaseInputV1(`，不含 `Date.now` / `sandbox-exec` / `prologue-sandbox` / `osAdapter: "seatbelt"`。007-B / 12-005 整页仍 `incomplete/blocked`。独立复核未跑。

## 1. 功能与目标

`bindMockSandboxHostV1(input)`：

1. 闭集键恰好 `schemaVersion, clock`。`schemaVersion` 恰好 `1`。
2. `clock` 必须是可枚举 data-descriptor 对象，且 `sample` 是函数。`sample()` 必须返回带整数 `monotonicMs`（`0..9007199254740991`，拒绝 `-0`）的普通对象。禁止 `Date.now`。
3. extra-key / `list` / `title` / `Date` / accessor / 非 `Object.prototype` → `RUNTIME_OPTIONS_INVALID`。
4. 合法输出冻结 `{ capabilities, apply, assert, revoke, loseCapability }`。前四方法实现 `HostSandboxPort`。

### 1.1 方法

`capabilities({schemaVersion:1})`：

- 永远返回冻结 `{schemaVersion:1, hostSandboxVersion:"host-sandbox-v1", osAdapter:"none", provenBoundaries:[]}`。
- extra-key → throw `SANDBOX_INPUT_INVALID`（operation=`capabilities`）。
- `loseCapability` 之后 → throw `SANDBOX_UNAVAILABLE`。
- `osAdapter` 不得是其它字面；`provenBoundaries` 不得非空。

`apply(raw)`：

1. 必须调用 `compileApplySandboxIntentV1(raw)`。失败 → throw `SANDBOX_INPUT_INVALID`（operation=`apply`）。
2. 用捕获 clock `sample().monotonicMs` 作为 `issuedAtMonotonicMs`；`expiresAtMonotonicMs = issued + ttlMs`。
3. 行键 = `idempotencyKey`。首次：mint `ref={kind:"sandbox-lease", id:"lease:"+idempotencyKey, revision:1}`，status=`active`。
4. 同 key 且 root/mode/digest/ttl 全等 → 回当前行快照（replay）。
5. 同 key 任一字段不等 → throw `SANDBOX_IDEMPOTENCY_CONFLICT`。
6. 回九键 snapshot，与 005-D 同形。

`assert(raw)`：

1. 闭集恰好 `schemaVersion, ref, rootRef, mode, expectedCapabilityDigest`（与 005-D JS assert 相同，**不是** 005-B 五键）。带 `policyReceiptRef` / `executorRef` / extra-key → throw `SANDBOX_INPUT_INVALID`。
2. 未知 ref → `SANDBOX_LEASE_NOT_FOUND`。
3. 已 revoke → `SANDBOX_LEASE_REVOKED`。
4. `now >= expiresAtMonotonicMs` → `SANDBOX_LEASE_EXPIRED`（把行标 expired）。
5. root/mode/digest 与行不等 → `SANDBOX_ASSERT_MISMATCH`。
6. 成功 → 四键 `{schemaVersion:1, leaseVersion:"sandbox-lease-v1", ref, status:"active"}`。成功 **不**授权 touch。

`revoke(raw)`：

1. 必须调用 `compileRevokeSandboxLeaseInputV1(raw)`。失败 → `SANDBOX_INPUT_INVALID`。
2. 未知 ref → `SANDBOX_LEASE_NOT_FOUND`。
3. 成功把 status 标 `revoked`，回九键 snapshot。

`loseCapability()`：之后四方法一律 `SANDBOX_UNAVAILABLE`。无 restore。

错误对象冻结 `{code, retry, recovery, operation}`，retry/recovery 与 005-D `SANDBOX_POLICY` 同字面。

禁止 HMAC / `Date.now` / 发明 digest 预像 / 建 crate / 改 005-D 产品。

### 1.2 非目标

007-B OS isolation、`sandbox-exec`、`crates/prologue-sandbox`、12-005-E、Host execute、inspect、标 12-005 ready。

## 2. 必要背景

CTR-ITEM-12-008：MockSandboxHost 默认只声明 logical test capability，不声明 OS/process enforcement；测试必须显式注入 lease clock / revocation / capability loss。005-D 已把生产 capabilities 冻成 `osAdapter="none"`。本刀 Memory 表只服务测试，不声称 process durability 或 Host 权威。

## 3. 架构位置

```text
future TestKit
→ bindMockSandboxHostV1
→ HostSandboxPort（与 005-D 同形）
→ process-memory lease 行
```

必须放在 `packages/sdk/src/testing/mock-sandbox-host.ts`。禁止放进 `policy/domain`。禁止 public export。禁止改 `host/tauri/host-sandbox.ts`。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/testing/mock-sandbox-host.ts
packages/sdk/test/item-12/p0/mock-sandbox-host.test.ts
packages/sdk/test/fixtures/item-12/mock-sandbox-host.v1.json
docs/items/ITEM-12-policy-sandbox/contract.md
docs/items/ITEM-12-policy-sandbox/behavior.md
docs/items/ITEM-12-policy-sandbox/README.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-007-A.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-007-C.md
```

禁止改 005 / 006 / 008 / 009 / 007-B 产品、roadmap、`FX-001`～`020`。禁止 leftover junk。

### 4.2 API

```ts
export function bindMockSandboxHostV1(input: unknown): Result;
```

稳定错误：factory `RUNTIME_OPTIONS_INVALID`。方法 throw 005-D 同形 sandbox error。

## 5. Contract

### CTR-ITEM-12-025

**Surface：** testing `bindMockSandboxHostV1`。无 public export。无 crate。

**输入 / 输出：** `{schemaVersion, clock}` → `{ capabilities, apply, assert, revoke, loseCapability }`。

**稳定错误：** factory `RUNTIME_OPTIONS_INVALID`。方法：`SANDBOX_INPUT_INVALID` / `SANDBOX_LEASE_NOT_FOUND` / `SANDBOX_LEASE_EXPIRED` / `SANDBOX_LEASE_REVOKED` / `SANDBOX_ASSERT_MISMATCH` / `SANDBOX_IDEMPOTENCY_CONFLICT` / `SANDBOX_UNAVAILABLE`。

**Mock / 消费方：** `FX-ITEM-12-021`。不得当 OS / 12-005 已通。

**版本：** `1`。把 `osAdapter` 写成非 `none` / 加 crate / 标 12-005 ready 为 breaking。

## 6. 行为与边界

N/A secret。无 HTTP。无 Date。capabilities 永不声称 OS。Memory 不声称 restart durability。成功 assert 不是 touch 授权。

## 7. 验收

fixture `FX-ITEM-12-021`。至少：

- `capabilities-none`：`osAdapter==="none"` 且 `provenBoundaries` 空数组
- `apply-assert`：apply 后用返回 ref assert 成功
- `clock-expire`：VirtualClock `advanceBy` 超过 ttl 后 assert = `SANDBOX_LEASE_EXPIRED`
- `revoke-assert`：revoke 后再 assert = `SANDBOX_LEASE_REVOKED`
- `lose-capability`：`loseCapability` 后 capabilities = `SANDBOX_UNAVAILABLE`
- `assert-005-b-keys`：assert 带 `policyReceiptRef` = `SANDBOX_INPUT_INVALID`
- `extra-key`：factory 根带 `list` = `RUNTIME_OPTIONS_INVALID`

测试 clock 必须用 `createVirtualClock`（或同等 `sample`），禁止 `Date.now`。产品源必须调用 `compileApplySandboxIntentV1` 与 `compileRevokeSandboxLeaseInputV1`。源码不得含 `sandbox-exec` / `prologue-sandbox` / `osAdapter: "seatbelt"`。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-12/p0/mock-sandbox-host.test.ts packages/sdk/test/item-12/p0/host-sandbox-port.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/testing/mock-sandbox-host.ts packages/sdk/test/item-12/p0/mock-sandbox-host.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] capabilities 诚实 `osAdapter="none"`；clock expire / revoke / loseCapability 可观察
- [x] 无 crate / 007-B / 12-005 整页 ready

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。focused 14/14；005-D 回归 14/14；allowlist tsc 0；`ARCHITECTURE_VALID`。capabilities `osAdapter="none"`。clock expire / revoke / loseCapability 成立。无 crate。12-005 / 007-B 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 OS isolation、crate、005-E、标 12-005 / 007-B ready 时停止。

## 9. 开工顺序

1. 页首已 `ready / done`。12-005 / 007-B 仍 blocked。
2. testing factory + `FX-ITEM-12-021` + focused 已交付。
3. §7 已跑绿。不得改 roadmap。不得 commit。
