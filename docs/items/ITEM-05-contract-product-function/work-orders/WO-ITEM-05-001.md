# WO-ITEM-05-001 Contract schema dialect 与 deterministic compiler

> 这是本 Work Order 的唯一开工入口。逐任务设计已经闭合；执行者只读取本文件和第 2 节列出的 exact accepted source，不从相邻 Item、未来实现、历史 SDK 或聊天记录补猜 schema、fingerprint、错误、owner 或测试语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-001` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | `CTR-ITEM-05-001` / `BEH-ITEM-05-002`、`BEH-ITEM-05-007` |
| Dialect / compiler schema | `prologue-json-schema-2020-12@1` / `1` |

**当前结论：设计可评审，产品代码不可开始。** ITEM-02 的唯一同步 SHA source 已 accepted；但 Plan 明示的 `WO-ITEM-06-001`～`004` 尚未全部 `done`，其 shared Admin source 当前不存在。四项全部验收并完成第 2.4 节的 status-only 解锁前，本任务保持 `blocked`，不得复制 Admin primitive 或删除前置来绕过。

## 1. 功能与目标

本任务交付 ITEM-05 唯一的 Contract schema declaration 与无 I/O compiler。App 后续可提交版本化 `ContractDefinition`；Runtime 在任何 Admin write 或 value validation 前，把它收敛为 detached、deep-frozen、可重算的 definition/schema、canonical JSON、metrics 和三个 domain-separated SHA-256 fingerprint。非法 definition 必须在 hash 结果、Admin I/O 或其他可见 mutation 前，以一个稳定且无正文的 issue 拒绝。

### 1.1 用户结果

- App 写一次明确的 dialect-1 Contract，后续 ProductFunction、ModelCall、Agent、Tool 和 AppData 消费同一 `JsonSchema` 类型与 fingerprint identity。
- object insertion order、并发调用、重启或 caller 在返回后修改原对象，都不改变已编译结果。
- unsupported keyword、开放 object/array、bad local ref、递归 ref、过大 schema 和错误 limits 均 fail closed；Runtime 不执行 schema 中的代码、regex、format callback 或 network ref。
- 下游能把 `schemaFingerprint`、`limitsFingerprint` 与 `definitionFingerprint` 分开冻结：schema 相同但 limits/validator 改变时，不会被误认成同一 Contract definition。

### 1.2 本任务唯一 outcome

创建恰好四个 owner 文件：

| 文件 | 唯一职责 | 输入 → 输出 |
|---|---|---|
| `packages/sdk/src/function/domain/contract.ts` | ITEM-05 唯一 `JsonSchema`/limits/compiler/error declaration 与 pure implementation | `unknown ContractDefinition` 或 typed schema input → immutable compiled value；否则 `ContractSchemaError` |
| `packages/sdk/test/fixtures/item-05/contracts-valid-v1.json` | literal valid/canonical/fingerprint oracle | closed synthetic cases → literal expected canonical JSON、digests、metrics |
| `packages/sdk/test/fixtures/item-05/contracts-hostile-v1.json` | closed hostile mutation oracle | one mutation per case → exact first issue code/path |
| `packages/sdk/test/item-05/contract-schema.test.ts` | independent oracle、behavior、source-boundary 与 mutation-strength test | 两份 fixture + test-local oracle + candidate module → assertions |

`contract.ts` 是唯一生产 write owner；另外三个文件只属于本 Action 的验收面。当前仓库不存在 `packages/sdk/src/function/`，因此四项均为 create；若开工时任一目标已由其他 Action 创建或内容不属于本 WO，停止并由维护者裁决 owner，不覆盖。

### 1.3 明确非目标

- 不解析 Provider 返回的 JSON text，不校验 instance value 是否匹配 schema；这是 `WO-ITEM-05-002`。
- 不实现 Contract create/update/get/list/delete、CAS、repository、cursor、ledger 或 receipt；这是 `WO-ITEM-05-004` 消费 ITEM-06 的职责。
- 不注册或执行 semantic validator callback，不实现 attachment/restart lease；这是 `WO-ITEM-05-003` 及后续 application slice。
- 不实现 ProductFunction definition、prepare/run/replay/retry、ModelCall、Agent、Tool、AppData 或 UI。
- 不新增 public facade、package export、API report、dependency、schema library、generated product type 或兼容层。
- 不支持完整 JSON Schema 2020-12；只支持第 4.2 节的 inert assertion 闭集。
- 不读取 secret、环境变量、文件、网络、Host、clock 或 random；不把 test double 当成 Host 安全或持久化证明。

## 2. 必要背景与系统边界

### 2.1 产品与架构来源

本任务落实 `F-01`（App Contract 注册）、`KIT-02`（App-defined Contract/ProductFunction recipe）和 typed finite capability 的底层 schema identity。全局边界仍是：Domain 不做 I/O；Application 编排；Port 定义外部边界；Host 才是 secret、网络、文件和 OS 权限的最终执行者。本 compiler 位于 Domain，不能跨层取得任何 Port 或 Host handle。

### 2.2 冻结 source pins

下表 digest 是本 WO 完成设计时的 SHA-256 source truth。开工 gate 必须逐字节重算；任一不匹配均是 `source_drift`，产品写入为 0，并由对应 owner 先评审，不创建 local shim。

| Source | 声明版本 / 唯一事实 | SHA-256（hex） |
|---|---|---|
| `docs/product/requirements.md` | `F-01`、`KIT-02` 与 P0 Contract 安全边界 | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` |
| `docs/product/architecture.md` | `domain → application → port → adapter`、single owner、Host boundary | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` |
| `docs/items/ITEM-02-runtime-host-storage/contract.md` | Contract `1.0.0-rc.22`；同步 SHA 唯一 owner | `58ef4bce754b45abaaa67a51ab142513ca62f77ee02254df7484813e584c601b` |
| `docs/items/ITEM-05-contract-product-function/plan.md` | spec `1.0.0-rc.2`；ACT/fixture/write owner | `0e026c599d27efc2221b3287eeb67f289c6a740a454ea8c96de357653a354c39` |
| `docs/items/ITEM-05-contract-product-function/contract.md` | Contract `1.0.0-rc.2`；dialect/preimage/error source | `4574f292ec916b2c2c8eddf14ed8658c0504cd036fe25dc6bc454c8606180937` |
| `docs/items/ITEM-05-contract-product-function/behavior.md` | Behavior `1.0.0-rc.2`；deny/concurrency source | `0a0eb06518017abdce042a255cc4a3e11b7d25006cc07c07a2adeb339771c161` |
| `docs/items/ITEM-06-admin-registry/contract.md` | Contract `1.0.0-rc.7`；future shared Admin seam | `73748e8007148dae1082baef9f7939f4a8c55dad02c3feb4ed5a22b4efe2eac4` |
| `docs/items/ITEM-06-admin-registry/behavior.md` | Behavior `1.0.0-rc.8`；future Admin deny/concurrency | `6184404bed53035d48d5ec3e00451a85a2973a24f1673ffeb9f5b9c5e64175cb` |
| `packages/sdk/src/kernel/sha256.ts` | accepted `sha256Digest(Uint8Array)` 唯一同步 browser-safe implementation | `09a9e4645d8f60a6f879fc4934e499c4f848a3727b8682de2b2bec775f4755fc` |

本任务只从 `../../kernel/sha256.js` value-import `sha256Digest`。它不导入 `ExactRef`、Admin、Store 或 Host；`ExactRef` 的唯一 declaration 仍在 `packages/sdk/src/kernel/identity.ts`，本任务不重声明。

### 2.3 真实直接上游与下游

| 关系 | 唯一 owner / source | 本任务依赖或提供的 exact seam |
|---|---|---|
| accepted direct source | ITEM-02 `WO-ITEM-02-001` | `sha256Digest(Uint8Array): sha256:<lowercase hex>`；不得复制 SHA 或用 Node/WebCrypto 替代生产实现 |
| declared execution predecessors | ITEM-06 `WO-ITEM-06-001`～`004` | accepted exact-ref/snapshot/error、mutation、query、delete primitives；本 compiler 不调用它们，但其 accepted state 是 Plan 冻结的开工前置 |
| immediate ITEM-05 consumer | `WO-ITEM-05-002` | import `JsonSchema`、compiled schema、limits 和 safe issue vocabulary，唯一实现 instance syntax/schema validation |
| immediate ITEM-05 consumer | `WO-ITEM-05-004` | 在 Admin write 前调用 `compileContractDefinitionV1`，再用 accepted ITEM-06 CAS/persistence seam |
| immediate ITEM-05 consumer | `WO-ITEM-05-006` | ProductFunction definition 只引用 exact Contract snapshots/fingerprints，不解释第二套 schema |
| external direct design consumer | ITEM-03 `WO-ITEM-03-011` | type-only import sole `JsonSchema`；structured output 使用相同 dialect/fingerprint/limits，不复制 parser/compiler |
| type-only consumers | ITEM-14、ITEM-20、ITEM-21、ITEM-27 | import ITEM-05 `JsonSchema`；不得另声明 alias、canonicalizer 或 keyword profile |

下游需要 syntax/value validator、Contract use lease 或 semantic callback 的部分不属于本 WO 的假实现面；它们必须等待各自 ITEM-05 Work Order accepted。

### 2.4 唯一执行 blocker 与精确解锁条件

| Blocker | 唯一 owner | 最小修订 | 精确解锁条件 |
|---|---|---|---|
| `WO-ITEM-06-001`～`004` 当前均非 `done`，其声明的 `packages/sdk/src/kernel/admin/` source 未全部存在 | ITEM-06 各 WO | 只实现并验收各自 allowlist；不得由 ITEM-05 补写 | 四个 WO 均为 `ready / done`，其 focused test/typecheck 通过，声明 exports 与 ITEM-06 Contract `1.0.0-rc.7` 一致 |
| upstream accepted source digest 尚不能在本页记录，因为 source 未产生 | ITEM-06 + 本 WO 维护者 | 上游完成后在本节追加实际 source path + SHA-256 行，并只把页首执行状态改为 `ready` | 新增 pins 可重算、无 Contract/Behavior/preimage/error/owner 漂移，且第 7.5 节 source-pin gate 更新后 exit `0` |

上面是执行前置缺失，不是 schema 设计缺失，所以 `设计状态=ready`、`执行状态=blocked`。若 upstream 完成时实际 export 迫使本任务改变 public/port Contract、schema dialect、error 或 write allowlist，则不能做 status-only 解锁：必须把设计退回 `incomplete` 并由唯一 owner 最小修订。

## 3. 架构位置与调用链

### 3.1 完整产品调用链

```text
App adapter
→ future @prologue/sdk public Contract facade
→ WO-ITEM-05-004 ContractAdmin application service
→ compileContractDefinitionV1（本 WO；pure domain fence）
→ ITEM-06 shared Admin mutation/query/delete primitive
→ ITEM-02 AtomicStore Port
→ Host adapter
→ immutable Contract snapshot / mutation receipt

