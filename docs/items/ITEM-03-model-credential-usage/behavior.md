# ITEM-03 Model Credential Usage Behavior

Behavior version：`1.0.0-rc.31`。

`WO-ITEM-03-019` leftover `ModelCatalogP0ApiV1` / `ModelCallP0ApiV1`（CTR-ITEM-03-074 / 075）：type-only catalog+purpose 八方法，`resolve` exact-absent；`start(unknown)` 对齐 shipped ModelCall，无 generic `T` / `OperationHandle`。`@prologue/sdk/model` / `runtime.models` 仍后继。不得把 019 整页标 ready。

`WO-ITEM-03-019` leftover `ModelResolutionP0ApiV1`（CTR-ITEM-03-076）：type-only `resolve`，`prepareUse` exact-absent。不改 `public/resolution.ts`。不得把 019 整页标 ready。

`WO-ITEM-03-019` leftover `ModelRuntimeP0PartialV1`（CTR-ITEM-03-077）：三键 type-only facade，availability/budget exact-absent。不得把 019 整页标 ready。

`WO-ITEM-03-010-C` 已验收 Domain ModelCall `timeouts`：connect `100..120000`、idle `100..300000`、total `100..1800000`，且 connect/idle ≤ total。形状 / 越界为 `MODEL_INPUT_INVALID`。Clock / Host 计时仍归 012。不得把 010 整页标 ready。

| Behavior ID | 类别 | 场景 | 可观察结果 / oracle |
|---|---|---|---|
| BEH-ITEM-03-001 | Happy path | 注册 adapter/credential/model，按 exact resolution 流式调用 | ITEM-04 Operation/Attempt 收到有序 canonical events、typed result、usage/resource refs 和冻结 receipt |
| BEH-ITEM-03-002 | Resolve deny | purpose absent、singleton catalog损坏/重复entry、target disabled/stale、credential provider不匹配、provider-adapter exact binding缺失/漂移或缺 capability | `resolve`/`prepareUse` 在 ACT-010 dispatch fence 前失败；只消费accepted durable catalog/binding/freeze truth；不任选、不从当前attachment猜ref、不 silent latest、不降级 structured mode；ACT-008 receipt 无 Policy proof 字段 |
| BEH-ITEM-03-003 | Credential/network deny | credential unavailable/reauth/deleted、Tauri ACL/`secure-content@1`/Host clock不可用，或 ITEM-12 拒绝/未安装 enforcement | credential adapter不绕过accepted SecureContent Port，network Host未dispatch；same-owner tombstone只投影调用ref+deleted，不恢复或伪造definition；缺Host能力fail closed且不回退JS vault/Memory fake；安全错误带recovery，不泄漏存在性/secret |
| BEH-ITEM-03-004 | Structured output | native unsupported 或 syntax/schema/semantic failure | 前者零请求；后者 Attempt failed，raw output 仅可成为受控 ResultResource evidence，不返回 typed object |
| BEH-ITEM-03-005 | Cancel / timeout | connect、idle、total timeout 或 cancel 与终帧竞争 | 只一个 terminal transition；Host abort；late frames 丢弃并追加安全审计 event ref |
| BEH-ITEM-03-006 | Idempotency | 相同 key/fingerprint 重复 start或Credential mutation；同 key 异 fingerprint；Credential final-delete response loss后重试 | 前者join/replay且不可逆effect不增；后者conflict且零新dispatch/effect；delete已commit时只重放durable Admin ledger并由其稳定字段重建同一public receipt，Host calls=0 |
| BEH-ITEM-03-007 | Crash / recovery | dispatch fence 后、terminal commit 前崩溃 | Attempt unknown、Operation reconciliation_required；不自动创建第二计费请求 |
| BEH-ITEM-03-008 | Explicit retry / P1 failover | caller retry 或 enabled policy 的 eligible failure | 每次新 Attempt + resolution receipt；旧 error/usage 保留；预算不足不 dispatch |
| BEH-ITEM-03-009 | Concurrency | replace/delete credential、update/delete model、bind/clear purpose与freeze/use并发 | 同一row的accepted CAS只有一个winner；Model delete与weak binding可各自提交并留下显式stale binding；ACT-008 `resolve` 拒绝 stale purpose/target，`prepareUse` 采用 CTR-ITEM-06-005：use-read 先赢则 issued lease 不追溯撤销，delete policy=`preserve_frozen_snapshot` 时 delete-then-use 仍返回 old snapshot，disabled 为 `MODEL_RESOLUTION_DENIED`。新调用只解析current durable revision，已 dispatch只使用冻结Host handle/Model receipt；无JS mutex、recordGuardDigest、多行last-writer-wins或安全过度声明 |
| BEH-ITEM-03-010 | Usage | provider missing token/cost 或 ledger write transient failure | immutable receipt 标 estimated/unknown；Operation 不因 analytics 写失败而改写终态 |
| BEH-ITEM-03-011 | Redaction | raw error/frame 含 auth header、prompt、response 或 endpoint secret | public event/error/log 只含 stable code、exact refs、causeRef；fixture 原文不可检索 |
| BEH-ITEM-03-012 | Mock parity | scripted adapter 注入同 frame/race/error | production parser 与 Mock 产生同 event/state/error；Mock 不声称真实 network/secret safety |
| BEH-ITEM-03-013 | Owner boundary | direct consumer、Function、Agent 同时调用模型 | 三者汇入同 ModelCall application service 与 ITEM-04 Operation owner，无 raw-call escape hatch |
| BEH-ITEM-03-014 | Product/UI boundary | ITEM-27/30/四消费者携带产品 metadata，App 构建 model picker/diagnostic/fallback/status view | metadata 只能成为 bounded tags/opaque app ref；UI 由 ITEM-27 view profile + immutable model/status snapshots 组合；产品 entity/route/dialog/schema 不进入 Model/Credential/Usage domain |
| BEH-ITEM-03-015 | Model availability | 并行刷新多个 exact Model，单个 provider/credential/source 失败 | 每项独立投影 `ready/missing/disabled/error/unknown`；成功项保留；unknown 不当 ready；无 UI route |
| BEH-ITEM-03-016 | Model diagnostic | fixed minimal probe success/deny/timeout/cancel/crash/replay；reasoning-capable Provider 试图消费 reasoning budget | 固定 `reasoningDisposition=disabled` + tiny bounded output，走 ITEM-12 + normal Operation；不支持关闭 reasoning 时 dispatch=0；durable safe receipt/history；unknown side effect 不自动重发 |
| BEH-ITEM-03-017 | Explicit fallback | retryable canonical failure 产生候选，catalog/permission 在确认前变化 | 只建议 exact ready revisions；必须显式 confirm 并重验；stale/unauthorized deny；旧 Operation 不变，dispatch=0 |
| BEH-ITEM-03-018 | Usage budget | reported/estimated/unknown receipts 与 proposed maximum 达到边界 | aggregate 单调且 refs exact；limit 在 dispatch 前 deny；unknown 按 `fail_closed` 或 `allow_with_warning`，从不视为 0 |
| BEH-ITEM-03-019 | Local/custom endpoint（P1） | public HTTPS、loopback HTTP(S)、private non-loopback、userinfo/header、DNS/redirect rebinding、endpoint revision drift、Host unavailable | 仅 public HTTPS与 connect-time verified loopback 可生成 opaque endpoint/binding；其余 dispatch=0；exact endpoint drift/unavailable fail closed且不回退 provider default；error无 locator secret/body |
| BEH-ITEM-03-020 | Usage detail/query split（P1） | P0 receipt append 与 P1 time/model/provider list/summarize 分别失败、分页、cursor drift、concurrent new receipt | receipt truth/Attempt终态不受 query failure影响；snapshot cursor稳定且漂移显式；P0 facade 无 UsageApi；P1 projection only、重复 query 无写入 |
| BEH-ITEM-03-021 | ModelCallOptions / Tool capability truth | temperature/topP/stop/seed/toolChoice/parallel/reasoning/maxOutputTokens 的支持、范围或 frozen Tool schema/ref 任一不满足，或 adapter 试图忽略字段 | dispatch fence/provider request=0 并返回对应稳定错误；合法输入生成 immutable option-resolution receipt；Runtime/Mock requested/effective/unsupported 与 fingerprints 完全相同 |
| BEH-ITEM-03-022 | Provider protocol / shared attachment / cancel | closed descriptor、Model-independent canonical request与ITEM-05 compiled schema；Runtime composition注入同一个ITEM-06 registry；SemVer build metadata、attach/replay/different identity/resolve-use-lease/detach receipt guard/ABA；wire start/body/end、gap/reorder/duplicate/overflow/finalize-early；cancel与finish竞态；restart reattach；raw failure含secret/body | build metadata在ITEM-06 call 0时`PROVIDER_INVALID`，不encode为另一version；durable binding不含callback/runtime receipt；Provider full descriptor exact映射为ITEM-06 descriptor，原adapter object不wrap/cache；same identity replay投影同owner receipt，different identity/mismatch稳定拒绝；resolve投影owner lease且adapter `Object.is`原对象、descriptor canonical bytes匹配requested；detach不写tombstone，repeat missing，exact reattach为new receipt且old guard不能删new generation；已发lease不追溯撤销；restart在binding exact reattach前missing；wire严格连续有界；cancel/finish按调用顺序最多一个terminal，late frame无第二event；dispatch可能发生后crash不自动重放；failure/receipt不含raw frame/header/prompt/response/secret |
| BEH-ITEM-03-023 | OpenAI Chat Completions adapter `1.0.0` | exact text/tool/native-structured request；SSE跨任意frame/UTF-8切分；text/tool/finish/final usage/DONE/end；usage缺失、DONE后body、refusal/content-filter、非200、malformed SSE/JSON/multi-choice/tool drift/early end | body bytes/route/header/digest exact且不含auth/endpoint；delta顺序不变；DONE发reported/unknown usage、end才发唯一finished；refusal→`CONTENT_FILTER`且正文不泄漏；任何路径最多一个terminal；协议异常单一`PROTOCOL`、无repair/retry；Responses API/resource input必须新adapter/version |
| BEH-ITEM-03-024 | Anthropic Messages adapter `1.0.0` | exact text/client-tool/native-structured request；system前缀/角色交替/Tool结果合组；named SSE跨任意frame/UTF-8切分；text/tool/ping/unknown顶层event/cumulative usage/message stop/end；refusal/error/非200、malformed event/block/JSON/state/early end | max_tokens与body bytes/route/header/digest exact且不含key/version/endpoint；Tool partial JSON原样发delta且block stop验证object；有界matching unknown event忽略并digest，其余未知语义fail closed；message_stop发reported usage、response_end才发唯一finished；refusal发usage后`CONTENT_FILTER`；任何路径最多一个terminal、无repair/retry；thinking/citation/server Tool/resource input必须新version |
| BEH-ITEM-03-025 | Portable OpenAI-compatible Chat Completions adapter `1.0.0` | exact portable text/tool/validated-json request；accepted shared core解析DeepSeek-shaped reasoning/text/Tool/final usage/DONE/end；显式native schema/seed/parallel/reasoning-control、resource、brand/model heuristic、insufficient resource、malformed/drift/tamper/early end | wrapper只提供frozen dialect config且无第二parser；legacy `max_tokens`/string content/Tool无strict/body bytes exact；reasoning先于同delta text映射为受控metadata；unsupported字段零request；resource exhaustion→safe `UNAVAILABLE`；DONE发reported/unknown usage、end发唯一finished；brandHint不参与runtime，任何协议异常单一`PROTOCOL`、无repair/retry |
| BEH-ITEM-03-026 | Credential Host binding | accepted Credential command经domain adapter写入、授权、销毁；same-key replay/different-secret、ACL/capability缺失、Host失联/畸形receipt、Keychain/AAD/key缺失、cleanup pending、restart与scripted SecureContent Port | adapter只调用accepted `secure_write_v1|secure_authorize_use_v1|secure_destroy_v1`对应Port，不新增Rust/ACL/Keychain owner；AAD/digest exact；输出只有opaque ref/token、expiry、keyDestroyed/cleanup与safe receipt digest；private plaintext-input HMAC/secret/AAD/raw Host cause均不返回；same-key可重复native invocation但不可逆effect不增，different-secret由Host ledger冲突；unknown不自动重放，缺真实Host evidence不回退JS/Mock或宣称Keychain安全 |
| BEH-ITEM-03-027 | Model typed catalog | create/get/list/update/delete Model；bind/get/clear/rebind purpose；same-key replay/conflict、CAS race、crash/restart、foreign owner、binding/model delete race | 单一`model` Admin registration/ledger持久化Model rows与code-unit首位的bounded purpose singleton；bind/clear用closed operation直接进入ledger-first update且application query=0，A→B→A返回原receipt；registration硬编码CTR-ITEM-03-003 no-active declaration并消费ITEM-06唯一target-row factory，ITEM-03不复制adapter；provider binding/ref/digest exact且无callback；public CRUD不暴露purpose catalog/owner；same command replay不增revision，CAS loser零写；restart保留catalog/binding但不声称adapter attached；stale weak entry保留并由ACT-008拒绝；无Map/second registry/latest lookup/multi-row transaction/cross-record安全声明 |
| BEH-ITEM-03-028 | Model message declaration owner | ITEM-05 PromptBuilder、direct caller与后续ModelCall需要同一untrusted text/resource-ref/Tool message type；resource尝试携带caller-owned metadata，或role/part/ref/payload在类型层不匹配 | `ModelMessageInputPartV1` / `ModelMessageInputV1`只在`packages/sdk/src/kernel/model-input.ts`声明并以named type export提供；ITEM-05只type-import。合法role/part可编译，非法object-literal由strict type gate拒绝；source无runtime value/I/O。该结果不声称runtime closed validation、resource bind/guard、codec、durable intent、Provider multipart或package public export |
| BEH-ITEM-03-029 | StructuredMode declaration owner | ITEM-05 Product Function与后续ModelCall需要同一`none/native_required/validated_json` type；caller提交unknown kind、缺失/多余outputContract、错误ref kind或extra field | `StructuredMode`只在`packages/sdk/src/kernel/model-input.ts`以named type export声明；ITEM-05只type-import。三种合法variant可编译，非法object-literal由strict type gate拒绝，旧message declarations继续回归且source无runtime value/I/O；该结果不声称schema/semantic validation、native capability、dispatch、typed result或package public export |
| BEH-ITEM-03-030 | Architecture owner correction | Application越过Port import composition或Host page，Domain跨领域/Host import type | correction必须迁移声明/投影到accepted Ports、Application或kernel owner；不得放宽scanner、复制shape、用barrel/alias洗层或改变runtime behavior |
| BEH-ITEM-03-031 | Credential secret layer | secret-bearing command在Domain声明，或secret helper迁移后identity/zeroize/Host顺序漂移 | command/helper归Application且secret type从Credential Host Port参数派生；caller buffer identity、working copy、finally zeroize、24-case lifecycle/error/redaction全部保持 |
| BEH-ITEM-03-032 | Model Admin layer | Model list/page/service从Domain/Host或composition取type | Port声明唯一位于Ports，Application从Port list返回值派生页面并closed-project；purpose singleton、cursor/error/CAS/restart与22+19 oracle不变 |
| BEH-ITEM-03-033 | Shared model-input owner migration | kernel owner创建、旧owner删除、compile test与Function consumers切换任一步中断 | 五文件exact union必须原子收口；partial state不验收，旧path不留shim，最终唯一kernel declarations且Function/Model type semantics不变 |
| BEH-ITEM-03-034 | Model resolution / prepareUse | exact one-row 与 purpose same-bundle two-row resolve；closed requirement；bundle/receipt response-loss；restart 未 reattach；six-race two-winner；same/different key | receipt 只投影 ITEM-06 bundle 坐标；`modelFingerprint`/`providerId`/`credentialRef`/`purposeBinding.catalogRef` 只来自 frozen bundle。无 `ExactRef<"model-resolution-receipt">`、无 Policy proof。same key/same input 复用 bundle 后仍重跑 inspect/capability；same key/different input 在 freeze 处 `IDEMPOTENCY_CONFLICT`。`prepareUse` 从 receipt 重算 `capabilityContextDigest`：`source==="purpose_binding"` 时 FRAME 写 `"purpose"` 并用 `purposeBinding.purpose`；`source==="exact"` 时 purpose 缺省（receipt digest 帧 `EMPTY`）且 selector 用 `modelRef`。只发 Model frozen-use + Provider lease，fence/authorize/dispatch=0；restart 未 exact reattach 为 `ATTACHMENT_MISSING`。`FX-ITEM-03-024` 38 行字面 oracle。Mock 不声称 Host/Policy/fence 安全 |
| BEH-ITEM-03-035 | Model input runtime resolve | untrusted text/resource-ref/Tool history；missing/foreign/purged/expired resource；unsupported kind/media；bind response-loss；caller mutation；scripted bind vs purge | `ModelInputService.resolve` 在第一个 await 前 copy/validate 并计算 `messageIntentFingerprint`；无 resource 时 Port=0。有 resource 时恰好一次 `bindForUse({purpose:"model-input"})`，复验 same-Session published metadata/`useGuardDigest`/`batchGuardDigest`，body/path/read=0。成功返回 deep-frozen `ResolvedModelInputV1`；失败用 closed `MODEL_INPUT_*` / `RECONCILIATION_REQUIRED`，无 partial。`FX-ITEM-03-021` 36 行字面 oracle。scripted Port 不声称真实 storage/purge/fence；ITEM-04 `bindForUse` 与 dispatch fence 已 accepted，本切片不实现它们 |
| BEH-ITEM-03-060 | Model private-root strict / terminal proof | 真实private composition graph、missing Attempt、hostile schema/Provider lease、两路径四种cancel reason、actual owner reopen | Model diagnostics=0且不吞其他owner；caller/timeout exact；legacy CTR-092不变，prepared统一CTR-093 proof并可真实重放 |
| BEH-ITEM-03-061 | public `model.start` pair-后、mark-前分类 | 01-109 purpose=`chat` 无 catalog；composition Resolution stub throw `RUNTIME_CAPABILITY_UNAVAILABLE`；真实 resolve 已有码；`markDispatched` 后 Host execute unknown | pair 后未 mark：`failAttemptPreparation` + `kind=failed` `ATTACHMENT_MISSING`，execute=0；真实 DENIED/AMBIGUOUS/STALE 透传；mark applied 或 execute 已发出仍 reconcile。禁止 `settleAttempt(prepared)`。Host/Provider smoke 仍 `not_run` |
| BEH-ITEM-03-062 | production replayTerminal ExactRef seam | 真实 ITEM-04 `replayTerminal(ExactRef)`；Model start 传入 `{schemaVersion, operationRef}`；Resolution stub；missing vs damaged inspectBinding | composition 解包后 pair+未组装 Resolution → `ATTACHMENT_MISSING`；不解包 → `attempt_prepare` 且 resolve=0；inspect 损坏仍 `dispatch_prepare`。Host/Provider smoke 仍 `not_run` |
| BEH-ITEM-03-063 | public `model.prepare` 未组装 Resolution | Function `run` 走 prepare；composition 缺 inspect；stub `RUNTIME_CAPABILITY_UNAVAILABLE`；真实 resolve 已有码；未分类码 | pair 后未组装：`failPreparedAttempt` + `terminal_without_context` `ATTACHMENT_MISSING`，run 同码，execute=0；缺 inspect 仍 throw recon；未分类仍 recon。禁止 `settleAttempt(prepared)`。Host/Provider smoke 仍 `not_run` |
| BEH-ITEM-03-064 | public catalog/Provider/Resolution leftover-pin | 空 catalog；create+bindPurpose；attachProvider；缺 credential | `model` 空 catalog AMBIGUOUS/STALE 不是 stub ATTACHMENT_MISSING；create 后缺 credential 为 CREDENTIAL_NOT_FOUND；缺 lease 才是 BEH-034 ATTACHMENT_MISSING。`functions.run` 未 attach 归 05-028。smoke 仍 `not_run` |
| BEH-ITEM-03-065 | JSC thrown Error extra keys leftover-pin | 空 catalog + JSC `line`/`column`/`sourceURL`；enumerable extra | purpose AMBIGUOUS；exact STALE；enumerable extra 仍 recon。smoke 仍 `not_run` |
| BEH-ITEM-03-066 | JSC credential inspect extra keys leftover-pin | create+bindPurpose 无 credential + JSC 三键；enumerable extra | prepare=`CREDENTIAL_NOT_FOUND`；enumerable extra 仍 recon。smoke 仍 `not_run` |
| BEH-ITEM-03-067 | start pair-after-prepare missing attach leftover-pin | prepare ready 后 start 未 attach + JSC 三键 | `kind=failed` `ATTACHMENT_MISSING`；settle=0；execute=0。Memory Host `dispatch_prepare` 不是本条。smoke 仍 `not_run` |
| BEH-ITEM-03-068 | catalog seed maxOutputTokens leftover-pin | seed `maxOutputTokens>=256` + Function budget=256；空 catalog model；未 attach start | `functions.run` 无 `MODEL_CAPABILITY_MISMATCH`；空 catalog `model` 仍 STALE；`functions.run` 未 attach 归 05-028；start 未 attach 仍 `ATTACHMENT_MISSING`。smoke 仍 `not_run` |
| BEH-ITEM-03-069 | public createOpenAIProvider leftover-pin | `createOpenAIProvider()`；`attachProvider(pair)`；composition 构造未 attach | frozen `{descriptor,adapter}` exact 002；attach 得 receipt；构造时 attach=0；未 attach 仍 BEH-034。smoke 仍 `not_run` |
| BEH-ITEM-03-070 | ModelCall credential.authorizeUse leftover-pin | createCredential+attach 后 run；stub UNAVAILABLE | wrap Admin authorizeUse；run 不得因 stub 得 ATTACHMENT_MISSING；Memory Host start dispatch_prepare 不修。smoke 仍 `not_run` |
| BEH-ITEM-03-071 | pre-dispatch authority failAttemptPreparation leftover-pin | pair 后 authority `deny|ask|unavailable`；050 persist `operation_settle` | `failAttemptPreparation` + `kind=failed` NETWORK_*；settle=0；execute=0；run 投影 `FUNCTION_NOT_EXECUTABLE`。Memory Host start dispatch_prepare 不修。smoke 仍 `not_run` |
| BEH-ITEM-03-072 | M2 authority dispatchFingerprint leftover-pin | 012 persist `network_prepare`；authority execute-tag hash vs start dispatch-v1 | fence 后签发 `computeModelNetworkDispatchFingerprintV1`；start 不得因该比较停在 `network_prepare`。Memory bindPrepared throw 不修。smoke 仍 `not_run` |
| BEH-ITEM-03-073 | M2 model-network prepare leftover-pin | 052 persist 仍 `network_prepare`；prepare throw/缺九键 | in-memory prepare 九键 `status=prepared`；execute throw；persist 离开 `network_prepare`。Memory bindPrepared throw 不修。smoke 仍 `not_run` |
| BEH-ITEM-03-074 | M2 in-memory bindPrepared leftover-pin | Memory compose bindPrepared throw；053 persist `network_execute` | 八键 → 十三键 `phase=bound`；persist 不得 `dispatch_prepare`；Gate 0 `{}` 仍 `RUNTIME_OPTIONS_INVALID`。execute 不修。smoke 仍 `not_run` |

