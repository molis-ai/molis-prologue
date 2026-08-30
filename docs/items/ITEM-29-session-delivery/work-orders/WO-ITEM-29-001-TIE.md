# WO-ITEM-29-001-TIE Delivery timed snapshot ATTEMPT+responseRef 信封 Domain（无 hop / 无 persist / 无 Date）

> 本页是 ACT-ITEM-29-001 的 **001-TIE** 唯一开工入口。实现者只读本页、CTR-ITEM-29-035、公共类型 `DeliverySnapshot` 的 ATTEMPT 四键 + `responseRef`、已验收 [`001-ATTEMPT`](./WO-ITEM-29-001-ATTEMPT.md)、[`001-REPLY`](./WO-ITEM-29-001-REPLY.md) 兄弟信封。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ envelope, state, revision, dispatchAttempt, responseRef }` → **必须抽出** ATTEMPT 四键。**不是** ATTEMPT 再包一层 dispatchAttempt。**不是** 独立 `{ responseRef }` wrap。**不是** 抽出 ACK。**不是** wrapping CLAIM leftover-pin responseRef（ACK 六键另一闭集，不得重冻 ACK）。**不是** wrapping ATTEMPT leftover-pin terminalReceiptRef（CLAIM 五键 SKIP 形，不得重冻 CLAIM）。**不是** 抽出 REPLY。**不是** wrapping REPLY leftover-pin dispatchAttempt。**不是** 抽出 TERM。**不是** 抽出 SPAN。**不是** wrapping PARENT leftover-pin replyTo。**不是** wrapping ACK leftover-pin hopCount。**不是** wrapping 29-JOIN leftover-pin hopCount / fingerprint / persist。**不是** leftover 钉 hopCount。**不是** leftover 钉 terminalReceiptRef。**不是** leftover 钉 fingerprint / persist / context / labels。**不是** Date 解析器。**不是** fingerprint digest。**不是** persist。**不是** 可选缺省退回 ATTEMPT。**不是** classify 微 WO。**不得把 29-001 / 31-001 / 20-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 17-001 / 16-001 / 15-001 整页标 ready。** 不得改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY / CAS / TERM / REPLY / LINK / PARENT / ATTEMPT / CLAIM / ACK / JOIN 产品函数体。不得占用 `FX-ITEM-29-001`～`034`。字母名是 **`TIE`**。路径 `WO-ITEM-29-001-TIE`。不得用 JOIN（`WO-ITEM-29-001-JOIN` 已存在）。不得用 LINE（29-LINE veto）。不得用 ACK（`WO-ITEM-29-001-ACK` 已存在）。路径与 `WO-ITEM-17-001-TIE` 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-TIE` / `CTR-ITEM-29-035` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + ATTEMPT 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateDeliverySnapshotTieV1`。**不覆盖** hop 派生 / fingerprint / persist / Date / wrapping ATTEMPT leftover-pin terminalReceiptRef / wrapping CLAIM leftover-pin responseRef / leftover 钉 hopCount / leftover 钉 terminalReceiptRef / 001 整页 |
| 已完成前置 | `WO-ITEM-29-001-ATTEMPT` `done/accepted`。本刀必须调用 ATTEMPT。不得把 `responseRef` 喂给 ATTEMPT。**禁止**调用 ACK / CLAIM / REPLY / TERM / SPAN / TIME / CORE / JOIN envelope / kernel `validateExactRef` |
| 直接后继 | leftover JOIN+context nested labels 信封已由 [`001-CTX`](./WO-ITEM-29-001-CTX.md) 领取。leftover hop 派生 / fingerprint digest / persist / DeliveryContext extra refs 仍开。001 整页仍 blocked。不得把 29-001 / 31-001 / 20-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 17-001 / 16-001 / 15-001 标 ready |
| 迁移分类 | `适配复用` 001-ATTEMPT + ExactRef leftover（16-JOIN wrapping COVER leftover-pin parentCheckpointRef 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 ATTEMPT 四键 + `responseRef` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"delivery"`） |
| `02` hop 派生 / fingerprint digest / persist / context / labels | **out of scope** |
| `03` wrapping ATTEMPT leftover-pin terminalReceiptRef / wrapping CLAIM leftover-pin responseRef / wrapping PARENT leftover-pin replyTo / wrapping ACK leftover-pin hopCount / wrapping 29-JOIN leftover-pin hopCount/fingerprint/persist / Date / dual-required | **out of scope** |
| `04` 29-001 / 31-001 / 20-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 17-001 / 16-001 / 15-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **timed snapshot ATTEMPT+responseRef 信封 Domain** 半边。不把 001 标 ready。hop / persist / digest / context / labels 仍开。禁止独立 `{ responseRef }` wrap。禁止可选缺省退回 ATTEMPT（缺 `responseRef` 必须 `DELIVERY_INVALID`，不得当 ATTEMPT 成功）。禁止发明 `DELIVERY_TIE_INVALID` / `DELIVERY_ACK_INVALID` / `DELIVERY_CLAIM_INVALID` / `DELIVERY_REPLY_INVALID`。禁止 `new Date`。禁止调用 ACK（ACK 六键含 `terminalReceiptRef`；抽出 ACK 会把本刀变成 wrapping CLAIM leftover-pin `responseRef`，重冻 ACK）。禁止调用 CLAIM（抽出 CLAIM 会把本刀变成 wrapping ATTEMPT leftover-pin `terminalReceiptRef`，重冻 CLAIM）。禁止调用 REPLY（REPLY 五键缺 `dispatchAttempt`、含 `terminalReceiptRef`；抽出 REPLY 会把本刀变成 wrapping REPLY leftover-pin `dispatchAttempt`，对公共类型不诚实）。禁止抽出 TERM。禁止抽出 SPAN。禁止 wrapping PARENT leftover-pin replyTo。禁止 wrapping ACK leftover-pin hopCount。禁止 wrapping 29-JOIN leftover-pin hopCount / fingerprint / persist。禁止 leftover 钉 hopCount。禁止 leftover 钉 terminalReceiptRef。禁止 leftover 钉 fingerprint / persist / context / labels。禁止 dual-required 两枚 NEW 键。禁止调用 TIME / CORE / JOIN envelope 产品。禁止调用 kernel `validateExactRef`。禁止重冻 ACK。禁止重冻 CLAIM。

