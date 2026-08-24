# ITEM-31 UI-control Behavior

`WO-ITEM-31-001-A` 已验收 Domain `UiObservationKind`：`dom|accessibility-tree|screenshot|window-metadata`。未知字面为 `UI_OBSERVATION_INVALID`。observe / adapter / Host 仍归 001 整页。

`WO-ITEM-31-001-B` 已验收 Domain `UiAction.kind`：`pointer|key|text|navigate|wait`。未知字面为 `UI_ACTION_INVALID`。wait condition / adapter / Host 仍归 001 整页。

`WO-ITEM-31-001-C` 已验收 Domain pointer `button`：`primary|secondary`。未知字面为 `UI_ACTION_INVALID`。坐标 / adapter / Host 仍归 001 整页。

`WO-ITEM-31-001-KINDS` 只证明 `UiObserveInput.kinds` 数组：必须调用 001-A。空 / 重复 / extra / 未知字面为 `UI_OBSERVATION_INVALID`。不解 bounds。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-31-010`。

`WO-ITEM-31-001-TEXT` 只证明 `UiAction` text 变体：必须调用 001-B。`textResourceRef` leftover 钉 `ExactRef<"result-resource">`。pointer / extra / 空 id 为 `UI_ACTION_INVALID`。不解坐标。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-31-011`。

`WO-ITEM-31-001-KEY` 只证明 `UiAction` key 变体：必须调用 001-B。`key` leftover 钉 identity UTF-8 `1..256`。含 `modifiers` / text / 空 key 为 `UI_ACTION_INVALID`。不解坐标。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-31-012`。

`WO-ITEM-31-001-POINTER` 只证明 `UiAction` pointer 变体：必须调用 001-B 与 001-C。`point.{x,y}` leftover 钉 finite number，禁止 `-0`。不发明像素上界。key / extra / 非 number 为 `UI_ACTION_INVALID`。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-31-013`。

`WO-ITEM-31-001-NAVIGATE` 只证明 `UiAction` navigate 变体：必须调用 001-B。`url` leftover 钉 identity UTF-8 `1..256`。不发明 URL 解析器。pointer / extra / 空 url 为 `UI_ACTION_INVALID`。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-31-014`。

`WO-ITEM-31-001-OBSERVE` 已验收 observe 信封：必须调用 KINDS。`targetRef` leftover 钉 `ExactRef<"ui-target">`。`bounds` extra。不解 wait。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-31-015`。

