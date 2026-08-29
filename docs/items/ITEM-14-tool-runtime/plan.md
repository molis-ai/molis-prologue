# ITEM-14 Tool Runtime Plan

## 1. Outcome 与边界

实现一个Tool registry/catalog/broker/scheduler，使builtin、App、MCP与domain Tool共用schema、ITEM-12 Policy、ITEM-10 Effect Ledger、ITEM-04 Resource/Event。X-01使用canonical Effect class；X-03冻结ITEM-14为`packages/sdk/src/tool/adapters/builtin/**`唯一owner；X-05生产依赖顺序ITEM-10→ITEM-14。Persistent manifest与executable attachment严格分离。

覆盖 `T-01～T-04/T-06～T-10/T-12～T-15/T-17/T-18/T-21`、`A-24`；同时拥有 T-05/T-11/T-16 的 **builtin adapter**，Host ports 由 ITEM-13 拥有。`web-search` 是独立、默认关闭的 P1 Provider adapter，不复用 `web-fetch` 的 URL 输入合同，也不把 fetch 当 search fallback。MCP transport/Artifact service 不在本 Item；其他域的系统 Tool 仅在本 Item 拥有薄 adapter，业务状态仍归 primary Item。

Nexus capability disposition：`NXC-006 effect-ledger-tool-prepare-confirm = reshape`；保留 exact Tool/Effect/confirm/reconcile 调用链，排除 Nexus Tool Card/catalog UI、Shell composition 与产品 DTO。

ACT-001 是 M3 第一刀，只交付无 I/O 的 manifest/attachment identity decode。ITEM-10/12/13 production 仍是 003+ / 005+ 的前置，不是 001 的 runtime pin。

## 2. Frozen prerequisites

| 前置 | Version | 使用 |
|---|---:|---|
| CTR-ITEM-02-001 / CTR-ITEM-05-002 | 1 | ACT-001：`sha256Digest`、`encodeCanonicalJsonValueV1`、`validateCompiledJsonSchemaOutputV1` |
| CTR-ITEM-06-001～006 | 1 | ACT-001 只对照 ExactRef id / attachment key grammar；registry/attach 从 ACT-002 才调用 |
| CTR-ITEM-12-001 字面闭集 | 1 | ACT-001 本地 membership `EffectClass` / `CapabilityDescriptor`；禁止 `tool/domain` import `policy/domain` |
| CTR-ITEM-04-002/004/005 | 1 | Operation/Resource/canonical event journal（ACT-003+） |
| CTR-ITEM-10-004/005/007 | 1 | single Effect pipeline/fence/reconcile/events（ACT-003+） |
| CTR-ITEM-12-001～005 | 1 | policy/effect class/Host assert（ACT-003+ evaluator，不是 001 source） |
| CTR-ITEM-13-003～008/011 | 1 | file/command/script ports、checkpoint/queue、builtin ownership（ACT-005+） |
| X-01/X-03/X-05/X-08 | resolved_design | canonical classes、builtin唯一owner、10→14、file checkpoint required |

## 3. 原子 Actions

