# ITEM-05 Contract Product Function Plan

规格版本：`1.0.0-rc.1`。本文是冻结实现规格，不是 Work Order。

## 目标与 owner 边界

交付版本化 App Contract 与非开放 Agent 的 typed Product Function：App 提供 schema、PromptBuilder attachment 和可执行 validator attachment；Runtime 冻结 exact refs，准备 Operation，调用 Model Call，验证结果并通过 ITEM-04 commit/replay。

- ITEM-05 唯一拥有 Contract、ProductFunction definition、attachment binding 和 finite-function orchestration。
- ITEM-03 唯一拥有 Model Call/Resolution/Usage；ITEM-04 唯一拥有 Session/Operation/Attempt/Event/ResultResource；ITEM-06 提供 shared Admin primitive。
- ProductFunction 不执行 Tool/MCP/任意外部 effect，不进入 Agent loop，不序列化 callback。
- ITEM-27 可由 App 在 Function 前后读写 typed AppData/view profile，并结合 ITEM-04 Session snapshot/readonly replay/recovery status 构建 NX-DLG-005 draft、NX-DLG-006 split view 与 status bar；这些 UI object 不是 ProductFunction command/definition。Function definition 不携带产品 repository/entity。ITEM-30 拥有 Adeptify compat/cutover；四消费者只提供 fixture shape 与 behavior oracle。

P0 覆盖 `F-01～F-03`；P1 独立覆盖 `F-04` 与 explicit fallback retry extension。P0 replay/retry/command/public facade 不消费 CTR-ITEM-03-008，也不携带 fallback 字段。

## 精确 prerequisites 与消费者

- package/testing：CTR-ITEM-01-001、CTR-ITEM-01-002、CTR-ITEM-01-003、CTR-ITEM-01-005。
- model：CTR-ITEM-03-003、CTR-ITEM-03-004、CTR-ITEM-03-005、CTR-ITEM-03-008、CTR-ITEM-03-009；BEH-ITEM-03-001、BEH-ITEM-03-002、BEH-ITEM-03-003、BEH-ITEM-03-004、BEH-ITEM-03-005、BEH-ITEM-03-006、BEH-ITEM-03-007、BEH-ITEM-03-009、BEH-ITEM-03-010、BEH-ITEM-03-011、BEH-ITEM-03-012、BEH-ITEM-03-017、BEH-ITEM-03-018。
- durable execution：CTR-ITEM-04-001、CTR-ITEM-04-002、CTR-ITEM-04-003、CTR-ITEM-04-004、CTR-ITEM-04-005、CTR-ITEM-04-006、CTR-ITEM-04-007、CTR-ITEM-04-008；BEH-ITEM-04-001、BEH-ITEM-04-002、BEH-ITEM-04-003、BEH-ITEM-04-004、BEH-ITEM-04-005、BEH-ITEM-04-006、BEH-ITEM-04-007、BEH-ITEM-04-008、BEH-ITEM-04-009、BEH-ITEM-04-010、BEH-ITEM-04-011、BEH-ITEM-04-012、BEH-ITEM-04-013、BEH-ITEM-04-018。
- Admin/attachments：CTR-ITEM-06-001、CTR-ITEM-06-002、CTR-ITEM-06-003、CTR-ITEM-06-004、CTR-ITEM-06-005、CTR-ITEM-06-006、CTR-ITEM-06-007；BEH-ITEM-06-001、BEH-ITEM-06-002、BEH-ITEM-06-003、BEH-ITEM-06-004、BEH-ITEM-06-005、BEH-ITEM-06-006、BEH-ITEM-06-007、BEH-ITEM-06-008、BEH-ITEM-06-009、BEH-ITEM-06-010、BEH-ITEM-06-011、BEH-ITEM-06-012。
- ITEM-07/08 可把 ProductFunction 当 bounded capability；ITEM-27 app service 可编排 Function 与 AppData；ITEM-30 为 Elsewhere/Pocket Museum/Collision/Flyleaf 建迁移 adapter，但不得把产品 schema 写入 ITEM-05 source。

