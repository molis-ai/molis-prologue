# WO-ITEM-14-013 M3 Tool broker source

> ITEM-14 唯一 composition-facing Tool-call prepare source。leftover-pin 10-010 authorized handle 与 13-012 command handle，签发 prepared tool-call handle。不执行 Tool、不建第二 Effect/Pending/Host 状态机、不写 `src/composition/**`。不得复用 `CTR-ITEM-14-032`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-14` / `ACT-ITEM-14-013` / `CTR-ITEM-14-033` / `BEH-ITEM-14-015` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 `ACCEPT 0/0/6` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/1` |
| Milestone / 风险 / 完成等级 | `M3` / `A` / `module source` |
| 前置 | `WO-ITEM-10-010`、`WO-ITEM-13-012`、`WO-ITEM-16-013`、`WO-ITEM-20-011` accepted |
| 后继 | `WO-ITEM-08-016`、`WO-ITEM-01-027` |
| 迁移分类 | `适配复用` 003 Domain handle 形；vendor copy=`0` |

## 1. 功能与目标

`createM3ToolBrokerSourceV1`。`prepare` leftover-pin 10-010 七键 authorized handle 与 13-012 八键 command handle，要求两页 `effectRef` 三键全等，再签发闭集 prepared tool-call handle。same closed input 纯函数 replay 同一 `handleDigest`。无 store、无 confirm/cancel/execute。

非目标：不跑 Tool 正文、不 spawn Host、不 mint Grant/Fence/PolicyReceipt、不绑定 20-011 skill 正文执行、不写 composition/public。16-013 已由 13-012 消费。业务状态仍归 Effect/Root/Checkpoint/Skill。

## 2. 必要背景与系统边界

本页不发明第二 ToolCall 行。`callRef.id` 由 idempotencyKey 派生。handleDigest 不是执行证明。重启后 caller 再 prepare。不 import `agent/adapters` 生产 factory。不 import `checkpoint/**` / `policy/**`。

## 3. 架构位置与调用链

```text
createM3ToolBrokerSourceV1({schemaVersion})
prepare({schemaVersion,authorizedHandle,commandHandle,toolRef,idempotencyKey})
→ leftover-pin 10-010 七键；state 必须 authorized
→ leftover-pin 13-012 八键；state 必须 prepared 且 commandKind=execute-program
→ authorized.effectRef 必须等于 commandHandle.effectRef
→ handle
```

## 4. 技术逻辑

Factory closed-read 恰 `schemaVersion`。`schemaVersion` `Object.is(...,1)`。非法 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`（非 Error）。

`prepare` 返回 `Promise`。required 恰 `schemaVersion,authorizedHandle,commandHandle,toolRef,idempotencyKey`。extra/missing/accessor/symbol/non-1 → `TOOL_INPUT_INVALID`。永不 throw。ok 信封 own-keys 恰 `status,handle`；error 恰 `status,code`。

`authorizedHandle` leftover-pin 同 13-012 对 10-010 的七键 pin（`kind="m3-authorized-effect"`、`state="authorized"`）。失败 → `TOOL_INPUT_INVALID`。

`commandHandle` leftover-pin：own keys 恰 `schemaVersion,kind,effectRef,checkpointRef,rootRef,state,commandKind,handleDigest`；`schemaVersion` `Object.is(...,1)`；`kind==="m3-authorized-root-command"`；`state==="prepared"`；`commandKind==="execute-program"`；`handleDigest` 匹配 `^sha256:[0-9a-f]{64}$`；`effectRef`/`checkpointRef`/`rootRef` 各 own keys 恰 `kind,id,revision`，kind 字面量 `"effect"` / `"checkpoint"` / `"authorized-root"`，id 匹配 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` 且 UTF-8 `1..256`，revision `Number.isInteger` 且 `Number.isSafeInteger`、非 `-0`、`1..2147483647`。失败 → `TOOL_INPUT_INVALID`。

