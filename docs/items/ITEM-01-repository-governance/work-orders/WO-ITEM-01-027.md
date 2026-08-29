# WO-ITEM-01-027 M3 public composition、package 与 minimal-agent

> ITEM-01 唯一 M3 integration writer。在已验收 M2 `createRuntime` 上 **构造** 全部 M3 factories，发布 thin public `runtime.agent|tool|policy`。`start` 就是 08-016 leftover-pin，只到 prepared Run handle。不发明 StartInput 全链编排、不补模块状态机、不 activate-turn、不 execute、不以 Mock 代 Host。不得占用 `CTR-ITEM-01-027` / `CTR-ITEM-01-040` / `FX-ITEM-01-027` / `FX-ITEM-01-033`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-027` / `CTR-ITEM-01-041` / `BEH-ITEM-01-024` |
| 设计修订 | `4` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 `ACCEPT 0/0/4` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/4` |
| Milestone / 风险 / 完成等级 | `M3` / `A` / `composition + package + prepared-handle consumer` |
| 前置 | `WO-ITEM-24-015` 与全部 M3 module sources accepted：`07-011`、`04-032`、`10-009`、`16-013`、`20-011`、`12-013`、`10-010`、`13-012`、`14-013`、`08-016` |
| 后继 | `WO-ITEM-24-016` |
| 迁移分类 | `全新组装`；vendor copy=`0` |

修订 4 关闭 Contract review-3：stub `fingerprint` 与 registry `implementationFingerprint` 同用现有 `prologue-m2-module-source-v1\0`+module（不另造 m3 tag）；不替换 `scope.operations`（已是 kit 八方法对象），只 capture 已有 `kit.operations.prepare` 与 `kit.sessions.get`；public Runtime 类型 additive optional `agent/tool/policy`。修订 3 的 leftover-pin `start`、非 07-011 public prepare、stub 1:1 时点保留。

## 1. 功能与目标

clean App 从 tarball 安装 `@prologue/sdk`，`createRuntime` 既有闭集 `{app,host,startup,composition?}` 且 `composition.preset="local_agent"`，获得：

- `runtime.agent` own-keys 恰 `start`
- `runtime.tool` own-keys 恰 `prepare`
- `runtime.policy` own-keys 恰 `evaluate`

`start` 委托 08-016（leftover-pin bootstrap + prepared tool-call）。tool `prepare` 委托 14-013。policy `evaluate` 委托 12-013。只签发 prepared `m3-agent-loop` handle。same key replay 同一 handleDigest。新进程按 exact `runRef` 恢复。`finite_ai_workflow` 四 facade 不得回退，且该 preset **不** bind agent/tool/policy。

非目标：不 public 07-011 `prepare`（不发明 `AgentResolverPortsV1` / `freezeByKind` / `snapshots` / `layers` / `capabilityContextDigest` 生产构造）。不实现 ITEM-08 `AgentRuntimeFacade`。不 fat 编排 10-009/10-010/13-012/16-013。不构造、不调用 07-011 与 20-011 factories。不 activate-turn / scripted driver / Model start / Tool execute。Host command 并集增量=`0`。

## 2. 必要背景与系统边界

08-016 是唯一 `startAgentRunV1` 消费者。其 `start` 已 leftover-pin 07-011 八键 bootstrap 与 14-013 八键 tool-call，**不重算** 那些 digest。本页 public `start` 就是那个方法。07-011 生产 wiring（`ports/layers/snapshots/freezeByKind/capabilityContextDigest`）仍归后续 unique WO，不在本页发明。focused/smoke leftover-pin bootstrap 与 08-016 测试相同：形状合法即可，不经 07-011 factory。

04-032 只经 08-016 已捕获的 `operations.prepare`。无独立 M3 Host primitive WO；`lib.rs`/`build.rs`/`permissions/default.toml`/JS bridge 增量=0。Tauri/Provider `not_run`，不得 Mock-as-Host。

composition 可 import M3 factories。adapter factory 不得经 `agent/core/index.ts` 再导出。on-barrel factories 从各自 `core/index.ts` 具名导入。模块 core 不得 import `composition/**`。

ITEM-08 `contract.md` 的 `AgentRuntimeFacade` / `AgentRunHandle` 仍是未来 public 纵切；本页 **不** 实现、不 supersede、不把 08-016 handle 伪装成 `AgentRunHandle`。加 continue/get 或改成 throwing positional `AgentStartInput` 为 breaking，须新 CTR。

## 3. 架构位置与调用链

