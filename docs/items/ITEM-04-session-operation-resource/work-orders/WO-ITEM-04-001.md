# WO-ITEM-04-001 Session core domain

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件、第 2.1 节列出的 accepted source 与本任务创建的 fixture/test；不得从聊天、历史实现、相邻 Work Order 或产品文件猜语义。

> **后置 source-conformance amendment：** 本任务验收时 Domain type-import Host receipt/ref/owner的历史实现边界，由 `WO-ITEM-04-001-A` 在 accepted `WO-ITEM-02-002-D` 后取代：ref/owner改从kernel import，destroyed branch改为 Domain-owned `SessionKeyDestructionProof`。001-A accepted后，本文旧 `SecureContentDestroyReceipt` / `receipt` shape与Host import allowlist不再是 current source truth。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-001` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 已完成前置 | `WO-ITEM-02-001`、`WO-ITEM-02-003`、`WO-ITEM-02-005` 均 `done`；同 Item 纯前置 `WO-ITEM-04-003-A` 已 `done`且与本任务无 source/write 冲突 |
| 冻结设计版本 | ITEM-04 plan `1.0.0-rc.3`；contract `1.0.0-rc.3`；behavior `1.0.0-rc.3` |
| Work Order 设计版本 | `session-core-rc.4`；只修正只读验收入口与 zero-drift preflight |

独立切片 [`WO-ITEM-04-001-C`](./WO-ITEM-04-001-C.md) 已验收 `SessionPersistence` 二字面。独立切片 [`WO-ITEM-04-001-D`](./WO-ITEM-04-001-D.md) 已验收 `SessionState` 四字面。本页状态不变。不得把 011 整页标 ready。

## 1. 功能与目标

交付 Session 的唯一纯 Domain core，使 App 在不暴露 owner、密钥、Store 或系统时间的前提下，能够得到 owner-bound、immutable、可供后续 CAS repository 持久化的 Session record，并能以同一状态机提出 archive/restore/key-first purge transition。

用户结果：encrypted Session 永远携带 Host-issued opaque SecureContent key ref，ephemeral Session 明确无 key；active/archived 可逆，purge 不可逆；P0 snapshot 的 metadata 初值在所有 Runtime/Mock 中 byte-stable。跨 owner、非法状态、过期 revision 或不确定 key-destroy 证据不会产生可提交的新 record。

**本次唯一交付：**

- `packages/sdk/src/session/domain/session.ts`：pure create、transition 与 P0 snapshot projector；
- `packages/sdk/test/fixtures/item-04/session-lifecycle-v1.json`（`FX-ITEM-04-001`）：closed literal lifecycle oracle；
- `packages/sdk/test/item-04/session-domain.test.ts`：focused contract/state/security test与独立 hash/transition oracle。

## 2. 必要背景与系统边界

Session 是 Operation、ResultResource、AppData ref 与恢复状态的共同 owner anchor。若 core record 接受 caller owner、把 encrypted 降级为无 key、在 Domain 内读取系统 clock、自己保存 idempotency/CAS 状态，后续 repository 即使“测试通过”也会在错误 owner 或不确定 purge 状态上持久化第二真相。

### 2.1 唯一允许读取的 accepted source

以下 source 均由页首 done Work Order 验收；实现开始前逐 path 运行 SHA-256。任一缺失、digest/signature 漂移或对应 WO 不再为 `done`，本任务零产品写入并报告 `contract_review_required`，不得复制替代 type/hash/validator/Port：

| Path | Accepted owner / 本任务只消费 | SHA-256 |
|---|---|---|
| `packages/sdk/src/kernel/identity.ts` | WO-ITEM-02-001；`RuntimeIdentity`、`validateAppIdentity`、`deriveOwnerNamespaceDigest` | `813462ee1978f1af5e4ee858f40644e539cbec0a195ea5f855a5d02fd29834fc` |
| `packages/sdk/src/kernel/sha256.ts` | WO-ITEM-02-001；唯一 `sha256Digest(Uint8Array)` | `09a9e4645d8f60a6f879fc4934e499c4f848a3727b8682de2b2bec775f4755fc` |
| `packages/sdk/src/host/contract.ts` | WO-ITEM-02-002/002-A/005 accepted type source；`ExactRef`、`OwnerScope`、`SecureContentDestroyReceipt` only | `6fbb57cc64b0d396b3afc4199ce5fa56f0e9cfb69f64cad923c772fb284384fa` |
| `packages/sdk/src/storage/atomic-store.ts` | WO-ITEM-02-003；CAS/idempotency durable owner boundary，禁止 import | `d597793093553a40bf0118b958f1f93aa86b91a697e126b8ee216eec2f30b5d1` |
| `packages/sdk/src/host/secure-content.ts` | WO-ITEM-02-005；write/destroy authority boundary，禁止 import/call | `033b325141160ff71355ec1c84bf41e4ca30798a78feec64b2aa57edd7166e54` |

直接 source contract 版本为 ITEM-02 contract `1.0.0-rc.17` / behavior `1.0.0-rc.12`。本任务可以 type/value import前三行明示 symbol；后两行只定义 handoff boundary，不能进入 production import graph。

### 2.2 Owner 与下游

- ITEM-02 唯一认证/mint Runtime identity、派生 owner namespace、声明 shared `ExactRef<K>`、执行 AtomicStore CAS/idempotency和SecureContent destroy。
- 本任务唯一拥有 Session core record、Session state transition与P0 default metadata projection；它不把 TypeScript shape 宣称为 Host authentication。
- `WO-ITEM-04-002` 后续把 public command + current Runtime identity + accepted clock fact编排成本任务的pure proposal，再由 owner-bound repository以CTR-ITEM-02-003 CAS/idempotency提交。
- `WO-ITEM-04-012-A` 消费 core state建立directory/archive/purge preview；`WO-ITEM-04-012-B` 在独立文件中追加P1 metadata，不修改本任务的P0 projector。
- `WO-ITEM-04-014-A` 才把 `SessionState`、`SessionPersistence`、`SessionSnapshot` 绑定到公开 package facade。当前任务不得改 entrypoint/API Report。
- ITEM-03/05/08/10/27/30 只能经application/public API消费Session snapshot/ref，不得deep import本Domain或持有record/repository。

### 2.3 明确非目标

- 不实现 `SessionApi`、repository、AtomicStore codec、idempotency ledger、list/cursor、purge preview/receipt、cleanup、event或recovery executor。
- 不调用Host、SecureContent、Store、Clock、Provider、Tool、文件、网络、Keychain；不读取`Date`、`performance`、timer、random、environment、process或path。
- 不生成Session ID/key；`sessionId`、accepted wall-time fact与Host-issued key ref由后续application注入。
- 不实现P1 title/tags/favorite validation/mutation/filter，不包含Thread/Project/Journey/Card/Tab/draft/split-view/status-bar对象。
- 不为session/secure-content重新声明generic `ExactRef`、Runtime identity、SHA-256、Host error factory或第二ref owner。

## 3. 架构位置与调用链

完整调用链与本任务落点如下；只有标为“本任务”的三个pure步骤可实现：

```text
App adapter
→ runtime.sessions.create / setArchiveState / purge             # future public facade
→ Session application service                                   # WO-ITEM-04-002/012-A
   ├─ derive current RuntimeIdentity/OwnerScope                   # accepted ITEM-02
   ├─ get accepted ClockReading.wallTimeMs                        # future application fact
   ├─ encrypted create: SecureContentHostPort.write               # accepted ITEM-02 authority
   ├─ createSessionCore / transitionSessionCore                   # 本任务，pure proposal
   ├─ AtomicStore repository commit(expectedRevision,key,fp)      # future repository; sole CAS/idempotency owner
   └─ encrypted purge: SecureContent.destroy → verified receipt   # accepted Host authority
