# WO-ITEM-01-015-E Standard preset descriptors

> 本页是 ACT-ITEM-01-015 的 **015-E** 唯一开工入口。实现者只读本页、CTR-ITEM-01-026、已验收 015-A / 015-B、CTR-ITEM-01-010 九槽表。这是一份可独立观察的组合切片：零参或闭空输入 → 冻结九槽 `standard` descriptor 表。**不得把 01-015 整页标 ready。** 不得发明 `getCurrentStrategyRegistrySnapshot`、Runtime 新字段、createRuntime 接线或领域 strategy 实现。不得把 01-014 / 07-009 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-01` / `ACT-ITEM-01-015` 切片 `01-015-E` / `CTR-ITEM-01-026` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + registry 7/7 + resolution 6/6；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M1` |
| 覆盖 | `createStandardPresetDescriptorsV1`：冻结九槽 `standard` 表。**不覆盖** live getter / createRuntime / 领域实现 / 015 整页 |
| 已完成前置 | `WO-ITEM-01-015-A` / `WO-ITEM-01-015-B` `done/accepted`。本刀不改它们的公式 |
| 直接后继 | 01-015 整页 / 01-014 / 07-009 仍 blocked。不得把它们标 ready |
| 迁移分类 | `全新实现` composition data table；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-01-010 九槽 / standard owner / minimum module | **closed**（只消费，不另写第二套槽表） |
| `02` 015-A 闭集键与 standard 插入规则 | **closed** |
| `03` 015-B `request.preset==="standard"` 选槽序 | **closed** |
| `04` owner Item 领域实现 | **N/A**（本表诚实 `unavailable`） |
| `05` createRuntime / live registry getter / Runtime 新字段 | **out of scope**（禁止发明） |
| `06` 01-015 / 01-014 / 07-009 整页 | **out of scope** |

本页关闭 01-015 的 **standard 表半边**。live current snapshot 与领域装配仍开。

## 1. 功能与目标

015-B 在没有 explicit / runtime default 时要找该槽唯一 `presetTags=["standard"]` 的 descriptor。07 leftover 写明 `standard-preset.ts` 还不是已验收 current source，并禁止发明 `getCurrentStrategyRegistrySnapshot`。本刀只冻 **表**，不冻 Runtime getter。

**设计决策（采用）：** 九条 descriptor 都必须能被 015-A 插入；每条 `presetTags=["standard"]`、`availability="unavailable"`、reason=`STANDARD_STRATEGY_NOT_ASSEMBLED`、**禁止** `fingerprint` 键、**禁止** `fallback` 键。领域实现尚未 accepted，不能假装 `available`。后果：把本表插入 015-A 后，015-B 以 `{preset:"standard"}` 且空 explicit/defaults 解析，receipt 仍成功；`requested` 九行 `source:"standard"` 且带 `strategyRef`；`effective=[]`；`unavailable` 恰好 9、reason=`STRATEGY_UNAVAILABLE`；`fallbacks=[]`。调用方以后仍可再插入同槽非 standard、`available` 的 owner descriptor，用 explicit / runtime default 盖住本表。不得发明 fingerprint 预像，也不得把无实现的槽标 `available`。

调用方给出零参或闭空 `{}`。合法则交出 9 条 frozen descriptor；非法则计数为 0。

