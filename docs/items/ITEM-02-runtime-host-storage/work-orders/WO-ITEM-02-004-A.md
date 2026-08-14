# WO-ITEM-02-004-A Journal retained append identity

> 本文件是 `WO-ITEM-02-004` 的窄 owner correction：只给同一 physical Journal append 增加 durable retained identity 与 inspection；不解释 event，不改变 Atomic/Lease，也不增加 IPC command。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-004-A` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 已完成前置 | accepted `WO-ITEM-02-004`、`WO-ITEM-02-008` |
| Contract / schema | `CTR-ITEM-02-004` / retained append identity `1`；Host protocol与`journal_append_v1` command ID不变 |
| 直接消费者 | `WO-ITEM-04-005`；其他 Journal caller可继续不携带identity，但不能获得retained replay保证 |
| Final review | `ACCEPT`；Blocker / P1 / P2 = `0 / 0 / 0`；Vitest `24/24`、Storage `5/5`、Plugin `5/5`、strict/source/diff/docs均通过 |

## 1. 功能与目标

为 `JournalStorePort` 增加一个可选、Host-owned 的 retained append identity。携带identity的append把opaque entry与identity row在同一linearization point提交；response丢失或stream继续前进后，caller仍能按同一identity有界检查并恢复原physical receipt。

用户可观察结果：

- first append写一条entry和一条retained identity row；两者只可能同时可见。
- same `(owner namespace, streamKey, idempotencyKey)` + same `inputFingerprint` replay原receipt，entry/offset/fence call均不变化。
- same tuple + changed fingerprint稳定 `IDEMPOTENCY_CONFLICT`，mutation 0。
- `inspectAppend`只返回`absent | committed | conflict`；committed receipt byte-equivalent，stream后来前进不影响lookup。
- retained row损坏、row/entry/receipt关系不一致或只能证明一半时 `STORAGE_CORRUPT`，不猜old/new。

## 2. 必要背景与系统边界

accepted Journal只有physical offset CAS与exact-offset read。它能恢复“已知expected offset”的response loss，却不能在process restart且stream已被其他writer推进后按旧业务identity有界定位receipt。ITEM-04若自行补Memory map、unbounded scan、Atomic side ledger或第二event head，会产生第二storage owner。

本 correction把能力放回physical Journal唯一owner；它仍只看opaque bytes、offset、digest和opaque identity，不读取event ID/sequence/cursor/payload。

### 2.1 唯一 owner

| 事实 | 唯一 owner | 本WO行为 |
|---|---|---|
| Journal Port type | `packages/sdk/src/host/contract.ts` | additive声明identity/inspection exact types |
| JS semantic state | `packages/sdk/src/storage/journal-store.ts` | entry与retained row同gate publish |
| real SQLite state | `crates/prologue-storage/src/journal.rs` | 单transaction entry+row，durable bounded lookup |
| Tauri wire/owner gate | existing adapter + `journal_append_v1` handler | 同一command内`mode="append"|"inspect"`；不扩ACL/manifest |
| canonical event | ITEM-04 | 只消费receipt；本WO不理解bytes |

### 2.2 明确非目标

- 不改 `AtomicStorePort`、Atomic retained rows、LeaseStore、Clock、Runtime lifecycle或SecureContent。
- 不新增 `journal_inspect_*` command、permission、capability、package export、SQLite event table或second ledger。
- 不让Journal解释event ID、logical sequence、cursor、producer intent或payload。
- 不做automatic retry、row eviction、TTL/LRU、unbounded scan、background recovery或migration。
- 不修改Operation/Session/ITEM-04文件。

## 3. 架构位置与调用链

```text
ITEM-04 EventJournalStorePort
→ JournalStorePort.inspectAppend(identity)
   ├─ committed → exact receipt；caller再read exact offset校验opaque bytes
   ├─ absent    → caller按自身fence/sequence规则决定是否首次append
   └─ conflict / corrupt → fail closed
→ JournalStorePort.append({offset, bytes, leaseFence, identity})
→ same Journal transaction/gate:
   retained lookup → fence → offset → digest → publish entry + retained row
