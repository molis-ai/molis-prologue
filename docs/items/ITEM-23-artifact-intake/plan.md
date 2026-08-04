# ITEM-23 Artifact / Intake 实施计划

## 目标与边界

本 Item 交付通用 Artifact 类型注册表、分类型 CRUD、关系/发布状态、mutation preview-confirm-revert、Intake 候选、ResultResource Harvest、Agent Artifact Tool，以及 P1 ContextSource provider/local/web/versioned index/search/citation/delete/checkpoint 机制，覆盖 AR-01～AR-09、T-19、ADM-06、SRC-01～SRC-10。

ContextSource 的原子 owner 映射为：`SRC-01` provider、`SRC-02` local、`SRC-03` web、`SRC-04` manifest、`SRC-05` operation、`SRC-06` search、`SRC-07` citation/binding、`SRC-08` lifecycle/delete、`SRC-09` connector checkpoint、`SRC-10` Mock/hostile fixtures。

Admin 与 Agent Tool 必须调用同一个 ArtifactApplicationService；不能形成双写 owner。大正文留在 ResultResource，Artifact 保存 exact resource/ref 与安全索引。D-05 决定 V1 内建类型集合；在决策冻结前，实施以可扩注册表为不变核心，不把推荐类型写成不可改的代码常量。

## 依赖

- ITEM-04：Operation/Attempt、ResultResource、journal 与 recovery。
- ITEM-06：ExactRef、类型 registry、CAS、owner 与稳定列表。
- ITEM-10：prepare/confirm、one-shot approval、Effect Ledger。
- ITEM-14：Artifact Tool 统一 Tool broker。
- ITEM-16：CP-04 mutation revert 与文件 checkpoint 边界。
- ITEM-19：Artifact relation 可引用 Memory ExactRef，不能导入 Memory repository。
- 决策 D-05：V1 内建类型推荐为 Goal/Task/Knowledge/Material/Note。

## Action 索引

唯一规范 Action 表位于本文“冻结执行规范 / 原子 Actions”；本节不复制 ID、文件 owner 或验收条件。

## 测试与失败注入

规范测试文件、fixtures 与 argv 只见“冻结执行规范”；本节仅说明失败注入范围。

注入类型冲突、relation cycle/越 owner、stale preview、content resource 过期、confirm 后崩溃、revert 与 update 并发、重复 Harvest、connector 超时和敏感来源正文。

## 退出门

- D-05 已形成可执行类型配置；注册表仍允许未来扩展且未知类型 fail closed。
- Admin 与 Artifact Tool 的同输入产生同 validator、policy、error 与 receipt。
- preview 为纯读；confirm 绑定 preview hash、expectedRevision 和 one-shot approval，revert 不宣称撤销外部副作用。
- Harvest 默认只创建候选，不静默 publish/写长期 Memory。
- Runtime/Mock parity、API Report、restart/concurrency/redaction 与无 Adeptify 依赖扫描通过。

## 冻结执行规范

本节把 P0 Artifact/Intake 与 P1 ContextSource 拆成独立原子 Action，但保持一个 Item owner；未来 Work Order 逐 Action 生成。D-05 只阻塞内建 Artifact type 配置，不阻塞可扩 registry 或 ContextSource mechanism。

### 精确前置 Contract / Behavior

