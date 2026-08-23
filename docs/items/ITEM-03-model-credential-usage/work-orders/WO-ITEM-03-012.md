# WO-ITEM-03-012 技术任务书

> 本页是 ACT-ITEM-03-012 **父页**剩余 **JS Channel → AsyncIterable** 的唯一开工入口。**不得**新建 `012-Z`。实现者只读本页 leftover remaining unique、CTR-ITEM-03-066、已验收 live send。字母页 A～Y 保持 accepted。不得把 12-005 / 10-003 / 04-011 / 05-008 / 03-010 / 03-019 整页标 ready。不得第五 command。当前拓扑 **49/16**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` / `CTR-ITEM-03-061` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover JS Channel 译帧：dispatched yield=3；known_not_dispatched 无 frames；gap 停 iterate 仍 dispatched；extra origin invoke=0；Function leftover-pin 不 iterate；focused 20/20；FX-053/037/008 回归；isolated tsc 0；ARCHITECTURE_VALID；无 `012-Z`；49/16 不变 |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | same-command `execute`：`assert_active` → DNS → 012-W → TLS/HTTP write → Channel frames。**不覆盖** 012-H 脚本化 Port、12-005 OS、04-011 Attempt 表、第五 command |
| 已完成前置 | 012-A～F/H～Y `done`；02-018/022/023/024/025/030；13-004 file-write `ready/done`；10-002 `done/accepted` |
| 迁移分类 | `适配复用` 012-V 八键 handle + 02-030 Channel + 13-004 same-command `assert_active` + 012-W/X/Y；vendor copy=`0` |

## 0. Source audit 与阻塞结论

字母半边 A～Y 已关。剩余产品收进本父页，见 §0.7。本 WO 是唯一真实 Model Provider 网络执行边界：accepted Credential use token、ITEM-12 Policy/Effect/sandbox `assert_active`、ITEM-10 fence `assert_active`、固定 Provider route 与原生 at-most-once 收敛为同一 `model_network_execute_v1`。HTTP crate / claimed / consume+ambiguous / Channel 运输已关。[`WO-ITEM-02-030`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-030.md) 已关 ITEM-02 开 channel 登记半边。本页冻 ITEM-03 `value` / sequence / 64KiB / late-frame / live send。012-H 脚本化 `execute` 仍不可达。

### 2026-08-23 leftover 核对（08-008 leftover tools.dispatch 产品之后；不冻）

08-008 leftover tools.dispatch 已关。03-010 leftover 领取 adapter.finalize。本轮再核 012 leftover remaining unique：

- wrapping 012-H 脚本化 `execute` 当 Host 十九键三态 **过薄**。Tauri factory + 05-008 leftover 已消费三态。012-H 仍 `MODEL_INPUT_INVALID`。
- wrapping Host `Channel.send` 当 JS `AsyncIterable` **过薄** 直到 03-010 leftover copyOpen 接受 `frames`（当时 extra `frames` fail-closed）。JS Channel 现困在 bridge，yield=0。禁止 `012-Z`。不得第五 command。不得把本页整页再标未完成 send。

### 2026-08-23 leftover 核对（03-010 leftover adapter.finalize 之后；冻 JS Channel 译帧）

03-010 leftover `adapter.finalize` 已关：`copyOpen` 接受 dispatched extra `frames` iterable。本轮再核 012：

- wrapping 012-H 脚本化 `execute` 当 Host 十九键三态 **过薄**。05-008 leftover 已消费三态。012-H 仍 `MODEL_INPUT_INVALID`。
- wrapping live send / `Channel.send` 再当产品 **过薄**。Host 已 send。
- **剩余 unique 现可独立观察：** JS Channel 困在 `bridge.invokeModelNetworkExecute`，`createTauriModelNetworkHostPort.execute` dispatched 开结果无 `frames`，yield=0。leftover 领取 factory 持有 Channel 并译成 `AsyncIterable<ProviderWireFrame>`。05-008 `copyOpen` leftover-pin 忽略 extra `frames`（不 iterate）。禁止 `012-Z`。012-H 脚本化 execute / 生产 TLS / 第五 command **诚实 out of scope**。

## leftover（012 剩余 unique：JS Channel → AsyncIterable）

**已关闭：** 字母 A～Y；父页 live send 十九键 + Host Channel.send。

**本轮领取：**

```text
createTauriModelNetworkHostPort.execute(十九键)
→ factory 持有 Tauri Channel（或 duck-type onmessage）
→ invoke own keys 仍 schemaVersion / payload / frames
→ dispatched → open 含 frames AsyncIterable
   Channel value {schemaVersion,dispatchReceiptRef,sequence,frame}
   → ProviderWireFrame（sequence 上收进 frame）
