# ITEM-04 Session Operation Resource Plan

规格版本：`1.0.0-rc.1`。本文冻结 implementation-ready 规格，不是 Work Order。

## 目标与唯一 owner

建立 Model Call、Product Function、Agent、Effect 和后台任务共用的 durable Session、Operation、Attempt、ResultResource 与 canonical event journal。Operation 是一次用户意图和幂等边界；Attempt 是一次可能计费/产生 effect 的尝试；大正文/二进制只进入 ResultResource。

ITEM-04 **唯一拥有**：canonical event envelope、event sequence、cursor、append contract、subscription、bounded buffer、overflow/backpressure 与 replay journal。ITEM-02 只提供 opaque physical journal primitive；ITEM-24 只能读取并拥有 telemetry/audit/evaluation projection，不得创建第二 emitter、sequencer、cursor 或 backpressure owner。

本 Item 不解释模型、Tool、Agent、AppData 或产品业务结果。ITEM-27 可在 typed AppData/view profile 中保存 exact Session/Operation/Resource refs，并用本 Item snapshot/replay/status 构建 NX-DLG-005 draft、NX-DLG-006 split view 与 status bar；这些 UI object 不进入 SDK，但底层持久化、回放和恢复能力不得因此裁掉。产品 collection/entity 归 ITEM-27。ITEM-30 只迁移旧 IDs/data，不创建 compat 状态机。

覆盖 `S-01～S-10`、`M-07` 的 Host resource ingress、`REL-03/REL-06`、`SEC-05/06`，并作为 `SYNC-01` 的唯一 local import/write owner。Pocket Museum 等大文件生产路径必须使用 opaque Host source→native staging stream；JS `AsyncIterable` 只适合已在内存中的有界内容，不能要求 WebView 先 `arrayBuffer()` 读取本地大文件。

## 精确 prerequisites 与消费者

- package/testing：CTR-ITEM-01-001、CTR-ITEM-01-002、CTR-ITEM-01-003、CTR-ITEM-01-005；BEH-ITEM-01-001、BEH-ITEM-01-002、BEH-ITEM-01-003、BEH-ITEM-01-008、BEH-ITEM-01-009。
- identity/storage/secure content：CTR-ITEM-02-001、CTR-ITEM-02-003、CTR-ITEM-02-004、CTR-ITEM-02-005、CTR-ITEM-02-006、CTR-ITEM-02-007；BEH-ITEM-02-003、BEH-ITEM-02-004、BEH-ITEM-02-005、BEH-ITEM-02-006、BEH-ITEM-02-007、BEH-ITEM-02-008、BEH-ITEM-02-009、BEH-ITEM-02-010、BEH-ITEM-02-012、BEH-ITEM-02-013。
- ITEM-03/05/08/10/14/16/23/25、ITEM-27 与 ITEM-30 消费 CTR-ITEM-04-001、CTR-ITEM-04-002、CTR-ITEM-04-003、CTR-ITEM-04-004、CTR-ITEM-04-005、CTR-ITEM-04-006、CTR-ITEM-04-007、CTR-ITEM-04-008、CTR-ITEM-04-009、CTR-ITEM-04-010、CTR-ITEM-04-011。
- ITEM-24 只消费 CTR-ITEM-04-003、CTR-ITEM-04-004 的 reader/stream；它的 projection failure 不得阻塞或回写 business event journal。
- P2 ITEM-26 只消费 immutable/redacted projections；其 SyncPort pull staging 必须回到 CTR-ITEM-04-013 导入，不能直接写 local Session/Event/Resource repository。

Pin rule：上游 ID 只从 `docs/items/ITEM-01-repository-governance/`、`ITEM-02-runtime-host-storage/`、`ITEM-06-admin-registry/` 的 exact `contract.md` / `behavior.md` 解析；本 Item ID 只从 `ITEM-04-session-operation-resource/` 解析。每个 Action 写文件前必须在 evidence 记录逐 ID source path、声明版本与 SHA-256；缺 ID、版本/digest 漂移或相近替代 ID 一律 `precondition_failed`、零写入。

## 原子 Actions

路径均相对 `/Users/yijunwang/code/prologue`；owner 为未来文件唯一写入者。

