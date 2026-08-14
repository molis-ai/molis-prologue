# WO-ITEM-05-006-B Function Application page dependency correction

> 这是 accepted WO-ITEM-05-004/006 的owner-safe architecture correction。它只删除两个Function Application source对Host `StablePage`的直接type import，并从各自已注入的同域Repository Port `list`返回值派生页面类型；不建立新page owner，不改变任何运行时行为。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-006-B` |
| Design anchor / revision | `function-application-port-page-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0 architecture correction` / `M2→M8` |
| 已验收前置 | `WO-ITEM-05-004`、`WO-ITEM-05-006` 均 `done/accepted` |
| 唯一 execution blocker | `无`；两个current Repository Port与focused tests均已存在 |
| Contract / Behavior | `CTR-ITEM-05-011`；`BEH-ITEM-05-007` |

## 1. 功能与目标

Current `contract-admin.ts`和`function-admin.ts`均已通过同域Repository Port完成全部list I/O，却额外从`../../host/contract.js`直接导入`StablePage`只用于类型标注。ITEM-01 scanner明确禁止Application直接依赖Host，因而两个accepted source各产生一条`APPLICATION_DEPENDENCY_DIRECTION` finding。

本任务删除这两条多余依赖。Application页面类型只从它实际调用的同域Port方法派生：

```ts
type ContractAdminListPage = Awaited<
  ReturnType<ContractRepositoryPortV1["list"]>
>;

type ProductFunctionAdminListPage = Awaited<
  ReturnType<ProductFunctionRepositoryPortV1["list"]>
>;
```

不得声明或export新的`StablePage`、复制`items/nextCursor/snapshotDigest`shape、修改Port返回值或以re-export/alias绕过scanner。

## 2. 必要背景与系统边界

- `ContractRepositoryPortV1.list`已经返回`StablePage<ContractSnapshot<unknown>>`。
- `ProductFunctionRepositoryPortV1.list`已经返回`StablePage<ProductFunctionSnapshot>`。
- 两个Application factory都只应依赖同域Domain与Ports；Host page owner仍在ITEM-02，不迁移、不修改。
- Existing list validator、detached/frozen output、cursor、sparse page、duplicate ref、redaction与error mapping均已accepted；本任务不是行为修复。

不修改Repository Port、adapter、Host、fixture、test、public facade、package/API或scanner。若执行时发现Port返回类型不能表达current Application output，停止并回到CTR review，不能手写page结构补洞。

## 3. 架构位置与调用链

```text
ContractAdminServiceV1
→ ContractRepositoryPortV1.list
→ Port-owned return type
→ Contract Application validates/projects same page

