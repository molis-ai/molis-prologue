# WO-ITEM-27-001 — AppData pure domain foundation

> 本文件是本 Work Order 的唯一技术需求书。只实现无 I/O 的 collection/record value objects、canonical identity 与状态机。公共事实以 Contract `1.0.0-draft.3` §0.1 与 Behavior §1 为准；本页只冻结切片范围、allowlist、argv 与剩余 blocker。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-001` |
| Design anchor / revision | `app-data-pure-domain-v1` / `4-fixture-rows` |
| 设计状态 | `ready` |
| 执行状态 | `done` |

**最终验收：`ACCEPT`。** VAL-001 99/99；VAL-002 tsc 绿；review Blocker/P1=`0/0`。hex 抄自 §0.1.9.6，无 candidate 回填。独立切片 [`WO-ITEM-27-001-A`](./WO-ITEM-27-001-A.md) 已验收 `AppDataClass` 三字面。独立切片 [`WO-ITEM-27-001-B`](./WO-ITEM-27-001-B.md) 已验收 `AppDataQuarantinePolicy` 二字面。独立切片 [`WO-ITEM-27-001-C`](./WO-ITEM-27-001-C.md) 已验收 `AppDataRecordState` 三字面。独立切片 [`WO-ITEM-27-001-D`](./WO-ITEM-27-001-D.md) 已验收 `AppDataCollectionState` 9 字面。本页状态不变。不得把 008 / 009 整页标 ready。
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | ITEM-27 Contract `1.0.0-draft.3` §0.1 / CTR-001/009/012；Behavior §1 |
| 迁移分类 | `借鉴 + 适配复用 + 全新实现`；Adeptify CAS/idempotency 与有序 migration step 只作行为参考，vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 | 事实 |
|---|---|---|
| `BLOCK-27-001-01` exact Domain shapes | **closed** | Contract §0.1.1–0.1.4 冻结 envelope、五类 command、reducer、transition、admin projection |
| `BLOCK-27-001-02` schema provenance | **closed** | WO-ITEM-05-002-B `done/accepted`，checkpoint `248041d`。accepted path：`packages/sdk/src/kernel/compiled-schema.ts#validateCompiledJsonSchemaOutputV1`。ITEM-27 只 import 该 kernel path；禁止 type assertion、复制 ITEM-03 `parseCompiledJsonSchema`、调用 `compileJsonSchemaV1` 或信任 caller fingerprint |
| `BLOCK-27-001-03` chain bound | **closed** | bounded suffix + 显式 `migrationBaseSchemaVersion`；version 仍 `1..2147483647`；chain ≤ 64 |
| `BLOCK-27-001-04` quarantine errors | **closed** | 复用 `APP_DATA_RECORD_QUARANTINED`；创建成功不是错误；precedence 见 §0.1.7 |
| `BLOCK-27-001-05` issue-path privacy | **closed** | 允许 structured redacted RFC 6901 path；`message === code` 且无 path |
| `BLOCK-27-001-06` purged handoff | **closed** | 只返回 Domain `tombstone_intent`；不写 Admin、不做跨 Item 事务 |
| `BLOCK-27-001-07` fixture/preimage oracle | **closed** | §0.1.9.6 已写入独立 kernel hex；writer 只抄 literal |
| `BLOCK-27-001-08` source checkpoint | **closed** | HEAD 含 ITEM-05/06 integration checkpoint。工作树 `contract-schema.ts` 为 WO-001-A 五类型 type-only cluster；`canonical-json.ts` 导出 `encodeCanonicalJsonValueV1`；`attachment-registry.ts` 导出 accepted descriptor/registry。08 的“未追踪”陈述已过时 |

全部 blocker 已关闭。页首现为 `ready / ready`。success hex 以 Contract §0.1.9.6 为唯一 literal。

## 1. 功能与目标

