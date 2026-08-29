# ITEM-24 Observability / Quality 实施计划

## 目标与边界

本 Item 是从 M2 起随每个纵切落地的横切合同，交付统一 trace/audit、安全错误 catalog、隐私模式、Eval/fixture replay、Card 协议和 Completion Evidence，覆盖 O-01、O-02、O-05～O-08、A-37、CARD-01、SEC-09。

Observability 只记录有界安全事实，不是 transcript 备份。安全审计与最佳努力 telemetry 分轨：关键授权/副作用审计失败时按策略 fail closed；普通 metrics sink 失败不能改变业务结果。ITEM-04 是 canonical event journal、sequence、cursor、backpressure 的唯一 owner；本 Item 只消费其事件并生成 telemetry/audit/diagnostic projection。

## 依赖

- 从 ITEM-02/03/04 开始消费 Host clock/storage、公共错误、事件/Operation schema。
- 横切 ITEM-05～23 的 contract tests、canonical events 与 receipts。
- ITEM-10 提供 approval/effect audit；ITEM-12 提供 policy decision attribution。
- ITEM-23 为 Card/Completion Evidence 提供可选 Artifact ref，但 Observability 不直接写 Artifact repository。

## Action 索引

唯一规范 Action 表位于本文“冻结执行规范 / 原子 Actions”；本节不复制 ID、文件 owner 或验收条件。

## 测试与失败注入

规范测试文件、fixtures 与 argv 只见“冻结执行规范”；本节仅说明失败注入范围。

注入 sink slow/down/corrupt、cursor restart、同 Operation 并发事件、secret/path/prompt/reasoning 泄漏样本、Card action 重复响应、fixture schema 漂移与 completion claim 无证据。

## 退出门

- 每个公开错误码在 catalog 中有 owner、safe message、retry/reconcile 分类和版本记录。
- 默认事件不含 secret、raw prompt、reasoning、正文、本机路径；privacy 模式进一步隐藏调试细节。
- audit 与 telemetry 的失败策略有测试，关键 effect 不会因审计缺失被误报 completed。
- Eval replay 不调用真实 Provider/Tool；Card action 仍走普通 command/policy 合同。
- M8 direct checks 覆盖 API report、typecheck、lint、unit、contract、Mock parity、restart、idempotency、concurrency、tarball 与依赖扫描。

## 冻结执行规范

本 Item 是横切 projector/gate，不是第二业务 journal 或错误语义 owner。每个未来 Work Order 只写本节 allowlist，并把被投影领域的 exact CTR/BEH 作为只读 prerequisite。

### 精确前置 Contract / Behavior

- `CTR-ITEM-02-002`～`CTR-ITEM-02-005`：Host clock/storage/SecureContent capability truth。
- `CTR-ITEM-04-002`～`CTR-ITEM-04-007`：canonical event journal/sequence/cursor、Operation/ResultResource/recovery唯一 truth。
- `CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-10-009`、`CTR-ITEM-10-010`：approval/Effect audit与unknown语义。
- `CTR-ITEM-12-001`～`CTR-ITEM-12-005`、`CTR-ITEM-12-008`～`CTR-ITEM-12-010`：policy decision attribution与Host enforcement。
- `CTR-ITEM-13-001`～`CTR-ITEM-13-005`、`CTR-ITEM-13-009`～`CTR-ITEM-13-011`：ITEM-13 file commit只消费 `secret-scan-decision`，missing/stale/block/unavailable/drift零写。
- 各领域 Item 的 error/event/receipt CTR/BEH 以 Work Order source digest冻结；ITEM-24 不重解释。
- 本 Item `CTR-ITEM-24-001`～`CTR-ITEM-24-015`、`CTR-ITEM-24-022`～`CTR-ITEM-24-023` 与 `BEH-ITEM-24-001`～`BEH-ITEM-24-014`、`BEH-ITEM-24-017`～`BEH-ITEM-24-018`。

### write owner / allowlist / denylist

ITEM-24 独占 `packages/sdk/src/observability/**`、`packages/sdk/src/public/diagnostics.ts`、`packages/sdk/src/composition/observability-module.ts`、`packages/sdk/src/testing/observability-test-kit.ts`、`packages/sdk/test/item-24/**`、`scripts/quality/**`。release checker 直接读取 current docs/code/tests/Git revision 并把结果写到 stdout/CI log；它不生成第二份完成状态或独立归档。

