# WO-ITEM-02-044 generic atomic metadata batch

> 为`WO-ITEM-27-008`提供唯一跨行Storage/Host producer；不是AppData public API。revision 1 fresh A级design review=`REJECT 1/4/0`，revision 2=`REJECT 0/3/1`，revision 3产品Contract=`ACCEPT 0/0/0`；revision 4最小治理纠偏fresh review=`ACCEPT 0/0/0`。revision 5只补写accepted checkpoint所需的roadmap状态allowlist，fresh review=`ACCEPT 0/0/0`，产品Contract与实现不变。实现与reserved-kind correction最终fresh review=`ACCEPT 0/0/0`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Fixture | `ITEM-02` / `ACT-ITEM-02-045` / `CTR-ITEM-02-031` / `BEH-ITEM-02-030` / `FX-ITEM-02-024` |
| 设计修订 | `5` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 设计复核 | revision 3产品Contract、revision 4 governance correction、revision 5 roadmap状态allowlist fresh reviews均`ACCEPT 0/0/0` |
| 实现复核 | 首次`REJECT 0/3/1`与reserved-kind correction前复核所报P1均已关闭；最终fresh review=`ACCEPT 0/0/0` |
| 解锁依据 | focused/full TS、Rust focused/full workspace、strict/typecheck/exact rustfmt、architecture/write-owner/API/docs/diff gates全绿；不改变`RFProductionOwnership/1`、产品source/wire/transaction/error/behavior或产品allowlist |
| 风险 / 完成等级 | `A` / `功能可用：真实Host primitive` |
| 直接前置 | `WO-ITEM-02-003`、`02-009-A`、`02-015-B`、`02-043`、`27-005` |
| 后继 | `WO-ITEM-27-008`；本WO accepted只关闭其foreign batch producer blocker，不自动把008标ready |
| 迁移分类 | `适配复用 + 全新实现`：复用accepted Atomic/SQLite/Tauri owner；Adeptify仅作行为参考，vendor copy=`0` |

## 1. 功能与目标

AppData metadata batch可在一个真实SQLite transaction里全成或全败；回执丢失或重启后可按原operation identity只读inspect，不能靠JS循环、exception或latest猜结果。

非目标：`app-data@1`、AppData table/command/public Port改动、JS loop、null delete、lease、mixed owner/kind/codec、SecureContent、Operation/event、DDL、`sqlite.rs`、public/API/default ACL。delete由AppData写non-null tombstone envelope。

## 2. 必要背景与系统边界

本切片复用已accepted的ordinary Atomic fingerprint、SQLite Atomic表/ledger、Host Clock attestation、Tauri closed bridge、Memory/Fault testing边界与`WO-ITEM-27-005` AppData batch输入。当前缺口是这些单行能力没有一个可被真实Host执行和恢复检查的跨行transaction producer；因此本WO只新增source-internal batch seam，不扩AppData或public surface。

依赖方向：Kernel core只拥有types/symbol/fingerprint；Storage core消费Kernel并拥有transaction；Host adapter实现closed wire与ACL；composition/public均无新增；Memory/Fault testing消费同一Contract且不能冒充reopen证据。禁止core反向依赖Host/AppData。

## 3. 架构位置与调用链

```text
27-005 use case → future 27-008 adapter → hidden atomic companion
→ Tauri bridge → atomic_batch_v1 → prologue-storage atomic batch tx
→ atomic_records + atomic_idempotency → receipt / inspect
```

唯一写owner仍为`prologue-storage` Atomic transaction；Tauri只做attestation/closed decode/dispatch，Memory只做deterministic parity，FaultHost只模拟call-boundary receipt loss。后继27-008只做AppData→generic batch适配，不能复制transaction或恢复关系。

## 4. 技术逻辑

### 4.1 Source-internal surface

`kernel/store.ts`唯一声明下列source类型；它们不从package entrypoint、API Report或`PrologueHost`导出：

