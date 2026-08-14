# WO-ITEM-05-006-C Atomic shared Model-input owner migration

> 这是shared Model-input declaration的唯一产品实现owner。ITEM-03 WO-009-C只steward语义Contract并把执行原子地delegated到本WO；本WO在一个exact5 diff内创建kernel owner、删除old Model Domain source、更新declaration test并切换两个Function consumers，不留下任何broken intermediate tree。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-006-C` |
| Design anchor / revision | `shared-model-input-atomic-migration-v2` / `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0 architecture correction` / `M2→M8` |
| 已验收前置 | `WO-ITEM-05-005/006` 已 `done/accepted`；`WO-ITEM-03-009-C` 已以docs-only delegation `done/accepted` |
| 唯一 execution blocker | `无`；kernel file、old source、declaration test与两个Function consumers同属本exact5原子实现 |
| Contract / Behavior | `CTR-ITEM-05-012`；`BEH-ITEM-05-002/007` |

## 1. 功能与目标

Current `prompt-builder.ts`从Model Domain导入`ModelMessageInputV1`，`product-function.ts`从同一路径导入`StructuredMode`。即使两者都是type-only，Domain→另一Domain仍违反ITEM-01 architecture rule。若先由ITEM-03删除old source、再由ITEM-05切换consumer，两个WO之间会产生无法typecheck的中间状态，所以必须是一个串行implementation owner和一个原子allowlist。

ITEM-03 correction `WO-ITEM-03-009-C`保持三个public types以及private part declarations的语义owner和exact shapes，但其product allowlist为空；它与本页逐字登记同一个迁移union，并把物理实现owner委托给本WO。目标唯一declaration source是：

```text
packages/sdk/src/kernel/model-input.ts
```

本任务同时创建该kernel source，删除`packages/sdk/src/model/domain/model-input.ts`，把ITEM-03 declaration test和两个Function type consumers直接切到kernel path。Function不增加alias、barrel、compat source、runtime validator或package export；old path不保dummy/re-export shim。

## 2. 必要背景与系统边界

- Accepted WO-ITEM-03-009-A/B拥有`ModelMessageInputPartV1`、`ModelMessageInputV1`、`StructuredMode`语义和compile-time negative cases；本WO必须逐字迁移current完整cluster，不重设shape。
- `WO-ITEM-03-009-C`只记录语义owner、相同exact5 union与串行delegation，不写产品；本WO是该union的唯一implementation owner。
- WO-005只拥有PromptBuilder descriptor/callable/attachment lifecycle；WO-006只拥有Product Function definition/Admin。
- 后置message resolver、resource binding、ModelCall、Provider或structured-output runtime不成为本correction前置。

开工前只需确认03-009-C仍为docs-only `done/accepted`且其union/path/exports与本页逐字一致。若不一致，零写入并回到跨Item Contract review；不能分批执行或创建Function-local替代。

## 3. 架构位置与调用链

```text
ITEM-03 semantic owner
→ ITEM-05 WO-006-C [唯一原子实现owner]
→ kernel/model-input.ts [唯一shared declarations]
  ├→ item-03/model-input-declaration.test.ts
  ├→ function/domain/prompt-builder.ts
  │   → PromptBuilderOutputV1.messages
  └→ function/domain/product-function.ts
      → ProductFunctionDefinition.structuredMode
