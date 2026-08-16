# WO-ITEM-11-001-A ContextPack domain（reduce only，无 builder / path / tokenizer）

> 本页是 ACT-ITEM-11-001 的 **001-A** 唯一开工入口。实现者只读本页、CTR-ITEM-11-013、以及 CTR-ITEM-11-002 的 tiers / required overflow。不得从 001 整页 builder、11-009 tokenizer、13 path 或 04 Session 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-11` / `ACT-ITEM-11-001` 切片 `11-001-A` / `CTR-ITEM-11-013` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | 纯 Domain `reduceContextPackV1`：已分类 entry 按冻结 tiers/order 装入，required overflow 失败。**不覆盖** builder、tokenizer、path I/O、snapshot persist |
| 已完成前置 | 无产品代码前置。只读 CTR-ITEM-11-001/002 的 tier 与 overflow，以及 CTR-ITEM-11-007 错误码 |
| 直接后继 | 001 整页 / 002 rules / 009 tokenizer 仍 blocked。不得把 11-001 整页 / 08-004 / 13-004 / 10-002 / 12-005 标 ready |
| 迁移分类 | `全新实现` pack reducer；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-11-002 tiers / required overflow | **closed**（本页收窄） |
| `02` 001 整页 builder / Session CAS / fingerprint | **out of scope** |
| `03` 11-009 TokenizerPort / quality receipt | **out of scope** |
| `04` ITEM-13 path / 04 journal / 08 loop | **out of scope** |

**最终验收：`ACCEPT`。** focused 12/12；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 builder / tokenizer / path I/O。不得把 001 / 08-004 / 13-004 整页标 ready。required 先占预算，optional 不得挤掉 required。

## 1. 功能与目标

给脚本 ContextEntry 一条同步 Domain reduce：closed `{ entries, budget }` → packed/omitted 或稳定错误。不读 path、不数 token、不写 Session。

- 排序：`tier` 升序 → `priority` 降序 → `provenanceKind` 秩升序 → `ref` 的 JS 字符串序（UTF-16）。
- `provenanceKind` 秩 = CTR-ITEM-11-001 `ContextSourceSnapshot.kind` 联合声明下标：`explicit-resource=0`、`authorized-root=1`、`memory=2`、`transcript=3`、`rule=4`。
- 可用预算 `available = maxTokens - reservedOutputTokens`，必须 `> 0`。
- 任一 `required` entry 的 `tokens > available`，或全部 required `tokens` 之和 `> available` → `CONTEXT_REQUIRED_ENTRY_TOO_LARGE`。不得裁 required 换成功。
- 先纳入全部 required，再按排序 first-fit 装 optional：`tokens ≤ remaining` 则装入，否则 omit，`reasonCode=budget`。不回头做背包重排。
- `tier ∈ {1,2,3}` 时 `required` 必须为 `true`。
- 终态成功 `{ packed, omitted, totalTokens }`。`omitted` 按 tier 升序合并。

### 1.1 非目标

`context-pack-builder.ts`；`context-budget.ts`；TokenizerPort；fingerprint / pack snapshot；ITEM-13 path；04 Session；08 loop；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-11-002：tiers 1–7 固定；tier 1–3 与未解决 refs 为 required；required 超预算必须失败。本刀只收已分类 entry 与脚本 `tokens`，不跑 tokenizer，不派生 fingerprint。

## 3. 架构位置与调用链

```text
reduceContextPackV1({ entries, budget })
→ decode closed entries / budget
→ sort → required overflow → first-fit optional
→ frozen { packed, omitted, totalTokens } 或稳定错误
```

无 I/O、无 Promise、无 `Date`。

### 3.1 只读 accepted source

CTR-ITEM-11-002 tiers/order/overflow；CTR-ITEM-11-007 的 `CONTEXT_BUDGET_INVALID` / `CONTEXT_REQUIRED_ENTRY_TOO_LARGE` / `TOKEN_COUNT_OVERFLOW`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-11-context-instructions-compaction/contract.md
docs/items/ITEM-11-context-instructions-compaction/behavior.md
docs/items/ITEM-11-context-instructions-compaction/README.md
docs/items/ITEM-11-context-instructions-compaction/work-orders/WO-ITEM-11-001.md
docs/items/ITEM-11-context-instructions-compaction/work-orders/WO-ITEM-11-001-A.md
packages/sdk/src/agent/domain/context-pack.ts
packages/sdk/test/fixtures/item-11/context-pack-reduce.v1.json
packages/sdk/test/item-11/p0/context-pack-reduce.test.ts
```

