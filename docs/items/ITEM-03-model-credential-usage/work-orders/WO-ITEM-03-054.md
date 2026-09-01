# WO-ITEM-03-054 M2 in-memory bindPrepared leftover-pin

> 让 shipped `createRuntime` 把 `dispatchAuthority.bindPrepared` 接到 in-memory 十三键 `phase=bound` snapshot，替换 Tauri Host bind。053 persist 已 `network_execute`；Memory compose 仍因 bindPrepared throw 停在 051 error recon。不是解冻 03-012 execute，不是发网，不是 Gate 0 把 `createRuntime({})` 改成成功。Gate 0 空对象仍 `RUNTIME_OPTIONS_INVALID`。不得把 execute 成功当 M2 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-03` / `ACT-ITEM-03-054` / `CTR-ITEM-03-110` / `BEH-ITEM-03-074` / FX-075 compose |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 当前 blocker | 一骏 2026-09-01 停止 leftover-pin 横向链。App 仍调不通真实模型。不入队下一针。不解冻 03-012 / 05-007 / 10-003-A / 12-005 |
| 设计复核 | revision 1 待 fresh scoped A 级；本链已停，不跑 |
| 实现复核 | 本链已停，不跑 |
| 风险 / 完成等级 | `A` / `功能可用：bindPrepared 十三键 phase=bound；execute 仍 throw；Gate 0 仍 RUNTIME_OPTIONS_INVALID；smoke 仍 not_run` |
| 直接前置 | `WO-ITEM-03-053` `done/accepted` |
| 后继 | persist 观察；不解冻 03-012 execute；不把 M2 标 complete |
| 迁移分类 | `适配复用`：029 bindPrepared 八键 + 十三键 binding snapshot；vendor copy=`0` |

本页 `ready/blocked` 不计 executable buffer。command/ACL/public specifier 增量=0。不新增 public 码。不解冻 012 execute。不入队下一针。

## 1. 功能与目标

053 persist：in-memory prepare 后 `start`=`network_execute`。那是 Tauri `bindPrepared` 已过、`execute` throw。Memory compose 无 live inspect，`bindPrepared` throw → 051 `kind=error` recon → `functions.run`=`model_resume`。

03-012 整页 KEEP_BLOCKED：wrapping 012-H 脚本化 execute 当 Host 十九键三态过薄；live send 要真实 Provider token + DNS/TLS。本页不是 execute。Gate 0 `createRuntime({})`=`RUNTIME_OPTIONS_INVALID` 已是正确拒绝，不改。

完成后：composition 一律 `createM2MemoryDispatchAuthorityPortV1`。`bindPrepared` 解八键 `{schemaVersion,authorityBindingRef,attemptRef,sandboxLeaseRef,policyReceiptRef,originalPreparedEffectRef,dispatchFenceRef,dispatchFingerprint}`，合法回十三键 `kind=binding` `phase=bound` `authorityBindingRef.revision=1`。`inspectBinding` 回同一 snapshot。`inspect` throw `HOST_CAPABILITY_MISSING`。禁止 wrap Tauri Host bind/execute。禁止新 src 文件。禁止改 `memory-host.ts`。

compose source 钉该 factory。Memory `functions.run` 仍可 recon（execute throw 后 Function 仍投影 `model_resume`）。不得回 `NETWORK_ENFORCEMENT_UNAVAILABLE`。persist 不得退回 `dispatch_prepare`。execute 成功不得当本页证据。

非目标：解冻 03-012；发网；LLM key；改 Gate 0 空对象拒绝；05-007；M2 complete。

## 2. 必要背景与系统边界

```text
今日
Memory compose：bindPrepared throw → 051 error recon
persist Tauri bind 已过 → execute throw → network_execute

正确
一律 in-memory bindPrepared 十三键 bound
→ prepare 九键 prepared
→ execute throw
→ persist 仍不得是 dispatch_prepare
→ 不是 Host execute / 发网
```

owner=ITEM-03 dispatchAuthority leftover-pin into M2 composition。不是 03-012 live send。

## 3. 架构位置与调用链

```text
createRuntime
→ dispatchAuthority = createM2MemoryDispatchAuthorityPortV1
→ authority.prepare
   → fences.issue
   → bindPrepared 十三键 bound
   → host.prepare 九键 prepared
