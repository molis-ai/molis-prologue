# WO-ITEM-18-001-BINDING Character replaceBindings persist-intent

> 本页是 ACT-ITEM-18-001 的 **001-BINDING** 唯一开工入口。实现者只读本页、CTR-ITEM-18-031、已验收 [`001-C`](./WO-ITEM-18-001-C.md) / [`001-B`](./WO-ITEM-18-001-B.md) / [`001-OWNER`](./WO-ITEM-18-001-OWNER.md)、合同 `replaceBindings` 与 §availability 不变量。这是一份可独立观察的 **组合 Domain** 切片：注入 `resolvedTargets` + 必须调用 001-C + owner CAS + bindings fingerprint + persist-intent。**不是** 再 classify 一次。**不是** live Skill/Tool/MCP/Memory Port。**不得把 18-001 / 18-003 / 10-002 / 08-004 整页标 ready。** 不得改 001-C / 001-OWNER / 003-* 产品。不得占用 `FX-ITEM-18-001`～`024`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-001` 切片 `18-001-BINDING` / `CTR-ITEM-18-031` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT-WITH-P2`；CTR 编号改为 `031` 避开 001-DELETE-B 的 `030`；Blocker/P1=`0/0`；P2=`1`（OWNER `maxArrayItems:128` 对合并 resolvedTargets 数组，later）；focused 11/11 + 001-C 10/10；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `intersectAndPrepareCharacterBindingWriteV1`。**不覆盖** Store 写入、live resolver、`modelBinding`、add/remove command、001 整页 |
| 已完成前置 | `WO-ITEM-18-001-C` / `001-B` / `001-OWNER` `done/accepted` |
| 直接后继 | 后继 003 binding store 才写 AtomicStore。001 / 003 整页仍 blocked |
| 迁移分类 | `适配复用` 001-OWNER CAS/fingerprint + 必须调用 001-C；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-C 五字面；001-OWNER CAS 姿势；CTR-007 binding 码 | **closed** |
| `02` Host AtomicStore / live Skill/Tool/MCP/Memory Port | **out of scope** |
| `03` `modelBinding` / ExactModelSelection / effort/sandbox | **out of scope** |
| `04` 18-001 / 003 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **binding 存在性 persist-intent 半边**。001-OWNER / 003-A 明文不解析 binding。注入 `resolvedTargets` 与 013-G 吃 terminal refs 同类：外国 resolver 诚实 out of scope。001 整页仍 blocked。

## 1. 功能与目标

同一组 owner / current / declared bindings / 注入 resolvedTargets，永远得到同一份 `replaceBindings` persist-intent，或稳定拒绝且 persist-intent=0。

合同：`replaceBindings` 在单一 revision 前解析全部 bindings；任一 `missing/stale/disabled/denied` 零 Character mutation。本刀不发明 `add` / `remove`。

根闭集：`runtimeOwner`、`command`、`replaceBindings`、`current`、`resolvedTargets`。

- `command` 必须是 `"replaceBindings"`
- `runtimeOwner` / `current` / `characterRef` / `expectedRevision` / `idempotencyKey` 规则同 001-DISABLE
- `current.state` 走一次 001-B；必须 sameOwner；非 replay 时必须 `active`
- `bindings` 闭集：`skillRefs` / `toolRefs` / `mcpServerRefs` 必有（可空，各 ≤128）；可选 `promptRef` / `memoryPolicyRef`。**无** `modelBinding` / `developerInstructionsRef` / `name`
- ref kind：`prompt-template` / `skill` / `tool` / `mcp-server` / `memory-policy`
- `resolvedTargets`：dense 数组；每项闭集 `{ref,availability,fingerprint}`；`fingerprint` 为 `sha256:`+64 hex
- 声明 ref 的 `(kind,id,revision)` 集合必须与 resolved 集合 **恰好相等**（重复声明只计一次）
- 每个 resolved `availability` **必须**调用 `classifyCharacterBindingAvailabilityV1({ availability })`（只传这一键）
- `available` 才继续；`missing` → `CHARACTER_BINDING_NOT_FOUND`；`stale` → `CHARACTER_BINDING_STALE`；`denied` 或 `disabled` → `CHARACTER_BINDING_DENIED`
- 001-C 失败（未知字面）→ `CHARACTER_INPUT_INVALID`
- fingerprint 一次：tag=`prologue.character.bindings.v1\0`；`encodeCanonicalJsonValueV1({schemaVersion:1,value:{command,characterRef,bindings,resolvedTargets},limits})`；limits 同 001-OWNER。不含 idempotencyKey / expectedRevision / owner
- 同 key 同 fingerprint → replay，revision 不涨
- 同 key 异 fingerprint → `IDEMPOTENCY_CONFLICT`
- 非 replay 且 `state!=="active"` 或 revision 不匹配 → `CHARACTER_STALE_REVISION`
- 无 `Date`；不 import `memory/**` / `skill/**` / `tool/**` / `host/` / `model/domain` / `policy/` / `agent/**`

