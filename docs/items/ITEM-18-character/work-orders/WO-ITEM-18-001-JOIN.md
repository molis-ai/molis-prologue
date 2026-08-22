# WO-ITEM-18-001-JOIN CharacterSnapshot INSTR+memoryPolicyRef 信封 Domain（抽出 INSTR / ExactRef memory-policy / 无 permissionProfileRef）

> 本页是 ACT-ITEM-18-001 的 **001-JOIN** 唯一开工入口。实现者只读本页、CTR-ITEM-18-043、公共类型 `CharacterSnapshot` 的 INSTR 十二键 + `memoryPolicyRef`、已验收 [`001-INSTR`](./WO-ITEM-18-001-INSTR.md)、[`001-PERM`](./WO-ITEM-18-001-PERM.md) 兄弟信封、[`001-MPOL`](./WO-ITEM-18-001-MPOL.md) 另一闭集、23-JOIN wrapping POLICY leftover-pin previewRef / 31-JOIN wrapping RECEIPT leftover-pin resultingObservationRef 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef, memoryPolicyRef }` → **必须抽出** INSTR 十二键。**不是** INSTR 再包一层 developerInstructionsRef。**不是** 独立 `{ memoryPolicyRef }` wrap。**不是** 抽出 PERM。**不是** wrapping INSTR leftover-pin permissionProfileRef（重冻 PERM）。**不是** wrapping PERM leftover-pin memoryPolicyRef（重冻 MPOL）。**不是** wrapping MPOL leftover-pin digest / modelBinding / sandboxMode。**不是** wrapping INSTR leftover-pin 两枚 NEW optional。**不是** wrapping PROMPT leftover-pin memoryPolicyRef（一次跳过 `developerInstructionsRef` **和** `permissionProfileRef`）。**不是** leftover 钉 `integrityFingerprint` identity。**不是** leftover 钉 `modelBinding`。**不是** leftover 钉 `sandboxMode`（ITEM-12 owner）。**不是** leftover 钉 persist。**不是** dual-required `permissionProfileRef`+`memoryPolicyRef`（那是 MPOL）。**不是** 可选缺省退回 INSTR。**不是** classify 微 WO。**不得把 18-001 / 18-003 / 18-008 / 20-001 / 22-001-A / 21-001-A / 28-001 / 31-001 / 29-001 / 16-001 / 15-001 / 17-001 / 19-001 / 23-001-A / 10-005 整页标 ready。** 不得改 001-A～E / OWNER / DELETE / BINDING / SNAP / BIND / TIME / STAMP / PROMPT / INSTR / PERM / MPOL / 003-* / 008-* 产品函数体。不得占用 `FX-ITEM-18-001`～`036`。字母名是 **`JOIN`**。路径 `WO-ITEM-18-001-JOIN`。不得用 MPOL（`WO-ITEM-18-001-MPOL` 已存在 wrapping PERM leftover-pin memoryPolicyRef）。不得用 PERM（`WO-ITEM-18-001-PERM` 已存在 wrapping INSTR leftover-pin permissionProfileRef）。路径与 `WO-ITEM-15-001-JOIN` / `WO-ITEM-16-001-JOIN` / `WO-ITEM-17-001-JOIN` / `WO-ITEM-20-001-JOIN` / `WO-ITEM-23-001-JOIN` / `WO-ITEM-29-001-JOIN` / `WO-ITEM-31-001-JOIN` 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-001` 切片 `18-001-JOIN` / `CTR-ITEM-18-043` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + INSTR 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateCharacterSnapshotJoinV1`。**不覆盖** digest / modelBinding / sandboxMode / persist / wrapping INSTR leftover-pin permissionProfileRef / wrapping PERM leftover-pin memoryPolicyRef / wrapping MPOL leftover-pin digest/modelBinding/sandboxMode / wrapping PROMPT leftover-pin memoryPolicyRef / leftover 钉 permissionProfileRef / 001 整页 |
| 已完成前置 | `WO-ITEM-18-001-INSTR` `done/accepted`。本刀必须调用 INSTR。不得把 `memoryPolicyRef` 喂给 INSTR。**禁止**调用 PERM / MPOL / PROMPT / STAMP / TIME / BIND / SNAP / kernel `validateExactRef` / `classifySandboxModeV1` |
| 直接后继 | leftover integrityFingerprint digest / modelBinding / sandboxMode / persist 仍开。无下一枚 sequential ExactRef optional。001 / 003 / 008 整页仍 blocked。不得把 18-001 / 18-003 / 18-008 / 20-001 / 22-001-A / 21-001-A / 28-001 / 31-001 / 29-001 / 16-001 / 15-001 / 17-001 / 19-001 / 23-001-A / 10-005 标 ready |
| 迁移分类 | `适配复用` 001-INSTR + ExactRef leftover（23-JOIN wrapping POLICY leftover-pin previewRef / 31-JOIN wrapping RECEIPT leftover-pin resultingObservationRef 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 十三键 INSTR 十二键 + `memoryPolicyRef` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"memory-policy"`） |
| `02` integrityFingerprint digest / modelBinding / sandboxMode / persist | **out of scope** |
| `03` wrapping INSTR leftover-pin permissionProfileRef / wrapping PERM leftover-pin memoryPolicyRef / wrapping MPOL leftover-pin digest/modelBinding/sandboxMode / wrapping PROMPT leftover-pin memoryPolicyRef / leftover 钉 permissionProfileRef / dual-required | **out of scope** |
| `04` 18-001 / 18-003 / 18-008 / 20-001 / 22-001-A / 21-001-A / 28-001 / 31-001 / 29-001 / 16-001 / 15-001 / 17-001 / 19-001 / 23-001-A / 10-005 整页 | **out of scope** |

