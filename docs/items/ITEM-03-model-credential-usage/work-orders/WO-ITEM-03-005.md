# WO-ITEM-03-005 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的前置产物；不需要拼接其他项目管理或证据文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-005` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 前置状态 | 下列七个source前置均已`done/accepted` |

**完成说明（2026-08-12）：** exact six-file implementation已完成；focused 24/24、strict TypeScript、scoped whitespace与未跟踪文件有效空白检查均通过。独立Sol复审确认create rev2→rev3恢复、replace rotation/cleanup/terminal重放、CAS loser零Host effect、SecretIngress copy/zeroization、same-Store owner isolation及20-case literal oracle闭合，结论为`ACCEPT`。

## 1. 功能与目标

为 SDK 实现凭据的创建、轮换、查看状态、授权使用和删除。App 可以把 Provider 密钥一次性写入 Host，但 JavaScript 永远不能读回密钥；并发操作只能有一个成功写入者；Host 或元数据提交结果不确定时必须进入对账，不能猜测成功。

本任务覆盖需求 `M-03`、`M-04`、`ADM-07`、`SEC-01`，交付 `CTR-ITEM-03-002` 和 `BEH-ITEM-03-003/006/009/011` 的 Credential 部分。

完成后的直接结果：

- `runtime.credentials` 具备 `create`、`replace`、`inspect`、`delete` 的安全实现基础。
- 内部 ModelCall 可以通过 `authorizeUse` 获得短期 opaque use token，而不是密钥。
- ITEM-06 继续作为 Credential 元数据的唯一持久化 owner；ITEM-02 继续作为 secret 的唯一安全 owner。
- 后续 `WO-ITEM-03-006` 只实现 `CredentialHostPort` 到 accepted `SecureContentHostPort` 的无状态 TypeScript adapter；真实 Tauri/Keychain/AEAD/ACL 继续由 `WO-ITEM-02-008` 唯一拥有，不再重新设计生命周期或新增 Rust command。

## 2. 必要背景与系统边界

Credential 一次操作会跨越两个持久化系统：ITEM-06 保存可查询的元数据，ITEM-02 Host 保存不可读回的 secret。创建、轮换和删除都不是单次写入；如果顺序或崩溃恢复不明确，就会出现“元数据显示 ready 但 secret 不存在”“同一密钥写入两次”“旧密钥被并发删除”或“结果未知却返回成功”。本任务负责把这条跨系统调用链收敛成一个确定的 application service。

### 必须先完成的前置任务

| 前置 | 本任务只消费的能力 |
|---|---|
| `WO-ITEM-02-002` | `ExactRef`、Runtime 派生且不可由 public command 传入的 `OwnerScope` |
| `WO-ITEM-02-003` | `AtomicStorePort` 与 `ClockPort`；只由 concrete Credential registration composition注入 |
| `WO-ITEM-02-005` | 唯一 `SecretIngress { plaintext: Uint8Array }`；Host write/authorize/destroy 的 one-way secret 语义 |
| `WO-ITEM-06-002` | Credential registration 的 typed create/update 与 expected-revision CAS |
| `WO-ITEM-06-002-A` | registration-fixed、closed definition→`active\|disabled` projection；prepared/replay不重算 |
| `WO-ITEM-06-003` | owner-isolated typed get/query |
| `WO-ITEM-06-004` | durable delete/tombstone 与幂等重放 |

原六个前置与新增`WO-ITEM-06-002-A`均已完成实现验收。accepted correction现提供registration-fixed closed definition-state projection，并在projector前验证、复制canonical definition；因此Credential阶段化可用性的唯一source blocker已关闭，本页恢复`ready/ready`。actual accepted source仍是identity、AtomicStore/Clock、唯一`SecretIngress`，以及ITEM-06分立的mutation/query/delete services、stored-record codec、shared ledger、state projection与no-active target-row adapter；不存在可直接import的production `TypedAdminService` aggregate，本任务必须真实组合这些primitives。

2026-08-12 readiness review关闭的四项domain缺口继续有效；本次只增加一个source blocker，不改变六文件allowlist、Credential状态机、deleted union、delete receipt或20-case oracle。完整`credentialAdminConformanceFactory`仍拆到独立`WO-ITEM-03-005-A`。不得为绕过002-A在registration/application直接构造snapshot、拿raw Store、增加state command字段或建立第二mutation owner。