ProductFunction 或 ModelCall consumer
→ exact Contract snapshot（schema + limits + fingerprints）
→ WO-ITEM-05-002 instance syntax/schema validator
→ later semantic attachment
→ typed result 或 bounded safe issue
```

本 Action 实际执行到第一条链的 compiler fence 即停止：

```text
unknown caller value
→ closed plain-data read
→ definition/limit/schema/ref validation
→ detached canonical copy + metrics
→ canonical JSON + domain-separated SHA-256
→ deep-frozen CompiledContractDefinitionV1
   or one frozen ContractSchemaError
```

### 3.2 模块生产 / 消费边界

| 模块 | 生产 | 消费 | 永久禁止 |
|---|---|---|---|
| `function/domain/contract.ts` | types、pure compilers、safe error | ITEM-02 SHA helper | Store、Clock、Host、network、filesystem、public facade、callback、global mutable registry |
| valid fixture | literal canonical/fingerprint/metric facts | JSON syntax only | production helper 生成 expected、用户正文、secret、绝对路径 |
| hostile fixture | literal mutation + first issue oracle | JSON syntax only | executable payload、oversized真实正文、regex/code、raw cause |
| test | independent canonical/hash oracle、source scan、candidate assertions | Node test-only `crypto`/`fs`、Vitest | 作为第二生产 owner、修改 fixture、声称真实 Host/多进程保证 |

### 3.3 状态与副作用

Compiler 没有领域持久状态。单次调用的 local phase 只能是：

```text
reading → structurally_safe → semantically_valid → canonicalized → hashed → returned
   └──────────────── any failure ───────────────→ rejected（local data discarded）
```

没有 prepare/commit、receipt、event、idempotency ledger、rollback 或 reconciliation write。唯一可观察结果是同步 return 或同步 throw；hash 只计算内存 bytes，不是外部副作用。

## 4. 技术逻辑

### 4.1 必须实现的 exact internal surface

`contract.ts` 只导出下列本 Action symbols；不得为了未来 WO 预建 Admin/public surface，也不得用无约束 `Record<string, unknown>` 代替 recursive type：

```ts
export type CanonicalJson =
  | null | boolean | number | string
  | readonly CanonicalJson[]
  | Readonly<{ readonly [key: string]: CanonicalJson }>;

export type JsonSchemaTypeName =
  | "null" | "boolean" | "object" | "array" | "number" | "integer" | "string";

export type JsonSchema = Readonly<{
  readonly $ref?: string;
  readonly $defs?: Readonly<{ readonly [name: string]: JsonSchema }>;
  readonly type?: JsonSchemaTypeName;
  readonly const?: CanonicalJson;
  readonly enum?: readonly CanonicalJson[];
  readonly allOf?: readonly JsonSchema[];
  readonly anyOf?: readonly JsonSchema[];
  readonly oneOf?: readonly JsonSchema[];
  readonly properties?: Readonly<{ readonly [name: string]: JsonSchema }>;
  readonly required?: readonly string[];
  readonly additionalProperties?: false | JsonSchema;
  readonly minProperties?: number;
  readonly maxProperties?: number;
  readonly prefixItems?: readonly JsonSchema[];
  readonly items?: false | JsonSchema;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly uniqueItems?: boolean;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly exclusiveMinimum?: number;
  readonly exclusiveMaximum?: number;
}>;

export interface ContractSemanticValidatorDescriptor {
  readonly kind: "product_function_v1" | "output_only_v1";
  readonly key: string;
  readonly version: string;
  readonly fingerprint: `sha256:${string}`;
}

export interface ContractLimitsV1 {
  readonly maxSchemaBytes: number;
  readonly maxSchemaDepth: number;
  readonly maxSchemaNodes: number;
  readonly maxSchemaProperties: number;
  readonly maxValueBytes: number;
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxObjectProperties: number;
  readonly maxArrayItems: number;
  readonly maxStringUtf8Bytes: number;
  readonly maxIssues: number;
}

export interface ContractDefinition {
  readonly contractId: string;
  readonly direction: "input" | "output";
  readonly schemaDialect: "prologue-json-schema-2020-12@1";
  readonly schema: JsonSchema;
  readonly semanticValidator?: ContractSemanticValidatorDescriptor;
  readonly limits: Readonly<ContractLimitsV1>;
}

export interface ContractSchemaMetrics {
  readonly canonicalBytes: number;
  readonly maxDepth: number;
  readonly nodeCount: number;
  readonly propertyDeclarationCount: number;
  readonly maxRefHops: number;
}

export interface CompiledJsonSchemaV1 {
  readonly schemaDialect: "prologue-json-schema-2020-12@1";
  readonly schema: JsonSchema;
  readonly schemaCanonicalJson: string;
  readonly schemaFingerprint: `sha256:${string}`;
  readonly metrics: ContractSchemaMetrics;
}

export interface CompiledContractDefinitionV1 {
  readonly definition: ContractDefinition;
  readonly compiledSchema: CompiledJsonSchemaV1;
  readonly limitsFingerprint: `sha256:${string}`;
  readonly definitionCanonicalJson: string;
  readonly definitionFingerprint: `sha256:${string}`;
}

export type ContractSchemaIssueCode =
  | "CONTRACT_SHAPE_INVALID"
  | "CONTRACT_ID_INVALID"
  | "CONTRACT_DIRECTION_INVALID"
  | "CONTRACT_DIALECT_UNSUPPORTED"
  | "CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID"
  | "CONTRACT_LIMIT_INVALID"
  | "SCHEMA_SHAPE_INVALID"
  | "SCHEMA_UNSUPPORTED_KEYWORD"
  | "SCHEMA_KEYWORD_INVALID"
  | "SCHEMA_CONSTRAINT_INVALID"
  | "SCHEMA_REFERENCE_INVALID"
  | "SCHEMA_REFERENCE_MISSING"
  | "SCHEMA_REFERENCE_CYCLE"
  | "SCHEMA_LIMIT_EXCEEDED";