```text
public createRuntime 闭集 = 01-026
  required own-keys 恰 app, host, startup
  optional composition  required own-keys 恰 preset；optional enable, disable
  adapters / compositionPlan 出现 → RUNTIME_OPTIONS_INVALID
  preset ∈ {finite_ai_workflow, model_only, local_agent}（已是 01-026 合法字面）
→ 01-026 lifecycle + adapters
     requested 取自该次 plan（删除写死 finite_ai_workflow）
     local_agent MODULE_ORDER 1:1 五行：agent, model, permissions, session, tool
     agent/permissions/tool 为 stub RuntimeAdapter（见 §4.1）；attach 成功且不构造 M3 factory
     model/session 仍走 01-026 函数体
→ lifecycle 成功且 requested 含 agent 后、wrapRuntime 前：
   createM3RuntimeAttachmentV1
     捕获 host.atomicStore.get/commit、host.clock.now、
     scope.sessionGet（kit.sessions.get）、scope.operations.prepare（kit 八方法对象上已有）、runtime owner
     构造 createM3AgentLoopSourceV1 / createM3ToolBrokerSourceV1 / createM3PolicySourceV1 各一次
     不构造 createM3StartSourceV1 / 10-009 / 10-010 / 13-012 / 16-013 / 20-011
→ wrapRuntime additive getters；原子 publish

runtime.agent.start({schemaVersion, bootstrap, toolCallHandle}) → 08-016 start
runtime.tool.prepare(...) → 14-013 prepare
runtime.policy.evaluate(...) → 12-013 evaluate
```

## 4. 技术逻辑

### 4.1 trusted construction + m2-runtime.ts exact delta

唯一 M3 路径 `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。只从 01-026 同一次 validated ready attachment 同步局部 scope 捕获 ports。public options 不接受 adapters/registry/facade/fingerprint/M3 factory/handle。捕获 own enumerable method + original receiver，`Reflect.apply`；替换 raw 方法不得改变结果。非法 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`（非 Error）。不得把 `m3-runtime.ts` / `m2-runtime.ts` 写入 mutation family。composition 不调用 `AtomicStorePort.commit`。

`m2-runtime.ts` **只允许** 下列 delta（禁止改 authority/truth/binding 函数体）：

1. `createM2Adapters(scope, host, requestedModules)`：requested 来自 **该次** plan。删除写死 `{ preset: "finite_ai_workflow" }`。
2. 对 requested 中 `agent` / `permissions` / `tool` 各 push 一行 stub `RuntimeAdapter`，push 顺序 = 该次 plan `requestedModules` 的 MODULE_ORDER 遍历（`local_agent` = `agent, model, permissions, session, tool`），不得把 stub 追加在 model/session 循环之后。`adapterId` 恰 `m3.agent.source` / `m3.permissions.source` / `m3.tool.source`。`fingerprint` **必须** `Object.is` registry `implementationFingerprint`：三者与现有 `m2ImplementationFingerprint` / `moduleFingerprint` 同一 preimage `prologue-m2-module-source-v1\0`+module（不另造 m3 tag）。`version="1.0.0"`。`requiredCapabilities=[]` 且等于 registry `requiredHostCapabilities`。`M2_IMPLEMENTED` 三行 dependencies 恰 `[]`。`attach` 成功返回 `{module, adapterId, fingerprint, detach}` 且 **不** 构造 M3 factory、不读 session。
3. session attach **不替换** `scope.operations`。01-026 已 `scope.operations = kit.operations`（八方法）。M3 只 `Reflect.apply` capture 已有 `scope.operations.prepare` 与 `kit.sessions.get`（存 `scope.sessionGet`，**不是** facade `session.get`，不改 session facade own-keys）。
4. `createRuntime`：lifecycle **成功之后**、`wrapRuntime` 之前，若 requested 含 `"agent"`，调用 `createM3RuntimeAttachmentV1({schemaVersion:1, store, clock, runtime, sessionGet:scope.sessionGet, operationsPrepare: captured prepare})` 构造 `createM3AgentLoopSourceV1` / `createM3ToolBrokerSourceV1` / `createM3PolicySourceV1`。
5. `wrapRuntime`：additive `get agent` / `get tool` / `get policy`（`policy` getter 对应 module `permissions` / specifier `@prologue/sdk/permissions`）。未 attach 抛 `RUNTIME_NOT_READY`。`projectModule`：requested 且 stub attach 成功且 M3 已构造时 `agent|tool|permissions` → `ready, facadeBound:true`；`finite_ai_workflow` 未请求则不得 facadeBound。
6. `AttachmentScope` 增加可选 `agent/tool/policy/sessionGet`。`operations` 字段保持 01-026 既有整对象。
7. public 类型：`M2RuntimeV1` / `Runtime` additive optional `agent?: unknown; tool?: unknown; policy?: unknown`（与 M2 facade 同 `unknown` 风格）。值的 own-keys 恰 `{start}` / `{prepare}` / `{evaluate}`。不改名为 `AgentRuntimeFacade`。

