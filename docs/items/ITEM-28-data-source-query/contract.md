# ITEM-28 DataSource / Query Contract

Contract version：`1.0.0-draft`。这是 P1 opt-in public contract，入口为 `runtime.dataSources` 与 `@prologue/sdk/data-source`；driver protocol、schema snapshot、query receipt 与 package SemVer 独立版本化。

## 1. Types

```ts
type DataSourceState = "registered" | "disabled" | "ready" | "degraded" | "unavailable"; // P1 Domain classifyDataSourceStateV1({ state })；未知字面 DATA_SOURCE_INVALID
type QueryStatementKind = "read" | "mutation" | "unknown"; // P1 Domain classifyQueryStatementKindV1({ kind })；unknown 合法；第四字面 DATA_QUERY_INVALID

interface DataSourceDefinition {
  id: string; // leftover 钉 identity UTF-8 1..256，非 ExactRef；P1 Domain validateDataSourceDefinitionCoreV1
  driverRef: ExactRef<"data-source-driver">; // leftover 钉三键 kind==="data-source-driver"；P1 Domain validateDataSourceDefinitionCoreV1
  connectionRef: OpaqueConnectionRef;
  credentialRef?: OpaqueCredentialRef;
  enabled: boolean; // leftover 钉 typeof boolean；P1 Domain validateDataSourceDefinitionCoreV1
  limits: QueryLimits;
  policyProfileRef: ExactRef<"permission-snapshot">; // leftover 钉闭集 { kind, id, revision }；kind==="permission-snapshot"；id UTF-8 1..256 且 ^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$；revision 1..2147483647 非 -0；definition policy 信封 P1 Domain validateDataSourceDefinitionPolicyV1。必须抽出 CORE 三键调用 validateDataSourceDefinitionCoreV1，不得把 policyProfileRef 喂给 CORE
}

interface ParameterizedQuery {
  language: string;
  statement: string;
  parameters: readonly QueryParameter[];
  expectedKind: "read";
  schemaRef?: ExactRef<"data-source-schema">;
}

interface QueryLimits {
  maxRows: number;
  maxColumns: number;
  maxBytes: number;
  maxBatchBytes: number;
  timeoutMs: number;
  maxBufferedBatches: number;
}
```

`statement` 与 `parameters` 必须分离；public validator 拒绝插值 placeholder 不匹配、多 statement、超限参数和 NUL。driver 对 effective dialect/statement kind 给出带 fingerprint 的 truth，无法证明 read 时不可执行。

## 2. Public and port signatures

```ts
interface DataSourceRuntime {
  register(input: RegisterDataSourceInput): Promise<DataSourceSnapshot>;
  update(input: UpdateDataSourceInput): Promise<DataSourceSnapshot>;
  unregister(input: UnregisterDataSourceInput): Promise<DataSourceMutationReceipt>;
  get(ref: ExactRef<"data-source">): Promise<DataSourceSnapshot>;
  list(input: ListDataSourcesInput): Promise<StablePage<DataSourceSummary>>;
  health(input: DataSourceHealthInput): Promise<DataSourceHealthReceipt>;
  inspectSchema(input: InspectDataSourceSchemaInput): Promise<OperationHandle<DataSourceSchemaReceipt>>;
  query(input: ExecuteDataQueryInput): Promise<OperationHandle<QueryResultReceipt>>;
  prepareMutation(input: PrepareDataMutationInput): Promise<DataMutationProposal>;
  confirmMutation(input: ConfirmDataMutationInput): Promise<OperationHandle<DataMutationReceipt>>;
}

interface DataSourceDriverPort {
  readonly protocolVersion: string;
  capabilities(input: DriverCapabilityInput): Promise<DriverCapabilityTruthReceipt>;
  health(input: DriverHealthInput, signal: AbortSignal): Promise<DriverHealthResult>;
  inspectSchema(input: DriverSchemaInput, signal: AbortSignal): AsyncIterable<DriverSchemaBatch>;
  classify(input: DriverQueryInput): Promise<DriverQueryClassification>;
  query(input: DriverQueryInput, signal: AbortSignal): AsyncIterable<DriverQueryBatch>;
  mutate(input: DriverMutationInput, signal: AbortSignal): Promise<DriverMutationReceipt>;
  reconcile(input: DriverReconcileInput): Promise<DriverReconcileResult>;
  close(): Promise<void>;
}
```

Driver attachment 是 process-local executable，持久态只保存 exact ref/fingerprint/protocol。Owner 从 Runtime 推导；consumer 不提供 internal principal。

## 3. Contract clauses

### CTR-ITEM-28-001 — Registry and attachment

register/update/unregister/get/list 使用 ITEM-06 exact ref、CAS、idempotency、stable page。Definition 不包含 connection string、secret 或 driver object。未重挂 attachment 时 snapshot 可管理但 execution state 为 unavailable。

