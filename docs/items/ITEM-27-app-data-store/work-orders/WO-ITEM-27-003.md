# WO-ITEM-27-003 — AppData typed record CAS application boundary

> 本文件是 ACT-003 的唯一任务书。公共事实以 Contract `1.0.0-draft.5` §0.3 与 Behavior §1.4–1.5 为准；本页只冻结切片范围、allowlist、argv 与非目标。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-003` |
| Design anchor / revision | `app-data-record-cas-v1` / `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | ITEM-27 Contract `1.0.0-draft.5` §0.3 / CTR-003/009；Behavior §1.4–1.5 |
| 前置 | `WO-ITEM-27-001` `done/accepted`（`635d56e`）；`WO-ITEM-27-002` `done/accepted`（`3431587`）；`WO-ITEM-05-002-C` `done/accepted`（`d919d29`） |
| 迁移分类 | `借鉴 + 全新实现`；Adeptify CAS/idempotency 只作行为参考，vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 23/23；allowlist tsc 0；Domain 99/99；registry 23/23。fresh review Blocker/P1=`0/0`。无 Host 新权威、无 Operation/event。

## 0. Blockers

| Blocker | 状态 | 事实 |
|---|---|---|
| `BLOCK-27-003-01` 直接前置 | **closed** | WO-001 Domain 八函数与 §0.1.9.6 hex 已 accepted。WO-002 registry 派生 `registered\|ready` 已 accepted。本切片只消费 ready collection，不改 Domain 四文件、不改 registry 四文件 |
| `BLOCK-27-003-02` Host AppData authority / record persist | **closed** | Contract §0.3：record 落盘是 generic `AtomicStorePort` 普通 consumer kind `app-data-record`，与 `ExactRef<"app-data-record">` 对齐。不是新 Host command、不是 reserved-kind fence、不是 `AppDataCommitPort`。tombstone envelope 存成 **live** AtomicStore value；禁止 `commit(null)`。list 只消费 Host 一个 raw page + cursor。测试仍用 `createAtomicStoreKernel` + `createVirtualClock` |
| `BLOCK-27-003-03` Operation / event | **closed** | Contract §0.3：003 不创建 ITEM-04 Operation、不 append event（与 002 相同）。`CTR-ITEM-27-008` 留后继。不改 ITEM-04，不要求 session-less `app_data` payload |
| `BLOCK-27-003-04` compiled-schema instance 校验 | **closed** | `WO-ITEM-05-002-C` `done/accepted`：`validateJsonValueAgainstCompiledSchemaV1`。Application 只走该 seam；Domain 仍只 import kernel compiled-schema，不解释 keyword |
| `BLOCK-27-003-05` factory / codec / fixture | **closed** | Contract §0.3.3–0.3.7：`createAppDataRecordService`、codec/preimage、list 窗口、错误映射、`FX-ITEM-27-009` 21 行。成功 hex 只抄 §0.1.9.6 `CMD-01`/`CMD-02`/`REC-01`/`REC-02`/`REC-03`。无 UNCOMPUTED |
| `BLOCK-27-003-06` AppDataCommitPort / Host adapter | **out of scope** | `CTR-ITEM-27-005` / ACT-008。003 不得发明该 Port，也不得等 008 |
| `BLOCK-27-003-07` SecureContent / mixed body | **out of scope** | ACT-004。只允许 `dataClass=metadata` 且 `secureBody.presence=absent` |
| `BLOCK-27-003-08` quarantine / repair / migration | **out of scope** | Domain 已有 reducer；生产 quarantine API 与 fence 归后继。`NEG-07` 只允许 test-only plant |
| `BLOCK-27-003-09` collection delete / reference truth | **out of scope** | 与 WO-002 相同，归 WO-007。禁止 `createNoActiveReferenceTruthAdapter` |
| `BLOCK-27-003-10` public / factory / batch | **out of scope** | `runtime.appData`、conformance factory、atomic batch 分别归 009 / 010 / 005 |
| `BLOCK-27-003-11` ITEM-12 data capability | **N/A** | Capability/target 只有 path/process/network/tool。003 只遵守 CTR-12-009：不签发 PolicyReceipt，不把 Admin/AtomicStore 行当 policy 权威 |

## 1. 功能与目标

交付 ready collection 上的 typed create/get/list/update/delete CAS。用户得到 detached envelope / mutation receipt / 一页，或同形安全错误。非法输入在 Store commit 前零 mutation；same-key replay 不增 revision；跨 owner / 缺席不得泄漏存在性。

本切片不让 `runtime.appData` 可用，不声称 Host 加密、跨进程 durability、atomic batch 或 Mock 安全证据。

## 2. 必要背景与系统边界

