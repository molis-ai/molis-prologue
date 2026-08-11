# WO-ITEM-05-002 bounded JSON instance syntax 与 schema validation

> 这是本 Work Order 的唯一开工入口。逐任务设计已经闭合；执行者只读取本文件和第 2 节列出的 accepted source，不从未来 ProductFunction、ITEM-03 candidate Port、Provider 行为、历史 SDK 或实现试验补猜 parser、issue、fingerprint、owner 或恢复语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-002` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | `CTR-ITEM-05-001` / `BEH-ITEM-05-002`、`BEH-ITEM-05-003`、`BEH-ITEM-05-007` |
| Validator schema | `1` |

**当前结论：设计可评审，产品代码不可开始。** 直接前置 `WO-ITEM-05-001` 仍是 `ready / blocked`，且它拥有的 `contract.ts`、两份 fixture 与 focused test 当前均不存在。本任务不得先建兼容类型、复制 compiler 或自造 fixture；只有第 2.5 节完成 status-only 解锁后，执行状态才可改为 `ready`。

## 1. 功能与目标

本任务交付 ITEM-05 唯一的 Contract instance value validator。它把一份 accepted、不可变的 `CompiledContractDefinitionV1` 与以下二类输入之一同步收敛为同一个 closed result：

- exact UTF-8 `Uint8Array`：fatal decode、严格解析一个 JSON value、拒绝 duplicate key，再执行 dialect-1 schema assertions；
- App 已持有的 in-memory `unknown`：按 JSON data graph trust boundary 做 detached copy、limits 与同一 schema assertions；不假装恢复已经丢失的 duplicate-key lexical fact。

成功时返回 deep-frozen `CanonicalJson`、value fingerprint 和 schema-validation receipt；失败时只返回 bounded closed issue 与 receipt，物理上不存在 typed value、正文、schema fragment 或 raw cause。整个模块是同步 pure Domain function：零 Port、零 I/O、零 callback、零 durable mutation。

### 1.1 用户结果

- App typed input 与 Provider structured output 经过同一个 JSON value/type/constraint engine，不因入口不同产生第二套 schema 语义。
- malformed UTF-8/JSON、duplicate decoded key、unsafe number、limit overflow、type/const/enum/combinator/object/array/string/number mismatch 都有稳定 code、path、顺序和 receipt。
- object insertion order、JSON whitespace/number lexical 等不影响 value fingerprint；array order、string code point、number value与 object property name仍有语义。
- invalid value 不进入 typed result；error/receipt 不携带 input/output body、schema value、property value、stack、绝对路径或 secret。

### 1.2 本任务唯一 outcome

创建恰好两个文件：

| 文件 | 唯一职责 | 输入 → 输出 |
|---|---|---|
| `packages/sdk/src/function/domain/schema-validation.ts` | strict JSON bytes parser、plain-value copier、dialect-1 assertion engine、value frame/fingerprint、安全 issue/receipt | compiled Contract + bytes/value → frozen valid/invalid result；invalid compiled context → frozen safe throw |
| `packages/sdk/test/item-05/schema-validation.test.ts` | fixture consumer、independent parser/frame/hash oracle、mutation-strength/source-boundary test | WO-001 两份只读 fixture + test-local hostile values → exact assertions |

当前两路径均不存在，开工时必须是 create。若任一路径已被其他 Action 创建，或 `schema-validation.ts` 已被另一个 owner 写入，停止并由 ITEM-05 维护者裁决；不得覆盖或合并未知实现。

### 1.3 明确非目标

- 不声明第二个 `JsonSchema`、Contract compiler、canonical-JSON text helper、SHA helper或 public error factory。
- 不实现 Contract Admin/CAS/repository/use lease；分别由 WO-004 与 ITEM-06 owner负责。
- 不注册、查找或执行 semantic validator callback；WO-003/009 后续拥有 attachment 与 semantic stage。
- 不读取 `ResultResource`、`AsyncIterable`、filesystem/network/Host/Provider，不创建 output validation application Port；ITEM-04 与后续 ITEM-05 application owner负责。
- 不拥有 deadline、Clock、`AbortSignal`、Operation/Attempt/Event/terminal commit、idempotency ledger或 retry/reconciliation。
- 不解析 Markdown fence/prose 中的 JSON，不 repair/coerce/default/truncate invalid value，不执行 regex、format、remote ref、code或 Provider-native validator。
- 不新增 dependency、package export、API report、example、generated product type、compat layer或额外输出目录。

## 2. 必要背景与系统边界

### 2.1 产品与架构来源

本任务完成 `F-01`“Contract 可执行 validator”的 pure Domain 核心，并服务 `F-02/F-03` 的 typed ProductFunction input/output validation。全局调用方向保持 `App adapter → public facade → application/state machine → Port → Host/Provider → receipt/event`；本 Action 位于 application/Port 之前，实际只做内存计算。Domain 不取得 Clock、Store、Host、secret、path 或 callback。

WO-001 是唯一 schema/compiler owner；本任务只消费其 accepted compiled value。WO-001 的 canonical JSON 用于 definition/schema identity，本任务不得重写或导出第二份 canonical JSON text。为完成 JSON semantic equality 与 value fingerprint，本任务独占第 4.6 节的 closed binary `CanonicalValueFrameV1`；它不是 schema/definition canonical JSON，也不能被其他 Item复制成 wire format。

### 2.2 当前 accepted source pins

下表 SHA-256 是设计完成时的 source truth。执行前逐字节重算；任何 drift 均为 `source_drift`，产品写入为 0，由对应 owner评审，不写 local shim。

| Source | 本任务消费的唯一事实 | SHA-256（hex） |
|---|---|---|
| `docs/product/requirements.md` | `F-01～F-03`、typed finite capability、安全与 bounded work | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` |
| `docs/product/architecture.md` | layer direction、single owner、Host boundary、bounded error/resource | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` |
| `docs/items/ITEM-02-runtime-host-storage/contract.md` | Contract `1.0.0-rc.22`；同步 SHA 唯一 owner | `58ef4bce754b45abaaa67a51ab142513ca62f77ee02254df7484813e584c601b` |
| `docs/items/ITEM-05-contract-product-function/plan.md` | spec `1.0.0-rc.2`；ACT-002 owner/allowlist/prerequisite | `0e026c599d27efc2221b3287eeb67f289c6a740a454ea8c96de357653a354c39` |
| `docs/items/ITEM-05-contract-product-function/contract.md` | Contract `1.0.0-rc.2`；dialect/limits/canonical value rules | `4574f292ec916b2c2c8eddf14ed8658c0504cd036fe25dc6bc454c8606180937` |
| `docs/items/ITEM-05-contract-product-function/behavior.md` | Behavior `1.0.0-rc.2`；deny/output/concurrency source | `0a0eb06518017abdce042a255cc4a3e11b7d25006cc07c07a2adeb339771c161` |
| `docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-001.md` | dialect/compiler/fixture exact design；当前 `ready / blocked` | `e30332b57859d552240f86998e993ab0e9dd433daad92a01bcff47da26501116` |
| `packages/sdk/src/kernel/sha256.ts` | accepted `sha256Digest(Uint8Array)` 唯一同步 browser-safe hash | `09a9e4645d8f60a6f879fc4934e499c4f848a3727b8682de2b2bec775f4755fc` |

Production module只允许 value-import `compileContractDefinitionV1` from `./contract.js` 与 `sha256Digest` from `../../kernel/sha256.js`，其余 Contract symbols均 type-only import。不得复制任一实现。

### 2.3 真实 source truth 与非权威参考

- 当前 `packages/sdk/src/function/`、`packages/sdk/test/item-05/` 与 `packages/sdk/test/fixtures/item-05/` 均不存在；没有可继承的 runtime parser、validator 或 fixture。
- `scripts/generate-entrypoints.mjs` 有 governance-only duplicate-key parser；它属于脚本输入格式，不是 SDK Domain source，禁止 import、复制或把其语义当本 Contract。
- ITEM-03 内其他 strict Tool/SSE parser 属于 Provider/message protocol owner，输入 grammar 与错误不同，也不是本任务 source。
- 历史 SDK/第三方 schema library只能作为非权威实现参考；本页 accepted Contract 与 independent oracle优先。

### 2.4 真实直接上下游

| 关系 | 唯一 owner | exact seam |
|---|---|---|
| direct upstream | WO-ITEM-05-001 | `CanonicalJson`、`JsonSchema`、`ContractLimitsV1`、`CompiledContractDefinitionV1`、`compileContractDefinitionV1` 与两份 fixture |
| direct upstream | ITEM-02 | `sha256Digest(Uint8Array): sha256:<lowercase hex>` |
| immediate input consumer | WO-ITEM-05-007 | exact Contract snapshot重编译后调用 `validateJsonValueV1`；invalid映射 `FUNCTION_INPUT_INVALID`，Provider calls=0 |
| immediate output consumer | WO-ITEM-05-009 | resource bytes由 application owner取得后调用 `parseAndValidateJsonValueV1`；schema-valid value才进入 semantic stage |
| external application consumer | ITEM-03 WO-011 | 未来只通过 ITEM-05 `OutputContractValidationPort`消费本 engine；不得 deep import、复制 parser或把本 Domain函数误作 streaming/deadline Port |

ITEM-03 WO-011 当前 SHA `14af284a6837a119e71a8cfa7c320157106edf5c40cdd4957fd4ccfde7626022` 且为 `incomplete / blocked`，只是验证真实 consumer need 的审计输入，不是本任务 accepted source或前置。它未来若改变 Port wrapper，不得反向改变本页已冻结的 JSON/schema语义；若确需改变，先走 ITEM-05 Contract review。

### 2.5 唯一执行 blockers 与精确解锁

| Blocker | 唯一 owner | 最小修订 | 精确解锁条件 |
|---|---|---|---|
| direct predecessor WO-001 未完成 | ITEM-05 WO-001；其 transitive blocker仍由 ITEM-06 owners处理 | 只完成 WO-001 allowlist与六条验收；本任务不补 compiler/Admin | WO-001 页首为 `ready / done`，focused commands exit `0`，unresolved 为 `无` |
| `contract.ts` 与 FX-001/002 尚无 accepted bytes | ITEM-05 WO-001 | WO-001 完成后在本节追加 `contract.ts`、两 fixture 的实际 lowercase hex SHA-256，并更新第 7.5 节 command 1 | 三个 source存在、hash可重算，exports/fixture schema与第 4/7 节 byte-equivalent |
| WO-001 状态更新将使本页当前 WO-001 doc pin drift | ITEM-05 维护者 | 只替换第 2.2 节 WO-001 SHA和command 1 literal；不得顺带改 validator Contract | 新 hash对应 accepted `ready / done` 文档，其他 source pins无漂移 |

以上是执行 source缺失，不是本任务设计缺失，因此状态为 `ready / blocked`。若解锁时 compiler export、fixture schema、canonical rules、limits或 owner 与本页不一致，不允许 status-only 解锁：设计退回 `incomplete`，逐项报告唯一 owner与最小修订。

## 3. 架构位置与调用链

### 3.1 完整产品调用链

```text
typed App input
→ future @prologue/sdk ProductFunction facade
→ WO-007 prepare application service
→ exact Contract snapshot → WO-001 compile/recompile
→ validateJsonValueV1（本 WO；pure Domain）
→ valid：ITEM-04 prepare；invalid：FUNCTION_INPUT_INVALID，Provider call 0

