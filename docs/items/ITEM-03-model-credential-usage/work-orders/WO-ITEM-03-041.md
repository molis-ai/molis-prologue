# WO-ITEM-03-041 public Model start pre-dispatch classification

> 让真实 WebView 上 public `runtime.model.start` 在无 catalog / 无 Provider / Resolution 未组装时给出既有 Model 闭集码，而不是把「没配模型」写成 `RECONCILIATION_REQUIRED`。不是发网、不是 catalog 写入、不是 01-109 改 SDK。Memory Host 不能关闭本切片。不得把 Host/Provider smoke `not_run` 写成 pass，不得把 M2 标 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-03` / `ACT-ITEM-03-041` / `CTR-ITEM-03-097` / `BEH-ITEM-03-061` / `FX-ITEM-03-072` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused `11/11` 已闭合 unassembled → `ATTACHMENT_MISSING`。01-109 WebView 重跑仍是后继观察。不把 M2 标 complete |
| 设计复核 | revision 1 纠偏后 coordinator scoped A 级 `ACCEPT 0/0/1`；P2 为 ACT-008 purpose 缺行码（AMBIGUOUS/STALE 透传，本页不重写成 DENIED） |
| 实现复核 | scoped A 级 `ACCEPT 0/0/1`；P2 为 CTR-096 malformed lease 仍 `settleAttempt` `MODEL_INPUT_INVALID`（本页不改 03-040 production tests），且 01-109 WebView 未重跑 |
| 风险 / 完成等级 | `A` / `功能可用：shipped start 把未组装 Resolution 收成 kind=failed ATTACHMENT_MISSING；Host/Provider smoke 仍 not_run；01-109 WebView 观察未跑` |
| 直接前置 | `WO-ITEM-03-029`、`WO-ITEM-03-040`、`WO-ITEM-02-046` 均 `done/accepted`；`WO-ITEM-01-109` 观察 `model.start`=`RECONCILIATION_REQUIRED` |
| 后继 | `WO-ITEM-01-109` 重跑 typed Model；不把 M2 标 complete；不解锁 `WO-ITEM-03-018`/`WO-ITEM-03-019` 整页 |
| 迁移分类 | `适配复用`：复用 `M2ModelCallSourceV1.start`、既有 `ATTACHMENT_MISSING` / `MODEL_RESOLUTION_DENIED` / `RECONCILIATION_REQUIRED`；vendor copy=`0` |

本页 `ready/done/accepted` 不计 executable buffer。实现改 Model call source 分类，并允许 composition **只透传** 已有 `failAttemptPreparation`。01-109 重跑是后继观察。无 Provider 时允许诚实 unavailable，不得当成 typed Model 调用成功。

## 1. 功能与目标

01-109 已在真实 Wry WebView 得到 `createRuntime` `state=ready`、`projectModule({module:"model"})`=`ready+facadeBound:true`，随后 `runtime.model.start`（purpose=`chat`、无 catalog/credential/Provider）抛 `ModelDomainError` `RECONCILIATION_REQUIRED`（`retry=never`，`recovery=reconcile`）。调用方无法区分「没组装模型」与「已经发网但结果未知」。

完成后：同一 closed `start` 在 **owner-confirmed pair 之后、尚未 `markDispatched` applied、尚未 Host execute** 时，Resolution 未组装必须变成 `kind=failed` + `ATTACHMENT_MISSING`（execute=0），不得 reconcile。**`markDispatched` applied 或 Host execute 已发出** 之后的未知仍 `RECONCILIATION_REQUIRED`。Host/Provider smoke 默认 `not_run`。本页不产生一次成功的 Provider 调用。

非目标：真实 Provider 发网；读 `.env`/Keychain；把 smoke `not_run` 标 pass；Memory Host 当 WebView 证据；注入 catalog / 改 Resolution stub 实现；catalog create / `runtime.models`（03-019 leftover）；failover（03-018）；新 public 码；把 M2 标 complete。

## 2. 必要背景与系统边界

已确认生产路径（01-109 `observe-run-046-1.json`，`model.start` 21ms throw）：

```text
runtime.model = M2ModelCallSourceV1   // 全 source，含 start；modelPick 的 prepare/resume/abandon 只给 Function
createM2ModelRuntimeAttachmentV1
  resolution.resolve / prepareUse = throw RUNTIME_CAPABILITY_UNAVAILABLE   // ITEM-01 composition stub