| Action | 精确 prerequisite | Input | 单一 outcome / output（owner） | Deny scope |
|---|---|---|---|---|
| ACT-ITEM-04-001 | CTR-ITEM-02-001、CTR-ITEM-02-003、CTR-ITEM-02-005；CTR-ITEM-04-001；BEH-ITEM-04-001、BEH-ITEM-04-002、BEH-ITEM-04-010、BEH-ITEM-04-015 | Runtime identity + persistence policy + core Session identity/state | 写 `packages/sdk/src/session/domain/session.ts`、`packages/sdk/test/item-04/session-domain.test.ts`；owner ITEM-04；P0 metadata projection 初值固定 title absent/tags[]/favorite=false | 不含产品 Thread/Project/Journey/view state；不直接读 secret；P1 metadata validator/service 归 ACT-ITEM-04-012-B |
| ACT-ITEM-04-002 | ACT-ITEM-04-001；CTR-ITEM-06-001、CTR-ITEM-06-002、CTR-ITEM-06-003、CTR-ITEM-06-004；CTR-ITEM-04-001；BEH-ITEM-04-015 | Session repository + metadata/archive CAS + SecureContent | 写 `packages/sdk/src/session/application/session-service.ts`、`packages/sdk/src/session/ports/session-repository.ts`、`packages/sdk/test/item-04/session-service.test.ts`；owner ITEM-04 | 不复制 Admin registry；不 last-write-wins；prerequisite 未满足不写替代 port |
| ACT-ITEM-04-003 | CTR-ITEM-04-002；BEH-ITEM-04-003、BEH-ITEM-04-004、BEH-ITEM-04-005、BEH-ITEM-04-006、BEH-ITEM-04-007、BEH-ITEM-04-008 | `FX-ITEM-04-002` transition table | 写 `packages/sdk/src/session/domain/operation.ts`、`packages/sdk/src/session/domain/attempt.ts`、`packages/sdk/src/session/domain/transitions.ts`、`packages/sdk/test/item-04/operation-state.test.ts`；owner ITEM-04 | domain 无 I/O；不可从 terminal 回 running |
| ACT-ITEM-04-004 | ACT-ITEM-04-003；CTR-ITEM-02-003、CTR-ITEM-02-004；CTR-ITEM-04-002；BEH-ITEM-04-003、BEH-ITEM-04-004、BEH-ITEM-04-005、BEH-ITEM-04-006、BEH-ITEM-04-007、BEH-ITEM-04-008 | command fingerprint/idempotency/lease | 写 `packages/sdk/src/session/application/operation-service.ts`、`packages/sdk/src/session/ports/operation-repository.ts`、`packages/sdk/test/item-04/operation-service.test.ts`；owner ITEM-04 | Model/Function/Tool 不得直接写 repository；public retry 不 reopen terminal Operation |
| ACT-ITEM-04-005 | CTR-ITEM-02-004；CTR-ITEM-04-003；BEH-ITEM-04-001、BEH-ITEM-04-005、BEH-ITEM-04-009、BEH-ITEM-04-011、BEH-ITEM-04-013 | typed safe event + expected sequence | 写 `packages/sdk/src/session/domain/event.ts`、`packages/sdk/src/session/application/event-journal.ts`、`packages/sdk/src/session/ports/event-journal-store.ts`、`packages/sdk/test/item-04/event-journal.test.ts`；owner ITEM-04 | ITEM-24 无 emitter；payload 无正文/raw frame；不暴露 physical offset |
| ACT-ITEM-04-006 | ACT-ITEM-04-005；CTR-ITEM-04-003；BEH-ITEM-04-009 | cursor + subscriber buffer policy | 写 `packages/sdk/src/session/application/event-subscription.ts`、`packages/sdk/test/item-04/event-subscription.test.ts`；owner ITEM-04 | 无 unbounded queue；overflow 不丢弃后伪装连续；不由 ITEM-24 重实现 |
| ACT-ITEM-04-007 | ACT-ITEM-04-004；CTR-ITEM-02-003、CTR-ITEM-02-005；CTR-ITEM-04-002、CTR-ITEM-04-005；BEH-ITEM-04-001、BEH-ITEM-04-006、BEH-ITEM-04-011、BEH-ITEM-04-017 | content metadata + chunks + source CAS + distinct new Attempt receipt + lineage | 写 `packages/sdk/src/session/domain/result-resource.ts`、`packages/sdk/src/session/application/resource-service.ts`、`packages/sdk/src/session/ports/resource-store.ts`、`packages/sdk/test/item-04/result-resource.test.ts`；owner ITEM-04；交付 create/get/list/range/regenerate | 不存业务 entity/index；不由 Resource service 创建 Attempt；旧 revision 不覆盖；event/Board 不含 chunks；staging 不进 list |
| ACT-ITEM-04-008 | ACT-ITEM-04-007；CTR-ITEM-02-004、CTR-ITEM-02-005；CTR-ITEM-04-006；BEH-ITEM-04-006、BEH-ITEM-04-010、BEH-ITEM-04-017 | retention/purge/orphan-GC query + lease | 写 `packages/sdk/src/session/application/resource-retention.ts`、`packages/sdk/test/item-04/resource-gc-purge.test.ts`；owner ITEM-04 | key destroyed 不回滚；GC 不跨 owner/lease；不删除引用中 resource |
| ACT-ITEM-04-009 | ACT-ITEM-04-003、ACT-ITEM-04-004、ACT-ITEM-04-005、ACT-ITEM-04-006、ACT-ITEM-04-007、ACT-ITEM-04-008；CTR-ITEM-04-007；BEH-ITEM-04-005、BEH-ITEM-04-006、BEH-ITEM-04-010、BEH-ITEM-04-018 | `FX-ITEM-04-007`/`FX-ITEM-04-011` durable fences + Host receipts + capability manifest + bounded scope | 写 `packages/sdk/src/session/application/recovery-classifier.ts`、`packages/sdk/src/session/application/recovery-status.ts`、`packages/sdk/test/item-04/recovery-classifier.test.ts`、`packages/sdk/test/item-04/recovery-status.test.ts`；owner ITEM-04 | classifier/status 无 effect/provider/recovery execution；证据不足为 degraded/reconcile；无 status-bar DTO |
| ACT-ITEM-04-010 | ACT-ITEM-04-002、ACT-ITEM-04-004、ACT-ITEM-04-005、ACT-ITEM-04-006、ACT-ITEM-04-007、ACT-ITEM-04-008、ACT-ITEM-04-009；CTR-ITEM-04-001、CTR-ITEM-04-002、CTR-ITEM-04-003、CTR-ITEM-04-004、CTR-ITEM-04-005、CTR-ITEM-04-006、CTR-ITEM-04-007；BEH-ITEM-04-012 | deterministic clock/fault schedule | 写 `packages/sdk/src/testing/session-operation-resource.ts`、`packages/sdk/test/item-04/memory-parity.test.ts`；owner ITEM-04 | Mock 不声明 encryption/durability；不分叉状态机 |
| ACT-ITEM-04-011 | ACT-ITEM-04-002、ACT-ITEM-04-005、ACT-ITEM-04-007、ACT-ITEM-04-008；CTR-ITEM-02-003、CTR-ITEM-02-004、CTR-ITEM-02-005；CTR-ITEM-04-001、CTR-ITEM-04-003、CTR-ITEM-04-005、CTR-ITEM-04-006 | Rust storage codecs + `FX-ITEM-04-007` | 写 `crates/prologue-storage/src/session.rs`、`crates/prologue-storage/src/operation.rs`、`crates/prologue-storage/src/event_journal.rs`、`crates/prologue-storage/src/result_resource.rs`、`crates/prologue-storage/tests/item_04_storage.rs`；owner ITEM-04 | 不写 telemetry/audit projection；不含产品表 |
| ACT-ITEM-04-012 | priority-split：`WO-ITEM-04-012-A` P0 消费 CTR-ITEM-04-010/BEH-ITEM-04-015，交付 safe directory core + archive restore + purge preview；`WO-ITEM-04-012-B` P1 在 A accepted 后消费 CTR-ITEM-04-012/BEH-ITEM-04-019，追加 title/tags/favorite mutation/filter | A：safe summary/archive/purge fixture；B：metadata/favorite fixture | 依次写 `packages/sdk/src/session/application/session-directory.ts`、`session-purge-preview.ts`、`session-metadata.ts` 与各自测试；owner ITEM-04；A/B write outputs 不重叠，shared barrel 不在本 Action | 无 Nexus Tab/Card/filter DTO；directory 无正文；过期 preview 不 purge；P1 不成为 P0 前置 |
| ACT-ITEM-04-013 | P1；ACT-ITEM-04-004、ACT-ITEM-04-005、ACT-ITEM-04-006；CTR-ITEM-04-002、CTR-ITEM-04-003、CTR-ITEM-04-004、CTR-ITEM-04-011；BEH-ITEM-04-005、BEH-ITEM-04-009、BEH-ITEM-04-016 | exact Session/cursor range + immutable journal | 写 `packages/sdk/src/session/application/session-readonly-replay.ts`、`packages/sdk/test/item-04/session-readonly-replay.test.ts`；owner ITEM-04 | 无 mutation/Provider/Tool capability；partial 不伪装 complete；无 UI projection；不成为 P0 前置 |
| ACT-ITEM-04-014 | priority-split：`WO-ITEM-04-014-A` P0 只消费 ACT 002～012-A/016、CTR 001～010/014 与 BEH 001～015/021 中 P0 owner；`WO-ITEM-04-014-B` P1 在 012-B/013 accepted 后消费 CTR 011/012、BEH 016/019 | A：P0 frozen facade（含 Host intake）；B：P1 extension facade | A 写 `packages/sdk/src/session/public.ts`、`packages/sdk/src/testing/item-04.ts`、`packages/sdk/test/item-04/public-contract.test.ts`；B 写 `packages/sdk/src/session/public-p1.ts`、`packages/sdk/src/testing/item-04-p1.ts`、`packages/sdk/test/item-04/public-p1-contract.test.ts`；owner ITEM-04 | P1 不修改 P0 facade 形成混合提交；无 raw Store/SecureContent/staging 或 product Thread/AppData/Nexus facade |
| ACT-ITEM-04-015 | P2；CTR-ITEM-04-003、CTR-ITEM-04-013、CTR-ITEM-26-017、CTR-ITEM-26-018、BEH-ITEM-04-020、BEH-ITEM-26-016；`FX-ITEM-04-012` | verified SyncPort staging + local base/journal receipt | 写 `packages/sdk/src/session/application/import-synced-projection.ts`、`packages/sdk/test/item-04/sync-import.test.ts`；owner ITEM-04；无 V1 public export | ITEM-26/adapter 无 repository handle；invalid/conflict/unknown 不重复 pull/import；P2 不阻塞 P0/P1 |
| ACT-ITEM-04-016 | P0；ACT-ITEM-04-007、ACT-ITEM-04-008、ACT-ITEM-04-011；CTR-ITEM-02-002、CTR-ITEM-02-005；CTR-ITEM-13-013；CTR-ITEM-04-005、CTR-ITEM-04-006、CTR-ITEM-04-014；BEH-ITEM-13-011、BEH-ITEM-04-006、BEH-ITEM-04-011、BEH-ITEM-04-021；`FX-ITEM-04-013`；`MIG-06` consumer link | `1..32` Host-issued OpaqueFileRefs、per-item/total caps、atomicPublish、cancel/crash schedule | 写 `packages/sdk/src/session/application/host-resource-intake.ts`、`packages/sdk/src/session/ports/resource-host-intake.ts`、`packages/sdk/test/item-04/host-resource-intake.test.ts`、`crates/prologue-host-tauri/tests/item_04_resource_intake.rs`；owner ITEM-04；source Port实现归ACT-ITEM-13-009；关闭 M-07/REL-03/REL-06 Host gap并提供 MIG-06 canonical consumer evidence | 不将bytes/path/handle带入JS；不逐项提前publish；source replacement/grant drift全批拒绝；unknown不自动重读；不创建产品Exhibit/Source |

