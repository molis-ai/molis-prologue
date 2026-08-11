# WO-ITEM-01-004-A API Report governance test source-conformance amendment

> Revision 2 supersedes revision 1 after implementation review. This remains a post-acceptance, test-only amendment: it closes the child-runner protocol and parent recovery boundary without changing production API Report behavior.

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-004-A` |
| Design anchor / revision | `api-report-test-static-loader-conformance-v2` / `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `governance` / `M1` |
| 已完成前置 | accepted `WO-ITEM-01-003` revision 5 与 `WO-ITEM-01-004` revision 3 |
| 后继执行门 | `WO-ITEM-01-005` revision 2；本 WO accepted 前保持 `ready/blocked` |
| Contract / Behavior | `CTR-ITEM-01-002`、`CTR-ITEM-01-013` / `BEH-ITEM-01-008/020`；均不修订 |

## 1. 功能与目标

accepted WO-004 test 原有两条 dependency-position nonliteral dynamic import，必须改为 test-owned static-literal child runner；当前 implementation candidate 已完成这个基本迁移，但 review 发现 harness 仍未闭合：

1. `runProbedScenario` 只有拿到 valid envelope 才能从 projection 得知 product roots；child timeout、signal、nonzero、stderr、malformed/oversized envelope 时，parent 无法可靠回收已创建的 OS-temp roots。
2. `cleanupProbedProductRoots` 吞掉 `rm` 失败，也没有用 `lstat=ENOENT` 证明 absent；cleanup unknown 因而可能被先前 success 覆盖。
3. raw stdin 的 malformed/missing/extra/out-of-enum/oversized matrix，以及 timeout/signal/nonzero/malformed-envelope transport matrix，没有 closed、bounded、redacted oracle；Node 原生 stack、绝对路径或 child output 可能进入失败面。
4. `transitive-signature.parameters.variant` 虽被 validator 接受，执行却总在同一 child 同时生成 string/number 两份结果；参数不控制行为，也没有证明两个 shape 来自 fresh child graph。
5. parent 没有独立于 success projection 的 recovery owner；SIGKILL 路径仍依赖 tmpdir before/after 差集，普通 runner failure 则没有同等回收能力。

本 revision 的用户结果是：`api-report.test.ts` 仍保留原 18 个业务 CASE 和全部 API Report oracle，同时每一次 test-owned child 调用都有 closed input/output framing、稳定脱敏 harness error，以及不依赖 child success 的严格资源回收。任一 product root、alias 或 sandbox 无法证明 absent，整个 scenario 必须失败。

## 2. 必要背景与系统边界

### 2.1 唯一实现结果

只修改：

```text
packages/sdk/test/governance/api-report.test.ts
```

在该文件内完成：

- 固定的 `PROBED_RUNNER_SOURCE` static-literal child module；
- closed descriptor / envelope / harness-error protocol；
- test-owned bounded recovery journal 与 per-sandbox recovery token；
- parent 对所有 child 结局统一执行的 strict cleanup；
- raw protocol、transport failure、cleanup failure 与 fresh transitive variant oracle；
- 原 18 CASE、原 mutation/fault/crash/restart/CLI oracle的等价保留。

### 2.2 明确非目标

- 不改 `scripts/generate-api-report.mjs`、`scripts/check-api-compat.mjs`、API baseline、两份 API fixture、entrypoint emitter、package source或 public Contract。
- 不改 architecture scanner、rule、fixture、production roots、test-path policy或 error mapping；不加 test/path/type-only exemption。
- 不改 WO-005 的四份 implementation candidate；本 WO只解除其 source-conformance execution fence，不验收 package-integrity 业务。
- 不建立普通源码 SHA/preimage 开工门，不做全仓 zero-drift/snapshot，不生成 evidence/artifact/result/SHA manifest，不绑定模型或 Runtime 名称。
- 不新增 repo-local runner、scratch、journal或 cache；所有 materialized source、journal和 sandbox均位于本次 test-owned OS temp root，settle时删除并证明 absent。

### 2.3 输入、依赖与输出

- **只读业务输入：** current accepted `generate-api-report.mjs`、`check-api-compat.mjs`、`generate-entrypoints.mjs`、schema-2 baseline、FX-003/004与 planner/package/source binding；它们继续决定18个业务CASE的expected，不由runner重建。
- **只读治理输入：** current `check-architecture.mjs`、architecture test/fixture，以及 WO-005 四文件candidate；它们只用于source/regression direct gates。
- **实现输入：** current `api-report.test.ts` implementation candidate和本revision的closed protocol/recovery设计；不以普通source SHA或历史preimage决定能否开工。
- **唯一repository输出：** amended `api-report.test.ts`。Runner、probe、journal、token与mutant source全是一次性OS-temp测试资源。
- **消费者：** WO-004 regression gate、WO-003 architecture gate、WO-005 execution fence与后续CI；不新增Runtime consumer或public Mock。Test double只有本文件物化的forwarding FS probe与fixed runner mutants。