交付 AppData 最小可信语义底座：不含产品 DTO 的 typed collection；create/update/delete/quarantine/repair 收敛为 byte-stable command 与不可变 next envelope；非法 schema、版本链、状态边或 revision 在任何 I/O 前被稳定拒绝。

本切片不让 `runtime.appData` 可用，也不声称持久化、加密、跨进程 CAS、Mock parity 或恢复已完成。

## 2. 必要背景与系统边界

| 前置 | 本任务只消费 |
|---|---|
| ITEM-02 WO-001/002-D/003 | `ExactRef` / `OwnerScope` / `deriveOwnerNamespaceDigest` / `sha256Digest`。create revision 0、CAS N+1 只作 Domain 约束。禁止 import `AtomicStorePort` |
| ITEM-05 WO-001/001-A/002-A/002-B | type `CompiledJsonSchemaV1`；`encodeCanonicalJsonValueV1`；accepted kernel `validateCompiledJsonSchemaOutputV1`（checkpoint `248041d`） |
| ITEM-06 WO-001/006/006-A | `validateExactRef` / `canonicalExactRefBytes`；protocol 只抄 `key/version/fingerprint`。不 import registry factory、mutation/delete/tombstone writer |

Adeptify 只借鉴 closed CAS 与有序 version step；不得复制 generic repository / Rust transaction / 物理 delete。

## 3. 架构位置与调用链

```text
future public facade（WO-009；本 WO 不存在）
→ future application（WO-002+）
→ ITEM-27 canonical definition / command / reducer（本 WO）
→ detached frozen value 或 AppDataDomainError
→ I/O count = 0
```

- `collection.ts`：definition / chain / limits / collection fingerprint / collection reducer / Domain admin projection
- `record.ts`：envelope / record reducer / visibility
- `commands.ts`：command union / command fingerprint / expectedRevision binding
- `errors.ts`：本切片 factory/policy；不得复用 Admin error 冒充 AppData error

## 4. 技术逻辑

实现必须整体服从 Contract §0.1 与 Behavior §1，不得另发明第二套字段或 fingerprint。

1. 先 descriptor 读 outer closed object；extra/symbol/inherited/accessor/class/Proxy/`undefined` 立即 `*_INVALID`。
2. compiled schema 只经 ITEM-05 seam 复验后复制。migration chain 按 §0.1.2 校验 base+suffix，不再要求完整 `1→N`。
3. 投影与四个 prefix、`refBinding`、`ownerDigest` 按 §0.1.3。`validateExactRef` / identity 错误必须映射为 AppData error，不得泄漏 Admin/Runtime identity error。
4. Collection reducer 只接受 Behavior §1.1 闭表。`purged` 只带 `tombstone_intent`。
5. Record reducer 只接受 §1.2。quarantined 普通 mutate/可见性 = `APP_DATA_RECORD_QUARANTINED`。
6. 返回值 detached/deep-frozen。Clock 只消费 Application 注入的 `clockMs`。同一纯输入 byte-equivalent。
7. 只签 command fingerprint，不建 idempotency ledger，不选并发 winner。

禁止：`JSON.stringify` / locale sort / `structuredClone`；raw `JsonSchema` 重编；caller fingerprint 自证；records 放进 Admin registry；物理 delete；silent latest；Memory 成功冒充 Host；Domain import Application/Port/Host/Operation/`AtomicStorePort`。

## 5. Contract

### CTR-ITEM-27-001

**Surface：** internal AppData Domain four files only：`errors.ts` / `collection.ts` / `record.ts` / `commands.ts`。不进入 `@prologue/sdk` / `@prologue/sdk/app-data`。

**输入 / 输出：** Contract §0.1.4 的 8 个函数。成功为 detached frozen value；失败为 `AppDataDomainResult` error 臂。

**稳定错误：** §0.1.7 七码。本 WO reducer 不发射 `IDEMPOTENCY_CONFLICT`。

**Mock / 消费方：** hand-authored `FX-ITEM-27-001/003/004` 直接驱动 production 函数。后继 WO-002 Application 是唯一消费者。Mock 不得声称 Host durability。

