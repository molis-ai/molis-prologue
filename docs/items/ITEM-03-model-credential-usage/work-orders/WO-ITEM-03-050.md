# WO-ITEM-03-050 ModelCall credential.authorizeUse leftover-pin

> 让 shipped `createRuntime` 把已组装 Credential Admin 的 `authorizeUse` 接到 ModelCall factory，替换 `RUNTIME_CAPABILITY_UNAVAILABLE` stub。attach 后 `start`/`functions.run` 不得再因该 stub 得到 `ATTACHMENT_MISSING`。不是解冻 03-012 execute，不是 05-007。不得把 Host/Provider smoke `not_run` 写成 pass，不得把 M2 标 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-03` / `ACT-ITEM-03-050` / `CTR-ITEM-03-106` / `BEH-ITEM-03-070` / FX-075 compose + source wrap |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused compose `8/8`。persist start=`operation_settle` recon，不再是 `ATTACHMENT_MISSING`。不把 M2 标 complete |
| 设计复核 | revision 1 fresh scoped A 级 `ACCEPT 0/0/2` |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/1`；P2 其余 UNAVAILABLE stub oracle 已折入 |
| 风险 / 完成等级 | `A` / `功能可用：authorizeUse 走 Credential Admin+Host；start/run 不再因 stub 得 ATTACHMENT_MISSING；Host execute=0；smoke 仍 not_run` |
| 直接前置 | `WO-ITEM-03-006`、`WO-ITEM-03-044`、`WO-ITEM-03-049`、`WO-ITEM-01-116` 均 `done/accepted` |
| 后继 | persist 观察下一诚实码；不解冻 03-012/05-007；不把 M2 标 complete |
| 迁移分类 | `适配复用`：复用已组装 `credentials.authorizeUse`；vendor copy=`0` |

本页计入 executable buffer，直到 accepted。command/ACL/public specifier 增量=0。src 生产路径增量=0（只改 composition wrap）。不解冻 007 / 012。

## 1. 功能与目标

01-116 persist：`createOpenAIProvider`+`attachProvider` ok；`prepare.seeded`=`ready`；`model.start`=`kind=failed` `ATTACHMENT_MISSING`；`functions.run`=`reconciliation_required` `stage=model_resume`。

根因：044 组装了 `createCredentialAdminService`（含 `authorizeUse`），但 ModelCall factory 的 `credential` 仍是 stub `throw RUNTIME_CAPABILITY_UNAVAILABLE`。`start` 经 `classifyPreDispatchResolutionError` 收成 `ATTACHMENT_MISSING`。`resume` 不走该表，stub 会 `settleFailed(CREDENTIAL_UNAVAILABLE)`；prepared settle 失败则 `operation_settle` recon，Function 投影 `stage=model_resume`。lease 已成功，缺的是 use-token。

完成后：composition 对 original `credentials` receiver `Reflect.apply(authorizeUse)`。同一 Runtime 在 createCredential+attach 后，`start`/`functions.run` 不得再因该 stub 得到 `ATTACHMENT_MISSING`。Memory Host `start` 的 `dispatch_prepare`（inspectBinding 缺行）不是本页。compose 用 `functions.run`（prepare+resume）钉下一诚实码。Host execute 仍不可达。

非目标：解冻 03-012 execute；改 `classifyPreDispatchResolutionError`；改 Credential Admin/Host adapter；改 Function 映射；发网；05-007；M2 complete。

## 2. 必要背景与系统边界

```text
今日
credentials = createCredentialAdminService(...authorizeUse)
→ ModelCall credential = throw RUNTIME_CAPABILITY_UNAVAILABLE
→ classify → ATTACHMENT_MISSING

正确
credential.authorizeUse → original credentials.authorizeUse
→ Host SecureContent authorizeUse purpose=provider_auth
→ CredentialUseReceipt {credentialRef,credentialUseTokenRef,expiresAtMs,receiptDigest}
```

owner=ITEM-03 ModelCall credential leftover-pin。044 已组装 Admin/Host。不是新 factory、不是 012 topology。

## 3. 架构位置与调用链

```text
createRuntime
→ credentials = createCredentialAdminService
→ createM2ModelRuntimeAttachmentV1.credential.authorizeUse
   = Reflect.apply(credentials.authorizeUse, credentials, [{ref,requestDigest}])
→ ModelCall start/resume 在 prepareUse 之后调用
```

所属层：composition leftover-pin。不是 public 新方法，不是 package export。

## 4. 技术逻辑

1. `m2-runtime.ts` 删除 ModelCall `credential` 的 `async authorizeUse() { throw RUNTIME_CAPABILITY_UNAVAILABLE }`。
2. wrap：`Object.freeze({ authorizeUse: (input) => Reflect.apply(credentials.authorizeUse, credentials, [input]) })`。ModelCall `credential` 闭集恰好 `{authorizeUse}`。禁止把 Admin 整对象塞进 factory（extra keys → factory invalid）。不新建第二 Credential service。
3. 输入仍是 ModelCall 已冻 `{ref,requestDigest}`；输出仍是 Admin `CredentialUseReceipt`。畸形/缺行抛 Admin/Host 错，由既有分类表处理。
4. source oracle：stub 串不在；`credentials.authorizeUse` 经 Reflect.apply。其余 UNAVAILABLE stub（modelInput.bindForUse / toolSchemas / contractSchemas / resultResources / usage / structuredOutput）保持。
5. Memory Host `start` 先 `inspectBinding`，缺行仍可 `dispatch_prepare`；本页不修。compose 正向用 `functions.run`（resume 才到 authorizeUse）。
6. 禁止用 Host execute / 发网成功证明本页。下一码由 compose 钉死并 persist 观察。