→ projectP0SessionSnapshot                                       # 本任务，pure safe projection
→ immutable snapshot / mutation or purge receipt                 # future facade
→ canonical event                                                # later ITEM-04 journal owner
```

| 组件 | 输入 → 输出 | 可观察副作用 |
|---|---|---|
| `createSessionCore` | unknown closed create input → frozen `SessionCoreRecord` 或 closed error verdict | 无；不分配外部ID/key/time，不写Store |
| `transitionSessionCore` | Runtime identity + current record + expected revision + closed command + accepted updated time → revision+1 frozen proposal或closed error | 无；不是commit receipt，不选并发winner |
| `projectP0SessionSnapshot` | Runtime identity + non-purged owner-bound record → safe immutable snapshot | 无；purged/cross-owner按not-found |
| `session-lifecycle-v1.json` | design-frozen JSON values → literal expected record/snapshot/error | oracle only；无函数/secret/path/body |
| `session-domain.test.ts` | fixture + test-built descriptor/Proxy/race inputs → exact assertions | 无production mutation；Node crypto只作test oracle |

## 4. 技术逻辑

### 4.1 Exact source API 与 export 边界

`session.ts` source exports恰好为下列types/functions；不得额外exportconstant/helper/class/default：

```ts
export type SessionState = "active" | "archived" | "purging" | "purged";
export type SessionPersistence = "ephemeral" | "encrypted";

export interface SessionSnapshot {
  readonly ref: ExactRef<"session">;
  readonly state: Exclude<SessionState, "purged">;
  readonly persistence: SessionPersistence;
  readonly title?: string;
  readonly tags: readonly string[];
  readonly favorite: boolean;
  readonly metadataFingerprint: `sha256:${string}`;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly keyScopeRef?: ExactRef<"secure-content">;
}

export interface SessionCoreRecord {
  readonly schemaVersion: 1;
  readonly owner: OwnerScope;
  readonly ownerNamespaceDigest: `sha256:${string}`;
  readonly ref: ExactRef<"session">;
  readonly state: SessionState;
  readonly persistence: SessionPersistence;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly keyScopeRef?: ExactRef<"secure-content">;
}

export interface CreateSessionCoreInput {
  readonly runtimeIdentity: RuntimeIdentity;
  readonly sessionId: string;
  readonly persistence: SessionPersistence;
  readonly createdAtMs: number;
  readonly keyScopeRef?: ExactRef<"secure-content">;
}

export type SessionKeyDisposition =
  | Readonly<{ readonly kind: "not-required" }>
  | Readonly<{ readonly kind: "destroyed"; readonly receipt: SecureContentDestroyReceipt }>
  | Readonly<{ readonly kind: "unknown" }>;

export type SessionStateCommand =
  | Readonly<{ readonly kind: "set-archive-state"; readonly targetState: "active" | "archived" }>
  | Readonly<{ readonly kind: "begin-purge" }>
  | Readonly<{ readonly kind: "finish-purge"; readonly keyDisposition: SessionKeyDisposition }>;

