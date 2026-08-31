# WO-ITEM-03-042 production replayTerminal ExactRef seam

> 让 shipped `createRuntime` 上的 public `runtime.model.start` 真正走到 03-041 已验收的分类：composition 把 Model 的 `{schemaVersion, operationRef}` 解包成 ITEM-04 `replayTerminal(ExactRef<"operation">)`。不是发网、不是 catalog、不是改 start 输入闭集。Memory Host 不能关闭本切片。不得把 Host/Provider smoke `not_run` 写成 pass，不得把 M2 标 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-03` / `ACT-ITEM-03-042` / `CTR-ITEM-03-098` / `BEH-ITEM-03-062` / `FX-ITEM-03-073` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。revision 1 design=`REJECT 0/1/2`：FX-073 不得用测试替身解包关闭生产 seam。revision 2 冻死 `m2-runtime.ts` 导出的 closed helper，attach 与 focused 必须调用它 |
| 设计复核 | revision 1=`REJECT 0/1/2`；revision 2 由实现闭合 P1/P2 后进入实现 |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/2`；P2 为多余键向量与 BEH-062 畸形行，本页已补 |
| 风险 / 完成等级 | `A` / `功能可用：生产 composition 把 replayTerminal 解包到 ITEM-04 Port，使 03-041 分类在真实 Operation 上可达；Host/Provider smoke 仍 not_run；01-109 WebView 是后继观察` |
| 直接前置 | `WO-ITEM-03-041` `done/accepted`；`WO-ITEM-01-109` 观察含 03-041 的 tarball 仍 `RECONCILIATION_REQUIRED` |
| 后继 | `WO-ITEM-01-109` 重跑 typed Model；不把 M2 标 complete；不解锁 `WO-ITEM-03-018`/`WO-ITEM-03-019` 整页 |
| 迁移分类 | `适配复用`：复用已验收 `failAttemptPreparation` / `ATTACHMENT_MISSING` / ITEM-04 `replayTerminal(ExactRef)`；vendor copy=`0` |

本页计入 executable buffer，直到 accepted。composition 只允许把 `replayTerminal` 从直传改成 closed 解包。不改 Resolution stub、不注入 catalog、不改 `m2-model-call-source.ts` 的 wrapper 形状（scripted 测试仍吃 `{schemaVersion, operationRef}`）。

## 1. 功能与目标

03-041 focused 12/12 把 scripted `replayTerminal` 写成「忽略入参、抛 `INVALID_TRANSITION`」，所以分类测试从来没碰到 ITEM-04 Port。01-109 真实 WebView 走 `composeItem04SessionOperationEventResourceV1`：`replayTerminal: kit.operations.replayTerminal`。ITEM-04 Contract 是 `replayTerminal(ref: ExactRef<"operation">)`。`M2ModelCallSourceV1.start` 实际传入 `{schemaVersion:1, operationRef}`。

真实 Operation 服务把该 wrapper 判成 `OPERATION_INVALID`。start 只把 `INVALID_TRANSITION` 当成「prepared/running，继续」；其它码走 `reconTerminal("attempt_prepare")`。于是 **pair 已 applied 也永远到不了 `inspectBinding` / `resolution.resolve`**，03-041 的 `ATTACHMENT_MISSING` 在生产路径上不可达。

029 production harness 已经手写解包：`service.replayTerminal(input.operationRef)`。shipped composition 没有这一层。

完成后：同一 closed `start`、真实 Operation pair、Resolution stub `RUNTIME_CAPABILITY_UNAVAILABLE`、missing binding（`MODEL_NETWORK_NOT_FOUND`）必须返回 `kind=failed` `ATTACHMENT_MISSING`。`inspectBinding` 损坏（`HOST_RESPONSE_INVALID`）仍 `reconTerminal("dispatch_prepare")`，不得改成 MISSING。Host execute=0。

非目标：改 start 入参；改 ITEM-04 `replayTerminal` 签名；注入 catalog/Provider；把 inspect 损坏改成 MISSING；发网；把 M2 标 complete；改 public/API/ACL。

## 2. 必要背景与系统边界

已确认生产调用链（Node，真实 `createOperationApplicationService`，01-109 同款 `operation.m2.observe` / `attempt.m2.observe`）：

```text
start()
  operations.prepare + prepareAttempt     // pair applied，receipt 可 project
  replayTerminal({schemaVersion:1, operationRef})
    composition 直传 → ITEM-04 OPERATION_INVALID
    → reconTerminal stage=attempt_prepare
    → resolution.resolve = 0
  解包后 ITEM-04：prepared/running → INVALID_TRANSITION → 继续
    inspectBinding MODEL_NETWORK_NOT_FOUND → resolution stub
    → failAttemptPreparation → kind=failed ATTACHMENT_MISSING
    inspectBinding HOST_RESPONSE_INVALID → reconTerminal dispatch_prepare
```