## 3. 架构位置与调用链

```text
tracked api-report.test.ts
→ materialize fresh prologue-report-probe-* sandbox
   → fixed runner/probe/instrumented generator/compat sources
   → unique recovery token + empty bounded recovery journal
→ parent captures closed descriptor bytes
→ fresh direct process.execPath child
   → six static-literal imports
   → fatal UTF-8 + exact canonical descriptor validation before product FS
   → probe records every issued root/alias before returning it to product code
   → execute exactly one named scenario
   → one canonical passed/failed envelope; stderr always empty
→ parent classifies process/framing result without surfacing raw child data
→ parent reads journal + token-owned discovery set on every child outcome
→ aliases, product roots and sandbox each rm + lstat ENOENT
→ cleanup known: return projection or stable harness error
→ cleanup unknown: PROBE_RECOVERY_CLEANUP_FAILED overrides every prior result
```

Production generator/compat仍拥有 API Report 与 compatibility 语义；architecture scanner仍拥有 tracked-source dependency gate；test runner只拥有验收编排。Recovery journal不是 product receipt、sidecar或恢复协议，不进入仓库，也不能被 production 读取。

## 4. 技术逻辑

### 4.1 Static-literal source invariant

`api-report.test.ts` 必须删除 query nonce、path-computed import与全部 actual `ImportKeyword` call。Normal production imports继续是 tracked static literals。

`PROBED_RUNNER_SOURCE` 必须是 test source 中恰好一份 no-substitution literal。其 dependency declarations恰为：

```js
import assert from "node:assert/strict";
import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import * as probe from "./fs-probe.mjs";
import * as generator from "./generate-api-report.mjs";
```

runner、probe、instrumented generator与instrumented compat每次 spawn 前都由 installed TypeScript `5.9.3` 做 AST preflight：parse diagnostics 为零；dependency position全是literal；dynamic import与`require`均为零；runner import set与上面六条 exact 相等。禁止 `vi.importActual`、`createRequire`、`eval`、`new Function`、`vm`、Worker、custom loader、data URL、query/hash cache busting或 scanner-ignore。

instrumented generator/compat 的 FS replacement固定为：

```js
import * as fs from "./fs-probe.mjs";
```

### 4.2 Closed descriptor 与 envelope

stdin上限为 `65_536` bytes。runner必须先 bounded read，再用 fatal UTF-8 decoder解析；只接受 exact一个 canonical JSON object加一个 LF，不能接受空输入、额外行、BOM、CR、NUL、trailing bytes或非canonical key order。

```ts
type ProbedScenario = Readonly<{
  schemaVersion: 2;
  scenarioId:
    | "module-import" | "current-root-pause" | "synthetic-declaration"
    | "member-signature" | "transitive-signature" | "bounds"
    | "concurrent-current" | "abort-stage" | "cleanup-failure"
    | "fs-failure" | "root-rejection" | "root-swap"
    | "restart-after-crash";
  parameters: Readonly<Record<string, string | number>>;
}>;

type PassedEnvelope = Readonly<{
  schemaVersion: 2;
  scenarioId: ProbedScenario["scenarioId"];
  status: "passed";
  projection: Readonly<Record<string, unknown>>;
}>;

type FailedEnvelope = Readonly<{
  schemaVersion: 2;
  status: "failed";
  code: "PROBE_DESCRIPTOR_INVALID" | "PROBE_DESCRIPTOR_TOO_LARGE" | "PROBE_SCENARIO_FAILED";
  causeRef: "stdin" | "scenario";
  retryable: false;
}>;
```

Runner main必须用一个 top-level catch关闭所有异常。descriptor invalid/too-large时只写 canonical `FailedEnvelope + LF` 到 stdout、stderr empty、exit `2`；unexpected scenario failure使用 `PROBE_SCENARIO_FAILED/scenario`、stderr empty、exit `3`。不得输出原生 error message、stack、absolute path、descriptor正文、source、environment或 child stdout/stderr片段。

Parent正常 scenario只接受 exit `0`、stderr empty、单个 canonical `PassedEnvelope + LF`，且总输出不超过 `65_536` bytes。Parent自己的 test-only `ProbedHarnessError` closed set为：

```ts
type ProbedHarnessErrorCode =
  | "PROBE_RUNNER_TIMEOUT" | "PROBE_RUNNER_SIGNAL" | "PROBE_RUNNER_EXIT"
  | "PROBE_RUNNER_STDERR" | "PROBE_ENVELOPE_TOO_LARGE" | "PROBE_ENVELOPE_INVALID"
  | "PROBE_RECOVERY_CLEANUP_FAILED";
```

