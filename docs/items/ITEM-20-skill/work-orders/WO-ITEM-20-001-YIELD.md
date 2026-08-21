# WO-ITEM-20-001-YIELD SkillInvocationHandle resultRef 信封 Domain（抽出 CHILD / ExactRef result-resource / 无 dual-required）

> 本页是 ACT-ITEM-20-001 的 **001-YIELD** 唯一开工入口。实现者只读本页、CTR-ITEM-20-059、公共类型 `SkillInvocationHandle.resultRef?: ResultResourceRef`、已验收 [`001-CHILD`](./WO-ITEM-20-001-CHILD.md)、BLOB / PATCH ExactRef leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 CHILD 六键 + `resultRef` → **必须抽出** CHILD 六键。**不是** CHILD 再包一层 childRef。**不是** leftover 钉 hashes digest。**不是** leftover 钉 `timeoutMs`。**不是** leftover 钉 `content` identity。**不是** leftover 钉 persist。**不是** leftover 钉 secrets 数组。**不是** leftover 钉 allowedToolRefs 数组。**不是** dual-required。**不是** 独立 `{ resultRef }` wrap。**不是** 可选缺省退回 CHILD。**不是** classify 微 WO。**不是** 重开 dual-NEW `childRef`+`resultRef`。**不得把 20-001 / 15-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT / FETCH / RESUME / INTENT / RUN / TURN / BLOB / PATCH / INVOKE / CHILD 产品函数体。不得占用 `FX-ITEM-20-001`～`056`。字母名是 **`YIELD`**。路径 `WO-ITEM-20-001-YIELD` 与 ITEM-17 RESULT 不同。多字母后缀文件名 regex 失败是既有问题，不得改名单字母。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-YIELD` / `CTR-ITEM-20-059` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + CHILD 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillInvocationHandleYieldV1`。**不覆盖** persist / hashes / timeout / content identity / secrets 数组 / allowedToolRefs 数组 / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-CHILD` `done/accepted`。本刀必须调用 CHILD。不得把 `resultRef` 喂给 CHILD。**禁止**调用 INVOKE / 001-B / 001-H / PATCH / TURN / BLOB / REWRITE / INTENT / RUN / kernel `validateExactRef` |
| 直接后继 | leftover persist-intent / timeout 数值界 / secrets 数组冲突 / hashes digest / `content` identity / SkillResourceDeclaration.maxBytes / allowedToolRefs 数组长度仍开。001 整页仍 blocked。不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 15-001 标 ready |
| 迁移分类 | `适配复用` CHILD + ExactRef leftover（PATCH / BLOB / CHILD 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 七键 CHILD 六键 + `resultRef` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"result-resource"`） |
| `02` persist-intent / timeout 数值界 / secrets 数组 / hashes / content identity | **out of scope** |
| `03` 独立 `{ resultRef }` wrap / dual-required / leftover 钉 ResultResource identity | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 15-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **SkillInvocationHandle resultRef 信封 Domain** 半边。不把 001 标 ready。persist / hashes / timeout / `content` identity / secrets 数组 / allowedToolRefs 数组仍开。禁止独立 `{ resultRef }` wrap。禁止发明 `SKILL_YIELD_INVALID` / `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `SKILL_INVOKE_INVALID`。禁止发明 `prologue.skill.input.v1`。禁止 leftover 钉 hashes digest。禁止 leftover 钉 `timeoutMs`。禁止 leftover 钉 `content` identity。禁止 leftover 钉 persist。禁止 leftover 钉 secrets 数组。禁止 leftover 钉 allowedToolRefs 数组。禁止 dual-required。禁止缺 `resultRef` 退回 CHILD。禁止把 CHILD 整包喂。禁止调用 INVOKE 产品。禁止调用 001-B / 001-H / PATCH / TURN。禁止调用 kernel `validateExactRef`。禁止另建 classify。禁止 `new Date`。禁止重开 dual-NEW。

CHILD 已收口六键，把 `resultRef` 当 extra。公共类型写 `resultRef?: ResultResourceRef`。本刀 leftover 钉该 ExactRef 为新信封必填键（sequential optional-as-required **一枚 NEW 键**）。`childRef` 已由 CHILD 领取，本刀不 dual-required。本刀独立可观察：CHILD 合法六键对本刀非法。本刀合法七键对 CHILD 非法。缺 `resultRef` 不得退回 CHILD。INVOKE 合法五键对本刀非法。PATCH 合法七键作为根对本刀非法。TURN 合法五键对本刀非法。001-B 合法 `{ kind:"INLINE" }` 对本刀非法。001-H 合法 `{ state:"prepared" }` 对本刀非法。

## 1. 功能与目标

给 Skill invocation handle 一条同步 Domain：closed 七键 → 抽出 CHILD 六键，leftover 钉 `resultRef` ExactRef `"result-resource"`，冻结 CHILD 成功值 + `resultRef` 或稳定错误。不 persist，不算 digest，不钉 timeout / hashes / content identity。

用户结果：合法七键得到 frozen handle；缺 `resultRef`、extra-key、错误 kind、或 CHILD 失败则稳定 `SKILL_INVALID_MANIFEST`（CHILD / INVOKE 错误原样）。

### 1.1 leftover 钉

根闭集恰好七键：CHILD 六键 + `resultRef`。

LEGAL_YIELD = `{ invocationRef:{kind:"skill-invocation",id:"inv.1",revision:1}, operationRef:{kind:"operation",id:"op.1",revision:1}, state:"prepared", mode:"INLINE", replayed:false, childRef:{kind:"subagent-run",id:"child.1",revision:1}, resultRef:{kind:"result-resource",id:"res.1",revision:1} }`。

优先级：根信封 → 抽出 CHILD 六键 → leftover 钉 `resultRef` ExactRef `"result-resource"`。

- **必须**调用 `validateSkillInvocationHandleChildV1`。只传 CHILD 六键。CHILD / INVOKE 错误原样返回（`SKILL_INVALID_MANIFEST`）。**禁止**把 `resultRef` 放进喂给 CHILD 的对象
- **禁止**把同一根对象整包喂给 CHILD
- **禁止**独立闭集 `{ resultRef }`。**禁止**独立 CHILD 六键 wrap（CHILD 已验收）
- **禁止**调用 `validateSkillInvocationHandleCoreV1` / `classifySkillExecutionKindV1` / `classifySkillIntentStateV1` / `validateSkillUpdatePackBlobV1` / `validateSkillIntentTurnV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `resultRef` leftover 钉 ExactRef `"result-resource"` 三键 `{kind,id,revision}`：`kind==="result-resource"`；id UTF-8 1..256 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision 整数 1..2147483647 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 PATCH / BLOB / CHILD 同一套 in-domain ExactRef leftover，**不**调用 kernel `validateExactRef`。仓库无独立 `ResultResourceRef` 类型；与 BLOB / PATCH leftover 同形，不发明外国 type，不钉 ResultResource identity / content bytes
- extra including `kind` / `argsHash` / `contentHash` / `ownerFingerprint` / `effectivePermissionHash` / `timeoutMs` / `requiredSecrets` / `allowedToolRefs` / `content` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SKILL_INVALID_MANIFEST`，子 Domain=0
- CHILD 合法六键缺 `resultRef` → 本刀 `SKILL_INVALID_MANIFEST`（CHILD 会接受；本刀独立可观察）。**禁止**缺省退回 CHILD
- 本刀合法七键对 CHILD 非法（CHILD extra `resultRef`）
- INVOKE 合法五键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- PATCH 合法七键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- TURN 合法五键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- 001-B 合法 `{kind:"INLINE"}` 出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- 001-H 合法 `{state:"prepared"}` 出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- 缺 `resultRef` → 本刀 `SKILL_INVALID_MANIFEST`，不得退回 CHILD
- 不发明 `SKILL_YIELD_INVALID` / `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `SKILL_INVOKE_INVALID` / `prologue.skill.input.v1`。CHILD 错误原样
- **禁止** leftover 钉 persist / Date / digest / timeoutMs / secrets 数组 / allowedToolRefs 数组 / `content` identity / hashes
- **禁止** dual-required。`childRef` 已由 CHILD 领取
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `plugin/domain` / `mcp/domain` / `character/domain` / `memory/domain` / `hooks/domain` / `subagent/domain`

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ invocationRef, operationRef, state, mode, replayed, childRef, resultRef } }`，其中前六键为 CHILD frozen 成功值，`resultRef` leftover frozen。成功值不得含 `kind` / hashes / `content` / `persist` / `timeoutMs`。

### 1.2 非目标

persist；hashes identity；timeout 数值界；content identity；secrets 数组；allowedToolRefs 数组；dual-required；独立 `{ resultRef }` wrap；抽出 INVOKE / 001-B / PATCH / TURN / 001-H；缺 resultRef 退回 CHILD；ResultResource identity / content bytes；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `resultRef?: ResultResourceRef`。CHILD FORBIDDEN 含 `resultRef`。架构 `classifyPath` 只认 `skill/domain/`。路径 `WO-ITEM-20-001-YIELD`。不 import INVOKE / 001-B / PATCH / TURN / 001-H / hooks 产品。CHILD 六键信封保持关闭；本刀是新的七键包装信封，不改 CHILD 产品。

## 3. 架构位置与调用链

```text
validateSkillInvocationHandleYieldV1(LEGAL_YIELD)
→ 根七键
→ extract CHILD 六键
→ validateSkillInvocationHandleChildV1
→ resultRef ExactRef "result-resource"
→ freeze CHILD value + resultRef
   或 SKILL_INVALID_MANIFEST / CHILD 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-20 Domain。上游：CHILD。下游：focused 测试。不跨 ITEM-15 / ITEM-17。