`WO-ITEM-03-010-A` 只证明 BEH-021 的空 tools / options 切片：Domain `preflightModelCallOptionsV1` 在 Operation/Provider=0 时产出 immutable receipt。非空 Tool、dispatch、transport 仍归 010 整页。

`WO-ITEM-03-010` leftover consume 已证明：`projectFrozenModelToolsForCallV1` duck-type 已冻 bundle；schema/ref mismatch 发 `MODEL_TOOL_DEFINITION_STALE` 且 freeze/execute=0。

`WO-ITEM-03-010` leftover dispatch 已证明：`createModelCallV1` 先 `prepare(kind=model_call)` 再 `markDispatched` 才 `execute`；非 applied 时 execute=0。

`WO-ITEM-03-010` leftover remaining unique 证明：`open.status=dispatched` 时 `resources.create` 恰好一次再 `settleAttempt` completed；`unknown` 时 create=0 且 `markAttemptUnknown`；`known_not_dispatched` 时 create=0。typed `T` / incremental writer 仍 out of scope。

`WO-ITEM-03-010` leftover remaining unique（adapter.finalize / CTR-ITEM-03-065 / BEH-ITEM-03-036）已证明：factory duck-type `adapter.finalize`；dispatched 后 finalize=1 且 create 吃 finalize 输出；unknown / known_not_dispatched finalize=0。typed `T` / Host Channel 译帧仍 out of scope。

### BEH-ITEM-03-037 leftover usage.commit

Given factory 含 `usage.commit` 且 `open.status=dispatched`，When `createModelCallV1.start`，Then `usage.commit` 恰好一次 leftover-pin `{schemaVersion, kind:"usage-receipt", attemptRef}` 且 `settleAttempt` 仍 `usageReceiptRefs:[]`。

Given `open.status=unknown` 或 `known_not_dispatched`，When start，Then commitCount=0。

Given 缺 `usage`，When factory，Then `MODEL_INPUT_INVALID` 且 execute=0。

Given `usage.commit` throw，When dispatched start，Then `MODEL_INPUT_INVALID` 且 settleAttempt=0。production 源码不得 import `commit-usage`。

### BEH-ITEM-03-038 leftover usageReceiptRefs

Given dispatched `usage.commit` 返回 leftover-pin `{ref}` ExactRef `"usage-receipt"`，When `createModelCallV1.start`，Then `settleAttempt.usageReceiptRefs` 恰好 `[ref]`。

Given `open.status=unknown`，When start，Then commit=0 且不写 refs。

Given `open.status=known_not_dispatched`，When start，Then settleAttempt `usageReceiptRefs:[]`。

Given commit 无 `ref`，When dispatched start，Then `MODEL_INPUT_INVALID` 且 settleAttempt=0。production 源码不得 import `commit-usage`。不得构造 013-B source。

### BEH-ITEM-03-039 leftover usageReceiptDigests pairing

Given dispatched `usage.commit` 返回 leftover-pin `{ref, receiptDigest}`，When `createModelCallV1.start`，Then `settleAttempt.usageReceiptDigests` 恰好 `[receiptDigest]` 且与 `usageReceiptRefs` 同长度 1。

Given `open.status=unknown`，When start，Then commit=0 且不写 digests。

Given `open.status=known_not_dispatched`，When start，Then settleAttempt 无非空 `usageReceiptDigests`。

Given commit 无 `receiptDigest` 或形非法，When dispatched start，Then `MODEL_INPUT_INVALID` 且 settleAttempt=0。production 源码不得 import `commit-usage`。不得构造 013-B FRAME。不得读 Clock。

### BEH-ITEM-03-042 leftover structuredOutput.finalize

Given factory 含 `structuredOutput.finalize` 且 `open.status=dispatched`，When `createModelCallV1.start`，Then `structuredOutput.finalize` leftover-pin `{schemaVersion, resultRef}` 恰好一次且随后 usage.commit=1。

Given `open.status=unknown` 或 `known_not_dispatched`，When start，Then structuredOutput.finalize=0。

Given 缺 `structuredOutput`，When factory，Then `MODEL_INPUT_INVALID` 且 execute=0。

Given `structuredOutput.finalize` throw，When dispatched start，Then `MODEL_INPUT_INVALID` 且 usage commit=0 settle=0。production 源码不得 import `structured-output-service`。不得 iterate 正文。不得占用 `FX-ITEM-03-007`。

### BEH-ITEM-03-043 Token usage observation digest binding

Given reported、estimated 或 unknown `TokenUsageObservationV1` 的字段与 `observationDigest` 匹配 canonical tag + FRAME，When `prepareUsageCostV1` / `prepareUsageReceiptV1`，Then 原字段与 digest 保持不变并进入既有 cost/receipt 语义。

Given任一variant的`observationDigest`只满足sha256字面形状、但不等于同一observation字段的canonical digest，When cost、receipt或013-E commit入口，Then `MODEL_INPUT_INVALID`，无 cost/receipt，且013-E Store get/commit与settle均为0。不得canonical replace、不得把矛盾digest复制进stored receipt。pricing digest、half-up算法、price unknown原因不受此行为影响。

### BEH-ITEM-03-044 Production Admin 不从 testing 取运行时值

Credential/Model Admin registration 构造descriptor或fixture时，必须直接消费ITEM-06委托到`kernel/admin/conformance-data.ts`的runtime seam；ITEM-03不拥有tuple、deep-freeze、conformance kit或testing surface。Credential production root为`model/adapters/credential-admin-registration.ts`，testing activation为`model/testing/credential-admin-conformance.ts`且依赖只能testing→production；Model Catalog production root为`model/adapters/model-catalog-admin-registration.ts`。从任一production root出发的递归runtime module graph不得直接或传递进入`model/testing/`或全局`testing/`。负向门以TypeScript AST + module resolution覆盖static import、export-from、`import = require`、dynamic `import()`与`require()` mutants；任一runtime edge fail。testing identity/值语义、runner场景数、descriptor/evidence bytes/digest、错误、调用次数、freeze/use与并发结果全部不变。

### BEH-ITEM-03-045 Compile-time assertion 与 runtime discovery 分流

Given Model input declaration assertions是纯类型关系且含positive assignments与`@ts-expect-error` negatives，When常规Vitest/discovery运行，Then文件只作为`.typecheck.ts`进入typecheck pool并由root strict config真实编译，不作为0-test runtime suite。Given任一`.test.ts/.test.mts`没有从`vitest`注册direct或aliased `it|test` case，When治理suite扫描全树，Then以相对路径失败。Giventypecheck glob漂移到不含目标、positive/negative关系漂移或expectation未被消费，When direct/常规typecheck运行，Then非零失败；不得以exclude或无意义runtime case绕过。

### BEH-ITEM-03-046 Model Catalog core 路径重组保持行为等价

Given同一合法或非法Model Catalog/Purpose输入、同一Admin Store/Clock状态与同一并发/response-loss schedule，When消费者从`model/core/index.ts`进入Model Admin use case并由`model/adapters/model-catalog-admin-registration.ts`执行，Then CRUD、list/cursor、purpose singleton、CAS/idempotency、snapshot/receipt、tombstone/no-active-reference、错误码与canonical digest逐字段等于重组前baseline。raw Admin/Runtime error只在adapter trust boundary解析一次，core收到Model-owned error/DTO；malformed、accessor/Proxy、foreign DTO或unknown error仍fail closed且无partial write。Credential registration、Provider identity、Resolution/ModelCall行为不变。旧flat路径与旧registration中的Model owner必须同时消失，不保留shim；crash/restart继续使用同一Admin Store/ledger，不能创建第二durable truth。该行为只证明`internal_implemented`，不得把Runtime/public/package能力改为available。

