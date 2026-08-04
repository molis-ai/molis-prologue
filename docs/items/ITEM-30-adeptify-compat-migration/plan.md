# ITEM-30 Adeptify Compat 与消费者迁移计划

## 目标与边界

本 Item 把 Adeptify 的真实 public/legacy 调用和 Nexus capability mine 固定到 exact source revisions，逐条归入 `vendor | reshape | app-owned | drop`，并提供临时 `@prologue/adeptify-compat`、数据迁移、单调用链 cutover、四消费者 conformance 与兼容层删除 Gate。它不把 Adeptify 的宽 public surface 复制成 Prologue API，也不让 compat 成为新的事实 owner。

### 目标

- 主责覆盖 `MIG-01`、`MIG-02`、`MIG-03`、`MIG-04`、`MIG-05`、`MIG-06`、`MIG-07`、`MIG-08`、`MIG-09`、`MIG-10`、`G8`、`G10`、`DX-03`、`TRC-01`、`TRC-02`、`AC-20`、`AC-22`、`AC-23` 与场景 `S11`；为 ITEM-01 主责的 `AC-19`、`AC-24` 提供 dependency/import/checkout、compat consumer 与 Host-swap 清洁证据，但不创建第二个验收 owner。
- 对 Adeptify published SDK、legacy public API、真实消费者调用和 Nexus capability mine 做 exact revision + digest inventory。
- 对每个 inventory entry 使用且只使用 `vendor | reshape | app-owned | drop`；旧文档中的 `keep` / `adapter` 只能作为输入词汇，不能成为冻结 disposition。
- compat 只翻译已证明的输入、输出、错误与 identity；所有状态、网络、文件、secret、Effect、Session、ResultResource 与 AppData 由 canonical owner 处理。
- Flyleaf、Elsewhere、Collision、Pocket Museum 各自独立通过 compile、behavior、clean tarball 与真实 Host Gate；一个消费者通过不能替代另一个。
- Nexus 是能力矿：通用引擎行为进入对应 Prologue Contract；UI、Shell composition 和产品 owner 才能 `app-owned` 或 `drop`。
- 数据迁移具备 collection/schema/identity/checksum/import/verify/rollback manifest；credential 必须重新录入，authorized root 必须重新授权。
- cutover 只允许单一 production call/write owner，零 consumer 后删除 compat slice。

### 非目标

- 不承诺覆盖 442 个 report 行、289 个不同 SDK 名称或约 1,602 个 legacy 可达名称；只覆盖 inventory 证明仍被消费或补齐已批准 Prologue capability 的条目。
- 不提供永久 drop-in `AiApi`、`TaskCommand`、raw Host/storage/secure-content/invoke/provider transport 或 Product DTO facade。
- 不迁移 Nexus Card renderer、Feed 产品页面、通用页面/view state、主题、i18n、产品认证流程、产品 prompt、产品 connector UI 或 Shell composition 到 SDK。Card 的 typed result protocol 由 ITEM-24 下沉；Feed 的通用 connector/schedule/cursor boundary 由 ITEM-26 以 P2 port 下沉。
- 不在生产做双 Provider 请求、双 Tool/Host effect、双写或 shadow execute；shadow 只允许读、pure prepare、录制 fixture replay 与结果比较。
- 不从 Adeptify、CodePilot、Pi 或 qm 建立 runtime path/git dependency。
- 不在本 Item 修改四个真实消费者仓库；只产出可交给各消费方 owner 的 adapter fragment、manifest 与 clean fixture。
- 不在未登记 `docs/VENDOR.md` 的情况下复制任何源码；本 Item 不拥有该共享登记文件。

## 锁定输入

| Source / consumer | Exact revision | 本 Item 使用方式 |
|---|---|---|
| Adeptify / Nexus | `409f9ff2efb1b8748aeff363757e4fcfd7c71271` | public/legacy inventory、capability evidence、vendor candidate |
| Elsewhere | `ba7e06238a8c2eae249744cb68cbf4520c24e301` | compile / behavior manifest |
| Pocket Museum | `606cf6b9062dc0c82082af16fa6f17954ecf90dd` | compile / behavior manifest |
| Collision | `4e767e66a4442f0625c6ab720554487528305297` | compile / behavior manifest |
| Flyleaf | `62899125123b4f67230ddf6975e4ec572f95b40e` | compile / behavior manifest |

