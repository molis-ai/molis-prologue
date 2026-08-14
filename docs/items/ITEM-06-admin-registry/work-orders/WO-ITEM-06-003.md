# WO-ITEM-06-003 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件和下文列出的 accepted 前置产物；不得从相邻 Item、历史实现或文件名补猜 query/cursor 语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-06` / `ACT-ITEM-06-003` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |

**实现验收：** 本任务已更新为 `ready / done`。三文件 allowlist 已完成；focused Vitest 9/9、strict TypeScript 与 scoped diff gate 均通过。独立 Grok 初审确认 production 的 typed canonical query、exact get、single raw-page sparse/empty list、opaque cursor、copy/freeze 与 Host/Admin error owner 符合 Contract；correction 复验进一步确认 401 rows + limit 200 三页固定顺序、binding drift 与同 token 真并发、cursor 消费后 projection failure/禁 replay，以及 no-second-owner 与 `mutationAfterPage` 均由真实测试闭合。未决项为无。

## 1. 功能与目标

为每个concrete domain Admin service提供typed `get/list` query primitive。App只提交exact ref，或领域`Filter + limit + opaque cursor`；Runtime注入owner，domain registration注入kind、stored-record codec与typed query codec。返回值只包含exact immutable live snapshot或domain allowlist`Summary` page。

本任务冻结的最小正确分页方案是：

1. AtomicStore/Host 对固定 kind 的 raw non-null rows 只按 `(id UTF-16 code-unit, revision numeric)` 升序排列。value是opaque `AdminStoredRecord` bytes，Host不知道live/tombstone，也不按domain field排序。
2. 每次 Admin `list` **恰好调用一次** `AtomicStorePort.list`。ITEM-06先跳过当前raw page中的typed tombstone，再只过滤/投影live snapshot；不继续扫描后页填满`items`。
3. 因此 Admin page 允许 `items.length < limit`，也允许 `items=[]` 同时仍存在 `nextCursor`。整条 raw window 是否结束只看 Host `nextCursor` 是否缺省，不看匹配数。
4. Host 是 immutable snapshot window 与 opaque single-use cursor 的唯一 owner。ITEM-06 原样 pass-through token，不签发、解析、重签、缓存、持久化或用第二 token 包装它。

对用户的可观察结果：

- 分页期间的 create/update/delete 不改变已建立 window 的 rows、bytes、ref、revision 和 snapshot digest。
- filter或fixed query identity改变、token tamper/replay/expiry/restart、owner/kind/stored-record codec/window改变都稳定`CURSOR_INVALID`，绝不fallback。
- exact get可对same-owner deleted ref稳定返回`RESOURCE_TOMBSTONED`；cross-owner仍与absent同形。
- list只输出domain明确投影的typed live summary；tombstone/definition body、prompt、auth metadata、secret、callback、owner、filter/cursor原文和裸路径不进入page/error/log。

## 2. 必要背景与系统边界

### 2.1 必须存在的 accepted 前置产物

| 前置 | 实现者需要的产物 | 本任务只消费的事实 |
|---|---|---|
| `WO-ITEM-02-001` | `packages/sdk/src/kernel/sha256.ts` | 唯一同步 browser-safe `sha256Digest`；不复制 SHA |
| `WO-ITEM-02-002` | `packages/sdk/src/host/contract.ts` | `AtomicStorePort`、`CanonicalStoreCodec`、`StablePage`等真实Port/page types；Host identity alias仅是compatibility re-export |
| `WO-ITEM-02-002-D` | `packages/sdk/src/kernel/identity.ts` | `ExactRef<K>` / `OwnerScope`唯一declaration owner与`deriveOwnerNamespaceDigest` |
| `WO-ITEM-02-002-E` | `packages/sdk/src/kernel/runtime-error.ts` | `RuntimeHostError` types/policy与`createRuntimeHostError`唯一implementation owner；`host/errors.ts`仅compatibility re-export |
| `WO-ITEM-02-003` | `packages/sdk/src/storage/atomic-store.ts` | CTR-ITEM-02-003 `1.0.0-rc.16`；fixed raw order、constant immutable window digest、Host-only single-use cursor 及 binding/error 语义 |
| `WO-ITEM-06-001` | `packages/sdk/src/kernel/admin/errors.ts`、`exact-ref.ts`、`snapshot.ts` | ITEM-06 Contract `1.0.0-rc.9`；唯一AdminError factory、exact ref validator、typed immutable `AdminSnapshot` |
| `WO-ITEM-06-002` | `packages/sdk/src/kernel/admin/stored-record.ts` | ITEM-06 Contract `1.0.0-rc.9` / Behavior `1.0.0-rc.10`；唯一`AdminStoredRecord<K,T>`与outer codec，live/tombstone exact tag、cross-link、registrationVersion语义；source已`done/accepted` |

开工前检查上述文件存在，且前置 WO 已由维护者标记完成。任一缺失或 surface 与本页不同，停止并报告 contract conflict；不在本 WO 补前置。

### 2.2 Owner 和真实消费方

