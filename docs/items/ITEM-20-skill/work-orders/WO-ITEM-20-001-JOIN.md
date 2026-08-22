# WO-ITEM-20-001-JOIN SkillInvocationHandle INVOKE+resultRef 信封 Domain（抽出 INVOKE / ExactRef result-resource / 无 childRef）

> 本页是 ACT-ITEM-20-001 的 **001-JOIN** 唯一开工入口。实现者只读本页、CTR-ITEM-20-060、公共类型 `SkillInvocationHandle` 的 INVOKE 五键 + `resultRef`、已验收 [`001-INVOKE`](./WO-ITEM-20-001-INVOKE.md)、[`001-CHILD`](./WO-ITEM-20-001-CHILD.md) 兄弟信封、[`001-YIELD`](./WO-ITEM-20-001-YIELD.md) 另一闭集。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ invocationRef, operationRef, state, mode, replayed, resultRef }` → **必须抽出** INVOKE 五键。**不是** INVOKE 再包一层 mode。**不是** 独立 `{ resultRef }` wrap。**不是** 抽出 CHILD。**不是** wrapping INVOKE leftover-pin childRef（重冻 CHILD）。**不是** wrapping CHILD leftover-pin resultRef（重冻 YIELD）。**不是** wrapping YIELD leftover-pin hashes / timeoutMs / content identity。**不是** leftover 钉 hashes digest。**不是** leftover 钉 `timeoutMs`。**不是** leftover 钉 `content` identity。**不是** leftover 钉 persist。**不是** leftover 钉 secrets 数组。**不是** leftover 钉 allowedToolRefs 数组。**不是** leftover 钉 `childRef`。**不是** dual-required `childRef`+`resultRef`（那是 YIELD）。**不是** 可选缺省退回 INVOKE。**不是** classify 微 WO。**不得把 20-001 / 15-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT / FETCH / RESUME / INTENT / RUN / TURN / BLOB / PATCH / INVOKE / CHILD / YIELD 产品函数体。不得占用 `FX-ITEM-20-001`～`057`。字母名是 **`JOIN`**。路径 `WO-ITEM-20-001-JOIN`。不得用 YIELD（`WO-ITEM-20-001-YIELD` 已存在）。不得用 CHILD（`WO-ITEM-20-001-CHILD` 已存在）。路径与 `WO-ITEM-16-001-JOIN` / `WO-ITEM-17-001-JOIN` / `WO-ITEM-29-001-JOIN` 不同。多字母后缀文件名 regex 失败是既有问题，不得改名单字母。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-JOIN` / `CTR-ITEM-20-060` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + INVOKE 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillInvocationHandleJoinV1`。**不覆盖** persist / hashes / timeout / content identity / wrapping INVOKE leftover-pin childRef / wrapping CHILD leftover-pin resultRef / wrapping YIELD leftover-pin hashes / leftover 钉 childRef / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-INVOKE` `done/accepted`。本刀必须调用 INVOKE。不得把 `resultRef` 喂给 INVOKE。**禁止**调用 CHILD / YIELD / 001-B / 001-H / PATCH / TURN / kernel `validateExactRef` |
| 直接后继 | leftover persist-intent / timeout 数值界 / secrets 数组冲突 / hashes digest / `content` identity / SkillResourceDeclaration.maxBytes / allowedToolRefs 数组长度仍开。001 整页仍 blocked。不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 15-001 标 ready |
| 迁移分类 | `适配复用` 001-INVOKE + ExactRef leftover（16-JOIN wrapping COVER leftover-pin parentCheckpointRef / 29-TIE wrapping ATTEMPT leftover-pin responseRef 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 INVOKE 五键 + `resultRef` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"result-resource"`） |
| `02` persist-intent / timeout 数值界 / secrets 数组 / hashes / content identity | **out of scope** |
| `03` wrapping INVOKE leftover-pin childRef / wrapping CHILD leftover-pin resultRef / wrapping YIELD leftover-pin hashes / leftover 钉 childRef / dual-required | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 15-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **SkillInvocationHandle INVOKE+resultRef 信封 Domain** 半边。不把 001 标 ready。persist / hashes / timeout / `content` identity / secrets 数组 / allowedToolRefs 数组仍开。禁止独立 `{ resultRef }` wrap。禁止可选缺省退回 INVOKE（缺 `resultRef` 必须 `SKILL_INVALID_MANIFEST`，不得当 INVOKE 成功）。禁止发明 `SKILL_JOIN_INVALID` / `SKILL_YIELD_INVALID` / `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID`。禁止发明 `prologue.skill.input.v1`。禁止 leftover 钉 hashes digest。禁止 leftover 钉 `timeoutMs`。禁止 leftover 钉 `content` identity。禁止 leftover 钉 persist。禁止 leftover 钉 secrets 数组。禁止 leftover 钉 allowedToolRefs 数组。禁止 leftover 钉 `childRef`。禁止 dual-required `childRef`+`resultRef`。禁止缺 `resultRef` 退回 INVOKE。禁止把 INVOKE 整包喂（INVOKE FORBIDDEN 含 `resultRef`）。禁止调用 CHILD 产品。禁止调用 YIELD 产品。禁止调用 001-B / 001-H / PATCH / TURN。禁止调用 kernel `validateExactRef`。禁止调用 `classifySkillExecutionKindV1`。禁止另建 classify。禁止 `new Date`。禁止重冻 CHILD。禁止重冻 YIELD。

INVOKE 已收口五键，把 `resultRef` 当 extra（FORBIDDEN 含 `resultRef` 与 `childRef`）。INVOKE extra-result 仍为 INVOKE extra。公共类型写 `resultRef?: ResultResourceRef`，与 `childRef` 独立。CHILD 已 leftover 钉 INVOKE 五键 + `childRef` 兄弟信封（PARENT 形）。YIELD wrapping CHILD leftover-pin `resultRef` 是另一闭集（CHILD 六键再加 `resultRef`，LINE 形七键含 `childRef`）；不得重冻 YIELD。本刀 leftover 钉该 ExactRef 为新信封必填键（sequential optional-as-required **一枚 NEW 键**）。`childRef` 已由 CHILD 领取，本刀 **只** NEW 一枚 `resultRef`，根上 **无** `childRef`。这与 16-JOIN 抽出 COVER leftover 钉 `parentCheckpointRef`（该字段已由兄弟 PARENT leftover 钉在同祖先 wrap 上）同形；与 29-TIE 抽出 ATTEMPT leftover 钉 `responseRef` 同形。wrapping INVOKE leftover-pin `childRef` 会重冻 CHILD。wrapping CHILD leftover-pin `resultRef` 会重冻 YIELD。wrapping YIELD leftover-pin hashes / timeoutMs / content identity 禁止。dual-required `childRef`+`resultRef` 是 YIELD。本刀独立可观察：INVOKE 合法五键对本刀非法。本刀合法六键对 INVOKE 非法。CHILD 合法六键对本刀非法。YIELD 合法七键对本刀非法。PATCH 合法七键作为根对本刀非法。TURN 合法五键作为根对本刀非法。001-B 合法 `{ kind:"INLINE" }` 对本刀非法。001-H 合法 `{ state:"prepared" }` 对本刀非法。

## 1. 功能与目标

给 Skill invocation handle 一条同步 Domain：closed 六键 → 抽出 INVOKE 五键，leftover 钉 `resultRef` ExactRef `"result-resource"`，冻结 INVOKE 成功值 + `resultRef` 或稳定错误。不 persist，不算 digest，不钉 timeout / hashes / content identity，不钉 `childRef`。

用户结果：合法六键得到 frozen handle；缺 `resultRef`、extra-key、错误 kind、或 INVOKE/001-B 失败则稳定 `SKILL_INVALID_MANIFEST`（INVOKE/001-B 原样码）。

### 1.1 leftover 钉

根闭集恰好六键：INVOKE 五键 + `resultRef`。

LEGAL_JOIN = INVOKE legal-min + `resultRef:{kind:"result-resource",id:"res.1",revision:1}` = `{ invocationRef:{kind:"skill-invocation",id:"inv.1",revision:1}, operationRef:{kind:"operation",id:"op.1",revision:1}, state:"prepared", mode:"INLINE", replayed:false, resultRef:{kind:"result-resource",id:"res.1",revision:1} }`。LEGAL_INVOKE 取自 `FX-ITEM-20-055` `legal-min`（五键，无 `resultRef`）。LEGAL_JOIN 即 INVOKE extra-result fixture 输入。

优先级：根信封 → 抽出 INVOKE 五键 → leftover 钉 `resultRef` ExactRef `"result-resource"`。

- **必须**调用 `validateSkillInvocationHandleCoreV1`。只传 INVOKE 五键。INVOKE / 001-B 错误原样返回（`SKILL_INVALID_MANIFEST`，以及 callee 若发出的 `SKILL_LIMIT_EXCEEDED` / `SKILL_DAG_CYCLE`）。**禁止**把 `resultRef` 放进喂给 INVOKE 的对象
- **禁止**把同一根对象整包喂给 INVOKE。这不是薄 concat
- **禁止**独立闭集 `{ resultRef }`（ExactRef wrap 过薄）。**禁止**独立 INVOKE 五键 wrap（INVOKE 已验收）
- **禁止**调用 `validateSkillInvocationHandleChildV1`。CHILD 与本刀是兄弟，不是前置抽出
- **禁止**调用 `validateSkillInvocationHandleYieldV1`。抽出 YIELD / wrapping CHILD leftover-pin `resultRef` 会重冻 YIELD
- **禁止**调用 `classifySkillExecutionKindV1` / `classifySkillIntentStateV1` / `validateSkillUpdatePackBlobV1` / `validateSkillIntentTurnV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `resultRef` leftover 钉 ExactRef `"result-resource"` 三键 `{kind,id,revision}`：`kind==="result-resource"`；id UTF-8 1..256 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision 整数 1..2147483647 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 PATCH / BLOB / CHILD / YIELD 同一套 in-domain ExactRef leftover，**不**调用 kernel `validateExactRef`。仓库无独立 `ResultResourceRef` 类型；与 BLOB / PATCH leftover 同形，不发明外国 type，不钉 ResultResource identity / content bytes
- extra including `childRef` / `kind` / `argsHash` / `contentHash` / `ownerFingerprint` / `effectivePermissionHash` / `timeoutMs` / `requiredSecrets` / `allowedToolRefs` / `content` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SKILL_INVALID_MANIFEST`，子 Domain=0
- INVOKE 合法五键缺 `resultRef` → 本刀 `SKILL_INVALID_MANIFEST`（INVOKE 会接受；本刀独立可观察）。**禁止**缺省退回 INVOKE
- 本刀合法六键对 INVOKE 非法（INVOKE extra `resultRef`；INVOKE extra-result 仍为 INVOKE extra）
- CHILD 合法六键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`（含 `childRef`、缺 `resultRef`；不得抽出 CHILD）
- YIELD 合法七键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`（含 `childRef`；不得抽出 YIELD）
- PATCH 合法七键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- TURN 合法五键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- 001-B 合法 `{kind:"INLINE"}` 出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- 001-H 合法 `{state:"prepared"}` 出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- 不发明 `SKILL_JOIN_INVALID` / `SKILL_YIELD_INVALID` / `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `prologue.skill.input.v1`。INVOKE/001-B 错误原样
- **禁止** leftover 钉 persist / Date / digest / timeoutMs / secrets 数组 / allowedToolRefs 数组 / `content` identity / hashes / `childRef`
- **禁止** wrapping INVOKE leftover-pin childRef（callee 必须是 INVOKE；那是 CHILD）
- **禁止** wrapping CHILD leftover-pin resultRef（那是 YIELD）
- **禁止** wrapping YIELD leftover-pin hashes / timeoutMs / content identity
- **禁止** dual-required。`childRef` 已由 CHILD 领取。本刀只 NEW `resultRef`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `plugin/domain` / `mcp/domain` / `character/domain` / `memory/domain` / `hooks/domain` / `subagent/domain`

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ invocationRef, operationRef, state, mode, replayed, resultRef } }`，其中前五键为 INVOKE frozen 成功值，`resultRef` leftover frozen。成功值不得含 `childRef` / hashes / `timeoutMs` / `content` / `persist`。

### 1.2 非目标

persist；hashes identity；timeout 数值界；content identity；secrets 数组；allowedToolRefs 数组；抽出 CHILD；抽出 YIELD；抽出 001-B / PATCH / TURN / 001-H；独立 `{ resultRef }` wrap；缺 resultRef 退回 INVOKE；wrapping INVOKE leftover-pin childRef；wrapping CHILD leftover-pin resultRef；wrapping YIELD leftover-pin hashes/timeoutMs/content identity；dual-required；leftover 钉 childRef；重冻 CHILD；重冻 YIELD；ResultResource identity / content bytes；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `resultRef?: ResultResourceRef`，与 `childRef?: ExactRef<"subagent-run">` 独立。INVOKE FORBIDDEN 含 `resultRef` 与 `childRef`。extra-result 仍为 INVOKE extra。`childRef` 已由 CHILD leftover 钉，本刀只 NEW 一枚键。CHILD 已 leftover 钉 INVOKE+childRef 兄弟信封；JOIN 是 INVOKE 五键 + resultRef。YIELD wrapping CHILD leftover-pin resultRef 是另一闭集，不得重冻。架构 `classifyPath` 只认 `skill/domain/`。路径 `WO-ITEM-20-001-JOIN`。不 import CHILD / YIELD / 001-B / PATCH / TURN / 001-H / hooks 产品。INVOKE 五键信封保持关闭；本刀是新的六键包装信封，不改 INVOKE 产品。本刀不解 persist / digest / Date。16-JOIN / 17-JOIN / 29-JOIN 是其他 Item 路径，不得混用。

## 3. 架构位置与调用链

```text
validateSkillInvocationHandleJoinV1(LEGAL_JOIN)
→ 根六键
→ extract INVOKE 五键
→ validateSkillInvocationHandleCoreV1
→ resultRef ExactRef "result-resource"
→ freeze INVOKE value + resultRef
   或 SKILL_INVALID_MANIFEST / INVOKE-001-B 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-20 Domain。上游：INVOKE。下游：focused 测试。不跨 ITEM-15 / ITEM-16 / ITEM-29。