export interface TransitionSessionCoreInput {
  readonly runtimeIdentity: RuntimeIdentity;
  readonly record: SessionCoreRecord;
  readonly expectedRevision: number;
  readonly command: SessionStateCommand;
  readonly updatedAtMs: number;
}

export interface ProjectP0SessionSnapshotInput {
  readonly runtimeIdentity: RuntimeIdentity;
  readonly record: SessionCoreRecord;
}

export type SessionDomainErrorCode =
  | "SESSION_INVALID" | "SESSION_NOT_FOUND" | "REVISION_CONFLICT"
  | "INVALID_TRANSITION" | "PURGE_UNCERTAIN";

export type SessionDomainResult<T> =
  | Readonly<{ readonly status: "ok"; readonly value: Readonly<T> }>
  | Readonly<{ readonly status: "error"; readonly code: Exclude<SessionDomainErrorCode, "REVISION_CONFLICT"> }>
  | Readonly<{ readonly status: "error"; readonly code: "REVISION_CONFLICT"; readonly currentRevision: number }>;

export function createSessionCore(input: unknown): SessionDomainResult<SessionCoreRecord>;
export function transitionSessionCore(input: unknown): SessionDomainResult<SessionCoreRecord>;
export function projectP0SessionSnapshot(input: unknown): SessionDomainResult<SessionSnapshot>;
```

`SessionState`、`SessionPersistence`、`SessionSnapshot` 是future public type source，但当前仍未发布；其余symbol永久internal。所有返回的verdict/value/nested object/array均为fresh recursively frozen copy，不能alias input或前一次结果。

Production imports exact allowlist：

```text
../../kernel/identity.js       # validateAppIdentity, deriveOwnerNamespaceDigest; RuntimeIdentity type
../../kernel/sha256.js         # sha256Digest only
../../host/contract.js         # ExactRef, OwnerScope, SecureContentDestroyReceipt types only
```

### 4.2 Closed descriptor/value validation

三个function在一个outer `try` boundary内finite settle且never throw。统一reader只接受prototype exact `Object.prototype`、own string keys、own enumerable data descriptor；array/class/null/inherited/accessor/symbol/missing/extra/explicit `undefined` optional、Proxy trap或任意coercion全部返回fresh frozen `SESSION_INVALID`，getter执行次数必须为0。

Validation与copy顺序固定：

1. 捕获outer descriptors，不读取getter；按expected semantic key读取data values，而非依赖enumeration order。
2. Runtime identity outer keys exact `app,ownerSubjectId,runtimeInstanceId,namespaceDigest`；nested App交accepted `validateAppIdentity`并copy；owner/runtime instance遵循ITEM-02 Host-attested safe ASCII `1..256`；namespace是lowercase canonical digest且必须等于accepted `deriveOwnerNamespaceDigest({appId,ownerSubjectId})`。这里只证明结构/binding，不提升authentication strength。
3. `sessionId`和`ExactRef.id` exact regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`且UTF-8 `1..256` bytes；不trim，拒绝slash/backslash/whitespace/control/Unicode。
4. ref是plain exact `{kind,id,revision}`；Session kind exact `session`，key kind exact `secure-content`；revision是primitive integer `1..2147483647`且拒绝`-0`。
5. time是primitive integer `0..Number.MAX_SAFE_INTEGER`且拒绝`-0`；transition要求`updatedAtMs >= record.updatedAtMs >= record.createdAtMs`。
6. `SessionCoreRecord` exact keys依state/persistence决定：ephemeral任何state均无`keyScopeRef`；encrypted active/archived/purging必须有key ref；encrypted purged必须无key ref。`ownerNamespaceDigest`必须与record owner重算一致。
7. transition/project的current Runtime owner必须与record `owner`及namespace完全相等。valid record但owner mismatch只返回`SESSION_NOT_FOUND`，不返回ref/revision/state/key/context。

错误输入不产生partial record/ref/snapshot；catch不能返回raw `TypeError`、accepted ITEM-02 error、message、stack或input fragment。

### 4.3 Create 与 P0 projection

`createSessionCore`必须：

1. 完成4.2 validation；public/caller没有owner字段。
2. 要求`encrypted`有exact key ref，`ephemeral`的key property完全absent；矛盾为`SESSION_INVALID`，不得自动生成key或从encrypted降级。
3. 新建owner `{appId,ownerSubjectId}`；不保存appVersion、dataCompatibilityVersion或runtimeInstanceId。
4. 新建Session ref `{kind:"session",id:sessionId,revision:1}`、`state="active"`、schemaVersion `1`，两个time都等于`createdAtMs`。
5. 从叶到根freeze；同一valid input重放得到byte-equivalent但reference-distinct graph，不在Domain记忆幂等状态。

`projectP0SessionSnapshot`先验证owner与record。`state="purged"`返回`SESSION_NOT_FOUND`；其余返回record core字段加以下exact defaults：

- `title` property absent，不是`undefined`/`null`/空串；
- fresh frozen `tags=[]`；
- `favorite=false`；
- `metadataFingerprint="sha256:000b2414d77bc1d9ff7d82471b20cbf96463b73b57a435735ca23d8904270ee5"`。

