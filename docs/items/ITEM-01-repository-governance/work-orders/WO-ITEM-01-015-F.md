# WO-ITEM-01-015-F canonical Agent Run identity 与父级 Composable Core 组合门

> revision 3 将 `WO-ITEM-01-015-B` / `WO-ITEM-07-009-H` 在验收时使用的孤立 `ExactRef<"run">` 纠正为 Agent Run owner 已冻结并由生产代码实际签发的 `ExactRef<"agent-run">`，随后补齐父页原定 `FX-ITEM-01-013` 组合门。它不接线 Runtime，不制造 available standard strategy，也不把 fallback 声明冻结冒充 Attempt 执行；父 `WO-ITEM-01-015` 的 production current registry / owner descriptor / run-start attachment blocker保持开放。revision 3 纠正 Core Profile revision 语义：合法revision是任意安全正整数，current fixture使用真实revision 3，不把 `revision!=1` 误报为scope mismatch。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-015-F` / `CTR-ITEM-01-123` / `BEH-ITEM-01-105` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无；设计与实现均 `ACCEPT`，最终Blocker/P1/P2=`0/0/0` |
| Milestone / 风险 / 完成等级 | `Runtime Core Composable Core 收口` / `A` / `internal_implemented + canonical owner interoperability` |
| 前置 | `WO-ITEM-01-015-A`～`E`、`WO-ITEM-01-014-A`、`WO-ITEM-07-009-H`、`WO-ITEM-08-001`、`WO-ITEM-08-016` 均 `done/accepted` |
| 后继 | 父 `WO-ITEM-01-015` 继续承载 production current registry / owner-available descriptor / run-start snapshot attachment；本 WO accepted 不改变父页或 `WO-ITEM-07-009` 的 `blocked` 状态 |
| 迁移分类 | `全新纠偏`；vendor-in=`0` |

**最终验收：`ACCEPT`。** revision 2 full design review与revision 3 delta review最终Blocker/P1/P2=`0/0/0`；fresh scoped A级 implementation review=`ACCEPT 0/0/0`。focused `10 files / 65 tests`、strict TypeScript、architecture、write-owner、API baseline、docs与diff全部通过。父 `WO-ITEM-01-015` 和 `WO-ITEM-07-009` 仍按本页边界保持blocked。

## 1. 功能与目标

当前 strategy resolver、Core gate 与 ITEM-07 live-registry Application 只接受 `{kind:"run"}`，但 ITEM-07/08 的 canonical Run Contract 与生产 M3 start 全部使用 `{kind:"agent-run"}`。因此现有 A～E 子测试虽绿，真实 Agent Run 永远无法进入 strategy resolution；若直接补一个仍使用 `run` 的父级测试，只会固化 synthetic 孤岛。

本 WO 原子完成：

1. 将 CTR-ITEM-01-010 / CTR-ITEM-01-022 / CTR-ITEM-07-018 的 strategy resolution `runRef` 唯一纠正为 `ExactRef<"agent-run">`；旧 `run` fail closed，不双读、不转译、不创建第二 identity。
2. 重锚受 `runRef` canonical bytes 影响的 resolution fingerprint、`strategy-resolution` ref 与 Core gate `inputDigest`；registry digest、hard-boundary digest、capability truth digest、Core profile digest保持不变。
3. 创建父页已预留的 `composable-core-v1.json` / `composable-core.test.ts`，组合真实 standard table → registry → resolver → Core gate/conformance → ITEM-07 Port/Application，并消费由 ITEM-08 `createAgentRunV1` 签发的 canonical `agent-run` ref。

非目标：不新增 public export/API Report surface，不改 `createRuntime` / `Runtime` / `m2-runtime.ts` / `m3-runtime.ts`，不发明 current strategy registry getter、Runtime default provider或 owner descriptor factory；不把九条 unavailable standard descriptor 标成 available；不执行 strategy、不创建 linked Attempt、不测试 timeout/cancel/unknown outcome；不关闭 `WO-ITEM-07-009`。

## 2. 必要背景与系统边界

唯一 owner facts：

- ITEM-07 Start/Continue 与 ITEM-08 root Run 均冻结 `ExactRef<"agent-run">`；ITEM-08 是 Run aggregate / mutation 唯一 owner。
- `createAgentRunV1` 与 M3 `startAgentRunV1` 生产路径实际签发并验证 `kind="agent-run"`。
- 全仓不存在第三个合法 `ExactRef<"run">` owner；该字面只残留在 ITEM-01 strategy chain 与 07-009-H 的 fixtures/tests。
- strategy resolution receipt 的 canonical preimage包含 `runRef`，因此 kind 纠偏必然改变 receipt fingerprint、派生 ref 与 gate input digest；当前又没有 production current registry、持久化 strategy receipt或 public strategy API，故应在接线前原子纠正，而不是保留兼容双读。

父 `WO-ITEM-01-015` 同时描述 mechanism 与 production attachment。A～E 已实现 registry/resolution/fallback plan freezer/Core projection mechanism，但父页还缺 plan/WO 已指定的 `FX-ITEM-01-013` 组合门，并且 production current registry、owner-available descriptor 与 run-start snapshot attachment仍未交付。本 WO只补前者；验收后父页仍保持 `ready/blocked`。父页 CASE-04/08 中只有“fallback declaration / allowlist 冻结、无声明、禁止二级链”属于 ITEM-01；真实 execution failure → linked Attempt 的消费属于领域 executor/Attempt owner，不能由本测试 fake 自证。

## 3. 架构位置与调用链

```text
ITEM-08 createAgentRunV1
→ ExactRef<"agent-run">
→ ITEM-01 resolveStrategiesV1
→ frozen StrategyResolutionReceipt
→ createStrategyCoreGateInputV1
→ validateStrategyCoreGateInputV1