### 下游消费者

- `WO-ITEM-03-006`：把本任务的 `CredentialHostPort` 接到 accepted SecureContent Port；真实生产 composition 只有在 `WO-ITEM-02-008` accepted 后才能声称 Tauri/Keychain 证据。
- `WO-ITEM-03-005-A`：在本任务与 `WO-ITEM-06-005/007` 都accepted后，为同一registration增量激活real freeze/frozenUse production conformance factory。
- `WO-ITEM-03-010`：在 ModelCall dispatch 前冻结 `authorizeUse` 返回的 use token。
- `WO-ITEM-03-019`：只把安全的 `CredentialApi` 暴露到 public facade；不导出内部 factory、Host port 或 secure-content ref。
- ITEM-30 与真实 App：通过 public facade 管理凭据状态，不直接接触 Host、Keychain 或 generic Admin service。

### 本任务明确不做

- 不实现 Tauri command、Keychain、加密、SQLite、网络、endpoint、Provider adapter、retry/failover 或 ModelCall。
- 不实现或伪造 `credentialAdminConformanceFactory`、freeze/frozenUse driver、conformance runner或domain matrix；它们唯一属于后续WO-005-A与ITEM-06 accepted source。
- 不实现第二套 `ExactRef`、`OwnerScope`、`SecretIngress`、Admin repository、idempotency store 或 JavaScript vault。
- 不支持 string、base64、环境变量名、路径或任意对象作为 secret 输入。
- 不提供 `readSecret`、`exportSecret`、`decryptSecret`、`revealSecret`，也不把 secure-content ref 暴露给 public consumer。
- 不接收 public `owner` / `principal` 参数，不保存 App 设置或 UI DTO。

## 3. 架构位置与调用链

| 顺序 | 组件 / owner | 输入 → 输出 | 边界 |
|---:|---|---|---|
| 1 | Public Credential facade（后续 WO-019 装配） | `create/replace/inspect/delete` → application command | public 输入不含 owner、AAD、Host ref 或 secret 来源配置 |
| 2 | Runtime composition | 当前 Runtime 的 `OwnerScope` + accepted Store/Clock → `createCredentialAdminRegistration`；registration + Host → `createCredentialAdminService` | owner/Store/Clock只在内部依赖注入 |
| 3 | `domain/credential.ts` | command、exact ref、revision、label、`SecretIngress` → closed domain value / stable error | 纯校验与投影；不做 I/O |
| 4 | `admin-registration.ts` | Credential codec/reducer/query/no-active declaration + Store/Clock → concrete CRUD/get/list registration | registration composition唯一owner；shared ledger；不含freeze/conformance |
| 5 | `application/credential-admin.ts` | validated command → staged Admin mutation → Host operation → final Admin CAS/delete | 本任务唯一的生命周期编排 owner |
| 6 | ITEM-06 typed Admin | Credential definition/patch + expected revision + step key → immutable snapshot、mutation receipt 或 tombstone | Credential 元数据唯一 writer primitive |
| 7 | `CredentialHostPort` | owner、credential ref、secret/opaque ref、closed purpose、request digest → opaque ref/use token/destroy receipt | 只定义 port；不返回 plaintext，不接受任意 AAD/header |
| 8 | Public projection | internal phase/tombstone + safe receipts → `CredentialSnapshot` / `CredentialMutationReceipt` / stable error | deleted只含调用ref/state；不返回 internal phase、Host cause、AAD 或 secure-content ref |

唯一生产调用链：

```text
App → runtime.credentials → CredentialAdminService
    → createCredentialAdminRegistration-backed ITEM-06 typed Admin CAS
    → CredentialHostPort
    → ITEM-06 typed Admin final CAS/tombstone
    → safe snapshot or receipt
```

`authorizeUse` 的调用链为：

```text
ModelCall application → CredentialAdminService.authorizeUse
    → ITEM-06 exact get
    → phase/ref validation
    → CredentialHostPort.authorizeUse
    → opaque CredentialUseReceipt
```

## 4. 技术逻辑

### 4.1 文件职责