ATTEMPT 已收口四键，把 `responseRef` 当 extra（FORBIDDEN 含 `responseRef`）。extra `responseRef` 仍为 ATTEMPT extra。公共类型写 `responseRef?: ExactRef<"delivery">`。REPLY 已 leftover 钉 TERM 四键 + `responseRef` 兄弟信封（同祖先 SPAN 的 sibling wrap）。本刀 leftover 钉该 ExactRef 为新信封必填键（sequential optional-as-required **一枚 NEW 键**）。`dispatchAttempt` 已由 ATTEMPT 收口，本刀 **只** NEW 一枚 `responseRef`。这与 16-JOIN 抽出 COVER leftover 钉 `parentCheckpointRef`（该字段已由兄弟 PARENT leftover 钉在同祖先 wrap 上）同形。ACK wrapping CLAIM leftover-pin `responseRef` 是另一闭集（CLAIM 五键 = ATTEMPT 四键 + `terminalReceiptRef`，再加 `responseRef`）；不得重冻 ACK。CLAIM wrapping ATTEMPT leftover-pin `terminalReceiptRef` 是 SKIP 形另一闭集；不得重冻 CLAIM。本刀独立可观察：ATTEMPT 合法四键对本刀非法。本刀合法五键对 ATTEMPT 非法。ACK 合法六键对本刀非法。CLAIM 合法五键对本刀非法。REPLY 合法五键对本刀非法。

## 1. 功能与目标

给 Delivery timed snapshot 一条同步 Domain：closed 五键 → 抽出 ATTEMPT 四键，leftover 钉 `responseRef` ExactRef `"delivery"`，冻结 ATTEMPT 成功值 + `responseRef` 或稳定错误。不算 digest，不解析 Date，不派生 hop，不 persist。

用户结果：合法五键得到 frozen 信封；缺 `responseRef`、extra-key、错误 kind、或 ATTEMPT/SPAN 失败则稳定 `DELIVERY_INVALID`（ATTEMPT/SPAN 原样码）。

