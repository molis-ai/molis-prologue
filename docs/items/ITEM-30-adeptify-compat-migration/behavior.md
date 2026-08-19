# ITEM-30 Adeptify Compat 与迁移 Behavior

Behavior version：`1.0.0-draft.1`。所有 fixture 固定 source/consumer revision、manifest version、target Contract ID 与 digest；任何“当前最新”解析都视为失败。

## 行为表

### BEH-ITEM-30-001 — exact snapshot 与完整 inventory

给定 clean repository 与 exact revision/role/scope，scanner 生成 immutable source snapshot，并把 public export、legacy callsite、consumer callsite、capability 和 data entry 稳定排序。Adeptify current SDK/Host/migration 与 frozen Nexus mine 必须生成两个不可互换的 snapshot；相同输入得到相同 digest，源码、API report、callsite 或 role/scope 任一改变都会生成不同 snapshot。`adeptify-sdk-surface-disposition.json` 必须与 API Report 的 5 个入口、442 个 export row、289 个不同名称集合严格相等，每个名称恰好属于一个 group 且 group 的 CTR/BEH 都存在；`consumer-source-lock.json` 另冻结四消费者生产 import file/specifier/symbol 与 scenario-required CTR/BEH。coverage 只有在 surface 与 consumer 两条链都零未分类/重复/漂移，且四个 Work Order exact-set 与 lock 相等时成功。

### BEH-ITEM-30-002 — disposition validation

每条 entry 只能选择 `vendor | reshape | app-owned | drop` 之一，并且必须选择 `canonical | compat | data-migrate | none` 之一作为 migration mechanism。published symbol group 还必须声明 `equivalent | expanded | superseded-for-safety | product-owned` functional coverage、canonical exposure 与 replacement；`drop` 只能删除重复/危险签名，仍须绑定接管功能的 exact CTR/BEH。`keep` 输入必须归一为 vendor/reshape，`adapter` 必须归一为 mechanism=`compat`。vendor 缺 approved VENDOR ref、reshape 缺 exact frozen target CTR、app-owned 缺 named owner/boundary、drop 缺允许的 reason/evidence/replacement，或 disposition/mechanism 组合非法，都在生成 compat、复制源码或迁移数据前失败。

### BEH-ITEM-30-003 — Nexus 是 capability mine

validator 先从固定 revision 与 checklist digest 复算 248 个 exact `NX-*` ID、标题、section、line、source status/priority，再与 feature disposition index 做集合相等、唯一性与 deterministic digest 校验。每个非 drop feature 都必须有真实 target requirement/Item/CTR/BEH、SDK mechanism、排除的产品 surface 与 source/test/consumer evidence plan；family 只作导航，不能关闭 feature。通用 Session、Character、Plan、Intervention、Tool/Skill、HITL、recovery、Result、TaskBoard、delivery、model diagnostics、Context/Source、references、history、Harvest、Host writeback、pending repair、Card protocol、Local/External Agent、Destination、Sync、Feed、automation、privacy/usage 和 worker lifecycle 必须 `vendor|reshape`，或在产品条件/DTO 确属 App owner 时 `app-owned` 并保留具名 SDK mechanism。Nexus 退役、`not-applicable` 或 `N/A` 不能作为 drop 理由；drop 只接受纯 renderer/page/route/theme/i18n/copy/Shell/view composition 或有负面证据的 stub/重复入口。

### BEH-ITEM-30-004 — vendor fail-closed

source entry 即使逻辑合格，只要 revision、license、copyright、relative file、destination 或 `docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md` approved ref 任一缺失，就不得复制。批准后只复制登记文件与范围，并运行来源 header、digest 和 package integrity scan；相邻未登记文件不会因目录级 glob 被带入。

### BEH-ITEM-30-005 — pure compat happy path

已证明的 consumer legacy input 经 consumer-specific adapter 变成 canonical command，保留 exact identity/idempotency/owner/effect intent；canonical output/error 再映射到该 consumer 所需形状。adapter 无 I/O、状态、retry 或 identity generation。同一输入和 canonical receipt 总是产生相同输出。

### BEH-ITEM-30-006 — compat validation 与安全边界

未证明的 export、模糊/latest ref、unknown error、raw Host/storage/secure-content/invoke、跨 owner ref 或超界正文被拒绝。adapter 不返回 secret、Host handle、raw Provider frame 或本机路径；大正文保持 ResultResource ref。compat 无法表达 canonical safety state 时失败，不降级语义。

### BEH-ITEM-30-007 — cancel、timeout 与幂等

inventory scan、data prepare/apply、conformance 与 cutover verify 接受 AbortSignal / bounded timeout。取消只停止尚未提交的工作；已 commit 的 migration/cutover 通过原 idempotency key 返回 receipt。相同 key + 相同 fingerprint replay 原结果；相同 key + 不同 snapshot/manifest/consumer 返回 conflict，不重新执行。

### BEH-ITEM-30-008 — data migration happy path

