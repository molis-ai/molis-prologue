# WO-ITEM-17-001-RESULT Subagent result envelope 核心 Domain（无 persist / 无 tag / 无数组界）

> 本页是 ACT-ITEM-17-001 的 **001-RESULT** 唯一开工入口。实现者只读本页、CTR-ITEM-17-031、公共类型 `SubagentResultEnvelope` 的四必填 leftover 键、已验收 [`001-F`](./WO-ITEM-17-001-F.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, childRef, assignmentRef, outcome }` → **必须抽出** `{ outcome }` 调用 001-F。**不是** 001-F 再包一层 outcome。**不是** 独立 `{ outcome }` wrap。**不是** evidenceRefs/resourceRefs 数组界。**不是** persist。**不是** 发明 kind/codec/tag。**不是** classify 微 WO。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`024`。字母名是 **`RESULT`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-RESULT` / `CTR-ITEM-17-031` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + 001-F 9/9；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateSubagentResultEnvelopeCoreV1`。**不覆盖** persist / tag / evidenceRefs 数组 / usage / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-F` `done/accepted`。本刀必须调用 001-F。不得把 refs / schemaVersion 喂给 001-F。**禁止**调用 SPAWN / CHAR / LINK / BUDGET |
| 直接后继 | leftover result commit 信封已由 [`WO-ITEM-17-001-COMMIT`](./WO-ITEM-17-001-COMMIT.md) 领取。leftover evidenceRefs 已由 [`WO-ITEM-17-001-EVIDENCE`](./WO-ITEM-17-001-EVIDENCE.md) `done/accepted` 领取。leftover resourceRefs 数组长度 / summary 字节界 / usage / persist 仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 标 ready |
| 迁移分类 | `适配复用` 001-F + ExactRef leftover + schemaVersion leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 `{ schemaVersion, childRef, assignmentRef, outcome }` + ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` evidenceRefs / resourceRefs 数组长度 / summary 字节界 | **out of scope** |
| `03` persist / kind / codec / fingerprint tag / journal | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **result envelope 核心信封 Domain** 半边。不把 001 标 ready。数组 / persist 仍开。禁止独立 `{ outcome }` wrap。禁止整包喂 001-F。禁止发明 `SUBAGENT_RESULT_INVALID`。禁止调用 SPAWN / CHAR。禁止 leftover 钉 UsageSummary 键。

001-F 已收口 `{ outcome }`，FORBIDDEN 含 `childRef` / `usage`。公共类型四 leftover 必填键已写死；`evidenceRefs` / `resourceRefs` / `usage` extra（数组界与 UsageSummary 键未钉）。本刀独立可观察：001-F 合法 `{ outcome }` 对本刀非法。本刀合法四键对 001-F 非法。SPAWN/CHAR 合法键对本刀非法。

## 1. 功能与目标

给 parent result 一条同步 Domain：closed `{ schemaVersion, childRef, assignmentRef, outcome }` → 抽出 `{ outcome }`，leftover 钉两枚 ExactRef 与数字 `1`，冻结四键或稳定错误。不 persist，不算 digest，不读 Date。

### 1.1 leftover 钉

根闭集恰好四键：`schemaVersion`、`childRef`、`assignmentRef`、`outcome`。

优先级：根信封 → 抽出 `{ outcome }` → leftover 钉两枚 ExactRef → leftover 钉 `schemaVersion` 数字 `1`。

- **必须**调用 `classifySubagentResultOutcomeV1`。只传 `{ outcome }`。001-F 错误原样返回。**禁止**把 refs / schemaVersion 喂给 001-F
- **禁止**把同一根对象整包喂给 001-F
- **禁止**独立闭集 `{ outcome }`（001-F 已验收）
- `childRef` leftover 钉 `ExactRef<"subagent-run">` 三键 `{ kind, id, revision }`：`kind==="subagent-run"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `assignmentRef` leftover 钉 `ExactRef<"task-assignment">` 同形，`kind==="task-assignment"`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `schemaVersion` leftover 钉数字 `1`。用 `!== 1`（拒绝字符串 `"1"` 与 `-0`）
- extra-key including `summary` / `structuredResultRef` / `evidenceRefs` / `resourceRefs` / `usage` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `store` / `journal` → `SUBAGENT_ASSIGNMENT_INVALID`
- 001-F 合法 `{ outcome }` 缺三键 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 本刀合法四键对 001-F 非法（001-F extra `childRef`）
- 不发明 `SUBAGENT_RESULT_INVALID` / `SUBAGENT_CHARACTER_INVALID`
- **禁止** leftover 钉 evidenceRefs 数组长度、summary 字节界、UsageSummary 键、persist tag
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, childRef, assignmentRef, outcome } }`，其中 `outcome` 为 001-F frozen value。成功值不得含 `evidenceRefs` / `usage`。

### 1.2 非目标

persist；tag；evidenceRefs 数组；usage；独立 `{ outcome }`；整包喂 001-F；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SubagentResultEnvelope` 四 leftover 必填键。001-F FORBIDDEN 含 `childRef`。架构 `classifyPath` 只认 `subagent/domain/`。不 import SPAWN / CHAR 产品。

