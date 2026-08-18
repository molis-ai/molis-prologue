# WO-ITEM-07-009-E Execution-profile ceiling clip

> 本页是 ACT-ITEM-07-009 的 **009-E** 唯一开工入口。实现者只读本页、CTR-ITEM-07-015、已验收 009-C / 009-D。这是一份可独立观察的组合切片：按已写死 `chosenLayer` 决定 deny 或只 clip `refinement`。**不得把 07-009 整页标 ready。** 不得 persist，不得调 Host / strategy registry，不得发明 effort/sandbox 全序或 `min()`，不得占用 `FX-ITEM-07-005`。不得把 007 / 008 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-009` 切片 `07-009-E` / `CTR-ITEM-07-015` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `clipExecutionProfileV1`：chosenLayer + 009-C deny + refinement clip。**不覆盖** registry、receipt、009 整页 |
| 已完成前置 | `WO-ITEM-07-009-C` / `009-D` `done/accepted` |
| 直接后继 | [`WO-ITEM-07-009-F`](./WO-ITEM-07-009-F.md) 已冻 `ready/ready`。007 / 009 整页 / 010 / 08-004 / 10-002 / 12-005 仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 009-C deny + CTR-007 §1.3.3 `chosenLayer` / refinement 天花板；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 009-C / 009-D | **closed** |
| `02` strategy registry / receipt | **out of scope** |
| `03` Host execute / 007-009 整页 | **out of scope** |
| `04` `FX-ITEM-07-005` | **out of scope** |

本页关闭 `BLOCK-07-009-03` 的 **runtime/default refinement clip 半边**。effort/sandbox 仍无全序。receipt / registry 仍开。007-009 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 6/6；009-C 回归 7/7；009-D 回归 6/6；`ARCHITECTURE_VALID`。009 整页仍 `incomplete/blocked`。

## 1. 功能与目标

根闭集：`profile`、`chosenLayer` 必有；`parent` / `host` / `policy` 可选。

- `chosenLayer` 闭集 `start|character|runtime|default`
- `profile` 与天花板规则同 009-C 四键
- extra-key / 缺 `profile` / 缺 `chosenLayer` / 未知层 / 禁止键：`EXECUTION_PROFILE_INVALID`，009-C=0
- `start` / `character`：原样交给 009-C（仍 deny，不改四键）
- `runtime` / `default`：
  - 先 009-A
  - `preset` / `effort` / `sandboxMode` 天花板不等：与 009-C 相同 deny 码
  - 任一天花板 `refinement==="off"` 且 profile 为 `on`：**clip 成 `off`**，再 009-A（fingerprint 变）
  - 不 clip preset / effort / sandboxMode；不发明全序 / `min()`
- 禁止键同 009-C，外加不得把 `chosenLayer` 以外的新根键当合法
- 不 import `character/**` / `model/domain` / `policy/**`
- 不 persist；无 `Date`；无 `FRAME`
- 不得改 009-A / 009-B / 009-C / 009-D 公式

成功 `{ status:"ok", value:{ profile, profileFingerprint } }`。

### 1.1 非目标

registry；receipt；改 009-C deny 产品；009 整页；Host execute；占用 `FX-ITEM-07-005`。

## 2. 必要背景与系统边界

CTR-ITEM-07-003：`chosenLayer` 为 start/character 时超 ceiling deny；runtime/default 时 clip。CTR refinement：任一 R/P/H `refinement=off` 时结果不得为 `on`。009-C 已选 deny；本刀只在 runtime/default 把该条收成 clip。ITEM-07 独占 `agent/**`。

## 3. 架构位置与调用链

```text
clipExecutionProfileV1({ profile, chosenLayer, parent?, host?, policy? })
→ start|character → intersectExecutionProfileV1
→ runtime|default → 009-A → deny 三键 → clip refinement → 009-A
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-07-agent-start-input/contract.md
docs/items/ITEM-07-agent-start-input/behavior.md
docs/items/ITEM-07-agent-start-input/README.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009-D.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009-E.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/domain/execution-profile-resolution.ts
packages/sdk/test/fixtures/item-07/execution-profile-clip.v1.json
packages/sdk/test/item-07/p0/execution-profile-clip.test.ts
```

可在同文件追加 `clipExecutionProfileV1`，不得改 009-A～D 公式。fixture `FX-ITEM-07-010`。禁止占用 `FX-ITEM-07-005`。

## 5. Contract

### CTR-ITEM-07-015

**Surface：** `packages/sdk/src/agent/domain/execution-profile-resolution.ts#clipExecutionProfileV1`。无 public export。

**输入 / 输出：** `{profile, chosenLayer, parent?, host?, policy?}` → 009-A `{profile, profileFingerprint}`。

**稳定错误：** `EXECUTION_PROFILE_INVALID`、`POLICY_ESCALATION_DENIED`、`MODEL_REASONING_EFFORT_UNSUPPORTED`。

**Mock / 消费方：** focused `FX-ITEM-07-010`。不要冻 009 整页。

**版本：** `1`。effort/sandbox 全序 / registry / receipt / 009 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。

## 7. 验收

`execution-profile-clip.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-07-010",contractVersion:1,cases:[...]}`。至少：`start` + host refinement off = deny；`runtime` + host refinement off = clip 成 off；extra-key。组合测试再覆盖：`default` clip；runtime 上 effort 不等仍 deny；009-C / 009-D 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-07/p0/execution-profile-clip.test.ts packages/sdk/test/item-07/p0/execution-profile-intersect.test.ts packages/sdk/test/item-07/p0/execution-profile-resolve.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 effort/sandbox 全序 / registry / receipt，或把 07-009 / 03-012 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。007 / 009 整页保持 blocked。
