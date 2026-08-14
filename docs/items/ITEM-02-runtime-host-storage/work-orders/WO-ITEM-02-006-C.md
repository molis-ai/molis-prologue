# WO-ITEM-02-006-C Host schema apply receipt、lease 与 identity alignment

> 本WO只修正已accepted schema migration Contract在真实SQLite/Tauri/adapter链上的投影；不改Port、coordinator、lifecycle、command topology或public surface。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-006-C` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 直接前置 | `WO-ITEM-02-006`、`WO-ITEM-02-006-B`、`WO-ITEM-02-008` 均 `done / accepted` |
| 后继 | `WO-ITEM-02-007`；本WO必须先 `done / accepted` |
| 迁移分类 | `借鉴 + 全新实现`：借鉴Adeptify的fail-closed/open-time DDL分层；receipt/lease/replay alignment为全新实现，不vendor-in |
| 冻结设计版本 | ITEM-02 plan `1.0.0-rc.27`、contract `1.0.0-rc.29`、behavior `1.0.0-rc.25` |

## 1. 功能与目标

修复current真实Host migration链的四个相互关联错位：Rust success receipt把`currentVersion`投影为旧input version；Tauri handler复验`schema:{namespace}`而lifecycle Contract使用`runtime-schema`；private fingerprint错误绑定lease fence；retained replay在current Clock/fence授权前直接返回历史receipt且不核对durable relation。

完成后，Runtime使用同一个owner-scoped `runtime-schema` lease授权migration；成功receipt在Rust、wire与JS adapter三层都报告`currentVersion=targetVersion`；response loss后的同一operation可由Host验证的higher current fence安全replay，takeover后的旧fence稳定`MIGRATION_LEASE_LOST`。retained row、schema state或verified step relation有half fact时稳定`STORAGE_CORRUPT`，upgrade前fence-bound legacy row只fail closed、不adopt。

## 2. 必要背景与系统边界

fresh source audit确认：

- `crates/prologue-storage/src/schema.rs`构造`SchemaApplyReceipt.current_version=input.current_version`，并在Clock/fence前直接replay `schema_idempotency.receipt_json`；
- `crates/prologue-host-tauri/src/lib.rs`以`schema:{namespace}`调用Storage，且`prologue-schema-apply-v1` fingerprint JSON包含`leaseFence`；
- `packages/sdk/src/host/tauri/adapter.ts`要求response `currentVersion===input.currentVersion`；
- central Rust/TS error policy已存在`MIGRATION_LEASE_LOST / never / retry_with_current_state`，无需新增error code或改Host Contract。

Adeptify没有可迁移的namespace migration receipt/fence takeover实现。本WO不复制其callback skeleton、DDL、表名或SQL；物理SQLite schema仍归`SqliteStore::open`。

## 3. 架构位置与调用链

```text
Runtime lifecycle（后继WO-007）
→ acquire owner + key="runtime-schema" + holder + fence
→ Tauri adapter schema.apply(current,target,ordered steps,leaseFence,idempotencyKey)
→ existing schema_apply_v1 command / closed wire
→ Rust handler derives canonical operation fingerprint + internal leaseKey="runtime-schema"
→ prologue-storage BEGIN IMMEDIATE
   → retained fingerprint conflict check
   → current Host Clock + runtime-schema fence authorization
   → retained receipt/state/verified-step relation validation and replay
      or first forward apply + target receipt publication
→ Rust currentVersion=targetVersion
→ adapter validates and returns frozen target receipt
```

Source ownership冻结如下：

| Source | 本WO唯一职责 |
|---|---|
| `crates/prologue-storage/src/schema.rs` | transaction order、schema-context lease error、target receipt、retained relation validation/replay |
| `crates/prologue-host-tauri/src/lib.rs` | exact `runtime-schema` key、canonical private fingerprint、typed wire projection |
| `packages/sdk/src/host/tauri/adapter.ts` | 只接受并返回target-version success receipt |
| 三个同名existing test files | literal oracle；不建立第二state owner |

## 4. 技术逻辑

### 4.1 Canonical identity 与 lease

private fingerprint沿用existing `fingerprint` helper，exact为：

```text
SHA256(UTF8("prologue-schema-apply-v1\0" +
  {"currentVersion":<integer>,
   "namespace":<JSON string>,
   "ownerDigest":<JSON string>,
   "stepIds":[<ordered JSON strings>],
   "targetVersion":<integer>}))