它的 `name/message` 只由code构造，enumerable keys恰为`code,retryable,causeRef`，`retryable=false`，`causeRef`只能是`process|stdout|stderr|envelope|cleanup`；`stack`必须 absent或 exact `<name>: <code>`，不能保留native stack。Parent分类不得拼接 `result.error.message`、signal name、status、argv、cwd、stdout/stderr或path。

Process/framing分类顺序固定为：spawn timeout → stdout/maxBuffer overflow → signal → other spawn error/nonzero → nonempty stderr → envelope size/framing/schema。Outer recovery在分类后统一执行，任一cleanup unknown最终都覆盖为`PROBE_RECOVERY_CLEANUP_FAILED/cleanup`。

Exact causeRef映射为：timeout/signal/spawn error/nonzero→`process`，overflow→`stdout`，nonempty stderr→`stderr`，framing/schema→`envelope`，recovery unknown→`cleanup`。

### 4.3 Scenario exact parameters 与 projection责任

`Record` 不授予开放输入。每个 scenario在任何 probe configure、product call或filesystem mutation前验证 exact own data keys、primitive type与enum：

| scenarioId | exact parameters | 保留的业务 oracle |
|---|---|---|
| `module-import` | `{}` | generator export set/descriptors exact；import零FS |
| `current-root-pause` | `{}` | dual tmp roots、API root empty、entrypoints emitted、report digest、ordinary product cleanup |
| `synthetic-declaration` | `variant=original|implementation-only|ambient|ambient-lib-ref|ambient-path-ref` | phase A/B bytes、runtime-only neutrality、三个ambient reject |
| `member-signature` | `{}` | exact 7 member kind rows与literal signatures |
| `transitive-signature` | `variant=string|number` | **只**生成该variant的一份report projection |
| `bounds` | `{}` | declaration/source/member/signature exact与+1 boundaries |
| `concurrent-current` | `{}` | two reports equal/nonalias/frozen；四根互异且ordinary cleanup完成 |
| `abort-stage` | `stage=<11 stages>,code=API_REPORT_CANCELLED|API_REPORT_TIMEOUT` | stage命中、stable code、0/1/2 roots、product cleanup |
| `cleanup-failure` | `prefix=prologue-api-|prologue-entrypoints-` | product cleanup failure覆盖success为`API_REPORT_CLEANUP_FAILED`；parent随后严格回收 |
| `fs-failure` | §4.3 closed tuple | exact causeRef/root count/fault once/parent回收 |
| `root-rejection` | `variant=same|same-identity|nested|wrong-prefix|symlink|special|repo-local` | exact product error、root/alias set与parent回收 |
| `root-swap` | `{}` | `API_REPORT_CLEANUP_FAILED`、无report、parent回收 |
| `restart-after-crash` | `crashAfter=1|2` | new pair、零old-root访问、report digest、new roots cleanup |

11 stages仍为`pre-root/between-roots/pre-read/pre-emitter/mid-emission/post-emit/pre-phase-a/phase-a-start/phase-a-end/phase-b/pre-report`。

`fs-failure`只接受以下 tuple：`mkdtemp/api→0 roots`、`mkdtemp/entrypoint→1`、`lstat|realpath/api→1`、`lstat|realpath/entrypoint→2`；其他组合是 descriptor invalid。

每个 projection必须是 exact-key closed record并由parent逐字段对literal expected断言；boolean `ok`或仅`status=passed`不能代替业务 oracle。Transcript只能携带当前 test断言需要的 operation/path class/root/alias/fault，不进入 error或handoff。

### 4.4 Transitive variant必须控制fresh execution

`transitive-signature` 不得在一次execute中同时计算string与number。精确行为是：

- `variant=string`只调用`complexSource("string")`并返回`{variant:"string",members:[...]}`；
- `variant=number`只调用`complexSource("number")`并返回`{variant:"number",members:[...]}`；
- projection不允许`stringMembers/numberMembers`双字段或未使用的variant；
- CASE-005必须通过两次`runProbedScenario`取得两份结果；每次创建不同sandbox、不同recovery token、不同child process和module graph；
- 两份projection分别与`expectedPublicBoxSignature("string"|"number")` exact比较，再断言二者不同；transitive-walk mutant也必须在fresh child中被原literal oracle杀死。

### 4.5 Test-owned recovery journal 与 token discovery

每个sandbox在spawn前生成一个只含lowercase hex的unique recovery token，并创建empty journal。Probe对 production `mkdtemp(prefix)` 的转发使用 `prefix + token + "-"`；生成的basename仍满足 product的`prologue-api-*` / `prologue-entrypoints-*` Contract，但parent可在任意child结局后只识别本sandbox拥有的path。