- `CTR-ITEM-02-002`～`CTR-ITEM-02-005`、`CTR-ITEM-02-007`：Host opaque root/file/network、CAS/lease/SecureContent/migration。
- `CTR-ITEM-03-003`～`CTR-ITEM-03-005`、`CTR-ITEM-03-009`：Host network、deadline/cancel、usage/error truth。
- `CTR-ITEM-04-002`～`CTR-ITEM-04-007`：Operation/Attempt、ResultResource publish/orphan、canonical event/recovery。
- `CTR-ITEM-06-001`～`CTR-ITEM-06-007`：ExactRef、registry、CAS、attachment/list/mock。
- `CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-10-009`、`CTR-ITEM-10-010`：prepare/approval/Effect/reconcile。
- `CTR-ITEM-11-001`～`CTR-ITEM-11-005`、`CTR-ITEM-11-009`、`CTR-ITEM-11-010`：ContextPack budget/selection/pre-dispatch validation。
- `CTR-ITEM-12-001`～`CTR-ITEM-12-005`、`CTR-ITEM-12-008`～`CTR-ITEM-12-010`：root/network/sensitive/deny-first policy。
- `CTR-ITEM-14-001`～`CTR-ITEM-14-005`、`CTR-ITEM-14-008`～`CTR-ITEM-14-012`：唯一 Tool broker、safe web policy、ResultResource、error/consumer/version。
- `CTR-ITEM-16-001`～`CTR-ITEM-16-004`、`CTR-ITEM-16-009`、`CTR-ITEM-16-010`：CP-04 checkpoint/revert 文件边界；Artifact local CAS 不伪装文件 rewind。
- `CTR-ITEM-19-001`、`CTR-ITEM-19-004`、`CTR-ITEM-19-007`、`CTR-ITEM-19-009`：Memory只通过 ref/opt-in candidate，不被 Harvest 静默写。
- 本 Item `CTR-ITEM-23-001`～`CTR-ITEM-23-020` 与 `BEH-ITEM-23-001`～`BEH-ITEM-23-020`。

### write owner / allowlist / denylist

ITEM-23 独占：

- `packages/sdk/src/artifact/**`、`packages/sdk/src/public/artifact.ts`、`packages/sdk/src/composition/artifact-module.ts`、`packages/sdk/src/testing/artifact-test-kit.ts`；
- `packages/sdk/src/context-source/**`、`packages/sdk/src/public/context-source.ts`、`packages/sdk/src/composition/context-source-module.ts`、`packages/sdk/src/testing/context-source-test-kit.ts`；
- `packages/sdk/test/item-23/**` 与 `examples/five-domains/src/artifact.ts`。

Tool broker/内置 adapter root、Host/ResultResource/ContextPack/Memory/AppData repositories、shared exports/package scripts/SSOT 不在 allowlist。ArtifactApplicationService 是 Artifact 唯一 writer；ContextSourceApplicationService 是 Source/provider/manifest/binding/checkpoint 唯一 writer。两者可通过 exact ref 关联，禁止跨 repository 直写。

禁止 arbitrary repository/query/path/URL/connector object、raw credential/正文/event payload、implicit sync/refresh/upload、silent latest、第二 event/effect/resource owner、unbounded folder/index/search、产品 Source DTO、Flyleaf/Nexus/Pocket Museum UI/标签/收藏/页面/workspace/lifecycle、未登记 vendor-in。

### 稳定 fixtures

| ID | Path | 来源/敏感性/许可 | Oracle |
|---|---|---|---|
| `FX-ITEM-23-001` | `packages/sdk/test/item-23/fixtures/artifact-types-v1.json` | hand-authored；project-owned | type schema/revision/publication/relation closed rules |
| `FX-ITEM-23-002` | `packages/sdk/test/item-23/fixtures/mutation-intent-v1.json` | synthetic refs | preview purity、hash/policy/expiry/CAS/revert |
| `FX-ITEM-23-003` | `packages/sdk/test/item-23/fixtures/intake-harvest-v1.json` | synthetic ResultResource | candidate-before-promote、dedupe/provenance/consent |
| `FX-ITEM-23-004` | `packages/sdk/test/item-23/fixtures/provider-capability-v1.json` | synthetic descriptors | exact provider/capability/implementation drift |
| `FX-ITEM-23-005` | `packages/sdk/test/item-23/fixtures/local-tree-hostile-v1.json` | virtual Host tree/path canaries | containment/symlink/hardlink/device/sensitive/limits/replacement |
| `FX-ITEM-23-006` | `packages/sdk/test/item-23/fixtures/web-hostile-v1.json` | reserved addresses/redirect/MIME/decompression | one-shot URL policy、no subscription/background/network retry |
| `FX-ITEM-23-007` | `packages/sdk/test/item-23/fixtures/chunk-index-v1.json` | synthetic text/chunks | ordered chunk IDs/digests/provenance、manifest canonical bytes |
| `FX-ITEM-23-008` | `packages/sdk/test/item-23/fixtures/source-crash-v1.json` | deterministic stage faults | old ready revision、staging invisible、resume/unknown boundaries |
| `FX-ITEM-23-009` | `packages/sdk/test/item-23/fixtures/search-cursor-v1.json` | synthetic hits/actors | query/filter/actor/scope/revision cursor binding and drift |
| `FX-ITEM-23-010` | `packages/sdk/test/item-23/fixtures/citation-binding-v1.json` | synthetic exact refs | selected chunks/digests/expiry/revoked/stale pre-dispatch gate |
| `FX-ITEM-23-011` | `packages/sdk/test/item-23/fixtures/delete-impact-v1.json` | synthetic dependency graph | remove/archive/delete separation、key-first、cleanup resume |
| `FX-ITEM-23-012` | `packages/sdk/test/item-23/fixtures/connector-checkpoint-v1.json` | synthetic auth/cursor/pages | checkpoint after publish only、auth/schema/MIME drift、unknown no refetch |
| `FX-ITEM-23-013` | `packages/sdk/test/item-23/fixtures/product-dto-canary-v1.json` | names-only consumer canary | Flyleaf/Nexus/Pocket fields absent from public API/storage schemas |

