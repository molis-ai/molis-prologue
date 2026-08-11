# Adeptify API 与 owner 盘点

状态：设计审计

源码根：`/Users/yijunwang/code/adeptify`

本表的 published/legacy symbol 计数锁定 revision：`409f9ff2efb1b8748aeff363757e4fcfd7c71271`。这也是 Nexus 248 capability mine 的冻结身份基线。

当前替换面另锁定 `02401953a1a0bcf0962a35b8ad7382fb6529e621`，但只作为增量 source evidence：authorized-root command Tauri/Rust Host 与 Cognia reverse-import/read-only/write-guard。它不重算或覆盖下列 frozen symbol/Nexus 计数；精确 current 文件范围与四消费者调用集由 `consumer-source-lock.json` 拥有。

## 1. 两套真实公开面

### 1.1 发布 SDK

证据：

- manifest：`adeptify-next/client-core/ts/sdk/package.json`
- 生成报告：`adeptify-next/client-core/ts/sdk/API_REPORT.md`
- API 文档：`adeptify-next/client-core/ts/sdk/README.md`、`MIGRATION.md`、`COMPATIBILITY.md`、`VERSIONING.md`
- package：`@adeptify/client-core@1.1.0`，`license: UNLICENSED`，Host protocol `2`

| 入口 | 报告行数 | declaration graph | 迁移判断 |
|---|---:|---|---|
| `@adeptify/client-core` | 153 | `sha256:039634a20820491171df95a9acef0c5b34809744f62fcf8144889d5cc55263f8` | `reshape` 为 `@prologue/sdk` 唯一安全 facade |
| `@adeptify/client-core/model-runtime` | 155 | `sha256:9f0254d4cf2df7081639d368dc1936f74bd8b3487da9c61199df4ef83b2a95b0` | `drop` 重复入口；仅多两个 legacy 类型 |
| `@adeptify/client-core/capabilities` | 71 | `sha256:0c3032a1ac51370a7bc3c07aa2507efd771582f9eba5b5f4680dfc8724a51efa` | 能力 `reshape` 后并入 Prologue runtime |
| `@adeptify/client-core/host/tauri` | 60 | `sha256:559c1ab2c64a529608b1b743dd168174a26de677651fa98bbb59c0226085c31a` | Host adapter `keep/reshape`，raw ports 不进入 App facade |
| `@adeptify/client-core/testing` | 3 | `sha256:e7b17cfa98228db71964eba6cbee2240e1d8335f0bcb691c3163e790f0047caa` | `reshape` 为显式 capability test double |

442 是五个入口的导出行数总和，不是不同 public 名称数。根入口的 153 个名称全部出现在 `model-runtime`；`model-runtime` 独有 `LegacyModelProtocol`、`LegacyModelProviderId`。五个入口合计 289 个不同名称。`./package.json` 也在 package exports 中，但不计 API report 的 5 个 public entrypoints。

### 1.2 Adeptify Shell 的 legacy public-api

证据入口：`adeptify-next/client-core/ts/public-api/index.ts`。该文件是 export-star barrel；编译器可达约 1,602 个名称。AST 审计结果：

| 范围 | import declarations | 文件数 | 不同 named imports |
|---|---:|---:|---:|
| 全仓（含测试）从 legacy public-api 导入 | 744 | 706 | 615 |
| 生产代码从 legacy public-api 导入 | 429 | — | 559 |
| 从 SDK `model-runtime` 导入 | 3 | 3 | `BUILT_IN_PROVIDER_ADAPTERS`、`ProviderAdapterRegistry` |
| 从 SDK `host/tauri` 导入 | 2 | 2 | Tauri model fetch / secret store |

Shell composition 位于 `adeptify-next/client-app-adeptify/pc/shell/src/ai/createShellAppAiComposition.ts`，它创建 legacy `AiApi`、legacy session 与 file ResultResource store，同时接入新 SDK provider registry；没有生产调用 `createClientCoreRuntime`。因此两套面不能被合并统计，也不能把发布 SDK 当作 Shell 已验证的 canonical owner。

## 2. 发布 SDK：逐组迁移矩阵

