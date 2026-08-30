# ITEM-29 Session Delivery Behavior

Behavior version：`1.0.0-draft.1`。以下场景是关闭 Item 的最小行为集，Runtime 与 Mock 必须运行同一套 reducer / error expectation；Host/transport 才能保证的 durability 必须单独验收。

## 行为表

### BEH-ITEM-29-001 — 正常通知与请求回复

给定同 OwnerScope 的有效 source / recipient、允许的 policy 与可用 local durable transport，`notify` 依次记录 `queued → dispatching → delivered`；`request` 投递后由 recipient `accept`，再由 `respond` 原子创建反向 `response` 并把 request 置为 `responded`。回复继承 correlationId、设置 `replyTo`，且两个 receipt 都可按 exact ref 查询。

### BEH-ITEM-29-002 — 输入验证与有界正文

unknown kind、非 exact ref、跨 owner、source/recipient 不存在、非法 TTL、重复 batch recipient、超过 fan-out ceiling、超过 derived hop ceiling、lineage 重复 source→recipient edge 或 inline 超过 16 KiB 在 durable write 前失败。caller 伪造 parent/source lineage 同样拒绝。大正文的正确路径是先写 ResultResource 再发送 ref；validator 不截断、不落半条 journal，也不把正文放入错误。

`WO-ITEM-29-001-A` 已验收 Domain shape：kind × body/inject 互斥、16 KiB / labels 界、inject 1..64。hop / TTL / fingerprint / journal 仍归 001 整页。

`WO-ITEM-29-001-B` 已验收 Domain 边表：queued→dispatching|cancelled|expired，dispatching→delivered|rejected|cancelled|reconciliation_required，delivered→accepted|rejected|cancelled|expired，accepted→responded|rejected|cancelled|expired；`accepted`/`responded` 仅 `request|handoff`。inject receipt / hop / journal 仍归 001/013。

`WO-ITEM-29-001-ENDPOINT` 已验收 `DeliveryEndpoint` 信封：`session|agent-run` + ExactRef。未知 kind extra 为 `DELIVERY_INVALID`。坏 ref 为 `DELIVERY_REF_INVALID`。不解 hop / fingerprint。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-29-016`。

`WO-ITEM-29-001-CORE` 只证明 envelope 核心信封：闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId }`。必须抽出 `{ endpoint: source }` 与 `{ endpoint: recipient }` 调用 ENDPOINT。不得把 `owner` / `hopCount` 喂给 ENDPOINT。ENDPOINT 合法一键缺 CORE 为 `DELIVERY_INVALID`。`schemaVersion` leftover 钉数字 `1`。`deliveryRef` leftover 钉 ExactRef `"delivery"`。`owner` leftover 钉 identity `{ appId, ownerSubjectId }`。`correlationId` leftover 钉 identity。`hopCount` / `createdAt` / `kind` / `body` extra。不解 hop 派生 / fingerprint / persist。不发明 `DELIVERY_ENVELOPE_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-29-017`。

`WO-ITEM-29-001-ENVELOPE` 已验收 envelope draft 信封：根允许 CORE 六键 + `kind` + `body` + `injectedItems`。必须抽出 CORE 六键。必须抽出 `{ kind, body? injectedItems? }` 调用 001-A。不得把 `kind`/`body` 喂给 CORE。不得把 `owner` 喂给 001-A。CORE 合法六键缺 `kind` 为 `DELIVERY_INVALID`。001-A 合法 shape 缺 CORE 为 `DELIVERY_INVALID`。`hopCount` / `createdAt` / `context` / `labels` extra。不解 hop 派生 / fingerprint / persist。不发明 `DELIVERY_ENVELOPE_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-29-018`。

`WO-ITEM-29-001-SNAPSHOT` 已验收 snapshot 核心信封：闭集 `{ envelope, state, revision }`。必须抽出 `envelope` 调用 ENVELOPE。不得把 `state`/`revision` 喂给 ENVELOPE。ENVELOPE 合法 draft 缺 `state` 为 `DELIVERY_INVALID`。`state` leftover 钉九字面。`revision` leftover 钉正整数非 `-0`。`dispatchAttempt` extra。不解 hop / fingerprint / persist。不发明 `DELIVERY_SNAPSHOT_INVALID`。不另建 classify。不得把 001 整页标 ready。fixture `FX-ITEM-29-019`。

