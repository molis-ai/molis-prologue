# WO-ITEM-04-027 Recovery status module-core consolidation

> 本 WO 是 R-D Session 模块的下一刀。它把已验收的 Recovery observation/classification/status 从 flat `application/ports` 归入 Session module-local core，并去掉 Session core 对 Host Contract 的反向类型依赖。全部当前 consumer 同刀换向，旧路径删除无 shim。内部 Port 的 nominal owner/name会改为Session-owned topology；runtime shape、产品行为、public Contract、状态机、安全、wire、digest 与恢复语义不变。唯一行为纠偏是让event-stream ref接受已验收的`/` grammar。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-027` / `CTR-ITEM-04-123` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh A级implementation review Blocker/P1/P2=`0/0/2`；P2为非阻塞测试加固建议 |
| 优先级 / Milestone | `P0` / `R-D module-core consolidation` |
| 直接前置 | `WO-ITEM-04-009/010/017/019/020/022/023` 均 `done/accepted`；`CTR-ITEM-04-007` / `BEH-ITEM-04-018` 已冻结；014-A 的 Recovery P0 type-only slice已`done/accepted`但父页保持blocked |
| 后继 | `WO-ITEM-04-028` Directory/purge-preview extension consolidation；其后继续全项目整理 Gate |
| 迁移分类 | `直接迁移 + 边界反转 + 唯一 decoder 收敛`；vendor copy=`0` |
| 风险等级 | `A`：Recovery 聚合持久化、Event、Resource、Host capability 与 Clock 的安全只读事实 |
| 完成等级 | Recovery internal Domain/Application/semantic Ports 保持既有`功能可用`；native recovery window、Runtime/public activation 与自动恢复仍不提升 |

## 1. 功能与目标

Recovery 已有可工作的 pure classifier 与只读 status API，但三份生产文件仍留在 Session flat `application/ports`，而 Port 文件混合了 Domain value、Application API、semantic Port 和 Host `ClockPort/HostCapabilityRequest`。结果是 Session core 不完整、core 需要穿透 Host Contract、Recovery 还保留一套局部 ref grammar。

本刀只整理既有只读链路：Recovery observation/classification/value type 与 pure classifier 归 Domain；`inspect` 编排归 Application；source/capability/clock 边界归 semantic Ports；testing composition 负责把 Host 能力投影成 Session-owned shape。调用方仍得到相同 status snapshot，不新增 resume、retry、reconcile、cleanup、GC 或 startup auto-dispatch。

## 2. 必要背景与系统边界

`WO-ITEM-04-009`已验收Recovery语义，`WO-ITEM-04-010`已验收Memory/TestKit composition；本刀只整理它们当前仍在flat路径的实现。014-A只有`RecoveryStatusP0ApiV1` type-only sub-slice accepted，父页仍blocked；027只迁其import。Native recovery ledger、Runtime/public facade与Directory产品能力均不是本刀前置或输出。

## 3. 架构位置与调用链

```text
Memory/TestKit recovery composition
→ session/core/application/recovery-status.ts
→ session/core/domain/recovery.ts
→ session/core/ports/recovery-status.ts
→ testing source + Host capability/Clock projection
→ safe RecoveryStatusSnapshot
```

Core 只可依赖 Kernel stable primitive 与 Session same-core Domain/Port；不得依赖 Host、Storage、adapter、extension、public、testing、composition 或自己的 `core/index.ts`。Recovery source/capability/clock Port 只表达 Session 所需语义，不 re-export Host Contract。

### 3.1 Exact scope

新增：

```text
packages/sdk/src/session/core/domain/recovery.ts
packages/sdk/src/session/core/application/recovery-status.ts
packages/sdk/src/session/core/ports/recovery-status.ts
```

允许同步修改：

```text
packages/sdk/src/session/core/index.ts
packages/sdk/src/testing/session-operation-resource.ts
packages/sdk/src/testing/item-04-memory/coordinator.ts
packages/sdk/test/item-04/recovery-classifier.test.ts
packages/sdk/test/item-04/recovery-status.test.ts
packages/sdk/test/item-04/recovery-status-p0-api.test.ts
packages/sdk/test/item-04/memory-parity.test.ts
packages/sdk/test/item-04/session-core-boundary.test.ts
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/plan.md
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-027.md
GOAL.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

删除且不保留 re-export/path shim：