- **ITEM-02 Runtime/Host：** 唯一派生 `OwnerScope`；唯一建立 raw snapshot window、签发/消费 cursor、判定 tamper/replay/expiry/restart/binding mismatch。
- **ITEM-06 本任务：** 拥有generic typed filter/query canonicalization、exact get编排、当页tombstone过滤/live filter/project、safe error mapping和redaction boundary；不拥有cursor或stored-record codec。
- **Concrete domain Item：** 唯一拥有Definition/Filter/Summary schema、nested snapshot codec、stored-record registrationVersion、query codec、repository adapter和application Admin service。
- **真实消费方：** 14 个 domain Admin services，以及经 concrete facade 访问的 App/catalog/Agent。ITEM-27 只查 collection definition，不把产品 records/entities 进入 registry。

### 2.3 明确非目标

- 不实现create/update/delete、CAS/idempotency ledger、tombstone构造/delete policy、freeze、attachment、domain registration或public package export；只消费accepted stored-record union。
- 不提供 arbitrary predicate、SQL、field expression、caller-selected sort、generic `Record<string, unknown>`/JSON CRUD 或跨 owner super-admin。
- 不建立 cursor/snapshot/materialized-result Store、Map/cache、offset/page number、lease、clock、后台 overscan 或第二 repository。
- 不新建 `packages/sdk/src/kernel/admin/cursor.ts`；如该路径从历史分支出现，本 WO 不得导入或使用它。
- 不将 MemoryHost/fixture 成功宣称为真实 SQLite durability、Host authentication 或 OS security 证明。

## 3. 架构位置与调用链

```text
App adapter
→ concrete domain public facade
→ concrete domain application Admin service（从当前 Runtime 注入 OwnerScope）
→ domain repository adapter
→ ITEM-06 createAdminQueryService / canonicalizeAdminQuery
→ ITEM-02 AtomicStorePort.get/list
→ Host immutable fixed-order raw `AdminStoredRecord` page + Host opaque cursor
→ ITEM-06 当页 tombstone skip / live typed matches → allowlist projectSummary（保持 raw 顺序）
→ immutable exact snapshot 或 sparse/empty StablePage<Summary>
→ concrete facade → App/catalog/Agent
```

| 目标文件 | 唯一职责 | 输入 → 输出 | 副作用边界 |
|---|---|---|---|
| `packages/sdk/src/kernel/admin/queries.ts` | closed codec/filter/input验证；canonical query identity；exact get；恰好一raw page的stored-record校验、tombstone skip、live filter/project；Host/Admin error mapping | Runtime owner + registration stored-record/query codecs + typed get/list input → immutable snapshot/page | 唯一I/O是injected `AtomicStorePort.get/list`；无commit/clock/random/cache/event |
| `packages/sdk/test/fixtures/item-06/cursor-windows-v1.json` | 稳定 canonical/raw-window/sparse/empty/binding vectors | project-owned synthetic facts → test oracle | 无 secret/产品 entity/真实 cursor key |
| `packages/sdk/test/item-06/query-cursor.test.ts` | focused contract/behavior 验收 | fixture + accepted deterministic AtomicStore → assertions | 只证明 shared query contract；不实现第二 cursor |

任何 `domain facade → AtomicStorePort` 绕过 application/repository seam，或 `queries.ts → cursor Map/row/token signer`，都是 owner 违反。

## 4. 技术逻辑

### 4.1 必须实现的 internal surface

下列名称只在 SDK source 内部使用；本 WO 不将其加入 `@prologue/sdk` 或 testing subpath。所有前置类型必须 import，不得重声明：

```ts
// packages/sdk/src/kernel/admin/queries.ts
export type AdminQueryDigest = `sha256:${string}`;

export interface AdminQueryCodec<
  K extends string,
  Definition,
  Filter,
  Summary
> {
  readonly kind: K;
  readonly filterSchemaVersion: string;
  readonly summarySchemaVersion: string;
  readonly maxCanonicalFilterBytes: number;
  readonly maxCanonicalSummaryBytes: number;
  readonly stableSortFields: readonly ["id", "revision"];
  parseFilter(input: unknown): Filter;
  canonicalFilterBytes(filter: Readonly<Filter>): Uint8Array;
  matches(
    snapshot: Readonly<AdminSnapshot<K, Definition>>,
    filter: Readonly<Filter>,
  ): boolean;
  projectSummary(snapshot: Readonly<AdminSnapshot<K, Definition>>): Summary;
  canonicalSummaryBytes(summary: Readonly<Summary>): Uint8Array;
}

export interface CanonicalAdminQuery<K extends string, Filter> {
  readonly kind: K;
  readonly filterSchemaVersion: string;
  readonly summarySchemaVersion: string;
  readonly filter: Readonly<Filter>;
  readonly filterDigest: AdminQueryDigest;
  readonly stableSortFields: readonly ["id", "revision"];
  readonly sortDigest: AdminQueryDigest;
  readonly queryFingerprint: AdminQueryDigest;
}

export interface AdminQueryService<K extends string, Definition, Filter, Summary> {
  get(ref: ExactRef<K>): Promise<AdminSnapshot<K, Definition>>;
  list(input: Readonly<{
    filter: Readonly<Filter>;
    limit: number;
    cursor?: string;
  }>): Promise<StablePage<Summary>>;
}

export function canonicalizeAdminQuery<K extends string, Definition, Filter, Summary>(
  input: Readonly<{
    owner: OwnerScope;
    filter: unknown;
    codec: AdminQueryCodec<K, Definition, Filter, Summary>;
  }>,
): CanonicalAdminQuery<K, Filter>;

export function createAdminQueryService<K extends string, Definition, Filter, Summary>(
  options: Readonly<{
    owner: OwnerScope;
    store: AtomicStorePort;
    storedRecordCodec: CanonicalStoreCodec<AdminStoredRecord<K, Definition>>;
    queryCodec: AdminQueryCodec<K, Definition, Filter, Summary>;
  }>,
): AdminQueryService<K, Definition, Filter, Summary>;
```