Journal是 canonical JSON Lines，最大 `131_072` bytes、最多 `128` records。每行 exact schema：

```ts
type RecoveryRecord = Readonly<{
  schemaVersion: 1;
  sequence: number;
  kind: "root" | "alias";
  path: string;
  pathClass: "tmp-direct" | "root-descendant" | "sandbox-descendant";
  dev: string;
  ino: string;
}>;
```

Root在underlying `mkdtemp`成功后、结果返回product code前，以sync append + file fsync写journal；任何probe crash/fault/pause必须发生在该记录之后。Alias在rename/mkdir/symlink/special-file创建后、alias path返回或继续执行前同样记录，且所有test-created alias basename都必须携带同一token。`dev/ino`使用decimal string避免unsafe integer。Journal不记录source/body/secret/errno/stack。

为关闭“创建成功但进程在journal fsync前被外部终止”的跨syscall窗口，parent同时执行token-owned bounded discovery：

- spawn前记录canonical tmp identity并断言不存在本token的direct child；
- settle后只枚举canonical tmp direct children中 exact `prologue-api-<token>-*`、`prologue-entrypoints-<token>-*`与test alias prefix；
- sandbox内只接受exact token alias path；root descendant由已发现root覆盖；
- discovered rows与journal rows取union；超过bounds、journal malformed、path越界或unexpected class一律记为recovery failure，但仍best-effort清理所有已验证token-owned path。

Parent cleanup对**所有**结局执行，包括success、product error、raw descriptor failure、timeout、signal、nonzero、stderr、malformed/oversized envelope、SIGKILL、source mutant和assertion failure：

1. 保存待返回的projection或stable harness error，但不立即return/throw。
2. 读取并验证journal；合并token discovery；aliases先于roots，roots按issuance倒序，path去重。
3. 对每个owned path调用真实`rm({recursive:true,force:true})`；不得`.catch(() => undefined)`。即使一个失败，也继续尝试其余path。
4. 每次rm后都调用`lstat`；只有`ENOENT`算absent，存在或其他error都记为failure。
5. 删除sandbox并同样要求`lstat=ENOENT`。
6. 任一journal/path/rm/absence未知，抛`PROBE_RECOVERY_CLEANUP_FAILED`并覆盖之前的passed projection、product error或transport error。

Parent cleanup helper必须有两个test-owned fault oracle：ordinary passed scenario后注入一次rm reject，以及rm后注入一次non-ENOENT lstat；两者都必须把本来成功的scenario变为closed cleanup failure，随后用真实helper完成最终回收，不能给suite留下root。

所有child入口——`runProbedScenario`、raw descriptor probe、instrumented CLI、transport mutant、direct SIGKILL/restart——必须走同一recovery owner；不得继续维护projection-only cleanup或独立tmpdir差集cleanup。

### 4.6 Closed failure matrix

| Matrix | Trigger | Exact parent-visible result | Recovery / redaction oracle |
|---|---|---|---|
| raw stdin | empty、malformed JSON、missing key/parameter、extra key/parameter、wrong type、out-of-enum、noncanonical、BOM/CR/NUL | child exit2 + exact failed envelope；standard scenario wrapper归一为`PROBE_RUNNER_EXIT` | product FS transcript empty；stderr empty；secret/repo/sandbox path不可检索 |
| raw stdin bound | closed descriptor在`≤65_536`内；`65_537`或继续stream | bounded input进入semantic validator；oversize为`PROBE_DESCRIPTOR_TOO_LARGE/stdin` | bounded completion；零product root；无raw input回显 |
| timeout | fixed runner transport mutant在两根签发并journal后pause；parent短timeout | `PROBE_RUNNER_TIMEOUT/process` | journal/token union回收两根并逐一ENOENT |
| signal | fixed mutant在同一pause点自发signal | `PROBE_RUNNER_SIGNAL/process` | 同上；不暴露signal/native stack |
| nonzero | fixed mutant在同一pause点输出secret/path后nonzero | `PROBE_RUNNER_EXIT/process` | raw output不进入error；两根absent |
| stderr | fixed mutant写bounded secret/path stderr | `PROBE_RUNNER_STDERR/stderr` | stderr内容不可检索；两根absent |
| envelope framing | malformed JSON、extra LF/byte、wrong schema/key/status/scenario、oversized stdout | `PROBE_ENVELOPE_INVALID`或`PROBE_ENVELOPE_TOO_LARGE` | raw stdout不可检索；两根absent |
| parent cleanup | rm reject、absence non-ENOENT、journal malformed/bounds | `PROBE_RECOVERY_CLEANUP_FAILED/cleanup` | cleanup failure覆盖success和原failure；其余paths仍尝试 |
| product cleanup | injected generator rm failure | passed scenario projection中的product code=`API_REPORT_CLEANUP_FAILED` | parent independent recovery最终证明root/alias absent |

