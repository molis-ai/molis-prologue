# WO-ITEM-05-002-A Canonical JSON UTF-8 bytes kernel owner

> 这是 accepted WO-ITEM-05-001/001-A/002 的 source-owner correction，也是 ITEM-10 `BLOCK-10-002-01` 的唯一前置切片。它把 ITEM-05 已冻结的 Canonical JSON 语义收敛为一个 kernel-safe callable seam；不新增产品能力，不把 Function Domain 暴露给 kernel，也不把 JCS、validator 或 encoder 复制到消费者。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-002-A` |
| Design anchor / version | `canonical-json-utf8-kernel-owner-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0 architecture correction` / `M2→M3` |
| 直接前置 | `WO-ITEM-05-001`、`WO-ITEM-05-001-A`、`WO-ITEM-05-002` 均 `done/accepted` |
| Contract / Behavior | `CTR-ITEM-05-013` / `BEH-ITEM-05-015` |
| 迁移分类 | `借鉴`；vendor copy=`0`；`VENDOR.md` 零修改 |

## 1. 功能与目标

当前 `kernel/contract-schema.ts` 只声明 `CanonicalJson` type；`function/domain/contract.ts` 私有 `canonicalJson`，`function/domain/schema-validation.ts` 私有 `canonicalJsonByteCount`。这些实现不能被 `kernel/effect-identity.ts` 合法调用，后继若复制排序/escaping 就会产生第二 canonicalizer。

本任务交付一个同步、无 I/O、descriptor-safe、bounded 的唯一 owner：

```text
packages/sdk/src/kernel/canonical-json.ts
```

它把 closed `unknown` graph 校验、detached copy、Prologue Canonical JSON v1 编码合成一次调用，成功返回 frozen CanonicalJson value 与 fresh canonical UTF-8 bytes；invalid data、descriptor trap 或 limit failure 只返回一个 frozen safe issue，不 throw。ITEM-05 两个既有私有消费者改用同一 owner，未来 ITEM-10 与 WO-007 只 direct-import 这个 kernel path。

明确不做：JSON text parser/duplicate-key检测、schema assertion、CVF/value fingerprint、SHA、Effect identity、package/public export、API Report、Host/Port/Store、async/cancel、Unicode normalization或完整 RFC 8785 conformance claim。`schema-validation.ts` 的 private `canonicalValueFrame` 继续唯一拥有 `prologue-json-value-frame-v1` 的 const/enum/unique/value-fingerprint bytes；它不是 JSON text encoder，不迁入 kernel。

## 2. 必要背景与系统边界

- 产品需求已由 `F-01`、`A-12`、`SEC-05` 覆盖；Architecture §4 允许跨领域经 kernel 稳定事实连接，§9 已要求 canonical input hash。无需新增 requirement 或修改 architecture。
- ITEM-05 继续是 CanonicalJson subset/bytes 的语义 owner；`kernel/canonical-json.ts` 是唯一 runtime implementation owner，`kernel/contract-schema.ts` 仍是唯一 type declaration owner。
- 对 accepted values，v1 bytes 与 RFC 8785 §§3.2.2–3.2.4 的 primitive serialization、raw UTF-16 code-unit property ordering、array-order preservation 与 UTF-8 generation一致；但 Prologue 额外拒绝 `-0`、绝对值大于 `Number.MAX_SAFE_INTEGER` 的有限 number和非 closed JS graph，因此只能称 **JCS-compatible accepted subset**，不得声称支持全部 RFC 8785/I-JSON number space。
- number exact为 finite、非 `-0`、`Math.abs(value) <= Number.MAX_SAFE_INTEGER`；小数仍允许，`integer` 是上层 schema assertion。string/key必须无 unpaired surrogate，不做 NFC/NFD normalization。NUL/control是合法 Unicode data并按 ECMAScript JSON escaping编码。
- Adeptify 的 `ai/model-runtime/canonical-json.ts` 与 Cognia canonicalizer可借鉴 plain graph、descriptor、surrogate、UTF-16排序行为；但它们返回整树 string并用 async WebCrypto，缺少本 Contract bounds/fresh bytes。capability fingerprint 还用 `localeCompare`/过滤 `undefined`，decision-gate hash读取 `record[key]`。因此不复制源码、fixture或完整 RFC vectors，vendor登记为 N/A。

## 3. 架构位置与调用链

```text
Function Contract compiler / instance validator
  → kernel/canonical-json.ts [ITEM-05唯一runtime owner]
    → detached CanonicalJson + canonical UTF-8 bytes/count
      ├→ ITEM-05 fingerprint / receipt consumers
      ├→ ITEM-10 kernel/effect-identity.ts
      └→ ITEM-05 WO-007 prepared input
