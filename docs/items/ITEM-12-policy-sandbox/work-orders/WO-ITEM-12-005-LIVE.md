# WO-ITEM-12-005-LIVE Host lease `assert_active` 四键 fact Domain（无 005-C wrap / 无 005-E / 无 009-C）

> 本页是 ACT-ITEM-12-005 的 **005-LIVE** 唯一开工入口。实现者只读本页、CTR-ITEM-12-030、已验收 [`005-C`](./WO-ITEM-12-005-C.md) `assert_active` 成功四键、[`005-D`](./WO-ITEM-12-005-D.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, leaseVersion, ref, status }` → leftover 钉数字 `1` + 闭集字面 `sandbox-lease-v1` + typed ref + `status="active"`。**不是** 005-C Host I/O。**不是** 005-D Port。**不是** inspect 九键。**不是** `005-E`。**不是** `009-C`。**不是** Grant。**不是** durable queue。**不得把 12-005 / 12-009 / 13-004 整页标 ready。** 字母名是 **`LIVE`**。不得用 `E`。不得用 `G`。不得用 JOIN。禁止占用 `FX-ITEM-12-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-005` 切片 `12-005-LIVE` / `CTR-ITEM-12-030` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateSandboxLeaseActiveFactV1`。**不覆盖** 005-C 产品 / 005-D / inspect 九键 / 005 整页 |
| 已完成前置 | `WO-ITEM-12-005-C` `done`。成功四键已写死 |
| 直接后继 | leftover same-command+touch / OS sandbox / Grant 仍开。12-005 整页仍 blocked |
| 迁移分类 | `适配复用` 005-C `assert_active` 四键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `assert_active` 成功四键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` 005-C wrap / 005-E / 009-C / Grant / inspect 九键 | **out of scope** |
| `03` 12-005 / 12-009 / 13-004 整页 | **out of scope** |

**为什么能冻：** 005-C 已写死 `assert_active` 成功四键 `{schemaVersion, leaseVersion, ref, status}`，`leaseVersion="sandbox-lease-v1"`，`status` 仅 `"active"`，`ref.kind="sandbox-lease"`，id 以 `"lease:"` 开头，`revision=1`。本刀只把该四键收成闭集编译器。零 I/O。不在 Grant / durable-queue / 009-C / 004-C / 005-E 簇。对照 ITEM-13 GRIP / PEAK / FACT。

**为什么不是 005-C wrap：** 005-C 产品 `assert_active` 读表。本刀无 Host。禁止调用 `assert_active` / `SandboxLeaseState`。

**为什么不是 inspect 九键：** inspect 九键有 `rootRef`/`mode`/`expectedCapabilityDigest`/`issuedAtMonotonicMs`/`expiresAtMonotonicMs`。inspect 合法九键对本刀非法。本刀四键对 inspect 非法。本刀不 leftover 钉九键。

**为什么不是 005-E：** 无 touch、无 same-command、无 walk。禁止 `005-E`。

**为什么不是 GRIP/PEAK/FACT wrap：** 三者 `snapshotVersion`/`queueVersion` 字面不同。GRIP 四键对本刀非法。PEAK 四键对本刀非法。FACT 四键对本刀非法。

## 1. 功能与目标

`packages/sdk/src/policy/domain/sandbox-lease-active-fact.ts#validateSandboxLeaseActiveFactV1`。无 public export。

```text
validateSandboxLeaseActiveFactV1(input)
→ 根四键
→ leftover 钉 schemaVersion=1
→ leftover 钉 leaseVersion="sandbox-lease-v1"
→ leftover 钉 ref 三键 + lease: 前缀 + revision=1
→ leftover 钉 status="active"
→ 冻结四键或 SANDBOX_INPUT_INVALID
```

