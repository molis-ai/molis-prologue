# WO-ITEM-20-001-RESUME Skill finite resume 信封 Domain（无 abortSignal / 无 persist / 无 digest）

> 本页是 ACT-ITEM-20-001 的 **001-RESUME** 唯一开工入口。实现者只读本页、CTR-ITEM-20-051、公共类型 `FiniteSkillResumeInput` 的 `runRef`/`expectedRevision`/`idempotencyKey`、已验收 [`001-COMMIT`](../../ITEM-31-ui-control/work-orders/WO-ITEM-31-001-COMMIT.md) ExactRef+revision+identity leftover、15-001-ID identity leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ runRef, expectedRevision, idempotencyKey }` → leftover 钉一枚 ExactRef + revision + 身份串。**不是** FETCH 再包一层 exactCommit。**不是** 独立 `{ runRef }` wrap。**不是** timeout 数值界。**不是** persist-intent。**不是** `prologue.skill.input.v1`。**不是** classify 微 WO。**不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT / FETCH 产品函数体。不得占用 `FX-ITEM-20-001`～`048`。字母名是 **`RESUME`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-RESUME` / `CTR-ITEM-20-051` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + FETCH 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateFiniteSkillResumeInputV1`。**不覆盖** abortSignal / persist / timeout 数值界 / digest / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-FETCH` `done/accepted`。本刀 **禁止** 调用 FETCH / EXACT / RESOLVE / PACK / META（resume 无 `exactCommit`/`packSourceRef`） |
| 直接后继 | leftover Skill intent 核心信封已由 [`WO-ITEM-20-001-INTENT`](./WO-ITEM-20-001-INTENT.md) 领取。leftover persist-intent / timeout 数值界 / secrets 数组 / SkillResourceDeclaration.maxBytes / allowedToolRefs 数组长度 / commitHash digest 公式仍开。001 整页仍 blocked。不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + revision leftover + identity leftover（COMMIT / UPDATE 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 `{ runRef, expectedRevision, idempotencyKey }` + ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` persist-intent / timeout 数值界 / secrets 数组 | **out of scope** |
| `03` commitHash digest 公式 / `prologue.skill.input.v1` | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **finite resume 信封 Domain** 半边。不把 001 标 ready。persist / timeout 仍开。禁止独立 `{ runRef }` wrap。禁止发明 `SKILL_RESUME_INVALID`。禁止发明 `SKILL_PACK_INVALID`。禁止调用 FETCH。禁止 leftover 钉 hashes identity。

FETCH 已收口三键含 `exactCommit`。公共类型 `FiniteSkillResumeInput` 三必填键已写死；`abortSignal` extra。本刀独立可观察：FETCH 合法三键对本刀非法。本刀合法三键对 FETCH 非法。

## 1. 功能与目标

给 finite skill resume 一条同步 Domain：closed `{ runRef, expectedRevision, idempotencyKey }` → 冻结三键信封或稳定错误。不 dispatch，不 persist，不算 digest。

### 1.1 leftover 钉

根闭集恰好三键：`runRef`、`expectedRevision`、`idempotencyKey`。

优先级：根信封 → leftover 钉 `runRef` ExactRef `"finite-skill-run"` → leftover 钉 `expectedRevision` 正整数 → leftover 钉 `idempotencyKey` identity。

- **禁止**调用 `validateSkillPackFetchInputV1` / `validateSkillPackExactCommitCoreV1` / `validateSkillPackResolveInputV1` / `validateSkillRegisterPackV1`
- **禁止**独立闭集 `{ runRef }`（ExactRef wrap 过薄）
- `runRef` leftover 钉 `ExactRef<"finite-skill-run">` 三键 `{ kind, id, revision }`：`kind==="finite-skill-run"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`。字符串 `"1"` 非法。`0` 非法
- `idempotencyKey` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则
- extra-key including `abortSignal` / `args` / `argsHash` / `skillRef` / `exactCommit` / `deadlineAt` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SKILL_INVALID_MANIFEST`
- FETCH 合法三键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`（FETCH 会接受；本刀独立可观察）
- 本刀合法三键对 FETCH 非法（FETCH extra `runRef`）
- 不发明 `SKILL_RESUME_INVALID` / `SKILL_PACK_INVALID` / `prologue.skill.input.v1`
- **禁止** leftover 钉 timeout 数值界、secrets 数组、commitHash digest 公式
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `artifact/domain` / `delivery/domain` / `plugin/domain` / `ui-control/domain`

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ runRef, expectedRevision, idempotencyKey } }`，递归 freeze。成功值不得含 `abortSignal`。