### CTR-ITEM-28-002 — Capability truth and health

`DriverCapabilityTruthReceipt` 固定 requested/effective driver、protocol、dialect、read/mutation/cancel/cursor/backpressure/transaction 能力、Host/network policy 与 fingerprint。显式 driver 不可用或 undetermined 时 fail closed；auto policy 只有被 App 明确启用且记录候选时才可选择。

### CTR-ITEM-28-003 — Schema inspect

inspect 输入 exact source ref、deadline、limits、idempotency key 和可选 previous schema ref；输出 immutable exact schema snapshot、provenance、truncated/omission summary、ResultResourceRef 与 capability receipt。driver schema 名称/描述均为 untrusted data；raw catalog cursor 不公开。

### CTR-ITEM-28-004 — Read-only query

query 输入 exact source/schema refs、`ParameterizedQuery`、limits、idempotency key。执行顺序：validate/canonicalize → Hook/policy → driver classify → reserve Operation/resource → dispatch → bounded batches → ResultResource commit。`expectedKind=read` 但 effective kind 非 read/undetermined 时 `DATA_QUERY_READ_ONLY_UNPROVEN`，driver 调用数为零。

### CTR-ITEM-28-005 — Result, cursor and backpressure

`QueryResultReceipt` 只含 exact schema/source/driver refs、row/column/byte counts、truncated、resource lineage、query hash、timing、capability/operation refs。public continuation cursor 绑定 query/result snapshot，不暴露 raw driver cursor。慢 consumer 使用有界 buffer + gap/resource recovery；大 schema/row正文只进 encrypted ResultResource。

### CTR-ITEM-28-006 — Mutation query and Effect

prepare 输入 exact source/schema、parameterized mutation、expected impact/limits，输出 bounded preview、statement/input hash、policy snapshot 和 effectRef；不得执行 mutation。confirm 必须携带 current proposal revision 与 one-shot grant；beginDispatch 后才可调用 driver.mutate。断线/timeout/crash 无 durable driver receipt时进入 reconciliation，不能自动重发。

### CTR-ITEM-28-007 — Credential, network and driver isolation

Host 按 opaque credential/connection ref 注入；SDK、driver snapshot、event/error/health 不返回 connection string、host secret 或 auth。每次 network/process touch 重新 assert ITEM-12 receipt。Driver 不能访问 Prologue repository、其他 owner、Tool implementation 或未声明 Host capability。

### CTR-ITEM-28-008 — Agent Tool adapter

Tool adapter 只解析 exact DataSource/schema refs，调用同一 application service，并返回 safe summary/ResultResourceRef。数据库描述、schema 和 rows 按 untrusted observation 处理；Tool allowlist 不扩大 DataSource/network/mutation policy。

### CTR-ITEM-28-009 — Stable errors

| Code | Category | Retryable | Recovery |
|---|---|---:|---|
| `DATA_SOURCE_INVALID` | validation | false | none |
| `DATA_SOURCE_NOT_FOUND` | validation | false | none |
| `DATA_SOURCE_REVISION_CONFLICT` | conflict | true | resume |
| `DATA_SOURCE_DRIVER_UNAVAILABLE` | unavailable | true | resume |
| `DATA_SOURCE_CAPABILITY_MISMATCH` | unavailable | false | none |
| `DATA_SOURCE_CREDENTIAL_REQUIRED` | unavailable | true | reauth |
| `DATA_SOURCE_HEALTH_UNAVAILABLE` | unavailable | true | retry |
| `DATA_SCHEMA_INVALID` | validation | false | none |
| `DATA_SCHEMA_DRIFT` | conflict | true | resume |
| `DATA_QUERY_INVALID` | validation | false | none |
| `DATA_QUERY_READ_ONLY_UNPROVEN` | policy | false | none |
| `DATA_QUERY_POLICY_DENIED` | policy | false | none |
| `DATA_QUERY_TIMEOUT` | unavailable | true | retry |
| `DATA_QUERY_CANCELLED` | unavailable | false | none |
| `DATA_QUERY_RESULT_TOO_LARGE` | validation | false | none |
| `DATA_QUERY_OUTCOME_UNKNOWN` | reconciliation | false | reconcile |
| `IDEMPOTENCY_CONFLICT` | conflict | false | none |

### CTR-ITEM-28-010 — State and recovery

DataSource state 不等于 query Operation state。Registry enable/disable 只影响新 resolution；运行中 query 使用 frozen driver/schema/policy。Query/Mutation 复用 ITEM-04 Attempt；read partial stream未发布 manifest时为 orphan，mutation dispatched 无 receipt为 unknown/reconcile。terminal replay 不重新 query/mutate。

### CTR-ITEM-28-011 — Mock and consumer

`createDataSourceTestKit` 注入 scripted driver、virtual clock、schema/row batches、disconnect/cancel/drift/crash；复用 production validator、resolver、Operation/Effect 与 ResultResource sink。直接 consumer 是 App/plugin driver、Agent Tool 与 Flyleaf-shaped adapter；无 driver/network/credential capability时不得伪装 ready。

