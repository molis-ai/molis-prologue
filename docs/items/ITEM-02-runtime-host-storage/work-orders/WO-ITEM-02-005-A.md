# WO-ITEM-02-005-A — Host 内生 Session key scope

> 这是本 Work Order 的唯一开工入口。只做 ITEM-02 additive source amendment，不得把 Session、Tauri Rust 或 MemoryHost 实现混入本任务。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-005-A` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 唯一 owner | ITEM-02 Runtime Host Storage |
| Contract / Behavior | `CTR-ITEM-02-005`；`BEH-ITEM-02-005/007/011/012/017` |
| 已完成前置 | `WO-ITEM-02-001`、`WO-ITEM-02-002`、`WO-ITEM-02-005` 均 `done` |
| 解锁消费者 | `WO-ITEM-04-002`；后续 `WO-ITEM-02-008/009` 必须消费本 Contract |
| 冻结设计版本 | ITEM-02 plan `1.0.0-rc.17`；contract `1.0.0-rc.19`；behavior `1.0.0-rc.14` |
| Work Order 设计版本 | `secure-key-scope-rc.2`；只修正 provision AAD 与 write、provision idempotency key 与 write/destroy 共用的 validator 语义 |

## 1. 功能与目标

Encrypted Session 需要一个可销毁、owner-bound、AAD-bound 的 Host key scope，但 Session 的 public input 没有 secret，也绝不能为了创建 Session 而让 JS 生成、读取或持有 key bytes。当前 accepted SecureContent 只有 `write({ secret: { plaintext } })`，只能接收 caller 已拥有的正文；把常量、Session ID、Clock、`Math.random()`、Web Crypto 生成值或 hash 当 key 都不能证明 Host 密钥边界。

本任务以最小 additive source Contract 增加：

```ts
provisionKeyScope({ owner, aad, purpose: "session", idempotencyKey })
  -> { ref, digest }