Provider structured output
→ ITEM-04 controlled ResultResource
→ future ITEM-05 output-validation application Port（resource read/deadline owner）
→ parseAndValidateJsonValueV1（本 WO；syntax → schema）
→ WO-009 semantic validator stage
→ ITEM-04 single terminal receipt/event owner
```

本 Action 实际执行到 pure result即停止：

```text
closed call/context verification
→ fresh source/value snapshot
→ strict syntax/plain-graph fence + value limits
→ dialect-1 assertions
→ CanonicalValueFrameV1 + safe receipt
→ recursively frozen valid/invalid result
```

### 3.2 API / Port 裁决

- 本任务生产两个同步 internal Domain functions，不生产或消费 Port。
- `Uint8Array` 是已由上层完整取得的单 value bytes，不是 stream/resource capability；本模块不得接受 path、ref、digest、chunk iterator或 reader callback。
- future `OutputContractValidationPort` 必须由 ITEM-05 application owner包装 resource read、deadline、semantic attachment与本函数；Port可返回自己的 outer receipt，但不得重实现 syntax/schema。
- WO-007 对 in-memory typed input直接调用 value入口；它仍负责 exact Contract lookup、Operation与 public error mapping。

### 3.3 状态与副作用

单次调用只有 local phase：

```text
context_checked → snapshotted → syntax_safe → schema_checked → framed → returned
       └──────────── any data failure ───────────→ invalid receipt
       └──────── compiled-context violation ────→ safe synchronous throw
```

没有 write、event、receipt repository、idempotency key、CAS、lease、rollback或 reconciliation state。Hash只处理 detached bounded bytes，不是外部副作用。

## 4. 技术逻辑

### 4.1 必须实现的 exact symbols

`schema-validation.ts` 只导出以下 symbols；不得预建 application/public/semantic surface：

```ts
import {
  compileContractDefinitionV1,
  type CanonicalJson,
  type CompiledContractDefinitionV1,
} from "./contract.js";
import { sha256Digest } from "../../kernel/sha256.js";

export type JsonValueValidationIssueCodeV1 =
  | "VALUE_SOURCE_INVALID"
  | "VALUE_BYTES_EXCEEDED"
  | "VALUE_UTF8_INVALID"
  | "VALUE_JSON_INVALID"
  | "VALUE_DUPLICATE_KEY"
  | "VALUE_SHAPE_INVALID"
  | "VALUE_NUMBER_UNSAFE"
  | "VALUE_DEPTH_EXCEEDED"
  | "VALUE_NODES_EXCEEDED"
  | "VALUE_OBJECT_PROPERTIES_EXCEEDED"
  | "VALUE_ARRAY_ITEMS_EXCEEDED"
  | "VALUE_STRING_BYTES_EXCEEDED"
  | "VALUE_TYPE_MISMATCH"
  | "VALUE_CONST_MISMATCH"
  | "VALUE_ENUM_MISMATCH"
  | "VALUE_ANY_OF_MISMATCH"
  | "VALUE_ONE_OF_MISMATCH"
  | "VALUE_REQUIRED_MISSING"
  | "VALUE_ADDITIONAL_PROPERTY"
  | "VALUE_ADDITIONAL_ITEM"
  | "VALUE_PROPERTY_COUNT_OUT_OF_RANGE"
  | "VALUE_ITEM_COUNT_OUT_OF_RANGE"
  | "VALUE_ITEMS_NOT_UNIQUE"
  | "VALUE_STRING_LENGTH_OUT_OF_RANGE"
  | "VALUE_NUMBER_OUT_OF_RANGE";

