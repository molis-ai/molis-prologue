# WO-ITEM-04-012-B 技术任务书

> 本页已完成逐任务 source 审计。current source只实现P0 Session core/service，并把title固定为absent、tags固定为空、favorite固定为false；P0 directory `012-A`本身仍未accepted。当前没有metadata pure proposal、secure logical record、与唯一Session revision共享CAS的atomic Port、P1 get/filter window、purge cleanup或full-retained metadata command。因此第4～7节是唯一source owner必须接受的最小闭环target；所有blocker关闭前，本页不授权产品代码或测试数据写入。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-012-B`（canonical parent Action 为 `ACT-ITEM-04-012`） |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P1` / `V1.x` |
| 当前唯一 owner | ITEM-04 Session metadata logical value、metadata-specific mutation command与P1 filtered directory；Session core/state、P0 directory、Host/native security和public facade仍归既有owner |

## 0. 当前裁决与 exact blockers

### 0.1 canonical split裁决

本WO只追加P1 normalized title/tags/favorite mutation、P1 exact get/projection与metadata-bound stable filtering。它不得修改 `WO-ITEM-04-012-A.md`、A的P0 source/tests/fixture，不得创建phantom `WO-ITEM-04-012.md`，也不得把P1变成P0前置。

B拥有metadata逻辑值、normalization/fingerprint、metadata command和P1 filter query；不拥有Session identity/state reducer、archive/purge、Operation activity counts、P0 cursor、public facade、native key/crypto或App view state。metadata mutation必须线性化到accepted `session.core`同一current revision；不能建立“metadata current Session”第二份truth。

frozen Adeptify/Nexus revision `409f9ff2efb1b8748aeff363757e4fcfd7c71271`只提供行为参考：title/tags视为敏感content、favorite为preference、metadata有独立版本、list可按tag/favorite过滤。Prologue current Contract明确选择一个 `SessionUpdateInput`、一个expected Session revision和一个 `SessionSnapshot`；因此不得复制Adeptify catalog DTO、separate public versions、offset cursor、locale filter、file lock或memory fallback claim。

