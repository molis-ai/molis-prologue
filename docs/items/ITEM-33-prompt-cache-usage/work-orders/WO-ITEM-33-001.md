# WO-ITEM-33-001 Foundation vocabulary、validators 与 literal codecs

| Field | Value |
|---|---|
| Action | `ACT-ITEM-33-001` |
| Requirement | `M-11` / P1 |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| depends_on | final Item design review / write authority；**不依赖external owner WO** |

## 1. 功能与目标

实现prompt-cache的closed foundation types、defensive validators与7个canonical codecs，使后续pure reducer共享唯一语法，恶意object/bytes不能形成歧义digest。

当前conditional outputs全部absent；blocked状态禁止创建。Non-goals：owner receipt types/verifiers、Effect/Policy/Context/lease/Attempt/UsageReceipt、application/adapter/public/package。

## 2. 必要背景与系统边界

位置：`domain` pure foundation。输入是contract第3节的closed ITEM33 value或closed hostile mutation label；输出copied/frozen value、literal bytes或digest。无I/O、Clock、random、Store、Host、network、callback。

Foundation不得import ITEM03/04/06/10/11/12。External owner receipt不能成为validator/codec input；后续只允许owner-verified opaque digest进入fixed tuple槽。这一边界消除`foundation → owner receipt → ITEM33 reducer → owner amendment`循环。

## 3. 架构位置与调用链

`closed literal input → exact validator → canonical bytes → digest/frozen value → WO002～004`。External receipt必须先在owner verifier结束，只有closed projection digest可进入此链。

## 4. 技术逻辑

交付：

- `PromptCachePreferenceV1`、retention/application/base-token vocabulary；
- closed staged proposal/result、decision proof/control、semantic fingerprint、usage/public usage、invalidation types；
- exact-key copied/frozen validators；
- contract第7节7个codec：literal UTF-8 prefix、full tuple、`FRAME`、optional、number、array/order、self-field exclusion；
- safe error result：internal `PROMPT_CACHE_INPUT_INVALID`，不扩public error union。

Codec不得使用JSON/JCS、locale formatter、object key iteration或production-derived expected。External ExactRef先由其owner codec给canonical bytes；raw owner receipt永不hash。Digest-owning object只排除自己的digest，nested digest保留。

Version：全部schema/codec grammar=`1`。Prefix、field order或primitive grammar变化是breaking。

## 5. Contract

本WO实现`CTR-ITEM-33-001`，输入/输出、stable internal error、pure Mock边界与schema version以Item contract第2/7/9节为准。

## 6. 行为与边界

Ready后唯一可写：

- `packages/sdk/src/prompt-cache/domain/types.ts`
- `packages/sdk/src/prompt-cache/domain/codecs.ts`
- `packages/sdk/test/item-33/domain.test.ts`
- `packages/sdk/test/item-33/fixtures/domain-v1.ts`

Deny：其他`packages/**`、owner docs/source/tests、public exports、package/API report、额外spec/evidence/artifact/snapshot目录。

Blocked gate：上面4个路径任一tracked/untracked存在即fail。Ready gate：4个全存在且diff无allowlist外产品路径。

## 7. 验收

### Closed fixtures

只使用plan的`family:"domain"` variant；`operation`固定`validate | encode | digest`，input/expected分别是closed `DomainLiteralInputV1` / `DomainLiteralExpectedV1`。

- Exact cases：`PC33-001-C001..C048`，48个，不多不少。
- Exact mutants：`PC33-001-M001..M024`，24个，不多不少。
- Required BEH map：019、041、043；每个case/mutant的BEH IDs非空、唯一、升序。
- Literal vectors：每个codec variant至少2个；optional absent/present、safe-number边界、semantic/set-like array、Unicode NFC各至少1个。
- Mutants必须覆盖prefix单字节、FRAME length/nesting、optional tag、number leading-zero/-0/exponent/overflow、array count/order/duplicate、extra/symbol/accessor/Proxy、self digest included、nested digest omitted、NFC/NUL/lone-surrogate、digest case/mismatch、owner receipt bypass verifier。

Expected hex/digest必须literal或独立最小oracle，不能import production codec。

### 验收矩阵

| Kind | Required evidence |
|---|---|
| 正向 | 7 codec所有variant bytes/digest exact match；copy/freeze；same input deterministic |
| 负向 | 24 mutants全被杀；external receipt无法作为codec input |
| 边界 | U32BE/zero frame、optional、safe integer bounds、array count/order、NFC、self/nested digest规则 |
| 恢复/并发 | pure retry bytes相同；并行输入无shared mutation/state |
| 安全 | error无raw field/ref/path；无I/O/secret/callback |

## 8. 失败与恢复

Invalid input返回closed error且不留状态；pure retry确定性相同。Codec contract变化先回设计，不用兼容分支或第二grammar补丁。

### Direct argv（仅ready且outputs存在后）

```text
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --skipLibCheck false packages/sdk/src/prompt-cache/domain/types.ts packages/sdk/src/prompt-cache/domain/codecs.ts packages/sdk/test/item-33/domain.test.ts packages/sdk/test/item-33/fixtures/domain-v1.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-33/domain.test.ts
node scripts/check-architecture.mjs
```

## 9. 开工顺序

先确认设计release与4-path blocked/ready conditional gate，再只写allowlist，逐步运行focused argv；失败则停在本WO，不修改owner。

### Definition of Done / handoff

4-file diff only；48 cases/24 mutants/exact BEH map全绿；no external owner imports；strict TS/Vitest/architecture全绿。Handoff给WO002～004 exact exports与literal fixture IDs。Blocked期间不声称上述命令通过。