export interface JsonValueValidationIssueV1 {
  readonly code: JsonValueValidationIssueCodeV1;
  readonly path: string;
  readonly severity: "error";
}

export type JsonValueValidationReceiptV1 =
  | Readonly<{
      schemaVersion: 1;
      outcome: "valid";
      completedStage: "schema";
      definitionFingerprint: `sha256:${string}`;
      schemaFingerprint: `sha256:${string}`;
      limitsFingerprint: `sha256:${string}`;
      canonicalJsonUtf8Bytes: number;
      valueFingerprint: `sha256:${string}`;
      issues: readonly [];
      issuesTruncated: false;
      issuesDigest: `sha256:${string}`;
      receiptDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      outcome: "invalid";
      completedStage: "syntax" | "schema";
      definitionFingerprint: `sha256:${string}`;
      schemaFingerprint: `sha256:${string}`;
      limitsFingerprint: `sha256:${string}`;
      issues: readonly [JsonValueValidationIssueV1, ...JsonValueValidationIssueV1[]];
      issuesTruncated: boolean;
      issuesDigest: `sha256:${string}`;
      receiptDigest: `sha256:${string}`;
    }>;

export type JsonValueValidationResultV1 =
  | Readonly<{
      status: "valid";
      value: CanonicalJson;
      receipt: Extract<JsonValueValidationReceiptV1, { outcome: "valid" }>;
    }>
  | Readonly<{
      status: "invalid";
      receipt: Extract<JsonValueValidationReceiptV1, { outcome: "invalid" }>;
    }>;

export type JsonValueValidationContextIssueCodeV1 =
  | "VALUE_VALIDATION_CALL_INVALID"
  | "VALUE_VALIDATION_CONTEXT_INVALID"
  | "VALUE_VALIDATION_CONTEXT_MISMATCH";

export interface JsonValueValidationContextErrorV1 extends Error {
  readonly code: "CONTRACT_MISMATCH";
  readonly retry: "never";
  readonly recovery: "contract_review";
  readonly issueRefs: readonly [Readonly<{
    code: JsonValueValidationContextIssueCodeV1;
    path: string;
  }>];
}

export function parseAndValidateJsonValueV1(input: Readonly<{
  source: Readonly<Uint8Array>;
  contract: CompiledContractDefinitionV1;
}>): JsonValueValidationResultV1;

