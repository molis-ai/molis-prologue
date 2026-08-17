# WO-ITEM-03-009 技术任务书

> 这是 runtime resolved input 的唯一设计入口。Public `ModelMessageInputV1` / `StructuredMode` 由 accepted `WO-ITEM-03-009-A/B` 语义拥有，物理 owner 已由 `WO-ITEM-03-009-C` + accepted `WO-ITEM-05-006-C` 迁到 `kernel/model-input.ts`。本任务不得重声明它们，也不得改 kernel 三 type。ITEM-03 已冻结 resolved schema、grammar、preimage、error、五文件 allowlist 与 `VAL-ITEM-03-046～049`。`bindForUse` 已由 `WO-ITEM-04-007-B` accepted；dispatch fence 已由 `WO-ITEM-04-004-B` accepted（`9c5ec25`）。本页只实现 resolve，不实现 fence / purge。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-009` |
| 设计状态 | `ready` |
| 执行状态 | `done` |

**最终验收：`ACCEPT`。** focused 18/18；VAL-046/048 绿；review Blocker/P1=`0/0`。只消费 accepted `bindForUse`；不实现 fence / purge / adapter multipart。独立切片 [`WO-ITEM-03-009-D`](./WO-ITEM-03-009-D.md) 只做 durable intent codec，不改本页 resolve。
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-03 Contract `1.0.0-rc.21` / Behavior `1.0.0-rc.19` / declaration schema `1` / resolved input schema `1` / `FX-ITEM-03-021` |
| 迁移分类 | Adeptify history/resource 校验=`借鉴`；ITEM-04 `ResultResourceUseBindingPort` type=`适配复用`；runtime validator/preimage/error=`全新实现`。不复制 Adeptify，不发明第二 resource owner |
| 已验收可消费 | `WO-ITEM-03-009-A/B/C`、`WO-ITEM-05-006-C`、`WO-ITEM-04-007`、`WO-ITEM-04-007-B`（`e91d855`）、`WO-ITEM-04-004-B`（`9c5ec25`）、`WO-ITEM-02-002-D` 均为 `ready / done / accepted` |

## 0. 当前裁决与精确 blockers

**可开始开发。** ITEM-04 `bindForUse` 与 dispatch fence 均已 accepted。本页只写五文件 resolved input；不实现 fence / purge / adapter multipart。

### 0.1 已关闭（不再当作开工缺口）

| ID | 原 gap | 裁决 | 本页消费的 accepted 事实 |
|---|---|---|---|
| `BLOCK-03-009-01` | `WO-ITEM-04-007` 仍 `incomplete / blocked`；CTR-005 无 metadata batch bind | **关闭（过期）。** 007 已 `ready / done / accepted`。accepted type 在 `packages/sdk/src/session/ports/resource-prerequisites.ts`：`ResultResourceUseBinding` / `ResultResourceUseBindingPort.bindForUse`。本页不再发明 `ResultResourceModelInputPort` | 第 4.2 节逐字消费该 Port；`purpose` 恒 `"model-input"` |
| `BLOCK-03-009-02` | 009-B 未 accepted；resolved/runtime 未冻结 | **关闭。** 009-A/B/C 与 006-C 均 `done / accepted`。kernel 只保留三个 runtime-zero named types。本页只新增 resolved/runtime source，不重声明 | `kernel/model-input.ts`；declaration test 继续通过 |
| `BLOCK-03-009-03` | role/part、Tool 关联、bounds、preimage、resource error 未冻结 | **关闭。** 接受第 4.3～5.2 节与 `### CTR-ITEM-03-004`；Contract/Behavior 已同步 | `MODEL_INPUT_*` 三码 + `RECONCILIATION_REQUIRED` |
| `BLOCK-03-009-05` | 无 P0 multipart adapter；canonical input 无 dispatch consumer | **关闭（非 breaking-independent）。** 本页只产出 Provider-independent resolved input。accepted `1.0.0` adapter 继续拒绝 resource；media capability preflight 归 ACT-010。本页不改 adapter / 不读 bytes | text-only `1.0.0` 稳定；M-07 adapter 是后继 ITEM-03 Action，不是本页前置 |
| `BLOCK-03-009-06` | FX-021 无 closed schema；无 focused argv | **关闭。** 接受第 7 节 36-row oracle、五文件 allowlist 与 `VAL-ITEM-03-046～049` | argv 以第 7.3 节为准 |

