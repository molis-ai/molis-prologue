# ITEM-26 P2 Ports 实施计划

## 目标与边界

本 Item 只冻结 P2 port/ADR 与 conformance contract：远程/云 sandbox、worktree、ITEM-31 UI-control 远程 adapter、执行位置 handoff、多人 scope/grant/shared context、Feed、external/local Agent connector、typed Destination/OutboundEffect 和 remote Sync，覆盖 A-33、H-10、H-12、WS-02～WS-04、FEED-01 与 Nexus `NX-LA-* / NX-DST-* / NX-SYN-*` 通用机制。D-18 已确认：ITEM-22 唯一拥有 `CatalogSourcePort` 与 inert PackageDraft；ITEM-26 只可为 App-owned P2 adapter提供 execution/transport/attestation ADR，不建 market、catalog port 或 registry owner。

本 Item 不实现 production adapter、不增加 V1 public facade、不把 P2 capability 标为 executable。任何实现必须另立 Item、威胁模型、数据迁移和发布决策。

## 依赖

- ITEM-12：远程 sandbox 仍受本地 policy/approval 上限。
- ITEM-17/20/22/23/25：Agent、Skill grant、Plugin、Artifact、Headless contracts。
- 多人身份/ACL、远程 credential delegation 与数据驻留尚需独立 ADR。

## Action 索引

唯一规范 Action 表位于本文“冻结执行规范 / 原子 Actions”；本节不复制 ID、文件 owner 或验收条件。

## 测试

规范测试文件、fixtures 与 argv 只见“冻结执行规范”；本节仅说明 conformance 范围。

这里只运行类型、schema、fake contract 与不可达性测试，不运行真实云、浏览器控制、多人服务或市场下载。

## 退出门

- 九组 P2 port families 与 execution-location handoff 的 input/output/error/mock/consumer/version 已冻结，ADR 明确 trust boundary；remote UI-control 只实现 ITEM-31 conformance，不拥有第二套语义。
- package exports、createRuntime 和 examples 无 P2 production adapter；默认 resolution 均为 unavailable。
- 远程方不能提升本地 sandbox/approval；凭证始终 opaque；未知 side effect 仍 reconciliation_required。
- 未来实施必须新建 Item，并补真实安全、恢复、并发、数据驻留与计费证据。

## 冻结执行规范

当前 Item 只允许设计、port type、unavailable stub、compile/conformance fake 与 ADR；任何 production adapter、public V1 export、真实远端调用都必须另立 Item。下列 Action 是未来 Work Order 的唯一拆分依据。

### 精确前置 Contract / Behavior

- `CTR-ITEM-02-002`～`CTR-ITEM-02-005`：Host capability/opaque secret/root/storage truth。
- `CTR-ITEM-04-002`～`CTR-ITEM-04-007`：Operation/Attempt/ResultResource/canonical local history/recovery。
- `CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-10-009`、`CTR-ITEM-10-010`：Effect/reconciliation/approval。
- `CTR-ITEM-12-001`～`CTR-ITEM-12-005`、`CTR-ITEM-12-008`～`CTR-ITEM-12-010`：local hard upper bound、opaque grant、Host enforcement。
- `CTR-ITEM-17-001`～`CTR-ITEM-17-006`、`CTR-ITEM-17-009`～`CTR-ITEM-17-013`：ExternalAgent consumer、child isolation/result/delivery，不建第二Agent。
- `CTR-ITEM-20-001`～`CTR-ITEM-20-010`：Skill grant/package refs。
- `CTR-ITEM-22-009`～`CTR-ITEM-22-012`：`CatalogSourcePort`/inert `PackageDraft` 与 Plugin trust/Effect 的唯一 SDK owner；P2 ecosystem adapter 仍属 App/独立包。
- `CTR-ITEM-23-010`、`CTR-ITEM-32-001`～`CTR-ITEM-32-008`：connector/ContextSource provenance/cursor/content refs；Feed不复制Source owner。
- `CTR-ITEM-24-004`、`CTR-ITEM-24-005`、`CTR-ITEM-24-012`～`CTR-ITEM-24-015`：audit/redaction/privacy/evidence。
- `CTR-ITEM-25-011`～`CTR-ITEM-25-015`：local queue/Harness/Notification/Workspace boundary。
- 本 Item `CTR-ITEM-26-001`～`CTR-ITEM-26-019` 与 `BEH-ITEM-26-001`～`BEH-ITEM-26-018`。

### write owner / allowlist / denylist