### BEH-ITEM-03-047 Provider protocol core 路径重组保持行为等价

Given同一descriptor、adapter object、ITEM-06 registry schedule、canonical request、wire frame/cancel schedule与failure输入，WhenProvider protocol从`model/core/index.ts`进入built-in或scripted adapter，并由`model/adapters/provider-adapter-registry.ts`组合attachment owner，Then binding、receipt/use lease、wire request、canonical event/result/failure、stable error与所有digest逐字段等于重组前baseline。Build metadata、malformed/accessor/Proxy、identity mismatch、detach/reattach ABA、restart missing、gap/reorder/duplicate/overflow和cancel/finish race仍在原触点fail closed；已签lease不追溯撤销。旧三条flat source必须消失且无shim；core不得读取Admin/Host/Storage/Composition，adapter不得创建第二registry/state/cache。该行为不升级Resolution、ModelCall、network或public/Runtime capability。

### BEH-ITEM-03-048 Model Resolution core 路径重组保持行为等价

Given同一exact/purpose输入、Catalog/Credential/attachment状态、ITEM-06 freeze状态与38-row response-loss/restart/race schedule，When调用从`model/core/index.ts`进入Resolution application并由freeze/Credential adapters执行，Then其余37行的receipt、digest、frozen resource count、use lease、call count、stable error与retry/recovery逐字段等于ACT-008 baseline；唯一`RES-NEG-binding-digest-drift`因production codec在freeze decode阶段识别definition/fingerprint不自洽，显式纠正为`RECONCILIATION_REQUIRED`、frozen resource 0、F/C/A=`1/0/0`且无bundle commit/raw cause。Validated Credential provider mismatch与runtime attachment drift仍为`ATTACHMENT_MISMATCH`；Policy/authorize/dispatch/fence仍为0。两个adapter必须在任何投影前完整验证raw DTO/error和请求响应cross-link；malformed/accessor/Proxy/extra/symbol/inherited/mutable/foreign/wrong-owner-or-ref均fail closed且无partial write、raw context或secret泄漏。Catalog registration与Resolution freeze共用唯一stored-record codec owner；crash/restart仍读取同一Store truth。旧flat Resolution source必须消失且无shim；core不得读取Admin/Host/Storage/Credential flat/Application，adapter不得创建第二codec/Store/ledger/cache。该行为只证明Resolution`internal_implemented`，不激活ModelCall、network或public/Runtime capability。

### BEH-ITEM-03-049 ModelCall application core 路径重组保持行为等价

Given同一factory/start baseline，When从`model/core/index.ts`启动ModelCall，Then028/033既有closed validation与module boundary不变；module consolidation、R-F、02-015-B shared Host/SQLite baseline、10-011 implementation、ITEM-14 Tool frozen-use source及ITEM-05 `WO-ITEM-05-023` owner resolver均已accepted。029 revision 18保留产品行为，revision 19锁定core index topology，revision 20把authority dispatch input收窄为idempotency key并由authority在original Effect/Fence可得后生产唯一canonical fingerprint；revision 21删除authorityDigest中的current Effect并冻结Attempt双角色；revision 22冻结Host-only checked-successor receipt，revision 23冻结source/Host UTF-8 249-byte Attempt ID边界；revision 24把pre-settle settlement intent与post-settle public terminal digest分域，并只消费ITEM-04 CTR-128重建跨进程terminal；revision 25闭合authority-bound cancel intent、七方法/replay顺序与错误例外及completed singleton recovery；revision 26补齐Usage digest duplicate与exact-ref uniqueness oracle；revision 27明确双ref同digest正例只属于failed/cancelled并同步当时gate；revision 28只把Structured Output跨域consumer改为zero-Function-specifier unknown-object seam，revision 27其余27-file candidate保持。current Operation pair逐owner receipt传播、whole-input first-call projector、unknown finalize不重放、exact owner binding及真实TS/Rust case runner均保留。Runtime ModelCall facade仍未value-composed且package/API projection保持原值。

### BEH-ITEM-03-050 ModelCall production composition dependency gate

Givenrevision 23 fresh Contract review=`ACCEPT 0/0/0`但implementation review=`REJECT 0/2/0`，revision 24的foreign predecessor `WO-ITEM-04-033`已accepted，revision 24/25/26 fresh Contract review依次为`REJECT 0/3/1`、`REJECT 0/1/1`与`REJECT 0/1/1`，revision 27 Contract review=`ACCEPT 0/0/0`后仍由全局topology发现Function↔Model SCC，When验收current revision 28，Then首次implementation review=`REJECT 0/1/0`（revoked Proxy raw TypeError），correction review=`ACCEPT 0/0/0`；focused schema+boundary=`93/93`、canonical topology=`5/5`、ITEM-03=`71 files / 1018 tests`，Cargo沿用candidate storage=`6/6`与Host=`48/48`，strict/architecture/write-owner/API/docs/diff全绿，Model production Function specifier=`0`且05-023 diff=`0`，029现`ready/done/accepted`。01-026 accepted前public composition仍显式unavailable且外部写入为0。不得回落Memory/TestKit/latest/第二Effect或Attempt状态机、composition raw Effect read、Model直读Operation Store、caller/fixture schema、Function `import type`、dynamic/require旁路、preliminary public digest或fingerprint-to-schema lookup。02-015-B、10-011、04-033、ITEM-14 schema source与05-023 checkpoint `cf1c73f1`均已accepted。01-026 orchestration仍是后继唯一激活责任，durable authority-binding/four-state/dispatch-receipt producer归029，current Effect lineage/presence producer归ITEM-10，current Attempt与terminal replay evidence producer归Session，Tool manifest/frozen-use归ITEM-14，Contract get/compiler/schema relation归ITEM-05 owner resolver。

Given全部产品前置accepted、05-023 checkpoint `cf1c73f1`存在、029 revision 28 fresh Contract review通过且01-026 trusted construction root提供opaque Runtime binding，Whenproduction source启动ModelCall，Thencaller完整nested graph先于任何dependency call closed project/fresh freeze；`seed=-0`、slash id、UTF-8 250-byte Attempt ID、0/1025 messages、stop/text/array超限或nested hostile value的dependency call均为0，249-byte Attempt ID合法且`mndisp:`后恰为256 bytes。Operation prepare/prepareAttempt取得current pair后先只读`replayTerminal`：terminal success按CTR-128 closed decode后直接用final pair/evidence重建public terminal，其他dependency/mutation=0；只有该exact read的accepted `INVALID_TRANSITION`表示nonterminal并继续Resolution/Schema/Credential/authority/network，其他Operation transition错误仍reconciliation。completed replay要求`terminalResultRef` present、Result数组恰为同ref singleton、Usage ref/digest恰一对。failed/cancelled必须接受不同Usage refs共享同一canonical digest，并拒绝任一exact-ref array重复或ref/digest长度不等。无既存binding才authority prepare→stable Host bound→mark direct-successor→Host execute。Provider/authority/Resource/Structured/Usage闭合后，以独立settlement-intent helper冻结same command；Operation owner返回final pair后才计算一次public terminal digest。prepared-bound cancel也只以authority-bound settlement-intent preimage构造command，legacy preparation inspect不能替代authority binding bootstrap；prepared bound时Session cancel→complete且schema resolver/network/execute均为0。authority orchestration/trusted construction与actual Function resolver object injection归01-026，029不改composition；durable binding/four-state/dispatch receipt与settlement-intent/public digest归029，Effect lineage归10-011，current Attempt/terminal evidence归Session。

Given`prepareAttempt`已applied并把Operation/Attempt revision各推进一次，When ModelCall继续使用初始prepare receipt的operation ref，或adapter通过latest lookup/closure替换caller传入的stale ref，Then production composition必须fail closed且不可标ready。Applied正向链必须使用prepareAttempt的new commit refs进markDispatched，再使用markDispatched applied receipt的new commit refs进markAttemptUnknown或terminal settle。`replayed`只证明原command fact与response-loss lineage，其historical refs不得当成latest pair传给新的different command。

Given terminal `settleAttempt`或`markAttemptUnknown`返`no_change`，When Model-owned Operation adapter投影receipt，Then `committedOperationRef`必须是owner receipt的current Operation ref、`changedAttemptRef`必须absent，并另显式返`verifiedAttemptRef`。`verifiedAttemptRef`只能等于已closed decode的terminal command input attempt ref，且owner `operation` projection必须证明同id/revision Attempt存在且状态与该terminal/no-change一致；任一失配进reconciliation。ModelCall使用这两个显式refs投影no-change结果，不查latest、不读foreign repository、不从closure/cache恢复Attempt，也不伪造`changedAttemptRef`。

Given execute已dispatched并产生Provider terminal，When任一finished/failed/cancelled/stream-loss分支收口，Then先`Provider finalize`形成canonical terminal artifact，再authority complete；authority未settled或reconciliation-required时ResultResource/Structured/Usage/Operation call=`0`。finished之后严格按ResultResource create→Structured Output→Usage commit→Operation completed settle执行，只在全链已确定提交时产出typed success；failed/output-invalid/cancelled同样不得绕过authority completion。Givenauthority、ResultResource、Usage或Operation任一owner commit发生response-loss，Then只以该owner same-key replay/inspection证明commit，保留已确定evidence/ref，后继在前驱未知时call=`0`，且不重放network或Provider finalize。Structured未知进`structured_output` reconciliation并保留Resource ref；Operation settle永远最后，其未知只进`operation_settle` reconciliation。

Given无真实Provider key的deterministic Host smoke，When使用脱敏合成credential与planted/fake transport运行，Then它只证明production composition、Host command、durable Resource/Usage/Operation与恢复链，不证明外部Provider/TLS。真实Provider smoke必须显式opt-in、从Host安全配置取key并保持日志/错误/event脱敏；在public未激活时，clean-installed consumer只能验证已有unavailable投影不漂移，不得deep import internal composition假装package消费证据。

### BEH-ITEM-03-053 Model input / call primitive 归位与invalid-ref Contract纠偏

Given同一Model input graph、ResultResource binding结果、Model option/tool/capability/timeout事实、availability outcome与structured-output依赖结果，When core内部aggregate及三个legacy Model Domain timeout consumer以同模块Domain direct source import协作、两个未装配实现从各自extension direct source消费，Then resolved input、fingerprint/digest/canonical bytes、resource metadata、Port调用次数、option/timeout classification与read→validate顺序逐字段等于重组前baseline，且core不经index自引、legacy Domain不经Application-classified core index形成越层边。唯一行为纠偏是`preflightModelCallOptionsV1`收到malformed `modelRef`或`adapterRef`时，从当前泄漏`ADMIN_INPUT_INVALID`恢复为accepted `MODEL_INPUT_INVALID(never,fix_input)`；两类error均保持Model safe shape且不携带Admin/Kernel error、cause或context。其余stable error与行为逐字不变。十条旧flat路径与全部真实consumer旧specifier必须清零且无shim；core不得反向依赖extension，availability/structured output不得进入Runtime/public/composition或升级成熟度。重复/并发调用仍纯确定；本刀无新状态、I/O、crash/restart或reconciliation行为。

### BEH-ITEM-03-054 Network preparation boundary归位

Given同一dispatch/route/prepared-attempt输入、相同raw dependency与相同同步或Promise schedule，When十三个deterministic source从Model core运行、十二个factory从network-preparation adapter运行，ThenCTR-027～042的schema、frozen output、profile/ref、digest/fingerprint、timeout、错误与call count逐字段等于重组前baseline。十个prepare/compile seam只捕获own-data method并以original receiver调用，sync/Promise resolve/reject语义不变；inspect/cancel native是同步callback且不声明options receiver。缺失/accessor/Proxy、throw/reject、Promise-like native或malformed result分别保持既有`RUNTIME_OPTIONS_INVALID`或安全`MODEL_INPUT_INVALID`，不泄漏cause/context。Prepare链`providerEffect=0`且不执行network/provider，`execute`对任意输入仍不可用；inspect/cancel只在validated input后调用native一次，known/active/terminal/unknown投影不变且不dispatch、不重放。OpenAI/Anthropic route保持合法，compatible继续unavailable；origin、URL、path、authorization、credential、正文与额外header不进入JS输出。

Givenlegacy prepare-only Port与028 canonical Tauri Host Port同名，When本刀拆声明与factory，Thencanonical `ModelNetworkHostPort`只保留028唯一owner，legacy声明改名为`ModelNetworkPreparationPort`且无alias/shim；core index只投影13个Domain与1个Port声明，adapter factory不进入core/public/Runtime/composition。四个digest Domain、两个prepared-attempt Domain与inspect/cancel adapter共八个ExactRef触点统一调用Kernel core decoder并判status，invalid只映射既有安全`MODEL_INPUT_INVALID`且下游调用为0，Admin依赖与私有ExactRef grammar清零。四个digest与model-call只内部消费decoder copy；bound成功结果保留caller两ref identity；inspect/cancel向native传fresh frozen attempt ref，inspect返回fresh frozen dispatch ref。四个digest Domain仍消费唯一Kernel canonical JSON/SHA owner；decoder只替换closed object validation/safe copy，network canonical JSON字段和值、tag、FRAME、字段序、preimage与literal digest逐字不变。25条旧flat路径、97个test consumer旧specifier与core反向依赖清零；26个target各为singleton SCC，排除target内部边和14条core-index projector后外部production consumer仍为0，成熟度保持`internal_implemented`。本刀无新durable state、CAS、Clock或crash replay，恢复只继承既有inspect/cancel no-replay语义。

### BEH-ITEM-03-055 Usage receipt / Budget topology归位

Given同一prepared Usage receipt、idempotency key与同一个`UsageReceiptRepositoryV2`实现，When`bindUsageReceiptCommitV2`从core Application运行，Thenfactory只接受exact`{schemaVersion:1,repository}`，repository只接受own enumerable data`persist/get/inspect`，三方法在构造时各捕获一次并始终以original receiver调用；构造后替换method不生效。commit/get/inspect command shape、frozen output与repository错误透传逐字段等于CTR-087 baseline；Application对Store、owner、AtomicStore、codec、adapter、Clock或第二ledger的依赖与调用均为0。accessor、inherited、extra、Proxy或malformed repository在业务调用前稳定`MODEL_INPUT_INVALID`。

Given同一Usage terminal artifact、resolution/frozen Model、Host Clock、Atomic Store与并发/response-loss schedule，WhenStore implementation从`model/adapters/usage-receipt-store.ts`、terminal source从既有adapter运行，Thenreceipt/stored codec schema 2、Store kind/id/version、Operation+Attempt ref、terminal/source/receipt/observation/pricing digest、FRAME、five-empty-frame absent pricing、half-up cost与五码安全错误逐字不变。Store保持validate→get→`expectedRevision=0` commit；same digest replay、different digest conflict；commit throw后post-read=0/retry=0。terminal source仍是唯一post-inspect owner且最多一次；Clock只在initial absent后采样一次；并发loser只读取同facts winner。Operation组合仍得到`applied→replayed→new-key no_change`，不重放Provider、Usage或terminal settle，不泄露正文、Tool/reasoning、header、secret、owner、path或raw cause。