本页关闭 001 leftover 的 **CharacterSnapshot INSTR+memoryPolicyRef 信封 Domain** 半边。不把 001 标 ready。digest / modelBinding / sandboxMode / persist 仍开。禁止独立 `{ memoryPolicyRef }` wrap。禁止可选缺省退回 INSTR（缺 `memoryPolicyRef` 必须 `CHARACTER_INPUT_INVALID`，不得当 INSTR 成功）。禁止发明 `CHARACTER_JOIN_INVALID` / `CHARACTER_MPOL_INVALID` / `CHARACTER_PERM_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。禁止 leftover 钉 `integrityFingerprint` identity。禁止 leftover 钉 `modelBinding`。禁止 leftover 钉 `sandboxMode`。禁止 leftover 钉 persist。禁止 leftover 钉 `permissionProfileRef`。禁止 dual-required `permissionProfileRef`+`memoryPolicyRef`。禁止缺 `memoryPolicyRef` 退回 INSTR。禁止把 INSTR 整包喂（INSTR FORBIDDEN 含 `memoryPolicyRef` 与 `permissionProfileRef`）。禁止调用 PERM 产品。禁止调用 MPOL 产品。禁止调用 PROMPT / STAMP / TIME / BIND / SNAP。禁止调用 kernel `validateExactRef`。禁止调用 `classifySandboxModeV1`。禁止另建 classify。禁止 `new Date`。禁止重冻 PERM。禁止重冻 MPOL。禁止 wrapping INSTR leftover-pin permissionProfileRef。禁止 wrapping PERM leftover-pin memoryPolicyRef。禁止 wrapping MPOL leftover-pin digest / modelBinding / sandboxMode。禁止 wrapping PROMPT leftover-pin memoryPolicyRef。禁止 wrapping TONE leftover-pin permissionProfile。禁止 wrapping CHAR leftover-pin refinement。

INSTR 已收口十二键，把 `memoryPolicyRef` 当 extra（FORBIDDEN 含 `memoryPolicyRef` 与 `permissionProfileRef`）。INSTR extra-memory 仍为 INSTR extra。公共类型写 `memoryPolicyRef?: ExactRef<"memory-policy">`，与 `permissionProfileRef?: ExactRef<"permission-profile">` 独立。PERM 已 leftover 钉 INSTR 十二键 + `permissionProfileRef` 兄弟信封（PARENT 形）。MPOL wrapping PERM leftover-pin `memoryPolicyRef` 是另一闭集（PERM 十三键再加 `memoryPolicyRef`，LINE 形十四键含 `permissionProfileRef`）；不得重冻 MPOL。本刀 leftover 钉该 ExactRef 为新信封必填键（sequential optional-as-required **一枚 NEW 键**）。`permissionProfileRef` 已由 PERM 领取，本刀 **只** NEW 一枚 `memoryPolicyRef`，根上 **无** `permissionProfileRef`。这与 23-JOIN 抽出 POLICY leftover 钉 `previewRef`（该字段已由兄弟 PREVIEW leftover 钉在 EXPIRE wrap 上）同形；与 31-JOIN 抽出 RECEIPT leftover 钉 `resultingObservationRef` 同形。wrapping INSTR leftover-pin `permissionProfileRef` 会重冻 PERM。wrapping PERM leftover-pin `memoryPolicyRef` 会重冻 MPOL。wrapping MPOL leftover-pin digest / modelBinding / sandboxMode 禁止。wrapping PROMPT leftover-pin memoryPolicyRef 一次跳过 `developerInstructionsRef` **和** `permissionProfileRef`，比 16/23/31-JOIN 多跳一层，禁止。dual-required `permissionProfileRef`+`memoryPolicyRef` 是 MPOL。本刀独立可观察：INSTR 合法十二键对本刀非法。本刀合法十三键对 INSTR 非法。缺 `memoryPolicyRef` 不得退回 INSTR。PERM 合法十三键对本刀非法。MPOL 合法十四键对本刀非法。PROMPT 合法十一键对本刀非法。

## 1. 功能与目标

给 Character snapshot 一条同步 Domain：closed 十三键 → 抽出 INSTR 十二键，leftover 钉 `memoryPolicyRef` ExactRef `"memory-policy"`，冻结 INSTR 成功值 + `memoryPolicyRef` 或稳定错误。不算 digest，不 persist，不解析 Date，不钉 modelBinding / sandboxMode / permissionProfileRef。

用户结果：合法十三键得到 frozen snapshot；缺 `memoryPolicyRef`、extra-key、错误 kind、或 INSTR 失败则稳定 `CHARACTER_INPUT_INVALID`（INSTR 原样码）。

### 1.1 leftover 钉

根闭集恰好十三键：INSTR 十二键 + `memoryPolicyRef`。

Root closed set = `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef, memoryPolicyRef }`。

LEGAL_JOIN = LEGAL_INSTR + `memoryPolicyRef:{kind:"memory-policy",id:"mp.1",revision:1}`。LEGAL_INSTR 取自 `FX-ITEM-18-034` `legal-min`（十二键，无 `memoryPolicyRef`）。LEGAL_JOIN 即 INSTR extra-memory 输入。LEGAL_PERM = LEGAL_INSTR + `permissionProfileRef:{kind:"permission-profile",id:"pp.1",revision:1}`。LEGAL_MPOL = LEGAL_PERM + `memoryPolicyRef:{kind:"memory-policy",id:"mp.1",revision:1}`。LEGAL_PROMPT 为 INSTR 去掉 `developerInstructionsRef`。

优先级：根信封 → 抽出 INSTR 十二键 → leftover 钉 `memoryPolicyRef` ExactRef `"memory-policy"`。

- **必须**调用 `validateCharacterSnapshotInstrV1`。只传 INSTR 十二键。INSTR 错误原样返回。**禁止**把 `memoryPolicyRef` 放进喂给 INSTR 的对象
- **禁止**把同一根对象整包喂给 INSTR。这不是薄 concat
- **禁止**独立闭集 `{ memoryPolicyRef }`（ExactRef wrap 过薄）。**禁止**独立 INSTR 十二键 wrap（INSTR 已验收）
- **禁止**调用 `validateCharacterSnapshotPermV1`。PERM 与本刀是兄弟，不是前置抽出
- **禁止**调用 `validateCharacterSnapshotMpolV1`。抽出 MPOL / wrapping PERM leftover-pin `memoryPolicyRef` 会重冻 MPOL
- **禁止**调用 `validateCharacterSnapshotPromptV1` / `validateCharacterSnapshotStampV1` / `validateCharacterSnapshotTimeV1` / `validateExactRef` / `classifySandboxModeV1` / `sha256Digest` / `new Date`
- `memoryPolicyRef` leftover 钉 ExactRef `"memory-policy"` 三键 `{kind,id,revision}`：`kind==="memory-policy"`；id UTF-8 1..256 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision 整数 1..2147483647 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 INSTR / PERM / MPOL 同一套 in-domain ExactRef leftover，**不**调用 kernel `validateExactRef`
- extra including `permissionProfileRef` / `integrityFingerprint` / `modelBinding` / `modelReasoningEffort` / `sandboxMode` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `CHARACTER_INPUT_INVALID`，子 Domain=0
- INSTR 合法十二键缺 `memoryPolicyRef` → 本刀 `CHARACTER_INPUT_INVALID`（INSTR 会接受；本刀独立可观察）。**禁止**缺省退回 INSTR
- 本刀合法十三键对 INSTR 非法（INSTR extra `memoryPolicyRef`；INSTR extra-memory 仍为 INSTR extra）
- PERM 合法十三键出现在根 → 本刀 `CHARACTER_INPUT_INVALID`（含 `permissionProfileRef`、缺 `memoryPolicyRef`；不得抽出 PERM）
- MPOL 合法十四键出现在根 → 本刀 `CHARACTER_INPUT_INVALID`（含 `permissionProfileRef`；不得抽出 MPOL）
- PROMPT 合法十一键出现在根 → 本刀 `CHARACTER_INPUT_INVALID`
- 不发明 `CHARACTER_JOIN_INVALID` / `CHARACTER_MPOL_INVALID` / `CHARACTER_PERM_INVALID` / `CHARACTER_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。INSTR 错误原样
- **禁止** leftover 钉 persist / Date / digest / modelBinding / sandboxMode / permissionProfileRef
- **禁止** wrapping INSTR leftover-pin permissionProfileRef（callee 必须是 INSTR；那是 PERM）
- **禁止** wrapping PERM leftover-pin memoryPolicyRef（那是 MPOL）
- **禁止** wrapping MPOL leftover-pin digest / modelBinding / sandboxMode
- **禁止** wrapping PROMPT leftover-pin memoryPolicyRef（一次跳过 `developerInstructionsRef` **和** `permissionProfileRef`）
- **禁止** wrapping TONE leftover-pin permissionProfile
- **禁止** wrapping CHAR leftover-pin refinement
- **禁止** dual-required。`permissionProfileRef` 已由 PERM 领取。本刀只 NEW `memoryPolicyRef`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `hooks/domain` / `skill/domain` / `memory/domain` / `policy/domain` / `artifact/domain`