export interface ContractSchemaError extends Error {
  readonly code: "CONTRACT_INVALID";
  readonly retry: "never";
  readonly recovery: "fix_input";
  readonly issueRefs: readonly Readonly<{
    code: ContractSchemaIssueCode;
    path: string;
  }>[];
}

export function compileJsonSchemaV1(input: Readonly<{
  schemaDialect: "prologue-json-schema-2020-12@1";
  schema: JsonSchema;
  limits: Readonly<ContractLimitsV1>;
}>): CompiledJsonSchemaV1;

export function compileContractDefinitionV1(
  input: unknown,
): CompiledContractDefinitionV1;
```

`ContractLimitsV1` 是 `ContractDefinition["limits"]` 的命名等价物，方便同文件复用；不得出现第二套字段或默认值。`compileJsonSchemaV1` 复用同一个 internal pipeline，只返回 compiled schema；它不能跳过 dialect、limits、closed graph、ref 或 canonical 检查。

### 4.2 Contract schema dialect 1

Dialect 是 JSON Schema 2020-12 的受限 assertion profile，不声称实现完整 vocabulary。每个 schema node 是至少含一个非 `$defs` assertion 的 ordinary plain object；boolean schema 不成立。支持 keyword 闭集如下：

| 类别 | 唯一支持 keyword | exact 约束 |
|---|---|---|
| Core | `$ref`、root-only `$defs` | `$ref` exact `#/$defs/<name>`；禁止 remote/dynamic/recursive ref |
| Any | `type`、`const`、`enum` | `type` 为单个 closed name；union 只用 `anyOf/oneOf` |
| Applicator | `allOf`、`anyOf`、`oneOf` | 同 node 最多一种；array 长度 `1..16` |
| Object | `properties`、`required`、`additionalProperties`、`minProperties`、`maxProperties` | object node 必须显式 `type:"object"` 且 `additionalProperties` 必填，只能 `false` 或 subschema |
| Array | `prefixItems`、`items`、`minItems`、`maxItems`、`uniqueItems` | array node 必须显式 `type:"array"` 且 `items` 必填；tuple 的 `prefixItems` non-empty，并仍有 tail `items` |
| String | `minLength`、`maxLength` | 必须显式 `type:"string"`；instance 长度按 Unicode code point |
| Number | `minimum`、`maximum`、`exclusiveMinimum`、`exclusiveMaximum` | 必须显式 `type:"number"|"integer"`；同方向 inclusive/exclusive 二选一 |

`$schema`、`$id`、`$anchor`、`$dynamicRef`、`$dynamicAnchor`、`pattern`、`patternProperties`、`format`、`multipleOf`、`not`、`if`、`then`、`else`、`contains`、`dependentRequired`、`dependentSchemas`、`propertyNames`、`unevaluatedProperties`、`unevaluatedItems`、annotation、content/media 及任何未列 keyword 都是 `SCHEMA_UNSUPPORTED_KEYWORD`。不得安装 Ajv/plugin 或用 Provider-native validation 代替本地 compiler。

### 4.3 Closed data graph 与 field rules

1. Plain object 的 prototype exact 为 `Object.prototype`；只接受 own enumerable data properties。拒绝 missing/extra/string 之外的 key、inherited/accessor/class/explicit `undefined`。Array prototype exact 为 `Array.prototype`，必须 dense，无 extra/symbol/accessor index。所有 descriptor value 在校验后复制，不把 caller object 留在输出中。
2. ECMAScript 没有可移植的 live Proxy 识别原语，因此本函数不是 hostile in-process object sandbox。extension/IPC/Host 的 untrusted input 必须先由其 owner JSON-decode/copy 成 fresh plain graph；revoked/throwing introspection 统一映射 safe shape error，不能泄漏 trap cause。
3. String/key 必须是 well-formed Unicode，无 unpaired surrogate。Canonical JSON number 必须 finite、非 negative zero、绝对值不大于 `Number.MAX_SAFE_INTEGER`。拒绝 bigint、symbol、function、`toJSON`、cycle 与 shared accessor execution。
4. `ContractDefinition` own keys exact 为 `contractId,direction,schemaDialect,schema,limits` 加可选 `semanticValidator`；可选字段 absent 与 explicit `undefined` 不等价，后者拒绝。
5. `contractId` UTF-8 bytes `1..128` 且 exact 匹配 `^[a-z][a-z0-9]*(?:[._:-][a-z0-9]+)*$`。
6. `semanticValidator` own keys exact 为 `kind,key,version,fingerprint`。`kind` 仅 `product_function_v1|output_only_v1`；`key` UTF-8 `1..128` bytes、`version` `1..64` bytes，均匹配 `^[A-Za-z0-9][A-Za-z0-9._:@-]*$`；fingerprint 匹配 `^sha256:[a-f0-9]{64}$`。
7. `$defs` 只在 root；name 匹配 `^[A-Za-z][A-Za-z0-9_-]{0,63}$`。`$ref` 与同 node 其他 assertion 互斥；唯一允许的 sibling 是 root `$defs`。
8. `properties` 和 `required` name 匹配 `^[A-Za-z_][A-Za-z0-9_.:-]{0,127}$`。`required` dense、无重复，每项必须在同 node `properties` 中声明。
9. `const` 与 `enum` 互斥；`enum` dense 且长度 `1..128`，按 canonical JSON bytes 判重。const/enum 内嵌 value graph 以 root depth `1` 独立应用 definition 的 value limits。
10. Size/count keywords `minProperties,maxProperties,minItems,maxItems,minLength,maxLength` 是 non-negative safe integer，不得大于对应 value limit，min 不得大于 max。Numeric bounds 可为负数，但必须 finite、非 negative zero、绝对值不大于 `Number.MAX_SAFE_INTEGER`；lower/upper 反转，或 exclusive bounds 形成空 interval，都是 constraint error。
11. Local ref 必须 exact 命中 root `$defs`；name 不 percent-decode。missing、self/mutual/indirect cycle 分别按第 4.7 节映射；最长 acyclic ref chain 不得超过 `maxSchemaDepth`。

### 4.4 Hard limits 与 metrics

`limits` own key set 必须 exact 等于以下 11 项；每项为 positive safe integer，不默认、不 clamp、不按环境猜测：

| Field | allowed range | actual counting semantics |
|---|---:|---|
| `maxSchemaBytes` | `1..262144` | schema canonical JSON UTF-8 bytes |
| `maxSchemaDepth` | `1..64` | schema root=`1`；每个 structural child `+1`；ref expansion 不计 structural depth |
| `maxSchemaNodes` | `1..4096` | root、`$defs`、property/item/combinator subschema object 总数 |
| `maxSchemaProperties` | `1..4096` | 全部 `properties` entries 总数；`$defs` entries 不计 instance property |
| `maxValueBytes` | `1..16777216` | 单个 instance/const canonical JSON UTF-8 bytes |
| `maxDepth` | `1..64` | instance/const root=`1` |
| `maxNodes` | `1..1000000` | instance/const scalar/container node 总数 |
| `maxObjectProperties` | `1..100000` | 任一 instance/const object own property count |
| `maxArrayItems` | `1..100000` | 任一 instance/const array length |
| `maxStringUtf8Bytes` | `1..8388608` | 任一 decoded instance/const string UTF-8 bytes |
| `maxIssues` | `1..100` | future syntax/schema/semantic safe issues；本 compiler 固定只报 1 |

先以表中 hard maximum 约束 hostile work，再按 caller configured value 判定。Compiler 对 reachable/unreachable 的全部 schema node做一次 structural preorder，输出：

- `canonicalBytes`：schema canonical JSON UTF-8 byte length；
- `maxDepth`：结构树最大 depth；
- `nodeCount`：schema object 总数；
- `propertyDeclarationCount`：全部 `properties` entry 总数；
- `maxRefHops`：任一 acyclic local-ref chain 的最大 edge 数；无 ref 为 `0`。

