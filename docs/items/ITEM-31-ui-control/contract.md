# ITEM-31 UI-control Contract

## 1. 边界与版本

- Public subpath: `@prologue/sdk/ui-control`。
- Public facade: optional `runtime.uiControl`；未装配时返回 `CAPABILITY_UNAVAILABLE`且 observe/action/Host dispatch 均为 0。
- Port: `UiControlPort/v1`；Browser 与 Desktop adapter 必须通过同一 conformance suite。
- Durable schemas: `ui-observation/v1`、`ui-action-intent/v1`、`ui-action-receipt/v1`。
- Consumer: ITEM-14 system Tool adapter、minimal-agent/tauri-thin consumer、App 自定义 UI-control flow。

## 2. 核心类型

```ts
type UiControlTargetKind = "browser" | "desktop";

type UiObservationKind =
  | "dom"
  | "accessibility-tree"
  | "screenshot"
  | "window-metadata"; // P1 Domain classifyUiObservationKindV1({ kind })；未知字面 UI_OBSERVATION_INVALID。kinds 数组 P0 Domain validateUiObservationKindsV1({ kinds })

type UiAction =
  | { kind: "pointer"; point: { x: number; y: number }; button: "primary" | "secondary" } // P0 Domain validateUiActionPointerV1({ action })；P1 Domain classifyUiPointerButtonV1({ button })；未知字面 UI_ACTION_INVALID
  | { kind: "key"; key: string; modifiers?: readonly string[] } // P0 Domain validateUiActionKeyV1({ action })；非 key / extra modifiers UI_ACTION_INVALID。key+modifiers 信封 P0 Domain validateUiActionKeyModifiersV1({ action })：必须抽出 KEY {kind,key} 调用 validateUiActionKeyV1，不得把 modifiers 喂给 KEY。modifiers leftover 钉 dense identity 数组 UTF-8 1..256；空数组合法。缺 modifiers 不得退回 KEY。禁止发明键盘枚举。禁止 leftover 钉 uniqueness / max。不解 UiWaitCondition / bounds / Host。不发明 UI_MODIFIERS_INVALID
  | { kind: "text"; textResourceRef: ResultResourceRef } // P0 Domain validateUiActionTextV1({ action })；非 text / 坏 ExactRef UI_ACTION_INVALID
  | { kind: "navigate"; url: string } // P0 Domain validateUiActionNavigateV1({ action })；非 navigate / 空 url UI_ACTION_INVALID
  | { kind: "wait"; condition: UiWaitCondition; timeoutMs: number }; // P0 Domain validateUiActionWaitV1({ action })；必须调用 001-B；kind 必须 "wait"；timeoutMs leftover 钉 finite number 禁止 -0；condition extra（公式未钉，禁止 leftover 钉 identity / 禁止发明 wait condition dialect）；非 wait / extra condition UI_ACTION_INVALID。不解 modifiers / bounds / Host。不发明 UI_WAIT_INVALID
// P1 Domain classifyUiActionKindV1({ kind })；未知字面 UI_ACTION_INVALID。不读 point/url/condition。
// P0 Domain validateUiActionV1({ action }) leftover 钉联合信封：必须调用 001-B 与 pointer|key|text|navigate 变体；wait extra → UI_ACTION_INVALID。wait 变体 Domain 由 001-WAIT 领取，不改本联合信封。

interface UiObserveInput {
  targetRef: ExactRef<"ui-target">; // leftover 钉三键 kind==="ui-target"；P0 Domain validateUiObserveInputV1
  kinds: readonly UiObservationKind[]; // P0 Domain validateUiObservationKindsV1({ kinds })；本刀 observe 信封必须调用 KINDS
  bounds: UiObservationBounds; // leftover 数值界仍开；001-OBSERVE 当 extra
  abortSignal?: AbortSignal;
}

interface UiObservationReceipt {
  ref: ExactRef<"ui-observation">; // leftover 钉闭集 { kind, id, revision }；kind==="ui-observation"；observation receipt 核心信封 P0 Domain validateUiObservationReceiptCoreV1：闭集恰好 { ref, targetRef, targetKind, targetRevision, capturedAt, safeSummary, untrusted, redactionReceiptRef }。禁止独立 { ref }。禁止调用 VIEW/EFFECT/RECEIPT/OBSERVE
  targetRef: ExactRef<"ui-target">; // leftover 钉闭集 { kind, id, revision }；kind==="ui-target"
  targetKind: UiControlTargetKind; // leftover 钉 browser|desktop；未知字面 UI_ACTION_INVALID。不另建 classify
  targetRevision: number; // leftover 钉整数 1..2147483647 非 -0
  fingerprint: string; // 001-SIGHT extra；公式未钉，禁止 leftover 钉 identity
  capturedAt: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不是 Date
  safeSummary: string; // leftover 钉 identity UTF-8 1..256
  resourceRefs: readonly ResultResourceRef[]; // 001-SIGHT extra；数组长度未钉
  untrusted: true; // leftover 钉字面 true；false / 1 / "true" 非法
  redactionReceiptRef: ExactRef<"redaction-receipt">; // leftover 钉闭集 { kind, id, revision }；kind==="redaction-receipt"
}

interface UiActionPrepareInput {
  targetRef: ExactRef<"ui-target">; // leftover 钉三键 kind==="ui-target"；prepare 信封 P0 Domain validateUiActionPrepareInputV1。必须抽出 { action } 调用 validateUiActionV1，不得把 targetRef 喂给 ACTION
  observationRef: ExactRef<"ui-observation">; // leftover 钉三键 kind==="ui-observation"
  action: UiAction; // 必须调用 validateUiActionV1({ action })；wait extra 经 ACTION 原样 UI_ACTION_INVALID
  idempotencyKey: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate
}

interface UiActionIntent {
  ref: ExactRef<"ui-action-intent">; // leftover 钉闭集 { kind, id, revision }；kind==="ui-action-intent"；intent 核心信封 P0 Domain validateUiActionIntentCoreV1：闭集恰好 { ref, effectClass, permissionInputRef }。不得调用 RECEIPT / COMMIT。禁止独立 { ref }
  fingerprint: string; // 001-INTENT extra；公式未钉，禁止发明 digest
  targetFingerprint: string; // 001-INTENT extra
  observationFingerprint: string; // 001-INTENT extra
  effectClass: "safe_read" | "mutating_local" | "mutating_external" | "user_visible_effect" | "unknown"; // leftover 钉五字面；未知字面 UI_ACTION_INVALID。不另建 classifyUiActionEffectClassV1
  permissionInputRef: ExactRef<"permission-input">; // leftover 钉三键 kind==="permission-input"
  preview: UiActionPreview; // 001-INTENT extra；键未钉
  expiresAt: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不是 Date。intent 过期串信封 P0 Domain validateUiActionIntentExpiryV1：闭集恰好 { ref, effectClass, permissionInputRef, expiresAt }。必须抽出 INTENT 三键调用 validateUiActionIntentCoreV1，不得把 expiresAt 喂给 INTENT
}

interface UiActionCommitInput {
  intentRef: ExactRef<"ui-action-intent">; // leftover 钉三键 kind==="ui-action-intent"；commit 信封 P0 Domain validateUiActionCommitInputV1：闭集恰好 { intentRef, grantRef, expectedTargetRevision, idempotencyKey }。不得调用 PREPARE
  grantRef: ExactRef<"effect-grant">; // leftover 钉三键 kind==="effect-grant"
  expectedTargetRevision: number; // leftover 钉整数 1..2147483647 非 -0
  idempotencyKey: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate
  abortSignal?: AbortSignal; // 001-COMMIT extra
}

interface UiActionReceipt {
  ref: ExactRef<"ui-action-receipt">; // leftover 钉三键 kind==="ui-action-receipt"；receipt 信封 P0 Domain validateUiActionReceiptCoreV1：闭集恰好 { ref, operationRef, attemptRef, targetRef, state, safeSummary }。不得调用 COMMIT
  operationRef: ExactRef<"operation">; // leftover 钉三键 kind==="operation"
  attemptRef: ExactRef<"attempt">; // leftover 钉三键 kind==="attempt"
  targetRef: ExactRef<"ui-target">; // leftover 钉三键 kind==="ui-target"
  state: "succeeded" | "failed" | "cancelled" | "reconciliation-required"; // leftover 钉四字面；未知字面 UI_ACTION_INVALID。不另建 classify
  effectReceiptRef?: ExactRef<"effect-receipt">; // leftover 钉三键 kind==="effect-receipt"；action receipt effectReceiptRef 信封 P0 Domain validateUiActionReceiptEffectV1：闭集恰好 { ref, operationRef, attemptRef, targetRef, state, safeSummary, effectReceiptRef }。必须抽出 RECEIPT 六键调用 validateUiActionReceiptCoreV1，不得把 effectReceiptRef 喂给 RECEIPT。禁止独立 { effectReceiptRef }。禁止缺 effectReceiptRef 缺省退回 RECEIPT。resultingObservationRef extra
  resultingObservationRef?: ExactRef<"ui-observation">; // leftover 钉三键 kind==="ui-observation"；action receipt resultingObservationRef 信封 P0 Domain validateUiActionReceiptViewV1：闭集恰好 { ref, operationRef, attemptRef, targetRef, state, safeSummary, effectReceiptRef, resultingObservationRef }。必须抽出 EFFECT 七键调用 validateUiActionReceiptEffectV1，不得把 resultingObservationRef 喂给 EFFECT。禁止独立 { resultingObservationRef }。禁止缺 resultingObservationRef 缺省退回 EFFECT。RECEIPT+resultingObservationRef 信封 P0 Domain validateUiActionReceiptJoinV1：闭集恰好 RECEIPT 六键 + resultingObservationRef。JOIN 抽出 RECEIPT，不是 wrapping RECEIPT leftover-pin effectReceiptRef。必须抽出 RECEIPT 六键调用 validateUiActionReceiptCoreV1，不得把 resultingObservationRef 喂给 RECEIPT。禁止独立 { resultingObservationRef }。禁止抽出 EFFECT/VIEW。禁止 wrapping RECEIPT leftover-pin effectReceiptRef。禁止 wrapping EFFECT leftover-pin resultingObservationRef。禁止 wrapping VIEW leftover-pin wait/bounds/fingerprint。禁止 wrapping SIGHT leftover-pin resourceRefs/fingerprint。禁止 dual-required。缺 resultingObservationRef 不得退回 RECEIPT。effectReceiptRef extra
  safeSummary: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate
}

interface UiControlPort {
  observe(input: UiObserveInput): Promise<UiObservationReceipt>;
  prepareAction(input: UiActionPrepareInput): Promise<UiActionIntent>;
  execute(input: UiActionCommitInput): Promise<UiActionReceipt>;
  status(ref: ExactRef<"ui-action-attempt">): Promise<UiActionStatus>;
  cancel(input: UiActionCancelInput): Promise<UiActionReceipt>;
  close(input: UiTargetCloseInput): Promise<UiCloseReceipt>;
}
```