GivenUsage Domain、terminal source、Budget config或Budget visibility收到ExactRef输入，When四个production site跨信任边界decode，Then只消费Kernel core checked result；Usage digest编码另外消费checked canonical encoder。live invalid映射`MODEL_INPUT_INVALID`，stored Budget config invalid映射`STORAGE_CORRUPT`，且失败发生在Clock/Store/SHA/repository之前。成功ref继续fresh frozen并保持既有返回/传递identity。Admin ExactRef import、本地`kind/id/revision` grammar和unchecked `.value`清零，但canonical bytes、digest preimage、receipt identity与可观察结果不变。

Given五个accepted Budget fragment迁入`model/extensions/usage-budget/domain`，When运行codec/limits/config/accounting/terminal-visible-ref intersection，Then输入输出、decimal grammar、unknown policy、错误与顺序等于迁移前baseline；extension不建立barrel、ledger、service、reservation、production importer、core/public/Runtime/composition export。九个旧flat路径与十二个test consumer旧specifier清零；十个target均为singleton SCC，排除内部边和三条core-index projector后external production incoming仍为0。035 accepted只关闭Model flat-path consolidation；029后来完成Contract设计并保持execution blocked，Usage/Budget capability仍未提升。

### BEH-ITEM-03-051 Canonical Provider artifact producer

Given exact Session/Operation/Attempt identity与ordered canonical batches，When decoder create→consume→finalize，Then state每批返回fresh recursively frozen copy；0..256 event单批、4,096 batch/8,192 event/4,096 delta全调用上限、text/reasoning/单Tool/全Tool bytes上限逐项执行。空batch与present空delta在限内合法；started前只许empty或pre-start failed/cancelled，started后可三terminal，terminal后只许empty。event terminal与validated result的branch、finish reason/reason/failure optional presence、finished usage presence和三字段必须全相等。canonical result validator自身仍报`PROVIDER_INVALID`；decoder边界唯一投影`PROVIDER_ARTIFACT_INVALID`。

Given OpenAI/Anthropic真实Tool transition没有canonical completed marker，When interleaved Tool deltas被消费，Then distinct callId按first-seen排序且≤128；first delta必须有name，repeated name absent或exact equal；arguments fragment按event原序逐字拼接。finished只以稳定name作为完整条件，允许空arguments、不parse JSON、不从finishReason互推call数；failed/cancelled保留同一bounded typed lane。visible text原序形成`text/plain` Resource body，reasoning/Tool/usage不混入正文。

Given finished artifact进入standalone mapper或production writer，When各自closed-copy write root，Then必须先调用唯一`validateProviderArtifactFinishedV1`恰好一次，再使用同一private projection；writer不得调用public mapper或复制artifact grammar。validator以fresh refs/private UTF-8 bytes重算全部byte counts、lane/content/terminal/identity/artifact digests及resourceId/key relation。Given body/lane/ref/terminal/fingerprint/resourceId/key任一forged或不一致，Then exact `PROVIDER_ARTIFACT_INVALID`且`resources.create=0`、body acquisition=0。

Given validated finished artifact进入production writer，When生成full ITEM-04 revision 2 input并调用真实`ResultResourceApi.create`，Then validator/projection/create各1次，paired producer refs、actual/max bytes、digest、empty lineage、Session retention与deterministic ID/key逐字段相等；每次chunk iteration fresh copy，空正文零yield。failed/cancelled/Host unknown create=0；output-validation-failed保留已publish ref。OpenAI和Anthropic各至少一个production transition必须经decoder→writer→真实`createResultResourceApplicationService`再read回正文。

Given首次create的begin/publish response丢失，When ITEM-04在同一次create内private inspect，Then writer不retry/inspect，create=1、body acquisition=1并返回durable published结果或reconciliation。Given已published后same-input显式重调，Then writer仍create=1、body acquisition=0；staging显式重调body acquisition=1。Givenpositive已published后body/control/result任一CTR-086 literal drift，Then resourceId不变、key改变、create=1、body acquisition=0并exact `REVISION_CONFLICT(currentRevision=1)`，不是`IDEMPOTENCY_CONFLICT`。

Given raw frame/body/header、extra/accessor/Proxy、terminal/result drift、Tool name drift或任一上限越界，When进入producer，Then在Resource/Usage/Operation调用前返回exact safe artifact error；malformed foreign Resource receipt才映`RECONCILIATION_REQUIRED`。错误enumerable仅`code,retry,recovery`，错误/log/fixture expected/event不含正文、arguments、reasoning、secret marker、header、path、raw frame或stack。ITEM-04唯一拥有持久化/加密/inspection；Usage terminal source保持独立前置。

### BEH-ITEM-03-052 Provider Usage terminal source 与 bundle-backed receipt

Given 030 validated finished artifact、显式current exact Session/Operation/Attempt与027 trusted resolution receipt+frozen Model，When调用031 terminal source，Then先验证`artifact.session=input.session=resolution.session`、artifact Operation/Attempt与input逐revision exact、resolution Operation同id且revision不大于current Operation，再核对model/provider/adapter/bundle关系；之后才生成observation/pricing，并以`terminalFingerprint=artifact.artifactFingerprint`生成schema 2 receipt。Resolution identity只含receipt digest+bundle ref/digest，不存在`model-resolution-receipt` ref；current Model/Attempt lookup、Clock、Store调用在任一关系漂移时均为0。

Given artifact usage absent、partial/unknown、reported或estimated，When投影token evidence，Then依次得到unknown `provider_missing`、unknown `provider_partial`、reported、estimated；unknown双count恒null。estimated固定rule version并以accepted adapter descriptor digest作estimator fingerprint，observation digest由Usage Domain按013-I六FRAME mint并校验。Given frozen Model有pricing，Then完整rates/version与derived pricing digest进入receipt并用bigint half-up计算cost；无pricing为`price_unavailable`，token unknown为`usage_unknown`。Model/price在bundle后更新不影响旧source；caller不能提供pricing或读取current catalog。

Given调用Usage Domain/Application，When传入command，Thenobservation只接reported/estimated/unknown closed union且不接digest、output仅新增observation digest；pricing只接schema+四pricing facts、output丢弃command schema并新增pricing digest；receipt ref只接Operation/Attempt并返回exact Usage ref，source identity只接稳定identity+optional validated pricing，receipt prepare只接token/resolution/Clock facts+optional pricing，validate只接完整V2 receipt。Repository persist与commit都只接`{schemaVersion:1,receipt,idempotencyKey}`，get/inspect都只接`{schemaVersion:1,ref}`；commit不接source或Clock。Then terminal source唯一采Clock和prepare receipt，Domain source identity唯一mint key，Application只persist。

Given相同refs/facts，When计算identity，Thenref唯一复用`prologue-model-usage-identity-v1`，source key唯一用`prologue-model-usage-terminal-source-v1`，receipt唯一用`prologue-model-usage-receipt-v2`；全部ref槽为single FRAME(accepted canonicalExactRefBytes)，FRAME为U32BE length。Givenpricing缺省，Then source/receipt都编码五个EMPTY pricing slots而不是少帧/null；FX-070 literal须由不调用product digest helper的独立公式得到固定ref/source/key/receipt值。

Given deterministic receipt ref尚不存在，When source commit，Thenpure validation→Store initial inspect(absent)→Host Clock.now一次→Usage commit一次。Given Atomic commit throw，ThenV2 Store不post-read/retry，terminal source作为唯一owner恰好post-inspect一次：validated same winner成功、validated different conflict；inspect corruption只能throw `STORAGE_CORRUPT`并fresh同码，其它throw或absent reconciliation，不存在present+corrupt。Given同source已存在或首次commit response丢失后显式重进，Theninitial inspect读回同stable facts receipt，Clock/commit=0。Given两个caller并发见absent，Then最多各Clock/commit一次、Atomic CAS仅一winner、loser只由source inspect一次并返回同winner；不得自动第二次commit。Givensame Attempt的artifact/resolution/token/pricing任一stable fact不同，Then`IDEMPOTENCY_CONFLICT`且旧row不变。

Given artifact validator INVALID/TOO_LARGE、Resolution input invalid或frozen Model parse invalid，When source映射，Then`MODEL_INPUT_INVALID`；Givenforeign reconciliation/unknown或valid graphs关系漂移，Then`RECONCILIATION_REQUIRED`。Giveninitial inspect corrupt/input/unavailable/conflict/unknown，Then依次按CTR-087投影corrupt/input/unavailable/reconciliation且Clock/commit=0。GivenClock throw/malformed且Store已证明absent，Then`USAGE_UNAVAILABLE`且commit=0；Givencommit outcome后inspect仍无法证明present，Then`RECONCILIATION_REQUIRED`且不重放。每类都由Usage owner重建无cause/context的frozen safe error，不含artifact正文、Tool/reasoning、raw frame、Model全文、secret/header/path/owner。

Given factory收到Clock或Usage accessor/inherited/extra/Proxy/nonfunction method，When构造，Then`MODEL_INPUT_INVALID`且dependency call=0；Usage clock nested exact只有`{now}`，合法factory各一次捕获Clock.now及完整Usage Application的commit/get/inspect own-data method+receiver，运行中不重读或bind。Given组合Operation，Then零state `effects.sampleClock` adapter另捕获同一个Host Clock instance的now+receiver并委托，不把Host `{now}`对象直接注入Operation，也不创建第二Clock。And Operation的accepted dependency只允许exact `{get}`，Then test-local从上述同一个真实Usage Application只捕获一次own enumerable data get与original receiver并构造frozen窄view，view.get只执行`capturedGet.call(originalUsageApplication,input)`；不得把完整Application塞入Operation，不bind/decorate/重读，不创建第二Application或Store。组合必须证明source与view最终共享同一个Application/Store authority且两种shape各自closed-valid。

Given schema2 Usage receipt进入真实Operation，When applied/replayed/new-key no_change，Then031既有Clock/CAS与anti-forgery行为不变；031不拥有Effect settle。031、module consolidation、R-F、02-015-B shared SQLite baseline、10-011 Effect lineage implementation、04-033 terminal replay与05-023 owner resolver均已accepted；current revision 28只纠正Function↔Model SCC且已`ready/done/accepted`，correction implementation review=`ACCEPT 0/0/0`。

2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 之后；不冻）：wrapping leftover-pin finalize 当 typed `T` / iterate / public / Clock / `013-F` / 014 probe / 017 reserve **过薄**。KEEP_BLOCKED 011 / 013 / 014 / 017 / 019 再开 leftover remaining unique。禁止 `010-H` / `010-L` / `011-A` / `013-F`。

### BEH-ITEM-03-040 leftover contracts.validate

Given factory 含 `contracts.validate`，When `createStructuredOutputServiceV1.finalize({schemaVersion:1, resultRef})`，Then validate leftover-pin `{schemaVersion, kind:"output-contract", resultRef}` 恰好一次且 `status:"valid"`。

Given 缺 `contracts`，When factory，Then `MODEL_INPUT_INVALID` 且 validate=0。

Given finalize extra `value`，When finalize，Then `MODEL_INPUT_INVALID` 且 validate=0。

Given `contracts.validate` throw，When finalize，Then `MODEL_INPUT_INVALID`。production 源码不得 import `schema-validation`。不得读 Resource 正文。不得占用 `FX-ITEM-03-007`。

### BEH-ITEM-03-041 leftover resources.readBounded

Given factory 含 `resources.readBounded`，When `createStructuredOutputServiceV1.finalize`，Then readBounded leftover-pin `{schemaVersion, kind:"validation-read", resultRef}` 恰好一次且随后 validate=1。

Given 缺 `resources`，When factory，Then `MODEL_INPUT_INVALID` 且 readBounded=0 validate=0。

Given `resources.readBounded` throw，When finalize，Then `MODEL_INPUT_INVALID` 且 validate=0。

Given finalize extra `value`，When finalize，Then `MODEL_INPUT_INVALID` 且 readBounded=0。production 源码不得 import `resource-service`。不得 iterate 正文。不得占用 `FX-ITEM-03-007`。

`WO-ITEM-03-012` leftover remaining unique（JS Channel 译帧 / CTR-ITEM-03-066）已证明：dispatched 开结果含 `frames` AsyncIterable；sequence 上收进 ProviderWireFrame；gap/reorder 停 iterate 且不改开结果三态；known_not_dispatched 无 frames。012-H 脚本化 execute 仍不可达。禁止 `012-Z`。

`WO-ITEM-03-010-B` 已验收 Domain reasoning `effort`：`minimal|low|medium|high|xhigh`。未知字面为 `MODEL_INPUT_INVALID`。adapter 求交 / `MODEL_OPTION_UNSUPPORTED` 仍归 010-A。

`WO-ITEM-03-013-A` 只证明 token/cost 分离与 half-up micros：unknown 永不填 0；Store / settle 仍归 013 整页。

`WO-ITEM-03-013-B` 已 `ready / done / accepted`：Usage receipt identity + `receiptDigest` Domain。同 Attempt 同 `ref`；token/cost/resolution/time 进入 §4.3 FRAME。不读 Store / Clock / 完整 resolution 正文。013 / 010 / 012 整页仍 blocked。

`WO-ITEM-03-013-C` 已 `ready / done / accepted`：Usage cost stored-record decimal Domain。estimated bigint ↔ canonical unsigned decimal；unknown `amountMicros` 恒 `null`；decode 畸形 stored = `STORAGE_CORRUPT`，encode 活对象畸形 = `MODEL_INPUT_INVALID`。不读 Store / Clock。不 `appendOnce`。013 / 010 / 012 整页仍 blocked。

`WO-ITEM-03-013-D` 已 `ready / done / accepted`：Usage receipt persist/get Application。`bindUsageReceiptStoreV1` 捕获 AtomicStore `get`/`commit`；persist 先 013-C encode cost 再 `expectedRevision=0`；get decode 后交出 `UsageReceiptV1`。same digest replay；same Attempt 不同 digest = `IDEMPOTENCY_CONFLICT`。get miss = `USAGE_UNAVAILABLE`。不写 Host。无 list。不接线 terminal CAS / Clock / 008 pricing。013 / 010 / 012 整页仍 blocked。

`WO-ITEM-03-013-E` 已 `ready / done / accepted`：Usage commit Application。`bindUsageReceiptCommitV1` 必须调用 013-D store 与 013-B prepare。commit 吃 source（013-B 已冻键）+ `idempotencyKey`；prepare 失败 persist=0；persist 失败原样。成功 receipt 可用 013-D get 读回。不 settle。不读 Clock Port / current Model / Tokenizer。013 / 010 / 012 整页仍 blocked。

`WO-ITEM-03-013-G` 已交付 Domain `selectBudgetVisibleUsageReceiptsV1`（CTR-ITEM-03-056）：候选 ∩ terminal `usage-receipt` refs，orphan 不进输出。不查 Store。不写 ledger。不得把 013 / 017 整页标 ready。fixture `FX-ITEM-03-048`。