禁止：改 `m2-model-call-source.ts`；改 Credential parser/Host adapter；自动 attach；解冻 execute；发网。

## 5. Contract

### CTR-ITEM-03-106

- **Surface：** 无新 public/command/ACL。ModelCall factory `credential.authorizeUse` 接到已组装 Credential Admin。
- **输入 / 输出：** `{ref,requestDigest}` → `CredentialUseReceipt`。createCredential+attach 后 `start`/`functions.run` 不得因 stub 得 `ATTACHMENT_MISSING`。未 createCredential 仍 `CREDENTIAL_NOT_FOUND`。未 attach 的 `prepareUse` 仍 BEH-034 `ATTACHMENT_MISSING`。
- **稳定错误：** 不新增码。`RUNTIME_CAPABILITY_UNAVAILABLE` 不得再顶替真实 authorizeUse。Host execute 失败仍既有 NETWORK_* / recon，不是本页伪造成功。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose（`functions.run`）。01-109 WebView 观察。Memory Host `start` `dispatch_prepare` ≠ 本条。
- **版本：** `1`。生产留 authorizeUse stub、或解冻 03-012 均为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 compose run | createCredential+attachProvider+attachPromptBuilder 再 run | 不是 `ATTACHMENT_MISSING` / `CREDENTIAL_UNAVAILABLE`；Memory Host 钉 `reconciliation_required` `stage=model_resume`（Function 把 Model 内部 stage 收成 model_resume） |
| 负向未 attach | 不 attachProvider | `prepareUse` 仍 `ATTACHMENT_MISSING` |
| 负向未 credential | create+bind 无 createCredential | 仍 `CREDENTIAL_NOT_FOUND` |
| 边界 Memory Host start | inspectBinding 缺行 | 仍可 `dispatch_prepare`；不是本页 |
| 并发 / 幂等 | 同 requestDigest | 沿用 Host authorizeUse；不新增 CAS |
| 恢复 persist | 同款 seed+attach | start/run 不再因 stub 得 MISSING；下一码观察 |

设计允许：

```text
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-050.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现额外允许：

```text
packages/sdk/src/composition/m2-runtime.ts
packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
packages/sdk/test/fixtures/item-03/m2-model-catalog-resolution-compose-v1.json
```

禁止：`packages/sdk/src/model/adapters/m2-model-call-source.ts`、Credential parser、`crates/**`、05-007、03-012、push、发网。

## 7. 验收

设计-ready：九章；`### CTR-ITEM-03-106` 五字段；`check-docs` 0；design `ACCEPT` Blocker/P1=`0/0`。

实现：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
```

DoD：

- [x] source：authorizeUse stub 删除；`credentials.authorizeUse` Reflect.apply；其它 UNAVAILABLE stub 仍在
- [x] createCredential+attach 后 `functions.run` 不是 `ATTACHMENT_MISSING`；Memory Host 钉 `reconciliation_required` `stage=model_resume`
- [x] 未 attach 的 missing-lease `prepare` 仍 `ready`；空 catalog 仍 AMBIGUOUS/STALE
- [x] `check-docs` 0
- [x] persist 观察：identity `item-03-050-observe-1` digest `sha256:f8dad8fa…`。`createOpenAIProvider`+`attachProvider` ok；prepare.seeded=`ready`；start=`reconciliation_required` `stage=operation_settle`，不再是 `ATTACHMENT_MISSING`；`functions.run` 仍 `stage=model_resume`。不把 M2 标 complete；smoke 仍 `not_run`

CLI identity（persist 只读）：

```text
scratchRoot=/Users/yijunwang/code/prologue-rc-m2-050obs
buildId=item-03-050-observe-1
tarballDigest=sha256:f8dad8fa5f059660f9725cae1a38f522850af8dd3b35d04981ad76cb90bf5af9
sourceRevision=425528f36754e412409ec491b995dd3c0b97a914
tarPaths=622
locator.schemaVersion=1
```

## 8. 失败与恢复

authorizeUse 失败走既有 CREDENTIAL_* / recon。失败只回滚本页 allowlist。不解冻 05-007 / 03-012。

## 9. 开工顺序

1. composition wrap `credentials.authorizeUse`。
2. focused compose：source + attach 后 run 非 MISSING。
3. `check-docs`。
4. persist 观察。不把 M2 标 complete。

现在的问题：lease 已成功，ModelCall 仍拿 stub 当缺 attachment。完成后同一 Runtime 能向 Host 要 use-token，start/run 给出下一诚实码。不发网、不解冻 03-012。