`prepareAction` 是纯准备/预览阶段，不允许隐式 focus/click/key/navigation。`execute` 之前必须复验 target/observation/policy/Host capability fingerprint 和 one-shot grant。

## 3. Browser 与 Desktop adapter 特有输入

Browser adapter 可以使用 `BrowserTargetDescriptor{launch|attach, browserFamily?, endpointRef?, pageRef?}`，但 public/durable record 不保存 raw debugging endpoint、cookie jar、authorization header 或 Playwright object。DOM selector/frame 只能作 observation revision 下的 opaque anchor；重新 navigate/frame replacement 后必须重新 observe。

Desktop adapter 可以使用 `DesktopTargetDescriptor{applicationRef, windowRef?}`，但 public/durable record 不保存 raw PID、OS accessibility handle、screen recording token 或可读 secret。application/window/focus 任一变化使 observation stale。

## 4. Contract catalog

| ID | Contract | Input / Output | Stable errors | Mock / consumer / version |
|---|---|---|---|---|
| `CTR-ITEM-31-001` | 统一 UI-control facade/port | `observe/prepareAction/execute/status/cancel/close` → exact receipt/snapshot | `UI_CONTROL_UNAVAILABLE`、`UI_TARGET_NOT_FOUND`、`UI_TARGET_STALE`、`UI_OBSERVATION_INVALID`、`UI_ACTION_INVALID`、`UI_ACTION_UNSUPPORTED` | scripted port；ITEM-14/App；API/port `1` |
| `CTR-ITEM-31-002` | Browser adapter | launch/attach/navigation/DOM/accessibility/screenshot/typed action → shared receipts | `BROWSER_CAPABILITY_UNAVAILABLE`、`BROWSER_TARGET_CLOSED`、`BROWSER_FRAME_STALE`、`BROWSER_NAVIGATION_DENIED` | inert local page driver；Tauri/browser host；adapter `1` |
| `CTR-ITEM-31-003` | Desktop adapter | app/window/accessibility/screenshot/pointer/key/text → shared receipts | `DESKTOP_CAPABILITY_UNAVAILABLE`、`DESKTOP_TARGET_CLOSED`、`DESKTOP_WINDOW_STALE`、`DESKTOP_FOCUS_CHANGED` | synthetic accessibility driver + real Host conformance；desktop App；adapter `1` |
| `CTR-ITEM-31-004` | Effect/Policy/Host enforcement | intent + exact one-shot grant + current truth → fenced Attempt/receipt | `UI_ACTION_POLICY_DENIED`、`UI_ACTION_APPROVAL_REQUIRED`、`UI_ACTION_GRANT_INVALID`、`UI_ACTION_RECONCILIATION_REQUIRED`、`UI_ACTION_IDEMPOTENCY_CONFLICT` | ITEM-10/12 deterministic fakes；Tool broker；policy input `1` |
| `CTR-ITEM-31-005` | Observation resource/redaction/untrusted boundary | raw Host observation + limits/privacy policy → safe summary + ResultResource refs + redaction receipt | `UI_OBSERVATION_TOO_LARGE`、`UI_OBSERVATION_RATE_LIMITED`、`UI_REDACTION_FAILED`、`UI_RESOURCE_COMMIT_FAILED` | hostile synthetic observation；model/App/audit；schema `1` |
| `CTR-ITEM-31-006` | Composition, capability truth, Mock parity, version | requested target/adapter + Host truth + strategy receipt → effective/unavailable facade and parity report | `CAPABILITY_UNAVAILABLE`、`UI_ADAPTER_VERSION_UNSUPPORTED`、`UI_STRATEGY_MISMATCH`、`MOCK_CONTRACT_MISMATCH`、`MOCK_SECURITY_CLAIM_FORBIDDEN` | `createUiControlTestKit`；ITEM-01/26/clean consumer；follows public major |

