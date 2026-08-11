# WO-ITEM-06-001 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的前置产物；不得从相邻 Item 或历史流程猜测需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-06` / `ACT-ITEM-06-001` |
| Design anchor / revision | `admin-immutable-primitive-v4` / `4` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 唯一 owner | ITEM-06 generic Admin primitive owner |
| Contract / Behavior | `CTR-ITEM-02-001`、`CTR-ITEM-06-001/002/004`；`BEH-ITEM-06-001/002` |
| 已完成前置 | `WO-ITEM-02-001`、`WO-ITEM-02-002`、`WO-ITEM-02-002-D` 均 `done/accepted` |

**revision 4 裁决：** 三项直接前置仍均已完成，current source owner与工具链可用，故设计与执行状态仍为 `ready / ready`。revision 2/3 已在唯一四文件 allowlist 形成同一 Action 的未完成候选；它们不是另一 owner 的 source。独立复审确认旧 runtime `Symbol` brand 可被 descriptor 搬运到伪造 definition，使旧 fingerprint 绑定到不同 value；当前修正把品牌冻结为不可搬运的 module-private class private-name issuance。普通数组与冻结数组均是合法 safe-value tree，测试必须保留两者。revision 4 同时按单人仓库流程删除反复 raw SHA、全树snapshot与文档自校验式门禁：执行验收以current source、定向测试、strict typecheck、必要AST边界和实际diff为准；产品 fingerprint 的固定digest vectors仍是功能Contract。`WO-ITEM-01-005` 不构成本任务前置：本 Action 不激活 package/testing entrypoint，也不修改发布面。

## 1. 功能与目标

为后续 typed Admin create/update/get/list 提供一个无 I/O、无共享状态、可确定重算的底层原语：任何领域资源都只能用 `kind + id + revision` 的 exact ref 定位，任何 definition snapshot 都绑定 Runtime-derived owner、exact revision、领域 schema、canonical value bytes、state 与 timestamps，并且返回值与 caller/codec-owned mutable object 完全脱离。

**本次交付：**

- 从 shared kernel owner消费 `ExactRef<K>` / `OwnerScope`，校验并规范化 exact ref，产生稳定 canonical bytes；
- 建立 ITEM-06 唯一 `AdminError` factory 与固定 retry/recovery policy，后续 Admin 文件只消费、不复制；
- 通过领域 owner 注入的 closed typed codec 复制、验证、深冻结 bounded safe-value tree，并生成 content-bound definition / snapshot fingerprint；
- 用一份 test-owned closed oracle 锁定 exact bytes、固定 digest vectors、21-code policy、Proxy/redaction、deep freeze、bounds、确定性与纯函数恢复边界。

对 App 的可观察结果是：后续 Admin facade 不会因“同名最新”、输入对象被回改、owner 弄混、codec 非确定、Proxy trap、shallow freeze、平台序列化差异或 hash preimage 漂移而悄然指向另一个定义。

### 1.1 单一交付结果

本任务只交付四个 source/test 文件，不创建 fixture 文件、public export、repository、Port 或 durable fact。四文件形成一条闭合调用链：

```text
domain-owned typed codec + Runtime-derived OwnerScope + exact ref/time facts
→ canonicalizeAdminDefinition
→ createImmutableAdminSnapshot
→ detached/deep-frozen snapshot + deterministic fingerprints
```

### 1.2 明确非目标

- 不实现 create/update/delete/get/list application service、CAS、idempotency ledger、cursor、tombstone、freeze bundle、attachment registry 或 audit/event。
- 不认证或 mint owner；`OwnerScope` structural check不替代 ITEM-02 Host handshake authority。
- 不定义领域 Definition/Patch/Filter/Summary，不提供 generic JSON CRUD、`Record<string, unknown>` 或 product entity。
- 不导出 package root/subpath，不更新 API Report，不修改 `package.json`、lock、`node_modules` 或 build configuration。
- 不用 test fixture/Mock 声称 Host authentication、storage durability、cross-process、secret、sandbox 或 crash-reconciliation 证据。

## 2. 必要背景与系统边界

### 2.1 必要背景

- `ExactRef<K>` 与 `OwnerScope` 的唯一 production declaration owner 是 `packages/sdk/src/kernel/identity.ts`。这是 `WO-ITEM-02-002-D` accepted 后的 canonical owner；Host contract只作旧 consumer 的 type compatibility path。ITEM-06 新代码必须直接依赖 kernel，禁止经 Host laundering dependency。
- ITEM-06 拥有 generic Admin primitive，但不拥有任何领域的 Definition、validator、repository adapter 或 application Admin service。每个领域通过 typed codec 将自己的 schema 规则注入本 helper。
- `AdminSnapshot` 是查询、mutation receipt 和未来 freeze receipt 的不可变基础，但存储 CAS、command idempotency、cursor、delete/tombstone 和 run freeze 都属于后续 Work Order。

### 2.2 current source 与 correction inputs

执行前读取current working tree并确认下列路径、owner/import边界与前置tests；不反复以raw SHA把普通单人开发变成签名链。若发现其他Agent正在写同一路径、Contract/owner发生语义变化或target不是本Action候选，才进入owner review。

| Source / target | 本任务消费或修正的唯一事实 |
|---|---|
| `packages/sdk/src/kernel/identity.ts` | `ExactRef<K>` / `OwnerScope` 唯一 declarations；owner safe-ID grammar source |
| `packages/sdk/src/host/contract.ts` | 只作 compatibility type re-export；本任务不得 import |
| `packages/sdk/src/kernel/sha256.ts` | 唯一同步 `sha256Bytes/sha256Hex/sha256Digest` implementation |
| `packages/sdk/test/item-02/{identity,shared-kernel-type-owner}.test.ts` | current unique owner、runtime erasure与import direction behavior gate |
| ITEM-06 `plan.md` / `contract.md` / `behavior.md` | ACT-001 four-file owner、21 Admin codes、typed primitive/fingerprint与BEH-001/002 |
| `packages/sdk/src/kernel/admin/errors.ts` | 同 Action 候选；保持 error policy，不作无关重写 |
| `packages/sdk/src/kernel/admin/exact-ref.ts` | 同 Action 候选；保持 exact-ref bytes，不作无关重写 |
| `packages/sdk/src/kernel/admin/snapshot.ts` | 同 Action 候选；修复 transferable runtime brand，保留 frozen-array 正确语义 |
| `packages/sdk/test/item-06/exact-ref.test.ts` | 同 Action 候选；补 private-brand/copy oracle，保持 104/18 closed shape |

四个target必须都是regular file且属于本Action当前工作范围。缺失、symlink、owner冲突或并行同路径写入时停止；否则按 `create_or_modify` allowlist继续定点修正。最终由主线程看实际diff和Agent写入记录确认没有第五路径，不建立额外hash或结果文件。

### 2.3 精确前置与状态

| 前置 | 来源 | 本任务如何消费 |
|---|---|---|
| CTR-ITEM-01-001/002/003/005 | `docs/items/ITEM-01-repository-governance/contract.md` | 只约束 internal/public/testing/package boundary；不是 ITEM-01 WO-005 的执行依赖，本任务不激活 export/API/integrity gate |
| ACT-ITEM-02-001 + CTR-ITEM-02-001 | `WO-ITEM-02-001` / ITEM-02 Contract | current identity types/validators与owner authority；状态 `done` |
| ACT-ITEM-02-002 | `WO-ITEM-02-002` | accepted Host Contract compatibility path；状态 `done` |
| ACT-ITEM-02-002-D | `WO-ITEM-02-002-D` | accepted shared-kernel type-owner amendment；状态 `done`；取代旧 Host-local owner描述 |
| CTR-ITEM-06-001/002/004 | `docs/items/ITEM-06-admin-registry/contract.md` | 锁定 create/update/get/list 所需的 exact ref 和 immutable snapshot primitive |
| BEH-ITEM-06-001/002 | `docs/items/ITEM-06-admin-registry/behavior.md` | 锁定 revision exactness、输入拒绝、owner 隔离与领域执行前 fail-closed |
| 可执行前置 | `WO-ITEM-02-001`、`WO-ITEM-02-002`、`WO-ITEM-02-002-D` | 三项均已 `done/accepted`；当前无未完成 predecessor |

### 2.4 上下游 owner

- **上游 owner：** ITEM-02 shared kernel拥有 identity/ref/owner declarations及同步 SHA；Runtime composition与领域 application service派生真实 owner；各领域 Item拥有 codec、definition schema与canonical value bytes。
- **本任务 owner：** ITEM-06 只拥有 exact-ref canonicalization 和 active/disabled definition snapshot 的 generic immutable mechanism。
- **下游消费者：** WO-ITEM-06-002 mutation command/service、WO-ITEM-06-003 query/cursor、WO-ITEM-06-004 tombstone、WO-ITEM-06-005 freeze、WO-ITEM-06-006 attachment，以及未来 14 个 domain registration adapter。

