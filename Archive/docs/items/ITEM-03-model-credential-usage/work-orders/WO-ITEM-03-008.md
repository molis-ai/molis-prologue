# WO-ITEM-03-008 技术任务书（Model resolution）

> 这是本 Work Order 的唯一开工入口。稳定类型、比较算法、preimage、错误优先级、`prepareUse` digest 映射、receipt 字段来源与 `FX-ITEM-03-024` 38 行 oracle 以 ITEM-03 Contract `1.0.0-rc.19` / Behavior `1.0.0-rc.17` 为准；本页只冻结本切片范围、顺序、allowlist 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-008` |
| 设计状态 | `ready` |
| 执行状态 | `done` |

**最终验收：`ACCEPT`。** VAL-033～036 绿；focused 3/3；architecture `ARCHITECTURE_VALID`。layer 修正后 Domain 不再 import Application。
| 优先级 / Milestone | `P0` / `M2` |
| 当前设计基线 | ITEM-03 Contract `1.0.0-rc.19` / Model catalog schema `1` / resolution input·requirement·receipt schema `1` |
| 迁移分类 | Adeptify purpose+receipt 概念=`借鉴`；bundle 投影、closed requirement、ITEM-06 lease=`全新实现`。不复制 Adeptify 源码，无 latest/fallback/single-candidate |
| 已验收前置 | `WO-ITEM-03-001/001-A/005/007`、`WO-ITEM-06-005/006/006-A` 均 `ready / done / accepted` |

## 0. Readiness 裁决

| ID | 裁决 | owner |
|---|---|---|
| 旧 `BLOCK-03-008-01/04` | 保持关闭。freeze source 与共享 Provider registry 已 accepted | ITEM-06 / ACT-001-A |
| `BLOCK-03-008-02` | **关闭。** Contract ACT-008 已冻结 `prepareUse` 从 closed receipt 重算 `capabilityContextDigest`：`source==="purpose_binding"` → FRAME 写 `"purpose"`，`purposeBinding` 必填，selector=`purposeBinding.purpose`；`source==="exact"` → purpose 缺省（receipt digest 帧 `EMPTY`），selector=`modelRef`。writer 不得猜测 | ITEM-03 |
| `BLOCK-03-008-03` | **关闭。** 唯一 durable truth 是 accepted ITEM-06 bundle。receipt 只投影 `frozenBundleRef + frozenBundleReceiptDigest`。禁止 `ExactRef<"model-resolution-receipt">` / 第二 ledger | ITEM-03 |
| `BLOCK-03-008-05` | **关闭（选项 a）。** ACT-008 receipt **无** Policy proof 字段。能力只做 ITEM-03 纯 `required ⊆ Model ⊆ Provider` 比较。ITEM-12 proof 移到 ACT-010/012 | ITEM-03 消费缝；ITEM-12 仍是 Policy producer |
| `BLOCK-03-008-06` | **关闭。** 采用 CTR-ITEM-06-005 已签 lease 不追溯撤销；本 WO 不写 ITEM-04/10 fence，不发明 `recordGuardDigest`。dispatch fence 仍归 ACT-010 / ITEM-04 | ITEM-03 消费缝 |
| `BLOCK-03-008-07` | **关闭。** Contract ACT-008 `FX-ITEM-03-024` 已冻结 38 个 caseId、closed row schema、每行 expectedCode/F/C/A/winner/fault，以及四条 positive 的 pinned Clock/owner/seed/idempotency `digestInputs`。`VAL-ITEM-03-033` 核验这些 ID 与 required keys，不只数 4/18/4/12 | ITEM-03 Contract / Plan |

无剩余 ITEM-03-owned blocker。ITEM-12 / ITEM-04 / ITEM-10 未接受的 producer **不是** 本切片开工前置，因为本 receipt/`prepareUse` 不调用它们。

## 1. 功能与目标

把 ACT-007 exact Model 或 purpose binding 变成可供后续 ModelCall 使用、不可 silent-latest 的 resolution receipt。

用户结果：

- exact 只用 caller 指定 revision；purpose 冻结同一 `model` registration 的 singleton + target Model，无混合 epoch。
- receipt 绑定 Runtime-derived session / optional operation、selection、frozen Model、Credential exact ref、Provider descriptor 与 closed requirement。
- purpose 缺失/漂移、Model stale/disabled、Credential 非 ready/provider 不匹配、能力不足、Provider 未 reattach 或 descriptor 漂移，都在 dispatch 前失败。
- Model 更新/删除不把旧 receipt 切到 latest；restart 只从 accepted bundle + current-process exact reattach 恢复。

非目标：Model/Credential/purpose mutation、Provider callback registry、Policy evaluator、Operation/Effect fence、network、`authorizeUse`、Provider dispatch、latest/fallback、第二 resolution/ledger/codec/registry、保存 callback/lease/secret/endpoint/prompt、改 Rust/Host、新增 public export（facade 仍归 ACT-019）。

需求：`M-02`、`M-08`、`SEC-01`、`SEC-04`、`SEC-14`。行为：`BEH-ITEM-03-001/002/009/011/012/034`。

## 2. 必要背景与系统边界

| source | 本任务允许消费的唯一事实 |
|---|---|
| ACT-001-A | full descriptor → ITEM-06 `resolveUseLease`；原 adapter identity；无 raw resolve |
| ACT-005 | `CredentialAdminService.inspect`；不调用 `authorizeUse` |
| ACT-007 | typed Model/purpose catalog、binding bytes、`preserve_frozen_snapshot` |
| WO-ITEM-06-005 | `freeze` / `readBundle` / `resolveForUse`；`capabilityContextDigest` 只做 equality |
| WO-ITEM-06-006/006-A | 每 Runtime 唯一 attachment registry |
| WO-ITEM-02-001/002-D | `sha256Digest`、`ExactRef` / `canonicalExactRefBytes` |

| 文件 | 职责 | 禁止 |
|---|---|---|
| `packages/sdk/src/model/domain/resolution.ts` | closed types/bytes、纯比较、error factory | I/O、Store、Policy、fence |
| `packages/sdk/src/model/application/resolve-model.ts` | `resolve` / `prepareUse` 固定顺序 | raw Store、第二 callback map、authorize、retry |
| `packages/sdk/test/fixtures/item-03/model-resolution-use-v1.json` | `FX-ITEM-03-024` literal oracle | production helper 生成 expected |
| `packages/sdk/test/item-03/model-resolution.test.ts` | contract/behavior/call-count/race/mutation-kill | 改 predecessor、真实 network/key |

## 3. 架构位置与调用链

```text
future runtime.models.resolve（ACT-019 thin facade）
→ ModelResolutionService.resolve
→ closed input / scope / requirement
→ ACT-007 get 或 getPurposeBinding+get
→ ITEM-06 freeze（exact 1 row / purpose same-kind 2 row）
→ inspect Credential 一次
→ ITEM-03 纯能力比较
→ ModelResolutionReceipt（bundle 投影；字段来自 frozen snapshot）

