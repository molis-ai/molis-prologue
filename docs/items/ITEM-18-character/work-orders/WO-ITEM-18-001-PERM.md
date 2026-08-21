# WO-ITEM-18-001-PERM CharacterSnapshot permissionProfileRef 信封 Domain（抽出 INSTR / ExactRef permission-profile / 无 fingerprint）

> 本页是 ACT-ITEM-18-001 的 **001-PERM** 唯一开工入口。实现者只读本页、CTR-ITEM-18-041、公共类型 `CharacterSnapshot` 的 INSTR 十二键 + `permissionProfileRef`、已验收 [`001-INSTR`](./WO-ITEM-18-001-INSTR.md)、17-001-CHAR / 18-001-INSTR ExactRef leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef, permissionProfileRef }` → **必须抽出** INSTR 十二键。**不是** INSTR 再包一层 developerInstructionsRef。**不是** leftover 钉 `integrityFingerprint` identity。**不是** leftover 钉 `modelBinding`。**不是** leftover 钉 `sandboxMode`（ITEM-12 owner）。**不是** leftover 钉 `memoryPolicyRef`（不得与 permissionProfileRef 绑成双必填）。**不是** persist。**不是** classify 微 WO。**不得把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 / 17-001 整页标 ready。** 不得改 001-A～E / OWNER / DELETE / BINDING / SNAP / BIND / TIME / STAMP / PROMPT / INSTR / 003-* / 008-* 产品函数体。不得占用 `FX-ITEM-18-001`～`034`。字母名是 **`PERM`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-001` 切片 `18-001-PERM` / `CTR-ITEM-18-041` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + INSTR 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateCharacterSnapshotPermV1`。**不覆盖** fingerprint digest / modelBinding / sandboxMode / memoryPolicyRef / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-18-001-INSTR` `done/accepted`。本刀必须调用 INSTR。不得把 `permissionProfileRef` 喂给 INSTR。**禁止**调用 PROMPT / STAMP / TIME / BIND / SNAP / OWNER / BINDING / kernel `validateExactRef` |
| 直接后继 | leftover memoryPolicyRef 已由 [`WO-ITEM-18-001-MPOL`](./WO-ITEM-18-001-MPOL.md) 领取。leftover integrityFingerprint digest / modelBinding / sandboxMode / persist 仍开。001 整页仍 blocked。不得把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 / 17-001 标 ready |
| 迁移分类 | `适配复用` INSTR + ExactRef leftover（17-CHAR / 18-INSTR 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 十三键 INSTR 十二键 + `permissionProfileRef` leftover | **closed**（本刀 leftover 钉 ExactRef `"permission-profile"`） |
| `02` integrityFingerprint digest / modelBinding / sandboxMode / persist | **out of scope** |
| `03` 独立 `{ permissionProfileRef }` wrap / leftover 钉 digest / leftover 钉 memoryPolicyRef 双必填 | **out of scope** |
| `04` 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 / 17-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **CharacterSnapshot permissionProfileRef 信封 Domain** 半边。不把 001 标 ready。fingerprint / modelBinding / persist 仍开。禁止独立 `{ permissionProfileRef }` wrap。禁止发明 `CHARACTER_PERM_INVALID` / `CHARACTER_INSTR_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。禁止 leftover 钉 `integrityFingerprint` digest。禁止 leftover 钉 `modelBinding`。禁止 leftover 钉 `sandboxMode`（`classifySandboxModeV1` 属 ITEM-12，character/domain 不得 import `policy/domain`）。禁止 leftover 钉 `memoryPolicyRef`（optional 对 optional 绑成双必填不诚实）。禁止缺 `permissionProfileRef` 退回 INSTR。禁止把 INSTR 整包喂（INSTR FORBIDDEN 含 `permissionProfileRef`）。禁止调用 kernel `validateExactRef`。禁止抽出 PROMPT / STAMP / TIME。禁止 `new Date`。

INSTR 已收口十二键，把 `permissionProfileRef` 当 extra。公共类型写可选 `permissionProfileRef?: ExactRef<"permission-profile">`。本刀 leftover 钉该 ExactRef 为新信封必填键（optional-as-required）。本刀独立可观察：INSTR 合法十二键对本刀非法。本刀合法十三键对 INSTR 非法。缺 `permissionProfileRef` 不得退回 INSTR。PROMPT 合法十一键对本刀非法。

## 1. 功能与目标

给 Character snapshot 一条同步 Domain：closed 十三键 → 抽出 INSTR 十二键，leftover 钉 `permissionProfileRef` ExactRef `"permission-profile"`，冻结 INSTR 成功值 + `permissionProfileRef` 或稳定错误。不 persist，不算 digest，不解 Date，不钉 fingerprint。

### 1.1 leftover 钉

根闭集恰好十三键：`schemaVersion`、`ref`、`state`、`revision`、`metadata`、`skillRefs`、`toolRefs`、`mcpServerRefs`、`createdAt`、`updatedAt`、`promptRef`、`developerInstructionsRef`、`permissionProfileRef`。

优先级：根信封 → 抽出 INSTR 十二键 → leftover 钉 `permissionProfileRef`。

- **必须**调用 `validateCharacterSnapshotInstrV1`。只传 INSTR 十二键。INSTR / PROMPT 错误原样返回。**禁止**把 `permissionProfileRef` 放进喂给 INSTR 的对象
- **禁止**把同一根对象整包喂给 INSTR
- **禁止**独立闭集 `{ permissionProfileRef }`。**禁止**独立 INSTR 十二键 wrap（INSTR 已验收）
- **禁止**调用 `validateCharacterSnapshotPromptV1` / `validateCharacterSnapshotStampV1` / `validateCharacterSnapshotTimeV1` / `validateCharacterSnapshotBindV1` / `validateCharacterSnapshotCoreV1` / `intersectAndPrepareCharacterOwnerWriteV1` / `validateExactRef` / `sha256Digest` / `classifySandboxModeV1`
- `permissionProfileRef` leftover 钉 ExactRef `"permission-profile"` 三键 `{ kind, id, revision }`：`kind==="permission-profile"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 INSTR 同一套 in-domain ExactRef，**不**调用 kernel `validateExactRef`
- extra-key including `integrityFingerprint` / `modelBinding` / `modelReasoningEffort` / `sandboxMode` / `memoryPolicyRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `CHARACTER_INPUT_INVALID`，子 Domain=0
- INSTR 合法十二键缺 `permissionProfileRef` → 本刀 `CHARACTER_INPUT_INVALID`（INSTR 会接受）
- 本刀合法十三键对 INSTR 非法（INSTR extra `permissionProfileRef`）
- PROMPT 合法十一键出现在根 → 本刀 `CHARACTER_INPUT_INVALID`
- 不发明 `CHARACTER_PERM_INVALID` / `CHARACTER_INSTR_INVALID` / `CHARACTER_PROMPT_INVALID` / `CHARACTER_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。INSTR 错误原样
- **禁止** leftover 钉 persist / Date / digest / modelBinding / sandboxMode / memoryPolicyRef
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `memory/domain` / `hooks/domain` / `subagent/domain` / `skill/domain` / `policy/domain`