| Fact / resource | 唯一 owner | 本任务权限 |
|---|---|---|
| `ExactRef<K>` / `OwnerScope` declarations与Runtime identity grammar | ITEM-02 `kernel/identity.ts` | type-import、同形 structural copy；不声明/认证/mint |
| 同步 SHA-256 compression/digest | ITEM-02 `kernel/sha256.ts` | value-import `sha256Digest`；不复制算法/constants |
| 21-code Admin error policy/factory | ITEM-06 `errors.ts` | 唯一生产 owner，本任务创建 |
| exact-ref runtime validation/canonical bytes | ITEM-06 `exact-ref.ts` | 唯一 generic primitive owner，本任务创建 |
| canonical definition / immutable snapshot | ITEM-06 `snapshot.ts` | 唯一 generic primitive owner，本任务创建 |
| domain parse/schema/canonical value bytes | 各领域 registration owner | 只调用 injected closed codec；不缓存/修改/持久化 |
| Store/Clock/CAS/idempotency/query/delete/freeze/attachment | 后续 ITEM-06 Actions与ITEM-02 Ports | 本任务调用次数固定 `0` |

## 3. 架构位置与调用链

```text
App adapter
→ future domain public facade
→ domain application Admin service（派生 Runtime OwnerScope）
→ domain validator / AdminSnapshotCodec（领域唯一 schema/canonical bytes owner）
→ canonicalizeAdminDefinition（bounded safe tree + deterministic codec）
→ validateExactRef + canonicalExactRefBytes
→ createImmutableAdminSnapshot（本任务，pure）
→ future domain repository adapter
→ ITEM-02 AtomicStorePort / Host（后续任务）
→ future mutation receipt / query snapshot / event
```

| 目标文件 | 唯一职责 | 输入 → 输出 | 副作用边界 |
|---|---|---|---|
| `packages/sdk/src/kernel/admin/errors.ts` | ITEM-06 唯一 AdminError code/policy/factory | validated code + bounded allowlisted safe context → copied/frozen AdminError | pure；type-import shared-kernel ref；不包装 ITEM-02 error，不接受 raw cause/body/path |
| `packages/sdk/src/kernel/admin/exact-ref.ts` | exact structure/value validation、detached frozen copy、canonical exact-ref bytes | `unknown + expectedKind` → shared-kernel `ExactRef<K>`；validated ref → fresh `Uint8Array` | pure；错误只来自 errors.ts；无 owner解析、I/O、hash/latest lookup |
| `packages/sdk/src/kernel/admin/snapshot.ts` | typed codec 边界、safe value graph 复制/深冻结、definition fingerprint、snapshot fingerprint 和 immutable snapshot | unknown value + codec → canonical definition；Runtime-derived owner + exact ref + active/disabled state + canonical definition + caller-provided timestamps → `AdminSnapshot<K,T>` | 只消费 accepted 同步 SHA-256；无 clock/random/store/network/event |
| `packages/sdk/test/item-06/exact-ref.test.ts` | test-owned closed vectors + independent Node crypto/preimage oracle | synthetic typed codec + pure inputs → 104-case/18-mutant assertions | 允许 test-only `node:crypto`；不加载未来 Admin files，不冒充 Host/security/durability证明 |

### 3.1 import direction

```text
kernel/sha256.ts ────────→ kernel/identity.ts
       │                         │
       └──────────────→ kernel/admin/snapshot.ts
kernel/identity.ts ────→ kernel/admin/errors.ts
       ├───────────────→ kernel/admin/exact-ref.ts
       └───────────────→ kernel/admin/snapshot.ts
kernel/admin/errors.ts ─→ kernel/admin/exact-ref.ts
kernel/admin/{errors,exact-ref}.ts → kernel/admin/snapshot.ts
```

禁止任一 `kernel/admin/** → host/**`、Domain/Adapter/Storage反向依赖、barrel绕行或循环 import。`errors.ts` 对 safe error ref只做redaction allowlist copy；canonical exact-ref validate/preimage仍唯一位于 `exact-ref.ts`，二者不得形成 runtime cycle。

### 3.2 state / I/O boundary

本任务没有 durable state machine。四个production API均同步：返回完整 frozen value或抛出完整 frozen AdminError；不会暴露半组装对象。Store/Host/Clock/network/file/event/console/global cache调用固定为0。CAS、lease、idempotency ledger、cancel signal、deadline、response-loss reconciliation与rollback均为 `N/A`，不能为凑框架引入空 Port 或第二状态 owner。

## 4. 技术逻辑

### 4.1 Internal exports

下列 surface 只在 SDK source 内部使用；本任务不将它们加入 `@prologue/sdk` 或 `@prologue/sdk/testing`。三个 production 文件对 shared types 都必须使用 NodeNext `.js` specifier直接从 `../identity.js` type-import；任何 `host/contract.js` import 均为失败。`snapshot.ts` 只从 `../sha256.js` value-import `sha256Digest`。

```ts
// errors.ts
import type { ExactRef } from "../identity.js";

export type AdminErrorCode =
  | "ADMIN_INPUT_INVALID" | "RESOURCE_ALREADY_EXISTS" | "RESOURCE_NOT_FOUND"
  | "REVISION_CONFLICT" | "RESOURCE_TOMBSTONED" | "RESOURCE_IN_USE"
  | "DELETE_NOT_ALLOWED" | "RESOURCE_REVOKED" | "QUERY_INVALID"
  | "CURSOR_INVALID" | "REF_STALE" | "FINGERPRINT_MISMATCH"
  | "RESOURCE_DISABLED" | "RESOLUTION_DENIED" | "ATTACHMENT_MISSING"
  | "ATTACHMENT_MISMATCH" | "ATTACHMENT_DUPLICATE" | "IDEMPOTENCY_CONFLICT"
  | "CONFORMANCE_SETUP_INVALID" | "CONTRACT_MISMATCH" | "SECURITY_CLAIM_INVALID";

export interface AdminError extends Error {
  readonly code: AdminErrorCode;
  readonly kind?: string;
  readonly ref?: ExactRef<string>;
  readonly currentRevision?: number;
  readonly retry: "never" | "same_input" | "after_refresh";
  readonly recovery: "fix_input" | "refresh_ref" | "reattach" | "remove_references" | "contract_review";
  readonly causeRef?: string;
}

export function createAdminError(input: Readonly<{
  code: AdminErrorCode;
  kind?: string;
  ref?: ExactRef<string>;
  currentRevision?: number;
  causeRef?: string;
}>): AdminError;
```

```ts
// exact-ref.ts
import type { ExactRef } from "../identity.js";
import { createAdminError } from "./errors.js";

export function validateExactRef<K extends string>(
  input: unknown,
  expectedKind: K,
): ExactRef<K>;

export function canonicalExactRefBytes<K extends string>(
  ref: ExactRef<K>,
  expectedKind: K,
): Uint8Array;
```

```ts
// snapshot.ts
import type { ExactRef, OwnerScope } from "../identity.js";
import { sha256Digest } from "../sha256.js";
import { createAdminError } from "./errors.js";
import { canonicalExactRefBytes, validateExactRef } from "./exact-ref.js";

export type AdminResourceState = "active" | "disabled" | "tombstoned";

export interface AdminSnapshot<K extends string, T> {
  readonly ref: ExactRef<K>;
  readonly owner: OwnerScope;
  readonly state: "active" | "disabled";
  readonly fingerprint: `sha256:${string}`;
  readonly value: Readonly<T>;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface AdminSnapshotCodec<K extends string, T> {
  readonly kind: K;
  readonly schemaVersion: string;
  readonly maxCanonicalBytes: number;
  readonly parse: (input: unknown) => T;
  readonly canonicalBytes: (value: Readonly<T>) => Uint8Array;
}

declare const canonicalAdminDefinitionBrand: unique symbol; // type-only, erased; no runtime Symbol

export interface CanonicalAdminDefinition<K extends string, T> {
  readonly [canonicalAdminDefinitionBrand]: true;
  readonly kind: K;
  readonly schemaVersion: string;
  readonly definitionFingerprint: `sha256:${string}`;
  readonly value: Readonly<T>;
}

export function canonicalizeAdminDefinition<K extends string, T>(
  input: unknown,
  codec: AdminSnapshotCodec<K, T>,
): CanonicalAdminDefinition<K, T>;

export function createImmutableAdminSnapshot<K extends string, T>(
  input: Readonly<{
    ref: ExactRef<K>;
    owner: OwnerScope;
    state: "active" | "disabled";
    definition: CanonicalAdminDefinition<K, T>;
    createdAtMs: number;
    updatedAtMs: number;
  }>,
): AdminSnapshot<K, T>;
```

这三个 snippet 是 exact export/import shape，不是伪代码候选。`AdminResourceState` 保留 Item Contract 中跨 live/tombstone 的语义 union，但 `AdminSnapshot.state` 与本 helper input必须 exact为 `active | disabled`。`tombstoned` 的最小存储形状与构造器唯一属于 WO-ITEM-06-004，不得用含 definition value 的普通 snapshot 伪造。