| 文件 | 唯一职责 |
|---|---|
| `packages/sdk/src/model/domain/credential.ts` | Credential public/internal types、closed phase/patch、validators、public projection、唯一 `createCredentialDomainError` 与 stable policy |
| `packages/sdk/src/model/ports/credential-host.ts` | internal `CredentialHostPort` 的 `writeSecret`、`authorizeUse`、`destroySecret` 三个方法 |
| `packages/sdk/src/model/admin-registration.ts` | concrete Credential stored-record/definition/patch/filter/summary codecs与reducer；single shared ledger；组合accepted mutation/query/delete/no-active services并导出`createCredentialAdminRegistration` |
| `packages/sdk/src/model/application/credential-admin.ts` | 注入 owner + typed Admin + Host port；实现 create/replace/inspect/delete/authorizeUse 的完整状态机 |
| `packages/sdk/test/fixtures/item-03/credential-lifecycle-v1.json` | 20 个固定生命周期/registration场景的输入、调用顺序、状态、错误和 effect count |
| `packages/sdk/test/item-03/credential-admin.test.ts` | 逐个执行20个场景；其中production oracle直接构造真实registration，另验证状态机、并发、恢复、zeroization和redaction |

### 4.2 输入、secret 与确定性规则

1. 直接复用 ITEM-02 的 `SecretIngress`。`plaintext` 必须是 attached、非 shared、非 resizable 的 `Uint8Array`，长度为 `1..65536` bytes；任何 alias、错误类型或越界输入在 Admin/Host 调用前返回 `CREDENTIAL_INVALID`。
2. Credential 的provider identity是CTR-ITEM-03-001同规则`providerId`（1～128 UTF-8 bytes、lowercase stable-id regex）；不存在或持久化`ExactRef<"provider">`。create/snapshot/`CredentialDefinitionV1`只保存该safe id，ACT-008再与exact Model binding descriptor的providerId比较。
3. 调用 Host 前复制 caller bytes。working copy 在成功、抛错或 Promise 拒绝的所有路径都在 `finally` 归零；caller 自己持有的 bytes 不得被修改。
4. 不对 plaintext 做 SHA、base64、stringify、日志或 public/private fingerprint。same-key/different-secret 只由 Host 内部 keyed fingerprint 判定且该 fingerprint 永不返回 JavaScript；Credential 只接收安全 `receiptDigest` 与 SecureContent 原生 opaque/safe fields。
5. 每个多阶段 command 都从“caller idempotency key + exact credential ref + closed step tag”派生独立 step key。`begin`、`host-write/destroy`、`finalize`、`cleanup` 不能共用一个 key；身份计算不得使用时间、随机数、locale 或进程缓存。
6. Credential internal phase 只能是 `provisioning | ready | reauth_required | rotation_pending | cleanup_pending | deletion_pending`。ITEM-06 tombstone 是 deleted 的唯一持久事实，不再添加可变的 `tombstoned` phase。

### 4.3 Concrete Credential registration

1. `createCredentialAdminRegistration`只接受closed exact `{owner,store,clock}`，固定kind=`credential`、definition/filter/summary schema=`1`、registrationVersion=`1`、sort=`id,revision`、delete=`enabled/revoke_on_next_use`；不能由App/runtime option覆盖这些事实。
2. row ID exact为`credential:<credentialId>`。stored-record codec和Credential definition/patch/filter/summary canonical bytes必须closed、detached、deterministic；optional definition字段缺失按fixed null slot编码，不能用generic object key sort、locale、JSON omission或显式undefined制造别名。
3. `CredentialPatchV1` reducer只允许本页状态机所列transition，验证opaque refs与safe digests且返回完整next definition；非法phase/字段组合在Store/Clock/Host effect前fail closed。registration必须向同一个mutation factory注入closed exact `{projectState}`：同步exhaustive switch只读完整next `CredentialDefinitionV1.phase`，`ready|cleanup_pending → active`，其余四个不可用phase→`disabled`；unknown/default必须throw，caller不能覆盖。create在resource absent后、update在ready reducer后各由ITEM-06调用一次并在Clock前验证；prepared recovery/terminal replay调用0。create/update changed-fields digest由registration的fixed字段序列派生，application不能传任意声明绕过reducer。
4. factory只创建一个`createAdminMutationLedger`，并让mutation/delete共享；query与delete使用同一个stored-record codec。no-active declaration exact为`{schemaVersion:1,kind:"credential",registrationVersion:1,contractId:"CTR-ITEM-03-002",activeReferenceCreatePaths:"none"}`，只传给accepted `createNoActiveReferenceTruthAdapter`。Model中的credential exact ref是weak selector，ACT-008在use前重验；本任务不创建active reference relation。
5. 返回internal registration own methods exact为`create|update|delete|get|list`；`CredentialAdminService`只消费前四个，`list`只供internal query/production oracle。factory与types不从public entrypoint导出，不创建freeze/frozenUse/attachment/conformance surface。