| 前置 | 本任务只消费 |
|---|---|
| WO-001 `635d56e` | Domain command / reduce / visibility。不改四文件 |
| WO-002 `3431587` | registry `get`/`inspect` 判定 `ready`。不改 registry 四文件，不 invoke attachment |
| ITEM-02 AtomicStore + Clock | 经 §0.3 generic `AtomicStorePort` kind `app-data-record`。测试用 `createAtomicStoreKernel` + `createVirtualClock`。`inputFingerprint` 用 `computeAtomicCommitFingerprint` |
| ITEM-05 `d919d29` | Application `import { validateJsonValueAgainstCompiledSchemaV1 } from "../../function/domain/compiled-schema-validation.js"`。Domain 仍只 import kernel compiled-schema |
| ITEM-06 | 只经 registry 读 collection。不把 record 写入 Admin |
| ITEM-04 / ITEM-12 | 003 不创建 Operation、不 append event。不改这些 Item |

明确不做：Host command/capability/reserved kind、`AppDataCommitPort`、secure stage、batch、migration 持久态、collection delete、Operation/event、public/composition/API Report、Rust、conformance factory、`Date`/`random` 业务时钟、生产 quarantine/repair API。

## 3. 架构位置与调用链

```text
future public facade（WO-009；本 WO 不存在）
→ AppDataRecordServiceV1（本 WO）
   ├─ registry get/inspect（WO-002；必须 ready）
   ├─ validateJsonValueAgainstCompiledSchemaV1（ITEM-05）
   ├─ Domain canonicalize / reduce / visibility（WO-001）
   └─ generic AtomicStorePort kind=app-data-record（§0.3）
→ detached receipt / envelope / page / 安全错误
→ 零 Operation / 零 event / 零 SecureContent
```

- `record-store-codec.ts`：`createAppDataRecordEnvelopeCodecV1`、`computeAppDataRecordQueryFingerprintV1`
- `app-data-service.ts`：`createAppDataRecordService` 编排
- `application/errors.ts`：只追加 `APP_DATA_RECORD_NOT_FOUND` / `APP_DATA_CURSOR_INVALID`

禁止 `ports/**`、`public/**`、`crates/**`。

## 4. 技术逻辑

实现必须服从 Contract §0.3 与 Behavior §1.4–1.5。控制顺序：

1. 先 closed-read。`owner` / `runtimeInstanceId` 只来自构造注入。
2. collection 必须是同 owner 的 `ready` 且 `dataClass="metadata"`。`registered` / 缺席 / 跨 owner / tombstone 在 Store 前失败。
3. 只接受 create 无 `secureBody` 键、update 无 `secureAction` 键；Application 自行填 `absent` / `preserve`。
4. metadata 先走 instance seam（limits = `APP_DATA_SCHEMA_COMPILE_LIMITS_V1`），再交给 Domain。
5. get/list 先 `inspectAppDataRecordVisibilityV1`。quarantined：get 为 `APP_DATA_RECORD_QUARANTINED`，list 丢弃该项。tombstone 对 get/list 可见。跨 owner 与缺席同形 `APP_DATA_RECORD_NOT_FOUND`。
6. list 闭集 filter `{schemaVersion:1, collectionRef}` + `limit` + 可选 Host cursor；只投影一个 raw page，禁止跨页填满。
7. CAS：create `expectedRevision=0`；update/delete 等于当前 live revision。conflict 映射 `APP_DATA_REVISION_CONFLICT`。
8. Domain tombstone envelope 必须 `commit` 为 live AtomicStore value；禁止 `commit(null)`。
9. Clock 只来自注入 `ClockPort`。same-key + 同 fingerprint replay 原 receipt。
10. commit 前失败：Store mutation=0。不创建 Operation，不 append event。

禁止：发明 Host capability；Application 直写 Admin record；Domain import Store/Function compiler；silent latest；Memory 成功冒充 Host 加密/跨进程 durability。

## 5. Contract

见 §0.3.3–0.3.7。Item 级 `CTR-ITEM-27-003` 仍是后继 public 目标句。

**Surface：** 内部 `createAppDataRecordService`。构造闭集 `{owner, runtimeInstanceId, store, clock, collections}`。方法：`create` / `get(ExactRef<"app-data-record">)` / `list` / `update` / `delete`。不进入 `@prologue/sdk` / `@prologue/sdk/app-data`。

**输入 / 输出：** ready collection ref、typed metadata、idempotencyKey、exact record ref + expectedRevision。成功值为 `AppDataRecordMutationReceiptV1` 或 detached envelope / 一页；失败为 `AppDataApplicationResult` error 臂。

