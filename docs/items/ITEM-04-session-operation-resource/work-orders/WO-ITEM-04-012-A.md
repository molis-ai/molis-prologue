# WO-ITEM-04-012-A 技术任务书

> 本页已完成逐任务 source 审计。accepted Session core/service 可以提供 exact-ref get、active↔archived CAS 和 Session 自身的两阶段 key destroy，但 current source 没有 owner-bound directory read window、Operation activity/count projection、完整 purge impact、outer purge command/manifest ledger或可恢复的跨 owner purge coordinator。独立切片 [`WO-ITEM-04-012-C`](./WO-ITEM-04-012-C.md) 只关 §4.7 preview digest 公式。独立切片 [`WO-ITEM-04-012-D`](./WO-ITEM-04-012-D.md) 只关 TTL / stale。独立切片 [`WO-ITEM-04-012-E`](./WO-ITEM-04-012-E.md) 只关 operation 分桶 / 计数。[`WO-ITEM-04-012-F`](./WO-ITEM-04-012-F.md) 关 lastActivity max 公式。[`WO-ITEM-04-012-G`](./WO-ITEM-04-012-G.md) 关 P0 filter 拒绝。[`WO-ITEM-04-012-H`](./WO-ITEM-04-012-H.md) 关 sort 主字段。[`WO-ITEM-04-012-I`](./WO-ITEM-04-012-I.md) 关 cursor logical 九键。[`WO-ITEM-04-012-J`](./WO-ITEM-04-012-J.md) 关 P0 query 规范化。[`WO-ITEM-04-012-L`](./WO-ITEM-04-012-L.md) 关 P0 entry 投影。[`WO-ITEM-04-012-M`](./WO-ITEM-04-012-M.md) 关 P0 首页投影。[`WO-ITEM-04-012-N`](./WO-ITEM-04-012-N.md) 关 cursor↔query sort 绑定。[`WO-ITEM-04-012-O`](./WO-ITEM-04-012-O.md) 关 get-entry 绑定。[`WO-ITEM-04-012-P`](./WO-ITEM-04-012-P.md) 关 cursor 窗口上界。[`WO-ITEM-04-012-Q`](./WO-ITEM-04-012-Q.md) 关 cursor 严格 after 比较。[`WO-ITEM-04-012-R`](./WO-ITEM-04-012-R.md) 关 continuation page。[`WO-ITEM-04-012-S`](./WO-ITEM-04-012-S.md) 关 cursor 窗口身份绑定。[`WO-ITEM-04-012-T`](./WO-ITEM-04-012-T.md) 关 cursor last-tuple 锚点。[`WO-ITEM-04-012-U`](./WO-ITEM-04-012-U.md) 关 page ref 去重。[`WO-ITEM-04-012-V`](./WO-ITEM-04-012-V.md) 关 page 顺序校验。[`WO-ITEM-04-012-W`](./WO-ITEM-04-012-W.md) 关 Source Port get-one。[`WO-ITEM-04-012-X`](./WO-ITEM-04-012-X.md) 关 source→entry 投影。[`WO-ITEM-04-012-Y`](./WO-ITEM-04-012-Y.md) 关 getDirectoryEntry Application。[`WO-ITEM-04-012-Z`](./WO-ITEM-04-012-Z.md) 关 setArchiveState 委托。[`WO-ITEM-04-012-AA`](./WO-ITEM-04-012-AA.md) 关 get+archive factory。[`WO-ITEM-04-012-AB`](./WO-ITEM-04-012-AB.md) 关 owner / runtimeIdentity 绑定。[`WO-ITEM-04-012-AC`](./WO-ITEM-04-012-AC.md) 关 owner-bound get+archive factory。[`WO-ITEM-04-012-AD`](./WO-ITEM-04-012-AD.md) 关 list 首页 Application。[`WO-ITEM-04-012-AE`](./WO-ITEM-04-012-AE.md) 关 list continuation Application。[`WO-ITEM-04-012-AF`](./WO-ITEM-04-012-AF.md) 关 list pages kit。第 4～7 节给出这些唯一 owner 必须接受的最小闭环；全部 blocker 关闭前，本页不授权写产品代码或测试数据。**本页仍 `incomplete/blocked`，不得标 ready。**

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-012-A`（canonical parent Action 为 `ACT-ITEM-04-012`） |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前唯一 owner | ITEM-04 P0 Session directory read model 与 outer purge orchestration；Session core/service、Operation/Event、ResultResource retention/purge及 native storage仍归各自既有 owner |

## 0. 当前裁决与 exact blockers

### 0.1 裁决

canonical split 固定为：本WO只交付 P0 safe Session directory、active↔archived restore组合与 purge preview/confirmation gate；`WO-ITEM-04-012-B`在本WO accepted 后才追加 P1 title/tags/favorite mutation/filter。不得创建无source mapping的 `WO-ITEM-04-012.md`，不得把A/B重新合并，也不得让B修改A的文件。

ACT-012-A不复制 accepted `SessionApplicationService`、Session reducer/repository/command ledger，不复制 Operation/Event/ResultResource reducer、manifest、retention或purge ledger。directory application只消费一个 owner-bound consistent read Port并投影有界安全条目；archive/restore只委托 accepted `setArchiveState`；purge application只在 durable outer command中组合各owner提供的窄capability。

current Contract同时写了“purge preview”、`SessionApi.purge`、key-first receipt和M2“preview+purge”，但Plan Action输出只列两个Application文件且没有outer command Port。故本WO不能擅自裁决“只预览”还是“预览+完整outer purge”。第5.6～5.10节以**完整outer purge**作为最小闭环target；若source owner裁决本WO只拥有preview，则必须从CTR/BEH/Plan移走`purge`/receipt/恢复责任并指定唯一后续owner，不能留下无人实现的P0 Contract。

### 0.2 exact blockers

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-04-012-A-01` | accepted `SessionRepository`只有exact get/command/claim/CAS，没有list；ACT-012-A不能deep-import `AtomicStorePort.list` | ITEM-04 CTR-010 directory source owner | 接受第5.2节 `SessionDirectorySourcePort`，由composition绑定owner并提供one-window get/page；不得扩写SessionRepository为泛化query owner。**get-one factory 半边已由 [`012-W`](./WO-ITEM-04-012-W.md) 关闭。** list / native window 仍开。不得把本页标 ready |
| `BLOCK-04-012-A-02` | `SessionDirectoryEntry.lastActivityAtMs`没有canonical定义或producer | ITEM-04 Operation/Event projection owner + CTR-010 | **max 公式半边已由 [`012-F`](./WO-ITEM-04-012-F.md) 关闭。** 同一 window producer 仍开。不得由 Application 顺序读三 store 后取 max。不得把本页标 ready |
| `BLOCK-04-012-A-03` | `operationCounts.active/terminal/reconciliationRequired`没有closed state分组、重叠规则、overflow或producer | ACT-003/004 Operation owner + CTR-010 | **分组 / 计数公式半边已由 [`012-E`](./WO-ITEM-04-012-E.md) 关闭**。owner-bound aggregate source 仍开。不得把本页标 ready |
| `BLOCK-04-012-A-04` | directory跨Session与Operation顺序读会产生torn row/page；current source无snapshot generation | ITEM-02 transaction/read-window owner + ACT-011 native adapter | 接受single consistent read window与opaque generation；Memory fake模拟同一语义但不声称process durability |
| `BLOCK-04-012-A-05` | Contract声明两种sort，却把所有cursor末项固定为`lastActivityAtMs`；`created_desc`无法按该tuple闭合 | CTR-010 cursor owner | **sort 主字段半边已由 [`012-H`](./WO-ITEM-04-012-H.md) 关闭。** **cursor↔query sort 绑定半边已由 [`012-N`](./WO-ITEM-04-012-N.md) 关闭。** HMAC / token 编解码仍开。不得把本页标 ready |
| `BLOCK-04-012-A-06` | cursor没有exact wire/version/query preimage、max bytes、window、tie-break、tamper/restart/error语义 | CTR-010 + ITEM-02/native opaque cursor owner | **logical 九键半边已由 [`012-I`](./WO-ITEM-04-012-I.md) 关闭。** **窗口上界半边已由 [`012-P`](./WO-ITEM-04-012-P.md) 关闭。** **tie-break / 严格 after 半边已由 [`012-Q`](./WO-ITEM-04-012-Q.md) 关闭。** **last-tuple 锚点半边已由 [`012-T`](./WO-ITEM-04-012-T.md) 关闭。** HMAC / native token 仍开。JS 不得实现 HMAC。不得把本页标 ready |
| `BLOCK-04-012-A-07` | P0 input包含`tagsAny/favorite`但stable error union没有“P1 filter未安装”code；用`SESSION_INVALID`会把合法future field误报malformed | ITEM-04 central error + CTR-010/012 owner | **P0 显式拒绝半边已由 [`012-G`](./WO-ITEM-04-012-G.md) 关闭。** central error factory 整页仍开。不得把本页标 ready |
| `BLOCK-04-012-A-08` | stable `get` safe summary只在Behavior出现，current `SessionApi.get`返回`SessionSnapshot`；directory get方法名/输入/错误未冻结 | CTR-010 API owner | **P0 query 规范化半边已由 [`012-J`](./WO-ITEM-04-012-J.md) 关闭。** **P0 entry 投影半边已由 [`012-L`](./WO-ITEM-04-012-L.md) 关闭。** **P0 首页投影半边已由 [`012-M`](./WO-ITEM-04-012-M.md) 关闭。** **get-entry 绑定半边已由 [`012-O`](./WO-ITEM-04-012-O.md) 关闭。** **continuation page 半边已由 [`012-R`](./WO-ITEM-04-012-R.md) 关闭。** **page ref 去重半边已由 [`012-U`](./WO-ITEM-04-012-U.md) 关闭。** **page 顺序校验半边已由 [`012-V`](./WO-ITEM-04-012-V.md) 关闭。** **source→entry 投影半边已由 [`012-X`](./WO-ITEM-04-012-X.md) 关闭。** **getDirectoryEntry Application 半边已由 [`012-Y`](./WO-ITEM-04-012-Y.md) 关闭。** **get+archive factory 半边已由 [`012-AA`](./WO-ITEM-04-012-AA.md) 关闭。** **owner / runtimeIdentity 绑定半边已由 [`012-AB`](./WO-ITEM-04-012-AB.md) 关闭。** **owner-bound get+archive factory 半边已由 [`012-AC`](./WO-ITEM-04-012-AC.md) 关闭。** **list 首页 Application 半边已由 [`012-AD`](./WO-ITEM-04-012-AD.md) 关闭。** **list continuation Application 半边已由 [`012-AE`](./WO-ITEM-04-012-AE.md) 关闭。** **list pages kit 半边已由 [`012-AF`](./WO-ITEM-04-012-AF.md) 关闭。** `listDirectory` / nextCursor / queryDigest / HMAC 仍开。**2026-08-19 leftover：不得再拆 hasMore / snapshotDigest / queryDigest 微切片。** 不得发明 HMAC / queryDigest FRAME。字母 `K` 仍空。不得把本页标 ready |
| `BLOCK-04-012-A-09` | archive/restore已由accepted `SessionApplicationService.setArchiveState`完整拥有；若directory再声明mutation repository会形成第二owner | CTR-010 API owner | 明确第5.1节只captured delegation同一个service，返回accepted `SessionMutationReceipt`，A无archive reducer/repository/ledger。**captured delegation 半边已由 [`012-Z`](./WO-ITEM-04-012-Z.md) 关闭。** 不得复制 reducer。不得把本页标 ready |
| `BLOCK-04-012-A-10` | `SessionPurgePreview`六个impact字段缺少逐字段closed计数语义、capacity/overflow和一致性窗口 | CTR-010 + Operation/Resource owners | 接受第4.6/5.5节bounded `SessionPurgeImpactObservation`，counts/digests来自一个accepted window。**2026-08-19 leftover：不得新建 `012-K`。** 012-C 已关 bool↔count 与 digest 形；六字段计数含义 / staging orphan / truncated fold 仍等 008 `inspectImpact` 或 CTR-010 改写 §4.6。不得把 012-C/E 再包一层 |
| `BLOCK-04-012-A-11` | preview TTL、Clock sampling次数、安全Clock错误、`now == expiresAtMs`边界未定义 | ITEM-02 Clock + CTR-010 policy owner | **TTL 公式 + stale 判定半边已由 [`012-D`](./WO-ITEM-04-012-D.md) 关闭**。Clock 采样次数与安全 Clock 错误仍开。不使用`Date.now`/timer/sleep。不得把本页标 ready |
| `BLOCK-04-012-A-12` | impact digest没有canonical preimage/version/field order；无法独立判定遗漏revision/count/source generation | CTR-010 digest owner | **公式半边已由 [`012-C`](./WO-ITEM-04-012-C.md) 关闭**。接受第5.5节UTF-8 preimage V1和SHA-256；digest必须绑定owner、exact Session ref、expiry、all source digests/counts。complete impact / confirm 仍开。TTL 见 [`012-D`](./WO-ITEM-04-012-D.md)。不得把本页标 ready |
| `BLOCK-04-012-A-13` | current `SessionPurgeInput`只回传digest，不回传`expiresAtMs`；query又要求零写入，因此purge无法重建并验证某次preview的expiry | CTR-010 public input owner | 最小方案是在input新增`expectedExpiresAtMs`并纳入digest；另一方案需durable preview record且同步Plan“query无side effect”。二者必须唯一裁决。**2026-08-19 leftover：不得新建 `012-K`。** 现行 CTR `SessionPurgeInput` 无 `expiresAtMs`；§5.1 仍是 target 且保留 durable preview 替换口，CTR-010 未签字。012-C 已把 `expiresAtMs` 编进 preview digest；012-D 已关 `now>=expires`。方案 2 要未验收 durable preview 且须改 Plan。只包 012-D confirm / 再包 012-C 复算 = 过薄。字母 `K` 仍空。`CTR-ITEM-04-078` / `FX-ITEM-04-088` 已由 [`012-L`](./WO-ITEM-04-012-L.md) 领取。不得把本页标 ready |
| `BLOCK-04-012-A-14` | WO-008 的 `ResultResourceSessionPurgePort`仍是target，source文件/fixture/test不存在 | ACT-008 ResultResource purge owner | accepted WO-008并pin第5.6 consumer capability、128-row corpus与source SHA；A只消费，不复制其impact/purge engine |
| `BLOCK-04-012-A-15` | resource impact允许`truncated=true`，但preview没有truncated/continuation字段；不完整candidate set不能产生授权digest | ACT-008 + CTR-010 | 接受“preview必须完整，超bound返回closed error”或bounded page fold协议；禁止对truncated page签发preview |
| `BLOCK-04-012-A-16` | Operation/Event/attachment在Session purge中的close/delete/retain语义与窄capability不存在 | ACT-004/005/007/008及attachment owner | 各owner接受read-only impact与idempotent purge/release/inspect capability；A不得直接写其store或猜cascade |
| `BLOCK-04-012-A-17` | Plan称“purge preview”，Contract/API/M2又要求`purge`与receipt，outer purge唯一owner不明确 | ITEM-04 Plan/CTR/BEH owner | 裁决scope；若完整purge归A，接受第5.6～5.10；若不归A，移出所有A acceptance与consumer依赖并指定单一owner |
| `BLOCK-04-012-A-18` | 没有durable outer purge command、stage CAS、FIFO/idempotency事实；多个owner顺序调用无法在response loss后判定进度 | CTR-010 outer coordinator owner | 接受第5.7节command record/Port；它只拥有orchestration facts，不成为Session/Resource第二ledger |
| `BLOCK-04-012-A-19` | `SessionPurgeReceipt.purgeManifestRef`声称来自Host purge ledger，但无manifest schema、producer、store、retention或exact-ref owner | CTR-010 + ITEM-02/ACT-011 native manifest owner | 接受第5.8节bounded safe manifest及commit Port；manifest不含body/key/path/raw dependent refs |
| `BLOCK-04-012-A-20` | begin Session purge、dependent purge、Session key destroy/finalize的exact顺序和rollback boundary未冻结 | CTR-010 orchestration owner + ACT-002/008 | 接受第4.8节顺序；begin后不回active，unknown只inspect/reconcile，不能重建key或盲重放 |
| `BLOCK-04-012-A-21` | outer command没有inspect/reconcile API；process crash/response loss可能重复dependent effect | CTR-010 recovery owner | 接受第5.1/5.7节`inspectPurge`与closed next-step；effect unknown不得自动dispatch |
| `BLOCK-04-012-A-22` | cancel/timeout在preview、CAS、batch、key destroy前后语义未定义 | CTR-010 + effect capability owners | 接受第6.3节boundary；pre-dispatch零调用，commit后old/new inspect，unknown effect reconcile |
| `BLOCK-04-012-A-23` | outer command fingerprint、derived child keys、same-key replay/different-input冲突和command retention未冻结 | CTR-010 idempotency owner | 接受第5.7节preimage、ASCII child key derivation和full-lifetime fact；不得使用caller raw key作store key/log |
| `BLOCK-04-012-A-24` | directory/preview新错误没有source-owned shared error factory；accepted Session service error class是private | ITEM-04 central error owner | 接受closed codes/retry/recovery/safe context和一个source factory；A不得复制private class或catch任意error猜code |
| `BLOCK-04-012-A-25` | `FX-ITEM-04-009`当前同时列P0 pages/archive/purge与P1 metadata/filter；A/B outputs又要求不重叠 | ITEM-04 Plan fixture owner | 把FX-009冻结为A的P0-only 192 rows，给B分配不同唯一fixture；B不得修改FX-009 |
| `BLOCK-04-012-A-26` | Plan两Application文件不足以表达owner-bound read/outer command Ports，且只列一个directory test | ITEM-04 Plan file owner | 接受第7.6节exact 7-file allowlist、两个tests；不得在执行时临时加barrel/domain/repository文件 |
| `BLOCK-04-012-A-27` | WO-003～009尚未accepted；Operation/Event/Resource/recovery types和fixtures只是target | 对应ACT-003～009 owner | 按顺序accepted并pin完整SHA；A不得从相邻WO文字生成production types |
| `BLOCK-04-012-A-28` | production directory consistent join、cursor、outer ledger/manifest需要native capability，而ACT-011尚未accepted | ACT-011 + ITEM-02 Host bridge owner | accepted native read window、command/manifest transaction和typed bridge；Memory只能用于logic parity |
| `BLOCK-04-012-A-29` | directory source与purge coordinator没有closed factory descriptor、method capture、mock contract或consumer handoff | CTR-010 Port owner | 接受第5.2/5.7 exact descriptors；factory一次snapshot+bind，拒绝extra/inherited/symbol/accessor/Proxy。**directory get-one factory 半边已由 [`012-W`](./WO-ITEM-04-012-W.md) 关闭。** list / purge coordinator 仍开。不得把本页标 ready |
| `BLOCK-04-012-A-30` | `StablePage`目前只由Host contract声明，public Session API却直接使用该名，shared type owner/compatibility未说明 | ITEM-02 shared contract + ITEM-04 public API owner | pin accepted type-only import或迁到shared kernel唯一owner；不得在A复制同名interface |
| `BLOCK-04-012-A-31` | directory页在archive/restore并发下是snapshot page还是live page、next cursor是否继续旧window未冻结 | CTR-010 query owner | 接受snapshot-isolated continuation：同cursor继续同window或`CURSOR_INVALID`，不得混新旧generation。**owner / generation / queryDigest 不透明相等半边已由 [`012-S`](./WO-ITEM-04-012-S.md) 关闭。** HMAC / native window 仍开。不得把本页标 ready |
| `BLOCK-04-012-A-32` | preview期间新Operation/Resource/reference与purge确认并发时的winner/错误优先级未冻结 | CTR-010 + dependent owner | 确认前重读一致impact；任一generation/digest漂移=`SESSION_PURGE_PREVIEW_STALE`且Session/dependent writes0 |