ACT-ITEM-04-002 只有在 CTR-ITEM-06-001、CTR-ITEM-06-002、CTR-ITEM-06-003、CTR-ITEM-06-004 的 pinned evidence 可用时才能开始；任一缺失即 `precondition_failed` 零写入，不得先建替代 domain/port 或另一 Admin 语义。

## Stable fixtures

| ID | Path | Source / sensitivity / license | Oracle |
|---|---|---|---|
| FX-ITEM-04-001 | `packages/sdk/test/fixtures/item-04/session-lifecycle-v1.json` | generated IDs；无正文；project-owned | ephemeral/encrypted create/archive/purge 的 exact state/revision/error；P0 metadata defaults固定 |
| FX-ITEM-04-002 | `packages/sdk/test/fixtures/item-04/operation-attempt-transitions-v1.json` | hand-authored exhaustive matrix；无敏感；project-owned | 每个 state×command 唯一 next/error；prepared cancel 合法；terminal 不 reopen |
| FX-ITEM-04-003 | `packages/sdk/test/fixtures/item-04/idempotency-races-v1.json` | generated interleavings；无敏感；project-owned | 同 key/input 唯一 Operation；异 input conflict；public retry 创建 linked new Operation |
| FX-ITEM-04-004 | `packages/sdk/test/fixtures/item-04/event-journal-v1.jsonl` | hand-authored safe events；无正文；project-owned | sequence 从 1 连续；cursor reconnect exact；gap/corrupt/foreign cursor stable deny |
| FX-ITEM-04-005 | `packages/sdk/test/fixtures/item-04/backpressure-v1.json` | virtual subscribers；无敏感；project-owned | 256 events/1MiB 上限先到者触发 overflow；last cursor 可恢复；producer memory bounded |
| FX-ITEM-04-006 | `packages/sdk/test/fixtures/item-04/result-resource-v1/` | generated text/binary/corrupt chunks；synthetic；project-owned | chunk/range/digest/retention/orphan exact；regenerate 需 distinct Attempt + source-first lineage + CAS；旧 manifest immutable |
| FX-ITEM-04-007 | `packages/sdk/test/fixtures/item-04/crash-fences-v1.json` | generated every-fence schedule；无敏感；project-owned | pre-dispatch resumable；post-dispatch unknown；terminal replay；resource orphan/cleanup exact |
| FX-ITEM-04-008 | `packages/sdk/test/fixtures/item-04/event-owner-architecture-v1.json` | hand-authored import graph；无敏感；project-owned | 只有 ITEM-04 可 import event writer/sequencer；ITEM-24 仅 reader/projection |
| FX-ITEM-04-009 | `packages/sdk/test/fixtures/item-04/session-directory-purge-v1.json` | Nexus behavior reshaped at source revision `409f9ff2efb1b8748aeff363757e4fcfd7c71271`；synthetic metadata；spec-only | normalized title/tags/favorite/filter、stable pages、active/archive restore CAS、preview drift/expiry deny、key-first purge receipt |
| FX-ITEM-04-010 | `packages/sdk/test/fixtures/item-04/session-readonly-replay-v1.jsonl` | Nexus history behavior reshaped；safe synthetic events；spec-only | complete/partial reliable prefix、exact range、zero mutation/provider/tool calls、restart equality |
| FX-ITEM-04-011 | `packages/sdk/test/fixtures/item-04/recovery-status-v1.json` | Nexus status behavior reshaped；synthetic fences/receipts/capabilities；spec-only | idle/running/attention/degraded exact、bounded/truncated、restart equality、recovery/effect count 0 |
| FX-ITEM-04-012 | `packages/sdk/test/fixtures/item-04/sync-import-v1.json` | Nexus Sync behavior reshaped；synthetic staging/device/cursor/digests；spec-only | unavailable/valid/owner mismatch/corrupt/base conflict/append crash；one local journal owner；offline network=0 |
| FX-ITEM-04-013 | `packages/sdk/test/fixtures/item-04/host-resource-intake-v1.json` | generated 8–30 opaque source identities/sizes + deterministic chunk/crash schedule；synthetic bytes；project-owned | 128MiB success、512MiB/per-total deny、replacement/revoke/cancel/unknown、atomic publish/orphan/lineage/JS-zero-bytes exact |