start()
  operations.prepare → prepareAttempt   // pair 已 applied
  → replayTerminal（INVALID_TRANSITION 才继续）
  → inspectBinding
  → resolution.resolve()  // 未组装，RUNTIME_CAPABILITY_UNAVAILABLE
  今日：mapBeforePair → settleFailed → settleAttempt(prepared) = INVALID_TRANSITION
        → reconTerminal / throw reconcile
```

CTR-ITEM-03-092：pair **之前**才允许 throw `ModelDomainError`；pair **之后**只返回四 variant terminal。ITEM-04 `settleAttempt` 只接受 `dispatched|receiving`；对 `prepared` Attempt 合法 failed 命令是 `failAttemptPreparation`。今日 composition 注入的 operations 七方法 **没有** 该方法（它在 Model capture 里是 optional），所以 source 无法把 prepared 写成 `kind=failed`。

`RECONCILIATION_REQUIRED` 的既有语义（BEH-ITEM-03-007 / CTR-092）：`markDispatched` applied 或 Host execute 已发出之后、terminal 未证明。缺 catalog / Resolution 未注入发生在 pair 后、dispatch 前，不是 reconcile。

owner=ITEM-03 Model call 分类。Composition 唯一例外见 §4：透传已有 `failAttemptPreparation`。不改 Resolution stub、不注入 catalog。Host command/ACL 增量=0。

## 3. 架构位置与调用链

```text
createRuntime({app, host: createTauriHost(), startup, composition.preset})
→ runtime.model.start(01-109 closed input)
→ M2ModelCallSourceV1.start
   → prepare + prepareAttempt applied（pair 已确认）
   → resolution.resolve 未组装
   → failAttemptPreparation({errorCode: ATTACHMENT_MISSING})
   → return kind=failed（execute=0）
   → markDispatched applied 或 Host execute 已发出后的未知
      → RECONCILIATION_REQUIRED / reconTerminal
```

所属层：Model adapter `m2-model-call-source.ts`。composition 只允许透传已有 Operation 方法 `failAttemptPreparation`。不是 public 新 export，不是 catalog，不是 Host topology。

## 4. 技术逻辑

切面唯一：`markDispatched.disposition=applied` **或** Host `modelNetwork.execute` 已发出 = **post-dispatch**（未知仍 `RECONCILIATION_REQUIRED` / `reconTerminal`）。否则，在 owner-confirmed pair 之后称为 **pre-dispatch**。`authority.prepare`、`inspectBinding`、`modelNetworkHost.prepare` 的损坏 **保持** 现有 CTR-092 `reconTerminal`，不改写成 MISSING/DENIED。不要把「网络 prepare 已发出」算进 post-dispatch。

pair 前（`prepare`/`prepareAttempt` 尚未 applied）：仍允许 throw `ModelDomainError`。`operations.prepare` / `prepareAttempt` **不得**吃下面这张 Resolution 表；未列的 Operation 码保持今日 `invalid()` / `mapBeforePair` 行为，禁止把 Host 缺命令当成「没组装 Provider」。

pair 后、pre-dispatch（01-109 所在窗口）：**禁止 throw，禁止 `settleAttempt`。** 唯一出口：已验收 `failAttemptPreparation`，然后返回 `kind=failed` + 下表闭集码。`settleFailed`/`settleAttempt` 不得用于 `prepared` Attempt。

Resolution 表仅适用于 `resolution.resolve` / `prepareUse` 在 mark applied 前的 **第一次** 调用（以及同一窗口的 `modelInput.resolve` / `credential.authorizeUse` 第一次调用）。按 **Port × 阶段 × 码**，不把这三码塞进全局 `mapBeforePair`：

| Port × 阶段 | 码 | 公开码 |
|---|---|---|
| resolve / prepareUse / modelInput / credential 第一次，mark 未 applied | `RUNTIME_CAPABILITY_UNAVAILABLE`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING` | `ATTACHMENT_MISSING` |
| 同上，真实 resolve 已接入 | 透传 `MODEL_RESOLUTION_DENIED`、`MODEL_RESOLUTION_AMBIGUOUS`、`MODEL_REF_STALE`、`MODEL_CAPABILITY_MISMATCH` | 原码 |
| prepareUse 已返回 receipt 之后 adapter/lease 缺失 | 原 `ATTACHMENT_MISSING` | 原码（BEH-ITEM-03-034） |
| 同上 credential | `CREDENTIAL_NOT_FOUND` / `REAUTH_REQUIRED` / `CREDENTIAL_UNAVAILABLE` | 原码 |
| pair 后未 dispatch 的其他未知 | — | 仍 CTR-092 recon，不发明新码 |

