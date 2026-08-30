# ITEM-07 Agent Start Input Contracts

Contract version `1`. 未来 public types 从 `@prologue/sdk/agent` 导出；WO-ITEM-07-001 只交付 internal `agent-start-input-v1`，不激活 package subpath。resolution services 是 application contracts，由 ITEM-08 消费。All refs use lower-kebab `kind + id + revision`. Public commands never accept `appId`, `ownerSubjectId` or an internal principal.

`AgentResolutionReceipt.ref` 是 ITEM-07 唯一 authoritative permission composition exact locator。它定位owner-scoped immutable resolution/composition record，但receipt/public projection不携带任何 `permission-snapshot` candidate/current ref。ITEM-12以该ref exact-get closed slot selection并另行发布唯一candidate；root current relation只由ITEM-08 `agent-run` owner写入。public caller不能提交composition ref、candidate ref、hash或source digest。

Start/Continue closed values 由 CTR-ITEM-07-001 / WO-ITEM-07-001 冻结并可实现。Resolver ports 与 default-executor 由 CTR-ITEM-07-002 / WO-ITEM-07-002 冻结并可实现。纯 `mergeResolution` 由 CTR-ITEM-07-003 / WO-ITEM-07-003 冻结并可实现。`resolveStart` / committed receipt / same-kind freeze 由 CTR-ITEM-07-008 / WO-ITEM-07-004 冻结；本条不交付 `resolveContinue`、intent、explain、`operationRef` 或 current-ref。Continue override **pure merge** 由 CTR-ITEM-07-009 / WO-ITEM-07-006 冻结；本条不 persist turn receipt，不实现 public `AgentResolutionService.resolveContinue`。composition locator 的 **ref 身份**由 008 的 `receipt.ref` 交付；slot DTO / canonical absent 由 CTR-ITEM-07-007 / WO-ITEM-07-010 冻结。ITEM-08 exact attach/replace/read Port 仍 blocked，不在 007 实现面。

## 1. Types and methods

```ts
type AgentExecutionMode = "plan" | "build" | "ask" | "debug";
type RefinementMode = "off" | "on";

interface AgentBudget {
  maxIterations: number;          // 1..256
  maxInputTokens: number;         // 1..2_000_000
  maxOutputTokens: number;        // 1..2_000_000
  maxCostMicrounits?: number;     // integer >= 0；拒绝 -0
  wallTimeMs: number;             // 1_000..86_400_000
}

type TextOrResourceInput =
  | { kind: "text"; text: string }                                 // UTF-8 1..65536；无 NUL / unpaired surrogate
  | { kind: "resource"; ref: ExactRef<"result-resource"> };

type ModelResolutionRequest =
  | { kind: "exact"; modelRef: ExactRef<"model"> }
  | { kind: "purpose"; purpose: string };                          // UTF-8 1..64；`^[a-z0-9]+(?:[._-][a-z0-9]+)*$`

interface AgentPermissionProfileRequest {
  schemaVersion: 1;
  posture: "strict" | "auto" | "dangerous";
  ruleSetRefs: readonly ExactRef<"permission-rule-set">[];         // 0..64
}

interface MemoryRunPolicy {
  schemaVersion: 1;
  inject: boolean;
  scopes?: readonly ("owner" | "app" | "character" | "session")[]; // 出现则 1..4、无重复；canonical 按该枚举序
  writePolicy?: "none" | "session" | "character" | "app";
}

interface PreparedSkillIntent {
  schemaVersion: 1;
  kind: "skill";
  intentRef: ExactRef<"skill-intent">;
  implementationRef: ExactRef<"skill">;
  canonicalArgsHash: `sha256:${string}`;                           // 64 lowercase hex
  expiresAt: string;                                               // canonical UTC `YYYY-MM-DDTHH:mm:ss.sssZ`
}

interface AgentStartInput {
  schemaVersion: 1;
  sessionRef: ExactRef<"session">;
  idempotencyKey: string;                                          // 1..256；`^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`
  prompt: TextOrResourceInput;
  characterRef?: ExactRef<"character">;
  collaboratorCharacterRefs?: readonly ExactRef<"character">[];    // 0..8
  modelResolution?: ModelResolutionRequest;
  skillRefs?: readonly ExactRef<"skill">[];                        // 0..64
  skillIntents?: readonly PreparedSkillIntent[];                   // 0..64；本层只验 shape，hash/expiry/owner 归 CTR-004
  toolAllowlist?: readonly ExactRef<"tool">[];                     // 0..64
  toolDenylist?: readonly ExactRef<"tool">[];                      // 0..64
  mcpServerRefs?: readonly ExactRef<"mcp-server">[];               // 0..64
  memory?: MemoryRunPolicy;
  artifactRefs?: readonly ExactRef<"artifact">[];                  // 0..64
  contextSourceRefs?: readonly ExactRef<"context-source">[];       // 0..64
  mode?: AgentExecutionMode;                                       // 缺省保持 absent；不在 schema 层填 build
  refinement?: RefinementMode;                                     // 缺省保持 absent；不在 schema 层填 on
  permissionProfile?: AgentPermissionProfileRequest;
  budget?: AgentBudget;
}

interface AgentContinueInput {
  schemaVersion: 1;
  runRef: ExactRef<"agent-run">;
  sessionRef: ExactRef<"session">;
  expectedRunRevision: number;                                     // 1..2_147_483_647；拒绝 -0
  turnIdempotencyKey: string;                                      // 同 idempotencyKey grammar
  continuation:
    | { kind: "user-input"; prompt: TextOrResourceInput }
    | { kind: "committed-observations"; observationRefs: readonly ExactRef<"tool-observation">[] } // 1..64
    | { kind: "retry-boundary"; failedTurnRef: ExactRef<"agent-turn"> };
  overrides?: AgentContinueOverrides;
}

interface AgentContinueOverrides {
  modelResolution?: ModelResolutionRequest;
  mode?: AgentExecutionMode;
  modeTransitionReceiptRef?: ExactRef<"mode-transition-receipt">;
  skillRefs?: readonly ExactRef<"skill">[];
  toolAllowlist?: readonly ExactRef<"tool">[];
  toolDenylist?: readonly ExactRef<"tool">[];
  mcpServerRefs?: readonly ExactRef<"mcp-server">[];
  memory?: MemoryRunPolicy;
  contextSourceRefs?: readonly ExactRef<"context-source">[];
  budgetCeiling?: AgentBudget;                                     // schema 只验形状；≤ remaining 归 CTR-003
}

interface AgentResolutionService {
  resolveStart(input: AgentStartInput, signal?: AbortSignal): Promise<AgentResolutionReceipt>;
  resolveContinue(input: AgentContinueInput, signal?: AbortSignal): Promise<AgentTurnResolutionReceipt>;
  explain(ref: ExactRef<"agent-resolution-receipt">): Promise<ResolutionExplanation>;
}
```

`AgentContinueOverrides` 是完整 allowlist：不得改变 Character/collaborators、authorized root、permission profile 或增加 frozen Run ceiling 外的 capability。schema 层只拒绝未知键和非法值。`budgetCeiling` ≤ remaining、Skill/Tool/MCP/context ⊆ frozen set、model 必须被 ceiling allow 证明、`plan → build` 必须带 `modeTransitionReceiptRef`——这些语义归 CTR-ITEM-07-009 / ACT-ITEM-07-006，不在 CTR-001 或 CTR-003 发射。009 对 ITEM-09 只要求该 ref 的 **own-key 存在性**与 `ExactRef<"mode-transition-receipt">`；未消费 / 匹配 plan/policy 仍归 ITEM-09/08，本条不读其 Store。

### 1.1 CTR-ITEM-07-001 closed Start/Continue values

WO-ITEM-07-001 实现本条。canonical command 是 public-shaped Start/Continue 的 detached/deep-frozen copy：optional 字段缺省则 absent；`inputFingerprint` 不是 command 字段。ref list 按 §1.1.3 拒绝后再按 `kind`、`id` code-unit、`revision` 数值升序。`mode`/`refinement` 缺省不填默认值，以便 fingerprint 区分 omit 与显式 `build`/`on`。

Runtime context 不进入 command 或 fingerprint：`{schemaVersion:1, owner: OwnerScope, hostLimits?}`。`hostLimits.maxListLength` 默认 64 且不得大于 64；`collaboratorCharacterRefs` 有效 ceiling 为 `min(8, maxListLength)`。

#### 1.1.1 唯一 result 类型

`inputFingerprint` 是 valid result 的 sibling，不在 `value` 内。invalid 物理上没有 `value` / `inputFingerprint`。valid 的 `value` 不得含 `inputFingerprint`、`owner` 或禁止键。