### 1.1 leftover 钉

根闭集恰好五键：ATTEMPT 四键 + `responseRef`。

LEGAL_TIE = LEGAL_ATTEMPT + `responseRef:{kind:"delivery",id:"dlv.2",revision:1}` = `{ envelope:{ schemaVersion:1, deliveryRef:{kind:"delivery",id:"dlv.1",revision:1}, owner:{appId:"app.1",ownerSubjectId:"owner.1"}, source:{kind:"session",ref:{kind:"session",id:"sess.1",revision:1}}, recipient:{kind:"session",ref:{kind:"session",id:"sess.2",revision:1}}, correlationId:"corr.1", createdAt:"created.1", expiresAt:"exp.1", kind:"notify", body:{kind:"inline",mediaType:"text/plain",text:"hello"} }, state:"queued", revision:1, dispatchAttempt:0, responseRef:{kind:"delivery",id:"dlv.2",revision:1} }`。LEGAL_ATTEMPT 取自 `FX-ITEM-29-031` `legal-min`（四键，无 `responseRef`）。LEGAL_TIE 即 ATTEMPT extra-reply fixture 输入。

优先级：根信封 → 抽出 ATTEMPT 四键 → leftover 钉 `responseRef` ExactRef `"delivery"`。

- **必须**调用 `validateDeliverySnapshotAttemptV1`。只传 ATTEMPT 四键。ATTEMPT / SPAN 错误原样返回（`DELIVERY_INVALID` 及 ATTEMPT/SPAN 原样码）。**禁止**把 `responseRef` 放进喂给 ATTEMPT 的对象
- **禁止**把同一根对象整包喂给 ATTEMPT。这不是薄 concat
- **禁止**独立闭集 `{ responseRef }`（ExactRef wrap 过薄）。**禁止**独立 ATTEMPT 四键 wrap（ATTEMPT 已验收）
- **禁止**调用 `validateDeliverySnapshotAckV1`。ACK 与本刀是另一闭集，不是前置抽出
- **禁止**调用 `validateDeliverySnapshotClaimV1`。抽出 CLAIM 会 wrapping ATTEMPT leftover-pin `terminalReceiptRef`，重冻 CLAIM
- **禁止**调用 `validateDeliverySnapshotReplyV1`。REPLY 与本刀是兄弟，不是前置抽出
- **禁止**调用 `validateDeliverySnapshotTerminalV1` / `validateDeliverySnapshotTimedV1` / `validateDeliveryEnvelopeTimeV1` / `validateDeliveryEnvelopeCoreV1` / `validateDeliveryEnvelopeJoinV1` / `validateExactRef`
- `responseRef` leftover 钉 ExactRef `"delivery"` 三键 `{kind,id,revision}`：`kind==="delivery"`；id UTF-8 1..256 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision 整数 1..2147483647 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 REPLY / ACK / PARENT / LINK 同一套 in-domain ExactRef leftover，**不**调用 kernel `validateExactRef`
- `envelope` 对本刀 nested opaque：抽出 ATTEMPT 四键时把 `envelope` 原样传给 ATTEMPT（COVER extracted nested refs 同形），不 leftover 钉 envelope 内部
- extra including `terminalReceiptRef` / `hopCount` / `createdAt` / `context` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `DELIVERY_INVALID`，子 Domain=0
- ATTEMPT 合法四键缺 `responseRef` → 本刀 `DELIVERY_INVALID`（ATTEMPT 会接受；本刀独立可观察）。**禁止**缺省退回 ATTEMPT
- 本刀合法五键对 ATTEMPT 非法（ATTEMPT extra `responseRef`；ATTEMPT extra-reply 仍为 ATTEMPT extra）
- ACK 合法六键出现在根 → 本刀 `DELIVERY_INVALID`（含 `terminalReceiptRef`；不得抽出 ACK）
- CLAIM 合法五键出现在根 → 本刀 `DELIVERY_INVALID`（含 `terminalReceiptRef`、缺 `responseRef`；不得抽出 CLAIM）
- REPLY 合法五键出现在根 → 本刀 `DELIVERY_INVALID`（缺 `dispatchAttempt`、含 `terminalReceiptRef`；不得抽出 REPLY）
- 不发明 `DELIVERY_TIE_INVALID` / `DELIVERY_ACK_INVALID` / `DELIVERY_CLAIM_INVALID` / `DELIVERY_REPLY_INVALID`。ATTEMPT/SPAN 错误原样
- **禁止** leftover 钉 hopCount / digest / Date / persist / context / labels / terminalReceiptRef
- **禁止** wrapping ATTEMPT leftover-pin terminalReceiptRef（callee 必须是 ATTEMPT；那是 CLAIM）
- **禁止** wrapping CLAIM leftover-pin responseRef（那是 ACK）
- **禁止** wrapping PARENT leftover-pin replyTo
- **禁止** wrapping ACK leftover-pin hopCount
- **禁止** wrapping 29-JOIN leftover-pin hopCount / fingerprint / persist
- **禁止** dual-required。`dispatchAttempt` 已由 ATTEMPT 收口。本刀只 NEW `responseRef`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain` / `checkpoint/domain` / `hooks/domain` / `subagent/domain`

缺必填 → `DELIVERY_INVALID`。

成功 `{ status:"ok", value:{ envelope, state, revision, dispatchAttempt, responseRef } }`，其中前四键为 ATTEMPT frozen 成功值，`responseRef` leftover frozen。成功值不得含 `terminalReceiptRef` / `hopCount` / `fingerprint` / `persist` / `context`。

### 1.2 非目标

persist；hop 派生；抽出 ACK；抽出 CLAIM；抽出 REPLY；抽出 TERM；抽出 SPAN；抽出 TIME；抽出 CORE；抽出 JOIN envelope；独立 `{ responseRef }` wrap；缺 responseRef 退回 ATTEMPT；wrapping ATTEMPT leftover-pin terminalReceiptRef；wrapping CLAIM leftover-pin responseRef；wrapping PARENT leftover-pin replyTo；wrapping ACK leftover-pin hopCount；wrapping 29-JOIN leftover-pin hopCount/fingerprint/persist；dual-required；leftover 钉 hopCount / digest / Date / persist / context / labels / terminalReceiptRef；重冻 ACK；重冻 CLAIM；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `responseRef?: ExactRef<"delivery">`。ATTEMPT FORBIDDEN 含 `responseRef`。extra-reply 仍为 ATTEMPT extra。`dispatchAttempt` 已由 ATTEMPT leftover 钉，本刀只 NEW 一枚键。REPLY 已 leftover 钉 TERM+responseRef 兄弟信封；TIE 是 ATTEMPT 四键 + responseRef。ACK wrapping CLAIM leftover-pin responseRef 是另一闭集，不得重冻。CLAIM wrapping ATTEMPT leftover-pin terminalReceiptRef 是 SKIP 形另一闭集，不得重冻。架构 `classifyPath` 只认 `delivery/domain/`。路径 `WO-ITEM-29-001-TIE`。不 import ACK / CLAIM / REPLY / TERM / SPAN / TIME / CORE / JOIN envelope 产品。ATTEMPT 四键信封保持关闭；本刀是新的五键包装信封，不改 ATTEMPT 产品。本刀不解 hop 派生 / persist / Date。17-TIE 是 SNAP+parentLink 另一路径，不得混用。

## 3. 架构位置与调用链

```text
validateDeliverySnapshotTieV1(LEGAL_TIE)
→ 根五键
→ extract ATTEMPT 四键
→ validateDeliverySnapshotAttemptV1
→ responseRef ExactRef "delivery"
→ freeze ATTEMPT value + responseRef
   或 DELIVERY_INVALID / ATTEMPT-SPAN 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-29 Domain。上游：ATTEMPT。下游：focused 测试。不跨 ITEM-15 / ITEM-16 / ITEM-17。

