# WO-ITEM-20-001-INVOKE SkillInvocationHandle 核心信封 Domain（抽出 001-B / 无 childRef+resultRef 双 optional / 无 hash）

> 本页是 ACT-ITEM-20-001 的 **001-INVOKE** 唯一开工入口。实现者只读本页、CTR-ITEM-20-057、公共类型 `SkillInvocationHandle` 五必填键、已验收 [`001-B`](./WO-ITEM-20-001-B.md)、[`001-PATCH`](./WO-ITEM-20-001-PATCH.md) 兄弟信封、17-001-HANDLE 字面 leftover 纪律。这是一份可独立观察的 **组合信封** 切片：闭集 `{ invocationRef, operationRef, state, mode, replayed }` → **必须抽出** `{ kind: mode }` 调用 001-B。**不是** 001-B 再包一层 kind。**不是** PATCH 再包一层 contentRef。**不是** TURN 再包一层 hashes。**不是** leftover 钉 `childRef` 与 `resultRef` 双 NEW optional。**不是** leftover 钉 hashes digest。**不是** leftover 钉 `timeoutMs`。**不是** leftover 钉 `allowedToolRefs` / secrets 数组。**不是** persist。**不是** classify 微 WO。**不是** 独立 `{ kind }` wrap。**不得把 20-001 / 18-001 / 15-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 28-001 / 16-001 / 17-001 / 19-001 / 10-005 / 23-001-A 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT / FETCH / RESUME / INTENT / RUN / TURN / BLOB / PATCH 产品函数体。不得占用 `FX-ITEM-20-001`～`054`。字母名是 **`INVOKE`**。路径 `WO-ITEM-20-001-INVOKE`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-INVOKE` / `CTR-ITEM-20-057` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + 001-B 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillInvocationHandleCoreV1`。**不覆盖** persist / childRef / resultRef / hashes / timeout / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-B` / `WO-ITEM-20-001-PATCH` `done/accepted`。本刀必须调用 001-B。不得把 refs / `state` / `replayed` 喂给 001-B。**禁止**调用 001-H / PATCH / TURN / BLOB / REWRITE / INTENT / RUN / kernel `validateExactRef` |
| 直接后继 | leftover childRef 已由 [`WO-ITEM-20-001-CHILD`](./WO-ITEM-20-001-CHILD.md) 验收。leftover resultRef wrapping 已由 [`WO-ITEM-20-001-JOIN`](./WO-ITEM-20-001-JOIN.md) 领取。extra `resultRef` 仍为本刀 extra。leftover persist-intent / timeout 数值界 / secrets 数组冲突 / hashes digest / `content` identity / SkillResourceDeclaration.maxBytes / allowedToolRefs 数组长度仍开。001 整页仍 blocked。不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-B + ExactRef leftover + 七字面 leftover + boolean leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 `{ invocationRef, operationRef, state, mode, replayed }` leftover | **closed**（本刀 leftover 钉；必须抽出 `{ kind: mode }` 调用 001-B） |
| `02` persist-intent / timeout 数值界 / secrets 数组 / hashes | **out of scope** |
| `03` 独立 `{ kind }` wrap / leftover 钉 childRef+resultRef 双 NEW optional / leftover 钉 hashes identity | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **SkillInvocationHandle 核心信封 Domain** 半边。不把 001 标 ready。persist / hashes / 可选 refs 仍开。禁止独立 `{ kind }` wrap（001-B 已验收）。禁止发明 `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `SKILL_INVOKE_INVALID`。禁止发明 `prologue.skill.input.v1`。禁止 leftover 钉 `childRef` 与 `resultRef` 双 NEW optional。禁止 leftover 钉 hashes digest。禁止 leftover 钉 `timeoutMs`。禁止 leftover 钉 `allowedToolRefs` / secrets 数组。禁止调用 001-H（intent 四字面不是 invocation 七字面）。禁止调用 PATCH / TURN / BLOB。禁止调用 kernel `validateExactRef`。禁止另建 classify。禁止 `new Date`。禁止缺 `mode` 退回 001-B。禁止把同一根对象整包喂给 001-B（001-B FORBIDDEN / extra 含 `invocationRef`）。

001-B 已收口 `{ kind }`。公共类型 `SkillInvocationHandle` 五 leftover 必填键已写死；可选 `childRef` / `resultRef` extra。`mode` 三字面与 001-B 同集，本刀抽出 `{ kind: mode }`，不复制 union。`state` 七字面合同已写在本 Item，**不**另建 classify，**不**调用 001-H。本刀独立可观察：001-B 合法 `{ kind:"INLINE" }` 对本刀非法。本刀合法五键对 001-B 非法。PATCH 合法七键对本刀非法。TURN 合法五键对本刀非法。001-H 合法 `{ state:"prepared" }` 对本刀非法。缺 `mode` 不得退回 001-B。

## 1. 功能与目标

