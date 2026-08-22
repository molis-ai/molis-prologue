# WO-ITEM-03-012 技术任务书

> 本页已完成逐任务技术审计，但 source Contract 尚未形成 fixed point；候选 API、preimage、状态机和验收矩阵只用于上游收敛，不能反向授权开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-012` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |

## 0. Source audit 与阻塞结论

**不可开始开发整页。** 独立切片 [`WO-ITEM-03-012-A`](./WO-ITEM-03-012-A.md) 只编译 prepare 阶段 intent，Provider effect=0。独立切片 [`WO-ITEM-03-012-B`](./WO-ITEM-03-012-B.md) 只交付不调 Host 的 prepare Port。独立切片 [`WO-ITEM-03-012-C`](./WO-ITEM-03-012-C.md) 只收已冻结 P0 `routeKey`，不发明 origin / digest / Host。独立切片 [`WO-ITEM-03-012-D`](./WO-ITEM-03-012-D.md) 只收已冻 `method=POST` 与 P0 `authScheme`，不发明 origin / digest / Host。独立切片 [`WO-ITEM-03-012-E`](./WO-ITEM-03-012-E.md) 只收已冻唯一 public header `content-type: application/json`，不发明 origin / digest / Host。独立切片 [`WO-ITEM-03-012-F`](./WO-ITEM-03-012-F.md) 冻 Host-owned P0 origin/path 表，JS 只交不透明 `profileRef`。独立切片 [`WO-ITEM-03-012-H`](./WO-ITEM-03-012-H.md) 用两阶段 Port 替换一阶段 `dispatch()`，`execute` 不可达。独立切片 [`WO-ITEM-03-012-I`](./WO-ITEM-03-012-I.md) 已验收：JS `inspect` 只投影脚本化 native 事实。独立切片 [`WO-ITEM-03-012-J`](./WO-ITEM-03-012-J.md) 已验收：JS `cancel` 只投影脚本化 native 事实。独立切片 [`WO-ITEM-03-012-K`](./WO-ITEM-03-012-K.md) 已验收：只按 §4.3 已写死 tag 计算 `networkRequestDigest`。独立切片 [`WO-ITEM-03-012-L`](./WO-ITEM-03-012-L.md) 已验收：只按 §4.3 已写死 tag 计算 `guardDigest`。独立切片 [`WO-ITEM-03-012-M`](./WO-ITEM-03-012-M.md) 已验收：只按 §4.3 已写死 tag 计算 `dispatchFingerprint`。独立切片 [`WO-ITEM-03-012-N`](./WO-ITEM-03-012-N.md) 已验收：只按 §4.3 已写死 tag 计算 `preparationReceiptDigest`。独立切片 [`WO-ITEM-03-012-O`](./WO-ITEM-03-012-O.md) 已验收：012-K → 012-L → 012-N 一次收口三 digest。独立切片 [`WO-ITEM-03-012-P`](./WO-ITEM-03-012-P.md) 已验收：Host-private prepare 表 + private assert 半边（方案 A）：不注册 JS command，34/11 不变，`execute` 不可达，零 HTTP。独立切片 [`WO-ITEM-03-012-Q`](./WO-ITEM-03-012-Q.md) 已验收：Host-private revoke 把 prepared 行推成 revoked；inspect 仍两键可读 revoked；`assert_prepared` 遇 revoked = `MODEL_NETWORK_REVOKED`。独立切片 [`WO-ITEM-03-012-S`](./WO-ITEM-03-012-S.md) 已关闭 02-018 §4.3 JS command 产品接线半边：`createTauriModelNetworkHostPort` + 四 command 到达 P/Q 表；`execute` handler 任意输入 `MODEL_INPUT_INVALID`，零 HTTP。独立切片 [`WO-ITEM-03-012-T`](./WO-ITEM-03-012-T.md) 已关闭 012-04 crate + fail-closed client：execute 可 decode 后 `MODEL_NETWORK_SEND_CLOSED`，仍 0 request byte。独立切片 [`WO-ITEM-03-012-U`](./WO-ITEM-03-012-U.md) 已关闭 execute → durable `claimed`：七键 + `claim_dispatch` 后仍拒 send。独立切片 [`WO-ITEM-03-012-V`](./WO-ITEM-03-012-V.md) 已关闭 execute → consume+ambiguous：八键 + `promote_dispatch_ambiguous` 后仍拒 send。独立切片 [`WO-ITEM-03-012-W`](./WO-ITEM-03-012-W.md) 已关闭 IP hard-deny 分类半边：只判 octet 数组，0 DNS / 0 connect。live send 见本节 leftover。本 WO 的目标是唯一真实 Model Provider 网络执行边界，不是普通 HTTP helper。它必须把 accepted Credential use token、ITEM-12 Policy/Effect/sandbox enforcement、ITEM-04 Attempt dispatch fence、固定 Provider route 和原生 at-most-once dispatch truth 收敛为同一 Host 调用。HTTP crate / claimed / consume+ambiguous 已关。[`WO-ITEM-02-030`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-030.md) 已关 ITEM-02 开 channel 登记半边。当前不能让任一 runtime 在不冻本页 live send 产品的情况下完成 `dispatched.frames` 链。

| Blocker | 当前缺口 | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-03-012-01` | CTR-ITEM-03-004 只有一阶段 `ModelNetworkHostPort.dispatch(): AsyncIterable`；它既无零 Provider effect 的 prepare，也不能在 invoke pending/response loss 时区分 `known_not_dispatched | dispatched | unknown` | ITEM-03 Contract；ACT-012 producer，ACT-010 consumer | **Contract prepare 半边已由 `WO-ITEM-03-012-H` 关闭**。**JS inspect 投影半边已由 `WO-ITEM-03-012-I` 关闭**。**JS cancel 投影半边已由 `WO-ITEM-03-012-J` 关闭**：cancel 只消费脚本化 native 事实，永不重发。**Host-private cancel-prepared（revoke prepared 行）半边已由 `WO-ITEM-03-012-Q` 关闭**。**JS command 产品接线半边已由 `WO-ITEM-03-012-S` 关闭**：prepare/inspect/cancel 到达 P/Q 表；`execute` command 1:1 登记但任意输入 `MODEL_INPUT_INVALID`。**012-04 fail-closed 半边已由 `012-T` 关闭**：decode 后仍拒 send。真实三态 / after-dispatch Host cancel 仍依赖 Host ledger / 012-08。不得占用 `012-G` / `012-R`，不得把 012 整页标 ready |
| `BLOCK-03-012-02` | 直接前置 `WO-ITEM-12-005` 仍为 `incomplete / blocked`；CTR-ITEM-12-005 只给 generic lease/assert，未冻结 network target、DNS/IP、redirect、capability-loss、per-touch assert 与实际 executor 的组合 | ITEM-12 ACT-005/006；per-touch 归本页 `execute` | **IP 分类闭集半边已由 [`012-W`](./WO-ITEM-03-012-W.md) 关闭**。**in-memory planted resolver 半边已由 [`012-Y`](./WO-ITEM-03-012-Y.md) 关闭**。**13-004 Host file-write 已 `ready/done`**（same-command `assert_active` 后 SWAP）。12-005 leftover 否决 `005-E`：per-touch 不是 12 字母，lease+Policy+fence assert 在本页 native `execute` 内调已有 `assert_active`。12-005 整页 / OS 仍开，**不是**本页 send 开工门。`osAdapter="none"` 仍诚实。不解 live DNS（须 per-touch 在 DNS 前，且绑 `BLOCK-03-012-09`）。不得把 012 / 12-005 整页标 ready |
| `BLOCK-03-012-03` | ITEM-02 Host protocol固定16个业务 command，manifest/bridge/build.rs/default ACL均明确不含 network；`network-host.ts`不得 direct `invoke`，单独新增 `model_network.rs`不会被注册、不可达且不能证明ACL | ITEM-02 Host protocol/manifest/bridge/ACL owner | **登记半边已由 `WO-ITEM-02-018` 冻结**：`model.network@1` 与四 command/method/ACL/factory 字面量已钉死。**Host-private prepare 表半边已由 `WO-ITEM-03-012-P` 关闭**。**JS command 产品接线半边已由 [`012-S`](./WO-ITEM-03-012-S.md) 关闭**。012-S 当时拓扑 **42/13**。**13-004 file-write 后当前 accepted 为 44/14**。无第五 model-network command。无 accepted Channel/event/open。本页页首保持 `incomplete/blocked`。不得把 03-012 标 ready |
| `BLOCK-03-012-04` | 原文过期：02-008 已 `done`，三 crate workspace 已存在。剩余是 HTTP/TLS 直接依赖 + fail-closed client。Cargo/lock 长期 owner 仍是 ITEM-02 | ITEM-02 crate 登记 + ACT-012 窄 network service | **crate 登记半边已由 [`WO-ITEM-02-022`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-022.md) 关闭**。**fail-closed client / 0 request byte 半边已由 [`012-T`](./WO-ITEM-03-012-T.md) 关闭**。**012-08 claimed + consume+ambiguous 已由 012-U/V 关闭**。live DNS/TLS/HTTP write 仍开，但不得在 `BLOCK-03-012-09` 前冻成父页产品。不得把 012 整页标 ready |
| `BLOCK-03-012-05` | 三个 `routeKey` 没有 Host-owned exact route/auth profile。OpenAI/Anthropic固定origin/path/auth header未冻结；`openai-compatible` endpoint又明确归P1 ACT-022，无法从D-07自行推导一个P0 locator | ITEM-03 route Contract；P1 custom endpoint仍归ACT-022 | **Contract 半边已由 `WO-ITEM-03-012-F` 关闭**：P0 Host 表已冻；JS 只传 `routeKey` / opaque `profileRef`；compatible 保持 P0 unavailable（ACT-022）。**Host 查表半边已由 [`012-X`](./WO-ITEM-03-012-X.md) 关闭**。**in-memory planted resolver 半边已由 [`012-Y`](./WO-ITEM-03-012-Y.md) 关闭**。live DNS / execute 发网仍开。不得把 012 整页标 ready |
| `BLOCK-03-012-06` | accepted `SecureContentHostPort.authorizeUse` token只绑定`purpose + requestDigest`；现有source未冻结requestDigest是否包含runtime/attempt/provider/route/body，也未给native consumer exact provider/auth binding与single-use consume顺序 | ITEM-02 SecureContent + ITEM-03 Credential binding | **networkRequestDigest 公式半边已由 `WO-ITEM-03-012-K` 关闭**。**guardDigest 公式半边已由 `WO-ITEM-03-012-L` 关闭**。**preparationReceiptDigest 公式半边已由 `WO-ITEM-03-012-N` 关闭**。**prepare 三 digest 收口半边已由 `WO-ITEM-03-012-O` 关闭**：012-K → 012-L → 012-N。`targetFingerprint` 只原样绑定。Host 原子比较 / single-use consume 仍开；不得把 012 整页标 ready |
| `BLOCK-03-012-07` | ITEM-04 dispatch fence ref/revision/inspect source与WO03-010 consumer Port均未accepted；Host不能验证fence属于同一Attempt，也不能让Application对响应丢失做唯一终态裁决 | ITEM-04 Attempt/Operation owner；ITEM-03只消费 ITEM-10 `DispatchFenceState` | **dispatchFingerprint 公式半边已由 `WO-ITEM-03-012-M` 关闭**。**Host 复验不是本页开工门**：13-004 姿势，same-command 调已验收 `DispatchFenceState.assert_active`；缺/不匹配 fail-closed。04-011 仍 `incomplete/blocked`，不得等、不得发明 Attempt 表。loser=0 仍归 ITEM-04。本页不 ready 是因为 `BLOCK-03-012-09`，不是因为 04-011 |
| `BLOCK-03-012-08` | 无native **durable** dispatch ledger、execute CAS、inspect/cancel与stream replay边界；进程/IPC崩溃后无法证明是否开始发送。012-P/Q 只是 process-private `prepared\|revoked` 表，**不是** 08 ledger | ITEM-03 ACT-012，durable primitive消费ITEM-02；token consume 归 ITEM-02 SecureContent；lease 归 12-005 产品 | **2026-08-19 主 Session 选定方案 1**：§4.4/§6.2 正式插入 durable `claimed`（先 CAS、不 consume、0 request byte）。**execute → durable `claimed` 半边已由 [`012-U`](./WO-ITEM-03-012-U.md) 关闭**。**execute → consume+ambiguous 半边已由 [`012-V`](./WO-ITEM-03-012-V.md) 关闭**。live write / after-dispatch cancel 仍开。否决方案 2/3。不得占用 `012-R`。不得把 P/Q 写成 `claimed` / `dispatching_ambiguous` |
| `BLOCK-03-012-09` | AbortSignal不能过Tauri wire；未冻结stream channel sequence、backpressure、timeout clock、response header/body limits、late frame/cancel precedence | ITEM-02 open/channel wire owner；ITEM-03 只消费四 command；Clock 源归 ITEM-02 | **ITEM-02 开 channel 登记半边已由 [`WO-ITEM-02-030`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-030.md) 关闭**：execute invoke 三键 `schemaVersion`/`payload`/`frames`；`frames`=Tauri 2.11 `Channel`；无第五 command。AbortSignal 不进 wire。**仍开的是本页** sequence / 64KiB / late-frame / live send 产品。不得把 012 整页标 ready |
| `BLOCK-03-012-10` | `ModelDomainError`没有closed native transport/route/contract-violation映射；ITEM-12与Host safe error也未定义本consumer如何投影 | ITEM-03 error policy，消费ITEM-02/12 stable code | 接受第5节映射；raw Rust/HTTP/DNS/TLS/error body不跨IPC；unknown/shape contradiction只能`RECONCILIATION_REQUIRED`。本轮不冻；绑 `BLOCK-03-012-09` |
| `BLOCK-03-012-11` | ACT-012复用FX-006 ModelCall race fixture，但没有独立Host network oracle；Plan四文件allowlist也未包含本页要求的FX-022 | ITEM-03 Plan/ACT-019 拥有 `FX-ITEM-03-022` | **`FX-ITEM-03-022` 不是本页 reserved。** Plan ACT-019 指向 `model-public-p0-v1.json`。§7.1 61-case 候选未冻。字母切片占用禁令仍有效。本轮无新 FX。不得把 022 写成 network-host oracle |
| `BLOCK-03-012-12` | Item Plan的Rust命令使用package名`prologue-host-tauri`，而ITEM-02冻结真实Cargo package为`tauri-plugin-prologue-host`；focused argv会零漂移失败 | ITEM-03 Plan validation row | Plan新增ACT-012 focused validation IDs并使用第7.3节exact argv；accepted Cargo package/source存在后再解锁 |