缺必填 → `CHARACTER_INPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef, memoryPolicyRef } }`，其中前十二键为 INSTR frozen 成功值，`memoryPolicyRef` leftover frozen。成功值不得含 `permissionProfileRef` / `integrityFingerprint` / `persist`。

### 1.2 非目标

digest；modelBinding；sandboxMode；persist；抽出 PERM；抽出 MPOL；抽出 PROMPT / STAMP；独立 `{ memoryPolicyRef }` wrap；缺 memoryPolicyRef 退回 INSTR；wrapping INSTR leftover-pin permissionProfileRef；wrapping PERM leftover-pin memoryPolicyRef；wrapping MPOL leftover-pin digest/modelBinding/sandboxMode；wrapping PROMPT leftover-pin memoryPolicyRef；dual-required；leftover 钉 permissionProfileRef；重冻 PERM；重冻 MPOL；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `memoryPolicyRef?: ExactRef<"memory-policy">`，与 `permissionProfileRef?: ExactRef<"permission-profile">` 独立。INSTR FORBIDDEN 含 `memoryPolicyRef` 与 `permissionProfileRef`。extra-memory 仍为 INSTR extra。`permissionProfileRef` 已由 PERM leftover 钉，本刀只 NEW 一枚键。PERM 已 leftover 钉 INSTR+permissionProfileRef 兄弟信封；JOIN 是 INSTR 十二键 + memoryPolicyRef。MPOL wrapping PERM leftover-pin memoryPolicyRef 是另一闭集，不得重冻。`integrityFingerprint` 不得 leftover 钉 identity。架构 `classifyPath` 只认 `character/domain/`。路径 `WO-ITEM-18-001-JOIN`。不 import PERM / MPOL / PROMPT / STAMP / ITEM-23 / ITEM-17 产品。INSTR 十二键信封保持关闭；本刀是新的十三键包装信封，不改 INSTR 产品。本刀不解 persist / digest / Date。15-JOIN / 16-JOIN / 17-JOIN / 20-JOIN / 23-JOIN / 29-JOIN / 31-JOIN 是其他 Item 路径，不得混用。