WebView `observe-run-041-1.json` 仍是 throw `ModelDomainError` `RECONCILIATION_REQUIRED`。本页先闭合「生产 Operation 根本走不到 03-041」这条已证明缝。throw 相对 return `kind=reconciliation_required` 若在解包后仍出现，记入 01-109 观察，不在本页发明第二状态机。

owner=ITEM-03 Model composition consumer。ITEM-04 Port 不改。composition 唯一例外见 §4。

## 3. 架构位置与调用链

```text
createRuntime(...)
→ composeItem04SessionOperationEventResourceV1
→ operations.replayTerminal 解包 {schemaVersion, operationRef} → ExactRef<"operation">
→ M2ModelCallSourceV1.start
   → pair applied
   → replayTerminal INVALID_TRANSITION（prepared/running）
   → inspectBinding missing → resolution.resolve 未组装
   → failAttemptPreparation → kind=failed ATTACHMENT_MISSING
```

所属层：composition `m2-runtime.ts` 对已有 ITEM-04 方法的 closed 适配。不是 public 新 export，不是 catalog，不是 Host topology。

## 4. 技术逻辑

`start` / `prepare` 继续向 captured operations 传入 `{schemaVersion:1, operationRef}`。scripted Model 测试保持该形状。

在 `m2-runtime.ts` 新增 **exported** closed helper `projectM2ModelReplayTerminalRefV1(raw)`：只接受普通对象、恰两键 `schemaVersion=1` 与 `operationRef`；`operationRef` 必须 `decodeExactRefV1(..., "operation")`；失败走现有 `rejectOptions()`（`RUNTIME_OPTIONS_INVALID`），成功返回 ExactRef。attach 的 operations 对象必须写成：

```text
replayTerminal: (raw) => kit.operations.replayTerminal(projectM2ModelReplayTerminalRefV1(raw))
```

禁止再出现 `replayTerminal: kit.operations.replayTerminal`。`FX-ITEM-03-073` 必须 import 该 helper，不得在测试里写 naive `(input as {operationRef}).operationRef`。畸形输入不得调用 ITEM-04 `replayTerminal`。

禁止：改 ITEM-04 签名去吃 wrapper；在 `m2-model-call-source.ts` 改调用形状（会打碎 scripted expect）；把 `HOST_RESPONSE_INVALID` 改写成 `MODEL_NETWORK_NOT_FOUND` / `ATTACHMENT_MISSING`；改 Resolution stub。

`inspectBinding` 损坏保持 CTR-097 / CTR-092 `reconTerminal("dispatch_prepare")`。missing row 的 `MODEL_NETWORK_NOT_FOUND`（plain Port object 或 enumerable `code` Error）继续让 start 走到 Resolution，这是 029/041 已有行为，本页只让它在真实 Operation 上可达。

## 5. Contract

### CTR-ITEM-03-098

- **Surface：** 无新 public export、command、ACL。`runtime.model.start` 输入闭集不变。ITEM-04 `replayTerminal(ExactRef<"operation">)` 不变。
- **输入 / 输出：** 生产 composition 收到 Model 的 `{schemaVersion:1, operationRef}` 后，只把其中 ExactRef 交给 ITEM-04。pair 后、prepared/running、Resolution 未组装、binding missing：返回 `kind=failed` `ATTACHMENT_MISSING`。`inspectBinding` 损坏仍 `kind=reconciliation_required` `stage=dispatch_prepare`。
- **稳定错误：** 不新增 public 码。禁止把「ITEM-04 因 wrapper 产生的 OPERATION_INVALID」留在生产路径上顶替 03-041 分类。禁止把 inspect 损坏改成 MISSING。
- **Mock / 消费方：** `FX-ITEM-03-073` 驱动真实 `OperationApplicationService` + **import 生产 `projectM2ModelReplayTerminalRefV1`** + Resolution stub。禁止测试替身解包、禁止只用 scripted `throw INVALID_TRANSITION`、禁止按 caseId 分派。source oracle：生产源码不得再含 `replayTerminal: kit.operations.replayTerminal`。01-109 WebView 是后继观察。Memory Host 不能关闭本条。
- **版本：** 澄清 CTR-097 的生产消费者：分类在 ITEM-04 replay 之后才运行。不解包为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 真实 Operation + 未组装 Resolution | composition 解包；inspect missing=`MODEL_NETWORK_NOT_FOUND`；resolve=`RUNTIME_CAPABILITY_UNAVAILABLE` | `kind=failed` `ATTACHMENT_MISSING`；`failAttemptPreparation`=1；execute=0；`resolution.resolve`=1 |
| 负向 不解包直传 ITEM-04 | `{schemaVersion, operationRef}` | `kind=reconciliation_required` `stage=attempt_prepare`；resolve=0（回归对照，证明根因） |
| 负向 inspectBinding 损坏 | `HOST_RESPONSE_INVALID` / `RUNTIME_OPTIONS_INVALID` | 仍 `reconTerminal` `dispatch_prepare`；resolve=0；不得 MISSING |
| 负向 畸形 wrapper | 多余键 / `schemaVersion≠1` / 非 operation ExactRef | helper `rejectOptions`；ITEM-04 `replayTerminal` 调用=0 |
| 边界 无 Provider smoke | 01-109 不读 secret、不发网 | smoke 仍 `not_run` |
| 恢复 01-109 | 同 closed start | 后继观察应为 `kind=failed` `ATTACHMENT_MISSING` 或诚实记录剩余 throw；不得把 Memory Host 当证据 |
| 并发 / 幂等 | N/A | 不新增 key/replay 语义，沿用 CTR-092/097 |

