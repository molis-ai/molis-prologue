# WO-ITEM-18-001-PROMPT CharacterSnapshot promptRef 信封 Domain（抽出 STAMP / ExactRef prompt-template / 无 fingerprint）

> 本页是 ACT-ITEM-18-001 的 **001-PROMPT** 唯一开工入口。实现者只读本页、CTR-ITEM-18-039、公共类型 `CharacterSnapshot` 的 STAMP 十键 + `promptRef`、已验收 [`001-STAMP`](./WO-ITEM-18-001-STAMP.md)、17-001-CHAR / 16-001-LINE ExactRef leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef }` → **必须抽出** STAMP 十键。**不是** STAMP 再包一层 updatedAt。**不是** leftover 钉 `integrityFingerprint` identity。**不是** leftover 钉 `modelBinding`。**不是** leftover 钉 `developerInstructionsRef`。**不是** persist。**不是** classify 微 WO。**不得把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 / 17-001 整页标 ready。** 不得改 001-A～E / OWNER / DELETE / BINDING / SNAP / BIND / TIME / STAMP / 003-* / 008-* 产品函数体。不得占用 `FX-ITEM-18-001`～`032`。字母名是 **`PROMPT`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-001` 切片 `18-001-PROMPT` / `CTR-ITEM-18-039` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + STAMP 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateCharacterSnapshotPromptV1`。**不覆盖** fingerprint digest / modelBinding / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-18-001-STAMP` `done/accepted`。本刀必须调用 STAMP。不得把 `promptRef` 喂给 STAMP。**禁止**调用 TIME / BIND / SNAP / OWNER / BINDING / kernel `validateExactRef` |
| 直接后继 | leftover developerInstructionsRef 已由 [`WO-ITEM-18-001-INSTR`](./WO-ITEM-18-001-INSTR.md) 领取。leftover integrityFingerprint digest / modelBinding / persist 仍开。001 整页仍 blocked。不得把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 / 17-001 标 ready |
| 迁移分类 | `适配复用` STAMP + ExactRef leftover（17-CHAR / 16-LINE 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 十一键 STAMP 十键 + `promptRef` leftover | **closed**（本刀 leftover 钉 ExactRef `"prompt-template"`） |
| `02` integrityFingerprint digest / modelBinding / persist | **out of scope** |
| `03` 独立 `{ promptRef }` wrap / leftover 钉 digest / leftover 钉 developerInstructionsRef | **out of scope** |
| `04` 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 / 17-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **CharacterSnapshot promptRef 信封 Domain** 半边。不把 001 标 ready。fingerprint / modelBinding / persist 仍开。禁止独立 `{ promptRef }` wrap。禁止发明 `CHARACTER_PROMPT_INVALID` / `CHARACTER_STAMP_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。禁止 leftover 钉 `integrityFingerprint` digest。禁止 leftover 钉 `modelBinding`。禁止缺 `promptRef` 退回 STAMP。禁止把 STAMP 整包喂（STAMP FORBIDDEN 含 `promptRef`）。禁止调用 kernel `validateExactRef`。禁止抽出 TIME / BIND。禁止 `new Date`。

STAMP 已收口十键，把 `promptRef` 当 extra。公共类型写可选 `promptRef?: ExactRef<"prompt-template">`。本刀 leftover 钉该 ExactRef 为新信封必填键（optional-as-required）。本刀独立可观察：STAMP 合法十键对本刀非法。本刀合法十一键对 STAMP 非法。缺 `promptRef` 不得退回 STAMP。TIME 合法九键对本刀非法。

## 1. 功能与目标

给 Character snapshot 一条同步 Domain：closed 十一键 → 抽出 STAMP 十键，leftover 钉 `promptRef` ExactRef `"prompt-template"`，冻结 STAMP 成功值 + `promptRef` 或稳定错误。不 persist，不算 digest，不解 Date，不钉 fingerprint。

### 1.1 leftover 钉

根闭集恰好十一键：`schemaVersion`、`ref`、`state`、`revision`、`metadata`、`skillRefs`、`toolRefs`、`mcpServerRefs`、`createdAt`、`updatedAt`、`promptRef`。

优先级：根信封 → 抽出 STAMP 十键 → leftover 钉 `promptRef`。

- **必须**调用 `validateCharacterSnapshotStampV1`。只传 STAMP 十键。STAMP / TIME 错误原样返回。**禁止**把 `promptRef` 放进喂给 STAMP 的对象
- **禁止**把同一根对象整包喂给 STAMP
- **禁止**独立闭集 `{ promptRef }`。**禁止**独立 STAMP 十键 wrap（STAMP 已验收）
- **禁止**调用 `validateCharacterSnapshotTimeV1` / `validateCharacterSnapshotBindV1` / `validateCharacterSnapshotCoreV1` / `intersectAndPrepareCharacterOwnerWriteV1` / `validateExactRef` / `sha256Digest`
- `promptRef` leftover 钉 ExactRef `"prompt-template"` 三键 `{ kind, id, revision }`：`kind==="prompt-template"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 BIND 同一套 in-domain ExactRef，**不**调用 kernel `validateExactRef`
- extra-key including `integrityFingerprint` / `developerInstructionsRef` / `modelBinding` / `modelReasoningEffort` / `sandboxMode` / `permissionProfileRef` / `memoryPolicyRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `CHARACTER_INPUT_INVALID`，子 Domain=0
- STAMP 合法十键缺 `promptRef` → 本刀 `CHARACTER_INPUT_INVALID`（STAMP 会接受）
- 本刀合法十一键对 STAMP 非法（STAMP extra `promptRef`）
- TIME 合法九键出现在根 → 本刀 `CHARACTER_INPUT_INVALID`
- 不发明 `CHARACTER_PROMPT_INVALID` / `CHARACTER_STAMP_INVALID` / `CHARACTER_TIME_INVALID` / `CHARACTER_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。STAMP 错误原样
- **禁止** leftover 钉 persist / Date / digest / modelBinding / developerInstructionsRef
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `memory/domain` / `hooks/domain` / `subagent/domain` / `skill/domain`