### 0.2 exact blockers

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-04-012-B-01` | direct predecessor `012-A`仍为`incomplete / blocked`且source files不存在 | ACT-012-A owner | accepted A全部source/fixture/tests并pin完整SHA；B只type-import accepted P0 observation/entry/input，不改A |
| `BLOCK-04-012-B-02` | accepted `SessionCoreRecord`没有metadata；P0 projector永远投影absent/[]/false和固定fingerprint | ACT-001 + CTR-012 owner | 接受第5.1节独立metadata logical record与P1 projector；不修改P0 projector，不把metadata塞进第二Session core |
| `BLOCK-04-012-B-03` | 没有pure normalizer/proposal/projector的唯一source API | CTR-012 Domain owner | 接受第5.1节closed API和non-throwing verdict |
| `BLOCK-04-012-B-04` | 未定义metadata record/head/version/default-row semantics | CTR-012 storage schema owner | 接受implicit default metadataRevision0、immutable versions + one head；metadataRevision不是第二Session ref |
| `BLOCK-04-012-B-05` | metadata update是否递增唯一Session ref、如何与archive/purge共享CAS未冻结 | CTR-001/012 single Session revision owner | changed metadata令same `session.core` revision+1；archive/purge/metadata争用同一CAS |
| `BLOCK-04-012-B-06` | AtomicStore只能提交一个logical record；metadata需core + protected version/head/index + command fact原子old-or-new | ITEM-02 transaction + ACT-011 | 接受第5.4节semantic transaction；禁止顺序双写、补偿catalog或第二core |
| `BLOCK-04-012-B-07` | SessionRepository不暴露metadata transaction且B禁止改P0 file | CTR-012 Port owner | 接受独立 `SessionMetadataRepository`，production仍写accepted core kind/codec并与P0 repository看到同一truth |
| `BLOCK-04-012-B-08` | metadata service与archive/purge之间无shared JS queue | composition/native CAS owner | correctness依same-core CAS/transaction；Promise queue只做same-instance fairness |
| `BLOCK-04-012-B-09` | Session command namespace覆盖create/archive/purge；metadata另建ledger会允许同raw key跨owner复用 | CTR-001/012 idempotency owner | 接受shared owner-bound Session idempotency claim或明确per-method namespace；双向检查必须对称 |
| `BLOCK-04-012-B-10` | metadata command/stage/preimage/result retention与response-loss inspect不存在 | CTR-012 command owner | 接受prepared→completed/tombstoned record、full-lifetime fingerprint与inspect |
| `BLOCK-04-012-B-11` | SessionApi只有update；P1 exact get由谁返回实际metadata不明，P0 get仍返回defaults | CTR-012 API + ACT-014-B | 接受P1 `get/update/listDirectory/inspectRecovery`；不可P0 get后局部patch |
| `BLOCK-04-012-B-12` | P0/P1 facade共存与同ref projection capability未冻结 | ACT-014-A/B | P0保持frozen defaults；P1只用B projector/service并暴露extension capability truth |
| `BLOCK-04-012-B-13` | BEH-019写create/update，但P0 create input无metadata且B禁止改create | CTR-012 behavior owner | create定义为revision1 implicit default；若需create-time values，另增原子P1 create Contract |
| `BLOCK-04-012-B-14` | optional patch未定义至少一个field、omitted/null/empty语义 | CTR-012 input owner | 至少一项present；omitted preserve；title null clear；tags/favorite不可null |
| `BLOCK-04-012-B-15` | title只有256 UTF-8 bytes上限，缺NFC/trim/control/empty/surrogate规则 | CTR-012 normalization owner | 接受第4.4节exact rules或同步替代规则及fixture |
| `BLOCK-04-012-B-16` | tags缺raw count、empty、trim、post-NFC collision、exact comparator与bounds顺序 | CTR-012 normalization owner | 接受最多32 raw、trim→NFC、dedupe、scalar code-point sort、64 UTF-8 bytes |
| `BLOCK-04-012-B-17` | same normalized postimage的新key是no-op还是revision+1未定义 | CTR-012 mutation owner | target为durable completed no-op、core/metadata不变；如选择bump须同步全部oracles |
| `BLOCK-04-012-B-18` | BEH-002把archived update列为deny，但CTR-012 errors无`SESSION_ARCHIVED/SESSION_PURGING` | central error/Behavior owner | 接受active-only target及state errors，或明确允许archived；executor不能自行选 |
| `BLOCK-04-012-B-19` | P1 metadata fingerprint无canonical JSON escaping/property order/preimage/version | CTR-012 digest owner | 接受第4.7节exact encoder；default byte-exact复现P0 fingerprint |
| `BLOCK-04-012-B-20` | title/tags是ordinary header还是sensitive content未裁决；reference不把plaintext写catalog | APP-03/S-09 security owner | 接受conservative target：title/tags Host-protected，favorite安全header；DB/log/cursor无plaintext |
| `BLOCK-04-012-B-21` | encrypted/ephemeral protection、restart与capability unavailable行为不存在 | ITEM-02 Host/native + CTR-012 | encrypted Host-protected；ephemeral memory-only；缺能力fail closed，禁止plaintext fallback |
| `BLOCK-04-012-B-22` | tag filter若plaintext index泄漏，若全解密又无scan bound；Host无blind-index/search-key capability | security/native query owner | 接受Host-only owner-bound keyed tokens或明确bounded decrypt strategy；JS/SQLite无raw tag index |
| `BLOCK-04-012-B-23` | A source明确拒绝metadata filters；B没有P1 extension read/window Port | CTR-010/012 query owner | 接受distinct P1 source/cursor schema，复用A observation semantics，不复制P0 activity/count owner |
| `BLOCK-04-012-B-24` | `tagsAny` any/all、empty、case、normalization及favorite组合未定义 | CTR-012 filter owner | 接受exact case-sensitive any-match；favorite/base filters按AND；empty invalid |
| `BLOCK-04-012-B-25` | P1 cursor未绑定metadataRevision/fingerprint/filter tri-state；P0 cursor能否复用不明 | CTR-012 cursor owner | 接受P1 cursor V1；P0/P1 cursor互相invalid；stable window不混generation |
| `BLOCK-04-012-B-26` | safeTitle raw projection、purging redaction、metadata unavailable结果未冻结 | CTR-012 projection owner | active/archived same-owner P1可返回title；purging/purged/unavailable不返回partial metadata |
| `BLOCK-04-012-B-27` | Session purge无metadata head/version/index/content cleanup capability | A outer purge + CTR-012 | 接受narrow purge Port；begin后metadata不可读，cleanup删content/index，safe tombstone防重放 |
| `BLOCK-04-012-B-28` | purge后full-retained idempotency与删除title/tags冲突 | CTR-012 privacy/idempotency owner | 保留无content fingerprint/result-ref tombstone；purged same-key只not-found且effect0 |
| `BLOCK-04-012-B-29` | legacy/default无row的backfill、corrupt missing head与schema upgrade未定义 | CTR-012 migration owner | absent只在从未mutated时=default；存在性fact指向missing=corrupt；无需全量backfill |
| `BLOCK-04-012-B-30` | accepted Session error class private；新增codes无shared factory/retry/recovery/context | central error owner | 接受第5.10节closed codes和唯一factory；B不复制private class或按message猜code |
| `BLOCK-04-012-B-31` | exact descriptors、method capture、Memory fake和production capability receipt未定义 | CTR-012 Port owner | 接受第5.6/5.7 exact methods；factory一次snapshot+bind，Memory只证明logic |
| `BLOCK-04-012-B-32` | ACT-011无metadata table/crypto/index/transaction/Host bridge；B不允许改native/shared files | ACT-011/ITEM-02 adapter owner | accepted additive semantic adapter及capability before B execution；B不创建Rust/Host第二owner |
| `BLOCK-04-012-B-33` | Plan只列一个Application file，无法保持Domain/Application/Port单一职责 | ITEM-04 Plan file owner | 接受第7.6节exact6-file allowlist |
| `BLOCK-04-012-B-34` | FX-009覆盖A/B且A已指定P0-only；B无唯一fixture ID/path | ITEM-04 Plan fixture owner | 登记`FX-ITEM-04-020`和200 rows；B不得改FX-009 |
| `BLOCK-04-012-B-35` | VAL-008把ACT-014-B的public test放进B gate，形成downstream循环 | ITEM-04 Plan validation owner | B gate只跑metadata两tests；public P1 test移到ACT-014-B |
| `BLOCK-04-012-B-36` | ACT-014-B、ITEM-27/30未冻结method names、capability install与cursor incompatibility | downstream owners | accepted B后只import第5.3 public-shaped types；不deep-importinternal source |

解锁顺序固定为：`012-A accepted → CTR/BEH接受normalization/state/API/storage/security/cursor/purge → ITEM-02/ACT-011接受same-core atomic Port与Host protection/query → Plan接受6-file/FX-020/split validation → pin source SHA → review`。36项全部关闭后才能改`设计状态=ready`。

## 1. 功能与目标

### 1.1 最终用户结果

安装P1 extension后，App用exact Session ref和expected revision原子修改title、tags、favorite，并从P1 exact get和stable filtered directory读到同一canonical metadata。并发archive、purge或metadata mutation只有一个Session revision winner；same key在response loss/restart后返回同一logical result，不重复写content或改变revision。

tag/favorite filter在owner-bound stable window内执行，cursor绑定全部base query与metadata filters；换owner/filter/schema或metadata generation即fail closed。P0 facade、P0 directory、P0 fixture与M2结果不变。

### 1.2 本任务唯一交付

- pure metadata normalization、fingerprint、proposal与P1 projector；
- application `get/update/listDirectory/inspectRecovery`；
- semantic repository、P1 source、Clock与purge capability Contracts；
- implicit-default/immutable-version/head/command schemas；
- 独立P1 fixture与两个tests；
- 零P0 source/public/native/shared file修改。

### 1.3 明确非目标

- 不修改Session core/state reducer、P0 projector/service/repository/effects或A source。
- 不实现archive/restore/purge状态机、Operation/Event/ResultResource或App view-state。
- 不实现S-10 reasoning/debug privacy mode。
- 不做title search、fuzzy/case-fold/locale search；只有exact normalized `tagsAny`与favorite。
- 不创建Thread/Project/Journey/Tab/Card/filter-chip/inline-editor DTO。
- 不公开metadataRevision/contentRef/tag token/owner digest/command/cursor body/key/path/SQL。
- 不新增public facade/barrel/API report；ACT-014-B另行拥有。
- 不用plaintext catalog、offset、localeCompare、unbounded JS scan、顺序双写、last-write-wins、auto retry或第二Session core。

## 2. 必要背景与系统边界

### 2.1 anchors

| Anchor | 必须守住的事实 |
|---|---|
| `S-09` | P1 metadata/tags/favorite与filter，独立release gate |
| `APP-03` | ordinary header无正文/credential；潜在敏感title/tags须Host-protected |
| `S-01～S-08` | owner isolation、Host secret boundary、安全errors/log |
| `R-07/KIT-03/AC-6/AC-24` | Runtime/Mock同Contract；Mock不冒充security/durability |
| `REL-02/03` | crash-safe，unknown不自动重放，schema forward-only |
| architecture §4/7/16 | App→P1 facade→application/domain→Port→Host；single owner/CAS |
| `CTR-001/010/012` | core/A提供P0 truth，B只扩metadata |
| `BEH-002/011/019` | closed deny、redaction、replay、revision conflict、no view state |

### 2.2 design preimage

| Source | SHA-256 | 结论 |
|---|---|---|
| root AGENTS | `9ec4f5490330206013503e6967609897809a74f2d4892765831411cf4d5399f5` | WO/single-owner/Host boundary |
| requirements / architecture | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` / `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` | S-09/APP-03/call chain |
| Plan / Contract / Behavior | `a023c68912f97416ef29540b8096b68b7c2c007fd90620a88f04096c753106c2` / `2c696f27ba54368fcc9d7d94d87e056e7714560fbde6236cdb03f818bbbe91dd` / `baf57d1350b3d008c969533f2d7fcea477647e8d22e81447eeac05c8876af65e` | P1 intent有；source contract不闭合 |
| README / 012-A | `9a309a73809b25646cfb0993c7f6e0d995ce9413756eec5300313e3790d589d4` / `1936b7141a6b536f022a40464d7e8b1170d223355f67680eef3846f9c66a3fa8` | A blocked；B禁止改A |
| WO-003～011 | `cbb922ee42f32599822eba13d8bfc6cd33ed95675b95568e8ee031ee012c94a9` / `43cbcecad9ea25b94d00a1991c43ad21de785043f7c718743e1a89be6ce33928` / `3b3ae8a0160fb2a3ea45c2cd43129295b8d4decd770b15e7970efa76c1ad01d1` / `b8898d18d7950a89a90f94edd40b172c34dbaed3bf6881854ef2974db6ed4acb` / `4a6d4d5ade89fd1deeddc91c6fca61b44a0a9ddd9ef65958a9e07d88a2fe51d6` / `93d6873791fea1a7508f863f3a33bc25c3c4850223b87530131b6b464d62c92b` / `c42b3b6012931d55f64e582951ed709b2fd4b3263d42e24153333fa9caf0265a` / `a025b7907a3737cb2558db896c779e4bb70e2aa9716b1d843c8fc0703bd60cf2` / `adf07dfd8000ed3e998de2989dfeefda0c7ce03570c5b72e258b3b6715a91b8b` | target dependencies；未accepted |
| Session domain/service/repository/effects | `911188d0e0e656f92fb627342e39c179333cb8d0f7615ea89049530dada9cfab` / `fcdbdf5c26c98592192da452da1575a786a7bd4232267ed7d467103622957e34` / `76f872fbf427732fc73111444a0ab47d48f92e2124771e7fb52435c30a6db85b` / `ec6afb3dc1ac92a98b8829eb499ffa4268aa617846df0beb8d7de9a9dda88b62` | P0 source accepted；无metadata |
| Session fixture/test | `76d85caddcdaf31e6b7eb39d78eeabf791a36a2f205a230f4b80ab2faa3bfcb7` / `640a330f5e4dc782f0da91c297abf618ea90c56ac797f23b39e5364524b3ec8e` | 59 rows必须保持 |
| frozen Nexus reference | `409f9ff2efb1b8748aeff363757e4fcfd7c71271` | behavior only |

