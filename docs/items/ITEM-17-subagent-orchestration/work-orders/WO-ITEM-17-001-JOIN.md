# WO-ITEM-17-001-JOIN spawn TONE+characterRef 信封 Domain（无 persist / 无 leftover 钉 modelResolution / 无 Date）

> 本页是 ACT-ITEM-17-001 的 **001-JOIN** 唯一开工入口。实现者只读本页、CTR-ITEM-17-057、公共类型 `SpawnSubagentInput` 的 TONE 六键 + `characterRef`、已验收 [`001-TONE`](./WO-ITEM-17-001-TONE.md)、[`001-CHAR`](./WO-ITEM-17-001-CHAR.md) 兄弟信封。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ parentSessionRef, parentOperationRef, assignmentRef, budget, idempotencyKey, refinement, characterRef }` → **必须抽出** TONE 六键。**不是** TONE 再包一层 refinement。**不是** 独立 `{ characterRef }` wrap。**不是** 抽出 CHAR。**不是** wrapping CHAR leftover-pin refinement。**不是** wrapping SPAWN leftover-pin 两枚 NEW 键。**不是** leftover 钉 modelResolution（ExactModelSelection 无 leftover 可钉闭集）。**不是** leftover 钉 toolAllowlist / skillRefs（数组界未写）。**不是** leftover 钉 hopCount / digest / Date / persist。**不是** dual-required 两枚 NEW 键（`refinement` 已由 TONE 收口）。**不是** persist。**不是** digest。**不是** 可选缺省退回 TONE。**不是** classify 微 WO。**不得把 17-001 / 15-001 / 29-001 / 20-001 / 31-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 16-001 / 18-001 / 19-001 / 09-003 / 10-005 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / TONE / RESULT / COMMIT / HANDLE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / RELEASE / CHILD / CLAIM / SHIFT / CONTROL / INTERVENE / RECEIPT / INTENT / FORK / WAIT / EVIDENCE / RESOURCES / SUMMARY / STRUCT / ANCHOR / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`050`。字母名是 **`JOIN`**。路径 `WO-ITEM-17-001-JOIN`。不得用 CHAR / TONE / LINE。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-JOIN` / `CTR-ITEM-17-057` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + TONE 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateSubagentSpawnJoinV1`。**不覆盖** persist / tag / leftover 钉 modelResolution / leftover 钉 toolAllowlist / wrapping CHAR leftover-pin refinement / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-TONE` `done/accepted`。本刀必须调用 TONE。不得把 `characterRef` 喂给 TONE。**禁止**调用 CHAR / SPAWN / LINK / BUDGET / FANOUT / HANDLE / kernel `validateExactRef` |
| 直接后继 | leftover spawn persist / modelResolution / toolAllowlist / skillRefs 数组长度 / permissionProfile 仍开。CHAR leftover `refinement` 仍为 CHAR extra。001 整页仍 blocked。不得把 17-001 / 15-001 / 29-001 / 20-001 / 31-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 16-001 / 18-001 / 19-001 / 09-003 / 10-005 标 ready |
| 迁移分类 | `适配复用` 001-TONE + ExactRef leftover（29-JOIN wrapping LINK leftover-pin parentDeliveryRef / 17-CHAR 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 七键 TONE 六键 + `characterRef` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"character"`） |
| `02` persist / kind / codec / fingerprint tag / journal | **out of scope** |
| `03` wrapping CHAR leftover-pin refinement / leftover 钉 modelResolution / leftover 钉 toolAllowlist / leftover 钉 skillRefs / Date / dual-required | **out of scope** |
| `04` 17-001 / 15-001 / 29-001 / 20-001 / 31-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 16-001 / 18-001 / 19-001 / 09-003 / 10-005 整页 | **out of scope** |

本页关闭 001 leftover 的 **spawn TONE+characterRef 信封 Domain** 半边。不把 001 标 ready。persist / modelResolution / toolAllowlist 仍开。禁止独立 `{ characterRef }` wrap。禁止可选缺省退回 TONE（缺 `characterRef` 必须 `SUBAGENT_ASSIGNMENT_INVALID`，不得当 TONE 成功）。禁止发明 `SUBAGENT_JOIN_INVALID` / `SUBAGENT_CHARACTER_INVALID` / `SUBAGENT_TONE_INVALID`。禁止 `new Date`。禁止调用 CHAR（CHAR 六键缺 `refinement`；抽出 CHAR 会把本刀变成 wrapping CHAR leftover-pin `refinement`，对公共类型不诚实）。禁止 wrapping SPAWN leftover-pin 两枚 NEW 键。禁止 leftover 钉 modelResolution。禁止 leftover 钉 toolAllowlist / skillRefs。禁止 leftover 钉 hopCount / digest / Date / persist。禁止 dual-required 两枚 NEW 键。禁止调用 SPAWN / LINK / BUDGET / FANOUT / HANDLE 产品。禁止调用 kernel `validateExactRef`。

TONE 已收口六键，把 `characterRef` 当 extra（FORBIDDEN 含 `characterRef`）。公共类型写 `characterRef?: ExactRef<"character">`。CHAR 已 leftover 钉 SPAWN 五键 + `characterRef` 兄弟信封（同祖先 SPAWN 的 sibling wrap）。本刀 leftover 钉该 ExactRef 为新信封必填键（sequential optional-as-required **一枚 NEW 键**）。`refinement` 已由 TONE 收口，本刀 **只** NEW 一枚 `characterRef`。这与 29-JOIN 抽出 LINK leftover 钉 `parentDeliveryRef`（该字段已由兄弟 PARENT leftover 钉在同祖先 wrap 上）同形。本刀独立可观察：TONE 合法六键对本刀非法。本刀合法七键对 TONE 非法。CHAR 合法六键对本刀非法。SPAWN 合法五键对本刀非法。

## 1. 功能与目标

给 spawn 一条同步 Domain：closed 七键 → 抽出 TONE 六键，leftover 钉 `characterRef` ExactRef `"character"`，冻结 TONE 成功值 + `characterRef` 或稳定错误。不算 digest，不解析 Date，不 persist。

TONE 成功值是 `{ parentLink, budget, idempotencyKey, refinement }`（不是 TONE 六枚输入键）。JOIN 成功是该 TONE frozen 值 + leftover frozen `characterRef`。

用户结果：合法七键得到 frozen 信封；缺 `characterRef`、extra-key、错误 kind、或 TONE/SPAWN 失败则稳定 `SUBAGENT_ASSIGNMENT_INVALID`（TONE/SPAWN 原样码，含 `SUBAGENT_BUDGET_INVALID`）。

### 1.1 leftover 钉

根闭集恰好七键：TONE 六键 + `characterRef`。

LEGAL_JOIN = LEGAL_TONE + `characterRef:{kind:"character",id:"ch.1",revision:1}` = `{ parentSessionRef:{kind:"session",id:"s1",revision:1}, parentOperationRef:{kind:"operation",id:"op.1",revision:1}, assignmentRef:{kind:"task-assignment",id:"as.1",revision:1}, budget:{maxTurns:1,maxModelTokens:1,maxToolCalls:1,maxDurationMs:1}, idempotencyKey:"spawn-1", refinement:"off", characterRef:{kind:"character",id:"ch.1",revision:1} }`。LEGAL_TONE 取自 `FX-ITEM-17-028` `legal-min`（六键，无 `characterRef`）。

优先级：根信封 → 抽出 TONE 六键 → leftover 钉 `characterRef` ExactRef `"character"`。

- **必须**调用 `validateSubagentSpawnToneV1`。只传 TONE 六键。TONE / SPAWN 错误原样返回（`SUBAGENT_ASSIGNMENT_INVALID` 及 TONE/SPAWN 原样码，含 `SUBAGENT_BUDGET_INVALID`）。**禁止**把 `characterRef` 放进喂给 TONE 的对象
- **禁止**把同一根对象整包喂给 TONE。这不是薄 concat
- **禁止**独立闭集 `{ characterRef }`（ExactRef wrap 过薄）。**禁止**独立 TONE 六键 wrap（TONE 已验收）
- **禁止**调用 `validateSubagentSpawnCharacterV1`。CHAR 与本刀是兄弟，不是前置抽出
- **禁止**调用 `prepareSubagentSpawnV1` / `validateParentLinkV1` / `validateSubagentBudgetV1` / `validateSpawnFanoutV1` / `validateSubagentHandleCoreV1` / `validateExactRef`
- `characterRef` leftover 钉 ExactRef `"character"` 三键 `{kind,id,revision}`：`kind==="character"`；id UTF-8 1..256 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision 整数 1..2147483647 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 CHAR 同一套 in-domain ExactRef leftover，**不**调用 kernel `validateExactRef`
- extra including `modelResolution` / `toolAllowlist` / `skillRefs` / `permissionProfile` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `store` / `journal` → `SUBAGENT_ASSIGNMENT_INVALID`，子 Domain=0
- TONE 合法六键缺 `characterRef` → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`（TONE 会接受；本刀独立可观察）。**禁止**缺省退回 TONE
- 本刀合法七键对 TONE 非法（TONE extra `characterRef`）
- CHAR 合法六键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`（缺 `refinement`；不得抽出 CHAR）
- SPAWN 合法五键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_JOIN_INVALID` / `SUBAGENT_CHARACTER_INVALID` / `SUBAGENT_TONE_INVALID`。TONE/SPAWN 错误原样（含 `SUBAGENT_BUDGET_INVALID`）
- **禁止** leftover 钉 modelResolution（ExactModelSelection 无 leftover 可钉闭集）
- **禁止** leftover 钉 toolAllowlist / skillRefs（数组界未写）
- **禁止** leftover 钉 hopCount / digest / Date / persist
- **禁止** wrapping CHAR leftover-pin refinement（callee 必须是 TONE）
- **禁止** dual-required。`refinement` 已由 TONE 收口。本刀只 NEW `characterRef`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain` / `hooks/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ parentLink, budget, idempotencyKey, refinement, characterRef } }`，其中前四键为 TONE frozen 成功值，`characterRef` leftover frozen。成功值不得含 `modelResolution` / `toolAllowlist` / `fingerprint` / `persist`。

### 1.2 非目标

persist；leftover 钉 modelResolution；leftover 钉 toolAllowlist / skillRefs；wrapping CHAR leftover-pin refinement；抽出 CHAR / SPAWN / LINK / BUDGET；独立 `{ characterRef }` wrap；缺 characterRef 退回 TONE；dual-required；leftover 钉 hopCount / digest / Date / persist；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `characterRef?: ExactRef<"character">`。TONE FORBIDDEN 含 `characterRef`。`refinement` 已由 TONE leftover 钉，本刀只 NEW 一枚键。CHAR 已 leftover 钉 SPAWN+characterRef 兄弟信封；JOIN 是 TONE 六键 + characterRef。架构 `classifyPath` 只认 `subagent/domain/`。路径 `WO-ITEM-17-001-JOIN`。不 import CHAR / SPAWN / LINK / BUDGET / FANOUT / HANDLE 产品。TONE 六键信封保持关闭；本刀是新的七键包装信封，不改 TONE 产品。本刀不解 persist / Date。CHAR leftover `refinement` 仍为 CHAR extra。

## 3. 架构位置与调用链

```text
validateSubagentSpawnJoinV1(LEGAL_JOIN)
→ 根七键
→ extract TONE 六键
→ validateSubagentSpawnToneV1
→ characterRef ExactRef "character"
→ freeze TONE value + characterRef
   或 SUBAGENT_ASSIGNMENT_INVALID / TONE-SPAWN 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-17 Domain。上游：TONE。下游：focused 测试。不跨 ITEM-15 / ITEM-29。