```text
packages/sdk/src/session/application/recovery-classifier.ts
packages/sdk/src/session/application/recovery-status.ts
packages/sdk/src/session/ports/recovery-status-source.ts
```

Fixture JSON、package/public entrypoint、API baseline、Rust/native、Host/Storage implementation、其他 Item 与历史 accepted WO 禁止修改。若真实 consumer 超出 allowlist，先更新本 WO 并复核，不能漏迁或保留旧路径。

当前依赖图的诚实基线：production/package consumer=`0`；testing/composition consumer=`2`（上列两个`src/testing`文件）；直接import的行为/type tests=`4`，另有topology test=`1`。Clean-installed consumer只做21个public specifier与声明的非回归，不消费Recovery core。014-A父页仍`incomplete/blocked`；027仅由integration writer迁其已accepted type-only test的import，不改变014-A状态或能力。

## 4. 技术逻辑

### 4.1 Domain / Application / Ports

类型owner与依赖方向精确冻结如下；Domain不得import Ports，Application可import Domain与Ports：

| Owner | Exact named surface |
|---|---|
| `core/domain/recovery.ts` | `RecoveryCapabilityRequestV1`、`RecoveryInspectionContext`、`RecoverySourceCoverage`、`RecoveryOperationFactV1`、`RecoveryExternalOutcomeV1`、`RecoveryAttemptFactV1`、`RecoveryEventSummaryV1`、`RecoveryResourceSummaryV1`、`RecoveryOperationObservationV1`、`RecoveryStatusScope`、`RecoveryCapabilityVerdict`、`RecoveryCapabilityTruthV1`、`RecoveryDecision`、`RecoveryHealth`、`RecoveryReasonCode`、`RecoveryClassification`、`RecoveryClassifier`、`createRecoveryClassifier` |
| `core/ports/recovery-status.ts` | `RecoveryWindowCountsV1`、`RecoveryStatusWindowV1`、`RecoveryStatusSourcePort`、`RecoveryCapabilityTruthPort`、`RecoveryStatusClockReadingV1`、`RecoveryStatusClockPort` |
| `core/application/recovery-status.ts` | `RecoveryStatusKind`、`RecoveryStatusItem`、`RecoveryStatusSnapshot`、`RecoveryStatusApi`、`createRecoveryStatusApi` |

`core/domain/recovery.ts` 拥有以上 fact/observation/capability truth/classification与 pure classifier。保持同步、无 I/O、无 Clock、无 repository、无 Host/Provider/Effect；existing closed reader、freeze/copy、18-code priority、digest/preimage 与 error mapping逐字段不变。

`core/application/recovery-status.ts` 拥有status projection/API。控制顺序、Abort、method capture、source/capability error映射、bounded items、status聚合、truncated、`checkedAtMs`和`stateDigest`行为不变。`checkedAtMs`继续不进入state digest。

`core/ports/recovery-status.ts` 只拥有上表window/source与clock semantic shape。原 `HostCapabilityRequest` 四字段由Domain的 Session-owned `RecoveryCapabilityRequestV1 {id,minMajor,minMinor,required}` 表达；Clock Port保留 `{wallTimeMs,monotonicMs,clockFingerprint}` 与同步 `now()`，但不 import/re-export Host Contract。Testing composition只做同形投影，不新增判断、缓存或第二 truth owner。这是internal nominal Port topology change；runtime object shape、schema/digest/public/API不变。

`inspect` exact schedule与failure precedence冻结为：

| Fence | 后继调用数 |
|---|---|
| request shape/scope/itemLimit/signal invalid，或pre-abort | source/capability/clock/classifier=`0/0/0/0` |
| `readWindow` reject/abort | capability/clock/classifier=`0/0/0`，沿既有cancel/Port error映射 |
| post-read abort或window envelope/scope relation/count/order/window digest invalid | capability/clock/classifier=`0/0/0`，保持既有`RECOVERY_EVIDENCE_CORRUPT`或scope错误；这里不提前closed-decode nested observation/ref |
| `inspectRequired` reject/abort | clock/classifier=`0/0`，沿既有cancel/Port error映射 |
| post-capability abort或truth/request-order/digest invalid | clock/classifier=`0/0`，保持`RECOVERY_EVIDENCE_CORRUPT` |
| `clock.now` throw/invalid或post-clock abort | classifier=`0`，保持`CLOCK_UNSAFE`/`HOST_RESPONSE_INVALID`/cancel precedence |
| source/capability/Clock验证通过 | 逐observation执行`projectTruth → classify`；nested operation/attempt/session/event ref与observation digest在该次classifier内closed-decode，失败发生在source/capability/Clock之后，停止后续classification与最终聚合；此前已完成的classifier调用不回滚 |
| 全部observation分类通过 | 才聚合status、truncated与state digest |

