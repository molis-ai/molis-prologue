# WO-ITEM-05-006 Product Function definition 与 Admin

> 本文件是本 Work Order 的唯一技术需求书。执行者只读取本页与第 2.2 节列出的 accepted source；不得从后置 prepare/run、历史 SDK、产品 consumer、聊天记录或未验收实现补猜 definition、repository、error、state 或恢复语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-006` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 设计 blockers | `无`；`WO-ITEM-03-009-B done / accepted`已交付owner/path/union/gates |
| 执行 blockers | `无`；WO-004、WO-005与WO-ITEM-03-009-B declaration source均已`done / accepted` |
| 验收结论 | final Sol review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；第7.4节G1～G6全绿，focused `19/19` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | `CTR-ITEM-05-004` / `BEH-ITEM-05-007` |
| Definition / Admin protocol | `1` / `1` |

**验收裁决：ACT-006 准确为 `ready / done`，final Sol review=`ACCEPT`。** 四文件allowlist已实现，第7.4节G1～G6全绿且focused `19/19`。独立切片 [`WO-ITEM-05-006-D`](./WO-ITEM-05-006-D.md) 已验收 `retryOverrides` 元素三字面。本页状态不变。不得把 007 整页标 ready。第 3～8 节已冻结 Product Function definition compiler、Admin service、repository Port、Contract reference truth、状态、错误、并发、取消、超时、崩溃恢复、Mock、消费者、版本、四文件 allowlist、test-local closed fixture、cases、mutants 与 direct gates。no-op correction选择repository exact-current reducer：public input不加fingerprint，application不pre-read/cache，compiled replacement经一次`repository.update`进入同一CAS/reference owner linearization。final review correction另冻结最窄role-bearing Contract guard rejection、delete reference digest重算、repository success/rejection hostile reflection fail-reconcile、bounded field parser以及真实消费30 cases/18 executable mutants的FX-014 runner；这些都是原Contract内的闭合修正，不扩大public facade、Host adapter或四文件allowlist。跨Item `StructuredMode` owner/path/union/source已由`WO-ITEM-03-009-B done / accepted`交付，WO-004/005也已accepted；本页不等待后置runtime。旧稿要求的普通 source SHA、文档 pin、evidence manifest、模型绑定、ITEM-04 dispatch guard、ITEM-03 resolution implementation与跨行 Host transaction均不是本 Action 的直接开工条件。

## 0. 已关闭的设计缺口与最短执行解锁顺序

| ID | design resolution | 唯一 owner | source execution | machine unlock |
|---|---|---|---|---|
| `BLOCK-05-006-D1`（design/execution gate closed） | `WO-ITEM-03-009-B`已交付唯一source `packages/sdk/src/model/domain/model-input.ts`、named `export type StructuredMode`、三variant exact union、两文件allowlist和direct gates；ITEM-05只type-import，不再猜path或复制union | ITEM-03 shared declaration owner；ITEM-05只做type-only consumer | WO-009-B exact source/test已`done / accepted`；不要求ModelCall/resolution/Provider/validator | unlock已满足；gate 1确认named export，本页strict gate消费同一path |

已满足的解锁事实：

1. ITEM-03 `WO-ITEM-03-009-B`最小 declaration correction已`done / accepted`；不得要求后置 Model resolution、ModelCall、resource resolver、Provider codec或dispatch fence。
2. WO-004与WO-005已经`done / accepted`，不再构成执行门。
3. 本页实现前已为`ready / ready`；执行者按顺序运行gate 1与strict source gate，只做source确认，不重开本页设计。
4. 产品实现只修改第5.3节四个文件。

当前不存在其他设计 blocker。特别地：

- `WO-ITEM-03-008` 的 capability requirement/resolution不是 ACT-006 前置；definition只保存当前 CTR-004 已冻结的 `modelSelection`，purpose variant的 `requirementsFingerprint`是 bounded opaque digest，真正 resolution归后置 WO-007/008。
- `WO-ITEM-04` 的 Operation/Attempt/dispatch fence不是 Admin 前置；ACT-006不创建、冻结或执行 Operation。
- ITEM-06 `WO-001～005` 已 `done / accepted`。本 Action通过窄 repository Port消费 Admin/frozen-compatible行为，不在本页创建 generic ledger、Host transaction或第二 Store owner。
- Contract reference add/remove/delete linearization由同一个 injected `ProductFunctionRepositoryPortV1` Contract 负责；本 Action不声称四文件中交付真实 Host adapter，也不以 scripted repository冒充跨进程 durability。

## 1. 功能与目标

### 1.1 唯一 outcome

交付 Product Function definition 与其 application-level Admin boundary：

```text
closed ProductFunctionDefinition
→ compileProductFunctionDefinitionV1（pure Domain）
→ exact refs / descriptor / model policy / limits / canonical fingerprint
→ ProductFunctionAdminServiceV1
→ injected ProductFunctionRepositoryPortV1
→ Function row + Contract reference truth 的唯一 repository linearization
→ immutable active snapshot / stable page / tombstone receipt
```

App可以用 exact input/output Contract revisions、PromptBuilder descriptor、model selection、structured mode、timeouts、budget、result policy与允许重试的字段定义一个 finite Product Function。Definition可管理不等于可执行：Admin不检查builder是否已attach，也不读取Model/purpose当前状态。WO-007在 prepare 时才冻结并证明 Function、Contract、builder与model facts。

### 1.2 用户可观察结果

- create/update在 repository I/O 前完成 closed definition compile；非法值与rename为零repository call。same-semantic update经恰好一次`repository.update`，由exact-current reducer durable reject；Function row、Contract relation与Clock call/write为0。
- same semantic definition不受object insertion order影响；returned definition/snapshot递归 detached/frozen，caller后续mutation不改变 durable request或结果。
- get只认caller exact ref；update/delete只认exact revision与CAS；list只消费一个repository page，不追latest、不自动补页。
- update public input保持`ref,expectedRevision,replacement,idempotencyKey`；不要求caller提供current fingerprint，也不为no-op增加prior get/cache/second Store。
- Function create/update/delete与其input/output Contract reference set由同一repository Port线性化；Contract delete与Function relation mutation不能双方成功并留下悬挂引用。
- PromptBuilder descriptor只作为持久化identity；callback、attachment receipt/use lease、runtime ID不进definition。
- Function update/delete不改变已经由后置流程冻结的旧exact snapshot；新调用必须显式使用新ref，绝不silent latest。

### 1.3 明确非目标

- 不attach/resolve/call PromptBuilder，不读取callback property，不处理builder throw/timeout/cancel/output。
- 不解析或执行Model selection，不读取Model/purpose catalog，不声明capability requirement，不做fallback。
- 不验证Function input/output instance，不调用semantic validator，不创建Operation/Attempt/Event/ResultResource。
- 不实现Tool/MCP/Agent loop/任意外部effect，不保存App repository/entity、product schema、prompt、draft/view/status UI对象。
- 不实现generic Admin algorithm、AtomicStore/Clock/Host adapter、第二ledger/cursor/reference index、Map/mutex/latest cache或background retry；不新增public current/expected fingerprint，不以prior read规避repository exact-current reducer。
- 不新增public facade/package export/API report/example/dependency/lockfile、artifact/evidence/checksum目录或VENDOR登记。

### 1.4 Adeptify迁移 / 借鉴边界

| 分类 | 裁决 |
|---|---|
| 迁移 | 不直接复制源码。Adeptify `product-function.ts` 以process `Map`/registration tail管理descriptor/handle，并把callback与run orchestration放在同一registry，不符合Prologue exact Admin/Port/single-owner边界 |
| 借鉴 | 保留typed input/output Contract、request builder descriptor、structured output、typed result只能来自Function validation链，以及definition与process callback分离的用户结果 |
| partial | Adeptify 的`define/get/list`、same-definition retry、revision identity与durable descriptor可作为行为oracle；其`purpose`文案、request object、operation Map、random ID、retry与session/model execution不迁入ACT-006 |
| greenfield | closed compiler、domain-separated fingerprint、exact CAS/idempotency/cursor、Contract reference truth Port、safe error/redaction、embedded FX-014与mutant matrix均为Prologue-owned |

本 Action不复制Adeptify源文件、fixture或prompt，无需VENDOR登记。ITEM-30若以后选择vendor-in，必须单独登记exact revision/path/license/destination，不反向改变本页Contract。

## 2. 必要背景与系统边界

### 2.1 唯一 owner

- ITEM-05 ACT-006唯一拥有 Product Function definition compiler、Admin application control与窄repository Contract。
- WO-001唯一拥有 `JsonSchema`/Contract compiler；ACT-006只保存 exact Contract refs，不解析第二套schema。
- WO-005唯一拥有 PromptBuilder descriptor compiler与callback lifecycle；ACT-006只调用descriptor compiler，不取得registry。
- ITEM-03唯一拥有 `StructuredMode` declaration；ACT-006只type-import。Model selection在Admin只做closed lexical validation，resolution/use归后置owner。
- ITEM-06唯一拥有generic Admin/freeze primitives；`ProductFunctionRepositoryPortV1`必须由具体Runtime composition适配它们及同一Contract relation truth。
- WO-004 Contract Admin注入的`ContractReferenceTruthPortV1`与本repository必须来自同一truth owner；ACT-006不实现第二reference index。

No-op设计只在以下三案中裁决，B为冻结方案：

| 方案 | 裁决 | 原因 |
|---|---|---|
| A caller expected fingerprint | reject | 扩大public update input并迫使普通caller先持有snapshot/fingerprint；仍需repository CAS处理并发，且local rejection不能形成durable key terminal |
| B repository exact-current reducer | **accept** | current Function row、CAS、idempotency ledger与Contract relation本就属于同一repository owner；复用ITEM-06 accepted `ADMIN_INPUT_INVALID` rejected-r1，不新增public field/read/cache/Store |
| C application prior read | reject | 需要`get + update`两次Port call，引入TOCTOU与新的error precedence；违反single writer与本页no latest/pre-read边界 |

B不要求ACT-006四文件实现Host adapter；它冻结`ProductFunctionRepositoryPortV1`的atomic behavior，focused
double验证同一Contract，production composition后续必须把该Port接到已有generic mutation/relation owner。

### 2.2 Direct source table

| source | 状态 | 本任务消费的exact fact |
|---|---|---|
| `packages/sdk/src/function/domain/contract.ts` | WO-001 `done / accepted` | `ContractDefinition`与compiler identity；ACT-006只引用exact Contract ref，不deep importschema engine |
| `packages/sdk/src/function/application/contract-admin.ts` | WO-004 `done / accepted` | `DefinitionMutationReceipt<"product-function">` public-shaped tombstone receipt |
| `packages/sdk/src/function/ports/contract-repository.ts` | WO-004 `done / accepted` | `ContractReferenceTruthPortV1`；Function repository须实现同一Contract reference truth，不建second index |
| `packages/sdk/src/function/domain/prompt-builder.ts` | WO-005 `done / accepted` | `PromptBuilderDescriptorV1`、`compilePromptBuilderDescriptorV1`；callback/registry不import |
| `packages/sdk/src/model/domain/model-input.ts` | WO-ITEM-03-009-B `done / accepted` | named type-only `StructuredMode`；exact union为shared Contract当前三variant；ITEM-05 import path固定 |
| `packages/sdk/src/kernel/identity.ts` | accepted | `ExactRef`唯一declaration |
| `packages/sdk/src/kernel/sha256.ts` | accepted | `sha256Digest(Uint8Array)`唯一sync SHA helper |
| `packages/sdk/src/kernel/admin/exact-ref.ts` | ITEM-06 WO-001 accepted | exact-ref validation/canonical bytes；不复制ref grammar |
| `packages/sdk/src/kernel/admin/errors.ts`、`packages/sdk/src/kernel/runtime-error.ts` | accepted | 只识别closed branded generic/Host error；raw throw不透传 |
| `packages/sdk/src/kernel/admin/freeze-service.ts` | ITEM-06 WO-005 accepted | future WO-007能冻结本registration的exact Function snapshot；本Admin method call count固定0 |

本页不建立普通source checksum、document pin、全树snapshot、zero-drift或独立evidence gate。开工时只核对path/export/signature与direct predecessor状态。任一source缺失或signature漂移，产品diff为0，由表中owner做最小修订；不得写local alias/shim或扩大allowlist。

### 2.3 完整调用链与consumer

```text
App adapter
→ future ProductFunctionApi（WO-013）
→ ProductFunctionAdminServiceV1（本Action application）
→ compileProductFunctionDefinitionV1（本Action Domain）
→ ProductFunctionRepositoryPortV1（本Action Port）
   ├─ concrete Function Admin registration / ITEM-06 primitives（Runtime composition）
   └─ same Contract reference truth injected into WO-004 Contract Admin