```

提交内控制顺序固定为：先创建kernel declarations，再切换三个consumers，最后删除old source；但对Git/CI只有一个exact5最终状态，不提交或handoff中间状态。依赖方向固定为`Model/Function Domain → kernel`。ITEM-05不反向依赖Model Application/Ports，也不让kernel依赖任何Domain source。

## 4. 技术逻辑

### 4.1 唯一kernel declaration source

把current `packages/sdk/src/model/domain/model-input.ts`的完整bytes迁入`packages/sdk/src/kernel/model-input.ts`，只将`ExactRef` import相对路径改为`./identity.js`。必须保持以下完整cluster：

- private `ModelMessageTextInputPartV1`、`ModelMessageResourceInputPartV1`、`ModelMessageToolCallInputPartV1`、`ModelMessageToolResultInputPartV1`；
- exported `ModelMessageInputPartV1`、`ModelMessageInputV1`、`StructuredMode`；
- exact role/part vocabularies、tool-result exclusive payload union、readonly properties/arrays与`ExactRef<"result-resource" | "contract">`约束。

Kernel source仅包含type declarations/type import，无value export、runtime emission、validator、I/O、barrel或package export。迁移后删除old `packages/sdk/src/model/domain/model-input.ts`，不保留compat re-export。

### 4.2 Declaration oracle

`packages/sdk/test/item-03/model-input-declaration.test.ts`的唯一production import改为`../../src/kernel/model-input.js`。TYPE-01～06与SMODE-TYPE-01～06的positive/negative/readonly oracles不得删减；增加closed source oracle确认kernel存在完整named exports、old source absent、无第二declaration/re-export。

### 4.3 PromptBuilder consumer

`packages/sdk/src/function/domain/prompt-builder.ts`只将：

```ts
import type { ModelMessageInputV1 } from "../../model/domain/model-input.js";
```

替换为：

```ts
import type { ModelMessageInputV1 } from "../../kernel/model-input.js";
```

其他imports、`PromptBuilderOutputV1.messages`、descriptor compiler、attachment types/runtime code全部不改。

### 4.4 Product Function consumer

`packages/sdk/src/function/domain/product-function.ts`只将`StructuredMode` import source改为`../../kernel/model-input.js`。`ProductFunctionDefinition`、closed parser、structured output equality、issue path、canonical bytes和fingerprints全部不改。

### 4.5 Source and behavior oracle

Acceptance必须证明：

- exact5同时完成kernel create、old source delete、declaration test import与两个Function import切换；
- 全仓production/test不再出现old `model/domain/model-input.js`消费路径；
- exact imports分别只取`ModelMessageInputV1`和`StructuredMode`；
- kernel是唯一declaration source；no compat `export type`、Domain-local alias/declaration、shape copy或runtime import；
- declaration strict positives/negatives全绿，old source path确认absent；
- PromptBuilder 14/14与Function Admin 19/19保持；
- scanner中old Model source与两个Function targets的findings均消失。

## 5. Contract

### CTR-ITEM-05-012

- **Surface：** `ModelMessageInputPartV1`、`ModelMessageInputV1`、`StructuredMode`的named TypeScript shapes不变，唯一declaration path改为`kernel/model-input.ts`；`PromptBuilderOutputV1.messages`与`ProductFunctionDefinition.structuredMode`的resolved shapes不变。无public/package export或old-path compatibility surface。
- **输入 / 输出：** PromptBuilder仍输出readonly `ModelMessageInputV1[]`；Product Function仍接受exact三variant `StructuredMode`并产生相同compiled definition/fingerprint/Admin behavior。
- **稳定错误：** attachment、definition和Admin error codes/retry/recovery/issue paths不变；architecture target由两条`DOMAIN_DEPENDENCY_DIRECTION` finding恢复为0。
- **Mock / 消费方：** ITEM-03 declaration test、existing PromptBuilder lifecycle test、Function Admin fixture/mutants、future prepare/run和ITEM-03 resolver；Mock/type tests消费同一kernel declarations，不建立第二grammar。
- **版本：** message declaration schema和StructuredMode schema均仍`1`；PromptBuilder/Product Function protocols不变；correction revision `2`。改变union/role-part grammar或runtime semantics须由ITEM-03/05联合breaking review。

## 6. 行为与边界

唯一write allowlist（exact5）：

```text
packages/sdk/src/kernel/model-input.ts
packages/sdk/src/model/domain/model-input.ts
packages/sdk/test/item-03/model-input-declaration.test.ts
packages/sdk/src/function/domain/prompt-builder.ts
packages/sdk/src/function/domain/product-function.ts
```

行为矩阵：

- **Happy：** exact cluster从kernel唯一import；existing legal message combinations和三种StructuredMode继续compile，focused合计33/33。
- **Negative/boundary：** illegal role/part/ref、unknown mode、missing/extra outputContract继续由ITEM-03 compile-time test与existing Function compiler拒绝；old path、partial move、duplicate declarations、compat shim和extra export全部fail closed。
- **Idempotency/concurrency：** types没有runtime state；descriptor/definition canonicalization和Admin replay不变。
- **Crash/recovery：** 无durable migration、callback或I/O；failure只表现为compile/test gate失败。
- **Security/redaction：** 不读取message body/resource/secret，不新增cross-domain runtime dependency或raw error。

永久禁止修改exact5以外的ITEM-03/05 source/test、Function application/ports/fixtures、package/API、scanner、roadmap或本WO状态。禁止copy union、local alias owner、compat re-export、barrel、`unknown/any` widening或保留old import fallback。不得将exact5拆给两个Runtime、两个commit或两个可交付中间状态。

## 7. 验收

全部命令固定`cwd=/Users/yijunwang/code/prologue`、expected exit `0`。

### 7.1 Focused behavior

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/prompt-builder.test.ts","packages/sdk/test/item-05/function-admin.test.ts"]
```