解锁顺序固定为：`WO-003～009 accepted → ITEM-02/ACT-011接受consistent read/cursor/outer ledger所需native能力 → ITEM-04 CTR/BEH接受第4～6节exact semantics/API/errors → Plan接受7-file与A/B fixture split → 产生并pin全部source SHA → 本WO design review`。32项全部关闭后才能把设计状态改为`ready`；execution仍须等待README列出的全部真实前置accepted。

### leftover remaining unique（2026-08-24；012-C～AF accepted；KEEP_BLOCKED）

04-011 leftover remaining unique（fail-closed get/commit）已关。本页 children C～AF 已关 preview digest / TTL / 计数 / lastActivity / filter / sort / cursor logical / query / entry / page / get-one / get+archive / owner bind / list pages kit。本 leftover remaining unique **不是**再拆微切片。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| wrapping list pages kit 当 `listDirectory` / nextCursor | **过薄 / 不能冻** | leftover 已否决再拆 hasMore / snapshotDigest / queryDigest。nextCursor 要 HMAC / native token。`AtomicStorePort.list` / native read window 仍开 |
| 发明 HMAC / queryDigest FRAME | **禁止** | JS 不得实现 HMAC。字母 `K` 仍空 |
| wrapping 012-C/D 当 outer purge confirm | **过薄** | 012-C 已关 digest 形；012-D 已关 stale。complete impact / durable preview / outer command 仍开 |
| wrapping leftover-pin attach / fail-closed 当 native directory window | **过薄** | 04-011 leftover remaining unique KEEP_BLOCKED native Session ledger。fail-closed persist=0 |