→ Host storage/clock/cursor truth
→ active snapshot / page / delete receipt

future WO-007 only:
exact ProductFunctionSnapshot
→ ITEM-06 frozen bundle/use seam
→ exact Contract/model/attachment resolution
→ prepare Operation（Provider call 0）
```

直接消费者：WO-007 prepare、WO-008 run读取frozen policy、WO-010 retry读取`retryOverrides`、WO-013 public facade，以及ITEM-07/08/27/30的public callers。消费者不得deep import repository、compiler internal result或Contract reference truth handle。

## 3. 架构位置与调用链

### 3.1 `function/domain/product-function.ts`

`StructuredMode`的唯一import path已由ITEM-03 owner冻结；其余imports固定。该文件只导出以下surface，不预建prepare/run/public types：

```ts
import type { ExactRef } from "../../kernel/identity.js";
import type { StructuredMode } from "../../model/domain/model-input.js";
import type { PromptBuilderDescriptorV1 } from "./prompt-builder.js";

export type ProductFunctionResultPolicy =
  | Readonly<{ kind: "inline_bounded"; maxEncodedBytes: number }>
  | Readonly<{ kind: "resource"; mediaType: string; maxBytes: number }>;

export interface ProductFunctionDefinition {
  readonly functionId: string;
  readonly inputContractRef: ExactRef<"contract">;
  readonly outputContractRef: ExactRef<"contract">;
  readonly promptBuilder: PromptBuilderDescriptorV1;
  readonly modelSelection:
    | Readonly<{ kind: "exact"; modelRef: ExactRef<"model"> }>
    | Readonly<{
        kind: "purpose";
        purpose: string;
        requirementsFingerprint: `sha256:${string}`;
      }>;
  readonly structuredMode: StructuredMode;
  readonly timeouts: Readonly<{
    builderMs: number;
    modelTotalMs: number;
    validatorMs: number;
    operationTotalMs: number;
  }>;
  readonly budget: Readonly<{
    maxOutputTokens?: number;
    maxCostMicros?: bigint;
  }>;
  readonly resultPolicy: ProductFunctionResultPolicy;
  readonly retryOverrides: readonly ("timeouts" | "budget" | "model_selection")[];
}

