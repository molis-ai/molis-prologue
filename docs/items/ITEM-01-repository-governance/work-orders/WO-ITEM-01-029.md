# WO-ITEM-01-029 Runtime Core public 07-011 prepare composition

> ITEM-01 唯一 composition writer。阶段 3 Runtime Core 第一刀：在已验收 `createM3RuntimeAttachmentV1` 上 **构造一次** `createM3StartSourceV1`，发布 additive public `runtime.agent.prepare`。`start` 仍是 08-016 leftover-pin。不发明 StartInput 全链编排、不 activate-turn、不 execute、不以 Mock 代 Host。不得占用 `CTR-ITEM-01-027` / `040` / `041` / `042` / `043` / `FX-ITEM-01-027`～`034`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-029` / `CTR-ITEM-01-044` / `BEH-ITEM-01-026` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r3 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `composition + public prepare` |
| 前置 | `WO-ITEM-01-027`、`WO-ITEM-07-011`、`WO-ITEM-24-016` accepted |
| 后继 | 后续 unique Core turn/continue；不把 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

本页关闭 01-027 明示 leftover：07-011 生产 wiring（`ports/layers/snapshots/freezeByKind/capabilityContextDigest`）+ public prepare。CTR-041 改 `{start}` own-keys 为 breaking；本页用新 CTR-044 唯一 additive `{prepare,start}`。修订 2 关闭 Contract review-1。修订 3 关闭实现发现的 unwirable 链：AtomicStore owner ledger 以 `(ownerDigest,idempotencyKey)` 为键；07-004 receipt commit 与 08-016 `startAgentRunV1` 同 StartInput key 第二次 commit 会 `IDEMPOTENCY_CONFLICT`，08-016 catch 映射为 `AGENT_INPUT_INVALID`。本页不改 07-011/08-016。unique success 是 prepare。same-key production bootstrap `start` 不是本页 pass。

## 1. 功能与目标

clean App `createRuntime` 闭集不变，`composition.preset="local_agent"` 后：

- `runtime.agent` own-keys 恰 `prepare,start`（code-unit 排序）
- `prepare` leftover-pin 07-011：legal-min StartInput → `{status:"prepared",bootstrap}` 八键
- `start` 仍 leftover-pin 08-016（合成 bootstrap 与 prepare 产出的 bootstrap 均可；不重算 digest）

用户结果：不必手写测试合成 bootstrap 即可从 public StartInput 拿到可交给 `start` 的 production bootstrap。

非目标：不实现 `AgentRuntimeFacade`。不 fat 编排 10-009/10-010/13-012/16-013。不构造 20-011。不 activate-turn / scripted driver / Model start / Tool execute。不发明 `getCurrentStrategyRegistrySnapshot`。不把 07-009 / 01-015 leftover 标 ready。Host command 并集增量=`0`。Character/Skill/MCP/Memory/artifact live freeze 本页 success=0。

## 2. 必要背景与系统边界

01-027 已捕获 `store/clock/runtime/sessionGet/operationsPrepare` 并构造 08-016/14-013/12-013。07-011 factory 十键；其测试用 Memory + 004-isomorphic 脚本 ports。本页 **唯一** 在 composition 内构造那十键，不把 ports 暴露给 public options。

07-004：空 ref 列表该 kind freeze 调用=0。legal-min（无 character/skill/tool/mcp/artifact/context-source refs）因此不需要 live freeze service。`FreezeByKindV1` 是 `Partial`，空对象合法。

07-002：未传 `characterRef` → default executor，不调 character port。`AgentStartRequestedModuleId` 不含 agent/model/session。local_agent 对 07-002 可见的已装配模块恰 `permissions`、`tool`。

禁止：第二套 receipt 状态机；伪造 08-016 才诞生的 Run/operation/tool-call refs；deep import `agent/core/application`；改 07-011/08-016 公式。

## 3. 架构位置与调用链

```text
createM3RuntimeAttachmentV1 工厂闭集 = 01-027
  {schemaVersion,store,clock,runtime,sessionGet,operationsPrepare}
