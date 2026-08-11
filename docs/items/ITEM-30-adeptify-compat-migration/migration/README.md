# Adeptify → Prologue 迁移设计索引

状态：设计审计，未进入实现

审计日期：2026-08-08

Prologue 基线：当前设计工作树；精确设计 digest 由 Work Order `sourceSnapshot` 与 trace manifest 拥有，不在本文复制。

Adeptify current SDK/Host/migration：`02401953a1a0bcf0962a35b8ad7382fb6529e621`；frozen Nexus capability mine：`409f9ff2efb1b8748aeff363757e4fcfd7c71271`。

## 目的与边界

本目录把 Adeptify 当前源码中的公开 API、真实调用者和关键写入 owner，映射到 Prologue 已冻结的 Item / Contract。它回答四个问题：

1. 哪些能力可最小 vendor、哪些必须 reshape、哪些归 App owner、哪些直接 drop；迁移 adapter 只是另一个执行轴；
2. 每个能力最终由哪个 Prologue Item 拥有；
3. 如何按纵向切片迁移，且不产生双请求、双写和第二个事实源；
4. 每个切片必须用什么消费方 fixture 和失败证据验收。

当前阶段只产生设计、Contract、Behavior、Work Order 与追踪文档，没有复制 Adeptify 源码或进入产品实现；requirements、architecture、SSOT 与 Item 文档会随设计裁决同步更新。一骏已以 Adeptify 作者身份授权 Prologue 为替换 SDK 复制、修改和再发布相关源码；RC 阶段默认 private/proprietary。任何实际 vendor-in 仍须先按 `docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md` 登记精确文件、来源 revision、改造点、目标位置和审批。

## 阅读顺序

- [`adeptify-api-inventory.md`](./adeptify-api-inventory.md)：发布 SDK、旧 public-api、关键 owner 与风险的逐组盘点。
- [`adeptify-sdk-surface-disposition.json`](./adeptify-sdk-surface-disposition.json)：published SDK 5 个入口/442 个 export row/289 个不同名称的逐 exact symbol 机器处置；[`audit-adeptify-sdk-surface.rb`](../../../../scripts/migration/audit-adeptify-sdk-surface.rb) 验证 source、唯一分组、CTR/BEH 与 consumer migration closure。
- [`consumer-source-lock.json`](./consumer-source-lock.json)：四消费者 current HEAD、production import exact set、行为漂移、external write/command envelope 与 scenario-required CTR/BEH 的机器真相；[`audit-consumer-source-lock.rb`](../../../../scripts/migration/audit-consumer-source-lock.rb) 验证 source 及 synthetic-packet + external-evidence 两类 Work Order 的 union 投影。
- [`consumer-migration.md`](./consumer-migration.md)：Adeptify Shell/Nexus 与 Elsewhere、Pocket Museum、Collision、Flyleaf 的真实调用链和切换方案。
- [`vendor-slices.md`](./vendor-slices.md)：可执行的纵向源码切片、明确排除项与验收 fixture。
- [`nexus-capability-manifest.yaml`](./nexus-capability-manifest.yaml)：Nexus 每项能力的 source/disposition/target/evidence 机器清单；产品退役不是关闭证据。
- [`nexus-feature-disposition.yaml`](./nexus-feature-disposition.yaml)：source checklist 的 248 个 exact feature ID 逐项 disposition 索引；任何缺失、重复、仅用 prefix/range 代替，或把 Nexus 的本期/N/A 直接当成 Prologue scope/disposition，都会让 MIG-07 fail closed。当前设计计数为 `vendor 9 / reshape 139 / app-owned 82 / drop 18`；35 个 capability family 中 33 个被 exact feature 直接引用，另 2 个（Checkpoint、Hooks）来自横切基础能力而非独立 checklist feature。`NX-AUT-004` 按 D-12 边界归 App-owned condition evaluator + explicit enqueue，ITEM-25 仍拥有 durable Job/idempotency/lease/fence/recovery，因此当前 feature-level design gap 为 0。

`nexus-feature-disposition.yaml` 的每个 entry 必须至少包含：`featureId`、source title/section/status/priority、`familyId`、独立的 `disposition` 与 `migrationMechanism`、Prologue priority、行为拆解、SDK mechanism、excluded product surface、exact target requirement/Item/CTR/BEH、理由和 evidence plan。约束如下：

