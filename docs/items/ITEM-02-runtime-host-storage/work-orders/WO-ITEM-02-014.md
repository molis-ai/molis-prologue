# WO-ITEM-02-014 ResultResource content-authority destroy / inspect

> 关闭 ITEM-04 `BLOCK-04-008-05/06/17` 的最小 Host primitive：owner-bound **content authority** 的 key-first destroy、read-only inspect 与密文 cleanup。不实现 008 purge/GC，不调用 `SecureContentHostPort`，不加 `PrologueHost` field / Tauri ACL。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-02` / `ACT-ITEM-02-014` / `CTR-ITEM-02-014` |
| 设计状态 | `ready` |
| 执行状态 | `done` |

**最终验收：`ACCEPT`。** JS 11-row via production Port 2/2；Rust 11/11 含 wipe-before-commit reopen；tsc 绿。SecureContent=0。review Blocker/P1=`0/0`。
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 关闭 `BLOCK-04-008-05/06/17`；不关 `BLOCK-04-008-02`（007 control seed） |
| 已完成前置 | `WO-ITEM-02-013` `done/accepted`（`82d848b`）；`WO-ITEM-04-004-B` `done/accepted`（`9c5ec25`） |
| 直接后继 | `WO-ITEM-04-008` 在本页 **accepted** 后关 05/06/17；008 仍可能 blocked on 007 control seed |
| 迁移分类 | SecureContent key-first=`借鉴`；ResultResource/orphan 独立 authority=`全新实现`。vendor copy=`0`。SecureContent 调用数恒 0 |

## 1. 功能与目标

给 ITEM-04 ACT-008 一条 **opaque、owner-bound** Host authority：要么证明 content/orphan 的 key 已毁，要么证明仍 active，要么承认 unknown。JS 永不看见 key / path / handle / ciphertext。

用户结果：

- `destroyContentAuthority` success 必须是 `kind="destroyed"` 且 `keyDestroyed:true`；不得用 active/unknown 冒充 success。
- `inspectContentDestruction` 只返 `active` / `unknown` / 同一 destroyed proof。unknown 时再次 destroy=0。
- `cleanupCiphertext` 只在 key 已毁后把 `pending→complete`；cleanup 失败不复活 key。
- orphan 五方法同形，identity 是 closed `stageId`，不是 published `ExactRef`。
- Memory `securityEvidence="none"`。Rust `BEGIN IMMEDIATE` + failpoint 才是 one-winner / uncertain 证据。

### 1.1 非目标

- 不实现 008 `setRetention` / `purge` / `runGc` / 007 publish / 011 adapter。
- 不调用、不包装、不复用 `SecureContentHostPort`（Session ≤64KiB 另一条 authority）。
- 不扩 `AtomicStorePort`，不加 `commitMany`，不加 `PrologueHost` field / Tauri command / ACL。
- 不把 chunk/index 正文读进 JS；不重建已毁 key。
- 不关 `BLOCK-04-008-02`。

## 2. 必要背景与系统边界

ITEM-04 Contract 已冻 `ResultResourcePurgeEffectsPort`。本页接受其 **方法集**（destroy/inspect/cleanup × published+orphan），实现 013 式 source-internal result-wrapper Port（`{status:"ok"|"error"}`）。orphan 身份是 unbranded `stageId`，`SAFE_ID=/^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/`。008 以后映射 `stageRef`↔`stageId` 并 unwrap `{status}`。ITEM-04 不在本页文件发明 `PrologueHost` field。

accepted SecureContent 只覆盖 Session purpose ≤64KiB record。ResultResource chunk/index/stage 必须有独立 authority。013 已有 published-head / in-use / refgate；本页 **不** 改那些表，也不在 destroy 时扫 Operation。

```text
future 008 purge
→ preparePublishedPurge（013，本页 calls=0）
→ ResourceContentAuthorityPort.destroyContentAuthority
→ inspect on response-loss
→ cleanupCiphertext
```

## 3. 架构位置与调用链

| 模块 | 职责 | 禁止 |
|---|---|---|
| `storage/resource-content-authority.ts` | Port + Memory 串行实现 | SecureContent import；ITEM-04 Domain |
| Rust `resource_content_authority.rs` | 同 Port；真实 blob + failpoint | 把 key 编进 receipt |
| `sqlite.rs` | 两张 authority 表 | 改 atomic/secure 表语义 |
| `lib.rs` | `mod` + error map | command / ACL |

### 3.1 只读 accepted source

kernel `ExactRef` / `OwnerScope` / `deriveOwnerNamespaceDigest` / `sha256Digest`。013 只作「source-internal + BEGIN IMMEDIATE + Memory 不声称 crash」模式参考。SecureContent 只作 key-first **行为**参考，调用数 0。

## 4. 技术逻辑

允许修改：

```text
packages/sdk/src/storage/resource-content-authority.ts
packages/sdk/test/fixtures/item-02/resource-content-authority-v1.json
packages/sdk/test/item-02/resource-content-authority.contract.test.ts
crates/prologue-storage/src/resource_content_authority.rs
crates/prologue-storage/src/lib.rs
crates/prologue-storage/src/sqlite.rs
crates/prologue-storage/tests/resource_content_authority.rs
```

`lib.rs` 只 `mod` + `StorageError` 如需 `PurgeUncertain` 的 exhaustive map。`sqlite.rs` 只加第 4.2 节两表。denylist：013 八文件产品语义、007/008 五文件、`host/contract.ts`、Tauri commands。

### 4.0 TypeScript surface

```ts
type Sha256Hex = `sha256:${string}`;

