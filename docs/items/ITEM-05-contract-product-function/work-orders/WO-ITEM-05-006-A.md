# WO-ITEM-05-006-A Product Function test static dependency correction

> 这是 accepted WO-ITEM-05-006 的窄 source-conformance correction。它只把同一 focused test 中两处 dependency-position nonliteral dynamic import 改为 static-literal import；不修改 Product Function 生产语义、fixture、case、mutant或public surface。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-006-A` |
| Design anchor / revision | `product-function-static-test-import-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0 correction` / `M2→M8` |
| 唯一前置 | `WO-ITEM-05-006` 已 `done/accepted` |
| 直接消费者 | ITEM-01 WO-007 architecture gate |

## 1. 功能与目标

Accepted `function-admin.test.ts` 为保证fixture oracle先于candidate import执行，使用变量保存两个candidate specifier，再调用`import(variable)`。ITEM-01 accepted architecture scanner明确要求测试代码的dependency position也必须是literal；current全仓gate因此稳定`ARCHITECTURE_DEPENDENCY_UNRESOLVED`。

本correction只把两次runtime import写成literal specifier。调用仍留在原async helper内，fixture-first执行顺序不变；现有candidate已accepted并存在，不需要变量规避TypeScript missing-module诊断。完成后ITEM-01 WO-007可运行原architecture gate，不加scanner豁免。

## 2. 必要背景与系统边界

- ITEM-01 scanner Contract禁止production/test/fixture/governance source中的任一nonliteral dependency position。
- WO-006 production exact三文件、embedded FX-014、30 case/18 mutant与focused 19/19已经accepted，本页不得重开。
- 本页不修改scanner、package、API Report、fixture、Product Function Domain/Application/Port或其他Item。

## 3. 架构位置与调用链

```text
fixture unknown decode + independent literal oracle
→ loadDomainCandidate / loadCandidate
→ import("../../src/function/domain/product-function.js")
→ import("../../src/function/application/function-admin.js")
→ accepted 30-case / 18-mutant runner
```

import调用仍只发生在fixture验证之后；只改变AST依赖边从nonliteral变为literal。

## 4. 技术逻辑

删除仅用于dependency position的`productFunctionModulePath`与`functionAdminModulePath`常量，并将两个`import(...)`参数替换为相同值的string literal。不得改helper签名、candidate projection、test title、fixture consumption、timeouts、repository harness或assertion。

错误行为不变：fixture错误仍在candidate import前失败；candidate加载错误仍由Vitest呈现；architecture scanner现在能静态解析两个exact依赖。

## 5. Contract

### CTR-ITEM-05-004

- **Surface：** 无生产/public/testing export变化；只修改accepted focused test内部loader的AST形状。
- **输入 / 输出：** 同一FX-014 bytes与同一candidate modules产生byte-for-byte相同测试观察。
- **稳定错误：** Product Function error集合不变；architecture gate由`ARCHITECTURE_DEPENDENCY_UNRESOLVED`恢复通过。
- **Mock / 消费方：** `function-admin.test.ts`与ITEM-01 architecture/clean-consumer gate。
- **版本：** Product Function protocol、fixture与public API版本均不变；correction revision `1`。

## 6. 行为与边界

唯一write allowlist：

```text
packages/sdk/test/item-05/function-admin.test.ts
```

禁止修改生产source、fixture、scanner、package/lock、docs/status以外的任何文件；实现者不修改本WO状态。原19个focused titles、30 fixed case、18 executable mutants、fixture-first oracle与all durable assertions必须保持。

## 7. 验收

cwd固定`/Users/yijunwang/code/prologue`，全部expected exit `0`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-05/function-admin.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/function/domain/product-function.ts","packages/sdk/src/function/application/function-admin.ts","packages/sdk/src/function/ports/function-repository.ts","packages/sdk/test/item-05/function-admin.test.ts"]
```

```json
["node","scripts/check-architecture.mjs","--verify-only"]
```

```json
["git","diff","--check","--","packages/sdk/test/item-05/function-admin.test.ts"]
```

Definition of Done：actual product diff恰好一文件；两个runtime import均为literal；focused仍19/19且fixture/mutant真实执行；strict、architecture与diff全绿；无scanner豁免或新loader。

## 8. 失败与恢复

若literal import改变fixture-first顺序或触发新的production/Contract失败，停止并报告exact stack；不得改用`require`、`eval`、child loader、scanner ignore或变量拼接规避。失败不修改生产状态；恢复只回到同一test helper。

## 9. 开工顺序

1. 确认WO-006 accepted与唯一test当前两处nonliteral import。
2. 只做literal替换并删除无用specifier constants。
3. 依次运行focused、strict、architecture与diff。
4. 独立复审后才由主线程标`done/accepted`并恢复ITEM-01 WO-007验收。