```

Host 内部用 CSPRNG 生成 key material，建立与现有 SecureContent `write` 相同 owner、AAD、durable idempotency、opaque ref、token registry 和 destroy truth 下的 `key_scope` record；JS 永远只看到 opaque `ref` 与安全 `digest`。这样 ITEM-04 Session application service 可以创建 encrypted Session，并在 purge 时使用现有 `destroy`，而不成为第二个 key owner。

## 2. 必要背景与系统边界

执行前必须逐个验证下列 accepted source 的 SHA-256。任一漂移都以 `precondition_failed`、零写入停止，先由 source owner 评审；不得用相近声明或当前实现猜语义。

| Source | Accepted SHA-256 | 本任务消费的事实 |
|---|---|---|
| `packages/sdk/src/host/contract.ts` | `6fbb57cc64b0d396b3afc4199ce5fa56f0e9cfb69f64cad923c772fb284384fa` | `OwnerScope`、`ExactRef`、`SecureContentHostPort`、backend-neutral Port shape |
| `packages/sdk/src/host/manifest.ts` | `35037d7e6f9ede9074b73024d2ed5d659630574ec94e40aa512dbb7d09bb5ba3` | protocol `1.0` known capability-command registry |
| `packages/sdk/src/host/secure-content.ts` | `033b325141160ff71355ec1c84bf41e4ca30798a78feec64b2aa57edd7166e54` | 唯一 JS SecureContent boundary、accepted `isValidAad` / `isValidIdentifier` semantics、safe response parsing |
| `packages/sdk/src/host/errors.ts` | `694134e7899540c87dfc6078e45b4a3bfbd514171beaa3a57801886265825d83` | stable `RuntimeHostError` code/context factory |
| `packages/sdk/src/kernel/identity.ts` | `813462ee1978f1af5e4ee858f40644e539cbec0a195ea5f855a5d02fd29834fc` | copied/frozen `OwnerScope` 与 namespace authority |
| `packages/sdk/test/fixtures/item-02/secure-content-v1.json` | `c538f0c6e72a7f468640a5c8a6c27d385bb16aea808ed844528f5a40f9ed5994` | accepted `write/authorizeUse/destroy` oracle；不得原地改 |
| `packages/sdk/test/item-02/secure-content.contract.test.ts` | `0e94e8f306a4c8e7b36cb6331d7ebef8fa3b25c5f64c19d611ea00790780db1a` | 现有三方法 boundary regression |
| `packages/sdk/test/item-02/handshake.test.ts` | `d2301dc1d18183d640fd530e86adcdcd669123be05356bc5b1244dfed6e0a0fa` | known command map 与 manifest digest regression |

本任务不是：

- Session repository、Session 状态机或 purge workflow；这些只归 ITEM-04。
- Tauri Rust backend、plugin registration、Keychain、SQLite schema 或 ACL 的实现；这些仍只归 `WO-ITEM-02-008`。
- MemoryHost/FaultHost 的实现；这些仍只归 `WO-ITEM-02-009/010`。
- secret import/export/read/decrypt、caller-supplied key、generic key generation、arbitrary purpose、raw backend/token/command export。
- 更改 protocol version、capability ID、public package export、API report、package manifest、lockfile或任何 product code。

## 3. 架构位置与调用链

### 3.1 source amendment 调用链

```text
ITEM-04 SessionApplicationService（未来消费者；只持 owner + aad + idempotency key）
→ accepted SecureContentHostPort.provisionKeyScope(input)
→ createSecureContentBoundary 的 closed input / output / error validator
→ SecureContentBackend.provisionKeyScope(owner digest + closed request)
→ Host durable idempotency ledger
→ Host CSPRNG 生成 32-byte key material
→ Host wrapped-key/token record + active destroy truth
→ boundary 返回 copied/frozen { ref, digest }
```

### 3.2 后续真实/Mock owner（本 WO 只冻结，不写它们）

- `WO-ITEM-02-008` 是唯一真实 Tauri owner：注册 `plugin:prologue-host|secure_provision_key_scope_v1`，在 Rust backend 内生成 key，持久化 idempotency/token/destroy truth，并让 ACL 只授予 `secure_content` capability 的 exact command。
- `WO-ITEM-02-009` 是唯一 MemoryHost owner：实现相同 Port/ledger/owner/AAD/destroy 状态机，但必须把 `securityEvidence` 声明为 `none`，不得生成或声称真实 key material/Keychain/AEAD 保证。
- ITEM-04 只保存返回的 opaque `ExactRef<"secure-content">`；不得调用 raw Tauri command/backend，也不得重写 idempotency、key registry 或 destroy truth。

同一 secure-content resource 的唯一写 owner 始终是 Host。JS boundary 只验证、复制、zeroize caller-owned `write` ingress，并转发；新增 provision 路径没有 secret ingress 或 secret egress。

## 4. 技术逻辑

### 4.1 `host/contract.ts`

现有类型不得改名或放宽。只给 `SecureContentHostPort` 增加以下一个 required method，方法顺序固定为 `provisionKeyScope`、`write`、`authorizeUse`、`destroy`：

```ts
export interface SecureContentHostPort {
  provisionKeyScope(input: {
    readonly owner: OwnerScope;
    readonly aad: string;
    readonly purpose: "session";
    readonly idempotencyKey: string;
  }): Promise<{
    readonly ref: ExactRef<"secure-content">;
    readonly digest: string;
  }>;

