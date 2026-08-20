# WO-ITEM-20-001-K Skill origin domain（app|directory|git-pack，无 source I/O）

> 本页是 ACT-ITEM-20-001 的 **001-K** 唯一开工入口。实现者只读本页、CTR-ITEM-20-024、以及 `SkillRegisterInput.origin` 三字面。不得从 001 整页 source walk、git pack 网络或 fingerprint 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-K` / `CTR-ITEM-20-024` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifySkillOriginV1`：闭集 `{ origin }`。**不覆盖** source walk、git pack、Host network、fingerprint |
| 已完成前置 | `WO-ITEM-20-001-A`～`001-J` `done/accepted`。本刀不调用它们 |
| 直接后继 | leftover Skill register meta 已由 [`WO-ITEM-20-001-META`](./WO-ITEM-20-001-META.md) 关闭。001 整页仍 blocked。不得把 20-001 / 10-002 / 08-004 / 21-001-A / 29-001 标 ready |
| 迁移分类 | `全新实现` origin 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `SkillRegisterInput.origin = app \| directory \| git-pack` | **closed**（本页收窄到 `SKILL_INVALID_MANIFEST`） |
| `02` 001 整页 source I/O / git pack | **out of scope** |
| `03` Host network / `SKILL_MODE_UNAVAILABLE` | **out of scope** |
| `04` 10-002 / 08-004 / 20-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-J 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 source I/O / git pack / fingerprint。不得把 001 / 10-002 / 08-004 整页标 ready。未知字面一律 `SKILL_INVALID_MANIFEST`，不发明 `SKILL_ORIGIN_INVALID`，不发 `SKILL_MODE_UNAVAILABLE`。

## 1. 功能与目标

给 Skill register origin 一条同步 Domain 分类：closed `{ origin }` → 冻结字面量或稳定错误。不读 source，不访问网络，不读 Date。

合同已写死：

- `origin ∈ app | directory | git-pack`
- 本切片把未知字面钉到已有码 `SKILL_INVALID_MANIFEST`，不发明 `SKILL_ORIGIN_INVALID`
- 本切片不发 `SKILL_MODE_UNAVAILABLE`（那是 git pack 缺 Host network 的运行时码，归 001 整页）

extra-key / 缺字段 / 未知字面 / 禁止键 `fingerprint` / `callback` / `execute` / `grant` / `latest` / `sourceRef` / `contentRef` / `path` → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ origin } }`，递归 freeze。

### 1.1 非目标

source walk；git pack resolve；Host network；001-I source-entry kind；fingerprint；改 001-A～J 产品文件；public facade。

## 2. 必要背景与系统边界

`SkillRegisterInput.origin` 已写死三字面。source I/O 与 git pack 仍归 001 整页。本刀只分类字面量。

## 3. 架构位置与调用链

```text
classifySkillOriginV1({ origin })
→ decode 闭集
→ app | directory | git-pack
→ frozen { origin } 或 SKILL_INVALID_MANIFEST
```

无 I/O、无 Promise、无 `Date`。不 import binding-from / source-entry-kind。

### 3.1 只读 accepted source

`SkillRegisterInput.origin`；CTR-ITEM-20-003。禁止发明 `SKILL_ORIGIN_INVALID`。禁止占用 `FX-ITEM-20-001`～`021`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-K.md
packages/sdk/src/skill/domain/origin.ts
packages/sdk/test/fixtures/item-20/origin.v1.json
packages/sdk/test/item-20/p0/origin.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A～J 产品文件。

root 闭集：`origin`。

## 5. Contract

### CTR-ITEM-20-024

**Surface：** `packages/sdk/src/skill/domain/origin.ts#classifySkillOriginV1`。无 public export。

**输入 / 输出：** closed `{ origin }` → frozen `{ origin }` 或 `{ status:"error", code }`。

**稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_MODE_UNAVAILABLE` / `SKILL_SOURCE_DENIED`。

**Mock / 消费方：** focused `FX-ITEM-20-022`。后继 001 register / source。Memory ≠ Host。

**版本：** `1`。把 source I/O / git pack / 001 整页放进本切片，或把 20-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、network。无 `Date`。

## 7. 验收

`origin.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-022",contractVersion:1,cases:[...]}`。至少：`app` 合法、`directory` 合法、`git-pack` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/origin.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/binding-from.test.ts
git diff --check -- packages/sdk/src/skill/domain/origin.ts packages/sdk/test/fixtures/item-20/origin.v1.json packages/sdk/test/item-20/p0/origin.test.ts
```

DoD：仅本切片；source I/O / git pack=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 source I/O / git pack / fingerprint，或把 20-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