在访问/分配下一 node、property、array item 或 byte buffer 前做 hard bound check；绝不截断后返回成功。超过 absolute 或 configured schema/value limit 均为 `SCHEMA_LIMIT_EXCEEDED`。Absolute hostile bound 可早于 keyword error；未触及 absolute bound 时，第 4.7 节的 semantic/ref precedence 早于 configured metric limit。

### 4.5 Canonical JSON

Canonicalizer 只处理已复制的 `CanonicalJson`：

- object key 递归用 JS UTF-16 code-unit comparator `a < b ? -1 : a > b ? 1 : 0` 升序；不使用 locale；
- arrays 保留原顺序；schema combinator、tuple、required、enum 的 order 都有 Contract 意义，不排序；
- primitive/string 使用 ECMAScript `JSON.stringify` 的 lexical/escaping，且前置规则已排除 lossy values；
- 输出 UTF-8、无 whitespace、BOM、trailing newline；不调用 caller `toJSON`；
- returned definition、schema、descriptor、limits、metrics、issue arrays 和 nested values 全部 fresh recursively `Object.freeze`；canonical JSON 是 immutable string，不返回 shared `Uint8Array`。

### 4.6 Canonical preimage 与 fingerprint

`UTF8(s)` 是无 BOM 的 `TextEncoder().encode(s)`。`FRAME(x)` 是 4-byte unsigned big-endian byte length 后接 exact `x`；超过 `0xffffffff` 不可表示，但本 Contract hard limit 更窄。`SHA256` 只调用 ITEM-02 `sha256Digest`，返回 lowercase `sha256:<64 hex>`。

```text
schemaCanonicalBytes = UTF8(schemaCanonicalJson)

schemaFingerprint = SHA256(
  UTF8("prologue-json-schema-2020-12-v1\0")
  || FRAME(UTF8("prologue-json-schema-2020-12@1"))
  || FRAME(schemaCanonicalBytes)
)

limitsCanonicalBytes = UTF8(canonicalJson(limits))
limitsFingerprint = SHA256(
  UTF8("prologue-contract-limits-v1\0")
  || FRAME(limitsCanonicalBytes)
)

definitionCanonicalJson = canonicalJson({
  contractId,
  direction,
  limits,
  schema,
  schemaDialect,
  semanticValidator: semanticValidator ?? null
})
definitionFingerprint = SHA256(
  UTF8("prologue-contract-definition-v1\0")
  || FRAME(UTF8(definitionCanonicalJson))
)
```

Object key sorting决定 `definitionCanonicalJson` 最终顺序；上面字段排列仅表达 projection key set。Absent semantic descriptor 在 fingerprint projection 中显式为 `null`，但 returned `definition` 仍保持该 optional key absent。

### 4.7 固定算法与错误优先级

`compileContractDefinitionV1` 必须按以下阶段执行，并只抛最早 issue：

1. outer ordinary/closed graph preflight；root 非 object、throwing descriptor、symbol/cycle 等不能安全定位时 path=`""`；extra string key 指向其 RFC 6901 path；
2. definition field order：`contractId → direction → schemaDialect → semanticValidator → limits`；limits field 按第 4.4 节表格顺序；
3. schema/const safe graph 与 absolute hard bytes/depth/nodes/properties/value bounds；
4. schema structural preorder；每 node 先拒绝 code-unit 最小 unknown keyword，再按此 exact keyword order 校验 shape/type：`$ref,$defs,type,const,enum,allOf,anyOf,oneOf,properties,required,additionalProperties,prefixItems,items,minProperties,maxProperties,minItems,maxItems,uniqueItems,minLength,maxLength,minimum,exclusiveMinimum,maximum,exclusiveMaximum`；map key code-unit 升序，array index 升序；
5. cross-keyword/type/required/min-max/combinator/enum consistency；
6. refs 按 source node preorder：syntax → missing → cycle → max hops；
7. configured schema metrics/bytes 与 const/enum value limits。

RFC 6901 path root 为 `""`；segment 先 `~ → ~0`、`/ → ~1`，不 URI-decode。固定错误映射：

| Condition | issue code | path rule |
|---|---|---|
| outer not plain/closed、missing/extra/symbol/accessor/cycle | `CONTRACT_SHAPE_INVALID` | root 或 first offending definition key |
| bad `contractId` | `CONTRACT_ID_INVALID` | `/contractId` |
| bad direction | `CONTRACT_DIRECTION_INVALID` | `/direction` |
| bad dialect | `CONTRACT_DIALECT_UNSUPPORTED` | `/schemaDialect` |
| bad semantic descriptor | `CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID` | first descriptor field path |
| limits key/type/range | `CONTRACT_LIMIT_INVALID` | `/limits` 或 first limit field |
| schema/child/map/array not required plain shape | `SCHEMA_SHAPE_INVALID` | first schema location |
| any unlisted keyword | `SCHEMA_UNSUPPORTED_KEYWORD` | keyword path |
| supported keyword has wrong primitive/container shape；missing required `additionalProperties/items`；illegal `$ref` sibling/nested `$defs` | `SCHEMA_KEYWORD_INVALID` | keyword path；missing required key uses would-be key path |
| compatible keyword conflict、duplicate required/enum、bad min/max/combinator relation | `SCHEMA_CONSTRAINT_INVALID` | first keyword in exact keyword order that establishes invalid relation |
| `$ref` grammar/remote/percent form invalid | `SCHEMA_REFERENCE_INVALID` | `$ref` path |
| valid local ref target absent | `SCHEMA_REFERENCE_MISSING` | `$ref` path |
| self/mutual/indirect ref cycle | `SCHEMA_REFERENCE_CYCLE` | first source `$ref` in source preorder participating in cycle |
| absolute/configured bytes/depth/nodes/properties/value/ref-hop bound | `SCHEMA_LIMIT_EXCEEDED` | bound-owning schema/const location；definition-wide canonical byte overflow uses `/schema` |

Error `message` exact `CONTRACT_INVALID`。Enumerable own keys exact 为 `code,retry,recovery,issueRefs`；values exact 为 `CONTRACT_INVALID`,`never`,`fix_input`, frozen array length `1`。`name/message` 保持 non-enumerable；`stack` 必须为 `undefined`，没有 `cause`/`causeRef`/schema fragment/caller value/descriptor text/absolute path。错误对象与 nested issue 都 frozen。

### 4.8 禁止的替代实现

- 不复制 ITEM-02 SHA，不在生产 code import `node:crypto`、WebCrypto 或第三方 hash。
- 不用 `JSON.stringify(input)` 直接 canonicalize，不依赖 insertion order、locale、replacer 或 `toJSON`。
- 不用 Ajv/Zod/Provider parser、regex evaluator、dynamic import、`eval` 或 `Function` 扩展 dialect。
- 不以 recursion-only 实现暴露 stack exhaustion；结构扫描必须受 hard depth/node bound，允许 iterative implementation。
- 不以 mutable module-level Map/cache 保存 schema、ref 或 fingerprint；local Map/Set 只用于单次 bounded traversal。
- 不吞掉 unknown keyword，不填默认 limit，不把 invalid schema 自动“修好”，不返回 partial compile result。
- 不把 future Contract Admin、value validator 或 semantic callback 提前塞进 `contract.ts`。

## 5. Contract

### CTR-ITEM-05-001

**Surface：** ITEM-05 internal domain `CanonicalJson`、唯一 `JsonSchema`、`ContractLimitsV1`、`ContractDefinition`、compiled result/metrics、安全 issue/error types、`compileJsonSchemaV1` 与 `compileContractDefinitionV1`。本 WO 不新增 package public export；WO-004 后续在 Admin write 前消费该 surface。

**输入 / 输出：** 输入是 dialect exact `prologue-json-schema-2020-12@1` 的 closed plain schema/limits，或 `unknown` closed `ContractDefinition`。成功同步返回 fresh recursively frozen `CompiledJsonSchemaV1` / `CompiledContractDefinitionV1`，含 canonical JSON、metrics、`schemaFingerprint`、`limitsFingerprint`、`definitionFingerprint`；失败无 partial output/写入并同步抛一个 frozen `ContractSchemaError`。

**稳定错误：** public family 只为 `CONTRACT_INVALID`，`retry=never`、`recovery=fix_input`；`issueRefs` 恰好一个第 4.1 节 closed `ContractSchemaIssueCode` + RFC 6901 path，优先级与 redaction 由第 4.7 节固定。ITEM-06 的 not-found/revision/in-use error 由 WO-004 后续映射，不属于 compiler。