Pin rule：上游 ID 只从 `docs/items/ITEM-01-repository-governance/`、`ITEM-03-model-credential-usage/`、`ITEM-04-session-operation-resource/`、`ITEM-06-admin-registry/` 的 exact `contract.md` / `behavior.md` 解析；本 Item ID 只从 `ITEM-05-contract-product-function/` 解析。每个 Action 写文件前必须在 evidence 记录逐 ID source path、声明版本与 SHA-256；缺 ID、版本/digest 漂移或相近替代 ID 一律 `precondition_failed`、零写入。

## 原子 Actions

路径相对 `/Users/yijunwang/code/prologue`。每项只有一个主要行为变化和唯一文件 owner。

| Action | 精确 prerequisite | Input | 单一 outcome / output（owner） | Deny scope |
|---|---|---|---|---|
| ACT-ITEM-05-001 | CTR-ITEM-06-001、CTR-ITEM-06-002、CTR-ITEM-06-003、CTR-ITEM-06-004；CTR-ITEM-05-001；BEH-ITEM-05-002、BEH-ITEM-05-007 | JSON Schema dialect + limits | 写 `packages/sdk/src/function/domain/contract.ts`、`packages/sdk/test/item-05/contract-schema.test.ts`；owner ITEM-05 | 不支持 arbitrary executable schema；不放产品 generated types |
| ACT-ITEM-05-002 | ACT-ITEM-05-001；CTR-ITEM-05-001；BEH-ITEM-05-002、BEH-ITEM-05-003 | `FX-ITEM-05-001、FX-ITEM-05-002` schemas/values | 写 `packages/sdk/src/function/domain/schema-validation.ts`、`packages/sdk/test/item-05/schema-validation.test.ts`；owner ITEM-05 | validation issue 无正文；无 network/I/O |
| ACT-ITEM-05-003 | CTR-ITEM-06-006；CTR-ITEM-05-002；BEH-ITEM-05-002、BEH-ITEM-05-009 | exact Contract ref + validator descriptor/callback | 写 `packages/sdk/src/function/ports/validator-registry.ts`、`packages/sdk/src/function/application/validator-attachments.ts`、`packages/sdk/test/item-05/validator-attachment.test.ts`；owner ITEM-05 | callback 不持久化；mismatch 不自动替换 |
| ACT-ITEM-05-004 | ACT-ITEM-05-001、ACT-ITEM-05-002、ACT-ITEM-05-003；CTR-ITEM-06-001、CTR-ITEM-06-002、CTR-ITEM-06-003、CTR-ITEM-06-004；CTR-ITEM-05-001；BEH-ITEM-05-007 | typed definition + CAS/key | 写 `packages/sdk/src/function/application/contract-admin.ts`、`packages/sdk/src/function/ports/contract-repository.ts`、`packages/sdk/test/item-05/contract-admin.test.ts`；owner ITEM-05 | 不写 generic Admin store；无 silent latest |
| ACT-ITEM-05-005 | CTR-ITEM-06-006；CTR-ITEM-05-003；BEH-ITEM-05-002、BEH-ITEM-05-004、BEH-ITEM-05-009 | exact Function ref + builder descriptor/callback | 写 `packages/sdk/src/function/ports/prompt-builder-registry.ts`、`packages/sdk/src/function/application/prompt-builder-attachments.ts`、`packages/sdk/test/item-05/prompt-builder.test.ts`；owner ITEM-05 | builder 无 Runtime/Host/raw provider access；callback 不持久化 |
| ACT-ITEM-05-006 | ACT-ITEM-05-001、ACT-ITEM-05-004、ACT-ITEM-05-005；CTR-ITEM-03-003；CTR-ITEM-06-001、CTR-ITEM-06-002、CTR-ITEM-06-003、CTR-ITEM-06-004、CTR-ITEM-06-005；CTR-ITEM-05-004；BEH-ITEM-05-007 | exact input/output contracts、model policy、attachment ref、limits | 写 `packages/sdk/src/function/domain/product-function.ts`、`packages/sdk/src/function/application/function-admin.ts`、`packages/sdk/src/function/ports/function-repository.ts`、`packages/sdk/test/item-05/function-admin.test.ts`；owner ITEM-05 | no Tool/MCP/loop/effect；无 App repo/entity |
| ACT-ITEM-05-007 | ACT-ITEM-05-002、ACT-ITEM-05-003、ACT-ITEM-05-004、ACT-ITEM-05-005、ACT-ITEM-05-006；CTR-ITEM-04-002；CTR-ITEM-05-005；BEH-ITEM-05-002、BEH-ITEM-05-005 | exact Function ref + typed input + Session ref + key | 写 `packages/sdk/src/function/application/prepare-function.ts`、`packages/sdk/test/item-05/prepare-function.test.ts`；owner ITEM-05 | prepare 零 Provider dispatch；不自行创建 Operation repository |
| ACT-ITEM-05-008 | ACT-ITEM-05-007；CTR-ITEM-03-004；CTR-ITEM-04-002、CTR-ITEM-04-003、CTR-ITEM-04-004、CTR-ITEM-04-005；CTR-ITEM-05-005；BEH-ITEM-05-001、BEH-ITEM-05-003、BEH-ITEM-05-004、BEH-ITEM-05-006 | prepared receipt + run key | 写 `packages/sdk/src/function/application/run-function.ts`、`packages/sdk/test/item-05/run-function.test.ts`；owner ITEM-05 | 只调用 ITEM-03 ModelCall/ITEM-04 ports；无 raw Provider/Host；不自动 retry |
| ACT-ITEM-05-009 | ACT-ITEM-05-002、ACT-ITEM-05-003、ACT-ITEM-05-008；CTR-ITEM-05-002、CTR-ITEM-05-005；BEH-ITEM-05-003、BEH-ITEM-05-009 | schema-valid output + original typed input + safe context | 写 `packages/sdk/src/function/domain/result-validation.ts`、`packages/sdk/test/item-05/result-validation.test.ts`；owner ITEM-05 | invalid output 不进 typed result；throw/body 不进 event/error |
| ACT-ITEM-05-010 | P0；ACT-ITEM-05-008、ACT-ITEM-05-009；CTR-ITEM-04-007、CTR-ITEM-04-008；CTR-ITEM-05-006；BEH-ITEM-05-005、BEH-ITEM-05-006、BEH-ITEM-05-008 | terminal/reconcile Operation + new key + P0 allowed overrides | 写 `packages/sdk/src/function/application/replay-retry-function.ts`、`packages/sdk/test/item-05/replay-retry.test.ts`；owner ITEM-05 | terminal replay 零 Provider；retry 不 reopen旧 Operation；unknown 不自动重发；P0 schema无fallback字段且不消费CTR-ITEM-03-008 |
| ACT-ITEM-05-011 | ACT-ITEM-05-003、ACT-ITEM-05-005、ACT-ITEM-05-007、ACT-ITEM-05-008、ACT-ITEM-05-009、ACT-ITEM-05-010；CTR-ITEM-05-007；BEH-ITEM-05-010 | virtual clock/scripted Provider/builder/validator | 写 `packages/sdk/src/testing/product-function-harness.ts`、`packages/sdk/test/item-05/harness-parity.test.ts`；owner ITEM-05 | harness 不声称 network/Host durability；fixture callback 无产品逻辑 |
| ACT-ITEM-05-012 | ACT-ITEM-05-007、ACT-ITEM-05-008、ACT-ITEM-05-010；CTR-ITEM-05-005、CTR-ITEM-05-006、CTR-ITEM-05-008；BEH-ITEM-05-005、BEH-ITEM-05-008、BEH-ITEM-05-012 | closed typed command union + direct service ports | 写 `packages/sdk/src/function/application/product-function-commands.ts`、`packages/sdk/test/item-05/product-function-commands.test.ts`；owner ITEM-05 | 不复制 Agent TaskCommand/Nexus DTO；不建第二 writer；unknown action/version pre-dispatch deny |
| ACT-ITEM-05-013 | P0；ACT-ITEM-05-004、ACT-ITEM-05-006、ACT-ITEM-05-007、ACT-ITEM-05-008、ACT-ITEM-05-009、ACT-ITEM-05-010、ACT-ITEM-05-011、ACT-ITEM-05-012；CTR-ITEM-01-001、CTR-ITEM-01-005；CTR-ITEM-05-001、CTR-ITEM-05-002、CTR-ITEM-05-003、CTR-ITEM-05-004、CTR-ITEM-05-005、CTR-ITEM-05-006、CTR-ITEM-05-007、CTR-ITEM-05-008；BEH-ITEM-05-011、BEH-ITEM-05-012 | frozen P0 facade | 写 `packages/sdk/src/function/public.ts`、`packages/sdk/src/testing/item-05.ts`、`examples/minimal-model/src/product-function.ts`、`packages/sdk/test/item-05/public-contract.test.ts`；owner ITEM-05 | 不export fallback extension/F-04 claim；无 Adeptify/consumer/Nexus product entity |
| ACT-ITEM-05-014 | P1；ACT-ITEM-05-010、ACT-ITEM-05-012；CTR-ITEM-03-008；CTR-ITEM-05-009；BEH-ITEM-03-017、BEH-ITEM-05-008、BEH-ITEM-05-013 | exact fallback confirmation + terminal Function Operation + new key | 写 `packages/sdk/src/function/application/retry-function-with-fallback.ts`、`packages/sdk/src/function/application/product-function-recovery-commands.ts`、`packages/sdk/src/function/public-p1.ts`、`packages/sdk/test/item-05/fallback-retry-extension.test.ts`；owner ITEM-05 | 不改P0 types/facade/command v1；不silent fallback；confirmation不直接dispatch；不成为M2 P0前置 |
| ACT-ITEM-05-015 | P1；ACT-ITEM-05-013；CTR-ITEM-08-001、CTR-ITEM-08-002、CTR-ITEM-08-003、CTR-ITEM-08-004、CTR-ITEM-08-005、CTR-ITEM-08-006；CTR-ITEM-04-001、CTR-ITEM-04-002、CTR-ITEM-04-003、CTR-ITEM-04-004、CTR-ITEM-04-005、CTR-ITEM-04-006、CTR-ITEM-04-007、CTR-ITEM-04-008；CTR-ITEM-05-005、CTR-ITEM-05-006、CTR-ITEM-05-010；BEH-ITEM-05-001、BEH-ITEM-05-006、BEH-ITEM-05-014 | same Runtime owner/session + Agent turn + ProductFunction public handle/result | 写 `packages/sdk/test/item-05/agent-function-shared-session.test.ts`、`examples/minimal-agent/product-function.ts`；owner ITEM-05 integration consumer；关闭 F-04 | 不创建Agent/Session/Operation/Resource repo或第二facade；跨scope零write/Provider；不成为P0前置 |