### 原子 Actions

表内同前缀紧凑写法（如 `ACT-ITEM-23-003/004`、`FX-ITEM-23-007/008`）严格展开为多个完整 exact ID；生成 Work Order 时必须展开，斜杠串本身不是 ID。

| Action | 精确 prerequisites/input | 单一 output 与 write owner | 失败/崩溃/交接边界 |
|---|---|---|---|
| `ACT-ITEM-23-001` | CTR 001～009/012、BEH 001～010、D-05 when built-ins、`FX-ITEM-23-001/002` | Artifact domain/types/reducers/validators；ITEM-23 | 无 I/O；内建 types 仅配置；D-05未确认不猜常量 |
| `ACT-ITEM-23-002` | `ACT-ITEM-23-001`、前置 repository/resource/effect CTR | Artifact repository/content/checkpoint/connector ports；ITEM-23 | ports不暴露 raw store/credential/path；owner输入由Runtime派生 |
| `ACT-ITEM-23-003` | `ACT-ITEM-23-001/002`、`FX-ITEM-23-001` | Artifact type/CRUD/relation/publication唯一 service；ITEM-23 | schema/CAS前零写；snapshot immutable；Admin/Tool同 owner |
| `ACT-ITEM-23-004` | `ACT-ITEM-23-003`、`FX-ITEM-23-002` | preview/confirm/revert service；ITEM-23 | preview零写；confirm全 fingerprint复验；revert为新 mutation |
| `ACT-ITEM-23-005` | `ACT-ITEM-23-003`、`FX-ITEM-23-003` | Candidate/Intake service；ITEM-23 | candidate不自动 promote/publish/Memory；partial content不注册 |
| `ACT-ITEM-23-006` | `ACT-ITEM-23-005`、ResultResource CTR、`FX-ITEM-23-003` | Harvest service；ITEM-23 | resource不可读/owner不符零 candidate；重复返回原 receipt |
| `ACT-ITEM-23-007` | `ACT-ITEM-23-003/004/005/006`、ITEM-14 broker CTR | Artifact Tool declaration/adapter；ITEM-23 | 只委托 use-case；不直接写 repository/execute effect |
| `ACT-ITEM-23-008` | CTR 013/016/020、BEH 011/014/015/020、`FX-ITEM-23-004/007` | ContextSource/provider/manifest/binding domain + ports；ITEM-23 | 无 I/O；closed state/ref/cursor/manifest语义变化→contract review |
| `ACT-ITEM-23-009` | `ACT-ITEM-23-008`、Host root/file CTR、`FX-ITEM-23-005` | local-file/folder provider adapter；ITEM-23 | 每项 containment/identity；incomplete无 ready revision |
| `ACT-ITEM-23-010` | `ACT-ITEM-23-008`、Host URL policy、`FX-ITEM-23-006` | public-web one-shot provider；ITEM-23 | explicit operation only；unknown不重试；无 cookie/timer/subscription |
| `ACT-ITEM-23-011` | `ACT-ITEM-23-008/009/010`、`FX-ITEM-23-007/008` | parse/chunk/index Operation + atomic manifest publisher；ITEM-23 | staging invisible；old ready继续；partial orphan；unknown fetch stop |
| `ACT-ITEM-23-012` | `ACT-ITEM-23-011`、ITEM-11 binding gate、`FX-ITEM-23-009/010` | summary/search/cursor/citation/binding services；ITEM-23 | exact revision only；cursor drift显式；stale pre-provider zero dispatch |
| `ACT-ITEM-23-013` | `ACT-ITEM-23-011/012`、`FX-ITEM-23-011` | archive/remove/preview-delete/confirm-delete service；ITEM-23 | remove≠delete；key-first；不级联删AppData/Artifact；unknown reconcile |
| `ACT-ITEM-23-014` | `ACT-ITEM-23-008/011`、`FX-ITEM-23-012` | SourceConnector adapter/checkpoint/health service；ITEM-23 | checkpoint只在publish后；auth/drift fail closed；unknown不refetch |
| `ACT-ITEM-23-015` | `ACT-ITEM-23-003`～`014` | artifact/context-source public facades + composition；ITEM-23 | 未装配network/connector仍本地完整；root export交ITEM-01 |
| `ACT-ITEM-23-016` | `ACT-ITEM-23-015`、全部 fixtures | TestKits、Runtime/Mock parity、hostile/recovery evidence；ITEM-23 | Mock不伪造OS root/network/auth/secure delete |
| `ACT-ITEM-23-017` | `ACT-ITEM-23-015/016`、`FX-ITEM-23-013` | packed consumer + five-domain ref-only example；ITEM-23 | example无产品 DTO/deep import；只用 exact refs/receipts |