- `featureId` 必须与固定 checklist 的 248 个 ID 一一相等，顺序可变但不得缺失、重复或使用范围；source title/status 必须能从固定 commit 重算。
- `source status/priority` 与 `prologuePriority/disposition` 正交；Nexus 的 N/A、P2 或历史未验收不能自动导出 Prologue `drop/deferred`。
- `vendor/reshape` 必须有至少一个 exact target Item、CTR 和 BEH；`vendor` 还必须有 per-file `VENDOR.md` gate。
- `app-owned` 必须同时写清 App 拥有什么、Prologue 提供哪个 generic mechanism/port/ref/receipt，以及该 mechanism 的 exact CTR/BEH；如果完全没有 SDK mechanism，应改判为有证据的 `drop`。
- `drop` 只允许纯 UI/Shell/route/theme/copy/view-model 或已证明无 owner 的 stub；target 数组为空，但必须有 excluded surface、negative package/import evidence 和理由。
- `migrationMechanism` 只可为 `canonical | compat | data-migrate | none`，不得用 `keep/adapter` 旧词汇代替。
- 任何 target CTR/BEH 不存在、source revision/digest 不匹配、或非 drop entry 没有 evidence plan，都会让 ACT-003A 与 MIG-07 fail closed。

## 迁移词汇

每项必须分别记录两个正交结论，禁止把 `adapter` 与源码/能力归属混成一列。

| Capability disposition | 含义 | 允许的结果 |
|---|---|---|
| `vendor` | 通用 Runtime owner 与行为符合 Prologue 不变量，且逐文件复制比重写更合适 | 授权 + VENDOR 登记后最小复制并改成 Prologue 名称/错误/边界 |
| `reshape` | 能力通用，但现有 owner、状态机、安全边界或公开形状不合格 | 先冻结 Item Contract，再改造或 clean rewrite；不可直接 re-export |
| `app-owned` | 产品对象、Prompt、UI、workflow 或具体 adapter 应留在消费者 | SDK 只提供窄机制/port/ref；不接管产品事实源 |
| `drop` | 重复入口、不安全低层 facade、无 owner stub 或纯产品壳 | 不进入 Prologue canonical/compat surface |

| Migration mechanism | 含义 |
|---|---|
| `canonical` | 消费者直接改用 Prologue public facade |
| `compat` | 临时 `@prologue/adeptify-compat` 参数/ref/error 投影；必须有 consumer、退出日期和删除 Gate |
| `data-migrate` | 一次性版本化数据迁移；不创建常驻第二 owner |
| `none` | 无消费者迁移工作；对应能力已 app-owned 或 drop |

## 审计结论

1. `@adeptify/client-core@1.1.0` 的 API report 记录 5 个入口、442 个“导出符号”，但这是按入口重复计数；只有 289 个不同名称。根入口的 153 个名称全部与 `model-runtime` 重复，后者只多两个 legacy 类型。Prologue 不复制这组重复入口，但 289 个名称已全部逐 symbol 映射到 28 个 canonical capability group；未分类/重复/consumer 无迁移条目均为 0。
2. Adeptify Shell 的真实入口仍是 `adeptify-next/client-core/ts/public-api/index.ts`。生产代码从该 barrel 使用 559 个不同名称；Shell 没有启动 `createClientCoreRuntime`，只混用了新 SDK 的 provider registry / Tauri transport。因此发布 SDK 不是 Shell 当前的 canonical runtime，也不能被直接视为完整替换基线。
3. 发布 SDK 中持久化 ProductFunction operation 与进程内 raw ModelCall operation 并存；model resolution receipt 也只存在进程内。Prologue 必须由 ITEM-03/04/05 统一耐久性、幂等和恢复语义。
4. `createClientCoreCapabilities` 自己持有状态 key 和写队列，Flyleaf 同时创建三个实例。迁移时必须收敛为一个 Runtime / Tool / Effect owner；禁止为每个 capability 建立独立状态 owner。
5. Tauri Host 公开了 raw storage、secure content、文件修改和命令执行。Elsewhere 直接用 Host 构建产品 repository，Flyleaf 直接调用文件/命令端口。Prologue Host 必须保留为执行边界，但 App 公共 facade 不暴露可绕过 application service 与 EffectPipeline 的能力。
6. capability side-effect 只有 `none | possible`，approval 只有 `none | required`，不能表达 Prologue 的 effect class、policy、sandbox、receipt 与 crash-window unknown。相关 API 全部 `reshape` 到 ITEM-10/12/14。
7. `MemoryClientCoreHost` 扩展 `TauriClientCoreHost` 且声明 `kind: "tauri"`；Flyleaf 在 web 路径把它当默认运行 Host。Prologue mock 必须显式声明能力缺口并 fail closed，不能伪造生产 Host、安全存储或 sandbox 保证。
8. 四个外部消费者当前都通过 `file:../adeptify/.../sdk` 安装。最终验收必须使用同一 Prologue package tarball，在各 consumer owner 授权的 exact clean revision 上按 packet 的 exact write allowlist 与命令序列执行，并导入真实 App/Rust/Tauri evidence；Prologue 内 synthetic fixture 不能替代该证据。accepted receipt 还必须证明无 `@adeptify/*`、无 deep import、无 path/git runtime dependency 与 secret finding。
9. Nexus 虽然产品目标是退役，但源码是 Prologue 的 capability mine：通用 runtime/domain 能力必须逐项选择 `vendor/reshape/app-owned/drop`，并另列 `canonical/compat/data-migrate/none` 迁移机制。Card renderer、Feed 产品实体/页面、具体 Artifact UI、主题、产品认证流程、i18n、Shell composition 和产品写入 owner 由产品层拥有或直接淘汰，不形成永久兼容面；Card declarative action/result protocol、Feed cursor/checkpoint/ack/dedup port 仍分别由 ITEM-24/26 下沉。
10. Current Adeptify command Host 与 Cognia reverse-migration 是 frozen Nexus revision 之后的新证据，必须进入 current role snapshot，不能反向改写 248 `NX-*` identity。Command 的三层 byte truth/journal/protocol进入 ITEM-13；Cognia package exclusion、SecureContent re-key、read-only bridge 与 write guard 进入 ITEM-30，产品 Domain materialization 留 App。
11. Current consumer drift 已机器锁定：Elsewhere connection diagnostic 必须关闭 reasoning；Collision 是 2～6 mixed fragments + schema/fingerprint v2 + dynamic lineage；Flyleaf 已直接消费 authorized-root command 且新增 product shell。它们分别是既有 canonical mechanism 的验收扩充，不成为新的 Journey/Fragment/Shell SDK entity。