```ts
type AtomicDigest = `sha256:${string}`;

export const ATOMIC_BATCH_STORE: unique symbol;

export type AtomicBatchCommitItem<T extends CanonicalStoreData> = Readonly<{
  id: string;
  expectedRevision: number;
  value: Readonly<T>;                 // non-null；delete由上层写tombstone envelope
  inputFingerprint: AtomicDigest;     // ordinary Atomic no-lease fingerprint
}>;

export type AtomicBatchCommitInput<T extends CanonicalStoreData> = Readonly<{
  owner: OwnerScope;
  kind: string;
  codec: CanonicalStoreCodec<T>;
  items: readonly AtomicBatchCommitItem<T>[];
  idempotencyKey: string;
  inputFingerprint: AtomicDigest;     // ordered batch fingerprint
}>;

export type AtomicBatchInspectInput = Readonly<{
  owner: OwnerScope;
  kind: string;
  codecId: string;
  codecVersion: number;
  items: readonly Readonly<{
    id: string;
    expectedRevision: number;
    valueDigest: AtomicDigest;
    inputFingerprint: AtomicDigest;
  }>[];
  idempotencyKey: string;
  inputFingerprint: AtomicDigest;
}>;

export type AtomicBatchItemReceipt = Readonly<{
  ref: ExactRef<string>;
  previousRevision: number;
  revision: number;
  inputFingerprint: AtomicDigest;
  valueDigest: AtomicDigest;
}>;

export type AtomicBatchReceipt = Readonly<{
  schemaVersion: 1;
  inputFingerprint: AtomicDigest;
  items: readonly AtomicBatchItemReceipt[];
}>;

export type AtomicBatchCommitResult =
  | Readonly<{ kind: "committed"; receipt: AtomicBatchReceipt }>
  | Readonly<{ kind: "revision_conflict"; id: string; currentRevision: number }>;

export type AtomicBatchInspection =
  | Readonly<{ kind: "absent"; current: readonly Readonly<{ id: string; fact: AtomicTargetFact }>[] }>
  | Readonly<{ kind: "committed"; receipt: AtomicBatchReceipt }>
  | Readonly<{ kind: "conflict" }>;

export interface AtomicBatchStorePort {
  commitBatch<T extends CanonicalStoreData>(
    input: AtomicBatchCommitInput<T>,
  ): Promise<AtomicBatchCommitResult>;
  inspectBatch(input: AtomicBatchInspectInput): Promise<AtomicBatchInspection>;
}

export type AtomicBatchCapableStore = AtomicStorePort & Readonly<{
  [ATOMIC_BATCH_STORE]: AtomicBatchStorePort;
}>;
```

Commit decoder要求顶层和item均为own enumerable data闭集；items是稠密原生Array、长度`1..100`、ID唯一且顺序有意义。所有item共享top-level owner/kind/codec，value non-null且无lease。codec在caller value的deep-frozen copy上连续encode两次并decode→encode round-trip，三份bytes必须相同且`0..1_048_576` bytes；否则在Clock/bridge/SQL前`RUNTIME_OPTIONS_INVALID`。Inspect不接收codec method或value，只接收exact codec ID/version与digest facts。Memory与Tauri在**同一个**`AtomicStorePort` object上用`enumerable:false, writable:false, configurable:false`挂一个deep-frozen companion，随后freeze store object；getter、第二store wrapper与enumerable capability均禁止。

### 4.2 Exact wire、Rust DTO 与 topology

Bridge仍使用existing protocol envelope；`atomic_batch_v1`的payload只接受以下两个closed分支：

```text
commit request = {
  mode:"commit", owner, kind, codecId, codecVersion,
  items:[{id,expectedRevision,value,inputFingerprint}],
  idempotencyKey,inputFingerprint,
  clock:{wallTimeMs,monotonicMs,clockFingerprint}
}
inspect request = {
  mode:"inspect", owner, kind, codecId, codecVersion,
  items:[{id,expectedRevision,valueDigest,inputFingerprint}],
  idempotencyKey,inputFingerprint
}
```

Wire `value`是canonical padded standard base64 string且non-null；revision/codecVersion是JSON safe integer，Clock沿用ordinary Atomic exact三键number shape，digest为lowercase exact SHA-256。Commit success payload恰好`{kind:"committed",receipt}`；CAS失败恰好`{kind:"revision_conflict",id,currentRevision}`。Inspect payload恰好为`{kind:"absent",current}`、`{kind:"committed",receipt}`或`{kind:"conflict"}`；`current`每项保序且fact只可为`{kind:"absent"}`、`{kind:"live",revision,codecId,codecVersion,valueDigest}`、`{kind:"tombstone",revision,codecId,codecVersion}`。Receipt使用2.1的camelCase闭集；无leaseFence、value、Clock、path、SQL或raw error。