### 1.2 非目标

abortSignal；persist；timeout 数值界；digest；独立 `{ runRef }`；FETCH wrap；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `FiniteSkillResumeInput` 三必填键。`abortSignal` extra。架构 `classifyPath` 只认 `skill/domain/`。不 import FETCH 产品。不发明 persist tag。

## 3. 架构位置与调用链

```text
validateFiniteSkillResumeInputV1({ runRef, expectedRevision, idempotencyKey })
→ 根三键
→ ExactRef finite-skill-run
→ integer expectedRevision
→ identity idempotencyKey
→ freeze 或 SKILL_INVALID_MANIFEST
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`FiniteSkillResumeInput` 三键；31-001-COMMIT ExactRef+revision+identity leftover；15-001-ID identity leftover；CTR-ITEM-20-001 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_RESUME_INVALID`。禁止占用 `FX-ITEM-20-001`～`048`。禁止调用 FETCH / EXACT / PACK 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-FETCH.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-RESUME.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/resume-input.ts
packages/sdk/test/fixtures/item-20/resume-input.v1.json
packages/sdk/test/item-20/p0/resume-input.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT / FETCH 产品函数体。禁止占用 `FX-ITEM-20-001`～`048`。禁止把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `artifact/domain` / `delivery/domain` / `plugin/domain` / `ui-control/domain`。禁止改 ITEM-23 文档或 `artifact/domain` 产品。

禁止键：`abortSignal` / `args` / `argsHash` / `skillRef` / `exactCommit` / `deadlineAt` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-20-051

**Surface：** `packages/sdk/src/skill/domain/resume-input.ts#validateFiniteSkillResumeInputV1`。无 public export。

**输入 / 输出：** closed 三键 → frozen 同三键。

**稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_RESUME_INVALID` / `SKILL_PACK_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-20-049`。001-FETCH 回归。不要冻 001 整页。

**版本：** `1`。persist / timeout / digest / 独立 `{ runRef }` / 调用 FETCH / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不 dispatch。

## 7. 验收

`resume-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-049",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `runRef.kind="finite-skill-run"` + `id="run.1"` + `expectedRevision=1` + `idempotencyKey="resume.1"` → `ok` |
| `extra-abort` | 根含 `abortSignal` → `SKILL_INVALID_MANIFEST` |
| `extra-hash` | 根含 `argsHash` → `SKILL_INVALID_MANIFEST` |
| `missing-run` | 无 `runRef` → `SKILL_INVALID_MANIFEST` |
| `missing-key` | 无 `idempotencyKey` → `SKILL_INVALID_MANIFEST` |
| `wrong-kind` | `runRef.kind="skill"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `persist` → `SKILL_INVALID_MANIFEST` |
| `zero-revision` | `expectedRevision=0` → `SKILL_INVALID_MANIFEST` |

另证：源码不得含 `validateSkillPackFetchInputV1` / `validateSkillPackExactCommitCoreV1` / `validateSkillPackResolveInputV1` / `new Date` / `SKILL_RESUME_INVALID` / `SKILL_PACK_INVALID` / `sha256Digest` / `prologue.skill.input.v1` / `from "../../host` / `artifact/domain` / `delivery/domain` / `plugin/domain` / `ui-control/domain`。001-FETCH 回归仍绿。FETCH 合法三键对本刀非法。本刀合法三键对 FETCH 非法。`expectedRevision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/resume-input.test.ts packages/sdk/test/item-20/p0/pack-fetch.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/resume-input.ts packages/sdk/test/item-20/p0/resume-input.test.ts
git diff --check -- packages/sdk/src/skill/domain/resume-input.ts packages/sdk/test/fixtures/item-20/resume-input.v1.json packages/sdk/test/item-20/p0/resume-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 FETCH / EXACT / digest；不发明 `SKILL_RESUME_INVALID`；不解 persist / timeout
- [x] legal-min 合法；extra abort/hash/root；missing-run / missing-key / wrong-kind / zero-revision 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 FETCH / EXACT 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist-intent / timeout 数值界 / leftover 钉 hashes identity / 独立 `{ runRef }` / 调用 FETCH / 把 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 页首为 ready。