### 3.1 只读 accepted source

`SkillInvocationHandle.resultRef`；001-INVOKE；001-CHILD 兄弟纪律；001-YIELD 另一闭集不得重冻；16-JOIN wrapping COVER leftover-pin parentCheckpointRef；29-TIE wrapping ATTEMPT leftover-pin responseRef；PATCH / BLOB ExactRef leftover；CTR-ITEM-20-003 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_JOIN_INVALID` / `SKILL_YIELD_INVALID` / `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID`。禁止占用 `FX-ITEM-20-001`～`057`。禁止调用 CHILD / YIELD / 001-B / 001-H / PATCH / TURN / BLOB / kernel `validateExactRef`。禁止发明 `prologue.skill.input.v1`。禁止重冻 YIELD。禁止重冻 CHILD。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-INVOKE.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-JOIN.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/invocation-handle-join.ts
packages/sdk/test/fixtures/item-20/invocation-handle-join.v1.json
packages/sdk/test/item-20/p0/invocation-handle-join.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT / FETCH / RESUME / INTENT / RUN / TURN / BLOB / PATCH / INVOKE / CHILD / YIELD 产品函数体。禁止占用 `FX-ITEM-20-001`～`057`。禁止把 20-001 / 15-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句；主 Session 串行。本刀设计关闭不写 roadmap。禁止 import `hooks/domain` / `plugin/domain` / `mcp/domain` / `subagent/domain`。禁止改 ITEM-15 / ITEM-16 / ITEM-29 文档或产品。禁止改 `docs/wyj-verify` / `docs/ox-check`。

禁止键：`childRef` / `kind` / `argsHash` / `contentHash` / `ownerFingerprint` / `effectivePermissionHash` / `timeoutMs` / `requiredSecrets` / `allowedToolRefs` / `content` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

模块职责：根闭集校验；抽出 INVOKE 五键；in-domain ExactRef leftover；冻结成功值。不复制 INVOKE 五键校验。不调用 CHILD。不调用 YIELD。不调用 `classifySkillExecutionKindV1`。

## 5. Contract

### CTR-ITEM-20-060

**Surface：** `packages/sdk/src/skill/domain/invocation-handle-join.ts#validateSkillInvocationHandleJoinV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen INVOKE 成功值 + `resultRef`。前五键为 INVOKE frozen 成功值。`resultRef` leftover ExactRef `"result-resource"`。