**leftover remaining unique exact：** owner-bound consistent native read window；HMAC / opaque cursor token（非 JS HMAC）；directory list source（不得 deep-import `AtomicStorePort.list`）；outer purge command/manifest/inspect；WO-008 `inspectImpact` 完整六字段。这些外国事实关不了本 leftover。

**KEEP_BLOCKED。** 禁止 `012-K`。不得占用 `FX-ITEM-04-009`。页首保持 `incomplete/blocked`。不得把 012-A / 012-B / 011 整页标 ready。本 leftover 没有产品 allowlist、没有新 CTR/FX。迁移分类=`全新实现`（本 leftover 不冻；Adeptify directory/purge saga 不迁入）。

### 2026-08-26 current topology correction（WO-ITEM-04-028；仍 KEEP_BLOCKED）

012-C～AF的25个surviving fragment按`CTR-ITEM-04-124`归入8个未装配`session/extensions/directory`叶子；CTR-081/092/093/095四个零production-consumer重复surface标historical/superseded并退役。该整理只关闭flat path、重复owner与本地Session ref parser，不安装native list/window/HMAC/purge。上表32 blockers、leftover remaining unique、禁止012-K与页首`incomplete/blocked`全部不变；不得以extension存在宣称本页ready或Directory可用。

## 1. 功能与目标

### 1.1 最终用户结果

App可以在不读取正文、secret、本机路径或跨owner信息的前提下，稳定分页查看当前Runtime owner的Session安全目录；并发归档/恢复由accepted Session CAS裁决，不会最后写入者获胜。用户在真正清除Session前可看到有界影响计数，确认仍匹配同一Session revision、同一依赖集合且未过期后才进入key-first purge；response loss或重启后只继续已证明安全的步骤，未知key outcome进入reconcile而不是自动重放。

P0 entry始终省略`safeTitle`，返回fresh frozen `tags=[]`与`favorite=false`。P1字段出现在请求时显式unsupported，不被忽略，也不让B成为P0前置。

### 1.2 本任务唯一交付

- owner-bound P0 directory `get/list` Application与一致read Port；
- 对accepted `setArchiveState`的narrow组合，不新增状态机；
- pure preview validation/projection/digest与Clock-bound expiry；
- source owner若裁决完整purge归A，则包含durable outer command/manifest协调与inspect；
- P0-only closed fixture、directory test、purge preview/recovery test；
- 无public facade/barrel、无metadata mutation、无产品view state。

### 1.3 明确非目标

- 不修改Session core/service/repository/command codec，不新增Session list到现有repository。
- 不实现Operation/Attempt/Event/ResultResource/retention/GC/attachment reducer、repository、cursor、manifest或delete逻辑。
- 不实现P1 title/tags/favorite validator、mutation、filter或其fixture；这些只归012-B。
- 不创建Thread/Project/Journey/Tab/Card/Recycle Bin DTO、selection、expanded state、draft、split、status filter或AppData view profile。
- 不读取/返回prompt、message、event payload、result bytes、ciphertext、key、nonce、owner、绝对路径、SQL、lease fence或raw Host receipt。
- 不新增public export/API report；ACT-014在accepted internal source之上拥有facade。
- 不用offset、page number、`localeCompare`、unbounded scan、sequential cross-store reads、`Date.now`、timer、last-write-wins、自动effect retry或第二purge ledger伪装闭环。
- 不把Memory测试描述成SQLite、Keychain、process restart、cursor authentication或secure deletion保证。

## 2. 必要背景与系统边界

### 2.1 requirement / architecture anchors

| Anchor | 本任务必须守住的事实 |
|---|---|
| `S-01`～`S-08` | Host是secret/文件/加密存储最终边界；owner隔离；foreign与missing同形；错误/日志无正文/secret/path |
| `S-09` | title/tags/favorite是P1；不得成为本P0 slice依赖 |
| `R-07`、`KIT-03`、`AC-6`、`AC-24` | Runtime/Mock共享Contract和oracle；Mock能力诚实；失败/Clock可确定注入 |
| `REL-02`、`REL-03` | crash-safe、可恢复；未知副作用不自动重放；持久schema forward-only |
| architecture §4/§7 | `App → facade → application → Port → Host/native → receipt/event`；Application不deep-import Store/native |
| architecture §16 | 单写owner；CAS/lease/queue；正文只走ResultResource；event/error只含bounded safe summary |
| `CTR-ITEM-04-001/006/010` | accepted Session service、ResultResource purge capability、P0 directory/preview/purge gate必须组合而非互相复制 |
| `BEH-ITEM-04-010/015` | archive可逆且revision单调；purging不可restore；preview stale/expiry拒绝；purge key-first且unknown reconcile |

### 2.2 当前设计preimage

| Source | SHA-256 | 审计结论 |
|---|---|---|
| root `AGENTS.md` | `9ec4f5490330206013503e6967609897809a74f2d4892765831411cf4d5399f5` | WO、Host、single-owner、文件范围纪律 |
| `docs/product/requirements.md` | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` | security/reliability/P1 S-09 anchors |
| `docs/product/architecture.md` | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` | call chain、CAS、unknown outcome、ResultResource |
| ITEM-04 Plan / Contract / Behavior | `a023c68912f97416ef29540b8096b68b7c2c007fd90620a88f04096c753106c2` / `2c696f27ba54368fcc9d7d94d87e056e7714560fbde6236cdb03f818bbbe91dd` / `baf57d1350b3d008c969533f2d7fcea477647e8d22e81447eeac05c8876af65e` | A/B split存在；directory/cursor/purge source contract不闭合 |
| ITEM-04 README | `3561e7b73a6cd7405b21919db8c9180879f6dfd8a1608f68023389fabb804f76` | WO-003～011均target-only；A为下一canonical WO |
| WO-003～011 | `cbb922ee42f32599822eba13d8bfc6cd33ed95675b95568e8ee031ee012c94a9` / `43cbcecad9ea25b94d00a1991c43ad21de785043f7c718743e1a89be6ce33928` / `3b3ae8a0160fb2a3ea45c2cd43129295b8d4decd770b15e7970efa76c1ad01d1` / `b8898d18d7950a89a90f94edd40b172c34dbaed3bf6881854ef2974db6ed4acb` / `4a6d4d5ade89fd1deeddc91c6fca61b44a0a9ddd9ef65958a9e07d88a2fe51d6` / `93d6873791fea1a7508f863f3a33bc25c3c4850223b87530131b6b464d62c92b` / `c42b3b6012931d55f64e582951ed709b2fd4b3263d42e24153333fa9caf0265a` / `a025b7907a3737cb2558db896c779e4bb70e2aa9716b1d843c8fc0703bd60cf2` / `adf07dfd8000ed3e998de2989dfeefda0c7ce03570c5b72e258b3b6715a91b8b` | target依赖与owner gaps必须先accepted |
| accepted Session domain / service / repository / effects | `911188d0e0e656f92fb627342e39c179333cb8d0f7615ea89049530dada9cfab` / `fcdbdf5c26c98592192da452da1575a786a7bd4232267ed7d467103622957e34` / `76f872fbf427732fc73111444a0ab47d48f92e2124771e7fb52435c30a6db85b` / `ec6afb3dc1ac92a98b8829eb499ffa4268aa617846df0beb8d7de9a9dda88b62` | exact get/archive/begin/finish/inspect source存在；无list/directory/outer purge |
| accepted Session fixture / service test | `76d85caddcdaf31e6b7eb39d78eeabf791a36a2f205a230f4b80ab2faa3bfcb7` / `640a330f5e4dc782f0da91c297abf618ea90c56ac797f23b39e5364524b3ec8e` | 59 executable rows；A必须保持全通过 |
| WO-008 target | `93d6873791fea1a7508f863f3a33bc25c3c4850223b87530131b6b464d62c92b` | 定义ResultResource impact/purge capability但未accepted |
| WO-012-B placeholder | `3253f7bf711d28d3a8df4c8186bb4dcd23a481924b19066b5e99f044192abc05` | P1 downstream；本WO禁止修改 |

这些SHA只固定本次设计审计preimage，不等于execution acceptance。解锁review必须重算所有accepted source/test/fixture完整SHA；任一漂移先重审API、counts与behavior，不按“latest”静默消费。

### 2.3 唯一 owner矩阵

| Fact / capability | 唯一 owner | ACT-012-A角色 |
|---|---|---|
| RuntimeIdentity/OwnerScope/Clock/Store/native cursor authentication/Host bridge | ITEM-02、ACT-011 | 只消费captured owner-bound Port和Clock；不接收public owner/path/key |
| Session identity/state/P0 metadata/default projection | ACT-001 | 调用`projectP0SessionSnapshot`或accepted equivalent；不复制validator/reducer |
| Session command/CAS/key scope begin/finish | ACT-002 | archive与Session自身purge步骤只委托`SessionApplicationService` |
| Operation/Attempt state、activity、Session relation | ACT-003/004 | 消费有界aggregate facts；不读repository、不分类第二次 |
| Event sequence/payload/store/subscription | ACT-005/006 | directory只消费accepted last-activity fact；不读payload或拥有cursor |
| ResultResource manifest/content | ACT-007 | 不读body；只消费count/digest/ref-safe impact |
| retention/reference/key-first resource purge | ACT-008 | 调用窄impact/purge/inspect capability；不写control/ledger |
| cross-store recovery observation | ACT-009/011 | 复用consistent window能力；A只拥有directory/outer purge projection |
| P0 directory query/preimage/API | ACT-012-A | 本任务唯一owner |
| outer Session purge orchestration fact/manifest | ACT-012-A，前提是source裁决完整purge归A | 只拥有stage/idempotency/receipt，不拥有各dependent状态 |
| P1 metadata/filter | ACT-012-B | zero source/write |
| public Session facade | ACT-014 | downstream re-export accepted types；不deep-importPort |