Fixture v1 不原地改变。Event fixture 只能有 allowlisted metadata/ref；resource body fixture 不写入 snapshot/evidence。

## Exact validation

全部 `cwd=/Users/yijunwang/code/prologue`、expected exit `0`。

| ID | argv | Timeout | Proves | Evidence |
|---|---|---:|---|---|
| VAL-ITEM-04-001 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-04/session-domain.test.ts","packages/sdk/test/item-04/session-service.test.ts","packages/sdk/test/item-04/session-directory-core.test.ts","packages/sdk/test/item-04/operation-state.test.ts","packages/sdk/test/item-04/operation-service.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-04/VAL-ITEM-04-001.json"]` | 240s | CTR-ITEM-04-001、CTR-ITEM-04-002、CTR-ITEM-04-008、CTR-ITEM-04-010；BEH-ITEM-04-001～BEH-ITEM-04-008、BEH-ITEM-04-010、BEH-ITEM-04-015 | `artifacts/evidence/item-04/VAL-ITEM-04-001.json` |
| VAL-ITEM-04-002 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-04/event-journal.test.ts","packages/sdk/test/item-04/event-subscription.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-04/VAL-ITEM-04-002.json"]` | 240s | CTR-ITEM-04-003、CTR-ITEM-04-004；BEH-ITEM-04-001、BEH-ITEM-04-005、BEH-ITEM-04-009、BEH-ITEM-04-011、BEH-ITEM-04-013 | `artifacts/evidence/item-04/VAL-ITEM-04-002.json` |
| VAL-ITEM-04-003 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-04/result-resource.test.ts","packages/sdk/test/item-04/resource-gc-purge.test.ts","packages/sdk/test/item-04/recovery-classifier.test.ts","packages/sdk/test/item-04/recovery-status.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-04/VAL-ITEM-04-003.json"]` | 300s | CTR-ITEM-04-005、CTR-ITEM-04-006、CTR-ITEM-04-007；BEH-ITEM-04-005、BEH-ITEM-04-006、BEH-ITEM-04-010、BEH-ITEM-04-011、BEH-ITEM-04-017、BEH-ITEM-04-018 | `artifacts/evidence/item-04/VAL-ITEM-04-003.json` |
| VAL-ITEM-04-004 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-04/memory-parity.test.ts","packages/sdk/test/item-04/public-contract.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-04/VAL-ITEM-04-004.json"]` | 240s | P0：CTR-ITEM-04-001～CTR-ITEM-04-010；BEH-ITEM-04-012、BEH-ITEM-04-014 | `artifacts/evidence/item-04/VAL-ITEM-04-004.json` |
| VAL-ITEM-04-005 | `["cargo","test","--locked","-p","prologue-storage","--test","item_04_storage","--","--test-threads=1"]` | 600s | storage durability/crash/purge parity | `artifacts/evidence/item-04/VAL-ITEM-04-005.command.json` |
| VAL-ITEM-04-006 | `["node","scripts/check-architecture.mjs","--fixture","FX-ITEM-04-008","--evidence","artifacts/evidence/item-04/VAL-ITEM-04-006.json"]` | 120s | ITEM-04 sole event owner；ITEM-24 reader-only | `artifacts/evidence/item-04/VAL-ITEM-04-006.json` |
| VAL-ITEM-04-007 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-04/session-readonly-replay.test.ts","packages/sdk/test/item-04/public-p1-contract.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-04/VAL-ITEM-04-007.json"]` | 240s | P1：CTR-ITEM-04-011；BEH-ITEM-04-016 | `artifacts/evidence/item-04/VAL-ITEM-04-007.json` |
| VAL-ITEM-04-008 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-04/session-metadata.test.ts","packages/sdk/test/item-04/session-directory-metadata.test.ts","packages/sdk/test/item-04/public-p1-contract.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-04/VAL-ITEM-04-008.json"]` | 240s | P1：CTR-ITEM-04-012；BEH-ITEM-04-019 | `artifacts/evidence/item-04/VAL-ITEM-04-008.json` |
| VAL-ITEM-04-009 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-04/sync-import.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-04/VAL-ITEM-04-009.json"]` | 240s | P2：CTR-ITEM-04-013、CTR-ITEM-26-017、CTR-ITEM-26-018；BEH-ITEM-04-020、BEH-ITEM-26-016；single local journal owner/offline zero network | `artifacts/evidence/item-04/VAL-ITEM-04-009.json` |
| VAL-ITEM-04-010 | `["cargo","test","--locked","-p","prologue-host-tauri","--test","item_04_resource_intake","--","--test-threads=1"]` | 1200s | P0：CTR-ITEM-04-014；BEH-ITEM-04-021；M-07/REL-03/REL-06/Pocket Museum native stream/atomic/orphan/zero-JS-bytes | `artifacts/evidence/item-04/VAL-ITEM-04-010.command.json` |