**2026-08-18 leftover：不能再冻 `012-R`（ledger 占用语义已否决；不得占用该字母）。** 012-Q 已关 cancel-prepared Host-private 半边。对 08 的 Host-private 表半边逐项否决仍生效：进程内 CAS 写成 `dispatching_ambiguous`、durable persist CAS、不改 status 的 mutex claim、after-dispatch Host cancel 均不是可独立观察的半边。012-R 否决的是 ledger 表，不是 JS command 接线。

**2026-08-19 leftover：012-03 JS command 产品接线半边已由 [`012-S`](./WO-ITEM-03-012-S.md) 关闭。** 与 005-D 同一裁决：01～04 登记半边已关；lease 产品半边已由 005-D 关「不可达」。012-S accepted 当时拓扑为 **42/13**。**13-004 后当前 accepted 为 44/14。** `execute` command 已 1:1 登记；后继 T/U/V 已收窄到八键 + consume+ambiguous，仍 `SEND_CLOSED`。不得再切 Host-private 表。不得占用 `012-G` / `012-R` / `010-H` / `004-AO` / `FX-ITEM-03-022` / `035` / `036`。

**2026-08-19 leftover：012-04 crate + fail-closed client 半边已由 [`012-T`](./WO-ITEM-03-012-T.md) 关闭（`ready/done`）。** Cargo 字面由 [`02-022`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-022.md) 委托并写入。execute 已从「任意输入恒拒」收窄为「六键 decode + `assert_prepared` 后 `MODEL_NETWORK_SEND_CLOSED`」；invoke 可达 handler；mint/行不变；0 request byte。不得 live send。不得写 P/Q 为 `dispatching_ambiguous` / `streaming` / `ended`。不得占用 `012-G` / `012-R` / `012-S` / `FX-ITEM-03-022` / `035` / `036` / `037`。