```ts
type CanonicalAgentStartCommandV1 = Readonly<AgentStartInput>;
type CanonicalAgentContinueCommandV1 = Readonly<AgentContinueInput>;

type AgentStartInputErrorCode =
  | "AGENT_INPUT_INVALID"
  | "OWNER_MISMATCH"
  | "BUDGET_INVALID"
  | "LIST_LIMIT_EXCEEDED"
  | "SESSION_REF_STALE"
  | "RUN_REF_STALE";

type AgentStartInputReasonCode =
  | "forbidden_owner_key"
  | "forbidden_snapshot_key"
  | "unknown_key"
  | "missing_field"
  | "invalid_shape"
  | "invalid_value"
  | "invalid_ref"
  | "duplicate_ref"
  | "list_limit_exceeded"
  | "budget_out_of_range"
  | "budget_host_exceeded"
  | "expires_at_invalid"
  | "canonical_encode_failed"
  | "context_invalid"
  | "session_ref_stale"
  | "run_ref_stale";

type AgentStartInputSafeContext = Readonly<{
  field: string;                 // RFC 6901 on virtual root {input, context}; starts with /input or /context
  reasonCode: AgentStartInputReasonCode;
  limit?: number;                // only list_limit_exceeded | budget_out_of_range | budget_host_exceeded
  refKind?: string;              // only duplicate_ref
  refId?: string;                // only duplicate_ref
  refRevision?: number;          // only duplicate_ref
}>;

type AgentStartInputError = Readonly<{
  name: "AgentStartInputError";
  code: AgentStartInputErrorCode;
  category: "validation";
  retryable: false;
  recovery: "none";
  safeContext: AgentStartInputSafeContext;
}>;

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

#### 1.1.2 唯一 error factory

`createAgentStartInputError(input: unknown): AgentStartInputError`。返回 **recursively frozen POJO，不是 `Error` 实例**：无 `stack`、`instanceof Error === false`、不 throw。非法 factory 输入仍返回 `code:"AGENT_INPUT_INVALID"`、`reasonCode:"invalid_shape"`、`field:"/input"`。

factory 输入 own enumerable data keys 只允许 `code`、`field`、`reasonCode`，以及可选 `limit`、`refKind`、`refId`、`refRevision`。`field` UTF-8 1..256 且必须匹配 `^/(input|context)(/[^/]+)*$`。

code 与 reasonCode 闭集配对：

| code | 允许的 reasonCode |
|---|---|
| `OWNER_MISMATCH` | `forbidden_owner_key` |
| `LIST_LIMIT_EXCEEDED` | `list_limit_exceeded` |
| `BUDGET_INVALID` | `budget_out_of_range`、`budget_host_exceeded` |
| `SESSION_REF_STALE` | `session_ref_stale` |
| `RUN_REF_STALE` | `run_ref_stale` |
| `AGENT_INPUT_INVALID` | `forbidden_snapshot_key`、`unknown_key`、`missing_field`、`invalid_shape`、`invalid_value`、`invalid_ref`、`duplicate_ref`、`expires_at_invalid`、`canonical_encode_failed`、`context_invalid` |

`SESSION_REF_STALE` / `RUN_REF_STALE` 只登记；ACT-001 canonicalize 不得发射。

逐类拒绝的 payload：

| 拒绝 | code | reasonCode | field | 其余 |
|---|---|---|---|---|
| input 任意层 own key 属于 owner 禁止集 | `OWNER_MISMATCH` | `forbidden_owner_key` | 该键指针 | 无 limit、无 ref* |
| input 任意层 own key 属于 snapshot/hash/composition 禁止集 | `AGENT_INPUT_INVALID` | `forbidden_snapshot_key` | 该键指针 | 无 limit、无 ref* |
| 未知键 | `AGENT_INPUT_INVALID` | `unknown_key` | 该键指针 | 无 limit、无 ref* |
| 缺必填（非 budget 维） | `AGENT_INPUT_INVALID` | `missing_field` | 缺失名指针 | 无 limit、无 ref* |
| 非 plain / symbol / inherited / accessor / class / null-prototype / sparse / Proxy / 显式 `undefined` 节点 | `AGENT_INPUT_INVALID` | `invalid_shape` | 该节点指针 | 无 limit、无 ref* |
| 非 budget 的类型、枚举、pattern、NUL、unpaired surrogate | `AGENT_INPUT_INVALID` | `invalid_value` | 该字段指针 | 无 limit、无 ref* |
| 非 budget 的 UTF-8 长度 / 整数区间 / 数组下限 | `AGENT_INPUT_INVALID` | `invalid_value` | 该字段指针 | **必填** `limit`=被触犯的下界或上界；无 ref* |
| `validateExactRef` 失败（已过禁止键扫描与缺键） | `AGENT_INPUT_INVALID` | `invalid_ref` | 该 ref **对象**指针 | 无 limit；不回填半解析 id；不泄漏 Admin cause |
| 同一 list 内 exact `(kind,id,revision)` 重复 | `AGENT_INPUT_INVALID` | `duplicate_ref` | 第二处指针 | **必填** `refKind`/`refId`/`refRevision`；无 limit |
| list `length >` 有效 ceiling | `LIST_LIMIT_EXCEEDED` | `list_limit_exceeded` | 该 list 指针 | **必填** `limit`=ceiling；无 ref* |
| input/`overrides.budgetCeiling` 缺维 / `-0` / 非整数 / 越界 | `BUDGET_INVALID` | `budget_out_of_range` | 维指针 | **必填** `limit`=该维被触犯的 Contract 界；无 ref* |
| 同名维 `input > host` 或 `budgetCeiling > host` | `BUDGET_INVALID` | `budget_host_exceeded` | 维指针 | **必填** `limit`=host 值；无 ref* |
| `expiresAt` 非 canonical UTC | `AGENT_INPUT_INVALID` | `expires_at_invalid` | 该字段指针 | 无 limit、无 ref* |
| `encodeCanonicalJsonValueV1` 失败 | `AGENT_INPUT_INVALID` | `canonical_encode_failed` | `/input` | 无 limit、无 ref* |
| `context` / `owner` / `hostLimits` / `hostLimits.budget` 任意失败 | `AGENT_INPUT_INVALID` | `context_invalid` | §1.1.3.1 指针 | `limit` 仅当触犯数字/长度界时必填；无 ref* |

RFC 6901 指针：虚拟根是 `{input, context}`。token=`own key` 或十进制数组下标（无前导零）；`~` → `~0`，`/` → `~1`。比较 own key 用 JS 字符串 `<`（UTF-16 code-unit），禁止 `localeCompare`。

factory 合法输入闭包（canonicalize 必须按此构造；缺/多余 optional 视为非法 factory 输入，回退 `invalid_shape` `/input`）：

| reasonCode | `limit` | `refKind`+`refId`+`refRevision` |
|---|---|---|
| `list_limit_exceeded` | 必填；safe integer `≥ 1` | 禁止出现 |
| `budget_out_of_range` | 必填；finite integer，允许 `0`，禁止 `-0` | 禁止出现 |
| `budget_host_exceeded` | 必填；host 维的原值 | 禁止出现 |
| `duplicate_ref` | 禁止出现 | 三项都必填；`refKind`/`refId` 过 ExactRef grammar，`refRevision` 为 `1..2147483647` 整数 |
| `invalid_value` | 可选：缺省合法；若出现必须是 finite integer 且非 `-0`。canonicalize 只在长度/整数/数组下限失败时带上 | 禁止出现 |
| `context_invalid` | 可选：缺省合法；若出现必须是 finite integer 且非 `-0`。canonicalize 只在长度/整数/budget 维界失败时带上 | 禁止出现 |
| 其余 reasonCode | 禁止出现 | 禁止出现 |

`limit` 选界：对数字维/长度，若 `typeof` 非 number、非 finite、`Object.is(-0)`、非 `Number.isInteger`、或 `< min` → `limit=min`；若 finite number `> max` → `limit=max`。字符串用 `TextEncoder` UTF-8 字节数，不用 `string.length`。

#### 1.1.3 控制顺序（单一 first-error）

全程单一 first-error：第一个命中的行立即返回，不再访问后续字段或 list item。getter 读取 0 次；只用 `Reflect.ownKeys` / `getOwnPropertyDescriptor`。

**A. 节点 shape（任何将要解码的 object/array，先于键扫描）**

ordinary object：`typeof==="object"` 且非 `null`，`Object.getPrototypeOf===Object.prototype`，own keys 全是可枚举 string data descriptor（有 `value`、无 get/set）。否则：input 树 → `invalid_shape` 该节点指针；context 树 → `context_invalid` 该节点指针。显式 `undefined`、symbol、inherited、accessor、class、null-prototype、抛错/不可完成 closed-read 的 Proxy 都算 shape 失败。完全透明 Proxy 按可观察 plain target 验证。

dense `Array.prototype` array：`Array.isArray` 且 prototype 为 `Array.prototype`，`length` 为 nonnegative safe integer data，own keys 恰好 `0..length-1` 加 `"length"`，每个 index 都是可枚举 data。否则 `invalid_shape`（context 树则 `context_invalid`）指向该 list。

**B. input object 键类扫描（context 树跳过本步，见 §1.1.3.1）**

对已通过 shape 的 input ordinary object，收集 own enumerable string data keys，按类再按 UTF-16 升序取第一项：

1. 与 §1.1.7 owner 禁止集相交 → `OWNER_MISMATCH` / `forbidden_owner_key` / `指针/键`
2. 与 §1.1.7 snapshot 禁止集相交 → `forbidden_snapshot_key` / `指针/键`
3. 非联合：键 − 本节点 allowlist → `unknown_key` / `指针/键`
4. 联合：见 §1.1.3.3（先 `kind`，再按变体 allowlist 报 unknown）
5. 缺必填：按该节点 **声明字段序** 找第一个不在 own keys 中的 required 名。普通节点 → `missing_field`。`AgentBudget` / `overrides.budgetCeiling` → `budget_out_of_range` 且 `limit`=该维下界。然后才读值。

**C. 列表**

有效 ceiling=`min(typeMax, maxListLength)`。`maxListLength`：context 无 `hostLimits` 或未出现该键时为 `64`；出现则用已通过 §1.1.3.1 的值。

1. 非 dense array → shape 失败，停。
2. `length > ceiling` → `LIST_LIMIT_EXCEEDED` / 该 list 指针 / `limit=ceiling`，**不访问任何 item**。
3. `length < minItems` → `invalid_value` / 该 list 指针 / `limit=minItems`。
4. 按 index `0..length-1` 解码 item。
5. 全部 item 接受后再查 duplicate，再排序写入 command。

ExactRef list 的 duplicate 键是 `(kind,id,revision)`；field=第二处 **item 指针**；`ref*`=该 triple。`skillIntents` 的 duplicate 键是其 `intentRef` triple；field=`/input/skillIntents/j`（第二处 intent 对象）。`scopes` 重复字符串 → `invalid_value` / 第二处 index，无 `ref*`。跨 list 不查 duplicate。

排序（仅 valid 路径）：ExactRef list 与 `ruleSetRefs` 按 `kind` code-unit、`id` code-unit、`revision` 数值升序。`skillIntents` 按 `intentRef` 同一 tuple。`scopes` 按枚举序 `owner,app,character,session`。禁止 `localeCompare`。

**D. ExactRef**

allowlist=`kind,id,revision`，三项都必填。禁止键/未知键/缺键按 B。三项都在后才调用 `validateExactRef(value, expectedKind)`；throw → `invalid_ref` 指向该 ref **对象**（不是 `/kind`），不泄漏 cause。对象已被访问且带 owner 禁止键 → 赢家永远是 `OWNER_MISMATCH`，到不了 `invalid_ref` 或 duplicate。该 ref 在已 overflow 的 list 内 → 赢家是 `LIST_LIMIT_EXCEEDED`。

**E. 根序**

先完整解码 `context`（§1.1.3.1）。再解码 input 根。Start 声明序=`schemaVersion,sessionRef,idempotencyKey,prompt,characterRef,collaboratorCharacterRefs,modelResolution,skillRefs,skillIntents,toolAllowlist,toolDenylist,mcpServerRefs,memory,artifactRefs,contextSourceRefs,mode,refinement,permissionProfile,budget`。Continue 声明序=`schemaVersion,runRef,sessionRef,expectedRunRevision,turnIdempotencyKey,continuation,overrides`。Start required=`schemaVersion,sessionRef,idempotencyKey,prompt`。Continue required=`schemaVersion,runRef,sessionRef,expectedRunRevision,turnIdempotencyKey,continuation`。optional 缺省保持 absent；`overrides:{}` 原样保留为空对象。

##### 1.1.3.1 context / owner / hostLimits / hostLimits.budget

context 不适用 §1.1.7 input 禁止集。`context.owner` 合法。context 树上**任何**失败都是 `AGENT_INPUT_INVALID` / `context_invalid`，不得改成 `OWNER_MISMATCH` / `BUDGET_INVALID` / `LIST_LIMIT_EXCEEDED`。

固定访问序（命中即停）：

| 步 | 检查 | 失败 field | `limit` |
|---:|---|---|---|
| 1 | `context` 为 ordinary object | `/context` | 无 |
| 2 | own keys ⊆ `{schemaVersion,owner,hostLimits}`；多个 extra 取 UTF-16 最小 | `/context/<key>` | 无 |
| 3 | 缺 `schemaVersion` | `/context/schemaVersion` | 无 |
| 4 | 缺 `owner` | `/context/owner` | 无 |
| 5 | `schemaVersion===1`（整数、非 `-0`） | `/context/schemaVersion` | 无 |
| 6 | `owner` 为 ordinary object | `/context/owner` | 无 |
| 7 | `owner` own keys ⊆ `{appId,ownerSubjectId}`；extra 取 UTF-16 最小 | `/context/owner/<key>` | 无 |
| 8 | 缺 `appId` | `/context/owner/appId` | 无 |
| 9 | 缺 `ownerSubjectId` | `/context/owner/ownerSubjectId` | 无 |
| 10 | `appId`：string；无 NUL/unpaired surrogate；UTF-8 `1..128`；`^[a-z0-9]+(?:[._:-][a-z0-9]+)*$`。不调用 `deriveOwnerNamespaceDigest` | `/context/owner/appId` | 仅长度越界：`1` 或 `128` |
| 11 | `ownerSubjectId`：string；无 NUL/unpaired surrogate；UTF-8 `1..256`；`^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$` | `/context/owner/ownerSubjectId` | 仅长度越界：`1` 或 `256` |
| 12 | `hostLimits` absent → 有效 `maxListLength=64`，无 host budget，context 结束 | | |
| 13 | `hostLimits` 为 ordinary object | `/context/hostLimits` | 无 |
| 14 | own keys ⊆ `{schemaVersion,maxListLength,budget}`；extra 取 UTF-16 最小 | `/context/hostLimits/<key>` | 无 |
| 15 | 缺 `schemaVersion` | `/context/hostLimits/schemaVersion` | 无 |
| 16 | `hostLimits.schemaVersion===1` | `/context/hostLimits/schemaVersion` | 无 |
| 17 | `maxListLength` absent → 有效值 `64` | | |
| 18 | `maxListLength` present：整数 `1..64`，拒 `-0`/非整数 | `/context/hostLimits/maxListLength` | 必填：`<1`/`-0`/非整数 → `1`；`>64` → `64` |
| 19 | `budget` absent → 无 host budget，context 结束 | | |
| 20 | `hostLimits.budget` 为 ordinary object | `/context/hostLimits/budget` | 无 |
| 21 | own keys ⊆ budget allowlist；extra 取 UTF-16 最小 | `/context/hostLimits/budget/<key>` | 无 |
| 22 | 缺必填维，声明序 `maxIterations,maxInputTokens,maxOutputTokens,wallTimeMs` | `/context/hostLimits/budget/<dim>` | 该维下界 |
| 23 | 按声明序校验每个 **present** 维（含 optional `maxCostMicrounits`） | `/context/hostLimits/budget/<dim>` | 被触犯的 Contract 界 |

步 23 的区间与 input budget 相同。非法 host budget **不是** `BUDGET_INVALID`。

##### 1.1.3.2 嵌套声明序

每个嵌套 object 都走 A→B→值。值按本表声明序，只访问 present 的 optional。

| 节点 | 指针根 | 声明序 | required | optional |
|---|---|---|---|---|
| `context` | `/context` | `schemaVersion,owner,hostLimits` | `schemaVersion,owner` | `hostLimits` |
| `OwnerScope` | `/context/owner` | `appId,ownerSubjectId` | 全部 | 无 |
| `hostLimits` | `/context/hostLimits` | `schemaVersion,maxListLength,budget` | `schemaVersion` | `maxListLength,budget` |
| `AgentBudget`（input 或 host 或 `budgetCeiling`） | `/input/budget` 或 `/context/hostLimits/budget` 或 `/input/overrides/budgetCeiling` | `maxIterations,maxInputTokens,maxOutputTokens,maxCostMicrounits,wallTimeMs` | `maxIterations,maxInputTokens,maxOutputTokens,wallTimeMs` | `maxCostMicrounits` |
| `MemoryRunPolicy` | `/input/memory` 或 `/input/overrides/memory` | `schemaVersion,inject,scopes,writePolicy` | `schemaVersion,inject` | `scopes,writePolicy` |
| `AgentPermissionProfileRequest` | `/input/permissionProfile` | `schemaVersion,posture,ruleSetRefs` | 全部 | 无 |
| `PreparedSkillIntent` | `/input/skillIntents/i` | `schemaVersion,kind,intentRef,implementationRef,canonicalArgsHash,expiresAt` | 全部 | 无 |
| `AgentContinueOverrides` | `/input/overrides` | `modelResolution,mode,modeTransitionReceiptRef,skillRefs,toolAllowlist,toolDenylist,mcpServerRefs,memory,contextSourceRefs,budgetCeiling` | 无 | 全部 |

嵌套值规则（input 树；失败码按 §1.1.2）：

| 字段 | 规则 |
|---|---|
| `schemaVersion` | 精确整数 `1`，非 `-0` → 否则 `invalid_value`，无 limit |
| `inject` | 精确 `true` 或 `false` |
| `writePolicy` | `"none"\|"session"\|"character"\|"app"` |
| `posture` | `"strict"\|"auto"\|"dangerous"` |
| `mode` | `"plan"\|"build"\|"ask"\|"debug"` |
| `refinement` | `"off"\|"on"` |
| `PreparedSkillIntent.kind` | 精确 `"skill"`（单变体字面量，不是联合） |
| `canonicalArgsHash` | string 且 `^sha256:[0-9a-f]{64}$` |
| `expiresAt` | §1.1.6 |
| `idempotencyKey` / `turnIdempotencyKey` | string；无 NUL/unpaired surrogate；UTF-8 `1..256`；`^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$` |
| `expectedRunRevision` | 整数 `1..2147483647`，拒 `-0` |
| budget 维 | §1.1.4 |

字符串字段内部序：类型 → NUL 或 unpaired surrogate（无 limit）→ UTF-8 字节长度（有 limit）→ pattern（无 limit）。

列表登记：

| list | typeMax | minItems | item | expectedKind / 元素 |
|---|---:|---:|---|---|
| `collaboratorCharacterRefs` | 8 | 0 | ExactRef | `character` |
| `skillRefs`、`overrides.skillRefs` | 64 | 0 | ExactRef | `skill` |
| `skillIntents` | 64 | 0 | `PreparedSkillIntent` | `intentRef=skill-intent`，`implementationRef=skill` |
| `toolAllowlist` / `toolDenylist` 及 overrides 同名 | 64 | 0 | ExactRef | `tool` |
| `mcpServerRefs` 及 overrides | 64 | 0 | ExactRef | `mcp-server` |
| `artifactRefs` | 64 | 0 | ExactRef | `artifact` |
| `contextSourceRefs` 及 overrides | 64 | 0 | ExactRef | `context-source` |
| `permissionProfile.ruleSetRefs` | 64 | 0 | ExactRef | `permission-rule-set` |
| `continuation.observationRefs` | 64 | 1 | ExactRef | `tool-observation` |
| `memory.scopes` | 4 | 1 | 精确 `"owner"\|"app"\|"character"\|"session"` | 非 ref |

其余单 ref：`sessionRef→session`，`runRef→agent-run`，`characterRef→character`，`modeTransitionReceiptRef→mode-transition-receipt`，`failedTurnRef→agent-turn`，resource `prompt.ref→result-resource`，`modelRef→model`。

##### 1.1.3.3 可辨识联合

适用于 `prompt`（Start 必填）、`modelResolution`、`continuation`，以及它们在 overrides / `continuation.prompt` 上的嵌套副本。算法（在 A shape 与 B owner/snapshot 扫描之后）：

1. own key `kind` 缺失 → `missing_field` / `指针/kind`。此时不报变体未知键，也不报变体缺字段。
2. `kind` 存在但不是该联合闭集中的 string 字面量 → `invalid_value` / `指针/kind`，无 limit。此时不报变体未知键/缺字段。
3. `kind` 已是已知变体后：own keys − 该变体 allowlist，UTF-16 最小 → `unknown_key` / `指针/键`。另一变体的合法键在本变体里也是 unknown。
4. 再按该变体声明序报缺失的变体必填字段。
5. 再按该变体声明序校验值。

| 联合 | 指针例 | `kind` | allowlist / 声明序 | 变体必填（除 `kind`） |
|---|---|---|---|---|
| `TextOrResourceInput` | `/input/prompt` 或 `/input/continuation/prompt` | `text` | `kind,text` | `text` |
| | | `resource` | `kind,ref` | `ref`（ExactRef `result-resource`） |
| `ModelResolutionRequest` | `/input/modelResolution` 或 `/input/overrides/modelResolution` | `exact` | `kind,modelRef` | `modelRef`（ExactRef `model`） |
| | | `purpose` | `kind,purpose` | `purpose`：UTF-8 `1..64`；`^[a-z0-9]+(?:[._-][a-z0-9]+)*$` |
| `continuation` | `/input/continuation` | `user-input` | `kind,prompt` | `prompt`（再走 `TextOrResourceInput`） |
| | | `committed-observations` | `kind,observationRefs` | `observationRefs` |
| | | `retry-boundary` | `kind,failedTurnRef` | `failedTurnRef` |

`text`：UTF-8 `1..65536`；禁止 NUL 与 unpaired surrogate。`{text:"x"}` 缺 `kind` → `/input/prompt/kind`。`{kind:"image",text:"x"}` → `/input/prompt/kind`。`{kind:"text",text:"x",ref:{...}}` → `/input/prompt/ref`（`unknown_key`）。`{kind:"user-input"}` → `/input/continuation/prompt`。

#### 1.1.4 `hostLimits.budget` 求交

`hostLimits.budget` 只是校验天花板，**不得 `min()` 写入 command，不得进入 fingerprint**。Continue 的 `overrides.budgetCeiling` 使用**同一**求交算法；失败 field 在 `/input/overrides/budgetCeiling/<dim>`。

- `input.budget` / `budgetCeiling` absent：command 对应键 absent；host budget 存在也不填充、不因此 `BUDGET_INVALID`。
- present：先按声明序走 object 扫描；**缺必填维**就是 `budget_out_of_range` + 该维下界，不是 `missing_field`。再按声明序校验每个 present 维（含 `maxCostMicrounits`）。
- 整份 input/`budgetCeiling` Contract 合法之后，才按同一声明序比较**同时出现**的维；`input > host` → `budget_host_exceeded`，`limit`=host 值。先 Contract 后 host：`257` 对 host `8` 的赢家是 `budget_out_of_range` `limit:256`。
- `maxCostMicrounits` 单边：只 input/`budgetCeiling` 有 → 只验 `0..Number.MAX_SAFE_INTEGER`（拒 `-0`），command 保留该键；只 host 有 → 不比较，command 不加该键；两边都有且 input 更大 → `budget_host_exceeded`。
- 非法 `hostLimits.budget` 在 §1.1.3.1 已以 `context_invalid` 失败，到不了 input budget。

Contract 区间：`maxIterations` 1..256；`maxInputTokens` / `maxOutputTokens` 1..2_000_000；`wallTimeMs` 1_000..86_400_000；`maxCostMicrounits` 若出现则整数 `0..Number.MAX_SAFE_INTEGER`。`-0` 的 `limit` 是该维下界（cost 为 `0`，其余为各自 min）。

#### 1.1.5 encode / fingerprint

必须调用 `encodeCanonicalJsonValueV1({schemaVersion:1, value: command, limits})`。`limits` 固定 `{maxDepth:8,maxNodes:4096,maxObjectProperties:32,maxArrayItems:64,maxStringUtf8Bytes:65536,maxCanonicalBytes:262144}`。禁止把 command 当 wrapper 直接传入。编码失败 → `canonical_encode_failed`。

```text
startFingerprint     = sha256Digest(UTF8("prologue-agent-start-input-v1\0") || encoded.bytes)
continueFingerprint  = sha256Digest(UTF8("prologue-agent-continue-input-v1\0") || encoded.bytes)
```

#### 1.1.6 `expiresAt`

禁止 `new Date(raw).toISOString()`。只接受 string 且整串匹配 `^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$`；再 `Date.parse`；仅当 `Number.isFinite(ms)` 时才比较 `new Date(ms).toISOString() === value`。否则 `expires_at_invalid`。是否过期、hash 是否匹配 store 归 CTR-004。

#### 1.1.7 禁止集

禁止出现在 Start/Continue/overrides 任意层 own key 上（不适用于 `context.owner`）：

| 键 | 稳定错误 |
|---|---|
| `appId`、`ownerSubjectId`、`owner`、`ownerScope`、`principalId`、`subjectId` | `OWNER_MISMATCH` |
| `permissionSnapshotRef`、`executionPermissionSnapshotRef`、`currentSnapshotRef`、`candidateSnapshotRef`、`parentSnapshotRef`、`compositionRef`、`resolutionReceiptRef`、`permissionSnapshotHash`、`executionPermissionSnapshotHash`、`effectivePermissionHash` | `AGENT_INPUT_INVALID` |

`AgentPermissionProfileRequest` 与 ITEM-12 `PermissionProfileRequest` 结构相同，但是 Start/Continue 的 ITEM-07 copy：WO-001 不得 import `policy/domain`，也不得调用 profile resolver / 宣布 current profile。

`SESSION_REF_STALE` / `RUN_REF_STALE` 属于本 Item 唯一 error vocabulary，CTR-001 factory 必须登记，但 ACT-001 不得查 Session/Run store，也不得发射这两码。

### 1.2 CTR-ITEM-07-002 resolver ports + default executor

WO-ITEM-07-002 实现本条。输入是 **已经** CTR-001 canonicalize 的 Start command 加 Runtime `OwnerScope`；不再 decode public payload，不重算 `inputFingerprint`，不创建 Run/receipt。三个 Port 只做 source selection / 模块装配探测。Character 未传或模块关闭时 executor 只能是 `{kind:"default"}`，禁止 synthetic Character ref。

`AgentResolutionService.resolveStart` 与 receipt freeze 仍由 ACT-004 拥有；merge 由 CTR-ITEM-07-003 / ACT-003 冻结。本条 factory 不登记、也不发射 `RESOLUTION_AMBIGUOUS`、`POLICY_ESCALATION_DENIED`。

#### 1.2.1 唯一 result / factory / ports

```ts
type AgentStartRequestedModuleId =
  | "artifact"
  | "character"
  | "mcp"
  | "memory"
  | "permissions"
  | "skill"
  | "tool";

