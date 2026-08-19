# ITEM-30 Adeptify Compat 与消费者迁移计划

## 目标与边界

本 Item 把 Adeptify 的真实 public/legacy 调用和 Nexus capability mine 固定到 exact source revisions，逐条归入 `vendor | reshape | app-owned | drop`，并提供临时 `@prologue/adeptify-compat`、数据迁移、单调用链 cutover、四消费者 conformance 与兼容层删除 Gate。它不把 Adeptify 的宽 public surface 复制成 Prologue API，也不让 compat 成为新的事实 owner。

### 目标

- 主责覆盖 `MIG-01`、`MIG-02`、`MIG-03`、`MIG-04`、`MIG-05`、`MIG-06`、`MIG-07`、`MIG-08`、`MIG-09`、`MIG-10`、`G8`、`G10`、`DX-03`、`TRC-01`、`TRC-02`、`AC-20`、`AC-22`、`AC-23` 与场景 `S11`；为 ITEM-01 主责的 `AC-19`、`AC-24` 提供 dependency/import/checkout、compat consumer 与 Host-swap 清洁证据，但不创建第二个验收 owner。
- 对 Adeptify published SDK、legacy public API、真实消费者调用和 Nexus capability mine 做 exact revision + digest inventory。
- 对 published SDK 的 5 个入口、442 个 export row、289 个不同公开名称逐 exact symbol 建唯一 disposition；每个名称必须绑定 canonical CTR/BEH 或有 replacement 的安全 supersession，不能因当前四消费者未调用而跳过功能判定。
- 对每个 inventory entry 使用且只使用 `vendor | reshape | app-owned | drop`；旧文档中的 `keep` / `adapter` 只能作为输入词汇，不能成为冻结 disposition。
- compat 只翻译已证明的输入、输出、错误与 identity；所有状态、网络、文件、secret、Effect、Session、ResultResource 与 AppData 由 canonical owner 处理。
- Flyleaf、Elsewhere、Collision、Pocket Museum 各自独立通过 compile、behavior、clean tarball 与真实 Host Gate；一个消费者通过不能替代另一个。
- Prologue 内的 consumer-shaped fixture 与真实 consumer evidence 分层：前者生成 content-addressed external execution packet，后者必须由 consumer owner 授权后在 exact clean revision 执行并导回；synthetic 结果不能冒充真实 App/Tauri 证据。
- Nexus 是能力矿：通用引擎行为进入对应 Prologue Contract；UI、Shell composition 和产品 owner 才能 `app-owned` 或 `drop`。
- 数据迁移具备 collection/schema/identity/checksum/import/verify/rollback manifest；credential 必须重新录入，authorized root 必须重新授权。
- cutover 只允许单一 production call/write owner，零 consumer 后删除 compat slice。

### 非目标

- 不承诺把 442 个 report 行或 289 个不同 SDK 名称原样、永久、同名 re-export，也不承诺约 1,602 个 legacy barrel 可达名称的签名兼容；但 289 个 published SDK 名称必须 100% 完成功能处置，真实 consumer 调用必须 100% 有迁移路径。未被消费的 legacy barrel 名称只有在源码/consumer 负证据成立时才可 drop。
- 不提供永久 drop-in `AiApi`、`TaskCommand`、raw Host/storage/secure-content/invoke/provider transport 或 Product DTO facade。
- 不迁移 Nexus Card renderer、Feed 产品页面、通用页面/view state、主题、i18n、产品认证流程、产品 prompt、产品 connector UI 或 Shell composition 到 SDK。Card 的 typed result protocol 由 ITEM-24 下沉；Feed 的通用 connector/schedule/cursor boundary 由 ITEM-26 以 P2 port 下沉。
- 不在生产做双 Provider 请求、双 Tool/Host effect、双写或 shadow execute；shadow 只允许读、pure prepare、录制 fixture replay 与结果比较。
- 不从 Adeptify、CodePilot、Pi 或 qm 建立 runtime path/git dependency。
- 不在本 Item 修改四个真实消费者仓库；只产出可交给各消费方 owner 的 adapter fragment、manifest 与 clean fixture。
- 不在未登记 `docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md` 的情况下复制任何源码；本 Item 不拥有该共享登记文件。

## 锁定输入

| Source / consumer | Exact revision | 本 Item 使用方式 |
|---|---|---|
| Adeptify current SDK / Host / migration | `02401953a1a0bcf0962a35b8ad7382fb6529e621` | current public/Host surface、Flyleaf command evidence、Cognia reverse-import/read-only/write-guard migration evidence |
| Adeptify frozen Nexus capability mine | `409f9ff2efb1b8748aeff363757e4fcfd7c71271` | 248 exact `NX-*` checklist/disposition 基线；不得跟随 current HEAD 漂移 |
| Elsewhere | `ebd723d0c14b4925b475939fc797decb29bb31b2` | compile / behavior manifest；连接探测显式关闭 reasoning；App-owned journey progress |
| Pocket Museum | `606cf6b9062dc0c82082af16fa6f17954ecf90dd` | compile / behavior manifest |
| Collision | `4e631dfb9264e9df83b3f906dd1bde3c73bb4058` | compile / behavior manifest；2～6 mixed fragments、schema/fingerprint v2、动态 exact lineage |
| Flyleaf | `979ece14263947702c1bd58e90d3d3a4907941a4` | compile / behavior manifest；production shell product boundary + live authorized-root command consumer |