```

依赖只允许`Function Domain → kernel`与`kernel/effect-identity.ts → kernel/canonical-json.ts`；kernel canonical owner只type-import同层`contract-schema.ts`，不import Function Domain、Host、Port或Node API。直接消费者负责各自preimage、hash、error projection和durability，本seam不反向拥有这些行为。

### 3.1 Exact internal surface

`packages/sdk/src/kernel/canonical-json.ts` 只 value-export `encodeCanonicalJsonValueV1`，并 export 下列 types：

```ts
import type { CanonicalJson } from "./contract-schema.js";

export interface CanonicalJsonEncodingLimitsV1 {
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxObjectProperties: number;
  readonly maxArrayItems: number;
  readonly maxStringUtf8Bytes: number;
  readonly maxCanonicalBytes: number;
}

export type CanonicalJsonEncodingIssueCodeV1 =
  | "CANONICAL_JSON_CALL_INVALID"
  | "CANONICAL_JSON_LIMIT_INVALID"
  | "CANONICAL_JSON_SHAPE_INVALID"
  | "CANONICAL_JSON_NUMBER_UNSAFE"
  | "CANONICAL_JSON_UNICODE_INVALID"
  | "CANONICAL_JSON_DEPTH_EXCEEDED"
  | "CANONICAL_JSON_NODES_EXCEEDED"
  | "CANONICAL_JSON_OBJECT_PROPERTIES_EXCEEDED"
  | "CANONICAL_JSON_ARRAY_ITEMS_EXCEEDED"
  | "CANONICAL_JSON_STRING_BYTES_EXCEEDED"
  | "CANONICAL_JSON_BYTES_EXCEEDED";

export type CanonicalJsonEncodingResultV1 =
  | Readonly<{
      status: "valid";
      value: CanonicalJson;
      bytes: Readonly<Uint8Array>;
      canonicalJsonUtf8Bytes: number;
    }>
  | Readonly<{
      status: "invalid";
      issue: Readonly<{
        code: CanonicalJsonEncodingIssueCodeV1;
        path: string;
      }>;
    }>;