`WO-ITEM-29-001-MUTATION` 已验收 mutation receipt 信封：闭集 `{ schemaVersion, snapshot, replayed }`。必须抽出 SNAPSHOT 三键。`schemaVersion` leftover 钉数字 `1`。`replayed` leftover 钉 boolean。`commandFingerprint` / `eventRefs` extra。不解 hop / fingerprint digest / persist。不调用 ENVELOPE / CORE。不发明 `DELIVERY_RECEIPT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-29-020`。

`WO-ITEM-29-001-TIME` 已验收 envelope createdAt 信封：闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt }`。必须抽出 CORE 六键。不得把 `createdAt` 喂给 CORE。CORE 合法六键缺 `createdAt` 为 `DELIVERY_INVALID`。`createdAt` leftover 钉 identity。`expiresAt` / `hopCount` extra。不解 Date / hop 派生 / persist。不调用 ENVELOPE。不发明 `DELIVERY_TIME_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-29-021`。

`WO-ITEM-29-001-TTL` 已验收 envelope expiresAt 信封：闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt }`。必须抽出 TIME 七键。不得把 `expiresAt` 喂给 TIME。TIME 合法七键缺 `expiresAt` 为 `DELIVERY_INVALID`。`expiresAt` leftover 钉 identity。`hopCount` extra。不解 Date / hop 派生 / persist。不调用 CORE / ENVELOPE。不发明 `DELIVERY_TTL_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-29-022`。

`WO-ITEM-29-001-SEAL` 已验收 timed shape 信封：根允许 TTL 八键 + `kind` + `body` + `injectedItems`。必须抽出 TTL 八键。必须抽出 `{ kind, body? injectedItems? }` 调用 001-A。不得把 `kind`/`body` 喂给 TTL。不得把 TTL 八键喂给 001-A。TTL 合法八键缺 `kind` 为 `DELIVERY_INVALID`。ENVELOPE 合法 draft 缺 `createdAt`/`expiresAt` 为 `DELIVERY_INVALID`。`hopCount` / `context` extra。不解 Date / hop 派生 / persist。不调用 ENVELOPE / CORE / TIME。不发明 `DELIVERY_ENVELOPE_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-29-023`。

`WO-ITEM-29-001-SPAN` 已验收 timed snapshot 信封：闭集 `{ envelope, state, revision }`。必须抽出 `envelope` 调用 SEAL。必须抽出 SNAPSHOT 三键且 envelope 只含 ENVELOPE 子集。不得把 `createdAt`/`expiresAt` 喂给 SNAPSHOT。SNAPSHOT 合法三键（ENVELOPE envelope）为本刀 `DELIVERY_INVALID`。SEAL 合法 envelope 作为根为本刀 `DELIVERY_INVALID`。`dispatchAttempt` extra。不解 Date / hop 派生 / persist。不调用 ENVELOPE / CORE / TIME / TTL。不发明 `DELIVERY_SNAPSHOT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-29-024`。

`WO-ITEM-29-001-APPLY` 已验收 timed mutation receipt 信封：闭集 `{ schemaVersion, snapshot, replayed }`。必须抽出 `snapshot` 调用 SPAN。必须抽出 MUTATION 三键且 snapshot 只含 SNAPSHOT 子集。不得把 `createdAt`/`expiresAt` 喂给 MUTATION。MUTATION 合法三键（SNAPSHOT envelope）为本刀 `DELIVERY_INVALID`。SPAN 合法三键作为根为本刀 `DELIVERY_INVALID`。`commandFingerprint` extra。不解 Date / hop 派生 / persist。不调用 SNAPSHOT / ENVELOPE / SEAL。不发明 `DELIVERY_RECEIPT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-29-025`。

`WO-ITEM-29-001-CAS` 已验收 timed mutation receipt beforeRevision 信封：闭集 `{ schemaVersion, snapshot, replayed, beforeRevision }`。必须抽出 APPLY 三键。不得把 `beforeRevision` 喂给 APPLY。APPLY 合法三键缺 `beforeRevision` 为 `DELIVERY_INVALID`。`beforeRevision` leftover 钉正整数非 `-0`。`commandFingerprint` extra。不解 Date / hop 派生 / persist。不调用 SPAN / MUTATION / SNAPSHOT / SEAL。不发明 `DELIVERY_CAS_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-29-026`。

