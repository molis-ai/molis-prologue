# ITEM-21 MCP 实施计划

## 目标与边界

本 Item 交付 MCP client、Server 配置 CRUD、stdio/HTTP Host transport、trusted process-local App attachment、能力协商、Tool schema 快照、opaque auth、统一 Permission/Tool 执行链，以及 P1 Resources/Prompts，覆盖 MCP-01、MCP-01b、MCP-02～MCP-07、ADM-04、SEC-07，并关闭 Collision in-memory MCP 迁移入口。

MCP Server 和其描述均是不可信输入。MCP Tool 不拥有旁路执行通道：发现结果必须转成 exact Tool snapshot，调用统一经过 ITEM-14 Tool broker、ITEM-12 policy 和 Effect Ledger。

## 依赖

- ITEM-03：受控网络与 Provider/transport 的取消、超时、错误边界。
- ITEM-06：Server registry、ExactRef、CAS、列表与 owner 隔离。
- ITEM-12：sandbox、approval、network/command policy。
- ITEM-14：Tool schema、执行、ResultResource、approval 与 receipt。
- ITEM-10 的 Effect Ledger 由 Tool runtime 间接复用；MCP 不自行实现一套审批。

## Action 索引

唯一规范 Action 表位于本文“冻结执行规范 / 原子 Actions”；本节不复制 ID、文件 owner 或验收条件。

## 测试与失败注入

规范测试文件、fixtures 与 argv 只见“冻结执行规范”；本节仅说明失败注入范围。

覆盖畸形 JSON-RPC、超限 schema/content、协议不兼容、HTTP redirect/private network、stdio 僵尸进程、auth 缺失、schema refresh 竞态、调用断线和 server 在 receipt 前崩溃。

## 退出门

- Server CRUD 与工具快照全部 exact revision；schema 漂移不会影响已运行 Run。
- auth、env secret、HTTP header 不进入 JS 可读持久态、日志、错误或 snapshot。
- MCP Tool 与内置/App Tool 共用 policy、approval、idempotency、ResultResource 和 recovery 测试。
- 显式请求 Resources/Prompts 而 server 未声明能力时 fail closed，不伪装支持。
- Runtime/Mock parity、API Report、恶意 server suite 和无 Adeptify 依赖扫描通过。

## 冻结执行规范

本节是未来生成 Work Order 的唯一 Action 依据；P0 Tool 链、P1 Resources/Prompts 和 transport adapters 分开验收。当前仅冻结设计，不授权产品代码实现。

### 精确前置 Contract / Behavior

- ITEM-02：`CTR-ITEM-02-002`～`CTR-ITEM-02-005`（Host capability、journal/lease、opaque secure content）。
- ITEM-03：`CTR-ITEM-03-001`～`CTR-ITEM-03-005`、`CTR-ITEM-03-009`（deadline/cancel、Host network、credential injection、usage/error truth）。
- ITEM-04：`CTR-ITEM-04-002`～`CTR-ITEM-04-007`（Operation/Attempt、ResultResource、canonical event、recovery）。
- ITEM-06：`CTR-ITEM-06-001`～`CTR-ITEM-06-007`（owner registry、ExactRef、CAS、list、mock）。
- ITEM-10：`CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-10-009`、`CTR-ITEM-10-010`（Effect/reconciliation/consumer/version）。
- ITEM-12：`CTR-ITEM-12-001`～`CTR-ITEM-12-005`、`CTR-ITEM-12-008`～`CTR-ITEM-12-010`（permission、network/process policy、Host enforcement）。
- ITEM-14：`CTR-ITEM-14-001`～`CTR-ITEM-14-005`、`CTR-ITEM-14-008`～`CTR-ITEM-14-012`（唯一 Tool broker、canonical effect、ResultResource、error/consumer/version）。
- 本 Item 全部 `CTR-ITEM-21-001`～`CTR-ITEM-21-014` 与 `BEH-ITEM-21-001`～`BEH-ITEM-21-016`。

### write owner / allowlist / denylist