给 Skill invocation handle 一条同步 Domain：closed 五键 → 抽出 `{ kind: mode }` 调用 001-B，leftover 钉两枚 ExactRef、七字面与 boolean，冻结五键或稳定错误。不 persist，不算 digest，不钉可选 refs，不跑转移表。

### 1.1 leftover 钉

根闭集恰好五键：`invocationRef`、`operationRef`、`state`、`mode`、`replayed`。

LEGAL closed set = `{ invocationRef, operationRef, state, mode, replayed }`。

优先级：根信封 → 抽出 `{ kind: mode }` → `classifySkillExecutionKindV1` → leftover 钉 `invocationRef` ExactRef `"skill-invocation"` → leftover 钉 `operationRef` ExactRef `"operation"` → leftover 钉 `state` 七字面 → leftover 钉 `replayed` boolean。

- **必须**调用 `classifySkillExecutionKindV1({ kind: mode })`。只传这一键。001-B 错误原样返回（`SKILL_INVALID_MANIFEST`）。**禁止**把 `invocationRef` / `operationRef` / `state` / `replayed` / `mode` 键名喂给 001-B
- **禁止**把同一根对象整包喂给 001-B
- **禁止**独立闭集 `{ kind }`（001-B 已验收）。**禁止**独立 `{ invocationRef }` wrap（ExactRef wrap 过薄）
- **禁止**调用 `classifySkillIntentStateV1` / `validateSkillUpdatePackBlobV1` / `validateSkillIntentTurnV1` / `validateSkillRegisterPackBlobV1` / `validateSkillIntentCoreV1` / `validateSkillIntentRunV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `invocationRef` leftover 钉 ExactRef `"skill-invocation"` 三键 `{ kind, id, revision }`：`kind==="skill-invocation"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `operationRef` leftover 钉 ExactRef `"operation"` 同形，`kind==="operation"`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 PATCH / INLINE 同一套 in-domain ExactRef，**不**调用 kernel `validateExactRef`
- `state` leftover 钉七字面 `prepared|running|waiting_child|completed|failed|cancelled|reconciliation_required`。未知字面（含 intent `"accepted"` / `"rejected"` / `"expired"`）`SKILL_INVALID_MANIFEST`。**不**另建 classify。**不**跑转移表。**不**调用 001-H
- `replayed` leftover 钉 `typeof === "boolean"`。`true` 与 `false` 均合法。`0` / `1` / `"true"` 非法
- extra-key including `childRef` / `resultRef` / `kind` / `argsHash` / `contentHash` / `ownerFingerprint` / `effectivePermissionHash` / `timeoutMs` / `requiredSecrets` / `allowedToolRefs` / `content` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SKILL_INVALID_MANIFEST`，子 Domain=0
- 001-B 合法 `{ kind:"INLINE" }` 出现在根 → 本刀 `SKILL_INVALID_MANIFEST`（001-B 会接受）
- 本刀合法五键对 001-B 非法（001-B extra `invocationRef`）
- PATCH 合法七键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- TURN 合法五键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- 001-H 合法 `{ state:"prepared" }` 出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- 缺 `mode` → 本刀 `SKILL_INVALID_MANIFEST`，不得退回 001-B
- 不发明 `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `SKILL_INVOKE_INVALID` / `SKILL_TURN_INVALID` / `prologue.skill.input.v1`。001-B 错误原样
- **禁止** leftover 钉 persist / Date / digest / timeoutMs / secrets 数组 / allowedToolRefs 数组 / childRef / resultRef
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `plugin/domain` / `mcp/domain` / `character/domain` / `memory/domain` / `hooks/domain` / `subagent/domain`

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ invocationRef, operationRef, state, mode, replayed } }`，其中 `mode` 为 001-B frozen `kind` 成功值，其余 leftover frozen。成功值不得含 `childRef` / `resultRef` / `kind` / hashes。

### 1.2 非目标

persist；childRef；resultRef；hashes；timeout 数值界；secrets 数组；独立 `{ kind }` wrap；抽出 PATCH / TURN / 001-H；缺 mode 退回 001-B；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SkillInvocationHandle` 五 leftover 必填键。`childRef` / `resultRef` extra。`mode` 走已验收 001-B。架构 `classifyPath` 只认 `skill/domain/`。路径 `WO-ITEM-20-001-INVOKE`。不 import PATCH / TURN / 001-H / hooks 产品。

## 3. 架构位置与调用链