**Mock / 消费方：** compiler 是 pure deterministic surface，不需要生产 Mock；测试以 synthetic closed fixtures 和 test-local canonical/Node SHA oracle 直接调用。直接消费者是 WO-002、WO-004、WO-006 与 ITEM-03 WO-011；ITEM-14/20/21/27 仅 type-import `JsonSchema`。Mock 不声称 Admin durability、Host authority 或多进程并发保证。

**版本：** compiler schema `1`，dialect `prologue-json-schema-2020-12@1`。新增 optional TypeScript helper 只有不改变 accepted bytes/behavior 才可 additive；改变 keyword 闭集、closed shape、limits/ranges/counting、canonical lexical/key order、preimage/frame/domain tag、fingerprint、error code/path/precedence、freeze 或 trust boundary 都是 breaking/security review，必须先修 Contract/Behavior/WO。

## 6. 行为与边界

### 6.1 可观察行为矩阵

| 类别 | 场景 | exact oracle |
|---|---|---|
| Happy | 16 个 valid fixture cases | 每个 canonical JSON、三个 literal fingerprint、五项 metrics exact；所有返回 graph frozen |
| Equivalent order / BEH-007 | 同一 semantic object 反向 insertion order | canonical JSON/fingerprints byte-identical；schema array order不被改写 |
| Semantic change | 改 schema assertion、limit 或 descriptor identity 各一次 | 分别改变 schema/limits/definition 所属 fingerprint；无错误 |
| Outer deny / BEH-002 | extra/missing/class/accessor/symbol/explicit undefined/cycle | first exact safe issue；hash helper call count `0`；无输出 |
| Dialect deny | unknown/regex/format/remote ref/open object/open array | fixed issue code/path；无 Admin/Provider/Host 调用 |
| Boundary | exact hard/configured bytes/depth/nodes/properties/value/string/array/object/ref-hop boundary 与 `+1` | boundary succeeds；`+1` first stable `SCHEMA_LIMIT_EXCEEDED` |
| Idempotency | same input repeated 100 次 | every canonical/fingerprint/metric equal；无 key、cache 或 accumulating state |
| Concurrency | `Promise.all`/worker-style interleaving 调用不同 definitions | 每项只由自己 input 决定；无 cross-talk；与串行结果 identical |
| Caller mutation | compile 后递归修改原 input；尝试修改 returned graph | returned value/fingerprints 不变；strict mutation throws 或无变化；second compile 反映新的 input |
| Cancellation/timeout | caller 希望 abort | surface 不接受 `AbortSignal`、不 yield；调用前可不调用，调用后只同步 success/error；hard limits bound work |
| Crash/restart | process 在 return 前中止；随后同 input 新进程重跑 | 无 durable/partial state；重跑 byte-identical；不 reconcile、不 replay external work |
| Redaction | invalid value/descriptor 含 private marker | marker 不出现在 error enumerable JSON、message、issue/path 或 stack；production logs=0 |
| Trust boundary | revoked/throwing introspection；live Proxy | throwing introspection safe root error；不泄漏 cause。live Proxy 不被宣称为可移植 sandbox，外部不可信值须先 JSON-decode/copy |

### 6.2 幂等、并发与生命周期

- 函数没有 idempotency key，因为无 mutation；数学上的 same accepted bytes → same output 即幂等语义。
- 不读 clock/random/process identity，不保留 mutable singleton、memoization cache 或 background work。
- JS 单次调用同步完成；并发只可能是多个独立调用。每次使用 fresh local traversal state 和 fresh returned graph。
- Caller owns input；compiler 在 return 前完成全量 detached copy。Caller mutation 不构成写冲突，也不能改变已返回值。
- 无取消状态、timeout 状态、lease、CAS、receipt、event 或 terminal replay。未来 application timeout 不得改变 compiler 结果。

### 6.3 安全与隐私边界

- Schema 是 inert data；不执行 keyword value、regex、format、callback、remote ref、code generation 或 dynamic loader。
- Production source 唯一 import 是 browser-safe ITEM-02 SHA helper；没有 Node-only API、network、filesystem、Host、Store、secret 或 absolute path access。
- Error 只暴露 closed code/path；不暴露实际值、expected schema fragment、descriptor identity text、raw cause 或 stack。
- Hard bounds 在分配下一项前检查，防止无界 traversal/canonical buffer；test 的人工 oversized case 不含真实用户正文。
- 对 in-process Proxy 的不可识别性显式留在 trust boundary，不以测试 fake 伪造安全保证。App/extension/IPC adapter 对不可信输入先做自身 bounded JSON decode/copy。

### 6.4 唯一 write allowlist

执行 diff 必须恰好落在以下四个文件；少文件可因测试设计不完整而失败，多文件一律越界：

1. `packages/sdk/src/function/domain/contract.ts`
2. `packages/sdk/test/fixtures/item-05/contracts-valid-v1.json`
3. `packages/sdk/test/fixtures/item-05/contracts-hostile-v1.json`
4. `packages/sdk/test/item-05/contract-schema.test.ts`

### 6.5 永久 denylist

- 任何其他 ITEM-05 source/test/fixture、其他 Item、docs、examples、scripts、native/Rust/Tauri、Host/Store/Admin source。
- `package.json`、lockfile、tsconfig、package exports、API report、generated declaration/bundle/coverage/cache。
- ITEM-02 `sha256.ts`/identity source、ITEM-06 source、public facade、testing entrypoint。
- 第二 `JsonSchema`/SHA/error/canonicalizer owner、schema dependency、global registry/cache、产品 schema/entity/prompts。

若 allowlist 不足以实现本页 exact Contract，立即停止并按第 8.3 节 handoff；不得“顺手”扩大范围。

## 7. 验收

### 7.1 FX-ITEM-05-001 closed schema

`contracts-valid-v1.json` top-level own keys exact 为 `schemaVersion,fixtureId,dialect,cases`：

```ts
interface ValidFixtureV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-05-001";
  readonly dialect: "prologue-json-schema-2020-12@1";
  readonly cases: readonly {
    readonly caseId: ValidCaseId;
    readonly definition: ContractDefinition;
    readonly examples: {
      readonly valid: readonly CanonicalJson[];
      readonly invalid: readonly CanonicalJson[];
    };
    readonly expected: {
      readonly schemaCanonicalJson: string;
      readonly schemaFingerprint: `sha256:${string}`;
      readonly limitsFingerprint: `sha256:${string}`;
      readonly definitionCanonicalJson: string;
      readonly definitionFingerprint: `sha256:${string}`;
      readonly metrics: {
        readonly canonicalBytes: number;
        readonly maxDepth: number;
        readonly nodeCount: number;
        readonly propertyDeclarationCount: number;
        readonly maxRefHops: number;
      };
    };
  }[];
}
```

`ValidCaseId` exact、每项恰好一次且顺序固定：

```text
scalar-null
scalar-boolean
integer-bounds
number-exclusive-bounds
string-unicode-bounds
object-closed
object-typed-additional
array-homogeneous
array-closed-tuple
const-value
enum-values
all-of
any-of-nullable
one-of-tagged
local-def-ref
semantic-validator
```

所有 valid definition 自含下列 exact limits（不得用 fixture-level default/merge）：

```json
{"maxSchemaBytes":32768,"maxSchemaDepth":16,"maxSchemaNodes":256,"maxSchemaProperties":256,"maxValueBytes":65536,"maxDepth":16,"maxNodes":4096,"maxObjectProperties":512,"maxArrayItems":512,"maxStringUtf8Bytes":32768,"maxIssues":32}
```

`contractId` exact 为 `contract.<caseId>`，`schemaDialect` 均为 top-level dialect，
direction 除 `semantic-validator` 为 `output` 外均为 `input`。每个 schema/descriptor
blueprint exact 如下；JSON 中 object key 的书写顺序不是 expected canonical order，
oracle 必须自行排序：