inspect 验证 source schema/count/digest，prepare 生成 deterministic identity map，apply 只调用 canonical owner 的 import command，verify 对账 count/digest/exact refs。credential 只产生 `reenter` task，不读取/复制 secret；authorized root 只产生 `reauthorize` task，不迁移旧权限 token。成功 receipt 足以重启后继续 verify。

### BEH-ITEM-30-009 — data crash、corruption 与 rollback

apply 前崩溃无新数据；逐批 commit 后崩溃以 receipt/idempotency 继续，不能重复 identity；结果未知进入 `reconciliation_required`。checksum/schema/corrupt row 失败隔离记录并阻止 cutover。含正文的 reverse package 必须先验证 package/blob checksum、owner 与 `providerKeys/keychainRefs/tokens/rawProviderPayloads` exclusion，再经 Host SecureContent 重加密并保存 source→target content-ref map；secret/root 仍只产生 reenter/reauthorize task。rollback 只删除该 migration receipt 创建的记录或恢复 exact snapshot，不影响切片外数据；产品 Domain materialization 是 App transform；rollback 失败保持明确 evidence gap。

### BEH-ITEM-30-010 — concurrent migration 与 cutover CAS

同一 consumer/slice 同时最多一个 migration/cutover lease。两个 worker 竞争时只有有效 fencing token + expectedRevision 的命令成功；旧 token 无权 commit。不同 slice 可以并行，但若 target owner/collection 重叠必须由 dependency graph 串行，不能 last-write-wins。

### BEH-ITEM-30-011 — single-call-chain cutover

shadow 阶段只有旧 owner 能执行，新路径只允许 read compare、pure prepare 或 recorded fixture replay。commit transaction 先验证旧 owner fence 和新 owner readiness，再把 liveCallOwner 从 old 原子切到 new；任何可执行快照都不允许 old/new 同时 enabled。Provider、Tool、Host Effect 和写入计数 probe 必须证明单调用链。

### BEH-ITEM-30-012 — cutover crash / rollback / reconcile

commit 前崩溃保持 old live；commit durable 后 caller 未收到结果时用 cutover ref/owner receipts reconcile，禁止重复切换或同时启用两侧。观察期出现可归因失败可 fenced rollback 到 old；若新侧已产生不可逆或结果未知 Effect，则进入 `reconciliation_required`，不能自动回切后重放。

### BEH-ITEM-30-013 — 四消费者独立 conformance

Flyleaf、Elsewhere、Collision、Pocket Museum 各自在无 sibling source 的临时目录安装同一 Prologue tarball，并分别运行 compile、行为、Runtime/Mock parity、真实 Tauri Host 与 dependency/import scan；运行前 `consumer-source-lock.json` 的 clean HEAD、dependency、production import 与 CTR/BEH exact-set 必须全部通过。Elsewhere 的 connection test 必须调用 `CTR-ITEM-03-010` fixed probe，reasoning disabled、tiny output 且不能注入 prompt/endpoint；五步 journey progress 只映射 canonical Operation events，步骤词汇 App-owned。Collision 的 verdict 固定 2～6 个 ordered mixed text/image/web refs、schema/fingerprint v2 与完整 dynamic lineage，并额外复验 `CTR-ITEM-21-014` / `BEH-ITEM-21-016`：exact process-local attachment 重新挂接、descriptor/fingerprint/trust 校验、统一 broker/policy/approval 先于 callback，且 callback/object 不持久化、不退化成 stdio/HTTP fallback。Pocket Museum 的 verdict 复验 `CTR-ITEM-13-013` / `BEH-ITEM-13-011` 到 `CTR-ITEM-04-014` / `BEH-ITEM-04-021` 的完整链路：8～30 个 Host opaque files、128 MiB 成功与 512 MiB 边界、native direct-to-staging、整批 atomic publish、cancel/crash/orphan reconcile、JS heap/IPC 零 file bytes/path。Flyleaf 的 verdict 额外复验 command input/registry fingerprint、observed/retained/returned bytes、lossy/truncate、journal locked/corrupt、protocol invalid、inspect/replay no-rerun；其 production shell/workspace/search/command UI 仍为 App owner。每个 verdict 绑定其 exact consumer revision、manifest 与 scenario receipt set；一个通过不能补齐另一个失败或未运行的 Gate。

### BEH-ITEM-30-014 — consumer-specific ownership

Flyleaf 的 notebook/项目对象、Elsewhere 的 journey、Collision 的 docket/feedback、Pocket Museum 的 workspace/exhibition 均由各 App owner 管理；Prologue 提供 AppData、ResultResource、Effect、trusted process-local MCP attachment 与 opaque native source intake 等通用边界。compat 不建第二 repository、不把 ResultResource 当产品 query DB、不让 consumer 绕过 canonical command，也不把 Collision 的 callback 或 Pocket Museum 的文件路径/字节变成公开 SDK 配置。Quick App preset、starter matrix 和 Host-swap 的唯一 owner 是 ITEM-01；本 Item 只产生迁移消费者证据。