## 3. 架构位置与调用链

```text
validateCharacterSnapshotJoinV1(LEGAL_JOIN)
→ 根十三键
→ extract INSTR 十二键
→ validateCharacterSnapshotInstrV1
→ memoryPolicyRef ExactRef "memory-policy"
→ freeze INSTR value + memoryPolicyRef
   或 CHARACTER_INPUT_INVALID / INSTR 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-18 Domain。上游：INSTR。下游：focused 测试。不跨 ITEM-17 / ITEM-19 / ITEM-23。

### 3.1 只读 accepted source

`CharacterSnapshot.memoryPolicyRef`；001-INSTR；001-PERM 兄弟纪律；001-MPOL 另一闭集不得重冻；23-JOIN wrapping POLICY leftover-pin previewRef；31-JOIN wrapping RECEIPT leftover-pin resultingObservationRef；CTR-ITEM-18 `CHARACTER_INPUT_INVALID`。禁止发明 `CHARACTER_JOIN_INVALID` / `CHARACTER_MPOL_INVALID` / `CHARACTER_PERM_INVALID`。禁止占用 `FX-ITEM-18-001`～`036`。禁止调用 PERM / MPOL / PROMPT / STAMP / kernel `validateExactRef`。禁止重冻 MPOL。禁止重冻 PERM。禁止另建 classify。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-INSTR.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-JOIN.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/domain/snapshot-join.ts
packages/sdk/test/fixtures/item-18/character-snapshot-join.v1.json
packages/sdk/test/item-18/p0/character-snapshot-join.test.ts
```