`toolRef` leftover-pin 走 in-domain ExactRef：own keys 恰 `kind,id,revision`；`kind==="tool"`；`id` 匹配 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` 且 UTF-8 `1..256`；`revision` `Number.isInteger` 且 `Number.isSafeInteger`、非 `-0`、`1..2147483647`。失败 → `TOOL_INPUT_INVALID`。`idempotencyKey` 禁止 NUL，UTF-8 `1..256`。`authorized.effectRef` 与 `commandHandle.effectRef` 三键必须全等，否则 `TOOL_INPUT_INVALID`。

`callRef.id = "tcall." + lowercase-hex(sha256( UTF8("prologue-m3-tool-call-id-v1\0") CONCAT UTF8(idempotencyKey) ))`，`kind="tool-call"`，`revision=1`。

handle 八 own-keys 恰 `schemaVersion,kind,callRef,effectRef,toolRef,state,commandKind,handleDigest`；`schemaVersion=1`；`kind="m3-tool-call"`；`state="prepared"`；`commandKind="execute-program"`。recursively frozen。不含 path/argv/env/skill 正文。

`handleDigest` 唯一算法：

```text
limits = {maxDepth:8,maxNodes:4096,maxObjectProperties:32,maxArrayItems:64,maxStringUtf8Bytes:65536,maxCanonicalBytes:262144}
value = {
  schemaVersion: 1,
  kind: "m3-tool-call",
  callRef: {kind,id,revision},
  effectRef: {kind,id,revision},
  toolRef: {kind,id,revision},
  commandKind: "execute-program",
  authorizedHandleDigest,
  commandHandleDigest,
  idempotencyKey
}
encoded = encodeCanonicalJsonValueV1({ schemaVersion:1, value, limits })
encoded.status !== "valid" → {status:"error", code:"TOOL_INPUT_INVALID"}
handleDigest = sha256Digest( UTF8("prologue-m3-tool-call-v1\0") CONCAT encoded.bytes )
         branded `sha256:` + 64 lowercase hex
```

limits 本地 freeze。独立 oracle 不得只用生产 helper。

## 5. Contract

### CTR-ITEM-14-033

- **Surface：** `packages/sdk/src/tool/core/application/m3-tool-broker-source.ts#createM3ToolBrokerSourceV1`。factory / types / digest 从 `tool/core/index.ts` 具名导出。无 public/package/composition。不占用 CTR-ITEM-14-032。
- **输入 / 输出：** factory `{schemaVersion}`。`prepare` 五键 → ok handle 或 `TOOL_INPUT_INVALID`。handle 八 own-keys 见 §4。
- **稳定错误：** `TOOL_INPUT_INVALID`。factory throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。
- **Mock / 消费方：** focused `FX-ITEM-14-026`。后继 08-016 / 01-027。
- **版本：** `1`。改 handle 键、digest tag/preimage/branding/NUL、升 public/composition、execute 进入本页为 breaking。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/tool/core/application/m3-tool-broker-source.ts
packages/sdk/src/tool/core/domain/m3-tool-broker.ts
packages/sdk/src/tool/core/index.ts
packages/sdk/test/item-14/p0/m3-tool-broker-source.test.ts
packages/sdk/test/fixtures/item-14/m3-tool-broker-source.v1.json
docs/items/ITEM-14-tool-runtime/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-013.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 003 broker 公式、builtin adapters、Host、composition、`architecture.md`。禁止占用 `FX-ITEM-14-001`～`025`。禁止 `new Date`。禁止 `composition/` / `host/` / `execute(` / `spawn` / `checkpoint/` / `policy/`。

## 7. 验收

fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-14-026",contractVersion:1,cases:[...]}`。至少：legal prepare ok 且 digest 独立重算；same input replay digest 相等；effectRef mismatch `TOOL_INPUT_INVALID`；authorized `state` mismatch；command state mismatch；extra-key；factory extra throw；源码无 `composition/` / `host/` / `execute(` / `spawn` / `checkpoint/` / `policy/`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/m3-tool-broker-source.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
```

## 8. 失败与恢复

无 durable 行。prepare 失败不写 handle。same closed input 两次 digest 相等。本 handle 不能替代 Tool execute / Host spawn。

## 9. 开工顺序

10-010 + 13-012 + 16-013 + 20-011 accepted → 冻结 CTR-033 → Contract review → 实现 → focused → review → `done`。当前 `ready/done/accepted`。