fingerprint只能调用accepted `sha256Digest`计算exact bytes：

```text
UTF8("prologue-session-metadata-v1\0" +
     "{\"title\":null,\"tags\":[],\"favorite\":false}")
```

Production不得硬编码fixture digest而跳过算法；test必须另用Node `createHash("sha256")`按literal bytes计算expected，不能调用candidate hash/projector生成oracle。

### 4.4 Transition、CAS proposal 与 key-first purge

`transitionSessionCore`在shape/value/owner validation成功后先比较`expectedRevision`与`record.ref.revision`；不等返回exact frozen `{status:"error",code:"REVISION_CONFLICT",currentRevision:<record revision>}`。只有相等且revision未到上限、time未回退时才执行：

| Current | Command | Next | 额外不变量 |
|---|---|---|---|
| `active` | `{kind:"set-archive-state",targetState:"archived"}` | `archived` | key/persistence/owner/create time不变 |
| `archived` | `{kind:"set-archive-state",targetState:"active"}` | `active` | restore only；key不变 |
| `active` / `archived` | `{kind:"begin-purge"}` | `purging` | key仍保留；没有destroy claim |
| `purging` ephemeral | `finish-purge + not-required` | `purged` | ref revision+1；无key |
| `purging` encrypted | `finish-purge + destroyed` | `purged` | receipt exact closed；same key kind/id；receipt revision=key revision+1；`keyDestroyed=true`；pending/complete均可；输出clear key |
| `purging` encrypted | `finish-purge + unknown`，或well-shaped destroy receipt不能证明key已毁 | unchanged error | `PURGE_UNCERTAIN`；不重放destroy、不清key |
| 任意其他组合 | any | unchanged error | `INVALID_TRANSITION`；含same-target archive/restore、active finish、purging restore/archive/begin、purged any |

每个successful transition只生成revision exact `+1`、指定next state与caller-supplied `updatedAtMs`的新record，永不mutation input。revision已为`2147483647`、time regression或persistence/key contradiction为`SESSION_INVALID`且无proposal。

### 4.5 幂等、并发、取消、崩溃与恢复边界

- **CAS：** Domain只比较其收到的snapshot revision并生成proposal；它没有linearization point。`WO-ITEM-04-002`必须把proposal交AtomicStore `expectedRevision` CAS，并核对durable receipt revision/ref。两个并发caller读取同revision时可以各自得到pure proposal，但repository只能提交一个；loser按accepted `REVISION_CONFLICT.currentRevision`，不得称Domain test证明并发安全。
- **幂等：** 本API没有`idempotencyKey`、Map/cache/ledger。后续application/repository必须按CTR-ITEM-02-003先查full retained idempotency row，再做CAS；same key/input replay原receipt，异fingerprint conflict。Domain repeated call只证明determinism。
- **取消/超时：** pure同步function没有signal/deadline或外部dispatch，调用前取消等于不调用。没有Session `cancel-purge` command；begin-purge durable后或key已毁后不能回active/archived。
- **crash：** pure proposal返回前crash没有持久事实；返回后但repository commit前crash仍没有持久事实。commit response loss由repository idempotency/CAS对账，不从proposal/exception猜测。
- **purge recovery：** begin-purge已durable但destroy未dispatch可显式resume；destroy结果unknown保持purging并返回`PURGE_UNCERTAIN`；只有accepted same-key destroy receipt可finish。key已毁不可rollback/recreate，cipher cleanup pending只由Host继续。
- **Mock：** fixture/test可模拟accepted Runtime identity与destroy receipt，但只证明pure Domain parity；不证明Host authentication、Keychain、encryption、durability、crash transaction或multi-process CAS。

### 4.6 Error precedence 与安全输出

一次调用只返回一个closed verdict，优先级固定：

1. descriptor/value/persistence/ref/time/revision-bound invalid → `SESSION_INVALID`；
2. valid input但Runtime owner与record owner不等 → `SESSION_NOT_FOUND`；
3. valid owner但expected revision不等 → `REVISION_CONFLICT(currentRevision)`；
4. state/command pair非法 → `INVALID_TRANSITION`；
5. encrypted purge destruction outcome不可证明 → `PURGE_UNCERTAIN`；
6. success → fresh frozen value。

Error verdict exact own keys：普通错误只有`status,code`；revision conflict只有`status,code,currentRevision`。禁止owner、session/key ref、title、time、record、input、path、raw cause、message或stack。

### 4.7 禁止替代实现

- 不用class mutable entity、module-level current Session、Map/WeakMap、mutex、queue或last-write-wins冒充repository/CAS。
- 不用`Date.now()`、`performance.now()`、random UUID、environment/path/process identity生成ID/owner/time/fingerprint。
- 不用`JSON.stringify(arbitrary object)`、`localeCompare`、trim/coerce/default/drop-unknown、`structuredClone`、shallow freeze替代closed reader/copy。
- 不import/callAtomicStore/SecureContent/Clock/Host/error factory，不生成secure-content ref或伪造destroy receipt。
- 不允许encrypted无key、ephemeral带key、purged恢复、terminal reopen、same-target增revision、unknown purge自动重放。
- 不把title/tags/favorite mutation、product entity/view DTO或public package export塞入本任务。
- 不修改accepted predecessor、operation-ref文件、package/lock/tsconfig/API Report或任一未列路径。

## 5. Contract

### CTR-ITEM-04-001