## Action failure、partial commit、recovery 与 handoff

| Action | 未提交失败 | 部分提交/crash | rollback/reconcile |
|---|---|---|---|
| ACT-ITEM-04-001、ACT-ITEM-04-002 Session | 无 snapshot 可见 | commit receipt 决定 old/new；archive/purge CAS 不猜测 | replay same key；key destroyed 只 cleanup |
| ACT-ITEM-04-003、ACT-ITEM-04-004 Operation | reducer 无 I/O；未获 lease 不写 | fence 前恢复；dispatch 后无 receipt→Attempt unknown/Operation reconcile | terminal immutable；显式 retry 新建 linked Operation |
| ACT-ITEM-04-005、ACT-ITEM-04-006 Event | append 前无 sequence | append receipt 决定 sequence；subscriber overflow 保留 last cursor | journal append 不回滚；corrupt/gap fail closed |
| ACT-ITEM-04-007 Resource | Attempt fence/CAS 前零 publish；manifest 未 publish 即不可见 | new Attempt 已 dispatch 但 chunks 无 manifest 为 orphan，按 Attempt receipt recovery | GC 后清；旧 published revision immutable；不复用 Attempt |
| ACT-ITEM-04-008 Purge/GC | 未获 lease 不执行 | key destroyed 不可回滚；cleanup pending durable | 只继续 cleanup；不重建 key |
| ACT-ITEM-04-009 Recovery/status | classifier/status 无副作用 | evidence corrupt/insufficient | `reconciliation_required`/`degraded`，不自动 execute |
| ACT-ITEM-04-010、ACT-ITEM-04-011 adapter/storage | 不改变 production data | parity/storage mismatch 阻止 handoff | revert current files；不得分叉状态机 |
| ACT-ITEM-04-012-A Directory/purge preview P0；012-B metadata P1 | query 无 side effect；CAS 前零写入 | A archive commit 按 receipt；preview 本身不授权过期 purge；B metadata 按 exact revision CAS | refresh exact ref/preview；key destroy 后只 cleanup；B 冲突不影响 A accepted evidence |
| ACT-ITEM-04-013 read-only replay | 读取失败零写入 | partial 只保留 reliable prefix/gap | 重读 exact cursor；禁止补发外部动作 |
| ACT-ITEM-04-014-A/B public | 各自 API mismatch 阻止对应 priority export | 无 production data commit | 只回退对应 facade/test export；B 不修改 A artifact |
| ACT-ITEM-04-015 Sync import P2 | staging validation 前零 local write | append receipt 决定 old/new；证据不足为 reconcile | 不回滚/重写 journal；只对账 existing key/base，不自动 pull/import |