**2026-08-19 leftover：主 Session 选定方案 1，正式修订 §4.4 / §6.2。** 在 `prepared` 与 `dispatching_ambiguous` 之间插入 durable **`claimed`**：只占 executor 席，**不 consume token**，**0 request byte**。`claimed` 不是 ambiguous；crash / reopen 仍是 `claimed` / `known_not_dispatched`，token 仍活。`dispatching_ambiguous` 定义不变：必须与 consume 同事务，且必须在任何 request byte 之前。

否决方案 2：consume + 写 `dispatching_ambiguous` 却仍 `SEND_CLOSED` 会烧掉 single-use token，并把已证 0 byte 的 attempt 标 unknown，后继无法在同一 prepare 上发网。否决方案 3：live DNS/TLS/write 仍绑 `BLOCK-03-012-02` / 12-005 per-touch，不能和 ledger 绑成一刀。

012-R Host-private 否决仍生效。P/Q 只许 `prepared|revoked`，不得写成 `claimed` / `dispatching_ambiguous`。generic `atomic_commit_v1` 不得写 executor 行。

| 缺口 | 唯一 owner | 现状 / 解锁 |
|---|---|---|
| SecureContent token consume 产品 | ITEM-02 SecureContent | [`WO-ITEM-02-023`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-023.md) 已 `done/accepted` |
| §4.4 非 ambiguous 的先-CAS 中间态 | 本页 Contract | **本轮已修订**。见 §4.4 / §6.2 |
| reserved kind + durable `claimed` 表 | ITEM-02 storage | [`WO-ITEM-02-024`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-024.md) 已 `done/accepted` |
| execute 接线到 `claimed` 后仍拒 send | [`012-U`](./WO-ITEM-03-012-U.md) | **已关闭** `ready/done` |
| consume + `dispatching_ambiguous` 同事务 | ITEM-02 storage | [`WO-ITEM-02-025`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-025.md) 已 `done/accepted` |
| execute 接线到 consume+ambiguous | [`012-V`](./WO-ITEM-03-012-V.md) | **已关闭** `ready/done` |

**2026-08-19 leftover：012-V 已关闭 execute → consume+ambiguous。** [`WO-ITEM-03-012-V.md`](./WO-ITEM-03-012-V.md) `ready/done`。八键 + matching token 后仍 `SEND_CLOSED`，inspect=`dispatching_ambiguous`，token `consumed=1`。不得 live send。不得写 `streaming`。不得把本页标 ready。不得占用 `012-G` / `012-R` / `012-S` / `012-T` / `012-U` / `FX-ITEM-03-022` / `035`～`039`。

**2026-08-19 leftover：012-W 已关闭 IP hard-deny 分类半边。** [`WO-ITEM-03-012-W.md`](./WO-ITEM-03-012-W.md) `ready/done`。只判 octet 数组；十个 deny class + mapped + Public + 非法长度已 focused 证明。不查 DNS、不发网。不得占用 `012-G` / `012-R` / `012-S`～`V` / `FX-ITEM-03-022` / `035`～`040`。live write / fake resolver / per-touch / after-dispatch cancel 仍开。不得把本页标 ready。

**2026-08-19 leftover：012-X 已关闭 Host 查表半边。** [`WO-ITEM-03-012-X.md`](./WO-ITEM-03-012-X.md) `ready/done`。012-F 字面进 Host `lookup_route_profile`。两行 P0 + compatible 拒绝。不查 DNS、不发网。不得占用 `012-G` / `012-R` / `012-S`～`W` / `FX-ITEM-03-022` / `035`～`041`。fake resolver / per-touch / live write / after-dispatch cancel 仍开。不得把本页标 ready。

**2026-08-19 leftover：012-Y 已关闭 planted resolver 半边。** [`WO-ITEM-03-012-Y.md`](./WO-ITEM-03-012-Y.md) `ready/done`。012-X origin host + 012-W 分类；empty/denied/mixed fail-closed。不查 live DNS、不发网。不得占用 `012-G` / `012-R` / `012-S`～`X` / `FX-ITEM-03-022` / `035`～`042`。12-005 per-touch / live write / after-dispatch cancel 仍开。不得把本页标 ready。

M2 主链路在 012-Y 之后：13-004 file-write 已关；剩余是本页 live send。**不得**先把 execute 接到 planted resolver：§5.2.4 要求 per-touch 在 DNS 之前。12-005 leftover 已否决再切零 touch 字母页。**本页仍 `incomplete/blocked`，不得标 ready。** 不得把 012 / 010 / 008 / 04-011 / 12-005 / 10-003 整页标 ready。

### 0.5 2026-08-19 leftover 核对（历史；不冻）

对照当时 012-Y accepted + 12-005 leftover 否决 005-E：该 leftover **没有**可独立观察、能关 live write / per-touch / after-dispatch cancel、且不解 send 的半边。**不新建 `012-Z` / 不占用 `012-G` / `012-R`。** 不解 blocker，不把页首改为 ready。不得 live send。当时不得改 42/13。不得发明第五 model-network command。当前拓扑见 §0.6。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| execute → planted resolver（012-Y 后再进一步） | **禁止** | §5.2.4：per-touch 在 DNS 之前。12-005 leftover 否决零 touch 字母页。先接线会倒逼 12-005 ready |
| live DNS / TLS / HTTP write | **不能冻** | 仍绑 `BLOCK-03-012-02` / 12-005 per-touch。012-T 只关 fail-closed；012-Y 0 live DNS |
| after-dispatch Host cancel | **不能冻** | 08 leftover 已否决：无 live send 时 after-dispatch cancel 不是可独立观察半边。012-Q 只关 cancel-prepared |
| 再切 Host-private 表 / ledger 占用 `012-R` | **否决** | 表半边已抽完。P/Q 只许 `prepared\|revoked` |
| JS Domain 孪生 012-W 分类 | **微 WO，不新建** | Host-only 分类；006 把 IP 表归 Host |
| 010-L / 008 航海词再包 `SEND_CLOSED` | **否决** | 010 leftover 禁止 `010-L`；008 leftover 否决航海词 |

本 leftover 没有产品 allowlist、没有新 CTR/FX。占用禁止：`FX-ITEM-03-022` / `035`～`042`。页首保持 `incomplete/blocked`。

### 0.6 2026-08-23 leftover：父页 live send 仍不得 ready（无 `012-Z`）

对照 012-S～Y accepted、13-004 Host file-write `ready/done`、10-002 `done/accepted`、12-005 leftover 否决 `005-E`：本轮尝试把剩余 live send 收进父页，作为 same-command `execute` 产品。**不新建 `012-Z` / 不占用 `012-G` / `012-R`。** 不得 live send。不得发明第五 model-network command。不得把 12-005 / 10-003 / 04-011 / 05-008 标 ready。`osAdapter="none"` 仍诚实。不得发明 `prologue-sandbox` / `sandbox-exec`。

**过期事实（关不了 send，只纠正引用）：**

- 「13-004 write waiting」→ **已关**。[`WO-ITEM-13-004`](../../ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004.md) `ready/done`：same-command `assert_active` 后 SWAP；Grant / secret-scan / checkpoint 无表则 fail-closed、write=0。accepted 拓扑现为 **44/14**。012-S～Y 当时写的 **42/13** 是切片当时数字。
- 「12+13 写闸未关前不得开放 send」→ 写闸已关。下一产品是本页 send。per-touch **不是** 12 字母；lease+Policy+fence assert 归本页 `execute` 调已有 `SandboxLeaseState.assert_active` / `PolicyReceiptState.assert_active`（capability `{kind:"network",operation:"connect"}` 已在 ITEM-12 Domain）/ `DispatchFenceState.assert_active`。不得等 12-005 整页 ready。
- [`WO-ITEM-10-002`](../../ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-002.md) 现 `done/accepted`。