interface ResourceContentAuthorityPort {
  putContentAuthority(input: unknown): Promise<ResourceContentAuthorityResult<{ revision: 1 }>>;
  destroyContentAuthority(input: unknown): Promise<ResourceContentAuthorityResult<DestroyedPublished>>;
  inspectContentDestruction(input: unknown): Promise<ResourceContentAuthorityResult<
    | { kind: "active" }
    | { kind: "unknown" }
    | DestroyedPublished
  >>;
  putOrphanAuthority(input: unknown): Promise<ResourceContentAuthorityResult<{ revision: 1 }>>;
  destroyOrphanAuthority(input: unknown): Promise<ResourceContentAuthorityResult<DestroyedOrphan>>;
  inspectOrphanDestruction(input: unknown): Promise<ResourceContentAuthorityResult<
    | { kind: "active" }
    | { kind: "unknown" }
    | DestroyedOrphan
  >>;
  cleanupCiphertext(input: unknown): Promise<ResourceContentAuthorityResult<{
    cleanup: "pending" | "complete";
    cleanupReceiptDigest: Sha256Hex;
  }>>;
}

type DestroyedPublished = Readonly<{
  kind: "destroyed";
  ref: ExactRef<"result-resource">;
  manifestDigest: Sha256Hex;
  purgeGuardDigest: Sha256Hex;
  keyDestroyed: true;
  destructionReceiptDigest: Sha256Hex;
  cleanup: "pending" | "complete";
}>;