### 3.1 只读 accepted source

`SpawnSubagentInput.characterRef`；001-TONE；001-CHAR 兄弟纪律；29-JOIN wrapping LINK leftover-pin parentDeliveryRef；CTR-ITEM-17-001 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_JOIN_INVALID` / `SUBAGENT_CHARACTER_INVALID` / `SUBAGENT_TONE_INVALID`。禁止占用 `FX-ITEM-17-001`～`050`。禁止调用 CHAR / SPAWN / LINK / BUDGET / FANOUT / HANDLE / kernel `validateExactRef`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-TONE.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-CHAR.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-JOIN.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/spawn-join.ts
packages/sdk/test/fixtures/item-17/spawn-join.v1.json
packages/sdk/test/item-17/p0/spawn-join.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / TONE / RESULT / COMMIT / HANDLE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / RELEASE / CHILD / CLAIM / SHIFT / CONTROL / INTERVENE / RECEIPT / INTENT / FORK / WAIT / EVIDENCE / RESOURCES / SUMMARY / STRUCT / ANCHOR / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`050`。禁止把 17-001 / 15-001 / 29-001 / 20-001 / 31-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 16-001 / 18-001 / 19-001 / 09-003 / 10-005 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句；主 Session 串行。禁止改 ITEM-15 文档或 `hooks/domain` 产品。禁止改 ITEM-29 文档或 `delivery/domain` 产品。禁止改 `docs/wyj-verify` / `docs/ox-check`。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain` / `hooks/domain`。

