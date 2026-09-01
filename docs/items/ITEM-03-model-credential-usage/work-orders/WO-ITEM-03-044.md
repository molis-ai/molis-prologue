# WO-ITEM-03-044 public Model catalog/Provider/Resolution leftover-pin

> 让 shipped `createRuntime` 把已验收 Model catalog、freeze、Provider registry 和 Resolution 装进 composition，替换 `RUNTIME_CAPABILITY_UNAVAILABLE` stub。public `runtime.model` leftover-pin `create` / `bindPurpose` / `attachProvider` / `createCredential`，使 persist 不再因未组装 Resolution 得到 `ATTACHMENT_MISSING`。不是发网、不是解冻 03-012/018/019 整页、不是 05-007。不得把 Host/Provider smoke `not_run` 写成 pass，不得把 M2 标 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-03` / `ACT-ITEM-03-044` / `CTR-ITEM-03-100` / `BEH-ITEM-03-064` / `FX-ITEM-03-075` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused `6/6` + 043 `10/10` + composition `14/14` + 01-110 `20/20`。P2：01-109 persist 与 missing-lease `start()`/`prepareUse` 仍后继观察。不把 M2 标 complete |
| 设计复核 | revision 1=`REJECT 0/3/2`；revision 2 correction=`ACCEPT 0/0/1` |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/2`；P2 为 persist 后继与 Memory Host 不能关闭 lease `ATTACHMENT_MISSING` |
| 风险 / 完成等级 | `A` / `功能可用：composition 组装 catalog/Resolution/Provider registry；public create+bindPurpose 后 purpose/exact resolve 不再是 stub ATTACHMENT_MISSING；Host execute 仍不可达；smoke 仍 not_run` |
| 直接前置 | `WO-ITEM-03-007`、`WO-ITEM-03-008`、`WO-ITEM-03-043`、`WO-ITEM-01-026`、`WO-ITEM-05-025` 均 `done/accepted`；01-109 persist `ATTACHMENT_MISSING` |
| 后继 | 01-109 重跑 persist；不解锁 03-012/018/019 整页、不解锁 05-007；不把 M2 标 complete |
| 迁移分类 | `适配复用`：复用 `createModelAdminRegistration` / `createModelAdminService` / `createModelResolutionService` / `createModelResolutionFreezeAdapter` / `createProviderAdapterRegistry` / `createOpenAIChatCompletionsAdapter` / `createCredentialAdminRegistration` / `createCredentialAdminService` / `createCredentialHostTauriAdapter` / `createModelInputService`；vendor copy=`0` |

本页计入 executable buffer，直到 accepted。composition 只组装已验收 factory。不解冻 03-012 execute、不改 Function 映射、不新增 `runtime.models` 键。

## 1. 功能与目标

01-109 persist：`functions.run` 与 `model.start` 都是 `ATTACHMENT_MISSING`，因为 composition Resolution 仍是 stub `throw RUNTIME_CAPABILITY_UNAVAILABLE`。catalog、freeze、Provider registry、Resolution、Credential Admin、text-only ModelInput 均已 accepted，只是未接入 `m2-runtime.ts`。

完成后：

- 空 catalog：`model.start` purpose=`chat` → `kind=failed` `MODEL_RESOLUTION_AMBIGUOUS`；`functions.run` exact 缺行 → `MODEL_REF_STALE` 投影为 Function `MODEL_RESOLUTION_FAILED`（issueRefs 原码）。二者都不再是 stub `ATTACHMENT_MISSING`。
- public `runtime.model.create` / `bindPurpose` / `attachProvider` / `createCredential` 写入同一 Runtime 的 durable catalog / 进程内 registry / credential。create 后 exact/`chat` resolve 走真实 Resolution。
- 未 create credential 时诚实 `CREDENTIAL_NOT_FOUND`。未 attach Provider 时 `prepareUse` 诚实 `ATTACHMENT_MISSING`（BEH-034）。Host execute 仍不可达。

非目标：03-012 发网；`runtime.models` 新键；解冻 03-018/019/05-007；Failover；把 smoke `not_run` 标 pass；M2 complete。

