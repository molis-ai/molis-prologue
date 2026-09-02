# WO-ITEM-29-001-JOIN Delivery envelope LINK+parentDeliveryRef 信封 Domain（无 hop / 无 persist / 无 Date）

> 本页是 ACT-ITEM-29-001 的 **001-JOIN** 唯一开工入口。实现者只读本页、CTR-ITEM-29-034、公共类型 `DeliveryEnvelopeBase` 的 LINK 九键 + `parentDeliveryRef`、已验收 [`001-LINK`](./WO-ITEM-29-001-LINK.md)、[`001-PARENT`](./WO-ITEM-29-001-PARENT.md) 兄弟信封。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, replyTo, parentDeliveryRef }` → **必须抽出** LINK 九键。**不是** LINK 再包一层 replyTo。**不是** 独立 `{ parentDeliveryRef }` wrap。**不是** 抽出 PARENT。**不是** wrapping PARENT leftover-pin replyTo。**不是** wrapping SEAL leftover-pin parentDeliveryRef（**29-LINE veto**；字母名是 **`JOIN`**，不得用 LINE）。**不是** leftover 钉 hopCount（caller 不得提交）。**不是** dual-required 两枚 NEW 键（`replyTo` 已由 LINK 收口）。**不是** Date。**不是** persist。**不是** digest。**不是** 可选缺省退回 LINK。**不是** classify 微 WO。**不得把 29-001 / 31-001 / 20-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 17-001 / 16-001 / 15-001 / 18-001 / 19-001 / 09-003 / 10-005 整页标 ready。** 不得改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY / CAS / TERM / REPLY / LINK / PARENT / ATTEMPT / CLAIM / ACK 产品函数体。不得占用 `FX-ITEM-29-001`～`033`。字母名是 **`JOIN`**。路径 `WO-ITEM-29-001-JOIN`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-JOIN` / `CTR-ITEM-29-034` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + LINK 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateDeliveryEnvelopeJoinV1`。**不覆盖** hop 派生 / fingerprint / persist / Date / wrapping SEAL / wrapping PARENT leftover-pin replyTo / 001 整页 |
| 已完成前置 | `WO-ITEM-29-001-LINK` `done/accepted`。本刀必须调用 LINK。不得把 `parentDeliveryRef` 喂给 LINK。**禁止**调用 PARENT / TTL / TIME / CORE / SEAL / ENVELOPE / SNAPSHOT / REPLY / kernel `validateExactRef` |
| 直接后继 | leftover JOIN+context nested labels 信封已由 [`001-CTX`](./WO-ITEM-29-001-CTX.md) 领取。extra `context` 仍为本刀 extra。leftover hop 派生 / fingerprint digest / persist / DeliveryContext extra refs 仍开。001 整页仍 blocked。不得把 29-001 / 31-001 / 20-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 17-001 / 16-001 / 15-001 / 18-001 / 19-001 / 09-003 / 10-005 标 ready |
| 迁移分类 | `适配复用` 001-LINK + ExactRef leftover（16-LINE / 15-ATRN 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 十键 LINK 九键 + `parentDeliveryRef` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"delivery"`） |
| `02` hop 派生 / fingerprint digest / persist | **out of scope** |
| `03` wrapping SEAL leftover-pin parentDeliveryRef / wrapping PARENT leftover-pin replyTo / Date / dual-required | **out of scope** |
| `04` 29-001 / 31-001 / 20-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 17-001 / 16-001 / 15-001 / 18-001 / 19-001 / 09-003 / 10-005 整页 | **out of scope** |

本页关闭 001 leftover 的 **envelope LINK+parentDeliveryRef 信封 Domain** 半边。不把 001 标 ready。hop / persist / digest 仍开。禁止独立 `{ parentDeliveryRef }` wrap。禁止可选缺省退回 LINK（缺 `parentDeliveryRef` 必须 `DELIVERY_INVALID`，不得当 LINK 成功）。禁止发明 `DELIVERY_JOIN_INVALID` / `DELIVERY_PARENT_INVALID` / `DELIVERY_LINK_INVALID`。禁止 `new Date`。禁止调用 PARENT（PARENT 九键缺 `replyTo`；抽出 PARENT 会把本刀变成 wrapping PARENT leftover-pin `replyTo`，对公共类型不诚实）。禁止 wrapping SEAL leftover-pin parentDeliveryRef（29-LINE veto）。禁止 leftover 钉 hopCount。禁止 dual-required 两枚 NEW 键。禁止调用 TTL / TIME / CORE / SEAL / ENVELOPE / REPLY / SNAPSHOT 产品。禁止调用 kernel `validateExactRef`。