### 3.1 只读 accepted source

`SkillInvocationHandle.resultRef`；001-CHILD；PATCH / BLOB ExactRef leftover；CTR-ITEM-20-003 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_YIELD_INVALID` / `SKILL_CHILD_INVALID`。禁止占用 `FX-ITEM-20-001`～`056`。禁止调用 INVOKE / 001-B / 001-H / PATCH / TURN / BLOB / kernel `validateExactRef`。禁止发明 `prologue.skill.input.v1`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-CHILD.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-YIELD.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/invocation-handle-yield.ts
packages/sdk/test/fixtures/item-20/invocation-handle-yield.v1.json
packages/sdk/test/item-20/p0/invocation-handle-yield.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT / FETCH / RESUME / INTENT / RUN / TURN / BLOB / PATCH / INVOKE / CHILD 产品函数体。禁止占用 `FX-ITEM-20-001`～`056`。禁止把 20-001 / 15-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止 import `hooks/domain` / `plugin/domain` / `mcp/domain` / `subagent/domain`。禁止改 ITEM-15 文档或 `hooks/domain` 产品。禁止改 `docs/wyj-verify/README.md`。

禁止键：`kind` / `argsHash` / `contentHash` / `ownerFingerprint` / `effectivePermissionHash` / `timeoutMs` / `requiredSecrets` / `allowedToolRefs` / `content` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

模块职责：根闭集校验；抽出 CHILD 六键；in-domain ExactRef leftover；冻结成功值。不复制 CHILD 六键校验。不调用 INVOKE。

## 5. Contract

### CTR-ITEM-20-059

**Surface：** `packages/sdk/src/skill/domain/invocation-handle-yield.ts#validateSkillInvocationHandleYieldV1`。无 public export。

