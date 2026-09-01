# WO-ITEM-12-016 M2 sandbox logical-lease leftover-pin

> 让 shipped `createRuntime` 在诚实 `osAdapter="none"` 之后走已验收 005-A/D 逻辑 lease：`apply`/`assert` 成功，authority 不再因 none 直接 deny。不是 OS isolation，不是解冻 12-005 / 007-B，不是解冻 03-012 execute。不得把 `osAdapter="none"` 写成 isolation，不得把 execute 成功当 M2 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-12` / `ACT-ITEM-12-016` / `CTR-ITEM-12-038` / `BEH-ITEM-12-098` / FX-075 compose |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused compose `8/8` start `20/20`。persist `item-12-016-observe-1` start=`NETWORK_ENFORCEMENT_UNAVAILABLE`；run=`FUNCTION_NOT_EXECUTABLE` `/model`=`NETWORK_ENFORCEMENT_UNAVAILABLE`。不解冻 12-005 / 007-B / 03-012 |
| 设计复核 | revision 1 fresh scoped A 级 `ACCEPT 0/0/0` |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/0`；compose `8/8` + start `20/20`；persist 不再是 015 `NETWORK_DENIED` |
| 风险 / 完成等级 | `A` / `功能可用：none 快照后 apply/assert 逻辑 lease 成功；compose 下一诚实码；execute=0；smoke 仍 not_run` |
| 直接前置 | `WO-ITEM-12-015`、`WO-ITEM-12-005-A`、`WO-ITEM-12-005-D`、`WO-ITEM-03-051` 均 `done/accepted` |
| 后继 | ITEM-10 dispatch-fence leftover-pin。不解冻 12-005/007-B/03-012；不把 M2 标 complete |
| 迁移分类 | `适配复用`：005-A `compileApplySandboxIntentV1` + 005-D 九键/四键 snapshot；vendor copy=`0` |

本页 `ready/done/accepted` 不计 executable buffer。command/ACL/public specifier 增量=0。不新增 public 码。不解冻 005 整页 / 007-B / 012。

## 1. 功能与目标

015 persist：policy allow 后 `capabilities()` 诚实 none → composition deny `POLICY_DEFAULT_DENY` → `NETWORK_DENIED`。`apply=0`。根因：把「不能证明 OS isolation」当成「不得签发 005-D 逻辑 lease」。005-D 已验收：`osAdapter` 必须是 `"none"`，`provenBoundaries` 必须空；apply/assert 仍签发 Host-private lease。007-B 仍是 P1 OS `sandbox-exec`。12-005 整页 KEEP_BLOCKED。

完成后：composition in-memory lease Port（不 wrap Host sandbox，不 import `policy/testing`）。`capabilities()` 仍 005-D 四键诚实 none。合法 none **不再** deny。`compileApplySandboxIntentV1` 后 `apply` 回九键 `status=active`；`assert` 回四键 `status=active`。authority 继续 fence。Memory compose 无 live fence → `FENCE_UNAVAILABLE` → 051 `NETWORK_ENFORCEMENT_UNAVAILABLE`。`osAdapter` 字面仍 `"none"`。

非目标：解冻 12-005 / 007-B / 03-012；改 `osAdapter`；填 `provenBoundaries`；`sandbox-exec`；`crates/prologue-sandbox`；005-E；发网；05-007；M2 complete。

## 2. 必要背景与系统边界

```text
今日（015）
capabilities() 诚实 none
→ kind=deny POLICY_DEFAULT_DENY
→ apply=0

正确（本页）
capabilities() 诚实 none（不是 isolation）
→ compileApplySandboxIntentV1 → apply 九键 active
→ assert 四键 active
→ fences.issue
   Memory / 无 fence → FENCE_UNAVAILABLE → NETWORK_ENFORCEMENT_UNAVAILABLE
   Tauri live fence → 下一诚实码（persist 观察）
```

owner=ITEM-12 leftover-pin into M2 composition。不是 OS isolation。

## 3. 架构位置与调用链

```text
createRuntime
→ sandbox = createM2MemorySandboxLeasePortV1({ clock })
→ authority.prepare
   → evaluatePolicy allow
   → capabilities 诚实 none
   → apply / assert 逻辑 lease
   → fences.issue
→ failPreparedStart(NETWORK_ENFORCEMENT_UNAVAILABLE) 当 fence 缺席
```

所属层：composition leftover-pin。不是 12-005 整页，不是 007-B。

## 4. 技术逻辑