LINK 已收口九键，把 `parentDeliveryRef` 当 extra（FORBIDDEN 含 `parentDeliveryRef`）。公共类型写 `parentDeliveryRef?: ExactRef<"delivery">`。PARENT 已 leftover 钉 TTL 八键 + `parentDeliveryRef` 兄弟信封（同祖先 TTL 的 sibling wrap）。本刀 leftover 钉该 ExactRef 为新信封必填键（sequential optional-as-required **一枚 NEW 键**）。`replyTo` 已由 LINK 收口，本刀 **只** NEW 一枚 `parentDeliveryRef`。这与 16-LINE 抽出 SKIP leftover 钉 `parentCheckpointRef`（该字段已由兄弟 PARENT leftover 钉在同祖先 wrap 上）同形；与 15-ATRN 抽出 ARUN leftover 钉 `turnRef` 同形。本刀独立可观察：LINK 合法九键对本刀非法。本刀合法十键对 LINK 非法。PARENT 合法九键对本刀非法。SEAL 合法 timed shape 对本刀非法。TTL 合法八键对本刀非法。

## 1. 功能与目标

给 Delivery envelope 一条同步 Domain：closed 十键 → 抽出 LINK 九键，leftover 钉 `parentDeliveryRef` ExactRef `"delivery"`，冻结 LINK 成功值 + `parentDeliveryRef` 或稳定错误。不算 digest，不解析 Date，不派生 hop，不 persist。

用户结果：合法十键得到 frozen envelope；缺 `parentDeliveryRef`、extra-key、错误 kind、或 LINK/TTL 失败则稳定 `DELIVERY_INVALID`（LINK/TTL 原样码）。

### 1.1 leftover 钉

根闭集恰好十键：LINK 九键 + `parentDeliveryRef`。

LEGAL_JOIN = LEGAL_LINK + `parentDeliveryRef:{kind:"delivery",id:"dlv.0",revision:1}` = `{ schemaVersion:1, deliveryRef:{kind:"delivery",id:"dlv.1",revision:1}, owner:{appId:"app.1",ownerSubjectId:"owner.1"}, source:{kind:"session",ref:{kind:"session",id:"sess.1",revision:1}}, recipient:{kind:"session",ref:{kind:"session",id:"sess.2",revision:1}}, correlationId:"corr.1", createdAt:"created.1", expiresAt:"exp.1", replyTo:{kind:"delivery",id:"dlv.2",revision:1}, parentDeliveryRef:{kind:"delivery",id:"dlv.0",revision:1} }`。LEGAL_LINK 取自 `FX-ITEM-29-029` `legal-min`（九键，无 `parentDeliveryRef`）。

优先级：根信封 → 抽出 LINK 九键 → leftover 钉 `parentDeliveryRef` ExactRef `"delivery"`。

