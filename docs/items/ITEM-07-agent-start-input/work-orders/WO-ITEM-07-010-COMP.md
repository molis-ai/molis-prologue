# WO-ITEM-07-010-COMP Permission composition locator kind Domain（无 slot DTO / 无 issue）

> 本页是 ACT-ITEM-07-010 的 **010-COMP** 唯一开工入口。实现者只读本页、CTR-ITEM-07-019、已验收 [`007-004`](./WO-ITEM-07-004.md) `receipt.ref` kind、CTR-ITEM-12-011 `IssuePermissionSnapshotInputV1` 两键 `{schemaVersion,compositionRef}`。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, compositionRef }` → leftover 钉数字 `1` + ExactRef `"agent-resolution-receipt"`。**不是** 07-004 receipt 再包一层。**不是** slot DTO。**不是** canonical absent 编码。**不是** 12 `issue`。**不是** attach / current。**不得把 07-010 / 08-011 / 12-009 / 10-002 整页标 ready。** 字母名是 **`COMP`**。不得用 `E`。不得用 `L`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-010` 切片 `07-010-COMP` / `CTR-ITEM-07-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12；主 Session 回归 24/24；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validatePermissionCompositionLocatorV1`。**不覆盖** slot DTO / source-ref kind matrix / issue / attach / 07-010 整页 |
| 已完成前置 | `WO-ITEM-07-004` `done`。CTR-ITEM-07-007 已写死 locator=`AgentResolutionReceipt.ref`。CTR-ITEM-12-011 已写死 issue 输入两键，kind 留 `ExactRef<string>` 给本 owner |
| 直接后继 | leftover slot DTO / Character/Skill source-ref / persist / issue 仍开。07-010 / 12-009 / 10-002 整页仍 blocked |
| 迁移分类 | `适配复用` 07-004 receipt kind + 12 issue 输入两键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `{schemaVersion,compositionRef}` kind=`agent-resolution-receipt` | **closed**（本刀 leftover 钉） |
| `02` slot DTO / source-ref kind/cardinality / canonical absent 编码 | **out of scope** |
| `03` 12 `issue` / 08 attach / 07-010 整页 | **out of scope** |

本页关闭 07-010 leftover 的 **composition locator kind Domain** 半边。不把 07-010 标 ready。12 仍不得实现 `issue`：slot record 仍未冻。禁止独立 `{ ref }` wrap。禁止抽出 07-004 整张 receipt。禁止发明 `COMPOSITION_LOCATOR_INVALID`。禁止 leftover 钉 parent `"absent"` / `null`（编码未写死：07 写 canonical absent，08/12 写 `parent=null`）。禁止 leftover 钉 Character/Skill/Start/Runtime source-ref kind。

**为什么能冻：** CTR-ITEM-07-007 已写死唯一 locator 是 committed `AgentResolutionReceipt.ref`，kind 已由 07-004 交付 `"agent-resolution-receipt"`。CTR-ITEM-12-011 已写死 `IssuePermissionSnapshotInputV1 = {schemaVersion:1, compositionRef: ExactRef<string>}`，并明确 kind 未冻。本刀只把该两键收成闭集编译器，leftover 钉 07 已写死的 kind。不读 slot，不 persist，不 issue。

**为什么不是 07-004 再包一层：** 07-004 根闭集含 `ref/sessionRef/state/executor/skillRefs/...`。本刀只有 `{schemaVersion,compositionRef}`。07-004 合法 receipt 对本刀非法。本刀合法两键对 07-004 非法。字段名是 `compositionRef`，不是 receipt 的 `ref`。

**为什么不是 12 issue：** 不读 composition record，不发布 candidate，不调 ITEM-12 Port。extra `issue` 键即非法。

## 1. 功能与目标

`packages/sdk/src/agent/domain/permission-composition-locator.ts#validatePermissionCompositionLocatorV1`。无 public export。

```text
validatePermissionCompositionLocatorV1(input)
→ 根两键 { schemaVersion, compositionRef }
→ leftover 钉 schemaVersion=1
→ leftover 钉 compositionRef ExactRef "agent-resolution-receipt"
→ 冻结两键或 RESOLUTION_RECEIPT_INVALID
```

### 1.1 leftover 钉

优先级：根信封 → leftover 钉 `schemaVersion` 数字 `1` → leftover 钉 ExactRef。

