# WO-ITEM-03-001-B Canonical Model shared schema owner consumption correction

> 本correction只消费ITEM-05 accepted kernel schema type owner，关闭Model Domain跨Function Domain edge；Provider wire/adapter行为不变。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-001-B` |
| Design anchor / revision | `canonical-model-kernel-schema-consumer-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 唯一前置 | `WO-ITEM-05-001-A` 已 `done/accepted` |
| 直接消费者 | ITEM-01 WO-007 architecture gate |

## 1. 功能与目标

把Canonical Model与Anthropic adapter对`CompiledJsonSchemaV1`的type import从Function Domain改为accepted `kernel/contract-schema.ts`；不改parser、wire、fingerprint或fixture。

## 2. 必要背景与系统边界

Model Domain cross-import Function Domain违反architecture。ITEM-05-001-A先迁完整schema type cluster并保留compiler唯一行为owner；本页只做consumer path correction。

不复制schema type、不改Contract compiler/Provider adapter版本、不新增public export或shim。

## 3. 架构位置与调用链

```text
kernel/contract-schema.ts
  → model/domain/canonical-model.ts
  → model/adapters/anthropic.ts
```

## 4. 技术逻辑

两处import必须是NodeNext `.js` literal/type-only；所有引用、validator、copy/freeze、request body与digest bytes保持。Focused Provider Contract和Anthropic suite必须无观察漂移。

## 5. Contract

### CTR-ITEM-03-001

- **Surface：** internal type import path correction；无runtime/public export变化。
- **输入 / 输出：** canonical request/tool schema/provider body bytes不变。
- **稳定错误：** Provider/Protocol errors不变。
- **Mock / 消费方：** Provider contract与Anthropic focused tests、architecture scanner。
- **版本：** correction `1`；wire/adapter versions不变。

## 6. 行为与边界

Exact write allowlist：

```text
packages/sdk/src/model/domain/canonical-model.ts
packages/sdk/src/model/adapters/anthropic.ts
```

禁止改fixture/test/Function/kernel/public/package/lock/docs/status；若accepted kernel export不匹配则零写停止。

## 7. 验收

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-03/provider-contract.test.ts","packages/sdk/test/item-03/anthropic-adapter.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/kernel/contract-schema.ts","packages/sdk/src/model/domain/canonical-model.ts","packages/sdk/src/model/adapters/anthropic.ts","packages/sdk/test/item-03/provider-contract.test.ts","packages/sdk/test/item-03/anthropic-adapter.test.ts"]
```

```json
["node","scripts/check-architecture.mjs","--verify-only"]
```

```json
["git","diff","--check","--","packages/sdk/src/model/domain/canonical-model.ts","packages/sdk/src/model/adapters/anthropic.ts"]
```

DoD：focused/strict/diff通过；Canonical Model finding消失；无runtime byte/API drift。

## 8. 失败与恢复

若kernel cluster缺字段或type identity不兼容，保持两文件零diff并退回ITEM-05 owner；不得cast/duplicate/compat wrapper。

## 9. 开工顺序

等待05-001-A accepted；只替换两处literal type import；跑四门并独立review。

Final acceptance：`ACCEPT`；Blocker/P1/P2=`0/0/0`。Focused `33/33`、strict、full architecture与diff均绿；两处consumer仅保留kernel owner的NodeNext type-only import，无runtime/parser/wire/fingerprint/API漂移。