### 4.4 Create

1. 校验并复制 secret；生成 deterministic credential identity 和各阶段 step key。
2. 调用 typed Admin create，先持久化 `provisioning`；此时 public state 是 `unavailable`，`authorizeUse` 必须零 Host call。
3. 调用 `host.writeSecret`，Host 只返回 opaque secure-content ref 与 safe `receiptDigest`；不存在 public/internal plaintext-input fingerprint。
4. 用 exact revision CAS 把 opaque ref 写入 definition 并转为 `ready`，再返回 public receipt。
5. 同一 idempotency key + 相同输入可以再次调用相同 native command，由 Host ledger重放原结果且不可逆 Host write effect count不增加；同 key + 不同 secret 由 Host返回`IDEMPOTENCY_CONFLICT`且不得写第二份secret。JavaScript不得读取、hash、比较或缓存secret来做Host前shortcut。
6. Host 明确证明未写入时，记录 safe failure，保留 `provisioning/unavailable` 供相同 command 重试；不得删除记录并伪装从未发生。
7. Host write 可能成功但响应丢失，或 final CAS 的结果未知时，返回 `RECONCILIATION_REQUIRED`。只能用相同 command/step identity 查询并继续；不得生成新 secret、销毁可能已被引用的 secret或返回 ready。

### 4.5 Replace

1. 读取 exact current revision；只允许 `ready` 或 `reauth_required` 开始轮换。
2. 先用 expected-revision CAS 写入 `rotation_pending` 并保存旧的 opaque ref。并发 replace/delete 只有一个 CAS winner；失败者不得调用 Host。
3. winner 用独立 step key 写入新 secret；成功后用 exact CAS 把新 ref 设为 active，把旧 ref 设为 retiring，转为 `cleanup_pending`。
4. `cleanup_pending` 对外投影 `ready`。新 authorize 只能使用新 active ref；已经 dispatch 的旧 use token 保持原绑定，不切换。
5. 用 cleanup step key 销毁 retiring ref；证明成功后 exact CAS 清除 retiring ref并转 `ready`。重放不能增加 destroy count。
6. 新 Host write 明确失败时，用 exact CAS 恢复旧 ref/原可用状态并记录 safe failure；不得让新 ref 生效。
7. Host write 或 switch CAS 结果未知时保持 unavailable/reconciling，并保存能够确认的 exact facts；不得猜 active ref、覆盖并发 winner 或提前清理任一 ref。

### 4.6 Inspect 与 authorizeUse

- `inspect` 只调用 typed Admin get 并做 public projection，不读取 raw Store。不存在与 cross-owner 必须返回完全相同的 `CREDENTIAL_NOT_FOUND`，不带 current revision 或存在性线索。
- live record按phase投影完整live variant：`provisioning|rotation_pending|deletion_pending → unavailable`，`reauth_required → reauth_required`，`cleanup_pending|ready → ready`。same-owner `RESOURCE_TOMBSTONED`只以已验证调用ref投影closed `{ref,state:"deleted"}`；minimal tombstone不含definition，故绝不能伪造`providerId/label/createdAtMs/updatedAtMs`。
- 只有 `ready` 和 `cleanup_pending` 可以 authorize；后者只用新 active ref。其他 phase、missing 或 tombstone 均零 `host.authorizeUse` 调用。
- `authorizeUse` 的 purpose 固定为 `provider_auth`，输入 request digest 必须已验证；输出只包含 credential ref、opaque use-token ref、过期时间和 receipt digest。

### 4.7 Delete