**为何仍不得 `ready/ready`：** 剩余 live send（`assert_active` → DNS → 012-W classify → TLS/HTTP write → stream/cancel/error map）**不能**在不猜 ITEM-02 stream-channel topology 的情况下冻成父页产品。012-H Port 的 `dispatched.frames: AsyncIterable<ProviderWireFrame>` 与 §4.4 / §4.5.7 要求 sequence、1..65536 字节 frame、严格 backpressure、late-frame 拒绝。02-018 只冻四 command；ITEM-02 无 accepted Channel / event / open wire。把整段 HTTP 缓冲进一次 invoke 会破坏 backpressure 与 idle-vs-frame。禁止第五 command。因此页首保持 `incomplete/blocked`。

| 剩余 blocker | 唯一 owner | 现状 | 本页动作 |
|---|---|---|---|
| ITEM-02 open/channel wire（`BLOCK-03-012-09`） | ITEM-02 Host protocol | **登记半边已关**（02-030）。execute `frames` Channel 已冻 | **本页**仍须冻 send 产品。父页不 ready |
| after-dispatch Host cancel | 本页；依赖 live engine + channel | **开。** 012-Q 只 revoke prepared。无 stream 则 cancel-vs-terminal 不可独立观察 | 不得再切字母半边 |
| AbortSignal-over-Tauri | 本页 JS 翻译 | **非外国缺口。** `signal` 不序列化、不进 preimage；已 abort 则不发 execute；只译一次 `model_network_cancel_v1`。中流 abort 投递仍绑 channel | 不得发明 AbortSignal 过 Tauri |
| ITEM-04 fence Host revalidate | 消费 ITEM-10 `DispatchFenceState.assert_active` | **非开工门。** 13-004 姿势：缺/不匹配 fail-closed。04-011 仍 blocked | 不得等 04-011；不得发明 Attempt 表 |
| 12-005 OS / 整页 ready | ITEM-12 | **非本页 send 开工门。** per-touch 在 `execute` 内调已有 `assert_active`。`osAdapter="none"` | 不得标 12-005 ready |
| `FX-ITEM-03-022` | Plan ACT-019 | **不是本页 reserved。** 指向 `model-public-p0-v1.json`。§7.1 候选未冻 | **不得占用 022。** 本轮无新 CTR/FX |

仍禁止：接线 execute → planted resolver 而不先 `assert_active`；把 012-V 八键当最终 execute DTO；写 P/Q 为 `streaming` / `ended`。本 leftover 没有产品 allowlist。

设计解锁：`BLOCK-03-012-09` 的 ITEM-02 开 channel 登记已由 02-030 关闭。本页仍须把 remaining send（assert_active → DNS → 012-W → TLS/HTTP → Channel frames）收成父页产品。仅 Contract 草稿只会把本页改为 `ready / blocked`。当前不得 `ready / ready`。

## 1. 功能与目标

### 1.1 为什么做

Provider adapter只把canonical Model request确定性编码为无secret的`ProviderWireRequest`，Application只拥有Operation/Attempt编排。真正的endpoint选择、credential解封/注入、DNS/connect/TLS、Policy enforcement和request发送必须留在Host，否则WebView中的JS一旦拿到raw key、任意URL/header或可绕过sandbox的HTTP client，就破坏Prologue最核心的安全边界。

用户可观察结果只有：

- 合法、已授权且已写durable Attempt fence的Model Call至多产生一次Provider request，并按严格sequence得到`ProviderWireFrame`；
- credential/policy/route/fence任一不匹配时Provider request count精确为0；
- 发生IPC response loss、Host crash或无法证明socket send结果时，Operation进入`reconciliation_required`，不会自动产生第二个可能计费的请求；
- public result/error/log中永远没有endpoint、Authorization、API key、cookie、raw response、DNS address或opaque authority token。

### 1.2 唯一 owner 与非目标

| 层 / 模块 | 本 WO拥有 | 本 WO不拥有 |
|---|---|---|
| `packages/sdk/src/model/ports/network-host.ts` | ACT-010消费的internal two-stage Port、closed validator、safe error projection、preimage helper；accepted typed Host bridge的窄adapter | public facade、generic invoke、Policy evaluator、Credential CRUD、Operation terminal owner |
| `crates/prologue-host-tauri/src/model_network.rs` | exact route/profile lookup、native preparation/dispatch state、Credential token consume、Policy assert调用、DNS/TLS/HTTP stream、bounded safe wire | Host manifest/ACL/bridge registration、SecureContent storage owner、Policy rule owner、generic HTTP/proxy/client export |
| 两个focused tests + FX-022 | independent oracle、native fake resolver/socket/channel/clock schedule、TS codec/Port parity | 外网、真实key、live smoke、App UI、migration或aggregate release gate |

明确不做：retry/failover、custom/local endpoint、proxy、redirect follow、websocket、multipart/upload、raw provider SDK client、JS fetch/undici/http/net/DNS、public network API、diagnostic、Provider parser、Operation/Event/Resource persistence、真实smoke。P1 ACT-022仍是custom/loopback endpoint唯一owner。

## 2. 必要背景与系统边界

### 2.1 目标调用链

```text
App
→ ModelFacade.call(...)                              # ITEM-03 ACT-010
→ ITEM-04 prepare Operation/Attempt                  # idempotency/new|join|replay
→ exact Model resolution + adapter.prepare(request) # ACT-008/001～004
→ ModelCallDispatchPort.prepare(...)                 # zero Provider effect
   → Credential authorizeUse(networkRequestDigest)  # ITEM-03/02 accepted boundary
   → Policy evaluate + sandbox lease                # ITEM-12/10 accepted boundary
   → Host model-network prepare                      # validates opaque facts only
← immutable ModelDispatchPreparationV1
→ ITEM-04 beginAttempt(...guardDigest...)            # durable dispatch fence/CAS
→ ModelCallDispatchPort.execute(fence, preparation) # external-effect start
   → Tauri generated ACL + command-specific bridge
   → native Host ledger CAS
   → consume credential token + assert policy/effect/fence/target
   → fixed route → DNS hard deny → TLS → HTTP POST
   → sequenced bounded ProviderWireFrame channel
← known_not_dispatched | dispatched(stream) | unknown
→ accepted provider adapter.consume/finalize
→ ITEM-04 Event/ResultResource/terminal CAS
```

任何`fetch(route)`, `invoke(name,payload)`, JS secret injection、App自建Tauri command、绕过ITEM-12的Rust HTTP call、或第二Operation/dispatch ledger都属于Contract violation。

### 2.2 控制事实与数据事实

| 类型 | 可以跨边界 | 永不跨到public/error/log |
|---|---|---|
| 控制 | exact refs/revisions、route key/profile opaque ref、digest、expiry、closed status、sequence、safe causeRef | owner raw value、policy rule body、Host capability internals |
| request正文 | copied `Uint8Array`只经internal typed bridge进入Host；bodyDigest在每seam复算 | prompt/body bytes、bodyDigest进入public receipt |
| secret | opaque single-use `credentialUseTokenRef`只进入Host command | plaintext key、Authorization/x-api-key/cookie、token body/length/fingerprint |
| response正文 | body frame bytes只到accepted adapter/ResultResource path | raw body/header/DNS/TLS cause进入public error、audit或fixture |

## 3. 架构位置与调用链

| Source | 本 WO必须消费的accepted事实 |
|---|---|
| `WO-ITEM-02-008` + additive Host amendment | real Tauri HostState、typed bridge、closed protocol/ACL、Clock、SecureContent token consumer、storage primitive；不得自建plugin/DB |
| `WO-ITEM-03-006` | exact Credential Host adapter和opaque authorize receipt；无secret read |
| `WO-ITEM-03-008` | exact Model/Provider/Credential resolution-use receipt和dispatch guard |
| `WO-ITEM-03-010` | two-stage dispatch consumer、Attempt fence、three outcomes、timeout/cancel/terminal owner |
| `WO-ITEM-12-005/006` | enforcement lease/assert、network target/hard-deny/capability-loss与Host error truth |
| ITEM-04 accepted producer | revision-bearing Attempt/fence/inspect/unknown transition |