`MODEL_NOT_FOUND` 若从真实 resolve 漏出，透传到 fixture 用 call 次序区分；**不要**为了本页 DoD 把 ACT-008 的 purpose 缺行（`MODEL_RESOLUTION_AMBIGUOUS`）或 model absent（`MODEL_REF_STALE`）改写成 `MODEL_RESOLUTION_DENIED`。01-109 现路径只有 stub，只会碰到 `ATTACHMENT_MISSING`。

composition 最小例外（不是 01-026 激活、不改 stub、不注入 catalog）：`m2-runtime.ts` 现有 operations 对象 **只增加** `failAttemptPreparation: kit.operations.failAttemptPreparation.bind(kit.operations)`。缺该方法时本切片无法闭合 01-109，不得用 reconcile 顶替。

禁止：catalog create；发网；把 unassembled 留在 reconcile；对 `prepared` 调用 `settleAttempt`；把 network_prepare 损坏改成 MISSING。

## 5. Contract

### CTR-ITEM-03-097

- **Surface：** 无新 public export、command、ACL。生产 `runtime.model.start` 与 `M2ModelCallSourceV1.start` 输入闭集不变。
- **输入 / 输出：** 输入是 01-109 已用的 closed `start` 对象。pair 前仍可 throw。pair 后、`markDispatched` 未 applied、Host execute 未发出：Resolution 未组装 → `failAttemptPreparation` 后返回 `kind=failed` `code=ATTACHMENT_MISSING`。真实 resolve 的 DENIED/AMBIGUOUS/STALE 原码透传为 `kind=failed`。`markDispatched` applied 或 Host execute 已发出后的未知 → 仍 `kind=reconciliation_required`。
- **稳定错误：** 不新增 public 码。禁止对 `prepared` 走 `settleAttempt`。禁止把 missing Provider/unassembled Resolution 写成 `RECONCILIATION_REQUIRED` 或 `completed`。
- **Mock / 消费方：** focused 驱动 shipped `createM2ModelCallSourceV1.start`（scripted Operation/resolution，禁止按 caseId 分派）。01-109 真实 WebView 是消费者观察。Memory Host / 清库假成功不能关闭本条。
- **版本：** 澄清 CTR-ITEM-03-092：reconcile 只约束 dispatch 后未知。把 pre-dispatch 缺模型写成 reconcile 为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 未组装 Resolution | 今日 composition stub `RUNTIME_CAPABILITY_UNAVAILABLE` | `kind=failed` `ATTACHMENT_MISSING`；`failAttemptPreparation`=1；Host execute=0；不 reconcile |
| 正向 真实 resolve 已有码 | `MODEL_RESOLUTION_DENIED` / `AMBIGUOUS` / `MODEL_REF_STALE` | `kind=failed` 原码透传；execute=0 |
| 负向 已 markDispatched applied 后 Host execute unknown | 既有 reconTerminal | 仍 `RECONCILIATION_REQUIRED` / `kind=reconciliation_required` |
| 负向 inspectBinding 在 dispatch 后损坏 | CTR-092 stage | 仍 reconcile；不得改成 MISSING/DENIED |
| 边界 无 Provider smoke | 01-109 不读 secret、不发网 | smoke 仍 `not_run`；本页通过 = 闭集 unavailable，不是 typed call 成功 |
| 恢复 01-109 | 同 closed start | start 返回 `kind=failed` `ATTACHMENT_MISSING`（observe 可能 `ok:true`）；不得再是 reconcile |
| 并发 / 幂等 | 同 key | 不新增 failover；不改 03-006 |