Revision 只是身份的一部分；冻结 snapshot 还必须记录 repository identity、dirty-state verdict、API/declaration digest、consumer callsite digest 与 inventory schema version。任一变化都创建新 snapshot，不可覆盖旧 manifest。

`docs/items/ITEM-30-adeptify-compat-migration/migration/adeptify-sdk-surface-disposition.json` 是 published SDK 5/442/289 exact surface 的机器处置真相；`docs/items/ITEM-30-adeptify-compat-migration/migration/consumer-source-lock.json` 是 current source/callsite 与四套 scenario-required `CTR/BEH` 集合的机器真相；`adeptify-api-inventory.md` 与 `consumer-migration.md` 只做人读投影，`ssot.md` 仍是状态唯一真相。两个独立 auditor 必须分别验证完整 published surface 与真实 consumer projection；任一 drift 先使相关 Work Order 失效，禁止执行者现场补猜。

## 需求与验收映射

| Requirement / AC | 本 Item 责任 | 关闭证据 |
|---|---|---|
| `MIG-01`、`TRC-01`、`TRC-02` | exact snapshot；published 5/442/289 逐 symbol disposition + canonical CTR/BEH；consumer callsite mechanism；零未分类/重复/无迁移条目 | 两份 machine lock + 独立 auditor + coverage receipt + revision/digest |
| `MIG-02` | 临时 consumer-specific compat package；canonical API 不继承宽 surface | API report、export allowlist、no-owner tests |
| `MIG-03` | Flyleaf runtime/AppData/function/source/change/command/thread/resource/Host conformance | Flyleaf compile + behavior + Tauri receipts |
| `MIG-04` | Elsewhere model、atomic AppData、SecureContent、finite functions、privacy cleanup | Elsewhere compile + behavior + purge receipts |
| `MIG-05` | Collision multimodal/web/Tool/Skill/MCP/Effect/lineage/recovery；其现有 in-memory MCP 必须通过 `CTR-ITEM-21-014` / `BEH-ITEM-21-016` 的 trusted process-local attachment 下沉，不可伪装成 stdio/HTTP 或普通 callback | Collision compile + behavior + process-local reattach/trust/broker-before-callback + reconcile receipts |
| `MIG-06` | Pocket Museum multimodal/preview/function/CAS/purge；Host 文件由 `CTR-ITEM-13-013` / `BEH-ITEM-13-011` 直接流入 `CTR-ITEM-04-014` / `BEH-ITEM-04-021` 的不可见 staging 并整批原子发布 | Pocket Museum compile + behavior + 8～30 文件、128/512 MiB、cancel/crash/orphan、zero-JS-bytes 与 lineage receipts |
| `MIG-07`、`AC-23` | Nexus 每项 capability 证据、disposition、target Contract 或产品/drop 边界 | capability matrix + source/test/consumer evidence；无永久 Nexus runtime |
| `MIG-08` | 数据 schema/identity/import/verify/rollback；secret/root 特殊处理 | migration receipts、checksum、rollback / reauth tests |
| `MIG-09`、`AC-20`、`S11` | 单调用链 cutover、旧 owner 关闭、零 consumer 删除 Gate | one-live-owner probe、dependency/import scan、removal receipt |
| `MIG-10`、`AC-22` | 四消费者逐个 clean tarball/Tauri Gate | 四套独立 evidence bundle；无合并 verdict |
| `G8`、`G10`、`DX-03` | compat 可删除、App adapter/error projection 与 clean consumer 快速迭代 | consumer-specific adapter + clean fixture evidence |
| `AC-24`（consumer evidence；primary owner=`ITEM-01`） | 消费 `CTR-ITEM-01-006` / `CTR-ITEM-01-007` 与 `BEH-ITEM-01-013` / `BEH-ITEM-01-014`，证明迁移后的消费者仍能使用 model-only/finite-workflow starter 并仅替换 TestKit→Tauri Host | ITEM-01 starter/Host-swap primary evidence + ITEM-30 clean compat consumer evidence；本 Item 不创建第二套 preset/template |
| `AC-19` | package / lockfile / CI 无 `@adeptify/*` 或 Adeptify checkout | clean CI、dependency/import/path/git scan |

## 前置 Contract

迁移工具和 compat package 的固定前置为：