- **Surface：** future `runtime.sessions` core的唯一Session source types，以及internal `createSessionCore` / `transitionSessionCore` / `projectP0SessionSnapshot`；本任务不发布package export。
- **输入 / 输出：** unknown closed Runtime-derived create/transition/project input → fresh recursively frozen schema-1 `SessionCoreRecord`、revision+1 transition proposal、non-purged P0 `SessionSnapshot`，或closed error verdict；encrypted key proof、owner/ref/time/revision与default metadata fingerprint按第4节exact。
- **稳定错误：** `SESSION_INVALID`、`SESSION_NOT_FOUND`、`REVISION_CONFLICT(currentRevision)`、`INVALID_TRANSITION`、`PURGE_UNCERTAIN`；pure API never throw且不含raw context。`SESSION_ARCHIVED/SESSION_PURGING`属于future application command gate，不由本Domain create/transition返回。
- **Mock / 消费方：** `FX-ITEM-04-001` + test-built descriptor/Proxy/race schedule；future Memory repository与WO-ITEM-04-002/012-A/012-B/014-A；App/Function/Agent/ITEM-27只经future facade消费snapshot/ref。
- **版本：** Session core schema `1`、metadata fingerprint `1`；state/ref revision、owner/key binding、transition/error precedence、fingerprint preimage、verdict/source export shape变化均breaking review；fixture v1不原地改。

Consumed CTR-ITEM-02-001/003/005只提供accepted identity/namespace、CAS/idempotency owner和SecureContent receipt authority。本任务不得通过本地wrapper改变它们的input/output/error/security/version语义。

## 6. 行为与边界

| Behavior | 本任务可观察oracle |
|---|---|
| `BEH-ITEM-04-001` | encrypted/ephemeral create均为active rev1、deep-frozen owner-bound core；P0 projectionexact defaults；无正文/secret |
| `BEH-ITEM-04-002` | malformed descriptor/value=`SESSION_INVALID`且non-throwing；owner mismatch=`SESSION_NOT_FOUND`无存在性上下文；illegal transition稳定拒绝 |
| `BEH-ITEM-04-007` | same Session record上的pure proposals不共享可变状态；本任务明确不宣称durable并发winner |
| `BEH-ITEM-04-010` | encrypted purge只有same-key verified destroy receipt可到purged；unknown保持purging且不重放；pending cleanup可finish |
| `BEH-ITEM-04-011` | snapshot/verdict只有allowlisted core metadata/ref；无owner/key material以外的secret、正文、path或raw cause |
| `BEH-ITEM-04-012` | fixture test证明pure Runtime/Mock输入同结果，但security evidence明确不含Host/Keychain/durability |
| `BEH-ITEM-04-015` | active↔archived exact可逆、revision单调；same-target和purging/purged restore拒绝；CAS只作为handoff boundary |

### 6.1 FX-ITEM-04-001 closed schema

`session-lifecycle-v1.json`是UTF-8 JSON，top-level exact own keys按语义为`schemaVersion,metadataOracle,cases`：

```ts
type JsonRuntimeIdentity = Readonly<{
  app: Readonly<{ appId: string; appVersion: string; dataCompatibilityVersion: number }>;
  ownerSubjectId: string;
  runtimeInstanceId: string;
  namespaceDigest: string;
}>;

type JsonExactRef<K extends "session" | "secure-content"> = Readonly<{
  kind: K;
  id: string;
  revision: number;
}>;

type JsonSessionCoreRecord = Readonly<{
  schemaVersion: 1;
  owner: Readonly<{ appId: string; ownerSubjectId: string }>;
  ownerNamespaceDigest: string;
  ref: JsonExactRef<"session">;
  state: "active" | "archived" | "purging" | "purged";
  persistence: "ephemeral" | "encrypted";
  createdAtMs: number;
  updatedAtMs: number;
  keyScopeRef?: JsonExactRef<"secure-content">;
}>;

type JsonSessionSnapshot = Readonly<{
  ref: JsonExactRef<"session">;
  state: "active" | "archived" | "purging";
  persistence: "ephemeral" | "encrypted";
  tags: readonly [];
  favorite: false;
  metadataFingerprint: string;
  createdAtMs: number;
  updatedAtMs: number;
  keyScopeRef?: JsonExactRef<"secure-content">;
}>; // title必须absent

type JsonSessionKeyDisposition =
  | Readonly<{ kind: "not-required" }>
  | Readonly<{ kind: "unknown" }>
  | Readonly<{
      kind: "destroyed";
      receipt: Readonly<{
        ref: JsonExactRef<"secure-content">;
        keyDestroyed: boolean;
        cleanup: "pending" | "complete";
        idempotencyKey: string;
      }>;
    }>;

type JsonSessionStateCommand =
  | Readonly<{ kind: "set-archive-state"; targetState: "active" | "archived" }>
  | Readonly<{ kind: "begin-purge" }>
  | Readonly<{ kind: "finish-purge"; keyDisposition: JsonSessionKeyDisposition }>;

type JsonCreateInput = Readonly<{
  runtimeIdentity: JsonRuntimeIdentity;
  sessionId: string;
  persistence: "ephemeral" | "encrypted";
  createdAtMs: number;
  keyScopeRef?: JsonExactRef<"secure-content">;
}>;

type JsonTransitionInput = Readonly<{
  runtimeIdentity: JsonRuntimeIdentity;
  record: JsonSessionCoreRecord;
  expectedRevision: number;
  command: JsonSessionStateCommand;
  updatedAtMs: number;
}>;

type JsonProjectInput = Readonly<{
  runtimeIdentity: JsonRuntimeIdentity;
  record: JsonSessionCoreRecord;
}>;

type SessionLifecycleFixtureV1 = Readonly<{
  schemaVersion: 1;
  metadataOracle: Readonly<{
    domainSeparator: "prologue-session-metadata-v1\\u0000";
    canonicalJson: "{\"title\":null,\"tags\":[],\"favorite\":false}";
    expectedDigest: "sha256:000b2414d77bc1d9ff7d82471b20cbf96463b73b57a435735ca23d8904270ee5";
  }>;
  cases: readonly SessionLifecycleCaseV1[];
}>;

type SessionLifecycleCaseV1 = Readonly<{
  caseId: string;
  operation: "create" | "transition" | "project";
  input: JsonCreateInput | JsonTransitionInput | JsonProjectInput;
  expected:
    | Readonly<{ status: "ok"; value: JsonSessionCoreRecord | JsonSessionSnapshot }>
    | Readonly<{ status: "error"; code: "SESSION_INVALID" | "SESSION_NOT_FOUND" | "INVALID_TRANSITION" | "PURGE_UNCERTAIN" }>
    | Readonly<{ status: "error"; code: "REVISION_CONFLICT"; currentRevision: number }>;
}>;
```