`canonicalAdminDefinitionBrand` 只提供不可由调用方命名的 TypeScript phantom type，编译后不得存在 runtime symbol、symbol own key或可搬运 descriptor。runtime issuance唯一由 `snapshot.ts` 内名为 `CanonicalAdminDefinitionIssuer` 的 module-private class完成：class声明唯一一个无可变值的 private method `#issued`，以 static `issue`签发，并在static `isIssued` lexical scope内用 `#issued in value` 验证；constructor不导出，class与其原始prototype均冻结，每个签发实例在定义四个string data keys后立即把prototype置为`null`并freeze。实例 own keys恰好为 `kind,schemaVersion,definitionFingerprint,value`，不存在`constructor`、symbol、brand descriptor或可反射的prototype链。private brand只阻止internal accidental bypass，不是 public security authority，也不持久化、不进入hash/error/log；copy/structuredClone/spread/descriptor transplant/Proxy wrapper都不能获得该brand。禁止dead issuer、第二class、runtime Set/Map/WeakMap brand registry、module-global WeakSet或mutable static field；safe-value traversal只允许 `copySafeValue` invocation内部现有的local WeakSet。

### 4.1.1 AdminError 唯一 policy / factory

`errors.ts` 必须完整实现以下唯一表；顺序固定，test逐行检查，其他production文件不得声明第二表、第二Error class或动态fallback：

| Code | retry | recovery |
|---|---|---|
| `ADMIN_INPUT_INVALID` | `never` | `fix_input` |
| `RESOURCE_ALREADY_EXISTS` | `never` | `fix_input` |
| `RESOURCE_NOT_FOUND` | `after_refresh` | `refresh_ref` |
| `REVISION_CONFLICT` | `after_refresh` | `refresh_ref` |
| `RESOURCE_TOMBSTONED` | `never` | `refresh_ref` |
| `RESOURCE_IN_USE` | `after_refresh` | `remove_references` |
| `DELETE_NOT_ALLOWED` | `never` | `fix_input` |
| `RESOURCE_REVOKED` | `never` | `refresh_ref` |
| `QUERY_INVALID` | `never` | `fix_input` |
| `CURSOR_INVALID` | `after_refresh` | `refresh_ref` |
| `REF_STALE` | `after_refresh` | `refresh_ref` |
| `FINGERPRINT_MISMATCH` | `after_refresh` | `refresh_ref` |
| `RESOURCE_DISABLED` | `after_refresh` | `refresh_ref` |
| `RESOLUTION_DENIED` | `after_refresh` | `refresh_ref` |
| `ATTACHMENT_MISSING` | `after_refresh` | `reattach` |
| `ATTACHMENT_MISMATCH` | `after_refresh` | `reattach` |
| `ATTACHMENT_DUPLICATE` | `never` | `reattach` |
| `IDEMPOTENCY_CONFLICT` | `never` | `fix_input` |
| `CONFORMANCE_SETUP_INVALID` | `never` | `fix_input` |
| `CONTRACT_MISMATCH` | `never` | `contract_review` |
| `SECURITY_CLAIM_INVALID` | `never` | `contract_review` |

Factory control order：

1. `input`必须是`Object.prototype` plain closed object；required own enumerable data key只有`code`，optional own enumerable data keys只允许`kind,ref,currentRevision,causeRef`；拒绝explicit `undefined`、symbol、extra、inherited、accessor、class、array、coercion及任何抛错Proxy。
2. `code`必须是上表exact member；`kind`若存在须先满足1～64 UTF-8 bytes lower-kebab；`ref`若存在须是detached-safe exact `kind,id,revision`形状，且存在`kind`时二者code-unit相等。这里的ref check只决定是否可进入error safe context；它不解析latest、不成为第二resource resolver/preimage owner。
3. `currentRevision`只允许在`code="REVISION_CONFLICT"`时出现，且是integer `1..2147483647`；`causeRef`只允许在`CONTRACT_MISMATCH|SECURITY_CLAIM_INVALID`时出现，须为1～256 UTF-8 bytes、regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`。
4. 任一factory input违约时，抛出由同一private builder产生的context-free frozen `ADMIN_INPUT_INVALID`；不得递归调用exported factory、动态选择policy或回显坏input。
5. valid input产生fresh `Error(code)`，`message===code`；own `code,retry,recovery`及存在的safe context被定义为readonly，ref先detached/frozen；`stack`为non-enumerable `undefined`，`cause`缺省，raw error/callback/body/path/owner永不保留；最后freeze outer error。

`exact-ref.ts` 与 `snapshot.ts` 只以 `throw createAdminError(...)` 产生Admin错误。ITEM-02 `RuntimeHostError`不包装、不重分类；本pure Action本身不会产生Host error。

### 4.2 ExactRef 校验和 canonical bytes

`validateExactRef` 必须按以下顺序 fail closed：

1. 在读取 `input` 前校验 `expectedKind`：primitive string，1～64 UTF-8 bytes，exact lowercase kebab-case，regex `^[a-z0-9]+(?:-[a-z0-9]+)*$`；不 trim、不 Unicode normalize、不接受 alias。
2. `input` 必须满足 `typeof === "object" && input !== null`、`Object.getPrototypeOf(input) === Object.prototype`。在一个 `try/catch` 内取得 `Reflect.ownKeys` 与逐项 `Object.getOwnPropertyDescriptor`；own keys 总数恰好为 3，string keys 集合恰好为 `kind,id,revision`，每项必须是 `enumerable=true` 的 data property。拒绝 array、null-prototype/class instance、symbol/inherited/extra key、accessor、explicit `undefined`、coercion，以及任一 `getPrototypeOf/ownKeys/getOwnPropertyDescriptor` trap 抛错的 Proxy；绝不直接求值 `input.kind`。
3. descriptor value 中的 `kind` 必须是 primitive string 且与 `expectedKind` code-unit exact equal。`id` 是 primitive string、1～256 UTF-8 bytes 的 opaque safe ASCII，regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；不允许空白、control、slash/backslash、Unicode 或路径解释。
4. `revision` 必须是 primitive number、integer `1..2147483647`；`0` 只是 create command 的 `expectedRevision`，绝不是可引用的 revision。
5. 按 `kind,id,revision` 固定键序构造全新普通对象并 `Object.freeze`；返回值不 alias caller input。任一步失败均抛 context-free `ADMIN_INPUT_INVALID`，不得把未验证 `kind/ref` 放进错误。

`canonicalExactRefBytes` 必须先重跑同一校验，然后返回以下 exact UTF-8 bytes：

```text
UTF8("prologue-exact-ref-v1\0" +
     "{\"kind\":" + JSON.stringify(kind) +
     ",\"id\":" + JSON.stringify(id) +
     ",\"revision\":" + base10Revision + "}")
