# WO-ITEM-05-001-A Shared Contract schema type owner correction

> 这是 accepted WO-ITEM-05-001 的 architecture source-owner correction。它只把跨领域共享的 schema type declaration cluster 迁到 kernel，同时保留原 Function Domain source 的 type-only compatibility export；不改变 dialect、compiler、canonical bytes、fingerprint、fixture或public package surface。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-001-A` |
| Design anchor / revision | `shared-contract-schema-kernel-owner-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0 architecture correction` / `M2→M8` |
| 唯一前置 | `WO-ITEM-05-001` 已 `done/accepted` |
| 下游 handoff | `WO-ITEM-03-001-B` 只在本任务 `done/accepted` 后把 Model Domain consumer改为kernel direct import；它不是本任务execution blocker |
| Contract / Behavior | `CTR-ITEM-05-001`；`BEH-ITEM-05-002/007` |

## 1. 功能与目标

Current `packages/sdk/src/function/domain/contract.ts` 同时声明并实现 Contract dialect。ITEM-03 `canonical-model.ts` 为复用 `CompiledJsonSchemaV1`，被迫从一个Domain直接导入另一个Domain，触发ITEM-01 architecture gate。

本任务建立一个唯一、type-only、无运行时值的kernel declaration owner：

```text
packages/sdk/src/kernel/contract-schema.ts
```

迁移后：

- ITEM-05仍是dialect和这些types的唯一语义owner；
- kernel文件是五个共享types的唯一declaration source；
- `function/domain/contract.ts` import这些types供compiler内部使用，并用`export type { ... }`保留原source-level compatibility；
- compatibility export不是声明、alias或第二owner，scanner允许Domain依赖kernel；
- ITEM-03后继必须direct-import kernel，不能继续经Function Domain绕行。

## 2. 必要背景与系统边界

共享cluster不是只有顶层`CompiledJsonSchemaV1`。它递归依赖`JsonSchema`，后者依赖`CanonicalJson`和`JsonSchemaTypeName`，同时compiled shape依赖`ContractSchemaMetrics`。只迁一个顶层名字会让kernel反向依赖Function Domain或迫使实现复制shape，二者均禁止。

本任务不移动：

- `ContractSemanticValidatorDescriptor`、`ContractLimitsV1`、`ContractDefinition`；
- `CompiledContractDefinitionV1`、errors、compiler/canonicalizer/fingerprint functions；
- dialect runtime validator、fixtures、Admin、package facade或API Report。

Current repository没有从package entrypoint公开这些未实现source modules；原source compatibility仍保留，因此本correction不改变public SemVer。若执行时发现第二个真实declaration owner或新增package consumer依赖不同shape，停止并回到Contract review，不能加alias或overload。

## 3. 架构位置与调用链

```text
ITEM-05 Contract dialect semantic owner
→ kernel/contract-schema.ts [唯一shared type declarations；zero runtime]
→ function/domain/contract.ts [same Item compiler；kernel type import]
→ export type compatibility from function/domain/contract.ts
→ current same-domain Function consumers

kernel/contract-schema.ts
→ WO-ITEM-03-001-B
→ model/domain/canonical-model.ts [future direct type consumer]
```

依赖方向固定为`Domain → kernel`。kernel文件不得import Function、Model、Host、Port、Node或任何runtime helper；Function Domain也不得通过barrel、conditional import或generated declaration重建第二owner。

## 4. 技术逻辑

### 4.1 唯一 declaration cluster

`packages/sdk/src/kernel/contract-schema.ts`只声明并export下列五个名字，shape逐字段保持accepted WO-001 current bytes：

1. `CanonicalJson`
2. `JsonSchemaTypeName`
3. `JsonSchema`
4. `ContractSchemaMetrics`
5. `CompiledJsonSchemaV1`

文件不得出现runtime `const/function/class/enum`、side effect、import或re-export。`JsonSchema`的recursive refs、keyword闭集、readonly/optional字段，metrics字段和digest template literal必须保持；不得放宽为`unknown`、`Record<string, unknown>`或generic schema parameter。

### 4.2 Function compiler消费与compatibility

`packages/sdk/src/function/domain/contract.ts`必须：

```ts
import type {
  CanonicalJson,
  CompiledJsonSchemaV1,
  ContractSchemaMetrics,
  JsonSchema,
  JsonSchemaTypeName,
} from "../../kernel/contract-schema.js";
import { sha256Digest } from "../../kernel/sha256.js";