→ original Journal receipt
```

`inspectAppend`不取lease、不读Clock、不修改stream；append的retained lookup在fence和offset判断之前，因此same replay不依赖旧fence仍current。首次append仍必须通过current fence与expected offset。

## 4. 技术逻辑

### 4.1 retained state与preimage

identity scope exact为：

```text
(owner namespace digest, streamKey, idempotencyKey)
```

`idempotencyKey`沿accepted Host identifier：safe ASCII `1..256` bytes。`inputFingerprint`必须是lowercase `sha256:<64 hex>`，由caller绑定其完整业务preimage；Journal同时保存并逐字段验证以下append relation，不能只信fingerprint：

```ts
interface JournalAppendIdentityStateV1 {
  readonly schemaVersion: 1;
  readonly inputFingerprint: `sha256:${string}`;
  readonly expectedPhysicalOffset: bigint;
  readonly bytesDigest: `sha256:${string}`;
  readonly receipt: JournalAppendReceipt;
}
```

same fingerprint但offset、bytes digest或receipt relation不同为`STORAGE_CORRUPT`，不是replay。lease fence不进入identity：它是可替换attempt authorization，首次commit保存receipt中实际fence（若有），higher valid fence可以在absent状态接管同一identity，old fence不能首次写。

### 4.2 append控制顺序

1. closed descriptor验证/copy owner、stream、offset、bytes、optional lease与optional identity；invalid为`RUNTIME_OPTIONS_INVALID`且state 0。
2. 若有identity，先按tuple查retained row：same fingerprint+exact stored relation返回原receipt；changed fingerprint=`IDEMPOTENCY_CONFLICT`；corrupt=`STORAGE_CORRUPT`。三者fence/offset/digest publish call 0。
3. absent后才验证current lease fence、expected offset、capacity与stream invariant。
4. 计算copied bytes digest并构造entry/receipt/identity row。
5. JS在同一synchronous gate末尾一次publish；SQLite在同一transaction内insert entry、advance head、insert retained row后commit。任一部分不能证明atomic时整次失败/rollback。
6. 无identity的legacy append保持accepted WO004语义；它不创建retained row，也不能通过inspect恢复。

### 4.3 inspect控制顺序

1. closed验证owner/stream/idempotencyKey/inputFingerprint。
2. lookup exact tuple；不创建stream/row、不取lease、不sample Clock。
3. absent返回frozen `{kind:"absent"}`。
4. fingerprint不同返回frozen `{kind:"conflict"}`；不泄漏stored fingerprint/offset。
5. same fingerprint必须同时验证row、entry、stream、offset、bytes digest、receipt digest；通过才返回frozen `{kind:"committed",receipt}`，否则`STORAGE_CORRUPT`。

### 4.4 capacity与retention

- retained identity row与identity-bearing entry一一对应；JS kernel最多`8192` rows，受accepted entry总数上限自然约束。
- row永久保留，不TTL、不evict、不让旧key复用。full时已有identity仍可replay/inspect；新identity在entry/offset/row零mutation下`STORAGE_UNAVAILABLE`。
- SQLite schema在existing `journal_entries` row additive加入nullable `idempotency_key/input_fingerprint`与owner+stream+key unique index；open-time additive migration在`sqlite.rs`内完成，旧physical-only rows保持null且不能inspect。禁止另建event/identity ledger table；不改变Atomic schema owner。

## 5. Contract

### CTR-ITEM-02-004

**Surface：** additive `JournalStorePort` optional append identity与`inspectAppend`，同一`journal_append_v1` wire mode union。

**输入 / 输出：** accepted physical append input + optional exact `JournalAppendIdentity`返回original `JournalAppendReceipt`；inspection要求owner/stream/exact identity并返回closed `absent/committed/conflict`。

**稳定错误：** `RUNTIME_OPTIONS_INVALID`、`IDEMPOTENCY_CONFLICT`、`SEQUENCE_CONFLICT`、`LEASE_LOST`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE`。