`WO-ITEM-03-017-A` 只证明 UsageBudget limit stored-record decimal Domain：live bigint `maxCostMicros` ↔ canonical unsigned decimal；unknown 恒 `null` 永不 0；decode 畸形 stored = `STORAGE_CORRUPT`，encode 活对象畸形 = `MODEL_INPUT_INVALID`。不写 ledger。不 reserve/settle。不得把 017 / 013 / 010 / 012 整页标 ready。fixture `FX-ITEM-03-049`。

`WO-ITEM-03-017-B` 只证明 UsageBudget 四槽 limits 闭集 + total 关系 + `limitsStored` Domain：至少一键；token `1..9007199254740991`；配置 cost `1n..MAX` 不得 0/null；empty/extra/undefined-as-field 拒绝；total 不得小于已给 input/output；input+output overflow 拒绝。cost stored 必须调用 017-A。不写 ledger。不 reserve/settle。不得把 017 / 013 / 010 / 012 整页标 ready。fixture `FX-ITEM-03-050`。

`WO-ITEM-03-017-C` 只证明 UsageBudget 配置 stored envelope Domain：`budgetId` 文法 + runtime/session scope + revision + 017-B limitsStored + enabled + unknownPolicy + 注入 digest 形。不计算 SHA。不写 accountingStored。不写 ledger。不得把 017 整页标 ready。fixture `FX-ITEM-03-051`。

`WO-ITEM-03-017-D` 只证明 UsageBudget `accountingStored` Domain：九键计数 + 017-A cost decimal + 注入 digest 形。known-zero 合法。`costMicros` 不得 null。不要求 `total===input+output`。不计算 SHA。不写 ledger。不得把 017 整页标 ready。fixture `FX-ITEM-03-052`。

`WO-ITEM-03-014-A` 只证明 014 §4.4 十五行五态映射。probe / Clock / public list 仍归 014 整页。

## 实现期 failure 与 handoff 行为

- Adapter partial implementation 不可注册；fixture mismatch 只回退对应 adapter，不改 canonical types。
- Credential create先提交 internal `provisioning/unavailable` typed revision，再做 Host write，最后 CAS 为 `ready`；replace 先 CAS 为 `rotation_pending/unavailable`，再写 new secret、CAS 切换为 `cleanup_pending/ready` 并清理 old secret，清理完成后 CAS 为 `ready`；delete 先 CAS 为 `deletion_pending/unavailable`，保留待清理 opaque ref 并阻止新 use，再 destroy key，最后提交 ITEM-06 typed tombstone。public live snapshot投影安全definition字段；deleted closed variant只含validated调用ref与`state="deleted"`，不伪造provider/label/timestamp。deleted durable truth只来自 ITEM-06 tombstone。
- Credential Host write outcome unknown 必须以同 credential/mutation/idempotency identity重试或对账；不得生成第二 secret。final metadata outcome unknown时不销毁可能已引用的新secret，返回`RECONCILIATION_REQUIRED`。delete 进入 `deletion_pending` 后不得恢复 ready；Admin delete前crash只用原destroy step key继续，Host证明`keyDestroyed:true`后才可提交tombstone。delete已commit/response loss后只重放原Admin delete ledger且Host calls=0；public digest只绑定durable `AdminDeleteReceipt`稳定字段和fixed logical `keyDestroyed:true,cleanup:"complete"`，不依赖丢失Host receipt、不扩generic tombstone或建立第二store。
- Credential replace/delete并发只允许一个 expected-revision CAS winner；`provisioning|rotation_pending|deletion_pending|reauth_required` 拒绝新 authorize，`cleanup_pending` 只授权新的 active ref，已 dispatch use token 仍使用冻结 handle。任何 working secret copy 都在 Host 返回/抛错/取消后的 `finally` 归零，caller buffer 不变；fixture、error、receipt、log 与 evidence 全文 secret scan 必须为零命中。
- Credential 与 SecureContent 之间不传递/保存 private plaintext-input fingerprint；public/internal mutation只保留safe `receiptDigest`。same-key replay可以再次调用相同native command取得原receipt，但native不可逆write/destroy effect count不增加；JS不得为减少调用而读取、hash、比较或缓存secret。
- Credential Host adapter不直接invoke或拥有Rust/ACL/Keychain/AEAD state；真实路径只复用ITEM-02 accepted三个`secure_*` command。ACL/capability/clock unavailable在secret effect前fail closed；transport/malformed/purge uncertain与其他无法证明outcome进入`RECONCILIATION_REQUIRED`且不自动重放；旧Runtime use token不跨restart恢复。
- Credential production Admin registration由ITEM-03 `model/adapters/credential-admin-registration.ts`唯一组合accepted mutation/query/delete primitives，固定`credential/1/1`、`enabled/revoke_on_next_use`、shared ledger与CTR-ITEM-03-002 no-active declaration。`model/core/ports/credential-admin.ts`只声明`create/update/delete/get`四个Model-owned semantic方法和closed `CredentialAdminPortError`；generic raw `create/update/delete/get/list`五方法只留在adapter与`model/testing/credential-admin-conformance.ts`。adapter必须消费accepted WO-ITEM-06-002-A并注入closed exhaustive phase projection：`ready|cleanup_pending→active`，其余四phase→disabled；create/update都从完整next definition求值，projection失败不写ledger，prepared/replay不重算。testing conformance只消费production exact `{rawRegistration,storedRecordCodec}` seam，不能复制codec/ledger/Store/owner或用scripted factory冒充。
- Model Admin只持久化validated `ProviderAdapterBindingV1`、credential ref与同一registration内的weak purpose singleton；不读credential/registry、不freeze/use、不声称binding target可用。Model registration的no-active declaration只能是Contract硬编码事实，guard/digest/target-row commit必须消费WO-ITEM-06-004 production factory；ITEM-03不得复制preimage/adapter或让App/runtime选择declaration。Model delete与purpose mutation竞态可留下stale entry，后续ACT-008必须以accepted WO-ITEM-06-005 bundle/use 矩阵、exact Credential/attachment事实拒绝；不得从provider/model名称或当前attachment推断adapter，不得用Map、JS mutex、普通多行Store commit、scripted freeze或第二registry补实现。
- Provider attachment correction只允许窄facade：同一Runtime ITEM-06 registry由composition创建并注入，ITEM-03只做full descriptor、receipt/use-lease与closed error projection。Provider source/test不得保留Map/WeakMap/tombstone/counter/receipt mint，不得把adapter包成callable或建立cache/second identity；detach consumer必须保留current receipt digest，ACT-008 `prepareUse`必须消费use lease而非raw adapter。ITEM-06 006-A与ITEM-03 001-A均已accepted；ACT-008 已裁决 receipt 无 Policy proof、不写 ITEM-04/10 fence。
- ACT-008 `resolve` 的 durable 结果只有 ITEM-06 bundle；receipt 字段来源表禁止 live get。response-loss/restart 只用原 closed input/key 重进 bundle-first path，并重跑 Credential inspect 与纯能力比较。`prepareUse` 必须按 receipt.source 映射重算 `capabilityContextDigest`（`"purpose_binding"`→FRAME `"purpose"`；exact 的 purpose 帧为 `EMPTY`、selector 为 `modelRef`），再 `readBundle`；已签 lease 不追溯撤销。ITEM-12 Policy 与 ITEM-04 dispatch fence 留在 ACT-010/012，本切片调用数为 0。`FX-ITEM-03-024` 的 38 个 caseId、expectedCode 与 F/C/A 不得由 writer 另造。
- ACT-009 runtime resolve 不得改 `kernel/model-input.ts` 或 declaration test；不得 import session Domain/Port；不得实现 `bindForUse` / fence / adapter multipart。scripted Port 只证明 ITEM-03 投影，不能代替 ITEM-04 accepted use-guard。`FX-ITEM-03-021` 36 个 caseId 不得由 writer 另造。

