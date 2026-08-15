# WO-ITEM-02-015 SecureContent unpublished stage（第一刀）

> 关闭 ITEM-27 `BLOCK-27-004-02` 的最小 Host seam：在 **不改** `write()` `absent→active` 的前提下，给 AppData 一条 owner/AAD/idempotency 的 unpublished stage。本页是唯一任务书。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-02` / `ACT-ITEM-02-015` / `CTR-ITEM-02-005` 增补 |
| Design anchor / revision | `secure-unpublished-stage-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 已完成前置 | `WO-ITEM-02-005` / `005-A` / `008` / `009` / `009-A` / `010` / `014` 均 `done/accepted` |
| 解锁消费者 | `WO-ITEM-27-004` 的 `BLOCK-27-004-02`（本页 accepted 后由主 Session 关闭）；不关 27-004 其余 blocker |
| 明确不解锁 | `WO-ITEM-02-015-B`（Tauri `secure-content@1` 新 command）；`WO-ITEM-12-005`；ITEM-04 ResultResource |
| 迁移分类 | `全新实现`；`write`/key-first/`inspect` 姿势 `借鉴` ACT-005/014。vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 6/6；SecureContent/key-scope/Memory/honesty/FaultHost/Tauri 回归绿；review Blocker/P1=`0/0`。关闭 `BLOCK-27-004-02`。

**可开始开发。** 第一刀只交付 JS Port + Memory backend + FaultHost pass-through + Tauri **诚实缺 command**。不改 `write()` 语义，不加 `app-data@1`，不扩 Recovery companion。

## 1. 功能与目标

让 `secure_content` / `mixed` AppData 能：先 `beginStage` 得到 **unpublished** `ExactRef<"secure-content">`；header 提交前该 ref **不可** `authorizeUse`；`publish` 在 **同一 revision** 把状态改为 active 后才可签发 token；未发布 orphan 可 `listUnpublished` + 既有 `destroy` GC。

用户结果：

- `write()` 仍是 `absent → active revision 1`（凭据/Session 路径零漂移）。
- `beginStage` 成功：revision **1**、`inspectStage.state="unpublished"`、`authorizeUse`=`KEY_NOT_FOUND`、token=0。
- `publish` 成功：同一 `id`+`revision`、`state="active"`，随后 `authorizeUse` 与 accepted 005 同形。
- header 前 crash：header 仍旧；unpublished 仍在；可用 `listUnpublished` 找到后 `destroy`。
- JS / IPC / error / fixture / log 无 key、plaintext、ciphertext、DEK。Memory `securityEvidence="none"`。

### 1.1 非目标

- 不改 `write()` / `provisionKeyScope` / token TTL / Keychain / AEAD。
- 不新增 Host command、ACL、`secure-content@1` wire、capability 计数；Tauri 四新方法必须 `HOST_COMMAND_MISSING` 且 IPC=0。
- 不加 `inspectSecureStage` / `inspectSecurePublish` 到 `MutationRecoveryInspectionPort`（015-B）。
- 不发明 `app-data@1`、`AppDataCommitPort`、ResultResource role、plaintext read/export。
- 不改 ITEM-27 产品文件、package/API Report、roadmap。

## 2. 必要背景与系统边界

accepted `SecureContentHostPort` 只有四方法；`write` 立刻 active，27-004 不能做「先 stage 再 header」。014 的 orphan authority 是 ResultResource，**禁止**复用。Response-loss 走与 `write` 相同的 same-input replay，不扩 009-A companion。

| Current source | 只消费 |
|---|---|
| `host/contract.ts` `SecureContentHostPort` | 在末尾 **追加** 四方法；既有四方法字节级语义不变 |
| `host/secure-content.ts` | 复用 `isValidAad` / `isValidIdentifier` / SecretIngress copy+zeroize |
| `testing/memory-host.ts` fake backend | `write` 记录标 `active`；新记录可标 `unpublished` |
| `testing/fault-host.ts` | 新方法 exact pass-through；仍只拦 `destroy` |
| `host/tauri/adapter.ts` | 新方法零 IPC |

Adeptify 无 unpublished SecureContent stage。classification=`全新实现`。

## 3. 架构位置与调用链

```text
ITEM-27 SecureRecordCommitService（本 WO 不写）
→ SecureContentHostPort.beginStage({owner,aad,secret,idempotencyKey})
→ inspectStage / listUnpublished（header 前）
→ AtomicStore header CAS（003；本 WO 不写）
→ publish({owner,ref,expectedRevision,idempotencyKey})
→ accepted authorizeUse（仅 active）
→ 失败/orphan：accepted destroy
```

