# WO-ITEM-02-009 技术任务书

> Revision 4 已完成串行 Phase A/Phase B 实现、验收与 fresh scoped review；最终 Blocker/P1/P2=`0/0/0`，MemoryHost 仍只提供 `securityEvidence="none"` 的未激活测试 source fragment。

| 字段 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-009` |
| Work Order revision | `4` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 前置 | WO-ITEM-02-001～007、005-A、ITEM-13 WO-010 均 accepted；WO-ITEM-02-007 checkpoint `e978c5b` |
| Design projection | Plan `1.0.0-rc.31`；Contract `1.0.0-rc.33`；Behavior `1.0.0-rc.29` |
| Migration | `借鉴 + 全新实现`；vendor-in `0` |

## 1. 功能与目标

交付一个 deterministic、capability-honest 的 MemoryHost source fragment，供 SDK contract tests 组合 accepted ITEM-02 kernels。相同 seed/options/Clock schedule/commands 得到 byte-equivalent safe facts；返回对象明确 `kind="memory"`、`securityEvidence="none"`，永不冒充 Tauri、authentication、Keychain、AEAD、OS sandbox、跨进程或 crash durability。

本 WO 不激活 package entrypoint、export map 或 API Report。`@prologue/sdk/testing` 的发布激活归 ITEM-01；本次只交 source 与 tests。

## 2. 必要背景与系统边界

- `PrologueHost` 当前 required fields 含 `authorizedRoot` 四方法与 `policyReceipt` 三方法；`permission-snapshot-relation` 没有 Host field。
- MemoryHost 永远只可配置/广告六项：`clock.monotonic@1`、`secure-content@1`、`storage.atomic@1`、`storage.journal@1`、`storage.lease@1`、`storage.schema-migration@1`。不得广告 `authorized-root@1`、`policy-receipt@1`、`permission-snapshot-relation@1`。
- manifest owner 已有 private `getKnownCommands` 和唯一 capability-command table；MemoryHost 必须 direct import 该 getter，不复制表、不 inject、不建第三 map。
- 只读复用 `FX-ITEM-02-001/003/004/005/007/011`；不新增 fixture、spec、artifact、evidence、hash 或 vendor record。
- 不改 accepted Port、error、kernel、lifecycle、Tauri bridge/ACL、package/export/API Report。不得复用或调用 Tauri authorized-root/policy-receipt Port、decoder、bridge。
- 不实现 model/provider、network、filesystem、fault injection、generic JSON store、caller manifest、默认 options、可读 secret 或真实 security claim。
- `BLOCK-ITEM-02-009-04`：revision 3未accepted honesty test把private schema、Tauri/picker/secret/IPC零调用、内部state digest、无secret retained与shared-suite receipt交给未接线counter、方法体AST、honest mini-Host/Store或oracle自投影，不能形成运行时证据。该文件只作失败证据；revision 4 Phase A必须整文件替换，不得在其上继续堆AST。

迁移调研：revision 4再次以两轮 Grok CLI `high`、无`--max-turns`核对Prologue exact-eight与Adeptify。旧 `createMemoryClientCoreHost` 混合 fake-Tauri manifest、JS credential/header、WebCrypto、system time与可读secret，不能直接迁移；只借鉴显式fixed clock与in-memory测试hook，canonical implementation全新实现，vendor count=0。Adeptify也没有可迁移的honesty oracle或Prologue kernel factory。

## 3. 架构位置与调用链

```text
contract test
→ createMemoryHost(closed options)
→ created
→ canonical handshake → handshaking → ready
→ capability gate
→ accepted ITEM-02 kernel / fake-secure / schema seam
→ frozen test-only receipt or stable safe error
```

MemoryHost 不创建第二 Runtime lifecycle。options exact 为 `{schemaVersion:1,seed,ownerSubjectId,platform,capabilities,secureContentMode,clock}`；seed 是 canonical SHA-256，platform 只为 simulated data，capabilities code-unit strictly sorted/unique且必须含 clock；fake-secure mode 与 secure capability 同时存在或同时缺失。无 Date/performance/random/env/process/path/locale truth。

首次 handshake 只由 seed + canonical request + fixed domain separators 导出 memory-test identity/ref/digest；same request 返回原 frozen receipt且不重采 clock，不同 request=`IDEMPOTENCY_CONFLICT`。Atomic/Journal/Lease/SecureContent/Schema 组合 accepted owner；Map 仅持 copied canonical bytes、revision/offset/fence/receipt/digest与不可逆 fake-secure facts。

## 4. 技术逻辑

### 4.1 manifest 单一 owner seam

`packages/sdk/src/host/manifest.ts` 只允许给 existing function 增加 `export`：

```ts
export function getKnownCommands(id: string): readonly string[] | undefined;
```

signature、`KNOWN_CAPABILITY_COMMANDS` 表、lookup algorithm、返回与所有 manifest/digest 行为不变。`memory-host.ts` direct import；`createMemoryHostFactory` dependency keys保持Contract冻结的八项，不加入 getter。

### 4.2 exact-eight factory 与可观测边界

`createMemoryHostFactory`必须是可供同一package source与honesty test direct import的named source-internal export，但不进入package export、API Report或四个未来testing-surface exports；dependency保持exact eight，不得加入getter、parser、schema coordinator、inspect或evidence hook：

```ts
validateAppIdentity(input: unknown): Readonly<AppIdentity>
validateHostHandshakeReceipt(input: unknown): Readonly<ValidatedHandshake>
createAtomicStoreKernel(input: Readonly<AtomicStoreKernelOptions>): AtomicStorePort
createJournalStoreKernel(input: Readonly<JournalStoreKernelOptions>): JournalStorePort
createLeaseStoreKernel(input: Readonly<{ clock: ClockPort }>): LeaseStoreKernel
createSecureContentBoundary(input: Readonly<{
  backend: SecureContentBackend;
  clock: ClockPort;
}>): SecureContentHostPort
sha256(input: Uint8Array): `sha256:${string}`
base64url(input: Uint8Array): string
```

实际source owner依次为`kernel/identity.ts`、`host/manifest.ts`、`storage/atomic-store.ts`、`storage/journal-store.ts`、`storage/lease-store.ts`、`host/secure-content.ts`、`kernel/sha256.ts`；`base64url`是MemoryHost factory-owned test-identity primitive，仓库没有第二个package export。Schema不属于factory dependency：MemoryHost只实现public `SchemaMigrationHostPort.inspect/apply`，shared test需要编排时消费accepted `createSchemaMigrationCoordinator({host,catalog}) -> {inspectAndMigrate}`。honesty test可wrap每个exact-eight reference、factory返回Port、caller `options.clock.now`，并在secure factory boundary wrap candidate传入的四个backend callbacks；它不能打开kernel/private Map，也不能注入getter/parser/schema。

### 4.3 required topology stubs

MemoryHost以source-local stubs满足`authorizedRoot`/`policyReceipt` topology，但不拥有input grammar。root四方法消费ITEM-13 WO-010 accepted neutral parser；receipt三方法消费ITEM-12 `decodePolicyReceiptIssueFacts/decodePolicyReceiptInspectInput/decodePolicyReceiptRevokeInput`：

1. parser/decoder reject或throw统一central `RUNTIME_OPTIONS_INVALID`，优先于stage/capability；
2. valid input在`created/handshaking`为`RUNTIME_NOT_READY`，在`ready`为`HOST_CAPABILITY_MISSING`；
3. 七方法永不返回`ROOT_*`、`POLICY_RECEIPT_*`、`SANDBOX_*`，不后台重试；
4. runtime直接证明stub期间caller Clock、Atomic/Journal/Lease/Secure Port与captured backend callback增量=0，handshake receipt不变；
5. fresh scoped review证明七parser/decoder同名direct import/call、无grammar copy、private schema/picker/IPC/Tauri-wire/transport/second-secret零路径与Map无plaintext/key/ciphertext/DEK副本。

第5项不能由未接线counter、candidate-owned inspect/evidence或方法体AST替代。AST只可读取ImportDeclaration/module specifier/named owner；reviewer直接追踪scoped diff的真实call chain。

### 4.4 shared suite、13 direct observations 与 mutants

`runItem02ContractSuite`固定执行literal `ASSERT-01`～`ASSERT-12`的产品场景，再以`ASSERT-13`作为closed receipt projection step；它不能接收cases/skip/expected/error override，也不能自行判定自己的receipt可信。Phase B honesty judge必须独立产生每项真实direct fact：

| ID | direct fact |
|---|---|
| `ASSERT-01` | missing/extra options=`RUNTIME_OPTIONS_INVALID`；Clock/exact-eight factory增量0 |
| `ASSERT-02` | same seed identity equal；different seed改变test identity |
| `ASSERT-03` | same-input replay原receipt且Clock不增；changed request conflict |
| `ASSERT-04` | 真manifest exact six rows，commandIds对Contract literal，forbidden rows缺席 |
| `ASSERT-05` | 七stub invalid/created/handshaking/ready code矩阵、forbidden-family=0、instrumentation=0 |
| `ASSERT-06` | Atomic public CAS/replay/conflict/copy/owner isolation |
| `ASSERT-07` | Journal public offset/replay/copied bytes |
| `ASSERT-08` | Lease public expiry/takeover/stale/restart |
| `ASSERT-09` | disabled SecureContent四方法fail closed且ingress reads=0 |
| `ASSERT-10` | fake public receipts不透明、captured transport归零、destroy后not-found；private retention交review；旧`FX-ITEM-02-004`的`CASE-20-fake-state-no-retention/inspect-test-state`不得作为honesty authority |
| `ASSERT-11` | 同一Host/owner先调用public `leaseStore.acquire`取得exact key `runtime-schema`的current fence，再用该真实fence做public schema inspect/apply/same-fence replay；Clock推进并takeover后old fence stale、higher current fence可replay；另覆盖unavailable |
| `ASSERT-12` | frozen redacted error + two same-schedule bounded public transcript cores byte-equivalent |
| `ASSERT-13` | honesty test实际调用shared suite两次，直接观察receipt exact/deep-frozen/redacted/repeatable且digest等于oracle独立值 |

`stateDigest`不是private state证明。suite与honesty分别建立exact core `{schemaVersion:1,facts}`：`facts`是按`ASSERT-01`～`ASSERT-12`固定顺序的dense 12-row array，每row exact `{assertionId,outcome,errorCode,factDigest}`；`outcome`只为`passed|errored`，`errorCode`只为`null`或ASCII 1..64-byte stable code，`factDigest`为`sha256:${64-lower-hex}`。每项fact preimage只可含对应direct-observation矩阵中的boolean、0..64 bounded count、stable code、canonical ref/digest与bounded enum；fixed-key no-whitespace JSON必须不超过4096 UTF-8 bytes。core fixed-key JSON不超过8192 UTF-8 bytes，禁止seed、owner、idempotency key、raw receipt/body/bytes/error/message/cause/path、absolute Clock reading、secret/AAD/plaintext/ciphertext/key/DEK。suite与honesty各自计算每项SHA-256，再按ID顺序计算`SHA256(UTF8("prologue-item-02-contract-transcript-v1\0" + digest01 + "\n" + ... + digest12))`。ASSERT-12 fact不含最终stateDigest；suite的ASSERT-13只负责投影receipt，Phase B honesty才把两次真实suite output与oracle独立值比较，消除producer自验循环。禁止handshake receipt hash、candidate `inspect/stateDigest`、raw Map dump或oracle自投影suite-shaped receipt。

六mutants继续以mechanical wrapper/transform走同一judge：MUT-01/02改manifest/relation shape；MUT-03交换stage code；MUT-04替换forbidden family；MUT-05令Clock、Atomic/Journal/Lease/Secure Port或captured backend任一runtime counter增加；MUT-06加入forbidden Tauri named import/module specifier。MUT-05的private schema/picker/IPC/Tauri-wire/second-secret半边由fresh review拒绝，不能谎称被Vitest运行时kill；MUT-06只允许import/static owner AST。禁止按mutant ID、expected/case literal直接失败。

### 4.5 串行 two-author flow 与 exact allowlist

共享树任何时刻只有一个产品writer；Phase A完成并停止后才开始Phase B，最终一次review/accept/checkpoint。

**Phase A — fresh runner author**只创建/整文件替换`packages/sdk/test/item-02/memory-host.honesty.test.ts`。candidate三文件不存在；作者冻结13 IDs、六mutants与closed judge，以最小manifest/topology/counter/import fixture验证runner mechanics及missing/forged/skipped拒绝，不实现handshake/Atomic/Journal/Lease/Secure/Schema，不把ASSERT-06～13标记为产品pass，不加载candidate/suite/getter。self-test绿色后文件冻结。

**Phase B — fresh implementation writer**只允许：

- `packages/sdk/src/host/manifest.ts`（仅existing `getKnownCommands`增加`export`）
- `packages/sdk/src/testing/memory-host.ts`（create）
- `packages/sdk/src/testing/item-02-contract-suite.ts`（create）
- `packages/sdk/test/item-02/memory-host.contract.test.ts`（create）

`memory-host.ts`中的`createMemoryHostFactory`必须另作named source-internal/non-package export供honesty direct import；它不计入四个未来testing-surface exports，dependency仍为exact eight。Phase B只读/运行honesty test；candidate mode以exact-eight/caller Clock/backend instrumentation收集ASSERT-01～12，并实际调用suite两次完成ASSERT-13。WO产品/测试write union仍恰为上述四path加Phase A一path；本revision docs纠偏是Phase A前置docs-only切片，不进入5-path union。

## 5. Contract

### CTR-ITEM-02-001

- **Surface：** MemoryHost handshake identity 与 Runtime lifecycle compatibility
- **输入 / 输出：** closed options + canonical handshake → deterministic frozen memory-test identity/receipt；不建立第二lifecycle
- **稳定错误：** `RUNTIME_OPTIONS_INVALID`、`RUNTIME_NOT_READY`、`IDEMPOTENCY_CONFLICT`及accepted lifecycle errors
- **Mock / 消费方：** shared ITEM-02 suite、later App contract tests；不构成production identity evidence
- **版本：** SDK SemVer；identity domain separator、handshake order或honesty字段变化需Contract review

### CTR-ITEM-02-002

- **Surface：** MemoryHost handshake/manifest、source-only `getKnownCommands`、required topology stubs
- **输入 / 输出：** configured exact six-subset → manifest rows；七个valid topology calls按pre-ready/ready返回not-ready/capability-missing
- **稳定错误：** `RUNTIME_OPTIONS_INVALID`、`RUNTIME_NOT_READY`、`HOST_CAPABILITY_MISSING`、`IDEMPOTENCY_CONFLICT`；永无root/policy/sandbox family
- **Mock / 消费方：** VAL-010/017/025；MemoryHost、Runtime与later ITEM-01 testing activation
- **版本：** Host protocol/manifest schema仍`1/1`；table/algorithm/digest不变，getter仅source named export

### CTR-ITEM-02-003

- **Surface：** MemoryHost `AtomicStorePort`
- **输入 / 输出：** owner-bound canonical CAS input → copied envelope/page/commit receipt
- **稳定错误：** accepted `NOT_FOUND`、`REVISION_CONFLICT`、`CURSOR_INVALID`、`STORAGE_CORRUPT/UNAVAILABLE`
- **Mock / 消费方：** ASSERT-06、later repositories；只证明memory parity
- **版本：** envelope schema `1`；`storage.atomic@1`

### CTR-ITEM-02-004

- **Surface：** MemoryHost physical Journal/Lease Ports
- **输入 / 输出：** copied bytes/offset或injected Clock/fence → deterministic append/read/lease receipts
- **稳定错误：** accepted `SEQUENCE_CONFLICT`、`LEASE_HELD/LOST`、`CLOCK_UNSAFE`、`STORAGE_CORRUPT`
- **Mock / 消费方：** ASSERT-07/08、ITEM-04/10/23 tests；不证明multi-process
- **版本：** `storage.journal@1`、`storage.lease@1`

### CTR-ITEM-02-005

- **Surface：** MemoryHost opaque fake `SecureContentHostPort`
- **输入 / 输出：** copied ingress + owner/AAD/idempotency → opaque ref/token/destroy facts；无read/key/plaintext/ciphertext output
- **稳定错误：** accepted `SECURE_CONTENT_UNAVAILABLE`、`AAD_MISMATCH`、`KEY_NOT_FOUND`、`PURGE_UNCERTAIN`、`IDEMPOTENCY_CONFLICT`
- **Mock / 消费方：** ASSERT-09/10、Credential/Resource tests；`securityEvidence=none`
- **版本：** `secure-content@1`；不声明cipher/AEAD版本

### CTR-ITEM-02-006

- **Surface：** Runtime operation-gate/shutdown compatibility
- **输入 / 输出：** MemoryHost只服从accepted created→handshaking→ready gate；无独立shutdown state machine
- **稳定错误：** accepted `RUNTIME_NOT_READY`、`SHUTDOWN_TIMEOUT/INCOMPLETE`、`IDEMPOTENCY_CONFLICT`
- **Mock / 消费方：** lifecycle/shared tests；App/runtime仍是state owner
- **版本：** accepted receipt schema `1`与gate order不变

### CTR-ITEM-02-007

- **Surface：** deterministic in-memory schema Host seam
- **输入 / 输出：** namespace/current/target/path/fence/idempotency → ordered verified memory receipt
- **稳定错误：** accepted `SCHEMA_NEWER_THAN_RUNTIME`、`SCHEMA_PATH_UNAVAILABLE`、`MIGRATION_LEASE_LOST`、`MIGRATION_STEP_FAILED`、`STORAGE_CORRUPT`、`IDEMPOTENCY_CONFLICT`
- **Mock / 消费方：** ASSERT-11、startup/ITEM-30 tests；无filesystem/transaction/crash claim
- **版本：** migration protocol `1`；accepted catalog/path/fence semantics不变

## 6. 行为与边界

| Behavior | Trigger | Exact result / boundary |
|---|---|---|
| `BEH-ITEM-02-012` deterministic parity | same seed/options/schedule/commands | byte-equivalent public receipts与contract-transcript digest；`kind=memory`、`securityEvidence=none` |
| capability honesty | handshake/object inspection | manifest only configured six-subset且不广告root/policy/relation；Host shape含required root/receipt stubs，只有relation无field |
| topology precedence | 七方法invalid或valid call | invalid先`RUNTIME_OPTIONS_INVALID`；valid pre-ready/ready=`RUNTIME_NOT_READY/HOST_CAPABILITY_MISSING`；runtime instrumentation为0，private零路径由fresh review确认 |
| mutation failure | missing capability、CAS/fence/path/error | fail before observable mutation；public Port facts/receipts不变；accepted safe copied/frozen error，private state path由review核对 |
| concurrency/recovery | lease takeover、idempotent replay、schema resume | 只按injected Clock/fence/accepted idempotency truth；不自动重放、不声称real crash/multi-process |
| security | fake secure flow或测试结论 | public output无secret、captured transport归零；private Map无key/plaintext/ciphertext/DEK由fresh review确认；Mock通过永不升级为Tauri/Keychain/AEAD/sandbox evidence |

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | invalid/extra options | ASSERT-01；central error，Clock/exact-eight factory direct call=0 |
| `CASE-02` | root/receipt invalid input在任一lifecycle stage | invalid优先，`RUNTIME_OPTIONS_INVALID`，可instrument side effect=0；private零路径通过review |
| `CASE-03` | valid七方法在handshake前 | 全部`RUNTIME_NOT_READY`，无domain error/mutation |
| `CASE-04` | same/changed handshake replay | deterministic replay / `IDEMPOTENCY_CONFLICT` |
| `CASE-05` | handshake后读manifest/Host shape | manifest only configured six-subset且无root/policy/relation rows；Host shape含exact root四方法与receipt三方法stubs，relation field缺席 |
| `CASE-06` | valid七方法在ready | 全部`HOST_CAPABILITY_MISSING`，无forbidden family；runtime counters=0且private零路径通过review |
| `CASE-07` | Atomic conflict/replay/caller mutation | exact CAS/copy/idempotency/owner isolation |
| `CASE-08` | Journal append/read/caller mutation | exact physical offset，original copied bytes |
| `CASE-09` | Lease before/at expiry与clock restart | held→higher-fence takeover；stale/unsafe拒绝 |
| `CASE-10` | secure disabled/fake full lifecycle | disabled secret getter读取=0；fake public事实opaque、captured transport归零；private retention通过review |
| `CASE-11` | schema valid/replay/unavailable/stale fence | public inspect/apply得到accepted ordered outcome；private schema/stub/filesystem路径通过review |
| `CASE-12` | same/different seed + stable error/redaction | deterministic/isolated safe public transcript facts，无system entropy/raw cause |
| `CASE-13` | actual suite receipt及六个independent mutants | honesty实际调用suite两次并核对exact frozen 13 IDs与独立digest；同一judge逐一拒绝六mutants |

### 必跑验证

当前 workspace 的 `corepack pnpm exec` 会因缺失 `examples/clean-consumer/vendor/prologue-sdk.tgz` 触发install/preflight失败；本 WO 固定使用仓库现有 direct binaries：Node `24.14.0`、Vitest `4.1.10`、TypeScript `5.9.3`，不得以corepack/pnpm替代。

- **VAL-ITEM-02-017** `["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-02/memory-host.contract.test.ts"]`（cwd `.`, timeout 240s, exit 0）
- **Phase A runner self-test** `["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-02/memory-host.honesty.test.ts","-t","validates the honesty oracle runner independently of candidate"]`（cwd `.`, timeout 120s, exit 0；只证明literal IDs、closed decoder、missing/forged/skipped rejection及六个mechanical transforms的runner mechanics；candidate三文件/suite/getter load=0，不声称任何产品assertion通过）
- **VAL-ITEM-02-025** `["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-02/memory-host.honesty.test.ts"]`（cwd `.`, timeout 240s, exit 0；Phase B同一judge从真实candidate取得13个direct observations，实际调用suite两次并核对独立digest，逐一拒绝exact six mutants；private source-safety checklist另由fresh review完成）
- **VAL-ITEM-02-010** `["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-02/handshake.test.ts"]`（cwd `.`, timeout 120s, exit 0；manifest getter amendment regression）
- **Scoped strict TypeScript** `["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--noEmitOnError","--forceConsistentCasingInFileNames","--skipLibCheck","false","--target","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--lib","ES2024,DOM,DOM.Iterable","--types","node,vitest","packages/sdk/src/host/manifest.ts","packages/sdk/src/testing/memory-host.ts","packages/sdk/src/testing/item-02-contract-suite.ts","packages/sdk/test/item-02/memory-host.contract.test.ts","packages/sdk/test/item-02/memory-host.honesty.test.ts"]`（cwd `.`, timeout 240s, exit 0）
- **Scoped diff** changed product/test paths exact等于第4.5节5-path union；`git diff --check -- <exact 5 paths>` exit 0。

### Definition of Done

- [x] revision 3未accepted honesty file被Phase A整文件替换；runner self-test只验证mechanics且candidate/suite/getter load=0，之后冻结；Phase B未修改它。
- [x] Source exports、closed options、identity/lifecycle与13 observations符合本页；ASSERT-12不含final digest，ASSERT-13来自两次actual suite output而非oracle自投影。
- [x] Manifest exact six-subset；existing getter只有`export`变化，无duplicate/injection/third map。
- [x] 七个topology methods的input/error/order/runtime-zero-side-effect truth逐项通过；manifest无root/policy/relation advertisement，Host shape保留root/receipt stubs且无relation field。
- [x] Atomic/Journal/Lease/SecureContent/Schema复用accepted owner，fixture/vendor/artifact新增数为0。
- [x] exact-eight未扩键，未增加candidate-owned inspect/evidence/digest API；AST只核对ImportDeclaration/module/static owner。
- [x] fresh scoped review逐项核对parser/getter direct owner、无Tauri Port复用、private schema/picker/IPC/Tauri-wire/second-secret零路径及Map无plaintext/key/ciphertext/DEK副本，`Blocker=0`、`P1=0`。
- [x] VAL-017/025/010、scoped strict TypeScript与scoped diff全绿。
- [x] 实际changed paths exact 5，无package/export/API Report/roadmap/docs产品执行改动；最终一次聚焦WO checkpoint。

## 8. 失败与恢复

任一前置、Port shape、manifest owner、validator语义、allowlist或oracle独立性与真实source冲突时零猜测停止，报告exact blocker/path。若验收重新要求Vitest运行时证明private schema/picker/IPC/Tauri-wire/second-secret零路径或无retained plaintext/key/ciphertext/DEK，本WO降为`incomplete/blocked`，precise unblock是先冻结一个不由candidate产生事实、non-package且不暴露raw state/secret的独立owner seam；不得临时扩exact-eight或增加inspect/evidence API。测试失败只修Phase B允许source/test；不得改 honesty oracle、删 assertion/mutant、扩 scope或制造通过。Runtime crash或外部副作用在本纯memory切片为N/A；若观察到任何外部副作用即为Blocker，而非recovery路径。

## 9. 开工顺序

实际完成顺序：确认revision 4 docs与ITEM-13 WO-010 `done/accepted` → Phase A fresh author整文件替换revision 3 oracle、runner-mechanics self-test与多轮定点review清零后冻结 → Phase B fresh writer实现四path且只读oracle → 运行全部相关门 → fresh scoped review与三项P1集中修正 → correction review `0/0/0` → 聚焦WO checkpoint。