- `CTR-ITEM-01-001`、`CTR-ITEM-01-002`、`CTR-ITEM-01-003`、`CTR-ITEM-01-005`：exports、API compatibility、package integrity 与 test surface。
- `CTR-ITEM-01-006`、`CTR-ITEM-01-007`：capability preset/truth、starter matrix、App adapter boundary 与 TestKit→Tauri Host swap；ITEM-01 是 `AC-24` 唯一 primary owner。
- `CTR-ITEM-24-005`、`CTR-ITEM-24-006`、`CTR-ITEM-24-008`、`CTR-ITEM-24-009`：redaction、deterministic fixture、version 与完成证据。
- `CTR-ITEM-27-007`、`CTR-ITEM-27-008`、`CTR-ITEM-27-011`、`CTR-ITEM-27-012`：AppData migration、Port、parity 与 legacy compatibility。
- `CTR-ITEM-29-010`、`CTR-ITEM-29-011`、`CTR-ITEM-29-012`：跨 Session 权限、parity 与 Nexus/Flyleaf delivery compatibility。
- `CTR-ITEM-31-001`～`CTR-ITEM-31-006`：Browser/Desktop UI-control canonical target。当前四消费者 source lock 若无 production callsite，ITEM-30 必须保留逐 source/import/symbol 的 negative evidence，而不是把 ITEM-31 伪造成迁移 hard prerequisite；未来出现 callsite 时才把 exact CTR/BEH 加入对应 consumer Action/packet 并触发 contract review。
- `CTR-ITEM-32-001`～`CTR-ITEM-32-008`：Nexus Context Source 与任何真实 consumer source/intake/citation callsite 的 canonical target。ITEM-32 是按 feature/consumer slice 的 staged gate：只阻塞引用它的 NX disposition、fixture、consumer packet/cutover，不阻塞与 Source 无关的 compat inventory/adapter Action。

每个 inventory entry 还必须列出其 canonical target 的完整、逐项 `CTR-ITEM-xx-yyy` 集合。validator 禁止 `CTR-ITEM-xx-*`、区间缩写、Item-only target 或不存在的 ID；因此某个消费方的 Action 只有在它实际引用的所有 target Contract 已冻结后才能派发。缺失 Runtime/Host Contract 时必须显式保留 evidence gap，不能用 compat 猜测语义。

## Nexus capability mine 的冻结分类

下表只是能力族级导航，不是关闭证据。精确且唯一的冻结处置由 `docs/items/ITEM-30-adeptify-compat-migration/migration/nexus-feature-disposition.yaml` 按固定 source revision 的 248 个 exact `NX-*` ID 逐项拥有；family 表不能用 prefix/range 替代 feature-level closure。`reshape` 表示行为必须进入 canonical Contract，既不代表复制源码，也不允许只留下 retired evidence；`app-owned` 也必须同时给出 SDK mechanism owner，不能把通用状态、协议、安全或恢复行为随产品一起丢弃。

