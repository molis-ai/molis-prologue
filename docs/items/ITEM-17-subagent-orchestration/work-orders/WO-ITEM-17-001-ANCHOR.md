# WO-ITEM-17-001-ANCHOR Session fork anchorEventRef 信封 Domain（抽出 FORK / ExactRef event / 无 all|anchored）

> 本页是 ACT-ITEM-17-001 的 **001-ANCHOR** 唯一开工入口。实现者只读本页、CTR-ITEM-17-056、公共类型 `SessionForkCommand` 的 FORK 三键 + `anchorEventRef`、已验收 [`001-FORK`](./WO-ITEM-17-001-FORK.md)、17-001-INTERVENE / 17-001-CHAR ExactRef leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ sourceSessionRef, contextInheritance, idempotencyKey, anchorEventRef }` → **必须抽出** FORK 三键。**不是** FORK 再包一层 `contextInheritance`。**不是** leftover 钉 `all|anchored`（P1 继承变体仍非法）。**不是** leftover 钉 P1 继承语义。**不是** leftover 钉 fingerprint digest。**不是** leftover 钉 wait I/O。**不是** persist。**不是** classify 微 WO。**不是** 独立 `{ anchorEventRef }` wrap。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 / 19-001 / 18-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / RELEASE / CHILD / CLAIM / SHIFT / CONTROL / INTERVENE / RECEIPT / INTENT / FORK / WAIT / EVIDENCE / RESOURCES / SUMMARY / STRUCT / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`049`。字母名是 **`ANCHOR`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-ANCHOR` / `CTR-ITEM-17-056` |
| 设计状态 | `ready` |
| 执行状态 | `ready` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateSessionForkCommandAnchorV1`。**不覆盖** persist / all\|anchored / P1 继承 / wait I/O / digest / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-FORK` `done/accepted`。本刀必须调用 FORK。不得把 `anchorEventRef` 喂给 FORK。**禁止**调用 WAIT / INTENT / 001-D / INTERVENE / RECEIPT / CONTROL / kernel `validateExactRef` |
| 直接后继 | leftover `all\|anchored` / persist / fingerprint digest / wait I/O / timeoutMs / afterCursors / action 联合 / ControlReceipt 数组仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 / 19-001 / 18-001 标 ready |
| 迁移分类 | `适配复用` FORK + ExactRef leftover（17-INTERVENE / 17-CHAR 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 FORK 三键 + `anchorEventRef` leftover | **closed**（本刀 leftover 钉 ExactRef `"event"`） |
| `02` persist / kind / codec / fingerprint tag / digest | **out of scope** |
| `03` leftover 钉 `all\|anchored` / P1 继承 / wait I/O / 独立 `{ anchorEventRef }` wrap | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 / 19-001 / 18-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Session fork `anchorEventRef` 信封 Domain** 半边。不把 001 标 ready。`all|anchored` / persist / digest 仍开。禁止独立 `{ anchorEventRef }` wrap。禁止发明 `SUBAGENT_ANCHOR_INVALID` / `SUBAGENT_FORK_INVALID`。禁止 leftover 钉 `all|anchored`。禁止 leftover 钉 P1 继承（不复制 committed history、不把缺 anchor 当 `anchored` fail-closed、不把 `"none"` 改成其它字面）。禁止 leftover 钉 digest。禁止缺 `anchorEventRef` 退回 FORK。禁止把 FORK 整包喂（FORK FORBIDDEN 含 `anchorEventRef`）。禁止调用 kernel `validateExactRef`。禁止抽出 WAIT / INTENT。禁止 `new Date`。

FORK 已收口三键 `{ sourceSessionRef, contextInheritance, idempotencyKey }`，把 `anchorEventRef` 当 extra，并把 `contextInheritance` leftover 钉字面 `"none"`。公共类型写可选 `anchorEventRef?: ExactRef<"event">`。本刀 leftover 钉该 ExactRef 为新信封必填键（optional-as-required），顺序与 INSTR wrapping PROMPT leftover-pin `developerInstructionsRef` 相同。本刀 **不** leftover 钉 `all|anchored`：未知字面与 `"all"` / `"anchored"` 仍由抽出的 FORK 判 `SUBAGENT_ASSIGNMENT_INVALID`。不解 P1 继承。本刀独立可观察：FORK 合法三键对本刀非法。本刀合法四键对 FORK 非法。缺 `anchorEventRef` 不得退回 FORK。WAIT 合法 `{ targets }` 对本刀非法。INTENT 合法六键对本刀非法。

## 1. 功能与目标