- **必须**调用 `validateDeliveryEnvelopeLinkV1`。只传 LINK 九键。LINK / TTL 错误原样返回（`DELIVERY_INVALID` 及 LINK/TTL 原样码）。**禁止**把 `parentDeliveryRef` 放进喂给 LINK 的对象
- **禁止**把同一根对象整包喂给 LINK。这不是薄 concat
- **禁止**独立闭集 `{ parentDeliveryRef }`（ExactRef wrap 过薄）。**禁止**独立 LINK 九键 wrap（LINK 已验收）
- **禁止**调用 `validateDeliveryEnvelopeParentV1`。PARENT 与本刀是兄弟，不是前置抽出
- **禁止**调用 `validateDeliveryEnvelopeTtlV1` / `validateDeliveryEnvelopeSealV1` / `validateDeliveryEnvelopeTimeV1` / `validateDeliveryEnvelopeCoreV1` / `validateDeliveryEnvelopeDraftV1` / `validateDeliverySnapshotReplyV1` / `validateExactRef`
- `parentDeliveryRef` leftover 钉 ExactRef `"delivery"` 三键 `{kind,id,revision}`：`kind==="delivery"`；id UTF-8 1..256 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision 整数 1..2147483647 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 LINK / PARENT / REPLY 同一套 in-domain ExactRef leftover，**不**调用 kernel `validateExactRef`
- extra including `hopCount` / `kind` / `body` / `injectedItems` / `context` / `labels` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `DELIVERY_INVALID`，子 Domain=0
- LINK 合法九键缺 `parentDeliveryRef` → 本刀 `DELIVERY_INVALID`（LINK 会接受；本刀独立可观察）。**禁止**缺省退回 LINK
- 本刀合法十键对 LINK 非法（LINK extra `parentDeliveryRef`）
- PARENT 合法九键出现在根 → 本刀 `DELIVERY_INVALID`（缺 `replyTo`；不得抽出 PARENT）
- SEAL 合法 timed shape 出现在根 → 本刀 `DELIVERY_INVALID`
- TTL 合法八键出现在根 → 本刀 `DELIVERY_INVALID`
- 不发明 `DELIVERY_JOIN_INVALID` / `DELIVERY_PARENT_INVALID` / `DELIVERY_LINK_INVALID` / `DELIVERY_ENVELOPE_INVALID`。LINK/TTL 错误原样
- **禁止** leftover 钉 hopCount / persist / Date / digest
- **禁止** wrapping SEAL leftover-pin parentDeliveryRef（29-LINE veto）
- **禁止** wrapping PARENT leftover-pin replyTo（callee 必须是 LINK）
- **禁止** dual-required。`replyTo` 已由 LINK 收口。本刀只 NEW `parentDeliveryRef`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain` / `checkpoint/domain` / `hooks/domain`

缺必填 → `DELIVERY_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, replyTo, parentDeliveryRef } }`，其中前九键为 LINK frozen 成功值，`parentDeliveryRef` leftover frozen。成功值不得含 `hopCount` / `kind` / `fingerprint` / `persist`。

### 1.2 非目标

hop 派生；wrapping SEAL leftover-pin parentDeliveryRef；wrapping PARENT leftover-pin replyTo；抽出 PARENT / TTL / TIME / CORE / SEAL / ENVELOPE / REPLY / SNAPSHOT；独立 `{ parentDeliveryRef }` wrap；缺 parentDeliveryRef 退回 LINK；dual-required；leftover 钉 hopCount / digest / Date / persist；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `parentDeliveryRef?: ExactRef<"delivery">`。LINK FORBIDDEN 含 `parentDeliveryRef`。`replyTo` 已由 LINK leftover 钉，本刀只 NEW 一枚键。PARENT 已 leftover 钉 TTL+parentDeliveryRef 兄弟信封；JOIN 是 LINK 九键 + parentDeliveryRef。架构 `classifyPath` 只认 `delivery/domain/`。路径 `WO-ITEM-29-001-JOIN`。不 import PARENT / TTL / SEAL / TIME / CORE / ENVELOPE / REPLY / SNAPSHOT 产品。caller 不得提交 hopCount。LINK 九键信封保持关闭；本刀是新的十键包装信封，不改 LINK 产品。本刀不解 hop 派生 / persist / Date。

## 3. 架构位置与调用链

```text
validateDeliveryEnvelopeJoinV1(LEGAL_JOIN)
→ 根十键
→ extract LINK 九键
→ validateDeliveryEnvelopeLinkV1
→ parentDeliveryRef ExactRef "delivery"
→ freeze LINK value + parentDeliveryRef
   或 DELIVERY_INVALID / LINK-TTL 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-29 Domain。上游：LINK。下游：focused 测试。不跨 ITEM-15 / ITEM-16。

### 3.1 只读 accepted source

`DeliveryEnvelopeBase.parentDeliveryRef`；001-LINK；001-PARENT 兄弟纪律；16-LINE / 15-ATRN ExactRef leftover；CTR-ITEM-29 `DELIVERY_INVALID`。禁止发明 `DELIVERY_JOIN_INVALID` / `DELIVERY_PARENT_INVALID` / `DELIVERY_LINK_INVALID`。禁止占用 `FX-ITEM-29-001`～`033`。禁止调用 PARENT / TTL / TIME / CORE / SEAL / ENVELOPE / REPLY / SNAPSHOT / kernel `validateExactRef`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-LINK.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-PARENT.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-JOIN.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/delivery/domain/envelope-join.ts
packages/sdk/test/fixtures/item-29/envelope-join.v1.json
packages/sdk/test/item-29/p0/envelope-join.test.ts
```

禁止改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY / CAS / TERM / REPLY / LINK / PARENT / ATTEMPT / CLAIM / ACK 产品函数体。禁止占用 `FX-ITEM-29-001`～`033`。禁止把 29-001 / 31-001 / 20-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 17-001 / 16-001 / 15-001 / 18-001 / 19-001 / 09-003 / 10-005 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句；主 Session 串行。禁止改 ITEM-15 文档或 `hooks/domain` 产品。禁止改 `docs/wyj-verify` / `docs/ox-check`。禁止 import `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain` / `checkpoint/domain` / `hooks/domain`。

禁止键：`hopCount` / `kind` / `body` / `injectedItems` / `context` / `labels` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

模块职责：根闭集校验；抽出 LINK 九键；in-domain ExactRef leftover；冻结成功值。不复制 LINK 九键校验。不调用 PARENT。不调用 TTL。不调用 SEAL。

## 5. Contract

### CTR-ITEM-29-034

**Surface：** `packages/sdk/src/delivery/domain/envelope-join.ts#validateDeliveryEnvelopeJoinV1`。无 public export。

**输入 / 输出：** closed 十键 → frozen LINK 成功值 + `parentDeliveryRef`。`parentDeliveryRef` leftover ExactRef `"delivery"`。