### 0.2 仍阻塞

无。`BLOCK-03-009-07` 与 `BLOCK-03-009-04` 均已关闭：

| ID | 裁决 |
|---|---|
| `BLOCK-03-009-07` | **关闭。** `WO-ITEM-04-007-B` `done/accepted`（`e91d855`）。`bindForUse` metadata-only；focused 28/28；body spy=0 |
| `BLOCK-03-009-04` | **关闭。** `WO-ITEM-04-004-B` `done/accepted`（`9c5ec25`）。`markDispatched` + optional `resourceUse` 同事务复验 007-B guards 并打开 in-use。purge-first / fence-first 由 013 txn 裁决。本页不实现 008 public purge |

009-A/B/C 不等待本页。不得把 scripted fake 当作真实 `bindForUse`。008 public purge 仍 blocked，不是本页前置。

## 1. 功能与目标

把 App 提交的 text / resource-ref / Tool history 校验成 Provider-independent canonical model input。只绑定 ResultResource 安全 manifest，不读正文或路径。

用户结果：

- text 保序、exact UTF-8；image/large-text 只以 `ExactRef<"result-resource">` 进入 public input。
- mediaType / byteLength / contentDigest / Session / use guard 只来自 ITEM-04 bind，caller 不能伪造。
- role/part 与 Tool call/result 一一对应；非法组合、空 part、超限在 Operation/Provider 前拒绝。
- 同一批 refs 一次 `bindForUse`；全合法才返回 detached/deep-frozen resolved input 与 literal digest，失败不返回 partial。
- 本任务无 write、Provider、network、secret、body read。crash / response loss 可安全重算。

非目标：不 create/read/regenerate/purge ResultResource；不接收 path / `Uint8Array` / base64 / URL；不编码 Provider multipart；不实现 fence / lease / Tool schema / structured-output / public export。不按文本内容猜 base64。不改 `kernel/model-input.ts` 或 declaration test。

需求：`M-07`、`REL-03`、`REL-06`、`SEC-01`。行为：`BEH-ITEM-03-001/011/012/035`。

## 2. 必要背景与系统边界

### 2.1 accepted source fixed point

| source | 本任务只消费 |
|---|---|
| `WO-ITEM-03-009-A/B` + `WO-ITEM-05-006-C` | `ModelMessageInputPartV1` / `ModelMessageInputV1` / `StructuredMode` 唯一 kernel source；declaration test 只回归、不修改 |
| `WO-ITEM-04-007` + `007-B` | `packages/sdk/src/session/ports/resource-prerequisites.ts` 的 `ResultResourceUseBindingPort.bindForUse`。本页只消费，`purpose` 恒 `"model-input"` |
| `CTR-ITEM-02-002` | `ExactRef`、`canonicalExactRefBytes`、`sha256Digest` |
| `CTR-ITEM-03-004` | 本页 resolved schema / error / fingerprint |

漂移时停止，不写 shim、`as unknown as`、local resource Map 或 fallback `get/read`。

### 2.2 owner 与文件职责

| 文件 | 唯一职责 | 禁止 |
|---|---|---|
| `model/domain/resolved-model-input.ts` | resolved types、closed validator、role/tool reducer、binding 复验、canonical bytes/digest、error factory | I/O、session Domain/Port import、Provider、Operation |
| `model/ports/result-resource-model-input.ts` | 与 accepted 007 **结构逐字相同** 的 same-domain consumer Port | 第二字段、省略 `purpose`、body/read capability |
| `model/application/resolve-model-input.ts` | 先同步 copy/validate，再至多一次 `bindForUse`，复验后返回 resolved | session/ports import、Store/path/Host、fence/lease |
| `model-input-v1.json` | `FX-ITEM-03-021` 36-row literal oracle | production helper 生成 expected、真实正文/path |
| `multipart-input.test.ts` | focused domain/application/scripted Port 与 mutation-kill | 第二 validator、真实 Host、改 fixture |

