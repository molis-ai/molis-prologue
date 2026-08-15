# WO-ITEM-07-007 bounded resolution explanation projector

> 本页是 ACT-ITEM-07-007 的唯一开工入口。实现者只读本页、`contract.md` CTR-ITEM-07-005 本切片，以及第 3.1 节 listed source。不得从 WO-008～010、ITEM-08 `explain` facade、ITEM-12 snapshot、ITEM-18/20 live contribution 或 Adeptify TaskCommand 补猜 public subpath、permission-snapshot 或第二 receipt。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-007` / `CTR-ITEM-07-005` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | AC-14 的 receipt 切片；BEH-ITEM-07-004 已提交 clip/remove；BEH-ITEM-07-011 explain 切片 |
| 已完成前置 | `WO-ITEM-07-001`～`006` 均 `done/accepted`。`WO-ITEM-04-005` journal `done/accepted`（只消费安全投影规则） |
| 直接后继 | WO-008 Mock/conformance 可复用本页 reason 闭集；`AgentResolutionService.explain` / package subpath 仍归 ITEM-08 + ITEM-01 |
| 迁移分类 | `借鉴`；只借鉴 Adeptify closed capability profile「名单外不得执行」。无 explanation projector 可迁。vendor copy=`0` |

## 0. 裁决

**无外国 producer / Host topology blocker。** 本页是 **纯 projector**：不读 Store/Journal/Character/Skill/Policy，不写 receipt/event/current。

| ID | 处理 |
|---|---|
| `BLOCK-07-007-01` ITEM-18 Character live reason | **关闭（收窄）**：只消费 003 已注入的 `layers.character` 列表；不读 Character snapshot/bindings |
| `BLOCK-07-007-02` ITEM-20 Skill mode contribution | **关闭（收窄）**：只解释 Start list 求交；不解释 finite/INLINE/FORK slot |
| `BLOCK-07-007-03` ITEM-12 snapshot / WO-010 | **关闭（收窄）**：selected/removed **禁止** `permission-snapshot`；不读 candidate/current |
| `BLOCK-07-007-04` `@prologue/sdk/agent` | **关闭（收窄）**：ITEM-01 仍 root-only / agent `unavailable`；ITEM-08 才拥有该 subpath。**不写** `public/` |

Plan 候选 `public/agent/resolution.ts` **移出** allowlist。`runtimeCeilingHash` 只活在 explanation，不写回 receipt。Plan 表的 `CTR-ITEM-04-005` 按任务意图只消费 journal 安全投影（ACT-005 / `CTR-ITEM-04-003`）；ResultResource 同名 CTR **不是**本页 producer。

**可开始开发。**

## 1. 功能与目标

把一份 **已 committed** 的 Start receipt 收成有界、可机器断言的 selected/removed 清单。AC-14 在本页的完成条件：Start 写了 `toolAllowlist`/`skillRefs` 后，名单外 Tool/Skill 必须出现在 `removed` 且带闭集 `reasonCode`；本页 **不**证明 ITEM-08/14 的实际调用次数。

用户结果：

- 同一 closed envelope 重跑 byte-equivalent。
- owner 对不上 `receipt.ref.id` → `EXPLANATION_NOT_AUTHORIZED`。
- receipt 与 003 replay 不一致或 fingerprint 被改 → `RESOLUTION_RECEIPT_INVALID`。
- explanation / error 无 prompt、path、secret。

### 1.1 非目标

- 不实现 public `AgentResolutionService.explain`，不激活 `@prologue/sdk/agent`，不改 API Report。
- 不 persist、不 append journal、不读 AtomicStore、不 `resolveStart` / `mergeContinue`。
- 不解释 Continue、execution profile（009）、composition slot（010）。
- 不调用 ITEM-12 evaluate/explain，不生成 permission candidate。
- 不把 003 的 `POLICY_ESCALATION_DENIED` 再投影成 explanation（无 committed receipt）。

## 2. 背景

001～003 已给出 canonical Start、executor/policySource 与 replace/narrow。004 已给出 committed public receipt（`receipt.ref` 是 locator；无 permission-snapshot / `operationRef`）。拒绝路径的 layer 已在 003 `safeContext`；本页只解释 **成功 merge 且与 receipt 对齐** 的 clip/replace/denylist。

```text
canonicalize / resolveStart（调用方已做，本页不调用 004 编排）
→ mergeResolutionV1（003，本页只读调用）
→ 004 receipt 公式（row id + fingerprint，本页只读）
→ projectResolutionExplanationV1（本页，pure）
→ 未来 ITEM-08 才可 journal / public explain
```

Journal 是后继可选消费者，不是本页输出。

## 3. 文件

唯一 write allowlist：

```text
packages/sdk/src/agent/application/project-resolution-explanation.ts
packages/sdk/test/fixtures/item-07/resolution-explanation.v1.json
packages/sdk/test/item-07/p0/resolution-explanation.test.ts
```

唯一 runtime export：`projectResolutionExplanationV1`、`createAgentExplanationError`、本页类型。禁止第二生产文件、`public/`、barrel、package export、Store/Clock/Journal/port。

### 3.1 只读 source

| Owner | 消费 |
|---|---|
| 001 | type-only Start command / `OwnerScope` grammar；**不**调用 canonicalize / fingerprint / 001 factory |
| 002 | type-only `executor` / `policySource` |
| 003 | **调用** `mergeResolutionV1`；不改 003、不复用 `createAgentMergeError` |
| 004 | **调用** `computeReceiptRowId`、`computeReceiptFingerprint`；type-only `AgentResolutionReceiptV1`；可用 `buildCommittedReceipt` **仅测试** |
| 02 | `ExactRef`、`encodeCanonicalJsonValueV1`、`sha256Digest`、`deriveOwnerNamespaceDigest` |
| 04 journal | 只遵守「无正文/secret/path」；import 次数=0 |

路径漂移则零产品写入并 `contract_review_required`。

## 4. 技术逻辑

```ts
projectResolutionExplanationV1(input: unknown): AgentExplainResultV1
```

同步；不 throw。fresh recursively frozen。`{status:"explained", explanation}` 物理上无 `error`；`{status:"rejected", error}` 物理上无 `explanation`。

### 4.1 控制顺序（单一 first-error）

getter=0；只用 `ownKeys` / descriptor。节点 shape 与 001 相同。无 Clock/Store/signal。虚拟根 `{input}`。

1. 闭包解码 envelope（§4.2）。未知键 / §1.1.7 snapshot·owner·composition·hash 键 / 缺 required → `RESOLUTION_RECEIPT_INVALID`。
2. `redaction.profile` 必须精确 `"standard"`，否则 `invalid_value` `/input/redaction/profile`。
3. `receipt.state` 必须 `"committed"`，`schemaVersion===1`，`ref.kind==="agent-resolution-receipt"`，`ref.revision===1`；否则 `receipt_not_committed` `/input/receipt`。
4. `command.sessionRef` 与 `receipt.sessionRef` 三元组全等；`command.idempotencyKey` 与 envelope `idempotencyKey` 全等；否则 `receipt_mismatch` 指向不等字段。
5. **授权**：`receipt.ref.id === computeReceiptRowId({owner, sessionRef:receipt.sessionRef, idempotencyKey})`；否则 `EXPLANATION_NOT_AUTHORIZED` / `not_authorized` / `/input/owner`。
6. **fingerprint**：`receipt.receiptFingerprint === computeReceiptFingerprint({sessionRef, executor, skillRefs, toolRefs, mcpServerRefs, contextMountRefs, mode, inputFingerprint, budget?})`（004 §4.4 键序；有 `budget` 才带）。不等 → `receipt_fingerprint_mismatch` `/input/receipt/receiptFingerprint`。
7. **replay** `mergeResolutionV1({schemaVersion:1, command, executor, policySource, layers})`。`rejected` → `merge_not_committed` `/input`。**禁止**把 003 error 改名洗成 explanation。
8. merge 与 receipt 必须对齐：`executor`；排序后的 `skillRefs`/`toolRefs`/`mcpServerRefs`；`contextMountRefs === contextSourceRefs`；`mode`；`budget` 两侧都 absent 或深等。否则 `receipt_mismatch` `/input/receipt/<field>`。
9. 投影 §4.4。成功：frozen explanation。

禁止：silent latest；写 snapshot/current；append journal；调用 004 `resolveStartInputV1`；输出 prompt 正文。

### 4.2 Envelope

```ts
{
  schemaVersion: 1,
  owner: OwnerScope,                 // 002 同形；失败不是 context_invalid
  receipt: AgentResolutionReceiptV1,
  command: CanonicalAgentStartCommandV1,
  executor: AgentExecutorSelectionV1,
  policySource: AgentPolicySourceV1,
  layers: { runtime: AgentMergeLayerV1; host: AgentMergeLayerV1; character?: AgentMergeLayerV1; parent?: AgentMergeLayerV1 },
  redaction: { schemaVersion: 1; profile: "standard" },
  idempotencyKey: string,            // 001 grammar；与 command 同值
}
```

own keys ⊆ 上表；required 声明序 = `schemaVersion,owner,receipt,command,executor,policySource,layers,redaction,idempotencyKey`。`command` 视为已过 001：不重跑全序、不读 `prompt` 正文。`layers` 规则同 003 C（default 不得带 character 键）。禁止键扫描同 003。

### 4.3 Factory

`createAgentExplanationError(input: unknown)` → frozen POJO，`name:"AgentExplanationError"`，不是 `Error`，不 throw。own enumerable data keys 只允许 `code,field,reasonCode` 以及可选 `limit,refKind,refId,refRevision`。`field` UTF-8 1..256 且 `^/input(/[A-Za-z0-9._:~-]+)*$`。非法 factory → `RESOLUTION_RECEIPT_INVALID` / `invalid_shape` / `/input`。

本切片 **只发射** CTR-005 两码。不发明第三码，不复用 `createAgentMergeError` / `createAgentResolutionError`。

| code | category | reasonCode |
|---|---|---|
| `RESOLUTION_RECEIPT_INVALID` | `validation` | `unknown_key` `missing_field` `invalid_shape` `invalid_value` `duplicate_ref` `invalid_ref` `forbidden_snapshot_key` |
| `RESOLUTION_RECEIPT_INVALID` | `conflict` | `receipt_not_committed` `receipt_mismatch` `receipt_fingerprint_mismatch` `merge_not_committed` |
| `EXPLANATION_NOT_AUTHORIZED` | `policy` | `not_authorized` |

全部 `retryable=false`、`recovery="none"`。`limit` 仅 `invalid_value` 触犯数字/长度界。`ref*` 仅 `duplicate_ref` / `invalid_ref` 需要时。`not_authorized` 无 `ref*`。

### 4.4 投影算法

本页只解释 **receipt 可见** 字段：`executor`、`skillRefs`、`toolRefs`、`mcpServerRefs`、`contextMountRefs`、`mode`、`budget?`。不解释 artifact/collaborator/memory/refinement/profile/model（009/010/12）。

**chosenLayer**（与 003 相同：键存在含 `[]` 即选）：skills = command.`skillRefs` ? start : character.`skillRefs` ? character : runtime.`skillRefs` ? runtime : default。tools = command.`toolAllowlist` ? start : character.`toolRefs` ? character : runtime.`toolRefs` ? runtime : default。mcp 同 skill。context = command.`contextSourceRefs` ? start : character ? character : runtime ? runtime : default。

**selected**（先于 removed；列表内按 receipt 已排序下标）：

| field | reasonCode | `ref` |
|---|---|---|
| `/executor` | `default_executor` 或 `selected_by_character` | 仅 character 时带 executor.ref |
| `/skillRefs/i` `/toolRefs/i` `/mcpServerRefs/i` `/contextMountRefs/i` | `selected_by_start` / `selected_by_character` / `selected_by_runtime`（按 chosenLayer；default 且列表为空则不发射 list 行） | 该项 ExactRef |
| `/mode` | `selected_by_start` / `selected_by_character` / `selected_by_runtime` / `default_mode_build` | 无 |
| `/budget` 仅 receipt 有 budget | `selected_by_start` / `selected_by_character` / `selected_by_runtime`；若 host 同维 `min` 改变了任一维 → **改** `clipped_by_host`；否则若 parent 改变了任一维 → `clipped_by_parent` | 无 |

**removed universe** = 该 kind 在 command + 四层上出现过、且不在 receipt 对应 list 里的 ExactRef（tools 另并入全部 `toolDenylist` 与 `unavailableToolRefs`）。跨层同 triple 只留一条。不发明 envelope 外的 ref。

**removed first-hit**（每条 ref 命中即停）：

```text
start_denylist, character_denylist, runtime_denylist, parent_denylist, host_denylist,
host_unavailable,
clipped_by_parent, clipped_by_host,
not_in_start_allowlist, not_in_character_set, not_in_runtime_set
```

denylist = 该层（command=start）`toolDenylist` 含该 triple。`host_unavailable` = 任一层 `unavailableToolRefs` 含该 triple。`clipped_by_parent/host` = 该层同名 list **键存在**且不含该 triple。`not_in_start_allowlist` = start 选值键存在且 start 选值不含它（tools 看 `toolAllowlist`）。`not_in_character_set` / `not_in_runtime_set` 同理。列表内 removed 按 `(kind,id,revision)` 排序。field=`/toolRefs`（或 skill/mcp/`/contextMountRefs`），**必带** `ref`。

**bound**：`selected.length + removed.length <= 128`。先保留 selected 声明序，再按 field 序补 removed；超出则截断且 `truncated=true`。未截断 `truncated=false`。

**`runtimeCeilingHash`**（品牌 `sha256:${hex}`；测试独立复算）：

```text
value 键仅 runtime **present** 者，声明序=
skillRefs, toolRefs, toolDenylist, unavailableToolRefs, mcpServerRefs,
artifactRefs, contextSourceRefs, collaboratorCharacterRefs,
allowedModelRefs, allowedPurposes, memory, mode, refinement,
permissionProfile, budget
bytes = encodeCanonicalJsonValueV1({schemaVersion:1, value, limits:FINGERPRINT_LIMITS}).bytes
runtimeCeilingHash = sha256Digest(UTF8("prologue-agent-runtime-ceiling-v1\0") || bytes)
```

`FINGERPRINT_LIMITS` 与 001/004 相同。空 runtime `{}` 也要有稳定 hash。explanation **不得**含 `permission-snapshot`、prompt、owner 明文、layers 原文。`ref` 联合只有 `character|skill|tool|mcp-server|context-source`。`receiptRef` + `schemaVersion:1` + `truncated` 为必有键。reason 闭集以上表为唯一允许值。

## 5. Contract

以 CTR-ITEM-07-005 为唯一表面源。本页冻结 internal `agent-resolution-explain-v1`；不进 package public。Item 草图 `explain(ref)` 仍是未来 facade。

**版本：** schema `1` / fixture `item-07-resolution-explanation/1`。把 journal 写入、public export、permission-snapshot 或第三 error code 放进本函数均须 Contract review。

## 6. 行为与边界

- 无 Clock/Store/CAS/lease/journal。失败无 partial。同 envelope 重跑 byte-equivalent；并发两次不共享 alias。
- N/A：崩溃恢复、幂等 ledger、回滚（无 durable 写）。
- 安全：error/explanation JSON 无 prompt/path/secret；`standard` redaction 不省略闭集 reason/ref。
- 并发：纯函数；无共享可变状态。

## 7. 验收

`resolution-explanation.v1.json` root exact `{schemaVersion:1,fixtureId:"FX-ITEM-07-001-explain",contractVersion:1,cases:[...]}`。每行 `{id,operation:"explain-resolution",input,expected}`。`input` 存 `owner,command,executor,policySource,layers,redaction,idempotencyKey`（**不**手写 receipt）。explained 行冻结 `status,selected,removed,truncated`；`receiptRef` / `runtimeCeilingHash` 由测试按 004 公式与 §4.4 **独立复算**。rejected 行冻结 `status,code,reasonCode,field`。`test-local` 不进 JSON。

测试构造 receipt：`canonicalizeAgentStartInput(command,{schemaVersion:1,owner})` 取 `inputFingerprint` → `mergeResolutionV1` → `buildCommittedReceipt`，再填入 projector。负向「收据被改」在填入后篡改。`prompt-not-in-error` 走不了 builder：fixture 自带一份 `explain-min` 形 receipt 字面量。

```text
字面量复用 003：START_MIN、SKILL_A/B、TOOL_A/B、BUDGET_8/BUDGET_1、LAYER_EMPTY、EXEC_DEFAULT、POLICY_ABSENT
OWNER = {appId:"app.example", ownerSubjectId:"owner.example"}  // 同 004
KEY = START_MIN.idempotencyKey
REDACT = {schemaVersion:1, profile:"standard"}
ENV(command=START_MIN, executor=EXEC_DEFAULT, policySource=POLICY_ABSENT,
    layers={runtime:LAYER_EMPTY, host:LAYER_EMPTY}, owner=OWNER,
    redaction=REDACT, idempotencyKey=KEY)