type DestroyedOrphan = Readonly<{
  kind: "destroyed";
  stageId: string;
  purgeGuardDigest: Sha256Hex;
  keyDestroyed: true;
  destructionReceiptDigest: Sha256Hex;
  cleanup: "pending" | "complete";
}>;
```

`put*` 只供测试与后继 007/011 种植，不进 008 public。`stageId` 必须匹配 `SAFE_ID`。factory `createResourceContentMemoryAuthority({ owner })` 另暴露 test-only `injectInconsistentAuthority({ kind:"published", ref, defect:"destroyed_with_nonzero_key_blob" })`（不进 Port）。`inspect-unknown-shape` = inject 后走 production inspect。成功 `{status:"ok",...}`；失败 `{status:"error",error}`。error `name="ResourceContentAuthorityError"`，`message===code`，safeContext 最多 `resourceRef` 或 `stageId`。

**Idempotency：** 行身份 published=`(owner, ref.id, ref.revision)`，orphan=`(owner, stageId)`。行上 `idempotency_key`/`input_fingerprint` 是该行最后一次成功写。put 与 destroy **必须用不同** key。`destroy-conflict` 只发生在 **active** 行：incoming `idempotencyKey` 等于行上已存 key 且 fingerprint 不同 → `IDEMPOTENCY_CONFLICT`、wipe=0、仍 active。`destroy-ok` 用新 key。已 destroyed + 不同 key → 步 5 返原 proof，不重建。orphan destroy 无独立 idempotencyKey 字段（与 ITEM-04 一致）；same-command 指纹是 `commandFingerprint`。本切片 orphan 只做 `orphan-destroy-ok`，不做 active-state orphan conflict。

**putContentAuthority keys：** `ref, manifestDigest, idempotencyKey, inputFingerprint`。  
**destroyContentAuthority keys：** `ref, manifestDigest, purgeGuardDigest, commandFingerprint, idempotencyKey`。  
**inspectContentDestruction keys：** `ref, manifestDigest, purgeGuardDigest, commandFingerprint`。  
**putOrphanAuthority keys：** `stageId, authorityDigest, idempotencyKey, inputFingerprint`。  
**destroyOrphanAuthority keys：** `stageId, authorityDigest, purgeGuardDigest, commandFingerprint`。  
**inspectOrphanDestruction keys：** `stageId, authorityDigest, purgeGuardDigest, commandFingerprint`。  
**cleanupCiphertext keys：** `target, purgeGuardDigest, destructionReceiptDigest, commandFingerprint`；`target` 恰为 `{kind:"published",ref}` 或 `{kind:"orphan",stageId}`。

digest = `sha256:` + 64 lowercase hex。ref = closed `ExactRef<"result-resource">`。

### 4.1 控制顺序（destroy published）

1. closed-copy keys。畸形 → `RUNTIME_OPTIONS_INVALID`，写=0。
2. 已 destroyed 且 incoming key+fingerprint 等于行上最后成功 destroy → replay 原 proof，wipe=0。
3. **active** 且 incoming key 等于行上已存 put key、fingerprint 不同 → `IDEMPOTENCY_CONFLICT`，仍 active。
4. 无 authority 或 `manifestDigest`/`ref` 不符 → `RESOURCE_NOT_FOUND`（同形，不泄漏存在性）。
5. 已 destroyed 且 incoming 不是原 destroy key+fingerprint → 仍返原 proof（key 不重建）；cleanup 保持原值。
6. **一次** `BEGIN IMMEDIATE`：擦除/覆盖 key blob → 写 tombstone `{keyDestroyed:true, cleanup:"pending"}` → 提交。
7. 提交前失败 = 旧 active + 无 proof。提交后 response-loss = inspect。
8. success 只返 destroyed proof；无 key/path/SQL。

inspect：无行/`manifest` 不符 → `RESOURCE_NOT_FOUND`；完整 active blob → `{kind:"active"}`；完整 tombstone → destroyed proof；半行/blob 与 tombstone 不一致 → `{kind:"unknown"}`（008 映 `PURGE_UNCERTAIN`）。

cleanup：未 destroyed → `RESOURCE_NOT_FOUND`；`destructionReceiptDigest` 不符 → `RECONCILIATION_REQUIRED`；pending→complete 幂等；complete replay 原 `cleanupReceiptDigest`。

orphan 把 `ref+manifestDigest` 换成 `stageId+authorityDigest`，其余同表。

### 4.2 Durable 表（Rust）

`resource_content_authority` PK `(owner_digest, resource_id, resource_rev)`；列：`manifest_digest, state, key_blob, destruction_receipt_digest, cleanup, idempotency_key, input_fingerprint`。  
`resource_orphan_authority` PK `(owner_digest, stage_id)`；列：`authority_digest, state, key_blob, destruction_receipt_digest, cleanup, last_command_fingerprint`。

`state` ∈ `active|destroyed`。`key_blob` 只在 Rust；JS Memory 用不可导出的 process slot。destroy 后 blob 必须为零长度。JS/fixture/error/log 禁止 32-byte key 形。

test-only failpoint `after_wipe_before_commit`：步 6 wipe 后、commit 前返回 `STORAGE_UNAVAILABLE` 并 rollback → reopen inspect=`active` 且无 proof（**one-winner**）。另加 `after_commit_before_receipt` 只在测试夹具模拟 response-loss：durable 已 destroyed，inspect 返 proof。

### 4.3 错误优先级

| # | 条件 | code |
|---:|---|---|
| 1 | extra/missing/shape | `RUNTIME_OPTIONS_INVALID` |
| 2 | same-key 不同 fingerprint | `IDEMPOTENCY_CONFLICT` |
| 3 | 缺席 / digest 不符 | `RESOURCE_NOT_FOUND` |
| 4 | 半事实 / inspect 不能证明 | inspect=`unknown`；destroy 再调用=`PURGE_UNCERTAIN` |
| 5 | receipt/tombstone 关系漂移 | `RECONCILIATION_REQUIRED` |
| 6 | substrate down | `STORAGE_UNAVAILABLE` |

008 把 3→`RESOURCE_NOT_FOUND`，4→`PURGE_UNCERTAIN`，6→`RESOURCE_PURGE_UNAVAILABLE`。本页不实现 008 映射。

### 4.4 明确拒绝

- 调用 `SecureContentHostPort` / `secure_destroy_v1`。
- JS `Map<ref,boolean>` 当 destroyed。
- Memory 成功当 Keychain/crash 证据。
- 重建已毁 key；把 ciphertext 存在当 active。
- 本切片加 Tauri command/ACL/`PrologueHost` field。

## 5. Contract

### CTR-ITEM-02-014

**Surface：** source-internal `createResourceContentMemoryAuthority` / `ResourceContentAuthorityPort`。方法集对齐 ITEM-04 PurgeEffects（外加测试 `put*` 与 test-only inject）。不进 `@prologue/sdk`、`PrologueHost`、testing package。

**输入 / 输出：** factory `{owner}`。put / destroy / inspect / cleanup。destroyed proof 必含 `keyDestroyed:true`。无 key/path/cipher/SQL。

**稳定错误：** `RUNTIME_OPTIONS_INVALID`、`RESOURCE_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`PURGE_UNCERTAIN`、`STORAGE_UNAVAILABLE`、`RECONCILIATION_REQUIRED`。`message===code`。safe context 最多 `resourceRef` 或 `stageId`。