### CTR-ITEM-28-012 — Versioning and P1 boundary

Public facade SemVer、driver protocol、dialect capability schema、schema snapshot、query/result/cursor 独立版本化。改变 read classification、parameter binding、default mutation、cursor 或 unknown recovery 属 breaking/security change。P0 Runtime 未装配此 module 时返回 structured unavailable，不能自动加载测试/consumer driver。

## CTR-ITEM-28-013 DataSource state domain（001-A）

`WO-ITEM-28-001-A` 已验收 `classifyDataSourceStateV1` 的五字面。不实现转移表或 QueryLimits。

- **Surface：** `packages/sdk/src/data-source/core/domain/source-state.ts#classifyDataSourceStateV1`。无 public export。
- **输入 / 输出：** closed `{ state }` → frozen `{ state }`。
- **稳定错误：** `DATA_SOURCE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-28-007`。后继 001 registry。
- **版本：** `1`。转移表/QueryLimits/001 整页进入本切片为 breaking。

## CTR-ITEM-28-014 Query statement-kind domain（001-B）

`WO-ITEM-28-001-B` 已验收 `classifyQueryStatementKindV1` 的三字面。`unknown` 合法。不实现 QueryLimits 或 driver classify。

- **Surface：** `packages/sdk/src/data-source/core/domain/statement-kind.ts#classifyQueryStatementKindV1`。无 public export。
- **输入 / 输出：** closed `{ kind }` → frozen `{ kind }`。
- **稳定错误：** `DATA_QUERY_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-28-008`。后继 001 query。
- **版本：** `1`。QueryLimits/driver I/O/001 整页进入本切片为 breaking。

## CTR-ITEM-28-015 DataSource definition 核心信封 domain（001-CORE）

`WO-ITEM-28-001-CORE` 冻结 `validateDataSourceDefinitionCoreV1`：闭集 `{ id, enabled, driverRef }`。不调用 001-A / 001-B classify。`id` leftover 钉 identity。`enabled` leftover 钉 boolean。`driverRef` leftover 钉 ExactRef data-source-driver。不解 QueryLimits 数值界 / persist。

- **Surface：** `packages/sdk/src/data-source/core/domain/definition-core.ts#validateDataSourceDefinitionCoreV1`。无 public export。
- **输入 / 输出：** closed `{ id, enabled, driverRef }` → frozen core。
- **稳定错误：** `DATA_SOURCE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-28-009`。不要冻 001 整页。
- **版本：** `1`。QueryLimits 数值界 / persist / 调用 001-A/B classify / 标 001 整页 ready 为 breaking。

## CTR-ITEM-28-016 DataSource definition policy 信封 domain（001-POLICY）

`WO-ITEM-28-001-POLICY` 冻结 `validateDataSourceDefinitionPolicyV1`：闭集 `{ id, enabled, driverRef, policyProfileRef }`。必须抽出 CORE 三键。`policyProfileRef` leftover 钉 ExactRef `"permission-snapshot"`。不解 QueryLimits / connectionRef / persist。不发明 `DATA_SOURCE_POLICY_INVALID`。

- **Surface：** `packages/sdk/src/data-source/core/domain/definition-policy.ts#validateDataSourceDefinitionPolicyV1`。无 public export。
- **输入 / 输出：** closed `{ id, enabled, driverRef, policyProfileRef }` → frozen 同四键。
- **稳定错误：** `DATA_SOURCE_INVALID`。本切片不发 `DATA_SOURCE_POLICY_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-28-010`。001-CORE 回归。不要冻 001 整页。
- **版本：** `1`。QueryLimits 数值界 / connectionRef / persist / 独立 `{ policyProfileRef }` / 整包喂 CORE / 标 001 ready 为 breaking。

## CTR-ITEM-28-017 DataSource module-local core boundary

`WO-ITEM-28-001-MODULE`把`CTR-ITEM-28-013`～`016`的四个纯Domain owner归入`packages/sdk/src/data-source/core/domain`，并由source-internal`core/index.ts`精选投影。输入、输出、稳定错误、fixture和版本不变；package public、Runtime composition与Host capability继续unavailable。旧flat path不保留兼容壳。

## 4. Invariants

- `DataSourceApplicationService` 是 registry/query/mutation receipt owner；App driver 只执行 Port，不拥有 Prologue状态。
- read 和 mutation 使用不同 public command；mutation 永远不从 read query 自动升级。
- credential/connection/driver cursor/raw rows 不进入 public snapshot/event/error。
- schema 和 driver 都是 exact snapshot；refresh/drift 不改变进行中 Operation。
- ResultResource 是结果载体，不是数据库 owner；App/Flyleaf 仍拥有 Data 产品与数据连接配置体验。