Import 边界固定为：

- `ExactRef`、`OwnerScope`只从`../identity.js` type-import；`deriveOwnerNamespaceDigest`也只从该唯一owner import。
- `AtomicStorePort`、`CanonicalStoreCodec`、`StablePage`只从`../../host/contract.js` type-import。
- `RuntimeHostError` type 和 accepted `createRuntimeHostError` factory 只从`../runtime-error.js` import；`host/errors.ts`仅是compatibility re-export，本文下述 Store-error normalization 不得复制 policy table。
- `sha256Digest` 只从 `../sha256.js` import；不复制 SHA、不用 `node:crypto`/Web Crypto。
- `AdminError/createAdminError`、`validateExactRef`、`AdminSnapshot`、`AdminStoredRecord`只从同目录accepted `errors.js`、`exact-ref.js`、`snapshot.js`、`stored-record.js` import。

### 4.2 Closed validation 与 typed safe graph

1. `createAdminQueryService` options必须是plain closed exact object，字段恰好`owner,store,storedRecordCodec,queryCodec`。复制/freeze owner与codec metadata，并用accepted identity helper计算一次expected owner namespace digest；Port/codec function引用可保留，但不进入digest/page/cursor/log。public method出现owner/app/principal/kind/sort/codec/Store字段都拒绝。
2. query codec descriptor 必须是 plain closed exact object，恰好包含第 4 节的 11 个字段。`kind` 使用 accepted WO-ITEM-06-001 kind 规则；两个 schema version 是 1～64 UTF-8 bytes safe ASCII token，regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,63}$`；两个 max bytes 都是 integer `1..65536`；`stableSortFields` 必须是 detached frozen exact tuple `["id","revision"]`，不允许其他 field/顺序。五个 executable member 必须 callable。
3. list input 必须是 plain closed exact object，字段恰好 `filter,limit` 或 `filter,limit,cursor`。`limit` 是 integer `1..200`。cursor 如存在必须是 1～4096 UTF-8 bytes、无 C0/DEL control 的 exact string；不 trim/normalize/解码，`cursor: undefined`不等于缺省。malformed 为 `QUERY_INVALID / never / fix_input`，Store call 0。
4. `parseFilter` 恰好调用一次。对结果做 detached recursive copy/freeze：只允许 `null`、boolean、string、finite number、array 和 plain own-data-property object tree；拒绝 `undefined`、bigint、symbol、function、non-finite、accessor、class/Date/Map/Set/typed array、cycle 和检查时抛错的 proxy。domain validation reject 为 `QUERY_INVALID`，不透传 raw error/filter。
5. 对 frozen filter 连续调用 `canonicalFilterBytes` 两次；每次立即 copy，均必须为长度 `1..maxCanonicalFilterBytes` 的 `Uint8Array` 且 byte-identical。非 bytes、throw、非确定或超限为 `CONTRACT_MISMATCH / never / contract_review`，Store call 0。

所有返回 filter/query/summary/snapshot/page/error 必须 detached/deep-frozen，不 alias caller、codec 或 Store 可变 object。

### 4.3 Canonical query bytes

`FRAME(bytes)` 固定为 4-byte unsigned big-endian byte length 后接 exact bytes。所有 digest 使用 accepted `sha256Digest`，输出 lowercase `sha256:<64 hex>`：

```text
filterDigest = SHA256(
  UTF8("prologue-admin-filter-v1\0")
  || FRAME(UTF8(kind))
  || FRAME(UTF8(filterSchemaVersion))
  || FRAME(canonicalFilterBytes)
)

sortDigest = SHA256(
  UTF8("prologue-admin-sort-v1\0")
  || FRAME(UTF8(kind))
  || FRAME(UTF8("[\"id\",\"revision\"]"))
)

ownerBytes = UTF8(
  "{\"appId\":" + JSON.stringify(owner.appId) +
  ",\"ownerSubjectId\":" + JSON.stringify(owner.ownerSubjectId) + "}"
)