### Action 的 exact Contract / Behavior / Validation 绑定

| Action | Own CTR | Own BEH | Validation |
|---|---|---|---|
| `ACT-ITEM-23-001` | `001～009/012` | `001～010` | `VAL-ITEM-23-001/006` |
| `ACT-ITEM-23-002` | `004/006/009/010/012` | `002/003/005/009/010` | `VAL-ITEM-23-001/006` |
| `ACT-ITEM-23-003` | `001～004/007/008/012` | `001/002/004/006/008/010` | `VAL-ITEM-23-001/005` |
| `ACT-ITEM-23-004` | `001～004/008/009/012` | `002～006/008` | `VAL-ITEM-23-001` |
| `ACT-ITEM-23-005` | `001～005/007/008/012` | `001～006` | `VAL-ITEM-23-001` |
| `ACT-ITEM-23-006` | `002/003/005～009/012` | `001～005/007/008` | `VAL-ITEM-23-001` |
| `ACT-ITEM-23-007` | `001～004/007/009/012` | `002/003/006/008` | `VAL-ITEM-23-001/005` |
| `ACT-ITEM-23-008` | `013/016/017/018/019/020` | `011/014～020` | `VAL-ITEM-23-002～004/006` |
| `ACT-ITEM-23-009` | `013/014/016/020` | `011/012/014/015/020` | `VAL-ITEM-23-002/003` |
| `ACT-ITEM-23-010` | `013/015/016/020` | `011/013～015/020` | `VAL-ITEM-23-002/003` |
| `ACT-ITEM-23-011` | `013～016/020` | `011～015/019` | `VAL-ITEM-23-002/003` |
| `ACT-ITEM-23-012` | `016/017/020` | `014～017/020` | `VAL-ITEM-23-003` |
| `ACT-ITEM-23-013` | `016/017/018/020` | `014/017/018/020` | `VAL-ITEM-23-003/004` |
| `ACT-ITEM-23-014` | `010/013/016/019/020` | `009/011/014/015/019/020` | `VAL-ITEM-23-004` |
| `ACT-ITEM-23-015` | `001～020` | `001/010/011/020` | `VAL-ITEM-23-005/006` |
| `ACT-ITEM-23-016` | `006/020` | `002～007/010～020` | `VAL-ITEM-23-001～005` |
| `ACT-ITEM-23-017` | `007/012/013/017/020` | `001/010/016/017/020` | `VAL-ITEM-23-005/006` |

### 精确验证命令

