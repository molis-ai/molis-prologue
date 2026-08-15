# WO-ITEM-27-004 — AppData secure stage + header/ref 原子可见提交

> 本文件是 ACT-004 的唯一任务书。公共事实仍以 Contract `1.0.0-draft.5` CTR-ITEM-27-004 与 Behavior §BEH-001/002/003/005/008 为准。本页只登记目标、owner、依赖、精确 blocker 与退出条件。**不得编码。**

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-004` |
| Design anchor / revision | `app-data-secure-record-commit-v1` / `1-blocked` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | ITEM-27 Contract `1.0.0-draft.5` CTR-004/009；Behavior BEH-001/002/003/005/008。**无 §0.4** |
| 前置 | `WO-ITEM-27-001` `done/accepted`（`635d56e`）；`WO-ITEM-27-002` `done/accepted`（`3431587`）；`WO-ITEM-27-003` `ready/done/accepted` |
| 迁移分类 | `借鉴 + 全新实现`；Adeptify Host secure write/inspect/purge/orphan 只作行为参考，vendor copy=`0` |

**当前裁决：不可开始开发。** 001–003 已 accepted，但 CTR-ITEM-02-005 / CTR-ITEM-04-004 / CTR-ITEM-04-005 的 **AppData 可消费缝** 在 accepted source 中不齐。按 ready 规则保持 `incomplete / blocked`。禁止发明 Host command、`app-data@1`、`AppDataCommitPort`、第二 SecureContent 状态机或 ResultResource AppData role。

## 0. Blockers

### 0.1 已关闭

| Blocker | 状态 | 事实 |
|---|---|---|
| `BLOCK-27-004-01` 直接前置 | **closed** | WO-001 Domain 八函数与 `ExactRef<"secure-content">` envelope 已 accepted。WO-002 registry 派生 `ready` 已 accepted。WO-003 generic `AtomicStorePort` kind `app-data-record`、codec、metadata CAS 已 accepted。本切片不得改 Domain 四文件、registry 四文件、003 的 `app-data-service.ts` / `record-store-codec.ts` |
| `BLOCK-27-004-02` SecureContent unpublished stage | **closed** | `WO-ITEM-02-015` `done/accepted`：`beginStage` / `inspectStage` / `publish` / `listUnpublished`。`write()` 仍立刻 active。Tauri 新方法仍 `HOST_COMMAND_MISSING`（015-B），Memory 足够本切片 |
| `BLOCK-27-004-04` Host AppData capability | **closed** | 015 未发明 `app-data@1` / `AppDataCommitPort`。004 只消费 `secureContent` + generic `atomicStore` |

### 0.2 仍阻塞（缺一即不得标 ready）

| Blocker | exact gap | 唯一 owner | 解锁 |
|---|---|---|---|
| `BLOCK-27-004-03` ResultResource 无 AppData role | `ResultResourceKind` = `text\|binary\|json\|multimodal\|evidence`。`beginStage` / `create` 强制 `sessionRef`。Domain `secureBody` 是 `ExactRef<"secure-content">`，不是 `result-resource`。ITEM-04 独占 ResultResource 写入 | ITEM-04 `CTR-ITEM-04-005`；文件 [`packages/sdk/src/session/domain/result-resource.ts`](../../../../packages/sdk/src/session/domain/result-resource.ts)、[`packages/sdk/src/session/ports/resource-store.ts`](../../../../packages/sdk/src/session/ports/resource-store.ts)、[`packages/sdk/src/session/application/resource-service.ts`](../../../../packages/sdk/src/session/application/resource-service.ts) | 本切片 **不得** 写 ResultResource、不得发明 `app-data` kind。若 §0.4 确认 body 只走 SecureContent，本项改为 `out of scope`；否则由 ITEM-04 接受 session-less AppData role。不得猜 |
| `BLOCK-27-004-05` Contract §0.4 | CTR-ITEM-27-004 只有目标句。无 factory、I/O、错误映射、控制顺序、`FX-002` 闭表。`errors.ts` 尚无 `APP_DATA_SECURE_CONTENT_UNAVAILABLE` / `APP_DATA_RECONCILIATION_REQUIRED` | ITEM-27 Contract / Behavior owner（本 WO 不得另写第二份 spec） | 先写入 Contract §0.4 + Behavior §1.6，再把本页改为只冻 allowlist/argv。本页不发明 public API |
| `BLOCK-27-004-06` `FX-ITEM-27-002` | Plan 只登记验收意图 `packages/sdk/test/item-27/fixtures/atomic-batch-crash.json`。无行表、crash 点、expected。该文件名与 ACT-005 batch 共享 | ITEM-27 Plan / Contract fixture owner | §0.4 冻结 **004 专用** crash 行（stage / header commit / unknown header）。005 行不得提前写入。无 UNCOMPUTED、无 candidate 回填 |
| `BLOCK-27-004-07` unknown header 的 reconcile 载体 | CTR-ITEM-27-004 写「Operation 进入 `reconciliation_required`」。accepted Operation 必有 `sessionRef`；kind 虽含 `app_data`，Event payload registry 无 AppData kind。003 / `CTR-ITEM-27-008`：AppData CRUD 不建 Operation、不 append event。`inspectAtomicCommit` 存在，但 003 未把 Store unknown 映射为 AppData reconcile | ITEM-04 `CTR-ITEM-04-002/003/004` 与 ITEM-27 §0.4；文件 [`packages/sdk/src/session/domain/operation.ts`](../../../../packages/sdk/src/session/domain/operation.ts)、[`packages/sdk/src/session/domain/event.ts`](../../../../packages/sdk/src/session/domain/event.ts)、[`packages/sdk/src/host/recovery-inspection.ts`](../../../../packages/sdk/src/host/recovery-inspection.ts) | 二选一，不得猜：① ITEM-04 接受 session-less `app_data` Operation + payload；② §0.4 写明 004 **不** 建 Operation / 不 append event，只返回 `APP_DATA_RECONCILIATION_REQUIRED`，`automatic replay = 0`，不重写 body |

解锁顺序：`05`（§0.4 在 03/07 之间作唯一选择）→ `03` 关或标 out of scope → `07` → `06` 冻 004 行 → 本页 `ready/ready`。`02`/`04` 已关。缺任一缝仍 `blocked`。

## 1. 功能与目标（目标句，未冻实现）

让 ready 的 `secure_content` / `mixed` collection 先在 Host 做 owner/AAD/idempotency stage，再把 record header 与 exact `SecureContentRef` 一次对 get/list 可见。成功：detached envelope 只含 ref，无正文。失败：stage/header 前零 header mutation。crash：只见完整旧 header 或完整新 header。未发布 stage 不可读、可 GC。unknown header → reconcile，自动重放 = 0，不重写 body、不造第二 record。

不激活 `runtime.appData`。不声称 Host 加密/跨进程 durability。Memory 成功不是安全证据。

## 2. 必要背景与系统边界

| 前置 | 本任务只消费 |
|---|---|
| WO-001 `635d56e` | Domain create present `secureBody`；update `replace` / `purge` / `preserve`；`metadata` 禁 present body。不改四文件 |
| WO-002 `3431587` | `get`/`inspect` 判定同 owner `ready`。`dataClass` 必须 `secure_content` 或 `mixed` |
| WO-003 accepted | header 仍走 generic `AtomicStorePort` kind `app-data-record` + 003 codec。metadata 路径保持 `secureBody=absent` / `preserve`。不改 `app-data-service.ts` / `record-store-codec.ts` |
| ITEM-02 `CTR-ITEM-02-005` | **待** unpublished stage。现有 `write` 不是 stage。不发明 Host command |
| ITEM-04 `CTR-ITEM-04-004/005` | 已接受 owner。004 **不** 写 ResultResource、**不** append event，除非 `07` 选 ① |
| ITEM-05 | metadata 与 `secureBodySchema` instance 校验走 `validateJsonValueAgainstCompiledSchemaV1` |

明确不做：Host `app-data@1`、`AppDataCommitPort`、改 Domain / 002 / 003 persist 文件、public facade、batch（005）、migration（006）、purge/export（007）、Rust、conformance factory、生产 quarantine/repair、把 `write()` 冒充 unpublished stage、把 ResultResource 当 `secureBody`。

## 3. 架构位置与调用链（目标；缺缝处停止）

```text
future public facade（WO-009；本 WO 不存在）
→ SecureRecordCommitService（Plan owner：src/app-data/application/secure-record-commit-service.ts）
   ├─ registry get/inspect（002；ready + secure_content|mixed）
   ├─ validateJsonValueAgainstCompiledSchemaV1（ITEM-05）
   ├─ Domain canonicalize / reduce（001）
   ├─ ITEM-02 SecureContent unpublished stage（02 关闭前不存在）
   └─ generic AtomicStorePort kind=app-data-record（003 codec）