Transport mutants只允许以fixed exact source replacement命中runner的单一named hook；每个replacement必须AST-clean且保留六条static imports。Mutant因parse/import失败而未到目标pause不算通过。

## 5. Contract

没有真实Contract blocker。

### CTR-ITEM-01-002

- **Surface：** accepted API Report/compat governance test的static-literal child protocol、independent lifecycle oracle与原18-case regression；不新增runtime export、report field、CLI或fixture schema。
- **输入 / 输出：** current accepted API Report producer/compat/planner/baseline + current one-file test candidate → 一份只改test harness的`api-report.test.ts`；public report/compat bytes与业务expected不变。
- **稳定错误：** production仍使用既有`API_*`稳定错误；test harness另用§4.2 closed `PROBE_*` code，raw child error/stack/path不得逃逸，recovery unknown固定覆盖为`PROBE_RECOVERY_CLEANUP_FAILED`。
- **Mock / 消费方：** test-owned forwarding FS probe、fixed runner/transport/source mutants；消费者为WO-004 regression、WO-003 architecture gate、WO-005 execution fence与后续CI。
- **版本：** production仍为`api-surface-compat-v3`、report/compat schema `2`；本revision只把test-local descriptor/envelope升为`2`、recovery journal定为`1`。

### CTR-ITEM-01-013

- **Surface：** fixed production-root dependency-position source conformance；governance test、embedded runner、type-only与test path无例外。
- **输入 / 输出：** amended tracked test + materialized runner/probe/generator/compat source → TypeScript `5.9.3` AST中所有dependency positions literal，tracked/runner actual dynamic import与require均为0。
- **稳定错误：** production scanner仍以`ARCHITECTURE_DEPENDENCY_UNRESOLVED`拒绝nonliteral dependency；本 WO不得捕获、重命名、降级、ignore或新增path exemption。
- **Mock / 消费方：** §7.3 independent AST oracle；consumer为accepted architecture text/JSON/focused/strict direct gates。
- **版本：** scanner design anchor `architecture-scanner-v2`、fixture schema `2`、report schema `1`与rule-set均不变。

核对依据：

- `CTR-ITEM-01-002` / `BEH-ITEM-01-008` 已要求production普通settle两根删除并证明absent、cleanup unknown覆盖原结果、crash restart只签发new pair；本 revision只让test harness能在child不可用时独立验证和回收，不改变production error、scratch owner或restart语义。
- `CTR-ITEM-01-013` / `BEH-ITEM-01-020` 已要求governance test的dependency position同样literal且无test-path exemption；static runner正是现有Contract允许的test-owned child module。
- Recovery journal和token只属于test sandbox，不是public wire、product receipt、durable恢复状态或第二identity owner。因此无需修改Contract、Behavior、plan或production source。

Harness descriptor/envelope schema `2` 与 recovery journal schema `1` 都是test-local版本；它们的消费者只有本文件parent oracle。Public API Report/compat schema仍为`2`，production design anchor仍为`api-surface-compat-v3`。

如果实现必须改production/Contract、放宽scanner、增加第二repository文件或让journal成为product输入，立即停止并把本 WO转`blocked`；当前设计本身仍为`ready/ready`。

## 6. 行为与边界

### 6.1 Immutable implementation allowlist

| Path | 操作 | owner |
|---|---|---|
| `packages/sdk/test/governance/api-report.test.ts` | modify | ITEM-01 / this WO |

最终implementation change必须恰好这一份文件；OS-temp materialization不是repository output。

### 6.2 Denylist

禁止本 WO 修改或创建：

- `scripts/check-architecture.mjs`、`packages/sdk/test/governance/architecture.test.ts`、`packages/sdk/test/fixtures/item-01/illegal-imports.v2.json`；
- `scripts/generate-api-report.mjs`、`scripts/check-api-compat.mjs`、`scripts/generate-entrypoints.mjs`、两份 API fixture与tracked API baseline；
- WO-005 四文件：`scripts/check-package-integrity.mjs`、`package-integrity.test.ts`、`contaminated-package-v2.bundle.json`、`package-integrity-policy.v1.json`；
- 其他test、全部production source、其他Item、package/workspace/config/lock、`node_modules/**`、workflow；
- repo-local runner/journal/scratch/cache、snapshot、SHA/evidence/artifact/result manifest。

禁止package-manager wrapper、install/update/sync、network、stage/commit或回滚共享dirty tree。

## 7. 验收