| Case | exact `schema` / optional descriptor | exact `examples.valid` / `examples.invalid` |
|---|---|---|
| `scalar-null` | `{"type":"null"}` | `[null]` / `[0]` |
| `scalar-boolean` | `{"type":"boolean"}` | `[true,false]` / `[0,"true"]` |
| `integer-bounds` | `{"type":"integer","minimum":-10,"maximum":10}` | `[-10,0,10]` / `[-11,10.5,11]` |
| `number-exclusive-bounds` | `{"type":"number","exclusiveMinimum":0,"exclusiveMaximum":1}` | `[0.5]` / `[0,1,"0.5"]` |
| `string-unicode-bounds` | `{"type":"string","const":"💡","minLength":1,"maxLength":4}` | `["💡"]` / `["","light",1]` |
| `object-closed` | `{"type":"object","properties":{"enabled":{"type":"boolean"},"name":{"type":"string","minLength":1,"maxLength":32}},"required":["name"],"additionalProperties":false,"minProperties":1,"maxProperties":2}` | `[{"name":"n"},{"enabled":true,"name":"n"}]` / `[{}, {"name":"n","extra":true},{"name":1}]` |
| `object-typed-additional` | `{"type":"object","properties":{},"required":[],"additionalProperties":{"type":"integer","minimum":0},"minProperties":0,"maxProperties":4}` | `[{}, {"x":1}]` / `[{"x":-1},{"x":"1"},{"a":1,"b":2,"c":3,"d":4,"e":5}]` |
| `array-homogeneous` | `{"type":"array","items":{"type":"string","maxLength":8},"minItems":0,"maxItems":4,"uniqueItems":true}` | `[[],["a"],["a","b"]]` / `[["a","a"],["a","b","c","d","e"],[1]]` |
| `array-closed-tuple` | `{"type":"array","prefixItems":[{"type":"string"},{"type":"integer"}],"items":false,"minItems":2,"maxItems":2}` | `[["x",1]]` / `[["x"],["x",1,2],[1,1]]` |
| `const-value` | `{"const":{"a":[1,true,null],"é":"雪","𐀀":"astral"}}` | `[{"a":[1,true,null],"é":"雪","𐀀":"astral"}]` / `[{"a":[1,true,null],"é":"雪","𐀀":"changed"}]` |
| `enum-values` | `{"enum":["a","b",null]}` | `["a","b",null]` / `["c",0]` |
| `all-of` | `{"allOf":[{"type":"integer","minimum":0},{"type":"integer","maximum":10}]}` | `[0,5,10]` / `[-1,11]` |
| `any-of-nullable` | `{"anyOf":[{"type":"null"},{"type":"string","maxLength":8}]}` | `[null,"ok"]` / `[1,"123456789"]` |
| `one-of-tagged` | `{"oneOf":[{"type":"object","properties":{"kind":{"const":"a"}},"required":["kind"],"additionalProperties":false},{"type":"object","properties":{"kind":{"const":"b"},"value":{"type":"integer"}},"required":["kind","value"],"additionalProperties":false}]}` | `[{"kind":"a"},{"kind":"b","value":1}]` / `[{"kind":"a","value":1},{"kind":"c"}]` |
| `local-def-ref` | `{"$ref":"#/$defs/Node","$defs":{"Node":{"type":"object","properties":{"value":{"type":"string"}},"required":["value"],"additionalProperties":false}}}` | `[{"value":"ok"}]` / `[{}, {"value":"ok","extra":true}]` |
| `semantic-validator` | schema `{"type":"string","maxLength":16}`；descriptor `{"kind":"output_only_v1","key":"contract.output","version":"1.0.0","fingerprint":"sha256:0000000000000000000000000000000000000000000000000000000000000000"}` | `["ok"]` / `[17,"12345678901234567"]` |

`examples` 是 WO-002 的直接下游输入；本 WO 只验证它们是 closed
CanonicalJson、受 value limits 约束且与 case 一起冻结，不在 production compiler
内提前实现 instance validator。`expected` digest 是 literal，不在 fixture load 时调用
production helper生成。Cases 合计覆盖所有支持 keyword、absent/present
semantic descriptor、Unicode/code-unit key order、array-order preservation、root `$defs` +
`$ref` 和 `maxRefHops`。

### 7.2 FX-ITEM-05-002 closed schema

`contracts-hostile-v1.json` top-level own keys同样 exact 为 `schemaVersion,fixtureId,dialect,cases`，fixtureId 为 `FX-ITEM-05-002`。每个 case own keys exact 为 `caseId,mutation,definition,expectedIssue`；`mutation` exact 等于 `caseId`，禁止隐藏 patch DSL。`expectedIssue` own keys exact 为 `code,path`，code 属于 `ContractSchemaIssueCode`，path 是 literal RFC 6901。

Cases exact、每项恰好一次且按此顺序：

```text
definition-extra-key
contract-id-invalid
direction-invalid
dialect-invalid
attachment-descriptor-invalid
limits-shape-invalid
limits-range-invalid
schema-not-object
schema-empty
keyword-unknown
keyword-regex
keyword-format
ref-remote
ref-missing
ref-cycle-self
ref-cycle-mutual
ref-sibling
defs-nested
object-open
required-duplicate
array-open
combinator-invalid
numeric-range-invalid
enum-duplicate
schema-bytes-exceeded
schema-depth-exceeded
schema-nodes-exceeded
schema-properties-exceeded
const-value-limit-exceeded
ref-hops-exceeded
precedence-contract
precedence-schema
precedence-reference
precedence-limit
```

每个 hostile definition 从下列 base fact 独立写成 full JSON object，不在 fixture 中存
base ref/merge：`contractId="hostile.base"`、`direction="output"`、无 descriptor、
schema `{"type":"string","maxLength":8}`，limits 为第 7.1 节 exact limits。
每项只做下表 mutation；表内 code/path 就是 fixture literal：

| Case / mutation | exact first issue |
|---|---|
| `definition-extra-key`：加 `extra:true` | `CONTRACT_SHAPE_INVALID /extra` |
| `contract-id-invalid`：`contractId="Bad"` | `CONTRACT_ID_INVALID /contractId` |
| `direction-invalid`：`direction="sideways"` | `CONTRACT_DIRECTION_INVALID /direction` |
| `dialect-invalid`：`schemaDialect="prologue-json-schema-2020-12@2"` | `CONTRACT_DIALECT_UNSUPPORTED /schemaDialect` |
| `attachment-descriptor-invalid`：加 valid-shape descriptor，仅 `key="bad key"` | `CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID /semanticValidator/key` |
| `limits-shape-invalid`：删 `maxIssues` | `CONTRACT_LIMIT_INVALID /limits/maxIssues` |
| `limits-range-invalid`：`maxSchemaDepth=65` | `CONTRACT_LIMIT_INVALID /limits/maxSchemaDepth` |
| `schema-not-object`：`schema=true` | `SCHEMA_SHAPE_INVALID /schema` |
| `schema-empty`：`schema={}` | `SCHEMA_SHAPE_INVALID /schema` |
| `keyword-unknown`：`schema={"aaa":true,"type":"string"}` | `SCHEMA_UNSUPPORTED_KEYWORD /schema/aaa` |
| `keyword-regex`：在 base schema 加 `pattern:"a"` | `SCHEMA_UNSUPPORTED_KEYWORD /schema/pattern` |
| `keyword-format`：在 base schema 加 `format:"email"` | `SCHEMA_UNSUPPORTED_KEYWORD /schema/format` |
| `ref-remote`：`schema={"$ref":"https://invalid.example/schema"}` | `SCHEMA_REFERENCE_INVALID /schema/$ref` |
| `ref-missing`：root ref `Missing`，`$defs` 只有 valid `Ok` | `SCHEMA_REFERENCE_MISSING /schema/$ref` |
| `ref-cycle-self`：root ref `A`，`A` ref `A` | `SCHEMA_REFERENCE_CYCLE /schema/$defs/A/$ref` |
| `ref-cycle-mutual`：root ref `A`，`A→B`，`B→A` | `SCHEMA_REFERENCE_CYCLE /schema/$defs/A/$ref` |
| `ref-sibling`：root 同时 `$ref` 与 `type` | `SCHEMA_KEYWORD_INVALID /schema/$ref` |
| `defs-nested`：array `items` node 带 `$defs` + `type` | `SCHEMA_KEYWORD_INVALID /schema/items/$defs` |
| `object-open`：object schema 缺 `additionalProperties` | `SCHEMA_KEYWORD_INVALID /schema/additionalProperties` |
| `required-duplicate`：closed object `required=["a","a"]` | `SCHEMA_CONSTRAINT_INVALID /schema/required/1` |
| `array-open`：array schema 缺 `items` | `SCHEMA_KEYWORD_INVALID /schema/items` |
| `combinator-invalid`：`schema={"allOf":[]}` | `SCHEMA_KEYWORD_INVALID /schema/allOf` |
| `numeric-range-invalid`：`number minimum=2,maximum=1` | `SCHEMA_CONSTRAINT_INVALID /schema/maximum` |
| `enum-duplicate`：`schema={"enum":["x","x"]}` | `SCHEMA_CONSTRAINT_INVALID /schema/enum/1` |
| `schema-bytes-exceeded`：`maxSchemaBytes=1` | `SCHEMA_LIMIT_EXCEEDED /schema` |
| `schema-depth-exceeded`：`maxSchemaDepth=1`，array `items` child | `SCHEMA_LIMIT_EXCEEDED /schema/items` |
| `schema-nodes-exceeded`：`maxSchemaNodes=1`，array `items` child | `SCHEMA_LIMIT_EXCEEDED /schema/items` |
| `schema-properties-exceeded`：`maxSchemaProperties=1`，closed object properties `a,b` | `SCHEMA_LIMIT_EXCEEDED /schema/properties/b` |
| `const-value-limit-exceeded`：`maxStringUtf8Bytes=1`，`schema={"const":"雪"}` | `SCHEMA_LIMIT_EXCEEDED /schema/const` |
| `ref-hops-exceeded`：`maxSchemaDepth=2`，root `A→B→C`，三 defs structural depth 均 `2` | `SCHEMA_LIMIT_EXCEEDED /schema/$ref` |
| `precedence-contract`：`contractId="Bad"` + schema unknown `zzz` | `CONTRACT_ID_INVALID /contractId` |
| `precedence-schema`：`schema={"aaa":true,"type":42}` | `SCHEMA_UNSUPPORTED_KEYWORD /schema/aaa` |
| `precedence-reference`：root `$defs.A` missing ref、`$defs.B` self-cycle，root `anyOf` 分别 ref A/B | `SCHEMA_REFERENCE_MISSING /schema/$defs/A/$ref` |
| `precedence-limit`：`maxSchemaNodes=1`，root missing ref + one valid `$defs` node | `SCHEMA_REFERENCE_MISSING /schema/$ref` |