export type {
  CanonicalJson,
  CompiledJsonSchemaV1,
  ContractSchemaMetrics,
  JsonSchema,
  JsonSchemaTypeName,
} from "../../kernel/contract-schema.js";
```

原五个`export type/interface` declaration从该文件删除。`export type { ... }`是无runtime、无新shape的compatibility projection，不能改成local alias、`export *`、value export或duplicate interface。compiler内所有类型标注仍引用同一imported declarations；runtime code、error order、canonical bytes与digest不改。

### 4.3 Test owner oracle

`contract-schema.test.ts`保留现有6个top-level tests、valid/hostile fixture和independent digest oracle，并只更新最后一个source-boundary test：

- TypeScript AST或等价closed source inspection证明五个declarations各自在全`packages/sdk/src`恰好一次，唯一path为kernel source；
- Function source存在exact type import和explicit `export type` compatibility projection，但不存在五个local declaration或alias；
- kernel source只有types，zero runtime/import；
- Function source仍只有唯一runtime SHA boundary；新增type import不得被误判为第二runtime dependency；
- compiler behavior tests继续证明所有returned shapes与fingerprints不变。

不得让test根据candidate生成expected schema shape或digest，也不得删除现有“single browser-safe SHA boundary”的安全意图。

## 5. Contract

### CTR-ITEM-05-001

- **Surface：** internal shared source新增`kernel/contract-schema.ts`；`function/domain/contract.ts`继续type-export原五个名字并保留全部compiler value exports。无package entrypoint/API Report变化。
- **输入 / 输出：** TypeScript consumers获得与accepted WO-001逐字段相同的五个readonly types；compiler对同一unknown input返回相同detached compiled value、canonical JSON、metrics与fingerprints。
- **稳定错误：** Product runtime error集合和优先级完全不变。owner drift由compile/static gate失败；architecture target不得出现`ARCHITECTURE_LAYER_VIOLATION`。
- **Mock / 消费方：** current Function compiler/tests与same-domain consumers经compatibility projection继续工作；`WO-ITEM-03-001-B`是kernel direct consumer。Mock不得声明第二schema type或第二canonicalizer。
- **版本：** dialect仍`prologue-json-schema-2020-12@1`，compiled schema仍`1`；correction revision `1`。type source relocation不改变runtime/public SemVer，删除compatibility projection或改变任一shape须breaking review。

## 6. 行为与边界

唯一write allowlist：

```text
packages/sdk/src/kernel/contract-schema.ts
packages/sdk/src/function/domain/contract.ts
packages/sdk/test/item-05/contract-schema.test.ts
```

行为矩阵：

- **Happy：** original source import与kernel direct import得到同一TypeScript identity；6/6 compiler tests全绿。
- **Negative：** 任一duplicate declaration、local alias、`export *`、kernel runtime/import、shape drift或Function→Model/Host dependency由owner/static/architecture gate拒绝。
- **Boundary：** recursive schema、optional fields、metrics和digest templates逐字段保留；不把schema降成open record。
- **Concurrency/idempotency：** type relocation没有runtime state；compiler并发与repeat determinism沿用BEH-007。
- **Crash/recovery：** 无migration、durable write或partial runtime state；失败只保留编译/测试失败，修正同一三文件后重跑。
- **Security/redaction：** 不读取schema实例正文、路径、环境或Host；现有compiler redaction和bounded-work完全不变。

永久禁止修改fixture、schema-validation/Admin/attachment/Product Function source、ITEM-03、package/API、scanner、Rust、其他Item或roadmap状态；执行者不修改本WO状态。

## 7. 验收

全部命令固定`cwd=/Users/yijunwang/code/prologue`、expected exit `0`。

### 7.1 Focused behavior

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/contract-schema.test.ts"]
```

### 7.2 Strict TypeScript

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/kernel/contract-schema.ts","packages/sdk/src/function/domain/contract.ts","packages/sdk/test/item-05/contract-schema.test.ts"]
```

### 7.3 Scoped architecture

```json
["node","--input-type=module","--eval","import{checkArchitecture}from'./scripts/check-architecture.mjs';const r=await checkArchitecture({mode:'production'});const q=new Set(['packages/sdk/src/kernel/contract-schema.ts','packages/sdk/src/function/domain/contract.ts']);const bad=r.findings.filter(x=>q.has(x.relativeRef));if(bad.length)throw new Error(JSON.stringify(bad));"]
```

该门只裁决本exact3；全仓aggregate architecture仍由ITEM-01在所有owner corrections accepted后运行，不能把ITEM-03-001-B偷偷变成本任务前置。

### 7.4 Scoped whitespace

```json
["git","diff","--check","--","packages/sdk/src/kernel/contract-schema.ts","packages/sdk/src/function/domain/contract.ts","packages/sdk/test/item-05/contract-schema.test.ts"]
```

Definition of Done：actual product diff恰好三文件；五个types只有kernel declarations；Function compatibility type exports和compiler行为保持；focused 6/6、strict、scoped architecture、diff全绿；无fixture、runtime/API或其他Item变化。

## 8. 失败与恢复

若移动后compiler inference、canonical behavior或original-source type compatibility漂移，停止并报告首个type/test failure；不得用duplicate declaration、alias、barrel、`any/unknown` widening或scanner ignore修补。若kernel owner本身不足以表达acceptedshape，回到CTR-ITEM-05-001 review，不修改ITEM-03 consumer。恢复只在exact三文件内完成后重跑四门。

## 9. 开工顺序

1. 确认WO-001 accepted、五个current declarations与6个focused titles。
2. 创建zero-runtime kernel owner并逐字迁移完整cluster。
3. Function Domain改为type import + explicit compatibility type export，删除local declarations。
4. 更新唯一owner/source-boundary test，不改behavior fixtures/oracles。
5. 依次运行focused、strict、scoped architecture、diff。
6. 独立Sol复审后由主线程标`done/accepted`，再解锁ITEM-03-001-B。

Final acceptance：`ACCEPT`；Blocker/P1/P2=`0/0/0`。Exact3 focused `6/6`、strict、scoped architecture、whitespace均绿；五个schema types仅由kernel声明，Function只type-import/type-re-export，runtime compiler bytes不变。