Rust storage新增`AtomicBatchCommitItem`、`AtomicBatchCommit`、`AtomicBatchReceiptItem`、`AtomicBatchReceipt`、`AtomicBatchCommitResult`、`AtomicBatchInspectionItem`与`AtomicBatchInspection`；persisted receipt JSON固定`#[serde(rename_all="camelCase", deny_unknown_fields)]`，schemaVersion=`1`，字段/数组顺序与2.1一致。Host wire decoder先把base64解为owned bytes并重算digest/fingerprint，再借用给Storage；Storage从不接收JS codec object或未验证caller digest。

新增optional explicit-only capability `storage.atomic-batch@1`、permission `prologue-host:storage-atomic-batch`，只绑定`plugin:prologue-host|atomic_batch_v1`。拓扑exact为66 total commands、65 capability-bound commands、20 capabilities；default permission仍exact16，`storage.atomic@1`仍exact ordinary三命令。schema/capability/wire=`1`。

Memory capability truth同样冻结：`storage.atomic-batch@1`加入code-unit排序的`MEMORY_HOST_CAPABILITY_IDS`与`MemoryHostCapabilityId`，handshake只在options明确选中时广告该ID及唯一command；它与`storage.atomic@1`独立，合法MemoryHost可只选择required `clock.monotonic@1`加batch capability而不选择ordinary Atomic。hidden companion对每个合法MemoryHost都挂在同一个atomicStore object上，避免用property existence泄露/伪造capability truth；两方法先完成4.1 exact source validation，再按`RUNTIME_NOT_READY → owner → HOST_CAPABILITY_MISSING`进入batch kernel。ready但未选中batch capability时必须`HOST_CAPABILITY_MISSING`，Clock/backend/state effect=0；不得回退检查或要求`storage.atomic@1`。选中batch但未选中ordinary Atomic时batch正向/inspect成立，ordinary get/list/commit仍沿既有`STORAGE_UNAVAILABLE`语义。

### 4.3 Canonical fingerprint

每项先用accepted ordinary no-lease frame重算：`prologue-atomic-commit-v1\0` + fixed-key JSON（`leaseKey:null,leaseFence:null`）；item caller fingerprint必须相等。Batch preimage逐字节为UTF-8：

```text
prologue-atomic-batch-commit-v1\0{"ownerDigest":<JSON string>,"kind":<JSON string>,"codecId":<JSON string>,"codecVersion":<base10 JSON integer>,"itemCount":<base10 JSON integer>,"items":[{"id":<JSON string>,"expectedRevision":<base10 JSON integer>,"valueDigest":<JSON string>,"inputFingerprint":<JSON string>},...]}
```

固定key order如上；无空白；string使用ECMAScript/serde_json等价JSON escaping；整数禁止`-0`、指数、小数或前导零；items严格保持caller顺序。batch preimage不含idempotencyKey、Clock或value bytes。`FX-ITEM-02-024`固定下列完整666-byte UTF-8 literal（其中展示的`\0`代表tag后的单一NUL byte，除此之外无换行或空白）：

```text
prologue-atomic-batch-commit-v1\0{"ownerDigest":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","kind":"app-data-header","codecId":"app-data-header-v1","codecVersion":1,"itemCount":2,"items":[{"id":"collection:a","expectedRevision":0,"valueDigest":"sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","inputFingerprint":"sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"},{"id":"collection:b","expectedRevision":2,"valueDigest":"sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee","inputFingerprint":"sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"}]}
```

其digest必须为`sha256:1bfadb0306ee17c17772b22bcfb191b8c3282086af889434f2145c5365d2d7ed`；TS与Rust均直接持有literal bytes和expected digest做独立oracle，禁止由candidate生成expected。

### 4.4 Error priority 与 commit linearization