禁止修改：`createM2ModelNetworkAuthorityPreparationPortV1`、`createM2SessionHostCapabilityTruthProducerV1`、`invalidateM2AcceptedModelRuntimeBindingV1`、`createM2ModelRuntimeAttachmentV1`、PolicyReceipt/Sandbox/Fence/authority 顺序、model/function/app-data attach 函数体。禁止改 `create-runtime.ts` 的 1:1 `snapshotAdapters` 公式。

Registry：`M2_IMPLEMENTED` **additive** `agent` / `tool` / `permissions`。`skill` unavailable。`finite_ai_workflow` requested 仍四模块。

07-011 与 20-011：accepted-gate 前置。本页 **不构造** 其 factory；`start`/`prepare`/`evaluate` 调用次数=0。

### 4.2 public facades

gate 未 ready：getter 抛 `RUNTIME_NOT_READY`。方法永不 throw（除该 getter）。

**`runtime.agent` own-keys 恰 `start`。** 不是 `AgentRuntimeFacade`。prepare/continue/get/stop/subscribe/steer/pause/resume/retry/inspect 不存在。

`start` required 恰 `schemaVersion, bootstrap, toolCallHandle`（与 08-016 同一闭集与 leftover-pin，不重算 digest）。委托 08-016。外层 ok own-keys 恰 `status,handle` 且 `status==="ok"`；error 恰 `status,code`。handle 即 08-016 八键。独立 oracle：`encodeCanonicalJsonValueV1` + `prologue-m3-agent-loop-v1\0` + `sha256Digest`/`node:crypto`，不得只用生产 helper。08-016 四码原样；其它/throw → `AGENT_INPUT_INVALID`。

**`runtime.tool` own-keys 恰 `prepare`。** 委托 14-013；无 execute。throw → `{status:"error", code:"TOOL_INPUT_INVALID"}`。

**`runtime.policy` own-keys 恰 `evaluate`。** 委托 12-013。deny/ask/allow（含 HARD_DENY_MATCHED）都是 12-013 `ok` handle。throw → `{status:"error", code:"POLICY_INPUT_INVALID"}`（CTR-ITEM-12-035 唯一 evaluate 码）。start 与 evaluate 分离。

### 4.3 package / API / consumer

sourceBinding：

| specifier | source | `generatedBodyKind` | payload | 导出 |
|---|---|---|---|---|
| `@prologue/sdk/agent` | `packages/sdk/src/agent-p0.ts` | `agent-p0-types-reexport-v1` | `export * from "./agent-p0.js";\n` | M3 start 信封 + `M3AgentLoopHandleV1`；不导出 `AgentRuntimeFacade` / `startAgentRunV1` / factory |
| `@prologue/sdk/tool` | `packages/sdk/src/tool-p0.ts` | `tool-p0-types-reexport-v1` | `export * from "./tool-p0.js";\n` | 14-013 handle/result/source 类型；不导出 execute |
| `@prologue/sdk/permissions` | `packages/sdk/src/permissions-p0.ts` | `permissions-p0-types-reexport-v1` | `export * from "./permissions-p0.js";\n` | 12-013 handle/result/source 类型；不导出 PolicyReceipt mint |

`isImplementedSpecifier` additive 上述三 specifier。`FX-ITEM-01-006` 三行全字段：`plannedState=implemented`、`expectedExecution=passed`、`expectedCapabilityEvidence=implemented`、`reason=null`。`scripts/generate-entrypoints.mjs`、`scripts/test-clean-consumer.mjs`、`scripts/build-sdk-rc.mjs` 同步 `sourceBindings` / implemented-set。API Report digest pin 随 implemented 集更新。

in-tree `examples/minimal-agent/**` 是 smoke：tarball 离线安装、`composition.preset:"local_agent"`、**测试合成** 08-016 形状 leftover-pin bootstrap+tool-call（不经 07-011/14-013 factory）+ `agent.start`、exact-ref 新进程恢复。不得把合成 pin 写成 Host/14-013 生产证据。

### 4.4 Host

不新增 Tauri command、ACL、`lib.rs`、`build.rs`、JS bridge。diff 不含 `crates/**` 与 `permissions/default.toml`。

## 5. Contract

