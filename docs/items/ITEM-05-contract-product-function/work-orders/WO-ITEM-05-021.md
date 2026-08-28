# WO-ITEM-05-021 M2 Product Function production source

> M2 Function module source 的唯一实现入口。revision 3 完成 accepted source preflight，并据此登记一个真实的 Model owner Contract blocker；本 WO 目前不得实现。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-021` / `CTR-ITEM-05-178` |
| 设计修订 | `3` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| Milestone / 风险 / 完成等级 | `M2` / `A` / `内部完整、module source` |
| 已关闭前置 | `WO-ITEM-04-031`、`WO-ITEM-03-029`、`WO-ITEM-05-022`、`WO-ITEM-05-023` 均 `done/accepted` |
| 当前 blocker | 06-018与04-034 revision 4 Contract review均=`ACCEPT 0/0/0`且`ready/ready`但未实现；再按`06-018 → 03-038`、`04-034 + 03-038 → 03-037 → 05-021 → 01-026`推进 |
| fresh Contract review | revision 3 blocker Contract最终 fresh `ACCEPT 0/0/0`；只接受blocker定义，不代表021 implementation-ready，状态不解锁 |
| 后继 | `WO-ITEM-01-026`；它仍是唯一 global construction / activation / package / public writer |
| 迁移分类 | `部分直接迁移 + 全新组装`；复用 accepted Function/Session/Model owners，不新增 vendor copy |

## 1. 用户结果、问题与非目标

目标用户结果不变：内部 Runtime 向一个 Function source 提交 exact Function ref、Session ref、Model call ids、typed JSON input 与 idempotency key；source 冻结 exact Function/Contract/attachment/model facts，只执行一次 Model call，按 frozen output Contract 校验同一 ResultResource，并返回 typed value及可追查的 Function/Model refs、receipt digests。response loss或重启后只能恢复同一命令；dispatch不确定时只能对账，不能自动重发。

actual preflight 证明现有 accepted seams 不能组成这条调用链：PromptBuilder 与 semantic Validator 都要求 Model owner-confirmed `operationRef`、`attemptRef`、`modelRef`、resolution `source` 和 `resolutionReceiptDigest`；但 accepted `M2ModelCallSourceV1` 只有 `start(input)`，而 `start` 要求先收到 builder 产生的 `messages`，随后才在内部创建/replay Operation/Attempt并按该 Operation ref执行 Model resolution。Function 无法在 builder 前取得这些事实，也不能伪造、独立解析后猜测、调用 Model 两次或 deep import Model Application。

非目标：不增加 public/package export、composition、Provider/Host/Session/Model 状态机、Function planner/Agent loop、fallback retry、Tool execution、产品 entity 或 UI；不修改 legacy `run-function.ts`、既有 prepare DAG、05-022/05-023 accepted owner；不实现 M3 或 01-026；不宣称 `composed/public/consumer_proven`。

## 2. actual source preflight

### 2.1 Model / ITEM-03

- `packages/sdk/src/model/core/ports/model-call.ts` 定义且 `model/core/index.ts` 投影 `M2ModelCallSourceV1`、`M2ModelCallStartInputV1`、`M2ModelCallTerminalV1`、`M2ModelCallFailureCodeV1`、`M2ModelCallReconciliationStageV1`；`M2ModelCallSourceV1` exact method set只有 `start(input)`。
- `M2ModelCallStartInputV1` required keys逐字为 `schemaVersion,sessionRef,operationId,attemptId,selection,requiredCapabilities,messages,options,structuredMode,timeouts,idempotencyKey`，optional恰为 `frozenTools,signal`。
- terminal `completed` 单数 `resultResourceRef,usageReceiptRef`；`failed|cancelled` 使用数组 `resultResourceRefs,usageReceiptRefs`；`reconciliation_required.inspectRefs`含optional `networkPreparationRef,dispatchReceiptRef`及两数组。所有分支含 `operationRef,attemptRef,receiptDigest`。
- factory `createM2ModelCallSourceV1` 的生产出口在 `packages/sdk/src/model/adapters/m2-model-call-source.ts`，不是 `model/core/index.ts`。它在 `start` 内部创建/replay Operation/Attempt，然后用该 `operationRef` 调用 Model resolution，最后 dispatch与settle。
- accepted `ModelResolutionService.resolve` 返回 `ModelResolutionReceiptV1`，其中有 `modelRef,source,receiptDigest`；但它不是 Function 可调用的 prepared-call seam，独立 session-scope resolve也不能证明later `start` 的operation-scoped resolution相同。

### 2.2 Session / ITEM-04

- accepted `M2SessionSourceV1` exact eight-method source中，Function只需要 `inspectResultResource(ref): Promise<M2ResultResourceHandleV1>`。
- handle exact keys为 `snapshot,read`；`read({range?,signal?})` 同步返回 async iterable stream。snapshot为 published owner fact，含 `ref,sessionRef,state,kind,mediaType,byteLength,contentDigest,lineage,producedByAttemptRef?,retention,retentionRevision,createdAtMs,updatedAtMs`；没有 `producedByOperationRef`。
- 单次 range最多 `4_194_304` bytes；较大合法资源必须顺序读多个连续range，Function边读边累计长度与SHA-256，不能请求一个超上限range，也不能信任chunk backing。

### 2.3 Function / ITEM-05

- repositories exact consumer为 `ProductFunctionRepositoryPortV1.get(ref)` 与 `ContractRepositoryPortV1.get(ref)`。ProductFunction snapshot需用 `compileProductFunctionDefinitionV1`重编译并核对 definition/fingerprint、Function ref/id与两项Contract refs；Contract snapshot需用 `compileContractDefinitionV1`重编译并核对 contract ref/id、direction、schema/limits/definition fingerprints。
- schema owner exact APIs为 `validateJsonValueV1` 与 `parseAndValidateJsonValueV1`。schema issue含 `code,path`；semantic `ValidationIssue`另含 `severity`。terminal只允许把 error issues安全投影为最多16项 frozen `{code,path}`，warning不导致失败，raw issue/object不外泄。
- PromptBuilder lifecycle producer为 `createPromptBuilderAttachmentLifecycleV1`，consumer method为 `resolveUseLease({functionRef,descriptor})`；lease exact包含 `functionRef,descriptor,attachmentReceiptDigest,leaseDigest,builder`。builder invocation required keys逐字包含 `functionRef,inputContractRef,outputContractRef,value,sessionRef,operationRef,attemptRef,modelRef,modelResolutionSource,modelResolutionReceiptDigest,signal`。
- Validator lifecycle producer为 `createValidatorAttachmentLifecycleV1`，consumer method为 `resolveUseLease({contractRef,descriptor})`；ProductFunction semantic validator context同样要求 `operationRef,attemptRef` 及 resolution `{modelRef,source,resolutionReceiptDigest}`。
- 05-022 direct strict实际source为 `packages/sdk/src/app-data/adapters/secure-record-commit-service.ts`；05-022/05-023均已accepted，本 WO不得修改其 source/test 或复制 compiler/validator/attachment owner。

## 3. blocker与唯一解锁条件

`BLOCK-05-021-MODEL-CONTEXT-01` 同时包含控制顺序、durable resume与Model input projection三部分，不是缺少named export：

```text
Function input
→ PromptBuilder（必须已有 Model pair + resolution facts）
→ messages
→ accepted Model.start(messages)
→ Model内部才创建/replay pair并解析Model
```

禁止的伪解法：Function伪造Operation/Attempt/ref/digest；在Function复制Model resolution或Application；session-scope预解析后假定它等于later operation-scope结果；先以空messages调用Model；调用两次Model；`unknown`/`any` cast、optional probing、shim、deep import Model Application；新建第二ProductFunction Operation/Attempt或idempotency ledger。

### 3.1 Model owner prepared-call与durable resume退出门

06-018与04-034 revision 4 Contract均已`ACCEPT 0/0/0`且`ready/ready`但尚未implemented。06-018 implementation accepted后可进入03-038；只有03-037同时等待03-038与04-034 implementation accepted，随后才进入021。不能把Contract accepted写成implemented。

1. 同一`M2ModelCallSourceV1`、同一factory扩为`start,prepare,resume,abandon`；不建第二source/state machine/ledger/pair。legacy `start` required/optional DTO、full-input fingerprint、调用次数和terminal replay逐字不变，也不静默转调prepared path。
2. `preparedCommandFingerprint` v2不含attemptId但绑定其余closed command；Operation prepare key绑定null attempt，Attempt mutation key绑定actual attemptId，所有retry Attempt复用base resolution key。attemptId仍由Function caller提供，Model不生成。
3. prepare/retry顺序不变。safeRetry tuple由Model计算；04只投影consumer inputs，aggregate要求fingerprint present并绑定new prepare command，不直接重算prior fingerprint。
4. Operation terminal proof只绑定legacy replay DTO可见kind/code/cause/reason/terminalResult/result+usage refs/digests与resolution binding，排除stored terminalFingerprint、retryEligible、final且不注入hidden flags；首次04 final fail仍传false/true但fresh proof不重证它们。retryable nonterminal `true/false`只从inspect读取。03-038 ordinary present以frozen Model/Provider capabilities匹配requirements，current Credential只重验exact ref/state/provider relation；historical absent无fallback，ordinary absent含并发freeze未可见仍合法current resolve/freeze。
4a. 八个permanent resolution code由04-034 final failure投影不含retryEligible/final的`terminal_without_context`；`REAUTH_REQUIRED|CREDENTIAL_UNAVAILABLE`由retryable failure投影`retry_required_without_context`，其true/false来自inspect。两类都无context、038=0、Validator=0；unknown/malformed保持resolution reconciliation且不做fail mutation。
5. `resume`在任何dependency前验证continuation provenance、original source/runtime、single consumption、same context、caller fingerprint、original prepared command与owned closed messages copy/digest；并发只有一个winner。winner复用captured resolution receipt，从`resolution.prepareUse → modelInput.resolve`进入029既有下游，不重建pair或re-resolve Model。
6. messages只在029 existing durable authority/network relation明确绑定request body后owner-proven；此前callback返回、Provider prepare或process-local continuation不算binding。builder callback中crash、callback返回后resume/bind前crash及bind response loss只走owner terminal/recovery/reconciliation，不能重跑builder或新增durable prompt artifact；owner binding前dispatch=0。
7. failed abandon禁止settle：throw/invalid分别以distinct Model code调用04 final `failAttemptPreparation(causeRef=reasonDigest)`；cancel/timeout继续cancel+distinct reasonCode。fresh replay按code+cause或reason恢复四类并重算non-null proof。
8. same/different messages、key、caller fingerprint与selection/options/timeouts drift，copied/cross-runtime/foreign/revoked/consumed handle、resume-vs-abandon并发及mixed legacy/prepared same ids都须fail/replay closed。五个窗口——prepare applied回包丢失、callback中crash、callback返回后resume/bind前crash、resume/bind回包丢失、两并发claim——逐例证明全局builder≤1、owner binding前dispatch=0、same terminal/reconciliation可重放。
9. `01-026`仍只以object injection装配。Function adapter只消费`model/core/index.ts`的accepted窄declarations，Function core不deep import Model Application，Model production对Function import=0。若03-038/03-037实现需要Session/Host/Rust/new schema/row/public/composition，foreign correction保持blocked，不能扩大到021。

### 3.2 actual Model input projection退出门

revision 4采用以下可行projection profile；这是05-021后续exit criterion，不扩大03-037：

- Function owner从已validated/frozen ProductFunction definition closed派生唯一`requiredCapabilities` profile：`schemaVersion=1,input=["text"],toolCalls=false,nativeStructuredOutput=(structuredMode.kind==="native_required"),reasoning="none",options={seed:false,toolChoice:"none",parallelToolCalls:false}`；`budget.maxOutputTokens` present时同时令`minOutputTokens`为同一整数，absent时两处都absent。它与accepted empty tools/`toolChoice=none`/parallel=false prompt policy逐字一致。Function adapter调用Model core index现有`computeCapabilityRequirementDigest`；purpose selection必须在Model prepare前证明该canonical digest逐字等于definition `requirementsFingerprint`，exact selection也把same digest绑定caller/prepared command。若actual helper消失或shape变化，登记Function owner correction并保持blocked，不在03-037复制digest。
- Model call `options`只投影`budget.maxOutputTokens`（present则exact copy，absent则omit）、`toolChoice={kind:"none"}`与`parallelToolCalls=false`；不得把budget值只放capability而漏掉option。structured mode逐字来自definition，selection只删除purpose的requirements digest字段并由前述等式另行证明。
- Model `timeouts`固定从唯一权威`definition.timeouts.modelTotalMs`等值派生：`connectMs=idleMs=totalMs=modelTotalMs`，不clamp、不猜默认、不从remaining deadline改写。因Model connect上限为120000ms，本M2 Function profile只接受`100..120000`；definition允许但超出此交集的值在任何Model/Provider call前稳定fail closed/unavailable，其exact Function code由revision 4 failure matrix从existing code中冻结。`operationTotalMs`仍只控制Function组合deadline/AbortSignal，不进入这三个字段；revision 4同时冻结monotonic Clock、late fulfillment discard与deadline evidence，不做整数舍入。
- `budget.maxCostMicros`当前没有P0 Model enforcement seam或authoritative Function pricing pre-gate。因此字段present时必须在Model prepare/Provider前稳定fail closed/unavailable且dispatch=0；字段absent才允许本profile继续。不得静默丢弃、post-hoc报告或在03-037实现budget。只有requirements明确要求支持该字段时，另建Model budget predecessor或Function definition correction后再改本选择。
- revision 4逐字冻结上述selection/capability/options/structured/timeouts/budget、idempotency/caller/message fingerprints的source→target表、canonical preimages与每项drift/error；failure matrix未闭合前继续`incomplete/blocked`。

06与04 revision 4两个`ready/ready` implementation是当前parallel frontier；不得宣称任一已implemented。其后03-038/037依DAG推进，全部accepted后本WO才做revision 4 preflight。

## 4. 已冻结的 Function-owned Contract

以下内容在blocker关闭后继续有效；Model foreign target method set由03-037冻结为`prepare/resume/abandon`（legacy `start`继续存在但021不消费），Function factory root与窄Pick须在03-037 implementation accepted后的revision 4 actual preflight逐字冻结。

### 4.1 caller与terminal

`M2ProductFunctionRunInputV1<TInput>` required keys恰为 `schemaVersion,sessionRef,functionRef,modelOperationId,modelAttemptId,input,idempotencyKey`，optional恰为 `signal`。caller不提交deadline/fingerprint、Model resolution、foreign refs/receipts、Port、Host或secret。所有输入closed decode、owned copy、fresh freeze；extra/symbol/accessor/inherited/sparse/Proxy、非法CanonicalJson/ref/id/key在任何repository/attachment/Session/Model调用前失败。

source internal names目标保留为 `createM2ProductFunctionSourceV1`、`M2ProductFunctionSourceV1`、`M2ProductFunctionRunInputV1`、`M2ProductFunctionTerminalV1`、`M2ProductFunctionEvidenceV1`及failure/stage family；不投影到public/package。failure union、partial/full evidence shape与每行preimage明确留到revision 4，不由本revision提前冻结。

`completed` exact keys为 `schemaVersion,kind,value,evidence,outputValidationReceiptDigest,receiptDigest`。evidence exact fields为 `functionRef,inputContractRef,outputContractRef,modelOperationRef,modelAttemptRef,resultResourceRefs,usageReceiptRefs,modelReceiptDigest`；completed两数组各为exact singleton。`failed`另含 `code,issueRefs,receiptDigest`且evidence可选；`cancelled`含 `code,receiptDigest`且evidence可选；`reconciliation_required`含 `stage,receiptDigest`且evidence可选。只有schema+semantic均valid后可出现typed `value`。

当前不冻结M2 terminal failure union。revision 4必须在existing `ContractFunctionError`稳定code集合上给出完整dependency→terminal matrix，不能把actual owner code遗漏后再用`FUNCTION_NOT_EXECUTABLE`兜底。至少逐项覆盖：Prompt lifecycle `FUNCTION_INVALID/PROMPT_BUILDER_MISSING/PROMPT_BUILDER_FINGERPRINT_MISMATCH/PROMPT_BUILDER_DUPLICATE/CONTRACT_MISMATCH`，Prompt invocation `PROMPT_BUILDER_THREW/PROMPT_BUILDER_TIMEOUT/PROMPT_OUTPUT_INVALID`及builder cancel，Validator lifecycle `CONTRACT_INVALID/VALIDATOR_MISSING/VALIDATOR_FINGERPRINT_MISMATCH/VALIDATOR_DUPLICATE/CONTRACT_MISMATCH`，Validator invocation `VALIDATOR_THREW/VALIDATOR_TIMEOUT`，以及schema/semantic invalid、Model四终态、cancel/timeout/resource reconciliation。若保留owner exact code则逐字列出；若映射到另一existing stable code，必须列出source code、target code与不丢信息的理由；没有stable target时保持open mapping/blocker，不凭空定码。builder invocation确定失败只能先通过Model owner generic preparation disposition/digest关闭same pair，Model不得持有这些Function业务码。

每一行matrix同时冻结 `issueRefs`与evidence/receipt规则：pre-prepare lifecycle failure无Model evidence；builder throw/timeout/cancel/output-invalid发生在pair+resolution及claim已prepare之后，必须保留prepared pair evidence和owner-confirmed generic disposition digest（未知则reconciliation），但不得伪造ResultResource/Usage，因而revision 4需先冻结partial-prepared evidence variant；validator lifecycle在pre-prepare lease freeze失败时无Model evidence；validator throw/timeout与semantic-invalid发生在Model completed之后，必须保留full Model terminal evidence。owner提供safe issue时只投影最多16项frozen `{code,path}`，无issue则exact `[]`；warning不导致failure。每个failure receipt preimage必须显式包含final code、evidence variant或`null`、bounded issueRefs及相关validation/attachment/claim/bind或generic-disposition digest，不含raw error/body/prompt/secret。安全terminal仍不得含raw error/body/prompt/stack/URL/header/absolute path/secret。

### 4.2 owner、factory与依赖方向

Function source拥有exact caller decode、Function/Contract compile relation、input/output validation、attachment lease、Function→Model projection、Resource read和Function terminal digest；不拥有Session row、Model resolution/Operation/Attempt/Provider/Usage/Host facts。factory捕获各dependency method和original receiver一次，运行期不重读raw root；repository、lifecycle、Session与future Model prepared source都必须按其actual receiver调用。

Factory稳定的非Model dependencies为 `functions: Pick<ProductFunctionRepositoryPortV1,"get">`、`contracts: Pick<ContractRepositoryPortV1,"get">`、`promptBuilders: Pick<PromptBuilderAttachmentLifecycleV1,"resolveUseLease">`、`validators: Pick<ValidatorAttachmentLifecycleV1,"resolveUseLease">`、`session: Pick<M2SessionSourceV1,"inspectResultResource">`。root是否仍为六键、Model key名称与method set等待revision 4按accepted foreign seam冻结。

allowed direction：Function domain/application/core Port不import Model Application/adapter/public/testing/composition；Function adapter只从 `model/core/index.ts` 消费accepted internal declarations并接收object injection；Model不得import Function。`01-026`才构造/激活两侧production objects。Module Kit只到 `internal_implemented`，public/composition仍unavailable。

### 4.3 控制顺序、安全与恢复

future valid chain固定为：pre-I/O caller decode → exact Function get/recompile → exact input/output Contract get/recompile → input schema validate → builder/validator lease freeze → Model owner prepare exact pair+resolution → same owner pre-builder claim首次`applied` → builder恰一次 → same owner bind messages或generic abandon → same prepared Model execute至多一次 → completed时Session inspect/read exact Resource → JSON syntax/schema validation → optional semantic validator一次 → Function terminal/reconciliation。

- caller/catalog/Contract/attachment invalid、pre-prepare cancel/timeout均Model=0、Session=0；prepared后任何cancel/timeout/response loss由Model prepared-call Contract决定，不由Function猜测。
- same key/same canonical command复用Model唯一ledger；different session/function/ids/input/model projection冲突必须稳定 `IDEMPOTENCY_CONFLICT`。并发duplicate不得last-writer-wins或产生第二dispatch。
- Function snapshot与两项Contract snapshot分别重编译并逐字核对ref/id/direction/fingerprint；不存在silent latest/cache。lease descriptor、attachment receipt/lease digest必须与frozen definition逐字匹配。
- builder全局至多一次不依赖Function process-local boolean：只有same Model pair的owner-confirmed首次claim `applied`可调用；`replayed/no_change`、restart或不确定claim均不调用。builder throw/timeout/cancel/output-invalid必须走same-key generic abandon，timeout/cancel后的late fulfillment丢弃；validator在Model completed后仍至多一次。二者受组合 `AbortSignal`、`builderMs|validatorMs|operationTotalMs`约束。Function definition的selection、完整requiredCapabilities权威来源、structured mode、budget、三项Model timeouts及caller/messages binding必须在revision 4与actual prepared input DTO逐字冻结。
- Model failed/cancelled/reconciliation直接closed映射，不读Resource、不运行validator。Model completed后确定的JSON/schema/semantic invalid才是 `FUNCTION_OUTPUT_INVALID`并保留Model evidence；foreign result/ref/digest/stream/ownership不确定为reconciliation，绝不自动execute/retry。
- Resource必须是同session的published JSON，`producedByAttemptRef`若存在须等于Model attempt；按snapshot byteLength、output Contract limit、Function resultPolicy三重上限，以不超过4 MiB的连续ranges读取。每个chunk owned-copy，最终长度和whole-body SHA-256须等于snapshot；truncated/overrun/gap/重复/range漂移/digest漂移均reconcile。随后才用 `parseAndValidateJsonValueV1`做JSON+schema，再运行optional semantic validator。
- Function receipt digest只编码version/kind/final code或stage、exact evidence variant、bounded issue refs及相关validation/attachment/continuation digest；不编码typed value/body/prompt。每个dependency mapping的evidence presence与preimage、TAG/frame/limits在revision 4随可执行factory做final review，不能由blocked draft冒充冻结完成。

## 5. implementation allowlist（blocker关闭后仍须revision 4确认）

```text
packages/sdk/src/function/core/domain/m2-function.ts
packages/sdk/src/function/core/application/m2-function.ts
packages/sdk/src/function/core/ports/m2-function.ts
packages/sdk/src/function/core/index.ts
packages/sdk/src/function/adapters/m2-function-source.ts
packages/sdk/test/item-05/m2-function-production.test.ts
packages/sdk/test/item-05/m2-function-recovery.test.ts
packages/sdk/test/item-05/function-core-boundary.test.ts
```

前两份M2 Function test目前不存在，属于future writer应创建文件；`function-core-boundary.test.ts`已存在。当前blocker无法在这8个文件内合法关闭：若需修改Model/Session/public/composition/API或其他owner，停止并由对应foreign WO处理。

## 6. revision 4验收与DoD

blocker关闭后revision 4必须冻结并验证：

- happy path使用actual Model production prepared-call graph、actual Session Memory owner、actual Function repositories/attachment lifecycles；手写fake terminal只可作negative unit double，不能作为主集成证据；
- prepared/resume覆盖：只有existing `prepareAttempt`首次owner-confirmed `applied`才得到fresh continuation；prepare回包丢失、callback中crash、callback返回后resume/bind前crash、resume/bind回包丢失、两并发claim，以及same/different messages、copied/cross-runtime/revoked/consumed handle、resume-vs-abandon与dispatch前后crash。前五类中断点逐例断言同一prepared context/command+caller fingerprints、builder全局调用次数≤1、owner binding前dispatch=0、Operation/pair/ledger不重复，且最终owner-proven terminal或reconciliation可用same key重放；`replayed/no_change`从不重新授权builder；later execute场景另断言dispatch至多一次；
- projection覆盖固定text/no-tools/no-reasoning profile、native-required boolean、purpose canonical requirement digest等式、exact option+minOutputTokens relation、`connect=idle=total=modelTotalMs`及`100..120000`边界、maxCostMicros-present pre-Model fail-closed/unavailable；不得clamp、默认、静默丢预算或在03-037增加budget；
- failure matrix对builder throw/output-invalid断言distinct Model code、04 final fail、causeRef=reasonDigest、settle=0；cancel/timeout断言distinct bounded reasonCode。所有prepared proof fixture明确Operation terminal binding不含stored terminalFingerprint/retryEligible/final且不注入hidden flags，只取legacy DTO可见facts；retryable true/false来自inspect；首次写入与fresh重算比较无self-hash；
- Model completed及Function restart的resolution-bearing terminal replay都先用Operation terminal kind/code/fingerprint闸门，再从038 historical replay的exact context取得`operationRef/attemptRef/modelRef/source/resolutionReceiptDigest`供semantic Validator消费；current catalog/purpose drift必须重建原context，absent/corrupt/uncertain则reconciliation，Function cache/process object不能作为证据；
- fresh failure逐个覆盖八个final code→`terminal_without_context`、两个retry code→`retry_required_without_context`、same attempt replay、fresh attempt successor、64上限/concurrency/stale/response loss；resolution unknown/throw/malformed保持reconciliation。null branches均038/Validator/builder/dispatch=0，bearing branch才消费038；
- hostile pre-I/O、snapshot/compiler/fingerprint/direction/attachment drift、builder/validator throw/reject/timeout/cancel、Model四终态、same/different-key并发、prepared crash/restart/response loss、Resource 0/limit/多range/truncated/digest/attempt/session drift、invalid UTF-8/JSON/schema/semantic issue与body leakage；
- receiver capture、dependency exact keys/call order/count、frozen outputs、Model/Session deep import=0、Model→Function=0、new source singleton SCC、second ledger/compiler/validator/resource owner=0、public/API diff=0；
- Function source direct strict及05-022 accepted strict regression。05-022 source的literal command必须指 `packages/sdk/src/app-data/adapters/secure-record-commit-service.ts`；禁止误写为Function core path；
- focused files存在后：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-05/m2-function-production.test.ts packages/sdk/test/item-05/m2-function-recovery.test.ts packages/sdk/test/item-05/function-core-boundary.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-05
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest packages/sdk/src/app-data/adapters/secure-record-commit-service.ts
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

RC / clean-installed package Gate使用fresh scratch，locator字段必须为actual `rcCandidateLocatorRef`，并在成功/失败后清理scratch：

```bash
PROLOGUE_05_021_RC_ROOT="$(realpath "$(mktemp -d "${TMPDIR:-/tmp}/prologue-item05-021.XXXXXX")")"
PROLOGUE_05_021_RC_OUT="$(node scripts/build-sdk-rc.mjs --scratch "$PROLOGUE_05_021_RC_ROOT" --build-id item-05-021)"
PROLOGUE_05_021_RC_LOCATOR="$(node -e 'process.stdout.write(JSON.parse(process.argv[1]).rcCandidateLocatorRef)' "$PROLOGUE_05_021_RC_OUT")"
node scripts/test-clean-consumer.mjs --candidate-root "$PROLOGUE_05_021_RC_ROOT" --candidate-build-id item-05-021 --candidate-locator-ref "$PROLOGUE_05_021_RC_LOCATOR"
node -e 'require("node:fs").rmSync(process.argv[1], {recursive:true,force:true})' "$PROLOGUE_05_021_RC_ROOT"
unset PROLOGUE_05_021_RC_ROOT PROLOGUE_05_021_RC_OUT PROLOGUE_05_021_RC_LOCATOR
```

DoD不变：06必须先implementation accepted再到038，04 revision 4 implementation accepted与038共同解锁037。06与04 Contract review均=`ACCEPT 0/0/0`且`ready/ready`未实现，021仍不满足implementation-ready。
