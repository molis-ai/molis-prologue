# ITEM-31 UI-control 计划

## 1. Outcome 与 owner

ITEM-31 交付 Browser 与 Desktop/Computer Use 共用的无 UI 执行合同、P0 本地 adapter、P0 系统 Tool adapter、Runtime/TestKit composition 与威胁模型证据。

它唯一拥有：

- `UiControlPort` 的 observe / prepareAction / execute / status / cancel / close 语义；
- browser/desktop target、observation、action intent/attempt/receipt 的领域类型与状态机；
- stale observation 零动作、脱敏、不可信 observation、崩溃不重放与资源上限的 conformance oracle。

ITEM-14 只拥有 `browser-control` / `desktop-control` 的 Tool broker 薄包装；ITEM-12/10/04/24 分别仍拥有 Policy、Pending/Effect、Operation/Attempt/journal 与 audit/privacy。ITEM-26 是 P2 staged consumer：未来只能在 ITEM-31 本地 Contract 已冻结后实现 remote execution-environment adapter，不能成为 ITEM-31 P0 hard prerequisite、定义第二套 UI-control API 或改变本地 Browser/Desktop 验收。

## 2. 覆盖与非目标

| 类型 | 内容 |
|---|---|
| Primary requirements | `H-13`、`H-14` |
| Composite / consumer | `R-10` ui-control slot、`T-21` browser/desktop Tool、`SEC-05/07/09/10`、`AC-28`；`AC-29` 的 Quick App preset/starter primary owner 为 ITEM-01，ITEM-31 只可作为其可选 capability target |
| P0 browser | launch/attach、navigate、DOM/accessibility/screenshot observe、typed pointer/key/text/navigation、wait/cancel/close |
| P0 desktop | application/window/accessibility/screenshot observe、typed pointer/key/text、wait/cancel/close |
| 非目标 | Browser/Desktop UI，任意 JavaScript/macro eval，CAPTCHA 绕过，隐式 credential autofill，远程云桌面，多人共享屏幕，视觉准确率承诺 |

## 3. 依赖与调用链

| 依赖 | 消费合同 | 不可越界 |
|---|---|---|
| ITEM-01 | strategy registry / capability truth / package exports | 不自建 Runtime/composition root |
| ITEM-02 | Host handshake、Clock/identity/storage boundary | 不读 Host 内部对象 |
| ITEM-04 | Operation/Attempt/ResultResource/event cursor | 不写第二 journal |
| ITEM-10 | Effect fence、Pending/approval/reconciliation | 不创建私有 confirm 状态 |
| ITEM-12 | Policy evaluator / permission receipt | adapter 不自判 allow |
| ITEM-14 | Tool broker / scheduler | ITEM-31 不写 Tool registry/broker |
| ITEM-24 | privacy/redaction/audit projection | observation 正文不进 event/error |
| ITEM-26 | P2 remote execution adapter（staged consumer） | 不阻塞 P0、不改 facade/state/error，不把 remote environment 当默认 target |

```text
App/model request
→ ITEM-14 system Tool adapter
→ ITEM-31 observe(target, bounds)
→ bounded/redacted observation receipt + ResultResource refs
→ ITEM-31 prepare typed action(observationRef, targetRef, args)
→ ITEM-12 Policy + ITEM-10 Pending/Effect grant
→ Host capability revalidation + dispatch fence
→ browser/desktop adapter execute/status/cancel/close
→ canonical receipt/reconcile + ITEM-04/24 event/audit projection
```

## 4. 原子 Actions

| Action | 输入 / prerequisite | 交付物与唯一 write owner | 失败与交接 |
|---|---|---|---|
| `ACT-ITEM-31-001` | `CTR-ITEM-31-001/004/005`、`BEH-ITEM-31-001～010`、FX-001/002/005 | `packages/sdk/src/ui-control/domain/types.ts`、`errors.ts`、`observation-state.ts`、`ports/ui-control-port.ts`、`packages/sdk/test/item-31/domain.test.ts`、`stale-observation.test.ts`；ITEM-31 | domain 状态/错误/安全上限需变更则 `contract_review_required`；禁止目录 glob。001 leftover wait action Domain 已独立切片为 [`WO-ITEM-31-001-WAIT`](./work-orders/WO-ITEM-31-001-WAIT.md)（`timeoutMs` finite number；`condition` extra）；不得借本 Action 标 ready |
| `ACT-ITEM-31-002` | ACT-001、`CTR-ITEM-31-002`、FX-001/003 | `packages/sdk/src/ui-control/adapters/browser/browser-ui-control-adapter.ts`、`browser-dependency-resolver.ts`、`packages/sdk/test/item-31/browser.test.ts`；ITEM-31 | Playwright 或其他代码引入前必须登记 `VENDOR.md`；不下载/执行未登记二进制 |
| `ACT-ITEM-31-003` | ACT-001、`CTR-ITEM-31-003`、FX-001/004 | `packages/sdk/src/ui-control/adapters/desktop/desktop-ui-control-adapter.ts`、`desktop-host-fragment.ts`、`crates/prologue-host-tauri/src/ui_control.rs`、`packages/sdk/test/item-31/desktop.test.ts`；TS/Rust 均由 ITEM-31 本 Action 分文件拥有 | 缺 accessibility/screenshot/input capability 显式 unavailable；Mock 不代替真实 Host 证据 |
| `ACT-ITEM-31-004` | ACT-001～003、ITEM-01/10/12/14/24 exact CTR | `packages/sdk/src/ui-control/application/ui-control-service.ts`、`ui-control-recovery.ts`、`ui-control-redaction.ts`、`packages/sdk/src/composition/ui-control-module.ts`、`packages/sdk/test/item-31/effect-recovery.test.ts`、`redaction-limits.test.ts`；ITEM-14-owned Tool adapter 由交接 manifest 引用 | 任一绕过 Effect/Policy/Host 的需求立即停止；不直改 ITEM-14-owned files |
| `ACT-ITEM-31-005` | ACT-001～004、FX-001～006 | `packages/sdk/src/testing/ui-control-test-kit.ts`、`packages/sdk/test/item-31/parity.test.ts`、`threat-model.test.ts`、`docs/items/ITEM-31-ui-control/threat-model.md` | stale/deny/crash/redaction/limit/Mock parity 任一缺失则不得交付；禁止目录 glob |
| `ACT-ITEM-31-006` | ACT-005、ITEM-01 package/API gates、`AC-28` | `packages/sdk/src/public/ui-control/index.ts`、`packages/sdk/test/public/ui-control-package.test.ts`、`examples/minimal-agent/src/ui-control-adapter.ts` | 不改 root export/Quick App preset owner；不承诺未装配 adapter；执行者 证据交维护者复核；禁止目录 glob |

