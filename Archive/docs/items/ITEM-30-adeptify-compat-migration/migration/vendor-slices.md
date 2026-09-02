# Adeptify 纵向 vendor slices

状态：候选设计，尚未批准或复制任何文件

来源根：`/Users/yijunwang/code/adeptify`

原始 vendor-candidate 盘点 revision：`409f9ff2efb1b8748aeff363757e4fcfd7c71271`。Current command/migration evidence 另固定 `02401953a1a0bcf0962a35b8ad7382fb6529e621`；在逐文件 VENDOR 审批前它只用于 Contract/fixture 对照，不自动加入任何 slice。

授权：一骏以 Adeptify 作者身份授权 Prologue 为替换 SDK 复制、修改和再发布相关源码

发布假设：private/proprietary RC；公开许可证另行审查

## 1. 使用规则

这里的文件清单是审计候选，不等于 vendor 批准。实现任何切片前必须：

1. 在 `docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md` 新增 approved entry，记录精确 source/destination、revision、license、授权与修改摘要；
2. 对应 Item 的 `plan.md`、`contract.md`、`behavior.md` 已是 `ready`；
3. 只领取一个纵向切片，先建立 Prologue-owned Port/Contract，再引入最小实现；
4. 不把 Adeptify 作为 runtime path/git dependency；
5. 不复制 CodePilot 代码；Pi/qm 若另行 vendor，分别登记其 MIT notice；
6. 每个切片独立通过 contract、behavior、mock parity、package 和 consumer fixture 后再关闭。

文件处理术语：`adapt` 表示可按授权复制后重构；`reference` 表示只读行为证据、优先重写；`exclude` 表示不得进入 Prologue。

## 2. VS-01 — package、API governance 与 test host

**目标 Item**：ITEM-01、ITEM-02、ITEM-24

**目标**：建立单一 package surface、API report、Host handshake 与诚实 test double。

候选文件：

- `adeptify-next/client-core/ts/sdk/package.json` — `reference`，重建 `@prologue/sdk` exports；不沿用包名/registry/path。
- `adeptify-next/client-core/ts/scripts/generate-sdk-api-report.mjs` — 若 provenance 审批后可 `adapt`。
- `adeptify-next/client-core/ts/scripts/test-sdk-api-report.mjs` — 若 provenance 审批后可 `adapt`。
- `adeptify-next/client-core/ts/sdk/API_REPORT.md` — `reference`，仅作 baseline，不复制为 Prologue report。
- `adeptify-next/client-core/ts/sdk/host/tauri/index.ts` — Host bootstrap/manifest 部分 `adapt`。
- `adeptify-next/client-core/ts/sdk/testing/index.ts` — `reference/rewrite`，旧 mock 的 Tauri 身份不得保留。

排除：重复 `model-runtime` subpath、`LegacyModel*`、public `TauriInvoke`、raw storage/secret/provider ports。

验收 fixture：API report drift；root/subpath allowlist；tarball clean install；protocol mismatch；unsupported capability；runtime/mock state parity；mock 无法声明 keychain、OS sandbox、Tauri invoke。

## 3. VS-02 — Host storage 与 secure ResultResource substrate

**目标 Item**：ITEM-02、ITEM-04

**目标**：Host-owned storage/crypto/large-content 基础能力，不暴露通用 App 数据库。

候选文件：

- `adeptify-next/client-core/ts/ai/model-runtime/result-resource.ts` — `adapt` resource identity、chunk/range、lineage、retention、purge/gc。
- `adeptify-next/client-core/ts/ai/model-runtime/session.ts` — 仅 session/resource ownership 与 key-first deletion 部分 `adapt`。
- `adeptify-next/client-core/rust/storage/src/secure_content.rs` — `adapt`，保留 idempotent write/inspect/purge/orphan GC 行为。
- `adeptify-next/client-core/rust/storage/src/router.rs`、`router_atomic.rs`、`router_read.rs`、`router_write.rs` — 最小所需部分 `adapt`。
- `adeptify-next/client-core/rust/storage/src/sqlite/connection.rs`、`migrations.rs`、`mod.rs` — 最小 persistence substrate `adapt`。
- `adeptify-next/client-core/rust/storage/tests/secure_content_test.rs`、`atomic_commit_test.rs` — `adapt` 为 crash/replay/concurrency evidence。
- `adeptify-next/client-core/rust/crypto/src/cipher.rs`、`key.rs`、`error.rs`、`lib.rs` — 仅 Host encryption 所需部分 `adapt`。
- `adeptify-next/client-core/rust/host/src/secure_content_commands.rs` — `adapt` 为窄 Host bridge。

