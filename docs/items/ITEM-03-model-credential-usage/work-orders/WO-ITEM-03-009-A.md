# WO-ITEM-03-009-A Model message input declaration foundation

> 本 Work Order 只建立 `ModelMessageInputV1` 的唯一 TypeScript declaration owner，供 ITEM-05 PromptBuilder 与后续 ITEM-03 model-input resolver 共享。它不实现 runtime validator、resource resolve、codec、fingerprint、durable intent 或 dispatch fence。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-009-A` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2 foundation` |
| Direct predecessor | `WO-ITEM-02-002-D`（accepted shared `ExactRef<K>` owner） |
| Contract / Behavior | `CTR-ITEM-03-004` / `BEH-ITEM-03-028` |
| Declaration schema | `ModelMessageInputV1` schema `1` |

**验收结论：`ready / done`，exact two-file实现已accepted。** `model-input.ts`与第4.1节冻结声明逐字一致；`TYPE-01～06`、unique declaration/runtime-zero与scoped diff三门均exit 0。实现没有runtime value/I/O、fixture或package public export。

## 1. 功能与目标

建立一个可先实现、无后置依赖的窄类型基础层：

```text
accepted kernel ExactRef<K>
→ ITEM-03 declaration-only model-input source
→ ITEM-05 PromptBuilderOutputV1 type-only consumer
→ later WO-ITEM-03-009 runtime validation/resource resolution
```

用户结果是 App、Function 与后续 ModelCall 使用同一份 untrusted message input 类型；resource input只携带 exact `ResultResource` ref，caller不能在类型表面提交`mediaType`、digest、bytes、path、base64或URL。

本任务唯一 outcome 是两个 named type exports及其最小compile-time contract test。它不声称输入已经过runtime校验，也不使multipart Provider、ResultResource binding或ModelCall可以执行。

非目标：

- 不实现 WO-ITEM-03-009 的closed runtime validator、role/tool reducer、resource metadata binding、canonical bytes或error mapping。
- 不实现 ITEM-05 WO-008 的builder invocation、prompt intent codec、durable intent、timeout/cancel或recovery。
- 不修改 `CanonicalModelPart`、`CanonicalModelMessage`、`ProviderMessage`、built-in adapter、ModelCall、ITEM-04 resource/fence或package public entrypoint。
- 不新增fixture、runtime value export、function/class/enum/const、dependency、API Report、compat alias、cache、Store、Host或I/O。

## 2. 必要背景与系统边界

### 2.1 Accepted input与消费者

| Source / consumer | 本任务使用或交付的exact fact |
|---|---|
| `packages/sdk/src/kernel/identity.ts` | accepted唯一 `ExactRef<K>` declaration；本任务只做type-only import |
| ITEM-05 `PromptBuilderOutputV1.messages` | 只type-import `ModelMessageInputV1`；不复制或解释message grammar |
| WO-ITEM-03-009-B | 后续在同一owner source上只增量增加Contract已冻结的`StructuredMode` declaration；不得重声明本任务types |
| WO-ITEM-03-009 | 在009-B accepted后增加runtime validation/resolved types；不得重声明三个foundation types |
| WO-ITEM-03-010 / ITEM-05 WO-008 | 只在各自前置accepted后消费runtime-resolved result；本任务不提供可执行能力 |

`WO-ITEM-02-002-D`已accepted；target source/test现已按exact two-file allowlist实现并accepted，因此本任务准确为`ready / done`。

### 2.2 Owner边界

- ITEM-03是`ModelMessageInputPartV1`与`ModelMessageInputV1`唯一declaration owner。
- source-level named export固定来自`packages/sdk/src/model/domain/model-input.ts`。本任务不修改package root/subpath export；最终public package投影仍归WO-ITEM-03-019。
- ITEM-05 source只能使用exact type-only import `../../model/domain/model-input.js`。它不得声明alias、复制union、扩展resource字段或import resolved/internal resource metadata。
- WO-ITEM-03-009-B是该source的唯一declaration correction，只能增量增加`StructuredMode`；其后WO-ITEM-03-009才可复用三个accepted types并增加runtime resolver相关内容。

## 3. 架构位置与调用链

```text
packages/sdk/src/kernel/identity.ts              [accepted type owner]
  → packages/sdk/src/model/domain/model-input.ts [本WO唯一declaration owner]
    → packages/sdk/src/function/domain/prompt-builder.ts [ITEM-05 type-only consumer]
    → later ITEM-03 application resolver              [WO-009]
```

本任务没有application/Port/adapter调用链。TypeScript emit后不增加runtime dependency edge、state、I/O或副作用。

### Exact two-file allowlist