Revision 只是身份的一部分；冻结 snapshot 还必须记录 repository identity、dirty-state verdict、API/declaration digest、consumer callsite digest 与 inventory schema version。任一变化都创建新 snapshot，不可覆盖旧 manifest。

## 需求与验收映射

| Requirement / AC | 本 Item 责任 | 关闭证据 |
|---|---|---|
| `MIG-01`、`TRC-01`、`TRC-02` | exact snapshot、public/callsite inventory、disposition + mechanism、零未分类条目 | machine-readable coverage receipt + revision/digest |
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

每个 inventory entry 还必须列出其 canonical target 的完整、逐项 `CTR-ITEM-xx-yyy` 集合。validator 禁止 `CTR-ITEM-xx-*`、区间缩写、Item-only target 或不存在的 ID；因此某个消费方的 Action 只有在它实际引用的所有 target Contract 已冻结后才能派发。缺失 Runtime/Host Contract 时必须显式保留 evidence gap，不能用 compat 猜测语义。

## Nexus capability mine 的冻结分类

下表只是能力族级导航，不是关闭证据。精确且唯一的冻结处置由 `docs/migration/nexus-feature-disposition.yaml` 按固定 source revision 的 248 个 exact `NX-*` ID 逐项拥有；family 表不能用 prefix/range 替代 feature-level closure。`reshape` 表示行为必须进入 canonical Contract，既不代表复制源码，也不允许只留下 retired evidence；`app-owned` 也必须同时给出 SDK mechanism owner，不能把通用状态、协议、安全或恢复行为随产品一起丢弃。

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
| Context Source / ingestion / citation | `reshape` | `CTR-ITEM-23-010`～`CTR-ITEM-23-020` | Source/Knowledge 产品实体、资料库页面、标签与收藏 |
| ResultResource / regenerate | `reshape` | `CTR-ITEM-04-004`、`CTR-ITEM-04-005`、`CTR-ITEM-04-009` | 产品实体/query；再生成必须创建 distinct Attempt，不能原地覆盖 |
| history / replay | `reshape` | `CTR-ITEM-04-002`、`CTR-ITEM-04-003`、`CTR-ITEM-04-011`、`CTR-ITEM-24-008`、`CTR-ITEM-24-009` | 产品 timeline UI |
| Harvest | `reshape` | `CTR-ITEM-23-001`、`CTR-ITEM-23-002`、`CTR-ITEM-23-003`、`CTR-ITEM-23-004`、`CTR-ITEM-23-005`、`CTR-ITEM-23-006`、`CTR-ITEM-23-007`、`CTR-ITEM-23-008`、`CTR-ITEM-23-009` | 产品 artifact types/editors |
| Host callback / writeback | `reshape` | `CTR-ITEM-10-001`、`CTR-ITEM-10-002`、`CTR-ITEM-10-003`、`CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-10-006`、`CTR-ITEM-10-007`、`CTR-ITEM-10-008`、`CTR-ITEM-10-009`、`CTR-ITEM-10-010`、`CTR-ITEM-13-001`、`CTR-ITEM-13-002`、`CTR-ITEM-13-003`、`CTR-ITEM-13-004`、`CTR-ITEM-13-005`、`CTR-ITEM-13-006`、`CTR-ITEM-13-007`、`CTR-ITEM-13-008`、`CTR-ITEM-13-009`、`CTR-ITEM-13-010` | raw invoke/storage escape hatch |
| pending input / repair | `reshape` | `CTR-ITEM-07-001`、`CTR-ITEM-07-002`、`CTR-ITEM-07-003`、`CTR-ITEM-07-004`、`CTR-ITEM-07-005`、`CTR-ITEM-08-002`、`CTR-ITEM-10-001` | modal/toast/Card |
| Local / External Agent | `reshape` | P0/P1 local execution 由 `CTR-ITEM-08-001`～`006`、`CTR-ITEM-17-001`～`013`；P2 connector 由 `CTR-ITEM-17-014`、`CTR-ITEM-26-015`、`CTR-ITEM-26-018` | 产品 routing、Agent picker、connector settings 与完整 transcript |
| Destination / outbound effect | `reshape` | `CTR-ITEM-26-016`、`CTR-ITEM-26-018`，并消费 ITEM-10/12/24 的 approval、Effect 与 redaction owner | 目标管理 UI、provider account、模板编辑器与消息展示 |
| Remote Sync | `reshape` | `CTR-ITEM-04-013`、`CTR-ITEM-26-017`、`CTR-ITEM-26-018`；ITEM-04 保持唯一 local journal writer | 账号/设备/settings/conflict UI 与产品 sync DTO |
| Feed / scheduled intake | `app-owned`（generic port 保留） | `CTR-ITEM-23-019`、`CTR-ITEM-26-014` 及 `BEH-ITEM-23-019`、`BEH-ITEM-26-013`、`BEH-ITEM-26-017`；V1 未装配时 fail closed | Feed 页面、订阅规则/实体、云 scheduler 与产品 feed DTO；SDK 保留 cursor/checkpoint/ack/dedup port |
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
docs/migration/manifests/**
scripts/migration/item-30/**
examples/migration-consumers/flyleaf/**
examples/migration-consumers/elsewhere/**
examples/migration-consumers/collision/**
examples/migration-consumers/pocket-museum/**
```

不直接修改：

- `packages/sdk/**`：canonical Contract owner 提供 API；compat 只能依赖 SDK，SDK 禁止反向依赖 compat。
- `docs/VENDOR.md`：由 ITEM-01/governance owner 审批登记；本 Item 只消费 approved entry ref。
- 四个真实消费者仓库：consumer owner 依据生成 fragment 独立切换并回传 receipt。
- Adeptify / Nexus 源码：只读 exact revision；禁止 path/git runtime dependency。

## Fixture 与 evidence 落点

```text
docs/migration/manifests/source-snapshots/*.json
docs/migration/manifests/inventory/*.json
docs/migration/manifests/nexus-capabilities/*.json
docs/migration/manifests/consumers/*.json
docs/migration/manifests/data/*.json
docs/migration/manifests/cutovers/*.json
packages/adeptify-compat/test/fixtures/{api,behavior,errors,crash,security}/**
packages/adeptify-compat/test/golden/{api-report,coverage,consumer-gates}/**
```

Manifest 只能存相对 source ref、digest、schema、stable code 与有界摘要；不得存 secret、credential value、未授权本机路径或用户正文。

## 原子 Actions

| Action | 单一产物 | 前置 / 退出门 |
|---|---|---|
| `ACT-ITEM-30-001` | snapshot + manifest schemas/validator | `CTR-ITEM-30-001`、`CTR-ITEM-30-002`、`CTR-ITEM-30-003`、`CTR-ITEM-30-004` 冻结；invalid/digest tests 通过 |
| `ACT-ITEM-30-002` | published + legacy + consumer callsite inventory | `ACT-ITEM-30-001`；`CTR-ITEM-30-001`、`CTR-ITEM-30-002`、`CTR-ITEM-30-003`、`CTR-ITEM-30-004`；零未分类 entry、source/callsite digests 固定 |
| `ACT-ITEM-30-003` | Nexus 248 exact feature disposition/index + family navigation manifest | `ACT-ITEM-30-002`；`CTR-ITEM-30-005`；pinned checklist 与 output ID/title/section/line/status/priority 集合严格相等且各出现一次；每个 non-drop 有真实 requirement/Item/CTR/BEH 与 mechanism，每个 drop 有负面证据，design gap=0 |
| `ACT-ITEM-30-004` | vendor provenance Gate | `ACT-ITEM-30-003`；`CTR-ITEM-30-006`；每个 vendor entry 有 approved VENDOR ref；未批准 entry 零复制 |
| `ACT-ITEM-30-005` | consumer-specific compat adapters / export allowlist | `ACT-ITEM-30-004`；`CTR-ITEM-30-007` + entry target CTRs；no state/no side-effect/no secret tests |
| `ACT-ITEM-30-006` | data migration engine / manifests | `ACT-ITEM-30-005`；`CTR-ITEM-30-008`、`CTR-ITEM-30-009`；checksum、idempotency、crash、rollback、reauth tests |
| `ACT-ITEM-30-007` | cutover coordinator / one-live-owner probes | `ACT-ITEM-30-006`；`CTR-ITEM-30-010`、`CTR-ITEM-30-011`；禁止 shadow execute、double call/write tests |
| `ACT-ITEM-30-008` | Flyleaf conformance fixture | `ACT-ITEM-30-007`；`CTR-ITEM-30-012` + Flyleaf target CTRs；compile/behavior/clean Tauri Gate |
| `ACT-ITEM-30-009` | Elsewhere conformance fixture | `ACT-ITEM-30-007`；`CTR-ITEM-30-012` + Elsewhere target CTRs；compile/behavior/clean Tauri Gate |
| `ACT-ITEM-30-010` | Collision conformance fixture | `ACT-ITEM-30-007`、`ACT-ITEM-21-011`；`CTR-ITEM-30-012`、`CTR-ITEM-21-014`；`BEH-ITEM-30-013`、`BEH-ITEM-30-014`、`BEH-ITEM-21-016` + 其余 Collision target refs；compile/behavior/clean Tauri、exact reattach、trust/fingerprint、broker-before-callback、no persistence/no fallback Gate |
| `ACT-ITEM-30-011` | Pocket Museum conformance fixture | `ACT-ITEM-30-007`、`ACT-ITEM-13-009`、`ACT-ITEM-04-016`；`CTR-ITEM-30-012`、`CTR-ITEM-13-013`、`CTR-ITEM-04-014`；`BEH-ITEM-30-013`、`BEH-ITEM-30-014`、`BEH-ITEM-13-011`、`BEH-ITEM-04-021` + 其余 Pocket Museum target refs；compile/behavior/clean Tauri、8～30 files、128/512 MiB、cancel/crash/orphan、zero-JS-bytes Gate |
| `ACT-ITEM-30-012` | 首个真实纵切 cutover evidence | `ACT-ITEM-30-008`—`ACT-ITEM-30-011` 中目标 consumer owner 授权；`CTR-ITEM-30-010`、`CTR-ITEM-30-011`、`CTR-ITEM-30-012`；单调用链、旧 owner 关闭、rollback ready |
| `ACT-ITEM-30-013` | compat slice removal Gate | `ACT-ITEM-30-012`；`CTR-ITEM-30-013`；slice consumer count=0、imports/deps/state keys=0、观察窗完成 |
| `ACT-ITEM-30-014` | 完成证据包 | `ACT-ITEM-30-013`、`ACT-ITEM-01-011`、`ACT-ITEM-01-012`；`CTR-ITEM-30-014`、`CTR-ITEM-01-006`、`CTR-ITEM-01-007`；`BEH-ITEM-01-013`、`BEH-ITEM-01-014`；`MIG-01`～`MIG-10`、`G8`、`G10`、`DX-03`、`TRC-01`、`TRC-02`、`AC-19`、`AC-20`、`AC-22`、`AC-23` 无 unresolved gap，并附 `AC-24` 的 ITEM-01 primary evidence + ITEM-30 consumer evidence；不得在 compat 中重建 preset/template owner |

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

- 仅当 target Contract 全部冻结、Luna 可用、vendor entry 已审批且 Work Order executor 为 `gpt-5.6-luna` / `max` 时派发相应实现 Action。
- `gpt-5.6-sol` / `xhigh` 复核 `CTR-ITEM-30-001`、`CTR-ITEM-30-002`、`CTR-ITEM-30-003`、`CTR-ITEM-30-004`、`CTR-ITEM-30-005`、`CTR-ITEM-30-006`、`CTR-ITEM-30-007`、`CTR-ITEM-30-008`、`CTR-ITEM-30-009`、`CTR-ITEM-30-010`、`CTR-ITEM-30-011`、`CTR-ITEM-30-012`、`CTR-ITEM-30-013`、`CTR-ITEM-30-014`、所有 disposition、compat surface、cutover、license/security 与删除 Gate。
- 每个 consumer 必须有独立 compile、behavior、clean package、Tauri Host、crash/recovery 与 import/dependency evidence。
- 任何未分类 entry、缺 target CTR、未经批准 vendor、production shadow execute、双 owner、永久 Nexus runtime、Mock 冒充 Host 或 compat 尚有 consumer，都阻止关闭。