解锁review重算全部accepted SHA；漂移先重审，不按latest静默消费。

### 2.3 owner矩阵

| Fact | owner | B角色 |
|---|---|---|
| identity/Clock/Host/native transaction | ITEM-02/ACT-011 | narrow Port consumer |
| Session state/current ref/P0 defaults | ACT-001/002 | metadata proposal复制core，仅revision/time变化 |
| P0 directory/activity/counts/cursor | ACT-012-A | P1 source嵌入accepted observation |
| normalized metadata/fingerprint | ACT-012-B Domain | 唯一owner |
| metadata versions/head/command | ACT-012-B repository | 唯一logical owner |
| P1 filter/cursor | ACT-012-B | distinct schema |
| metadata cleanup | B narrow capability；ordering归A | 不改Session state |
| P1 facade | ACT-014-B | downstream |
| product view state | ITEM-27 | zero source/write |

## 3. 架构位置与调用链

### 3.1 modules

| File | 唯一职责 | deny |
|---|---|---|
| `domain/session-metadata.ts` | normalize/fingerprint/proposal/project | I/O/Clock/Store/cursor/state |
| `application/session-metadata.ts` | get/update/list/inspect orchestration | codec/crypto/SQL/P0/public |
| `ports/session-metadata-repository.ts` | logical schemas、atomic repository、P1 source、Clock/purge Ports | generic Store/raw owner/key/path |
| `test/fixtures/item-04/session-metadata-v1.json` | P1-only 200 rows | A/P0/real sensitive data |
| `test/item-04/session-metadata.test.ts` | Domain/service/recovery/concurrency/security | production duplicate |
| `test/item-04/session-directory-metadata.test.ts` | filter/window/cursor/projection | A edit/offset/locale |

### 3.2 call chain