`WO-ITEM-29-001-TERM` 已验收 timed snapshot terminalReceiptRef 信封：闭集 `{ envelope, state, revision, terminalReceiptRef }`。必须抽出 SPAN 三键。不得把 `terminalReceiptRef` 喂给 SPAN。SPAN 合法三键缺 `terminalReceiptRef` 为 `DELIVERY_INVALID`。`terminalReceiptRef` leftover 钉 ExactRef `"delivery-receipt"`。`dispatchAttempt` / `responseRef` extra。不解 Date / hop 派生 / persist / dispatchAttempt。不调用 SNAPSHOT / SEAL / APPLY / CAS。不发明 `DELIVERY_TERMINAL_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-29-027`。

`WO-ITEM-29-001-REPLY` 已验收 timed snapshot responseRef 信封：闭集 `{ envelope, state, revision, terminalReceiptRef, responseRef }`。必须抽出 TERM 四键。不得把 `responseRef` 喂给 TERM。TERM 合法四键缺 `responseRef` 为 `DELIVERY_INVALID`。`responseRef` leftover 钉 ExactRef `"delivery"`。`dispatchAttempt` extra。不解 Date / hop 派生 / persist / dispatchAttempt。不调用 SPAN / SNAPSHOT / SEAL / APPLY / CAS。不发明 `DELIVERY_REPLY_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-29-028`。

`WO-ITEM-29-001-LINK` 已验收 envelope replyTo 信封：闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, replyTo }`。必须抽出 TTL 八键。不得把 `replyTo` 喂给 TTL。TTL 合法八键缺 `replyTo` 为 `DELIVERY_INVALID`。`replyTo` leftover 钉 ExactRef `"delivery"`。`hopCount` / `parentDeliveryRef` extra。不解 Date / hop 派生 / persist。不调用 TIME / CORE / SEAL / ENVELOPE / REPLY。不发明 `DELIVERY_LINK_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-29-029`。

`WO-ITEM-29-001-PARENT` 已验收 envelope parentDeliveryRef 信封：闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, parentDeliveryRef }`。必须抽出 TTL 八键。不得把 `parentDeliveryRef` 喂给 TTL。TTL 合法八键缺 `parentDeliveryRef` 为 `DELIVERY_INVALID`。LINK 合法九键对本刀非法。本刀合法九键对 LINK 非法。`parentDeliveryRef` leftover 钉 ExactRef `"delivery"`。`hopCount` / `replyTo` extra。`replyTo` 仍为本刀 extra。JOIN 抽出 LINK，不是 wrapping PARENT leftover-pin replyTo。不解 Date / hop 派生 / persist。不调用 LINK / TIME / CORE / SEAL / ENVELOPE / REPLY。不发明 `DELIVERY_PARENT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-29-030`。

`WO-ITEM-29-001-JOIN` 冻结 envelope LINK+parentDeliveryRef 信封：闭集 LINK 九键 + `parentDeliveryRef`。必须抽出 LINK 九键调用 `validateDeliveryEnvelopeLinkV1`。不得把 `parentDeliveryRef` 喂给 LINK。LINK 合法九键缺 `parentDeliveryRef` 为 `DELIVERY_INVALID`。本刀合法十键对 LINK 非法。PARENT 合法九键对本刀非法。SEAL 合法 timed shape 对本刀非法。`parentDeliveryRef` leftover 钉 ExactRef `"delivery"`。PARENT 已 leftover 钉 TTL+parentDeliveryRef 兄弟信封；JOIN 是 LINK 九键 + parentDeliveryRef。`hopCount` extra。缺 `parentDeliveryRef` 不得退回 LINK。不解 Date / hop 派生 / persist。不调用 PARENT / TTL / TIME / CORE / SEAL / ENVELOPE / REPLY / SNAPSHOT / kernel `validateExactRef`。不发明 `DELIVERY_JOIN_INVALID` / `DELIVERY_PARENT_INVALID` / `DELIVERY_LINK_INVALID`。禁止 wrapping SEAL leftover-pin parentDeliveryRef。禁止 wrapping PARENT leftover-pin replyTo。禁止 dual-required。不得 leftover 钉 hopCount / digest / Date / persist。不得把 001 整页标 ready。fixture `FX-ITEM-29-034`。