→ 01-027 已构造 loop/tool/policy
→ 本页同步再构造一次 createM3StartSourceV1（捕获后、wrap 前）
     ports = 闭集 07-002 形 adapter（§4.1）
     layers = {runtime:{schemaVersion:1}, host:{schemaVersion:1}}
     session = 已捕获 sessionGet
     snapshots.inspect → {status:"not-found"}
     freezeByKind = Object.freeze({})
     store/clock/runtime = 已捕获
     capabilityContextDigest = §4.2 唯一算法
→ wrapRuntime additive agent.prepare

runtime.agent.prepare({schemaVersion,startInput,signal?}) → 07-011 prepare
runtime.agent.start({schemaVersion,bootstrap,toolCallHandle}) → 08-016 start（不变）
```

composition 从 `agent/adapters/m3-start-source.ts` 具名 import factory（与 08-016 同构）。factory 不上 `agent/core` barrel。

## 4. 技术逻辑

### 4.1 闭集 ports / layers / snapshots / freeze

在 `createM3RuntimeAttachmentV1` 内冻结构造，不读 public options、不进 registry。

`ports.capability.resolveAssembly`：对 `requested` 逐项 `state="assembled"` 当且仅当 module ∈ `{permissions,tool}`，否则 `"unavailable"`。不把 character/skill/mcp/memory/artifact 标 assembled。

`ports.character.resolveSource`：legal-min 与 `characterRef` 成功路径调用次数=0（07-002 先因 character unavailable 停）。方法仍必须存在；若被调用返回 `{status:"stale", ref, reasonCode:"ref_not_found"}`。无 `"unavailable"` 字面（07-002 Port 无该态）。不是 Character registry。

`ports.policy.resolveSource`：若被调用，返回 `{status:"selected", permissionProfile}` 原样拷贝请求（不 mint 12 `issue`）。

`layers` 仅 required `runtime`/`host`，各 own-key 恰 `schemaVersion=1`。无 character/parent。

`snapshots.inspect` 恒 `{status:"not-found"}`。legal-min **与** 带 refs 的 StartInput 调用次数都=0：07-002 先对未装配模块 fail-closed，或 07-004 在缺 kind freeze service 时 `CAPABILITY_UNAVAILABLE` 且不 inspect。不发明 live inspect。禁止声称 `REF_STALE`。

`freezeByKind` 恒空 frozen 对象。本页不构造 Admin freeze service。legal-min freeze 调用=0。`characterRef` / skill / mcp / memory / artifact 以及 tool allow/deny refs 的唯一 fail-closed 码是 `CAPABILITY_UNAVAILABLE`（07-002 未装配或 07-004 缺 freeze service）。inspect=0。

捕获 own enumerable method + original receiver，`Reflect.apply`。替换 raw 不得改变结果。非法 factory 仍 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。

### 4.2 capabilityContextDigest

唯一算法（独立 oracle 不得只用生产 helper）：

```text
value = { schemaVersion:1, kind:"m3-start-capability-context", preset:"local_agent", owner:{appId,ownerSubjectId} }
encoded = encodeCanonicalJsonValueV1({ schemaVersion:1, value, limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS })
encoded.status !== "valid" → factory throw RUNTIME_OPTIONS_INVALID
digest = sha256Digest( UTF8("prologue-m3-start-capability-context-v1\0") CONCAT encoded.bytes )
         branded `sha256:` + 64 lowercase hex