```text
App → ACT-014-B facade
→ SessionMetadataApplicationService.get/update/listDirectory
→ pure metadata Domain
→ owner-bound metadata repository / P1 directory source
→ Memory semantic fake OR typed Host/native atomic transaction + protected query
→ immutable SessionSnapshot / StablePage<SessionDirectoryEntry>

A outer purge coordinator
→ SessionMetadataPurgePort.purgeForSession/inspectPurge
→ Host/native protected content + tag-index cleanup
→ safe receipt
```

禁止facade→repository、B→SessionRepository/AtomicStore、B→A edit、filter→JS full scan、native→public DTO。

## 4. 技术逻辑

### 4.1 closed descriptors

factory/Port/input只接受prototype exact `Object.prototype`、own enumerable data properties；拒绝extra/symbol/inherited/accessor/class/array/Proxy/coercion。factory一次snapshot+bind methods并freeze。input/output fresh copied、递归freeze、无alias。

Update required keys恰好`ref,expectedRevision,idempotencyKey`，optional`title,tags,favorite`且至少一项present。expectedRevision必须等于ref revision；key复用accepted safe identifier。signal/owner/time/metadataRevision/contentRef/privacy/arbitrary patch均extra invalid。

### 4.2 default与single revision

无metadata head表示从未mutated的implicit default：

```text
metadataRevision=0
title=null
tags=[]
favorite=false
metadataFingerprint=sha256:000b2414d77bc1d9ff7d82471b20cbf96463b73b57a435735ca23d8904270ee5
```

若任何durable fact声称head/version存在而row missing则corrupt，不fallback。changed metadata只改变core ref revision+1和updatedAt；其余core fields byte-equivalent。metadataRevision只internal递增，不是public ref。archive等非metadata transition保持metadata head。

### 4.3 patch/no-op

- omitted preserve；title null clear；tags whole replacement且[]合法；favorite primitive boolean。
- explicit undefined、null tags/favorite、sparse/extra/accessor array invalid。
- normalized postimage==current：durable completed no-op command，core/head/version/time不变，返回current snapshot。

### 4.4 title normalization

primitive string；raw/final UTF-8 1..256 bytes；拒绝unpaired surrogate。ES2024 trim后NFC；拒绝empty、NUL、C0、DEL/C1、U+2028/U+2029。interior spaces/case保留，无lowercase/locale/collapse。

### 4.5 tags normalization

plain dense array length0..32；每项primitive string raw/final UTF-8 1..64，trim→NFC，拒绝invalid scalars/control/empty。normalized exact dedupe，再按Unicode scalar numeric lexicographic order，prefix shorter first；禁止locale/UTF-16-only/case-fold。filter复用相同normalizer但empty array invalid。

### 4.6 logical schema

```ts
export type Sha256Digest = string;

export interface SessionMetadataValue {
  readonly title: string | null;
  readonly tags: readonly string[];
  readonly favorite: boolean;
  readonly metadataFingerprint: Sha256Digest;
}

export interface SessionMetadataRecord {
  readonly schemaVersion: 1;
  readonly ownerNamespaceDigest: Sha256Digest;
  readonly sessionId: string;
  readonly metadataRevision: number;
  readonly appliedAtSessionRevision: number;
  readonly updatedAtMs: number;
  readonly value: SessionMetadataValue;
}

export interface SessionMetadataHead {
  readonly schemaVersion: 1;
  readonly ownerNamespaceDigest: Sha256Digest;
  readonly sessionId: string;
  readonly metadataRevision: number;
  readonly appliedAtSessionRevision: number;
  readonly metadataFingerprint: Sha256Digest;
  readonly contentProtection: "host-encrypted" | "memory-only";
  readonly contentRefDigest: Sha256Digest;
  readonly favorite: boolean;
  readonly tagIndexDigest: Sha256Digest;
}
```

production head无title/tags；immutable content Host protected。internal refs/tokens不public。head/version/core relations exact；applied revision不得大于current core。

### 4.7 fingerprint/preimages

canonical encoder构造keys order exact`title,tags,favorite`的新plain object，再ES2024 JSON.stringify。default JSON exact`{"title":null,"tags":[],"favorite":false}`。

```text
metadataFingerprint =
sha256(UTF8("prologue-session-metadata-v1\0" + canonicalValueJson))

commandFingerprint preimage =
"prologue-session-metadata-command-v1\0" +
ownerDigest + "\0" + sessionId + "\0" + expectedRevision + "\0" +
titlePatch(absent|null|utf8:value) + "\0" +
tagsPatch(absent|json:array) + "\0" +
favoritePatch(absent|0|1)
```

raw key只参与source-approved owner-bound command claim ID；不持久化/返回/log。

### 4.8 security/storage

title/tags按潜在敏感content：encrypted Session由Host opaque authority保护；ephemeral只runtime memory；缺能力fail closed。favorite可做safe header。tag query使用Host-only owner-bound keyed tokens或accepted等价方案；token/key/body不出Host。P1 directory仅active/archived authorized rows返回title/tags。metadata不进event/error/log/cursor/command plaintext。

### 4.9 filters

base query继承A。tagsAny absent=no tag filter；present raw1..32，normalize后any exact case-sensitive match。favorite absent=no filter，present exact boolean。all filters AND，source在stable window内、limit前filter。implicit default匹配favorite=false、不匹配tagsAny。unavailable/corrupt整页失败，不静默no-match。

### 4.10 state/effects

get/list write0、Clock0。update target active-only；archived/purging state error，purged/foreign/missing not-found。new changed/no-op command Clock一次；replay Clock0。metadata update不emit event/Operation/Resource、不改state/persistence/key。purge begin后P1 deny，cleanup不可rollback。

## 5. Contract

> 下列是最小source amendment target；accepted SHA前不得当作既有export。

### 5.1 Domain API