出现新 state/transition、terminal reopen、第二 Event owner、event payload 需要正文、cursor/backpressure 规则变化、或产品 entity 进入 Session/Resource 时，停止并写 `artifacts/evidence/item-04/contract-review.json`。

P0 handoff 必须含 scoped diff、VAL-ITEM-04-001～006与010、完整 transition matrix、every-fence、event owner、directory/archive-restore/purge-preview、recovery-status、resource-regeneration-Attempt、Host大文件8–30/128MiB/512MiB/cancel/crash/zero-JS-bytes、leakage scan、Rust/Memory parity与`unresolved=[]`。P1 metadata handoff另含VAL-ITEM-04-008；P1 readonly replay handoff另含VAL-ITEM-04-007；P2 Sync import另含VAL-ITEM-04-009与single-local-truth proof；后置slices不得成为P0接受前置。Sol reviewer逐CTR/BEH审查后才能关闭对应release slice。

## 退出门

P0 slice：ITEM-03/05至少各有一个纵切只使用本Item Operation owner；directory/archive restore/preview+purge、safe recovery status、terminal replay、event cursor/backpressure与ResultResource get/list/regenerate/range/new-Attempt/source-first-lineage/CAS/orphan/retention/key-first purge/crash证据完整；Host-side batch intake不经WebView bytes、全批atomic publish、partial orphan/reconcile完整；ITEM-24无event write API。P1 slice：title/tags/favorite metadata与complete/partial readonly replay各有独立Work Order/validation，不阻塞M2/M8 P0。DLG draft/split/status UI只由ITEM-27 AppData/view profile组合，不成为SDK product object。