| Capability family | Disposition | Canonical target | 不进入 SDK 的部分 |
|---|---|---|---|
| Session / continuation / directory / metadata / replay | `reshape` | `CTR-ITEM-04-001`、`CTR-ITEM-04-002`、`CTR-ITEM-04-003`、`CTR-ITEM-04-010`、`CTR-ITEM-04-011`、`CTR-ITEM-04-012`、`CTR-ITEM-08-002` | draft/navigation/view state |
| Character | `reshape` | `CTR-ITEM-18-001`、`CTR-ITEM-18-002`、`CTR-ITEM-18-003`、`CTR-ITEM-18-004`、`CTR-ITEM-18-005`、`CTR-ITEM-18-006`、`CTR-ITEM-18-007`、`CTR-ITEM-18-008`、`CTR-ITEM-18-009`、`CTR-ITEM-18-010` | Character Studio UI |
| Plan / mode | `reshape` | `CTR-ITEM-09-003`、`CTR-ITEM-09-004`、`CTR-ITEM-09-005` | plan page、文案 |
| Intervention | `reshape` | `CTR-ITEM-10-001`、`CTR-ITEM-10-002`、`CTR-ITEM-10-003`、`CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-17-011` | modal/toast/Card |
| Tool / Skill | `reshape` | `CTR-ITEM-14-001`、`CTR-ITEM-14-002`、`CTR-ITEM-14-003`、`CTR-ITEM-14-004`、`CTR-ITEM-14-005`、`CTR-ITEM-14-006`、`CTR-ITEM-14-007`、`CTR-ITEM-14-008`、`CTR-ITEM-14-009`、`CTR-ITEM-14-010`、`CTR-ITEM-20-001`、`CTR-ITEM-20-002`、`CTR-ITEM-20-003`、`CTR-ITEM-20-004`、`CTR-ITEM-20-005`、`CTR-ITEM-20-006`、`CTR-ITEM-20-007`、`CTR-ITEM-20-008`、`CTR-ITEM-20-009` | 产品内置内容与编辑 UI |
| approval / HITL | `reshape` | `CTR-ITEM-10-001`、`CTR-ITEM-10-002`、`CTR-ITEM-10-003`、`CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-10-006`、`CTR-ITEM-10-007`、`CTR-ITEM-10-008`、`CTR-ITEM-10-009`、`CTR-ITEM-10-010`、`CTR-ITEM-12-001`、`CTR-ITEM-12-002`、`CTR-ITEM-12-003`、`CTR-ITEM-12-004`、`CTR-ITEM-12-005`、`CTR-ITEM-12-006`、`CTR-ITEM-12-007`、`CTR-ITEM-12-008`、`CTR-ITEM-12-009`、`CTR-ITEM-12-010` | 产品 approval UI |
| events / recovery | `reshape` | `CTR-ITEM-04-003`、`CTR-ITEM-04-006`、`CTR-ITEM-24-001`、`CTR-ITEM-24-002`、`CTR-ITEM-24-003`、`CTR-ITEM-24-004`、`CTR-ITEM-24-005`、`CTR-ITEM-24-006`、`CTR-ITEM-24-007`、`CTR-ITEM-24-008`、`CTR-ITEM-24-009` | SSE/raw provider frame |
| Result actions / Branch | `reshape` | `CTR-ITEM-04-002`、`CTR-ITEM-04-003`、`CTR-ITEM-04-004`、`CTR-ITEM-04-005`、`CTR-ITEM-17-012`、`CTR-ITEM-23-001`、`CTR-ITEM-23-002`、`CTR-ITEM-23-003`、`CTR-ITEM-23-004`、`CTR-ITEM-23-005`、`CTR-ITEM-23-006`、`CTR-ITEM-23-007`、`CTR-ITEM-23-008`、`CTR-ITEM-23-009` | Card action renderer、产品 branch view；typed action/result receipt 保留 |
| TaskBoard / assignment / synthesis | `reshape` | `CTR-ITEM-09-001`、`CTR-ITEM-09-002`、`CTR-ITEM-09-003`、`CTR-ITEM-17-001`、`CTR-ITEM-17-002`、`CTR-ITEM-17-003`、`CTR-ITEM-17-004`、`CTR-ITEM-17-005`、`CTR-ITEM-17-006`、`CTR-ITEM-17-007`、`CTR-ITEM-17-008`、`CTR-ITEM-17-009`、`CTR-ITEM-17-010`、`CTR-ITEM-17-013` | board UI、产品 routing |
| cross-Session delivery | `reshape` | `CTR-ITEM-29-001`、`CTR-ITEM-29-002`、`CTR-ITEM-29-003`、`CTR-ITEM-29-004`、`CTR-ITEM-29-005`、`CTR-ITEM-29-006`、`CTR-ITEM-29-007`、`CTR-ITEM-29-008`、`CTR-ITEM-29-009`、`CTR-ITEM-29-010`、`CTR-ITEM-29-011`、`CTR-ITEM-29-012` | inbox/notification UI |
| model diagnostics / availability / fallback / usage | `reshape` | `CTR-ITEM-03-001`、`CTR-ITEM-03-002`、`CTR-ITEM-03-003`、`CTR-ITEM-03-004`、`CTR-ITEM-03-005`、`CTR-ITEM-03-006`、`CTR-ITEM-03-007`、`CTR-ITEM-03-008`、`CTR-ITEM-03-009`、`CTR-ITEM-03-010`、`CTR-ITEM-24-001`、`CTR-ITEM-24-002`、`CTR-ITEM-24-003` | Settings UI、raw reasoning |
| ContextPack / instructions / compaction | `reshape` | `CTR-ITEM-11-001`、`CTR-ITEM-11-002`、`CTR-ITEM-11-003`、`CTR-ITEM-11-004`、`CTR-ITEM-11-005`、`CTR-ITEM-11-006`、`CTR-ITEM-11-007`、`CTR-ITEM-11-008`、`CTR-ITEM-11-009`、`CTR-ITEM-11-010` | 产品 prompt、workspace UI |
| references | `reshape` | `CTR-ITEM-04-004`、`CTR-ITEM-23-001`、`CTR-ITEM-23-002` | 产品 entity/query ref |
| Context Source / ingestion / citation | `reshape` | `CTR-ITEM-23-010`、`CTR-ITEM-32-001`～`CTR-ITEM-32-008` | Source/Knowledge 产品实体、资料库页面、标签与收藏 |
| ResultResource / regenerate | `reshape` | `CTR-ITEM-04-004`、`CTR-ITEM-04-005`、`CTR-ITEM-04-009` | 产品实体/query；再生成必须创建 distinct Attempt，不能原地覆盖 |
| history / replay | `reshape` | `CTR-ITEM-04-002`、`CTR-ITEM-04-003`、`CTR-ITEM-04-011`、`CTR-ITEM-24-008`、`CTR-ITEM-24-009` | 产品 timeline UI |
| Harvest | `reshape` | `CTR-ITEM-23-001`、`CTR-ITEM-23-002`、`CTR-ITEM-23-003`、`CTR-ITEM-23-004`、`CTR-ITEM-23-005`、`CTR-ITEM-23-006`、`CTR-ITEM-23-007`、`CTR-ITEM-23-008`、`CTR-ITEM-23-009` | 产品 artifact types/editors |
| Host callback / writeback | `reshape` | `CTR-ITEM-10-001`、`CTR-ITEM-10-002`、`CTR-ITEM-10-003`、`CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-10-006`、`CTR-ITEM-10-007`、`CTR-ITEM-10-008`、`CTR-ITEM-10-009`、`CTR-ITEM-10-010`、`CTR-ITEM-13-001`、`CTR-ITEM-13-002`、`CTR-ITEM-13-003`、`CTR-ITEM-13-004`、`CTR-ITEM-13-005`、`CTR-ITEM-13-006`、`CTR-ITEM-13-007`、`CTR-ITEM-13-008`、`CTR-ITEM-13-009`、`CTR-ITEM-13-010` | raw invoke/storage escape hatch |
| pending input / repair | `reshape` | `CTR-ITEM-07-001`、`CTR-ITEM-07-002`、`CTR-ITEM-07-003`、`CTR-ITEM-07-004`、`CTR-ITEM-07-005`、`CTR-ITEM-08-002`、`CTR-ITEM-10-001` | modal/toast/Card |
| Local / External Agent | `reshape` | P0/P1 local execution 由 `CTR-ITEM-08-001`～`006`、`CTR-ITEM-17-001`～`013`；P2 connector 由 `CTR-ITEM-17-014`、`CTR-ITEM-26-015`、`CTR-ITEM-26-018` | 产品 routing、Agent picker、connector settings 与完整 transcript |
| Destination / outbound effect | `reshape` | `CTR-ITEM-26-016`、`CTR-ITEM-26-018`，并消费 ITEM-10/12/24 的 approval、Effect 与 redaction owner | 目标管理 UI、provider account、模板编辑器与消息展示 |
| Remote Sync | `reshape` | `CTR-ITEM-04-013`、`CTR-ITEM-26-017`、`CTR-ITEM-26-018`；ITEM-04 保持唯一 local journal writer | 账号/设备/settings/conflict UI 与产品 sync DTO |
| Feed / scheduled intake | `app-owned`（generic port 保留） | `CTR-ITEM-32-007`、`CTR-ITEM-26-014` 及 `BEH-ITEM-32-009`、`BEH-ITEM-26-013`、`BEH-ITEM-26-017`；V1 未装配时 fail closed | Feed 页面、订阅规则/实体、云 scheduler 与产品 feed DTO；SDK 保留 cursor/checkpoint/ack/dedup port |
| Card projection / renderer | `app-owned`（declarative protocol 保留） | `CTR-ITEM-24-001`、`CTR-ITEM-24-002`、`CTR-ITEM-24-003`、`CTR-ITEM-24-007`、`CTR-ITEM-24-008`、`CTR-ITEM-24-009` | renderer、Deck/Card 墙、interaction copy 与产品 view state；SDK 保留 typed schema、exact action target 与 receipt |
| privacy / usage | `reshape` | `CTR-ITEM-03-004`、`CTR-ITEM-03-005`、`CTR-ITEM-12-001`、`CTR-ITEM-12-002`、`CTR-ITEM-24-003`、`CTR-ITEM-24-004`、`CTR-ITEM-24-005`、`CTR-ITEM-24-006` | 产品 privacy UI |
| worker lifecycle | `reshape` | `CTR-ITEM-08-001`、`CTR-ITEM-08-003`、`CTR-ITEM-08-005`、`CTR-ITEM-17-001`、`CTR-ITEM-17-002`、`CTR-ITEM-17-003`、`CTR-ITEM-17-004`、`CTR-ITEM-17-005`、`CTR-ITEM-17-006`、`CTR-ITEM-17-007`、`CTR-ITEM-17-008`、`CTR-ITEM-17-009`、`CTR-ITEM-17-010` | Shell worker composition |
| Nexus product DTO / view model / connector account | `app-owned` | consumer manifest 中的 named App owner + 对应 SDK exact ref/status/receipt mechanism | 只允许窄 adapter，不进 canonical API；不能以 app-owned 为由复制通用 runtime owner |
| Page / theme / i18n / Shell composition / renderer / route / copy | `drop` | 无 | 必须有纯展示或无 consumer 的负面证据；不生成 compat export |