- 根闭集恰好四键。缺一键 / extra-key → `SANDBOX_INPUT_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `leaseVersion` leftover 钉 `Object.is(..., "sandbox-lease-v1")`
- `ref` 三键：`kind==="sandbox-lease"`；id owner_part 且以 `"lease:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`。嵌套 ref 用 `Object.freeze([])` 空 forbidden。**不**发明 ExactRef 正则
- `status` leftover 钉仅 `"active"`。`expired` / `revoked` / `held` / `queued` / `ready` 均非法
- extra `rootRef` / `mode` / `expectedCapabilityDigest` / `issuedAtMonotonicMs` / `expiresAtMonotonicMs` / `snapshotVersion` / `queueVersion` / `path` / `execute` / `touch` / `started` → `SANDBOX_INPUT_INVALID`
- inspect 九键对本刀非法；GRIP 四键对本刀非法；PEAK 四键对本刀非法；FACT 四键对本刀非法；005-A 六键对本刀非法
- 禁止调用 005-C / 005-D / `validateExactRef` / `sha256Digest` / `assert_active`
- 禁止 import `host/` / `agent/**` / `checkpoint/**` / `observability/**`
- 错误码 `SANDBOX_INPUT_INVALID`。禁止发明 `SANDBOX_LIVE_INVALID`。禁止发 `PATCH_INVALID`

### 1.2 非目标

005-C 产品；inspect 九键 leftover-pin；`005-E`；`009-C`；Grant；12-005 整页 ready。

## 4. 允许修改

```text
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005-LIVE.md
packages/sdk/src/policy/domain/sandbox-lease-active-fact.ts
packages/sdk/test/item-12/p0/sandbox-lease-active-fact.test.ts
packages/sdk/test/fixtures/item-12/sandbox-lease-active-fact.v1.json
```

禁止改 005-C / 005-D / crate `sandbox.rs` / roadmap / README / behavior.md / contract.md / 12-005.md / `lib.rs`。禁止占用 `FX-ITEM-12-001`～`025` 与 `FX-ITEM-12-003`。fixture `FX-ITEM-12-026`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `assert_active`。

与 13-004-SPAR 正交：SPAR 不改本 allowlist。

## 5. Contract

### CTR-ITEM-12-030

**Surface：** `packages/sdk/src/policy/domain/sandbox-lease-active-fact.ts#validateSandboxLeaseActiveFactV1`。无 public export。

**输入 / 输出：** closed `{schemaVersion, leaseVersion, ref, status}` → frozen `{schemaVersion:1, leaseVersion:"sandbox-lease-v1", ref, status:"active"}` 或 `{status:"error", code:"SANDBOX_INPUT_INVALID"}`。

**稳定错误：** `SANDBOX_INPUT_INVALID`。禁止发明 `SANDBOX_LIVE_INVALID`。

**Mock：** focused `FX-ITEM-12-026`。不要冻 12-005 / 12-009 / 13-004。不要占用 `FX-ITEM-12-003`。

**版本：** `1`。005-C wrap / 005-E / leftover 钉非 `active` / 标 005 ready 为 breaking。

## 7. 验收

至少：legal-min 四键 `status=active` → ok 且冻结；缺 `leaseVersion` 非法；extra `rootRef` 非法；inspect 九键非法；GRIP 四键非法；`status=expired` 非法；`status=revoked` 非法；`ref.revision=2` 非法；ref id 不以 `lease:` 开头非法；`schemaVersion` 字符串 `"1"` 非法；源码不得含 `assert_active` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`。同输入两次相等。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/sandbox-lease-active-fact.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 四键 `assert_active` fact 信封；零 I/O
- [x] 不是 005-C wrap / 005-E / 009-C / inspect 九键 wrap
- [x] 12-005 / 12-009 / 13-004 整页仍 blocked
- [x] review Blocker/P1=0

## 执行结果

focused 12/12；`ARCHITECTURE_VALID`。`validateSandboxLeaseActiveFactV1` 闭集四键 leftover 钉；缺 `leaseVersion` / extra `rootRef` / inspect 九键 / GRIP 四键 / `status=expired` / `status=revoked` / `ref.revision=2` / ref id 不以 `lease:` 开头 / `schemaVersion="1"` 均 `SANDBOX_INPUT_INVALID`。legal-min `lease:abc1` revision `1` `status=active` 冻结四键，`result.value` 不是 input。同输入两次相等。源码无 `assert_active` / `validateExactRef` / `sha256Digest` / `SANDBOX_LIVE_INVALID` / `PATCH_INVALID` / `ID_PATTERN` / `host/` / `agent/` / `checkpoint/` / `new Date`。fixture `FX-ITEM-12-026`。未占用 `FX-ITEM-12-003`。12-005 / 12-009 / 13-004 整页仍 blocked。未写 `ACCEPT`。未建 `005-E`。

## 9. 开工顺序

页首已 `ready / done`。**不得**写 ACCEPT。12-005 整页保持 `incomplete/blocked`。禁止 `005-E`。