缺必填 → `CHARACTER_INPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef } }`，其中前十键为 STAMP frozen 成功值，`promptRef` leftover frozen。成功值不得含 `integrityFingerprint` / `modelBinding`。

### 1.2 非目标

integrityFingerprint digest；modelBinding；developerInstructionsRef；persist；独立 `{ promptRef }` wrap；抽出 TIME / BIND / SNAP；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `promptRef?: ExactRef<"prompt-template">`。STAMP FORBIDDEN 含 `promptRef`。架构 `classifyPath` 只认 `character/domain/`。路径 `WO-ITEM-18-001-PROMPT`。

## 3. 架构位置与调用链

```text
validateCharacterSnapshotPromptV1({ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef })
→ 根十一键
→ extract STAMP 十键
→ validateCharacterSnapshotStampV1
→ promptRef ExactRef "prompt-template"
→ freeze STAMP value + promptRef
   或 CHARACTER_INPUT_INVALID / STAMP 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`CharacterSnapshot.promptRef`；STAMP；17-CHAR ExactRef leftover 纪律；CTR-ITEM-18 `CHARACTER_INPUT_INVALID`。禁止发明 `CHARACTER_PROMPT_INVALID`。禁止占用 `FX-ITEM-18-001`～`032`。禁止调用 TIME / BIND / SNAP / OWNER / kernel `validateExactRef`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-STAMP.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-PROMPT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/domain/snapshot-prompt.ts
packages/sdk/test/fixtures/item-18/character-snapshot-prompt.v1.json
packages/sdk/test/item-18/p0/character-snapshot-prompt.test.ts
```