## CTR-ITEM-31-007 UI-control observation-kind domain（001-A）

`WO-ITEM-31-001-A` 已验收 `classifyUiObservationKindV1` 的四字面。不实现 observe、adapter 或 Host。

- **Surface：** `packages/sdk/src/ui-control/core/domain/observation-kind.ts#classifyUiObservationKindV1`。无 public export。
- **输入 / 输出：** closed `{ kind }` → frozen `{ kind }`。
- **稳定错误：** `UI_OBSERVATION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-007`。后继 001 observe。
- **版本：** `1`。observe/adapter/Host/001 整页进入本切片为 breaking。

## CTR-ITEM-31-008 UI-control action-kind domain（001-B）

`WO-ITEM-31-001-B` 已验收 `classifyUiActionKindV1` 的五字面。不实现 wait condition、adapter 或 Host。

- **Surface：** `packages/sdk/src/ui-control/core/domain/action-kind.ts#classifyUiActionKindV1`。无 public export。
- **输入 / 输出：** closed `{ kind }` → frozen `{ kind }`。
- **稳定错误：** `UI_ACTION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-008`。后继 001 prepareAction。
- **版本：** `1`。wait condition/adapter/Host/001 整页进入本切片为 breaking。

## CTR-ITEM-31-009 UI-control pointer-button domain（001-C）