```

字符串中的 `\0` 是单个 `0x00` byte，不是反斜杠与字符 `0`。结果必须是每次新分配的 exact `Uint8Array`；不得暴露共享 encoder buffer。不得使用 locale sort、平台换行、通用对象 serializer 的枚举顺序、name-only/latest lookup 或 owner 字段补全。相同 ref 必须 byte-identical；任一 kind/id/revision 变化必须改变 bytes。

### 4.3 Typed codec、definition fingerprint 与 immutable snapshot

`canonicalizeAdminDefinition` 先把领域输入收敛为可被后续 command/snapshot 共用的不可变事实：

1. 校验 `codec` 是 `Object.prototype` plain closed descriptor。own enumerable data keys恰好并按消费顺序读取 `kind,schemaVersion,maxCanonicalBytes,parse,canonicalBytes`，无 symbol/extra/accessor/inherited/explicit `undefined`；`kind`符合 §4.2，`schemaVersion` 是 primitive string、1～64 UTF-8 bytes safe ASCII token，regex exact `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,63}$`，`maxCanonicalBytes` 是 primitive number、integer `1..1048576`，两 executable members 是 callable。该 1 MiB 是 Admin definition canonical bytes 的全局硬上限，领域 codec 只能声明更小限制；大正文、二进制与多模态内容必须改用 ResultResource ref。
2. 以 `Reflect.apply(parse, undefined, [input])` 恰好调用一次，不给 codec 隐式 `this` authority。parse throw映射为 context-free `ADMIN_INPUT_INVALID`，不透传 raw message/cause/value。parse 成功后，按 §4.3.1 将结果复制成 detached、bounded、deep-frozen safe-value tree；unsafe parse output是 accepted codec 违约，固定抛 `CONTRACT_MISMATCH` + `causeRef="codec.value_graph"`。
3. 以 `Reflect.apply(canonicalBytes, undefined, [frozenDetachedValue])` 恰好调用两次。每次返回后、下一次 callback 前，立即验证并 copy：返回值原型必须 exact 为 `Uint8Array.prototype`，buffer 必须是 non-shared、non-resizable `ArrayBuffer`，byte length为 `1..maxCanonicalBytes`；detached/resizable/SharedArrayBuffer/subclass/typed-array Proxy、读取或复制抛错均为 `CONTRACT_MISMATCH` + `causeRef="codec.canonical_bytes"`。比较两份 private copies 的 length与每一 byte；不同为 `CONTRACT_MISMATCH` + `causeRef="codec.nondeterministic"`。不能只比较 object/buffer identity。
4. 按下述 definition 算法计算 SHA-256，且 production调用链必须真实调用 `CanonicalAdminDefinitionIssuer.issue(...)` 返回 copied/frozen `kind,schemaVersion,definitionFingerprint,value`。runtime brand是不可搬运的class private-name internal slot；返回实例的prototype为`null`、own keys恰好四个string且无symbol/constructor。canonical bytes 不向调用方暴露，codec/callback/class constructor不进入返回值。brand只防止后续 internal TypeScript 调用方跳过 canonicalization，不是 security authority，也不持久化。

#### 4.3.1 safe-value graph 的闭集与硬上限

复制必须是 iterative traversal，不得用无界递归。root depth定义为 0；以下限制在调用 canonical bytes 前全部生效，任何一个超限均是 `CONTRACT_MISMATCH` + `causeRef="codec.value_graph"`：

| 维度 | exact limit / 计数 |
|---|---|
| 允许 leaf | `null`、primitive boolean、primitive string、finite primitive number（保留 `-0`） |
| 允许 container | genuine `Array`；或 `Object.getPrototypeOf(value) === Object.prototype` 的普通对象 |
| 最大 container depth | `64`；child depth = parent depth + 1 |
| 最大 total value nodes | `262144`；root、每个 array element、每个 object property value各计 1，property key不计 node |
| 最大单一 array length | `65536`；own keys只允许连续 canonical index strings `0..length-1` 加内建non-enumerable data key `length`；拒绝 sparse hole、symbol/extra string key或accessor index |
| 最大单一 object own property数 | `4096`；每项必须 enumerable data property，无 symbol/accessor |
| 累计文本预算 | 所有 object key 与 string leaf 的 UTF-8 byte length之和 `<= 4 * maxCanonicalBytes` |

明确拒绝 `undefined`、bigint、symbol、function、`NaN`、`Infinity/-Infinity`、null-prototype、class/Date/RegExp/Map/Set/Weak*、ArrayBuffer/SharedArrayBuffer/DataView/typed array、Promise、accessor、cycle和重复 container alias；因此 accepted graph是tree，不是DAG。Array `length` descriptor必须是non-enumerable、non-configurable data descriptor，值等于validated integer length，`writable`必须是primitive boolean；普通数组的`true`与`Object.freeze`后数组的`false`都合法，不能把immutability误报为非标准数组。不能用伪index/length descriptor改变遍历。所有 prototype/keys/descriptor/array checks必须在 `try/catch` 内；任一 Proxy trap或被撤销 Proxy 抛错都fail closed，不能回显trap error。primitive不走 coercion、`toJSON`、iterator或用户方法。

实现先用 `WeakSet` 对每个 container做seen check，再以固定 observed own-key/index order创建 detached target；普通对象必须用 `Object.defineProperty` 写入新 `{}`，避免 `__proto__` setter语义，属性统一为 enumerable、writable、configurable data property，完成 children 后再 `Object.freeze`。Array逐 index定义，完成后freeze。caller、parse output、codec或 sibling result不得与返回 tree 共享任何 container identity。

#### 4.3.2 canonical framing

本页所有 `FRAME` 共用一个 module-private实现，长度是 payload **byte length** 的四 byte unsigned big-endian，范围 `0..4294967295`：

```text
FRAME(bytes) = U32BE(bytes.byteLength) || bytes
```

definition preimage exact 为：

```text
definitionFingerprint = "sha256:" + lowercaseHex(SHA256(
  UTF8("prologue-admin-definition-v1\0")
  || FRAME(UTF8(codec.kind))
  || FRAME(UTF8(codec.schemaVersion))
  || FRAME(canonicalValueBytes)
))
```

`createImmutableAdminSnapshot` 只消费上一步的 canonical definition，不再运行 domain codec：

1. `input` 先按 plain closed object规则读取，own enumerable data keys恰好为 `ref,owner,state,definition,createdAtMs,updatedAtMs`，无 extra/symbol/accessor/inherited/explicit `undefined`。outer shape失败先于读取 nested values，固定 `ADMIN_INPUT_INVALID`。
2. 然后验证 `definition` 是当前模块唯一 issuer产生的 canonical definition：先在捕获异常的closed boundary内验证object，再真实调用 `CanonicalAdminDefinitionIssuer.isIssued(definition)`，由class lexical method执行`#issued in definition`；prototype exact为`null`、outer frozen、own keys恰好四个string data keys `kind,schemaVersion,definitionFingerprint,value`，无symbol、accessor、extra或`constructor`；kind/schema token valid，fingerprint exact lowercase `sha256:<64 hex>`。无/伪造/private-brand搬运失败、spread/structuredClone/descriptor transplant、Proxy/revoked Proxy、prototype/freeze/fingerprint drift都固定为 `CONTRACT_MISMATCH` + `causeRef="definition.brand"`。重新按 §4.3.1 detached/deep-copy/freeze definition value（文本预算仍使用 `4 * 1048576` 硬 ceiling）；不再运行 domain parse/canonical bytes，也不接受手写同形 object。
3. 以 definition kind调用 `validateExactRef(input.ref, definition.kind)` 得到 detached ref。definition brand/shape precedence高于 ref，确保 malformed internal predecessor不被 caller ref掩盖。
4. 对 internal `OwnerScope` 只做 accepted `kernel/identity.ts` 同形 structural copy/check：plain closed own enumerable data keys恰好 `appId,ownerSubjectId`；`appId` 是 1～128 UTF-8 bytes且 regex `^[a-z0-9]+(?:[._:-][a-z0-9]+)*$`；`ownerSubjectId` 是 1～256 UTF-8 bytes且 regex `^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`。构造新 frozen owner。该检查不是认证；owner 只能由当前 Runtime/application service 传入，public command永不存在此字段。
5. `state` 只接受 primitive string exact `active|disabled`。`createdAtMs`/`updatedAtMs` 必须是 primitive number、integer `0..Number.MAX_SAFE_INTEGER` 且 `createdAtMs <= updatedAtMs`；时间是后续 mutation ledger 从注入的 CTR-ITEM-02-009 `ClockPort` 冻结后传入的事实，helper 不读 `Date.now()`、timer、timezone 或默认值。
6. 按下述 snapshot 算法计算 SHA-256；组装全新 snapshot，其 `value`是步骤2的第二份detached tree，对 ref、owner、value和outer object深冻结后一次性返回。

```text
snapshotFingerprint = "sha256:" + lowercaseHex(SHA256(
  UTF8("prologue-admin-snapshot-v1\0")
  || FRAME(canonicalExactRefBytes(ref, definition.kind))
  || FRAME(UTF8("{\"appId\":" + JSON.stringify(owner.appId) +
                ",\"ownerSubjectId\":" + JSON.stringify(owner.ownerSubjectId) + "}"))
  || FRAME(UTF8("{\"state\":" + JSON.stringify(state) +
                ",\"schemaVersion\":" + JSON.stringify(definition.schemaVersion) +
                ",\"createdAtMs\":" + createdAtMs +
                ",\"updatedAtMs\":" + updatedAtMs + "}"))
  || FRAME(UTF8(definition.definitionFingerprint))
))

```

固定 JSON 键序不得改变。同 kind/schema/canonical value 产生同一 definition fingerprint；owner、revision、state、schema version、timestamps 或 definition fingerprint 的任一变化都必须改变 snapshot fingerprint。definition fingerprint 可作为后续 create command typed payload fingerprint 的精确输入，但 snapshot fingerprint 不得代替 command fingerprint、patch fingerprint、changed-fields digest、storage envelope integrity 或 freeze receipt digest。

### 4.4 错误、状态与禁止替代实现

| 触发 | 稳定错误 | `retry` / `recovery` | 安全上下文 |
|---|---|---|---|
| malformed kind/ref/owner/state/time/value input，domain parse reject | `ADMIN_INPUT_INVALID` | `never` / `fix_input` | `kind` 只在已验证为 safe token 时可带；不带 value/raw cause |
| codec descriptor/output 违约、canonical bytes 非确定/超限、canonical definition brand 缺失 | `CONTRACT_MISMATCH` | `never` / `contract_review` | 可带 bounded `causeRef`；不带 callback stack/body/path |

本任务不产生 `RESOURCE_NOT_FOUND`、`REVISION_CONFLICT`、`RESOURCE_TOMBSTONED`、`REF_STALE` 或 `FINGERPRINT_MISMATCH`；这些需要 repository/current-state/freeze 事实，属后续 Work Order。有效但属于另一 owner namespace 的 ref 由 domain service/store 按 `RESOURCE_NOT_FOUND` 同形处理，不得在本 pure helper 中引入 public owner 来“提前判断”。

本Action production callers使用的 `CONTRACT_MISMATCH.causeRef`闭集恰好为 `codec.descriptor`、`codec.value_graph`、`codec.canonical_bytes`、`codec.nondeterministic`、`definition.brand`；它们均满足factory safe-token grammar。codec descriptor任一shape/value/callability失败使用`codec.descriptor`；不得把field value、callback name、stack或动态path拼进causeRef。

#### 4.4.1 global error precedence 与调用次数

同一调用同时含多个坏值时必须遵循下表；测试以多故障mutant锁定，不允许因对象枚举顺序、callback抛错或hash先后漂移：