| Action | 精确输入 | 唯一输出 / 完成条件 | 前置 CTR | BEH |
|---|---|---|---|---|
| ACT-ITEM-14-001 | public-shaped Tool manifest / attachment descriptor | persistent `CanonicalToolManifestV1` 与 ephemeral attachment identity decode/match；无 registry/broker/execute | CTR-ITEM-05-002；CTR-ITEM-12-001 字面闭集 | BEH-ITEM-14-002 的 schema-invalid / missing-mismatch；BEH-ITEM-14-007 的无 callback |
| ACT-ITEM-14-002 | manifest、attachment fingerprint、Admin CAS | registry + attachment service + catalog snapshot；restart缺attachment explicit unavailable | CTR-ITEM-06-001～CTR-ITEM-06-006 | BEH-ITEM-14-002、BEH-ITEM-14-004、BEH-ITEM-14-007 |
| ACT-ITEM-14-003 | exact Tool call、Hook-transformed input、Policy、Effect pipeline、attachment | single broker prepare/execute/observation；all source统一 | CTR-ITEM-10-004；CTR-ITEM-10-005；CTR-ITEM-12-002 | BEH-ITEM-14-001～BEH-ITEM-14-005、BEH-ITEM-14-007、BEH-ITEM-14-008 |
| ACT-ITEM-14-004 | prepared calls + internal resource lock keys/logical index | parallel scheduler；conflict serialize、transcript stable order | CTR-ITEM-04-005；CTR-ITEM-13-008 | BEH-ITEM-14-002、BEH-ITEM-14-003、BEH-ITEM-14-006 |
| ACT-ITEM-14-005 | URL、web content Host port、Policy/limits | inert web-fetch adapter + SSRF/redirect/MIME/size security | CTR-ITEM-12-005；CTR-ITEM-04-002 | BEH-ITEM-14-001～BEH-ITEM-14-005、BEH-ITEM-14-007、BEH-ITEM-14-009 |
| ACT-ITEM-14-006 | ITEM-13 file/command/script ports | read/write/edit/search/command/script builtin adapters；file commits checkpoint required | CTR-ITEM-13-003～CTR-ITEM-13-008 | BEH-ITEM-14-001～BEH-ITEM-14-009 |
| ACT-ITEM-14-007 | ITEM-10 canonical `Pending`、ResultResource | P0 ask-user builtin + large-output projector | CTR-ITEM-10-001；CTR-ITEM-10-002；CTR-ITEM-04-002 | BEH-ITEM-14-001、BEH-ITEM-14-007、BEH-ITEM-14-010 |
| ACT-ITEM-14-008 | P1 catalog/web-search/multimodal/parent-summary inputs | tool-search + isolated experimental ports/types；P0无依赖 | CTR-ITEM-04-002；CTR-ITEM-12-002 | BEH-ITEM-14-002、BEH-ITEM-14-003、BEH-ITEM-14-007 |
| ACT-ITEM-14-009 | FX-ITEM-14-001～FX-ITEM-14-005、production domain/services | P0 写 `packages/sdk/src/testing/mock-tool-runtime.ts`、`packages/sdk/test/item-14/p0/tool-contract.test.ts`、`mock-parity.test.ts`、`examples/finite-ai-workflow/custom-tool.ts`；P1 写 `packages/sdk/test/item-14/p1/experimental-surface.test.ts`、`experimental-parity.test.ts`；禁止目录 glob | CTR-ITEM-14-001～CTR-ITEM-14-012 | BEH-ITEM-14-001～BEH-ITEM-14-010 |
| ACT-ITEM-14-010 | exact web-search provider/config、CTR-ITEM-03-002 opaque credential、ITEM-12 network Policy/Host enforcement、FX-ITEM-14-006 | 独立 `web-search` builtin + provider service/conformance；bounded result/provenance，正文只进 ResultResource，unavailable/no-fallback fail closed | CTR-ITEM-03-002；CTR-ITEM-04-002/005；CTR-ITEM-10-004/005；CTR-ITEM-12-001/002/005；CTR-ITEM-14-003/008/013 | BEH-ITEM-14-001～BEH-ITEM-14-005、BEH-ITEM-14-007、BEH-ITEM-14-011 |
| ACT-ITEM-14-011 | T-21 exact id set、ITEM-08/09/10/17/20/29/31 primary Contracts、system-tooling atom | 写 `packages/sdk/src/tool/adapters/system/system-tool-manifests.ts`、`system-tool-adapters.ts`、`model-output-projector.ts` 与 `packages/sdk/test/item-14/system-tool-adapters.test.ts`；22 个 P0 system Tool 仅为 primary application owner 的薄适配；无第二业务 state/repository；禁止目录 glob | CTR-ITEM-08-007；CTR-ITEM-09-001/003/005；CTR-ITEM-10-001；CTR-ITEM-17-015～017；CTR-ITEM-20-011；CTR-ITEM-29-013；CTR-ITEM-31-001～006 | BEH-ITEM-14-012、BEH-ITEM-14-013 |