1. 用 expected-revision CAS 先写 `deletion_pending`，在 durable definition 中保留待销毁 active ref；从这一刻起禁止新的 authorize。
2. 用原destroy-step key调用`host.destroySecret`并验证closed receipt。只有`keyDestroyed:true`成立才可进入Admin delete；Host的physical `cleanup:"pending"|"complete"`保持Host事实，但不进入public terminal receipt。
3. 用原final-delete key调用ITEM-06 typed delete写minimal tombstone，取得durable `AdminDeleteReceipt`。public deleted receipt的`ref=tombstoneRef`，`receiptDigest=SHA256(UTF8("prologue-credential-delete-receipt-v1\0") + canonicalJson({previousRef,tombstoneRef,policy,referenceCountAtCommit,commandFingerprint,mutationReceiptRef,keyDestroyed:true,cleanup:"complete"}))`；key order如写，ref order为`kind,id,revision`。
4. public `cleanup:"complete"`只表示Credential logical cleanup：key destruction已证明且Admin tombstone已commit；它不声称SecureContent physical purge完成，也不依赖原Host receipt在restart后仍存在。
5. crash在Admin delete前：exact get见`deletion_pending`，只以原destroy/final-delete step继续。crash/response loss在Admin delete已commit后：exact get见same-owner tombstone，必须以原final-delete key重放Admin ledger，Host调用数为0，再由replayed `AdminDeleteReceipt`重建byte-equivalent public receipt。
6. destroy 或 final delete outcome unknown返回`RECONCILIATION_REQUIRED`。删除是单向过程：不能回到ready、重建key、换新identity、扩generic tombstone、增加第二receipt store、再次destroy已提交tombstone或猜测成功；different caller key不能借tombstone恢复原command。

### 4.8 稳定错误映射

| 条件 | Public error | 重试/恢复 |
|---|---|---|
| 输入、类型、范围或 closed validator 失败 | `CREDENTIAL_INVALID` | 修正输入；零 mutation |
| exact ref 不存在、cross-owner 或不可公开的 tombstone lookup | `CREDENTIAL_NOT_FOUND` | 不泄露存在性 |
| provisioning/rotation/deletion 等不可用 phase | `CREDENTIAL_UNAVAILABLE` | inspect/reconcile 后再决定 |
| expected revision / CAS 失败 | `CREDENTIAL_REVISION_CONFLICT` | 刷新 exact ref；旧 command 不自动重放 |
| 当前 phase 要求重新认证 | `REAUTH_REQUIRED` | replace 或 delete；零 authorize call |
| 同 idempotency key 对应不同输入 | `IDEMPOTENCY_CONFLICT` | 使用新的 caller command identity |
| Host 或 Admin irreversible step 结果未知 | `RECONCILIATION_REQUIRED` | 只用相同 step identity 对账 |

raw Host/Admin error、stack、secret、AAD、label 正文或内部 ref 不得进入 public error。

`domain/credential.ts` 是唯一 Credential error owner，必须 source-internal 导出 `createCredentialDomainError(code: CredentialErrorCode)`；factory、type与error policy均不从 public package entrypoint导出。exact `(retry,recovery)` 为：`CREDENTIAL_INVALID=(never,fix_input)`、`CREDENTIAL_NOT_FOUND=(never,refresh_ref)`、`CREDENTIAL_UNAVAILABLE=(same_operation,reconcile)`、`CREDENTIAL_REVISION_CONFLICT=(never,refresh_ref)`、`REAUTH_REQUIRED=(after_reauth,reauthenticate)`、`IDEMPOTENCY_CONFLICT=(never,fix_input)`、`RECONCILIATION_REQUIRED=(never,reconcile)`。返回错误不得含 `providerId/modelRef/operationRef/causeRef`；后续 adapter只能调用该 factory，不能复制策略或透传Host error。

### 4.9 禁止的替代实现