type AgentExecutorSelectionV1 =
  | Readonly<{ kind: "default" }>
  | Readonly<{ kind: "character"; ref: ExactRef<"character"> }>;

type AgentPolicySourceV1 =
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "selected"; permissionProfile: AgentPermissionProfileRequest }>;

type AgentResolverErrorCode =
  | "AGENT_INPUT_INVALID"
  | "CAPABILITY_UNAVAILABLE"
  | "REF_STALE"
  | "RESOLUTION_TIMEOUT";

type AgentResolverReasonCode =
  | "unknown_key"
  | "missing_field"
  | "invalid_shape"
  | "invalid_value"
  | "capability_unavailable"
  | "ref_not_found"
  | "ref_stale"
  | "ref_disabled"
  | "timeout"
  | "cancelled";

type AgentResolverSafeContext = Readonly<{
  field: string;                 // RFC 6901 on virtual root {input, ports}; starts with /input or /ports
  reasonCode: AgentResolverReasonCode;
  capability?: AgentStartRequestedModuleId; // only capability_unavailable
  limit?: number;                // only owner UTF-8 length invalid_value
  refKind?: string;              // only REF_STALE reasons
  refId?: string;
  refRevision?: number;
}>;

type AgentResolverError = Readonly<{
  name: "AgentResolverError";
  code: AgentResolverErrorCode;
  category: "validation" | "unavailable" | "conflict" | "timeout";
  retryable: false;
  recovery: "none";
  safeContext: AgentResolverSafeContext;
}>;

type AgentDefaultExecutorResolutionV1 =
  | Readonly<{
      status: "resolved";
      executor: AgentExecutorSelectionV1;
      requestedModules: readonly AgentStartRequestedModuleId[];
      policySource: AgentPolicySourceV1;
    }>
  | Readonly<{
      status: "rejected";
      error: AgentResolverError;
    }>;

interface CapabilityResolverPort {
  resolveAssembly(input: Readonly<{
    schemaVersion: 1;
    owner: OwnerScope;
    requested: readonly AgentStartRequestedModuleId[];
    signal?: AbortSignal;
  }>): Promise<
    | Readonly<{
        status: "ready";
        availability: readonly Readonly<{
          module: AgentStartRequestedModuleId;
          state: "assembled" | "unavailable";
        }>[];
      }>
    | Readonly<{ status: "timeout" }>
    | Readonly<{ status: "cancelled" }>
  >;
}

interface CharacterResolverPort {
  resolveSource(input: Readonly<{
    schemaVersion: 1;
    owner: OwnerScope;
    characterRef: ExactRef<"character">;
    signal?: AbortSignal;
  }>): Promise<
    | Readonly<{ status: "selected"; ref: ExactRef<"character"> }>
    | Readonly<{
        status: "stale";
        ref: ExactRef<"character">;
        reasonCode: "ref_not_found" | "ref_stale" | "ref_disabled";
      }>
    | Readonly<{ status: "timeout" }>
    | Readonly<{ status: "cancelled" }>
  >;
}

interface PolicyResolverPort {
  resolveSource(input: Readonly<{
    schemaVersion: 1;
    owner: OwnerScope;
    permissionProfile: AgentPermissionProfileRequest;
    signal?: AbortSignal;
  }>): Promise<
    | Readonly<{ status: "selected"; permissionProfile: AgentPermissionProfileRequest }>
    | Readonly<{ status: "timeout" }>
    | Readonly<{ status: "cancelled" }>
  >;
}

interface AgentResolverPortsV1 {
  readonly capability: CapabilityResolverPort;
  readonly character: CharacterResolverPort;
  readonly policy: PolicyResolverPort;
}

