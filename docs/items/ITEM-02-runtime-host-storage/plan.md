# ITEM-02 Runtime Host Storage Plan

规格版本：`1.0.0-rc.1`。本文冻结 implementation-ready 边界，不是 Work Order；状态只以 SSOT 为准。

## 目标与边界

建立 Runtime 的不可变 App/owner-subject/instance identity、Host protocol `1.0` 协商、namespace 隔离、CAS/物理 journal/lease primitives、SecureContent 与 schema migration fence。Host 是密钥、加密存储和 OS capability 的最终执行边界；JS 不获得 secret 读取 API、裸 SQL、裸路径或任意 invoke。

本 Item 不拥有 canonical domain event：它只拥有 `JournalStore` 的物理 append/read primitive。ITEM-04 唯一拥有 canonical event envelope、sequence、cursor、subscription 与 backpressure；ITEM-24 只消费 event journal 并生成 telemetry/audit projection。

P0 覆盖 `R-01～R-05`、`SEC-01/06`；`R-09` 是独立 P1 多窗口/多进程 conformance slice，不能由 P0 Lease primitive 单测冒充。当前按 SSOT 的 D-02/D-09 推荐值完成设计，仍等待一骏确认：macOS 是 P0 真实 Host，sandbox 强保证由后续 ITEM-12/13 通过 Host capability 实装。

## Prerequisite 与依赖方向

- 实现 prerequisite：CTR-ITEM-01-001（exports）、CTR-ITEM-01-003（integrity）、CTR-ITEM-01-004（build identity）、CTR-ITEM-01-005（testing）；对应 BEH-ITEM-01-001、BEH-ITEM-01-002、BEH-ITEM-01-003、BEH-ITEM-01-005、BEH-ITEM-01-009。
- ITEM-03 消费 CTR-ITEM-02-001、CTR-ITEM-02-002、CTR-ITEM-02-003、CTR-ITEM-02-005、CTR-ITEM-02-006、CTR-ITEM-02-007；ITEM-04 消费 CTR-ITEM-02-001、CTR-ITEM-02-003、CTR-ITEM-02-004、CTR-ITEM-02-005、CTR-ITEM-02-007；ITEM-06 消费 CTR-ITEM-02-001、CTR-ITEM-02-003、CTR-ITEM-02-004。
- ITEM-27 是 typed AppData/application consumer，使用 AtomicStore/SecureContent 机制但拥有自己的 collection/entity/migration semantics；产品实体不进入 ITEM-02。
- ITEM-30 使用 migration/Host conformance evidence 做四消费者 cutover，不得 re-export raw Store/SecureContent/Tauri invoke。
- ITEM-12/13 后续增加 sandbox/authorized-root capability；本 Item handshake 可协商它们，但不实现或模拟。

Pin rule：ITEM-01 prerequisite 只从 `docs/items/ITEM-01-repository-governance/contract.md` / `behavior.md` 解析，本 Item CTR/BEH 只从 `docs/items/ITEM-02-runtime-host-storage/contract.md` / `behavior.md` 解析。每个 Action 写文件前必须把每个 prerequisite ID、source path、声明版本与 SHA-256 写入 action evidence；缺 ID、版本/digest 漂移或仅有相近 ID 时，以 `precondition_failed` 零写入停止。

## 原子 Actions

路径均相对 `/Users/yijunwang/code/prologue`。每个 output 文件只有表中一个 owner。