Domain 只依赖 kernel / 同域 Domain。Application 只依赖 kernel / 同域 Domain·Application·Ports。ITEM-04 仍是 manifest/body/purge/use relation 唯一 owner。

## 3. 架构位置与调用链

```text
App / Function / Agent
→ future runtime.modelCalls.start（ACT-019）
→ ACT-010 ModelCall
→ ModelInputService.resolve
→ domain closed-copy + role/tool/ref validation
  → messageIntentFingerprint（Port 调用前）
→ 有 refs：一次 ResultResourceUseBindingPort.bindForUse({sessionRef,refs,purpose:"model-input"})
→ 复验 metadata + guards；body/path/read = 0
→ ResolvedModelInputV1
→ ACT-010 capability preflight / ITEM-04 prepare
→ ITEM-04 markDispatched 同事务复验 guards（BLOCK-04）
→ 后继 multipart adapter（非本页）
```

本任务只到 `ResolvedModelInputV1`。metadata bind 不是 dispatch 授权。无 resource 时 Port=0。

## 4. 技术逻辑

### 4.1 Untrusted public 与 resolved internal

Public 三 type 只从 `../../kernel/model-input.js` type-import。Resolved 唯一声明在 `model/domain/resolved-model-input.ts`：

```ts
export interface ModelInputResourceBindingV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly resourceKind: "text" | "binary" | "json" | "multimodal" | "evidence";
  readonly inputKind: "text" | "image";
  readonly mediaType: string;
  readonly byteLength: number;
  readonly contentDigest: `sha256:${string}`;
  readonly manifestDigest: `sha256:${string}`;
  readonly useGuardDigest: `sha256:${string}`;
  readonly bindingDigest: `sha256:${string}`;
}

export type ResolvedCanonicalModelPartV1 =
  | Readonly<{ kind: "text"; text: string }>
  | Readonly<{ kind: "resource"; binding: ModelInputResourceBindingV1 }>
  | Readonly<{ kind: "tool_call"; toolCallId: string; name: string; argumentsText: string }>
  | Readonly<{
      kind: "tool_result";
      toolCallId: string;
      text?: string;
      resourceBinding?: ModelInputResourceBindingV1;
    }>;

export interface ResolvedCanonicalModelMessageV1 {
  readonly role: "system" | "user" | "assistant" | "tool";
  readonly parts: readonly ResolvedCanonicalModelPartV1[];
}

export interface ResolvedModelInputV1 {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly messages: readonly ResolvedCanonicalModelMessageV1[];
  readonly resourceBindings: readonly ModelInputResourceBindingV1[];
  readonly batchGuardDigest: `sha256:${string}`;
  readonly messageIntentFingerprint: `sha256:${string}`;
  readonly messagesFingerprint: `sha256:${string}`;
}

export interface ModelInputService {
  resolve(input: Readonly<{
    sessionRef: ExactRef<"session">;
    messages: readonly ModelMessageInputV1[];
  }>): Promise<ResolvedModelInputV1>;
}
```

`resourceKind` 逐字复制 Port `kind`，不是第二 kind owner。internal binding 不从 public/testing root 导出。

### 4.2 ITEM-04 必须接受的 exact consumer Port

下列形状 **已经** 出现在 accepted `resource-prerequisites.ts`，且 `WO-ITEM-04-007-B` 已交付实现。ITEM-03 same-domain Port 必须结构相同，不得改名、加减字段、放宽 `purpose` 或返回 body/path。