## 4. 唯一 future file owner

| Action | write allowlist |
|---|---|
| 001 | `packages/sdk/src/tool/domain/tool-manifest.ts`、`tool-attachment.ts`、`packages/sdk/test/fixtures/item-14/manifest-attachment.v1.json`、`packages/sdk/test/item-14/p0/manifest-attachment.test.ts` |
| 002 | `packages/sdk/src/tool/admin-registration.ts`、`packages/sdk/src/tool/ports/tool-admin.ts`、`packages/sdk/src/tool/application/tool-registry.ts`、`tool-attachment-service.ts`、`tool-catalog.ts`、`packages/sdk/test/fixtures/item-14/tool-registry-catalog.v1.json`、`packages/sdk/test/item-14/p0/tool-registry-catalog.test.ts` |
| 003 | `packages/sdk/src/tool/domain/tool-call.ts`、`observation.ts`、`packages/sdk/src/tool/application/tool-broker.ts`、`packages/sdk/src/public/tool/types.ts`、`packages/sdk/src/public/tool/index.ts` |
| 004 | `packages/sdk/src/tool/application/tool-scheduler.ts`、`resource-locks.ts` |
| 005 | `packages/sdk/src/tool/ports/web-content-port.ts`、`packages/sdk/src/tool/adapters/builtin/web-fetch.ts` |
| 006 | `packages/sdk/src/tool/adapters/builtin/read-file.ts`、`write-file.ts`、`edit-file.ts`、`search-files.ts`、`run-command.ts`、`script.ts` |
| 007 | `packages/sdk/src/tool/adapters/builtin/ask-user.ts`、`packages/sdk/src/tool/application/output-projector.ts` |
| 008 | `packages/sdk/src/tool/adapters/builtin/tool-search.ts`、`packages/sdk/src/tool/ports/web-search-port.ts`、`multimodal-output-port.ts`、`packages/sdk/src/tool/application/parent-summary-projector.ts` |
| 009 | `packages/sdk/src/testing/mock-tool-runtime.ts`、`packages/sdk/test/item-14/**`、`examples/finite-ai-workflow/custom-tool.ts` |
| 010 | `packages/sdk/src/tool/application/web-search-service.ts`、`packages/sdk/src/tool/adapters/builtin/web-search.ts`、`packages/sdk/test/item-14/web-search-provider.test.ts`、`packages/sdk/test/fixtures/item-14/web-search-provider.v1.json` |
| 011 | `packages/sdk/src/tool/adapters/system/**`、`packages/sdk/src/tool/application/model-output-projector.ts`、`packages/sdk/test/item-14/system-tool-closed-set.test.ts`、`packages/sdk/test/fixtures/item-14/system-tools.v1.json` |

ACT-001 独占上表四路径；后继不得改它们的 decode 语义。ACT-002 独占其七路径；Application 不得 import `tool/admin-registration.ts`。`packages/sdk/src/public/tool/**` 因 architecture `public → domain` 非法，推迟到 ACT-003 与 application 一并接线；001 的 public-shaped types 就住在 domain 文件。整个`packages/sdk/src/tool/adapters/builtin/**`禁止其他Item写入。反向deny：ITEM-10 ledger、ITEM-12 evaluator、ITEM-13 ports/Host/Rust、ITEM-21 transport、ITEM-23 repository、shared composition/barrels、共享文档、未登记vendor。Action 008不得写P0 files。ACT-001 禁止发明 Host command。ACT-002 禁止发明第二 Admin kind、execute 或 hex/FRAME oracle。

## 5. Fixtures