ITEM-21 独占 `packages/sdk/src/mcp/**`、`packages/sdk/src/public/mcp.ts`、`packages/sdk/src/composition/mcp-module.ts`、`packages/sdk/src/testing/mcp-test-kit.ts`、`packages/sdk/test/item-21/**`。共享 root export、Host ports、Tool broker、Effect/event/resource repositories、ContextPack 与 package scripts 不在 allowlist；它们只能由各自 Item owner 接线。

禁止 raw secret/header/env/executable path/shell、任意 HTTP client、MCP 旁路 execute、第二 Tool/Effect/event owner、unbounded payload/buffer、silent latest、server 自报授权、Nexus UI/Shell/产品 Source DTO、未登记 vendor-in。

### 稳定 fixtures

| ID | Path | 来源/敏感性/许可 | Oracle |
|---|---|---|---|
| `FX-ITEM-21-001` | `packages/sdk/test/item-21/fixtures/server-config-v1.json` | hand-authored；opaque canary；project-owned | config/CAS/limits/protocol revision canonical bytes |
| `FX-ITEM-21-002` | `packages/sdk/test/item-21/fixtures/initialize-matrix-v1.json` | synthetic JSON-RPC | requested/supported/effective negotiation 与 unavailable |
| `FX-ITEM-21-003` | `packages/sdk/test/item-21/fixtures/tool-schema-drift-v1.json` | synthetic schemas | canonical hash、same-name new revision、invalid/oversize deny |
| `FX-ITEM-21-004` | `packages/sdk/test/item-21/fixtures/tool-effect-v1.json` | synthetic annotations/calls | canonical effect；false read-only→unknown；broker-only dispatch |
| `FX-ITEM-21-005` | `packages/sdk/test/item-21/fixtures/resources-prompts-v1.json` | hostile prompt/body canaries | namespace/cursor/budget/lineage/untrusted trust class |
| `FX-ITEM-21-006` | `packages/sdk/test/item-21/fixtures/stdio-hostile-v1.json` | generated frames/process script refs | no shell、frame limit、zombie cleanup、stderr redaction |
| `FX-ITEM-21-007` | `packages/sdk/test/item-21/fixtures/http-hostile-v1.json` | reserved IP/redirect/DNS/MIME vectors | Host URL policy、auth opaque、redirect/rebinding fail closed |
| `FX-ITEM-21-008` | `packages/sdk/test/item-21/fixtures/crash-schedule-v1.json` | deterministic fault schedule | pre/post dispatch、subscription gap、unknown no replay |
| `FX-ITEM-21-009` | `packages/sdk/test/item-21/fixtures/process-local-attachment-v1.json` | Collision-shaped synthetic official-SDK in-memory frames；project-owned | exact attach/reattach/missing/mismatch/Plugin deny/throw/crash；broker-before-callback；no persisted object |

所有 fixture 必须先写 canonical digest；录制协议数据只保留 project-owned synthetic body，不保存真实 token、用户 prompt 或第三方正文。

### 原子 Actions

表内同前缀紧凑写法（如 `ACT-ITEM-21-001/002`、`FX-ITEM-21-003/004`）严格展开为两个完整 exact ID；生成 Work Order 时必须展开，斜杠串本身不是 ID。