function createAgentResolverError(input: unknown): AgentResolverError;
function resolveDefaultExecutorV1(
  input: unknown,
  ports: unknown,
): Promise<AgentDefaultExecutorResolutionV1>;
```

`createAgentResolverError` 返回 **recursively frozen POJO，不是 `Error` 实例**：无 `stack`、`instanceof Error === false`、不 throw。非法 factory 输入仍返回 `code:"AGENT_INPUT_INVALID"`、`reasonCode:"invalid_shape"`、`field:"/input"`。

factory 输入 own enumerable data keys 只允许 `code`、`field`、`reasonCode`，以及可选 `capability`、`limit`、`refKind`、`refId`、`refRevision`。`field` UTF-8 1..256 且必须匹配 `^/(input|ports)(/[^/]+)*$`。

code 与 reasonCode 闭集配对：

| code | category | 允许的 reasonCode |
|---|---|---|
| `AGENT_INPUT_INVALID` | `validation` | `unknown_key`、`missing_field`、`invalid_shape`、`invalid_value` |
| `CAPABILITY_UNAVAILABLE` | `unavailable` | `capability_unavailable` |
| `REF_STALE` | `conflict` | `ref_not_found`、`ref_stale`、`ref_disabled` |
| `RESOLUTION_TIMEOUT` | `timeout` | `timeout`、`cancelled` |

逐类拒绝的 payload：

| 拒绝 | code | reasonCode | field | 其余 |
|---|---|---|---|---|
| envelope 未知键 | `AGENT_INPUT_INVALID` | `unknown_key` | `/input/<key>` | 无 capability、无 ref* |
| envelope 缺 `schemaVersion`/`command`/`owner` | `AGENT_INPUT_INVALID` | `missing_field` | `/input/<name>` | 无 capability、无 ref* |
| envelope/owner/command/ports/signal 非约定 shape | `AGENT_INPUT_INVALID` | `invalid_shape` | 该节点指针 | 无 capability、无 ref* |
| `schemaVersion` 非精确整数 `1` | `AGENT_INPUT_INVALID` | `invalid_value` | `/input/schemaVersion` | 无 capability、无 ref* |
| owner 字符串非法（非长度界） | `AGENT_INPUT_INVALID` | `invalid_value` | `/input/owner/<key>` | 无 capability、无 ref* |
| owner 字符串 UTF-8 长度越界 | `AGENT_INPUT_INVALID` | `invalid_value` | `/input/owner/<key>` | **必填** `limit`=1 或 128/256；无 capability、无 ref* |
| 请求模块未装配 | `CAPABILITY_UNAVAILABLE` | `capability_unavailable` | `/ports/capability/availability/<module>` | **必填** `capability`；无 ref* |
| Character port stale | `REF_STALE` | port 的 `reasonCode` | `/ports/character` | **必填** command `characterRef` 的 ref*；无 capability |
| 预中止 | `RESOLUTION_TIMEOUT` | `timeout` 当 `signal.reason==="timeout"`，否则 `cancelled` | `/input/signal` | 无 capability、无 ref* |
| port 返回 timeout/cancelled | `RESOLUTION_TIMEOUT` | 与 port `status` 相同 | `/ports/<name>` | 无 capability、无 ref* |

factory 合法输入闭包（resolver 必须按此构造；缺/多余 optional 视为非法 factory 输入，回退 `invalid_shape` `/input`）：

| reasonCode | `capability` | `refKind`+`refId`+`refRevision` | `limit` |
|---|---|---|---|
| `capability_unavailable` | 必填；闭集七模块之一 | 禁止出现 | 禁止出现 |
| `ref_not_found` / `ref_stale` / `ref_disabled` | 禁止出现 | 三项都必填；`refKind`/`refId` 过 ExactRef grammar，`refRevision` 为 `1..2147483647` 整数 | 禁止出现 |
| `invalid_value` | 禁止出现 | 禁止出现 | 可选：仅 owner 长度越界时必填 finite integer 且非 `-0` |
| 其余 reasonCode | 禁止出现 | 禁止出现 | 禁止出现 |

`kind:"default"` 与 `kind:"absent"` **禁止**携带 `ref` / `permissionProfile` 键。resolved 不得含 `error`；rejected 不得含 `executor` / `requestedModules` / `policySource`。

#### 1.2.2 requested modules

闭集与 first-error / `requestedModules` 排序固定为：

```text
artifact, character, mcp, memory, permissions, skill, tool
```

该序是本条自有闭包，与当前 ITEM-01 `MODULE_ORDER` 子集一致，但不 value-import composition。改名或改序须 Contract review。`context-source` / `model` / `hooks` 不在本条探测。

字段 **存在且至少一项** 才请求对应模块（空数组不请求）：

| 条件 | 模块 |
|---|---|
| `characterRef` 存在，或 `collaboratorCharacterRefs.length > 0` | `character` |
| `skillRefs.length > 0` 或 `skillIntents.length > 0` | `skill` |
| `toolAllowlist.length > 0` 或 `toolDenylist.length > 0` | `tool` |
| `mcpServerRefs.length > 0` | `mcp` |
| `memory` 键存在 | `memory` |
| `artifactRefs.length > 0` | `artifact` |
| `permissionProfile` 键存在 | `permissions` |

`mode` / `refinement` / `modelResolution` / `budget` / `contextSourceRefs` / `prompt` 不派生模块。`collaboratorCharacterRefs` 只派生 `character`，不调用 Character port，也不把任一 collaborator 写成 executor。

#### 1.2.3 控制顺序

虚拟根是 `{input, ports}`。指针规则同 §1.1.2（token=`own key` 或十进制下标；`~`/`/` 转义；UTF-16 比较）。先校验第二参 `ports`（注入边界），再校验第一参 envelope；与 CTR-001「先 context 后 input」同构。

**A. ports 对象**

`ports` 为 ordinary object，own keys **恰好** `capability,character,policy`（缺一 `missing_field` `/ports/<name>`；extra 取 UTF-16 最小 `unknown_key`）。每个值必须是带对应方法名的 non-null object，且该方法 `typeof==="function"`；否则 `invalid_shape` `/ports/<name>`。非法时三 port 调用=0。

**B. envelope**

`input` 为 ordinary object。own keys ⊆ `{schemaVersion,command,owner,signal}`；多个 extra 取 UTF-16 最小 → `unknown_key`。声明序与 required：`schemaVersion,command,owner`；`signal` optional。`schemaVersion===1`（整数、非 `-0`）。

`owner` 走与 §1.1.3.1 步 6–11 相同的 shape/grammar，但失败一律 `AGENT_INPUT_INVALID`，field 以 `/input/owner` 为根，**不是** `context_invalid`。

`signal` 若出现：必须 `instanceof AbortSignal`，否则 `invalid_shape` `/input/signal`。若此时 `signal.aborted===true` → `RESOLUTION_TIMEOUT` `/input/signal`，三 port 调用=0。

`command` 必须 ordinary object。其 **own** key 若属于 §1.1.7 禁止集 → `invalid_shape` `/input/command/<key>`（不是 `OWNER_MISMATCH`）。本条不重跑 CTR-001 全序。仅闭包读取派生所需字段；某派生字段 present 但不是 001 已接受的 shape / 不是对应 `validateExactRef` kind → `invalid_shape` 该字段指针，不泄漏 Admin cause。不读 `prompt` 正文来决定成功路径。

**C. capability**

派生 `requestedModules` 后恰好调用一次 `resolveAssembly`。`status==="ready"` 时 `availability` 必须是 dense array，元素 ordinary object、keys 恰好 `module,state`，`module` 集合必须等于 `requested`（可先按本条固定序排序再比），禁止重复模块。`state` 只能 `assembled|unavailable`。第一个 unavailable（固定序）→ `CAPABILITY_UNAVAILABLE`。`status` 为 timeout/cancelled → `RESOLUTION_TIMEOUT` `/ports/capability`。

**D. character / policy**

仅当 `command.characterRef` present 才调用 Character port；入参 `characterRef` 为 command 的 detached 拷贝。`selected` 的 `(kind,id,revision)` 必须与 command 完全相同，否则 `invalid_shape` `/ports/character`（禁止 silent latest）。`stale` 使用 port `reasonCode`，ref* 取 **command** 的 characterRef。

仅当 `command.permissionProfile` present 才调用 Policy port。`selected.permissionProfile` 的 `schemaVersion`、`posture` 与 `ruleSetRefs` 逐项 tuple 必须与 command 相同，否则 `invalid_shape` `/ports/policy`。Policy port 不返回 unavailable/stale（未装配已在 C 失败）。

Port 调用序固定 `capability → character? → policy?`，禁止并行。后续失败不补调用。

**E. 成功投影**

`executor`：`characterRef` present 且 Character port selected → `{kind:"character", ref}`（detached command ref）；否则 `{kind:"default"}` 且无 `ref` 键。无 `characterRef` 时即使 Character 模块 assembled 也是 default，且 Character port 调用=0。

`policySource`：`permissionProfile` present 且 Policy port selected → `{kind:"selected", permissionProfile}`（detached command profile）；否则 `{kind:"absent"}` 且无 `permissionProfile` 键。

`requestedModules` 为派生后的冻结数组。resolved 不含 fingerprint、owner、bindings、sandbox、approval、snapshot ref。

### 1.3 CTR-ITEM-07-003 pure mergeResolution

WO-ITEM-07-003 实现本条。输入是 **已经** CTR-001 canonicalize 的 Start command，加上 CTR-002 的 `executor` / `policySource`，以及调用方注入的 layer。不再 decode public payload，不重算 `inputFingerprint`，不调用 port，不创建 Run/receipt，不写 current。

`resolveContinue` 的 persist/public 仍由后继 ITEM-08 拥有；Continue override 纯 merge 由 CTR-ITEM-07-009 冻结。permission aggregate/content/hash 仍由 ITEM-12 生成。sandbox/approval/refinement strategy 仍由 ACT-009 拥有。

#### 1.3.1 唯一 result / factory

```ts
type AgentMergeLayerNameV1 = "start" | "character" | "runtime" | "parent" | "host";

type AgentMergeCapabilityV1 =
  | "skill"
  | "tool"
  | "mcp"
  | "artifact"
  | "context-source"
  | "collaborator"
  | "memory"
  | "model"
  | "budget"
  | "permissions"
  | "mode"
  | "refinement";

type AgentMergeErrorCode =
  | "AGENT_INPUT_INVALID"
  | "RESOLUTION_AMBIGUOUS"
  | "POLICY_ESCALATION_DENIED";

type AgentMergeReasonCode =
  | "unknown_key"
  | "missing_field"
  | "invalid_shape"
  | "invalid_value"
  | "duplicate_ref"
  | "ambiguous_revision"
  | "escalation_denied"
  | "intent_not_in_skill_set";

type AgentMergeSafeContext = Readonly<{
  field: string;                 // RFC 6901 on virtual root {input}; starts with /input
  reasonCode: AgentMergeReasonCode;
  layer?: AgentMergeLayerNameV1; // required for escalation_denied | intent_not_in_skill_set
  capability?: AgentMergeCapabilityV1; // required for those two reasons
  limit?: number;                // only invalid_value length/bound
  refKind?: string;              // duplicate_ref | ambiguous_revision | intent_not_in_skill_set
  refId?: string;
  refRevision?: number;
}>;

type AgentMergeError = Readonly<{
  name: "AgentMergeError";
  code: AgentMergeErrorCode;
  category: "validation" | "conflict" | "policy";
  retryable: false;
  recovery: "none";
  safeContext: AgentMergeSafeContext;
}>;

interface AgentMergeLayerV1 {
  schemaVersion: 1;
  ref?: ExactRef<"character">;                 // only legal on layers.character; then required
  modelResolution?: ModelResolutionRequest;
  allowedModelRefs?: readonly ExactRef<"model">[];
  allowedPurposes?: readonly string[];         // same purpose grammar as CTR-001
  skillRefs?: readonly ExactRef<"skill">[];
  toolRefs?: readonly ExactRef<"tool">[];
  toolDenylist?: readonly ExactRef<"tool">[];
  unavailableToolRefs?: readonly ExactRef<"tool">[];
  mcpServerRefs?: readonly ExactRef<"mcp-server">[];
  artifactRefs?: readonly ExactRef<"artifact">[];
  contextSourceRefs?: readonly ExactRef<"context-source">[];
  collaboratorCharacterRefs?: readonly ExactRef<"character">[];
  memory?: MemoryRunPolicy;
  mode?: AgentExecutionMode;
  refinement?: RefinementMode;
  permissionProfile?: AgentPermissionProfileRequest;
  budget?: AgentBudget;
}

type AgentMergedResolutionV1 =
  | Readonly<{
      status: "merged";
      executor: AgentExecutorSelectionV1;
      policySource: AgentPolicySourceV1;
      modelResolution?: ModelResolutionRequest;
      skillRefs: readonly ExactRef<"skill">[];
      skillIntents?: readonly PreparedSkillIntent[];
      toolRefs: readonly ExactRef<"tool">[];
      mcpServerRefs: readonly ExactRef<"mcp-server">[];
      artifactRefs: readonly ExactRef<"artifact">[];
      contextSourceRefs: readonly ExactRef<"context-source">[];
      collaboratorCharacterRefs: readonly ExactRef<"character">[];
      memory?: MemoryRunPolicy;
      mode: AgentExecutionMode;
      refinement?: RefinementMode;
      permissionProfile?: AgentPermissionProfileRequest;
      budget?: AgentBudget;
    }>
  | Readonly<{
      status: "rejected";
      error: AgentMergeError;
    }>;

