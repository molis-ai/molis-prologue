# WO-ITEM-04-005-A Canonical event additive source seam

> 本页是 `ACT-ITEM-04-005-A` 唯一开工入口。依赖已稳定：只扩 existing canonical event source 闭集，不实现 Board/Agent producer，不改 accepted `WO-ITEM-04-005` 历史结论。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-005-A` / `CTR-ITEM-04-002/003` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | `ACCEPT`；fresh scoped review Blocker/P1/P2=`0/0/0`；focused `165/165`，strict 历史 exact 16 diagnostic multiset 不变，architecture 与 scoped diff-check 通过 |
| 优先级 / Milestone | `P0` / `M2` |
| 直接前置 | `WO-ITEM-04-004/005` `done/accepted`；现有 Operation source/repository relation、Journal retained identity与codec均accepted |
| Fixture / Behavior | `FX-ITEM-04-123` / `BEH-ITEM-04-005/013` |
| 迁移分类 | **借鉴 / behavior reference / no-copy**；vendor copy=`0` |

## 0. 复杂度必要性审查

**当前必须：** 复用现有 `CanonicalEventIntentV1.source`、validator、intent fingerprint、materialize/codec和journal recovery，仅增加 `board-mutation-fact`、`agent-run-transition-fact` 两个closed分支；让无source字段的record codec不再伪造Operation source。

**可以延后：** Board payload/fact relation与producer归ITEM-09；Run transition envelope、四类writer、read-drain及edge mapping归ITEM-08；producer fingerprint真实性、owning Session relation与foreign fact存在性都由外国owner后置证明。

**应当删除：** generic plugin/registry、第二outbox/journal/sequence/cursor、projected marker、跨Board/Run/Operation CAS假原子、Store schema/Port扩张和Hook专用source。最小完整方案就是现有closed union的additive分支。

## 1. 功能与目标

完成后，ITEM-09/08可把已由各自owner证明的immutable intent交给同一个canonical writer：Board/Agent获得相同sequence、cursor、codec和response-loss恢复；既有Operation事件的validator、wire、fingerprint与repository关系保持兼容。

本WO不实现或证明foreign Board/Run fact，不定义event kind/payload，不写producer/adapter，不改subscription、testing facade、Host、storage、public API或API Report，不新增error、Port、journal state、业务CAS或runtime dependency。Adeptify仅用于核对persist-before-publish、same-identity replay与changed fingerprint fail closed；其JSONL/Board多文件saga不复制，不修改ITEM-30 `VENDOR.md`。

## 2. 必要背景与系统边界

ITEM-04是canonical event envelope、sequence、cursor、writer/reader与journal recovery的唯一owner；ITEM-09拥有Board mutation fact，ITEM-08拥有Run transition fact，accepted ITEM-04 Operation repository拥有Operation command fact relation。本WO不移动这些owner，也不增加第二事实源。

## 3. 架构位置与调用链

```text
foreign owner relation validator（后继 ITEM-09 / ITEM-08）
→ CanonicalEventIntentV1
→ ITEM-04 generic closed validator + payload registry
→ existing CanonicalEventWriter / retained append identity
→ source-agnostic CanonicalEventRecordV1 codec
→ receipt / page / existing subscriber
```

generic seam只证明结构。Board/Agent的producer fingerprint、fact/ref/clock/stream/payload relation必须先由foreign owner证明；Operation exact fact relation继续由accepted `operation-repository.ts`证明。generic seam不得被当作foreign fact evidence。

## 4. 技术逻辑

### 4.1 closed validator

- Operation source exact四键`kind/ref/commandId/commandFingerprint`；`operationRef`必填且等于`source.ref`，`attemptRef`保持旧optional语义。**不得**在generic validator新增`eventId`↔`commandId`检查；accepted repository继续校验`eventId === "evt_" + commandId.slice(7)`及fact/ref/fingerprint/payload/aggregate relation。
- Board source exact四键`kind/ref/mutationId/mutationFingerprint`；`eventId === "evt_board_" + mutationId.slice(7)`；`operationRef`、`attemptRef`exact absent。
- Agent source exact五键`kind/ref/transitionId/transitionFingerprint/operationFact`；nested fact exact三键`ref/commandId/commandFingerprint`；`eventId === "evt_run_" + transitionId.slice(7)`；`operationRef===operationFact.ref`，`attemptRef` absent。
- 三分支均拒绝unknown/extra/missing/accessor/inherited key、非法exact ref/digest或oversize safe payload；成功值fresh copied、recursive frozen。producer fingerprint只做digest grammar，不做foreign relation验证。

### 4.2 fingerprint、wire与recovery

intent fingerprint前缀、outer key order与算法保持existing v1。source preimage exact三分支：

```text
operation {kind,ref,commandId}
board     {kind,ref,mutationId}
agent     {kind,ref,transitionId,operationFact:{ref,commandId}}
```

所有producer/command fingerprint均排除，避免自引用。Operation preimage及literal hex必须byte-compatible。`CanonicalEventRecordV1` wire不含source；materialize投影已验证intent，encode/decode直接校验record envelope，不得构造synthetic Operation source。Board/Agent append response loss与restart仍按existing `(streamRef,eventId,intentFingerprint)`恢复原receipt；same identity/same intent write=0，changed primary ID/source fields conflict，sequence不重分配。

`operation-service.ts`、`operation-repository.ts`只允许做union narrowing/Operation branch assertion；Operation command fingerprint、fact copy/wire、`hasValidEventRelation`语义与调用顺序不得改变。

### 4.3 文件边界

唯一允许修改七文件：

```text
packages/sdk/src/session/domain/event.ts
packages/sdk/src/session/application/event-journal.ts
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/test/item-04/event-journal.test.ts
packages/sdk/test/fixtures/item-04/canonical-event-source-union-v1.json
packages/sdk/test/item-04/canonical-event-source-union.test.ts
```

明确禁止：`packages/sdk/src/session/ports/event-journal-store.ts`、旧`event-journal-v1.jsonl`、`operation-service-v1.json`、subscription、testing、agent、taskboard、Host、storage、public、package/API Report、其他Item、roadmap、历史`WO-ITEM-04-005`。执行中若必须越界，停止并提交exact blocker。

## 5. Contract

### CTR-ITEM-04-003

**Surface：** internal `CanonicalEventIntentV1` validator、intent fingerprint、materialize/record codec与existing writer；source union additive minor。无public export变化。

**输入 / 输出：** 三分支closed immutable intent → fresh frozen validated intent；Board/Agent再经existing writer得到原`CanonicalEventReceipt`。Operation generic semantics与existing record wire不变。

**稳定错误：** structural/registry/Board-Agent ID-ref invalid=`EVENT_INVALID`且Store/Lease call=0；same event identity changed canonical intent=`IDEMPOTENCY_CONFLICT`；response-loss relation不可证明=`RECONCILIATION_REQUIRED`。foreign source unavailable/gap不伪造为journal error。

**Mock / 消费方：** `FX-ITEM-04-123`；后继ITEM-09 Board producer与ITEM-08 Agent relation adapter；现有Operation producers。Mock只证明结构、codec和编排，不证明foreign fact或native durability。

**版本：** event source union additive minor；Operation validator/wire/fingerprint、event envelope/cursor/payload registry保持`1`。改变Operation generic validation、record wire、preimage key order或Store Port为breaking。

## 6. 行为与边界

安全：fixture无正文、secret、absolute path、raw frame；payload registry、16KiB frame cap与safe error不变。并发：不加锁/queue，existing per-stream FIFO/lease/retained identity不变。幂等：same identity/same intent恢复原receipt，changed canonical intent fail closed。N/A：本WO无Host/secret/network/业务CAS。

## 7. 验收

### 7.1 Fixture与案例

`FX-ITEM-04-123` root exact为`{schemaVersion:1,fixtureId:"FX-ITEM-04-123",contractVersion:1,cases:[...]}`，共24个hand-authored synthetic cases：

| 类别 | 数量 | 必须覆盖 |
|---|---:|---|
| `positive` | 3 | Operation/Board/Agent各一；Board refs absent；Agent operationRef exact、attempt absent |
| `negative` | 10 | unknown kind、source extra；Board ID mismatch/operationRef present/attemptRef present；Agent ID mismatch/operationRef missing/operationRef mismatch/attemptRef present/nested extra |
| `compatibility` | 3 | Operation非关联但合法eventId仍过generic而repository relation拒绝；旧101-line fixture不改且旧Operation intent fingerprint/wire literals不变；旧Operation command fact fingerprint/wire不变 |
| `fingerprint` | 3 | 三分支各一literal expected hex；primary ID变化会变，producer fingerprint变化不会变 |
| `codec-materialize` | 2 | Board、Agent materialize→encode→decode exact，record bytes无source |
| `recovery` | 3 | existing Operation recovery不回退；Board、Agent append-after-response-loss/reopen各恢复原receipt且无second append |

新test必须逐row消费fixture，用Node `crypto`独立重算intent/event digest与canonical JSON key order；禁止按`caseId`分派candidate结果、从candidate生成expected、expected反向配置fake或跳过任一row。`event-journal.test.ts`只把existing helper/oracle改为branch-aware并增加codec/recovery证明。`operation-service.test.ts`保持未修改并作为兼容回归。

### 7.2 命令

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/canonical-event-source-union.test.ts packages/sdk/test/item-04/event-journal.test.ts packages/sdk/test/item-04/operation-service.test.ts

node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/session/domain/event.ts packages/sdk/src/session/application/event-journal.ts packages/sdk/src/session/application/operation-service.ts packages/sdk/src/session/ports/operation-repository.ts packages/sdk/test/item-04/event-journal.test.ts packages/sdk/test/item-04/canonical-event-source-union.test.ts

node scripts/check-architecture.mjs --verify-only

git diff --check -- packages/sdk/src/session/domain/event.ts packages/sdk/src/session/application/event-journal.ts packages/sdk/src/session/application/operation-service.ts packages/sdk/src/session/ports/operation-repository.ts packages/sdk/test/item-04/event-journal.test.ts packages/sdk/test/fixtures/item-04/canonical-event-source-union-v1.json packages/sdk/test/item-04/canonical-event-source-union.test.ts
```

