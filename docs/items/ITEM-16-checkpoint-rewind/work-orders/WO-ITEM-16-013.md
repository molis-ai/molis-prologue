# WO-ITEM-16-013 M3 durable checkpoint source

> ITEM-16 唯一 composition-facing before-mutation checkpoint source。把已验收 `validateCreateCheckpointInputV1`、`persistCheckpointV1` 与 `getCheckpointV1` 收成 `prepare` / `inspect`。实际文件 write 仍归 ITEM-13；process-private Host snapshot 不得冒充 durable evidence。不写 `src/composition/**`、不 rewind、不 list。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-16` / `ACT-ITEM-16-013` / `CTR-ITEM-16-045` / `BEH-ITEM-16-017` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 `ACCEPT 0/0/3` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/4` |
| Milestone / 风险 / 完成等级 | `M3` / `A` / `module source` |
| 前置 | `WO-ITEM-24-015` accepted；`WO-ITEM-16-001-E/G`、`WO-ITEM-16-001-CREATE`、`WO-ITEM-16-012` done |
| 后继 | `WO-ITEM-10-010`、`WO-ITEM-13-012`、`WO-ITEM-14-013`、`WO-ITEM-01-027` |
| 迁移分类 | `适配复用` persist/get + create 预检；vendor copy=`0` |

## 1. 功能与目标

内部调用方构造 `createM3CheckpointSourceV1`，注入 AtomicStore 与 OwnerScope。`prepare` 先闭集校验 create 信封且 `reason==="before_mutation"`，再 `persistCheckpointV1` `begin-capture` 落盘 capturing 行并签发 handle。`inspect` 原样返回 `getCheckpointV1`。same persist key replay 走 persist 既有路径。

非目标：不 capture_from_path / 001-K Host 表、不 finish-capture/ready、不 rewind、不 ITEM-13 mutation、不写 composition/public。

## 2. 必要背景与系统边界

durable evidence 只来自 `checkpoint-entry` AtomicStore 行。Host process-private snapshot 不是本页 proof。all-preflight-before-mutation：`reason` 必须 `before_mutation`，否则 persist=0。

## 3. 架构位置与调用链

```text
createM3CheckpointSourceV1({schemaVersion,store,runtimeOwner})
→ 捕获 store.get/commit 与 owner
prepare({schemaVersion,create,checkpointId})
→ validateCreateCheckpointInputV1(create)；reason 必须 before_mutation
→ persistCheckpointV1({store:{get,commit},runtimeOwner,checkpointId,command:{kind:"begin-capture"},idempotencyKey:create.idempotencyKey})
→ handle
inspect({schemaVersion,checkpointRef})
→ getCheckpointV1({store:{get},runtimeOwner,checkpointRef}) 原样
```

## 4. 技术逻辑

Factory closed-read 恰 `schemaVersion,store,runtimeOwner`。`schemaVersion` `Object.is(...,1)`。捕获 `get`/`commit` `Reflect.apply` 原 receiver；frozen owner `{appId,ownerSubjectId}`。非法 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`（非 Error），persist=0。捕获后替换 raw store 方法不得改变结果。adapter 源码不得直接调用 `AtomicStorePort.commit`。

`prepare` required 恰 `schemaVersion,create,checkpointId`。extra → `CHECKPOINT_INPUT_INVALID` persist=0。create 交给 `validateCreateCheckpointInputV1`；失败原样。`create.reason!=="before_mutation"` → `CHECKPOINT_INPUT_INVALID` persist=0。`checkpointId` 为 identity string（与 persist decodeOwnerPart 同界）。persist 四码原样。ok 时 `record.state==="capturing"`，否则 `CHECKPOINT_INPUT_INVALID`。

handle 七 own-keys 恰 `schemaVersion,kind,checkpointRef,state,reason,storeRevision,handleDigest`；`kind="m3-before-mutation-checkpoint"`；`state="capturing"`；`reason="before_mutation"`。`checkpointRef`/`storeRevision` 只取 persist ok value；ref 三键 copy。

`handleDigest` 唯一算法：

```text
limits = {maxDepth:8,maxNodes:4096,maxObjectProperties:32,maxArrayItems:64,maxStringUtf8Bytes:65536,maxCanonicalBytes:262144}
value = { schemaVersion:1, kind:"m3-before-mutation-checkpoint",
          checkpointRef:{kind,id,revision}, reason:"before_mutation",
          storeRevision, idempotencyKey }