**Mock / 消费方：** deterministic JS kernel + real SQLite/Tauri transaction parity；direct consumer为ITEM-04 canonical event store，legacy consumer保持physical-only append。

**版本：** retained append identity schema `1`；Host protocol `1.0`、capability与command ID/ACL/manifest exact16不变。

```ts
export interface JournalAppendReceipt {
  readonly streamKey: string;
  readonly physicalOffset: bigint;
  readonly digest: string;
  readonly leaseFence?: bigint;
}

export interface JournalAppendIdentity {
  readonly idempotencyKey: string;
  readonly inputFingerprint: `sha256:${string}`;
}

export type JournalAppendInspection =
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "committed"; receipt: JournalAppendReceipt }>
  | Readonly<{ kind: "conflict" }>;

export interface JournalStorePort {
  append(input: Readonly<{
    owner: OwnerScope;
    streamKey: string;
    expectedPhysicalOffset: bigint;
    bytes: Uint8Array;
    leaseFence?: bigint;
    identity?: JournalAppendIdentity;
  }>): Promise<JournalAppendReceipt>;

  inspectAppend(input: Readonly<{
    owner: OwnerScope;
    streamKey: string;
    identity: JournalAppendIdentity;
  }>): Promise<JournalAppendInspection>;

  read(input: Readonly<{
    owner: OwnerScope;
    streamKey: string;
    afterPhysicalOffset?: bigint;
    limit: number;
  }>): Promise<Readonly<{
    entries: readonly Readonly<{
      physicalOffset: bigint;
      bytes: Uint8Array;
      digest: string;
    }>[];
    end: boolean;
  }>>;
}
```

`leaseFence` receipt字段只在first append携带lease时存在；replay/inspect返回原值。`journal_append_v1` wire采用closed `mode:"append"|"inspect"` union；append mode保留existing fields并可加identity，inspect mode只含owner/stream/identity。command ID、capability、permission set仍exact 16，不增加bridge method；TS `inspectAppend`复用existing `bridge.journalAppend`。

错误只使用accepted codes：invalid=`RUNTIME_OPTIONS_INVALID`；changed=`IDEMPOTENCY_CONFLICT`；old fence=`LEASE_LOST`；first offset race=`SEQUENCE_CONFLICT`；capacity=`STORAGE_UNAVAILABLE`；row/entry/receipt mismatch=`STORAGE_CORRUPT`。error context不含key/fingerprint/bytes/owner/offset/lease。

## 6. 行为与边界

- same identity replay优先于fence/offset；但stored relation必须完整，不能用fingerprint掩盖corruption。
- changed fingerprint优先于fence/offset并且mutation 0。
- inspect absent是durable negative proof，因为retained rows不删除；不能把read miss或exception解释为absent。
- bytes在入口copy；stored/returned receipt fresh frozen；caller mutation不改变row或replay。
- owner与stream都是identity scope；跨owner或跨stream相同key互不观察。
- legacy append仍按exact physical semantics，不隐式生成key，也不承诺full-lifetime replay。
- JS kernel只证明semantic parity；SQLite tests证明transaction relation，不能用Memory state冒充真实crash durability。

## 7. 验收设计

### 7.1 exact execution allowlist

```text
packages/sdk/src/host/contract.ts
packages/sdk/src/storage/journal-store.ts
packages/sdk/src/host/tauri/adapter.ts
packages/sdk/test/item-02/journal-lease.contract.test.ts
packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
crates/prologue-storage/src/journal.rs
crates/prologue-storage/src/sqlite.rs
crates/prologue-storage/tests/storage_conformance.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/plugin_contract.rs
```

除这exact十文件外一律禁止。特别禁止Atomic、Lease、manifest/bridge/permission/command registry、ITEM-04、package/API report与新fixture。

### 7.2 focused cases与mutants

在existing test files内增加、不建新matrix：