Predecessor文档写出候选不等于source accepted。执行前必须用roadmap与实际source逐项核对；任一不存在即保持blocked。

## 4. 技术逻辑

以下 Contract target、preimage、native ledger 与安全闭集共同定义候选技术逻辑；它们必须先上收到对应唯一 owner，当前不能当作实现者可自行签署的 source。

### 4.1 Consumer-facing internal Port

```ts
export interface ModelCallDispatchPort {
  prepare(input: Readonly<{
    schemaVersion: 1;
    runtimeInstanceRef: ExactRef<"runtime-instance">;
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    resolution: ModelResolutionUseReceiptV1;
    request: ProviderWireRequest;
    requestBodyDigest: `sha256:${string}`;
    connectTimeoutMs: number;
    idleTimeoutMs: number;
    totalTimeoutMs: number;
  }>): Promise<Readonly<ModelDispatchPreparationV1>>;

  execute(input: Readonly<{
    schemaVersion: 1;
    attemptRef: ExactRef<"attempt">;
    dispatchFenceRef: ExactRef<"dispatch-fence">;
    dispatchFingerprint: `sha256:${string}`;
    preparation: ModelDispatchPreparationV1;
    request: ProviderWireRequest;
    signal?: AbortSignal;
  }>): Promise<Readonly<ModelDispatchOpenResultV1>>;

  inspect(input: Readonly<{
    schemaVersion: 1;
    attemptRef: ExactRef<"attempt">;
    dispatchFingerprint: `sha256:${string}`;
  }>): Promise<Readonly<ModelDispatchInspectionV1>>;

  cancel(input: Readonly<{
    schemaVersion: 1;
    attemptRef: ExactRef<"attempt">;
    dispatchFingerprint: `sha256:${string}`;
    reason: "caller" | "connect_timeout" | "idle_timeout" | "total_timeout";
  }>): Promise<Readonly<ModelDispatchCancelReceiptV1>>;
}

export interface ModelDispatchPreparationV1 {
  readonly schemaVersion: 1;
  readonly runtimeInstanceRef: ExactRef<"runtime-instance">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly routeProfileRef: ExactRef<"model-network-route-profile">;
  readonly credentialUseTokenRef: string;
  readonly credentialAuthorizationReceiptDigest: `sha256:${string}`;
  readonly enforcementLeaseRef: ExactRef<"sandbox-lease">;
  readonly policyReceiptRef: ExactRef<"policy-receipt">;
  readonly effectRef: ExactRef<"effect">;
  readonly targetFingerprint: `sha256:${string}`;
  readonly hostCapabilityDigest: `sha256:${string}`;
  readonly requestBodyDigest: `sha256:${string}`;
  readonly networkRequestDigest: `sha256:${string}`;
  readonly expiresAtMs: number;
  readonly guardDigest: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

export type ModelDispatchOpenResultV1 =
  | Readonly<{
      schemaVersion: 1;
      outcome: "known_not_dispatched";
      failure: ProviderFailure & Readonly<{ dispatchKnown: false }>;
      receiptDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      outcome: "dispatched";
      dispatchReceiptRef: ExactRef<"model-network-dispatch">;
      dispatchReceiptDigest: `sha256:${string}`;
      frames: AsyncIterable<ProviderWireFrame>;
    }>
  | Readonly<{
      schemaVersion: 1;
      outcome: "unknown";
      reasonCode: "HOST_RESPONSE_LOST" | "HOST_RESTARTED" | "DISPATCH_STATE_AMBIGUOUS" | "STREAM_STATE_LOST" | "HOST_CONTRACT_VIOLATION";
      causeRef?: string;
      receiptDigest?: `sha256:${string}`;
    }>;

export type ModelDispatchInspectionV1 = Readonly<
  | { schemaVersion: 1; status: "known_not_dispatched"; receiptDigest: `sha256:${string}` }
  | { schemaVersion: 1; status: "active"; dispatchReceiptRef: ExactRef<"model-network-dispatch">; receiptDigest: `sha256:${string}` }
  | { schemaVersion: 1; status: "dispatched_terminal"; dispatchReceiptRef: ExactRef<"model-network-dispatch">; terminal: "ended" | "failed" | "cancelled"; receiptDigest: `sha256:${string}` }
  | { schemaVersion: 1; status: "unknown"; reasonCode: string; receiptDigest?: `sha256:${string}` }
>;

export interface ModelDispatchCancelReceiptV1 {
  readonly schemaVersion: 1;
  readonly outcome: "cancelled_before_dispatch" | "cancel_requested_after_dispatch" | "already_terminal" | "unknown";
  readonly dispatchKnown: boolean;
  readonly receiptDigest: `sha256:${string}`;
}
```

Closed-object rules与ACT-001一致：plain object/ordinary array、exact own enumerable data keys、无extra/symbol/inherited/accessor/proxy/coercion；所有普通对象重建递归freeze；每次seam copy `Uint8Array`并复算digest。`signal`只在JS adapter内注册一次listener，不序列化，不进入preimage；已经aborted时`execute`不得发open command。

`prepare`允许Credential/Policy/Host authorization副作用，但Provider/DNS/connect/send count必须为0。`execute` invocation是外部副作用起点。Promise pending时失联不能由JS推断为not dispatched；只允许`inspect`消费native truth，inspect本身永不重发。

### 4.2 Route/auth profile闭集

`WO-ITEM-03-012-F` 已冻 Host-owned P0 查表。JS 只交出 `routeKey` 与不透明 `profileRef`，不得返回 origin / path / URL / authorization。

JS-visible `profileRef`：

```ts
type ModelDispatchRouteProfileRefV1 = Readonly<{
  kind: "model-network-route-profile";
  id: "mnrp:openai.chat-completions.v1" | "mnrp:anthropic.messages.v1";
  revision: 1;
}>;
```

Host-owned lookup（永不进入 JS 输出；Host 按 `routeKey` 或 `profileRef.id` 查一行）：

| routeKey | origin | path | method | authScheme | Host 另写 |
|---|---|---|---|---|---|
| `openai.chat-completions.v1` | `https://api.openai.com` | `/v1/chat/completions` | `POST` | `bearer` | `Authorization` 由 Host 用 token 装配 |
| `anthropic.messages.v1` | `https://api.anthropic.com` | `/v1/messages` | `POST` | `x-api-key` | `x-api-key` 由 Host 用 token 装配；`anthropic-version=2023-06-01` |

`redirectPolicy` 恒 `deny`。`openai-compatible.chat-completions.v1` 在 P0 为 unavailable，locator 归 ACT-022。unknown / duplicate / revision drift / tuple mismatch 在 token consume 和 DNS 前拒绝。P0 不得自动 redirect；若以后允许 redirect，每一个 effective target 都必须取得新的 Policy/Effect/Host assert，不能复用原 target receipt。`targetFingerprint` / `profileDigest` / `networkRequestDigest` 仍归 012-06 / Host execute，本切片不发明。

### 4.3 Exact preimage

所有`FRAME(x)`为`u32be(byteLength(UTF8(x))) || UTF8(x)`；ref使用其accepted canonical JSON bytes，headers使用adapter既有顺序且每项是canonical JSON。任何字段、domain separator、编码或顺序变化均需Contract/security review。