## 3. 架构位置与调用链

### 3.1 target module职责

| 文件 | 唯一职责 | 禁止生产 |
|---|---|---|
| `application/session-directory.ts` | closed input validation、P0 safe projection、directory get/list、archive delegation、error precedence | repository query、cursor codec、metadata、body、purge state |
| `application/session-purge-preview.ts` | preview preimage/expiry/confirm、outer command orchestration与safe receipt，若完整purge归A | Session/Operation/Resource reducer、key destroy implementation、generic saga |
| `ports/session-directory-source.ts` | owner-bound one-window directory observation与opaque cursor continuation | public owner、P1 filter、body、mutation、raw Store |
| `ports/session-purge-coordinator.ts` | consistent purge impact、durable outer command CAS、bounded manifest及dependent capability types | dependent reducer/ledger、key/path/body、generic transaction |
| `test/fixtures/item-04/session-directory-purge-v1.json` | P0-only 192 literal schedules/expected safe facts | title/tags/favorite/filter cases、raw secret/body/path |
| `test/item-04/session-directory-core.test.ts` | directory/get/archive/CAS/cursor/security oracle | production fake state machine、P1 tests |
| `test/item-04/session-purge-preview.test.ts` | preview/stale/expiry/outer recovery/concurrency oracle | real Host claim、P1 tests |

### 3.2 producers与consumers

| Producer | accepted后提供 | A如何消费 |
|---|---|---|
| ACT-001/002 | Session core/projector、exact-ref get、archive CAS、begin/finish purge、59-row corpus | type/source import与captured service；不得直接访问repository |
| ACT-003/004 | canonical Operation state、Session backlink、updated time、impact/purge capability | directory counts/activity与purge impact；无raw Operation list |
| ACT-005/006 | canonical event committed activity事实 | 只进入source window digest/last activity，不返回payload |
| ACT-007/008 | resource impact digest、bounded purge/inspect receipt | preview/outer purge composition，不复制manifest/GC |
| ACT-009/011 | consistent owner-bound native read window | production directory/impact source adapter |
| ITEM-02 | RuntimeIdentity、Clock、stable error、typed Host bridge | factory capture；无public owner/Clock injection |

真实consumers是ACT-014 public facade、ITEM-27 AppData/view composition与ITEM-30 compatibility adapter。它们只消费`SessionDirectoryApplicationService`和`SessionPurgeApplicationService`，不能取得read Port、outer ledger、cursor body、owner digest或dependent purge capability。012-B只消费A的accepted directory source extension seam，不修改A的文件或P0 fixture。

### 3.3 唯一调用链

```text
App adapter
→ ACT-014 public `runtime.sessions.listDirectory/getDirectoryEntry/setArchiveState`
→ SessionDirectoryApplicationService
→ SessionDirectorySourcePort (owner captured)
→ Memory semantic fake OR typed Host/native consistent read window
→ immutable StablePage<SessionDirectoryEntry>

App adapter
→ public `previewPurge`
→ SessionPurgeApplicationService.previewPurge
→ accepted Clock sample + SessionPurgeImpactPort.inspectWindow
→ pure closed counts/preimage/SHA-256
→ immutable SessionPurgePreview

App adapter
→ public `purge`
→ SessionPurgeApplicationService.purge
→ SessionPurgeCoordinatorPort reserve/advance CAS
→ accepted SessionApplicationService.beginPurge
→ accepted dependent purge capabilities (Operation/Event/ResultResource)
→ accepted SessionApplicationService.finishPurge
→ coordinator commit bounded manifest + receipt
→ SessionPurgeReceipt / inspectPurge
```

任何shortcut均非法：facade→Store、Application→AtomicStore/Journal/SQLite、directory→OperationRepository、purge→resource repository/key Host、consumer→outer command ledger、012-B→修改P0 source。

## 4. 技术逻辑

### 4.1 descriptor与输入快照

两个factory都只接受prototype exact `Object.prototype`、own enumerable data keys恰好匹配的plain object；拒绝missing/extra/symbol/inherited/accessor/class/array/Proxy以及任意getter trap。factory验证后对每个method用`Function.prototype.bind` capture一次并freeze；后续不重新读取mutable options/Port。invalid descriptor在任何Clock/Port/Session call前返回accepted `RUNTIME_OPTIONS_INVALID`。

每个public-shaped input同样先snapshot closed data descriptors再验证；ref复用accepted Session exact-ref validator/semantic copy，字符串不trim/coerce，number必须primitive safe integer且拒绝`-0`。输出fresh copy、递归freeze、无Port/caller alias；`tags`每条都是fresh frozen空数组，`safeTitle` own property不存在。

### 4.2 P0 directory query

- `states` absent表示`active|archived|purging`；present必须是non-empty、最多3个、无重复、只含这三个literal，canonical order固定`active,archived,purging`。
- `persistence` absent或`ephemeral|encrypted`。
- `updatedAfterMs` absent或safe integer `0..9007199254740991`；comparison exact为`updatedAtMs > updatedAfterMs`，不是`>=`。
- `sort`必填，exact `updated_desc|created_desc`；`limit`整数`1..100`；cursor absent或ASCII base64url/token grammar、UTF-8 `1..2048` bytes。
- `tagsAny`或`favorite` own property存在即P0 unsupported；不得因值为空/false而忽略。最终code按BLOCK-07 source裁决。
- unknown/extra field、purged state、empty states、duplicate state、NaN/Infinity/-0/fraction/oversize cursor在Port call前失败。

filter由Application规范化并形成`queryDigest`；Port不能改变states/order/bounds。page最多`limit`项，nextCursor只在同window仍有item时存在；items无重复且严格按tuple排序。`snapshotDigest`必须是`sha256:`+64 lowercase hex，并绑定owner namespace、query、window generation及页内每个`session ref/value digest/operation aggregate digest`，不包含正文或raw owner。

### 4.3 stable order与cursor V1

source owner必须先关闭BLOCK-05。最小target exact为：

- `updated_desc` primary=`lastActivityAtMs` descending；
- `created_desc` primary=`createdAtMs` descending；
- tie-break=`session id`按UTF-16 code unit ascending，再`revision`numeric descending；
- continuation只返回严格排在last tuple之后的rows；不使用offset、page number、locale或physical row id。

cursor authenticated body仅由source/native处理，logical V1 fields恰好为：`schemaVersion=1,ownerNamespaceDigest,queryDigest,sort,snapshotGeneration,snapshotUpperBoundAtMs,lastPrimaryAtMs,lastSessionId,lastRevision`。token不含path、username、raw owner、filter text或record body。wrong owner/query/sort/version/generation/MAC、missing/extra/noncanonical field、expired native window、oversize或tuple不存在均同形`CURSOR_INVALID`且candidate泄露0。Memory fake可用private exact token→state map模拟binding/tamper/restart invalidation，但不得声称HMAC或process restart。

同一cursor继续原snapshot window：并发archive/create/update不插入旧window，也不让已返回row重复；source若无法保留window，必须显式`CURSOR_INVALID`，不能切到latest generation。first page只读；cursor use也无business mutation。

### 4.4 directory get与archive/restore

`getDirectoryEntry({ref})`读取同一source observation并投影一个entry；missing、foreign owner、purged同形`SESSION_NOT_FOUND`。stale ref不得升级到latest revision；按source裁决返回`REVISION_CONFLICT(currentRevision)`或not-found，但必须与accepted exact-ref get一致并在Contract冻结。

`setArchiveState`不产生任何本地proposal/ledger：closed input验证后原样fresh copy给captured accepted `SessionApplicationService.setArchiveState`。active→archived与archived→active各revision+1；same target=`INVALID_TRANSITION`；purging/purged不可restore；stale ref=`REVISION_CONFLICT`；same idempotency key/same fingerprint replay同receipt，same key/different target或revision=`IDEMPOTENCY_CONFLICT`。directory source最终反映winner；A不以缓存覆盖source。

### 4.5 last activity与operation counts最小闭环target

source amendment必须冻结以下exact semantics，或同步修改Entry字段：

- `active = prepared + running`；
- `terminal = completed + failed + cancelled`；
- `reconciliationRequired = reconciliation_required`；
- 每个Operation恰好进入一个bucket，Attempt不单独计数，retry新Operation按新ref计1；
- count为safe integer `0..9007199254740991`，overflow/corrupt不clamp，整页fail closed；
- `lastActivityAtMs = max(Session.updatedAtMs, every related Operation.updatedAtMs, every committed canonical Event.occurredAtMs)`；不存在Operation/Event时等于Session.updatedAtMs；uncommitted/staged/foreign facts不参与；
- related relation只能由accepted Session backlink/source key证明，不能按ID前缀、latest ref或正文推断；
- 三count、lastActivity、Session core和source digests来自同一read window。

若ACT-003/005 accepted source没有上述timestamp/backlink，唯一owner必须先增加read-safe aggregate fact；A不得自行扫描event payload或生成第二relation。

### 4.6 purge impact计数target

`inspectWindow`返回同一owner/Session exact revision的closed safe observation：

- `operationCount`：该Session全部canonical Operation数量，含所有state且无重复；
- `resourceCount`：accepted Resource manifest与Session/Operation relation证明属于该Session的distinct resource数量；staging orphan按ACT-008 source裁决是否计入，必须固定；
- `encryptedContentCount`：待destroy的distinct opaque key authority数量，不是chunk/row/byte数量；
- `keyDestructionRequired = encryptedContentCount > 0`；
- `operationImpactDigest`、`resourceImpactDigest`、`referenceGenerationDigest`均为closed SHA-256 safe digest；
- `complete=true`才可签发preview；任一source truncated/overflow/corrupt/unavailable均无preview；
- observation不返回Operation/Resource/Event/consumer refs，不返回body/key/path或candidate list。

以上字段目前不是accepted truth；source owner可以调整含义，但必须逐字段唯一且与receipt/resource cleanup相符后本WO才ready。