`WO-ITEM-29-001-ATTEMPT` 已验收 timed snapshot dispatchAttempt 信封：闭集 SPAN 三键 + `dispatchAttempt`。必须抽出 SPAN 三键。`dispatchAttempt` leftover 钉整数 `0..2147483647` 非 `-0`（`0` 合法）。`terminalReceiptRef` leftover 已由 001-CLAIM 领取。`responseRef` extra 仍为本刀 extra；wrapping leftover 已由 001-TIE 领取。SPAN 合法三键对本刀非法。本刀合法四键对 SPAN 非法。TERM 合法四键对本刀非法。缺 `dispatchAttempt` 不得退回 SPAN。不解 Date / hop 派生 / persist。不调用 TERM / REPLY / SEAL / SNAPSHOT。不发明 `DELIVERY_ATTEMPT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-29-031`。

`WO-ITEM-29-001-CLAIM` 已验收 timed snapshot ATTEMPT+terminalReceiptRef 信封：闭集 ATTEMPT 四键 + `terminalReceiptRef`。必须抽出 ATTEMPT 四键。`terminalReceiptRef` leftover 钉 ExactRef `"delivery-receipt"`。`responseRef` leftover 已由 001-ACK 领取。ATTEMPT 合法四键对本刀非法。本刀合法五键对 ATTEMPT 非法。TERM 合法四键对本刀非法。缺 `terminalReceiptRef` 不得退回 ATTEMPT。不解 Date / hop 派生 / persist。不调用 TERM / REPLY / SPAN / SEAL / SNAPSHOT。不发明 `DELIVERY_CLAIM_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-29-032`。

`WO-ITEM-29-001-ACK` 已验收 timed snapshot CLAIM+responseRef 信封：闭集 CLAIM 五键 + `responseRef`。必须抽出 CLAIM 五键。`responseRef` leftover 钉 ExactRef `"delivery"`。CLAIM 合法五键对本刀非法。本刀合法六键对 CLAIM 非法。REPLY 合法五键对本刀非法。缺 `responseRef` 不得退回 CLAIM。不解 Date / hop 派生 / persist。不调用 REPLY / TERM / ATTEMPT / SPAN / SEAL / SNAPSHOT。不发明 `DELIVERY_ACK_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-29-033`。

`WO-ITEM-29-001-TIE` 冻结 timed snapshot ATTEMPT+responseRef 信封：闭集 ATTEMPT 四键 + `responseRef`。必须抽出 ATTEMPT 四键调用 `validateDeliverySnapshotAttemptV1`。不得把 `responseRef` 喂给 ATTEMPT。ATTEMPT 合法四键缺 `responseRef` 为 `DELIVERY_INVALID`。本刀合法五键对 ATTEMPT 非法。ACK 合法六键对本刀非法。CLAIM 合法五键对本刀非法。REPLY 合法五键对本刀非法。`responseRef` leftover 钉 ExactRef `"delivery"`。REPLY 已 leftover 钉 TERM+responseRef 兄弟信封；TIE 抽出 ATTEMPT，不是 wrapping REPLY leftover-pin dispatchAttempt。不是 wrapping CLAIM leftover-pin responseRef（ACK 另一闭集，不得重冻 ACK）。`terminalReceiptRef` extra。缺 `responseRef` 不得退回 ATTEMPT。不解 Date / hop 派生 / persist。不调用 ACK / CLAIM / REPLY / TERM / SPAN / TIME / CORE / JOIN envelope / kernel `validateExactRef`。不发明 `DELIVERY_TIE_INVALID` / `DELIVERY_ACK_INVALID` / `DELIVERY_CLAIM_INVALID` / `DELIVERY_REPLY_INVALID`。禁止 wrapping ATTEMPT leftover-pin terminalReceiptRef。禁止 wrapping CLAIM leftover-pin responseRef。禁止 wrapping PARENT leftover-pin replyTo。禁止 wrapping ACK leftover-pin hopCount。禁止 wrapping 29-JOIN leftover-pin hopCount/fingerprint/persist。禁止 dual-required。不得 leftover 钉 hopCount / digest / Date / persist / context / labels / terminalReceiptRef。不得把 001 整页标 ready。fixture `FX-ITEM-29-035`。