下表是 289 个不同名称的人类可读导航。精确逐名处置由 [`adeptify-sdk-surface-disposition.json`](./adeptify-sdk-surface-disposition.json) 拥有：28 个 group 的 symbol 集与锁定 `API_REPORT.md` 严格相等，每个名称恰好一次，并绑定 canonical CTR/BEH、exposure、migration mechanism 和 replacement。`audit-adeptify-sdk-surface.rb` 独立复算 5/442/289、source digest、目标存在性以及四消费者已用 symbol 的可迁移性；本表不能替代机器闭包。

| 当前符号/符号组 | 当前 owner 与证据 | Prologue Item / Contract | 策略 | 迁移约束 |
|---|---|---|---|---|
| `createClientCoreRuntime`、`ClientCoreRuntime*`、`ClientCoreAppIdentity`、`ClientCoreShutdownOptions` | `ai/model-runtime/runtime.ts` | ITEM-01、ITEM-02 | `reshape` | 单一 runtime composition；Host handshake、shutdown、错误与 subpath 由 Prologue 定义 |
| `ClientCoreError*`、`ClientCoreBillingState`、`ClientCoreRecoveryAction`、`ClientCoreSafeContextValue` | model runtime public types | ITEM-01、ITEM-24 CTR-001..005 | `reshape` | 统一 `PrologueError` 机器码、安全 context、redaction；旧 error class 不 re-export |
| `BUILT_IN_PROVIDER_ADAPTERS`、`ProviderAdapterRegistry*`、`ProviderAdapterDescriptor/Ref/Request`、`TrustedProviderAdapter`、`adaptProviderRequest`、`legacyProviderAdapterRef`、`providerAdapterAcceptsProvider`、`missingCapabilities` | `ai/model-runtime/provider-adapter*.ts` | ITEM-03 | registry 行为 `reshape`；helpers/legacy `drop` | provider adapter 是内部 Port/Adapter；消费者不得管理 registry 或 raw request adaptation |
| `LegacyModelProtocol`、`LegacyModelProviderId` | 仅 `model-runtime` subpath | ITEM-03 | `adapter/drop` | 只允许临时迁移映射，不进入 Prologue public API |
| `MODEL_INPUT_LIMITS`、`MODEL_REASONING_UNAVAILABLE_REASONS`、`availableReasoning`、`unavailableReasoning` | model protocol helpers | ITEM-03 | `reshape` | 保留可表达性，不固定旧常量/函数形状 |
| `ModelMessage*`、`ModelInput*`、`ModelImageMediaType`、`ModelTool*`、`ModelUsage`、`ModelCapabilities`、`ModelCapabilityRequirement`、`ReasoningCapability`、`StructuredOutputCapability`、`ToolCallCapability` | `ai/model-runtime/public-types.ts`、`provider-adapter.ts` | ITEM-03、ITEM-14 | `keep/reshape` | canonical message/event，不暴露 provider raw frame；大内容用 ResultResource |
| `ClientCoreCredentialApi`、`CredentialCreate/Replace/UpdateInput`、`CredentialSnapshot/Status/Mode`、`CredentialDeleteReceipt` | `runtime.ts` 内 model state owner | ITEM-03 | `reshape` | secret 只进 Host，删除/替换有 CAS、idempotency 和稳定 receipt |
| `ClientCoreModelApi`、`ClientCoreProviderApi`、`ModelRegistration/UpdateInput`、`ModelProfileSnapshot`、`ModelPriceSnapshot`、`ResolveModelInput`、`ModelResolution*`、`ModelResourceScope`、`SetPurposeDefaultInput` | `runtime.ts`，resolution receipts 为进程内 `Map` | ITEM-03 | `reshape` | 精确 model ref、持久 resolution receipt、usage/cost；无“同名最新” |
| `ClientCoreModelCallApi`、`ModelCallCreateInput`、`ModelCallOperation*`、`ModelCallStreamEvent`、`ModelCallResult/Output/CostSnapshot`、`ModelCallRetryPolicy/Timeouts/ErrorKind/FailureDisposition` | `ai/model-runtime/model-call-operation.ts`，operation 与 reattach 仅进程内 | ITEM-03、ITEM-04 | `reshape` | 与 durable operation 统一身份、事件、取消、重启、幂等；不能以旧 raw call API 作为逃生舱 |
| `CONTRACT_SCHEMA_DIALECT`、`fingerprintContractSchema`、`ClientCoreContractApi`、`Contract*`、`Input/OutputContractDefinition`、`Registered*Contract`、`ValidatedContractValue` | `ai/model-runtime/contract-registry.ts` | ITEM-05 | `keep/reshape` | 保留 schema fingerprint / validators，ref 必须精确 id+version，错误与 mock 按 Prologue Contract |
| `ClientCoreProductFunctionApi`、`ProductFunction*` | `ai/model-runtime/product-function.ts` | ITEM-05 | `keep/reshape` | 保留 register/run/open/result 意图；接入 ITEM-04 durable operation 与 stable error，不复制旧请求 builder 偶然形状 |
| `ClientCoreSessionApi`、`ClientCoreSession*` | `ai/model-runtime/session.ts`，实体 `client_core_sdk_session` | ITEM-04 | `keep/reshape` | 统一 session owner、archive/purge、key-first deletion、精确 identity 与 restart behavior |
| `ClientCoreOperationApi`、`ClientCoreOperation*`、`ClientCoreAttempt*` | `ai/model-runtime/durable-operation.ts` | ITEM-04 | `keep/reshape` | 统一所有 operation/attempt，不允许 ProductFunction durable、raw model volatile 两套语义 |
| `RESULT_RESOURCE_CHUNK_BYTES`、`ResultResourceApi`、`ResultResource*`、`AppResultResourceProvenance` | `ai/model-runtime/result-resource.ts` | ITEM-04 | `keep/reshape` | 保留 chunk/range/lineage/retention/purge；常量不必公开，正文不上事件/错误 |
| `createClientCoreCapabilities`、`ClientCoreCapabilities*` | `ai/capability-runtime/runtime.ts`，独立状态 key 与 `writeTail` | ITEM-02、ITEM-06、ITEM-10、ITEM-14 | `reshape` | 并入唯一 runtime composition；一个 app/runtime 只允许一个 registry/effect owner |
| `CapabilityCatalogApi`、`CapabilityDefinition/Descriptor/Ref/Kind`、`RegisteredCapability`、`CapabilitySetEnabledInput`、`CapabilityContractRef`、`CapabilityExecutor*`、`CapabilityExecutionContext` | `ai/capability-runtime/capability-registry.ts` | ITEM-06、ITEM-14 CTR-001 | `reshape` | registry 只登记 typed primitive；executor、权限和版本由 Prologue owner |
| `CapabilityOperationApi`、`CapabilityOperation*`、`CapabilityApproval*`、`CapabilityPolicy`、`CapabilitySideEffect*`、`CapabilityIdempotency`、`CapabilityReadResultInput`、`CapabilityExecutionError`、`CapabilityErrorReceipt` | `capability-operations.ts`、`capability-operation-store.ts` | ITEM-10 CTR-001..008、ITEM-12 CTR-001..008、ITEM-14 CTR-002..005 | `reshape` | 旧 `none|possible`/`none|required` 全部替换；所有 effect 经过统一 ledger/policy/sandbox/approval/reconcile |
| `createToolCapabilityDefinition`、`ToolCapabilityDefinition` | capability definition | ITEM-06、ITEM-14 | `keep/reshape` | 迁移为 typed ToolDefinition；执行只能走 ToolRuntime 与 EffectPipeline |
| `createSkillCapabilityDefinition`、`SkillCapabilityDefinition` | 仅“有限 skill capability” | ITEM-20 CTR-001..009、ITEM-14 | `reshape` | 不把有限 tool bundle 等同于完整 Skill；pack/discovery/instructions/idempotency 由 ITEM-20 |
| `createMcpToolCapabilityDefinition`、`inspectMcpTool`、`Mcp*`、`MCP_FINAL_PROTOCOL_VERSION`、`SUPPORTED_MCP_PROTOCOL_VERSIONS`、`mcpProtocolBaseline` | capability MCP adapter | ITEM-21 CTR-001..009 | `reshape` | Host/sidecar transport、auth、schema snapshot、policy、raw content resource 化；版本常量内部化 |
| `PreferenceCatalogApi`、`PreferenceCollection*`、`PreferenceRecord/Identity/*Input/*Receipt`、`PreferenceExplicitFeedbackProvenance`、`RegisteredPreferenceCollection` | capability preference store | ITEM-19 CTR-001..008 | `adapter/reshape` | Collision 的 explicit feedback 可作为 Memory 输入 adapter；不把 Preference CRUD 直接升级为通用 Memory API |
| `createPublicDocumentSource`、`PublicDocumentSource*`、`PUBLIC_DOCUMENT_LIMITS` | capability public-document + Host fetch | ITEM-12、ITEM-14 CTR-006 | `reshape` | URL policy、fetch 与正文 resource 化；不公开旧 limits 常量与 Host bypass |
| `createTauriHost`、`CreateTauriHostOptions`、`CLIENT_CORE_HOST_PROTOCOL_VERSION`、`ClientCoreHostManifest/Capability/Error*`、`TauriClientCoreHost` | `sdk/host/tauri/index.ts` | ITEM-02 | `keep/reshape` | Host handshake/capability manifest 保留；错误和 protocol version 由 Prologue 管理 |
| `ClientCoreHostStorage`、`ClientCoreHostRecordQuery`、`AtomicCommit*` | Tauri Host raw storage | ITEM-02 internal Port | `reshape/drop public` | 可作为内部 adapter 实现；不得从 App facade 暴露，产品 repository 不直接依赖 raw record/SQL shape |
| `SecureContentPort`、`SecureContent*` | TS bridge + `rust/storage/src/secure_content.rs` | ITEM-02、ITEM-04 internal Port | `keep internal/reshape` | Host 拥有 key 与密文；JS 只持 ref；purge/replay/crash 证据必须保留 |
| `createTauriModelProviderFetch`、`CreateTauriModelProviderFetchOptions`、`ModelProviderTransportError` | `sdk/host/tauri/index.ts` + `rust/network/src/model_provider.rs` | ITEM-03 adapter | `keep internal/reshape` | provider transport 不进入 App public API；域层不得获得 raw response/secret |
| `createTauriModelSecretStore`、`TauriModelSecretStore`、`TauriModelCredentialStatus` | Tauri credential bridge | ITEM-03 adapter | `keep internal/reshape` | 只由 credential application service 调用，secret 不返回 JS |
| `createTauriPublicDocumentSourceHost` | Tauri network bridge | ITEM-12、ITEM-14 adapter | `reshape` | 绑定 policy、sandbox 与 resource receipt，不允许直接 fetch escape hatch |
| `SelectAuthorizedRootInput`、`AuthorizedRootRef/Kind/Inspection/ScannedScope`、`TauriAuthorizedRootClientCoreHost` | `rust/host/src/authorized_root_commands.rs` | ITEM-13 CTR-001..003 | `keep/reshape` | root grant 精确、可审计，path resolve fail closed |
| `AuthorizedRootFile*`、`AuthorizedRootSearch*`、`TauriAuthorizedRootFilesClientCoreHost` | `rust/host/src/authorized_root_file_commands.rs` | ITEM-13 CTR-002..003 | `keep/reshape` | 有界 read/search、摘要/资源输出；无任意路径泄漏 |
| `AuthorizedRootWriteText*`、`TauriAuthorizedRootFileMutationClientCoreHost` | 同上 | ITEM-10、ITEM-12、ITEM-13 CTR-004 | `reshape` | public Tool 不可直调 Host mutation；必须携带 effect id、approval/policy receipt |
| `AuthorizedRootExecuteCommandInput`、`AuthorizedRootCommandOutcome/Receipt/Error*`、`TauriAuthorizedRootCommandClientCoreHost` | `rust/host/src/authorized_root_command_execution_commands.rs` | ITEM-10、ITEM-12、ITEM-13 CTR-005..006 | `reshape` | command allowlist、cwd root、output bound、timeout/cancel、unknown outcome reconciliation |
| `TauriInvoke` | Tauri raw invoke type | ITEM-02 adapter | `drop public` | 只在 adapter 内使用，不能成为绕过 Host contract 的通道 |
| `createMemoryClientCoreHost`、`CreateMemoryClientCoreHostOptions`、`MemoryClientCoreHost` | `sdk/testing/index.ts`，扩展 Tauri Host 且 `kind: "tauri"` | ITEM-01、ITEM-02、ITEM-24 CTR-006 | `reshape` | 新 test double 显式 capabilities；不得声称 OS keychain/sandbox/Tauri 保障 |