| Action | 精确 prerequisites/input | 单一 output 与 write owner | 失败/崩溃/交接边界 |
|---|---|---|---|
| `ACT-ITEM-21-001` | 本 Item `CTR-ITEM-21-001`～`CTR-ITEM-21-013`、`BEH-ITEM-21-001`～`BEH-ITEM-21-015`；`FX-ITEM-21-001`～`005` | MCP 基础 domain types、closed validators/reducers；ITEM-21；不声明 process-local attachment descriptor/registry | 无 I/O；ref/effect/state/limit 变化→`contract_review_required`；不得消费后置 `ACT-ITEM-21-011` 或 `FX-ITEM-21-009` |
| `ACT-ITEM-21-002` | `ACT-ITEM-21-001`、前置 Host/Operation/registry/Tool CTR | repository/transport/auth/clock ports；ITEM-21 | 不暴露 raw handle、credential、repository 或 Tool execute |
| `ACT-ITEM-21-003` | `ACT-ITEM-21-001/002`、`FX-ITEM-21-001` | 唯一 MCP registry service；ITEM-21 | CAS 前零写；commit 后 snapshot immutable；event 可补投影 |
| `ACT-ITEM-21-004` | `ACT-ITEM-21-002/003`、`FX-ITEM-21-002`、`008` | negotiation/connection service；ITEM-21 | initialize timeout 关闭 session；closed 不恢复；remote unknown 不重放 |
| `ACT-ITEM-21-005` | `ACT-ITEM-21-003/004`、`FX-ITEM-21-003/004` | discovery/canonical snapshot service；ITEM-21 | invalid/oversize/false effect 在 Tool 注册前失败；refresh 只新 revision |
| `ACT-ITEM-21-006` | `ACT-ITEM-21-005`、ITEM-14 broker CTR、`FX-ITEM-21-004/008` | MCP Tool adapter；ITEM-21 | 只把 exact declaration交 Tool broker；dispatch unknown→reconcile，不重发 |
| `ACT-ITEM-21-007` | `ACT-ITEM-21-002/004`、`FX-ITEM-21-006/007/008` | stdio/HTTP adapters；ITEM-21 | process/network 只经 Host；partial frame不发布；cleanup unknown显式 |
| `ACT-ITEM-21-008` | P1 gate、`ACT-ITEM-21-004`、`FX-ITEM-21-005/008` | Resources/Prompts service；ITEM-21 | capability/namespace/trust/budget/cursor fail closed；无半资源/半模板 |
| `ACT-ITEM-21-009` | `ACT-ITEM-21-003`～`008`、`ACT-ITEM-21-011` | public facade/composition fragment；ITEM-21 | public config只持attachment ref/fingerprint；P1 未装配稳定 unavailable；root export 交 ITEM-01，不越界修改 |
| `ACT-ITEM-21-010` | `ACT-ITEM-21-009`、`ACT-ITEM-21-011`、全部 fixtures | TestKit、parity/consumer/evidence；ITEM-21 | Mock 不伪造 Host auth/network/process、安全或 remote receipt；Collision in-memory conformance独立receipt；handoff给 Sol |
| `ACT-ITEM-21-011` | P0；`ACT-ITEM-21-001/002/004/005/006`、`CTR-ITEM-21-004/005/009/011/012/013/014`、`BEH-ITEM-21-002/003/005/007/008/011/013/016`、`FX-ITEM-21-009`；`MIG-05` consumer link | process-local attachment descriptor/registry/composition adapter + exact reattach/broker-before-callback tests；ITEM-21；提供 Collision MIG-05 canonical consumer evidence | callback不持久化/不进public config；无Runtime/repository/credential/Host handle；Plugin不可attach；无stdio/HTTP fallback；unknown不重放 |

### Action 的 exact Contract / Behavior / Validation 绑定

| Action | Own CTR | Own BEH | Validation |
|---|---|---|---|
| `ACT-ITEM-21-001` | `001～013` | `001～015` | `VAL-ITEM-21-001/002/003/004` |
| `ACT-ITEM-21-002` | `004/006/011/012/013` | `007/011/014` | `VAL-ITEM-21-001/003/004` |
| `ACT-ITEM-21-003` | `001/002/003/006/007/008/011/013` | `001/004/006/007/013` | `VAL-ITEM-21-001/004` |
| `ACT-ITEM-21-004` | `004/008/011/013` | `003/005/006/007/013/014` | `VAL-ITEM-21-001/002/003` |
| `ACT-ITEM-21-005` | `002/003/005/008/011/012` | `001/002/006/008/011` | `VAL-ITEM-21-001/002` |
| `ACT-ITEM-21-006` | `002/003/005/007/009/012/013` | `001～005/008/011` | `VAL-ITEM-21-002/003` |
| `ACT-ITEM-21-007` | `001/003/004/006/011/012/013` | `002/003/005/007/014` | `VAL-ITEM-21-003/004` |
| `ACT-ITEM-21-008` | `002/003/010～013` | `003/005/007/009/010/012/015` | `VAL-ITEM-21-002/003` |
| `ACT-ITEM-21-009` | `001/002/006/007/008/010～013` | `001/006/013/015` | `VAL-ITEM-21-004/005` |
| `ACT-ITEM-21-010` | `001～014` | `001～016` | `VAL-ITEM-21-001～006` |
| `ACT-ITEM-21-011` | `004/005/009/011～014` | `002/003/005/007/008/011/013/016` | `VAL-ITEM-21-001/002/004/006` |

