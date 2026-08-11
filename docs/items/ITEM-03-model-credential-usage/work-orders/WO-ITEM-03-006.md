# WO-ITEM-03-006 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件和第 2 节列出的 accepted source；不得从相邻 Item、未来实现、聊天记录或文件名猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-006` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |

执行仍 blocked，因为 `WO-ITEM-03-005` 与 `WO-ITEM-02-008` 尚未同时 accepted；当前仓库也尚无 `crates/` 和 production Tauri Host source。不得创建本地 substitute、JS vault、临时 Rust command 或 mock 来解除 blocker。

## 1. 功能与目标

App 通过 `runtime.credentials` 创建、轮换、授权和删除 Provider credential 时，ITEM-03 可以把已冻结的 credential domain command安全地交给真实 Tauri Host 的 SecureContent 能力：JavaScript只得到 opaque secret ref、短期 use token、销毁状态与安全 receipt digest，永远没有 plaintext read/export、Host私有secret fingerprint或Keychain key。

本次只交付一个无状态 TypeScript adapter和它的 focused contract test：

- `CredentialHostPort.writeSecret` → accepted `SecureContentHostPort.write`；
- `CredentialHostPort.authorizeUse` → accepted `SecureContentHostPort.authorizeUse(purpose="provider_auth")`；
- `CredentialHostPort.destroySecret` → accepted `SecureContentHostPort.destroy`；
- exact credential AAD、safe domain receipt digests、stable error mapping、restart/replay passthrough与无安全过度声明。

真实 macOS Keychain、AES-256-GCM、DEK/KEK、SQLite durable idempotency/token/destroy ledger、native zeroize、Tauri command与ACL全部复用 ITEM-02 accepted implementation；本任务不新增或修改任何 Rust 文件。

## 2. 必要背景与系统边界

### Hard prerequisites

| 必须 accepted 的前置 | 本任务消费的唯一事实 |
|---|---|
| `WO-ITEM-03-005` | exact `CredentialHostPort`、`CredentialAdminService`、credential phase/ref、`SecretIngress` passthrough、上层working-copy zeroization、同step identity与unknown-outcome recovery |
| `WO-ITEM-02-008` | production `createTauriHost().secureContent`、15-command closed bridge/ACL、macOS Keychain+AEAD、SQLite secure ledger、native zeroize、真实Host error与recovery证据 |

`WO-ITEM-02-005` 是 `WO-ITEM-02-008` 的已完成直接前置，并唯一冻结 CTR-ITEM-02-005 `SecureContentHostPort`；本任务直接消费其 source contract，但执行授权以 `WO-ITEM-02-008 accepted` 的传递闭包为准。

### 执行者可读取的 accepted source

除本页外只允许读取下列最终 accepted source；缺文件、状态未 accepted、签名或digest漂移时零产品写入并报告 `contract_review_required`：

**WO-ITEM-03-005 outputs**

- `packages/sdk/src/model/domain/credential.ts`
- `packages/sdk/src/model/ports/credential-host.ts`
- `packages/sdk/src/model/application/credential-admin.ts`
- `packages/sdk/test/fixtures/item-03/credential-lifecycle-v1.json`
- `packages/sdk/test/item-03/credential-admin.test.ts`

**ITEM-02 SecureContent / Host accepted source（只读）**

- `packages/sdk/src/host/contract.ts`
- `packages/sdk/src/host/errors.ts`
- `packages/sdk/src/host/secure-content.ts`
- `packages/sdk/src/host/tauri/adapter.ts`
- `packages/sdk/src/host/tauri/bridge.ts`
- `packages/sdk/src/kernel/sha256.ts`
- `crates/Cargo.toml`
- `crates/Cargo.lock`
- `crates/prologue-host-contract/src/lib.rs`
- `crates/prologue-host-tauri/build.rs`
- `crates/prologue-host-tauri/permissions/default.toml`
- `crates/prologue-host-tauri/src/lib.rs`
- `crates/prologue-host-tauri/src/secure_content.rs`
- `crates/prologue-host-tauri/tests/plugin_contract.rs`
- `crates/prologue-host-tauri/tests/item_02_macos_keychain.rs`
- `crates/prologue-storage/src/secure_content.rs`

### 下游消费者