  // accepted write / authorizeUse / destroy declarations remain byte-for-byte semantic-equivalent
}
```

Closed rules：

- object 必须是 plain exact own-data-property object；拒绝 inherited、accessor、symbol、missing、extra key。
- `owner` 继续走 accepted `OwnerScope` validator/copy/freeze；不接受 owner digest、namespace、principal 或 instance override。
- `aad` 必须直接复用 accepted private `isValidAad`：primitive string、well-formed Unicode scalar sequence、`TextEncoder` UTF-8 byte length `1..1024`；拒绝 C0 `U+0000..U+001F`、C1 `U+007F..U+009F`、unpaired surrogate；不 trim/coerce/normalize。JS `string.length` / UTF-16 code-unit length不是边界，例如 UTF-16长度不超1024但UTF-8超过1024的多字节AAD仍必须拒绝。
- `purpose` 唯一 literal `"session"`；不得接收 string union 的未来值或 default。
- `idempotencyKey` 必须直接复用 accepted private `isValidIdentifier`：primitive string、UTF-8 byte length `1..256`且exact regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`。因此只接受safe ASCII，首字符必须ASCII字母/数字，拒绝空值、257-byte值、Unicode（含well-formed multibyte）、whitespace/control、slash/backslash、leading `._:@-`；不 trim/coerce/normalize。它不是 secret，但不得进入 error context/log/evidence。
- provision不得声明或实现 `isValidProvisionAad` / `isValidProvisionIdempotencyKey` 等第四方法特例；new preflight必须调用同一 `isValidAad` / `isValidIdentifier` source。若为了测试导出、复制或参数化validator，属于scope drift并停止。
- resolved value 必须 plain exact two-key own-data object；`ref` 通过 accepted exact safe ref validator，`digest` 必须 canonical lowercase `sha256:<64 hex>`；copy + deep-freeze。
- synchronous throw、Promise rejection、malformed success 和 malformed backend error 全部走 accepted `RuntimeHostError` normalizer；不把 raw cause、stack、payload 或 backend code暴露给 consumer。

本 amendment 不增加 public package subpath。接口由既有 Host/composition source 消费；consumer 不得 deep import backend seam。

### 4.2 `host/secure-content.ts` internal backend seam

现有 `SecureContentBackend` 只 additive 增加：

```ts
provisionKeyScope(input: {
  readonly owner: OwnerScope;
  readonly ownerDigest: `sha256:${string}`;
  readonly aad: string;
  readonly purpose: "session";
  readonly idempotencyKey: string;
}): Promise<SecureContentBackendResult<Readonly<{
  readonly ref: ExactRef<"secure-content">;
  readonly digest: `sha256:${string}`;
}>>>;
```

`createSecureContentBoundary({ backend, clock })` 的 outer exact shape与Clock语义不变；backend exact method set 从三项变为四项：`provisionKeyScope/write/authorizeUse/destroy`，仍拒绝 extra/missing/accessor/inherited/symbol method。返回的 boundary method set 同样 exact 四项。

Backend seam 是 ITEM-02 internal Contract，不是 `@prologue/sdk` export。调用方不能提供 `ownerDigest`；boundary 从 validated owner 用 accepted identity algorithm 派生后传入。backend 输入必须 copied/frozen，且绝不出现 `secret`、`plaintext`、`keyBytes`、`ciphertext`、`wrappedKey`、token 或 raw identity proof。

## 5. Contract

本节精确实现 `CTR-ITEM-02-005`，并保持 `CTR-ITEM-02-001` owner derivation、`CTR-ITEM-02-002` manifest/wire 与既有 SecureContent错误形状不变。

### CTR-ITEM-02-005

**Surface：** additive `SecureContentHostPort.provisionKeyScope`、internal `SecureContentBackend.provisionKeyScope` 与 protocol `1.0` known command map。

**输入 / 输出：** closed `{owner,aad,purpose:"session",idempotencyKey}` → frozen `{ref:ExactRef<"secure-content">,digest}`；AAD exact复用well-formed/control-free UTF-8 `1..1024` bytes，idempotency key exact复用safe-ASCII identifier `1..256` bytes；Host内生32-byte key且无key ingress/egress。