禁止键：`modelResolution` / `toolAllowlist` / `skillRefs` / `permissionProfile` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `store` / `journal`。

模块职责：根闭集校验；抽出 TONE 六键；in-domain ExactRef leftover；冻结成功值。不复制 TONE 六键校验。不调用 CHAR。不调用 SPAWN。不调用 LINK / BUDGET。

## 5. Contract

### CTR-ITEM-17-057

**Surface：** `packages/sdk/src/subagent/domain/spawn-join.ts#validateSubagentSpawnJoinV1`。无 public export。

**输入 / 输出：** closed 七键 → frozen TONE 成功值 + `characterRef`。`characterRef` leftover ExactRef `"character"`。TONE 成功值是 `{ parentLink, budget, idempotencyKey, refinement }`，不是六枚输入键。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 TONE/SPAWN 原样码（含 `SUBAGENT_BUDGET_INVALID`）。本切片不发 `SUBAGENT_JOIN_INVALID` / `SUBAGENT_CHARACTER_INVALID` / `SUBAGENT_TONE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-051`。001-TONE 回归。不要冻 001 整页。

**版本：** `1`。persist / Date / leftover 钉 hopCount / leftover 钉 digest / leftover 钉 modelResolution / leftover 钉 toolAllowlist / leftover 钉 skillRefs / wrapping CHAR leftover-pin refinement / 独立 `{ characterRef }` / 整包喂 TONE / 缺 characterRef 退回 TONE / 调用 CHAR/SPAWN/LINK/BUDGET / dual-required / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数，无共享可变状态。幂等：无副作用。失败：稳定码，不抛。崩溃 / 恢复 / 回滚：N/A，无 I/O。不 persist。不算 digest。不钉 hopCount。不钉 modelResolution。不钉 toolAllowlist。