queryFingerprint = SHA256(
  UTF8("prologue-admin-query-v1\0")
  || FRAME(ownerBytes)
  || FRAME(UTF8(kind))
  || FRAME(UTF8(filterSchemaVersion))
  || FRAME(UTF8(summarySchemaVersion))
  || FRAME(UTF8(filterDigest))
  || FRAME(UTF8(sortDigest))
)
```

固定 key order 不得使用 generic object serialization、object enumeration、locale sort、clock、random、path、function identity 或 cursor text决定。`limit`、cursor text、summary bytes 不进入 raw query identity。Host 在 query fingerprint 之外独立绑定 Store `codecId/codecVersion`。

filter schema additive evolution 只有在缺省旧字段仍产生相同 canonical bytes/meaning 时才兼容。filter schema、summary schema、canonical filter bytes 或 fixed-order schema 改变必须改 query fingerprint；summary schema 进入 identity 以防止 cursor chain 中途替换投影语义。canonical preimage 改变是 breaking contract review。

### 4.4 Exact get

1. 用 `validateExactRef(ref, queryCodec.kind)` 得到 detached exact ref；验证失败时 Store call 0。
2. 恰好调用一次`store.get({owner,kind:ref.kind,id:ref.id,codec:storedRecordCodec})`。
3. Store返回`null`时返回`RESOURCE_NOT_FOUND / after_refresh / refresh_ref`；cross-owner由Store namespace隔离，同形且不泄漏current revision。
4. decoded value为`recordType="live"`时，envelope ownerDigest必须等于factory expected namespace digest；envelope ref、snapshot ref、Runtime owner、kind/id/revision、valueDigest/fingerprint必须自洽且state只能`active|disabled`。snapshot ref exact等于caller ref才返回snapshot；current live revision不同返回同形`RESOURCE_NOT_FOUND`，不带current revision。
5. decoded value为`recordType="tombstone"`时，envelope ref必须exact等于`tombstone.ref`，且tombstone所有cross-link/fingerprint已由stored-record codec验证。caller ref exact等于`tombstone.previousRef`或`tombstone.ref`时返回`RESOURCE_TOMBSTONED / never / refresh_ref`；同kind/id其他revision返回`RESOURCE_NOT_FOUND`。错误可回显caller已提供的safe ref，不回显tombstone body、winner key、owner或current revision。
6. unknown tag、envelope/nested ref/digest/owner/codec不自洽使用accepted RuntimeHostError factory返回`STORAGE_CORRUPT`，不伪装业务not-found/tombstoned。

### 4.5 List：恰好一个 raw page

1. 完成 4.2/4.3 后，恰好调用一次：

   ```ts
   store.list({
     owner,
     kind: query.kind,
     queryFingerprint: query.queryFingerprint,
     limit: input.limit,
     ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
     codec: storedRecordCodec,
   });
   ```

2. accepted AtomicStore/Host冻结完整non-null raw-row window，按`id` UTF-16 code-unit、再按revision numeric严格升序返回最多`limit`条envelope。同chain每页`snapshotDigest`相同；Host cursor从本raw page最后tuple之后继续。
3. `queries.ts`检查page closed shape、`items.length<=limit`、digest、optional cursor、raw ref strict order，以及每个envelope ownerDigest=expected namespace、stored-record/nested ref/fingerprint/owner/codec cross-link；违约均`STORAGE_CORRUPT`。
4. 按raw顺序遍历不sort。`recordType="tombstone"`验证完成后直接跳过，`matches/projectSummary`调用均0。`recordType="live"`每条恰好调用一次`matches(snapshot,frozenFilter)`；必须返回exact boolean。false跳过且projection 0；true恰好project一次。
5. summary按safe-graph detached/deep-freeze，连续调用`canonicalSummaryBytes`两次并立即copy，长度`1..maxCanonicalSummaryBytes`且byte-identical。callback throw、matches非boolean、unsafe/非确定/超限为`CONTRACT_MISMATCH`；不返回partial page、不把definition/tombstone当summary。
6. 返回全新deep-frozen page，items仅为命中live summaries；Host digest/optional cursor原样复制，无cursor时省略字段。

**不可破坏的页语义：** raw page有200条，tombstone与filter合计只留下1条就返回1条；全部tombstone/不命中且Host有cursor则返回`items=[]`+cursor。不得再调Store、缓存row、创建第二cursor或用items数量推测结束。

### 4.6 Cursor ownership、并发、取消与恢复

- Host token绑定owner、kind、query fingerprint、stored-record codec identity/registrationVersion、constant snapshot window/fence和上一raw page最后`(kind,id,revision)` tuple；token single-use。continuation可更换合法`limit`，其他binding不得改变。
- ITEM-06 不读 token 内容、不保存 last tuple、不实现 HMAC/base64 JSON/offset/page number、不建立 cursor row/Map/cache。
- Host `CURSOR_INVALID` 映射为唯一 `createAdminError({code:"CURSOR_INVALID",kind})`，其 policy 由 accepted factory 固定为 `after_refresh / refresh_ref`。不回显 token/owner/query。
- 同 token 顺序或并发消费，最多一个 Host call 成功，其他 `CURSOR_INVALID`。ITEM-06 不用进程内 race cache “帮助”裁决。
- caller 在 Store call 前取消时由外层不调用 service，Store call 0。一旦 Store call 开始，cursor 可能已被 Host 消费；response 丢失、outer cancellation、process crash 或后续 projection 失败时不猜结果、不自动 replay token。恢复只能从无 cursor 开始新 query/window。

### 4.7 Stable error mapping 和 redaction

| 触发 | 对外结果 | 数据效果 |
|---|---|---|
| malformed get/list/filter/limit/cursor shape，domain filter validation reject | `QUERY_INVALID / never / fix_input`（exact-ref shape 仍使用 accepted `ADMIN_INPUT_INVALID`） | Store call 0 |
| query/summary codec descriptor/output/callback 违约、非确定 canonical bytes、unsafe/oversize summary | `CONTRACT_MISMATCH / never / contract_review` | Store call 前为 0；Store call 后不返回 partial page |
| exact get absent/cross-owner-shaped absent，或live/tombstone同ID但caller revision既非current live也非tombstone previous/current | `RESOURCE_NOT_FOUND / after_refresh / refresh_ref` | 无current revision/owner leak |
| exact get命中same-owner tombstone，caller ref为previous或tombstone exact ref | `RESOURCE_TOMBSTONED / never / refresh_ref` | 不回显tombstone body、command/receipt/owner |
| Host cursor tamper/replay/expiry/restart/binding mismatch | Admin `CURSOR_INVALID / after_refresh / refresh_ref` | 不 fallback，不前移另一 window |
| accepted Store `STORAGE_CORRUPT` / `STORAGE_UNAVAILABLE` | 原样保持 ITEM-02 RuntimeHostError code/retry/recovery | 不包装成 Admin 业务错误 |
| Store 抛 unknown/raw transport error | 用 accepted ITEM-02 factory 归一为 `STORAGE_UNAVAILABLE`，不带 raw cause | 不返回 partial page |

Store catch 边界的 normalization 必须是安全复制，不是盲信 arbitrary `{code}` object：只当 caught value 是 frozen `Error`、`name="RuntimeHostError"`、`message===code`、只含 accepted enumerable safe fields，且以 `createRuntimeHostError(code,safeContext)` 重建后的 `code/retry/recovery` 与原值 exact 相等时，才把它视为 accepted Host error；输出仍使用 factory 重建的 frozen safe copy。不满足时一律 `createRuntimeHostError("STORAGE_UNAVAILABLE")`。本地验证只比较 factory 产生的 policy，不声明第二 code/retry/recovery map。accepted code 是 `CURSOR_INVALID` 时不向外返回 Host error，而是按上表创建 Admin `CURSOR_INVALID`。

error/page/log 不含 owner、filter/cursor 原文、definition/summary body、auth metadata、prompt、callback stack、Store bytes、secret 或绝对路径。已验证 safe kind/ref 可按 accepted factory policy 带入；cross-owner/current revision 不得带入。

## 5. Contract

### CTR-ITEM-02-003

- **Surface：** `AtomicStorePort.get/list`、`CanonicalStoreCodec`、`StoredEnvelope`、`StablePage` 和 opaque Host cursor。
- **输入 / 输出：** Runtime-derived owner + registration-fixed kind/stored-record codec + exact id或canonical query fingerprint/limit/cursor → copied/frozen current union envelope或fixed raw-order immutable page。
- **稳定错误：** `CURSOR_INVALID`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE`、`NOT_FOUND`；本任务只把 Host cursor error 映射为 Admin cursor error，storage errors 保留 ITEM-02 policy。
- **Mock / 消费方：** accepted deterministic AtomicStore kernel/MemoryHost；本 `AdminQueryService` 与 concrete domain repository adapter。Mock 不证明真实 SQLite crash durability、Host authentication 或 OS security。
- **版本：** envelope schema `1`，capability `storage.atomic@1`；fixed raw order/window/cursor ownership 改变为 breaking contract review。