## 2. 必要背景与系统边界

```text
今日
createM2ModelRuntimeAttachmentV1.resolution = throw RUNTIME_CAPABILITY_UNAVAILABLE
→ classify → ATTACHMENT_MISSING

正确
createModelAdminRegistration({owner,store,clock}) + createModelAdminService
createModelResolutionFreezeAdapter
createExecutableAttachmentRegistry 恰好一次 + createProviderAdapterRegistry({attachments})
createCredentialAdminRegistration + createCredentialAdminService({host: createCredentialHostTauriAdapter({secureContent})})
createModelResolutionCredentialAdapter({credentials: admin})  // 禁止把 Admin 整对象当 Resolution port
createModelResolutionService({owner,models,credentials:adapter,freeze,attachments:registry})
createModelInputService({resourceUse:{bindForUse}})  // text-only uniqueRefs=0 不调用 bind
→ runtime.model = call source + leftover-pin create/bindPurpose/attachProvider/createCredential
ModelCall credential.authorizeUse 本页保持 UNAVAILABLE stub
```

owner=ITEM-03 catalog/Resolution/Provider/Credential leftover。composition 例外：`m2-runtime.ts` 只组装上述 factory 并 wrap `scope.model`。01-026 已 accepted，本页是其 Model 装配 leftover。Host command/ACL 增量=0。

## 3. 架构位置与调用链

```text
createRuntime(...)
→ model attach
   catalog Admin + freeze + provider registry + credential Admin + Resolution + text-only ModelInput
→ runtime.model.start/prepare 走 createModelResolutionService
→ runtime.model.create({definition,idempotencyKey}) 对 original Admin
→ runtime.model.bindPurpose(...)
→ runtime.model.attachProvider({descriptor,adapter}) 对 original registry
→ runtime.model.createCredential(...) 对 original Credential Admin（Host writeSecret）
```

所属层：composition attachment + Model adapter wrap。不是 public 新 export 路径、不是 03-012 topology。

## 4. 技术逻辑

`m2-runtime.ts` model attach **替换** Resolution / modelInput / credential stubs，禁止再留下 `throw RUNTIME_CAPABILITY_UNAVAILABLE` 的 resolve/prepareUse。

Admin / registry / credential **在 attach 时**构造一次。leftover-pin 四方法对 **original receiver** 调用，不在 getter 上建第二份，不进 `createM2ModelCallSourceV1` 闭集。

四方法 **抛** 既有 Admin/registry/credential 错，禁止包成 ModelCall `{kind:failed}` terminal。

| 方法 | 闭集键 | 出口 |
|---|---|---|
| `create` | 恰好 `{definition,idempotencyKey}` | Admin mutation receipt/snapshot |
| `bindPurpose` | 恰好 `{purpose,modelRef,expectedBindingRevision,idempotencyKey}`；空 catalog 首次 `expectedBindingRevision=0` | Admin purpose receipt |
| `attachProvider` | 恰好 `{descriptor,adapter}` | 与 `registry.attach` 相同的 `ProviderAttachmentReceipt` |
| `createCredential` | 恰好 `{providerId,credentialId,label,secret,idempotencyKey}` | Credential Admin receipt；secret 只进 Host `writeSecret`，禁止读回正文 |

`runtime.model` wrap：保留 `start/prepare/resume/abandon` 原 receiver/method；**只增加**上表四方法。禁止新 `runtime.models` 键。OpenAI leftover 由 **调用方** 经 `attachProvider` 传入 `OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR` + `createOpenAIChatCompletionsAdapter()`；attach 时不得自动 attach、不得发网。`createExecutableAttachmentRegistry` 恰好一次，禁止第二 registry。

Resolution `credentials` **必须** `createModelResolutionCredentialAdapter({ credentials: admin })`。Admin 缺行经 adapter 才是 `CREDENTIAL_NOT_FOUND`；把 Admin 整对象塞进 Resolution 会变成 recon。