禁止写 ITEM-04 journal/sequence/cursor、重定义 domain error code、存 transcript/raw prompt/reasoning/secret/path/URL token、unbounded sink queue、telemetry=durable audit、Mock=real Host、安全扫描旁路、product analytics/UI/Card renderer/Nexus Shell、未登记 vendor-in。

### 稳定 fixtures

| ID | Path | 来源/敏感性/许可 | 验收测试 |
|---|---|---|---|
| `FX-ITEM-24-011` | `packages/sdk/test/item-24/fixtures/core-schema-v1.json` | ITEM-24 WO-001-A closed 16-row oracle；root 恰好 `schemaVersion,fixtureId,rows`；每行恰好 `id,operation,input,expected` | 16 行字面 given/expected（sequence 十进制字符串）；identity copy；recursive deny `{wrap:{secret:1}}`→`OBS_PAYLOAD_REDACTED`；HAPPY-AUDIT 冻结 `auditGate`；owned 10-code 表序 catalog；无 `sourceEventRef` 字段 / 无正文 canary / 无第二 identity。已删除不可派生 id：`NEG-SEQUENCE-REWRITE`、`BND-PRIVATE-DROPS-REASONING`、`HAPPY-PRIVATE-SUBSET` |
| `FX-ITEM-24-001` | `packages/sdk/test/item-24/fixtures/canonical-events-v1.json` | ITEM-04 synthetic receipts | source ref/sequence/cursor preserved；no second identity |
| `FX-ITEM-24-002` | `packages/sdk/test/item-24/fixtures/redaction-corpus-v1.json` | synthetic secret/path/prompt canaries | all deny classes absent；private strict subset |
| `FX-ITEM-24-003` | `packages/sdk/test/item-24/fixtures/sink-faults-v1.json` | deterministic slow/down/corrupt schedule | audit gates、telemetry gap、restart idempotency |
| `FX-ITEM-24-004` | `packages/sdk/test/item-24/fixtures/error-catalog-v1.json` | generated domain metadata | unique code/owner/safe/retry/reconcile；no semantic rewrite |
| `FX-ITEM-24-005` | `packages/sdk/test/item-24/fixtures/eval-replay-v1.json` | synthetic terminal receipts | no live Provider/Tool/Effect during deterministic replay |
| `FX-ITEM-24-006` | `packages/sdk/test/item-24/fixtures/card-evidence-v1.json` | synthetic actions/claims | declarative card、exact action target、actual receipt or unresolved |
| `FX-ITEM-24-007` | `packages/sdk/test/item-24/fixtures/secret-scan-v1.json` | synthetic credential/private-key canaries | allow/warn/block/unavailable、no match plaintext |
| `FX-ITEM-24-008` | `packages/sdk/test/item-24/fixtures/secret-scan-drift-v1.json` | synthetic content/target/ruleset mutations | exact receipt/fingerprint/expiry/one-shot override gate |
| `FX-ITEM-24-009` | `packages/sdk/test/item-24/fixtures/release-gate-v1.json` | synthetic requirements/WO/code/test/Git inputs | P0 fail closed、P1/P2 disposition、canonical byte order |
| `FX-ITEM-24-010` | `packages/sdk/test/item-24/fixtures/validation-freshness-v1.json` | synthetic source/fixture/argv/revision mutations | failed/not_run 不通过；drift 必须重跑 |

### 原子 Actions

表内同前缀紧凑写法（如 `ACT-ITEM-24-001/002`、`FX-ITEM-24-007/008`）严格展开为多个完整 exact ID；生成 Work Order 时必须展开，斜杠串本身不是 ID。

