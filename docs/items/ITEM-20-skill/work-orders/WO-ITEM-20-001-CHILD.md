# WO-ITEM-20-001-CHILD SkillInvocationHandle childRef 信封 Domain（抽出 INVOKE / ExactRef subagent-run / 无 resultRef dual-required）

> 本页是 ACT-ITEM-20-001 的 **001-CHILD** 唯一开工入口。实现者只读本页、CTR-ITEM-20-058、公共类型 `SkillInvocationHandle` 的 INVOKE 五键 + `childRef`、已验收 [`001-INVOKE`](./WO-ITEM-20-001-INVOKE.md)、PATCH / INLINE ExactRef leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ invocationRef, operationRef, state, mode, replayed, childRef }` → **必须抽出** INVOKE 五键。**不是** INVOKE 再包一层 mode。**不是** leftover 钉 `resultRef`（本刀 extra）。**不是** leftover 钉 `childRef` 与 `resultRef` 双 NEW required。**不是** leftover 钉 hashes digest。**不是** leftover 钉 `timeoutMs`。**不是** leftover 钉 `content` identity。**不是** persist。**不是** 可选缺省退回 INVOKE。**不是** classify 微 WO。**不是** 独立 `{ childRef }` wrap。**不得把 20-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 16-001 / 17-001 / 15-001 / 10-005 / 18-001 / 19-001 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT / FETCH / RESUME / INTENT / RUN / TURN / BLOB / PATCH / INVOKE 产品函数体。不得占用 `FX-ITEM-20-001`～`055`。字母名是 **`CHILD`**。路径 `WO-ITEM-20-001-CHILD` 与 ITEM-17 CHILD 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-CHILD` / `CTR-ITEM-20-058` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + INVOKE 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillInvocationHandleChildV1`。**不覆盖** persist / resultRef / hashes / timeout / content identity / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-INVOKE` `done/accepted`。本刀必须调用 INVOKE。不得把 `childRef` 喂给 INVOKE。**禁止**调用 001-B / 001-H / PATCH / TURN / BLOB / REWRITE / INTENT / RUN / kernel `validateExactRef` |
| 直接后继 | leftover `resultRef` 已由 [`WO-ITEM-20-001-YIELD`](./WO-ITEM-20-001-YIELD.md) 领取。extra-result 仍为本刀 extra。leftover persist-intent / timeout 数值界 / secrets 数组冲突 / hashes digest / `content` identity / SkillResourceDeclaration.maxBytes / allowedToolRefs 数组长度仍开。001 整页仍 blocked。不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` INVOKE + ExactRef leftover（PATCH / INLINE / 17-CLAIM 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 INVOKE 五键 + `childRef` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"subagent-run"`） |
| `02` persist-intent / timeout 数值界 / secrets 数组 / hashes / content identity | **out of scope** |
| `03` 独立 `{ childRef }` wrap / leftover 钉 `resultRef` / dual-required `childRef`+`resultRef` | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 15-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **SkillInvocationHandle childRef 信封 Domain** 半边。不把 001 标 ready。persist / hashes / timeout / `resultRef` / `content` identity 仍开。禁止独立 `{ childRef }` wrap。禁止发明 `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `SKILL_INVOKE_INVALID`。禁止发明 `prologue.skill.input.v1`。禁止 leftover 钉 hashes digest。禁止 leftover 钉 `timeoutMs`。禁止 leftover 钉 `content` identity。禁止 leftover 钉 `resultRef`。禁止 dual-required `childRef` + `resultRef`。禁止缺 `childRef` 退回 INVOKE。禁止把 INVOKE 整包喂（INVOKE FORBIDDEN 含 `childRef`）。禁止调用 001-B 产品。禁止调用 001-H / PATCH / TURN。禁止调用 kernel `validateExactRef`。禁止另建 classify。禁止 `new Date`。

INVOKE 已收口五键，把 `childRef` 当 extra（FORBIDDEN 含 `childRef`）。公共类型写 `childRef?: ExactRef<"subagent-run">`。本刀 leftover 钉该 ExactRef 为新信封必填键（sequential optional-as-required **一枚 NEW 键**）。`resultRef` extra。本刀独立可观察：INVOKE 合法五键对本刀非法。本刀合法六键对 INVOKE 非法。缺 `childRef` 不得退回 INVOKE。PATCH 合法七键作为根对本刀非法。TURN 合法五键对本刀非法。001-B 合法 `{ kind:"INLINE" }` 对本刀非法。001-H 合法 `{ state:"prepared" }` 对本刀非法。

## 1. 功能与目标

给 Skill invocation handle 一条同步 Domain：closed 六键 → 抽出 INVOKE 五键，leftover 钉 `childRef` ExactRef `"subagent-run"`，冻结 INVOKE 成功值 + `childRef` 或稳定错误。不 persist，不算 digest，不钉 `resultRef`，不钉 timeout / hashes / content identity。

### 1.1 leftover 钉

根闭集恰好六键：`invocationRef`、`operationRef`、`state`、`mode`、`replayed`、`childRef`。

LEGAL closed set = `{ invocationRef, operationRef, state, mode, replayed, childRef }`。

优先级：根信封 → 抽出 INVOKE 五键 → leftover 钉 `childRef` ExactRef `"subagent-run"`。

- **必须**调用 `validateSkillInvocationHandleCoreV1`。只传 INVOKE 五键。INVOKE / 001-B 错误原样返回（`SKILL_INVALID_MANIFEST`）。**禁止**把 `childRef` 放进喂给 INVOKE 的对象
- **禁止**把同一根对象整包喂给 INVOKE
- **禁止**独立闭集 `{ childRef }`。**禁止**独立 INVOKE 五键 wrap（INVOKE 已验收）
- **禁止**调用 `classifySkillExecutionKindV1` / `classifySkillIntentStateV1` / `validateSkillUpdatePackBlobV1` / `validateSkillIntentTurnV1` / `validateSkillRegisterPackBlobV1` / `validateSkillIntentCoreV1` / `validateSkillIntentRunV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `childRef` leftover 钉 ExactRef `"subagent-run"` 三键 `{ kind, id, revision }`：`kind==="subagent-run"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 PATCH / INLINE 同一套 in-domain ExactRef leftover，**不**调用 kernel `validateExactRef`，**不**调用 17-CLAIM 产品
- extra-key including `resultRef` / `kind` / `argsHash` / `contentHash` / `ownerFingerprint` / `effectivePermissionHash` / `timeoutMs` / `requiredSecrets` / `allowedToolRefs` / `content` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SKILL_INVALID_MANIFEST`，子 Domain=0
- INVOKE 合法五键缺 `childRef` → 本刀 `SKILL_INVALID_MANIFEST`（INVOKE 会接受；本刀独立可观察）
- 本刀合法六键对 INVOKE 非法（INVOKE extra `childRef`）
- PATCH 合法七键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- TURN 合法五键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- 001-B 合法 `{ kind:"INLINE" }` 出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- 001-H 合法 `{ state:"prepared" }` 出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- 缺 `childRef` → 本刀 `SKILL_INVALID_MANIFEST`，不得退回 INVOKE
- 不发明 `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `SKILL_INVOKE_INVALID` / `prologue.skill.input.v1`。INVOKE 错误原样
- **禁止** leftover 钉 persist / Date / digest / timeoutMs / secrets 数组 / allowedToolRefs 数组 / `resultRef` / `content` identity / hashes
- **禁止** dual-required `childRef` + `resultRef`。`resultRef` 对本刀 extra
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `plugin/domain` / `mcp/domain` / `character/domain` / `memory/domain` / `hooks/domain` / `subagent/domain`

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ invocationRef, operationRef, state, mode, replayed, childRef } }`，其中前五键为 INVOKE frozen 成功值，`childRef` leftover frozen。成功值不得含 `resultRef` / `kind` / hashes。