## Stable fixtures

| ID | Path | Source / sensitivity / license | Oracle |
|---|---|---|---|
| FX-ITEM-05-001 | `packages/sdk/test/fixtures/item-05/contracts-valid-v1.json` | hand-authored schemas；synthetic；project-owned | canonical fingerprint、limits、valid/invalid examples exact |
| FX-ITEM-05-002 | `packages/sdk/test/fixtures/item-05/contracts-hostile-v1.json` | hand-authored recursive/oversized/unsafe regex refs；无敏感；project-owned | rejected before persistence with stable issue code/path |
| FX-ITEM-05-003 | `packages/sdk/test/fixtures/item-05/attachment-restart-v1.json` | generated descriptors/fingerprints；无敏感；project-owned | missing/mismatch/duplicate/reattach receipts exact；callback never serialized |
| FX-ITEM-05-004 | `packages/sdk/test/fixtures/item-05/prompt-builder-v1.json` | hand-authored typed input/messages；synthetic；project-owned | deterministic message/resource refs + output fingerprint；throw/timeout/oversize exact errors |
| FX-ITEM-05-005 | `packages/sdk/test/fixtures/item-05/function-run-v1.json` | scripted provider frames；synthetic；project-owned | prepare call count 0；run call count 1；typed result/model/contract/usage lineage exact |
| FX-ITEM-05-006 | `packages/sdk/test/fixtures/item-05/function-invalid-output-v1.json` | synthetic invalid JSON/schema/semantic values；project-owned | no typed result；bounded issue/cause/resource ref；raw body absent from event/error |
| FX-ITEM-05-007 | `packages/sdk/test/fixtures/item-05/function-crash-replay-v1.json` | every-fence schedule；无敏感；project-owned | durable result settles locally；unknown reconciles；terminal replay call count 0；retry creates linked new Operation |
| FX-ITEM-05-008 | `packages/sdk/test/fixtures/item-05/consumer-shapes-v1.json` | generic shapes derived from four consumers；no product names/data；project-owned | finite text、multimodal、resource-result、semantic-validation 四形态全部通过 public Contract |
| FX-ITEM-05-009 | `packages/sdk/test/fixtures/item-05/typed-commands-v1.json` | Nexus typed-command behavior reshaped at `409f9ff2efb1b8748aeff363757e4fcfd7c71271`；generic payload；spec-only | four actions direct-vs-dispatch receipt parity；unknown version/action zero side effect；无 product DTO |
| FX-ITEM-05-010 | `packages/sdk/test/fixtures/item-05/fallback-retry-extension-v1.json` | synthetic exact failed Operations/catalog drift；无用户正文；project-owned | P0 unknown fallback field deny；P1 valid/stale/unauthorized；new Operation only；schema-v2 parity |
| FX-ITEM-05-011 | `packages/sdk/test/fixtures/item-05/agent-function-shared-session-v1.json` | synthetic owner/session/Agent/Function/resource refs + crash schedule；project-owned | one ITEM-04 writer、cross-scope deny、restart no duplicate；F-04 exact |