```ts
export interface SessionMetadataPatch {
  readonly title?: string | null;
  readonly tags?: readonly string[];
  readonly favorite?: boolean;
}

export interface NormalizedSessionMetadata extends SessionMetadataValue {}

export interface SessionMetadataMutationProposal {
  readonly kind: "changed" | "no-change";
  readonly core: SessionCoreRecord;
  readonly metadata: SessionMetadataRecord | null;
  readonly snapshot: SessionSnapshot;
  readonly changedFieldsDigest: Sha256Digest;
}

export type SessionMetadataDomainResult<T> =
  | Readonly<{ readonly status: "ok"; readonly value: Readonly<T> }>
  | Readonly<{ readonly status: "error"; readonly code: "SESSION_METADATA_INVALID" | "SESSION_NOT_FOUND" | "SESSION_ARCHIVED" | "SESSION_PURGING" }>
  | Readonly<{ readonly status: "error"; readonly code: "REVISION_CONFLICT"; readonly currentRevision: number }>;

export function normalizeSessionMetadataPatch(input: unknown):
  SessionMetadataDomainResult<SessionMetadataPatch>;

export function proposeSessionMetadataMutation(input: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  core: SessionCoreRecord;
  currentMetadata: SessionMetadataRecord | null;
  expectedRevision: number;
  patch: SessionMetadataPatch;
  updatedAtMs: number;
}>): SessionMetadataDomainResult<SessionMetadataMutationProposal>;

export function projectP1SessionSnapshot(input: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  core: SessionCoreRecord;
  metadata: SessionMetadataRecord | null;
}>): SessionMetadataDomainResult<SessionSnapshot>;
```

Domain只依shared kernel和Session core types；零Clock/Port/Application/Store/Host/cursor；所有closed invalid返回verdict而不throw。

### 5.2 command schema

```ts
export type SessionMetadataCommandStage = "prepared" | "completed" | "tombstoned";

export interface SessionMetadataCommandRecord {
  readonly schemaVersion: 1;
  readonly commandId: string;
  readonly commandFingerprint: Sha256Digest;
  readonly ownerNamespaceDigest: Sha256Digest;
  readonly sessionId: string;
  readonly requestedSessionRevision: number;
  readonly acceptedClock: Readonly<{
    readonly wallTimeMs: number;
    readonly monotonicMs: number;
    readonly epoch: string;
  }>;
  readonly stage: SessionMetadataCommandStage;
  readonly resultSessionRef: ExactRef<"session"> | null;
  readonly resultMetadataRevision: number | null;
  readonly resultMetadataFingerprint: Sha256Digest | null;
  readonly changedFieldsDigest: Sha256Digest | null;
  readonly noChange: boolean | null;
}

export interface SessionMetadataCommandEnvelope {
  readonly revision: number;
  readonly valueDigest: Sha256Digest;
  readonly record: SessionMetadataCommandRecord;
}
```

prepared→completed在atomic transaction；prepared/completed→tombstoned只由purge cleanup。facts只增不改。command无raw patch/title/tags/favorite/key/content ref/token。

### 5.3 Application API

```ts
export interface SessionUpdateInput {
  readonly ref: ExactRef<"session">;
  readonly expectedRevision: number;
  readonly title?: string | null;
  readonly tags?: readonly string[];
  readonly favorite?: boolean;
  readonly idempotencyKey: string;
}

export type SessionMetadataRecoveryInspection =
  | Readonly<{ readonly status: "not-found" }>
  | Readonly<{ readonly status: "completed"; readonly ref: ExactRef<"session">; readonly metadataFingerprint: Sha256Digest; readonly noChange: boolean }>
  | Readonly<{ readonly status: "resumable"; readonly nextStep: "commit-metadata"; readonly requestedRevision: number }>
  | Readonly<{ readonly status: "purged"; readonly ref: ExactRef<"session"> }>;

export interface SessionMetadataApplicationService {
  get(ref: ExactRef<"session">): Promise<SessionSnapshot>;
  update(input: SessionUpdateInput): Promise<SessionSnapshot>;
  listDirectory(input: SessionDirectoryInput): Promise<StablePage<SessionDirectoryEntry>>;
  inspectRecovery(input: Readonly<{ idempotencyKey: string }>): Promise<SessionMetadataRecoveryInspection>;
}

export function createSessionMetadataApplicationService(options: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  repository: SessionMetadataRepository;
  directory: SessionMetadataDirectorySourcePort;
  clock: SessionMetadataClockPort;
}>): SessionMetadataApplicationService;
```

P1 get exact-ref；stale visible ref conflict/currentRevision，不返回latest。P1 facade必须用本service，P0保持frozen。

### 5.4 repository/transaction

```ts
export interface SessionMetadataCurrent {
  readonly core: SessionCoreRecord;
  readonly coreValueDigest: Sha256Digest;
  readonly metadata: SessionMetadataRecord | null;
  readonly metadataHead: SessionMetadataHead | null;
}

export interface SessionMetadataRepository {
  getCurrent(sessionId: string): Promise<SessionMetadataCurrent | null>;
  getVersion(input: Readonly<{ sessionId: string; metadataRevision: number }>): Promise<SessionMetadataRecord | null>;
  getCommand(commandId: string): Promise<SessionMetadataCommandEnvelope | null>;
  reserveCommand(record: SessionMetadataCommandRecord): Promise<SessionMetadataCommandEnvelope>;
  commitMutation(input: Readonly<{
    command: SessionMetadataCommandEnvelope;
    current: SessionMetadataCurrent;
    expectedSessionRevision: number;
    proposal: SessionMetadataMutationProposal;
  }>): Promise<Readonly<{ command: SessionMetadataCommandEnvelope; current: SessionMetadataCurrent }>>;
  completeNoChange(input: Readonly<{
    command: SessionMetadataCommandEnvelope;
    current: SessionMetadataCurrent;
    expectedSessionRevision: number;
    snapshot: SessionSnapshot;
  }>): Promise<SessionMetadataCommandEnvelope>;
}

export interface SessionMetadataClockPort {
  sampleClock(): Promise<unknown>;
}
```

commitMutation一个authoritative transaction验证core/head/version/command后原子写：accepted session.core next bytes、protected immutable version、head+favorite/tag index、completed command。任一失败all-old；response loss only all-old/all-new。Port无generic Store/owner/path/key/SQL/callback。

### 5.5 control/replay

顺序：closed normalize→deriveowner/command→get existing→same completed replay/different conflict/tombstoned not-found→get current→relation/revision/state→compute postimage→Clock once→reserve→no-op complete或changed proposal/commit→validate/freeze。