export function validateJsonValueV1(input: Readonly<{
  value: unknown;
  contract: CompiledContractDefinitionV1;
}>): JsonValueValidationResultV1;
```

Invalid user/provider value永远是 return，不是 throw。只有 call wrapper或声称为 compiled Contract 的 context违反 accepted upstream invariant时同步抛 `JsonValueValidationContextErrorV1`。返回值、receipt、issues与 value graph全部 fresh recursively frozen；invalid union物理上没有 `value`、`valueFingerprint`、`canonicalJsonUtf8Bytes`。

### 4.2 Call 与 compiled-context fence

两个入口先按下列顺序完成，期间不得读取/复制 value body：

1. call wrapper必须是 ordinary plain object，own enumerable data keys exact为 `source,contract` 或 `value,contract`；拒绝 missing/extra/symbol/inherited/accessor/class/explicit undefined contract。first extra key按 code-unit 排序定位。
2. compiled outer own keys exact为 `definition,compiledSchema,limitsFingerprint,definitionCanonicalJson,definitionFingerprint`；compiled schema与metrics也检查 WO-001 exact closed keys。
3. 把 supplied `definition` 交给 accepted `compileContractDefinitionV1`，得到 fresh trusted clone；compiler throw/trap统一映射 `VALUE_VALIDATION_CONTEXT_INVALID`，不携带其 cause/schema。
4. 将 supplied compiled schema的 schema input经同一 compiler pipeline复验；再按 `definitionCanonicalJson → definitionFingerprint → schemaDialect → schemaCanonicalJson → schemaFingerprint → metrics → limitsFingerprint` 比较 supplied 与 fresh结果。first mismatch为 `VALUE_VALIDATION_CONTEXT_MISMATCH`，path指向对应 metadata field。
5. 后续 parser/assertion只使用 fresh recompiled clone；不保留 caller compiled object。caller在调用中/调用后 mutation不改变结果。

Context issue/path exact映射：

| Condition | context issue | path |
|---|---|---|
| wrapper非plain、symbol/inherited/accessor/class或无法安全inspect | `VALUE_VALIDATION_CALL_INVALID` | `""` |
| missing `source|value|contract` | `VALUE_VALIDATION_CALL_INVALID` | 对应 `/<field>` |
| code-unit最小 extra wrapper key | `VALUE_VALIDATION_CALL_INVALID` | escaped `/<key>` |
| compiled outer/schema/metrics shape不闭合 | `VALUE_VALIDATION_CONTEXT_INVALID` | `"/contract"`、`"/contract/compiledSchema"` 或 `"/contract/compiledSchema/metrics"` |
| definition无法由 compiler接受 | `VALUE_VALIDATION_CONTEXT_INVALID` | `"/contract/definition"` |
| metadata mismatch | `VALUE_VALIDATION_CONTEXT_MISMATCH` | `"/contract/<field>"`；schema/metrics field分别置于 `compiledSchema` / `compiledSchema/metrics` 下 |

Metrics mismatch按 `canonicalBytes → maxDepth → nodeCount → propertyDeclarationCount → maxRefHops` 取 first path；其他 metadata按步骤 4 的 order。所有 path均按 RFC 6901 escaping。

Context error的 `message` exact为 `CONTRACT_MISMATCH`；enumerable own keys exact `code,retry,recovery,issueRefs`，values为 `CONTRACT_MISMATCH,never,contract_review` 与一个 frozen issue。`name/message` non-enumerable、`stack=undefined`，无 `cause/causeRef`、definition/schema/value、trap text或绝对路径。

### 4.3 Strict UTF-8 / JSON bytes parser

`parseAndValidateJsonValueV1` 的 source规则：

1. source须为真实 `Uint8Array` view且 backing buffer为 `ArrayBuffer`；拒绝 non-view、detached buffer与 `SharedArrayBuffer`，防止跨 worker mutation。先检查 `byteLength <= maxValueBytes`，再复制一次，后续只读 copy。
2. 开头 exact `EF BB BF` 为 `VALUE_UTF8_INVALID`；用 fatal UTF-8 decode，拒绝 overlong、surrogate code point、truncated/invalid sequence，不做 replacement。
3. 只允许 RFC 8259 四种外部 whitespace `20|09|0A|0D` 包围恰好一个 value。拒绝 empty/whitespace-only、第二个 value、trailing token/prose、Markdown/XML/YAML、comment、trailing comma、`NaN/Infinity/undefined`。
4. parser必须是 bounded strict tokenizer/recursive descent或等价有限实现；禁止生产 `JSON.parse`，因为它会丢失 duplicate-key fact。结构递归在进入 child前检查 maxDepth，因此最大 `64` 不会造成无界 stack。
5. object key在 escape decode后判重；`"a"` 与 `"\u0061"` 相同。duplicate在解析其 value前返回 `VALUE_DUPLICATE_KEY`。`__proto__`/`constructor` 用 `Object.defineProperty` 建 ordinary own data property，不改变 prototype。
6. string拒绝 unescaped control、bad escape与 unpaired escaped surrogate；string value和object key都按 decoded UTF-8 bytes应用 `maxStringUtf8Bytes`，在 append前检查。
7. number grammar exact `-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?`，随后必须 finite、非 negative zero、绝对值不大于 `Number.MAX_SAFE_INTEGER`。不接受 bigint/string coercion；`1`、`1.0`、`1e0`解析成同一 number value。
8. root value depth=`1`、node count=`1`；每个 property value/array item depth `+1` 且各计一个 node，key不计 node。property/item bound按单个 container计。所有 bound在分配/追加下一项前检查。

Parser syntax failure fail-fast，issues恰好一个且 `issuesTruncated=false`。普通 lexical/UTF-8/source错误 path=`""`；duplicate与结构 limit使用当前 would-be RFC 6901 path。

### 4.4 In-memory value fence

`validateJsonValueV1` 不重新发明 lexical history：object已经由 caller构造时，duplicate keys不可恢复；需要证明 duplicate-key拒绝的 untrusted boundary必须使用 bytes入口。它执行：

- 只接受 `null|boolean|string|finite safe number|dense Array|ordinary plain object`；object prototype exact `Object.prototype`，array prototype exact `Array.prototype`。
- 只接受 own enumerable data properties/indices；拒绝 symbol、accessor、non-enumerable extra、array hole/extra key、class、Date、Map/Set、typed array、function、bigint、undefined、nonfinite、negative zero、unpaired surrogate与active cycle。
- shared但无cycle的 child按每次出现作为 JSON tree node detached copy；returned graph不保留 alias到 caller。
- object先验证全体 descriptors/property count，再按 key code-unit升序遍历 child；array按 index升序。使用 active recursion stack判 cycle，不用 global seen把合法 shared child误判。
- 同第 4.3 节应用 depth/nodes/property/item/string limits；并在 canonical JSON token length累计时应用 `maxValueBytes`，只返回 byte count，不输出第二 canonical JSON string。

任何 graph/limit问题是 `completedStage="syntax"` 的 invalid result；throwing/revoked introspection映射当前 safe path的 `VALUE_SHAPE_INVALID`，不泄漏 trap。ECMAScript没有 portable live Proxy识别原语，本函数不是 hostile in-process sandbox；extension/IPC/Host owner仍须先 bounded bytes decode/copy。

### 4.5 Limits、canonical JSON byte count 与 issue path

只消费 compiled definition中的七个 value limits，不默认、不 clamp：

| Field | hard range inherited from WO-001 | 本任务 exact semantics |
|---|---:|---|
| `maxValueBytes` | `1..16777216` | bytes入口为原 source bytes；value入口与成功receipt为 canonical JSON UTF-8 byte count |
| `maxDepth` | `1..64` | root=`1`，每个 value child `+1` |
| `maxNodes` | `1..1000000` | scalar/container各一个，object key不计 |
| `maxObjectProperties` | `1..100000` | 任一 object own property数 |
| `maxArrayItems` | `1..100000` | 任一 array item数 |
| `maxStringUtf8Bytes` | `1..8388608` | 每个 decoded string或key的 UTF-8 bytes |
| `maxIssues` | `1..100` | schema issues最多返回此数；第 `maxIssues+1` 个只把 `issuesTruncated` 置 true并停止 |

Canonical JSON byte count复用 WO-001 lexical规则但不产生/导出 text：object keys按 JS UTF-16 code-unit comparator排序、array保序、safe primitive/string采用 ECMAScript `JSON.stringify` lexical/escaping，无 whitespace/BOM/newline。累计在追加下一 token bytes前检查。若 bytes入口 raw source在限额内但 canonical count意外越限，仍以 `VALUE_BYTES_EXCEEDED` 拒绝。

Issue path是 RFC 6901，root=`""`，segment先 `~ → ~0`、`/ → ~1`。完整 path UTF-8不超过 `256` bytes；若加入下一 segment会超限，安全 fallback exact为 root `""`，不截出一个伪 pointer。missing required指向 would-be property；additional/duplicate指向 offending property；container count指向 container；item/string/number/type指向 instance value。Path之外不返回 byte offset、key/value preview或schema path。

### 4.6 CanonicalValueFrameV1 与 digest preimages

本任务不创建第二 canonical JSON text owner。JSON semantic equality与 fingerprint使用唯一 binary frame。`UTF8` 无 BOM；`U32(n)` 为 4-byte unsigned big-endian；`FRAME(x)=U32(byteLength(x)) || x`。全部输入受 16 MiB/1M node hard bound，单 frame不会超过 `0xffffffff`。

```text
CVF(null)    = 0x00
CVF(false)   = 0x01
CVF(true)    = 0x02
CVF(number)  = 0x03 || FRAME(UTF8(ECMAScript JSON number lexical))
CVF(string)  = 0x04 || FRAME(UTF8(decoded well-formed string))
CVF(array)   = 0x05 || U32(itemCount) || FRAME(CVF(item0)) || ... in array order
CVF(object)  = 0x06 || U32(propertyCount)
               || FRAME(UTF8(key0)) || FRAME(CVF(value0)) || ...
```

Object keys用 code-unit comparator升序。Const/enum/unique equality必须比较完整 CVF bytes；可先用 SHA bucket加速，但 hash相等后仍比较 bytes，不能把碰撞当相等。Local memo只能存在于单次调用，不能跨调用缓存 body/frame。

```text
valueFingerprint = SHA256(
  UTF8("prologue-json-value-frame-v1\0")
  || FRAME(CVF(value))
)

issuesDigest = SHA256(
  UTF8("prologue-json-value-validation-issues-v1\0")
  || FRAME(UTF8(base10(issueCount)))
  || FRAME(UTF8(issuesTruncated ? "1" : "0"))
  || FRAME(UTF8(code)) || FRAME(UTF8(path)) || FRAME(UTF8(severity))
  || ... in returned issue order
)