→ model.start execute throw
→ network_execute
```

所属层：composition leftover-pin。不是 03-012 整页。

## 4. 技术逻辑

1. `m2-runtime.ts`：`createM2MemoryDispatchAuthorityPortV1()`。`bindPrepared` 解八键；缺键/extra/非法 digest/ref/`originalPreparedEffectRef.revision!==1` → throw `HOST_CAPABILITY_MISSING`。合法 in-memory 十三键 `phase=bound`，`storeRevision=1`，digest 由 binding id 稳定派生。
2. `inspectBinding` 按 ref 回同一 snapshot；缺行 throw。`inspect` throw。
3. `createM2ModelRuntimeAttachmentV1` 删除 `createTauriModelNetworkDurableDispatchAuthorityPortV1` 作为本 leftover-pin 签发路径。禁止 wrap Host bind。
4. 不改 03-012 execute。不改 Gate 0 `{}` 拒绝。
5. compose：source 钉 `createM2MemoryDispatchAuthorityPortV1`；禁止 `createTauriModelNetworkDurableDispatchAuthorityPortV1` 作为签发。不得回 `NETWORK_ENFORCEMENT_UNAVAILABLE`。
6. persist 不得退回 `dispatch_prepare`。execute 成功不得当本页或 M2 证据。

禁止：解冻 03-012；05-007；push；发网；新 src 文件。

## 5. Contract

### CTR-ITEM-03-110

- **Surface：** 无新 public/command/ACL。composition 装配 in-memory bindPrepared Port。
- **输入 / 输出：** 八键 bindPrepared → 十三键 `phase=bound`。`inspect` throw。persist 不得 `dispatch_prepare`。Gate 0 `createRuntime({})` 仍 `RUNTIME_OPTIONS_INVALID`。
- **稳定错误：** 不新增码。非法 bind throw `HOST_CAPABILITY_MISSING`。禁止把 in-memory bind 写成 Host execute 成功。禁止发网。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose。01-109 WebView 观察。
- **版本：** `1`。把 bind 收回 Tauri Host、或解冻 03-012、或把 Gate 0 空对象改成成功均为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 persist start | 同款 seed+attach | 不得 `dispatch_prepare`；execute 仍 throw |
| 正向 compose run | createCredential+attach | source 钉 in-memory bind；不得回 `NETWORK_ENFORCEMENT_UNAVAILABLE` |
| 负向 extra-key | extra | throw |
| 边界 Gate 0 | `createRuntime({})` | 仍 `RUNTIME_OPTIONS_INVALID` |
| 边界 03-012 | execute | 仍不解冻 |
| 恢复 persist | 同款 seed+attach | 不得退回 `dispatch_prepare`；execute 成功不得当本页证据 |

设计允许：

```text
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-054.md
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

设计-ready：九章；`### CTR-ITEM-03-110` 五字段；`check-docs` 0。

实现：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
```

DoD：

- [ ] source：`createM2MemoryDispatchAuthorityPortV1`；bindPrepared 十三键 `phase=bound`；无 wrap Tauri bind 作为签发终值
- [ ] compose：source 钉该 factory；不得回 `NETWORK_ENFORCEMENT_UNAVAILABLE`
- [ ] `check-docs` 0
- [ ] persist 不得 `dispatch_prepare`。Gate 0 仍 `RUNTIME_OPTIONS_INVALID`。不把 M2 标 complete；smoke 仍 `not_run`；execute 成功不得当本页证据

## 8. 失败与恢复

非法 bind throw。失败只回滚本页 allowlist。不解冻 03-012 / 05-007。

## 9. 开工顺序

1. in-memory bindPrepared Port 替换 Tauri factory。
2. focused compose source oracle。
3. `check-docs`。
4. persist 观察。不把 M2 标 complete。

现在的问题：Memory compose 因 bindPrepared throw 看不到 053 prepare。完成后一律 in-memory bound。不发网、不解冻 03-012、不改 Gate 0。