completed replay按resultMetadataRevision读immutable result；later archive/metadata update不能改为latest。prepared same key resumes且Clock0。command ID必须接入source-approved shared Session idempotency claim。

### 5.6 capability/descriptor

repository exact6 methods、directory1、Clock1、purge2。factory逐method descriptor snapshot/bind；extra/missing/inherited/symbol/accessor/Proxy invalid。

```ts
export interface SessionMetadataCapability {
  readonly schemaVersion: 1;
  readonly encryptedContent: boolean;
  readonly ephemeralMemoryOnly: boolean;
  readonly ownerBoundTagFilter: boolean;
  readonly sharedSessionCas: boolean;
  readonly atomicCommandCommit: boolean;
}
```

production任一required capability false/missing不安装P1 facade。Memory声明encryption false且仅test，不冒充production。

### 5.7 P1 directory source

```ts
export interface SessionMetadataDirectoryObservation {
  readonly directory: SessionDirectoryObservation;
  readonly metadata: SessionMetadataRecord | null;
  readonly metadataHead: SessionMetadataHead | null;
}

export interface SessionMetadataDirectorySourcePort {
  list(input: Readonly<{
    readonly states: readonly ("active" | "archived")[];
    readonly persistence: "ephemeral" | "encrypted" | null;
    readonly updatedAfterMs: number | null;
    readonly tagsAny: readonly string[] | null;
    readonly favorite: boolean | null;
    readonly sort: "updated_desc" | "created_desc";
    readonly limit: number;
    readonly cursor?: string;
    readonly queryDigest: Sha256Digest;
  }>): Promise<StablePage<SessionMetadataDirectoryObservation>>;
}
```

Port owner-bound，无owner input。directory符合A observation；metadata同window。先filter后limit，最多100；无contentRef/token/command/raw cursor body。row relation invalid整页corrupt，不partial/default。

### 5.8 cursor V1

P1 cursor与P0 distinct且互相invalid。logical body绑定：
`schemaVersion,ownerDigest,baseQueryDigest,normalizedTagsAnyDigest,favoriteTriState,sort,snapshotGeneration,snapshotUpperBound,lastPrimaryAt,lastSessionId,lastSessionRevision,lastMetadataRevision,lastMetadataFingerprint`。

production Host/native authenticated，max2048 bytes；JS不decode/sign。same cursor同window，metadata/archive/create变化不混入；不能保持window则invalid。wrong binding/version/MAC/generation/shape同形invalid。favorite absent与false、tags absent与empty不同。

### 5.9 purge Port

```ts
export interface SessionMetadataPurgeReceipt {
  readonly sessionRef: ExactRef<"session">;
  readonly metadataVersionCount: number;
  readonly contentDestroyed: boolean;
  readonly queryIndexRemoved: boolean;
  readonly commandTombstonesRetained: number;
  readonly cleanup: "pending" | "complete";
  readonly receiptDigest: Sha256Digest;
}

export interface SessionMetadataPurgePort {
  purgeForSession(input: Readonly<{
    sessionRef: ExactRef<"session">;
    impactDigest: Sha256Digest;
    idempotencyKey: string;
  }>): Promise<SessionMetadataPurgeReceipt>;
  inspectPurge(input: Readonly<{
    sessionRef: ExactRef<"session">;
    idempotencyKey: string;
  }>): Promise<Readonly<{
    status: "not-dispatched" | "committed" | "unknown";
    receipt?: SessionMetadataPurgeReceipt;
  }>>;
}
```

A ownsordering。B只delete/invalidate metadata versions/head/index、tombstone commands；不改Session core/state、不destroy Session/Resource key。unknown只inspect，不auto replay。

### 5.10 errors/precedence

| Code | retry | recovery | safe context |
|---|---|---|---|
| `SESSION_METADATA_INVALID` | never | fix_input | none |
| `SESSION_NOT_FOUND` | never | refresh_ref | safe ref |
| `SESSION_ARCHIVED` target | after_restore | restore_or_refresh | safe ref |
| `SESSION_PURGING` target | never | reconcile | safe ref |
| `REVISION_CONFLICT` | after_refresh | refresh_ref | currentRevision |
| `IDEMPOTENCY_CONFLICT` | never | choose_new_key | none |
| `CURSOR_INVALID` | never | restart_query | none |
| `SESSION_METADATA_UNAVAILABLE` target | after_capability | restore_capability | safe ref |
| accepted Clock/Store/Host errors | source | source | bounded allowlist |

Update precedence：descriptor→input/ref→normalize→existing command replay/conflict→storage corruption→missing/foreign/purged→revision→state→Clock→reserve/CAS→transaction result。List：descriptor→filters→cursor→source corruption/unavailable→page validation。errors无metadata/query/key/cursor/owner/preimage/content/path/SQL/cause。

## 6. 行为与边界

### 6.1 normal/negative

- default get等于P0 metadata digest且write0。
- changed update revision+1；clear省略title；tags/favorite/fingerprint canonical。
- no-op command durable，core/head/time不变；same-key replay Clock/write0。
- active/archived filtered pages；purging/purged无P1 metadata。
- malformed Unicode/descriptor/head/command/cursor/capability fail closed，不partial。
- unavailable不是default/no-match；无title search/all-tags/case-insensitive mode。

### 6.2 idempotency/CAS

- shared Session key namespace；same normalized request join，different presence/value conflict。
- same session可FIFO，但winner由core CAS。
- two metadata same expected revision一个winner；metadata vsarchive/purge一个winner；无silent rebase。
- completed replay读result immutable version，不读latest。
- MAX revision在Clock/write前失败。

### 6.3 cancel/timeout

Input无AbortSignal；signal extra invalid。transport dispatch前cancel=business calls0；prepared后loss=same key resume；transaction后timeout=all-old/all-new并inspect；completed response loss=exact replay；purge unknown=reconcile。无Date.now/timer/sleep，timeout不是rollback proof。

### 6.4 concurrency