export function encodeCanonicalJsonValueV1(
  input: unknown,
): CanonicalJsonEncodingResultV1;
```

Call wrapper own enumerable data keys exact为 `schemaVersion,value,limits`，`schemaVersion=1`。Limits own keys exact为上列六项；均为positive safe integer，hard maxima依次为 depth `256`、nodes `1000000`、object properties `100000`、array items `100000`、decoded string/key UTF-8 bytes `8388608`、canonical bytes `16777216`。

Consumer profile也冻结：raw `const`/`enum`、object-mode validator与WO-007 prepared input逐项传accepted Contract `maxDepth/maxNodes/maxObjectProperties/maxArrayItems/maxStringUtf8Bytes/maxValueBytes`；compiled schema先按既有顺序判`maxSchemaDepth → maxSchemaNodes → maxSchemaProperties`，再以depth `256`、其他graph hard caps、canonical bytes=`maxSchemaBytes`编码，bytes excess仍映射到schema root；limits/definition这种已编译内部graph使用全部hard caps。`256`只容纳schema node之间的map/array包装层，不放宽value consumer的hard depth `64`。ITEM-10 exact profile为depth `64`、nodes `100000`、object properties `100000`、array items `100000`、string UTF-8 bytes `8388608`、canonical bytes `1048576`；nodes/bytes仍是更窄effective caps。

Issue path是输入wrapper-relative RFC 6901 pointer，value root=`/value`；UTF-8最多256 bytes，超长、invalid-Unicode key或无法安全取得key时回退最近安全ancestor。Invalid union物理上没有 `value/bytes/canonicalJsonUtf8Bytes`。所有可表示的 data/descriptor/trap failure均不throw、不携带value、descriptor、trap text、stack或cause；OOM/process termination不是可伪造的data error。

## 4. 技术逻辑

全调用优先级固定为：

1. outer ordinary plain closed own-data wrapper；
2. `schemaVersion`；
3. limits closed shape，再按 `maxDepth → maxNodes → maxObjectProperties → maxArrayItems → maxStringUtf8Bytes → maxCanonicalBytes` 校验；此前 `value` getter读取0；
4. value graph structural copy：root depth/node=`1`，先depth、nodes；scalar再查domain/Unicode/string bound；container再查brand/prototype与active cycle，array用own `length` descriptor先判items bound、object在`Reflect.ownKeys`后先判properties bound，随后按array index或sorted raw object key做key Unicode/string bound与全部data descriptors，最后才递归descriptor value；
5. detached graph canonical byte-count；
6. 一次exact-size allocation与direct write；
7. freeze detached value/result并返回。

Graph闭集：`null|boolean|string|number|dense Array.prototype array|Object.prototype ordinary object`。ordinary object的全部own property必须是enumerable string-keyed data descriptor；array除intrinsic own `length`外，全部own key必须是`0..length-1`的enumerable data descriptor。descriptor的writable/configurable flags不影响接受冻结输入。拒绝 `undefined/bigint/symbol/function`、nonfinite/`-0`/unsafe magnitude、class/Date/Map/Set/typed array、null-prototype、own symbol、custom prototype及其inherited application field、hidden non-enumerable/accessor、explicit undefined、array hole/extra key、active cycle与unpaired surrogate；标准`Object.prototype`成员从不进入data或bytes。shared但acyclic child按每次出现分别计node并detached copy，不保留caller alias；`__proto__`用own data property创建。

实现只能经 `Reflect.ownKeys` / `Object.getOwnPropertyDescriptor` 捕获descriptor value，不能用 `record[key]`、`Object.entries`、array `.map`读取caller graph；getter invocation exact `0`。throwing/revoked Proxy返回当前safe container的 `CANONICAL_JSON_SHAPE_INVALID`。ECMAScript没有browser-safe transparent Proxy identity detector：若Proxy的全部traps可观察上严格模拟accepted plain graph，可被接受；不得声称识别Proxy identity或保证trap invocation为0。

Object key按raw decoded JS string用 `a < b ? -1 : a > b ? 1 : 0`升序，禁止locale/UTF-8/insertion order；array保序。literal exact为 `null/true/false`。number只对单scalar调用ECMAScript `JSON.stringify`取得lexical。string/key逐code unit计数并直接写escape/UTF-8 run：U+0008/09/0A/0C/0D为 `\b/\t/\n/\f/\r`，其余U+0000..001F为lowercase `\u00xx`，quote/backslash分别escape，其他well-formed Unicode原样UTF-8；无whitespace/BOM/newline。

不得先构造完整canonical string、递归 `join`、每层concatenate或growable unbounded byte array。graph pass只创建bounded detached graph；count pass按token累加并在超过`maxCanonicalBytes`前停止；write pass只分配一次exact output并写入。Success bytes必须 `byteOffset=0`、backing `ArrayBuffer` fresh、每次调用buffer不同。non-empty typed array无法可靠freeze，因此只承诺caller-owned copy：修改returned bytes不改变returned frozen value、其他调用、cache（不存在）或未来输出。

## 5. Contract

### CTR-ITEM-05-013

- **Surface：** internal `packages/sdk/src/kernel/canonical-json.ts#encodeCanonicalJsonValueV1(input: unknown)`与本页§3 exact types；不加入package/barrel/API Report。
- **输入 / 输出：** exact own-data schema-v1 wrapper、六项positive safe-integer limits与closed CanonicalJson subset，输出valid detached deep-frozen value + fresh caller-owned canonical UTF-8 bytes/count，或invalid frozen single safe issue；同步、无I/O。
- **稳定错误：** 本页11个`CANONICAL_JSON_*` issue codes、wrapper-relative bounded RFC 6901 path、§4优先级；all representable invalid/trap nonthrowing且无partial output，consumer只映射到既有domain errors。
- **Mock / 消费方：** literal independent oracle、Function Contract compiler、instance validator、ITEM-10 Effect identity与WO-007 prepared input；Runtime/Mock调用同一source，不复制validator/encoder。
- **版本：** wrapper schema/encoding均`1`；accepted subset、UTF-16 order、escaping/number lexical、limits/counting、issue precedence、fresh-copy或consumer ownership改变均需breaking review。