- `WO-ITEM-03-010` 在 ModelCall dispatch 前调用 `CredentialAdminService.authorizeUse` 并冻结 opaque use token。
- `WO-ITEM-03-019` 只公开安全 `CredentialApi`；本 adapter/factory、SecureContent ref和Host errors均不进入public export。
- ITEM-30与四个真实App只从public facade录入credential与观察状态；不能deep import本文件或Host Port。
- Tauri thin consumer只安装accepted `prologue_host_tauri::init()`并显式授予`prologue-host:default`；不复制command handler。

### 明确不做

- 不实现或修改 Rust、Tauri plugin、ACL、Keychain、AEAD、SQLite、SecureContent backend、token消费、network policy或Provider transport。
- 不增加 `credential_*` Tauri command/permission、Keychain service/account、Cargo member、Rust library export或第二Host state。
- 不直接调用`invoke`、不接受command name/raw envelope、不给App一个generic Host escape hatch。
- 不读、hash、base64、stringify、比较、缓存、持久化或记录secret；不返回Host private plaintext-input HMAC/fingerprint。
- 不复制 Credential create/replace/delete phase machine、Admin CAS/idempotency owner或ITEM-02 SecureContent state machine。
- 不把scripted SecureContent Port、MemoryHost、fixture、Vitest、Rust compile或synthetic KeyProvider称为真实Tauri/Keychain/AEAD证据。

## 3. 架构位置与调用链

```text
App
→ runtime.credentials public facade
→ CredentialAdminService / ITEM-06 phase + CAS owner
→ accepted CredentialHostPort
→ createCredentialHostTauriAdapter（本任务唯一production文件）
→ accepted SecureContentHostPort
→ ITEM-02 Tauri adapter + closed bridge
→ Tauri v2 `prologue-host:default` ACL
→ exact secure_write_v1 | secure_authorize_use_v1 | secure_destroy_v1 handler
→ Rust HostState / prologue-storage secure-content service
→ macOS Keychain KEK + per-record DEK / AES-256-GCM + SQLite ledger
→ closed SecureContent receipt / stable Host error
→ credential adapter safe projection/error mapping
→ CredentialAdminService final CAS/tombstone
→ Credential snapshot/mutation/use receipt
```

| 顺序 | 组件 / owner | 输入 → 输出 | 线性化与安全边界 |
|---:|---|---|---|
| 1 | Credential domain/application（accepted WO-005） | validated credential command + Runtime-derived owner → exact Host port command | Credential phase、CAS、step key与working-copy `finally` zeroization唯一owner |
| 2 | `credential-host-tauri.ts`（ITEM-03） | credential ref/secure ref/one-way secret/request digest/key → exact AAD + one SecureContent Port call + safe receipt/error | 无状态映射；不缓存、不retry、不直接IPC |
| 3 | ITEM-02 TS SecureContent boundary | closed command → copied transport + Host call → validated opaque receipt | transport copy在settle前`finally`归零；private input fingerprint不返回JS |
| 4 | ITEM-02 Tauri bridge/ACL | typed Port call → exact `secure_*_v1` envelope | App必须显式授予default ACL；缺权限不fallback |
| 5 | ITEM-02 Rust handler | closed decode → typed service → closed success/error | handler只decode/call/encode，不拥有第二state |
| 6 | ITEM-02 prologue-storage/Keychain | owner/AAD/secret/key/ref → durable encrypted record/token/destroy fact | private HMAC/idempotency、AEAD、key-first destroy与native zeroize唯一owner |
| 7 | Adapter projection | accepted safe Host fields → domain opaque fields + domain receipt digest | raw Host cause/AAD/secret/token payload不穿透 |

当production Host处于created/handshaking/sampling_clock/quarantined，或manifest未advertise`secure-content@1`完整三command，adapter只能得到accepted Host stable failure并按第4节映射；不能绕开生命周期直接调用bridge。

## 4. 技术逻辑

### 4.1 文件职责与source surface

| 文件 | 唯一职责 |
|---|---|
| `packages/sdk/src/model/adapters/credential-host-tauri.ts` | source-internal factory、closed input/output验证、exact AAD/digest、三方法映射与stable ModelDomainError重建 |
| `packages/sdk/test/item-03/credential-host.test.ts` | scripted SecureContent Port验证15个mapping/race/redaction案例；静态拒绝direct invoke/Rust owner/secret操作；不冒充真实Host证据 |