禁止改 001-A～E / OWNER / DELETE / BINDING / SNAP / BIND / TIME / STAMP / 003-* / 008-* 产品函数体。禁止占用 `FX-ITEM-18-001`～`032`。禁止把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 / 17-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-17 SUMMARY 产品或文档。

禁止键：`integrityFingerprint` / `developerInstructionsRef` / `modelBinding` / `modelReasoningEffort` / `sandboxMode` / `permissionProfileRef` / `memoryPolicyRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-18-039

**Surface：** `packages/sdk/src/character/domain/snapshot-prompt.ts#validateCharacterSnapshotPromptV1`。无 public export。

**输入 / 输出：** closed 十一键 → frozen `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef }`。前十键为 STAMP frozen 成功值。`promptRef` leftover ExactRef `"prompt-template"`。

**稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `CHARACTER_PROMPT_INVALID` / `CHARACTER_STAMP_INVALID` / `CHARACTER_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。STAMP 错误原样。

**Mock / 消费方：** focused `FX-ITEM-18-033`。STAMP 回归。不要冻 001 整页。

**版本：** `1`。persist / leftover 钉 digest / leftover 钉 modelBinding / 独立 `{ promptRef }` / 整包喂 STAMP / 缺 promptRef 退回 STAMP / 抽出 TIME/BIND / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 Date。

## 7. 验收

`character-snapshot-prompt.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-033",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | STAMP 十键 + `promptRef={kind:"prompt-template",id:"pt.1",revision:1}` → `ok` |
| `extra-hash` | 根含 `integrityFingerprint` → `CHARACTER_INPUT_INVALID` |
| `extra-model` | 根含 `modelBinding` → `CHARACTER_INPUT_INVALID` |
| `missing-prompt` | 无 `promptRef` → `CHARACTER_INPUT_INVALID` |
| `missing-updated` | 无 `updatedAt` → `CHARACTER_INPUT_INVALID` |
| `wrong-kind` | `promptRef.kind="character"` → `CHARACTER_INPUT_INVALID` |
| `extra-root` | 根含 `persist` → `CHARACTER_INPUT_INVALID` |
| `unknown-state` | `state="archived"` → `CHARACTER_INPUT_INVALID` |

另证：源码必须含 `validateCharacterSnapshotStampV1`。源码不得含 `validateCharacterSnapshotTimeV1` / `validateCharacterSnapshotBindV1` / `validateCharacterSnapshotCoreV1` / `validateExactRef` / `CHARACTER_PROMPT_INVALID` / `CHARACTER_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `memory/domain` / `subagent/domain`。STAMP 回归仍绿。STAMP 合法十键对本刀非法。本刀合法十一键对 STAMP 非法。TIME 合法九键对本刀非法。`schemaVersion="1"` 另证非法。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/character-snapshot-prompt.test.ts packages/sdk/test/item-18/p0/character-snapshot-stamp.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/character/domain/snapshot-prompt.ts packages/sdk/test/item-18/p0/character-snapshot-prompt.test.ts
git diff --check -- packages/sdk/src/character/domain/snapshot-prompt.ts packages/sdk/test/fixtures/item-18/character-snapshot-prompt.v1.json packages/sdk/test/item-18/p0/character-snapshot-prompt.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 STAMP；抽出十键，不整包喂；不 persist / digest / Date；不发明 `CHARACTER_PROMPT_INVALID` / `CHARACTER_SNAPSHOT_INVALID`；缺 promptRef 不得退回 STAMP；不调用 TIME / BIND / SNAP / OWNER / kernel `validateExactRef`；不钉 fingerprint
- [x] legal-min 合法；extra hash/model/root；missing-prompt / missing-updated / wrong-kind / unknown-state 为 `CHARACTER_INPUT_INVALID`
- [x] 不改 STAMP / TIME / BIND / SNAP 产品；18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 / 17-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 digest / leftover 钉 modelBinding / 缺 promptRef 退回 STAMP / 抽出 TIME/BIND / 独立 `{ promptRef }` wrap / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
