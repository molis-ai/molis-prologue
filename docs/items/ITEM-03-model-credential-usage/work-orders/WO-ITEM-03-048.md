# WO-ITEM-03-048 catalog seed maxOutputTokens leftover-pin

> 让 public composition 的 catalog seed 模型带 `capabilities.maxOutputTokens`，使 `functions.run` 不再因 Function 冻映射 `budget.maxOutputTokens → minOutputTokens` 得到 `MODEL_CAPABILITY_MISMATCH`。047 后 `prepare.seeded=ready`、`start=ATTACHMENT_MISSING`；`functions.run` 仍 `MODEL_RESOLUTION_FAILED` / `MODEL_CAPABILITY_MISMATCH`。不是改 ITEM-05 映射，不是 attachProvider，不是解冻 05-007。不得把 M2 标 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-03` / `ACT-ITEM-03-048` / `CTR-ITEM-03-104` / `BEH-ITEM-03-068` / compose catalog seed + functions.run |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused compose `7/7`。persist `functions.run`=`PROMPT_BUILDER_THREW`。不把 M2 标 complete |
| 设计复核 | revision 1 fresh scoped A 级 `ACCEPT 0/0/2`；P2：下一码候选 `PROMPT_BUILDER_THREW`（Function 不看 lease.ok）；persist harness 在 git 外 |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/2`；P2：persist 观察仍未关；fixture describe 仍标 044 |
| 风险 / 完成等级 | `A` / `功能可用：seed 后 functions.run 不再是 MISMATCH；Host execute=0；smoke 仍 not_run` |
| 直接前置 | `WO-ITEM-03-044`、`WO-ITEM-03-047`、`WO-ITEM-05-021`、`WO-ITEM-05-025` 均 `done/accepted` |
| 后继 | persist 观察下一诚实码；不解冻 03-012/05-007；不把 openai 进 tarball；不把 M2 标 complete |
| 迁移分类 | `适配复用`：复用已冻 `requirementSatisfiedByModel` 与 Function `minOutputTokens` 映射；vendor copy=`0` |

本页计入 executable buffer，直到 accepted。command/ACL/public 增量=0。src 生产路径增量=0。

## 1. 功能与目标

047 persist（`observe-run-047-start-persist.json`）：

- `model.prepare.seeded`=`ready`
- `model.start`=`kind=failed` `ATTACHMENT_MISSING`
- `functions.run`=`kind=failed` `MODEL_RESOLUTION_FAILED`，`issueRefs=[{code:MODEL_CAPABILITY_MISMATCH,path:/model}]`，`evidence.modelCode=MODEL_CAPABILITY_MISMATCH`

调用链已过 catalog/credential。Function `catalog.get` 的 `budget.maxOutputTokens=256` 由 ITEM-05 冻成 `requiredCapabilities.minOutputTokens=256`。Resolution `requirementSatisfiedByModel` 要求 `model.maxOutputTokens >= 256`。compose `closedModelDefinition` 与 persist seed 的 capabilities **缺** `maxOutputTokens` → MISMATCH。

`attachProvider` **不能**关掉这码：capability 比较在 `prepareUse` 之前。Function 走 `model.prepare` + `resume`，不是 `start`；`prepare` 在未 attach 时已可 `ready`。因此本页不得把下一码写成必然 `ATTACHMENT_MISSING`。

完成后：同一 public composition 上，create+bind+credential 且模型 `maxOutputTokens>=256` 后，`functions.run` 不得再带 `MODEL_CAPABILITY_MISMATCH`。空 catalog 仍 `MODEL_REF_STALE`。`start` 未 attach 仍 `ATTACHMENT_MISSING`。下一诚实码由 compose 钉死并 persist 观察；候选是 PromptBuilder 未 attach（ITEM-05 leftover，不是本页）。

非目标：改 Function `minOutputTokens` 映射；改 `requirementSatisfiedByModel`；attachProvider / openai 进 tarball；PromptBuilder 真 attachment；解冻 05-007 / 03-012；发网；M2 complete。

## 2. 必要背景与系统边界

```text
今日
Function budget.maxOutputTokens=256
  → profile.minOutputTokens=256
  → seed 模型无 maxOutputTokens
  → MODEL_CAPABILITY_MISMATCH

正确
seed capabilities.maxOutputTokens>=256
  → resolve 过 capability
  → functions.run 不再是 MISMATCH
```

owner=ITEM-03 catalog seed capabilities。ITEM-05 映射保持冻。不是 Host execute。

## 3. 架构位置与调用链