1. `m2-runtime.ts`：`createM2MemorySandboxLeasePortV1({ clock })`。`capabilities` 仍诚实 none + 空 `provenBoundaries`。`apply` 调 `compileApplySandboxIntentV1`；非法 throw（authority 收成 `SANDBOX_UNAVAILABLE`）。合法签发 in-memory 九键 snapshot。`assert` 解 005-D JS 五键 `{schemaVersion,ref,rootRef,mode,expectedCapabilityDigest}`（不是 005-B `compileAssertSandboxBindingV1`）。`revoke` 调 `compileRevokeSandboxLeaseInputV1`。
2. 删除 015 的 `osAdapter==="none" \|\| provenBoundaries.length===0 → deny`。畸形四键仍 `SANDBOX_UNAVAILABLE`。throw 仍 `SANDBOX_UNAVAILABLE`。
3. 禁止 `bindMockSandboxHostV1`。禁止 wrap Tauri Host sandbox。禁止改 `memory-host.ts`。禁止改 `osAdapter` 字面。禁止填 `provenBoundaries`。禁止新 src 文件（避免 560/623 漂移）。
4. compose 钉 `FUNCTION_NOT_EXECUTABLE` issue `/model`=`NETWORK_ENFORCEMENT_UNAVAILABLE`（fence 缺席）。不是 015 的 `NETWORK_DENIED`。
5. persist 观察下一诚实码。execute 成功不得当本页或 M2 证据。

禁止：解冻 12-005；007-B；03-012；push；发网。

## 5. Contract

### CTR-ITEM-12-038

- **Surface：** 无新 public/command/ACL。composition 装配 in-memory 005-D 形 lease Port。无 OS adapter。
- **输入 / 输出：** allow network + 诚实 none → `apply`/`assert` active → fence 缺席则 authority `kind=unavailable` `FENCE_UNAVAILABLE` → `model.start` `kind=failed` `NETWORK_ENFORCEMENT_UNAVAILABLE`。`functions.run` `FUNCTION_NOT_EXECUTABLE` issue `/model`=`NETWORK_ENFORCEMENT_UNAVAILABLE`。
- **稳定错误：** 不新增码。apply/assert 非法仍 `SANDBOX_UNAVAILABLE`。禁止把 none 写成 isolation。禁止 allow 收成发网。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose。01-109 WebView 观察。Memory Host `start` `dispatch_prepare` ≠ 本条。
- **版本：** `1`。additive supersede CTR-ITEM-12-037 的 none→deny。把 none 标回 deny、或解冻 12-005 / 007-B / 03-012 均为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 compose run | createCredential+attach+allow | `FUNCTION_NOT_EXECUTABLE` + `/model` `NETWORK_ENFORCEMENT_UNAVAILABLE`；不是 `NETWORK_DENIED` / recon |
| 正向 start classification | 051 harness | 仍绿 |
| 负向 apply 非法 | extra-key | `SANDBOX_UNAVAILABLE` |
| 边界 capabilities | 诚实 none | 不 deny；进入 apply |
| 边界 osAdapter | 字面 none | 不是 isolation |
| 恢复 persist | 同款 seed+attach | 下一诚实码；execute 成功不得当本页证据 |

设计允许：

```text
docs/items/ITEM-12-policy-sandbox/README.md
docs/items/ITEM-12-policy-sandbox/plan.md
docs/items/ITEM-12-policy-sandbox/contract.md
docs/items/ITEM-12-policy-sandbox/behavior.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-016.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现额外允许：

```text
packages/sdk/src/composition/m2-runtime.ts
packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
packages/sdk/test/fixtures/item-03/m2-model-catalog-resolution-compose-v1.json
```

禁止：`crates/**`、`memory-host.ts`、`policy/testing`、12-005 整页、007-B、03-012、05-007、push、发网、新 src 文件、改 `osAdapter` 字面。

## 7. 验收

设计-ready：九章；`### CTR-ITEM-12-038` 五字段；`check-docs` 0。

实现：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
```

DoD：

- [x] source：`createM2MemorySandboxLeasePortV1`；`compileApplySandboxIntentV1`；无 none→deny 短接；无 `bindMockSandboxHostV1`；`osAdapter: "none"`；`provenBoundaries` 空
- [x] compose：`FUNCTION_NOT_EXECUTABLE` issue `/model`=`NETWORK_ENFORCEMENT_UNAVAILABLE`；不是 `NETWORK_DENIED` / recon
- [x] `check-docs` 0
- [x] persist 观察下一诚实码。不把 M2 标 complete；smoke 仍 `not_run`；execute 成功不得当本页证据

## 8. 失败与恢复

apply/assert throw 仍 UNAVAILABLE。失败只回滚本页 allowlist。不解冻 12-005 / 007-B / 03-012。

## 9. 开工顺序

1. in-memory lease Port + 删除 none→deny。
2. focused compose。
3. `check-docs`。
4. persist 观察。不把 M2 标 complete。

现在的问题：015 把诚实 none 当成不得 apply。完成后逻辑 lease 可 apply/assert，OS isolation 仍诚实 none。不发网、不解冻 03-012。