### 1.2 非目标

persist；resultRef；hashes；timeout 数值界；content identity；dual-required `childRef`+`resultRef`；独立 `{ childRef }` wrap；抽出 001-B / PATCH / TURN / 001-H；缺 childRef 退回 INVOKE；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `childRef?: ExactRef<"subagent-run">`。INVOKE FORBIDDEN 含 `childRef`。`resultRef` extra。架构 `classifyPath` 只认 `skill/domain/`。路径 `WO-ITEM-20-001-CHILD`。不 import 001-B / PATCH / TURN / 001-H / hooks 产品。

## 3. 架构位置与调用链

```text
validateSkillInvocationHandleChildV1({ invocationRef, operationRef, state, mode, replayed, childRef })
→ 根六键
→ extract INVOKE 五键
→ validateSkillInvocationHandleCoreV1
→ childRef ExactRef "subagent-run"
→ freeze INVOKE value + childRef
   或 SKILL_INVALID_MANIFEST / INVOKE 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SkillInvocationHandle.childRef`；001-INVOKE；PATCH / INLINE ExactRef leftover；CTR-ITEM-20-003 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID`。禁止占用 `FX-ITEM-20-001`～`055`。禁止调用 001-B / 001-H / PATCH / TURN / BLOB / kernel `validateExactRef`。禁止发明 `prologue.skill.input.v1`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-INVOKE.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-CHILD.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/invocation-handle-child.ts
packages/sdk/test/fixtures/item-20/invocation-handle-child.v1.json
packages/sdk/test/item-20/p0/invocation-handle-child.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT / FETCH / RESUME / INTENT / RUN / TURN / BLOB / PATCH / INVOKE 产品函数体。禁止占用 `FX-ITEM-20-001`～`055`。禁止把 20-001 / 18-001 / 15-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 28-001 / 16-001 / 17-001 / 19-001 / 10-005 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止 import `hooks/domain` / `plugin/domain` / `mcp/domain` / `subagent/domain`。禁止改 ITEM-15 文档或 `hooks/domain` 产品。禁止改 `docs/wyj-verify/README.md`。

禁止键：`resultRef` / `kind` / `argsHash` / `contentHash` / `ownerFingerprint` / `effectivePermissionHash` / `timeoutMs` / `requiredSecrets` / `allowedToolRefs` / `content` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-20-058

**Surface：** `packages/sdk/src/skill/domain/invocation-handle-child.ts#validateSkillInvocationHandleChildV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen `{ invocationRef, operationRef, state, mode, replayed, childRef }`。前五键为 INVOKE frozen 成功值。`childRef` leftover ExactRef `"subagent-run"`。