| API | 固定 precedence | callback / SHA count on failure |
|---|---|---|
| `createAdminError` | outer closed shape → code → kind → ref → kind/ref equality → currentRevision applicability/value → causeRef applicability/value | callback/SHA均0 |
| `validateExactRef` | expectedKind → outer closed shape → kind equality/value → id → revision | callback/SHA均0 |
| `canonicalExactRefBytes` | 完整 `validateExactRef` → fixed UTF-8 encode | callback/SHA均0 |
| `canonicalizeAdminDefinition` | codec outer shape → kind → schemaVersion → max bytes → parse/canonical callability → parse once → safe graph → canonical call 1 copy → call 2 copy → byte equality → fingerprint SHA | earlier failure使所有later callback/SHA为0；parse failure时canonical=0；graph failure时canonical=0；call1 failure时call2=0；成功SHA=1 |
| `createImmutableAdminSnapshot` | outer closed shape → branded definition shape/value recopy → exact ref → owner → state → createdAtMs → updatedAtMs/order → exact-ref bytes → snapshot SHA | 所有domain callbacks=0；validation失败SHA=0；成功SHA=1 |

`canonicalExactRefBytes` 内部验证不算第二 caller-visible state transition。`createImmutableAdminSnapshot` 计算 fingerprint时允许它恰好调用一次该函数；本任务从不catch/reclassify current owner `sha256Digest` 的内部异常。执行前直接核对该函数仍为同步 bounded-bytes实现；若 owner Contract发生语义变化则停止并先修订设计。

#### 4.4.2 并发、幂等、崩溃与恢复

- production模块不得有可变 module-global、memo/cache、counter、WeakMap、locale/random/clock/environment/path读取。module-private issuer class/private method与冻结policy/constants是仅有module-scoped values；不得建立runtime `Symbol`、brand registry、WeakSet/WeakMap issuance table或可变class static field。
- N个并行调用只共享不可变code/constants；相同 facts与遵守Contract的codec产生byte-equivalent digest但每次返回 fresh ref/owner/value/outer/bytes。双调用只检测同一 `canonicalizeAdminDefinition` invocation 内相邻两次输出；无状态helper不能识别跨调用的 `A,A` 后 `B,B`。跨 invocation 稳定性由domain codec owner Contract/source conformance负责，fixed test codec会重复比较；一旦owner实现被证明违约则阻断该source，不声称当前helper必然为该模式抛 `CONTRACT_MISMATCH`。
- pure计算没有CAS、lease、mutation queue或durable idempotency row；重复调用是安全重算，不得声称实现 command replay guarantee。
- 无 signal/deadline API；caller在调用前取消则调用次数0，调用开始后同步完成/抛错。不存在中途async取消、timeout或partial response。
- process在验证/hash期间崩溃时没有外部side effect或可恢复事实。response丢失只丢失一个pure return；restart以同facts重算。无需rollback/reconcile，不得写临时文件、journal或自动重放外部effect。

**禁止替代实现：**

- 不得把 `host/contract.ts` compatibility re-export误认成 owner；不得在 ITEM-06 复制 SHA 或声明另一个 `ExactRef`/`OwnerScope`。
- 不得使用 shallow freeze、TypeScript `readonly` 或直接保留 codec/caller object 来声称 immutable。
- 不得使用 `JSON.stringify(arbitraryObject)`、locale sorting、对象枚举顺序、时钟、随机、路径或 function identity 生成 canonical bytes/fingerprint。
- 不得通过 name/latest lookup 补 ref，不得把 revision `0`、expectedRevision 或 owner 塞入 ref。
- 不得把 codec executable object/callback 写入 snapshot，不得从 snapshot helper 直达 Host/store/event。
- 不得catch Proxy trap后继续、调用getter/`toJSON`/iterator、递归遍历无界graph、接受repeated alias/DAG，或用 hash equality替代两份canonical byte逐byte比较。

## 5. Contract

### CTR-ITEM-02-001

- **Surface：** ITEM-02 identity/owner authority；accepted `ExactRef`/`OwnerScope` declaration source由后置accepted amendment ACT-ITEM-02-002-D固定为 `packages/sdk/src/kernel/identity.ts`。ACT-ITEM-02-002 的 `host/contract.ts` 只作type re-export，不是 owner，也不是本任务 import path。
- **输入 / 输出：** ITEM-02 `ExactRef<K>` + Runtime-derived `OwnerScope` → detached frozen exact ref；snapshot 只嵌入 copied owner facts，不 mint/认证 owner，public command 无 owner override。
- **稳定错误：** malformed Admin primitive 映射为 `ADMIN_INPUT_INVALID`；本任务不改写 ITEM-02 Runtime/Host 错误。
- **Mock / 消费方：** synthetic Runtime owner 只测形状与隔离，不声称 Host authentication/security；本 snapshot helper 以及后续 mutation/query/freeze/attachment 消费。
- **版本：** 类型与 owner semantics跟随 ITEM-02 SDK SemVer / shared-kernel source；类型字段、declaration owner、safe-ID grammar或identity authority变化是 breaking review，必须重签 §2.2 pins。

### CTR-ITEM-06-001

- **Surface：** typed create/register 的 canonical definition、exact ref 与 immutable snapshot primitive。
- **输入 / 输出：** Runtime-derived owner + codec-owned kind/schema + typed definition + 后续 mutation service 产生的 revision-1 ref → canonical definition/definition fingerprint + revision-1 immutable snapshot；本任务不产生 mutation receipt。
- **稳定错误：** `ADMIN_INPUT_INVALID`、`CONTRACT_MISMATCH`；`RESOURCE_ALREADY_EXISTS`/`IDEMPOTENCY_CONFLICT` 由 WO-ITEM-06-002 拥有。
- **Mock / 消费方：** synthetic typed codec + fixed owner/ref/time 使用同一 production helper；14 个 domain Admin service 和 ITEM-27 collection registration 经 WO-ITEM-06-002 间接消费。
- **版本：** create command envelope `1`；domain schema 拥有 codec version；definition/snapshot fingerprint preimage 变化是 breaking。

### CTR-ITEM-06-002

- **Surface：** typed update/replace 的 next-definition 与 next-revision snapshot primitive。
- **输入 / 输出：** exact current ref + next typed value + Runtime owner + schema/timestamps → canonical definition/definition fingerprint + revision+1 immutable snapshot；CAS expectedRevision 由后续 service/store 处理，本任务不生成 changed-fields digest/receipt。
- **稳定错误：** malformed primitive 为 `ADMIN_INPUT_INVALID`，codec 违约为 `CONTRACT_MISMATCH`；not-found/conflict/tombstoned/idempotency 错误不在本 helper 伪造。
- **Mock / 消费方：** fixed codec/ref revision matrix，不使用 repository mock 代替 pure test；WO-ITEM-06-002 mutation service 与各领域 update/binding service 消费。
- **版本：** update envelope `1`；exact-ref canonical schema 或 definition/snapshot preimage 变化为 breaking。

### CTR-ITEM-06-004

- **Surface：** get/list/query 所需 exact ref 与 immutable materialization primitive。
- **输入 / 输出：** get exact ref 或 repository 按 typed codec 解码的 exact stored facts → deep-immutable typed snapshot；同一 facts 反复 materialize 得到相同 fingerprint，本任务不接受 filter/cursor。
- **稳定错误：** malformed/corrupt typed materialization 为 `ADMIN_INPUT_INVALID` 或 `CONTRACT_MISMATCH`；`RESOURCE_NOT_FOUND`/`QUERY_INVALID`/`CURSOR_INVALID` 属 WO-ITEM-06-003/repository。
- **Mock / 消费方：** deterministic synthetic codec/materialization 不宣称存储、隔离或跨重启能力；App/catalog/Agent 经领域 facade 消费，不 deep import 本文件。
- **版本：** query envelope `1`；filter 只能 additive；snapshot schema/fingerprint 改变需 contract/API review。

## 6. 行为与边界

| 类别 | 场景 | 可观察结果 |
|---|---|---|
| 正常 / BEH-ITEM-06-001 | valid kind/ref/owner/value/time 依次 canonicalize/materialize | exact revision 保留，固定 bytes/fingerprint，返回值深冻结且不 alias |
| 负向 / BEH-ITEM-06-002 | invalid definition/ref/codec/state/time 或 kind mismatch | 在 repository/domain effect 前返回稳定安全错误，无部分 snapshot |
| owner 隔离 | 同 kind/id/revision/value 但 Runtime owner 不同 | fingerprint 必须不同；是否可读仍由领域 service/store 决定，跨 owner 与不存在同形 |
| 并发 | 多个调用并行处理相同 frozen facts | 无共享可变状态；所有 bytes/fingerprint 相同，返回对象彼此不 alias |
| 幂等 | 同一输入重复调用 | 计算结果确定，但不读写 idempotency receipt；command replay 属 WO-ITEM-06-002 |
| 取消 / 超时 | outer operation 在 helper 调用前取消 | helper 同步且不接受 signal/deadline、无 I/O；caller 不调用即零影响 |
| 崩溃 / 恢复 | process 在 pure validation/hash 期间终止 | 无 durable fact 可恢复、无外部结果不确定；重启后重算即可，不进入 reconciliation |
| 安全 / 隐私 | value/codec/raw cause 含 prompt、auth metadata、path 或 secret-like text | error/log 不回显；value 不进 canonical error/context；大正文/二进制必须用 ResultResource ref，不塞入本 safe graph |