ITEM-26 独占 `packages/sdk/src/p2/ports/**`、`packages/sdk/src/p2/domain/**`、`packages/sdk/src/p2/testing/**`、`packages/sdk/test/item-26/**`、`docs/adr/ADR-p2-capability-boundary.md`、`docs/adr/ADR-p2-remote-plugin-transport.md`、`docs/adr/ADR-p2-external-agent.md`、`docs/adr/ADR-p2-outbound-sync.md`。`CatalogSourcePort` 文件仍由 ITEM-22 独占；ITEM-26 仅为 App/独立包拥有的 P2 ecosystem adapter 记录 transport/attestation ADR，不创建 catalog/market owner。

禁止 production adapter/composition/network/process/storage、V1 public/root export、raw credential/path/address/body/transcript/screen、test fake被createRuntime选择、remote扩大local hard deny、第二Agent/Event/Tool/Plugin catalog/ITEM-04 journal owner、silent latest/LWW/replay、UI/Settings/account/channel/page/产品DTO、未登记vendor-in。

### 稳定 fixtures

| ID | Path | 来源/敏感性/许可 | 验收测试 |
|---|---|---|---|
| `FX-ITEM-26-001` | `packages/sdk/test/item-26/fixtures/capability-attestation-v1.json` | synthetic signed/invalid attestations | local∩remote effective capability、version/data residency |
| `FX-ITEM-26-002` | `packages/sdk/test/item-26/fixtures/remote-sandbox-v1.json` | synthetic bundle/region/egress | content-addressed bundle、none egress、TTL/unknown destroy |
| `FX-ITEM-26-003` | `packages/sdk/test/item-26/fixtures/worktree-v1.json` | synthetic roots/fingerprints | sub-root only、checkpoint-before-merge、unknown no repeat |
| `FX-ITEM-26-004` | `packages/sdk/test/item-26/fixtures/remote-ui-control-v1.json` | synthetic ITEM-31 observation/action | conformance、remote attestation、stale frame/target/selector zero input、sensitive resource refs |
| `FX-ITEM-26-005` | `packages/sdk/test/item-26/fixtures/collaboration-v1.json` | synthetic signed subjects/grants/context | deny-first/nondelegable/authored-quoted-overheard |
| `FX-ITEM-26-006` | `packages/sdk/test/item-26/fixtures/feed-v1.json` | synthetic batches/cursors | at-least-once/digest revision/gap/ack Effect |
| `FX-ITEM-26-007` | `packages/sdk/test/item-26/fixtures/external-agent-v1.json` | NX-LA-derived synthetic, no copied data | connect/capabilities/grants/summary/no transcript/unknown |
| `FX-ITEM-26-008` | `packages/sdk/test/item-26/fixtures/outbound-v1.json` | NX-DST-derived synthetic address/body canaries | typed adapter/redaction/approval/status/no resend |
| `FX-ITEM-26-009` | `packages/sdk/test/item-26/fixtures/sync-v1.json` | NX-SYN-derived synthetic histories/devices | cursor/gap/conflicts/no LWW/no local direct write |
| `FX-ITEM-26-010` | `packages/sdk/test/item-26/fixtures/remote-plugin-v1.json` | synthetic attestation/license/publish receipts | references CTR-22-009 only；fetch≠install；unknown publish |
| `FX-ITEM-26-011` | `packages/sdk/test/item-26/fixtures/unavailable-v1.json` | generated all-port matrix | every method zero effect structured unavailable |
| `FX-ITEM-26-012` | `packages/sdk/test/item-26/fixtures/nexus-feature-map-v1.json` | generated from 248 exact IDs | each applicable NX ID maps exact CTR/BEH; no prefix/range closure |
| `FX-ITEM-26-013` | `packages/sdk/test/item-26/fixtures/execution-location-handoff-v1.json` | synthetic local/remote committed checkpoints, unknown Effects and dual-active windows | committed-facts-only、CAS single-active、unknown→reconciliation、unavailable leaves current Run unchanged |

### 原子 Actions

表内同前缀紧凑写法（如 `VAL-ITEM-26-003～006` 或 own CTR `015～018`）严格展开为区间内每个完整 exact ID；生成 Work Order 时必须展开，区间/斜杠串本身不是 ID。