排除：`rust/storage/src/types/*` 的 Adeptify 产品 entities；public raw `ClientCoreHostStorage` / `AtomicCommit*`；消费者直接把 ResultResource 当任意 domain query store 的 API。

验收 fixture：exact replay、operation id collision、CAS conflict、partial write、corrupt/missing receipt、restart、range bound、lineage、retention、key-first purge、GC、secret/正文不进 log/event/error。

## 4. VS-03 — Provider、model、credential 与 usage

**目标 Item**：ITEM-03、ITEM-24

**目标**：精确 model resolution、Host-only credential、canonical request/event、usage/cost receipt。

候选文件：

- `adeptify-next/client-core/ts/ai/model-runtime/public-types.ts` — `adapt` canonical content/capability/usage 语义。
- `adeptify-next/client-core/ts/ai/model-runtime/provider-adapter.ts` — `adapt` registry 与 built-in adapters 到 internal adapters。
- `adeptify-next/client-core/ts/ai/model-runtime/runtime.ts` — 只 `reference` model/credential state transitions；不要复制巨型 composition owner。
- `adeptify-next/client-core/ts/ai/model-runtime/model-call-operation.ts` — `reference/rewrite`，旧内存 operation 不可继承。
- `adeptify-next/client-core/ts/sdk/host/tauri/index.ts` — 只取 model fetch/secret bridge 的 adapter 逻辑。
- `adeptify-next/client-core/rust/network/src/model_provider.rs`、`url_policy.rs`、`error.rs` — `adapt` Host transport/policy。
- `adeptify-next/client-core/rust/network/tests/model_provider_policy_test.rs` — `adapt` 安全 fixture。

排除：`legacyProviderAdapterRef`、`LegacyModel*`、public registry、raw provider frame、JS-readable secret、只在内存中的 resolution receipt / reattach。

验收 fixture：OpenAI-compatible 与 built-in adapter golden request/event；capability mismatch；reasoning/tool/structured output；timeout/cancel/retry；usage/cost；secret redaction；restart 后 exact resolution receipt；destructive mutation CAS/idempotency。

## 5. VS-04 — Session、durable operation 与 ResultResource facade

**目标 Item**：ITEM-04

**目标**：所有长操作共享一个 durable identity/state machine。

候选文件：

- `adeptify-next/client-core/ts/ai/model-runtime/session.ts` — `adapt`。
- `adeptify-next/client-core/ts/ai/model-runtime/durable-operation.ts` — `adapt` operation/attempt/event/reconcile 核心。
- `adeptify-next/client-core/ts/ai/model-runtime/result-resource.ts` — `adapt` public facade 行为。
- 对应 model-runtime tests/fixtures — 按精确来源登记后 `adapt`。

排除：`model-call-operation.ts` 的进程内 map 作为独立 owner；legacy `ai/execution-store/*` 的第二套 session/resource 写入；file-based product store。

验收 fixture：create/open/list/events/result；cancel/timeout；process restart；interrupted attempt reconcile；exact replay；concurrent mutation；session archive/purge；resource range/lineage/purge；event body bounded。

## 6. VS-05 — Contract 与 ProductFunction

**目标 Item**：ITEM-05

**目标**：schema/semantic validation 和耐久 ProductFunction orchestration。

候选文件：

- `adeptify-next/client-core/ts/ai/model-runtime/contract-registry.ts` — `adapt` fingerprint、limits、schema/semantic validators。
- `adeptify-next/client-core/ts/ai/model-runtime/product-function.ts` — `adapt` definition/ref/request/result validation。
- `adeptify-next/client-core/ts/ai/model-runtime/durable-operation.ts` — 只通过 VS-04 的唯一 implementation 使用，不再复制第二份。
- `adeptify-next/client-core/ts/sdk/model-runtime/index.ts` — `reference` export intent，不复制 barrel。

排除：generated product contract types；未版本化“最新”解析；ProductFunction 专属 operation owner；任意正文事件。

验收 fixture：schema fingerprint；input/output/semantic failure；exact function+contract ref；idempotent run/open；provider failure/restart；Elsewhere 8 functions、Pocket curatorial、Collision workflow clean consumers。