```

| id | 区分 | expected |
|---|---|---|
| `explain-min` | `ENV` | explained；selected=`/executor` `default_executor` + `/mode` `default_mode_build`；removed=`[]`；`truncated=false` |
| `tool-allow-narrow` | command.`toolAllowlist:[TOOL_A]`；runtime.`toolRefs:[TOOL_A,TOOL_B]` | selected `/toolRefs/0` TOOL_A `selected_by_start`；removed `/toolRefs` TOOL_B `not_in_start_allowlist` |
| `skill-replace` | command.`skillRefs:[SKILL_B]`；runtime.`skillRefs:[SKILL_A,SKILL_B]` | selected SKILL_B `selected_by_start`；removed SKILL_A `not_in_start_allowlist` |
| `tool-deny-unavailable` | runtime.`toolRefs:[TOOL_A,TOOL_B],toolDenylist:[TOOL_B]`；host.`unavailableToolRefs:[TOOL_A]` | tools selected 无；removed TOOL_A `host_unavailable`，TOOL_B `runtime_denylist` |
| `budget-clip` | runtime.`budget:BUDGET_8`；host.`budget:BUDGET_1` | selected `/budget` `clipped_by_host` |
| `owner-mismatch` | 合法 receipt 后 `owner.ownerSubjectId` 换成 `other.owner` | `EXPLANATION_NOT_AUTHORIZED` / `not_authorized` / `/input/owner` |
| `receipt-mismatch` | 合法 receipt 后 `toolRefs` 改成 `[TOOL_B]`（fingerprint 同步重算，lists 与 merge 不再对齐） | `RESOLUTION_RECEIPT_INVALID` / `receipt_mismatch` / `/input/receipt/toolRefs` |
| `fingerprint-tamper` | 合法 receipt 只改 `receiptFingerprint` | `receipt_fingerprint_mismatch` / `/input/receipt/receiptFingerprint` |
| `merge-rejected` | command.`skillRefs:[SKILL_B]`；runtime.`skillRefs:[SKILL_A]`；receipt 按 **min-default** 构造（fingerprint 合法） | `merge_not_committed` / `/input` |
| `prompt-not-in-error` | `executor` 非 object + `prompt.text="SECRET"` | `RESOLUTION_RECEIPT_INVALID`；`JSON.stringify(error)` 无 token |

test-local：`explain-min` 两次 byte-equivalent 无 alias；同步两次无 alias；hostile getter=0 / revoked Proxy；`redaction.profile="private"` → `invalid_value` `/input/redaction/profile`；`receipt.state` 非 `committed` → `receipt_not_committed`；`tool-allow-narrow` 输出 `ref.kind` 与 own keys 均无 `permission-snapshot` / current。

`cwd=/Users/yijunwang/code/prologue`，`CI=1` `NO_COLOR=1`，expected exit `0`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-07/p0/resolution-explanation.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-07/p0/resolution-merge.test.ts","packages/sdk/test/item-07/p0/resolve-start.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--strict","--exactOptionalPropertyTypes","--module","NodeNext","--moduleResolution","NodeNext","--target","ES2024","packages/sdk/src/agent/application/project-resolution-explanation.ts","packages/sdk/test/item-07/p0/resolution-explanation.test.ts"]
```

## 8. DoD

设计：001–006 accepted；无 18/20/12/public blocker；两码、三文件、fixture id、argv 已冻。  
执行：allowlist-only；focused JSON + test-local 全绿；003/004 回归全绿；无 skip/todo；输出无 `permission-snapshot`；`runtimeCeilingHash` / `receiptRef.id` 由测试独立复算。

## 9. 开工顺序

1. 只改三文件。
2. factory + envelope → 授权/fingerprint/merge 对齐 → §4.4 投影 → fixture。
3. 跑第 7 节 argv。失败不改 Contract 凑绿。