优先级固定为：source closed decode/codec determinism/fingerprint失败→`RUNTIME_OPTIONS_INVALID`，且Clock/bridge=0；随后lifecycle→owner→capability→command，沿用`RUNTIME_NOT_READY`、`RUNTIME_IDENTITY_REJECTED`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`；Rust exact wire/base64/fingerprint失败仍为`RUNTIME_OPTIONS_INVALID`，owner attestation失败为`RUNTIME_IDENTITY_REJECTED`，Host clock fingerprint不匹配为`CLOCK_UNSAFE`。只有commit带Clock；inspect无Clock。

Storage复用`atomic_records + atomic_idempotency`，operation固定`atomic-batch-commit-v1`，不改DDL/第二表/writer。一个`BEGIN IMMEDIATE`内按以下顺序执行：

1. 以owner+operation+key查retained ledger；same fingerprint完整验证receipt/current relation后返回原receipt，different fingerprint=`IDEMPOTENCY_CONFLICT`。这一分支早于durable mutation Clock与CAS；因此same-key replay可在同attested fingerprint但wall/monotonic回退时成功，Host fingerprint不匹配仍不会绕过Host attestation。
2. 无ledger才调用`assert_mutation_clock`；失败=`CLOCK_UNSAFE`且transaction回滚。
3. 按输入顺序读取并验证全部CAS，不写任何record/ledger。首个不匹配返回`revision_conflict{id,currentRevision}`；row missing时currentRevision=0。该transaction回滚Clock upsert，loser durable effect=0。
4. 全CAS通过后先在内存准备全部receipt，再按输入顺序upsert全部records，最后insert一条batch ledger并commit；任一SQL/trigger/serialize失败回滚records、Clock与ledger。不写per-item ordinary `operation='commit'` ledger。

稳定错误闭集为`RUNTIME_OPTIONS_INVALID|RUNTIME_NOT_READY|RUNTIME_IDENTITY_REJECTED|HOST_CAPABILITY_MISSING|HOST_COMMAND_MISSING|HOST_TRANSPORT_UNAVAILABLE|HOST_RESPONSE_INVALID|CLOCK_UNSAFE|IDEMPOTENCY_CONFLICT|STORAGE_CORRUPT|STORAGE_UNAVAILABLE`；CAS只走closed success-union，不新增public error code。

### 4.5 Inspect relation、FaultHost 与 concurrency

Inspect使用一个SQLite `BEGIN DEFERRED` read transaction。ledger absent时只有**每项均可证明仍是pre-state**才返回`absent(current)`：expectedRevision=0必须row absent；expectedRevision>0必须row存在且revision恰等于expectedRevision（live或tombstone均可）。任一row revision小于expected、expected>0却missing、revision等于target=`expected+1`、高于target、或items混合pre/target/later，一律`STORAGE_CORRUPT`；transaction原子性意味着合法commit不可能留下records而缺batch ledger。ledger present但fingerprint不同返回`conflict`。matching ledger必须decode exact schema/ordered items，并逐项满足receipt previous=expected、revision=expected+1、fingerprint/digest/ID/kind一致；current missing/低于receipt revision为corrupt，等于receipt revision必须是live且codec/digest一致，高于receipt revision允许later mutation。Inspect不写、不采Clock、不自动replay/repair。

FaultHost复用existing `atomic.commit.before-call`与`atomic.commit.after-commit-before-receipt`两点，occurrence计数由ordinary commit与**真正committed的**batch commit共同推进。若delegate store含batch companion，wrapper必须先创建自己的atomicStore object，再以相同hidden descriptor挂新frozen companion：batch before point与ordinary commit共用现有`gateBefore`；batch delegate fulfilled后只有`result.kind === "committed"`才进入after gate、推进`reached`并可能丢失receipt，`revision_conflict`必须原样返回且`reached`不变，delegate rejection同样原样抛出且不推进。`inspectBatch`只读透传delegate companion；禁止直接复用delegate companion identity绕过fault或在inspection上注入fault。delegate无companion时wrapper也不伪造。必须有armed after-point + CAS conflict oracle：冲突不fire且`reached=0`，后续首个committed batch仍可命中该point。

two-connection exact cases：same owner/key/fingerprint时一方提交N records+one batch ledger+one durable Clock fact，另一方ledger-first replay，双方得到byte-equivalent committed receipt且第二方Clock/CAS=0；different keys但same facts/expected revisions时一方committed，另一方在序列化后先通过Clock验证、于输入顺序第一项返回`revision_conflict`，其Clock upsert随transaction回滚，loser record/ledger durable effect=0。最终只有N target records、winner的一条batch ledger和一条owner Clock row。

27-005的`AppDataAtomicHeaderBatchV1`顶层仍仅`owner,items`，每项仍携带相同用户command `idempotencyKey`和各自ordinary Atomic fingerprint。未来27-008 adapter必须closed-validate`items.length>=1`且所有item key逐字相同，再取共同key作为generic batch key；禁止只读第一项、修改27-005 application Port或逐行fallback。

## 5. Contract

### CTR-ITEM-02-031

- **Surface：** 本页4.1的source-internal hidden symbol/Port/input/result、4.2的single command/wire/persisted DTO/topology、4.3的fingerprint bytes、4.4的error/linearization及4.5的inspection/fault/concurrency关系；不进入`PrologueHost`、package entrypoint或API Report。
- **输入 / 输出：** 同owner/kind/codec的`1..100`个ordered non-null items与一个batch operation identity → closed `committed(receipt)|revision_conflict(id,currentRevision)`；digest-only inspection → `absent(current[])|committed(receipt)|conflict`。Receipt为schemaVersion 1、batch fingerprint与ordered item receipts。
- **稳定错误：** `RUNTIME_OPTIONS_INVALID|RUNTIME_NOT_READY|RUNTIME_IDENTITY_REJECTED|HOST_CAPABILITY_MISSING|HOST_COMMAND_MISSING|HOST_TRANSPORT_UNAVAILABLE|HOST_RESPONSE_INVALID|CLOCK_UNSAFE|IDEMPOTENCY_CONFLICT|STORAGE_CORRUPT|STORAGE_UNAVAILABLE`；CAS只走closed result，不新增error code。
- **Mock / 消费方：** MemoryHost证明deterministic contract/capability honesty，FaultHost证明boundary response loss，真实Tauri/SQLite证明Host attestation、transaction、reopen与two-connection；唯一当前产品消费者是`WO-ITEM-27-008`。
- **版本：** schema/capability/wire=`1`。改变hidden symbol、input/result闭集、fingerprint、receipt/relation、transaction owner、capability/command/ACL或把surface公开均需重新做A 级Contract review。

## 6. 行为与边界

正常路径全CAS后一次提交全部records和one batch ledger；same-key replay只在Host attestation通过后ledger-first返回原receipt。失败路径在任何partial write前拒绝或整transaction回滚；CAS conflict是closed result，不是after-commit receipt。恢复只允许`inspectBatch`读取同一operation identity和durable relation，不能自动重放、repair或补偿删除。Memory、FaultHost与fixture不构成真实Host restart/security evidence。

本WO不改变ordinary Atomic、AppData Port/table/command、public/package/API Report、default ACL、DDL、lease/null-delete或任何第二writer。后继必须全量验证每项用户key一致后才能提升共同batch key。

## 7. 验收

### 允许文件

除本页五份ITEM-02文档外，governance correction只允许`docs/product/architecture.md`在`RFProductionOwnership/1`的`atomic-store-primitive.sinkSymbols`增加`packages/sdk/src/kernel/store.ts#AtomicBatchStorePort.commitBatch`；不得改其他root/family/boundary。协调者状态同步另只允许`docs/items/ITEM-01-repository-governance/roadmap.md`更新本WO在“当前直接前置”、current摘要与最终accepted日志中的状态、验证数字和后继解锁事实，不得改其他Item、里程碑、Artifact裁决或产品Contract。产品实施allowlist仅为：