四消费者的真实 schemas、function names、prompts 和 entities 只允许存在于 ITEM-30 consumer fixtures/仓库，不复制进本目录 fixture。

## Exact validation

全部 `cwd=/Users/yijunwang/code/prologue`、expected exit `0`。

| ID | argv | Timeout | Proves | Evidence |
|---|---|---:|---|---|
| VAL-ITEM-05-001 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-05/contract-schema.test.ts","packages/sdk/test/item-05/schema-validation.test.ts","packages/sdk/test/item-05/validator-attachment.test.ts","packages/sdk/test/item-05/contract-admin.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-05/VAL-ITEM-05-001.json"]` | 240s | CTR-ITEM-05-001、CTR-ITEM-05-002；BEH-ITEM-05-002、BEH-ITEM-05-003、BEH-ITEM-05-007、BEH-ITEM-05-009 | `artifacts/evidence/item-05/VAL-ITEM-05-001.json` |
| VAL-ITEM-05-002 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-05/prompt-builder.test.ts","packages/sdk/test/item-05/function-admin.test.ts","packages/sdk/test/item-05/prepare-function.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-05/VAL-ITEM-05-002.json"]` | 240s | CTR-ITEM-05-003、CTR-ITEM-05-004、CTR-ITEM-05-005；BEH-ITEM-05-002、BEH-ITEM-05-004、BEH-ITEM-05-007 | `artifacts/evidence/item-05/VAL-ITEM-05-002.json` |
| VAL-ITEM-05-003 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-05/run-function.test.ts","packages/sdk/test/item-05/result-validation.test.ts","packages/sdk/test/item-05/replay-retry.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-05/VAL-ITEM-05-003.json"]` | 300s | CTR-ITEM-05-005、CTR-ITEM-05-006；BEH-ITEM-05-001、BEH-ITEM-05-003、BEH-ITEM-05-004、BEH-ITEM-05-005、BEH-ITEM-05-006、BEH-ITEM-05-007、BEH-ITEM-05-008、BEH-ITEM-05-009 | `artifacts/evidence/item-05/VAL-ITEM-05-003.json` |
| VAL-ITEM-05-004 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-05/harness-parity.test.ts","packages/sdk/test/item-05/public-contract.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-05/VAL-ITEM-05-004.json"]` | 240s | CTR-ITEM-05-001、CTR-ITEM-05-002、CTR-ITEM-05-003、CTR-ITEM-05-004、CTR-ITEM-05-005、CTR-ITEM-05-006、CTR-ITEM-05-007；BEH-ITEM-05-010 | `artifacts/evidence/item-05/VAL-ITEM-05-004.json` |
| VAL-ITEM-05-005 | `["node","scripts/test-clean-consumer.mjs","--fixture","product-function","--evidence","artifacts/evidence/item-05/VAL-ITEM-05-005.json"]` | 240s | public typed consumer、no deep import/product entity；BEH-ITEM-05-011 | `artifacts/evidence/item-05/VAL-ITEM-05-005.json` |
| VAL-ITEM-05-006 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-05/product-function-commands.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-05/VAL-ITEM-05-006.json"]` | 180s | CTR-ITEM-05-008；BEH-ITEM-05-012；direct/command parity、single writer、zero UI DTO | `artifacts/evidence/item-05/VAL-ITEM-05-006.json` |
| VAL-ITEM-05-007 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-05/fallback-retry-extension.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-05/VAL-ITEM-05-007.json"]` | 240s | P1：CTR-ITEM-05-009；BEH-ITEM-05-013；P0/P1 surface split | `artifacts/evidence/item-05/VAL-ITEM-05-007.json` |
| VAL-ITEM-05-008 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-05/agent-function-shared-session.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-05/VAL-ITEM-05-008.json"]` | 360s | P1：CTR-ITEM-05-010；BEH-ITEM-05-014；F-04 single ITEM-04 owner | `artifacts/evidence/item-05/VAL-ITEM-05-008.json` |

