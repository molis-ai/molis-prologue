# WO-ITEM-18-001-MPOL CharacterSnapshot memoryPolicyRef 信封 Domain（抽出 PERM / ExactRef memory-policy / 无 fingerprint）

> 本页是 ACT-ITEM-18-001 的 **001-MPOL** 唯一开工入口。实现者只读本页、CTR-ITEM-18-042、公共类型 `CharacterSnapshot` 的 PERM 十三键 + `memoryPolicyRef`、已验收 [`001-PERM`](./WO-ITEM-18-001-PERM.md)、18-001-PERM / 18-001-INSTR ExactRef leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef, permissionProfileRef, memoryPolicyRef }` → **必须抽出** PERM 十三键。**不是** PERM 再包一层 permissionProfileRef。**不是** leftover 钉 `integrityFingerprint` identity。**不是** leftover 钉 `modelBinding`。**不是** leftover 钉 `sandboxMode`（ITEM-12 owner）。**不是** wrapping INSTR leftover-pin permissionProfileRef 与 memoryPolicyRef 双必填（那是两枚 NEW optional 绑在同一信封；PERM 已收口 permissionProfileRef，本刀只 leftover 钉 **一枚** 新键 memoryPolicyRef，顺序与 INSTR wrapping PROMPT leftover-pin developerInstructionsRef 相同）。**不是** persist。**不是** classify 微 WO。**不得把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 / 17-001 / 15-001 整页标 ready。** 不得改 001-A～E / OWNER / DELETE / BINDING / SNAP / BIND / TIME / STAMP / PROMPT / INSTR / PERM / 003-* / 008-* 产品函数体。不得占用 `FX-ITEM-18-001`～`035`。字母名是 **`MPOL`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-001` 切片 `18-001-MPOL` / `CTR-ITEM-18-042` |
| 设计状态 | `ready` |
| 执行状态 | `ready` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateCharacterSnapshotMpolV1`。**不覆盖** fingerprint digest / modelBinding / sandboxMode / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-18-001-PERM` `done/accepted`。本刀必须调用 PERM。不得把 `memoryPolicyRef` 喂给 PERM。**禁止**调用 INSTR / PROMPT / STAMP / TIME / BIND / SNAP / OWNER / BINDING / kernel `validateExactRef` / `classifySandboxModeV1` |
| 直接后继 | leftover integrityFingerprint digest / modelBinding / sandboxMode / persist 仍开。001 整页仍 blocked。不得把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 / 17-001 / 15-001 标 ready |
| 迁移分类 | `适配复用` PERM + ExactRef leftover（18-PERM / 18-INSTR 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 十四键 PERM 十三键 + `memoryPolicyRef` leftover | **closed**（本刀 leftover 钉 ExactRef `"memory-policy"`） |
| `02` integrityFingerprint digest / modelBinding / sandboxMode / persist | **out of scope** |
| `03` 独立 `{ memoryPolicyRef }` wrap / leftover 钉 digest / wrapping INSTR leftover-pin 两枚 NEW optional | **out of scope** |
| `04` 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 / 17-001 / 15-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **CharacterSnapshot memoryPolicyRef 信封 Domain** 半边。不把 001 标 ready。fingerprint / modelBinding / persist 仍开。禁止独立 `{ memoryPolicyRef }` wrap。禁止发明 `CHARACTER_MPOL_INVALID` / `CHARACTER_PERM_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。禁止 leftover 钉 `integrityFingerprint` digest。禁止 leftover 钉 `modelBinding`。禁止 leftover 钉 `sandboxMode`（`classifySandboxModeV1` 属 ITEM-12，character/domain 不得 import `policy/domain`）。禁止 wrapping INSTR leftover-pin permissionProfileRef 与 memoryPolicyRef 两枚 NEW optional。禁止缺 `memoryPolicyRef` 退回 PERM。禁止把 PERM 整包喂（PERM FORBIDDEN 含 `memoryPolicyRef`）。禁止调用 kernel `validateExactRef`。禁止抽出 INSTR / PROMPT / STAMP / TIME。禁止 `new Date`。

PERM 已收口十三键，把 `memoryPolicyRef` 当 extra。公共类型写可选 `memoryPolicyRef?: ExactRef<"memory-policy">`。本刀 leftover 钉该 ExactRef 为新信封必填键（optional-as-required）。permissionProfileRef 已是抽出 PERM 的必填键，不是本刀 NEW leftover。本刀独立可观察：PERM 合法十三键对本刀非法。本刀合法十四键对 PERM 非法。缺 `memoryPolicyRef` 不得退回 PERM。INSTR 合法十二键对本刀非法。

## 1. 功能与目标

给 Character snapshot 一条同步 Domain：closed 十四键 → 抽出 PERM 十三键，leftover 钉 `memoryPolicyRef` ExactRef `"memory-policy"`，冻结 PERM 成功值 + `memoryPolicyRef` 或稳定错误。不 persist，不算 digest，不解 Date，不钉 fingerprint。

### 1.1 leftover 钉

根闭集恰好十四键：`schemaVersion`、`ref`、`state`、`revision`、`metadata`、`skillRefs`、`toolRefs`、`mcpServerRefs`、`createdAt`、`updatedAt`、`promptRef`、`developerInstructionsRef`、`permissionProfileRef`、`memoryPolicyRef`。

优先级：根信封 → 抽出 PERM 十三键 → leftover 钉 `memoryPolicyRef`。

- **必须**调用 `validateCharacterSnapshotPermV1`。只传 PERM 十三键。PERM / INSTR 错误原样返回。**禁止**把 `memoryPolicyRef` 放进喂给 PERM 的对象
- **禁止**把同一根对象整包喂给 PERM
- **禁止**独立闭集 `{ memoryPolicyRef }`。**禁止**独立 PERM 十三键 wrap（PERM 已验收）
- **禁止**调用 `validateCharacterSnapshotInstrV1` / `validateCharacterSnapshotPromptV1` / `validateCharacterSnapshotStampV1` / `validateCharacterSnapshotTimeV1` / `validateCharacterSnapshotBindV1` / `validateCharacterSnapshotCoreV1` / `intersectAndPrepareCharacterOwnerWriteV1` / `validateExactRef` / `sha256Digest` / `classifySandboxModeV1`
- `memoryPolicyRef` leftover 钉 ExactRef `"memory-policy"` 三键 `{ kind, id, revision }`：`kind==="memory-policy"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 PERM 同一套 in-domain ExactRef，**不**调用 kernel `validateExactRef`
- extra-key including `integrityFingerprint` / `modelBinding` / `modelReasoningEffort` / `sandboxMode` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `CHARACTER_INPUT_INVALID`，子 Domain=0
- PERM 合法十三键缺 `memoryPolicyRef` → 本刀 `CHARACTER_INPUT_INVALID`（PERM 会接受）
- 本刀合法十四键对 PERM 非法（PERM extra `memoryPolicyRef`）
- INSTR 合法十二键出现在根 → 本刀 `CHARACTER_INPUT_INVALID`
- 不发明 `CHARACTER_MPOL_INVALID` / `CHARACTER_PERM_INVALID` / `CHARACTER_INSTR_INVALID` / `CHARACTER_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。PERM 错误原样
- **禁止** leftover 钉 persist / Date / digest / modelBinding / sandboxMode
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `memory/domain` / `hooks/domain` / `subagent/domain` / `skill/domain` / `policy/domain`

缺必填 → `CHARACTER_INPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef, permissionProfileRef, memoryPolicyRef } }`，其中前十三键为 PERM frozen 成功值，`memoryPolicyRef` leftover frozen。成功值不得含 `integrityFingerprint` / `modelBinding` / `sandboxMode`。

### 1.2 非目标

integrityFingerprint digest；modelBinding；sandboxMode；persist；独立 `{ memoryPolicyRef }` wrap；抽出 INSTR / PROMPT / STAMP / TIME；wrapping INSTR leftover-pin 两枚 NEW optional；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `memoryPolicyRef?: ExactRef<"memory-policy">`。PERM FORBIDDEN 含 `memoryPolicyRef`。架构 `classifyPath` 只认 `character/domain/`。路径 `WO-ITEM-18-001-MPOL`。

## 3. 架构位置与调用链

```text
validateCharacterSnapshotMpolV1({ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef, permissionProfileRef, memoryPolicyRef })
→ 根十四键
→ extract PERM 十三键
→ validateCharacterSnapshotPermV1
→ memoryPolicyRef ExactRef "memory-policy"
→ freeze PERM value + memoryPolicyRef
   或 CHARACTER_INPUT_INVALID / PERM 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`CharacterSnapshot.memoryPolicyRef`；PERM；18-PERM / 18-INSTR ExactRef leftover 纪律；CTR-ITEM-18 `CHARACTER_INPUT_INVALID`。禁止发明 `CHARACTER_MPOL_INVALID`。禁止占用 `FX-ITEM-18-001`～`035`。禁止调用 INSTR / PROMPT / STAMP / TIME / BIND / SNAP / OWNER / kernel `validateExactRef`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-PERM.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-MPOL.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/domain/snapshot-mpol.ts