### Existing consumer convergence

- `function/domain/contract.ts` 删除private `canonicalJson`、`copyCanonicalValue`/`assertValueGraphWithinLimits`中的重复 CanonicalJson graph/byte truth。const/enum、schema、limits、definition均调用kernel owner；kernel `/value` path先strip再prefix原调用site。raw const/enum的shape/number/Unicode→既有`SCHEMA_KEYWORD_INVALID`、bound→`SCHEMA_LIMIT_EXCEEDED`；compiled schema configured semantic metrics仍先于canonical-byte bound；trusted wrapper或已编译graph的call/limit/shape invalid是regression并safe映射`CONTRACT_SHAPE_INVALID`。fingerprint直接消费returned bytes，返回text只由这些bytes做fatal UTF-8 decode；不新增public issue code，existing canonical text/digest bytes不得变化。
- `function/domain/schema-validation.ts` 删除private `copyGraph`与`canonicalJsonByteCount`并消费同一result。bytes parser仍拥有strict UTF-8/JSON/duplicate-key lexical facts与encounter-time early bounds；parsed graph最终也经kernel owner。strip kernel `/value`后，number→`VALUE_NUMBER_UNSAFE`，Unicode/shape/call/limit→`VALUE_SHAPE_INVALID`，六类bound逐项映射既有 `VALUE_DEPTH/NODES/OBJECT_PROPERTIES/ARRAY_ITEMS/STRING_BYTES/BYTES_EXCEEDED`；receipt/CVF/fingerprint bytes保持。private `canonicalValueFrame`保留且不得被其他Item消费。
- Future `kernel/effect-identity.ts` direct-import `./canonical-json.js`，不得import Function Domain；future WO-007 direct-import kernel seam生成prepared input bytes。所有其他消费者通过自己的accepted application seam，不复制encoder。
- 不修改 `packages/sdk/package.json`、barrel、public/testing entrypoint或API Report；这是internal source export，不是consumer deep-import许可。

## 6. 行为与边界

唯一implementation write allowlist恰好七文件：

```text
packages/sdk/src/kernel/canonical-json.ts                         # create
packages/sdk/src/function/domain/contract.ts                     # converge
packages/sdk/src/function/domain/schema-validation.ts            # converge
packages/sdk/test/fixtures/item-05/canonical-json-v1.json         # create
packages/sdk/test/item-05/canonical-json.test.ts                  # create
packages/sdk/test/item-05/contract-schema.test.ts                 # owner regression update
packages/sdk/test/item-05/schema-validation.test.ts               # owner regression update
```

`FX-ITEM-05-016` 必须是literal、closed、project-owned fixture：root exact `schemaVersion,fixtureId,encodingVersion,cases`；每case exact `caseId,value,limits,expected`，valid expected携带literal lowercase `canonicalUtf8Hex/canonicalJsonUtf8Bytes`，invalid携带literal `code/path`。至少覆盖 RFC property-order exemplar、escaping/astral/no-normalization、safe number lexical、nested array/object、六类bounds，以及JSON text仍可literal表达的`-0`、unsafe magnitude与escaped unpaired surrogate。Proxy/accessor/symbol/bigint/function/nonfinite/null-prototype/custom-prototype/sparse/cycle等无法由closed JSON fixture可靠构造的值由test-local真实对象补充。固定case数不是质量指标，不得以数量自证。

Test在candidate import前以独立、test-local scalar/string escape、UTF-16 comparator与byte writer验证fixture literal；runner必须只以`{schemaVersion:1,value:case.value,limits:case.limits}`构造candidate exact wrapper，禁止把`case`或`case.value`直接传入，也不得import candidate helper/constant、用candidate output生成expected或按caseId返回结果。Source/owner test还须证明direct value稳定`CANONICAL_JSON_CALL_INVALID`、getter reads=0、revoked/throwing Proxy不throw、transparent Proxy只按observable contract裁决、input/output mutation隔离、fresh buffer、boundary/+1、shared acyclic graph按tree semantics复制而active cycle拒绝；existing compiler/validator public error code/path/precedence与canonical text/fingerprint/receipt逐字节不变，且 `contract.ts`/`schema-validation.ts` 不再存在第二 JSON canonicalizer。