export interface ProductFunctionContractReferenceV1 {
  readonly contractRef: ExactRef<"contract">;
  readonly roles: readonly ("input" | "output")[];
}

export interface CompiledProductFunctionDefinitionV1 {
  readonly definition: ProductFunctionDefinition;
  readonly definitionCanonicalJson: string;
  readonly definitionFingerprint: `sha256:${string}`;
  readonly contractReferences: readonly ProductFunctionContractReferenceV1[];
  readonly contractReferenceDigest: `sha256:${string}`;
  readonly canonicalUtf8Bytes: number;
}

/** Internal domain helper；不从future public facade导出。 */
export function productFunctionContractReferenceDigestV1(
  references: readonly ProductFunctionContractReferenceV1[],
): `sha256:${string}`;

export type ProductFunctionDefinitionIssueCodeV1 =
  | "FUNCTION_DEFINITION_INVALID"
  | "FUNCTION_ID_INVALID"
  | "FUNCTION_INPUT_CONTRACT_REF_INVALID"
  | "FUNCTION_OUTPUT_CONTRACT_REF_INVALID"
  | "PROMPT_BUILDER_DESCRIPTOR_INVALID"
  | "FUNCTION_MODEL_SELECTION_INVALID"
  | "FUNCTION_STRUCTURED_MODE_INVALID"
  | "FUNCTION_STRUCTURED_OUTPUT_CONTRACT_MISMATCH"
  | "FUNCTION_TIMEOUT_INVALID"
  | "FUNCTION_BUDGET_INVALID"
  | "FUNCTION_RESULT_POLICY_INVALID"
  | "FUNCTION_RETRY_OVERRIDE_INVALID"
  | "FUNCTION_DEFINITION_TOO_LARGE";

export interface ProductFunctionDefinitionErrorV1 extends Error {
  readonly code: "FUNCTION_INVALID";
  readonly retry: "never";
  readonly recovery: "fix_input";
  readonly issueRefs: readonly [Readonly<{
    code: ProductFunctionDefinitionIssueCodeV1;
    path: string;
  }>];
}

export function compileProductFunctionDefinitionV1(
  input: unknown,
): CompiledProductFunctionDefinitionV1;
```

`requirementsFingerprint`不是capability proof、catalog lookup key或caller authorization；这里只接受opaque lowercase SHA-256。后置resolution必须自行取得对应requirement truth并验证digest，不能把本字段单独当allow。

### 3.2 `function/ports/function-repository.ts`

```ts
import type { StablePage } from "../../host/contract.js";
import type { ExactRef } from "../../kernel/identity.js";
import type { ContractReferenceTruthPortV1 } from "./contract-repository.js";
import type {
  CompiledProductFunctionDefinitionV1,
  ProductFunctionContractReferenceV1,
} from "../domain/product-function.js";
import type { ProductFunctionSnapshot } from "../application/function-admin.js";

export interface ProductFunctionRepositoryFilterV1 {
  readonly schemaVersion: 1;
  readonly inputContractRef: ExactRef<"contract"> | null;
  readonly outputContractRef: ExactRef<"contract"> | null;
}

export interface ProductFunctionRepositoryWriteResultV1 {
  readonly snapshot: ProductFunctionSnapshot;
  readonly commandFingerprint: `sha256:${string}`;
  readonly changedFieldsDigest: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
  readonly contractReferenceDigest: `sha256:${string}`;
}

export interface ProductFunctionRepositoryDeleteResultV1 {
  readonly previousRef: ExactRef<"product-function">;
  readonly tombstoneRef: ExactRef<"product-function">;
  readonly commandFingerprint: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
  readonly removedContractReferences: readonly ProductFunctionContractReferenceV1[];
  readonly contractReferenceDigest: `sha256:${string}`;
}

export type ProductFunctionContractGuardRejectionV1 = Error & Readonly<{
  readonly code:
    | "PRODUCT_FUNCTION_CONTRACT_GUARD_UNAVAILABLE"
    | "PRODUCT_FUNCTION_CONTRACT_GUARD_DIRECTION_MISMATCH";
  readonly role: "input" | "output";
  readonly contractRef: ExactRef<"contract">;
  readonly retry: "never";
  readonly recovery: "fix_input";
}>;