1. `packages/sdk/src/model/domain/model-input.ts` (`create`)
2. `packages/sdk/test/item-03/model-input-declaration.test.ts` (`create`)

永久deny：其他ITEM-03/05 source/test/fixture、public/testing entrypoint、package/config/lock/API Report、ITEM-04/06、Rust/Tauri/Host、generated output。若任一target已由未知owner创建，停止并做owner review，不覆盖。

## 4. 技术逻辑

### 4.1 Exact declaration surface

`model-input.ts`只有一个type-only import和两个named type exports。字段闭集与role/part矩阵固定为：

```ts
import type { ExactRef } from "../../kernel/identity.js";

type ModelMessageTextInputPartV1 = Readonly<{
  kind: "text";
  text: string;
}>;

type ModelMessageResourceInputPartV1 = Readonly<{
  kind: "resource";
  ref: ExactRef<"result-resource">;
}>;

type ModelMessageToolCallInputPartV1 = Readonly<{
  kind: "tool_call";
  toolCallId: string;
  name: string;
  argumentsText: string;
}>;

type ModelMessageToolResultInputPartV1 =
  | Readonly<{
      kind: "tool_result";
      toolCallId: string;
      text: string;
      resourceRef?: ExactRef<"result-resource">;
    }>
  | Readonly<{
      kind: "tool_result";
      toolCallId: string;
      text?: never;
      resourceRef: ExactRef<"result-resource">;
    }>;

export type ModelMessageInputPartV1 =
  | ModelMessageTextInputPartV1
  | ModelMessageResourceInputPartV1
  | ModelMessageToolCallInputPartV1
  | ModelMessageToolResultInputPartV1;

export type ModelMessageInputV1 =
  | Readonly<{ role: "system"; parts: readonly ModelMessageTextInputPartV1[] }>
  | Readonly<{
      role: "user";
      parts: readonly (ModelMessageTextInputPartV1 | ModelMessageResourceInputPartV1)[];
    }>
  | Readonly<{
      role: "assistant";
      parts: readonly (ModelMessageTextInputPartV1 | ModelMessageToolCallInputPartV1)[];
    }>
  | Readonly<{ role: "tool"; parts: readonly ModelMessageToolResultInputPartV1[] }>;
```

这里的“closed”冻结可出现的discriminant与own field vocabulary，并让object-literal/type-level consumer拒绝非法role/part、caller-owned resource metadata和无payload tool result。TypeScript结构类型不能替代untrusted runtime validation；plain own-data graph、非空/bytes/count bounds、tool call/result时序、duplicate检测与detached copy仍唯一归WO-ITEM-03-009。

### 4.2 Implementation restrictions

- Source不得出现value import/export、runtime validator、type assertion、namespace/module augmentation、index signature、open `Record<string, unknown>`或catch-all part。
- `ModelMessageInputV1`不得alias `CanonicalModelMessage`或`ProviderMessage`；resource part不得有optional metadata escape hatch。
- Test只type-import上述两个exports，以positive assignments和定位准确的`@ts-expect-error`证明surface；不得复制生产type作为oracle。
- Test没有Vitest runtime suite、fixture、dynamic import、I/O或snapshot；验收唯一依赖strict `tsc`真正消费negative type expectations。

## 5. Contract

### CTR-ITEM-03-004

**Surface：** source-internal/public-shaped named type exports `ModelMessageInputPartV1`与`ModelMessageInputV1`，唯一source为`packages/sdk/src/model/domain/model-input.ts`；package public export后置到WO-ITEM-03-019。

**输入 / 输出：** compile-time consumer提交closed text/resource-ref/tool-call/tool-result message union；输出是同一TypeScript类型关系，不产生runtime value、resolved message、resource binding、receipt或fingerprint。

**稳定错误：** 本任务没有runtime error。非法role/part/field/ref-kind在strict type test中编译失败；runtime `MODEL_INPUT_INVALID`及resource errors仍归WO-ITEM-03-009。

**Mock / 消费方：** compile-time test是唯一当前Mock；ITEM-05 PromptBuilder只type-import，WO-ITEM-03-009/010与Agent/Tokenizer/ITEM-30后续消费。该test不声称runtime closed validation、resource authority、Provider capability或Host安全。

**版本：** declaration schema `1`。改变role集合、part discriminant、field vocabulary、resource-ref-only规则或tool-result payload requirement是breaking review；增加package export不由本任务决定。

## 6. 行为与边界