→ known_not_dispatched / unknown → 无 frames；Channel 仍 drop
→ duplicate/gap/reorder/unknown/late → 停 iterate；不改已返回的开结果三态
```

- `ModelNetworkOpenResultV1` dispatched 可含 `frames`。execute Promise 仍无 body bytes。
- 05-008 `createProductFunctionRun` copyOpen leftover-pin：extra `frames` 忽略、不 iterate。不得改 Function 编排。
- 03-010 leftover 已能 consume frames。本 leftover 不得改 `call-model.ts`。
- SOURCE 必须含 Channel / `onmessage` 或等价；不得含 `sandbox-exec` / `fetch(` / `012-Z`。
- 49/16 不变。无第五 command。012-H execute 仍 `MODEL_INPUT_INVALID`。

**CTR-ITEM-03-066。** fixture `FX-ITEM-03-058`。不得占用 `FX-ITEM-03-022` / `035`～`057`。禁止 `012-Z` / `012-G` / `012-R`。

允许修改：

```text
packages/sdk/src/host/tauri/model-network.ts
packages/sdk/src/model/ports/model-network-host-port.ts
packages/sdk/src/host/tauri/bridge.ts
packages/sdk/src/function/application/run-function.ts
packages/sdk/test/item-03/model-network-host-port.test.ts
packages/sdk/test/fixtures/item-03/model-network-frames.v1.json
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
```

禁止改 012-H 产品语义、Host send 函数体、ACL、`COMMAND_NAMES`、`call-model.ts`。不得新建 `012-Z`。数字字面不得下划线。

### leftover 验收

`model-network-frames.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-058",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `dispatched-frames` | planted dispatched；iterate 得到 start/body/end；yield≥1 |
| `known-not-dispatched-no-frames` | known_not_dispatched；无 frames key |
| `gap-stops` | sequence gap → iterate 停；开结果仍 dispatched |
| `extra-payload-key` | execute extra `origin` → `MODEL_INPUT_INVALID`；Channel=0 |
| `function-ignores-frames` | 05-008 copyOpen 遇 extra frames 仍收三态 |

另证：SOURCE 含译帧；不含 `012-Z` / `sandbox-exec`；`COMMAND_NAMES.len()==49`。FX-053 / FX-037 回归。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-host-port.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-function.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：dispatched yield≥1；known_not_dispatched 无 frames；Function leftover-pin 不 iterate；无 `012-Z`；49/16 不变。本 WO 不 push origin。

### 2026-08-23 leftover 核对（JS Channel 译帧产品之后；不冻）

leftover JS Channel → AsyncIterable 已交付。本轮再核 012-H / TLS / public：

- wrapping 012-H 脚本化 `execute` 当 Host 十九键三态 **过薄**。Tauri factory 已消费三态+frames。012-H 仍 `MODEL_INPUT_INVALID`。
- wrapping Channel 译帧当 typed `T` / usage / public **过薄**。ACT-011/013/019 仍开。
- wrapping Channel 当 observation persist **过薄**。ITEM-04 journal 仍开。
- **不能冻本页再开 leftover ready。** 禁止 `012-Z`。不得第五 command。不得把 12-005 / 03-010 / 03-019 整页标 ready。

| Blocker | 当前缺口 | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-03-012-01` | 两阶段 Port / inspect / cancel / JS 四 command | ITEM-03 | **closed**（H/I/J/Q/S）。本页三态由 Tauri factory `execute` 交付。012-H 脚本化 execute 仍不可达 |
| `BLOCK-03-012-02` | 12-005 整页 / OS | ITEM-12；per-touch 归本页 | **本页 send 开工门 closed**。IP=012-W；planted=012-Y。per-touch 在 `execute` 内调已有 `assert_active`（13-004 姿势）。12-005 整页仍 blocked，**不得**标 ready。`osAdapter="none"` |
| `BLOCK-03-012-03` | Host command 登记 | ITEM-02 | **closed**（02-018 + 012-P/S）。44/14。无第五 command。Channel 挂已冻 execute |
| `BLOCK-03-012-04` | HTTP/TLS crate | ITEM-02 crate + 本页 send | **crate + fail-closed closed**（02-022 + 012-T）。本页领取 live/fake write。不得加 reqwest/hyper/hickory/tokio/ring/aws-lc |
| `BLOCK-03-012-05` | P0 route 表 | ITEM-03 | **closed**（012-F/X）。compatible 仍 P0 unavailable |
| `BLOCK-03-012-06` | digest + consume | ITEM-02/03 | **公式 + consume closed**（012-K/L/N/O + 02-023/025 + 012-V）。本页 Host 用 006 AAD 公式打开 consumed 明文，永不回 JS |
| `BLOCK-03-012-07` | fence Host 复验 | 消费 ITEM-10 `assert_active` | **非开工门；本页 closed**。13-004 姿势：缺/不匹配 fail-closed。不得等 04-011。不得发明 Attempt 表 |
| `BLOCK-03-012-08` | durable ledger | ITEM-03 消费 02-024/025 | **claimed + consume+ambiguous closed**（012-U/V）。durable 只许 `claimed\|dispatching_ambiguous`。streaming/terminal 是 **process-private engine**。P/Q 只许 `prepared\|revoked`。不得占用 `012-R` |
| `BLOCK-03-012-09` | Channel 运输 + ITEM-03 帧 | ITEM-02 运输 / ITEM-03 value | **ITEM-02 半边 closed**（02-030）。本页冻 `value`/sequence/64KiB/late-frame。AbortSignal 不进 wire |
| `BLOCK-03-012-10` | error map | ITEM-03 消费已有 Host/12 码 | **closed**。见 §0.7.6。不发明 raw DNS/TLS body 过 IPC |
| `BLOCK-03-012-11` | Host network oracle ID | ITEM-03；022 归 ACT-019 | **closed**。fixture **`FX-ITEM-03-053`**。不得占用 `022` / `035`～`052` |
| `BLOCK-03-012-12` | focused argv package 名 | 本页 §7.3 | **closed**。argv 用 `tauri-plugin-prologue-host`。Plan VAL ID 归主 Session，非开工门 |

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

M2 主链路在 012-Y 之后：13-004 file-write 已关；剩余 live send 收进本父页 §0.7。**不得**先 DNS 再 assert。12-005 leftover 已否决 `005-E`。本页 `ready/ready`。不得把 010 / 008 / 04-011 / 12-005 / 10-003 整页标 ready。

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

本 leftover 当时没有产品 allowlist、没有新 CTR/FX。占用禁止：`FX-ITEM-03-022` / `035`～`042`。当时页首保持 `incomplete/blocked`（已被 §0.7 关闭）。

### 0.6 2026-08-23 leftover（历史；已关）

02-030（`ae01a486`）已关 ITEM-02 Channel 登记半边。13-004 / 10-002 / 12-005 否决 `005-E` 仍有效。当时不得 `ready/ready` 的唯一硬缺口是 Channel 运输。**现已关闭。** after-dispatch cancel 按 §0.7.5 inspect-wins，不新开字母。

### 0.7 2026-08-23 冻结：父页 live send 产品（无 `012-Z`）

本页页首 `ready / ready`。一次产品写 §7.2。不新建 `012-Z` / 不占用 `012-G` / `012-R`。不得第五 command。不得把 12-005 / 10-003 / 04-011 / 05-008 / 03-010 / 03-008 标 ready。`osAdapter="none"`。不得 `sandbox-exec`。accepted 拓扑 **44/14**。012-H 脚本化 Port `execute` **保持** `MODEL_INPUT_INVALID`。

#### 0.7.1 同一 command 控制顺序

`plugin:prologue-host|model_network_execute_v1`（无第五 command）。invoke own keys 恰好 `schemaVersion` / `payload` / `frames`（02-030）。缺 `frames` 在 DNS 前 fail-closed。

```text
decode 十九键 → authority_for → assert_prepared
→ claim_dispatch → promote_dispatch_ambiguous     # 012-U/V；token 已烧；0 request byte
→ per_touch_assert                                 # DNS 前；lease + policy + fence
→ resolve                                          # 测试 planted；生产 live
→ classify_network_address 逐地址                  # 012-W
→ per_touch_assert → connect/TLS → per_touch_assert → write_http
→ Channel.send 帧 → drop Channel
```

禁止：assert 之前 DNS；execute → planted 而不 assert；把 HTTP 拼进 execute Promise；`fn send`/`fn connect`/`fn dns` 作为公开符号（内部 resolver/connector 用 `resolve_route` / `open_checked` / `write_request`）。

#### 0.7.2 十九键 payload（八键作废）

012-V 八键 **invoke=0**，`MODEL_INPUT_INVALID`。合法 own keys 恰好且顺序：

`schemaVersion, attemptRef, ref, networkRequestDigest, guardDigest, receiptDigest, dispatchFingerprint, useTokenRef, credentialRef, sandboxLeaseRef, policyReceiptRef, effectRef, dispatchFenceRef, targetFingerprint, connectTimeoutMs, idleTimeoutMs, totalTimeoutMs, requestBodyDigest, body`

| 键 | 形 |
|---|---|
| 前八键 | 012-V 同形 |
| `credentialRef` | `ExactRef<"credential">` |
| `sandboxLeaseRef` | `ExactRef<"sandbox-lease">` |
| `policyReceiptRef` | `ExactRef<"policy-receipt">` |
| `effectRef` | `ExactRef<"effect">` |
| `dispatchFenceRef` | `ExactRef<"dispatch-fence">` |
| `targetFingerprint` | `sha256:`+64 小写 hex |
| 三 timeout | 010-C 闭集：connect `100..120000`、idle `100..300000`、total `100..1800000`，且 connect/idle ≤ total |
| `requestBodyDigest` | `sha256:`+64 |
| `body` | 已有 `decode_canonical_base64`，解码后 `1..1048576` 字节；Host 复算 digest，不匹配 = `MODEL_INPUT_INVALID`、invoke 可达但 DNS=0 |

`routeKey` 只从 P/Q 行读，不进 execute 键。JS 无 origin/path/url/authorization。

#### 0.7.3 per-touch `assert_active`（13-004 姿势）

每次真实 touch（DNS 前、每个 connect 前、write 前）同一 command 内：

1. `sandbox.inspect(lease)` 再 `assert_active`（mode/digest/**root 只来自 Host 行**，不信 JS）。缺/过期/撤销 → `SANDBOX_LEASE_*`。网络无 HOLD.path：只证明 lease 仍 active。禁止二次 `assert_active` 于同一次 touch。
2. `PolicyReceiptState.assert_active(..., {kind:"network", operation:"connect"}, targetFingerprint)`。失败投影 `NETWORK_DENIED`（不漏 `POLICY_RECEIPT_*` 到 factory 三态 failure.code；Host 内部仍用原码）。
3. `DispatchFenceState.assert_active(fence, effectRef.id, effectRef.revision, fenceInputHash)`。`fenceInputHash` = SHA256(UTF-8 `prologue-model-network-execute-v1\0{attempt_id}\0{decimal revision}\0{dispatchFingerprint}`)。失败投影 `NETWORK_DENIED`。不得等 04-011。

assert 失败且 **0 request byte**：execute 开结果 `known_not_dispatched`；零 `Channel.send`；仍 drop Channel。

#### 0.7.4 DNS / TLS / HTTP

- **测试**：`PlantedResolver`（012-Y）。未种植 = empty = `MODEL_NETWORK_TARGET_DENIED`。focused 测试 **0** `getaddrinfo` / `ToSocketAddrs`。禁止种植真实 openai/anthropic A/AAAA。
- **生产**：assert 之后 `ToSocketAddrs`（std）。再 012-W。empty / Denied / mixed fail-closed，0 connect。
- **Connector**：测试 FakeConnector（012-T 四计数；`write_http` 才 +1）。生产 `TcpStream` + rustls `ProtocolVersion::TLSv1_2` 最低、平台 trust、SNI/hostname；禁止 `dangerous()` / custom CA / plaintext。rustls 无 CryptoProvider → `NETWORK_ENFORCEMENT_UNAVAILABLE`、0 byte；**本页不得**加 `ring` / `aws-lc-rs`。
- **Auth**：consume receipt `ref_id` + `credentialRef` 按 006 公式重建 AAD `prologue-credential-aad-v1:{"kind":"credential","id":<JSON id>,"revision":<decimal>}`，Host-private `open_consumed_provider_auth` 解密到 zeroizing buffer，按 012-X `authScheme` 写 `Authorization` 或 `x-api-key`（Anthropic 另写 `anthropic-version=2023-06-01`）。明文 / DEK 永不进 Channel / inspect / error / fixture / log。解密失败 → `NETWORK_ENFORCEMENT_UNAVAILABLE`、0 write。
- 禁止 redirect follow、proxy、非 POST、非 HTTPS。

#### 0.7.5 Channel frames / cancel-vs-terminal（inspect-wins）

execute Promise **只**交开结果三态，**禁止** body bytes。`dispatched` 的 `frames` 由 JS 把 Channel 译成 `AsyncIterable<ProviderWireFrame>`。

Channel 用户消息（02-030 外层 `{schemaVersion:1,status:"ok",value}`）的 `value` 闭集：

```ts
{
  schemaVersion: 1;
  dispatchReceiptRef: ExactRef<"model-network-dispatch">; // id = "mndisp:"+attempt_id；revision = attempt_revision
  sequence: number; // 从 0 连续 +1；不是 Tauri index
  frame:
    | { kind: "response_start"; status: number; publicHeaders: readonly {name:string;value:string}[] }
    | { kind: "body"; bytes: readonly number[] } // 每项 0..255，长度 1..65536
    | { kind: "response_end" };
}
```

`response_start.status` ∈ `100..599`。`publicHeaders` 只许 `content-type` | `retry-after`，每名至多一项、小写 name。body 累计上限 `8388608`；超限 drop Channel、不发 `response_end`、不截成成功。duplicate/gap/reorder/unknown/late → JS 停消费并 `unknown`。Host 把 HTTP read 与下一次 `Channel.send` 串行；未送出帧 ≤ 1。idle 用 Host monotonic 在相邻 `send` 之间计量。

durable 仍只 `claimed | dispatching_ambiguous`。streaming / ended / failed / cancelled 是 **process-private engine**。inspect：有 engine 用 engine；否则 durable `claimed` → `known_not_dispatched`，`dispatching_ambiguous` 且无 engine → `unknown`。P/Q 永不 `streaming`/`ended`。

**after-dispatch cancel（不新开字母）：** 仍 `model_network_cancel_v1`。3 键且仅 prepared → 012-Q revoke。engine 活着 → abort + drop Channel，P/Q 不变，返回 012-J 四键 `outcome=cancel_requested_after_dispatch|already_terminal|unknown` 且 `dispatchKnown=true`（或 unknown）。**winner 以 inspect 为准**，cancel 回执不得把已 write 改成 `dispatchKnown=false`。AbortSignal 只译一次 cancel；不进 payload。`known_not_dispatched`：零 send，仍 drop。同 fingerprint 第二 Channel：**0** 第二 socket。

#### 0.7.6 Error map（BLOCK-03-012-10）

消费已有 Host/12 码。factory 三态 / `ModelDomainError` 投影：

| Host / 12 码 | 开结果 | JS code | request byte |
|---|---|---|---:|
| `MODEL_INPUT_INVALID` / 形错 | 不发三态 | `MODEL_INPUT_INVALID` | 0 |
| `SANDBOX_LEASE_*` / `SANDBOX_ASSERT_MISMATCH` / policy/fence 失败 / `MODEL_NETWORK_TARGET_DENIED` | `known_not_dispatched`（0 byte 已证） | `NETWORK_DENIED` | 0 |
| `SANDBOX_UNAVAILABLE` / `*_AUTHORITY_INVALID` / `FENCE_UNAVAILABLE` / `POLICY_RECEIPT_UNAVAILABLE` / 无 CryptoProvider / 解密失败 | `known_not_dispatched` | `NETWORK_ENFORCEMENT_UNAVAILABLE` | 0 |
| 0-byte timeout / caller abort 在 write 前 | `known_not_dispatched` | `MODEL_TIMEOUT` / `MODEL_CANCELLED` | 0 |
| Channel 半截 / `{end:true}` 无 `response_end` / durable ambiguous 无 engine / envelope 矛盾 | `unknown` | `RECONCILIATION_REQUIRED` | 0或1 |
| 已 write 后 HTTP/stream | `dispatched`；失败走帧或 adapter `PROVIDER_ERROR` | `dispatchKnown=true` | 1 |
| `HOST_*` | 原码 | 原码 | 0 |

raw DNS/TLS/HTTP body / Authorization 不进 error。`MODEL_NETWORK_SEND_CLOSED` 不再是合法十九键结果。新 Host 码仅 `MODEL_NETWORK_TIMEOUT` / `MODEL_NETWORK_CANCELLED`（`policy()` 臂 `never`/`fix_input`）；其余用已有码。

`dispatchReceiptDigest` = SHA256(UTF8(`prologue-model-network-dispatch-receipt-v1\0`) || FRAME(attemptRef) || FRAME(dispatchFingerprint) || FRAME(outcome))。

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
| 两个focused tests + `FX-ITEM-03-053` | independent oracle、native fake resolver/socket/channel/clock schedule、TS codec/Port parity | 外网、真实key、live smoke、App UI、migration或aggregate release gate；**不得**占用 `FX-ITEM-03-022` |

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

以下 Contract target、preimage、native ledger 与安全闭集与 §0.7 一并构成本页 accepted source。字母页已关半边不得重开。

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

Closed-object rules与ACT-001一致：plain object/ordinary array、exact own enumerable data keys、无extra/symbol/inherited/accessor/proxy/coercion；所有普通对象重建递归freeze；每次seam copy `Uint8Array`并复算digest。`signal`只在JS adapter内注册一次listener，不序列化，不进入preimage；已经aborted时`execute`不得发open command。**本页产品**是 `createTauriModelNetworkHostPort().execute`（十九键 + Channel）。012-H `createModelNetworkHostPrepare().execute` 仍任意输入 `MODEL_INPUT_INVALID`。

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

`WO-ITEM-02-018` 已把下列 capability / command 从 candidate 冻成字面量。产品接线（012-S）、fail-closed HTTP（012-T）、claimed/ambiguous（012-U/V）、Channel 运输（02-030）已关。本页冻三态 send（§0.7）：

| capability | exact command intent | Provider effect |
|---|---|---:|
| `model.network@1` | `model_network_prepare_v1`：closed decode、token/lease/profile存在性与digest预检，返回opaque preparation | 0 |
| `model.network@1` | `model_network_execute_v1`：fence复验、native CAS、token consume、assert、open bounded channel | 0或1 |
| `model.network@1` | `model_network_inspect_v1`：读取同attempt/fingerprint native truth | 0 |
| `model.network@1` | `model_network_cancel_v1`：按dispatch ref中止active engine | 0新dispatch |

Wire仍使用ITEM-02 `{schemaVersion:1,payload}` / `{schemaVersion:1,status:"ok",value}` / typed error envelope。execute 开 channel 后 invoke own keys 恰好 `schemaVersion`/`payload`/`frames`（02-030）。Stream `value` 闭集见 §0.7.5；sequence从0连续递增，duplicate/gap/reorder/unknown/late frame使JS返回unknown/reconcile，不能修复或继续consume。AbortSignal只翻译为一次`cancel` command；listener在open reject、stream终态和caller detach时exact-once移除。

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
4. ITEM-12 assert至少在DNS前、每个connect前、write前执行（token consume 已由 012-V 与 promote 同事务完成）。lease/clock/capability/target/fence任一漂移则新 connect/write=0。P0不跟redirect，所以没有未授权effective target。
5. TLS使用平台trust、hostname/SNI验证和accepted最低版本；禁止invalid-cert/hostname bypass、plaintext downgrade与custom CA input。
6. connect `100..120000`、idle `100..300000`、total `100..1800000` ms，connect/idle均不大于total；全部由Host monotonic clock执行。JS timer只能请求cancel，不能证明not dispatched。
7. response_start status必须`100..599`；只向adapter保留其Contract所需safe header `content-type|retry-after`，每名至多一项；`set-cookie`、auth、server/debug、location等不跨wire。body frame `1..65536` bytes、严格backpressure；body 累计上限 `8388608`；超限fail closed且不truncate成成功。P0 不解码 Content-Encoding。
8. ordinary tests使用in-memory fake resolver/connector/TLS/stream/clock/channel，不监听端口、不查DNS、不访问外网、不读env/keychain。真实smoke另属显式manual/CI gate，不由本WO创建。

## 5. Contract

本节冻结 Contract 控制顺序与错误优先级；与 §0.7 一并构成 accepted source。

### CTR-ITEM-03-061

**Surface：** `createTauriModelNetworkHostPort().execute` 三态 + Channel `value`；Host `model_network.rs` send；additive `open_consumed_provider_auth`。无 public export。无 `PrologueHost` field。无第五 command。012-H 脚本化 execute 仍不可达。

**输入 / 输出：** 十九键见 §0.7.2。八键 invoke=0。invoke own keys 恰好 `schemaVersion`/`payload`/`frames`。合法 + planted Public → `dispatched`（execute `value` 无 body）+ Channel `value` `{schemaVersion,dispatchReceiptRef,sequence,frame}`。`dispatchReceiptRef.id="mndisp:"+attempt_id`。body frame `1..65536`；累计 `8388608`。缺 `frames` 在 DNS 前 fail-closed。`known_not_dispatched`：零 send，仍 drop Channel。

**稳定错误：** 012-V 码 + `MODEL_NETWORK_TARGET_DENIED` + `SANDBOX_LEASE_*` / `SANDBOX_ASSERT_MISMATCH` + `NETWORK_DENIED` / `NETWORK_ENFORCEMENT_UNAVAILABLE` + `MODEL_NETWORK_TIMEOUT` / `MODEL_NETWORK_CANCELLED` + existing `HOST_*`。合法十九键不再 `SEND_CLOSED`。raw DNS/TLS/Authorization 不进 error。

**Mock / 消费方：** `FX-ITEM-03-053`（24 case）。Mock 不能证明 ACL / 外网 / Keychain。after-dispatch cancel inspect-wins。

**版本：** `1`。第五 command / plugin event / Channel 进 payload / 占用 `FX-ITEM-03-022` / 标 12-005 ready 为 breaking。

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
4. native依次做identity/profile/token/lease/effect/fence/target/clock复验→ledger CAS→token consume→**per-touch `assert_active`（DNS 前）**→DNS（planted 或 live）→012-W classify→TLS/HTTP write→Channel frames（§0.7）。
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

### 7.1 Host network oracle（冻结）

**fixtureId `FX-ITEM-03-053`。** 路径 `packages/sdk/test/fixtures/item-03/model-network-host-v1.json`。**不得占用 `FX-ITEM-03-022`**（ACT-019 / `model-public-p0-v1.json`）以及 `035`～`052`。

根键恰好 `concurrencyCases,fixtureId,negativeCases,positiveCases,recoveryCases,schemaVersion`；`schemaVersion=1`；`fixtureId="FX-ITEM-03-053"`。counts 恰好 4 / 10 / 6 / 4。每 case own keys 恰好 `caseId,expected,family,schedule`。`expected.secondRequestCount===0`。fixture 全文不得匹配 `authorization|bearer |x-api-key|api[_-]?key|secret|tokenValue|prompt|responseBody|https://|/Users/`。

冻结 caseId（顺序固定、全局唯一）：

- positive（4）：`NET-POS-openai-planted-public`、`NET-POS-anthropic-planted-public`、`NET-POS-same-fingerprint-replay-zero-second`、`NET-POS-header-names-no-auth-value`
- negative（10）：`NET-NEG-eight-key-invalid`、`NET-NEG-lease-missing`、`NET-NEG-policy-missing`、`NET-NEG-fence-missing`、`NET-NEG-empty-dns`、`NET-NEG-loopback-planted`、`NET-NEG-mixed-public-private`、`NET-NEG-body-digest-mismatch`、`NET-NEG-extra-authorization-header`、`NET-NEG-compatible-route`
- recovery（6）：`NET-REC-assert-fail-zero-write`、`NET-REC-cancel-before-write`、`NET-REC-cancel-after-frame-inspect-wins`、`NET-REC-channel-end-without-response-end`、`NET-REC-late-frame-ignored`、`NET-REC-restart-after-promote-unknown`
- concurrency（4）：`NET-CON-two-execute-one-winner`、`NET-CON-idle-vs-frame`、`NET-CON-cancel-vs-terminal-inspect`、`NET-CON-outstanding-unsent-at-most-one`

`family` ∈ `route|credential|policy|dns|tls|stream|timeout|crash|concurrency`。Oracle 独立复算 digest，以 fake resolver/socket/TLS/clock/channel 计数验收，不 import candidate preimage helper。mutation kills：删 policy assert、允许 redirect、放行 private IP、复用 token、跳 fence、重复 execute、把 unknown 改 not-dispatched、接受 body mutation、泄漏 auth header、JS timer 宣称 timeout。

### 7.2 产品 allowlist

02-030 已把 execute Channel 产品委托本页。本页 **一次** 产品写入恰好：

```text
packages/sdk/src/host/tauri/model-network.ts
packages/sdk/src/host/tauri/bridge.ts
packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
packages/sdk/src/model/ports/model-network-host-port.ts
packages/sdk/test/item-03/model-network-host.test.ts
packages/sdk/test/fixtures/item-03/model-network-host-v1.json
packages/sdk/test/item-03/model-network-ambiguous.test.ts
packages/sdk/test/fixtures/item-03/model-network-ambiguous.v1.json
packages/sdk/test/item-03/model-network-claimed.test.ts
packages/sdk/test/fixtures/item-03/model-network-claimed.v1.json
packages/sdk/test/item-03/model-network-send-closed.test.ts
packages/sdk/test/fixtures/item-03/model-network-send-closed.v1.json
crates/prologue-host-tauri/src/model_network.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/src/secure_content.rs
crates/prologue-host-tauri/tests/item_03_model_network.rs
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
```

`bridge.ts` **只许** execute invoke 增加 sibling `frames`（02-030 字面）。`lib.rs` **只许** execute handler 增加 `frames: Channel`、`handle_model_network` 传入 sandbox/policy/fence/vault、`policy()` 为 `MODEL_NETWORK_TIMEOUT`/`MODEL_NETWORK_CANCELLED` 加臂。`secure_content.rs` **只许** additive `open_consumed_provider_auth`。禁止改 `COMMAND_NAMES` 长度、`default.toml`、ACL toml、`generate_handler!` 臂集（四 network command 已在）、Cargo、012-H `network-host.ts`、roadmap、`check-docs.mjs`。

永久 deny：第五 command；plugin event；`PrologueHost` field；`ring`/`aws-lc-rs`/`reqwest`/`hyper`/`hickory`/`tokio`；origin 进 JS；把 012-V 八键当合法 send；写 P/Q 为 `streaming`/`ended`；durable 加新 status 列；占用 `FX-ITEM-03-022`。

### 7.3 Zero-drift direct argv（accepted gate）

`cwd=/Users/oreal/adeptify-home/repos/prologue`，`CI=1`，`NO_COLOR=1`，exit `0`。

Fixture 形状，timeout 60s：

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const p='packages/sdk/test/fixtures/item-03/model-network-host-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));const g=[['positiveCases',4],['negativeCases',10],['recoveryCases',6],['concurrencyCases',4]];if(x.schemaVersion!==1||x.fixtureId!=='FX-ITEM-03-053'||Object.keys(x).sort().join(',')!=='concurrencyCases,fixtureId,negativeCases,positiveCases,recoveryCases,schemaVersion')process.exit(1);const r=g.flatMap(([k,n])=>{if(!Array.isArray(x[k])||x[k].length!==n)process.exit(1);return x[k]});const ids=r.map(v=>v.caseId);if(new Set(ids).size!==ids.length||/authorization|bearer |x-api-key|api[_-]?key|secret|tokenValue|prompt|responseBody|https?:\\/\\/|\\/Users\\//i.test(JSON.stringify(x)))process.exit(1);for(const v of r){if(!v||typeof v!=='object'||Object.keys(v).sort().join(',')!=='caseId,expected,family,schedule'||!Array.isArray(v.schedule)||!v.expected||v.expected.secondRequestCount!==0)process.exit(1);}"]
```

Vitest focused，timeout 180s：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-03/model-network-host.test.ts","packages/sdk/test/item-03/model-network-ambiguous.test.ts","packages/sdk/test/item-03/model-network-claimed.test.ts","packages/sdk/test/item-03/model-network-send-closed.test.ts"]
```

ES2024 / NodeNext strict TypeScript，timeout 180s：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/host/tauri/model-network.ts","packages/sdk/src/model/ports/model-network-host-port.ts","packages/sdk/test/item-03/model-network-host.test.ts"]
```

Rust focused，timeout 600s：

```json
["cargo","test","--manifest-path","crates/Cargo.toml","--locked","-p","tauri-plugin-prologue-host","--test","item_03_model_network","--","--test-threads=1"]
```

另跑 planted / classify 回归（timeout 600s）：

```json
["cargo","test","--manifest-path","crates/Cargo.toml","--locked","-p","tauri-plugin-prologue-host","--test","item_03_planted_resolver","--test","item_03_network_address","--","--test-threads=1"]
```

```json
["cargo","fmt","--manifest-path","crates/Cargo.toml","--all","--","--check"]
```

```json
["git","diff","--check","--","packages/sdk/src/host/tauri/model-network.ts","packages/sdk/src/host/tauri/bridge.ts","packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts","packages/sdk/src/model/ports/model-network-host-port.ts","packages/sdk/test/item-03/model-network-host.test.ts","packages/sdk/test/fixtures/item-03/model-network-host-v1.json","crates/prologue-host-tauri/src/model_network.rs","crates/prologue-host-tauri/src/lib.rs","crates/prologue-host-tauri/src/secure_content.rs","crates/prologue-host-tauri/tests/item_03_model_network.rs"]
```

```bash
node scripts/check-architecture.mjs --verify-only
```

正向：两 P0 planted Public → `dispatched`、帧 start/body/end、auth **名**在 fake write 中存在、value 不在 fixture。负向：八键 invalid；lease/policy/fence 缺 → 0 write；empty/loopback/mixed → 0 connect。恢复：assert 失败 0 write；cancel-after-frame inspect-wins；`{end:true}` 无 `response_end` → unknown；late-frame 忽略。并发：同一 fingerprint 一 winner；未送出帧 ≤ 1。`COMMAND_NAMES.len()==44`。012-H `network-host.ts` execute 仍恒拒。

## 8. 失败与恢复

失败、崩溃与恢复的逐窗口真相以第6.2节为准；本节定义关闭门和失败时的handoff边界。

只有同时满足以下条件才可关闭：

1. 第0节十二项Blocker按本页 closed 表；012-H 脚本化 execute 仍不可达；12-005 / 04-011 / 05-008 / 10-003 / 03-010 页首未改。
2. §7.2 allowlist 是全部产品 diff；denylist 零修改；无第五 command；44/14 不变。
3. `FX-ITEM-03-053` exact 24 cases 通过；独立 oracle 不 import candidate preimage helper。
4. prepare Provider effect=0；same attempt/fingerprint request 至多 1；replay/inspect/cancel/restart second request=0。
5. per-touch 在 DNS 前及每个 connect/write 前调已有 `assert_active`。
6. 普通测试 0 外网、0 监听端口、0 live getaddrinfo、0 真实 Keychain 依赖（测试走 planted + FakeConnector）。
7. Channel sequence / 64KiB / late-frame / inspect-wins cancel 与 Abort listener cleanup exact。
8. crash 后 durable `dispatching_ambiguous` 无 engine → unknown，不重发。
9. secret/authorization/endpoint/raw body/DNS/TLS cause 在 public error/log/fixture 零命中。
10. 第7.3节命令 exact exit 0。

若实现需要改变public/internal Port、Host command/ACL、route/auth profile、request/guard/dispatch preimage、native ledger、timeout/cancel/stream状态机、error precedence或文件owner，立即停止。报告exact symbol/case、唯一owner、最小source修订和解锁条件；不得在ACT-012顺手修改上游。

Handoff只包含scoped Git diff、六个命令结果和未决问题清单；不创建附属交付目录、证据manifest或旁路状态文件。

## 9. 开工顺序

1. 本页已 `ready/ready`。执行者按 §0.7 与 §7.2 写产品。不得等 12-005 / 04-011 / 05-008 / 10-003 / 03-010。
2. 先收窄十九键 + Channel 开结果，再接线 planted DNS（assert 之后），再 FakeConnector write + frames，最后生产 live resolver（测试不调用）。
3. 更新 012-V/U/T 回归：八/七/六键 `MODEL_INPUT_INVALID` invoke=0。
4. 跑 §7.3。不得改 roadmap。不得新建 `012-Z`。
