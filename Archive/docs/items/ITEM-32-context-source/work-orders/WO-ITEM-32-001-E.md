# WO-ITEM-32-001-E ContextSource search limit domain（1..200，无 cursor / hash）

> 本页是 ACT-ITEM-32-001 的 **001-E** 唯一开工入口。实现者只读本页、CTR-ITEM-32-013、以及 CTR-ITEM-32-005 的 `limit 1..200`。不得从 001 整页 cursor、query hash、filter 或 001-A～D 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-32` / `ACT-ITEM-32-001` 切片 `32-001-E` / `CTR-ITEM-32-013` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P1` / `M7` |
| 覆盖 | 纯 Domain `validateContextSourceSearchLimitV1`：闭集 `{ limit }`。**不覆盖** cursor、query hash、filter、byte budget |
| 已完成前置 | `WO-ITEM-32-001-A`～`001-D` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 整页仍 blocked。不得把 32-001 / 10-002 / 12-005 / 13-004 / 08-004 标 ready |
| 迁移分类 | `全新实现` search limit 校验；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同 `limit 1..200` | **closed**（本页收窄到 `SOURCE_INPUT_DENIED`） |
| `02` cursor / query hash / filter / byte budget | **out of scope** |
| `03` 001-A～D / fingerprint | **out of scope** |
| `04` 32-001 / 10-002 / 12-005 / 13-004 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；001-D 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 cursor / hash / filter。不得把 001 / 10-002 / 12-005 / 13-004 / 08-004 整页标 ready。decode / 越界 / `-0` / `0` 一律 `SOURCE_INPUT_DENIED`，不发明 `SOURCE_LIMIT_INVALID`，不发 `SOURCE_CURSOR_INVALID`。

## 1. 功能与目标

给 search 一条同步 Domain 校验：closed `{ limit }` → 冻结整数或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：`limit 1..200`。键就是 `limit`，不要改成 `searchLimit`。

- `limit` 必须是整数、finite、非 `-0`
- 合法区间 `1..200`
- extra-key / 缺字段 / 非 number / 非整数 / `-0` / 越界 / 禁止键 `cursor` / `hash` / `query` / `filter` / `score` / `source` / `revision` / `fingerprint` / `callback` / `execute` / `grant` → `SOURCE_INPUT_DENIED`

本切片不发 `SOURCE_CURSOR_INVALID`。不发明 `SOURCE_LIMIT_INVALID`。

成功 `{ status:"ok", value:{ limit } }`，递归 freeze。

### 1.1 非目标

cursor / query canonical hash / filter / score-policy / byte budget；001-A～D；fingerprint；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-32-005 已写死 `limit 1..200`。`SOURCE_CURSOR_INVALID` 只属于 cursor 漂移，本刀不得占用。本刀只校验单整数。

## 3. 架构位置与调用链

```text
validateContextSourceSearchLimitV1({ limit })
→ decode 闭集
→ 1..200
→ frozen { limit } 或 SOURCE_INPUT_DENIED
```

无 I/O、无 Promise、无 `Date`。不 import provider-kind / max-files / redirect-limit / ITEM-11。

### 3.1 只读 accepted source

CTR-ITEM-32-005 / 008。禁止发明 `SOURCE_LIMIT_INVALID`。禁止占用 `FX-ITEM-32-001`～`014`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-32-context-source/contract.md
docs/items/ITEM-32-context-source/behavior.md
docs/items/ITEM-32-context-source/README.md
docs/items/ITEM-32-context-source/work-orders/WO-ITEM-32-001.md
docs/items/ITEM-32-context-source/work-orders/WO-ITEM-32-001-E.md
packages/sdk/src/context-source/domain/search-limit.ts
packages/sdk/test/item-32/fixtures/search-limit.v1.json
packages/sdk/test/item-32/p0/search-limit.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A～D 产品文件。

root 闭集：`limit`。

## 5. Contract

### CTR-ITEM-32-013

**Surface：** `packages/sdk/src/context-source/domain/search-limit.ts#validateContextSourceSearchLimitV1`。无 public export。

**输入 / 输出：** closed `{ limit }` → frozen `{ limit }` 或 `{ status:"error", code }`。

**稳定错误：** `SOURCE_INPUT_DENIED`。本切片不发 `SOURCE_CURSOR_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-32-015`。后继 001 search。Memory ≠ Host。

**版本：** `1`。把 cursor / hash / 001 整页放进本切片，或把 32-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、network。无 `Date`。`-0` 因 JSON 无法表达，放 focused test。

## 7. 验收

`search-limit.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-32-015",contractVersion:1,cases:[...]}`。至少：`limit=1` 合法、`limit=200` 合法、`limit=201` 非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-32/p0/search-limit.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-32/p0/redirect-limit.test.ts
git diff --check -- packages/sdk/src/context-source/domain/search-limit.ts packages/sdk/test/item-32/fixtures/search-limit.v1.json packages/sdk/test/item-32/p0/search-limit.test.ts
```

DoD：仅本切片；cursor/hash=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 cursor / canonical hash / filter，或把 32-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