**版本：** definition / envelope / command / transition schema `1`。state、transition、limits、preimage、quarantine 可见性或 revision 语义变化为 breaking/security review。

## 6. 行为与边界

本切片 I/O=0。失败无 partial envelope。同纯输入 byte-equivalent。不选并发 winner。quarantined 普通访问/mutate 稳定 `APP_DATA_RECORD_QUARANTINED`。purged 只返回 Domain `tombstone_intent`。

### 6.1 文件范围

允许：

- `packages/sdk/src/app-data/domain/errors.ts`
- `packages/sdk/src/app-data/domain/collection.ts`
- `packages/sdk/src/app-data/domain/record.ts`
- `packages/sdk/src/app-data/domain/commands.ts`
- `packages/sdk/test/item-27/fixtures/collection-v1.json`
- `packages/sdk/test/item-27/fixtures/schema-migration-chain.json`
- `packages/sdk/test/item-27/fixtures/corrupt-records.json`
- `packages/sdk/test/item-27/app-data-domain.test.ts`

禁止修改 `public/**`、`composition/**`、`ports/**`、`adapters/**`、`admin-registration.ts`、`testing/**`、`crates/**`、package/barrel/API Report、其他 Item 与任何现有 kernel source。Fixture 必须按 Contract §0.1.9 手写；error expected 与 success hex 以 §0.1.9.6 为准，不得调用 candidate。无 Adeptify 正文、consumer DTO、secret、绝对路径或 raw corrupt value。

## 7. 验收

正向：metadata/secure/mixed definition；empty 与 base→base+2 suffix；全部合法 collection transition；create/update/delete/quarantine/repair；fingerprint permutation。

负向：extra/getter/symbol/inherited/revoked Proxy；raw schema 或 malformed compiled output；data-class mismatch；owner/ref/definition drift；tombstone 复活；quarantined 普通 mutate/可见性。

边界：limits min/max/max+1；chain duplicate/gap/backward/extra；`migrationBaseSchemaVersion` 与 target 差 64 / 65；revision 1 与 `2147483647` 溢出。

恢复：`purge_uncertain` 闭表；quarantine 只输出 digest+bounded issue；非法 transition 无 next。

并发：同 live revision 两条不同 update 只有各自 fingerprint；stale command 稳定 conflict。

命令（cwd repository root）：

- `VAL-ITEM-27-001`：`node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-domain.test.ts`（timeout 180s，exit 0）
- `VAL-ITEM-27-002`：`node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/app-data/domain/errors.ts packages/sdk/src/app-data/domain/collection.ts packages/sdk/src/app-data/domain/record.ts packages/sdk/src/app-data/domain/commands.ts packages/sdk/test/item-27/app-data-domain.test.ts`（timeout 180s，exit 0）

DoD：allowlist 完整；正负/边界/恢复/并发代表场景通过；source 确认 I/O、Date/random、Application/Port/Host/Admin service import 为零；diff 无 public/Host/owner 扩张；fresh scoped review Blocker/P1=0。

## 8. 失败与恢复

验证失败只修本 allowlist 且与 Contract 一致的缺陷。若必须改变 public/Port/Host、ITEM-05 schema、ITEM-06 Admin/attachment、ITEM-02 CAS、state/preimage 或文件 owner，停止并回到 contract review。完成后交给 WO-002；本 WO 不更新 roadmap、不 stage/commit。

无外部副作用。返回前必须完成全部 validation/canonicalization/copy/freeze。同一失败两次有目的修正仍不能用 Contract 解释时停止。

## 9. 开工顺序

1. 只读 Contract §0.1 与 §0.1.9.6 hex。
2. 创建四份 Domain source；只 import `kernel/compiled-schema.js` 做 compiled-schema 复验。
3. 手写三份 fixture：success hex 逐字抄 §0.1.9.6。
4. 跑 VAL-ITEM-27-001/002；不得改 kernel 或用 candidate 生成 expected。
