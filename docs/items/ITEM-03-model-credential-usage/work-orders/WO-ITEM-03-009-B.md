# WO-ITEM-03-009-B StructuredMode declaration correction

> 本 Work Order 只把 ITEM-03 Contract 已冻结的 `StructuredMode` 补到既有 declaration-only source，供 ITEM-05 Product Function definition 与后续 ModelCall 共享。它不实现 structured-output validation、ModelCall、resolution、Provider mapping 或 package public export。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-009-B` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final Sol review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；三条direct gate全绿 |
| 优先级 / Milestone | `P0` / `M2 foundation` |
| Direct predecessor | `WO-ITEM-03-009-A`（`done / accepted` declaration-only owner） |
| Contract / Behavior | `CTR-ITEM-03-004` / `BEH-ITEM-03-029` |
| Declaration schema | `StructuredMode` schema `1` |

**验收裁决：`ready / done`，final Sol review=`ACCEPT`。** `WO-ITEM-03-009-A` 已接受的 `model-input.ts`、compile-time test 与唯一 `ExactRef<K>` type import构成完整前置；本 correction 已按exact two-file allowlist完成并通过三条direct gate。ITEM-05 WO-006 的 StructuredMode source gate现已关闭，且其独立WO-005顺序门也已accepted。

## 1. 功能与目标

建立一个最小、无后置依赖的共享声明：

```text
accepted ExactRef<K> + accepted model-input declaration owner
→ add named StructuredMode type in the same source
→ ITEM-05 ProductFunctionDefinition type-only import
→ later ITEM-03 ModelCall / structured-output runtime consumers
```

唯一 outcome 是在现有 source/test 中增量加入一个 named type export和对应 compile-time cases。三种variant逐字保持 ITEM-03 shared Contract：

- `none`：不携带 output Contract；
- `native_required`：携带 exact `ExactRef<"contract">`；
- `validated_json`：携带 exact `ExactRef<"contract">`。

非目标：

- 不实现 syntax/schema/semantic validation、native capability preflight、fallback、typed result或错误映射。
- 不实现 ModelCall、Model resolution、Provider request、ResultResource、Operation/Attempt、dispatch fence或network。
- 不修改既有 `ModelMessageInputPartV1` / `ModelMessageInputV1` 语义、role/part grammar或其 runtime resolver设计。
- 不新增 source、fixture、runtime value、function/class/enum/const、dependency、package export、API Report、compat alias、Store、Host或I/O。

## 2. 必要背景与系统边界

| Source / consumer | 本任务只使用或交付的事实 |
|---|---|
| `packages/sdk/src/kernel/identity.ts` | accepted唯一 `ExactRef<K>`；现有 source 已做 type-only import |
| `packages/sdk/src/model/domain/model-input.ts` | WO-009-A accepted declaration-only owner；本任务在同一owner增量增加 `StructuredMode` |
| `packages/sdk/test/item-03/model-input-declaration.test.ts` | WO-009-A accepted compile-time regression；本任务只追加 StructuredMode cases并保留旧case |
| ITEM-05 WO-006 | 只以 `import type { StructuredMode } from "../../model/domain/model-input.js"` 消费 |
| ITEM-03 WO-009/010/011 | 只有各自前置accepted后才消费runtime语义；不得反向阻塞本foundation |

Owner规则：

- ITEM-03 是 `StructuredMode` 唯一 declaration owner，唯一 source path固定为 `packages/sdk/src/model/domain/model-input.ts`。
- ITEM-05 不得复制union、建立alias owner或把自己的 runtime validator写入此source。
- WO-009-A仍拥有两个 message declaration；本任务只能增量增加 `StructuredMode`，不得重写或删除旧声明。
- WO-009后续可以在同一source增加resolved/runtime能力，但必须保留三个 accepted named types及本compile-time regression。
- 最终 `@prologue/sdk` package export仍归WO-ITEM-03-019；source-level named export不等于public package surface。

## 3. 架构位置与调用链

```text
packages/sdk/src/kernel/identity.ts              [accepted type owner]
  → packages/sdk/src/model/domain/model-input.ts [本WO增量 declaration]
    → ITEM-05 function/domain/product-function.ts [type-only consumer]
    → later ITEM-03 model-call/structured-output   [runtime consumers]
```

本任务没有 application、Port、adapter、state machine、durable fact或副作用。TypeScript emit后不增加 runtime dependency edge。

### Exact two-file allowlist

1. `packages/sdk/src/model/domain/model-input.ts` (`modify`)
2. `packages/sdk/test/item-03/model-input-declaration.test.ts` (`modify`)

永久 deny：其他 ITEM-03/05 source/test/fixture/docs、public/testing entrypoint、package/config/lock/API Report、ITEM-04/06、Rust/Tauri/Host、generated output。Target若已被其他未accepted任务修改，先做owner review；不得覆盖、拆分成第二source或用module augmentation补缝。

## 4. 技术逻辑

在现有 `ExactRef` type-only import和两个accepted message exports之外，精确增加：

```ts
export type StructuredMode =
  | { readonly kind: "none" }
  | {
      readonly kind: "native_required";
      readonly outputContract: ExactRef<"contract">;
    }
  | {
      readonly kind: "validated_json";
      readonly outputContract: ExactRef<"contract">;
    };