能力族里的精确 source file 若通过授权、license、来源、测试与改造审计，可以把该 source entry 的 disposition 升格为 `vendor`；否则保持 `reshape` 并重写。`vendor` 必须同时指向上表 canonical Contract，不等于保留 legacy API。

## 唯一文件所有权

本 Item 未来实现只拥有：

```text
packages/adeptify-compat/**
docs/items/ITEM-30-adeptify-compat-migration/migration/manifests/**
docs/items/ITEM-30-adeptify-compat-migration/migration/schemas/**
scripts/migration/item-30/**
examples/migration-consumers/flyleaf/**
examples/migration-consumers/elsewhere/**
examples/migration-consumers/collision/**
examples/migration-consumers/pocket-museum/**
```

不直接修改：

- `packages/sdk/**`：canonical Contract owner 提供 API；compat 只能依赖 SDK，SDK 禁止反向依赖 compat。
- `docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md`：由 ITEM-01/governance owner 审批登记；本 Item 只消费 approved entry ref。
- 四个真实消费者仓库：conformance 只在 exact revision 的临时 detached worktree 中运行；真实 production cutover 另开消费者仓库变更。
- Adeptify / Nexus 源码：只读 exact revision；禁止 path/git runtime dependency。

## Fixture 与测试落点

```text
docs/items/ITEM-30-adeptify-compat-migration/migration/{consumer-source-lock.json,adeptify-sdk-surface-disposition.json,nexus-feature-disposition.yaml}
packages/adeptify-compat/test/fixtures/{api,behavior,errors,crash,security}/**
packages/adeptify-compat/test/fixtures/consumers/**
packages/adeptify-compat/test/golden/{api-report,coverage,consumer-gates}/**
```