| Action | 精确 prerequisite | Input | 单一 outcome / output（owner） | Deny scope |
|---|---|---|---|---|
| ACT-ITEM-02-001 | CTR-ITEM-01-001、CTR-ITEM-01-004；CTR-ITEM-02-001；BEH-ITEM-02-002、BEH-ITEM-02-003 | validated runtime options | 写 `packages/sdk/src/kernel/identity.ts`、`packages/sdk/test/item-02/identity.test.ts`；owner ITEM-02；产出 immutable `RuntimeIdentity` 与 namespace digest | 不接受 public `ownerSubjectId` override；不写产品/user entity |
| ACT-ITEM-02-002 | ACT-ITEM-02-001；CTR-ITEM-02-002；BEH-ITEM-02-001、BEH-ITEM-02-002、BEH-ITEM-02-012 | Host protocol constants + required capability set | 写 `packages/sdk/src/host/contract.ts`、`packages/sdk/src/host/manifest.ts`、`packages/sdk/src/host/errors.ts`、`packages/sdk/test/item-02/handshake.test.ts`；owner ITEM-02 | 不实现 optional capability；未知 required capability 不降级 |
| ACT-ITEM-02-003 | ACT-ITEM-02-001；CTR-ITEM-02-003；BEH-ITEM-02-003、BEH-ITEM-02-005、BEH-ITEM-02-006、BEH-ITEM-02-008、BEH-ITEM-02-014 | canonical envelope + typed codec | 写 `packages/sdk/src/storage/atomic-store.ts`、`packages/sdk/test/item-02/atomic-store.contract.test.ts`；owner ITEM-02 | 不暴露 SQL/Record JSON bag；不实现领域 repository |
| ACT-ITEM-02-004 | ACT-ITEM-02-001；CTR-ITEM-02-004；BEH-ITEM-02-006、BEH-ITEM-02-009、BEH-ITEM-02-013 | opaque bytes stream key、lease key、clock | 写 `packages/sdk/src/storage/journal-store.ts`、`packages/sdk/src/storage/lease-store.ts`、`packages/sdk/test/item-02/journal-lease.contract.test.ts`；owner ITEM-02 | 不定义 canonical Event/sequence/cursor/backpressure；这些只归 ITEM-04 |
| ACT-ITEM-02-005 | ACT-ITEM-02-002；CTR-ITEM-02-005；BEH-ITEM-02-005、BEH-ITEM-02-007、BEH-ITEM-02-011、BEH-ITEM-02-012 | `SecretIngress`/opaque ref/AAD/idempotency | 写 `packages/sdk/src/host/secure-content.ts`、`packages/sdk/test/item-02/secure-content.contract.test.ts`；owner ITEM-02 | 无 read/export plaintext；无 JS fallback encryption；不记录 secret length 以外正文 |
| ACT-ITEM-02-006 | ACT-ITEM-02-003、ACT-ITEM-02-004、ACT-ITEM-02-005；CTR-ITEM-02-007；BEH-ITEM-02-004、BEH-ITEM-02-006、BEH-ITEM-02-010 | current/target schema matrix + namespace fence | 写 `packages/sdk/src/storage/schema-migration.ts`、`packages/sdk/test/item-02/schema-migration.test.ts`；owner ITEM-02 | 不自动修复 corrupt data；不运行 external effect；未知 version fail closed |
| ACT-ITEM-02-007 | ACT-ITEM-02-001、ACT-ITEM-02-002、ACT-ITEM-02-006；CTR-ITEM-01-006；CTR-ITEM-02-001、CTR-ITEM-02-006、CTR-ITEM-02-007；BEH-ITEM-01-013、BEH-ITEM-02-001、BEH-ITEM-02-004 | Host + adapters + optional composition plan + lifecycle deadline | 写 `packages/sdk/src/kernel/lifecycle.ts`、`packages/sdk/src/composition/create-runtime.ts`、`packages/sdk/test/item-02/runtime-lifecycle.test.ts`；owner ITEM-02；返回 Runtime capability truth | startup 不发 Provider/Tool/network；required module unavailable 不 ready；不创建领域 service 第二 owner |
| ACT-ITEM-02-008 | ACT-ITEM-02-002、ACT-ITEM-02-003、ACT-ITEM-02-004、ACT-ITEM-02-005、ACT-ITEM-02-006；CTR-ITEM-02-002、CTR-ITEM-02-003、CTR-ITEM-02-004、CTR-ITEM-02-005、CTR-ITEM-02-006、CTR-ITEM-02-007；BEH-ITEM-02-001、BEH-ITEM-02-002、BEH-ITEM-02-003、BEH-ITEM-02-004、BEH-ITEM-02-005、BEH-ITEM-02-006、BEH-ITEM-02-007、BEH-ITEM-02-008、BEH-ITEM-02-009、BEH-ITEM-02-010、BEH-ITEM-02-011 | Rust/TS golden messages + macOS Host | 写 `crates/prologue-host-contract/Cargo.toml`、`crates/prologue-host-contract/src/lib.rs`、`crates/prologue-storage/Cargo.toml`、`crates/prologue-storage/src/lib.rs`、`crates/prologue-host-tauri/Cargo.toml`、`crates/prologue-host-tauri/src/lib.rs`、`crates/prologue-host-tauri/src/handshake.rs`、`crates/prologue-host-tauri/src/storage.rs`、`crates/prologue-host-tauri/src/secure_content.rs`、`packages/sdk/src/host/tauri/bridge.ts`、`packages/sdk/src/host/tauri/adapter.ts`；owner ITEM-02 | 不实现 network/file/command/sandbox；无 generic `invoke(name,payload)` public method |
| ACT-ITEM-02-009 | ACT-ITEM-02-003、ACT-ITEM-02-004、ACT-ITEM-02-005、ACT-ITEM-02-006、ACT-ITEM-02-007；CTR-ITEM-02-001、CTR-ITEM-02-002、CTR-ITEM-02-003、CTR-ITEM-02-004、CTR-ITEM-02-005、CTR-ITEM-02-006、CTR-ITEM-02-007；BEH-ITEM-02-012 | deterministic seed/clock/capability manifest | 写 `packages/sdk/src/testing/memory-host.ts`、`packages/sdk/src/testing/item-02-contract-suite.ts`；owner ITEM-02 | fake manifest 只声明已实现 capability；不声明 Tauri/keychain/durability/sandbox |
| ACT-ITEM-02-010 | ACT-ITEM-02-009；CTR-ITEM-02-003、CTR-ITEM-02-004、CTR-ITEM-02-005、CTR-ITEM-02-006、CTR-ITEM-02-007；BEH-ITEM-02-004、BEH-ITEM-02-005、BEH-ITEM-02-006、BEH-ITEM-02-007、BEH-ITEM-02-008、BEH-ITEM-02-009、BEH-ITEM-02-010、BEH-ITEM-02-011、BEH-ITEM-02-012 | `FX-ITEM-02-005`、`FX-ITEM-02-006`、`FX-ITEM-02-007` fault schedules | 写 `packages/sdk/src/testing/fault-host.ts`、`packages/sdk/test/item-02/runtime-host-parity.test.ts`；owner ITEM-02 | fault injection 不修改 production branches；mock success 不替代 Rust/Host evidence |
| ACT-ITEM-02-011 | P1；ACT-ITEM-02-008；CTR-ITEM-02-004、CTR-ITEM-02-008；BEH-ITEM-02-009、BEH-ITEM-02-015 | 两个独立 Host client/process、virtual monotonic clock、takeover/late-write schedule | 写 `crates/prologue-host-tauri/tests/item_02_multi_process_lease.rs`、`packages/sdk/test/item-02/multi-process-lease.conformance.test.ts`；owner ITEM-02；关闭 R-09 | 不把同进程 fake 当多进程证据；不成为 P0/M2 前置；不引入后台 worker owner |