## 7. 验收

全部 `cwd=/Users/yijunwang/code/prologue`、expected exit `0`。

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/canonical-json.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/contract-schema.test.ts","packages/sdk/test/item-05/schema-validation.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/kernel/contract-schema.ts","packages/sdk/src/kernel/canonical-json.ts","packages/sdk/src/function/domain/contract.ts","packages/sdk/src/function/domain/schema-validation.ts","packages/sdk/test/item-05/canonical-json.test.ts","packages/sdk/test/item-05/contract-schema.test.ts","packages/sdk/test/item-05/schema-validation.test.ts"]
```

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';import{checkArchitecture}from'./scripts/check-architecture.mjs';const k=readFileSync('packages/sdk/src/kernel/canonical-json.ts','utf8'),c=readFileSync('packages/sdk/src/function/domain/contract.ts','utf8'),v=readFileSync('packages/sdk/src/function/domain/schema-validation.ts','utf8');for(const x of['node:','localeCompare','crypto.subtle','fetch(','readFile','writeFile','process.env','Date.now','Math.random','eval(','new Function'])if(k.includes(x))throw new Error('KERNEL_FORBIDDEN:'+x);if(/function canonicalJson\s*\(/.test(c)||/function copyCanonicalValue\s*\(/.test(c)||/function assertValueGraphWithinLimits\s*\(/.test(c)||/function copyGraph\s*\(/.test(v)||/canonicalJsonByteCount\s*\(/.test(v))throw new Error('SECOND_CANONICALIZER');if(!/canonicalValueFrame\s*\(/.test(v))throw new Error('CVF_OWNER_LOST');const r=await checkArchitecture({mode:'production'}),q=new Set(['packages/sdk/src/kernel/canonical-json.ts','packages/sdk/src/function/domain/contract.ts','packages/sdk/src/function/domain/schema-validation.ts']),bad=r.findings.filter(x=>q.has(x.relativeRef));if(bad.length)throw new Error(JSON.stringify(bad));"]
```

```json
["git","diff","--check","--","packages/sdk/src/kernel/canonical-json.ts","packages/sdk/src/function/domain/contract.ts","packages/sdk/src/function/domain/schema-validation.ts","packages/sdk/test/fixtures/item-05/canonical-json-v1.json","packages/sdk/test/item-05/canonical-json.test.ts","packages/sdk/test/item-05/contract-schema.test.ts","packages/sdk/test/item-05/schema-validation.test.ts"]
```

DoD已完成并accepted：actual implementation diff恰好七文件；fixture/literal independent oracle与hostile objects闭合；new focused `9/9`、两个accepted consumer regressions `15/15`、strict、owner/architecture、diff全绿；canonical outputs/fingerprints/receipts byte-identical；package/API/other Item/VENDOR零修改。Fresh Grok scoped review Blocker/P1/P2=`0/0/0`；ITEM-10 `BLOCK-10-002-01`据此关闭。

## 8. 失败与恢复

本模块无I/O、durable state、Clock、callback或rollback；return前crash无事实，同input重跑byte-identical。任一invalid无partial bytes/value。若 existing compiler/validator output改变、需要扩大subset/public API、无法用accepted limits映射原error、或必须修改allowlist外source，立即停止并回CTR-ITEM-05-013 review；不得加compat canonicalizer、consumer-specific sort或package export。

## 9. 开工顺序

1. 核对三份accepted前置、exact七文件scope、CTR-ITEM-05-013与BEH-ITEM-05-015仍一致。
2. 先写literal fixture与candidate-import前独立oracle，使缺少kernel owner的focused test红灯。
3. 实现kernel owner，再串行收敛`contract.ts`与`schema-validation.ts`，不留下第二canonicalizer。
4. 运行focused→consumer regression→strict→owner/architecture→diff，并逐条核对DoD。
5. fresh reviewer只读本WO、scoped diff与结果；主Session accepted后才更新共享状态和关闭ITEM-10 blocker。