### 允许修改（恰好四个文件）

- `packages/sdk/src/kernel/admin/errors.ts` (`create_or_modify`)
- `packages/sdk/src/kernel/admin/exact-ref.ts` (`create_or_modify`)
- `packages/sdk/src/kernel/admin/snapshot.ts` (`create_or_modify`)
- `packages/sdk/test/item-06/exact-ref.test.ts` (`create_or_modify`)

### 禁止修改 / 越界

- `packages/sdk/src/host/contract.ts`、`packages/sdk/src/kernel/identity.ts`、`packages/sdk/src/kernel/sha256.ts` 及任何 ITEM-02 文件；前置缺失时停止，不在本 WO 补它。
- `packages/sdk/src/kernel/admin/commands.ts`、`mutation-service.ts`、`queries.ts`、`cursor.ts`、`delete-policy.ts`、`tombstone.ts`、`freeze-service.ts`、`attachment-registry.ts`、`public.ts` 及所有领域 registration/repository/service。
- `packages/sdk/test/fixtures/item-06/**`、其他 ITEM-06 tests、package exports、API report、Item README/plan/contract/behavior、roadmap 和产品文档。
- 任何 Adeptify/CodePilot/Pi/qm 运行时依赖或未登记源码复制。

## 7. 验收

### 7.1 closed inline oracle（无第五个 fixture 文件）

`exact-ref.test.ts` 顶层必须定义并立即 `Object.freeze` 一份 test-owned `AdminPrimitiveOracleV1` literal。它不是 production export、不是新的 repository entity，也不写 JSON/snapshot/result目录；root own enumerable data keys恰好为 `header,cases,digestVectors,mutants`，nested对象也必须closed/frozen。candidate source不得import该oracle，test不得从candidate output生成 expected。

```ts
type AdminPrimitiveCaseCategory =
  | "errorPolicy" | "errorSafety" | "exactRefAccept" | "exactRefReject"
  | "definitionAccept" | "definitionReject" | "snapshotAccept"
  | "snapshotReject" | "determinismRecovery";

interface AdminPrimitiveOracleCaseV1 {
  readonly caseId: string;
  readonly category: AdminPrimitiveCaseCategory;
  readonly expected: "accept" | "ADMIN_INPUT_INVALID" | "CONTRACT_MISMATCH";
}

interface AdminPrimitiveOracleV1 {
  readonly header: Readonly<{
    schemaVersion: 1;
    oracleId: "AdminPrimitiveOracle/1";
    caseCounts: Readonly<Record<AdminPrimitiveCaseCategory, number>>;
    caseTotal: 104;
    mutantCount: 18;
  }>;
  readonly cases: readonly AdminPrimitiveOracleCaseV1[];
  readonly digestVectors: readonly Readonly<{
    vectorId: "vector-a" | "vector-b";
    exactRefCanonicalHex: string;
    expectedDefinitionFingerprint: `sha256:${string}`;
    expectedSnapshotFingerprint: `sha256:${string}`;
  }>[];
  readonly mutants: readonly Readonly<{ mutantId: string; expectedKilled: true }>[];
}
```

case category与exact count固定如下；`cases`总数必须104、`caseId` unique并按UTF-16 code-unit严格递增，每个category数量逐项相等。每一case都必须直接调用production API并以hand-authored input/call counter/frozen/identity/bytes/error projection断言，不能只有字符串登记：

| category | count | 必须覆盖 |
|---|---:|---|
| `errorPolicy` | 21 | 每个code恰好一次；retry/recovery逐项等于§4.1.1 |
| `errorSafety` | 11 | bad factory shape/code/kind/ref/currentRevision/causeRef、getter/Proxy、context copy/freeze、stack/raw cause/redaction |
| `exactRefAccept` | 10 | kind/id/revision最小/最大边界、detached/frozen、fresh bytes、两固定vectors |
| `exactRefReject` | 22 | bad expectedKind、null/array/class/null-proto、extra/symbol/inherited/accessor/Proxy、wrong kind、bad id、0/overflow/float/string revision |
| `definitionAccept` | 8 | leaf/nested/ordinary+frozen array/`-0`、detached deep freeze、codec `this===undefined`、exact callback count、vector fingerprint |
| `definitionReject` | 14 | descriptor drift、parse throw、unsafe leaf/container、cycle/DAG、depth/node/array/property/text bounds、non-byte/shared/resizable/subclass/detached result、size/nondeterminism |
| `snapshotAccept` | 5 | active/disabled、owner/time边界、fresh nested identities、两固定vectors |
| `snapshotReject` | 5 | outer shape、handmade/unfrozen/transplanted brand与prototype/constructor reflection、ref mismatch、owner drift、tombstone/time invalid |
| `determinismRecovery` | 8 | repeat/parallel, post-call source mutation, failed-then-clean retry, response-loss/restart recompute, one-field fingerprint perturbations |

### 7.2 independent digest oracle 与固定 vectors

test-only oracle必须从 `node:crypto` import `createHash`，自己手写 `U32BE`、concatenation、fixed JSON/preimage，并逐byte与production结果比较；禁止import `kernel/sha256.ts`、调用 `canonicalExactRefBytes` 来生成expected、读取golden snapshot或更新expected。两行hard-coded vectors是review anchor：

| Vector | exact inputs | exact-ref canonical hex | expected definition fingerprint | expected snapshot fingerprint |
|---|---|---|---|---|
| `vector-a` | ref=`model/id-1/1`; schema=`model.v1`; canonical value UTF8=`{"name":"alpha"}`; owner=`app.test/owner-1`; state=`active`; times=`1000/1000` | `70726f6c6f6775652d65786163742d7265662d7631007b226b696e64223a226d6f64656c222c226964223a2269642d31222c227265766973696f6e223a317d` | `sha256:f1597f20912568aa9181ae30cd7e13e1f715ba8de3dbe5d0bc834e136ce90ab5` | `sha256:72fb48d829cce1cab26b7db03fb567df4b932da89e147d7539ccee294ed08e45` |
| `vector-b` | ref=`skill/skill.alpha/2147483647`; schema=`skill.v2`; canonical value UTF8=`null`; owner=`app-1/subject/1`; state=`disabled`; times=`0/9007199254740991` | `70726f6c6f6775652d65786163742d7265662d7631007b226b696e64223a22736b696c6c222c226964223a22736b696c6c2e616c706861222c227265766973696f6e223a323134373438333634377d` | `sha256:077278d2ea5ee93c4ff21e71bbccb78b00d4483b42e15ca681ce57fa6512d565` | `sha256:9740ba23d2f5a3141345534bf1bffda4437b7201dd3cf7d9552ff05d9f75c502` |

### 7.3 positive / negative / recovery / concurrency matrix

| Matrix lane | exact assertions |
|---|---|
| positive | 21 policies；10 ref accepts；8 definition accepts；5 snapshot accepts；exact deep freeze、fresh identity与two digest vectors |
| negative / security | all closed-shape/type/range/kind/owner/state/time/brand/graph/bytes rejects；getter与throwing/revoked Proxy不被求值；error只含allowlisted safe context |
| boundary | kind 1/64、id 1/256、schema 1/64、revision 1/2147483647、time 0/MAX_SAFE_INTEGER、canonical bytes 1/1048576、depth 64、array 65536、properties 4096、nodes 262144与每项+1 |
| recovery | parse/canonical failure无partial return/cached value；response loss/restart以同facts + Contract-conformant codec重算；bad codec后clean codec不受污染；source object post-call mutation不改结果 |
| concurrency | `Promise.all`只作为parallel scheduler调用同步functions；固定deterministic codec的64个same-facts calls digest相等、所有returned containers互不alias；同一invocation内相邻输出变化被双调用抓住，`A,A`后`B,B`属codec owner跨调用违约、不作helper可检测承诺 |
| cancel / timeout | helper无signal/deadline；pre-call cancel由caller令API count=0；started call只同步return/throw，无timer与partial output |
| consumer | test只import本WO三production files + test-only Node/Vitest；不import commands/query/delete/freeze/attachment/public/Host implementation |

### 7.4 mutation oracle（exact 18/18）

test必须逐个运行以下named mutant或等价局部mutation function，并证明至少一个明确case失败；只grep source、unused mutant、candidate生成expected、snapshot update、`expect.anything()`不算kill：