production file只source-export：

```ts
export declare function createCredentialHostTauriAdapter(input: Readonly<{
  secureContent: SecureContentHostPort;
}>): CredentialHostPort;
```

factory input必须是closed exact plain object。构造时分别读取、capture并bind accepted `secureContent.write/authorizeUse/destroy` exact一次；任一不是own data function即`CREDENTIAL_INVALID`。之后修改、替换或删除source方法不能改变adapter。返回object own enumerable methods exact为`writeSecret|authorizeUse|destroySecret`并freeze；无index signature、generic dispatch、read/export/debug/test control。factory与adapter不得从任何package entrypoint导出。

### 4.2 输入与AAD

adapter把每个输入当hostile boundary重新做closed validation，不依赖TypeScript type或上层已经验证：

- `owner`：exact `{appId,ownerSubjectId}` frozen copy；`appId`与`ownerSubjectId`必须通过accepted `deriveOwnerNamespaceDigest` validator，只能来自Runtime injection，派生digest不进入本adapter output/state。
- credential ref：复用accepted WO-005 exact validator并复制为`{kind:"credential",id,revision}`；secure-content ref exact为`{kind:"secure-content",id,revision}`，其中id匹配`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`、revision是`1..2147483647` integer且不是negative zero；两种kind不能交换。
- `requestDigest` / receipt digest：exact lowercase `sha256:<64 hex>`。
- idempotency key与returned use-token ref：exact `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`（ASCII `1..256` bytes）。
- `secret`：只接受own enumerable exact `{plaintext}`，plaintext的prototype exact `Uint8Array.prototype`、own `byteLength/length/buffer`均不存在、fixed non-shared `ArrayBuffer` backing、attached且长度`1..65536`；adapter只能读取这些descriptor/length facts，不得读取任何byte或创建额外copy。
- Host expiry：nonnegative safe integer；write digest exact lowercase SHA-256；destroy result的returned idempotency key必须与input code-unit exact相等。
- missing/extra/symbol/inherited/accessor/class/coerced/trimmed/explicit undefined一律在SecureContent call前`CREDENTIAL_INVALID`。

`writeSecret`唯一AAD exact为：

```text
prologue-credential-aad-v1:{"kind":"credential","id":<JSON credentialRef.id>,"revision":<decimal credentialRef.revision>}
```

prefix、key order、JSON string escaping与无空白exact；不含owner、label、provider、secret、time或random。owner不重复进入AAD string，因为CTR-ITEM-02-005在AEAD AAD中另绑定owner namespace、secure-content ref/revision与此domain AAD。caller无AAD/header输入。

### 4.3 三方法exact mapping

| Credential方法 | 唯一SecureContent调用 | 成功输出 |
|---|---|---|
| `writeSecret` | `write({owner,aad,secret,idempotencyKey})` | `{secureContentRef: result.ref, receiptDigest: credentialWriteDigest}` |
| `authorizeUse` | `authorizeUse({owner,ref:secureContentRef,purpose:"provider_auth",requestDigest})` | `{credentialUseTokenRef: result.useTokenRef, expiresAtMs: result.expiresAtMs, receiptDigest: credentialAuthorizeDigest}` |
| `destroySecret` | `destroy({owner,ref:secureContentRef,expectedRevision:secureContentRef.revision,idempotencyKey})` | `{keyDestroyed:true, cleanup:result.cleanup, receiptDigest: credentialDestroyDigest}` |

每次成功必须重新验证accepted result的closed exact keys与对应字段：write验证revision `1`的新ref/digest，authorize验证opaque token/expiry，destroy验证same-id `N+1` ref、`keyDestroyed/cleanup`与returned idempotency key binding；malformed success不能投影partial success。

adapter必须在调用accepted Port前复制/freeze所有safe metadata与ref；`secret`/`secret.plaintext`是唯一保持原identity并同步传入`secureContent.write`的值。每个success都建立新deep-frozen closed result，不alias Host receipt/ref；不得在第一次Port invocation前`await`，不得在settle后重新读取caller input或source Port method。

domain digests统一使用accepted `sha256Digest(UTF8(domain + canonicalJson))`，canonical JSON无空白且exact ref字段顺序为`kind,id,revision`：