| Action | 精确 prerequisites/input | 单一 output 与 write owner | 失败/崩溃/交接边界 |
|---|---|---|---|
| `ACT-ITEM-26-001` | 全部本 Item CTR/BEH、`FX-ITEM-26-001/011/012` | P2 boundary/identity/effect/attestation domain + umbrella ADR；ITEM-26 | 无remote I/O；port/owner/effect/security变化→contract review |
| `ACT-ITEM-26-002` | `ACT-ITEM-26-001`、`FX-ITEM-26-002` | RemoteSandboxPort types/fake conformance；ITEM-26 | egress none default；credential separate；unknown no start/destroy replay |
| `ACT-ITEM-26-003` | `ACT-ITEM-26-001`、`FX-ITEM-26-003` | WorktreePort types/fake conformance；ITEM-26 | no physical path/root widening；merge needs checkpoint; unknown no repeat |
| `ACT-ITEM-26-004` | `ACT-ITEM-26-001`、`CTR-ITEM-31-001～006`、`FX-ITEM-26-004` | ITEM-31 remote UI-control adapter types/fake conformance；ITEM-26 | 不定义第二 UI 语义；typed action only；stale observation zero action；body resources sensitive |
| `ACT-ITEM-26-005` | `ACT-ITEM-26-001`、`FX-ITEM-26-005` | Scope/Grant/SharedContext ports/fakes；ITEM-26 | signed identity；deny-first；no credential/path/pending grant sharing |
| `ACT-ITEM-26-006` | `ACT-ITEM-26-001`、`FX-ITEM-26-006` | FeedPort types/fake conformance；ITEM-26 | at-least-once/gap explicit；poll≠ack；bounded subscription |
| `ACT-ITEM-26-007` | `ACT-ITEM-26-001`、ITEM-17 consumer CTR、`FX-ITEM-26-007` | ExternalAgentConnectorPort + ADR/fake；ITEM-26 | typed per-capability grants；no secondAgent/raw transcript；unknown no invoke replay |
| `ACT-ITEM-26-008` | `ACT-ITEM-26-001`、ITEM-24 privacy CTR、`FX-ITEM-26-008` | Destination/OutboundEffect ports + ADR/fake；ITEM-26 | typed address/payload；redact before prepare；unknown no resend |
| `ACT-ITEM-26-009` | `ACT-ITEM-26-001`、ITEM-04 local truth CTR、`FX-ITEM-26-009` | SyncPort + ADR/fake；ITEM-26 | no second journal/direct import；cursor/conflict explicit；unknown no push replay |
| `ACT-ITEM-26-010` | `ACT-ITEM-26-001`、`CTR-ITEM-22-009`、`CTR-ITEM-22-012`、`FX-ITEM-26-010` | remote Plugin transport/attestation ADR only；ITEM-26 | 不写port/registry；V1 production network=0 |
| `ACT-ITEM-26-011` | `ACT-ITEM-26-002`～`010`、`FX-ITEM-26-011` | all-port unavailable stubs/compile fakes；ITEM-26 | test-only marker；createRuntime/exports/examples不可达 |
| `ACT-ITEM-26-012` | `ACT-ITEM-26-011/013`、全部 fixtures 及 248-ID manifest | conformance/owner/Nexus exact mapping evidence；ITEM-26 | prefix/range 不能 closure；non-drop 缺 exact CTR/BEH fail；handoff 维护者 |
| `ACT-ITEM-26-013` | `A-33`、`CTR-ITEM-26-019`、`CTR-ITEM-17-017`、`FX-ITEM-26-013` | execution-location handoff port/ADR/fake；ITEM-26 | committed facts only；no active Turn/Pending/grant/secret/root/unknown/attachment；dual-active unknown 进 reconcile |

### Action 的 exact Contract / Behavior / Validation 绑定

| Action | Own CTR | Own BEH | Validation |
|---|---|---|---|
| `ACT-ITEM-26-001` | `001～009/018` | `001～008/017` | `VAL-ITEM-26-001～006` |
| `ACT-ITEM-26-002` | `001～010/018` | `001～009` | `VAL-ITEM-26-001/005/006` |
| `ACT-ITEM-26-003` | `001～009/011/018` | `001～008/010` | `VAL-ITEM-26-001/005/006` |
| `ACT-ITEM-26-004` | `001～009/012/018` | `001～008/011` | `VAL-ITEM-26-001/005/006` |
| `ACT-ITEM-26-005` | `001～009/013/018` | `001～008/012` | `VAL-ITEM-26-002/005/006` |
| `ACT-ITEM-26-006` | `001～009/014/018` | `001～008/013` | `VAL-ITEM-26-002/005/006` |
| `ACT-ITEM-26-007` | `001～009/015/018` | `001～008/014/017` | `VAL-ITEM-26-003～006` |
| `ACT-ITEM-26-008` | `001～009/016/018` | `001～008/015/017` | `VAL-ITEM-26-003～006` |
| `ACT-ITEM-26-009` | `001～009/017/018` | `001～008/016/017` | `VAL-ITEM-26-003～006` |
| `ACT-ITEM-26-010` | `001～009/018`、`CTR-ITEM-22-009`、`CTR-ITEM-22-012` | `001～008/017` | `VAL-ITEM-26-004～006` |
| `ACT-ITEM-26-011` | `005/006/009～018` | `001/002/007/008/017` | `VAL-ITEM-26-004～006` |
| `ACT-ITEM-26-012` | `001～019` | `001～018` | `VAL-ITEM-26-001～007` |
| `ACT-ITEM-26-013` | `001～009/018/019` | `001～008/017/018` | `VAL-ITEM-26-007` |