`WO-ITEM-29-001-CTX` 冻结 envelope JOIN+context nested labels 信封：闭集 JOIN 十键 + `context`。必须抽出 JOIN 十键调用 `validateDeliveryEnvelopeJoinV1`。不得把 `context` 喂给 JOIN。JOIN 合法十键缺 `context` 为 `DELIVERY_INVALID`。本刀合法十一键对 JOIN 非法。`context` leftover 钉闭集 `{ labels }`。`labels` leftover 钉最多 16 项；key UTF-8 `1..64`；value UTF-8 `1..256`；无 NUL / unpaired surrogate。空 `labels:{}` 合法。缺 `context` 不得退回 JOIN。缺 `parentDeliveryRef` 不得 wrapping JOIN leftover-pin context。TIE 合法五键对本刀非法。不解 Date / hop 派生 / persist。不调用 LINK / PARENT / TTL / TIE / kernel `validateExactRef`。不发明 `DELIVERY_CONTEXT_INVALID` / `DELIVERY_LABEL_INVALID` / `DELIVERY_JOIN_INVALID`。禁止 wrapping JOIN leftover-pin parentDeliveryRef。禁止 wrapping TIE leftover-pin context/labels。禁止 dual-required。不得 leftover 钉 hopCount / digest / persist / extra refs 数组。不得把 001 整页标 ready。fixture `FX-ITEM-29-036`。

### BEH-ITEM-29-018 — JOIN+context nested labels leftover-pin

Given JOIN 合法十键 + `context.labels` identity，When `validateDeliveryEnvelopeContextV1`，Then frozen 十一键。Given 缺 `context` 或 extra `persist` / `hopCount` / nested `operationRefs`，Then `DELIVERY_INVALID`。Host command 增量=0。

### BEH-ITEM-29-003 — 权限与 context narrowing

发送前用 canonical envelope fingerprint 求值；deny 直接失败，ask 停在未 dispatch 的 prepared 边界。即使 source 可读某 ResultResource，recipient 无权读取时也不得把该 ref 投递为可访问 context。prompt、label 或 delivery kind 不能扩大 mode、sandbox、budget 或 Host capability。

### BEH-ITEM-29-004 — 幂等 replay 与 key 冲突

相同 idempotency key + 相同 fingerprint 返回原 receipt，状态和 dispatchAttempt 不增加；相同 key + 不同 body/ref/TTL/recipient 返回 `IDEMPOTENCY_CONFLICT`。重启后结论保持一致。batch replay 返回原有、稳定排序的全部 receipt，不产生部分新增。

### BEH-ITEM-29-005 — 并发 accept / reject / respond

两个 recipient worker 对同一 revision 竞争时只允许一个 CAS 成功。并发两次 respond 只创建一个 response；输家得到 `DELIVERY_ALREADY_RESPONDED` 或 revision conflict，并可读取赢家 receipt。accept 与 cancel、respond 与 expire 同样由 journal 顺序唯一裁决。

### BEH-ITEM-29-006 — 取消、超时与 late response

queued/delivered/accepted request 可以由合法 requester 请求取消；到 `expiresAt` 后 runtime 以虚拟时钟执行 expire。若 cancel/expire 先 commit，后到 response 被拒绝并作为 late-response diagnostic 关联原 ref，不能复活请求或继续 Agent Run；若 response 先 commit，取消返回 terminal replay。AbortSignal 只取消等待和未 dispatch 工作，不伪造已 dispatch effect 被撤销。

### BEH-ITEM-29-007 — dispatch crash windows

崩溃发生在 journal commit 前时重启后无 Delivery；commit 后、claim 前由新 worker claim；claim 后、transport 调用前可在 lease fencing 后安全重试；transport 调用后但 durable receipt 前结果未知时进入 `reconciliation_required`。没有外部证据时禁止自动重发或标记 delivered。

### BEH-ITEM-29-008 — atomic response crash windows

崩溃发生在 `appendResponseAtomically` 前时 request 保持 accepted 且无 response；transaction commit 后无论 caller 是否收到返回，重试都回放原两份 receipt。存储中绝不出现 response 已存在但 request 仍 accepted，或 request responded 却缺少 responseRef 的可见快照。

### BEH-ITEM-29-009 — subscription、backpressure 与恢复

subscriber 从有效 cursor 收到按 delivery journal sequence 排序的 bounded events。慢消费者超过 buffer 时得到显式 overflow/gap error 与可恢复 cursor；不能静默丢事件或把正文塞入补偿 event。取消 subscription 后停止拉取，但不修改 delivery 生命周期。