`WO-ITEM-31-001-C` 已验收 `classifyUiPointerButtonV1` 的两字面。不实现坐标、adapter 或 Host。

- **Surface：** `packages/sdk/src/ui-control/core/domain/pointer-button.ts#classifyUiPointerButtonV1`。无 public export。
- **输入 / 输出：** closed `{ button }` → frozen `{ button }`。
- **稳定错误：** `UI_ACTION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-009`。后继 001 prepareAction。
- **版本：** `1`。坐标/adapter/Host/001 整页进入本切片为 breaking。

## CTR-ITEM-31-010 UI-control observation kinds 数组 domain（001-KINDS）

`WO-ITEM-31-001-KINDS` 冻结 `validateUiObservationKindsV1`：闭集 `{ kinds }`。必须调用 001-A。不解 bounds。不 persist。

- **Surface：** `packages/sdk/src/ui-control/core/domain/observation-kinds.ts#validateUiObservationKindsV1`。无 public export。
- **输入 / 输出：** closed `{ kinds }` → frozen unique `UiObservationKind[]`。
- **稳定错误：** `UI_OBSERVATION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-010`。001-A 回归。后继 observe bounds。
- **版本：** `1`。bounds / observe / persist / 标 001 ready 为 breaking。

## CTR-ITEM-31-011 UI-control text action domain（001-TEXT）

`WO-ITEM-31-001-TEXT` 冻结 `validateUiActionTextV1`：闭集 `{ action }`。必须调用 001-B。`textResourceRef` leftover 钉 `ExactRef<"result-resource">`。不解坐标。不 persist。

- **Surface：** `packages/sdk/src/ui-control/core/domain/action-text.ts#validateUiActionTextV1`。无 public export。
- **输入 / 输出：** closed `{ action }` → frozen `{ kind:"text", textResourceRef }`。
- **稳定错误：** `UI_ACTION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-011`。001-B 回归。后继 pointer/key/navigate/wait。
- **版本：** `1`。坐标 / bounds / persist / 标 001 ready 为 breaking。

## CTR-ITEM-31-012 UI-control key action domain（001-KEY）

`WO-ITEM-31-001-KEY` 冻结 `validateUiActionKeyV1`：闭集 `{ action }`。必须调用 001-B。`key` leftover 钉 identity UTF-8 `1..256`。`modifiers` 未钉，含该键非法。不解坐标。不 persist。

- **Surface：** `packages/sdk/src/ui-control/core/domain/action-key.ts#validateUiActionKeyV1`。无 public export。
- **输入 / 输出：** closed `{ action }` → frozen `{ kind:"key", key }`。
- **稳定错误：** `UI_ACTION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-012`。001-B 回归。后继 modifiers 已由 001-MOD 领取（本刀 extra-modifiers 仍 extra）。
- **版本：** `1`。modifiers / 坐标 / persist / 标 001 ready 为 breaking。

## CTR-ITEM-31-013 UI-control pointer action domain（001-POINTER）

`WO-ITEM-31-001-POINTER` 冻结 `validateUiActionPointerV1`：闭集 `{ action }`。必须调用 001-B 与 001-C。`point.{x,y}` leftover 钉 finite number，禁止 `-0`。不发明像素上界。不 persist。

- **Surface：** `packages/sdk/src/ui-control/core/domain/action-pointer.ts#validateUiActionPointerV1`。无 public export。
- **输入 / 输出：** closed `{ action }` → frozen `{ kind:"pointer", point, button }`。
- **稳定错误：** `UI_ACTION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-013`。001-B / 001-C 回归。后继 bounds。
- **版本：** `1`。bounds 上界 / persist / 标 001 ready 为 breaking。

## CTR-ITEM-31-014 UI-control navigate action domain（001-NAVIGATE）

`WO-ITEM-31-001-NAVIGATE` 冻结 `validateUiActionNavigateV1`：闭集 `{ action }`。必须调用 001-B。`url` leftover 钉 identity UTF-8 `1..256`。不发明 URL 解析器。不 persist。