```text
packages/sdk/src/kernel/{store.ts,atomic-commit-fingerprint.ts}
packages/sdk/src/storage/atomic-store.ts
packages/sdk/src/host/{manifest.ts,tauri/bridge.ts,tauri/adapter.ts}
packages/sdk/src/testing/{memory-host.ts,fault-host.ts,item-02-contract-suite.ts}
packages/sdk/test/fixtures/item-02/{atomic-batch-v1.json,host-handshake-v1.json,mutation-recovery-inspection-v1.json}
packages/sdk/test/item-02/{atomic-batch.contract.test.ts,atomic-store.contract.test.ts,fault-host.contract.test.ts,handshake.test.ts,memory-host.contract.test.ts,memory-host.honesty.test.ts,mutation-recovery-inspection.contract.test.ts,runtime-handshake-request.test.ts,runtime-host-parity.test.ts,tauri-host-adapter.contract.test.ts}
crates/prologue-host-contract/src/lib.rs
crates/prologue-host-contract/tests/{protocol_v1.rs,fixtures/protocol-v1.bundle.json}
crates/prologue-storage/src/{lib.rs,atomic.rs,atomic_batch.rs}
crates/prologue-storage/tests/{atomic_batch.rs,storage_conformance.rs}
crates/prologue-host-tauri/{build.rs,src/lib.rs,src/storage.rs}
crates/prologue-host-tauri/permissions/{storage-atomic-batch.toml,schemas/schema.json,autogenerated/reference.md,autogenerated/commands/atomic_batch_v1.toml}
crates/prologue-host-tauri/tests/{item_02_atomic_batch.rs,plugin_contract.rs}
```