`WO-ITEM-31-001-ACTION` 只证明 `UiAction` 联合信封：必须调用 001-B 与四变体。`wait` extra。含 `modifiers` 非法。不解 bounds。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-31-016`。

`WO-ITEM-31-001-PREPARE` 已验收 prepare 信封：闭集 `{ targetRef, observationRef, action, idempotencyKey }`。必须抽出 `{ action }` 调用 ACTION。不得把 targetRef 喂给 ACTION。`targetRef` leftover 钉 ExactRef `"ui-target"`。`observationRef` leftover 钉 ExactRef `"ui-observation"`。`idempotencyKey` leftover 钉 identity。`bounds` / `abortSignal` extra。不解 wait / persist。不调用 OBSERVE。不发明 `UI_PREPARE_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-31-017`。

`WO-ITEM-31-001-COMMIT` 已验收 commit 信封：闭集 `{ intentRef, grantRef, expectedTargetRevision, idempotencyKey }`。`intentRef` leftover 钉 ExactRef `"ui-action-intent"`。`grantRef` leftover 钉 ExactRef `"effect-grant"`。`expectedTargetRevision` leftover 钉正整数非 `-0`。`idempotencyKey` leftover 钉 identity。`abortSignal` extra。不解 wait / persist / grant 复验。不调用 PREPARE。不发明 `UI_COMMIT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-31-018`。

`WO-ITEM-31-001-RECEIPT` 已验收 action receipt 信封：闭集 `{ ref, operationRef, attemptRef, targetRef, state, safeSummary }`。四枚 ExactRef leftover。`state` leftover 钉四字面。`safeSummary` leftover 钉 identity。`effectReceiptRef` extra。`resultingObservationRef` extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 领取。extra-observe 仍为本刀 extra。不解 wait / persist。不调用 COMMIT。不发明 `UI_RECEIPT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-31-019`。

`WO-ITEM-31-001-INTENT` 已验收 action intent 核心信封：闭集 `{ ref, effectClass, permissionInputRef }`。`ref` leftover 钉 ExactRef `"ui-action-intent"`。`effectClass` leftover 钉五字面，不另建 classify。`permissionInputRef` leftover 钉 ExactRef `"permission-input"`。`fingerprint` / `preview` / `expiresAt` extra。不解 wait / persist / digest。不调用 RECEIPT / COMMIT。不发明 `UI_INTENT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-31-020`。

`WO-ITEM-31-001-EXPIRE` 已验收 action intent 过期串信封：闭集 `{ ref, effectClass, permissionInputRef, expiresAt }`。必须抽出 INTENT 三键。不得把 `expiresAt` 喂给 INTENT。INTENT 合法三键缺 `expiresAt` 为 `UI_ACTION_INVALID`。`expiresAt` leftover 钉 identity。`fingerprint` / `preview` extra。不解 Date / wait / persist / digest。不调用 RECEIPT / COMMIT。不发明 `UI_EXPIRY_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-31-021`。

`WO-ITEM-31-001-EFFECT` 已验收 action receipt effectReceiptRef 信封：闭集 `{ ref, operationRef, attemptRef, targetRef, state, safeSummary, effectReceiptRef }`。必须抽出 RECEIPT 六键。不得把 `effectReceiptRef` 喂给 RECEIPT。RECEIPT 合法六键缺 `effectReceiptRef` 为 `UI_ACTION_INVALID`。`effectReceiptRef` leftover 钉 ExactRef `"effect-receipt"`。`resultingObservationRef` extra。不解 wait / persist。不调用 COMMIT / INTENT。不发明 `UI_EFFECT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-31-022`。

`WO-ITEM-31-001-VIEW` 已验收 action receipt resultingObservationRef 信封：闭集 `{ ref, operationRef, attemptRef, targetRef, state, safeSummary, effectReceiptRef, resultingObservationRef }`。必须抽出 EFFECT 七键。不得把 `resultingObservationRef` 喂给 EFFECT。EFFECT 合法七键缺 `resultingObservationRef` 为 `UI_ACTION_INVALID`。`resultingObservationRef` leftover 钉 ExactRef `"ui-observation"`。不解 wait / persist。不调用 RECEIPT / COMMIT / INTENT。不发明 `UI_VIEW_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-31-023`。

`WO-ITEM-31-001-SIGHT` 已验收 observation receipt 核心信封：闭集 `{ ref, targetRef, targetKind, targetRevision, capturedAt, safeSummary, untrusted, redactionReceiptRef }`。三枚 ExactRef leftover。`targetKind` leftover 钉 `browser|desktop`。`targetRevision` leftover 钉正整数非 `-0`。`capturedAt` / `safeSummary` leftover 钉 identity。`untrusted` leftover 钉字面 `true`。`fingerprint` / `resourceRefs` extra。VIEW 合法八键对本刀非法。本刀合法八键对 VIEW 非法。不解 wait / bounds / digest。不调用 VIEW / EFFECT / RECEIPT / OBSERVE。不发明 `UI_SIGHT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-31-024`。

`WO-ITEM-31-001-JOIN` 冻结 action receipt RECEIPT+resultingObservationRef 信封：闭集 RECEIPT 六键 + `resultingObservationRef`。必须抽出 RECEIPT 六键调用 `validateUiActionReceiptCoreV1`。不得把 `resultingObservationRef` 喂给 RECEIPT。RECEIPT 合法六键缺 `resultingObservationRef` 为 `UI_ACTION_INVALID`。本刀合法七键对 RECEIPT 非法。EFFECT 合法七键对本刀非法。VIEW 合法八键对本刀非法。`resultingObservationRef` leftover 钉 ExactRef `"ui-observation"`。EFFECT 已 leftover 钉 RECEIPT+effectReceiptRef 兄弟信封；JOIN 抽出 RECEIPT，不是 wrapping RECEIPT leftover-pin effectReceiptRef。VIEW wrapping EFFECT leftover-pin resultingObservationRef 是另一闭集，不得重冻。缺 `resultingObservationRef` 不得退回 RECEIPT。不解 wait / bounds / persist。不调用 EFFECT / VIEW / SIGHT / COMMIT / PREPARE / ACTION / INTENT / EXPIRE / OBSERVE / kernel `validateExactRef`。不发明 `UI_JOIN_INVALID` / `UI_VIEW_INVALID` / `UI_EFFECT_INVALID`。禁止 wrapping RECEIPT leftover-pin effectReceiptRef。禁止 wrapping EFFECT leftover-pin resultingObservationRef。禁止 wrapping VIEW leftover-pin wait/bounds/fingerprint。禁止 wrapping SIGHT leftover-pin resourceRefs/fingerprint。禁止 dual-required。不得 leftover 钉 wait / bounds / modifiers / fingerprint / persist / effectReceiptRef。不得把 001 整页标 ready。fixture `FX-ITEM-31-025`。产品未写。

`WO-ITEM-31-001-WAIT` 只证明 `UiAction` wait 变体：必须调用 001-B。只传 `{ kind }`。`kind` 必须 `"wait"`。`timeoutMs` leftover 钉 finite number，禁止 `-0`。`condition` extra（公式未钉，禁止 leftover 钉 identity，禁止发明 wait condition dialect）。pointer / extra condition / 非 number / 缺 `timeoutMs` 为 `UI_ACTION_INVALID`。不发明 `UI_WAIT_INVALID`。不解 modifiers / bounds / Host。不 persist。不改 ACTION 产品。ACTION 合法 pointer 对本刀非法。本刀合法 `{ kind:"wait", timeoutMs }` 对 ACTION 非法。不得把 001 整页标 ready。fixture `FX-ITEM-31-026`。

`WO-ITEM-31-001-MOD` 只证明 `UiAction` key+modifiers 信封：必须抽出 KEY `{ kind, key }` 调用 `validateUiActionKeyV1`。只传 `{ action:{ kind, key } }`。`modifiers` leftover 钉 dense identity 数组，禁止 NUL / unpaired surrogate，UTF-8 `1..256`。空数组合法。缺 `modifiers` / pointer / extra condition / extra root / 空成员 / 非数组 为 `UI_ACTION_INVALID`。不发明键盘枚举。不 leftover 钉 uniqueness / max。不发明 `UI_MODIFIERS_INVALID`。不解 `UiWaitCondition` / bounds / Host。不 persist。不改 KEY / ACTION 产品。KEY 合法 `{ kind, key }` 对本刀非法。本刀合法 `{ kind, key, modifiers }` 对 KEY / ACTION 非法。不得把 001 整页标 ready。fixture `FX-ITEM-31-027`。

## 1. 行为矩阵

| ID | 场景 | 触发 | 必须行为 |
|---|---|---|---|
| `BEH-ITEM-31-001` | Browser/Desktop happy path | ready target 上 observe，用当前 observation prepare typed action，Policy/Approval 通过 | 产生一个 observation、intent、Effect/Attempt/action receipt；目标动作计数=1；Browser/Desktop 只在 target-specific adapter evidence 上有差异 |
| `BEH-ITEM-31-002` | stale observation 零动作 | page/frame/window/focus/target revision、observation fingerprint、policy/Host truth 任一漂移 | `UI_TARGET_STALE/BROWSER_FRAME_STALE/DESKTOP_WINDOW_STALE/DESKTOP_FOCUS_CHANGED`；dispatch fence/action count=0；要求重新 observe/prepare |
| `BEH-ITEM-31-003` | validation/unsupported | 非 exact ref、越界坐标、未支持 key/navigation/action kind、非法 timeout/text bytes | 稳定 validation/unsupported error；Policy/Host/action count=0；不把 raw input 写入 error |
| `BEH-ITEM-31-004` | Policy/Approval/Host deny | hard deny、default deny、Pending deny/expire、grant mismatch、Host capability 不可用 | 保持 prepared/denied evidence；dispatch=0；`never`/Dangerous/容器不能跳过 hard deny |
| `BEH-ITEM-31-005` | cancel/timeout | observe/wait 超时；未 dispatch Attempt 被 cancel；dispatch 后 cancel race | 未 dispatch 可证明 cancelled；已 dispatch 只在 adapter 证明未执行时 cancelled，否则 status/reconcile；不伪称已撤回可见动作 |
| `BEH-ITEM-31-006` | crash/recovery | crash 发生于 observe resource commit、intent commit、dispatch fence、Host action、receipt commit 任一窗口 | fence 前零动作可取消/重做 observe；fence 后无 durable receipt 进 reconciliation，自动重放=0；已有 exact Host receipt 只补本地 commit/event |
| `BEH-ITEM-31-007` | 敏感画面/不可信输入 | password/PII/private window/prompt injection 出现在 DOM/accessibility/screenshot | 按 policy redact 或整个 deny；event/error/Board/Tool result 无原文；model-visible 部分有 `untrusted=true` 与 provenance；不能修改 system/developer/policy |
| `BEH-ITEM-31-008` | 容量/频率上限 | width/height/nodes/frame rate/total frames/bytes/action count/concurrency/deadline 任一超限 | 在 allocation/dispatch 前稳定 too-large/rate-limit error；大对象不进内存 event payload；action count=0 |
| `BEH-ITEM-31-009` | 幂等/并发 | same key+fingerprint replay；same key+different input；两 worker 同时 execute；target close race | 前者返回原 receipt；异输入 conflict；只一个 fence token 可 dispatch；loser 返回 revision/lease conflict；无 last-write-wins |
| `BEH-ITEM-31-010` | capability truth / Mock parity | 模块关闭、Host 只支持 browser 或 desktop、strategy 缺失；production/Mock 跑同 scripted trace | 未装配 target 稳定 unavailable/零外部调用；状态/错误/receipt fingerprint 对等；Mock 必须显式声明不具备真实 OS/Browser 安全 |

## 2. 顺序与单 owner 不变量

1. `observe` 比 `prepareAction` 早，`prepareAction` 比 Policy/Approval 早，Effect grant 比 dispatch fence 早，Host action 比 canonical receipt/event 早。缺任一步不得跳转。
2. ITEM-31 是 target/observation/action 状态 owner；ITEM-04 是 Operation/Attempt/event cursor owner；ITEM-10 是 Pending/Effect owner；ITEM-12 是 Policy owner；ITEM-14 是 Tool broker owner；ITEM-24 是 audit/privacy projection owner。
3. Browser/Desktop adapter 不能通过自动 focus、cookie/credential 读取、raw script/macro、direct OS input 或私有 retry 绕过 application service。
4. Strategy slot 可决定 observation 形式、调度和上限，不能改变 stale/Policy/Approval/Host/fence/reconcile/redaction 语义。
5. 远程 execution environment 改变 physical target 时必须生成新 capability/strategy receipt；不保留一个跨 Host 可重播 action intent。