| Race | legal outcome | invariant |
|---|---|---|
| two metadata keys | one winner | no mixed core/head/content |
| same key | join onecommand | Clock≤1, commit≤1 |
| metadata vsarchive | one core CAS | later archive retains metadata |
| metadata vspurge | one winner | purge winner后P1 unreadable |
| page1 vsupdate | old window或invalid | no mixed metadata revision |
| tag filter vstag replace | old/new whole window | no old token/newtitle row |
| favorite absent vsfalse | distinct query | cursor不可换 |
| owner A/B same IDs | isolated | foreign/missing same shape |
| cleanup vsreplay | tombstone | no resurrection |

### 6.5 crash/restart

before reserve absent；prepared current unchanged且same key explicit resume；atomic commit all-old/all-new；completed loss exact replay；later archive仍能replayoriginal immutable version；purge begin后read deny；cleanup response loss inspect；unknown no automatic dispatch。startup不auto resume。inspect只返回safe ref/digest/status，无metadata/content ref。

### 6.6 security

owner仅Runtime-derived。title/tags只在authorized P1 snapshot/page；不进error/log/event/cursor/command/header。tag token/key/authority/ciphertext/path/SQL/native handle不进JS。nested arrays/refsfresh frozen。cursor opaque max2048且不log。Memory explicit memory-only；production缺protection则reject install。

## 7. 验收

### 7.1 FX-020 closed fixture

唯一path：

```text
packages/sdk/test/fixtures/item-04/session-metadata-v1.json
```

```ts
interface SessionMetadataFixtureV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-04-020";
  readonly sourceContractVersion: string;
  readonly constants: Readonly<{
    readonly maxTitleBytes: 256;
    readonly maxTags: 32;
    readonly maxTagBytes: 64;
    readonly predecessorCaseCount: 251;
    readonly localCaseCount: 200;
    readonly totalCaseCount: 451;
    readonly mutationCount: 16;
  }>;
  readonly predecessorSuites: readonly unknown[];
  readonly literals: readonly unknown[];
  readonly normalizationCases: readonly unknown[];
  readonly proposalProjectionCases: readonly unknown[];
  readonly mutationRecoveryCases: readonly unknown[];
  readonly directoryFilterCursorCases: readonly unknown[];
  readonly concurrencyCases: readonly unknown[];
  readonly descriptorSecurityCases: readonly unknown[];
}
```

unknown仅本文简写；loader各category为deny-unknown closed union。case exact keys`caseId,category,input,initialState,portScript,expectedResult,expectedCalls,expectedPostState`；concurrency另有barriers/legalOutcomes。

counts：normalization48、proposalProjection32、mutationRecovery40、directoryFilterCursor32、concurrency24、descriptorSecurity24，合计200。predecessor Session59 + A192=251，总451。fixture只synthetic非敏感值，无real owner/path/key/token/cursor body；FX-009不改。

### 7.2 matrix/oracle

positive覆盖default、single/combined patch、clear、NFC/dedupe/sort、get/no-op/replay、filter pages。negative覆盖every malformed descriptor/ref/string/array/head/command/cursor/capability/state/owner。boundary覆盖title1/256、tags0/1/32、tag1/64、revision1/MAX、metadataRevision0/MAX、limit1/100、cursor1/2048。recovery覆盖每个reserve/atomic/response/purge fence。concurrency/security按第6节。

independent oracle手写scalar validation、UTF-8、trim vectors、NFC literals、scalar comparator、canonical JSON escape、NUL preimage、SHA-256、core relation、stage graph、old/new transaction、page coverage和calls；不得importproduction helper生成expected。barriers不用sleep。

16 mutants全部kill：owner从preimage删；title不trim/NFC；dedupe beforeNFC；locale/UTF16 sort；empty tagsAny=absent；favorite absent=false；fingerprint order变；default digest漂移；metadata不increment Session；顺序双写；archive/metadata双winner；same key different patch join；replay latest；cursor漏metadata/filter；plaintext泄漏；purge后复活。

### 7.3 direct argv

所有`cwd="."`、success exit0。

Focused，240000ms：

```json
["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-04/session-metadata.test.ts","packages/sdk/test/item-04/session-directory-metadata.test.ts"]
```

Predecessor，300000ms：

```json
["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-04/session-service.test.ts","packages/sdk/test/item-04/session-directory-core.test.ts","packages/sdk/test/item-04/session-purge-preview.test.ts"]
```

Strict TS，240000ms：

```json
["corepack","pnpm","exec","tsc","--noEmit","--pretty","false","--strict","--target","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--lib","ES2024,DOM,DOM.Iterable","--types","node,vitest/globals","packages/sdk/src/session/domain/session-metadata.ts","packages/sdk/src/session/application/session-metadata.ts","packages/sdk/src/session/ports/session-metadata-repository.ts","packages/sdk/test/item-04/session-metadata.test.ts","packages/sdk/test/item-04/session-directory-metadata.test.ts"]
```

Fixture，30000ms：

```json
["node","-e","const fs=require('node:fs'),p='packages/sdk/test/fixtures/item-04/session-metadata-v1.json',x=JSON.parse(fs.readFileSync(p,'utf8')),ks=['schemaVersion','fixtureId','sourceContractVersion','constants','predecessorSuites','literals','normalizationCases','proposalProjectionCases','mutationRecoveryCases','directoryFilterCursorCases','concurrencyCases','descriptorSecurityCases'],as=['normalizationCases','proposalProjectionCases','mutationRecoveryCases','directoryFilterCursorCases','concurrencyCases','descriptorSecurityCases'],cs=[48,32,40,32,24,24];if(JSON.stringify(Object.keys(x))!==JSON.stringify(ks)||x.schemaVersion!==1||x.fixtureId!=='FX-ITEM-04-020'||as.some((k,i)=>!Array.isArray(x[k])||x[k].length!==cs[i])||x.constants.predecessorCaseCount!==251||x.constants.localCaseCount!==200||x.constants.totalCaseCount!==451||x.constants.mutationCount!==16)process.exit(2);"]
```

Source conformance，30000ms：