## Stable fixtures

| Fixture ID | Path | Source / sensitivity / license | Oracle |
|---|---|---|---|
| FX-ITEM-02-001 | `packages/sdk/test/fixtures/item-02/host-handshake-v1.json` | hand-authored protocol messages；无敏感；project-owned | 1.0 compatible；0.x/2.x、duplicate/unknown required capability 全部稳定拒绝 |
| FX-ITEM-02-002 | `packages/sdk/test/fixtures/item-02/owner-isolation-v1.json` | generated IDs；无敏感；project-owned | 相同 entity id 在 app/principal 组合间零可见性；cursor/lease/AAD 不可交换 |
| FX-ITEM-02-003 | `packages/sdk/test/fixtures/item-02/atomic-cas-v1.json` | generated schedule；无敏感；project-owned | create revision=0；同 revision 两 writer 只一成功；重放同 receipt |
| FX-ITEM-02-004 | `packages/sdk/test/fixtures/item-02/secure-content-v1.json` | synthetic secrets；sensitive fixture；project-owned | plaintext 只出现于 ingress buffer；output/log/IPC snapshot 无原文；key-first 后不可解密 |
| FX-ITEM-02-005 | `packages/sdk/test/fixtures/item-02/migration-matrix-v1.json` | hand-authored schema pairs；无敏感；project-owned | same/one-step 支持；unknown/newer/corrupt 明确 fail；无猜测修复 |
| FX-ITEM-02-006 | `packages/sdk/test/fixtures/item-02/crash-fences-v1.json` | generated crash points；无敏感；project-owned | commit/append/migration/purge 每点恢复为完整 old/new 或 declared reconcile，绝无半值 |
| FX-ITEM-02-007 | `packages/sdk/test/fixtures/item-02/lease-race-v1.json` | virtual clock schedule；无敏感；project-owned | lease takeover 后旧 fence 所有写入 `LEASE_LOST` |
| FX-ITEM-02-008 | `crates/prologue-host-contract/tests/fixtures/protocol-v1/` | hand-authored Rust/TS JSON bytes；无敏感；project-owned | Rust encode→TS decode 与反向 byte/canonical value 等价 |
| FX-ITEM-02-009 | `packages/sdk/test/fixtures/item-02/multi-process-lease-v1.json` | generated two-client clock/fence schedule；无敏感；project-owned | simultaneous acquire、renew、expiry/takeover、late commit、clock unsafe 的唯一 holder/fence oracle |

