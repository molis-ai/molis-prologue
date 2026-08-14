# WO-ITEM-07-001 Start/Continue closed input values

> 本文件是 ACT-ITEM-07-001 的唯一开工入口。实现者只读本页和第 3.1 节 listed source；不得从 WO-002～010、ITEM-08 loop 或 Adeptify TaskCommand 补猜语义。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-001` / `CTR-ITEM-07-001` |
| 设计状态 | `ready` |
| 执行状态 | `done` |

**最终验收：`ACCEPT`。** focused 9/9；review Blocker/P1=`0/0`。I/O=0；fingerprint 是 value sibling。
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | §5.6.1 / GAP-02 / BEH-ITEM-07-003 schema 切片 / BEH-ITEM-07-011 |
| 已完成前置 | 无 ITEM-07 predecessor。kernel：`WO-ITEM-02-001`、`WO-ITEM-02-002-D`、`WO-ITEM-05-002-A`、`WO-ITEM-06-001` 均 `done/accepted` |
| 直接后继 | `WO-ITEM-07-002`；current-ref / composition locator 仍只由 `WO-ITEM-07-010` 拥有且保持 blocked |
| 迁移分类 | `借鉴`；只借鉴 Adeptify “caller 只交 closed scope、owner 自行派生”的输入姿势。无 vendor copy |

**可开始开发。** 本切片只交付 Start/Continue 的 closed value decode、canonical command 和 input fingerprint。不创建 Run/Turn/receipt，不读 Session/Run store，不解析 Character/Skill/MCP，不写 permission current。

## 1. 功能与目标

把 `agent.start` / `agent.continue` 的 public-shaped payload 收敛成一份无 I/O 的 canonical command。调用方只交 exact refs 和本页闭集字段；Runtime 自己带 `OwnerScope`。非法、越界、携带 owner/snapshot/hash 的输入必须在任何 registry 或 Host 调用前 fail closed。

用户结果：后续 resolver 再也不会各自解释 mode/budget/list、静默 latest，或从 StartInput 里读出第二套 permission identity。

### 1.1 明确非目标

- 不实现 `resolveStart/resolveContinue`、receipt、freeze、Agent loop、Character profile runtime、ITEM-08 attach。
- 不查 Session/Run 是否存在，因此本切片 **不发出** `SESSION_REF_STALE` / `RUN_REF_STALE`。这两个码只在本 Item 唯一 error factory 里占位，留给后继 WO。
- 不激活 `@prologue/sdk/agent`、API Report、Mock facade 或 `public/` 目录。
- 不冻结 composition persisted DTO、permission-snapshot attach/replace/read Port 或 current relation。那些仍是 WO-010，且继续 blocked。

## 2. 必要背景与系统边界

Architecture §5.1：public command 不能带 owner。§5.6.1：全部覆盖是 exact ref+revision。Architecture §10 / CTR-ITEM-12-011：一个可执行 context 只有一个 current snapshot；ITEM-07 必须先禁止 dual snapshot 字段进入 Start/Continue。

Adeptify `execution-snapshot` / TaskCommand 只可借鉴 “caller 不交 owner/digest”；不能迁入其 TaskContext、runId 派生 snapshot 或 caller `argsHash` authority。分类=`借鉴`，vendor copy=`0`。

ITEM-03 `ResolveModelInput.selection`、ITEM-12 `PermissionProfileRequest`、ITEM-19 memory scope 只是结构对照。本切片在 `agent/domain` 内自有 closed copy，**禁止** import `policy/domain`、`model/domain`、`session/**`。

## 3. 架构位置与调用链

```text
future public agent.start/continue
→ Runtime-derived OwnerScope + optional Host limits   # 调用方注入，不进 fingerprint
→ canonicalizeAgentStartInput / canonicalizeAgentContinueInput   # 本WO，pure
→ future resolveStart / resolveContinue（WO-002+）
→ AgentResolutionReceipt.ref = composition locator（WO-004/010）
→ ITEM-12 candidate / ITEM-08 current attach（非本WO）
```

### 3.1 只读 accepted source

| Owner | Source | 本任务只消费 |
|---|---|---|
| ITEM-02 | `packages/sdk/src/kernel/identity.ts` | type-only `ExactRef` / `OwnerScope`；`OwnerScope` 用与 `deriveOwnerNamespaceDigest` 相同的 closed keys 做结构校验，不调用该函数、不把 owner 写入 command |
| ITEM-02 | `packages/sdk/src/kernel/sha256.ts` | `sha256Digest` |
| ITEM-05 | `packages/sdk/src/kernel/canonical-json.ts` | `encodeCanonicalJsonValueV1` |
| ITEM-06 | `packages/sdk/src/kernel/admin/exact-ref.ts` | `validateExactRef`；dependency throw 映射本 Item error，不泄漏 Admin/raw cause |

路径或 export 漂移则零产品写入并 `contract_review_required`。

## 4. 技术逻辑

唯一 write allowlist：

```text
packages/sdk/src/agent/domain/execution-mode.ts
packages/sdk/src/agent/domain/budget.ts
packages/sdk/src/agent/domain/start-input.ts
packages/sdk/test/fixtures/item-07/start-input.v1.json
packages/sdk/test/item-07/p0/start-input.test.ts
```

- `execution-mode.ts`：`AgentExecutionMode`=`plan|build|ask|debug`，`RefinementMode`=`off|on`。本切片不填缺省。
- `budget.ts`：`AgentBudget` 类型与 Contract/host ceiling 校验；只拒绝越界，不把 `min()` 写回 command。
- `start-input.ts`：唯一 error factory、prompt/memory/model/profile/intent/list decode、两个 canonicalize 函数、fingerprint。
- fixture/test：literal oracle。禁止按 `caseId` 分派、用 expected 配置 fake、扫描 source 或用 candidate 生成 expected。

禁止第五生产文件、barrel、package export、ITEM-08/12/18/20 source、Host/Provider/registry I/O。

### 4.1 Closed decode 与唯一 result

两个函数同步，接收 `unknown`，返回 fresh recursively frozen result，**不 throw**。唯一 result 形状如下；`inputFingerprint` 是 `value` 的 sibling，不在 command 内：

```ts
canonicalizeAgentStartInput(input: unknown, context: unknown): AgentStartInputResultV1
canonicalizeAgentContinueInput(input: unknown, context: unknown): AgentContinueInputResultV1

type AgentStartInputResultV1 =
  | Readonly<{
      status: "valid";
      value: CanonicalAgentStartCommandV1;
      inputFingerprint: `sha256:${string}`;
    }>
  | Readonly<{
      status: "invalid";
      error: AgentStartInputError;
    }>;

type AgentContinueInputResultV1 =
  | Readonly<{
      status: "valid";
      value: CanonicalAgentContinueCommandV1;
      inputFingerprint: `sha256:${string}`;
    }>
  | Readonly<{
      status: "invalid";
      error: AgentStartInputError;
    }>;
```

`type CanonicalAgentStartCommandV1 = Readonly<AgentStartInput>`；`type CanonicalAgentContinueCommandV1 = Readonly<AgentContinueInput>`。省略的 optional 保持 absent；不得含 `inputFingerprint`。invalid 物理上没有 `value` / `inputFingerprint`。运行时仍须 detached/deep-frozen。

`context` exact keys：`schemaVersion=1`、`owner`（closed `{appId,ownerSubjectId}`；`appId` 1..128 UTF-8 且 `^[a-z0-9]+(?:[._:-][a-z0-9]+)*$`；`ownerSubjectId` 1..256 UTF-8 且 `^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`）、可选 `hostLimits`。`hostLimits` exact `{schemaVersion:1, maxListLength?:1..64, budget?:AgentBudget}`。缺省 list ceiling=`64`。`collaboratorCharacterRefs` 有效 ceiling=`min(8,maxListLength)`。

Start 必填：`schemaVersion=1`、`sessionRef`、`idempotencyKey`、`prompt`。Continue 必填：`schemaVersion=1`、`runRef`、`sessionRef`、`expectedRunRevision`、`turnIdempotencyKey`、`continuation`。其余字段仅允许 Contract 列名；缺省保持 absent，不填 `build`/`on`。

### 4.2 Error factory

`start-input.ts` 唯一 factory，**frozen POJO，不是 `Error`**：

```ts
function createAgentStartInputError(input: unknown): AgentStartInputError
```

`AgentStartInputError` / `AgentStartInputErrorCode` / `AgentStartInputReasonCode` / `safeContext` 以 `contract.md` §1.1.1–1.1.2 为唯一类型源。factory 不 throw；`instanceof Error === false`；无 `stack`。非法 factory 输入（shape 不对，或 `limit`/`ref*` 对该 `reasonCode` 违反 §1.1.2 闭包：必填的缺、禁止的出现、可选的出现但不是 finite integer）返回 `AGENT_INPUT_INVALID` + `invalid_shape` + `field:"/input"`。canonicalize 只按 §1.1.2 闭包填 `field`/`limit`/`reasonCode`/`ref*`；不得发射 `SESSION_REF_STALE` / `RUN_REF_STALE`。

### 4.3 控制顺序

单一 first-error。总序、context 树 23 步、嵌套声明序、联合 `kind` 算法、列表 ceiling、指针转义只以 `contract.md` §1.1.3–1.1.3.3 为准，本页不复制第二份。writer 不得自编字段序或 field 指针。

要点（与合同同义，冲突以合同为准）：

1. 任意节点先 shape，再键扫描；形状失败不扫键。
2. 先完整解码 `context`（§1.1.3.1）。`context.owner` 合法。context 树失败一律 `context_invalid`。
3. input：owner 禁止集 → snapshot 禁止集 → 未知键（联合除外）→ 缺必填 → 按声明序读值。同类键取 UTF-16 最小。
4. 联合：owner/snapshot 之后先 `kind` 缺失/非法，再变体未知键，再变体缺字段。
5. 列表：dense → `length > min(typeMax,maxListLength)` 则 `LIST_LIMIT_EXCEEDED` 且不访问 items → 再逐项 → 再 duplicate。
6. ExactRef 带 `owner` 且对象已被访问 → `OWNER_MISMATCH`；该 ref 在 overflow list 内 → `LIST_LIMIT_EXCEEDED`。Admin throw → `invalid_ref`。getter=0。

### 4.4 Budget

`hostLimits.budget` 与 `overrides.budgetCeiling` 求交见 `contract.md` §1.1.4。禁止 `min()` 写入 command 或 fingerprint。`input.budget` / `budgetCeiling` absent → command 对应键 absent。缺维是 `budget_out_of_range`+下界，不是 `missing_field`。先验完 Contract 再比 host。非法 host budget 只在 context 阶段以 `context_invalid` 失败。`-0` 的 `limit` 是该维下界（`maxCostMicrounits` 为 `0`）。

### 4.5 Fingerprint 与 expiresAt

必须：

```ts
encodeCanonicalJsonValueV1({
  schemaVersion: 1,
  value: command,
  limits: {
    maxDepth: 8,
    maxNodes: 4096,
    maxObjectProperties: 32,
    maxArrayItems: 64,
    maxStringUtf8Bytes: 65536,
    maxCanonicalBytes: 262144,
  },
})
```

禁止把 command 直接传入。失败 → `canonical_encode_failed`。

```text
startFingerprint     = sha256Digest(UTF8("prologue-agent-start-input-v1\0") || encoded.bytes)
continueFingerprint  = sha256Digest(UTF8("prologue-agent-continue-input-v1\0") || encoded.bytes)
```

omit 与显式 default 的 fingerprint 必须不同。

`expiresAt` 禁止 `new Date(raw).toISOString()`。只接受整串 `^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$` 的 string；`Date.parse` 后仅当 `Number.isFinite(ms)` 才比较 `new Date(ms).toISOString() === value`；否则 `expires_at_invalid`。

## 5. Contract

### CTR-ITEM-07-001

**Surface：** internal `agent-start-input-v1` 三文件；exact value exports 为 `canonicalizeAgentStartInput`、`canonicalizeAgentContinueInput`、`createAgentStartInputError`。不进入 `@prologue/sdk` / `@prologue/sdk/agent` / testing。

**输入 / 输出：** public-shaped Start/Continue + Runtime context → 第 4.1 节唯一 union：`{ status:"valid", value: CanonicalAgentStartCommandV1, inputFingerprint }`（`inputFingerprint` 类型为 `` sha256:${string} ``）或 `{ status:"invalid", error: AgentStartInputError }`。Continue 的 `value` 为 `CanonicalAgentContinueCommandV1`。fingerprint 是 value 的 sibling。不创建 Operation/Run/receipt，Store/Host/Clock/network call=0。

**稳定错误：** 发射码只允许 `AGENT_INPUT_INVALID`、`OWNER_MISMATCH`、`BUDGET_INVALID`、`LIST_LIMIT_EXCEEDED`。唯一 factory `createAgentStartInputError` 返回 frozen POJO（不是 Error），并登记但不发射 `SESSION_REF_STALE`、`RUN_REF_STALE`。全部 `category=validation`、`retryable=false`、`recovery=none`。`safeContext` 与逐类 payload 以 `contract.md` §1.1.2 为准。prompt 正文、Character prompt、args、secret、path、owner 明文、dependency cause/stack 禁止。

**Mock / 消费方：** §7 literal fixture 直接驱动 production 函数。直接消费者为 WO-002/003/006。未来 Mock 必须调用同一 decoder，不得复制 schema。

**版本：** schema `1` / fixture `item-07-start-input/1`。新增可选字段仅当默认不扩权；改 allowlist、list/budget bound、fingerprint prefix、禁止集、result 形状、factory 或把 snapshot/current 放回 input 均须 Contract review。

bounds、禁止集、code/reason 配对以 Item `contract.md` §1 / §1.1 为准，本页不复制第二份 input 接口。

## 6. 行为与边界

- 本切片无 durable state、clock、idempotency ledger、CAS、cancel、timeout。失败无 partial command。
- 同 input 重跑 byte-equivalent；并发两次不共享 alias，也不选 winner。
- error/event 不得回显 prompt 正文。测试对 invalid 输出做敏感正文扫描，匹配数=0。
- public input 出现 `permissionSnapshotRef` / `executionPermissionSnapshotRef` / candidate/current/composition/hash 一律拒绝。这只关闭输入面；current relation 仍由 WO-010 拥有。

## 7. 验收

`start-input.v1.json` root exact `{schemaVersion:1,fixtureId:"FX-ITEM-07-001-schema",contractVersion:1,cases:[...]}`。每行 `{id,operation,input,context,expected}`；`operation` 只允许 `canonicalize-start|canonicalize-continue`。valid 行 `expected` 只冻结 `{status:"valid"}`；fingerprint 可在实现时用独立 SHA 补 oracle，不得从 candidate 回填。invalid 行必须带下面的 code / reasonCode / field / limit / ref*，不得推迟。标 `test-local` 的 id **不进 JSON**（JSON 不能编码 `-0`），但测试必须构造该 input 并断言同一 expected。

共享字面量（各行只写相对它的差量；未写 `context` 的行用 `CTX_MIN`）：

```text
CTX_MIN = {schemaVersion:1, owner:{appId:"app.example", ownerSubjectId:"owner.example"}}
BUDGET_MIN = {maxIterations:1, maxInputTokens:1, maxOutputTokens:1, wallTimeMs:1000}
HOST_BUDGET_FULL = {maxIterations:8, maxInputTokens:1, maxOutputTokens:1, wallTimeMs:1000, maxCostMicrounits:1}
START_MIN = {schemaVersion:1, sessionRef:{kind:"session",id:"session.example",revision:1}, idempotencyKey:"start-min-key", prompt:{kind:"text",text:"ok"}}
CONTINUE_MIN = {schemaVersion:1, runRef:{kind:"agent-run",id:"run.example",revision:1}, sessionRef:{kind:"session",id:"session.example",revision:1}, expectedRunRevision:1, turnIdempotencyKey:"continue-min-key", continuation:{kind:"user-input", prompt:{kind:"text",text:"ok"}}}
SKILL_DUP = {kind:"skill",id:"skill.duplicate",revision:1}
INTENT_MIN = {schemaVersion:1, kind:"skill", intentRef:{kind:"skill-intent",id:"intent.example",revision:1}, implementationRef:{kind:"skill",id:"skill.example",revision:1}, canonicalArgsHash:"sha256:0000000000000000000000000000000000000000000000000000000000000000", expiresAt:"2020-01-01T00:00:00.000Z"}
```

| id | operation | 区分输入 | expected |
|---|---|---|---|
| `start-min` | start | `START_MIN` + `CTX_MIN` | `{status:"valid"}` |
| `start-all-optional` | start | Contract 全部 optional 均出现，含合法 `expiresAt` | `{status:"valid"}` |
| `start-mode-explicit-build` | start | `START_MIN` + `mode:"build"` | `{status:"valid"}`；fingerprint ≠ `start-min` |
| `start-refinement-explicit-on` | start | `START_MIN` + `refinement:"on"` | `{status:"valid"}`；fingerprint ≠ `start-min` |
| `start-list-sorted` | start | 两个不同 `skillRefs`，已按 tuple 升序 | `{status:"valid"}` |
| `start-list-unsorted` | start | 与上一行相同两 ref，输入倒序 | `{status:"valid"}`；fingerprint = `start-list-sorted` |
| `continue-user-input` | continue | `CONTINUE_MIN` | `{status:"valid"}` |
| `continue-committed-observations` | continue | `kind="committed-observations"`，1 条 observation | `{status:"valid"}` |
| `continue-retry-boundary` | continue | `kind="retry-boundary"` | `{status:"valid"}` |
| `continue-with-overrides` | continue | 合法 overrides，无禁止键 | `{status:"valid"}` |
| `start-budget-absent-host-present` | start | 无 `input.budget`；`context.hostLimits={schemaVersion:1,budget:HOST_BUDGET_FULL}` | `{status:"valid"}`；`value.budget` absent |
| `start-budget-onesided-cost-input-only` | start | `budget={...BUDGET_MIN,maxCostMicrounits:10}`；host budget=`BUDGET_MIN`（无 cost）且其余维 ≥ input | `{status:"valid"}`；command 保留 `10` |
| `start-budget-onesided-cost-host-only` | start | `budget=BUDGET_MIN`；host `{...BUDGET_MIN,maxCostMicrounits:10}` | `{status:"valid"}`；command 无该键 |
| `start-duplicate-exact-ref` | start | `START_MIN` + `skillRefs:[SKILL_DUP,SKILL_DUP]` | `AGENT_INPUT_INVALID` / `duplicate_ref` / `/input/skillRefs/1` / `refKind:"skill"` / `refId:"skill.duplicate"` / `refRevision:1`；无 limit |
| `start-list-overflow` | start | 65 个不同 `skillRefs`；默认 ceiling 64 | `LIST_LIMIT_EXCEEDED` / `list_limit_exceeded` / `/input/skillRefs` / `limit:64` |
| `start-collaborator-overflow` | start | 9 个 collaborator；默认 ceiling | `LIST_LIMIT_EXCEEDED` / `list_limit_exceeded` / `/input/collaboratorCharacterRefs` / `limit:8` |
| `start-budget-invalid-range` | start | `budget={...BUDGET_MIN,maxIterations:257}` | `BUDGET_INVALID` / `budget_out_of_range` / `/input/budget/maxIterations` / `limit:256` |
| `start-budget-negative-zero-cost` | start | **test-local**：`budget={...BUDGET_MIN,maxCostMicrounits:-0}`（`Object.defineProperty` data value `-0`，不进 JSON） | `BUDGET_INVALID` / `budget_out_of_range` / `/input/budget/maxCostMicrounits` / `limit:0`；无 ref* |
| `start-budget-exceeds-host` | start | input `budget={...BUDGET_MIN,maxIterations:9}`；`hostLimits.budget={...BUDGET_MIN,maxIterations:8}` | `BUDGET_INVALID` / `budget_host_exceeded` / `/input/budget/maxIterations` / `limit:8` |
| `start-budget-onesided-cost-exceeds-host` | start | input `{...BUDGET_MIN,maxCostMicrounits:101}`；host `{...BUDGET_MIN,maxCostMicrounits:100}` | `BUDGET_INVALID` / `budget_host_exceeded` / `/input/budget/maxCostMicrounits` / `limit:100` |
| `start-context-invalid-host-budget` | start | `START_MIN`；`context={...CTX_MIN,hostLimits:{schemaVersion:1,budget:{...BUDGET_MIN,maxIterations:0}}}` | `AGENT_INPUT_INVALID` / `context_invalid` / `/context/hostLimits/budget/maxIterations` / `limit:1`；无 ref* |
| `start-prompt-missing-kind` | start | `START_MIN` 但 `prompt={text:"x"}` | `AGENT_INPUT_INVALID` / `missing_field` / `/input/prompt/kind`；无 limit |
| `start-prompt-invalid-kind` | start | `START_MIN` 但 `prompt={kind:"image",text:"x"}` | `AGENT_INPUT_INVALID` / `invalid_value` / `/input/prompt/kind`；无 limit |
| `start-prompt-unknown-variant-key` | start | `START_MIN` 但 `prompt={kind:"text",text:"x",extra:"y"}` | `AGENT_INPUT_INVALID` / `unknown_key` / `/input/prompt/extra`；无 limit |
| `continue-missing-variant-field` | continue | `CONTINUE_MIN` 但 `continuation={kind:"user-input"}` | `AGENT_INPUT_INVALID` / `missing_field` / `/input/continuation/prompt`；无 limit |
| `start-forbidden-owner-key` | start | 根 own key `owner` | `OWNER_MISMATCH` / `forbidden_owner_key` / `/input/owner` |
| `start-forbidden-owner-on-ref` | start | `sessionRef` 另带 own key `owner` | `OWNER_MISMATCH` / `forbidden_owner_key` / `/input/sessionRef/owner` |
| `start-forbidden-owner-on-list-item` | start | 2 个 `skillRefs`；`[0]` 带 `owner` | `OWNER_MISMATCH` / `forbidden_owner_key` / `/input/skillRefs/0/owner` |
| `start-list-overflow-with-owner-item` | start | 65 个 `skillRefs`；`[0]` 带 `owner` | `LIST_LIMIT_EXCEEDED` / `list_limit_exceeded` / `/input/skillRefs` / `limit:64` |
| `start-forbidden-snapshot-key` | start | 根 `permissionSnapshotRef` | `AGENT_INPUT_INVALID` / `forbidden_snapshot_key` / `/input/permissionSnapshotRef` |
| `start-forbidden-hash-key` | start | 根 `effectivePermissionHash` | `AGENT_INPUT_INVALID` / `forbidden_snapshot_key` / `/input/effectivePermissionHash` |
| `start-forbidden-composition-key` | start | 根 `compositionRef` | `AGENT_INPUT_INVALID` / `forbidden_snapshot_key` / `/input/compositionRef` |
| `start-prompt-not-in-error` | start | `prompt.text="SECRET_PROMPT_BODY_TOKEN\u0000"` | `AGENT_INPUT_INVALID` / `invalid_value` / `/input/prompt/text`；`JSON.stringify(error)` 不含该 token |
| `continue-forbidden-owner-in-overrides` | continue | `overrides.owner` | `OWNER_MISMATCH` / `forbidden_owner_key` / `/input/overrides/owner` |
| `start-expires-at-invalid` | start | `START_MIN` + `skillIntents:[{...INTENT_MIN,expiresAt:"2020-01-01T00:00:00Z"}]` | `AGENT_INPUT_INVALID` / `expires_at_invalid` / `/input/skillIntents/0/expiresAt`；无 limit |
| `start-expires-at-hostile` | start | `START_MIN` + `skillIntents:[{...INTENT_MIN,expiresAt:"not-a-date"}]`（`new Date(raw).toISOString()` 会 throw） | `AGENT_INPUT_INVALID` / `expires_at_invalid` / `/input/skillIntents/0/expiresAt`；函数不 throw；无 limit |
| `start-missing-prompt` | start | 缺 `prompt` | `AGENT_INPUT_INVALID` / `missing_field` / `/input/prompt` |

test-local（不必进 JSON，但 expected 已冻）：`start-budget-negative-zero-cost`（`-0`）；hostile：getter=0、accessor/symbol/inherited/null-prototype/sparse、throwing/revoked Proxy、caller mutation 后输出不变。恢复代表：同 literal 重跑。并发代表：同 input 两次 valid 且无 alias。

`cwd=/Users/yijunwang/code/prologue`，environment 至少 `CI=1,NO_COLOR=1`，expected exit `0`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-07/p0/start-input.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/agent/domain/execution-mode.ts","packages/sdk/src/agent/domain/budget.ts","packages/sdk/src/agent/domain/start-input.ts","packages/sdk/test/item-07/p0/start-input.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-02/identity.test.ts","packages/sdk/test/item-05/canonical-json.test.ts","packages/sdk/test/item-06/exact-ref.test.ts"]
```

```json
["node","--input-type=module","--eval","import{checkArchitecture}from'./scripts/check-architecture.mjs';const r=await checkArchitecture({mode:'production'});const q=new Set(['packages/sdk/src/agent/domain/execution-mode.ts','packages/sdk/src/agent/domain/budget.ts','packages/sdk/src/agent/domain/start-input.ts']);const bad=r.findings.filter(x=>q.has(x.relativeRef));if(bad.length)throw new Error(JSON.stringify(bad));"]
```

```json
["git","diff","--check","--","packages/sdk/src/agent/domain/execution-mode.ts","packages/sdk/src/agent/domain/budget.ts","packages/sdk/src/agent/domain/start-input.ts","packages/sdk/test/fixtures/item-07/start-input.v1.json","packages/sdk/test/item-07/p0/start-input.test.ts"]
```

### 7.1 Definition of Done

- [ ] 仅五文件 allowlist；无 public/application/port/Mock/ITEM-08。
- [ ] 函数/类型/error/fingerprint 与 CTR-ITEM-07-001 及 `contract.md` §1.1 一致：result 为 sibling fingerprint union；factory 为 frozen POJO；控制顺序与 budget/expiresAt/encode wrapper 已实现；hostile input 不 throw。
- [ ] fixture 真实驱动 candidate；§7 JSON 行全部在 `start-input.v1.json`；`start-budget-negative-zero-cost` 只在 test-local 构造；invalid 行 expected code/reasonCode/field/limit/ref* 与表一致。
- [ ] 五条 direct validation 通过；明确无 durability/current-ref 声明。
- [ ] 迁移=`借鉴`，vendor copy=`0`。

## 8. 失败与恢复

任一 invalid 都没有 command/fingerprint 半成品。健康进程可用同一 literal 重算。验证失败只在五文件内修。需要改 allowlist、引入 I/O、发射 stale 码、激活 public export 或实现 attach Port 时停止并 `contract_review_required`。回滚范围仅本 WO 五文件，不清理共享脏工作树。

## 9. 开工顺序

1. 核对第 3.1 节 accepted export；漂移即停。
2. 先 `execution-mode`/`budget`，再 `start-input` decoder/fingerprint，最后 literal fixture/test。
3. 跑第 7 节命令并勾 DoD。
4. ready for review 时只交 scoped diff 与命令结果。accepted 后由主 Session 更新共享状态；本执行者不改 roadmap 或 WO-010。