成功：

```text
{
  status: "accepted",
  owner, state: "active", revision, inputFingerprint,
  persistIntent: {
    schemaVersion: 1,
    owner, state: "active", revision,
    command: "replaceBindings",
    inputFingerprint, characterRef, bindings, resolvedTargets
  }
}
```

replay 的 `persistIntent.revision` 是 `current.revision`。

### 1.1 非目标

Host / AtomicStore；live resolver；`modelBinding`；add/remove；改 001-C / OWNER / 003 产品；001 / 003 整页。

## 2. 必要背景与系统边界

ITEM-18 独占 `character/**` 与 `test/item-18/**`。Domain 只许同域或 kernel。binding 写 owner 仍是 Character；Skill/Tool/MCP/Memory 仓库仍是外国 owner。

## 3. 架构位置与调用链

```text
intersectAndPrepareCharacterBindingWriteV1({
  runtimeOwner, command, replaceBindings, current, resolvedTargets
})
→ 闭集
→ 001-B current.state
→ 声明 refs ∩ 注入 resolved（集合相等）
→ 每个 availability 走 001-C
→ 非 available 映射 CTR-007 码
→ 一次 fingerprint
→ persist-intent
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-BINDING.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/domain/binding-write.ts
packages/sdk/test/fixtures/item-18/binding-write.v1.json
packages/sdk/test/item-18/p0/binding-write.test.ts
```

禁止改 001-C / OWNER / DISABLE / 003-* 产品。禁止占用 `FX-ITEM-18-001`～`024`。禁止把 001 / 003 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键（根与子对象）：`execute` / `path` / `latest` / `modelBinding` / `modelReasoningEffort` / `sandboxMode` / `permissionProfileRef` / `callback` / `grant` / `add` / `remove`。

## 5. Contract

### CTR-ITEM-18-031

**Surface：** `packages/sdk/src/character/domain/binding-write.ts#intersectAndPrepareCharacterBindingWriteV1`。无 public export。

**输入 / 输出：** 上列闭集 → accepted persist-intent。

**稳定错误：** `CHARACTER_INPUT_INVALID`、`CHARACTER_STALE_REVISION`、`IDEMPOTENCY_CONFLICT`、`CHARACTER_BINDING_NOT_FOUND`、`CHARACTER_BINDING_DENIED`、`CHARACTER_BINDING_STALE`。不发 `CHARACTER_NOT_FOUND` / `CHARACTER_DISABLED`。

**Mock / 消费方：** focused `FX-ITEM-18-025`。001-C 回归。后继 003 binding store。不得当 live resolver / 001 整页已通。

**版本：** `1`。Store 写入 / live Port / add-remove / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`binding-write.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-025",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `replace-available` | 一 skill + 对应 available → accepted，revision+1 |
| `extra-key` | 根 extra → `CHARACTER_INPUT_INVALID` |
| `missing-target` | availability=`missing` → `CHARACTER_BINDING_NOT_FOUND` |
| `stale-target` | `stale` → `CHARACTER_BINDING_STALE` |
| `denied-target` | `denied` → `CHARACTER_BINDING_DENIED` |
| `extra-resolved` | resolved 多一条 → `CHARACTER_INPUT_INVALID` |

另证：disabled 目标 → `CHARACTER_BINDING_DENIED`；replay revision 不涨；expectedRevision 冲突 → `CHARACTER_STALE_REVISION`；源码含 `classifyCharacterBindingAvailabilityV1` 调用；不得含 `readFile` / `new Date` / `AtomicStore` / `from "../../memory` / `from "../../skill`。001-C 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/binding-write.test.ts packages/sdk/test/item-18/p0/binding-availability.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/character/domain/binding-write.ts packages/sdk/src/character/domain/binding-availability.ts packages/sdk/src/character/domain/character-state.ts packages/sdk/test/item-18/p0/binding-write.test.ts
git diff --check -- packages/sdk/src/character/domain/binding-write.ts packages/sdk/test/fixtures/item-18/binding-write.v1.json packages/sdk/test/item-18/p0/binding-write.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain persist-intent；必须调用 001-C；I/O=0
- [x] 全 available 成功；任一非 available 零 persist-intent
- [x] 不改 001-C / OWNER / 003 产品；001 / 003 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Store、live Port、`modelBinding`、add/remove，或把 001 / 003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认本页 `ready / ready`。001 整页仍 blocked。
2. 新建 `binding-write.ts` + FX-025 + focused。不改 001-C 产品。
3. 跑 §7。不得 commit。