### CTR-ITEM-06-004

- **Surface：** internal `canonicalizeAdminQuery`、`createAdminQueryService`、`AdminQueryCodec`、`AdminQueryService.get/list`；不直接作为 generic public CRUD export。
- **输入 / 输出：** exact ref或Runtime owner + concrete typed filter + registration-fixed kind/query/stored-record codec + limit/opaque Host cursor → exact immutable live `AdminSnapshot`或one-raw-page `StablePage<Summary>`；tombstone只形成same-owner get error或list sparse row，Host digest/cursor原样保留。
- **稳定错误：** `ADMIN_INPUT_INVALID`、`RESOURCE_NOT_FOUND`、`RESOURCE_TOMBSTONED`、`QUERY_INVALID`、`CURSOR_INVALID`、`CONTRACT_MISMATCH`；ITEM-02 `STORAGE_CORRUPT/STORAGE_UNAVAILABLE`保留accepted policy。
- **Mock / 消费方：** synthetic typed model query codec + accepted deterministic AtomicStore，与 production 共用 canonicalization/filter/projection；14 个 concrete domain Admin services、App/catalog/Agent、future WO-ITEM-06-007 conformance kit；ITEM-27 只消费 collection definition。每个 Host 仍唯一拥有自己的 cursor/window。
- **版本：** query/filter/summary envelope schema `1`；filter additive only；canonical preimage、fixed raw order、cursor owner/replay 或 one-page projection 改变为 breaking review。