### 4.2 唯一 ref decoder

Ref owner逐kind冻结：`operation → validateOperationRef`、`attempt → validateAttemptRef`、`session → kernel/core decodeExactRefV1`、`event-stream → session/core/domain/event.ts#decodeCanonicalEventRefV1`。前三者保持既有不允许`/`的grammar，Event owner保持已验收且允许`/`的grammar；所有invalid verdict在classifier copy内映`RECOVERY_EVIDENCE_CORRUPT`，status scope invalid映既有`RECOVERY_STATUS_INVALID`。每个成功结果必须fresh-copy并freeze，不保留caller identity。新增含`/`的 valid event-stream observation回归，同时锁定digest、调用次数与其他kind slash negative；不得保留局部`ID` regex或复制任何decoder。

### 4.3 Index 与 owner

`session/core/index.ts` 必须显式named-export上表全部surface且仅新增这些Recovery names；value exports只有`createRecoveryClassifier`与`createRecoveryStatusApi`，不使用`export *`，不导出Host type、adapter/testing factory。Core内部直接import叶子文件，不反向import index。完成后 Recovery Domain/Application/semantic Ports各一owner，Host capability/Clock只有testing/composition projection，production duplicate decoder与多节点SCC为0。

## 5. Contract

### CTR-ITEM-04-123

- **Surface：** source-internal Recovery Domain、Application与semantic Ports迁入Session core；`HostCapabilityRequest/ClockPort` internal nominal owner改为`RecoveryCapabilityRequestV1/RecoveryStatusClockPort`，当前consumer同刀迁移；旧三个flat specifier删除无shim；runtime shape与package public/API Report不变。
- **输入 / 输出：** schema-1 observation/window/truth/classification/status字段、closed unions、18 reason codes、digest/preimage、bounded items与error逐字段不变。
- **稳定错误：** 沿用`RECOVERY_STATUS_INVALID`、`RECOVERY_STATUS_CANCELLED`、`SESSION_NOT_FOUND`、`RECOVERY_CAPABILITY_MISSING`、`RECOVERY_EVIDENCE_CORRUPT`、`CLOCK_UNSAFE`与`HOST_RESPONSE_INVALID`及其现有safe context、retry/recovery分类；raw cause不外泄。
- **依赖：** Session core不 import/re-export Host Contract；capability request和Clock reading保持现有结构兼容，由composition显式投影。
- **Ref：** operation/attempt/session/event-stream逐kind使用上节唯一owner；event-stream接受既有`/` grammar，其他kind不拓宽。
- **行为：** classifier writes/Host/effects=`0`；status严格执行上表validation/Abort/error precedence；无 resume/retry/reconcile/cleanup/GC/auto-dispatch。
- **Mock / 消费方：** production/package consumer=`0`；testing/composition consumer=`2`；direct import tests=`4`加topology=`1`；clean consumer只作package/public非回归。Memory不声明native durability/security。
- **版本：** topology revision `1`；recovery schema/wire/digest/public/API/runtime capability版本不变。

## 6. 行为与边界

### BEH-ITEM-04-044

相同 Recovery window、capability truth、Clock reading、Abort/fault schedule与scope，在迁移前后必须产生逐字段相同 classification/status/error/call order/count与逐字节相同 digest；`checkedAtMs`仍不进state digest。Runtime/Session scope、foreign/absent Session、source/capability degraded、terminal-local、reconciliation、cleanup-pending、itemLimit、descriptor、fresh/frozen、concurrency与cancel保持。含`/`的合法event-stream ref必须通过唯一Event decoder；其他invalid仍 fail closed。旧三source/specifier、Host reverse type edge、局部ref grammar、重复owner和production多节点SCC为0。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-04/recovery-classifier.test.ts \
  packages/sdk/test/item-04/recovery-status.test.ts \
  packages/sdk/test/item-04/recovery-status-p0-api.test.ts \
  packages/sdk/test/item-04/memory-parity.test.ts \
  packages/sdk/test/item-04/session-core-boundary.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04 --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