## 7. 验收

`spawn-join.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-051",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | TONE 六键 + `characterRef={kind:"character",id:"ch.1",revision:1}` → `ok` |
| `extra-model` | 根含 `modelResolution` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-character` | 无 `characterRef` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-refinement` | 无 `refinement` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | `characterRef.kind="session"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-allowlist` | 根含 `toolAllowlist` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码必须含 `validateSubagentSpawnToneV1`。源码不得含 `validateSubagentSpawnCharacterV1` / `prepareSubagentSpawnV1` / `validateParentLinkV1` / `validateSubagentBudgetV1` / `validateExactRef` / `SUBAGENT_JOIN_INVALID` / `sha256Digest` / `new Date` / `hooks/domain`。001-TONE 回归仍绿。TONE 合法六键对本刀非法。本刀合法七键对 TONE 非法。CHAR 合法六键作为根对本刀非法。SPAWN 合法五键作为根对本刀非法。`characterRef.revision=-0` 在 focused TS 另证，不进 JSON。不得 leftover 钉 modelResolution / toolAllowlist / skillRefs / hopCount / digest / Date / persist。不得 wrapping CHAR leftover-pin refinement。不得 dual-required。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/spawn-join.test.ts packages/sdk/test/item-17/p0/spawn-tone.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/spawn-join.ts packages/sdk/test/item-17/p0/spawn-join.test.ts
git diff --check -- packages/sdk/src/subagent/domain/spawn-join.ts packages/sdk/test/fixtures/item-17/spawn-join.v1.json packages/sdk/test/item-17/p0/spawn-join.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 TONE；抽出六键，不整包喂；不 persist / digest / Date；不发明 `SUBAGENT_JOIN_INVALID` / `SUBAGENT_CHARACTER_INVALID` / `SUBAGENT_TONE_INVALID`；缺 characterRef 不得退回 TONE；不调用 CHAR / SPAWN / LINK / BUDGET / FANOUT / HANDLE / kernel `validateExactRef`；不钉 modelResolution / toolAllowlist / skillRefs / hopCount；不 wrapping CHAR leftover-pin refinement；不 dual-required
- [x] legal-min 合法；extra model/hash/root/allowlist；missing-character / missing-refinement / wrong-kind 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 TONE / CHAR / SPAWN / LINK / BUDGET 产品；17-001 / 15-001 / 29-001 / 20-001 / 31-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 16-001 / 18-001 / 19-001 / 09-003 / 10-005 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 modelResolution / leftover 钉 toolAllowlist / leftover 钉 skillRefs / leftover 钉 hopCount / leftover 钉 digest / leftover 钉 Date / leftover 钉 persist / wrapping CHAR leftover-pin refinement / 调用 CHAR 产品 / 调用 SPAWN / LINK / BUDGET 产品 / 独立 `{ characterRef }` wrap / 缺 characterRef 退回 TONE / dual-required / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 15-001 / 29-001 / 20-001 / 31-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 16-001 / 18-001 / 19-001 / 09-003 / 10-005 页首为 ready。