## 6. 行为与边界

| 类别 | 场景 | 可观察结果 |
|---|---|---|
| 正常 / `BEH-ITEM-06-001` | exact get；typed filter list | immutable exact snapshot；list 恰好读一 raw page、原序过滤/投影、原样保留 Host continuation |
| Validation / `BEH-ITEM-06-002` | malformed ref/filter/codec/limit/cursor；public owner/kind/sort override；cross-owner get | effect 前 safe reject；cross-owner 与 absent 同形；无 owner/current revision/raw input 泄漏 |
| Cancel / `BEH-ITEM-06-003` | Store 前取消；Host 消费 cursor 后 response loss | 前者 Store call 0；后者无伪 page/无自动 replay，从无 cursor 开始新 query |
| Cursor / `BEH-ITEM-06-009` | sparse/empty page；mutation between pages；binding drift/replay/restart | `nextCursor` 缺省才结束；旧 window 不变；非法 token 为 `CURSOR_INVALID`；ITEM-06 无第二 cursor/cache |
| Concurrency | 两调用并发消费同 token | Host 最多允许一个成功，其他 `CURSOR_INVALID`；ITEM-06 不建 race state |
| Crash/recovery | pure canonicalization 或 projection 期间 crash；cursor outcome unknown | 无 registry mutation/compensation；token 不猜、不 replay；无 cursor 重开 query |
| Redaction / `BEH-ITEM-06-010` | definition/filter/cursor/raw error 含 private marker | page 只有 allowlist summary + safe Host digest/token；error/log 不含 marker/owner/raw cause |

### 允许修改（恰好三个文件）

- `packages/sdk/src/kernel/admin/queries.ts` (`create_or_modify`)
- `packages/sdk/test/fixtures/item-06/cursor-windows-v1.json` (`create_or_modify`)
- `packages/sdk/test/item-06/query-cursor.test.ts` (`create_or_modify`)

### 禁止修改 / 越界

- `packages/sdk/src/kernel/admin/cursor.ts`：本设计不需要且禁止创建第二 cursor owner。
- 任何 ITEM-02 source、Host/AtomicStore Port、Rust/Tauri/MemoryHost 文件和 `packages/sdk/src/storage/atomic-store.ts`。
- `errors.ts`、`exact-ref.ts`、`snapshot.ts`、`commands.ts`、`mutation-service.ts`、`delete-policy.ts`、`tombstone.ts`、`freeze-service.ts`、`attachment-registry.ts`、`public.ts`。
- 其他 fixture/test、domain registration/repository/service、package exports、API report、Item README/plan/contract/behavior、roadmap 和产品文档。
- 任何 artifact/evidence 目录、模型/Runtime 绑定、未登记 vendor-in 或外部运行时依赖。

实现中如必须改变 public/Port Contract、fixed raw order、cursor owner/replay、canonical bytes、AdminError policy、文件 owner 或 allowlist，停止并进入 contract review；不用代码反向改规格。

## 7. 验收

### 7.1 Fixture 精确合同

`FX-ITEM-06-002` 路径固定为 `packages/sdk/test/fixtures/item-06/cursor-windows-v1.json`，为 project-owned hand-authored JSON，不从 Adeptify/CodePilot/Pi/qm 复制。顶层是 closed object，字段恰好：

```ts
interface QueryCursorFixtureV1 {
  readonly schemaVersion: 1;
  readonly kind: "model";
  readonly stableSortFields: readonly ["id", "revision"];
  readonly storedRecordCodec: Readonly<{
    codecId: "admin-stored-record-model";
    codecVersion: 1;
  }>;
  readonly owners: Readonly<{
    ownerA: Readonly<{ appId: string; ownerSubjectId: string }>;
    ownerB: Readonly<{ appId: string; ownerSubjectId: string }>;
  }>;
  readonly canonicalCases: readonly Readonly<{
    caseId: string;
    owner: "ownerA" | "ownerB";
    filterSchemaVersion: "1" | "2";
    summarySchemaVersion: "1" | "2";
    filter: Readonly<{ enabled?: boolean; idPrefix?: string }>;
    canonicalFilterHex: string;
    expectedFilterDigest: `sha256:${string}`;
    expectedSortDigest: `sha256:${string}`;
    expectedQueryFingerprint: `sha256:${string}`;
  }>[];
  readonly windowCases: readonly Readonly<{
    caseId: string;
    owner: "ownerA" | "ownerB";
    filter: Readonly<{ enabled?: boolean; idPrefix?: string }>;
    limit: number;
    rawPages: readonly (readonly (
      | Readonly<{
          recordType: "live";
          id: string;
          revision: number;
          name: string;
          enabled: boolean;
          privateBody: string;
        }>
      | Readonly<{
          recordType: "tombstone";
          id: string;
          revision: number;
          previousRevision: number;
          policy: "preserve_frozen_snapshot" | "revoke_on_next_use" | "deny_while_referenced";
        }>
    )[])[];
    expectedSummaryIdsByPage: readonly (readonly string[])[];
    expectedNextCursorByPage: readonly boolean[];
    mutationAfterPage: null | Readonly<{
      afterPage: number;
      operation: "create" | "update" | "delete";
      id: string;
      revision: number;
    }>;
  }>[];
  readonly invalidCases: readonly Readonly<{
    caseId: string;
    target: "filter" | "limit" | "cursor" | "codec" | "binding" | "replay" | "store-page";
    variant:
      | "extra-key" | "accessor" | "proxy-throw" | "cycle" | "unsafe-value"
      | "limit-zero" | "limit-over-max" | "cursor-empty" | "cursor-control" | "cursor-over-max"
      | "filter-bytes-nondeterministic" | "filter-bytes-oversize"
      | "summary-bytes-nondeterministic" | "summary-bytes-oversize" | "matches-non-boolean"
      | "owner-mismatch" | "kind-mismatch" | "filter-mismatch" | "summary-schema-mismatch"
      | "store-codec-mismatch" | "window-mismatch" | "tamper" | "expired" | "restart"
      | "sequential-replay" | "concurrent-replay"
      | "page-order-invalid" | "page-digest-invalid" | "snapshot-binding-invalid";
    expectedCode: "QUERY_INVALID" | "CONTRACT_MISMATCH" | "CURSOR_INVALID" | "STORAGE_CORRUPT";
    expectedStoreCalls: number;
  }>[];
}
```