```text
networkRequestDigest = SHA256(
  UTF8("prologue-model-network-request-v1\0")
  || FRAME(runtimeInstanceRef) || FRAME(operationRef) || FRAME(attemptRef)
  || FRAME(resolutionUseReceiptDigest)
  || FRAME(adapterRef) || FRAME(routeProfileRef) || FRAME(routeKey)
  || FRAME("POST") || FRAME(canonicalPublicHeaders)
  || FRAME(requestBodyDigest)
  || FRAME(connectTimeoutMs) || FRAME(idleTimeoutMs) || FRAME(totalTimeoutMs)
)

guardDigest = SHA256(
  UTF8("prologue-model-network-guard-v1\0")
  || FRAME(networkRequestDigest)
  || FRAME(credentialUseTokenRef)
  || FRAME(credentialAuthorizationReceiptDigest)
  || FRAME(enforcementLeaseRef) || FRAME(policyReceiptRef) || FRAME(effectRef)
  || FRAME(targetFingerprint) || FRAME(hostCapabilityDigest)
  || FRAME(expiresAtMs)
)

preparationReceiptDigest = SHA256(
  UTF8("prologue-model-network-preparation-receipt-v1\0")
  || FRAME(canonicalJson(all preparation fields except receiptDigest))
)

dispatchFingerprint = SHA256(
  UTF8("prologue-model-network-dispatch-v1\0")
  || FRAME(attemptRef) || FRAME(dispatchFenceRef)
  || FRAME(networkRequestDigest) || FRAME(guardDigest)
)
```

Credential authorize、Policy target/effect、ITEM-04 fence和native execute必须使用同一个`networkRequestDigest`。`request.bodyDigest`、caller的`requestBodyDigest`与Host重算值三者必须相同；任一不同为零network的input/guard failure，不能重写digest适配。

### 4.4 Native command/wire与ledger target

`WO-ITEM-02-018` 已把下列 capability / command 从 candidate 冻成字面量。产品接线、HTTP/TLS、三态仍不得由 ACT-012 临时发明：

| capability | exact command intent | Provider effect |
|---|---|---:|
| `model.network@1` | `model_network_prepare_v1`：closed decode、token/lease/profile存在性与digest预检，返回opaque preparation | 0 |
| `model.network@1` | `model_network_execute_v1`：fence复验、native CAS、token consume、assert、open bounded channel | 0或1 |
| `model.network@1` | `model_network_inspect_v1`：读取同attempt/fingerprint native truth | 0 |
| `model.network@1` | `model_network_cancel_v1`：按dispatch ref中止active engine | 0新dispatch |

Wire仍使用ITEM-02 `{schemaVersion:1,payload}` / `{schemaVersion:1,status:"ok",value}` / typed error envelope。Stream channel frame是closed `{schemaVersion:1,dispatchReceiptRef,sequence,frame}`；sequence从0连续递增，duplicate/gap/reorder/unknown/late frame使JS返回unknown/reconcile，不能修复或继续consume。AbortSignal只翻译为一次`cancel` command；listener在open reject、stream终态和caller detach时exact-once移除。

native ledger唯一key为`ownerDigest + runtimeInstanceRef + attemptRef`，唯一fingerprint为`dispatchFingerprint`：

```text
absent
  → prepared
  → claimed                 # durable executor reservation; token NOT consumed; 0 request bytes
  → dispatching_ambiguous   # same durable transaction consumes token; still 0 request bytes
  → streaming
  → ended | failed_after_dispatch | cancelled_after_dispatch

prepared → known_not_dispatched
claimed → known_not_dispatched   # token still live; may continue or cancel
dispatching_ambiguous | streaming → unknown
```

- same key/same fingerprint `prepare` replay同一receipt；different fingerprint为idempotency conflict且不consume token/assert/network。
- `execute`只有`prepared` 且尚未 `claimed` 的 CAS winner可成为native executor。同 key 同 fingerprint 的 `claimed` replay 同一 claim receipt，不启动第二 resolver/socket/request。同 key 异 fingerprint = `IDEMPOTENCY_CONFLICT`。
- **`claimed`（方案 1，2026-08-19 修订）** 是 durable 先-CAS 中间态：只证明 executor 席已占，**不** consume token，**不** 允许 request byte，**不是** `dispatching_ambiguous`。权威在 `prologue-storage` reserved `model-network-dispatch` 表，不在 P/Q process-private 行。crash / 新 `HostState` / 关库重开后仍为 `claimed`。
- `dispatching_ambiguous`必须在任何可能的Provider request byte之前durable commit，并与single-use token consume属于同一transaction owner或由accepted等价atomic primitive证明。它只能从 `claimed` 前进一步。commit response loss以后永不退回prepared或claimed。
- DNS/TLS/connect明确证明零request byte且Host成功写terminal ledger时可成为`known_not_dispatched`；**仅** `dispatching_ambiguous` / streaming / write 已开始后的崩溃、I/O library语义不明、ledger write loss一律unknown。`claimed` 上的崩溃不得标 unknown。
- `streaming/terminal`不代表Provider完成业务副作用，只代表Host已把request视为possibly dispatched。无Provider idempotency header，不自动retry。
- process restart使ITEM-12 lease失效。旧ledger若为prepared只能re-prepare新authorization；若为`claimed`则 claim 仍在、token 仍活、lease 必须重取，不得自动 send；若为dispatching/streaming则unknown/reconcile，绝不续用旧token/lease或重发。

### 4.5 Host network安全闭集

最终source至少必须冻结并由native fake I/O验收：

1. URL只来自Host profile；scheme P0仅HTTPS、无userinfo/query/fragment、固定method/path；environment/system proxy、PAC、HTTP proxy、caller header和redirect follow全部disabled。
2. public request headers exact只能是adapter冻结的`content-type: application/json`。Host auth/header profile单独注入且永不回传；CR/LF/control/duplicate/header smuggling在token consume前拒绝。
3. DNS结果逐IP检查并在connect时使用同一checked address，不让HTTP client二次隐式解析。至少拒绝unspecified、loopback、private、link-local、carrier NAT、multicast、documentation/benchmark/reserved、IPv4-mapped等价范围及metadata endpoints；empty/mixed-public-private结果fail closed。
4. ITEM-12 assert至少在DNS前、每个connect前、token consume/send前执行；lease/clock/capability/target/fence任一漂移则executor=0。P0不跟redirect，所以没有未授权effective target。
5. TLS使用平台trust、hostname/SNI验证和accepted最低版本；禁止invalid-cert/hostname bypass、plaintext downgrade与custom CA input。
6. connect `100..120000`、idle `100..300000`、total `100..1800000` ms，connect/idle均不大于total；全部由Host monotonic clock执行。JS timer只能请求cancel，不能证明not dispatched。
7. response_start status必须`100..599`；只向adapter保留其Contract所需safe header `content-type|retry-after`，每名至多一项；`set-cookie`、auth、server/debug、location等不跨wire。body frame `1..65536` bytes、严格backpressure；total response/decompression上限必须由source另行冻结，超限fail closed且不truncate成成功。
8. ordinary tests使用in-memory fake resolver/connector/TLS/stream/clock/channel，不监听端口、不查DNS、不访问外网、不读env/keychain。真实smoke另属显式manual/CI gate，不由本WO创建。

## 5. Contract

本节冻结候选 Contract 的控制顺序与错误优先级；第0节 blocker 关闭前仍非 accepted source。

### 5.1 Prepare顺序

1. 在第一个`await`前closed-copy input/request bytes，验证schema/ref/digest/timeout和entry abort；malformed时Credential/Policy/Host=0。
2. 复验resolution use receipt、adapter/profile tuple与body digest；stale/mismatch时authorization=0。
3. 计算`networkRequestDigest`；调用accepted Credential authorize一次。
4. 调accepted Policy/Effect/evaluator与sandbox lease一次；ask只能经ITEM-10完成，ACT-012不自批。
5. 调native prepare一次；复验Host返回的profile/target/capability/expiry/digests，重建冻结preparation。
6. 若signal已abort或expiry不足以覆盖fence进入，取消prepared Attempt；不写dispatch fence、不调用execute。opaque token/lease只等Host expiry/revoke，不在JS缓存续期。

### 5.2 Execute顺序