### 3.1 只读 accepted source

`DeliverySnapshot.responseRef`；001-ATTEMPT；001-REPLY 兄弟纪律；001-ACK 另一闭集不得重冻；001-CLAIM SKIP 形另一闭集不得重冻；16-JOIN wrapping COVER leftover-pin parentCheckpointRef；CTR-ITEM-29 `DELIVERY_INVALID`。禁止发明 `DELIVERY_TIE_INVALID` / `DELIVERY_ACK_INVALID` / `DELIVERY_CLAIM_INVALID` / `DELIVERY_REPLY_INVALID`。禁止占用 `FX-ITEM-29-001`～`034`。禁止调用 ACK / CLAIM / REPLY / TERM / SPAN / TIME / CORE / JOIN envelope / kernel `validateExactRef`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-ATTEMPT.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-TIE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/delivery/domain/snapshot-tie.ts
packages/sdk/test/fixtures/item-29/snapshot-tie.v1.json
packages/sdk/test/item-29/p0/snapshot-tie.test.ts
```

禁止改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY / CAS / TERM / REPLY / LINK / PARENT / ATTEMPT / CLAIM / ACK / JOIN 产品函数体。禁止占用 `FX-ITEM-29-001`～`034`。禁止把 29-001 / 31-001 / 20-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 17-001 / 16-001 / 15-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句；主 Session 串行。本刀设计关闭不写 roadmap。禁止 import `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain` / `checkpoint/domain` / `hooks/domain` / `subagent/domain`。禁止改 ITEM-15 / ITEM-16 / ITEM-17 文档或产品。禁止改 `docs/wyj-verify` / `docs/ox-check`。

禁止键：`terminalReceiptRef` / `hopCount` / `createdAt` / `context` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

模块职责：根闭集校验；抽出 ATTEMPT 四键；in-domain ExactRef leftover；冻结成功值。不复制 ATTEMPT 四键校验。不调用 ACK。不调用 CLAIM。不调用 REPLY。不调用 TERM。不调用 SPAN。不 leftover 钉 envelope 内部。

## 5. Contract

### CTR-ITEM-29-035

**Surface：** `packages/sdk/src/delivery/domain/snapshot-tie.ts#validateDeliverySnapshotTieV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen ATTEMPT 成功值 + `responseRef`。前四键为 ATTEMPT frozen 成功值。`responseRef` leftover ExactRef `"delivery"`。

