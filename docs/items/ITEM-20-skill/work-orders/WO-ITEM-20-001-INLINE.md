# WO-ITEM-20-001-INLINE Skill INLINE/FORK content Domain（无 DAG / 无正文）

> 本页是 ACT-ITEM-20-001 的 **001-INLINE** 唯一开工入口。实现者只读本页、CTR-ITEM-20-025、已验收 [`001-B`](./WO-ITEM-20-001-B.md)、CTR-ITEM-20-010 leftover INLINE content 闭集。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ execution }` → 必须调用 001-B，再钉 INLINE/FORK `contentRef`。**不是** finite DAG。**不是** INLINE 正文读取。**不是** classify 微 WO。**不是** persist。**不得把 20-001 / 10-002 / 08-004 整页标 ready。** 不得改 001-A～K 产品函数体。不得占用 `FX-ITEM-20-001`～`022`。字母名是 **`INLINE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-INLINE` / `CTR-ITEM-20-025` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + 001-B 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillInlineForkContentV1`。**不覆盖** DAG / steps / limits / 正文 / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-K` `done/accepted`。本刀必须调用 001-B，不调用 001-A / D / E / J |
| 直接后继 | [`WO-ITEM-20-001-EXEC`](./WO-ITEM-20-001-EXEC.md) 领取 execution 信封。leftover DAG / persist-intent 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` 001-B kind + ExactRef `result-resource` leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-010 INLINE/FORK `{ kind, contentRef }` + 001-B | **closed**（本刀 leftover 钉） |
| `02` finite DAG / step id 文法 / dependsOn | **out of scope** |
| `03` INLINE 正文 / Host 读盘 / fingerprint tag | **out of scope** |
| `04` 20-001 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **INLINE/FORK content 闭集 Domain** 半边。不把 001 标 ready。DAG / persist-intent 仍开。禁止发明 `prologue.skill.input.v1`。

## 1. 功能与目标

给 Skill package 一条同步 Domain 校验：closed `{ execution }` → 冻结 INLINE/FORK content 或稳定错误。不读正文，不跑 DAG，不写 persist。

### 1.1 leftover 钉

根闭集恰好一键：`execution`。

`execution` 闭集恰好两键：`kind`、`contentRef`。

- **必须**调用 `classifySkillExecutionKindV1({ kind })`。只传 `{ kind }`，不得把 `contentRef` 喂给 001-B
- 001-B 错误原样 `SKILL_INVALID_MANIFEST`
- `kind="finite"` → `SKILL_INVALID_MANIFEST`（本刀不解 DAG）
- `kind="INLINE" | "FORK"` 才继续
- `contentRef` leftover 钉：`ExactRef<"result-resource">` 三键闭集；`kind="result-resource"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision `1..2147483647` 非 `-0`
- 仓库无独立 `ResultResourceRef` 类型；与 19-001-INPUT leftover 同形，不发明外国 type
- extra-key（含 `steps` / `limits` / `content` / `path` / `callback`）/ 缺键 / 坏 ref → `SKILL_INVALID_MANIFEST`
- 不发明 `SKILL_CONTENT_INVALID` / `SKILL_EXECUTION_KIND_INVALID`
- **禁止**调用 `validateFiniteSkillLimitsV1` / `sha256Digest` / 读文件
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`

成功 `{ status:"ok", value:{ kind, contentRef } }`，递归 freeze。

### 1.2 非目标

finite steps / DAG / step id 文法；INLINE 正文；FORK child；persist-intent；发明 `prologue.skill.input.v1`；001 整页。

## 2. 必要背景与系统边界

CTR-010 写死 INLINE/FORK `{ kind, contentRef: ResultResourceRef }`。001 leftover 点名缺 INLINE content 闭集。本刀只钉 ref，不读 bytes。架构 `classifyPath` 只认 `skill/domain/`。

## 3. 架构位置与调用链

```text
validateSkillInlineForkContentV1({ execution })
→ 根一键
→ execution {kind, contentRef}
→ classifySkillExecutionKindV1({ kind })
→ INLINE|FORK + ExactRef result-resource
→ freeze 或 SKILL_INVALID_MANIFEST
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-B.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-INLINE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/inline-fork-content.ts
packages/sdk/test/fixtures/item-20/inline-fork-content.v1.json
packages/sdk/test/item-20/p0/inline-fork-content.test.ts
```

禁止改 001-A～K 产品函数体。禁止占用 `FX-ITEM-20-001`～`022`。禁止把 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`steps` / `limits` / `content` / `path` / `fingerprint` / `callback` / `execute` / `grant` / `deadlineMs` / `onError`。

## 5. Contract

### CTR-ITEM-20-025

**Surface：** `packages/sdk/src/skill/domain/inline-fork-content.ts#validateSkillInlineForkContentV1`。无 public export。

**输入 / 输出：** closed `{ execution:{ kind, contentRef } }` → frozen INLINE/FORK content。

**稳定错误：** `SKILL_INVALID_MANIFEST`。

**Mock / 消费方：** focused `FX-ITEM-20-023`。001-B 回归。后继 DAG / persist。不要冻 001 整页。

**版本：** `1`。DAG / 正文 / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不读正文。

## 7. 验收

`inline-fork-content.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-023",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-inline` | INLINE + 合法 ref → `ok` |
| `legal-fork` | FORK + 合法 ref → `ok` |
| `finite-kind` | `kind=finite` → `SKILL_INVALID_MANIFEST` |
| `extra-steps` | execution 含 `steps` → `SKILL_INVALID_MANIFEST` |
| `missing-ref` | 无 `contentRef` → `SKILL_INVALID_MANIFEST` |
| `bad-kind` | `contentRef.kind=skill` → `SKILL_INVALID_MANIFEST` |

另证：源码含 `classifySkillExecutionKindV1` 调用；不得含 `validateFiniteSkillLimitsV1` / `sha256Digest` / `readFile` / `new Date` / `from "../../host` / `from "../../session`。001-B 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/inline-fork-content.test.ts packages/sdk/test/item-20/p0/execution-kind.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/inline-fork-content.ts packages/sdk/src/skill/domain/execution-kind.ts packages/sdk/test/item-20/p0/inline-fork-content.test.ts
git diff --check -- packages/sdk/src/skill/domain/inline-fork-content.ts packages/sdk/test/fixtures/item-20/inline-fork-content.v1.json packages/sdk/test/item-20/p0/inline-fork-content.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-B；不读正文；不 persist
- [x] INLINE/FORK 合法；finite / extra steps / 坏 ref 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 001-A～K 产品；001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 DAG / 正文 / persist / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