Scoped allowlist分两阶段做exact set检查。设计checkpoint后implementation writer候选的worktree diff必须恰好是14个production/testing path；候选通过实现review后不先commit，coordinator再同步实际状态owner，最终accepted checkpoint前的worktree diff必须恰好是14个implementation path加5个状态文档。`contract.md`/`behavior.md`已在设计checkpoint冻结，验收时无事实变化就不重复改；`GOAL.md`、roadmap与Item状态不交给implementation writer：

```bash
PROLOGUE_WO027_SCOPE=writer node - <<'NODE'
const { execFileSync } = require("node:child_process");
const actual = new Set([
  ...execFileSync("git", ["diff", "--name-only", "--relative"], { encoding: "utf8" }).trim().split("\n"),
  ...execFileSync("git", ["diff", "--cached", "--name-only", "--relative"], { encoding: "utf8" }).trim().split("\n"),
  ...execFileSync("git", ["ls-files", "--others", "--exclude-standard"], { encoding: "utf8" }).trim().split("\n"),
].filter(Boolean));
const writer = [
  "packages/sdk/src/session/application/recovery-classifier.ts",
  "packages/sdk/src/session/application/recovery-status.ts",
  "packages/sdk/src/session/ports/recovery-status-source.ts",
  "packages/sdk/src/session/core/domain/recovery.ts",
  "packages/sdk/src/session/core/application/recovery-status.ts",
  "packages/sdk/src/session/core/ports/recovery-status.ts",
  "packages/sdk/src/session/core/index.ts",
  "packages/sdk/src/testing/session-operation-resource.ts",
  "packages/sdk/src/testing/item-04-memory/coordinator.ts",
  "packages/sdk/test/item-04/recovery-classifier.test.ts",
  "packages/sdk/test/item-04/recovery-status.test.ts",
  "packages/sdk/test/item-04/recovery-status-p0-api.test.ts",
  "packages/sdk/test/item-04/memory-parity.test.ts",
  "packages/sdk/test/item-04/session-core-boundary.test.ts",
];
const coordinatorStatus = [
  "docs/items/ITEM-04-session-operation-resource/README.md",
  "docs/items/ITEM-04-session-operation-resource/plan.md",
  "docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-027.md",
  "GOAL.md",
  "docs/items/ITEM-01-repository-governance/roadmap.md",
];
const scope = process.env.PROLOGUE_WO027_SCOPE;
const expected = new Set(scope === "writer" ? writer : scope === "integration" ? [...writer, ...coordinatorStatus] : []);
if (!expected.size) throw new Error("PROLOGUE_WO027_SCOPE must be writer or integration");
const unexpected = [...actual].filter((path) => !expected.has(path));
const missing = [...expected].filter((path) => !actual.has(path));
if (unexpected.length || missing.length) {
  throw new Error(`WO-ITEM-04-027 scope=${scope} unexpected=[${unexpected}] missing=[${missing}]`);
}
NODE
```

Coordinator同步WO/README/roadmap以及确有current-status文本的plan/GOAL后，运行同一段命令时把首行改为`PROLOGUE_WO027_SCOPE=integration node - <<'NODE'`；writer与integration两个阶段都必须`unexpected=[]`且`missing=[]`。最终一次accepted checkpoint包含实现、测试与同步状态，符合仓库checkpoint顺序。

API digest必须保持`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`。RC/clean gate固定为：

```bash
PROLOGUE_WO027_RC_ROOT="$(realpath "$(mktemp -d "${TMPDIR:-/tmp}/prologue-item04-027.XXXXXX")")"
PROLOGUE_WO027_RC_OUTPUT="$(node scripts/build-sdk-rc.mjs \
  --scratch "$PROLOGUE_WO027_RC_ROOT" \
  --build-id item-04-recovery-core)"
PROLOGUE_WO027_RC_LOCATOR="$(node -e \
  'process.stdout.write(JSON.parse(process.argv[1]).rcCandidateLocatorRef)' \
  "$PROLOGUE_WO027_RC_OUTPUT")"
node scripts/test-clean-consumer.mjs \
  --candidate-root "$PROLOGUE_WO027_RC_ROOT" \
  --candidate-build-id item-04-recovery-core \
  --candidate-locator-ref "$PROLOGUE_WO027_RC_LOCATOR"
node -e 'const fs=require("node:fs"); const p=process.argv[1]; fs.rmSync(p,{recursive:true}); try { fs.lstatSync(p); process.exit(1); } catch (e) { if (e?.code!=="ENOENT") throw e; }' \
  "$PROLOGUE_WO027_RC_ROOT"
unset PROLOGUE_WO027_RC_ROOT PROLOGUE_WO027_RC_OUTPUT PROLOGUE_WO027_RC_LOCATOR
```

