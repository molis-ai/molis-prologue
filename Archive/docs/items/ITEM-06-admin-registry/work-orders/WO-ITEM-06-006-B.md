# WO-ITEM-06-006-B Attachment registry test static dependency correction

> 这是 accepted WO-ITEM-06-006/006-A 的窄 source-conformance correction。它只把hostile dependency injection helper中的registry import改为static literal；不修改registry生产代码、fixture、14-case、M01～M10或opaque identity语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-06` / `ACT-ITEM-06-006-B` |
| Design anchor / revision | `attachment-registry-static-test-import-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0 correction` / `M2→M8` |
| 唯一前置 | `WO-ITEM-06-006`、`WO-ITEM-06-006-A` 均已 `done/accepted` |
| 直接消费者 | ITEM-01 WO-007 architecture gate |

**最终验收：`ACCEPT`。** Fresh scoped review 的 Blocker/P1/P2=`0/0/0`；focused 14/14、strict TypeScript、architecture 与 scoped diff gate 全绿，执行状态据此保持 `done`。

## 1. 功能与目标

Accepted `attachment-registry.test.ts` 的`withCleanMocks`为每个hostile dependency mutant reset module graph，并用`import(REGISTRY_SPEC)`加载candidate。变量specifier使ITEM-01 architecture scanner按既有fail-closed Contract返回`ARCHITECTURE_DEPENDENCY_UNRESOLVED`。

本correction只把该调用改为`import("../../src/kernel/admin/attachment-registry.js")`。`vi.resetModules`、`vi.doMock`、每mutant fresh candidate graph、14 CASE和opaque callback oracle全部不变；scanner不增加例外。

## 2. 必要背景与系统边界

- Test、fixture与type-only edge都没有nonliteral dependency豁免。
- `EXACT_REF_SPEC`与`SHA256_SPEC`仍可作为`vi.doMock/doUnmock`普通字符串参数；只有ECMAScript dependency-position `import(...)`必须literal。
- accepted registry source、fixture、callback object/function identity、ABA/restart/lease与error preimage均不重开。

## 3. 架构位置与调用链

```text
withCleanMocks(setup)
→ vi.doUnmock / vi.resetModules / setup vi.doMock
→ import("../../src/kernel/admin/attachment-registry.js")
→ real createExecutableAttachmentRegistry
→ hostile dependency projection assertions
```

literal import继续发生在setup之后，保留每个mutant的真实module graph隔离。

## 4. 技术逻辑

只替换`withCleanMocks`返回表达式的import参数；若`REGISTRY_SPEC`在其他普通mock API中无引用则删除，否则保留。不得改`importOriginal` literal type arguments、mutant setup、error/redaction assertion、callback probes或test title。

## 5. Contract

### CTR-ITEM-06-006

- **Surface：** registry type/runtime surface与testing fixture均不变；只收紧focused test依赖AST。
- **输入 / 输出：** 同一hostile dependency setup仍产生fresh candidate module与相同safe error observation。
- **稳定错误：** Admin error vocabulary不变；architecture unresolved gate恢复通过。
- **Mock / 消费方：** `attachment-registry.test.ts`与ITEM-01 architecture/clean-consumer gate。
- **版本：** executable attachment protocol、fixture/preimage与public/testing版本不变；correction revision `1`。

## 6. 行为与边界

唯一write allowlist：

```text
packages/sdk/test/item-06/attachment-registry.test.ts
```

禁止修改registry source、fixture、scanner、package/lock、其他ITEM-06 test/source或其他Item。原14 CASE、OBJ-01～07、PRIM-01、M01～M10、single Map/two counters与callback zero-observation必须保持。

## 7. 验收

cwd固定`/Users/yijunwang/code/prologue`，全部expected exit `0`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-06/attachment-registry.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/kernel/admin/attachment-registry.ts","packages/sdk/test/item-06/attachment-registry.test.ts"]
```

```json
["node","scripts/check-architecture.mjs","--verify-only"]
```

```json
["git","diff","--check","--","packages/sdk/test/item-06/attachment-registry.test.ts"]
```

Definition of Done：actual product diff恰好一test；registry runtime import为literal；focused14/14、strict、architecture、diff全绿；fixture/source/preimage/case/mutant零漂移。

## 8. 失败与恢复

若literal import破坏mock ordering，必须在同一helper内保持`setup → literal import`顺序修复；不得使用eval/require/child loader、scanner豁免或修改production dependency injection。失败不修改registry state或fixture。

## 9. 开工顺序

1. 确认006/006-A accepted、唯一nonliteral registry import与无同路径writer。
2. 只替换literal并保持reset/mock顺序。
3. 依次运行focused、strict、architecture、diff。
4. 独立复审后才由主线程标`done/accepted`并恢复ITEM-01 WO-007验收。
