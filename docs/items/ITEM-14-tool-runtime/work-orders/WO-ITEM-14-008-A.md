# WO-ITEM-14-008-A Web-search freshness domain（day|week|month|year，无 hostname / HTTP）

> 本页是 ACT-ITEM-14-008 的 **008-A** 唯一开工入口。实现者只读本页、CTR-ITEM-14-020、以及 CTR-ITEM-14-013 的 `freshness` 四字面。不得从 008 整页 Provider/HTTP、hostname parser 或 004/007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-14` / `ACT-ITEM-14-008` 切片 `14-008-A` / `CTR-ITEM-14-020` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P1` / `V1.x` |
| 覆盖 | 纯 Domain `classifyWebSearchFreshnessV1`：闭集 `{ freshness }`。**不覆盖** query、hostname、HTTP、Provider |
| 已完成前置 | 无产品代码前置。只读 CTR-ITEM-14-013 / 009 |
| 直接后继 | 008 整页仍 blocked。不得把 14-008 / 14-004 / 14-007 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` freshness 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `freshness = day \| week \| month \| year` | **closed**（本页收窄到 `TOOL_INPUT_INVALID`） |
| `02` hostname / query / HTTP / Provider | **out of scope** |
| `03` fingerprint / deadline / credential | **out of scope** |
| `04` 14-008 / 14-004 / 14-007 / 10-002 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。008 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 hostname / HTTP / Provider。不得把 008 / 14-004 / 14-007 / 10-002 / 08-004 整页标 ready。未知字面一律 `TOOL_INPUT_INVALID`，不发明 `WEB_SEARCH_FRESHNESS_INVALID`，不发 `WEB_SEARCH_RESULT_INVALID`。

## 1. 功能与目标

给 web-search 一条同步 Domain 分类：closed `{ freshness }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：`day|week|month|year`。

- `freshness` 必须是这四字面之一
- extra-key / 缺字段 / 非 string / 空串 / 未知字面 / 禁止键 `query` / `includeDomains` / `excludeDomains` / `fingerprint` / `callback` / `execute` / `grant` / `endpoint` / `credential` → `TOOL_INPUT_INVALID`

本切片不发 `WEB_SEARCH_RESULT_INVALID` / `WEB_SEARCH_PROVIDER_UNAVAILABLE`。不发明 `WEB_SEARCH_FRESHNESS_INVALID`。

成功 `{ status:"ok", value:{ freshness } }`，递归 freeze。

### 1.1 非目标

hostname tokenizer；HTTP / Provider；008 整页；004/007 整页；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-14-013 已写死四字面。CTR-ITEM-14-009 已命名 `TOOL_INPUT_INVALID`。`WEB_SEARCH_*` 属于装配/结果/对账，本刀不得占用。

ITEM-14 独占 `packages/sdk/src/tool/**` 与 `packages/sdk/test/item-14/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyWebSearchFreshnessV1({ freshness })
→ decode 闭集
→ day|week|month|year
→ frozen { freshness } 或 TOOL_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import sibling-cancel / ITEM-12。

### 3.1 只读 accepted source

CTR-ITEM-14-013 / 009。禁止发明 `WEB_SEARCH_FRESHNESS_INVALID`。禁止占用 `FX-ITEM-14-001`～`013`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-14-tool-runtime/contract.md
docs/items/ITEM-14-tool-runtime/behavior.md
docs/items/ITEM-14-tool-runtime/README.md
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-008.md
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-008-A.md
packages/sdk/src/tool/domain/web-search-freshness.ts
packages/sdk/test/fixtures/item-14/web-search-freshness.v1.json
packages/sdk/test/item-14/p0/web-search-freshness.test.ts
```

禁止改 008 / 004 / 007 整页页首为 ready；禁止改 08/10/12/13 产品文件。

root 闭集：`freshness`。

## 5. Contract

### CTR-ITEM-14-020

**Surface：** `packages/sdk/src/tool/domain/web-search-freshness.ts#classifyWebSearchFreshnessV1`。无 public export。

**输入 / 输出：** closed `{ freshness }` → frozen `{ freshness }` 或 `{ status:"error", code }`。

**稳定错误：** `TOOL_INPUT_INVALID`。本切片不发 `WEB_SEARCH_RESULT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-14-014`。后继 008 Provider。Memory ≠ Host。

**版本：** `1`。把 hostname / HTTP / 008 整页放进本切片，或把 14-008 / 14-004 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、network。无 `Date`。

## 7. 验收

`web-search-freshness.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-14-014",contractVersion:1,cases:[...]}`。至少：`day` 合法、`week` 合法、`month` 合法、`year` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/web-search-freshness.test.ts
git diff --check -- packages/sdk/src/tool/domain/web-search-freshness.ts packages/sdk/test/fixtures/item-14/web-search-freshness.v1.json packages/sdk/test/item-14/p0/web-search-freshness.test.ts
```

DoD：仅本切片；hostname/HTTP=0；008 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 hostname / HTTP / Provider，或把 14-008 / 14-004 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 008 页首。
