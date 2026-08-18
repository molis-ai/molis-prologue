# WO-ITEM-12-005-B revoke / 收窄 assert 信封 Domain

> 本页是 ACT-ITEM-12-005 的 **005-B** 唯一开工入口。实现者只读本页、CTR-ITEM-12-019、已验收 005-A、12-008 / 003-A-C 键形、10-001 Effect revision。这是一份可独立观察的组合切片：闭集 revoke 三键 + 收窄 assert 五键。**不得把 12-005 / 007 / 008 / 03-012 整页标 ready。** 不得发明 `expectedCapabilityDigest` 预像，不得把 `executorRef` 写进信封，不得领 02-016 产品，不得占用 `FX-ITEM-12-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-005` 切片 `12-005-B` / `CTR-ITEM-12-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain 编译 revoke + 收窄 assert。**不覆盖** Host lease、02-016 接线、capabilities、lease snapshot、OS |
| 已完成前置 | 005-A `done`；12-008 / 13-001 / 10-001 / 003-A-F `done` |
| 直接后继 | 12-005 整页仍 blocked |
| 迁移分类 | `适配复用` 12-008/003-A-C 键形 + 005-A 闭集姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 005-A + 12-008/003-A-C 键形 + ExactRef kinds | **closed** |
| `02` `executorRef` / capability digest 公式 / targetFingerprint | **out of scope**（本页拒绝这些键） |
| `03` 02-016 产品 / Host lease 表 / 34→38 | **out of scope** |
| `04` 12-005 / 007 / 008 / 03-012 整页 | **out of scope** |

本页关闭 12-005 的 **revoke 输入 + 收窄 assert 输入 Domain 半边**。不把 12-005 标 ready。

**最终验收：`ACCEPT`。** focused 10/10；005-A 回归 8/8；`ARCHITECTURE_VALID`。12-005 / 007 / 008 / 03-012 整页仍 blocked。

## 1. 功能与目标

父页 §4.1 的 `RevokeSandboxInputV1` / `HostAssertionBindingV1` 还不是闭集：后者含未验收 `executorRef`，且 `expectedCapabilityDigest` 预像无公式。本刀只冻已经有验收源的键：

**revoke 根闭集 3 键：**

`schemaVersion, ref, idempotencyKey`

- `schemaVersion=1`
- `ref`：`validateExactRef(..., "sandbox-lease")`；Admin 错误收成 `SANDBOX_INPUT_INVALID`
- `idempotencyKey`：与 005-A 同一 ITEM-13 Host safe-ASCII，UTF-8 `1..256`

**assert 根闭集 5 键（第一刀收窄，不是完整 `HostAssertionBindingV1`）：**

`schemaVersion, policyReceiptRef, effectRef, effectRevision, dispatchFenceRef`

- `schemaVersion=1`
- `policyReceiptRef`：`ExactRef<"policy-receipt">`
- `effectRef`：`ExactRef<"effect">`
- `effectRevision`：整数、finite、safe、非 `-0`、`1..2147483647`，且 **必须等于** `effectRef.revision`
- `dispatchFenceRef`：`ExactRef<"dispatch-fence">`
- **禁止** `executorRef` / `expectedCapabilityDigest` / `canonicalInputHash` / `targetFingerprint` / `capability` / `lease` / `path` / `origin` / `execute` / `fetch` / `grant` / `fencedAt`

两份信封都是：合法一次交出冻结对象；非法一律 `SANDBOX_INPUT_INVALID`。不签发 lease，不比较 Host 行，不算 digest。

### 1.1 非目标

Host `apply/assert/revoke` command、`createTauriHostSandboxPort`、改 `COMMAND_NAMES` / 34/11、lease snapshot、TTL/Clock、capabilities Port、发明 digest 公式、把 `executorRef` 当必填、标 12-005 / 007 / 008 / 03-012 ready。

## 2. 必要背景与系统边界

| 已验收 | 本页怎么用 |
|---|---|
| 005-A 6 键 apply | 不改；本页另两份信封 |
| 12-008 PolicyReceipt | 只消费 `policy-receipt` kind |
| 10-001 Effect revision | `effectRevision === effectRef.revision` |
| 003-A-F fence | 只消费 `dispatch-fence` kind |
| 02-016 四方法 | revoke/assert 是已登记方法名；本页不领产品 |

ITEM-12 独占 `policy/domain/**`。Domain 只许 kernel 或同域 domain。无 Host。无 12→10→12 环。

## 3. 架构位置与调用链

```text
compileRevokeSandboxLeaseInputV1(三键)
→ validateExactRef("sandbox-lease")
→ 冻结 revoke 信封

compileAssertSandboxBindingV1(五键)
→ validateExactRef × 3 + revision 相等
→ 冻结 assert 信封
```

未来 Host 才能 mint lease / 查表。本页 invoke=0。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-12-policy-sandbox/contract.md
docs/items/ITEM-12-policy-sandbox/behavior.md
docs/items/ITEM-12-policy-sandbox/README.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005-B.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/policy/domain/sandbox-lease-intent.ts
packages/sdk/test/fixtures/item-12/sandbox-lease-intent.v1.json
packages/sdk/test/item-12/p0/sandbox-lease-intent.test.ts
```

禁止改 005-A 产品、12-001-A、Host / ACL / `COMMAND_NAMES`。fixture `FX-ITEM-12-015`。禁止占用 `FX-ITEM-12-003`。

数字字面不得下划线。源码不得出现 `https://`、`host/`、`fetch(`、`new Date`。

## 5. Contract

### CTR-ITEM-12-019

**Surface：** `packages/sdk/src/policy/domain/sandbox-lease-intent.ts` 两个 compile。无 public export。

**输入 / 输出：** revoke 三键或 assert 五键 → 冻结信封或 `SANDBOX_INPUT_INVALID`。

**稳定错误：** 只有 `SANDBOX_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-12-015` + 005-A 回归。不要冻 12-005 整页。

**版本：** `1`。把 `executorRef` / digest 公式 / Host lease 写进本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 digest。Provider effect=0。

## 7. 验收

`sandbox-lease-intent.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-12-015",contractVersion:1,cases:[...]}`。至少：合法 revoke；revoke extra-key；合法 assert；`executorRef` 非法；`effectRevision` 不等于 `effectRef.revision` 非法；`expectedCapabilityDigest` 非法。组合：005-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/sandbox-lease-intent.test.ts packages/sdk/test/item-12/p0/apply-sandbox-intent.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要发明 digest / 写入 `executorRef` / 领 02-016 / 改 34/11 / 把 12-005 / 007 / 008 / 03-012 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。12-005 整页保持 blocked。