same registry + capabilityTruth
→ createStrategyResolutionPortV1
→ ITEM-07 resolveExecutionProfileRegistryV1
→ same strategy-resolution locator ref
```

所有新增/修改 surface 仍为 package-internal。ITEM-01只验证和冻结 exact identity；ITEM-08继续拥有 Run，ITEM-07继续拥有 execution-profile Application。不得在 composition 中重铸 `agent-run`，也不得在 Agent Application 中把它改写为 `run`。

## 4. 技术逻辑

### 4.1 Contract correction

- `StrategyResolutionReceiptV1.runRef` 与 resolver输入改为 `ExactRefV1<"agent-run">`。
- resolver与Core gate closed decoder只接受 `kind="agent-run"`；旧 `run`、unknown kind、alias object均按现有稳定错误 fail closed。
- ITEM-07 live-registry decoder同步只接受 `agent-run`；旧 `run` 必须在调用 injected Port 前返回 `EXECUTION_PROFILE_INVALID`，Port调用计数为0。
- schemaVersion、digest tag、`strategy-resolution` ref revision、错误码与键序不变；不保留 legacy reader，因为当前无 production/persisted consumer。

### 4.2 父级组合 fixture

`FX-ITEM-01-013` 只保存一份 hand-authored baseline与本 WO 所需的窄负向 cases，不复制 A～E 全部子测试。baseline由九条 standard unavailable descriptor加五条 custom descriptor组成：compaction unavailable primary + available preflight fallback、model-resolution available Runtime default、refinement available primary + available execution fallback。request以 explicit 选择 compaction/refinement，并以 Runtime default选择 model/refinement，证明 explicit覆盖default。

成功分区固定为：

- effective：`compaction/declared_fallback`、`model-resolution/runtime_default`、`refinement/explicit`；
- unavailable：其余六槽；
- fallback rows：**仅一条** refinement `execution_failure` 声明；compaction preflight不进入 `fallbacks`，只由 `requested.primary`、`effective.strategyRef=<preflight fallback>` 与 `effective.source="declared_fallback"` 证明；
- Port locator ref与resolver receipt ref exact相同，`refinementAvailable=true`；
- gate/conformance exact通过，literal fingerprint/ref/inputDigest由独立 canonical oracle生成并写入fixture，测试不得调用被测函数生成expected。

父级矩阵覆盖：hard-boundary/unknown slot；duplicate explicit conflict；capability unavailable；无fallback声明时receipt无fallback row；descriptor/request permutation稳定；wrong Core profile与mutated gate fail；caller mutation/deep-freeze/no alias；execution fallback exact allowlist冻结及fallback target再声明fallback时 `STRATEGY_PLAN_INVALID`。不造 fake executor覆盖非 allowlist code、cancel、timeout、unknown或fallback自身失败。

fixture root固定为：

```json
{"schemaVersion":1,"fixtureId":"FX-ITEM-01-013","contractVersion":1,"cases":[]}
```

本 WO 必须冻结以下 case ID 与 exact expected literal；不得用“等现有映射”替代：

| case ID | 边界 / 操作 | exact expected |
|---|---|---|
| `canonical-agent-run-baseline` | canonical `agent-run` → registry/resolver/gate/Port/07 Application | `status="ok"`；literal `registryDigest`、`hardBoundaryDigest`、`resolutionFingerprint`、`resolutionRef`、`inputDigest`、`effective`、`unavailable`、唯一 refinement execution `fallbacks` row、Port locator与 `refinementAvailable=true` |
| `legacy-run-resolver` | 旧 `kind="run"` → resolver | `{status:"error",code:"STRATEGY_REGISTRY_INVALID"}` |
| `legacy-run-gate` | 旧 `kind="run"` → Core gate | `{status:"error",code:"STRATEGY_REGISTRY_INVALID"}` |
| `legacy-run-item-07` | 旧 `kind="run"` → ITEM-07 Application | `{status:"error",code:"EXECUTION_PROFILE_INVALID"}` 且 injected Port call count=`0` |
| `capability-unavailable` | refinement capability unavailable → resolver / Port | resolver `status="ok"` 且 refinement进入 `unavailable`、Port `refinementAvailable=false` |
| `wrong-core-profile` | 在合法安全正整数revision（fixture使用current revision `3`）下，只把 profileId改为非`runtime-1.0-core`或status改为非`frozen` | `{status:"error",code:"STRATEGY_PROFILE_SCOPE_MISMATCH"}`；非法/非安全revision shape仍按既有Contract返回`CORE_RELEASE_PROFILE_INVALID`，本case不得把`revision!=1`当错 |
| `mutated-core-gate` | valid gate payload任一受保护字段在签发后改变 | `{status:"error",code:"CAPABILITY_COVERAGE_INPUT_INVALID"}` |

其余 matrix可用 test-local hand-authored inputs，但以上七项必须由该fixture的 `cases` 承载。所有 `expected` literal由独立 canonical oracle复算后写死；测试不得从被测返回值回填 expected。

## 5. Contract

### CTR-ITEM-01-123

- **Surface：** package-internal `resolveStrategiesV1`、`createStrategyCoreGateProjectionV1`、ITEM-07 `resolveExecutionProfileRegistryV1`，以及父级 `FX-ITEM-01-013` conformance；无 public export。
- **输入 / 输出：** canonical ITEM-08 `ExactRef<"agent-run">` + existing registry/request/capability truth → existing schema-1 receipt/gate/Port locator；旧 `ExactRef<"run">` 在副作用或 Port调用前 fail closed。
- **稳定错误：** resolver/Core gate旧 `run` → `STRATEGY_REGISTRY_INVALID`；ITEM-07旧 `run` → `EXECUTION_PROFILE_INVALID` 且Port调用0；capability unavailable → resolver `ok` + unavailable row、Port `refinementAvailable=false`；wrong Core profile → `STRATEGY_PROFILE_SCOPE_MISMATCH`；mutated gate → `CAPABILITY_COVERAGE_INPUT_INVALID`。不新增错误。
- **兼容性：** 本 Contract唯一 supersede CTR-ITEM-01-010 rule 8、CTR-ITEM-01-022、CTR-ITEM-07-018 对 `runRef.kind="run"` 的旧字面。旧 accepted WO正文保留at-acceptance事实并添加erratum，不作为 current Contract。receipt fingerprint/ref与gate inputDigest重新锚定；其他digest不变。
- **Mock / 消费方：** `FX-ITEM-01-013`、现有 ITEM-01/07 fixtures、ITEM-08 canonical Run factory、07 strategy Port；不构成 production Runtime attachment证据。
- **版本：** schema/tag/ref revision均保持1；未来若发现外部持久化 receipt 或 public consumer，必须停止并设计迁移/versioning，不能继续本修正。

## 6. 行为与边界

### BEH-ITEM-01-105

Given ITEM-08生产的 canonical `agent-run` ref，When 经过 standard/custom registry、resolution、Core gate/conformance与07 Port/Application，Then 全链保持同一kind/id/revision，无转换、receipt/ref/gate digest byte-stable且输出递归冻结。Given旧 `kind="run"`，Then ITEM-01 resolver/gate与ITEM-07 Application fail closed且Port调用为0。Fallback在本层只冻结exact plan与allowlist并拒绝二级chain；没有 execution consumer时不得声称已执行或重试。

安全/并发/恢复：纯 decode、canonicalization与projection；无I/O、无secret、无Clock、无持久化、无并发写。原子落地代码与fixtures，避免新旧kind混用。回滚只能整体回滚本WO；不得只回滚测试或保留双kind。

### 6.1 允许修改

```text
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md,roadmap.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-015.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-015-B.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-015-F.md
docs/items/ITEM-07-agent-start-input/{README.md,contract.md}
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009-H.md
packages/sdk/src/composition/strategy-resolution.ts
packages/sdk/src/composition/strategy-core-gate.ts
packages/sdk/src/agent/core/application/resolve-execution-profile-registry.ts
packages/sdk/test/fixtures/item-01/{strategy-resolution.v1.json,strategy-core-gate.v1.json,strategy-core-gate-input.v1.json,strategy-core-gate-conformance.v1.json,composable-core-v1.json}
packages/sdk/test/fixtures/item-07/execution-profile-registry.v1.json
packages/sdk/test/governance/{strategy-resolution.test.ts,strategy-core-gate.test.ts,strategy-core-gate-input.test.ts,strategy-core-gate-conformance.test.ts,strategy-resolution-port.test.ts,composable-core.test.ts}
packages/sdk/test/governance/standard-preset.test.ts
packages/sdk/test/item-07/p0/execution-profile-registry.test.ts
```

禁止修改：public/package/API files、Runtime/createRuntime/M2/M3 composition、ITEM-08 Run production、registry/standard-preset product、Host/Storage/Effect/Attempt、scripts与其他fixture。历史 accepted WO只允许添加dated erratum，不改原验收公式或结果。

## 7. 验收

1. canonical `agent-run` 贯穿 resolver→gate→Port→07 Application，旧 `run` 在边界fail closed；无identity conversion/alias。
2. `FX-ITEM-01-013` 覆盖父 CASE-01～08 中ITEM-01实际拥有的registry/resolution/fallback-freeze/Core-projection范围；CASE-04/08 execution half明确out of scope。
3. parent baseline exact literal固定 registry/hard-boundary/receipt/gate digests；permutation与caller mutation结果不变，全部输出递归冻结。
4. 现有 A～E、014-A、07-H回归全绿；API Report无diff，architecture/write-owner/docs通过。
5. fresh scoped A级 implementation review为 `ACCEPT` 且Blocker/P1=`0/0`。
6. 验收后只将 `WO-ITEM-01-015-F` 标 `done/accepted`；父 `WO-ITEM-01-015` 与 `WO-ITEM-07-009` 均保持 `blocked`，并明确其退出条件仍是 production current registry、至少一个owner-available descriptor以及run-start snapshot attachment，不得用本组合门替代。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/strategy-registry.test.ts packages/sdk/test/governance/strategy-resolution.test.ts packages/sdk/test/governance/strategy-core-gate.test.ts packages/sdk/test/governance/strategy-core-gate-input.test.ts packages/sdk/test/governance/strategy-core-gate-conformance.test.ts packages/sdk/test/governance/standard-preset.test.ts packages/sdk/test/governance/strategy-resolution-port.test.ts packages/sdk/test/governance/composable-core.test.ts packages/sdk/test/item-07/p0/execution-profile-registry.test.ts packages/sdk/test/item-07/p0/execution-profile-receipt-bind.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

## 8. 失败与恢复

- 任一现有 `run` reader、fixture或正向测试残留时停止，不用dual-read兼容。
- 任一新 digest不是由独立canonical oracle复算，或parent expected由被测函数生成时停止。
- 若发现 production/persisted strategy receipt、外部public consumer或必须改变schema/tag/ref revision，停止实现并回到版本迁移设计。
- 若要增加 Runtime字段、factory dependency、start handle字段/digest或执行fallback Attempt，停止并另立Contract WO。

## 9. 开工顺序

1. revision 2 fresh scoped A级设计复核与revision 3 Core Profile revision delta复核均已 `ACCEPT`（最终Blocker/P1/P2=`0/0/0`），页首已恢复`ready/ready`。
2. 先原子纠正stable current Contract与三处production decoder，再更新受影响fixtures/tests。
3. 最后创建父级fixture/test并运行focused gate；不先写自证expected。
4. 全部分层门与fresh implementation review已通过：focused `65/65`，implementation `ACCEPT 0/0/0`。
5. parent/README/plan/contract/behavior/roadmap事实已同步，parent与07-009保持blocked；创建聚焦local checkpoint，不自动push。