- 只有`admin-registration.ts`可type-import `AtomicStorePort`/`ClockPort`并import accepted ITEM-06 composition factories；domain/application不得直接访问raw Store。所有文件均不得import `SecureContentHostPort`、Tauri command或generic repository implementation。
- 不得使用 last-write-wins、对 stale revision 自动重试，或让 CAS loser 执行 Host write/destroy。
- 不得用内存 Map 保存 idempotency truth、active secret、pending command 或崩溃恢复状态。
- 不得在 Host write 证明前标记 ready；不得在不确定结果上自动补偿、删除或重放新 effect。
- 不得先 destroy 再写 `deletion_pending`，不得先 tombstone 再证明 key destruction，不得复活 tombstone。
- 不得增加 public secret read/export、secure-content ref、owner/principal、AAD/header/path、产品设置或 UI 字段。

## 5. Contract

### CTR-ITEM-03-002

- **Surface：** public `runtime.credentials` 提供 `create`、`replace`、`inspect`、`delete`；internal `createCredentialAdminRegistration({owner,store,clock})` 提供concrete CRUD/get/list composition，`createCredentialAdminService({ owner, admin, host })` 额外提供 `authorizeUse`；factory/ports/list不从 package entrypoint 导出。
- **输入 / 输出：** 输入stable closed `providerId`、exact credential ref、closed id/label、expected revision、唯一 `SecretIngress`、caller idempotency key、validated `sha256:<64 lowercase hex>` request digest；输出closed `CredentialSnapshot`（live含safe definition字段；deleted只含调用ref/state）、不含 secure-content ref 的closed `CredentialMutationReceipt`（create/replace exact `ready+receiptDigest`；delete exact `deleted+durable receiptDigest+keyDestroyed:true+cleanup:"complete"`）、opaque `CredentialUseReceipt`。
- **稳定错误：** `CREDENTIAL_INVALID`、`CREDENTIAL_NOT_FOUND`、`CREDENTIAL_UNAVAILABLE`、`CREDENTIAL_REVISION_CONFLICT`、`REAUTH_REQUIRED`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** scripted `CredentialHostPort`仅生成opaque synthetic refs/receipts；state-machine cases可用scripted Admin seam，但production oracle必须直接构造真实registration并跑CRUD/get/list/delete。消费方为 Settings/public facade、ModelCall、Credential→SecureContent Host adapter、WO-005-A 与 ITEM-30 compatibility adapter；Mock不保存plaintext或声称真实 Tauri/Keychain/AEAD 安全。
- **版本：** public Contract `1.0.0-rc.13`；credential record/filter/summary schema `1`；registrationVersion `1`；Credential Host port protocol `1`；SecureContent capability `secure-content@1`。

### 消费的 Contract

- `CTR-ITEM-02-002`：复用 `ExactRef` 与 internal `OwnerScope`，public command 不能传 owner。
- `CTR-ITEM-02-003`：registration只消费accepted `AtomicStorePort`与`ClockPort`，不建立第二store/clock。
- `CTR-ITEM-02-005`：复用 `SecretIngress` 和 one-way Host semantics；无 plaintext output。
- `CTR-ITEM-06-001`：typed create，revision 1 和幂等 receipt。
- `CTR-ITEM-06-002`：typed update，exact expected revision 和 immutable next snapshot。
- `CTR-ITEM-06-003`：typed delete/tombstone，单一 deleted truth。
- `CTR-ITEM-06-004`：owner-isolated exact get/query。

若实现需要改变以上任一 Contract、增加 public method、改变 internal phase 或把新文件变成生命周期 owner，停止编码并先更新本 WO 与 Item Contract/Behavior。

## 6. 行为与边界

| Behavior | 本任务必须证明的结果 |
|---|---|
| `BEH-ITEM-03-003` Credential deny | unavailable/reauth/deleted/missing 均在 Host authorize 前失败；错误不泄露 secret 或存在性 |
| `BEH-ITEM-03-006` Idempotency | same key + same input 重放且 effect count 不变；same key + different input 冲突且零新 effect；final delete已commit的restart replay只调用Admin ledger且Host calls=0 |
| `BEH-ITEM-03-009` Concurrency | replace/delete 同 revision 只有一个 CAS winner；已 dispatch token 保持冻结，新调用只见新 revision |
| `BEH-ITEM-03-011` Redaction | snapshot、receipt、error 和测试输出只含 stable code、credential ref、state、safe `receiptDigest`/删除安全事实；无 plaintext/private fingerprint/raw Host cause |