### BEH-ITEM-30-015 — Runtime / Mock parity 与 Host truth

test kit 与 production tooling 共享 manifest validator、disposition rules、cutover reducer、idempotency 和 error codes。Mock 可以注入 slow/corrupt/conflict/crash fixtures，但不能声称已验证真实 Keychain、sandbox、network、filesystem、Tauri 或 OS crash。四个真实 Host Gate 不能由 memory fake 替代。

### BEH-ITEM-30-016 — removal 与零 Adeptify 依赖

某 compat slice 只有在 consumer count、imports、dependencies、legacy state keys、old owner calls 全为零、post-cutover old-owner write guard 连续通过且观察窗完成后才能删除；guard 只允许具名 migration/read-only bridge/docs，不允许旧 durable-write surface 扩张。删除使用 API report + clean consumer 验证。最终 lockfile、source、tarball、examples 与 CI 均无 `@adeptify/*`、Adeptify checkout、path/git runtime dependency、deep import 和未登记 vendor。仍有 consumer、guard receipt 缺失/漂移/violation 时 Gate 返回 blocked receipt，不先删再修。

### BEH-ITEM-30-017 — consumer migration recipe

每个 consumer-shaped fixture 成功后，从 exact source-lock row、同一 Prologue tarball 与 compat slice 生成一份 `ConsumerMigrationRecipe`。recipe 固定 package manager/lockfile、允许改动的相对路径、install/validation argv、cwd、timeout 和所需 macOS/Tauri 能力。它只允许在 exact revision 创建的临时 detached worktree 中执行；不得直接修改开发者的消费者工作区，也不得读取未跟踪文件、`.env`、credential 或 Keychain。

### BEH-ITEM-30-018 — consumer conformance run

runner 在临时 detached worktree 中应用 tarball/compat patch，只改 recipe allowlist，然后按固定顺序运行全部 command。任一命令失败立即停止并返回失败；真实 Tauri Host conformance 不能由 Web/TestKit 替代。只有 changed paths 是 allowlist 子集、所有命令 exit 0、tarball/recipe digest一致，且 `@adeptify/*`、deep import、secret finding 均为零时才返回 `ConsumerConformanceResult(verdict="passed")`。结果写普通测试输出，临时 worktree 始终清理，不在 Prologue 或消费者仓库生成 evidence/manifest 文件。

### BEH-ITEM-30-019 — 已捕获 surface/lock JSON 闭包（001-A）

给定两份已经是值的 surface disposition 与 consumer source lock，Domain 在零 I/O 下验证：5 个入口、442 行、289 个唯一符号、28 个 group、每个符号恰好一组、四消费者 production import 均可迁移、current/nexus revision 与 leftover pin 及跨文件字段三等。合法输入得到同一冻结计数对象。wrapper extra-key、少入口、重复分配、不可迁移 consumer symbol、role 混用或 revision 与 pin 漂移分别映射 `CTR-ITEM-30-017` 稳定错误。不读 `repositoryPath`/`repositoryRoot`、不 git、不 Host、不把 live HEAD 当闭包证据。

### BEH-ITEM-30-020 — 注入 catalog 的 target Contract 闭集（001-B）

给定 001-A 已能接受的 surface/lock 值，外加一份注入 catalog（`catalogRevision` + exact `contractIds`/`behaviorIds`），Domain 先跑 001-A，再把 group 声明的 CTR/BEH 与 catalog 求交。001-A 失败原样返回。catalog 空 revision 映射 `MIGRATION_TARGET_CONTRACT_UNFROZEN`；wildcard/非 exact id 映射 `MIGRATION_TARGET_CONTRACT_PATTERN_FORBIDDEN`；缺声明 id 映射 `MIGRATION_TARGET_CONTRACT_MISSING`。不读 `docs/`，不 git，不 Host。

## 行为退出门

- `BEH-ITEM-30-001`—`018` 均有确定 fixture、stable error expectation 与实际 receipt ref。`BEH-ITEM-30-019` 只关闭已捕获 JSON 闭包；不能替代 001 的 live snapshot 或四消费者 detached-worktree Gate。
- Adeptify published SDK 的 5 个入口、442 个 export row、289 个不同名称全部逐 exact symbol 唯一处置；四消费者当前使用的 symbol 没有 `drop/none/no-exposure` 迁移结果。
- Nexus 248 个 exact feature ID 集合相等、各出现一次、design gap=0，且每项有 source/test/consumer evidence plan；通用能力没有仅因产品退役或 N/A 而 drop。
- 四消费者 evidence 独立、首个真实纵切为单调用链、data migration 可 restart/rollback、unknown outcome 零自动重放。
- 四个 synthetic conformance tests 与四个真实 consumer detached-worktree conformance tests 分开计数；只有后者能证明真实 App build/test/Tauri Host 和低成本迁移。
- 未分类 entry、未经批准源码复制、永久 compat owner、生产 shadow execute、双写/双请求、Mock 虚报 Host 或残余 Adeptify dependency 任一出现，均阻止 Item 关闭。