```ts
export interface ResultResourceUseBinding {
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly kind: "text" | "binary" | "json" | "multimodal" | "evidence";
  readonly mediaType: string;
  readonly byteLength: number;
  readonly contentDigest: `sha256:${string}`;
  readonly manifestDigest: `sha256:${string}`;
  readonly useGuardDigest: `sha256:${string}`;
}

export interface ResultResourceUseBindingPort {
  bindForUse(input: Readonly<{
    sessionRef: ExactRef<"session">;
    refs: readonly ExactRef<"result-resource">[];
    purpose: "model-input" | "function-input" | "tool-input" | "artifact-read" | "export";
  }>): Promise<Readonly<{
    bindings: readonly ResultResourceUseBinding[];
    batchGuardDigest: `sha256:${string}`;
  }>>;
}
```

ITEM-03 调用约定（ITEM-04 必须接受，不得让 009 改 Port）：

1. `purpose` 恒 `"model-input"`。其他 purpose 本页调用 0。
2. `refs` 按 first-occurrence 去重，`0..32`；本页在 `refs.length===0` 时不调用 Port。
3. 结果必须同序、同数量、无 extra/duplicate。
4. 只读 published manifest metadata。`get` 正文、`read`、`openVerifiedRead`、`arrayBuffer`、path、stage ref、owner、retention secret、Store chunk 调用必须 0。
5. 只接受 same exact Session 且 published 的 generation。foreign Session、absent、purged 同形 `RESOURCE_NOT_FOUND`（不泄漏存在性）。expired=`RESOURCE_EXPIRED`。substrate unavailable=`RESOURCE_UNAVAILABLE`。manifest/digest 畸形=`RECONCILIATION_REQUIRED`。
6. `useGuardDigest` 绑定 owner / session / ref / manifest / retention visibility，必须能被 ACT-004 fence 同事务复验。`batchGuardDigest` 覆盖本次 first-occurrence bindings。二者算法/preimage 由 ITEM-04 唯一冻结；009 只复验 `sha256:`+64 lowercase hex，并写入本页 binding/messages digest。
7. 成功结果不含执行 capability、lease token、body、path。bind 本身不写 durable in-use；in-use 只在 fence（`BLOCK-03-009-04`）建立。
8. 禁止 JS boolean、Memory map、Resource repository 反查 Operation、把 use relation 写进 manifest。

009 错误投影：`RESOURCE_NOT_FOUND|RESOURCE_EXPIRED` → `MODEL_INPUT_RESOURCE_STALE`；`RESOURCE_UNAVAILABLE` → `MODEL_INPUT_RESOURCE_UNAVAILABLE`；integrity/shape drift → `RECONCILIATION_REQUIRED`。009 不把 ITEM-04 raw code/message 透出。

### 4.3 Closed grammar、inputKind 与 bounds

plain closed own-enumerable graph；拒绝 extra/missing/symbol/inherited/accessor/class/proxy/coercion/显式 `undefined`/cycle。第一个 `await` 前完成 detached copy。

| role | allowed parts | 额外约束 |
|---|---|---|
| `system` | `text` | 每 part 非空；禁 resource/tool |
| `user` | `text \| resource` | 至少一个 part；保序 |
| `assistant` | `text \| tool_call` | `toolCallId` 全 request 唯一 |
| `tool` | `tool_result` | 每项消费一个此前未消费的 assistant `tool_call` |

`tool_result` 必须有 `toolCallId`，且至少有 `text` 或 `resourceRef`。每个 `tool_call` 恰好被一个后续 result 消费。name 沿 CTR-003；`toolCallId`=`^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$`。`argumentsText` 为 1..262144 UTF-8、strict JSON object；拒绝 duplicate key / trailing token / 非 object / nonfinite；验证后保留原 string。

Limits：messages `1..1024`；每 message parts `1..256`；总 parts `1..4096`；每 text `1..262144` UTF-8；distinct refs `0..32`、occurrences `0..64`；canonical metadata（不含 body）`1..1048576`。超限不截断。