**稳定错误：** `DELIVERY_INVALID` 及 LINK/TTL 原样码。本切片不发 `DELIVERY_JOIN_INVALID` / `DELIVERY_PARENT_INVALID` / `DELIVERY_LINK_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-29-034`。001-LINK 回归。不要冻 001 整页。

**版本：** `1`。hop 派生 / persist / Date / leftover 钉 hopCount / leftover 钉 digest / wrapping SEAL leftover-pin parentDeliveryRef / wrapping PARENT leftover-pin replyTo / 独立 `{ parentDeliveryRef }` / 整包喂 LINK / 缺 parentDeliveryRef 退回 LINK / 调用 PARENT/TTL/TIME/CORE/SEAL / dual-required / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数，无共享可变状态。幂等：无副作用。失败：稳定码，不抛。崩溃 / 恢复 / 回滚：N/A，无 I/O。不 persist。不算 digest。不派生 hop。不钉 hopCount。

## 7. 验收

`envelope-join.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-034",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | LINK 九键 + `parentDeliveryRef={kind:"delivery",id:"dlv.0",revision:1}` → `ok` |
| `extra-hop` | 根含 `hopCount` → `DELIVERY_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `DELIVERY_INVALID` |
| `missing-parent` | 无 `parentDeliveryRef` → `DELIVERY_INVALID` |
| `missing-reply` | 无 `replyTo` → `DELIVERY_INVALID` |
| `wrong-kind` | `parentDeliveryRef.kind="session"` → `DELIVERY_INVALID` |
| `extra-root` | 根含 `persist` → `DELIVERY_INVALID` |
| `extra-kind` | 根含 `kind` → `DELIVERY_INVALID` |

另证：源码必须含 `validateDeliveryEnvelopeLinkV1`。源码不得含 `validateDeliveryEnvelopeParentV1` / `validateDeliveryEnvelopeTtlV1` / `validateDeliveryEnvelopeSealV1` / `validateDeliveryEnvelopeTimeV1` / `validateDeliveryEnvelopeCoreV1` / `validateExactRef` / `DELIVERY_JOIN_INVALID` / `sha256Digest` / `new Date` / `hooks/domain` / `from "../../host`。001-LINK 回归仍绿。LINK 合法九键对本刀非法。本刀合法十键对 LINK 非法。PARENT 合法九键作为根对本刀非法。SEAL 合法 timed shape 作为根对本刀非法。`parentDeliveryRef.revision=-0` 在 focused TS 另证，不进 JSON。不得 leftover 钉 hopCount / digest / Date / persist。不得 wrapping SEAL leftover-pin parentDeliveryRef。不得 wrapping PARENT leftover-pin replyTo。不得 dual-required。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-29/p0/envelope-join.test.ts packages/sdk/test/item-29/p0/envelope-link.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/delivery/domain/envelope-join.ts packages/sdk/test/item-29/p0/envelope-join.test.ts
git diff --check -- packages/sdk/src/delivery/domain/envelope-join.ts packages/sdk/test/fixtures/item-29/envelope-join.v1.json packages/sdk/test/item-29/p0/envelope-join.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 LINK；抽出九键，不整包喂；不 persist / digest / Date；不发明 `DELIVERY_JOIN_INVALID` / `DELIVERY_PARENT_INVALID` / `DELIVERY_LINK_INVALID`；缺 parentDeliveryRef 不得退回 LINK；不调用 PARENT / TTL / TIME / CORE / SEAL / ENVELOPE / REPLY / SNAPSHOT / kernel `validateExactRef`；不钉 hopCount；不 wrapping SEAL leftover-pin parentDeliveryRef；不 wrapping PARENT leftover-pin replyTo；不 dual-required
- [x] legal-min 合法；extra hop/hash/root/kind；missing-parent / missing-reply / wrong-kind 为 `DELIVERY_INVALID`
- [x] 不改 LINK / PARENT / TTL / TIME / SEAL / ENVELOPE / REPLY 产品；29-001 / 31-001 / 20-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 17-001 / 16-001 / 15-001 / 18-001 / 19-001 / 09-003 / 10-005 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 hopCount / leftover 钉 digest / leftover 钉 Date / leftover 钉 persist / wrapping SEAL leftover-pin parentDeliveryRef / wrapping PARENT leftover-pin replyTo / 调用 PARENT 产品 / 调用 TTL / TIME / CORE / SEAL 产品 / 独立 `{ parentDeliveryRef }` wrap / 缺 parentDeliveryRef 退回 LINK / dual-required / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 29-001 / 31-001 / 20-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 17-001 / 16-001 / 15-001 / 18-001 / 19-001 / 09-003 / 10-005 页首为 ready。
