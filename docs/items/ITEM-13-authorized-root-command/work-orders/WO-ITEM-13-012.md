# WO-ITEM-13-012 M3 Authorized Root command source

> ITEM-13 唯一 composition-facing command prepare source。leftover-pin 10-010 authorized handle 与 16-013 capturing checkpoint，再把已验收 `compileExecuteProgramIntentV1` 收成 `prepare`。只签发 prepared command handle。不 spawn、不写文件、不 mint Grant/Fence、不写 `src/composition/**`、不注册 Host command。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-13` / `ACT-ITEM-13-012` / `CTR-ITEM-13-066` / `BEH-ITEM-13-020` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 `ACCEPT 0/0/3` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/1` |
| Milestone / 风险 / 完成等级 | `M3` / `A` / `module source` |
| 前置 | `WO-ITEM-12-013`、`WO-ITEM-10-010`、`WO-ITEM-16-013` accepted |
| 后继 | `WO-ITEM-14-013`、`WO-ITEM-01-027` |
| 迁移分类 | `适配复用` 006 leftover compileExecuteProgramIntentV1；vendor copy=`0` |

## 1. 功能与目标

内部调用方构造 `createM3AuthorizedRootSourceV1`。`prepare` leftover-pin 10-010 七键 authorized handle 与 16-013 七键 capturing `before_mutation` checkpoint，再编译 typed execute-program intent，签发闭集 handle。same closed input 纯函数 replay 同一 `handleDigest`。无 store、无 inspect、无 Host I/O。

非目标：不 spawn/process、不 file commit/SWAP、不 mint PolicyReceipt/Grant/Fence、不 leftover-pin 12-013（10-010 已要求 allow）、不写 composition/public、不注册 Host ACL。JS 路径/shell 字符串/Mock 不是 Host 安全证据。13-011 `PATCH_UNAVAILABLE` 保持。builtin Tool adapter 仍归 14-013。

## 2. 必要背景与系统边界

命令副作用仍须 `prepare → policy/approval → execute → receipt`。本页只到 prepare。10-010 handle 不是 Host lease；16-013 handle 不是 Host snapshot。重启后 caller 必须再 evaluate/authorize/prepare。不 import `checkpoint/**` / `policy/**`。不把 `handleDigest` 当 spawn 证明。

## 3. 架构位置与调用链

```text
createM3AuthorizedRootSourceV1({schemaVersion})
prepare({schemaVersion,authorizedHandle,checkpointHandle,commandIntent,idempotencyKey})
→ leftover-pin 10-010 七键；state 必须 authorized
→ leftover-pin 16-013 七键；state 必须 capturing 且 reason=before_mutation
→ compileExecuteProgramIntentV1(commandIntent)
→ handle
```

## 4. 技术逻辑

Factory closed-read 恰 `schemaVersion`。`schemaVersion` `Object.is(...,1)`。非法 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`（非 Error）。无 store / HostPort / receiptPort。

`prepare` 返回 `Promise`。required 恰 `schemaVersion,authorizedHandle,checkpointHandle,commandIntent,idempotencyKey`。extra/missing/accessor/symbol/non-1 schema → `ROOT_INPUT_INVALID`。永不 throw。ok 信封 own-keys 恰 `status,handle`；error 信封 own-keys 恰 `status,code`。

`authorizedHandle` leftover-pin（不 import `agent/adapters` 生产 factory，不重算 10-010 digest）：own keys 恰 `schemaVersion,kind,effectRef,state,inputHash,storeRevision,handleDigest`；`schemaVersion` `Object.is(...,1)`；`kind==="m3-authorized-effect"`；`state==="authorized"`；`inputHash`/`handleDigest` 匹配 `^sha256:[0-9a-f]{64}$`；`storeRevision` `Number.isInteger` 且 `Number.isSafeInteger`、非 `-0`、`1..2147483647`；`effectRef` own keys 恰 `kind,id,revision`，`kind==="effect"`，`id` 匹配 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` 且 UTF-8 `1..256`，revision 同界。失败 → `ROOT_INPUT_INVALID`。

`checkpointHandle` leftover-pin（不 import `checkpoint/**`，不重算 16-013 digest）：own keys 恰 `schemaVersion,kind,checkpointRef,state,reason,storeRevision,handleDigest`；`schemaVersion` `Object.is(...,1)`；`kind==="m3-before-mutation-checkpoint"`；`state==="capturing"`；`reason==="before_mutation"`；`handleDigest` 匹配 `^sha256:[0-9a-f]{64}$`；`storeRevision` 同 authorized 界；`checkpointRef` own keys 恰 `kind,id,revision`，`kind==="checkpoint"`，id/revision 同 authorized ExactRef 界。失败 → `ROOT_INPUT_INVALID`。

`idempotencyKey` identity string：禁止 NUL，UTF-8 `1..256`。`commandIntent` 原样交给 `compileExecuteProgramIntentV1`。compile 失败原样 `COMMAND_INTENT_INVALID`。ok 时 `value.kind==="execute-program"`。