- **Surface：** `packages/sdk/src/ui-control/core/domain/action-navigate.ts#validateUiActionNavigateV1`。无 public export。
- **输入 / 输出：** closed `{ action }` → frozen `{ kind:"navigate", url }`。
- **稳定错误：** `UI_ACTION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-014`。001-B 回归。后继 wait / bounds。
- **版本：** `1`。URL 解析器 / persist / 标 001 ready 为 breaking。

## CTR-ITEM-31-015 UI-control observe 信封 domain（001-OBSERVE）

`WO-ITEM-31-001-OBSERVE` 冻结 `validateUiObserveInputV1`：闭集 `{ targetRef, kinds }`。必须调用 KINDS。`targetRef` leftover 钉 `ExactRef<"ui-target">`。不解 bounds / wait / Host。

- **Surface：** `packages/sdk/src/ui-control/core/domain/observe-input.ts#validateUiObserveInputV1`。无 public export。
- **输入 / 输出：** closed `{ targetRef, kinds }` → frozen `{ targetRef, kinds }`。
- **稳定错误：** `UI_OBSERVATION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-015`。KINDS 回归。后继 bounds / wait。不要冻 001 整页。
- **版本：** `1`。bounds 数值界 / wait / persist / 标 001 ready 为 breaking。

## CTR-ITEM-31-016 UI-control UiAction 联合信封 domain（001-ACTION）

`WO-ITEM-31-001-ACTION` 冻结 `validateUiActionV1`：闭集 `{ action }`。必须调用 001-B 与 TEXT / KEY / POINTER / NAVIGATE。`wait` extra。不解 modifiers / bounds / Host。

- **Surface：** `packages/sdk/src/ui-control/core/domain/action.ts#validateUiActionV1`。无 public export。
- **输入 / 输出：** closed `{ action }` → frozen pointer\|key\|text\|navigate。
- **稳定错误：** `UI_ACTION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-016`。001-B / 四变体回归。后继 modifiers 已由 001-MOD 领取（本刀 extra-modifiers 仍 extra）。不要冻 001 整页。
- **版本：** `1`。wait / modifiers / bounds / persist / 标 001 ready 为 breaking。

## CTR-ITEM-31-017 UI-control prepare 信封 domain（001-PREPARE）

`WO-ITEM-31-001-PREPARE` 冻结 `validateUiActionPrepareInputV1`：闭集 `{ targetRef, observationRef, action, idempotencyKey }`。必须抽出 `{ action }` 调用 ACTION。`targetRef` leftover 钉 ExactRef `"ui-target"`。`observationRef` leftover 钉 ExactRef `"ui-observation"`。`idempotencyKey` leftover 钉 identity。不解 wait / bounds / persist。不调用 OBSERVE。不发明 `UI_PREPARE_INVALID`。