validationReceiptDigest = SHA256(
  UTF8("prologue-json-value-validation-receipt-v1\0")
  || FRAME(UTF8("1"))
  || FRAME(UTF8(definitionFingerprint))
  || FRAME(UTF8(schemaFingerprint))
  || FRAME(UTF8(limitsFingerprint))
  || FRAME(UTF8(outcome))
  || FRAME(UTF8(completedStage))
  || OPTIONAL(FRAME(UTF8(base10(canonicalJsonUtf8Bytes))))
  || OPTIONAL(FRAME(UTF8(valueFingerprint)))
  || FRAME(UTF8(issuesTruncated ? "1" : "0"))
  || FRAME(UTF8(issuesDigest))
)
```

`OPTIONAL(x)` absent=`0x00`，present=`0x01 || x`；只有 valid receipt两项 present。所有 SHA只调用 ITEM-02 accepted helper，输出 lowercase `sha256:<64 hex>`。Invalid receipt故意不绑定 body/value digest；它不是 Operation idempotency或resource identity，future outer receipt必须另绑定 caller command fingerprint或 ITEM-04 resource ref/content digest，不能把本 digest单独当 replay proof。

### 4.7 Dialect-1 assertion semantics

Context fence保证 schema已由 WO-001完整 compile、local ref无 missing/cycle、unsupported regex/format/remote ref已拒绝。本 engine只解释下列 inert assertions：

1. `$ref`：只从 compiled root `$defs` exact name取 target，在同 instance path执行；不 fetch、不 URI/percent decode。accepted `maxRefHops`与 schema depth限制递归。
2. `type`：`number`接受全部 safe number；`integer`还需 `Number.isInteger`；object不含 array/null。type mismatch后当前 node的 type-specific assertion不再执行。
3. `const/enum`：按 CVF byte equality；enum按 declaration order探测，失败只产生一个 summary issue。
4. `allOf`：按 array order执行所有 branch，收集 branch实际 issues；不另加 summary。`anyOf`：任一 branch零issue即通过，否则只报 `VALUE_ANY_OF_MISMATCH`。`oneOf`：恰好一个 branch零issue才通过，否则只报 `VALUE_ONE_OF_MISMATCH`。Probe无 callback/外部状态。
5. object：`properties`只验证present declared keys，key code-unit升序；`required`按 declaration array order报 missing；`additionalProperties=false`按额外 key升序拒绝，subschema则逐项验证；随后 min/max property count。
6. array：`prefixItems`按 index升序；tail按 `items=false|schema`，false的第一个 tail item报 `VALUE_ADDITIONAL_ITEM`；随后 min/max item count与 `uniqueItems`。Duplicate指向第二次出现的最小 index。
7. string：`minLength/maxLength`按 Unicode code point，不按 UTF-16 code unit；UTF-8 byte limit已在 syntax stage完成。
8. number：按 `minimum → exclusiveMinimum → maximum → exclusiveMaximum`；不 coerce。Compiler已保证 bound safe且关系有效。

Schema node issue order exact为：`$ref → type → const → enum → allOf → anyOf → oneOf → properties → required → additionalProperties → minProperties → maxProperties → prefixItems → items → minItems → maxItems → uniqueItems → minLength → maxLength → minimum → exclusiveMinimum → maximum → exclusiveMaximum`。`$defs`不是 instance assertion。

### 4.8 Stable issue/error precedence

全调用优先级：

1. call wrapper closed shape；
2. compiled Contract closed shape/recompile；
3. compiled metadata mismatch；
4. bytes source type/shared/detached；
5. raw bytes limit → BOM → fatal UTF-8；
6. JSON left-to-right lexical/structural parser与 encounter-time limits；
7. in-memory plain graph structural preorder与 limits；
8. schema assertions按第 4.7 节 order、map code-unit order、array/declaration order；
9. valid-only frame/fingerprint/receipt。

Schema collector保留前 `maxIssues` 个。尝试追加第 `maxIssues+1` 个时置 `issuesTruncated=true` 并停止所有 branch traversal；invalid不会因截断变 valid。恰好达到 limit且没有更多issue时为 false。Syntax/graph阶段永远 fail-fast一个issue。

`JsonValueValidationIssueCodeV1` 映射：source brand→`VALUE_SOURCE_INVALID`；raw/canonical bytes→`VALUE_BYTES_EXCEEDED`；decode/BOM→`VALUE_UTF8_INVALID`；grammar/escape/trailing→`VALUE_JSON_INVALID`；decoded duplicate→`VALUE_DUPLICATE_KEY`；plain graph/proxy/cycle/Unicode→`VALUE_SHAPE_INVALID`；number finite/-0/safe range→`VALUE_NUMBER_UNSAFE`；六类 value limit各用同名 `*_EXCEEDED`；schema assertion按 union中对应 `MISMATCH/REQUIRED/ADDITIONAL/OUT_OF_RANGE/NOT_UNIQUE` code。

### 4.9 禁止的替代实现

- 不用生产 `JSON.parse`、Ajv/Zod/Provider validator、regex engine、format callback、remote resolver、`eval`、`Function`、dynamic import或 code generation。
- 不复制 WO-001 canonical JSON/compiler/SHA；不 import governance/Provider parser；不通过 synthetic const schema迂回 canonicalize value。
- 不用 insertion-order/locale stringify决定 object equality/fingerprint；不只比较 hash决定 unique/const/enum。
- 不把 warning加入本 schema engine；warning只可能来自后续 semantic callback。
- 不用 recursion而没有 pre-entry depth check；不在 module-level Map/Set缓存 schema、body、frame、issue或fingerprint。
- 不把 invalid value cast成 generic T，不返回 partial parser tree，不截断后成功，不把 provider-native success当 local validation。
- 不添加 hidden Promise/yield/worker/timer/signal，让纯同步语义分叉。

## 5. Contract

### CTR-ITEM-05-001

**Surface：** ITEM-05 internal Domain `parseAndValidateJsonValueV1`、`validateJsonValueV1`、closed result/receipt/issue/context-error types与 `CanonicalValueFrameV1` implementation。本 WO不新增 package public export或 application Port；它消费 WO-001 compiled Contract并完成 CTR-ITEM-05-001 的 instance-validation部分。

**输入 / 输出：** 输入为 accepted `CompiledContractDefinitionV1` 加 exact `Uint8Array` 或 `unknown` plain JSON graph。成功同步返回 detached deep-frozen `CanonicalJson` 与 valid receipt；data invalid同步返回无 value的 invalid receipt；call/context invariant违反同步抛一个 frozen safe error。无 Promise、callback、I/O、partial output或 durable write。

**稳定错误：** data issue code闭集、RFC 6901 path、severity、issue cap与 precedence由第 4.1/4.8 节固定。Context throw的 public family exact `CONTRACT_MISMATCH`、`retry=never`、`recovery=contract_review`。WO-007/009后续分别映射 `FUNCTION_INPUT_INVALID/FUNCTION_OUTPUT_INVALID`；本 Domain不创建 application error、causeRef或 terminal state。

**Mock / 消费方：** pure function无需生产 Mock。测试用 WO-001 synthetic fixture、test-local strict parser/CVF/Node SHA oracle；直接消费者为 WO-007/009，ITEM-03只经未来 ITEM-05 Port间接消费。Mock不声称 ResultResource durability、Host authority、deadline interruption、semantic callback purity或多进程 guarantee。

**版本：** validator/receipt/CVF schema均为 `1`，schema dialect exact `prologue-json-schema-2020-12@1`。新增 helper只有不改变 accepted bytes/result/error才可 additive；改变 grammar、duplicate/Unicode/number、limits/counting、schema assertions/order、issue code/path/cap、CVF tag/frame/preimage、freeze、sync/cancel或 trust boundary均为 breaking/security review，先修 Contract/Behavior/WO。

## 6. 行为与边界

### 6.1 可观察行为矩阵

| 类别 | 场景 | exact oracle |
|---|---|---|
| Happy | FX-001 全部 29 valid examples经 value入口与其 UTF-8 JSON bytes入口 | 两入口 valid、deep-equal frozen value、same value/receipt fingerprints、issues empty |
| Invalid fixture / BEH-002/003 | FX-001 全部 37 invalid examples | exact first schema code/path；无 typed value；semantic/Provider/Store calls不存在 |
| Strict syntax | BOM、bad UTF-8、empty/multi/prose/fence/comment/trailing comma、bad escape、duplicate decoded key、unsafe number | exact syntax issue；schema calls=0；body不出receipt/error |
| Dialect | all supported assertions、local ref与 combinator | exact validity/order；regex/format/remote ref不能进入 accepted context |
| Bounds | 七项 value limits exact boundary与 `+1` | boundary succeeds；`+1`在分配/append前对应 code/path；无 partial tree |
| Issue cap | exactly maxIssues与 maxIssues+1 schema failures | 前者完整/false；后者前N exact/true；二者invalid |
| Equivalent encoding | whitespace、object key order、`1/1.0/1e0` | same detached value/CVF/value fingerprint |
| Semantic change | array order、property value、string code point、number value变更 | value fingerprint改变；schema/limits/definition fingerprint不由本模块改写 |
| Idempotency | same context/value重复100次 | byte-identical receipt/value；无 key/cache/call-count累积 |
| Concurrency / BEH-007 | interleaved不同contracts/values；caller在return后改source/value/context | 与串行结果相同、无cross-talk；returned graph/digest不变 |
| Cancel/timeout | caller要求调用中取消或deadline | API无signal/deadline且同步bounded；只允许调用前不调用；不伪造 mid-call cancellation |
| Crash/restart | return前进程中止；同source/context重跑 | 无 durable/partial state；重跑byte-identical；不重发Provider、不reconcile |
| Redaction | value/key/trap含private marker | marker不在 invalid result/context error enumerable JSON/message/stack；production logs=0 |

### 6.2 幂等、并发、取消与生命周期

- 无 idempotency key：same accepted semantic value + same definition/schema/limits fingerprints → same result即纯函数幂等。
- 每次调用用 fresh parser、ref traversal、issue collector、frame/hash state；无 mutable singleton、memoization或 background work。
- source在解析前复制；value在 schema前 detached copy；returned valid value递归冻结。普通同线程 caller不能中途 mutation；`SharedArrayBuffer` source拒绝。
- API不接受 `AbortSignal`、Clock或 timeout。上层 application只可在调用前/后检查 deadline；hard limits是 work fence，不是假装的时间保证。若产品必须 mid-call preemption，唯一 owner须先设计新的 async Port，不得在本 Action隐藏实现。
- pure call无 terminal/CAS/lease/replay。future cancel/result race由 ITEM-04 single terminal owner线性化；late local result能被上层丢弃，但本模块不写状态。

### 6.3 Crash、restart 与安全

- return前 crash无成功事实；健康进程用同 accepted context/source重跑。return后是否 durable只看 future outer receipt/ITEM-04 truth，本模块不推断。
- schema是 inert frozen data；不执行 regex/format/annotation/callback/ref fetch。Production只 import accepted compiler与 SHA，无 network/filesystem/Host/Store/environment/clock/random。
- invalid result只含 fingerprints、counts、issue code/path与digests；不含 raw/canonical value text、schema fragment或 value frame bytes。Valid value/fingerprint仍是 application-private，public投影由下游 owner裁剪。
- 内存分配受 source 16 MiB、depth64、nodes1M、container/string bounds约束；CVF与canonical byte-count在追加前检查。OOM/process kill不映射成可伪造data error。

### 6.4 唯一 write allowlist

执行产生的全部新改动必须恰好是：

1. `packages/sdk/src/function/domain/schema-validation.ts`
2. `packages/sdk/test/item-05/schema-validation.test.ts`

两份 WO-001 fixture与 `contract.ts` 只读。若任一 allowlist path预先存在，停止；不覆盖未知 owner。

### 6.5 永久 denylist

- `contract.ts`、任何 fixture、其他 ITEM-05 source/test、其他 Item、docs、examples、scripts、native/Rust/Tauri、Host/Store/Admin/Provider source。
- `package.json`、lockfile、tsconfig、package exports、API report、generated declaration/bundle/coverage/cache。
- public/testing entrypoint、ResultResource reader/repository、semantic registry/callback、Clock/deadline、Operation/Event writer。
- 第二 `JsonSchema`、canonical JSON text、SHA/error owner、third-party validator、global cache、产品 schema/entity/prompt或真实用户内容。

Allowlist不足时按第 8.3 节停止，不得扩大范围。

## 7. 验收

### 7.1 只读 fixture closed schema

`FX-ITEM-05-001` top-level keys exact `schemaVersion,fixtureId,dialect,cases`，分别为 `1`、`FX-ITEM-05-001`、`prologue-json-schema-2020-12@1`。16 case顺序 exact：

```text
scalar-null,scalar-boolean,integer-bounds,number-exclusive-bounds,
string-unicode-bounds,object-closed,object-typed-additional,
array-homogeneous,array-closed-tuple,const-value,enum-values,all-of,
any-of-nullable,one-of-tagged,local-def-ref,semantic-validator
```

每 case keys exact `caseId,definition,examples,expected`；`examples` keys exact `valid,invalid`。总数必须是 valid `29`、invalid `37`。Test先验证 fixture自身 definition expected canonical/fingerprint/metrics，再用 upstream compiler创建 context；不得由 candidate validator修改fixture expected。

Invalid example的 first issue family exact：scalar/type→`VALUE_TYPE_MISMATCH`；integer/number bound→`VALUE_NUMBER_OUT_OF_RANGE`；const/enum→对应 mismatch；closed object missing/extra→required/additional；typed additional→child type/range或property count；homogeneous array→child type/item count/unique；tuple→child type/item count/additional item；allOf→branch range；anyOf/oneOf→summary；local ref→required/additional；Unicode string→type/const/string length。Path按第 4.5/4.7 节，不以 fixture insertion order决定。

`FX-ITEM-05-002` 同 top-level closed keys，fixtureId `FX-ITEM-05-002`；每 case keys exact `caseId,mutation,definition,expectedIssue` 且 `mutation=caseId`。34 case order exact：

```text
definition-extra-key,contract-id-invalid,direction-invalid,dialect-invalid,
attachment-descriptor-invalid,limits-shape-invalid,limits-range-invalid,
schema-not-object,schema-empty,keyword-unknown,keyword-regex,keyword-format,
ref-remote,ref-missing,ref-cycle-self,ref-cycle-mutual,ref-sibling,defs-nested,
object-open,required-duplicate,array-open,combinator-invalid,numeric-range-invalid,
enum-duplicate,schema-bytes-exceeded,schema-depth-exceeded,schema-nodes-exceeded,
schema-properties-exceeded,const-value-limit-exceeded,ref-hops-exceeded,
precedence-contract,precedence-schema,precedence-reference,precedence-limit
```

这些 definition必须先被 WO-001 compiler拒绝，candidate validator call count `0`。它们只证明 invalid schema不能伪造成 compiled context；WO-002不得复制 schema compiler issue逻辑。

### 7.2 Test-local closed matrices

测试文件必须定义 exact frozen tables，case id全局唯一：

| Matrix | exact cases / oracle |
|---|---|
| `syntaxCases` 18 | ids exact为 `whitespace-valid,bom,utf8-invalid,utf8-truncated,empty,multiple-values,trailing-prose,markdown-fence,comment,trailing-comma,duplicate-raw,duplicate-escaped,control-string,unpaired-surrogate,leading-zero,nonfinite-result,negative-zero,unsafe-integer`；每项 exact code/path |
| `safeKeyCases` 2 | ids exact `proto-own-data,constructor-own-data`；对应 key成为 own data property且 prototype仍 `Object.prototype` |
| `graphCases` 12 | undefined、bigint、NaN、Infinity、-0、class、accessor、symbol、array hole、array extra、cycle、throwing introspection；exact safe issue/no leak |
| `limitCases` 14 | 七项 limit各 boundary与 `+1`；root depth/node计数、astral UTF-8与 code point分离 |
| `schemaCases` 25 | union中每个 schema issue code至少命中一次；allOf branch、anyOf summary、oneOf zero/two matches、local ref、typed additional、tuple tail与 unique structural equality |
| `issueCapCases` 3 | below、exact、`+1`；order与 truncated exact |
| `contextCases` 12 | wrapper missing/extra/accessor、bad compiled shape、bad definition、七类 metadata first mismatch；value/source read count 0 |
| `concurrencyCases` 8 | four pairs的 serial/interleaved/caller-mutation repeat；same input receipt identical，无 shared state |

所有 bytes vectors以 test-local lowercase hex literal定义；不含用户正文、secret、endpoint、绝对路径或超大 literal。Oversize用较小 configured limit的 boundary+1触发。

### 7.3 Independent oracle

测试除 erased `import type` 外不得 static value-import candidate；顺序固定：

1. 用 `fs.readFileSync` + JSON parse读取两份 accepted fixture并检查第 7.1 节 exact keys/count/order/uniqueness/sensitivity。
2. 在 test内实现仅供已知 vectors 的 independent strict scanner、plain graph comparator、CVF encoder、canonical JSON byte counter与 RFC 6901 path helper；不得 import candidate helper/constant。
3. 用 test-only `node:crypto#createHash("sha256")` 按第 4.6 节复算 literal/test-local expected value/issues/receipt digests，先证明 oracle self-consistent。
4. Dynamic import accepted compiler，验证 fixture definition facts；再 dynamic import candidate。Candidate结果逐字段比较 independent oracle，不能运行时把 candidate output当 expected。
5. Source scan证明 production imports exact、无第二 parser/library owner、I/O/dynamic code/clock/random/locale/global cache。