设计阶段允许修改：

```text
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-041.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现阶段额外允许：

```text
packages/sdk/src/model/adapters/m2-model-call-source.ts
packages/sdk/src/composition/m2-runtime.ts
packages/sdk/test/item-03/model-call-start-classification.test.ts
packages/sdk/test/fixtures/item-03/model-call-start-classification-v1.json
```

`m2-runtime.ts` 只允许在现有 operations 对象上增加 `failAttemptPreparation` 透传。禁止改 Resolution stub、禁止注入 catalog/credential/provider。

禁止：`packages/sdk/src/host/**`、`crates/**`、`permissions/default.toml`、public/API、`WO-ITEM-03-018`/`019` 整页 ready、01-109 改 SDK、push、Memory Host 升格、读 secret、发网。

## 7. 验收

设计-ready：

1. 九个必需章节存在；`### CTR-ITEM-03-097` 五字段闭合。
2. 页首冻死：pair 后、mark 未 applied → `failAttemptPreparation` + `kind=failed` `ATTACHMENT_MISSING`；mark applied 或 execute 已发出 → 仍 reconcile。
3. Host/Provider smoke 默认 `not_run` 仍诚实；本页完成 ≠ typed Model 成功 ≠ M2 complete。
4. `node scripts/check-docs.mjs` 退出 0。
5. fresh scoped A 级 design review=`ACCEPT` 且 Blocker/P1=`0/0`。

实现（review 通过且执行状态=`ready` 后）：

```bash
pnpm exec vitest run packages/sdk/test/item-03/model-call-start-classification.test.ts
```

DoD：

- [x] stub `RUNTIME_CAPABILITY_UNAVAILABLE` → `kind=failed` `ATTACHMENT_MISSING`；`failAttemptPreparation`=1；execute=0；不得 `settleAttempt`
- [x] 真实 resolve 的 DENIED/AMBIGUOUS/STALE 原码透传为 `kind=failed`；execute=0
- [x] markDispatched applied 或 Host execute 已发出后 unknown → 仍 `RECONCILIATION_REQUIRED`
- [x] composition 只增加 `failAttemptPreparation` 透传；不改 Resolution stub / public/API/ACL/`createTauriHost`
- [x] 不读 secret、不发网；smoke 仍 `not_run`
- [x] `node scripts/check-docs.mjs` 退出 0
- [ ] 01-109 重跑 `model.start` 不再是 `RECONCILIATION_REQUIRED`（应为 `kind=failed` `ATTACHMENT_MISSING`；本页不把 M2 标 complete；后继观察）

## 8. 失败与恢复

实现已落地：pair 后、mark 前 unassembled Resolution 走 `failAttemptPreparation` → `kind=failed` `ATTACHMENT_MISSING`。post-dispatch 未知继续 fail-closed reconcile，禁止自动重放或第二计费请求。`prepared` Attempt 必须被 `failAttemptPreparation` 终态，避免泄漏可重放半开 Operation。01-109 WebView 重跑失败则保持本页 accepted、把观察缺口留在 01-109，不回滚分类。

## 9. 开工顺序

1. composition 透传 `failAttemptPreparation`。
2. pair 后、mark 未 applied 的 resolve/prepareUse 第一次失败走 `failAttemptPreparation`，返回 `kind=failed`；禁止该窗口 `settleAttempt`。
3. Resolution 三码只在该 Port×阶段映射为 `ATTACHMENT_MISSING`；network_prepare 损坏保持 reconTerminal。
4. `FX-ITEM-03-072` + focused vitest 驱动 shipped `createM2ModelCallSourceV1.start`。
5. check-docs；01-109 重跑 typed Model。不把 M2 标 complete。

现在的问题：pair 已确认后 `resolution.resolve` 未组装，`settleAttempt(prepared)` 变成 reconcile。完成后调用方拿到 `kind=failed` `ATTACHMENT_MISSING`，Host 没有发网，Attempt 被 fail-preparation 终态。保留 mark/execute 之后未知执行的 reconcile。不做 Provider 发网、不注入 catalog、不把缺模型写成成功。