ACT-010 每次 dispatch：
→ ModelResolutionService.prepareUse(receipt)
→ 从 receipt 重算 capabilityContextDigest
→ readBundle + resolveForUse + Provider resolveUseLease
→ ITEM-04 prepareAttempt/markDispatched（本 WO 调用 0）
→ 其后才 authorize / ITEM-12 / execute
```

## 4. 技术逻辑

执行者按 Contract「ACT-008 Model resolution」实现，不得改 preimage 或另造字段。

- Input / requirement / receipt / `prepareUse` 投影：Contract 已冻结。
- `capabilityContextDigest`：`resolve` 用 `input.selection.kind`（已是 `"exact"`/`"purpose"`）。`prepareUse` **必须**从 closed receipt 重算，映射表在 Contract，不得猜测：
  - `source==="purpose_binding"` → FRAME 写 `"purpose"`（禁止写 `"purpose_binding"`）；`purposeBinding` 必填；selector = `UTF8(purposeBinding.purpose)`。
  - `source==="exact"` → `purposeBinding` 必须缺省；receipt digest 的 purpose 帧为 `EMPTY`；selector = `canonicalExactRefBytes(modelRef,"model")`，**不是** `EMPTY`。
- 三类 ITEM-03 digest、错误优先级与 Admin 投影：Contract 已冻结。
- requirement canonical bytes = 无空白、UTF-8、ECMAScript `JSON.stringify` lexical form，键序与 null 缺省与 ACT-007 相同；`input` 用 requirement 的 `text,image`。Model capabilities bytes 仍用 ACT-007 的 `image,text`。
- receipt 字段来源表：`modelFingerprint` / `providerId` / `credentialRef` / `purposeBinding.catalogRef` 只来自 frozen bundle，禁止 live get。
- receipt **禁止** Policy/proof/fence/lease 字段。
- freeze 与 ACT-007 共用 owner/Store/Clock/`preserve_frozen_snapshot`；test 用 accepted `createAdminStoredRecordCodec` + snapshot codec id `admin-snapshot-model` / `1` + ACT-007 parse/canonical 重建 codec，**不改** `admin-registration.ts`。
- factory 见 Contract `createModelResolutionService`。public 不接受 owner。`expectedSessionRef` 若注入则必须与 input.sessionRef exact 相等。

`resolve` 即使 bundle replay，也必须重跑 inspect 与能力比较。`prepareUse` 不重跑 inspect，不授权未来 dispatch。

## 5. Contract

### CTR-ITEM-03-003

**Surface：** internal `ModelResolutionService.resolve` / `prepareUse`；source files `model/domain/resolution.ts` and `model/application/resolve-model.ts`. No public `@prologue/sdk` / `@prologue/sdk/model` activation (facade remains ACT-019).

**输入 / 输出：** closed `ResolveModelInput` → `ModelResolutionReceipt` projecting ITEM-06 `frozenBundleRef + frozenBundleReceiptDigest`；`prepareUse(receipt)` 先按 receipt.source 映射重算 `capabilityContextDigest`，再返回 process-local frozen model + use lease. No second resolution ledger.

**稳定错误：** `MODEL_RESOLUTION_DENIED`、`MODEL_RESOLUTION_AMBIGUOUS`、`MODEL_CAPABILITY_MISMATCH`、`MODEL_REF_STALE`、`ATTACHMENT_MISSING`、`ATTACHMENT_MISMATCH`，以及 Credential inspect 的 `CREDENTIAL_NOT_FOUND` / `REAUTH_REQUIRED` / `CREDENTIAL_UNAVAILABLE`。receipt 无 Policy proof 字段。

**Mock / 消费方：** deterministic freeze/inspect/attachment doubles；Function/Agent/ACT-010. Mock 不声称 Host durability、Policy、fence 或 attachment authenticity。

**版本：** resolution input/requirement/receipt schema `1`；catalog schema `1`。bundle-as-truth、requirement grammar、`prepareUse` digest 映射或 proof/fence 字段变化为 breaking。

## 6. 行为与边界

无 Policy evaluator / ITEM-04 fence / authorize / dispatch 调用。失败不得留下第二 ledger。same-key replay 只投影同一 bundle。restart 未 reattach → `ATTACHMENT_MISSING`。并发六类 race 的 fence write 恒 0。`prepareUse` 不得把 `receipt.source` 原样写入 FRAME。

## 7. 验收

### 4.1 `FX-ITEM-03-024`

路径：`packages/sdk/test/fixtures/item-03/model-resolution-use-v1.json`。根键、38 个 caseId、row schema、每行 expected、四条 positive `digestInputs` 与六个 `REQ-*` canonical JSON **以 Contract ACT-008「FX-ITEM-03-024 closed oracle」为唯一字面表**。writer 只许抄写，不得另造 ID/code/count。

VAL-ITEM-03-033 必须检查那些 ID 与 required keys，不能只数 4/18/4/12。

摘要（`ok` = JSON `null`；F/C/A = freeze/credential/attachment；proof/dispatch/fence/replay 恒 0）：

| caseId | code | src | n | F | C | A | winner | fault |
|---|---|---|---:|---:|---:|---:|---|---|
| `RES-POS-exact-one-row` | ok | exact | 1 | 1 | 1 | 1 | null | null |
| `RES-POS-purpose-two-row` | ok | purpose_binding | 2 | 1 | 1 | 1 | null | null |
| `RES-POS-exact-full-option` | ok | exact | 1 | 1 | 1 | 1 | null | null |
| `RES-POS-purpose-min-tokens` | ok | purpose_binding | 2 | 1 | 1 | 1 | null | null |
| `RES-NEG-input-invalid` | MODEL_INPUT_INVALID | null | 0 | 0 | 0 | 0 | null | `input_extra_key` |
| `RES-NEG-scope-denied` | MODEL_RESOLUTION_DENIED | null | 0 | 0 | 0 | 0 | null | `scope_mismatch` |
| `RES-NEG-purpose-absent` | MODEL_RESOLUTION_AMBIGUOUS | null | 0 | 0 | 0 | 0 | null | `purpose_absent` |
| `RES-NEG-purpose-cleared` | MODEL_RESOLUTION_AMBIGUOUS | null | 0 | 0 | 0 | 0 | null | `purpose_cleared` |
| `RES-NEG-purpose-drift` | MODEL_REF_STALE | null | 0 | 0 | 0 | 0 | null | `purpose_target_stale` |
| `RES-NEG-model-stale` | MODEL_REF_STALE | null | 0 | 0 | 0 | 0 | null | `model_ref_stale` |
| `RES-NEG-model-disabled` | MODEL_RESOLUTION_DENIED | null | 0 | 1 | 0 | 0 | null | `model_disabled` |
| `RES-NEG-binding-digest-drift` | ATTACHMENT_MISMATCH | null | 1 | 1 | 0 | 0 | null | `binding_digest_drift` |
| `RES-NEG-credential-missing` | CREDENTIAL_NOT_FOUND | null | 1 | 1 | 1 | 0 | null | `credential_absent` |
| `RES-NEG-credential-reauth` | REAUTH_REQUIRED | null | 1 | 1 | 1 | 0 | null | `credential_reauth` |
| `RES-NEG-credential-unavailable` | CREDENTIAL_UNAVAILABLE | null | 1 | 1 | 1 | 0 | null | `credential_unavailable` |
| `RES-NEG-credential-provider-mismatch` | ATTACHMENT_MISMATCH | null | 1 | 1 | 1 | 0 | null | `credential_provider_mismatch` |
| `RES-NEG-capability-input` | MODEL_CAPABILITY_MISMATCH | null | 1 | 1 | 1 | 0 | null | `capability_input` |
| `RES-NEG-capability-option` | MODEL_CAPABILITY_MISMATCH | null | 1 | 1 | 1 | 0 | null | `capability_option` |
| `RES-NEG-capability-token` | MODEL_CAPABILITY_MISMATCH | null | 1 | 1 | 1 | 0 | null | `capability_token` |
| `RES-NEG-idempotency-conflict` | IDEMPOTENCY_CONFLICT | null | 0 | 1 | 0 | 0 | null | `idempotency_conflict` |
| `RES-NEG-attachment-missing` | ATTACHMENT_MISSING | exact | 1 | 0 | 0 | 1 | null | `attachment_never` |
| `RES-NEG-attachment-mismatch` | ATTACHMENT_MISMATCH | exact | 1 | 0 | 0 | 1 | null | `attachment_drift` |
| `RES-REC-bundle-commit-response-loss` | RECONCILIATION_REQUIRED | null | 1 | 1 | 0 | 0 | null | `bundle_commit_response_loss` |
| `RES-REC-receipt-response-loss` | ok | exact | 1 | 1 | 1 | 0 | null | `receipt_response_loss` |
| `RES-REC-restart-before-reattach` | ATTACHMENT_MISSING | exact | 1 | 0 | 0 | 1 | null | `restart_before_reattach` |
| `RES-REC-explicit-retry-after-bundle-commit` | ok | exact | 1 | 1 | 1 | 0 | null | `explicit_retry_after_bundle_commit` |
| `RES-CON-purpose-vs-freeze-left` | MODEL_REF_STALE | null | 0 | 1 | 0 | 0 | left | `purpose_vs_freeze` |
| `RES-CON-purpose-vs-freeze-right` | ok | purpose_binding | 2 | 1 | 1 | 0 | right | `purpose_vs_freeze` |
| `RES-CON-model-update-vs-freeze-left` | MODEL_REF_STALE | null | 0 | 1 | 0 | 0 | left | `model_update_vs_freeze` |
| `RES-CON-model-update-vs-freeze-right` | ok | exact | 1 | 1 | 1 | 0 | right | `model_update_vs_freeze` |
| `RES-CON-model-delete-vs-use-left` | ok | exact | 1 | 0 | 0 | 1 | left | `model_delete_vs_use` |
| `RES-CON-model-delete-vs-use-right` | ok | exact | 1 | 0 | 0 | 1 | right | `model_delete_vs_use` |
| `RES-CON-credential-replace-vs-inspect-left` | CREDENTIAL_UNAVAILABLE | null | 1 | 1 | 1 | 0 | left | `credential_replace_vs_inspect` |
| `RES-CON-credential-replace-vs-inspect-right` | ok | exact | 1 | 1 | 1 | 0 | right | `credential_replace_vs_inspect` |
| `RES-CON-credential-delete-vs-inspect-left` | CREDENTIAL_NOT_FOUND | null | 1 | 1 | 1 | 0 | left | `credential_delete_vs_inspect` |
| `RES-CON-credential-delete-vs-inspect-right` | ok | exact | 1 | 1 | 1 | 0 | right | `credential_delete_vs_inspect` |
| `RES-CON-attachment-detach-vs-lease-left` | ATTACHMENT_MISSING | exact | 1 | 0 | 0 | 1 | left | `attachment_detach_vs_lease` |
| `RES-CON-attachment-detach-vs-lease-right` | ok | exact | 1 | 0 | 0 | 1 | right | `attachment_detach_vs_lease` |

positive `digestInputs`：pinned owner/clock/session 见 Contract；keys `res-pos-exact-one-row` / `res-pos-purpose-two-row` / `res-pos-exact-full-option` / `res-pos-purpose-min-tokens`；purpose 两行 `selectionKindForDigest="purpose"`。fixture 不得含 secret、label、callback、raw owner、endpoint/header、prompt/body、path 或真实 Host token。只读复用 `FX-ITEM-03-005` seed，另允许 Contract 三个 localSeeds。

### 4.2 Focused 覆盖

exact one-row、purpose same-bundle two-row、closed input、purpose drift、Model stale/disabled、Credential 四态/provider mismatch、capability 三边界、idempotency same/different、shared registry restart/reattach、bundle/receipt response-loss、六类 race 两个 winner、source scan 与关键 guard mutation-kill。negative 必须固定后续 dependency call count。mutation-kill 至少覆盖：把 `"purpose_binding"` 写入 FRAME、exact 用 `EMPTY` 代替 `modelRef`、live get 回填 fingerprint/providerId/credentialRef/catalogRef。

### 4.3 Allowlist / deny

只改第 2 节四文件（`create_or_modify`）。

永久 deny：ACT-001/005/007 predecessor source/tests；ITEM-02/04/06/10/12 source；Rust/Tauri/ACL/Host；public/testing exports、API Report、examples、migration/consumer 与其他 fixture；第二 ExactRef/OwnerScope/SHA/error/bundle/ledger/registry/Policy/fence。

### 4.4 Direct validation

全部 `cwd=/Users/yijunwang/code/prologue`，expected exit `0`。argv 以 Plan `VAL-ITEM-03-033～036` 为准。

aggregate `VAL-ITEM-03-002` 必须等待本 Action accepted，不能替代 focused gates。

## 8. 失败与恢复

部分实现或测试失败只保留便于检查的 allowlist 改动，不改 predecessor、不删断言、不加第二 ledger 或 Policy proof 字段。必须改变 public/Port、preimage、错误优先级或 owner 时停止并先修订 Contract。

## 9. 开工顺序

1. 只读 CTR-ITEM-03-003 ACT-008 与 accepted freeze/catalog source。
2. 按 Contract 字面表手写 `FX-ITEM-03-024`，再用独立 Node crypto 从 pinned `digestInputs` 重算 digest；禁止 production helper。
3. 写 domain/application：先落地 `prepareUse` receipt→digest 映射与字段来源表。
4. 跑 VAL-ITEM-03-033～036。
5. 核对四文件 allowlist 与 denylist。

### Definition of Done

1. 四文件是本 WO 全部实现 diff；denylist 零修改。
2. exact/purpose 分别证明 1-row / 2-row 同一 freeze boundary；recovery 不创建第二 resolution truth。
3. receipt 无 Policy proof；`prepareUse` 的 Policy/fence/authorize/dispatch 调用恒 0。
4. Credential、纯能力、Model frozen-use、Provider attachment 每个失败分支 call count exact，并与 38 行表逐字相等。
5. receipt/error/log 无 secret、callback/token、owner 原文、endpoint/header、prompt/body、raw cause/path；lease 无 codec/serialization/export。
6. `VAL-ITEM-03-033～036` 全部 exit 0；关键 validation/order/owner/`purpose_binding`→`"purpose"` guard mutation-kill 有效。
7. Mock/production 同 validator/preimage/error/state；Mock 不声称真实 Host、Policy、attachment 或 atomic fence。

若必须改变 public/Port Contract、preimage、错误优先级、scope、owner、freeze/lease 状态机或 allowlist，立即停止并先修订本页与 Contract；不得修改相邻 Item 或加 compat shim。