- 函数：`createStandardPresetDescriptorsV1(input?: unknown)`
- 成功：`{status:"ok", value}`，`value` 是 dense 9 数组，槽序与 015-A `SLOTS` 相同
- 失败：`{status:"error", code:"STRATEGY_DESCRIPTOR_INVALID"}`
- 合法输入仅两种：`arguments.length===0` / `input===undefined`；或 ordinary object、`Object.prototype`、own keys 为空（闭空 `{}`）。二者输出结构相等，不得 alias 模块内部表
- extra-key / accessor / 非 `Object.prototype` / 数组 / `null` / 数字（含 `-0`）/ 字符串 → `STRATEGY_DESCRIPTOR_INVALID`
- 每条闭集键恰好：`schemaVersion, ref, slot, ownerItemId, sourceContractRef, version, availability, unavailableReasonCode, requiredModules, presetTags`
- 共享字面：`schemaVersion=1`；`ref.kind="strategy"`；`ref.revision=1`；`sourceContractRef={kind:"contract",id:"CTR-ITEM-01-026",revision:1}`；`version="1.0.0"`；`availability="unavailable"`；`unavailableReasonCode="STANDARD_STRATEGY_NOT_ASSEMBLED"`；`presetTags=["standard"]`；无 `fingerprint`；无 `fallback`
- `ownerItemId` 必须等于 CTR-010 该槽 **standard owner**（不是 allowed-owner 全集）
- `requiredModules` 恰好 1 项 = 该槽 minimum module，且已按 01-006 module order
- `ref.id` 全表唯一，文法同 015-A ExactRef id
- 输出递归 freeze、deep-copy；revision 不得为 `-0`
- 不发 `STRATEGY_REGISTRY_INVALID` / `STRATEGY_SLOT_UNKNOWN` / `STRATEGY_HARD_BOUNDARY_FORBIDDEN` / `STRATEGY_PLAN_INVALID` / `STRATEGY_RESOLUTION_CONFLICT` / `STRATEGY_UNAVAILABLE`
- 不 persist；无 `Date`；不发明 digest tag / live getter
- 数字字面不得下划线

九槽 identity（槽序 = 015-A；owner / module 只复写 CTR-010，不另发明）：

| slot | ownerItemId | requiredModules | ref.id |
|---|---|---|---|
| `agent-loop-driver` | `ITEM-08` | `agent` | `std-agent-loop-driver` |
| `background-scheduler` | `ITEM-25` | `session` | `std-background-scheduler` |
| `compaction` | `ITEM-11` | `agent` | `std-compaction` |
| `context-pack-assembler` | `ITEM-11` | `agent` | `std-context-pack-assembler` |
| `model-resolution` | `ITEM-03` | `model` | `std-model-resolution` |
| `refinement` | `ITEM-08` | `agent` | `std-refinement` |
| `taskboard-plan-ingestion` | `ITEM-09` | `agent` | `std-taskboard-plan-ingestion` |
| `tool-scheduler` | `ITEM-14` | `tool` | `std-tool-scheduler` |
| `ui-control` | `ITEM-31` | `ui-control` | `std-ui-control` |

### 1.1 非目标

`getCurrentStrategyRegistrySnapshot`；createRuntime / Runtime 新字段；改 015-A / 015-B 产品；领域 loop / scheduler / compaction / assembler / model-resolution / refinement / taskboard / tool / ui-control 实现；Core gate；01-015 / 01-014 / 07-009 整页；vendor Adeptify。

## 2. 必要背景与系统边界

ITEM-01 composition 拥有 house `standard` 表。descriptor 是注入候选，不是执行体。015-A 仍是插入权威；015-B 仍是选槽权威。本文件只生产 015-A 可插入的字面。07 leftover 要的 current Runtime snapshot 仍缺，本刀不得补 getter。

## 3. 架构位置与调用链

```text
createStandardPresetDescriptorsV1() | createStandardPresetDescriptorsV1({})
→ 闭集根（零参 / 闭空）
→ 九槽 frozen unavailable standard descriptors
→ 调用方可 createStrategyRegistryV1(value)
→ 调用方可 resolveStrategiesV1({request:{preset:"standard"}, ...})
```

composition 可 import kernel；允许 type-only `./strategy-registry.js`。禁止 import `host/`、`model/`、`session/`、`policy/`、`agent/`。产品源码不得出现 `getCurrentStrategyRegistrySnapshot`、`createRuntime`、`new Date`。无 public export。

## 4. 技术逻辑

允许修改：