给 Session fork 一条同步 Domain：closed 四键 → 抽出 FORK 三键，leftover 钉 `anchorEventRef` ExactRef `"event"`，冻结 FORK 成功值 + `anchorEventRef` 或稳定错误。不 persist，不算 digest，不解 Date，不钉 `all|anchored`，不解 P1 继承。

### 1.1 leftover 钉

根闭集恰好四键：`sourceSessionRef`、`contextInheritance`、`idempotencyKey`、`anchorEventRef`。

优先级：根信封 → 抽出 FORK 三键 → leftover 钉 `anchorEventRef`。

- **必须**调用 `validateSessionForkCommandCoreV1`。只传 FORK 三键。FORK 错误原样返回。**禁止**把 `anchorEventRef` 放进喂给 FORK 的对象
- **禁止**把同一根对象整包喂给 FORK
- **禁止**独立闭集 `{ anchorEventRef }`。**禁止**独立 FORK 三键 wrap（FORK 已验收）
- **禁止**调用 `validateWaitInputTargetsV1` / `validateInterventionIntentCoreV1` / `classifyInterventionPermissionImpactV1` / `validateInterventionPrepareCoreV1` / `validateInterventionReceiptCoreV1` / `validateSubagentControlReceiptCoreV1` / `validateExactRef` / `sha256Digest`
- `anchorEventRef` leftover 钉 ExactRef `"event"` 三键 `{ kind, id, revision }`：`kind==="event"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 INTERVENE 同一套 in-domain ExactRef，**不**调用 kernel `validateExactRef`
- `contextInheritance` 仍只经 FORK leftover 钉字面 `"none"`。`"all"` / `"anchored"` / 未知字面 → FORK `SUBAGENT_ASSIGNMENT_INVALID` 原样。不另建 classify。不解 P1 继承
- extra-key including `all` / `anchored` / `wait` / `timeoutMs` / `afterCursors` / `targets` / `fingerprint` / `digest` / `persist` / `callback` / `execute` / `grant` / `path` / `store` / `journal` → `SUBAGENT_ASSIGNMENT_INVALID`，子 Domain=0
- FORK 合法三键缺 `anchorEventRef` → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`（FORK 会接受）
- 本刀合法四键对 FORK 非法（FORK extra `anchorEventRef`）
- WAIT 合法 `{ targets }` 出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- INTENT 合法六键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_ANCHOR_INVALID` / `SUBAGENT_FORK_INVALID` / `SUBAGENT_WAIT_INVALID` / `ADMIN_INPUT_INVALID`。FORK 错误原样
- **禁止** leftover 钉 persist / Date / digest / `all|anchored` / P1 继承 / wait I/O / timeoutMs / afterCursors
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `memory/domain` / `character/domain` / `hooks/domain` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ sourceSessionRef, contextInheritance, idempotencyKey, anchorEventRef } }`，其中前三键为 FORK frozen 成功值（`contextInheritance` 恰好 `"none"`），`anchorEventRef` leftover frozen。成功值不得含 `all` / `anchored` / `wait` / `persist`。

### 1.2 非目标

persist；leftover 钉 `all|anchored`；P1 继承；wait I/O；独立 `{ anchorEventRef }` wrap；抽出 WAIT / INTENT；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `anchorEventRef?: ExactRef<"event">`。FORK FORBIDDEN 含 `anchorEventRef`。CTR-ITEM-17-017 已写死 P0 `session-fork` 只支持 `contextInheritance="none"`；`all/anchored` 与 safe-ref 继承是 P1。本刀 leftover 钉的是可选 ExactRef 形，不是 P1 变体。架构 `classifyPath` 只认 `subagent/domain/`。路径 `WO-ITEM-17-001-ANCHOR`。本刀不解 ITEM-04 Session service。

## 3. 架构位置与调用链