packages/sdk/test/fixtures/item-18/character-snapshot-mpol.v1.json
packages/sdk/test/item-18/p0/character-snapshot-mpol.test.ts
```

禁止改 001-A～E / OWNER / DELETE / BINDING / SNAP / BIND / TIME / STAMP / PROMPT / INSTR / PERM / 003-* / 008-* 产品函数体。禁止占用 `FX-ITEM-18-001`～`035`。禁止把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 / 17-001 / 15-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-15 RCPT 产品或文档。

禁止键：`integrityFingerprint` / `modelBinding` / `modelReasoningEffort` / `sandboxMode` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-18-042

**Surface：** `packages/sdk/src/character/domain/snapshot-mpol.ts#validateCharacterSnapshotMpolV1`。无 public export。

**输入 / 输出：** closed 十四键 → frozen `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef, permissionProfileRef, memoryPolicyRef }`。前十三键为 PERM frozen 成功值。`memoryPolicyRef` leftover ExactRef `"memory-policy"`。

**稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `CHARACTER_MPOL_INVALID` / `CHARACTER_PERM_INVALID` / `CHARACTER_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。PERM 错误原样。

**Mock / 消费方：** focused `FX-ITEM-18-036`。PERM 回归。不要冻 001 整页。

**版本：** `1`。persist / leftover 钉 digest / leftover 钉 modelBinding / leftover 钉 sandboxMode / 独立 `{ memoryPolicyRef }` / 整包喂 PERM / 缺 memoryPolicyRef 退回 PERM / 抽出 INSTR/PROMPT/STAMP / wrapping INSTR leftover-pin 两枚 NEW optional / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 Date。

## 7. 验收

`character-snapshot-mpol.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-036",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | PERM 十三键 + `memoryPolicyRef={kind:"memory-policy",id:"mp.1",revision:1}` → `ok` |
| `extra-hash` | 根含 `integrityFingerprint` → `CHARACTER_INPUT_INVALID` |
| `extra-model` | 根含 `modelBinding` → `CHARACTER_INPUT_INVALID` |
| `missing-mpol` | 无 `memoryPolicyRef` → `CHARACTER_INPUT_INVALID` |
| `missing-perm` | 无 `permissionProfileRef` → `CHARACTER_INPUT_INVALID` |
| `wrong-kind` | `memoryPolicyRef.kind="permission-profile"` → `CHARACTER_INPUT_INVALID` |
| `extra-root` | 根含 `persist` → `CHARACTER_INPUT_INVALID` |
| `unknown-state` | `state="archived"` → `CHARACTER_INPUT_INVALID` |

