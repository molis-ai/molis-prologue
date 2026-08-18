# WO-ITEM-12-005-A apply 信封 Domain 编译

> 本页是 ACT-ITEM-12-005 的 **005-A** 唯一开工入口。实现者只读本页、CTR-ITEM-12-018、已验收 12-001-A、12-005 §4.1 `ApplySandboxInputV1` 五键、ITEM-13 Host safe-ASCII idempotency。这是一份可独立观察的组合切片：闭集五键 → 冻结 apply 信封。**不得把 12-005 整页标 ready。** 不得调 Host，不得签发 lease，不得发明 `expectedCapabilityDigest` 预像，不得占用 `FX-ITEM-12-003`。不得把 007 / 008 / 03-010 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-005` 切片 `12-005-A` / `CTR-ITEM-12-018` |
| 设计状态 | `ready` |
| 执行状态 | `ready` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `compileApplySandboxIntentV1`：五键 apply 信封。**不覆盖** Host lease、assert、revoke、012 整页 |
| 已完成前置 | `WO-ITEM-12-001-A` `done/accepted`；`WO-ITEM-13-001` idempotency 文法已验收；`WO-ITEM-02-016` 只关登记半边 |
| 直接后继 | 12-005 / 12-009 / 10-002 / 03-012 整页仍 blocked。不得把它们标 ready。不要冻 012-G / 004-AO / 010-H |
| 迁移分类 | `适配复用` 12-005 §4.1 五键 + 12-001-A mode + 13 Host idempotency；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 12-005 §4.1 五键 + 12-001-A + 13 idempotency | **closed** |
| `02` Host lease / assert / touch / 02-016 产品 | **out of scope** |
| `03` ITEM-10 fence / `BLOCK-12-005-04` | **out of scope** |
| `04` 12-005 / 03-012 / 007 / 008 整页 | **out of scope** |

本页关闭 `BLOCK-12-005` 的 **apply 信封 Domain 半边**。Host 产品 / fence 仍开。

## 1. 功能与目标

12-005 §4.1 已写死 `ApplySandboxInputV1` 五键。本刀把它从 candidate 收成可观察 Domain 编译：合法则交出冻结信封，供未来 Host `apply` 原样消费；非法一律 `SANDBOX_INPUT_INVALID`。不签发 `sandbox-lease`，不算 capability digest。

根闭集 6 键（含 `schemaVersion`）：

`schemaVersion, rootRef, mode, expectedCapabilityDigest, ttlMs, idempotencyKey`

- `schemaVersion=1`
- `rootRef`：`validateExactRef(..., "authorized-root")`；Admin 错误收成 `SANDBOX_INPUT_INVALID`
- `mode`：交给已验收 `classifySandboxModeV1({ sandboxMode: mode })`；失败原样收成 `SANDBOX_INPUT_INVALID`（含连字符 `read-only`）
- `expectedCapabilityDigest`：`sha256:` + 64 小写 hex，**原样绑定**，不发明预像
- `ttlMs`：整数、finite、safe、非 `-0`、`1..300000`
- `idempotencyKey`：ITEM-13 Host safe-ASCII，UTF-8 `1..256`，文法 `^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`
- extra-key / `origin` / `path` / `url` / `execute` / `dispatch` / `fetch` / `Date` / `lease` / `grant` / `posture` / `approval` / `fingerprint` / `assert` / `capabilities` / `revoke`：`SANDBOX_INPUT_INVALID`，Host=0
- 合法：一次交出 `{schemaVersion:1,rootRef,mode,expectedCapabilityDigest,ttlMs,idempotencyKey}`
- 不 persist；无 `Date`；数字字面不得下划线
- 源码不得出现 `https://`、`host/`、`fetch(`

### 1.1 非目标

Host `apply` / lease 表 / OS profile；`assert` / `revoke` / capabilities；发明 capability digest 公式；mode→boundary 映射；`FX-ITEM-12-003`；12-005 整页；008 航海词；占用 `012-G`。

## 2. 必要背景与系统边界

ITEM-12 独占 `policy/**` 与 `test/item-12/**`。Domain 只许 kernel 或同域 domain。必须调用已验收 12-001-A，不得改它。无 Host。`danger_full_access` 是合法 mode 请求；本刀不发 `SANDBOX_MODE_UNSUPPORTED`。

## 3. 架构位置与调用链

```text
compileApplySandboxIntentV1(闭集 6 键)
→ classifySandboxModeV1
→ validateExactRef("authorized-root")
→ 冻结 apply 信封
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-12-policy-sandbox/contract.md
docs/items/ITEM-12-policy-sandbox/behavior.md
docs/items/ITEM-12-policy-sandbox/README.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005-A.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/policy/domain/apply-sandbox-intent.ts
packages/sdk/test/fixtures/item-12/apply-sandbox-intent.v1.json
packages/sdk/test/item-12/p0/apply-sandbox-intent.test.ts
```

禁止改 12-001-A 产品 / Host / ACL / `host-sandbox-port.ts`。fixture `FX-ITEM-12-014`。禁止占用 `FX-ITEM-12-003`。

## 5. Contract

### CTR-ITEM-12-018

**Surface：** `packages/sdk/src/policy/domain/apply-sandbox-intent.ts#compileApplySandboxIntentV1`。无 public export。

**输入 / 输出：** 6 键闭集 → `{schemaVersion:1,rootRef,mode,expectedCapabilityDigest,ttlMs,idempotencyKey}` 或 `SANDBOX_INPUT_INVALID`。

**稳定错误：** `SANDBOX_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-12-014`。12-001-A 回归。不要冻 12-005 整页。

**版本：** `1`。Host lease / assert / 12-005 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 digest。Provider effect=0。

## 7. 验收

`apply-sandbox-intent.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-12-014",contractVersion:1,cases:[...]}`。至少：合法 `workspace_write`；`ttlMs=300000` 合法；`ttlMs=300001` 非法；extra-key；`origin` 非法。组合：12-001-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/apply-sandbox-intent.test.ts packages/sdk/test/item-12/p0/sandbox-mode.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 Host lease / 发明 digest / 把 12-005 / 008 / 03-012 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / ready`。12-005 整页保持 blocked。
