# WO-ITEM-10-003 Effect application service

> 本文件是 ACT-ITEM-10-003 的唯一父页。prepare / adjust / expiry / unknown 控制顺序已写；10-002 verified identity 可消费；Architecture §9「响应通道真实性」闭集 type/check 已冻在 Grant 行上；Grant mint 已按 [`WO-ITEM-02-029`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-029.md) IDs 写清。页首 `ready / blocked`：设计完整，执行仍锁 10-004 pair persist（prepare / adjust / allow 一次 CAS）。不得 `ready/ready`。不得新建 `003-D`。不得把 12-005 / 03-012 / 13-004 / 10-004 整页标 ready。不得发明 `ExactRef<"response-channel">`。不得改已验收 10-002 产品。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-10` / `ACT-ITEM-10-003` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

**设计完整，不可编码。** 完整 ACT-003 是 Effect application service：`prepare` → policy/approval → `authorize` → `beginDispatch` → receipt / reconcile。Grant 行与通道证明不占用 10-004 pair persist，但本页产品含 prepare / adjust / allow 的跨 record CAS，AtomicStore 只能单行，**不得**另建第二 ledger。故页首 `ready/blocked`，不是 `ready/ready`。

`BLOCK-10-003-01` **closed**。`BLOCK-10-003-02` **closed**（本页拥有 Grant-bound 通道证明；02-029 已登记 durable `authorization-grant@1` 表许可与三 command）。`BLOCK-10-003-04` 仍是执行锁。003-A 整页仍 blocked。accepted 拓扑仍 **44/14**，直至本页产品 accepted 才得写 47/15。

## 0. Blockers

| Blocker | 当前缺口 | 唯一 owner | 本页状态 |
|---|---|---|---|
| `BLOCK-10-003-01` | 10-002 identity | 10-002 | **closed**。prepare/adjust 只许 CTR-061 `compute` |
| `BLOCK-10-003-02` | Grant mint / nonce / 通道证明 | 本页 Grant 半边 | **closed**。证明 = Grant 行闭集 digest+check，不是新 ExactRef kind。拓扑+表许可 = 02-029 |
| `BLOCK-10-003-03` | fence 产品 | [`003-A`](./WO-ITEM-10-003-A.md) | **JS 产品已由 003-A-F 关闭**。003-A 整页仍 blocked。不得把 003-A 标 ready |
| `BLOCK-10-003-04` | pair persist / ledger | 10-004 | **执行锁**。prepare / adjust / allow 一次 CAS 归 10-004。Grant nonce **不得**占用该 ledger |
| `BLOCK-10-003-05` | Host execute / lease | 12-005 / 03-012 | **out of scope**。不得把那些整页标 ready |

### 0.1 Grant inventory（`BLOCK-10-003-02` 已关）

| 缺口 | 已冻事实 | 本页不得做 |
|---|---|---|
| ITEM-02 grant 拓扑 | 02-029 `done`：`authorization-grant@1`、三 command/method、`prologue-host:authorization-grant`、`createTauriAuthorizationGrantPort`、reserved kind、crate-internal `lookup_authorization_grant`。accepted 仍 44/14 | 页首 blocked 时写产品；第四 JS command；`PrologueHost` field |
| response-channel proof | **本页 CTR-062**：Grant 行闭集 digest。Owner=ITEM-10。无 `ExactRef<"response-channel">` | 005-D/TIME receipt、Pending event、ITEM-25 App callback 当证明；发明 `response-channel` kind |
| 跨重启 nonce 权威 | 02-029 durable SQLite 表；列=本页 CTR-063。重启后仍能 **recompute** 通道 digest。004-H `authorized` 一律 `re-evaluate`：未进 fence 的 grant **不得**再 consume | 绑 10-004 pair persist；HashMap / 003-A-E / 12-008 空表 / JS Map / AtomicStore 冒充 transport |

## 1. 功能与目标

application 把 10-001 pair proposal 提交成 durable Effect/Pending，并 mint one-shot Grant：

1. **prepare**：`PrepareEffectInput` → CTR-061 `compute` → 10-001 prepared → 一次 CAS（10-004）。
2. **adjust**：10-001 intent → CTR-061 重算 → `commit-adjusted-prepared` + 旧 Pending resolved **一次** CAS。旧 grant 失效。
3. **expiry**：awaiting Clock expiry → Pending=`expired`、Effect=`denied(reason=approval-expired)`。不得自动 reprepare。
4. **allow**：mint Grant（本页 Host 表）→ Pending resolved + Effect `authorized(approval)` **一次** pair CAS（10-004）。
5. **unknown**：`reconciliation-required`，executor=0。

明确非目标：改 10-001 reducer；重写 10-002；发明 ITEM-02 拓扑/第 15 capability；12-005 lease；012 execute；public facade（10-005）；把 pair CAS 写进 Grant 表；新建 Grant 字母页。

## 2. 必要背景与系统边界

10-001 已交付 pair reducer。10-002 `done`。02-029 已登记 Grant 拓扑与 durable 表许可，**不冻列**。Architecture §9：approval transport 绑 expiry、single-use nonce、响应通道真实性，且跨进程重启仍能验证；`authorized` 未进 fence → grant 失效、重新求值。004-H 分类器已验收（`authorized` 一律 `re-evaluate`）；其「Grant 表清空」是旧 process-private 假设，**存储**以 02-029 durable 表为准，**分类结果不变**。

ITEM-10 独占 Grant 行字段、通道证明、mint 比较与 consume 时机。ITEM-02 独占 capability/command/ACL/factory/reserved-kind 表许可。Command 不得含 app/owner/principal。

## 3. 架构位置与调用链

```text
PrepareEffectInput → CTR-061 compute → 10-001 prepared → 10-004 CAS
respondPending(adjust) → 061 重算 → pair CAS；旧 grant revoke
Clock expiry(awaiting) → pair CAS；reprepare=0
respondPending(allow)
→ compileIssueAuthorizationGrantIntentV1
→ computeGrantResponseChannelProofV1（JS 预检；Host 不信）
→ AuthorizationGrantPort.issue（02-029 三 command）
→ prologue-storage authorization_grants INSERT（Host 重算 digest）
→ 10-001 authorize-by-approval(grantRef) + Pending resolve 一次 10-004 CAS
beginDispatch（003-A + 本页）
→ crate-internal consume_authorization_grant_nonce（非 JS）
→ 通道 digest 复算 + epoch + expiry + nonce 0→1
→ fence issue
13-004 commit
→ crate-internal lookup_authorization_grant(grant_id, revision)
→ 复算 digest；须 nonce 已消费；失败仍 FILE_POLICY_DENIED
```

无 public facade。`@prologue/sdk/host/tauri` 仍 `unavailable`。lookup / consume **不是** JS command。

## 4. 技术逻辑

### 4.1 prepare / adjust / expiry / unknown

候选输入即 CTR-ITEM-10-004 `PrepareEffectInput`。`inputHash` / identity / request 只来自 CTR-061 `compute`。`expiresAt` 若出现必须是 10-001 canonical UTC。同 key 同 fingerprint replay；异 fingerprint `IDEMPOTENCY_CONFLICT`。

adjust 只接受 10-001 intent：旧 Pending resolved；CTR-061 对 detached input 重算；next Effect revision 进 request fingerprint；与 Pending resolve 同一 CAS。禁止原地改旧 hash、复活旧 grant。

| 对象 | 已写死结果 | 禁止 |
|---|---|---|
| awaiting + approval expiry | Pending=`expired`，Effect=`denied(reason=approval-expired)` | 自动 reprepare |
| 普通 Pending expiry | 只改 Pending | 顺手 deny Effect |
| authorized 无 fence | 可 cancel；grant revoke / consume=`GRANT_STALE` | 当 dispatched |
| dispatching | 不允许 expiry/cancel/retry | timeout 当 `dispatchKnown=false` |
| unknown | `EFFECT_DISPATCH_UNKNOWN` → `reconciliation-required` | 自动 replay |

Clock 只读 ITEM-02；本页不实现 Clock adapter。

### 4.2 响应通道证明（闭集 type / check）

**Owner = ITEM-10。** 权威 = Grant durable 行。不是独立资源。

**不是：** `ExactRef<"response-channel">`；005-D/TIME `PendingResponseReceipt`；Pending event（ITEM-04）；ITEM-25 App callback；ITEM-31 UI-control；process-private 表；caller 传入 digest。

合法通道 = Runtime attested owner + 本 session/operation 上 `effect_approval` issuance Pending 的 **allow**。public command 无 app/owner/principal，故通道身份不得来自 caller。

```ts
interface GrantResponseChannelProofV1 {
  readonly schemaVersion: 1;
  readonly proofVersion: "grant-response-channel-v1";
  readonly ownerNamespaceDigest: `sha256:${string}`;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly pendingIssuanceRef: ExactRef<"pending">; // revision 必须 1
  readonly respondedPendingRevision: number; // 1..2147483647，非 -0
  readonly digest: `sha256:${string}`; // 只由 compute/Host 填写
}
```

`digest = sha256Digest( UTF8("prologue-grant-response-channel-v1\0") || FRAME(UTF8(ownerNamespaceDigest)) || FRAME(canonicalExactRefBytes(sessionRef,"session")) || FRAME(canonicalExactRefBytes(operationRef,"operation")) || FRAME(canonicalExactRefBytes(pendingIssuanceRef,"pending")) || FRAME(canonicalSafeIntegerDecimalBytes(respondedPendingRevision)) || FRAME(UTF8("allow")) )`

`FRAME` = 4-byte BE length + bytes，与 CTR-061 同缝。SHA 只调 ITEM-02 `sha256Digest`；ref 只调 ITEM-06 `validateExactRef` / `canonicalExactRefBytes`；整数只调 CTR-ITEM-02-015。`pendingIssuanceRef.revision≠1` → 非法。caller `digest` / `callback` / `receipt` / `event` extra → 非法。

**check（重启后仍跑）：** 从 **同一 Grant 行** 读 constituents，按上式重算，与存盘 `channel_proof_digest` 逐字节相等；再比 session/operation/pending 与 Grant 身份列。不读 Pending 行、receipt、event、App callback。digest 失配 = `GRANT_PROTOCOL_INVALID`（坏行），constituent 与期望不符 = `GRANT_MISMATCH`。

**与 004-H：** 证明可验证 ≠ 仍可 dispatch。`authorized` 无 fence 重启后 class 仍 `re-evaluate`。consume/lookup 比 attested `host_instance_epoch`：失配 = `GRANT_STALE`（失效），inspect 仍可返回行与 digest。epoch **不进** digest 预像。

### 4.3 Grant 行 / mint / consume

**mint：** `id = "grant:" || URL_SAFE_NO_PAD(CSPRNG(32 bytes))`；`kind=authorization-grant`；`revision=1`；最多 8 次；失败 `GRANT_UNAVAILABLE`。禁止 caller id / AtomicStore / `sha256:` digest 当 id。

**nonce：** 行内 `nonce_digest = sha256(UTF8("prologue-grant-nonce-v1\0") || CSPRNG(32))`，`nonce_consumed=0|1`。原料永不落盘、永不 inspect。`consume_authorization_grant_nonce` crate-internal，同事务 `0→1`；replay = `GRANT_NONCE_CONSUMED`。lookup **不得** consume。

**issue 根闭集 13 键：** `schemaVersion, sessionRef, operationRef, effectRef, effectClass, capability, implementationRef, inputHash, permissionSnapshotHash, pendingIssuanceRef, respondedPendingRevision, expiresAt, idempotencyKey`。无 owner/app/principal。`permissionSnapshotHash` 只许 CTR-061 HAND `hash` 形（`sha256:`+64 小写 hex）；Host 只验形，不 `revalidate`。`expiresAt` = 10-001 canonical UTC（Pending 的 expiry）。`idempotencyKey` = Host safe-ASCII UTF-8 `1..256`，`^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`。Host 用 handshake attested `owner_digest`（= `ownerNamespaceDigest`）重算 digest 后 INSERT。

**idempotency scope：** `owner_digest \0 key`（**不含** epoch，否则重启假二次 mint）。同 key 同绑定 replay 同行；换绑定 `GRANT_IDEMPOTENCY_CONFLICT`。每 owner 最多 16384 行。

**inspect 18 键 snapshot：** `schemaVersion, grantVersion="authorization-grant-v1", ref, ownerNamespaceDigest, sessionRef, operationRef, effectRef, effectClass, capability, implementationRef, inputHash, permissionSnapshotHash, pendingIssuanceRef, respondedPendingRevision, expiresAt, channelProofDigest, nonceConsumed, status`。`status` 只 `active|revoked`。禁止回显 nonce 原料、owner 正文、path、canonical input。

**revoke：** 闭集 `schemaVersion, ref, idempotencyKey`。active→revoked；已 revoked 回放。

**SQLite 表** `authorization_grants`（`prologue-storage`，`open(path)` 后仍在）。`reject_reserved_kind` 增加 `authorization-grant`。generic commit/list = `RUNTIME_OPTIONS_INVALID`。禁止 HashMap / 003-A-E。列即上列绑定 + `runtime_instance` + `host_instance_epoch` + `nonce_digest` + `nonce_consumed` + `status` + issue fingerprint。**不是** 10-004 pair 表。

**consume 比较：** attested owner；当前 epoch=行 epoch；status=active；expiry（Host `wall_time_ms` vs UTC）；通道 check；`effect_id`/`effect_revision`/`input_hash` 与 beginDispatch 期望；然后 nonce 0→1。

**lookup**（13-004 现有缝 `(grant_id, revision)`）：通道 check + active + nonce 已消费 + 同 epoch + 未过期。失败保持 `FILE_POLICY_DENIED`。13-004 禁止造表。

**command 码点序：** `authorization_grant_inspect_v1` / `issue` / `revoke` 插在 `atomic_list_v1` 与 `clock_sample_v1` 之间。capability `authorization-grant@1` 插在 `CAPABILITY_COMMANDS` **最前**（`authorization-` < `authorized-`）。ACL 只含三 `allow-authorization-grant-*-v1`，与 default16/root4/receipt3/relation4/file-read4/file-write2/sandbox4/network4/fence3 pairwise disjoint。

**retry / recovery：** `retry∈{never,same_input,after_restart}`；`recovery∈{fix_input,reopen_runtime}`。禁止抄 PolicyReceipt `re_evaluate`。

| code | retry | recovery |
|---|---|---|
| `GRANT_INPUT_INVALID` | `never` | `fix_input` |
| `GRANT_NOT_FOUND` | `never` | `fix_input` |
| `GRANT_REVOKED` | `never` | `fix_input` |
| `GRANT_MISMATCH` | `never` | `fix_input` |
| `GRANT_EXPIRED` | `never` | `fix_input` |
| `GRANT_NONCE_CONSUMED` | `never` | `fix_input` |
| `GRANT_IDEMPOTENCY_CONFLICT` | `never` | `fix_input` |
| `GRANT_STALE` | `never` | `reopen_runtime` |
| `GRANT_AUTHORITY_INVALID` | `never` | `reopen_runtime` |
| `GRANT_UNAVAILABLE` | `after_restart` | `reopen_runtime` |
| `GRANT_PROTOCOL_INVALID` | `after_restart` | `reopen_runtime` |

### 4.4 禁止替代

JS Map / AtomicStore 当 Grant 表；005 receipt / Pending event / App callback 当通道证明；发明 `response-channel` kind；caller `sha256:` / `publication` 当 snapshot hash；先 fence 再 prepare；expiry=reprepare；public 构造 Grant；把 10-003 / 12-005 / 03-012 / 13-004 / 10-004 标 ready；新建 `003-D`。

## 5. Contract

本页消费 CTR-ITEM-10-000 / 003 / 004 / 005 / 006 / 061 与 02-029 IDs，并新增下列两条。candidate service surface 仍是 `EffectPipeline.prepare` + `respondPending` 的 adjust/expiry/allow 边。`beginDispatch` / `commitReceipt` 仍分别归 003-A 与 10-004。

**稳定错误（已有）：** `PENDING_*`、`EFFECT_*`、`IDEMPOTENCY_CONFLICT`、`EFFECT_DISPATCH_UNKNOWN`。Grant 十一码见 §4.3。`HOST_*` 仍 ITEM-02 owner。

**版本：** service schema `1`。改通道 tag / 把 receipt 当证明 / 加 `response-channel` kind / 把 lookup/consume 做成 JS command 均 breaking。

### CTR-ITEM-10-062

**Surface：** `packages/sdk/src/agent/domain/grant-response-channel.ts#computeGrantResponseChannelProofV1` 与 `checkGrantResponseChannelProofV1`。无 public export。无 `ExactRef<"response-channel">`。