另证：源码必须含 `validateCharacterSnapshotPermV1`。源码不得含 `validateCharacterSnapshotInstrV1` / `validateCharacterSnapshotPromptV1` / `validateCharacterSnapshotStampV1` / `validateCharacterSnapshotTimeV1` / `validateCharacterSnapshotBindV1` / `validateCharacterSnapshotCoreV1` / `validateExactRef` / `classifySandboxModeV1` / `CHARACTER_MPOL_INVALID` / `CHARACTER_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `memory/domain` / `policy/domain`。PERM 回归仍绿。PERM 合法十三键对本刀非法。本刀合法十四键对 PERM 非法。INSTR 合法十二键对本刀非法。`schemaVersion="1"` 另证非法。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/character-snapshot-mpol.test.ts packages/sdk/test/item-18/p0/character-snapshot-perm.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/character/domain/snapshot-mpol.ts packages/sdk/test/item-18/p0/character-snapshot-mpol.test.ts
git diff --check -- packages/sdk/src/character/domain/snapshot-mpol.ts packages/sdk/test/fixtures/item-18/character-snapshot-mpol.v1.json packages/sdk/test/item-18/p0/character-snapshot-mpol.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [ ] 仅 Domain；必须调用 PERM；抽出十三键，不整包喂；不 persist / digest / Date；不发明 `CHARACTER_MPOL_INVALID` / `CHARACTER_SNAPSHOT_INVALID`；缺 memoryPolicyRef 不得退回 PERM；不调用 INSTR / PROMPT / STAMP / TIME / BIND / SNAP / OWNER / kernel `validateExactRef`；不钉 fingerprint / sandboxMode / modelBinding
- [ ] legal-min 合法；extra hash/model/root；missing-mpol / missing-perm / wrong-kind / unknown-state 为 `CHARACTER_INPUT_INVALID`
- [ ] 不改 PERM / INSTR / PROMPT / STAMP 产品；18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 / 17-001 / 15-001 整页仍 blocked
- [ ] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 digest / leftover 钉 modelBinding / leftover 钉 sandboxMode / 缺 memoryPolicyRef 退回 PERM / 抽出 INSTR/PROMPT/STAMP / 独立 `{ memoryPolicyRef }` wrap / wrapping INSTR leftover-pin 两枚 NEW optional / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready / ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 / 17-001 / 15-001 页首为 ready。