export interface ProductFunctionRepositoryPortV1
  extends ContractReferenceTruthPortV1 {
  create(input: Readonly<{
    resourceId: string;
    compiled: CompiledProductFunctionDefinitionV1;
    idempotencyKey: string;
  }>): Promise<ProductFunctionRepositoryWriteResultV1>;
  update(input: Readonly<{
    ref: ExactRef<"product-function">;
    expectedRevision: number;
    replacement: CompiledProductFunctionDefinitionV1;
    idempotencyKey: string;
  }>): Promise<ProductFunctionRepositoryWriteResultV1>;
  delete(input: Readonly<{
    ref: ExactRef<"product-function">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<ProductFunctionRepositoryDeleteResultV1>;
  get(ref: ExactRef<"product-function">): Promise<ProductFunctionSnapshot>;
  list(input: Readonly<{
    filter: ProductFunctionRepositoryFilterV1;
    limit: number;
    cursor?: string;
  }>): Promise<StablePage<ProductFunctionSnapshot>>;
}
```

Port Contract而非本Action Host实现必须保证：

- create在同一linearization中验证input Contract active+direction=`input`、output active+direction=`output`，写Function revision 1并add normalized references；任一失败all zero。
- update在同一ledger-first linearization中复验Function exact revision和old reference digest，并在任何Contract truth/relation/Clock或Function row write前比较current/replacement `definitionFingerprint`。fingerprint相同则generic exact-current reducer产生durable rejected terminal；不相同才写N+1并应用old→new relation delta；无temporary dangling/double-count窗口。
- delete在同一linearization中tombstone Function并remove definition references；已有frozen bundle不是active reference，旧bundle行为沿ITEM-06 `preserve_frozen_snapshot`。
- `inspect/commitTombstone`正是WO-004 Contract Admin注入的same truth。Function relation add先赢时Contract delete为in-use；Contract tombstone先赢时Function mutation失败；不能双方success。
- Port可由Memory/scripted double实现behavior测试，但生产composition必须由真实domain repository/Host adapter提供；ACT-006的四文件不冒充这项durability证据。

Contract missing/tombstoned或direction mismatch只使用上面的role-bearing closed rejection；它是Function
repository对同一Contract truth的窄语义投影，不替代或复制generic Admin error owner。Own keys exact为
`message,stack,code,role,contractRef,retry,recovery`，prototype exact `Error.prototype`，全部data descriptor
non-configurable/non-writable，`message===code`、`stack=undefined`且整图frozen。`role=input`的`contractRef`
必须exact等于compiled input ref，`role=output`必须exact等于compiled output ref；即使两者是同一exact ref，
application也只按`role`决定public issue。code/ref/role、descriptor或cross-link malformed，以及generic
`ADMIN_INPUT_INVALID`携带Contract ref，统一`RECONCILIATION_REQUIRED`。其他CAS/not-found/in-use/key/cursor/
Host错误继续复用accepted generic channel；no-op仍只使用下一段的factory-origin `ADMIN_INPUT_INVALID`。

`update`的no-op error channel exact冻结如下：repository内层reducer返回closed
`{ outcome: "rejected", error: AdminError("ADMIN_INPUT_INVALID") }`，shared mutation owner写
`rejected-r1`后，Port Promise以factory-origin closed `ADMIN_INPUT_INVALID / never / fix_input`拒绝；Port不返回
`ProductFunctionRepositoryWriteResultV1`、N+1 snapshot或mutation receipt。Application只接受该safe branded
projection并映射为`FUNCTION_INVALID / never / fix_input`，`issueRefs` exact为
`[{ code: "FUNCTION_ADMIN_INPUT_INVALID", path: "/replacement" }]`。foreign、forged、malformed rejection和
unknown commit不按message/name当no-op，统一`RECONCILIATION_REQUIRED`。

首次no-op调用计数固定为application compiler 1、`repository.update` 1、repository exact-current Function
read 1、Contract truth/relation 0、Function row commit 0、Clock 0；durable mutation ledger可写唯一
`rejected-r1`，不计作Function row。same key/same command replay时application仍调用`repository.update`一次，
但只读terminal ledger；Function read、reducer、Contract truth/relation、Function row commit与Clock相对首次
checkpoint的增量全为0。same key/different command在Function read/reference/Clock前为
`IDEMPOTENCY_CONFLICT`。

### 3.3 `function/application/function-admin.ts`

```ts
import type { StablePage } from "../../host/contract.js";
import type { ExactRef } from "../../kernel/identity.js";
import type { DefinitionMutationReceipt } from "./contract-admin.js";
import {
  compileProductFunctionDefinitionV1,
  productFunctionContractReferenceDigestV1,
  type ProductFunctionDefinition,
} from "../domain/product-function.js";
import type { ProductFunctionRepositoryPortV1 } from "../ports/function-repository.js";

export interface ProductFunctionSnapshot {
  readonly ref: ExactRef<"product-function">;
  readonly definition: ProductFunctionDefinition;
  readonly fingerprint: `sha256:${string}`;
  readonly state: "active";
}

export interface ProductFunctionCreateInput {
  readonly definition: ProductFunctionDefinition;
  readonly idempotencyKey: string;
}

export interface ProductFunctionUpdateInput {
  readonly ref: ExactRef<"product-function">;
  readonly expectedRevision: number;
  readonly replacement: ProductFunctionDefinition;
  readonly idempotencyKey: string;
}

export interface ProductFunctionDeleteInput {
  readonly ref: ExactRef<"product-function">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface ProductFunctionListInput {
  readonly inputContractRef?: ExactRef<"contract">;
  readonly outputContractRef?: ExactRef<"contract">;
  readonly limit: number;
  readonly cursor?: string;
}

export interface ProductFunctionAdminServiceV1 {
  create(input: ProductFunctionCreateInput): Promise<ProductFunctionSnapshot>;
  update(input: ProductFunctionUpdateInput): Promise<ProductFunctionSnapshot>;
  delete(input: ProductFunctionDeleteInput):
    Promise<DefinitionMutationReceipt<"product-function">>;
  get(ref: ExactRef<"product-function">): Promise<ProductFunctionSnapshot>;
  list(input: ProductFunctionListInput): Promise<StablePage<ProductFunctionSnapshot>>;
}

export function createProductFunctionAdminServiceV1(input: Readonly<{
  repository: ProductFunctionRepositoryPortV1;
}>): ProductFunctionAdminServiceV1;
```

Factory与所有method input都必须是ordinary plain closed own-enumerable data；optional只允许own property真实absent，explicit `undefined`拒绝。Service与success/error projection递归frozen，不保留caller或repository alias。

## 4. 技术逻辑

### 4.1 Closed field rules 与 bounds

| field | exact rule |
|---|---|
| outer definition | keys exact为shared `ProductFunctionDefinition`十项；拒绝missing/extra/symbol/inherited/accessor/class/array/Proxy trap/explicit undefined/cycle/coercion；只沿十个accepted field及其固定深度读取，不做whole-graph cycle prewalk |
| `functionId` | UTF-8 `1..128` bytes；exact `^[a-z][a-z0-9]*(?:[._:-][a-z0-9]+)*$` |
| Contract refs | kind=`contract`；id沿用stable id；revision integer `1..2147483647`；input/output允许同exact ref |
| `promptBuilder` | 只调用WO-005 `compilePromptBuilderDescriptorV1`；不得复制descriptor compiler或接受旧三字段shape |
| exact model | keys exact `kind,modelRef`；kind=`exact`；model ref exact kind=`model`、revision `1..2147483647` |
| purpose model | keys exact `kind,purpose,requirementsFingerprint`；purpose UTF-8 `1..64`、`^[a-z0-9]+(?:[._:-][a-z0-9]+)*$`；fingerprint exact lowercase SHA-256 |
| structured mode | `none` keys exact `kind`；其他variant keys exact `kind,outputContract`；outputContract必须field-by-field等于definition `outputContractRef` |
| `builderMs`,`validatorMs` | positive integer `1..30000` |
| `modelTotalMs` | positive integer `1..600000` |
| `operationTotalMs` | positive integer `1..900000`且分别不小于builder/model/validator；不要求phase sum小于total |
| `maxOutputTokens` | absent或integer `1..2147483647` |
| `maxCostMicros` | absent或bigint `1n..9223372036854775807n`；不接受number/string |
| inline result | keys exact `kind,maxEncodedBytes`；integer `1..65536` |
| resource result | keys exact `kind,mediaType,maxBytes`；maxBytes integer `1..2147483648`；media type lowercase、无参数、UTF-8 `3..255`、regex `^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$` |
| retry overrides | dense array length `0..3`，无重复，只能按`timeouts,budget,model_selection`相对顺序出现；compiler不排序caller array |
| canonical bound | definition canonical UTF-8 bytes `1..32768` |

String必须well-formed Unicode；number必须finite safe integer且非`-0`。Compiler在任何SHA或repository call前完成detached copy。Definition没有递归合法成员，因此cycle随对应bounded field的closed-shape检查拒绝；禁止在outer shape之前递归遍历extra/caller graph，避免深额外字段导致无界工作或把user invalid误投影为source invariant。ECMAScript没有portable live Proxy识别；extension/IPC/Host owner必须先bounded decode/copy，不把Proxy直接交给Domain。

### 4.2 Validation precedence 与 error

每次只抛第一个issue，顺序固定：

1. outer plain/closed shape；
2. 字段顺序 `functionId,inputContractRef,outputContractRef,promptBuilder,modelSelection,structuredMode,timeouts,budget,resultPolicy,retryOverrides`；
3. nested字段按第3.1节声明顺序，array index升序；
4. primitive lexical/range与upstream PromptBuilder descriptor issue；
5. cross-field structured output equality → operation timeout comparisons；
6. retry duplicate/order；
7. canonical byte limit。

`ProductFunctionDefinitionErrorV1.message` exact为`FUNCTION_INVALID`；enumerable keys exact `code,retry,recovery,issueRefs`，issue array长度1。`name/message` non-enumerable，`stack=undefined`，无cause/causeRef、actual value、definition fragment、descriptor text、path、secret或absolute filesystem path。Error及nested issue冻结。

Repository阶段Contract缺失/方向错误使用application-safe issue：

- input absent/tombstoned：`FUNCTION_INPUT_CONTRACT_UNAVAILABLE /inputContractRef`
- output absent/tombstoned：`FUNCTION_OUTPUT_CONTRACT_UNAVAILABLE /outputContractRef`
- input direction mismatch：`FUNCTION_INPUT_CONTRACT_DIRECTION_MISMATCH /inputContractRef`
- output direction mismatch：`FUNCTION_OUTPUT_CONTRACT_DIRECTION_MISMATCH /outputContractRef`

四者统一public `FUNCTION_INVALID / never / fix_input`，不回显Contract ref或current direction。
它们只由第3.2节role-bearing guard rejection映射。Application必须先验证closed shape、exact role/ref
cross-link，再按role选择issue；相同input/output exact ref不得以“先匹配input”的顺序猜失败角色。

### 4.3 Canonical JSON 与 fingerprints

`UTF8`无BOM；`FRAME(x)`为4-byte unsigned big-endian length + bytes。Exact-ref bytes只调用ITEM-06 accepted canonical exact-ref helper；SHA只调用ITEM-02 accepted `sha256Digest`。

Definition canonical projection使用fixed key order，不依赖object insertion order、locale或`toJSON`：

```text
functionId,inputContractRef,outputContractRef,promptBuilder,modelSelection,
structuredMode,timeouts,budget,resultPolicy,retryOverrides
```

Nested order按第3.1节声明。Optional budget字段在canonical projection中总存在：absent `maxOutputTokens`写`null`，absent `maxCostMicros`写`null`；present bigint写base-10 JSON string（例如`"1234"`），returned definition仍保留bigint。Array保持accepted order。

```text
definitionFingerprint = SHA256(
  UTF8("prologue-product-function-definition-v1\0")
  || FRAME(UTF8(definitionCanonicalJson))
)

contractReferenceEntry =
  UTF8("prologue-product-function-contract-reference-v1\0")
  || FRAME(canonicalExactRefBytes(contractRef, "contract"))
  || FRAME(UTF8(fixedJson(roles)))

contractReferenceDigest = SHA256(
  UTF8("prologue-product-function-contract-reference-set-v1\0")
  || FRAME(contractReferenceEntry[0])
  || ...
)
```

Reference set按Contract id的UTF-16 code-unit顺序、再revision numeric排序。不同exact refs分别产生`["input"]`或`["output"]`；相同exact ref合并成一项`["input","output"]`。Caller order不参与。任一ref/role变化必须改变digest。

### 4.4 Application control order

- create：closed wrapper → compile definition → idempotency key → repository.create once → validate returned snapshot/ref/id/fingerprint/reference digest → detached projection。
- update：wrapper → Function exact ref → expected revision equality → compile replacement → `replacement.functionId===ref.id` → repository.update once。Application不拥有current fingerprint，禁止pre-get/cache/local no-op比较；repository先按ledger/key replay规则处理，再在exact-current revision fence内比较fingerprint。no-op走第3.2节durable rejection映射；非no-op才返回N+1并由application验证all cross-links。
- delete：wrapper → exact ref → expected equality → repository.delete once → validate previous/tombstone revision、command/ref/receipt/reference removal → minimal `DefinitionMutationReceipt`。
- get：exact ref → repository.get once → validate exact same ref、active state、recompile definition与fingerprint；stale不查latest。
- list：closed optional filters → `limit 1..200` → cursor absent或UTF-8 `1..4096` bytes opaque string → repository.list once。Filter absent映射internal null；两个filter同时存在为AND。Service不解析cursor、不补下一页、不排序repository结果。

Idempotency key是UTF-8 `1..256` bytes且exact `^[A-Za-z0-9][A-Za-z0-9._:@/-]*$`。update/delete要求`ref.revision===expectedRevision`且base revision最多`2147483646`。所有success-looking repository result先closed/cross-link validation；malformed结果为`RECONCILIATION_REQUIRED`且无partial output。Delete projection还必须用`productFunctionContractReferenceDigestV1`对已验证、已normalized的`removedContractReferences`重算digest，并与repository result的`contractReferenceDigest` byte-equal；只验证lowercase SHA语法不算cross-link成立。所有repository success/rejection reflection（包括`Object.isFrozen`、`Array.isArray`、prototype/ownKeys/descriptor）必须在统一safe boundary内；throwing/revoked Proxy或任意trap都只产生`RECONCILIATION_REQUIRED`，raw `TypeError`/stack不得逃逸。

### 4.5 Stable public error mapping

只使用shared `ContractFunctionError`当前已有codes：

| trigger/source | code | retry / recovery |
|---|---|---|
| local/compiler/duplicate create，或closed role-bearing Contract guard unavailable/direction mismatch | `FUNCTION_INVALID` + role-exact issue | `never / fix_input` |
| repository exact-current no-op `ADMIN_INPUT_INVALID` | `FUNCTION_INVALID` + exact `FUNCTION_ADMIN_INPUT_INVALID /replacement` issue | `never / fix_input` |
| absent/stale get target、tombstone | `FUNCTION_NOT_FOUND` | `never / refresh_ref` |
| CAS/ref/Contract guard drift | `FUNCTION_REVISION_CONFLICT` | `never / refresh_ref` |
| repository active incoming reference deny | `FUNCTION_IN_USE` | `never / remove_references` |
| same key different command | `IDEMPOTENCY_CONFLICT` | `never / fix_input` |
| bad/consumed cursor | `CURSOR_INVALID` | `never / refresh_ref` |
| unexpected generic/Host error、storage unavailable/corrupt、unknown commit、malformed success/cross-link | `RECONCILIATION_REQUIRED` | `never / reconcile` |
| accepted source invariant drift | `CONTRACT_MISMATCH` | `never / contract_review` |

Application只识别closed branded local/Admin/Runtime error，不按foreign object的`name/message/stack`猜code。Optional `functionRef`只在not-found/revision/in-use出现且为validated caller ref；issueRefs只在invalid出现。Enumerable keys exact为`code,retry,recovery`加存在时的`functionRef/issueRefs`；message exact code、stack undefined，无definition、key、cursor、owner、current revision、relation set、Store bytes或raw cause。

## 5. Contract

### CTR-ITEM-05-004

**Surface：** internal Product Function compiler、`ProductFunctionAdminServiceV1`、`ProductFunctionRepositoryPortV1`和public-shaped definition/snapshot/input types；WO-013 later只转发同一service。

**输入 / 输出：** closed definition + exact key/CAS/filter/cursor → immutable active snapshot/page或minimal tombstone receipt。Update no-op以repository durable rejected terminal结束，不产生snapshot/receipt/revision；public update input不增加fingerprint。Definition保存exact Contract refs、PromptBuilder descriptor、model selection和bounded policies；无callback、owner、Store或runtime handle。

**稳定错误：** 第4.5节八个shared public codes与第4.2节safe issue；Contract unavailable/direction只由closed role-bearing guard rejection映射，repository `ADMIN_INPUT_INVALID`只在exact-current no-op映射为`FUNCTION_ADMIN_INPUT_INVALID /replacement`；raw/Proxy-trapping repository/Admin/Host error不穿透。

**Mock / 消费方：** deterministic repository double；WO-007/008/010/013、ITEM-07/08/27/30。Mock不声称Host durability/security。

**版本：** definition compiler `1`、Admin protocol `1`、test-local fixture `1`。改变field/key/variant、bounds、bigint encoding、canonical order/preimage、reference normalization/digest verifier、role-bearing Contract guard、CAS/idempotency/cursor、no-op linearization/call count/durable rejection、state/delete、error trigger或Port atomicity是breaking/security review。

### 5.2 Compatibility

- Add optional future field前必须先增加compiler/canonical/version规则；unknown field在v1 fail closed。
- `requirementsFingerprint`只可由后置extension替换为新definition revision，不能原地解释为full requirement。
- P1 fallback extension不得给P0 definition/command暗加字段；它由WO-014独立surface处理。
- Public consumer只能从future `@prologue/sdk`导入；本Action不创建package export，禁止deep import。

### 5.3 Exact four-file allowlist

WO-ITEM-03-009-B declaration source已`done / accepted`，本Action也已`ready / done`；验收的唯一write allowlist是：

1. `packages/sdk/src/function/domain/product-function.ts`
2. `packages/sdk/src/function/application/function-admin.ts`
3. `packages/sdk/src/function/ports/function-repository.ts`
4. `packages/sdk/test/item-05/function-admin.test.ts`

### 5.4 Permanent denylist

- 其他ITEM-05 source/test/fixture/docs；WO-001～005 outputs只读；WO-007以后全部source/test只读。
- ITEM-02/03/04/06 source、Host/Rust/Tauri、Provider/Model resolution/Operation/Event/ResultResource。
- public/testing entrypoint、example、package/lock/config/export/API report/generated output。
- second Store/ledger/reference index/cursor/Map/mutex/latest cache、product entity/schema/prompt、artifact/evidence/checksum/vendor目录。

Allowlist不足时停止，报告exact missing symbol、唯一owner、最小revision与machine unlock；不得顺手扩大scope。

## 6. 行为与边界

### 6.1 State machine

```text
absent --create--> active revision 1
active N --update exact N--> active N+1
active N --same-semantic update exact N--> active N + durable rejected terminal
active N --delete exact N--> tombstone N+1
tombstone --create/update/delete/get--> stable deny; never resurrect/latest
```

Definition commit与PromptBuilder process attachment彼此独立：可先保存definition再attach；restart后definition仍active但registry为空，后置prepare/run必须报告missing并要求reattach。Attachment failure不自动删除definition。

### 6.2 幂等与并发

- same repository owner × command kind × key × command fingerprint重放原terminal；application每次仍调用对应repository method，repository内部current read/reducer/Clock/relation增量0。
- same key/different valid command在Function/Contract/Clock前`IDEMPOTENCY_CONFLICT`。
- no-op不是application local validation：首次调用必须经过一次`repository.update`与一次exact-current Function read，写durable rejected terminal；Function row、Contract truth/relation与Clock为0。same-key replay再次经过一次Port call，但从terminal ledger返回，Function read/reducer/relation/Clock增量0。
- same revision两个不同key update/delete最多一个winner；loserrevision conflict/not-found，不merge/retry/latest。
- no-op与different-key real update竞态按repository顺序线性化：no-op先赢只记录rejected terminal且real update仍可随后CAS；real update先赢则旧exact no-op caller得到revision conflict。两个different-key same-semantic请求可各自reject，但都不增加Function revision或relations。
- Contract relation add先赢→Contract delete in-use；Contract tombstone先赢→Function mutationinvalid；Function row与relations all-or-zero。
- Scripted repository必须实际维护active/tombstone row与normalized relation set，不能用纯计数器冒充truth；delete后保留tombstone，任意新key create/update/delete/get都稳定deny且不能resurrect。可注入的row-commit前、row后/relation前、relation后/terminal前fault必须证明只有all-zero或完整commit；禁止只返回malformed digest来替代atomic fault。
- caller在调用后修改原definition/ref/filter不改变已compiled input或return；returned graph递归frozen。
- Function update/delete与已经冻结的old exact bundle可并发；old bundle沿ITEM-06 policy消费old snapshot，新freeze必须显式new ref。

### 6.3 Cancel / timeout

Admin API没有`AbortSignal`、deadline或timer；definition里的timeouts只是future run data，不控制CRUD。Caller只能在调用前不调用；Promise drop不撤销已经进入repository的命令。禁止`Promise.race`/timer把已commit mutation改称cancelled。

Cursor可能在repository/Host call时已消费；response loss或projection failure后不自动replay cursor，只能以absent cursor开启新window。后置Function run的builder/model/validator/operation timeout完全不属于本Action。

### 6.4 Crash / restart / reconciliation

- compile/repository调用前crash：无durable mutation；合法command可same key重入。
- repository prepared后crash：只由具体repository/generic Admin durable intent恢复；application不缓存、重编relation delta或重采Clock。
- Function+relation commit后response loss：same key必须回放原terminal snapshot/receipt；不能再次add relation。
- no-op `rejected-r1` commit后response loss：same key回放相同`FUNCTION_INVALID`与exact issue；不重新读取Function、不重跑reducer、不触碰Contract truth/relation/Clock。rejected terminal写入前crash可same key重入并重新判定；仍不得改Function row/relation。
- commit结果unknown：公开`RECONCILIATION_REQUIRED`；禁止换key、补偿、自动update/delete或宣称success。
- restart重建service与repository composition；durable Function/relations由Host truth恢复，PromptBuilder process registry保持empty直到exact reattach。
- Focused restart oracle必须以共享durable state创建新的repository instance和新的service，旧process `Map`/closure不能继续被调用；create/update/delete/no-op terminal、tombstone与relations都从该state replay/恢复。
- tombstone不可rollback/resurrect/physical delete；旧frozen snapshot不因metadata delete失效。

### 6.5 Mock 与真实保证

Focused test使用deterministic in-memory `ProductFunctionRepositoryPortV1`，实现同一closed call/result/error、CAS/idempotency/page/reference race与crash script。它必须以共享durable state + 可重建repository/service、真实tombstone/relation set和atomic fault checkpoints证明behavior parity；只在单一对象内重放、`rows.delete()`后允许create、以relation计数器或malformed result代替transaction fault均不合格。它不证明SQLite/Keychain、跨进程transaction、opaque cursor authenticity、Host owner isolation、attachment identity、Policy或OS sandbox。Production Runtime必须注入真实repository；service factory不提供memory fallback。

## 7. 验收

### 7.1 Test-local closed fixture `FX-ITEM-05-014`

Plan为ACT-006只允许一个test文件，因此fixture是`function-admin.test.ts`内的hand-authored frozen constant，不新增JSON文件。Root own keys exact：

```ts
interface FunctionAdminFixtureV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-05-014";
  readonly definitions: readonly FunctionDefinitionSeedV1[];
  readonly cases: readonly FunctionAdminCaseV1[];
  readonly mutants: readonly FunctionAdminMutantV1[];
}
```

Definitions exact 4/order：

```text
exact-inline,purpose-resource,same-contract,native-structured
```

每个seed keys exact `seedId,definition,definitionCanonicalJson,definitionFingerprint,contractReferenceDigest`；所有digest为literal lowercase SHA。`maxCostMicros`在TS literal中使用bigint，expected canonical中使用decimal string。Test-local independent UTF-8/frame/Node SHA oracle先验证literal，再dynamic import candidate；expected不得由production helper生成。

Cases exact 30/order：

```text
FADM-01-compile-exact,FADM-02-compile-purpose,FADM-03-compile-same-contract,
FADM-04-compile-native,FADM-05-create,FADM-06-create-replay,
FADM-07-create-key-conflict,FADM-08-create-existing,
FADM-09-create-contract-missing,FADM-10-create-direction-mismatch,
FADM-11-get-exact,FADM-12-get-stale,FADM-13-list-filter-and,
FADM-14-list-sparse-page,FADM-15-list-cursor-invalid,
FADM-16-update,FADM-17-update-replay,FADM-18-update-rename,
FADM-19-update-noop,FADM-20-update-cas-race,
FADM-21-update-contract-delete-race,FADM-22-delete,
FADM-23-delete-replay,FADM-24-delete-in-use,FADM-25-delete-update-race,
FADM-26-caller-mutation,FADM-27-promise-drop,
FADM-28-crash-before-repository,FADM-29-crash-after-commit-restart,
FADM-30-redaction
```

每case own keys exact `caseId,seedId,scenario,expectedOutcome,expectedCode,expectedRevision,expectedRepositoryCalls,expectedContractTruthCalls,expectedDigest`。Expected call counters与digest均literal。Mutation、race与crash由recording repository script表达；fixture不包含owner、cursor token、definition正文之外的prompt/input/output、secret、endpoint、absolute path或callback。

Runner必须维护`consumedCaseIds`并exact等于上述30项顺序；每个case的九个literal fields都必须参与对应
oracle，不得只验证own keys/ID存在，也不得只从少数case读取call counter。Success/error、code、revision、
repository/Contract truth call count与digest各有统一assertion；某场景不产生revision/code时仍消费并exact断言
literal `null`。四definition digest继续由candidate import前的independent oracle验证。

`FADM-19-update-noop` literal改为`expectedRepositoryCalls=1`、`expectedContractTruthCalls=0`，
`expectedCode=FUNCTION_INVALID`、`expectedRevision=null`；assert exact issue
`FUNCTION_ADMIN_INPUT_INVALID /replacement`。同一named case内必须再以same key/same command replay一次：累计
application repository call为2，但replay checkpoint相对首次rejection的Function read、reducer、Function row
commit、Contract truth/relation、Clock增量exact全0，且public error byte-equivalent。首次checkpoint必须证明
Function read 1、Function row/relation/Clock 0与durable `rejected-r1` 1；禁止把ledger rejection计成Function
revision。另以different key real update与no-op两种顺序脚本证明第6.2节竞态；real update先赢时no-op为
`FUNCTION_REVISION_CONFLICT`，no-op先赢不阻塞real update。

FADM-19 replay checkpoint必须显式assert `contractTruth`增量0，不能从首次checkpoint或relation counter间接
推断；replay后再次读取exact revision 1。另以same key/different valid update证明terminal ledger在Function
read、reducer、Contract truth/relation与Clock前返回`IDEMPOTENCY_CONFLICT`。

Mutants exact 18/order且每项`killedBy`非空：

```text
FMUT-01-extra-key,FMUT-02-explicit-undefined,FMUT-03-bigint-as-number,
FMUT-04-structured-output-drift,FMUT-05-timeout-overflow,
FMUT-06-operation-timeout-too-small,FMUT-07-media-type-parameter,
FMUT-08-retry-order,FMUT-09-descriptor-without-kind,
FMUT-10-purpose-digest-loose,FMUT-11-native-json-stringify-bigint,
FMUT-12-latest-get,FMUT-13-auto-retry-cas,FMUT-14-row-before-reference,
FMUT-15-shallow-freeze,FMUT-16-leak-definition,
FMUT-17-application-noop-short-circuit,FMUT-18-noop-writes-function-or-relation
```

`FMUT-17`模拟application以caller replacement fingerprint本地短路、pre-get或cache后令Port call为0；
`FMUT-18`模拟repository把same-semantic replacement当成功更新、改revision/reference或采Clock。二者
`killedBy` exact均含`FADM-19-update-noop`。

Test-local另建与fixture分离的`executableMutations` closed map，keys exact为18个mutant ID；每项实际改变
candidate input、application projection或scripted repository behavior，然后运行其`killedBy`所指named case
oracle并确认至少一个失败。只把mutant description列进fixture、断言`killedBy.length>0`、或让production
candidate通过negative input均不算kill。Runner维护`executedMutantIds`与`killedMutantIds`，两者都必须
exact等于18项顺序；FMUT-11必须真实模拟native `JSON.stringify(bigint)`路径，FMUT-12～18必须执行behavior
mutation而不是依靠对应happy-path名称宣称覆盖。

### 7.2 Required behavior matrix

| 类别 | exact oracle |
|---|---|
| happy | 4 definitions compile；CRUD/list receipts/refs/fingerprints exact；same Contract合并roles |
| negative | closed graph、all field/range/variant、descriptor/model/structured/timeout/budget/result/retry、rename、repository-linearized no-op、Contract missing/direction（含same-ref两种role）、stale/tombstone/no-resurrection、delete ref/digest mismatch、throwing/revoked Proxy |
| boundary | UTF-8 1/64/128/255、revision、30s/600s/900s、token/cost/result byte、list1/200、canonical32768与每项`+1` |
| idempotency | same/different command key、prepared/commit response loss；no-op首次Port=1/current read=1/row+relation+Clock=0，same-key replay仅Port call增加且Function read/reducer/Contract truth/relation/row/Clock增量0 |
| concurrency | two update、update/delete、no-op/real-update双顺序、Function relation add先赢/Contract tombstone先赢双向race、row/relation fault all-or-zero、caller mutation、sparse cursor |
| cancel/timeout | no signal/timer；Promise drop不撤销；definition timeout只是data；cursor不自动replay |
| crash/restart | before repository、after prepared、row/relation/terminal各fault、after commit response loss、以new repository+service重建terminal/tombstone/relation truth、unknown reconcile |
| security | error/receipt/page不含definition/key/cursor/owner/relation set/raw cause；no Tool/MCP/effect/dynamic code |
| mutation strength | 18 mutants逐一被named case杀死；FADM-19杀application short-circuit与repository false write；independent literal oracle对tag/order/null/bigint/ref/role/byte mutation敏感 |

### 7.3 Source-boundary assertions

- `product-function.ts` value imports exact为`sha256Digest`、accepted exact-ref helper与WO-005 descriptor compiler；`StructuredMode`、refs/descriptor只type-import；同文件导出internal reference digest helper供delete projection重算，不复制第二preimage。
- `function-admin.ts`只value-import ProductFunction compiler与同module reference digest helper；不得importStore/Clock/generic Admin factory/SHA。
- `function-admin.ts`全文件只允许public get path出现一次`repository.get`、update path出现一次`repository.update`；update不得调用get/list、保存current fingerprint或增加expected/current fingerprint input。
- `function-repository.ts`只含types/interfaces与role-bearing guard rejection type，无runtime state/value import或第二error factory。
- 三production files无`new Map/WeakMap`、Date/random/timer、network/filesystem/environment、dynamic code、Model/Provider/Operation implementation、`Record<string, unknown>` bag或product literals。

### 7.4 Direct gates

全部`cwd=/Users/yijunwang/code/prologue`、`CI=1 NO_COLOR=1`、timeout `240s`、expected exit `0`。不通过package-manager wrapper，不生成checksum/evidence。Gate 1与gate 3已固定消费ITEM-03 owner path；WO-009-B现已`done / accepted`，若source以后漂移则gate失败并停止本Action产品写入。

1. Accepted direct source/export gate：

```json
["node","--input-type=module","--eval","import{existsSync,readFileSync}from'node:fs';const structured='packages/sdk/src/model/domain/model-input.ts',q=[['packages/sdk/src/function/domain/contract.ts',['export interface ContractDefinition']],['packages/sdk/src/function/application/contract-admin.ts',['export interface DefinitionMutationReceipt']],['packages/sdk/src/function/ports/contract-repository.ts',['export type ContractReferenceTruthPortV1']],['packages/sdk/src/function/domain/prompt-builder.ts',['export interface PromptBuilderDescriptorV1','export function compilePromptBuilderDescriptorV1']],['packages/sdk/src/kernel/identity.ts',['export type ExactRef']],['packages/sdk/src/kernel/sha256.ts',['export function sha256Digest']],['packages/sdk/src/kernel/admin/exact-ref.ts',['export function validateExactRef']],['packages/sdk/src/kernel/admin/freeze-service.ts',['export interface AdminFreezeService']],[structured,['export type StructuredMode']]];for(const[p,x]of q){if(!existsSync(p))throw new Error('UPSTREAM_MISSING:'+p);const s=readFileSync(p,'utf8');for(const y of x)if(!s.includes(y))throw new Error('SURFACE:'+p+':'+y)}"]
```

2. Focused Vitest：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/function-admin.test.ts"]
```

3. Strict direct TypeScript：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/model/domain/model-input.ts","packages/sdk/src/function/domain/prompt-builder.ts","packages/sdk/src/function/domain/product-function.ts","packages/sdk/src/function/application/contract-admin.ts","packages/sdk/src/function/application/function-admin.ts","packages/sdk/src/function/ports/contract-repository.ts","packages/sdk/src/function/ports/function-repository.ts","packages/sdk/test/item-05/function-admin.test.ts"]
```

4. Production source boundary：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const fs=['packages/sdk/src/function/domain/product-function.ts','packages/sdk/src/function/application/function-admin.ts','packages/sdk/src/function/ports/function-repository.ts'],s=fs.map(p=>readFileSync(p,'utf8')).join('\\n'),admin=readFileSync(fs[1],'utf8');for(const[x,r]of[['node crypto',/node:crypto|createHash\\s*\\(/],['web crypto',/subtle\\.digest|crypto\\.subtle/],['ambient time',/Date\\.now|setTimeout|setInterval/],['dynamic effect',/\\beval\\s*\\(|new Function|\\bfetch\\s*\\(|import\\s*\\(/],['process state',/\\b(?:Weak)?Map\\s*[<(]|mutex|latest/i],['generic bag',/Record\\s*<\\s*string\\s*,\\s*unknown\\s*>/],['public current fingerprint',/expectedDefinitionFingerprint|currentDefinitionFingerprint/],['product data',/summarize-note|pocket-museum|flyleaf|collision|elsewhere/i]])if(r.test(s))throw new Error('FORBIDDEN:'+x);for(const p of fs.slice(1)){const x=readFileSync(p,'utf8');if(/AtomicStorePort|ClockPort|createAdminMutationLedger/.test(x))throw new Error('LAYER_IO:'+p)}const count=r=>(admin.match(r)||[]).length;if(count(/repository\\.get\\s*\\(/g)!==1||count(/repository\\.update\\s*\\(/g)!==1)throw new Error('ADMIN_REPOSITORY_CALL_SHAPE')"]
```

5. Scoped whitespace：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';for(const p of['packages/sdk/src/function/domain/product-function.ts','packages/sdk/src/function/application/function-admin.ts','packages/sdk/src/function/ports/function-repository.ts','packages/sdk/test/item-05/function-admin.test.ts']){const s=readFileSync(p,'utf8');if(/\\r/.test(s)||!/\\n$/.test(s)||/[ \\t]+$/m.test(s))throw new Error('WHITESPACE:'+p)}"]
```

6. Scoped diff：

```json
["git","diff","--check","--","packages/sdk/src/function/domain/product-function.ts","packages/sdk/src/function/application/function-admin.ts","packages/sdk/src/function/ports/function-repository.ts","packages/sdk/test/item-05/function-admin.test.ts"]
```

Gate 6只检查allowlist文件的patch质量；执行者还必须用`git status --short`和actual diff逐项确认本Action没有写allowlist之外的路径，不清理、不回滚共享worktree中的其他改动。

### 7.5 Definition of Done

1. `BLOCK-05-006-D1`设计与execution gate均已关闭，WO-005及WO-009-B declaration source均accepted，页首为`ready / done`。
2. 四allowlist paths是全部ACT-006产品diff，denylist与上游零写入。
3. exact types、compiler、bounds、precedence、canonical JSON/bigint、definition/reference fingerprints闭合。
4. CRUD/CAS/key/cursor/reference truth、state/error/projection与consumer/versionexact。
5. FX-014 4 definitions、30 cases、18 mutants closed且independent literal oracle先于candidate import；30项九字段全部被runner消费，18项全部实际execute并由named `killedBy` oracle失败；FADM-19 literal repository call为1且两个新增mutant均被杀死。
6. 正向、负向、boundary、idempotency、concurrency、cancel/timeout、crash/restart、redaction全部通过；same-ref role映射、delete digest重算、Proxy fail-reconcile、tombstone/no-resurrection、row+relation all-or-zero与双向Contract race有直接oracle；no-op first/replay checkpoints证明Port 1-per-application-call、durable rejected terminal与Function row/relation/Clock零写入/零replay增量，replay Contract truth增量也为0。
7. 第7.4节六条direct argv exit0，无skip/todo/only、flaky retry或candidate-derived expected。
8. Handoff只报告四个changed paths、StructuredMode accepted source、六条命令结果与unresolved；成功时unresolved exact `无`。

## 8. 失败与恢复

- Compiler/local validation失败：repository/Contract/Clock/freeze/attachment calls全部0，local copy/hash丢弃。
- Repository明确deny：按第4.5节投影；Contract availability/direction只接受第3.2节closed role-bearing guard，no-op只有factory-origin closed `ADMIN_INPUT_INVALID`可投影为exact Function invalid issue，application无partial cache、rollback、pre-read或第二retry。
- Repository success/rejection的任意reflection trap、role/ref/digest cross-link mismatch或malformed frozen graph统一`RECONCILIATION_REQUIRED`；不得泄出raw error/stack，也不得把digest语法有效当成reference removal已证明。
- Function row/reference partial或unknown：不返回snapshot/receipt，稳定`RECONCILIATION_REQUIRED`；由same repository truth处理，application不补偿。
- accepted SHA/ref/descriptor helper throw或返回malformed值是source/implementation violation，不伪装user issue。
- 若实现必须改变shared type、bounds、preimage、reference atomicity、error code、allowlist或需要Host adapter文件，立即停止且ACT-006产品diff保持0；由对应owner先修订Contract/Plan/WO。
- 不得把后置WO-007/008未完成、Model resolution未落地或没有真实Provider key写成ACT-006 blocker。

## 9. 开工顺序

1. ITEM-03 owner已按WO-009-B完成并accepted exact declaration source；执行者开工先运行source gate确认actual export。
2. WO-004与WO-005均已`done / accepted`，不复开已冻结ACT-006设计。
3. 实施前确认页首`ready / ready`与四target未被未知owner创建；先在test内写FX-014和independent digest oracle，candidate missing为唯一预期红灯。
4. 实现Domain compiler → repository types → application service；不写Host adapter、generic Admin或后置prepare/run。
5. 依次运行gates 1→2→3→4→5→6、`node scripts/check-docs.mjs`和actual scoped diff。
6. 按第7.5节handoff；不生成source pin、checksum、evidence、结果归档或模型信息。