所有`string`仍受第4.2节operation-specific grammar约束；digest必须canonical lowercase `sha256:`。optional property absent时必须真正omit，不能写`null`；`JsonSessionSnapshot`不得有`title` key。每个case row exact四key，operation-specific input/expected不得有union外key；caseId遵循safe ID、全局唯一并按UTF-16 code unit严格升序。fixture exact `18` rows：

```text
CASE-01-create-encrypted
CASE-02-create-ephemeral
CASE-03-create-restart-stable-owner
CASE-04-create-same-id-owner-isolated
CASE-05-create-key-policy-deny
CASE-06-create-shape-value-deny
CASE-07-project-default-metadata
CASE-08-transition-archive
CASE-09-transition-restore
CASE-10-transition-purge-active
CASE-11-transition-purge-archived
CASE-12-transition-finish-encrypted-pending
CASE-13-transition-finish-ephemeral
CASE-14-transition-key-proof-uncertain
CASE-15-transition-illegal-terminal
CASE-16-transition-revision-conflict
CASE-17-transition-time-revision-bound
CASE-18-transition-repeat-concurrent-proposals
```

同一fixture不能存secret/plaintext/ciphertext/AAD/path/Host proof/raw error/product正文；identity/key/ref均synthetic。fixture v1不得原地增删row、改schema或oracle；Contract变化新建versioned fixture并先design review。

### 6.2 独立 oracle

- Test必须先closed-parse fixture本身；missing/extra/duplicate caseId、wrong order、wrong count、unknown operation/discriminant或非canonical digest使测试失败，不能忽略unknown。
- metadata expected由test-only Node `createHash("sha256")`对`domainSeparator + canonicalJson` literal UTF-8独立复算；不得调用candidate `sha256Digest`/projector生成expected。
- Test内另写literal transition matrix `active/archive→archived`、`archived/restore→active`、`active|archived/begin→purging`、`purging/finish→purged`；不得import candidate state table/constant或从candidate output回填fixture。
- 每个valid expected record/snapshot/error来自fixture literal；candidate只作为actual。对revision+1、owner isolation、key receipt matching与property absence分别assert，不以snapshot或`toMatchObject`宽匹配替代exact own-key equality。
- JSON不能表达的symbol/accessor/inherited/class/array/Proxy/negative-zero/NaN/Infinity/sparse cases由test代码构造，并assert getter count 0、finite non-throwing、zero alias。

### 6.3 Write allowlist / denylist

执行者只可create/modify：

```text
packages/sdk/src/session/domain/session.ts
packages/sdk/test/fixtures/item-04/session-lifecycle-v1.json
packages/sdk/test/item-04/session-domain.test.ts
```

禁止修改：

- `docs/**`、其他Work Order/fixture/test；
- `packages/sdk/src/kernel/**`、`host/**`、`storage/**`、`session/domain/operation-ref.ts`；
- `packages/sdk/src/session/application/**`、`ports/**`、public/testing facade；
- `package.json`、`packages/sdk/package.json`、lockfile、tsconfig、Vitest config、API Report、entrypoint/build/release scripts；
- Rust/Tauri、examples、consumer、vendor、generated evidence/result/scratch目录。

测试只可使用OS memory与现有tool cache；不得联网、读真实Keychain/Store、创建repo-local临时输出或修改fixture来迎合candidate。

## 7. 验收

### 7.1 Focused cases