→ 可见性：header commit 成功后 get/list 才见新 ref
→ 004 默认零 Operation / 零 event / 零 ResultResource write
```

禁止 `ports/**`、`public/**`、`crates/**`、`host/**`、`session/**`。

## 4. 技术逻辑（不变量；不是可执行算法）

§0.4 关闭前不得把下列步骤写成代码顺序。关闭后必须满足：

1. closed-read。`owner` / `runtimeInstanceId` 只来自构造。命令不接受 `appId`、Store handle、plaintext 回显字段。
2. collection 同 owner、`ready`、`dataClass ∈ {secure_content, mixed}`。`metadata` collection → `APP_DATA_RECORD_INVALID`。`registered` → `APP_DATA_ATTACHMENT_MISSING`。
3. 先校验 metadata / 声明的 body 上限（`maxSecureBodyBytes`，1..65536），再 stage。非法输入：SecureContent=0、Store=0。
4. stage 成功且未发布：AppData get/list 仍是旧 header；不得 `authorizeUse` 该 unpublished ref。
5. Domain next 带 exact `SecureContentRef`（create present / update replace）或 `purge` → absent。header `commit` 一次 CAS。禁止 `commit(null)`。
6. header 成功后 ref 必须可读（走 ITEM-02 已接受的授权读，不把 plaintext 放进 envelope/event/error）。
7. header 前 crash / 取消：header 旧值；stage orphan 可 GC；不自动 destroy key 以外的补偿写。
8. header 结果 unknown：`APP_DATA_RECONCILIATION_REQUIRED`（或 `07` 选中的 Operation 态），automatic replay = 0，不重写 body，不创建第二 record。
9. same-key + 同 fingerprint replay 原 receipt；异输入 `IDEMPOTENCY_CONFLICT`。
10. JS / log / fixture 不含 key、plaintext、ciphertext、DEK。Mock 未注入 SecureContent 时 `APP_DATA_SECURE_CONTENT_UNAVAILABLE`。

禁止：用 `SecureContent.write` 代替 unpublished stage；把 ResultResource stage 改绑 AppData；发明 Host capability；unknown 时自动再 commit。

## 5. Contract

消费（只读）：`CTR-ITEM-27-001/003/004/009`；`CTR-ITEM-02-003/005`；`CTR-ITEM-04-004/005` 作为 owner 边界；`CTR-ITEM-05` instance seam。

产出（§0.4 关闭前不冻签名）：内部 `createAppDataSecureRecordCommitService`。目标方法：secure create / update replace / update purge。get/list/delete 仍用 003。不进入 `@prologue/sdk`。

稳定错误（目标，未写入 `errors.ts`）：003 集合 + `APP_DATA_SECURE_CONTENT_UNAVAILABLE` + `APP_DATA_RECONCILIATION_REQUIRED`。`message===code`。absent / 跨 owner 同形 `NOT_FOUND`。

版本：application schema `1`。改变 unpublished 语义、CAS 或 owner 注入为 breaking/security review。

## 6. 行为与边界

适用：BEH-001 正常 header/ref；BEH-002 deny 在 stage 前；BEH-003 取消留下 orphan；BEH-005 只恢复完整旧/新；BEH-008 无正文泄漏。N/A：atomic batch（005）；key-first purge（007）；public SemVer（009）。

### 6.1 目标 allowlist（未授权写入）

- `packages/sdk/src/app-data/application/secure-record-commit-service.ts`
- `packages/sdk/src/app-data/application/errors.ts`（只追加 004 码 + policy）
- `packages/sdk/test/item-27/secure-record-commit.test.ts`
- `packages/sdk/test/item-27/fixtures/atomic-batch-crash.json`（仅 §0.4 已冻的 004 行）

禁止：Domain 四文件；002 四文件；003 的 `app-data-service.ts` / `record-store-codec.ts`；`public/**`、`composition/**`、`ports/**`、`host/**`、`session/**`、`crates/**`、package/API Report；ITEM-02/04 WO 与 source；roadmap / requirements / architecture。

## 7. 验收（意图；未冻 fixture / argv）

正向：secure/mixed create → live rev1 + present ref；get/list 无 body；replace 换 ref；purge → absent。

负向：metadata collection 夹带 body；超限 body；缺 SecureContent capability；extra key。皆在 stage 前零 mutation。

边界：`maxSecureBodyBytes` 上下限。

恢复：stage 后、header 前 crash → 旧 header + orphan 可 GC；header unknown → reconcile、replay=0、body 不被改写。

并发：同 `expectedRevision` 只有一个新 header。

候选命令（cwd 仓库根，timeout 180s；**blocker 关闭前不得当 DoD**）：

- 目标 focused：`node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/secure-record-commit.test.ts`
- 回归：`.../app-data-record.test.ts`、`.../app-data-domain.test.ts`、`.../collection-registry.test.ts`

DoD（仅 `ready/ready` 之后）：§0.2 全关；§0.4 已写；allowlist 完整；正负/边界/恢复/并发通过；无 Host 新权威；无 ResultResource/Operation 越权；JS 无 key/plaintext/ciphertext/DEK；review Blocker/P1=0。

## 8. 失败与恢复

当前任何产品写入都越界。若必须改变 Host command、ResultResource kind、Domain `secureBody`、003 persist 或 Operation session 规则，停止并 `contract_review`。同一 blocker 两次有目的尝试仍不能用 accepted source 解释时停止。本 WO 不更新 roadmap，不 stage/commit。

## 9. 开工顺序

1. 只读本页 §0 与 named accepted files。不得猜 Host command。
2. ITEM-02 / ITEM-04 / ITEM-27 Contract owner 按解锁顺序关 02/03/05/06/07。
3. 维护者把本页改为 `ready/ready` 并冻 argv。
4. 执行者才改 §6.1。