Fixture 必须至少包含：

- 相同 owner/kind/filter schema/summary schema/filter 的确定 digest vector，以及 owner/filter/filter schema/summary schema 各自改变的 vector。literal expected digest 由 test-only Node `createHash("sha256")` 独立一次性计算后写入 fixture；测试运行时不得用 production helper 动态改写 expected 值。
- 一个因live filter形成的sparse non-terminal page；一个因tombstone+filter形成的empty non-terminal page；一个empty terminal page；一个修改后继续旧window的三页case；一个owner-isolation case。
- raw rows 中 `name/enabled` 排列与 `id` 排列故意不同，并带不得出现在 summary/error 的 `privateBody`。
- `invalidCases.variant` 上述每个值至少一行，固定 binding 变更、tamper、sequential/concurrent replay、restart/expiry、codec 违约和 malformed Store page 的 exact expected code/call count。JSON 无法表示 accessor/proxy/cycle 时，test 必须仅根据 closed `variant` 构造对应 adversarial object，不自选另一个替代场景。

v1 已发布后不原地修改 oracle；语义变更新建 fixture schema/version。fixture 不放真实产品 entity、secret、prompt、path 或真实 Host token/key。

### 7.2 验收案例

| Case | 触发 | 必须观察到 |
|---|---|---|
| `CASE-01 canonical` | 同 owner/kind/schema/filter 重复与并行 canonicalize | detached frozen filter；filter/sort/query digest 与 fixture exact；codec output 无 alias |
| `CASE-02 canonical drift` | 只改 owner/filter/filter schema/summary schema | query identity 改变；旧 cursor 用于新 identity 为 `CURSOR_INVALID` |
| `CASE-03 validation` | extra/accessor/proxy/cyclic/unsafe filter，limit 0/201，cursor 空/超限/control | `QUERY_INVALID`，Store call 0，错误无原文 |
| `CASE-04 codec contract` | filter/summary bytes 非 `Uint8Array`、两次不同/超限，matches 非 boolean，summary unsafe | `CONTRACT_MISMATCH`；Store 前违约 call 0；Store 后违约无 partial page |
| `CASE-05 exact get` | same-owner live exact ref；absent/foreign/stale；same-owner tombstone previous/current/other revision | live返回immutable snapshot；absent/foreign/stale/other revision同形`RESOURCE_NOT_FOUND`；tombstone previous/current exact ref为`RESOURCE_TOMBSTONED`；无current revision/owner/body leak |
| `CASE-06 corrupt get` | envelope ref/digest 与 decoded snapshot 不自洽 | `STORAGE_CORRUPT`，不伪装 not-found |
| `CASE-07 fixed order` | 至少 401 rows 乱序写入，name/priority 与 ID 顺序相反，limit 200 | raw chain 全局只按 `(id,revision)`；Admin summaries 保持 raw 顺序；无 domain sort |
| `CASE-08 sparse page` | raw page含live命中/不命中与tombstone | Store list恰好1次；tombstone不调用matches/project；items少于limit；Host digest/cursor原样保留 |
| `CASE-09 empty continuation` | raw page全部为tombstone或live不命中，Host有cursor | `items=[]`+cursor；不内部扫下页；不判结束 |
| `CASE-10 terminal empty` | 最后 raw page 全不命中，Host 无 cursor | `items=[]`，省略 `nextCursor`；这是唯一终止信号 |
| `CASE-11 immutable window` | 第一页后 create/update/delete before/at/after last raw tuple | 后续页仅来自旧 window；snapshot digest/bytes/ref/revision 不变；无 live-row injection |
| `CASE-12 binding/replay` | 改owner/kind/filter/query/stored-record codec或registrationVersion，tamper/expire/restart，顺序或并发复用token | Host最多让一次合法消费成功；其余Admin `CURSOR_INVALID`；无fallback/第二cursor/cache |
| `CASE-13 response loss` | Host 已消费 cursor，response 丢失/投影失败 | 不返回伪 page、不 replay token；无 cursor 新 query 可开始 |
| `CASE-14 redaction` | definition/filter/cursor/raw error 含 private body/auth/path marker | summary 只含 allowlist field；page/error/log 不含 marker/owner/raw cause |
| `CASE-15 storage errors` | Store 返回 `STORAGE_CORRUPT` / `STORAGE_UNAVAILABLE` 或 unknown throw | accepted errors 原样保持；unknown 安全归一 unavailable；不映射 query/contract error |
| `CASE-16 no second owner` | 扫描 import/source，并对当页全过滤 fixture 计数 | 没有 `cursor.ts`、token mint/parse/sign、Map/Store cursor row、overscan/multi-list loop；每次 list Store call exact 1 |