**稳定错误：** `SKILL_INVALID_MANIFEST` 及 INVOKE/001-B 原样码（含 callee 若发出的 `SKILL_LIMIT_EXCEEDED` / `SKILL_DAG_CYCLE`）。本切片不发 `SKILL_JOIN_INVALID` / `SKILL_YIELD_INVALID` / `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-20-058`。001-INVOKE 回归。不要冻 001 整页。

**版本：** `1`。persist / leftover 钉 hashes identity / leftover 钉 timeout / leftover 钉 secrets 数组 / leftover 钉 `content` identity / leftover 钉 childRef / wrapping INVOKE leftover-pin childRef / wrapping CHILD leftover-pin resultRef / wrapping YIELD leftover-pin hashes/timeoutMs/content identity / 独立 `{ resultRef }` / 整包喂 INVOKE / 缺 resultRef 退回 INVOKE / 抽出 CHILD/YIELD / dual-required / 重冻 CHILD / 重冻 YIELD / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数，无共享可变状态。幂等：无副作用。失败：稳定码，不抛。崩溃 / 恢复 / 回滚：N/A，无 I/O。不 persist。不算 digest。不钉 hashes / timeoutMs / content identity。不钉 childRef。不读 ResultResource 正文。

## 7. 验收

`invocation-handle-join.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-058",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | INVOKE 五键 + `resultRef={kind:"result-resource",id:"res.1",revision:1}` → `ok` |
| `extra-hash` | 根含 `argsHash` → `SKILL_INVALID_MANIFEST` |
| `extra-content` | 根含 `content` → `SKILL_INVALID_MANIFEST` |
| `missing-result` | 无 `resultRef`（INVOKE 五键）→ `SKILL_INVALID_MANIFEST` |
| `missing-mode` | 无 `mode`（仍有 `resultRef`）→ `SKILL_INVALID_MANIFEST` |
| `wrong-kind` | `resultRef.kind="skill"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `persist` → `SKILL_INVALID_MANIFEST` |
| `extra-child` | 根含 `childRef`（YIELD/CHILD 形）→ `SKILL_INVALID_MANIFEST` |