禁止改 08/13/10/12 产品文件、001 整页页首、`FX-ITEM-11-001` 预留路径。

root 闭集：`entries`、`budget`。

`budget` 闭集：`maxTokens`、`reservedOutputTokens`；均为非负整数，禁 `-0`，且 `maxTokens - reservedOutputTokens > 0`，否则 `CONTEXT_BUDGET_INVALID`。

`entries` 必须是数组。每条 entry 闭集：`tier`（1–7 整数）、`required`（boolean）、`tokens`（非负整数，禁 `-0`）、`priority`（安全整数，禁 `-0`）、`provenanceKind`（上列五元闭集）、`ref`（非空字符串，不含 NUL）。同批 `ref` 重复 → `CONTEXT_PACK_INPUT_INVALID`。`tier ∈ {1,2,3}` 且 `required !== true` → `CONTEXT_PACK_INPUT_INVALID`。

extra-key / 缺字段 / 禁止键 `path` / `body` / `text` / `prompt` / `absolutePath` / `sessionRef` / `content` → `CONTEXT_PACK_INPUT_INVALID`。

required 或 packed / omitted 求和超过 `Number.MAX_SAFE_INTEGER` → `TOKEN_COUNT_OVERFLOW`。

`packed` 为通过装入的 entry 冻结副本，顺序=全局排序。`omitted` 行闭集：`tier`、`reasonCode`（仅 `budget`）、`count`、`tokens`。只出现有 omit 的 tier，按 tier 升序。`totalTokens` = packed `tokens` 之和。

输出递归 freeze。成功 `{ status:"ok", value }`。

## 5. Contract

### CTR-ITEM-11-013

**Surface：** `packages/sdk/src/agent/domain/context-pack.ts#reduceContextPackV1`。无 public export。

**输入 / 输出：** closed `{ entries, budget }` → frozen `{ packed, omitted, totalTokens }` 或 `{ status:"error", code }`。

**稳定错误：** `CONTEXT_PACK_INPUT_INVALID`、`CONTEXT_BUDGET_INVALID`、`CONTEXT_REQUIRED_ENTRY_TOO_LARGE`、`TOKEN_COUNT_OVERFLOW`。本切片不发 `CONTEXT_SOURCE_DENIED` / `TOKENIZER_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-11-008`。后继 001 builder。Memory ≠ Host。

**版本：** `1`。把 builder / tokenizer / path / 001 整页放进本切片，或把 11-001 / 08-004 / 13-004 整页标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、path、tokenizer、Session。无 `Date`。不读正文。

## 7. 验收

`context-pack-reduce.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-11-008",contractVersion:1,cases:[...]}`。至少：mixed tiers 顺序、同 tier priority 降序、provenance 秩、required 单条 overflow、required 总和 overflow、optional budget omit、budget 非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-11/p0/context-pack-reduce.test.ts
git diff --check -- packages/sdk/src/agent/domain/context-pack.ts packages/sdk/test/fixtures/item-11/context-pack-reduce.v1.json packages/sdk/test/item-11/p0/context-pack-reduce.test.ts
```

DoD：仅本切片；builder/tokenizer/path=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 builder、tokenizer、path I/O 或把 11-001 / 08-004 / 13-004 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 整页页首。