```text
validateSkillInvocationHandleCoreV1({ invocationRef, operationRef, state, mode, replayed })
→ 根五键
→ extract { kind: mode }
→ classifySkillExecutionKindV1
→ invocationRef ExactRef "skill-invocation"
→ operationRef ExactRef "operation"
→ state 七字面
→ replayed boolean
→ freeze 001-B kind + leftover 四键
   或 SKILL_INVALID_MANIFEST / 001-B 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SkillInvocationHandle` 五 leftover 键；001-B；PATCH / INLINE ExactRef leftover；17-HANDLE 字面 leftover；CTR-ITEM-20-003 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_INVOCATION_INVALID`。禁止占用 `FX-ITEM-20-001`～`054`。禁止调用 001-H / PATCH / TURN / BLOB / kernel `validateExactRef`。禁止发明 `prologue.skill.input.v1`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-PATCH.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-INVOKE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/invocation-handle.ts
packages/sdk/test/fixtures/item-20/invocation-handle.v1.json
packages/sdk/test/item-20/p0/invocation-handle.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT / FETCH / RESUME / INTENT / RUN / TURN / BLOB / PATCH 产品函数体。禁止占用 `FX-ITEM-20-001`～`054`。禁止把 20-001 / 18-001 / 15-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 28-001 / 16-001 / 17-001 / 19-001 / 10-005 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止 import `hooks/domain` / `plugin/domain` / `mcp/domain`。禁止改 ITEM-15 文档或 `hooks/domain` 产品。禁止改 `docs/wyj-verify/README.md`。

禁止键：`childRef` / `resultRef` / `kind` / `argsHash` / `contentHash` / `ownerFingerprint` / `effectivePermissionHash` / `timeoutMs` / `requiredSecrets` / `allowedToolRefs` / `content` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-20-057

**Surface：** `packages/sdk/src/skill/domain/invocation-handle.ts#validateSkillInvocationHandleCoreV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen `{ invocationRef, operationRef, state, mode, replayed }`。`mode` 为 001-B frozen `kind`。两枚 ExactRef leftover。`state` leftover 七字面。`replayed` leftover boolean。

**稳定错误：** `SKILL_INVALID_MANIFEST` 及 001-B 原样码。本切片不发 `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `SKILL_INVOKE_INVALID` / `SKILL_TURN_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-20-055`。001-B 回归。不要冻 001 整页。

**版本：** `1`。persist / leftover 钉 hashes identity / leftover 钉 timeout / leftover 钉 secrets 数组 / leftover 钉 childRef+resultRef 双 NEW optional / 独立 `{ kind }` / 整包喂 001-B / 缺 mode 退回 001-B / 调用 001-H/PATCH/TURN / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不跑转移表。

## 7. 验收

`invocation-handle.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-055",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `invocationRef={kind:"skill-invocation",id:"inv.1",revision:1}` + `operationRef={kind:"operation",id:"op.1",revision:1}` + `state="prepared"` + `mode="INLINE"` + `replayed=false` → `ok` |
| `extra-child` | 根含 `childRef` → `SKILL_INVALID_MANIFEST` |
| `extra-result` | 根含 `resultRef` → `SKILL_INVALID_MANIFEST` |
| `missing-mode` | 无 `mode` → `SKILL_INVALID_MANIFEST` |
| `missing-replayed` | 无 `replayed` → `SKILL_INVALID_MANIFEST` |
| `wrong-kind` | `invocationRef.kind="skill"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `persist` → `SKILL_INVALID_MANIFEST` |
| `unknown-state` | `state="accepted"` → `SKILL_INVALID_MANIFEST` |

另证：源码必须含 `classifySkillExecutionKindV1`。源码不得含 `classifySkillIntentStateV1` / `validateSkillUpdatePackBlobV1` / `validateSkillIntentTurnV1` / `validateExactRef` / `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `prologue.skill.input.v1` / `sha256Digest` / `new Date` / `from "../../host` / `hooks/domain` / `plugin/domain`。001-B 回归仍绿。001-B 合法 `{ kind:"INLINE" }` 对本刀非法。本刀合法五键对 001-B 非法。PATCH 合法七键对本刀非法。TURN 合法五键对本刀非法。001-H 合法 `{ state:"prepared" }` 对本刀非法。`invocationRef.revision=-0` 在 focused TS 另证，不进 JSON。不得 leftover 钉 childRef / resultRef / hashes / timeoutMs。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/invocation-handle.test.ts packages/sdk/test/item-20/p0/execution-kind.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/invocation-handle.ts packages/sdk/test/item-20/p0/invocation-handle.test.ts
git diff --check -- packages/sdk/src/skill/domain/invocation-handle.ts packages/sdk/test/fixtures/item-20/invocation-handle.v1.json packages/sdk/test/item-20/p0/invocation-handle.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-B；抽出 `{ kind: mode }`，不整包喂；不 persist / digest / Date；不发明 `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `prologue.skill.input.v1`；缺 mode 不得退回 001-B；不调用 001-H / PATCH / TURN / kernel `validateExactRef`；不钉 childRef / resultRef / hashes / timeoutMs
- [x] legal-min 合法；extra child/result/root；missing-mode / missing-replayed / wrong-kind / unknown-state 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 001-B / PATCH / TURN / 001-H 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 hashes identity / leftover 钉 timeoutMs / leftover 钉 childRef+resultRef 双 NEW optional / leftover 钉 digest / 缺 mode 退回 001-B / 抽出 PATCH / TURN / 001-H / 独立 `{ kind }` wrap / 另建 classify / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