### 7.3 必跑命令与 Definition of Done

全部命令`cwd=/Users/yijunwang/code/prologue`、network off、expected exit `0`；使用仓库已安装的Node/Vitest/TypeScript direct argv，不调用package manager，不创建cache/coverage/snapshot/evidence。

#### VAL-ITEM-06-008（focused behavior，timeout 180s）

```text
["node","node_modules/vitest/vitest.mjs","run","--no-cache",
 "packages/sdk/test/item-06/query-cursor.test.ts"]
```

#### VAL-ITEM-06-009（exact surface typecheck，timeout 120s）

```text
["node","node_modules/typescript/bin/tsc",
 "--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess",
 "--exactOptionalPropertyTypes","--useUnknownInCatchVariables",
 "--verbatimModuleSyntax","--isolatedModules","--noEmitOnError",
 "--forceConsistentCasingInFileNames","--skipLibCheck","false",
 "--target","ES2024","--module","NodeNext","--moduleResolution","NodeNext",
 "--lib","ES2024,DOM,DOM.Iterable","--types","node,vitest","--resolveJsonModule",
 "packages/sdk/src/kernel/admin/queries.ts",
 "packages/sdk/test/item-06/query-cursor.test.ts"]
```

当前仓库没有已配置 lint script/linter；本 WO 不引入 lint 依赖。Item 聚合 `VAL-ITEM-06-001` 由维护者集成时另跑，不替代本 WO 的 focused gates。

#### Definition of Done

- [x] `DOD-01` 恰好三个 allowlist 文件有改动；无 `cursor.ts`、public export、domain code、Port shadow、第二 Store/cache 或额外文档。
- [x] `DOD-02` canonical filter/sort/query bytes 与 fixture literal vectors exact；只消费 accepted SHA/ExactRef/OwnerScope/AdminError/Store types。
- [x] `DOD-03` exact get的same-owner live、tombstone previous/current、absent/stale/cross-owner和corrupt union envelope语义全部通过。
- [x] `DOD-04` list 每次 Store call exact 1；固定 raw order、sparse page、empty continuation、terminal empty、immutable mutation window 全部通过。
- [x] `DOD-05` Host cursor owner/binding/single-use/tamper/restart/response-loss 全部通过；ITEM-06 只 pass-through token，无 mint/parse/cache/replay。
- [x] `DOD-06` filter/summary determinism、deep immutability、redaction、stable Admin/RuntimeHost error mapping 全部通过，无 partial page/raw cause。
- [x] `DOD-07` `VAL-ITEM-06-008` 与 `VAL-ITEM-06-009` 均 exit 0，测试不删除/宽松任何本页 oracle。

## 8. 失败与恢复

- 历史 blocker `WO-ITEM-06-002` source已`done/accepted`；当前失败只按下列query/cursor恢复语义处理，不复制前置实现。
- canonicalization 在 Store 前失败：Store call 0，无 durable fact，修正本 WO 文件后重跑。
- Store 返回后 filter/projection 失败：不返回 partial page。若该调用带 cursor，token 可能已被 Host 消费；不 replay/不猜结果，无 cursor 开始新 query。
- process crash/response loss：query 无 registry mutation 或 compensation；cursor consumption 仍是 Host fact，恢复同上。
- 回滚只回滚本 WO 的三个 allowlist 文件，不覆盖用户/并行任务的其他改动。Fixture 和 test 失败不通过改 Contract、删 oracle 或改 expected 值制造通过。

## 9. 开工顺序

1. 页首与Item README已同步为`ready/done`，本WO已完成全部DoD并accepted；不再存在历史execution blocker。
2. 确认`WO-ITEM-06-002` source code已独立ACCEPT，并核对第2节actual exports；这是唯一状态切换条件。WO-004与本WO无相互依赖且allowlist不重叠，可在同一ACCEPT后并行执行。
3. 只修改第 6 节三个文件；先实现 pure canonicalization/exact get，再实现 one-raw-page projection，最后写 fixture/test。
4. 运行 `VAL-ITEM-06-008/009`；失败时按第 8 节处理，不扩大范围或修改验收制造通过。
5. 交付只报告三个改动文件、两条命令结果和真实未决项；通过代码审查后由维护者更新状态。