缺必填 → `CHARACTER_INPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef, permissionProfileRef } }`，其中前十二键为 INSTR frozen 成功值，`permissionProfileRef` leftover frozen。成功值不得含 `integrityFingerprint` / `modelBinding` / `sandboxMode` / `memoryPolicyRef`。

### 1.2 非目标

integrityFingerprint digest；modelBinding；sandboxMode；memoryPolicyRef；persist；独立 `{ permissionProfileRef }` wrap；抽出 PROMPT / STAMP / TIME；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `permissionProfileRef?: ExactRef<"permission-profile">`。INSTR FORBIDDEN 含 `permissionProfileRef`。架构 `classifyPath` 只认 `character/domain/`。路径 `WO-ITEM-18-001-PERM`。

## 3. 架构位置与调用链

```text
validateCharacterSnapshotPermV1({ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef, permissionProfileRef })
→ 根十三键
→ extract INSTR 十二键
→ validateCharacterSnapshotInstrV1
→ permissionProfileRef ExactRef "permission-profile"
→ freeze INSTR value + permissionProfileRef
   或 CHARACTER_INPUT_INVALID / INSTR 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`CharacterSnapshot.permissionProfileRef`；INSTR；17-CHAR / 18-INSTR ExactRef leftover 纪律；CTR-ITEM-18 `CHARACTER_INPUT_INVALID`。禁止发明 `CHARACTER_PERM_INVALID`。禁止占用 `FX-ITEM-18-001`～`034`。禁止调用 PROMPT / STAMP / TIME / BIND / SNAP / OWNER / kernel `validateExactRef`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-INSTR.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-PERM.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/domain/snapshot-perm.ts
packages/sdk/test/fixtures/item-18/character-snapshot-perm.v1.json
packages/sdk/test/item-18/p0/character-snapshot-perm.test.ts
```