`WO-ITEM-03-009-D`：compile/parse 同一 `ModelMessageInputV1` intent。codec fingerprint 不含 session。不得把 009 / 010 / 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-03-010-D`：existing-attempt ModelCall intent，新 Operation/Attempt 计数恒 0。不得调 transport。不得把 010 / 012 / 008 整页标 ready。

`WO-ITEM-03-010-E` 已验收：existing-attempt 注入 adapter.prepare，Provider effect=0。不得 execute / Host。不得把 010 / 012 / 008 整页标 ready。

`WO-ITEM-03-012-A` 已验收：Domain 编译 prepare 阶段 intent，`providerEffect=0`。不得 Host / execute。不得把 012 / 010 / 008 整页标 ready。

`WO-ITEM-03-012-B` 已验收：注入 012-A compile 的 prepare Port，`providerEffect=0`。不得 Host / execute。不得把 012 / 010 / 008 整页标 ready。

`WO-ITEM-03-012-C` 已验收：P0 `routeKey` 闭集 + prepare Port，`providerEffect=0`。compatible 为 unavailable。不得 origin / digest / Host / execute。不得把 012 / 010 / 008 整页标 ready。

`WO-ITEM-03-012-D` 已验收：P0 `method=POST` + `authScheme` 闭集，`providerEffect=0`。不得 origin / digest / Host / execute。不得把 012 / 010 / 008 整页标 ready。

`WO-ITEM-03-012-E` 已验收：P0 唯一 public header `content-type: application/json`，`providerEffect=0`。不得 origin / digest / Host / execute。不得把 012 / 010 / 008 整页标 ready。

`WO-ITEM-03-012-F` 已验收：Host-owned P0 origin/path 表只活在 Contract；JS 只交不透明 `profileRef`。compatible 保持 P0 unavailable。不得把 origin / path 放进 JS 输出。不得 Host / execute。不得把 012 / 010 / 008 整页标 ready。

`WO-ITEM-03-012-H` 已验收：两阶段 Port 替换一阶段 `dispatch()`。`prepare` 注入 012-F，`execute` 不可达。不得 Host / 发网 / 三态。不得把 012 / 010 / 008 整页标 ready。

`WO-ITEM-03-012-I` 已验收：两阶段 Port 增加 `inspect`，只投影脚本化 native 事实。`execute` 仍不可达。inspect 永不重发。不得 Host / 发网。不得把 012 / 010 / 008 整页标 ready。不得占用 `012-G`。

`WO-ITEM-03-012-J` 已验收：两阶段 Port 增加 `cancel`，只投影脚本化 native 事实。`execute` 仍不可达。cancel 永不重发。不得 Host / 发网。不得把 012 / 010 / 008 整页标 ready。不得占用 `012-G`。不得再拆 008 航海词孪生。

`WO-ITEM-03-012-K` 已验收：Domain 按 §4.3 已写死 tag 复算 `networkRequestDigest`。不消费 token，不发网。不得把 012 / 010 / 008 整页标 ready。不得占用 `012-G`。

`WO-ITEM-03-012-L` 已验收：Domain 按 §4.3 已写死 tag 复算 `guardDigest`。`targetFingerprint` 原样绑定。不消费 token，不发网。不得把 012 / 010 / 008 整页标 ready。不得占用 `012-G`。

`WO-ITEM-03-012-M` 已验收：Domain 按 §4.3 已写死 tag 复算 `dispatchFingerprint`。`dispatchFenceRef` 只校验形。不查 fence 表，不发网。不得把 012 / 010 / 008 整页标 ready。不得占用 `012-G`。

`WO-ITEM-03-012-N` 已验收：Domain 按 §4.3 已写死 tag 对 preparation 闭集复算 `receiptDigest`。`targetFingerprint` 原样绑定。不消费 token，不发网。不得把 012 / 010 / 008 整页标 ready。不得占用 `012-G`。

`WO-ITEM-03-012-O` 已验收：Domain 按 012-K → 012-L → 012-N 一次收口三 digest。不消费 token，不发网。不得把 012 / 010 / 008 整页标 ready。不得占用 `012-G`。

`WO-ITEM-03-012-P` 已验收 Host-private prepare 表 + private `assert_prepared` 半边（方案 A）。不登记 JS command。34/11 不变。`execute` 不可达。零 HTTP。不得领取 02-018 十六文件。不得把 012 / 010 / 008 / 04-011 / 12-005 整页标 ready。不得占用 `012-G`。后继 [`WO-ITEM-03-012-Q`](./work-orders/WO-ITEM-03-012-Q.md) 交付 Host-private revoke prepared 行。

`WO-ITEM-03-012-Q` 已验收 Host-private `revoke`：`prepared` → `revoked`。inspect 仍两键可读 revoked。`assert_prepared` 遇 revoked = `MODEL_NETWORK_REVOKED`。不重做 inspect。不登记 JS command。34/11 不变。`execute` 不可达。零 HTTP。不得领取 02-018 十六文件。不得把 012 / 010 / 008 / 04-011 / 12-005 整页标 ready。不得占用 `012-G`。after-dispatch Host cancel 仍开。后继 [`WO-ITEM-03-012-S`](./work-orders/WO-ITEM-03-012-S.md) 领取 02-018 §4.3 JS command 产品接线。

`WO-ITEM-03-012-S` 已交付 JS command 产品接线（CTR-ITEM-03-045）：`createTauriModelNetworkHostPort` + 四 command + `HostState.model_network`。prepare/inspect/cancel 到达 P/Q 表。`execute` 当时任意输入 `MODEL_INPUT_INVALID`。012-S 当时拓扑 **42/13**。**13-004 后当前 accepted 为 44/14**。`prologue-host:model-network` explicit-only；default16 不变。fixture `FX-ITEM-03-037`。不得第五 command。不得占用 `FX-ITEM-03-022`。

`WO-ITEM-03-012-T` 已交付 HTTP/TLS crate + fail-closed client（CTR-ITEM-03-046）：`http`/`rustls` 直接依赖。当时六键 decode 后 `SEND_CLOSED`；012-U 后六键 invoke=0。resolve/open/tls/write 计数恒 0。P/Q 仍 `prepared|revoked`（durable `dispatching_ambiguous` 归 012-V 表，不写 P/Q）。fixture `FX-ITEM-03-038`。不得 live send。

`WO-ITEM-03-012-U` 已交付 execute 七键 + durable `claimed`（CTR-ITEM-03-047）：当时七键 + prepared → `claim_dispatch` 后仍 `SEND_CLOSED`。012-V 后七键 invoke=0。P/Q 仍 `prepared|revoked`。当前 accepted 为 **44/14**。不得 live send。不得把 012 整页标 ready。fixture `FX-ITEM-03-039`。

`WO-ITEM-03-012-V` 已交付 execute 八键 + claim + promote（CTR-ITEM-03-048）：matching token → `dispatching_ambiguous` + `consumed=1`，仍 `SEND_CLOSED`。四 I/O=0。当前 accepted 为 **44/14**。不得 live send。不得写 streaming。不得把 012 整页标 ready。fixture `FX-ITEM-03-040`。

`WO-ITEM-03-012-W` 已交付 Host-private `classify_network_address`（CTR-ITEM-03-049）：4/16 字节 → `Public` 或十个 deny class。不查 DNS、不 connect。当前 accepted 为 **44/14**。fixture `FX-ITEM-03-041`。不得 live send。不得把 012 整页标 ready。

`WO-ITEM-03-012-X` 已交付 Host-private `lookup_route_profile`（CTR-ITEM-03-050），两行 P0 + compatible 拒绝。不查 DNS、不接线 execute。当前 accepted 为 **44/14**。fixture `FX-ITEM-03-042`。不得 live send。不得把 012 整页标 ready。

`WO-ITEM-03-012-Y` 已交付 Host-private `origin_host` + `PlantedResolver`（CTR-ITEM-03-051）：种植全 Public 按序返回；empty / Denied / mixed fail-closed。不查 live DNS、不接线 execute。当前 accepted 为 **44/14**。fixture `FX-ITEM-03-043`。不得 live send。不得把 012 整页标 ready。

`WO-ITEM-03-012` 父页现 `ready/done`（CTR-ITEM-03-061）：same-command execute 十九键 + Channel frames。八键 invoke=0。per-touch `assert_active` 在 DNS 前。planted Public → `dispatched` + fake write；empty/denied/missing touch → `known_not_dispatched`、0 write。合法十九键不再 `SEND_CLOSED`。after-dispatch cancel inspect-wins。fixture `FX-ITEM-03-053`。拓扑 **44/14**。不得 `012-Z`。不得第五 command。不得占用 `FX-ITEM-03-022`。不得把 12-005 / 04-011 / 05-008 / 03-010 标 ready。`osAdapter="none"`。012-H 脚本化 execute 仍不可达。

`WO-ITEM-03-010-F` 已验收：010-E 后再 012-H。一次 prepare 交出 `request + requestBodyDigest + profileRef`。`execute` 不可达。不得 Host / 发网 / 三态。不得把 010 / 012 / 008 整页标 ready。[`WO-ITEM-05-008-SPLICE`](../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SPLICE.md) 已验收。

`WO-ITEM-03-010-G` 已验收：010-D 后再整把 010-F。一次 prepare 交出 `intent + request + requestBodyDigest + profileRef`。`execute` 不可达。不得 Host / 发网 / 三态。不得把 010 / 012 / 008 整页标 ready。

`WO-ITEM-03-010-I` 已验收：010-G 后再外层 012-H。一次 prepare 交出 `profile` 七键。`execute` 不可达。不得 Host / 发网 / 三态。字母跳过 `010-H`。不得把 010 / 012 / 008 整页标 ready。

`WO-ITEM-03-010-J` 已验收：只编译 existing-attempt execute-intent 闭集，输入必须是 ATTEST 已冻的 digest + 七键。无 `execute()`。不得 persist `profileRef`。不得 Host / 发网 / 三态。不得把 010 / 012 / 008 整页标 ready。

`WO-ITEM-03-010-K` 已验收：010-C 后再 010-J。一次 compile 交出 execute-intent + 两 ref + 三 timeout。无 `execute()`。不得 persist。不得 Host / 发网 / 三态。不得把 010 / 012 / 008 整页标 ready。
- Model/credential admin partial commit 依 ITEM-06 receipt；call partial commit 依 ITEM-04 `prepare` / `prepareAttempt` / `markDispatched`；无 durable evidence即 reconcile。禁止 `beginAttempt` 或 `recordGuardDigest`。
- 发现 Provider 需要公共 raw type、ModelCall 需要第二 Operation/Event owner、secret read、隐式 failover 或 network bypass 时停止并 contract-review。
- Handoff 缺 call-count、race matrix、usage provenance、secret scan、Host enforcement、API diff 或 unresolved 非空，reviewer 必须拒绝。

### BEH-ITEM-03-056 — M2 ModelCall terminal与恢复

Given exact schema-1 caller input，When `start` closed decode，Thenrequired keys只能是`schemaVersion,sessionRef,operationId,attemptId,selection,requiredCapabilities,messages,options,structuredMode,timeouts,idempotencyKey`，optional只能是`frozenTools,signal`；whole nested graph必须在首个`operations.prepare`前closed project/fresh freeze，dense arrays、optional presence与全部nested extra/symbol/accessor/inherited/Proxy/cycle在任何dependency call前拒绝。合法frozen bundle/tools按原序进入accepted metadata projector、Model input与schema resolver，合法structured mode进入Contract schema resolver；只有resolver返回完整owner-backed schema后才形成真实Provider request并在Resource之后调用既有Contract-bound finalize。adapter不得硬编码empty tools/none structured覆盖present输入，也不得从fingerprint、caller或fixture造schema。caller `operationRef/attemptRef`、resolved identity/fingerprint、compiled schema、authority ref/digest、21-key Host execute DTO、Host/bridge/secret均拒绝；legacy 19-key internal execute DTO另作negative fixture且绝不作为success。Givenfactory，Thenroot只有`schemaVersion,runtimeBinding,operations,resolution,modelInput,toolSchemas,contractSchemas,credential,resultResources,usage,structuredOutput`，nested method set恰为CTR-092的Operation七方法（`prepare,prepareAttempt,markDispatched,settleAttempt,markAttemptUnknown,cancel,replayTerminal`）、Resolution两方法、Input/ToolSchemas/ContractSchemas各一个`resolve`及其余单方法（ResultResource=`create`），各一次捕获method+original receiver且运行中不重读。Provider不作为factory dependency，只从validated `prepareUse` lease捕获accepted adapter六键。

Given合法`frozenTools`，When `toolSchemas.resolve`运行，ThenModel adapter只把fresh copied bundle/tool metadata映射到accepted ITEM-14 `AdminFreezeService.resolveForUse`，每个tool按caller顺序读取same live `CanonicalToolManifestV1`并逐项核对bundle/session/tool ref、name、description、input/output fingerprints、snapshot/use digest与capability context；Provider `toolDefinitions`里的完整`CompiledJsonSchemaV1 inputSchema`只能来自该owner manifest。029 bundle DTO不携带operation scope，所以resolver调用operationRef exact absent并只接受session-scoped bundle；operation-scoped owner receipt必须closed拒绝，不能拿current Operation ref猜scope。frozenTools absent时resolver call=0且definitions exact empty；missing/tombstone/stale/malformed/mismatch/owner throw在Provider prepare前closed。resolver不得读Tool Store、注入compiler、以fingerprint查schema或接受fixture expected schema。

Given`structuredMode=native_required|validated_json`，When `contractSchemas.resolve`运行，ThenModel adapter调用composition注入的`outputContractSchemas.resolve` foreign owner恰一次，输入仍exact `{schemaVersion:1,outputContract}`。Model对返回值只closed decode exact五键`schemaVersion,outputContract,compiledSchema,schemaFingerprint,definitionFingerprint`，要求same exact ref、Kernel compiled-schema validator通过，且compiled schema fingerprint与外层schema fingerprint逐字一致、definition fingerprint为canonical digest；然后fresh-copy/freeze进入Provider request。Model不得读取definition/limits，不得调用Contract get/compiler或第二schema reader，也不得以static value/type、export-from、`importType`、dynamic import或`require`引用Function module。`none`时resolver call=0且request exact none。accepted Function stale三元组`OUTPUT_CONTRACT_STALE/never/refresh_ref`唯一映射`MODEL_INPUT_RESOURCE_STALE`；`OUTPUT_CONTRACT_RESOLVER_INVALID/never/recompose_runtime`、`OUTPUT_CONTRACT_INPUT_INVALID/never/fix_input`、`OUTPUT_CONTRACT_RELATION_MISMATCH/never/reconcile`以及unknown/malformed throw在owner-confirmed pair后均映射existing `M2_SCHEMA_OWNER_RELATION_MISMATCH`并进入`reconciliation_required/input`，Provider prepare/credential/authority/network=0；raw body/cause不得泄漏。actual integration test必须用05-023 resolver+actual Contract Admin service创建output/input方向Contract；input方向保持resolver=1且Provider链=0，structured none保持resolver=0。全production graph多节点SCC=0且不得增加scanner exemption。

Given 01-026 trusted production construction root进入validated ready Host attachment，When在同一个同步局部scope内取得本地`RuntimeIdentity + VerifiedHostIdentity + ModelNetworkHostPort + authority Port`并调用Model-owned binding factory，Thenpublic Runtime/options/registry/cache/persistence都没有Port/identity/binding/inspection注入入口；factory制作identity frozen closed copy、一次捕获Host `prepare/execute/inspect/cancel`、authority `prepare/inspectBinding/recoverPrepared/complete`与lineage `inspectCurrent` original receivers，并以私有brand/active WeakSet/payload WeakMap返回opaque `M2AcceptedModelRuntimeBindingV1`。WeakSet只证明Model factory origin，不声称结构identity或Port拥有额外provenance。Givenplain copy、structured clone、type cast、Proxy或foreign object，When创建source或start，Then`MODEL_INPUT_INVALID`且Model/authority/Host call=0；factory后替换原始identity/Port不影响captured payload。Givenattachment失败、Host quarantine、stopping或detach，Thenbinding先不可逆失效；01 Runtime facade在进入Model前发现gate closed才返回`RUNTIME_NOT_READY`，已进入Model的source/start或下一个authority/Host边界观察到失效统一`RECONCILIATION_REQUIRED`。restart只能new attachment/new binding。`PrologueHost` shape不变且不含Model feature Port；029 Model source/binding不读raw bridge，只有029 fixed Tauri adapter运输existing inspect command；authority orchestration/global activation归01-026，Host four-state producer归029。

Given owner-confirmed original prepared Attempt与canonical facts，When source调用authority `prepare`，Thendispatch exact只含idempotency key；producer先Effect prepared→Policy，deny/ask闭合prepared。allow先Sandbox capabilities/apply/assert，再issue planned Fence；随后以revision-1 original Effect、original prepared Attempt、Fence与accepted guard/dispatch owners计算唯一canonical fingerprint，由029 Host owner durable bind为`bound@1`。authorized result携带stored fingerprint，Model重算核对；current Effect不进五项stable digest。M2 preparation仍用original Attempt；mark applied后owner returned direct successor才进Host execute，Host要求same id + revision `original+1`，dispatch receipt使用live revision，row receipt digest仍使用original。Givenbind前失败，Thenprepared-only逆序revoke/cancel；Givenbind commit response-loss，Thenstable inspect命中后不重做prepare；不得preliminary digest、Model revision arithmetic或authorized后伪清理。

Given Host execute返回、丢响应或restart，Whensource调用captured authority `complete`，Thencomplete input不含observation/Host digest/dispatch receipt；01 producer必须按original Effect/Fence/fingerprint relation调用029 accepted durable Host inspect。四态与stored Host digest只可由SQLite row产生，composition callback、citation、dispatch ref、consumer与Mock均不得自证。Host dispatch ref不冒充Effect receipt；私有citation builder绑定Host digest，known outcome调用accepted Effect settle，active/unknown调用require-reconciliation，later-known调用reconcile-settle。Giveninspection response-loss/malformed，Then不合成unknown或citation，只保持/提交Effect reconciliation并用same exact binding重试。Effect settled或durable reconciliation-required是Model terminal前置。Sandbox assert只校验lease/root/mode/capability，JS与Host安全边界不变。

GivenEffect terminal已durable，Whenauthority complete cleanup，ThenFence→Sandbox→Policy必须用closed revoke stages known收口后才返回settled；cleanup loss保留terminal Effect。GivenEffect reconciliation-required，Thenauthority refs保留到later-known reconcile-settle后再撤销。

Givenrestart读取owner-confirmed current Attempt=`prepared|unknown|dispatched`，When恢复，Then只用base key确定性重建stable `authorityBindingRef`，先调用captured `authority.inspectBinding({schemaVersion:1,authorityBindingRef})`取得stored `authorityBindingDigest+originalPreparedEffectRef`及immutable facts，再由10-011 owner以该stored original ref投影current exact ref，最后把stable/current两组事实分开交`recoverPrepared`或`complete`；Host只以stable binding命中original row。legacy `ModelNetworkHostPort.inspect(preparationRef)`不得进入该链。Givencurrent Attempt=`prepared`且`recoverPrepared`命中bound，ThenModel用固定cancelled terminal fingerprint/domain-separated key调用accepted Session cancel；owner receipt证明current cancelled pair后才complete并清理，authority prepare、network prepare、mark、execute均0。bind commit前authority lookup确认missing时只same-key恢复未commit步骤。markDispatched response loss由Session current prepared/dispatched分流，never latest。

Givenexisting `model_network_inspect_v1`收到`bind_prepared_authority`，Whenoriginal Runtime提交stable authority binding、prepared Attempt与Sandbox/Policy/original Effect/Fence/fingerprint，ThenSQLite owner在token/DNS/socket/write=0时先写`bound@1`，same immutable input replay、drift conflict。Givenexisting `model_network_prepare_v1`，Whenclosed decode，Then只接受legacy原七键或在七键外exact add `authorityBindingRef,authorityBindingDigest,dispatchFingerprint`的M2十键，key set即discriminator；八/九/十一键均拒绝。legacy variant逐字保持原behavior；M2 variant凭transport attested owner/current runtime+stable ref direct lookup唯一row，重算binding digest并核对exact `bound@1`、Attempt与fingerprint后才mint process-local preparation，foreign runtime/missing/corrupt/non-bound均closed，不scan Attempt、不latest/list/heuristic、不建第二row。

Givenfresh database、legacy exact六列表或current exact二十四列表，When`sqlite.rs` open，Then各自在existing DDL lock的单一`BEGIN IMMEDIATE`内直接创建current shape、原子追加十八nullable列+one partial index、或只核对current shape；三路均在commit前复核same 24 columns/PK/one index。fresh不得先commit六列再upgrade；unknown/half shape与DDL failure整事务rollback。Given任一bind replay、prepare assertion、binding/dispatch inspect或CAS，Thenowner从stored immutable columns重算binding digest并逐字比较stored column；七phase只能是`bound@1|claimed@2|dispatching_ambiguous@3|known_not_dispatched@4|active@4|terminal@5|unknown@5`且terminal/reason/receipt/epoch presence逐phaseexact，任一漂移closed且无外网写。

Given真实Host row为bound/claimed/ambiguous/active/terminal，When以stable authority binding closed inspection，ThenSQLite owner分别返回`known_not_dispatched/known_not_dispatched/unknown/active/dispatched_terminal`与stored revision-14 digest。Givenactive row的stored epoch不同于current attested Host epoch，Whennew Runtime只发inspect，Thenowner内部用exact `active@4` CAS唯一写`unknown/HOST_RESTARTED@5`；caller不提交expected revision/status/reason，concurrent loser或response-loss retry只reload same stored unknown/terminal。new Runtime没有execute/settle mutation authority。legacy command/capability/ACL/default counts逐字不变；Mock不计durability。

Givenrevision 27 recovery bootstrap（保留revision 23 Host binding逻辑与revision 24 CTR-128 seam），When current Attempt为prepared/dispatched/unknown或Host row已active/terminal/unknown，ThenModel只从idempotency key重建closed stable `authorityBindingRef`并先调用captured `authority.inspectBinding({schemaVersion:1,authorityBindingRef})`；Host owner返回stored original Effect/Attempt及binding facts。Model exact decode并逐字段绑定stored snapshot，随后消费10-011 Effect lineage；current Attempt由Session owner state证明并只与stored original比较kind+id，不按latest或revision arithmetic恢复。prepare/prepareAttempt取得owner-confirmed current pair后必须先且只调用一次CTR-128 `replayTerminal`，terminal直接重建并跳过本Host bootstrap，只有该read的accepted `INVALID_TRANSITION`继续。active/terminal dispatch inspection receipt由Host validated phase+receipt-safe stored original ID+checked-successor投影，Model必须再与Session current ref逐字段exact核对；receipt不恢复Attempt。response loss重试same ref，foreign/missing/corrupt/overflow/250-byte retained ID/receipt drift closed且不得合成phase；legacy preparation inspection不得代替本方法。

Givenrevision 27 Host execute与durable inspection（字段与revision 23 byte-exact），WhenJS/Rust closed decode，Theninternal exact key order仍为21键。guard/receipt/fingerprint/authorityDigest/binding digest绑定original prepared Effect；network preparation/fingerprint/binding row绑定original prepared Attempt。bind只接受UTF-8 ID `<=249` bytes且revision`<=2_147_483_646`的original Attempt；250-byte ID或max revision均在row mutation前拒绝。execute `attemptRef`必须是mark owner returned direct successor，Host以checked addition核对same id + revision `stored+1`。live execute receipt直接用current ref；active/terminal close/reopen inspection只从validated phase+stored original checked successor投影byte-exact同一receipt，不加column、不回写row。Rust fixture必须改为declarative cases并逐action驱动真实file-backed Store/Host API；删改case不能靠case-name分派继续通过。command/capability/ACL/bridge method不变。

Given valid frozen call，When source运行，Then七个既有runtime role与两个只读schema role保持CTR-092边界；顺序为prepare→prepareAttempt→一次`replayTerminal`（terminal直接返回；只有accepted `INVALID_TRANSITION`继续）→stable ref `authority.inspectBinding`→Effect owner current-lineage inspect→`authority.recoverPrepared` gate→无bound才resolution/input→optional ITEM-14-backed `toolSchemas.resolve` + optional ITEM-05-backed `contractSchemas.resolve`→用owner-backed完整schema组装真实tools/structured Provider request→provider/credential→`authority.prepare`(durable stable bound后Effect dispatching)→M2十键network prepare→markDispatched(applied)→21-key execute→Provider consume/finalize→`authority.complete`先再次调用`authority.inspectBinding` bootstrap stored digest，再做stable Host inspect + owner-confirmed Effect settle/reconciliation→ResultResource→structured→Usage→Operation terminal；任一schema resolver失败时Provider prepare/credential/authority/network均0，bound recovery走settlement-intent cancel→complete→cancelled terminal且schema resolver/network/execute均0。

Givenowner `OperationMutationReceipt`，When进入Model anti-corruption boundary，Then只调用`model/core/application/call-model.ts#projectM2OperationMutationFactV1`接受CTR-092 exact owner字段、当前method对应的closed command kind、canonical owner command fingerprint与current Operation projection；adapter不得复制method-kind、receipt/presence table或projector。Model原样保留owner fingerprint，不重算foreign private preimage。`applied`只投影current Operation及适用current Attempt；`replayed`把owner committed/changed只投影为historical，并从同一current projection按本命令Attempt id恰好匹配一次得到current Operation/verified Attempt；`no_change`要求committed=current、changed absent并同法验证Attempt。`prepare`全部Attempt字段absent，其余五命令含`cancel-operation`按CTR-092 presence表required；cancel必须证明current cancelled pair。任何zero/multiple match、relation drift或historical-as-current进入reconciliation；不得`get/list/latest`或按最大revision选择。markDispatched非applied时execute=0并inspect/reconcile。

