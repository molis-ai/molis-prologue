# WO-ITEM-10-004 HITL pair persist / adjust / list

> 本页历史主体已 `done/accepted`；当前唯一可执行内容是 §0.1 的最小 type-soundness correction。实现者只读本页、CTR-ITEM-10-064 / 065、现有 `decodeEffectPairEnvelopeV1` 与 §0.1 验收命令。字母切片保持 accepted，**不得**新建 `004-Q`，不得重开历史产品范围。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-004` / `CTR-ITEM-10-064`～`066` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | 当前 correction 只闭合 pair accepted-response 内部类型与 strict TypeScript；历史 Application pair CAS + adjust compose + torn recover + index list 行为不变 |
| 已完成前置 | `004-A`～`004-P` / `10-001` / `10-002` `done/accepted`。10-003 Grant 规格 `ready/blocked`：本页只收 `grantRef` citation |
| 直接后继 | correction accepted 后解除 `WO-ITEM-10-007` strict TypeScript 验收 blocker；不得本页改 10-003 / 12-005 / 03-012 页首 |
| 迁移分类 | `适配复用`：直接复用现有 `decodeEffectPairEnvelopeV1`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-A～P 单行 persist/get/class | **closed** |
| `02` 10-001 pair / adjust intent / `commit-adjusted-prepared` | **closed** |
| `03` 10-002 / CTR-061 identity compute | **closed**（本页不计算；adjust 只收 caller `inputHash`） |
| `04` 10-003 Grant mint / nonce / 通道证明 | **citation only**。`grantRef` 同 004-J `policyReceiptRef`。nonce **不得**进本 ledger |
| `05` Host multi-row Port / `commitMany` / 新 Grant command | **out of scope**。不得发明 |
| `06` 12-005 / 03-012 / 10-003 / 10-005 / 10-006 整页 | **out of scope**。不得标 ready |
| `07` 广义 `AcceptedPendingResponseV1` / `OrdinaryAcceptedPendingResponseV1` 强转后写 approval-only `EffectPairAcceptedResponseV1` | **closed**。复用 `decodeEffectPairEnvelopeV1`，移除两个强转；exact source与10-007 isolated strict tsc全绿；CTR-064/065未变 |

无外国 producer、Contract 或状态机 blocker 挡当前 correction `ready/ready`。`004-Q` 不存在。

### 0.1 当前 correction：内部类型闭合

#### 复杂度必要性审查

- **当前必须：** 在两个 10-004 Application source 内去掉把 Domain 广义 accepted-response 联合强转成 Ordinary 广义联合再写入 approval-only pair 的路径；复用现有 `decodeEffectPairEnvelopeV1` 做唯一窄化/闭集校验，并让 isolated strict TypeScript 与相关行为回归通过。
- **可以延后：** Domain / pending-store / effect-pair 三层联合类型的跨层统一。当前 Contract 与运行时状态机已闭合，不为只消除两个不安全强转扩大公共类型重构。
- **应当删除：** 新 WO、新 decoder、新状态、新错误码、新 schema、第二事实源或兼容层。现有 pair decoder 已拥有 closed-shape 与 approval-only variant 校验职责。

#### 精确实现边界

仅允许修改：

```text
packages/sdk/src/agent/application/persist-hitl-pair.ts
packages/sdk/src/agent/application/persist-hitl-adjust.ts
```

控制顺序冻结为：Domain proposal 产出广义 accepted response → 组装内部 pair candidate → 调用 `decodeEffectPairEnvelopeV1(candidate)` → decoder 成功后才把其窄化结果写入 Effect pair，同时将该 approval 子集作为 Pending envelope / result 的合法 Ordinary 子集。decoder 返回 `undefined` 时统一返回已有 `PENDING_INVALID`，所有 Store 写入为 0。不得新增第二个 accepted-response decoder、type guard 或 `as OrdinaryAcceptedPendingResponseV1` / `as EffectPairAcceptedResponseV1` 绕过窄化。

合法 `open-effect-approval`、`allow`、`deny`、`later`、`adjust`、`cancel`、`expire` 的输出、一次 Effect CAS 权威、Pending materialization、幂等/replay、revision、citation、codec 与 envelope schema 全部不变。CTR-ITEM-10-064 / 065 和 stable error 集不变；本 correction 不改 public/port surface，不做数据迁移。

#### 先红后绿与验收

红态必须先由下列 exact source tsc 复现 `persist-hitl-pair.ts` `TS2375` 与 `persist-hitl-adjust.ts` `TS2322`，绿态用同一命令确认退出码 0：

```bash
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/agent/application/persist-hitl-pair.ts packages/sdk/src/agent/application/persist-hitl-adjust.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/persist-hitl-pair.test.ts packages/sdk/test/item-10/p0/list-hitl-index.test.ts packages/sdk/test/item-10/p0/persist-effect.test.ts packages/sdk/test/item-10/p0/persist-pending.test.ts packages/sdk/test/item-10/p0/persist-effect-session-index.test.ts packages/sdk/test/item-10/p0/persist-pending-session-index.test.ts packages/sdk/test/item-10/p0/pending-startup.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/security/redaction.test.ts packages/sdk/test/item-10/security/hard-deny.test.ts packages/sdk/test/item-10/concurrency/cas-race.test.ts packages/sdk/test/item-10/concurrency/expiry-race.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/test/item-10/security/redaction.test.ts packages/sdk/test/item-10/security/hard-deny.test.ts packages/sdk/test/item-10/concurrency/cas-race.test.ts packages/sdk/test/item-10/concurrency/expiry-race.test.ts
node scripts/check-architecture.mjs --verify-only
```

Definition of Done：两个 exact source 之外产品 diff 为 0，测试 diff 为 0；上述 exact source tsc、10-004 原回归、10-007 focused + isolated tsc 与 architecture 全绿；decoder rejection 路径映射 `PENDING_INVALID` 且位于任何 commit 之前；合法行为/CAS/schema snapshot 无变化；fresh scoped review Blocker/P1 为 0。

**验收结论（2026-08-24）：** correction `ready/done/accepted`。exact source strict TypeScript、10-004 7 files / 46 tests、10-007 4 files / 6 tests与isolated strict TypeScript、architecture全绿；fresh scoped review Blocker/P1/P2=`0/0/0`。不改变 public/Port Contract、错误码、状态机、CAS、schema或恢复语义。

## 1. 功能与目标

AtomicStore 只能单行。10-001 的 `request-approval` / allow / deny / cancel / expire / adjust 是跨 Pending+Effect proposal，**不得**另建 kind 或 Grant 表冒充 pair。本页把 pair 的 durable 权威定为 **一次** `kind="effect-record"` `store.commit`；同函数把 `pending-record` 写成 **materialization**（同 004-C codec，不是第二 ledger）。`later` 在已有 `awaiting-approval` 上只升 Pending revision，Effect **record** 零写，但仍 CAS Effect 信封 `pair`（004-N 同 revision 姿势）。

用户结果：prepared 行可一次进入合法 durable `awaiting-approval`；allow/deny/cancel/expire/later/adjust 可按 10-001 落盘；kill 在 Effect CAS 之后、pending 行之前可由 exact-ref recover 补齐；index 可行 owner 窗口 list。executor=0。自动 replay=0。

### 1.1 非目标

改 10-001 / 004-A～P 写语义；调 061 / 002-A/B；mint/inspect/revoke Grant；`consume_authorization_grant_nonce`；12-008 inspect；Clock / `Date`；public facade；ITEM-04 outbox；session 过滤；`commitMany`；新 Host command；`ExactRef<"response-channel">`；占用 `FX-ITEM-10-002` / `003` / `039`；新建 `004-Q`；标 10-003 / 12-005 / 03-012 ready。

## 2. 必要背景与系统边界

- 004-A `effect-record` / 004-C `pending-record` 仍是唯一两种 record kind。004-B/F 索引仍独立 persist；本页 list 只扫索引 kind，不 join record。
- 004-C 允许 `effect_approval` 挂在 **prepared** 上，那不是合法 pair。本页是唯一写入 `awaiting-approval` 的路径。禁止把 004-C 当 `later`/allow 前置。
- 10-001：adjust 只出 `adjustment-intent`，单独不可 commit；本页必须再调 standalone `commit-adjusted-prepared(inputHash)`，relation 复验后一次 Effect CAS。canonical input 不进 Effect record。
- 10-003：prepare 仍走 004-A；allow 先 mint Grant（非本页）再把 `grantRef` 交给本页；expiry 由 Application 断言后交 `expire`，本页不读 Clock。
- identity leftover：**不**把 fingerprint 写入本 ledger。根上 `identityFingerprint` / `requestFingerprint` / `permissionSnapshotHash` extra → `EFFECT_INVALID` / `PENDING_INVALID`，写 0。afterEffect 必须保留 session/operation/capability/implementationRef/permissionSnapshotRef/expiresAt；adjust 只换 `inputHash` 并清 authority（10-001 已写死）。
- Grant nonce / `authorization_grants` **不是**本页行。`grantRef` 只 citation。

## 3. 架构位置与调用链

```text
persistHitlPairV1({store,runtimeOwner,command,idempotencyKey, pendingCreate?})
→ get effect-record + pending-record
→ proposePendingTransitionV1（create 带 pendingCreate+boundEffect；respond/cancel/expire 带 boundEffect）
→ 一次 effect-record commit（record=afterEffect，pair=afterPending+accepted/terminal）
→ materialize pending-record（create expectedRevision=0；update 用 pending 行 revision）
→ 禁止 persistOpenPendingV1（after 已非 prepared）
→ 成功值含 effect 与 pending 两侧 ref/storeRevision

