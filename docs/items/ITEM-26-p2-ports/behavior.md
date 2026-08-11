# ITEM-26 P2 Ports 行为

以下行为由 conformance fake 验证；不代表已实现 production capability。

### BEH-ITEM-26-001 — happy path

Given 一个测试专用、声明完整 capability/attestation 的 fake adapter
When 通过 port 执行握手与一次操作
Then 返回 exact refs、requested/effective receipt 和 bounded result；V1 production composition 仍报告 unavailable。

### BEH-ITEM-26-002 — validation / deny

Given attestation 无效、scope/grant 越界、worktree 越 root、UI-control observation 过期或 plugin digest 不符
When port 校验
Then dispatch 前返回稳定 deny/validation 错误，远端声明不能覆盖本地 hard deny。

### BEH-ITEM-26-003 — cancel / timeout

Given remote operation 已开始
When caller 取消或 deadline 到达
Then 传播 cancel 并等待有界 receipt；无法确认远端结果时标 P2_RECONCILIATION_REQUIRED，不声称 remote side effect 已撤销。

### BEH-ITEM-26-004 — idempotency

Given 同一 scope、动作和 idempotencyKey 重试
When 输入指纹一致
Then adapter 返回原 receipt；指纹不同拒绝。Feed poll 还按 source+cursor 去重，grant 按 exact revision CAS。

### BEH-ITEM-26-005 — crash / recovery

Given dispatch 后本地进程或远端 session 丢失
When 重建连接
Then 使用 opaque session/effect receipt 对账；无证明时保持 unknown/reconciliation_required，禁止自动重建 worktree、重做 UI-control action、重复 grant 或安装。

### BEH-ITEM-26-006 — concurrency

Given 并发 grant/revoke、worktree mutation、feed poll 或 remote plugin update
When revision/lease 竞争
Then 单 writer/CAS 决出一个提交者，其余返回冲突；共享 context 维持 owner 与 authored/overheard attribution。

### BEH-ITEM-26-007 — redaction

Given远端 receipt、屏幕帧、feed、共享上下文或 plugin metadata 含 secret/个人数据
When 发事件/错误
Then 只保留 refs、capability、region、hash、大小和 redaction marker；凭证、屏幕正文、消息正文、下载 URL token 不出现。

### BEH-ITEM-26-008 — unavailable boundary

Given V1 Runtime 未装配任何 P2 production adapter
When consumer 请求 cloud sandbox、worktree、remote UI-control、多人 scope、Feed 或 App-owned P2 ecosystem Catalog adapter
Then 返回 P2_CAPABILITY_UNAVAILABLE，零外部副作用，且不得选择 test fake 或其他 adapter 静默 fallback。

### BEH-ITEM-26-009 — remote sandbox lifecycle

Given fake attestation/region/egress 不满足本地 requirement，When prepare/start，Then start count=0。Given已 start 后 local crash/TTL，When recover/destroy，Then先 status/receipt 对账；未知 remote execution 保持 reconciliation，collect 只返回有界 refs，credential/bundle正文不出现在事件。

### BEH-ITEM-26-010 — worktree merge/cleanup

Given base 漂移、root 越权或 checkpoint 缺失，When prepareMerge，Then零 merge。Given merge dispatch 后断线，Then对账 fingerprint/receipt，不重复 merge；destroy unknown 明示 cleanup pending，不把物理删除误报完成。

### BEH-ITEM-26-011 — remote UI-control conformance

Given remote adapter 声明 ITEM-31 conformance，When observe/prepareAction/execute/status/cancel/close，Then typed action、policy/effect/redaction/stale/reconcile oracle 与 ITEM-31 完全相同，只额外返回 attestation/region/data-residency/opaque session receipt。Given action intent 后 observation/viewport/target 变化，When execute，Then stale deny且input event count=0；pointer/text action已 dispatch 但 receipt 丢失时进入 reconciliation_required，不重放，frame/tree/input正文只存受限 resource。任何第二 action union、local approval bypass 或 silent fallback 都使 conformance 失败。

### BEH-ITEM-26-012 — collaboration identity/grant/context

Given伪造 subject、grantor 无权限、delegation 扩大 scope 或 revoked member，When invite/grant/read/append，Then fail closed且不存在共享写。Given authored/quoted/overheard 混合 context，Then attribution/visibility/retention 保持，消费者不能把 overheard 冒充 authored instruction。

### BEH-ITEM-26-013 — Feed at-least-once/cursor

Given poll 重复 batch、same id new digest、cursor expiry 与 subscriber overflow，When poll/subscribe/ack，Then旧 digest 去重、新 digest 成 revision、expiry/gap 显式返回；poll 不自动 ack，ack replay只有一个 receipt，正文不上 event。

### BEH-ITEM-26-014 — External/Local Agent connector grant

Given `NX-LA-001..008` 类connector声明files/command/network/credential能力，When ITEM-17 prepareConnect/Grant，Then每类能力与parent/Host/policy逐项求交并产生typed receipt；伪attestation、root/path扩大、raw credential/shell或未审批capability在connect/invoke前拒绝。Giveninvoke已dispatch后session loss，Thenstatus/reconcile、自动第二次invoke=0，父只收summary/resource refs无raw transcript。

### BEH-ITEM-26-015 — typed destination outbound

Givendestination address/payload/template改变、redaction block或adapter未声明kind，Whenprepare/dispatch，Then零remote call。Givenprovider已接收但receipt丢失，Thenoutbound effect reconciliation-required且不自动重发；cancel不把已送达误报撤回，event/audit无address token/body/secret。

### BEH-ITEM-26-016 — remote sync cursor/conflict/device

Givenlocal ITEM-04 history离线可读，When无Sync adapter，Thenreplay/export仍成功且network=0。Givenfuture adapter发生cursor expiry、same-record divergence、delete-update、schema drift或device revoke，Whenpull/push/resolve，Then显式gap/conflict/rebootstrap或deny，不silent LWW；pull未验证不写local truth，push unknown不重发，审计固定device/owner/range/digest refs。

### BEH-ITEM-26-017 — Nexus feature closure / no product shell

Given Nexus `NX-LA-*`、`NX-DST-*`、`NX-SYN-*`、`NX-PLG/FED` exact feature evidence，When生成disposition/port conformance，Thengeneric connector/outbound/sync/plugin/feed机制各有唯一CTR/BEH owner，N/A/退役不能直接drop；UI/Settings/account/channel/page/copy/产品DTO明确排除。每个non-drop exact feature须映射具体CTR/BEH，prefix/range只作本行为说明、不能替代248项逐ID manifest。

### BEH-ITEM-26-018 — execution-location handoff single-active

Given 当前 local Run 具有 committed checkpoint、opaque context/resource refs 与 exact execution-location receipt，When prepare/commit 到 remote/harness，Then先暂停新 dispatch、验证 target capability/attestation/data residency，再以 CAS 生成唯一新 location receipt；旧位置停止后目标才可 continuation。active Turn、Pending/grant/secret/root、executable attachment 与 dispatching/unknown Effect 均不迁移。Given 任一边崩溃而无法证明旧位置已停或目标未启，When recover，Then两边自动 continue count=0、Run=`reconciliation-required`；P2 未装配时返回 structured unavailable 且当前 local Run/revision 不变。
