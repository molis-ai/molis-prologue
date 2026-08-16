# WO-ITEM-32-001-D ContextSource web redirect-limit domain（0..10，无 URL / DNS）

> 本页是 ACT-ITEM-32-001 的 **001-D** 唯一开工入口。实现者只读本页、CTR-ITEM-32-012、以及 CTR-ITEM-32-003 的 `redirect limit 0..10`。不得从 001 整页 URL policy、Host DNS 或 001-A/B/C 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-32` / `ACT-ITEM-32-001` 切片 `32-001-D` / `CTR-ITEM-32-012` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P1` / `M7` |
| 覆盖 | 纯 Domain `validateContextSourceRedirectLimitV1`：闭集 `{ redirectLimit }`。**不覆盖** URL、DNS、MIME、fetch |
| 已完成前置 | `WO-ITEM-32-001-A`～`001-C` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 整页仍 blocked。不得把 32-001 / 10-002 / 12-005 / 13-004 / 08-004 标 ready |
| 迁移分类 | `全新实现` redirectLimit 校验；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同 `redirect limit 0..10` | **closed**（本页收窄到 `SOURCE_INPUT_DENIED`） |
| `02` URL / DNS / MIME / fetch | **out of scope** |
| `03` 001-A/B/C / fingerprint | **out of scope** |
| `04` 32-001 / 10-002 / 12-005 / 13-004 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；001-C 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 URL / DNS / fetch。不得把 001 / 10-002 / 12-005 / 13-004 / 08-004 整页标 ready。decode / 越界 / `-0` 一律 `SOURCE_INPUT_DENIED`，不发明 `SOURCE_REDIRECT_INVALID`，不发 `SOURCE_FETCH_TIMEOUT`。

## 1. 功能与目标

给 public-web 一条同步 Domain 校验：closed `{ redirectLimit }` → 冻结整数或稳定错误。不读 Host，不解析 URL，不读 Date。

合同已写死：`redirect limit 0..10`。本页把键钉成 `redirectLimit`。

- `redirectLimit` 必须是整数、finite、非 `-0`
- 合法区间 `0..10`
- extra-key / 缺字段 / 非 number / 非整数 / `-0` / 越界 / 禁止键 `url` / `locator` / `mime` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `deadline` → `SOURCE_INPUT_DENIED`

本切片不发 `SOURCE_FETCH_TIMEOUT`。不发明 `SOURCE_REDIRECT_INVALID`。

成功 `{ status:"ok", value:{ redirectLimit } }`，递归 freeze。

### 1.1 非目标

URL / DNS / MIME policy；fetch / cookie；001-A/B/C；fingerprint；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-32-003 已写死 `redirect limit 0..10`。每跳 DNS/URL 重验仍归 001 整页。本刀只校验单整数。

## 3. 架构位置与调用链

```text
validateContextSourceRedirectLimitV1({ redirectLimit })
→ decode 闭集
→ 0..10
→ frozen { redirectLimit } 或 SOURCE_INPUT_DENIED
```

无 I/O、无 Promise、无 `Date`。不 import provider-kind / max-files / ITEM-12 / ITEM-14。

### 3.1 只读 accepted source

CTR-ITEM-32-003 / 008。禁止发明 `SOURCE_REDIRECT_INVALID`。禁止占用 `FX-ITEM-32-001`～`013`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-32-context-source/contract.md
docs/items/ITEM-32-context-source/behavior.md
docs/items/ITEM-32-context-source/README.md
docs/items/ITEM-32-context-source/work-orders/WO-ITEM-32-001.md
docs/items/ITEM-32-context-source/work-orders/WO-ITEM-32-001-D.md
packages/sdk/src/context-source/domain/redirect-limit.ts
packages/sdk/test/item-32/fixtures/redirect-limit.v1.json
packages/sdk/test/item-32/p0/redirect-limit.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A～C 产品文件。

root 闭集：`redirectLimit`。

## 5. Contract

### CTR-ITEM-32-012

**Surface：** `packages/sdk/src/context-source/domain/redirect-limit.ts#validateContextSourceRedirectLimitV1`。无 public export。

**输入 / 输出：** closed `{ redirectLimit }` → frozen `{ redirectLimit }` 或 `{ status:"error", code }`。

**稳定错误：** `SOURCE_INPUT_DENIED`。本切片不发 `SOURCE_FETCH_TIMEOUT`。

**Mock / 消费方：** focused `FX-ITEM-32-014`。后继 001 web intake。Memory ≠ Host。

**版本：** `1`。把 URL / DNS / 001 整页放进本切片，或把 32-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、network。无 `Date`。`-0` 因 JSON 无法表达，放 focused test。

## 7. 验收

`redirect-limit.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-32-014",contractVersion:1,cases:[...]}`。至少：`redirectLimit=0` 合法、`redirectLimit=10` 合法、`redirectLimit=11` 非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-32/p0/redirect-limit.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-32/p0/max-files.test.ts
git diff --check -- packages/sdk/src/context-source/domain/redirect-limit.ts packages/sdk/test/item-32/fixtures/redirect-limit.v1.json packages/sdk/test/item-32/p0/redirect-limit.test.ts
```

DoD：仅本切片；URL/DNS=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 URL tokenizer / DNS / fetch，或把 32-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