### 精确验证命令

下表 `same` 的字面值固定为 `/Users/yijunwang/code/prologue`，不得继承调用者 cwd；expected exit `0` 等价 Work Order 的 `[0]`。

| ID | program + argv | cwd | timeout | expected exit | Evidence |
|---|---|---|---:|---|---|
| `VAL-ITEM-26-001` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-26/remote-sandbox.test.ts","packages/sdk/test/item-26/worktree.test.ts","packages/sdk/test/item-26/remote-ui-control.test.ts"]` | `/Users/yijunwang/code/prologue` | 360s | `0` | CTR 001～012/018；BEH 001～011 |
| `VAL-ITEM-26-002` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-26/collaboration.test.ts","packages/sdk/test/item-26/feed.test.ts"]` | same | 300s | `0` | CTR 013/014/018；BEH 012/013 |
| `VAL-ITEM-26-003` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-26/external-agent.test.ts","packages/sdk/test/item-26/outbound.test.ts","packages/sdk/test/item-26/sync.test.ts"]` | same | 420s | `0` | CTR 015～018；BEH 014～016；NX-LA/DST/SYN generic mechanisms |
| `VAL-ITEM-26-004` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-26/unavailable.test.ts","packages/sdk/test/item-26/remote-plugin-owner.test.ts","packages/sdk/test/item-26/nexus-feature-map.test.ts"]` | same | 300s | `0` | V1 zero effect/no second catalog/exact 248-ID mapping/no N/A drop |
| `VAL-ITEM-26-005` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/architecture/p2-unreachable.test.ts","packages/sdk/test/architecture/p2-owner.test.ts","packages/sdk/test/public/p2-no-export.test.ts"]` | same | 240s | `0` | no production adapter/export/composition/deep import/product UI DTO |
| `VAL-ITEM-26-006` | `corepack` + `["pnpm","exec","tsc","-p","packages/sdk/tsconfig.json","--noEmit"]` | same | 120s | `0` | port/fake compile receipt under Git/CI test result |
| `VAL-ITEM-26-007` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-26/execution-location-handoff.test.ts"]` | same | 300s | `0` | CTR 019；BEH 018；single-active CAS、committed-facts-only、unavailable/unknown fail closed |

### rollback、部分提交与 执行者→维护者 handoff

本 Item无production state；ADR/type/fake变更可通过scoped diff回退。fake只模拟receipt/state，不得触发network/process/storage。未来adapter必须遵循：prepare staging可放弃；remote dispatch后只status/reconcile，不自动重放；local import由domain owner在全量验证后commit；grant/revoke/merge/send/push等Effect不能用“rollback”掩盖外部事实。

执行者 handoff 必含 scoped diff、fixture digests、全部 VAL、每port六要素与state/error/effect matrix、all-method unavailable zero-effect、no-export/composition architecture proof、RemotePluginCatalog唯一owner、NX-LA/DST/SYN及PLG/FED exact feature映射、Runtime fake test-only标记、API/package/vendor/product-DTO scan和 `无未决问题`。production adapter/public export/identity/credential/data residency/billing/effect/owner变化必须新Item并交维护者；WO 设计未完成时不得开始实现。

### Nexus capability mine

- `NX-LA-001..008` generic connector → `CTR-ITEM-26-015`、`CTR-ITEM-26-018`、`BEH-ITEM-26-014`、`BEH-ITEM-26-017`，ITEM-17 consumer；保留connect/capability/files/command/network/credential approval/audit。
- `NX-DST-*` generic destination/outbound → `CTR-ITEM-26-016`、`CTR-ITEM-26-018`、`BEH-ITEM-26-015`、`BEH-ITEM-26-017`；typed payload/redaction/audit/reconcile，不等同ITEM-25 local callback。
- `NX-SYN-*` local offline history归ITEM-04；remote cursor/conflict/device/audit → `CTR-ITEM-26-017`、`CTR-ITEM-26-018`、`BEH-ITEM-26-016`、`BEH-ITEM-26-017`。
- `NX-PLG/FED` generic plugin/feed 分别以 ITEM-22 唯一 CatalogSourcePort/inert draft 与 `CTR-ITEM-26-014` 收口；ITEM-22 不拥有市场，`NX-AUT-*` local 部分归 ITEM-25，cloud reliability deferred。

上述range只描述family owner；248个exact NX ID仍必须在feature disposition逐项出现并指向具体CTR/BEH，不能用prefix/range关闭。所有UI/Settings/account/channel/page/copy/产品DTO排除，Nexus N/A/退役不能作为通用机制drop证据。
