# WO-ITEM-03-009-D Model message intent codec

> 本页是 ACT-ITEM-03-009 的 **009-D** 唯一开工入口。实现者只读本页、CTR-ITEM-03-021、已验收 009-A/B/C 与 009 resolve。这是一份可独立观察的 Domain 切片：把 009-A `ModelMessageInputV1` 编成 durable JSON bytes，再 decode 回同一 intent，并给出 `messageIntentFingerprint`。不得改 kernel 三 type，不得调用 `bindForUse`，不得读 Resource 正文，不得把 009 / 010 / 05-007 / 05-008 / 04-011 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-009` 切片 `03-009-D` / `CTR-ITEM-03-021` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileModelInputIntentV1` / `parseModelInputIntentV1`。**不覆盖** resolve/`bindForUse`、PromptBuilder、04 body writer、008 整页 |
| 已完成前置 | `WO-ITEM-03-009-A` / `009-B` / `009-C` / `WO-ITEM-03-009` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-PARSE`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PARSE.md)。007 / 008 / 04-011 / 03-010 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 009 已有 role/part grammar + kernel SHA；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 009-A/B kernel types | **closed** |
| `02` 009 resolve grammar | **closed**（本页复用 copy，不改 resolve 六键） |
| `03` bindForUse / body / builder | **out of scope** |
| `04` 009 / 010 / 007 / 008 / 04-011 整页 | **out of scope** |

## 1. 功能与目标

008 §3.6 要求 ITEM-03 给出纯 codec：builder 输出与 Store bytes 必须是同一 semantic intent。

- compile 闭集 `{schemaVersion:1,messages}` → frozen `{schemaVersion,messages,messageIntentFingerprint,canonicalUtf8Bytes,canonicalBytes}`
- parse 闭集 `{source,expectedMessageIntentFingerprint}`：fatal UTF-8 + duplicate-key JSON + 同一 grammar，重算 fingerprint/bytes
- 同一 intent：compile 与 parse 的 bytes / fingerprint 相等
- extra-key / 非法 grammar / fingerprint 不符 → `MODEL_INPUT_INVALID`
- 不调用 Port，body/path/read=0

### 1.1 非目标

`ModelInputService.resolve`；session 绑定的 009 `prologue-model-input-intent-v1` fingerprint；PromptBuilder；04 write；008 整页。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。kernel 三 type 只 type-import。无 `Date`。

009 resolve 的 `messageIntentFingerprint` 含 sessionRef，在 `bindForUse` 前计算。本页 codec fingerprint **不含 session**：只绑定 caller/builder messages。后继 resolve 仍用 009 session 预像，二者不可互换。

## 3. 架构位置与调用链

```text
compileModelInputIntentV1({ schemaVersion:1, messages })
→ copyUntrustedModelMessages（009 grammar）
→ canonical JSON envelope
→ fingerprint = SHA256("prologue-model-input-intent-codec-v1\0" || FRAME(count) || FRAME(message)*)
→ CompiledModelInputIntentV1

parseModelInputIntentV1({ source, expectedMessageIntentFingerprint })
→ fatal UTF-8 → duplicate-key JSON → compile 同一 envelope
→ fingerprint 必须相等
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-009.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-009-D.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/domain/resolved-model-input.ts
packages/sdk/src/model/domain/model-input-intent.ts
packages/sdk/test/fixtures/item-03/model-input-intent.v1.json
packages/sdk/test/item-03/model-input-intent.test.ts
```

禁止改 `kernel/model-input.ts`、009 resolve 对外六键、`bindForUse`。数字字面不得下划线。禁止占用 `FX-ITEM-05-015`。

compile 禁止键：`callback`、`builder`、`sourceHex`、`sessionRef`、`execute`、`Date`。
parse 禁止键：`callback`、`builder`、`messages`、`schemaVersion`。

canonical JSON 键序：envelope=`schemaVersion,messages`；message=`role,parts`；text=`kind,text`；resource=`kind,ref`；tool_call=`kind,toolCallId,name,argumentsText`；tool_result 只写已有 optional。ref=`kind,id,revision`。

`canonicalUntrustedMessageBytes` 复用 009 已有 FRAME 预像。codec domain 字面 `prologue-model-input-intent-codec-v1`。

## 5. Contract

### CTR-ITEM-03-021

**Surface：** `packages/sdk/src/model/domain/model-input-intent.ts#compileModelInputIntentV1` / `parseModelInputIntentV1`。无 public export。

**输入 / 输出：** compile 两键 → frozen compiled intent；parse 两键 → 同一 compiled intent。

**稳定错误：** `MODEL_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-03-027`。后继 05 parse / 008 builder。

**版本：** `1`。session 进入 codec fingerprint / bindForUse / 009 整页进入本切片为 breaking。

## 6. 行为与边界

无 I/O。caller mutation 不进入结果。N/A：Host secret。

## 7. 验收

`model-input-intent.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-027",contractVersion:1,cases:[...]}`。至少 extra-key。live：text-only compile/parse 相等；非法 grammar；fingerprint 不符。009 resolve 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-input-intent.test.ts packages/sdk/test/item-03/multipart-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

非法输入不写 bytes。不自动 second compile。

## 9. 开工顺序

页首已 `ready / done`。009 / 010 / 007 / 008 / 04-011 整页保持原状态。