## 7. VS-06 — Registry、Tool 与 EffectPipeline

**目标 Item**：ITEM-06、ITEM-10、ITEM-12、ITEM-14

**目标**：一个 typed registry 和统一 `prepare → policy/approval → execute → receipt`。

候选文件：

- `adeptify-next/client-core/ts/ai/capability-runtime/capability-registry.ts` — `reference/adapt` definition/descriptor identity。
- `adeptify-next/client-core/ts/ai/capability-runtime/capability-operations.ts` — `reference/rewrite`；旧 effect/approval taxonomy 不复制。
- `adeptify-next/client-core/ts/ai/capability-runtime/capability-operation-store.ts` — `reference` ResultResource output 与 event persistence。
- `adeptify-next/client-core/ts/ai/capability-runtime/runtime.ts` — `reference` only；独立 state key / `writeTail` 不继承。
- Tool definition/executor tests — 精确登记后 `adapt`。

排除：`CapabilitySideEffects = none|possible`、`approval = none|required`、多次 capabilities composition、可绕过 ledger 的 executor、产品-specific tools。

验收 fixture：typed schema；allow/deny/ask + sandbox 交集；hard deny；approval expiry/reuse；prepare/confirm drift；idempotent execute；cancel/timeout；crash unknown/reconciliation；bounded output；parallel scheduling；Flyleaf 三 owner 收敛为一。

## 8. VS-07 — Authorized root、file 与 command Host

**目标 Item**：ITEM-10、ITEM-12、ITEM-13、ITEM-14

**目标**：可审计 root grant、有界文件能力和不可绕过 effect 的命令执行。

候选文件：

- `adeptify-next/client-core/rust/host/src/authorized_root_commands.rs` — `adapt` root select/inspect/grant。
- `adeptify-next/client-core/rust/host/src/authorized_root_file_commands.rs` — `adapt` resolve/read/search；mutation 接 Prologue receipt context。
- `adeptify-next/client-core/rust/host/src/authorized_root_command_execution_commands.rs` — `adapt` command sandbox/output receipt；补 crash reconciliation。
- `adeptify-next/client-core/rust/host/src/lib.rs` — 仅注册所需 commands/capabilities。
- `adeptify-next/client-core/ts/sdk/host/tauri/index.ts` — 只取 typed bridge；不暴露 raw methods 给 App。
- 对应 TS/Rust authorized-root tests — 精确登记后 `adapt`。

排除：任意路径、裸 shell string、未绑定 root/cwd 的 command、直接 mutation/execute、未授权正文/路径日志。

验收 fixture：root select/revoke；canonical/symlink/traversal escape；bounded scan/search/read；CAS write；policy denial；approval receipt mismatch；command allowlist/env/cwd/timeout/cancel/output cap；Host crash unknown/reconcile；hard deny 在 `never` 姿态仍生效。

## 9. VS-08 — Agent loop、TaskBoard、context、hooks 与 recovery

**目标 Item**：ITEM-07、ITEM-08、ITEM-09、ITEM-10、ITEM-11、ITEM-15、ITEM-16、ITEM-17、ITEM-24

**目标**：从 Nexus/Cognia 行为中提炼通用 agent runtime，不保留产品 API。

Nexus 在这里是 capability mine，不是只读的 retired fixture。legacy task runtime 及 Nexus 中可独立于 UI/产品 DTO 的状态机、projection、recovery、backpressure 代码，可以在 `维护者` 缩小到精确文件后按授权 `adapt`；Shell composition 和消费 glue 只作调用链证据。

候选文件：

- `adeptify-next/client-core/ts/public-api/runtime/ai.ts` — `reference` only。
- `adeptify-next/client-core/ts/ai/task-command/runtime.ts` 及其状态机/事件/恢复相关文件 — 按 Item 进一步缩小后 `reference/adapt`。
- `adeptify-next/client-app-adeptify/modules/nexus/runtime/stream-subscription.ts` — 通用 event projection/backpressure 部分候选 `adapt`；UI subscription glue `reference/drop`。
- `adeptify-next/client-app-adeptify/modules/nexus/runtime/draft-session-lifecycle.ts` — 通用 lifecycle/recovery 部分候选 `adapt`；navigation glue `reference/drop`。
- `adeptify-next/client-app-adeptify/modules/nexus/service/session-service.ts` — 通用 session service behavior 候选 `adapt`；Nexus view query `reference/drop`。
- `adeptify-next/client-app-adeptify/modules/cognia/runtime/cognia-runtime-ai-owner.ts`、`runtime/cognia-ai-adapter.ts`、`service/query-answer-service.ts` — `reference` second consumer fixture。