**稳定错误：** `SKILL_INVALID_MANIFEST` 及 INVOKE 原样码。本切片不发 `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `SKILL_INVOKE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-20-056`。001-INVOKE 回归。不要冻 001 整页。

**版本：** `1`。persist / leftover 钉 hashes identity / leftover 钉 timeout / leftover 钉 secrets 数组 / leftover 钉 `content` identity / leftover 钉 `resultRef` / dual-required `childRef`+`resultRef` / 独立 `{ childRef }` / 整包喂 INVOKE / 缺 childRef 退回 INVOKE / 调用 001-B/001-H/PATCH/TURN / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不钉 `resultRef`。

## 7. 验收

`invocation-handle-child.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-056",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | INVOKE 五键 + `childRef={kind:"subagent-run",id:"child.1",revision:1}` → `ok` |
| `extra-result` | 根含 `resultRef` → `SKILL_INVALID_MANIFEST` |
| `extra-hash` | 根含 `argsHash` → `SKILL_INVALID_MANIFEST` |
| `missing-child` | 无 `childRef` → `SKILL_INVALID_MANIFEST` |
| `missing-mode` | 无 `mode` → `SKILL_INVALID_MANIFEST` |
| `wrong-kind` | `childRef.kind="skill"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `persist` → `SKILL_INVALID_MANIFEST` |
| `extra-timeout` | 根含 `timeoutMs` → `SKILL_INVALID_MANIFEST` |

另证：源码必须含 `validateSkillInvocationHandleCoreV1`。源码不得含 `classifySkillExecutionKindV1` / `classifySkillIntentStateV1` / `validateSkillUpdatePackBlobV1` / `validateSkillIntentTurnV1` / `validateExactRef` / `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `prologue.skill.input.v1` / `sha256Digest` / `new Date` / `from "../../host` / `hooks/domain` / `plugin/domain` / `subagent/domain`。001-INVOKE 回归仍绿。INVOKE 合法五键对本刀非法。本刀合法六键对 INVOKE 非法。PATCH 合法七键作为根对本刀非法。TURN 合法五键对本刀非法。001-B 合法 `{ kind:"INLINE" }` 对本刀非法。001-H 合法 `{ state:"prepared" }` 对本刀非法。`childRef.revision=-0` 在 focused TS 另证，不进 JSON。不得 leftover 钉 resultRef / hashes / timeoutMs / content identity。不得 dual-required。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/invocation-handle-child.test.ts packages/sdk/test/item-20/p0/invocation-handle.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/invocation-handle-child.ts packages/sdk/test/item-20/p0/invocation-handle-child.test.ts
git diff --check -- packages/sdk/src/skill/domain/invocation-handle-child.ts packages/sdk/test/fixtures/item-20/invocation-handle-child.v1.json packages/sdk/test/item-20/p0/invocation-handle-child.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 INVOKE；抽出五键，不整包喂；不 persist / digest / Date；不发明 `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `prologue.skill.input.v1`；缺 childRef 不得退回 INVOKE；不调用 001-B / 001-H / PATCH / TURN / kernel `validateExactRef`；不钉 resultRef / hashes / timeoutMs / content identity；不 dual-required
- [x] legal-min 合法；extra result/hash/root/timeout；missing-child / missing-mode / wrong-kind 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 INVOKE / 001-B / PATCH / TURN / 001-H 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 15-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 hashes identity / leftover 钉 timeoutMs / leftover 钉 `content` identity / leftover 钉 `resultRef` / dual-required `childRef`+`resultRef` / 缺 childRef 退回 INVOKE / 抽出 001-B / PATCH / TURN / 001-H / 独立 `{ childRef }` wrap / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