### 4.7 preview纯函数、Clock与digest

preview调用顺序固定：closed input → accepted Runtime/owner → signal/deadline precheck → Clock sample一次 → consistent impact read一次 → exact ref/revision/state验证 → complete/bounds验证 → pure preimage/digest/project。任何失败output0且业务write0。

最小TTL target=`300000ms`；`expiresAtMs = acceptedClock.wallTimeMs + 300000`，加法溢出fail closed。Clock invalid/rollback/epoch drift沿accepted Clock error，不能fallback `Date.now`。确认时`now >= expiresAtMs`即`SESSION_PURGE_PREVIEW_STALE`。

canonical preview preimage为UTF-8、NUL分隔、无locale/JSON：

```text
prologue-session-purge-preview-v1\0
ownerNamespaceDigest\0sessionId\0sessionRevision\0sessionState\0persistence\0
operationCount\0resourceCount\0encryptedContentCount\0keyDestructionRequired(0|1)\0
operationImpactDigest\0resourceImpactDigest\0referenceGenerationDigest\0expiresAtMs
```

`impactDigest = sha256:<lowercase hex>`。每个数字用canonical base-10无sign/leading zero；bool只`0|1`。任何字段、顺序、TTL/state/owner/source digest变化都使digest变化。preview ref必须等于请求exact ref；输出递归freeze。

### 4.8 purge确认与effect顺序

完整outer purge若归A，控制顺序固定：

1. closed validate input/signal；derive owner与outer `commandId/fingerprint`，先查durable command。
2. completed same fingerprint立即返回同receipt；same id不同fingerprint=`IDEMPOTENCY_CONFLICT`；unknown/reconcile只inspect，不自动effect。
3. 新command采Clock一次，读取consistent impact；先判ref/revision/state，再判`now >= expectedExpiresAtMs`，最后重算digest；任一不符=`SESSION_PURGE_PREVIEW_STALE`且writes/effects0。
4. CAS reserve outer `prepared` command；不同idempotency command同Session由owner+session FIFO/lease串行。
5. 调accepted Session service `beginPurge`，只允许active/archived→purging；commit receipt exact验证后advance `session-purging`。
6. 按各owner accepted capability关闭Operation/Event/attachments并purge ResultResource；每一batch receipt先exact验证再advance cursor/count/digest。新reference或in-use使command停在closed blocked/reconcile stage，Session不回active。
7. 全dependent cleanup满足accepted gate后commit bounded purge manifest，再调用accepted Session service `finishPurge`执行Session key destroy/finalize。
8. raw Host/Resource receipt只由其owner验证；A只消费narrow proof。unknown记录`reconciliation-required`并返回`PURGE_UNCERTAIN`，destroy/cleanup调用本invocation不重放。
9. exact purged Session receipt后advance `session-purged`，commit final immutable receipt与`completed`；response返回safe copy。

不得在dependent state仍可能被新引用时先destroy Session key；不得用rollback恢复active；不得在unknown时重建key、换key或再次destroy；不得用cleanup pending声称ciphertext complete。

### 4.9 error precedence

| Priority | Boundary | exact outcome / zero-call assertion |
|---:|---|---|
| 1 | factory/Port descriptor invalid | `RUNTIME_OPTIONS_INVALID`；all dependencies0 |
| 2 | input shape/ref/revision/idempotency/limit/cursor grammar invalid | `SESSION_INVALID`或`CURSOR_INVALID`；Clock/Port0 |
| 3 | P1 filter field present inA | source-accepted unsupported code；directory source0 |
| 4 | already aborted/deadline expired | accepted cancel/timeout；business Port0 |
| 5 | cursor binding/window invalid | `CURSOR_INVALID`；candidate/body0 |
| 6 | storage/source corrupt or unavailable | accepted stable Host/Store code；不改写成not-found |
| 7 | foreign/missing/purged Session | `SESSION_NOT_FOUND`；无impact detail |
| 8 | exact ref/expected revision stale | `REVISION_CONFLICT(currentRevision)`；mutation/effect0 |
| 9 | state disallows action | `INVALID_TRANSITION`；mutation/effect0 |
| 10 | completed outer command same/different fingerprint | replay receipt / `IDEMPOTENCY_CONFLICT` |
| 11 | preview expired、incomplete或impact/generation漂移 | `SESSION_PURGE_PREVIEW_STALE`；new command/effect0 |
| 12 | command CAS/lease race | replay/current conflict；不last-write-wins |
| 13 | dependent in-use/capability error | 保持purging，按source retry/reconcile policy；不继续key destroy |
| 14 | effect outcome unknown | `PURGE_UNCERTAIN`；durable reconcile stage，no auto replay |

completed replay必须在public purged get之前从owner-bound command查询，否则purged隐藏会让response-loss caller永远拿不到receipt；该例外不泄露foreign owner，因为command ID包含owner namespace且input先通过closed validation。

## 5. Contract

> 本节是最小source amendment target，不是current accepted export。blocker关闭且source SHA回填前，实现者不得把这些名字当作已存在接口，也不得自行改名/加字段。

### 5.1 Application API

```ts
import type { StablePage } from "../../host/contract.js";
import type { ExactRef, RuntimeIdentity } from "../../kernel/identity.js";
import type { SessionSnapshot } from "../domain/session.js";
import type {
  SessionArchiveInput,
  SessionApplicationService,
  SessionMutationReceipt,
} from "./session-service.js";
import type { SessionDirectorySourcePort } from "../ports/session-directory-source.js";
import type {
  SessionPurgeCoordinatorPort,
  SessionPurgeImpactPort,
} from "../ports/session-purge-coordinator.js";

export interface SessionOperationCounts {
  readonly active: number;
  readonly terminal: number;
  readonly reconciliationRequired: number;
}

export interface SessionDirectoryEntry {
  readonly ref: ExactRef<"session">;
  readonly state: "active" | "archived" | "purging";
  readonly persistence: "ephemeral" | "encrypted";
  readonly safeTitle?: string;
  readonly tags: readonly string[];
  readonly favorite: false;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly lastActivityAtMs: number;
  readonly operationCounts: SessionOperationCounts;
}

export interface SessionDirectoryInput {
  readonly states?: readonly ("active" | "archived" | "purging")[];
  readonly persistence?: "ephemeral" | "encrypted";
  readonly tagsAny?: readonly string[];
  readonly favorite?: boolean;
  readonly updatedAfterMs?: number;
  readonly sort: "updated_desc" | "created_desc";
  readonly limit: number;
  readonly cursor?: string;
}

export interface SessionDirectoryApplicationService {
  getDirectoryEntry(input: Readonly<{ ref: ExactRef<"session"> }>): Promise<SessionDirectoryEntry>;
  listDirectory(input: SessionDirectoryInput): Promise<StablePage<SessionDirectoryEntry>>;
  setArchiveState(input: SessionArchiveInput): Promise<SessionMutationReceipt>;
}

export function createSessionDirectoryApplicationService(options: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  source: SessionDirectorySourcePort;
  sessions: SessionApplicationService;
}>): SessionDirectoryApplicationService;

export interface SessionPurgePreviewInput {
  readonly ref: ExactRef<"session">;
  readonly expectedRevision: number;
}

export interface SessionPurgePreview {
  readonly ref: ExactRef<"session">;
  readonly operationCount: number;
  readonly resourceCount: number;
  readonly encryptedContentCount: number;
  readonly keyDestructionRequired: boolean;
  readonly impactDigest: `sha256:${string}`;
  readonly expiresAtMs: number;
}

export interface SessionPurgeInput {
  readonly ref: ExactRef<"session">;
  readonly expectedRevision: number;
  readonly expectedImpactDigest: `sha256:${string}`;
  readonly expectedExpiresAtMs: number;
  readonly idempotencyKey: string;
  readonly signal?: AbortSignal;
}

export interface SessionPurgeReceipt {
  readonly ref: ExactRef<"session">;
  readonly keyDestroyed: boolean;
  readonly ciphertextCleanup: "pending" | "complete";
  readonly resourceCount: number;
  readonly purgeManifestRef: ExactRef<"purge-manifest">;
  readonly impactDigest: `sha256:${string}`;
  readonly commandFingerprint: `sha256:${string}`;
  readonly idempotencyReplay: boolean;
}

export type SessionPurgeInspection =
  | Readonly<{ readonly status: "not-found" }>
  | Readonly<{ readonly status: "completed"; readonly receipt: SessionPurgeReceipt }>
  | Readonly<{ readonly status: "resumable"; readonly nextStep: "begin-session" | "purge-dependents" | "finish-session" | "commit-receipt" }>
  | Readonly<{ readonly status: "reconciliation-required"; readonly reason: "dependent-effect-unknown" | "session-key-outcome-unknown" }>;

export interface SessionPurgeApplicationService {
  previewPurge(input: SessionPurgePreviewInput): Promise<SessionPurgePreview>;
  purge(input: SessionPurgeInput): Promise<SessionPurgeReceipt>;
  inspectPurge(input: Readonly<{ idempotencyKey: string }>): Promise<SessionPurgeInspection>;
}

export function createSessionPurgeApplicationService(options: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  sessions: SessionApplicationService;
  impact: SessionPurgeImpactPort;
  coordinator: SessionPurgeCoordinatorPort;
}>): SessionPurgeApplicationService;
```

`expectedExpiresAtMs`是BLOCK-13的最小zero-write方案；上游若裁决durable preview record，必须在ready前替换这段API、preimage、fixture与tests，不能同时保留两种truth。`signal`是否属于public `SessionPurgeInput`也须同步current Contract；preview/directory query无effect，signal可由facade统一处理，不隐式加字段。

### 5.2 Directory source Port

```ts
import type { StablePage } from "../../host/contract.js";
import type { ExactRef } from "../../kernel/identity.js";
import type { SessionCoreRecord } from "../domain/session.js";

export interface SessionDirectoryObservation {
  readonly session: SessionCoreRecord;
  readonly sessionValueDigest: `sha256:${string}`;
  readonly lastActivityAtMs: number;
  readonly operationCounts: Readonly<{
    readonly active: number;
    readonly terminal: number;
    readonly reconciliationRequired: number;
  }>;
  readonly operationAggregateDigest: `sha256:${string}`;
  readonly sourceGenerationDigest: `sha256:${string}`;
}

export interface SessionDirectorySourcePort {
  get(input: Readonly<{
    sessionRef: ExactRef<"session">;
  }>): Promise<SessionDirectoryObservation | null>;
  list(input: Readonly<{
    states: readonly ("active" | "archived" | "purging")[];
    persistence: "ephemeral" | "encrypted" | null;
    updatedAfterMs: number | null;
    sort: "updated_desc" | "created_desc";
    limit: number;
    cursor?: string;
    queryDigest: `sha256:${string}`;
  }>): Promise<StablePage<SessionDirectoryObservation>>;
}
```