## 3. Legacy public-api / Nexus capability mine

Nexus 产品目标退役不等于丢弃它的通用能力实现。下表把真实消费形成的 capability mine 映射到 Prologue：通用 runtime/domain owner 可以逐文件 vendor 后 `keep/reshape`，产品 adapter 可临时保留，UI/Shell composition/产品写入 owner 默认 `drop`。它不是 1:1 API 兼容承诺。未被生产消费的 legacy 导出默认 `drop`；若源码审计证明它补齐了既定 Prologue requirement，则先进入对应 Item 的 Contract review，不能仅因存在而迁移。

| 真实生产消费组 | 证据规模/owner | Prologue Item | 策略与边界 |
|---|---|---|---|
| generated contracts | 101 文件、110 个符号、245 次 named import | ITEM-05 | `adapter/reshape`；保留 schema 行为，删除产品生成类型对 SDK root 的污染 |
| `StoragePort*` | 70 文件、5 个符号 | ITEM-02 internal Port | `drop public`；这是最明显的 repository owner 泄漏，不给第三方裸存储 facade |
| `BaseEntity` / Query / `StorageError` | 49 文件 | ITEM-02 / 产品域 | `drop`；产品 entity/query 由产品仓拥有 |
| `TaskCommand*` | 55 文件、31 个符号、102 次 import；`ai/task-command/runtime.ts` | ITEM-07/08/09/10/11/14/15/16/17 | `reshape`；仅提炼 agent loop、event、HITL、tools、checkpoint、subagent 行为 |
| `AiApi` / SSE | 53 文件；`public-api/runtime/ai.ts#createAiApi` | ITEM-02/04/07/08/24 | `adapter/reshape`；不保留 SSE/provider raw shape，不形成永久 `AiApi` compat |
| execution store / session / result resource | 15+ 文件；`ai/execution-store/*` | ITEM-04 | `reshape`；与发布 SDK 对应 owner 合并，禁止两套 session/resource |
| model profile / credential | 17 文件；`ai/model-profile/*` | ITEM-03 | `reshape`；与发布 SDK model owner 合并，Shell settings 只调用新 service |
| Character | 16 文件 | ITEM-18 CTR-001..010 | `reshape`；domain/executor binding 入 SDK，编辑 UI 留产品层 |
| built-in tools | 12 文件、51 个符号 | ITEM-06/13/14 | `reshape/drop`；提炼通用 tool definition，产品工具留产品仓 |
| Skill / MCP | direct owner classes 与 tool migration | ITEM-20/21 | `reshape`；只取 pack/discovery/transport/schema/policy 证据 |
| Web source | 29 文件 | ITEM-14/23 | `adapter`；通用 web fetch/resource 可入 SDK，产品 Card/reader/UI 不入 |
| Slack / Feishu / RSS | 25 / 15 / 21 文件 | ITEM-22 或产品 plugin | `adapter/drop`；作为 plugin/connector，不成为 core public API |
| Artifact library / intake / lifecycle / mutation | 17 / 14 / 12 / 13 文件；`artifact/*` 与 public runtime | ITEM-23 CTR-001..009 | `reshape`；所有 Admin/Tool/UI 写入汇入唯一 application service |
| secure content port | 17 文件 | ITEM-02/04 internal | `drop public`；consumer 只持 ref |
| Theme / UI / i18n / auth / settings view model | Shell 与 modules UI | 无 | `drop`；明确由产品层拥有 |