| Case | Trigger | Exact assertion |
|---|---|---|
| `TEST-01` | fixture 18 rows与metadata oracle | closed schema/count/order；actual与literal expected exact；Node digest等于固定digest |
| `TEST-02` | valid encrypted/ephemeral create | active rev1、owner/namespace exact、time equality；key required/absent；deep freeze/fresh graph |
| `TEST-03` | same app+owner仅runtime/app version变化，或same ID换app/owner | restart owner/ref identity稳定；owner改变record namespace不同；无runtimeInstance持久字段 |
| `TEST-04` | missing/extra/symbol/accessor/inherited/class/array/Proxy/explicit undefined | `SESSION_INVALID` exact；never throw；getter 0；无partial value |
| `TEST-05` | invalid ID/ref kind/ref revision/time/digest/persistence/key pair | `SESSION_INVALID`；不trim/coerce/default/downgrade |
| `TEST-06` | project valid active/archived/purging record | exact own keys；title absent；fresh frozen empty tags；constant independently verified fingerprint |
| `TEST-07` | project purged或cross-owner | `SESSION_NOT_FOUND` exact；无ref/revision/state/key/owner context |
| `TEST-08` | archive/restore/begin-purge matrix | only listed transitions success；revision+1/time set；other fields preserved；input unchanged |
| `TEST-09` | same-target、wrong-state、purged command | `INVALID_TRANSITION`；record byte-equivalent unchanged |
| `TEST-10` | stale expected revision | exact `REVISION_CONFLICT(currentRevision)`；precedence before transition；无other context |
| `TEST-11` | timestamp regression或revision max | `SESSION_INVALID`；no overflow/proposal |
| `TEST-12` | encrypted same-key destroy receipt pending/complete | purged rev+1、key cleared；both cleanup valuesaccepted without rewriting receipt |
| `TEST-13` | encrypted unknown/keyDestroyed false/mismatched receipt；ephemeral wrong disposition | uncertain proof保持purging+`PURGE_UNCERTAIN`；foreign/malformed contradiction按precedence拒绝；destroy call count 0 |
| `TEST-14` | mutate caller/runtime/record/command/receipt/result after call | result/value/ref/owner/tags invariant；every returned graph fresh recursively frozen |
| `TEST-15` | repeat same input；two proposals fromsame revision | byte-equivalent reference-distinct outputs；无Map/ledger/lock/current-state mutation；测试不宣称durable winner |
| `TEST-16` | static source/export/import scan | exact exports/import allowlist；无Host/Store/Clock/error factory/Date/performance/random/env/path/public export/product types |

### 7.2 Definition of Done

- [ ] exact 3-file patch；source exports/imports与allowlist完全一致，无package/public binding。
- [ ] closed reader/value bounds、owner namespace复验、copy/freeze/non-throwing与error precedence通过全部descriptor/adversarial案例。
- [ ] create、P0 projection、完整Session transition/key-first proof与revision/timestamp bounds符合fixture和独立oracle。
- [ ] Domain不拥有CAS/idempotency/concurrency/cancel/timeout/Host mutation；handoff边界由测试明确反证overclaim。
- [ ] fixture exact 18 rows、schema-1与metadata digest通过，未含secret/path/body/raw error。
- [ ] focused Vitest、ES2024 strict TypeScript与scoped whitespace全部exit `0`；已安装执行入口 preflight 与完整 lock/`node_modules` zero-drift oracle通过；无未决Contract问题。

### 7.3 必跑命令

全部`cwd=/Users/yijunwang/code/prologue`、无network/provider/Keychain，expected exit `0`：

开始前必须确认 process Node 恰为`24.14.0`，`node_modules/vitest/vitest.mjs`与`node_modules/typescript/bin/tsc`存在且为regular file，对应package version分别恰为`4.1.10`与`5.9.3`。任一条件不满足时停止并报告环境前置缺失；不得运行package manager安装、修复或同步lock。

Focused Vitest（timeout `180s`）：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/session-domain.test.ts"]
```

`--no-cache`是验收Contract的一部分。任何缺少该参数的Vitest运行，即使test process exit `0`，也不计为本WO验收，必须在下述zero-drift oracle内以exact argv重跑。

ES2024 strict TypeScript（timeout `180s`）：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--noEmitOnError","--forceConsistentCasingInFileNames","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/session/domain/session.ts","packages/sdk/test/item-04/session-domain.test.ts"]
```

Scoped whitespace（timeout `30s`）：

```json
["git","diff","--check","--","packages/sdk/src/session/domain/session.ts","packages/sdk/test/fixtures/item-04/session-lifecycle-v1.json","packages/sdk/test/item-04/session-domain.test.ts"]
```

#### 7.3.1 exact zero-drift oracle

验收者必须从repository root运行下面的in-memory oracle。它完成上述已安装入口/version preflight，按第7.3节exact顺序运行focused Vitest、strict TypeScript与scoped whitespace，且不创建snapshot文件。`snapshot()`对`pnpm-lock.yaml`和完整`node_modules`递归记录相对path、file type/mode、uid、gid、size、mtime、ctime、birthtime、symlink target，以及每个regular file的raw-byte SHA-256。前后entry count和canonical snapshot digest必须完全相同；`atime`因read-only验收自身可能更新而明确不进入oracle。