Fixture v1 不原地改 oracle；升级新文件版本。Sensitive fixture 只含 synthetic token，并由 secret scanner 证明不进入 evidence。

## Exact validation

所有命令 `cwd=/Users/yijunwang/code/prologue`；expected exit `0`；无真实 key/network。CI 保存 command metadata 与 stdout digest。

| ID | argv | Timeout | Proves | Evidence |
|---|---|---:|---|---|
| VAL-ITEM-02-001 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-02/identity.test.ts","packages/sdk/test/item-02/handshake.test.ts","packages/sdk/test/item-02/atomic-store.contract.test.ts","packages/sdk/test/item-02/journal-lease.contract.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-02/VAL-ITEM-02-001.json"]` | 180s | CTR-ITEM-02-001、CTR-ITEM-02-002、CTR-ITEM-02-003、CTR-ITEM-02-004；BEH-ITEM-02-001、BEH-ITEM-02-002、BEH-ITEM-02-003、BEH-ITEM-02-005、BEH-ITEM-02-006、BEH-ITEM-02-008、BEH-ITEM-02-009、BEH-ITEM-02-013、BEH-ITEM-02-014 | `artifacts/evidence/item-02/VAL-ITEM-02-001.json` |
| VAL-ITEM-02-002 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-02/secure-content.contract.test.ts","packages/sdk/test/item-02/schema-migration.test.ts","packages/sdk/test/item-02/runtime-lifecycle.test.ts","packages/sdk/test/item-02/runtime-host-parity.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-02/VAL-ITEM-02-002.json"]` | 240s | CTR-ITEM-02-001、CTR-ITEM-02-002、CTR-ITEM-02-005、CTR-ITEM-02-006、CTR-ITEM-02-007；BEH-ITEM-02-004、BEH-ITEM-02-005、BEH-ITEM-02-006、BEH-ITEM-02-007、BEH-ITEM-02-008、BEH-ITEM-02-009、BEH-ITEM-02-010、BEH-ITEM-02-011、BEH-ITEM-02-012 | `artifacts/evidence/item-02/VAL-ITEM-02-002.json` |
| VAL-ITEM-02-003 | `["cargo","test","--locked","-p","prologue-host-contract","-p","prologue-storage","-p","prologue-host-tauri","--","--test-threads=1"]` | 600s | CTR-ITEM-02-002、CTR-ITEM-02-003、CTR-ITEM-02-004、CTR-ITEM-02-005、CTR-ITEM-02-007；BEH-ITEM-02-003、BEH-ITEM-02-005、BEH-ITEM-02-006、BEH-ITEM-02-007、BEH-ITEM-02-010、BEH-ITEM-02-011 | `artifacts/evidence/item-02/VAL-ITEM-02-003.command.json` |
| VAL-ITEM-02-004 | `["corepack","pnpm","exec","tsc","-p","packages/sdk/tsconfig.json","--noEmit"]` | 120s | exact public/port types；owner derivation | `artifacts/evidence/item-02/VAL-ITEM-02-004.command.json` |
| VAL-ITEM-02-005 | `["node","scripts/check-package-integrity.mjs","--scope","item-02","--evidence","artifacts/evidence/item-02/VAL-ITEM-02-005.json"]` | 120s | no secret/raw invoke/Adeptify/unregistered vendor | `artifacts/evidence/item-02/VAL-ITEM-02-005.json` |
| VAL-ITEM-02-006 | `["cargo","test","--locked","-p","prologue-host-tauri","--test","item_02_multi_process_lease","--","--test-threads=1"]` | 600s | P1：CTR-ITEM-02-008；BEH-ITEM-02-015；R-09 real-process contention/takeover/late-fence | `artifacts/evidence/item-02/VAL-ITEM-02-006.command.json` |