fixture 只能存相对 source ref、digest、schema、stable code 与有界 synthetic data；不得存 secret、credential value、本机路径或用户正文。运行结果只进入普通测试日志，不生成 docs/evidence 文件。

| ID | exact path | kind/source | 验收测试 |
|---|---|---|---|
| `FX-ITEM-30-001` | `packages/adeptify-compat/test/fixtures/api/snapshot-invalid.json` | golden；project-owned synthetic | 缺 source revision/digest、unknown schema、duplicate symbol 或非 canonical snapshot 均 fail closed，输出不发布 |
| `FX-ITEM-30-002` | `packages/adeptify-compat/test/fixtures/api/inventory.json` | golden；消费 `adeptify-sdk-surface-disposition.json` + `consumer-source-lock.json` | current Adeptify 与 frozen Nexus 双基线不混用；5/442/289 surface 精确闭包；四消费者 production import file/specifier/symbol 与 scenario-required CTR/BEH 各恰好一次；未分类/重复/无迁移/漂移 count=0 |
| `FX-ITEM-30-003` | `packages/adeptify-compat/test/fixtures/behavior/nexus-exact-closure.json` | golden；Nexus checklist snapshot | 248 个 exact NX ID 各出现一次；每个 non-drop 有 requirement/Item/CTR/BEH mechanism，每个 drop 有纯 UI/shell/stub 负证据 |
| `FX-ITEM-30-004` | `packages/adeptify-compat/test/fixtures/security/vendor-gate.json` | hostile provenance matrix | 未登记/许可不符/source digest 漂移的 vendor slice 复制 count=0；通过项绑定 exact VENDOR entry |
| `FX-ITEM-30-005` | `packages/adeptify-compat/test/fixtures/api/compat.json` | golden compat calls | 只覆盖已证明 callsite；adapter 无 state/repository/effect/secret owner；unsupportedSdkRange 与 snapshot mismatch fail closed |
| `FX-ITEM-30-006` | `packages/adeptify-compat/test/fixtures/crash/data-migration.json` | fault injection；old/new schema corpus | checksum、幂等、crash resume、rollback 与 reauth 逐窗口唯一；未知写入结果不自动重跑 |
| `FX-ITEM-30-007` | `packages/adeptify-compat/test/fixtures/crash/cutover.json` | fault injection；owner probes | 任一时刻只有旧或新一个 live owner；shadow execute/double call/double write count=0；uncertain cutover 进入 reconciliation |
| `FX-ITEM-30-008` | `packages/adeptify-compat/test/fixtures/behavior/flyleaf.json` | golden Flyleaf-shaped consumer | source-lock exact imports + CTR/BEH；Function/Session/ResultResource/AppData 仅走 canonical facade；authorized-root command 还证明 input/registry fingerprint、三层 byte truth、lossy/truncate、journal/protocol/replay；production shell 词汇留 App；clean Tauri compile/behavior 与 low-cost adapter boundary 同时通过 |
| `FX-ITEM-30-009` | `packages/adeptify-compat/test/fixtures/behavior/elsewhere.json` | golden Elsewhere consumer | source-lock exact imports + CTR/BEH；connection test 使用 SDK fixed diagnostic、reasoning disabled/tiny output；journey 五步 progress 只投影 canonical Operation events且标签 App-owned；状态、错误、恢复与 clean package consumer 无遗漏 |
| `FX-ITEM-30-010` | `packages/adeptify-compat/test/fixtures/behavior/collision.json` | golden Collision consumer | source-lock exact imports + CTR/BEH；2～6 ordered mixed fragments、schema/fingerprint v2、完整动态 source lineage；exact process-local MCP reattach、trust/fingerprint、broker-before-callback、no persistence/no fallback 与 unknown-no-replay 全通过 |
| `FX-ITEM-30-011` | `packages/adeptify-compat/test/fixtures/behavior/pocket-museum.json` | golden Pocket Museum consumer | 8～30 files/128 MiB 成功、512 MiB 有界失败、native direct staging、atomic batch、cancel/crash/orphan 与 zero JS bytes/path 全通过 |
| `FX-ITEM-30-012` | `packages/adeptify-compat/test/fixtures/behavior/removal.json` | golden compat removal | 观察窗完成后 slice consumer/import/dependency/state-key count 全为 0 才允许删除；否则 rollback ready |
| `FX-ITEM-30-013` | `packages/adeptify-compat/test/fixtures/coverage/evidence.json` | generated exact coverage set | MIG-01～10、G8/G10、DX-03、TRC-01/02、AC-19/20/22/23/24 exact 已通过验收的结果 齐全且无 broad-label 替代 |
| `FX-ITEM-30-014` | `packages/adeptify-compat/test/fixtures/consumers/flyleaf.recipe.json` | source-lock row + tarball/compat digest | Flyleaf exact revision、allowlist、7 validations、no-env 与 macOS/Tauri capabilities 固定；只在临时 detached worktree 执行 |
| `FX-ITEM-30-015` | `packages/adeptify-compat/test/fixtures/consumers/elsewhere.recipe.json` | source-lock row + tarball/compat digest | Elsewhere exact revision、allowlist、5 validations、pnpm frozen lock、no-env 与真实 Host Gate 固定 |
| `FX-ITEM-30-016` | `packages/adeptify-compat/test/fixtures/consumers/collision.recipe.json` | source-lock row + tarball/compat digest | Collision exact revision、allowlist、5 validations、2～6 dynamic lineage/process-local MCP 场景与真实 Host Gate 固定 |
| `FX-ITEM-30-017` | `packages/adeptify-compat/test/fixtures/consumers/pocket-museum.recipe.json` | source-lock row + tarball/compat digest | Pocket Museum exact revision、allowlist、5 validations、8～30 files/128–512 MiB native intake 与真实 Host Gate 固定 |