Top-level test title必须仍恰好 `CASE-001`～`CASE-018`，顺序、数量和原职责不变；不新增第19个top-level case。新增harness matrix放入最相关的既有CASE：

- CASE-005：string与number各一份fresh sandbox/child/exact projection；transitive mutant仍被杀死。
- CASE-012：raw stdin closed matrix、failed envelope、parent harness error descriptor/stack/redaction。
- CASE-016：原22个abort code×stage、10 fence mutants、product cleanup precedence；增加parent cleanup覆盖success的两个fault oracle。
- CASE-017：allocator/fault/path/swap/SIGKILL/restart全部改走journal+token recovery；timeout/signal/nonzero/stderr/malformed/oversized-envelope transport mutants在root创建后被parent回收。
- CASE-018：原generator/compat valid/invalid argv和compat pre-FS mutant不变；每个instrumented CLI child无论exit如何都走同一recovery owner。

其余 CASE-001～004/006～015 的schema-2 report、FX-003 6/6、FX-004 10/10、baseline、bounds、classification、concurrency与no-write business oracle不得删减或用runner `status`替代。

### 7.1 Acceptance cases

| Acceptance | 必须通过的独立证据 |
|---|---|
| `API-AMEND-R2-001` | tracked test与materialized四source AST-clean；runner exact六imports；dynamic import/require均0；18 titles exact |
| `API-AMEND-R2-002` | 13 scenario exact descriptor/projection；missing/extra/type/enum在任何product FS前失败 |
| `API-AMEND-R2-003` | raw stdin matrix exact failed envelope；stdout/stderr/error/stack不含secret、repo path、sandbox path或native message |
| `API-AMEND-R2-004` | timeout/signal/nonzero/stderr/malformed/oversized transport mutants各命中目标hook并映射closed parent code |
| `API-AMEND-R2-005` | journal immediate record、token discovery fallback、所有child outcome严格rm+lstat ENOENT；journal/path bounds fail closed |
| `API-AMEND-R2-006` | success后的parent rm reject与false-absence均覆盖success；真实second-pass cleanup不留root |
| `API-AMEND-R2-007` | transitive string/number各fresh child、exact projection、signature变化；mutant被杀 |
| `API-AMEND-R2-008` | 原18/18、10 abort mutants、compat mutant、dual-root/fault/path/swap/crash/restart与CLI oracle通过 |
| `API-AMEND-R2-009` | accepted architecture focused/text/JSON与strict通过；scanner/rule/fixture未改 |
| `API-AMEND-R2-010` | WO-005 preserved candidate focused/strict通过；四文件未被本 WO改动，仍不提前accepted |

### 7.2 Exact direct gates

`cwd=/Users/yijunwang/code/prologue`，环境覆盖`CI=1,NO_COLOR=1`，每条用direct `node`，不经shell/package manager；除`packageIntegrityInvalidCli`外expected exit均为0：

```json
{
  "apiReport": [
    ["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/governance/api-report.test.ts"],
    ["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--noEmitOnError","--forceConsistentCasingInFileNames","--module","NodeNext","--moduleResolution","NodeNext","--target","ES2024","--lib","ES2024","--types","node,vitest","--allowJs","--checkJs","--skipLibCheck","false","scripts/generate-api-report.mjs","scripts/check-api-compat.mjs","packages/sdk/test/governance/api-report.test.ts"],
    ["node","scripts/generate-api-report.mjs","--print-json"],
    ["node","scripts/generate-api-report.mjs","--verify-baseline"],
    ["node","scripts/check-api-compat.mjs","--release-type","patch","--format","json"],
    ["node","scripts/check-api-compat.mjs","--release-type","patch","--format","text"]
  ],
  "architecture": [
    ["node","scripts/check-architecture.mjs","--verify-only"],
    ["node","scripts/check-architecture.mjs","--verify-only","--json"],
    ["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/governance/architecture.test.ts"],
    ["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--noEmitOnError","--forceConsistentCasingInFileNames","--module","NodeNext","--moduleResolution","NodeNext","--target","ES2024","--lib","ES2024","--types","node,vitest","--allowJs","--checkJs","--skipLibCheck","false","scripts/check-architecture.mjs","packages/sdk/test/governance/architecture.test.ts"]
  ],
  "sourceConformance": {
    "argv": ["node","--input-type=module"],
    "stdinRef": "WO-ITEM-01-004-A#7.3",
    "expectedStdout": "{\"cases\":18,\"runnerImports\":6,\"status\":\"API_REPORT_TEST_SOURCE_CONFORMANT_V2\"}\n"
  },
  "preservedWo005": [
    ["node","--input-type=module","--eval","import * as m from './scripts/check-package-integrity.mjs'; if (Object.keys(m).sort().join(',') !== 'IntegrityError,inspectPackage') process.exit(1)"],
    ["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/governance/package-integrity.test.ts"],
    ["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--module","NodeNext","--moduleResolution","NodeNext","--target","ES2024","--lib","ES2024","--types","node,vitest","--allowJs","--checkJs","--skipLibCheck","false","scripts/check-package-integrity.mjs","packages/sdk/test/governance/package-integrity.test.ts"]
  ],
  "packageIntegrityInvalidCli": {
    "argv": ["node","scripts/check-package-integrity.mjs"],
    "expectedExit": 2,
    "expectedStdout": "",
    "expectedStderr": "SCANNER_UNAVAILABLE\n"
  },
  "docs": [["node","scripts/check-docs.mjs"]]
}
```