## Action failure、partial commit、recovery 与 handoff

| Action group | 未提交失败 | 部分提交 / crash | rollback / reconcile |
|---|---|---|---|
| ACT-ITEM-02-001、ACT-ITEM-02-002 contract/identity | abort，无 runtime 可见状态 | 删除当前 Action 生成文件；API report 不更新 | `revert_patch`；类型/协议变化进入 contract review |
| ACT-ITEM-02-003、ACT-ITEM-02-004 store primitives | abort transaction | recovery 只能观测完整 old/new；sequence/CAS receipt 决定结果 | exact replay 或 `STORAGE_CORRUPT`；不修补半值 |
| ACT-ITEM-02-005 secure content | zeroize ingress，未生成 ref | key 已毁则不可回滚；密文 cleanup pending；write receipt 不确定则 inspect idempotency record | key-first purge；`PURGE_UNCERTAIN` 交人工 reconcile |
| ACT-ITEM-02-006 migration | 未获 fence 不运行 | fence + step receipt 决定 resume；corrupt/unknown version 停止 | forward-only compensation；禁止 schema downgrade |
| ACT-ITEM-02-007 lifecycle | startup 不发布 Runtime | `starting/failed` 无可消费 services；shutdown receipt 列未完成 | 重新 createRuntime；不复用 failed instance |
| ACT-ITEM-02-008 Tauri adapter | adapter registration 原子失败 | Rust/TS protocol receipt 不一致则 Host quarantine | revert adapter patch；Host data 不删除 |
| ACT-ITEM-02-009、ACT-ITEM-02-010 mocks/tests | 不影响 production | fixture/evidence 可重建 | revert test patch；不得改 production 迎合 mock |
| ACT-ITEM-02-011 multi-process lease P1 | 未启动第二 client 则零 owner mutation | current fence receipt 决定 holder；旧 client 不可补写 | 只对账/重开 client；不得降低为同进程 fake |

以下任一情况立即停止并写 `artifacts/evidence/item-02/contract-review.json`：protocol/capability/version 新值、需 public raw storage/secret/invoke、需改变 owner derivation、corrupt data 需要自动修复、或 ITEM-04/24 要求第二 event owner。

Handoff 必须含：scoped diff、完整 CTR/BEH matrix、五个 validation receipts、Rust/TS fixture digests、fault schedule coverage、secret scan、migration matrix、未解决项 `[]`。Luna executor 不改 Contract；Sol reviewer 复核 Host boundary、crash window、event owner 与 ITEM-27/30 consumer boundary。

## 退出门

P0：真实 macOS Tauri Host 与 MemoryHost 通过共享合同；MemoryHost capability 诚实；namespace 零泄漏；所有 mutation 有 CAS/lease/idempotency；Host/schema/keychain 缺失 fail closed；JS heap/IPC/log/error fixture 无 secret；canonical event owner明确只归 ITEM-04。P1/R-09：另有两个真实独立 client/process 的 contention、takeover、clock-unsafe 与迟到 fence 证据；未完成时只能宣称 Lease primitive 可用，不能宣称多窗口/多进程锁 ready。