表中完整 definition 只包含 synthetic bounded data；bytes/depth/nodes/properties cases 通过较小 configured limit 的 `+1` 触发，不把 256 KiB 正文塞入 fixture。

JSON 无法表达 `undefined`、non-finite、negative zero、bigint、symbol、function、accessor、class、array hole、object cycle、unpaired surrogate 或 post-return mutation；测试必须以 test-local constructors 逐类补齐，不修改 fixture schema。Live Proxy 只验证文档 trust boundary，不写一个不可移植的“所有 Proxy 必可识别”断言。

### 7.3 Independent oracle

测试文件必须在 dynamic import candidate module 之前完成以下步骤；除 erased `import type` 外不得 static value-import production module：

1. 用 `fs.readFileSync + JSON.parse` 读取两 fixture，独立检查 exact key set、case count/order/uniqueness、digest lexical、path lexical、敏感 marker 和 closed nested shape。
2. 在 test 内实现小型 reference canonicalizer，只使用已知-valid fixture plain JSON；key comparator、primitive lexical、UTF-8 与 `FRAME` 逻辑不得 import production helper/constant。
3. 用 test-only `node:crypto#createHash("sha256")` 复算每个 literal expected fingerprint；先证明 fixture self-consistent，再 `await import("../../src/function/domain/contract.js")`。
4. Candidate 的 canonical JSON、digests、metrics、freeze/error 与 independent literal/reference 逐字段比较。测试不得在运行时把 candidate output 回写成 expected。
5. Source scan 证明 `contract.ts` 恰好从 `../../kernel/sha256.js` import `sha256Digest`，且没有 Node/WebCrypto、I/O、network、dynamic code、clock/random、public/Admin/Store import。

### 7.4 Mutation strength

验收测试必须杀死下列逻辑 mutant；只检查“throws”或 digest regex 不合格：

| Mutant | 必须失败的 oracle |
|---|---|
| native insertion-order stringify / locale sort | reverse insertion clone + Unicode key valid cases fingerprint mismatch |
| array/required/enum 被排序 | tuple、required order canonical literal mismatch；semantic order mutation必须改 fingerprint |
| 任一 domain tag、NUL、FRAME、dialect frame 被删/换序 | independent Node SHA 与 literal digest mismatch |
| UTF-16 `.length` 代替 UTF-8 bytes/code point | Unicode string + exact-boundary cases |
| unknown keyword ignored；regex/format allowed | `keyword-unknown/regex/format` exact issue cases |
| object/array implicit open/default | `object-open/array-open` exact issue + zero output |
| limits default/clamp/off-by-one | 每个 configured boundary success + `+1` error |
| last issue、object insertion order 或 ref traversal 决定 error | 四个 precedence cases exact code/path |
| missing ref treated false；cycle followed；ref hop off-by-one | missing/self/mutual/hops cases，无 hang/stack overflow |
| schemaFingerprint 混入 limits 或 definition descriptor；definition 忽略 descriptor | three independent semantic-change assertions |
| shallow freeze / returned alias / shared mutable bytes | recursive mutation、caller mutation、100-repeat/concurrency cases |
| production Node crypto/second SHA/global cache | source scan + isolated/concurrent results |

所有 14 个 `ContractSchemaIssueCode` 至少被 hostile fixture 或 runtime-only case精确命中一次；测试须断言 coverage set exact 等于 union，不只检查 subset。

### 7.5 Exact commands

全部命令 `cwd=/Users/yijunwang/code/prologue`，environment exact `CI=1`、`NO_COLOR=1`，timeout `180s`，expected exit `0`。冻结 toolchain 为 Node `v24.14.0`、TypeScript `5.9.3`、Vitest `4.1.10`；command 1 同时校验。不得通过 package runner 间接调用；argv 原样执行。

1. Frozen source-pin gate：

```json
["node","--input-type=module","--eval","import{createHash}from'node:crypto';import{readFileSync}from'node:fs';const readJson=f=>JSON.parse(readFileSync(f,'utf8'));if(process.version!=='v24.14.0'||readJson('node_modules/typescript/package.json').version!=='5.9.3'||readJson('node_modules/vitest/package.json').version!=='4.1.10')throw new Error('TOOLCHAIN_DRIFT');const p={'docs/product/requirements.md':'01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc','docs/product/architecture.md':'7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d','docs/items/ITEM-02-runtime-host-storage/contract.md':'58ef4bce754b45abaaa67a51ab142513ca62f77ee02254df7484813e584c601b','docs/items/ITEM-05-contract-product-function/plan.md':'0e026c599d27efc2221b3287eeb67f289c6a740a454ea8c96de357653a354c39','docs/items/ITEM-05-contract-product-function/contract.md':'4574f292ec916b2c2c8eddf14ed8658c0504cd036fe25dc6bc454c8606180937','docs/items/ITEM-05-contract-product-function/behavior.md':'0a0eb06518017abdce042a255cc4a3e11b7d25006cc07c07a2adeb339771c161','docs/items/ITEM-06-admin-registry/contract.md':'73748e8007148dae1082baef9f7939f4a8c55dad02c3feb4ed5a22b4efe2eac4','docs/items/ITEM-06-admin-registry/behavior.md':'6184404bed53035d48d5ec3e00451a85a2973a24f1673ffeb9f5b9c5e64175cb','packages/sdk/src/kernel/sha256.ts':'09a9e4645d8f60a6f879fc4934e499c4f848a3727b8682de2b2bec775f4755fc'};for(const[f,h]of Object.entries(p)){const a=createHash('sha256').update(readFileSync(f)).digest('hex');if(a!==h)throw new Error('SOURCE_DRIFT:'+f)}"]
```