| 模块 | 职责 | 禁止 |
|---|---|---|
| `host/contract.ts` | 追加四方法 + inspect/list 类型 | 改 write 签名 |
| `host/secure-content.ts` | closed 校验、copy/zeroize、backend 8 方法 | JS 加密、改 write 路径 |
| Memory fake backend | unpublished/active 状态 | 当安全证据 |
| FaultHost | pass-through 四新方法 | 拦 stage/publish |
| Tauri adapter | `HOST_COMMAND_MISSING` | 猜 command 名 |

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-02-runtime-host-storage/contract.md
docs/items/ITEM-02-runtime-host-storage/behavior.md
docs/items/ITEM-02-runtime-host-storage/plan.md
docs/items/ITEM-02-runtime-host-storage/README.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-015.md
packages/sdk/src/host/contract.ts
packages/sdk/src/host/secure-content.ts
packages/sdk/src/testing/memory-host.ts
packages/sdk/src/testing/fault-host.ts
packages/sdk/src/host/tauri/adapter.ts
packages/sdk/test/fixtures/item-02/secure-unpublished-stage-v1.json
packages/sdk/test/item-02/secure-unpublished-stage.contract.test.ts
```

定点回归（只加新方法断言，不改旧 case expected）：`secure-content.contract.test.ts`、`secure-key-scope.contract.test.ts` 若锁死 exact-4 method set。禁止 `crates/**`、ITEM-27、package/API、manifest/ACL、recovery-inspection.ts。

方法顺序 **append-only**：`provisionKeyScope, write, authorizeUse, destroy, beginStage, inspectStage, publish, listUnpublished`。

```ts
beginStage({owner,aad,secret,idempotencyKey}) → {ref,digest}
inspectStage({owner,ref}) → {schemaVersion:1, state:"unpublished"|"active"|"destroyed"|"unknown", ref}
publish({owner,ref,expectedRevision,idempotencyKey}) → {ref,digest}
listUnpublished({owner,limit}) → {schemaVersion:1, refs: ExactRef<"secure-content">[]}
```

状态（`write` 不变）：

```text
absent --write--> active rev 1
absent --beginStage--> unpublished rev 1
unpublished --publish(expectedRevision=1)--> active rev 1   // 同 id、同 revision
unpublished|active --destroy--> destroyed rev+1
unpublished --authorizeUse--> KEY_NOT_FOUND
```

规则：

1. `beginStage` 输入与 `write` 相同闭集/AAD/1..65536 plaintext。ledger `(ownerDigest,"secure-stage",idempotencyKey)`；fingerprint domain `prologue-secure-content-stage-v1\0` + ownerDigest + AAD bytes + plaintext bytes。same-key/same-fp replay 原 `{ref,digest}`；异 fp=`IDEMPOTENCY_CONFLICT`；destroyed 不复活。
2. `publish` 只接受 **同 owner、content kind、unpublished、expectedRevision===durable revision**。成功不改 revision。ledger `(ownerDigest,"secure-publish",idempotencyKey)`；fp domain `prologue-secure-content-publish-v1\0` + ownerDigest + ref.id + expectedRevision decimal。already-active（含 `write()` 产出）、key_scope、destroyed、mismatch、跨 owner 一律 `KEY_NOT_FOUND` 且 mutation=0。
3. `inspectStage`：跨 owner / missing / 错 revision / key_scope → `unknown`（无存在性 oracle）。同 owner content：unpublished/active/destroyed。不读 Clock、不 mint token。
4. `listUnpublished`：`limit∈[1,200]`；只返回该 owner、content、`!destroyed`、unpublished 的 ref 拷贝，按 `id` UTF-16 升序；无 ciphertext。非法 limit=`RUNTIME_OPTIONS_INVALID`。
5. `destroy` 对 unpublished 与 active 同形（key-first）。`provision`/`write` 回归零漂移。
6. Boundary：backend/Port exact 8 data methods；单次 invocation ≤1 backend call；invalid=`RUNTIME_OPTIONS_INVALID`；transport reject=`HOST_TRANSPORT_UNAVAILABLE`；malformed=`HOST_RESPONSE_INVALID`。plaintext transport `finally` zeroize。
7. Tauri 四新方法：`HOST_COMMAND_MISSING`，不 `invoke`。Memory 成功不是 Keychain 证据。

## 5. Contract

### CTR-ITEM-02-005

- **Surface：** 既有 `SecureContentHostPort` / `createSecureContentBoundary`；本切片在末尾追加 `beginStage` / `inspectStage` / `publish` / `listUnpublished`。不新增 public export、capability、command。
- **输入 / 输出：** `beginStage` 与 `write` 同形输入，输出 unpublished `ref.revision===1` + receipt digest。`inspectStage` 输出闭集 `{schemaVersion:1,state,ref}`。`publish` 输入 `{owner,ref,expectedRevision,idempotencyKey}`，输出同一 revision 的 active `{ref,digest}`。`listUnpublished` 输入 `{owner,limit}`，输出 `{schemaVersion:1,refs}`。所有结果 copied/frozen；永无 plaintext/key/ciphertext。
- **稳定错误：** 沿用 `RUNTIME_OPTIONS_INVALID`、`RUNTIME_NOT_READY`、`RUNTIME_IDENTITY_REJECTED`、`HOST_COMMAND_MISSING`、`HOST_TRANSPORT_UNAVAILABLE`、`HOST_RESPONSE_INVALID`、`SECURE_CONTENT_UNAVAILABLE`、`KEY_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`PURGE_UNCERTAIN`。不新增 error code。`message===code`。跨 owner 与 unpublished `authorizeUse` 同形 `KEY_NOT_FOUND`。
- **Mock / 消费方：** Memory 与 production 同 Port；Memory `securityEvidence="none"`。直接消费方为未来 27-004；ITEM-03/04 继续只走 `write()`。Tauri 本切片不可 stage。
- **版本：** 增补 CTR-005 / protocol 仍 `1.0`。改变 unpublished→active 同 revision、或把 `write` 改成 stage，为 breaking/security review。

## 6. 行为与边界

适用：BEH-005 同 key replay；BEH-007 unpublished 也可 key-first destroy；BEH-011 无正文；BEH-012 新方法 pass-through；BEH-014 AppData 只消费本 seam；新增 BEH-019。

N/A：真实 Keychain（008）；sandbox（12-005）；多进程（011）。

并发：同 unpublished `expectedRevision` 只有一次 `publish` 成功。取消：boundary 在 backend 前失败则 Host mutation=0；已 stage 的 orphan 不自动 destroy。崩溃：JS 只丢 in-flight；durable 靠 replay / inspect / list。

## 7. 验收

正向：`beginStage`→inspect unpublished→authorizeUse 失败→`publish` 同 rev→inspect active→authorizeUse 成功。`write()` 仍立刻 active。

负向：metadata 式非法 input 在 backend=0；unpublished authorizeUse；publish `write()` ref；跨 owner inspect=`unknown`。

边界：`limit` 0/201；plaintext 0/65537；private 额外不在本切片。

恢复：beginStage 后、publish 前 → list 含该 ref 且 header 路径看不到（本 WO 不写 header）；same-input replay 原 receipt。

并发：两个 publish 同 expectedRevision 仅一成功。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-02/secure-unpublished-stage.contract.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-02/secure-content.contract.test.ts packages/sdk/test/item-02/secure-key-scope.contract.test.ts
corepack pnpm exec tsc -p packages/sdk/tsconfig.json --noEmit
node scripts/check-docs.mjs
git diff --check -- docs/items/ITEM-02-runtime-host-storage packages/sdk/src/host/contract.ts packages/sdk/src/host/secure-content.ts packages/sdk/src/testing/memory-host.ts packages/sdk/src/testing/fault-host.ts packages/sdk/src/host/tauri/adapter.ts packages/sdk/test/item-02/secure-unpublished-stage.contract.test.ts packages/sdk/test/fixtures/item-02/secure-unpublished-stage-v1.json
```

DoD：页首 `ready/ready`；`write()` 回归绿；四新方法 Memory 行为如上；Tauri 新方法无 IPC；无新 error code / command；JS 无 key/plaintext/ciphertext/DEK；review Blocker/P1=0。

## 8. 失败与恢复

若必须改 `write()` 语义、新增 Host command 名、或把 unpublished 做成 ResultResource，停止并 `contract_review`。同一 blocker 两次有目的尝试仍不能用 accepted source 解释时停止。回滚只涉及本 allowlist。不 stage/commit、不改 roadmap。

## 9. 开工顺序

1. 确认页首 `ready/ready`，无其他 writer 占 `host/secure-content.ts` / `memory-host.ts`。
2. 先改 Contract/Behavior/Port 类型，再 boundary 8 方法，再 Memory，再 FaultHost/Tauri stub，再 fixture/test。
3. 跑 §7 命令。
4. 主 Session 验收后关 `BLOCK-27-004-02` 并更新 27-004 / roadmap。
