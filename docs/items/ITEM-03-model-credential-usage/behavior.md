# ITEM-03 Model Credential Usage Behavior

Behavior version：`1.0.0-rc.1`。

| Behavior ID | 类别 | 场景 | 可观察结果 / oracle |
|---|---|---|---|
| BEH-ITEM-03-001 | Happy path | 注册 adapter/credential/model，按 exact resolution 流式调用 | ITEM-04 Operation/Attempt 收到有序 canonical events、typed result、usage/resource refs 和冻结 receipt |
| BEH-ITEM-03-002 | Resolve deny | purpose 多匹配、disabled/stale 或缺 capability | dispatch fence 前失败；不任选、不 silent latest、不降级 structured mode |
| BEH-ITEM-03-003 | Credential/network deny | credential unavailable/reauth 或 ITEM-12 拒绝/未安装 enforcement | adapter/network Host 未 dispatch；安全错误带 recovery，不泄漏存在性/secret |
| BEH-ITEM-03-004 | Structured output | native unsupported 或 syntax/schema/semantic failure | 前者零请求；后者 Attempt failed，raw output 仅可成为受控 ResultResource evidence，不返回 typed object |
| BEH-ITEM-03-005 | Cancel / timeout | connect、idle、total timeout 或 cancel 与终帧竞争 | 只一个 terminal transition；Host abort；late frames 丢弃并追加安全审计 event ref |
| BEH-ITEM-03-006 | Idempotency | 相同 key/fingerprint 重复 start；同 key 异 fingerprint | 前者 join/replay 且 provider call count 不增；后者 conflict 且零新 dispatch |
| BEH-ITEM-03-007 | Crash / recovery | dispatch fence 后、terminal commit 前崩溃 | Attempt unknown、Operation reconciliation_required；不自动创建第二计费请求 |
| BEH-ITEM-03-008 | Explicit retry / P1 failover | caller retry 或 enabled policy 的 eligible failure | 每次新 Attempt + resolution receipt；旧 error/usage 保留；预算不足不 dispatch |
| BEH-ITEM-03-009 | Concurrency | replace/delete credential 或 update model 与冻结调用并发 | 新调用解析新 revision；已 dispatch 只使用冻结 Host handle/receipt，不换 secret/model |
| BEH-ITEM-03-010 | Usage | provider missing token/cost 或 ledger write transient failure | immutable receipt 标 estimated/unknown；Operation 不因 analytics 写失败而改写终态 |
| BEH-ITEM-03-011 | Redaction | raw error/frame 含 auth header、prompt、response 或 endpoint secret | public event/error/log 只含 stable code、exact refs、causeRef；fixture 原文不可检索 |
| BEH-ITEM-03-012 | Mock parity | scripted adapter 注入同 frame/race/error | production parser 与 Mock 产生同 event/state/error；Mock 不声称真实 network/secret safety |
| BEH-ITEM-03-013 | Owner boundary | direct consumer、Function、Agent 同时调用模型 | 三者汇入同 ModelCall application service 与 ITEM-04 Operation owner，无 raw-call escape hatch |
| BEH-ITEM-03-014 | Product/UI boundary | ITEM-27/30/四消费者携带产品 metadata，App 构建 model picker/diagnostic/fallback/status view | metadata 只能成为 bounded tags/opaque app ref；UI 由 ITEM-27 view profile + immutable model/status snapshots 组合；产品 entity/route/dialog/schema 不进入 Model/Credential/Usage domain |
| BEH-ITEM-03-015 | Model availability | 并行刷新多个 exact Model，单个 provider/credential/source 失败 | 每项独立投影 `ready/missing/disabled/error/unknown`；成功项保留；unknown 不当 ready；无 UI route |
| BEH-ITEM-03-016 | Model diagnostic | fixed minimal probe success/deny/timeout/cancel/crash/replay | 走 ITEM-12 + normal Operation；durable safe receipt/history；unknown side effect 不自动重发 |
| BEH-ITEM-03-017 | Explicit fallback | retryable canonical failure 产生候选，catalog/permission 在确认前变化 | 只建议 exact ready revisions；必须显式 confirm 并重验；stale/unauthorized deny；旧 Operation 不变，dispatch=0 |
| BEH-ITEM-03-018 | Usage budget | reported/estimated/unknown receipts 与 proposed maximum 达到边界 | aggregate 单调且 refs exact；limit 在 dispatch 前 deny；unknown 按 `fail_closed` 或 `allow_with_warning`，从不视为 0 |
| BEH-ITEM-03-019 | Local/custom endpoint（P1） | public HTTPS、loopback HTTP(S)、private non-loopback、userinfo/header、DNS/redirect rebinding、endpoint revision drift、Host unavailable | 仅 public HTTPS与 connect-time verified loopback 可生成 opaque endpoint/binding；其余 dispatch=0；exact endpoint drift/unavailable fail closed且不回退 provider default；error无 locator secret/body |
| BEH-ITEM-03-020 | Usage detail/query split（P1） | P0 receipt append 与 P1 time/model/provider list/summarize 分别失败、分页、cursor drift、concurrent new receipt | receipt truth/Attempt终态不受 query failure影响；snapshot cursor稳定且漂移显式；P0 facade 无 UsageApi；P1 projection only、重复 query 无写入 |

## 实现期 failure 与 handoff 行为

- Adapter partial implementation 不可注册；fixture mismatch 只回退对应 adapter，不改 canonical types。
- Credential Host write outcome unknown 必须按 idempotency inspect；不得重复写 secret。delete/key destruction 后只补 cleanup，不可回滚 secret。
- Model/credential admin partial commit 依 ITEM-06 receipt；call partial commit 依 ITEM-04 Attempt fence；无 durable evidence即 reconcile。
- 发现 Provider 需要公共 raw type、ModelCall 需要第二 Operation/Event owner、secret read、隐式 failover 或 network bypass 时停止并 contract-review。
- Handoff 缺 call-count、race matrix、usage provenance、secret scan、Host enforcement、API diff 或 unresolved 非空，reviewer 必须拒绝。