Given Provider finished且全部durable commit确定，Whenterminal，Then只返回exact `completed{schemaVersion,kind,operationRef,attemptRef,resultResourceRef,usageReceiptRef,receiptDigest}`。Given known deny/failure，Then只返回exact `failed` variant及已确定Resource/Usage arrays；Given caller cancel/timeout，Then只返回exact `cancelled` variant且code只能`MODEL_CANCELLED|MODEL_TIMEOUT`；Given任何dispatch/Resource/Usage/settle outcome不可证明，Then只返回exact `reconciliation_required` variant、CTR-092 closed stage与inspect refs。pair确认前只允许safe error reject，pair确认后只允许四variant；不得返回旧`open/resultRef`半成品。

Given CTR-128 replay返回completed，When Model closed decode，Then`terminalResultRef`必须present，`resultResourceRefs`必须恰为长度1且唯一元素逐字段等于它，`usageReceiptRefs`与`usageReceiptDigests`必须各恰为长度1并按位置绑定；zero/multiple Result或Usage pair、ref relation drift均进入reconciliation且其余dependency/mutation call=0。failed/cancelled仍按owner顺序消费有界arrays，exact-ref arrays unique；Usage digest可在不同Usage refs之间重复，但必须dense/bounded/canonical且与refs等长。

Given最终terminal projection已由owner facts确定，Whenreturn，Thenadapter只调用`model/core/application/call-model.ts#computeM2ModelCallTerminalDigestV1`，按tag `prologue-m2-model-call-terminal-v1\0`、CTR-092 exact dense tuple位置、absent optional=`null`、4-byte big-endian FRAME与固定Kernel canonical JSON limits计算唯一`receiptDigest`；adapter不得复制tag/FRAME/limits/hash实现。Given同terminal same-key replay、settle response loss或restart recovery，Then从同durable facts重建的preimage与digest byte-identical；改变kind/code/ref/array顺序/stage必须改变digest。Host/Policy/Sandbox/Effect/Fence receipt不能覆盖该值，且该Model digest不能充当Host authority。

Given foreign owner stable error，Whensource投影，Then逐码结果严格等于CTR-092 mapping table；只有pair后的exact `operations.replayTerminal` read返回accepted `INVALID_TRANSITION`时表示nonterminal并继续且不向外暴露，raw unknown/malformed、relation/digest漂移、network not-found/mismatch、storage corrupt与其他Operation revision/transition错误统一`RECONCILIATION_REQUIRED`。safe error/context不含secret、正文、request body、raw frame、URL/header/path或raw cause。

Given authority、ResultResource、Usage、Operation四owner response loss、并发duplicate或restart，When恢复，Then只用该owner原idempotency key、durable fact与exact inspection/replay恢复，保留已证明refs/digests/evidence；unknown前驱之后的owner call=`0`，external execute与Provider finalize至多一次。Structured Output只在Resource已证明后运行，其unknown保留Resource evidence并reconcile；Operation settle永远最后。Given Rust durability lane运行`model-network-dispatch-inspection.v1.json`，Then现有storage/Host integration targets必须真实close旧file-backed SQLite/Host、reopen同一数据库并创建new Host epoch，证明same durable row、epoch/phase与`active@4→unknown@5`；它不创建TS source/binding，也不证明Model recovery控制流。Given TypeScript source-recovery parity lane运行`model-call-prepared-authority-recovery.v1.json`，Then现有Vitest target必须丢弃旧source/binding，创建new Runtime identity/new opaque binding，并以录制的closed Host-owner/Effect-owner snapshots驱动同一production source完成bootstrap→lineage→recover/complete、Session cancel与zero execute；它不打开SQLite，也不证明Host durability。两条lane均不得按`caseId`或字符串名单返回expected，且不能合写为单一跨Rust/TS end-to-end结论。Given stale/latest/forged refs、same-key different digest或replay-as-current，Thenfail closed，旧durable row不变。

## BEH-ITEM-03-057 — prepared-call once authority、resume与abandon

Given合法prepared command v2第一次命中new Operation/Attempt，Whenowner-confirmed fresh `prepareAttempt=applied`且resolution成功，Then同一source只返回一次exact context与opaque continuation。fingerprint排除attemptId但绑定其余command；Operation prepare用null-attempt key，各Attempt mutation用actual attemptId分域，Resolution跨retry复用base key。Given response loss/duplicate/ongoing claim，Then先terminal replay、retry inspect或existing authority recovery，不能重新resolve/mint builder。

Givenresolution返回八个permanent code，Whenfail owner成功，Thenfinal terminal。Given两个credential retry code，Thenretry-required。fresh caller attemptId的safeRetry tuple由Model计算；04只投影inputs，aggregate验证present并绑定new prepare command，不直接比较prior fingerprint。64/concurrency语义不变。

Givenactive continuation与owned messages，When`resume`，Then在任何dependency前核对original receiver/runtime、same context/caller fingerprint/command与single-consumption；两个并发resume只有一个winner。winner复用captured resolution receipt，从`resolution.prepareUse`继续029下游；same messages不允许第二次consume，different messages/key/fingerprint、copied/cross-runtime/revoked/consumed handle均fail closed且dispatch=0。callback中crash、callback已返回但resume/bind前crash只reconciliation；existing durable authority/network relation绑定request后才可恢复dispatch，不能新增prompt artifact或重跑builder。

Givenbuilder throw或invalid output，Whenabandon，Then禁止settle，分别以distinct Model code调用04 final `failAttemptPreparation`并把reasonDigest写causeRef。Givencancel/timeout，Then继续cancel+distinct bounded reasonCode。fresh replay依code+cause/reason恢复四类并重算non-null proof。

Given可见prepared owner terminal，Whenfresh replay，ThenOperation terminal binding必须排除stored terminalFingerprint、retryEligible与final，只以fresh legacy DTO可见kind、code/cause/reason、terminalResult、result/usage refs/digests及null/non-null resolution binding重算；projection kind本身证明Operation terminal，禁止从hidden state注入flags。首次04 final fail仍传false/true但proof不绑定它们。Givenretryable nonterminal preparation fact，Thenproof/result的true/false只逐字读取inspectRetryable projection。mismatch只reconciliation。

Givenresolution throw、`RECONCILIATION_REQUIRED`、`MODEL_INPUT_INVALID`或malformed/unknown，Then返回无context的`reconciliation_required/stage=resolution`，不做fail/settle/cancel mutation且038=0。Givenfinal或retryable owner mutation response loss，Thenrestart分别从Operation terminal或04-034 retry inspect重证kind/code/fingerprint；两类contextless branch都不调038，resolution-bearing context仍required。

五个必测窗口不变；另覆盖same/fresh attempt retry、64上限、concurrent successor、credential unavailable→recovered、same/different messages/key/caller fingerprint、signal drift、mixed legacy/prepared、runtime revocation与逐态calls。每窗证明global builder≤1、owner binding前dispatch=0及stable terminal/retry/reconciliation replay。

## BEH-ITEM-03-058 — Resolution historical replay-by-key

Givenoperation-scoped ordinary Resolve，Whenread absent，Then合法current catalog/purpose→freeze。Given present，Then使用original frozen Model capabilities/Provider descriptor执行requirements match；current Credential只inspect exact ref/state/provider relation，不存在credential capabilities。current capability drift只指original frozen Model/Provider关系，不指Credential字段；present/invalid不得fallback current resolve。

Giveninternal historical replay，ThenCredential/prepareUse/current catalog/purpose/freeze/dispatch=0；其absent/corrupt/uncertain无fallback。该禁令只适用于historical path。Givenordinary resolve并发读取尚未可见freeze而得到absent，Then仍进入current catalog/purpose→freeze，由existing freeze/idempotency owner决定winner/replay/conflict，不得提前reconciliation。真实present drift=conflict，hostile Port=reconciliation；bundle仍不证明historical resolve成功。04-034已经`ready/done/accepted`（`edc8844b`）；03-038与03-037分别在`1594f77c`与`8c8d02c4`完成并accepted。

## BEH-ITEM-03-059 — Internal network-origin boundary

Givenuntrusted route-profile prepare input，When caller加入origin/path/url/authorization、任意自定义header或extra key，Thenexisting closed parser仍以`MODEL_INPUT_INVALID`拒绝且compile/Host/authority=0。Given合法profile prepare，Thenoutput继续逐字包含accepted `method/authScheme/headerName/headerValue/profileRef`等安全字段与固定`content-type: application/json`，但不泄露origin/path/url/authorization。Givenaccepted OpenAI或Anthropic production Model call已从provider lease取得canonical routeKey，When legacy `start`或prepared `prepare → resume`调用trusted authority prepare，Then两条独立路径的exact target都分别为`{kind:"network",origin:"https://api.openai.com"}`或`{kind:"network",origin:"https://api.anthropic.com"}`。GivenHost-private profile/resolver tests，ThenCTR-050/051 fixture、lookup、Public/Denied/mixed/clear与无getaddrinfo/connect/send/DNS行为完整保持，但不得再以whole-tree source scan禁止CTR-092/093合法internal authority target。

## BEH-ITEM-03-061 — public Model start pre-dispatch 分类

Given 01-109 closed `runtime.model.start`、`prepare`/`prepareAttempt` 已 applied，且 `resolution.resolve` 抛 `RUNTIME_CAPABILITY_UNAVAILABLE` / `HOST_CAPABILITY_MISSING` / `HOST_COMMAND_MISSING`，When 调用 shipped `M2ModelCallSourceV1.start` 且尚未 `markDispatched` applied、尚未 Host execute，Then 恰好一次 `failAttemptPreparation`，返回 `kind=failed` `code=ATTACHMENT_MISSING`，Host execute=0，不得 throw、不得 `settleAttempt`、不得 `RECONCILIATION_REQUIRED`。

Given 同一窗口真实 Resolution 返回 `MODEL_RESOLUTION_DENIED` / `MODEL_RESOLUTION_AMBIGUOUS` / `MODEL_REF_STALE`，When start 结束，Then `kind=failed` 原码透传，execute=0。

Given `markDispatched` 已 applied 或 Host execute 已发出且结果未知，When start 结束，Then 仍 `kind=reconciliation_required`，不得改写成 MISSING/DENIED，不得自动重放。`inspectBinding` / `modelNetworkHost.prepare` 损坏保持现有 reconTerminal。

Given Host/Provider 条件缺失，When 本切片验收，Then smoke 保持 `not_run`；闭集 unavailable 不是 typed Model 成功，也不是 M2 complete。

## BEH-ITEM-03-062 — production replayTerminal ExactRef seam

Given 真实 `OperationApplicationService.replayTerminal` 只接受 `ExactRef<"operation">`，When shipped composition 把 Model `start` 的 `{schemaVersion:1, operationRef}` closed 解包后交给它，且 Attempt 为 prepared/running、Resolution stub 抛 `RUNTIME_CAPABILITY_UNAVAILABLE`、`inspectBinding` 为 missing `MODEL_NETWORK_NOT_FOUND`，Then `kind=failed` `ATTACHMENT_MISSING`，`failAttemptPreparation`=1，Host execute=0，`resolution.resolve`=1。

Given 同一真实服务不解包、直传 wrapper，When start 结束，Then `kind=reconciliation_required` `stage=attempt_prepare`，`resolution.resolve`=0，不得把它当成 03-041 已完成。

Given 解包已发生且 `inspectBinding` 抛 `HOST_RESPONSE_INVALID` 或 `RUNTIME_OPTIONS_INVALID`，When start 结束，Then 仍 `kind=reconciliation_required` `stage=dispatch_prepare`，不得改写成 `ATTACHMENT_MISSING`。

Given 畸形 wrapper（多余键、`schemaVersion≠1`、非 operation ExactRef），When 调用生产 `projectM2ModelReplayTerminalRefV1`，Then `RUNTIME_OPTIONS_INVALID`，ITEM-04 `replayTerminal` 调用=0，不得把 wrapper 交给 ITEM-04。

## BEH-ITEM-03-063 — public Model prepare 未组装 Resolution leftover-pin

Given Function `run` 调用 shipped `M2ModelCallSourceV1.prepare`，且 `prepare`/`prepareAttempt` 已 applied，When `resolution.resolve` 抛 `RUNTIME_CAPABILITY_UNAVAILABLE` / `HOST_CAPABILITY_MISSING` / `HOST_COMMAND_MISSING`，Then 恰好一次 `failAttemptPreparation`，返回 `kind=terminal_without_context` `code=ATTACHMENT_MISSING`，Host execute=0，不得 throw、不得 `settleAttempt`、不得 `RECONCILIATION_REQUIRED`。public `functions.run` 投影 `kind=failed` `ATTACHMENT_MISSING`。

