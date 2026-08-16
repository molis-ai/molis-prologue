# WO-ITEM-22-001-E Plugin secret setup-status domain（configured|missing|denied|unavailable，无 Host 注入）

> 本页是 ACT-ITEM-22-001 的 **001-E** 唯一开工入口。实现者只读本页、CTR-ITEM-22-014、以及 CTR-ITEM-22-004 的 `configured|missing|denied|unavailable`。不得从 001-A 整页 manifest、Host 注入或 001-D kind 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-22` / `ACT-ITEM-22-001` 切片 `22-001-E` / `CTR-ITEM-22-014` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifyPluginSecretSetupStatusV1`：闭集 `{ status }`。**不覆盖** Host 注入、value、path、fingerprint |
| 已完成前置 | `WO-ITEM-22-001-D` `done/accepted`。本刀不调用它 |
| 直接后继 | 001-A / 001-B / 001-C 整页仍 blocked。不得把 22-001-A / 10-002 / 08-004 / 13-004 标 ready |
| 迁移分类 | `全新实现` secret setup status 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同 `configured\|missing\|denied\|unavailable` | **closed**（本页收窄到 `PLUGIN_INVALID_MANIFEST`） |
| `02` Host 注入 / value / path | **out of scope** |
| `03` 001-D kind / fingerprint | **out of scope** |
| `04` 22-001-A / 10-002 / 08-004 / 13-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；001-D 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001-A / 001-B / 001-C 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 Host 注入 / value / path。不得把 001-A / 10-002 / 08-004 / 13-004 整页标 ready。未知字面一律 `PLUGIN_INVALID_MANIFEST`，不发明 `PLUGIN_SETUP_STATUS_INVALID`，不发 `PLUGIN_SETUP_REQUIRED`。

## 1. 功能与目标

给 Plugin secret setup 一条同步 Domain 分类：closed `{ status }` → 冻结字面或稳定错误。不读 Host，不注入，不读 Date。

合同已写死：`configured|missing|denied|unavailable`。本页把键钉成 `status`。

- `status` 必须是这四字面之一
- extra-key / 缺字段 / 非 string / 空串 / 未知字面 / 禁止键 `kind` / `value` / `path` / `fingerprint` / `callback` / `execute` / `grant` / `injectionName` → `PLUGIN_INVALID_MANIFEST`

本切片不发 `PLUGIN_SETUP_REQUIRED` / `PLUGIN_SECRET_REQUIREMENT_CONFLICT`。不发明 `PLUGIN_SETUP_STATUS_INVALID`。

成功 `{ status:"ok", value:{ status } }`，递归 freeze。

### 1.1 非目标

Host 注入；001-D kind；lifecycle 五态；fingerprint；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-22-004 已写死 inspect/prepare 可报告的四字面。`PLUGIN_SETUP_REQUIRED` 属于 enable/invoke，本刀不得占用。本刀只分类单字面。

ITEM-22 独占 `packages/sdk/src/plugin/**` 与 `packages/sdk/test/item-22/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyPluginSecretSetupStatusV1({ status })
→ decode 闭集
→ configured|missing|denied|unavailable
→ frozen { status } 或 PLUGIN_INVALID_MANIFEST
```

无 I/O、无 Promise、无 `Date`。不 import secret-kind / ITEM-13。

### 3.1 只读 accepted source

CTR-ITEM-22-003 / 004。禁止发明 `PLUGIN_SETUP_STATUS_INVALID`。禁止占用 `FX-ITEM-22-001`～`009`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-22-plugin-extension/contract.md
docs/items/ITEM-22-plugin-extension/behavior.md
docs/items/ITEM-22-plugin-extension/README.md
docs/items/ITEM-22-plugin-extension/work-orders/WO-ITEM-22-001-A.md
docs/items/ITEM-22-plugin-extension/work-orders/WO-ITEM-22-001-E.md
packages/sdk/src/plugin/domain/secret-setup-status.ts
packages/sdk/test/item-22/fixtures/secret-setup-status.v1.json
packages/sdk/test/item-22/p0/secret-setup-status.test.ts
```

禁止改 001-A / 001-B / 001-C 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-D 产品文件。

root 闭集：`status`。

## 5. Contract

### CTR-ITEM-22-014

**Surface：** `packages/sdk/src/plugin/domain/secret-setup-status.ts#classifyPluginSecretSetupStatusV1`。无 public export。

**输入 / 输出：** closed `{ status }` → frozen `{ status }` 或 `{ status:"error", code }`。

**稳定错误：** `PLUGIN_INVALID_MANIFEST`。本切片不发 `PLUGIN_SETUP_REQUIRED`。

**Mock / 消费方：** focused `FX-ITEM-22-010`。后继 001-A setup report。Memory ≠ Host。

**版本：** `1`。把 Host 注入 / 001-A 整页放进本切片，或把 22-001-A / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不做注入。

## 7. 验收

`secret-setup-status.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-22-010",contractVersion:1,cases:[...]}`。至少：`configured` 合法、`missing` 合法、`denied` 合法、`unavailable` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-22/p0/secret-setup-status.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-22/p0/secret-kind.test.ts
git diff --check -- packages/sdk/src/plugin/domain/secret-setup-status.ts packages/sdk/test/item-22/fixtures/secret-setup-status.v1.json packages/sdk/test/item-22/p0/secret-setup-status.test.ts
```

DoD：仅本切片；Host 注入=0；001-A 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 Host 注入 / fingerprint，或把 22-001-A / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001-A 页首。