### 7.4 Mutation strength

Suite必须杀死以下 mutant，单纯检查 `status` 或 digest regex不合格：

| Mutant | 必须失败的 oracle |
|---|---|
| production `JSON.parse`、replacement UTF-8、BOM/trim/fence extraction | duplicate escaped key与18 syntax cases |
| permissive leading-zero/nonfinite/-0/unsafe number | exact number cases与 integer/type/range matrix |
| UTF-16 length代替 code point/UTF-8 bytes | astral string boundary cases |
| root depth/node off-by-one；allocate后才限流 | 14 boundary/+1 call-count assertions |
| object insertion/locale order进入CVF | reverse-key values same fingerprint；array-order mutation不同 |
| hash equality直接当 const/enum/unique相等 | forced test-local digest collision bucket仍比较CVF bytes |
| oneOf当anyOf、anyOf泄漏branch issues、allOf只跑首branch | combinator exact result/code/order |
| required先于properties、count先于items、map insertion决定issue | multi-failure precedence cases |
| additionalProperties/items false忽略或补默认 | object/tuple exact paths，无 partial value |
| `$ref`当remote/latest lookup或不执行target | local-ref fixture + production source scan |
| maxIssues截断后返回valid或 truncated off-by-one | issueCapCases三项 |
| value/receipt domain tag、FRAME、OPTIONAL、fingerprint order变动 | independent Node SHA逐byte mismatch |
| shallow freeze、caller alias、source buffer复用、module cache | recursive mutation/repeat/interleaving assertions |
| invalid/context error携带body/schema/trap/stack | private-marker全投影扫描 |