拓扑计数机械更新另只允许下列existing tests把65/64/19改为66/65/20，不得改行为、membership、order或default16：

```text
packages/sdk/test/item-03/model-network-host-port.test.ts
crates/prologue-host-tauri/tests/{item_03_model_network.rs,item_03_network_address.rs,item_03_planted_resolver.rs,item_03_route_profile.rs,item_04_result_resource.rs,item_04_session.rs,item_10_authorization_grant.rs,item_10_dispatch_fence.rs,item_12_sandbox_lease.rs,item_13_execute_program.rs,item_13_file_mutation_queue.rs,item_13_file_write.rs,item_13_patch_bind.rs,item_13_patch_heave.rs,item_13_patch_held_path.rs,item_13_patch_lease_capture.rs,item_13_patch_lock.rs,item_13_patch_next.rs,item_13_patch_preflight.rs,item_13_patch_proposal.rs,item_13_patch_queue_match.rs,item_13_patch_result_snapshot.rs,item_13_patch_scan.rs,item_13_patch_seal.rs,item_13_patch_swap.rs,item_13_patch_write_path.rs,item_13_staged_patch.rs,item_16_checkpoint_capture.rs,item_16_checkpoint_lookup.rs,item_16_checkpoint_snapshot.rs,item_24_secret_scan.rs}
crates/prologue-storage/tests/{item04_storage_attach.rs,model_network_dispatch_claim.rs,model_network_dispatch_promote.rs,secure_use_token_consume.rs}
```

Accepted 后基线维护（2026-08-31）：本 WO 新增 `atomicBatch` 后，`BRIDGE_METHOD_NAMES` 的 accepted exact count 已从 `65` 变为 `66`；`packages/sdk/test/item-03/model-network-host-port.test.ts` 同样直接读取该数组，但此前遗漏了这条机械同步。现只把该 test-only literal count 从 `65` 修正为 `66`；这是 C 级基线纠偏，不改变 Host bridge、ModelNetwork、Atomic Batch、Contract、public/API 或运行时行为。

### 验收场景、命令与 DoD