```text
credentialWriteDigest = SHA256(
  UTF8("prologue-credential-host-write-receipt-v1\0" +
    canonicalJson({credentialRef,secureContentRef,secureContentReceiptDigest})))

credentialAuthorizeDigest = SHA256(
  UTF8("prologue-credential-host-authorize-receipt-v1\0" +
    canonicalJson({credentialRef,credentialUseTokenRef,expiresAtMs,requestDigest})))

credentialDestroyDigest = SHA256(
  UTF8("prologue-credential-host-destroy-receipt-v1\0" +
    canonicalJson({credentialRef,secureContentRef,destroyedSecureContentRef,
                   keyDestroyed,cleanup,idempotencyKey})))
```

object key order exact按上文书写；使用UTF-16 code-unit deterministic primitive，但不得使用`localeCompare`、generic object enumeration、platform newline或serialize unvalidated object。`secureContentReceiptDigest`是accepted write receipt的safe digest；`destroyedSecureContentRef`必须是same id / revision `N+1`的Host receipt ref。三种domain digest都不是secret fingerprint、AEAD proof或可用于比较两个secret的值。

实现不得把上述`canonicalJson`解释成generic serializer。先用`refJson(ref) = "{\"kind\":" + JSON.stringify(ref.kind) + ",\"id\":" + JSON.stringify(ref.id) + ",\"revision\":" + String(ref.revision) + "}"`，再按以下literal顺序拼接；所有string value都用built-in `JSON.stringify`做well-formed JSON escaping，所有number都已先验证为nonnegative safe integer且用`String(number)`，不得插入空白：

```text
writeJson =
  "{\"credentialRef\":" + refJson(credentialRef) +
  ",\"secureContentRef\":" + refJson(result.ref) +
  ",\"secureContentReceiptDigest\":" + JSON.stringify(result.digest) + "}"

authorizeJson =
  "{\"credentialRef\":" + refJson(credentialRef) +
  ",\"credentialUseTokenRef\":" + JSON.stringify(result.useTokenRef) +
  ",\"expiresAtMs\":" + String(result.expiresAtMs) +
  ",\"requestDigest\":" + JSON.stringify(requestDigest) + "}"

destroyJson =
  "{\"credentialRef\":" + refJson(credentialRef) +
  ",\"secureContentRef\":" + refJson(secureContentRef) +
  ",\"destroyedSecureContentRef\":" + refJson(result.ref) +
  ",\"keyDestroyed\":true" +
  ",\"cleanup\":" + JSON.stringify(result.cleanup) +
  ",\"idempotencyKey\":" + JSON.stringify(idempotencyKey) + "}"
```

最终只允许对这些safe receipt preimage调用accepted `sha256Digest(new TextEncoder().encode(domain + json))`；`TextEncoder`不得接收AAD或secret，digest input/output临时bytes不作为security evidence。

### 4.4 Host错误映射

adapter只识别accepted `createRuntimeHostError` shape（`Error.prototype`、frozen、own `name="RuntimeHostError"`、`stack=undefined`、enumerable closed `code/retry/recovery`与可选safe context）并调用WO-005 accepted唯一 `createCredentialDomainError` 重新构造`ModelDomainError`；不得按message/stack/string匹配，不得复制error factory/policy，也不得把原Error object、message、stack、safeRef、causeRef、currentRevision或raw cause透传。其他 rejection 即使有同名`code`字段也按foreign error处理；返回错误不得含`providerId/modelRef/operationRef/causeRef`。