- 根闭集恰好 `{schemaVersion, compositionRef}`。缺一键 / extra-key / 禁止键 → `RESOLUTION_RECEIPT_INVALID`
- `schemaVersion` leftover 钉数字 `1`。用 `Object.is(..., 1)`（拒绝 `"1"` 与 `-0`）
- `compositionRef` leftover 钉 `ExactRef<"agent-resolution-receipt">` 三键 `{ kind, id, revision }`：`kind==="agent-resolution-receipt"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`。字符串 `"1"` 非法。**不** leftover 钉 `revision===1`（Contract 未写死 receipt revision 恒 1）
- 禁止调用 `validateExactRef` / `copyExactRefForAgent` / 07-004 产品 / 12 任何产品
- 禁止 import `policy/**` / `character/**` / `model/domain` / `host/` / `composition/`
- extra `permissionSnapshotRef` / `executionPermissionSnapshotRef` / `current` / `currentRef` / `contextRef` / `runRef` / `parent` / `issue` / `revalidate` / `attach` / `owner` / `execute` / `path` / `ref` / `sessionRef` / `value` / `candidateRef` / `contentHash` / `relationRevision` → `RESOLUTION_RECEIPT_INVALID`
- 07-004 合法 receipt 对本刀非法
- HAND 四键 / VIEW 五键 / 009-B 两键对本刀非法
- 不关 `BLOCK-12-009-01` 整行（slot DTO 仍开）
- 不关 `BLOCK-10-002-02`

### 1.2 非目标

slot DTO；source-ref kind matrix；canonical absent 编码；12 `issue`；08 attach；07-010 整页 ready。

## 2. 必要背景与系统边界

ITEM-07 独占 `packages/sdk/src/agent/**` 与 `packages/sdk/test/item-07/**`。`agent/domain` 只许同域 domain 或 kernel。架构 `classifyPath` 只认 `agent/domain/`。无 `Date`、无 Promise、无 Host。12 issue 输入两键是 consume-side 形状，不是 12 实现授权，也不是本刀去实现 issue。

## 3. 架构位置与调用链

```text
validatePermissionCompositionLocatorV1({ schemaVersion, compositionRef })
→ 根两键
→ leftover 钉 schemaVersion=1
→ leftover 钉 ExactRef "agent-resolution-receipt"
→ { status:"ok", value } | { status:"error", code:"RESOLUTION_RECEIPT_INVALID" }
```

后继 12 `issue` 仍 blocked。本刀输出不是 candidate，不是 current。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-010-COMP.md
packages/sdk/src/agent/domain/permission-composition-locator.ts
packages/sdk/test/item-07/p0/permission-composition-locator.test.ts
packages/sdk/test/fixtures/item-07/permission-composition-locator.v1.json
```

禁止改 07-001～009 产品、`resolution-receipt.ts`、`resolve-start-input.ts`。禁止改 07-010 / 08-011 / 12-009 / 10-002 整页页首为 ready。禁止改 `policy/**` / `character/**` / `host/` / public / 42/13 / roadmap。禁止占用 `FX-ITEM-07-001`～`013`，尤其 `005`。fixture `FX-ITEM-07-014`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `issue(` / `attach` / `revalidate`。

与 08-011-CUR 正交：CUR 不改本 allowlist。

## 5. Contract

### CTR-ITEM-07-019

**Surface：** `packages/sdk/src/agent/domain/permission-composition-locator.ts#validatePermissionCompositionLocatorV1`。无 public export。

**输入 / 输出：** closed `{schemaVersion, compositionRef}` → frozen `{schemaVersion:1, compositionRef: ExactRef<"agent-resolution-receipt">}` 或 `{status:"error", code:"RESOLUTION_RECEIPT_INVALID"}`。

**稳定错误：** `RESOLUTION_RECEIPT_INVALID`。禁止发明 `COMPOSITION_LOCATOR_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-07-014`。不要冻 07-010 / 12-009 / 10-002。12 不得把本刀当 `issue` 授权。

**版本：** `1`。slot DTO / absent 编码 / issue / attach / 07-010 整页进入本切片为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不声明 current。不发布 candidate。error 无绝对路径、prompt、secret。

## 7. 验收

`permission-composition-locator.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-07-014",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 两键 kind=`agent-resolution-receipt` → ok 且逐字段冻结
2. 缺 `compositionRef` 非法
3. extra `permissionSnapshotRef` 非法
4. extra `executionPermissionSnapshotRef` 非法
5. extra `current` 非法
6. extra `ref`（07-004 字段名）非法
7. kind=`agent-run` 非法
8. kind=`permission-snapshot` 非法
9. `schemaVersion` 字符串 `"1"` 非法
10. 07-004 形多键 receipt 非法
11. 源码不得含 `validateExactRef` / `issue(` / `attach` / `revalidate` / `policy/` / `new Date`

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-07/p0/permission-composition-locator.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 两键 composition locator；kind leftover 钉 `agent-resolution-receipt`；零 I/O
- [x] 不是 07-004 wrap / slot DTO / 12 `issue` / attach；不关 `BLOCK-10-002-02`
- [x] 07-010 / 12-009 / 10-002 整页仍 blocked
- [x] review Blocker/P1=0

## 执行结果

focused 12/12；主 Session COMP+CUR 回归 24/24；`ARCHITECTURE_VALID`。独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`。07-010 / 12-009 / 10-002 整页仍 `incomplete/blocked`。未关 `BLOCK-10-002-02`。未实现 slot DTO / issue / attach。

## 8. 失败与恢复

需要 slot DTO / absent 编码 / 12 `issue` / attach / 把 07-010 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。07-010 整页保持 `incomplete/blocked`。独立复核 `ACCEPT`。