25 个 `JsonValueValidationIssueCodeV1` 每个至少被自动化 exact命中一次；三种 context issue也全部命中。Test断言 coverage set exact等于 union，不只检查 subset。

### 7.5 Exact commands

全部命令 `cwd=/Users/yijunwang/code/prologue`、environment exact `CI=1`、`NO_COLOR=1`，timeout `180s`，post-unlock expected exit `0`。toolchain冻结 Node `v24.14.0`、TypeScript `5.9.3`、Vitest `4.1.10`；不得通过 package runner间接调用。

1. Source/toolchain gate。当前三文件不存在时 exact失败 `UPSTREAM_NOT_ACCEPTED`；文件产生但 `acceptedUpstream` 仍为空时 exact失败 `UPSTREAM_SOURCE_UNPINNED`。第 2.5 节解锁时只把三条 literal SHA加入该 object并更新 WO-001 doc hash，随后预期 exit `0`：

```json
["node","--input-type=module","--eval","import{createHash}from'node:crypto';import{existsSync,readFileSync}from'node:fs';const j=f=>JSON.parse(readFileSync(f,'utf8'));if(process.version!=='v24.14.0'||j('node_modules/typescript/package.json').version!=='5.9.3'||j('node_modules/vitest/package.json').version!=='4.1.10')throw new Error('TOOLCHAIN_DRIFT');const p={'docs/product/requirements.md':'01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc','docs/product/architecture.md':'7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d','docs/items/ITEM-02-runtime-host-storage/contract.md':'58ef4bce754b45abaaa67a51ab142513ca62f77ee02254df7484813e584c601b','docs/items/ITEM-05-contract-product-function/plan.md':'0e026c599d27efc2221b3287eeb67f289c6a740a454ea8c96de357653a354c39','docs/items/ITEM-05-contract-product-function/contract.md':'4574f292ec916b2c2c8eddf14ed8658c0504cd036fe25dc6bc454c8606180937','docs/items/ITEM-05-contract-product-function/behavior.md':'0a0eb06518017abdce042a255cc4a3e11b7d25006cc07c07a2adeb339771c161','docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-001.md':'e30332b57859d552240f86998e993ab0e9dd433daad92a01bcff47da26501116','packages/sdk/src/kernel/sha256.ts':'09a9e4645d8f60a6f879fc4934e499c4f848a3727b8682de2b2bec775f4755fc'};const acceptedUpstream={};const required=['packages/sdk/src/function/domain/contract.ts','packages/sdk/test/fixtures/item-05/contracts-valid-v1.json','packages/sdk/test/fixtures/item-05/contracts-hostile-v1.json'];if(required.some(f=>!existsSync(f)))throw new Error('UPSTREAM_NOT_ACCEPTED');if(Object.keys(acceptedUpstream).length!==required.length||required.some(f=>!acceptedUpstream[f]))throw new Error('UPSTREAM_SOURCE_UNPINNED');for(const[f,h]of Object.entries({...p,...acceptedUpstream})){const a=createHash('sha256').update(readFileSync(f)).digest('hex');if(a!==h)throw new Error('SOURCE_DRIFT:'+f)}"]
```