设计阶段允许修改：

```text
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-042.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现阶段额外允许：

```text
packages/sdk/src/composition/m2-runtime.ts
packages/sdk/test/item-03/model-call-production-start-gap.test.ts
packages/sdk/test/fixtures/item-03/model-call-production-start-gap-v1.json
```

`m2-runtime.ts` 只允许把现有 `replayTerminal` 直传改成 closed 解包。禁止改 Resolution stub / public/API/ACL/`createTauriHost` / `m2-model-call-source.ts`。

禁止：`packages/sdk/src/host/**`、`crates/**`、`permissions/default.toml`、01-109 改 SDK、push、Memory Host 升格、读 secret、发网。

## 7. 验收

设计-ready：

1. 九个必需章节存在；`### CTR-ITEM-03-098` 五字段闭合。
2. 页首冻死：生产 composition 解包 replayTerminal；真实 Operation + stub Resolution → `ATTACHMENT_MISSING`；inspect 损坏仍 recon。
3. Host/Provider smoke 默认 `not_run`；本页完成 ≠ typed Model 成功 ≠ M2 complete。
4. `node scripts/check-docs.mjs` 退出 0。
5. fresh scoped A 级 design review=`ACCEPT` 且 Blocker/P1=`0/0`。

实现（review 通过且执行状态=`ready` 后）：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-03/model-call-production-start-gap.test.ts
```

DoD：

- [x] 真实 Operation pair + **生产 helper** + missing binding + Resolution stub → `kind=failed` `ATTACHMENT_MISSING`；`failAttemptPreparation`=1；execute=0
- [x] 不解包直传 ITEM-04 → `stage=attempt_prepare`；resolve=0（对照，不能代替生产 helper）
- [x] inspectBinding `HOST_RESPONSE_INVALID` → `dispatch_prepare`；resolve=0
- [x] 畸形 wrapper → `RUNTIME_OPTIONS_INVALID`；ITEM-04 `replayTerminal`=0
- [x] source oracle：不得含 `replayTerminal: kit.operations.replayTerminal`；attach 必须调用 `projectM2ModelReplayTerminalRefV1`
- [x] composition 只增加该 helper 并改 `replayTerminal` 一行；不改 Resolution stub / public/API/ACL/`m2-model-call-source.ts`
- [x] 不读 secret、不发网；smoke 仍 `not_run`
- [x] `node scripts/check-docs.mjs` 退出 0
- [ ] 01-109 重跑是后继观察；不把 M2 标 complete

## 8. 失败与恢复

解包失败不得把 wrapper 交给 ITEM-04。prepared/running 的 `INVALID_TRANSITION` 继续 start。post-dispatch 未知继续 fail-closed reconcile。01-109 若仍 throw，保持本页对 seam 的验收、把剩余观察留在 01-109，不回滚 03-041 分类。

## 9. 开工顺序

1. composition 对 `replayTerminal` 做 closed 解包。
2. `FX-ITEM-03-073` 用真实 Operation 服务证明 ATTACHMENT_MISSING 与两个负向对照。
3. check-docs。01-109 重跑。不把 M2 标 complete。

现在的问题：生产 `replayTerminal` 因入参形状永远到不了 03-041。完成后真实 Operation 上的未组装 Resolution 返回 `kind=failed` `ATTACHMENT_MISSING`。保留 inspect 损坏与 dispatch 后未知的 reconcile。