encoded = encodeCanonicalJsonValueV1({ schemaVersion:1, value, limits })
encoded.status !== "valid" → {status:"error", code:"CHECKPOINT_INPUT_INVALID"}
handleDigest = sha256Digest( UTF8("prologue-m3-before-mutation-checkpoint-v1\0") CONCAT encoded.bytes )
         branded `sha256:` + 64 lowercase hex
```

limits 本地 freeze，禁止 `checkpoint → agent/core`。独立 oracle 不得只用生产 helper。

`inspect` 原样返回 `GetCheckpointResultV1`。永不 throw。inspect commit=0。

## 5. Contract

### CTR-ITEM-16-045

- **Surface：** `packages/sdk/src/checkpoint/core/application/m3-checkpoint-source.ts#createM3CheckpointSourceV1`。types / digest 从 `checkpoint/core/index.ts` 具名导出。无 `core/ports`。无 public/package/composition。
- **输入 / 输出：** factory `{schemaVersion,store,runtimeOwner}`。`prepare` `{schemaVersion,create,checkpointId}` → `{status:"ok",handle}` 或 persist/create 错误码。`inspect` 原样 `getCheckpointV1`。
- **稳定错误：** `CHECKPOINT_INPUT_INVALID`、`CHECKPOINT_INVALID_TRANSITION`、`IDEMPOTENCY_CONFLICT`、`CHECKPOINT_STALE_REVISION`、`CHECKPOINT_NOT_FOUND`。factory throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。
- **Mock / 消费方：** focused `FX-ITEM-16-039` + Memory AtomicStore + 真实 persist/get。后继 13-012 / 01-027。
- **版本：** `1`。改 handle 键、digest tag/preimage/branding/NUL、升 public/composition、Host capture/rewind 进入本页为 breaking。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/checkpoint/core/application/m3-checkpoint-source.ts
packages/sdk/src/checkpoint/core/domain/m3-checkpoint.ts
packages/sdk/src/checkpoint/core/index.ts
packages/sdk/test/item-16/p0/m3-checkpoint-source.test.ts
packages/sdk/test/fixtures/item-16/m3-checkpoint-source.v1.json
docs/items/ITEM-16-checkpoint-rewind/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-013.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 persist/get 公式、Host Rust、ITEM-13、composition、`architecture.md`。禁止占用 `FX-ITEM-16-001`～`038`。禁止 `new Date`。禁止 `capture_from_path` / `finish-capture`。

## 7. 验收

fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-16-039",contractVersion:1,cases:[...]}`。至少：before_mutation prepare ok 且 digest 独立重算；same key replay；manual reason persist=0；extra-key persist=0；inspect capturing；absent `CHECKPOINT_NOT_FOUND`；factory extra throw；post-factory store replacement no-op；源码无 `composition/` / `capture_from_path` / `finish-capture` / `path`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/m3-checkpoint-source.test.ts packages/sdk/test/item-16/p0/persist-checkpoint.test.ts packages/sdk/test/item-16/p0/get-checkpoint.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
```

## 8. 失败与恢复

prepare 前无行。persist 失败写 0。response-loss：same key persist replay 同一 handleDigest。inspect 不 commit。

## 9. 开工顺序

24-015 accepted → 冻结 CTR-045 → Contract review → 实现 → focused + persist/get 回归 → review → `done`。当前 `ready/done/accepted`。