```text
validateSessionForkCommandAnchorV1({ sourceSessionRef, contextInheritance, idempotencyKey, anchorEventRef })
→ 根四键
→ extract FORK 三键
→ validateSessionForkCommandCoreV1
→ anchorEventRef ExactRef "event"
→ freeze FORK value + anchorEventRef
   或 SUBAGENT_ASSIGNMENT_INVALID / FORK 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SessionForkCommand.anchorEventRef`；FORK；17-INTERVENE / 17-CHAR ExactRef leftover 纪律；CTR-ITEM-17 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_ANCHOR_INVALID` / `SUBAGENT_FORK_INVALID`。禁止占用 `FX-ITEM-17-001`～`049`。禁止调用 WAIT / INTENT / INTERVENE 产品。禁止调用 kernel `validateExactRef`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-FORK.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-ANCHOR.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/fork-anchor.ts
packages/sdk/test/fixtures/item-17/fork-anchor.v1.json
packages/sdk/test/item-17/p0/fork-anchor.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / RELEASE / CHILD / CLAIM / SHIFT / CONTROL / INTERVENE / RECEIPT / INTENT / FORK / WAIT / EVIDENCE / RESOURCES / SUMMARY / STRUCT / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`049`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 / 19-001 / 18-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-04 文档或 `session/**` 产品。禁止改 ITEM-20 文档或 `skill/domain` 产品。

禁止键：`all` / `anchored` / `wait` / `timeoutMs` / `afterCursors` / `targets` / `fingerprint` / `digest` / `persist` / `callback` / `execute` / `grant` / `path` / `store` / `journal`。

## 5. Contract

### CTR-ITEM-17-056

**Surface：** `packages/sdk/src/subagent/domain/fork-anchor.ts#validateSessionForkCommandAnchorV1`。无 public export。

**输入 / 输出：** closed 四键 → frozen `{ sourceSessionRef, contextInheritance:"none", idempotencyKey, anchorEventRef }`。前三键为 FORK frozen 成功值。`anchorEventRef` leftover ExactRef `"event"`。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_ANCHOR_INVALID` / `SUBAGENT_FORK_INVALID` / `SUBAGENT_WAIT_INVALID` / `ADMIN_INPUT_INVALID`。FORK 错误原样。

**Mock / 消费方：** focused `FX-ITEM-17-050`。FORK 回归。不要冻 001 整页。

**版本：** `1`。persist / leftover 钉 digest / leftover 钉 `all|anchored` / leftover 钉 P1 继承 / leftover 钉 wait I/O / 独立 `{ anchorEventRef }` / 整包喂 FORK / 缺 anchorEventRef 退回 FORK / 抽出 WAIT/INTENT / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 Date。不解 P1 继承。

## 7. 验收

`fork-anchor.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-050",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | FORK 三键 + `anchorEventRef={kind:"event",id:"ev.1",revision:1}` `contextInheritance="none"` `idempotencyKey="key.1"` → `ok` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-all` | 根含 `all` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-anchor` | 无 `anchorEventRef` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-inherit` | 无 `contextInheritance` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | `anchorEventRef.kind="turn"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `unknown-inherit` | `contextInheritance="all"` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码必须含 `validateSessionForkCommandCoreV1`。源码不得含 `validateWaitInputTargetsV1` / `validateInterventionIntentCoreV1` / `classifyInterventionPermissionImpactV1` / `validateInterventionPrepareCoreV1` / `validateInterventionReceiptCoreV1` / `validateExactRef` / `SUBAGENT_ANCHOR_INVALID` / `SUBAGENT_FORK_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `from "../../session` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。FORK 回归仍绿。FORK 合法三键对本刀非法。本刀合法四键对 FORK 非法。WAIT 合法 `{ targets }` 对本刀非法。INTENT 合法六键对本刀非法。`contextInheritance="anchored"` 另证非法。根含 `wait` / `anchored` 另证 extra 非法。`anchorEventRef.revision=-0` 在 focused TS 另证，不进 JSON。`anchorEventRef.revision=2` 另证合法。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/fork-anchor.test.ts packages/sdk/test/item-17/p0/fork-core.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/fork-anchor.ts packages/sdk/test/item-17/p0/fork-anchor.test.ts
git diff --check -- packages/sdk/src/subagent/domain/fork-anchor.ts packages/sdk/test/fixtures/item-17/fork-anchor.v1.json packages/sdk/test/item-17/p0/fork-anchor.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [ ] 仅 Domain；必须调用 FORK；抽出三键，不整包喂；不 persist / digest / Date / all|anchored / P1 继承；不发明 `SUBAGENT_ANCHOR_INVALID` / `SUBAGENT_FORK_INVALID`；缺 anchorEventRef 不得退回 FORK；不调用 WAIT / INTENT / 001-D / INTERVENE / kernel `validateExactRef`；不钉 wait I/O
- [ ] legal-min 合法；extra hash/all/root；missing-anchor / missing-inherit / wrong-kind / unknown-inherit 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [ ] 不改 FORK / WAIT / INTENT / INTERVENE 产品；17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 / 19-001 / 18-001 整页仍 blocked
- [ ] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 `all|anchored` / leftover 钉 P1 继承 / leftover 钉 digest / leftover 钉 wait I/O / 缺 anchorEventRef 退回 FORK / 抽出 WAIT/INTENT / 独立 `{ anchorEventRef }` wrap / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 / 19-001 / 18-001 页首为 ready。