function createAgentMergeError(input: unknown): AgentMergeError;
function mergeResolutionV1(input: unknown): AgentMergedResolutionV1;
```

`createAgentMergeError` 返回 **recursively frozen POJO，不是 `Error` 实例**：无 `stack`、`instanceof Error === false`、不 throw。非法 factory 输入仍返回 `code:"AGENT_INPUT_INVALID"`、`reasonCode:"invalid_shape"`、`field:"/input"`。

factory 输入 own enumerable data keys 只允许 `code`、`field`、`reasonCode`，以及可选 `layer`、`capability`、`limit`、`refKind`、`refId`、`refRevision`。`field` UTF-8 1..256 且必须匹配 `^/input(/[^/]+)*$`。

code 与 reasonCode 闭集配对：

| code | category | 允许的 reasonCode |
|---|---|---|
| `AGENT_INPUT_INVALID` | `validation` | `unknown_key`、`missing_field`、`invalid_shape`、`invalid_value`、`duplicate_ref` |
| `RESOLUTION_AMBIGUOUS` | `conflict` | `ambiguous_revision` |
| `POLICY_ESCALATION_DENIED` | `policy` | `escalation_denied`、`intent_not_in_skill_set` |

逐类拒绝的 payload：

| 拒绝 | code | reasonCode | field | 其余 |
|---|---|---|---|---|
| envelope 未知键 | `AGENT_INPUT_INVALID` | `unknown_key` | `/input/<key>` | 无 layer/capability/ref* |
| envelope 缺 required | `AGENT_INPUT_INVALID` | `missing_field` | `/input/<name>` | 无 layer/capability/ref* |
| envelope/command/executor/policySource/layers 非约定 shape | `AGENT_INPUT_INVALID` | `invalid_shape` | 该节点指针 | 无 layer/capability/ref* |
| command/layer own key 属于 §1.1.7 禁止集 | `AGENT_INPUT_INVALID` | `invalid_shape` | 该键指针 | 无 layer/capability/ref* |
| layer list 超 typeMax / 非法标量 | `AGENT_INPUT_INVALID` | `invalid_value` | 该字段或 list 指针 | **必填** `limit` 当触犯数字/长度/数组界；无 layer |
| 同一 list 内 exact triple 重复 | `AGENT_INPUT_INVALID` | `duplicate_ref` | 第二处指针 | **必填** ref*；无 layer |
| 同一 chosen/union list 同 id 不同 revision | `RESOLUTION_AMBIGUOUS` | `ambiguous_revision` | 第二处指针 | **必填** 第二项 ref*；无 layer |
| 显式 Start/Character 超出 max/ceiling | `POLICY_ESCALATION_DENIED` | `escalation_denied` | 扩张字段指针 | **必填** `layer`+`capability` |
| intent `implementationRef` ∉ effective skillRefs | `POLICY_ESCALATION_DENIED` | `intent_not_in_skill_set` | `/input/command/skillIntents/i/implementationRef` | **必填** `layer:"start"`、`capability:"skill"`、intent 的 implementationRef ref* |

factory 合法输入闭包（缺/多余 optional 视为非法 factory 输入，回退 `invalid_shape` `/input`）：

| reasonCode | `layer`+`capability` | `refKind`+`refId`+`refRevision` | `limit` |
|---|---|---|---|
| `escalation_denied` | 两项都必填；layer/capability 为上表闭集 | 禁止出现 | 禁止出现 |
| `intent_not_in_skill_set` | 必填 `start` + `skill` | 三项都必填；ExactRef grammar；revision `1..2147483647` | 禁止出现 |
| `duplicate_ref` / `ambiguous_revision` | 禁止出现 | 三项都必填；同上 grammar | 禁止出现 |
| `invalid_value` | 禁止出现 | 禁止出现 | 可选：仅长度/整数/数组界时必填 finite integer 且非 `-0` |
| 其余 reasonCode | 禁止出现 | 禁止出现 | 禁止出现 |

`kind:"default"` 与 `kind:"absent"` **禁止**携带 `ref` / `permissionProfile` 键。merged 不得含 `error`；rejected 不得含 executor/policySource/effective 字段。merged 不得含 snapshot/current/composition/hash、`requestedModules`、`inputFingerprint`、`owner`、sandbox、approval。

#### 1.3.2 replace / narrow 字段矩阵

键存在（含空数组/空对象）即视为该层已选，不得回落到下一层。比较 ref 只用 `(kind,id,revision)`。排序与 CTR-001 相同：`kind` / `id` code-unit、`revision` 数值升序。

**层序与选值：** `start` = `command` 的同名字段（tools 读 `toolAllowlist`）。`character` / `runtime` / `parent` / `host` = `layers.*`。replace 选值 = 第一个键存在的 `start → character → runtime`。

**Runtime-max：** `skillRefs`、`mcpServerRefs` 以及 tool 的 base（`character.toolRefs` 若键存在否则 `runtime.toolRefs`，再否则 `[]`）。这些列表在 Runtime **缺省时视为空 max**：Start/Character 非空必 `escalation_denied`。`artifactRefs` / `contextSourceRefs` / `collaboratorCharacterRefs` 的 Runtime 缺省 **不**构成空 max，允许 Start 引入；仅当 parent/host 同名列表存在时才 ⊆ 求交。

**显式 vs clip：** `chosenLayer` 为 `start` 或 `character` 时，超出任一 applicable max/ceiling → deny，不 clip。`chosenLayer` 为 `runtime` 或 default 时，对 present parent/host ceiling **clip**（list 求交、budget 取 min、memory 取更窄），不 deny。

本表行序 **必须** 与 §1.3.3 D 相同。first-error 只按 D 计算；本表只解释每字段的类 / 选值 / ceiling，不是第二份顺序。

| 字段 | 类 | 选值 | applicable max / ceiling | 扩张 field / capability |
|---|---|---|---|---|
| `modelResolution` | replace | S→C→R，否则 absent | 每个 present `allowedModelRefs` / `allowedPurposes`；exact 必须 ∈ 前者，purpose 必须 ∈ 后者；只有另一侧 allowed 集合时 unprovable → deny。不把 ceiling.`modelResolution` 填进缺省选值 | `/input/command/modelResolution` 或 layer 对应指针；`model` |
| `skillRefs` | replace⊆ | S 键? S : C : R : `[]` | Runtime-max；再 ⊆ present P/H.`skillRefs` | `/input/command/skillRefs` 或 `/input/layers/character/skillRefs`；`skill` |
| `skillIntents` | narrow | 仅 command 键存在时保留 | 每个 `implementationRef` exact ∈ **已经** merge 完的 effective `skillRefs` | `/input/command/skillIntents/i/implementationRef`；`skill`；reason=`intent_not_in_skill_set` |
| `toolRefs` | narrow | S.`toolAllowlist` 键? 该列表 : C.`toolRefs` : R.`toolRefs` : `[]` | S allow 必须 ⊆ base；再 ⊆ present P/H.`toolRefs`；最后 − 全部 layer+command `toolDenylist` − 全部 `unavailableToolRefs`（union，先查 ambiguous） | `/input/command/toolAllowlist` 或 character `toolRefs`；`tool` |
| `mcpServerRefs` | replace⊆ | 同 `skillRefs` | 同 skill | command/character `mcpServerRefs`；`mcp` |
| `artifactRefs` | replace⊆ | S→C→R : `[]` | 仅 present P/H.`artifactRefs` | command/character `artifactRefs`；`artifact` |
| `contextSourceRefs` | replace⊆ | 同上 | 仅 present P/H | `context-source` |
| `collaboratorCharacterRefs` | replace⊆ | 同上；typeMax=8 | 仅 present P/H | `collaborator` |
| `memory` | replace+narrow | S 键? S : C : R : absent | present R/P/H.`memory`：`inject` true 宽于 false；`writePolicy` 序 `none<session<character<app`；`scopes` 必须 ⊆ 每个 present ceiling.scopes | command/character `memory/<field>`；`memory` |
| `mode` | replace+default | S→C→R，否则 `build` | present P/H.`mode` 必须相等；S/C 不等 → deny；runtime/default 不等 → 改用 ceiling | command/character `mode`；`mode` |
| `refinement` | replace，不填默认 | S→C→R，否则 absent | 任一 present R/P/H.`refinement==="off"` 时结果不得为 `on` | command/character `refinement`；`refinement` |
| `permissionProfile` | 只检查 | 仅当 `policySource.kind==="selected"`：使用 command 的 profile，成功则 **原样**输出 | present C/R/P/H.`permissionProfile`：posture 序 `strict<auto<dangerous`，selected 不得更宽；`ruleSetRefs` 必须 ⊆ 每个 **键存在** 的层列表（空列表=禁止任何 extra ref）。不调用 ITEM-12 resolver，不投影 sandbox/approval，不发明 absent profile | command `permissionProfile/posture` 或 `/ruleSetRefs`；`permissions` |
| `budget` | replace+min | 所有 present S/C/R/P/H budget 对象按维 `min` | S 某 present 维 `>` 任一 ceiling 同维 → deny。inherit/default 超 ceiling → clip。onesided `maxCostMicrounits` 与 CTR-001 相同：只比较同时出现的维。结果 budget 在至少一层提供了 budget 对象时出现；required 维必须都能从某层取到，否则 `invalid_value` 指向缺维 | command `budget/<dim>`；`budget` |

`toolDenylist` / `unavailableToolRefs` 只作单调排除，不是选值源。allowlist 不得把已排除项加回：先 ⊆ base/ceiling，再减 union。

同 id 多 revision：在 **chosen list** 或 **denylist/unavailable union** 内触发 `RESOLUTION_AMBIGUOUS`。replace 之后的 ceiling 成员检查用 exact triple：`skill@2` 不在只含 `skill@1` 的 max 里 → `escalation_denied`，不是 ambiguous。`permissionProfile.ruleSetRefs` 不走 ambiguous（与 CTR-ITEM-12-004 一致：同 id 不同 revision 可并存），只做 exact ⊆。

list typeMax 与 CTR-001 相同。layer 超限是 `invalid_value`+`limit`，不发射 `LIST_LIMIT_EXCEEDED`。

#### 1.3.3 控制顺序

虚拟根是 `{input}`。指针规则同 §1.1.2。无 `ports`、无 `signal`。

**A. envelope**

`input` 为 ordinary object。own keys ⊆ `{schemaVersion,command,executor,policySource,layers}`；extra 取 UTF-16 最小 → `unknown_key`。required 声明序=`schemaVersion,command,executor,policySource,layers`。`schemaVersion===1`（整数、非 `-0`）否则 `invalid_value` `/input/schemaVersion`。

`command` 必须 ordinary object。own key 属于 §1.1.7 禁止集 → `invalid_shape` `/input/command/<key>`（不是 `OWNER_MISMATCH`）。本条不重跑 CTR-001 全序。只闭包读取矩阵所需字段；某字段 present 但不是 001 已接受的 shape / 不是对应 `validateExactRef` kind → `invalid_shape` 该字段指针，不泄漏 Admin cause。不读 `prompt` 正文来决定成功路径。

**B. executor / policySource**

`executor` ordinary object。`kind==="default"`：own keys 恰好 `kind`，无 `ref`。`kind==="character"`：own keys 恰好 `kind,ref`，`ref` 为 ExactRef `"character"`。其他 `kind` → `invalid_value` `/input/executor/kind`。

`policySource` ordinary object。`kind==="absent"`：own keys 恰好 `kind`。`kind==="selected"`：own keys 恰好 `kind,permissionProfile`；`permissionProfile` 与 `command.permissionProfile` 的 `schemaVersion`、`posture`、`ruleSetRefs` 逐项 tuple 相同，且 command 必须有该键。absent 时 command 不得有 `permissionProfile` 键。否则 `invalid_shape` `/input/policySource`。

**C. layers**

`layers` ordinary object。own keys ⊆ `{runtime,character,parent,host}`。required=`runtime,host`。`executor.kind==="default"` 时 `character` 键 → `unknown_key` `/input/layers/character`。`executor.kind==="character"` 时缺 `character` → `missing_field` `/input/layers/character`。

每层 ordinary object，`schemaVersion===1`。layer 声明序=`schemaVersion,ref,modelResolution,allowedModelRefs,allowedPurposes,skillRefs,toolRefs,toolDenylist,unavailableToolRefs,mcpServerRefs,artifactRefs,contextSourceRefs,collaboratorCharacterRefs,memory,mode,refinement,permissionProfile,budget`。`ref` 只允许出现在 `layers.character`，且必填，并与 `executor.ref` 同 triple；出现在 runtime/parent/host → `unknown_key`。禁止集扫描同 command。`allowedPurposes` 项走 CTR-001 purpose grammar。

**D. merge 声明序**

decode 完 A–C 后，按下列固定序计算，命中即停：

```text
modelResolution, skillRefs, skillIntents, toolRefs, mcpServerRefs,
artifactRefs, contextSourceRefs, collaboratorCharacterRefs,
memory, mode, refinement, permissionProfile, budget
```

`skillIntents` 在 `skillRefs` 生效后检查。tools 先算 base/allow/ceiling，再对 denylist∪unavailable 做 duplicate/ambiguous，再减去。

**E. 成功投影**

`executor` / `policySource` 为输入的 detached 拷贝。五个能力 list 与 `collaboratorCharacterRefs` **始终**出现，空则 `[]`。`mode` 始终出现。`modelResolution` / `skillIntents` / `memory` / `refinement` / `permissionProfile` / `budget` 仅当计算结果 present 时出现。`skillIntents` 仅当 command 有该键时出现（可为空数组）。`kind:"default"` / `kind:"absent"` 不得补 `ref` / `permissionProfile` 键。

### 1.4 CTR-ITEM-07-009 continue override merge

WO-ITEM-07-006 实现本条。输入是 **已经** CTR-001 canonicalize 的 Continue command，加上调用方注入的 Start 冻结 ceiling 与 `remainingBudget`。不再 decode public payload，不重算 fingerprint，不读 Session/Run/ITEM-09 Store，不写 turn receipt / `operationRef`。

public `AgentResolutionService.resolveContinue` 与 `AgentTurnResolutionReceipt` 仍由 ITEM-08 persist 切片拥有。

#### 1.4.1 唯一 result / factory

```ts
type AgentContinueCapabilityV1 =
  | "model"
  | "mode"
  | "skill"
  | "tool"
  | "mcp"
  | "context-source"
  | "memory"
  | "budget";

type AgentContinueErrorCode =
  | "AGENT_INPUT_INVALID"
  | "OVERRIDE_NOT_ALLOWED"
  | "MODE_TRANSITION_REQUIRED";

type AgentContinueReasonCode =
  | "unknown_key"
  | "missing_field"
  | "invalid_shape"
  | "invalid_value"
  | "duplicate_ref"
  | "invalid_ref"
  | "override_not_allowed"
  | "mode_transition_required";

type AgentContinueSafeContext = Readonly<{
  field: string;                 // RFC 6901 on virtual root {input}; starts with /input
  reasonCode: AgentContinueReasonCode;
  capability?: AgentContinueCapabilityV1; // required for override_not_allowed | mode_transition_required
  limit?: number;                // only invalid_value length/bound
  refKind?: string;              // duplicate_ref | list-expand override_not_allowed
  refId?: string;
  refRevision?: number;
}>;

type AgentContinueError = Readonly<{
  name: "AgentContinueError";
  code: AgentContinueErrorCode;
  category: "validation" | "policy";
  retryable: false;
  recovery: "none";
  safeContext: AgentContinueSafeContext;
}>;

type AgentContinueCeilingV1 = Readonly<{
  skillRefs: readonly ExactRef<"skill">[];
  toolRefs: readonly ExactRef<"tool">[];
  mcpServerRefs: readonly ExactRef<"mcp-server">[];
  contextSourceRefs: readonly ExactRef<"context-source">[];
  mode: AgentExecutionMode;
  memory?: MemoryRunPolicy;
  allowedModelRefs?: readonly ExactRef<"model">[];
  allowedPurposes?: readonly string[];
}>;

type AgentContinueMergedV1 = Readonly<{
  status: "merged";
  effectiveSkillRefs: readonly ExactRef<"skill">[];
  effectiveToolRefs: readonly ExactRef<"tool">[];
  effectiveMcpServerRefs: readonly ExactRef<"mcp-server">[];
  effectiveContextSourceRefs: readonly ExactRef<"context-source">[];
  effectiveMode: AgentExecutionMode;
  remainingBudgetCeiling: AgentBudget;
  effectiveMemory?: MemoryRunPolicy;
  effectiveModelResolution?: ModelResolutionRequest;
  modeTransitionReceiptRef?: ExactRef<"mode-transition-receipt">;
}>;

type AgentContinueMergeResultV1 =
  | AgentContinueMergedV1
  | Readonly<{ status: "rejected"; error: AgentContinueError }>;