1. closed-copy preparation/request，复算receipt/network/guard/body/dispatch fingerprint；验证Attempt/fence exact绑定。
2. entry abort时只调用cancel-prepared路径并返回known-not-dispatched；不发execute。
3. 调`model_network_execute_v1`恰好一次；pending期间不得由timer或caller重发。
4. native依次做identity/profile/token/lease/effect/fence/target/clock复验→ledger CAS→token consume→per-touch assert→DNS/TLS/send。
5. `known_not_dispatched`交ITEM-04 settle；`unknown`交ITEM-04 mark unknown；`dispatched`才把frames交exact adapter。
6. stream terminal/adapter failure/cancel/timeout由ACT-010交ITEM-04单一terminal CAS。late native frames被丢弃并记录safe count，不可改winner。

### 5.3 Stable precedence

| 顺序 | 条件 | 投影 | Provider request count |
|---:|---|---|---:|
| 1 | non-plain/extra/invalid ref/digest/timeout/request bytes | `MODEL_INPUT_INVALID` | 0 |
| 2 | body/adapter/resolution/profile tuple drift | `MODEL_REF_STALE`或`MODEL_CAPABILITY_MISMATCH` | 0 |
| 3 | Credential unavailable/expired/mismatch | `REAUTH_REQUIRED`或`CREDENTIAL_UNAVAILABLE` | 0 |
| 4 | Policy deny/ask unresolved/hard deny | `NETWORK_DENIED` | 0 |
| 5 | Host capability/lease/clock/ACL unavailable | `NETWORK_ENFORCEMENT_UNAVAILABLE` | 0 |
| 6 | preparation/guard/expiry stale | source stale code；无安全映射则`RECONCILIATION_REQUIRED` | 0 |
| 7 | fence/revision/CAS loser | accepted ITEM-04 conflict/lease code | 0 |
| 8 | native pre-send DNS/TLS/connect/cancel/timeout且durable证明零request byte | `MODEL_CANCELLED|MODEL_TIMEOUT|PROVIDER_ERROR`，`dispatchKnown=false` | 0 |
| 9 | invoke/open response lost、native state ambiguous、contradictory envelope | `RECONCILIATION_REQUIRED` | 0或1，未知 |
| 10 | dispatched HTTP/provider/stream failure | adapter `ProviderFailure`，`dispatchKnown=true` | 1 |
| 11 | stream/terminal settle persistence failure | ITEM-04 safe error/reconcile | 1 |

更低优先级错误不得覆盖已accepted高优先级事实。特别是signal晚到不能把已dispatch Provider failure改成`dispatchKnown=false`；HTTP 401也不能公开证明credential存在性/内容。Rust panic/join/raw I/O error只生成bounded opaque causeRef。

## 6. 行为与边界

### 6.1 Positive / negative / concurrency matrix

| Case family | 必须证明 |
|---|---|
| positive built-in | OpenAI/Anthropic accepted profile各prepare→fence→execute一次；auth只在native请求存在，wire frame无auth；adapter得到start/body/end连续帧 |
| compatible posture | exact执行行为等于requirements最终裁决；无profile时稳定pre-dispatch unavailable，不能fallback OpenAI endpoint |
| credential/policy | missing/expired/foreign/reused token，expired/revoked/mismatched lease，policy/effect/target/fence drift逐项network=0 |
| route/header/body | unknown route、tuple drift、mutated body、digest mismatch、extra/Authorization/cookie header、redirect逐项deny |
| DNS/TLS | empty/mixed/private/loopback/link-local/metadata/rebinding/invalid cert/hostname/downgrade均zero request；safe cause only |
| stream | header filter、frame sequence、64KiB边界、backpressure、body/response limit、duplicate/gap/late channel逐项closed |
| timeout/cancel | abort-before-execute、connect race、idle-vs-frame、total-vs-end、cancel-vs-terminal各一个winner；after-dispatch永不声称0 |
| same key | same fingerprint prepare replay；execute CAS仅一winner；different fingerprint conflict；inspect/cancel永不增加request count |
| different key | 两attempt可并行但token/lease/channel/clock/ledger无共享mutable state或cross-delivery |

### 6.2 Crash / response-loss / restart matrix

| 窗口 | durable/native truth | restart/inspect结果 | 禁止 |
|---|---|---|---|
| validation前 | absent | caller可重调 | 猜preparation ref |
| credential authorize response loss | token outcome由SecureContent owner决定；Provider 0 | exact source inspect/re-authorize contract | 直接execute |
| policy/lease response loss | lease可能存在；Provider 0 | revoke/expire/re-evaluate | 复用未知lease |
| native prepare commit前 | absent | same command可重入 | 写fence |
| native prepare response loss | prepared或absent；Provider 0 | inspect/replay同fingerprint preparation | execute“试试看” |
| ITEM-04 fence response loss | fence可能committed | ITEM-04 inspect；未知则Operation unknown | 第二begin/execute |
| execute invoke前 | prepared | 可安全cancel；request 0 | 将signal丢失当成功 |
| claim CAS 前 | prepared、token未consume | native known-not-dispatched | 发送request / 写 dispatching_ambiguous / consume |
| claim durable commit 后、consume 前 | **claimed**、token未consume | inspect=`claimed`；request 0；token 仍活 | 写成 `dispatching_ambiguous`；烧掉 token；标 unknown；自动 send |
| ledger/token atomic commit前 | claimed、token未consume | native known-not-dispatched | 发送request |
| ledger/token commit response loss | dispatching_ambiguous | unknown/reconcile | 退回prepared/claimed/重发 |
| DNS/connect/TLS进行中crash | dispatching_ambiguous | unknown；即使猜测未写byte | 自动retry |
| request write/first response前crash | dispatching/streaming | unknown | 新Attempt自动替换 |
| stream中IPC loss | active/terminal可能存在 | inspect只返回safe dispatch truth；正文不可拼接 | 重开相同request/拼新旧stream |
| cancel response loss | active/terminal/unknown | inspect；after-dispatch仍dispatchKnown=true或unknown | cancel当zero effect |
| response_end/terminal commit loss | native terminal与ITEM-04 terminal可能不同步 | 两ownerexact inspect后reconcile | 修改native ledger冒充Operation terminal |
| Host process restart | old sandbox lease必失效；ledger按durable事实 | prepared重授权；**claimed 仍 claimed、token 仍活、lease 重取、不得自动 send**；ambiguous/active→unknown | 恢复旧lease/channel；把 claimed 标 unknown |

### 6.3 Idempotency/CAS invariants

- JS不得用Map、mutex、boolean或AbortController充当dispatch truth；native ledger与ITEM-04各自单owner，以exact refs/digests关联。
- same attempt/fingerprint全生命周期Provider request count `0..1`；任何inspect/cancel/replay/restart path增量必须为0。
- token consume与native ambiguous fence必须原子或由accepted等价机制证明“只要可能发送就不能再次消费/重发”。
- mutation先赢时execute=0；native dispatch CAS先赢时继续使用冻结profile/token/lease/fence，后续Credential/Model变更只影响新Attempt。
- lease expiry/capability loss在每次touch重新assert；不能因prepare时allow就缓存到整个stream或延长expiry。
- Provider无idempotency承诺，本WO不注入未经Contract冻结的idempotency header。

## 7. 验收

### 7.1 Host network oracle（候选；未冻 ID）

**不得占用 `FX-ITEM-03-022`。** 该 ID 由 Plan ACT-019 保留给 `packages/sdk/test/fixtures/item-03/model-public-p0-v1.json`。本页 61-case oracle 路径候选仍是 `packages/sdk/test/fixtures/item-03/model-network-host-v1.json`，fixture ID **未分配**（不得用 022 / 035～052）。`BLOCK-03-012-09` 关闭前不得冻 exact case 数或 ID。

候选顶层（仅草案，非 accepted source）：

```ts
interface ModelNetworkHostFixtureV1 {
  schemaVersion: 1;
  positiveCases: readonly ModelNetworkHostCaseV1[];    // exact 8
  negativeCases: readonly ModelNetworkHostCaseV1[];    // exact 28
  recoveryCases: readonly ModelNetworkHostCaseV1[];    // exact 15
  concurrencyCases: readonly ModelNetworkHostCaseV1[]; // exact 10
}
interface ModelNetworkHostCaseV1 {
  caseId: string;
  family: "route" | "credential" | "policy" | "dns" | "tls" | "stream" | "timeout" | "crash" | "concurrency";
  schedule: readonly string[];
  expected: Readonly<{
    outcome: "known_not_dispatched" | "dispatched" | "unknown";
    providerRequestCount: 0 | 1;
    tokenConsumeCount: 0 | 1;
    executeWinnerCount: 0 | 1;
    secondRequestCount: 0;
    frameCount: number;
    safeCode: string;
  }>;
}
```