```

实现限制：

- 不增加第二import；不得有value import/export、runtime validator、type assertion、namespace/module augmentation、index signature、`Record<string, unknown>`或catch-all variant。
- `native_required`与`validated_json`不得合并成open string discriminant，也不得把`outputContract`改成optional、string、generic ref或caller digest。
- `none`不得携带`outputContract`；所有variant拒绝object-literal extra field。
- Test只type-import三个production exports，以positive assignments与定位准确的`@ts-expect-error`证明关系；不复制生产union作为oracle，不加Vitest/runtime helper/I/O/snapshot。

## 5. Contract

### CTR-ITEM-03-004

**Surface：** source-level named `export type StructuredMode`，唯一source为`packages/sdk/src/model/domain/model-input.ts`。

**输入 / 输出：** compile-time consumer选择closed三variant；两种structured variant绑定exact output Contract revision。没有runtime input/output、validation receipt、typed result或Provider request。

**稳定错误：** 本任务没有runtime error。非法kind、缺失/多余`outputContract`、错误ref kind与extra field由strict type test编译失败；runtime `MODEL_INPUT_INVALID` / `OUTPUT_VALIDATION_FAILED`仍归后置owner。

**Mock / 消费方：** compile-time test是唯一当前Mock；ITEM-05 WO-006为直接type-only consumer，ITEM-03 WO-010/011为后置runtime consumer。Test不声称native capability、schema validation、dispatch或Host安全。

**版本：** `StructuredMode` declaration schema `1`。增加variant、改变字段、放宽ref kind或改变package export是compatibility review；删除/重解释既有variant是breaking review。

## 6. 行为与边界

### BEH-ITEM-03-029

- Happy：三个合法variant可assign；readonly Product Function字段可保留type-only assignability。
- Negative：unknown kind、none携带outputContract、structured variant缺outputContract、非Contract ref、extra field均被strict type gate拒绝。
- Idempotency/concurrency：纯声明无state；并行编译与重跑结果一致。
- Crash/restart/cancel/timeout：无runtime工作、timer或durable fact，不适用且副作用为0。
- Security：source/test不读取Contract body、prompt、output、secret、path、network、Store或Host；声明存在不表示output已校验或可dispatch。

## 7. 验收

### 7.1 Type cases

现有 `TYPE-01～06` 必须原样继续通过，并追加：

| Case | Proves |
|---|---|
| `SMODE-TYPE-01` | `none`、`native_required`、`validated_json`三variant可assign |
| `SMODE-TYPE-02` | 两种structured variant只接受kind=`contract`的exact ref |
| `SMODE-TYPE-03` | `none`拒绝`outputContract` |
| `SMODE-TYPE-04` | 两种structured variant都要求`outputContract` |
| `SMODE-TYPE-05` | unknown kind与extra field被拒绝 |
| `SMODE-TYPE-06` | readonly Product Function-shaped field可经type-only import消费，无runtime import |

### 7.2 Direct commands

全部`cwd=/Users/yijunwang/code/prologue`、timeout `180s`、expected exit `0`。

Strict direct TypeScript：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--pretty","false","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--skipLibCheck","false","--types","node","packages/sdk/src/kernel/identity.ts","packages/sdk/src/model/domain/model-input.ts","packages/sdk/test/item-03/model-input-declaration.test.ts"]
```

Unique declaration/runtime-zero gate：

```json
["node","--input-type=module","--eval","import{readdirSync,readFileSync}from'node:fs';import{join}from'node:path';const root='packages/sdk/src',target='packages/sdk/src/model/domain/model-input.ts',walk=p=>readdirSync(p,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(p,e.name)):e.name.endsWith('.ts')?[join(p,e.name)]:[]),names=['ModelMessageInputPartV1','ModelMessageInputV1','StructuredMode'],hits=names.map(n=>walk(root).filter(p=>new RegExp('export\\\\s+(?:type|interface)\\\\s+'+n+'\\\\b').test(readFileSync(p,'utf8'))));if(hits.some(x=>x.length!==1||x[0]!==target))throw new Error('OWNER:'+JSON.stringify(hits));const s=readFileSync(target,'utf8');if(!s.includes('import type { ExactRef }')||!names.every(n=>s.includes('export type '+n))||/export\\\\s+(?:const|function|class|enum)|\\\\b(?:fetch|readFile|writeFile|process\\.env)\\\\b/.test(s))throw new Error('SURFACE')"]
```

Scoped whitespace：

```json
["git","diff","--check","--","packages/sdk/src/model/domain/model-input.ts","packages/sdk/test/item-03/model-input-declaration.test.ts"]
```

### 7.3 Definition of Done

1. 两个allowlist文件是全部产品diff；其他source/test/fixture/package/API Report零修改。
2. `StructuredMode` exact declaration与第4节一致；旧message declarations和`TYPE-01～06`保持通过。
3. `SMODE-TYPE-01～06`均由strict tsc证明，所有negative expectations被真实消费。
4. 三条direct命令exit 0；三个named type各只有一个source owner且source runtime-zero。
5. 本WO已为`done / accepted`；ITEM-05 WO-006 source gate已关闭，且WO-005顺序门也已accepted。

## 8. 失败与恢复

- Existing declaration/source/test与本页不一致、`ExactRef` export漂移或出现第二owner：停止并报告exact symbol/path；不覆盖、不建shim。
- Strict test只有靠runtime helper、`any|unknown|Record`、module augmentation或修改ITEM-05 source才能通过：说明scope已扩大，保持产品diff为0并回到Contract review。
- 本任务没有partial runtime state；失败只涉及两个allowlist文件，不能回滚WO-009-A accepted declarations。

## 9. 开工顺序

执行顺序：

1. 复核WO-009-A仍`done / accepted`，target只有其accepted内容且无并行owner修改。
2. 先追加compile-time cases，再增量加入exact union；不得修改旧declaration语义。
3. 运行strict TypeScript、unique owner/runtime-zero与scoped whitespace三门。
4. 对照actual diff确认只有两个allowlist文件，更新本WO为`done`并提交review。
5. acceptance后只同步ITEM-05 WO-006 execution source gate；本status correction不实现WO-006。