Given 同一窗口真实 Resolution 返回 `MODEL_RESOLUTION_DENIED` / `MODEL_RESOLUTION_AMBIGUOUS` / `MODEL_REF_STALE`，When prepare 结束，Then `terminal_without_context` 原码透传，execute=0。

Given factory 未 capture `inspectRetryableAttemptFailure`，When prepare 开始，Then pair 前 throw `RECONCILIATION_REQUIRED`，`resolution.resolve`=0。不得靠跳过 inspect 顶替 CTR-093 retry。

Given resolve 抛 `HOST_RESPONSE_INVALID` 或其它未分类码，When prepare 结束，Then 仍 `kind=reconciliation_required` `stage=resolution`，不得改写成 MISSING。

Given Host/Provider 条件缺失，When 本切片验收，Then smoke 保持 `not_run`；闭集 unavailable 不是 typed Model 成功，也不是 M2 complete。

## BEH-ITEM-03-064 — public Model catalog/Provider/Resolution leftover-pin

Given shipped `createRuntime` 且 catalog 为空，When `runtime.model.start` purpose=`chat`，Then `kind=failed` `MODEL_RESOLUTION_AMBIGUOUS`，Host execute=0，不得再是 stub `RUNTIME_CAPABILITY_UNAVAILABLE`→`ATTACHMENT_MISSING`。

Given persist 同款 exact `model-1` 缺行，When `runtime.model.prepare` / `start`，Then `MODEL_REF_STALE`，不是 stub `ATTACHMENT_MISSING`。`functions.run` 未 attach PromptBuilder 的码归 BEH-ITEM-05-028。

Given `runtime.model.create` 写入 Model 并 `bindPurpose({purpose:"chat"})`，When 再 `start` purpose=`chat`，Then 不再 `MODEL_RESOLUTION_AMBIGUOUS`；缺 credential 时为 `CREDENTIAL_NOT_FOUND`。

Given `attachProvider({descriptor,adapter})` 成功，Then 返回与 `registry.attach` 相同的 `ProviderAttachmentReceipt`。不得用随后 `start` 是否 `ATTACHMENT_MISSING` 证明 attach。未 attach 时 `prepareUse` 仍 BEH-034 `ATTACHMENT_MISSING`。ModelCall `credential.authorizeUse` 本页保持 stub。

Given Host/Provider 条件缺失，When 本切片验收，Then smoke 保持 `not_run`；组装 catalog 不是 typed Provider 成功，也不是 M2 complete。

## BEH-ITEM-03-065 — JSC thrown Error extra keys leftover-pin

Given freeze 缺行已是 JS `null` 且 catalog list 空页 / get 缺行已是 JS `null`，When WebView JavaScriptCore 在 Admin/ModelAdmin Error 上注入非枚举 `line`/`column`/`sourceURL`，Then purpose=`chat` 为 `MODEL_RESOLUTION_AMBIGUOUS`，exact 缺行为 `MODEL_REF_STALE`，不得再是 `stage=resolution` recon。

Given 同名 `line` 为 enumerable own key，When 解码，Then 仍 `RECONCILIATION_REQUIRED`。未知 extra 键同样 recon。

Given Host/Provider 条件缺失，When 本切片验收，Then smoke 保持 `not_run`；本页不是 M2 complete。

## BEH-ITEM-03-066 — JSC credential inspect extra keys leftover-pin

Given catalog 已 create+bindPurpose 且尚未 createCredential，When WebView JavaScriptCore 在 Admin/Credential Error 上注入非枚举 `line`/`column`/`sourceURL`，Then `prepare` 为 `CREDENTIAL_NOT_FOUND`，不得再是 `stage=resolution` recon。

Given 同名 `line` 为 enumerable own key，When 解码，Then 仍 `RECONCILIATION_REQUIRED`。未知 extra 键同样 recon。

Given Host/Provider 条件缺失，When 本切片验收，Then smoke 保持 `not_run`；本页不是 M2 complete。

## BEH-ITEM-03-067 — start pair-after-prepare missing attach leftover-pin

Given catalog seed 后 `prepare` 已 `ready` 且尚未 `attachProvider`，When `model.start` 且 `prepareUse` 抛带非枚举 `line`/`column`/`sourceURL` 的 `ATTACHMENT_MISSING`，Then `kind=failed` `ATTACHMENT_MISSING`，`settleAttempt=0`，Host execute=0，不得再是 `stage=operation_settle` recon。

Given 同名 `line` 为 enumerable own key，When 解码，Then 不得当成 `ATTACHMENT_MISSING`。

Given Memory Host composition inspectBinding 缺行，When public `start`，Then 仍可 `dispatch_prepare`；本行为不修该外国路径。

Given Host/Provider 条件缺失，When 本切片验收，Then smoke 保持 `not_run`；本页不是 M2 complete。

## BEH-ITEM-03-068 — catalog seed maxOutputTokens leftover-pin

Given public composition catalog seed 的模型 `capabilities.maxOutputTokens>=256`，且 Product Function `budget.maxOutputTokens=256`，When `functions.run` exact 该模型，Then 不得再是 `MODEL_RESOLUTION_FAILED` / `MODEL_CAPABILITY_MISMATCH`。ITEM-05 `maxOutputTokens present → minOutputTokens` 映射保持冻。

Given 空 catalog exact 缺行，When `runtime.model.prepare` / `start`，Then 仍 `MODEL_REF_STALE`。`functions.run` 未 attach PromptBuilder 归 BEH-ITEM-05-028。

Given catalog seed 后尚未 `attachProvider`，When `model.start`，Then 仍 `kind=failed` `ATTACHMENT_MISSING`。Function 走 `prepare`+`resume`，本页不得把 `run` 的下一码写成必然 `ATTACHMENT_MISSING`。

Given Host/Provider 条件缺失，When 本切片验收，Then smoke 保持 `not_run`；本页不是 M2 complete。

## BEH-ITEM-03-069 — public createOpenAIProvider leftover-pin

Given shipped `createRuntime`，When 调用 `runtime.model.createOpenAIProvider()`，Then 返回 frozen object，own enumerable keys 恰好 `{descriptor,adapter}`；`descriptor.providerId="openai"` 且 `implementationFingerprint` 等于 ACT-002 冻值。不得从 package entrypoint 导出该 factory。

Given 将该 pair 交给 `runtime.model.attachProvider`，When attach 成功，Then 返回 `ProviderAttachmentReceipt`。不得用随后 `start`/`run` 是否 `ATTACHMENT_MISSING` 证明 attach。composition 构造时 attach 调用=0。

Given 未调用 `createOpenAIProvider` / `attachProvider`，When `prepareUse`，Then 仍 BEH-034 `ATTACHMENT_MISSING`。missing-lease `prepare` 仍可 `ready`。`credential.authorizeUse` 保持 stub。

Given Host/Provider 条件缺失，When 本切片验收，Then smoke 保持 `not_run`；本页不是 M2 complete。

## BEH-ITEM-03-070 — ModelCall credential.authorizeUse leftover-pin

Given shipped `createRuntime` 已 createCredential 且 `attachProvider` 成功，When `functions.run`，Then 不得再因 ModelCall `credential.authorizeUse` stub `RUNTIME_CAPABILITY_UNAVAILABLE` 得到 `ATTACHMENT_MISSING`。authorizeUse 对 original Credential Admin receiver 调用。

Given 尚未 `attachProvider`，When `prepareUse`，Then 仍 BEH-034 `ATTACHMENT_MISSING`。Given 尚未 createCredential，When resolve，Then 仍 `CREDENTIAL_NOT_FOUND`。

Given Memory Host `start` 且 inspectBinding 缺行，When public `start`，Then 仍可 `dispatch_prepare`；本行为不修该外国路径。compose 用 `functions.run`（resume）关闭本条。

Given Host/Provider 条件缺失，When 本切片验收，Then smoke 保持 `not_run`；本页不是 M2 complete。

## BEH-ITEM-03-071 — pre-dispatch authority failAttemptPreparation leftover-pin

Given shipped `createRuntime` 已 createCredential 且 `attachProvider` 成功，When `authority.prepare` 在 pair 后、`markDispatched` 未 applied、Host execute 未发出时返回 `kind=unavailable`，Then `model.start` 恰好一次 `failAttemptPreparation`，返回 `kind=failed` `NETWORK_ENFORCEMENT_UNAVAILABLE`，`settleAttempt=0`，Host execute=0，不得 `operation_settle` recon。Given `kind=deny` 或 `kind=ask`，Then 同出口 `NETWORK_DENIED`。

Given Memory Host `functions.run`（prepare+resume）走同一 authority 窗口且诚实 unavailable，Then public 投影 `kind=failed` `FUNCTION_NOT_EXECUTABLE`，`issueRefs` 含 `{code:"NETWORK_ENFORCEMENT_UNAVAILABLE", path:"/model"}`，不得 `stage=model_resume`。

Given `authority.prepare` throw、缺行或 `kind=error`，When 同一窗口，Then 保持 `reconciliation_required` `stage=dispatch_prepare`，不得改写成 NETWORK_* failed。Given inspectBinding 损坏，Then 仍 `dispatch_prepare`。Given Memory Host `start` inspectBinding 缺行，Then 仍可 `dispatch_prepare`；本行为不修该外国路径。

Given `markDispatched` applied 后 Host `known_not_dispatched`，Then 仍既有 dispatched `settleFailed`；本行为不改 mark 后出口。

Given Host/Provider 条件缺失，When 本切片验收，Then smoke 保持 `not_run`；本页不是 M2 complete。

## BEH-ITEM-03-072 — M2 authority dispatchFingerprint leftover-pin

Given shipped `createRuntime` 已过 10-012 in-memory fence，When `authority.prepare` 在 fence 七键 `status=active` 之后签发 `dispatchFingerprint`，Then 该 digest 必须是 `computeModelNetworkDispatchFingerprintV1` 的 ok 值，不得再用 execute-tag `executeFenceInputHash`。Given `model.start` 用同一 compute 比较，Then 不得因该比较失败停在 `stage=network_prepare`。

Given fence `issue.inputHash`，Then 仍用既有 execute-tag hash；不得把 dispatch-v1 fingerprint 冒充 fence Domain inputHash。Given Memory Host `bindPrepared` throw，Then 仍 051 `kind=error` recon；本行为不修该外国路径。Host execute 成功不得当本页证据。不把 M2 标 complete。

## BEH-ITEM-03-073 — M2 model-network prepare leftover-pin

Given shipped `createRuntime` 已过 03-052 dispatch-v1 fingerprint，When `model.start` 调 `modelNetworkHost.prepare`，Then in-memory Port 交出九键 `status=prepared`，不得因 prepare throw/缺行停在 `stage=network_prepare`。Given `execute`，Then 仍 throw；本页不是 Host execute。Given persist，Then 下一码必须是可区分 stage（`dispatch_mark` 或 `network_execute`），不得再用与 012/052 相同的 `network_prepare` receipt 当本页完成证明。Host execute 成功不得当本页证据。不把 M2 标 complete。

## BEH-ITEM-03-074 — M2 in-memory bindPrepared leftover-pin

Given shipped `createRuntime` 已过 03-053 in-memory prepare，When `authority.prepare` 调 `dispatchAuthority.bindPrepared`，Then in-memory Port 交出十三键 `kind=binding` `phase=bound`，不得 throw 成 051 `kind=error`。Given `createRuntime({})`，Then 仍 `RUNTIME_OPTIONS_INVALID`。Given Host `execute`，Then 仍 throw；本页不是 live send。不把 M2 标 complete。

## BEH-ITEM-03-060 — Model private-root strict 与 cancellation reason

Given真实`m2-runtime.ts`作为TypeScript program root且启用CTR-096 strict profile，When检查syntactic与semantic diagnostics，Then`packages/sdk/src/model/**` exact为0；其他owner的diagnostics仍可见，不固定数量、不借过滤宣称full graph通过。Given factory已经closed capture全部required dependency，Thensource methods与return之后的nested helpers只使用一次捕获的原receiver/method；修复前后getter/capture/call次数与顺序相同。

Giveninitial `prepareAttempt` fact缺失canonical Attempt ref，Then在`replayTerminal`、Resolution、Schema、Credential、authority与network之前返回existing reconciliation，后续calls=0。Givenforeign schema owner返回missing/wrong-kind/wrong-id/wrong-revision `outputContract`或invalid digest，Thenowner resolve恰1次、resolver稳定返回`M2_SCHEMA_OWNER_RELATION_MISMATCH`、source投影`reconciliation_required/input`，Provider/Credential/authority/network/settle=0。Givenmalformed Provider lease/adapter，Thenlegacy `start` normal window返回resolved `failed {code:"MODEL_INPUT_INVALID"}`、settle invocation=1/mutation=1且最后发生；known loss-before-commit或commit-before-response只以same frozen command invocation≤2且durable mutation=1；两次均失败返回`reconciliation_required/operation_settle`且不第三次调用。prepared `resume`保持`reconciliation_required/input`且settle=0；Provider adapter invocation与Credential/authority/network=0。

GivenProvider artifact terminal=`cancelled`，Whenreason依次为`caller/connect_timeout/idle_timeout/total_timeout`，Thenlegacy `start`与prepared `prepare → resume`两条独立路径分别投影`MODEL_CANCELLED/MODEL_TIMEOUT/MODEL_TIMEOUT/MODEL_TIMEOUT`。legacy每行继续CTR-092 settlement-intent；prepared每行写CTR-093 non-null proof。Operation reason、public terminal code与receipt digest逐字段一致；settle仍最后发生且次数不变，Provider finalize、ResultResource、Usage和authority completion不因映射新增调用。

Givenlegacy completed/failed/cancelled/authority-bound terminal已durable，When`start` early replay，ThenCTR-092行为逐字不变，从final facts确定性重建same public terminal/digest且mutation/I/O=0；本行为不新增prepared authority-bound分支。Givenprepared completed/failed/`MODEL_CANCELLED`/`MODEL_TIMEOUT`由真实`prepare → resume`写入actual Operation owner，Thenproof的resolution binding只取continuation captured `payload.receipt`。Whenowner reopen且fresh source以same prepared input再次`prepare`，Then先实际replay Operation terminal、再由`resolution.replayByKey`恢复non-null binding，重算same CTR-093 proof并返回byte-identical context/terminal/public digest；normal settle invocation=1，known response-loss以same frozen command invocation≤2且durable mutation=1，replay时Operation mutation、Provider/Credential/authority/network=0，不得用hand-authored terminal DTO代替。Givenprepared command/caller fingerprint、resolution binding或terminal facts任一漂移，Thenproof mismatch只reconciliation，不得fallback CTR-092或接受修正前错误行。Given任何foreign outcome在副作用后uncertain，Then保持原stage进入reconciliation且不自动重放。本Behavior不证明真实Provider/Host、package closure、tarball或M2 milestone。2026-08-31本行为已由focused `103/103`、ITEM-03 `73 files / 1109 tests`与fresh A级implementation review `ACCEPT 0/0/0`验收，Model diagnostics `22→0`。