| Action | 精确 prerequisites/input | 单一 output 与 write owner | 失败/崩溃/交接边界 |
|---|---|---|---|
| `ACT-ITEM-24-001` | `CTR-ITEM-24-001/003/005`、`CTR-ITEM-04-003`、`FX-ITEM-24-011`；scan/check/eval fixtures 仍归后继 WO | 第一刀 `WO-ITEM-24-001-A`：event/audit/redaction/error 值类型；Eval/Card 归 001-B，secret-scan schema 归 009，direct-check schema 归 011；ITEM-24 | 无 I/O；canonical cursor/error owner 语义变化→review；不得提前冻 scan/eval/card/check |
| `ACT-ITEM-24-002` | `ACT-ITEM-24-001`、Host/event CTR | Audit/Telemetry/Redactor/Eval/SecretScanner ports；ITEM-24 | ports不接受raw sink/event/path；scanner只pending resource |
| `ACT-ITEM-24-003` | `ACT-ITEM-24-001/002`、`FX-ITEM-24-001/003` | canonical event→projection service；ITEM-24 | source identity不变；queue有界；telemetry gap不改canonical cursor |
| `ACT-ITEM-24-004` | `ACT-ITEM-24-001/002`、`FX-ITEM-24-002` | redaction/privacy service；ITEM-24 | redact before sink/export/error；unknown payload default deny |
| `ACT-ITEM-24-005` | `ACT-ITEM-24-001/004`、`FX-ITEM-24-004` | aggregate error catalog/diagnostics service；ITEM-24 | 只索引，不拥有/重解释domain code；duplicate fail build |
| `ACT-ITEM-24-006` | `ACT-ITEM-24-003/004`、`FX-ITEM-24-005` | Eval capture/replay；ITEM-24 | recorded terminal only；live side effect zero unless new approved Effect |
| `ACT-ITEM-24-007` | `ACT-ITEM-24-004/005`、`FX-ITEM-24-006` | declarative Card + CompletionEvidence builder；ITEM-24 | renderer/app command归consumer；无receipt→unresolved，不伪pass |
| `ACT-ITEM-24-008` | `ACT-ITEM-24-002/003`、`FX-ITEM-24-003` | append-only audit + best-effort telemetry adapters；ITEM-24 | before-commit audit down→zero业务commit；after-commit按source ref补投影 |
| `ACT-ITEM-24-009` | `ACT-ITEM-24-001/002/004`、`FX-ITEM-24-007/008` | SecretScanner service/ruleset/decision receipts；ITEM-24 | missing/stale/block/unavailable/drift→ITEM-13 zero write；无secret原文 |
| `ACT-ITEM-24-010` | `ACT-ITEM-24-003`～`009` | diagnostics public facade/composition；ITEM-24 | public无sink/scanner bypass/raw payload；root export交ITEM-01 |
| `ACT-ITEM-24-011` | `ACT-ITEM-24-001/007`、`FX-ITEM-24-009/010` | direct requirement checker/validator；ITEM-24 | source/argv/Git revision 固定；failed/not_run 不 pass；drift 必须重跑 |
| `ACT-ITEM-24-012` | `ACT-ITEM-24-011`、真实 Item/WO/code/test/consumer/Host inputs | current direct release verdict；ITEM-24 | P0 任何链路缺口 fail；不能改 Item/roadmap 或生成/修补 Work Order |
| `ACT-ITEM-24-013` | `ACT-ITEM-24-010/011`、全部 fixtures | TestKit、parity/adversarial/recovery tests；ITEM-24 | Mock 不伪造 durable sink/Host；handoff 普通代码审查 |

### Action 的 exact Contract / Behavior / Validation 绑定

| Action | Own CTR | Own BEH | Validation |
|---|---|---|---|
| `ACT-ITEM-24-001` | `001～015` | `001～014` | `VAL-ITEM-24-001～004/006` |
| `ACT-ITEM-24-002` | `004～006/012～014` | `003/005～009/011/012` | `VAL-ITEM-24-001～003/006` |
| `ACT-ITEM-24-003` | `001～004/012/014` | `001/003～006/008/012` | `VAL-ITEM-24-001` |
| `ACT-ITEM-24-004` | `003/005/006/008/012/014` | `002/003/007/008/014` | `VAL-ITEM-24-002` |
| `ACT-ITEM-24-005` | `001～003/007/008/012/014` | `001/002/007/014` | `VAL-ITEM-24-002/005` |
| `ACT-ITEM-24-006` | `001～003/006/008/009/012` | `003/004/008` | `VAL-ITEM-24-002` |
| `ACT-ITEM-24-007` | `001～003/007～009/012` | `001/002/004/014` | `VAL-ITEM-24-002` |
| `ACT-ITEM-24-008` | `001～006/012/014` | `003～006/008/012` | `VAL-ITEM-24-001` |
| `ACT-ITEM-24-009` | `003/005/010/012/013/014` | `002/007/009/011/012` | `VAL-ITEM-24-003` |
| `ACT-ITEM-24-010` | `001～014` | `001～009/011/012/014` | `VAL-ITEM-24-001～003/005/006` |
| `ACT-ITEM-24-011` | `009/011/015` | `001/004/010/013` | `VAL-ITEM-24-004` |
| `ACT-ITEM-24-012` | `011/015` | `010/013` | `VAL-ITEM-24-004` |
| `ACT-ITEM-24-013` | `001～015` | `001～014` | `VAL-ITEM-24-001～006` |

