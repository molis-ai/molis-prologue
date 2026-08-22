# WO-ITEM-07-010 Permission composition slot record

> 本页是 ACT-ITEM-07-010 的唯一开工入口。实现者只读本页、CTR-ITEM-07-007 / §3.1、已验收 [`010-COMP`](./WO-ITEM-07-010-COMP.md) 两键 locator、已验收 [`007-004`](./WO-ITEM-07-004.md) `receipt.ref`。剩余 ITEM-07 函数拆分全部留在本父页：七键 slot DTO、canonical absent、Runtime mint、durable persist、get-by-`compositionRef`。**不是** 12 `issue`。**不是** 08 attach/current。**不得**再拆字母 WO。**不得**把 12-009 / 08-011 / 10-002 / 13-004 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-010` / `CTR-ITEM-07-007` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `P-01/P-06/P-07/A-17/C-09/SEC-10/SEC-15`；BEH-ITEM-07-015～017；不新增 requirement ID |
| 已完成前置 | `WO-ITEM-07-004` `done`。`WO-ITEM-07-010-COMP` `done/accepted`（locator kind=`agent-resolution-receipt`） |
| 直接后继 | ITEM-12 `issue({compositionRef})` consume-side（12-009 仍 blocked）。ITEM-08 attach 仍 blocked |
| 迁移分类 | `借鉴`；借 Adeptify owner-derived locator、immutable write/replay 与只读 revalidate 姿势。vendor copy=`0` |

## 0. Blockers

| ID | 事实 | 状态 |
|---|---|---|
| `BLOCK-07-010-01` | composition locator kind=`agent-resolution-receipt` | **closed**（[`010-COMP`](./WO-ITEM-07-010-COMP.md)） |
| `BLOCK-07-010-02` | persisted slot DTO / Runtime·Character·Start·Skill kind/cardinality / canonical absent | **closed**（本页 CTR-007 / §3.1：absent=`null`） |
| `BLOCK-07-010-03` | 12 `issue` 实现 / 08 attach Port | **out of scope**（外国 owner；不挡本页 ready） |

18/20 canonical contribution 未就绪：**本切片 Character/Start/Skill 写 JSON `null`**（explicit absent，不是 fail-closed 等 CRUD）。12 可将 island 映射为空/`startInputOverride=null`。以后 18/20/07 填同一七键，不改 `compositionRef.kind`。

## 1. 功能与目标

committed `AgentResolutionReceipt.ref` 已是唯一 composition locator。本页把 ITEM-12 将 exact-get 的 **七键 slot record** 写成 durable 事实：

- public receipt **零** `permissionSnapshotRef` / `executionPermissionSnapshotRef` / 任何 `permission-snapshot` ref。
- durable `permissionComposition` 七键全部出现。Runtime 必有 `ExactRef<"runtime-permission-source">`。Character / Start / parent / Skill 本切片均为 `null`。
- `get({schemaVersion:1, compositionRef})` 只按 receipt exact ref 读该 record。inline object、fingerprint、profile 名、caller hash、latest = `RESOLUTION_RECEIPT_INVALID`。

用户结果：root Start 仍只交既有 `AgentStartInput`。ITEM-12 凭 `receipt.ref` 读到闭集 slots，可对空 island 消费。重启只 replay 同一 receipt row，不 mint 第二 composition 身份。

### 1.1 非目标

修改 requirements / architecture / roadmap / 其他 Item。实现 12 `issue` / snapshot preimage / Host digest。冻结 08 attach/replace/read Port、relation revision、inspect。裁决 child/Skill context owner。复制 Adeptify 源码。占用 `FX-ITEM-07-001`～`014`。发明 `COMPOSITION_SLOTS_INVALID`。

## 2. 必要背景

Owner 边界已冻结：ITEM-07 只写 composition receipt；ITEM-12 只写 candidate content；ITEM-08 `agent-run` 只写 current。receipt / candidate / current 不得互相冒充。

Adeptify 无 durable permission composition。只借鉴 `task-context-snapshot-store.ts` same-content replay、`run-records.ts` Run-owned locator、`stored-run-retry-authority.ts` exact 读取 + fail-closed。禁止迁 TaskContext：snapshot id 从 `runId` 派生、caller `argsHash`、无 canonical absent。分类=`借鉴`，vendor copy=`0`。

`kind:"absent"` 是 002/003 `policySource` 判别器，**禁止**进入本 DTO。ITEM-12 snapshot 用 `parent=null` / `startInputOverride=null` / 空 island 列表；本页 singular/list 缺席一律 `null`，12 再映射成空列表。

## 3. 架构与文件

```text
AgentStartInput → resolveStart（004）commit receipt
                 └─ durable.permissionComposition = project(receipt.ref)