禁止改 001-A～E / OWNER / DELETE / BINDING / SNAP / BIND / TIME / STAMP / PROMPT / INSTR / PERM / MPOL / 003-* / 008-* 产品函数体。禁止占用 `FX-ITEM-18-001`～`036`。禁止把 18-001 / 18-003 / 18-008 / 20-001 / 22-001-A / 21-001-A / 28-001 / 31-001 / 29-001 / 16-001 / 15-001 / 17-001 / 19-001 / 23-001-A / 10-005 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句；主 Session 串行；**本刀设计关闭不写 roadmap**。禁止改 ITEM-23 产品或文档。禁止改 ITEM-17 产品或文档。禁止改 `docs/wyj-verify/`。禁止改 `docs/ox-check/`。禁止改 `packages/sdk/src/artifact/**`。禁止 import `session/domain` / `skill/domain` / `memory/domain` / `policy/domain`。

禁止键：`permissionProfileRef` / `integrityFingerprint` / `modelBinding` / `modelReasoningEffort` / `sandboxMode` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

模块职责：根闭集校验；抽出 INSTR 十二键；in-domain ExactRef leftover；冻结成功值。不复制 INSTR 十二键校验。不调用 PERM。不调用 MPOL。不调用 PROMPT / STAMP。

## 5. Contract

### CTR-ITEM-18-043

**Surface：** `packages/sdk/src/character/domain/snapshot-join.ts#validateCharacterSnapshotJoinV1`。无 public export。

**输入 / 输出：** closed 十三键 → frozen INSTR 成功值 + `memoryPolicyRef`。前十二键为 INSTR frozen 成功值。`memoryPolicyRef` leftover ExactRef `"memory-policy"`。

**稳定错误：** `CHARACTER_INPUT_INVALID` 及 INSTR 原样码。本切片不发 `CHARACTER_JOIN_INVALID` / `CHARACTER_MPOL_INVALID` / `CHARACTER_PERM_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-18-037`。INSTR 回归。不要冻 001 整页。

**版本：** `1`。digest / persist / Date / leftover 钉 modelBinding / leftover 钉 sandboxMode / leftover 钉 permissionProfileRef / wrapping INSTR leftover-pin permissionProfileRef / wrapping PERM leftover-pin memoryPolicyRef / wrapping MPOL leftover-pin digest/modelBinding/sandboxMode / wrapping PROMPT leftover-pin memoryPolicyRef / 独立 `{ memoryPolicyRef }` / 整包喂 INSTR / 缺 memoryPolicyRef 退回 INSTR / 抽出 PERM/MPOL / dual-required / 重冻 PERM / 重冻 MPOL / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数，无共享可变状态。幂等：无副作用。失败：稳定码，不抛。崩溃 / 恢复 / 回滚：N/A，无 I/O。不 persist。不算 digest。不解 Date。不钉 modelBinding / sandboxMode / permissionProfileRef / persist。

## 7. 验收