## 原子 Actions

| Action | 单一产物 | 前置 / 退出门 |
|---|---|---|
| `ACT-ITEM-30-001` | snapshot + manifest schemas/validator + external evidence verifier | `CTR-ITEM-30-001`、`CTR-ITEM-30-002`、`CTR-ITEM-30-003`、`CTR-ITEM-30-004`、`CTR-ITEM-30-015`、`CTR-ITEM-30-016` 冻结；invalid/digest/authorization/write-scope tests 通过。**001-A** 只关闭已捕获 surface/lock JSON 的 Domain 闭包（`CTR-ITEM-30-017`）。**001-B** 已关闭注入 catalog 的 target Contract 闭集（`CTR-ITEM-30-018`）；freezeSnapshot / live HEAD / 015/016 仍开，本 Action 整页不得 ready |
| `ACT-ITEM-30-002` | current published/Host/migration + frozen Nexus + consumer callsite inventory | `ACT-ITEM-30-001`；`adeptify-sdk-surface-disposition.json` 与 `consumer-source-lock.json` exact digest；`CTR-ITEM-30-001`、`CTR-ITEM-30-002`、`CTR-ITEM-30-003`、`CTR-ITEM-30-004`；双基线 role 不混淆，5/442/289 exact surface 与 consumer callsite/target-set 均零 gap；ITEM-31 无 callsite 必须有逐 source/import/symbol negative receipt，ITEM-32 callsite/feature 必须产生 staged target gate |
| `ACT-ITEM-30-003` | Nexus 248 exact feature disposition/index + family navigation manifest | `ACT-ITEM-30-002`；`CTR-ITEM-30-005`；pinned checklist 与 output ID/title/section/line/status/priority 集合严格相等且各出现一次；每个 non-drop 有真实 requirement/Item/CTR/BEH 与 mechanism，每个 drop 有负面证据，design gap=0；Context Source 指向 ITEM-32 exact set，UI-control 指向 ITEM-31 或有纯 UI/Shell negative evidence |
| `ACT-ITEM-30-004` | vendor provenance Gate | `ACT-ITEM-30-003`；`CTR-ITEM-30-006`；每个 vendor entry 有 approved VENDOR ref；未批准 entry 零复制 |
| `ACT-ITEM-30-005` | consumer-specific compat adapters / export allowlist | `ACT-ITEM-30-004`；`CTR-ITEM-30-007` + entry target CTRs；no state/no side-effect/no secret tests |
| `ACT-ITEM-30-006` | data migration engine / manifests | `ACT-ITEM-30-005`；`CTR-ITEM-30-008`、`CTR-ITEM-30-009`；checksum、idempotency、crash、rollback、reauth tests |
| `ACT-ITEM-30-007` | cutover coordinator / one-live-owner probes | `ACT-ITEM-30-006`；`CTR-ITEM-30-010`、`CTR-ITEM-30-011`；禁止 shadow execute、double call/write tests |
| `ACT-ITEM-30-008` | Flyleaf-shaped synthetic conformance + migration recipe | `ACT-ITEM-30-007`；source-lock target set完整；synthetic command truth 通过并生成 FX-014 |
| `ACT-ITEM-30-009` | Elsewhere-shaped synthetic conformance + migration recipe | `ACT-ITEM-30-007`；source-lock target set完整；reasoning-disabled 场景通过并生成 FX-015 |
| `ACT-ITEM-30-010` | Collision-shaped synthetic conformance + migration recipe | `ACT-ITEM-30-007`、`ACT-ITEM-21-011`；2～6 dynamic lineage 场景通过并生成 FX-016 |
| `ACT-ITEM-30-011` | Pocket Museum-shaped synthetic conformance + migration recipe | `ACT-ITEM-30-007`、`ACT-ITEM-13-009`、`ACT-ITEM-04-016`；8～30/128–512 MiB 场景通过并生成 FX-017 |
| `ACT-ITEM-30-015` | Flyleaf detached-worktree conformance test | FX-014 + `CTR-ITEM-30-015/016` + `BEH-ITEM-30-017/018`；allowlist/7 commands/real Tauri/zero Adeptify 全通过 |
| `ACT-ITEM-30-016` | Elsewhere detached-worktree conformance test | FX-015 + 同上；allowlist/5 commands/real Tauri/zero Adeptify 全通过 |
| `ACT-ITEM-30-017` | Collision detached-worktree conformance test | FX-016 + 同上；allowlist/5 commands/real Tauri/zero Adeptify 全通过 |
| `ACT-ITEM-30-018` | Pocket Museum detached-worktree conformance test | FX-017 + 同上；allowlist/5 commands/real Tauri/zero Adeptify 全通过 |
| `ACT-ITEM-30-012` | 首个真实纵切 Flyleaf production cutover | `ACT-ITEM-30-015` conformance 通过后，在 Flyleaf 仓库单独开始真实变更；`CTR-ITEM-30-010/011/012`；单调用链、旧 owner 关闭、rollback ready；不把临时 worktree 测试当成 production 已切换 |
| `ACT-ITEM-30-013` | compat slice removal Gate | `ACT-ITEM-30-012`；`CTR-ITEM-30-013`；slice consumer count=0、imports/deps/state keys=0、观察窗完成 |
| `ACT-ITEM-30-014` | 迁移完成检查 | `ACT-ITEM-30-013`、`ACT-ITEM-30-015`～`018`、`ACT-ITEM-01-011`、`ACT-ITEM-01-012`；四个真实 consumer conformance tests、全部 migration requirements 和 compat removal Gate 通过；不得在 compat 中重建 preset/template owner |