- JS：first identity append、same replay after later append、changed conflict、inspect absent/committed/conflict、cross-owner/stream、response loss、old fence first deny但committed replay成功、capacity、descriptor/proxy/caller mutation。
- Rust：SQLite entry+row transaction、reopen后inspect/replay、later offset后old identity lookup、changed conflict、corrupt/missing half relation。
- Tauri：same `journal_append_v1` append/inspect wire、owner gate、closed response、malformed response quarantine、command/ACL exact16不变。
- exact 6 relation mutants：drop row、drop entry、rewrite fingerprint、rewrite offset、rewrite bytes digest、rewrite receipt lease/digest；6/6必须被`STORAGE_CORRUPT`或static oracle杀死。

### 7.3 direct gates

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-02/journal-lease.contract.test.ts","packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/host/contract.ts","packages/sdk/src/storage/journal-store.ts","packages/sdk/src/host/tauri/adapter.ts","packages/sdk/test/item-02/journal-lease.contract.test.ts","packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts"]
```

```json
["cargo","test","--locked","--manifest-path","crates/Cargo.toml","-p","prologue-storage","--test","storage_conformance","--","--test-threads=1"]
```

```json
["cargo","test","--locked","--manifest-path","crates/Cargo.toml","-p","tauri-plugin-prologue-host","--test","plugin_contract","--","--test-threads=1"]
```

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const c=fs.readFileSync('packages/sdk/src/host/contract.ts','utf8');const j=fs.readFileSync('packages/sdk/src/storage/journal-store.ts','utf8');for(const q of ['JournalAppendIdentity','JournalAppendInspection','inspectAppend'])if(!c.includes(q)||!j.includes(q))throw new Error(q);for(const q of ['AtomicStorePort','canonical event','EventCursor'])if(j.includes(q))throw new Error(q);"]
```

```json
["git","diff","--check","--","packages/sdk/src/host/contract.ts","packages/sdk/src/storage/journal-store.ts","packages/sdk/src/host/tauri/adapter.ts","packages/sdk/test/item-02/journal-lease.contract.test.ts","packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts","crates/prologue-storage/src/journal.rs","crates/prologue-storage/src/sqlite.rs","crates/prologue-storage/tests/storage_conformance.rs","crates/prologue-host-tauri/src/lib.rs","crates/prologue-host-tauri/tests/plugin_contract.rs"]
```

### 7.4 Definition of Done

- [x] exact十文件，无越界diff。
- [x] Port、JS、SQLite、Tauri对同identity/receipt/inspection关系一致。
- [x] append+row同linearization point；same replay在stream前进/reopen后仍返回原receipt。
- [x] changed/corrupt/old fence/capacity/error precedence与零mutation通过。
- [x] command/capability/permission exact16不变；Atomic/Lease行为与source零改动。
- [x] 两个Vitest、strict TS、两个Cargo、source gate、diff gate全部exit 0。

## 8. 失败与恢复

| fence | durable inspection | 唯一结果 |
|---|---|---|
| validation前 | 无row/entry | 修input；不重试unknown |
| identity absent、fence前 | absent | same identity可在current fence首次append |
| transaction before commit crash | row/entry都absent | same identity首次append |
| transaction commit后receipt丢失 | committed row+entry exact | inspect/replay原receipt |
| stream随后前进 | old committed row仍在 | O(1) lookup原receipt |
| row或entry半缺/关系漂移 | corrupt | `STORAGE_CORRUPT`，禁止append |
| changed fingerprint | existing row | `IDEMPOTENCY_CONFLICT`，禁止append |

任何exception、transport timeout或plan不是commit verdict；只有retained row与entry exact relation可证明committed。

## 9. 开工顺序

1. 确认页首`ready / ready`、accepted WO-004/008与exact十文件current owner。
2. 先改Port+JS kernel并跑focused/strict；再改SQLite transaction/reopen proof；最后接同一Tauri command union。
3. 逐项运行第7.3节；对actual diff核对Atomic/Lease/manifest/permission零改动。
4. Terra完成后由Sol独立验收；只有`done/accepted`才能解除WO-ITEM-04-005 execution blocker。