### BEH-ITEM-29-010 — security / privacy fail-closed

envelope、event、error 与 diagnostic export 对 secret、credential、raw prompt/reasoning、任意本机路径和资源正文运行 deny-by-default redaction probe。Policy/Host/repository capability 不可用时相关动作失败；JS fake 不能生成 Host enforcement 或 remote durability receipt。

### BEH-ITEM-29-011 — Mock parity 与 capability truthfulness

Runtime 与 `createDeliveryTestKit` 对 validation、fingerprint、状态转换、幂等、cursor 和错误码输出一致。默认 test kit 仅声明 in-memory/local capability；只有显式注入 crash-capable durable fake 时才运行 restart 声明，永不把 Mock 结果冒充 OS/remote transport 证据。

### BEH-ITEM-29-012 — Flyleaf-shaped consumer 与遗留迁移

consumer 通过公开 facade 发 request/handoff、订阅 safe progress、响应或取消，并在进程重启后用 exact deliveryRef/cursor 恢复；不得 deep import 或直接写 TaskBoard。ITEM-30 的 Nexus/Flyleaf adapter 必须把 legacy identity/state 显式映射到 `CTR-ITEM-29-012`；未知、含糊或 latest-only ref 以 migration error 失败，不能静默选择目标。

### BEH-ITEM-29-013 — TaskBoard / Agent 单写 owner

Delivery 完成只发布 receipt/event。若业务需要更新 TaskBoard 或继续 Agent Run，consumer 分别调用 ITEM-09 / ITEM-08 的公开 command，并携带 delivery receipt 作为 evidence。projection 更新失败不回滚已提交 delivery，也不允许 DeliveryRepository 代写；恢复器可凭相同 idempotency key 重放 consumer command。

### BEH-ITEM-29-014 — remote transport 边界

P0 transport capabilities 只允许 `scope: "local"`。请求 remote recipient、transport 未声明 durable dispatch receipt 或 envelope 超过 capability ceiling 时返回 `DELIVERY_TRANSPORT_UNSUPPORTED`，不降级为进程内“成功”。未来实现 remote transport 时仍必须保持相同 prepare/policy/dispatch/receipt/reconcile 语义并另行 Contract review。

### BEH-ITEM-29-015 — Runtime-derived owner

同一 public enqueue/query fixture 分别省略 owner、注入 `owner/appId/ownerSubjectId/principalId/subjectId`、使用跨 owner source/recipient。省略 owner 的正常输入由 Runtime attestation 派生 canonical `OwnerScope` 并成功；任何 caller-supplied owner 字段在 schema boundary 拒绝且 journal/query/transport count 均为零；跨 owner exact ref 与不存在保持同形错误。Output envelope 中的 owner projection 不能复制回输入获得 authority。

### BEH-ITEM-29-016 — inject_items untrusted single-writer path

Given 1..64 个 bounded text/resource items 与 exact local recipient Session，When `injectItems`，Then 只创建一个 `inject_items` Delivery 并以同一 deliveryRef/idempotency identity 调用 SessionInjectionPort；每项均标 `instructionRole=data` 与 untrusted provenance，Session/Context write 只发生在 ITEM-04/11 owner。Given 试图注入 instruction/Pending response/grant/attachment/secret/path 或超限，Then delivery/session/effect writes=0。

### BEH-ITEM-29-017 — inject_items crash/recovery/no replay

Given Delivery journal 已 commit 但 Session injection receipt 未返回时 crash，When restart，Then 先查 exact delivery status；committed 只补 terminal event，proven absent 才允许原 identity 继续，unknown 进 reconciliation_required 且自动重放=0。Given 目标 Run 已冻结，Then injected data 只在下一明确 continuation/context rebuild 可见，不改当前 Turn model/cwd/outputSchema/permission。

## 行为退出门

- `BEH-ITEM-29-001`—`017` 均有确定性 fixture 与 Runtime / Mock expectation。
- crash-window 测试覆盖 journal、dispatch、atomic response；race 测试覆盖 respond/cancel/expire。
- Flyleaf-shaped consumer 同时覆盖 happy path、取消、restart、late response 与 deep-import scan。
- 任何安全 probe 泄漏正文/secret、未知 dispatch 自动重发、Mock 虚报 durability 或单写 owner 被绕过，都直接阻止 Item 关闭。