→ ITEM-12 issue({compositionRef})        # 非本页
   └─ getPermissionCompositionSlotsV1    # 本页 consume
→ ITEM-08 attach current                 # 非本页
```

允许修改：

```text
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-010.md
packages/sdk/src/agent/domain/permission-composition-slots.ts
packages/sdk/src/agent/application/get-permission-composition-slots.ts
packages/sdk/src/agent/domain/resolution-receipt.ts
packages/sdk/src/agent/application/resolve-start-input.ts
packages/sdk/test/fixtures/item-07/permission-composition-slots.v1.json
packages/sdk/test/item-07/p0/permission-composition-slots.test.ts
```

`resolution-receipt.ts` 只给 `AgentResolutionDurableRecordV1` **新增** required `permissionComposition`。`receiptFingerprint` 预像与 public receipt 键 **不得**加入 slots / snapshot ref。`resolve-start-input.ts` 在构造 durable 时写入 `projectPermissionCompositionSlotsV1({schemaVersion:1, compositionRef: nextReceipt.ref})`；project 失败 → `AGENT_INPUT_INVALID` / `invalid_shape` / `/input`（自产 ref 必须合法）。

禁止：`public/`、package export、`policy/**`、`character/**`、`host/`、`composition/`、roadmap、ITEM-08/12/18/20 文档与产品。禁止 `validateExactRef` / `issue(` / `attach` / `revalidate` / `new Date`（**仅**新 Domain/Application 两文件；004 既有源码不回溯删词）。数字字面不得下划线。

## 4. 技术逻辑

类型、kind、cardinality、mint、digest、12 映射以 CTR-007 / `contract.md` §3.1 为唯一全文。本页只钉控制顺序。

### 4.1 Domain

`permission-composition-slots.ts`。无 I/O。可 import 019 `validatePermissionCompositionLocatorV1`、`encodeCanonicalJsonValueV1`、`sha256Hex` / `sha256Digest`。禁止 import `policy/` `character/` `model/domain` `host/` `composition/`。

1. `validatePermissionCompositionSlotsV1(input)`  
   根闭集恰好七键。`schemaVersion` `Object.is(..., 1)`。`compositionRef` leftover 钉 019 同形 `agent-resolution-receipt` ExactRef。`runtime` 必为 `runtime-permission-source` ExactRef，禁止 `null`。`character` = `null` 或 `character` ExactRef。`start` = `null` 或 `agent-start-permission-source` ExactRef。`parent` leftover 钉 `Object.is(..., null)`。`skill` = `null` 或 dense `1..64` `skill` ExactRef（排序/去重/同 id 多 revision 见 §3.1）。缺键 / extra（含 `permissionSnapshotRef` `executionPermissionSnapshotRef` `current` `subagent` `islands` `ref` `absent` `[]` 冒充 Skill）→ `RESOLUTION_RECEIPT_INVALID`。

2. `projectPermissionCompositionSlotsV1(input)`  
   先 019 校验两键 `{schemaVersion,compositionRef}`。成功则七键：`runtime` = §3.1 singleton mint（`selected:"runtime-default"`，`revision:1`）；`character`/`start`/`parent`/`skill` = `null`。**不**抄 `executor.ref` / `skillRefs` / `permissionProfile`。

3. `digestPermissionCompositionSlotsV1(input)`  
   先 validate；成功 `sha256:` + 64 hex，公式见 §3.1。测试独立复算，禁止 candidate 回填。

### 4.2 Application get

`getPermissionCompositionSlotsV1({schemaVersion, compositionRef, owner, store})`。不 throw。

1. 019 校验 `{schemaVersion, compositionRef}`。  
2. `store.get({owner, kind:"agent-resolution-receipt", id:compositionRef.id, codec: AGENT_RESOLUTION_RECEIPT_CODEC})`。  
3. `null` / 无 `permissionComposition` / validate 失败 / `permissionComposition.compositionRef` 与请求三键不全等 / `compositionRef.revision !== receipt.ref.revision` → `{status:"error", code:"RESOLUTION_RECEIPT_INVALID"}`。  
4. 成功 deep-freeze slots。Store throw 保持 Runtime owner。

### 4.3 Persist

004 控制顺序不重排。Clock 之后、commit 之前把 `permissionComposition` 写入 durable。同 fingerprint replay **不**重算 slots（读既有 row）。新 commit 的 row 必须带七键；无 slot 的历史 row 只允许 public receipt replay，12 get fail closed。

## 5. Contract

CTR-ITEM-07-007。Mock=`FX-ITEM-07-015`。版本 `1`。

## 6. 行为

N/A：Host、secret、Date。同输入两次 Domain 输出逐字段相同。get 不声明 current，不发布 candidate。error 无绝对路径、prompt、secret。`parent` 非 `null` 不得当成 12 snapshot integrity corruption（那是 12 的码）；本页只发 `RESOLUTION_RECEIPT_INVALID`。

## 7. 验收

`permission-composition-slots.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-07-015",contractVersion:1,cases:[...]}`。至少：

1. `legal-min`：019 合法两键 → project 七键；`runtime` id 按 §3.1 独立复算；其余四槽 `null`；digest 独立复算  
2. 缺 `character` 键非法  
3. `character:"absent"` 非法  
4. `skill:[]` 非法  
5. `parent` 为 `permission-snapshot` ExactRef 非法  
6. extra `permissionSnapshotRef` 非法  
7. extra `executionPermissionSnapshotRef` 非法  
8. extra `current` 非法  
9. `runtime:null` 非法  
10. validate 接受非 singleton 的合法 `runtime-permission-source`（未来 fill）  
11. validate 接受 `character` ExactRef（未来 18 fill）；project **仍**写 `null`  
12. 源码（新 Domain/Application）不得含 `validateExactRef` / `issue(` / `attach` / `revalidate` / `policy/` / `new Date`

test-local：Memory AtomicStore commit 带 `permissionComposition` 的 durable → get 逐字段相同；缺该字段 get error；`compositionRef.revision` 与 `receipt.ref.revision` 不同 get error。004 `resolve-start.test.ts` 回归仍绿。010-COMP locator 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-07/p0/permission-composition-slots.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-07/p0/resolve-start.test.ts packages/sdk/test/item-07/p0/permission-composition-locator.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [ ] 七键 slot DTO；absent=`null`；Runtime singleton mint；receipt 零 snapshot ref
- [ ] durable `permissionComposition` + get-by-`compositionRef`；不是 12 `issue` / 08 attach
- [ ] 不改 12-009 / 08-011 / 10-002 / 13-004 页首
- [ ] focused + 004/COMP 回归绿；`ARCHITECTURE_VALID`；review Blocker/P1=0

## 8. 失败与恢复

composition commit 前失败不发布 receipt。commit 后 response-loss 只 replay 同一 row。需要 12 `issue`、08 attach、把 12-009 标 ready、或把 candidate 写回 receipt 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / ready`。只改第 3 节 allowlist。独立复核后再 `done`。