persistHitlAdjustV1({store,runtimeOwner,command,inputHash,idempotencyKey})
→ proposePendingTransitionV1 → adjustment-intent
→ proposeEffectTransitionV1 commit-adjusted-prepared(inputHash)
→ afterPending.effectRef === afterEffect.ref 否则 PENDING_EFFECT_MISMATCH
→ 同上一次 Effect CAS + pending materialize

recoverHitlPairAtStartupV1({store,runtimeOwner,effectRef})
→ getEffectRecordV1；无 pair 写 0
→ pending 已与 pair.pendingRecord 同 ref/同 record → 写 0
→ 否则用信封 lastCommand.idempotencyKey materialize pending
→ 不改 Effect；不调 004-O

listEffectSessionIndexV1 / listPendingSessionIndexV1
→ 内部 queryFingerprint → store.list 索引 kind → 投影 id+session+operation
```

无 public export。不 import `policy/**`、`host/`、`composition/`、`model/domain`。

## 4. 历史主体技术逻辑（已 accepted）

本节保留历史主体的实现边界作为行为背景；当前 correction **不得**使用下列旧 allowlist，只能使用 §0.1 两个 exact source。

允许修改：

```text
packages/sdk/src/agent/application/persist-hitl-pair.ts
packages/sdk/src/agent/application/persist-hitl-adjust.ts
packages/sdk/src/agent/application/recover-hitl-pair.ts
packages/sdk/src/agent/application/list-effect-session-index.ts
packages/sdk/src/agent/application/list-pending-session-index.ts
packages/sdk/src/agent/application/persist-effect.ts
packages/sdk/src/agent/application/persist-pending.ts
packages/sdk/src/agent/application/get-effect.ts
packages/sdk/src/agent/application/get-pending.ts
packages/sdk/test/fixtures/item-10/persist-hitl-pair.v1.json
packages/sdk/test/item-10/p0/persist-hitl-pair.test.ts
packages/sdk/test/fixtures/item-10/list-hitl-index.v1.json
packages/sdk/test/item-10/p0/list-hitl-index.test.ts
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004.md
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
```

`persist-effect.ts` **只许**给 envelope 增加可选 `pair` 解码；`persistPreparedEffectV1` 仍只写五键。`pair` 闭集 `{schemaVersion:1, pendingRecord, acceptedResponse?, terminal?}`。`persist-pending.ts` **只许**把 `acceptedResponse` 解码扩成含 `allow` / `adjust` / `deny` / `later`；`persistOpenPendingV1` 与 `persistOrdinaryPendingRespondV1` 写语义零改。禁止改 10-001 / 004-A persist 根闭集 / 004-J～P 产品函数体。禁止改 roadmap / plan.md / 10-003.md。

fixture `FX-ITEM-10-040` / `FX-ITEM-10-041`。禁止占用 `FX-ITEM-10-001`～`039`。数字字面不得下划线。源码不得出现 `https://`、`host/`、`fetch(`、`new Date`、`authorization_grant`、`consume_authorization_grant`、`policy/`。CAS fingerprint 只走 `computeAtomicCommitFingerprint`。

### 4.1 persistHitlPairV1

只接受 `kind=effect_approval`。普通三种 kind → `PENDING_KIND_MISMATCH`，写 0。

| command | 根闭集 | 前置 | after |
|---|---|---|---|
| `{kind:"open-effect-approval", policyReceiptRef}` | 另必有 `pendingCreate` | Effect `prepared`；pending 行不存在（除非同 key 且 Effect 已 awaiting 的 replay）。004-C bootstrap（pending 已在、Effect 仍 prepared）→ `PENDING_ALREADY_EXISTS`，不收成 pair | Effect `awaiting-approval`；Pending open rev=1 |
| `{kind:"respond", pendingRef, response:{kind:"allow"}, approvalFacts:{grantRef}}` | 无 pendingCreate | 双方 open + awaiting；issuance 匹配 | Pending resolved；Effect authorized(approval)+grantRef |
| `{kind:"respond", pendingRef, response:{kind:"deny", reasonCode?}, approvalFacts?:{denialReceiptRef?}}` | 无 grantRef | 同上 | Pending resolved；Effect denied |
| `{kind:"respond", pendingRef, response:{kind:"later"}}` | 无 approvalFacts | 同上 | Pending open rev+1；Effect **record** 同 revision |
| `{kind:"cancel", pendingRef, reasonCode?}` | | 同上 | Pending cancelled；Effect cancelled |
| `{kind:"expire", pendingRef}` | 无 reasonCode | 同上 | Pending expired；Effect denied(`approval-expired`) |

`policyReceiptRef` / `grantRef` / `denialReceiptRef` 只 citation，不 inspect Host。`grantRef.kind` leftover 钉 `authorization-grant`。禁止 `nonce` / `channelProofDigest` / `inspect`。

控制顺序：闭集 decode → 非法写 0 → get 两行 → owner 不是 sameOwner：`EFFECT_INVALID` / `PENDING_INVALID` → 同 `idempotencyKey` 且 after 已落且 pair/pending 一致 → replay，写 0；同 key 异 citation/正文 → `IDEMPOTENCY_CONFLICT` → Domain；create 只接受 `pendingCreate` proposal；respond/cancel/expire 只接受 `pending-transition`（later 无 `effectMutation`，其余必有）→ **先** CAS Effect `expectedRevision=row.ref.revision`（create 用 prepared 行 revision）→ **再** materialize pending（不得调 `persistOpenPendingV1`）→ CAS `REVISION_CONFLICT` 且非 replay → 对应 `*_STALE_REVISION`。

later：Effect `record` 字节不变；信封更新 `pair.pendingRecord` + `lastCommand`（004-N）。

### 4.2 persistHitlAdjustV1

根闭集恰好 `store, runtimeOwner, command, inputHash, idempotencyKey`。`command` 闭集 `{kind:"respond", pendingRef, response:{kind:"adjust", canonicalInput}}`。`inputHash` leftover 钉 `sha256:`+64 小写 hex，**不**调 061/002。canonicalInput 走 10-001 已有 CanonicalJson 校验。

1. 闭集；extra identity 键 → `EFFECT_INVALID`，写 0
2. get 两行；缺 → `PENDING_NOT_FOUND` / `EFFECT_NOT_FOUND`
3. 同 key：after Effect `prepared` 且 `inputHash` 相等且 Pending resolved 且 `acceptedResponse.kind="adjust"` → replay
4. `proposePendingTransitionV1`；必须 `proposalKind="adjustment-intent"`，不得当 pair 提交
5. `proposeEffectTransitionV1({record:effect, command:{kind:"commit-adjusted-prepared", effectRef:intent.beforeEffectRef, inputHash}})`
6. `afterPending.effectRef` 必须 exact 等于 `afterEffect.ref`；after `prepared`；authority 已清
7. 一次 Effect CAS + pending materialize

intent 本身不得落盘。旧 grant 只表现为 after 无 `grantRef`；本页不调 Grant revoke。

### 4.3 recoverHitlPairAtStartupV1

根闭集 `store, runtimeOwner, effectRef`。无 `idempotencyKey`。无 pair → 写 0，交回当前行。pair.pendingRecord 与 pending 行同 id/revision/record → 写 0。否则 pending `commit`：无行 `expectedRevision=0`，有行用该行 `row.ref.revision`；`lastCommand.idempotencyKey` leftover 钉 Effect 信封已有 key。不改 Effect。不调 004-O / Clock。`authorized` 仍 004-H `re-evaluate`。

### 4.4 list

根闭集 `store, runtimeOwner, limit`，可选 `cursor`。禁止 caller `queryFingerprint` / `states` / `sessionRef` 过滤键。`limit` leftover 钉整数 `1..200` 非 `-0`。`cursor` 若出现必须是 string，原样交给 Store。`store` 必须有 `list`。

`queryFingerprint` 内部计算，同 19-003-C limits `{maxDepth:4,maxNodes:16,maxObjectProperties:8,maxArrayItems:8,maxStringUtf8Bytes:256,maxCanonicalBytes:1024}`：

- Effect：tag `prologue.effect.list.v1\0`，value `{kind:"effect-session-index"}`，codec 004-B
- Pending：tag `prologue.pending.list.v1\0`，value `{kind:"pending-session-index"}`，codec 004-F

`sha256Digest(UTF8(tag)||FRAME(encodeCanonicalJsonValueV1 bytes))`。encoder invalid → `EFFECT_INVALID` / `PENDING_INVALID`，list=0。Store `CURSOR_INVALID` / `STORAGE_CORRUPT` → `EFFECT_CURSOR_INVALID` / `PENDING_CURSOR_INVALID`。空页合法，不是 `NOT_FOUND`。投影每项 `{ effectId|pendingId, sessionRef, operationRef, storeRevision }`；不 silent-latest record revision；owner 失配 → `EFFECT_INVALID` / `PENDING_INVALID`。不 persist。

### 4.5 禁止替代

JS Map / 新 kind / Grant 表 / generic `commitMany` / 先 awaiting 再单写悬空 `approvalPendingRef` 而不把 pending 放进同一 Effect `pair` / 用 005 receipt 当 pair / 把 nonce 写入 envelope / 自动 replay executor。

## 5. Contract

### CTR-ITEM-10-064

**Surface：** `packages/sdk/src/agent/application/persist-hitl-pair.ts#persistHitlPairV1` 与 `recover-hitl-pair.ts#recoverHitlPairAtStartupV1`。get 复用 `getEffectRecordV1` / `getPendingRecordV1`。无 public export。

**输入 / 输出：** pair 四键（create 另 `pendingCreate`）→ `{effectRecord, effectRef, effectStoreRevision, pendingRecord, pendingRef, pendingStoreRevision, acceptedResponse?, terminal?}`；recover 三键 → `{effectRecord, effectRef, effectStoreRevision, pendingRecord?, pendingRef?, pendingStoreRevision?}`（无 pair 时可无 pending）。

**稳定错误：** `PENDING_INVALID`、`PENDING_NOT_FOUND`、`PENDING_NOT_OPEN`、`PENDING_KIND_MISMATCH`、`PENDING_RESPONSE_INVALID`、`PENDING_EFFECT_MISMATCH`、`PENDING_ALREADY_EXISTS`、`PENDING_STALE_REVISION`、`PENDING_REVISION_EXHAUSTED`、`EFFECT_INVALID`、`EFFECT_NOT_FOUND`、`EFFECT_INVALID_TRANSITION`、`EFFECT_STALE_REVISION`、`EFFECT_REVISION_EXHAUSTED`、`IDEMPOTENCY_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-10-040` + 004-A / 004-C / 004-P 回归。Memory AtomicStore。citation 测试构造 `grantRef` / `policyReceiptRef`，禁止调 Grant Port。不要冻 10-003 `ready/ready`。

**版本：** `1`。第二 ledger / Grant nonce 行 / Host 新 command / `004-Q` / 标 10-003 ready 为 breaking。

### CTR-ITEM-10-065

**Surface：** `packages/sdk/src/agent/application/persist-hitl-adjust.ts#persistHitlAdjustV1`。无 public export。

**输入 / 输出：** 五键 → `{effectRecord, effectRef, effectStoreRevision, pendingRecord, pendingRef, pendingStoreRevision, acceptedResponse}`，`effectRecord.state=prepared`，`pendingRecord.state=resolved`。

**稳定错误：** 同 CTR-064，另 Domain `EFFECT_INVALID_TRANSITION`。不发明 `EFFECT_INPUT_CHANGED` 产品码（那是 CTR-006 public 映射，归 10-003/005）。

**Mock / 消费方：** 同一 `FX-ITEM-10-040`。不要调 061。不要冻 10-003。

**版本：** `1`。本页计算 identity / 持久化 intent / 标 10-003 ready 为 breaking。

### CTR-ITEM-10-066

**Surface：** `list-effect-session-index.ts#listEffectSessionIndexV1` 与 `list-pending-session-index.ts#listPendingSessionIndexV1`。无 public export。

**输入 / 输出：** store+runtimeOwner+limit+optional cursor → `{items, nextCursor?}`。

**稳定错误：** `EFFECT_INVALID`、`EFFECT_CURSOR_INVALID`、`PENDING_INVALID`、`PENDING_CURSOR_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-10-041` + 004-B / 004-F 回归。不要冻 session 过滤。

**版本：** `1`。caller `queryFingerprint` / states 过滤 / 编解码 cursor 为 breaking。

## 6. 行为与边界

- N/A secret。不读 Clock。无 `Date`。跨 owner miss 跟 004 get。
- 崩溃：Effect CAS 已提交、pending 未 materialize → recover 补 pending；未提交 Effect → 不可见。两个并发 pair 共享 before：CAS 唯一 winner，loser `*_STALE_REVISION`，不得 silent rebase。
- 安全：error/list 无 canonical input、owner 正文、path、nonce。`acceptedResponse.adjust.canonicalInput` 只在 envelope，005-A projector 仍不输出。
- 同 key 重放写 0。Grant 行 0。fence/receipt 0。

## 7. 历史主体验收（已完成）

`persist-hitl-pair.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-10-040",contractVersion:1,cases:[...]}`。至少：prepared `open-effect-approval` 后 Effect `awaiting-approval` 且 pending get 命中；extra-key 写 0；缺 prepared `EFFECT_NOT_FOUND`；allow+citation `grantRef` → authorized(approval)；later Effect revision 不变、Pending +1；deny/cancel/expire 各一条；adjust 后 prepared 新 revision 且 `inputHash` 为 caller 值、旧 grant 键缺席；同 key replay；同 key 异 grant `IDEMPOTENCY_CONFLICT`；kill 在 Effect commit 后 recover 补 pending；`identityFingerprint` extra 写 0；普通 text 不走本刀。不把字面 digest 写进 fixture。不调 Grant Port / 061。

`list-hitl-index.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-10-041",contractVersion:1,cases:[...]}`。至少：空页；extra-key list=0；非法 limit；004-B 两行后第一页+cursor 第二页；同一 cursor 重放 `EFFECT_CURSOR_INVALID`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/persist-hitl-pair.test.ts packages/sdk/test/item-10/p0/list-hitl-index.test.ts packages/sdk/test/item-10/p0/persist-effect.test.ts packages/sdk/test/item-10/p0/persist-pending.test.ts packages/sdk/test/item-10/p0/persist-effect-session-index.test.ts packages/sdk/test/item-10/p0/persist-pending-session-index.test.ts packages/sdk/test/item-10/p0/pending-startup.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 一次 Effect CAS 为 pair 权威；pending 只 materialize；无新 kind / Grant 行 / `004-Q`
- [x] adjust 组合 intent+`commit-adjusted-prepared`；不调 061；identity extra 写 0
- [x] later 在 durable awaiting 上工作；004-C bootstrap 不是 later 前置
- [x] list 只扫 004-B/F；cursor 原样往返
- [x] `10-003` / `12-005` / `03-012` 页首未被本页改成 ready
- [x] §7 命令通过

## 8. 失败与恢复

需要第二 ledger、Grant nonce 进本信封、Host 新 command、调 061/Grant Port、读 Clock、自动 replay、新建 `004-Q`、或把 `10-003` / `12-005` / `03-012` 标 ready 时停止 `contract_review`。回滚仅 §4 allowlist。

## 9. 历史主体开工顺序（已完成）

1. envelope 可选 `pair` / approval `acceptedResponse` 解码，不改 004-A/C/D 写路径。
2. `persistHitlPairV1` create → recover 半边 → allow/deny/later/cancel/expire。
3. `persistHitlAdjustV1`。
4. 两个 list。
5. 跑 §7。不得改 10-003.md / roadmap / plan.md。不得 commit。本页 accepted 后，主 Session 才得把 10-003 执行状态改为 `ready`。