```

实际JSON无空白；closed字段集合绑定`ownerDigest/namespace/currentVersion/targetVersion/ordered stepIds`，current `serde_json` default map serialization的UTF-8 key顺序固定如上。fingerprint明确排除`leaseFence`、`idempotencyKey`、Clock reading/fingerprint、holder、runtimeInstanceId与transport metadata。retained lookup key仍是`(ownerDigest,namespace,idempotencyKey)`。

`SchemaApply.lease_key`只接受exact literal`runtime-schema`；其他值在transaction前`RUNTIME_OPTIONS_INVALID`。Tauri handler不得从namespace拼key。Clock/fence必须由Storage在同一mutation transaction内按current lease truth验证，不能以“fence数值更大”自行授权。

### 4.2 Replay control order

同一`BEGIN IMMEDIATE`内顺序不可调换：

1. lookup retained row。存在且fingerprint不同立即`IDEMPOTENCY_CONFLICT`；不读取receipt、不做Clock/fence或schema mutation。
2. same-fingerprint row或new row先执行current mutation Clock与exact `runtime-schema` fence验证。schema path中的`StorageError::LeaseLost` contextual映射为`StorageError::MigrationLeaseLost`；`ClockUnsafe`与其他storage error保持原分类。
3. same-fingerprint row随后parse receipt，并验证receipt `current_version==target_version==input.target_version`、receipt ordered steps exact等于input path、receipt integrity exact等于`SHA256(stepIds.join("\0"))`、`schema_state` current/integrity exact等于receipt、每个retained step在`schema_steps`中state=`verified`且digest exact等于receipt与existing `prologue-schema-step-v1` canonical recomputation。任何missing/malformed/drift/half relation=`STORAGE_CORRUPT`；全部一致才返回original byte-equivalent receipt。
4. 无retained row才核对durable current version、执行ordered steps，并原子发布target `schema_state`、verified receipts与idempotency row。

这保证same identity + same current fence正常replay；fence2 takeover后fence1 replay=`MIGRATION_LEASE_LOST`且零mutation；fence2 replay原receipt且不重跑step。legacy fence-bound row因stored fingerprint与new canonical fingerprint不同返回`IDEMPOTENCY_CONFLICT`，不得rewrite、delete、adopt或从old receipt反推new fingerprint。

### 4.3 Receipt 与 adapter

首次apply与retained replay的`SchemaApplyReceipt`都必须`current_version=target_version`；wire exact `{currentVersion:targetVersion,targetVersion,stepReceipts}`。adapter只接受`values[0]===input.targetVersion`与`values[1]===input.targetVersion`，再保留existing exact dense step projector。旧-current、extra/missing、bad step仍`HOST_RESPONSE_INVALID`并触发existing terminal quarantine；不得放宽JS coordinator。

## 5. Contract

### CTR-ITEM-02-007

**Surface：** existing internal `SchemaApply` storage input、existing Tauri `schema_apply_v1` handler与existing package-internal `TauriHostAdapter.schema.apply`；不新增或修改Port、wire schema、command、capability、package export或API Report。

**输入 / 输出：** Port与closed wire输入沿用attested owner、`namespace`、integer `currentVersion/targetVersion`、ordered `stepIds`、non-empty `idempotencyKey`与current positive `leaseFence`，不增加`leaseKey`字段；Rust handler向internal `SchemaApply`补入exact `lease_key="runtime-schema"`。Host private operation fingerprint exact绑定`ownerDigest/namespace/currentVersion/targetVersion/ordered stepIds`，排除fence、idempotency key、Clock、holder与transport metadata。首次成功与retained replay均输出closed receipt `{currentVersion: targetVersion, targetVersion, stepReceipts}`；ordered step receipts保持existing exact dense verified投影。

**稳定错误：** same idempotency key + changed canonical identity优先`IDEMPOTENCY_CONFLICT / never / fix_input`；wire parser已接受但Host判为stale/unsafe的Clock保持existing stable storage mapping；exact `runtime-schema` lease失效在schema context映射`MIGRATION_LEASE_LOST / never / retry_with_current_state`；retained receipt/state/verified-step relation malformed、missing或drift为`STORAGE_CORRUPT / never / manual_storage_repair`；adapter的旧current或malformed success为`HOST_RESPONSE_INVALID / after_restart / reopen_runtime`并进入existing terminal quarantine。本WO不增加error code或修改central policy。

**Replay / recovery：** transaction order固定为fingerprint conflict check→current Clock/fence authorization→retained relation validation/replay。same identity可用same current fence或takeover后的higher current fence replay original byte-equivalent receipt且不重跑step；takeover后的old fence拒绝。upgrade前fence-bound legacy row与new canonical identity冲突，必须fail closed且不得adopt、rewrite、delete或repair。

**Mock / 消费方：** direct consumer是后继default lifecycle `WO-ITEM-02-007`及existing schema coordinator；三个existing scoped test file只提供independent literal oracle。Mock不得冒充SQLite transaction/current lease/relation validation的真实保证。真实source owner按第3节表格唯一冻结。

**版本：** existing schema migration protocol与wire version保持不变。canonical fingerprint domain保持`prologue-schema-apply-v1`；字段集合/顺序、lease key、receipt version、replay precedence或legacy policy任何改变都必须先修订ITEM-02 Contract，不能由实现者自行兼容。

## 6. 行为与边界

### 6.1 Exact cases

| Case | Trigger | Exact oracle |
|---|---|---|
| `CASE-01-target-receipt` | fence1首次0→1 apply | state=1；Rust/wire/adapter current=target=1；step exact一次verified |
| `CASE-02-same-fence-replay` | same key/identity/current fence1 | original receipt byte-equivalent；step执行数不增 |
| `CASE-03-higher-fence-replay` | response loss后expiry/takeover到fence2，same key/identity | current Clock/fence通过后原receipt replay；step不重跑 |
| `CASE-04-old-fence-deny` | takeover后用fence1 replaysame identity | `MIGRATION_LEASE_LOST` exact policy；row/state/steps不变 |
| `CASE-05-conflict-precedence` | same key changed path/target，且attempt Clock wire合法但stale、fence非current | `IDEMPOTENCY_CONFLICT`先返回；receipt不parse、零authorization/mutation；malformed wire仍归existing parser且不声称此precedence |
| `CASE-06-retained-corrupt` | receipt JSON malformed，或state target/integrity、step missing/state/digest任一drift | valid current fence后`STORAGE_CORRUPT`；不返回历史receipt、不repair |
| `CASE-07-legacy-row` | 手写/升级前fence-bound fingerprint row，same logical input/key | `IDEMPOTENCY_CONFLICT`；legacy bytes与schema facts逐项不变 |
| `CASE-08-adapter-old-current` | bridge success仍返回input old current | `HOST_RESPONSE_INVALID`并quarantine；后续IPC=0 |
| `CASE-09-plugin-chain` | existing ACL下handshake→clock→lease acquire(`runtime-schema`)→schema apply/replay/takeover | exact key、target receipt、old-fence migration code、higher-fence replay均经过real typed handler |

测试expected必须用literal，不能从candidate fingerprint/receipt回填。Storage test可在test-ownedin-memory SQLite中定点构造legacy/corrupt row；产品source不得新增migration hook或test backdoor。

### 6.2 Allowlist 与禁止范围

执行者只可修改exact六条path：

```text
crates/prologue-storage/src/schema.rs
crates/prologue-storage/tests/storage_conformance.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/plugin_contract.rs
packages/sdk/src/host/tauri/adapter.ts
packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
```

禁止修改`packages/sdk/src/host/contract.ts`、`packages/sdk/src/storage/schema-migration.ts`、lifecycle/create-runtime、bridge、runtime-error、Rust protocol contract、command lists、build.rs、任何permission/ACL、public/package/API Report、fixture、docs/roadmap或其他Item。不得新增表/column/command/capability/error/public export、Memory/FaultHost分支、generic repair/adoption或vendor file。

## 7. 验收

必跑命令均以`cwd=/Users/yijunwang/code/prologue`、expected exit `0`：

1. `cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test storage_conformance schema_apply_identity_fence_and_receipt_are_aligned -- --exact --test-threads=1`
2. `cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test plugin_contract schema_apply_uses_runtime_schema_lease_and_current_fence -- --exact --test-threads=1`
3. `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts`
4. `node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024 --types node,vitest packages/sdk/src/host/tauri/adapter.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts`
5. `cargo fmt --manifest-path crates/Cargo.toml --all -- --check`
6. `git diff --check -- crates/prologue-storage/src/schema.rs crates/prologue-storage/tests/storage_conformance.rs crates/prologue-host-tauri/src/lib.rs crates/prologue-host-tauri/tests/plugin_contract.rs packages/sdk/src/host/tauri/adapter.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts`

DoD：CASE-01～09全部有independent assertion；receipt/current lease/private fingerprint/replay relation/error mapping在三层一致；existing command/capability/ACL与public API逐项不变；actual implementation diff只含六条allowlist；fresh scoped review Blocker/P1=`0`。本WO通过只关闭Host alignment blocker，不等于WO-007 lifecycle已实现或default current registry可启动。

## 8. 失败与恢复

实现前若六条source的shape、schema table或central error policy与本WO不一致，零写入并报告`contract_review_required`。首次apply失败由transaction rollback；retained relation损坏不repair；unknown transport outcome仍由新Runtime以current fence显式恢复。连续补丁需要新table/public field/第二fingerprint版本或legacy adopt时立即停止，不扩大allowlist。

writer handoff必须含：六文件scoped diff；CASE-01～09映射；六条命令exit/test count；明确legacy row未改写、commands/ACL/public diff为零；未决问题`[]`。不生成artifact/evidence/result/scratch，不修改WO状态、Item README或roadmap；acceptance与状态同步由主Session串行完成。

## 9. 开工顺序

1. 只读取本WO、ITEM-02 CTR-ITEM-02-007 / BEH-ITEM-02-006 / BEH-ITEM-02-010、六条allowlist source/test，先区分这些path中的existing dirty changes；发现Contract或owner漂移立即零写入报告。
2. 先在Storage冻结transaction顺序、schema-context lease error、target receipt与retained relation validation，并用independent literal完成CASE-01～07 exact test。
3. 再在Tauri handler改为exact `runtime-schema`与canonical private fingerprint，扩existing real typed plugin chain覆盖CASE-09；不得改command/ACL/protocol topology。
4. 最后收紧adapter target receipt validation并覆盖CASE-08；依次运行第7节六条命令，核对actual implementation diff只含六条allowlist。
5. 提交第8节writer handoff给fresh scoped reviewer；Blocker/P1清零且全部DoD通过后才交主Session acceptance。本WO执行者不自行修改Item/roadmap状态或创建commit。