ModelCall `credential.authorizeUse` **本页保持** UNAVAILABLE stub。因此 `start` 在 lease 成功之后仍可能 `ATTACHMENT_MISSING`。**禁止**用随后 `start` 不是 MISSING 证明 `attachProvider`。attach 成功只看返回的 receipt。

text-only `createModelInputService`：`resourceUse.bindForUse` 必须是函数；`uniqueRefs.length===0` 时调用=0。有 resource-ref 仍 fail closed，本页不实现真 bindForUse。

01-110 `m2-composition-private-root-strict.test.ts` **本页只跑不改**。operations Pick 仍是 043 十键。

禁止：改 `start()` 分类表；改 Function 映射；03-012 execute；读 secret 正文进 receipt；发网。

## 5. Contract

### CTR-ITEM-03-100

- **Surface：** 无新 package specifier。不新增 `runtime.models`。`runtime.model` 增加 `create` / `bindPurpose` / `attachProvider` / `createCredential`。`start`/`prepare` 输入闭集不变。
- **输入 / 输出：** 空 catalog purpose=`chat` → Resolution `MODEL_RESOLUTION_AMBIGUOUS`。exact 缺行 → `MODEL_REF_STALE`（Function 投影 `MODEL_RESOLUTION_FAILED`，issueRefs 原码）。create+bind 且 definition 带尚未 create 的 credentialRef → `CREDENTIAL_NOT_FOUND`（经 credential adapter）。create+bind+credential、未 attach → BEH-034 `ATTACHMENT_MISSING`。`attachProvider` 成功返回 `ProviderAttachmentReceipt`，不得用随后 `start` 证明。四 leftover-pin 方法抛 Admin/registry/credential 错，不返回 ModelCall terminal。
- **稳定错误：** 不新增 public 码。禁止 stub `RUNTIME_CAPABILITY_UNAVAILABLE` 顶替真实 Resolution。禁止对 `prepared` `settleAttempt`。
- **Mock / 消费方：** `FX-ITEM-03-075` 驱动 shipped `createRuntime` + leftover-pin 方法。禁止按 caseId 分派。01-109 WebView 是观察。Memory Host 不能关闭本条。
- **版本：** 组装 catalog/Resolution 为 breaking relative to 03-043 stub。不解冻 03-012 为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 空 catalog start | purpose=`chat` | `kind=failed` `MODEL_RESOLUTION_AMBIGUOUS`；execute=0 |
| 正向 空 catalog functions.run | persist exact `model-1` | Function `MODEL_RESOLUTION_FAILED` issueRefs `MODEL_REF_STALE`；不是 stub ATTACHMENT_MISSING |
| 正向 create+bindPurpose | closed Model definition + purpose=`chat` | snapshot.ref 可 get；随后 start 不再 AMBIGUOUS（下一码是 credential/provider） |
| 正向 attachProvider | OpenAI production descriptor+adapter | 返回 `ProviderAttachmentReceipt`；不发网；不得用随后 start 证明 |
| 负向 缺 credential | create 了 model，未 createCredential | `CREDENTIAL_NOT_FOUND` |
| 负向 缺 Provider lease | credential 已 create，未 attach | `ATTACHMENT_MISSING`（lease，不是 stub） |
| 边界 无 Provider smoke | 不读 live key、不发网 | smoke 仍 `not_run` |
| 恢复 persist | 同 createRuntime | 不再是 stub ATTACHMENT_MISSING |
| 并发 / 幂等 | 同 idempotencyKey | 沿用 Admin CAS；不新增 failover |

设计阶段允许修改：