1. `M01_ERROR_POLICY_SECOND_TABLE`；
2. `M02_ERROR_RAW_CAUSE_OR_STACK`；
3. `M03_ERROR_GETTER_OR_CONTEXT_ALIAS`；
4. `M04_HOST_REEXPORT_AS_IDENTITY_OWNER`；
5. `M05_REF_ACCEPTS_ZERO_OR_WRONG_KIND`；
6. `M06_REF_GETTER_OR_PROXY_TRAP_ESCAPE`；
7. `M07_REF_PREIMAGE_MISSING_NUL_OR_FIXED_ORDER`；
8. `M08_SHALLOW_FREEZE_OR_CALLER_ALIAS`；
9. `M09_SAFE_GRAPH_ACCEPTS_CYCLE_OR_DAG`；
10. `M10_SAFE_GRAPH_OFF_BY_ONE_BOUNDS`；
11. `M11_CODEC_PARSE_TWICE_OR_BOUND_THIS`；
12. `M12_CODEC_CANONICAL_ONCE_ONLY`；
13. `M13_CODEC_BUFFER_ALIAS_OR_IDENTITY_COMPARE`；
14. `M14_DEFINITION_OMITS_SCHEMA_OR_U32BE`；
15. `M15_SNAPSHOT_OMITS_OWNER_OR_REVISION`；
16. `M16_SNAPSHOT_OMITS_STATE_OR_TIMES`；
17. `M17_TRANSFERABLE_OR_HANDMADE_BRAND_OR_TOMBSTONE_ACCEPTED`；
18. `M18_CLOCK_RANDOM_LOCALE_OR_GENERIC_STRINGIFY`。

score exact `18/18`；header/array/count/order/mutant score均由focused test先验，失败时不得运行partial pass report。

### 7.5 unique write allowlist / denylist

Runtime executor唯一write allowlist恰好四个路径，mode均为`create_or_modify`：

1. `packages/sdk/src/kernel/admin/errors.ts`
2. `packages/sdk/src/kernel/admin/exact-ref.ts`
3. `packages/sdk/src/kernel/admin/snapshot.ts`
4. `packages/sdk/test/item-06/exact-ref.test.ts`

exact denylist是repository其余全部路径，尤其 `kernel/identity.ts`、`kernel/sha256.ts`、`host/**`、future `kernel/admin/**`、其他tests/fixtures、public/testing/index/package/API report、all docs、package/lock/`node_modules`、scripts/config/build/Cargo/Rust、reference/vendor/product files。禁止额外fixture/result/dump/archive/evidence目录。

source-level deny：Host/barrel/deep import；`export *`/default/dynamic/namespace import；第二 `ExactRef`/`OwnerScope`/AdminError policy/SHA；public owner input；`Record<string, unknown>`/`any`/double cast；getter/coercion/`toJSON`/iterator；fs/path/network/env/console/timer/random/locale；latest/name resolver；Store/Port/repository/event/attachment/tombstone；Adeptify/Nexus/CodePilot runtime dependency。

### 7.6 Definition of Done

- [x] `DOD-01` current owner sources与四target是regular files、无同路径并行writer，predecessor tests通过；实现后four-file write scope成立。
- [x] `DOD-02` `errors.ts`是唯一factory，21 codes policy逐项相等，safe context closed/copied/frozen且stack/raw cause/body/path/owner不泄漏。
- [x] `DOD-03` `ExactRef`/`OwnerScope`只type-import canonical `kernel/identity.ts`；Host只是current compatibility type re-export，production target无Host import/第二声明/latest resolver。
- [x] `DOD-04` exact ref、definition、snapshot的canonical bytes/preimages通过independent Node crypto与two hard-coded vectors；production只消费current owner `sha256Digest`。
- [x] `DOD-05` codec、safe tree、private-name issuance、snapshot均closed/bounded/detached/deep-frozen；普通/冻结数组均通过，Symbol/descriptor transplant、Proxy/accessor/cycle/DAG/unsafe bytes/nondeterminism按固定precedence fail closed。
- [x] `DOD-06` 104/104 cases与18/18 mutants通过；normal/negative/boundary/recovery/concurrency/cancel/security lanes无skip/todo/only/snapshot update。
- [x] `DOD-07` pure boundary成立：Store/Host/Clock/CAS/lease/idempotency/event/log/file/network调用0；crash/response-loss/restart只安全重算。
- [x] `DOD-08` 第7.7节8个direct descriptors按阶段执行且exit均0；没有调用package manager，package/lock无本任务diff。
- [x] `DOD-09` public/package/API Report/未来Admin/上游source无本executor写入；targeted AST/import/security、required four-target dirty-set、scoped whitespace与documentation gates通过。no-fifth由主线程查看实际Agent writes与最终diff，不建立全树hash。
- [x] `DOD-10` handoff只报告实际四文件diff、104/18分数、8个command结果与unresolved；不输出SHA manifest或额外结果文件。

### 7.7 direct Node / Vitest / ES2024 strict TypeScript argv

全部descriptor的`cwd`固定repository root `.`；argv逐元素直传，不经shell、Corepack、pnpm/npm/yarn、package script或其他wrapper。timeout到期必须终止process tree，`expectedExitCode`固定0。descriptors 1、2在首次target write前运行；3～8在实现完成后运行。Vitest env必须在spawn时与当前environment合并后覆盖为shown values。

Toolchain、current target 与修正seam（preflight only）：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';if(process.version!=='v24.14.0')throw new Error('NODE:'+process.version);for(const[p,v]of[['node_modules/vitest/package.json','4.1.10'],['node_modules/typescript/package.json','5.9.3']]){const x=JSON.parse(fs.readFileSync(p,'utf8'));if(x.version!==v)throw new Error('TOOL:'+p+':'+x.version)}const ps=['packages/sdk/src/kernel/admin/errors.ts','packages/sdk/src/kernel/admin/exact-ref.ts','packages/sdk/src/kernel/admin/snapshot.ts','packages/sdk/test/item-06/exact-ref.test.ts'];for(const p of ps){const s=fs.lstatSync(p);if(!s.isFile()||s.isSymbolicLink())throw new Error('TARGET:'+p)}const snapshot=fs.readFileSync(ps[2],'utf8');if(!snapshot.includes('CanonicalAdminDefinition')||!snapshot.includes('createImmutableAdminSnapshot'))throw new Error('CORRECTION_SEAM');"],"timeoutMs":30000,"expectedExitCode":0}
```

Accepted ITEM-02 predecessor behavior/owner：

```json
{"cwd":".","env":{"CI":"1","NO_COLOR":"1"},"argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-02/identity.test.ts","packages/sdk/test/item-02/shared-kernel-type-owner.test.ts"],"timeoutMs":120000,"expectedExitCode":0}
```

Focused 104-case / 18-mutant behavior：

```json
{"cwd":".","env":{"CI":"1","NO_COLOR":"1"},"argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-06/exact-ref.test.ts"],"timeoutMs":180000,"expectedExitCode":0}
```

ES2024 / NodeNext strict TypeScript：

```json
{"cwd":".","argv":["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/kernel/admin/errors.ts","packages/sdk/src/kernel/admin/exact-ref.ts","packages/sdk/src/kernel/admin/snapshot.ts","packages/sdk/test/item-06/exact-ref.test.ts"],"timeoutMs":120000,"expectedExitCode":0}
```

Single-owner/import/private-issuance/security AST gate：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';import ts from'./node_modules/typescript/lib/typescript.js';const identity=fs.readFileSync('packages/sdk/src/kernel/identity.ts','utf8'),host=fs.readFileSync('packages/sdk/src/host/contract.ts','utf8'),path='packages/sdk/src/kernel/admin/snapshot.ts',snapshot=fs.readFileSync(path,'utf8'),ps=['packages/sdk/src/kernel/admin/errors.ts','packages/sdk/src/kernel/admin/exact-ref.ts',path],ss=ps.map(p=>fs.readFileSync(p,'utf8')).join('\n');if((identity.match(/export type ExactRef</g)||[]).length!==1||(identity.match(/export type OwnerScope/g)||[]).length!==1)throw new Error('IDENTITY_OWNER');if(!host.includes('export type { ExactRef, OwnerScope } from \"../kernel/identity.js\"'))throw new Error('HOST_REEXPORT');for(const q of ['/host/','host/contract','export type ExactRef','export type OwnerScope','export *','export default','import(','require(','node:crypto','node:fs','node:path','process.','console.','globalThis','Date.now','setTimeout','Math.random','localeCompare','fetch(','WebSocket','@adeptify/','Nexus','CodePilot'])if(ss.includes(q))throw new Error('DENY:'+q);const sf=ts.createSourceFile(path,snapshot,ts.ScriptTarget.ES2024,true,ts.ScriptKind.TS);if(sf.parseDiagnostics.length)throw new Error('PARSE');let phantom=0,issuer=null,privateIn=0,issueCalls=0,checkCalls=0;function mods(n){return ts.canHaveModifiers(n)?ts.getModifiers(n)||[]:[]}function enclosingFunction(n){for(let p=n.parent;p;p=p.parent)if(ts.isFunctionDeclaration(p)||ts.isMethodDeclaration(p)||ts.isFunctionExpression(p)||ts.isArrowFunction(p))return p;return null}function visit(n){if(ts.isVariableDeclaration(n)&&ts.isIdentifier(n.name)&&n.name.text==='canonicalAdminDefinitionBrand'){const statement=n.parent.parent;if(n.initializer||!ts.isVariableStatement(statement)||!mods(statement).some(m=>m.kind===ts.SyntaxKind.DeclareKeyword))throw new Error('PHANTOM_RUNTIME');phantom+=1}if(ts.isClassDeclaration(n)&&n.name?.text==='CanonicalAdminDefinitionIssuer'){if(issuer||mods(n).some(m=>m.kind===ts.SyntaxKind.ExportKeyword||m.kind===ts.SyntaxKind.DefaultKeyword))throw new Error('ISSUER_OWNER');issuer=n}if(ts.isCallExpression(n)&&ts.isIdentifier(n.expression)&&n.expression.text==='Symbol')throw new Error('RUNTIME_SYMBOL');if(ts.isNewExpression(n)&&ts.isIdentifier(n.expression)){const name=n.expression.text;if(name==='Map'||name==='Set'||name==='WeakMap')throw new Error('BRAND_REGISTRY:'+name);if(name==='WeakSet'){const f=enclosingFunction(n);if(!f||!ts.isFunctionDeclaration(f)||f.name?.text!=='copySafeValue')throw new Error('WEAKSET_SCOPE')}}if(ts.isBinaryExpression(n)&&n.operatorToken.kind===ts.SyntaxKind.InKeyword&&ts.isPrivateIdentifier(n.left)&&n.left.text==='#issued')privateIn+=1;if(ts.isCallExpression(n)&&ts.isPropertyAccessExpression(n.expression)&&ts.isIdentifier(n.expression.expression)&&n.expression.expression.text==='CanonicalAdminDefinitionIssuer'){if(n.expression.name.text==='issue')issueCalls+=1;if(n.expression.name.text==='isIssued')checkCalls+=1}ts.forEachChild(n,visit)}visit(sf);if(phantom!==1||!issuer||privateIn!==1||issueCalls!==1||checkCalls<1)throw new Error('ISSUANCE_CHAIN:'+phantom+':'+privateIn+':'+issueCalls+':'+checkCalls);const names=issuer.members.filter(ts.isMethodDeclaration).map(m=>ts.isPrivateIdentifier(m.name)?m.name.text:ts.isIdentifier(m.name)?m.name.text:'');if(names.filter(n=>n==='#issued').length!==1||names.filter(n=>n==='issue').length!==1||names.filter(n=>n==='isIssued').length!==1||issuer.members.some(m=>ts.isPropertyDeclaration(m)&&mods(m).some(x=>x.kind===ts.SyntaxKind.StaticKeyword)))throw new Error('ISSUER_SHAPE');for(const q of ['Object.setPrototypeOf(this, null)','Object.freeze(this)','Object.freeze(CanonicalAdminDefinitionIssuer.prototype)','Object.freeze(CanonicalAdminDefinitionIssuer)'])if(!snapshot.includes(q))throw new Error('ISSUER_FENCE:'+q);for(const p of ['packages/sdk/src/index.ts','packages/sdk/src/public.ts'])if(fs.existsSync(p)){const s=fs.readFileSync(p,'utf8');for(const q of ['createAdminError','validateExactRef','canonicalizeAdminDefinition','createImmutableAdminSnapshot'])if(s.includes(q))throw new Error('PUBLIC:'+p+':'+q)}"],"timeoutMs":30000,"expectedExitCode":0}
```