**稳定错误：** accepted `RUNTIME_OPTIONS_INVALID`、`IDEMPOTENCY_CONFLICT`、`KEY_NOT_FOUND`、`SECURE_CONTENT_UNAVAILABLE`、`HOST_TRANSPORT_UNAVAILABLE`、`HOST_RESPONSE_INVALID`、`PURGE_UNCERTAIN`；无新code，无raw cause/value。

**Mock / 消费方：** source-level scripted backend与independent fixture；后续MemoryHost只能造fake facts；真实Tauri owner仍为WO-ITEM-02-008；直接消费者为ITEM-04 Session service。

**版本：** capability `secure-content@1`、Host protocol `1.0`、fixture/record/preimage schema `1`；purpose/preimage/owner/destroy/command变化需Contract review。

### 5.1 record kind 与 key material

Host durable registry 在既有 secure-content record 内增加 discriminator `contentKind="key_scope"`；existing write record 是 `contentKind="secret"`。`key_scope` record 逻辑字段固定为：

```text
ownerDigest
contentKind = "key_scope"
purpose = "session"
aadDigest
ref(kind="secure-content", revision=1)
receiptDigest
wrappedKey / key handle       # Host-private，永不进入 JS/IPC/log/error/test fixture
state = active | destroy_pending | destroyed
destroyReceipt               # Host-private durable truth
```

真实 Host 必须从 OS CSPRNG 生成 exact 32 random bytes，立即包装/导入 Host-managed key storage；原始 bytes 只存在于 Host 的最短临时 buffer，成功/失败均 zeroize。ref ID、digest、token 或 ciphertext 不得当 key。JS/WebCrypto/Clock/Session ID/AAD/idempotency key 都不能生成或派生 key material。

`digest` 是安全 receipt digest，不是 key digest、wrapped-key digest、ciphertext digest 或长度泄漏。其 canonical payload只含 protocol version、owner namespace digest、content kind、purpose、AAD digest 和 opaque ref；真实 Host 用 accepted safe SHA-256 canonical codec生成。相同 durable record 的 replay 返回原始 byte-equivalent `{ref,digest}`。

### 5.2 provision fingerprint 与 ledger

Host private durable idempotency ledger 与 `write/destroy` 共用同一个数据库、transaction/durability owner；operation tag 必须区分操作。scope key exact：

```text
(ownerDigest, "provision-key-scope", idempotencyKey)
```

fingerprint canonical UTF-8 preimage exact为：

```text
prologue-secure-content-provision-key-scope-v1\0
{"aad":<canonical JSON string>,"ownerDigest":<canonical JSON string>,"purpose":"session"}
```

最后一个字节是 `}`，无 trailing LF/BOM/whitespace；JSON key code-unit order exact `aad/ownerDigest/purpose`。Host 在 private ledger 内按 accepted HMAC/idempotency scheme保存 fingerprint；JS 不计算、不接收 fingerprint。

- 首次相同 scope key：同一 durable transaction 写 ledger claim、CSPRNG/wrapped key record 与 success receipt；对 consumer 可见时三者全有或全无。
- 相同 key + 相同 fingerprint：不得再生成 key，返回原始 ref/digest。
- 相同 key + 不同 fingerprint：`IDEMPOTENCY_CONFLICT`，zero new key/record/mutation。
- owner 不同即不同 ledger namespace；另一 owner 即便复用相同 AAD/key也不能读取、destroy、authorize或由错误区分 record 是否存在。
- provision 与 existing `write` 使用相同字符串 key不冲突，因为 operation tag 不同；但 application consumer必须为每个 logical command 派生 operation-specific key，避免审计歧义。

### 5.3 token 与 destroy compatibility

