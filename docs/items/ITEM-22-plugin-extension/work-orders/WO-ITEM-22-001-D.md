# WO-ITEM-22-001-D Plugin secret-kind domain（environment|credential-file，无 Host 注入）

> 本页是 ACT-ITEM-22-001 的 **001-D** 唯一开工入口。实现者只读本页、CTR-ITEM-22-013、以及 `PluginSecretRequirement.kind` 两字面。不得从 001-A 整页 manifest、source 标签联合或 ITEM-13 Host 注入补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-22` / `ACT-ITEM-22-001` 切片 `22-001-D` / `CTR-ITEM-22-013` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifyPluginSecretKindV1`：闭集 `{ kind }`。**不覆盖** source 标签联合、Host 注入、fingerprint |
| 已完成前置 | 无产品代码前置。只读 CTR-ITEM-22-003 |
| 直接后继 | [`WO-ITEM-22-001-REQ`](./WO-ITEM-22-001-REQ.md) 领取单条信封。001-A / 001-B / 001-C 整页仍 blocked。不得把 22-001-A / 10-002 / 08-004 / 13-004 标 ready |
| 迁移分类 | `全新实现` plugin secret kind 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `PluginSecretRequirement.kind = environment \| credential-file` | **closed**（本页收窄到 `PLUGIN_INVALID_MANIFEST`） |
| `02` `source` 标签联合 / ExactRef | **out of scope** |
| `03` ITEM-13 Host 注入 / path | **out of scope** |
| `04` 22-001-A / 10-002 / 08-004 / 13-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001-A / 001-B / 001-C 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 source / Host 注入 / fingerprint。不得把 001-A / 10-002 / 08-004 / 13-004 整页标 ready。未知字面一律 `PLUGIN_INVALID_MANIFEST`，不发明 `PLUGIN_SECRET_KIND_INVALID`。

## 1. 功能与目标

给 Plugin secret requirement 一条同步 Domain 分类：closed `{ kind }` → 冻结字面量或稳定错误。不读 source，不注入，不读 Date。

合同已写死：

- `kind ∈ environment | credential-file`
- 本切片把未知字面钉到已有码 `PLUGIN_INVALID_MANIFEST`，不发明 `PLUGIN_SECRET_KIND_INVALID`
- 本切片不发 `PLUGIN_SETUP_REQUIRED` / `PLUGIN_SECRET_REQUIREMENT_CONFLICT`（那是 setup / 冲突码）

extra-key / 缺字段 / 未知字面 / 禁止键 `source` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `injectionName` / `value` → `PLUGIN_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ kind } }`，递归 freeze。

### 1.1 非目标

source 标签联合；Host 注入；001-A manifest / lifecycle；fingerprint；public facade。

## 2. 必要背景与系统边界

`PluginSecretRequirement.kind` 已写死两字面。Host 注入归 ITEM-13。source / path 仍归 001-A 整页。本刀只分类字面量。

ITEM-22 独占 `packages/sdk/src/plugin/**` 与 `packages/sdk/test/item-22/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyPluginSecretKindV1({ kind })
→ decode 闭集
→ environment | credential-file
→ frozen { kind } 或 PLUGIN_INVALID_MANIFEST
```

无 I/O、无 Promise、无 `Date`。不 import ITEM-13 / ITEM-20 secret types。

### 3.1 只读 accepted source

`PluginSecretRequirement.kind`；CTR-ITEM-22-003。禁止发明 `PLUGIN_SECRET_KIND_INVALID`。禁止占用 `FX-ITEM-22-001`～`008`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-22-plugin-extension/contract.md
docs/items/ITEM-22-plugin-extension/behavior.md
docs/items/ITEM-22-plugin-extension/README.md
docs/items/ITEM-22-plugin-extension/work-orders/WO-ITEM-22-001-A.md
docs/items/ITEM-22-plugin-extension/work-orders/WO-ITEM-22-001-D.md
packages/sdk/src/plugin/domain/secret-kind.ts
packages/sdk/test/item-22/fixtures/secret-kind.v1.json
packages/sdk/test/item-22/p0/secret-kind.test.ts
```

禁止改 001-A / 001-B / 001-C 整页页首为 ready；禁止改 08/10/12/13 产品文件。

root 闭集：`kind`。

## 5. Contract

### CTR-ITEM-22-013

**Surface：** `packages/sdk/src/plugin/domain/secret-kind.ts#classifyPluginSecretKindV1`。无 public export。

**输入 / 输出：** closed `{ kind }` → frozen `{ kind }` 或 `{ status:"error", code }`。

**稳定错误：** `PLUGIN_INVALID_MANIFEST`。本切片不发 `PLUGIN_SETUP_REQUIRED` / `PLUGIN_SECRET_REQUIREMENT_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-22-009`。后继 001-A manifest。Memory ≠ Host。

**版本：** `1`。把 source / Host 注入 / 001-A 整页放进本切片，或把 22-001-A / 10-002 / 08-004 / 13-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。

## 7. 验收

`secret-kind.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-22-009",contractVersion:1,cases:[...]}`。至少：`environment` 合法、`credential-file` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-22/p0/secret-kind.test.ts
git diff --check -- packages/sdk/src/plugin/domain/secret-kind.ts packages/sdk/test/item-22/fixtures/secret-kind.v1.json packages/sdk/test/item-22/p0/secret-kind.test.ts
```

DoD：仅本切片；source/Host=0；001-A/B/C 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 source 标签联合 / Host 注入 / fingerprint，或把 22-001-A / 10-002 / 08-004 / 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001-A / 001-B / 001-C 页首。