**输入 / 输出：** compute 闭集 `{schemaVersion, ownerNamespaceDigest, sessionRef, operationRef, pendingIssuanceRef, respondedPendingRevision}` → 冻结 `GrantResponseChannelProofV1`。check 闭集 `{schemaVersion, proof, expected}`（`expected` 五键同 compute）→ `{status:"ok"}` 或 `GRANT_MISMATCH`。Host 不信 JS digest，INSERT/consume/lookup 必须按同一公式重算。

**稳定错误：** `GRANT_INPUT_INVALID`、`GRANT_MISMATCH`。本条不发 `PENDING_*` / `FENCE_*` / `GRANT_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-10-039`。Host 表与 13-004 lookup 消费 check。Mock 不能证明跨重启 SQLite。不要占用 `FX-ITEM-10-002` / `FX-ITEM-10-003` / `FX-ITEM-10-036`。不要冻 10-004 / 12-005。

**版本：** `1`。改 tag / FRAME 序 / 把 005 receipt 当证明 / 发明 `response-channel` kind / 标 10-004 ready 为 breaking。

### CTR-ITEM-10-063

**Surface：** `AuthorizationGrantPort` + `createTauriAuthorizationGrantPort` + 三 Tauri command（02-029 字面）+ `prologue-storage` 表 + crate-internal `consume_authorization_grant_nonce` + 现有 `lookup_authorization_grant(grant_id, revision)`。无 public export。无 `PrologueHost` field。无第四 JS command。