```json
["node","-e","const fs=require('node:fs'),ps=['packages/sdk/src/session/domain/session-metadata.ts','packages/sdk/src/session/application/session-metadata.ts','packages/sdk/src/session/ports/session-metadata-repository.ts'],s=ps.map(p=>fs.readFileSync(p,'utf8')).join('\\n'),deny=[/AtomicStorePort/,/SessionRepository/,/localeCompare\\s*\\(/,/toLocaleLowerCase\\s*\\(/,/Date\\.now\\s*\\(/,/set(?:Timeout|Interval)\\s*\\(/,/Record<string,\\s*unknown>/,/process\\.env/,/console\\./,/absolutePath|databasePath|plaintext|rawKey/i];for(const r of deny)if(r.test(s)){console.error(r);process.exit(2)}"]
```

Allowlist，30000ms：

```json
["node","-e","const cp=require('node:child_process'),allow=new Set(['packages/sdk/src/session/domain/session-metadata.ts','packages/sdk/src/session/application/session-metadata.ts','packages/sdk/src/session/ports/session-metadata-repository.ts','packages/sdk/test/fixtures/item-04/session-metadata-v1.json','packages/sdk/test/item-04/session-metadata.test.ts','packages/sdk/test/item-04/session-directory-metadata.test.ts']),out=cp.execFileSync('git',['diff','--name-only','--']).toString().trim().split(/\\n/).filter(Boolean),bad=out.filter(p=>p.startsWith('packages/')&&!allow.has(p));if(bad.length){console.error(bad.join('\\n'));process.exit(2)}"]
```

TS snippets，60000ms：

```json
["node","-e","const fs=require('node:fs'),ts=require('typescript'),p='docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-B.md',s=fs.readFileSync(p,'utf8'),f=String.fromCharCode(96).repeat(3),re=new RegExp(f+'ts\\\\n([\\\\s\\\\S]*?)'+f,'g');for(const [i,m] of [...s.matchAll(re)].entries()){const r=ts.transpileModule(m[1],{compilerOptions:{target:ts.ScriptTarget.ES2024,module:ts.ModuleKind.NodeNext},reportDiagnostics:true});if((r.diagnostics||[]).length){console.error(i,r.diagnostics);process.exit(2)}}"]
```

Argv JSON，30000ms：

```json
["node","-e","const fs=require('node:fs'),p='docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-B.md',s=fs.readFileSync(p,'utf8'),f=String.fromCharCode(96).repeat(3),re=new RegExp(f+'json\\\\n([\\\\s\\\\S]*?)'+f,'g'),xs=[...s.matchAll(re)];if(xs.length!==9)process.exit(2);for(const m of xs){const v=JSON.parse(m[1]);if(!Array.isArray(v)||v.some(x=>typeof x!=='string'))process.exit(3)}"]
```

Whitespace，30000ms：

```json
["git","diff","--check","--","docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-B.md","docs/items/ITEM-04-session-operation-resource/README.md","packages/sdk/src/session/domain/session-metadata.ts","packages/sdk/src/session/application/session-metadata.ts","packages/sdk/src/session/ports/session-metadata-repository.ts","packages/sdk/test/fixtures/item-04/session-metadata-v1.json","packages/sdk/test/item-04/session-metadata.test.ts","packages/sdk/test/item-04/session-directory-metadata.test.ts"]
```

Rust gate N/A：本WO不改Rust/Cargo/Host；production adapter是accepted predecessor。若owner移入B，先改Plan/allowlist并新增direct locked gates。

### 7.4 pass/fail

200 local +251 predecessor、16/16 mutants；无skip/todo/only。fixture/order/count、closed descriptors、source conformance、argv/snippet/whitespace全通过。A/P0/public/native/predecessor files零diff，FX-009 SHA不变。Memory capability诚实，无plaintext leakage。

### 7.5 allowlist / denylist

唯一allowlist：

```text
packages/sdk/src/session/domain/session-metadata.ts
packages/sdk/src/session/application/session-metadata.ts
packages/sdk/src/session/ports/session-metadata-repository.ts
packages/sdk/test/fixtures/item-04/session-metadata-v1.json
packages/sdk/test/item-04/session-metadata.test.ts
packages/sdk/test/item-04/session-directory-metadata.test.ts
```

deny：012-A及其source/tests/FX-009；accepted Session P0 files/tests；Operation/Event/Resource/native/ITEM-02；phantom012；public/barrel/API report；package/Cargo/lock/toolchain；upstream product/design docs；任何额外结果目录、dump、本机配置或真实敏感fixture。第7个实现/test file必要时停工回review。

## 8. 失败与恢复

- validation/state/CAS前无business write；query write0。
- prepared crash只same key + same normalized patch显式resume；startup不auto update。
- atomic transaction all-old/all-new；response lossinspect command/core/head/version。
- metadata vsarchive/purge只refresh exact ref，不silent merge。
- purge begin后P1 read/filter deny；cleanup不可rollback，只继续cleanup/reconcile。
- missing protection/query capabilityfail closed，不plaintext/JS scan/P0 fallback。
- source gap是开工blocker，不以candidate或Memory default恢复。

## 9. 开工顺序

### 9.1 design-ready

36 blockers关闭；A accepted；normalization/state/no-op/fingerprint/security/filter/cursor/purge accepted；same-core atomic Port、shared key namespace、Host adapter accepted；Plan登记6 files/FX-020/counts/split gate；重pinSHA并review后才改design ready。

### 9.2 execution-ready

README predecessors done/accepted；pins一致；6 paths无并发owner；argv真实可解析；production capability已存在。不能用Memory-only声称完成。全部满足才改execution ready。

### 9.3 DoD

exact6 files、denylist零diff、无phantom；Domain零I/O、Application只编排、Ports closed；changed/no-op/replay/CAS/recovery/filter/cursor/purge符合；security fail-closed；200+251 rows、16 mutations和all gates通过；P0/A/public/native零修改；review确认no second core/cursor/ledger。

### 9.4 handoff

ACT-014-B只re-export Application public-shaped methods/types。ITEM-27只组合view state；ITEM-30只compat mapping。A outer purge只消费narrow metadata purge Port，不复制B storage logic。

当前handoff：`design=incomplete / execution=blocked`。实现者只能关闭第0.2节source gaps；不得先写store/filter或修改A/P0再反向定义Contract。