另证：源码必须含 `validateSkillInvocationHandleCoreV1`。源码不得含 `validateSkillInvocationHandleChildV1` / `validateSkillInvocationHandleYieldV1` / `classifySkillExecutionKindV1` / `validateExactRef` / `SKILL_JOIN_INVALID` / `SKILL_YIELD_INVALID` / `SKILL_CHILD_INVALID` / `sha256Digest` / `new Date` / `from "../../host"` / `hooks/domain` / `plugin/domain` / `subagent/domain`。001-INVOKE 回归仍绿。INVOKE 合法五键对本刀非法。本刀合法六键对 INVOKE 非法。CHILD 合法六键作为根对本刀非法。YIELD 合法七键作为根对本刀非法。`resultRef.revision=-0` 在 focused TS 另证，不进 JSON。不得 leftover 钉 hashes / timeoutMs / content identity / childRef / persist。不得 wrapping INVOKE leftover-pin childRef。不得 wrapping CHILD leftover-pin resultRef。不得 wrapping YIELD leftover-pin hashes/timeoutMs/content identity。不得 dual-required。不得重冻 CHILD。不得重冻 YIELD。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/invocation-handle-join.test.ts packages/sdk/test/item-20/p0/invocation-handle.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/invocation-handle-join.ts packages/sdk/test/item-20/p0/invocation-handle-join.test.ts
git diff --check -- packages/sdk/src/skill/domain/invocation-handle-join.ts packages/sdk/test/fixtures/item-20/invocation-handle-join.v1.json packages/sdk/test/item-20/p0/invocation-handle-join.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 INVOKE；抽出五键，不整包喂；不 persist / digest / Date；不发明 `SKILL_JOIN_INVALID` / `SKILL_YIELD_INVALID` / `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `prologue.skill.input.v1`；缺 resultRef 不得退回 INVOKE；不调用 CHILD / YIELD / 001-B / 001-H / PATCH / TURN / kernel `validateExactRef`；不钉 hashes / timeoutMs / content identity / childRef / persist；不 wrapping INVOKE leftover-pin childRef；不 wrapping CHILD leftover-pin resultRef；不 wrapping YIELD leftover-pin hashes/timeoutMs/content identity；不 dual-required；不重冻 CHILD；不重冻 YIELD
- [x] legal-min 合法；extra hash/content/root/child；missing-result / missing-mode / wrong-kind 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 INVOKE / CHILD / YIELD / 001-B / PATCH / TURN / 001-H 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 15-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 hashes identity / leftover 钉 timeoutMs / leftover 钉 `content` identity / leftover 钉 persist / leftover 钉 secrets 数组 / leftover 钉 allowedToolRefs 数组 / leftover 钉 childRef / wrapping INVOKE leftover-pin childRef / wrapping CHILD leftover-pin resultRef / wrapping YIELD leftover-pin hashes/timeoutMs/content identity / 调用 CHILD 产品 / 调用 YIELD 产品 / 独立 `{ resultRef }` wrap / 缺 resultRef 退回 INVOKE / dual-required / 重冻 CHILD / 重冻 YIELD / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。

1. 确认页首 `ready/ready`。
2. 本刀设计关闭不写产品、不 commit、不改 roadmap。
3. 实现阶段写 Domain + fixture + focused test，跑 §7。
4. 不得改 20-001 / 15-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 页首为 ready。