Oracle必须独立计算network/guard/dispatch/receipt digests，并以fake resolver/socket/TLS/clock/channel的call count验收，不从candidate实现导入preimage helper。fixture禁止真实origin/IP/key/token value/prompt/response body/path/raw header；synthetic refs只能使用safe opaque固定值。至少包含第6节每个row，且mutation kills覆盖：删policy assert、允许redirect、放行private IP、复用token、跳fence、重复execute、把unknown改not-dispatched、接受body mutation、泄漏auth header、JS timer宣称timeout。

### 7.2 最终五文件 allowlist

只有所有上游extension source已accepted后，本WO最终write allowlist才可冻结为：

- `packages/sdk/src/model/ports/network-host.ts` (`create_or_modify`)
- `crates/prologue-host-tauri/src/model_network.rs` (`create_or_modify`)
- `crates/prologue-host-tauri/tests/item_03_model_host.rs` (`create_or_modify`)
- `packages/sdk/test/fixtures/item-03/model-network-host-v1.json` (`create`)
- `packages/sdk/test/item-03/model-network-host.test.ts` (`create_or_modify`)

永久deny：ITEM-02 Host Contract/manifest/error/bridge/adapter/Cargo/build.rs/ACL/lib/HostState/storage/SecureContent；ITEM-04/06/10/12 source/tests；ITEM-03其他domain/application/adapter/provider/parser/public/testing/barrel/API report/fixtures；generic fetch/invoke/client/proxy/URL/header/secret API；第二Policy/evaluator/route registry/credential vault/Operation/Attempt/ledger；外网/live key/smoke；任何附属交付目录或旁路状态文件。

若accepted upstream没有为上述五文件提供可达的typed bridge、registered service和依赖，执行者必须报告`BLOCK-03-012-03/04`，不能扩大allowlist。

### 7.3 Zero-drift direct argv（候选；`BLOCK-03-012-09` 关闭前非 accepted gate）

所有命令：`cwd=/Users/oreal/adeptify-home/repos/prologue`、environment exact `CI=1`与`NO_COLOR=1`、expected exit `0`。这些argv在Plan分配focused validation IDs且本页 `ready/ready` 后才成为accepted gate。

候选 fixture 路径 gate（**不得**写成 `FX-ITEM-03-022`），timeout 60s：

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const p='packages/sdk/test/fixtures/item-03/model-network-host-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));const g=[['positiveCases',8],['negativeCases',28],['recoveryCases',15],['concurrencyCases',10]];if(x.schemaVersion!==1||Object.keys(x).sort().join(',')!=='concurrencyCases,negativeCases,positiveCases,recoveryCases,schemaVersion')process.exit(1);const r=g.flatMap(([k,n])=>{if(!Array.isArray(x[k])||x[k].length!==n)process.exit(1);return x[k]});const ids=r.map(v=>v.caseId);if(new Set(ids).size!==ids.length||/authorization|bearer |x-api-key|api[_-]?key|secret|tokenValue|prompt|responseBody|https?:\\/\\/|\/Users\//i.test(JSON.stringify(x)))process.exit(1);for(const v of r){if(!v||typeof v!=='object'||Object.keys(v).sort().join(',')!=='caseId,expected,family,schedule'||!Array.isArray(v.schedule)||!v.expected||v.expected.secondRequestCount!==0)process.exit(1);}"]
```

Vitest focused gate，timeout 180s：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-03/model-network-host.test.ts"]
```

ES2024 / NodeNext strict TypeScript gate，timeout 180s：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/model/ports/network-host.ts","packages/sdk/test/item-03/model-network-host.test.ts"]
```

Rust focused native gate，timeout 600s：

```json
["cargo","test","--manifest-path","crates/Cargo.toml","--locked","-p","tauri-plugin-prologue-host","--test","item_03_model_host","--","--test-threads=1"]
```

Rust format gate，timeout 180s：

```json
["cargo","fmt","--manifest-path","crates/Cargo.toml","--all","--","--check"]
```

Allowlist whitespace gate，timeout 60s：

```json
["git","diff","--check","--","packages/sdk/src/model/ports/network-host.ts","crates/prologue-host-tauri/src/model_network.rs","crates/prologue-host-tauri/tests/item_03_model_host.rs","packages/sdk/test/fixtures/item-03/model-network-host-v1.json","packages/sdk/test/item-03/model-network-host.test.ts"]
```

## 8. 失败与恢复

失败、崩溃与恢复的逐窗口真相以第6.2节为准；本节定义关闭门和失败时的handoff边界。

只有同时满足以下条件才可关闭：

1. 第0节十二项Blocker全部由对应唯一owner关闭；本页、Item Contract/Behavior/Plan/README、WO03-010、ITEM-02/04/12 accepted source无API/preimage/command/error/state/argv漂移。
2. 五个allowlist文件是全部产品diff；denylist零修改；无generic invoke/fetch/URL/header/secret read、无第二registry/ledger/evaluator。
3. 独立 Host network oracle（**不得**占用 `FX-ITEM-03-022`）exact 61 cases全部通过，独立oracle不import candidate preimage helper；positive/negative/recovery/concurrency与mutation kill逐项命中。`BLOCK-03-012-09` 关闭前本条不是开工门。
4. prepare Provider effect=0；fence loser=0；same attempt/fingerprint Provider request至多1；所有replay/inspect/cancel/restart second request=0。
5. credential token、policy/effect/lease/target/fence/route/body/timeouts使用同一request/guard chain；Host每次真实network touch重新assert。
6. DNS/TLS/header/redirect/timeout/backpressure/limit均native fail closed；普通测试没有外网、监听端口、env credential或真实Keychain依赖。
7. 四种native command的closed wire/ACL与TypeScript validator parity通过；stream sequence、late frame、Abort listener cleanup和terminal winner exact。
8. 十五个crash/response-loss窗口均返回source可证明的truth；无法证明时unknown/reconcile且不重发。
9. secret/token/authorization/endpoint/raw request/response/DNS/TLS cause在public error/log/fixture全文扫描零命中；Provider正文只走accepted adapter/ResultResource路径。
10. 第7.3节六个direct命令exact exit0；没有用aggregate test替代focused native/TS gate。

若实现需要改变public/internal Port、Host command/ACL、route/auth profile、request/guard/dispatch preimage、native ledger、timeout/cancel/stream状态机、error precedence或文件owner，立即停止。报告exact symbol/case、唯一owner、最小source修订和解锁条件；不得在ACT-012顺手修改上游。

Handoff只包含scoped Git diff、六个命令结果和未决问题清单；不创建附属交付目录、证据manifest或旁路状态文件。

## 9. 开工顺序

1. ITEM-02 accepted additive Host amendment，交付typed `model.network@1` bridge/command/ACL/registration/dependency seam，且不开放generic invoke。
2. ITEM-02 冻出 model-network open/channel wire（仍四 command，无第五条）。12-005 整页 / OS **不必** ready：per-touch 在本页 `execute` 内调已有 `assert_active`。不得等 12-005 ready，不得 `sandbox-exec`。
3. ITEM-03/02关闭route/auth profile与Credential token binding；requirements owner裁决P0 compatible locator姿态。
4. ITEM-04与WO03-008/010关闭Attempt fence、resolution guard和two-stage consumer source。
5. ITEM-03维护者上收本页第4～7节，修改Plan为五文件/FX-022/focused validation IDs；Sol复审byte-equivalent后只把设计改为`ready / blocked`。
6. 全部direct producers真实实现并accepted后，执行状态才改为`ready`。
7. 执行者只改五个allowlist文件并运行六个direct命令；任何漂移按第8节停止。