- provisioned ref 进入现有 secure-content ref/token/destroy registry，revision 从 `1` 开始；不创建第二 ref kind 或第二 destroy API。
- 现有 `destroy({owner,ref,expectedRevision,idempotencyKey})` 必须能销毁 `key_scope`。先 durable 标记 key unusable/删除 key handle，再异步清理无密钥 material；成功 receipt 与 existing destroy schema一致。
- active key scope 的 destroy success、same-key replay、changed-key conflict、wrong owner、AAD/ref/revision mismatch、response loss 和 `PURGE_UNCERTAIN` 与 existing record完全同一 truth table。
- `authorizeUse` 的 existing purposes `provider_auth|resource_decrypt` 不得用于 Session key scope。对 `contentKind="key_scope"` 调用 existing authorize 返回 safe `KEY_NOT_FOUND` 且 mutation/token=0，避免泄漏 record kind；本 amendment 不新增 Session use token。
- destroyed key scope 对 provision replay仍返回原始 provision receipt，不复活、不生成新 key；新的 idempotency key可以生成新 ref，但 Session consumer不得借此恢复已 purged Session。

## 6. 行为与边界

本任务不增加 `RuntimeHostErrorCode`。mapping exact：

| 条件 | Stable code | 可见 safe context |
|---|---|---|
| boundary input/shape/value invalid | `RUNTIME_OPTIONS_INVALID` | accepted safe policy；无 raw value/context |
| same key changed fingerprint | `IDEMPOTENCY_CONFLICT` | 无新增context；沿accepted safe error policy |
| backend safe declared owner/ref absence或 key scope不兼容 authorize | `KEY_NOT_FOUND` | 无 ref/idempotency/AAD |
| malformed backend success/error | `HOST_RESPONSE_INVALID` | 无untrusted context |
| secure capability/key service/CSPRNG/wrapping unavailable | `SECURE_CONTENT_UNAVAILABLE` | accepted safe policy only |
| backend transport reject/throw | `HOST_TRANSPORT_UNAVAILABLE` | accepted safe policy only |
| destroy response uncertain | existing `PURGE_UNCERTAIN` | accepted safe context only |

单次调用优先级：

1. boundary exact shape/method/input validation；失败时 backend call=0。
2. owner/AAD/purpose/idempotency value validation；失败时 backend call=0。
3. backend durable ledger lookup：same-key changed fingerprint先于任何 key generation。
4. CSPRNG/wrap/durable transaction；任一失败不返回 ref/digest。
5. backend result exact validation；malformed response不得被猜成成功或失败。

Boundary 每次 API invocation 最多调用 backend 一次，绝不内部 retry。若 backend 已 commit 但 response 丢失/畸形，本次返回 safe error；caller 只有显式再次用完全相同 input/idempotency key调用，才能由 Host ledger replay原 receipt。不得换 key、自动 provision 第二把 key或从 deterministic input重建 key。

### 6.1 concurrency、crash、取消与恢复

- 同 owner、同 idempotency key 的并发相同请求：durable single winner，一次 key generation，所有成功 observer得到同一 ref/digest。
- 同 owner、同 key changed fingerprint 的 race：一方依 transaction ordering成为 winner，另一方稳定 `IDEMPOTENCY_CONFLICT`；不能最后写入者获胜。
- 同 owner、不同 key 相同 AAD：允许不同 opaque scopes；ledger/ref独立。
- different owner：namespace、record、key handle、ledger、error surface全隔离。
- crash before commit：无 claim/record/key receipt；临时 raw key zeroize；显式 retry可首次执行。
- crash after commit before response：ledger/ref/key truth已完整；显式 same-key retry只 replay。
- crash during destroy：沿 accepted key-first state和 `PURGE_UNCERTAIN` 对账；provision API本身不恢复或复活。
- API 不接受 `AbortSignal`/deadline；Promise在边界调用后取消/consumer丢弃不能撤销 Host commit。恢复只靠 durable idempotency truth。
- 不存在 startup/background auto replay、polling、timer、wall clock或 compensating destroy。是否发起显式 replay由 application owner决定。

### 6.2 Tauri command / backend / ACL amendment（后续 owner 的强制输入）

`WO-ITEM-02-008` 开工时必须把本节作为 accepted prerequisite，不能在本 WO 写 Rust：