factory/composition capture的Port已绑定Runtime owner；input/output都没有owner。Port只返回canonical Session core和safe aggregate facts，不返回Session command、Operation/Event/Resource ref/body、raw cursor body、owner digest或storage row。Application逐row验证ref/state/timestamps/counts/digests/freshness与strict order；invalid source row=`STORAGE_CORRUPT`且整页不部分返回。

### 5.3 source cursor与StablePage ownership

`StablePage`必须复用accepted唯一type owner，A不复制interface。source负责opaque cursor的mint/validate/window lifecycle；Application只做token outer grammar/bound与pass-through。Port adapter错误只允许accepted `CURSOR_INVALID`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE`/equivalent；不能抛SQLite/path/JSON/MAC文本。fake必须脚本化page/window/tamper/restart，不使用production source生成expected。

### 5.4 preview impact Port

```ts
import type { ExactRef } from "../../kernel/identity.js";
import type { SessionCoreRecord } from "../domain/session.js";

export interface SessionPurgeImpactObservation {
  readonly session: SessionCoreRecord;
  readonly sessionValueDigest: `sha256:${string}`;
  readonly operationCount: number;
  readonly resourceCount: number;
  readonly encryptedContentCount: number;
  readonly keyDestructionRequired: boolean;
  readonly operationImpactDigest: `sha256:${string}`;
  readonly resourceImpactDigest: `sha256:${string}`;
  readonly referenceGenerationDigest: `sha256:${string}`;
  readonly complete: true;
}

export interface SessionPurgeImpactPort {
  sampleClock(): Promise<Readonly<{
    wallTimeMs: number;
    monotonicMs: number;
    epoch: string;
  }>>;
  inspectWindow(input: Readonly<{
    sessionRef: ExactRef<"session">;
    operationLimit: 1000;
    resourceLimit: 1000;
  }>): Promise<SessionPurgeImpactObservation>;
}
```

limits只是minimum target；source若需要page fold，必须以一个stable window token完成并在Port内fold，Application看不到candidate cursor。`complete`不能为false；不完整应throw closed capacity error。Clock若继续由独立accepted Port提供，应从该interface移除并在factory exact options列出，不能两处采样。

### 5.5 preview output oracle

Application验证observation.session exact匹配、owner/namespace由captured Runtime派生、state仅active/archived、expectedRevision等于ref revision及current revision；purging不能重新签发preview，purged同not-found。`keyDestructionRequired`必须与counts/source policy一致；任何digest malformed或count invalid整次fail closed。preview本身不reserve command、不改Session、不生成manifest、不调用dependent purge。

### 5.6 outer purge command schema

```ts
export type SessionPurgeCommandStage =
  | "prepared"
  | "session-purging"
  | "dependents-purging"
  | "dependents-purged"
  | "session-finish-dispatched"
  | "session-purged"
  | "completed"
  | "reconciliation-required";

export interface SessionPurgeCommandRecord {
  readonly schemaVersion: 1;
  readonly commandId: string;
  readonly commandFingerprint: `sha256:${string}`;
  readonly ownerNamespaceDigest: `sha256:${string}`;
  readonly requestedRef: ExactRef<"session">;
  readonly expectedImpactDigest: `sha256:${string}`;
  readonly expectedExpiresAtMs: number;
  readonly stage: SessionPurgeCommandStage;
  readonly revision: number;
  readonly currentSessionRef: ExactRef<"session">;
  readonly dependentCursor: string | null;
  readonly purgedResourceCount: number;
  readonly dependentReceiptDigest: `sha256:${string}` | null;
  readonly manifestRef: ExactRef<"purge-manifest"> | null;
  readonly result: SessionPurgeReceipt | null;
  readonly reconcileReason: "dependent-effect-unknown" | "session-key-outcome-unknown" | null;
}
```

command preimage exact：`prologue-session-purge-command-v1\0ownerNamespaceDigest\0sessionId\0revision\0expectedImpactDigest\0expectedExpiresAtMs`；`commandId=hex(sha256("prologue-session-purge-command-id-v1\0"+ownerNamespaceDigest+"\0"+idempotencyKey))`的前32 lowercase hex并加固定`sp.`前缀。raw idempotency key只在validation/preimage内短暂存在，不持久化/返回/log。child keys分别为`sb.<32hex>`、`sf.<32hex>`、`dp.<32hex>.<canonical batch index>`，全部满足accepted identifier grammar且只由outer command digest导出。

stage revision从1开始，每次advance exact +1且受current envelope CAS。`reconciliation-required`只可由effect-dispatched stage进入；不能凭exception猜before/after。completed record与manifest full-lifetime retained；不得TTL删除后让same key重新执行。

### 5.7 coordinator Port

```ts
export interface SessionPurgeCommandEnvelope {
  readonly revision: number;
  readonly valueDigest: `sha256:${string}`;
  readonly record: SessionPurgeCommandRecord;
}

export interface SessionPurgeManifest {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"purge-manifest">;
  readonly sessionRef: ExactRef<"session">;
  readonly impactDigest: `sha256:${string}`;
  readonly operationCount: number;
  readonly resourceCount: number;
  readonly keyAuthorityCount: number;
  readonly dependentReceiptDigest: `sha256:${string}`;
  readonly cleanup: "pending" | "complete";
}

export interface SessionDependentPurgeReceipt {
  readonly status: "more" | "complete" | "reconciliation-required";
  readonly nextCursor?: string;
  readonly purgedResourceCount: number;
  readonly receiptDigest: `sha256:${string}`;
  readonly cleanup: "pending" | "complete";
  readonly reconcileReason?: "dependent-effect-unknown";
}