排除：`AiApi`/TaskCommand 永久 compatibility facade；Nexus/Cognia Card、UI、route、view state、product prompt；SSE/provider raw frame。

验收 fixture：StartInput resolution；canonical event order；pause/resume/cancel/timeout；context compaction；mode and TaskBoard transition；hook failure isolation；checkpoint/restart；subagent ownership；backpressure/redaction；Nexus UI 可删除而 fixtures 仍独立运行。

## 10. VS-09 — Character、Memory、Skill、MCP 与 plugin boundary

**目标 Item**：ITEM-18、ITEM-19、ITEM-20、ITEM-21、ITEM-22

**目标**：迁移可复用 domain behavior，明确 connector/plugin 与产品内容边界。

候选文件：

- legacy Character domain/runtime 文件 — 先通过生产 import trace 缩小，`reference/adapt` executor binding 与 delete snapshot。
- capability Preference 文件 — `reference` explicit feedback provenance，重写为 Memory adapter。
- capability Skill definition 与 legacy Skill owner — `reference/adapt` pack/discovery/permission/idempotency，不复制产品 skill 内容。
- capability MCP definition/client/inspect 文件 — `adapt` protocol/schema evidence，重接 Host/sidecar/policy。
- Slack/Feishu/RSS/Web source adapters — `reference` 为 plugin boundary，不默认 vendor 到 core。

排除：Preference CRUD 作为 Memory public API；内置产品 characters/skills；connector auth UI；remote raw content；Card/source DTO。

验收 fixture：Character exact executor snapshot/default/delete；Memory consent/provenance/query/injection/delete；Skill pack discovery/version/permission/replay；MCP auth/schema drift/transport failure/side effect reconcile；plugin trust/delegation/remote boundary。

## 11. VS-10 — Artifact 与 intake single writer

**目标 Item**：ITEM-23

**目标**：把 Admin、Agent Tool、intake、harvest 与 migration facade 汇入一个 application write owner。

候选文件：

- `adeptify-next/client-core/ts/artifact/operation/*` — `reference/adapt` operation/receipt 语义。
- `adeptify-next/client-core/ts/artifact/library/*` — `reference` repository behavior；不复制产品 entity/type hierarchy。
- legacy artifact intake/lifecycle/mutation owner 文件 — 先用 import/call graph 精确收窄，再 `reference/adapt`。
- `adeptify-next/client-core/ts/public-api/runtime/artifact*` — `reference` consumer facade only，不复制为 owner。
- Nexus artifact tools/harvest consumer files — `reference` prepare/confirm 与 single-writer fixtures。

排除：UI/editor/Card、产品 artifact 类型、raw `StoragePort`/`BaseEntity`、第二 repository、ResultResource 直接充当 artifact index。

验收 fixture：Admin/Tool/intake/migration 四入口生成同一 mutation identity/receipt；CAS/concurrency；duplicate intake；harvest provenance；external effect reconciliation；delete/purge；大正文 resource ref；所有入口无双写。

## 12. 明确不 vendor 的区域

- `adeptify-next/client-core/ts/public-api/index.ts` 整体 barrel；
- `rust/storage/src/types/*` 产品实体及其大量 fixture；
- Nexus、Cognia、Artifact、Settings 的 UI/view model/theme/i18n/auth；
- Slack/Feishu/RSS 产品 connector 与登录 UI（除非未来作为独立 ITEM-22 plugin 重新批准）；
- `node_modules`、构建产物、generated API report、consumer path/symlink；
- CodePilot 任何源码、fixture、内部 API shape；
- 任何未在 `docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md` 精确登记的文件。

## 13. 切片级验收记录模板

每个实际 vendor entry 至少记录：

```text
Slice / Item:
Source repository + immutable revision:
Exact source files:
Destination files:
License / written authorization:
Copied vs rewritten portions:
Behavior intentionally changed:
Excluded dependencies:
Contract tests:
Behavior/crash/security tests:
Runtime/mock parity:
Consumer fixture(s):
Tarball/clean-install evidence:
Scans: @adeptify, deep import, path/git dep, secret, unregistered vendor, second writer
Maintainer approval:
```