`character-snapshot-join.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-037",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | INSTR 十二键 + `memoryPolicyRef={kind:"memory-policy",id:"mp.1",revision:1}` → `ok` |
| `extra-perm` | 根含 `permissionProfileRef`（PERM/MPOL 形）→ `CHARACTER_INPUT_INVALID` |
| `extra-hash` | 根含 `integrityFingerprint` → `CHARACTER_INPUT_INVALID` |
| `missing-mpol` | 无 `memoryPolicyRef`（INSTR 十二键）→ `CHARACTER_INPUT_INVALID` |
| `missing-instr` | 有 `memoryPolicyRef`、无 `developerInstructionsRef` → `CHARACTER_INPUT_INVALID` |
| `wrong-kind` | `memoryPolicyRef.kind="permission-profile"` → `CHARACTER_INPUT_INVALID` |
| `extra-root` | 根含 `fingerprint` → `CHARACTER_INPUT_INVALID` |
| `extra-persist` | 根含 `persist` → `CHARACTER_INPUT_INVALID` |

另证：源码必须含 `validateCharacterSnapshotInstrV1`。源码不得含 `validateCharacterSnapshotPermV1` / `validateCharacterSnapshotMpolV1` / `validateCharacterSnapshotPromptV1` / `validateCharacterSnapshotStampV1` / `validateExactRef` / `classifySandboxModeV1` / `CHARACTER_JOIN_INVALID` / `CHARACTER_MPOL_INVALID` / `CHARACTER_PERM_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `memory/domain` / `policy/domain`。INSTR 回归仍绿。INSTR 合法十二键对本刀非法。本刀合法十三键对 INSTR 非法。PERM 合法十三键作为根对本刀非法。MPOL 合法十四键作为根对本刀非法。PROMPT 合法十一键作为根对本刀非法。`memoryPolicyRef.revision=-0` 在 focused TS 另证，不进 JSON。不得 leftover 钉 digest / modelBinding / sandboxMode / persist / permissionProfileRef。不得 wrapping INSTR leftover-pin permissionProfileRef。不得 wrapping PERM leftover-pin memoryPolicyRef。不得 wrapping MPOL leftover-pin digest/modelBinding/sandboxMode。不得 wrapping PROMPT leftover-pin memoryPolicyRef。不得 dual-required。不得重冻 PERM。不得重冻 MPOL。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/character-snapshot-join.test.ts packages/sdk/test/item-18/p0/character-snapshot-instr.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/character/domain/snapshot-join.ts packages/sdk/test/item-18/p0/character-snapshot-join.test.ts
git diff --check -- packages/sdk/src/character/domain/snapshot-join.ts packages/sdk/test/fixtures/item-18/character-snapshot-join.v1.json packages/sdk/test/item-18/p0/character-snapshot-join.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 INSTR；抽出十二键，不整包喂；不 persist / digest / Date；不发明 `CHARACTER_JOIN_INVALID` / `CHARACTER_MPOL_INVALID` / `CHARACTER_PERM_INVALID` / `CHARACTER_SNAPSHOT_INVALID`；缺 memoryPolicyRef 不得退回 INSTR；不调用 PERM / MPOL / PROMPT / STAMP / kernel `validateExactRef` / `classifySandboxModeV1`；不钉 digest / modelBinding / sandboxMode / persist / permissionProfileRef；不 wrapping INSTR leftover-pin permissionProfileRef；不 wrapping PERM leftover-pin memoryPolicyRef；不 wrapping MPOL leftover-pin digest/modelBinding/sandboxMode；不 wrapping PROMPT leftover-pin memoryPolicyRef；不 dual-required；不重冻 PERM；不重冻 MPOL
- [x] legal-min 合法；extra perm/hash/root/persist；missing-mpol / missing-instr / wrong-kind 为 `CHARACTER_INPUT_INVALID`
- [x] 不改 INSTR / PERM / MPOL / PROMPT 产品；18-001 / 18-003 / 18-008 / 20-001 / 22-001-A / 21-001-A / 28-001 / 31-001 / 29-001 / 16-001 / 15-001 / 17-001 / 19-001 / 23-001-A / 10-005 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 digest / leftover 钉 modelBinding / leftover 钉 sandboxMode / leftover 钉 persist / leftover 钉 permissionProfileRef / wrapping INSTR leftover-pin permissionProfileRef / wrapping PERM leftover-pin memoryPolicyRef / wrapping MPOL leftover-pin digest/modelBinding/sandboxMode / wrapping PROMPT leftover-pin memoryPolicyRef / 调用 PERM 产品 / 调用 MPOL 产品 / 独立 `{ memoryPolicyRef }` wrap / 缺 memoryPolicyRef 退回 INSTR / dual-required / 重冻 PERM / 重冻 MPOL / 另建 classify / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。

1. 确认页首 `ready/ready`。
2. 本刀设计关闭不写产品、不 commit、不改 roadmap。
3. 实现阶段写 Domain + fixture + focused test，跑 §7。
4. 不得改 18-001 / 18-003 / 18-008 / 20-001 / 22-001-A / 21-001-A / 28-001 / 31-001 / 29-001 / 16-001 / 15-001 / 17-001 / 19-001 / 23-001-A / 10-005 页首为 ready。