function createAgentContinueError(input: unknown): AgentContinueError;
function mergeContinueResolutionV1(input: unknown): AgentContinueMergeResultV1;
```

`createAgentContinueError` 返回 **recursively frozen POJO，不是 `Error` 实例**：无 `stack`、`instanceof Error === false`、不 throw。非法 factory 输入仍返回 `code:"AGENT_INPUT_INVALID"`、`reasonCode:"invalid_shape"`、`field:"/input"`。

factory 输入 own enumerable data keys 只允许 `code`、`field`、`reasonCode`，以及可选 `capability`、`limit`、`refKind`、`refId`、`refRevision`。`field` UTF-8 1..256 且必须匹配 `^/input(/[A-Za-z0-9._:~-]+)*$`。

code 与 reasonCode 闭集配对：

| code | category | 允许的 reasonCode |
|---|---|---|
| `AGENT_INPUT_INVALID` | `validation` | `unknown_key`、`missing_field`、`invalid_shape`、`invalid_value`、`duplicate_ref`、`invalid_ref` |
| `OVERRIDE_NOT_ALLOWED` | `policy` | `override_not_allowed` |
| `MODE_TRANSITION_REQUIRED` | `policy` | `mode_transition_required` |

本切片 **不发射** `BUDGET_INVALID`、`POLICY_ESCALATION_DENIED`、`RESOLUTION_AMBIGUOUS`、`INTENT_*`、`SESSION_REF_STALE`、`RUN_REF_STALE`。不复用 `createAgentMergeError`。

factory 合法输入闭包（缺/多余 optional 视为非法 factory 输入，回退 `invalid_shape` `/input`）：

| reasonCode | `capability` | `refKind`+`refId`+`refRevision` | `limit` |
|---|---|---|---|
| `override_not_allowed` | 必填；上表 capability 闭集 | 列表越集时三项必填；model/mode/memory/budget 禁止出现 | 禁止出现 |
| `mode_transition_required` | 必填 `mode` | 禁止出现 | 禁止出现 |
| `duplicate_ref` | 禁止出现 | 三项都必填；ExactRef grammar；revision `1..2147483647` | 禁止出现 |
| `invalid_value` | 禁止出现 | 禁止出现 | 可选：仅长度/整数/数组界时必填 finite integer 且非 `-0` |
| 其余 reasonCode | 禁止出现 | 禁止出现 | 禁止出现 |

merged 不得含 `error`；rejected 不得含 effective 字段。merged 不得含 `operationRef`、`effectiveModelReceiptRef`、`runBaselineHash`、snapshot/current/composition/hash、`inputFingerprint`、`owner`。

#### 1.4.2 Envelope 与字段规则

虚拟根 `{input}`。own keys ⊆ `{schemaVersion,command,ceiling,remainingBudget}`。required 声明序 = 该四键。`schemaVersion===1`。对象规则、禁止集扫描与 001 相同；command/ceiling 上的 snapshot·owner 禁止键 → `invalid_shape`（不是 `OWNER_MISMATCH`）。

`command` 视为已过 001：不重跑全序，不读 `continuation.prompt` 正文。own keys ⊆ Continue allowlist；required 名 `schemaVersion,runRef,sessionRef,expectedRunRevision,turnIdempotencyKey,continuation` 必须 own-key present。`overrides` 缺省或 `{}` 视为无 override。

`ceiling` required：`skillRefs,toolRefs,mcpServerRefs,contextSourceRefs,mode`。lists typeMax 64、对应 ExactRef kind、无 duplicate triple。caller 把 004 receipt 的 `contextMountRefs` 映射为本字段 `contextSourceRefs`。**无** `budget` 键——剩余额度只走 `remainingBudget`。optional：`memory`、`allowedModelRefs`、`allowedPurposes`（purpose 走 001 grammar）。004 未 persist memory/model：对应 optional 缺省则该方向 override fail closed。

`remainingBudget` 为完整 `AgentBudget`（四维必填，`maxCostMicrounits` optional）。

override policy 声明序（与 001 `AgentContinueOverrides` 相同；`modeTransitionReceiptRef` 的 **policy** 只在 mode 步需要时看，unused 键忽略）：

```text
modelResolution, mode, modeTransitionReceiptRef, skillRefs,
toolAllowlist, toolDenylist, mcpServerRefs, memory,
contextSourceRefs, budgetCeiling
```

| 字段 | 规则 |
|---|---|
| `modelResolution` | 键存在必须可证明。`exact` 要求 ceiling **own-key** `allowedModelRefs` 且 modelRef ∈ 该集；`purpose` 要求 own-key `allowedPurposes` 且 purpose ∈ 该集。缺键或越集 → `OVERRIDE_NOT_ALLOWED` / `/input/command/overrides/modelResolution` / `capability:"model"`。成功写出 `effectiveModelResolution`。无 override 则该键 absent |
| `mode` | 缺省或等于 `ceiling.mode`：保持。`plan→build` 必须 own-key `modeTransitionReceiptRef`（decode 已是 `ExactRef<"mode-transition-receipt">`），否则 `MODE_TRANSITION_REQUIRED` / `/input/command/overrides/modeTransitionReceiptRef` / `capability:"mode"`。不读 ITEM-09。成功 `effectiveMode="build"` 并输出该 ref。其他 mode 变化 → `OVERRIDE_NOT_ALLOWED` / `/input/command/overrides/mode` / `capability:"mode"` |
| skill / mcp / context | 键存在（含 `[]`）则每个 ref ∈ 对应 ceiling 集；否则第一处越集 item 指针 + ref* + 对应 capability。缺省 = ceiling 拷贝。输出按 `(kind,id,revision)` 排序 |
| tools | base = `ceiling.toolRefs`。`toolAllowlist` 键存在则先 ⊆ base（失败 `/input/command/overrides/toolAllowlist` + 第一处 extra ref* + `capability:"tool"`）；再 − `toolDenylist`（多余 deny 忽略）。仅 deny：从 base 减。都缺 = base |
| `memory` | 键存在且 ceiling 无 `memory` → `OVERRIDE_NOT_ALLOWED` / `/input/command/overrides/memory` / `capability:"memory"`。两者都有：`inject` true 宽于 false；`writePolicy` 序 `none<session<character<app`；override.scopes ⊆ **present** ceiling.scopes（ceiling 无 scopes 则不约束）。成功 `effectiveMemory` = override。无 override 且 ceiling 有 memory → 透传 |
| `budgetCeiling` | 001 已保证对象存在则四维齐。同时出现的维 `<= remaining` 同维；`>` → `/input/command/overrides/budgetCeiling/<dim>` / `capability:"budget"`。`maxCostMicrounits` 只比较两边都 present。effective = remaining 各维与 override present 维 `min`。无 override → remaining 原样 |

Character / permission profile / collaborators / artifact / refinement 不在 Continue override allowlist；本页只再拒未知键。

#### 1.4.3 控制顺序

全程单一 first-error；getter 读取 0 次；只用 `Reflect.ownKeys` / `getOwnPropertyDescriptor`。无 Clock/Store/signal。

1. 解码 envelope（§1.4.2）。
2. 校验 ceiling lists / mode / optional memory·model allow。
3. 校验 `remainingBudget`。
4. 闭包读取 command required own-keys 与 overrides。
5. 无 override：effective lists/mode = ceiling；`remainingBudgetCeiling = remainingBudget`；`effectiveMemory` 仅当 ceiling 有 memory。
6. 有 override：先 decode present 字段，再按 §1.4.2 声明序 policy first-error。
7. 成功：fresh frozen merged projection。

## 2. Contract table

| Contract ID | Surface | Input | Output | Errors | Mock / Consumer / Version |
|---|---|---|---|---|---|
| CTR-ITEM-07-001 | Start/Continue closed decode（WO-001 accepted） | public-shaped input + Runtime `OwnerScope` + optional Host limits | `{status:"valid", value, inputFingerprint}`（fingerprint 是 value 的 sibling）或 `{status:"invalid", error}`；error 为 `createAgentStartInputError` 的 frozen POJO；不创建 Run/receipt；不读 Session/Run | 本切片发射 `AGENT_INPUT_INVALID`、`OWNER_MISMATCH`、`BUDGET_INVALID`、`LIST_LIMIT_EXCEEDED`；factory 登记但不发射 `SESSION_REF_STALE`、`RUN_REF_STALE` | literal `FX-ITEM-07-001-schema` case id 见 WO-001 §7；WO-002/003/006；schema `agent-start-input-v1` / fixture `item-07-start-input/1` |
| CTR-ITEM-07-002 | 三 resolver Port + default-executor（WO-002 accepted） | canonical Start command + Runtime `OwnerScope` + 注入 ports + 可选 `AbortSignal` | `{status:"resolved", executor, requestedModules, policySource}` 或 `{status:"rejected", error}`；error 为 `createAgentResolverError` 的 frozen POJO；无 receipt/Run/current；无 synthetic Character | 本切片发射 `AGENT_INPUT_INVALID`、`CAPABILITY_UNAVAILABLE`、`REF_STALE`、`RESOLUTION_TIMEOUT`；`RESOLUTION_AMBIGUOUS` / `POLICY_ESCALATION_DENIED` 留给 003 | literal `FX-ITEM-07-001-executor`；scripted fake ports；WO-003/004；schema `agent-default-executor-v1` / fixture `item-07-default-executor/1` |
| CTR-ITEM-07-003 | 纯 `mergeResolution`（WO-003 ready） | canonical Start command + 002 `executor`/`policySource` + 注入 Runtime/Character/parent/Host layer | `{status:"merged", executor, policySource, skillRefs, toolRefs, mcpServerRefs, artifactRefs, contextSourceRefs, collaboratorCharacterRefs, mode, ...optional}` 或 `{status:"rejected", error}`；error 为 `createAgentMergeError` 的 frozen POJO；无 receipt/Run/current/snapshot hash | 本切片发射 `AGENT_INPUT_INVALID`、`RESOLUTION_AMBIGUOUS`、`POLICY_ESCALATION_DENIED`；continue 码留给 ACT-006 | literal `FX-ITEM-07-001-merge`；WO-004；schema `agent-resolution-merge-v1` / fixture `item-07-resolution-merge/1` |
| CTR-ITEM-07-004 | Intent verification（WO-005） | prepared intent + canonical `args` + frozen skill/tool refs + owner + Clock + optional run ref | `{status:"verified", intent:VerifiedPreparedIntent}` 或 rejected；args hash 与 `preparedIntentFingerprint` 预像以 WO-005 §4.3 / §4.1 为准（**不是** JCS）；`parseIsoUtcMs` 以 §4.4 为准；无 `expectedRunRef` 不校验 run | `AGENT_INPUT_INVALID`、`INTENT_EXPIRED`、`INTENT_HASH_MISMATCH`、`INTENT_REF_STALE`、`INTENT_OWNER_MISMATCH`、`INTENT_RUN_MISMATCH`；factory 以 WO-005 §5 为准 | literal `FX-ITEM-07-002`；VirtualClock；schema `agent-intent-verify-v1` / fixture `item-07-intent-integrity/1` |
| CTR-ITEM-07-005 | `explain` | committed receipt ref、Runtime-derived owner、redaction policy | ordered bounded selected/removed reasons | `RESOLUTION_RECEIPT_INVALID`、`EXPLANATION_NOT_AUTHORIZED` | explanation projector；diagnostics/AC-14；schema `1` |
| CTR-ITEM-07-006 | Execution profile / refinement resolution | Runtime orchestration defaults、optional Character profile、explicit Start/spawn selection、parent/Host/Policy ceiling、strategy registry snapshot | frozen execution-profile fragment：model/effort、sandbox、permission、refinement 与 exact strategy resolution。009-A～G 已关 fingerprint/merge/deny/clip/`standard` 名/非 live ref；009-H 冻 live-registry Port。createRuntime 接线 / permission 仍开 | `EXECUTION_PROFILE_INVALID`、`MODEL_REASONING_EFFORT_UNSUPPORTED`、`REFINEMENT_STRATEGY_UNAVAILABLE`、`POLICY_ESCALATION_DENIED`、`REF_STALE` | deterministic profile vectors；ITEM-08/17/18；receipt schema `1` |
| CTR-ITEM-07-016 | Execution-profile receipt fragment（009-F） | `{runtime, chosenLayer, character?, start?, parent?, host?, policy?, strategy?}` | `AgentExecutionResolutionReceipt` 片段：preset/effort/sandbox/refinement/`profileFingerprint`/`strategy?` | `EXECUTION_PROFILE_INVALID`、`POLICY_ESCALATION_DENIED`、`MODEL_REASONING_EFFORT_UNSUPPORTED`、`REFINEMENT_STRATEGY_UNAVAILABLE` | focused `FX-ITEM-07-011`；009 整页仍 blocked；schema `1` |
| CTR-ITEM-07-011 | Execution-profile fingerprint（009-A） | 四键 `preset/effort/sandboxMode/refinement` | canonical fragment + `profileFingerprint` | `EXECUTION_PROFILE_INVALID` | focused `FX-ITEM-07-006`；009 merge；schema `1` |
| CTR-ITEM-07-012 | Execution-profile merge（009-B） | `{character?,start?,runtime}` | 009-A `{profile,profileFingerprint}` | `EXECUTION_PROFILE_INVALID` | focused `FX-ITEM-07-007`；009 求交；schema `1` |
| CTR-ITEM-07-013 | Execution-profile ceiling deny（009-C） | `{profile, parent?, host?, policy?}` | 009-A `{profile,profileFingerprint}` | `EXECUTION_PROFILE_INVALID`、`POLICY_ESCALATION_DENIED`、`MODEL_REASONING_EFFORT_UNSUPPORTED` | focused `FX-ITEM-07-008`；009 clip/receipt；schema `1` |
| CTR-ITEM-07-014 | Execution-profile merge then deny（009-D） | `{runtime, character?, start?, parent?, host?, policy?}` | 009-A `{profile,profileFingerprint}` | `EXECUTION_PROFILE_INVALID`、`POLICY_ESCALATION_DENIED`、`MODEL_REASONING_EFFORT_UNSUPPORTED` | focused `FX-ITEM-07-009`；009 clip/receipt；schema `1` |
| CTR-ITEM-07-007 | permission composition slot record（WO-010）；locator kind 已由 019 交付 | 已 committed `AgentResolutionReceipt.ref`；Domain 七键 slot DTO；durable `permissionComposition` | 闭集 slot record：Runtime 必有；Character/Start/parent/Skill 本切片 canonical `null`；receipt 零 snapshot ref | `RESOLUTION_RECEIPT_INVALID`；08 attach lifecycle 码不在本条 | focused `FX-ITEM-07-015`；ITEM-12 `issue` consume-side；不要冻 12-009 / 08-011；schema `1` |
| CTR-ITEM-07-019 | composition locator kind leftover（010-COMP） | `{schemaVersion, compositionRef}` | frozen `{schemaVersion:1, compositionRef: ExactRef<"agent-resolution-receipt">}` | `RESOLUTION_RECEIPT_INVALID` | focused `FX-ITEM-07-014`；不要冻 12-009；schema `1` |
| CTR-ITEM-07-008 | `resolveStart` + same-kind freeze + committed receipt（WO-004） | public Start + Runtime owner + 002 ports + 003 layers + Session get + snapshot lookup + 06-005 freeze + AtomicStore + Clock | `{status:"committed", receipt}` 或 `{status:"rejected", error}`；receipt 必有 `ref/sessionRef/state/executor/skillRefs/toolRefs/mcpServerRefs/contextMountRefs/mode/inputFingerprint/receiptFingerprint/schemaVersion`；无 `operationRef` / model/strategy/sandbox / permission-snapshot。`receiptRowId` / `receiptFingerprint` 预像与 `createAgentResolutionError` 以 WO-004 §4.4 / §5.2 为唯一算法 | 投影 001/002/003 码（只换 name）；本页另发 `SESSION_REF_STALE`、`IDEMPOTENCY_CONFLICT`、`REF_STALE`、`RESOLUTION_TIMEOUT`；06-005 **throw** 按 WO-004 §5.2 映射 | literal `FX-ITEM-07-001`；scripted ports/store；schema `agent-start-resolution-v1` / fixture `item-07-start-resolution/1` |
| CTR-ITEM-07-009 | Continue override 纯 merge（WO-006） | canonical Continue command + 注入 ceiling（004 lists/mode + optional memory/model allow）+ `remainingBudget` | `{status:"merged", effectiveSkillRefs, effectiveToolRefs, effectiveMcpServerRefs, effectiveContextSourceRefs, effectiveMode, remainingBudgetCeiling, ...optional}` 或 `{status:"rejected", error}`；error 为 `createAgentContinueError` 的 frozen POJO；无 persist / `operationRef` / fingerprint | 本切片发射 `AGENT_INPUT_INVALID`、`OVERRIDE_NOT_ALLOWED`、`MODE_TRANSITION_REQUIRED`；`plan→build` 只验 `modeTransitionReceiptRef` own-key + kind，不读 ITEM-09 | literal `FX-ITEM-07-003`；ITEM-08 persist；schema `agent-continue-merge-v1` / fixture `item-07-continue-overrides/1` |
| CTR-ITEM-07-020 | M3 Start bootstrap source（WO-011） | factory 闭集 004 envelope minus `startInput`；`prepare({schemaVersion,startInput,signal?})` | `{status:"prepared",bootstrap}` 八键或 `{status:"rejected",error}`；`bootstrapDigest` 见本条算法 | 既有八码 `AGENT_INPUT_INVALID`/`SESSION_REF_STALE`/`CAPABILITY_UNAVAILABLE`/`REF_STALE`/`RESOLUTION_TIMEOUT`/`RESOLUTION_AMBIGUOUS`/`POLICY_ESCALATION_DENIED`/`IDEMPOTENCY_CONFLICT` | focused `FX-ITEM-07-016`；schema `1` |

### CTR-ITEM-07-011 Execution-profile fingerprint（009-A）

`WO-ITEM-07-009-A` 已验收 Domain `computeExecutionProfileFingerprintV1`：闭集四键 → canonical fragment + 07-001 同构 `profileFingerprint`。不 import `model/domain` / `policy/**` / `character/**`。不含 permission snapshot hash。不 merge。不 persist。已关闭 `BLOCK-07-009-03` 公式半边。

- **Surface：** `packages/sdk/src/agent/domain/execution-profile-resolution.ts#computeExecutionProfileFingerprintV1`。无 public export。
- **输入 / 输出：** `{preset,effort,sandboxMode,refinement}` → `{profile, profileFingerprint}`。
- **稳定错误：** `EXECUTION_PROFILE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-07-006`。不要冻 009 整页。
- **版本：** `1`。merge / 求交 / receipt / 009 整页进入本切片为 breaking。

### CTR-ITEM-07-012 Execution-profile merge（009-B）

`WO-ITEM-07-009-B` 已验收 Domain `mergeExecutionProfileV1`：Character→Start→Runtime coalesce 后再 009-A。不求交 parent/Host/Policy。不 persist。

- **Surface：** `packages/sdk/src/agent/domain/execution-profile-resolution.ts#mergeExecutionProfileV1`。无 public export。
- **输入 / 输出：** `{character?,start?,runtime}` → `{profile, profileFingerprint}`。
- **稳定错误：** `EXECUTION_PROFILE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-07-007`。不要冻 009 整页。
- **版本：** `1`。求交 / receipt / 009 整页进入本切片为 breaking。

### CTR-ITEM-07-013 Execution-profile ceiling deny（009-C）

`WO-ITEM-07-009-C` 已验收 Domain `intersectExecutionProfileV1`：已合并四键对 parent/host/policy 做只 deny 求交，成功后再 009-A。不 clip。不查 registry。不 persist。

- **Surface：** `packages/sdk/src/agent/domain/execution-profile-resolution.ts#intersectExecutionProfileV1`。无 public export。
- **输入 / 输出：** `{profile, parent?, host?, policy?}` → 009-A `{profile, profileFingerprint}`。天花板 own-key 存在则必须与 profile 相等；`refinement=off` 禁止 profile `on`。
- **稳定错误：** `EXECUTION_PROFILE_INVALID`、`POLICY_ESCALATION_DENIED`、`MODEL_REASONING_EFFORT_UNSUPPORTED`。
- **Mock / 消费方：** focused `FX-ITEM-07-008`。不要冻 009 整页。
- **版本：** `1`。clip / registry / receipt / 009 整页进入本切片为 breaking。

### CTR-ITEM-07-014 Execution-profile merge then deny（009-D）

`WO-ITEM-07-009-D` 已验收 Domain `resolveExecutionProfileV1`：先 009-B 再 009-C。不 clip。不查 registry。不 persist。

- **Surface：** `packages/sdk/src/agent/domain/execution-profile-resolution.ts#resolveExecutionProfileV1`。无 public export。
- **输入 / 输出：** `{runtime, character?, start?, parent?, host?, policy?}` → 009-A `{profile, profileFingerprint}`。
- **稳定错误：** `EXECUTION_PROFILE_INVALID`、`POLICY_ESCALATION_DENIED`、`MODEL_REASONING_EFFORT_UNSUPPORTED`。
- **Mock / 消费方：** focused `FX-ITEM-07-009`。不要冻 009 整页。
- **版本：** `1`。clip / registry / receipt / 009 整页进入本切片为 breaking。

### CTR-ITEM-07-015 Execution-profile ceiling clip（009-E）

`WO-ITEM-07-009-E` 已验收 Domain `clipExecutionProfileV1`：`chosenLayer` 为 start/character 走 009-C deny；runtime/default 只 clip refinement。不发明 effort/sandbox 全序。

- **Surface：** `packages/sdk/src/agent/domain/execution-profile-resolution.ts#clipExecutionProfileV1`。无 public export。
- **输入 / 输出：** `{profile, chosenLayer, parent?, host?, policy?}` → 009-A `{profile, profileFingerprint}`。
- **稳定错误：** `EXECUTION_PROFILE_INVALID`、`POLICY_ESCALATION_DENIED`、`MODEL_REASONING_EFFORT_UNSUPPORTED`。
- **Mock / 消费方：** focused `FX-ITEM-07-010`。不要冻 009 整页。
- **版本：** `1`。effort/sandbox 全序 / registry / receipt / 009 整页进入本切片为 breaking。

### CTR-ITEM-07-016 Execution-profile receipt fragment（009-F）

`WO-ITEM-07-009-F` 已验收 Application `resolveExecutionProfileReceiptV1`：009-B merge 后再 009-E clip，投影 `AgentExecutionResolutionReceipt` 片段。`strategy` 只允许已写死 `"standard"`。不查 live registry。不 persist。不发明 `strategyResolutionRef`。已关闭 `BLOCK-07-009-03` receipt 名投影半边。

- **Surface：** `packages/sdk/src/agent/application/resolve-execution-profile.ts#resolveExecutionProfileReceiptV1`。无 public export。
- **输入 / 输出：** `{runtime, chosenLayer, character?, start?, parent?, host?, policy?, strategy?}` → `{schemaVersion:1, preset, modelReasoningEffort, sandboxMode, refinement, profileFingerprint, strategy?}`。`strategy` 仅 `refinement=on` 时出现且恒 `"standard"`。
- **稳定错误：** `EXECUTION_PROFILE_INVALID`、`POLICY_ESCALATION_DENIED`、`MODEL_REASONING_EFFORT_UNSUPPORTED`、`REFINEMENT_STRATEGY_UNAVAILABLE`。
- **Mock / 消费方：** focused `FX-ITEM-07-011`。不要冻 009 整页。
- **版本：** `1`。live registry / `strategyResolutionRef` / 009 整页进入本切片为 breaking。

### CTR-ITEM-07-017 Execution-profile resolution-ref bind（009-G）

`WO-ITEM-07-009-G` 已验收 Application `resolveExecutionProfileReceiptBindV1`：先走已验收 009-F，再把调用方提供的 015-B `ExactRef<"strategy-resolution">` 非 live 绑到 fragment。kind 对齐 CTR-ITEM-01-010 规则 8，不再使用未写死的 `strategy-resolution-receipt`。不查 live registry，不复算 fingerprint，不 import `composition/`。已关闭 `BLOCK-07-009-03` 非 live ref 绑定半边。

- **Surface：** `packages/sdk/src/agent/application/resolve-execution-profile-bind.ts#resolveExecutionProfileReceiptBindV1`。无 public export。
- **输入 / 输出：** 009-F 根闭集 + 可选 `strategyResolutionRef` → 009-F fragment + 可选 `strategyResolutionRef`。
- **稳定错误：** `EXECUTION_PROFILE_INVALID`、`POLICY_ESCALATION_DENIED`、`MODEL_REASONING_EFFORT_UNSUPPORTED`、`REFINEMENT_STRATEGY_UNAVAILABLE`。
- **Mock / 消费方：** focused `FX-ITEM-07-012`。009-F 回归。不要冻 009 整页。
- **版本：** `1`。live registry / fingerprint 复算 / 009 整页进入本切片为 breaking。

### CTR-ITEM-07-018 Execution-profile live-registry Port（009-H）

`WO-ITEM-07-009-H` 已验收 07-owned `StrategyResolutionPortV1` + Application `resolveExecutionProfileRegistryV1` + composition `createStrategyResolutionPortV1`。Application 只调 Port，再交给 009-G。composition 用已验收 `resolveStrategiesV1` 实现 Port。Application 不 import `composition/`。已关闭 `BLOCK-07-009-03` live-registry Port 半边。

`CTR-ITEM-01-123` / `WO-ITEM-01-015-F` revision 3 唯一 supersede本条旧 `runRef.kind="run"` 字面：current输入必须是ITEM-08 owner签发的 `ExactRef<"agent-run">`；旧kind在调用injected Port前返回 `EXECUTION_PROFILE_INVALID`且调用计数0。其余Port/locator/bind行为与本页blocked生产接线不变。

- **Surface：** `packages/sdk/src/agent/ports/strategy-resolution.ts`、`packages/sdk/src/agent/application/resolve-execution-profile-registry.ts#resolveExecutionProfileRegistryV1`、`packages/sdk/src/composition/strategy-resolution-port.ts#createStrategyResolutionPortV1`。无 public export。
- **输入 / 输出：** 009-F + `resolveStrategies` + `runtimeInstanceId` + canonical `runRef: ExactRef<"agent-run">` → 009-G fragment。
- **稳定错误：** `EXECUTION_PROFILE_INVALID`、`POLICY_ESCALATION_DENIED`、`MODEL_REASONING_EFFORT_UNSUPPORTED`、`REFINEMENT_STRATEGY_UNAVAILABLE`。
- **Mock / 消费方：** focused `FX-ITEM-07-013`。009-G 回归。不要冻 009 整页。
- **版本：** `1`。createRuntime 接线 / 009 整页进入本切片为 breaking。

### CTR-ITEM-07-019 Permission composition locator kind（010-COMP）

`WO-ITEM-07-010-COMP` 已验收 Domain `validatePermissionCompositionLocatorV1`：闭集两键 `{schemaVersion,compositionRef}` → leftover 钉数字 `1` + ExactRef `"agent-resolution-receipt"`。不是 07-004 receipt wrap。不是 slot DTO。不是 12 `issue`。

- **Surface：** `packages/sdk/src/agent/domain/permission-composition-locator.ts#validatePermissionCompositionLocatorV1`。无 public export。
- **输入 / 输出：** `{schemaVersion, compositionRef}` → `{schemaVersion:1, compositionRef}` 或 `RESOLUTION_RECEIPT_INVALID`。
- **稳定错误：** `RESOLUTION_RECEIPT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-07-014`。不要冻 12-009 / 10-002。12 不得把本刀当 issue 授权。
- **版本：** `1`。locator 两键/kind 变化为 breaking。slot DTO 归 CTR-ITEM-07-007，不进入本切片。

### CTR-ITEM-07-007 Permission composition slot record（WO-010）

`WO-ITEM-07-010` 冻结 ITEM-12 `issue({compositionRef})` 将 exact-get 的 root composition **slot record**。locator kind 已由 CTR-019 / 07-004 `receipt.ref` 交付。本条不发布 permission content，不写 context current，不实现 12 `issue`，不冻结 08 attach/replace/read Port。

- **Surface：** `packages/sdk/src/agent/domain/permission-composition-slots.ts` 的 `validatePermissionCompositionSlotsV1` / `projectPermissionCompositionSlotsV1` / `digestPermissionCompositionSlotsV1`；`packages/sdk/src/agent/application/get-permission-composition-slots.ts#getPermissionCompositionSlotsV1`。无 public export。
- **输入 / 输出：** 见 §3.1 七键闭集。project 只接受 019 两键。get 按 `compositionRef` 读 owner-scoped receipt row 的 `permissionComposition`。成功 deep-frozen slot record；失败 `{status:"error", code:"RESOLUTION_RECEIPT_INVALID"}`。
- **稳定错误：** `RESOLUTION_RECEIPT_INVALID`。禁止发明 `COMPOSITION_SLOTS_INVALID` / `COMPOSITION_NOT_FOUND`。Store/Clock 保持 Runtime owner，不洗成该码。
- **Mock / 消费方：** focused `FX-ITEM-07-015`；ITEM-12 `issue` consume-side。不要冻 12-009 / 08-011 / 10-002。
- **版本：** `1`。七键、kind、`null` absent、Runtime mint、durable 字段名变化为 breaking。向 receipt 加回 snapshot ref 为 security-breaking。

### CTR-ITEM-07-020 M3 Start bootstrap source（011）

`WO-ITEM-07-011` 把已验收 `resolveStartInputV1` 收成 composition-facing source。只签发闭集 bootstrap 请求。不创建 Run，不 attach current，不执行 Model/Tool/Effect/Host，不写 `composition/**`。`bootstrapDigest` 唯一算法以本条 + WO-011 §4 为准（与 CTR-008 引用 WO-004 §4.4 同构）。

- **Surface：** `packages/sdk/src/agent/adapters/m3-start-source.ts#createM3StartSourceV1`。`agent/core/domain/m3-start.ts` 拥有 bootstrap DTO 与 `computeM3StartBootstrapDigestV1`。`agent/core/ports/m3-start.ts` 拥有 factory/prepare types。经 `agent/core/index.ts` named 投影 types+digest helper。无 public export。factory 不进 core barrel。
- **输入 / 输出：** factory 闭集 `schemaVersion,runtime,ports,layers,session,snapshots,freezeByKind,store,clock,capabilityContextDigest`。`prepare` required `schemaVersion,startInput`，optional `signal`。`{status:"prepared",bootstrap}` 或 `{status:"rejected",error}`（无 `bootstrap` own-key）。bootstrap 八键 `schemaVersion,kind,receipt,sessionRef,idempotencyKey,compositionRef,receiptFingerprint,bootstrapDigest`；`kind="m3-start-bootstrap"`；`compositionRef` 与 `receipt.ref` 同一 `{kind,id,revision}`。closed-read：ordinary object、enumerable string data keys、无 symbol/inherited/accessor/explicit `undefined`。extra → `unknown_key` `/input/<utf16-min extra>`（factory throw frozen `createAgentResolutionError` POJO，`instanceof Error === false`，resolver/Store=0；prepare rejected 同 payload，extra keys 不进入 004 envelope）。missing 按声明序 factory `schemaVersion,runtime,ports,layers,session,snapshots,freezeByKind,store,clock,capabilityContextDigest` / prepare `schemaVersion,startInput` → `missing_field` `/input/<name>`。`schemaVersion` 不是整数 `1`（含 `-0`/`"1"`）→ `invalid_value` `/input/schemaVersion`。factory 已成功而 prepare `schemaVersion` 不等 → prepare `invalid_value` `/input/schemaVersion`。nested 004 deps 只在 prepare 由 004 校验。factory 捕获 object identity，可 bind `session.get`/`snapshots.inspect`/`clock.now`/ports/freeze；**禁止** bind/call `store.commit`；captured `store` 原样交给 `resolveStartInputV1`。`bootstrapDigest`：`limits=RESOLUTION_RECEIPT_FINGERPRINT_LIMITS`；`value={schemaVersion:1,kind:"m3-start-bootstrap",receiptRef:{kind,id,revision},sessionRef:{kind,id,revision},idempotencyKey,receiptFingerprint}`；`bytes=encodeCanonicalJsonValueV1({schemaVersion:1,value,limits}).bytes`；`bootstrapDigest=sha256Digest(UTF8("prologue-m3-start-bootstrap-v1\0")||bytes)` branded `` `sha256:${64 lowercase hex}` ``。`receiptRef` 即 `compositionRef`/`receipt.ref`。encode 失败（仅 committed 后计算）→ `AGENT_INPUT_INVALID` / `canonical_encode_failed` / `/input`。预像不含 prompt/layers/snapshots/绝对路径/receipt 对象。
- **稳定错误：** 既有 `AgentResolutionError` 八码。不发明 `BOOTSTRAP_*`。
- **Mock / 消费方：** focused `FX-ITEM-07-016`；必须调用真实 `resolveStartInputV1`。digest 复算用 kernel encoder + `sha256Digest` 或 `node:crypto`，不得只用生产 helper。后继 08-016 / 01-027。
- **版本：** `1`。改 method 闭集、factory keys、prepare keys、bootstrap 键、digest tag / preimage / branding、或把 factory 升到 core/public/composition 为 breaking。

## 3. Receipt schema and resolution state

```ts
type ResolutionState = "validating" | "freezing" | "committed" | "rejected";

interface AgentResolutionReceipt {
  ref: ExactRef<"agent-resolution-receipt">;
  sessionRef: ExactRef<"session">;
  state: "committed";
  executor: { kind: "default" } | { kind: "character"; ref: ExactRef<"character"> };
  skillRefs: readonly ExactRef<"skill">[];
  toolRefs: readonly ExactRef<"tool">[];
  mcpServerRefs: readonly ExactRef<"mcp-server">[];
  contextMountRefs: readonly ExactRef<"context-source">[];
  mode: AgentExecutionMode;
  budget?: AgentBudget;
  inputFingerprint: string;
  receiptFingerprint: string;
  schemaVersion: 1;
  // 后继切片 optional；WO-004 / CTR-008 不得写出这些键
  operationRef?: ExactRef<"operation">;
  modelReceiptRef?: ExactRef<"model-resolution-receipt">;
  refinement?: RefinementMode;
  modelReasoningEffort?: ModelReasoningEffort;
  sandboxMode?: SandboxMode;
  strategyResolutionRef?: ExactRef<"strategy-resolution">;
  runtimeCeilingHash?: string;
  parentCeilingHash?: string;
}

interface AgentTurnResolutionReceipt {
  ref: ExactRef<"agent-turn-resolution-receipt">;
  runRef: ExactRef<"agent-run">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  expectedRunRevision: number;
  turnIdempotencyKey: string;
  continuationFingerprint: string;
  effectiveModelReceiptRef: ExactRef<"model-resolution-receipt">;
  effectiveSkillRefs: readonly ExactRef<"skill">[];
  effectiveToolRefs: readonly ExactRef<"tool">[];
  effectiveMcpServerRefs: readonly ExactRef<"mcp-server">[];
  effectiveContextSourceRefs: readonly ExactRef<"context-source">[];
  effectiveMode: AgentExecutionMode;
  remainingBudgetCeiling: AgentBudget;
  runBaselineHash: string;
  receiptFingerprint: string;
  schemaVersion: 1;
}

interface VerifiedPreparedIntent {
  kind: "skill" | "tool";
  implementationRef: ExactRef<"skill"> | ExactRef<"tool">;
  canonicalArgsHash: string;
  preparedIntentFingerprint: string;
  expiresAt: string;
}

interface ResolutionExplanation {
  receiptRef: ExactRef<"agent-resolution-receipt">;
  selected: readonly { field: string; ref?: ExactRef<"character" | "model" | "skill" | "tool" | "mcp-server" | "context-source" | "permission-snapshot">; reasonCode: string }[];
  removed: readonly { field: string; ref?: ExactRef<"character" | "model" | "skill" | "tool" | "mcp-server" | "context-source" | "permission-snapshot">; reasonCode: string }[];
  runtimeCeilingHash: string;
  truncated: boolean;
  schemaVersion: 1;
}
```

`validating/freezing/rejected` 只作为内部 recovery facts；只有 `committed` receipt 可交给 ITEM-08。一次 resolution transaction 要么提交所有 exact refs/fingerprints，要么不发布任何 receipt；禁止 partial receipt。

上面的public/downstream projection刻意没有permission candidate/current字段。`permissionSnapshotRef` 与 `executionPermissionSnapshotRef` 已从 receipt 移除，不得写回。owner-scoped durable receipt record 另存 ITEM-12 可 exact-get 的 closed `permissionComposition`（CTR-ITEM-07-007 / §3.1）。不得从本 projection、raw `AgentStartInput` 或 ITEM-12 aggregate 反推 slot。

### 3.1 Authoritative composition locator 与 slot record（CTR-ITEM-07-007）

唯一 locator 固定为 committed `AgentResolutionReceipt.ref`（kind=`agent-resolution-receipt`，CTR-019）。不另建第二 composition receipt、mutable latest profile 或 caller digest。ITEM-12 composition resolver 只能用该 exact ref 读取 owner-scoped immutable slot record；不能接受 inline slot object、receipt fingerprint、profile 名称、permission hash 或 raw StartInput 来补齐 source。

**Canonical absent：** JSON `null`。七键全部 required，禁止省略。禁止字符串 `"absent"`、`{kind:"absent"}`、`undefined`、缺键。Skill 缺席也是 `null`，禁止用 `[]` 冒充 absent。`Object.is(value, null)` 为唯一合法缺席判定。

```ts
interface PermissionCompositionSlotsV1 {
  readonly schemaVersion: 1;
  readonly compositionRef: ExactRef<"agent-resolution-receipt">;
  readonly runtime: ExactRef<"runtime-permission-source">;
  readonly character: ExactRef<"character"> | null;
  readonly start: ExactRef<"agent-start-permission-source"> | null;
  readonly parent: null;
  readonly skill: readonly ExactRef<"skill">[] | null;
}
```

根闭集恰好七键，声明序=`schemaVersion,compositionRef,runtime,character,start,parent,skill`（canonical JSON 仍按 code-unit 排序后再编码）。`schemaVersion` leftover 钉数字 `1`（`Object.is(..., 1)`；拒绝 `"1"` 与 `-0`）。每个 present ExactRef 三键 `{kind,id,revision}`：`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`。禁止调用 `validateExactRef`。

| Slot | kind | cardinality | 本切片 project 值 | 以后填充（不改 locator kind / 不改七键名） |
|---|---|---|---|---|
| Runtime | `runtime-permission-source` | 1；禁止 `null` | leftover 钉 singleton mint（§下） | Runtime/profile current 可换同一 kind 的不同 `id`，字段名/kind 不变 |
| Character | `character` | 0..1 | 恒 `null`（含 `executor.kind==="character"`） | ITEM-18 contribution 就绪后可写 selected Character revision；不得 synthetic |
| Start | `agent-start-permission-source` | 0..1 | 恒 `null` | 有 Start permission override 时由 ITEM-07 mint 同 kind locator；caller 不交 digest |
| parent | 无 | 0 | leftover 钉 JSON `null` | root 永远 `null`；非 `null` 一律非法。child lineage 归 ITEM-17，不是本 DTO |
| Skill | `skill` | 0 或 1..64 | 恒 `null` | ITEM-20 mode contribution 就绪后写 dense `1..64` ExactRef 列表；`skillRefs` ≠ island |

**Runtime singleton mint（project leftover 钉；validate 接受任意合法 `runtime-permission-source` ExactRef）：**

```text
limits = RESOLUTION_RECEIPT_FINGERPRINT_LIMITS
bytes = encodeCanonicalJsonValueV1({
  schemaVersion: 1,
  value: { schemaVersion: 1, selected: "runtime-default" },
  limits
}).bytes
runtime = {
  kind: "runtime-permission-source",
  id: sha256Hex(UTF8("prologue-runtime-permission-source-v1\0") || bytes),
  revision: 1
}
```

`selected` 只出现在 mint 预像，不出现在七键 DTO。不得用 profile 名称、registry latest、caller digest 或 `runtime-instance` 代替。`runtime-permission-source` 与 `agent-start-permission-source` 不是 Admin kind、不另开 AtomicStore row；身份只活在本 composition record（owner-derived）。

**Skill 若 present：** dense `1..64`；每员 kind=`skill`；按 `(kind,id code-unit,revision numeric)` 升序；同 triple 重复或同 id 不同 revision → `RESOLUTION_RECEIPT_INVALID`。空数组非法。

**Digest（给 ITEM-12 composition binding 的 contentDigest，不写进 public receipt）：**

```text
digest = sha256Digest(
  UTF8("prologue-permission-composition-slots-v1\0")
  || encodeCanonicalJsonValueV1({ schemaVersion: 1, value: slots, limits }).bytes
)
```

`sourceVersion` 字面 `permission-composition-slots-v1` 供 12 consume；本条不实现 12 snapshot preimage。

**Persist / get：** durable `AgentResolutionDurableRecordV1.permissionComposition` 必填。`receiptFingerprint` 与 public receipt **不含** slots / snapshot ref。`getPermissionCompositionSlotsV1`：先 019 校验 `{schemaVersion,compositionRef}` → AtomicStore `kind="agent-resolution-receipt"` `id=compositionRef.id` → Domain 校验 `permissionComposition` → 记录内 `compositionRef` 必须与请求三键全等，且 `compositionRef.revision === receipt.ref.revision`。缺字段 / 缺 row / 不匹配 → `RESOLUTION_RECEIPT_INVALID`。旧无 slot 的 row fail closed，不迁移。

**12 consume 映射（只冻读入形状；禁止本条实现 `issue`）：** `character/skill === null` → `islands.character/skill = []`；`start === null` → `startInputOverride = null`；`parent === null` → snapshot `parent = null`；无 `subagent` 键 → `islands.subagent = []`。extra `subagent` / `islands` / snapshot 键非法。18/20 以后填充同名字段时，12 再 exact-get contribution；本切片 explicit absent，使 12 可对空 island 签发 candidate，而不等待 Character/Skill CRUD。

Host physical fact、hard-deny、rule layer bytes/hash 仍归 ITEM-12 及其 source owners。permission candidate 完全移出 `AgentResolutionReceipt`：ITEM-12 只接受 composition locator 并返回一个 `ExactRef<"permission-snapshot">` candidate。ITEM-08 仍是 root current 唯一 writer；exact attach/replace/read Port 不在本条。root candidate parent 必须 absent。public input / receipt projection / Operation 不得提供 composition 或 candidate。

## 4. Deterministic merge

1. Runtime defaults 建立最大候选集合。
2. Character 只提供 model/capability/memory defaults；显式 Start 值可以替换业务选择，但仍受 Runtime/Host ceiling。
   执行配置的合并顺序为 Character defaults → 显式 Start/spawn selection → Runtime standard defaults → parent ceiling → Host/Policy ceiling；后三层只能收紧。
3. `toolDenylist`、Host unavailable、hard deny、parent/Skill/Subagent ceiling 为单调排除；任何 allowlist 不得恢复已排除项。
4. Tool/Skill/MCP/ref list 先按 `(kind,id,revision)` 去重，再按该 tuple 稳定排序；同 id 多 revision 同时出现为 `RESOLUTION_AMBIGUOUS`。
5. permission source/profile selection、mode、budget 取最窄交集；Character 缺省产生 `{kind:"default"}` metadata，不生成 durable Character。最终permission aggregate/content/hash由ITEM-12生成，不进入ITEM-07 reducer。Start 求交的 replace/narrow 字段矩阵由 CTR-ITEM-07-003 §1.3.2 冻结。
6. 所有 registry snapshots 必须来自一个已证明的 freeze boundary；任一 CAS 失败整体重试一次或返回 `REF_STALE`，不得拼接新旧 revision。
7. `refinement` 缺省解析为 `on` 并绑定 ITEM-01 `standard` refinement strategy；`off` 只关闭可替换的验证策略，不关闭 Policy、Effect、Pending、receipt 或硬安全边界。

## 5. Errors and versioning

所有 error 遵循 ITEM-02 `PrologueErrorShape`，safeContext 仅允许 `ref.kind/id/revision`、字段名、limit、state 和 reason code。prompt、Character prompt、canonical args、secret、auth、裸路径不进入 receipt/error/event。

新增可选 start 字段只有在默认不扩大 capability 时可兼容；修改 merge precedence、refinement 默认值、continue allowlist、hash algorithm、receipt required field、composition locator/current owner、owner derivation、exact kind、CTR-001 allowlist/list-budget bound/fingerprint prefix 或禁止集是 breaking Contract change。向`AgentResolutionReceipt`或 Start/Continue input 重新加入任何permission candidate/current ref、让caller提交composition/candidate digest或让ITEM-07/12写root current均属security-breaking。`schemaVersion: 1` 进入 Start/Continue 以及 dual snapshot 字段从 receipt 移除，均发生在尚无已发布 wire row 之前，故仍处于 schema `1` 设计收敛；若发现真实 consumer 或 persisted row，必须停止并做 breaking compatibility review。兼容层可读 underscore kind，但 canonical output 永远 lower-kebab。