public resource part 只有 `kind:"resource"` + exact ref。

`inputKind` 是 ITEM-03 分类，不是 Provider capability：

| Port `kind` | 接受的 `mediaType` | `inputKind` |
|---|---|---|
| `text` | `^text/[a-z0-9!#$&^_.+-]{1,127}$`，无参数 | `text` |
| `binary` 或 `multimodal` | exact `image/png` \| `image/jpeg` \| `image/webp` \| `image/gif` | `image` |
| `json` / `evidence` / 其他 media | — | `MODEL_INPUT_RESOURCE_UNSUPPORTED` |

`mediaType` 必须是 ITEM-04 回传的 lowercase ASCII，1..256 bytes，不 trim / sniff / 按 extension 或 model 名猜。Provider 是否支持该 `inputKind` 归 ACT-010。

### 4.4 控制顺序

1. closed-validate session/messages 并同步 copy；失败 `MODEL_INPUT_INVALID`，Port=0。
2. 单 pass 验证 role/part/bounds/Tool；按 first occurrence 收集 unique refs；失败 Port=0。
3. 计算 `messageIntentFingerprint`（仍 Port=0）。
4. 无 resource：构造 text/tool resolved，`batchGuardDigest` 用第 5.1 节 empty-set，Port=0。
5. 有 resource：恰好一次 `bindForUse({sessionRef,refs,purpose:"model-input"})`。
6. 复验 closed shape、顺序、ref/session、kind/mediaType/byteLength/content/manifest/use/batch guard；任一 drift 不返回 partial。
7. 按第 4.3 节生成 binding；caller 原 part 位置不变；`resourceBindings` first-occurrence。
8. 连续构造 canonical bytes 两次，必须 byte-equivalent，否则 `RECONCILIATION_REQUIRED`。deep-freeze 全部 object/array。

## 5. Contract

### 5.1 Canonical preimages

只调用 kernel `sha256Digest` / `canonicalExactRefBytes`。可变段用 4-byte unsigned big-endian FRAME。count 为无前导零 base10。

```text
messageIntentFingerprint = SHA256(
  UTF8("prologue-model-input-intent-v1\0")
  || FRAME(canonicalExactRefBytes(sessionRef, "session"))
  || FRAME(base10MessageCount)
  || FRAME(canonicalUntrustedMessageBytes(message[0])) ...
)

emptyBatchGuardDigest = SHA256(
  UTF8("prologue-model-input-resource-batch-v1\0") || FRAME("0")
)

resourceBindingDigest = SHA256(
  UTF8("prologue-model-input-resource-binding-v1\0")
  || FRAME(canonicalExactRefBytes(ref, "result-resource"))
  || FRAME(canonicalExactRefBytes(sessionRef, "session"))
  || FRAME(UTF8(resourceKind))
  || FRAME(UTF8(inputKind))
  || FRAME(UTF8(mediaType))
  || FRAME(UTF8(base10ByteLength))
  || FRAME(UTF8(contentDigest))
  || FRAME(UTF8(manifestDigest))
  || FRAME(UTF8(useGuardDigest))
)

messagesFingerprint = SHA256(
  UTF8("prologue-model-input-messages-v1\0")
  || FRAME(canonicalExactRefBytes(sessionRef, "session"))
  || FRAME(base10MessageCount)
  || FRAME(canonicalResolvedMessageBytes(message[0])) ...
  || FRAME(UTF8(batchGuardDigest))
)
```

Untrusted message key order=`role,parts`。Untrusted part：text=`kind,text`；resource=`kind,ref`；tool_call=`kind,toolCallId,name,argumentsText`；tool_result=`kind,toolCallId,text,resourceRef`，optional 缺省写 EMPTY。