handle 八 own-keys 恰 `schemaVersion,kind,effectRef,checkpointRef,rootRef,state,commandKind,handleDigest`，recursively frozen，不 alias compile `spec`/`argv`/`env`/`cwdRef`。`schemaVersion=1`；`kind="m3-authorized-root-command"`；`state="prepared"`；`commandKind="execute-program"`。`effectRef` 取 authorized handle 三键 copy；`checkpointRef` 取 checkpoint handle 三键 copy；`rootRef` 取 compile ok `spec.cwdRef.rootRef` 三键 copy。handle 不含 path/argv/env/absolute。

`handleDigest` 唯一算法：

```text
limits = RESOLUTION_RECEIPT_FINGERPRINT_LIMITS
value = {
  schemaVersion: 1,
  kind: "m3-authorized-root-command",
  effectRef: {kind,id,revision},
  checkpointRef: {kind,id,revision},
  rootRef: {kind,id,revision},
  commandKind: "execute-program",
  executableBasename,
  argv,
  cwdRef: {ref:{kind,id,revision}, rootRef:{kind,id,revision}},
  timeoutMs,
  outputLimitBytes,
  inputHash,
  authorizedHandleDigest,
  checkpointHandleDigest,
  idempotencyKey
}
encoded = encodeCanonicalJsonValueV1({ schemaVersion:1, value, limits })
encoded.status !== "valid" → {status:"error", code:"ROOT_INPUT_INVALID"}
handleDigest = sha256Digest( UTF8("prologue-m3-authorized-root-command-v1\0") CONCAT encoded.bytes )
         branded `sha256:` + 64 lowercase hex
```

`executableBasename`/`argv`/`cwdRef`/`timeoutMs`/`outputLimitBytes` 只取 compile ok spec。env 不进 digest（public env 仍由 006 compile 闭集校验）。独立 oracle 不得只用生产 helper。

## 5. Contract

### CTR-ITEM-13-066

- **Surface：** `packages/sdk/src/agent/adapters/m3-authorized-root-source.ts#createM3AuthorizedRootSourceV1`。types / digest 从 `agent/core/index.ts` 具名导出；factory 不得上 barrel。无 public/package/composition。不占用 CTR-ITEM-13-012 Versioning。
- **输入 / 输出：** factory `{schemaVersion}`。`prepare` 五键 → `{status:"ok",handle}` 或 `{status:"error",code}`。handle 八 own-keys 见 §4。无 inspect。
- **稳定错误：** `ROOT_INPUT_INVALID`、`COMMAND_INTENT_INVALID`。factory throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。不发明 `ROOT_SOURCE_*` / `SPAWN_*`。
- **Mock / 消费方：** focused `FX-ITEM-13-059` + 真实 `compileExecuteProgramIntentV1`。后继 14-013 / 01-027。
- **版本：** `1`。改 handle 键、digest tag/preimage/branding/NUL、升 public/composition、Host spawn/file write 进入本页为 breaking。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/agent/adapters/m3-authorized-root-source.ts
packages/sdk/src/agent/core/domain/m3-authorized-root.ts
packages/sdk/src/agent/core/ports/m3-authorized-root.ts
packages/sdk/src/agent/core/index.ts
packages/sdk/test/item-13/p0/m3-authorized-root-source.test.ts
packages/sdk/test/fixtures/item-13/m3-authorized-root-source.v1.json
docs/items/ITEM-13-authorized-root-command/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-012.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 006 compile 公式、13-011 SWAP、Host Rust/`lib.rs`/ACL、10-010、16-013、composition、`architecture.md`。禁止占用 `FX-ITEM-13-001`～`058`。禁止 `new Date`。禁止 `checkpoint/` / `policy/` / `composition/` / `host/` / `tool/adapters` / `spawn` / `child_process` / `path` / `fetch(` / `shell`。

## 7. 验收

fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-13-059",contractVersion:1,cases:[...]}`。至少：legal prepare ok 且 digest 独立重算；same input replay digest 相等；shell extra `COMMAND_INTENT_INVALID`；authorized `state` mismatch `ROOT_INPUT_INVALID`；checkpoint `reason` mismatch `ROOT_INPUT_INVALID`；extra-key `ROOT_INPUT_INVALID`；factory extra throw；handle 无 path/argv/env own-key；源码无 `composition/` / `host/` / `spawn` / `child_process` / `checkpoint/` / `policy/` / `tool/adapters`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/m3-authorized-root-source.test.ts packages/sdk/test/item-13/p0/execute-program-intent.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
```

## 8. 失败与恢复

无 durable 行。prepare 失败不写 handle。same closed input 两次 digest 相等。本 handle 不能替代 Host spawn/receipt；崩溃后 caller 再 evaluate/authorize/prepare。

## 9. 开工顺序

12-013 + 10-010 + 16-013 accepted → 冻结 CTR-066 → Contract review → 实现 → focused + 006 compile 回归 → review → `done`。当前 `ready/done/accepted`。