2. Fixture closed-schema gate：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const read=p=>JSON.parse(readFileSync(p,'utf8'));const exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...k].sort().join(',');const v=read('packages/sdk/test/fixtures/item-05/contracts-valid-v1.json'),h=read('packages/sdk/test/fixtures/item-05/contracts-hostile-v1.json');const vi='scalar-null,scalar-boolean,integer-bounds,number-exclusive-bounds,string-unicode-bounds,object-closed,object-typed-additional,array-homogeneous,array-closed-tuple,const-value,enum-values,all-of,any-of-nullable,one-of-tagged,local-def-ref,semantic-validator'.split(','),hi='definition-extra-key,contract-id-invalid,direction-invalid,dialect-invalid,attachment-descriptor-invalid,limits-shape-invalid,limits-range-invalid,schema-not-object,schema-empty,keyword-unknown,keyword-regex,keyword-format,ref-remote,ref-missing,ref-cycle-self,ref-cycle-mutual,ref-sibling,defs-nested,object-open,required-duplicate,array-open,combinator-invalid,numeric-range-invalid,enum-duplicate,schema-bytes-exceeded,schema-depth-exceeded,schema-nodes-exceeded,schema-properties-exceeded,const-value-limit-exceeded,ref-hops-exceeded,precedence-contract,precedence-schema,precedence-reference,precedence-limit'.split(',');for(const[x,id,ids]of[[v,'FX-ITEM-05-001',vi],[h,'FX-ITEM-05-002',hi]])if(!exact(x,['schemaVersion','fixtureId','dialect','cases'])||x.schemaVersion!==1||x.fixtureId!==id||x.dialect!=='prologue-json-schema-2020-12@1'||!Array.isArray(x.cases)||x.cases.map(c=>c.caseId).join(',')!==ids.join(',')||new Set(ids).size!==ids.length)throw new Error('FIXTURE_SHAPE:'+id);for(const c of v.cases)if(!exact(c,['caseId','definition','examples','expected'])||!exact(c.examples,['valid','invalid'])||!Array.isArray(c.examples.valid)||!Array.isArray(c.examples.invalid)||c.examples.valid.length===0||c.examples.invalid.length===0||!exact(c.expected,['schemaCanonicalJson','schemaFingerprint','limitsFingerprint','definitionCanonicalJson','definitionFingerprint','metrics'])||!exact(c.expected.metrics,['canonicalBytes','maxDepth','nodeCount','propertyDeclarationCount','maxRefHops'])||!['schemaFingerprint','limitsFingerprint','definitionFingerprint'].every(k=>/^sha256:[a-f0-9]{64}$/.test(c.expected[k])))throw new Error('VALID_CASE:'+c.caseId);for(const c of h.cases)if(!exact(c,['caseId','mutation','definition','expectedIssue'])||c.mutation!==c.caseId||!exact(c.expectedIssue,['code','path'])||typeof c.expectedIssue.path!=='string')throw new Error('HOSTILE_CASE:'+c.caseId);if(/bearer|authorization|secret|tokenValue|prompt|responseBody|endpoint|\\\\Users\\\\/i.test(JSON.stringify([v,h])))throw new Error('SENSITIVE_FIXTURE')"]
```

3. Focused Vitest：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/contract-schema.test.ts"]
```

4. Strict direct TypeScript：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/function/domain/contract.ts","packages/sdk/test/item-05/contract-schema.test.ts"]
```

5. Production source-boundary scan：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const p='packages/sdk/src/function/domain/contract.ts',s=readFileSync(p,'utf8'),lines=s.split('\\n').filter(x=>x.trimStart().startsWith('import '));if(lines.length!==1||!lines[0].includes('{ sha256Digest }')||!lines[0].includes('from \"../../kernel/sha256.js\"'))throw new Error('IMPORT_OWNER');for(const x of ['node:','crypto.subtle','fetch(','XMLHttpRequest','WebSocket','readFile','writeFile','process.env','Date.now','Math.random','eval(','new Function','import('])if(s.includes(x))throw new Error('FORBIDDEN:'+x)"]
```

6. Scoped whitespace：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const p=['packages/sdk/src/function/domain/contract.ts','packages/sdk/test/fixtures/item-05/contracts-valid-v1.json','packages/sdk/test/fixtures/item-05/contracts-hostile-v1.json','packages/sdk/test/item-05/contract-schema.test.ts'];for(const f of p){const s=readFileSync(f,'utf8');if(!s.endsWith('\\n')||/[\\t ]+$/m.test(s)||s.includes('\\r'))throw new Error('WHITESPACE:'+f)}"]
```

### 7.6 Definition of Done 与 handoff

全部条件同时成立才完成：

1. 前置 status/source pins 已按第 2.4 节解锁，页首在实现前为 `ready / ready`。
2. 四个 allowlist 文件是全部产品 diff；denylist 零修改，无 dependency/export/generated output。
3. 两 fixture 分别恰好 16/34 cases，closed schema gate通过，无敏感/真实产品数据。
4. 两 compiler surface、14 issue codes、limits、canonical preimage、freeze 与 error shape exact。
5. independent oracle 先于 candidate import 校验 literal expected，全部 mutation-strength rows 有明确 kill assertion。
6. 正向、负向、boundary `+1`、precedence、repeat、concurrency、caller mutation、crash/restart、redaction 全部通过。
7. 第 7.5 节六条 argv 全部 exit `0`，无 skipped/todo/only、unhandled rejection 或 flaky retry。
8. Handoff 只报告四个 changed paths、六条命令结果与 unresolved；成功 handoff 的 unresolved exact 为 `无`，不新增独立结果归档目录。

## 8. 失败与恢复

### 8.1 Compiler failure / partial work

- 任一 input/schema/ref/limit failure：同步 throw one frozen error；local clone/canonical bytes/hash 丢弃，外部 write/callback/Provider/Host call count `0`。
- SHA helper 意外 throw 或产出不符合 lexical：这是 implementation/accepted-source violation，不映射为 input issue、不返回 partial compiled value；测试失败并停止。
- 内存耗尽或进程被杀不是可伪造的 stable input error；无 durable mutation，恢复只是在健康进程用同 accepted input 重跑。
- 无 rollback 动作，因为无外部 mutation。不得写 temp cache、恢复文件、schema registry 或 retry queue。

### 8.2 Crash、取消、重启

- return 前 crash：caller 没有成功 compiled value；重启重跑，结果由 input bytes 与 pinned Contract 唯一决定。
- return 后 crash：caller 若需 durable Contract，由未来 WO-004 的 Admin receipt 决定；本 compiler 不推断 commit。
- caller cancel 只在调用前生效；调用进行中没有 signal/promise/timeout seam。不得添加 hidden async worker 让取消语义分叉。
- 同 input 并发或重启没有 join/replay ledger；每次独立计算相同 bytes，这是预期而非 duplicate side effect。

### 8.3 实现中发现 Contract 缺口

若实现必须改变任一 type、keyword、limit/counting、canonical lexical/preimage、error/path/priority、trust boundary、upstream symbol 或 allowlist，立即停止且产品 diff 保持 0。Handoff 必须逐项给出：

1. exact 缺失 symbol/case；
2. 唯一 owner（ITEM-02、ITEM-05 Contract/Behavior 或 ITEM-06）；
3. 最小 source/document 修订；
4. 可机器判定的解锁条件。

不能用实现代码、fixture expected、历史 SDK/Ajv 行为或相邻 WO 反向决定设计。

## 9. 开工顺序

1. **Preflight：** 确认页首 `ready / ready`；若仍 `blocked`，只报告第 2.4 节 blocker，写入为 0。
2. **Pin gate：** 原样运行第 7.5 节 command 1，并核对新增 ITEM-06 accepted source pins；任一 drift 停止。
3. **Fixture first：** 只创建两 closed fixtures，运行 command 2；literal expected 由 test-local reference logic 计算后人工固化，不 import candidate。
4. **Test oracle：** 创建 focused test，先完成 fixture/independent canonical/hash/error/mutation assertions，再 dynamic import 尚未实现的 candidate，确认红灯原因仅为目标 module 缺失。
5. **Domain implementation：** 创建 `contract.ts`；只 import accepted SHA，按第 4.7 节固定 phase 实现，不预建后续模块。
6. **Focused verify：** 依次运行 commands 2→3→4→5；失败按最早 Contract case修正，不放宽 fixture或 error oracle。
7. **Scope verify：** 运行 command 6，并检查 Git diff 只有四个 allowlist paths；不清理、不回滚共享工作树其他改动。
8. **Handoff：** 按第 7.6 节只报告 changed paths、六条 exact结果和 unresolved；由维护者复核后更新执行状态。