2. Read-only fixture closed gate：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const read=p=>JSON.parse(readFileSync(p,'utf8')),exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...k].sort().join(',');const v=read('packages/sdk/test/fixtures/item-05/contracts-valid-v1.json'),h=read('packages/sdk/test/fixtures/item-05/contracts-hostile-v1.json');const vi='scalar-null,scalar-boolean,integer-bounds,number-exclusive-bounds,string-unicode-bounds,object-closed,object-typed-additional,array-homogeneous,array-closed-tuple,const-value,enum-values,all-of,any-of-nullable,one-of-tagged,local-def-ref,semantic-validator'.split(','),hi='definition-extra-key,contract-id-invalid,direction-invalid,dialect-invalid,attachment-descriptor-invalid,limits-shape-invalid,limits-range-invalid,schema-not-object,schema-empty,keyword-unknown,keyword-regex,keyword-format,ref-remote,ref-missing,ref-cycle-self,ref-cycle-mutual,ref-sibling,defs-nested,object-open,required-duplicate,array-open,combinator-invalid,numeric-range-invalid,enum-duplicate,schema-bytes-exceeded,schema-depth-exceeded,schema-nodes-exceeded,schema-properties-exceeded,const-value-limit-exceeded,ref-hops-exceeded,precedence-contract,precedence-schema,precedence-reference,precedence-limit'.split(',');for(const[x,id,ids]of[[v,'FX-ITEM-05-001',vi],[h,'FX-ITEM-05-002',hi]])if(!exact(x,['schemaVersion','fixtureId','dialect','cases'])||x.schemaVersion!==1||x.fixtureId!==id||x.dialect!=='prologue-json-schema-2020-12@1'||x.cases.map(c=>c.caseId).join(',')!==ids.join(',')||new Set(ids).size!==ids.length)throw new Error('FIXTURE:'+id);if(v.cases.reduce((n,c)=>n+c.examples.valid.length,0)!==29||v.cases.reduce((n,c)=>n+c.examples.invalid.length,0)!==37||v.cases.some(c=>!exact(c,['caseId','definition','examples','expected'])||!exact(c.examples,['valid','invalid']))||h.cases.some(c=>!exact(c,['caseId','mutation','definition','expectedIssue'])||c.mutation!==c.caseId)||/bearer|authorization|secret|tokenValue|prompt|responseBody|endpoint|\/Users\//i.test(JSON.stringify([v,h])))throw new Error('FIXTURE_CONTENT')"]
```

3. Focused Vitest：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/schema-validation.test.ts"]
```

4. Strict direct TypeScript：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/function/domain/contract.ts","packages/sdk/src/function/domain/schema-validation.ts","packages/sdk/test/item-05/schema-validation.test.ts"]
```

5. Production source-boundary scan：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const s=readFileSync('packages/sdk/src/function/domain/schema-validation.ts','utf8'),im=[...s.matchAll(/from\\s+\"([^\"]+)\"/g)].map(x=>x[1]).sort();if(im.join(',')!=='../../kernel/sha256.js,./contract.js'||!s.includes('compileContractDefinitionV1')||!s.includes('sha256Digest'))throw new Error('IMPORT_OWNER');for(const x of ['node:','JSON.parse(','RegExp','localeCompare','crypto.subtle','fetch(','XMLHttpRequest','WebSocket','readFile','writeFile','process.env','Date.now','Math.random','eval(','new Function','import(','ajv','zod'])if(s.includes(x))throw new Error('FORBIDDEN:'+x)"]
```

6. Scoped whitespace：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';for(const f of['packages/sdk/src/function/domain/schema-validation.ts','packages/sdk/test/item-05/schema-validation.test.ts']){const s=readFileSync(f,'utf8');if(!s.endsWith('\\n')||/[\\t ]+$/m.test(s)||s.includes('\\r'))throw new Error('WHITESPACE:'+f)}"]
```

### 7.6 Definition of Done 与 handoff

全部条件同时成立：

1. 第 2.5 节三项解锁，页首在实现前为 `ready / ready`；command 1已含三条 actual upstream SHA且 exit `0`。
2. 两个 allowlist path是本任务全部新改动；fixture/contract/readme/docs与denylist零写入，无 dependency/export/generated output。
3. 两入口、25 data issue、3 context issue、receipt union、CVF/preimages、freeze与 context recompile-to-trust exact。
4. fixture 16/34 cases与29/37 examples closed gate通过；test-local八组矩阵 count、case id、coverage exact。
5. independent oracle先于 candidate import；全部第 7.4 节 mutants有明确 kill assertion，无 candidate-derived expected。
6. positive、negative、boundary+1、issue cap、ref/combinator/unique、repeat、concurrency、caller mutation、crash/restart与redaction全部通过。
7. 第 7.5 节六条 argv全部 exit `0`，无 skipped/todo/only、unhandled rejection或 flaky retry。
8. Handoff只报告两个 changed paths、六条命令结果与 unresolved；成功时 unresolved exact为 `无`，不生成额外结果目录或状态文件。

## 8. 失败与恢复

### 8.1 Data / context failure

- data invalid：返回一个 frozen invalid receipt；local source copy/tree/frame丢弃，typed value物理 absent，外部 call/write count `0`。
- context invalid/mismatch：在读取 value/source前同步抛一个 frozen safe error；不把 upstream compiler error/cause透传。
- accepted SHA helper throw或digest lexical错误是 implementation/source violation，不伪装成 user data issue，不返回 partial receipt；focused test失败并停止。
- OOM/process kill不是 stable data error；无 durable mutation，恢复只是在健康进程重跑。

### 8.2 取消、timeout、crash 与 restart

- caller cancel只在调用前决定是否调用；本同步 API进行中无 signal/deadline seam。调用结束后上层 terminal已被cancel可丢弃结果，但本模块不发布任何状态。
- return前 crash：无成功 result；同 accepted bytes/context重跑。return后 crash：durable truth只由 future application/ITEM-04 receipt决定。
- invalid/valid结果本身不触发 Provider retry、resource reread或semantic callback。Restart local validation与Provider是否已dispatch的关系由外层 exact resource/Attempt truth决定。
- 无 rollback：本模块没有外部 mutation、temp cache、queue、registry或lease。

### 8.3 实现中发现 Contract 缺口

若实现必须改变任一 upstream symbol、API union、grammar、number/Unicode、limit/counting、schema assertion/order、issue/path/cap、CVF/preimage、trust/cancel边界或 allowlist，立即停止且产品 diff保持 0。Handoff逐项给出：

1. exact 缺失 symbol/case；
2. 唯一 owner（ITEM-02、ITEM-05 WO-001/Contract/Behavior或后续 application owner）；
3. 最小 source/document修订；
4. 可机器判定的解锁条件。

不得用 candidate实现、第三方库、Provider behavior、下游 incomplete Port或 fixture runtime output反向决定 Contract。

## 9. 开工顺序

1. **Preflight：** 确认页首 `ready / ready`；若仍 blocked，只报告第 2.5 节，产品写入为 0。
2. **Pin gate：** 维护者先补 actual upstream hashes并原样运行第 7.5 节 command 1；任一 drift停止。
3. **Fixture/oracle first：** 运行 command 2；创建 focused test的 closed matrices与 independent parser/CVF/hash oracle，再 dynamic import不存在的 candidate，确认红灯只因 target module missing。
4. **Domain implementation：** 创建 `schema-validation.ts`；只 import accepted compiler/SHA，按第 4.8 节固定phase实现，不预建 Port/semantic/application surface。
5. **Focused verify：** 依次运行 commands 2→3→4→5；失败按最早 Contract case修正，不放宽 fixture、issue或 source scan。
6. **Scope verify：** 运行 command 6；对比开工前后 in-memory `git status`，确认只有两个 allowlist path是本任务新增，不清理/回滚共享工作树其他改动。
7. **Handoff：** 按第 7.6 节报告 changed paths、六条 exact结果与 unresolved，由维护者复核后更新执行状态。