**输入 / 输出：** issue 十三键 / inspect 两键 `{schemaVersion,ref}` / revoke 三键 → 十八键 snapshot。consume：`{grant_id, revision, expected effect id/revision, expected inputHash, now_wall_ms}` → nonce 0→1。lookup 失败映射 `FILE_POLICY_DENIED`。

**稳定错误：** §4.3 十一码 + 003-A-D 同形 retry 表 + existing `HOST_*`。13-004 只见 `FILE_POLICY_DENIED`。

**Mock / 消费方：** focused `FX-ITEM-10-039` + future plugin 47/15（accepted 仍 44/14）。13-004 只消费 lookup。Mock 不能证明 ACL / 跨重启 / epoch。不要冻 10-004 / 12-005 / 03-012 / 13-004。

**版本：** `1`。第四 command / Host field / JS consume / 绑 10-004 pair 表 / process-private Grant 表为 breaking。本页产品 accepted 前不得把 47/15 写成 accepted。

## 6. 行为与边界

产品 allowlist（**仅**页首同为 `ready/ready` 后可写；当前 blocked = 写 0）：

```text
packages/sdk/src/agent/domain/grant-response-channel.ts
packages/sdk/src/agent/domain/authorization-grant-intent.ts
packages/sdk/src/agent/ports/authorization-grant-port.ts
packages/sdk/src/host/tauri/authorization-grant.ts
packages/sdk/src/agent/application/effect-service.ts
packages/sdk/src/agent/application/pending-service.ts
packages/sdk/src/host/contract.ts
packages/sdk/src/host/manifest.ts
packages/sdk/src/host/tauri/bridge.ts
packages/sdk/src/host/tauri/adapter.ts
packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
packages/sdk/test/item-10/p0/grant-response-channel.test.ts
packages/sdk/test/item-10/p0/authorization-grant-port.test.ts
packages/sdk/test/fixtures/item-10/grant-response-channel.v1.json
crates/prologue-host-contract/src/lib.rs
crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json
crates/prologue-host-contract/tests/protocol_v1.rs
crates/prologue-host-tauri/build.rs
crates/prologue-host-tauri/permissions/authorization-grant.toml
crates/prologue-host-tauri/permissions/autogenerated/commands/authorization_grant_issue_v1.toml
crates/prologue-host-tauri/permissions/autogenerated/commands/authorization_grant_inspect_v1.toml
crates/prologue-host-tauri/permissions/autogenerated/commands/authorization_grant_revoke_v1.toml
crates/prologue-host-tauri/permissions/autogenerated/reference.md
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/src/authorization_grant.rs
crates/prologue-host-tauri/tests/plugin_contract.rs
crates/prologue-host-tauri/tests/item_10_authorization_grant.rs
crates/prologue-storage/src/lib.rs
crates/prologue-storage/src/sqlite.rs
crates/prologue-storage/src/atomic.rs
crates/prologue-storage/src/authorization_grant.rs
```