当前preflight strict tsc预期exit `2`且normalized `{path,TS code}` multiset exact为16：`operation-service.ts` `TS2379×1/TS2322×1/TS2339×6`，transitive `preparation-stage-proposal.ts` `TS2322×5`，`resource-use.ts` `TS7006×3`。完成后该multiset不得增加或换型；`event.ts`、`event-journal.ts`、`operation-repository.ts`与新union test自身诊断必须为0，Operation service仍只允许上述8条历史诊断。此债务不在本WO修复，也不得用skip/ts-ignore/放宽compiler flags隐藏。

### 7.3 Definition of Done

- [x] 七文件scoped diff；deny scope零改动，旧两fixture与`operation-service.test.ts` byte-unchanged。
- [x] 24/24 fixture、existing event/Operation regression通过；三分支正负、fingerprint、codec/materialize、response-loss/reopen均有direct evidence。
- [x] Operation generic validator/wire/intent与command fingerprint byte-compatible；repository仍是Operation ID relation唯一校验owner。
- [x] architecture、scoped diff-check通过；strict历史16诊断multiset不增加，指定新/既有实现文件新增诊断0。
- [x] fresh scoped review Blocker/P1=`0/0`；不声称foreign producer、真实Host durability或产品实操已交付。

## 8. 失败与恢复

validator/registry失败在Store/Lease前终止。append前崩溃由owner重交same durable intent；append response loss/reopen只经existing retained identity恢复原receipt，不重分sequence、不回写foreign CAS。回滚时七实现文件整体回到Operation-only branch；record wire不含source，因此无需数据迁移。若实现需要foreign fact读取、Store Port/schema或第八文件，立即停止并提交exact blocker。

## 9. 开工顺序

页首已`ready/ready`：先记录strict 16-diagnostic baseline与旧Operation fixture/test结果，再按`event.ts → event-journal.ts → Operation narrowing → fixture/tests`完成一个垂直切片，最后执行§7全部门和fresh scoped review。不得改roadmap、历史WO或在实现中补foreign producer。