Resolved message key order=`role,parts`。Resolved part：text=`kind,text`；resource=`kind,binding`；tool_call=`kind,toolCallId,name,argumentsText`；tool_result=`kind,toolCallId,text,resourceBinding`，optional 缺省写 EMPTY。binding 字段顺序同 `resourceBindingDigest`（含 `schemaVersion=1` 的十进制 `1` 作为首 FRAME 之前的固定 domain，不再单列）。Port 返回的 `batchGuardDigest` 原样进入 messages fingerprint；无 resource 时用 `emptyBatchGuardDigest`。

### 5.2 Stable errors

| 顺序 | source | target code | 后续调用 |
|---:|---|---|---|
| 1 | malformed session/message/part/ref/tool JSON、bounds | `MODEL_INPUT_INVALID` | Port/Operation/Provider 0 |
| 2 | absent / foreign Session / purged / expired / ref stale | `MODEL_INPUT_RESOURCE_STALE` | Operation/Provider 0 |
| 3 | unsupported kind/media/`inputKind` | `MODEL_INPUT_RESOURCE_UNSUPPORTED` | Operation/Provider 0 |
| 4 | binding/guard/content/manifest 畸形或两次 canonical 不一致 | `RECONCILIATION_REQUIRED` | Operation/Provider 0 |
| 5 | ITEM-04 storage/capability unavailable | `MODEL_INPUT_RESOURCE_UNAVAILABLE` | Operation/Provider 0 |
| 6 | fence 复验 guard drift（ACT-010 消费，本页不触发） | `MODEL_INPUT_RESOURCE_STALE` | fence/Provider 0 |

`createModelInputError` 是本页唯一 factory：`STALE=(never,refresh_ref)`、`UNSUPPORTED=(never,fix_input)`、`UNAVAILABLE=(same_operation,reconcile)`、`INVALID=(never,fix_input)`、`RECONCILIATION_REQUIRED=(never,reconcile)`。`message===code`；无 stack/raw cause。error/log 不含 text、Tool arguments、resource metadata 原文、digest、owner/session 存在性、path、body、URL。

### CTR-ITEM-03-004

**Surface：** `ModelInputService.resolve` → `ResolvedModelInputV1`。same-domain consumer Port 与 accepted 007 `ResultResourceUseBindingPort` 结构逐字相同；`purpose` 恒 `"model-input"`。

**输入 / 输出：** untrusted `ModelMessageInputV1[]` + Runtime-derived Session → resolved messages / bindings / `messageIntentFingerprint` / `messagesFingerprint` / `batchGuardDigest`。无 body/path。无 refs 时 Port=0。

**稳定错误：** `MODEL_INPUT_INVALID`、`MODEL_INPUT_RESOURCE_STALE`、`MODEL_INPUT_RESOURCE_UNSUPPORTED`、`MODEL_INPUT_RESOURCE_UNAVAILABLE`、`RECONCILIATION_REQUIRED`。

**Mock / 消费方：** scripted `ResultResourceUseBindingPort` 与 production 共用 domain；不声称真实 storage / purge / fence。ACT-010、ITEM-05/08/11/30 消费 resolved；adapter `1.0.0` 不消费 resource binding。

**版本：** public declaration schema `1`；resolved schema `1`；intent/messages fingerprint `1`。

## 6. 行为与边界

- 无 mutation / Clock / CAS。same detached input + same Port bindings → byte-equivalent。
- bind Promise 丢失：write=0，可重调 exact refs。若未来 Port 带 durable relation，只由 ITEM-04 原 identity 恢复。
- bind 先拿到的 guard 在 fence 建立 in-use 前不授权执行；purge 先赢则 stale。不能两边都成功。
- 同 ref 多 occurrence 只 bind 一次，各位置 binding byte-equivalent；不同 revision 是两个 exact refs。
- 并发 resolve 不得共享 mutable output。无 module cache。
- Domain/Application 不调用 `ResultResourceApi.read`、Host intake、fs、fetch、Provider。
- 合法 text 不做内容启发式。

## 7. 验收

### 7.1 `FX-ITEM-03-021`