```

预像不含 prompt、path、layers、snapshots、receipt。同 owner 同 preset 字节稳定。

### 4.3 public `prepare`

`runtime.agent` own-keys 恰 `prepare,start`。方法永不 throw（除 getter `RUNTIME_NOT_READY`）。

`prepare` required 恰 `schemaVersion,startInput`，optional 恰 `signal`。委托 07-011。外层 leftover-pin 07-011 信封：`{status:"prepared",bootstrap}` 或 `{status:"rejected",error}`。bootstrap 八键与 CTR-020 同一闭集。`start` 仍 08-016 外层 `{status:"ok",handle}` / `{status:"error",code}`，两信封不互相改写。

07-011 已返回的 `rejected.error` 原样透传（八码）。07-011 prepare throw（含 store/port 非 decode 上抛）→ `{status:"rejected", error}`，`error` leftover-pin 07-011 `AgentResolutionError` 恰六 own-keys `name,code,category,retryable,recovery,safeContext`：`name==="AgentResolutionError"`、`code==="AGENT_INPUT_INVALID"`、`category==="validation"`、`retryable===false`、`recovery==="none"`、`safeContext.reasonCode==="invalid_shape"`、`safeContext.field==="/input"`。`instanceof Error === false`。必须具名 import `createAgentResolutionError`（从 `agent/adapters/resolve-start-input.ts` 或 `agent/core/domain/resolution-receipt.ts`）。禁止手造第二 error 形状。禁止 import `agent/core/application`。

legal-min `startInput` own-keys 恰 `schemaVersion,sessionRef,idempotencyKey,prompt`（07-001 / 07-011 legal-min）。prompt `{kind:"text", text}` 且 text 非空 UTF-8。sessionRef 必须是本 Runtime `session.createSession` 已签发的 exact 三键。

prepare 与 start 分离：prepare 不调用 `startAgentRunV1`、不签发 loop handle。start 仍 leftover-pin 08-016 形状，不验 07-011 生产者等式。same StartInput `idempotencyKey` 的 production bootstrap `start`：07-004 已用该 key commit receipt，AtomicStore owner ledger 第二次 commit 抛 `IDEMPOTENCY_CONFLICT`，08-016 catch → `{status:"error",code:"AGENT_INPUT_INVALID"}`。本页不改 07-011/08-016、不发明第二 run key。后继 unique WO 才能另开 run-key namespace。leftover-pin **不同** key 的合成 bootstrap `start` 在 prepare 之后仍必须 ok（prepare 不得破坏 08-016）。

### 4.4 类型 / package / Host

`M3AgentRuntimeP0V1` additive `prepare`。`M3AgentPrepareInputP0V1` / `M3AgentPrepareResultP0V1` 入 `agent-p0.ts`。`Runtime`/`M2RuntimeV1` 仍 `agent?: unknown`。examples/minimal-agent type-import keys 含 `prepare,start`。API Report additive member。sourceBinding specifier 集不变（仍 8）。`EXPECTED_AGENT_P0` 与 `generate-api-report.mjs` plan/generation/sourceBindingSet digest pin 随 `agent-p0.ts` bytes 更新（specifier 集仍 8）。

`createM3RuntimeAttachmentV1` 工厂键闭集 **不变**。`m2-runtime.ts` 产品函数体 delta=`0`（类型若因 `M3RuntimeFacadesV1` 流动则允许，禁止改 stub/lifecycle/authority）。Host command 增量=0。diff 不含 `crates/**`。

## 5. Contract

### CTR-ITEM-01-044

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1` 同一函数。public 仍只 01-026 `createRuntime`。`runtime.agent` own-keys 恰 `prepare,start`。`prepare` 委托 07-011；`start` 仍 CTR-041/08-016 leftover-pin。不占用 CTR-ITEM-01-027/040/041/042/043。不是 `AgentRuntimeFacade`。
- **输入 / 输出：** attachment 工厂闭集不变。`prepare({schemaVersion,startInput,signal?})` → 07-011 `{status:"prepared",bootstrap}` 或 `{status:"rejected",error}`。legal-min startInput 见 §4.3。bootstrap 八键 / digest tag=`prologue-m3-start-bootstrap-v1` 由 CTR-020 拥有。capabilityContextDigest 算法见 §4.2。`start` 输入输出不变。
- **稳定错误：** prepare 透传 07-011 八码；throw 映射 leftover-pin 07-011 `AgentResolutionError`（六键；`safeContext.reasonCode`/`field`；`createAgentResolutionError`）。带 refs 的 StartInput 唯一 fail-closed 码 `CAPABILITY_UNAVAILABLE`（inspect=0）。start 四码不变。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。
- **Mock / 消费方：** focused `FX-ITEM-01-035`。01-027 `FX-ITEM-01-034` start/policy/finite 回归仍绿（own-keys 断言改为 `{prepare,start}`）。minimal-agent 只是 type-import smoke。Memory 不证明 Host。
- **版本：** `1`。改回 `{start}`-only、fat 编排 08-016 才诞生的 refs、升 execute/activate-turn、改 07-011/08-016 digest、加 inspect、Host command 增量非 0、把空 freeze/not-found inspect 写成 live Admin/Character 证据为 breaking。CTR-041 own-keys `{start}` 由本条唯一 supersede。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/composition/m3-runtime.ts
packages/sdk/src/agent-p0.ts
packages/sdk/src/package-info.ts
scripts/generate-entrypoints.mjs
scripts/generate-api-report.mjs
api-report/@prologue-sdk.api.md
examples/minimal-agent/src/index.ts
packages/sdk/test/item-01/p0/m3-runtime-composition.test.ts
packages/sdk/test/fixtures/item-01/m3-start-prepare.v1.json
packages/sdk/test/item-01/p0/m3-start-prepare.test.ts
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-029.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

`m2-runtime.ts` 仅当 `M3RuntimeFacadesV1` 类型流动必须改 import 类型时允许；禁止改 stub adapter、lifecycle、authority/truth。禁止改 07-011/08-016/14-013/12-013 公式。禁止 `architecture.md`、`crates/**`、Host ACL。禁止占用 `FX-ITEM-01-001`～`034`。禁止 `new Date`、`activateAgentTurnV1`、`scriptedAgentTurn`、Tool execute、Model start。禁止构造 10-009/10-010/13-012/16-013/20-011。禁止发明 `getCurrentStrategyRegistrySnapshot`。禁止手造第二 `AgentResolutionError`。数字字面不得下划线。允许从 `agent/adapters/resolve-start-input.ts` 或 `agent/core/domain/resolution-receipt.ts` 具名 import `createAgentResolutionError`。禁止 import `agent/core/application`。

N/A：Host/Provider/Tauri smoke（无新 command）。secret：error/bootstrap 不得含 prompt 正文。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-035",contractVersion:1,cases:[...]}`。至少：

1. legal-min prepare → `prepared`；bootstrap 八键；`compositionRef===receipt.ref`；digest 独立 oracle（`prologue-m3-start-bootstrap-v1` + canonical JSON + sha256）一致
2. leftover-pin **不同** key 的合成 bootstrap `start` 在同 Runtime prepare 之后仍 ok prepared loop handle；same-key production bootstrap `start` → `{status:"error",code:"AGENT_INPUT_INVALID"}` 且不改 08-016
3. prepare extra-key → rejected `AGENT_INPUT_INVALID`，Run persist=0
4. session stale → `SESSION_REF_STALE`，无 bootstrap
5. startInput 含 `characterRef` → `{status:"rejected", error.code:"CAPABILITY_UNAVAILABLE"}`，无 bootstrap，无 live Character，snapshots.inspect=0，freeze=0
6. `runtime.agent` own-keys sort 恰 `["prepare","start"]`
7. 01-027 start extra-key / policy deny+ask / finite_ai_workflow 回归
8. factory extra 仍 throw `RUNTIME_OPTIONS_INVALID` 且 07-011 prepare=0
9. allowlist 源码无 `activateAgentTurnV1` / `scriptedAgentTurn` / `createM3PreparedEffectSourceV1` / `createM3InvokeSkillTargetV1`
10. prompt 正文不出现在 error/bootstrap JSON
11. `m2-runtime.ts` 无 `createM3StartSourceV1`

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-start-prepare.test.ts packages/sdk/test/item-01/p0/m3-runtime-composition.test.ts packages/sdk/test/item-07/p0/m3-start-source.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

prepare rejected 不签发 bootstrap、不创建 Run。response-loss 后同 StartInput 走 07-004 replay。cancel/timeout 由 07-011 `RESOLUTION_TIMEOUT` 投影。崩溃后 caller 再 prepare。start 仍按 08-016 same-key replay。本页无独立 ledger。

## 9. 开工顺序

01-027 + 07-011 + 24-016 accepted → 冻结 CTR-044 revision 3 → Contract review r1 `REJECT 1/1`、r2 `ACCEPT 0/0/0`、r3 `ACCEPT 0/0/0` → 实现 attachment 构造 + public prepare + fixture/测试 → 01-027/07-011 回归 26/26 两次 → implementation review `ACCEPT 0/0/0` → 状态 `done`。当前 `ready / done / accepted`。