## 3. 架构位置与调用链

```text
validateSubagentResultEnvelopeCoreV1({ schemaVersion, childRef, assignmentRef, outcome })
→ 根四键
→ extract { outcome }
→ classifySubagentResultOutcomeV1
→ ExactRef subagent-run / task-assignment
→ schemaVersion === 1
→ freeze 或 SUBAGENT_ASSIGNMENT_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SubagentResultEnvelope` 四 leftover 键；001-F；ExactRef leftover；CTR-ITEM-17-007 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_RESULT_INVALID`。禁止占用 `FX-ITEM-17-001`～`024`。禁止调用 SPAWN / CHAR / LINK / BUDGET 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-F.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-RESULT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/result-envelope.ts
packages/sdk/test/fixtures/item-17/result-envelope.v1.json
packages/sdk/test/item-17/p0/result-envelope.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / A～E / G 产品函数体。禁止占用 `FX-ITEM-17-001`～`024`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-20 文档或 `skill/domain` 产品。

禁止键：`summary` / `structuredResultRef` / `evidenceRefs` / `resourceRefs` / `usage` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `store` / `journal`。

## 5. Contract

### CTR-ITEM-17-031

**Surface：** `packages/sdk/src/subagent/domain/result-envelope.ts#validateSubagentResultEnvelopeCoreV1`。无 public export。

**输入 / 输出：** closed 四键 → frozen `{ schemaVersion, childRef, assignmentRef, outcome }`。`outcome` 为 001-F frozen value。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 001-F 原样码。本切片不发 `SUBAGENT_RESULT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-025`。001-F 回归。不要冻 001 整页。

**版本：** `1`。persist / tag / 独立 `{ outcome }` / 整包喂 001-F / leftover 钉数组界 / 调用 SPAWN/CHAR / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`result-envelope.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-025",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `schemaVersion=1` + `childRef.kind="subagent-run"` + `assignmentRef.kind="task-assignment"` + `outcome="completed"` → `ok` |
| `extra-usage` | 根含 `usage` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-refs` | 根含 `evidenceRefs` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-child` | 无 `childRef` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-outcome` | 无 `outcome` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | `childRef.kind="session"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `string-version` | `schemaVersion="1"` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码必须含 `classifySubagentResultOutcomeV1`。源码不得含 `prepareSubagentSpawnV1` / `validateSubagentSpawnCharacterV1` / `validateParentLinkV1` / `SUBAGENT_RESULT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。001-F 回归仍绿。001-F 合法 `{ outcome }` 对本刀非法。本刀合法四键对 001-F 非法。`childRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/result-envelope.test.ts packages/sdk/test/item-17/p0/result-outcome.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/result-envelope.ts packages/sdk/test/item-17/p0/result-envelope.test.ts
git diff --check -- packages/sdk/src/subagent/domain/result-envelope.ts packages/sdk/test/fixtures/item-17/result-envelope.v1.json packages/sdk/test/item-17/p0/result-envelope.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-F；抽出 `{ outcome }`，不整包喂；不 persist / digest / Date；不发明 `SUBAGENT_RESULT_INVALID`；不解数组界；不调用 SPAWN / CHAR
- [x] legal-min 合法；extra usage/refs/root；missing-child / missing-outcome / wrong-kind / string-version 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 001-F / SPAWN / CHAR 产品；17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / tag / 独立 `{ outcome }` / 整包喂 001-F / leftover 钉数组界 / 调用 SPAWN 或 CHAR / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 页首为 ready。