**稳定错误：** `APP_DATA_RECORD_INVALID`、`APP_DATA_RECORD_NOT_FOUND`、`APP_DATA_RECORD_QUARANTINED`、`APP_DATA_REVISION_CONFLICT`、`APP_DATA_CURSOR_INVALID`、`APP_DATA_COLLECTION_NOT_FOUND`、`APP_DATA_ATTACHMENT_MISSING`、`APP_DATA_MIGRATION_REQUIRED`、`IDEMPOTENCY_CONFLICT`。Store/Clock Runtime 码不改。

**Mock / 消费方：** `FX-ITEM-27-009` + focused test。后继 004 是唯一 secure-body 消费者。

**版本：** application / envelope / list filter schema `1`。kind/codec/preimage、可见性或 owner 注入变化为 breaking/security review。

## 6. 行为与边界

commit 前失败零 mutation；tombstone 仍可读为 Domain envelope；list 稀疏页合法；并发同 id create 只有一个 live revision 1。不发 event。不调用 validator callback。

### 6.1 文件范围

允许：

- `packages/sdk/src/app-data/application/app-data-service.ts`
- `packages/sdk/src/app-data/application/record-store-codec.ts`
- `packages/sdk/src/app-data/application/errors.ts`（仅追加两码 + policy）
- `packages/sdk/test/item-27/app-data-record.test.ts`
- `packages/sdk/test/item-27/fixtures/record-cas-v1.json`

禁止修改 Domain 四文件、registry 四文件（`admin-registration.ts` / `collection-registry-service.ts` / `collection-registry.test.ts` / `collection-registry-v1.json`）、既有 FX-001/003/004/008 hex、`public/**`、`composition/**`、`ports/**`、`testing/**`、`crates/**`、package/barrel/API Report、其他 Item、kernel/Admin/AtomicStore source。Fixture 不得含 secret、绝对路径或新 hex。success fingerprint 只抄 §0.3.7 五条。

## 7. 验收

正向：`CAS-01` create → live rev1，CMD-01 / REC-01；`CAS-02`/`CAS-03` get/list 同一 fingerprint；`CAS-04` update → CMD-02 / REC-02；`CAS-05`～`07` delete 后 tombstone 可读/可 list，REC-03。

负向：extra key / 非法 metadata 在 commit 前 `APP_DATA_RECORD_INVALID`；registered → `APP_DATA_ATTACHMENT_MISSING`；absent collection → `APP_DATA_COLLECTION_NOT_FOUND`；absent / 跨 owner get 同形 `NOT_FOUND`；quarantined get → `QUARANTINED`；坏 cursor → `APP_DATA_CURSOR_INVALID`；tombstone 上再 create → `RECORD_INVALID`。

边界：`BND-01` limit>maxPageSize 失败。

恢复：same-key replay 原 receipt；same-key 异 metadata → `IDEMPOTENCY_CONFLICT`。

并发：`CON-01` 同 id 两个 create 只有一个 live revision 1。

命令（cwd repository root，timeout 180s，exit 0）：

- `VAL-ITEM-27-005`：`node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-record.test.ts`
- `VAL-ITEM-27-006`：`node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/app-data/application/app-data-service.ts packages/sdk/src/app-data/application/record-store-codec.ts packages/sdk/src/app-data/application/errors.ts packages/sdk/test/item-27/app-data-record.test.ts`
- `VAL-ITEM-27-001`：`node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-domain.test.ts`
- `VAL-ITEM-27-003`：`node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/collection-registry.test.ts`

DoD：allowlist 完整；正负/边界/恢复/并发代表场景通过；无 Host 新权威；无 Operation/event/public；success hex 只抄 §0.3.7；fresh scoped review Blocker/P1=0。

## 8. 失败与恢复

验证失败只修本 allowlist 且与 §0.3 一致的缺陷。若必须改变 public/Port/Host capability、ITEM-06 generic、ITEM-05 validator Contract、Domain preimage 或文件 owner，停止并回到 contract review。完成后交给 WO-004；本 WO 不更新 roadmap，不 stage/commit。

无外部副作用。同一失败两次有目的修正仍不能用 Contract 解释时停止。

## 9. 开工顺序

1. 只读 Contract §0.3、Behavior §1.4–1.5 与本页 allowlist。
2. 写 `record-store-codec.ts`：envelope codec + queryFingerprint；tombstone 仍是 live value。
3. `errors.ts` 只追加两码；写 `app-data-service.ts`。instance 只经 ITEM-05 seam。
4. 手写 `FX-ITEM-27-009`：按 §0.3.7 抄 expected；success fingerprint 只抄那五条。
5. 跑 VAL-005/006/001/003；不得改 kernel/Admin/Domain hex。