```sh
node --input-type=module <<'NODE'
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, readlinkSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const regular = (path) => {
  const stat = lstatSync(path);
  if (!stat.isFile()) throw new Error(`NOT_REGULAR:${relative(root, path)}`);
};
if (process.version !== "v24.14.0") throw new Error("NODE_VERSION_MISMATCH");
regular(join(root, "node_modules/vitest/vitest.mjs"));
regular(join(root, "node_modules/typescript/bin/tsc"));
const vitestPackage = JSON.parse(readFileSync(join(root, "node_modules/vitest/package.json"), "utf8"));
const typescriptPackage = JSON.parse(readFileSync(join(root, "node_modules/typescript/package.json"), "utf8"));
if (vitestPackage.version !== "4.1.10" || vitestPackage.bin?.vitest !== "./vitest.mjs") throw new Error("VITEST_ENTRY_MISMATCH");
if (typescriptPackage.version !== "5.9.3" || typescriptPackage.bin?.tsc !== "./bin/tsc") throw new Error("TSC_ENTRY_MISMATCH");

function snapshot() {
  const entries = [];
  const visit = (path) => {
    const stat = lstatSync(path, { bigint: true });
    const type = stat.isFile() ? "file" : stat.isDirectory() ? "directory" : stat.isSymbolicLink() ? "symlink" : "other";
    const target = stat.isSymbolicLink() ? readlinkSync(path) : "";
    const rawDigest = stat.isFile() ? createHash("sha256").update(readFileSync(path)).digest("hex") : "";
    entries.push([
      relative(root, path).replaceAll("\\", "/"), type, stat.mode, stat.uid, stat.gid, stat.size,
      stat.mtimeNs, stat.ctimeNs, stat.birthtimeNs, target, rawDigest,
    ].join("\0"));
    if (stat.isDirectory()) for (const name of readdirSync(path).sort()) visit(join(path, name));
  };
  visit(join(root, "pnpm-lock.yaml"));
  visit(join(root, "node_modules"));
  return { count: entries.length, digest: createHash("sha256").update(entries.join("\n")).digest("hex") };
}

const commands = [
  ["node", ["node_modules/vitest/vitest.mjs", "run", "--no-cache", "packages/sdk/test/item-04/session-domain.test.ts"]],
  ["node", ["node_modules/typescript/bin/tsc", "--noEmit", "--target", "ES2024", "--lib", "ES2024", "--module", "NodeNext", "--moduleResolution", "NodeNext", "--strict", "--noUncheckedIndexedAccess", "--exactOptionalPropertyTypes", "--useUnknownInCatchVariables", "--verbatimModuleSyntax", "--isolatedModules", "--noEmitOnError", "--forceConsistentCasingInFileNames", "--skipLibCheck", "false", "--types", "node,vitest/globals", "packages/sdk/src/session/domain/session.ts", "packages/sdk/test/item-04/session-domain.test.ts"]],
  ["git", ["diff", "--check", "--", "packages/sdk/src/session/domain/session.ts", "packages/sdk/test/fixtures/item-04/session-lifecycle-v1.json", "packages/sdk/test/item-04/session-domain.test.ts"]],
];
const before = snapshot();
for (const [program, args] of commands) {
  const result = spawnSync(program, args, { cwd: root, env: { ...process.env, CI: "1", NO_COLOR: "1" }, stdio: "inherit" });
  if (result.status !== 0 || result.signal !== null) throw new Error(`COMMAND_FAILED:${program} ${args.join(" ")}`);
}
const after = snapshot();
if (before.count !== after.count || before.digest !== after.digest) throw new Error("VALIDATION_WRITE_DETECTED");
console.log(JSON.stringify({ status: "VALIDATION_ZERO_DRIFT", entries: after.count, snapshotDigest: after.digest }));
NODE
```

`VAL-ITEM-04-001` aggregate只有在后继`session-service.test.ts`、`session-directory-core.test.ts`、Operation tests都存在后由维护者运行，不能替代或阻塞本任务focused三命令。

## 8. 失败与恢复

- 页首不再`ready/ready`、前置source/status/digest漂移、或三条write path任一已有其他owner冲突：零产品写入，报告exact path/signature gap并进入Contract review。
- Invalid input/owner/revision/transition/purge proof均返回closed verdict；pure function没有partial commit或rollback。
- 实现/测试失败可保留三条allowlist内patch供review，但不得删negative case、放宽closed grammar、硬编码fixture expected或修改predecessor/Contract制造通过。
- 若repository/Host commit结果unknown，本任务没有权力inspect/replay；后续application按durablereceipt/CAS/idempotency对账。key destroy无法证明时保持purging，绝不自动destroy或恢复active。
- 若实现需要新public field/error/state、另一个ref/hash/error owner、Clock/Store/Host调用、P1 metadata、第四条write path或改变transition/key-first语义，立即停止并先修订ITEM-04 contract/behavior/本WO。
- Handoff只报告三个改动文件、三条命令结果与未决问题；不生成额外目录，不宣称真实authentication/encryption/durability/concurrency/crash能力。

## 9. 开工顺序

1. 核对页首`ready/ready`与三个前置`done`；对第2.1节五个source逐path计算SHA-256并核对symbol/signature。
2. 先手写closed `FX-ITEM-04-001` literal values与test-sidefixture parser/Node hash/literal transition oracle；expected不能来自candidate。
3. 在`session.ts`实现descriptor reader、accepted identity/namespace消费、ref/time/key validation与fresh deep-freeze verdict。
4. 实现create与P0 projector，完成owner isolation/default metadata/property absence tests。
5. 实现exact transition/key-destroy proof/error precedence，完成revision/time/terminal/unknown recovery tests。
6. 完成alias/Proxy/concurrency-honesty/static import/export scan，运行第7.3节三条exact argv。
7. 复核实际diff只有三条allowlist path；交付命令结果和未决Contract冲突，不修改roadmap或其他Work Order状态。