本 Action 没有 public cancel/timeout 参数。若 injected Host/Admin 以明确失败或 unknown outcome 表达 timeout/cancel，分别按 definite failure 或 `RECONCILIATION_REQUIRED` 处理，并始终在 `finally` zeroize working copy。

**唯一允许修改的文件**

- `packages/sdk/src/model/domain/credential.ts`
- `packages/sdk/src/model/ports/credential-host.ts`
- `packages/sdk/src/model/admin-registration.ts`
- `packages/sdk/src/model/application/credential-admin.ts`
- `packages/sdk/test/fixtures/item-03/credential-lifecycle-v1.json`
- `packages/sdk/test/item-03/credential-admin.test.ts`

**禁止顺带修改**

- `docs/`、package entrypoints、ITEM-02/06 的源码和测试、任何 Rust/Tauri/Keychain 文件。
- Provider/Model/Operation/Usage/Policy/Network 代码或其他 Item owner 的文件。
- lockfile、外部依赖、真实 credential、环境变量或仓库内临时 secret 文件。

## 7. 验收

### 固定 20 个测试场景

| Case | 场景 | 必须断言 |
|---|---|---|
| `CASE-01` | create happy path | Admin create → one Host write → final CAS；ready；working copy zeroized |
| `CASE-02` | create exact replay | 允许相同Host command invocation取得等价receipt；native ledger中的不可逆write effect count不增加 |
| `CASE-03` | same create key + different secret | `IDEMPOTENCY_CONFLICT`；零第二次 Host effect；无 plaintext fingerprint |
| `CASE-04` | create Host definite failure | 保留 provisioning/unavailable + safe failure；不返回 ready |
| `CASE-05` | create Host outcome unknown | `RECONCILIATION_REQUIRED`；同 step identity；不写第二份 secret |
| `CASE-06` | create final CAS outcome unknown | 不返回 ready、不猜测清理；通过 durable Admin fact 对账 |
| `CASE-07` | replace happy + cleanup | begin rotation → write new → switch → destroy old → complete cleanup，各一次 |
| `CASE-08` | cleanup pending | public ready；authorize 只用新 ref；old destroy 可幂等继续 |
| `CASE-09` | replace Host definite failure | exact CAS 恢复旧 ref/状态；新 ref 不生效 |
| `CASE-10` | replace Host outcome unknown | unavailable/reconciling；旧 ref 保留；不使用新 identity 重放 |
| `CASE-11` | replace switch CAS unknown | 保存可证明的 old/new facts；不猜 active ref或销毁任一 ref |
| `CASE-12` | replace 与 delete 同 revision 竞态 | 一个 CAS winner；loser Host effect count 为 0 |
| `CASE-13` | delete happy path | deletion_pending 先于 destroy；destroy 先于唯一 tombstone |
| `CASE-14` | delete destroy unknown | 保持 deletion_pending；不能 authorize、rollback 或返回 deleted |
| `CASE-15` | delete replay / tombstone replay | deletion_pending重放原destroy；tombstone只重放原Admin delete；logical complete receipt byte-equivalent；不能复活 |
| `CASE-16` | missing 与 cross-owner inspect | 完全相同的 `CREDENTIAL_NOT_FOUND` shape |
| `CASE-17` | non-usable phase authorize | provisioning/rotation/deletion/reauth 均零 Host authorize call |
| `CASE-18` | secret input/zeroization/redaction | invalid buffers 零 mutation；所有完成路径归零 working copy；caller bytes不变；输出无 secret |
| `CASE-19` | production registration CRUD/query | 真实`createCredentialAdminRegistration`用deterministic Store/Clock执行create/get/list/update/delete；provisioning create=`disabled`，ready update=`active`，rotation/deletion update=`disabled`且replay不重算projection；one shared ledger、same codec、no-active declaration、`enabled/revoke_on_next_use` exact；不是scripted aggregate |
| `CASE-20` | deleted union + final-delete restart replay | live inspect含safe definition字段；tombstone inspect仅`ref/state`；delete已commit/response loss后same key只重放Admin ledger、Host calls=0且digest相同；different key稳定拒绝 |

Fixture 必须分别固定每个 case 的 Admin/Host invocation顺序、不可逆effect count、revision、internal/public state、stable error/recovery 和 secret-output scan 结果；replay不能把“同一native command被调用”误算成“第二次secret write/destroy effect”。Fixture 可以包含明确标识的 synthetic input secret，但该值不得出现在 expected snapshot、receipt、error 或日志字段中。