| ID | Path | 验收测试 |
|---|---|---|
| FX-ITEM-14-001 | `packages/sdk/test/fixtures/item-14/manifest-attachment.v1.json` | persistent snapshot无callback；matching/missing/stale attachment exact results |
| FX-ITEM-14-002 | `packages/sdk/test/fixtures/item-14/effect-sources.v1.json` | builtin/App/MCP/domain同Effect/Policy/fence/receipt transitions与executor counters |
| FX-ITEM-14-003 | `packages/sdk/test/fixtures/item-14/scheduler.v1.json` | logical index、read parallel、same resource serial、sibling failure policy order |
| FX-ITEM-14-004 | `packages/sdk/test/fixtures/item-14/web-security.v1.json` | URL/DNS/redirect/private/credential/MIME/bomb exact deny/truncate/resource oracle |
| FX-ITEM-14-005 | `packages/sdk/test/fixtures/item-14/builtin-matrix.v1.json` | read/write/edit/search/command/script/ask/search exact port calls；checkpoint/script no-eval gates |
| FX-ITEM-14-006 | `packages/sdk/test/fixtures/item-14/web-search-provider.v1.json` | exact provider/config/fingerprint、bounded ranking/provenance、Host network deny/redirect、credential/cookie canary、oversize body resource、cancel/unknown/unavailable/no-fallback oracle |
| FX-ITEM-14-007 | `packages/sdk/test/fixtures/item-14/system-tools.v1.json` | 22 exact ids、primary delegate、effect/Pending path、module unavailable、bounded inline/resource output、no duplicate state owner |
| FX-ITEM-14-008 | `packages/sdk/test/fixtures/item-14/tool-registry-catalog.v1.json` | register/get/list/unregister、restart missing→unavailable、idempotency/CAS、catalog 无 callback；expected 无 hex |
| FX-ITEM-14-009 | `packages/sdk/test/fixtures/item-14/builtin-read.v1.json` | 006-A `read-file` / `search-files` 与 scripted FileReadPort 的 call count / `TOOL_INPUT_INVALID` / `FILE_POLICY_DENIED`；expected 无 hex |
| FX-ITEM-14-016 | `packages/sdk/test/fixtures/item-14/tool-wave.v1.json` | 004 leftover：第一波只读 invoke；write/command unavailable；B 只本波；C 按 logicalIndex；不得占用 FX-003 |
| FX-ITEM-14-017 | `packages/sdk/test/fixtures/item-14/builtin-write.v1.json` | 006 leftover write-file 已 done：write-file prepare→commit；CHECKPOINT_REQUIRED 原样；edit/command invoke=0；不得占用 FX-003/005 |
| FX-ITEM-14-022 | `packages/sdk/test/fixtures/item-14/builtin-run-command.v1.json` | 006 leftover remaining 已 done：run-command duck-type CommandPort.execute；extra shell execute=0；COMMAND_DENIED 原样；不得占用 FX-001/003/004/005 |
| FX-ITEM-14-018 | `packages/sdk/test/fixtures/item-14/builtin-ask-user.v1.json` | 007 leftover 已 done：AskUser persistOpenPending 一次；effect_approval persist=0；不得占用 FX-003/005 |
| FX-ITEM-14-019 | `packages/sdk/test/fixtures/item-14/builtin-web-fetch.v1.json` | 005 leftover 已 done：web-fetch duck-type fetch；http/userinfo fetch=0；不得占用 FX-003/004/005 |
| FX-ITEM-14-020 | `packages/sdk/test/fixtures/item-14/mock-tool-runtime.v1.json` | 009 leftover 五 factory 已 done：bindMockToolRuntimeV1 调 shipped 五个 factory；不得占用 FX-001/003/004/005 |
| FX-ITEM-14-023 | `packages/sdk/test/fixtures/item-14/mock-tool-runtime-run-command.v1.json` | 009 leftover remaining 已 done：bind 再调 createRunCommandBuiltin；缺 commands / extra shell bind 失败；不得占用 FX-001/003/004/005 |
| FX-ITEM-14-021 | `packages/sdk/test/fixtures/item-14/frozen-model-tool-bundle.v1.json` | 002 leftover：FrozenModelToolBundleV1 metadata-only freeze；fingerprint stale；extra origin freeze=0；不得占用 FX-001/003/004/005 |