- **Surface：** `packages/sdk/src/ui-control/core/domain/prepare-input.ts#validateUiActionPrepareInputV1`。无 public export。
- **输入 / 输出：** closed 四键 → frozen 同四键。`action` 为 pointer|key|text|navigate。
- **稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_PREPARE_INVALID` / `UI_OBSERVATION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-017`。001-ACTION 回归。不要冻 001 整页。
- **版本：** `1`。wait / bounds / persist / 独立 `{ action }` / 整包喂 ACTION / 调用 OBSERVE / 标 001 ready 为 breaking。

## CTR-ITEM-31-018 UI-control commit 信封 domain（001-COMMIT）

`WO-ITEM-31-001-COMMIT` 冻结 `validateUiActionCommitInputV1`：闭集 `{ intentRef, grantRef, expectedTargetRevision, idempotencyKey }`。`intentRef` leftover 钉 ExactRef `"ui-action-intent"`。`grantRef` leftover 钉 ExactRef `"effect-grant"`。`expectedTargetRevision` leftover 钉正整数非 `-0`。`idempotencyKey` leftover 钉 identity。`abortSignal` extra。不解 wait / bounds / persist。不调用 PREPARE。不发明 `UI_COMMIT_INVALID`。

- **Surface：** `packages/sdk/src/ui-control/core/domain/commit-input.ts#validateUiActionCommitInputV1`。无 public export。
- **输入 / 输出：** closed 四键 → frozen 同四键。
- **稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_COMMIT_INVALID` / `UI_ACTION_GRANT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-018`。001-PREPARE 回归。不要冻 001 整页。
- **版本：** `1`。wait / bounds / persist / 独立 `{ intentRef }` / 调用 PREPARE / 标 001 ready 为 breaking。

## CTR-ITEM-31-019 UI-control action receipt 信封 domain（001-RECEIPT）

`WO-ITEM-31-001-RECEIPT` 冻结 `validateUiActionReceiptCoreV1`：闭集 `{ ref, operationRef, attemptRef, targetRef, state, safeSummary }`。四枚 ExactRef leftover。`state` leftover 钉四字面。`safeSummary` leftover 钉 identity。`effectReceiptRef` extra。`resultingObservationRef` extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 领取。extra-observe 仍为本刀 extra。不解 wait / persist。不调用 COMMIT。不发明 `UI_RECEIPT_INVALID`。

- **Surface：** `packages/sdk/src/ui-control/core/domain/action-receipt.ts#validateUiActionReceiptCoreV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen 同六键。
- **稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_RECEIPT_INVALID` / `UI_ACTION_GRANT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-019`。001-COMMIT 回归。不要冻 001 整页。
- **版本：** `1`。wait / bounds / persist / 独立 `{ ref }` / 可选 refs 缺省退回 / 调用 COMMIT / 标 001 ready 为 breaking。

## CTR-ITEM-31-020 UI-control action intent 核心信封 domain（001-INTENT）

`WO-ITEM-31-001-INTENT` 冻结 `validateUiActionIntentCoreV1`：闭集 `{ ref, effectClass, permissionInputRef }`。两枚 ExactRef leftover。`effectClass` leftover 钉五字面。`fingerprint` / `preview` / `expiresAt` extra。不解 wait / persist / digest。不调用 RECEIPT / COMMIT。不发明 `UI_INTENT_INVALID`。不另建 classify。

- **Surface：** `packages/sdk/src/ui-control/core/domain/action-intent.ts#validateUiActionIntentCoreV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen 同三键。
- **稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_INTENT_INVALID` / `UI_ACTION_GRANT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-020`。001-RECEIPT 回归。不要冻 001 整页。
- **版本：** `1`。fingerprint digest / preview / wait / persist / 独立 `{ ref }` / 新建 classify / 调用 RECEIPT / 标 001 ready 为 breaking。

## CTR-ITEM-31-021 UI-control action intent 过期串信封 domain（001-EXPIRE）

`WO-ITEM-31-001-EXPIRE` 冻结 `validateUiActionIntentExpiryV1`：闭集 `{ ref, effectClass, permissionInputRef, expiresAt }`。必须抽出 INTENT 三键。`expiresAt` leftover 钉 identity。`fingerprint` / `preview` extra。不解 Date / wait / persist / digest。不调用 RECEIPT / COMMIT。不发明 `UI_EXPIRY_INVALID`。

- **Surface：** `packages/sdk/src/ui-control/core/domain/intent-expiry.ts#validateUiActionIntentExpiryV1`。无 public export。
- **输入 / 输出：** closed 四键 → frozen 同四键。
- **稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_EXPIRY_INVALID` / `UI_INTENT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-021`。001-INTENT 回归。不要冻 001 整页。
- **版本：** `1`。Date / fingerprint digest / preview / wait / persist / 独立 `{ expiresAt }` / 整包喂 INTENT / 标 001 ready 为 breaking。

## CTR-ITEM-31-022 UI-control action receipt effectReceiptRef 信封 domain（001-EFFECT）

`WO-ITEM-31-001-EFFECT` 冻结 `validateUiActionReceiptEffectV1`：闭集 `{ ref, operationRef, attemptRef, targetRef, state, safeSummary, effectReceiptRef }`。必须抽出 RECEIPT 六键。`effectReceiptRef` leftover 钉 ExactRef `"effect-receipt"`。`resultingObservationRef` extra。不解 wait / persist。不调用 COMMIT / INTENT。不发明 `UI_EFFECT_INVALID`。缺 `effectReceiptRef` 不得退回 RECEIPT。

- **Surface：** `packages/sdk/src/ui-control/core/domain/action-receipt-effect.ts#validateUiActionReceiptEffectV1`。无 public export。
- **输入 / 输出：** closed 七键 → frozen RECEIPT 六键 + `effectReceiptRef`。
- **稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_EFFECT_INVALID` / `UI_RECEIPT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-022`。001-RECEIPT 回归。不要冻 001 整页。
- **版本：** `1`。wait / bounds / persist / 独立 `{ effectReceiptRef }` / 整包喂 RECEIPT / 缺 effectReceiptRef 缺省退回 RECEIPT / 调用 COMMIT / 标 001 ready 为 breaking。

## CTR-ITEM-31-023 UI-control action receipt resultingObservationRef 信封 domain（001-VIEW）

`WO-ITEM-31-001-VIEW` 冻结 `validateUiActionReceiptViewV1`：闭集 `{ ref, operationRef, attemptRef, targetRef, state, safeSummary, effectReceiptRef, resultingObservationRef }`。必须抽出 EFFECT 七键。`resultingObservationRef` leftover 钉 ExactRef `"ui-observation"`。不解 wait / persist。不调用 RECEIPT / COMMIT / INTENT。不发明 `UI_VIEW_INVALID`。缺 `resultingObservationRef` 不得退回 EFFECT。

- **Surface：** `packages/sdk/src/ui-control/core/domain/action-receipt-view.ts#validateUiActionReceiptViewV1`。无 public export。
- **输入 / 输出：** closed 八键 → frozen EFFECT 七键 + `resultingObservationRef`。
- **稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_VIEW_INVALID` / `UI_RECEIPT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-023`。001-EFFECT 回归。不要冻 001 整页。
- **版本：** `1`。wait / bounds / persist / 独立 `{ resultingObservationRef }` / 整包喂 EFFECT / 缺 resultingObservationRef 缺省退回 EFFECT / 调用 RECEIPT / 标 001 ready 为 breaking。

## CTR-ITEM-31-024 UI-control observation receipt 核心信封 domain（001-SIGHT）

`WO-ITEM-31-001-SIGHT` 冻结 `validateUiObservationReceiptCoreV1`：闭集 `{ ref, targetRef, targetKind, targetRevision, capturedAt, safeSummary, untrusted, redactionReceiptRef }`。三枚 ExactRef leftover。`targetKind` leftover 钉 `browser|desktop`。`targetRevision` leftover 钉正整数非 `-0`。`capturedAt` / `safeSummary` leftover 钉 identity。`untrusted` leftover 钉字面 `true`。`fingerprint` / `resourceRefs` extra。不解 wait / bounds / digest。不调用 VIEW / EFFECT / RECEIPT / OBSERVE。不发明 `UI_SIGHT_INVALID`。

- **Surface：** `packages/sdk/src/ui-control/core/domain/observation-receipt.ts#validateUiObservationReceiptCoreV1`。无 public export。
- **输入 / 输出：** closed 八键 → frozen 同八键。
- **稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_SIGHT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-024`。001-VIEW 回归。不要冻 001 整页。
- **版本：** `1`。fingerprint digest / resourceRefs 数组 / wait / bounds / persist / 独立 `{ ref }` / 调用 VIEW / leftover 钉 fingerprint identity / 标 001 ready 为 breaking。

## CTR-ITEM-31-025 UI-control action receipt RECEIPT+resultingObservationRef 信封 domain（001-JOIN）

`WO-ITEM-31-001-JOIN` 冻结 `validateUiActionReceiptJoinV1`：闭集 RECEIPT 六键 + `resultingObservationRef`。必须抽出 RECEIPT 六键调用 `validateUiActionReceiptCoreV1`。`resultingObservationRef` leftover 钉 ExactRef `"ui-observation"`。EFFECT 已 leftover 钉 RECEIPT+effectReceiptRef 兄弟信封；JOIN 抽出 RECEIPT，不是 wrapping RECEIPT leftover-pin effectReceiptRef。VIEW wrapping EFFECT leftover-pin resultingObservationRef 是另一闭集，不得重冻。不解 wait / bounds / persist。不调用 EFFECT / VIEW / SIGHT / COMMIT / PREPARE / ACTION / INTENT / EXPIRE / OBSERVE / kernel `validateExactRef`。不发明 `UI_JOIN_INVALID` / `UI_VIEW_INVALID` / `UI_EFFECT_INVALID` / `UI_RECEIPT_INVALID`。缺 `resultingObservationRef` 不得退回 RECEIPT。RECEIPT 合法六键对本刀非法。本刀合法七键对 RECEIPT 非法。EFFECT 合法七键对本刀非法。VIEW 合法八键对本刀非法。禁止 wrapping RECEIPT leftover-pin effectReceiptRef。禁止 wrapping EFFECT leftover-pin resultingObservationRef。禁止 wrapping VIEW leftover-pin wait/bounds/fingerprint。禁止 wrapping SIGHT leftover-pin resourceRefs/fingerprint。禁止 dual-required。

- **Surface：** `packages/sdk/src/ui-control/core/domain/action-receipt-join.ts#validateUiActionReceiptJoinV1`。无 public export。
- **输入 / 输出：** closed 七键 → frozen RECEIPT 六键 + `resultingObservationRef`。前六键为 RECEIPT frozen 成功值。`resultingObservationRef` leftover ExactRef `"ui-observation"`。
- **稳定错误：** `UI_ACTION_INVALID` 及 RECEIPT 原样码。本切片不发 `UI_JOIN_INVALID` / `UI_VIEW_INVALID` / `UI_EFFECT_INVALID` / `UI_RECEIPT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-025`。001-RECEIPT 回归。不要冻 001 整页。
- **版本：** `1`。wait / bounds / persist / leftover 钉 modifiers / leftover 钉 fingerprint / leftover 钉 effectReceiptRef / wrapping RECEIPT leftover-pin effectReceiptRef / wrapping EFFECT leftover-pin resultingObservationRef / wrapping VIEW leftover-pin wait/bounds/fingerprint / wrapping SIGHT leftover-pin resourceRefs/fingerprint / 独立 `{ resultingObservationRef }` / 整包喂 RECEIPT / 缺 resultingObservationRef 退回 RECEIPT / 抽出 EFFECT/VIEW / dual-required / 重冻 EFFECT / 重冻 VIEW / 标 001 ready 为 breaking。