### Definition of Done

- [ ] 四个 production 文件实现真实registration与本页唯一状态机；只有registration composition访问accepted Store/Admin factories，没有第二 owner、raw Store/Host bypass 或 public secret escape hatch。
- [ ] registration显式注入accepted WO-ITEM-06-002-A closed phase projection；create与双向update generic state、projection failure与prepared/terminal replay call count exact，public/application input无state override。
- [ ] SecretIngress 校验、copy 和 `finally` zeroization 覆盖成功、失败与 rejected Promise；caller bytes 不变。
- [ ] create/replace/delete 的顺序、step key、CAS、幂等和 unknown-outcome recovery 与第 4 节一致。
- [ ] 所有 Credential error只经`createCredentialDomainError`构造，exact `retry/recovery`成立且无optional refs/raw Host error。
- [ ] 20 个 fixture case 全部在 focused test 中逐个运行；无 skip，调用顺序和 effect count 精确；CASE-19直接调用production registration。
- [ ] public snapshot/receipt/error 和测试输出不含 secret、secure-content ref、AAD、raw cause 或跨 owner 信号。
- [ ] `credentialAdminConformanceFactory`、freeze/frozenUse与runner import均不存在；它们留给WO-005-A。
- [ ] diff 只包含六个允许文件；focused、strict与scoped三门通过；代码审查未发现 Contract/Behavior 漂移。

### 必跑命令

- **VAL-ITEM-03-022 focused**：`node node_modules/vitest/vitest.mjs run --no-cache --pool=forks --maxWorkers=1 packages/sdk/test/item-03/credential-admin.test.ts`（cwd 仓库根目录，timeout 180 秒，exit 0）
- **VAL-ITEM-03-022-A strict TypeScript**：`node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/model/domain/credential.ts packages/sdk/src/model/ports/credential-host.ts packages/sdk/src/model/admin-registration.ts packages/sdk/src/model/application/credential-admin.ts packages/sdk/test/item-03/credential-admin.test.ts`（timeout 180 秒，exit 0）
- **VAL-ITEM-03-022-B scoped whitespace**：`git diff --check -- packages/sdk/src/model/domain/credential.ts packages/sdk/src/model/ports/credential-host.ts packages/sdk/src/model/admin-registration.ts packages/sdk/src/model/application/credential-admin.ts packages/sdk/test/fixtures/item-03/credential-lifecycle-v1.json packages/sdk/test/item-03/credential-admin.test.ts`（timeout 60 秒，exit 0）

本 focused test 不能依赖尚未实现的 `WO-ITEM-03-006/007/008` 输出，也不能用真实 Keychain、网络或 Provider key 作为前置。

## 8. 失败与恢复

- 前置任务未完成、类型/方法与本页不一致或六个文件不足以正确实现时：零产品写入，报告具体 Contract 冲突。
- 编码或测试失败时：保留可检查的 scoped diff；不得删案例、放宽断言、修改需求或添加旁路来制造通过。
- Host/Admin 给出明确失败：按第 4 节的对应状态保留或恢复 durable fact。
- Host/Admin 结果未知：返回 `RECONCILIATION_REQUIRED`，读取当前 durable state，并且只允许相同 step identity 继续。
- 需要改变 public API、Port、状态机、安全/恢复语义或文件 owner：停止实现，先修订 Item Contract/Behavior 和本 WO。

## 9. 开工顺序

1. `WO-ITEM-06-002-A`两文件correction已完成focused/strict/scoped并accepted，本页现为`ready / ready`。
2. 无需再次设计；先实现domain/registration的closed types、codec/reducer/query/state-projection composition，再实现application lifecycle与20-case test；不得先写conformance factory或未来freeze seam。
3. `WO-ITEM-03-007`与本任务共享`admin-registration.ts`，两者不得并行写该文件；后执行者必须增量保留已accepted的另一registration。WO-005-A同样等待本任务accepted后再串行增量。
4. 三条direct gate全部exit 0且scoped diff无越界后才可申请accepted；不要运行aggregate ITEM-03全树门替代本页证据。