Required four-target dirty-set gate（不伪称全仓 no-fifth attribution）：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import{spawnSync}from'node:child_process';const allow=['packages/sdk/src/kernel/admin/errors.ts','packages/sdk/src/kernel/admin/exact-ref.ts','packages/sdk/src/kernel/admin/snapshot.ts','packages/sdk/test/item-06/exact-ref.test.ts'].sort();const r=spawnSync('git',['status','--porcelain=v1','-z','--untracked-files=all','--',...allow],{encoding:'utf8'});if(r.status!==0)process.exit(r.status??1);const got=r.stdout.split(String.fromCharCode(0)).filter(Boolean).map(v=>v.slice(3)).sort();if(JSON.stringify(got)!==JSON.stringify(allow))throw new Error('ALLOWLIST:'+JSON.stringify(got));"],"timeoutMs":30000,"expectedExitCode":0}
```

Documentation structure：

```json
{"cwd":".","argv":["node","scripts/check-docs.mjs"],"timeoutMs":30000,"expectedExitCode":0}
```

Scoped whitespace / EOF：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';for(const p of ['docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-001.md','docs/items/ITEM-06-admin-registry/README.md','docs/items/ITEM-01-repository-governance/roadmap.md','packages/sdk/src/kernel/admin/errors.ts','packages/sdk/src/kernel/admin/exact-ref.ts','packages/sdk/src/kernel/admin/snapshot.ts','packages/sdk/test/item-06/exact-ref.test.ts']){const s=fs.readFileSync(p,'utf8');if(!s.endsWith('\n'))throw new Error('EOF:'+p);for(const[l,n]of s.split('\n').map((v,i)=>[v,i+1]))if(/[ \t]+$/u.test(l))throw new Error('WS:'+p+':'+n);}"],"timeoutMs":30000,"expectedExitCode":0}
```

## 8. 失败与恢复

| failure / window | exact result | 唯一 recovery owner / 动作 |
|---|---|---|
| current owner source/Contract语义改变、toolchain不可用或predecessor test失败 | target write固定0；不从相邻文件猜兼容 | 对应ITEM-01/02/06 owner先修设计或source，再重新运行定向门 |
| four target任一缺失、非regular file或存在同路径并行writer | 不覆盖、不merge unknown work；target write固定0 | 主线程先裁决owner与工作范围，再重新preflight |
| validation/parse/safe graph/canonical callback失败 | 同步抛出单一frozen error；return、SHA、Store、log、durable fact为0（按§4.4 precedence） | caller修input或domain codec owner修Contract；用clean facts重新调用 |
| accepted canonical callback第二次输出不同/unsafe | `CONTRACT_MISMATCH`；definition/snapshot均未返回 | domain codec owner修determinism/bytes contract；不得在helper缓存第一次结果 |
| SHA source在valid bounded bytes上异常 | 无半definition/snapshot；不catch为Admin业务错误 | ITEM-02 synchronous SHA owner修复；修复并通过对应测试后重算 |
| process crash / response loss | 无外部fact、receipt或unknown effect；只丢pure result | restart后以同facts安全重算；不创建journal/reconcile/rollback |
| focused/TS/mutation/targeted static gate失败 | Action不accepted；不得删case、放宽bounds或改expected制造通过 | 只修本WO四文件；若必须改Contract/owner/preimage则停止并先修订设计 |
| package/lock或依赖发生本任务diff | 即使focused test green也拒绝handoff | 本WO不运行package manager；只撤销本任务造成的越界，保留其他工作 |
| reviewer依据Agent writes + final diff确认unexpected fifth path或public/upstream diff | scope violation；不擅自回滚用户工作 | executor只撤销自身越界；required-target gate不伪称全仓归因证明 |

rollback范围只包含executor在本Action创建/修改的四个allowlist文件，且必须用可恢复、精确path方式；禁止reset/checkout其他共享改动。已经返回的pure object从不持有live owner/codec/caller引用，不需要compensation。

### 8.1 handoff

completion handoff只含：实际four-file diff；104/104 case与18/18 mutant score；8个direct descriptor结果；two product digest vectors；unresolved。不要输出逐文件checksum/SHA manifest、全树snapshot或独立结果目录，不声称Host authentication、durability、CAS、cursor、crash reconciliation、public API或domain registration已完成。

## 9. 开工顺序

1. 确认页首仍为`设计状态=ready / 执行状态=ready`，并完整读取本页；只读核对三份accepted predecessor WO状态。
2. 在首次target write前运行§7.7 descriptors 1、2：toolchain/current targets与predecessor behavior必须通过；不满足按§8停止。
3. 只读复核 `errors.ts` 与 `exact-ref.ts` 候选；除非 revision 4 focused/strict 暴露直接相关缺陷，否则保持其行为不变。
4. 定点修改 `snapshot.ts`：删除runtime Symbol descriptor brand，改为module-private class private-name issuance；保留ordinary/frozen array、safe graph、preimage与public internal exports不变。
5. 定点修改唯一test：在现有104 rows内真实驱动 ordinary/frozen array、symbol/descriptor transplant、spread/structuredClone、prototype/constructor/Proxy/revoked拒绝；更新M17但保持104/18 closed header与two digest vectors。
6. 先运行focused与strict，证明修正没有改变两固定digest和其他102-row语义；逐一证明18 named mutants均真实被case杀死。
7. 运行descriptors 3～8；修复focused/strict/static/target-set/docs/whitespace失败，禁止修改denied paths。
8. 主线程查看实际Agent writes与最终diff，确认没有package/lock/public/upstream或第五路径的本任务改动；不做全树checksum。
9. reviewer复核source owner/import direction、error precedence、safe graph bounds、preimage bytes、Proxy/redaction、fresh/deep-freeze、pure crash/restart边界与four-file scope。
10. 按§8.1 handoff；accepted后仅由maintainer更新此WO implementation状态和Item/roadmap投影，executor不顺带领取WO-ITEM-06-002。