```text
packages/sdk/src/composition/standard-preset.ts
packages/sdk/test/governance/standard-preset.test.ts
packages/sdk/test/fixtures/item-01/standard-preset-v1.json
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/behavior.md
docs/items/ITEM-01-repository-governance/README.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-015.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-015-E.md
```

测试可 import 015-A / 015-B，不得改其源码、公式或 fixture。fixture `FX-ITEM-01-020`。禁止占用 `FX-ITEM-01-001`～`019`。禁止改 `plan.md` / `roadmap.md`。禁止改 015-A～D / 014-A 产品。禁止发明 digest tag。

实现把上表写成冻结字面，不要从 015-A 抽第二套 slot-owner API（015-A 不在 allowlist）。不要调用 015-A 来“生成”本表；015-A 只出现在组合测试。

## 5. Contract

### CTR-ITEM-01-026

**Surface：** `packages/sdk/src/composition/standard-preset.ts#createStandardPresetDescriptorsV1`。无 public export。

**输入 / 输出：** 零参或闭空 `{}` → 9 条 unavailable `standard` descriptor；其它根 → `STRATEGY_DESCRIPTOR_INVALID`。

**稳定错误：** `STRATEGY_DESCRIPTOR_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-01-020`。015-A 插入 + 015-B 空 request 组合。不要冻 015 整页。

**版本：** `1`。改槽序 / 改 `available` / 发明 getter / 015 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。无 digest。并发：纯函数。崩溃恢复 N/A（无 durable 状态）。descriptor 的 `STANDARD_STRATEGY_NOT_ASSEMBLED` 不是 015-B receipt 的 `STRATEGY_UNAVAILABLE`；后者只在 resolve 组合里出现。

## 7. 验收

`standard-preset-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-01-020",contractVersion:1,cases:[...]}`。独立 expected 手写；禁止 import 被测模块生成 oracle。至少：

| id | expected |
|---|---|
| `empty-ok` | 输入 `{}` → `status:"ok"`，9 行、上表 slot/owner/`ref.id`/reason |
| `extra-key` | 根带任意额外键 → `STRATEGY_DESCRIPTOR_INVALID` |
| `not-object` | 输入 `0` 或数组 → `STRATEGY_DESCRIPTOR_INVALID` |

组合测试再覆盖：零参与 `{}` 结构相等且无内部 alias；槽序精确；每槽恰好一个 standard；owner=standard owner；015-A `createStrategyRegistryV1(value)` 成功且 9 行；015-B `{preset:"standard"}` 空 overrides → `effective=[]`、`unavailable.length===9`、`fallbacks=[]`；根 accessor、输入 `-0` 失败；拷贝一条加 extra-key 再插入 015-A 失败。源码必须含 `createStandardPresetDescriptorsV1` 与 `STANDARD_STRATEGY_NOT_ASSEMBLED`。不得含 `getCurrentStrategyRegistrySnapshot` / `createRuntime` / `new Date` / `from "../host` / `from "../model` / `from "../session` / `from "../policy`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/standard-preset.test.ts packages/sdk/test/governance/strategy-registry.test.ts packages/sdk/test/governance/strategy-resolution.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 零参 / `{}` → 冻结 9 条 unavailable standard；extra-key / accessor / `-0` = `STRATEGY_DESCRIPTOR_INVALID`
- [x] 015-A 可插入输出；015-B 空 request → effective 0 / unavailable 9
- [x] 不发明 getter / Runtime 字段 / 领域实现；composition 不 import host/model/session/policy
- [x] 01-015 / 01-014 / 07-009 整页仍 blocked
- [x] review Blocker/P1=`0`

## 8. 失败与恢复

需要 live getter、createRuntime 接线、把 descriptor 改 `available`、或把 01-015 / 01-014 / 07-009 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / ready`。01-015 整页保持 blocked。不得标 accepted。不得改 roadmap。不得 commit。