禁止改 `permissions/default.toml`、10-001 / 10-002 产品、003-A-A/C 产品、`policy/domain`、012 execute。禁止占用 `FX-ITEM-10-002` / `FX-ITEM-10-003` / `FX-ITEM-10-038`。fixture `FX-ITEM-10-039`。

- 只有 `prologue-host:default`：三 grant command 在 handler/mint 前 deny。
- 显式 `prologue-host:authorization-grant` 且 advertised：三 command 可达；不自动获得 receipt/fence/file-write。
- 重启后 inspect 仍能重算 digest；unconsumed consume/lookup = `GRANT_STALE`。004-H 仍 `re-evaluate`。
- N/A secret。无 JS `Date` 当权威。日志不得含 nonce 原料、owner 正文、path。

## 7. 验收

本页通过标准是设计完整且 **仍然 blocked**：

- [x] prepare / adjust / expiry / unknown 控制顺序已写
- [x] `BLOCK-10-003-01` 关闭
- [x] `BLOCK-10-003-02` 关闭：通道证明闭集 type/check 已冻；Grant mint 经 02-029 IDs；nonce consume crate-internal
- [x] 未发明 `ExactRef<"response-channel">`；005-D/TIME / Pending event / App callback 已点名排除
- [x] 页首 `ready/blocked`（pair persist 仍开，不另建 ledger）
- [ ] 不得 `ready/ready`，直至 10-004 pair persist **accepted**
- [ ] 不得把 003-A / 12-005 / 03-012 / 13-004 / 10-004 整页标 ready
- [ ] 不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`

页首仍 blocked 时 **禁止**跑产品测试。未来 `ready/ready` 后 focused：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/grant-response-channel.test.ts packages/sdk/test/item-10/p0/authorization-grant-port.test.ts
cargo test -p tauri-plugin-prologue-host --test item_10_authorization_grant -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

`grant-response-channel.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-10-039",contractVersion:1,cases:[...]}`。至少：合法 allow 通道 digest 与独立 FRAME+SHA 相等；`pendingIssuanceRef.revision≠1` 非法；extra `callback`/`receipt`/`event` 非法；caller `digest` extra 非法；check 改 session 为 `GRANT_MISMATCH`；005-D 五键对本刀非法。不把字面 digest 写进 fixture。

## 8. 失败与恢复

需要改 10-001 edge、发明 `response-channel` kind、把 005 receipt 当证明、用 Grant 表冒充 pair persist、自动 replay、把 10-003 / 12-005 / 03-012 / 13-004 / 10-004 整页标 ready、改已验收 10-002 产品、或在本页仍 blocked 时写 Host 产品时停止 `contract_review`。

## 9. 开工顺序

1. 本页保持 `ready / blocked`。不得 `ready/ready`。不得新建 `003-D`。
2. `BLOCK-10-003-02` 已关。通道证明与 Grant 列以本节为准。
3. 10-004 pair persist **accepted** 之前，执行状态保持 `blocked`；产品 allowlist 写次数 = 0。
4. 10-004 pair persist accepted 后，主 Session 才得把执行状态改为 `ready`，一次领取 §6 allowlist。
5. 不得占用 `010-H` / `004-AO` / `012-G`。不得占用 `FX-ITEM-10-002`、`FX-ITEM-10-003`、已验收 003-A～C / 004-A～P / 005-A～C / `FX-ITEM-10-038` fixture。