**输入 / 输出：** closed 七键 → frozen `{ invocationRef, operationRef, state, mode, replayed, childRef, resultRef }`。前六键为 CHILD frozen 成功值。`resultRef` leftover ExactRef `"result-resource"`。

**稳定错误：** `SKILL_INVALID_MANIFEST` 及 CHILD / INVOKE 原样码。本切片不发 `SKILL_YIELD_INVALID` / `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `SKILL_INVOKE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-20-057`。001-CHILD 回归。不要冻 001 整页。

**版本：** `1`。persist / leftover 钉 hashes identity / leftover 钉 timeout / leftover 钉 secrets 数组 / leftover 钉 `content` identity / dual-required / 独立 `{ resultRef }` / 整包喂 CHILD / 缺 resultRef 退回 CHILD / 调用 INVOKE/001-B/001-H/PATCH/TURN / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数，无共享可变状态。幂等：无副作用。失败：稳定码，不抛。崩溃 / 恢复 / 回滚：N/A，无 I/O。不 persist。不算 digest。不钉 hashes / timeoutMs / content identity。不读 ResultResource 正文。

## 7. 验收

`invocation-handle-yield.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-057",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | CHILD 六键 + `resultRef={kind:"result-resource",id:"res.1",revision:1}` → `ok` |
| `extra-hash` | 根含 `argsHash` → `SKILL_INVALID_MANIFEST` |
| `extra-content` | 根含 `content` → `SKILL_INVALID_MANIFEST` |
| `missing-result` | 无 `resultRef` → `SKILL_INVALID_MANIFEST` |
| `missing-child` | 无 `childRef` → `SKILL_INVALID_MANIFEST` |
| `wrong-kind` | `resultRef.kind="skill"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `persist` → `SKILL_INVALID_MANIFEST` |
| `extra-timeout` | 根含 `timeoutMs` → `SKILL_INVALID_MANIFEST` |

另证：源码必须含 `validateSkillInvocationHandleChildV1`。源码不得含 `validateSkillInvocationHandleCoreV1` / `classifySkillExecutionKindV1` / `classifySkillIntentStateV1` / `validateSkillUpdatePackBlobV1` / `validateSkillIntentTurnV1` / `validateExactRef` / `SKILL_YIELD_INVALID` / `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `SKILL_INVOKE_INVALID` / `prologue.skill.input.v1` / `sha256Digest` / `new Date` / `from "../../host` / `hooks/domain` / `plugin/domain` / `subagent/domain`。001-CHILD 回归仍绿。CHILD 合法六键对本刀非法。本刀合法七键对 CHILD 非法。INVOKE 合法五键作为根对本刀非法。PATCH 合法七键作为根对本刀非法。TURN 合法五键作为根对本刀非法。001-B 合法 `{kind:"INLINE"}` 对本刀非法。001-H 合法 `{state:"prepared"}` 对本刀非法。`resultRef.revision=-0` 在 focused TS 另证，不进 JSON。不得 leftover 钉 hashes / timeoutMs / content identity。不得 dual-required。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/invocation-handle-yield.test.ts packages/sdk/test/item-20/p0/invocation-handle-child.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/invocation-handle-yield.ts packages/sdk/test/item-20/p0/invocation-handle-yield.test.ts
git diff --check -- packages/sdk/src/skill/domain/invocation-handle-yield.ts packages/sdk/test/fixtures/item-20/invocation-handle-yield.v1.json packages/sdk/test/item-20/p0/invocation-handle-yield.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 CHILD；抽出六键，不整包喂；不 persist / digest / Date；不发明 `SKILL_YIELD_INVALID` / `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `SKILL_INVOKE_INVALID` / `prologue.skill.input.v1`；缺 resultRef 不得退回 CHILD；不调用 INVOKE / 001-B / 001-H / PATCH / TURN / kernel `validateExactRef`；不钉 hashes / timeoutMs / content identity；不 dual-required
- [x] legal-min 合法；extra hash/content/root/timeout；missing-result / missing-child / wrong-kind 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 CHILD / INVOKE / 001-B / PATCH / TURN / 001-H 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 15-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 hashes identity / leftover 钉 timeoutMs / leftover 钉 `content` identity / leftover 钉 persist / leftover 钉 secrets 数组 / leftover 钉 allowedToolRefs 数组 / dual-required / 缺 resultRef 退回 CHILD / 抽出 INVOKE / 001-B / PATCH / TURN / 001-H / 独立 `{ resultRef }` wrap / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