```text
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-044.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现阶段额外允许：

```text
packages/sdk/src/composition/m2-runtime.ts
packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
packages/sdk/test/fixtures/item-03/m2-model-catalog-resolution-compose-v1.json
packages/sdk/test/item-01/m2-runtime-composition.test.ts
```

`m2-composition-private-root-strict.test.ts` 本页只跑不改。

`m2-runtime.ts` 只允许在 model attach 组装上述 factory、wrap `scope.model` 四方法、替换 resolution/modelInput/credential stubs。禁止改 `createM2ModelCallSourceV1` 方法闭集、Resolution stub 留在生产路径、03-012、Function 映射、`runtime.models`。

禁止：`packages/sdk/src/host/**`、`crates/**`、`permissions/default.toml`、03-012/018/019/05-007 整页 ready、push、发网、读 secret 进 log。

## 7. 验收

设计-ready：

1. 九个必需章节存在；`### CTR-ITEM-03-100` 五字段闭合。
2. 页首冻死：组装 catalog/Resolution/Provider；空 catalog 不再 stub ATTACHMENT_MISSING；不发网。
3. Host/Provider smoke 默认 `not_run`；≠ typed Model 成功 ≠ M2 complete。
4. `node scripts/check-docs.mjs` 退出 0。
5. fresh scoped A 级 design review=`ACCEPT` 且 Blocker/P1=`0/0`。

实现：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts packages/sdk/test/item-03/model-call-prepare-classification.test.ts packages/sdk/test/item-01/m2-runtime-composition.test.ts packages/sdk/test/item-01/m2-composition-private-root-strict.test.ts
```

DoD：

- [x] source oracle：model attach 不再对 resolve/prepareUse throw `RUNTIME_CAPABILITY_UNAVAILABLE`；`authorizeUse` stub 仍在
- [x] 空 catalog purpose=`chat` → `MODEL_RESOLUTION_AMBIGUOUS`；execute=0。Memory Host 观察口是 `prepare()`（`functions.run` 同路径）。`start()` 在 Memory Host 会先走 inspectBinding，缺 `MODEL_NETWORK_NOT_FOUND` 时 recon，不能关闭本条
- [x] 空 catalog `functions.run` exact 缺行 → Function `MODEL_RESOLUTION_FAILED` issueRefs `MODEL_REF_STALE`；不是 stub `ATTACHMENT_MISSING`
- [x] `create` 返回 snapshot.ref；`bindPurpose` 后 purpose=`chat` 不再 `MODEL_RESOLUTION_AMBIGUOUS`
- [x] create+bind、credentialRef 尚未 createCredential → `CREDENTIAL_NOT_FOUND`
- [ ] create+bind+credential、未 attach → BEH-034 `ATTACHMENT_MISSING`。Memory Host `prepare()` 在 lease 前已 `ready`；lease 只在 `start`/`prepareUse`。本页不拿随后 `start` 当 attach 证据。persist 后继观察
- [x] `attachProvider` 返回 `ProviderAttachmentReceipt`；不得用随后 `start` 当 attach 证据
- [x] 四 leftover-pin 方法抛 Admin 错，不返回 `{kind:failed}`
- [x] 043 prepare 分类回归仍绿（10/10）；01-110 十键 **diff=0** 仍绿（20/20）
- [x] 不读 live key、不发网；smoke 仍 `not_run`
- [x] `node scripts/check-docs.mjs` 退出 0
- [ ] 01-109 persist 不再是 stub `ATTACHMENT_MISSING`（后继观察；不把 M2 标 complete）

## 8. 失败与恢复

Resolution 失败必须 failAttemptPreparation 终态，禁止 throw recon 冒充 stub。缺 Provider lease 保持 BEH-034 `ATTACHMENT_MISSING`。post-dispatch 未知仍 recon。secret 只走 Host writeSecret，JS 不读回。01-109 失败保持本页对组装的验收。

## 9. 开工顺序

1. model attach 组装 catalog/freeze/registry/credential/Resolution/text-only ModelInput。
2. wrap `runtime.model` 四 leftover-pin 方法。
3. FX-075 focused：空 catalog 码 + create/bind/attach。
4. 回归 043 与 01-110。check-docs。persist 观察。不把 M2 标 complete。

现在的问题：Resolution 未组装，缺模型被写成 `ATTACHMENT_MISSING`。完成后 catalog/Provider/Resolution 在 composition 上真实存在，空 catalog 给出 AMBIGUOUS/STALE，调用方可以用 create+bindPurpose+attachProvider 继续。不发网、不解冻 03-012。