禁止改 001-A～E / OWNER / DELETE / BINDING / SNAP / BIND / TIME / STAMP / PROMPT / INSTR / 003-* / 008-* 产品函数体。禁止占用 `FX-ITEM-18-001`～`034`。禁止把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 / 17-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-19 KEEP 产品或文档。

禁止键：`integrityFingerprint` / `modelBinding` / `modelReasoningEffort` / `sandboxMode` / `memoryPolicyRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-18-041

**Surface：** `packages/sdk/src/character/domain/snapshot-perm.ts#validateCharacterSnapshotPermV1`。无 public export。

**输入 / 输出：** closed 十三键 → frozen `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef, permissionProfileRef }`。前十二键为 INSTR frozen 成功值。`permissionProfileRef` leftover ExactRef `"permission-profile"`。

**稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `CHARACTER_PERM_INVALID` / `CHARACTER_INSTR_INVALID` / `CHARACTER_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。INSTR 错误原样。

**Mock / 消费方：** focused `FX-ITEM-18-035`。INSTR 回归。不要冻 001 整页。

**版本：** `1`。persist / leftover 钉 digest / leftover 钉 modelBinding / leftover 钉 sandboxMode / leftover 钉 memoryPolicyRef / 独立 `{ permissionProfileRef }` / 整包喂 INSTR / 缺 permissionProfileRef 退回 INSTR / 抽出 PROMPT/STAMP/TIME / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 Date。

## 7. 验收

`character-snapshot-perm.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-035",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | INSTR 十二键 + `permissionProfileRef={kind:"permission-profile",id:"pp.1",revision:1}` → `ok` |
| `extra-hash` | 根含 `integrityFingerprint` → `CHARACTER_INPUT_INVALID` |
| `extra-model` | 根含 `modelBinding` → `CHARACTER_INPUT_INVALID` |
| `missing-perm` | 无 `permissionProfileRef` → `CHARACTER_INPUT_INVALID` |
| `missing-instr` | 无 `developerInstructionsRef` → `CHARACTER_INPUT_INVALID` |
| `wrong-kind` | `permissionProfileRef.kind="memory-policy"` → `CHARACTER_INPUT_INVALID` |
| `extra-root` | 根含 `persist` → `CHARACTER_INPUT_INVALID` |
| `unknown-state` | `state="archived"` → `CHARACTER_INPUT_INVALID` |

另证：源码必须含 `validateCharacterSnapshotInstrV1`。源码不得含 `validateCharacterSnapshotPromptV1` / `validateCharacterSnapshotStampV1` / `validateCharacterSnapshotTimeV1` / `validateCharacterSnapshotBindV1` / `validateCharacterSnapshotCoreV1` / `validateExactRef` / `classifySandboxModeV1` / `CHARACTER_PERM_INVALID` / `CHARACTER_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `memory/domain` / `policy/domain`。INSTR 回归仍绿。INSTR 合法十二键对本刀非法。本刀合法十三键对 INSTR 非法。PROMPT 合法十一键对本刀非法。`schemaVersion="1"` 另证非法。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/character-snapshot-perm.test.ts packages/sdk/test/item-18/p0/character-snapshot-instr.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/character/domain/snapshot-perm.ts packages/sdk/test/item-18/p0/character-snapshot-perm.test.ts
git diff --check -- packages/sdk/src/character/domain/snapshot-perm.ts packages/sdk/test/fixtures/item-18/character-snapshot-perm.v1.json packages/sdk/test/item-18/p0/character-snapshot-perm.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 INSTR；抽出十二键，不整包喂；不 persist / digest / Date；不发明 `CHARACTER_PERM_INVALID` / `CHARACTER_SNAPSHOT_INVALID`；缺 permissionProfileRef 不得退回 INSTR；不调用 PROMPT / STAMP / TIME / BIND / SNAP / OWNER / kernel `validateExactRef`；不钉 fingerprint / sandboxMode / memoryPolicyRef
- [x] legal-min 合法；extra hash/model/root；missing-perm / missing-instr / wrong-kind / unknown-state 为 `CHARACTER_INPUT_INVALID`
- [x] 不改 INSTR / PROMPT / STAMP / TIME 产品；18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 / 17-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 digest / leftover 钉 modelBinding / leftover 钉 sandboxMode / leftover 钉 memoryPolicyRef / 缺 permissionProfileRef 退回 INSTR / 抽出 PROMPT/STAMP/TIME / 独立 `{ permissionProfileRef }` wrap / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
