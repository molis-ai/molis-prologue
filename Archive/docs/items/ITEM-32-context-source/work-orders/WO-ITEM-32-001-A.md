# WO-ITEM-32-001-A ContextSource provider-kind domain（local-file|local-folder|public-web|connector，无 I/O）

> 本页是 ACT-ITEM-32-001 的 **001-A** 唯一开工入口。实现者只读本页、CTR-ITEM-32-009、以及 `ContextSourceProviderKind` 四字面。不得从 001 整页 inspect/fetch、cursor 或 fingerprint 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-32` / `ACT-ITEM-32-001` 切片 `32-001-A` / `CTR-ITEM-32-009` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P1` / `M7` |
| 覆盖 | 纯 Domain `classifyContextSourceProviderKindV1`：闭集 `{ kind }`。**不覆盖** inspect/fetch、globs、cursor、fingerprint |
| 已完成前置 | 无产品代码前置。只读 CTR-ITEM-32-001 / 008 |
| 直接后继 | 001 整页仍 blocked。不得把 32-001 / 10-002 / 12-005 / 13-004 / 08-004 标 ready |
| 迁移分类 | `全新实现` provider kind 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `ContextSourceProviderKind = local-file \| local-folder \| public-web \| connector` | **closed**（本页收窄到 `SOURCE_INPUT_DENIED`） |
| `02` inspect / fetch / Host I/O | **out of scope** |
| `03` revision 9 态 / cursor / fingerprint | **out of scope** |
| `04` 32-001 / 10-002 / 12-005 / 13-004 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 inspect / fetch / glob / fingerprint。不得把 001 / 10-002 / 12-005 / 13-004 / 08-004 整页标 ready。未知字面一律 `SOURCE_INPUT_DENIED`，不发明 `SOURCE_KIND_INVALID`。

## 1. 功能与目标

给 ContextSource provider 一条同步 Domain 分类：closed `{ kind }` → 冻结字面量或稳定错误。不读 Host，不 fetch，不读 Date。

合同已写死：

- `kind ∈ local-file | local-folder | public-web | connector`
- 本切片把未知字面钉到已有码 `SOURCE_INPUT_DENIED`，不发明 `SOURCE_KIND_INVALID`

extra-key / 缺字段 / 未知字面 / 禁止键 `fingerprint` / `callback` / `execute` / `grant` / `path` / `url` / `root` / `locator` → `SOURCE_INPUT_DENIED`。

成功 `{ status:"ok", value:{ kind } }`，递归 freeze。

### 1.1 非目标

inspect/fetch；globs / MIME / URL policy；revision 状态机；cursor；fingerprint；public facade。

## 2. 必要背景与系统边界

`ContextSourceProviderKind` 已写死四字面。Host I/O 与 fingerprint 仍归 001 整页。本刀只分类字面量。

ITEM-32 独占 `packages/sdk/src/context-source/**` 与 `packages/sdk/test/item-32/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyContextSourceProviderKindV1({ kind })
→ decode 闭集
→ local-file | local-folder | public-web | connector
→ frozen { kind } 或 SOURCE_INPUT_DENIED
```

无 I/O、无 Promise、无 `Date`。不 import ITEM-14 / ITEM-12。

### 3.1 只读 accepted source

`ContextSourceProviderKind`；CTR-ITEM-32-008。禁止发明 `SOURCE_KIND_INVALID`。禁止占用 `FX-ITEM-32-001`～`010`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-32-context-source/contract.md
docs/items/ITEM-32-context-source/behavior.md
docs/items/ITEM-32-context-source/README.md
docs/items/ITEM-32-context-source/work-orders/WO-ITEM-32-001.md
docs/items/ITEM-32-context-source/work-orders/WO-ITEM-32-001-A.md
packages/sdk/src/context-source/domain/provider-kind.ts
packages/sdk/test/item-32/fixtures/provider-kind.v1.json
packages/sdk/test/item-32/p0/provider-kind.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件。

root 闭集：`kind`。

## 5. Contract

### CTR-ITEM-32-009

**Surface：** `packages/sdk/src/context-source/domain/provider-kind.ts#classifyContextSourceProviderKindV1`。无 public export。

**输入 / 输出：** closed `{ kind }` → frozen `{ kind }` 或 `{ status:"error", code }`。

**稳定错误：** `SOURCE_INPUT_DENIED`。本切片不发 `SOURCE_PROVIDER_NOT_FOUND` / `SOURCE_CAPABILITY_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-32-011`。后继 001 registry。Memory ≠ Host。

**版本：** `1`。把 inspect/fetch / fingerprint / 001 整页放进本切片，或把 32-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、network。无 `Date`。

## 7. 验收

`provider-kind.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-32-011",contractVersion:1,cases:[...]}`。至少：`local-file` 合法、`local-folder` 合法、`public-web` 合法、`connector` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-32/p0/provider-kind.test.ts
git diff --check -- packages/sdk/src/context-source/domain/provider-kind.ts packages/sdk/test/item-32/fixtures/provider-kind.v1.json packages/sdk/test/item-32/p0/provider-kind.test.ts
```

DoD：仅本切片；I/O/fingerprint=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 inspect/fetch / glob / fingerprint，或把 32-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
