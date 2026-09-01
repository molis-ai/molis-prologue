# WO-ITEM-03-053 M2 model-network prepare leftover-pin

> 让 shipped `createRuntime` 把 `modelNetworkHost.prepare` 接到 in-memory 九键 `status=prepared` snapshot，替换 Tauri / `closedUnavailablePort` 在 052 persist 上把 `start` 钉死在 `network_prepare`。`execute` 仍 throw。不是解冻 03-012 execute。下一 persist 必须换成可区分 stage（`dispatch_mark` 或 `network_execute`），不得再用同 stage/同 receipt 当比较门已过。不得把 execute 成功当 M2 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-03` / `ACT-ITEM-03-053` / `CTR-ITEM-03-109` / `BEH-ITEM-03-073` / FX-075 compose |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused compose `8/8`。persist `item-03-053-observe-1` start=`network_execute`（已离开 `network_prepare`）；`inspectRefs.networkPreparationRef`=`mnprep:attempt.m2.observe`。不解冻 03-012 / 05-007 / 10-003-A / 12-005 |
| 设计复核 | revision 1 fresh scoped A 级 `ACCEPT 0/0/2`（P2：persist 转录 attempt/op rev 已折入 2/3；unused ownHostPort later） |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/2`；compose `8/8`；persist 离开 `network_prepare` |
| 风险 / 完成等级 | `A` / `功能可用：prepare 九键 prepared；execute 仍 throw；persist 离开 network_prepare；smoke 仍 not_run` |
| 直接前置 | `WO-ITEM-03-052` `done/accepted`（052 persist 已观察） |
| 后继 | persist 下一诚实码=`network_execute`（execute throw）。不解冻 03-012；不把 M2 标 complete |
| 迁移分类 | `适配复用`：029 M2 十键 prepare 信封 + 九键 snapshot；vendor copy=`0` |

本页 `ready/done/accepted` 不计 executable buffer。command/ACL/public specifier 增量=0。不新增 public 码。不解冻 012 execute。

## 1. 功能与目标

052 persist：dispatch-v1 fingerprint 已接线；frontend 已换 `main-CZuR-Dab.js`；`start` 仍 `stage=network_prepare`，receipt 与 012 相同。`reconTerminal(..., "network_prepare")` 同时覆盖 fingerprint 比较失败与 `host.prepare` throw/缺行。052 P2：下一针必须给出 `host.prepare` 可区分信号。

根因：composition `modelNetworkHost` 走 `ownHostPort` / `createTauriModelNetworkHostPort` / `closedUnavailablePort(["prepare","execute","inspect","cancel"])`。persist 上 prepare 未交出 `closedNetworkPreparation` 所需九键 `status=prepared`，catch/缺行停在 `network_prepare`。

完成后：composition 一律 `createM2MemoryModelNetworkPreparePortV1`。`prepare` 解 M2 十键 `{schemaVersion,attemptRef,routeKey,profileRef,networkRequestDigest,guardDigest,receiptDigest,authorityBindingRef,authorityBindingDigest,dispatchFingerprint}`，合法回九键 `{schemaVersion,status:"prepared",ref,attemptRef,routeKey,routeProfileRef,networkRequestDigest,guardDigest,receiptDigest}`，`ref.kind="model-network-preparation"`，`ref.id` 以 `mnprep:` 开头，revision `1`。`execute`/`inspect`/`cancel` 非法或未实现时 throw `HOST_CAPABILITY_MISSING`（start 在 mark 后收成 `network_execute`，或 mark 失败收成 `dispatch_mark`）。禁止 wrap Tauri Host prepare/execute 作为签发终值。禁止改 `memory-host.ts`。禁止新 src 文件。

compose Memory `bindPrepared` throw 仍 051 error recon；`functions.run` 仍可 `model_resume`（Memory bindPrepared ≠ 本条）。persist 必须离开 `network_prepare`。execute 成功不得当本页证据。

非目标：解冻 03-012 execute；发网；05-007；Host durable prepare 行；M2 complete。

## 2. 必要背景与系统边界

```text
今日（052 persist）
modelNetworkHost.prepare throw / 缺九键
→ recon network_prepare
→ 与 fingerprint 失败同 stage、同 receipt

正确
prepare → 九键 status=prepared
→ markDispatched
→ execute throw
→ recon dispatch_mark 或 network_execute（可区分）
```

owner=ITEM-03 model-network prepare leftover-pin into M2 composition。不是 Host execute。

## 3. 架构位置与调用链

```text
createRuntime
→ modelNetworkHost = createM2MemoryModelNetworkPreparePortV1()
→ model.start
   → authority.prepare authorized
   → host.prepare 九键 prepared
   → markDispatched
   → host.execute throw
→ 下一诚实码
```

所属层：composition leftover-pin。不是 03-012 整页。

## 4. 技术逻辑