- Happy：四种role的合法text/resource/tool combinations可assign给`ModelMessageInputV1`；tool result可含text、resourceRef或二者。
- Negative：system resource、user tool call、assistant tool result、tool text、resource `mediaType|bytes|path|base64|url`、错误ref kind、无payload tool result、extra message field均由object-literal strict typecheck拒绝。
- Idempotency/concurrency：declaration无state；并发编译与重跑结果相同。
- Crash/restart/cancel/timeout：无runtime工作或durable事实，不适用且副作用为0。
- Security：source不接触正文值、resource body/path、secret、callback、network、Store或Host；类型存在不代表input已授权或已校验。
- Owner：ITEM-05不得为解锁自身复制grammar；WO-009不得删除/重声明accepted types，只能在同source增量实现resolver。

## 7. 验收

### 7.1 Type cases

`model-input-declaration.test.ts`至少包含以下named compile-time cases：

| Case | Proves |
|---|---|
| `TYPE-01` | system text、user text/resource、assistant text/tool-call、tool text/resource/both均assignable |
| `TYPE-02` | resource exact ref只接受kind=`result-resource` |
| `TYPE-03` | role/part非法组合被`@ts-expect-error`消费 |
| `TYPE-04` | resource caller metadata与message/part extra field被拒绝 |
| `TYPE-05` | tool result没有text/resourceRef时被拒绝；二者同时存在可接受 |
| `TYPE-06` | ITEM-05所需readonly messages数组可保持type-only assignability，无runtime import |

### 7.2 Direct commands

全部`cwd=/Users/yijunwang/code/prologue`、timeout `180s`、expected exit `0`。

Strict direct TypeScript：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--pretty","false","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--skipLibCheck","false","--types","node","packages/sdk/src/kernel/identity.ts","packages/sdk/src/model/domain/model-input.ts","packages/sdk/test/item-03/model-input-declaration.test.ts"]
```

Unique declaration/runtime-zero gate：

```json
["node","--input-type=module","--eval","import{readdirSync,readFileSync}from'node:fs';import{join}from'node:path';const root='packages/sdk/src',target='packages/sdk/src/model/domain/model-input.ts',walk=p=>readdirSync(p,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(p,e.name)):e.name.endsWith('.ts')?[join(p,e.name)]:[]),names=['ModelMessageInputPartV1','ModelMessageInputV1'],hits=names.map(n=>walk(root).filter(p=>new RegExp('export\\\\s+(?:type|interface)\\\\s+'+n+'\\\\b').test(readFileSync(p,'utf8'))));if(hits.some(x=>x.length!==1||x[0]!==target))throw new Error('OWNER:'+JSON.stringify(hits));const s=readFileSync(target,'utf8');if(!s.includes('import type { ExactRef }')||!s.includes('export type ModelMessageInputPartV1')||!s.includes('export type ModelMessageInputV1')||/export\\\\s+(?:const|function|class|enum)|\\\\b(?:fetch|readFile|writeFile|process\\.env)\\b/.test(s))throw new Error('SURFACE')"]
```

Scoped whitespace：

```json
["git","diff","--check","--","packages/sdk/src/model/domain/model-input.ts","packages/sdk/test/item-03/model-input-declaration.test.ts"]
```

Definition of Done：

1. 两个allowlist文件是全部实现diff；无fixture、runtime export、package/API Report或上游修改。
2. Exact declaration与第6节行为一致；ITEM-05可用type-only import消费。
3. `TYPE-01～06`全部由strict tsc证明，negative expectations没有unused。
4. 三条direct命令exit0；source owner唯一且runtime-zero。
5. 本WO执行状态已改为`done`；WO-ITEM-05-005的source执行门已解除，但不自动越过其正常顺序门。

## 8. 失败与恢复

- Target已存在、owner重复或accepted `ExactRef` path/export漂移：停止，报告exact source/symbol；不覆盖、不建compat alias。
- strict type test需要runtime helper、validator、fixture或ITEM-05 source才能通过：说明scope已扩大，停止并修订设计。
- TypeScript无法在不放宽union的情况下表达已冻结关系：保持原Contract，不使用`any|unknown|Record`逃逸，回到Contract review。
- 本任务失败没有partial runtime state；只回退两个allowlist文件即可，不影响Provider/Credential/Model Admin事实。

## 9. 开工顺序

1. 已确认`WO-ITEM-02-002-D` accepted，两个allowlist target没有其他owner。
2. 已创建declaration-only `model-input.ts`与最小compile-time test。
3. strict TypeScript、unique owner/runtime-zero、scoped whitespace均exit 0。
4. Definition of Done已逐项满足，execution为`done`。
5. ITEM-05 WO-005的真实source gate已关闭；其设计不重开，执行只等待WO-004 accepted（WO-003已done/accepted）。
6. WO-ITEM-03-009-B可在同一source增量增加`StructuredMode`；随后WO-ITEM-03-009只实现resolved/runtime部分，不重复三个foundation声明。