`FX-ITEM-02-024`和真实Rust tests必须覆盖：第二行SQLite trigger abort后第一行/ledger/Clock durable facts全absent；same-key/same-fingerprint replay先于durable坏Clock与CAS并返回byte-equivalent receipt；retained same-key/same-fingerprint配**错误Host `clockFingerprint`**必须`CLOCK_UNSAFE`且Storage/CAS/durable Clock effect=0，换为正确fingerprint但wall/monotonic回退时才允许ledger-first committed replay；same key不同fingerprint conflict；file DB reopen replay+inspect committed；two-connection分别覆盖same-key双committed replay与different-key committed+first-input-order revision_conflict，验证loser transaction Clock/record/ledger全回滚；inspect覆盖全pre-state absent、expected>0 missing/rollback、单项target、全target、mixed pre/target、later revision、matching ledger later revision与malformed/half relation；duplicate ID、101 items、extra keys、noncanonical base64、unsafe integer、reserved kind全部zero write。mixed owner/kind/codec无法由4.1单一top-level source形状表达，wire extra per-item metadata必须closed拒绝。FaultHost复用existing atomic point，覆盖batch after-commit-before-receipt后只inspect、不自动重放，以及armed after-point下CAS conflict不计数且后续committed仍触发。Memory覆盖batch capability正向、未选中时manifest/调用双重honesty、只选batch不选ordinary Atomic仍可工作，并证明缺capability时Clock/backend/state=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/atomic-batch.contract.test.ts packages/sdk/test/item-02/mutation-recovery-inspection.contract.test.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts packages/sdk/test/item-02/fault-host.contract.test.ts packages/sdk/test/item-02/memory-host.contract.test.ts packages/sdk/test/item-02/memory-host.honesty.test.ts --maxWorkers=1 --fileParallelism=false
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-host-contract --test protocol_v1 -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test atomic_batch -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_02_atomic_batch -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test plugin_contract storage_atomic_batch_capability_is_optional_and_closed -- --exact --test-threads=1
rustfmt --edition 2024 --config skip_children=true --check crates/prologue-host-contract/src/lib.rs crates/prologue-host-contract/tests/protocol_v1.rs crates/prologue-storage/src/lib.rs crates/prologue-storage/src/atomic.rs crates/prologue-storage/src/atomic_batch.rs crates/prologue-storage/tests/atomic_batch.rs crates/prologue-host-tauri/build.rs crates/prologue-host-tauri/src/lib.rs crates/prologue-host-tauri/src/storage.rs crates/prologue-host-tauri/tests/item_02_atomic_batch.rs crates/prologue-host-tauri/tests/plugin_contract.rs
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest packages/sdk/src/kernel/store.ts packages/sdk/src/kernel/atomic-commit-fingerprint.ts packages/sdk/src/storage/atomic-store.ts packages/sdk/src/host/manifest.ts packages/sdk/src/host/tauri/bridge.ts packages/sdk/src/host/tauri/adapter.ts packages/sdk/src/testing/memory-host.ts packages/sdk/src/testing/fault-host.ts packages/sdk/src/testing/item-02-contract-suite.ts packages/sdk/test/item-02/atomic-batch.contract.test.ts packages/sdk/test/item-02/atomic-store.contract.test.ts packages/sdk/test/item-02/fault-host.contract.test.ts packages/sdk/test/item-02/memory-host.contract.test.ts packages/sdk/test/item-02/mutation-recovery-inspection.contract.test.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02 --maxWorkers=1 --fileParallelism=false
cargo test --locked --manifest-path crates/Cargo.toml --workspace --all-targets -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

DoD：上述A门通过；fresh implementation review Blocker/P1=`0/0`；diff严格落在allowlist；receipt/inspect与Memory/Tauri parity成立；无DDL/public/API/default ACL/AppData改动。任何需要第二表、lease、null delete、mixed batch、new error或27-005 Port变化时停止并先修Contract。失败或回执不确定只保留durable facts并由inspect对账；不得补偿删除、retry或repair。

## 8. 失败与恢复

实现若需要第二表、第二writer、DDL/`sqlite.rs`、public/API、default ACL、AppData Port变化、new error、lease、null delete或mixed batch，立即停止并回到Contract；不得用兼容wrapper、JS循环或per-item ledger绕过。测试失败时先确认source/wire/transaction哪一层偏离，不连续叠补丁。真实Host回执不确定只以retained ledger + relation做read-only inspection；`absent`、`conflict`、`STORAGE_CORRUPT`均不得自动retry、repair或删除事实。

回滚以本WO单一checkpoint为边界：移除新增batch command/capability/companion与独立`atomic_batch.rs`，恢复机械拓扑计数；ordinary Atomic表、ledger、command、ACL和既有数据无需迁移或回滚。

## 9. 开工顺序

1. 先实现Kernel source类型、hidden symbol与独立batch fingerprint，并用666-byte literal锁定TS bytes。
2. 在Storage owner实现单transaction commit/inspect与Rust focused tests，不改DDL/`sqlite.rs`。
3. 加Host contract/wire DTO与Tauri handler，在进入Storage前完成owner、capability、Clock与fingerprint attestation。
4. 接入manifest、optional ACL、generated schema/reference，并只机械更新冻结拓扑计数。
5. 在Memory同一store object挂capability-gated companion，再在FaultHost自己的wrapper store上挂committed-only after gate companion。
6. 运行focused TS/Rust、strict/rustfmt、full item/workspace、architecture/write-owner/API/docs/diff gates。
7. fresh A级implementation review清零Blocker/P1后，由协调者同步WO/README/roadmap并创建accepted checkpoint。