| Host code | write | authorize | destroy | effect / recovery |
|---|---|---|---|---|
| `RUNTIME_OPTIONS_INVALID` | `CREDENTIAL_INVALID` | `CREDENTIAL_INVALID` | `CREDENTIAL_INVALID` | adapter/contract input bug；零新Host effect |
| `HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`RUNTIME_NOT_READY`、`SECURE_CONTENT_UNAVAILABLE`、`CLOCK_UNSAFE` | `CREDENTIAL_UNAVAILABLE` | `CREDENTIAL_UNAVAILABLE` | `CREDENTIAL_UNAVAILABLE` | fail closed；重开/升级Host；无fallback |
| `KEY_NOT_FOUND`、`AAD_MISMATCH` | `RECONCILIATION_REQUIRED` | `REAUTH_REQUIRED` | `RECONCILIATION_REQUIRED` | authorize要求replace/delete；mutation不猜old/new |
| `IDEMPOTENCY_CONFLICT` | `IDEMPOTENCY_CONFLICT` | `IDEMPOTENCY_CONFLICT` | `IDEMPOTENCY_CONFLICT` | caller必须换新command identity；零第二effect |
| `PURGE_UNCERTAIN`、`HOST_TRANSPORT_UNAVAILABLE`、`HOST_RESPONSE_INVALID` | `RECONCILIATION_REQUIRED` | `RECONCILIATION_REQUIRED` | `RECONCILIATION_REQUIRED` | 只按same step读取durable fact；不自动重放 |
| unknown / foreign rejection | `RECONCILIATION_REQUIRED` | `RECONCILIATION_REQUIRED` | `RECONCILIATION_REQUIRED` | contract violation；raw value全部丢弃 |

`CREDENTIAL_UNAVAILABLE`只表示当前Host能力不能安全执行，不表示secret不存在；`REAUTH_REQUIRED`只用于已知credential ref的authorize path，不用它泄漏cross-owner SecureContent存在性。

exact domain error policy由WO-005 factory唯一拥有，adapter只选择code：`CREDENTIAL_INVALID=(never,fix_input)`、`CREDENTIAL_UNAVAILABLE=(same_operation,reconcile)`、`REAUTH_REQUIRED=(after_reauth,reauthenticate)`、`IDEMPOTENCY_CONFLICT=(never,fix_input)`、`RECONCILIATION_REQUIRED=(never,reconcile)`。

### 4.5 幂等、并发、取消、超时、崩溃与恢复

- adapter自身无Map、cache、mutex、queue、revision或idempotency ledger。Credential CAS并发归WO-005/ITEM-06；secret write/destroy幂等与token state归ITEM-02 native ledger。
- same key/same native-ledger input identity可以再次调用相同native command并返回original receipt；**method invocation count可增加，但不可逆native write/destroy effect count必须保持1**。same key/different secret只由Host private HMAC判定并返回conflict；JS不能先比较。
- CAS loser在WO-005中不会调用本adapter。若两个合法winner不可能地并发到达，adapter仍只逐call delegate，不能用last-write-wins或本地queue掩盖上游bug。
- `CredentialHostPort`没有`AbortSignal`、timeout或timer。adapter不创建timer、不主动cancel、不让pending Promise伪终态；accepted Host reject后按上表分类。调用settle前不自动发第二command；若dependency Promise永不settle，本adapter不能强制终止调用或证明上游/downstream plaintext copy已经zeroize。
- write/destroy transport失联或malformed response可能发生在native commit前后，统一reconcile；上层只能使用同credential/mutation/step idempotency identity检查/重放Host ledger，不能生成新secret、销毁不确定ref或标记ready/deleted。
- authorize失联可能已经mint短期token但JS没有拿到token；同样不自动重新authorize。old Tauri adapter/runtime restart或quarantine后旧token不可恢复/延长；上层在新Runtime和最新credential phase下显式重新authorize。
- destroy `cleanup=pending`已经key-first不可读；adapter原样返回pending，不能poll、改写历史receipt或重建key。最终metadata tombstone仍由WO-005/ITEM-06提交。

### 4.6 Secret与安全证据

这条链有三个已分离的zeroization owner：

1. WO-005对caller secret建立application working copy，并在Host Promise success/error或injected cancellation rejection settle后`finally`归零；caller原buffer不变。
2. CTR-ITEM-02-005 SecureContent JS boundary建立transport copy并在backend settle前`finally`归零；本adapter不建立第四份copy。
3. WO-ITEM-02-008 Rust Host对IPC/native plaintext、DEK、unwrapped KEK与cryptographic work buffers使用native zeroize guard；真实证据来自VAL-ITEM-02-029。

本任务test只证明adapter没有byte read/copy/hash/base64/cache/log/readable output，并验证上游secret sentinel不出现在adapter result/error/source-captured state。它不能证明操作系统内存、Tauri IPC或Keychain安全；真实结论必须同时引用accepted/re-run ITEM-02 Rust与macOS gate。

上述zeroization结论只覆盖Promise已经settle的路径；本Port无主动取消/超时合同，永不settledependency的buffer lifetime不由WO-006保证，也不得在DoD或安全说明中声称已擦除。

### 4.7 禁止替代实现

- 不得新增/修改`crates/**`、`permissions/**`、`build.rs`、`host/tauri/**`、`host/secure-content.ts`或任何前置source。
- 不得新增`credential.rs`、`item_03_credential_host.rs`、credential command、App command handler、wildcard/core invoke alias或ACL permission。
- 不得import Tauri `invoke`，调用bridge internal method，或从adapter读取Host manifest/Keychain/SQLite。
- 不得自行AES/WebCrypto/Keychain、把hash当ciphertext、用JS Map/IndexedDB/localStorage/env/path保存secret/idempotency/token。
- 不得对plaintext调用indexing/iteration/SHA/TextDecoder/TextEncoder/base64/JSON/string conversion/equality；不得生成或暴露private input fingerprint。
- 不得将Host error按message/stack/string匹配；不得把unknown outcome降级为definite failure后自动retry。
- 不得复制Credential phase machine、修改Admin record、直接tombstone或消费use token。
- 不得把Mock、MemoryHost、fixture、compile或candidate test标记为`securityEvidence=tauri|keychain|aead`。

## 5. Contract

### CTR-ITEM-03-002

- **Surface：** source-internal `createCredentialHostTauriAdapter({secureContent}) → CredentialHostPort`；不进入public export。
- **输入 / 输出：** Runtime-derived owner、exact credential/secure-content refs、accepted `SecretIngress`、validated request digest与caller-derived step idempotency key，经accepted `SecureContentHostPort`映射为opaque `secureContentRef`、opaque `credentialUseTokenRef`、Host expiry、`keyDestroyed/cleanup`与domain-separated `receiptDigest`；没有plaintext、private Host fingerprint、AAD、raw Host ref之外的实现细节。
- **稳定错误：** `CREDENTIAL_INVALID`、`CREDENTIAL_UNAVAILABLE`、`REAUTH_REQUIRED`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`；exact Host→domain mapping见4.4。
- **Mock / 消费方：** scripted SecureContent Port运行同mapping/state-independent tests，只证明parity；真实security evidence来自WO-ITEM-02-008；直接消费者为`CredentialAdminService`，间接消费者为ModelCall/public Credential facade/ITEM-30。
- **版本：** ITEM-03 Contract `1.0.0-rc.10`、Credential Host protocol `1`、CTR-ITEM-02-005 capability `secure-content@1`；AAD prefix、digest domain/key order、error map或command/owner变化需contract review。

### 消费：CTR-ITEM-02-005

- **Input / output：** `write/authorizeUse/destroy` one-way secret合同；只返回opaque/safe Host fields，private plaintext-input HMAC不返回。
- **Stable Host error：** `SECURE_CONTENT_UNAVAILABLE`、`AAD_MISMATCH`、`KEY_NOT_FOUND`、`PURGE_UNCERTAIN`、`IDEMPOTENCY_CONFLICT`及accepted transport/response/lifecycle errors。
- **Version：** `secure-content@1`；cipher format独立版本。

### Tauri command / ACL / Rust ownership

唯一accepted invoke IDs：

- `plugin:prologue-host|secure_write_v1`
- `plugin:prologue-host|secure_authorize_use_v1`
- `plugin:prologue-host|secure_destroy_v1`

它们已包含在ITEM-02 exact 15-command `prologue-host:default`中；本任务不改变command count、permission set、plugin name或Rust public `prologue_host_tauri::init()` only surface。consumer缺ACL时调用必须在native secret effect前失败，不得改走App自建command或JS fallback。

accepted production安全存储策略也不由本任务配置：ITEM-02固定macOS Keychain service `com.prologue.host.v1`及accounts `owner-subject|attestation-key|secure-kek`；credential secret本身不是一条Keychain password/account，而是每record CSPRNG 32-byte DEK + fresh AES-256-GCM nonce加密后存SQLite，DEK再由`secure-kek`包装。WO-006不得读取/构造这些service/account/path、增加credential-specific Keychain entry，或把SQLite ciphertext/receipt digest当secret；真实test仍只使用隔离`com.prologue.test.item02.` prefix并清理验证。

## 6. 行为与边界

| Behavior | 本任务必须证明的可观察结果 |
|---|---|
| `BEH-ITEM-03-003` | unavailable/ACL/clock/reauth在安全边界失败；无JS fallback、无secret/存在性泄漏 |
| `BEH-ITEM-03-006` | same-key replay原receipt且native effect不增加；different-secret由Host conflict；adapter不比较secret |
| `BEH-ITEM-03-009` | adapter无本地state；上游CAS winner唯一；old use token不被新secret/ref替换 |
| `BEH-ITEM-03-011` | output/error/source state无secret、private HMAC、AAD、raw cause、path、Keychain或command payload |
| `BEH-ITEM-03-012` | scripted Port与production Port使用同AAD/digest/error mapping；Mock不声称真实Host安全 |
| `BEH-ITEM-03-026` | exact三command passthrough、opaque token/ref、key-first cleanup、unknown/restart recovery和安全证据边界全部成立 |

**唯一允许修改**

- `packages/sdk/src/model/adapters/credential-host-tauri.ts` (`create_or_modify`)
- `packages/sdk/test/item-03/credential-host.test.ts` (`create_or_modify`)

**禁止修改**

- `docs/**`、package entrypoints/API Report、lockfiles、fixtures、accepted predecessor source/tests。
- `crates/**`、`packages/sdk/src/host/**`、ITEM-06、Provider/Model/Operation/Usage/Policy/Network代码。
- 任何额外production/test/fixture/helper文件、artifact/evidence/manifest或仓库内secret临时文件。

## 7. 验收

### Focused TypeScript 15-case matrix

所有返回/抛出的object都断言exact own keys、deep freeze与无alias；所有error case除code外还必须断言第4.4节exact `retry/recovery`且`providerId/modelRef/operationRef/causeRef`均不存在。

| Case | 触发 | 必须断言 |
|---|---|---|
| `CASE-01` | factory收到合法scripted SecureContent Port | capture/bind三方法exact一次；返回frozen三方法adapter |
| `CASE-02` | factory/input有extra/missing/accessor/class/wrong ref/digest/key | `CREDENTIAL_INVALID`；SecureContent invocation/effect均0 |
| `CASE-03` | write happy | exact AAD、owner/secret/key identity、一调用；opaque ref与write digest exact |
| `CASE-04` | caller在调用后修改source method或input metadata | captured method与copied safe metadata不变；无alias drift |
| `CASE-05` | same key/same secret native replay | second invocation允许；返回byte-equivalent receipt；irreversible write effect仍1 |
| `CASE-06` | same key/different secret | Host `IDEMPOTENCY_CONFLICT`原样安全映射；无第二secret ref/effect；JS无fingerprint |
| `CASE-07` | authorize happy | purpose fixed provider_auth；opaque token/expiry/authorize digest exact；无token cache/consume |
| `CASE-08` | KEY_NOT_FOUND或AAD_MISMATCH authorize | `REAUTH_REQUIRED`；不回显ref存在性、AAD或Host cause |
| `CASE-09` | destroy happy complete | expectedRevision exact input ref；N+1 Host ref验证；keyDestroyed/complete/digest exact |
| `CASE-10` | destroy cleanup pending / replay | pending不升级；same native command可重放；destroy effect仍1 |
| `CASE-11` | capability/command/clock/not-ready unavailable | `CREDENTIAL_UNAVAILABLE`；无direct invoke、fallback或安全能力声明 |
| `CASE-12` | transport reject、malformed success、purge uncertain或foreign error | `RECONCILIATION_REQUIRED`；raw error消失；adapter不自动发第二command |
| `CASE-13` | SecureContent response ref/token/expiry/digest/idempotency binding drift | partial output为0；`RECONCILIATION_REQUIRED` |
| `CASE-14` | secret sentinel贯穿success/typed failure/raw rejection | adapter不读取/复制/hash/base64/cache/log；result/error/source-captured state零sentinel命中 |
| `CASE-15` | static owner scan | 两文件无`invoke`、Tauri command string（断言列表除外）、Rust/Keychain/AEAD/Map/vault/read/export、private input fingerprint或public export修改 |

### 必跑命令

所有命令`cwd=/Users/yijunwang/code/prologue`，timeout与expected exit如下；不得生成artifact/evidence目录。

1. **VAL-ITEM-03-023**

   `corepack pnpm exec vitest run packages/sdk/test/item-03/credential-host.test.ts`

   timeout `180s`，exit `0`。只证明本Action映射、digest、error、replay/redaction与无第二owner。

2. **复跑 accepted VAL-ITEM-02-008**

   `corepack pnpm exec vitest run packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts`

   timeout `180s`，exit `0`。证明exact 15-command bridge/ACL/lifecycle mapping；不能替代真实Keychain。

3. **复跑 accepted VAL-ITEM-02-003**

   `cargo test --locked --manifest-path crates/Cargo.toml --workspace --all-targets -- --test-threads=1`

   timeout `900s`，exit `0`。证明Rust protocol/ACL/SQLite与synthetic KeyProvider secure-content；不能替代真实macOS Keychain。

4. **复跑 accepted VAL-ITEM-02-029：真实macOS Host gate**

   `env PROLOGUE_RUN_REAL_HOST_SMOKE=1 cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_02_macos_keychain -- --ignored --exact item_02_macos_keychain_roundtrip --test-threads=1`

   timeout `300s`，exit `0`。这是Keychain owner/KEK、CSPRNG DEK、AEAD write→authorize single-use→key-first destroy→cleanup、native zeroize与测试prefix清理的唯一真实Rust证据；skip、未设置env、synthetic backend或compile-only不算通过。测试必须继续只用accepted `com.prologue.test.item02.` prefix并在退出前逐record验证清理。

`VAL-ITEM-03-002` 是后续credential+model aggregate gate，依赖WO-007/008，不能作为本任务focused完成门或用来掩盖VAL-023失败。

### Definition of Done

- [ ] 只有两个allowlist文件发生变化；无Rust、ACL、Host、fixture、public export、lockfile或其他Item diff。
- [ ] factory/三方法、AAD、safe digests与Host error mapping完全符合第4～5节，输入输出closed/frozen/tamper-resistant。
- [ ] adapter没有第二Credential/SecureContent state、direct invoke、retry/timer/queue、JS vault或secret byte操作。
- [ ] same-key native replay不增加不可逆write/destroy effect；different-secret只由Host private ledger判定，private fingerprint不返回JS。
- [ ] opaque ref/token、expiry、key-first pending/complete、unknown/restart行为与accepted Host一致；raw cause和secret零输出。
- [ ] 15个TypeScript cases、Tauri adapter/ACL gate、Rust workspace gate与真实macOS Keychain gate全部exit 0；Mock/fixture证据没有被过度声明。
- [ ] 实现者只报告改动文件、四条命令结果和未决问题；不创建artifact/evidence/manifest。

## 8. 失败与恢复

- 前置未accepted、accepted source缺失/漂移、当前无`crates/`或真实Host gate不可运行：保持execution blocked，零产品写入；不得用临时crate/mock解除。
- TypeScript实现/test失败：只保留两个allowlist文件的可审查diff，不删case、不改前置/需求/contract、不增加helper绕过。
- 任一Rust/Tauri/Keychain gate失败：本任务不能accepted；不得修改ITEM-02 source来顺手修复，单独交回ITEM-02 owner。
- write/destroy outcome unknown：返回reconcile并保留上层durable phase；只允许same step identity在上层显式恢复，不自动重放或补偿。
- key已证明destroyed：不可rollback/复活；cleanup只能由ITEM-02向complete前进。adapter/source回滚不能恢复secret。
- 若实现需要新command/permission、不同Keychain策略、secret fingerprint输出、public API、Port/state/error/owner变化：立即停止，先修订ITEM-02/03 Contract与受影响WO，不能由执行者裁决。

## 9. 开工顺序

1. 确认本页`设计状态=ready`，并等待`WO-ITEM-03-005`、`WO-ITEM-02-008`同时accepted后再把执行状态改为`ready`。
2. 只读取第2节accepted source并核对exact signatures、Rust package/command/ACL与四条validation均存在；不满足则零写入。
3. 先实现factory/input fence与三方法pure mapping，再实现digest/error/recovery；不触碰Host/Rust。
4. 写15-case focused test，先运行VAL-023，再复跑VAL-ITEM-02-008/003/029。
5. 检查exact两文件diff与secret/owner/direct-invoke scan，提交代码审查；未通过四gate不得标accepted。