### 精确验证命令

下表 `same` 的字面值固定为 `/Users/yijunwang/code/prologue`，不得继承调用者 cwd；expected exit `0` 等价 Work Order 的 `[0]`。

| ID | program + argv | cwd | timeout | expected exit | Evidence |
|---|---|---|---:|---|---|
| `VAL-ITEM-21-001` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-21/domain.test.ts","packages/sdk/test/item-21/registry.test.ts","packages/sdk/test/item-21/negotiation.test.ts","packages/sdk/test/item-21/discovery.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-21/VAL-ITEM-21-001.json"]` | `/Users/yijunwang/code/prologue` | 300s | `0` | CTR 001～008、011～013；BEH 001/002/004/006/008/011/013 |
| `VAL-ITEM-21-002` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-21/tool-policy.test.ts","packages/sdk/test/item-21/recovery.test.ts","packages/sdk/test/item-21/resources-prompts.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-21/VAL-ITEM-21-002.json"]` | same | 360s | `0` | CTR 005/009/010/012/013；BEH 003～005/009/010/012/015 |
| `VAL-ITEM-21-003` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-21/stdio-hostile.test.ts","packages/sdk/test/item-21/http-hostile.test.ts","packages/sdk/test/item-21/parity-redaction.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-21/VAL-ITEM-21-003.json"]` | same | 360s | `0` | transport/auth/redaction/hostile materialization；BEH 007/014 |
| `VAL-ITEM-21-004` | `corepack` + `["pnpm","exec","tsc","-p","packages/sdk/tsconfig.json","--noEmit"]` | same | 120s | `0` | public/port typecheck；command receipt写 `artifacts/evidence/item-21/` |
| `VAL-ITEM-21-005` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/architecture/mcp-owner.test.ts","packages/sdk/test/public/mcp-package.test.ts"]` | same | 180s | `0` | no deep import/second owner/Adeptify runtime path/Nexus product DTO；tarball consumer |
| `VAL-ITEM-21-006` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-21/process-local-attachment.test.ts","packages/sdk/test/item-21/collision-in-memory-conformance.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-21/VAL-ITEM-21-006.json"]` | same | 300s | `0` | CTR-ITEM-21-014；BEH-ITEM-21-016；exact reattach、Plugin deny、broker-before-callback、no object persistence/fallback/unknown replay |

### rollback、部分提交与 Luna→Sol handoff

Registry/Tool snapshot publish 前 staging 可清理；publish 后不原地回滚，只创建新 revision/tombstone。ResultResource 只在完整 hash/lineage commit 后可见，partial chunks 按 ITEM-04 orphan 规则回收。transport dispatch 后崩溃按 receipt/status 对账；无法证明 terminal 必须 `reconciliation-required`。任何 public/port、effect、namespace、auth、state/recovery 或文件 owner 变化立即停止并交 Sol 改合同。

Luna Max handoff 必含 scoped diff、ITEM-21 allowlist 文件清单、fixture digests、全部 VAL receipts、API report、Runtime/Mock parity、hostile transport/redaction scan、process-local exact reattach/Plugin deny/broker-before-callback/Collision conformance、crash-window/unknown-no-replay、package/dependency/vendor scan与 `unresolved=[]`；Sol XHigh 逐 CTR/BEH 复核。Luna 不可用不得派发或替换模型。

### Nexus capability mine

`NXC-014 skill-and-mcp` 以 `reshape` 映射 `CTR-ITEM-21-005`、`CTR-ITEM-21-009`、`CTR-ITEM-21-010`、`CTR-ITEM-21-012`、`CTR-ITEM-21-013` 与 `BEH-ITEM-21-008`、`BEH-ITEM-21-010`、`BEH-ITEM-21-011`、`BEH-ITEM-21-015`；必须保留 exact snapshot、schema drift、untrusted content、统一 Effect/reconciliation。Nexus built-in content、connector UI、Shell composition 和产品 Source DTO 排除；Nexus 退役不构成能力 drop 证据。