## CTR-ITEM-31-026 UI-control wait action domain（001-WAIT）

`WO-ITEM-31-001-WAIT` 冻结 `validateUiActionWaitV1`：闭集 `{ action }`。必须调用 001-B。只传 `{ kind }`。`kind` 必须 `"wait"`。`timeoutMs` leftover 钉 finite number，禁止 `-0`。`condition` extra（公式未钉，禁止 leftover 钉 identity，禁止发明 wait condition dialect）。不解 modifiers / bounds / Host。不 persist。不发明 `UI_WAIT_INVALID`。不改 ACTION 产品。

- **Surface：** `packages/sdk/src/ui-control/core/domain/action-wait.ts#validateUiActionWaitV1`。无 public export。
- **输入 / 输出：** closed `{ action }` → frozen `{ kind:"wait", timeoutMs }`。
- **稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_WAIT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-026`。001-B 回归。不要冻 001 整页。
- **版本：** `1`。`UiWaitCondition` 文法 / leftover 钉 condition identity / leftover 钉 modifiers / leftover 钉 bounds / persist / Date / wrapping ACTION 产品收 wait / wrapping KEY leftover-pin modifiers / wrapping OBSERVE leftover-pin bounds / 标 001 ready 为 breaking。

## CTR-ITEM-31-027 UI-control key+modifiers 信封 domain（001-MOD）

`WO-ITEM-31-001-MOD` 冻结 `validateUiActionKeyModifiersV1`：闭集 `{ action }`。必须抽出 KEY `{ kind, key }` 调用 `validateUiActionKeyV1`。只传 `{ action:{ kind, key } }`。`modifiers` leftover 钉 dense identity 数组。禁止发明键盘枚举。禁止 leftover 钉 uniqueness / max。空数组合法。缺 `modifiers` 不得退回 KEY。不解 `UiWaitCondition` / bounds / Host。不 persist。不发明 `UI_MODIFIERS_INVALID`。不改 KEY / ACTION 产品。

- **Surface：** `packages/sdk/src/ui-control/core/domain/action-key-modifiers.ts#validateUiActionKeyModifiersV1`。无 public export。
- **输入 / 输出：** closed `{ action }` → frozen `{ kind:"key", key, modifiers }`。
- **稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_MODIFIERS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-31-027`。001-KEY 回归。001-ACTION 回归。不要冻 001 整页。不要改 KEY / ACTION 产品。
- **版本：** `1`。键盘枚举 / leftover 钉 uniqueness / leftover 钉 max / leftover 钉 `condition` identity / leftover 钉 bounds / persist / Date / wrapping KEY leftover-pin `key` / wrapping WAIT leftover-pin timeoutMs / wrapping OBSERVE leftover-pin bounds / wrapping KEY 产品收 modifiers / wrapping ACTION 产品收 modifiers / 标 001 ready 为 breaking。

## CTR-ITEM-31-028 UI-control module-local core（007）

`WO-ITEM-31-007` 把已验收 Domain 收入 `ui-control/core/{domain,index.ts}`。不改变 action/observe/receipt/intent 信封行为与错误码；无 public export、无 application/ports/adapter 空壳、无旧路径 shim。不实现 001-MOD。

- **Surface：** source-internal `packages/sdk/src/ui-control/core/index.ts`。既有文件改挂 `core/domain/` 下同名路径。不是 package public。
- **输入 / 输出：** 既有函数/类型/错误保持；只改 specifier。core index 精选导出，不用 `export *`。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-31/p0 topology + 既有 focused suites。无真实 public/composition consumer。
- **版本：** topology revision `1`。恢复旧路径 shim、core 再 import Host/Admin/adapters、空 application/ports 壳为 breaking。

## 5. 安全与资源上限

- Observation 正文、DOM、accessibility tree 和 screenshot 默认是 untrusted data；不得进 system/developer instruction channel，不得改变 policy/strategy/tool registry。
- Screenshot/DOM/accessibility 大对象一律进 ResultResource；event/error/TaskBoard/Tool observation 只保留 safe summary、kind、size、fingerprint、resource ref。
- Adapter 不读/返回 password manager、credential store、clipboard secret、cookie/auth header；敏感区域必须由 Host redaction 或整个 observation deny。
- `UiObservationBounds` 必须冻结 max width/height/nodes/bytes/frames-per-second/total frames/total bytes/deadline；`UiActionBounds` 必须冻结 max actions/concurrency/text bytes/wait timeout。分配或 dispatch 前检查。
- UI action 幂等只防止本地重复 commit，不承诺目标 App 副作用 exactly-once。无 durable receipt 的 dispatch 后崩溃只进 reconciliation。
- Browser/desktop adapter 切换会产生新 capability truth/strategy resolution，不得在 running Attempt 中 silent re-resolve。

## 6. 生命周期与兼容

```text
UiTarget: detached → ready → observing | closing → closed | unavailable
UiObservation: captured → published | rejected | expired | stale
UiActionIntent: prepared → awaiting-approval | authorized → consumed | expired | denied
UiActionAttempt: prepared → dispatching → succeeded | failed | cancelled | reconciliation-required
```

- 只能向后增加 optional observation/action kind；删除 kind、改变 effect class、stale 判定、恢复或 redaction 语义为 breaking/security review。
- 新 adapter 版本必须先通过 CTR-001/004/005 通用 conformance；不能通过增加 adapter-specific public error/state 绕过。
- ITEM-26 P2 remote adapter 只能实现 `UiControlPort/v1` 并提供 remote attestation/capability truth，不能修改本合同。