- protocol `1.0` command ID exact：`plugin:prologue-host|secure_provision_key_scope_v1`。
- command 属于 existing optional capability `secure_content`，不新增 capability；capability exact command set从三项变四项。
- global known business command map由 14 变15；连同 bootstrap handshake总 command map由 15 变16。Rust/TS protocol fixture、manifest digest、adapter map和ACL必须同时更新，不能只改一侧。
- wire request exact fields/codecs：`owner`、`aad`、`purpose="session"`、`idempotencyKey`；wire response exact `ref`、`digest`；raw key/wrapped key/token/private fingerprint绝不跨 IPC。
- plugin/backend command必须从 handshake-attested Runtime owner建立 ACL subject binding；payload owner与 attested owner不一致在 durable lookup/CSPRNG前拒绝。WebView/navigation/窗口变化沿 accepted ACT-008 ACL规则 fail closed。
- Rust backend用 OS CSPRNG与现有 Keychain/SQLite/idempotency/token/destroy owners；不得把具体 schema/SQL/Keychain label暴露进 TypeScript Contract。
- real macOS ignored smoke必须证明 key material只在Host、provision same-key replay、changed-key conflict、destroy key-first、post-destroy不可用、test service prefix cleanup；synthetic backend不能替代。

`WO-ITEM-02-009` 必须把 shared contract suite扩为四方法，并实现 deterministic fake receipt/ref/idempotency/destroy truth；它不生成真实 key bytes、不使用“加密”措辞、不宣称 OS/CSPRNG/durability security。

## 7. 验收

### 7.1 Fixture：`FX-ITEM-02-011`

新建 `packages/sdk/test/fixtures/item-02/secure-key-scope-v1.json`；旧 `secure-content-v1.json` 不修改。UTF-8、LF、final LF、无 BOM；顶层 exact key/code-unit order：

```json
{
  "schemaVersion": 1,
  "fixtureId": "FX-ITEM-02-011",
  "owners": [],
  "cases": []
}
```

Closed schema：

- `schemaVersion` exact `1`；`fixtureId` exact literal。
- `owners` exact两行，按 `ownerId` code-unit递增；row exact `{ownerId,owner,ownerDigest}`。owner使用synthetic canonical identity，无真实subject/instance；digest是独立 oracle literal。
- `cases` exact 18行，按 `caseId` code-unit严格递增；row exact `{caseId,operation,ownerId,input,backendOutcome,expected,counters}`。
- `operation` closed `provision|authorize|destroy|response-loss`。
- `input`按operation closed；provision exact `{aad,purpose,idempotencyKey}`。validator negative row用closed `{invalidKind,value}`：AAD kinds exact `aad-empty|aad-utf8-overflow|aad-c0|aad-c1|aad-unpaired-surrogate`，identifier kinds exact `idempotency-empty|idempotency-257-ascii|idempotency-non-ascii|idempotency-leading-punctuation|idempotency-whitespace|idempotency-slash|idempotency-backslash`；accessor/symbol shape仍由test本地构造，不能靠JSON伪造descriptor。
- `backendOutcome` closed `{kind:"success",ref,digest}|{kind:"error",code}|{kind:"malformed",malformation}|{kind:"committed-response-lost",ref,digest}`。
- `expected` closed `{kind:"success",ref,digest}|{kind:"error",code}`。
- `counters` exact `{backendCalls,keyGenerations,durableRecords,destroyedRecords}`，全为nonnegative safe integer。

18 cases必须覆盖：happy path（含UTF-8恰好1024-byte AAD与256-byte safe-ASCII idempotency key）、same-key replay、changed AAD/purpose/owner conflict boundary、two-owner same key isolation、concurrent same/different fingerprint、input extra/missing/accessor/symbol，以及上述AAD byte/control/surrogate与identifier ASCII grammar negative classes；backend sync throw/reject/malformed success、commit-response-loss replay、destroy provisioned ref、post-destroy provision replay不复活、authorize misuse safe deny。可把同一case的`invalidKind`作为table-driven variants逐项断言，但每个variant都必须backend call/key generation/mutation=0；Fixture不得包含 key/plaintext/wrapped key/token/raw backend error/absolute path/environment identity。