### CTR-ITEM-01-041

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.agent` own-keys 恰 `start`；`runtime.tool` 恰 `prepare`；`runtime.policy` 恰 `evaluate`（module=`permissions`）。sourceBinding 三文件见 WO §4.3。不得占用 CTR-ITEM-01-027 / 040。不是 ITEM-08 `AgentRuntimeFacade`。
- **输入 / 输出：** `createRuntime` 闭集 `{app,host,startup,composition?}`；`composition.preset:"local_agent"` 可达。`start` `{schemaVersion,bootstrap,toolCallHandle}` → `{status:"ok",handle}`（08-016 八键）或 `{status:"error",code}`。tool `prepare` / policy `evaluate` 闭集与错误码分别见 14-013 / 12-013；policy throw → `POLICY_INPUT_INVALID`。无 inspect。无 public 07-011 prepare。`projectModule(agent|tool|permissions)` 仅 requested+attach+M3 已构造时 `facadeBound:true`。
- **稳定错误：** `AGENT_INPUT_INVALID`、`AGENT_START_DENIED`、`AGENT_START_TIMEOUT`、`IDEMPOTENCY_CONFLICT`、`TOOL_INPUT_INVALID`、`POLICY_INPUT_INVALID`；factory `RUNTIME_OPTIONS_INVALID`；gate `RUNTIME_NOT_READY`。
- **Mock / 消费方：** focused `FX-ITEM-01-034`。minimal-agent 只是 smoke。后继 24-016。
- **版本：** `1`。改 facade own-keys、实现 AgentRuntimeFacade、fat 编排 identity、升 execute/activate-turn、改 handle 键/digest、加 inspect、Host command 增量非 0、把 smoke 当 Host 证据为 breaking。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/composition/m3-runtime.ts
packages/sdk/src/composition/m2-runtime.ts
packages/sdk/src/composition/runtime-contract.ts
packages/sdk/src/composition/capability-presets.ts
packages/sdk/src/package-info.ts
packages/sdk/src/agent-p0.ts
packages/sdk/src/tool-p0.ts
packages/sdk/src/permissions-p0.ts
scripts/generate-entrypoints.mjs
scripts/generate-api-report.mjs
scripts/test-clean-consumer.mjs
scripts/build-sdk-rc.mjs
api-report/@prologue-sdk.api.md
packages/sdk/test/fixtures/item-01/clean-consumer-v1.bundle.json
examples/minimal-agent/**
packages/sdk/test/item-01/p0/m3-runtime-composition.test.ts
packages/sdk/test/fixtures/item-01/m3-runtime.v1.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-027.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改各 M3 source 公式、08-016 digest、start-agent、01-026 authority/truth/binding 函数体、`create-runtime.ts` 1:1 公式、`architecture.md` mutation family、`crates/**`、Host ACL。禁止占用 `CTR-ITEM-01-027` / `FX-ITEM-01-001`～`033` 除本页对 `FX-ITEM-01-006` 三行全字段。禁止 `new Date`、`scriptedAgentTurn`、`activateAgentTurnV1`、Tool execute、Model start。禁止构造或调用 07-011 / 10-009 / 10-010 / 13-012 / 16-013 / 20-011 factories。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-034",contractVersion:1,cases:[...]}`。至少：legal local_agent leftover-pin `start` ok 且 handle 八键/`kind=m3-agent-loop`/`state=prepared` 与 08-016 独立 oracle 一致；same key replay digest/runRef 不变 extra Run commit=0；start extra-key persist Run=0；policy `evaluate` deny **与** ask 仍 `ok` handle 且不 start Run；`runtime.agent` own-keys 恰 `start`；`finite_ai_workflow` 四 facade 回归且 agent 不 facadeBound；factory extra throw；07-011/20-011 构造与 public 调用次数 0；**本页 allowlist 源码**无 `activateAgentTurnV1` / `scriptedAgentTurn` / `createM3StartSourceV1`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-runtime-composition.test.ts packages/sdk/test/item-08/p0/m3-agent-loop-source.test.ts packages/sdk/test/item-08/p0/start-agent.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-entrypoints.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
```

RC tarball + `scripts/test-clean-consumer.mjs`：三 specifier implemented；独立进程 leftover-pin `agent.start`→exact-ref recover。Tauri/Provider 缺失则 `not_run`。

## 8. 失败与恢复

08-016 前无 agent-run 行。崩溃后 caller 再 leftover-pin `start`。same bootstrap leftover-pin + same tool-call leftover-pin → 同一 handleDigest。本 handle 不能替代 execute。

## 9. 开工顺序

全部 M3 sources accepted → 冻结 CTR-041 → Contract review → 实现 → focused + 08-016/start 回归 + package/API → review → `done`。当前 `ready / done / accepted`。修订 4 关闭 fingerprint 1:1、kit.operations 复用与 public Runtime 类型键。Contract `ACCEPT 0/0/4`，implementation `ACCEPT 0/0/4`。