**Mock / 消费方：** JS Memory 只证形状与 first-error。Rust SQLite failpoint 是 key-first / rollback 证据。008 只消费 Port。Memory `securityEvidence="none"`。SecureContent 调用=0。

**版本：** authority schema `1`。把 SecureContent 当 ResultResource substrate、或把 key 暴露给 JS，须 security review。方法集与 ITEM-04 对齐；返回包装与 `stageId` 由 008 适配，不是本页 breaking。

## 6. 行为与边界

- key 已毁后 public 永久不可再 put 同一 `(owner,ref.revision)` 为 active。
- inspect 不读 Clock；不自动 destroy / cleanup。
- 并发：Mutex + `BEGIN IMMEDIATE`；无 last-writer-wins。
- 无 `Date.now` / `Math.random` / `node:fs`。
- 跨 owner 同业务 id 互不可见，同形 `RESOURCE_NOT_FOUND`。

## 7. 验收

`FX-ITEM-02-015`：`packages/sdk/test/fixtures/item-02/resource-content-authority-v1.json`。root `{schemaVersion:1,fixtureId:"FX-ITEM-02-015",contractVersion:1,cases}`。每行 `{id,operation,input,expected}`。

| id | 区分 | expected |
|---|---|---|
| `put-inspect-active` | put 后 inspect | `{kind:"active"}` |
| `destroy-ok` | 合法 destroy | `keyDestroyed:true`；cleanup=`pending`；inspect=proof |
| `destroy-replay` | 同 key 再 destroy | 原 proof；wipe=0 |
| `destroy-conflict` | 同 key 改 fingerprint | `IDEMPOTENCY_CONFLICT`；仍 active |
| `destroy-missing` | 未 put | `RESOURCE_NOT_FOUND` |
| `inspect-unknown-shape` | harness `injectInconsistentAuthority({kind:"published",ref,defect:"destroyed_with_nonzero_key_blob"})` 后走 production inspect | `{kind:"unknown"}` |
| `cleanup-complete` | destroy 后 cleanup | `complete`；再 cleanup 幂等 |
| `cleanup-before-destroy` | 未 destroy | `RESOURCE_NOT_FOUND` |
| `orphan-destroy-ok` | put orphan + destroy | proof；inspect=proof |
| `invalid-extra-key` | extra | `RUNTIME_OPTIONS_INVALID` |
| `secure-content-untouched` | 任一成功路径 | SecureContent 调用=0 |

Rust 另加：`after_wipe_before_commit` abort → reopen inspect=`active`。

cwd 仓库根，`CI=1`，`NO_COLOR=1`，exit 0：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-02/resource-content-authority.contract.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/storage/resource-content-authority.ts","packages/sdk/test/item-02/resource-content-authority.contract.test.ts"]
```

```json
["cargo","test","--locked","--manifest-path","crates/Cargo.toml","-p","prologue-storage","--test","resource_content_authority","--","--test-threads=1"]
```

```json
["git","diff","--check","--","packages/sdk/src/storage/resource-content-authority.ts","packages/sdk/test/fixtures/item-02/resource-content-authority-v1.json","packages/sdk/test/item-02/resource-content-authority.contract.test.ts","crates/prologue-storage/src/resource_content_authority.rs","crates/prologue-storage/src/lib.rs","crates/prologue-storage/src/sqlite.rs","crates/prologue-storage/tests/resource_content_authority.rs"]
```

Definition of Done：

- [x] 仅七文件；无 Tauri/ACL/`PrologueHost`/008 产品写入。
- [x] JS 11 行驱动 production Port（`inspect-unknown-shape` 只允许 harness `injectInconsistentAuthority`，禁止 Port 内 `caseId`）；SecureContent 调用=0。
- [x] Rust failpoint 证明 wipe 未提交则仍 active。
- [x] review Blocker/P1=0。不把 008 标 ready（仍等本页 accepted + 007 control seed）。

## 8. 失败与恢复

提交前失败 = 旧 active。提交后 response-loss = inspect；unknown 不重 destroy。cleanup 不是 destroy success 前置。必须把 SecureContent 当 substrate 或加 Host field 时停止并 `contract_review_required`。

## 9. 开工顺序

1. TS Port + Memory + fixture 11 行先红灯。
2. sqlite 两表 + Rust destroy/inspect/cleanup + failpoint。
3. 跑第 7 节四条命令。不改 008 页首（主 Session 在本页 accepted 后关 05/06/17）。