Hand-authored/generated，web transcript不含live credentials；license `generated/CC0`，schema `item-14-fixture/1`。ACT-001 只写 FX-ITEM-14-001。ACT-002 只写 FX-ITEM-14-008。

## 6. Exact validation

`cwd=/Users/yijunwang/code/prologue`，expected exit `[0]`。

| ID | argv | Timeout | Proves | Evidence |
|---|---|---:|---|---|
| VAL-ITEM-14-001 | `pnpm --filter @prologue/sdk test -- item-14` | 240s | CTR-ITEM-14-001～CTR-ITEM-14-014；BEH-ITEM-14-001～BEH-ITEM-14-013 | Git/CI test result |
| VAL-ITEM-14-002 | `pnpm --filter @prologue/sdk test:contract -- tool-runtime` | 180s | source/Mock/builtin port parity | Git/CI test result |
| VAL-ITEM-14-003 | `pnpm --filter @prologue/sdk test:security -- web-tool` | 180s | web hostile corpus/call counts | Git/CI test result |
| VAL-ITEM-14-004 | `pnpm --filter @prologue/sdk api-report` | 120s | Tool public API v1、P1 isolation | Git/CI test result |
| VAL-ITEM-14-005 | `pnpm --filter @prologue/sdk test -- item-14 web-search-provider` | 240s | CTR-ITEM-14-013；BEH-ITEM-14-011；exact provider/config、network Policy、bounded provenance/resource、redaction、cancel/reconcile/no-fallback | Git/CI test result |

ACT-001 不跑上表全量门；只跑 WO-ITEM-14-001 §7 五条 focused argv。

## 7. Failure / rollback / handoff

- Manifest/registry/broker/scheduler Action失败不发布API/snapshot；code+fixture+tests同提交失败`revert_patch`。
- Attachment仅内存，不进入durable rollback；restart后未重挂明确`TOOL_IMPLEMENTATION_UNAVAILABLE`，不能silent latest/fallback。
- Fence前cancel不执行；fence后unknown不可rollback，交ITEM-10 reconcile。Tool output schema失败若Effect已执行，receipt记录effect truth但Tool outcome failed，禁止声称副作用未发生。
- File builtin checkpoint/Host失败dispatch=0；command/script unknown不可自动retry。Web fetch已发网络请求不可撤销，但无valid response不产成功resource。
- 需新Effect class、第二approval/receipt、persistent callback、builtin移交、catalog execute、Script eval/shell、P1进入P0依赖时`contract_review`。
- Handoff：Action diff、5 validation receipts、6 fixture digests、per-source Effect counters、scheduler trace、web fetch/search security reports、API Report、ITEM-08/15/17/20/21/23 consumer symbols；未决项为空。ACT-001 handoff 只交四文件 scoped diff 与 §7 五条命令。

## 8. 退出门

Manifest/attachment 分离；全部 source 共用 broker/Effect；22 个 P0 system Tool id 精确且只有薄 adapter，业务状态回到 primary Item；AskUser 只创建单一 Pending；所有模型可见输出共用有界 projector；ToolSearch 只读 catalog；same mutation resource 串行；web fetch inert/no credential/private；web search exact provider/config、默认关闭、结果有界且不 fallback 到 fetch/其他 provider；file checkpoint required；Script adapter 只调用 ITEM-13 bounded port；Mock 不冒充 Host/network。

## ACT-ITEM-14-013 — M3 Tool broker source

| Action | 输出 | 前置 / 后继 |
|---|---|---|
| `ACT-ITEM-14-013` | `CTR-ITEM-14-033` M3 tool-call prepare source | 10-010 + 13-012 + 16-013 + 20-011 accepted → `ready/done/accepted`（Contract `ACCEPT 0/0/6`，implementation `ACCEPT 0/0/1`）→ 08-016 / 01-027 |

ITEM-14保留 M3 tool-call prepare handle 的唯一owner。本页不执行 Tool、不建第二 Effect 状态机。builtin 业务状态仍归 Root/Effect/Skill。