## 5. Fixture / oracle

| ID | 路径 | 性质 | 验收测试 |
|---|---|---|---|
| `FX-ITEM-31-001` | `packages/sdk/test/item-31/fixtures/contract-matrix.v1.json` | hand-authored synthetic | browser/desktop 共用 command/state/error 集，无 adapter-specific public branch |
| `FX-ITEM-31-002` | `packages/sdk/test/item-31/fixtures/stale-observation.v1.json` | virtual target revisions | observation/target/policy/Host 任一 fingerprint 漂移则 dispatch=0 |
| `FX-ITEM-31-003` | `packages/sdk/test/item-31/fixtures/browser-script.v1.json` | local inert HTML + accessibility tree | navigate/observe/action/wait/cancel/close 顺序、frame/selector 漂移与字节上限 |
| `FX-ITEM-31-004` | `packages/sdk/test/item-31/fixtures/desktop-script.v1.json` | synthetic window/accessibility driver | app/window replacement、focus drift、typed input、cancel/unknown |
| `FX-ITEM-31-005` | `packages/sdk/test/item-31/fixtures/redaction-untrusted.v1.json` | synthetic password/PII/prompt-injection pixels/text | event/error/model view 无原文；untrusted marker/provenance 存在 |
| `FX-ITEM-31-006` | `packages/sdk/test/item-31/fixtures/crash-limits.v1.json` | deterministic fault/virtual clock schedule | dispatch 前 crash 可安全取消；dispatch 后无 receipt 只 reconcile；帧/频率/bytes/action/deadline 超限零动作 |

## 6. Validation

| ID | argv | cwd | timeout | exit | 证明 |
|---|---|---|---|---|---|
| `VAL-ITEM-31-001` | `corepack pnpm exec vitest run packages/sdk/test/item-31/domain.test.ts packages/sdk/test/item-31/stale-observation.test.ts` | repo root | 240s | 0 | CTR-001/004；BEH-001～004/008/009 |
| `VAL-ITEM-31-002` | `corepack pnpm exec vitest run packages/sdk/test/item-31/browser.test.ts packages/sdk/test/item-31/desktop.test.ts` | repo root | 600s | 0 | CTR-002/003；BEH-001/003/005/006 |
| `VAL-ITEM-31-003` | `corepack pnpm exec vitest run packages/sdk/test/item-31/effect-recovery.test.ts packages/sdk/test/item-31/redaction-limits.test.ts` | repo root | 360s | 0 | CTR-004/005；BEH-002～009 |
| `VAL-ITEM-31-004` | `corepack pnpm exec vitest run packages/sdk/test/item-31/parity.test.ts packages/sdk/test/public/ui-control-package.test.ts` | repo root | 300s | 0 | CTR-006；BEH-010；H-13/H-14/AC-28 |
| `VAL-ITEM-31-005` | `corepack pnpm exec tsc -p packages/sdk/tsconfig.json --noEmit` | repo root | 120s | 0 | public/port/API types |

## 7. 退出门

- H-13/H-14 各有 same-priority Work Order 生产 owning CTR/BEH 并绑定上述 fixture/validation。
- Browser/Desktop 的 public types、state/error/effect class 是同一 exact set，adapter 只差 target-specific selector/window handle。
- stale observation、hard deny、approval deny、Host truth drift 时 action dispatch count = 0。
- dispatch 后崩溃无 durable receipt 只进 `reconciliation_required`，自动重播 count = 0。
- 截图/DOM/accessibility 大内容只进 ResultResource；event/error/Board/Tool result 只有有界脱敏摘要/ref。
- Runtime/Mock 同 Contract/状态机；Mock 不伪造真实 OS/Browser 安全或视觉准确率。
- `@prologue/sdk/ui-control` 可从 packed tarball clean consumer 导入；deep import/adapter raw object 均被拒绝。