## Action failure、partial commit、recovery 与 handoff

- schema/definition/attachment Actions 在 durable receipt 前失败即无可见 mutation；已 commit definition 不因 attachment 失败删除，状态为 manageable-but-not-executable。
- PromptBuilder 失败/timeout 发生在 Provider dispatch 前，Operation 进入 failed；builder output fingerprint 未 commit 时不得复用半 output。
- run 的 partial/crash 只依 ITEM-04 Attempt/result receipts：provider 已 dispatch 但无 terminal receipt→reconcile；禁止自动重新 build prompt/发请求。
- output schema/semantic failure保留 bounded evidence/resource ref，永不 commit typed result。terminal Function Operation 不 reopen；retry 经 CTR-ITEM-04-008 创建 linked new Operation。
- attachment callback、key destruction、已发送 provider request 不可回滚；分别使用 reattach、cleanup/reconcile，不假装撤销。
- typed command validation 在路由前失败时零副作用；路由后 failure/partial commit 完全复用对应 direct method receipt，不存在 command-local rollback 或第二 idempotency ledger。
- 出现 PromptBuilder 需要 Host/Tool、callback 序列化、Function 隐式 effect/loop、产品 entity 写入 definition、或第二 Operation/Event owner时，停止并写 `artifacts/evidence/item-05/contract-review.json`。
- Handoff：P0 scoped diff、VAL-ITEM-05-001～006、fixture digests、provider call-count、attachment restart、validation leakage scan、typed-command direct parity、API report diff、consumer-shape matrix、unresolved=`[]`；P1 fallback/F-04 slices分别另交 VAL-ITEM-05-007/008，不成为P0前置。Sol reviewer核对CTR/BEH与ITEM-03/04/06/08 owner。

## 退出门

P0：clean consumer 可注册 Contract/Function/attachments，并通过 direct API 或 typed finite command 取得同一 typed result/receipt；exact refs/fingerprints 重启重挂；prepare 零 dispatch；terminal replay 零 Provider；unknown 不重发；invalid output 不进入 typed result；P0 facade/command无fallback extension。P1：explicit fallback retry与F-04 Agent shared Session/Resource分别通过独立 Gate，证明仍只有ITEM-04一个Session/Operation/Resource/Event owner。四消费者/ITEM-27/30均可消费而无产品实体进入SDK。