**稳定错误：** `DELIVERY_INVALID` 及 ATTEMPT/SPAN 原样码。本切片不发 `DELIVERY_TIE_INVALID` / `DELIVERY_ACK_INVALID` / `DELIVERY_CLAIM_INVALID` / `DELIVERY_REPLY_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-29-035`。001-ATTEMPT 回归。不要冻 001 整页。

**版本：** `1`。hop 派生 / persist / Date / leftover 钉 hopCount / leftover 钉 digest / leftover 钉 terminalReceiptRef / leftover 钉 context / leftover 钉 labels / wrapping ATTEMPT leftover-pin terminalReceiptRef / wrapping CLAIM leftover-pin responseRef / wrapping PARENT leftover-pin replyTo / wrapping ACK leftover-pin hopCount / wrapping 29-JOIN leftover-pin hopCount/fingerprint/persist / 独立 `{ responseRef }` / 整包喂 ATTEMPT / 缺 responseRef 退回 ATTEMPT / 抽出 ACK/CLAIM/REPLY/TERM/SPAN / dual-required / 重冻 ACK / 重冻 CLAIM / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数，无共享可变状态。幂等：无副作用。失败：稳定码，不抛。崩溃 / 恢复 / 回滚：N/A，无 I/O。不 persist。不算 digest。不派生 hop。不钉 hopCount。不钉 terminalReceiptRef。

## 7. 验收

`snapshot-tie.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-035",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | ATTEMPT 四键 + `responseRef={kind:"delivery",id:"dlv.2",revision:1}` → `ok` |
| `extra-term` | 根含 `terminalReceiptRef`（ACK/CLAIM 形）→ `DELIVERY_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `DELIVERY_INVALID` |
| `missing-reply` | 无 `responseRef`（ATTEMPT 四键）→ `DELIVERY_INVALID` |
| `missing-attempt` | 无 `dispatchAttempt`（仍有 `responseRef`）→ `DELIVERY_INVALID` |
| `wrong-kind` | `responseRef.kind="delivery-receipt"` → `DELIVERY_INVALID` |
| `extra-root` | 根含 `persist` → `DELIVERY_INVALID` |
| `extra-hop` | 根含 `hopCount` → `DELIVERY_INVALID` |