### 7.3 Independent tracked-source stdin oracle

下面stdin必须直接传给§7.2的`sourceConformance.argv`；它只读取tracked test，不读取candidate runtime结果。它检查18 titles、runner exact六imports、tracked/runner dynamic loader为0与关键forbidden seam absent：

```js
import { readFileSync } from "node:fs";
import ts from "typescript";

const path = "packages/sdk/test/governance/api-report.test.ts";
const text = readFileSync(path, "utf8");
const literal = (node) => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
const parse = (name, source, kind) => {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.ES2024, true, kind);
  if (file.parseDiagnostics.length !== 0) throw new Error("PARSE_DIAGNOSTIC");
  let dynamic = 0;
  let requires = 0;
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && !literal(node.moduleSpecifier)) throw new Error("NONLITERAL_IMPORT");
    if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && !literal(node.moduleSpecifier)) throw new Error("NONLITERAL_EXPORT");
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) &&
      (node.moduleReference.expression === undefined || !literal(node.moduleReference.expression))) throw new Error("NONLITERAL_IMPORT_EQUALS");
    if (ts.isImportTypeNode(node) && (!ts.isLiteralTypeNode(node.argument) || !literal(node.argument.literal))) throw new Error("NONLITERAL_IMPORT_TYPE");
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) dynamic += 1;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require") requires += 1;
    ts.forEachChild(node, visit);
  };
  visit(file);
  if (dynamic !== 0 || requires !== 0) throw new Error("DYNAMIC_LOADER_FORBIDDEN");
  return file;
};

const tracked = parse(path, text, ts.ScriptKind.TS);
let runnerText;
for (const statement of tracked.statements) {
  if (!ts.isVariableStatement(statement)) continue;
  for (const declaration of statement.declarationList.declarations) {
    if (ts.isIdentifier(declaration.name) && declaration.name.text === "PROBED_RUNNER_SOURCE") {
      if (runnerText !== undefined || declaration.initializer === undefined || !literal(declaration.initializer)) throw new Error("RUNNER_LITERAL_INVALID");
      runnerText = declaration.initializer.text;
    }
  }
}
if (runnerText === undefined) throw new Error("RUNNER_LITERAL_MISSING");
const runner = parse("api-report-test-runner.mjs", runnerText, ts.ScriptKind.JS);
const imports = runner.statements.filter(ts.isImportDeclaration).map((row) => row.moduleSpecifier.text).sort();
const expectedImports = ["./fs-probe.mjs","./generate-api-report.mjs","node:assert/strict","node:fs/promises","node:os","node:path"].sort();
if (JSON.stringify(imports) !== JSON.stringify(expectedImports)) throw new Error("RUNNER_IMPORT_SET_DRIFT");
const cases = [];
const collect = (node) => {
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && ["it","test"].includes(node.expression.text)) {
    const name = node.arguments[0];
    if (name !== undefined && literal(name) && /^CASE-\d{3}\b/.test(name.text)) cases.push(name.text.slice(0, 8));
  }
  ts.forEachChild(node, collect);
};
collect(tracked);
const expectedCases = Array.from({ length: 18 }, (_, index) => `CASE-${String(index + 1).padStart(3, "0")}`);
if (JSON.stringify(cases) !== JSON.stringify(expectedCases)) throw new Error("CASE_MATRIX_DRIFT");
for (const forbidden of ["probeSequence","?generator=","vi.importActual","createRequire","new Function","scanner-ignore"]) {
  if (text.includes(forbidden) || runnerText.includes(forbidden)) throw new Error("FORBIDDEN_SEAM");
}
if (!text.includes('import * as fs from "./fs-probe.mjs";')) throw new Error("STATIC_PROBE_REPLACEMENT_MISSING");
console.log(JSON.stringify({ cases: cases.length, runnerImports: imports.length, status: "API_REPORT_TEST_SOURCE_CONFORMANT_V2" }));
```

### 7.4 Scope与完成条件