export interface SessionPurgeCoordinatorPort {
  getCommand(commandId: string): Promise<SessionPurgeCommandEnvelope | null>;
  reserveCommand(record: SessionPurgeCommandRecord): Promise<SessionPurgeCommandEnvelope>;
  advanceCommand(input: Readonly<{
    current: SessionPurgeCommandEnvelope;
    next: SessionPurgeCommandRecord;
  }>): Promise<SessionPurgeCommandEnvelope>;
  purgeDependents(input: Readonly<{
    sessionRef: ExactRef<"session">;
    impactDigest: `sha256:${string}`;
    idempotencyKey: string;
    cursor?: string;
    limit: 100;
    signal?: AbortSignal;
  }>): Promise<SessionDependentPurgeReceipt>;
  commitManifest(input: Readonly<{
    command: SessionPurgeCommandEnvelope;
    manifest: SessionPurgeManifest;
  }>): Promise<Readonly<{
    command: SessionPurgeCommandEnvelope;
    manifest: SessionPurgeManifest;
  }>>;
  inspectDependentEffect(input: Readonly<{
    commandId: string;
  }>): Promise<Readonly<{
    status: "not-dispatched" | "committed" | "unknown";
    receipt?: SessionDependentPurgeReceipt;
  }>>;
}
```

`purgeDependents`只是orchestration capability aggregator；它必须由accepted Operation/Event/ResultResource owners组成，不能自己存第二份dependent状态。若source owners不能提供一个exact aggregate capability，Plan必须把每个typed capability列入factory options并冻结顺序；不得以`Record<string,unknown>`、callback array或generic command替代。

### 5.8 manifest与receipt

manifest是有界safe tombstone，不是删除candidate清单：无Operation/Resource/Event refs、body、path、key、owner或raw Host receipt。manifest ref由owner-bound native ledger一次mint，grammar/revision复用accepted exact-ref owner；same outer command重放返回同ref/digest。`ciphertextCleanup=pending`只表示key authority已证明destroyed、ciphertext cleanup尚可继续；`keyDestroyed=false`只允许source明确证明该Session及dependents无需key destruction，不能用unknown映射false。

最终receipt ref必须是purged exact Session revision；public Session get仍not-found。receipt `resourceCount`来自accepted preview+purge manifest并由dependent receipt验证，不能在完成后重新count。`commandFingerprint`/`impactDigest`格式exact SHA-256；`idempotencyReplay`由当前invocation是否读取completed record决定，不写回truth。

### 5.9 state/CAS/FIFO/lease

- directory/preview pure query不进入mutation queue，不持有lease，不reserve command。
- archive/restore使用accepted Session owner FIFO/CAS；A不加第二mutex/queue。
- outer purge同owner+session串行；production winner由native CAS/lease/transaction证明，JS Promise queue只能做same-instance fairness。
- two outer keys same expected revision：一个reserve/begin winner；loser在current revision变化后stale/conflict，不能另行purge。
- same outer key same fingerprint并发调用join同command；每个effect stage最多一次dispatch，response只fresh copy。
- dependent batch cursor、count、receipt digest随command advance一起原子持久；不能先effect后无dispatch fence，也不能先advance completed后effect。
- session begin/finish拥有各自accepted command ledger；outer ledger只记录它们的exact safe receipt digest/ref，不复制raw command record。

### 5.10 closed error surface target

| Code | retry | recovery | safe context |
|---|---|---|---|
| `SESSION_INVALID` | never | fix_input | none |
| `SESSION_FILTER_UNSUPPORTED`（待source接受） | never | install_extension | none |
| `SESSION_NOT_FOUND` | never | refresh_ref | safe Session ref only |
| `REVISION_CONFLICT` | after_refresh | refresh_ref | `currentRevision` only |
| `INVALID_TRANSITION` | never | refresh_ref | safe Session ref/state code only |
| `CURSOR_INVALID` | never | restart_query | none |
| `SESSION_PURGE_PREVIEW_STALE` | after_refresh | preview_again | safe Session ref only |
| `IDEMPOTENCY_CONFLICT` | never | choose_new_key | none |
| `PURGE_UNCERTAIN` | after_reconcile | reconcile | safe Session ref only |
| accepted Clock/Store/Host/Resource errors | source policy | source policy | bounded allowlist only |

错误factory必须来自accepted唯一source。error message/stack/context不得包含idempotency key、cursor、owner、query/filter、impact preimage、body、path、SQL、key、candidate refs或raw receipt。foreign与missing完全同形。

## 6. 行为与边界

### 6.1 normal / negative行为

- empty owner directory返回frozen `{items:[],snapshotDigest,nextCursor absent}`；Port write/Clock/effect0。
- get/list只返回active/archived/purging，purged隐藏；P0 metadata fixed absent/[]/false。
- stable pages覆盖同window且无duplicate/skip；wrong cursor binding显式失败。
- archive/restore revision单调并立即使new query看winner；old snapshot/cursor仍遵循其window。
- preview只在active/archived exact revision且complete impact上签发；它没有purge authority，expiry/drift确认失败。
- same-target archive、purging restore、invalid counts/digest、incomplete/truncated impact均fail closed。
-任何异常不部分返回items/preview/receipt，不catch后构造“safe default”0 counts。

### 6.2 race matrix

| Race | exact winner / loser | 不变量 |
|---|---|---|
| page1后create/archive/restore | old cursor继续old window或invalid | 不混generation、不重复row |
| two archive commands same revision | accepted Session CAS一个winner | no last-write-wins |
| archive vs restore same revision | 一个proposal commit | loser refresh，不按调用完成顺序覆盖 |
| preview vs newOperation/resource/reference | preview可返回old digest；确认重读发现drift | purge writes/effects0 |
| two preview calls | 各自one Clock/one window | query write0；digest按各expiry决定 |
| two outer purge keys | one begin winner | one dependent/key destruction chain |
| same outer key response loss/retry | completed replay或resume/inspect | no duplicate effect |
| dependent use open vs purge gate | source transaction一个winner | purge success无active reference |
| purge batch vs cancel | predispatch零call；dispatch后old/new inspect | 不声称cancel rollback committed effect |
| Session key destroy vs transport loss | active/destroyed/unknown | unknown reconcile，不重建/盲重放 |
| cleanup vs retry | same manifest/authority proof | key destroy calls0 |
| owner A/B same Session id/cursor/key | namespace隔离 | foreign与missing同形 |

### 6.3 cancel / timeout / response loss

| Boundary | durable/effect result | caller behavior |
|---|---|---|
| directory/preview input已abort | source/Clock0 | accepted cancel |
| Clock后、impact前cancel | impact0，write0 | cancel |
| pure preview投影后response loss | write0 | caller显式重新preview；可能新expiry/digest |
| outer command reserve前cancel/timeout | command/effect0 | cancel/timeout |
| reserve后、Session begin前loss | prepared durable | same key inspect/resume begin |
| Session begin commit后loss | Session purging + outer old/new | inspect Session command，advance；不second begin |
| dependent dispatch前loss | fence说明not-dispatched | explicit resume可dispatch一次 |
| dependent response loss | committed/unknown | inspect；unknown=`PURGE_UNCERTAIN` |
| manifest commit后loss | exact manifest ref durable | same key resumes finish，不重建manifest |
| Session key dispatch后loss | active/destroyed/unknown | accepted Session inspect；unknown reconcile |
| final receipt commit后loss | completed durable | same key返回identical receipt，replay=true |

deadline由facade/Host accepted Clock policy传入；本WO不使用wall timer强制打断critical section。transaction/effect dispatch后结果只能old/new/unknown；timeout不是rollback proof。

### 6.4 crash / restart recovery

restart不进行startup自动purge。caller用same outer idempotency key调用`inspectPurge`：absent→not-found；prepared/session-purging/dependents-purging/dependents-purged/session-purged→仅返回closed resumable next step；任何effect unknown→reconciliation-required；completed→receipt。

允许自动继续的只有已证明无外部副作用的pure/transaction步骤，或已通过source `inspect`证明not-dispatched/committed的step。不得因stage名字猜effect未发生。purging Session public get/list按accepted规则隐藏或safe显示purging，具体由CTR冻结；无论projection如何，都不能restore或新建同owner同Session id覆盖tombstone。

### 6.5 security / privacy / boundedness

- Runtime owner只由captured `RuntimeIdentity`派生；public API、cursor、Port input无owner字段。
- `safeTitle` P0 own property absent；tags空/favorite false；directory无prompt/message/result/event payload/content preview。
- entry只有safe exact Session ref、state/persistence/timestamps/three counts；counts/timestamps/digests严格验证和bounded。
- cursor当opaque secret-adjacent token处理：不log、不放error context/event、max2048 bytes；decoded body不进入JS production。
- purge preview/manifest/receipt只有counts/digests/safe Session or manifest ref；不列candidate refs。
- JS不接触Session/Resource key、nonce、ciphertext、Keychain、SQL/path、raw Host receipt、native handle或lease fence。
- output/read buffersfresh copy/freeze；caller或Port返回后mutation不改变已存truth或其他caller。
- source corruption不降级到空page/0 impact；foreign access不通过timing/context暴露owner candidate。

## 7. 验收

### 7.1 `FX-ITEM-04-009` P0-only closed schema

Plan修订后唯一path：

```text
packages/sdk/test/fixtures/item-04/session-directory-purge-v1.json
```

root own keys exact为：

```ts
interface SessionDirectoryPurgeFixtureV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-04-009";
  readonly sourceContractVersion: string;
  readonly constants: Readonly<{
    readonly previewTtlMs: 300000;
    readonly maxPageLimit: 100;
    readonly maxCursorBytes: 2048;
    readonly predecessorCaseCount: 291;
    readonly localCaseCount: 192;
    readonly totalCaseCount: 483;
    readonly mutationCount: 16;
  }>;
  readonly predecessorSuites: readonly Readonly<{
    readonly suiteId: "session-service" | "operation-service" | "resource-retention";
    readonly fixtureId: string;
    readonly schemaVersion: number;
    readonly caseCount: number;
    readonly sha256: `sha256:${string}`;
  }>[];
  readonly literals: Readonly<{
    readonly owners: readonly unknown[];
    readonly sessions: readonly unknown[];
    readonly operationFacts: readonly unknown[];
    readonly resourceImpacts: readonly unknown[];
    readonly clockReadings: readonly unknown[];
  }>;
  readonly directoryQueryCases: readonly unknown[];
  readonly cursorCases: readonly unknown[];
  readonly archiveRestoreCases: readonly unknown[];
  readonly purgePreviewCases: readonly unknown[];
  readonly purgeExecutionRecoveryCases: readonly unknown[];
  readonly descriptorSecurityCases: readonly unknown[];
}
```

`unknown[]`只用于本文简写，fixture loader必须为每个case category声明deny-unknown closed discriminated schema，禁止production使用`unknown`/generic JSON。每case exact keys：`caseId,category,input,portScript,initialState,expectedResult,expectedCalls,expectedPostState`；concurrency case另有`barriers,legalOutcomes`，descriptor case另有`descriptorShape,trapSchedule`。expected不得由production projector/preimage/cursor codec生成。

case counts固定：directoryQuery `40`、cursor `32`、archiveRestore `24`、purgePreview `32`、purgeExecutionRecovery `40`、descriptorSecurity `24`，合计`192`。predecessors固定Session service `59`、未来accepted Operation service `104`、ResultResource retention/purge `128`，合计`291`；任一source最终case count不同，先同步Plan/本WO/fixture constants再ready，不能测试时动态计数。

fixture不得出现P1 title值、非空tags、favorite true、tags/favorite filter case；这些只进入012-B的不同fixture。

### 7.2 acceptance matrix

| 类别 | 必测事实 |
|---|---|
| positive | empty/list/get、两sort/ties/multipage、active/archive/purging safe rows、archive/restore、preview、完整purge/replay（若scope accepted） |
| negative | every malformed descriptor/input/ref/count/digest/cursor、P1 filter unsupported、missing/foreign/purged、same target、incomplete/truncated impact |
| boundary | limit1/100、cursor1/2048 bytes、timestamp0/MAX_SAFE、count0/MAX_SAFE、revision1/MAX_REVISION、expiry前1ms/等于/后1ms |
| recovery | every outer stage crash、response loss、manifest committed、dependent unknown、Session key unknown、completed receipt replay |
| concurrency | page drift、archive/restore race、preview vs new facts、two purge keys、same-key joins、reference-open vs purge、owner isolation |
| security | getter/Proxy traps、caller/Port alias mutation、no body/key/path/owner/cursor/preimage in output/error/log、foreign/missing same shape |

### 7.3 independent oracle

tests必须独立实现：UTF-8 byte length、UTF-16 comparator、canonical decimal/NUL preimage、SHA-256、strict page order/coverage、snapshot/query/digest recomputation、stage graph、old-or-new state enumeration及call ledger。oracle不得import production `normalize*`、`encode*`、`hash*`、`project*`、cursor codec、command builder或private helper。

cursor fake用literal token/state table验证binding、continuation和restart invalidation；production token算法不进入expected。concurrency用deferred barrier精确控制Port/CAS/effect边界，不用sleep/time race。每case逐字比较result/error own descriptors、calls/args/order/count、poststate、command stages、manifest/receipt与deep-freeze/alias isolation。

16个mutation必须全部kill：

1. owner binding从query preimage移除；
2. query/sort从cursor binding移除；
3. keyset换成offset；
4. comparator换`localeCompare`；
5. created sort仍用activity tuple；
6. sequential Session/Operation reads产生torn row；
7. purged row泄露；
8. P0 silently ignores tags/favorite；
9. Operation bucket overlap/unknown state被丢弃；
10. lastActivity遗漏Event或Session timestamp；
11. preview digest遗漏Session revision/owner；
12. preview digest遗漏一个dependent impact/generation；
13. expiry判断使用`>`而非`>=`；
14. stale确认仍先reserve/begin purge；
15. response loss直接重放unknown dependent/key effect；
16. dependent未完成就finish Session或manifest泄漏raw refs。

### 7.4 validation commands

所有命令`cwd="."`、success exit exact `0`；timeout由runner强制，超时/信号/非零均失败且不得改写为pass。

Focused tests，timeout `240000ms`：

```json
["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-04/session-directory-core.test.ts","packages/sdk/test/item-04/session-purge-preview.test.ts"]
```

Predecessor tests，timeout `300000ms`：

```json
["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-04/session-service.test.ts","packages/sdk/test/item-04/operation-service.test.ts","packages/sdk/test/item-04/result-resource-gc-purge.test.ts"]
```

ES2024 strict TypeScript zero-drift，timeout `240000ms`：

```json
["corepack","pnpm","exec","tsc","--noEmit","--pretty","false","--strict","--target","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--lib","ES2024,DOM,DOM.Iterable","--types","node,vitest/globals","packages/sdk/src/session/application/session-directory.ts","packages/sdk/src/session/application/session-purge-preview.ts","packages/sdk/src/session/ports/session-directory-source.ts","packages/sdk/src/session/ports/session-purge-coordinator.ts","packages/sdk/test/item-04/session-directory-core.test.ts","packages/sdk/test/item-04/session-purge-preview.test.ts"]
```

Fixture closed counts，timeout `30000ms`：

```json
["node","-e","const fs=require('node:fs');const p='packages/sdk/test/fixtures/item-04/session-directory-purge-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));const ks=['schemaVersion','fixtureId','sourceContractVersion','constants','predecessorSuites','literals','directoryQueryCases','cursorCases','archiveRestoreCases','purgePreviewCases','purgeExecutionRecoveryCases','descriptorSecurityCases'];if(Object.keys(x).sort().join()!=ks.slice().sort().join())process.exit(2);const cs=[40,32,24,32,40,24];const as=['directoryQueryCases','cursorCases','archiveRestoreCases','purgePreviewCases','purgeExecutionRecoveryCases','descriptorSecurityCases'];if(x.schemaVersion!==1||x.fixtureId!=='FX-ITEM-04-009'||as.some((k,i)=>x[k].length!==cs[i])||x.constants.localCaseCount!==192||x.constants.predecessorCaseCount!==291||x.constants.totalCaseCount!==483||x.constants.mutationCount!==16)process.exit(3);"]
```

Source conformance，timeout `30000ms`：

```json
["node","-e","const fs=require('node:fs');const ps=['packages/sdk/src/session/application/session-directory.ts','packages/sdk/src/session/application/session-purge-preview.ts','packages/sdk/src/session/ports/session-directory-source.ts','packages/sdk/src/session/ports/session-purge-coordinator.ts'];const s=ps.map(p=>fs.readFileSync(p,'utf8')).join('\\n');const deny=[/AtomicStorePort/,/JournalStorePort/,/localeCompare\\s*\\(/,/Date\\.now\\s*\\(/,/set(?:Timeout|Interval)\\s*\\(/,/Record<string,\\s*unknown>/,/title\\s*:/,/favorite\\s*:\\s*true/,/tagsAny[^\\n]*filter/i,/process\\.env/,/console\\./,/absolutePath|databasePath|secret|plaintext/i];for(const r of deny)if(r.test(s)){console.error(r);process.exit(2)}"]
```

Public-surface/denylist diff，timeout `30000ms`：

```json
["node","-e","const cp=require('node:child_process');const allow=new Set(['packages/sdk/src/session/application/session-directory.ts','packages/sdk/src/session/application/session-purge-preview.ts','packages/sdk/src/session/ports/session-directory-source.ts','packages/sdk/src/session/ports/session-purge-coordinator.ts','packages/sdk/test/fixtures/item-04/session-directory-purge-v1.json','packages/sdk/test/item-04/session-directory-core.test.ts','packages/sdk/test/item-04/session-purge-preview.test.ts']);const out=cp.execFileSync('git',['diff','--name-only','--']).toString().trim().split(/\\n/).filter(Boolean);const bad=out.filter(p=>p.startsWith('packages/')&&!allow.has(p));if(bad.length){console.error(bad.join('\\n'));process.exit(2)}"]
```

Document TypeScript snippets syntax，timeout `60000ms`：

```json
["node","-e","const fs=require('node:fs'),ts=require('typescript');const p='docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md',s=fs.readFileSync(p,'utf8'),f=String.fromCharCode(96).repeat(3),re=new RegExp(f+'ts\\\\n([\\\\s\\\\S]*?)'+f,'g');for(const [i,m] of [...s.matchAll(re)].entries()){const r=ts.transpileModule(m[1],{compilerOptions:{target:ts.ScriptTarget.ES2024,module:ts.ModuleKind.NodeNext},reportDiagnostics:true});if((r.diagnostics||[]).length){console.error(i,r.diagnostics);process.exit(2)}}"]
```

本WO所有argv JSON parse，timeout `30000ms`：

```json
["node","-e","const fs=require('node:fs'),p='docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md',s=fs.readFileSync(p,'utf8'),f=String.fromCharCode(96).repeat(3),re=new RegExp(f+'json\\\\n([\\\\s\\\\S]*?)'+f,'g'),xs=[...s.matchAll(re)];if(xs.length!==9)process.exit(2);for(const m of xs){const v=JSON.parse(m[1]);if(!Array.isArray(v)||v.some(x=>typeof x!=='string'))process.exit(3)}"]
```

Whitespace，timeout `30000ms`：

```json
["git","diff","--check","--","docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md","docs/items/ITEM-04-session-operation-resource/README.md","packages/sdk/src/session/application/session-directory.ts","packages/sdk/src/session/application/session-purge-preview.ts","packages/sdk/src/session/ports/session-directory-source.ts","packages/sdk/src/session/ports/session-purge-coordinator.ts","packages/sdk/test/fixtures/item-04/session-directory-purge-v1.json","packages/sdk/test/item-04/session-directory-core.test.ts","packages/sdk/test/item-04/session-purge-preview.test.ts"]
```

Rust gate：`N/A`。本WO不修改Rust/Cargo；production native adapter由accepted ACT-011提供并在其WO运行direct locked Cargo gates。本WO不得用新Rust文件绕过Port。

## 7.5 direct verification判定

- 每条命令必须直接执行上述argv，不经package alias、shell glob、环境变量、动态test discovery或“相关tests”。
- focused 192 local rows、291 predecessor rows、16/16 mutations全部通过；skip/todo/only/retry-as-pass为失败。
- exact source/test/fixture文件参与strict TS；public/Host/native/predecessor files零diff。
- source conformance deny命中、fixture extra/missing/case-count drift、snippet diagnostic、argv parse失败或whitespace失败均阻止handoff。

### 7.6 唯一 write allowlist / denylist

仅在BLOCK-26由Plan接受后，execution唯一allowlist恰好为：

```text
packages/sdk/src/session/application/session-directory.ts
packages/sdk/src/session/application/session-purge-preview.ts
packages/sdk/src/session/ports/session-directory-source.ts
packages/sdk/src/session/ports/session-purge-coordinator.ts
packages/sdk/test/fixtures/item-04/session-directory-purge-v1.json
packages/sdk/test/item-04/session-directory-core.test.ts
packages/sdk/test/item-04/session-purge-preview.test.ts
```

明确deny：

- accepted `session.ts`、`session-service.ts`、`session-repository.ts`、`session-effects.ts`及其fixtures/tests；
- Operation/Event/ResultResource/retention/recovery source、fixtures/tests和ITEM-02 storage/Host/native source；
- `WO-ITEM-04-012-B.md`、其未来source/test/fixture；
- public facade/barrels、package exports、API report；
- `package.json`、workspace/package/Cargo manifests、lockfiles、Rust toolchain；
- requirements/architecture/ITEM-04 Plan/Contract/Behavior（这些必须由各自owner在本WO外先修订）；
- 任意额外结果目录、临时snapshot、generated dump或本机配置。

执行发现第8个产品/测试文件必要时立即停工，回Plan/Contract评审，不在diff中临时扩scope。

## 8. 失败与恢复

- directory与preview在任何失败、取消或timeout下业务write均为0；source partial page/impact不得转换为成功。
- archive/restore完全继承accepted Session command fact、CAS与`inspectRecovery`，本WO不增加补偿或第二recovery truth。
- outer purge若归A，response loss只按第6.3节读取durable command及各source `inspect`；`unknown`固定进入`reconciliation-required`，不自动destroy、retry、rollback或重建key。
- crash后允许继续的只有已证明未dispatch的step、pure/transaction step或已证明committed的receipt；其他一律等待显式reconcile。
- rollback边界固定：preview/stale确认前无write；Session进入purging后不可回active；key destroyed后只允许ciphertext cleanup，不能恢复可读。
- source/Contract/owner gap本身是开工阻断，不以candidate实现、Memory fake或测试默认值恢复。

## 9. 开工顺序

### 9.1 design-ready gate

- 32个blocker全部由唯一source owner关闭，Plan/Contract/Behavior同步且无第二owner；
- scope唯一裁决为preview-only或完整outer purge；若preview-only，相关API/receipt/recovery已移交单一后续owner；
- exact API/Port/error/cursor/preimage/TTL/counts/manifest/stage/file list已accepted；
- WO-003～009及ITEM-02/ACT-011所需source accepted，完整SHA与case counts回填；
- FX-009为A P0-only，B有不同唯一fixture；
- 本页经review后才可把`设计状态`改为`ready`。

### 9.2 execution-ready gate

- README所有direct predecessors为`done/accepted`，source SHA与本页一致；
- 7-file allowlist在Plan唯一登记且文件无其他owner并发修改；
- direct argv在当前toolchain可解析并指向真实files；
- 只有以上同时满足，才把`执行状态`改为`ready`。

### 9.3 implementation DoD

- exact 7 files且无denylist diff；
- directory、archive delegation、preview及source裁决的purge范围逐字符合本页；
- all inputs/outputs/Port descriptors closed、fresh/frozen、owner-bound；
- queries zero write，mutations CAS/FIFO/idempotent，unknown effect durable reconcile；
- 192 local + 291 predecessor rows、16/16 independent mutations及全部direct gates通过；
- 无P1 metadata/filter实现、无public/native/Store shortcut、无正文/secret/path泄露；
- code review确认唯一owner、call chain、error precedence和crash matrix。

### 9.4 handoff

ACT-014只接收两个accepted Application services/types并在public facade做窄re-export；不接收Port/ledger/cursor body。012-B只在A accepted后通过source owner批准的extension seam增加P1 metadata/filter，不能修改A的P0 fixture/source。ITEM-27/30只组合safe pages/receipts，不把Thread/Project/Journey/view state反向写入SDK domain。ACT-011只实现accepted Port的native adapter，不拥有Application policy。

当前handoff结论：`design=incomplete / execution=blocked`。实现者唯一正确动作是按第0.2节向唯一source owner关闭gap；不得先写candidate source、测试数据或第二ledger，再用实现反向定义Contract。