### 分里程碑 direct checks（横切、不制造 hard dependency）

ITEM-24 不等到自身整体关闭才运行检查。每个 milestone gate 直接读取该里程碑 current Work Order、代码、同一 Git revision 的必跑命令结果与真实 consumer/Host gate；结果写入当前 CI run，不成为新的 truth source。任一 source、fixture、argv 或 revision 漂移都必须重跑。它是只读聚合，不把 ITEM-24 变成被检查 Item 的 hard prerequisite，也不能改 Item/roadmap 状态。

| Check | 可在何时运行 | 必须消费的 ITEM-24 Actions / Validation | 关闭该 milestone 时的最小 oracle |
|---|---|---|---|
| `OBS-M2` | foundation + model/run/effect/policy/Host 纵切的 WOs 与必跑命令 current | `WO-ITEM-24-015` 是 M2 public/package/consumer/recovery 直接门（ACT-015 / CTR-022）。`WO-ITEM-24-001-A` 只是 Domain schema 第一刀，不得标成 OBS-M2 已关闭；ACT-002～005、008、009、011、012 与 VAL-001～004 仍按 JIT 后继冻结 | 001-A oracle：canonical identity 原样投影；ITEM-24 自有 10 个 OBS_* owner 唯一；Host/Credential audit kinds 已入闭集。015 oracle：closed `M2GateReceiptV1`，mandatory 全 pass 才 overall pass；RC/Host/Provider 可 `not_run` |
| `OBS-M3` | Agent loop + Tool broker + 本地能力 + `invoke-skill` broker subset 已形成 | `WO-ITEM-24-016` 是 M3 public/package/composition 直接门（ACT-016 / CTR-023）。诚实范围是 prepared-handle composition（01-027 leftover-pin 08-016/14-013/12-013）加已验收 M3 source focused tests；不声称 execute 或全系统 Tool 集闭合 | 016 oracle：closed `M3GateReceiptV1`，mandatory 全 pass 才 overall pass；RC/Host/Provider 可 `not_run`；`local_agent` agent/tool/permissions `facadeBound:true` |
| `OBS-M4` | Context/Instruction/TaskBoard/Memory/Character/HITL 纵切的 WOs 与必跑命令 current | ACT-003～007、010～012；VAL-001/002/004/005 | compaction 前后 attribution、privacy、Pending/decision、TaskBoard/Context safe summary 可重放；ITEM-15 Hook 仅在调用链需要时作为 staged consumer，不是 OBS-M4 硬门 |
| `OBS-M5` | Subagent/Skill/MCP/Plugin/delivery/background/data/source 等扩展纵切按 release profile 到位 | ACT-003～008、010～012；VAL-001/002/004/005 | parent/child、delivery、heartbeat、attachment/refinement checks 有界且 exact；P1/P2 unavailable/opt-in 不伪装 P0；每个纳入 capability 有 consumer receipt |
| `OBS-M8` | 全部目标 milestone checks 与 package/consumer/security gates 完成 | ACT-001～013；VAL-001～006 | API report、typecheck/lint/test、Mock parity、restart/idempotency/concurrency、tarball/dependency、migration source lock 全部 current；无未处置 P0 gap |

`OBS-M2～M5` 可先于 ITEM-24 总 completion 运行；后续新增领域只新增对应 check input，不改写旧结果。若某 milestone 不含 P1/P2 capability，row 必须显式 `not_required` 或 `not_in_release_profile`，不得用缺检查冒充通过。

### 精确验证命令

下表 `same` 的字面值固定为 `/Users/yijunwang/code/prologue`，不得继承调用者 cwd；expected exit `0` 等价 Work Order 的 `[0]`。