下表 `same` 的字面值固定为 `/Users/yijunwang/code/prologue`，不得继承调用者 cwd；expected exit `0` 等价 Work Order 的 `[0]`。

| ID | program + argv | cwd | timeout | expected exit | Evidence |
|---|---|---|---:|---|---|
| `VAL-ITEM-23-001` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-23/artifact-domain.test.ts","packages/sdk/test/item-23/artifact-crud.test.ts","packages/sdk/test/item-23/mutation.test.ts","packages/sdk/test/item-23/intake-harvest.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-23/VAL-ITEM-23-001.json"]` | `/Users/yijunwang/code/prologue` | 360s | `0` | CTR 001～009/012；BEH 001～010 |
| `VAL-ITEM-23-002` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-23/source-provider.test.ts","packages/sdk/test/item-23/local-hostile.test.ts","packages/sdk/test/item-23/web-hostile.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-23/VAL-ITEM-23-002.json"]` | same | 360s | `0` | SRC-01～03；CTR 013～015/020；BEH 011～013 |
| `VAL-ITEM-23-003` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-23/source-build-recovery.test.ts","packages/sdk/test/item-23/source-search-binding.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-23/VAL-ITEM-23-003.json"]` | same | 420s | `0` | SRC-04～07；CTR 016/017/020；BEH 014～017 |
| `VAL-ITEM-23-004` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-23/source-delete.test.ts","packages/sdk/test/item-23/connector-checkpoint.test.ts","packages/sdk/test/item-23/parity-redaction.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-23/VAL-ITEM-23-004.json"]` | same | 360s | `0` | SRC-08～10；CTR 018～020；BEH 018～020 |
| `VAL-ITEM-23-005` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-23/local-first.test.ts","packages/sdk/test/item-23/tool-owner.test.ts","packages/sdk/test/public/artifact-context-source-package.test.ts","packages/sdk/test/architecture/product-dto-boundary.test.ts"]` | same | 300s | `0` | no implicit sync/second owner/deep import/product DTO/Adeptify runtime path |
| `VAL-ITEM-23-006` | `corepack` + `["pnpm","exec","tsc","-p","packages/sdk/tsconfig.json","--noEmit"]` | same | 120s | `0` | public/port/API typecheck receipt under `artifacts/evidence/item-23/` |

### rollback、部分提交与 Luna→Sol handoff

Artifact/Source snapshots 发布后 immutable，只用新 revision/tombstone/compensation；preview/staging 可丢弃。Source build 只在完整 manifest CAS 后公开，旧 ready revision保持；partial chunks按 ResultResource orphan规则。delete 先 revoke/key destroy，再 durable tombstone，blob/index cleanup 可恢复；已经撤 key 不回滚为可读。connector/web dispatch unknown先对账，无证明不重放。任何 public/port、product ownership、containment/URL、manifest/cursor/citation/delete/recovery/Effect 或 allowlist变化立即停工进入 `contract_review_required`。

Luna handoff 必含 scoped diff、fixture digests、全部 VAL receipts、D-05实际配置证明、Admin/Tool same-writer、ContextSource SRC-01～10逐项证据、directory/web/connector hostile matrix、atomic old-ready/restart、citation pre-dispatch、delete key-first、local-first zero-network、Runtime/Mock parity、API/package/vendor/product-DTO scan与 `unresolved=[]`。Luna不可用不得派发。

### Nexus capability mine / 产品边界

- `NXC-016 artifact-intake-harvest-mutation` → `reshape` 到 CTR 004/005/009/010/012 与 BEH 001/005/008/009；保留 single writer、candidate、preview-confirm、provenance、unknown reconcile。
- Nexus Context/reference/intake feature evidence → `reshape` 到 CTR 013～020 与 BEH 011～020；保留 provider exact revision、source build/search/citation/checkpoint/delete runtime mechanism。
- `NXC-017 host-callback-card-action-writeback` 只允许 exact target/idempotent application command；Card renderer/copy归 App，ITEM-24 只投影。

Nexus UI/Shell/Library页面/Source产品对象，以及 Flyleaf Source、Pocket Museum Exhibit 等 DTO/生命周期为 `app-owned | drop`；产品退役不构成删除通用 ContextSource/Artifact runtime 能力的证据。