### Nexus capability mine

Nexus 后续原生产品会被淘汰，但下面能力需要逐项提炼；可复用实现按 `vendor-slices.md` 与逐文件 VENDOR 门处理，不能降格为只留测试截图或文档：

| Nexus 能力 | 位置 | 映射/源码处置 | 不迁移内容 |
|---|---|---|---|
| stream subscription 调用 `AiApi.executeTaskCommand()` | `adeptify-next/client-app-adeptify/modules/nexus/runtime/stream-subscription.ts` | ITEM-07/08/24：event projection/backpressure 可 `reshape`；consumer glue `drop` | Nexus UI event model、Card 状态 |
| draft session lifecycle | `adeptify-next/client-app-adeptify/modules/nexus/runtime/draft-session-lifecycle.ts` | ITEM-04：通用 lifecycle/recovery 可 `reshape`；navigation adapter `drop` | draft UI 与 navigation |
| session service | `adeptify-next/client-app-adeptify/modules/nexus/service/session-service.ts` | ITEM-04：通用 list/get/purge 语义 `reshape`；view query `adapter/drop` | Nexus-specific filters/view models |
| mode、plan、TaskBoard、progress projection | Nexus runtime/service + legacy task-board owners | ITEM-09：状态机/投影/并发语义 `reshape` | board UI、Card 与文案 |
| context/instruction/compaction | task runtime 与 Nexus orchestration | ITEM-11：resolution/compaction 行为 `reshape` | 产品 prompt、workspace UI |
| artifact mutation / harvest / tools | Nexus tool/service 与 `artifact/*` owner | ITEM-10/14/23：通用 prepare-confirm/receipt 可 `reshape`；写入汇入 ITEM-23 | 产品 artifact 类型、Card 渲染、workspace UI |
| Web/Slack/Feishu/RSS sources | Nexus modules + source owners | ITEM-22/23：通用 plugin/intake 行为 `adapter/reshape` | connector-specific UI、登录与内容模型 |