| ID | program + argv | cwd | timeout | expected exit | Coverage |
|---|---|---|---:|---|---|
| `VAL-ITEM-24-001` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-24/projection.test.ts","packages/sdk/test/item-24/audit-durability.test.ts","packages/sdk/test/item-24/sink-recovery.test.ts"]` | `/Users/yijunwang/code/prologue` | 360s | `0` | CTR 001～004/012/014；BEH 001/003～006/008/012 |
| `VAL-ITEM-24-002` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-24/redaction.test.ts","packages/sdk/test/item-24/error-catalog.test.ts","packages/sdk/test/item-24/eval-card-evidence.test.ts"]` | same | 360s | `0` | CTR 003/005～009/012/014；BEH 002/007/008/014 |
| `VAL-ITEM-24-003` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-24/secret-scan.test.ts","packages/sdk/test/item-24/item-13-prewrite-gate.test.ts"]` | same | 300s | `0` | CTR 010/013；BEH 009/011；receipt kind/fingerprint/zero-write |
| `VAL-ITEM-24-004` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-24/release-gate.test.ts","packages/sdk/test/item-24/validation-freshness.test.ts"]` | same | 300s | `0` | CTR 011/015；BEH 010/013；direct-check determinism/freshness/P0 fail closed |
| `VAL-ITEM-24-005` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-24/parity.test.ts","packages/sdk/test/architecture/observability-owner.test.ts","packages/sdk/test/public/diagnostics-package.test.ts"]` | same | 240s | `0` | no second journal/error owner/raw payload/deep import/Nexus UI |
| `VAL-ITEM-24-006` | `corepack` + `["pnpm","exec","tsc","-p","packages/sdk/tsconfig.json","--noEmit"]` | same | 120s | `0` | public/port/API typecheck receipt under Git/CI test result |

### rollback、部分提交与 handoff

后继 projector 可按 source identity 幂等补发（CTR-012 现写的 `sourceEventRef` 键留待后继 WO 纠偏；001-A 只用 `source.eventId/streamRef/sequence`，不声明 `sourceEventRef`）。不能回滚/删除 canonical event。telemetry 失败只产生 health/gap，auditBeforeCommit 失败阻止业务动作；auditAfterCommitRecoverable 从 source truth 补投影。scan decision immutable/短期有效，规则或内容变化只能重扫；不能修改旧 receipt。release check 不持久化绿色状态；输入 bytes、argv 或 Git revision 变化必须重跑。

执行者 handoff 必含 scoped diff、fixture digests、全部 VAL 命令结果、对应 `OBS-M*` direct checks、projection owner proof、redaction corpus zero-leak、audit crash matrix、exact `secret-scan-decision` + ITEM-13 zero-write conformance、validation freshness、Runtime/Mock/API/package/vendor scan 与未决问题。public/scan/audit/privacy/release 语义变化进入普通 contract review；WO 设计未完成时不得开始实现。

### Nexus capability mine

`NXC-021 privacy-usage-diagnostics` 以 `reshape` 映射 CTR 005/009/011～015 与 BEH 007/010/013/014；`NX-EVL-*` 的 generic eval/fixture/quality evidence 映射 CTR 006/009/011/015 与 BEH 008/010/013；`NXC-017` 只保留 declarative Card action/exact target/idempotent writeback evidence。family prefix只描述owner，不能替代248项逐ID映射。Nexus analytics/diagnostic dashboard、Card renderer/layout/copy、Shell UI排除；退役/N/A不构成删除privacy/audit/usage/eval/evidence能力的证据。

## M2 / M3 direct gates

| Action | 输入 | 输出 |
|---|---|---|
| `ACT-ITEM-24-015` | accepted M2 integration、current public/package/Host/consumer commands | `CTR-ITEM-24-022` closed `M2GateReceiptV1`；18 行 catalog 由 `WO-ITEM-24-015` 冻结；RC/Host/Provider 可 `not_run` |
| `ACT-ITEM-24-016` | accepted M3 integration | `CTR-ITEM-24-023` revision 1；closed `M3GateReceiptV1`；21 行 catalog 由 `WO-ITEM-24-016` 冻结；RC/Host/Provider 可 `not_run`；不声称 execute / 全系统 Tool 集闭合 |
| `ACT-ITEM-24-017` | accepted Runtime Core startSource + live OBS-M3 inspect fail | `CTR-ITEM-24-024`；`inspectM3Redlines` leftover-pin `createM3StartSourceV1` 与协议 `file:`/`workspace:`；不改 21 行 catalog | 当前`ready/done/accepted` |

两者都不建evidence目录或状态数据库；missing/failed/stale/wrong revision/Mock-only/deep-import/workspace-link均fail。