- 用ordinary scoped diff review确认本任务implementation只改§6.1；不通过普通source SHA、preimage、全树snapshot或zero-drift制造额外门。
- 运行`git diff --check -- packages/sdk/test/governance/api-report.test.ts`。
- §7.2所有direct gates、§7.3 stdin oracle与test内部全部matrix fresh通过。
- architecture production text/JSON为clean，focused为21/21；API Report为18/18；WO-005 candidate为22/22且strict通过。
- scanner/production/fixtures/WO-005四文件/package/lock/`node_modules`均不在本任务change set。
- 普通代码审查确认原18 business CASE没有被harness status、自生成expected或宽松projection替代，`P1=[]`、`unresolved=[]`。

## 8. 失败与恢复

- 任一child outcome先进入§4.5 recovery，再决定返回；不能因为没有envelope而跳过cleanup。
- Journal malformed/bounds/path drift时，parent仍对token-owned valid paths best-effort rm+lstat，最终稳定失败；不能忽略journal后宣称pass。
- Product cleanup failure与parent cleanup failure是两层独立oracle：前者验证accepted generator precedence，后者验证test harness不泄漏。Parent cleanup failure始终拥有最高优先级。
- Focused/strict/source/architecture/CLI任一失败，只修唯一allowlist test；不得更新baseline/fixture、放宽scanner、修改production或删除mutant。
- 若需要第二implementation文件、public wire变化、product journal、scanner exemption或改变WO-005四文件，停止并交ITEM-01 design owner；不在执行中静默偏离本revision。
- Validation被中断后，从新sandbox重新运行；不复用旧journal/envelope/module graph。残留token-owned path由parent recovery清理，不生成repo记录。
- Rollback只撤销`api-report.test.ts`中本revision的implementation patch；不得回滚共享dirty tree、production、docs状态或WO-005 candidate。
- 当前无开放设计问题；若执行发现token无法在不改production语义的情况下关闭ownership，或任何child入口无法进入统一recovery owner，即触发上一条design stop，而不是现场发明第二协议。

## 9. 开工顺序

1. 先以current file与本revision做行为对照，不做普通source SHA/preimage gate；确认implementation scope只有`api-report.test.ts`。
2. 先实现closed descriptor/envelope与`ProbedHarnessError`，再实现journal/token discovery和统一recovery owner；所有现有child call site迁入同一路径。
3. 修正transitive variant为string/number各fresh child exact projection。
4. 在既有CASE-012/016/017中补raw、transport和parent-cleanup matrix；保留18 titles与原业务expected/mutants。
5. 先跑§7.3，再按§7.2顺序跑API、architecture、WO-005、docs direct gates；最后做scoped whitespace和普通diff review。
6. Handoff只报告：one-file scope、18/18、raw/transport/recovery matrix、10 abort + transitive + compat mutants、source marker、architecture 21/21、WO-005 22/22、strict/CLI/docs结果、`P1`与`unresolved`。不提交source SHA、snapshot digest、evidence manifest或模型信息。

### 9.1 Definition of Done

- [x] implementation change恰为§6.1；§6.2全部不在本任务change set。
- [x] tracked test与runner static-literal source invariant通过；top-level恰好18 CASE。
- [x] raw stdin与transport failure matrix均输出closed/bounded/redacted error；无native stack/绝对路径/raw child output泄漏。
- [x] journal+token recovery覆盖success、product error、timeout、signal、nonzero、stderr、bad/oversized envelope、SIGKILL与mutant；每个root/alias/sandbox都严格rm+lstat ENOENT。
- [x] parent cleanup unknown覆盖success；cleanup helper不吞error，且失败后仍完成best-effort全路径回收。
- [x] transitive string/number各fresh child并对exact projection；variant不再被忽略。
- [x] 原18业务CASE、FX-003/004、dual-root、fault/path/swap、abort/crash/restart与CLI oracle无弱化。
- [x] §7.2/7.3、scoped whitespace与ordinary code review全部通过；`P1=[]`、`unresolved=[]`。

### 9.2 WO-ITEM-01-005 execution unlock

WO-005 revision 2保持`design=ready / execution=blocked`，直到maintainer确认：

1. 本 WO revision 2已`done/accepted`，implementation只改`api-report.test.ts`；
2. §7.2/7.3 direct gates全部fresh通过，API Report 18/18、architecture 21/21、raw/transport/recovery matrix与scoped review无P1/unresolved；
3. WO-005四文件未被本 WO修改，fresh focused 22/22与strict通过；
4. scanner/rule/fixture/test-root policy没有豁免或变化。

该unlock只恢复WO-005自己的execution资格，不接受其candidate，也不直接解锁WO-006/009。WO-005仍须按自身22 cases、13+1 mutants、CLI、architecture/docs与普通代码审查完成后才可`done/accepted`。