path：`packages/sdk/test/fixtures/item-03/model-input-v1.json`。`schemaVersion=1`，`fixtureId="FX-ITEM-03-021"`。根键 exact `concurrencyCases,fixtureId,negativeCases,positiveCases,recoveryCases,schemaVersion`。恰好 6/18/4/8 行，36 个全局唯一 `caseId` 顺序固定：

```text
IN-POS-text-only, IN-POS-user-image, IN-POS-mixed-user,
IN-POS-assistant-tool-call, IN-POS-text-tool-result, IN-POS-resource-tool-result,
IN-NEG-closed-shape, IN-NEG-role-part, IN-NEG-empty-part, IN-NEG-text-oversize,
IN-NEG-metadata-oversize, IN-NEG-inline-bytes, IN-NEG-inline-base64-field,
IN-NEG-path-field, IN-NEG-tool-id-duplicate, IN-NEG-tool-result-unmatched,
IN-NEG-tool-result-before-call, IN-NEG-tool-result-twice, IN-NEG-tool-call-unconsumed,
IN-NEG-tool-json-invalid, IN-NEG-resource-missing, IN-NEG-resource-foreign-session,
IN-NEG-resource-stale, IN-NEG-resource-unsupported,
IN-REC-binding-response-loss, IN-REC-after-binding-before-return,
IN-REC-restart-resource-present, IN-REC-restart-resource-purged,
IN-CON-bind-vs-purge-left, IN-CON-bind-vs-purge-right,
IN-CON-fence-vs-purge-left, IN-CON-fence-vs-purge-right,
IN-CON-caller-mutation-vs-copy-left, IN-CON-caller-mutation-vs-copy-right,
IN-CON-parallel-resolve-alias-left, IN-CON-parallel-resolve-alias-right
```

positive 的 `expectedUniqueResourceReads`：text-only / assistant-tool-call / text-tool-result = `0`，其余 = `1`。negative 的 `expectedBodyReads=0`、`expectedProviderCalls=0`。literal digest 由作者用独立 Node `crypto` 离线写死。只允许 synthetic 短 text / Tool JSON / safe refs。

fence-vs-purge 两行只证明 scripted fence double 的 winner；不声称真实 ACT-004/008 原子性。

### 7.2 Focused matrix

`CASE-01` text-only Port=0。`CASE-02` user image/mixed 一次 bind。`CASE-03` duplicate occurrence 一次 bind。`CASE-04` 四 role 合法/非法。`CASE-05` call/result 一一对应与 strict JSON。`CASE-06` 边界 min/max/+1。`CASE-07` extra bytes/base64/path/url 拒绝，合法 text 不误杀。`CASE-08` missing/foreign/purged/expired 安全投影，body=0。`CASE-09` unsupported kind/media。`CASE-10` malformed/reordered Port result 无 partial。`CASE-11` response loss/restart write/provider=0。`CASE-12` bind/fence vs purge 单 winner（scripted）。`CASE-13` caller mutation / parallel 无 alias。`CASE-14` 删除任一 check 则 suite 失败。`CASE-15` source 无 read/chunk/path/base64/fetch/Provider/Operation/Map/mutex/latest/Date/random，且无 `session/ports` 或 `session/domain` import。

### 7.3 Direct commands

全部 `cwd=/Users/yijunwang/code/prologue`，`CI=1`，`NO_COLOR=1`，exit 0。Plan 已分配 `VAL-ITEM-03-046～049`。