## 迁移总门

每个纵向切片都必须同时满足：

- 唯一入口来自 `@prologue/sdk` 或其明确子路径；
- 一个资源只有一个 application write owner；旧路径先只读校验，再关闭旧写入，最后切新写入；
- 外部副作用只能走 `prepare → policy/approval → execute → receipt`；结果不确定时进入 `reconciliation_required`，不得自动重放；
- public ref 使用精确 `id + version/revision`，公开错误为稳定机器码和有界安全上下文；
- Runtime 与 Mock 共享 Contract 和状态机，但 Mock 不声称 Host 才能保证的能力；
- 大正文、二进制和多模态只通过 `ResultResource` 传递；事件与错误只保留摘要和 ref；
- API report、contract/behavior tests、runtime/mock parity、package tarball 和 clean-consumer fixture 一起通过；
- 迁移完成后扫描 `@adeptify/*`、deep import、path/git dependency、secret、未登记 vendor 文件和第二写入 owner。
- cutover 后旧 owner 必须有连续 write-guard receipt：只允许具名 migration/read-only bridge/docs，任何 durable-write surface 扩张都阻止 observing/removal。

## 证据方法

结论来自当前 revision 上的只读源码审计，包括：

- `package.json` exports 与生成的 `API_REPORT.md`；
- TypeScript AST 对 legacy public-api import 的声明数、不同符号数、生产/测试调用点统计；
- `rg` 对 runtime composition、repository、operation、Host 与外部消费者调用点的追踪；
- 四个消费者仓库各自的 `package.json`、SDK bootstrap、Host bridge、domain service 和 UI orchestration；
- Rust Host 的 authorized-root、file mutation、command、secure-content、network transport 源文件与测试。

所有路径均相对于文档中注明的仓库根；不可只凭本文复制代码，必须回到锁定 revision 验证精确内容。

## 尚未覆盖

- 没有运行任何真实 Provider、Tauri UI 或 OS sandbox smoke；本次是静态设计审计。
- 没有承诺把约 1,602 个 legacy barrel 可达名称做同名兼容；published SDK 的 5 个入口、442 个 export row、289 个 unique symbol 已逐名完成功能 disposition，legacy-only 名称仍须以源码与 consumer 负证据决定 `drop`，不能因当前四消费者未调用而默认删除。
- 没有决定 Prologue 对外公开许可证；private/proprietary RC 不受阻，公开发布前仍需单独审查。
- 没有为四个消费者改包或运行真实外部命令；当前只冻结了 execution packet、owner authorization、external manifest、acceptance receipt 的 Contract/Behavior/Work Order，真实证据仍是实现阶段退出门。
- Flyleaf 当前文档记录的 SDK symlink 状态与其 UI-first 开发节奏未被修复；迁移设计只记录现状和目标边界。