1. `m2-runtime.ts`：`createM2MemoryModelNetworkPreparePortV1()`。`prepare` 解 M2 十键；缺键/extra/非法 digest/ref → throw `HOST_CAPABILITY_MISSING`。合法签发 in-memory 九键 `status=prepared`，echo attempt/route/digests，`ref.id=\`mnprep:${attemptRef.id}\``，revision `1`，`routeProfileRef` 用 caller `profileRef`。
2. `execute`/`inspect`/`cancel` throw `HOST_CAPABILITY_MISSING`。禁止回成功 execute snapshot。
3. 删除 `ownHostPort(host,"modelNetwork")` / `createTauriModelNetworkHostPort` 作为本 leftover-pin 的 prepare 签发路径。禁止 wrap Host prepare/execute。
4. 不改 012-H execute 不可达。不解冻 03-012。
5. compose：source 钉 `createM2MemoryModelNetworkPreparePortV1`。`functions.run` 仍可 `model_resume`（Memory bindPrepared）。不得回 `NETWORK_ENFORCEMENT_UNAVAILABLE`。
6. persist 必须离开 `network_prepare`。下一码写入 WO。execute 成功不得当本页或 M2 证据。

禁止：解冻 03-012；05-007；push；发网；新 src 文件。

## 5. Contract

### CTR-ITEM-03-109

- **Surface：** 无新 public/command/ACL。composition 装配 in-memory model-network prepare Port。无第五 Host command。
- **输入 / 输出：** M2 十键 prepare → 九键 `status=prepared`。`execute` throw。persist `model.start` 不得停在 `network_prepare`。Memory compose bindPrepared throw 仍 051 error recon。
- **稳定错误：** 不新增码。prepare 非法仍 `HOST_CAPABILITY_MISSING` 路径。禁止把 in-memory prepare 写成 Host execute 成功。禁止发网。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose。01-109 WebView 观察。Memory Host bindPrepared throw ≠ 本条。
- **版本：** `1`。把 prepare 收回 `closedUnavailablePort`、或解冻 03-012 均为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 persist start | 同款 seed+attach | 离开 `network_prepare`；下一码实测为 `dispatch_mark` 或 `network_execute` |
| 正向 compose run | createCredential+attach | 仍可 `model_resume`（Memory bindPrepared）；不得回 `NETWORK_ENFORCEMENT_UNAVAILABLE` |
| 负向 prepare extra-key | extra | throw；authority/start 不得当 execute 成功 |
| 边界 execute | 任意 | throw；不是本页成功 |
| 边界 03-012 | execute 整页 | 仍不解冻 |
| 恢复 persist | 同款 seed+attach | 可区分 stage；execute 成功不得当本页证据 |

设计允许：

```text
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-053.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现额外允许：

```text
packages/sdk/src/composition/m2-runtime.ts
packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
packages/sdk/test/fixtures/item-03/m2-model-catalog-resolution-compose-v1.json
```

禁止：`crates/**`、`memory-host.ts`、03-012、05-007、10-003-A、12-005、push、发网、新 src 文件。

## 7. 验收

设计-ready：九章；`### CTR-ITEM-03-109` 五字段；`check-docs` 0。

实现：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
```

DoD：

- [x] source：`createM2MemoryModelNetworkPreparePortV1`；prepare 九键 `status=prepared`；execute throw；无 wrap Tauri prepare/execute 作为签发终值
- [x] compose：source 钉该 factory；不得回 `NETWORK_ENFORCEMENT_UNAVAILABLE`。Memory `model_resume` 允许
- [x] `check-docs` 0
- [x] persist 离开 `network_prepare`。不把 M2 标 complete；smoke 仍 `not_run`；execute 成功不得当本页证据

CLI identity（persist 只读）：

```text
scratchRoot=/Users/yijunwang/code/prologue-rc-m2-053obs
buildId=item-03-053-observe-1
tarballDigest=sha256:9314332c7f911f7333aee86690eca7012ee24341265ec58f7423fa40f07c2594
sourceRevision=7600f587402acbec9605aff61064a9f11468997e
tarPaths=623
locator.schemaVersion=1
```

persist：start=`kind=reconciliation_required` `stage=network_execute` attempt `m2.observe` rev 2 op rev 3 receipt `sha256:27912170f2bb576440d8f075ac979858942f7ba40494452d2266c1dd69b8f434`；`inspectRefs.networkPreparationRef`=`{kind:model-network-preparation,id:mnprep:attempt.m2.observe,revision:1}`。`functions.run`=`kind=reconciliation_required` `stage=model_resume` receipt `sha256:ec46763adf0db90fba9ead1979bee62576132695111af100d80805972b8c1374`。frontend=`main-NIV1PsaC.js`。不再是 012/052 `network_prepare` / receipt `sha256:358098757b7add…`。execute 成功不得当本页证据。

## 8. 失败与恢复

prepare/execute throw 仍既有 recon。失败只回滚本页 allowlist。不解冻 03-012 / 05-007。

## 9. 开工顺序

1. in-memory prepare Port 替换 Tauri / closedUnavailable。
2. focused compose source oracle。
3. `check-docs`。
4. persist 必须离开 `network_prepare`。不把 M2 标 complete。

现在的问题：052 后 persist 因 prepare 缺席永远 `network_prepare`。完成后 prepare 给出九键 prepared。不发网、不解冻 03-012。