### 独立 oracle

验收测试不得导入 candidate private validator/fingerprint helper来生成 expected：

- 用 Node `crypto.createHash("sha256")` + test-local canonical UTF-8 serializer独立计算 owner/ref/receipt digest oracle。
- 用test-local `TextEncoder`计算AAD UTF-8 bytes，并以literal regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`独立判断identifier expected；不得用`value.length`代替AAD byte boundary，也不得导入candidate `isValidAad/isValidIdentifier`生成expected。
- literal assert exact四方法调用次数、backend captured input、copy/freeze、zero extra keys、stable error code/context和mutation counters。
- candidate helper只可作为被测对象；不得用 implementation output回填 fixture。
- test source静态扫描拒绝 `Math.random`、Web Crypto key generation、`Buffer.alloc`/typed array作为 Session key、raw key/token/log输出和 generic command invoke。

### 7.2 Exact write allowlist / denylist

本 Work Order 唯一允许修改 7 个文件：

1. `packages/sdk/src/host/contract.ts`
2. `packages/sdk/src/host/manifest.ts`
3. `packages/sdk/src/host/secure-content.ts`
4. `packages/sdk/test/fixtures/item-02/secure-key-scope-v1.json`（new）
5. `packages/sdk/test/item-02/secure-key-scope.contract.test.ts`（new）
6. `packages/sdk/test/item-02/secure-content.contract.test.ts`（只做四方法 exact set regression）
7. `packages/sdk/test/item-02/handshake.test.ts`（只做 known command/capability map regression）

明确 deny：

- `docs/**`（本设计验收后执行者不回写设计状态）、`packages/**/package.json`、root/package manifests、lockfile、API report、dist/build/coverage/snapshot/artifact/evidence目录。
- `crates/**`、Tauri/Memory/FaultHost/lifecycle/session/product source和test。
- 旧 `secure-content-v1.json`、identity/error/sha/atomic source。
- 网络访问、依赖安装、formatter bulk rewrite、generated文件、真实Keychain/secret/provider smoke。

若实现需要第 8 个文件、public export、new error/capability/protocol version、Rust schema或 Session source，停止并修订相应 owner WO；不得扩大 scope。

### 7.3 Exact read-only validation environment + argv

所有命令：

- `cwd=/Users/yijunwang/code/prologue`
- network disabled；不执行 dependency resolution/install
- accepted environment：`CI=1`、`NO_COLOR=1`；其余继承环境不能改变 oracle
- expected exit `0`
- exact runtime pins：Node `24.14.0`、Vitest `4.1.10`、TypeScript `5.9.3`
- 禁止 `corepack`、`pnpm`、`npm`、`npx`、`yarn`、`bun`、`cargo`、真实 Host smoke

Preflight（readonly）：

```text
argv = ["node", "--version"]                         => stdout "v24.14.0"
argv = ["node", "node_modules/vitest/vitest.mjs", "--version"]
argv = ["node", "node_modules/typescript/bin/tsc", "--version"]
```

Focused Vitest（direct、无 cache）：

```text
argv = [
  "node", "node_modules/vitest/vitest.mjs", "run", "--no-cache",
  "packages/sdk/test/item-02/secure-key-scope.contract.test.ts",
  "packages/sdk/test/item-02/secure-content.contract.test.ts",
  "packages/sdk/test/item-02/handshake.test.ts"
]
timeout = 180s
```

Focused strict TypeScript（direct tsc）：

```text
argv = [
  "node", "node_modules/typescript/bin/tsc",
  "--noEmit", "--strict", "--target", "ES2024",
  "--module", "NodeNext", "--moduleResolution", "NodeNext",
  "--lib", "ES2024,DOM,DOM.Iterable", "--types", "node",
  "packages/sdk/src/host/contract.ts",
  "packages/sdk/src/host/manifest.ts",
  "packages/sdk/src/host/secure-content.ts",
  "packages/sdk/test/item-02/secure-key-scope.contract.test.ts",
  "packages/sdk/test/item-02/secure-content.contract.test.ts",
  "packages/sdk/test/item-02/handshake.test.ts"
]
timeout = 180s
```

执行者必须用一个 OS-temp readonly zero-drift wrapper依次运行上述 preflight、Vitest、tsc。wrapper只可读取，且在spawn前/后对以下路径做 recursive file list + SHA-256 snapshot：repo `pnpm-lock.yaml`（若存在）与 repo `node_modules/**`。所有 child process显式覆盖 `CI=1`、`NO_COLOR=1`；Vitest/tsc argv必须逐项等于上文，不得插入 config/cache/update/coverage flags。前后snapshot不等立即失败并报告 changed paths；wrapper文件位于 `mktemp -d`，finally删除，不能写进repo。test运行产生任何 cache/coverage/snapshot/artifact也算失败。

最后执行 readonly scope检查：

```text
argv = ["git", "diff", "--check", "--", <上述 7 个 allowlist path>]
argv = ["git", "status", "--short", "--", <上述 7 个 allowlist path>]
```

第二条可有且只能有 allowlist entries；需要人工与 pre-run scoped status比对，证明未覆盖用户既有改动。不得用 `git clean/reset/checkout/stash`。

### 7.4 Definition of Done

- exact additive Port/backend API、closed validator/copy/freeze/error mapping全部实现；existing三方法行为无回归。
- Host-only key boundary由 API 和 tests反证：JS input/output/backend captured input/fixture/log/error都没有 key bytes。
- provision AAD与existing write共用唯一`isValidAad`，provision idempotency key与write/destroy共用唯一`isValidIdentifier`；UTF-8 multibyte boundary、C0/C1/unpaired surrogate、safe-ASCII identifier正负边界均有literal zero-effect断言，无第四方法validator特例。
- same-ledger idempotency、single generation、owner/AAD/purpose/ref/destroy truth、response-loss replay和authorize misuse通过独立 oracle。
- manifest known map exact更新为16 total commands，secure capability exact四command；protocol仍 `1.0`。
- 7-file allowlist外零写入；无 package/lock/artifact/Keychain/network mutation。
- direct Vitest `--no-cache`、direct ES2024 strict tsc、zero-drift wrapper和scoped whitespace全部 exit `0`。
- 完成后 `WO-ITEM-02-005-A` execution可标 `done`，source SHA-256 由维护者写回 `WO-ITEM-04-002` 的 unlock table；在此之前 `WO-ITEM-04-002` 必须保持 `设计=incomplete`、`执行=blocked`。

## 8. 失败与恢复

- precondition/source pin漂移：零写入，报告exact path/digest，不自行迁移Contract。
- provision commit前失败：Host临时key zeroize且无ref；commit后response丢失：same-key显式replay原receipt，不生成第二把key。
- destroy沿existing key-first truth；unknown保持`PURGE_UNCERTAIN`，本boundary不自动retry。
- allowlist实现中途失败只回退本任务7-file patch；不改Session/Tauri/Memory source，不清理用户已有改动。

## 9. 开工顺序

1. 核对页首三个前置状态、八项source SHA-256、Node/Vitest/TypeScript exact versions与7-path pre-run status。
2. 只按第4～6节实现additive Port/backend/manifest与独立fixture/test。
3. 经第7节zero-drift wrapper运行direct Vitest、direct strict tsc和scoped whitespace。
4. reviewer核对no-key-bytes、owner/idempotency/destroy/response-loss与16-command map后，才把execution标`done`并通知ITEM-04回填source pins。
