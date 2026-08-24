# WO-ITEM-11-001-D TokenCountResult Domain（无 Port / 不 persist）

> 本页是 ACT-ITEM-11-001 的 **001-D** 唯一开工入口。实现者只读本页、CTR-ITEM-11-017、CTR-012 `TokenCountResult`、CTR-007 `TOKEN_COUNT_OVERFLOW`。这是一份可独立观察的 **Domain** 切片：闭集 count result → 冻结三元组或稳定错误。**不是** TokenizerPort。**不是** 001-A reduce。**不是** classify 微 WO。**不是** persist。**不是** 发明 tokenizer fingerprint tag。**不得把 11-001 / 11-009 / 08-004 / 13-004 整页标 ready。** 不得改 001-A～C / 002-A 产品函数体。不得占用 `FX-ITEM-11-001`～`011`。字母是 **`D`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-11` / `ACT-ITEM-11-001` 切片 `11-001-D` / `CTR-ITEM-11-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 9/9 + 001-C 10/10；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validateTokenCountResultV1`。**不覆盖** Port count、builder、001 / 009 整页 |
| 已完成前置 | `WO-ITEM-11-001-C` `done/accepted`。本刀不调用 001-A/B/C |
| 直接后继 | leftover prepared builder 已由 001-E 关。TokenizerPort / 最终 snapshot 仍开。001 / 009 整页仍 blocked |
| 迁移分类 | `适配复用` CTR-012 三键 + CTR-007 溢出码；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-012 `TokenCountResult` 三键 | **closed**（本刀 leftover 钉） |
| `02` TokenizerPort / Host adapter / live count | **out of scope** |
| `03` builder / pack persist / fingerprint tag | **out of scope** |
| `04` 11-001 / 11-009 / 08-004 / 13-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **count result 闭集 Domain 半边**。不把 001 / 009 标 ready。

## 1. 功能与目标

给 pack/receipt 一条同步 Domain 校验：closed `TokenCountResult` → 冻结三元组或稳定错误。不调 Port，不数 token，不写 Session。

### 1.1 leftover 钉

根闭集恰好三键：`tokens`、`quality`、`tokenizerFingerprint`

- `tokens`：`Number.isInteger`、finite、safe integer、禁止 `-0`、范围 `0..9007199254740991`。否则 `TOKEN_COUNT_OVERFLOW`
- `quality`：`exact` 或 `estimated`。未知 / 非 string → `CONTEXT_PACK_INPUT_INVALID`
- `tokenizerFingerprint`：UTF-8 `1..256`，无 NUL / unpaired surrogate。否则 `CONTEXT_PACK_INPUT_INVALID`
- extra-key / 缺键 / accessor / 非 `Object.prototype` → `CONTEXT_PACK_INPUT_INVALID`
- 不发明 `TOKEN_QUALITY_INVALID`。不发 `TOKENIZER_UNAVAILABLE` / `TOKENIZER_FINGERPRINT_MISMATCH` / `CONTEXT_BUDGET_INVALID`
- 无 `Date`；不 import `session/**` / `host/` / `model/**`
- **禁止** `sha256Digest` / `AtomicStore` / TokenizerPort / persist

成功 `{ status:"ok", value:{ tokens, quality, tokenizerFingerprint } }`，递归 freeze。

### 1.2 非目标

Port count；builder；001-A reduce；persist；001 / 009 整页。

## 2. 必要背景与系统边界

CTR-012 写死 result 三键。CTR-007：非有限 / 负数 / 溢出 → `TOKEN_COUNT_OVERFLOW`。漂移比较码 `TOKENIZER_FINGERPRINT_MISMATCH` 要两份 fingerprint，本刀不发。架构 `classifyPath` 只认 `agent/domain/`。

## 3. 架构位置与调用链

```text
validateTokenCountResultV1({ tokens, quality, tokenizerFingerprint })
→ 根三键闭集
→ tokens 量纲
→ quality 二字面
→ fingerprint 界
→ freeze 或稳定错误
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-11-context-instructions-compaction/contract.md
docs/items/ITEM-11-context-instructions-compaction/behavior.md
docs/items/ITEM-11-context-instructions-compaction/README.md
docs/items/ITEM-11-context-instructions-compaction/work-orders/WO-ITEM-11-001.md
docs/items/ITEM-11-context-instructions-compaction/work-orders/WO-ITEM-11-001-C.md
docs/items/ITEM-11-context-instructions-compaction/work-orders/WO-ITEM-11-001-D.md
docs/items/ITEM-11-context-instructions-compaction/work-orders/WO-ITEM-11-009.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/domain/token-count-result.ts
packages/sdk/test/fixtures/item-11/token-count-result.v1.json
packages/sdk/test/item-11/p0/token-count-result.test.ts
```

禁止改 001-A～C / 002-A 产品函数体。禁止占用 `FX-ITEM-11-001`～`011`。禁止把 001 / 009 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`fingerprint` / `path` / `callback` / `execute` / `grant` / `messages` / `toolDefinitions` / `modelResolutionRef` / `count`。

## 5. Contract

### CTR-ITEM-11-017

**Surface：** `packages/sdk/src/agent/domain/token-count-result.ts#validateTokenCountResultV1`。无 public export。

**输入 / 输出：** closed `{ tokens, quality, tokenizerFingerprint }` → frozen 三元组。

**稳定错误：** `CONTEXT_PACK_INPUT_INVALID`、`TOKEN_COUNT_OVERFLOW`。不发 `TOKENIZER_UNAVAILABLE`、`TOKENIZER_FINGERPRINT_MISMATCH`。

**Mock / 消费方：** focused `FX-ITEM-11-012`。001-C 回归。后继 Port。不要冻 001 / 009 整页。

**版本：** `1`。Port / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`token-count-result.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-11-012",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-exact-zero` | `tokens=0` `quality=exact` → `ok` |
| `legal-estimated` | `quality=estimated` → `ok` |
| `extra-key` | 根 extra → `CONTEXT_PACK_INPUT_INVALID` |
| `negative-tokens` | `tokens=-1` → `TOKEN_COUNT_OVERFLOW` |
| `unknown-quality` | `quality="reported"` → `CONTEXT_PACK_INPUT_INVALID` |

另证：`-0` tokens 为 `TOKEN_COUNT_OVERFLOW`；空 fingerprint 非法；源码不含 `sha256Digest` / `new Date` / `AtomicStore` / `from "../../session` / `from "../../host` / `from "../../model`。001-C 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-11/p0/token-count-result.test.ts packages/sdk/test/item-11/p0/provenance-kind.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/agent/domain/token-count-result.ts packages/sdk/test/item-11/p0/token-count-result.test.ts
git diff --check -- packages/sdk/src/agent/domain/token-count-result.ts packages/sdk/test/fixtures/item-11/token-count-result.v1.json packages/sdk/test/item-11/p0/token-count-result.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 Port；不 persist
- [x] `tokens=0` + `exact` 合法；负数溢出；未知 quality / extra-key 为 `CONTEXT_PACK_INPUT_INVALID`
- [x] 不改 001-A～C 产品；001 / 009 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Port / persist / 把 001 或 009 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认本页 `ready / ready`。001 / 009 整页仍 blocked。
2. 新建 `token-count-result.ts` + FX-012 + focused。
3. 跑 §7。不得 commit。