Builder JSON必须`status="verified"`，clean consumer保持21个public specifier与implemented/unavailable投影。该 smoke只做package/public非回归，不消费Recovery core，也不冒充native recovery、Runtime facade或真实重启恢复完成。

Definition of Done：focused、ITEM-04 full、strict、architecture、write-owner、API、docs/diff、exact allowlist、RC与clean consumer通过；两个testing/composition consumer、四份direct import tests和一份topology test全部换向；三个旧source/specifier、core→Host reverse edge、局部Event/general ref decoder、重复owner与SCC为0；fresh A级implementation review Blocker/P1=`0/0`。

Pre-implementation baseline：上述五份focused文件=`5 files / 1238 tests`（Recovery classifier 134、status 100、P0 type 8、Memory parity 945、topology 51），Type Errors=`0`。

## 8. 失败与恢复

除已冻结的internal nominal Port owner/name与event-stream slash纠偏外，若实现需要改变Port runtime shape、observation/status schema、reason code、digest/preimage、control/error order、Host capability/Clock语义、public/API/runtime maturity，或发现native recovery window是必要前置，立即提交精确 blocker并停止。不得用shim、dual path、scanner exemption、第二decoder/owner、unsafe cast或testing Memory冒充production恢复证据。

## 9. 开工顺序

先冻结三旧source、两个testing/composition consumer、四份direct tests+一份topology test、API与行为基线；再建立Recovery Domain和semantic Ports，迁Application，更新testing projection与explicit index；补Event `/` regression并删除旧source；最后运行分层验收、fresh review、状态同步与精确local checkpoint。

## 10. 设计验收记录

2026-08-26 revision 2完成fresh A级设计复核，最终Blocker/P1/P2=`0/0/0`。复核确认CTR-007 exact type block、三层type owner、四类ref decoder、validation/Abort/error precedence、009/010/014-A依赖事实、consumer成熟度、writer exact14/integration exact19、RC/clean argv与checkpoint顺序均闭合。Baseline focused=`5 files / 1238 tests`；strict、architecture、write-owner、API baseline、docs与diff通过。可以直接实现。

## 11. 实现验收记录

2026-08-26 已完成实现并accepted。Recovery fact/observation/capability truth与pure classifier进入`core/domain/recovery.ts`，status orchestration进入`core/application/recovery-status.ts`，window/source/capability/clock semantic Port进入`core/ports/recovery-status.ts`；两个testing/composition consumer和四份direct import tests完成换向，topology test同步收口。三条旧flat source删除无shim。

Operation/Attempt/Session/Event四类ref分别委托既定owner，成功值fresh/frozen；含`/`的Event stream正例通过，其他kind slash继续fail closed。Domain→Port、core→Host、旧specifier、局部ref grammar、重复owner、production/package consumer与多节点SCC均为0。Internal capability/Clock nominal owner按CTR-123变化，runtime shape、schema、wire、digest、18 reason codes、errors、control/Abort precedence、public/API与capability availability不变。

验证：focused=`5 files / 1238 tests`；ITEM-04 full=`105 files / 2676 tests`；strict TypeScript、architecture、write-owner、docs、diff、writer exact14/integration exact19均通过。API baseline/candidate均为`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`。RC builder=`verified`，locator=`sha256:474d737eb70975adba59d5be161ec29bc9a4c887c3dace59c7423be53044fc62`；clean-installed consumer 21个specifier全部通过且scratch清理。

Fresh A级implementation review最终Blocker/P1/P2=`0/0/2`。两项P2仅建议未来补充status完整timeline/stateDigest排除性与Recovery-specific私有parser hostile mutant；review明确它们不是当前实现缺陷，不阻塞accepted。Recovery仍无production/package consumer，不声称native recovery、Runtime/public activation或真实重启恢复完成。