`VAL-ITEM-03-046`（60s）：

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const p='packages/sdk/test/fixtures/item-03/model-input-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));const root='concurrencyCases,fixtureId,negativeCases,positiveCases,recoveryCases,schemaVersion';const ids=['IN-POS-text-only','IN-POS-user-image','IN-POS-mixed-user','IN-POS-assistant-tool-call','IN-POS-text-tool-result','IN-POS-resource-tool-result','IN-NEG-closed-shape','IN-NEG-role-part','IN-NEG-empty-part','IN-NEG-text-oversize','IN-NEG-metadata-oversize','IN-NEG-inline-bytes','IN-NEG-inline-base64-field','IN-NEG-path-field','IN-NEG-tool-id-duplicate','IN-NEG-tool-result-unmatched','IN-NEG-tool-result-before-call','IN-NEG-tool-result-twice','IN-NEG-tool-call-unconsumed','IN-NEG-tool-json-invalid','IN-NEG-resource-missing','IN-NEG-resource-foreign-session','IN-NEG-resource-stale','IN-NEG-resource-unsupported','IN-REC-binding-response-loss','IN-REC-after-binding-before-return','IN-REC-restart-resource-present','IN-REC-restart-resource-purged','IN-CON-bind-vs-purge-left','IN-CON-bind-vs-purge-right','IN-CON-fence-vs-purge-left','IN-CON-fence-vs-purge-right','IN-CON-caller-mutation-vs-copy-left','IN-CON-caller-mutation-vs-copy-right','IN-CON-parallel-resolve-alias-left','IN-CON-parallel-resolve-alias-right'];if(x.schemaVersion!==1||x.fixtureId!=='FX-ITEM-03-021'||Object.keys(x).sort().join(',')!==root)process.exit(1);const g=[['positiveCases',6],['negativeCases',18],['recoveryCases',4],['concurrencyCases',8]];const r=g.flatMap(([k,n])=>{if(!Array.isArray(x[k])||x[k].length!==n)process.exit(1);return x[k]});if(r.map(v=>v.caseId).join(',')!==ids.join(',')||/authorization|bearer|credential|realPrompt|responseBody|rawPath|\\/Users\\//i.test(JSON.stringify(x)))process.exit(1);"]
```

`VAL-ITEM-03-047`（180s）：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-03/multipart-input.test.ts"]
```

`VAL-ITEM-03-048`（180s）：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/kernel/model-input.ts","packages/sdk/src/model/domain/resolved-model-input.ts","packages/sdk/src/model/ports/result-resource-model-input.ts","packages/sdk/src/model/application/resolve-model-input.ts","packages/sdk/test/item-03/model-input-declaration.test.ts","packages/sdk/test/item-03/multipart-input.test.ts"]
```

`VAL-ITEM-03-049`（60s）：

```json
["git","diff","--check","--","packages/sdk/src/model/domain/resolved-model-input.ts","packages/sdk/src/model/ports/result-resource-model-input.ts","packages/sdk/src/model/application/resolve-model-input.ts","packages/sdk/test/fixtures/item-03/model-input-v1.json","packages/sdk/test/item-03/multipart-input.test.ts"]
```

### 7.4 Definition of Done

1. 第 0.2 节两项 remaining blocker 已由 ITEM-04 关闭并 accepted（007-B `e91d855`、004-B `9c5ec25`）；Contract/Behavior/Plan/README 与本页无 API/error/preimage/argv 漂移。
2. 产品 diff 恰好五文件；kernel / declaration test / ITEM-04 / adapter `1.0.0` 零修改。
3. 第 7.2 节与 `VAL-ITEM-03-046～049` 全绿；mutation-kill 命中。
4. 全部 case body/path/Host/Provider/Operation=0；metadata batch 至多 1。
5. Mock 不声称真实 storage/purge/fence。

## 8. 失败与恢复

需要 caller 提供 mediaType/digest/path/bytes、直接 `get/read`、改 Provider `1.0.0`、新增 resource cache 或扩大 allowlist 时立即停止。不得在本页实现 ITEM-04 Port、fence 或 adapter multipart。失败只返回第 5.2 节码；无 partial。

## 9. 开工顺序

1. `BLOCK-03-009-07` / `04` 已关闭；本页 `ready / ready`。
2. 执行者只改五文件并跑 `VAL-ITEM-03-046～049`。
3. 先红灯 fixture（含 36 caseId 与 mutation-kill），再写 Domain / Port / Application。
4. 不实现 fence / purge / adapter multipart，不改 kernel 三 type。