```text
functions.run
  → projectM2ProductFunctionCapabilityProfileV1  // 05 冻，本页不改
  → model.prepare
      → resolution.resolve
          → requirementSatisfiedByModel
              → required.minOutputTokens 对 model.maxOutputTokens
  → 过则 prepare=ready，再 PromptBuilder / resume（后继）
```

所属层：public composition catalog seed oracle。不是 Adapter 解码，不是 public 新 export。

## 4. 技术逻辑

1. compose `closedModelDefinition` capabilities 写入 `maxOutputTokens=256`（闭集整数，`>=` Function budget）。
2. 新 compose 向量：createCredential + create + bindPurpose + Function/Contract create 后 `run`。禁止 `issueRefs` 含 `MODEL_CAPABILITY_MISMATCH`。钉死实际下一码。
3. 空 catalog exact `run` 仍 `MODEL_REF_STALE`。missing-lease `prepare` 仍 `ready`。`start` 分类不改。
4. persist harness（prologue git 外）同一 seed 对齐；不进本页 allowlist。

禁止：改 `m2-function.ts` 映射；改 `requirementSatisfiedByModel`；把缺 `maxOutputTokens` 当通过；自动 attach Provider；解冻 execute。

## 5. Contract

### CTR-ITEM-03-104

- **Surface：** 无新 public/command/ACL。catalog seed `ModelCapabilities.maxOutputTokens` 对 Function `minOutputTokens`。
- **输入 / 输出：** seed `maxOutputTokens>=256` 且 Function budget=256 时，`functions.run` 不得 `MODEL_CAPABILITY_MISMATCH`。缺该字段仍 MISMATCH。空 catalog 仍 STALE。
- **稳定错误：** 不新增码。ITEM-05 映射不变。BEH-034 未 attach `prepareUse` 不变。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose。01-109 WebView 观察。Memory Host 可关本条（走 `prepare`，不是 start `dispatch_prepare`）。
- **版本：** `1`。seed 继续缺 `maxOutputTokens` 而声称 Function 主链过 capability 为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 seed | create+bind+credential，`maxOutputTokens=256`，Function budget=256 | `run` 无 `MODEL_CAPABILITY_MISMATCH` |
| 负向缺字段 | 同路径但 capabilities 无 `maxOutputTokens` | 仍 MISMATCH（本页 compose 正向不再走这条） |
| 边界空 catalog | exact 缺行 | 仍 `MODEL_RESOLUTION_FAILED` / `MODEL_REF_STALE` |
| 边界 start | 未 attach | 仍 `ATTACHMENT_MISSING`；本页不改 |
| 恢复 persist | 同款 seed | `run` 不再是 MISMATCH；下一码观察；不把 persist 当唯一 DoD |

设计允许：

```text
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-048.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现额外允许：

```text
packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
packages/sdk/test/fixtures/item-03/m2-model-catalog-resolution-compose-v1.json
```

禁止：`packages/sdk/src/**`、`crates/**`、05-007、Function 映射、push。

## 7. 验收

设计-ready：九章；`### CTR-ITEM-03-104` 五字段；`check-docs` 0；design `ACCEPT` Blocker/P1=`0/0`。

实现：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
```

DoD：

- [x] seed `maxOutputTokens=256` 后 `functions.run` 无 `MODEL_CAPABILITY_MISMATCH`；compose 钉下一码 `PROMPT_BUILDER_THREW`（ITEM-05 leftover，不是本页）
- [x] 空 catalog exact 仍 `MODEL_REF_STALE`
- [x] missing-lease `prepare` 仍 `ready`；`start` 未 attach 仍可 `ATTACHMENT_MISSING`
- [x] `check-docs` 0
- [x] persist 观察：`run`=`PROMPT_BUILDER_THREW`，无 `MODEL_CAPABILITY_MISMATCH`；start 仍 `ATTACHMENT_MISSING`；不把 M2 标 complete

## 8. 失败与恢复

缺 `maxOutputTokens` 仍 MISMATCH。失败只回滚本页 allowlist。不解冻 05-007。

## 9. 开工顺序

1. compose seed 写入 `maxOutputTokens=256`。
2. 新 `functions.run` 向量钉死非 MISMATCH 与实际下一码。
3. `check-docs`。
4. persist harness 对齐后观察。
5. 不把 M2 标 complete。

现在的问题：Function 冻了 `minOutputTokens=256`，seed 模型没声明输出窗口，`functions.run` 停在 MISMATCH，把未 attach / PromptBuilder 缺口挡住。完成后同一路径越过 capability。