另证：源码必须含 `validateDeliverySnapshotAttemptV1`。源码不得含 `validateDeliverySnapshotAckV1` / `validateDeliverySnapshotClaimV1` / `validateDeliverySnapshotReplyV1` / `validateDeliverySnapshotTerminalV1` / `validateDeliverySnapshotTimedV1` / `validateExactRef` / `DELIVERY_TIE_INVALID` / `DELIVERY_ACK_INVALID` / `DELIVERY_CLAIM_INVALID` / `sha256Digest` / `new Date` / `from "../../host"` / `hooks/domain` / `checkpoint/domain` / `subagent/domain`。001-ATTEMPT 回归仍绿。ATTEMPT 合法四键对本刀非法。本刀合法五键对 ATTEMPT 非法。ACK 合法六键作为根对本刀非法。CLAIM 合法五键作为根对本刀非法。REPLY 合法五键作为根对本刀非法。`responseRef.revision=-0` 在 focused TS 另证，不进 JSON。不得 leftover 钉 hopCount / digest / Date / persist / context / labels / terminalReceiptRef。不得 wrapping ATTEMPT leftover-pin terminalReceiptRef。不得 wrapping CLAIM leftover-pin responseRef。不得 wrapping PARENT leftover-pin replyTo。不得 wrapping ACK leftover-pin hopCount。不得 wrapping 29-JOIN leftover-pin hopCount/fingerprint/persist。不得 dual-required。不得重冻 ACK。不得重冻 CLAIM。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-29/p0/snapshot-tie.test.ts packages/sdk/test/item-29/p0/snapshot-attempt.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/delivery/domain/snapshot-tie.ts packages/sdk/test/item-29/p0/snapshot-tie.test.ts
git diff --check -- packages/sdk/src/delivery/domain/snapshot-tie.ts packages/sdk/test/fixtures/item-29/snapshot-tie.v1.json packages/sdk/test/item-29/p0/snapshot-tie.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 ATTEMPT；抽出四键，不整包喂；不 persist / digest / Date；不发明 `DELIVERY_TIE_INVALID` / `DELIVERY_ACK_INVALID` / `DELIVERY_CLAIM_INVALID` / `DELIVERY_REPLY_INVALID`；缺 responseRef 不得退回 ATTEMPT；不调用 ACK / CLAIM / REPLY / TERM / SPAN / TIME / CORE / JOIN envelope / kernel `validateExactRef`；不钉 hopCount / digest / Date / persist / context / labels / terminalReceiptRef；不 wrapping ATTEMPT leftover-pin terminalReceiptRef；不 wrapping CLAIM leftover-pin responseRef；不 dual-required；不重冻 ACK；不重冻 CLAIM
- [x] legal-min 合法；extra term/hash/root/hop；missing-reply / missing-attempt / wrong-kind 为 `DELIVERY_INVALID`
- [x] 不改 ATTEMPT / ACK / CLAIM / REPLY / TERM / SPAN / JOIN 产品；29-001 / 31-001 / 20-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 17-001 / 16-001 / 15-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 hopCount / leftover 钉 digest / leftover 钉 Date / leftover 钉 persist / leftover 钉 context / leftover 钉 labels / leftover 钉 terminalReceiptRef / wrapping ATTEMPT leftover-pin terminalReceiptRef / wrapping CLAIM leftover-pin responseRef / wrapping PARENT leftover-pin replyTo / wrapping ACK leftover-pin hopCount / wrapping 29-JOIN leftover-pin hopCount/fingerprint/persist / 调用 ACK 产品 / 调用 CLAIM 产品 / 调用 REPLY / TERM / SPAN 产品 / 独立 `{ responseRef }` wrap / 缺 responseRef 退回 ATTEMPT / dual-required / 重冻 ACK / 重冻 CLAIM / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。

1. 确认页首 `ready/ready`。
2. 本刀设计关闭不写产品、不 commit、不改 roadmap。
3. 实现阶段写 Domain + fixture + focused test，跑 §7。
4. 不得改 29-001 / 31-001 / 20-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 17-001 / 16-001 / 15-001 页首为 ready。