ProductFunctionAdminServiceV1
→ ProductFunctionRepositoryPortV1.list
→ Port-owned return type
→ Product Function Application validates/projects same page
```

依赖方向固定为`function/application → function/ports`。Ports继续在其边界引用ITEM-02 Host contract；Application不通过new barrel、utility module或compat shim取得Host type。

## 4. 技术逻辑

### 4.1 Contract Application

在`contract-admin.ts`：

1. 删除`import type { StablePage } from "../../host/contract.js"`；
2. 在现有`ContractRepositoryPortV1` import后声明non-exported `ContractAdminListPage`；
3. 将`ContractAdminServiceV1.list`、`validatePage`和factory内部`list`返回类型的三处`StablePage<ContractSnapshot<unknown>>`替换为该alias；
4. 不修改page validator body、output object、repository call或error path。

### 4.2 Product Function Application

在`function-admin.ts`：

1. 删除Host `StablePage` import；
2. 从`ProductFunctionRepositoryPortV1["list"]`派生non-exported `ProductFunctionAdminListPage`；
3. 替换service、`validatePage`和factory list的三处返回标注；
4. 不修改FADM fixture、definition compiler、repository调用或success/error projection。

### 4.3 Closed source oracle

Acceptance必须证明：

- 两个Application source都不再含`../../host/contract.js`或`StablePage` declaration/import；
- alias只由各自Port `list`的`Awaited<ReturnType<...>>`产生；
- no `interface/type StablePage`、no local page property copy、no Port/Host change；
- existing Contract Admin 30/30和Function Admin 19/19保持。

## 5. Contract

### CTR-ITEM-05-011

- **Surface：** `ContractAdminServiceV1`与`ProductFunctionAdminServiceV1`的可观察method signatures和resolved structural return types不变；只改变内部type dependency source。
- **输入 / 输出：** 同一list input继续产生相同detached/frozen page、items、optional cursor与snapshot digest；create/update/delete/get全部不变。
- **稳定错误：** `CURSOR_INVALID`、domain Admin errors、`RECONCILIATION_REQUIRED`及全部retry/recovery不变；architecture findings从两个target source消失。
- **Mock / 消费方：** existingRepository harness、Contract Admin 30-case test、Function Admin 19-title/30-case/18-mutant test及未来public facade；Mock继续实现同一Port，不知道新local alias。
- **版本：** Contract/Admin/function schema均保持`1`，public/API SemVer不变；correction revision `1`。改变page字段、Port方法或runtime projection须另行Contract review。

## 6. 行为与边界

唯一write allowlist：

```text
packages/sdk/src/function/application/contract-admin.ts
packages/sdk/src/function/application/function-admin.ts
```

行为矩阵：

- **Happy：** create factory与list结果逐字段不变，existing focused合计49/49。
- **Negative/boundary：** malformed/frozen/oversized/duplicate page、invalid cursor、sparse/empty page继续由原validator处理；类型迁移不能删减oracle。
- **Idempotency/concurrency：** list无新cache/state；mutation CAS/idempotency/race行为完全不触碰。
- **Crash/recovery：** 无durable migration；restart/replay tests保持原结果。
- **Security/redaction：** 不新增Host handle、raw page escape、error/body/ref leakage；Application只持有Port method。

永久禁止修改Ports、adapters、Domain、Host、fixtures/tests、package/API、scanner、ITEM-03/33/34、roadmap或本WO状态。不得用`import type` through barrel、local structural copy、conditional type fallback、`any/unknown`或compat re-export替代exact Port ReturnType。

## 7. 验收

全部命令固定`cwd=/Users/yijunwang/code/prologue`、expected exit `0`。

### 7.1 Focused behavior

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/contract-admin.test.ts","packages/sdk/test/item-05/function-admin.test.ts"]
```

Expected current total：`49/49`。

### 7.2 Strict TypeScript

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/function/application/contract-admin.ts","packages/sdk/src/function/application/function-admin.ts","packages/sdk/test/item-05/contract-admin.test.ts","packages/sdk/test/item-05/function-admin.test.ts"]
```

### 7.3 Scoped architecture

```json
["node","--input-type=module","--eval","import{checkArchitecture}from'./scripts/check-architecture.mjs';const r=await checkArchitecture({mode:'production'});const q=new Set(['packages/sdk/src/function/application/contract-admin.ts','packages/sdk/src/function/application/function-admin.ts']);const bad=r.findings.filter(x=>q.has(x.relativeRef));if(bad.length)throw new Error(JSON.stringify(bad));"]
```

### 7.4 Scoped whitespace

```json
["git","diff","--check","--","packages/sdk/src/function/application/contract-admin.ts","packages/sdk/src/function/application/function-admin.ts"]
```

Definition of Done：actual product diff恰好exact2；两个Host imports为0；两个ReturnType aliases精确绑定各自Port list；focused 49/49、strict、scoped architecture、diff全绿；runtime/test/Port/API bytes无变化。

## 8. 失败与恢复

若ReturnType暴露了与current Application page不同的真实type mismatch，停止并报告exact diagnostic；不得修改Port、Host或page shape来让typecheck通过。若focused行为改变，回查是否误改validator/runtime而非继续打补丁。无durable state需回滚；恢复只是在exact2内还原原runtime body并修正类型标注。

## 9. 开工顺序

1. 确认WO-004/006 accepted与两个Port list signatures。
2. 逐文件删除Host import并加入non-exported Port ReturnType alias。
3. 只替换六处type annotations，不改runtime statements。
4. 运行focused、strict、scoped architecture、diff。
5. 独立复审actual exact2 diff后由主线程标`done/accepted`。