每个真实 cutover 都是消费者仓库中的独立授权动作；`ACT-ITEM-30-012` 不授权批量修改其余消费者。

## 验证命令

```sh
pnpm typecheck
pnpm lint
pnpm test -- item-30
pnpm test:contracts -- adeptify-compat
pnpm test:parity -- adeptify-compat
pnpm test:migration-inventory
pnpm test:migration-data
pnpm test:migration-cutover
pnpm test:consumer -- flyleaf
pnpm test:consumer -- elsewhere
pnpm test:consumer -- collision
pnpm test:consumer -- pocket-museum
pnpm test:package
pnpm scan:forbidden
pnpm scan:secrets
```

四个 consumer Gate 必须分别产生 receipt；聚合命令失败时不得只重跑通过的一项并覆盖原 verdict。

## 派发、复核与退出门

- 获得当前review scope授权的 维护者 复核 `CTR-ITEM-30-001`、`CTR-ITEM-30-002`、`CTR-ITEM-30-003`、`CTR-ITEM-30-004`、`CTR-ITEM-30-005`、`CTR-ITEM-30-006`、`CTR-ITEM-30-007`、`CTR-ITEM-30-008`、`CTR-ITEM-30-009`、`CTR-ITEM-30-010`、`CTR-ITEM-30-011`、`CTR-ITEM-30-012`、`CTR-ITEM-30-013`、`CTR-ITEM-30-014`、所有 disposition、compat surface、cutover、license/security 与删除 Gate；具体model/reasoning仅作可选provenance。
- 每个 consumer 必须同时有 synthetic conformance receipt 和 owner-authorized external execution accepted receipt；后者独立证明真实 repo compile、behavior、clean package、Tauri Host、crash/recovery 与 import/dependency evidence。
- ITEM-31/32 使用按 source/feature slice 的 conditional gate：有真实 callsite/feature 就必须绑定 exact Contract/Behavior/consumer receipt；无 callsite 只能用 current source-lock 的逐文件负面证据，不得写成未经证明的 N/A 或全局 hard dependency。
- 任何未分类 entry、缺 target CTR、未经批准 vendor、production shadow execute、双 owner、永久 Nexus runtime、Mock 冒充 Host 或 compat 尚有 consumer，都阻止关闭。