Expected current total：`33/33`。

### 7.2 Strict TypeScript

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/kernel/model-input.ts","packages/sdk/test/item-03/model-input-declaration.test.ts","packages/sdk/src/function/domain/prompt-builder.ts","packages/sdk/src/function/domain/product-function.ts","packages/sdk/test/item-05/prompt-builder.test.ts","packages/sdk/test/item-05/function-admin.test.ts"]
```

### 7.3 Scoped architecture

```json
["node","--input-type=module","--eval","import{existsSync,readFileSync}from'node:fs';import{checkArchitecture}from'./scripts/check-architecture.mjs';const k='packages/sdk/src/kernel/model-input.ts',o='packages/sdk/src/model/domain/model-input.ts',p='packages/sdk/src/function/domain/prompt-builder.ts',f='packages/sdk/src/function/domain/product-function.ts',t='packages/sdk/test/item-03/model-input-declaration.test.ts';if(!existsSync(k)||existsSync(o))throw new Error('MODEL_INPUT_OWNER_INVALID');for(const [x,s]of[[p,'../../kernel/model-input.js'],[f,'../../kernel/model-input.js'],[t,'../../src/kernel/model-input.js']])if(!readFileSync(x,'utf8').includes(s))throw new Error('MODEL_INPUT_IMPORT_INVALID:'+x);const r=await checkArchitecture({mode:'production'});const q=new Set([k,o,p,f]);const bad=r.findings.filter(x=>q.has(x.relativeRef));if(bad.length)throw new Error(JSON.stringify(bad));"]
```

### 7.4 Scoped whitespace

```json
["git","diff","--check","--","packages/sdk/src/kernel/model-input.ts","packages/sdk/src/model/domain/model-input.ts","packages/sdk/test/item-03/model-input-declaration.test.ts","packages/sdk/src/function/domain/prompt-builder.ts","packages/sdk/src/function/domain/product-function.ts"]
```

Definition of Done：03-009-C docs-only delegation仍`done/accepted`；actual product diff恰好exact5；kernel是唯一完整declaration owner、old source/path/re-export为0，declaration test与两个Function imports精确；focused 33/33、strict、scoped architecture、diff全绿；no runtime behavior/fixture/API变化。

## 8. 失败与恢复

若03-009-C delegation与本页exact union不匹配，零产品写入并报告exact drift。实现后若declaration negatives、type inference或focused行为改变，停止并确认是否误改union/runtime；不得复制shape、恢复old source为shim或保留fallback import。无durable state需补偿；恢复是将exact5整体回到一个typecheck成功的单owner状态，不对外交付partial move。

## 9. 开工顺序

1. 读取current `WO-ITEM-03-009-C`，确认docs-only `done/accepted`、空product allowlist、相同exact5 union和本WO唯一串行implementation owner。
2. 把old source完整cluster迁入kernel，只改`ExactRef` import path。
3. 切换declaration test与两个Function type imports，然后删除old source；不交付partial tree。
4. 核对old path/re-export/duplicate declaration为0，运行focused、strict、scoped architecture、diff。
5. 独立复审actual exact5 diff后由主线程标`done/accepted`。