## 4. Owner 拓扑与冲突

| 资源/行为 | 当前 owner | 冲突或缺口 | Prologue 决议 |
|---|---|---|---|
| SDK model/credential state | `model-runtime/runtime.ts` 的单 state blob + `writeTail` | Shell 仍用 legacy model-profile；形成双 owner | ITEM-03 先迁移 read，再唯一切 write；旧 owner 退出 |
| model resolution receipt | runtime 内存 `Map` | 重启丢失，不能证明 exact resolution | ITEM-03 持久 receipt |
| raw ModelCall operation | `model-call-operation.ts` 内存 map | 与 durable ProductFunction operation 语义分裂 | ITEM-04 统一 operation owner |
| ProductFunction operation | `durable-operation.ts` | 行为较完整，但只覆盖 ProductFunction | 提炼 durable state/reconcile 到 ITEM-04 |
| SDK session | `session.ts` | legacy execution-store/session 并存 | ITEM-04 选唯一 canonical store |
| SDK ResultResource | `result-resource.ts` | external apps 把它当通用 domain DB；legacy file store 并存 | ITEM-04 只拥有 resource；产品实体或 ITEM-23 拥有业务索引 |
| capability state | `capability-runtime/runtime.ts` 独立 key/writeTail | Flyleaf 三次创建产生多 owner/CAS 风险 | ITEM-02/06/14 单 runtime、单 registry、单 mutation queue |
| side-effect operation | capability operation store | effect taxonomy/policy/sandbox 不足 | ITEM-10/12/14 统一 Effect Ledger |
| raw Host storage | Tauri Host | Elsewhere 直接建产品 repository | 改为产品-owned adapter；不公开通用 raw store |
| authorized-root mutation/command | Host 可直调 | 可绕过 approval/effect ledger | Host 只接受已签发 enforcement/receipt context |
| Artifact 写入 | library/intake/lifecycle/mutation/Admin/Tool 多入口 | 第二写入 owner 风险 | 全部汇入 ITEM-23 application service |
| testing Host | memory fake 自称 Tauri | 夸大安全能力，Flyleaf web 默认采用 | mock manifest fail closed，生产环境拒绝 fallback |

## 5. 迁移时不得继承的偶然 API

- 重复的 root / `model-runtime` export surface；
- `LegacyModel*`、`legacyProviderAdapterRef` 与 provider request helper；
- public raw storage、secure-content、Tauri invoke、provider fetch 和 secret-store；
- 任意产品 entity、query、Card、connector DTO、UI/view model；
- 可绕过 EffectPipeline 的 Host mutation / command；
- 仅进程内的 resolution receipt、ModelCall operation 和 reattach；
- 多次 `createClientCoreCapabilities` 产生的独立状态 owner；
- mock 自称生产 Host 的 capability/kind；
- ResultResource 作为默认业务数据库的惯例；
- 未带 CAS/idempotency 的 destructive model/credential/default mutation。
